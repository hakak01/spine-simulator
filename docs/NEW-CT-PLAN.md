# New CT test copy: plan for Claude Code

Goal: better anatomy (clear L5-S1 facets, correct nerves, fine soft tissue). Owner: orthopaedic surgeon, no programming.
Rule 1: the live simulator (`index.html`, `src/`, `data/`, `tools/`) is not changed until he says "replace the live one".
Rule 2: all work is in `new-ct/` (own `index.html`, `src/`, `data/`, `tools/`; it shares `vendor/`). One step per session.
The steps below count as approved plans, so the "over 60 lines, wait for OK" rule in CLAUDE.md does not apply to them.

## Facts already checked (26 Dec 2026) - do not repeat

- CT: CTSpinoPelvic1K v6, case 0104, male, 50 y, PRONE, 0.70 x 0.70 x 0.80 mm, normal (no transitional vertebra, no metal).
  Labels: L2 21, L3 22, L4 23, L5 24, sacrum 26, S1 29, hips 30 and 31. CT and labels share one grid. After
  `nib.as_closest_canonical`: x = patient right, y = anterior, z = superior.
- `new-ct/tools/prepare_new_ct.py` builds all of `new-ct/data/` (tested, about 6 min, under 7 GB). It needs the hosts
  huggingface.co and us.aws.cdn.hf.co. TotalSegmentator must get the 1.5 mm volume; the full CT runs out of memory at 7 GB.
- Simulator grid: 1.5 mm, 239 x 201 x 197. KEEP it: needle.js, contrast.js and tools/*.py hold about 40 lengths in voxels.
- Mesh frame (mm) = canonical CT mm minus (0, 49.5, 0).
- Bones: 7 separate closed meshes in one `bone.bin.gz` (310k triangles; `bone_parts` in ct.json = [first vertex, count]).
  Labelled L5-S1 facet surfaces closer than 1 voxel: 1% left, 1% right (old CT 13%).
- Raw CT values cannot separate the facets (39-58% of joint voxels are over 180 HU). Always use the labels.
- Bowel gas painted as soft tissue: 891 mL (the scan is a CT colonography).
- Joints picked on sagittal slices: sacrococcygeal 57 mm, first intercoccygeal 47 mm. S3 and S4 foramina were too small for
  the search, so they were placed by eye: S3 z 100 mm, S4 z 82 mm (`EXTRA_FORAMINA` in tools/sacral.py).
- Corrected in new-ct/tools: S1-S2 roots start at the side of the dural sac (they began behind it); the disc lies only under
  the vertebral body (it filled part of the foramen).
- Checked: L3-L5 roots 0% inside bone; all 6 TFESI targets give "epidural" and have a straight path from skin;
  L5 right has a narrow window (oblique 32.5 degrees only). Page opens with no errors in phone, VR and MR page modes.
  NOT checked: Quest headset, frame rate, needle feel, caudal and impar blocks.

## Step 1. Put the test copy online

1. If `new-ct-start-kit.zip` is in the repo root, unzip it into the repo root and delete the zip.
2. Check: `node --check` on `new-ct/src/*.js`, and `git status` shows changes only in `new-ct/` and `docs/`.
3. Add 3 lines on `new-ct/` to CLAUDE.md (file map) and update PROGRESS.md. Commit and push to main.
4. He tests on phone and Quest: `https://hakak01.github.io/spine-simulator/new-ct/`
   - Bones view: L4-5 and L5-S1 facets open on both sides? AP, LAT and both obliques at L5-S1 look real?
   - L5 TFESI left and right: can the needle reach the foramen? Quest: smooth or slow?

## Step 2. Trace the real nerves (L3, L4, L5, S1, both sides)

- Now the L3-L5 roots are formula tubes. On this CT the nerve is a grey oval in black fat inside the foramen (clear at 16-25 mm
  from the midline; faint further out).
- Use the full-resolution CT. Smooth soft tissue only (Gaussian about 1.1 voxel, bone masked out). In sagittal slices from the
  sac edge outward, follow the grey blob (about 0 to 80 HU) in fat (under -30 HU). Save 8-12 points per root.
- Where it is not visible, keep the path 1-5 mm from bone: L5 lies on the sacral ala.
- Write traced and guessed parts separately in ct.json (`roots_source`), update `out["roots"]`, relabel code 12, rebuild targets.
- Reference: S1 leaves the sac higher and runs more vertically than the others; its ganglion is the largest and often lies
  inside the canal (Hasegawa 1996, doi:10.1097/00007632-199605010-00001).
- Make ONE picture sheet: 5 sagittal CT slices per side with the traced points. He approves it before you build.
- Pass: no root point inside bone; ganglion centre on a grey blob, not in fat.

Step 2a done (26 Dec 2026), waiting for his approval of `docs/new-ct-nerves.png`:
- Hugging Face was blocked: `new-ct/tools/fetch_ct.py` gets the same CT and labels from NCI Imaging Data Commons and Zenodo, and
  saves them under the names `prepare_new_ct.py` looks for. `new-ct/tools/trace_roots.py` traces and draws the sheet.
- `new-ct/tools/roots_traced.json`: 11-12 points per root in the mesh frame, each "traced" or "guessed", with the ganglion index.
- 0 points in bone (nearest 1.6 mm). 16 repeat traces from shifted picks: SD 0.7-1.1 mm, worst single spot 2.6 mm (L4 right).
- Ganglion centres 10-54 HU, none in fat. L3 right, L4 right and both L5 have no clear fat border there: less sure.
- Follow L5 to 34 mm from the midline (it lies on the sacral ala), L4 to 31 mm. L3 enters the psoas at 23 mm: guessed after that.
- Hugging Face is allowed since 26 Dec 2026. Its CT is the same scan (mean difference 0.07 HU), L3-L5 labels identical: no gain.
- Second scan of this patient (supine, 1.0 mm, B30f, series ...50.4.79412) tested, one rigid fit per vertebra (Dice 0.92-0.94):
  averaging cut noise 45 -> 30 HU but the nerves were NOT clearer (contrast L5 right 52 -> 37 HU). Do not repeat.
  As a check it agrees: supine and prone paths 0.6-1.3 mm apart (same starting picks); ganglia 0.1-2.2 mm apart.
- Other cases with thinner slices looked at (26 Dec 2026), none better than 0104. Do not repeat:
  0271 (F 70, 0.625 mm): scoliosis, gas in the L3-S1 discs, arthritic facets, bone 130 HU (0104: 255). 0809 and 0569: gas in L5-S1, supine.
  0273 (M 55, prone, 0.7 mm spacing): healthy discs, noise 39 HU (0104: 45), but tilted, less clear facet gaps, little fat round the nerves.
  In-plane edge width at the back skin (10-90%): 0104 1.26 mm, 0271 1.54 mm, 0273 1.64 mm. So 0104 is the sharpest in the slice.
- Zenodo 10047292 (TotalSegmentator dataset v2.0.1, 1228 CTs, CC BY 4.0) looked at: scans are stored at 1.5 mm (12 of 12 checked), no nerve,
  ligament or facet capsule labels. Too coarse. Its trained model is already used for our muscles, vessels and dural sac. Do not repeat.
- To correct a ring: change that point in SEED, run again, show him the sheet again.

Step 2b done (26 Dec 2026), he wrote "nerves approved":
- L3-L5 (`spine_anatomy.py`) and S1 (`sacral.py`) use `roots_traced.json`. ct.json has `roots_source` and `ganglia` (point index).
  Only labels, discs and ct.json changed; bones, muscles, vessels, caudal and impar data are identical. Trial build: give
  `prepare_new_ct.py WORKDIR OUTDIR`. torch comes from PyPI (download.pytorch.org is blocked). About 5 min, then 1 min per rebuild.
- The old formula nerves were 3-5 mm away from the real ones at L3-L5 and 6 mm at S1 (worst 16 mm).
- Traced nerves win over the modelled disc (the L5-S1 disc filled the place of the left L5 ganglion).
- Target rule: 2.5 mm of room is enough, then as close as possible under the pedicle and the body line. Before, the L3 targets
  jumped to the back of the foramen. L4 right and L5 right still lie 6 mm behind the body line (only reachable spot at L5 right).
- Checked on the page: 6 of 6 targets "epidural", straight path from skin with no bone and no nerve; 4.9-7.1 mm to the nerve centre.
- Known: the upper quarter of the S1 root lies inside the dural sac label (TotalSegmentator draws the sac wide there).

## Step 3. Fine parts from hakak01/Lumb3r-vr

- Wanted, L3-4 to L5-S1: ligamentum flavum, facet capsule, foraminal fat, intervertebral veins, dorsal root ganglion shape.
- Tools that worked: `new-ct/tools/reference/unpack_lumb3r.mjs` (npm: @gltf-transform/core, @gltf-transform/extensions,
  meshoptimizer) and `fit_lumb3r_old_ct.py` (fit per vertebra, then one smooth warp). Paths and the CT offset must be changed.
- Result on the old CT: bone error about 0.5 mm, ganglia in the right foramen. But the ganglia missed the real nerve, so move
  them onto the Step 2 path. The copied facet cartilage was about half buried in bone: do NOT copy it. Build it from the
  gap between the L5 and S1 labels.
- Save as a separate file `new-ct/data/fine_lumb3r.bin.gz` or .glb with its own licence line (CC BY-SA 4.0).
- Add two views in softtissue.js: "Ligaments" and "Foramen". Under 150k extra triangles.
- Pass: under 2% of points deeper than 1 mm in bone.

Step 3 done (26 Dec 2026), not yet seen by him:
- `new-ct/tools/fine_parts.py WORKDIR PARTS [OUTDIR]` (under 1 min; PARTS comes from `reference/unpack_lumb3r.mjs`, change its path). It does
  not read ct.json, so it stays valid after `prepare_new_ct.py`. The app reads `data/fine.json` and works without it.
- `fine_lumb3r.bin.gz` (CC BY-SA 4.0): flavum, intervertebral veins, ganglion shape. `fine_ct.bin.gz` (CC BY-NC-SA 4.0): cartilage, capsule, fat.
- Changed from the plan: the copied capsules collapsed or lay inside the facets, so the capsule is a 2.2 mm band round the patient's own joint.
  The copied fat lay on real fat only 8-26% at L3-4 and L4-5 (about 60% at L5-S1), so the fat is the real fat on the CT (under -20 HU, smoothed).
- Bone fit 0.4-0.5 mm (95% under 1.1). 0.00% of points and of triangle centres deeper than 1 mm in bone. 108k extra triangles.
- Joint gap 1.8-2.1 mm, joint surface 188-235 mm2. Flavum: 31-47% of the copied part lay in bone, joint or nerve and was cut off; 480-740 mm3 left.
- Ganglia: atlas place was 4-8 mm (S1 14-16 mm) off the traced nerve; now on it. Size 6.1 x 10.4 (L3) to 7.2 x 12.2 mm (S1) is modelled: it grows
  downward as in Hasegawa 1996 and Shen 2006 (doi:10.1097/00007632-199605010-00001, PMC7977207), but their mm values were not available.
- Veins are bent round the nerves (3-23% of the copied veins ran inside a nerve). They are modelled, not seen on the CT.
- Only for looking at: the needle, loss of resistance and contrast do not use these parts.
- Do not push single points out of bone: it squashes thin parts and still gives "0% in bone". Cut the part instead, and look at the CT slices.

## Step 4. Sharper X-ray

- Add a second volume only for the X-ray: 1.0 mm (about 358 x 301 x 295, estimated 15 MB gz) as `xray_u8.bin.gz` + `xray` in ct.json.
- `drr.js` uses one `spacing` for both the CT and the contrast grid. Give the contrast part its own spacing (1.5 mm).
- Labels, needle and contrast stay at 1.5 mm. Both grids start at the same point (centre of voxel 0).
- Pass: AP, LAT and oblique at L5-S1 line up with the old image to within 1 mm; live fluoro still smooth on the Quest.
- Done 26 Dec 2026 (`tools/xray_volume.py`, also called by `prepare_new_ct.py`; that full build was not run again). Grid 358 x 301 x 295, 14.0 MB gz.
  AP, LAT, both obliques, tilted oblique: shift under 0.02 mm, worst ninth of the picture 0.12 mm; contrast in the same place and amount.
  Live picture on a computer without a graphics card: 159 ms, before 148 ms. NOT checked: the Quest. If it is slow there, delete `xray` from ct.json:
  the page then uses the 1.5 mm CT.

## Step 5. TFESI safety structures (all marked "modelled" on screen)

- Artery of Adamkiewicz option, off by default: upper half of the foramen in 97% of 113 arteries, most from T8 to L1, seen from
  T2 to L3 (Murthy 2010, doi:10.1111/j.1526-4637.2010.00948.x). So offer it at L3 only.
- Veins in Kambin's triangle: usual (Yuan 2015, doi:10.1007/s00264-015-2831-6).
- Ligaments inside the L5-S1 foramen (Zhao 2016, doi:10.1016/j.spinee.2016.03.048).

## Step 6. Caudal, impar, last checks, replace

- He checks the hiatus, the sacrococcygeal joint and the lateral view. The rectum is wide here (gas), so check its distance.
- Run `node tests/mr/run.mjs` and the browser checks on `new-ct/`.
- Only after he writes "replace the live one": move the old version to `old-ct/`, then copy `new-ct/` to the root.

## Prompts for him to paste (one per new session)

1. `Read docs/NEW-CT-PLAN.md. Do Step 1 only. Then tell me exactly what to test.`
2. `Read PROGRESS.md and Step 2 of docs/NEW-CT-PLAN.md. Do Step 2 only. Show me the nerve picture before you build.`
3. `Read PROGRESS.md and Step 3 of docs/NEW-CT-PLAN.md. Do Step 3 only.`
   The same for Steps 4, 5 and 6: change the number.
