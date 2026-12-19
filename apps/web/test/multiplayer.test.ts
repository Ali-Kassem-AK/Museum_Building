import { describe, expect, it, vi } from "vitest";
import { RemotePartnerInterpolator } from "../src/multiplayer/remotePlayerInterpolator";
import { MuseumVoiceClient, type VoiceClientSnapshot } from "../src/multiplayer/voiceClient";
import {
  computeSelfieCameraPose,
  listLocalSelfieKeepsakes,
  loadSelfieKeepsakeBlob,
  saveSelfieKeepsakeLocally,
} from "../src/multiplayer/selfieCapture";
import { MemoryCreatorStorage } from "../src/creator/storageAdapter";

describe("Phase 6 — Frontend Multiplayer Interpolation, Lazy Voice & Selfie Keepsake Storage", () => {
  it("smoothly interpolates remote partner movement, drops stale sequences, snaps on teleport, and applies emote poses", () => {
    const interp = new RemotePartnerInterpolator();
    const now = 1_765_000_000_000;

    // First join snaps directly to spawn
    interp.setSnapshot({
      role: "guest",
      displayName: "Sara",
      characterBase: "female",
      cameraMode: "first",
      animState: "idle",
      x: 2,
      y: 0,
      z: 1,
      rotY: 0,
      lastAckSeq: 1,
      emoteId: null,
      emoteUntilMs: 0,
      voiceConnected: false,
      voiceMuted: true,
      voiceSpeaking: false,
    });
    expect(interp.getState().visible).toBe(true);
    expect(interp.getState().x).toBe(2);

    // Normal 15 Hz move smoothly interpolates (does not jump instantaneously)
    interp.setSnapshot({
      role: "guest",
      displayName: "Sara",
      characterBase: "female",
      cameraMode: "third",
      animState: "walk",
      x: 3.5,
      y: 0,
      z: 1,
      rotY: 90,
      lastAckSeq: 3,
      emoteId: "wave",
      emoteUntilMs: now + 3000,
      voiceConnected: true,
      voiceMuted: false,
      voiceSpeaking: true,
    });

    // Stale sequence (seq=2 < 3) MUST be ignored!
    interp.setSnapshot({
      role: "guest",
      displayName: "Sara",
      characterBase: "female",
      cameraMode: "third",
      animState: "walk",
      x: 0.5,
      y: 0,
      z: 1,
      rotY: 0,
      lastAckSeq: 2,
      emoteId: null,
      emoteUntilMs: 0,
      voiceConnected: false,
      voiceMuted: true,
      voiceSpeaking: false,
    });

    const step1 = interp.step(0.05, now);
    expect(step1.x).toBeGreaterThan(2.0);
    expect(step1.x).toBeLessThan(3.5);
    expect(step1.rightArmRotX).toBeLessThan(-2.0); // Wave emote active!

    // Converges smoothly after several frames
    for (let i = 0; i < 40; i += 1) interp.step(0.033, now + i * 33);
    expect(interp.getState().x).toBeCloseTo(3.5, 1);

    // Genuine >6m teleport snaps cleanly
    interp.setSnapshot({
      role: "guest",
      displayName: "Sara",
      characterBase: "female",
      cameraMode: "first",
      animState: "idle",
      x: 20,
      y: 0,
      z: -10,
      rotY: 180,
      lastAckSeq: 4,
      emoteId: "sit",
      emoteUntilMs: now + 3000,
      voiceConnected: false,
      voiceMuted: true,
      voiceSpeaking: false,
    });
    expect(interp.getState().x).toBe(20);
    expect(interp.step(0.016, now).rootDropY).toBeLessThan(-0.2); // Sit emote lowers character cleanly
  });

  it("lazy-loads voice SDK, starts muted, handles Push-to-Talk & mute toggle, and degrades gracefully on quota/unavailable", async () => {
    const snapshots: VoiceClientSnapshot[] = [];
    let micEnabled = false;
    let sdkLoads = 0;
    let disconnected = false;

    const fakeSdkLoader = async () => {
      sdkLoads += 1;
      return {
        Room: class {
          canPlaybackAudio = true;
          localParticipant = {
            get isMicrophoneEnabled() {
              return micEnabled;
            },
            async setMicrophoneEnabled(enabled: boolean) {
              micEnabled = enabled;
            },
          };
          on() {}
          async connect() {}
          async startAudio() {}
          async disconnect() {
            disconnected = true;
          }
        },
        RoomEvent: {
          Reconnecting: "reconnecting",
          Reconnected: "reconnected",
          Disconnected: "disconnected",
          AudioPlaybackStatusChanged: "audioPlaybackChanged",
          TrackSubscribed: "trackSubscribed",
          TrackUnsubscribed: "trackUnsubscribed",
          ActiveSpeakersChanged: "activeSpeakersChanged",
        },
        Track: { Kind: { Audio: "audio" } },
      };
    };

    const client = new MuseumVoiceClient((s) => snapshots.push(s), fakeSdkLoader);
    // Constructing voice client NEVER loads LiveKit SDK!
    expect(sdkLoads).toBe(0);

    // Quota exhaustion surfaces honest quota_exceeded without loading SDK
    const qOk = await client.connect(async () => ({ ok: false, code: "VOICE_QUOTA_EXCEEDED", status: 429 }));
    expect(qOk).toBe(false);
    expect(client.getSnapshot().status).toBe("quota_exceeded");
    expect(sdkLoads).toBe(0);

    // Valid connect loads SDK lazily, starts MUTED by default
    const ok = await client.connect(async () => ({
      ok: true,
      livekitUrl: "wss://example.livekit.cloud",
      token: "jwt.token.here",
      roomName: "museum_m1",
      identity: "host",
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    }));
    expect(ok).toBe(true);
    expect(sdkLoads).toBe(1);
    expect(client.getSnapshot().status).toBe("connected");
    expect(client.getSnapshot().muted).toBe(true);
    expect(micEnabled).toBe(false);

    // Push-to-Talk activates mic ONLY while held and re-mutes on release
    await client.setPushToTalk(true);
    expect(client.getSnapshot().pttActive).toBe(true);
    expect(client.getSnapshot().muted).toBe(false);
    expect(micEnabled).toBe(true);

    await client.setPushToTalk(false);
    expect(client.getSnapshot().pttActive).toBe(false);
    expect(client.getSnapshot().muted).toBe(true);
    expect(micEnabled).toBe(false);

    // Clean disconnect stops mic & disconnects room
    await client.disconnect();
    expect(disconnected).toBe(true);
    expect(micEnabled).toBe(false);
  });

  it("frames both participants for Selfie Together and persists private keepsakes locally without uploading", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const pose = computeSelfieCameraPose(
      { x: 0, y: 0, z: 0, rotYRad: 0 },
      { x: 2, y: 0, z: 0, rotYRad: 0 },
    );
    // Midpoint is (1, 1.18, 0) and camera sits comfortably back framing both players
    expect(pose.lookAt.x).toBeCloseTo(1, 2);
    expect(pose.camPos.distanceTo(pose.lookAt)).toBeGreaterThanOrEqual(2.5);

    const storage = new MemoryCreatorStorage();
    const fakePng = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], {
      type: "image/png",
    });
    const saved = await saveSelfieKeepsakeLocally(
      storage,
      { blob: fakePng, dataUrl: "data:image/png;base64,iVBORw0KGgo=", width: 640, height: 480, withPartner: true },
      "Our Anniversary Museum",
    );
    expect(saved.withPartner).toBe(true);
    expect(saved.sizeBytes).toBe(fakePng.size);

    const list = await listLocalSelfieKeepsakes(storage);
    expect(list).toHaveLength(1);
    expect(list[0]?.museumTitle).toBe("Our Anniversary Museum");

    const loaded = await loadSelfieKeepsakeBlob(storage, saved.mediaId);
    expect(loaded).not.toBeNull();
    expect(loaded?.size).toBe(fakePng.size);
    // ZERO network calls — keepsakes stay strictly private on-device!
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("distinguishes LiveKit room connection, mic publishing, track subscription, and WebRTC audio stats", async () => {
    let micEnabled = false;
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const fakeAudioEl = {
      autoplay: false,
      muted: false,
      paused: false,
      readyState: 4,
      style: { display: "" },
      setAttribute: vi.fn(),
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      remove: vi.fn(),
    };
    const fakeRemoteTrack = {
      kind: "audio",
      attach: () => fakeAudioEl as unknown as HTMLMediaElement,
      detach: () => [fakeAudioEl as unknown as HTMLMediaElement],
      getRTCStatsReport: async () =>
        new Map([
          [
            "in1",
            {
              type: "inbound-rtp",
              kind: "audio",
              packetsReceived: 42,
              bytesReceived: 8192,
              totalAudioEnergy: 0.14,
            },
          ],
        ]) as unknown as RTCStatsReport,
    };
    const fakeLocalTrack = {
      kind: "audio",
      isMuted: false,
      getRTCStatsReport: async () =>
        new Map([
          [
            "out1",
            {
              type: "outbound-rtp",
              kind: "audio",
              packetsSent: 30,
              bytesSent: 4096,
            },
          ],
        ]) as unknown as RTCStatsReport,
    };

    const localPubs = new Map<string, { kind: string; isMuted: boolean; track: typeof fakeLocalTrack }>();
    const remoteParticipants = new Map([
      [
        "guest",
        {
          identity: "guest",
          audioTrackPublications: new Map([
            ["pub_r1", { kind: "audio", isSubscribed: true, track: fakeRemoteTrack }],
          ]),
        },
      ],
    ]);

    class FakeStatsRoom {
      name = "museum_mus_stats";
      canPlaybackAudio = true;
      remoteParticipants = remoteParticipants;
      localParticipant = {
        identity: "host",
        audioTrackPublications: localPubs,
        get isMicrophoneEnabled() {
          return micEnabled;
        },
        setMicrophoneEnabled: async (enabled: boolean) => {
          micEnabled = enabled;
          if (enabled) {
            fakeLocalTrack.isMuted = false;
            localPubs.set("mic", { kind: "audio", isMuted: false, track: fakeLocalTrack });
          } else {
            fakeLocalTrack.isMuted = true;
            localPubs.set("mic", { kind: "audio", isMuted: true, track: fakeLocalTrack });
          }
        },
      };
      on(ev: string, fn: (...args: unknown[]) => void) {
        listeners.set(ev, fn);
      }
      async connect() {}
      async disconnect() {}
      async startAudio() {}
    }

    const client = new MuseumVoiceClient(
      () => {},
      async () => ({
        Room: FakeStatsRoom as never,
        RoomEvent: { TrackSubscribed: "trackSubscribed" },
        Track: { Kind: { Audio: "audio" } },
      }),
    );

    await client.connect(async () => ({
      ok: true,
      museumId: "mus_stats",
      role: "host",
      livekitUrl: "wss://example.livekit.cloud",
      token: "jwt_stats",
      roomName: "museum_mus_stats",
      identity: "host",
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    }));

    // Connected, started muted -> not publishing mic yet
    const beforeUnmute = await client.getAudioDiagnostics();
    expect(beforeUnmute.status).toBe("connected");
    expect(beforeUnmute.roomName).toBe("museum_mus_stats");
    expect(beforeUnmute.localIdentity).toBe("host");
    expect(beforeUnmute.remoteIdentities).toEqual(["guest"]);
    expect(beforeUnmute.muted).toBe(true);
    expect(beforeUnmute.localAudioPublished).toBe(false);

    // Explicit unmute + remote track subscribed -> verify distinct stats
    await client.setMuted(false);
    listeners.get("trackSubscribed")?.(fakeRemoteTrack);

    const active = await client.getAudioDiagnostics();
    expect(active.localAudioPublished).toBe(true);
    expect(active.outboundAudioPacketsSent).toBe(30);
    expect(active.outboundAudioBytesSent).toBe(4096);
    expect(active.remoteAudioSubscribedCount).toBe(1);
    expect(active.attachedAudioCount).toBe(1);
    expect(active.attachedAudioPlayingCount).toBe(1);
    expect(active.inboundAudioPacketsReceived).toBe(42);
    expect(active.inboundAudioBytesReceived).toBe(8192);
    expect(active.inboundAudioEnergy).toBeGreaterThan(0);

    // Mute stops local publication
    await client.setMuted(true);
    const afterMute = await client.getAudioDiagnostics();
    expect(afterMute.muted).toBe(true);
    expect(afterMute.localAudioPublished).toBe(false);
    client.dispose();
  });
});
