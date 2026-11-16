import test from 'node:test';
import assert from 'node:assert/strict';
import { PRACTICE_GUIDE_SLOT_HEIGHT } from '../src/app/study/practiceLayout.mjs';
import { build } from 'esbuild';
import { createRequire, Module } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));

async function mounted(t) {
  const require = createRequire(import.meta.url), React = require('react'), { act, create } = require('react-test-renderer');
  const old = Object.fromEntries(['window', 'document', 'ResizeObserver'].map(k => [k, globalThis[k]]));
  const listeners = new Map(), frames = new Map(), observed = [], observers = []; let serial = 0, scrolls = 0;
  let box = { top: 240, left: 320, width: 180, height: 48 };
  const target = { isConnected: true, getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height }), scrollIntoView() { scrolls++; } };
  const panel = { getBoundingClientRect: () => ({ height: 190, width: 360 }) };
  globalThis.window = { innerWidth: 1280, innerHeight: 900,
    requestAnimationFrame: fn => { frames.set(++serial, fn); return serial; }, cancelAnimationFrame: id => frames.delete(id),
    addEventListener: (name, fn) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener: (name, fn) => listeners.get(name)?.delete(fn) };
  globalThis.document = { querySelector: selector => selector === '[data-capture-control]' ? target : null };
  globalThis.ResizeObserver = class { constructor(callback) { this.callback = callback; observers.push(this); } observe(node) { observed.push(node); } disconnect() {} };
  const bundle = await build({ entryPoints: [root + 'src/app/study/PracticeGuide.tsx'], bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', write: false, external: ['react', 'react/jsx-runtime'] });
  const mod = new Module(root + 'tests/practice-guide-dock-mounted.cjs'); mod.paths = require.resolve.paths('react'); mod._compile(bundle.outputFiles[0].text, root + 'tests/practice-guide-dock-mounted.cjs');
  const settle = async fn => act(async () => { await fn?.(); for (let i = 0; i < 15; i++) await Promise.resolve(); });
  const base = { step: { id: 'capture-up', title: 'Wrist up', body: 'Follow the highlighted capture control.', target: '[data-capture-control]' }, busy: false };
  let renderer;
  await settle(() => { renderer = create(React.createElement(mod.exports.default, base), { createNodeMock: () => panel }); });
  t.after(async () => { await settle(() => renderer.unmount()); for (const [k, v] of Object.entries(old)) globalThis[k] = v; });
  return { renderer, target, observed, base, get scrolls() { return scrolls; },
    section: () => renderer.root.findByType('section'), slot: () => renderer.root.find(n => n.props['data-practice-guide-slot'] !== undefined),
    spotlight: () => renderer.root.findAll(n => n.props['data-practice-highlight'] !== undefined)[0],
    update: props => settle(() => renderer.update(React.createElement(mod.exports.default, props))),
    move: next => settle(() => { box = { ...box, ...next }; for (const observer of observers) observer.callback(); for (const [id, fn] of [...frames]) { frames.delete(id); fn(); } }),
    click: () => settle(() => renderer.root.findAllByType('button')[0].props.onClick()) };
}

test('practice guidance stays in the reserved dock through capture, copy and save-state updates', async t => {
  const view = await mounted(t);
  assert.equal(view.slot().props.style.height, PRACTICE_GUIDE_SLOT_HEIGHT);
  assert.notEqual(view.section().props.style.position, 'fixed', 'target highlighting must not pull the guide panel out of its reserved slot');
  assert.ok(view.observed.every(n => n === view.target), 'do not measure/observe the guide panel whose wrapping formerly fed back into placement');
  const dock = view.section().props.style;
  for (const [busy, body] of [[true, 'Recording. Hold until the window ends.'], [false, 'Saving your captured example.'], [false, 'Saved. Return to neutral before the next example.']]) {
    await view.update({ ...view.base, busy, step: { ...view.base.step, body } });
    assert.equal(view.slot().props.style.height, PRACTICE_GUIDE_SLOT_HEIGHT);
    assert.deepEqual(view.section().props.style, dock, 'busy/copy updates do not change guide positioning or width');
  }
  assert.equal(view.scrolls, 0, 'a guide update never moves the participant viewport');
});

test('separate spotlight follows the actual target after resize without repositioning the guide', async t => {
  const view = await mounted(t), before = view.section().props.style;
  await view.move({ top: 180, left: 450, width: 210, height: 60 });
  assert.deepEqual(view.spotlight().props.style, { top: 180 - 5, left: 450 - 5, width: 210 + 10, height: 60 + 10 });
  assert.deepEqual(view.section().props.style, before);
  await view.move({ width: 0 }); assert.equal(view.spotlight(), undefined, 'invisible/disconnected targets are not highlighted');
});

test('hiding guidance preserves its slot and remains hidden on copy changes until an actual new step', async t => {
  const view = await mounted(t); await view.click();
  assert.equal(view.slot().props.style.height, PRACTICE_GUIDE_SLOT_HEIGHT);
  assert.equal(view.renderer.root.findAllByType('button')[0].props['aria-expanded'], false);
  assert.equal(view.spotlight(), undefined);
  await view.update({ ...view.base, step: { ...view.base.step, body: 'Another saving update.' } });
  assert.equal(view.renderer.root.findAllByType('button')[0].props['aria-expanded'], false);
  await view.update({ ...view.base, step: { ...view.base.step, id: 'capture-down', title: 'Wrist down' } });
  assert.equal(view.renderer.root.findAllByType('button')[0].props['aria-expanded'], true);
  assert.equal(view.scrolls, 0);
});
