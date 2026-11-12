import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const step = path.join(here, 'support', 'classroom-store-step.mjs');
const combine = path.join(here, '..', 'scripts', 'combine-classroom-exports.mjs');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'classroom-restart-'));
test.after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

const run = (...args) => {
  const r = spawnSync(process.execPath, [step, ...args], { encoding: 'utf8', cwd: sandbox });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout);
};

test('two independent Surface stores survive real process restarts, stay distinct, and combine offline', () => {
  const stores = ['surface-a', 'surface-b'].map(name => { const d = path.join(sandbox, name); fs.mkdirSync(d); return { name, dir: d }; });
  for (const s of stores) {
    s.created = run('create', s.dir, s.name);
    fs.writeFileSync(path.join(sandbox, `${s.name}.json`), JSON.stringify(s.created));
    s.after = run('verify', s.dir, s.name, path.join(sandbox, `${s.name}.json`)); // fresh process = restart
    s.after2 = run('verify', s.dir, s.name, path.join(sandbox, `${s.name}.json`)); // and again
  }
  const [a, b] = stores;
  for (const s of stores) {
    assert.equal(s.after.device.deviceId, s.created.device.deviceId, 'device ID persists across restart');
    assert.equal(s.after.device.label, s.name);
    assert.equal(s.after.locked, true, 'configuration lock persists once IDs are issued');
    assert.equal(s.after.join.sessionId, s.created.join.sessionId, 'server-owned session survives restart');
    assert.deepEqual(s.after.join.practice, s.created.join.protocolState.practice);
    assert.deepEqual(s.after.join.practiceSequence, s.created.join.practiceSequence);
    assert.deepEqual(s.after.join.officialSequence, s.created.join.officialSequence);
    assert.equal(s.after.join.officialSequence.length, 8);
    assert.equal(s.after.join.practiceSequence.length, 6);
    assert.ok(s.after.restKinds.includes('rest'), 'saved practice rest survives restart');
    assert.deepEqual(s.after2.join, s.after.join);
    assert.equal(s.after.zipStatus, 200);
    assert.equal(s.after.classroom.assignedCondition, 'threshold');
  }
  assert.notEqual(a.after.device.deviceId, b.after.device.deviceId, 'independent stores get distinct device IDs');
  assert.equal(a.after.classroom.setupFingerprint, b.after.classroom.setupFingerprint, 'same setup => same portable fingerprint');
  assert.notEqual(a.after.classroom.configurationDigest, b.after.classroom.configurationDigest);
  assert.equal(new Set([...a.created.ids, ...b.created.ids]).size, 6, 'participant IDs are unique across devices');

  const out = path.join(sandbox, 'combined');
  const r = spawnSync(process.execPath, [combine, '--out', out, `${a.dir}.zip`, `${b.dir}.zip`], { encoding: 'utf8', cwd: sandbox });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(fs.readdirSync(out).length > 0, 'combiner wrote output');
  const txt = fs.readdirSync(out, { recursive: true }).join('\n');
  assert.match(txt, /manifest|participants/i);
});
