import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createGameServer } from '../server.mjs';

// Klient místnosti: zprávy se řadí do fronty, `next()` vrátí další.
function connect(base, code, role, key = 'klic1234abcd') {
  const ws = new WebSocket(`${base}/api/room/${code}?role=${role}${role === 'host' ? '&key=' + key : ''}`);
  const queue = [];
  const waiting = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    const w = waiting.shift();
    if (w) w(msg);
    else queue.push(msg);
  });
  const closed = new Promise((resolve) => ws.addEventListener('close', resolve));
  return {
    ws,
    closed,
    next: () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((resolve) => waiting.push(resolve))),
    send: (data) => ws.send(JSON.stringify(data)),
  };
}

async function startServer(t, options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'basket67-room-'));
  const server = await createGameServer({ dataDir, log: () => {}, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { server, base: `ws://127.0.0.1:${server.address().port}` };
}

test('místnost na serveru hry propojí hostitele a kamarády', async (t) => {
  const { server, base } = await startServer(t);

  // kamarád bez hostitele hru nenajde
  const lost = connect(base, 'ABCD', 'guest');
  assert.deepEqual(await lost.next(), { t: 'notfound' });
  await lost.closed;

  const host = connect(base, 'ABCD', 'host');
  const hi = await host.next();
  assert.equal(hi.t, 'hi');
  assert.deepEqual(hi.peers, []);
  host.send({ p: { role: 'host', lobby: { n: 1 } } });

  // jiný hostitel (jiný klíč) se stejným kódem dostane „obsazeno“
  const twin = connect(base, 'ABCD', 'host', 'jinyklic9999');
  assert.deepEqual(await twin.next(), { t: 'taken' });
  await twin.closed;

  // nový kamarád hned dostane stav hostitele
  const guest = connect(base, 'ABCD', 'guest');
  const ghi = await guest.next();
  assert.equal(ghi.t, 'hi');
  assert.deepEqual(ghi.peers, [{ id: hi.id, p: { role: 'host', lobby: { n: 1 } } }]);

  // stav kamaráda dojde hostiteli, stav hostitele kamarádovi
  guest.send({ p: { role: 'guest', in: { m: 1 } } });
  assert.deepEqual(await host.next(), { id: ghi.id, p: { role: 'guest', in: { m: 1 } } });
  const big = 'x'.repeat(20000); // stav zápasu bývá delší než 125 bajtů (delší hlavička rámce)
  host.send({ p: { g: big } });
  assert.deepEqual(await guest.next(), { id: hi.id, p: { g: big } });

  // neplatné zprávy se ignorují
  guest.ws.send('není json');
  guest.send({ p: 'ne' });
  guest.send({ p: { role: 'guest', ready: true } });
  assert.deepEqual(await host.next(), { id: ghi.id, p: { role: 'guest', ready: true } });

  // odchod kamaráda hostitel pozná hned
  guest.ws.close();
  assert.deepEqual(await host.next(), { id: ghi.id, bye: 1 });

  // hostitel ukončí hru: kamarádi dostanou „bye“, kód je zase volný
  const guest2 = connect(base, 'ABCD', 'guest');
  assert.equal((await guest2.next()).t, 'hi');
  host.send({ bye: 1 });
  assert.deepEqual(await guest2.next(), { id: hi.id, bye: 1 });
  await guest2.closed;
  await host.closed;
  const again = connect(base, 'ABCD', 'host', 'novyklic5555');
  assert.equal((await again.next()).t, 'hi');

  // neplatný kód místnosti nebo hostitel bez klíče
  const port = server.address().port;
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/room/ab`)).status, 404);
  const keyless = new WebSocket(`${base}/api/room/WXYZ?role=host`);
  await new Promise((resolve) => keyless.addEventListener('error', resolve));
  again.ws.close();
  await again.closed;
});

test('když hostiteli vypadne spojení, místnost na něj počká', async (t) => {
  const { base } = await startServer(t, { roomGrace: 300 });

  const host = connect(base, 'QRST', 'host');
  const hi = await host.next();
  host.send({ p: { role: 'host', phase: 'lobby' } });
  const guest = connect(base, 'QRST', 'guest');
  const ghi = await guest.next();
  assert.deepEqual(ghi.peers, [{ id: hi.id, p: { role: 'host', phase: 'lobby' } }]);

  // hostitel vypadne: kamarád nedostane „bye“, nový kamarád se pořád připojí a vidí poslední stav hostitele
  host.ws.close();
  await host.closed;
  const late = connect(base, 'QRST', 'guest');
  const lhi = await late.next();
  assert.equal(lhi.t, 'hi');
  assert.deepEqual(lhi.peers.find((p) => p.id === hi.id), { id: hi.id, p: { role: 'host', phase: 'lobby' } });

  // hostitel se vrátí se stejným klíčem a stejným id, kamarádi ho zase slyší
  const back = connect(base, 'QRST', 'host');
  const bhi = await back.next();
  assert.equal(bhi.t, 'hi');
  assert.equal(bhi.id, hi.id);
  back.send({ p: { role: 'host', phase: 'lobby', n: 2 } });
  assert.deepEqual(await guest.next(), { id: hi.id, p: { role: 'host', phase: 'lobby', n: 2 } });
  assert.deepEqual(await late.next(), { id: hi.id, p: { role: 'host', phase: 'lobby', n: 2 } });

  // když se hostitel nevrátí včas, místnost skončí
  back.ws.close();
  assert.deepEqual(await guest.next(), { id: hi.id, bye: 1 });
  await guest.closed;
  const gone = connect(base, 'QRST', 'guest');
  assert.deepEqual(await gone.next(), { t: 'notfound' });
});
