# Refresh / Back recovery — browser regressions

Python Playwright scripts (need Chromium, a built app served on EMG_BASE, a rehearsal/test ID, and the harness in
`/workspace/EMG-Robustness-20261129/scripts/` — `matrix.py`, `flow.py`, `rob.py`, `common.py`). They use a paused Playwright clock
so the no-GPU game watchdog does not trigger. Each prints `RESULT: PASS` or `RESULT: FAIL <reason>`.

- `regress_locked_review.py PID reload|back` — official model locked, refresh / Back + re-enter: the participant must be able to
  reconnect the stream, Play and reach Submit. Before the fix: FAIL (no stream control; Play and Back to capture disabled).
- `regress_mock_after_reload.py PID` — test/rehearsal ID in Practice with the rest saved, then refresh: the Mock source must be
  restartable (the Researcher controls are locked during Practice). Before the fix: FAIL (Mock disabled, only Ganglion offered).
- `regress_game_back.py PID` — browser Back during the practice game, then re-enter: the game screen is restored without a stream
  and its exit arrow must leave it. Before the fix: FAIL (arrow was a silent no-op).
- `regress_unacked_capture.py PID [unsent|lostack]` — a practice capture whose POST was cut off by a refresh must still count after restore.
  Timing-dependent: on the old build it failed 1 of 3 runs (`restored UI shows 3, participant recorded 4`), so a PASS alone is weak evidence.
