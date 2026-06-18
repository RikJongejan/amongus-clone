// Deterministic unit test of the Step 3 Room logic: tasks, kills (range + LoS +
// cooldown), bodies, venting, sabotage (lights/reactor/doors), and win
// conditions. Drives the Room class directly with a mock io — no sockets.
import { buildGrid } from '../shared/skeld.js';
import { boxFree } from '../shared/physics.js';
import { hasLineOfSight } from '../shared/los.js';
import { Room } from '../server/Room.js';
import { Role, SabotageType, GameConfig } from '../shared/constants.js';

const assert = (c, m) => { if (!c) { console.error('✗ FAIL:', m); process.exit(1); } else console.log('✓', m); };
const mockIo = { to: () => ({ emit: () => {} }) };
const grid = buildGrid();

function freshGame() {
  const room = new Room('TEST01', mockIo, grid);
  room.addPlayer('imp', 'Impostor', 'red');
  room.addPlayer('crew', 'Crewmate', 'blue');
  room.addBot(); room.addBot();
  room.toggleReady('imp'); room.toggleReady('crew');
  assert(room.canStart(), 'room can start with 2 humans (ready) + 2 bots');
  room.startGame();
  // Force deterministic roles for the two humans.
  const imp = room.players.get('imp');
  const crew = room.players.get('crew');
  imp.role = Role.IMPOSTOR; imp.killCooldown = 0;
  crew.role = Role.CREWMATE;
  for (const b of room.players.values()) if (b.isBot) { b.role = Role.CREWMATE; }
  return { room, imp, crew };
}

// --- 1. Line of sight (pure) ---
assert(hasLineOfSight(grid, 1100, 300, 1300, 300), 'clear LoS within a room is true');
assert(!hasLineOfSight(grid, 1100, 460, 1700, 300), 'LoS through a wall (Cafeteria->Weapons) is false');

// --- 2. Kill: range, LoS, cooldown ---
{
  const { room, imp, crew } = freshGame();
  // Far apart: out of range.
  imp.x = 1100; imp.y = 300; crew.x = 1400; crew.y = 300;
  assert(!room.kill('imp', 'crew').ok, 'kill fails when target out of range');
  // Adjacent with clear LoS: success.
  crew.x = 1130; crew.y = 300;
  const r = room.kill('imp', 'crew');
  assert(r.ok, 'kill succeeds in range with line of sight');
  assert(!crew.alive, 'victim is now dead');
  assert(room.bodies.length === 1, 'a body was created at the kill site');
  assert(imp.killCooldown === GameConfig.KILL_COOLDOWN, 'kill cooldown was applied');
  // Cooldown blocks immediate re-kill.
  const bot = [...room.players.values()].find((p) => p.isBot);
  bot.x = imp.x + 10; bot.y = imp.y;
  assert(!room.kill('imp', bot.id).ok, 'second kill blocked by cooldown');
}

// --- 3. Tasks + progress + crew win ---
{
  const { room, imp, crew } = freshGame();
  assert(crew.tasks.length === GameConfig.TASKS_PER_PLAYER, 'crewmate received a task list');
  const t = crew.tasks[0];
  crew.x = t.x; crew.y = t.y;
  assert(room.completeTask('crew', t.id).ok, 'crewmate can complete a nearby task');
  assert(crew.tasks.find((x) => x.id === t.id).done, 'task is marked done');
  assert(room.taskProgress > 0, 'global task progress advanced');
  // Force all crew tasks done -> crewmate win.
  for (const p of room.players.values()) if (p.role === Role.CREWMATE) p.tasks.forEach((x) => (x.done = true));
  room.checkWin();
  assert(room.winner === 'crewmates', 'all tasks complete => crewmates win');
}

// --- 4. Venting ---
{
  const { room, imp } = freshGame();
  const vent = room.nearestVent(600, 940).vent; // electrical vent (group A)
  imp.x = vent.x; imp.y = vent.y;
  assert(room.ventEnter('imp').ok, 'impostor can enter a nearby vent');
  assert(imp.inVent, 'impostor is now in a vent');
  const sibling = [...room.players.values()]; // not used; pick a same-group target
  const target = ['v_med', 'v_sec'].find((id) => id !== imp.ventId) || 'v_med';
  assert(room.ventMove('imp', target).ok, 'impostor can move to a connected vent');
  assert(imp.ventId === target, 'vent position updated');
  assert(room.ventExit('imp').ok && !imp.inVent, 'impostor can exit the vent');
}

// --- 5. Sabotage: reactor resolve + doors block ---
{
  const { room, imp, crew } = freshGame();
  assert(room.startSabotage('imp', SabotageType.REACTOR).ok, 'impostor starts a reactor sabotage');
  assert(room.sabotage && room.sabotage.stations.length === 2, 'reactor has two fix stations with a timer');
  const [s1, s2] = room.sabotage.stations;
  crew.x = s1.x; crew.y = s1.y; assert(room.fixSabotage('crew', s1.id).ok, 'fix station 1');
  assert(room.sabotage, 'sabotage still active after one station');
  crew.x = s2.x; crew.y = s2.y; assert(room.fixSabotage('crew', s2.id).ok, 'fix station 2');
  assert(room.sabotage === null, 'reactor resolved once both stations fixed');

  room.sabotageCooldown = 0;
  assert(room.startSabotage('imp', SabotageType.DOORS, 'cafeteria').ok, 'impostor closes Cafeteria doors');
  assert(room.closedDoors.length > 0, 'doors sabotage produced solid door rects');
  const d = room.closedDoors[0];
  assert(!boxFree(grid, d.x + d.w / 2, d.y + d.h / 2, room.closedDoors), 'a closed door blocks that tile');
}

// --- 6. Win by numbers (impostors reach parity) ---
{
  const { room, imp, crew } = freshGame();
  // Kill crew + both bots so 1 impostor vs 0 crew alive -> impostor win.
  for (const p of room.players.values()) if (p.role === Role.CREWMATE) p.alive = false;
  room.checkWin();
  assert(room.winner === 'impostors', 'impostors win when no crew remain alive');
}

console.log('\n🎉 Step 3 gameplay logic (tasks/kill/vent/sabotage/doors/win) passed.');
process.exit(0);
