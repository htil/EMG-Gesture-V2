import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire, Module } from 'node:module';
import { build } from 'esbuild';
import { dispatchStudyRequest } from '../server/study-api.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const text = n => typeof n === 'string' ? n : (n?.children ?? []).map(text).join('');
process.env.EMG_ADMIN_PIN = '314159'; // Synthetic, disposable fixture only.
async function mountedAdmin(t) {
  const parent = process.env.EMG_CLASSROOM_ADMIN_EVIDENCE || os.tmpdir(); fs.mkdirSync(parent, { recursive: true });
  const data = fs.mkdtempSync(path.join(parent, 'classroom-admin-'));
  const call = (method, pathname, body = {}) => dispatchStudyRequest(data, { method, pathname, searchParams: new URLSearchParams(), headers: { 'x-admin-pin': '314159' }, body });
  const legacy = await call('POST', '/experiments', { protocolVersion: 'legacy-fixed-v1', name: 'Preserved legacy study', repetitions: 1, capturesMin: 1, capturesMax: 1, obstacleCount: 2, notes: '' }); assert.equal(legacy.status, 201);
  const before = fs.readFileSync(path.join(data, 'experiments.csv'));
  const require = createRequire(import.meta.url), React = require('react'), { act, create } = require('react-test-renderer');
  const old = Object.fromEntries(['window', 'localStorage', 'sessionStorage', 'fetch'].map(k => [k, globalThis[k]]));
  const storage = () => { const values = new Map(); return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) }; };
  globalThis.localStorage = storage(); globalThis.sessionStorage = storage(); sessionStorage.setItem('emg-admin-pin', '314159');
  globalThis.window = { setInterval: () => 1, clearInterval() {} };
  const requests = [];
  globalThis.fetch = async (raw, init = {}) => {
    const u = new URL(raw, 'http://synthetic.local'), method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : {}; requests.push({ method, pathname: u.pathname, body });
    const response = await dispatchStudyRequest(data, { method, pathname: u.pathname.replace('/api/study', ''), searchParams: u.searchParams, headers: Object.fromEntries(new Headers(init.headers).entries()), body });
    return { ok: response.status < 400, status: response.status, text: async () => JSON.stringify(response.body), json: async () => response.body };
  };
  const b = await build({ entryPoints: [root + 'src/app/admin/AdminApp.tsx'], bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', write: false, external: ['react', 'react/jsx-runtime'], plugins: [{ name: 'presentation-only', setup(p) { p.onResolve({ filter: /^(lucide-react)$|\/DarkSelect$/ }, a => ({ path: a.path, namespace: 'ui' })); p.onLoad({ filter: /.*/, namespace: 'ui' }, a => ({ contents: a.path === 'lucide-react' ? `import React from 'react';const L=()=>React.createElement('icon');export {L as Check,L as ClipboardCopy,L as Download,L as FlaskConical,L as Plus,L as RefreshCw,L as Trash2};` : `import React from 'react';export default p=>React.createElement('select-fixture',p);` })); } }] });
  const mod = new Module(root + 'tests/classroom-admin-mounted.cjs'); mod.paths = require.resolve.paths('react'); mod._compile(b.outputFiles[0].text, root + 'tests/classroom-admin-mounted.cjs');
  const settle = async fn => act(async () => { await fn?.(); for (let i = 0; i < 70; i++) await Promise.resolve(); });
  let renderer; await settle(() => { renderer = create(React.createElement(mod.exports.default)); });
  t.after(async () => { await settle(() => renderer.unmount()); for (const [k, v] of Object.entries(old)) globalThis[k] = v; if (!process.env.EMG_CLASSROOM_ADMIN_EVIDENCE) fs.rmSync(data, { recursive: true, force: true }); });
  const byLabel = label => renderer.root.findAll(n => typeof n.type === 'string' && n.props['aria-label'] === label)[0];
  const change = (label, value) => settle(() => { const input = byLabel(label); assert.ok(input, label); input.props.onChange({ target: { value } }); });
  const click = label => settle(() => { const button = renderer.root.findAllByType('button').find(n => text(n) === label); assert.ok(button, label); return button.props.onClick(); });
  const createClass = async () => {
    await click('Initialize / inspect this Surface');
    await change('New classroom session name', 'Offline classroom test'); await change('New classroom ID', 'CLASS-ALPHA');
    await change('New classroom session ID', 'MEETING-ONE'); await change('New classroom assigned condition', 'threshold');
    await change('New measured examples per gesture', '4'); await change('New measured game trials', '8');
    await settle(() => { const form = byLabel('Create offline classroom session'); assert.ok(form); return form.props.onSubmit({ preventDefault() {} }); });
  };
  return { data, call, before, requests, renderer, byLabel, change, click, createClass, settle };
}

test('researcher creates an offline classroom with explicit Surface identity and exact configurable counts through the actual admin', async t => {
  const a = await mountedAdmin(t);
  assert.ok(a.byLabel('Offline Surface setup'), 'offline setup must be explicit without changing legacy records merely by viewing admin');
  assert.equal(a.requests.some(r => r.pathname === '/api/study/device'), false, 'legacy admin view does not silently initialize metadata');
  await a.createClass();
  const response = await a.call('GET', '/experiments'), created = response.body.experiments.find(e => e.protocolVersion === 'classroom-between-subject-v1');
  assert.ok(created, text(a.renderer.toJSON()));
  assert.equal(created.classroom.classroomId, 'CLASS-ALPHA'); assert.equal(created.classroom.classroomSessionId, 'MEETING-ONE'); assert.equal(created.classroom.assignedCondition, 'threshold');
  assert.equal(created.capturesMin, 4); assert.equal(created.capturesMax, 4); assert.equal(created.obstacleCount, 8);
  assert.equal(created.classroom.counts.practiceExamplesPerGesture, 2); assert.equal(created.classroom.counts.practiceGameTrials, 6);
  assert.match(created.classroom.deviceId, /^[0-9a-f-]{36}$/); assert.ok(text(a.byLabel('Classroom configuration')).includes(created.classroom.setupFingerprint));
  assert.deepEqual(fs.readFileSync(path.join(a.data, 'experiments.csv')), a.before, 'creating a new classroom does not migrate/rewrite legacy rows');
});

test('classroom admin saves counts before issuance, inherits one condition for every ID and exposes the configuration lock', async t => {
  const a = await mountedAdmin(t); await a.createClass();
  assert.ok(a.byLabel('Measured examples per gesture'), 'new-protocol measured count control must be labelled explicitly');
  assert.equal(a.byLabel('Measured examples per gesture').props.disabled, false);
  assert.equal(a.renderer.root.findAll(n => n.type === 'select-fixture' && n.props.label === 'Assignment').length, 0, 'classroom IDs cannot use the individual balanced assignment selector');
  await a.change('Measured examples per gesture', '5'); await a.change('Measured game trials', '12'); await a.click('Save experiment');
  let experiments = (await a.call('GET', '/experiments')).body.experiments;
  let current = experiments.find(e => e.protocolVersion === 'classroom-between-subject-v1');
  assert.equal(current.capturesMin, 5); assert.equal(current.capturesMax, 5); assert.equal(current.obstacleCount, 12);
  await a.click('Generate IDs');
  // Use the actual dispatcher query shape rather than fabricating a roster.
  const listed = await dispatchStudyRequest(a.data, { method: 'GET', pathname: '/participants', searchParams: new URLSearchParams({ experimentId: current.id }), headers: { 'x-admin-pin': '314159' }, body: {} });
  assert.equal(listed.status, 200); assert.equal(listed.body.participants.length, 8, text(a.renderer.toJSON()));
  assert.ok(listed.body.participants.every(p => p.condition === 'threshold' && /^P[0-9A-F]{32}$/.test(p.id)));
  assert.equal(new Set(listed.body.participants.map(p => p.id)).size, listed.body.participants.length);
  assert.equal(a.byLabel('Measured examples per gesture').props.disabled, true);
  assert.equal(a.byLabel('Measured game trials').props.disabled, true);
  assert.equal(a.byLabel('Classroom assigned condition').props.disabled, true);
  assert.match(text(a.byLabel('Classroom configuration')), /Locked classroom configuration/);
  assert.equal(a.renderer.root.findAll(n => n.type === 'select-fixture' && String(n.props.label).startsWith('Assignment for ')).length, 0);
  for (const participant of listed.body.participants) assert.match(text(a.byLabel('Inherited assignment for ' + participant.id)), /Threshold Start/);
  assert.deepEqual(fs.readFileSync(path.join(a.data, 'experiments.csv')), a.before);
});
