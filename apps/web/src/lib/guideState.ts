/**
 * Persistent Onboarding Guide State (`om.guide.v1`) — Phase 10, Section 2.6.
 *
 * Stores strictly `{ version, host: { seen, hidden }, guest: { seen, hidden } }`.
 * Zero tokens, names, or museum content are ever stored here.
 * - Corrupt storage -> defaults
 * - Unavailable localStorage -> in-memory fallback
 * - Preserved across Creator "Start over" (only explicit Guide reset clears it)
 * - Future guide versions preserve seen IDs and surface only newly added hints
 */

export const GUIDE_STORAGE_KEY = "om.guide.v1";
export const CURRENT_GUIDE_VERSION = 1;

export const HOST_HINT_IDS = [
  "story",
  "size",
  "look",
  "photos",
  "arrange",
  "words",
  "share",
] as const;

export type HostHintId = (typeof HOST_HINT_IDS)[number];

export const GUEST_HINT_IDS = [
  "first_frame",
  "walked_5s",
  "near_artwork",
  "partner_joins",
  "partner_close",
  "partner_speaks",
] as const;

export type GuestHintId = (typeof GUEST_HINT_IDS)[number];

export interface GuideRoleState {
  seen: string[];
  hidden: boolean;
}

export interface GuideState {
  version: number;
  host: GuideRoleState;
  guest: GuideRoleState;
}

const KNOWN_HOST_SET = new Set<string>(HOST_HINT_IDS);
const KNOWN_GUEST_SET = new Set<string>(GUEST_HINT_IDS);

let memoryFallbackState: GuideState | null = null;
const listeners = new Set<() => void>();

export function createDefaultGuideState(): GuideState {
  return {
    version: CURRENT_GUIDE_VERSION,
    host: { seen: [], hidden: false },
    guest: { seen: [], hidden: false },
  };
}

function sanitizeRoleState(raw: unknown, allowed: ReadonlySet<string>): GuideRoleState {
  if (!raw || typeof raw !== "object") return { seen: [], hidden: false };
  const obj = raw as Record<string, unknown>;
  const hidden = typeof obj.hidden === "boolean" ? obj.hidden : false;
  const seenSet = new Set<string>();
  if (Array.isArray(obj.seen)) {
    for (const item of obj.seen) {
      if (typeof item === "string" && allowed.has(item)) {
        seenSet.add(item);
      }
    }
  }
  return { seen: Array.from(seenSet), hidden };
}

export function parseGuideState(raw: string | null): GuideState {
  if (!raw) return createDefaultGuideState();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return createDefaultGuideState();
    const obj = parsed as Record<string, unknown>;
    const version =
      typeof obj.version === "number" && Number.isInteger(obj.version) && obj.version >= 1
        ? obj.version
        : CURRENT_GUIDE_VERSION;
    // Version migration: keep previously seen IDs & hidden state, bump version so only new hints appear
    return {
      version: Math.max(version, CURRENT_GUIDE_VERSION),
      host: sanitizeRoleState(obj.host, KNOWN_HOST_SET),
      guest: sanitizeRoleState(obj.guest, KNOWN_GUEST_SET),
    };
  } catch {
    return createDefaultGuideState();
  }
}

function readStorageRaw(): { available: boolean; raw: string | null } {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return { available: false, raw: null };
    }
    return { available: true, raw: window.localStorage.getItem(GUIDE_STORAGE_KEY) };
  } catch {
    return { available: false, raw: null };
  }
}

function writeStorageState(state: GuideState): void {
  const payload = JSON.stringify({
    version: CURRENT_GUIDE_VERSION,
    host: { seen: state.host.seen, hidden: state.host.hidden },
    guest: { seen: state.guest.seen, hidden: state.guest.hidden },
  });
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(GUIDE_STORAGE_KEY, payload);
      memoryFallbackState = null;
      return;
    }
  } catch {
    // Fall through to in-memory fallback
  }
  memoryFallbackState = state;
}

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeGuideState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function loadGuideState(): GuideState {
  const { available, raw } = readStorageRaw();
  if (!available) {
    if (!memoryFallbackState) {
      memoryFallbackState = createDefaultGuideState();
    }
    return memoryFallbackState;
  }
  const parsed = parseGuideState(raw);
  // Persist clean migrated shape if older version was upgraded
  if (raw !== null) {
    try {
      const rawObj = JSON.parse(raw) as { version?: unknown };
      if (typeof rawObj?.version === "number" && rawObj.version < CURRENT_GUIDE_VERSION) {
        writeStorageState(parsed);
      }
    } catch {
      // Corrupt raw JSON: reset to clean defaults
      writeStorageState(parsed);
    }
  }
  return parsed;
}

export function shouldShowHint(
  state: GuideState,
  role: "host" | "guest",
  hintId: string,
): boolean {
  const roleState = state[role];
  if (roleState.hidden) return false;
  return !roleState.seen.includes(hintId);
}

export function isFirstHostHint(state: GuideState): boolean {
  return !state.host.hidden && state.host.seen.length === 0;
}

export function markHintSeen(role: "host" | "guest", hintId: string): GuideState {
  const current = loadGuideState();
  const allowed = role === "host" ? KNOWN_HOST_SET : KNOWN_GUEST_SET;
  if (!allowed.has(hintId)) return current;
  if (current[role].seen.includes(hintId)) return current;
  const next: GuideState = {
    ...current,
    version: CURRENT_GUIDE_VERSION,
    [role]: {
      ...current[role],
      seen: [...current[role].seen, hintId],
    },
  };
  writeStorageState(next);
  notifyListeners();
  return next;
}

export function hideAllHints(role: "host" | "guest"): GuideState {
  const current = loadGuideState();
  const next: GuideState = {
    ...current,
    version: CURRENT_GUIDE_VERSION,
    [role]: {
      ...current[role],
      hidden: true,
    },
  };
  writeStorageState(next);
  notifyListeners();
  return next;
}

export function resetGuideState(role?: "host" | "guest"): GuideState {
  const current = loadGuideState();
  const next: GuideState =
    role === "host"
      ? { ...current, version: CURRENT_GUIDE_VERSION, host: { seen: [], hidden: false } }
      : role === "guest"
        ? { ...current, version: CURRENT_GUIDE_VERSION, guest: { seen: [], hidden: false } }
        : createDefaultGuideState();
  writeStorageState(next);
  notifyListeners();
  return next;
}

/** Test-only helper to clear the in-memory fallback between unit tests. */
export function _resetGuideMemoryForTests(): void {
  memoryFallbackState = null;
}
