#!/usr/bin/env python3
"""Build the anatomy data of the test copy (new-ct/) from CTSpinoPelvic1K case 0104.

Adult male, 50 y, prone, 0.70 x 0.70 x 0.80 mm, bones marked by hand. CT and labels are on one grid.
Grid of the simulator data stays 1.5 mm, because the needle, contrast and tools/*.py use voxel counts.
Bones are meshed one by one from the full-resolution labels, so the facet joints stay open.

Needs: pip install -q nibabel numpy scipy scikit-image fast-simplification TotalSegmentator
Run:   python3 new-ct/tools/prepare_new_ct.py WORKDIR   (about 6 minutes on 2 cores, under 7 GB of memory)
"""
import json, os, re, subprocess, sys, urllib.request
import numpy as np
import nibabel as nib
from scipy import ndimage
from skimage import measure
import fast_simplification

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import spine_anatomy, soft_tissue, sacral, impar, xray_volume          # noqa: E402  (copies of tools/*.py)
from prepare_ct import save_mesh, mesh, centroid_mm       # noqa: E402

CASE = "0104"
URL = "https://huggingface.co/datasets/OpenSpineConsortium/CTSpinoPelvic1K/resolve/main/"
WORK = sys.argv[1] if len(sys.argv) > 1 else "/tmp/newct"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(HERE), "data")      # a second folder = trial build
MM = 1.5
JOINT_Z = {"scj": 38, "cj1": 31}      # 1.5 mm voxels: sacrococcygeal 57 mm, first intercoccygeal 47 mm (sagittal slices)
LAB = {"L1": 20, "L2": 21, "L3": 22, "L4": 23, "L5": 24, "sacrum": 26, "S1": 29, "hip_a": 30, "hip_b": 31}
BONES = [(("L2",), 24000), (("L3",), 50000), (("L4",), 60000), (("L5",), 60000), (("sacrum", "S1"), 80000),
         (("hip_a",), 18000), (("hip_b",), 18000)]
SOFT = ["spinal_cord", "aorta", "inferior_vena_cava", "iliac_artery_left", "iliac_artery_right", "iliac_vena_left",
        "iliac_vena_right", "autochthon_left", "autochthon_right", "iliopsoas_left", "iliopsoas_right",
        "gluteus_maximus_left", "gluteus_maximus_right", "gluteus_medius_left", "gluteus_medius_right",
        "gluteus_minimus_left", "gluteus_minimus_right", "colon", "small_bowel", "duodenum", "urinary_bladder",
        "prostate", "kidney_left", "kidney_right"]
CODES = {7: SOFT[7:17], 6: SOFT[17:20], 8: SOFT[22:24], 9: SOFT[20:22],
         5: ["inferior_vena_cava", "iliac_vena_left", "iliac_vena_right"],
         4: ["aorta", "iliac_artery_left", "iliac_artery_right"], 3: ["spinal_cord"]}


def fetch(p):
    o = os.path.join(WORK, os.path.basename(p))
    if not os.path.exists(o):
        urllib.request.urlretrieve(URL + p, o + ".part")
        os.rename(o + ".part", o)
    return nib.as_closest_canonical(nib.load(o))


def biggest(m):
    l, n = ndimage.label(m)
    return l == 1 + int(np.argmax(np.bincount(l.ravel())[1:])) if n > 1 else m


def main():
    os.makedirs(WORK, exist_ok=True); os.makedirs(OUT, exist_ok=True)
    ct, lb = fetch(f"ct/{CASE}_ct.nii.gz"), fetch(f"labels/{CASE}_label.nii.gz")
    n = np.array(ct.header.get_zooms()[:3], float)
    H, L = np.asanyarray(ct.dataobj).astype(np.float32), np.asanyarray(lb.dataobj).astype(np.uint8)
    top = (np.where((L == LAB["L2"]).any((0, 1)))[0].max()) * n[2] + 8
    shape = [int(H.shape[0] * n[0] / MM), int(H.shape[1] * n[1] / MM), int(top / MM)]
    rs = lambda V, o: ndimage.affine_transform(V, np.diag(MM / n), output_shape=shape, order=o, mode="nearest")
    hu, lab_n = rs(ndimage.gaussian_filter(H, 0.6), 1), rs(L, 0)
    del H

    # body, table and bowel gas (colonography: the bowel is full of gas; it is painted as soft tissue)
    body = biggest(ndimage.binary_opening(hu > -300, iterations=2))
    body = np.stack([ndimage.binary_fill_holes(body[:, :, k]) for k in range(body.shape[2])], -1)
    b = np.argwhere(body.any(2)); lo, hi = np.maximum(b.min(0) - 3, 0), b.max(0) + 4
    c = (slice(lo[0], hi[0]), slice(lo[1], hi[1]))
    hu, lab_n, body = hu[c], lab_n[c], body[c]
    sp = np.array([MM] * 3, np.float32); dims = hu.shape

    # muscles, vessels, dural sac, bowel: TotalSegmentator on the same 1.5 mm grid (the CT still has its gas)
    seg = os.path.join(WORK, "soft.nii.gz")
    if not os.path.exists(seg):
        nib.save(nib.Nifti1Image(hu.astype(np.int16), np.diag([MM, MM, MM, 1.0])), os.path.join(WORK, "in15.nii.gz"))
        subprocess.run(["TotalSegmentator", "-i", os.path.join(WORK, "in15.nii.gz"), "-o", seg, "-ta", "total", "--device", "cpu",
                        "-ml", "-nr", "1", "-ns", "1", "--roi_subset", *SOFT], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    T = np.asanyarray(nib.load(seg).dataobj).astype(np.uint8)
    from totalsegmentator.map_to_binary import class_map
    code = {v: k for k, v in class_map["total"].items()}
    gas = body & (hu < -300)
    hu[ndimage.binary_dilation(gas, iterations=2) & body & (hu < 20)] = 20.0
    hu[~body] = -1000.0

    names = {"sacrum": ("sacrum", "S1"), "vertebrae_S1": ("S1",), "hip_left": ("hip_a",), "hip_right": ("hip_b",)}
    names.update({"vertebrae_" + v: (v,) for v in ("L1", "L2", "L3", "L4", "L5")})

    def load(name):
        if name in names:
            return np.isin(lab_n, [LAB[k] for k in names[name]]) & body
        if name in code:
            return (T == code[name]) & body
        raise FileNotFoundError(name)

    # skin
    f = ndimage.gaussian_filter(body.astype(np.float32), 1.0)
    save_mesh(os.path.join(OUT, "skin.bin.gz"), *mesh(f[::2, ::2, ::2], 0.5, sp * 2, 40000))
    # bones: one closed mesh per bone from the full-resolution labels, then joined in one file (they do not touch)
    VV, FF, parts, k0 = [], [], {}, 0
    zmax = int(top / n[2])
    for keys, tris in BONES:
        m = np.isin(L, [LAB[k] for k in keys]); m[:, :, zmax:] = False
        i = np.argwhere(m); a, z = np.maximum(i.min(0) - 3, 0), i.max(0) + 4
        m = np.pad(biggest(m[a[0]:z[0], a[1]:z[1], a[2]:z[2]]), 1).astype(np.float32)
        v, t = mesh(ndimage.gaussian_filter(m, 0.7), 0.5, n, tris)
        v = v + (a - 1) * n - np.array([lo[0], lo[1], 0]) * MM
        parts["+".join(keys)] = [len(VV) and int(sum(len(x) for x in VV)), len(v)]
        VV.append(v); FF.append(t + k0); k0 += len(v)
    save_mesh(os.path.join(OUT, "bone.bin.gz"), np.vstack(VV), np.vstack(FF))

    # tissue map
    lab = np.where(body, 1, 0).astype(np.uint8)
    for cde, nm in CODES.items():
        for x in nm:
            lab[load(x)] = cde
    bones = np.isin(lab_n, list(LAB.values()) + [32, 33] + list(range(34, 60)))
    lab[ndimage.binary_dilation(bones, iterations=1) & (hu > 130)] = 2
    verts = {v: load("vertebrae_" + v) for v in ("L2", "L3", "L4", "L5", "S1")}
    sac, sacr = load("spinal_cord"), load("sacrum")
    A = spine_anatomy.build(lab, sac, verts, sp, hu)
    A["sacral"] = sacral.build(lab, hu, sacr, sac, verts, sp, A)
    A["impar"] = impar.build(lab, hu, sacr, sp, A, JOINT_Z)
    hu[(lab == impar.HARD) & (hu > 0)] += 250.0

    import gzip
    for name, arr in (("ct_u8", np.clip(np.round((hu + 1000.0) / 10.0), 0, 255).astype(np.uint8)), ("labels_u8", lab)):
        with gzip.GzipFile(os.path.join(OUT, name + ".bin.gz"), "wb", compresslevel=9, mtime=0) as g:
            g.write(np.ascontiguousarray(arr.transpose(2, 1, 0)).tobytes())
    full = (slice(None),) * 3
    soft = soft_tissue.build(load, full, body, lab, hu, verts, A, sp, mesh, lambda nm, v, t: save_mesh(os.path.join(OUT, nm), v, t))

    lm = {v: centroid_mm(verts[v], sp) for v in ("L2", "L3", "L4", "L5")}
    zs = np.where(sacr.any((0, 1)))[0]; tip = zs.min(); t25 = zs.max() - int(25 / MM)
    lm["S1"] = centroid_mm(sacr[:, :, t25:], sp, t25)
    lm["coccyx_tip"] = centroid_mm(sacr[:, :, tip:tip + 3], sp, tip)
    lm["sacrococcygeal"], lm["sacral_hiatus"] = A["impar"]["scj"]["c"], A["sacral"]["hiatus_centre"]
    old = json.load(open(os.path.join(HERE, "..", "..", "data", "ct.json")))
    meta = {"source": f"CTSpinoPelvic1K v6, case {CASE}, CC BY-NC-SA 4.0, doi:10.5281/zenodo.22139643; CT from TCIA CT COLONOGRAPHY, doi:10.7937/K9/TCIA.2015.NWTESAY1",
            "dims": [int(d) for d in dims], "spacing": [MM] * 3, "encoding": old["encoding"], "labels": old["labels"],
            "landmarks": lm, "anatomy": A, "soft": soft, "bone_parts": parts}
    meta["xray"] = xray_volume.build(np.asanyarray(ct.dataobj), n, np.array([lo[0], lo[1], 0]) * MM, lab, MM, OUT)[0]
    json.dump(meta, open(os.path.join(OUT, "ct.json"), "w"), indent=1, default=float)
    print("gas painted %.0f mL; grid %s; hiatus %s; scj %s" % (gas.sum() * MM ** 3 / 1000, dims, A["sacral"]["hiatus_centre"], A["impar"]["scj"]["c"]))


if __name__ == "__main__":
    main()
