# Mixed reality (MR) mode for TFESI — specification

Plan for adding a mixed reality mode to the spine simulator, for the
transforaminal (TFESI) block only, on a Meta Quest 3 (Quest Browser, WebXR
`immersive-ar` with passthrough). Phone mode and VR mode must keep working
exactly as before.

Status of each part: see `PROGRESS.md`.

## 1. Physical setup (made by the user)

- Thermocol block, about 40 x 30 x 12 cm, with 1-2 cm of soft foam on top, a
  board under it, taped to a table.
- Three round stickers on the top:
  - 1 = head end, near corner (the user's side)
  - 2 = head end, far corner
  - 3 = foot end, near corner
  So 1→3 runs along the long side (head → foot, about 40 cm) and 1→2 runs
  across the block (near → far, about 30 cm).
- The "needle" is a knee arthroscopy rod clamped (obliquely) to a Quest
  controller: the scope rod on the RIGHT controller or the probe rod on the
  LEFT controller, about 120 mm past the controller. The rod goes through the
  foam for passive haptics (hand rest, skin entry, tissue resistance).
- A small dent for pivot calibration.

## 2. Reuse from Kn33-arthos (do not rewrite)

The user's public repo `hakak01/Kn33-arthos` has tested MR code for these same
rods on the same Quest. Copied files keep their logic; only imports change.

| Kn33-arthos | Here | Notes |
|---|---|---|
| `js/calibmath.js` (solvePivot, solveAxis, PIVOT_LIMITS, AXIS_LIMITS) | `src/mr/calibmath.js` | unchanged |
| `tests/calibmath.test.mjs` | `tests/mr/calibmath.test.mjs` | only the import path default |
| `js/regmath.js` (fitRigid, errors) | `src/mr/regmath.js` | unchanged |
| `tests/regmath.test.mjs` | `tests/mr/regmath.test.mjs` | only the import path default |
| `js/oneeuro.js` (PoseFilter) | `src/mr/oneeuro.js` | unchanged |
| `js/calibration.js` (Calibrator: tip pivot + rod-spin axis, trigger + A) | `src/mr/calibration.js` | unchanged; it imports `./settings.js`, which is now `src/mr/settings.js` |
| `js/xr.js` (immersive-ar start: `local-floor`, `anchors`, transparent background) | `src/mr/mr.js` (`enter()`) | same session options |
| `js/boxmath.js` `Sampler`, `toAnchor`, `fromAnchor`, `dirToAnchor`, `dirFromAnchor` | `src/mr/blockmath.js` (top part, marked) | copied unchanged; their tests copied into `tests/mr/blockmath.test.mjs` |
| `js/boxmode.js` (Quest persistent anchor: create at a point, `requestPersistentHandle`, `restorePersistentAnchor`, `deletePersistentAnchor`, points stored in the anchor frame, follow when moved > 0.2 mm) | `src/mr/block.js` | same API calls and flow |
| `js/probemath.js` `effective()`, `tiltTurn()` | `src/mr/rodmath.js` | needed to read the knee app's probe rod (fine-adjust included) |

## 3. Files

- `src/mr/config.js` — every MR constant, named (lengths in metres unless the
  name says MM).
- `src/mr/settings.js` — MR settings in localStorage `spine-mr-settings-v1`,
  Export / Import JSON. Exports `settings` and `changed()` (the names
  `calibration.js` expects).
- `src/mr/rodmath.js` — pure maths (no three.js): read the knee app's rods,
  tip check, rod length past the controller.
- `src/mr/blockmath.js` — pure maths (no three.js): block frame from 3
  stickers, patient placement and shift, skin match, sticker check (session 2);
  entry point, real depth, the needle's step (dead band, bone stop, overshoot, leaves the skin, fully in), rod tip
  resting on the foam (session 3); the entry gate, a needle enters only through the skin (session 4).
- `src/mr/block.js` — the block in the headset (session 2): sticker touches,
  stand side, shift, skin match, sticker 1 check, Quest anchor, block outline,
  moves `simRoot`. Used by `mr.js` (BLOCK + PATIENT page of the MR panel).
- `src/mr/rodneedle.js` — the rod drives the needle (session 3): filtered pose, skin entry, depth, bone stop, leaves the
  skin, skin marker, lost controller, text of the NEEDLE page.
- `src/mr/mr.js` — the MR mode: enter / exit, room objects hidden, patient
  view, screen placement, controller roles, help card, MR panel in the
  headset, the MR tab on the page, rod calibration and tip check.
- `tests/mr/*.test.mjs` — Node tests. Run all: `node tests/mr/run.mjs`.
- `tests/browser/*.cjs` — Playwright checks (the repo files are served by Playwright, no web server):
  `pagecheck.cjs` (phone / VR / MR pages), `vrsession.cjs` and `mrsession.cjs` (emulated Quest 3 with Meta's
  IWER: `npm install --no-save iwer@2.9.2` once).
- Small edits only in `src/xr.js` and `src/main.js` (hooks for MR).

## 4. Frames (coordinates)

- **Room** = WebXR `local-floor` space = three.js scene root. Controllers,
  the C-arm screen and the panels live here.
- **Sim world** = the old world of the simulator (patient prone on the virtual
  table, head toward −X, patient's left toward +Z, metres). The needle, the
  tissue lookup, the C-arm and the DRR all work in this frame, unchanged.
- **simRoot** (a three.js group, made in `src/main.js`) maps sim world → room.
  It holds the patient, the needle, the pen and the C-arm model. Identity in
  phone and VR mode (and in MR before the block is placed). In MR, once the
  block is known, `block.js` sets it so the patient lies on the real block.
  Rod tip and direction are turned from room into sim world before they drive
  the needle (session 3).
- **Block frame** (`blockFrame`): from the 3 stickers. n = top normal (up),
  foot = 1 → 3 in the top plane, far = across, near → far (toward sticker 2),
  centre = middle of the diagonal 2–3.
- **Grip frame** = the controller's WebXR `gripSpace` (three.js
  `getControllerGrip`). Rod calibration (`tipM`, `axis`) is stored in this
  frame, in metres, as in the knee app.

## 5. Feature 1: MR session

- "Enter MR" button next to "Enter VR" (top left of the page). Shown only when
  the browser supports `immersive-ar` and it is the Quest Browser (or the page
  has `?mr=1`, for testing). Phones see no change.
- Session: `immersive-ar`, optional features `local-floor` and `anchors`
  (as Kn33-arthos). Scene background is cleared (transparent), so the real room
  shows. The virtual floor, table and C-arm model are hidden in MR.
  `new-ct/`: the table shows with the patient (TABLE button, `settings.showTable`), is moved into `simRoot`,
  and its leg is stretched to the real floor (`fitLeg`).
- "EXIT MR" in the headset: the EXIT button under the screen and on the wrist
  (press twice, as in VR) and on the MR panel.
- **Patient view**: HIDDEN (default) / GHOST (skin 25% + bones) / SOLID.
  Reason: virtual pixels cover the passthrough, so a solid back would hide the
  hand and the rod. GHOST keeps the anatomy view's inner parts but limits the
  skin to 25%. SOLID = as in VR (the anatomy views work as usual).
  `new-ct/`: the LAYERS page has a button for each anatomy view (`showLayer`). Choosing a layer (also with the
  grip) while HIDDEN sets SOLID; Skin always sets SOLID.
- **C-arm screen**: starts just beyond the far side of the block, in the line
  of sight, facing the user (before block calibration: beyond the target on
  the virtual patient). Still movable: point at it and hold grip.
- **Needle controller: Right / Left** (setting). The needle controller is the
  one with the rod. The other one is the C-arm controller.
  - C-arm controller: stick = rotate / tilt the C-arm; hold trigger + stick =
    move the C-arm; A or X = SHOT; B or Y = AP / LAT; stick click = LIVE on/off;
    grip (not pointing at the screen) = next anatomy VIEW.
  - Needle controller: stick left/right = turn the hub; trigger = inject
    contrast; stick click = hide / show contrast. Stick up/down does nothing in
    MR (the rod advances the needle). A/X = "next" during calibration only.
  - Either controller: point at a button + trigger = press it; point at the
    screen + hold grip = move the screen.
  - A help card under the screen shows this for the chosen hands.
- The C-arm setup panel (left of the screen) works as in VR. The MR panel is on
  the right of the screen.
- No needle tray, no marker pen tray in MR.

## 6. Feature 2: Rod calibration (per controller, saved)

- **Import from knee app**: read localStorage `knee-mr-settings-v1` (same
  origin, hakak01.github.io). READ ONLY: this app never writes that key.
  - `settings.calib` = the rod on the RIGHT controller, `settings.probe` = the
    rod on the LEFT controller. If `settings.hands.swap` is true, they are
    swapped (calib on the LEFT, probe on the RIGHT; see Kn33-arthos
    `js/hands.js`).
  - The probe's fine adjust (`adjMM`, `adjDeg`) is applied, as the knee app
    does (`effective()` in its `js/probemath.js`).
  - Only rods with a calibrated tip are imported. A rod with no calibrated axis
    is imported with a warning ("run the rod spin step").
- **Own calibration** (as in Kn33-arthos `js/calibration.js`, same code):
  1. Rod tip: tip in the dent, press trigger, swing the controller in a wide
     cone for about 10 s, trigger again.
  2. Rod direction: rod through a short tube held still, trigger, twist the rod
     like a key both ways for about 10 s, trigger.
  - Trigger = start / stop, A (X on the left controller) = accept / next.
  - Shows RMS in mm (tip) or degrees (direction) and PASS / FAIL:
    tip PASS if solvePivot is ok and RMS < `PIVOT_LIMITS.okRmsMM` (3 mm);
    direction PASS if solveAxis is ok and error < `AXIS_LIMITS.okDeg` (2°).
  - Only a PASS is saved (a FAIL keeps the old calibration).
  - While a controller is calibrating, its trigger and A/X go only to the
    calibration (its laser does not press buttons). Use the other controller
    for the panel (CANCEL).
  - Without a PASS, A/X still moves on if a saved calibration exists (it is
    kept): e.g. keep an imported tip and only redo the rod direction.
- **Tip check**: tip in the dent, press trigger, rock the controller for 3 s.
  The tip is solved again from these 3 s (pivot) and compared with the saved
  tip: "Tip moved N mm from the saved one". Over 3 mm: "Recalibrate".
  Also shows how far the saved tip wandered while rocking.
- **Rod length past the controller**: the rod part from the front of the
  controller to the tip, along the rod, from the calibration
  (`GRIP_TO_FRONT_M` = 45 mm from the grip centre to the controller front,
  measured in the knee app on this Quest 3). Warning if it is shorter than the
  chosen needle (89 mm or 127 mm).
- A small sphere shows the calibrated tip (and a thin line the rod) on the
  needle controller, so the user can see that it sits on the real tip.

## 7. Feature 3: Block calibration (saved) — session 2 (done)

All on the MR panel's BLOCK + PATIENT page (the RODS page has the rod
calibration). Touches use the NEEDLE controller's calibrated rod tip: rest it,
hold still, press that controller's trigger; 0.5 s of frames are averaged and
the tip must stay within 3 mm (`Sampler`, as Kn33-arthos), else "touch again".
While a touch runs, that controller's trigger and A/X go only to it (A/X or
CANCEL on the other controller stops it), like the rod calibration.

- **CALIBRATE BLOCK**: touch stickers 1, 2, 3. Block frame as in section 4.
  Warnings (orange, the block is still saved): stickers 1-2 or 1-3 under 25 cm
  apart; the corner at sticker 1 not 90° within 10°; the top tilted more than
  15° (a wrong touch); the headset at the far side. Stickers on one line: not
  saved, start again at sticker 1. A new calibration is saved at once
  (`spine-mr-settings-v1`) and gets a new Quest anchor; the last sticker check
  is cleared; shift and skin match are kept (same foam).
- **Stand side**: "I STAND ON PATIENT'S LEFT / RIGHT". The stickers fix the
  head end (1-2) and the user's side (near: 1 and 3), so they already say on
  which side of the patient the user stands (`naturalSide`); a calibration sets
  the setting to it. If the user picks the other side, the patient is turned
  round (head at the sticker 3 end), so both sides can be practised without
  moving the block. The panel says which end the head is at.
- **Patient placement** (`placement`): prone, true 1:1 size (rigid, no
  mirror), spine along the long side, back up = top normal, patient's left =
  foot × up. The foramen of the root and side chosen in the C-arm setup is
  under the block centre (+ shift). Height: the skin straight over the
  foramen sits on the block top (found by stepping down through the CT tissue,
  1 mm then 0.1 mm), plus the skin match lift. Changing the root or side in
  the setup moves the patient so the new foramen is under the centre.
- **Shift**: HEAD / FEET / PT LEFT / PT RIGHT 2 cm, NO SHIFT. Stored as
  `shiftMM = [toward the head, toward the patient's left]`; the foramen stays
  at least 4 cm inside the block edges ("Edge of the block" message).
- **MATCH SKIN HERE**: touch the foam at the planned entry (tip resting, not
  pushed in). The skin top of the patient straight under / over that point is
  found; the patient moves along the top normal so that skin point is exactly
  at the touched point. Stored as `skin.liftMM` (+ = up) relative to the
  default height, limit ±60 mm (clamped, orange message). The lift is kept for
  shifts and root changes (the panel says where it was matched). RESET SKIN.
- **Quest anchor** (as Kn33-arthos `boxmode.js`): after a calibration an
  anchor is made at sticker 1 (`frame.createAnchor`, identity orientation),
  saved with `requestPersistentHandle` (id in `block.anchorId`), and on its
  first pose the 3 stickers are stored in its frame (`block.rel`). Next MR
  session: `restorePersistentAnchor(id)`; when found, the block is rebuilt from
  the anchor and followed when it moves more than 0.2 mm. Room positions from
  an earlier session are not trusted: until the anchor is found there is no
  block (the patient waits in the virtual room). USE SAVED loads the saved
  room positions anyway (then CHECK STICKER 1). A new calibration deletes the
  old anchor.
- **Cardboard box** (`new-ct/`, 26 Dec 2026): the same 3 stickers and buttons work for a cardboard box in place of the foam
  block. After CALIBRATE BLOCK a HIDDEN patient is shown with full skin, lying on the box top; while a sticker is touched
  the patient and table are cleared away (`mr.stickerTouch`) so that the stickers can be seen.
- **CHECK STICKER 1**: touch sticker 1; distance to the saved one in mm, PASS
  at ≤ 3 mm, else "calibrate again". Saved (`block.check`).
- **Outline** (OUTLINE toggles it): the block top as a thin line, a coloured
  ball and number at each sticker, HEAD at the head end, a magenta cross over
  the foramen. During the calibration only the touched stickers show.
- **C-arm screen**: once the block is known, it is placed beyond the far side
  (block half width + 20 cm), 45 cm above the top, facing the user.
- **Page (MR tab)**: stand side, shift buttons, Reset skin match, Forget block
  (also deletes the anchor), and the block lines under the rod lines.
- All MR settings in localStorage `spine-mr-settings-v1`, Export / Import JSON
  (done in session 1).

## 8. Feature 4: The rod drives the needle (MR only) — session 3 (done)

Code: `src/mr/rodneedle.js` (every frame, from `mr.update`); the decisions are plain numbers in `blockmath.js`
(`entryPoint`, `entryGate`, `realDepthMM`, `rodStep`, `restOnFoam`; Node tests). Constants in `config.js`.

- No tray and no grip: the needle is always on the rod. Tip = calibrated rod tip, direction = calibrated axis, both from
  the One Euro filtered grip pose (`settings.filter`; SMOOTHING on the NEEDLE page). Calibration and touches always use
  the raw pose. Needs a calibrated tip AND direction, a placed block, and no calibration or touch running; else the
  NEEDLE page says what is missing and no needle is made.
- Right-stick advance is off in MR (the hub still turns with stick left/right, also before the needle enters).
- **Entry**: the needle enters when the real tip is at least 1 mm (`ENTRY_MIN_MM`) inside the virtual skin. The entry
  point is where the rod line crosses the skin (searched back along the rod from the tip). Out of the skin there is no
  needle (state `none`), nothing on the C-arm image, and nothing drawn.
- **Only through the skin** (session 4): a needle enters only when the rod tip has been seen outside the virtual skin,
  or on it (under 1 mm in), since the last removal (`entryGate` in `blockmath.js`, state `RodNeedle.armed`). So after
  the patient moves on the block, REMOVE NEEDLE, a calibration, a hand change or the MR start, a rod that is still in
  the foam gives no needle (no puncture the user did not make);
  the NEEDLE page says "Pull the rod back out of the foam, then push in again". A placement change (shift, stand side,
  skin match, root, side) also needs the tip to be seen outside the new skin first. Leaving the skin (5 mm out) needs
  nothing more.
- **Hand logic of `src/xr.js` `holdNeedle`, reused**: the virtual hub is one needle length behind the real tip on the rod;
  `needle.aim(entry - hub)` is called when that direction changed by more than 0.05°. Under 15 mm it re-aims the whole
  needle; deeper, the needle rules of `docs/needle-rules.md` hold the shaft (lean limit, bend, bevel drift, Needle bend
  slider, "Deep tissue is holding the needle" message and buzz). The real rod is straight; drift and bend live only in the
  virtual needle and show on fluoro. No spring-back in MR (`needle.relax` is not called: the rod holds the hub).
- **Depth**: real depth = how far the real tip is past the entry point along the track (`needle.inDir`). The needle follows
  it with `needle.advance()` when the two differ by more than 0.5 mm (hand tremor dead band; half a step at the skin and
  at "fully in"). `needle.js` is not changed.
- **Bone**: `needle.advance` stops at bone (one buzz + tick). While stopped, overshoot = real depth − needle depth. Over 3 mm:
  red message "Pushing through bone - pull back" on the C-arm screen strip and on the NEEDLE page, buzz at most every
  0.5 s. When the real depth comes back under the needle depth, the needle follows the rod again.
- Real depth more than the needle length: "Needle fully in", the needle holds at its length.
- **Leaves the skin** when the real tip is more than 5 mm (`LEAVE_SKIN_MM`) back out of the skin, measured along the track
  from the virtual skin entry point (after MATCH SKIN that is the foam top). Up to 5 mm out the needle stays placed at
  depth 0. A new entry is a new skin puncture.
- The needle is removed (and said so) when the patient moves on the block (shift, stand side, skin match, other root or
  side), when a calibration or touch starts, when the needle hand changes, and at the start and end of an MR session.
- **Skin marker**: when the rod tip rests on the foam (within 3 mm of the block top, over the block + 2 cm, no needle in the
  skin), the pen's metal tip is put there (`pen.setPose(..., 'rest')`), so the next SHOT (or live fluoro) shows it. The pen
  model itself is never drawn in MR.
- The virtual needle is drawn only in GHOST and SOLID view (in HIDDEN view the real rod is the only thing you see).
  `new-ct/`: it always lies on the real rod, in every view, also in the air and before a box is placed (`RodNeedle.drawOnRod`,
  `needle.setPoseOnly`: a drawing only, the state stays `none`, so nothing on the X-ray). The green ball and line then show
  only on the RODS page and during a calibration.
- Controller not tracked (no pose, or `emulatedPosition`) for 0.2 s: the needle freezes and the red message "Controller not
  seen - look at your hands" shows (repeated every 1.5 s). The filter restarts when the controller is seen again.
- **NEEDLE page** of the MR panel (third page button): live needle state, depth, notch, lean, bone warning, skin marker
  state. Buttons: DEBUG (real depth, needle depth, overshoot, tracking, rod tip to foam top; `settings.showDebug`),
  SMOOTHING on / off, REMOVE NEEDLE.

## 9. Settings (`spine-mr-settings-v1`)

```
{ version: 1,
  needleHand: 'right' | 'left',
  patientView: 'hidden' | 'ghost' | 'solid',
  filter: { on, minCutoffHz, beta },          // PoseFilter for the needle controller
  rods: { right: ROD, left: ROD },             // grip frame, metres
  standSide: 'left' | 'right',                 // I stand on the patient's left / right side
  showOutline: true,                           // block outline in the room
  block: { has, p1[3], p2[3], p3[3], date,      // stickers, room (local-floor) at calibration, metres
           anchorId, relHas, rel: { p1, p2, p3 },   // Quest anchor at sticker 1; stickers in its frame
           check: { has, mm, pass, date } },    // last "Check: touch sticker 1"
  shiftMM: [towardHead, towardPatientLeft],
  skin: { has, liftMM, root, side, date },     // Match skin here: patient up (+) / down (-) from the default
  showDebug: false,                            // NEEDLE page: real depth, needle depth, overshoot, tracking
}
ROD = { hasTip, tipM[3], hasAxis, axis[3], tipRmsMM, swingDeg, tipSamples,
        axisErrDeg, twistDeg, offAxisMM, date, source: 'own' | 'knee app' }
```

## 10. Tests

- Node: `node tests/mr/run.mjs` runs every `tests/mr/*.test.mjs`:
  copied calibmath and regmath tests, `rodmath` (knee import, tip check, rod
  length), `blockmath` (copied anchor + Sampler checks, block frame from 3
  points and its warnings, stand side, patient placement (rigid, true size,
  foramen under the centre, skin on the top), shift and its limit, skin match
  and its limit, sticker check; session 3 adds the entry point, real depth, the needle step rules and the foam rest
  check; session 4 adds `entryGate`, the "only through the skin" rule).
- `APP=new-ct/ node tests/browser/mrsession.cjs` tests the copy with the new CT (also its LAYERS page, table and C-arm).
- Browser: the page still loads in phone mode and VR mode with no console
  errors (`tests/browser/pagecheck.cjs`), VR still works in an emulated Quest 3
  (`vrsession.cjs`), and the MR flow works in an emulated Quest 3
  (`mrsession.cjs`: session, roles, rod calibration, tip check, block
  calibration, placement, shift, stand side, skin match, sticker check,
  screenshot looking down at the block, the rod-driven needle (session 3), and since session 4: the needle removed
  when the patient is shifted with no new needle until the rod comes out, the same after REMOVE NEEDLE, "Needle
  fully in" at 89 mm, the 5-inch (127 mm) needle, exit, anchor restore in the next session). Two test-only patches: the emulator marks all controller poses as
  `emulatedPosition`, so the test clears that flag (the app refuses guessed
  poses, as the knee app does); and the plain-http test page has no
  `crypto.randomUUID`, which the emulator's persistent anchors need, so the
  test adds one. `tipWorld()` needs the XR frame: a test computes the tip from
  the three.js grip object instead.

## 11. Sessions

1. SPEC.md, PROGRESS.md, copy the files, Features 1 and 2.
2. Feature 3 (done).
3. Feature 4 (done).
4. Fixes after the user's headset test (LAYERS page and table done in `new-ct/`, 26 Dec 2026). Part 1 (done, before the headset notes): the missing tests, the "only
   through the skin" entry rule, the headset checklist `docs/mr-headset-test.md`. Part 2: the fixes from the notes.
5. C-arm in MR (done in `new-ct/` only, 26 Dec 2026; `carmgrab.js`): C-ARM on/off button on the LAYERS page (`settings.showCarm`, on at
   first). C-arm controller: point at the model or touch it (the laser turns yellow) and hold grip. Detector or tube = swing (`beamAngles`,
   then `moveCArm`, so the same limits: oblique 95, tilt 45; within about 20 degrees of a lateral only the oblique changes). The C = slide
   (`panCArm`). A grip that misses it = next layer. The C is on the side away from the user (`fitCarm`). Screen behind the C (`monitorGap`).
6. His notes, part A (done in `new-ct/` only, 26 Dec 2026): MR starts live (`isLive`, put back at exit) with a LIVE X-RAY button in the place
   of the BLOCK button; `CarmGrab.fade()` = see-through C-arm while it is between the eyes and the needle or the picture; hollow hub in `drr.js`: faint, as in real
   pictures (plastic hub = thin ring about 10 % darker, looking down the needle: Fig. 1B of doi 10.2147/JPR.S270450; BD 22 G hub = polypropylene);
   `VRPanel.box()` and `buttonBar` = the button under the laser grows. Test: `node tests/browser/mrscreen.cjs`.
7. His notes, part B (done in `new-ct/` only, 26 Dec 2026). The picture was lost because the screen was 80 cm behind the block.
   a. `layout()` in `mr.js`: picture 42 cm, 35 cm from the block centre, its centre 33 cm above the block top: 20-47 degrees above the line of
      sight when he looks at the needle (the Quest 3 shows about 48 up). VR keeps its own screen, set-up panel, help card and buttons.
   b. 2 VIEWS: `setTwo`, `drawView` in `main.js`: saved C-arm position and its lateral (oblique -90, same centre and tilt), drawn in turn, so one
      picture per frame. The C-arm does not move; when it is moved, one view comes back. Nothing saved yet: it saves the position of now.
   c. One panel on the C-arm hand's side, pages INJECT (main), C-ARM, LAYERS, SET-UP (1 RODS, 2 BLOCK + PATIENT, 3 NEEDLE), HELP. It opens on
      INJECT when rod and block are calibrated. No wrist buttons, no separate set-up panel, no help card in MR.
8. Needle lost on the X-ray (done in `new-ct/` only, 26 Dec 2026). `rodneedle.js`: after "leave" (5 mm back out) the gate is armed at once; under
   15 mm deep, a rod line more than `SLIDE_MM` (2 mm) from the entry makes a new entry there (`rodOffMM`, no extra puncture counted); out of the
   skin, within 30 cm of the target, `needle.held` puts the needle on the X-ray (`Needle.xray()`; live picture made again after 1 mm or 0.5 degrees).
   This replaces the pen's metal tip as skin marker in `new-ct/`. Checks: "laid flat on the skin" part of `mrsession.cjs`.
9. Sticky needle tip, his notes (done in `new-ct/` only, 26 Dec 2026). Replaces the rod = depth rule of section 8 and `rodOffMM` of item 8 there.
   a. Touch the skin: the tip sticks (`stick`, depth 0, no puncture counted). No button: only the angle follows the rod (`aim`: the rod's direction).
      Trigger = in by itself, the hand need not move (`drive`, `pushSpeed`: `PUSH_MM_PER_S` 3 mm/s light .. 15 mm/s full), never back; at bone it stops,
      a new press tries again. Grip = only back, with the hand; on the skin it slides with the rod (`slide`), off it 2 mm above.
      Relative to the hand at the press (`handDepthMM` in `blockmath.js`). Trigger already held at the touch: straight in. Contrast = A / X.
   b. Rod tip over 8 cm from the needle (tip to hub) = let go: the angle stays, a green dot shows the rod tip (also through the skin). Trigger (held 0.3 s)
      and grip still work from there; grip with the needle on the skin brings it back to the rod. Laser on the panel = its button, on the screen + grip = the
      screen. Nearer than 8 cm: that hand's laser presses no button (`needleBusy`).
   c. Tremor: One Euro `STEADY` (0.5 Hz, beta 4) with the tip stuck, `MOVING` (1 Hz, beta 10) else; the saved `settings.filter` numbers are not
      used here (only SMOOTHING on / off). Emulator: 1 mm + 0.5 degrees at 8 Hz gives 0 mm and 0.07 degrees.
   d. Controller not seen (`emulatedPosition`): the angle goes on from the guessed pose, the trigger still pushes; message only after 1 s and only with grip.
   e. No C-arm model while the needle is at the patient, and 1 s after (`CarmGrab.show`); seen while he holds it. Test: `node tests/browser/mrstick.cjs` (`PART=a`, `b`, `c` side by side).
   `mrsession.cjs` can run in parts side by side: `PART=a`, `b`, `c` (needle), `none` (the rest).

End of every session: update PROGRESS.md, SPEC.md, CLAUDE.md (short notes on
new files), the "Mixed reality (MR)" section of README.md, run the tests,
commit, push, update the PR.
