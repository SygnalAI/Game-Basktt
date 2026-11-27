// Prohlížečový test: spustí server, otevře hru, volitelně spustí zápas proti počítači
// a uloží screenshoty. Použití: node tests/e2e/smoke.cjs <výstupní složka> [sekund zápasu]
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const out = process.argv[2] || 'shots';
const secs = Number(process.argv[3] || 0);
fs.mkdirSync(out, { recursive: true });
const root = path.join(__dirname, '..', '..');

(async () => {
  const port = 8100 + Math.floor(Math.random() * 500);
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: root, env: { ...process.env, PORT: String(port), BASKET67_DATA_DIR: path.join(out, 'data') }, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  try {
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, 'menu.png') });
    if (secs > 0) {
      await page.click('#btn-local');
      await page.waitForTimeout(600);
      await page.click('#btn-start');
      await page.waitForTimeout(300);
      // přeskočit úvodní scény
      for (let k = 0; k < 4; k++) { await page.keyboard.press('Enter'); await page.waitForTimeout(400); }
      const started = await page.evaluate(() => !!window.hlavouni.Game.match);
      console.log('match started:', started);
      for (let i = 1; i <= secs; i++) {
        await page.waitForTimeout(1000);
        if (i % Math.max(1, Math.floor(secs / 6)) === 0) await page.screenshot({ path: path.join(out, `t${String(i).padStart(3, '0')}.png`) });
      }
      console.log(await page.evaluate(() => { const G = window.hlavouni.Game; return JSON.stringify({ state: G.state, score: G.match && G.match.score, clock: G.clock, q: G.quarter || G.half }); }));
    }
  } finally {
    console.log(errors.length ? errors.join('\n') : 'no errors');
    await browser.close();
    srv.kill();
  }
})();
