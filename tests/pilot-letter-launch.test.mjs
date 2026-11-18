// The launcher refuses an unlabeled Surface and a mismatched data folder. Throwaway folders; the server is never fully started
// because every case here must stop (or, for the success case, is killed once it announces the letter).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const pilot = fileURLToPath(new URL('../scripts/pilot.mjs', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-letter-'));
const run = (...args) => spawnSync(process.execPath, [pilot, '--production', '--host', '127.0.0.1', '--port', '0', ...args], { encoding: 'utf8', timeout: 30000 });

test('a new data folder without --letter is refused and creates no device identity', () => {
  const d = tmp(); const r = run('--data-dir', d);
  assert.notEqual(r.status, 0); assert.match(r.stderr + r.stdout, /Surface letter is required/i);
  assert.equal(fs.existsSync(path.join(d, 'device.json')), false);
});
test('invalid --letter values are refused', () => {
  for (const bad of ['a', 'AB', '1', '-', '']) { const d = tmp(); const r = run('--data-dir', d, '--letter', bad); assert.notEqual(r.status, 0, bad); assert.equal(fs.existsSync(path.join(d, 'device.json')), false, bad); }
});
test('an existing letter-labeled folder cannot be launched under a different letter', () => {
  const d = tmp(); fs.writeFileSync(path.join(d, 'device.json'), JSON.stringify({ schemaVersion: 1, deviceId: '00000000-0000-4000-8000-000000000001', label: '', letter: 'Q', createdAt: new Date().toISOString() }));
  const r = run('--data-dir', d, '--letter', 'R'); assert.notEqual(r.status, 0); assert.match(r.stderr + r.stdout, /Surface Q/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'device.json'), 'utf8')).letter, 'Q');
});
test('a letter-labeled folder passes the letter check without repeating --letter', async () => {
  const d = tmp(); fs.writeFileSync(path.join(d, 'device.json'), JSON.stringify({ schemaVersion: 1, deviceId: '00000000-0000-4000-8000-000000000002', label: '', letter: 'Q', createdAt: new Date().toISOString() }));
  const out = await new Promise(resolve => { const p = spawn(process.execPath, [pilot, '--host', '127.0.0.1', '--port', '0', '--data-dir', d], { stdio: ['ignore', 'pipe', 'pipe'] }); let text = ''; const done = () => { p.kill(); resolve(text); };
    p.stdout.on('data', c => { text += c; if (/Surface Q/.test(text)) done(); }); p.stderr.on('data', c => { text += c; }); p.on('exit', () => resolve(text)); setTimeout(done, 25000); });
  assert.match(out, /Surface Q/);
});
