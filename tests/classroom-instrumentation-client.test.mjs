// Client-level instrumentation through the REAL StudySession, REAL server dispatcher and REAL durable queue.
// SYNTHETIC data only; the game screen is the fixture stand-in used by the other mounted tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mount, text } from './support/classroom-client-mounted-fixture.mjs';

const names = { 'wrist-up': 'Wrist up', 'wrist-down': 'Wrist down' };
const files = (dir, sub) => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter(n => String(n).includes(`${path.sep}${sub}${path.sep}`) && String(n).endsWith('.json')).map(n => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'))) : [];

for (const condition of ['button', 'threshold']) test(`${condition}: measured samples archive capture timing; the official run archives windows, diagnostics and configuration, and survives an offline reload`, async t => {
  const h = await mount(t, condition);
  const joined = (await h.call('POST', '/join', { id: h.p.id })).body;
  assert.equal((await h.call('POST', '/protocol/practice/decision', { id: h.p.id, sessionId: joined.sessionId, generation: joined.generation, round: joined.round, condition, action: 'skip', reason: 'Synthetic instrumentation acceptance' }, true)).status, 200);
  await h.reload();
  await h.click('Start mock stream'); await h.advance(500); await h.click('Redo resting setup'); await h.click('Begin resting recording'); await h.advance(10500);
  for (const id of ['wrist-up', 'wrist-down']) { await h.settle(() => h.renderer.root.findAllByType('darkselect-fixture').find(n => n.props.label === 'Gesture').props.onChange(id)); for (let i = 0; i < 6; i++) { if (condition === 'button') await h.click('Capture Space'); await h.advance(6500); } }
  await h.advance(3000); await h.whenSaved();

  // ---- training-capture timing, as saved by the server ----
  const samples = files(path.join(h.data, 'sessions', h.p.id), 'samples');
  assert.equal(samples.length, 12);
  for (const s of samples) {
    const ct = s.captureTiming; assert.equal(ct.mode, condition); assert.equal(ct.triggeredAt, s.triggeredAt); assert.equal(ct.recordingStartedAt, s.recordingStartedAt); assert.equal(ct.recordingEndedAt, s.recordingEndedAt);
    if (condition === 'button') {
      assert.equal(ct.countdownScheduledEndAt - ct.buttonPressedAt, ct.countdownMs, 'scheduled end = press + configured countdown');
      assert.ok(ct.buttonPressedAt <= ct.countdownStartedAt && ct.countdownStartedAt <= ct.countdownEndedAt && ct.countdownEndedAt <= ct.triggerRequestedAt);
      assert.ok(ct.countdownEndedAt >= ct.countdownScheduledEndAt, 'observed countdown end is never before its scheduled end (any lag is visible, not hidden)');
      assert.equal(ct.thresholdOnsetAt, null);
    } else {
      assert.equal(ct.buttonPressedAt, null); assert.equal(ct.countdownEndedAt, null);
      assert.equal(ct.thresholdOnsetAt, s.firstCrossingAt); assert.equal(ct.thresholdTriggerAt, s.triggeredAt); assert.ok(ct.thresholdTriggerAt - ct.thresholdOnsetAt >= 100, 'existing 100 ms confirmation hold is visible in the data');
    }
  }

  await h.click('Review captures'); await h.advance(3000); await h.click('Train model'); await h.advance(1500); await h.whenSaved();
  await h.click('Play');
  const game = h.renderer.root.findByType('gamescreen-fixture').props;
  const runId = 'synthetic-official-' + condition, startedAt = Date.now();

  // ---- the server is unreachable while the run is produced: it must stay in the durable queue, intact ----
  const real = globalThis.fetch; let offline = true;
  globalThis.fetch = async (url, init) => { if (offline && /\/api\/study\/collection/.test(String(url))) throw new Error('offline (synthetic)'); return real(url, init); };
  t.after(() => { globalThis.fetch = real; });
  await h.emitGame({ protocolVersion: game.protocolVersion, expectedTrialCount: 10, officialSequence: game.officialSequence, runOwner: game.runOwner, condition, runKind: 'official', runId, startedAt, endedAt: startedAt + 26000, completionStatus: 'complete', gameScore: 0, difficulty: 'standard', obstacleSuccess: false,
    outcomes: game.officialSequence.map((g, i) => ({ trialIndex: i + 1, attemptId: `${runId}:${i + 1}`, expectedGestureId: g, expectedGestureName: names[g], result: 'unknown', predictedGestureId: null, predictedGestureName: null, cueAt: startedAt + i * 2500, recordingStartedAt: startedAt + i * 2500, recordingEndedAt: startedAt + i * 2500 + 2000, inferenceStartedAt: startedAt + i * 2500 + 2000, inferenceEndedAt: startedAt + i * 2500 + 2001, sampleCount: 40 })) });
  await h.advance(500);
  const queued = JSON.parse(localStorage.getItem('emg-collection-queue') ?? '[]').filter(q => q.item.kind === 'run');
  assert.equal(queued.length, 1, 'run is durably queued while offline');
  const queuedRun = queued[0].item.record;
  assert.equal(queuedRun.outcomes.length, 10); assert.ok(queuedRun.outcomes.every(o => o.evaluationWindow.points.length === 40 && o.diagnostics));
  assert.equal(queuedRun.instrumentation.classifier.k, 3, 'classifier configuration comes from the real model module');
  assert.equal(queuedRun.instrumentation.classifier.maxNearestDistance, 5.2);
  assert.equal(queuedRun.instrumentation.preprocessing.featureWindowMs, 75);
  assert.equal(files(path.join(h.data, 'sessions'), 'runs').length, 0, 'nothing reached the server while offline');
  const before = JSON.stringify(queuedRun);

  // ---- fresh module (a browser reload) with the server still down, then recovery ----
  await h.reload();
  const stillQueued = JSON.parse(localStorage.getItem('emg-collection-queue') ?? '[]').filter(q => q.item.kind === 'run');
  assert.equal(JSON.stringify(stillQueued[0].item.record), before, 'queued run survives reload byte-for-byte');
  offline = false; await h.advance(20000); await h.whenSaved();
  assert.deepEqual(JSON.parse(localStorage.getItem('emg-collection-queue') ?? '[]'), [], text(h.renderer.toJSON()));

  const saved = files(path.join(h.data, 'sessions'), 'runs').find(r => r.id === runId);
  assert.ok(saved, 'run reached the server after recovery');
  assert.deepEqual(saved.outcomes.map(o => o.evaluationWindow), queuedRun.outcomes.map(o => o.evaluationWindow), 'windows identical after ACK');
  assert.deepEqual(saved.instrumentation, queuedRun.instrumentation);
  assert.equal(saved.evaluationHashes.length, 10);
  const zip = await h.call('GET', `/export/${h.experiment.id}/collection`, {}, true);
  assert.equal(zip.status, 200);
  assert.ok(zip.buffer.includes(Buffer.from('"evaluationWindow"')), 'export lineage carries the windows');
});
