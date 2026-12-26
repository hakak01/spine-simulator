# Progress (max 30 lines; older detail in `docs/progress-archive.md`, grep it)

## Done
- Phone and Quest 3 VR: CT-based C-arm, needle, contrast, setup coach, curved tip, marker pen, soft-tissue views.
- Caudal epidural and ganglion impar blocks.
- MR mode for TFESI (`SPEC.md`): sessions 1-3 and session 4 part 1 (9 Dec 2026). Merged into main 25 Dec 2026; not yet tested on the headset.
- New CT (`docs/NEW-CT-PLAN.md`) Step 1: test copy `new-ct/` added (26 Dec 2026). Not yet tested.
- New CT Step 2: real nerves L3-S1 traced on the CT, approved by him, built into `new-ct/` (26 Dec 2026). The old formula
  nerves were 3-6 mm off. All 6 TFESI targets: epidural, clear path. Not yet tested by the user.
- New CT Step 3: flavum, facet capsule and cartilage, foraminal fat, veins, ganglion shape, L3-4 to L5-S1 (26 Dec 2026). Two new
  views: "Ligaments" and "Foramen" (see-through bone). 0% deeper than 1 mm in bone, 108k extra triangles. Not yet tested by the user.
- New CT Step 4: X-ray made from a 1.0 mm CT (`new-ct/data/xray_u8.bin.gz`, 14 MB; `new-ct/tools/xray_volume.py`). Same place as the old image (0.02 mm; worst corner 0.12 mm), 24-47% more fine detail. Not yet tested by the user.

## Decisions
- MR: a needle enters only when the rod tip was first seen outside the skin, or under 1 mm in (`entryGate`).
- New CT: CTSpinoPelvic1K case 0104, male, 50 y, prone. All work stays in `new-ct/`; the live version is not changed.
  Simulator grid stays 1.5 mm. The CT data licence is CC BY-NC-SA 4.0 (non-commercial).
- Nerves: seen part of the path, left/right: L3 100/77%, L4 77/41%, L5 35/63%, S1 100/100%. The rest is marked "guessed".
  Supine scan of the same patient: same paths (0.6-1.3 mm apart). Averaging both scans did not make the nerves clearer.
- Step 3: capsule and fat come from the CT, not from Lumb3r-vr (the copies did not fit). For looking only: the needle does not feel them.
- Cases 0271, 0273, 0569, 0809 and Zenodo 10047292 (1.5 mm) looked at, none better: we stay with 0104.

## Open
- MR session 4 part 2: headset test with `docs/mr-headset-test.md`; the fixes come from the user's notes.
- New CT: L5 right has a narrow window (oblique 32.5 degrees only). Frame rate on the Quest is not known (also with the 1.0 mm X-ray).
- `new-ct/` and the live version share the saved MR settings (`spine-mr-settings-v1`): a change in one shows in the other.

## Next step
- He tests `new-ct/` on phone and Quest: sharper X-ray and smooth live X-ray, views Ligaments and Foramen, L3-L5 injections.
- Then Step 5: TFESI safety structures.
