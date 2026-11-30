"""Regression: browser Back during the PRACTICE game, then re-enter the ID. The game screen is restored without a live stream
('Evaluation requires ...'); its exit arrow ('Back to review') must leave the game screen instead of doing nothing.
usage: [EMG_BASE=..] [EMG_DATA=..] regress_game_back.py PID    -> 'RESULT: PASS' / 'RESULT: FAIL ...'"""
import sys, os
sys.path.insert(0, '/workspace/EMG-Robustness-20261129/scripts')
from matrix import *
PID = sys.argv[1]
with sync_playwright() as p:
    c = Chain(p, PID, 'back', tag=f'regress-gameback-{PID}'); r = c.r
    c.t = lambda s: print('   trace:', s, flush=True)
    res = 'FAIL unknown'
    try:
        r.adv(1500); c.reach('p_game_intro')
        r.click('Start practice game', after=0); r.adv(8000, 0.3)
        c.interrupt(); c.ensure_in_session(); r.adv(3000, 2)
        t = r.pg.inner_text('body'); print('after back + re-entry:', sig(r), flush=True)
        if 'Evaluation requires' not in t:
            res = 'N/A game screen was not restored blocked (' + sig(r)['head'] + ')'
        else:
            arrow = r.pg.get_by_role('button', name='Back to review')
            arrow.first.click(); r.adv(2500, 1.5)
            on_review = r.has('Train model') or r.has('Retrain') or r.has('Back to capture')
            res = 'PASS' if on_review and 'Evaluation requires' not in r.pg.inner_text('body') else 'FAIL exit arrow did nothing (still on blocked game screen)'
    except Exception as e:
        res = 'FAIL exception ' + str(e)[:200]
    print('RESULT:', res, flush=True); r.close()
