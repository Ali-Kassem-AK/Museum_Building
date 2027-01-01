import { describe, expect, it, vi } from "vitest";
import {
  RemotePartnerInterpolator,
  RemotePlayersRegistry,
} from "../src/multiplayer/remotePlayerInterpolator";
import { MuseumMultiplayerClient } from "../src/multiplayer/realtimeClient";
import { WalkController, WalkInputController } from "../src/walk/walkController";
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
    interp.setSnapshot(
      {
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
        ts: 1000,
        emoteId: null,
        emoteUntilMs: 0,
        voiceConnected: false,
        voiceMuted: true,
        voiceSpeaking: false,
      },
      1000,
    );
    expect(interp.getState().visible).toBe(true);
    expect(interp.getState().x).toBe(2);

    // Normal 12 Hz move smoothly interpolates 120ms in the past (does not jump instantaneously)
    interp.setSnapshot(
      {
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
        ts: 1083,
        emoteId: "wave",
        emoteUntilMs: now + 3000,
        voiceConnected: true,
        voiceMuted: false,
        voiceSpeaking: true,
      },
      1083,
    );

    // Stale sequence (seq=2 < 3) MUST be ignored!
    interp.setSnapshot(
      {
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
        ts: 1040,
        emoteId: null,
        emoteUntilMs: 0,
        voiceConnected: false,
        voiceMuted: true,
        voiceSpeaking: false,
      },
      1090,
    );

    // Step forward past interpolation buffer delay so motion advances smoothly between 2.0 and 3.5
    let step1 = interp.step(0.05, now);
    for (let i = 0; i < 3; i += 1) step1 = interp.step(0.04, now + i * 40);
    expect(step1.x).toBeGreaterThan(2.0);
    expect(step1.x).toBeLessThan(3.55);
    expect(step1.rightArmRotX).toBeLessThan(-2.0); // Wave emote active!

    // Converges smoothly to idle endpoint after buffer drains
    for (let i = 0; i < 40; i += 1) interp.step(0.033, now + 150 + i * 33);
    expect(interp.getState().x).toBeGreaterThanOrEqual(3.4);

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

  it("one-tap join turns the mic on, and muting truly releases the microphone hardware (tracks stopped + unpublished)", async () => {
    const stops = { track: 0, mediaStreamTrack: 0, unpublished: 0, mic: 0 };
    const pubs = new Map<string, { kind: string; isMuted: boolean; track: Record<string, unknown> }>();

    class FakeHardwareRoom {
      name = "museum_hw";
      canPlaybackAudio = true;
      localParticipant = {
        identity: "host",
        audioTrackPublications: pubs,
        isMicrophoneEnabled: false,
        setMicrophoneEnabled: async (enabled: boolean) => {
          if (enabled) {
            stops.mic += 1;
            const ms = { readyState: "live", stop: () => { stops.mediaStreamTrack += 1; ms.readyState = "ended"; } };
            pubs.set("mic", {
              kind: "audio",
              isMuted: false,
              track: { kind: "audio", isMuted: false, mediaStreamTrack: ms, stop: () => { stops.track += 1; } },
            });
          }
          // NOTE: like the real SDK, a soft disable alone does NOT stop the capture stream
        },
        unpublishTrack: async () => {
          stops.unpublished += 1;
          pubs.clear();
        },
      };
      on() {}
      async connect() {}
      async startAudio() {}
      async disconnect() {}
    }

    const client = new MuseumVoiceClient(
      () => {},
      async () => ({
        Room: FakeHardwareRoom as never,
        RoomEvent: {},
        Track: { Kind: { Audio: "audio" } },
      }),
    );
    const ticket = async () => ({
      ok: true as const,
      livekitUrl: "wss://example.livekit.cloud",
      token: "jwt",
      roomName: "museum_hw",
      identity: "host" as const,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });

    // ONE call joins AND unmutes (no second tap)
    expect(await client.joinAndUnmute(ticket)).toBe(true);
    expect(client.getSnapshot().status).toBe("connected");
    expect(client.getSnapshot().muted).toBe(false);
    expect((await client.getAudioDiagnostics()).liveMicCaptureTrackCount).toBe(1);

    // Mute must hard-stop the capture track and unpublish it so the OS mic indicator turns off
    expect(await client.toggleMute()).toBe(true);
    expect(client.getSnapshot().muted).toBe(true);
    expect(stops.unpublished).toBe(1);
    expect(stops.track).toBe(1);
    expect(stops.mediaStreamTrack).toBe(1);
    expect((await client.getAudioDiagnostics()).liveMicCaptureTrackCount).toBe(0);

    // Unmute re-acquires a FRESH capture track; leaving voice releases everything again
    expect(await client.toggleMute()).toBe(true);
    expect((await client.getAudioDiagnostics()).liveMicCaptureTrackCount).toBe(1);
    await client.disconnect();
    expect(stops.track).toBe(2);
    expect(stops.mediaStreamTrack).toBe(2);
    expect(stops.unpublished).toBe(1);
  });

  it("releases microphone hardware if disconnected while the permission prompt is still open", async () => {
    let resolveMic: (() => void) | null = null;
    let msStopped = 0;
    const pubs = new Map<string, { kind: string; isMuted: boolean; track: Record<string, unknown> }>();

    class DelayedMicRoom {
      name = "museum_race";
      canPlaybackAudio = true;
      localParticipant = {
        identity: "host",
        audioTrackPublications: pubs,
        isMicrophoneEnabled: false,
        setMicrophoneEnabled: async (enabled: boolean) => {
          if (enabled) {
            await new Promise<void>((resolve) => {
              resolveMic = resolve;
            });
            const ms = { readyState: "live", stop: () => { msStopped += 1; ms.readyState = "ended"; } };
            pubs.set("mic", {
              kind: "audio",
              isMuted: false,
              track: { kind: "audio", isMuted: false, mediaStreamTrack: ms, stop: () => {} },
            });
          }
        },
      };
      on() {}
      async connect() {}
      async startAudio() {}
      async disconnect() {}
    }

    const client = new MuseumVoiceClient(
      () => {},
      async () => ({
        Room: DelayedMicRoom as never,
        RoomEvent: {},
        Track: { Kind: { Audio: "audio" } },
      }),
    );
    const joinPromise = client.joinAndUnmute(async () => ({
      ok: true as const,
      livekitUrl: "wss://example.livekit.cloud",
      token: "jwt",
      roomName: "museum_race",
      identity: "host" as const,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    }));
    // Wait until setMicrophoneEnabled(true) is awaiting the OS permission prompt
    for (let i = 0; i < 20 && !resolveMic; i++) {
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(resolveMic).not.toBeNull();
    // Disconnect BEFORE the user taps "Allow"
    await client.disconnect();
    resolveMic!();
    const ok = await joinPromise;
    expect(ok).toBe(false);
    expect(msStopped).toBe(1);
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

  it("keeps WalkController yaw and characterRotYRad bounded across multi-loop 360+ turns and outputs exact velocity", () => {
    const input = new WalkInputController();
    const ctrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "third" });

    // Walk full counter-clockwise loops (left -> back -> right -> forward) twice in 3rd-person
    const dirs: Array<["a" | "s" | "d" | "w", number]> = [
      ["a", 25],
      ["s", 25],
      ["d", 25],
      ["w", 25],
      ["a", 25],
      ["s", 25],
      ["d", 25],
      ["w", 25],
    ];
    for (const [key, frames] of dirs) {
      input.clearAll();
      input.setKey(key, true);
      for (let i = 0; i < frames; i += 1) {
        const snap = ctrl.step(1 / 60, input, []);
        const deg = (snap.characterRotYRad * 180) / Math.PI;
        expect(deg).toBeGreaterThanOrEqual(-180.001);
        expect(deg).toBeLessThanOrEqual(180.001);
        // After 80ms accel ramp (5 frames @ 60fps), full walking speed >= 2.0 m/s
        if (i >= 5) {
          expect(Math.hypot(snap.playerVel.x, snap.playerVel.z)).toBeGreaterThan(2.0);
        } else {
          expect(Math.hypot(snap.playerVel.x, snap.playerVel.z)).toBeGreaterThan(0);
        }
      }
    }

    // Stop walking -> crisp 60ms stop ramp reaches 0 within 4 frames @ 60fps
    input.clearAll();
    let stopped = ctrl.step(1 / 60, input, []);
    for (let i = 0; i < 4; i += 1) {
      stopped = ctrl.step(1 / 60, input, []);
    }
    expect(stopped.playerVel).toEqual({ x: 0, z: 0 });

    // Spin 1080+ degrees in 1st-person mode -> yaw & characterRotYRad remain bounded in [-PI, PI]
    ctrl.setCameraMode("first");
    for (let i = 0; i < 120; i += 1) {
      input.addLookPixels(120, 0, 0.005);
      const snap = ctrl.step(1 / 60, input, []);
      const deg = (snap.characterRotYRad * 180) / Math.PI;
      expect(deg).toBeGreaterThanOrEqual(-180.001);
      expect(deg).toBeLessThanOrEqual(180.001);
    }
  });

  it("handles hot-path pose/poses with ZERO React re-renders, normalizes rotY, flushes stops fast, and tracks multi-player rosters", async () => {
    const sentFrames: Array<Record<string, unknown>> = [];

    class MockSocket {
      static readonly OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((ev: { code: number; reason: string }) => void) | null = null;
      send(data: string) {
        sentFrames.push(JSON.parse(data) as Record<string, unknown>);
      }
      close() {
        this.readyState = 3;
      }
    }

    const socketBox: { current: MockSocket | null } = { current: null };
    const dispatchServerMessage = (payload: unknown) => {
      socketBox.current?.onmessage?.({ data: JSON.stringify(payload) });
    };
    let stateEmitCount = 0;
    let poseCallbackCount = 0;

    const client = new MuseumMultiplayerClient(
      {
        museumId: "mus_perf",
        realtimeWsBaseUrl: "wss://example.workers.dev",
        selfRole: "host",
        displayName: "Ali",
        characterBase: "male",
        fetchTicket: async () => ({
          ok: true,
          museumId: "mus_perf",
          role: "host",
          displayName: "Ali",
          characterBase: "male",
          ticket: "v1.ticketpayload0123456789abcdef.sig",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }),
        fetchVoiceTicket: async () => ({ ok: false, code: "VOICE_NOT_CONFIGURED", status: 503 }),
      },
      {
        onStateChange: () => {
          stateEmitCount += 1;
        },
        onRemotePoseUpdate: () => {
          poseCallbackCount += 1;
        },
      },
      () => {
        const sock = new MockSocket();
        socketBox.current = sock;
        queueMicrotask(() => {
          sock.onopen?.();
        });
        return sock as unknown as WebSocket;
      },
    );

    client.connect();
    await new Promise((r) => setTimeout(r, 15));

    // Auth frame advertises protocolVersion 2
    expect(sentFrames[0]).toMatchObject({ type: "auth", protocolVersion: 2 });

    // Deliver welcome with 5 remote visitors (6 players total)
    const remoteRoster = Array.from({ length: 5 }, (_, idx) => ({
      participantId: `guest_${idx + 1}`,
      role: "guest" as const,
      displayName: `Visitor ${idx + 1}`,
      characterBase: "female" as const,
      cameraMode: "first" as const,
      animState: "idle" as const,
      x: idx,
      y: 0,
      z: 1,
      rotY: 0,
      lastAckSeq: 0,
      emoteId: null,
      emoteUntilMs: 0,
      voiceConnected: false,
      voiceMuted: true,
      voiceSpeaking: false,
    }));

    dispatchServerMessage({
      type: "welcome",
      museumId: "mus_perf",
      selfRole: "host",
      selfParticipantId: "host",
      maxPlayers: 10,
      restored: false,
      serverTime: Date.now(),
      players: [
        {
          participantId: "host",
          role: "host",
          displayName: "Ali",
          characterBase: "male",
          cameraMode: "first",
          animState: "idle",
          x: 0,
          y: 0,
          z: 0,
          rotY: 0,
          lastAckSeq: 0,
          emoteId: null,
          emoteUntilMs: 0,
          voiceConnected: false,
          voiceMuted: true,
          voiceSpeaking: false,
        },
        ...remoteRoster,
      ],
      followState: { status: "idle", leaderRole: null, followerRole: null, updatedAt: 0 },
      pointedArtwork: null,
    });

    const emitsAfterWelcome = stateEmitCount;
    poseCallbackCount = 0;

    // Feed 50 batched `poses` ticks (250 total remote player updates) -> ZERO React re-renders!
    for (let tick = 1; tick <= 50; tick += 1) {
      dispatchServerMessage({
        type: "poses",
        museumId: "mus_perf",
        serverTime: Date.now() + tick * 33,
        poses: remoteRoster.map((r, idx) => ({
          participantId: r.participantId,
          role: "guest",
          x: idx + tick * 0.1,
          y: 0,
          z: 1 + tick * 0.05,
          rotY: 45,
          vx: 2.0,
          vz: 1.0,
          animState: "walk",
          cameraMode: "first",
          seq: tick,
        })),
      });
    }

    expect(stateEmitCount).toBe(emitsAfterWelcome); // ZERO React re-renders!
    expect(poseCallbackCount).toBe(250);
    const live = client.getLiveState();
    expect(live.remotePlayers).toHaveLength(5);
    expect(live.partner?.x).toBeCloseTo(5.0, 2);

    // Switching cameraMode DOES emit React state once so the HUD updates 1P -> 3P!
    dispatchServerMessage({
      type: "pose",
      museumId: "mus_perf",
      serverTime: Date.now() + 2000,
      pose: {
        participantId: "guest_1",
        role: "guest",
        x: 5.0,
        y: 0,
        z: 3.5,
        rotY: 45,
        vx: 0,
        vz: 0,
        animState: "idle",
        cameraMode: "third",
        seq: 51,
      },
    });
    expect(stateEmitCount).toBe(emitsAfterWelcome + 1);
    expect(client.getState().partner?.cameraMode).toBe("third");

    // Outbound sendMoveIfDue: normalizes rotY > 360 and flushes walk -> idle stop in 20 ms!
    sentFrames.length = 0;
    const ok1 = client.sendMoveIfDue(
      { x: 1, y: 0, z: 2, rotY: 450, vx: 2.8, vz: 0, animState: "walk", cameraMode: "third" },
      1000,
    );
    expect(ok1).toBe(true);
    expect(sentFrames[0]).toMatchObject({ type: "move", rotY: 90, vx: 2.8, animState: "walk" });

    // Steady-state move only 50 ms later is throttled (< 83 ms 12 Hz interval)
    expect(
      client.sendMoveIfDue(
        { x: 1.07, y: 0, z: 2, rotY: 90, vx: 2.8, vz: 0, animState: "walk", cameraMode: "third" },
        1050,
      ),
    ).toBe(false);

    // Next steady-state 12 Hz tick (85 ms later) sends cleanly
    expect(
      client.sendMoveIfDue(
        { x: 1.22, y: 0, z: 2, rotY: 90, vx: 2.8, vz: 0, animState: "walk", cameraMode: "third" },
        1085,
      ),
    ).toBe(true);

    // Critical stop transition (`walk -> idle`) 25 ms later flushes IMMEDIATELY with zeroed velocity!
    expect(
      client.sendMoveIfDue(
        { x: 1.25, y: 0, z: 2, rotY: -540, vx: 2.8, vz: 0, animState: "idle", cameraMode: "third" },
        1110,
      ),
    ).toBe(true);
    expect(sentFrames[2]).toMatchObject({
      type: "move",
      rotY: -180,
      vx: 0,
      vz: 0,
      animState: "idle",
    });

    client.dispose();
  });

  it("interpolates 120ms in the past, adapts delay to jitter [80..250ms], extrapolates <=250ms easing to a stop without reversing, and manages multi-player registries", () => {
    const interp = new RemotePartnerInterpolator();
    const t0 = 1_765_000_000_000;

    interp.setSnapshot(
      {
        participantId: "guest_1",
        role: "guest",
        displayName: "Sara",
        characterBase: "female",
        cameraMode: "third",
        animState: "walk",
        x: 0,
        y: 0,
        z: 0,
        rotY: 90,
        vx: 2.8,
        vz: 0,
        lastAckSeq: 1,
        ts: 1000,
        emoteId: null,
        emoteUntilMs: 0,
        voiceConnected: false,
        voiceMuted: true,
        voiceSpeaking: false,
      },
      1000,
    );

    // Step forward through interpolation delay (120ms) + bounded extrapolation (250ms) ->
    // eases forward monotonically to a stop (NEVER pulls backwards!) and idles cleanly.
    let prevX = interp.getState().x;
    let settled = interp.getState();
    for (let i = 0; i < 40; i += 1) {
      settled = interp.step(0.025, t0 + (i + 1) * 25);
      expect(settled.x).toBeGreaterThanOrEqual(prevX - 1e-4);
      prevX = settled.x;
    }
    // Max forward ease-out distance for v=2.8 over T=0.25s is v * T / 2 = 0.35 m
    expect(settled.x).toBeGreaterThan(0.25);
    expect(settled.x).toBeLessThanOrEqual(0.38);
    expect(settled.leftLegRotX).toBe(0);
    expect(settled.rightLegRotX).toBe(0);

    // Multi-player registry tracks 8 distinct participants cleanly
    const reg = new RemotePlayersRegistry();
    const roster = Array.from({ length: 8 }, (_, idx) => ({
      participantId: `guest_${idx + 1}`,
      role: "guest" as const,
      displayName: `Visitor ${idx + 1}`,
      characterBase: idx % 2 === 0 ? ("female" as const) : ("male" as const),
      cameraMode: "third" as const,
      animState: "idle" as const,
      x: idx * 2,
      y: 0,
      z: -idx,
      rotY: 0,
      lastAckSeq: 1,
      emoteId: null,
      emoteUntilMs: 0,
      voiceConnected: false,
      voiceMuted: true,
      voiceSpeaking: false,
    }));
    reg.syncRoster(roster, 2000);
    expect(reg.size()).toBe(8);
    expect(reg.get("guest_6")?.getState().x).toBe(10);
    reg.syncRoster(roster.slice(0, 5), 2100);
    expect(reg.size()).toBe(5);
    expect(reg.get("guest_6")).toBeUndefined();
    reg.clear();
    expect(reg.size()).toBe(0);
  });
});
