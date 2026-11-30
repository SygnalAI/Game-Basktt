import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createGameServer } from '../server.mjs';

// Klient místnosti: zprávy se řadí do fronty, `next()` vrátí další.
function connect(base, code, role) {
  const ws = new WebSocket(`${base}/api/room/${code}?role=${role}`);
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

test('místnost na serveru hry propojí hostitele a kamarády', async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), 'basket67-room-'));
  const server = await createGameServer({ dataDir });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });
  const base = `ws://127.0.0.1:${server.address().port}`;

  // kamarád bez hostitele hru nenajde
  const lost = connect(base, 'ABCD', 'guest');
  assert.deepEqual(await lost.next(), { t: 'notfound' });
  await lost.closed;

  const host = connect(base, 'ABCD', 'host');
  const hi = await host.next();
  assert.equal(hi.t, 'hi');
  assert.deepEqual(hi.peers, []);
  host.send({ p: { role: 'host', lobby: { n: 1 } } });

  // druhý hostitel se stejným kódem dostane „obsazeno“
  const twin = connect(base, 'ABCD', 'host');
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

  // když odejde hostitel, místnost zanikne a kód je zase volný
  const guest2 = connect(base, 'ABCD', 'guest');
  assert.equal((await guest2.next()).t, 'hi');
  host.ws.close();
  assert.deepEqual(await guest2.next(), { id: hi.id, bye: 1 });
  await guest2.closed;
  const again = connect(base, 'ABCD', 'host');
  assert.equal((await again.next()).t, 'hi');

  // neplatný kód místnosti
  const bad = await fetch(`http://127.0.0.1:${server.address().port}/api/room/ab`);
  assert.equal(bad.status, 404);
  again.ws.close();
  await again.closed;
});
