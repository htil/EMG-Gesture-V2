"""Regression: test/rehearsal ID in PRACTICE, rest saved, refresh -> the researcher must be able to restart the Mock stream (no workaround).
usage: [EMG_BASE=..] [EMG_DATA=..] regress_mock_after_reload.py PID    -> 'RESULT: PASS' / 'RESULT: FAIL ...'"""
import sys, os
os.environ['MOCK_WORKAROUND'] = '0'
sys.path.insert(0, '/workspace/EMG-Robustness-20261129/scripts')
from matrix import *
PID = sys.argv[1]
with sync_playwright() as p:
    c = Chain(p, PID, 'none', tag=f'regress-mock-{PID}'); r = c.r
    res = 'FAIL unknown'
    try:
        r.adv(1500); c.reach('rest_done')                       # enter ID, choose Mock, 10 s rest saved, 'Begin gesture practice' visible
        r.settle(2000, 1.5)
        r.pg.reload(); r.pg.wait_for_load_state('load'); r.pause(); c.wait_stable(); r.adv(3000, 2)
        print('after reload:', sig(r), flush=True)
        try:
            mock_start(r); r.adv(2000, 1)
            res = 'PASS' if not stream_idle(r) else 'FAIL stream still idle'
        except RuntimeError as e:
            res = 'FAIL ' + str(e)[:160]
    except Exception as e:
        res = 'FAIL exception ' + str(e)[:200]
    print('RESULT:', res, flush=True); r.close()
