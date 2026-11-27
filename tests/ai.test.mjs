import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadGame, makeMatch, simulate } from './helpers/load.mjs';

// Zápas počítačů na 120 s. Po koši výkop jako ve hře (míč nad středem).
function cpuMatch(g, format, level, chars) {
  const players = chars.map((c, i) => ({ char: c, team: format === '2v2' ? (i < 2 ? 0 : 1) : i, ctrl: 'cpu' }));
  const m = makeMatch(g, { format, level, players });
  m.release();
  let resets = 0, sinceGoal = 0;
  simulate(g, m, 120, 'play', () => {
    if (m.goalTeam >= 0) {
      sinceGoal += g.ev('STEP');
      if (sinceGoal > 1) { m.kickoff(); m.release(); sinceGoal = 0; }
    }
    // zaseknutý míč: hra dá nový rozskok (jako v main.js)
    if (m.goalTeam < 0 && m.ball.stalled) { resets++; m.kickoff(); m.release(); }
  });
  return { total: m.score[0] + m.score[1], score: [...m.score], resets };
}

for (const level of ['easy', 'medium', 'hard']) {
  test(`CPU vs CPU (${level}) má rozumné skóre a skoro se nezasekne`, () => {
    const g = loadGame();
    const res = [];
    for (let i = 0; i < 3; i++) res.push(cpuMatch(g, '1v1', level, ['toma', 'peli']));
    for (let i = 0; i < 3; i++) res.push(cpuMatch(g, '2v2', level, ['toma', 'peli', 'durcado', 'kiki']));
    const mean = res.reduce((a, r) => a + r.total, 0) / res.length;
    const info = JSON.stringify(res);
    assert.ok(mean >= 12 && mean <= 60, `průměr ${mean} ${info}`);
    assert.ok(res.every((r) => r.total > 0), `0:0 ${info}`);
    const resets = res.reduce((a, r) => a + r.resets, 0);
    assert.ok(resets <= 2, `zaseknutí ${info}`);
  });
}
