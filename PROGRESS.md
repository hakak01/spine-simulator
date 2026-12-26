# Progress (max 30 lines; older detail in `docs/progress-archive.md`, grep it)

## Done
- Phone and Quest 3 VR: CT-based C-arm, needle, contrast, setup coach, curved tip, marker pen, soft-tissue views. Caudal epidural and ganglion impar blocks. MR mode for TFESI (`SPEC.md`): sessions 1-3 and session 4 part 1 (9 Dec 2026). Merged into main 25 Dec 2026; not yet tested on the headset.
- New CT Steps 2-4 (26 Dec 2026, details in the archive): real nerves L3-S1 (approved by him), ligaments, foraminal fat and veins, X-ray from a 1.0 mm CT. Not yet tested by the user.
- MR on the test page (26 Dec 2026, `new-ct/` only, online on main): LAYERS page, a button per layer, table under the patient, C-arm that he can hold and move (`new-ct/src/mr/carmgrab.js`). C-ARM and TABLE on/off buttons. 90 emulated Quest checks pass. Not yet tested by the user.
- MR cardboard box (26 Dec 2026, `new-ct/` only): the 3-sticker block calibration is used for the box; the skin shows on the box top by itself after it, and clears away while stickers are touched. The virtual needle always lies on the real rod (emulator: 0.09 mm, 0.02 degrees off). Not yet tested by the user.
- MR parts A and B of his notes (`new-ct/`, online): live X-ray from the start, faint hub, 2 VIEWS, one panel. He uses it (26 Dec). MR sticky needle (26 Dec 2026, `new-ct/` only, online on main; SPEC.md section 11 item 9): the tip sticks where it touches the skin, no button = only the angle, GRIP = slide / pull back / lift off, contrast on A. He used it: the needle got stuck, he could not find it again. Stronger tremor smoothing. C-arm model gone while the needle is at the patient. "Controller not seen" only after 1 s and only when the tip must move. Emulator checks pass.
- MR needle never stuck (26 Dec 2026, his notes, `new-ct/` only, on the branch, not yet online): TRIGGER = in by itself, hand still. TRIGGER and GRIP work from anywhere, GRIP brings a needle left on the skin back to the rod, green dot = rod tip, a new press after bone tries again. Not yet tested by the user.
- `tests/look` (26 Dec 2026): 5 fixed pictures (front, side, close-up, X-ray AP and lateral), compared with the last commit. Fixed in `new-ct/` the same day (online on main): white chips and blue crumbs on the sacrum, white border and steps of the needle on the X-ray. Checked from 8 sides, AP / lateral / LIVE.

## Decisions
- MR: a needle touches down only when the rod tip was first seen outside the skin, or under 1 mm in (`entryGate`). NEW NEEDLE or a patient shift needs the rod out first.
- MR sticky needle: trigger 3 mm/s (light press) to 15 mm/s (full press), `PUSH_MM_PER_S` in `config.js`; only grip follows the hand (relative). Rod over 8 cm from the needle (tip to hub) = only the angle is let go; there the trigger must be held 0.3 s (a click that missed a button pushes nothing). Smoothing: 0.5 Hz tip stuck, 1 Hz moving.
- MR layers: choosing a layer shows a HIDDEN patient (sets SOLID); before, layers changed but nothing was seen. The table hides with the
  patient, moves with the block, its leg reaches the real floor. MR fixes go in `new-ct/` first (the live version is not changed).
- MR C-arm: C-arm controller grip. Detector / tube = swing, the C = slide in the picture plane. Screen 35 cm from the block centre (before: 80 cm, out of sight when he looked at the needle).
- New CT: CTSpinoPelvic1K case 0104, male, 50 y, prone. All work stays in `new-ct/`; the live version is not changed.
  Sacrococcygeal ligament is no longer drawn (came out broken; the needle still feels it); modelled canal veins are drawn only above the hiatus apex (contrast still knows them all).
  X-ray needle shaft: kept apart from the edge sharpening (`drr.shaft`), mean of 8 rays over 1.5 pixels, darkness factor 1.8 (as dark as before: 21 of 255).
  Simulator grid stays 1.5 mm. The CT data licence is CC BY-NC-SA 4.0 (non-commercial).

## Open
- New CT: L5 right has a narrow window (oblique 32.5 degrees only). Frame rate on the Quest is not known (also with the 1.0 mm X-ray). `new-ct/` and the live version share the saved MR settings (`spine-mr-settings-v1`): a change in one shows in the other.
- Seen with `tests/look` on `new-ct/`, to be chosen by him: hole in the skin at both hips and open ends; belly skin sinks through the table; ring lines on the skin; sacral nerves end like cut pipes, small arteries like bent wire; the C is not joined to the detector.

## Next step
- He looks at the sacrum and the needle on the AP X-ray on `new-ct/`. Next fault from the list above: his choice.
- Put it online (main), then he tests on `new-ct/`: touch, TRIGGER with the hand still (too fast / slow?), let go, walk away, GRIP = needle back. Does GRIP also have to pull out by itself? Still shaking? Too slow? (numbers `STEADY`, `MOVING` in `new-ct/src/mr/config.js`). Message gone? C-arm out of the way?
- Still to test by him on `new-ct/`: sharper X-ray, views Ligaments and Foramen, L3-L5 injections, cardboard box. Then ask if the live version gets MR too. Then New CT Step 5: TFESI safety structures.
