"""Regression: open entry. With open entry ON: Start enters the first unused ID; after Leave, Start enters a DIFFERENT ID;
'I already have an ID' + the first ID asks 'Continue as ...?' and resumes it; a second browser pressing Start at the same time
gets a different ID (no duplicates). With open entry OFF the ordinary ID box is shown and there is no Start button.
usage: EMG_BASE=.. regress_open_entry.py   (server needs unused issued IDs, admin PIN 424242; leaves open entry ON)"""
import sys, os, json, urllib.request
sys.path.insert(0, '/workspace/EMG-Robustness-20261129/scripts')
from common import *


def admin(path, body):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'x-admin-pin': '424242'})
    return json.load(urllib.request.urlopen(req))


def pid_of(pg):
    pg.wait_for_url('**/session', timeout=20000)
    for _ in range(40):
        t = pg.inner_text('body')
        import re
        m = re.search(r'\b([A-Z]\d{2})\b', t)
        if m: return m.group(1)
        pg.wait_for_timeout(250)
    return None


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CH, headless=False, args=['--no-sandbox'])
    res = 'FAIL unknown'
    try:
        admin('/api/study/entry/open', {'open': False})
        ctx1 = b.new_context(viewport={'width': 1000, 'height': 800}); a = ctx1.new_page()
        a.goto(BASE + '/'); a.wait_for_load_state('load'); a.wait_for_timeout(1000)
        off_ok = a.locator('input').count() > 0 and a.get_by_role('button', name='Start', exact=True).count() == 0
        admin('/api/study/entry/open', {'open': True})
        a.reload(); a.wait_for_load_state('load'); a.wait_for_timeout(1000)
        on_ok = a.get_by_role('button', name='Start', exact=True).count() == 1 and a.locator('input').count() == 0
        ctx2 = b.new_context(viewport={'width': 1000, 'height': 800}); c = ctx2.new_page()
        c.goto(BASE + '/'); c.wait_for_load_state('load'); c.wait_for_timeout(1000)
        a.get_by_role('button', name='Start', exact=True).click()
        c.get_by_role('button', name='Start', exact=True).click()
        id1, id2 = pid_of(a), pid_of(c)
        print('first browser:', id1, 'second browser:', id2, flush=True)
        # resume path in the first browser: back to the gate, type the ID, confirm
        a.goto(BASE + '/'); a.wait_for_timeout(1000)
        if a.url.rstrip('/').endswith('/session') or 'session' in a.url:
            a.goto(BASE + '/')
        gate = a.get_by_role('button', name='I already have an ID')
        if gate.count() == 0:
            res = 'FAIL gate not shown after returning to / (session auto-resumed, resume path untested)'
        else:
            gate.click(); a.locator('input').first.fill(id1.lower()); a.get_by_role('button', name='Continue').first.click()
            a.get_by_text(f'Continue as {id1}?').wait_for(timeout=10000)
            confirm_text = a.get_by_role('alert', name='Confirm ID').inner_text().replace('\n', ' ')
            a.get_by_role('button', name='Yes, continue').click()
            id1b = pid_of(a)
            third = b.new_context(viewport={'width': 1000, 'height': 800}).new_page(); third.goto(BASE + '/'); third.wait_for_timeout(1000)
            third.get_by_role('button', name='Start', exact=True).click(); id3 = pid_of(third)
            ok = off_ok and on_ok and id1 and id2 and id1 != id2 and id1b == id1 and id3 not in (id1, id2)
            res = 'PASS' if ok else f'FAIL off_ok={off_ok} on_ok={on_ok} ids={id1},{id2},{id1b},{id3}'
            print('confirm:', confirm_text, flush=True)
    except Exception as e:
        res = 'FAIL exception ' + str(e)[:300]
    print('RESULT:', res, flush=True); b.close()
