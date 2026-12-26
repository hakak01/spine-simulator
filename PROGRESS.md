# Progress (max 30 lines; older detail in `docs/progress-archive.md`, grep it)

## Done
- Phone and Quest 3 VR: CT-based C-arm, needle, contrast, setup coach, curved tip, marker pen, soft-tissue views. Caudal epidural and ganglion impar blocks.
- MR mode for TFESI (`SPEC.md`): sessions 1-3 and session 4 part 1 (9 Dec 2026). Merged into main 25 Dec 2026; not yet tested on the headset.
- New CT Step 2: real nerves L3-S1 traced on the CT, approved by him, built into `new-ct/` (26 Dec 2026). The old formula nerves were 3-6 mm off. All 6 TFESI targets: epidural, clear path. Not yet tested by the user.
- New CT Step 3: flavum, facet capsule and cartilage, foraminal fat, veins, ganglion shape, L3-4 to L5-S1 (26 Dec 2026). Two new views: "Ligaments" and "Foramen" (see-through bone). 0% deeper than 1 mm in bone, 108k extra triangles. Not yet tested by the user.
- MR on the test page (26 Dec 2026, `new-ct/` only, online on main): LAYERS page, a button per layer, table under the patient, C-arm that he can hold and move (`new-ct/src/mr/carmgrab.js`). C-ARM and TABLE on/off buttons. 90 emulated Quest checks pass. Not yet tested by the user.
- MR cardboard box (26 Dec 2026, `new-ct/` only): the 3-sticker block calibration is used for the box; the skin shows on the box top by itself after it, and clears away while stickers are touched. The virtual needle always lies on the real rod (emulator: 0.09 mm, 0.02 degrees off). Not yet tested by the user.
- MR part A of his notes (26 Dec 2026, `new-ct/` only, online on main): MR starts with live X-ray + LIVE button; C-arm see-through (7 %) while it hides the needle or the picture; faint hub ring on the X-ray, about 10 % darker as in a real picture (he said the first one looked like metal); the button under the laser grows 26 px a side.
- MR part B (26 Dec 2026, `new-ct/` only, online on main): screen lower and nearer, 2 VIEWS (saved + lateral, both live), one panel (INJECT, C-ARM, LAYERS, SET-UP, HELP).
- MR needle lost on the X-ray, his report with picture (26 Dec 2026, `new-ct/` only, online on main): fixed. A needle laid on the skin, slid back 5 mm and lifted was taken as "out" and could not enter again; a tip slid on the skin left the X-ray needle up to 30 mm behind (now 2.5 mm at most in the emulator). The needle out of the skin is on the X-ray too. Not yet tested by the user.
- New CT Step 4: X-ray made from a 1.0 mm CT (`new-ct/data/xray_u8.bin.gz`, 14 MB; `new-ct/tools/xray_volume.py`). Same place as the old image (0.02 mm; worst corner 0.12 mm), 24-47% more fine detail. Not yet tested by the user.

## Decisions
- MR: a needle enters only when the rod tip was first seen outside the skin, or under 1 mm in (`entryGate`), or was pulled 5 mm back out. NEW NEEDLE or a patient shift still needs the rod out first.
- MR layers: choosing a layer shows a HIDDEN patient (sets SOLID); before, layers changed but nothing was seen. The table hides with the
  patient, moves with the block, its leg reaches the real floor. MR fixes go in `new-ct/` first (the live version is not changed).
- MR C-arm: C-arm controller grip. Detector / tube = swing, the C = slide in the picture plane. Screen 35 cm from the block centre (before: 80 cm, out of sight when he looked at the needle).
- New CT: CTSpinoPelvic1K case 0104, male, 50 y, prone. All work stays in `new-ct/`; the live version is not changed.
  Simulator grid stays 1.5 mm. The CT data licence is CC BY-NC-SA 4.0 (non-commercial).

## Open
- New CT: L5 right has a narrow window (oblique 32.5 degrees only). Frame rate on the Quest is not known (also with the 1.0 mm X-ray).
- `new-ct/` and the live version share the saved MR settings (`spine-mr-settings-v1`): a change in one shows in the other.

## Next step
- He tests on `new-ct/`: needle on the skin, slide, lift, push in: always on the picture? MR parts A and B: is live smooth on the Quest? Is the hub faint enough? Can he see picture and needle together?
- Still to test by him on `new-ct/`: sharper X-ray, views Ligaments and Foramen, L3-L5 injections, cardboard box. Then ask if the live version gets MR too.
- Then New CT Step 5: TFESI safety structures.
