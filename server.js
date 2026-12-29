'use strict';
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');
const { rooms, createRoom, startLoop } = require('./server/rooms');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

function addresses() {
  const list = Object.values(os.networkInterfaces()).flat()
    .filter(n => (n.family === 'IPv4' || n.family === 4) && !n.internal).map(n => n.address);
  // Radmin VPN hands out 26.x.x.x addresses.
  const radmin = process.env.RADMIN_IP || list.find(a => a.startsWith('26.'));
  return { radmin, lan: list.filter(a => a !== radmin) };
}
function links(code) {
  const { radmin, lan } = addresses(), q = `/?room=${code}`;
  return {
    radmin: radmin ? `http://${radmin}:${PORT}${q}` : '',
    lan: lan.map(a => `http://${a}:${PORT}${q}`)
  };
}

const app = express();
app.disable('x-powered-by');
const pub = path.join(__dirname, 'public');
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.use(express.static(pub));
app.get(/^\/room[=/][A-Za-z]{4}$/, (req, res) => res.sendFile(path.join(pub, 'index.html')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024, perMessageDeflate: false });

wss.on('connection', ws => {
  let room = null, token = null, count = 0;
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  const budget = setInterval(() => { count = 0; }, 1000);
  const fail = text => { ws.send(JSON.stringify({ t: 'error', text })); ws.close(); };

  ws.on('message', raw => {
    if (++count > 200) return ws.terminate();
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'ping') return ws.send(JSON.stringify({ t: 'pong', c: msg.c }));
    if (!room) {
      if (msg.t !== 'create' && msg.t !== 'join') return;
      const target = msg.t === 'create' ? createRoom(links) : rooms.get(String(msg.code).toUpperCase());
      if (!target) return fail(msg.t === 'create' ? 'Server is full.' : 'No room with that code.');
      token = target.join(ws, msg);
      if (!token) return fail(`That room is full (${target.mode}).`);
      room = target;
      return;
    }
    if (msg.t === 'leave') { room.leave(token, ws, true); room = null; return ws.close(); }
    room.handle(token, msg);
  });
  ws.on('close', () => { clearInterval(budget); if (room) room.leave(token, ws, false); });
});

// Detect silently dropped VPN links.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; ws.ping();
  }
}, 4000);

startLoop();
server.listen(PORT, HOST, () => {
  const { radmin, lan } = addresses();
  console.log('\n  GAMING COCKROACHES RALLY\n');
  console.log(`  This PC:     http://localhost:${PORT}`);
  if (radmin) console.log(`  Radmin VPN:  http://${radmin}:${PORT}   <-- friends use this`);
  else console.log('  Radmin VPN:  not detected. Turn Radmin VPN on, then restart (or set RADMIN_IP).');
  for (const a of lan) console.log(`  LAN:         http://${a}:${PORT}`);
  console.log('');
});
server.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Close the other server window.` : e.message);
  process.exit(1);
});
