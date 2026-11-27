import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadGame } from './helpers/load.mjs';

test('basketbalové hodiny: čtvrtina 12:00 → 0:00', () => {
  const { ev } = loadGame();
  assert.equal(ev('bkClock(30)'), '12:00');
  assert.equal(ev('bkClock(15)'), '6:00');
  assert.equal(ev('bkClock(0.5)'), '0:12');
  assert.equal(ev('bkClock(0)'), '0:00');
  assert.equal(ev('QUARTERS * QUARTER_LEN'), 120);
});

test('trestný hod: střed obroučky = koš, okraj = obroučka, daleko = vedle', () => {
  const { ev } = loadGame({ files: ['js/config.js', 'js/ai.js', 'js/physics.js', 'js/penalty.js'] });
  assert.equal(ev('ftResult(0, 0.5)'), 'in');
  assert.equal(ev('ftResult(0.2, 0.55)'), 'in');
  assert.equal(ev('ftResult(0.5, 0.5)'), 'rim');
  assert.equal(ev('ftResult(1, 0.5)'), 'miss');
  assert.equal(ev('ftResult(0, 1.1)'), 'miss');
});
