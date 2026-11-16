import test from 'node:test';
import assert from 'node:assert/strict';
import { PRACTICE_GUIDE_SLOT_HEIGHT } from '../src/app/study/practiceLayout.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
const root = fileURLToPath(new URL('../', import.meta.url));
const packagePath = process.env.EMG_PLAYWRIGHT_PACKAGE;

test('actual Chromium keeps practice dock and capture control stationary while copy and saving state change', { skip: !packagePath ? 'Set EMG_PLAYWRIGHT_PACKAGE to an existing Playwright installation; no browser dependencies are installed by this test.' : false }, async t => {
  const require = createRequire(import.meta.url), { chromium } = require(packagePath);
  const evidence = path.resolve(process.env.EMG_LAYOUT_BROWSER_EVIDENCE || path.join(root, 'artifacts', 'practice-dock-browser'));
  fs.mkdirSync(evidence, { recursive: true });
  const server = await createServer({ root, configFile: false, plugins: [react(), tailwind()], server: { host: '127.0.0.1', port: 0, strictPort: true } });
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.EMG_CHROMIUM_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  t.after(async () => { await browser.close(); await server.close(); });
  const results = [];
  for (const viewport of [{ width: 1368, height: 912 }, { width: 800, height: 1100 }]) {
    const page = await browser.newPage({ viewport }), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/practice-guide-dock.html`);
    await page.waitForSelector('[data-capture-control]');
    const measure = () => page.evaluate(() => {
      const box = selector => { const n = document.querySelector(selector), r = n?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null; };
      return { panel: box('[aria-label="Practice guidance"]'), slot: box('[data-practice-guide-slot]'), control: box('[data-capture-control]'), highlight: box('[data-practice-highlight]') };
    });
    const before = await measure(); assert.equal(before.slot.height, PRACTICE_GUIDE_SLOT_HEIGHT);
    const samples = [];
    for (let cycle = 0; cycle < 12; cycle++) {
      await page.evaluate(c => window.practiceDockCycle(c), cycle);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const actual = await measure();
      assert.deepEqual(actual.panel, before.panel, 'instruction panel must not jump between fixed and in-flow positions');
      assert.deepEqual(actual.control, before.control, 'capture controls do not move on recording/save messages');
      if (cycle % 4 !== 1) {
        assert.ok(actual.highlight); assert.equal(actual.highlight.x, actual.control.x - 5); assert.equal(actual.highlight.y, actual.control.y - 5);
        assert.equal(actual.highlight.width, actual.control.width + 10); assert.equal(actual.highlight.height, actual.control.height + 10);
      }
      samples.push(actual);
    }
    await page.screenshot({ path: path.join(evidence, `practice-dock-${viewport.width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    results.push({ viewport, before, samples, pageErrors: errors }); await page.close();
  }
  fs.writeFileSync(path.join(evidence, 'browser-results.json'), JSON.stringify({ kind: 'real Chromium synthetic component fixture; not participant/native Windows/hardware acceptance', passed: true, results }, null, 2));
});
