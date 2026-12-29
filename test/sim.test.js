'use strict';
const assert = require('assert');
const Sim = require('../shared/sim');
const Bot = require('../shared/bot');

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

for (const mode of ['1v1', '2v2']) for (const level of [0, 1, 2]) {
  let shots = 0, rallies = 0, sets = 0, seconds = 0, maxRally = 0;
  for (let n = 0; n < 8; n++) {
    const m = Sim.createMatch({ mode, level, goal: 11, bots: [true, true, true, true], rand });
    let prev = 'serve';
    for (let i = 0; i < 60 * 1200 && m.state !== 'over'; i++) {
      Sim.step(m, [0, 0, 0, 0], Bot.think);
      assert(m.touches[0] <= 2 || mode === '1v1', 'more than two touches');
      for (const p of m.players) if (p) {
        assert(Number.isFinite(p.x) && (p.slot < 2 ? p.x < m.c.NET : p.x > m.c.NET), 'player left own half');
      }
      for (const e of m.events.splice(0)) if (e[0] === 'set') sets++;
      if (prev === 'rally' && m.state !== 'rally') { rallies++; shots += m.shots; }
      prev = m.state; seconds += Sim.TICK;
    }
    assert.strictEqual(m.state, 'over', `${mode} level ${level}: match never ended`);
    const total = k => m.stats.players.reduce((n, p) => n + p[k], 0);
    assert.strictEqual(total('points') + total('errors'), m.score[0] + m.score[1], 'every point is credited');
    maxRally = Math.max(maxRally, m.stats.longestRally);
  }
  console.log(`${mode} L${level}: avg rally ${(shots / rallies).toFixed(1)} shots, longest ${maxRally}, sets ${sets}, avg match ${(seconds / 8).toFixed(0)}s`);
}
// A tap (one tick down, one tick up) serves.
const m = Sim.createMatch({ mode: '2v2' });
for (let i = 0; i < 60; i++) Sim.step(m, [0, 0, 0, 0], Bot.think);
Sim.step(m, [Sim.K.HIT, 0, 0, 0], Bot.think);
Sim.step(m, [0, 0, 0, 0], Bot.think);
assert.strictEqual(m.state, 'rally');
assert.strictEqual(Sim.court('1v1').RIGHT - Sim.court('1v1').LEFT, 750, '1v1 keeps the original court');
assert.strictEqual(Sim.court('2v2').half, 600);
console.log('simulation OK');
