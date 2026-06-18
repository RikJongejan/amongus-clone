// Shared line-of-sight helpers. The server uses these to validate kills (an
// impostor must actually be able to see the victim) and the bots use them to
// decide when it is safe to strike. Same grid as collision, so sight and
// movement agree.

import { isWalkableTile } from './skeld.js';

export function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

/**
 * True if a straight line between the two points crosses only walkable tiles
 * (i.e. no wall blocks the view). Sampled every few pixels — cheap and accurate
 * enough at our tile size.
 */
export function hasLineOfSight(grid, x1, y1, x2, y2, step = 6) {
  const d = dist(x1, y1, x2, y2);
  if (d === 0) return true;
  const nx = (x2 - x1) / d;
  const ny = (y2 - y1) / d;
  for (let t = 0; t <= d; t += step) {
    if (!isWalkableTile(grid, x1 + nx * t, y1 + ny * t)) return false;
  }
  return isWalkableTile(grid, x2, y2);
}
