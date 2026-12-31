import { lazy, type ComponentType, type LazyExoticComponent } from "react";

const RELOAD_GUARD_KEY = "om:chunk-reload-guard";
const RELOAD_GUARD_TTL_MS = 15_000;

let preloadListenerInstalled = false;

/**
 * Returns true when an error indicates a stale/missing lazy JS/CSS chunk
 * (common right after a new deployment replaces hashed files in `/assets/*`
 * and SPA fallback returns `200 text/html` instead of `application/javascript`).
 */
export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const message =
    err instanceof Error
      ? `${err.name}: ${err.message}`
      : typeof err === "string"
        ? err
        : typeof err === "object" && "message" in err
          ? String((err as { message?: unknown }).message ?? "")
          : String(err);

  return (
    /Failed to fetch dynamically imported module/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /Unable to preload CSS/i.test(message) ||
    /ChunkLoadError/i.test(message) ||
    /Loading (CSS )?chunk \S+ failed/i.test(message) ||
    /Expected a JavaScript(-or-Wasm)? module script/i.test(message) ||
    /MIME type of ["']?text\/html/i.test(message)
  );
}

interface ReloadGuardRecord {
  url: string;
  ts: number;
}

/**
 * Performs at most ONE automatic page reload per URL within a short window
 * so a stale SPA session picks up the newly deployed `index.html` and chunk hashes
 * without ever entering an infinite reload loop when offline.
 */
export function triggerGuardedChunkReload(
  deps?: {
    storage?: Pick<Storage, "getItem" | "setItem"> | null;
    href?: string;
    now?: number;
    reload?: () => void;
  },
): boolean {
  if (typeof window === "undefined" && !deps) return false;
  const href = deps?.href ?? window.location.href;
  const now = deps?.now ?? Date.now();
  const reloadFn = deps?.reload ?? (() => window.location.reload());

  let storage: Pick<Storage, "getItem" | "setItem"> | null = null;
  if (deps && "storage" in deps) {
    storage = deps.storage ?? null;
  } else {
    try {
      storage = window.sessionStorage;
    } catch {
      storage = null;
    }
  }

  try {
    const raw = storage?.getItem(RELOAD_GUARD_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReloadGuardRecord>;
      if (
        parsed.url === href &&
        typeof parsed.ts === "number" &&
        now - parsed.ts >= 0 &&
        now - parsed.ts < RELOAD_GUARD_TTL_MS
      ) {
        return false;
      }
    }
    storage?.setItem(RELOAD_GUARD_KEY, JSON.stringify({ url: href, ts: now }));
  } catch {
    // If sessionStorage is unavailable (e.g. strict privacy mode), avoid blind loops
    return false;
  }

  reloadFn();
  return true;
}

/**
 * Installs a global Vite `vite:preloadError` listener so stale modulepreload /
 * CSS chunk errors trigger a single clean reload instead of crashing the app.
 */
export function installVitePreloadErrorHandler(): void {
  if (preloadListenerInstalled || typeof window === "undefined") return;
  preloadListenerInstalled = true;

  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    triggerGuardedChunkReload();
  });
}

/**
 * Drop-in replacement for `React.lazy` that transparently recovers from stale
 * post-deploy chunk hashes via a single guarded reload before letting an error
 * reach the top-level `AppErrorBoundary`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await importer();
    } catch (err) {
      if (isChunkLoadError(err) && triggerGuardedChunkReload()) {
        // Keep Suspense fallback visible while browser completes the reload
        return await new Promise<{ default: T }>(() => {});
      }
      throw err;
    }
  });
}
