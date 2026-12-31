import { DurableObject } from "cloudflare:workers";
import {
  GuestbookEntrySchema,
  IdSchema,
  MuseumMusicSettingsSchema,
  MuseumRealtimeGrantTypeSchema,
} from "@our-museum/shared";
import { handleRealtimeFetch, type RealtimeWorkerEnv } from "./handler.js";
import { MuseumRoomController, type RoomSqlStorageLike } from "./room.js";
import { MuseumMultiplayerController } from "./museumRoom.js";

export type Env = RealtimeWorkerEnv;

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

    if (request.method === "POST" && url.pathname === "/internal/revoke-grant") {
      const museumId = url.searchParams.get("m") ?? "";
      try {
        const body = (await request.json()) as { grantType?: unknown; grantId?: unknown };
        const parsedType = MuseumRealtimeGrantTypeSchema.safeParse(body.grantType);
        const grantId = typeof body.grantId === "string" ? body.grantId.trim() : "";
        if (!parsedType.success || grantId.length === 0 || grantId.length > 128) {
          return new Response(JSON.stringify({ ok: false, error: "invalid_grant" }), {
            status: 400,
            headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
          });
        }
        const res = this.museumController.revokeGrant(museumId, parsedType.data, grantId);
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

    if (request.method === "POST" && url.pathname === "/internal/music-updated") {
      const museumId = url.searchParams.get("m") ?? "";
      try {
        const body = (await request.json()) as {
          revision?: unknown;
          settings?: unknown;
          songIds?: unknown;
          songDurations?: unknown;
          deletedSongId?: unknown;
        };
        const parsedSettings = MuseumMusicSettingsSchema.safeParse(body.settings);
        const revision = Number(body.revision ?? 0);
        const songIds = Array.isArray(body.songIds)
          ? body.songIds.filter((s): s is string => typeof s === "string" && s.length > 0 && s.length <= 64)
          : null;
        if (!parsedSettings.success || !Number.isFinite(revision) || !songIds) {
          return new Response(JSON.stringify({ ok: false, error: "invalid_music_event" }), {
            status: 400,
            headers: { "Content-Type": "application/json", "X-Robots-Tag": "noindex, nofollow" },
          });
        }
        const songDurations: Record<string, number> = {};
        if (body.songDurations && typeof body.songDurations === "object") {
          for (const [k, v] of Object.entries(body.songDurations as Record<string, unknown>)) {
            if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
              songDurations[k] = v;
            }
          }
        }
        const deletedSongId =
          typeof body.deletedSongId === "string" && body.deletedSongId.length > 0
            ? body.deletedSongId
            : null;
        const res = this.museumController.applyMusicLibraryUpdate(museumId, {
          revision,
          settings: parsedSettings.data,
          songIds,
          songDurations,
          deletedSongId,
        });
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
    return handleRealtimeFetch(request, env);
  },
};
