import test from 'node:test';
import assert from 'node:assert/strict';
import { stageAfterGameHandoff } from '../src/app/study/gameInterruption.mjs';

const CLASSROOM = 'classroom-between-subject-v1';

test('incomplete classroom game returns to review instead of leaving an inert game mounted', () => {
  assert.equal(stageAfterGameHandoff(CLASSROOM, 'game', 'incomplete'), 'review');
});

test('complete game still advances to results', () => {
  assert.equal(stageAfterGameHandoff(CLASSROOM, 'game', 'complete'), 'results');
});

test('legacy incomplete handoff retains its existing stage', () => {
  assert.equal(stageAfterGameHandoff('legacy-fixed-v1', 'game', 'incomplete'), 'game');
});
