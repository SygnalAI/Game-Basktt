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

test('příběh a úkoly počítají body místo gólů', () => {
  const { ev } = loadGame();
  assert.equal(ev('STORY[1].goal.by'), 5);
  assert.equal(ev('STORY[4].goal.by'), 7);
  assert.equal(ev('STORY[9].goal.by'), 12);
  assert.equal(ev('STORY[5].goal.points'), 8);
  assert.equal(ev('STORY[3].goal.maxAgainst'), 6);
  assert.equal(ev("storyGoalText({ by: 5 })"), 'Vyhraj o 5 bodů');
  assert.equal(ev("storyGoalText({ maxAgainst: 6 })"), 'Vyhraj a soupeř dá nejvýš 6 bodů');
  assert.equal(ev("storyGoalText({ points: 8 })"), 'Vyhraj a dej aspoň 8 bodů');
  assert.equal(ev("storyGoalMet({ maxAgainst: 6 }, 10, 6, true)"), true);
  assert.equal(ev("storyGoalMet({ maxAgainst: 6 }, 10, 7, true)"), false);
  assert.equal(ev("storyGoalMet({ points: 8 }, 7, 2, true)"), false);
  assert.equal(ev("TASKS.find((t) => t.id === 'bikini').goal"), 35);
  assert.equal(ev("TASKS.find((t) => t.id === 'michael').goal"), 75);
});

test('Příběh je otevřený všem bez kódu', () => {
  const { ev } = loadGame();
  assert.equal(ev("Unlocks.has('story')"), true);
  assert.equal(ev("Unlocks.has('pav')"), false); // odměny se dál odemykají hraním
  ev("localStorage.setItem(UNLOCK_KEY, JSON.stringify({ milan: true }))");
  assert.equal(ev("Unlocks.has('story')"), true);
});

test('kód 1717 odemkne jen Suli, Páv zůstane zamčený', () => {
  const { ev } = loadGame();
  assert.equal(ev("codeHash('1717')"), ev('SULI_CODE'));
  const suli = "charAvailable(ROSTER.find((c) => c.id === 'sully'))";
  const pav = "charAvailable(ROSTER.find((c) => c.id === 'pav'))";
  assert.equal(ev(suli), false);
  ev("Unlocks.set('sully')");
  assert.equal(ev(suli), true);
  assert.equal(ev(pav), false);
  ev("Unlocks.set('pav')");
  assert.equal(ev(pav), true);
});
