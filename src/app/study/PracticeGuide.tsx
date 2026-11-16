import { useEffect, useState } from 'react';
import { PRACTICE_GUIDE_SLOT_HEIGHT } from './practiceLayout.mjs';

export interface PracticeGuideStep {
  id: string;
  title: string;
  body: string;
  target?: string;
  action?: { label: string; onClick: () => void; disabled?: boolean };
}

// Presentation only: completion belongs to the actual stream/recorder/archive.
// Keep the instruction dock in flow at one size. Measuring and moving this same
// panel next to its target used to create a width/wrapping/placement feedback
// loop on capture and save updates. Only the separate spotlight follows a target.
export default function PracticeGuide({ step, busy = false }: { step: PracticeGuideStep; busy?: boolean }) {
  const [expanded, setExpanded] = useState(true);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  useEffect(() => { setExpanded(true); }, [step.id]);
  useEffect(() => {
    setRect(null);
    if (typeof document === 'undefined' || typeof window === 'undefined' || !expanded || !step.target) return;
    const element = document.querySelector<HTMLElement>(step.target);
    if (!element) return;
    const update = () => {
      const next = element.getBoundingClientRect();
      if (!element.isConnected || next.width <= 0 || next.height <= 0 || next.bottom < 0 || next.top > window.innerHeight) {
        setRect(null);
        return;
      }
      const value = { top: next.top - 5, left: next.left - 5, width: next.width + 10, height: next.height + 10 };
      setRect(current => current && current.top === value.top && current.left === value.left
        && current.width === value.width && current.height === value.height ? current : value);
    };
    update();
    const frame = window.requestAnimationFrame?.(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame?.(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      observer?.disconnect();
    };
  }, [step.id, step.target, expanded]);
  return <>
    {!busy && expanded && rect && <div data-practice-highlight aria-hidden="true" className="pointer-events-none fixed z-30 rounded-2xl border-[3px] border-cyan-300 shadow-[0_0_0_9999px_rgba(2,6,23,0.28)]" style={rect} />}
    <div data-practice-guide-slot style={{ height: PRACTICE_GUIDE_SLOT_HEIGHT }}>
      <section aria-label="Practice guidance" data-guide-step={step.id} data-guide-side="dock" style={{ position: 'relative', width: '100%', height: '100%', maxHeight: '100%', overflowY: 'auto' }} className="relative z-40 rounded-2xl border-2 border-cyan-300/60 bg-slate-950 px-4 py-2.5 text-white shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><p className="text-[11px] uppercase tracking-wider text-cyan-200">Practice</p><h2 aria-live="polite" className="text-base font-semibold leading-6">{step.title}</h2></div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            {step.action && <button type="button" disabled={busy || step.action.disabled} className="min-h-[44px] rounded-xl bg-cyan-300 px-5 text-sm font-medium text-slate-950 disabled:opacity-40" onClick={step.action.onClick}>{step.action.label}</button>}
            <button type="button" aria-expanded={expanded} className="min-h-[40px] shrink-0 rounded-lg border border-white/30 px-3 text-xs" onClick={() => setExpanded(value => !value)}>{expanded ? 'Hide guidance' : 'Show guidance again'}</button>
          </div>
        </div>
        {expanded && <p className="mt-1 text-sm leading-5 text-slate-200">{step.body}</p>}
      </section>
    </div>
  </>;
}
