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
