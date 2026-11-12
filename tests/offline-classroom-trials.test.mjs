// Trial-level flattening for the offline combiner. Synthetic exports (hand-built, SYNTHETIC ids only) cover failure cases;
// REAL-FORMAT exports come from the real dispatcher run against disposable stores. No participant records are used.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { zipStore } from '../server/zip-store.mjs';
import { dispatchStudyRequest } from '../server/study-api.mjs';
import { practiceFixture, postPractice, prepareMeasured } from './support/classroom-backend-fixture.mjs';
import { instrumentRun } from './support/classroom-instrumentation-fixture.mjs';

const cli = new URL('../scripts/combine-classroom-exports.mjs', import.meta.url).pathname;
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'SYNTHETIC trials '));
const run = (out, files) => spawnSync(process.execPath, [cli, '--out', out, ...files], { encoding: 'utf8' });
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const csvRows = f => { const t = fs.readFileSync(f, 'utf8').trim().split('\r\n'); return t.length - 1; };

// ---------- synthetic builders ----------
const NAMES = { 'wrist-up': 'Wrist up', 'wrist-down': 'Wrist down' };
function classroomFor(device, over = {}) {
  return { schemaVersion: 1, deviceId: device, classroomId: 'SYNTHETIC-class', classroomSessionId: 'SYNTHETIC-meeting', assignedCondition: 'button', configurationId: `cfg-${device}`, configurationDigest: `digest-${device}`, setupFingerprint: 'synthetic-common', counts: { practiceExamplesPerGesture: 2, practiceGameTrials: 6, measuredExamplesPerGesture: 6, measuredGameTrials: 2 }, captureDurationMs: 2000, introductionUrl: null, ...over };
}
function outcomes(runId, seq, results) {
  return seq.map((g, i) => ({ trialIndex: i + 1, attemptId: `${runId}:${i + 1}`, expectedGestureId: g, expectedGestureName: NAMES[g], result: results[i], predictedGestureId: results[i] === 'correct' ? g : results[i] === 'wrong' ? (g === 'wrist-up' ? 'wrist-down' : 'wrist-up') : null, predictedGestureName: null, cueAt: 1000 + i * 3000, recordingStartedAt: 1000 + i * 3000, recordingEndedAt: 3000 + i * 3000, inferenceStartedAt: 3000 + i * 3000, inferenceEndedAt: 3001 + i * 3000, sampleCount: 40 }));
}
function makeExport({ device = 'SYNTHETIC-dev-A', n = 1, classroom = {}, people = [['SYNTHETIC-P1', 'SYN-run-1', ['correct', 'wrong']]], practice = [], mutate } = {}) {
  const cls = classroomFor(device, classroom), runs = [], practiceRecs = [], participants = [];
  for (const [pid, runId, results, extra] of people) {
    const sessionId = `sess-${pid}`, seq = ['wrist-up', 'wrist-down'].slice(0, results.length);
    runs.push({ runKind: 'official', completionStatus: 'complete', runId, id: runId, startedAt: 1000, endedAt: 9000, generation: 1, signalSource: 'mock', streamReady: true, evidenceKind: 'synthetic-test', officialSequence: seq, classroom: cls, purpose: 'measured', protocolVersion: 'classroom-between-subject-v1', participantId: pid, experimentId: 'SYN-EXP', expectedTrialCount: results.length, runOwner: { participantId: pid, experimentId: 'SYN-EXP', sessionId, generation: 1, round: 1, condition: cls.assignedCondition, modelRevisionId: 'm1', purpose: 'measured', configurationDigest: cls.configurationDigest, deviceId: device, classroomId: cls.classroomId, classroomSessionId: cls.classroomSessionId }, sessionId, round: 1, recordedAt: 9000, condition: cls.assignedCondition, difficulty: 'easy', isTestParticipant: true, gameScore: 0, modelRevisionId: 'm1', obstacleSuccess: false, outcomes: outcomes(runId, seq, results), ...extra });
    participants.push({ participantId: pid, deviceId: device, classroomId: cls.classroomId, classroomSessionId: cls.classroomSessionId, assignedCondition: cls.assignedCondition, configurationId: cls.configurationId, configurationDigest: cls.configurationDigest, setupFingerprint: cls.setupFingerprint, rounds: [{ round: 1, generation: 1, sessionId, condition: cls.assignedCondition, classroom: cls, practice: { status: 'skipped' }, practiceSequence: [], lock: null, completedAt: 9000 }] });
  }
  for (const [pid, gameId, results] of practice) {
    const seq = ['wrist-up', 'wrist-down', 'wrist-up', 'wrist-down', 'wrist-up', 'wrist-down'];
    practiceRecs.push({ id: gameId, kind: 'game', participantId: pid, experimentId: 'SYN-EXP', sessionId: `sess-${pid}`, generation: 1, condition: cls.assignedCondition, round: 1, classroom: cls, purpose: 'practice', runId: gameId, runKind: 'practice', completionStatus: 'complete', expectedTrialCount: 6, trialSequence: seq, startedAt: 1000, endedAt: 20000, outcomes: outcomes(gameId, seq, results) });
  }
  const lineage = { schemaVersion: 1, participants: [], samples: [], training: [], runs, practice: practiceRecs };
  if (mutate) mutate({ lineage, cls, participants });
  const lineageBytes = Buffer.from(JSON.stringify(lineage));
  const runsCsv = Buffer.from('run_id,participant_id\r\n' + runs.map(r => `${r.runId},${r.participantId}`).join('\r\n') + '\r\n');
  const attemptsCsv = Buffer.from('run_id,attempt_id\r\n' + runs.flatMap(r => r.outcomes.map(o => `${r.runId},${o.attemptId}`)).join('\r\n') + '\r\n');
  const manifest = { schemaVersion: 1, exportId: uuid(n), exportedAt: '2026-11-11T00:00:00Z', device: { deviceId: device, label: 'SYNTHETIC' }, classrooms: [{ protocolVersion: 'classroom-between-subject-v1', experimentId: 'SYN-EXP', ...cls }], participants, files: [{ name: 'classroom-lineage.json', bytes: lineageBytes.length, sha256: sha(lineageBytes) }, { name: 'runs.csv', bytes: runsCsv.length, sha256: sha(runsCsv) }, { name: 'attempts.csv', bytes: attemptsCsv.length, sha256: sha(attemptsCsv) }] };
  return { manifest, lineageBytes, lineage, extras: [{ name: 'runs.csv', data: runsCsv }, { name: 'attempts.csv', data: attemptsCsv }] };
}
function writeZip(dir, name, { manifest, lineageBytes, extras = [] }, { omitLineage = false, manifestEdit } = {}) {
  const m = manifestEdit ? manifestEdit(structuredClone(manifest)) : manifest;
  const entries = [{ name: 'classroom-export-manifest.json', data: JSON.stringify(m) }];
  if (!omitLineage) entries.push({ name: 'classroom-lineage.json', data: lineageBytes }, ...extras);
  const buf = zipStore(entries), file = path.join(dir, name); fs.writeFileSync(file, buf); return { file, buf };
}
const refuse = (dir, files, pattern) => { const out = path.join(dir, 'out'); const r = run(out, files); assert.notEqual(r.status, 0, 'must refuse'); assert.match(r.stderr, pattern); assert.equal(fs.existsSync(out), false, 'no partial output'); };

// ---------- flattening content ----------
test('two Surfaces/participants: every outcome becomes one trial row with identity, condition, target, prediction, correctness and timing', () => {
  const d = tmp();
  const srcA = makeExport({ device: 'SYNTHETIC-dev-A', n: 1, people: [['SYNTHETIC-P1', 'SYN-run-1', ['correct', 'wrong']], ['SYNTHETIC-P2', 'SYN-run-2', ['unknown', 'correct']]], practice: [['SYNTHETIC-P1', 'SYN-prac-1', ['correct', 'correct', 'wrong', 'unknown', 'correct', 'correct']]] });
  const a = writeZip(d, 'a.zip', srcA);
  const b = writeZip(d, 'b.zip', makeExport({ device: 'SYNTHETIC-dev-B', n: 2, classroom: { assignedCondition: 'button' }, people: [['SYNTHETIC-P1', 'SYN-run-1', ['wrong', 'wrong']]] }));
  const out = path.join(d, 'out'); const r = run(out, [a.file, b.file]); assert.equal(r.status, 0, r.stderr);
  const trials = readJson(path.join(out, 'trials.json'));
  assert.equal(trials.length, 4 + 2 + 6, 'measured 2+2+2, practice 6');
  assert.equal(csvRows(path.join(out, 'trials.csv')), trials.length, 'CSV row count equals JSON');
  assert.equal(new Set(trials.map(t => t.identity)).size, trials.length, 'unique identities');
  const t = trials.find(x => x.deviceId === 'SYNTHETIC-dev-A' && x.participantId === 'SYNTHETIC-P1' && x.purpose === 'measured' && x.trialIndex === 2);
  for (const [k, v] of Object.entries({ classroomId: 'SYNTHETIC-class', classroomSessionId: 'SYNTHETIC-meeting', assignedCondition: 'button', condition: 'button', sessionId: 'sess-SYNTHETIC-P1', round: 1, generation: 1, runId: 'SYN-run-1', runKind: 'official', expectedGestureId: 'wrist-down', predictedGestureId: 'wrist-up', result: 'wrong', correct: false, cueAt: 4000, recordingStartedAt: 4000, recordingEndedAt: 6000, inferenceStartedAt: 6000, inferenceEndedAt: 6001, sampleCount: 40, setupFingerprint: 'synthetic-common' })) assert.deepEqual(t[k], v, k);
  assert.deepEqual(t.rawOutcome, srcA.lineage.runs[0].outcomes[1], 'raw source outcome preserved verbatim in JSON');
  const practice = trials.filter(x => x.purpose === 'practice');
  assert.equal(practice.length, 6); assert.ok(practice.every(x => x.runKind === 'practice' && x.participantId === 'SYNTHETIC-P1'), 'practice trials are labelled, never mixed with measured');
  assert.equal(readJson(path.join(out, 'combined-manifest.json')).counts.trials, trials.length);
});

test('a re-export of the same device (same trials, new exportId) adds no duplicate rows; provenance lists both exports', () => {
  const d = tmp(), mk = n => writeZip(d, `e${n}.zip`, makeExport({ n }));
  const out = path.join(d, 'out'); const r = run(out, [mk(1).file, mk(2).file]); assert.equal(r.status, 0, r.stderr);
  const trials = readJson(path.join(out, 'trials.json')); assert.equal(trials.length, 2);
  assert.deepEqual(trials[0].provenance.map(x => x.exportId).sort(), [uuid(1), uuid(2)]);
  assert.equal(readJson(path.join(out, 'participants.json')).length, 1, 'participants deduplicated the same way');
});

test('same trial identity with a different result in another export is a conflict, not a merge', () => {
  const d = tmp();
  const a = writeZip(d, 'a.zip', makeExport({ n: 1 })), b = writeZip(d, 'b.zip', makeExport({ n: 2, people: [['SYNTHETIC-P1', 'SYN-run-1', ['wrong', 'wrong']]] }));
  refuse(d, [a.file, b.file], /conflict/i);
});

const bad = [
  ['trial index gap', x => { x.lineage.runs[0].outcomes[1].trialIndex = 3; }, /trialIndex/],
  ['attemptId not runId:index', x => { x.lineage.runs[0].outcomes[0].attemptId = 'other:1'; }, /attemptId/],
  ['unknown result value', x => { x.lineage.runs[0].outcomes[0].result = 'maybe'; }, /result/],
  ['complete run with wrong number of outcomes', x => { x.lineage.runs[0].expectedTrialCount = 5; }, /expectedTrialCount|outcomes/],
  ['run for a participant absent from the manifest', x => { x.lineage.runs[0].participantId = 'SYNTHETIC-GHOST'; x.lineage.runs[0].runOwner.participantId = 'SYNTHETIC-GHOST'; }, /participant/i],
  ['run classroom device differs from the exporting device', x => { x.lineage.runs[0].classroom = { ...x.lineage.runs[0].classroom, deviceId: 'SYNTHETIC-other' }; }, /device/i],
  ['run condition differs from the classroom assignment', x => { x.lineage.runs[0].condition = 'threshold'; }, /condition/i],
  ['run session matches no manifest round', x => { x.lineage.runs[0].sessionId = 'sess-unknown'; }, /session|round/i],
  ['practice outcome with wrong purpose label', x => { x.lineage.practice = []; x.lineage.runs[0].purpose = 'practice'; }, /purpose/i],
  ['unsupported lineage schema version', x => { x.lineage.schemaVersion = 2; }, /schema/i],
];
for (const [name, mutate, pattern] of bad) test(`refuses (writes nothing): ${name}`, () => {
  const d = tmp(); const a = writeZip(d, 'a.zip', makeExport({ n: 1, mutate }));
  refuse(d, [a.file], pattern);
});

test('refuses a lineage that does not match its manifest hash (corruption/tampering)', () => {
  const d = tmp(), e = makeExport({ n: 1 }); e.lineageBytes = Buffer.concat([e.lineageBytes, Buffer.from(' ')]);
  refuse(d, [writeZip(d, 'a.zip', e).file], /hash|sha256|corrupt/i);
});
test('refuses an export that lists participants but has no lineage entry', () => {
  const d = tmp(); refuse(d, [writeZip(d, 'a.zip', makeExport({ n: 1 }), { omitLineage: true }).file], /lineage/i);
});
test('refuses unsupported manifest schema', () => {
  const d = tmp(); refuse(d, [writeZip(d, 'a.zip', makeExport({ n: 1 }), { manifestEdit: m => { m.schemaVersion = 9; return m; } }).file], /schema/i);
});
test('an incomplete run keeps its recorded trials and is labelled incomplete (not dropped, not padded)', () => {
  const d = tmp();
  const a = writeZip(d, 'a.zip', makeExport({ n: 1, mutate: x => { const r = x.lineage.runs[0]; r.completionStatus = 'incomplete'; r.expectedTrialCount = 4; r.outcomes = r.outcomes.slice(0, 1); } }));
  const out = path.join(d, 'out'); assert.equal(run(out, [a.file]).status, 0);
  const t = readJson(path.join(out, 'trials.json')); assert.equal(t.length, 1); assert.equal(t[0].runCompletionStatus, 'incomplete'); assert.equal(t[0].expectedTrialCount, 4);
});

test('output is reproducible byte-for-byte regardless of input order, and inputs are never modified', () => {
  const d = tmp();
  const a = writeZip(d, 'a.zip', makeExport({ device: 'SYNTHETIC-dev-A', n: 1, people: [['SYNTHETIC-P1', 'SYN-run-1', ['correct', 'wrong']], ['SYNTHETIC-P2', 'SYN-run-2', ['unknown', 'correct']]] }));
  const b = writeZip(d, 'b.zip', makeExport({ device: 'SYNTHETIC-dev-B', n: 2, people: [['SYNTHETIC-P1', 'SYN-run-1', ['wrong', 'wrong']]] }));
  const o1 = path.join(d, 'o1'), o2 = path.join(d, 'o2');
  assert.equal(run(o1, [a.file, b.file]).status, 0); assert.equal(run(o2, [b.file, a.file]).status, 0);
  const tree = root => Object.fromEntries(fs.readdirSync(root, { recursive: true }).filter(f => fs.statSync(path.join(root, f)).isFile()).sort().map(f => [f, sha(fs.readFileSync(path.join(root, f)))]));
  const t1 = tree(o1), t2 = tree(o2);
  for (const f of ['trials.json', 'trials.csv', 'participants.json', 'rounds.json']) assert.equal(t1[f], t2[f], `${f} identical for either input order`);
  const strip = tr => Object.fromEntries(Object.entries(tr).filter(([k]) => k !== 'combined-manifest.json'));
  assert.deepEqual(strip(t1), strip(t2));
  assert.equal(sha(fs.readFileSync(a.file)), sha(a.buf)); assert.equal(sha(fs.readFileSync(b.file)), sha(b.buf));
  for (const e of readJson(path.join(o1, 'combined-manifest.json')).exports) assert.equal(sha(fs.readFileSync(path.join(o1, e.snapshot))), e.sha256);
});

// ---------- REAL-FORMAT exports from the real dispatcher: two independent stores, several participants ----------
process.env.EMG_ADMIN_PIN = 'classroom-test-only';
async function realStore(root, label, condition, nParticipants, { practiceGame = false } = {}) {
  const call = (method, url, body = {}, admin = true) => { const u = new URL(url, 'http://local'); return dispatchStudyRequest(root, { method, pathname: u.pathname, searchParams: u.searchParams, headers: admin ? { 'x-admin-pin': process.env.EMG_ADMIN_PIN } : {}, body }); };
  await call('PATCH', '/device', { label });
  const e = (await call('POST', '/experiments', { name: 'Real-format ' + label, protocolVersion: 'classroom-between-subject-v1', classroomId: 'REAL-CLASS', classroomSessionId: 'REAL-MEETING', assignedCondition: condition, capturesMin: 1, capturesMax: 1, obstacleCount: 2 })).body;
  const ps = (await call('POST', '/participants/generate', { experimentId: e.id, count: nParticipants, isTestParticipant: true })).body.participants;
  const expected = [];
  for (const [i, p] of ps.entries()) {
    const j = (await call('POST', '/join', { id: p.id })).body, c = (...a) => call(...a);
    if (practiceGame && i === 0) {
      // genuinely play the practice path through the real server, then the measured path
      const f = practiceFixture(j);
      for (const x of [f.rest, ...f.captures, f.training, f.game, f.completed]) await postPractice(c, j, x);
      expected.push({ id: p.id, kind: 'practice', n: f.game.outcomes.length, runId: f.game.id });
      const m = await prepareMeasured(c, j, { skip: false });
      m.run.outcomes[0].result = 'correct'; m.run.outcomes[0].predictedGestureId = m.run.outcomes[0].expectedGestureId; instrumentRun(m.run);
      await m.ok('POST', '/collection', { id: p.id, items: [{ kind: 'run', record: m.run }, { kind: 'checkpoint', record: { ...m.scope, stage: 'results', trials: m.trials } }] }); await m.ok('POST', '/progress', { id: p.id, ...m.scope, trials: m.trials });
      expected.push({ id: p.id, kind: 'measured', n: m.run.outcomes.length, runId: m.run.runId, run: m.run });
    } else {
      const m = await prepareMeasured(c, j);
      m.run.outcomes[0].result = 'correct'; m.run.outcomes[0].predictedGestureId = m.run.outcomes[0].expectedGestureId;
      m.run.outcomes[1].result = 'wrong'; m.run.outcomes[1].predictedGestureId = m.run.outcomes[1].expectedGestureId === 'wrist-up' ? 'wrist-down' : 'wrist-up'; instrumentRun(m.run);
      await m.ok('POST', '/collection', { id: p.id, items: [{ kind: 'run', record: m.run }, { kind: 'checkpoint', record: { ...m.scope, stage: 'results', trials: m.trials } }] }); await m.ok('POST', '/progress', { id: p.id, ...m.scope, trials: m.trials });
      expected.push({ id: p.id, kind: 'measured', n: m.run.outcomes.length, runId: m.run.runId, run: m.run });
    }
  }
  const zip = await call('GET', `/export/${e.id}/collection`); assert.equal(zip.status, 200, JSON.stringify(zip.body));
  const device = (await call('GET', '/device')).body.device;
  return { zip: zip.buffer, expected, device };
}

test('REAL-format exports from two independent Surfaces (several participants, practice+measured) flatten exactly', async () => {
  const d = tmp(), rootA = path.join(d, 'sa'), rootB = path.join(d, 'sb'); fs.mkdirSync(rootA); fs.mkdirSync(rootB);
  const A = await realStore(rootA, 'surface-a', 'threshold', 2, { practiceGame: true }), B = await realStore(rootB, 'surface-b', 'threshold', 2);
  const fa = path.join(d, 'a.zip'), fb = path.join(d, 'b.zip'); fs.writeFileSync(fa, A.zip); fs.writeFileSync(fb, B.zip);
  const out = path.join(d, 'out'); const r = run(out, [fa, fb]); assert.equal(r.status, 0, r.stderr);
  const trials = readJson(path.join(out, 'trials.json'));
  const want = [...A.expected.map(x => ({ ...x, dev: A.device.deviceId })), ...B.expected.map(x => ({ ...x, dev: B.device.deviceId }))];
  assert.equal(trials.length, want.reduce((n, x) => n + x.n, 0), 'every outcome from every real export is present exactly once');
  assert.equal(csvRows(path.join(out, 'trials.csv')), trials.length);
  for (const w of want) {
    const rows = trials.filter(t => t.deviceId === w.dev && t.participantId === w.id && t.runId === w.runId);
    assert.equal(rows.length, w.n, `${w.kind} ${w.id}`);
    assert.ok(rows.every(t => t.purpose === w.kind && t.classroomId === 'REAL-CLASS' && t.assignedCondition === 'threshold' && t.condition === 'threshold'));
    assert.deepEqual(rows.map(t => t.trialIndex).sort((x, y) => x - y), rows.map((_, i) => i + 1));
    if (w.run) for (const [i, o] of w.run.outcomes.entries()) { const t = rows.find(x => x.trialIndex === i + 1); assert.equal(t.expectedGestureId, o.expectedGestureId); assert.equal(t.predictedGestureId ?? null, o.predictedGestureId ?? null); assert.equal(t.result, o.result); assert.equal(t.correct, o.result === 'correct'); }
  }
  assert.notEqual(A.device.deviceId, B.device.deviceId);
  assert.equal(new Set(trials.map(t => t.identity)).size, trials.length);
  const out2 = path.join(d, 'out-reversed'); assert.equal(run(out2, [fb, fa]).status, 0);
  for (const f of ['trials.json', 'trials.csv', 'participants.json', 'rounds.json', 'combined-manifest.json']) assert.equal(sha(fs.readFileSync(path.join(out, f))), sha(fs.readFileSync(path.join(out2, f))), `${f}: real-format output reproducible for either input order`);
  assert.deepEqual(readJson(path.join(out, 'combined-manifest.json')).counts, { participants: 4, rounds: 4, trials: 14, measuredTrials: 8, practiceTrials: 6, trialsWithEvidence: 14, trialsWithoutEvidence: 0, evaluationWindowSamples: 560, trainingCaptures: 12 });
  assert.equal(sha(fs.readFileSync(fa)), sha(A.zip)); assert.equal(sha(fs.readFileSync(fb)), sha(B.zip));
});

test('refuses when a listed member is altered even if the lineage itself is intact', () => {
  const d = tmp(), ex = makeExport({ n: 1 }); ex.extras[1] = { name: 'attempts.csv', data: Buffer.concat([ex.extras[1].data, Buffer.from('x,SYN-ghost:9\r\n')]) };
  refuse(d, [writeZip(d, 'a.zip', ex).file], /SHA-256|mismatch|altered/i);
});
test('refuses when attempts.csv (with a matching hash) disagrees with the lineage', () => {
  const d = tmp(), ex = makeExport({ n: 1 }); const extra = Buffer.from('run_id,attempt_id\r\nSYN-run-1,SYN-run-1:1\r\nSYN-run-1,SYN-run-1:2\r\nSYN-run-1,SYN-run-1:3\r\n');
  ex.extras[1] = { name: 'attempts.csv', data: extra }; ex.manifest.files[2] = { name: 'attempts.csv', bytes: extra.length, sha256: sha(extra) };
  refuse(d, [writeZip(d, 'a.zip', ex).file], /attempts\.csv.*disagree|disagree.*attempts\.csv/i);
});
