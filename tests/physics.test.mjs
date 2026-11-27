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

// Míč volně nad košem: side = koš (0 vlevo, brání ho tým 0), toucher = hráč, který se ho naposledy dotkl.
function dropBall(g, m, { side = 1, dx = 0, y, vy = 0, vx = 0, fromX, toucher }) {
  const hx = g.ev(`hoopX(${side})`);
  const b = m.ball;
  b.held = false;
  b.x = hx + dx;
  b.y = y === undefined ? g.ev('HOOP_Y') - 120 : y;
  b.vx = vx;
  b.vy = vy;
  b.lastTouch = toucher;
  b.lastHow = 'throw';
  b.fromX = fromX === undefined ? hx : fromX;
  // hráče odklidit stranou, ať nepřekáží
  m.players.forEach((p, i) => p.place(560 + i * 80));
  return hx;
}

function withEvents() {
  const ev = [];
  return { ev, onEvent: (k, a) => ev.push([k, a]) };
}

test('míč spadlý shora do koše dá 2 body', () => {
  const g = loadGame();
  const m = makeMatch(g);
  dropBall(g, m, { side: 1, fromX: g.ev('hoopX(1)') - 150, toucher: m.players[0] });
  simulate(g, m, 1, 'freeze');
  assert.deepEqual([...m.score], [2, 0]);
});

test('hod z dálky za trojku dá 3', () => {
  const g = loadGame();
  const m = makeMatch(g);
  dropBall(g, m, { side: 1, fromX: g.ev('hoopX(1) - THREE_D - 10'), toucher: m.players[0] });
  simulate(g, m, 1, 'freeze');
  assert.deepEqual([...m.score], [3, 0]);
});

test('míč zespodu skrz koš nic nedá', () => {
  const g = loadGame();
  const m = makeMatch(g);
  dropBall(g, m, { side: 1, y: g.ev('HOOP_Y') + 60, vy: -700, toucher: m.players[0] });
  simulate(g, m, 0.2, 'freeze');
  assert.ok(m.ball.y < g.ev('HOOP_Y'), 'míč je nad obroučkou');
  assert.deepEqual([...m.score], [0, 0]);
});

test('koš se počítá jednou, i po odrazu od obroučky', () => {
  const g = loadGame();
  const { ev, onEvent } = withEvents();
  const m = makeMatch(g, { onEvent });
  dropBall(g, m, { side: 1, dx: g.ev('RIM_HALF') - 14, toucher: m.players[0] });
  simulate(g, m, 3, 'freeze');
  assert.ok(m.score[0] <= 2);
  assert.ok(ev.filter(([k]) => k === 'goal').length <= 1);
});

test('míč na desce nebo obroučce se nezasekne', () => {
  const g = loadGame();
  for (const [dx, y] of [[g.ev('BOARD_X + 4 - hoopX(0)'), g.ev('BOARD_TOP') - 30], [g.ev('RIM_HALF'), g.ev('HOOP_Y - RIM_R') - 25]]) {
    const m = makeMatch(g);
    dropBall(g, m, { side: 0, dx, y, toucher: m.players[1] });
    const b = m.ball;
    let away = false;
    simulate(g, m, 1.5, 'freeze', () => {
      away = b.y > g.ev('HOOP_Y') + 40 || Math.abs(b.x - g.ev('hoopX(0)')) > g.ev('RIM_HALF') + 40;
      return !away;
    });
    assert.ok(away, `míč zůstal u koše (${b.x.toFixed(0)}, ${b.y.toFixed(0)})`);
  }
});

test('vlastní koš dá body soupeři', () => {
  const g = loadGame();
  const m = makeMatch(g);
  dropBall(g, m, { side: 1, toucher: m.players[1] });
  simulate(g, m, 1, 'freeze');
  assert.ok(m.score[0] > 0 && m.score[1] === 0);
});

test('zablokovaný koš nepustí', () => {
  const g = loadGame();
  const m = makeMatch(g);
  m.blocks[1] = 3;
  dropBall(g, m, { side: 1, toucher: m.players[0] });
  simulate(g, m, 1.5, 'freeze');
  assert.deepEqual([...m.score], [0, 0]);
});
