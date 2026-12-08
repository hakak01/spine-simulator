# Progress: mixed reality (MR) mode for TFESI

Plan: `SPEC.md`. Work is split into 4 sessions (to save tokens).

| Session | Work | Status |
|---|---|---|
| 1 | SPEC.md, PROGRESS.md, copy files from Kn33-arthos, Feature 1 (MR session), Feature 2 (rod calibration) | done (8 Dec 2026) |
| 2 | Feature 3: block calibration (stickers, patient placement, shift, skin match, anchor) | done (8 Dec 2026) |
| 3 | Feature 4: the rod drives the needle | next |
| 4 | Fixes after the headset test | |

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
