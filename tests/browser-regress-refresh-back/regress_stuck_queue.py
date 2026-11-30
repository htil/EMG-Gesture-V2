"""Regression: one participant's record that the server permanently refuses must not block entry of the NEXT participant.
Injects a refused collection record and a refused practice record for STUCK_ID into the browser queues, then enters NEXT_ID.
Expect: NEXT_ID enters /session, both records are kept in 'emg-rejected-records', both queues are empty.
Also checks that entering STUCK_ID itself is still blocked (a researcher must look at that participant's refusal).
usage: [EMG_BASE=..] regress_stuck_queue.py STUCK_ID NEXT_ID   -> 'RESULT: PASS' / 'RESULT: FAIL ...'
(both IDs must exist on the server; the server must refuse the injected records. Real clock, no Playwright clock needed.)"""
import sys, os, json, time
sys.path.insert(0, '/workspace/EMG-Robustness-20261129/scripts')
from common import *
STUCK, NEXT = sys.argv[1], sys.argv[2]
BAD_ITEM = {'participantId': STUCK, 'item': {'kind': 'event', 'record': {'eventId': 'event-stuck-1', 'type': 'capture_started', 'garbage': True}}}
BAD_PRACTICE = {'id': 'practice-stuck-1', 'attemptId': 'attempt-stuck', 'sessionId': 'sess-stuck', 'flowVersion': 5, 'kind': 'capture',
                'participantId': STUCK, 'experimentId': 'x', 'generation': 1, 'round': 1, 'condition': 'button', 'signalSource': 'mock',
                'channelIndex': 0, 'createdAt': 1, 'settings': {}, 'points': []}
JOURNAL = {'version': 1, 'pending': [BAD_PRACTICE], 'records': [], 'checkpoints': {}}


def inject(pg):
    pg.goto(BASE + '/'); pg.wait_for_load_state('load')
    pg.evaluate("""([q, j]) => { localStorage.setItem('emg-collection-queue', JSON.stringify(q)); localStorage.setItem('emg-practice-durable-v5', JSON.stringify(j)); localStorage.removeItem('emg-rejected-records'); sessionStorage.clear(); }""", [[BAD_ITEM], JOURNAL])
    pg.reload(); pg.wait_for_load_state('load'); pg.wait_for_timeout(1500)


def enter(pg, pid, wait=40):
    pg.locator('input').first.fill(pid)
    pg.get_by_role('button', name='Continue').first.click()
    t0 = time.time()
    while time.time() - t0 < wait:
        if '/session' in pg.url: print(f'   entered after {time.time()-t0:.1f}s', flush=True); return 'session'
        pg.wait_for_timeout(200)
    return 'blocked'


def state(pg):
    return pg.evaluate("""() => ({ queue: JSON.parse(localStorage.getItem('emg-collection-queue') || '[]').length,
        practice: JSON.parse(localStorage.getItem('emg-practice-durable-v5') || '{"pending":[]}').pending.length,
        rejected: JSON.parse(localStorage.getItem('emg-rejected-records') || '[]').map(r => [r.source, r.participantId, r.status, r.reason.slice(0, 60)]) })""")


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CH, headless=False, args=['--no-sandbox'])
    pg = b.new_context(viewport={'width': 1000, 'height': 800}).new_page()
    res = 'FAIL unknown'
    try:
        inject(pg)
        print('injected:', state(pg), flush=True)
        r1 = enter(pg, NEXT); s1 = state(pg)
        if r1 != 'session': print('URL:', pg.url, 'PAGE:', pg.inner_text('body').replace('\n',' | ')[:700], flush=True)
        print('enter NEXT ->', r1, s1, flush=True)
        ok1 = r1 == 'session' and s1['queue'] == 0 and s1['practice'] == 0 and len(s1['rejected']) == 2
        inject(pg)
        r2 = enter(pg, STUCK, wait=16); s2 = state(pg)
        print('enter STUCK itself ->', r2, s2, flush=True)
        ok2 = r2 == 'blocked' and len(s2['rejected']) == 0
        if ok1 and ok2: res = 'PASS'
        else: res = f'FAIL next_entry={r1} rejected_kept={len(s1["rejected"])} queues_left={s1["queue"]}+{s1["practice"]}; stuck_itself={r2}'
    except Exception as e:
        res = 'FAIL exception ' + str(e)[:200]
    print('RESULT:', res, flush=True); b.close()
