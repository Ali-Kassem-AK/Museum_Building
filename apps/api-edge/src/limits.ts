export const MAX_MUSEUM_JSON_BYTES = 2 * 1024 * 1024; // 2 MiB (accommodates 500-photo campus layouts)
export const MAX_CONTROL_JSON_BYTES = 64 * 1024; // 64 KiB for share/upload-url/finalize control payloads
export const MAX_AI_JSON_BYTES = 16 * 1024; // 16 KiB cap for text-only AI recommendation requests

export type BodyReadResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; status: number; code: string; message: string };

/**
 * Reads a Request body with strict byte-cap protection against BOTH oversized Content-Length
 * headers AND missing/spoofed Content-Length streams. Cancels the stream immediately on overflow.
 */
export async function readBinaryBodyWithLimit(
  request: Request,
  maxBytes: number,
  options: { onHeartbeat?: () => Promise<boolean> | boolean; heartbeatIntervalMs?: number } = {},
): Promise<BodyReadResult> {
  const rawLen = request.headers.get("Content-Length");
  if (rawLen !== null) {
    if (!/^\d+$/.test(rawLen.trim())) {
      try {
        await request.body?.cancel();
      } catch {
        // Ignore stream cancellation error
      }
      return {
        ok: false,
        status: 400,
        code: "INVALID_CONTENT_LENGTH",
        message: "Invalid Content-Length header.",
      };
    }
    const declaredBytes = Number(rawLen.trim());
    if (!Number.isSafeInteger(declaredBytes) || declaredBytes > maxBytes) {
      try {
        await request.body?.cancel();
      } catch {
        // Ignore stream cancellation error
      }
      return {
        ok: false,
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        message: `Request body exceeds maximum allowed size (${maxBytes} bytes).`,
      };
    }
  }

  if (!request.body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let lastHeartbeatAt = Date.now();
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 20_000;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          status: 413,
          code: "PAYLOAD_TOO_LARGE",
          message: `Request body exceeds maximum allowed size (${maxBytes} bytes).`,
        };
      }
      chunks.push(value);
      if (options.onHeartbeat && Date.now() - lastHeartbeatAt >= heartbeatIntervalMs) {
        lastHeartbeatAt = Date.now();
        const stillOwned = await options.onHeartbeat();
        if (!stillOwned) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            status: 409,
            code: "UPLOAD_ALREADY_USED",
            message: "Signed upload session was superseded while uploading.",
          };
        }
      }
    }
  } catch {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel error
    }
    return {
      ok: false,
      status: 400,
      code: "BODY_READ_FAILED",
      message: "Request upload stream was interrupted.",
    };
  }

  if (chunks.length === 0) return { ok: true, bytes: new Uint8Array(0) };
  if (chunks.length === 1) return { ok: true, bytes: chunks[0]! };
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}
