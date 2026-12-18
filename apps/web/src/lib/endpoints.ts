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
    const cleaned = trimmed.replace(/\/+$/, "");
    let wsUrl: string;
    let healthBase: string;

    if (cleaned.startsWith("wss://")) {
      wsUrl = cleaned;
      healthBase = "https://" + cleaned.slice("wss://".length);
    } else if (cleaned.startsWith("https://")) {
      wsUrl = "wss://" + cleaned.slice("https://".length);
      healthBase = cleaned;
    } else if (
      cleaned.startsWith("ws://localhost") ||
      cleaned.startsWith("ws://127.0.0.1") ||
      cleaned.startsWith("http://localhost") ||
      cleaned.startsWith("http://127.0.0.1")
    ) {
      wsUrl = cleaned.replace(/^http:\/\//, "ws://");
      healthBase = cleaned.replace(/^ws:\/\//, "http://");
    } else if (cleaned.startsWith("ws://")) {
      // Enforce WSS for non-localhost endpoints
      wsUrl = "wss://" + cleaned.slice("ws://".length);
      healthBase = "https://" + cleaned.slice("ws://".length);
    } else if (cleaned.startsWith("http://")) {
      wsUrl = "wss://" + cleaned.slice("http://".length);
      healthBase = "https://" + cleaned.slice("http://".length);
    } else {
      wsUrl = `wss://${cleaned}`;
      healthBase = `https://${cleaned}`;
    }

    return {
      wsUrl,
      healthUrl: `${healthBase}/health`,
    };
  }

  // Only allow localhost fallback during local development — never silently fall back
  // to an unavailable remote Hugging Face Docker Space URL.
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return {
      wsUrl: "ws://localhost:7860",
      healthUrl: "http://localhost:7860/health",
    };
  }

  return null;
}

export function getRealtimeEndpoints(): RealtimeEndpoints | null {
  const configured = import.meta.env.VITE_REALTIME_URL as string | undefined;
  const hostname = typeof window !== "undefined" ? window.location.hostname : undefined;
  return normalizeRealtimeEndpoints(configured, hostname);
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
