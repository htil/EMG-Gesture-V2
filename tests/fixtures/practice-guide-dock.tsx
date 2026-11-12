import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import PracticeGuide from '../../src/app/study/PracticeGuide';
import './practice-guide-dock.css';

const descriptions = ['Start the highlighted capture when ready.', 'Recording. Hold your wrist movement until the two-second window ends.', 'Saving your captured example. Keep a comfortable neutral posture while the original scoped record is acknowledged.', 'Saved. The next example uses the same gesture and frozen study settings.'];
function Fixture() {
  const [cycle, setCycle] = useState(0);
  Object.assign(window, { practiceDockCycle: setCycle });
  return <main className="mx-auto max-w-4xl space-y-5 p-5 text-slate-100">
    <h1 className="text-lg">Synthetic practice-layout fixture — no EMG or participant records</h1>
    <PracticeGuide busy={cycle % 4 === 1} step={{ id: 'capture-up', title: 'Wrist up', body: descriptions[cycle % 4], target: '[data-capture-control]' }} />
    <div aria-live="polite" className="h-14 overflow-auto rounded-xl border border-white/20 p-2">{descriptions[cycle % 4]}</div>
    <section className="rounded-xl border border-white/20 p-4"><button data-capture-control className="rounded-lg bg-cyan-300 px-6 py-3 font-semibold text-slate-950">Capture wrist up</button></section>
    <div className="h-80 rounded-xl border border-white/20 p-3">Reserved signal display region (synthetic fixture, not a live waveform)</div>
  </main>;
}
document.body.style.background = '#020617';
createRoot(document.getElementById('root')!).render(<Fixture />);
