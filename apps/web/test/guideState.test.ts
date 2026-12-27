import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CURRENT_GUIDE_VERSION,
  GUIDE_STORAGE_KEY,
  GUEST_HINT_IDS,
  HOST_HINT_IDS,
  _resetGuideMemoryForTests,
  hideAllHints,
  isFirstHostHint,
  loadGuideState,
  markHintSeen,
  parseGuideState,
  resetGuideState,
  shouldShowHint,
} from "../src/lib/guideState.js";

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
  Object.defineProperty(globalThis, "window", {
    value: { localStorage: mockStorage },
    configurable: true,
    writable: true,
  });
  return mockStorage;
}

describe("Phase 10 — Guide State (`om.guide.v1`)", () => {
  let mockStorage: Storage;

  beforeEach(() => {
    mockStorage = installMockLocalStorage();
    _resetGuideMemoryForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    mockStorage.clear();
    _resetGuideMemoryForTests();
  });

  it("starts clean on first visit with host and guest completely separate", () => {
    const initial = loadGuideState();
    expect(initial).toEqual({
      version: CURRENT_GUIDE_VERSION,
      host: { seen: [], hidden: false },
      guest: { seen: [], hidden: false },
    });
    expect(isFirstHostHint(initial)).toBe(true);
    expect(shouldShowHint(initial, "host", "story")).toBe(true);
    expect(shouldShowHint(initial, "guest", "first_frame")).toBe(true);

    const afterHost = markHintSeen("host", "story");
    expect(isFirstHostHint(afterHost)).toBe(false);
    expect(shouldShowHint(afterHost, "host", "story")).toBe(false);
    expect(shouldShowHint(afterHost, "host", "size")).toBe(true);
    expect(shouldShowHint(afterHost, "guest", "first_frame")).toBe(true);

    const afterHide = hideAllHints("host");
    expect(shouldShowHint(afterHide, "host", "look")).toBe(false);
    expect(shouldShowHint(afterHide, "guest", "first_frame")).toBe(true);
  });

  it("persists across reloads and resets only via explicit Guide reset", () => {
    markHintSeen("host", "story");
    markHintSeen("guest", "first_frame");
    const raw = mockStorage.getItem(GUIDE_STORAGE_KEY);
    expect(raw).toBeTruthy();

    const reloaded = loadGuideState();
    expect(reloaded.host.seen).toEqual(["story"]);
    expect(reloaded.guest.seen).toEqual(["first_frame"]);

    const hostReset = resetGuideState("host");
    expect(hostReset.host).toEqual({ seen: [], hidden: false });
    expect(hostReset.guest.seen).toEqual(["first_frame"]);

    const fullReset = resetGuideState();
    expect(fullReset.host.seen).toEqual([]);
    expect(fullReset.guest.seen).toEqual([]);
  });

  it("falls back to clean defaults on corrupt JSON and strips unknown/secret fields", () => {
    mockStorage.setItem(GUIDE_STORAGE_KEY, "{not-valid-json");
    const recovered = loadGuideState();
    expect(recovered).toEqual({
      version: CURRENT_GUIDE_VERSION,
      host: { seen: [], hidden: false },
      guest: { seen: [], hidden: false },
    });

    const parsed = parseGuideState(
      JSON.stringify({
        version: 1,
        token: "om_sh_should_never_persist",
        title: "Secret Museum",
        host: { seen: ["story", "unknown_id", 42], hidden: false },
        guest: { seen: ["first_frame", "bad_id"], hidden: "nope" },
      }),
    );
    expect(parsed).toEqual({
      version: 1,
      host: { seen: ["story"], hidden: false },
      guest: { seen: ["first_frame"], hidden: false },
    });
    expect(Object.keys(parsed).sort()).toEqual(["guest", "host", "version"]);
  });

  it("falls back to in-memory storage when localStorage throws", () => {
    mockStorage.getItem = () => {
      throw new Error("SecurityError");
    };
    mockStorage.setItem = () => {
      throw new Error("QuotaExceededError");
    };

    const initial = loadGuideState();
    expect(shouldShowHint(initial, "host", "story")).toBe(true);
    markHintSeen("host", "story");
    const next = loadGuideState();
    expect(shouldShowHint(next, "host", "story")).toBe(false);
    expect(shouldShowHint(next, "host", "size")).toBe(true);
  });

  it("migrates older guide version by keeping seen IDs and surfacing only new hints", () => {
    const older = parseGuideState(
      JSON.stringify({
        version: 0,
        host: { seen: ["story", "size"], hidden: false },
        guest: { seen: ["first_frame"], hidden: false },
      }),
    );
    expect(older.version).toBe(CURRENT_GUIDE_VERSION);
    expect(older.host.seen).toEqual(["story", "size"]);
    expect(shouldShowHint(older, "host", "story")).toBe(false);
    expect(shouldShowHint(older, "host", "look")).toBe(true);
    expect(HOST_HINT_IDS.length).toBe(7);
    expect(GUEST_HINT_IDS.length).toBe(6);
  });
});
