# Sources of the test copy (new-ct/)

- **CT and bone labels:** CTSpinoPelvic1K v6, case 0104, OpenSpine Consortium, CC BY-NC-SA 4.0 (non-commercial, share alike).
  https://doi.org/10.5281/zenodo.22139643 . Changes: resampled, table removed, bowel gas painted as soft tissue, meshes made.
- **CT images:** Smith K, et al. Data From CT COLONOGRAPHY. The Cancer Imaging Archive, 2015. https://doi.org/10.7937/K9/TCIA.2015.NWTESAY1
- **Vertebra labels:** CTSpine1K (Deng Y, et al.). **Sacrum and hip labels:** CTPelvic1K (Liu P, et al., Int J CARS 2021;16:749-756).
- **Muscles, vessels, dural sac, bowel:** made with TotalSegmentator (Wasserthal J, et al. Radiol Artif Intell 2023;5(5):e230024).
- **Nerve roots L3, L4, L5 and S1:** traced on this CT (`tools/trace_roots.py`), approved by the project owner (orthopaedic surgeon).
  Parts with no clear fat around the nerve are guessed; `roots_source` in `data/ct.json` marks each point "traced" or "guessed".
- **Modelled, not seen on CT:** lumbar segmental arteries, sacral roots S2-S4 and veins, sacrococcygeal ligament,
  ganglion impar, sympathetic trunks, median sacral vessels.
- Parts taken later from hakak01/Lumb3r-vr (Z-Anatomy, BodyParts3D) are CC BY-SA 4.0: keep them in their own file with that licence.

The files in `new-ct/data/` are shared under CC BY-NC-SA 4.0. Not for clinical use.
