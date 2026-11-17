// The launcher refuses an unlabeled Surface and a mismatched data folder. Throwaway folders; the server is never fully started
// because every case here must stop (or, for the success case, is killed once it announces the station).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const pilot = fileURLToPath(new URL('../scripts/pilot.mjs', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-station-'));
const run = (...args) => spawnSync(process.execPath, [pilot, '--production', '--host', '127.0.0.1', '--port', '0', ...args], { encoding: 'utf8', timeout: 30000 });

test('a new data folder without --station is refused and creates no device identity', () => {
  const d = tmp(); const r = run('--data-dir', d);
  assert.notEqual(r.status, 0); assert.match(r.stderr + r.stdout, /station number is required/i);
  assert.equal(fs.existsSync(path.join(d, 'device.json')), false);
});
test('invalid --station values are refused', () => {
  for (const bad of ['0', '100', 'x', '1.5', '-3', '']) { const d = tmp(); const r = run('--data-dir', d, '--station', bad); assert.notEqual(r.status, 0, bad); assert.equal(fs.existsSync(path.join(d, 'device.json')), false, bad); }
});
test('an existing station-labeled folder cannot be launched under a different station', () => {
  const d = tmp(); fs.writeFileSync(path.join(d, 'device.json'), JSON.stringify({ schemaVersion: 1, deviceId: '00000000-0000-4000-8000-000000000001', label: '', station: 7, createdAt: new Date().toISOString() }));
  const r = run('--data-dir', d, '--station', '8'); assert.notEqual(r.status, 0); assert.match(r.stderr + r.stdout, /station 7/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'device.json'), 'utf8')).station, 7);
});
test('a station-labeled folder passes the station check without repeating --station', async () => {
  const d = tmp(); fs.writeFileSync(path.join(d, 'device.json'), JSON.stringify({ schemaVersion: 1, deviceId: '00000000-0000-4000-8000-000000000002', label: '', station: 7, createdAt: new Date().toISOString() }));
  const out = await new Promise(resolve => { const p = spawn(process.execPath, [pilot, '--host', '127.0.0.1', '--port', '0', '--data-dir', d], { stdio: ['ignore', 'pipe', 'pipe'] }); let text = ''; const done = () => { p.kill(); resolve(text); };
    p.stdout.on('data', c => { text += c; if (/Station 07/.test(text)) done(); }); p.stderr.on('data', c => { text += c; }); p.on('exit', () => resolve(text)); setTimeout(done, 25000); });
  assert.match(out, /Station 07/);
});
