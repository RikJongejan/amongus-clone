import { GameConfig, GameState, Role, PlayerColors, Events, SabotageType, EMERGENCY_BUTTON } from '../shared/constants.js';
import {
  ROOMS, WORLD, roomCenter, getRoomById, TASK_LOCATIONS, VENTS, computeRoomDoors,
} from '../shared/skeld.js';
import { moveAndCollide, nearestWalkable } from '../shared/physics.js';
import { hasLineOfSight, dist } from '../shared/los.js';
import { ServerPlayer, Body } from './ServerPlayer.js';
import { BotController } from './BotAI.js';

let BOT_SEQ = 0;
const BOT_NAMES = [
  'Bot-Alpha', 'Bot-Bravo', 'Bot-Charlie', 'Bot-Delta', 'Bot-Echo',
  'Bot-Foxtrot', 'Bot-Golf', 'Bot-Hotel', 'Bot-India', 'Bot-Juliet',
];

const SPEED_PPS = GameConfig.PLAYER_SPEED * 60;
const shuffle = (a) => a.slice().sort(() => Math.random() - 0.5);

/**
 * A single game room. Handles the lobby and, once PLAYING, runs the
 * authoritative simulation: movement, tasks, kills, bodies, venting, sabotage,
 * doors, and win detection. State is streamed per-socket so private data
 * (your role, your kill cooldown, ghost visibility) never leaks.
 */
export class Room {
  constructor(code, io, grid) {
    this.code = code;
    this.io = io;
    this.grid = grid;
    this.players = new Map();
    this.inputs = new Map();
    this.state = GameState.LOBBY;
    this.hostId = null;
    this.createdAt = Date.now();
    this.loop = null;
    this.lastTick = 0;

    // Gameplay state (set on startGame)
    this.bodies = [];
    this.sabotage = null;        // active critical sabotage (lights/reactor/oxygen/comms)
    this.closedDoors = [];       // solid rects from a doors sabotage
    this.doorTimer = 0;
    this.sabotageCooldown = 0;
    this.doorsByRoom = null;     // lazily computed Map(roomId -> rects)
    this.winner = null;
  }

  get channel() { return `room:${this.code}`; }
  get playerCount() { return this.players.size; }

  isEmptyOfHumans() {
    for (const p of this.players.values()) if (!p.isBot) return false;
    return true;
  }

  getAvailableColor() {
    const taken = new Set([...this.players.values()].map((p) => p.colorId));
    const free = PlayerColors.find((c) => !taken.has(c.id));
    return free ? free.id : null;
  }

  isColorTaken(colorId) {
    return [...this.players.values()].some((p) => p.colorId === colorId);
  }

  addPlayer(socketId, name, requestedColor) {
    if (this.players.size >= GameConfig.MAX_PLAYERS) return { ok: false, error: 'Room is full.' };
    if (this.state !== GameState.LOBBY) return { ok: false, error: 'Game already in progress.' };

    const colorId =
      requestedColor && !this.isColorTaken(requestedColor) ? requestedColor : this.getAvailableColor();
    if (!colorId) return { ok: false, error: 'No colors available.' };

    const safeName = (name || 'Player').toString().trim().slice(0, 12) || 'Player';
    const player = new ServerPlayer(socketId, safeName, colorId);

    if (this.hostId === null) { this.hostId = socketId; player.isHost = true; }
    this.players.set(socketId, player);
    this.inputs.set(socketId, { up: false, down: false, left: false, right: false });
    return { ok: true, player };
  }

  addBot() {
    if (this.players.size >= GameConfig.MAX_PLAYERS) return { ok: false, error: 'Room is full.' };
    const colorId = this.getAvailableColor();
    if (!colorId) return { ok: false, error: 'No colors available.' };
    const id = `bot-${++BOT_SEQ}`;
    const name = BOT_NAMES[(BOT_SEQ - 1) % BOT_NAMES.length];
    const bot = new ServerPlayer(id, name, colorId, { isBot: true });
    this.players.set(id, bot);
    this.inputs.set(id, { up: false, down: false, left: false, right: false });
    return { ok: true, player: bot };
  }

  removeBot() {
    const bots = [...this.players.values()].filter((p) => p.isBot);
    if (bots.length === 0) return false;
    const last = bots[bots.length - 1];
    this.players.delete(last.id);
    this.inputs.delete(last.id);
    return true;
  }

  removePlayer(id) {
    const player = this.players.get(id);
    if (!player) return;
    this.players.delete(id);
    this.inputs.delete(id);
    if (this.hostId === id) {
      const nextHost = [...this.players.values()].find((p) => !p.isBot);
      this.hostId = nextHost ? nextHost.id : null;
      if (nextHost) nextHost.isHost = true;
    }
  }

  toggleReady(id) {
    const p = this.players.get(id);
    if (p && !p.isBot) p.ready = !p.ready;
  }

  setInput(id, input) {
    const slot = this.inputs.get(id);
    if (!slot) return;
    slot.up = !!input.up; slot.down = !!input.down;
    slot.left = !!input.left; slot.right = !!input.right;
  }

  canStart() {
    if (this.state !== GameState.LOBBY) return false;
    if (this.players.size < GameConfig.MIN_PLAYERS) return false;
    for (const p of this.players.values()) if (!p.isBot && !p.ready) return false;
    return true;
  }

  // --- Game lifecycle -------------------------------------------------------

  assignSpawns() {
    const center = roomCenter(getRoomById('cafeteria'));
    const players = [...this.players.values()];
    players.forEach((p, i) => {
      const a = (i / players.length) * Math.PI * 2;
      const pos = nearestWalkable(this.grid, center.x + Math.cos(a) * 90, center.y + Math.sin(a) * 90);
      p.x = pos.x; p.y = pos.y; p.moving = false; p.inVent = false; p.ventId = null;
    });
  }

  assignTasks() {
    for (const p of this.players.values()) {
      const pool = shuffle(TASK_LOCATIONS).slice(0, GameConfig.TASKS_PER_PLAYER);
      p.tasks = pool.map((t) => ({ id: t.id, type: t.type, room: t.room, x: t.x, y: t.y, done: false }));
    }
  }

  startGame() {
    if (!this.canStart()) return { ok: false, error: 'Not ready to start.' };

    const ids = [...this.players.keys()];
    const impostorCount = Math.min(GameConfig.DEFAULT_IMPOSTORS, Math.max(1, Math.floor(this.players.size / 4)));
    const impostorIds = new Set(shuffle(ids).slice(0, impostorCount));

    for (const p of this.players.values()) {
      p.role = impostorIds.has(p.id) ? Role.IMPOSTOR : Role.CREWMATE;
      p.alive = true;
      p.killCooldown = p.role === Role.IMPOSTOR ? GameConfig.KILL_COOLDOWN : 0;
    }

    this.bodies = [];
    this.sabotage = null;
    this.closedDoors = [];
    this.sabotageCooldown = 0;
    this.winner = null;
    this.meeting = null;
    this.doorsByRoom = new Map(ROOMS.map((r) => [r.id, computeRoomDoors(this.grid, r)]));
    for (const p of this.players.values()) p.emergenciesUsed = 0;

    this.assignSpawns();
    this.assignTasks();
    this.bots = new BotController(this);
    this.state = GameState.PLAYING;
    this.startLoop();
    return { ok: true, impostorIds: [...impostorIds] };
  }

  startLoop() {
    this.stopLoop();
    this.lastTick = Date.now();
    this.loop = setInterval(() => this.tick(), 1000 / GameConfig.TICK_RATE);
  }

  stopLoop() { if (this.loop) { clearInterval(this.loop); this.loop = null; } }

  // --- Gameplay actions -----------------------------------------------------

  completeTask(playerId, taskId) {
    const p = this.players.get(playerId);
    if (!p || !p.alive || this.state !== GameState.PLAYING) return { ok: false };
    const task = p.tasks.find((t) => t.id === taskId);
    if (!task || task.done) return { ok: false };
    if (dist(p.x, p.y, task.x, task.y) > GameConfig.USE_RANGE * 1.8) return { ok: false, error: 'Too far.' };
    task.done = true;
    this.checkWin();
    return { ok: true };
  }

  kill(killerId, targetId) {
    if (this.state !== GameState.PLAYING) return { ok: false };
    const killer = this.players.get(killerId);
    const target = this.players.get(targetId);
    if (!killer || killer.role !== Role.IMPOSTOR || !killer.alive) return { ok: false, error: 'Cannot kill.' };
    if (killer.killCooldown > 0) return { ok: false, error: 'Kill on cooldown.' };
    if (!target || !target.alive || target.role === Role.IMPOSTOR) return { ok: false, error: 'Invalid target.' };
    if (dist(killer.x, killer.y, target.x, target.y) > GameConfig.KILL_RANGE) return { ok: false, error: 'Out of range.' };
    if (!hasLineOfSight(this.grid, killer.x, killer.y, target.x, target.y)) return { ok: false, error: 'No line of sight.' };

    target.alive = false;
    this.bodies.push(new Body(target));
    // Impostor teleports onto the victim (Among Us style) and resets cooldown.
    killer.x = target.x; killer.y = target.y;
    killer.killCooldown = GameConfig.KILL_COOLDOWN;
    if (killer.inVent) { killer.inVent = false; killer.ventId = null; }
    this.checkWin();
    return { ok: true };
  }

  reportBody(reporterId, bodyId) {
    if (this.state !== GameState.PLAYING) return { ok: false };
    const reporter = this.players.get(reporterId);
    const body = this.bodies.find((b) => b.id === bodyId);
    if (!reporter || !reporter.alive || !body) return { ok: false };
    if (dist(reporter.x, reporter.y, body.x, body.y) > GameConfig.REPORT_RANGE) return { ok: false, error: 'Too far.' };
    this.startMeeting(reporter, 'report', body.colorId);
    return { ok: true };
  }

  emergencyMeeting(callerId) {
    if (this.state !== GameState.PLAYING) return { ok: false };
    const caller = this.players.get(callerId);
    if (!caller || !caller.alive) return { ok: false };
    if (caller.emergenciesUsed >= GameConfig.EMERGENCY_LIMIT) return { ok: false, error: 'No emergency meetings left.' };
    if (dist(caller.x, caller.y, EMERGENCY_BUTTON.x, EMERGENCY_BUTTON.y) > GameConfig.EMERGENCY_RANGE) {
      return { ok: false, error: 'Stand on the emergency button.' };
    }
    caller.emergenciesUsed++;
    this.startMeeting(caller, 'emergency', null);
    return { ok: true };
  }

  // --- Meetings & voting ----------------------------------------------------

  startMeeting(caller, reason, bodyColor) {
    // Meetings clear bodies, sabotages and doors and freeze the map.
    this.bodies = [];
    this.sabotage = null;
    this.closedDoors = [];
    this.state = GameState.MEETING;

    const alive = [...this.players.values()].filter((p) => p.alive);
    this.meeting = {
      reason,
      callerName: caller.name,
      callerColor: caller.colorId,
      bodyColor,
      phase: 'discussion',
      timer: GameConfig.DISCUSSION_TIME,
      votes: new Map(),               // voterId -> targetId | 'skip'
      eligible: alive.map((p) => p.id),
    };

    this.io.to(this.channel).emit(Events.MEETING_STARTED, {
      reason,
      callerName: caller.name,
      callerColor: caller.colorId,
      bodyColor,
      discussionTime: GameConfig.DISCUSSION_TIME,
      votingTime: GameConfig.VOTING_TIME,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, colorId: p.colorId, alive: p.alive,
      })),
    });
  }

  castVote(voterId, targetId) {
    if (this.state !== GameState.MEETING || !this.meeting) return { ok: false };
    if (this.meeting.phase !== 'voting') return { ok: false, error: 'Voting has not opened yet.' };
    const voter = this.players.get(voterId);
    if (!voter || !voter.alive) return { ok: false };
    if (this.meeting.votes.has(voterId)) return { ok: false, error: 'You already voted.' };
    const validTarget = targetId === 'skip' ||
      (this.players.get(targetId)?.alive && this.meeting.eligible.includes(targetId));
    if (!validTarget) return { ok: false };
    this.meeting.votes.set(voterId, targetId);
    this.emitMeetingUpdate();
    // End early once every living player has voted.
    if (this.meeting.votes.size >= this.aliveVoters().length) this.endMeeting();
    return { ok: true };
  }

  aliveVoters() {
    return [...this.players.values()].filter((p) => p.alive);
  }

  tally() {
    const counts = new Map(); // targetId|'skip' -> n
    for (const target of this.meeting.votes.values()) {
      counts.set(target, (counts.get(target) || 0) + 1);
    }
    let top = null, topN = 0, tie = false;
    for (const [target, n] of counts) {
      if (target === 'skip') continue;
      if (n > topN) { top = target; topN = n; tie = false; }
      else if (n === topN) tie = true;
    }
    const skips = counts.get('skip') || 0;
    // A tie, or skips beating the top vote, ejects no one.
    const ejectedId = (!top || tie || skips >= topN) ? null : top;
    return { ejectedId, tie, counts: Object.fromEntries(counts) };
  }

  endMeeting() {
    if (!this.meeting) return;
    const result = this.tally();
    let ejected = null;
    if (result.ejectedId) {
      const p = this.players.get(result.ejectedId);
      if (p) { p.alive = false; ejected = { id: p.id, name: p.name, colorId: p.colorId, role: p.role }; }
    }

    this.io.to(this.channel).emit(Events.MEETING_ENDED, {
      ejected,
      tie: result.tie,
      skipped: !result.ejectedId,
      counts: result.counts,
      remainingImpostors: this.livingByRole().imp,
    });

    this.meeting = null;

    // Win check; if the game continues, resume play after the ejection reveal.
    if (this.checkWin()) return;
    this.state = GameState.PLAYING;
    this.assignSpawns();
    for (const p of this.players.values()) {
      if (p.role === Role.IMPOSTOR && p.alive) p.killCooldown = GameConfig.KILL_COOLDOWN;
    }
    this.lastTick = Date.now();
  }

  emitMeetingUpdate() {
    if (!this.meeting) return;
    this.io.to(this.channel).emit(Events.MEETING_UPDATE, {
      phase: this.meeting.phase,
      timer: Math.ceil(this.meeting.timer),
      voted: [...this.meeting.votes.keys()],   // who has voted (not their pick)
    });
  }

  tickMeeting(dt) {
    const m = this.meeting;
    if (!m) return;
    m.timer -= dt;
    if (m.timer <= 0) {
      if (m.phase === 'discussion') {
        m.phase = 'voting';
        m.timer = GameConfig.VOTING_TIME;
        this.emitMeetingUpdate();
      } else {
        this.endMeeting();
      }
    }
  }

  // Vents -------------------------------------------------------------------

  nearestVent(x, y) {
    let best = null, bestD = Infinity;
    for (const v of VENTS) {
      const d = dist(x, y, v.x, v.y);
      if (d < bestD) { bestD = d; best = v; }
    }
    return { vent: best, d: bestD };
  }

  ventEnter(playerId) {
    const p = this.players.get(playerId);
    if (!p || p.role !== Role.IMPOSTOR || !p.alive || p.inVent) return { ok: false };
    const { vent, d } = this.nearestVent(p.x, p.y);
    if (!vent || d > GameConfig.VENT_RANGE) return { ok: false, error: 'No vent nearby.' };
    p.inVent = true; p.ventId = vent.id; p.x = vent.x; p.y = vent.y; p.moving = false;
    return { ok: true };
  }

  ventMove(playerId, targetVentId) {
    const p = this.players.get(playerId);
    if (!p || !p.inVent) return { ok: false };
    const current = VENTS.find((v) => v.id === p.ventId);
    const target = VENTS.find((v) => v.id === targetVentId);
    if (!current || !target || target.group !== current.group) return { ok: false };
    p.ventId = target.id; p.x = target.x; p.y = target.y;
    return { ok: true };
  }

  ventExit(playerId) {
    const p = this.players.get(playerId);
    if (!p || !p.inVent) return { ok: false };
    const pos = nearestWalkable(this.grid, p.x, p.y);
    p.inVent = false; p.ventId = null; p.x = pos.x; p.y = pos.y;
    return { ok: true };
  }

  // Sabotage ----------------------------------------------------------------

  sabotageStations(type) {
    // Fix-station coordinates (snapped to floor) for each critical sabotage.
    const snap = (x, y) => { const p = nearestWalkable(this.grid, x, y); return { x: p.x, y: p.y }; };
    switch (type) {
      case SabotageType.LIGHTS:  return [{ id: 'lights', ...snap(700, 1000), fixed: false }];
      case SabotageType.REACTOR: return [{ id: 'r1', ...snap(140, 520), fixed: false }, { id: 'r2', ...snap(310, 740), fixed: false }];
      case SabotageType.OXYGEN:  return [{ id: 'o1', ...snap(1530, 470), fixed: false }, { id: 'o2', ...snap(1650, 580), fixed: false }];
      case SabotageType.COMMS:   return [{ id: 'comms', ...snap(1460, 1090), fixed: false }];
      default: return [];
    }
  }

  startSabotage(playerId, type, roomId) {
    if (this.state !== GameState.PLAYING) return { ok: false };
    const p = this.players.get(playerId);
    if (!p || p.role !== Role.IMPOSTOR || !p.alive) return { ok: false };
    if (this.sabotageCooldown > 0) return { ok: false, error: 'Sabotage on cooldown.' };

    if (type === SabotageType.DOORS) {
      const doors = this.doorsByRoom.get(roomId);
      if (!doors || !doors.length) return { ok: false, error: 'No doors there.' };
      this.closedDoors = doors.map((d) => ({ ...d }));
      this.doorTimer = GameConfig.DOOR_CLOSE_TIME;
      this.sabotageCooldown = GameConfig.SABOTAGE_COOLDOWN;
      return { ok: true };
    }

    if (this.sabotage) return { ok: false, error: 'A sabotage is already active.' };
    const critical = type === SabotageType.REACTOR || type === SabotageType.OXYGEN;
    this.sabotage = {
      type,
      timer: critical ? GameConfig.REACTOR_COUNTDOWN : 0,
      maxTimer: critical ? GameConfig.REACTOR_COUNTDOWN : 0,
      stations: this.sabotageStations(type),
    };
    this.sabotageCooldown = GameConfig.SABOTAGE_COOLDOWN;
    return { ok: true };
  }

  fixSabotage(playerId, stationId) {
    const p = this.players.get(playerId);
    if (!p || !p.alive || !this.sabotage) return { ok: false };
    const st = this.sabotage.stations.find((s) => s.id === stationId);
    if (!st || st.fixed) return { ok: false };
    if (dist(p.x, p.y, st.x, st.y) > GameConfig.USE_RANGE * 1.6) return { ok: false, error: 'Too far.' };
    st.fixed = true;
    if (this.sabotage.stations.every((s) => s.fixed)) this.sabotage = null; // resolved
    return { ok: true };
  }

  get lightsOut() { return !!this.sabotage && this.sabotage.type === SabotageType.LIGHTS; }
  get commsOut() { return !!this.sabotage && this.sabotage.type === SabotageType.COMMS; }

  // --- Simulation tick ------------------------------------------------------

  tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;

    // During a meeting the map is frozen; only the discussion/vote clock runs.
    if (this.state === GameState.MEETING) {
      if (this.bots) this.bots.updateMeeting(dt);
      this.tickMeeting(dt);
      this._meetingHeartbeat = (this._meetingHeartbeat || 0) + dt;
      if (this._meetingHeartbeat >= 1 && this.meeting) { this._meetingHeartbeat = 0; this.emitMeetingUpdate(); }
      return;
    }

    if (this.sabotageCooldown > 0) this.sabotageCooldown = Math.max(0, this.sabotageCooldown - dt);

    // Doors timer
    if (this.closedDoors.length) {
      this.doorTimer -= dt;
      if (this.doorTimer <= 0) this.closedDoors = [];
    }

    // Critical sabotage countdown
    if (this.sabotage && this.sabotage.maxTimer > 0) {
      this.sabotage.timer -= dt;
      if (this.sabotage.timer <= 0) { this.endGame('impostors'); return; }
    }

    // Drive the bots' AI (writes into their input slots / triggers actions).
    if (this.bots) this.bots.update(dt);

    for (const p of this.players.values()) {
      if (p.killCooldown > 0) p.killCooldown = Math.max(0, p.killCooldown - dt);
      if (p.inVent) { p.moving = false; continue; }   // frozen while vented
      const input = this.inputs.get(p.id);
      if (!input) { p.moving = false; continue; }

      let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy); dx /= len; dy /= len;
        if (p.alive) {
          moveAndCollide(this.grid, p, dx * SPEED_PPS * dt, dy * SPEED_PPS * dt, this.closedDoors);
        } else {
          // Ghosts float freely through walls (clamped to the world bounds).
          p.x = Math.max(0, Math.min(WORLD.w, p.x + dx * SPEED_PPS * 1.25 * dt));
          p.y = Math.max(0, Math.min(WORLD.h, p.y + dy * SPEED_PPS * 1.25 * dt));
        }
        p.moving = true;
        if (dx !== 0) p.facing = dx > 0 ? 1 : -1;
      } else p.moving = false;
    }

    this.checkWin();
    if (this.state !== GameState.PLAYING) return;
    this.emitState();
  }

  // --- Win conditions -------------------------------------------------------

  livingByRole() {
    let imp = 0, crew = 0;
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      if (p.role === Role.IMPOSTOR) imp++; else crew++;
    }
    return { imp, crew };
  }

  get taskProgress() {
    let done = 0, total = 0;
    for (const p of this.players.values()) {
      if (p.role !== Role.CREWMATE) continue;
      done += p.tasksDone; total += p.tasksTotal;
    }
    return total ? done / total : 0;
  }

  /** Returns true if the game ended. Safe to call from PLAYING or MEETING. */
  checkWin() {
    if (this.state === GameState.ENDED) return true;
    const { imp, crew } = this.livingByRole();
    if (imp === 0) return this.endGame('crewmates');
    if (imp >= crew) return this.endGame('impostors');
    if (this.taskProgress >= 1) return this.endGame('crewmates');
    return false;
  }

  endGame(winner) {
    if (this.state === GameState.ENDED) return true;
    this.winner = winner;
    this.state = GameState.ENDED;
    this.stopLoop();
    const reveal = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, colorId: p.colorId, role: p.role,
    }));
    this.io.to(this.channel).emit(Events.GAME_OVER, { winner, players: reveal });
    return true;
  }

  // --- Serialization --------------------------------------------------------

  publicState() {
    return {
      t: Date.now(),
      bodies: this.bodies.map((b) => b.serialize()),
      doors: this.closedDoors,
      lightsOut: this.lightsOut,
      commsOut: this.commsOut,
      sabotage: this.sabotage
        ? { type: this.sabotage.type, timer: Math.max(0, this.sabotage.timer), maxTimer: this.sabotage.maxTimer, stations: this.sabotage.stations }
        : null,
      progress: this.taskProgress,
    };
  }

  /** Per-viewer snapshot: dead players (ghosts) are only visible to the dead. */
  serializeStateFor(viewer) {
    const ghostView = viewer && !viewer.alive;
    const players = [];
    for (const p of this.players.values()) {
      if (p.alive || ghostView || (viewer && p.id === viewer.id)) {
        players.push(p.serializeState());
      }
    }
    const base = this.publicState();
    base.players = players;
    if (viewer) {
      base.you = {
        role: viewer.role,
        alive: viewer.alive,
        inVent: viewer.inVent,
        ventId: viewer.ventId,
        ventGroup: viewer.ventId ? (VENTS.find((v) => v.id === viewer.ventId)?.group ?? null) : null,
        killCooldown: Math.ceil(viewer.killCooldown),
        sabotageCooldown: Math.ceil(this.sabotageCooldown),
        emergenciesLeft: Math.max(0, GameConfig.EMERGENCY_LIMIT - viewer.emergenciesUsed),
        tasks: viewer.tasks.map((t) => ({ id: t.id, done: t.done })),
      };
    }
    return base;
  }

  /** Initial snapshot for GAME_STARTED (no per-viewer filtering needed yet). */
  serializeState() {
    const base = this.publicState();
    base.players = [...this.players.values()].map((p) => p.serializeState());
    return base;
  }

  emitState() {
    for (const p of this.players.values()) {
      if (p.isBot) continue;
      this.io.to(p.id).emit(Events.STATE_UPDATE, this.serializeStateFor(p));
    }
  }

  serializeLobby() {
    return {
      code: this.code,
      state: this.state,
      hostId: this.hostId,
      minPlayers: GameConfig.MIN_PLAYERS,
      maxPlayers: GameConfig.MAX_PLAYERS,
      canStart: this.canStart(),
      players: [...this.players.values()].map((p) => p.serializeLobby()),
    };
  }

  broadcastLobby() {
    this.io.to(this.channel).emit(Events.ROOM_UPDATE, this.serializeLobby());
  }
}
