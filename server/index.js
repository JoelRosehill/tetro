/* Tetro Battle server: static file hosting + WebSocket game gateway.
 *
 *   node server/index.js        → http://localhost:8080
 *
 * Static hosting is included so the whole game runs from one process; in
 * production you'd put the client on a CDN and keep only the WS endpoint here.
 *
 * All game logic lives in Room (authoritative sims), EconomyManager (wallets)
 * and PayloadExecutor (shop). This file is transport only. */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Room } = require('./room');

const PORT = process.env.PORT || 8080;
const ROOT = path.join(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
};

// --- Static file server -------------------------------------------------------
const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';

  const filePath = path.join(ROOT, urlPath);
  // Path traversal guard: never serve outside the project root.
  if (!filePath.startsWith(ROOT) || filePath.includes('node_modules')) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

// --- WebSocket gateway ---------------------------------------------------------
const wss = new WebSocketServer({ server });
const rooms = new Map();
let nextClientId = 1;

function getRoom(id) {
  if (!rooms.has(id)) rooms.set(id, new Room(id));
  return rooms.get(id);
}

function sanitizeName(raw) {
  const s = String(raw || '').replace(/[^\w \-]/g, '').trim().slice(0, 16);
  return s || 'Player';
}

wss.on('connection', (ws, req) => {
  const id = 'p' + (nextClientId++);
  let room = null;
  let player = null;
  let alive = true;

  const send = (type, payload) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    }
  };

  // Basic flood protection — a client should never exceed ~30 msgs/sec.
  let msgCount = 0;
  const msgWindow = setInterval(() => { msgCount = 0; }, 1000);

  ws.on('message', (raw) => {
    if (++msgCount > 60) return;                 // drop, don't disconnect
    if (raw.length > 16 * 1024) return;

    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;
    const p = msg.payload || {};

    switch (msg.type) {
      case 'hello': {
        if (player) return;
        const roomId = String(p.room || 'main').replace(/[^\w-]/g, '').slice(0, 24) || 'main';
        room = getRoom(roomId);
        player = { id, name: sanitizeName(p.name), send, ready: false, inMatch: false };
        room.add(player);
        break;
      }
      case 'ready':
        if (room) room.setReady(id, p.ready);
        break;
      case 'input':
        if (room) room.onInput(id, p);
        break;
      case 'purchase':
        if (room) room.onPurchase(id, p);
        break;
      case 'leave':
        if (room) { room.remove(id); room = null; player = null; }
        break;
    }
  });

  ws.on('pong', () => { alive = true; });

  const heartbeat = setInterval(() => {
    if (!alive) { ws.terminate(); return; }
    alive = false;
    ws.ping();
  }, 15000);

  ws.on('close', () => {
    clearInterval(heartbeat);
    clearInterval(msgWindow);
    if (room) room.remove(id);
    // Drop empty rooms so long-lived servers don't leak.
    for (const [rid, r] of rooms) if (r.players.size === 0) rooms.delete(rid);
  });

  ws.on('error', () => {});
});

server.listen(PORT, () => {
  console.log(`\n  Tetro Battle server\n  → http://localhost:${PORT}\n`);
  console.log('  Open the URL in two browser windows to test multiplayer.\n');
});
