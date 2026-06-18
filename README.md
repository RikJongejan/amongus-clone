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
│   ├── Room.js             # a single lobby/game room
│   └── ServerPlayer.js     # authoritative per-player state
└── public/
    ├── index.html
    ├── css/style.css
    └── js/
        ├── main.js         # App: wires network + UI together
        ├── net/Network.js  # Socket.io client wrapper
        ├── fx/Starfield.js # animated menu background
        └── ui/             # ScreenManager, MenuUI, LobbyUI
```

## Build roadmap

- **Step 1 ✅** — Project structure, HTML/CSS layout, client/server Socket.io
  connection, working lobby (create/join, ready, bots, chat, role assignment).
- **Step 2** — GameEngine, Canvas renderer, The Skeld map, movement with
  collision and a line-of-sight / fog-of-war system.
- **Step 3** — Interactive tasks (wiring, swipe card, download) and impostor
  mechanics (vents, kills, sabotage) with their UI.
- **Step 4** — Meeting/voting UI, in-game chat, and crewmate/impostor bot AI.

## License

MIT
