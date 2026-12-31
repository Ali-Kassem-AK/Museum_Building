/**
 * Resolves a public static asset path relative to the app root (`import.meta.env.BASE_URL`,
 * defaulting to `"/"`), never relative to the current browser route pathname.
 *
 * Prevents nested History-API routes (e.g. `/museums/:id` or `/create/:id`) from resolving
 * `./themes/...` to `/museums/themes/...`, which would hit Cloudflare's SPA `index.html`
 * fallback (`200 text/html`) instead of the actual binary `.glb` / `.webp` asset.
 */
export function resolvePublicAssetUrl(relativePath: string): string {
  const clean = relativePath
    .trim()
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "");
  const rawBase =
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  const base = rawBase.startsWith("/") ? rawBase : "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}${clean}`;
}
