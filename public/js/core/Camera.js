import { WORLD } from '/shared/skeld.js';

/**
 * Follows a world-space target and converts between world and screen space.
 * Clamps to the world bounds when the viewport is smaller than the map, and
 * centers the map when the viewport is larger.
 */
export class Camera {
  constructor() {
    this.x = 0;          // world coord at the top-left of the screen
    this.y = 0;
    this.zoom = 1;
    this.vw = 0;         // viewport size in pixels
    this.vh = 0;
  }

  setViewport(w, h) { this.vw = w; this.vh = h; }

  /** Smoothly track a world-space point (the local player). */
  follow(tx, ty, snap = false) {
    const halfW = this.vw / (2 * this.zoom);
    const halfH = this.vh / (2 * this.zoom);

    let desiredX = tx - halfW;
    let desiredY = ty - halfH;

    // Clamp horizontally
    if (WORLD.w * this.zoom <= this.vw) desiredX = (WORLD.w - this.vw / this.zoom) / 2;
    else desiredX = Math.max(0, Math.min(desiredX, WORLD.w - this.vw / this.zoom));
    // Clamp vertically
    if (WORLD.h * this.zoom <= this.vh) desiredY = (WORLD.h - this.vh / this.zoom) / 2;
    else desiredY = Math.max(0, Math.min(desiredY, WORLD.h - this.vh / this.zoom));

    if (snap) { this.x = desiredX; this.y = desiredY; }
    else {
      this.x += (desiredX - this.x) * 0.15;
      this.y += (desiredY - this.y) * 0.15;
    }
  }

  worldToScreen(wx, wy) {
    return { x: (wx - this.x) * this.zoom, y: (wy - this.y) * this.zoom };
  }

  screenToWorld(sx, sy) {
    return { x: sx / this.zoom + this.x, y: sy / this.zoom + this.y };
  }
}
