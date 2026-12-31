import { describe, expect, it, vi } from "vitest";
import {
  isChunkLoadError,
  triggerGuardedChunkReload,
} from "../lazyWithRetry.js";

function createMemoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe("lazyWithRetry", () => {
  it("detects stale chunk / SPA HTML fallback dynamic import errors across browsers", () => {
    expect(
      isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /assets/MuseumViewerPage-OLD.js")),
    ).toBe(true);
    expect(
      isChunkLoadError(new TypeError("Importing a module script failed.")),
    ).toBe(true);
    expect(
      isChunkLoadError(new Error("error loading dynamically imported module")),
    ).toBe(true);
    expect(
      isChunkLoadError(new Error("Unable to preload CSS for /assets/WalkDemo-OLD.css")),
    ).toBe(true);
    expect(
      isChunkLoadError(
        new Error('Expected a JavaScript module script but the server responded with a MIME type of "text/html"'),
      ),
    ).toBe(true);

    // Ordinary runtime errors must NOT be classified as chunk errors
    expect(isChunkLoadError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkLoadError(new TypeError("Invalid JSON"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it("reloads at most once per URL within the 15s guard window (prevents infinite loops)", () => {
    const storage = createMemoryStorage();
    const reload = vi.fn();
    const url = "https://our-museum.example/museums/mus_123";

    // First failure -> triggers reload
    expect(
      triggerGuardedChunkReload({ storage, href: url, now: 1_000, reload }),
    ).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // Immediate retry for same URL within 15s -> blocked (lets ErrorBoundary render cleanly)
    expect(
      triggerGuardedChunkReload({ storage, href: url, now: 5_000, reload }),
    ).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // Different URL -> allowed once
    expect(
      triggerGuardedChunkReload({
        storage,
        href: "https://our-museum.example/museums/mus_456",
        now: 6_000,
        reload,
      }),
    ).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);

    // Same URL after >15s TTL -> allowed again
    expect(
      triggerGuardedChunkReload({
        storage,
        href: "https://our-museum.example/museums/mus_456",
        now: 25_000,
        reload,
      }),
    ).toBe(true);
    expect(reload).toHaveBeenCalledTimes(3);
  });
});
