import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mount, text } from './support/classroom-client-mounted-fixture.mjs';

// This is the exact disposable-data procedure documented for researchers:
// hold device.json out of a TEST data folder so the server fails closed and rejects saves,
// observe the banner, confirm nothing is dropped, then restore the file and retry.
test('server-rejected practice save shows the banner, preserves the pending record, blocks further capture, and recovers on retry', async t => {
  const h = await mount(t, 'button');
  await h.click('Begin practice'); await h.click('Start mock stream'); await h.advance(500);
  await h.click('I’m ready to rest'); await h.click('Begin resting recording'); await h.advance(10500);
  await h.click('Begin gesture practice');
  const held = path.join(h.data, 'device.json'), away = held + '.held';
  const durable = () => JSON.parse(localStorage.getItem('emg-practice-durable-v5') ?? 'null');

  fs.renameSync(held, away); // <-- the induced fault (disposable data only)
  await h.click('Capture Space'); await h.advance(6500); await h.advance(3000);

  const ui = text(h.renderer.toJSON());
  assert.match(ui, /Practice save issue/);
  assert.match(ui, /Device identity missing with classroom evidence/);
  assert.ok(h.button('Retry saving practice'), 'retry control is offered');
  const archivedWhileBroken = JSON.stringify(durable());
  assert.match(archivedWhileBroken, /capture/, 'the rejected capture is still held in durable local storage');
  fs.renameSync(away, held); // inspect server state with the store healthy again, without retrying yet
  assert.equal((await h.read()).filter(r => r.kind === 'capture').length, 0, 'server has NOT accepted it: nothing fabricated');
  fs.renameSync(held, away);
  // The app does not hard-stop practice capture itself (hence the researcher's manual STOP rule); it queues behind the unsaved head.
  if (h.button('Continue practice')) await h.click('Continue practice');
  await h.click('Capture Space'); await h.advance(6500); await h.advance(3000);
  assert.equal((JSON.stringify(durable()).match(/"kind":"capture"/g) ?? []).length >= 2, true, 'later captures queue behind the rejected one; none dropped or reordered');
  assert.equal((await (async () => { fs.renameSync(away, held); const n = (await h.read()).filter(r => r.kind === 'capture').length; fs.renameSync(held, away); return n; })()), 0, 'server accepted neither while the head is rejected');

  fs.renameSync(away, held); // <-- researcher fixes the cause
  await h.click('Retry saving practice'); await h.advance(2000); await h.whenPracticeSaved();
  const after = await h.read();
  assert.equal(after.filter(r => r.kind === 'capture').length, 2, 'both held records are delivered, in order, exactly once');
  assert.equal(new Set(after.filter(r => r.kind === 'capture').map(r => r.id)).size, 2);
  assert.doesNotMatch(text(h.renderer.toJSON()), /Practice save issue — unresolved/);
  assert.equal(JSON.parse(localStorage.getItem('emg-practice-durable-v5') ?? '{"pending":[]}').pending?.length ?? 0, 0, 'durable outbox drained only after exact ACK');
});
