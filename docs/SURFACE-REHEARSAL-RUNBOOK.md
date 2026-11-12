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
New-Item -ItemType Directory C:\EMGData\surface-01   # surface-02 on the second Surface, etc.
```

Never reuse or copy a data folder between Surfaces: the folder holds that Surface's unique device ID. A folder that has had IDs issued must never be edited by hand.

## 3. Launch (every session)

```powershell
cd C:\EMG\app
$env:EMG_ADMIN_PIN = Read-Host "Admin PIN"      # typed at the prompt; never saved in a file or this document
npm.cmd run pilot -- --production --data-dir C:\EMGData\surface-01 --host 127.0.0.1 --port 5215
```

Keep this terminal open (closing it stops the app). Open `http://127.0.0.1:5215/admin` in **Chrome or Edge** (Web Bluetooth). Participants use `http://127.0.0.1:5215/`.

**Always use exactly this address and port.** Unsaved records are held in this browser's storage for this exact origin; a different port, a different browser profile, or a private window will not see them.

Production preview was loaded in real Chromium on Linux with no runtime errors. That is not a Windows or Bluetooth check.

## 4. Researcher setup (before any participant ID is issued)

1. Admin: sign in, set the **device label** (e.g. `Surface 01`). Write down the **device ID** shown.
2. Create the classroom experiment: classroom ID, meeting/session ID, assigned condition (Button Start or Threshold Start), measured examples per gesture (default 6), measured game trials (default 10, even).
3. Read the **setup fingerprint**. All Surfaces in one classroom must show the **identical fingerprint**. If not, stop and fix that Surface's entries before issuing IDs.
4. Record on the setup sheet: Surface label + device ID, **Ganglion board ID/label paired to this Surface**, classroom/meeting IDs, condition, counts, fingerprint, who checked it.
5. Issue test IDs (tick the test/demo option). Issuing IDs **locks** the configuration permanently.
6. Electrode placement stays **provisional**: follow `docs/NEXT-STUDY-SETUP-DRAFT.md`, and record exactly what was used.

## 5. Consecutive participants

You do **not** need to reload the page between participants on the same Surface. An automated test runs two participants of different classes/conditions through one app instance and checks recordings, practice model, pending saves, attempt/session scope and assignments stay separate. Leave the app open, use **Leave**, then enter the next ID.

## 6. REJECTED-SAVE PROCEDURE (real collection)

A red/amber banner such as **"Practice save issue — unresolved … Retry saving practice"** or **"Study data is still not saving."** means the server refused or could not store a record. The app keeps the record and refuses to skip it. Protect that.

**Do now**
1. **STOP collection on that Surface.** Tell the participant to pause. (The app queues further practice captures behind the unsaved one rather than blocking them, so stopping is a manual step. Do not let the participant continue.)
2. **Do not** start another participant on that Surface.
3. Write down: time, Surface label, participant ID, the exact banner text (photograph the screen).
4. Leave the browser tab and the server terminal open.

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
2. Press **Retry saving practice** (or wait for automatic retry). The banner should clear and the held records are delivered once, in order.
3. If the banner persists, or you are unsure: **leave the Surface out of collection**, keep everything as is, and contact Vincent. Do not attempt a workaround.

## 7. Test the banner safely (DISPOSABLE test data only)

Use a throwaway folder and a different port, and a TEST ID. **Never do this on a real data folder.**

```powershell
New-Item -ItemType Directory C:\EMGData\TEST-banner
$env:EMG_ADMIN_PIN = Read-Host "Admin PIN"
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
- [ ] **Ganglion reconnect**: unplug/disconnect mid-session; app asks to reconnect and redo resting setup; pending saves preserved; session continues without a full restart
- [ ] Submit completes and shows saved
- [ ] **Restart recovery**: stop the server terminal, relaunch with the same `--data-dir` and port; participant re-enters ID and resumes; device ID and fingerprint unchanged
- [ ] **Exports**: Admin → **Export study data** on each Surface; then `node scripts\combine-classroom-exports.mjs --out C:\EMGData\combined-rehearsal <surface-01.zip> <surface-02.zip>`; combined output lists both devices, no ID collisions; originals untouched
- [ ] **Rejected-save drill** (section 7) on the disposable folder, and the section 6 steps read aloud by the researcher
- [ ] Confirm rehearsal data is marked test and kept separate from any real data

## 9. Known limits before real participants

- Native Windows, real Ganglion/Bluetooth and the hardware timing of the 2-second capture and red zone are **unobserved**.
- The practice-capture screen does not hard-stop capture after a failed save (see section 6).
- Electrode site/instructions provisional; IRB coverage; introduction video not delivered.
- 33 inherited tests fail identically on the validated baseline `4976075` (Linux mirror); their cause was not investigated.
