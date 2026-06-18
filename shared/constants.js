// Shared constants used by BOTH the Node server and the browser client.
// Served to the client via /shared/constants.js and imported on the server
// via a relative filesystem path. Keep this file free of any environment-
// specific code (no `window`, no `process`, no Node imports).

export const GameConfig = {
  MIN_PLAYERS: 4,        // minimum players (humans + bots) to start
  MAX_PLAYERS: 10,       // maximum players per room
  DEFAULT_IMPOSTORS: 2,  // impostor count for a full lobby
  TICK_RATE: 20,         // server state broadcasts per second
  PLAYER_SPEED: 3.0,     // pixels per frame at 60fps reference
  PLAYER_RADIUS: 16,     // collision/render radius
  KILL_COOLDOWN: 25,     // seconds between kills
  KILL_RANGE: 70,        // pixels: max distance to kill
  USE_RANGE: 65,         // pixels: distance to interact with tasks/report
  REPORT_RANGE: 90,      // pixels: distance to report a body
  VENT_RANGE: 45,        // pixels: distance to enter a vent
  VIEW_RADIUS: 260,      // line-of-sight radius in pixels
  LIGHTS_VIEW_RADIUS: 90,// reduced vision while lights are sabotaged
  TASKS_PER_PLAYER: 4,   // tasks assigned to each crewmate
  REACTOR_COUNTDOWN: 30, // seconds before a reactor/O2 sabotage is fatal
  DOOR_CLOSE_TIME: 10,   // seconds doors stay shut
  SABOTAGE_COOLDOWN: 20, // seconds between sabotages
  DISCUSSION_TIME: 15,   // seconds of discussion before voting opens
  VOTING_TIME: 30,       // seconds to cast votes
  EMERGENCY_RANGE: 80,   // distance to the emergency button
  EMERGENCY_LIMIT: 1,    // emergency meetings each player may call
  BOT_TASK_TIME: 3,      // seconds a bot "works" a fake task
  ROOM_CODE_LENGTH: 6,
};

// Where the cafeteria emergency-meeting button sits.
export const EMERGENCY_BUTTON = { x: 1220, y: 250 };

// Impostor sabotage options.
export const SabotageType = {
  LIGHTS: 'lights',     // reduces crew vision until fixed in Electrical
  REACTOR: 'reactor',   // meltdown: two pads must be held before the timer ends
  OXYGEN: 'oxygen',     // O2 depletes: two keypads before the timer ends
  COMMS: 'comms',       // disables the task list / map
  DOORS: 'doors',       // slam a room's doors shut for a few seconds
};

// Task mini-game kinds (wired to client overlays).
export const TaskType = {
  WIRING: 'wiring',
  SWIPE: 'swipe',
  DOWNLOAD: 'download',
};

// The classic Among Us color palette. `id` is the stable network identifier,
// `hex` the body fill, `shadow` the darker shade used for shading/visor.
export const PlayerColors = [
  { id: 'red',    name: 'Red',    hex: '#c51111', shadow: '#7a0838' },
  { id: 'blue',   name: 'Blue',   hex: '#132ed1', shadow: '#09158e' },
  { id: 'green',  name: 'Green',  hex: '#117f2d', shadow: '#0a4d2e' },
  { id: 'pink',   name: 'Pink',   hex: '#ed54ba', shadow: '#ac2bad' },
  { id: 'orange', name: 'Orange', hex: '#ef7d0d', shadow: '#b33e15' },
  { id: 'yellow', name: 'Yellow', hex: '#f5f557', shadow: '#c38823' },
  { id: 'black',  name: 'Black',  hex: '#3f474e', shadow: '#1e1f26' },
  { id: 'white',  name: 'White',  hex: '#d6e0f0', shadow: '#8394bf' },
  { id: 'purple', name: 'Purple', hex: '#6b2fbb', shadow: '#3b177c' },
  { id: 'brown',  name: 'Brown',  hex: '#71491e', shadow: '#5e2615' },
  { id: 'cyan',   name: 'Cyan',   hex: '#38fedc', shadow: '#24a8be' },
  { id: 'lime',   name: 'Lime',   hex: '#50ef39', shadow: '#15a742' },
];

// High-level lifecycle of a room.
export const GameState = {
  LOBBY: 'lobby',
  PLAYING: 'playing',
  MEETING: 'meeting',
  ENDED: 'ended',
};

export const Role = {
  CREWMATE: 'crewmate',
  IMPOSTOR: 'impostor',
};

// Network message names. Both ends import these so we never typo an event.
export const Events = {
  // --- client -> server ---
  CREATE_ROOM: 'create_room',
  JOIN_ROOM: 'join_room',
  LEAVE_ROOM: 'leave_room',
  TOGGLE_READY: 'toggle_ready',
  ADD_BOT: 'add_bot',
  REMOVE_BOT: 'remove_bot',
  START_GAME: 'start_game',
  CHAT_MESSAGE: 'chat_message',
  PLAYER_INPUT: 'player_input',
  // gameplay actions
  TASK_COMPLETE: 'task_complete',
  KILL: 'kill',
  REPORT_BODY: 'report_body',
  VENT_ENTER: 'vent_enter',
  VENT_MOVE: 'vent_move',
  VENT_EXIT: 'vent_exit',
  SABOTAGE: 'sabotage',
  SABOTAGE_FIX: 'sabotage_fix',
  EMERGENCY_MEETING: 'emergency_meeting',
  VOTE: 'vote',

  // --- server -> client ---
  ROOM_JOINED: 'room_joined',
  ROOM_ERROR: 'room_error',
  ROOM_UPDATE: 'room_update',
  GAME_STARTED: 'game_started',
  CHAT_BROADCAST: 'chat_broadcast',
  STATE_UPDATE: 'state_update',
  ACTION_ERROR: 'action_error',
  GAME_OVER: 'game_over',
  MEETING_STARTED: 'meeting_started',
  MEETING_UPDATE: 'meeting_update',
  MEETING_ENDED: 'meeting_ended',
};

export function getColorById(id) {
  return PlayerColors.find((c) => c.id === id) || PlayerColors[0];
}
