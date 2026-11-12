# Next version: classroom-assigned between-subjects protocol

## Authority and implementation status

Vincent's correction in Discord message `1570200776876499045` supersedes the earlier within-subject brief and the proposed AB/BA condition-pair schedule. That schedule was never implemented and must not be implemented for this version.

This is a revised implementation plan, not a working new application or an approved participant protocol. Base: `4976075e937a0c1a29b6112b4f92712c2eba779e`. Backend, participant workflow, capture algorithms and existing participant records are unchanged in this planning pass. Draft documentation remains separate from participant readiness.

## Confirmed study design

- Between-subjects, with condition assignment at the classroom/cohort level.
- A researcher assigns each classroom either Button Start or Threshold Start. Every participant inherits that assignment and experiences only that condition.
- No AB/BA order, condition switching, paired-condition round or individual balanced assignment in the new protocol.
- One participant round is one collect–train–evaluate cycle in the assigned condition. Later rounds repeat that same condition.
- Introduction and saved resting calibration precede practice/measurement. Reconnect still requires a new saved rest before resuming.
- First exposure: practice capture, 2 retained examples per gesture; separate temporary practice model; 6 balanced practice-game trials; measured capture, 6 retained examples per gesture; separate official model; 10 balanced measured-game trials; Submit.
- Practice is required on first exposure unless an authorized researcher skip is saved. Later rounds omit practice by default. Any researcher-required extra practice must be explicit and recorded.
- Trial-level outcomes, failed attempts and recovery provenance remain available. The proposed counts are time-constrained engineering defaults, not validated statistical minima.

## 1. Version the protocol; preserve old data

Proposed new identifier: `classroom-between-subject-v1`. Do not change the meaning of `between-subject-v2`, `between-subject-v1`, `within-subject-v1` or legacy fixed versions.

Keep old records and readers intact. Existing IDs do not acquire a classroom, different condition or shortened quota implicitly. Do not reinterpret `group_code` as verified classroom assignment or overwrite historical frozen settings. Creating new classroom-protocol IDs is an explicit researcher action.

The baseline already supports fixed-condition repeat rounds, but practice completion, sample/model guards and 20-trial validation are version-specific. Extend protections deliberately rather than merely adding the new identifier to `isPilot`.

## 2. Authoritative classroom assignment

Introduce an authenticated classroom/cohort record with a stable, non-identifying `classroomId`, study/experiment reference, assigned condition and configuration/version reference. A classroom/cohort is the assignment unit, not merely a physical room number.

Use a separate `classroomSessionId` for an actual meeting when applicable. It references the classroom and inherits its condition; it cannot override it. Neither identifier replaces the existing participant dataset `sessionId`.

Researcher admin creates/selects the classroom and explicitly assigns Button or Threshold. Participant ID generation requires that classroom. The server derives each participant's condition from it; individual `balanced` allocation and conflicting caller-supplied conditions are rejected for this version. Existing legacy ID generation remains version-dispatched.

Proposed safety rule: lock a classroom's assignment once its first participant ID is issued. A correction must not move existing participants between conditions or rewrite evidence. Record the administrative mistake and resolve it explicitly, rather than editing the class condition underneath issued IDs.

Validate assignment at join, rest/practice, collection, training, game, Submit, reset/recovery and next-round routes. UI hiding is not the sole enforcement. A forged class/session/condition must fail before writes. Display the assigned method without a participant method selector.

## 3. Frozen configuration and export lineage

For the new protocol, create an immutable, server-owned configuration snapshot when a participant round begins. Persist its version/digest and exact counts with the round, checkpoints and evidence. Existing participants retain their earlier frozen configuration rules.

Snapshot contents include classroom identity/assignment version, assigned condition, protocol version, measured examples per gesture, measured trial count, practice dose/default eligibility, and any configured introduction revision. Save practice decisions/status as auditable round-scoped events, not by silently mutating frozen counts.

Researcher admin exposes measured sample and measured-game trial counts. Balanced games require valid even totals; define and test engineering bounds explicitly without calling them evidence-based accuracy minima. Updates affect only not-yet-started rounds under an explicit new configuration version. They cannot modify a running round on reload, reconnect, ID re-entry or retry.

Default counts and common evaluation/capture timing should match across the two classroom arms. Log any explicitly approved deviation and configuration version so different doses are not silently pooled.

Export classroom ID, classroom-session ID when applicable, assigned condition, assignment/configuration versions, exact round snapshot, practice requirement/disposition/completion evidence, measured lineage and per-trial outcomes. Preserve all prior export files and archived rounds. Saved identities must survive backend restart.

## 4. Practice separation and durable progress

Introduce a new practice-flow version rather than repurposing historical full or brief practice.

Workflow: practice capture → save/readback → temporary practice model → six-trial practice game → practice completion → fresh measured dataset → save/readback → official model → ten-trial measured game → Submit. Model training occurs only after the relevant exact dataset is durably acknowledged.

Use distinct practice/official dataset, model and run identities. Practice examples and temporary models cannot satisfy the official quota/model lock or measured-results denominator. Keep practice outcomes exportable but explicitly labelled and excluded from measured performance.

Persist first-exposure eligibility and practice status: required/in progress/completed/researcher-skipped, or not required for a later round. A researcher skip needs existing researcher authorization plus recorded scope and decision; it is not a participant shortcut. A later-round practice override is also explicit and recorded. An earlier authorized skip remains visible and must never be relabelled as completed practice.

The inspected baseline practice archive queue/rehearsal state is memory-only, whereas ID entry waits for the measured collection ACK barrier. Add a scoped durable practice outbox/checkpoint and exact acknowledgement/readback recovery before claiming the requested re-entry behavior. Entry and next-round transitions must account for both pending practice and measured saves. Preserve queued bytes, original scopes and real failure/Retry behavior.

All game callbacks need immutable launch-scope checks including participant, classroom assignment, dataset session, generation, round, configuration, model and run identity. Late callbacks cannot be attributed to a newly mounted same-condition round.

## 5. Same-condition rounds and recovery

Reuse the newer source-bound advance-intent/receipt/readback architecture with explicit new-version dispatch. A completed round advances only after required evidence is saved and Submit/finalization is committed.

The destination gets a new participant dataset session and round identity, but the same classroom and assigned condition. Persist practice eligibility explicitly; an empty dataset must not automatically reopen practice. Never use the historical within-subject `/progress` condition switch for this protocol.

Preserve Ganglion parsing, fixed two-second capture, stopped/disconnected distinction, reconnect holds, mandatory fresh rest, model lineage, immutable historical receipts and original store ownership. Do not clear rejected queues or invent acknowledgements to proceed. The prior historical immutable-context rejection is not repaired by this plan.

## 6. UI and guidance work retained

- Preserve Pranay's flow-based UI and John's red track indicator.
- Stabilize the existing practice guide dock and status space; separate the spotlight from panel-size feedback. Confirm the observed layout in a browser, not only through CSS assertions.
- Add large, labelled wrist-up/down cues and keep the red zone derived from the unchanged actual capture window.
- Researcher-controlled practice choice at entry reflects saved eligibility; re-entry resumes progress rather than starting or skipping practice again.
- Support a versioned optional introduction video/link plus text fallback. Do not create final video/worksheet content or claim a link view proves comprehension.
- Retain provisional setup/posture materials. No final forearm muscle location is approved.

## 7. Test-first implementation order and acceptance

1. Classroom/participant inheritance contract, immutable assignment and version-dispatch regressions, using disposable data only.
2. Frozen round settings, exact configured quotas/sequences, restart and decoded export checks.
3. Durable practice outbox/checkpoint, real acknowledgement/retry, temporary-model isolation and first-exposure/skip persistence.
4. Mounted complete journeys for synthetic Button and Threshold classrooms: introduction/rest → practice → measured → Submit. Every participant remains in its classroom's condition.
5. Same-condition next round with no practice by default; recovery/reload and explicit researcher override coverage.
6. Guide/cue browser checks, two-second sample-window/red-zone tests, disconnect/recalibration/Resume and stale-callback rejection.
7. Focused legacy and new-protocol suites, typecheck, production build, disposable-store production restart/export checks, independent review and exact-source evidence.

Negative tests must cover mixed assignment within a classroom, attempted reassignment after IDs are issued, forged condition/classroom, changed settings mid-round, partial ACK, unavailable storage, reload during practice/training/game, delayed old callbacks, zero-life runs ending before the required evaluation count, and unchanged historical record hashes.

Software success is not native Windows/Surface/Ganglion or participant-readiness evidence. Real-device data-integrity acceptance remains required before participant collection.

## Essential decisions and boundaries

- **Deployment authority — needed before the classroom API contract is finalized:** do all devices share one authoritative backend/store, or do Windows/Surface devices use independent local stores? A local classroom lock alone cannot guarantee cross-store consistency. Independent stores need an explicit versioned assignment/configuration transfer process; unverified synchronization is not a solution.
- **Proposed safe defaults, not additional participant tasks:** classroom condition locks at first ID issuance; no silent migration of old IDs; classroom meeting IDs cannot override the class assignment; later rounds remain same-condition with no automatic practice.
- **Research/approval review, separate from implementing the app:** classroom allocation procedure, number of classrooms per arm, analysis appropriate to classroom-level assignment, approved single-condition questionnaires, final anatomical site, and real-device gesture/signal validation. Do not claim individual randomization or ask participants to compare two conditions they did not experience.

No backend/workflow changes or software tests were performed in this planning pass. The earlier within-subject assessments remain historical code-inspection evidence only; their condition-pair proposals are superseded.
