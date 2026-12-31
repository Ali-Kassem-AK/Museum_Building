import {
  MUSEUM_RT_MAX_PLAYERS_LIMIT,
  MuseumRoomIdSchema,
  SchemaVersionSchema,
  verifyInternalRealtimeAuthHeader,
  type InternalRealtimeAction,
} from "@our-museum/shared";
import {
  buildCorsHeaders,
  isHttpOriginAllowed,
  isWebSocketOriginAllowed,
  parseAllowedOrigins,
} from "./protocol.js";

export interface RealtimeWorkerEnv {
  MUSEUM_ROOMS: DurableObjectNamespace;
  /** Server-side HMAC secret shared with `our-museum-api` for Phase 6 room tickets & internal revocation. */
  REALTIME_TICKET_SECRET?: string;
  CORS_ORIGINS?: string;
}

/**
 * Worker HTTP/WebSocket entry handler for `our-museum-realtime`.
 * Extracted from `index.ts` so the exact edge routing logic (including `/ws?room=` disablement)
 * is directly unit-tested without requiring the `cloudflare:workers` runtime shim.
 */
export async function handleRealtimeFetch(
  request: Request,
  env: RealtimeWorkerEnv,
): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const allowedOrigins = parseAllowedOrigins(env.CORS_ORIGINS);
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);

  if (request.method === "OPTIONS") {
    if (!isHttpOriginAllowed(origin, allowedOrigins)) {
      return new Response(null, { status: 403, headers: { "X-Robots-Tag": "noindex, nofollow" } });
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (url.pathname === "/robots.txt") {
    return new Response("User-agent: *\nDisallow: /\n", {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" },
    });
  }

  if (url.pathname === "/health") {
    return new Response(
      JSON.stringify({
        ok: true,
        service: "museum-realtime-edge",
        runtime: "cloudflare-workers-do",
        version: "0.4.0",
        phase: 7,
        protocolVersions: [1, 2],
        maxPlayersLimit: MUSEUM_RT_MAX_PLAYERS_LIMIT,
        contractVersion: SchemaVersionSchema.parse("1.0.0"),
        ticketAuthConfigured: Boolean(
          env.REALTIME_TICKET_SECRET && env.REALTIME_TICKET_SECRET.length >= 16,
        ),
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          ...corsHeaders,
        },
      },
    );
  }

  // Authenticated internal Worker-to-Worker room revocation, closure, guestbook & music broadcast endpoints
  const internalMatch =
    /^\/internal\/rooms\/([^/]+)\/(revoke-guest|revoke-grant|close|guestbook-added|guestbook-deleted|music-updated)$/.exec(
      url.pathname,
    );
  if (request.method === "POST" && internalMatch) {
    const museumId = decodeURIComponent(internalMatch[1]!);
    const actionPath = internalMatch[2] as
      | "revoke-guest"
      | "revoke-grant"
      | "close"
      | "guestbook-added"
      | "guestbook-deleted"
      | "music-updated";
    const parsedId = MuseumRoomIdSchema.safeParse(museumId);
    if (!parsedId.success) {
      return new Response(JSON.stringify({ ok: false, error: "invalid_museum_id" }), {
        status: 400,
        headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
      });
    }
    const actionMap: Record<typeof actionPath, InternalRealtimeAction> = {
      "revoke-guest": "revoke_guest",
      "revoke-grant": "revoke_grant",
      close: "close_room",
      "guestbook-added": "guestbook_added",
      "guestbook-deleted": "guestbook_deleted",
      "music-updated": "music_updated",
    };
    const action = actionMap[actionPath];
    const ok = await verifyInternalRealtimeAuthHeader(
      env.REALTIME_TICKET_SECRET ?? "",
      request.headers.get("X-Internal-Auth"),
      action,
      parsedId.data,
    );
    if (!ok) {
      return new Response(JSON.stringify({ ok: false, error: "forbidden" }), {
        status: 403,
        headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
      });
    }
    const id = env.MUSEUM_ROOMS.idFromName(`museum:${parsedId.data}`);
    const stub = env.MUSEUM_ROOMS.get(id);
    const forwardBody =
      actionPath === "guestbook-added" ||
      actionPath === "guestbook-deleted" ||
      actionPath === "revoke-grant" ||
      actionPath === "music-updated"
        ? await request.text()
        : "{}";
    return stub.fetch(
      `https://museum-room.internal/internal/${actionPath}?m=${encodeURIComponent(parsedId.data)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: forwardBody,
      },
    );
  }

  // Phase 6 authenticated private museum WebSocket endpoint (zero credentials in URL!)
  if (url.pathname === "/ws/museum") {
    if (!isWebSocketOriginAllowed(origin, allowedOrigins)) {
      return new Response(JSON.stringify({ ok: false, error: "origin_not_allowed" }), {
        status: 403,
        headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
      });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response(JSON.stringify({ ok: false, error: "expected_websocket" }), {
        status: 426,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }
    const rawMuseumId = url.searchParams.get("m") ?? "";
    const parsedMuseum = MuseumRoomIdSchema.safeParse(rawMuseumId);
    if (!parsedMuseum.success) {
      return new Response(JSON.stringify({ ok: false, error: "invalid_museum_id" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }
    // Strictly isolated Durable Object namespace prefix `museum:` so Spike B rooms can NEVER collide!
    const id = env.MUSEUM_ROOMS.idFromName(`museum:${parsedMuseum.data}`);
    const stub = env.MUSEUM_ROOMS.get(id);
    return stub.fetch(request);
  }

  // Legacy unauthenticated /ws?room= spike route is permanently disabled.
  return new Response(JSON.stringify({ ok: false, error: "not_found" }), {
    status: 404,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}
