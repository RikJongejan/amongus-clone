// Tile-grid collision shared by server and client. The player is treated as an
// axis-aligned box (half extents HW x HH) and resolved against solid tiles one
// axis at a time — the standard, robust top-down/platformer technique that
// never lets a fast-moving body tunnel through a wall or stick on corners.

import { isWalkableTile } from './skeld.js';

// Collision box half-extents. Kept under one tile (TILE/2 = 10) so a body can
// occupy ANY walkable tile centre — this is what lets grid A* paths (which run
// through tile centres, incl. 2-tile/40px doorways) be physically followable by
// bots, and it mirrors Among Us where the real hitbox is much smaller than the
// drawn sprite.
export const PLAYER_HW = 9;  // half width  of the collision box
export const PLAYER_HH = 9;  // half height of the collision box

function boxOverlapsRect(x, y, r) {
  return (
    x + PLAYER_HW > r.x && x - PLAYER_HW < r.x + r.w &&
    y + PLAYER_HH > r.y && y - PLAYER_HH < r.y + r.h
  );
}

/**
 * Is the player's whole collision box on walkable tiles at (x, y), and clear of
 * any dynamic solid rect (e.g. closed sabotage doors)?
 */
function boxFree(grid, x, y, solidRects = null) {
  const t = grid.tile;
  // Sample the four corners plus edge midpoints so boxes wider than a tile
  // can't straddle a thin wall undetected.
  const xs = [x - PLAYER_HW, x, x + PLAYER_HW];
  const ys = [y - PLAYER_HH, y, y + PLAYER_HH];
  for (const sx of xs) {
    for (const sy of ys) {
      if (!isWalkableTile(grid, sx, sy)) return false;
    }
  }
  // Guard against boxes taller/wider than the tile by sampling every tile step.
  for (let sx = x - PLAYER_HW; sx < x + PLAYER_HW; sx += t) {
    if (!isWalkableTile(grid, sx, y - PLAYER_HH) || !isWalkableTile(grid, sx, y + PLAYER_HH)) return false;
  }
  for (let sy = y - PLAYER_HH; sy < y + PLAYER_HH; sy += t) {
    if (!isWalkableTile(grid, x - PLAYER_HW, sy) || !isWalkableTile(grid, x + PLAYER_HW, sy)) return false;
  }
  if (solidRects) {
    for (const r of solidRects) if (boxOverlapsRect(x, y, r)) return false;
  }
  return true;
}

/**
 * Move a body by (dx, dy) against the grid, resolving each axis independently
 * so that sliding along walls feels natural. Mutates and returns `body`
 * ({ x, y }). Uses small sub-steps so large deltas can't tunnel.
 */
export function moveAndCollide(grid, body, dx, dy, solidRects = null) {
  const STEP = grid.tile * 0.5;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / STEP));
  const sx = dx / steps;
  const sy = dy / steps;

  for (let i = 0; i < steps; i++) {
    // X axis
    if (sx !== 0) {
      const nx = body.x + sx;
      if (boxFree(grid, nx, body.y, solidRects)) body.x = nx;
    }
    // Y axis
    if (sy !== 0) {
      const ny = body.y + sy;
      if (boxFree(grid, body.x, ny, solidRects)) body.y = ny;
    }
  }
  return body;
}

/** Snap a point to the nearest walkable position (used for safe spawns). */
export function nearestWalkable(grid, x, y, maxRadius = 1200) {
  if (boxFree(grid, x, y)) return { x, y };
  const half = grid.tile / 2;
  for (let r = half; r <= maxRadius; r += half) {
    // Finer angular step as the radius grows keeps coverage dense.
    const step = Math.min(Math.PI / 4, grid.tile / r);
    for (let a = 0; a < Math.PI * 2; a += step) {
      const nx = x + Math.cos(a) * r;
      const ny = y + Math.sin(a) * r;
      if (boxFree(grid, nx, ny)) return { x: nx, y: ny };
    }
  }
  return { x, y };
}

export { boxFree };
