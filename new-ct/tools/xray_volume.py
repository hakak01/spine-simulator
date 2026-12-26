#!/usr/bin/env python3
"""Second CT volume, only for the X-ray picture: 1.0 mm instead of 1.5 mm (Step 4 of docs/NEW-CT-PLAN.md).

The needle, labels and contrast stay on the 1.5 mm grid. Both grids start at the same point (centre of voxel 0).
Same steps as ct_u8 in prepare_new_ct.py: air outside the body, bowel gas painted as soft tissue, coccyx +250 HU.
Writes data/xray_u8.bin.gz and the "xray" entry of data/ct.json. prepare_new_ct.py calls build() at its end.

Needs: pip install -q nibabel numpy scipy      Run: python3 new-ct/tools/xray_volume.py WORKDIR   (1 minute; WORKDIR has 0104_ct.nii.gz)
"""
import gzip, json, os, sys
import numpy as np
from scipy import ndimage

XMM = 1.0           # mm per voxel of the X-ray volume
SMOOTH = 0.35       # mm, light smoothing against jagged edges
HARD = 18           # label of the coccyx bone (tools/impar.py)


def build(H, n, origin, lab, mm, out):
    """H: CT in HU, n: its voxel size (mm), origin: mm of voxel 0 of the simulator grid, lab: labels on the grid of mm."""
    n, origin = np.asarray(n, float), np.asarray(origin, float)
    dims = [int(round((d - 1) * mm / XMM)) + 1 for d in lab.shape]
    # only the part of the CT that is needed, plus a small margin
    a = np.maximum(np.floor(origin / n).astype(int) - 6, 0)
    b = np.minimum(np.ceil((origin + (np.array(dims) - 1) * XMM) / n).astype(int) + 7, H.shape)
    C = ndimage.gaussian_filter(np.asarray(H[a[0]:b[0], a[1]:b[1], a[2]:b[2]], np.float32), SMOOTH / n)
    hu = ndimage.affine_transform(C, np.diag(XMM / n), offset=origin / n - a, output_shape=dims, order=3, mode="nearest")
    up = lambda m: ndimage.affine_transform(m.astype(np.float32), np.diag([XMM / mm] * 3), output_shape=dims, order=1, mode="nearest")
    body = up(lab > 0) > 0.5
    gas = ndimage.binary_erosion(body, iterations=2, border_value=1) & (hu < -300)
    hu[ndimage.binary_dilation(gas, iterations=3) & body & (hu < 20)] = 20.0
    hu[~body] = -1000.0
    hu += 250.0 * up(lab == HARD) * (hu > 0)
    u8 = np.clip(np.round((hu + 1000.0) / 10.0), 0, 255).astype(np.uint8)
    p = os.path.join(out, "xray_u8.bin.gz")
    with gzip.GzipFile(p, "wb", compresslevel=9, mtime=0) as g:
        g.write(np.ascontiguousarray(u8.transpose(2, 1, 0)).tobytes())
    print("  xray_u8.bin.gz: %s at %.1f mm, %.1f MB" % (dims, XMM, os.path.getsize(p) / 1e6))
    return {"dims": dims, "spacing": [XMM] * 3}, u8


def main(work, out):
    import nibabel as nib
    ct = nib.as_closest_canonical(nib.load(os.path.join(work, "0104_ct.nii.gz")))
    jf = os.path.join(out, "ct.json")
    meta = json.load(open(jf)); d, mm = meta["dims"], meta["spacing"][0]
    grid = lambda f: np.frombuffer(gzip.open(os.path.join(out, f)).read(), np.uint8).reshape(d[::-1]).transpose(2, 1, 0)
    origin = (0.0, 49.5, 0.0)            # mesh frame = CT mm minus this (docs/NEW-CT-PLAN.md)
    meta["xray"], u8 = build(np.asanyarray(ct.dataobj), ct.header.get_zooms()[:3], origin, grid("labels_u8.bin.gz"), mm, out)
    json.dump(meta, open(jf, "w"), indent=1)
    # check: the new volume, averaged back to 1.5 mm, must sit exactly on the old one
    from scipy.ndimage import affine_transform, gaussian_filter
    old = grid("ct_u8.bin.gz").astype(np.float32)
    new = affine_transform(gaussian_filter(u8.astype(np.float32), 0.6), np.diag([mm / XMM] * 3), output_shape=d, order=1, mode="nearest")
    bone = np.isin(grid("labels_u8.bin.gz"), (2, HARD))
    print("  bone mean: old %.0f HU, new %.0f HU" % (old[bone].mean() * 10 - 1000, new[bone].mean() * 10 - 1000))
    c = slice(8, -8)
    for ax, nm in enumerate("xyz"):      # least-squares shift along each axis, mm
        g = np.gradient(old, axis=ax)[c, c, c]; e = (new - old)[c, c, c]; k = bone[c, c, c]
        print("  shift %s: %.3f mm" % (nm, -(g[k] * e[k]).sum() / (g[k] ** 2).sum() * mm))


if __name__ == "__main__":
    HERE = os.path.dirname(os.path.abspath(__file__))
    main(sys.argv[1] if len(sys.argv) > 1 else "/tmp/newct", sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(HERE), "data"))
