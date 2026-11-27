// Načte herní skripty (config, ai, physics) do izolovaného kontextu node:vm,
// aby šla fyzika a počítač testovat bez prohlížeče.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = ['js/config.js', 'js/ai.js', 'js/physics.js'];

export function loadGame({ files = FILES } = {}) {
  const store = new Map();
  const ctx = {
    console,
    Math,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    // ovládání lidských hráčů: testy nastaví ctx.__intent[slot]
    __intent: [],
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(
    'var Input = { intent(slot) { const o = __intent[slot] || {}; const r = Object.assign({ left: false, right: false, jump: false, kick: false, super: false }, o); if (o.once) __intent[slot] = {}; return r; } };',
    ctx,
  );
  for (const f of files) vm.runInContext(readFileSync(join(root, f), 'utf8'), ctx, { filename: f });
  const ev = (src) => vm.runInContext(src, ctx);
  return { ctx, ev };
}

// Vytvoří zápas. players: [{ char, team, ctrl }]
export function makeMatch(g, { format = '1v1', level = 'medium', players, onEvent } = {}) {
  const ps = players || [
    { char: 'marsal', team: 0, ctrl: 'cpu' },
    { char: 'toma', team: 1, ctrl: 'cpu' },
  ];
  g.ctx.__setup = { format, level, teams: [g.ev('DUO_TEAMS[1]'), g.ev('DUO_TEAMS[2]')], players: ps };
  g.ctx.__onEvent = onEvent || (() => {});
  return g.ev('new Match(__setup, (k, a) => __onEvent(k, a))');
}

export function simulate(g, m, seconds, mode = 'play', each) {
  const step = g.ev('STEP');
  const n = Math.round(seconds / step);
  for (let i = 0; i < n; i++) {
    m.step(step, mode);
    if (each && each(i * step) === false) return i * step;
  }
  return seconds;
}
