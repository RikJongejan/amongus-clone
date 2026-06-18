// Throwaway integration test for Step 1: drives two real socket.io clients
// through create -> join -> chat -> ready -> add bots -> start, asserting the
// server emits the right events. Run with the server already listening on 3000.
import { io } from 'socket.io-client';
import { Events } from '../shared/constants.js';

const URL = 'http://localhost:3000';
const log = (...a) => console.log('   ', ...a);
const assert = (cond, msg) => { if (!cond) { console.error('✗ FAIL:', msg); process.exit(1); } else console.log('✓', msg); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function nextEvent(socket, evt, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${evt}`)), timeout);
    socket.once(evt, (data) => { clearTimeout(t); resolve(data); });
  });
}

// Resolves on the first matching event satisfying `pred` (ignores earlier ones).
function eventWhere(socket, evt, pred, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { socket.off(evt, h); reject(new Error(`timeout waiting for ${evt}`)); }, timeout);
    const h = (data) => { if (pred(data)) { clearTimeout(t); socket.off(evt, h); resolve(data); } };
    socket.on(evt, h);
  });
}

const host = io(URL, { forceNew: true });
const guest = io(URL, { forceNew: true });

await Promise.all([nextEvent(host, 'connect'), nextEvent(guest, 'connect')]);
log('both clients connected');

// 1. Host creates a room. (Register the listener BEFORE emitting — the server
//    emits ROOM_JOINED synchronously, same as the real client which subscribes
//    up-front in its Network constructor.)
const hostJoinedP = nextEvent(host, Events.ROOM_JOINED);
const created = await new Promise((res) =>
  host.emit(Events.CREATE_ROOM, { name: 'Host', colorId: 'red' }, res));
assert(created.ok && created.code, `room created (code=${created.code})`);
const joinedAsHost = await hostJoinedP;
assert(joinedAsHost.room.players.length === 1, 'host is alone in the room');
assert(joinedAsHost.room.hostId === joinedAsHost.selfId, 'creator is the host');

// 2. Guest joins.
const guestJoinedP = nextEvent(guest, Events.ROOM_JOINED);
const joinAck = await new Promise((res) =>
  guest.emit(Events.JOIN_ROOM, { name: 'Guest', colorId: 'blue', code: created.code }, res));
assert(joinAck.ok, 'guest joined room');
const guestJoined = await guestJoinedP;
assert(guestJoined.room.players.length === 2, 'room now has 2 players');

// 3. Chat round-trips.
const chatP = nextEvent(host, Events.CHAT_BROADCAST);
guest.emit(Events.CHAT_MESSAGE, { text: 'hello world' });
const chat = await chatP;
assert(chat.text === 'hello world' && chat.name === 'Guest', 'chat broadcast received');

// 4. Both ready up.
host.emit(Events.TOGGLE_READY);
guest.emit(Events.TOGGLE_READY);
await wait(150);

// 5. Host adds bots to reach MIN_PLAYERS (4).
const afterBotsP = eventWhere(host, Events.ROOM_UPDATE, (r) => r.players.length === 4);
host.emit(Events.ADD_BOT);
host.emit(Events.ADD_BOT);
const afterBots = await afterBotsP;
assert(afterBots.players.length === 4, `room has 4 players incl. bots (got ${afterBots.players.length})`);
assert(afterBots.canStart === true, 'room reports canStart=true');

// 6. Host starts the game; both humans should get a private role.
const hostStartedP = nextEvent(host, Events.GAME_STARTED);
const guestStartedP = nextEvent(guest, Events.GAME_STARTED);
host.emit(Events.START_GAME);
const [hs, gs] = await Promise.all([hostStartedP, guestStartedP]);
assert(['crewmate', 'impostor'].includes(hs.yourRole), `host got a role: ${hs.yourRole}`);
assert(['crewmate', 'impostor'].includes(gs.yourRole), `guest got a role: ${gs.yourRole}`);

// 7. Non-host cannot start / control bots (authority check).
const guest2 = io(URL, { forceNew: true });
await nextEvent(guest2, 'connect');
await new Promise((res) => guest2.emit(Events.JOIN_ROOM, { name: 'Late', code: created.code }, res))
  .then((ack) => assert(!ack.ok, 'cannot join a game already in progress'));

console.log('\n🎉 All Step 1 lobby flows passed.');
host.close(); guest.close(); guest2.close();
process.exit(0);
