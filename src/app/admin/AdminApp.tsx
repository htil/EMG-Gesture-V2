import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  FlaskConical,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import DarkSelect from '../study/DarkSelect';
import OpenEntryPanel from './OpenEntryPanel';
import { ClassroomConfiguration, ClassroomSessionForm, OfflineSurfaceSetup, CLASSROOM_PROTOCOL, displayId, isRehearsalSurface, type SurfaceIdentity } from './ClassroomSetup';
import {
  clearAdminPin,
  createExperiment,
  deleteExperiment,
  deleteParticipant,
  downloadRoster,
  downloadStudyData,
  generateParticipants,
  listExperiments,
  listParticipants,
  loadAdminPin,
  resetParticipant,
  saveAdminPin,
  signInAdmin,
  updateExperiment,
  updateParticipant,
  DEFAULT_OBSTACLE_COUNT,
  DEFAULT_STARTING_LIVES,
  MAX_OBSTACLE_COUNT,
  MAX_STARTING_LIVES,
  type Assignment,
  type Experiment,
  type Participant,
  type RoundLog,
  type SaveAlert,
} from '../study/api';

const STATUS_LABEL = {
  assigned: 'Not started',
  in_progress: 'In progress',
  completed: 'Finished',
} as const;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs text-slate-400">
      {label}
      <div className="mt-2">{children}</div>
    </label>
  );
}

import { isPilotProtocol } from '../study/api';

const inputClass = 'w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-200/40';

function recoverySummary(participant: Participant, alert?: SaveAlert) {
  if (alert) return `Save warning: ${alert.pending} pending`;
  const history = participant.roundHistory;
  if (history) {
    if ([...history.visits, ...history.checkpoints, ...history.finalizations, ...history.advances].some(entry => !entry.record)) return 'History evidence unavailable';
    if (history.finalizations.some(entry => entry.record?.committed === false)) return 'Finalization journal pending';
    if (history.advances.some(entry => entry.record?.committed === false)) return 'Round advance journal pending';
  }
  if (participant.status === 'completed') return participant.repeatRoundsVersion === 1
    ? participant.canStartNextRound ? 'Submitted; next round available' : 'Submitted; next round unavailable'
    : 'Completed';
  const checkpoint = history?.checkpoints.find(entry => entry.record?.round === participant.currentRound && entry.record.generation === history.generation)?.record;
  return checkpoint ? `Current checkpoint: ${checkpoint.stage}` : participant.status === 'assigned' ? 'Not started' : 'No recovery status reported';
}

function ParticipantHistory({ participant }: { participant: Participant }) {
  const history = participant.roundHistory;
  const submitted = new Set(history?.finalizations.filter(entry => entry.record?.committed).map(entry => {
    const request = entry.record!.payload.request;
    return JSON.stringify([request.generation, request.round, request.sessionId]);
  }));
  return <details aria-label={`Round history for ${participant.id}`} className="mt-2 text-xs">
    <summary className="cursor-pointer text-amber-100">Round history</summary>
    {history ? <div className="mt-2 max-h-80 space-y-2 overflow-y-auto pr-2">
      <p>Generation {history.generation}{participant.sessionId ? ` · Current session ${participant.sessionId}` : ''}</p>
      <p className="font-medium">Visits</p>
      {history.visits.length === 0 && <p>No saved visits yet.</p>}
      {history.visits.map(entry => <p key={entry.path}>{entry.record
        ? <>Round {entry.record.visit} · {submitted.has(JSON.stringify([entry.record.generation, entry.record.visit, entry.record.sessionId])) ? 'Submitted' : entry.record.visit === participant.currentRound && participant.status === 'in_progress' ? 'Active' : 'Recorded'} · session {entry.record.sessionId ?? 'not bound'} · {entry.path}</>
        : <>Unavailable: {entry.path}</>}</p>)}
      <p className="font-medium">Checkpoints</p>
      {history.checkpoints.map(entry => <p key={entry.path}>{entry.record ? <>Round {entry.record.round} · {entry.record.stage} · {entry.path}</> : <>Unavailable: {entry.path}</>}</p>)}
      <p className="font-medium">Submission receipts</p>
      {history.finalizations.map(entry => <p key={entry.path}>{entry.record ? <>{entry.record.committed ? 'Committed' : 'Pending'} · {entry.path}</> : <>Unavailable: {entry.path}</>}</p>)}
      <p className="font-medium">Round advances</p>
      {history.advances.map(entry => <p key={entry.path}>{entry.record ? <>{entry.record.committed ? 'Committed' : 'Pending'} · {entry.path}</> : <>Unavailable: {entry.path}</>}</p>)}
    </div> : <p className="mt-2">History not provided by the server.</p>}
  </details>;
}

export default function AdminApp() {
  const [pin, setPin] = useState(loadAdminPin);
  const [authed, setAuthed] = useState(false);
  const [authError, setAuthError] = useState('');
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [rounds, setRounds] = useState<RoundLog[]>([]);
  const [saveAlerts, setSaveAlerts] = useState<SaveAlert[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draftName, setDraftName] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [draftRepetitions, setDraftRepetitions] = useState(1);
  const [draftMin, setDraftMin] = useState(8);
  const [draftMax, setDraftMax] = useState(8);
  const [draftObstacleCount, setDraftObstacleCount] = useState(DEFAULT_OBSTACLE_COUNT);
  const [draftLives, setDraftLives] = useState(DEFAULT_STARTING_LIVES);
  const [newName, setNewName] = useState('');
  const [groupCode, setGroupCode] = useState('');
  const [generateCount, setGenerateCount] = useState(8);
  const [isTestParticipant, setIsTestParticipant] = useState(false);
  // Classroom sessions make the researcher choose rehearsal vs. real study explicitly (no default), then confirm what gets locked.
  const [participantType, setParticipantType] = useState<'test' | 'study' | null>(null);
  const [confirmIssue, setConfirmIssue] = useState(false), [labelDirty, setLabelDirty] = useState(false);
  useEffect(() => { setParticipantType(null); setConfirmIssue(false); }, [selectedId]);
  const [assignment, setAssignment] = useState<'balanced' | Assignment>('balanced');
  const [busy, setBusy] = useState(false);
  const [deviceIdentity, setDeviceIdentity] = useState<SurfaceIdentity | null>(null);
  const [draftClassroomId, setDraftClassroomId] = useState('');
  const [draftClassroomSessionId, setDraftClassroomSessionId] = useState('');
  const [draftClassroomCondition, setDraftClassroomCondition] = useState<Assignment>('button');
  const [draftIntroductionUrl, setDraftIntroductionUrl] = useState('');

  const selected = experiments.find((experiment) => experiment.id === selectedId) ?? null;
  const classroomProtocol = selected?.protocolVersion === CLASSROOM_PROTOCOL;
  const classroomLocked = classroomProtocol && selected?.configurationLocked !== false;

  const refreshExperiments = async (activePin: string, preferId?: string) => {
    const payload = await listExperiments(activePin);
    setExperiments(payload.experiments);
    setSelectedId((current) => preferId || current || payload.experiments[0]?.id || null);
  };

  const refreshParticipants = async (activePin: string, experimentId: string) => {
    const payload = await listParticipants(activePin, experimentId);
    setParticipants(payload.participants);
    setRounds(payload.rounds);
    setSaveAlerts(payload.saveAlerts ?? []);
  };

  useEffect(() => {
    const stored = loadAdminPin();
    if (!stored) return;
    listExperiments(stored)
      .then((payload) => {
        setAuthed(true);
        setExperiments(payload.experiments);
        setSelectedId(payload.experiments[0]?.id ?? null);
      })
      .catch(() => {
        clearAdminPin();
        setPin('');
      });
  }, []);

  useEffect(() => {
    if (!selected) return;
    setDraftName(selected.name);
    setDraftNotes(selected.notes);
    setDraftRepetitions(selected.repetitions);
    setDraftMin(selected.capturesMin);
    setDraftMax(selected.capturesMax);
    setDraftObstacleCount(selected.obstacleCount ?? DEFAULT_OBSTACLE_COUNT);
    setDraftLives(selected.startingLives ?? DEFAULT_STARTING_LIVES);
    setDraftClassroomId(selected.classroom?.classroomId ?? '');
    setDraftClassroomSessionId(selected.classroom?.classroomSessionId ?? '');
    setDraftClassroomCondition(selected.classroom?.assignedCondition ?? 'button');
    setDraftIntroductionUrl(selected.classroom?.introductionUrl ?? '');
  }, [selected]);

  useEffect(() => {
    if (!authed || !selectedId) return undefined;
    let stopped = false;
    const load = () => {
      refreshParticipants(pin, selectedId).catch((loadError: Error) => {
        if (!stopped) setError(loadError.message);
      });
    };
    load();
    const timer = window.setInterval(load, 10000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [authed, pin, selectedId]);

  const balance = useMemo(() => {
    const button = participants.filter((participant) => participant.condition === 'button').length;
    const threshold = participants.filter((participant) => participant.condition === 'threshold').length;
    return { button, threshold };
  }, [participants]);

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError('');
    try {
      await signInAdmin(pin);
      saveAdminPin(pin);
      setAuthed(true);
      await refreshExperiments(pin);
    } catch (signInError) {
      setAuthError(signInError instanceof Error ? signInError.message : 'Could not sign in.');
    }
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'That change could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (value: string) => {
    await navigator.clipboard.writeText(value);
    setNotice('Copied.');
  };

  if (!authed) {
    return (
      <div className="min-h-screen bg-[#07060b] text-slate-100">
        <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-200/10 text-amber-200">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-white">Study desk</p>
              <p className="text-xs text-slate-500">Organizer sign-in</p>
            </div>
          </div>
          <form onSubmit={(event) => void signIn(event)} className="rounded-[28px] border border-white/10 bg-slate-950/80 p-6">
            <Field label="Admin pin">
              <input type="password" value={pin} onChange={(event) => setPin(event.target.value)} className={inputClass} autoFocus />
            </Field>
            {authError && <p className="mt-3 text-sm text-rose-300">{authError}</p>}
            <button type="submit" className="mt-5 w-full rounded-2xl bg-amber-200 px-4 py-3 text-sm font-medium text-slate-950">Enter desk</button>
          </form>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#07060b] text-slate-100">
      <header className="border-b border-white/8 bg-[#07060b]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 md:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-200/10 text-amber-200">
              <FlaskConical className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-medium text-white">Study desk</p>
              <p className="text-[11px] text-slate-500">IDs, assignment, and round progress</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              clearAdminPin();
              setAuthed(false);
              setPin('');
            }}
            className="rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-400"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-5 px-4 py-6 lg:grid-cols-[280px_minmax(0,1fr)] md:px-6">
        <aside className="space-y-4">
          <OfflineSurfaceSetup pin={pin} onDevice={setDeviceIdentity} onDirtyChange={setLabelDirty} />
          <ClassroomSessionForm deviceReady={!!deviceIdentity && !labelDirty} blockedReason={labelDirty ? 'Save or revert the device label first.' : 'Loading this Surface…'} busy={busy} onCreate={async input => {
            setBusy(true); setError(''); setNotice('');
            try {
              const created = await createExperiment(pin, input);
              await refreshExperiments(pin, created.id);
              setNotice('Offline classroom session created. Verify settings on every Surface before generating IDs.');
            } finally { setBusy(false); }
          }} />
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
            <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">Experiments</p>
            <div className="mt-3 space-y-2">
              {experiments.map((experiment) => (
                <button
                  key={experiment.id}
                  type="button"
                  onClick={() => setSelectedId(experiment.id)}
                  className={`w-full rounded-2xl border px-3 py-3 text-left ${selectedId === experiment.id ? 'border-amber-200/30 bg-amber-200/10' : 'border-white/8 hover:bg-white/[0.03]'}`}
                >
                  <span className="block text-sm text-white">{experiment.name}</span>
                  <span className="mt-1 block text-[11px] text-slate-500">
                    {experiment.participantCount} IDs · {experiment.status === 'active' ? 'Open' : 'Closed'}
                  </span>
                </button>
              ))}
              {experiments.length === 0 && <p className="text-sm text-slate-500">No experiments yet.</p>}
            </div>
          </section>

          <form
            className="rounded-3xl border border-white/10 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const created = await createExperiment(pin, {
                  name: newName,
                  protocolVersion: 'between-subject-v2',
                  repetitions: 1,
                  capturesMin: 8,
                  capturesMax: 8,
                  obstacleCount: DEFAULT_OBSTACLE_COUNT,
                  startingLives: DEFAULT_STARTING_LIVES,
                  notes: '',
                });
                setNewName('');
                await refreshExperiments(pin, created.id);
                setNotice('Experiment created.');
              });
            }}
          >
            <p className="mb-3 text-xs leading-5 text-slate-400">Legacy experiment tools. Use Create classroom session above for the new classroom study.</p>
            <Field label="New legacy experiment">
              <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Neutral session name" className={inputClass} />
            </Field>
            <button type="submit" disabled={busy || !newName.trim()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-white px-3 py-2.5 text-xs font-medium text-slate-950 disabled:opacity-40">
              <Plus className="h-3.5 w-3.5" /> Create
            </button>
          </form>
        </aside>

        {selected && (
          <section className="space-y-5">
            <div className="rounded-[28px] border border-white/10 bg-slate-950/60 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] text-slate-500">{selected.id}</p>
                  <h1 className="mt-1 text-2xl font-light text-white">{selected.name}</h1>
                  <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
                    Participants only see this name and their ID. The button or threshold assignment stays on this desk.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void run(() => downloadRoster(pin, selected.id))} className="flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300">
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </button>
                  <button type="button" onClick={() => void run(() => downloadStudyData(pin, selected.id))} className="flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300">
                    <Download className="h-3.5 w-3.5" /> Export study data
                  </button>
                  <button
                    type="button"
                    onClick={() => void run(async () => {
                      await deleteExperiment(pin, selected.id);
                      setSelectedId(null);
                      setParticipants([]);
                      await refreshExperiments(pin);
                    })}
                    className="rounded-xl border border-rose-300/20 px-3 py-2 text-xs text-rose-200"
                  >
                    Delete
                  </button>
                </div>
              </div>

              {selected.protocolVersion === CLASSROOM_PROTOCOL && (selected.classroom
                ? <ClassroomConfiguration classroom={selected.classroom} locked={selected.configurationLocked !== false} />
                : <p role="alert" className="my-4 text-rose-200">Classroom configuration is unavailable. Do not generate IDs or begin collection.</p>)}
              {classroomProtocol && <div className="my-4 grid gap-3 md:grid-cols-2">
                <Field label="Classroom / cohort ID"><input aria-label="Classroom ID" disabled={classroomLocked} value={draftClassroomId} maxLength={120} onChange={event => setDraftClassroomId(event.target.value)} className={inputClass} /></Field>
                <Field label="Classroom meeting / session ID"><input aria-label="Classroom session ID" disabled={classroomLocked} value={draftClassroomSessionId} maxLength={120} onChange={event => setDraftClassroomSessionId(event.target.value)} className={inputClass} /></Field>
                <Field label="Assigned method for entire classroom"><select aria-label="Classroom assigned condition" disabled={classroomLocked} value={draftClassroomCondition} onChange={event => setDraftClassroomCondition(event.target.value as Assignment)} className={inputClass}><option value="button">Button Start</option><option value="threshold">Threshold Start</option></select></Field>
                <Field label="Optional public introduction link"><input aria-label="Introduction link" type="url" disabled={classroomLocked} value={draftIntroductionUrl} onChange={event => setDraftIntroductionUrl(event.target.value)} className={inputClass} placeholder="HTTPS, or offline text fallback" /></Field>
              </div>}
              <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Name">
                  <input value={draftName} onChange={(event) => setDraftName(event.target.value)} className={inputClass} />
                </Field>
                <Field label={(classroomProtocol || selected.protocolVersion === 'between-subject-v2' || selected.protocolVersion === 'between-subject-v1') ? 'Conditions per participant' : selected.protocolVersion === 'within-subject-v1' ? 'Historical visits' : 'Legacy loop count (n)'}>
                  <input disabled={classroomProtocol || isPilotProtocol(selected.protocolVersion)} type="number" min={1} max={30} value={draftRepetitions} onChange={(event) => setDraftRepetitions(Number(event.target.value))} className={inputClass} />
                </Field>
                <Field label={classroomProtocol ? 'Measured examples per gesture' : isPilotProtocol(selected.protocolVersion) ? 'Exact retained samples per gesture' : 'Minimum samples per gesture'}>
                  <input aria-label={classroomProtocol ? 'Measured examples per gesture' : undefined} disabled={classroomLocked} type="number" min={1} max={20} value={draftMin} onChange={(event) => { setDraftMin(Number(event.target.value)); if (classroomProtocol || isPilotProtocol(selected.protocolVersion)) setDraftMax(Number(event.target.value)); }} className={inputClass} />
                </Field>
                <Field label="Maximum samples per gesture">
                  <input disabled={classroomProtocol || isPilotProtocol(selected.protocolVersion)} type="number" min={1} max={20} value={draftMax} onChange={(event) => setDraftMax(Number(event.target.value))} className={inputClass} />
                </Field>
                <Field label={classroomProtocol ? 'Measured game trials (balanced total)' : 'Obstacles per run'}>
                  <input aria-label={classroomProtocol ? 'Measured game trials' : undefined} disabled={classroomLocked || (!classroomProtocol && isPilotProtocol(selected.protocolVersion))} type="number" min={classroomProtocol ? 2 : 1} step={classroomProtocol ? 2 : 1} max={MAX_OBSTACLE_COUNT} value={draftObstacleCount} onChange={(event) => setDraftObstacleCount(Number(event.target.value))} className={inputClass} />
                </Field>
                <Field label="Lives">
                  <input disabled={classroomLocked} type="number" min={1} max={MAX_STARTING_LIVES} value={draftLives} onChange={(event) => setDraftLives(Number(event.target.value))} className={inputClass} />
                </Field>
                <Field label="Session access">
                  <DarkSelect
                    label="Session access"
                    value={selected.status}
                    options={[
                      { value: 'active', label: 'Open for IDs' },
                      { value: 'closed', label: 'Closed' },
                    ]}
                    onChange={(value) => void run(async () => {
                      await updateExperiment(pin, selected.id, { status: value as Experiment['status'] });
                      await refreshExperiments(pin, selected.id);
                    })}
                    triggerClassName="rounded-xl py-2.5 text-sm"
                  />
                </Field>
              </div>
              <p className="mt-3 text-xs leading-5 text-slate-500">
                {(selected.protocolVersion === 'between-subject-v2' || selected.protocolVersion === 'between-subject-v1') ? 'Between-subject: each participant completes one assigned method. Choose the exact retained quota before generating IDs; pilot small quotas to assess accuracy versus elapsed time. Settings freeze per participant. Brief guided Practice keeps three examples per gesture and review, without an extra training/game loop. The first measured model and balanced20 official run remain protected. Five minutes is a timing target, not a verified duration.' : selected.protocolVersion === 'within-subject-v1' ? 'Within-person AB/BA: same participant ID on both visits, independent condition datasets/models, exact quota (pilot default 8), Practice 3. Settings freeze when IDs are generated; edits apply to newly generated IDs only. Official Train locks examples/model; one balanced20 official run per condition, same saved sequence on both visits.' : 'Historical fixed-condition protocol. Its records are not converted to AB/BA. The minimum/maximum limits remain part of its original contract.'}
              </p>
              {selected.protocolVersion === 'between-subject-v2' && <p className="mt-3 text-xs leading-5 text-cyan-100">Pre/Post v2: external Pre before activity, external Post after Submit; no app survey checkpoint or response verification. Rest calibration is mandatory for every participant. After calibration, a researcher PIN can log Skip gesture practice before the first measured sample. Completed/skipped Practice never transfers examples or models; measured quota and the locked official model/20-trial activity remain required. Historical v1 records keep their original survey gate.</p>}
              <Field label="Notes">
                <textarea value={draftNotes} onChange={(event) => setDraftNotes(event.target.value)} rows={2} className={inputClass} />
              </Field>
              <button
                type="button"
                disabled={busy || classroomLocked}
                onClick={() => void run(async () => {
                  await updateExperiment(pin, selected.id, {
                    name: draftName,
                    notes: draftNotes,
                    ...(draftRepetitions !== selected.repetitions ? { repetitions: draftRepetitions } : {}),
                    ...(draftMin !== selected.capturesMin || draftMax !== selected.capturesMax ? { capturesMin: draftMin, capturesMax: draftMax } : {}),
                    ...(draftObstacleCount !== selected.obstacleCount ? { obstacleCount: draftObstacleCount } : {}),
                    ...(draftLives !== selected.startingLives ? { startingLives: draftLives } : {}),
                    ...(classroomProtocol ? {
                      ...(draftClassroomId !== selected.classroom?.classroomId ? { classroomId: draftClassroomId } : {}),
                      ...(draftClassroomSessionId !== selected.classroom?.classroomSessionId ? { classroomSessionId: draftClassroomSessionId } : {}),
                      ...(draftClassroomCondition !== selected.classroom?.assignedCondition ? { assignedCondition: draftClassroomCondition } : {}),
                      ...((draftIntroductionUrl || null) !== selected.classroom?.introductionUrl ? { introductionUrl: draftIntroductionUrl || null } : {}),
                    } : {}),
                  });
                  await refreshExperiments(pin, selected.id);
                  setNotice('Experiment saved.');
                })}
                className="mt-4 rounded-xl bg-amber-200 px-4 py-2.5 text-xs font-medium text-slate-950 disabled:opacity-40"
              >
                Save experiment
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              {[
                ['IDs', participants.length],
                ['Button', balance.button],
                ['Threshold', balance.threshold],
                ['Finished', participants.filter((participant) => participant.status === 'completed').length],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <p className="text-[10px] uppercase tracking-[0.16em] text-slate-500">{label}</p>
                  <p className="mt-2 text-2xl tabular-nums text-white">{value}</p>
                </div>
              ))}
            </div>

            <section className="rounded-[28px] border border-white/10 p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-white">Hand out IDs</h2>
                  <p className="mt-1 text-xs text-slate-500">{(selected.protocolVersion === 'between-subject-v2' || selected.protocolVersion === 'between-subject-v1') ? 'Balanced assignment splits participants between Button and Automatic. Each ID has its own dataset/model and completes one condition only.' : selected.protocolVersion === 'within-subject-v1' ? 'Balanced order assigns Button then Automatic / Automatic then Button across stable people. Keep each ID for both visits.' : 'Legacy balanced assignment splits fixed conditions across IDs.'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(participants.map((participant) => displayId(participant.id)).join('\n'))}
                  className="flex items-center gap-2 text-xs text-amber-100"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" /> Copy all IDs
                </button>
              </div>
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <Field label="Group code (optional; case preserved)">
                  <input value={groupCode} onChange={event=>setGroupCode(event.target.value)} className={inputClass} autoCapitalize="none" />
                </Field>
                <Field label="How many">
                  <input type="number" min={1} max={200} value={generateCount} onChange={(event) => setGenerateCount(Number(event.target.value))} className={`${inputClass} w-28`} />
                </Field>
                {!classroomProtocol && <Field label="Assignment">
                  <div className="w-44">
                    <DarkSelect
                      label="Assignment"
                      value={assignment}
                      options={[
                        { value: 'balanced', label: 'Balanced' },
                        { value: 'button', label: selected.protocolVersion === 'within-subject-v1' ? 'Button then Automatic' : 'Button only' },
                        { value: 'threshold', label: selected.protocolVersion === 'within-subject-v1' ? 'Automatic then Button' : 'Threshold only' },
                      ]}
                      onChange={(value) => setAssignment(value as typeof assignment)}
                      triggerClassName="rounded-xl py-2.5 text-sm"
                    />
                  </div>
                </Field>}
                {classroomProtocol && <p className="pb-3 text-xs text-cyan-100">Inherited method: {selected.classroom?.assignedCondition === 'button' ? 'Button Start' : 'Threshold Start'}</p>}
                {classroomProtocol && <div role="group" aria-label="Participant type" className="pb-3">
                  <p className="mb-1.5 text-xs text-slate-300">Participant type (required)</p>
                  <div className="flex gap-2">
                    {([['test', 'Rehearsal / test'], ['study', 'Real study']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={participantType === value} disabled={busy || (deviceIdentity?.letter !== undefined && (isRehearsalSurface(deviceIdentity.letter) !== (value === 'test')))} onClick={() => { setParticipantType(value); setConfirmIssue(false); }} className={`rounded-xl border px-3 py-2.5 text-xs ${participantType === value ? 'border-amber-200/60 bg-amber-200/15 text-amber-100' : 'border-white/15 text-slate-300'}`}>{label}</button>)}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">{deviceIdentity?.letter !== undefined ? (isRehearsalSurface(deviceIdentity.letter) ? `Surface ${deviceIdentity.letter} is a rehearsal Surface (X–Z): test IDs only.` : `Surface ${deviceIdentity.letter} is a real-study Surface (A–W): real IDs only. Rehearse on a Surface set to X, Y or Z.`) + ' ' : ''}{participantType === 'test' ? 'Mock and debug controls; data is labeled test/demo.' : participantType === 'study' ? 'Uses the Ganglion; data is labeled as participant data.' : 'Choose one before generating IDs.'}</p>
                </div>}
                <button
                  type="button"
                  disabled={busy || (classroomProtocol && (participantType === null || labelDirty))}
                  onClick={() => {
                    if (classroomProtocol) { setConfirmIssue(true); return; }
                    void run(async () => {
                      const created = await generateParticipants(pin, { experimentId: selected.id, count: generateCount, assignment, isTestParticipant, groupCode });
                      await refreshExperiments(pin, selected.id);
                      await refreshParticipants(pin, selected.id);
                      setNotice(`Created ${created.participants.length} ${isTestParticipant ? 'test/demo' : 'study'} IDs.`);
                    });
                  }}
                  className="rounded-xl bg-white px-4 py-2.5 text-xs font-medium text-slate-950 disabled:opacity-40"
                >
                  Generate IDs
                </button>
              </div>

              {classroomProtocol && confirmIssue && selected.classroom && participantType && <section aria-label="Confirm ID issuance" className="mt-4 space-y-2 rounded-2xl border border-amber-200/40 bg-amber-200/[0.06] p-4 text-sm text-slate-100">
                <p className="font-semibold text-amber-100">Confirm: generating IDs permanently locks this classroom configuration.</p>
                <p>Surface {deviceIdentity?.letter ?? 'letter not set'}{deviceIdentity?.label ? ` · ${deviceIdentity.label}` : ''}</p>
                <p>Classroom {selected.classroom.classroomId} · Meeting {selected.classroom.classroomSessionId}</p>
                <p>Method for every participant: {selected.classroom.assignedCondition === 'button' ? 'Button Start' : 'Threshold Start'}</p>
                <p>Practice: {selected.classroom.counts.practiceExamplesPerGesture} examples per gesture · {selected.classroom.counts.practiceGameTrials} practice trials</p>
                <p>Measured: {selected.classroom.counts.measuredExamplesPerGesture} examples per gesture · {selected.classroom.counts.measuredGameTrials} measured trials</p>
                <p>Allocation: {generateCount} IDs · {participantType === 'test' ? 'Rehearsal / test (Mock and debug allowed; labeled test/demo)' : 'Real study (Ganglion; labeled participant data)'}</p>
                <p className="text-xs text-slate-400">Setup fingerprint {selected.classroom.setupFingerprint}. Every Surface in this classroom must show the same fingerprint.</p>
                <div className="flex gap-2 pt-1">
                  <button type="button" disabled={busy} onClick={() => void run(async () => {
                    const created = await generateParticipants(pin, { experimentId: selected.id, count: generateCount, assignment: selected.classroom!.assignedCondition, isTestParticipant: participantType === 'test' });
                    setConfirmIssue(false);
                    await refreshExperiments(pin, selected.id);
                    await refreshParticipants(pin, selected.id);
                    setNotice(`Created ${created.participants.length} ${participantType === 'test' ? 'test/demo' : 'study'} IDs.`);
                  })} className="rounded-xl bg-amber-200 px-4 py-2.5 text-xs font-semibold text-slate-950 disabled:opacity-40">Confirm and generate IDs</button>
                  <button type="button" disabled={busy} onClick={() => setConfirmIssue(false)} className="rounded-xl border border-white/20 px-4 py-2.5 text-xs">Cancel</button>
                </div>
              </section>}

              {!classroomProtocol && <>
              <label className="mt-4 flex items-center gap-3 text-sm text-slate-200">
                <input type="checkbox" checked={isTestParticipant} disabled={busy} onChange={(event) => setIsTestParticipant(event.target.checked)} className="h-4 w-4 accent-amber-200" />
                Test/demo participants (Mock and debug controls)
              </label>
              <p className="mt-2 text-xs leading-5 text-slate-500">Unchecked creates study participants using Ganglion. This choice applies only to newly generated IDs; existing IDs and resets keep their original type. Exports label test/demo data separately.</p>
              </>}

              {saveAlerts.length > 0 && (
                <div className="mt-4 space-y-2">
                  {saveAlerts.map((alert) => (
                    <p key={alert.participantId} className="rounded-2xl border border-rose-300/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
                      Study data for {alert.participantId} is still not saving. {alert.pending} records are waiting.
                    </p>
                  ))}
                </div>
              )}

              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[960px] text-left text-sm">
                  <thead className="text-[10px] uppercase tracking-[0.16em] text-slate-500">
                    <tr>
                      <th className="pb-3 font-medium">ID</th>
                      <th className="pb-3 font-medium">Participant type</th>
                      <th className="pb-3 font-medium">Assignment</th>
                      <th className="pb-3 font-medium">Status</th>
                      <th className="pb-3 font-medium">Round</th>
                      <th className="pb-3 font-medium">Recovery status</th>
                      <th className="pb-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {participants.map((participant) => (
                      <tr key={participant.id} className="border-t border-white/8">
                        <td className="py-3 font-mono tracking-wider text-white">{displayId(participant.id)}{participant.groupCode && <span className="block text-xs text-slate-400">{participant.groupCode} / {participant.memberCode}</span>}</td>
                        <td className="py-3"><span className={`inline-block rounded-lg border px-2 py-1 text-xs ${participant.isTestParticipant === true ? 'border-amber-200/30 bg-amber-200/10 text-amber-100' : 'border-cyan-200/20 bg-cyan-200/5 text-cyan-100'}`}>{participant.isTestParticipant === true ? 'Test / demo' : 'Study / Ganglion'}</span></td>
                        <td className="py-3">
                          {participant.protocolVersion === CLASSROOM_PROTOCOL ? <p aria-label={`Inherited assignment for ${participant.id}`} className="w-36 text-xs text-cyan-100">{participant.condition === 'button' ? 'Button Start' : 'Threshold Start'}<span className="mt-1 block text-slate-400">Classroom inherited · no switching</span></p> : <div className={`w-36 ${participant.status !== 'assigned' || busy ? 'pointer-events-none opacity-60' : ''}`}>
                            <DarkSelect
                              label={`Assignment for ${participant.id}`}
                              value={participant.conditionOrder?.[0] ?? participant.condition}
                              options={[
                                { value: 'button', label: participant.protocolVersion === 'within-subject-v1' ? 'Button then Automatic' : 'Button' },
                                { value: 'threshold', label: participant.protocolVersion === 'within-subject-v1' ? 'Automatic then Button' : 'Threshold' },
                              ]}
                              onChange={(value) => void run(async () => {
                                await updateParticipant(pin, participant.id, value as Assignment);
                                await refreshParticipants(pin, selected.id);
                                await refreshExperiments(pin, selected.id);
                              })}
                              triggerClassName="rounded-lg px-2 py-1.5 text-xs"
                            />
                          </div>}
                        </td>
                        <td className="py-3 text-slate-300">{STATUS_LABEL[participant.status]}</td>
                        <td aria-label={`Round progress for ${participant.id}`} className="py-3 tabular-nums text-slate-300">
                          <p>Current round {participant.currentRound}</p>
                          <p>{participant.roundsCompleted} completed</p>
                          <ParticipantHistory participant={participant} />
                        </td>
                        <td aria-label={`Recovery status for ${participant.id}`} className="py-3 text-xs text-slate-300">
                          {recoverySummary(participant, saveAlerts.find(alert => alert.participantId === participant.id))}
                        </td>
                        <td className="py-3">
                          <div className="flex gap-1">
                            <button type="button" aria-label={`Copy ${participant.id}`} onClick={() => void copyText(participant.id)} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white">
                              <ClipboardCopy className="h-3.5 w-3.5" />
                            </button>
                            <button type="button" disabled={isPilotProtocol(participant.protocolVersion) && !participant.isTestParticipant} aria-label={`Reset ${participant.id}`} onClick={() => void run(async () => {
                              await resetParticipant(pin, participant.id);
                              await refreshParticipants(pin, selected.id);
                              await refreshExperiments(pin, selected.id);
                            })} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white">
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                            <button type="button" aria-label={`Remove ${participant.id}`} onClick={() => void run(async () => {
                              await deleteParticipant(pin, participant.id);
                              await refreshParticipants(pin, selected.id);
                              await refreshExperiments(pin, selected.id);
                            })} className="rounded-lg p-2 text-slate-500 hover:bg-rose-400/10 hover:text-rose-200">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {participants.length === 0 && <p className="py-8 text-sm text-slate-500">Generate IDs to give to participants.</p>}
                <p className="mt-3 text-xs text-slate-500">Recovery status reflects the last server response. Participant-browser pending saves are not visible here.</p>
              </div>
            </section>

            {classroomProtocol && <OpenEntryPanel pin={pin} />}

            <section className="rounded-[28px] border border-white/10 p-5">
              <h2 className="text-sm font-medium text-white">Completed rounds</h2>
              <div className="mt-4 space-y-2">
                {rounds.slice().reverse().slice(0, 12).map((round) => (
                  <div key={`${round.participantId}-${round.round}-${round.completedAt}`} className="flex items-center justify-between rounded-xl bg-white/[0.03] px-3 py-2 text-xs text-slate-400">
                    <span className="font-mono text-slate-200">{round.participantId}</span>
                    <span>Round {round.round}</span>
                    <span>Saved {round.savedCount ?? round.trialCount}</span>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                  </div>
                ))}
                {rounds.length === 0 && <p className="text-sm text-slate-500">Rounds appear here after a participant finishes a round. The saved count is how many samples they kept.</p>}
              </div>
            </section>

            {error && <p className="text-sm text-rose-300">{error}</p>}
            {notice && <p className="text-sm text-emerald-200">{notice}</p>}
          </section>
        )}
      </main>
    </div>
  );
}
