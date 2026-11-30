import type { ClientSession } from './api';
import type { PracticeRecord } from './practiceArchive';
export const PRACTICE_DURABLE_KEY = 'emg-practice-durable-v5';
interface PracticeCheckpoint { rest: PracticeRecord; session: ClientSession }
interface Journal { version: 1; pending: PracticeRecord[]; records: PracticeRecord[]; checkpoints: Record<string, PracticeCheckpoint> }
export function practiceScope(r: Pick<PracticeRecord,'participantId'|'experimentId'|'sessionId'|'generation'|'round'|'condition'|'attemptId'>) {
  return JSON.stringify([r.participantId,r.experimentId,r.sessionId,r.generation,r.round,r.condition,r.attemptId]);
}
function read(): Journal {
  const raw = localStorage.getItem(PRACTICE_DURABLE_KEY);
  if (raw === null) return {version:1,pending:[],records:[],checkpoints:{}};
  const j = JSON.parse(raw) as Journal;
  if (j.version !== 1 || !Array.isArray(j.pending) || !Array.isArray(j.records) || !j.checkpoints) throw new Error('Invalid durable practice journal. Preserve browser storage and ask the researcher.');
  return j;
}
function write(j: Journal) {
  const raw = JSON.stringify(j);
  localStorage.setItem(PRACTICE_DURABLE_KEY,raw);
  if (localStorage.getItem(PRACTICE_DURABLE_KEY) !== raw) throw new Error('Practice durable storage read-back failed. No recording may be sent until browser storage works.');
}
export function durablePracticePending() { return read().pending; }
export function durablePracticeRecords() { return read().records; }
export function persistPracticeRecord(record: PracticeRecord) {
  const j=read();
  const old=[...j.pending,...j.records].find(r=>r.id===record.id);
  if (old) {
    if (JSON.stringify(old)!==JSON.stringify(record)) throw new Error('Practice identity already has a different immutable payload.');
    return;
  }
  j.pending.push(structuredClone(record)); write(j);
}
export function acknowledgePracticeRecord(record: PracticeRecord, saved: PracticeRecord) {
  const j=read();
  const index=j.pending.findIndex(r=>r.id===record.id);
  if(index<0) return;
  if(JSON.stringify(j.pending[index])!==JSON.stringify(record)) throw new Error('Practice pending payload changed during acknowledgement.');
  // Keep the exact submitted payload, not sanitizer additions, as the retry identity.
  if(!saved || saved.id!==record.id) throw new Error('Practice acknowledgement identity mismatch.');
  j.pending.splice(index,1);j.records.push(record);write(j);
}
export function savePracticeCheckpoint(rest: PracticeRecord, session: ClientSession) {
  if(rest.flowVersion!==5) return;
  const j=read();j.checkpoints[practiceScope(rest)]={rest:structuredClone(rest),session:structuredClone(session)};write(j);
}
export function loadPracticeCheckpoint(rest: PracticeRecord): PracticeCheckpoint | null { return read().checkpoints[practiceScope(rest)]??null; }
/** Stable completion identity survives uncertain POST and read-back retries. */
export function existingPracticeCompletion(rest: PracticeRecord) {
  return [...read().pending,...read().records].find(r=>r.kind==='completed'&&practiceScope(r)===practiceScope(rest))??null;
}
/** Remove a record the server permanently refused from the pending queue (its copy is kept in the rejected-records store). */
export function discardPendingPracticeRecord(record: PracticeRecord) {
  const j=read();
  const index=j.pending.findIndex(r=>r.id===record.id);
  if(index<0) return;
  j.pending.splice(index,1);write(j);
}
