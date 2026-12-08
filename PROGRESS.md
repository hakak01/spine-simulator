# Progress: mixed reality (MR) mode for TFESI

Plan: `SPEC.md`. Work is split into 4 sessions (to save tokens).

| Session | Work | Status |
|---|---|---|
| 1 | SPEC.md, PROGRESS.md, copy files from Kn33-arthos, Feature 1 (MR session), Feature 2 (rod calibration) | done (8 Dec 2026) |
| 2 | Feature 3: block calibration (stickers, patient placement, shift, skin match, anchor) | next |
| 3 | Feature 4: the rod drives the needle | |
| 4 | Fixes after the headset test | |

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

Not done yet / open points:
- Patient placement on the block (session 2). Until then the virtual patient sits where it is in VR.
- The needle does not follow the rod yet (session 3). The rod shows only a tip marker (green = tip + direction,
  orange = tip only).
- Not tested on the real headset yet.

Things to check on the headset (for session 4):
- Passthrough shows behind the scene (no black background).
- The C-arm screen is in a comfortable place, and the MR panel is readable.
- The tip marker sits on the real rod tip after importing from the knee app and after own calibration.
- Rod length past the controller (about 120 mm expected).
