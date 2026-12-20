import { DurableObject } from "cloudflare:workers";
import {
  GuestbookEntrySchema,
  IdSchema,
  MUSEUM_RT_MAX_PLAYERS_LIMIT,
  MuseumRoomIdSchema,
  SchemaVersionSchema,
  verifyInternalRealtimeAuthHeader,
  type InternalRealtimeAction,
} from "@our-museum/shared";
import {
  RoomCodeSchema,
  buildCorsHeaders,
  isHttpOriginAllowed,
  isWebSocketOriginAllowed,
  parseAllowedOrigins,
} from "./protocol.js";
import { MuseumRoomController, type RoomSqlStorageLike } from "./room.js";
import { MuseumMultiplayerController } from "./museumRoom.js";

export interface Env {
  MUSEUM_ROOMS: DurableObjectNamespace;
  /** Server-side HMAC secret shared with `our-museum-api` for Phase 6 room tickets & internal revocation. */
  REALTIME_TICKET_SECRET?: string;
  CORS_ORIGINS?: string;
}

export class MuseumRoom extends DurableObject<Env> {
  private readonly legacyController: MuseumRoomController;
  private readonly museumController: MuseumMultiplayerController;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql as unknown as RoomSqlStorageLike;
    this.legacyController = new MuseumRoomController(ctx, sql);
    this.museumController = new MuseumMultiplayerController(
      ctx,
      sql,
      env.REALTIME_TICKET_SECRET ?? "",
    );
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Authenticated internal admin routes (already HMAC-verified at Worker edge; double-checked here)
    if (request.method === "POST" && url.pathname === "/internal/revoke-guest") {
      const museumId = url.searchParams.get("m") ?? "";
      const res = this.museumController.revokeGuest(museumId);
      return new Response(JSON.stringify({ ok: true, ...res }), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
      });
    }

    if (request.method === "POST" && url.pathname === "/internal/close") {
      const museumId = url.searchParams.get("m") ?? "";
      const res = this.museumController.closeRoom(museumId);
      return new Response(JSON.stringify({ ok: true, ...res }), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
      });
    }

    if (request.method === "POST" && url.pathname === "/internal/guestbook-added") {
      const museumId = url.searchParams.get("m") ?? "";
      try {
        const body = (await request.json()) as { entry?: unknown; revision?: number };
        const parsedEntry = GuestbookEntrySchema.safeParse(body.entry);
        const revision = Number(body.revision ?? 0);
        if (!parsedEntry.success || !Number.isFinite(revision)) {
          return new Response(JSON.stringify({ ok: false, error: "invalid_guestbook_event" }), {
            status: 400,
            headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
          });
        }
        const res = this.museumController.broadcastGuestbookAdded(
          museumId,
          parsedEntry.data,
          revision,
        );
        return new Response(JSON.stringify({ ok: true, ...res }), {
          status: 200,
          headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
        });
      } catch {
        return new Response(JSON.stringify({ ok: false, error: "invalid_json" }), {
          status: 400,
          headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
        });
      }
    }

    if (request.method === "POST" && url.pathname === "/internal/guestbook-deleted") {
      const museumId = url.searchParams.get("m") ?? "";
      try {
        const body = (await request.json()) as { entryId?: unknown; revision?: number };
        const parsedEntryId = IdSchema.safeParse(body.entryId);
        const revision = Number(body.revision ?? 0);
        if (!parsedEntryId.success || !Number.isFinite(revision)) {
          return new Response(JSON.stringify({ ok: false, error: "invalid_guestbook_event" }), {
            status: 400,
            headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
          });
        }
        const res = this.museumController.broadcastGuestbookDeleted(
          museumId,
          parsedEntryId.data,
          revision,
        );
        return new Response(JSON.stringify({ ok: true, ...res }), {
          status: 200,
          headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
        });
      } catch {
        return new Response(JSON.stringify({ ok: false, error: "invalid_json" }), {
          status: 400,
          headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
        });
      }
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response(JSON.stringify({ ok: false, error: "expected_websocket" }), {
        status: 426,
        headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
      });
    }

    if (url.pathname === "/ws/museum") {
      const museumId = url.searchParams.get("m") ?? "";
      return this.museumController.handleWebSocketUpgrade(museumId);
    }

    // Legacy Phase 0 Spike B route
    return this.legacyController.handleWebSocketUpgrade(request);
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const handled = await this.museumController.handleMessage(ws, message);
    if (!handled) {
      this.legacyController.handleMessage(ws, message);
    }
  }

  override async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    const handled = this.museumController.handleClose(ws, code, reason);
    if (!handled) {
      this.legacyController.handleClose(ws, code, reason);
    }
  }

  override async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    const handled = this.museumController.handleClose(ws, 1011, "socket_error");
    if (!handled) {
      this.legacyController.handleClose(ws, 1011, "socket_error");
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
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

    // Authenticated internal Worker-to-Worker room revocation, closure, & guestbook broadcast endpoints
    const internalMatch =
      /^\/internal\/rooms\/([^/]+)\/(revoke-guest|close|guestbook-added|guestbook-deleted)$/.exec(
        url.pathname,
      );
    if (request.method === "POST" && internalMatch) {
      const museumId = decodeURIComponent(internalMatch[1]!);
      const actionPath = internalMatch[2] as
        | "revoke-guest"
        | "close"
        | "guestbook-added"
        | "guestbook-deleted";
      const parsedId = MuseumRoomIdSchema.safeParse(museumId);
      if (!parsedId.success) {
        return new Response(JSON.stringify({ ok: false, error: "invalid_museum_id" }), {
          status: 400,
          headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
        });
      }
      const actionMap: Record<typeof actionPath, InternalRealtimeAction> = {
        "revoke-guest": "revoke_guest",
        close: "close_room",
        "guestbook-added": "guestbook_added",
        "guestbook-deleted": "guestbook_deleted",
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
        actionPath === "guestbook-added" || actionPath === "guestbook-deleted"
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

    // Legacy Phase 0 Spike B WebSocket endpoint
    if (url.pathname === "/ws") {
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

      const rawRoom = url.searchParams.get("room") ?? "love-1";
      const parsedRoom = RoomCodeSchema.safeParse(rawRoom);
      if (!parsedRoom.success) {
        return new Response(JSON.stringify({ ok: false, error: "invalid_room_code" }), {
          status: 400,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });
      }

      const id = env.MUSEUM_ROOMS.idFromName(parsedRoom.data);
      const stub = env.MUSEUM_ROOMS.get(id);
      return stub.fetch(request);
    }

    return new Response(JSON.stringify({ ok: false, error: "not_found" }), {
      status: 404,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  },
};
