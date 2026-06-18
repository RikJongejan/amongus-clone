// Verifies the Skeld grid is sound: every room is reachable from the spawn
// (no soft-locks), spawn area is walkable, and walls actually block movement.
import { buildGrid, ROOMS, roomCenter, TILE, isWalkableTile, getRoomById } from '../shared/skeld.js';
import { moveAndCollide, boxFree, nearestWalkable } from '../shared/physics.js';

const assert = (cond, msg) => { if (!cond) { console.error('✗ FAIL:', msg); process.exit(1); } else console.log('✓', msg); };

const grid = buildGrid();
console.log(`   grid ${grid.cols}x${grid.rows} tiles @ ${TILE}px`);

// --- 1. Flood fill from the cafeteria center; assert all rooms reachable. ---
const start = roomCenter(getRoomById('cafeteria'));
const sc = Math.floor(start.x / TILE);
const sr = Math.floor(start.y / TILE);
assert(grid.cells[sr * grid.cols + sc] === 1, 'spawn (cafeteria center) is walkable');

const seen = new Uint8Array(grid.cols * grid.rows);
const stack = [[sc, sr]];
seen[sr * grid.cols + sc] = 1;
let reachable = 0;
while (stack.length) {
  const [c, r] = stack.pop();
  reachable++;
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nc = c + dc, nr = r + dr;
    if (nc < 0 || nr < 0 || nc >= grid.cols || nr >= grid.rows) continue;
    const idx = nr * grid.cols + nc;
    if (seen[idx] || grid.cells[idx] !== 1) continue;
    seen[idx] = 1;
    stack.push([nc, nr]);
  }
}
console.log(`   flood fill reached ${reachable} walkable tiles`);

let totalWalkable = 0;
for (let i = 0; i < grid.cells.length; i++) totalWalkable += grid.cells[i];
assert(reachable === totalWalkable,
  `all ${totalWalkable} walkable tiles reachable from spawn (got ${reachable}) — no isolated pockets`);

for (const room of ROOMS) {
  const ctr = roomCenter(room);
  const c = Math.floor(ctr.x / TILE), r = Math.floor(ctr.y / TILE);
  assert(seen[r * grid.cols + c] === 1, `room "${room.name}" reachable from spawn`);
}

// --- 2. Collision: a body cannot pass through a solid wall. ---
// Push hard to the left from cafeteria center; box must stop at the wall.
const body = { x: start.x, y: start.y };
for (let i = 0; i < 200; i++) moveAndCollide(grid, body, -50, 0);
assert(boxFree(grid, body.x, body.y), 'body stays on walkable tiles after slamming a wall');
assert(body.x > 0 && body.x < start.x, `body was stopped by a wall (x=${Math.round(body.x)})`);

// Body driven into solid space should never end up inside a wall.
const body2 = { x: start.x, y: start.y };
for (let i = 0; i < 400; i++) {
  moveAndCollide(grid, body2, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60);
  if (!boxFree(grid, body2.x, body2.y)) {
    console.error('✗ FAIL: random walk left the body inside a wall', body2);
    process.exit(1);
  }
}
console.log('✓ 400-step random walk never penetrated a wall');

// --- 3. nearestWalkable rescues an out-of-bounds point. ---
const rescued = nearestWalkable(grid, -100, -100);
assert(boxFree(grid, rescued.x, rescued.y), 'nearestWalkable returns a valid position');

console.log('\n🎉 Map connectivity & collision checks passed.');
