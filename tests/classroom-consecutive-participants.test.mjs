import test from 'node:test';
import assert from 'node:assert/strict';
import { mount, text } from './support/classroom-client-mounted-fixture.mjs';

// Regression for "can one participant's state affect the next participant on the same Surface?"
// ONE module instance, ONE browser storage, ONE fetch, ONE server — as in the real app between participants.
// Participant A (Button class) is left mid-flow with a trained practice model and unflushed saves.
// Participant B (Threshold class) then joins in the same app instance.
const practiceCaptures = async (h, condition) => {
  await h.click('Begin practice'); await h.click('Start mock stream'); await h.advance(500);
  await h.click('I’m ready to rest'); await h.click('Begin resting recording'); await h.advance(10500);
  await h.click('Begin gesture practice');
  const select = id => h.settle(() => h.renderer.root.findAllByType('darkselect-fixture').find(n => n.props.label === 'Gesture').props.onChange(id));
  for (const id of ['wrist-up', 'wrist-down']) {
    await select(id);
    for (let i = 0; i < 2; i++) {
      if (condition === 'button') await h.click('Capture Space');
      await h.advance(6500);
      if (h.button('Continue practice')) await h.click('Continue practice');
    }
  }
  await h.advance(3000); await h.whenPracticeSaved();
};
const storedSession = () => JSON.parse(localStorage.getItem('emg-study-session'));
const queue = () => JSON.parse(localStorage.getItem('emg-collection-queue') ?? '[]');

test('consecutive classroom participants in one app instance stay isolated (recordings, model, pending saves, practice, assignment)', async t => {
  const h = await mount(t, 'button');
  const a = { p: h.p, joined: (await h.call('POST', '/join', { id: h.p.id })).body };
  await practiceCaptures(h, 'button');
  const aRecords = await h.read();
  assert.equal(aRecords.filter(r => r.kind === 'capture').length, 4);
  await h.click('Review captures'); await h.advance(3000);
  await h.click('Train model'); await h.advance(1500); await h.whenPracticeSaved();
  assert.equal((await h.read()).filter(r => r.kind === 'training' && r.status === 'success').length, 1);
  const aModel = storedSession().modelRevisionId;

  // Participant B arrives without a page reload; A is NOT given time to drain.
  const b = await h.switchParticipant('threshold');
  assert.notEqual(b.p.id, a.p.id);
  assert.equal(b.joined.condition, 'threshold'); assert.equal(a.joined.condition, 'button');
  assert.notEqual(b.joined.classroom.classroomId, a.joined.classroom.classroomId);
  assert.notEqual(b.joined.sessionId, a.joined.sessionId);
  assert.notEqual(b.joined.protocolState.practice.attemptId, a.joined.protocolState.practice.attemptId);

  // B's client state starts clean: no A samples, model, or practice progress.
  let s = storedSession();
  assert.equal(s.participantId, b.p.id); assert.equal(s.condition, 'threshold');
  assert.equal(s.classroom.classroomId, b.joined.classroom.classroomId);
  assert.deepEqual(s.trials, []); assert.equal(s.modelRevisionId, null);
  assert.ok(!aModel || s.modelRevisionId !== aModel);
  assert.equal(h.button('Train model'), undefined, 'B cannot train before B has captured anything');

  // B completes the same practice-capture + train path; it must not be blocked by A.
  const bBeforeWrites = h.writes.length;
  await practiceCaptures(h, 'threshold');
  const bRecords = (await h.call('GET', '/practice/' + b.p.id)).body.records;
  assert.equal(bRecords.filter(r => r.kind === 'rest').length, 1);
  assert.equal(bRecords.filter(r => r.kind === 'capture').length, 4);
  await h.click('Review captures'); await h.advance(3000);
  await h.click('Train model'); await h.advance(1500); await h.whenPracticeSaved();
  const bTrain = (await h.call('GET', '/practice/' + b.p.id)).body.records.filter(r => r.kind === 'training' && r.status === 'success');
  assert.equal(bTrain.length, 1);
  assert.notEqual(storedSession().modelRevisionId ?? bTrain[0].revisionId, aModel);

  // Server-side isolation: each participant's archive holds only its own scope.
  const aFinal = (await h.call('GET', '/practice/' + a.p.id)).body.records;
  for (const r of aFinal) { assert.equal(r.participantId, a.p.id); assert.equal(r.condition, 'button'); assert.equal(r.classroom.classroomId, a.joined.classroom.classroomId); assert.equal(r.attemptId, a.joined.protocolState.practice.attemptId); }
  const bFinal = (await h.call('GET', '/practice/' + b.p.id)).body.records;
  for (const r of bFinal) { assert.equal(r.participantId, b.p.id); assert.equal(r.condition, 'threshold'); assert.equal(r.classroom.classroomId, b.joined.classroom.classroomId); assert.equal(r.attemptId, b.joined.protocolState.practice.attemptId); }
  assert.equal(aFinal.filter(r => r.kind === 'capture').length, 4, 'A archive unchanged by B');
  assert.equal(aFinal.filter(r => r.kind === 'rest').length, 1);

  // Every practice POST after the switch belongs to B (nothing of A's was replayed or rewritten).
  for (const w of h.writes.slice(bBeforeWrites).filter(w => /practice/.test(w.url))) assert.equal(w.body.id, b.p.id);

  // Pending saves: whatever remains in the durable queue is addressed to its own participant, and drains.
  await h.advance(3000); await h.whenSaved();
  assert.deepEqual(queue(), [], text(h.renderer.toJSON()));
  // Neither participant's practice data leaked into official/measured evidence.
  for (const id of [a.p.id, b.p.id]) {
    const read = (await h.call('POST', '/join', { id })).body;
    assert.deepEqual(read.restored.trials, []); assert.equal(read.restored.modelRevisionId, null);
  }
  // Assignments are unchanged and still class-scoped.
  assert.equal((await h.call('POST', '/join', { id: a.p.id })).body.condition, 'button');
  assert.equal((await h.call('POST', '/join', { id: b.p.id })).body.condition, 'threshold');
});
