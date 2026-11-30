"""Regression: a practice capture whose save POST never reached the server (tab refreshed / Back / closed mid-save) must
still be counted when the practice is restored. Before the fix the restored screen showed one example fewer than the
participant had recorded; the unsent example was re-sent later, the participant recorded an extra one, the server then
rejected Training with 400 'Training/game needs all retained practice samples.' and the participant saw
'Your practice has not saved yet' with a Retry that could never succeed.
usage: [EMG_BASE=..] [EMG_DATA=..] regress_unacked_capture.py PID    -> 'RESULT: PASS' / 'RESULT: FAIL ...'
(PID must be a fresh rehearsal ID. The harness holds only the 4th capture POST so it never reaches the server.)"""
import sys, os, json
sys.path.insert(0, '/workspace/EMG-Robustness-20261129/scripts')
from matrix import *
PID = sys.argv[1]
MODE = sys.argv[2] if len(sys.argv) > 2 else 'unsent'   # unsent | lostack
held = []


def hold_capture(route):
    try:
        rec = (json.loads(route.request.post_data or '{}')).get('record', {})
    except Exception:
        rec = {}
    if route.request.method == 'POST' and rec.get('kind') == 'capture' and HOLD[0]:
        held.append(rec.get('id'))
        if MODE == 'lostack':
            route.fetch(); route.abort(); return    # the server stores it, the page never sees the acknowledgement
        return                                       # 'unsent': never continue, the request dies with the page
    route.continue_()


HOLD = [False]
with sync_playwright() as p:
    c = Chain(p, PID, 'none', tag=f'regress-unacked-{PID}'); r = c.r
    res = 'FAIL unknown'
    try:
        r.pg.route('**/api/study/practice', hold_capture)
        def _log(resp):
            if '/api/study/practice' in resp.url:
                try: b = resp.text()[:160]
                except Exception: b = '?'
                print('   NET', resp.request.method, resp.url.replace(BASE, ''), resp.status, b if resp.status >= 400 else '', flush=True)
        r.pg.on('response', _log)
        r.adv(1500); c.capture_to(3, 2)                        # 2 x Wrist up, 1 x Wrist down saved
        r.settle(2000, 1.5)
        n0 = counts(PID).get('practice/sample', 0)
        HOLD[0] = True
        c.t('holding 4th capture POST')
        cur = current_gesture(r)
        btn = r.pg.locator('button:has-text("Space")').first
        btn.click(); r.adv(7000, 0.8)                         # 4th capture recorded locally; its POST is held
        shown = r.saved_count()
        HOLD[0] = False   # the network works again once the page is back; only the dead page's POST was lost
        print('   --- reload ---', flush=True)
        r.pg.reload(); r.pg.wait_for_load_state('load'); r.pause(); c.wait_stable(); r.adv(3000, 2)
        HOLD[0] = False
        # keep the route installed (HOLD is off): unrouting while the restore POSTs are in flight would drop them
        c.ensure_in_session(); c.ensure_live(); r.adv(3000, 1.5); r.settle(3000, 2)
        after = r.saved_count()
        srv = counts(PID).get('practice/sample', 0)
        print(f'before reload: UI saved={shown} server samples={n0} held={held}; after restore: UI saved={after} server samples={srv}', flush=True)
        print('after restore:', sig(r), flush=True)
        res = 'PASS' if after == shown else f'FAIL restored UI shows {after} example(s), participant recorded {shown}'
    except Exception as e:
        res = 'FAIL exception ' + str(e)[:200]
    print('RESULT:', res, flush=True); r.close()
