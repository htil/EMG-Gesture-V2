"""Regression for the study failure (rejoin 400 after redo-after-train); prints RESULT: PASS/FAIL.
Live repro of the study failure: practice -> train -> go back, delete one example, record a replacement -> finish / re-enter.
usage: repro_redo_after_train.py PID      (EMG_BASE/EMG_DATA select server)"""
import sys, os, json
sys.path.insert(0, '/workspace/EMG-Robustness-20261129/scripts')  # harness
from matrix import *
PID = sys.argv[1]
with sync_playwright() as p:
    c = Chain(p, PID, 'none', tag=f'repro-{PID}'); r = c.r
    bad = []
    r.pg.on('response', lambda resp: bad.append((resp.request.method, resp.url.replace(BASE, ''), resp.status)) if '/api/' in resp.url and resp.status >= 400 else None)
    r.pg.on('response', lambda resp: print('   NET', resp.request.method, resp.url.replace(BASE, ''), resp.status, (resp.text()[:140] if resp.status >= 400 else ''), flush=True) if '/api/' in resp.url and resp.status >= 400 else None)
    try:
        r.adv(1500); c.reach('p_trained')
        print('trained:', sig(r), flush=True)
        # go back to capture, delete one Wrist up example, record a replacement
        r.click('Back to capture', after=1500); print('capture screen:', sig(r)['head'], sig(r)['saved'], flush=True)
        r.pg.get_by_role('button', name='Delete Wrist up sample 1').first.click(); r.adv(1500, 0.5)
        r.settle(2000, 1.0)
        print('after delete:', sig(r)['head'], sig(r)['saved'], flush=True)
        c.capture_to(4, 2); r.settle(2000, 1.0)
        print('after re-record:', sig(r)['head'], sig(r)['saved'], flush=True)
        r.pg.reload(); r.pg.wait_for_load_state('load'); r.pause(); c.wait_stable(); r.adv(3000, 1.5)
        print('after reload:', sig(r), flush=True)
        c.ensure_in_session(); r.settle(3000, 1.5)
        print('after re-entry:', sig(r), '\nBODY:', r.text(500).replace('\n', ' | '), flush=True)
        s2 = sig(r)
        res = 'PASS' if (s2['saved'] == 4 and not bad) else f'FAIL saved={s2["saved"]} head={s2["head"]!r} http4xx={bad}'
        print('RESULT:', res, flush=True)
        print('server practice counts:', {k: v for k, v in counts(PID).items() if 'practice' in k}, flush=True)
    except Exception as e:
        import traceback; print(traceback.format_exc()[-900:], flush=True)
        print('BODY:', r.text(500).replace('\n', ' | '), flush=True)
    r.close()
