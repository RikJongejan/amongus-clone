# Among Us — Web Clone

A playable, browser-based clone of *Among Us*, rendered with the HTML5 Canvas
API and backed by an authoritative Node.js + Socket.io server. Written in
modular, object-oriented ES6+ JavaScript — no front-end framework.

## Tech stack

- **Client:** HTML5 Canvas (game rendering), CSS (UI overlays/menus), ES module classes.
- **Server:** Node.js, Express (static hosting), Socket.io (real-time state sync).
- **Shared:** `shared/constants.js` is imported by both ends so event names,
  colors, and config never drift apart.

## Getting started

```bash
npm install
npm start          # production
npm run dev        # auto-reload (node --watch)
```

Then open <http://localhost:3000> in one or more browser tabs.

- **Create Game** generates a 6-character room code.
- Share the code; others use **Join**.
- The host can **Add Bot** to fill empty slots, then **Start Game**.

## Project structure

```
amongus-clone/
├── package.json
├── shared/
│   └── constants.js        # config + colors + network event names (both ends)
├── server/
│   ├── server.js           # express + http + socket.io bootstrap
│   ├── GameServer.js       # room registry + socket event routing
│   ├── Room.js             # authoritative game loop, tasks, kills, meetings
│   ├── ServerPlayer.js     # per-player state + Body (corpse)
│   └── BotAI.js            # crewmate + impostor bot brains
├── shared/                 # imported by BOTH ends
│   ├── constants.js        # config, colors, events, sabotage/task types
│   ├── skeld.js            # map geometry, tile grid, vents, doors, tasks
│   ├── physics.js          # AABB-vs-tile collision (+ dynamic door rects)
│   ├── los.js              # line-of-sight raycast (kill validation, bots)
│   └── pathfind.js         # A* over the tile grid (bot navigation)
└── public/
    ├── index.html
    ├── css/style.css
    └── js/
        ├── main.js              # App: wires network + UI + engine together
        ├── net/Network.js       # Socket.io client wrapper
        ├── core/                # GameEngine, Camera, InputHandler
        ├── render/              # Renderer, LineOfSight
        ├── entities/            # ClientPlayer (prediction + interpolation)
        ├── tasks/               # Task base + Wiring/Swipe/Download + TaskManager
        ├── fx/Starfield.js      # animated menu background
        └── ui/                  # ScreenManager, MenuUI, LobbyUI, HUD,
                                 # SabotageMenu, MeetingUI
```

## Controls

| Key / Button | Action |
|---|---|
| **WASD / Arrows** | Move |
| **E / Space** | Use (do a task, fix a sabotage) |
| **R** | Report a body |
| **Q** | Kill (impostor) |
| **F** | Enter / exit vent (impostor) |
| **Sabotage** button | Open the sabotage menu (impostor) |
| **Meeting** button | Call an emergency meeting (on the cafeteria button) |

## Features

- **Lobby** — create/join with a room code, color picker, ready-up, fill empty
  slots with bots, lobby chat.
- **The Skeld** — 14 rooms + corridors on a tile grid; the *same* grid drives
  server collision, client prediction, line-of-sight, and bot pathfinding.
- **Movement** — server-authoritative with client-side prediction + smoothing,
  and a raycast **fog-of-war** (reduced further when the lights are sabotaged).
- **Tasks** — three polished mini-games (Fix Wiring, Swipe Card, Download Data)
  with a task list and a shared progress bar.
- **Impostor** — kill (cooldown + range + line-of-sight check), vent fast-travel,
  and sabotage: **lights**, **reactor meltdown**, **O2**, **comms**, and
  **close doors** (which become real collision).
- **Meetings** — report a body or call an emergency meeting → discussion, live
  chat (ghosts get their own chat), timed voting, ejection reveal.
- **Win conditions** — crew finish all tasks / eject all impostors; impostors
  reach numeric parity or run out a reactor/O2 sabotage.
- **Bots** — crewmate bots A*-pathfind between rooms and complete tasks;
  impostor bots stalk, stealth-kill only when unwitnessed, and vent; both vote
  in meetings with a bandwagon bias toward the most-accused player.

## Tests

```bash
npm start                         # then, in another shell:
node test/map.test.mjs            # map connectivity + collision (no server)
node test/gameplay.test.mjs       # tasks/kills/vents/sabotage/doors/wins
node test/bots.test.mjs           # bot AI + meeting/voting lifecycle
node test/lobby.test.mjs          # lobby flow over real sockets (needs server)
node test/movement.test.mjs       # networked movement + collision (needs server)
node test/browser-smoke.mjs       # full UI in headless Chrome (needs server)
```

The browser smoke test drives the real client through the Chrome DevTools
Protocol (create → bots → start → move → open a task → call a meeting → vote)
and fails on any console error.

## Build roadmap — all complete ✅

- **Step 1** — Project structure, HTML/CSS layout, Socket.io lobby.
- **Step 2** — GameEngine, Canvas renderer, The Skeld, movement + line-of-sight.
- **Step 3** — Interactive tasks and impostor mechanics (vents, kills, sabotage).
- **Step 4** — Meeting/voting UI, in-game chat, and crewmate/impostor bot AI.

## License

MIT
