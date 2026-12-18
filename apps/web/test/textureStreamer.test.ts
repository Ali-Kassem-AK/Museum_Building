import { describe, expect, it } from "vitest";
import {
  TextureStreamManager,
  type DisposableTextureHandle,
  type TextureQualityTier,
  type TextureStreamLoader,
} from "../src/artwork/textureStreamer";

interface MockTexture extends DisposableTextureHandle {
  id: string;
  tier: TextureQualityTier;
  disposed: boolean;
}

function flushMicrotasks(rounds = 8): Promise<void> {
  let p = Promise.resolve();
  for (let i = 0; i < rounds; i += 1) {
    p = p.then(() => undefined);
  }
  return p;
}

describe("Phase 3 — Progressive Texture Streaming (BlurHash -> Thumb -> 1K -> Unload)", () => {
  it("progresses BlurHash -> Thumbnail -> 1K as visitor approaches and unloads 1K/Thumb when walking away", async () => {
    const createdTextures: MockTexture[] = [];
    const appliedLog: Array<{ id: string; tier: TextureQualityTier; hasTex: boolean }> = [];

    const makeTex = (id: string, tier: TextureQualityTier): MockTexture => {
      const tex: MockTexture = {
        id: `${id}:${tier}:${createdTextures.length}`,
        tier,
        disposed: false,
        dispose() {
          tex.disposed = true;
        },
      };
      createdTextures.push(tex);
      return tex;
    };

    const loader: TextureStreamLoader<MockTexture> = {
      createBlurHashTexture: (id) => makeTex(id, "blurhash"),
      downloadSource: async (id, tier) => ({ id, tier }),
      decodeTexture: async (id, tier) => makeTex(id, tier),
    };

    const manager = new TextureStreamManager<MockTexture>({
      entries: [{ id: "art_1", position: [0, 1.5, 0] }],
      loader,
      callbacks: {
        onApplyTexture: (id, tier, tex) => {
          appliedLog.push({ id, tier, hasTex: tex !== null });
        },
      },
    });

    // 1. Far away (20.5 m): BlurHash only, zero thumb/1K allocated
    manager.update(20.5, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_1")).toBe("blurhash");
    expect(manager.hasLoadedTexture("art_1", "blurhash")).toBe(true);
    expect(manager.hasLoadedTexture("art_1", "thumb")).toBe(false);
    expect(manager.hasLoadedTexture("art_1", "full1k")).toBe(false);

    // 2. Approaching (12 m): upgrades BlurHash -> thumb
    manager.update(12, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_1")).toBe("thumb");
    expect(manager.hasLoadedTexture("art_1", "thumb")).toBe(true);
    expect(manager.hasLoadedTexture("art_1", "full1k")).toBe(false);

    // 3. Nearby (4 m): upgrades thumb -> full1k
    manager.update(4, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_1")).toBe("full1k");
    expect(manager.hasLoadedTexture("art_1", "full1k")).toBe(true);
    expect(manager.getStats().activeFull1kTextures).toBe(1);

    // 4. Walking away (13 m, past full1kExitDistM=10.5m): disposes 1K immediately, drops to thumb
    manager.update(13, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_1")).toBe("thumb");
    expect(manager.hasLoadedTexture("art_1", "full1k")).toBe(false);
    expect(manager.getStats().activeFull1kTextures).toBe(0);
    expect(createdTextures.filter((t) => t.tier === "full1k").every((t) => t.disposed)).toBe(true);

    // 5. Far away (20.5 m, past thumbExitDistM=19m): disposes thumb, keeps only lightweight BlurHash
    manager.update(20.5, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_1")).toBe("blurhash");
    expect(manager.hasLoadedTexture("art_1", "thumb")).toBe(false);
    expect(manager.hasLoadedTexture("art_1", "full1k")).toBe(false);
    expect(createdTextures.filter((t) => t.tier === "thumb").every((t) => t.disposed)).toBe(true);

    // 6. Very far (35 m, past blurhashActiveRadiusM=22m): disposes even BlurHash GPU texture
    manager.update(35, 1.5, 0);
    expect(manager.getStats().activeGpuTextures).toBe(0);
    expect(createdTextures.every((t) => t.disposed)).toBe(true);

    // Verify observed progression sequence
    const tiersSeen = appliedLog.map((e) => e.tier);
    expect(tiersSeen).toContain("blurhash");
    expect(tiersSeen).toContain("thumb");
    expect(tiersSeen).toContain("full1k");

    manager.disposeAll();
  });

  it("enforces hysteresis so oscillating near thresholds does not thrash textures", async () => {
    let downloadCalls = 0;
    const loader: TextureStreamLoader<MockTexture> = {
      createBlurHashTexture: (id) => ({ id, tier: "blurhash", disposed: false, dispose() {} }),
      downloadSource: async (id, tier) => {
        downloadCalls += 1;
        return { id, tier };
      },
      decodeTexture: async (id, tier) => ({ id, tier, disposed: false, dispose() {} }),
    };

    const manager = new TextureStreamManager<MockTexture>({
      entries: [{ id: "art_h", position: [0, 1.5, 0] }],
      loader,
      callbacks: { onApplyTexture: () => {} },
    });

    // Enter 1K at 7.0 m (must pass through thumb -> 1K = 2 downloads)
    manager.update(7.0, 1.5, 0);
    await flushMicrotasks();
    // Second update triggers thumb -> full1k step after thumb finishes
    manager.update(7.0, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_h")).toBe("full1k");
    const callsAfterLoad = downloadCalls;

    // Oscillate inside the hysteresis band [7.5 m, 10.4 m] -> must STAY full1k with ZERO extra downloads
    for (const d of [7.8, 9.0, 10.2, 8.1, 10.0, 7.6]) {
      manager.update(d, 1.5, 0);
      await flushMicrotasks();
      expect(manager.getTier("art_h")).toBe("full1k");
    }
    expect(downloadCalls).toBe(callsAfterLoad);

    manager.disposeAll();
  });

  it("cancels stale in-flight requests and disposes late-arriving textures when player walks away", async () => {
    const resolvers: Array<() => void> = [];
    const created: MockTexture[] = [];
    let abortObserved = false;

    const loader: TextureStreamLoader<MockTexture> = {
      createBlurHashTexture: (id) => {
        const t: MockTexture = { id, tier: "blurhash", disposed: false, dispose() { t.disposed = true; } };
        created.push(t);
        return t;
      },
      downloadSource: (_id, _tier, signal) =>
        new Promise((resolve) => {
          signal.addEventListener("abort", () => {
            abortObserved = true;
          });
          resolvers.push(() => resolve("late-payload"));
        }),
      decodeTexture: async (id, tier) => {
        const t: MockTexture = { id, tier, disposed: false, dispose() { t.disposed = true; } };
        created.push(t);
        return t;
      },
    };

    const manager = new TextureStreamManager<MockTexture>({
      entries: [{ id: "art_stale", position: [0, 1.5, 0] }],
      loader,
      callbacks: { onApplyTexture: () => {} },
    });

    // Trigger download at 5 m
    manager.update(5, 1.5, 0);
    expect(manager.getStats().inFlightDownloads).toBe(1);

    // Player sprints 40 m away BEFORE download resolves
    manager.update(40, 1.5, 0);
    expect(abortObserved).toBe(true);
    expect(manager.getStats().cancelledRequests).toBeGreaterThanOrEqual(1);

    // Resolve stale promise late -> must NOT upgrade tier or leak any GPU texture
    for (const r of resolvers) r();
    await flushMicrotasks();
    expect(manager.getTier("art_stale")).toBe("blurhash");
    expect(manager.getStats().activeGpuTextures).toBe(0);
    expect(created.every((t) => t.disposed)).toBe(true);

    manager.disposeAll();
  });

  it("handles failed downloads & decodes gracefully with retry cooldown and never throws", async () => {
    let now = 1000;
    let attempts = 0;

    const loader: TextureStreamLoader<MockTexture> = {
      createBlurHashTexture: (id) => ({ id, tier: "blurhash", disposed: false, dispose() {} }),
      downloadSource: async () => {
        attempts += 1;
        throw new Error("Simulated 404 / network error");
      },
      decodeTexture: async () => {
        throw new Error("Should not decode failed download");
      },
    };

    const manager = new TextureStreamManager<MockTexture>({
      entries: [{ id: "art_broken", position: [0, 1.5, 0] }],
      loader,
      callbacks: { onApplyTexture: () => {} },
      config: { failureRetryCooldownMs: 5000 },
      nowFn: () => now,
    });

    manager.update(3, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_broken")).toBe("blurhash");
    expect(manager.getStats().failedLoads).toBe(1);
    expect(attempts).toBe(1);

    // Within cooldown: must NOT hot-loop retry
    now += 1000;
    manager.update(3, 1.5, 0);
    await flushMicrotasks();
    expect(attempts).toBe(1);

    // After cooldown expires: retries once
    now += 6000;
    manager.update(3, 1.5, 0);
    await flushMicrotasks();
    expect(attempts).toBe(2);

    manager.disposeAll();
  });

  it("enforces concurrent download/decode caps and keeps zero 1K textures retained after walking through 100 artworks", async () => {
    let peakDownloads = 0;
    let peakDecodes = 0;
    let activeDownloads = 0;
    let activeDecodes = 0;
    const allTextures: MockTexture[] = [];

    const loader: TextureStreamLoader<MockTexture> = {
      createBlurHashTexture: (id) => {
        const t: MockTexture = { id, tier: "blurhash", disposed: false, dispose() { t.disposed = true; } };
        allTextures.push(t);
        return t;
      },
      downloadSource: async (id, tier) => {
        activeDownloads += 1;
        peakDownloads = Math.max(peakDownloads, activeDownloads);
        await new Promise((r) => setTimeout(r, 2));
        activeDownloads -= 1;
        return { id, tier };
      },
      decodeTexture: async (id, tier) => {
        activeDecodes += 1;
        peakDecodes = Math.max(peakDecodes, activeDecodes);
        await new Promise((r) => setTimeout(r, 2));
        activeDecodes -= 1;
        const t: MockTexture = { id, tier, disposed: false, dispose() { t.disposed = true; } };
        allTextures.push(t);
        return t;
      },
    };

    // 100 artworks spread along a 240 m gallery corridor
    const entries = Array.from({ length: 100 }, (_, i) => ({
      id: `art_${i}`,
      position: [i * 2.4, 1.5, 0] as [number, number, number],
    }));

    const manager = new TextureStreamManager<MockTexture>({
      entries,
      loader,
      callbacks: { onApplyTexture: () => {} },
      config: { maxConcurrentDownloads: 4, maxConcurrentDecodes: 2 },
    });

    // Walk across the museum and then exit far beyond the final room
    for (let x = 0; x <= 240; x += 20) {
      manager.update(x, 1.5, 0);
      await new Promise((r) => setTimeout(r, 8));
      manager.update(x, 1.5, 0);
      await new Promise((r) => setTimeout(r, 8));
    }

    expect(peakDownloads).toBeLessThanOrEqual(4);
    expect(peakDecodes).toBeLessThanOrEqual(2);

    // Walk completely out of range (x = 400 m) -> ZERO 1K or thumb textures may remain allocated!
    manager.update(400, 1.5, 0);
    await new Promise((r) => setTimeout(r, 10));
    const afterLeave = manager.getStats();
    expect(afterLeave.activeFull1kTextures).toBe(0);
    expect(afterLeave.activeThumbTextures).toBe(0);
    expect(afterLeave.activeGpuTextures).toBe(0);
    expect(afterLeave.disposedTextures).toBeGreaterThan(0);

    manager.disposeAll();
    expect(allTextures.every((t) => t.disposed)).toBe(true);
  });
});
