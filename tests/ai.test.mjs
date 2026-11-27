import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadGame, makeMatch, simulate } from './helpers/load.mjs';

// Zápas počítačů na 120 s. Po koši výkop jako ve hře (míč nad středem).
function cpuMatch(g, format, level, chars) {
  const players = chars.map((c, i) => ({ char: c, team: format === '2v2' ? (i < 2 ? 0 : 1) : i, ctrl: 'cpu' }));
  const m = makeMatch(g, { format, level, players });
  m.release();
  let stall = 0, maxStall = 0, sinceGoal = 0;
  simulate(g, m, 120, 'play', () => {
    if (m.goalTeam >= 0) {
      sinceGoal += g.ev('STEP');
      if (sinceGoal > 1) { m.kickoff(); m.release(); sinceGoal = 0; }
    }
    stall = m.ball.stalled ? stall + g.ev('STEP') : 0;
    maxStall = Math.max(maxStall, stall);
  });
  return { total: m.score[0] + m.score[1], score: [...m.score], maxStall };
}

for (const level of ['easy', 'medium', 'hard']) {
  test(`CPU vs CPU (${level}) má rozumné skóre a nezasekne se`, () => {
    const g = loadGame();
    const res = [];
    for (let i = 0; i < 3; i++) res.push(cpuMatch(g, '1v1', level, ['toma', 'peli']));
    for (let i = 0; i < 3; i++) res.push(cpuMatch(g, '2v2', level, ['toma', 'peli', 'durcado', 'kiki']));
    const mean = res.reduce((a, r) => a + r.total, 0) / res.length;
    const info = JSON.stringify(res);
    assert.ok(mean >= 12 && mean <= 60, `průměr ${mean} ${info}`);
    assert.ok(res.every((r) => r.total > 0), `0:0 ${info}`);
    assert.ok(res.every((r) => r.maxStall < 3), `zaseknutí ${info}`);
  });
}
