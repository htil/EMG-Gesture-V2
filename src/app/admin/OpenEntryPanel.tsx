import { useCallback, useEffect, useState } from 'react';

interface Claim { id: string; at: string; status: string }
async function api(path: string, pin: string, body?: unknown) {
  const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'x-admin-pin': pin, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Request failed.');
  return payload;
}

/** Researcher switch for "Start" entry, plus the list of claimed IDs with a release button for IDs nobody started. */
export default function OpenEntryPanel({ pin }: { pin: string }) {
  const [open, setOpen] = useState(false);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => api('/api/study/entry/claims', pin).then(r => { setOpen(r.open); setClaims(r.claims); setError(''); }).catch(e => setError(e.message)), [pin]);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 10000); return () => window.clearInterval(t); }, [load]);
  return (
    <section aria-label="Open entry" className="rounded-[28px] border border-white/10 p-5">
      <h2 className="text-sm font-medium text-white">Open entry (Start button)</h2>
      <p className="mt-2 text-xs leading-5 text-slate-400">When on, participants press Start and receive the next unused issued ID (real IDs before test IDs). They can still type an ID to continue. Off by default.</p>
      <label className="mt-3 flex items-center gap-3 text-sm"><input type="checkbox" checked={open} onChange={event => api('/api/study/entry/open', pin, { open: event.target.checked }).then(() => load()).catch(e => setError(e.message))} /> Open entry is {open ? 'ON' : 'off'}</label>
      {error && <p role="alert" className="mt-2 text-xs text-red-300">{error}</p>}
      {claims.length > 0 && <ul className="mt-3 space-y-1 text-xs">{claims.map(c => <li key={c.id} className="flex items-center gap-3"><span className="font-mono">{c.id}</span><span className="text-slate-400">claimed {new Date(c.at).toLocaleTimeString()} · {c.status === 'assigned' ? 'not started' : c.status}</span>
        {c.status === 'assigned' && <button type="button" onClick={() => api('/api/study/entry/release', pin, { id: c.id }).then(() => load()).catch(e => setError(e.message))} className="rounded-lg border border-white/20 px-2 py-1">Release</button>}</li>)}</ul>}
    </section>
  );
}
