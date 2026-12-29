'use strict';
const assert = require('assert');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const PORT = 3999, URL = `ws://127.0.0.1:${PORT}/ws`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function client(first) {
  return new Promise(resolve => {
    const ws = new WebSocket(URL), c = { ws, snaps: 0, send: o => ws.send(JSON.stringify(o)) };
    ws.on('open', () => c.send(first));
    ws.on('message', raw => {
      const m = JSON.parse(raw);
      if (m.t === 's') { c.snaps++; c.snap = m; return; }
      c[m.t] = m;
      if (m.t === 'room' || m.t === 'error') resolve(c);
    });
  });
}

(async () => {
  const server = spawn(process.execPath, ['server.js'], { cwd: __dirname + '/..', env: { ...process.env, PORT, RADMIN_IP: '26.1.2.3' } });
  try {
    await sleep(700);
    const host = await client({ t: 'create', name: 'Host' });
    const code = host.welcome.code;
    assert.strictEqual(host.room.links.radmin, `http://26.1.2.3:${PORT}/?room=${code}`);
    const others = [];
    for (const name of ['Two', 'Three', 'Four']) others.push(await client({ t: 'join', code, name }));
    const fifth = await client({ t: 'join', code, name: 'Five' });
    assert(/full/.test(fifth.error.text), 'fifth player must be refused');
    host.send({ t: 'swap', slot: 0, other: 2 }); await sleep(100);
    assert.deepStrictEqual(host.room.you, [2], 'host swapped to slot 2');
    host.send({ t: 'config', mode: '1v1' }); await sleep(100);
    assert.strictEqual(host.room.mode, '2v2', '1v1 refused with 4 players');
    others[0].send({ t: 'start' }); await sleep(100);
    assert.strictEqual(host.room.phase, 'lobby', 'guest cannot start');
    host.send({ t: 'start' }); await sleep(1100);
    console.log(`snapshots in ~1s: ${host.snaps}, size ${JSON.stringify(host.snap).length} bytes`);
    assert(host.snaps > 35);
    // Drop one player: the others keep playing, then the player rejoins the same seat.
    const lost = others[2], seat = lost.room.you[0], token = lost.welcome.token;
    lost.ws.terminate(); await sleep(300);
    assert.strictEqual(host.room.slots[seat].kind, 'away');
    const before = host.snaps; await sleep(300);
    assert(host.snaps > before, 'match keeps running');
    const stranger = await client({ t: 'join', code, name: 'Stranger' });
    assert(stranger.error, 'reserved seat cannot be taken mid-match');
    const back = await client({ t: 'join', code, token, name: 'x' });
    assert.deepStrictEqual(back.room.you, [seat]);
    assert.strictEqual(back.room.slots[seat].kind, 'human');
    // Host leaving hands control to another player.
    host.send({ t: 'leave' }); await sleep(200);
    assert([others[0], others[1], back].some(c => c.room.host), 'host migrates');
    const res = await fetch(`http://127.0.0.1:${PORT}/room=${code}`);
    assert.strictEqual(res.status, 200);
    console.log('network OK');
  } finally { server.kill(); }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
