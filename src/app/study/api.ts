import type { StoredGameRun } from './gameHandoff';

export type ParticipantStatus = 'assigned' | 'in_progress' | 'completed';
export type ExperimentStatus = 'active' | 'closed';
export type Assignment = 'button' | 'threshold';
export const CLASSROOM_PROTOCOL = 'classroom-between-subject-v1';
export interface ClassroomConfig {
  schemaVersion: 1; deviceId: string; classroomId: string; classroomSessionId: string;
  assignedCondition: Assignment; configurationId: string; configurationDigest: string; setupFingerprint: string;
  counts: { practiceExamplesPerGesture: 2; practiceGameTrials: 6; measuredExamplesPerGesture: number; measuredGameTrials: number };
  captureDurationMs: 2000; introductionUrl: string | null;
}
export interface DeviceIdentity { schemaVersion: 1; deviceId: string; label: string; createdAt: string; letter?: string }
/** New protocol is fail-closed. Never synthesize a server scope or clamp a frozen count. */
export function validateClassroomSession(session: Partial<ClientSession>) {
  const c = session.classroom;
  const nonempty = (s: unknown) => typeof s === 'string' && s.trim().length > 0;
  const count = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
  if (!c || c.schemaVersion !== 1 || ![c.deviceId,c.classroomId,c.classroomSessionId,c.configurationId,c.configurationDigest].every(nonempty)
    || !['button','threshold'].includes(c.assignedCondition) || c.assignedCondition !== session.condition
    || c.captureDurationMs !== 2000 || c.counts?.practiceExamplesPerGesture !== 2 || c.counts?.practiceGameTrials !== 6
    || !count(c.counts.measuredExamplesPerGesture,1,20) || !count(c.counts.measuredGameTrials,2,200) || c.counts.measuredGameTrials % 2 !== 0
    || !(c.introductionUrl === null || (typeof c.introductionUrl === 'string' && /^https:\/\//.test(c.introductionUrl)))
    || ![session.participantId,session.experimentId,session.sessionId].every(nonempty)
    || !count(session.generation,1,Number.MAX_SAFE_INTEGER) || !count(session.round,1,Number.MAX_SAFE_INTEGER)
    || session.capturesMin !== c.counts.measuredExamplesPerGesture || session.capturesMax !== c.counts.measuredExamplesPerGesture
    || session.capturesPerRound !== c.counts.measuredExamplesPerGesture || session.obstacleCount !== c.counts.measuredGameTrials
    || !count(session.startingLives,1,MAX_STARTING_LIVES)) throw new Error('Invalid classroom configuration or authoritative session scope. Rejoin and ask the researcher; no legacy defaults were applied.');
  return c;
}
export function isPilotProtocol(value: unknown): boolean {
  return value === CLASSROOM_PROTOCOL || value === 'between-subject-v2' || value === 'between-subject-v1' || value === 'within-subject-v1';
}
export function requiresCollectionSurvey(value: unknown): boolean {
  return value === 'between-subject-v1' || value === 'within-subject-v1';
}
export function practiceDisposition(session: ClientSession | null | undefined) {
  const practice = session?.protocolState?.practice;
  return practice && (practice.status === 'completed' || practice.status === 'skipped' || practice.status === 'not_required')
    && practice.sessionId === session?.sessionId && practice.generation === session?.generation
    && practice.round === session?.round && practice.condition === session?.condition ? practice : null;
}
export type StudyStage = 'capture' | 'review' | 'game' | 'results' | 'done';
export type FlowStage = Exclude<StudyStage, 'done'>;

export const DEFAULT_OBSTACLE_COUNT = 20;
export const DEFAULT_STARTING_LIVES = 3;
export const MAX_OBSTACLE_COUNT = 200;
export const MAX_STARTING_LIVES = 10;

export function clampStudyCount(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

export interface ProtocolState {
  practice?: { attemptId?: string; status: 'required' | 'in_progress' | 'completed' | 'skipped' | 'not_required'; at: number; sessionId: string; generation: number; round: number; condition: Assignment };
  sessionId?: string;
  trainingStatus?: 'success' | 'failure' | null;
  generation: number; visit: number; condition: Assignment;
  survey: { confirmedAt: string; sessionId: string; sampleIds: string[] } | null;
  lock: { revisionId: string; sessionId: string; sampleIds: string[]; lockedAt: string; settings: unknown } | null;
}

export interface Experiment {
  classroom?: ClassroomConfig;
  configurationLocked?: boolean;
  lockedAt?: string | null;
  protocolVersion?: string;
  id: string;
  name: string;
  repetitions: number;
  capturesMin: number;
  capturesMax: number;
  capturesPerRound: number;
  obstacleCount: number;
  startingLives: number;
  status: ExperimentStatus;
  notes: string;
  createdAt: string;
  participantCount: number;
  buttonCount: number;
  thresholdCount: number;
  completedCount: number;
  inProgressCount: number;
}

export interface HistoryEntry<T> { path: string; record: T | null }
export interface HistoryJournal {
  committed: boolean;
  payload: { request: { generation: number; round?: number; fromRound?: number; sessionId?: string; fromSessionId?: string }; response?: { round?: number; sessionId?: string } };
}
export interface ParticipantRoundHistory {
  generation: number;
  activeRound: number;
  status: ParticipantStatus;
  visits: Array<HistoryEntry<ProtocolState & { completedAt?: string }>>;
  finalizations: Array<HistoryEntry<HistoryJournal>>;
  advances: Array<HistoryEntry<HistoryJournal>>;
  checkpoints: Array<HistoryEntry<Pick<RestoredSession, 'generation' | 'round' | 'sessionId' | 'stage'>>>;
}

export interface Participant {
  classroom?: ClassroomConfig;
  roundHistory?: ParticipantRoundHistory;
  repeatRoundsVersion?: 1;
  canStartNextRound?: boolean;
  sessionId?: string | null;
  protocolVersion?: string;
  conditionOrder?: Assignment[];
  groupCode?: string | null;
  memberCode?: string | null;
  id: string;
  isTestParticipant: boolean;
  experimentId: string;
  condition: Assignment;
  status: ParticipantStatus;
  currentRound: number;
  roundsCompleted: number;
  createdAt: string;
}

export interface RoundLog {
  participantId: string;
  round: number;
  trialCount: number;
  savedCount: number;
  usableCount: number;
  completedAt: string;
}

export interface StoredTrial {
  centerDurationMs?: number;
  attemptId?: string;
  condition?: Assignment;
  calibration?: import('./frozenCalibration.mjs').FrozenCalibration | null;
  firstCrossingAt?: number | null;
  id: string;
  gestureId: string;
  gestureName: string;
  pairIndex: number;
  capturedAt: number;
  triggeredAt: number;
  completedAt: number;
  preTriggerPointCount: number;
  points: Array<{ time: number; value: number }>;
  quality: 'usable' | 'review';
  metrics: {
    rms: number;
    peak: number;
    range: number;
    durationMs: number;
  };
}

export interface PendingReplacement {
  round: number;
  gestureId: string;
  sampleId: string;
}

export interface OpenCapture {
  sampleId: string;
  gestureId: string;
  gestureName: string;
  round: number;
  phase: 'countdown' | 'recording';
}

export interface TrainingRun {
  revisionId: string;
  startedAt: number;
  round: number;
  sampleIds: string[];
}

export interface RestoredSession {
  contexts?: Array<import('./collection').ContextEnvelope & { derivedDisposition: 'retained' | 'deleted' | 'rejected' }>;
  sessionId: string;
  round: number;
  stage: StudyStage;
  unlockedThrough: FlowStage;
  trials: StoredTrial[];
  pendingReplacements: PendingReplacement[];
  openCapture: OpenCapture | null;
  trainingRun: TrainingRun | null;
  modelRevisionId: string | null;
  runs: StoredGameRun[];
  updatedAt: number;
  generation: number;
}

export interface SaveAlert {
  participantId: string;
  message: string;
  pending: number;
  at: string;
}

export interface ClientSession {
  classroom?: ClassroomConfig;
  practiceSequence?: Array<'wrist-up' | 'wrist-down'>;
  repeatRoundsVersion?: 1;
  canStartNextRound?: boolean;
  finalizationReceipt?: unknown;
  finalizationReceiptDigest?: string | null;
  protocolVersion?: string;
  conditionOrder?: Assignment[];
  visit?: number;
  officialSequence?: Array<'wrist-up' | 'wrist-down'>;
  protocolState?: ProtocolState | null;
  groupCode?: string | null;
  memberCode?: string | null;
  participantId: string;
  isTestParticipant: boolean;
  experimentId: string;
  experimentName: string;
  sessionId: string;
  generation: number;
  updatedAt: number;
  repetitions: number;
  capturesMin: number;
  capturesMax: number;
  capturesPerRound: number;
  obstacleCount: number;
  startingLives: number;
  round: number;
  modelRevisionId: string | null;
  condition: Assignment;
  manualTrigger: boolean;
  status: ParticipantStatus;
  stage: StudyStage;
  unlockedThrough: FlowStage;
  trials: StoredTrial[];
  runs: StoredGameRun[];
  pendingReplacements: PendingReplacement[];
  openCapture: OpenCapture | null;
  trainingRun: TrainingRun | null;
}

const SESSION_KEY = 'emg-study-session';
const PIN_KEY = 'emg-admin-pin';

function readSessionRaw() {
  try {
    const stored = localStorage.getItem(SESSION_KEY) ?? sessionStorage.getItem(SESSION_KEY);
    if (stored && !localStorage.getItem(SESSION_KEY)) localStorage.setItem(SESSION_KEY, stored);
    return stored;
  } catch {
    return null;
  }
}

export function loadClientSession(): ClientSession | null {
  const raw = readSessionRaw();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ClientSession> & {
      stage?: string;
      unlockedThrough?: string;
    };
    if (parsed.protocolVersion === CLASSROOM_PROTOCOL) validateClassroomSession(parsed);
    const rawStage = String(parsed.stage ?? '');
    const rawUnlocked = String(parsed.unlockedThrough ?? '');
    const stage = rawStage === 'compare' ? 'results' : rawStage;
    const unlockedThrough = rawUnlocked === 'compare' ? 'results' : rawUnlocked;
    const capturesMax = typeof parsed.capturesMax === 'number'
      ? parsed.capturesMax
      : (typeof parsed.capturesPerRound === 'number' ? parsed.capturesPerRound : 1);
    const capturesMin = typeof parsed.capturesMin === 'number' ? parsed.capturesMin : capturesMax;
    const obstacleCount = clampStudyCount(parsed.obstacleCount, DEFAULT_OBSTACLE_COUNT, 1, MAX_OBSTACLE_COUNT);
    const startingLives = clampStudyCount(parsed.startingLives, DEFAULT_STARTING_LIVES, 1, MAX_STARTING_LIVES);
    if (stage !== 'capture' && stage !== 'review' && stage !== 'game' && stage !== 'results' && stage !== 'done') return null;
    if (unlockedThrough !== 'capture' && unlockedThrough !== 'review' && unlockedThrough !== 'game' && unlockedThrough !== 'results') return null;
    return {
      classroom: parsed.classroom, practiceSequence: parsed.practiceSequence,
      repeatRoundsVersion: parsed.repeatRoundsVersion, canStartNextRound: parsed.canStartNextRound,
      finalizationReceipt: parsed.finalizationReceipt, finalizationReceiptDigest: parsed.finalizationReceiptDigest,
      protocolVersion: parsed.protocolVersion ?? 'legacy-fixed-v1',
      conditionOrder: parsed.conditionOrder, visit: parsed.visit, officialSequence: parsed.officialSequence, protocolState: parsed.protocolState ?? null, groupCode: parsed.groupCode, memberCode: parsed.memberCode,
      participantId: String(parsed.participantId ?? ''),
      isTestParticipant: parsed.isTestParticipant === true,
      experimentId: String(parsed.experimentId ?? ''),
      experimentName: String(parsed.experimentName ?? ''),
      sessionId: parsed.sessionId || `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      generation: typeof parsed.generation === 'number' ? parsed.generation : 1,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
      repetitions: Number(parsed.repetitions) || 1,
      capturesMin,
      capturesMax,
      capturesPerRound: capturesMax,
      obstacleCount,
      startingLives,
      round: Number(parsed.round) || 1,
      modelRevisionId: typeof parsed.modelRevisionId === 'string' ? parsed.modelRevisionId : null,
      condition: parsed.condition === 'button' || parsed.condition === 'threshold'
        ? parsed.condition
        : parsed.manualTrigger ? 'button' : 'threshold',
      manualTrigger: Boolean(parsed.manualTrigger),
      status: parsed.status === 'completed' || parsed.status === 'assigned' ? parsed.status : 'in_progress',
      stage,
      unlockedThrough,
      trials: Array.isArray(parsed.trials) ? parsed.trials : [],
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
      pendingReplacements: Array.isArray(parsed.pendingReplacements) ? parsed.pendingReplacements : [],
      openCapture: parsed.openCapture ?? null,
      trainingRun: parsed.trainingRun ?? null,
    };
  } catch {
    return null;
  }
}

export function saveClientSession(session: ClientSession) {
  if (session.protocolVersion === CLASSROOM_PROTOCOL) {
    validateClassroomSession(session);
    const raw = JSON.stringify({ ...session, updatedAt: Date.now() });
    localStorage.setItem(SESSION_KEY, raw);
    if (localStorage.getItem(SESSION_KEY) !== raw) throw new Error('Classroom session was not confirmed in durable browser storage.');
    return;
  }
  const stamped = { ...session, updatedAt: Date.now() };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(stamped));
  } catch {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(stamped));
  }
}

export function clearClientSession() {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
}

export function loadAdminPin() {
  return sessionStorage.getItem(PIN_KEY) ?? '';
}

export function saveAdminPin(pin: string) {
  sessionStorage.setItem(PIN_KEY, pin);
}

export function clearAdminPin() {
  sessionStorage.removeItem(PIN_KEY);
}

async function request<T>(path: string, init?: RequestInit, pin?: string): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set('Content-Type', 'application/json');
  if (pin) headers.set('x-admin-pin', pin);
  const response = await fetch(path, { ...init, headers });
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  const payload = text ? JSON.parse(text) as { error?: string } : {};
  if (!response.ok) throw new Error(payload.error || 'The study desk could not complete that request.');
  return payload as T;
}

export type JoinedSession = Omit<ClientSession, 'stage' | 'trials' | 'manualTrigger' | 'unlockedThrough' | 'pendingReplacements' | 'openCapture' | 'trainingRun' | 'updatedAt' | 'sessionId' | 'runs'> & {
  sessionId?: string | null;
  manualTrigger?: boolean;
  runs?: StoredGameRun[];
  restored?: RestoredSession | null;
};
export function joinStudy(id: string) {
  return request<JoinedSession>('/api/study/join', {
    method: 'POST',
    body: JSON.stringify({ id }),
  });
}

export function openEntryStatus() { return request<{ open: boolean }>('/api/study/entry'); }
export function claimNextId() { return request<{ id: string }>('/api/study/entry/claim', { method: 'POST', body: JSON.stringify({}) }); }
export function lookupId(id: string) { return request<{ id: string; state: 'new' | 'in progress' | 'finished' }>('/api/study/entry/lookup', { method: 'POST', body: JSON.stringify({ id }) }); }

export interface NextRoundSource {
  id: string; experimentId: string; generation: number; condition: Assignment;
  fromRound: number; fromSessionId: string; requestId: string; finalizationReceiptDigest: string;
}
export interface NextRoundReceipt {
  repeatRoundsVersion: 1; participantId: string; experimentId: string; generation: number; condition: Assignment;
  fromRound: number; fromSessionId: string; round: number; sessionId: string; status: 'in_progress'; requestId: string;
}
export function startNextRound(source: NextRoundSource) {
  return request<NextRoundReceipt>('/api/study/protocol/next-round', { method: 'POST', body: JSON.stringify(source) });
}

export function saveGameRun(id: string, run: StoredGameRun) {
  return request<{ ok: boolean }>('/api/study/runs', {
    method: 'POST',
    body: JSON.stringify({ id, run }),
  });
}

export function saveRound(id: string, round: number, trials: StoredTrial[], scope?: Pick<ClientSession, 'generation' | 'condition' | 'sessionId'>) {
  return request<{ status: ParticipantStatus; round: number; repetitions: number; condition: Assignment }>('/api/study/progress', {
    method: 'POST',
    body: JSON.stringify({ id, round, trials, ...scope }),
  });
}

export function confirmCollectionSurvey(session: ClientSession, pin: string) {
  return request<ProtocolState>('/api/study/protocol/survey', { method: 'POST', body: JSON.stringify({ id: session.participantId, generation: session.generation, round: session.round, condition: session.condition, sessionId: session.sessionId, confirmed: true }) }, pin);
}

export function getDeviceIdentity(pin: string) {
  return request<{device: DeviceIdentity}>('/api/study/device', undefined, pin);
}
export function updateDeviceIdentity(pin: string, label: string) {
  return request<{device: DeviceIdentity}>('/api/study/device', {method:'PATCH', body:JSON.stringify({label})}, pin);
}
export function decideGesturePractice(session: ClientSession, pin: string, action: 'skip' | 'require', reason: string) {
  if (!pin.trim() || !reason.trim()) return Promise.reject(new Error('Researcher PIN and reason are required.'));
  validateClassroomSession(session);
  return request<ProtocolState>('/api/study/protocol/practice/decision', {method:'POST',body:JSON.stringify({
    id:session.participantId,sessionId:session.sessionId,generation:session.generation,round:session.round,condition:session.condition,action,reason,
  })}, pin);
}

export function skipGesturePractice(session: ClientSession, pin: string) {
  if (!pin.trim()) return Promise.reject(new Error('Researcher PIN is required to skip gesture practice.'));
  return request<ProtocolState>('/api/study/protocol/practice/skip', { method: 'POST', body: JSON.stringify({
    id: session.participantId, sessionId: session.sessionId, generation: session.generation,
    round: session.round, condition: session.condition,
  }) }, pin);
}

export function lockOfficialDataset(session: ClientSession, revisionId: string) {
  return request<ProtocolState>('/api/study/protocol/lock', { method: 'POST', body: JSON.stringify({ id: session.participantId, generation: session.generation, round: session.round, condition: session.condition, sessionId: session.sessionId, sampleIds: session.trials.map(t=>t.id), revisionId }) });
}

export function signInAdmin(pin: string) {
  return request<{ ok: boolean }>('/api/study/auth', {
    method: 'POST',
    body: JSON.stringify({ pin }),
  });
}

export function listExperiments(pin: string) {
  return request<{ experiments: Experiment[] }>('/api/study/experiments', undefined, pin);
}

export function createExperiment(pin: string, input: {
  classroomId?: string; classroomSessionId?: string; assignedCondition?: Assignment; introductionUrl?: string | null;
  protocolVersion?: 'classroom-between-subject-v1' | 'between-subject-v2' | 'between-subject-v1' | 'within-subject-v1' | 'legacy-fixed-v1';
  name: string;
  repetitions: number;
  capturesMin: number;
  capturesMax: number;
  obstacleCount?: number;
  startingLives?: number;
  notes: string;
}) {
  return request<Experiment>('/api/study/experiments', {
    method: 'POST',
    body: JSON.stringify(input),
  }, pin);
}

export function updateExperiment(pin: string, id: string, patch: Partial<{
  classroomId: string; classroomSessionId: string; assignedCondition: Assignment; introductionUrl: string | null;
  name: string;
  notes: string;
  status: ExperimentStatus;
  repetitions: number;
  capturesMin: number;
  capturesMax: number;
  obstacleCount: number;
  startingLives: number;
}>) {
  return request<Experiment>(`/api/study/experiments/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  }, pin);
}

export function deleteExperiment(pin: string, id: string) {
  return request<{ ok: boolean }>(`/api/study/experiments/${encodeURIComponent(id)}`, { method: 'DELETE' }, pin);
}

export function listParticipants(pin: string, experimentId: string) {
  return request<{ participants: Participant[]; rounds: RoundLog[]; saveAlerts?: SaveAlert[] }>(
    `/api/study/participants?experimentId=${encodeURIComponent(experimentId)}`,
    undefined,
    pin,
  );
}

export function generateParticipants(pin: string, input: { experimentId: string; count: number; assignment: 'balanced' | Assignment; isTestParticipant?: boolean; groupCode?: string }) {
  return request<{ participants: Participant[] }>('/api/study/participants/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  }, pin);
}

export function updateParticipant(pin: string, id: string, condition: Assignment) {
  return request<Participant>(`/api/study/participants/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ condition }),
  }, pin);
}

export function resetParticipant(pin: string, id: string) {
  return request<Participant>(`/api/study/participants/${encodeURIComponent(id)}/reset`, { method: 'POST' }, pin);
}

export function deleteParticipant(pin: string, id: string) {
  return request<{ ok: boolean }>(`/api/study/participants/${encodeURIComponent(id)}`, { method: 'DELETE' }, pin);
}

export async function downloadRoster(pin: string, experimentId: string) {
  const response = await fetch(`/api/study/export/${encodeURIComponent(experimentId)}`, {
    headers: { 'x-admin-pin': pin },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({ error: 'Could not export the roster.' }));
    throw new Error(payload.error || 'Could not export the roster.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${experimentId}-participants.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadStudyData(pin: string, experimentId: string) {
  const response = await fetch(`/api/study/export/${encodeURIComponent(experimentId)}/collection`, {
    headers: { 'x-admin-pin': pin },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({ error: 'Could not export the study data.' }));
    throw new Error(payload.error || 'Could not export the study data.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${experimentId}-study-data.zip`;
  anchor.click();
  URL.revokeObjectURL(url);
}
