# Spine simulator — notes for Claude Code

- When building any needle (injections or blocks), follow `docs/needle-rules.md`.
- Mixed reality (MR) mode for TFESI (Quest 3 passthrough): plan in `SPEC.md`, status in `PROGRESS.md`.
  - `src/mr/` holds all MR code. `config.js` = every MR constant. `settings.js` = localStorage `spine-mr-settings-v1`.
    `mr.js` = the MR mode (session, panel, page tab, calibration). `rodmath.js` (and `blockmath.js` from session 2) =
    pure maths, no three.js, with Node tests.
  - Copied from hakak01/Kn33-arthos, logic unchanged (only imports): `calibmath.js`, `regmath.js`, `oneeuro.js`,
    `calibration.js`. Do not rewrite them.
  - Never write localStorage `knee-mr-settings-v1` (the knee app's key): read only.
  - Keep edits to `src/xr.js` and `src/main.js` small (hooks only). Phone and VR must behave as before.
  - Tests: `node tests/mr/run.mjs`; browser checks in `tests/browser/` (see SPEC.md section 10).
