import { getColorById } from '/shared/constants.js';

/**
 * Lobby controller: renders the live player list from ROOM_UPDATE snapshots,
 * wires ready / start / bot / leave buttons, and drives the lobby chat.
 * All actions are routed through the Network instance.
 */
export class LobbyUI {
  constructor(net, { onLeave }) {
    this.net = net;
    this.onLeave = onLeave;
    this.room = null;

    this.el = {
      code: document.getElementById('room-code-display'),
      count: document.getElementById('player-count'),
      max: document.getElementById('player-max'),
      list: document.getElementById('player-list'),
      hostControls: document.getElementById('host-controls'),
      ready: document.getElementById('btn-ready'),
      start: document.getElementById('btn-start'),
      chatLog: document.getElementById('lobby-chat-log'),
      chatForm: document.getElementById('lobby-chat-form'),
      chatInput: document.getElementById('lobby-chat-input'),
    };

    this._wire();
  }

  _wire() {
    this.el.ready.addEventListener('click', () => this.net.toggleReady());
    this.el.start.addEventListener('click', () => this.net.startGame());
    document.getElementById('btn-add-bot').addEventListener('click', () => this.net.addBot());
    document.getElementById('btn-remove-bot').addEventListener('click', () => this.net.removeBot());
    document.getElementById('btn-leave').addEventListener('click', () => this.onLeave());

    document.getElementById('btn-copy-code').addEventListener('click', () => {
      if (this.room) navigator.clipboard?.writeText(this.room.code).catch(() => {});
    });

    this.el.chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.el.chatInput.value.trim();
      if (!text) return;
      this.net.sendChat(text);
      this.el.chatInput.value = '';
    });
  }

  /** Render a ROOM_UPDATE / room snapshot. */
  render(room) {
    this.room = room;
    const selfId = this.net.selfId;
    const isHost = room.hostId === selfId;
    const self = room.players.find((p) => p.id === selfId);

    this.el.code.textContent = room.code;
    this.el.count.textContent = room.players.length;
    this.el.max.textContent = room.maxPlayers;

    // Player cards
    this.el.list.innerHTML = '';
    for (const p of room.players) {
      this.el.list.appendChild(this._playerCard(p, room.hostId));
    }

    // Host-only controls
    this.el.hostControls.hidden = !isHost;

    // Ready button reflects self state
    if (self) {
      this.el.ready.textContent = self.ready ? 'Not Ready' : 'Ready';
      this.el.ready.classList.toggle('is-ready', self.ready);
    }

    // Start button: host only, and only when the room reports it can start
    this.el.start.hidden = !isHost;
    this.el.start.disabled = !(isHost && room.canStart);
    this.el.start.title = room.canStart
      ? 'Start the game'
      : `Need ${room.minPlayers}+ players and everyone ready`;
  }

  _playerCard(p, hostId) {
    const li = document.createElement('li');
    li.className = 'player-card';
    const color = getColorById(p.colorId);

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.style.background = color.hex;
    avatar.style.borderColor = color.shadow;

    const name = document.createElement('span');
    name.className = 'pname';
    name.textContent = p.name;

    li.append(avatar, name);

    if (p.id === hostId) li.appendChild(this._tag('host', 'Host'));
    if (p.isBot) li.appendChild(this._tag('bot', 'Bot'));
    else li.appendChild(this._tag(p.ready ? 'ready' : 'notready', p.ready ? 'Ready' : '…'));

    return li;
  }

  _tag(cls, text) {
    const t = document.createElement('span');
    t.className = `tag ${cls}`;
    t.textContent = text;
    return t;
  }

  // --- Chat -----------------------------------------------------------------

  addChat({ name, colorId, text }) {
    const li = document.createElement('li');
    const color = getColorById(colorId);
    const nameSpan = document.createElement('span');
    nameSpan.className = 'chat-name';
    nameSpan.style.color = color.hex;
    nameSpan.textContent = `${name}: `;
    li.append(nameSpan, document.createTextNode(text));
    this.el.chatLog.appendChild(li);
    this.el.chatLog.scrollTop = this.el.chatLog.scrollHeight;
  }

  addSystem(text) {
    const li = document.createElement('li');
    li.className = 'chat-system';
    li.textContent = text;
    this.el.chatLog.appendChild(li);
    this.el.chatLog.scrollTop = this.el.chatLog.scrollHeight;
  }

  clearChat() {
    this.el.chatLog.innerHTML = '';
  }
}
