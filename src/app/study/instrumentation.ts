// Run-level software/classifier/preprocessing description, snapshotted into every classroom game run.
import { describeClassifier } from '../pipeline/knnModel';
import { DEFAULT_FEATURE_SET_ID } from '../pipeline/featureExtraction';
import { EMG_SIGNAL_MULTIPLIER, FEATURE_SIGNAL_SCALE, FEATURE_WINDOW_MS } from '../pipeline/signalConstants';
import { EVALUATION_WINDOW_MS } from './evaluationEvidence';

declare const __EMG_BUILD__: { commit: string; dirty: boolean | null; source: string } | undefined;

export function clientBuild() {
  const build = typeof __EMG_BUILD__ === 'undefined' ? undefined : __EMG_BUILD__;
  return { commit: build?.commit ?? 'unknown', dirty: build?.dirty ?? null, source: build ? build.source : 'unavailable' };
}

export function runInstrumentation(featureSetId: string = DEFAULT_FEATURE_SET_ID) {
  return {
    schemaVersion: 1 as const,
    software: { client: clientBuild() },
    classifier: describeClassifier(featureSetId as Parameters<typeof describeClassifier>[0]),
    preprocessing: {
      evaluationWindowMs: EVALUATION_WINDOW_MS,
      signal: 'raw channel sample (value scaled only for the display envelope); classifier input is the unfiltered raw sample series',
      emgSignalMultiplier: EMG_SIGNAL_MULTIPLIER, featureWindowMs: FEATURE_WINDOW_MS, featureSignalScale: FEATURE_SIGNAL_SCALE,
      filtering: 'none-in-app',
    },
  };
}
