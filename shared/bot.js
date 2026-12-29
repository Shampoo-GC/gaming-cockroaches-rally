(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim'));
  else root.Bot = factory(root.Sim);
})(this, function (Sim) {
  'use strict';
  /* Predict where the ball drops to racket height. */
  function landing(m) {
    const B = m.ball, a = 0.5 * m.c.G, b = B.vy, k = B.y - (Sim.FLOOR - 60), D = b * b - 4 * a * k;
    return D < 0 ? B.x : B.x + B.vx * (-b + Math.sqrt(D)) / (2 * a);
  }
  function think(m, p, dt) {
    const c = m.c, B = m.ball, lvl = m.level, slot = p.slot;
    const team = Sim.teamOf(slot), d = Sim.dirOf(team);
    const out = { move: 0, jump: false, swing: null, power: 0, aim: 0 };
    const mem = p.ai || (p.ai = { seen: -1, delay: 0, off: 0, wait: 0, whiff: false });
    if (m.state === 'serve') {
      if (m.server === slot && m.wait <= 0 && (mem.wait += dt) > 0.4) { out.swing = 'hit'; out.power = m.rand(); }
      return out;
    }
    if (m.shots !== mem.seen) {
      mem.seen = m.shots; mem.delay = [0.32, 0.18, 0.07][lvl]; mem.off = (m.rand() - 0.5) * [110, 60, 24][lvl];
      // Occasional misjudged shot, more likely against smashes and drops, so rallies end.
      const pressure = B.type === 'smash' ? 3 : B.type === 'drop' ? 1.8 : 1;
      mem.whiff = B.hitter >= 0 && Sim.teamOf(B.hitter) !== team && m.rand() < [0.2, 0.12, 0.07][lvl] * pressure;
    }
    mem.delay -= dt;

    const lx = landing(m);
    const mine = d > 0 ? lx < c.NET : lx > c.NET;
    const mate = m.mode === '2v2' ? m.players[slot ^ 1] : null;
    let chase = mine && Sim.canTouch(m, slot);
    if (chase && mate && Sim.canTouch(m, mate.slot)) {
      const me = Math.abs(p.x - lx), other = Math.abs(mate.x - lx);
      // Bots yield only when a human teammate is actually near the landing spot.
      chase = m.bots[mate.slot] ? me < other || (me === other && slot < mate.slot) : !(other < 100 && other <= me + 40);
    }
    const outOfCourt = lvl === 2 && (lx < c.LEFT - 12 || lx > c.RIGHT + 12);
    const target = chase && !outOfCourt
      ? Math.max(c.LEFT + 10, Math.min(c.RIGHT - 10, lx - d * (mem.whiff ? 110 : 18) + mem.off))
      : Sim.homeX(c, m.mode, slot);

    const sameSide = d > 0 ? B.x < c.NET : B.x > c.NET;
    if (!mem.whiff && sameSide && Sim.canTouch(m, slot) && p.swing <= 0 && p.cd <= 0 && !outOfCourt &&
        Math.hypot(B.x - p.x, B.y - (p.y - 60)) < c.radius * 0.9) {
      const high = p.y < Sim.FLOOR - 25 || B.y < Sim.FLOOR - 160;
      const canSet = mate && m.touches[team] === 0 && B.y < Sim.FLOOR - 70;
      let type = 'hit';
      if ((high && lvl && m.rand() < 0.2 + lvl * 0.25) || (B.set && high)) type = 'smash';
      else if (canSet && m.rand() < lvl * 0.14) type = 'set';
      else if (m.rand() < 0.2) type = 'drop';
      out.swing = type; out.power = m.rand(); out.aim = m.rand() < 0.3 ? 0 : (m.rand() < 0.5 ? -1 : 1);
      if (type === 'drop') out.aim = 0;
    }
    if (lvl && chase && sameSide && Math.abs(B.x - p.x) < 50 && B.y < Sim.FLOOR - 140 && B.y > Sim.FLOOR - 230 &&
        p.y === Sim.FLOOR && m.rand() < lvl * (B.set ? 0.25 : 0.08)) out.jump = true;
    if (mem.delay <= 0 && Math.abs(target - p.x) >= 8) out.move = Math.sign(target - p.x) * [0.65, 0.85, 1][lvl];
    return out;
  }
  return { think, landing };
});
