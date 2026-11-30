import type {
  Assignment,
  FlowStage,
  OpenCapture,
  PendingReplacement,
  StoredTrial,
  StudyStage,
  TrainingRun,
} from './api';
import type { StoredGameRun } from './gameHandoff';
import { addRejectedRecord, isPermanentRejection, mayQuarantine, withStatus } from './rejectedRecords';

export type CollectionEventType =
  | 'capture_started'
  | 'capture_completed'
  | 'capture_cancelled'
  | 'capture_error'
  | 'sample_rejected'
  | 'sample_deleted'
  | 'sample_replaced';

export interface RecordingSettings {
  segmentDurationMs: number;
  preTriggerWindowMs: number;
  activityThreshold: number;
  cooldownMs: number;
  countdownMs: number;
  capturesMin: number;
  capturesMax: number;
  featureSetId: string;
  classifier: 'knn';
}

export interface CollectionContext {
  participantId: string;
  sessionId: string;
  experimentId: string;
  condition: Assignment;
  round: number;
  phase: StudyStage;
  signalSource: 'mock' | 'live';
  channelIndex: number;
  sampleRateHz: number | null;
  deviceName: string | null;
  generation: number;
  settings: RecordingSettings;
}

export interface CollectionEvent {
  eventId: string;
  sessionId: string;
  participantId: string;
  condition: Assignment;
  round: number;
  phase: StudyStage;
  type: CollectionEventType;
  at: number;
  generation: number;
  sampleId: string | null;
  replacementSampleId: string | null;
  detail: string;
}

export interface SampleRecord {
  centerDurationMs?: number;
  attemptId?: string;
  calibration?: import('./frozenCalibration.mjs').FrozenCalibration | null;
  firstCrossingAt?: number | null;
  sampleId: string;
  sessionId: string;
  participantId: string;
  experimentId: string;
  condition: Assignment;
  round: number;
  phase: StudyStage;
  gestureId: string;
  gestureLabel: string;
  capturedAt: number;
  recordingStartedAt: number;
  recordingEndedAt: number;
  triggeredAt: number;
  preTriggerPointCount: number;
  pointCount: number;
  points: Array<{ time: number; value: number }>;
  signalSource: 'mock' | 'live';
  channelIndex: number;
  sampleRateHz: number | null;
  settings: RecordingSettings;
}

export interface TrainingRevision {
  trainingAttemptId?: string;
  revisionId: string;
  sessionId: string;
  participantId: string;
  condition: Assignment;
  round: number;
  sampleIds: string[];
  classifier: 'knn';
  settings: RecordingSettings;
  startedAt: number;
  finishedAt: number;
  status: 'success' | 'failure';
  error: string;
  generation: number;
}

export interface SessionCheckpoint {
  condition?: Assignment;
  sessionId: string;
  generation: number;
  round: number;
  stage: StudyStage;
  unlockedThrough: FlowStage;
  modelRevisionId: string | null;
  trials: StoredTrial[];
  pendingReplacements: PendingReplacement[];
  openCapture: OpenCapture | null;
  trainingRun: TrainingRun | null;
  updatedAt: number;
}

export interface ContextEnvelope {
  sessionId: string; generation: number; round: number; condition: Assignment;
  context: import('./captureContext').CaptureContextRecord;
}

export type CollectionItem =
  | { kind: 'context'; record: ContextEnvelope }
  | { kind: 'meta'; record: CollectionContext }
  | { kind: 'sample'; record: SampleRecord }
  | { kind: 'event'; record: CollectionEvent }
  | { kind: 'training'; record: TrainingRevision }
  | { kind: 'run'; record: StoredGameRun }
  | { kind: 'checkpoint'; record: SessionCheckpoint };

export interface CollectionStatus {
  error: string;
  pending: number;
}

interface QueuedItem {
  participantId: string;
  item: CollectionItem;
}

const QUEUE_KEY = 'emg-collection-queue';
const waiters: Array<() => void> = [];
let failureCount = 0;
const activeAlerts = new Set<string>();
let retryTimer = 0;

export function collectionId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function makeEvent(
  context: CollectionContext,
  type: CollectionEventType,
  sampleId: string | null,
  replacementSampleId: string | null,
  detail: string,
): CollectionEvent {
  return {
    eventId: collectionId('event'),
    sessionId: context.sessionId,
    participantId: context.participantId,
    condition: context.condition,
    round: context.round,
    phase: context.phase,
    type,
    at: Date.now(),
    generation: context.generation,
    sampleId,
    replacementSampleId,
    detail,
  };
}

let queue: QueuedItem[] = loadQueue();
let saveError = '';
let flushing = false;
const listeners = new Set<(status: CollectionStatus) => void>();

function readStoredQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY) ?? sessionStorage.getItem(QUEUE_KEY);
    if (raw && !localStorage.getItem(QUEUE_KEY)) localStorage.setItem(QUEUE_KEY, raw);
    const parsed = raw ? JSON.parse(raw) as QueuedItem[] : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadQueue(): QueuedItem[] {
  return readStoredQueue();
}

function persistQueue() {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    saveError = saveError || 'Study data is waiting to save, but this browser could not keep the backup copy.';
  }
}

function status(): CollectionStatus {
  return { error: saveError, pending: queue.length };
}

function notify() {
  const next = status();
  listeners.forEach((listener) => listener(next));
}

export function subscribeCollectionStatus(listener: (status: CollectionStatus) => void) {
  listener(status());
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function postCollection(participantId: string, items: CollectionItem[]) {
  const response = await fetch('/api/study/collection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: participantId, items }),
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) as { error?: string; ok?: boolean; acceptedCount?: number } : {};
  if (!response.ok) throw withStatus(new Error(payload.error || 'Study data could not be saved.'), response.status);
  if (payload.ok !== true || payload.acceptedCount !== items.length) throw new Error('Study data batch was not completely acknowledged; all records remain queued.');
}

function releaseWaiters() {
  if (queue.length > 0 || saveError) return;
  const pending = waiters.splice(0);
  pending.forEach((resolve) => resolve());
}

function alertScope(item: CollectionItem) {
  const r = item.record as { generation?: number; sessionId?: string; round?: number; condition?: Assignment };
  return { generation: generationOf(item), ...(r.sessionId && r.round && r.condition
    ? { sessionId: r.sessionId, round: r.round, condition: r.condition } : {}) };
}
async function postSaveAlert(participantId: string, scope: ReturnType<typeof alertScope>, active: boolean, message = 'Study data is still not saving.') {
  await fetch('/api/study/save-alert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: participantId,
      ...scope,
      active,
      pending: queue.length,
      at: new Date().toISOString(),
      message,
    }),
  });
}

function generationOf(item: CollectionItem) {
  const record = item.record as { generation?: number };
  return typeof record.generation === 'number' ? record.generation : 1;
}

function scheduleRetry() {
  window.clearTimeout(retryTimer);
  const delay = Math.min(15000, 1000 * (2 ** Math.min(failureCount, 4)));
  retryTimer = window.setTimeout(() => {
    retryTimer = 0;
    void flush();
  }, delay);
}

async function flush() {
  if (flushing || queue.length === 0) {
    releaseWaiters();
    return;
  }
  flushing = true;
  const participantId = queue[0].participantId;
  const scope = alertScope(queue[0].item);
  const scopeKey = JSON.stringify(scope);
  const alertKey = participantId + ':' + scopeKey;
  let count = 0;
  while (count < queue.length && queue[count].participantId === participantId
    && JSON.stringify(alertScope(queue[count].item)) === scopeKey) count += 1;
  const batch = queue.slice(0, count).map((entry) => entry.item);
  try {
    await postCollection(participantId, batch);
    queue.splice(0, count);
    saveError = '';
    failureCount = 0;
    persistQueue();
    notify();
    if (activeAlerts.has(alertKey)) {
      activeAlerts.delete(alertKey);
      void postSaveAlert(participantId, scope, false).catch(() => {
        activeAlerts.add(alertKey);
      });
    }
  } catch (error) {
    let setAside = false;
    if (isPermanentRejection(error) && mayQuarantine(participantId)) {
      // The server will never accept this batch and it belongs to a participant who is not being entered now: keep a copy
      // in the rejected store, tell the researcher, and stop it from blocking everyone else.
      try {
        const reason = error instanceof Error ? error.message : 'Refused by the server.';
        const status = (error as { httpStatus: number }).httpStatus;
        const at = new Date().toISOString();
        for (const entry of queue.slice(0, count)) addRejectedRecord({ at, source: 'collection', participantId, status, reason, payload: entry.item });
        queue.splice(0, count);
        saveError = '';
        failureCount = 0;
        persistQueue();
        notify();
        void postSaveAlert(participantId, scope, true, `${count} record(s) refused by the server and set aside in the browser: ${reason}`.slice(0, 280)).catch(() => undefined);
        setAside = true;
      } catch { /* could not keep a copy: leave the batch queued and fall through to the normal blocking error */ }
    }
    if (!setAside) {
    saveError = error instanceof Error ? error.message : 'Study data could not be saved.';
    failureCount += 1;
    persistQueue();
    notify();
    if (failureCount >= 3) {
      activeAlerts.add(alertKey);
      void postSaveAlert(participantId, scope, true).catch(() => undefined);
    }
    scheduleRetry();
    }
  } finally {
    flushing = false;
  }
  if (!saveError && queue.length > 0) void flush();
  releaseWaiters();
}

export function whenCollectionSaved(signal?: AbortSignal) {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error('Save wait cancelled.'));
  if (queue.length === 0 && !saveError) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    // Cancelling an observer never cancels a send, changes scope, or removes records.
    const cleanup = () => {
      signal?.removeEventListener('abort', cancelled);
      const index = waiters.indexOf(saved);
      if (index >= 0) waiters.splice(index, 1);
    };
    const saved = () => { cleanup(); resolve(); };
    const cancelled = () => { cleanup(); reject(signal?.reason ?? new Error('Save wait cancelled.')); };
    waiters.push(saved);
    signal?.addEventListener('abort', cancelled, { once: true });
    if (!flushing) {
      window.clearTimeout(retryTimer);
      retryTimer = 0;
      void flush();
    }
  });
}

export function recordCollection(participantId: string, items: CollectionItem[]) {
  if (items.length === 0) return Promise.resolve();
  queue.push(...items.map((item) => ({ participantId, item: structuredClone(item) })));
  saveError = '';
  persistQueue();
  notify();
  return flush();
}

export function retryCollectionSave() {
  saveError = '';
  failureCount = 0;
  notify();
  return flush();
}

if (queue.length > 0) void flush();
