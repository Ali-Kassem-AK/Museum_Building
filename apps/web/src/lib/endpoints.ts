export interface RealtimeEndpoints {
  wsUrl: string;
  healthUrl: string;
}

export function normalizeRealtimeEndpoints(
  rawUrl: string | undefined,
  hostname?: string,
): RealtimeEndpoints | null {
  const trimmed = rawUrl?.trim();

  if (trimmed && trimmed.length > 0) {
    const cleaned = trimmed.replace(/\/+$/, "").replace(/\/ws$/, "");
    let wsBase: string;
    let healthBase: string;

    if (cleaned.startsWith("wss://")) {
      wsBase = cleaned;
      healthBase = "https://" + cleaned.slice("wss://".length);
    } else if (cleaned.startsWith("https://")) {
      wsBase = "wss://" + cleaned.slice("https://".length);
      healthBase = cleaned;
    } else if (
      cleaned.startsWith("ws://localhost") ||
      cleaned.startsWith("ws://127.0.0.1") ||
      cleaned.startsWith("http://localhost") ||
      cleaned.startsWith("http://127.0.0.1")
    ) {
      wsBase = cleaned.replace(/^http:\/\//, "ws://");
      healthBase = cleaned.replace(/^ws:\/\//, "http://");
    } else if (cleaned.startsWith("ws://")) {
      wsBase = "wss://" + cleaned.slice("ws://".length);
      healthBase = "https://" + cleaned.slice("ws://".length);
    } else if (cleaned.startsWith("http://")) {
      wsBase = "wss://" + cleaned.slice("http://".length);
      healthBase = "https://" + cleaned.slice("http://".length);
    } else {
      wsBase = `wss://${cleaned}`;
      healthBase = `https://${cleaned}`;
    }

    return {
      wsUrl: `${wsBase}/ws`,
      healthUrl: `${healthBase}/health`,
    };
  }

  // Only allow localhost fallback during local development (Wrangler dev default port 8787)
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return {
      wsUrl: "ws://localhost:8787/ws",
      healthUrl: "http://localhost:8787/health",
    };
  }

  return null;
}

export function getRealtimeEndpoints(): RealtimeEndpoints | null {
  const configured = import.meta.env.VITE_REALTIME_URL as string | undefined;
  const hostname = typeof window !== "undefined" ? window.location.hostname : undefined;
  return normalizeRealtimeEndpoints(configured, hostname);
}

/**
 * Normalizes the Museum API base URL.
 * Under same-origin Cloudflare Workers Static Assets hosting, defaults to `window.location.origin`
 * when `VITE_API_URL` is unset so HttpOnly SameSite=Lax cookies flow seamlessly.
 */
export function normalizeApiBaseUrl(
  rawUrl: string | undefined,
  hostname?: string,
  origin?: string,
): string | null {
  const trimmed = rawUrl?.trim();
  if (trimmed && trimmed.length > 0) {
    const cleaned = trimmed.replace(/\/+$/, "");
    if (cleaned.startsWith("https://") || cleaned.startsWith("http://")) {
      return cleaned;
    }
    return `https://${cleaned}`;
  }
  if (origin && (origin.startsWith("https://") || origin.startsWith("http://"))) {
    return origin.replace(/\/+$/, "");
  }
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return "http://127.0.0.1:8788";
  }
  return null;
}

export function getApiBaseUrl(): string | null {
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  const hostname = typeof window !== "undefined" ? window.location.hostname : undefined;
  const origin = typeof window !== "undefined" ? window.location.origin : undefined;
  return normalizeApiBaseUrl(configured, hostname, origin);
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

export function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

const preconnectedOrigins = new Set<string>();

/**
 * Injects a deduplicated `<link rel="preconnect">` for an origin strictly on routes that use it
 * (Creator / Guest / Walk), keeping Landing free of unnecessary third-party connections (R-070).
 */
export function ensureOriginPreconnect(rawUrl: string | null | undefined): void {
  if (typeof document === "undefined" || !rawUrl) return;
  try {
    const normalized = rawUrl.replace(/^wss:\/\//i, "https://").replace(/^ws:\/\//i, "http://");
    const origin = new URL(normalized).origin;
    if (origin === window.location.origin || preconnectedOrigins.has(origin)) return;
    preconnectedOrigins.add(origin);
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = origin;
    link.crossOrigin = "anonymous";
    document.head.appendChild(link);
  } catch {
    // Ignore malformed URLs
  }
}
