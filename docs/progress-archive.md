# Progress: mixed reality (MR) mode for TFESI

Plan: `SPEC.md`. Work is split into 4 sessions (to save tokens).

| Session | Work | Status |
|---|---|---|
| 1 | SPEC.md, PROGRESS.md, copy files from Kn33-arthos, Feature 1 (MR session), Feature 2 (rod calibration) | done (8 Dec 2026) |
| 2 | Feature 3: block calibration (stickers, patient placement, shift, skin match, anchor) | done (8 Dec 2026) |
| 3 | Feature 4: the rod drives the needle | done (8 Dec 2026) |
| 4 | Fixes after the headset test | part 1 done (9 Dec 2026); part 2 waits for the headset notes |

## Session 4, part 1 (9 Dec 2026): before the headset notes

No headset notes yet (none in the repo or on PR #2), so this part only closes the open points of session 3.

Done:
- The three missing browser checks (`tests/browser/mrsession.cjs`): "Needle fully in" (rod 96 mm in, 89 mm needle holds at
  89.0 mm, message shown, follows back to 60 mm), the needle removed when the patient is shifted, and the 5-inch needle
  (enters, hub 127.0 mm from the tip, fully in at 127.0 mm). The test finds a rod line with no bone for 140 mm for this.
- Fix found by the shift check: after a shift (or REMOVE NEEDLE) with the rod still in the foam, a new needle appeared at once
  where the rod now crossed the moved skin: a puncture the user never made, maybe already deep. New rule `entryGate` in
  `src/mr/blockmath.js` (used by `src/mr/rodneedle.js`): a needle enters only when the rod tip has been seen outside the virtual
  skin, or on it (under 1 mm in, e.g. right after MATCH SKIN HERE), since the last removal or patient move. Until then the NEEDLE page says "Pull the rod back out of the foam, then push in again"; the shift message adds
  "Pull the rod out." Leaving the skin by pulling out (5 mm) works as before. SPEC.md section 8.
- `docs/mr-headset-test.md`: one step list (24 steps) for the headset test, with what to note (mm, PASS / FAIL, OK / PROBLEM).
  It collects the "things to check" of sessions 1-3 below.

Tests run (all pass):
- `node tests/mr/run.mjs`: 107 checks (blockmath 70: 7 new for `entryGate`).
- `node tests/browser/mrsession.cjs` (emulated Quest 3): 80 checks (15 new), no console errors. The same test run on the old
  `rodneedle.js` fails the shift check (a new needle was in the skin right after the shift), so the check catches the bug.
- `node tests/browser/pagecheck.cjs`, `node tests/browser/vrsession.cjs`: phone, VR and MR pages load with no console errors;
  VR unchanged.

Next (part 2): do the headset test with `docs/mr-headset-test.md` and paste the notes; the fixes come from them.

## Session 3 (8 Dec 2026)

Done (Feature 4, SPEC.md section 8):
- New `src/mr/rodneedle.js`: every frame in MR the real rod drives the needle. Smoothed pose (One Euro `PoseFilter`, needle only:
  calibration and touches still use the raw pose) -> tip + direction -> sim world. The needle enters when the real tip is 1 mm
  inside the virtual skin (entry point = where the rod line crosses the skin). The hand logic of `src/xr.js` `holdNeedle` is
  reused: virtual hub one needle length behind the tip, `needle.aim(entry - hub)`, `needle.advance(real depth - needle depth)`.
  `src/needle.js` is not changed: under 15 mm the rod re-aims, deeper the needle rules hold the shaft.
- Pure maths in `src/mr/blockmath.js` (tested in Node): `entryPoint`, `realDepthMM`, `rodStep` (dead band 0.5 mm, bone stop,
  overshoot over 3 mm = warning, real tip 5 mm back out = leave, fully in), `restOnFoam`. Constants in `config.js`.
- Bone: one buzz + tick at contact (existing `boneFeedback`); over 3 mm past it: red message "Pushing through bone - pull back"
  (new `tone` argument of `xr.say`) + buzz at most every 0.5 s; pulling back makes the needle follow the rod again.
- Skin marker: rod tip within 3 mm of the block top (over the block, no needle in the skin) puts the pen's metal tip there, so a
  SHOT shows it. The pen model is never drawn in MR.
- Lost controller (no pose or `emulatedPosition` for 0.2 s): needle frozen, red "Controller not seen - look at your hands".
- MR panel: third page NEEDLE (live state, DEBUG, SMOOTHING, REMOVE NEEDLE). Help card line updated. The hub can be turned
  before the needle enters (the notch is kept; the page shows it).
- Hooks: `src/xr.js` (`say(text, sec, tone)`, no `needle.relax` in MR: the rod holds the hub), `src/mr/mr.js` (RodNeedle, page),
  `src/mr/settings.js` (`showDebug`). `src/main.js` needed no change (`mr.update(dt)` was already called with dt).
- Decisions (details in SPEC.md section 8):
  - Out of the skin there is no virtual needle at all (not "in the hand"): nothing on the C-arm image, nothing drawn.
  - "Leaves the skin" is measured along the track from the virtual skin entry point (5 mm back out), not "above the foam top":
    when the virtual skin and the foam top differ (no MATCH SKIN yet) the foam-top rule would remove or keep the needle wrongly.
  - The virtual needle is drawn only in GHOST and SOLID view (HIDDEN = real rod + C-arm image only).
  - The needle is removed when the patient moves on the block (shift, stand side, skin match, other root or side), when a
    calibration or touch starts, when the needle hand changes, and at MR start / end. A Quest anchor refinement (block moved by
    0.2 mm or more) does NOT remove it.
  - The rod needs a calibrated tip AND direction; otherwise the NEEDLE page says what is missing.

Tests run (all pass):
- `node tests/mr/run.mjs`: 100 checks (blockmath now 63: entry point, real depth, step rules, foam rest).
- `node tests/browser/pagecheck.cjs`, `node tests/browser/vrsession.cjs`: unchanged (phone, VR and MR pages load with no console
  errors; VR still works).
- `node tests/browser/mrsession.cjs` (emulated Quest 3): 65 checks. New: the needle enters when the tip crosses the skin (10.0 mm
  rod = 10.0 mm needle, entry on the skin surface and on the rod line), re-aims with the rod under 15 mm, only leans at 30 mm
  (9.9° of 10°, track not turned), bone stops the needle (52.5 mm; straight line to bone 53.0 mm), 8.5 mm past it gives the red
  message, pulling back makes the needle follow, 3 mm out stays placed, 7 mm out leaves, a new entry = a new puncture, 0.3 mm
  tremor changes the depth by 0.0 mm, HIDDEN draws no needle and GHOST does, trigger injects contrast, a lost controller freezes
  the needle and says so, the rod tip on the foam gives the pen marker on a SHOT, no needle or pen left after exit.
  Test-only: `window.__emu = true` makes the emulator report `emulatedPosition` (a lost controller).

Not done yet / open points:
- Not tested on the real headset yet (nothing about real tracking noise, foam feel or lag is known).
- No automatic test for: the "Needle fully in" message, the removal of the needle when the patient is shifted, the 5-inch needle.

Things to check on the headset (for session 4):
- Entry: does the needle enter when the rod tip crosses the virtual skin, and does it feel like the foam top (after MATCH SKIN HERE)?
  Where the real foam top and the virtual skin differ, the entry is early or late: tell me how many mm.
- Lag: does the needle keep up when you push or pull fast? Compare SMOOTHING on and off (NEEDLE page). One Euro defaults
  (`minCutoffHz` 1.5, `beta` 20) are the knee app's and are not tuned for this.
- Tremor / drift: with the rod resting in the foam, does the depth stay still (dead band 0.5 mm)?
- Bone: is the buzz at contact clear, and does "Pushing through bone" show at the right moment? Is 3 mm the right limit?
- Does the controller get lost (red message) when your hand or the rod covers it? How often?
- Skin marker: is "within 3 mm of the block top" easy to meet on the real, uneven foam?
- Is it right that the needle is removed when you shift the patient or match the skin?

## Session 2 (8 Dec 2026)

Done:
- Copied from Kn33-arthos `js/boxmath.js` (logic unchanged) into the top part of the new `src/mr/blockmath.js`:
  `Sampler` (0.5 s still touch, 3 mm), `toAnchor`, `fromAnchor`, `dirToAnchor`, `dirFromAnchor`; their checks copied
  into `tests/mr/blockmath.test.mjs`. The anchor flow in `src/mr/block.js` uses the same API calls as `js/boxmode.js`.
- New: `src/mr/blockmath.js` (block frame from 3 stickers with warnings, stand side, patient placement, shift limit,
  skin top / skin match, sticker check; pure, tested), `src/mr/block.js` (the block in the headset), constants in
  `config.js`, settings in `settings.js` (`standSide`, `showOutline`, `block`, `shiftMM`, `skin`).
- `src/main.js` hook: `simRoot` group (patient, needle, pen, C-arm model). Identity in phone, VR, and MR before the
  block is placed.
- MR panel: two pages, RODS (session 1) and BLOCK + PATIENT: CALIBRATE BLOCK, CHECK STICKER 1, USE SAVED,
  I STAND ON PATIENT'S LEFT / RIGHT, shift HEAD / FEET / PT LEFT / PT RIGHT 2 cm, NO SHIFT, MATCH SKIN HERE,
  RESET SKIN, OUTLINE. Help card line updated.
- Page MR tab: stand side, shift buttons, Reset skin match, Forget block; block lines under the rod lines.
- Decisions (details in SPEC.md section 7):
  - The stickers already fix the head end and the user's side, so a calibration sets "I stand on the patient's ..."
    from them. Choosing the other side turns the patient round (head at the sticker 3 end): both sides can be
    practised without moving the block.
  - Default height: the skin straight over the foramen on the block top. "Match skin here" stores a lift (+ up)
    relative to that, limit ±60 mm; it is kept for shifts and root changes.
  - Room positions from an earlier session are not trusted: the block comes back by its Quest anchor, or by USE SAVED
    (then CHECK STICKER 1), as in the knee app.
  - C-arm screen: once the block is known, beyond its far side (half width + 20 cm), 45 cm above the top.

Tests run (all pass):
- `node tests/mr/run.mjs`: blockmath 38, calibmath 9, regmath 12, rodmath 16 checks (75).
- `node tests/browser/pagecheck.cjs`: phone, VR and MR pages load with no console errors; knee key unchanged.
- `node tests/browser/vrsession.cjs`: VR unchanged (tray needle and pen, X = shot, slider by ray, exit).
- `node tests/browser/mrsession.cjs` (emulated Quest 3): everything from session 1, plus block calibration by
  touching 3 stickers (40.0 x 30.0 cm, no warnings), stand side from the stickers, foramen under the block centre,
  skin over it at the foam top, head toward stickers 1-2, screen beyond the far side, outline shown, anchor made and
  saved, shift head / right / none, stand RIGHT turns the patient, match skin (8 mm -> 0.0 mm), sticker 1 check
  (2 mm PASS), screenshot looking down at the block (GHOST patient on the block, numbers, HEAD, cross), simRoot back to
  identity after exit, next MR session finds the block by its anchor and puts the patient back.
  Test-only patches: `emulatedPosition` cleared (as session 1) and `crypto.randomUUID` added (plain-http test page).

Not done yet / open points:
- The needle does not follow the rod yet (session 3).
- Not tested on the real headset yet.

Things to check on the headset (for session 4):
- Touching the stickers: is 0.5 s still easy? Does the outline sit on the real block (within 2-3 mm)?
- The Quest anchor brings the block back in the next session (CHECK STICKER 1 ≤ 3 mm).
- The patient lies the right way round for the chosen side; the magenta cross is where you expect the foramen.
- MATCH SKIN: is the virtual skin then at the foam top at the entry point (GHOST view)?
- Screen position beyond the block: comfortable to read while working?

## Session 1 (8 Dec 2026)

Done:
- Branch based on `ccr-88a11139-jlyhfg` (the simulator code; a fast-forward from main).
- Copied from Kn33-arthos (logic unchanged, only import paths): `src/mr/calibmath.js`, `src/mr/regmath.js`,
  `src/mr/oneeuro.js`, `src/mr/calibration.js`, `tests/mr/calibmath.test.mjs`, `tests/mr/regmath.test.mjs`.
  `calibration.js` needed no change at all: its `./settings.js` import is now `src/mr/settings.js`.
- New: `src/mr/config.js` (all MR constants), `src/mr/settings.js` (`spine-mr-settings-v1`, Export / Import JSON),
  `src/mr/rodmath.js` (knee import, tip check, rod length; pure, tested), `src/mr/mr.js` (the MR mode).
- Feature 1: Enter MR button (Quest Browser only, or `?mr=1`), immersive-ar with `local-floor` + `anchors`,
  transparent background, virtual floor / table / C-arm model hidden, patient view HIDDEN / GHOST / SOLID,
  C-arm screen placed beyond the far side (of the target, until the block exists), needle controller Right / Left
  with the C-arm controls on the other controller, MR help card, EXIT MR (screen, wrist, MR panel), MR panel on
  the right of the screen, MR tab on the page. MR forces the TFESI block.
- Feature 2: import from the knee app (read only; swap and probe fine adjust handled), own calibration with the
  copied Calibrator (PASS / FAIL, only a PASS is saved), tip check (3 s rock, tip shift in mm, > 3 mm =
  recalibrate), rod length past the controller with a warning if shorter than the needle, tip marker on the rod.
- Small hooks: `src/xr.js` (MR-aware session start, more than one panel, controller roles in MR, EXIT label,
  virtual controller bodies hidden in MR, buzz on the needle controller), `src/main.js` (renderer alpha, MR tab,
  `toggleNeedleLength`, create the MR module), `src/softtissue.js` (`after` hook for GHOST).

Tests run (all pass):
- `node tests/mr/run.mjs`: calibmath 9, regmath 12, rodmath 16 checks.
- `node tests/browser/pagecheck.cjs`: phone, VR and MR pages load with no console errors; MR tab, knee import
  (knee key unchanged), settings saved.
- `node tests/browser/vrsession.cjs` (emulated Quest 3, Meta IWER): VR still works (tray needle and pen, X = shot,
  setup slider by ray, exit).
- `node tests/browser/mrsession.cjs` (emulated Quest 3): MR session starts (alpha-blend), patient hidden, screen
  placed, roles (X shot, Y AP/LAT, stick click live, grip view, trigger inject), full rod calibration (pivot +
  spin, PASS, saved), tip check (stops after 3 s, PASS), needle hand swap, exit restores VR screen and page.
  Note: the emulator marks every controller pose as `emulatedPosition`; the test (only) clears that flag. The app
  refuses emulated poses for calibration, like the knee app does.

Not done yet / open points (at the end of session 1):
- Patient placement on the block (session 2: done).
- The needle does not follow the rod yet (session 3). The rod shows only a tip marker (green = tip + direction,
  orange = tip only).
- Not tested on the real headset yet.

Things to check on the headset (for session 4):
- Passthrough shows behind the scene (no black background).
- The C-arm screen is in a comfortable place, and the MR panel is readable.
- The tip marker sits on the real rod tip after importing from the knee app and after own calibration.
- Rod length past the controller (about 120 mm expected).

- 25 Dec 2026: token rules, file map and read blocks added to CLAUDE.md.

## New CT, moved from PROGRESS.md on 26 Dec 2026
- New CT (`docs/NEW-CT-PLAN.md`) Step 1: test copy `new-ct/` added (26 Dec 2026). Not yet tested.
- Nerves: seen part of the path, left/right: L3 100/77%, L4 77/41%, L5 35/63%, S1 100/100%. The rest is marked "guessed".
  Supine scan of the same patient: same paths (0.6-1.3 mm apart). Averaging both scans did not make the nerves clearer.
- Step 3: capsule and fat come from the CT, not from Lumb3r-vr (the copies did not fit). For looking only: the needle does not feel them.
- Cases 0271, 0273, 0569, 0809 and Zenodo 10047292 (1.5 mm) looked at, none better: we stay with 0104.

## Moved from PROGRESS.md, 26 Dec 2026
- MR part A of his notes (26 Dec 2026, `new-ct/` only, online on main): MR starts with live X-ray + LIVE button; C-arm see-through (7 %) while it hides the needle or the picture; faint hub ring on the X-ray, about 10 % darker as in a real picture (he said the first one looked like metal); the button under the laser grows 26 px a side.
- MR part B (26 Dec 2026, `new-ct/` only, online on main): screen lower and nearer, 2 VIEWS (saved + lateral, both live), one panel (INJECT, C-ARM, LAYERS, SET-UP, HELP).
- MR needle lost on the X-ray, his report with picture (26 Dec 2026, `new-ct/` only, online on main): fixed. A needle laid on the skin, slid back 5 mm and lifted was taken as "out" and could not enter again; a tip slid on the skin left the X-ray needle up to 30 mm behind (now 2.5 mm at most in the emulator). The needle out of the skin is on the X-ray too. Not yet tested by the user.
- New CT Step 2: real nerves L3-S1 traced on the CT, approved by him, built into `new-ct/` (26 Dec 2026). The old formula nerves were 3-6 mm off. All 6 TFESI targets: epidural, clear path. Not yet tested by the user.
- New CT Step 3: flavum, facet capsule and cartilage, foraminal fat, veins, ganglion shape, L3-4 to L5-S1 (26 Dec 2026). Two new views: "Ligaments" and "Foramen" (see-through bone). 0% deeper than 1 mm in bone, 108k extra triangles. Not yet tested by the user.
- New CT Step 4: X-ray made from a 1.0 mm CT (`new-ct/data/xray_u8.bin.gz`, 14 MB; `new-ct/tools/xray_volume.py`). Same place as the old image (0.02 mm; worst corner 0.12 mm), 24-47% more fine detail. Not yet tested by the user.
