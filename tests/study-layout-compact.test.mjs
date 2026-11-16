import test from 'node:test';
import assert from 'node:assert/strict';
import { mount, text } from './support/mounted-study-fixture.mjs';
import { PRACTICE_GUIDE_SLOT_HEIGHT } from '../src/app/study/practiceLayout.mjs';

const toCapture = async h => { await h.click('Begin practice'); await h.click('Start mock stream'); await h.click('I’m ready to rest'); await h.click('Begin resting recording'); await h.advance(10500); };

test('the practice guidance dock reserves one compact fixed slot, not a quarter of the screen', async t => {
  assert.ok(PRACTICE_GUIDE_SLOT_HEIGHT <= 128, 'the dock must leave room for the capture interface on a Surface viewport');
  assert.ok(PRACTICE_GUIDE_SLOT_HEIGHT >= 104, 'the dock still holds a title, two lines of guidance and a control');
  const h = await mount(t); await toCapture(h);
  const slot = h.renderer.root.find(n => n.props['data-study-layout'] === 'practice-guidance-slot');
  assert.equal(slot.props.style?.height, PRACTICE_GUIDE_SLOT_HEIGHT, 'the wrapper uses the shared height');
  const inner = h.renderer.root.find(n => n.props['data-practice-guide-slot'] !== undefined);
  assert.equal(inner.props.style.height, PRACTICE_GUIDE_SLOT_HEIGHT, 'the dock uses the same shared height');
  assert.doesNotMatch(String(slot.props.className ?? ''), /\bh-64\b/);
});

test('the practice objective is one compact strip that keeps the essential gesture guidance and save status', async t => {
  const h = await mount(t); await toCapture(h);
  const objective = h.renderer.root.findByProps({ 'aria-label': 'Practice objective' });
  const body = text(objective);
  assert.match(body, /Keep your palm down/); assert.match(body, /Wrist up means bend your wrist upward \(extension\)/); assert.match(body, /Wrist down means bend it downward \(flexion\)/);
  assert.match(body, /resting is setup, not a gesture class/);
  const status = objective.find(n => n.props['data-study-layout'] === 'practice-save-status');
  assert.match(text(status), /Practice records saved and read back|waiting to save/, 'save status stays visible');
  const cls = String(status.props.className ?? '');
  assert.doesNotMatch(cls, /\bh-32\b/, 'no 128px reserve for a one-line status');
  assert.match(cls, /\bh-9\b/, 'one fixed one-line row holds the label, the status and a compact retry control');
});

test('in practice the stage map is compact, still the same navigation, and sits after the working area', async t => {
  const h = await mount(t); await toCapture(h);
  const map = h.renderer.root.findByProps({ 'aria-label': 'Session steps' });
  const main = h.renderer.root.findByType('main'); const kids = main.children.filter(c => typeof c !== 'string');
  const position = node => kids.findIndex(k => k === node || (k.findAll && k.findAll(n => n === node).length));
  const grid = main.find(n => String(n.props.className ?? '').includes('lg:grid-cols-[minmax(0,1fr)_320px]'));
  assert.ok(position(map) > position(grid), 'practice stage navigation follows the capture grid, not precedes it');
  assert.doesNotMatch(String(map.props.className), /md:p-6/, 'smaller card padding');
  assert.equal(map.findAllByType('li').length, 4, 'all four steps remain');
  assert.match(text(map), /Capture, review, play, then see results/, 'heading text is unchanged');
});
