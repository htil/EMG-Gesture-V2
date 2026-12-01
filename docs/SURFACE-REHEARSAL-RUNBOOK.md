# Supervised Surface / Ganglion rehearsal runbook

**Status: rehearsal with TEST participants only.** This build is approved for supervised native-Windows/Surface rehearsal. It is **not** approved for real participant collection. The electrode site is still provisional, IRB coverage is not established here, and nothing in this document has been run on a real Surface or Ganglion by the agent.

Branch: `study/classroom-between-subject-pilot-20261111` (local; not pushed). Protected rollback tags: `pre-pilot-20261111`, `pre-within-subject-v2-20261111`, `pre-classroom-pilot-20261111`. The previously validated build is branch `pranay/flow-based-ui` @ `4976075` and must not be modified.

---

## 1. Get the code onto each Surface (no push required)

The branch is not on GitHub. Use the git bundle supplied with this runbook (`emg-classroom-pilot.bundle`, with its SHA-256 in `emg-classroom-pilot.bundle.sha256`). Copy both files to the Surface by USB.

```powershell
# PowerShell on the Surface
Get-FileHash C:\Transfer\emg-classroom-pilot.bundle -Algorithm SHA256   # must equal the value in the .sha256 file
git clone C:\Transfer\emg-classroom-pilot.bundle C:\EMG\app -b study/classroom-between-subject-pilot-20261111
cd C:\EMG\app
git log -1 --format=%H        # must equal the commit hash you were given
```

Do **not** copy `node_modules` or `dist` from Linux or from another PC; install natively:

```powershell
node --version                # must be v22.x
npm.cmd ci                    # needs internet ONCE, before the classroom day
npm.cmd run build
```

## 2. One data folder per Surface (outside the checkout)

```powershell
New-Item -ItemType Directory C:\EMGData\surface-A   # surface-B on the second Surface, etc.
```

Never reuse or copy a data folder between Surfaces: the folder holds that Surface's unique device ID. A folder that has had IDs issued must never be edited by hand.

## 2a. Surface letters and participant IDs

Each Surface gets a **letter**, written on a sticker on the Surface. It is passed once with `--letter X`, stored in that data folder's `device.json`, and can never change: launching the folder with a different letter is refused, and a new folder with no `--letter` is refused. **A-W are real-study Surfaces; X, Y and Z are rehearsal Surfaces.** A real Surface issues only real IDs and a rehearsal Surface only test IDs, so rehearsal data can never be mistaken for study data (rehearse on a Surface set to X, Y or Z, with its own data folder).

Participant IDs are the letter plus a two-digit number, **A-01, A-02, ...** (stored as `A01`; typing `A01`, `a-01` or `A 01` all work). Generate up to 20 at once; numbering continues if you issue more later or create another classroom session on the same Surface (maximum 99 per Surface). Use the same code in Qualtrics. Because IDs are sequential, a typo such as A-07 for A-08 opens another unissued slot, not an error: **the researcher types the ID from the card and checks it against the screen.**

A new class uses new letters and fresh data folders. The combiner refuses to merge exports if two different Surfaces claim the same letter. Lab asset tags (e.g. `HTIL 2`, `2025-040`) go in the optional device label, which is only for traceability. Older data folders with no letter keep their long IDs.

## 3. Launch (every session)

```powershell
cd C:\EMG\app
$env:EMG_ADMIN_PIN = [System.Net.NetworkCredential]::new('', (Read-Host 'Admin PIN' -AsSecureString)).Password   # hidden prompt; never typed into a file or this document
npm.cmd run pilot -- --production --data-dir C:\EMGData\surface-A --letter A --host 127.0.0.1 --port 5215
```

**About the PIN:** it is read only the *first* time a fresh data folder is started, and is then stored **in plaintext** in that folder's `settings.json`. Later launches ignore the environment variable. Treat every data folder as sensitive: never copy it to another Surface, share it, or attach it to a message. (If a launch fails with a PIN error on a *fresh* folder, set the variable and retry.)

Keep this terminal open (closing it stops the app). Open `http://127.0.0.1:5215/admin` in **Chrome or Edge** (Web Bluetooth). Participants use `http://127.0.0.1:5215/`.

**Always use exactly this address and port.** Unsaved records are held in this browser's storage for this exact origin; a different port, a different browser profile, or a private window will not see them.

Production preview was loaded in real Chromium on Linux with no runtime errors. That is not a Windows or Bluetooth check.

## 4. Researcher setup (before any participant ID is issued)

1. Admin: sign in, press **Initialize / inspect this Surface** (this creates the device identity and shows the **device ID**; write it down), then type a label (e.g. `Surface 01`) and press **Save device label**.
2. Create the classroom experiment: classroom ID, meeting/session ID, assigned condition (Button Start or Threshold Start), measured examples per gesture (default 6), measured game trials (default 10, even).
3. Read the **setup fingerprint**. All Surfaces in one classroom must show the **identical fingerprint**. If not, stop and fix that Surface's entries before issuing IDs.
4. Record on the setup sheet: Surface label + device ID, **Ganglion board ID/label paired to this Surface**, classroom/meeting IDs, condition, counts, fingerprint, who checked it.
5. Issue test IDs (tick the test/demo option). Issuing IDs **locks** the configuration permanently.
6. Electrode placement stays **provisional**: follow `docs/NEXT-STUDY-SETUP-DRAFT.md`, and record exactly what was used.

## 5. Consecutive participants

You do **not** need to reload the page between participants on the same Surface. An automated test (a mounted-component fixture with a real server, **not** a real browser) runs two participants of different classes/conditions through one app instance and checks recordings, practice model, pending saves, attempt/session scope and assignments stay separate. Leave the app open, use **Leave**, then enter the next ID.

### 5a. Handover check (required before every next participant)

The save queue is stored in the browser profile and is shared by everyone who uses that browser. Unsent recordings from one participant stay there, in order, and are never discarded; the next participant's entry is blocked until they are saved. Before starting the next participant, the researcher confirms ALL of these for the previous participant:

1. The session was **submitted** and shows "Session complete" (not just Leave).
2. The save indicator shows **no pending saves** and there is **no recovery error or save warning**. Note that the participant screen itself does not warn while saves are failing; check the Admin page's save alerts for that participant too.
3. Only then press Leave and enter the next ID.

If entry shows **"Earlier recordings are blocking entry"**: stop. Do not clear browser storage, switch browsers or profiles, or delete files. Fix the connection, press **Retry saving and check ID**, and use section 6 if it does not clear. Use the **same browser profile** until the queue is empty; a different profile cannot see, and will not protect, the earlier participant's unsent recordings.

## 6. REJECTED-SAVE PROCEDURE (real collection)

A save problem appears as **"Practice save issue — unresolved"** (with a **Retry saving practice** button), **"Round not saved"**, **"Checkpoint not saved"**, **"Practice skip not saved"**, **"Round transition not confirmed"**, or, on the ID-entry screen, **"Earlier recordings are waiting to save."** After three failed attempts the Admin screen may also show **"Study data for <ID> is still not saving."** (that alert is itself sent to the server, so it may not appear when the server is rejecting everything). Any of these means the server refused or could not store a record. The app keeps the record and refuses to skip it. Protect that.

**Do now**
1. **STOP collection on that Surface.** Tell the participant to pause. (The app queues further practice captures behind the unsaved one rather than blocking them, so stopping is a manual step. Do not let the participant continue.)
2. **Do not** start another participant on that Surface.
3. Write down: time, Surface label, participant ID, the exact banner text (photograph the screen).
4. Leave the browser tab and the server terminal open. Photograph the banner **before** pressing "Hide details" (hiding it removes the message but not the problem).
5. Do not close or kill the server mid-save without noting it; records stay safe in browser storage, but you must relaunch on the same address and port.

**What the app does and does not block** (read from the code): practice capture is *not* blocked after a failed save; later captures queue behind the unsaved one. Advancing *is* blocked: the practice must finish saving before the session moves to measured work, measured saves must finish before training, the next round and submit, and entering a new participant ID on that Surface is refused ("Earlier recordings are still waiting…") until earlier recordings are saved. **Leave** and **Next participant** do not wait for saves, so the block shows up at the next ID entry. The measured-data queue is **one shared outbox per browser**: one stuck record for participant A stops participant B from starting on that Surface, which is the intended protection and why the rule is *stop the Surface*.

**Never**
- clear browser/site data, history, cookies or storage; use a private window; or switch browser/profile/port
- reset or re-issue the participant, press Reset, or delete/rename/edit anything in `C:\EMGData\...` (especially `device.json`)
- re-enter the data, copy records between Surfaces, or "just continue"
- restart with a different `--data-dir`

**Investigate (read-only)**
- Read the banner message and the server terminal output.
- Common causes: server started with the wrong `--data-dir` (device identity missing/changed), disk full, folder permissions, antivirus locking files, configuration edited after IDs were issued.

**Resolve**
1. Fix the **cause** (e.g. relaunch with the original `--data-dir` and the same address/port).
2. Press **Retry saving practice**. There is **no automatic retry for practice records**; they are retried only by that button, by the next save, or when the next participant ID is submitted. (Measured-data saves do retry automatically on a timer, at most every 15 seconds.) When fixed, the banner clears and held records are delivered once, in order.
3. If the banner persists, or you are unsure: **leave the Surface out of collection**, keep everything as is, and contact Vincent. Do not attempt a workaround.

## 6a. Refused-record banner (candidate build)

If the server permanently refuses a record that belongs to an EARLIER participant on this browser (HTTP 400/404/409/413/422), the next participant is no longer blocked. The record is moved, not deleted, into the browser's `emg-rejected-records` store, a save alert is posted to the server, and the ID-entry screen shows **"N record(s) from an earlier participant were refused by the server and set aside"** with a **Download refused records** button.

**Do:** press **Download refused records**, keep the file, write down which participant and time, and tell Vincent. Do not clear browser storage. A refusal for the participant being entered, and any temporary failure (network, server error), still blocks entry exactly as in section 6.

Also fixed in this build: a participant who trained, then deleted and re-recorded practice examples, could not rejoin (`400 Training/game needs all retained practice samples`). If a rejoin still fails, treat it as section 6.

## 6b. Open entry (Start button), candidate-2

Off by default. Admin page, classroom experiment: **Open entry (Start button)** checkbox. When ON, the participant screen shows **Start**; pressing it hands the participant the next unused issued ID (real IDs before test IDs; none is given out twice) and goes straight into the app. The ID is shown in the page header for the whole session; tell participants to remember or note it. **I already have an ID** opens the ID box; after typing, the app asks **Continue as X07?** and says whether the ID is new, in progress or finished.

Claimed IDs are listed in the same admin panel with the claim time. An ID that was claimed but never started shows a **Release** button, which hands it out again; started IDs cannot be released. If every issued ID is claimed, Start says "No unused IDs are left. Ask a researcher." Turn the checkbox off to return to typed IDs.

## 7. Test the banner safely (DISPOSABLE test data only)

Use a throwaway folder and a different port, and a TEST ID. **Never do this on a real data folder.**

```powershell
New-Item -ItemType Directory C:\EMGData\TEST-banner
$env:EMG_ADMIN_PIN = [System.Net.NetworkCredential]::new('', (Read-Host 'Admin PIN' -AsSecureString)).Password
npm.cmd run pilot -- --production --data-dir C:\EMGData\TEST-banner --host 127.0.0.1 --port 5216
```

1. At `http://127.0.0.1:5216/admin`, create a classroom, issue one **test** ID, start practice as that participant and record the resting setup.
2. In a second PowerShell window, induce the fault:
   `Rename-Item C:\EMGData\TEST-banner\device.json device.json.held`
3. Capture one gesture. Expect the **Practice save issue — unresolved … Device identity missing with classroom evidence** banner and a **Retry saving practice** button. Nothing is accepted by the server meanwhile.
4. Restore: `Rename-Item C:\EMGData\TEST-banner\device.json.held device.json`, then press **Retry saving practice**. Expect the banner to clear.
5. Delete `C:\EMGData\TEST-banner` afterwards (it is disposable).

An automated test (`tests/classroom-rejected-save.test.mjs`) runs this same sequence against the real server code. It covers the **practice** save path. The measured-capture path shows "Study data is still not saving." from the same queue design, but that banner path was not exercised in a browser.

## 8. Hardware rehearsal checklist (two Surfaces)

Mark each with date/initials; record failures verbatim.

- [ ] Both Surfaces: build matches the given commit hash; `npm.cmd run build` succeeded; separate data folders
- [ ] Device IDs are **different**; labels set; Ganglion board ID written next to each Surface
- [ ] Same classroom ID, meeting ID, condition and counts entered; **fingerprints identical**
- [ ] Surface 1 test participant A, Surface 2 test participant B: IDs issued, **no ID shared** between Surfaces
- [ ] Button class Surface: participant sees Button Start only; Threshold class Surface: Threshold Start only (run once per condition; swap classes in a separate rehearsal, not mid-class)
- [ ] Resting calibration → practice (2 per gesture) → practice game (6 trials) → measured (6 per gesture) → official game (10 trials) → Submit
- [ ] Practice-skip: researcher PIN + reason recorded; calibration still required
- [ ] **Consecutive participants**: second test participant on the same Surface, no page reload; no data from the first appears
- [ ] **Handover check (5a)**: before each next participant, the previous one is submitted with no pending saves or recovery errors (Admin shows no save alert). Drill once on disposable data: with the server stopped, record an example, press Leave, enter the next ID, and confirm "Earlier recordings are blocking entry"; restart the server, press Retry, and confirm the next participant enters and the first participant's records are saved once under their own ID
- [ ] **Held official game** (fixed in `4d1cd6c`; verified only on a simulated signal, never on hardware): during the official game, cause a signal stall (disconnect the Ganglion). The game shows "Game held — reconnect, then redo resting setup". Reconnect, press **Redo resting setup**, record the 10 s rest, press **Resume same run**. Expect the run to continue and finish with no error banner. The official dataset and model stay locked throughout (a rest is the only record accepted after the lock). Record anything else verbatim.
- [ ] **Ganglion reconnect**: unplug/disconnect mid-session; app asks to reconnect and redo resting setup; pending saves preserved; session continues without a full restart
- [ ] Submit completes and shows saved
- [ ] **Restart recovery**: stop the server terminal, relaunch with the same `--data-dir` and port; participant re-enters ID and resumes; device ID and fingerprint unchanged
- [ ] **Exports**: Admin → select the classroom experiment → **Export study data** on each Surface (the download is named `<experimentId>-study-data.zip`; rename it to include the Surface label, e.g. `surface-01.zip`); then `node scripts\combine-classroom-exports.mjs --out C:\EMGData\combined-rehearsal <surface-01.zip> <surface-02.zip>`; combined output lists both devices, no ID collisions; originals untouched. The combiner **refuses** (writes nothing) if two exports for the same classroom+meeting disagree on assigned condition or setup fingerprint, or if the same export is supplied twice. The combiner now flattens every trial (measured **and** practice, labelled in a `purpose` column) into `trials.csv/json` with device, classroom, participant, condition, session/round, trial index, target, prediction, correctness and timing, and keeps each original outcome verbatim in `trials.json` (`rawOutcome`) and the untouched original ZIPs under `originals\`. It refuses, writing nothing, on an unsupported schema, a hash mismatch, a participant/device/condition/session that does not match the export, a non-contiguous trial index, a wrong attempt ID, an unknown result, or two exports that disagree about the same trial. Re-exports of the same Surface merge without duplicates. **Check `combined-manifest.json` counts (participants, rounds, measured and practice trials) against what you actually ran.** This pipeline is tested on synthetic and server-generated exports only; do not treat it as analysis-ready until it has been validated on rehearsal data from real Surfaces.
- [ ] **Evaluation-data instrumentation** (see 8a): after the official game, export both Surfaces and run the combiner; confirm `trials.json` rows say `evidence: present`, `windowSampleCount` is plausible for 2 s at the Ganglion rate (~400 for 200 Hz), and `evaluation-windows.csv` has one row per sample
- [ ] **Rejected-save drill** (section 7) on the disposable folder, and the section 6 steps read aloud by the researcher
- [ ] Confirm rehearsal data is marked test and kept separate from any real data

## 8a. What the rehearsal now records for the alignment question (evaluation instrumentation)

Added without touching the capture/cue/threshold/classifier path. Per official and practice game trial: the exact 2 s raw samples handed to the classifier (`time`, `raw`), the classifier's own confidence, support margin, nearest distance, neighbor distances/gestures/sample IDs, class supports, features and unknown/abstain status. Per run: client commit (and dirty flag), classifier k, abstention thresholds, feature set, preprocessing constants. Per training capture: Button press, countdown start, scheduled and observed countdown end, trigger request; Threshold onset and trigger; recording start/end. The export manifest also names the server commit.

Combine as before (`node scripts/combine-classroom-exports.mjs --out <dir> a.zip b.zip`). New outputs: `evaluation-windows.csv` (one row per archived sample, with `msFromCue` and `msFromWindowStart`), `training-captures.csv` (capture timing and onset/press offsets; compare `triggerMinusOnsetMs`, `countdownLagMs`), and extra `dx*`/`window*`/`classifier*` columns in `trials.csv/json`. A trial window's SHA-256 is recomputed by the combiner and compared with the server's hash list; any mismatch refuses the whole combine.

Limits: data exported before this build combine as `evidence: absent` (never counted as complete). `clientCommit` is the git HEAD when `npm run build` ran, so **build from a clean checkout of the stated commit** (`clientDirty: true` means uncommitted tracked changes). Browser and server clocks are both `Date.now()` on the same Surface; hardware sample timestamps from the Ganglion may differ from it, which is exactly what the rehearsal should measure. Nothing here is a validated analysis; it only makes the question answerable.

## 9. Known limits before real participants

- Native Windows, real Ganglion/Bluetooth and the hardware timing of the 2-second capture and red zone are **unobserved**.
- The practice-capture screen does not hard-stop capture after a failed save (see section 6).
- The combined trial tables are implemented and tested on synthetic/server-generated exports but **not yet validated on real-hardware rehearsal data**; the pipeline is not analysis-ready until it has been.
- Classroom runs must be saved through the normal collection path; the old `/runs` endpoint now refuses classroom participants (it was never used by the app, and anything saved there would not have appeared in an export).
- The measured-data save-failure path was not exercised in a browser; only the practice path was.
- Electrode site/instructions provisional; IRB coverage; introduction video not delivered.
- 33 inherited tests fail identically on the validated baseline `4976075` (Linux mirror); their cause was not investigated.
