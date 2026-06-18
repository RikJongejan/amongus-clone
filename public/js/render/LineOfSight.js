import { isWalkableTile } from '/shared/skeld.js';

/**
 * Computes a visibility polygon by marching rays outward from an origin until
 * each ray hits a solid tile or reaches the view radius. The polygon is later
 * used to "cut" holes in the darkness overlay, producing the Among Us style
 * cone/!circle of vision where walls block sight.
 */
export class LineOfSight {
  constructor(grid) {
    this.grid = grid;
  }

  /**
   * @returns {Array<{x,y}>} ring of world-space points forming the visible area.
   */
  compute(originX, originY, radius, rayCount = 140) {
    const grid = this.grid;
    const step = 5;               // march resolution in pixels
    const points = [];

    for (let i = 0; i < rayCount; i++) {
      const a = (i / rayCount) * Math.PI * 2;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let dist = radius;

      for (let d = step; d <= radius; d += step) {
        const x = originX + dx * d;
        const y = originY + dy * d;
        if (!isWalkableTile(grid, x, y)) {
          // Stop a touch short of the wall so the polygon sits on the floor side.
          dist = Math.max(0, d - step * 0.5);
          break;
        }
      }
      points.push({ x: originX + dx * dist, y: originY + dy * dist });
    }
    return points;
  }
}
