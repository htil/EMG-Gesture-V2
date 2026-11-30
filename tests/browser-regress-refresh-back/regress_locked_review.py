"""Regression: official model locked -> refresh / Back+re-enter -> participant must be able to reconnect the stream, Play, and reach Submit.
usage: SKIP=1 [EMG_BASE=..] [EMG_DATA=..] regress_locked_review.py PID reload|back
Prints 'RESULT: PASS' or 'RESULT: FAIL <reason>'."""
import sys, os
os.environ['SKIP'] = '1'
sys.path.insert(0, '/workspace/EMG-Robustness-20261129/scripts')
from matrix import *
PID, ACT = sys.argv[1], sys.argv[2]
def P(*a): print(*a, flush=True)
with sync_playwright() as p:
    c = Chain(p, PID, ACT, tag=f'regress-locked-{ACT}-{PID}'); r = c.r
    c.out = f'{ROOT}/results/regress-locked-{ACT}-{PID}.jsonl'
    result = 'FAIL unknown'
    try:
        r.adv(1500)
        c.reach('rest_ready'); c.reach('m_trained')
        P('locked review reached:', sig(r)['buttons'][:100])
        c.interrupt()                                   # reload / back
        c.ensure_in_session(); c.wait_stable(); r.adv(3000, 2)
        P('after', ACT, '->', sig(r)['url'], '|', sig(r)['buttons'][:140]); r.shot('1-after-interrupt')
        # participant-visible way to reconnect on this screen?
        # the participant restores the locked model (if offered) and looks for a way to reconnect
        if r.enabled('Restore locked model'):
            r.click('Restore locked model', after=3000)
            for _ in range(30):
                if 'MODEL READY' in r.pg.inner_text('body'): break
                r.adv(1000, 0.5)
        btn = [n for n in ('Start mock stream', 'Connect device') if r.has(n)]
        P('reconnect controls visible:', btn, '| Play enabled:', r.enabled('Play', exact=True))
        if not btn: result = 'FAIL no stream control on the locked review screen (Play stays disabled, Back to capture disabled)'
        else:
            r.click(btn[0], after=2500)
            for _ in range(20):
                if r.enabled('Play', exact=True): break
                r.adv(1000, 0.4)
            P('after reconnect: Play enabled:', r.enabled('Play', exact=True))
            if not r.enabled('Play', exact=True): result = 'FAIL Play still disabled after reconnect'
            else:
                r.click('Play', exact=True, after=3000)
                P('game:', play_game(r, 200, 50))
                for _ in range(20):
                    if r.enabled('Submit session'): break
                    r.adv(1000, 0.4)
                ok = r.enabled('Submit session'); P('Submit session enabled:', ok); r.shot('2-results')
                result = 'PASS' if ok else 'FAIL game did not reach results'
    except Exception as e:
        result = 'FAIL exception ' + str(e)[:200]
    P('RESULT:', result)
    c.r.close()
