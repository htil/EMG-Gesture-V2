import { retryCollectionSave, subscribeCollectionStatus, whenCollectionSaved, type CollectionStatus } from './collection';
import { pendingRoundIntent, persistRoundSession } from './roundTransition';
import { whenPracticeSaved } from './practiceArchive';
import { listRejectedRecords, rejectedRecordsFile, setEntryParticipant } from './rejectedRecords';
import DismissibleNotice from './DismissibleNotice';
import { CLASSROOM_PROTOCOL, validateClassroomSession, decideGesturePractice, isPilotProtocol, openEntryStatus, claimNextId, lookupId } from './api';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Activity, ArrowRight } from 'lucide-react';
import {
  clampStudyCount,
  DEFAULT_OBSTACLE_COUNT,
  DEFAULT_STARTING_LIVES,
  joinStudy,
  loadClientSession,
  MAX_OBSTACLE_COUNT,
  MAX_STARTING_LIVES,
  saveClientSession,
  type ClientSession,
  type RestoredSession,
} from './api';

type JoinedSession = Awaited<ReturnType<typeof joinStudy>>;

export function pickSession(joined: JoinedSession, existing: ClientSession | null): ClientSession {
  const classroom = joined.protocolVersion === CLASSROOM_PROTOCOL;
  if(classroom) {
    const authoritative=joined.sessionId??joined.restored?.sessionId??joined.protocolState?.sessionId??undefined;
    validateClassroomSession({...joined,sessionId:authoritative});
    const state=joined.protocolState,p=state?.practice;
    if((joined.restored && joined.restored.sessionId!==authoritative) || !state || state.sessionId!==authoritative
      ||state.generation!==joined.generation||state.condition!==joined.condition||state.visit!==joined.round
      ||!p||!p.attemptId||!['required','in_progress','completed','skipped','not_required'].includes(p.status)
      ||p.sessionId!==authoritative||p.generation!==joined.generation||p.round!==joined.round||p.condition!==joined.condition) {
      throw new Error('Classroom practice/authoritative restore scope mismatch. Rejoin required.');
    }
  }
  const condition = joined.condition === 'button' || joined.condition === 'threshold'
    ? joined.condition
    : joined.manualTrigger ? 'button' : 'threshold';
  const generation = joined.generation ?? 1;
  const capturesMax = joined.capturesMax ?? joined.capturesPerRound ?? 1;
  const capturesMin = joined.capturesMin ?? capturesMax;
  const restored: RestoredSession | null = joined.restored
    && joined.restored.generation === generation
    && joined.restored.round === joined.round
    ? joined.restored
    : null;
  const local = existing
    && existing.participantId === joined.participantId
    && existing.experimentId === joined.experimentId
    && existing.condition === condition
    && existing.round === joined.round
    && (existing.generation ?? 1) === generation
    && (!classroom || existing.sessionId === joined.sessionId)
    && existing.status !== 'completed'
    ? existing
    : null;
  const joinedRuns = joined.repeatRoundsVersion === 1
    ? (joined.runs ?? []).filter(run => run.sessionId === joined.sessionId && run.round === joined.round
      && run.generation === generation && run.condition === condition)
    : joined.runs ?? [];
  const shared = {
    classroom: joined.classroom ? structuredClone(joined.classroom) : undefined, practiceSequence: joined.practiceSequence ? [...joined.practiceSequence] : undefined,
    repeatRoundsVersion: joined.repeatRoundsVersion, canStartNextRound: joined.canStartNextRound,
    finalizationReceipt: joined.finalizationReceipt, finalizationReceiptDigest: joined.finalizationReceiptDigest,
    protocolVersion: joined.protocolVersion, conditionOrder: joined.conditionOrder, visit: joined.visit, officialSequence: joined.officialSequence, protocolState: joined.protocolState, groupCode: joined.groupCode, memberCode: joined.memberCode,
    participantId: joined.participantId,
    isTestParticipant: joined.isTestParticipant === true,
    experimentId: joined.experimentId,
    experimentName: joined.experimentName,
    generation,
    repetitions: joined.repetitions,
    capturesMin,
    capturesMax,
    capturesPerRound: capturesMax,
    obstacleCount: clampStudyCount(joined.obstacleCount, DEFAULT_OBSTACLE_COUNT, 1, MAX_OBSTACLE_COUNT),
    startingLives: clampStudyCount(joined.startingLives, DEFAULT_STARTING_LIVES, 1, MAX_STARTING_LIVES),
    round: joined.round,
    condition,
    manualTrigger: Boolean(joined.manualTrigger),
    status: 'in_progress' as const,
  };
  if (joined.status === 'completed' && joined.repeatRoundsVersion === 1) {
    if (!joined.sessionId) throw new Error('Completed round has no authoritative session. Rejoin required.');
    const old = existing?.sessionId === joined.sessionId && existing.participantId === joined.participantId
      && existing.experimentId === joined.experimentId && existing.generation === generation
      && existing.round === joined.round && existing.condition === condition ? existing : null;
    return { ...shared, sessionId: joined.sessionId, updatedAt: Date.now(), status: 'completed', stage: 'done',
      unlockedThrough: 'results', modelRevisionId: old?.modelRevisionId ?? null, trials: old?.trials ?? [],
      runs: old?.runs ?? joinedRuns, pendingReplacements: [], openCapture: null, trainingRun: null };
  }
  const preferLocal = Boolean(!classroom && local && !(isPilotProtocol(joined.protocolVersion) && restored) && (!restored || (local.updatedAt ?? 0) >= (restored.updatedAt ?? 0)));
  if (preferLocal && local) {
    return {
      ...shared,
      sessionId: local.sessionId,
      updatedAt: local.updatedAt ?? 0,
      modelRevisionId: local.modelRevisionId ?? null,
      stage: local.stage === 'done' ? 'capture' : local.stage,
      unlockedThrough: local.unlockedThrough,
      trials: local.trials ?? [],
      runs: local.runs?.length ? local.runs : restored?.runs ?? joinedRuns,
      pendingReplacements: local.pendingReplacements ?? [],
      openCapture: local.openCapture ?? null,
      trainingRun: local.trainingRun ?? null,
    };
  }
  if (restored) {
    return {
      ...shared,
      sessionId: restored.sessionId,
      updatedAt: restored.updatedAt ?? 0,
      modelRevisionId: restored.modelRevisionId,
      stage: restored.stage === 'done' ? 'capture' : restored.stage,
      unlockedThrough: restored.unlockedThrough,
      trials: restored.trials ?? [],
      runs: restored.runs?.length ? restored.runs : joinedRuns,
      pendingReplacements: restored.pendingReplacements ?? [],
      openCapture: restored.openCapture?.sampleId ? restored.openCapture : null,
      trainingRun: restored.trainingRun?.revisionId ? restored.trainingRun : null,
    };
  }
  return {
    ...shared,
    sessionId: classroom ? (joined.sessionId ?? joined.restored?.sessionId ?? joined.protocolState?.sessionId)! : `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    updatedAt: Date.now(),
    modelRevisionId: null,
    stage: 'capture',
    unlockedThrough: 'capture',
    trials: [],
    runs: joinedRuns,
    pendingReplacements: [],
    openCapture: null,
    trainingRun: null,
  };
}

export default function ParticipantGate() {
  const navigate = useNavigate();
  const [participantId, setParticipantId] = useState('');
  const [practiceChoice,setPracticeChoice]=useState<'configured'|'skip'|'require'>('configured');
  const [researcherPin,setResearcherPin]=useState('');
  const [decisionReason,setDecisionReason]=useState('');
  const [error, setError] = useState('');
  const [finished, setFinished] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'saving' | 'checking'>('idle');
  const busy = phase !== 'idle';
  const [saveStatus, setSaveStatus] = useState<CollectionStatus>({ pending: 0, error: '' });
  const [saveWaitError, setSaveWaitError] = useState('');
  // Open entry (researcher switch): Start claims the next unused ID; typing an ID is the "I already have an ID" path.
  const [openEntry, setOpenEntry] = useState(false);
  const [typing, setTyping] = useState(false);
  const [confirmFor, setConfirmFor] = useState<{ id: string; state: string } | null>(null);
  useEffect(() => { let live = true; openEntryStatus().then(r => { if (live) setOpenEntry(r.open); }).catch(() => undefined); return () => { live = false; }; }, []);
  const [rejectedCount, setRejectedCount] = useState(() => listRejectedRecords().length);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => {
    const unsubscribe = subscribeCollectionStatus(setSaveStatus);
    return () => { unsubscribe(); };
  }, []);
  useEffect(() => () => {
    operation.current?.abort(new Error('Participant entry closed.'));
    operation.current = null;
  }, []);

  const submit = async (event: FormEvent, retry = false, forcedId?: string, confirmed = false) => {
    event.preventDefault();
    if (operation.current) return;
    const id = (forcedId ?? participantId).trim();
    if (!id) {
      setError('Enter the ID you were given.');
      return;
    }
    if (openEntry && !confirmed && !retry && forcedId === undefined) {
      // Typed ID in open-entry mode: show who this ID is before opening it, so a mistyped ID cannot silently join someone else's session.
      try { const found = await lookupId(id); setConfirmFor({ id: found.id, state: found.state }); setError(''); }
      catch (lookupError) { setError(lookupError instanceof Error ? lookupError.message : 'That ID could not be checked.'); }
      return;
    }
    setConfirmFor(null);
    const owner = new AbortController();
    operation.current = owner;
    setPhase('saving');
    setError('');
    setSaveWaitError('');
    setFinished(false);
    let checkingId = false;
    let unsubscribe = () => {};
    let timer: number | undefined;
    try {
      // While this ID is being entered, records the server permanently refused for OTHER participants are set aside instead of blocking entry.
      setEntryParticipant(id);
      await retryCollectionSave();
      unsubscribe = subscribeCollectionStatus(status => {
        if (status.error) owner.abort(new Error(status.error));
      });
      timer = window.setTimeout(() => owner.abort(new Error('Earlier recordings are still waiting for a save acknowledgement. Entry has not continued. Retry saving; keep this browser storage and the original record folder.')), 10000);
      await whenPracticeSaved(owner.signal);
      await whenCollectionSaved(owner.signal);
      window.clearTimeout(timer);
      unsubscribe();
      if (operation.current !== owner || owner.signal.aborted) return;
      checkingId = true;
      setPhase('checking');
      const pending = pendingRoundIntent();
      if (pending) {
        if (pending.source.id !== id) throw new Error('The saved round transition belongs to another participant. Preserve browser storage and recover that transition first.');
        persistRoundSession(pending.snapshot);
        navigate('/session');
        return;
      }
      let joined = await joinStudy(id);
      if (operation.current !== owner || owner.signal.aborted) return;
      if (joined.status === 'completed' && joined.repeatRoundsVersion !== 1) {
        setFinished(true);
        return;
      }
      let session = pickSession(joined, loadClientSession());
      if(practiceChoice!=='configured') {
        if(session.protocolVersion!==CLASSROOM_PROTOCOL) throw new Error('Entry practice decisions apply only to classroom protocol IDs.');
        await decideGesturePractice(session,researcherPin,practiceChoice,decisionReason);
        joined=await joinStudy(id);
        if(operation.current!==owner||owner.signal.aborted) return;
        const verified=pickSession(joined,null);
        if(verified.sessionId!==session.sessionId||verified.generation!==session.generation||verified.round!==session.round||verified.condition!==session.condition) throw new Error('Practice decision read-back scope changed. Rejoin required.');
        const status=verified.protocolState?.practice?.status;
        if(practiceChoice==='skip'&&status!=='skipped'&&status!=='completed') throw new Error('Researcher skip was not confirmed by the server.');
        if(practiceChoice==='require'&&!['required','in_progress','completed'].includes(status??'')) throw new Error('Researcher practice requirement was not confirmed by the server.');
        session=verified;setResearcherPin('');setDecisionReason('');
      }
      if (session.repeatRoundsVersion === 1) persistRoundSession(session);
      else saveClientSession(session);
      navigate('/session');
    } catch (joinError) {
      if (operation.current === owner) {
        const message = joinError instanceof Error ? joinError.message : 'That ID could not be opened.';
        if (checkingId) setError(message);
        else setSaveWaitError(message);
      }
    } finally {
      setEntryParticipant(null);
      setRejectedCount(listRejectedRecords().length);
      window.clearTimeout(timer);
      unsubscribe();
      if (operation.current === owner) { operation.current = null; setPhase('idle'); }
    }
  };

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (operation.current) return;
    setError(''); setSaveWaitError('');
    try {
      const claimed = await claimNextId();
      setParticipantId(claimed.id);
      await submit(event, false, claimed.id, true);
    } catch (claimError) { setError(claimError instanceof Error ? claimError.message : 'Could not start. Ask a researcher.'); }
  };

  return (
    <div className="min-h-screen bg-[#050812] text-slate-100">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-24 top-16 h-80 w-80 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="absolute bottom-0 right-0 h-96 w-96 rounded-full bg-slate-700/20 blur-3xl" />
      </div>
      <main className="relative mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-16">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-300/10 text-cyan-300">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-white">Signal session</p>
            <p className="text-xs text-slate-500">Enter the ID you were given</p>
          </div>
        </div>

        <form onSubmit={(event) => void submit(event)} className="rounded-[28px] border border-white/10 bg-slate-950/70 p-6 shadow-2xl backdrop-blur-xl">
          {openEntry && !typing && <div className="mb-2">
            <button type="button" disabled={busy} onClick={event => void start(event)} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-cyan-300 px-5 py-4 text-base font-medium text-slate-950 hover:bg-cyan-200 disabled:opacity-50">Start</button>
            <button type="button" disabled={busy} onClick={() => setTyping(true)} className="mt-3 w-full text-center text-sm text-slate-400 underline">I already have an ID</button>
          </div>}
          {(!openEntry || typing) && <>
          {openEntry && <button type="button" onClick={() => { setTyping(false); setConfirmFor(null); }} className="mb-3 text-sm text-slate-400 underline">Back to Start</button>}
          <label htmlFor="participant-id" className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
            Participant ID
          </label>
          <input
            id="participant-id"
            value={participantId}
            disabled={busy}
            autoFocus
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => setParticipantId(event.target.value.toUpperCase())}
            className="mt-3 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-4 font-mono text-2xl tracking-[0.18em] text-white outline-none placeholder:text-slate-700 focus:border-cyan-300/40"
            placeholder="••••••"
          />
          <fieldset disabled={busy} className="mt-4 space-y-3">
            <label className="block text-sm">Gesture practice
              <select aria-label="Gesture practice choice" value={practiceChoice} onChange={event=>setPracticeChoice(event.target.value as typeof practiceChoice)} className="ml-2 rounded bg-slate-800 p-2">
                <option value="configured">Follow configured practice policy</option><option value="skip">Researcher-authorized skip</option><option value="require">Researcher requires practice</option>
              </select>
            </label>
            <p className="text-xs text-slate-400">Rest calibration is always required. Entry never resets existing practice progress.</p>
            {practiceChoice!=='configured'&&<>
              <input aria-label="Researcher PIN" type="password" autoComplete="off" value={researcherPin} onChange={event=>setResearcherPin(event.target.value)} className="rounded bg-slate-800 p-2" />
              <input aria-label="Practice decision reason" value={decisionReason} onChange={event=>setDecisionReason(event.target.value)} className="rounded bg-slate-800 p-2" />
            </>}
          </fieldset>
          </>}
          {confirmFor && <section role="alert" aria-label="Confirm ID" className="mt-3 rounded-xl border border-cyan-300/40 bg-cyan-300/10 p-4 text-sm leading-6">
            <p className="font-medium">Continue as {confirmFor.id}?</p>
            <p className="mt-1">{confirmFor.state === 'new' ? 'This ID has not been used yet.' : confirmFor.state === 'finished' ? 'This ID has already finished.' : 'This ID is in progress; you will continue where it left off.'}</p>
            <div className="mt-3 flex gap-3">
              <button type="button" disabled={busy} onClick={event => void submit(event, false, confirmFor.id, true)} className="rounded-xl bg-cyan-300 px-4 py-2 text-slate-950">Yes, continue</button>
              <button type="button" onClick={() => setConfirmFor(null)} className="rounded-xl border border-white/20 px-4 py-2">No, change it</button>
            </div>
          </section>}
          <DismissibleNotice message={error} summary="Participant access issue" resetKey={busy} className="mt-3" />
          {rejectedCount > 0 && <section role="status" aria-label="Refused records set aside" className="mt-3 rounded-xl border border-amber-300/40 bg-amber-300/10 p-4 text-sm leading-6 text-amber-100">
            <p className="font-medium">{rejectedCount} record(s) from an earlier participant were refused by the server and set aside</p>
            <p className="mt-2">They did not block this entry and were not deleted. Download them for the researcher; they stay in this browser until cleared by a researcher.</p>
            <button type="button" onClick={() => {
              const url = URL.createObjectURL(new Blob([rejectedRecordsFile()], { type: 'application/json' }));
              const link = document.createElement('a'); link.href = url; link.download = 'refused-records.json'; link.click(); URL.revokeObjectURL(url);
            }} className="mt-3 rounded-xl border border-amber-200/40 px-4 py-2">Download refused records</button>
          </section>}
          {(saveStatus.pending > 0 || saveStatus.error || saveWaitError) && <section role="alert" aria-label="Earlier recordings are waiting to save" className="mt-3 rounded-xl border border-amber-300/40 bg-amber-300/10 p-4 text-sm text-amber-100">
            <p className="font-medium">Earlier recordings are blocking entry</p>
            <p className="mt-2">{saveStatus.error || saveWaitError || 'Waiting for the server to acknowledge earlier recordings.'}</p>
            <p className="mt-2">{saveStatus.pending} queued record(s). Entry does not discard queued recordings. Keep this browser profile and the original record folder; a researcher may need to recover a rejected save.</p>
            <button type="button" disabled={busy || !participantId.trim()} onClick={event => void submit(event, true)} className="mt-3 rounded-xl border border-amber-200/40 px-4 py-2 disabled:opacity-50">Retry saving and check ID</button>
          </section>}
          {finished && (
            <p className="mt-3 text-sm leading-6 text-emerald-200">
              This session is already finished. You can close the page.
            </p>
          )}
          {(!openEntry || typing) && <button
            type="submit"
            disabled={busy}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-cyan-300 px-5 py-3.5 text-sm font-medium text-slate-950 transition hover:bg-cyan-200 disabled:opacity-50"
          >
            {phase === 'saving' ? 'Waiting for earlier saves' : phase === 'checking' ? 'Checking ID' : 'Continue'}
            {!busy && <ArrowRight className="h-4 w-4" />}
          </button>}
        </form>
      </main>
    </div>
  );
}
