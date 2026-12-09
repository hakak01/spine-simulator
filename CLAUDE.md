# Spine simulator — notes for Claude Code

- When building any needle (injections or blocks), follow `docs/needle-rules.md`.
- Mixed reality (MR) mode for TFESI (Quest 3 passthrough): plan in `SPEC.md`, status in `PROGRESS.md`.
  - `src/mr/` holds all MR code. `config.js` = every MR constant. `settings.js` = localStorage `spine-mr-settings-v1`.
    `mr.js` = the MR mode (session, panel with RODS / BLOCK + PATIENT / NEEDLE pages, page tab, rod calibration).
    `block.js` = the block (sticker touches, stand side, shift, skin match, Quest anchor, outline; moves `simRoot`).
    `rodneedle.js` = the real rod drives the needle (smoothed pose, skin entry, depth, bone stop, leave skin, skin marker).
    `rodmath.js`, `blockmath.js` = pure maths, no three.js, with Node tests (`blockmath.js` also has the needle step rules).
  - `simRoot` (made in `src/main.js`) holds the patient, needle, pen and C-arm model: sim world -> room. Identity
    except in MR with a placed block. Sim code (needle, tissue, C-arm, DRR) stays in sim world.
  - Copied from hakak01/Kn33-arthos, logic unchanged (only imports): `calibmath.js`, `regmath.js`, `oneeuro.js`,
    `calibration.js`, and the marked top part of `blockmath.js` (`Sampler`, anchor helpers). Do not rewrite them.
  - Never write localStorage `knee-mr-settings-v1` (the knee app's key): read only.
  - Keep edits to `src/xr.js` and `src/main.js` small (hooks only). Phone and VR must behave as before.
  - Tests: `node tests/mr/run.mjs`; browser checks in `tests/browser/` (see SPEC.md section 10).
  - `docs/mr-headset-test.md` = the step list for the user's Quest 3 test; session 4 fixes come from its notes.
