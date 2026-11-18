import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

// Letters X, Y and Z are rehearsal Surfaces; A-W are real-study Surfaces. IDs are stored as A07 and shown as A-07.
export const isRehearsalSurface = (letter?: string) => letter === 'X' || letter === 'Y' || letter === 'Z';
export const displayId = (id: string) => /^[A-Z]\d{2}$/.test(id) ? `${id[0]}-${id.slice(1)}` : id;
export const CLASSROOM_PROTOCOL = 'classroom-between-subject-v1' as const;
export interface SurfaceIdentity { schemaVersion: 1; deviceId: string; label: string; createdAt: string; letter?: string }
export interface ClassroomSnapshot {
  schemaVersion: 1; deviceId: string; classroomId: string; classroomSessionId: string;
  assignedCondition: 'button' | 'threshold'; configurationId: string; configurationDigest: string; setupFingerprint: string;
  counts: { practiceExamplesPerGesture: number; practiceGameTrials: number; measuredExamplesPerGesture: number; measuredGameTrials: number };
  captureDurationMs: number; introductionUrl: string | null;
}
export interface ClassroomCreateInput {
  protocolVersion: typeof CLASSROOM_PROTOCOL; name: string; repetitions: number;
  classroomId: string; classroomSessionId: string; assignedCondition: 'button' | 'threshold';
  capturesMin: number; capturesMax: number; obstacleCount: number; startingLives: number; notes: string; introductionUrl: string | null;
}
const inputClass = 'w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-cyan-200/60 disabled:opacity-50';
const field = (label: string, children: ReactNode) => <label className="block text-xs text-slate-300">{label}<div className="mt-1.5">{children}</div></label>;

async function deviceRequest(pin: string, label?: string, peek = false): Promise<SurfaceIdentity | null> {
  const response = await fetch(peek ? '/api/study/device?peek=1' : '/api/study/device', { method: label === undefined ? 'GET' : 'PATCH',
    headers: { 'x-admin-pin': pin, ...(label === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(label === undefined ? {} : { body: JSON.stringify({ label }) }) });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'The local Surface identity could not be read.');
  if (peek && payload.device === null) return null;
  if (!payload.device?.deviceId) throw new Error('The local backend did not return a device identity.');
  return payload.device;
}

export function OfflineSurfaceSetup({ pin, onDevice, onDirtyChange }: { pin: string; onDevice: (device: SurfaceIdentity) => void; onDirtyChange?: (dirty: boolean) => void }) {
  const [device, setDevice] = useState<SurfaceIdentity | null>(null), [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(false), [missing, setMissing] = useState(false);
  const alive = useRef(true);
  const dirty = device !== null && label.trim() !== device.label;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty]);
  // Leaving the page with an unsaved label would silently lose it.
  useEffect(() => {
    if (!dirty || typeof window === 'undefined' || !window.addEventListener) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const load = async (newLabel?: string, peek = false) => {
    setBusy(true); setError('');
    try {
      const next = await deviceRequest(pin, newLabel, peek);
      if (!alive.current) return;
      if (next === null) { setMissing(true); return; }
      setMissing(false); setDevice(next); setLabel(next.label); setSaved(newLabel !== undefined); onDevice(next);
    } catch (failure) { if (alive.current) setError(failure instanceof Error ? failure.message : 'Surface setup failed.'); }
    finally { if (alive.current) setBusy(false); }
  };
  // This Surface's identity and station load on sign-in; there is no separate initialization click.
  useEffect(() => { alive.current = true; void load(undefined, true); return () => { alive.current = false; }; }, [pin]);
  return <section aria-label="Offline Surface setup" className="space-y-3 rounded-3xl border border-cyan-200/25 bg-cyan-200/[0.04] p-4">
    <h2 className="text-sm font-semibold text-cyan-100">Offline Surface setup</h2>
    <p className="text-xs leading-5 text-slate-300">Each data folder has an independent, durable device identity. No Wi-Fi or automatic assignment synchronization is used.</p>
    {!device && !error && !missing && <p className="text-xs text-slate-400">Loading this Surface…</p>}
    {missing && <><p className="text-xs text-amber-200">This data folder has no Surface identity yet. Launching with --letter creates one automatically; otherwise create it here.</p><button type="button" disabled={busy} onClick={() => load()} className="w-full rounded-xl border border-cyan-200/40 px-3 py-2 text-xs text-cyan-100 disabled:opacity-40">Create Surface identity</button></>}
    {error && <button type="button" disabled={busy} onClick={() => load(undefined, true)} className="w-full rounded-xl border border-cyan-200/40 px-3 py-2 text-xs text-cyan-100 disabled:opacity-40">Try again</button>}
    {device && <>
      <p className="text-xs text-slate-400">Surface letter</p><p aria-label="Surface letter" className="text-2xl font-semibold text-white">{device.letter === undefined ? 'Not set (older data folder)' : `${device.letter}${isRehearsalSurface(device.letter) ? ' · rehearsal' : ''}`}</p>
      <p className="text-xs text-slate-400">Immutable device ID</p><p aria-label="Surface device ID" className="break-all font-mono text-xs text-white">{device.deviceId}</p>
      {field('Researcher device label (optional, e.g. the lab tag on the Surface)', <input aria-label="Researcher device label" value={label} maxLength={120} disabled={busy} onChange={e => { setLabel(e.target.value); setSaved(false); }} className={inputClass} placeholder="HTIL 2" />)}
      <div className="flex gap-2">
        <button type="button" disabled={busy || !dirty} onClick={() => load(label.trim())} className="rounded-xl border border-white/20 px-3 py-2 text-xs disabled:opacity-40">Save device label</button>
        {dirty && <button type="button" disabled={busy} onClick={() => setLabel(device.label)} className="rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300">Revert label</button>}
      </div>
      {dirty && <p role="status" className="text-xs text-amber-200">Unsaved label. Press Save device label, or Revert label, to continue.</p>}
      {!dirty && saved && <p role="status" className="text-xs text-emerald-200">Label saved.</p>}
    </>}
    <p className="text-xs leading-5 text-amber-100">Provision with an empty records folder, never a copy of another Surface's initialized folder. Compare full device IDs across Surfaces before collection.</p>
    {error && <p role="alert" className="text-sm text-rose-200">{error}</p>}
  </section>;
}

export function ClassroomSessionForm({ deviceReady, blockedReason = 'Loading this Surface…', busy = false, onCreate }: { deviceReady: boolean; blockedReason?: string; busy?: boolean; onCreate: (input: ClassroomCreateInput) => Promise<unknown> }) {
  const [name, setName] = useState(''), [classroomId, setClassroom] = useState(''), [classroomSessionId, setSession] = useState('');
  const [condition, setCondition] = useState<'button' | 'threshold'>('button');
  const [samples, setSamples] = useState(6), [trials, setTrials] = useState(10), [introductionUrl, setIntroductionUrl] = useState('');
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const disabled = busy || saving;
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError('');
    if (!deviceReady) { setError(blockedReason); return; }
    if (!name.trim() || !classroomId || !classroomSessionId || classroomId !== classroomId.trim() || classroomSessionId !== classroomSessionId.trim() || classroomId.length > 120 || classroomSessionId.length > 120) { setError('Provide a session name and exact classroom/session IDs without surrounding whitespace (maximum 120 characters).'); return; }
    if (!Number.isInteger(samples) || samples < 1 || samples > 20 || !Number.isInteger(trials) || trials < 2 || trials > 200 || trials % 2 !== 0) { setError('Choose 1–20 measured examples per gesture and an even measured game total from 2 to 200. These are engineering bounds, not validated accuracy minimums.'); return; }
    if (introductionUrl) {
      try { const url = new URL(introductionUrl); if (url.protocol !== 'https:' || url.username || url.password) throw new Error(); }
      catch { setError('Use a public HTTPS introduction link without embedded credentials, or leave it empty for offline text guidance.'); return; }
    }
    setSaving(true);
    try {
      await onCreate({ protocolVersion: CLASSROOM_PROTOCOL, name, repetitions: 1, classroomId, classroomSessionId, assignedCondition: condition,
        capturesMin: samples, capturesMax: samples, obstacleCount: trials, startingLives: 3, notes: '', introductionUrl: introductionUrl || null });
      setName('');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The classroom session could not be saved.'); }
    finally { setSaving(false); }
  };
  return <form aria-label="Create offline classroom session" onSubmit={submit} className="space-y-3 rounded-3xl border border-cyan-200/25 p-4">
    <h2 className="text-sm font-semibold text-cyan-100">Create classroom session</h2>
    {field('Session display name', <input aria-label="New classroom session name" value={name} disabled={disabled} onChange={e => setName(e.target.value)} className={inputClass} placeholder="Classroom pilot" />)}
    {field('Classroom / cohort ID', <input aria-label="New classroom ID" value={classroomId} disabled={disabled} maxLength={120} onChange={e => setClassroom(e.target.value)} className={inputClass} autoCapitalize="none" placeholder="CLASS-A" />)}
    {field('Classroom meeting / session ID', <input aria-label="New classroom session ID" value={classroomSessionId} disabled={disabled} maxLength={120} onChange={e => setSession(e.target.value)} className={inputClass} autoCapitalize="none" placeholder="SESSION-01" />)}
    {field('Assigned method for every participant', <select aria-label="New classroom assigned condition" value={condition} disabled={disabled} onChange={e => setCondition(e.target.value as typeof condition)} className={inputClass}><option value="button">Button Start</option><option value="threshold">Threshold Start</option></select>)}
    {field('Measured examples per gesture', <input aria-label="New measured examples per gesture" type="number" min={1} max={20} step={1} value={samples} disabled={disabled} onChange={e => setSamples(Number(e.target.value))} className={inputClass} />)}
    {field('Measured game trials (balanced total)', <input aria-label="New measured game trials" type="number" min={2} max={200} step={2} value={trials} disabled={disabled} onChange={e => setTrials(Number(e.target.value))} className={inputClass} />)}
    {field('Optional public introduction link', <input aria-label="New introduction link" type="url" value={introductionUrl} disabled={disabled} onChange={e => setIntroductionUrl(e.target.value)} className={inputClass} placeholder="HTTPS, or offline text fallback" />)}
    <p className="text-xs leading-5 text-slate-300">First-exposure practice: 2 examples per gesture, then 6 balanced trials with a separate temporary model. Later rounds keep the same method without practice by default.</p>
    <p className="text-xs leading-5 text-amber-100">Verify settings on every Surface before generating IDs. ID issuance locks this configuration. Proposed counts are not statistically validated accuracy minimums.</p>
    <button type="submit" disabled={disabled || !deviceReady} className="w-full rounded-xl bg-cyan-200 px-3 py-2.5 text-xs font-semibold text-slate-950 disabled:opacity-40">Create classroom session</button>
    {!deviceReady && <p role="status" className="text-xs text-amber-200">{blockedReason}</p>}
    {error && <p role="alert" className="text-sm text-rose-200">{error}</p>}
  </form>;
}

export function ClassroomConfiguration({ classroom: c, locked }: { classroom: ClassroomSnapshot; locked: boolean }) {
  return <section aria-label="Classroom configuration" className="my-4 space-y-2 rounded-2xl border border-cyan-200/30 bg-cyan-200/[0.04] p-4 text-sm text-slate-200">
    <h2 className="font-semibold text-cyan-100">{locked ? 'Locked classroom configuration' : 'Classroom configuration — not yet locked'}</h2>
    <p>Classroom <strong>{c.classroomId}</strong> · meeting/session <strong>{c.classroomSessionId}</strong></p>
    <p>All participants: <strong>{c.assignedCondition === 'button' ? 'Button Start' : 'Threshold Start'}</strong>. No condition switching.</p>
    <p className="break-all font-mono text-xs">Device: {c.deviceId}</p>
    <p>Practice: {c.counts.practiceExamplesPerGesture} examples per gesture → temporary model → {c.counts.practiceGameTrials} balanced trials. Measured: {c.counts.measuredExamplesPerGesture} examples per gesture → official model → {c.counts.measuredGameTrials} balanced trials.</p>
    <p className="break-all font-mono text-xs" data-classroom-setup-fingerprint={c.setupFingerprint}>Cross-Surface setup fingerprint: {c.setupFingerprint}</p>
    <p className="break-all font-mono text-xs">Configuration: {c.configurationId} · digest {c.configurationDigest}</p>
    <p className="text-xs leading-5 text-amber-100">Same classroom/session: manually compare method, counts and setup fingerprint across all Surfaces. Device IDs must differ. No automatic synchronization is assumed.</p>
    <p className="text-xs">{locked ? 'Configuration locked when IDs were issued. Existing participant settings cannot be edited.' : 'Configure and verify all Surfaces before issuing IDs; ID issuance freezes these settings.'}</p>
  </section>;
}
