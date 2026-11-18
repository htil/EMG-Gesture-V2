// Participant-turnover data safety: a persistent unsaved-recordings warning, a Leave confirmation, and Submit with pending saves.
// Mounted real StudySession + real server dispatcher, SYNTHETIC data. Feedback only: none of these change the queue.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,text} from './support/mounted-capture-state-fixture.mjs';

const rejectedItem = f => ({kind:'checkpoint',record:{participantId:f.p.id,sessionId:'synthetic-original-session',generation:2,round:1,condition:'button',stage:'capture',trials:[]}});
const queueBytes = () => localStorage.getItem('emg-collection-queue');
const find = (f, label) => f.renderer.root.findAll(n => typeof n.type === 'string' && n.props['aria-label'] === label);
const has = (f, label) => find(f, label).length > 0;
const ui = f => text(f.renderer.toJSON());

test('no warning while the save queue is empty', async t => {
  const f = await mount(t, 'button', false, {mock:false});
  assert.equal(has(f, 'Recordings not saved yet'), false);
  assert.equal(ui(f).includes('NOT saved'), false);
});

test('a rejected save shows a persistent warning that never claims the recordings are saved, and the queue is untouched', async t => {
  const f = await mount(t, 'button', false, {mock:false});
  const item = rejectedItem(f);
  assert.equal((await f.call('POST', '/collection', {id: f.p.id, items: [item]})).status, 409);
  await f.settle(() => f.enqueue([item])); await f.advance(1500);
  assert.equal(has(f, 'Recordings not saved yet'), true, ui(f).slice(0, 400));
  const warning = text(find(f, 'Recordings not saved yet')[0]);
  assert.match(warning, /NOT saved yet/); assert.match(warning, /Do not hand over/); assert.doesNotMatch(warning, /all saved|saved successfully/i);
  const bytes = queueBytes(); assert.equal(JSON.parse(bytes).length, 1);
  await f.advance(5000);
  assert.equal(queueBytes(), bytes, 'the warning never alters or drains the queue');
  assert.equal(has(f, 'Recordings not saved yet'), true, 'the warning persists');
});

test('a queue that stays pending without an error is flagged after a few seconds, not instantly', async t => {
  const f = await mount(t, 'button', false, {mock:false});
  const real = globalThis.fetch; const gate = new Promise(r => globalThis.setTimeout(r, 2500)); // real time: the fake clock below runs ahead of it
  globalThis.fetch = async (url, init) => { if (String(url).endsWith('/collection')) await gate; return real(url, init); };
  t.after(() => { globalThis.fetch = real; });
  const item = {kind:'checkpoint',record:JSON.parse(localStorage.getItem('emg-study-session'))};
  await f.settle(() => { void f.enqueue([item]); }); // do not await the flush: the held request is the point of this test
  assert.equal(has(f, 'Recordings not saved yet'), false, 'a briefly pending save is normal and not alarming');
  await f.advance(4000);
  assert.equal(has(f, 'Recordings not saved yet'), true);
  await new Promise(r => globalThis.setTimeout(r, 3000)); await f.advance(1500);
  assert.equal(has(f, 'Recordings not saved yet'), false, 'the warning clears once the server acknowledges the records');
});

test('Leave with unsaved recordings asks first; Stay keeps everything; Leave anyway navigates and keeps the queue', async t => {
  const f = await mount(t, 'button', false, {mock:false});
  const item = rejectedItem(f); await f.settle(() => f.enqueue([item])); await f.advance(1500);
  const bytes = queueBytes(); globalThis.__captureNavigation = undefined;
  await f.click('Leave');
  assert.equal(has(f, 'Leave with unsaved recordings'), true); assert.equal(globalThis.__captureNavigation, undefined, 'no navigation before the researcher confirms');
  assert.match(text(find(f, 'Leave with unsaved recordings')[0]), /nothing is deleted/);
  await f.click('Stay');
  assert.equal(has(f, 'Leave with unsaved recordings'), false); assert.equal(globalThis.__captureNavigation, undefined); assert.equal(queueBytes(), bytes);
  await f.click('Leave'); await f.click('Leave anyway'); await f.advance(500);
  assert.equal(globalThis.__captureNavigation, '/', 'Leave anyway still leaves'); assert.equal(queueBytes(), bytes, 'leaving never purges or rewrites the queue');
});

test('Leave with a clean queue does not ask', async t => {
  const f = await mount(t, 'button', false, {mock:false});
  globalThis.__captureNavigation = undefined; await f.click('Leave'); await f.advance(500);
  assert.equal(has(f, 'Leave with unsaved recordings'), false); assert.equal(globalThis.__captureNavigation, '/');
});

test('Submit with pending saves cannot report success, never posts the round, and never discards the unsaved records', async t => {
  const f = await mount(t, 'button', false, {v2: true, results: true, mock: false});
  const item = rejectedItem(f); await f.settle(() => f.enqueue([item])); await f.advance(1500);
  const bytes = queueBytes(); assert.equal(JSON.parse(bytes).length >= 1, true);
  f.writes.length = 0;
  assert.ok(f.button('Submit session'));
  await Promise.race([f.click('Submit session'), new Promise(r => setTimeout(r, 4000))]);
  await f.advance(3000);
  assert.doesNotMatch(ui(f), /Session complete/, 'must not claim success');
  assert.equal(f.writes.some(w => !String(w.url).endsWith('/collection') && /\/round/.test(String(w.url))), false, 'the round must not be posted while earlier records are unsaved');
  const joined = (await f.call('POST', '/join', {id: f.p.id})).body;
  assert.notEqual(joined.status, 'completed', 'server must not show the participant as completed');
  assert.equal(queueBytes(), bytes, 'the unsaved queue is preserved byte for byte');
  assert.equal(has(f, 'Recordings not saved yet'), true, 'the warning stays up so the researcher cannot miss it');
});
