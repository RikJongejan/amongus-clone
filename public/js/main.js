import { Events, Role, getColorById } from '/shared/constants.js';
import { Network } from '/js/net/Network.js';
import { Starfield } from '/js/fx/Starfield.js';
import { ScreenManager } from '/js/ui/ScreenManager.js';
import { MenuUI } from '/js/ui/MenuUI.js';
import { LobbyUI } from '/js/ui/LobbyUI.js';
import { GameEngine } from '/js/core/GameEngine.js';
import { MeetingUI } from '/js/ui/MeetingUI.js';

/**
 * Top-level client application. Owns the network connection and the UI
 * controllers, and routes server events to the right screen. The in-game
 * GameEngine is introduced in Step 2 and will be started from GAME_STARTED.
 */
class App {
  constructor() {
    this.screens = new ScreenManager();
    this.net = new Network();

    // Background eye-candy.
    new Starfield(document.getElementById('bg-stars'));

    this.menu = new MenuUI({
      onCreate: (profile) => this._create(profile),
      onJoin: (profile) => this._join(profile),
    });

    this.lobby = new LobbyUI(this.net, {
      onLeave: () => this._leave(),
    });

    this.meeting = new MeetingUI(this.net, document.getElementById('meeting-screen'));

    document.getElementById('go-back').addEventListener('click', () => {
      document.getElementById('game-over').hidden = true;
      this._leave();
    });

    this._bindNetwork();
    this.screens.show('main-menu');
  }

  _bindNetwork() {
    const net = this.net;

    net.on('connect', () => this.menu.setConnection(true));
    net.on('disconnect', () => this.menu.setConnection(false));

    net.on(Events.ROOM_JOINED, (payload) => {
      this.lobby.clearChat();
      this.lobby.render(payload.room);
      this.lobby.addSystem(`Joined room ${payload.room.code}`);
      this.screens.show('lobby-screen');
    });

    net.on(Events.ROOM_UPDATE, (room) => {
      // Only meaningful while we're in the lobby.
      if (this.screens.current === 'lobby-screen') this.lobby.render(room);
    });

    net.on(Events.ROOM_ERROR, ({ message }) => {
      if (this.screens.current === 'main-menu') this.menu.showError(message);
      else this.lobby.addSystem(`⚠ ${message}`);
    });

    net.on(Events.CHAT_BROADCAST, (msg) => {
      if (this.screens.current === 'lobby-screen') this.lobby.addChat(msg);
      else if (this.meeting.open) this.meeting.addChat(msg);
    });

    net.on(Events.GAME_STARTED, (payload) => this._onGameStarted(payload));
    net.on(Events.GAME_OVER, (payload) => this._onGameOver(payload));
    net.on(Events.ACTION_ERROR, ({ message }) => this._toast(message));

    net.on(Events.MEETING_STARTED, (payload) => {
      this.engine?.enterMeeting();
      this.meeting.show(payload, this.net.selfId, this.engine?.self?.alive ?? true);
    });
    net.on(Events.MEETING_UPDATE, (payload) => this.meeting.update(payload));
    net.on(Events.MEETING_ENDED, (payload) => {
      this.meeting.end(payload);
      // Leave the result up briefly, then resume the game (unless GAME_OVER fires).
      clearTimeout(this._meetingTimer);
      this._meetingTimer = setTimeout(() => {
        this.meeting.hide();
        this.engine?.exitMeeting();
      }, 4500);
    });
  }

  _create(profile) {
    this.net.createRoom(profile, (res) => {
      if (res && !res.ok) this.menu.showError(res.error || 'Could not create room.');
    });
  }

  _join(profile) {
    this.net.joinRoom(profile, (res) => {
      if (res && !res.ok) this.menu.showError(res.error || 'Could not join room.');
    });
  }

  _leave() {
    this.net.leaveRoom();
    this.screens.show('main-menu');
  }

  _onGameStarted(payload) {
    this.screens.show('game-screen');
    this._showRoleReveal(payload.yourRole);

    // Boot the in-game engine. The map geometry is imported directly from the
    // shared module; the server streams authoritative player snapshots.
    document.getElementById('game-over').hidden = true;
    this.engine?.destroy();
    this.engine = new GameEngine(this.net, document.getElementById('game-canvas'), {
      selfId: this.net.selfId,
      role: payload.yourRole,
      impostorIds: payload.impostorIds,
      tasks: payload.tasks,
      state: payload.state,
    });
  }

  _onGameOver({ winner, players }) {
    clearTimeout(this._meetingTimer);
    this.meeting.hide();
    this.engine?.destroy();
    const titleEl = document.getElementById('go-title');
    const subEl = document.getElementById('go-sub');
    const roster = document.getElementById('go-roster');
    const impostorsWin = winner === 'impostors';
    titleEl.textContent = impostorsWin ? 'Impostors Win' : 'Crewmates Win';
    titleEl.className = impostorsWin ? 'impostor' : 'crewmate';
    subEl.textContent = impostorsWin
      ? 'The impostors eliminated the crew.'
      : 'The crew completed their tasks or ejected the impostors.';
    roster.innerHTML = (players || [])
      .map((p) => `<li class="${p.role}"><span class="dot" style="background:${getColorById(p.colorId).hex}"></span>${p.name} — ${p.role}</li>`)
      .join('');
    document.getElementById('game-over').hidden = false;
  }

  _toast(message) {
    const el = document.getElementById('action-toast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { el.hidden = true; }, 1800);
  }

  _showRoleReveal(role) {
    const reveal = document.getElementById('role-reveal');
    const nameEl = document.getElementById('role-name');
    const descEl = document.getElementById('role-desc');
    const isImpostor = role === Role.IMPOSTOR;

    nameEl.textContent = isImpostor ? 'IMPOSTOR' : 'CREWMATE';
    nameEl.className = isImpostor ? 'impostor' : 'crewmate';
    descEl.textContent = isImpostor
      ? 'Sabotage and eliminate the crew. Blend in and survive the votes.'
      : 'Complete your tasks and find the impostors before it is too late.';

    reveal.hidden = false;
    clearTimeout(this._revealTimer);
    this._revealTimer = setTimeout(() => { reveal.hidden = true; }, 3500);
  }
}

window.addEventListener('DOMContentLoaded', () => new App());
