// Real-Chromium layout check of the participant capture/review screens at Surface-sized viewports.
// Gated: set EMG_PLAYWRIGHT_PACKAGE (a playwright-core install) and EMG_CHROMIUM_PATH, and build first (`npm run build`).
// It starts the production server on a throwaway data folder with a synthetic admin PIN and the app's built-in simulated
// signal; no participant data or settings are touched. Evidence (JSON metrics) goes to EMG_LAYOUT_EVIDENCE or artifacts/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PRACTICE_GUIDE_SLOT_HEIGHT } from '../src/app/study/practiceLayout.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
// EMG_LAYOUT_MEASURE_ONLY=1 records failed layout expectations in the evidence instead of stopping, to capture before/after numbers.
const failures = [];
const A = process.env.EMG_LAYOUT_MEASURE_ONLY ? new Proxy(assert, { get: (target, key) => (...args) => { try { return target[key](...args); } catch (error) { failures.push(String(error.message).split('\n')[0]); } } }) : assert;
const packagePath = process.env.EMG_PLAYWRIGHT_PACKAGE;
const PIN = 'layout-test-synthetic';
const VIEWPORTS = [{ width: 1368, height: 912, review: true }, { width: 1280, height: 853, review: false }];

const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); s.on('error', reject); });

test('Surface-sized capture and review screens show interactive content without scrolling and stay stationary', {
  skip: !packagePath || !process.env.EMG_CHROMIUM_PATH ? 'Set EMG_PLAYWRIGHT_PACKAGE and EMG_CHROMIUM_PATH' : !fs.existsSync(path.join(root, 'dist')) ? 'Run npm run build first' : false,
  timeout: 600000,
}, async t => {
  const require = createRequire(import.meta.url), { chromium } = require(packagePath);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emg-layout-')), port = await freePort();
  const server = spawn(process.execPath, [path.join(root, 'scripts', 'pilot.mjs'), '--production', '--data-dir', dataDir, '--station', '90', '--host', '127.0.0.1', '--port', String(port)],
    { cwd: root, env: { ...process.env, EMG_ADMIN_PIN: PIN }, stdio: 'ignore' });
  const browser = await chromium.launch({ executablePath: process.env.EMG_CHROMIUM_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  t.after(async () => { await browser.close(); server.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/')).ok) break; } catch {} await new Promise(r => setTimeout(r, 200)); }
  const api = async (method, url, body) => { const r = await fetch(base + '/api/study' + url, { method, headers: { 'content-type': 'application/json', 'x-admin-pin': PIN }, body: body ? JSON.stringify(body) : undefined }); A.ok(r.ok, `${method} ${url} -> ${r.status}`); return r.json(); };
  const experiment = (await api('POST', '/experiments', { name: 'Layout check', protocolVersion: 'classroom-between-subject-v1', classroomId: 'LAYOUT', classroomSessionId: 'LAYOUT-1', assignedCondition: 'button', capturesMin: 6, capturesMax: 6, obstacleCount: 10 })).id;
  const evidence = path.resolve(process.env.EMG_LAYOUT_EVIDENCE || path.join(root, 'artifacts', 'study-layout-surface'));
  fs.mkdirSync(evidence, { recursive: true });
  const all = [];
  t.after(() => fs.writeFileSync(path.join(evidence, process.env.EMG_LAYOUT_MEASURE_ONLY ? 'metrics-measure.json' : 'metrics.json'), JSON.stringify({ metrics: all, failures }, null, 1)));

  for (const vp of VIEWPORTS) {
    const id = (await api('POST', '/participants/generate', { experimentId: experiment, count: 1, isTestParticipant: true })).participants[0].id;
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // Real participants never see researcher-only chrome (collapsed 'Researcher controls' / rest-setup details, and the simulated-signal notice shown for the test signal source).
    // The test participant needs the simulated signal, so hide exactly those elements to measure the participant's layout.
    await page.addInitScript(() => { setInterval(() => { for (const d of document.querySelectorAll('main details')) d.style.display = 'none'; for (const n of document.querySelectorAll('main > div, main > section, main > p')) if ((n.textContent || '').trim().startsWith('Simulated signal') && (n.textContent || '').length < 200) n.style.display = 'none'; }, 100); });
    const text = async () => (await page.locator('body').innerText()).replace(/\n+/g, ' | ');
    const click = async (name, exact = false) => { const l = page.getByRole('button', { name, exact }).first(); if (await l.count()) { await l.click({ timeout: 5000 }); return true; } return false; };
    const capture = async () => { const t0 = Date.now(); while (Date.now() - t0 < 25000) { const b = page.getByRole('button', { name: /^Capture/ }).first(); if (await b.count() && await b.isEnabled()) { await b.click({ timeout: 5000 }); return true; } await page.waitForTimeout(300); } return false; };
    const waitText = async (re, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (re.test(await text())) return true; await page.waitForTimeout(120); } return false; };
    const box = sel => page.evaluate(s => { const n = document.querySelector(s), r = n?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom } : null; }, sel);
    const ctrl = () => page.evaluate(() => { const b = [...document.querySelectorAll('[data-practice-target="capture"]')][0], r = b?.getBoundingClientRect(); return r ? { x: r.x, y: Math.round(r.y + window.scrollY), width: r.width, height: r.height } : null; });
    const metrics = async label => {
      const m = await page.evaluate(() => {
        const g = document.querySelector('[data-practice-guide-slot]'), s = document.querySelector('[data-practice-guide-slot] section');
        const r = sel => { const n = document.querySelector(sel), b = n?.getBoundingClientRect(); return b ? { top: Math.round(b.top), bottom: Math.round(b.bottom), height: Math.round(b.height) } : null; };
        return { innerHeight: window.innerHeight, docScroll: document.documentElement.scrollHeight, guideSlot: g ? Math.round(g.getBoundingClientRect().height) : null,
          guideClipped: s ? s.scrollHeight > s.clientHeight + 1 : null, signal: r('[data-practice-target="signal"]'), capture: r('[data-practice-target="capture"]'), gesture: r('[data-practice-target="gesture"]'),
          review: r('[data-practice-target="review"]'), train: r('[data-practice-target="train"]'), sample: r('[data-practice-sample]'), highlight: !!document.querySelector('[data-practice-highlight]'), restStart: r('[data-practice-target="rest-start"]') };
      });
      m.label = label; m.viewport = `${vp.width}x${vp.height}`; all.push(m); return m;
    };
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.locator('input').first().fill(id); await page.getByRole('button', { name: 'Continue' }).click(); await page.waitForTimeout(2000);
    await click('Mock', true); await click('Begin practice'); await click('Start mock stream'); await page.waitForTimeout(1500);
    await click('I’m ready to rest'); await page.waitForTimeout(600);
    const rest = await metrics('rest-setup');
    A.equal(rest.guideSlot, PRACTICE_GUIDE_SLOT_HEIGHT, 'guide dock keeps one fixed height');
    A.equal(rest.guideClipped, false, 'guide text is not clipped in the dock');
    A.ok(rest.restStart && rest.restStart.bottom <= rest.innerHeight, `Begin resting recording must be visible without scrolling (bottom ${rest.restStart?.bottom} > ${rest.innerHeight})`);
    await click('Begin resting recording'); A.ok(await waitText(/Recording|Practice objective|Capture/i, 20000)); await page.waitForTimeout(11500);

    const intro = await metrics('capture-introduction');
    A.equal(intro.guideSlot, PRACTICE_GUIDE_SLOT_HEIGHT); A.equal(intro.guideClipped, false, 'the longest guide text (with its action) fits the compact dock');
    A.ok(await click('Begin gesture practice'), 'capture introduction is acknowledged'); await page.waitForTimeout(800);
    const idle = await metrics('capture-idle');
    A.equal(idle.guideSlot, PRACTICE_GUIDE_SLOT_HEIGHT); A.equal(idle.guideClipped, false);
    A.ok(idle.signal && idle.signal.bottom <= idle.innerHeight, `live graph must be fully visible (bottom ${idle.signal?.bottom} > ${idle.innerHeight})`);
    A.ok(idle.capture && idle.capture.bottom <= idle.innerHeight, `Capture control must be visible without scrolling (bottom ${idle.capture?.bottom} > ${idle.innerHeight})`);
    A.ok(idle.gesture && idle.gesture.bottom <= idle.innerHeight, 'gesture selector visible');
    const before = await ctrl();
    A.ok(await capture(), 'Capture becomes available after the resting setup'); A.ok(await waitText(/Get ready/, 4000));
    const counting = await ctrl(); A.ok(await waitText(/Recording/, 6000));
    const recording = await ctrl(); await metrics('capture-recording');
    A.deepEqual([counting, recording], [before, before], 'Capture control does not move during countdown or recording');
    A.ok(await waitText(/Your example is here/, 15000), 'first example saved');
    await page.waitForTimeout(800);
    const saved = await metrics('example-saved');
    A.deepEqual(await ctrl(), before, 'Capture control does not move when the example is saved');
    A.equal(saved.guideSlot, PRACTICE_GUIDE_SLOT_HEIGHT);
    // The saved-example list sits under the live graph. Bound: it starts within a quarter of a screen below the fold, i.e. a short scroll (these runs use a test participant, whose researcher-only controls add height real participants do not have).
    A.ok(saved.sample && saved.sample.top <= saved.innerHeight * 1.25, `the saved example card must be within a short scroll (top ${saved.sample?.top}, viewport ${saved.innerHeight})`);

    if (vp.review) {
      await click('Continue practice'); await page.waitForTimeout(600);
      for (const g of ['Wrist up', 'Wrist down']) {
        const have = async () => ((await text()).match(new RegExp(g + ' (\\d+) kept'))?.[1] ?? '0');
        if (g === 'Wrist down') { await page.getByRole('button', { name: /^Wrist (up|down)$/ }).first().click(); await page.waitForTimeout(400); await page.getByText('Wrist down', { exact: true }).last().click(); await page.waitForTimeout(800); }
        for (let i = 0; i < 6 && +(await have()) < 2; i++) { if (!(await capture())) continue; await page.waitForTimeout(7500); }
      }
      await click('Review captures'); await page.waitForTimeout(2500);
      const review = await metrics('review');
      A.equal(review.guideSlot, PRACTICE_GUIDE_SLOT_HEIGHT); A.equal(review.guideClipped, false);
      A.ok(review.train && review.train.bottom <= review.innerHeight, `Train model must be visible without scrolling (bottom ${review.train?.bottom} > ${review.innerHeight})`);
      A.ok(review.sample && review.sample.top < review.innerHeight - 40, `saved examples must be on screen in review (top ${review.sample?.top})`);
    }
    A.deepEqual(errors, []);
    await page.close();
  }
});
