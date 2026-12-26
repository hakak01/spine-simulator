# Progress (max 30 lines; older detail in `docs/progress-archive.md`, grep it)

## Done
- Phone and Quest 3 VR: CT-based C-arm, needle, contrast, setup coach, curved tip, marker pen, soft-tissue views.
- Caudal epidural and ganglion impar blocks.
- MR mode for TFESI (`SPEC.md`): sessions 1-3 and session 4 part 1 (9 Dec 2026). Merged into main 25 Dec 2026; not yet tested on the headset.
- Token rules, file map and read blocks added (25 Dec 2026).
- New CT test copy, Step 1 of `docs/NEW-CT-PLAN.md`: `new-ct/` added (26 Dec 2026). `node --check` passes on all 21 files.
  Not yet tested by the user on phone or Quest.
- New CT Step 2, first half: nerves L3-S1 traced on the CT (26 Dec 2026). Picture for approval: `docs/new-ct-nerves.png`.
  Points: `new-ct/tools/roots_traced.json`. The simulator still shows the old modelled nerves.

## Decisions
- MR: a needle enters only when the rod tip was first seen outside the skin, or under 1 mm in (`entryGate`).
- New CT: CTSpinoPelvic1K case 0104, male, 50 y, prone. All work stays in `new-ct/`; the live version is not changed.
  Simulator grid stays 1.5 mm. The CT data licence is CC BY-NC-SA 4.0 (non-commercial).
- Nerves: seen part of the path, left/right: L3 100/77%, L4 77/41%, L5 35/63%, S1 100/100%. The rest is marked "guessed".
  Supine scan of the same patient: same paths (0.6-1.3 mm apart). Averaging both scans did not make the nerves clearer.
- Cases 0271, 0273, 0569, 0809 and Zenodo 10047292 (1.5 mm) looked at, none better: recommendation is to stay with 0104. He has the comparison picture; his answer is open.

## Open
- Build of Step 2b needs the TotalSegmentator model file; its download was not tried in this session.
- MR session 4 part 2: headset test with `docs/mr-headset-test.md`; the fixes come from the user's notes.
- New CT: L5 right has a narrow window (oblique 32.5 degrees only). Frame rate on the Quest is not known.
- `new-ct/` and the live version share the saved MR settings (`spine-mr-settings-v1`): a change in one shows in the other.

## Next step
- He checks `docs/new-ct-nerves.png` and writes "nerves approved" or which ring is wrong (example: "L5 left 18 mm: move 2 mm down").
- Then the build: Step 2b in `docs/NEW-CT-PLAN.md`. His Step 1 test on phone and Quest is also still open.
