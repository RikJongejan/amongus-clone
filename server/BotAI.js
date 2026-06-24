import { GameConfig, Role } from '../shared/constants.js';
import { ROOMS, VENTS, roomCenter } from '../shared/skeld.js';
import { findPath } from '../shared/pathfind.js';
import { hasLineOfSight, dist } from '../shared/los.js';

const ARRIVE = 16;          // px: close enough to a waypoint
const CHASE_RANGE = 230;    // px: impostor starts pursuing a victim
const rand = (a) => a[Math.floor(Math.random() * a.length)];

/**
 * Drives all bots in a room. Crewmate bots pathfind room-to-room and complete
 * their tasks; impostor bots roam, stalk, and stealth-kill when no crewmate is
 * watching, and occasionally vent. Both vote during meetings (with a bandwagon
 * bias toward the most-accused player).
 */
export class BotController {
  constructor(room) {
    this.room = room;
    this.grid = room.grid;
    for (const p of room.players.values()) {
      if (p.isBot) p.ai = this._freshMemory(p);
    }
  }

  _freshMemory(bot) {
    return {
      kind: bot.role === Role.IMPOSTOR ? 'impostor' : 'crew',
      path: [], wp: 0, goal: null,
      workTimer: 0, repathTimer: Math.random(), idleTimer: 0,
      lastX: bot.x, lastY: bot.y, stuckTimer: 0,
      ventCycle: 0, voteDelay: null,
    };
  }

  // --- Per-tick driving -----------------------------------------------------

  update(dt) {
    for (const bot of this.room.players.values()) {
      if (!bot.isBot) continue;
      if (!bot.ai) bot.ai = this._freshMemory(bot);
      if (!bot.alive) { this._clearMove(bot); continue; }
      if (bot.ai.kind === 'impostor') this._thinkImpostor(bot, dt);
      else this._thinkCrew(bot, dt);
    }
  }

  /** Bots vote during the voting phase, after a short, staggered delay. */
  updateMeeting(dt) {
    const m = this.room.meeting;
    if (!m || m.phase !== 'voting') return;
    for (const bot of this.room.players.values()) {
      if (!bot.isBot || !bot.alive || !bot.ai) continue;
      if (m.votes.has(bot.id)) continue;
      if (bot.ai.voteDelay == null) bot.ai.voteDelay = 3 + Math.random() * 12;
      bot.ai.voteDelay -= dt;
      if (bot.ai.voteDelay <= 0) this._castBotVote(bot);
    }
    // Reset vote delays once the meeting is over (memory reused next round).
    if (m.phase !== 'voting') for (const b of this.room.players.values()) if (b.ai) b.ai.voteDelay = null;
  }

  _castBotVote(bot) {
    const m = this.room.meeting;
    const alive = [...this.room.players.values()].filter((p) => p.alive && p.id !== bot.id);
    let target = 'skip';

    // Bandwagon: who currently has the most votes ("most accused")?
    const counts = new Map();
    for (const t of m.votes.values()) if (t !== 'skip') counts.set(t, (counts.get(t) || 0) + 1);
    let leader = null, lead = 0;
    for (const [t, n] of counts) if (n > lead) { lead = n; leader = t; }

    if (bot.role === Role.IMPOSTOR) {
      // Impostors push a vote onto a crewmate (preferably the bandwagon target).
      const crew = alive.filter((p) => p.role !== Role.IMPOSTOR);
      if (leader && this.room.players.get(leader)?.role !== Role.IMPOSTOR && Math.random() < 0.6) target = leader;
      else if (crew.length && Math.random() < 0.75) target = rand(crew).id;
      else target = 'skip';
    } else {
      // Crewmates: follow the bandwagon, vote randomly, or skip.
      if (leader && Math.random() < 0.5) target = leader;
      else if (Math.random() < 0.45) target = rand(alive).id;
      else target = 'skip';
    }
    this.room.castVote(bot.id, target);
  }

  // --- Crewmate behaviour ---------------------------------------------------

  _thinkCrew(bot, dt) {
    const ai = bot.ai;

    // Working a task: stand still, then complete it.
    if (ai.workTimer > 0) {
      this._clearMove(bot);
      ai.workTimer -= dt;
      if (ai.workTimer <= 0 && ai.goal?.taskId) {
        this.room.completeTask(bot.id, ai.goal.taskId);
        ai.goal = null; ai.path = [];
      }
      return;
    }

    if (!ai.goal) this._pickCrewGoal(bot);
    this._followPath(bot, dt, () => {
      // Arrived at the goal.
      if (ai.goal?.taskId) ai.workTimer = GameConfig.BOT_TASK_TIME * (0.6 + Math.random() * 0.8);
      else { ai.idleTimer = 0.5 + Math.random(); ai.goal = null; }
    });
  }

  _pickCrewGoal(bot) {
    const undone = bot.tasks.filter((t) => !t.done);
    if (undone.length) {
      const t = undone[0];
      bot.ai.goal = { x: t.x, y: t.y, taskId: t.id };
    } else {
      const room = rand(ROOMS);
      const c = roomCenter(room);
      bot.ai.goal = { x: c.x, y: c.y };
    }
    this._repath(bot);
  }

  // --- Impostor behaviour ---------------------------------------------------

  _thinkImpostor(bot, dt) {
    const ai = bot.ai;

    // Finish any vent cycle in progress.
    if (bot.inVent) { this._clearMove(bot); this._ventLogic(bot, dt); return; }

    // Look for a victim.
    const victim = this._findVictim(bot);
    if (victim) {
      const d = dist(bot.x, bot.y, victim.x, victim.y);
      if (d <= GameConfig.KILL_RANGE && bot.killCooldown <= 0 && !this._hasWitness(bot, victim)) {
        this.room.kill(bot.id, victim.id);
        ai.goal = null; ai.path = [];
        this._clearMove(bot);
        return;
      }
      // Chase: keep pathing toward the victim.
      ai.goal = { x: victim.x, y: victim.y };
      ai.repathTimer -= dt;
      if (ai.repathTimer <= 0 || !ai.path.length) { this._repath(bot); ai.repathTimer = 0.4; }
      this._followPath(bot, dt, () => { ai.goal = null; });
      return;
    }

    // Occasionally duck into a vent to reposition.
    if (Math.random() < 0.0015) {
      const v = this._nearVent(bot);
      if (v && !this._hasWitness(bot, bot)) { this.room.ventEnter(bot.id); bot.ai.ventCycle = 1.5 + Math.random() * 2; return; }
    }

    // Otherwise roam.
    if (!ai.goal) { const c = roomCenter(rand(ROOMS)); ai.goal = { x: c.x, y: c.y }; this._repath(bot); }
    this._followPath(bot, dt, () => { ai.goal = null; });
  }

  _ventLogic(bot, dt) {
    bot.ai.ventCycle -= dt;
    if (bot.ai.ventCycle <= 0) {
      // 60% hop to a connected vent, then exit next cycle.
      const group = VENTS.find((v) => v.id === bot.ventId)?.group;
      const dests = VENTS.filter((v) => v.group === group && v.id !== bot.ventId);
      if (dests.length && Math.random() < 0.6) { this.room.ventMove(bot.id, rand(dests).id); bot.ai.ventCycle = 1; }
      else this.room.ventExit(bot.id);
    }
  }

  _findVictim(bot) {
    let best = null, bestD = CHASE_RANGE;
    for (const p of this.room.players.values()) {
      if (!p.alive || p.role === Role.IMPOSTOR) continue;
      const d = dist(bot.x, bot.y, p.x, p.y);
      if (d < bestD && hasLineOfSight(this.grid, bot.x, bot.y, p.x, p.y)) { bestD = d; best = p; }
    }
    return best;
  }

  /** Any living crewmate (besides the victim) who can see the would-be killer. */
  _hasWitness(bot, victim) {
    for (const p of this.room.players.values()) {
      if (!p.alive || p.role === Role.IMPOSTOR || p.id === victim.id || p.id === bot.id) continue;
      if (dist(p.x, p.y, bot.x, bot.y) < GameConfig.VIEW_RADIUS && hasLineOfSight(this.grid, p.x, p.y, bot.x, bot.y)) {
        return true;
      }
    }
    return false;
  }

  _nearVent(bot) {
    for (const v of VENTS) if (dist(bot.x, bot.y, v.x, v.y) <= GameConfig.VENT_RANGE) return v;
    return null;
  }

  // --- Movement helpers -----------------------------------------------------

  _repath(bot) {
    const g = bot.ai.goal;
    if (!g) { bot.ai.path = []; return; }
    bot.ai.path = findPath(this.grid, bot.x, bot.y, g.x, g.y);
    bot.ai.wp = 0;
  }

  /** Steer the bot along its path; call onArrive() when the goal is reached. */
  _followPath(bot, dt, onArrive) {
    const ai = bot.ai;
    if (!ai.path || ai.wp >= ai.path.length) {
      // Either no path or finished it. Are we basically on the goal?
      if (ai.goal && dist(bot.x, bot.y, ai.goal.x, ai.goal.y) <= GameConfig.USE_RANGE) {
        this._clearMove(bot); onArrive?.(); return;
      }
      if (ai.goal) this._repath(bot);
      if (!ai.path || ai.wp >= ai.path.length) { this._clearMove(bot); onArrive?.(); return; }
    }

    // Skip any waypoints we've effectively reached (prevents micro-oscillation
    // and keeps us aiming a little ahead).
    while (ai.wp < ai.path.length && dist(bot.x, bot.y, ai.path[ai.wp].x, ai.path[ai.wp].y) <= ARRIVE) ai.wp++;
    if (ai.wp >= ai.path.length) { this._clearMove(bot); onArrive?.(); return; }

    // Steer straight at the current waypoint using the RAW delta with a small
    // pixel deadzone — so a "mostly right, a little up" step still presses up
    // and the bot rounds the corner instead of grinding into the wall.
    const wp = ai.path[ai.wp];
    const dx = wp.x - bot.x, dy = wp.y - bot.y;
    const th = 2;
    const inp = this.room.inputs.get(bot.id);
    inp.left = dx < -th; inp.right = dx > th; inp.up = dy < -th; inp.down = dy > th;

    // Stuck detection: repath; if still stuck after a few tries, abandon this
    // goal so the bot picks a fresh destination next think.
    if (Math.hypot(bot.x - ai.lastX, bot.y - ai.lastY) < 0.8) {
      ai.stuckTimer += dt;
      if (ai.stuckTimer > 0.7) {
        ai.stuckTimer = 0;
        ai.stuckCount = (ai.stuckCount || 0) + 1;
        if (ai.stuckCount >= 3) { ai.goal = null; ai.path = []; ai.stuckCount = 0; }
        else this._repath(bot);
      }
    } else { ai.stuckTimer = 0; ai.stuckCount = 0; }
    ai.lastX = bot.x; ai.lastY = bot.y;
  }

  _clearMove(bot) {
    const inp = this.room.inputs.get(bot.id);
    if (inp) { inp.left = inp.right = inp.up = inp.down = false; }
  }
}
