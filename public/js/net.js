/* WebSocket session, rejoin, ping and snapshot interpolation. */
const Net = (() => {
  const DELAY = 70;                      // ms of interpolation buffer
  let ws = null, session = null, retry = null, pinger = null, attempts = 0;
  let buf = [], offset = null, pingMs = 0, lastSent = '', lastAt = 0;
  let handlers = {};

  const store = {
    get(code) { try { return sessionStorage.getItem('gcr-' + code) || localStorage.getItem('gcr-' + code); } catch { return null; } },
    set(code, v) { try { sessionStorage.setItem('gcr-' + code, v); localStorage.setItem('gcr-' + code, v); } catch {} }
  };
  const send = obj => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

  function open(first) {
    const sock = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    ws = sock;
    sock.onopen = () => {
      send(first);
      pinger = setInterval(() => send({ t: 'ping', c: performance.now() }), 2000);
    };
    sock.onmessage = e => {
      if (sock !== ws) return;
      const msg = JSON.parse(e.data);
      if (msg.t === 's') return push(msg);
      if (msg.t === 'pong') { pingMs = Math.round(performance.now() - msg.c); return; }
      if (msg.t === 'welcome') { session.code = msg.code; session.token = msg.token; store.set(msg.code, msg.token); attempts = 0; lastSent = ''; }
      if (msg.t === 'error') session = null;
      if (handlers[msg.t]) handlers[msg.t](msg);
    };
    sock.onclose = () => {
      if (sock !== ws) return;
      clearInterval(pinger); reset();
      if (!session) return;
      if (!session.token || ++attempts > 30) { session = null; handlers.lost(); return; }
      handlers.reconnecting();
      retry = setTimeout(() => open({ t: 'join', code: session.code, token: session.token, name: session.name }), 1500);
    };
  }
  function reset() { buf = []; offset = null; }
  function push(msg) {
    const time = msg.k * Sim.TICK * 1000, sample = performance.now() - time;
    if (buf.length && time < buf[buf.length - 1].time) reset();          // rematch restarts the clock
    // Follow the fastest packets; drift slowly if the path gets slower.
    offset = offset === null ? sample : Math.min(sample, offset + 0.5);
    buf.push({ time, s: Sim.unpack(msg), played: false });
    if (buf.length > 60) buf.shift();
  }
  const lerp = (a, b, f) => a + (b - a) * f;

  return {
    set handlers(h) { handlers = h; },
    get ping() { return pingMs; },
    get connected() { return !!session; },
    create(name) { this.leave(); session = { name }; open({ t: 'create', name }); },
    join(code, name) { this.leave(); session = { name, code }; open({ t: 'join', code, name, token: store.get(code) }); },
    leave() {
      clearTimeout(retry); clearInterval(pinger); session = null; reset();
      if (ws) { send({ t: 'leave' }); ws.close(); ws = null; }
    },
    send,
    clear: reset,
    input(masks) {
      const key = masks.join(), now = performance.now();
      if (key !== lastSent || now - lastAt > 100) { send({ t: 'in', k: masks }); lastSent = key; lastAt = now; }
    },
    /* Interpolated view DELAY ms in the past, plus events that became due. */
    view() {
      if (!buf.length) return null;
      const t = performance.now() - offset - DELAY;
      let i = buf.length - 1;
      while (i > 0 && buf[i].time > t) i--;
      const events = [];
      for (let j = 0; j <= i; j++) if (!buf[j].played) { events.push(...buf[j].s.events); buf[j].played = true; }
      const A = buf[i], B = buf[i + 1];
      if (!B) return { ...A.s, events };
      const f = Math.max(0, Math.min(1, (t - A.time) / (B.time - A.time))), a = A.s, b = B.s;
      const jumped = a.state !== b.state || Math.abs(a.ball.x - b.ball.x) > 120;
      return {
        ...a, events,
        ball: jumped ? a.ball : { ...a.ball, x: lerp(a.ball.x, b.ball.x, f), y: lerp(a.ball.y, b.ball.y, f) },
        players: a.players.map((p, n) => p && b.players[n] && !jumped
          ? { ...p, x: lerp(p.x, b.players[n].x, f), y: lerp(p.y, b.players[n].y, f) } : p)
      };
    }
  };
})();
