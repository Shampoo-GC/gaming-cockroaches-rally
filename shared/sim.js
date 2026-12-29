/* Shared authoritative simulation. The server runs it online; the browser runs it offline. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sim = factory();
})(this, function () {
  'use strict';
  const TICK = 1 / 60;
  const H = 500, FLOOR = 430;
  const K = { L: 1, R: 2, JUMP: 4, HIT: 8, SMASH: 16, DROP: 32 };
  const ACTIVE = { '1v1': [0, 2], '2v2': [0, 1, 2, 3] };

  const MAPS = [['classic', 'Default Grid'], ['neon', 'Cyber Neon Grid'], ['alley', 'Cyberpunk Alley'],
    ['volcano', 'Volcanic Arena'], ['glitch', 'Glitch Void']];
  const CHARS = [['sparky', 'Sparky'], ['pip', 'Pip'], ['cosmo', 'Cosmo'], ['midge', 'Midge']];
  const cleanName = (s, fallback, max = 12) =>
    Array.from(String(s || '').replace(/[^\p{L}\p{M}\p{N} _.'-]/gu, '').trim()).slice(0, max).join('') || fallback;
  /* wanted[slot] is a character index or null. Empty slots get the first character nobody picked. */
  function resolveChars(wanted) {
    const used = new Set(wanted.filter(c => c !== null && c !== undefined));
    return wanted.map((c, slot) => {
      if (c !== null && c !== undefined) return c;
      const pick = [slot, 0, 1, 2, 3].find(i => !used.has(i));
      const chosen = pick === undefined ? slot : pick;
      used.add(chosen);
      return chosen;
    });
  }

  /* All balance numbers live here. */
  const MODES = {
    '1v1': { half: 375, netH: 120, G: 900, radius: 68, tempo: 1.00 },
    // 1.6x the 1v1 width. Flight times stay the same, so shots travel faster in proportion to the court.
    '2v2': { half: 600, netH: 140, G: 1000, radius: 60, tempo: 0.92 }
  };
  const PLAYER_G = 1080, JUMP_V = -430, SPEED = 290;
  const PLAYER_CD = 0.15, TEAM_CD = 0.12, SWING = 0.22, MAX_TOUCHES = 2;
  const POWER = { BIG: 0, SPEED: 1, ZAP: 2 };

  const teamOf = slot => (slot < 2 ? 0 : 1);
  const dirOf = team => (team ? -1 : 1);             // direction toward the opponent
  function court(mode) {
    const c = MODES[mode], W = (c.half + (mode === '1v1' ? 25 : 32)) * 2, NET = W / 2;
    return { ...c, W, H, FLOOR, NET, TOP: FLOOR - c.netH, LEFT: NET - c.half, RIGHT: NET + c.half };
  }
  /* slot 0/2 = back player, slot 1/3 = front player */
  function homeX(c, mode, slot) {
    const frac = mode === '1v1' ? 0.53 : (slot % 2 ? 0.28 : 0.74);
    return c.NET - dirOf(teamOf(slot)) * c.half * frac;
  }
  const newPlayer = (slot, x) => ({ slot, x, y: FLOOR, vy: 0, charge: 0, held: null, swing: 0, type: 'hit',
    power: 0, aim: 0, cd: 0, big: 0, fast: 0, zap: false, jumpHeld: false });

  function createMatch(cfg = {}) {
    const mode = cfg.mode === '1v1' ? '1v1' : '2v2';
    const m = {
      mode, c: court(mode), level: cfg.level ?? 1, goal: cfg.goal ?? 11, powerupsOn: cfg.powerups !== false,
      bots: cfg.bots ? cfg.bots.slice() : [false, false, false, false],
      rand: cfg.rand || Math.random,
      score: [0, 0], serveTeam: 0, rotation: [0, 0], server: 0, pointTeam: -1,
      players: [null, null, null, null], powerups: [], events: [],
      ball: { x: 0, y: 0, vx: 0, vy: 0, live: false, set: false, type: 'hit', hitter: -1 },
      lastHitter: -1, lastTeam: 0, touches: [0, 0], teamCd: [0, 0], shots: 0,
      state: 'serve', wait: 0, serveClock: 0, powerClock: 6, tick: 0,
      stats: { longestRally: 0, smashesLanded: 0,
        players: [0, 1, 2, 3].map(() => ({ points: 0, smashes: 0, saves: 0, touches: 0, errors: 0 })) }
    };
    serve(m);
    return m;
  }

  function serve(m) {
    for (const s of ACTIVE[m.mode]) {
      const old = m.players[s];
      const p = newPlayer(s, homeX(m.c, m.mode, s));
      if (old) { p.big = old.big; p.fast = old.fast; p.zap = old.zap; }
      m.players[s] = p;
    }
    const team = m.serveTeam;
    m.server = m.mode === '1v1' ? team * 2 : team * 2 + (m.rotation[team] % 2);
    m.players[m.server].x = homeX(m.c, m.mode, team * 2);   // always serve from the back
    Object.assign(m.ball, { vx: 0, vy: 0, live: false, set: false, hitter: -1 });
    m.lastHitter = -1; m.lastTeam = team; m.touches = [0, 0]; m.teamCd = [0, 0]; m.shots = 0;
    m.state = 'serve'; m.wait = 0.8; m.serveClock = 0; m.powerups = [];
  }

  function intentFromMask(p, mask, dt) {
    const move = (mask & K.R ? 1 : 0) - (mask & K.L ? 1 : 0);
    const jumpDown = !!(mask & K.JUMP);
    const out = { move, jump: jumpDown, swing: null, power: 0, aim: move };
    const down = mask & K.HIT ? 'hit' : mask & K.SMASH ? 'smash' : mask & K.DROP ? 'drop' : null;
    if (down) { p.held = down; p.charge = Math.min(1, p.charge + dt * 1.6); }
    else if (p.held) { out.swing = p.held; out.power = p.charge; p.held = null; p.charge = 0; }
    return out;
  }

  function canTouch(m, slot) {
    const team = teamOf(slot);
    return m.lastHitter !== slot && (m.mode === '1v1' || m.touches[team] < MAX_TOUCHES);
  }

  function shoot(m, p) {
    const c = m.c, B = m.ball, team = teamOf(p.slot), d = dirOf(team), aim = p.aim;
    const air = p.y < FLOOR - 25, serving = m.state === 'serve', scale = c.half / 375;
    let type = p.type;
    // Set/pass: 2v2, first team touch, Drop while holding away from the net (bots ask for 'set').
    if (m.mode === '2v2' && !serving && m.touches[team] === 0 && (type === 'set' || (type === 'drop' && aim === -d))) type = 'set';
    else if (type === 'set') type = 'hit';

    const incoming = B.type, low = B.y > FLOOR - 55;
    let vx, vy;
    if (type === 'set') {
      const tx = c.NET - d * 105, T = 1.15;
      vx = (tx - B.x) / T; vy = (FLOOR - 100 - B.y - 0.5 * c.G * T * T) / T;
    } else {
      let depth = (150 + 170 * p.power + aim * d * 70) * scale, T = 1.45 - 0.35 * p.power;
      if (type === 'smash') { depth = (220 + aim * d * 90) * scale; T = air ? 0.42 : 0.85; if (B.set && air) T = 0.36; }
      if (type === 'drop') { depth = 65; T = 0.95; }
      T *= c.tempo;
      if (p.zap && type !== 'drop') { T *= 0.78; p.zap = false; }
      if (m.bots[p.slot]) depth += (m.rand() - 0.5) * [120, 70, 40][m.level];
      const tx = c.NET + d * depth;
      for (; T < 3; T += 0.05) {                        // lengthen the arc until it clears the net
        vx = (tx - B.x) / T; vy = (FLOOR - B.y - 0.5 * c.G * T * T) / T;
        const t = (c.NET - B.x) / vx;
        if (B.y + vy * t + 0.5 * c.G * t * t < c.TOP - 10) break;
      }
    }

    const st = m.stats.players[p.slot];
    if (!serving) {
      st.touches++;
      if (m.lastTeam !== team && (incoming === 'smash' || low)) st.saves++;
    }
    if (type === 'smash') st.smashes++;
    m.touches[team] = m.lastTeam === team && !serving ? m.touches[team] + 1 : 1;
    m.lastHitter = p.slot; m.lastTeam = team;
    p.cd = PLAYER_CD; m.teamCd[team] = TEAM_CD; p.swing = Math.min(p.swing, 0.1); p.type = type;
    Object.assign(B, { vx, vy, live: true, set: type === 'set', type, hitter: p.slot });
    m.shots++; m.state = 'rally';
    m.events.push([type, p.slot, Math.round(B.x), Math.round(B.y)]);
  }

  function point(m, team) {
    m.score[team]++;
    m.stats.longestRally = Math.max(m.stats.longestRally, m.shots);
    if (m.ball.type === 'smash' && m.lastTeam === team) m.stats.smashesLanded++;
    // The last hitter gets the point, or the error if their shot lost it.
    const hitter = m.stats.players[m.ball.hitter];
    if (hitter) { if (m.lastTeam === team) hitter.points++; else hitter.errors++; }
    if (team !== m.serveTeam) { m.serveTeam = team; m.rotation[team]++; }
    m.pointTeam = team; m.ball.live = false;
    m.events.push(['point', team, Math.round(m.ball.x), FLOOR]);
    if (m.score[team] >= m.goal) { m.state = 'over'; m.events.push(['over', team, 0, 0]); }
    else { m.state = 'point'; m.wait = 1.2; }
  }

  function updatePowerups(m, dt) {
    for (const p of m.players) if (p) { p.big = Math.max(0, p.big - dt); p.fast = Math.max(0, p.fast - dt); }
    if (!m.powerupsOn) return;
    if (m.state === 'rally') {
      m.powerClock -= dt;
      if (m.powerClock <= 0 && !m.powerups.length) {
        const side = m.rand() < 0.5 ? -1 : 1;
        m.powerups.push({ x: m.c.NET + side * (60 + m.rand() * (m.c.half - 100)), y: FLOOR - 55 - m.rand() * 90,
          type: Math.floor(m.rand() * 3), life: 8 });
        m.powerClock = 9;
      }
    }
    m.powerups = m.powerups.filter(o => {
      o.life -= dt;
      const p = m.players.find(q => q && Math.hypot(q.x - o.x, q.y - 55 - o.y) < 42);
      if (!p) return o.life > 0;
      if (o.type === POWER.BIG) p.big = 8; else if (o.type === POWER.SPEED) p.fast = 6; else p.zap = true;
      m.events.push(['power', p.slot, Math.round(o.x), Math.round(o.y)]);
      return false;
    });
  }

  /* Advance one tick. inputs[slot] is a key bitmask; botThink drives slots flagged in m.bots. */
  function step(m, inputs, botThink, dt = TICK) {
    m.tick++;
    if (m.state === 'over') return;
    m.wait -= dt;
    if (m.state === 'point') { if (m.wait <= 0) serve(m); return; }
    const c = m.c, B = m.ball;
    m.teamCd[0] -= dt; m.teamCd[1] -= dt;
    if (m.state === 'serve') m.serveClock += dt;

    for (const p of m.players) {
      if (!p) continue;
      const bot = m.bots[p.slot];
      const it = bot ? botThink(m, p, dt) : intentFromMask(p, inputs[p.slot] | 0, dt);
      if (!bot) p.aim = it.aim;
      if (it.jump && p.y === FLOOR && !p.jumpHeld) { p.vy = JUMP_V; m.events.push(['jump', p.slot, Math.round(p.x), FLOOR]); }
      p.jumpHeld = !bot && it.jump;
      if (it.swing) { p.type = it.swing; p.power = it.power; p.swing = SWING; if (bot) p.aim = it.aim || 0; }
      if (m.state === 'serve' && p.slot === m.server && !bot && m.serveClock > 8) { p.type = 'hit'; p.power = 0.4; p.swing = SWING; }

      const d = dirOf(teamOf(p.slot));
      const lo = d > 0 ? c.LEFT + 6 : c.NET + 25, hi = d > 0 ? c.NET - 25 : c.RIGHT - 6;
      p.x = Math.max(lo, Math.min(hi, p.x + it.move * SPEED * (p.fast > 0 ? 1.3 : 1) * dt));
      p.vy += PLAYER_G * dt; p.y += p.vy * dt;
      if (p.y >= FLOOR) { if (p.vy > 200) m.events.push(['land', p.slot, Math.round(p.x), FLOOR]); p.y = FLOOR; p.vy = 0; }

      p.cd -= dt;
      if (p.swing > 0) {
        p.swing -= dt;
        const team = teamOf(p.slot), serving = m.state === 'serve' && m.server === p.slot && m.wait <= 0;
        const reach = c.radius * (p.big > 0 ? 1.35 : 1);
        if (serving || (B.live && canTouch(m, p.slot) && p.cd <= 0 && m.teamCd[team] <= 0 &&
            (team ? B.x > c.NET : B.x < c.NET) && Math.hypot(B.x - p.x, B.y - (p.y - 60)) < reach)) shoot(m, p);
      }
    }

    // Teammates pass through each other; a gentle push keeps them readable.
    if (m.mode === '2v2') for (const [i, j] of [[0, 1], [2, 3]]) {
      const a = m.players[i], b = m.players[j], dx = b.x - a.x;
      if (Math.abs(dx) < 30 && Math.abs(a.y - b.y) < 50) {
        const push = (30 - Math.abs(dx)) * 2 * dt * (dx >= 0 ? 1 : -1);
        a.x -= push; b.x += push;
      }
    }
    updatePowerups(m, dt);

    if (m.state === 'serve') {
      const p = m.players[m.server];
      B.x = p.x + dirOf(teamOf(m.server)) * 26; B.y = p.y - 55; return;
    }
    const px = B.x;
    B.x += B.vx * dt; B.y += B.vy * dt + 0.5 * c.G * dt * dt; B.vy += c.G * dt;
    if ((px - c.NET) * (B.x - c.NET) <= 0 && px !== c.NET) {
      if (B.y > c.TOP) { B.x = px; B.vx *= -0.15; m.events.push(['net', 0, Math.round(c.NET), Math.round(B.y)]); }
      else { m.touches = [0, 0]; m.lastHitter = -1; B.set = false; }
    }
    if (B.y >= FLOOR) {
      B.y = FLOOR;
      const out = B.x < c.LEFT || B.x > c.RIGHT;
      point(m, out ? 1 - m.lastTeam : B.x < c.NET ? 1 : 0);
    }
  }

  const mvpScore = s => s.points * 100 + s.saves * 40 + s.smashes * 20 + s.touches * 10 - s.errors * 30;
  /* Highest score wins; a tie goes to the winning team. */
  function mvp(stats, mode, score) {
    const winner = score[0] > score[1] ? 0 : 1;
    return ACTIVE[mode].slice().sort((a, b) => mvpScore(stats.players[b]) - mvpScore(stats.players[a]) ||
      (teamOf(b) === winner) - (teamOf(a) === winner))[0];
  }

  /* Compact wire format. */
  const TYPES = ['hit', 'smash', 'drop', 'set'], STATES = ['serve', 'rally', 'point', 'over'];
  const r = Math.round;
  function pack(m) {
    return {
      k: m.tick, s: STATES.indexOf(m.state), v: m.server, pt: m.pointTeam, sc: m.score, th: m.touches,
      b: [r(m.ball.x), r(m.ball.y), r(m.ball.vx), r(m.ball.vy), m.ball.live ? 1 : 0, m.ball.set ? 1 : 0],
      p: m.players.map(p => p && [r(p.x), r(p.y), p.swing > 0 ? 1 : 0, p.held ? 1 : 0, r(p.charge * 100),
        TYPES.indexOf(p.type), p.big > 0 ? 1 : 0, p.fast > 0 ? 1 : 0, p.zap ? 1 : 0]),
      pw: m.powerups.map(o => [r(o.x), r(o.y), o.type])
    };
  }
  function unpack(s) {
    return {
      tick: s.k, state: STATES[s.s], server: s.v, pointTeam: s.pt, score: s.sc, touches: s.th,
      ball: { x: s.b[0], y: s.b[1], vx: s.b[2], vy: s.b[3], live: !!s.b[4], set: !!s.b[5] },
      players: s.p.map(a => a && { x: a[0], y: a[1], swing: !!a[2], held: !!a[3], charge: a[4] / 100,
        type: TYPES[a[5]], big: !!a[6], fast: !!a[7], zap: !!a[8] }),
      powerups: s.pw.map(a => ({ x: a[0], y: a[1], type: a[2] })),
      events: s.e || []
    };
  }

  return { TICK, FLOOR, H, K, ACTIVE, MAPS, CHARS, cleanName, resolveChars, mvp, mvpScore, MAX_TOUCHES, teamOf, dirOf, court, homeX, createMatch, step, canTouch, pack, unpack };
});
