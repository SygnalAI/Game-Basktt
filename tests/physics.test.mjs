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

// Člověk (tým 0, útočí na pravý koš) a nehybný soupeř (tým 1).
function humanMatch(g, { x = 700, oppX = 200, onEvent } = {}) {
  const m = makeMatch(g, { players: [{ char: 'peli', team: 0, ctrl: 'p1' }, { char: 'toma', team: 1, ctrl: 'idle' }], onEvent });
  m.players[0].place(x);
  m.players[1].place(oppX);
  m.ball.held = false;
  return m;
}
function ballInHands(m, p) {
  const b = m.ball;
  b.x = p.x + p.dir * 40;
  b.y = p.y - 6;
  b.vx = 0;
  b.vy = 0;
}
function press(g, what) {
  g.ctx.__intent[0] = { [what]: true, once: true };
}
function shotRate(x, trials, what = 'kick') {
  const g = loadGame();
  let made = 0;
  for (let i = 0; i < trials; i++) {
    const m = humanMatch(g, { x });
    ballInHands(m, m.players[0]);
    press(g, what);
    if (what === 'super') m.players[0].superCharge = 1;
    simulate(g, m, 3, 'play', () => m.score[0] === 0);
    if (m.score[0] > 0) made++;
  }
  return made / trials;
}

test('hod ze středu trefí koš často', () => {
  const r = shotRate(700, 40);
  assert.ok(r >= 0.45, `úspěšnost ${r}`);
});

test('trojka je těžší, ale jde dát', () => {
  const g = loadGame();
  const x = g.ev('hoopX(1) - THREE_D - 40');
  const r3 = shotRate(x, 40), r2 = shotRate(g.ev('hoopX(1) - 220'), 40);
  assert.ok(r3 >= 0.25, `trojky ${r3}`);
  assert.ok(r3 < r2, `trojky ${r3} vs dvojky ${r2}`);
});

test('kutálející se míč jde hodit', () => {
  const g = loadGame();
  const m = humanMatch(g, { x: 600 });
  const p = m.players[0], b = m.ball;
  b.x = p.x + 60;
  b.y = g.ev('GROUND_Y') - b.r;
  b.vx = -80;
  press(g, 'kick');
  let up = false;
  simulate(g, m, 0.6, 'play', () => { if (b.vy < -300) up = true; return !up; });
  assert.ok(up, 'míč se nezvedl');
});

test('smeč dá 2 body', () => {
  const g = loadGame();
  const ev = [];
  const m = humanMatch(g, { x: g.ev('hoopX(1) - 70'), onEvent: (k, a) => ev.push([k, a]) });
  const p = m.players[0];
  p.onGround = false;
  p.y = g.ev('HOOP_Y') + 20;
  p.vy = -100;
  ballInHands(m, p);
  press(g, 'kick');
  simulate(g, m, 1.2, 'play', () => m.score[0] === 0);
  assert.deepEqual([...m.score], [2, 0]);
  assert.equal(ev.find(([k]) => k === 'goal')[1].how, 'dunk');
});

test('Superhod srazí soupeře, který vyskočí do cesty', () => {
  const g = loadGame();
  const m = humanMatch(g, { x: 600, oppX: 720 });
  const p = m.players[0], o = m.players[1];
  o.onGround = false;
  o.y = 330;
  o.vy = -200;
  p.superCharge = 1;
  ballInHands(m, p);
  press(g, 'super');
  simulate(g, m, 1);
  assert.ok(m.players[1].stunT > 0 || m.players[1].spin !== 0 || m.players[1].knockDir !== 0, 'soupeř nebyl sražen');
});

test('Superhod bez soupeře může dát koš', () => {
  const r = shotRate(700, 20, 'super');
  assert.ok(r >= 0.4, `úspěšnost ${r}`);
});

test('hermelín zavře vlastní koš', () => {
  const g = loadGame();
  const m = makeMatch(g, { players: [{ char: 'nelcis', team: 0, ctrl: 'p1' }, { char: 'toma', team: 1, ctrl: 'idle' }] });
  m.players[0].place(300);
  m.players[1].place(900);
  m.ball.held = false;
  m.players[0].superCharge = 1;
  press(g, 'super');
  simulate(g, m, 0.05);
  assert.ok(m.blocks[0] > 0, 'koš není zablokovaný');
  dropBall(g, m, { side: 0, toucher: m.players[1] });
  simulate(g, m, 1.5, 'freeze');
  assert.deepEqual([...m.score], [0, 0]);
});

test('Trojka (Marsal) dá 3 body', () => {
  const g = loadGame();
  const ev = [];
  const m = makeMatch(g, { players: [{ char: 'marsal', team: 0, ctrl: 'p1' }, { char: 'toma', team: 1, ctrl: 'idle' }], onEvent: (k, a) => ev.push([k, a]) });
  const p = m.players[0];
  p.place(640);
  m.players[1].place(150);
  m.ball.held = false;
  ballInHands(m, p);
  p.superCharge = 1;
  press(g, 'super');
  simulate(g, m, 4, 'play', () => m.score[0] === 0);
  assert.deepEqual([...m.score], [3, 0]);
  assert.equal(ev.find(([k]) => k === 'goal')[1].how, 'basket');
});

test('míč pod hráčem ve výskoku nejde chytit a hodit', () => {
  const g = loadGame();
  const m = humanMatch(g, { x: 600 });
  const p = m.players[0], b = m.ball;
  p.onGround = false;
  p.y = 300;
  p.vy = 0;
  b.x = p.x + 10;
  b.y = p.y + p.R + p.F + 20; // pod nohama
  b.vx = 0;
  b.vy = 0;
  press(g, 'kick');
  let thrown = false;
  simulate(g, m, 0.3, 'play', () => { if (b.lastHow === 'throw') thrown = true; return !thrown; });
  assert.equal(thrown, false);
});

test('míč přímo pod stojícím hráčem (mezi nohama) nejde hodit', () => {
  const g = loadGame();
  const m = humanMatch(g, { x: 600 });
  const p = m.players[0], b = m.ball;
  b.x = p.x;
  b.y = g.ev('GROUND_Y') - b.r;
  b.vx = 0;
  b.vy = 0;
  assert.equal(m.inHandZone(p, b), false);
});
