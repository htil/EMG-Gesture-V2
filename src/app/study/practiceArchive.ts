import { persistPracticeRecord, acknowledgePracticeRecord, discardPendingPracticeRecord, durablePracticePending, durablePracticeRecords, loadPracticeCheckpoint, existingPracticeCompletion } from './durablePractice';
import type { CollectionItem } from './collection';
import { collectionId } from './collection';
import type { ClientSession } from './api';
import { addRejectedRecord, isPermanentRejection, mayQuarantine, withStatus } from './rejectedRecords';

export interface PracticeSettings { segmentDurationMs: number; preTriggerWindowMs: number; countdownMs: number; activityThreshold: number }
export interface PracticeRecord {
  id: string; attemptId: string; flowVersion: 3 | 4 | 5; kind: string; participantId: string; experimentId: string;
  sessionId: string; generation: number; condition: 'button' | 'threshold'; round: number;
  signalSource: 'mock' | 'live'; channelIndex: number; createdAt: number; settings: PracticeSettings;
  points: Array<{ time: number; value: number; activityEnvelope?: number }>;
  [key: string]: unknown;
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key])).join(',') + '}';
  return JSON.stringify(value);
}
async function request(path: string, body?: unknown) {
  const response = await fetch('/api/study/practice' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const payload = await response.json();
  if (!response.ok) throw withStatus(new Error(payload.error || 'Practice could not be saved.'), response.status);
  return payload;
}
async function sendPracticeRecord(record: PracticeRecord) {
  const ack = await request('', { id: record.participantId, record });
  if (ack.id !== record.id) throw new Error('Practice save was not acknowledged.');
  const read = await request('/' + encodeURIComponent(record.participantId));
  const saved = read.records.find((item: PracticeRecord) => item.id === record.id);
  // Compare every submitted field. The sanitizer may append diagnostics but
  // cannot silently change a waveform, identity, procedure or lineage.
  if (!saved || !Object.keys(record).every(key => canonical(saved[key]) === canonical(record[key]))) throw new Error('Practice read-back did not match. Retry saving.');
  return saved as PracticeRecord;
}
function setAsidePracticeRecord(record: PracticeRecord, error: unknown) {
  try {
    const reason = error instanceof Error ? error.message : 'Refused by the server.';
    addRejectedRecord({ at: new Date().toISOString(), source: 'practice', participantId: record.participantId,
      status: (error as { httpStatus: number }).httpStatus, reason, payload: record });
    discardPendingPracticeRecord(record);
    void fetch('/api/study/save-alert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      id: record.participantId, generation: record.generation, sessionId: record.sessionId, round: record.round, condition: record.condition,
      active: true, pending: durablePracticePending().length, at: new Date().toISOString(),
      message: `Practice record refused by the server and set aside in the browser: ${reason}`.slice(0, 280) }) }).catch(() => undefined);
    return true;
  } catch { return false; }
}
let durableDrain: Promise<void> | null = null;
const unpersisted = new Map<string,PracticeRecord>();
export function whenPracticeSaved(signal?:AbortSignal): Promise<void> {
  if(signal) return new Promise<void>((resolve,reject)=>{
    const abort=()=>{signal.removeEventListener('abort',abort);reject(signal.reason??new Error('Practice save wait cancelled.'));};
    if(signal.aborted) {abort();return;}
    signal.addEventListener('abort',abort,{once:true});
    whenPracticeSaved().then(()=>{signal.removeEventListener('abort',abort);if(!signal.aborted)resolve();},error=>{signal.removeEventListener('abort',abort);reject(error);});
  });
  if (durableDrain) return durableDrain;
  durableDrain = (async()=> {
    for(const record of unpersisted.values()) persistPracticeRecord(record);
    unpersisted.clear();
    while (durablePracticePending().length) {
      const head=durablePracticePending()[0];
      try {
        const saved=await sendPracticeRecord(head);
        acknowledgePracticeRecord(head,saved);
      } catch (error) {
        // A permanent refusal of ANOTHER participant's record must not block this entry: keep a copy, tell the researcher, move on.
        if (isPermanentRejection(error) && mayQuarantine(head.participantId) && setAsidePracticeRecord(head, error)) continue;
        throw error;
      }
    }
  })().finally(()=>{durableDrain=null;});
  return durableDrain;
}
export async function savePracticeRecord(record: PracticeRecord) {
  if(record.flowVersion!==5) return sendPracticeRecord(record);
  unpersisted.set(record.id,record);
  persistPracticeRecord(record);
  unpersisted.delete(record.id);
  await whenPracticeSaved();
  return durablePracticeRecords().find(r=>r.id===record.id)!;
}
export function rehearsalSession(session: ClientSession): ClientSession {
  const count=session.protocolVersion==='classroom-between-subject-v1'?2:3;
  return { ...session, stage: 'capture', unlockedThrough: 'capture', capturesMin: count, capturesMax: count, capturesPerRound: count,
    ...(session.protocolVersion==='classroom-between-subject-v1'?{obstacleCount:6}:{}),
    trials: [], runs: [], modelRevisionId: null, trainingRun: null, openCapture: null, pendingReplacements: [] };
}

// Private in-memory scope: never written to measured session/collection storage.
// Failed queue heads are retained verbatim; Retry does not fabricate success.
export async function restorePracticeAttempt(session: ClientSession, changed: () => void) {
  const p=session.protocolState?.practice;
  if(session.protocolVersion!=='classroom-between-subject-v1'||!p?.attemptId||!['required','in_progress'].includes(p.status)) return null;
  const read=await request('/'+encodeURIComponent(session.participantId));
  const records=(read.records as PracticeRecord[]).filter(r=>r.flowVersion===5&&r.participantId===session.participantId
    &&r.experimentId===session.experimentId&&r.sessionId===session.sessionId&&r.generation===session.generation
    &&r.round===session.round&&r.condition===session.condition&&r.attemptId===p.attemptId);
  const rest=[...records].reverse().find(r=>r.kind==='rest');
  if(!rest) return null;
  const checkpoint=loadPracticeCheckpoint(rest);
  const removed=new Set(records.filter(r=>r.kind==='removed').map(r=>r.referenceId));
  // Captures still queued in this browser (their POST was cut off by the refresh/Back) are part of what the participant recorded.
  const queued=durablePracticePending().filter(r=>r.attemptId===p.attemptId&&r.sessionId===session.sessionId&&!records.some(x=>x.id===r.id));
  for(const r of queued) if(r.kind==='removed') removed.add(r.referenceId as string);
  const captures=[...records,...queued].filter(r=>r.kind==='capture'&&!removed.has(r.id));
  const trials=captures.map((r,index)=>{
    const points=r.points,values=points.map(p=>p.value),peak=Math.max(0,...values.map(Math.abs));
    return {id:r.id,gestureId:String(r.gestureId),gestureName:String(r.gestureName??r.gestureId),pairIndex:index+1,
      capturedAt:Number(r.createdAt),triggeredAt:Number(r.triggeredAt),completedAt:Number(r.completedAt),
      centerDurationMs:Number(r.centerDurationMs),attemptId:String(r.captureAttemptId),condition:r.condition,
      calibration:r.calibration as import('./frozenCalibration.mjs').FrozenCalibration, firstCrossingAt:r.firstCrossingAt as number|null,
      preTriggerPointCount:Number(r.preTriggerPointCount),points,quality:'usable' as const,
      metrics:{rms:Math.sqrt(values.reduce((s,v)=>s+v*v,0)/(values.length||1)),peak,range:values.length?Math.max(...values)-Math.min(...values):0,durationMs:points.length?points[points.length-1].time-points[0].time:0}};
  });
  const base=rehearsalSession(session);
  const cp=checkpoint?.session;
  const validCheckpoint=cp && cp.sessionId===session.sessionId && cp.trials.every(t=>captures.some(r=>r.id===t.id));
  const restored:ClientSession={...base,...(validCheckpoint?{stage:cp.stage,unlockedThrough:cp.unlockedThrough,runs:cp.runs,
    modelRevisionId:cp.modelRevisionId}:{}),trials,openCapture:null,trainingRun:null};
  const archive=new PracticeArchive(rest,changed);
  archive.saved.splice(0,archive.saved.length,...records);
  return {rest,session:restored,archive};
}

export class PracticeArchive {
  readonly scope: string;
  readonly saved: PracticeRecord[];
  readonly pending: PracticeRecord[] = [];
  error = '';
  private draining: Promise<void> | null = null;
  constructor(public rest: PracticeRecord, private changed: () => void) {
    this.scope = `practice:${rest.participantId}:${rest.generation}:${rest.attemptId}`;
    this.saved = [rest];
    if(rest.flowVersion===5) {
      this.saved.push(...durablePracticeRecords().filter(r=>r.attemptId===rest.attemptId&&r.sessionId===rest.sessionId&&r.id!==rest.id));
      this.pending.push(...durablePracticePending().filter(r=>r.attemptId===rest.attemptId&&r.sessionId===rest.sessionId));
    }
  }
  record(kind: string, extra: Record<string, unknown> = {}): PracticeRecord {
    const { calibration: _calibration, timing: _timing, ...restScope } = this.rest;
    return { ...restScope, id: collectionId('practice-record'), kind, points: [], createdAt: Date.now(), ...extra };
  }
  completion(extra: Record<string,unknown>): PracticeRecord {
    if(this.rest.flowVersion!==5) return this.record('completed',extra);
    const existing=existingPracticeCompletion(this.rest) ?? [...this.pending,...this.saved].find(r=>r.kind==='completed');
    if(existing) return existing;
    const record=this.record('completed',extra);
    persistPracticeRecord(record); // identity and payload exist durably before the first POST
    return record;
  }
  enqueue(record: PracticeRecord) {
    if(!this.pending.some(r=>r.id===record.id)&&!this.saved.some(r=>r.id===record.id)) this.pending.push(record);
    if(this.rest.flowVersion===5) { unpersisted.set(record.id,record); try{persistPracticeRecord(record);}catch{/* the send path persists again and reports the failure */} } // durable now, not when it reaches the head of the queue: a refresh behind a slow save must not lose it
    this.changed();
    return this.flush();
  }
  flush(): Promise<void> {
    if (this.draining) return this.draining;
    if (!this.pending.length) return Promise.resolve();
    this.error = '';
    this.draining = (async () => {
      try {
        while (this.pending.length) {
          const record = this.pending[0];
          const saved = await savePracticeRecord(record);
          this.saved.push(saved); this.pending.shift(); this.changed();
        }
      } catch (error) {
        this.error = error instanceof Error ? error.message : 'Practice could not be saved.';
      } finally { this.draining = null; this.changed(); }
    })();
    return this.draining;
  }
  async barrier() {
    await this.flush();
    if (this.pending.length || this.error) throw new Error(this.error || 'Practice is still saving.');
  }
  collect(items: CollectionItem[]) {
    for (const item of items) {
      if (item.kind === 'sample') {
        const sample = item.record;
        void this.enqueue(this.record('capture', { id: sample.sampleId, restId: this.rest.id,
          gestureId: sample.gestureId, gestureName: sample.gestureLabel, points: sample.points,
          signalSource: sample.signalSource, channelIndex: sample.channelIndex,
          settings: { segmentDurationMs: sample.settings.segmentDurationMs, preTriggerWindowMs: sample.settings.preTriggerWindowMs,
            countdownMs: sample.settings.countdownMs, activityThreshold: sample.settings.activityThreshold },
          triggerMode: this.rest.condition,
          captureProcedure: this.rest.condition,
          triggeredAt: sample.triggeredAt, completedAt: sample.recordingEndedAt, preTriggerPointCount: sample.preTriggerPointCount,
          ...(sample.centerDurationMs !== undefined ? { centerDurationMs: sample.centerDurationMs, captureAttemptId: sample.attemptId } : {}),
          ...(sample.calibration !== undefined ? { calibration: sample.calibration, firstCrossingAt: sample.firstCrossingAt ?? null } : {}),
          ...((sample as { captureTiming?: unknown }).captureTiming !== undefined ? { captureTiming: (sample as { captureTiming?: unknown }).captureTiming } : {}) }));
      } else if (item.kind === 'event') {
        const event = item.record;
        void this.enqueue(event.type === 'sample_deleted'
          ? this.record('removed', { referenceId: event.sampleId })
          : this.record('event', { id: event.eventId, type: event.type, sampleId: event.sampleId,
            replacementSampleId: event.replacementSampleId, detail: event.detail }));
      } else if (item.kind === 'training') {
        const training = item.record;
        void this.enqueue(this.record('training', { id: training.revisionId, sampleIds: training.sampleIds,
          classifier: training.classifier, status: training.status, startedAt: training.startedAt, finishedAt: training.finishedAt, error: training.error }));
      } else if (item.kind === 'run') {
        const run = item.record;
        // Snapshot the exact model input IDs, not a later edited dataset.
        const training = [...this.pending, ...this.saved].find(record => record.id === run.modelRevisionId);
        void this.enqueue(this.record('game', { id: run.id, trainingId: run.modelRevisionId, sampleIds: training?.sampleIds ?? [],
          ...(this.rest.flowVersion===5?{protocolVersion:run.protocolVersion,expectedTrialCount:run.expectedTrialCount,trialSequence:run.trialSequence,
            runId:run.runId,runKind:run.runKind,completionStatus:run.completionStatus,modelRevisionId:run.modelRevisionId,runOwner:run.runOwner,
            startedAt:run.startedAt,endedAt:run.endedAt,streamReady:run.streamReady,instrumentation:run.instrumentation}:{}),
          gameScore: run.gameScore, difficulty: run.difficulty, outcomes: run.outcomes,
          obstacleSuccess: run.obstacleSuccess ?? null }));
      }
    }
    return this.flush();
  }
}
