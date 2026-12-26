# Spine simulator — notes for Claude Code

Owner: orthopaedic surgeon, no programming background. Simple English, replies under 6 lines. Tell him exactly what to tap.
Status is in `PROGRESS.md`. The MR plan is in `SPEC.md` (find sections with `grep -n "^## " SPEC.md`, then read that line range).

## Start and end of every session

- Start: read `PROGRESS.md` in full, then only the `SPEC.md` section for the step (this file loads by itself). Say in 1-2 lines where we stopped and what is next.
- End: update `PROGRESS.md` (done, decisions with numbers, open problems, next step; max 30 lines), and `SPEC.md` if the plan changed. Commit, push, tell him what to test, then say "Pushed. Safe to /clear."

## Token rules

- Do one step per session, then stop so he can test. No extra features, no refactoring.
- Read only the files the step needs. Use grep and line ranges. Never print whole files.
- Never read `vendor/`, `data/` or any .gz. Inspect data only with scripts that print 20 lines or fewer.
- Do not read `README.md` or `docs/progress-archive.md` in full: grep them.
- Pipe long output through `tail -20`; use -q for pip, npm and git.
- Small edits only; never rewrite a whole file. For more than about 60 changed lines, give a 3-line plan and wait for OK.
- Do not start sub-agents. No web search unless blocked.
- Check with `node --check` and `node tests/mr/run.mjs | tail -20`. Run `tests/browser/` only if the step changes `src/xr.js` or `src/mr/`. He tests on the phone or Quest.
- When compacting, keep file names, measurements, decisions and open problems.

## File map

- `index.html`, `src/style.css`: the page. `src/main.js`: starts the app and joins the parts.
- `src/drr.js`: X-ray image from the CT. `src/carm.js`: C-arm geometry and model (world frame is at the top).
- `src/needle.js`: tissue lookup, needle mechanics, 3D model (world metres; depth and length in mm).
- `src/contrast.js`: contrast patterns. `src/setup.js`: C-arm setup coach. `src/softtissue.js`: see-through anatomy.
- `src/pen.js`: skin marker. `src/xr.js`: Quest VR. `src/vrpanel.js`: in-VR buttons and sliders. `src/mr/`: MR mode (below).
- `tools/*.py`: build `data/` from the CT (already done).
- `new-ct/`: test copy with a new CT (own `index.html`, `src/`, `data/`, `tools/`; shares `vendor/`). Plan: `docs/NEW-CT-PLAN.md`.
  The live simulator (root) stays unchanged until he writes "replace the live one". Never read `new-ct/data/`.
  Online at `https://hakak01.github.io/spine-simulator/new-ct/`. Sources and licences: `new-ct/ATTRIBUTION.md`.

## Rules for the work

- After any visual change, run tests/look, open the pictures, compare them with the old ones and my reference picture, list the faults, fix them, then show me the final pictures.
  (`tests/look` = test page, `tests/look live` = live simulator. New pictures: `tests/look-pictures/<page>/`, commit them with the change; `old/` in there = last commit.
  His reference pictures go in `tests/look-pictures/reference/`; none yet: ask him.)
- When building any needle (injections or blocks), follow `docs/needle-rules.md`.
- Mixed reality (MR) mode for TFESI (Quest 3 passthrough): plan in `SPEC.md`, status in `PROGRESS.md`.
  - `src/mr/` holds all MR code. `config.js` = every MR constant. `settings.js` = localStorage `spine-mr-settings-v1`.
    `mr.js` = the MR mode (session, panel with RODS / BLOCK + PATIENT / NEEDLE pages, page tab, rod calibration).
    In `new-ct/`: one panel (INJECT, C-ARM, LAYERS, SET-UP, HELP) and 2 VIEWS (`layout`, `buildPanel`; pictures drawn in `main.js` `drawView`).
    `block.js` = the block (sticker touches, stand side, shift, skin match, Quest anchor, outline; moves `simRoot`).
    `carmgrab.js` (`new-ct/` only) = hold the C-arm model with the grip, see-through when in the way; LAYERS page and table are also `new-ct/` only so far.
    `rodneedle.js` = the real rod drives the needle (smoothed pose, skin entry, depth, bone stop, leave skin, skin marker; in `new-ct/` the tip sticks to the skin: trigger = in by itself, grip = slide / out, SPEC.md section 11 item 9; needle on the X-ray out of the skin too).
    `rodmath.js`, `blockmath.js` = pure maths, no three.js, with Node tests (`blockmath.js` also has the needle step rules).
  - `simRoot` (made in `src/main.js`) holds the patient, needle, pen and C-arm model: sim world -> room. Identity
    except in MR with a placed block. Sim code (needle, tissue, C-arm, DRR) stays in sim world.
  - Copied from hakak01/Kn33-arthos, logic unchanged (only imports): `calibmath.js`, `regmath.js`, `oneeuro.js`,
    `calibration.js`, and the marked top part of `blockmath.js` (`Sampler`, anchor helpers). Do not rewrite them.
  - Never write localStorage `knee-mr-settings-v1` (the knee app's key): read only.
  - Keep edits to `src/xr.js` and `src/main.js` small (hooks only). Phone and VR must behave as before.
  - Tests: `node tests/mr/run.mjs`; browser checks in `tests/browser/` (see SPEC.md section 10).
  - `docs/mr-headset-test.md` = the step list for the user's Quest 3 test; session 4 fixes come from its notes.
