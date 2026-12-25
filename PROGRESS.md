# Progress (max 30 lines; older detail in `docs/progress-archive.md`, grep it)

## Done
- Phone and Quest 3 VR: CT-based C-arm, needle, contrast, setup coach, curved tip, marker pen, soft-tissue views.
- Caudal epidural and ganglion impar blocks.
- MR mode for TFESI (`SPEC.md`): sessions 1-3 and session 4 part 1 (9 Dec 2026). Merged into main 25 Dec 2026; not yet tested on the headset.
- Token rules, file map and read blocks added (25 Dec 2026).
- New CT test copy, Step 1 of `docs/NEW-CT-PLAN.md`: `new-ct/` added (26 Dec 2026). `node --check` passes on all 21 files.
  Not yet tested by the user on phone or Quest.

## Decisions
- MR: a needle enters only when the rod tip was first seen outside the skin, or under 1 mm in (`entryGate`).
- New CT: CTSpinoPelvic1K case 0104, male, 50 y, prone. All work stays in `new-ct/`; the live version is not changed.
  Simulator grid stays 1.5 mm. The CT data licence is CC BY-NC-SA 4.0 (non-commercial).

## Open
- MR session 4 part 2: headset test with `docs/mr-headset-test.md`; the fixes come from the user's notes.
- New CT: L5 right has a narrow window (oblique 32.5 degrees only). Frame rate on the Quest is not known.
- `new-ct/` and the live version share the saved MR settings (`spine-mr-settings-v1`): a change in one shows in the other.

## Next step
- The user tests `new-ct/` on phone and Quest (list in Step 1 of `docs/NEW-CT-PLAN.md`). Fix faults he reports.
- Then Step 2: trace the real nerves L3-S1; he approves the nerve picture before the build.
