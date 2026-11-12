// SYNTHETIC evaluation instrumentation shaped exactly like what the app produces. No participant data.
export const SYNTHETIC_CLASSIFIER = Object.freeze({
  type: 'knn', k: 3, minLabels: 2, minSupportThreshold: 0.56, minSupportMargin: 0.1, maxNearestDistance: 5.2,
  weighting: 'inverse-distance', distance: 'euclidean', normalization: 'z-score-per-feature',
  featureSetId: 'extended', featureKeys: ['rms', 'mav', 'std', 'peak'],
  units: { confidence: 'percent 0-99', support: 'percent', supportMargin: 'percent', nearestDistance: 'normalized feature units' },
});
export const syntheticInstrumentation = (over = {}) => ({
  schemaVersion: 1,
  software: { client: { commit: '0123456789abcdef0123456789abcdef01234567', dirty: false, source: 'synthetic' } },
  classifier: { ...SYNTHETIC_CLASSIFIER },
  preprocessing: { evaluationWindowMs: 2000, signal: 'raw channel sample (no in-app filtering)', emgSignalMultiplier: 1e7, featureWindowMs: 75, featureSignalScale: 30000, filtering: 'none-in-app' },
  ...over,
});
export function syntheticWindow(outcome, { step = 50 } = {}) {
  const startedAt = outcome.recordingStartedAt ?? outcome.cueAt;
  const points = []; for (let t = startedAt, i = 0; t < startedAt + 2000; t += step, i++) points.push({ time: t, raw: Math.sin(i / 3) * 100 + (outcome.trialIndex ?? 0) });
  return { schemaVersion: 1, startedAt, endedAt: startedAt + 2000, durationMs: 2000, cueAt: outcome.cueAt, sampleCount: points.length, points };
}
export function syntheticDiagnostics(outcome) {
  const predicted = outcome.predictedGestureId ?? null;
  return { schemaVersion: 1, engine: 'knn', predictedGestureId: predicted, abstained: predicted === 'unknown', status: predicted === 'unknown' ? 'unknown' : 'accepted',
    confidence: 71.5, supportMargin: 42.1, nearestDistance: 1.2345,
    classSupports: [{ gestureId: 'wrist-up', gestureName: 'Wrist up', support: 71 }, { gestureId: 'wrist-down', gestureName: 'Wrist down', support: 29 }],
    nearestNeighbors: [{ gestureId: 'wrist-up', gestureName: 'Wrist up', distance: 1.2345, support: 50, sampleId: 'm1-0-0' }, { gestureId: 'wrist-up', gestureName: 'Wrist up', distance: 1.9, support: 33, sampleId: 'm1-0-1' }, { gestureId: 'wrist-down', gestureName: 'Wrist down', distance: 2.4, support: 17, sampleId: 'm1-1-0' }],
    features: { rms: 1.5, mav: 1.2, std: 1.1, peak: 3 }, normalizedVector: [0.1, -0.2, 0.3, 0.4] };
}
/** Adds run instrumentation and per-trial evidence in place; returns the run. */
export function instrumentRun(run, over = {}) {
  run.instrumentation = syntheticInstrumentation(over.instrumentation);
  for (const o of run.outcomes) {
    if (o.result === 'recording_failure') { o.evaluationWindow = null; o.diagnostics = null; continue; }
    o.evaluationWindow = syntheticWindow(o); o.diagnostics = syntheticDiagnostics(o);
  }
  return run;
}
export const syntheticCaptureTiming = (sample, condition) => condition === 'button'
  ? { schemaVersion: 1, mode: 'button', clock: 'Date.now', buttonPressedAt: sample.triggeredAt - 3000, countdownMs: 3000, countdownStartedAt: sample.triggeredAt - 3000, countdownScheduledEndAt: sample.triggeredAt, countdownEndedAt: sample.triggeredAt, triggerRequestedAt: sample.triggeredAt, triggeredAt: sample.triggeredAt, recordingStartedAt: sample.recordingStartedAt, recordingEndedAt: sample.recordingEndedAt, thresholdOnsetAt: null, thresholdTriggerAt: null }
  : { schemaVersion: 1, mode: 'threshold', clock: 'Date.now', buttonPressedAt: null, countdownMs: null, countdownStartedAt: null, countdownScheduledEndAt: null, countdownEndedAt: null, triggerRequestedAt: null, triggeredAt: sample.triggeredAt, recordingStartedAt: sample.recordingStartedAt, recordingEndedAt: sample.recordingEndedAt, thresholdOnsetAt: sample.firstCrossingAt, thresholdTriggerAt: sample.triggeredAt };
