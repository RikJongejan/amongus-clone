// Grid A* pathfinding over the walkable tiles. Bots use this to route between
// rooms / task locations. Returns a list of pixel-space waypoints (tile
// centers) from just after the start to the goal, or [] if unreachable.

// Tiny binary min-heap keyed by f-score.
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(node) {
    const a = this.a; a.push(node); let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0; const n = a.length;
      for (;;) { let l = i * 2 + 1, r = l + 1, s = i;
        if (l < n && a[l].f < a[s].f) s = l;
        if (r < n && a[r].f < a[s].f) s = r;
        if (s === i) break; [a[s], a[i]] = [a[i], a[s]]; i = s; } }
    return top;
  }
}

const SQRT2 = Math.SQRT2;

export function findPath(grid, sx, sy, gx, gy) {
  const { cols, rows, cells, tile } = grid;
  const idx = (c, r) => r * cols + c;
  const walk = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && cells[idx(c, r)] === 1;

  let sc = Math.floor(sx / tile), sr = Math.floor(sy / tile);
  let gc = Math.floor(gx / tile), gr = Math.floor(gy / tile);
  if (!walk(sc, sr)) { const n = nearestWalkCell(grid, sc, sr); if (!n) return []; sc = n.c; sr = n.r; }
  if (!walk(gc, gr)) { const n = nearestWalkCell(grid, gc, gr); if (!n) return []; gc = n.c; gr = n.r; }
  if (sc === gc && sr === gr) return [];

  const h = (c, r) => {
    const dx = Math.abs(c - gc), dy = Math.abs(r - gr);
    return (dx + dy) + (SQRT2 - 2) * Math.min(dx, dy); // octile distance
  };

  const open = new Heap();
  const gScore = new Float64Array(cols * rows).fill(Infinity);
  const came = new Int32Array(cols * rows).fill(-1);
  const closed = new Uint8Array(cols * rows);

  const start = idx(sc, sr);
  gScore[start] = 0;
  open.push({ c: sc, r: sr, f: h(sc, sr) });

  const NEI = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2]];

  while (open.size) {
    const cur = open.pop();
    const ci = idx(cur.c, cur.r);
    if (closed[ci]) continue;
    closed[ci] = 1;
    if (cur.c === gc && cur.r === gr) return reconstruct(came, ci, cols, tile);

    for (const [dc, dr, cost] of NEI) {
      const nc = cur.c + dc, nr = cur.r + dr;
      if (!walk(nc, nr)) continue;
      // No diagonal corner cutting.
      if (dc !== 0 && dr !== 0 && (!walk(cur.c + dc, cur.r) || !walk(cur.c, cur.r + dr))) continue;
      const ni = idx(nc, nr);
      if (closed[ni]) continue;
      const tentative = gScore[ci] + cost;
      if (tentative < gScore[ni]) {
        gScore[ni] = tentative;
        came[ni] = ci;
        open.push({ c: nc, r: nr, f: tentative + h(nc, nr) });
      }
    }
  }
  return [];
}

function reconstruct(came, goalIdx, cols, tile) {
  const path = [];
  let i = goalIdx;
  while (i !== -1) {
    const c = i % cols, r = Math.floor(i / cols);
    path.push({ x: c * tile + tile / 2, y: r * tile + tile / 2 });
    i = came[i];
  }
  path.reverse();
  path.shift(); // drop the start cell
  return path;
}

function nearestWalkCell(grid, c, r) {
  const { cols, rows, cells } = grid;
  for (let rad = 1; rad < 20; rad++) {
    for (let dr = -rad; dr <= rad; dr++) {
      for (let dc = -rad; dc <= rad; dc++) {
        const nc = c + dc, nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        if (cells[nr * cols + nc] === 1) return { c: nc, r: nr };
      }
    }
  }
  return null;
}
