import { Events } from '/shared/constants.js';

/**
 * Thin OOP wrapper around the Socket.io client. The rest of the app talks to
 * the server exclusively through this class, so the transport stays swappable
 * and event names live in one shared place.
 *
 * Usage:
 *   const net = new Network();
 *   net.on(Events.ROOM_UPDATE, (room) => ...);
 *   net.createRoom({ name, colorId });
 */
export class Network {
  constructor() {
    // `io` is provided globally by /socket.io/socket.io.js
    if (typeof io === 'undefined') {
      throw new Error('Socket.io client not loaded.');
    }
    this.socket = io({ autoConnect: true });
    this.selfId = null;
    this._listeners = new Map(); // event -> Set<fn>

    this.socket.on('connect', () => this._emitLocal('connect'));
    this.socket.on('disconnect', () => this._emitLocal('disconnect'));

    // Re-broadcast every known server event to local subscribers.
    for (const evt of Object.values(Events)) {
      this.socket.on(evt, (data) => this._emitLocal(evt, data));
    }

    // Track our own id once we've joined a room.
    this.on(Events.ROOM_JOINED, (payload) => {
      this.selfId = payload.selfId;
    });
  }

  get connected() {
    return this.socket.connected;
  }

  /** Subscribe to a server event (or local 'connect'/'disconnect'). */
  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this._listeners.get(event)?.delete(fn);
  }

  _emitLocal(event, data) {
    const set = this._listeners.get(event);
    if (set) for (const fn of set) fn(data);
  }

  // --- Outbound actions -----------------------------------------------------

  createRoom(profile, ack) {
    this.socket.emit(Events.CREATE_ROOM, profile, ack);
  }

  joinRoom(profile, ack) {
    this.socket.emit(Events.JOIN_ROOM, profile, ack);
  }

  leaveRoom() {
    this.socket.emit(Events.LEAVE_ROOM);
  }

  toggleReady() {
    this.socket.emit(Events.TOGGLE_READY);
  }

  addBot() {
    this.socket.emit(Events.ADD_BOT);
  }

  removeBot() {
    this.socket.emit(Events.REMOVE_BOT);
  }

  startGame() {
    this.socket.emit(Events.START_GAME);
  }

  sendChat(text) {
    this.socket.emit(Events.CHAT_MESSAGE, { text });
  }

  /** Generic passthrough for events added in later steps (movement, tasks…). */
  send(event, payload) {
    this.socket.emit(event, payload);
  }
}
