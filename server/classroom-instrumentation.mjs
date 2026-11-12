// Evaluation-data instrumentation for the classroom protocol: per-trial raw 2 s windows, classifier diagnostics,
// capture timing, and software/classifier configuration. Validation is structural and internal-consistency only;
// it never judges the study's design, and it never alters or drops what it is given.
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const INSTRUMENTATION_VERSION = 1;
export const EVALUATION_WINDOW_MS = 2000;
const MAX_WINDOW_POINTS = 4000;
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const finite = v => typeof v === 'number' && Number.isFinite(v);
const finiteOrNull = v => v === null || finite(v);
const obj = v => v && typeof v === 'object' && !Array.isArray(v);
const text = (v, max = 200) => typeof v === 'string' && v.length > 0 && v.length <= max;

export const canonicalJson = value => Array.isArray(value) ? '[' + value.map(canonicalJson).join(',') + ']'
  : value && typeof value === 'object' ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}'
    : JSON.stringify(value);
/** Hash over ordered [time, raw] pairs; recomputed by the combiner to prove the window was not altered. */
export const windowPointsSha256 = points => crypto.createHash('sha256').update(JSON.stringify(points.map(p => [p.time, p.raw]))).digest('hex');

// ---------- run-level configuration ----------
export function retainRunInstrumentation(run) {
  const i = run?.instrumentation;
  if (!obj(i) || i.schemaVersion !== INSTRUMENTATION_VERSION) fail('Classroom game runs require instrumentation schemaVersion 1 (software, classifier and preprocessing configuration).');
  const c = i.classifier, p = i.preprocessing, sw = i.software?.client;
  if (!obj(sw) || !text(sw.commit, 64) || !(sw.dirty === null || typeof sw.dirty === 'boolean') || !text(sw.source, 40)) fail('Instrumentation software.client {commit,dirty,source} required.');
  if (!obj(c) || c.type !== 'knn' || !Number.isInteger(c.k) || c.k < 1 || !Number.isInteger(c.minLabels)
    || !finite(c.minSupportThreshold) || !finite(c.minSupportMargin) || !finite(c.maxNearestDistance)
    || !text(c.weighting) || !text(c.distance) || !text(c.normalization) || !text(c.featureSetId)
    || !Array.isArray(c.featureKeys) || !c.featureKeys.length || !c.featureKeys.every(k => text(k, 80)) || !obj(c.units)) fail('Instrumentation classifier configuration incomplete (type, k, abstention thresholds, features).');
  if (!obj(p) || p.evaluationWindowMs !== EVALUATION_WINDOW_MS || !text(p.signal, 200) || !finite(p.emgSignalMultiplier)
    || !finite(p.featureWindowMs) || !finite(p.featureSignalScale) || !text(p.filtering, 80)) fail('Instrumentation preprocessing configuration incomplete.');
  return structuredClone({
    schemaVersion: INSTRUMENTATION_VERSION,
    software: { client: { commit: sw.commit, dirty: sw.dirty, source: sw.source } },
    classifier: { type: c.type, k: c.k, minLabels: c.minLabels, minSupportThreshold: c.minSupportThreshold, minSupportMargin: c.minSupportMargin, maxNearestDistance: c.maxNearestDistance,
      weighting: c.weighting, distance: c.distance, normalization: c.normalization, featureSetId: c.featureSetId, featureKeys: [...c.featureKeys], units: c.units },
    preprocessing: { evaluationWindowMs: p.evaluationWindowMs, signal: p.signal, emgSignalMultiplier: p.emgSignalMultiplier, featureWindowMs: p.featureWindowMs, featureSignalScale: p.featureSignalScale, filtering: p.filtering },
  });
}

// ---------- per-trial evidence ----------
function validateWindow(o) {
  const w = o.evaluationWindow;
  if (!obj(w) || w.schemaVersion !== 1 || w.durationMs !== EVALUATION_WINDOW_MS || !finite(w.startedAt) || w.endedAt !== w.startedAt + EVALUATION_WINDOW_MS
    || !Array.isArray(w.points) || w.points.length < 2 || w.points.length > MAX_WINDOW_POINTS || w.sampleCount !== w.points.length) fail(`Trial ${o.trialIndex}: evaluation window metadata invalid (2000 ms, sampleCount must equal the archived points).`);
  if (w.cueAt !== o.cueAt) fail(`Trial ${o.trialIndex}: evaluation window cueAt differs from the trial cue.`);
  if (w.startedAt !== o.recordingStartedAt || w.endedAt !== o.recordingEndedAt) fail(`Trial ${o.trialIndex}: evaluation window bounds differ from the trial's recording bounds.`);
  let previous = -Infinity;
  for (const point of w.points) {
    if (!obj(point) || !finite(point.time) || !finite(point.raw)) fail(`Trial ${o.trialIndex}: evaluation window contains a non-finite sample.`);
    if (point.time < previous) fail(`Trial ${o.trialIndex}: evaluation window timestamps go backwards.`);
    if (point.time < w.startedAt || point.time >= w.endedAt) fail(`Trial ${o.trialIndex}: evaluation window sample outside [start, start+2000 ms).`);
    previous = point.time;
  }
  if (w.points[0].time !== w.startedAt) fail(`Trial ${o.trialIndex}: first window sample must be the window start.`);
  return {
    schemaVersion: 1, startedAt: w.startedAt, endedAt: w.endedAt, durationMs: EVALUATION_WINDOW_MS, cueAt: w.cueAt, sampleCount: w.points.length,
    points: w.points.map(p => ({ time: p.time, raw: p.raw })),
  };
}
const neighbor = n => obj(n) && text(n.gestureId, 80) && finite(n.distance) && finite(n.support) && (n.sampleId === undefined || text(n.sampleId, 160));
const support = s => obj(s) && text(s.gestureId, 80) && finite(s.support);
function validateDiagnostics(o) {
  const d = o.diagnostics;
  if (!obj(d) || d.schemaVersion !== 1 || d.engine !== 'knn' || !['accepted', 'unknown'].includes(d.status) || typeof d.abstained !== 'boolean'
    || !finite(d.confidence) || !finite(d.supportMargin) || !finiteOrNull(d.nearestDistance)
    || !Array.isArray(d.nearestNeighbors) || !d.nearestNeighbors.every(neighbor) || !Array.isArray(d.classSupports) || !d.classSupports.every(support)
    || !obj(d.features) || !Object.values(d.features).every(finite) || !Array.isArray(d.normalizedVector) || !d.normalizedVector.every(finite)) fail(`Trial ${o.trialIndex}: prediction diagnostics missing or malformed.`);
  if ((d.predictedGestureId ?? null) !== (o.predictedGestureId ?? null)) fail(`Trial ${o.trialIndex}: diagnostics prediction contradicts the recorded outcome.`);
  if (d.abstained !== (o.predictedGestureId === 'unknown')) fail(`Trial ${o.trialIndex}: abstained flag contradicts the recorded outcome.`);
  return {
    schemaVersion: 1, engine: 'knn', predictedGestureId: d.predictedGestureId ?? null, abstained: d.abstained, status: d.status, confidence: d.confidence,
    supportMargin: d.supportMargin, nearestDistance: d.nearestDistance,
    classSupports: d.classSupports.map(s => ({ gestureId: s.gestureId, gestureName: s.gestureName ?? null, support: s.support })),
    nearestNeighbors: d.nearestNeighbors.map(n => ({ gestureId: n.gestureId, gestureName: n.gestureName ?? null, distance: n.distance, support: n.support, ...(n.sampleId === undefined ? {} : { sampleId: n.sampleId }) })),
    features: { ...d.features }, normalizedVector: [...d.normalizedVector],
  };
}
/** Validate one outcome and return exactly the evidence fields to retain (null when the trial legitimately has none). */
export function retainOutcomeEvidence(o) {
  if (o.result === 'recording_failure') {
    if (o.evaluationWindow === undefined || o.diagnostics === undefined) fail(`Trial ${o.trialIndex}: recording_failure must state explicit null evidence, not omit it.`);
    if (o.evaluationWindow === null && o.diagnostics === null) return { evaluationWindow: null, diagnostics: null };
    return { evaluationWindow: o.evaluationWindow === null ? null : validateWindow(o), diagnostics: o.diagnostics === null ? null : validateDiagnostics(o) };
  }
  return { evaluationWindow: validateWindow(o), diagnostics: validateDiagnostics(o) };
}
/** Server-derived integrity list, stored beside (never inside) the client's records so the client's exact read-back check still holds. */
export const evaluationHashes = run => run.outcomes.map(o => ({ trialIndex: o.trialIndex, attemptId: o.attemptId, sampleCount: o.evaluationWindow ? o.evaluationWindow.points.length : null,
  pointsSha256: o.evaluationWindow ? windowPointsSha256(o.evaluationWindow.points) : null }));
export function validateRunEvidence(run) {
  retainRunInstrumentation(run);
  for (const o of run.outcomes) retainOutcomeEvidence(o);
}

// ---------- training-capture timing ----------
export function retainCaptureTiming(record, condition) {
  const t = record?.captureTiming;
  if (!obj(t) || t.schemaVersion !== 1) fail('Measured samples require captureTiming schemaVersion 1.');
  if (t.mode !== condition) fail('captureTiming mode contradicts the classroom condition.');
  if (t.clock !== 'Date.now') fail('captureTiming clock must be declared.');
  for (const key of ['buttonPressedAt', 'countdownMs', 'countdownStartedAt', 'countdownScheduledEndAt', 'countdownEndedAt', 'triggerRequestedAt', 'thresholdOnsetAt', 'thresholdTriggerAt']) if (t[key] === undefined || !finiteOrNull(t[key])) fail(`captureTiming.${key} must be a finite number or null.`);
  if (t.triggeredAt !== record.triggeredAt || t.recordingStartedAt !== record.recordingStartedAt || t.recordingEndedAt !== record.recordingEndedAt) fail('captureTiming trigger/recording times differ from the sample anchors.');
  if (condition === 'button') {
    if (![t.buttonPressedAt, t.countdownMs, t.countdownStartedAt, t.countdownScheduledEndAt, t.countdownEndedAt, t.triggerRequestedAt].every(finite)) fail('Button samples need press, countdown start/scheduled end/observed end and trigger-request times.');
    if (t.thresholdOnsetAt !== null || t.thresholdTriggerAt !== null) fail('Button samples cannot carry threshold onset/trigger times.');
    if (!(t.buttonPressedAt <= t.countdownStartedAt && t.countdownStartedAt <= t.countdownEndedAt && t.countdownEndedAt <= t.triggerRequestedAt && t.countdownMs >= 0)) fail('captureTiming button/countdown times are out of order.');
  } else {
    if (![t.buttonPressedAt, t.countdownMs, t.countdownStartedAt, t.countdownScheduledEndAt, t.countdownEndedAt, t.triggerRequestedAt].every(v => v === null)) fail('Threshold samples cannot carry button/countdown times.');
    if (t.thresholdOnsetAt !== (record.firstCrossingAt ?? null) || t.thresholdTriggerAt !== record.triggeredAt || !finite(t.thresholdOnsetAt)) fail('Threshold captureTiming must repeat the sample onset and trigger times.');
  }
  return { schemaVersion: 1, mode: t.mode, clock: t.clock, buttonPressedAt: t.buttonPressedAt, countdownMs: t.countdownMs, countdownStartedAt: t.countdownStartedAt, countdownScheduledEndAt: t.countdownScheduledEndAt,
    countdownEndedAt: t.countdownEndedAt, triggerRequestedAt: t.triggerRequestedAt, triggeredAt: t.triggeredAt, recordingStartedAt: t.recordingStartedAt, recordingEndedAt: t.recordingEndedAt,
    thresholdOnsetAt: t.thresholdOnsetAt, thresholdTriggerAt: t.thresholdTriggerAt };
}

// ---------- server software identity (best effort, recorded in every export manifest) ----------
let cached = null;
export function serverSoftware() {
  if (cached) return cached;
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const git = args => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
  let commit = 'unknown', dirty = null, packageVersion = null;
  try { commit = git(['rev-parse', 'HEAD']); dirty = git(['status', '--porcelain', '--untracked-files=no']).length > 0; } catch { /* not a git checkout */ }
  try { packageVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version ?? null; } catch { /* ignore */ }
  cached = Object.freeze({ commit, dirty, packageVersion, node: process.version });
  return cached;
}
