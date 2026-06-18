import { GameConfig, Events, Role } from '../shared/constants.js';
import { buildGrid } from '../shared/skeld.js';
import { Room } from './Room.js';

/**
 * Owns all rooms and routes Socket.io events to the right room. Keeps a
 * socket -> roomCode index so we can clean up cleanly on disconnect.
 */
export class GameServer {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();        // code -> Room
    this.socketRoom = new Map();   // socketId -> roomCode
    this.grid = buildGrid();       // one immutable collision grid, shared by all rooms
    this.registerHandlers();
  }

  generateRoomCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous chars
    let code;
    do {
      code = '';
      for (let i = 0; i < GameConfig.ROOM_CODE_LENGTH; i++) {
        code += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
    } while (this.rooms.has(code));
    return code;
  }

  getRoomOf(socket) {
    const code = this.socketRoom.get(socket.id);
    return code ? this.rooms.get(code) : null;
  }

  registerHandlers() {
    this.io.on('connection', (socket) => {
      console.log(`[+] socket connected: ${socket.id}`);

      socket.on(Events.CREATE_ROOM, (payload, ack) =>
        this.handleCreateRoom(socket, payload, ack));
      socket.on(Events.JOIN_ROOM, (payload, ack) =>
        this.handleJoinRoom(socket, payload, ack));
      socket.on(Events.LEAVE_ROOM, () => this.handleLeave(socket));
      socket.on(Events.TOGGLE_READY, () => this.handleToggleReady(socket));
      socket.on(Events.ADD_BOT, () => this.handleAddBot(socket));
      socket.on(Events.REMOVE_BOT, () => this.handleRemoveBot(socket));
      socket.on(Events.START_GAME, () => this.handleStartGame(socket));
      socket.on(Events.CHAT_MESSAGE, (payload) => this.handleChat(socket, payload));
      socket.on(Events.PLAYER_INPUT, (payload) => this.handleInput(socket, payload));

      // Gameplay actions (Step 3)
      socket.on(Events.TASK_COMPLETE, (p) => this.act(socket, (r) => r.completeTask(socket.id, p?.taskId)));
      socket.on(Events.KILL, (p) => this.act(socket, (r) => r.kill(socket.id, p?.targetId)));
      socket.on(Events.REPORT_BODY, (p) => this.handleReport(socket, p));
      socket.on(Events.VENT_ENTER, () => this.act(socket, (r) => r.ventEnter(socket.id)));
      socket.on(Events.VENT_MOVE, (p) => this.act(socket, (r) => r.ventMove(socket.id, p?.ventId)));
      socket.on(Events.VENT_EXIT, () => this.act(socket, (r) => r.ventExit(socket.id)));
      socket.on(Events.SABOTAGE, (p) => this.act(socket, (r) => r.startSabotage(socket.id, p?.type, p?.roomId)));
      socket.on(Events.SABOTAGE_FIX, (p) => this.act(socket, (r) => r.fixSabotage(socket.id, p?.stationId)));
      socket.on(Events.EMERGENCY_MEETING, () => this.act(socket, (r) => r.emergencyMeeting(socket.id)));
      socket.on(Events.VOTE, (p) => this.act(socket, (r) => r.castVote(socket.id, p?.targetId)));

      socket.on('disconnect', () => {
        console.log(`[-] socket disconnected: ${socket.id}`);
        this.handleLeave(socket);
      });
    });
  }

  // --- Room joining ---------------------------------------------------------

  joinSocketToRoom(socket, room, player) {
    socket.join(room.channel);
    this.socketRoom.set(socket.id, room.code);
    // Tell just this client they're in, including their own id.
    socket.emit(Events.ROOM_JOINED, {
      selfId: socket.id,
      room: room.serializeLobby(),
    });
    room.broadcastLobby();
  }

  handleCreateRoom(socket, payload = {}, ack) {
    // Defensive: if this socket was already in a room, clean it up first.
    this.handleLeave(socket);

    const code = this.generateRoomCode();
    const room = new Room(code, this.io, this.grid);
    this.rooms.set(code, room);

    const result = room.addPlayer(socket.id, payload.name, payload.colorId);
    if (!result.ok) {
      this.rooms.delete(code);
      this.fail(socket, ack, result.error);
      return;
    }
    this.joinSocketToRoom(socket, room, result.player);
    if (typeof ack === 'function') ack({ ok: true, code });
  }

  handleJoinRoom(socket, payload = {}, ack) {
    const code = (payload.code || '').toString().trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return this.fail(socket, ack, 'Room not found.');

    this.handleLeave(socket);

    const result = room.addPlayer(socket.id, payload.name, payload.colorId);
    if (!result.ok) return this.fail(socket, ack, result.error);

    this.joinSocketToRoom(socket, room, result.player);
    if (typeof ack === 'function') ack({ ok: true, code });
  }

  handleLeave(socket) {
    const room = this.getRoomOf(socket);
    if (!room) return;

    room.removePlayer(socket.id);
    socket.leave(room.channel);
    this.socketRoom.delete(socket.id);

    if (room.isEmptyOfHumans()) {
      room.stopLoop();
      this.rooms.delete(room.code);
      console.log(`[x] room ${room.code} closed (no humans left)`);
    } else {
      room.broadcastLobby();
    }
  }

  handleInput(socket, payload = {}) {
    const room = this.getRoomOf(socket);
    if (!room) return;
    room.setInput(socket.id, payload);
  }

  /** Run a gameplay action against the caller's room, surfacing any error. */
  act(socket, fn) {
    const room = this.getRoomOf(socket);
    if (!room) return null;
    const result = fn(room) || {};
    if (!result.ok && result.error) {
      socket.emit(Events.ACTION_ERROR, { message: result.error });
    }
    return result;
  }

  handleReport(socket, payload = {}) {
    const room = this.getRoomOf(socket);
    if (!room) return;
    const result = room.reportBody(socket.id, payload?.bodyId);
    if (!result.ok) {
      if (result.error) socket.emit(Events.ACTION_ERROR, { message: result.error });
      return;
    }
    // A meeting/voting round is wired up in Step 4; announce the report for now.
    this.io.to(room.channel).emit(Events.CHAT_BROADCAST, {
      senderId: 'system', name: 'SYSTEM', colorId: 'white',
      text: `${result.reporter.name} reported a body!`, ts: Date.now(),
    });
  }

  // --- Lobby actions --------------------------------------------------------

  handleToggleReady(socket) {
    const room = this.getRoomOf(socket);
    if (!room) return;
    room.toggleReady(socket.id);
    room.broadcastLobby();
  }

  requireHost(socket) {
    const room = this.getRoomOf(socket);
    if (!room || room.hostId !== socket.id) return null;
    return room;
  }

  handleAddBot(socket) {
    const room = this.requireHost(socket);
    if (!room) return;
    room.addBot();
    room.broadcastLobby();
  }

  handleRemoveBot(socket) {
    const room = this.requireHost(socket);
    if (!room) return;
    room.removeBot();
    room.broadcastLobby();
  }

  handleStartGame(socket) {
    const room = this.requireHost(socket);
    if (!room) return;

    const result = room.startGame();
    if (!result.ok) {
      socket.emit(Events.ROOM_ERROR, { message: result.error });
      return;
    }

    const impostorSet = new Set(result.impostorIds);
    const initialState = room.serializeState();
    // Send each human their private role assignment + the initial snapshot.
    for (const player of room.players.values()) {
      if (player.isBot) continue;
      this.io.to(player.id).emit(Events.GAME_STARTED, {
        yourRole: impostorSet.has(player.id) ? Role.IMPOSTOR : Role.CREWMATE,
        // Impostors learn who their fellow impostors are.
        impostorIds: impostorSet.has(player.id) ? result.impostorIds : undefined,
        tasks: player.tasks,            // this player's task list (with map positions)
        room: room.serializeLobby(),
        state: initialState,
      });
    }
    console.log(`[>] room ${room.code} started with ${room.playerCount} players`);
  }

  handleChat(socket, payload = {}) {
    const room = this.getRoomOf(socket);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player) return;

    const text = (payload.text || '').toString().trim().slice(0, 200);
    if (!text) return;

    const msg = {
      senderId: player.id,
      name: player.name,
      colorId: player.colorId,
      text,
      ghost: !player.alive,
      ts: Date.now(),
    };

    // Living players' messages go to everyone; dead players' chat is only seen
    // by other dead players (ghost chat).
    if (player.alive) {
      this.io.to(room.channel).emit(Events.CHAT_BROADCAST, msg);
    } else {
      for (const p of room.players.values()) {
        if (!p.isBot && !p.alive) this.io.to(p.id).emit(Events.CHAT_BROADCAST, msg);
      }
    }
  }

  fail(socket, ack, message) {
    if (typeof ack === 'function') ack({ ok: false, error: message });
    socket.emit(Events.ROOM_ERROR, { message });
  }
}
