// Step 4 unit tests: bot AI (crewmate task-completion via pathfinding, impostor
// stealth kill with a witness check) and the meeting/voting lifecycle with bot
// voting. Drives Room.tick() with a controlled dt so we can fast-forward time.
import { buildGrid } from '../shared/skeld.js';
import { Room } from '../server/Room.js';
import { BotController } from '../server/BotAI.js';
import { Role, GameState, GameConfig, EMERGENCY_BUTTON } from '../shared/constants.js';
import { getRoomById, roomCenter } from '../shared/skeld.js';

const assert = (c, m) => { if (!c) { console.error('✗ FAIL:', m); process.exit(1); } else console.log('✓', m); };
const mockIo = { to: () => ({ emit: () => {} }) };
const grid = buildGrid();

// Run n simulation ticks at ~50ms each (game time), without real waiting.
function run(room, n) {
  for (let i = 0; i < n; i++) { room.lastTick = Date.now() - 50; room.tick(); }
}

function newGame(setup) {
  const room = new Room('BOTS01', mockIo, grid);
  room.addPlayer('h', 'Human', 'red');
  room.addBot(); room.addBot(); room.addBot();
  room.toggleReady('h');
  room.startGame();
  setup(room);
  room.bots = new BotController(room); // rebuild AI memory after we force roles
  return room;
}

// --- 1. Crewmate bot pathfinds to its task and completes it (=> crew win) ---
{
  const room = newGame((room) => {
    room.players.get('h').role = Role.IMPOSTOR;       // human is the lone impostor
    room.players.get('h').alive = true;
    const bots = [...room.players.values()].filter((p) => p.isBot);
    bots.forEach((b) => { b.role = Role.CREWMATE; b.tasks = []; });
    // Give exactly one bot one known task, near the cafeteria.
    const b = bots[0];
    const c = roomCenter(getRoomById('cafeteria'));
    b.x = c.x; b.y = c.y;
    b.tasks = [{ id: 't_download_caf', type: 'download', room: 'cafeteria', x: 1040, y: 460, done: false }];
  });

  const before = room.taskProgress;
  assert(before === 0, 'crew task progress starts at 0');
  run(room, 400); // ~20s
  const theBot = [...room.players.values()].find((p) => p.isBot && p.tasks.length);
  assert(theBot.tasks[0].done, 'crewmate bot pathfound to and completed its task');
  assert(room.winner === 'crewmates', 'completing all crew tasks won the game for crew');
}

// --- 2. Impostor bot stealth-kills an isolated crewmate ---
{
  const room = newGame((room) => {
    const bots = [...room.players.values()].filter((p) => p.isBot);
    const [imp, far1, far2] = bots;
    imp.role = Role.IMPOSTOR; imp.killCooldown = 0;
    far1.role = Role.CREWMATE; far2.role = Role.CREWMATE;
    const h = room.players.get('h');
    h.role = Role.CREWMATE;

    // Put impostor bot + victim alone in Reactor.
    const r = roomCenter(getRoomById('reactor'));
    imp.x = r.x; imp.y = r.y;
    h.x = r.x + 30; h.y = r.y;               // victim right next to the killer
    // Keep the other crewmates far away so they can't witness.
    const nav = roomCenter(getRoomById('navigation'));
    const low = roomCenter(getRoomById('lowerEngine'));
    far1.x = nav.x; far1.y = nav.y; far1.tasks = [];
    far2.x = low.x; far2.y = low.y; far2.tasks = [];
  });

  assert(room.players.get('h').alive, 'victim alive before the kill');
  run(room, 60); // ~3s
  assert(!room.players.get('h').alive, 'impostor bot stealth-killed the isolated crewmate');
  assert(room.bodies.length >= 1 || room.state === GameState.ENDED, 'a body was produced (or game ended on parity)');
}

// --- 3. Meeting + voting lifecycle with bot voters ---
{
  let endedPayload = null;
  const io2 = { to: () => ({ emit: (evt, data) => { if (evt === 'meeting_ended') endedPayload = data; } }) };
  const room = new Room('BOTS02', io2, grid);
  room.addPlayer('h', 'Human', 'red');
  room.addBot(); room.addBot(); room.addBot();
  room.toggleReady('h');
  room.startGame();
  const bots = [...room.players.values()].filter((p) => p.isBot);
  bots[0].role = Role.IMPOSTOR; bots[1].role = Role.CREWMATE; bots[2].role = Role.CREWMATE;
  room.players.get('h').role = Role.CREWMATE;
  room.bots = new BotController(room);

  // Human stands on the emergency button and calls a meeting.
  const h = room.players.get('h');
  h.x = EMERGENCY_BUTTON.x; h.y = EMERGENCY_BUTTON.y;
  const res = room.emergencyMeeting('h');
  assert(res.ok, 'emergency meeting started from the button');
  assert(room.state === GameState.MEETING, 'room entered MEETING state');

  // Discussion (15s) then voting (30s). Cast the human vote during voting.
  run(room, 320); // ~16s -> into voting phase
  assert(room.meeting && room.meeting.phase === 'voting', 'voting phase opened after discussion');
  room.castVote('h', bots[0].id); // human accuses the impostor bot
  run(room, 700); // ~35s -> votes resolve / timer expires

  assert(room.meeting === null, 'meeting resolved');
  assert(room.state === GameState.PLAYING || room.state === GameState.ENDED, 'game resumed or ended after the vote');
  assert(endedPayload !== null, 'a MEETING_ENDED result was broadcast (ejection or skip)');
  console.log('   meeting result:', endedPayload.ejected ? `ejected ${endedPayload.ejected.name} (${endedPayload.ejected.role})` : 'no one ejected');
}

// --- 4. Bots navigate long cross-map routes (collision box must fit the grid) ---
{
  const routes = [['navigation', 'reactor'], ['shields', 'upperEngine'], ['lowerEngine', 'weapons']];
  for (const [fromId, toId] of routes) {
    const room = newGame((room) => {
      room.players.get('h').role = Role.IMPOSTOR;
      const bots = [...room.players.values()].filter((p) => p.isBot);
      bots.forEach((b) => { b.role = Role.CREWMATE; b.tasks = []; });
      const from = roomCenter(getRoomById(fromId)), to = roomCenter(getRoomById(toId));
      bots[0].x = from.x; bots[0].y = from.y;
      bots[0].tasks = [{ id: 't_nav', type: 'wiring', room: toId, x: to.x, y: to.y, done: false }];
    });
    const b = [...room.players.values()].find((p) => p.isBot && p.tasks.length);
    let done = false;
    for (let i = 0; i < 2000 && !done; i++) { room.lastTick = Date.now() - 50; room.tick(); done = b.tasks[0].done; }
    assert(done, `crew bot pathfound the long route ${fromId} -> ${toId} without getting wall-stuck`);
  }
}

console.log('\n🎉 Step 4 bot AI + meeting/voting logic passed.');
process.exit(0);
