import { MapSchema, Schema, defineTypes } from "@colyseus/schema";

export class PlayerState extends Schema {
  declare x: number;
  declare z: number;
  declare rotY: number;
  declare role: string;
  declare color: string;

  constructor() {
    super();
    this.x = 0;
    this.z = 0;
    this.rotY = 0;
    this.role = "host";
    this.color = "#E86A8A";
  }
}

defineTypes(PlayerState, {
  x: "number",
  z: "number",
  rotY: "number",
  role: "string",
  color: "string",
});

export class SpikeRoomState extends Schema {
  declare roomCode: string;
  declare players: MapSchema<PlayerState>;

  constructor() {
    super();
    this.roomCode = "demo";
    this.players = new MapSchema<PlayerState>();
  }
}

defineTypes(SpikeRoomState, {
  roomCode: "string",
  players: { map: PlayerState },
});
