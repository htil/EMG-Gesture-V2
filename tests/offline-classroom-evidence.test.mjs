// Combiner coverage for evaluation instrumentation. Exports come from the REAL dispatcher (disposable stores,
// SYNTHETIC data); failure cases tamper those real exports and repair the outer ZIP hashes so only the inner
// relationship under test is wrong.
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

process.env.EMG_ADMIN_PIN = 'classroom-test-only';
const cli = new URL('../scripts/combine-classroom-exports.mjs', import.meta.url).pathname;
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'SYNTHETIC evidence '));
const run = (out, files) => spawnSync(process.execPath, [cli, '--out', out, ...files], { encoding: 'utf8' });
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const csvRows = f => { const rows = []; let row = [], cell = '', q = false; const t = fs.readFileSync(f, 'utf8'); for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\r') { /* skip */ } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c; } const [head, ...body] = rows; return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };

function unzip(buf) { const m = new Map(); for (let at = 0; buf.readUInt32LE(at) === 0x04034b50;) { const size = buf.readUInt32LE(at + 18), n = buf.readUInt16LE(at + 26), x = buf.readUInt16LE(at + 28), st = at + 30 + n + x; m.set(buf.subarray(at + 30, at + 30 + n).toString(), buf.subarray(st, st + size)); at = st + size; } return m; }
/** Rewrite an export with a modified lineage, keeping the manifest's own hash list truthful so only the inner fault remains. */
function tamper(buf, edit, { manifestEdit } = {}) {
  const entries = unzip(buf); const lineage = JSON.parse(entries.get('classroom-lineage.json')); edit(lineage);
  const bytes = Buffer.from(JSON.stringify(lineage)); entries.set('classroom-lineage.json', bytes);
  const manifest = JSON.parse(entries.get('classroom-export-manifest.json'));
  const f = manifest.files.find(x => x.name === 'classroom-lineage.json'); f.bytes = bytes.length; f.sha256 = sha(bytes);
  if (manifestEdit) manifestEdit(manifest);
  entries.set('classroom-export-manifest.json', Buffer.from(JSON.stringify(manifest)));
  return zipStore([...entries].map(([name, data]) => ({ name, data })));
}

async function realStore(root, label, condition, count, { practiceGame = false } = {}) {
  const call = (method, url, body = {}, admin = true) => { const u = new URL(url, 'http://local'); return dispatchStudyRequest(root, { method, pathname: u.pathname, searchParams: u.searchParams, headers: admin ? { 'x-admin-pin': process.env.EMG_ADMIN_PIN } : {}, body }); };
  await call('PATCH', '/device', { label });
  const e = (await call('POST', '/experiments', { name: 'Evidence ' + label, protocolVersion: 'classroom-between-subject-v1', classroomId: 'EV-CLASS', classroomSessionId: 'EV-MEETING', assignedCondition: condition, capturesMin: 1, capturesMax: 1, obstacleCount: 2 })).body;
  const ps = (await call('POST', '/participants/generate', { experimentId: e.id, count, isTestParticipant: true })).body.participants;
  for (const [i, p] of ps.entries()) {
    const j = (await call('POST', '/join', { id: p.id })).body, c = (...a) => call(...a);
    if (practiceGame && i === 0) { const f = practiceFixture(j); for (const x of [f.rest, ...f.captures, f.training, f.game, f.completed]) await postPractice(c, j, x); }
    const m = await prepareMeasured(c, j, { skip: !(practiceGame && i === 0), instrument: false });
    m.run.outcomes[0].result = 'correct'; m.run.outcomes[0].predictedGestureId = m.run.outcomes[0].expectedGestureId;
    m.run.outcomes[1].result = 'unknown'; m.run.outcomes[1].predictedGestureId = 'unknown'; m.run.outcomes[1].predictedGestureName = 'Unknown';
    instrumentRun(m.run);
    await m.ok('POST', '/collection', { id: p.id, items: [{ kind: 'run', record: m.run }, { kind: 'checkpoint', record: { ...m.scope, stage: 'results', trials: m.trials } }] });
    await m.ok('POST', '/progress', { id: p.id, ...m.scope, trials: m.trials });
  }
  const zip = await call('GET', `/export/${e.id}/collection`); assert.equal(zip.status, 200);
  return { buf: zip.buffer, device: (await call('GET', '/device')).body.device };
}
const write = (d, name, buf) => { const f = path.join(d, name); fs.writeFileSync(f, buf); return f; };
let refuseN = 0;
const refuse = (d, files, pattern) => { const out = path.join(d, 'refuse-out-' + (++refuseN)); const r = run(out, files); assert.notEqual(r.status, 0, 'must refuse'); assert.match(r.stderr, pattern); assert.equal(fs.existsSync(out), false, 'no partial output'); };
let cache;
const stores = async () => cache ??= (async () => { const d = tmp(); const a = path.join(d, 'a'), b = path.join(d, 'b'); fs.mkdirSync(a); fs.mkdirSync(b); return { d, A: await realStore(a, 'surface-a', 'threshold', 2, { practiceGame: true }), B: await realStore(b, 'surface-b', 'threshold', 1) }; })();

test('combined trials carry windows, diagnostics, classifier configuration and software identity; raw windows stay reachable', async () => {
  const { d, A, B } = await stores(), fa = write(d, 'a.zip', A.buf), fb = write(d, 'b.zip', B.buf), out = path.join(d, 'out1');
  const r = run(out, [fa, fb]); assert.equal(r.status, 0, r.stderr);
  const trials = readJson(path.join(out, 'trials.json')), csv = csvRows(path.join(out, 'trials.csv'));
  assert.equal(trials.length, 2 + 6 + 2 + 2, 'A: 2 participants measured(2+2) + practice 6; B: 2');
  assert.ok(trials.every(t => t.evidence === 'present'));
  const src = unzip(A.buf), lineage = JSON.parse(src.get('classroom-lineage.json'));
  for (const t of trials.filter(x => x.deviceId === A.device.deviceId && x.purpose === 'measured')) {
    const srcRun = lineage.runs.find(x => x.runId === t.runId), o = srcRun.outcomes[t.trialIndex - 1];
    assert.deepEqual(t.rawOutcome.evaluationWindow, o.evaluationWindow, 'raw 2 s samples preserved verbatim in trials.json');
    assert.equal(t.windowSha256, srcRun.evaluationHashes[t.trialIndex - 1].pointsSha256);
    assert.equal(t.windowSampleCount, o.evaluationWindow.points.length); assert.equal(t.windowFirstSampleAfterCueMs, o.evaluationWindow.startedAt - o.cueAt);
    assert.equal(t.dxConfidence, o.diagnostics.confidence); assert.equal(t.dxSupportMargin, 42.1); assert.deepEqual(t.dxNeighborDistances, [1.2345, 1.9, 2.4]);
    assert.equal(t.classifierK, 3); assert.equal(t.maxNearestDistance, 5.2); assert.equal(t.clientCommit.length, 40);
    assert.equal(t.serverCommit, JSON.parse(src.get('classroom-export-manifest.json')).software.server.commit);
  }
  assert.equal(t0(trials, 'unknown').dxAbstained, true); assert.equal(t0(trials, 'correct').dxAbstained, false);
  const c = csv.find(x => x.result === 'correct'); assert.match(c.dxNeighborDistances, /1\.2345/); assert.ok(c.windowSha256.length === 64);
  assert.ok(!('rawOutcome' in csv[0]), 'CSV stays flat; raw lives in JSON and evaluation-windows.csv');
  const windows = csvRows(path.join(out, 'evaluation-windows.csv'));
  assert.equal(windows.length, trials.reduce((n, t) => n + t.windowSampleCount, 0), 'one row per archived sample');
  const w0 = windows[0]; assert.ok(['identity', 'deviceId', 'participantId', 'purpose', 'runId', 'trialIndex', 'sampleIndex', 'time', 'raw', 'msFromCue', 'msFromWindowStart'].every(k => k in w0));
  assert.ok(windows.every(w => Number(w.msFromWindowStart) >= 0 && Number(w.msFromWindowStart) < 2000));
  const counts = readJson(path.join(out, 'combined-manifest.json')).counts;
  assert.equal(counts.trialsWithEvidence, trials.length); assert.equal(counts.trialsWithoutEvidence, 0); assert.equal(counts.evaluationWindowSamples, windows.length);
});
const t0 = (trials, result) => trials.find(t => t.result === result && t.purpose === 'measured');

test('training-captures.csv flattens measured and practice capture timing with onset/press offsets', async () => {
  const { d, A, B } = await stores(), out = path.join(d, 'out2');
  assert.equal(run(out, [write(d, 'a.zip', A.buf), write(d, 'b.zip', B.buf)]).status, 0);
  const rows = csvRows(path.join(out, 'training-captures.csv'));
  assert.equal(rows.filter(r => r.purpose === 'measured').length, 2 * 2 + 2, 'each measured participant keeps 2 examples');
  assert.equal(rows.filter(r => r.purpose === 'practice').length, 4);
  for (const r of rows) { assert.equal(r.mode, 'threshold'); assert.equal(Number(r.triggerMinusOnsetMs), r.purpose === 'measured' ? 100 : 200); assert.equal(r.buttonPressedAt, ''); assert.equal(r.recordingEndedAt - r.recordingStartedAt, 2000); assert.ok(r.calibrationThreshold !== undefined); }
  assert.ok(rows.filter(r => r.purpose === 'measured').every(r => r.inOfficialModel === 'true'));
  assert.equal(new Set(rows.map(r => r.identity)).size, rows.length);
});

test('output is reproducible for either input order, windows included; originals are untouched', async () => {
  const { d, A, B } = await stores(), fa = write(d, 'ra.zip', A.buf), fb = write(d, 'rb.zip', B.buf);
  const o1 = path.join(d, 'r1'), o2 = path.join(d, 'r2'); assert.equal(run(o1, [fa, fb]).status, 0); assert.equal(run(o2, [fb, fa]).status, 0);
  for (const f of ['trials.json', 'trials.csv', 'evaluation-windows.csv', 'training-captures.csv', 'participants.json', 'combined-manifest.json']) assert.equal(sha(fs.readFileSync(path.join(o1, f))), sha(fs.readFileSync(path.join(o2, f))), f);
  assert.equal(sha(fs.readFileSync(fa)), sha(A.buf)); assert.equal(sha(fs.readFileSync(fb)), sha(B.buf));
});

test('a re-export of the same store adds no duplicate trials or window rows', async () => {
  const { d, A } = await stores(), a2 = tamper(A.buf, () => {}, { manifestEdit: m => { m.exportId = '00000000-0000-4000-8000-0000000000aa'; } });
  const out = path.join(d, 'out3'); assert.equal(run(out, [write(d, 'x1.zip', A.buf), write(d, 'x2.zip', a2)]).status, 0);
  const single = path.join(d, 'out3s'); assert.equal(run(single, [write(d, 'x3.zip', A.buf)]).status, 0);
  assert.equal(readJson(path.join(out, 'trials.json')).length, readJson(path.join(single, 'trials.json')).length);
  assert.equal(csvRows(path.join(out, 'evaluation-windows.csv')).length, csvRows(path.join(single, 'evaluation-windows.csv')).length);
  assert.deepEqual(readJson(path.join(out, 'trials.json'))[0].provenance.length, 2);
});

const faults = [
  ['an archived sample was altered (hash list no longer matches)', l => { l.runs[0].outcomes[0].evaluationWindow.points[5].raw += 0.5; }, /sha|hash|altered/i],
  ['the server hash list was removed', l => { delete l.runs[0].evaluationHashes; }, /evaluationHashes|hash/i],
  ['a predicted trial lost its window', l => { l.runs[0].outcomes[1].evaluationWindow = null; }, /window/i],
  ['window sample count disagrees with its points', l => { l.runs[0].outcomes[0].evaluationWindow.sampleCount += 1; }, /sampleCount|count/i],
  ['window is not 2000 ms', l => { l.runs[0].outcomes[0].evaluationWindow.endedAt += 1; }, /2000|window/i],
  ['window sample outside the window', l => { const w = l.runs[0].outcomes[0].evaluationWindow; w.points[w.points.length - 1].time = w.endedAt + 5; }, /window|outside|order/i],
  ['unsupported instrumentation schema', l => { l.runs[0].instrumentation.schemaVersion = 2; }, /instrumentation.*schema|schema.*instrumentation/i],
  ['diagnostics contradict the outcome', l => { const o = l.runs[0].outcomes[0]; o.diagnostics.predictedGestureId = o.predictedGestureId === 'wrist-down' ? 'wrist-up' : 'wrist-down'; }, /diagnostic/i],
  ['instrumentation absent but windows present', l => { delete l.runs[0].instrumentation; delete l.runs[0].evaluationHashes; }, /instrumentation/i],
  ['capture timing contradicts its sample anchors', l => { l.samples[0].captureTiming.triggeredAt += 3; }, /capture ?timing|anchor/i],
  ['capture timing for the wrong condition', l => { l.samples[0].captureTiming.mode = 'button'; }, /capture ?timing|mode|condition/i],
];
for (const [name, edit, pattern] of faults) test(`refuses and writes nothing: ${name}`, async () => {
  const { d, A } = await stores(); refuse(d, [write(d, 'bad.zip', tamper(A.buf, edit))], pattern);
});

test('two exports that disagree about the same trial window are a conflict, not a merge', async () => {
  const { d, A } = await stores();
  const forged = tamper(A.buf, l => { const w = l.runs[0].outcomes[0].evaluationWindow; w.points[2].raw += 1; const h = l.runs[0].evaluationHashes[0]; h.pointsSha256 = sha(JSON.stringify(w.points.map(p => [p.time, p.raw]))); }, { manifestEdit: m => { m.exportId = '00000000-0000-4000-8000-0000000000bb'; } });
  refuse(d, [write(d, 'o.zip', A.buf), write(d, 'f.zip', forged)], /conflict/i);
});

test('an export made before instrumentation is accepted as evidence=absent, never as complete', async () => {
  const { d, A } = await stores();
  const old = tamper(A.buf, l => { for (const r of l.runs) { delete r.instrumentation; delete r.evaluationHashes; for (const o of r.outcomes) { delete o.evaluationWindow; delete o.diagnostics; } } for (const p of l.practice) { if (p.kind === 'game') { delete p.instrumentation; delete p.evaluationHashes; for (const o of p.outcomes) { delete o.evaluationWindow; delete o.diagnostics; } } } for (const s of l.samples) delete s.captureTiming; for (const p of l.practice) delete p.captureTiming; });
  const out = path.join(d, 'out-old'); const r = run(out, [write(d, 'old.zip', old)]); assert.equal(r.status, 0, r.stderr);
  const trials = readJson(path.join(out, 'trials.json')); assert.ok(trials.length > 0 && trials.every(t => t.evidence === 'absent' && t.windowSha256 === null));
  const counts = readJson(path.join(out, 'combined-manifest.json')).counts; assert.equal(counts.trialsWithEvidence, 0); assert.equal(counts.trialsWithoutEvidence, trials.length);
  assert.equal(csvRows(path.join(out, 'evaluation-windows.csv')).length, 0);
  assert.ok(csvRows(path.join(out, 'training-captures.csv')).every(r => r.timingStatus === 'absent'));
});
