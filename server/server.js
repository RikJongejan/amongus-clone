import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { GameServer } from './GameServer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: { origin: '*' },
});

// Serve the client and the shared constants module.
app.use(express.static(path.join(ROOT, 'public')));
app.use('/shared', express.static(path.join(ROOT, 'shared')));

// Simple health check.
app.get('/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));

// Wire up all multiplayer logic.
const gameServer = new GameServer(io);

server.listen(PORT, () => {
  console.log('======================================');
  console.log('  Among Us Clone — server running');
  console.log(`  http://localhost:${PORT}`);
  console.log('======================================');
});

export { gameServer };
