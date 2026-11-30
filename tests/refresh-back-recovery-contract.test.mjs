import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Source-contract guard for refresh / browser-Back recovery. The behavioural proof is the browser regression
// scripts in tests/browser-regress-refresh-back/ (they need Chromium + a built app).
const source = fs.readFileSync(new URL('../src/app/study/StudySession.tsx', import.meta.url), 'utf8');

test('locked official review offers a stream control when the stream is not ready', () => {
  // Capture is hidden once the dataset is locked, so the review screen must carry its own reconnect control,
  // otherwise Play (which needs a ready stream) can never be enabled after a refresh or Back.
  const block = source.match(/\{datasetLocked && !streamReady && <section[\s\S]*?<\/section>\}/);
  assert.ok(block, 'review screen must render a reconnect section while datasetLocked && !streamReady');
  assert.match(block[0], /toggleStream\(\)/, 'reconnect control must use the normal stream toggle');
  assert.match(block[0], /Connect device/);
  assert.match(block[0], /Start mock stream/);
});

test('reconnect control does not weaken the lock', () => {
  assert.match(source, /disabled=\{!!recoveryError \|\| training \|\| datasetLocked\} onClick=\{\(\) => goTo\('capture'\)\}/, 'Back to capture must stay disabled while locked');
  assert.match(source, /if \(next === 'capture'\) return !datasetLocked;/, 'capture navigation must stay blocked while locked');
});
