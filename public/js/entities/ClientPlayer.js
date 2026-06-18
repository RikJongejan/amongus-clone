import { getColorById } from '/shared/constants.js';

/**
 * Client-side view of a player. Holds a render position that is either
 * predicted (local player) or smoothed toward the latest server snapshot
 * (remote players), plus cached visual state for the renderer.
 */
export class ClientPlayer {
  constructor(data, isSelf = false) {
    this.id = data.id;
    this.name = data.name;
    this.colorId = data.colorId;
    this.color = getColorById(data.colorId);
    this.isSelf = isSelf;

    // Render position (what we draw) and the latest authoritative target.
    this.x = data.x;
    this.y = data.y;
    this.serverX = data.x;
    this.serverY = data.y;

    this.facing = data.facing ?? 1;
    this.moving = !!data.moving;
    this.alive = data.alive ?? true;
    this.inVent = !!data.inVent;

    this.animTime = 0;   // walk-cycle phase
  }

  /** Ingest an authoritative snapshot. */
  applyServer(data) {
    this.serverX = data.x;
    this.serverY = data.y;
    this.facing = data.facing ?? this.facing;
    this.moving = !!data.moving;
    this.alive = data.alive ?? this.alive;
    this.inVent = !!data.inVent;
  }

  /** Remote players: ease the render position toward the server target. */
  interpolate(dt) {
    const k = 1 - Math.pow(0.0001, dt); // frame-rate independent smoothing
    this.x += (this.serverX - this.x) * k;
    this.y += (this.serverY - this.y) * k;
    if (this.moving) this.animTime += dt;
  }

  /** Local player: snap if the server and prediction diverge badly. */
  reconcile() {
    const dx = this.serverX - this.x;
    const dy = this.serverY - this.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 120) {            // teleport / vent / big correction
      this.x = this.serverX;
      this.y = this.serverY;
    } else {                     // gentle pull to kill slow drift
      this.x += dx * 0.12;
      this.y += dy * 0.12;
    }
  }
}
