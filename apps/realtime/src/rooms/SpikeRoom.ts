import colyseus, { type Client } from "colyseus";
const { Room } = colyseus;
import { z } from "zod";
import { PlayerState, SpikeRoomState } from "./SpikeState.js";

const MovePayloadSchema = z.object({
  x: z.number().finite().min(-6.5).max(6.5),
  z: z.number().finite().min(-4.5).max(4.5),
  rotY: z.number().finite().min(-360).max(360).optional(),
});

const PingPayloadSchema = z.object({
  t: z.union([z.number().finite(), z.bigint()]).transform((v) => Number(v)),
});

const JoinOptionsSchema = z.object({
  roomCode: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/)
    .default("love-1"),
});

export class SpikeRoom extends Room<SpikeRoomState> {
  override maxClients = 2;

  override onCreate(options: unknown): void {
    const parsed = JoinOptionsSchema.safeParse(options ?? {});
    const roomCode = parsed.success ? parsed.data.roomCode : "love-1";

    this.setPatchRate(66); // ~15 Hz state updates
    const state = new SpikeRoomState();
    state.roomCode = roomCode;
    this.setState(state);

    this.onMessage("move", (client, payload: unknown) => {
      const result = MovePayloadSchema.safeParse(payload);
      if (!result.success) return;
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      player.x = result.data.x;
      player.z = result.data.z;
      if (result.data.rotY !== undefined) {
        player.rotY = result.data.rotY;
      }
    });

    this.onMessage("rtt_ping", (client, payload: unknown) => {
      const result = PingPayloadSchema.safeParse(payload);
      if (!result.success) return;
      client.send("rtt_pong", { t: result.data.t, serverTime: Date.now() });
    });
  }

  override onJoin(client: Client): void {
    const player = new PlayerState();
    const existingRoles = Array.from(this.state.players.values()).map((p) => p.role);
    const isHost = !existingRoles.includes("host");
    player.role = isHost ? "host" : "guest";
    player.color = isHost ? "#6C9BD2" : "#E86A8A";
    player.x = isHost ? -1.5 : 1.5;
    player.z = 0;
    player.rotY = 0;
    this.state.players.set(client.sessionId, player);
  }

  override onLeave(client: Client): void {
    this.state.players.delete(client.sessionId);
  }
}
