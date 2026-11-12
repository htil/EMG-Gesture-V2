# Researcher setup checklist — next-version draft

**Status: engineering preparation only. The final forearm muscle site is NOT approved. This document does not authorize participant collection or establish IRB coverage.**

## Before connecting a participant

- Confirm the applicable consent, study instructions and stop procedures with the responsible researcher.
- Record the app commit, protocol/configuration version, classroom/cohort ID, classroom-session ID when applicable, participant identifier, inherited classroom condition and participant-round identifiers. The confirmed design is classroom-assigned between-subjects: each participant uses only their classroom's assigned condition. Do not mix legacy records with the new protocol or invent classroom assignments for old IDs.
- Keep the intended setup and approved instructions standardized across classrooms and repeat rounds. A participant never switches conditions to perform a setup check. Record deviations rather than hiding them.
- Standardize the board with the indicator light facing up and stabilize it in its appropriate case or on suitable insulating supports. This is the proposed mechanical setup, not a claim that orientation validates signal quality.
- Use the manufacturer's battery-only power arrangement; inspect the board, leads and insulation before use.[1]

## Check the actual pin connections

- Trace the leads to the printed pins; wire color alone does not identify electrical function.
- For the proposed one-channel differential recording, connect the two recording electrodes to the same channel, **+1 and -1**. Confirm the channel's switch is in the manufacturer's differential-input position (UP for the documented Ganglion board), not rerouted to REF.[1][2]
- If using the proposed black elbow lead, confirm it actually connects to **D_G (Driven Ground)**. Do not substitute GNDA, REF or a supply pin. OpenBCI's Ganglion EMG example maps its black D_G lead to the elbow; D_G top/bottom header pins are electrically connected.[1][2]

## Electrode placement is a pending validation decision

- The researcher/advisor must approve the precise muscle, anatomical landmarks, side and orientation after testing both wrist gestures on the actual hardware. No named forearm muscle is prescribed here.
- The proposed pair should be longitudinal over that approved muscle region, with the actual center-to-center spacing measured and recorded. Do not infer the site or spacing from a convenient wire position.
- SENIAM gives **20 mm center-to-center** as its general bipolar-sensor recommendation, with a smaller-muscle caveat that spacing should not exceed one quarter of muscle-fibre length. This is a planning reference, not evidence that a particular forearm site or both requested gestures have been validated.[3]
- The broader muscle-end placement example in the manufacturer's getting-started guide is not an adopted placement protocol for this comparison.[2]

## Signal and recovery check

- Verify the selected physical channel, live Ganglion source and a stable neutral/rest recording. Record noise, clipping, drift, movement artefacts, sample gaps or connection failures without relabelling them as successful gesture acquisition.
- Rehearse wrist up and wrist down comfortably and return to neutral between them. Verify distinguishable, repeatable recordings at the proposed site before approving that site; classifier output alone is not anatomical validation.
- Engineering checks should validate Button Start and Threshold Start separately, with dedicated test participants/classrooms, the same fixed two-second capture duration and matching study settings. Do not switch a real participant's condition for testing.
- After an interruption, reconnect, save a new resting setup and explicitly resume. A temporary sample gap is not proof of Bluetooth disconnection.
- Do not clear pending browser saves, change the record store or overwrite immutable records to obtain a successful entry screen. Escalate rejected saves to the researcher.

## Minimal setup/deviation record

Record, without guessing:
- Board/device identifier and actual orientation; case/support arrangement.
- Channel and actual + / - / D_G mapping.
- Arm/side, provisional or approved muscle/site, landmarks and electrode longitudinal orientation.
- Actual center-to-center spacing in millimetres; electrode type/contact-area description if available.
- Who verified the setup and whether the site is provisional or approved.
- Signal-quality problems, setup changes, reconnects and the visit/condition affected.

Do not label the proposed 2 practice examples per gesture, 6 practice trials, 6 measured examples per gesture or 10 measured trials as statistically validated minimums. They are the user's time-constrained engineering defaults, pending implemented protocol verification and researcher approval.

## Sources

[1] https://docs.openbci.com/Ganglion/GanglionSpecs — OpenBCI Ganglion specifications
[2] https://docs.openbci.com/GettingStarted/Biosensing-Setups/EMGSetup — OpenBCI EMG setup
[3] http://seniam.org/distance.htm — SENIAM inter-electrode distance


## Per-Surface classroom setup sheet (offline; one data folder per Surface)

Record one row per Surface **before** any participant ID is issued. Configuration locks the moment IDs are issued and cannot be edited afterwards.

| Field | Where it comes from |
|---|---|
| Surface asset label / Windows device name | Physical label / Settings → System → About |
| **Study device ID** (UUID) | Admin → Device identity (created once in this Surface's data folder; never edit or copy the folder between Surfaces) |
| **Ganglion board ID** (printed/serial label or Bluetooth name as shown at connect) | Board label; write down which Ganglion is paired with which Surface |
| Classroom ID / meeting (session) ID | Typed by the researcher; identical on every Surface in the room |
| Assigned condition (Button Start or Threshold Start) | Researcher decision; identical on every Surface in the room |
| Counts (measured examples per gesture, measured game trials) | Defaults 6 and 10; must match across Surfaces |
| **Setup fingerprint** | Shown in Admin after saving. **Every Surface in the same classroom must show the identical fingerprint** (it covers protocol, class, meeting, condition, counts, capture duration, intro link; it excludes device ID). Differing fingerprint = a Surface is misconfigured: do not start collection on it. |

Electrode placement and site remain **provisional** until validated on hardware and approved; record which placement was used, and do not treat the written instructions as final.

### Launch on a Surface (Windows, PowerShell)
1. One external data folder per Surface, **outside** the source checkout (e.g. `C:\EMGData\surface-01`). Never reuse another Surface's folder.
2. Build once: `npm run build`.
3. Start: `npm run pilot -- --data-dir C:\EMGData\surface-01 --production --host 127.0.0.1 --port 5215` and open `http://127.0.0.1:5215` in Chrome/Edge (Web Bluetooth for the Ganglion). Set `EMG_ADMIN_PIN` in the environment first (read once for a fresh folder and stored in plaintext in that folder's `settings.json`).
4. Admin → set a human-readable device label, create the classroom experiment, confirm the fingerprint, then issue IDs.
5. No page reload is needed between participants: use **Leave**, then enter the next ID in the same app. (Verified by an automated two-participant isolation test; not yet by hardware rehearsal.) Never clear browser data. If a save-failure banner appears, follow the rejected-save procedure in `docs/SURFACE-REHEARSAL-RUNBOOK.md`: stop collection on that Surface, preserve pending records, investigate, never clear or bypass the queue.
6. After the session, export each Surface's collection ZIP and combine offline: `node scripts\combine-classroom-exports.mjs --out C:\EMGData\combined surface-01.zip surface-02.zip` (read-only on inputs; refuses, writing nothing, if exports for the same class/meeting disagree on condition or setup fingerprint, or if the same export is given twice; trials are flattened into `trials.csv/json`, with originals preserved; verify the counts in `combined-manifest.json`, and do not treat the output as analysis-ready until validated on rehearsal data from real Surfaces).
