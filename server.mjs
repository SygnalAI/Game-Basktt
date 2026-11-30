import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';

const ASSETS = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['style.css', 'text/css; charset=utf-8'],
  ['version.json', 'application/json'],
  ['manifest.webmanifest', 'application/manifest+json'],
]);
const API_PATH = '/api/social/';
const PAGE_SIZE = 20;
const STATS = ['trophies', 'played', 'wins', 'goals', 'supers', 'cups', 'bestStreak'];

class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 2048) throw new RequestError(413, 'body_too_large');
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch (error) {
    // Neplatný JSON ohlásíme stejně jako jiné neplatné tělo.
  }
  throw new RequestError(400, 'invalid_body');
}

function nickname(value) {
  const name = typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 12 || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(name)) {
    throw new RequestError(400, 'invalid_name');
  }
  return name;
}

function authHash(req) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '');
  if (!token) throw new RequestError(401, 'unauthorized');
  return createHash('sha256').update(token[1]).digest('hex');
}

async function serveAsset(req, res, pathname) {
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  const type = ASSETS.get(file)
    || (/^js\/(?:vendor\/)?[\w.-]+\.js$/.test(file) && 'text/javascript; charset=utf-8')
    || (/^icons\/[\w.-]+\.png$/.test(file) && 'image/png');
  if (!type || !['GET', 'HEAD'].includes(req.method)) throw new RequestError(404, 'not_found');
  const path = join(import.meta.dirname, file);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new RequestError(404, 'not_found');

  const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', 'Content-Length': info.size };
  res.writeHead(200, headers);
  if (req.method === 'HEAD' || !info.size) res.end();
  else await pipeline(createReadStream(path), res);
}

/* ---------- online místnosti (WebSocket) ----------
 * Hostitel založí místnost s kódem hry, kamarádi se do ní připojí. Server jen
 * přeposílá stav („presence“) každého účastníka ostatním, zápas počítá hostitel.
 * Díky tomu online nezávisí na veřejných serverech PeerJS ani MQTT.
 */
const ROOM_PATH = /^\/api\/room\/([A-Z0-9]{4})$/;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const WS_MAX = 64 * 1024; // největší zpráva od hráče
const ROOM_MAX = 8; // hostitel + kamarádi
const ROOM_IDLE = 15_000; // kdo se tak dlouho neozve, je pryč (hra se ozývá každou sekundu)
const ROOM_GRACE = 3 * 60_000; // jak dlouho místnost čeká na odpojeného hostitele

function wsFrame(opcode, payload) {
  const len = payload.length;
  let head;
  if (len < 126) {
    head = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    head = Buffer.from([0x80 | opcode, 126, len >> 8, len & 255]);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, payload]);
}

// Spojení WebSocket podle RFC 6455 (jen to, co hra potřebuje): textové zprávy, ping, zavření.
function wsAccept(req, socket, onText, onClose) {
  const key = req.headers['sec-websocket-key'];
  if ((req.headers.upgrade || '').toLowerCase() !== 'websocket' || !key) return null;
  const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
    + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  let buf = Buffer.alloc(0), parts = [], partLen = 0, open = true;
  const conn = {
    send(text) {
      if (open && socket.writable) socket.write(wsFrame(1, Buffer.from(text)));
    },
    close() {
      if (!open) return;
      open = false;
      if (socket.writable) socket.end(wsFrame(8, Buffer.from([0x03, 0xe8])));
      setTimeout(() => socket.destroy(), 1000).unref();
      onClose();
    },
    destroy() {
      socket.destroy();
    },
  };
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (open && buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 127, at = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const big = buf.readBigUInt64BE(2);
        len = big > BigInt(WS_MAX) ? WS_MAX + 1 : Number(big);
        at = 10;
      }
      if (!masked || len > WS_MAX || partLen + len > WS_MAX) {
        conn.close();
        return;
      }
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const data = Buffer.from(buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(at + 4 + len);
      if (op === 8) {
        conn.close();
      } else if (op === 9) {
        if (socket.writable) socket.write(wsFrame(10, data));
      } else if (op === 0 || op === 1 || op === 2) {
        parts.push(data);
        partLen += len;
        if (fin) {
          const text = Buffer.concat(parts).toString('utf8');
          parts = [];
          partLen = 0;
          onText(text);
        }
      }
    }
  });
  socket.on('error', () => socket.destroy());
  socket.on('close', () => {
    if (open) {
      open = false;
      onClose();
    }
  });
  return conn;
}

function createRooms({ grace = ROOM_GRACE, log = console.log } = {}) {
  // kód -> { code, key, hostId, host, hostPresence, members: Set, timer }
  const rooms = new Map();
  const all = new Set();
  let next = 1;
  const newId = () => 'r' + (next++).toString(36);

  function closeRoom(room, why) {
    if (rooms.get(room.code) !== room) return;
    rooms.delete(room.code);
    clearTimeout(room.timer);
    log(`místnost ${room.code}: konec (${why})`);
    const bye = JSON.stringify({ id: room.hostId, bye: 1 });
    for (const other of room.members) {
      if (other === room.host) continue;
      other.conn.send(bye);
      other.conn.close();
    }
    if (room.host) room.host.conn.close();
  }

  function leave(member) {
    all.delete(member);
    const room = member.room;
    if (!room || !room.members.delete(member)) return;
    if (rooms.get(room.code) !== room) return; // místnost už skončila
    if (room.host === member) {
      // hostitel vypadl (telefon usnul, slabý signál): místnost chvíli počká, až se vrátí
      room.host = null;
      clearTimeout(room.timer);
      room.timer = setTimeout(() => closeRoom(room, 'hostitel se nevrátil'), grace);
      room.timer.unref?.();
      log(`místnost ${room.code}: hostitel odpojen, čeká se`);
      return;
    }
    const bye = JSON.stringify({ id: member.id, bye: 1 });
    for (const other of room.members) other.conn.send(bye);
  }

  function join(req, socket, code, role, key) {
    const member = { id: '', room: null, presence: null, seen: Date.now(), conn: null };
    member.conn = wsAccept(req, socket, (text) => {
      member.seen = Date.now();
      const room = member.room;
      if (!room) return;
      let msg;
      try { msg = JSON.parse(text); } catch { return; }
      if (msg && msg.bye === 1) {
        if (room.host === member) closeRoom(room, 'hostitel ukončil hru');
        else member.conn.close();
        return;
      }
      if (!msg || typeof msg.p !== 'object' || msg.p === null || Array.isArray(msg.p)) return;
      member.presence = msg.p;
      if (room.host === member) room.hostPresence = msg.p;
      const out = JSON.stringify({ id: member.id, p: msg.p });
      for (const other of room.members) {
        if (other !== member) other.conn.send(out);
      }
    }, () => leave(member));
    if (!member.conn) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    const refuse = (t) => {
      log(`místnost ${code}: ${role} odmítnut (${t})`);
      member.conn.send(JSON.stringify({ t }));
      member.conn.close();
    };
    let room = rooms.get(code);
    if (role === 'host') {
      if (room && room.key !== key) return refuse('taken');
      if (!room) {
        room = { code, key, hostId: newId(), host: null, hostPresence: null, members: new Set(), timer: 0 };
        rooms.set(code, room);
        log(`místnost ${code}: založena`);
      } else {
        // návrat hostitele (stejný klíč): staré spojení nahradit
        clearTimeout(room.timer);
        const old = room.host;
        room.host = null;
        if (old) {
          room.members.delete(old);
          old.room = null;
          old.conn.close();
        }
        log(`místnost ${code}: hostitel zpět`);
      }
      member.id = room.hostId;
      room.host = member;
    } else if (!room) {
      return refuse('notfound');
    } else if (room.members.size >= ROOM_MAX) {
      return refuse('full');
    } else {
      member.id = newId();
      log(`místnost ${code}: kamarád připojen (${room.members.size + 1} spojení)`);
    }
    const peers = [...room.members].filter((m) => m.presence).map((m) => ({ id: m.id, p: m.presence }));
    // hostitel je zrovna pryč: kamarád dostane jeho poslední stav a počká na něj
    if (role === 'guest' && !room.host && room.hostPresence) peers.push({ id: room.hostId, p: room.hostPresence });
    member.room = room;
    room.members.add(member);
    all.add(member);
    member.conn.send(JSON.stringify({ t: 'hi', id: member.id, peers }));
  }

  // spojení, která se dlouho neozvala (telefon usnul, vypadl signál), zavřít
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const member of all) {
      if (now - member.seen > ROOM_IDLE) member.conn.close();
    }
  }, 5000);
  sweep.unref();

  return {
    upgrade(req, socket) {
      const url = new URL(req.url, 'http://localhost');
      const match = ROOM_PATH.exec(url.pathname);
      const role = url.searchParams.get('role');
      const key = url.searchParams.get('key') || '';
      if (!match || (role !== 'host' && role !== 'guest') || (role === 'host' && !/^[a-z0-9]{8,64}$/.test(key))) {
        socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        return;
      }
      join(req, socket, match[1], role, key);
    },
    close() {
      clearInterval(sweep);
      for (const room of rooms.values()) clearTimeout(room.timer);
      for (const member of all) member.conn.destroy();
    },
  };
}

export async function createGameServer({ dataDir = '.basket67', webOrigin = '', roomGrace = ROOM_GRACE, log = console.log } = {}) {
  await mkdir(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'players.sqlite'), { timeout: 5000 });
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      auth_hash TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL UNIQUE,
      trophies INTEGER NOT NULL,
      played INTEGER NOT NULL,
      stats TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS player_order ON players (trophies DESC, name_key);
    CREATE TABLE IF NOT EXISTS friends (
      owner TEXT NOT NULL REFERENCES players(id),
      friend TEXT NOT NULL REFERENCES players(id),
      PRIMARY KEY (owner, friend),
      CHECK (owner <> friend)
    ) STRICT;
  `);
  const place = '1 + (SELECT count(*) FROM players WHERE trophies > p.trophies) AS place';
  const summary = `p.id, p.name, p.trophies, ${place}`;
  const order = 'ORDER BY p.trophies DESC, p.name_key';
  const list = db.prepare(`SELECT ${summary} FROM players p WHERE instr(p.name_key, ?) > 0 ${order} LIMIT ? OFFSET ?`);
  const friends = db.prepare(`SELECT ${summary} FROM friends f JOIN players p ON f.friend = p.id
    WHERE f.owner = ? ${order} LIMIT ? OFFSET ?`);
  const account = db.prepare('SELECT id FROM players WHERE auth_hash = ?');
  const player = db.prepare(`SELECT ${summary}, p.stats FROM players p WHERE p.id = ?`);
  const friend = db.prepare('SELECT 1 FROM friends WHERE owner = ? AND friend = ?');
  const addFriend = db.prepare('INSERT OR IGNORE INTO friends (owner, friend) VALUES (?, ?)');
  const removeFriend = db.prepare('DELETE FROM friends WHERE owner = ? AND friend = ?');
  const saveProfile = db.prepare(`
    INSERT INTO players (id, auth_hash, name, name_key, trophies, played, stats) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(auth_hash) DO UPDATE SET
      name = excluded.name, name_key = excluded.name_key,
      trophies = CASE WHEN excluded.played > players.played THEN excluded.trophies ELSE players.trophies END,
      stats = CASE WHEN excluded.played > players.played THEN excluded.stats ELSE players.stats END,
      played = max(players.played, excluded.played)
  `);
  const saveStats = db.prepare('UPDATE players SET trophies = ?, played = ?, stats = ? WHERE auth_hash = ? AND played < ?');

  function profile(id) {
    const row = player.get(id);
    if (!row) throw new RequestError(404, 'player_missing');
    const { stats, ...details } = row;
    return { ...details, ...JSON.parse(stats) };
  }

  function requireAccount(hash) {
    const owner = account.get(hash);
    if (!owner) throw new RequestError(404, 'profile_required');
    return owner.id;
  }

  async function social(req, res, url) {
    if (webOrigin && req.headers.origin === webOrigin) {
      res.setHeader('Access-Control-Allow-Origin', webOrigin);
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Methods': 'GET, PUT, DELETE',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        });
        res.end();
        return;
      }
    }
    const route = url.pathname.slice(API_PATH.length);
    if (req.method === 'GET' && (route === 'leaderboard' || route === 'friends')) {
      const offset = Number(url.searchParams.get('offset') ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0) throw new RequestError(400, 'invalid_offset');
      const search = (url.searchParams.get('search') || '').trim().normalize('NFC').toLowerCase().slice(0, 12);
      const rows = route === 'leaderboard'
        ? list.all(search, PAGE_SIZE + 1, offset)
        : friends.all(requireAccount(authHash(req)), PAGE_SIZE + 1, offset);
      return json(res, 200, {
        players: rows.slice(0, PAGE_SIZE),
        previous: offset > 0 ? Math.max(0, offset - PAGE_SIZE) : null,
        next: rows.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
      });
    }

    if (req.method === 'PUT' && route === 'me') {
      const hash = authHash(req);
      const body = await readJson(req);
      const stats = {};
      for (const key of STATS) {
        const value = body.stats?.[key];
        if (!Number.isSafeInteger(value) || value < 0) throw new RequestError(400, 'invalid_stats');
        stats[key] = value;
      }
      if (stats.wins > stats.played || stats.bestStreak > stats.wins || stats.cups > stats.wins) {
        throw new RequestError(400, 'invalid_stats');
      }
      const { trophies, played } = stats;
      const record = JSON.stringify(stats);
      if (body.name !== undefined) {
        const name = nickname(body.name);
        try {
          saveProfile.run(randomUUID(), hash, name, name.toLowerCase(), trophies, played, record);
        } catch (error) {
          if (error.errcode === 2067 && error.message.includes('players.name_key')) {
            throw new RequestError(409, 'name_taken');
          }
          throw error;
        }
      } else {
        requireAccount(hash);
        saveStats.run(trophies, played, record, hash, played);
      }
      return json(res, 200, profile(requireAccount(hash)));
    }

    const target = /^(players|friends)\/([a-f0-9-]{36})$/.exec(route);
    if (target?.[1] === 'players' && req.method === 'GET') {
      const details = profile(target[2]);
      const owner = req.headers.authorization ? account.get(authHash(req)) : null;
      return json(res, 200, { ...details, isFriend: !!owner && !!friend.get(owner.id, details.id) });
    }
    if (target?.[1] === 'friends' && ['PUT', 'DELETE'].includes(req.method)) {
      const owner = requireAccount(authHash(req));
      const id = target[2];
      if (owner === id) throw new RequestError(400, 'self_friend');
      if (req.method === 'PUT') {
        if (!player.get(id)) throw new RequestError(404, 'player_missing');
        addFriend.run(owner, id);
      } else {
        removeFriend.run(owner, id);
      }
      return json(res, 200, { isFriend: req.method === 'PUT' });
    }
    throw new RequestError(404, 'not_found');
  }

  const server = createServer({ requestTimeout: 10_000 }, async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith(API_PATH)) await social(req, res, url);
      else await serveAsset(req, res, url.pathname);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      if (error instanceof RequestError) {
        if (error.status === 413) res.setHeader('Connection', 'close');
        json(res, error.status, { error: error.message });
      } else {
        console.error(error);
        json(res, 500, { error: 'server_error' });
      }
    }
  });
  const rooms = createRooms({ grace: roomGrace, log });
  server.on('upgrade', (req, socket) => rooms.upgrade(req, socket));
  // server.close() čeká na všechna spojení, místnosti (WebSocket) proto zavřeme hned
  const close = server.close.bind(server);
  server.close = (callback) => {
    rooms.close();
    return close(callback);
  };
  server.once('close', () => db.close());
  return server;
}

if (import.meta.main) {
  const server = await createGameServer({
    dataDir: process.env.BASKET67_DATA_DIR,
    webOrigin: process.env.BASKET67_WEB_ORIGIN,
  });
  server.listen(Number(process.env.PORT ?? 8000), process.env.HOST ?? '0.0.0.0', () => {
    const { address, port } = server.address();
    console.log(`BASKET67 běží na http://${address}:${port}`);
  });
}
