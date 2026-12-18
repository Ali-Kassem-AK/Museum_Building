export function getRealtimeWsUrl(): string {
  const configured = import.meta.env.VITE_REALTIME_URL as string | undefined;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return "ws://localhost:7860";
    }
  }
  return configured && configured.trim().length > 0
    ? configured.trim()
    : "wss://aliiis-museum-realtime.hf.space";
}

export function getRealtimeHealthUrl(): string {
  const ws = getRealtimeWsUrl();
  return ws.replace(/^wss:/, "https:").replace(/^ws:/, "http:").replace(/\/$/, "") + "/health";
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
