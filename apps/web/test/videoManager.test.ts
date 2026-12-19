import { describe, expect, it } from "vitest";
import {
  VideoPlaybackManager,
  type ManagedVideoSurface,
  type VideoSurfaceFactory,
} from "../src/artwork/videoManager";

interface MockVideoHandle extends ManagedVideoSurface<string> {
  id: string;
  isPlaying: boolean;
  disposed: boolean;
  playCalls: number;
  pauseCalls: number;
}

function flushMicrotasks(rounds = 8): Promise<void> {
  let p = Promise.resolve();
  for (let i = 0; i < rounds; i += 1) {
    p = p.then(() => undefined);
  }
  return p;
}

describe("Phase 3 — Centralized Video Playback & Cinema Concurrency Manager", () => {
  it("shows poster when far, starts muted playsInline when near, unmutes on gesture, and disposes when leaving", async () => {
    const handles = new Map<string, MockVideoHandle>();
    const surfaceEvents: Array<{ id: string; state: string; hasTex: boolean; muted: boolean }> = [];

    const factory: VideoSurfaceFactory<string> = {
      createSurface: async (id) => {
        const h: MockVideoHandle = {
          id,
          muted: true,
          playsInline: false,
          isPlaying: false,
          disposed: false,
          playCalls: 0,
          pauseCalls: 0,
          texture: `videoTex:${id}`,
          async play() {
            h.playCalls += 1;
            h.isPlaying = true;
          },
          pause() {
            h.pauseCalls += 1;
            h.isPlaying = false;
          },
          dispose() {
            h.disposed = true;
            h.isPlaying = false;
          },
        };
        handles.set(id, h);
        return h;
      },
    };

    const manager = new VideoPlaybackManager<string>({
      entries: [{ id: "vid_1", position: [0, 1.5, 0] }],
      factory,
      callbacks: {
        onSurfaceChange: (id, state, tex, muted) => {
          surfaceEvents.push({ id, state, hasTex: tex !== null, muted });
        },
      },
    });

    // Far away (25 m): poster only, zero allocated videos
    manager.update(25, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getItem("vid_1")?.state).toBe("far");
    expect(manager.getItem("vid_1")?.hasSurface).toBe(false);
    expect(manager.getStats().allocatedVideos).toBe(0);

    // Near (4 m): prepares and plays muted + playsInline (iOS-safe)
    manager.update(4, 1.5, 0);
    await flushMicrotasks();
    const h = handles.get("vid_1")!;
    expect(h).toBeDefined();
    expect(h.playsInline).toBe(true);
    expect(h.muted).toBe(true);
    expect(h.isPlaying).toBe(true);
    expect(manager.getItem("vid_1")?.state).toBe("playing");
    expect(manager.getItem("vid_1")?.muted).toBe(true);

    // User gesture unmutes video
    const mutedAfter = manager.toggleMute("vid_1");
    expect(mutedAfter).toBe(false);
    expect(h.muted).toBe(false);
    expect(manager.getStats().unmutedVideoId).toBe("vid_1");

    // Leaving range (20 m > unloadDistM): pauses, disposes video & VideoTexture, returns to poster
    manager.update(20, 1.5, 0);
    expect(h.disposed).toBe(true);
    expect(h.isPlaying).toBe(false);
    expect(manager.getItem("vid_1")?.state).toBe("far");
    expect(manager.getStats().allocatedVideos).toBe(0);
    expect(manager.getStats().disposedVideos).toBe(1);
    expect(surfaceEvents[surfaceEvents.length - 1]?.hasTex).toBe(false);

    manager.disposeAll();
  });

  it("strictly enforces the global maximum of 2 simultaneously playing videos across wall videos and cinema screen", async () => {
    const handles = new Map<string, MockVideoHandle>();
    let liveConcurrentPlaying = 0;
    let maxObservedLivePlaying = 0;

    const factory: VideoSurfaceFactory<string> = {
      createSurface: async (id) => {
        const h: MockVideoHandle = {
          id,
          muted: true,
          playsInline: true,
          isPlaying: false,
          disposed: false,
          playCalls: 0,
          pauseCalls: 0,
          texture: `vtex:${id}`,
          async play() {
            if (!h.isPlaying) {
              h.isPlaying = true;
              liveConcurrentPlaying += 1;
              maxObservedLivePlaying = Math.max(maxObservedLivePlaying, liveConcurrentPlaying);
            }
            h.playCalls += 1;
          },
          pause() {
            if (h.isPlaying) {
              h.isPlaying = false;
              liveConcurrentPlaying -= 1;
            }
            h.pauseCalls += 1;
          },
          dispose() {
            if (h.isPlaying) {
              h.isPlaying = false;
              liveConcurrentPlaying -= 1;
            }
            h.disposed = true;
          },
        };
        handles.set(id, h);
        return h;
      },
    };

    // 5 wall videos + 1 cinema screen all clustered within 6 m of player
    const manager = new VideoPlaybackManager<string>({
      entries: [
        { id: "v1", position: [1, 1.5, 0] },
        { id: "v2", position: [2, 1.5, 0] },
        { id: "v3", position: [3, 1.5, 0] },
        { id: "v4", position: [4, 1.5, 0] },
        { id: "v5", position: [5, 1.5, 0] },
        { id: "cinema", position: [5.5, 1.8, 0], isCinemaScreen: true },
      ],
      factory,
      callbacks: { onSurfaceChange: () => {} },
      // Even if a caller passes a higher number, global cap must remain <= 2
      config: { maxConcurrentPlaying: 5 },
    });

    manager.update(0, 1.5, 0);
    await flushMicrotasks();

    const stats = manager.getStats();
    expect(stats.maxConcurrentPlaying).toBe(2);
    expect(stats.playingVideos).toBe(2);
    expect(stats.peakConcurrentPlaying).toBeLessThanOrEqual(2);
    expect(maxObservedLivePlaying).toBeLessThanOrEqual(2);

    // User manually plays the cinema screen -> pauses one wall video FIRST so live concurrent never exceeds 2
    manager.togglePlay("cinema");
    await flushMicrotasks();
    expect(manager.getItem("cinema")?.state).toBe("playing");
    expect(manager.getStats().playingVideos).toBe(2);
    expect(maxObservedLivePlaying).toBeLessThanOrEqual(2);

    // Unmuting cinema screen keeps all others muted
    manager.toggleMute("v1");
    expect(manager.getItem("v1")?.muted).toBe(false);
    manager.toggleMute("cinema");
    expect(manager.getItem("cinema")?.muted).toBe(false);
    expect(manager.getItem("v1")?.muted).toBe(true);

    // Dispose all releases every surface
    manager.disposeAll();
    expect(liveConcurrentPlaying).toBe(0);
    expect(Array.from(handles.values()).every((h) => h.disposed)).toBe(true);
  });

  it("handles rejected play() promises and unsupported/failed video loads safely without crashing", async () => {
    const factory: VideoSurfaceFactory<string> = {
      createSurface: async (id) => {
        if (id === "vid_unsupported") return null;
        return {
          muted: true,
          playsInline: true,
          texture: `tex:${id}`,
          play: () => Promise.reject(new Error("NotAllowedError: autoplay blocked")),
          pause: () => {},
          dispose: () => {},
        };
      },
    };

    const manager = new VideoPlaybackManager<string>({
      entries: [
        { id: "vid_blocked", position: [1, 1.5, 0] },
        { id: "vid_unsupported", position: [2, 1.5, 0] },
      ],
      factory,
      callbacks: { onSurfaceChange: () => {} },
    });

    manager.update(0, 1.5, 0);
    await flushMicrotasks();

    expect(manager.getItem("vid_unsupported")?.state).toBe("error");
    expect(manager.getItem("vid_blocked")?.state).toBe("paused");
    expect(manager.getItem("vid_blocked")?.errorReason).toBe("autoplay_blocked");
    expect(manager.getItem("vid_blocked")?.hasSurface).toBe(true);
    expect(manager.getStats().failedVideos).toBe(1);
    expect(manager.getStats().playingVideos).toBe(0);

    manager.disposeAll();
  });

  it("preserves user-gesture Play via primeSurfaceInGesture, recovers from autoplay_blocked, and retries transient load timeouts", async () => {
    let primedCount = 0;
    let attemptCount = 0;
    let allowPlay = false;

    const factory: VideoSurfaceFactory<string> = {
      primeSurfaceInGesture: (id) => {
        if (id === "vid_slow_retry") primedCount += 1;
        return null;
      },
      createSurface: async (id) => {
        if (id === "vid_slow_retry") {
          attemptCount += 1;
          if (attemptCount === 1) {
            return { surface: null, reason: "load_timeout" as const };
          }
        }
        return {
          muted: true,
          playsInline: true,
          texture: `tex:${id}`,
          async play() {
            if (id === "vid_gesture" && !allowPlay) {
              const err = new Error("Autoplay blocked by browser policy");
              err.name = "NotAllowedError";
              throw err;
            }
          },
          pause() {},
          dispose() {},
        };
      },
    };

    const manager = new VideoPlaybackManager<string>({
      entries: [
        { id: "vid_gesture", position: [1, 1.5, 0] },
        { id: "vid_slow_retry", position: [2, 1.5, 0] },
      ],
      factory,
      callbacks: { onSurfaceChange: () => {} },
    });

    // Initial approach: vid_gesture hits autoplay_blocked (keeps surface alive!), vid_slow_retry hits transient timeout
    manager.update(0, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getItem("vid_gesture")?.state).toBe("paused");
    expect(manager.getItem("vid_gesture")?.errorReason).toBe("autoplay_blocked");
    expect(manager.getItem("vid_gesture")?.hasSurface).toBe(true);
    expect(manager.getItem("vid_slow_retry")?.state).toBe("error");
    expect(manager.getItem("vid_slow_retry")?.errorReason).toBe("load_timeout");

    // User clicks Play on vid_gesture -> reuses live surface directly inside gesture and starts playing!
    allowPlay = true;
    expect(manager.togglePlay("vid_gesture")).toBe(true);
    await flushMicrotasks();
    expect(manager.getItem("vid_gesture")?.state).toBe("playing");
    expect(manager.getItem("vid_gesture")?.errorReason).toBeNull();

    // User clicks Retry/Play on vid_slow_retry (no surface yet!) -> primes synchronously in gesture and starts playing!
    manager.togglePlay("vid_slow_retry");
    expect(manager.getItem("vid_slow_retry")?.state).toBe("preparing");
    await flushMicrotasks();
    expect(primedCount).toBe(1);
    expect(attemptCount).toBe(2);
    expect(manager.getItem("vid_slow_retry")?.state).toBe("playing");
    expect(manager.getItem("vid_slow_retry")?.errorReason).toBeNull();

    manager.disposeAll();
  });
});
