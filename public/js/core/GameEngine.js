import { Events, GameConfig, Role, SabotageType, EMERGENCY_BUTTON } from '/shared/constants.js';
import { buildGrid, VENTS } from '/shared/skeld.js';
import { moveAndCollide } from '/shared/physics.js';
import { hasLineOfSight, dist } from '/shared/los.js';
import { Camera } from '/js/core/Camera.js';
import { InputHandler } from '/js/core/InputHandler.js';
import { Renderer } from '/js/render/Renderer.js';
import { ClientPlayer } from '/js/entities/ClientPlayer.js';
import { TaskManager } from '/js/tasks/TaskManager.js';
import { HUD } from '/js/ui/HUD.js';
import { SabotageMenu } from '/js/ui/SabotageMenu.js';

const SPEED_PPS = GameConfig.PLAYER_SPEED * 60;
const GHOST_SPEED = SPEED_PPS * 1.25;

const SABOTAGE_LABELS = {
  [SabotageType.REACTOR]: '⚛ Reactor meltdown — stabilize both pads!',
  [SabotageType.OXYGEN]: '🫧 Oxygen depleting — fix both keypads!',
  [SabotageType.COMMS]: '📡 Communications disabled',
  [SabotageType.LIGHTS]: '💡 Lights sabotaged',
};

/**
 * Client-side game loop and interaction brain. Predicts the local player,
 * interpolates everyone else, ingests authoritative snapshots, and drives the
 * task/HUD/sabotage UI. The server stays authoritative for every rule.
 */
export class GameEngine {
  constructor(net, canvas, opts) {
    this.net = net;
    this.role = opts.role;
    this.selfId = opts.selfId;
    this.knownImpostors = new Set(opts.impostorIds || []);
    this.viewRadius = GameConfig.VIEW_RADIUS;

    this.grid = buildGrid();
    this.camera = new Camera();
    this.renderer = new Renderer(canvas, this.grid);

    this.players = new Map();
    this.bodies = [];
    this.doors = [];
    this.sabotage = null;
    this.lightsOut = false;
    this.commsOut = false;
    this.progress = 0;
    this.you = { role: this.role, alive: true, inVent: false, ventId: null, ventGroup: null, killCooldown: 0, sabotageCooldown: 0 };
    this.interaction = {};
    this._lastVentId = undefined;

    this._ingestState(opts.state, true);
    this.self = this.players.get(this.selfId);
    if (this.self) {
      this.camera.setViewport(window.innerWidth, window.innerHeight);
      this.camera.follow(this.self.x, this.self.y, true);
    }

    // UI wiring.
    const hudRoot = document.getElementById('hud');
    hudRoot.hidden = false;
    this.hud = new HUD(hudRoot, {
      onUse: () => this._onUse(),
      onReport: () => this._onReport(),
      onKill: () => this._onKill(),
      onSabotage: () => this.sabotageMenu.toggle(),
      onVent: () => this._onVent(),
      onEmergency: () => this._onEmergency(),
    });
    this.sabotageMenu = new SabotageMenu(net, document.getElementById('overlay-root'));
    this.taskManager = new TaskManager(net, {
      overlayRoot: document.getElementById('overlay-root'),
      listEl: document.getElementById('task-list'),
      progressEl: document.getElementById('task-progress'),
      setInputEnabled: (on) => this.input.setEnabled(on),
    });
    this.taskManager.setTasks(opts.tasks, this.role === Role.IMPOSTOR);
    this.ventNav = document.getElementById('vent-nav');

    this.input = new InputHandler(net, {
      onUse: () => this._onUse(),
      onReport: () => this._onReport(),
      onKill: () => this._onKill(),
      onVent: () => this._onVent(),
      onMap: () => {},
    });

    this._unsub = net.on(Events.STATE_UPDATE, (s) => this._ingestState(s));

    this.running = true;
    this.lastTs = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);

    // Debug handle (used by the browser smoke test; harmless in production).
    if (typeof window !== 'undefined') window.__engine = this;
  }

  // --- State ingestion ------------------------------------------------------

  _ingestState(state, initial = false) {
    if (!state) return;
    if (state.players) {
      const present = new Set();
      for (const data of state.players) {
        present.add(data.id);
        const existing = this.players.get(data.id);
        if (existing) existing.applyServer(data);
        else this.players.set(data.id, new ClientPlayer(data, data.id === this.selfId));
      }
      for (const id of [...this.players.keys()]) {
        if (!present.has(id) && id !== this.selfId) this.players.delete(id);
      }
    }
    this.bodies = state.bodies || [];
    this.doors = state.doors || [];
    this.sabotage = state.sabotage || null;
    this.lightsOut = !!state.lightsOut;
    this.commsOut = !!state.commsOut;
    this.progress = state.progress || 0;
    if (state.you) this.you = state.you;

    if (!initial && this.taskManager) {
      this.taskManager.syncDone(state.you?.tasks, this.progress);
    }
  }

  // --- Effective vision -----------------------------------------------------

  get effectiveViewRadius() {
    if (this.you.role === Role.IMPOSTOR) return this.viewRadius * 1.35;
    if (this.lightsOut) return GameConfig.LIGHTS_VIEW_RADIUS;
    return this.viewRadius;
  }

  get isGhost() { return this.self && !this.self.alive; }

  // --- Loop -----------------------------------------------------------------

  _loop(ts) {
    if (!this.running) return;
    const dt = Math.min(0.05, (ts - this.lastTs) / 1000);
    this.lastTs = ts;
    this._update(dt);
    this.renderer.render(this);
    requestAnimationFrame(this._loop);
  }

  _update(dt) {
    const self = this.self;

    if (self) {
      const frozen = this.you.inVent || this.taskManager.hasOpenTask || this.sabotageMenu.isOpen;
      const { dx, dy } = this.input.getVector();
      if (!frozen && (dx !== 0 || dy !== 0)) {
        if (self.alive) {
          moveAndCollide(this.grid, self, dx * SPEED_PPS * dt, dy * SPEED_PPS * dt, this.doors);
        } else {
          // Ghost: free flight, no collision.
          self.x += dx * GHOST_SPEED * dt;
          self.y += dy * GHOST_SPEED * dt;
        }
        self.moving = true;
        self.animTime += dt;
        if (dx !== 0) self.facing = dx > 0 ? 1 : -1;
      } else {
        self.moving = false;
      }
      if (self.alive && !this.you.inVent) self.reconcile();
      else { self.serverX = self.x; self.serverY = self.y; } // we own ghost/vent position
    }

    for (const p of this.players.values()) {
      if (p === self) continue;
      p.interpolate(dt);
    }

    if (self) this.camera.follow(self.x, self.y);

    this._computeInteraction();
    this._updateHUD();
    this._updateVentNav();
  }

  // --- Interaction ----------------------------------------------------------

  _computeInteraction() {
    const self = this.self;
    const i = { task: null, fixStation: null, body: null, killTarget: null, vent: null, emergency: false };
    if (self && self.alive && !this.you.inVent) {
      i.task = this.taskManager.nearestTask(self);

      i.emergency = (this.you.emergenciesLeft ?? 0) > 0 &&
        dist(self.x, self.y, EMERGENCY_BUTTON.x, EMERGENCY_BUTTON.y) <= GameConfig.EMERGENCY_RANGE;

      if (this.sabotage && this.sabotage.stations) {
        for (const st of this.sabotage.stations) {
          if (!st.fixed && dist(self.x, self.y, st.x, st.y) <= GameConfig.USE_RANGE) { i.fixStation = st; break; }
        }
      }

      let bd = GameConfig.REPORT_RANGE;
      for (const b of this.bodies) {
        const d = dist(self.x, self.y, b.x, b.y);
        if (d <= bd) { bd = d; i.body = b; }
      }

      if (this.you.role === Role.IMPOSTOR) {
        let kd = GameConfig.KILL_RANGE;
        for (const p of this.players.values()) {
          if (!p.alive || p.id === self.id || this.knownImpostors.has(p.id)) continue;
          const d = dist(self.x, self.y, p.x, p.y);
          if (d <= kd && hasLineOfSight(this.grid, self.x, self.y, p.x, p.y)) { kd = d; i.killTarget = p; }
        }
        let vd = GameConfig.VENT_RANGE;
        for (const v of VENTS) {
          const d = dist(self.x, self.y, v.x, v.y);
          if (d <= vd) { vd = d; i.vent = v; }
        }
      }
    }
    this.interaction = i;
  }

  _updateHUD() {
    const i = this.interaction;
    const isImp = this.you.role === Role.IMPOSTOR;
    this.hud.update({
      alive: this.self ? this.self.alive : true,
      canUse: !!(i.task || i.fixStation),
      canReport: !!i.body,
      canEmergency: !!i.emergency,
      isImpostor: isImp,
      canKill: !!i.killTarget && this.you.killCooldown <= 0,
      killCooldown: this.you.killCooldown,
      sabotageCooldown: this.you.sabotageCooldown,
      canVent: isImp && (this.you.inVent || !!i.vent),
      inVent: this.you.inVent,
      sabotage: this.sabotage,
      sabotageLabel: this.sabotage ? SABOTAGE_LABELS[this.sabotage.type] : '',
      lightsOut: this.lightsOut,
      commsOut: this.commsOut,
    });
  }

  _updateVentNav() {
    if (!this.you.inVent) {
      if (this._lastVentId !== null) { this.ventNav.hidden = true; this.ventNav.innerHTML = ''; this._lastVentId = null; }
      return;
    }
    if (this._lastVentId === this.you.ventId) return;
    this._lastVentId = this.you.ventId;
    const group = this.you.ventGroup;
    const dests = VENTS.filter((v) => v.group === group && v.id !== this.you.ventId);
    this.ventNav.hidden = false;
    this.ventNav.innerHTML = `<div class="vent-title">Vent → </div>` +
      dests.map((v) => `<button data-vent="${v.id}">${v.id.replace('v_', '')}</button>`).join('') +
      `<button class="vent-exit" data-exit="1">Exit</button>`;
    this.ventNav.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.dataset.exit) this.net.send(Events.VENT_EXIT);
        else this.net.send(Events.VENT_MOVE, { ventId: b.dataset.vent });
      });
    });
  }

  // --- Action handlers ------------------------------------------------------

  _onUse() {
    const i = this.interaction;
    if (i.fixStation) { this.net.send(Events.SABOTAGE_FIX, { stationId: i.fixStation.id }); return; }
    if (i.task) this.taskManager.openTask(i.task);
  }

  _onReport() {
    if (this.interaction.body) this.net.send(Events.REPORT_BODY, { bodyId: this.interaction.body.id });
  }

  _onKill() {
    if (this.you.killCooldown > 0) return;
    if (this.interaction.killTarget) this.net.send(Events.KILL, { targetId: this.interaction.killTarget.id });
  }

  _onVent() {
    if (this.you.role !== Role.IMPOSTOR) return;
    if (this.you.inVent) this.net.send(Events.VENT_EXIT);
    else if (this.interaction.vent) this.net.send(Events.VENT_ENTER);
  }

  _onEmergency() {
    if (this.interaction.emergency) this.net.send(Events.EMERGENCY_MEETING);
  }

  // --- Meeting transitions (driven by App) ----------------------------------

  enterMeeting() {
    this.input?.setEnabled(false);
    this.taskManager?.active?.close();
    this.sabotageMenu?.close();
    document.getElementById('hud').hidden = true;
    this.ventNav.hidden = true;
  }

  exitMeeting() {
    if (!this.running) return;
    this.input?.setEnabled(true);
    document.getElementById('hud').hidden = false;
  }

  destroy() {
    this.running = false;
    this._unsub?.();
    this.input?.destroy();
    this.sabotageMenu?.close();
    document.getElementById('hud').hidden = true;
    this.ventNav.hidden = true;
  }
}
