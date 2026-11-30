// Records the server permanently refused (HTTP 400/404/409/413/422). Retrying can never succeed, so while another
// participant is being entered they are moved out of the save queues into this separate, never-cleared store.
// Nothing is deleted: the original payload, the server's reason and the time are kept for the researcher to download.
export const REJECTED_KEY = 'emg-rejected-records';
const PERMANENT_STATUSES = [400, 404, 409, 413, 422];

export interface RejectedRecord {
  at: string;
  source: 'collection' | 'practice';
  participantId: string;
  status: number;
  reason: string;
  payload: unknown;
}

export function isPermanentRejection(error: unknown): boolean {
  const status = (error as { httpStatus?: number } | null)?.httpStatus;
  return typeof status === 'number' && PERMANENT_STATUSES.includes(status);
}

export function withStatus(error: Error, httpStatus: number): Error {
  return Object.assign(error, { httpStatus });
}

// The ID being entered at the gate. Only while it is set may a refusal of ANOTHER participant's record be set aside;
// the same participant's refusal keeps blocking (a researcher must look at it).
let entryParticipant: string | null = null;
export function setEntryParticipant(id: string | null) { entryParticipant = id; }
export function mayQuarantine(recordParticipantId: string) {
  return entryParticipant !== null && recordParticipantId !== entryParticipant;
}

export function listRejectedRecords(): RejectedRecord[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(REJECTED_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed as RejectedRecord[] : [];
  } catch { return []; }
}

/** Throws when browser storage cannot keep the copy; the caller must then leave the record in its queue. */
export function addRejectedRecord(entry: RejectedRecord) {
  const next = JSON.stringify([...listRejectedRecords(), entry]);
  localStorage.setItem(REJECTED_KEY, next);
  if (localStorage.getItem(REJECTED_KEY) !== next) throw new Error('Rejected-record storage read-back failed.');
}

export function rejectedRecordsFile(): string {
  return JSON.stringify(listRejectedRecords(), null, 2);
}
