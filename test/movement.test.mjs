// Step 2 integration test: start a game, drive the player with PLAYER_INPUT,
// and assert the authoritative STATE_UPDATE stream reflects walkable movement.
import { io } from 'socket.io-client';
import { Events } from '../shared/constants.js';
import { buildGrid, isWalkableTile } from '../shared/skeld.js';
import { PLAYER_HW, PLAYER_HH } from '../shared/physics.js';

const URL = 'http://localhost:3000';
const grid = buildGrid();
const assert = (c, m) => { if (!c) { console.error('✗ FAIL:', m); process.exit(1); } else console.log('✓', m); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const next = (s, e, t = 4000) => new Promise((res, rej) => {
  const id = setTimeout(() => rej(new Error(`timeout ${e}`)), t);
  s.once(e, (d) => { clearTimeout(id); res(d); });
});

const sock = io(URL, { forceNew: true });
await next(sock, 'connect');

const startedP = next(sock, Events.GAME_STARTED);
const joinedP = next(sock, Events.ROOM_JOINED);
await new Promise((res) => sock.emit(Events.CREATE_ROOM, { name: 'Mover', colorId: 'lime' }, res));
await joinedP;

// Add bots to reach the 4-player minimum, then ready + start.
sock.emit(Events.ADD_BOT); sock.emit(Events.ADD_BOT); sock.emit(Events.ADD_BOT);
await wait(200);
sock.emit(Events.TOGGLE_READY);
await wait(150);
sock.emit(Events.START_GAME);

const started = await startedP;
const me = started.state.players.find((p) => p.name === 'Mover');
assert(me, 'received initial state with my player');
const startX = me.x, startY = me.y;
console.log(`   spawn at (${startX}, ${startY})`);
assert(isWalkableTile(grid, startX, startY), 'spawn position is on walkable floor');

// Track my position from the snapshot stream.
let last = { x: startX, y: startY };
let everPenetrated = false;
sock.on(Events.STATE_UPDATE, (s) => {
  const p = s.players.find((q) => q.id === sock.id);
  if (!p) return;
  last = p;
  // Verify the collision box stays clear of walls. Positions arrive rounded to
  // the nearest pixel for bandwidth, so inset the sample box by the ~0.5px
  // rounding error (plus margin) before checking — the float position the
  // server actually holds is exercised exhaustively in map.test.mjs.
  const hw = PLAYER_HW - 2, hh = PLAYER_HH - 2;
  for (const sx of [-hw, 0, hw]) {
    for (const sy of [-hh, 0, hh]) {
      if (!isWalkableTile(grid, p.x + sx, p.y + sy)) everPenetrated = true;
    }
  }
});

// Drive right for ~1s.
sock.emit(Events.PLAYER_INPUT, { right: true });
await wait(1000);
sock.emit(Events.PLAYER_INPUT, {});
await wait(150);
assert(last.x > startX + 30, `player moved right under input (${startX} -> ${last.x})`);
assert(!everPenetrated, 'player never clipped into a wall while moving');

// Drive into the left cafeteria wall; should be blocked, not escape the map.
sock.emit(Events.PLAYER_INPUT, { left: true });
await wait(2500);
sock.emit(Events.PLAYER_INPUT, {});
await wait(150);
assert(isWalkableTile(grid, last.x, last.y), 'after slamming a wall, player is still on floor');
assert(!everPenetrated, 'still never penetrated a wall after wall-slam');

console.log('\n🎉 Step 2 movement & collision over the network passed.');
sock.close();
process.exit(0);
