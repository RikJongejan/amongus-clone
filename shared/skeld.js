// The Skeld — map definition shared by server (authoritative collision) and
// client (rendering + line-of-sight). The map is authored as a set of
// axis-aligned WALKABLE rectangles (rooms + connecting corridors) that overlap
// at junctions. A boolean tile grid is rasterized from them; that single grid
// drives collision AND the LoS raycaster, so the two can never disagree.

export const TILE = 20;

export const WORLD = { w: 2440, h: 1280 };

// Named rooms (also walkable). Used for floor drawing, labels, task/spawn anchors.
export const ROOMS = [
  { id: 'cafeteria',     name: 'Cafeteria',  x: 1000, y: 120, w: 440, h: 380 },
  { id: 'weapons',       name: 'Weapons',    x: 1560, y: 160, w: 260, h: 200 },
  { id: 'navigation',    name: 'Navigation', x: 2060, y: 360, w: 260, h: 240 },
  { id: 'o2',            name: 'O2',         x: 1500, y: 440, w: 180, h: 160 },
  { id: 'admin',         name: 'Admin',      x: 1340, y: 600, w: 240, h: 200 },
  { id: 'shields',       name: 'Shields',    x: 1640, y: 860, w: 280, h: 240 },
  { id: 'communications',name: 'Comms',      x: 1340, y: 1000,w: 240, h: 180 },
  { id: 'storage',       name: 'Storage',    x: 940,  y: 780, w: 320, h: 360 },
  { id: 'electrical',    name: 'Electrical', x: 540,  y: 820, w: 260, h: 240 },
  { id: 'lowerEngine',   name: 'Lower Engine', x: 140,y: 820, w: 300, h: 240 },
  { id: 'reactor',       name: 'Reactor',    x: 80,   y: 460, w: 280, h: 320 },
  { id: 'upperEngine',   name: 'Upper Engine', x: 140,y: 200, w: 300, h: 240 },
  { id: 'security',      name: 'Security',   x: 500,  y: 520, w: 220, h: 200 },
  { id: 'medbay',        name: 'MedBay',     x: 520,  y: 220, w: 260, h: 220 },
];

// Corridors that stitch the rooms together (walkable, but unlabeled).
export const CORRIDORS = [
  { x: 280,  y: 380, w: 140, h: 520 },  // left engine/reactor spine
  { x: 360,  y: 560, w: 200, h: 120 },  // spine -> security
  { x: 360,  y: 300, w: 220, h: 120 },  // spine/upper -> medbay
  { x: 760,  y: 300, w: 260, h: 120 },  // medbay -> cafeteria
  { x: 1420, y: 200, w: 160, h: 120 },  // cafeteria -> weapons
  { x: 1540, y: 340, w: 140, h: 120 },  // weapons -> o2
  { x: 1660, y: 460, w: 420, h: 120 },  // o2 -> navigation
  { x: 1360, y: 480, w: 140, h: 140 },  // cafeteria -> admin
  { x: 1380, y: 780, w: 140, h: 240 },  // admin -> comms
  { x: 1500, y: 920, w: 200, h: 120 },  // comms spine -> shields
  { x: 1060, y: 480, w: 160, h: 320 },  // cafeteria -> storage
  { x: 760,  y: 880, w: 220, h: 120 },  // storage -> electrical
  { x: 1200, y: 1040,w: 200, h: 120 },  // storage -> comms
  { x: 400,  y: 880, w: 180, h: 120 },  // electrical -> lower engine
  { x: 580,  y: 700, w: 140, h: 140 },  // security -> electrical (loop)
];

export const WALKABLE = [...ROOMS, ...CORRIDORS];

// Vent network: each vent links to others in its group (fast travel for impostors).
export const VENTS = [
  { id: 'v_elec',  x: 600,  y: 940, group: 'A' },
  { id: 'v_med',   x: 640,  y: 330, group: 'A' },
  { id: 'v_sec',   x: 610,  y: 620, group: 'A' },
  { id: 'v_caf1',  x: 1060, y: 200, group: 'B' },
  { id: 'v_admin', x: 1460, y: 700, group: 'B' },
  { id: 'v_nav',   x: 2190, y: 480, group: 'C' },
  { id: 'v_shield',x: 1780, y: 980, group: 'C' },
  { id: 'v_weap',  x: 1690, y: 260, group: 'C' },
];

// Task anchors placed in rooms. `type` is wired to mini-games in Step 3.
export const TASK_LOCATIONS = [
  { id: 't_wiring_elec',  type: 'wiring',   room: 'electrical', x: 700,  y: 900 },
  { id: 't_wiring_admin', type: 'wiring',   room: 'admin',      x: 1540, y: 650 },
  { id: 't_wiring_nav',   type: 'wiring',   room: 'navigation', x: 2280, y: 420 },
  { id: 't_swipe_admin',  type: 'swipe',    room: 'admin',      x: 1380, y: 760 },
  { id: 't_download_caf', type: 'download', room: 'cafeteria',  x: 1040, y: 460 },
  { id: 't_download_wep', type: 'download', room: 'weapons',    x: 1780, y: 200 },
  { id: 't_download_nav', type: 'download', room: 'navigation', x: 2090, y: 560 },
  { id: 't_download_comm',type: 'download', room: 'communications', x: 1540, y: 1040 },
];

const GRID_COLS = Math.ceil(WORLD.w / TILE);
const GRID_ROWS = Math.ceil(WORLD.h / TILE);

function pointInRect(px, py, r) {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

/**
 * Rasterize the walkable rectangles into a boolean grid. A cell is walkable if
 * its center lies inside any walkable rect. Returns a flat Uint8Array plus dims.
 */
export function buildGrid() {
  const cols = GRID_COLS;
  const rows = GRID_ROWS;
  const cells = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = c * TILE + TILE / 2;
      const cy = r * TILE + TILE / 2;
      let walkable = 0;
      for (const rect of WALKABLE) {
        if (pointInRect(cx, cy, rect)) { walkable = 1; break; }
      }
      cells[r * cols + c] = walkable;
    }
  }
  return { cols, rows, tile: TILE, cells };
}

/** True if the tile containing pixel (x,y) is walkable. Out-of-bounds = solid. */
export function isWalkableTile(grid, x, y) {
  const c = Math.floor(x / grid.tile);
  const r = Math.floor(y / grid.tile);
  if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return false;
  return grid.cells[r * grid.cols + c] === 1;
}

export function getRoomById(id) {
  return ROOMS.find((r) => r.id === id);
}

/**
 * Derive a room's "door" rectangles from the grid: thin bars across every
 * opening where the room connects to a corridor. Closing these (sabotage)
 * seals the room. Computed from geometry so doors always match the map.
 */
export function computeRoomDoors(grid, room) {
  const T = grid.tile;
  const thick = 10;
  const doors = [];

  const scanV = (edgeX, outsideX, insideX) => {
    let run = null;
    const flush = () => { if (run) { doors.push({ x: edgeX - thick / 2, y: run.a, w: thick, h: run.b - run.a }); run = null; } };
    for (let y = room.y; y <= room.y + room.h; y += T) {
      const open = isWalkableTile(grid, outsideX, y) && isWalkableTile(grid, insideX, y);
      if (open) { if (!run) run = { a: y }; run.b = y + T; } else flush();
    }
    flush();
  };
  const scanH = (edgeY, outsideY, insideY) => {
    let run = null;
    const flush = () => { if (run) { doors.push({ y: edgeY - thick / 2, x: run.a, h: thick, w: run.b - run.a }); run = null; } };
    for (let x = room.x; x <= room.x + room.w; x += T) {
      const open = isWalkableTile(grid, x, outsideY) && isWalkableTile(grid, x, insideY);
      if (open) { if (!run) run = { a: x }; run.b = x + T; } else flush();
    }
    flush();
  };

  scanV(room.x, room.x - T * 0.5, room.x + T * 0.5);
  scanV(room.x + room.w, room.x + room.w + T * 0.5, room.x + room.w - T * 0.5);
  scanH(room.y, room.y - T * 0.5, room.y + T * 0.5);
  scanH(room.y + room.h, room.y + room.h + T * 0.5, room.y + room.h - T * 0.5);
  return doors;
}

/** Center point of a room — used for spawn rings and bot pathfinding goals. */
export function roomCenter(room) {
  return { x: room.x + room.w / 2, y: room.y + room.h / 2 };
}
