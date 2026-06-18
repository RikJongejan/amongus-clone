// Authoritative server-side representation of a single player (human or bot).
// The client never trusts its own copy for anything that matters; the server
// owns position, role, alive status, etc. and broadcasts snapshots.

export class ServerPlayer {
  constructor(id, name, colorId, { isBot = false } = {}) {
    this.id = id;            // socket id for humans, synthetic id for bots
    this.name = name;
    this.colorId = colorId;

    // Lobby state
    this.isHost = false;
    this.isBot = isBot;
    this.ready = isBot;      // bots are always "ready"

    // In-game state (populated in Step 2)
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.facing = 1;         // 1 = right, -1 = left
    this.moving = false;
    this.role = null;
    this.alive = true;
    this.inVent = false;
    this.ventId = null;      // which vent we're hiding in

    // Tasks (Step 3). Each entry: { id, type, room, x, y, done }.
    this.tasks = [];
    this.killCooldown = 0;   // seconds remaining before this impostor may kill
    this.emergenciesUsed = 0; // emergency meetings this player has called

    // Bot AI memory (Step 4) — only used for bots.
    this.ai = null;
  }

  get tasksDone() {
    return this.tasks.filter((t) => t.done).length;
  }

  get tasksTotal() {
    return this.tasks.length;
  }

  /** Lobby-level info shared with every client. */
  serializeLobby() {
    return {
      id: this.id,
      name: this.name,
      colorId: this.colorId,
      isHost: this.isHost,
      isBot: this.isBot,
      ready: this.ready,
    };
  }

  /**
   * In-game snapshot. `forSelf` / role-aware filtering (e.g. hiding who the
   * impostors are) is applied by the Room before sending — this is the raw
   * transform-level data every client needs to render the player.
   */
  serializeState() {
    return {
      id: this.id,
      name: this.name,
      colorId: this.colorId,
      x: Math.round(this.x),
      y: Math.round(this.y),
      facing: this.facing,
      moving: this.moving,
      alive: this.alive,
      inVent: this.inVent,
    };
  }
}

let BODY_SEQ = 0;

/** A reportable corpse left where a player was killed. */
export class Body {
  constructor(player) {
    this.id = `body-${++BODY_SEQ}`;
    this.playerId = player.id;
    this.colorId = player.colorId;
    this.x = player.x;
    this.y = player.y;
  }

  serialize() {
    return { id: this.id, colorId: this.colorId, x: Math.round(this.x), y: Math.round(this.y) };
  }
}
