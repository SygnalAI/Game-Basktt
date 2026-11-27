import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadGame, makeMatch, simulate } from './helpers/load.mjs';

test('zápas 1v1 CPU vs CPU běží 20 s bez chyby', () => {
  const g = loadGame();
  const m = makeMatch(g);
  m.release();
  simulate(g, m, 20);
  assert.ok(Number.isFinite(m.ball.x) && Number.isFinite(m.ball.y));
  assert.equal(m.score.length, 2);
});
