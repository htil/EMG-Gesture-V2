// Evidence copied out of the evaluation path AFTER inference has finished. Nothing here is read back by the
// game, the classifier or the recorder, so it cannot change cue timing, windowing or predictions.
export const EVALUATION_WINDOW_MS = 2000;

export interface EvaluationWindowEvidence {
  schemaVersion: 1; startedAt: number; endedAt: number; durationMs: number; cueAt: number; sampleCount: number;
  points: Array<{ time: number; raw: number }>;
}
export interface PredictionDiagnostics {
  schemaVersion: 1; engine: 'knn'; predictedGestureId: string | null; abstained: boolean; status: 'accepted' | 'unknown';
  confidence: number; supportMargin: number; nearestDistance: number | null;
  classSupports: Array<{ gestureId: string; gestureName: string; support: number }>;
  nearestNeighbors: Array<{ sampleId?: string; gestureId: string; gestureName: string; distance: number; support: number }>;
  features: Record<string, number>; normalizedVector: number[];
}
export interface EvaluationEvidence { evaluationWindow: EvaluationWindowEvidence | null; diagnostics: PredictionDiagnostics | null }

interface WindowLike { startedAt: number | null; endedAt: number | null; complete: boolean; points: Array<{ time: number; raw: number }> }
export interface PredictionLike {
  predictedGestureId: string; confidence: number;
  debug?: {
    status: 'accepted' | 'unknown'; supportMargin: number; nearestDistance: number;
    classSupports: PredictionDiagnostics['classSupports']; nearestNeighbors: PredictionDiagnostics['nearestNeighbors'];
    features: object; normalizedVector: number[];
  };
}

export function evaluationEvidence(window: WindowLike, cueAt: number, prediction: PredictionLike | null): EvaluationEvidence {
  const evaluationWindow = window.complete && window.startedAt !== null && window.endedAt !== null && window.points.length > 0
    ? { schemaVersion: 1 as const, startedAt: window.startedAt, endedAt: window.endedAt, durationMs: EVALUATION_WINDOW_MS, cueAt,
      sampleCount: window.points.length, points: window.points.map(({ time, raw }) => ({ time, raw })) }
    : null;
  const d = prediction?.debug;
  const diagnostics = prediction && d ? {
    schemaVersion: 1 as const, engine: 'knn' as const, predictedGestureId: prediction.predictedGestureId, abstained: prediction.predictedGestureId === 'unknown',
    status: d.status, confidence: prediction.confidence, supportMargin: d.supportMargin,
    nearestDistance: Number.isFinite(d.nearestDistance) ? d.nearestDistance : null,
    classSupports: d.classSupports.map(s => ({ ...s })), nearestNeighbors: d.nearestNeighbors.map(n => ({ ...n })),
    features: { ...(d.features as Record<string, number>) }, normalizedVector: [...d.normalizedVector],
  } : null;
  return { evaluationWindow, diagnostics };
}
