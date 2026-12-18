import { DurableObject } from "cloudflare:workers";
import { SchemaVersionSchema } from "@our-museum/shared";
import {
  RoomCodeSchema,
  buildCorsHeaders,
  isHttpOriginAllowed,
  isWebSocketOriginAllowed,
  parseAllowedOrigins,
} from "./protocol.js";
import { MuseumRoomController, type RoomSqlStorageLike } from "./room.js";

export interface Env {
  MUSEUM_ROOMS: DurableObjectNamespace;
  CORS_ORIGINS?: string;
}

export class MuseumRoom extends DurableObject<Env> {
  private readonly controller: MuseumRoomController;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.controller = new MuseumRoomController(
      ctx,
      ctx.storage.sql as unknown as RoomSqlStorageLike,
    );
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response(JSON.stringify({ ok: false, error: "expected_websocket" }), {
        status: 426,
        headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
      });
    }
    return this.controller.handleWebSocketUpgrade(request);
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    this.controller.handleMessage(ws, message);
  }

  override async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    this.controller.handleClose(ws, code, reason);
  }

  override async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    this.controller.handleClose(ws, 1011, "socket_error");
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
          version: "0.1.0",
          contractVersion: SchemaVersionSchema.parse("1.0.0"),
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
