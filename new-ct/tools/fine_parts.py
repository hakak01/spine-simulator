#!/usr/bin/env python3
"""Step 3 of docs/NEW-CT-PLAN.md: fine soft tissue, L3-4 to L5-S1.
From hakak01/Lumb3r-vr, warped onto the bones of case 0104: ligamentum flavum, intervertebral veins, ganglion shape.
From the CT itself: facet cartilage and capsule (from the bone labels; the copied capsules collapsed or lay inside the facets)
and foraminal fat (seen on the CT; only 8-26% of the copied fat lay on real fat at L3-4 and L4-5, 60% at L5-S1).

Writes in OUTDIR: fine_lumb3r.bin.gz (CC BY-SA 4.0), fine_ct.bin.gz (CC BY-NC-SA 4.0), fine.json (list of parts).
Needs: fetch_ct.py WORKDIR, then reference/unpack_lumb3r.mjs (it writes the folder PARTS). pip: nibabel numpy scipy scikit-image fast-simplification
Run:   python3 new-ct/tools/fine_parts.py WORKDIR PARTS [OUTDIR]     (about 1 minute)
"""
import json, os, sys
from concurrent.futures import ProcessPoolExecutor
for _v in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ.setdefault(_v, "1")          # the four bones are fitted side by side
import numpy as np
import nibabel as nib
from scipy import ndimage
from scipy.interpolate import RBFInterpolator
from scipy.spatial import cKDTree
from skimage import measure

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from prepare_ct import save_mesh, mesh          # noqa: E402

WORK, PARTS = sys.argv[1], sys.argv[2]
OUT = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(HERE), "data")
OFF = np.array([0, 49.5, 0])                    # canonical CT mm -> mesh mm
LAB = {"L3": (22,), "L4": (23,), "L5": (24,), "S": (26, 29)}
JOINTS = {"L3-4": ("L3", "L4"), "L4-5": ("L4", "L5"), "L5-S1": ("L5", "S")}
# Ganglion width and length, mm: the size already used in the simulator for S1, smaller going up. The sizes grow from L1 to S1
# (Hasegawa 1996, doi:10.1097/00007632-199605010-00001; Shen 2006, PMC7977207); the absolute size is modelled.
DRG = {"L3": (6.1, 10.4), "L4": (6.5, 11.0), "L5": (6.8, 11.6), "S1": (7.2, 12.2)}
CAPS = 2.2                                      # mm: thickness of the capsule band round the joint
GAP = 3.0                                       # mm: facet cartilage fills the joint where the two bones are closer than this
FAT = -20                                       # HU after smoothing (soft tissue only, bone masked out): below this it is fat
CLEAR = 0.15                                    # mm: soft parts are pushed at least this far out of the bone
rng = np.random.default_rng(0)


def umeyama(X, Y):
    mx, my = X.mean(0), Y.mean(0)
    U, s, Vt = np.linalg.svd((Y - my).T @ (X - mx) / len(X))
    d = np.eye(3); d[2, 2] = np.sign(np.linalg.det(U @ Vt)); R = U @ d @ Vt
    c = (s * np.diag(d)).sum() / ((X - mx) ** 2).sum(1).mean()
    return c * R, my - c * R @ mx


def fit(a, c):
    """Atlas bone surface a -> CT bone surface c: size and turn, stretch, then a smooth warp. Returns the moved points."""
    rng, ct = np.random.default_rng(0), cKDTree(c)
    def corr(X, trim):
        d1, i1 = ct.query(X); d2, i2 = cKDTree(X).query(c)
        a1, a2 = d1 <= np.quantile(d1, trim), d2 <= np.quantile(d2, trim)
        return np.r_[np.where(a1)[0], i2[a2]], np.vstack([c[i1[a1]], c[a2]])
    X = a + c.mean(0) - a.mean(0)
    for _ in range(80):
        ii, Y = corr(X, .85); M, t = umeyama(a[ii], Y); X = a @ M.T + t
    e1 = ct.query(X)[0].mean()
    H = np.c_[a, np.ones(len(a))]
    for _ in range(60):
        ii, Y = corr(X, .92); X = H @ np.linalg.lstsq(H[ii], Y, rcond=None)[0]
    e2 = ct.query(X)[0].mean()
    for npt, sm in ((250, 30), (500, 10), (900, 4), (1400, 2)):
        s = rng.choice(len(a), min(npt, len(a)), replace=False); d, i = ct.query(X[s]); k = d < np.quantile(d, .97)
        X = X + RBFInterpolator(X[s][k], c[i[k]] - X[s][k], kernel="thin_plate_spline", smoothing=sm, neighbors=80)(X)
    d = ct.query(X)[0]
    return X, "size+turn %.2f, stretch %.2f, warp %.2f (95%% under %.1f), scale %.2f" % (e1, e2, d.mean(), np.quantile(d, .95), np.cbrt(np.linalg.det(M)))


def solid(v, t, lo, sh, h):
    """Closed mesh -> filled voxels (step h, first voxel at lo)."""
    e = max(np.linalg.norm(v[t[:, a]] - v[t[:, b]], axis=1).max() for a, b in ((0, 1), (1, 2), (2, 0))); k = int(np.ceil(e / (h * .6)))
    u, w = (x.ravel() for x in np.meshgrid(np.arange(k + 1) / k, np.arange(k + 1) / k)); i = u + w <= 1 + 1e-9; u, w = u[i], w[i]
    q = np.zeros(sh, bool)
    for a in np.array_split(t, max(1, len(t) * len(u) // 2000000 + 1)):
        x = v[a[:, 0], None] * (1 - u - w)[None, :, None] + v[a[:, 1], None] * u[None, :, None] + v[a[:, 2], None] * w[None, :, None]
        x = np.round((x.reshape(-1, 3) - lo) / h).astype(int); q[tuple(x[np.all((x >= 0) & (x < sh), axis=1)].T)] = True
    return ndimage.binary_fill_holes(q)


def main():
    im = nib.as_closest_canonical(nib.load(os.path.join(WORK, "0104_label.nii.gz")))
    n = np.array(im.header.get_zooms()[:3], float); L = np.asanyarray(im.dataobj).astype(np.uint8)
    i = np.argwhere(np.isin(L, (22, 23, 24, 29))); a0, z0 = np.maximum(i.min(0) - 12, 0), i.max(0) + 13
    L = L[a0[0]:z0[0], a0[1]:z0[1], a0[2]:z0[2]]; org = a0 * n - OFF              # mesh mm of voxel 0 of the crop
    H = nib.as_closest_canonical(nib.load(os.path.join(WORK, "0104_ct.nii.gz")))
    H = np.asanyarray(H.dataobj)[a0[0]:z0[0], a0[1]:z0[1], a0[2]:z0[2]].astype(np.float32)
    W = (~ndimage.binary_dilation((H > 160) | (L > 0))).astype(np.float32); g3 = lambda x: ndimage.gaussian_filter(x, 1.1)
    SOFT = np.where(g3(W) > .08, g3(H * W) / np.maximum(g3(W), .08), 60)          # smoothed soft tissue
    midx = np.mean([x["pts"][0][0] for x in json.load(open(os.path.join(HERE, "roots_traced.json")))["roots"].values()])
    def signed(m):                                                                # mm, minus inside the bone
        d = ndimage.distance_transform_edt(~m, sampling=n) - ndimage.distance_transform_edt(m, sampling=n)
        return ndimage.gaussian_filter(d.astype(np.float32), .7)
    SD = {k: signed(np.isin(L, v)) for k, v in LAB.items()}
    allb = signed(np.isin(L, sum(LAB.values(), ()) + (30, 31)))
    vox = lambda v: ((v - org) / n).T
    at = lambda F, v: ndimage.map_coordinates(F, vox(v), order=1, mode="nearest")
    G = [ndimage.gaussian_filter(allb, .8, order=[int(k == ax) for k in range(3)]) / n[ax] for ax in range(3)]
    def push(v):
        for _ in range(12):
            d = at(allb, v); w = d < CLEAR
            if not w.any(): break
            g = np.c_[tuple(at(f, v[w]) for f in G)]; g /= np.linalg.norm(g, axis=1, keepdims=True) + 1e-6
            v = v.copy(); v[w] += g * np.minimum(CLEAR - d[w] + .05, .6)[:, None]
        return v

    # atlas parts, turned into the CT directions (mm; x right, y front, z up)
    P = {}
    for x in json.load(open(os.path.join(PARTS, "idx.json"))):
        v = np.fromfile(f"{PARTS}/{x['k']}.v", np.float32).reshape(-1, 3).astype(float) * 1000
        t = np.fromfile(f"{PARTS}/{x['k']}.i", np.uint32).reshape(-1, 3); key = (x["f"], x["name"])
        if key not in P or len(P[key][0]) < len(v):
            P[key] = (np.c_[-v[:, 0], v[:, 2], v[:, 1]], t)

    src, dst, jobs = [], [], {}
    pool = ProcessPoolExecutor(4)
    for k in LAB:
        ps = [v for (f, nm), (v, _) in P.items() if f == "lumbar" and (nm.startswith(k + " ") or (k == "S" and nm.startswith(("S1 ", "Sacrum"))))
              and not any(w in nm for w in ("root", "ganglion", "nerve", "ligament"))]
        tr = [cKDTree(v) for v in ps]
        a = np.vstack([v[np.all([t.query(v)[0] > .35 for j, t in enumerate(tr) if j != q], axis=0)] for q, v in enumerate(ps)])
        c = measure.marching_cubes(SD[k], 0, spacing=n)[0] + org
        if k == "S":
            a, c = a[a[:, 2] > a[:, 2].max() - 45], c[c[:, 2] > c[:, 2].max() - 45]
        a, c = (v[rng.choice(len(v), min(9000, len(v)), replace=False)] for v in (a, c))
        jobs[k] = a, pool.submit(fit, a, c)
    for k, (a, job) in jobs.items():
        X, txt = job.result(); print(k, "mean error mm:", txt)
        s = rng.choice(len(a), min(1300, len(a)), replace=False); src.append(a[s]); dst.append(X[s])
    src, dst = np.vstack(src), np.vstack(dst); h = lambda v: np.c_[v, np.ones(len(v))]
    W0 = np.linalg.lstsq(h(src), dst, rcond=None)[0]
    F = RBFInterpolator(src, dst - h(src) @ W0, kernel="thin_plate_spline", smoothing=1.0, neighbors=120)
    warp = lambda v: h(v) @ W0 + F(v)

    R = json.load(open(os.path.join(HERE, "roots_traced.json")))["roots"]
    VV, FF, parts, report, nv, nf = [], [], [], [], 0, 0
    def add(kind, name, v, t):
        nonlocal nv, nf
        parts.append({"kind": kind, "name": name, "tri": [nf, len(t)]})
        VV.append(v); FF.append(t[:, ::-1] + nv if flip(v, t) else t + nv); nv += len(v); nf += len(t)
    def flip(v, t):                                                               # triangles must face outward
        a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]; o = v.mean(0)
        return np.einsum("ij,ij->i", a - o, np.cross(b - o, c - o)).sum() < 0
    path = {k: np.vstack([np.linspace(a, b, 12) for a, b in zip(x["pts"][:-1], x["pts"][1:])]) for k, x in R.items()}
    nerves = np.vstack(list(path.values())); near_nerve = cKDTree(nerves)
    def aside(v):                                                                 # bend a vein round the nerves, 3.8 mm from their centre line
        tr = cKDTree(v); a, b = tr.query_ball_point(v, 2.0), tr.query_ball_point(v, 4.0)
        for _ in range(40):
            c = np.array([v[k].mean(0) for k in a]); d, i = near_nerve.query(c); w = np.clip(3.8 - d, 0, .4)
            if not w.any(): break
            u = (c - nerves[i]) / np.maximum(d, .05)[:, None] * w[:, None]; v = v + np.array([u[k].mean(0) for k in b])
        return v
    capsule, moved, target, gang, solids, own = {}, [], [], {}, {}, []
    for s, S in (("left", "L"), ("right", "R")):
        for lv in ("L3", "L4", "L5", "S1"):                                       # ganglion: its shape, on the traced nerve
            v, t = P[("gaps", f"{lv} spinal ganglion ({s})")]; w = warp(v)
            r = R[lv + S]; p = np.array(r["pts"], float); g = r["ganglion"]
            miss = np.linalg.norm(w.mean(0) - p[g])
            ax, e1, e2 = np.linalg.svd(w - w.mean(0), full_matrices=False)[2]; to = p[min(g + 1, len(p) - 1)] - p[max(g - 1, 0)]
            to /= np.linalg.norm(to); ax = ax if ax @ to > 0 else -ax; c = w - w.mean(0)
            q1 = np.cross(to, [0, 1, 0]); q1 /= np.linalg.norm(q1); q2 = np.cross(to, q1); wd = np.mean([np.ptp(c @ e1), np.ptp(c @ e2)])
            size = np.ptp(c @ ax), wd
            if np.linalg.det([ax, e1, e2]) < 0: e2 = -e2                          # keep left and right as they are
            w = p[g] + np.outer(c @ ax, to) * DRG[lv][1] / size[0] + (np.outer(c @ e1, q1) + np.outer(c @ e2, q2)) * DRG[lv][0] / wd
            if lv != "S1":
                moved.append(v[::4]); target.append(w[::4])
            d0 = at(allb, w); w = push(w)
            print("ganglion %s%s: atlas place was %.1f mm off the traced nerve; atlas size %.1f x %.1f mm" % (lv, S, miss, *size))
            gang[lv + S] = w, t; report.append(("ganglion", lv, S, d0, at(allb, w), w)); add("ganglion", f"{lv} spinal ganglion ({s})", w, t)
    src2, dst2 = np.vstack([src] + moved), np.vstack([dst] + target)              # second warp: bones and the traced ganglia together
    F2 = RBFInterpolator(src2, dst2 - h(src2) @ W0, kernel="thin_plate_spline", smoothing=1.0, neighbors=120)
    warp2 = lambda v: h(v) @ W0 + F2(v)
    for s, S in (("left", "L"), ("right", "R")):
        for j in JOINTS:
            capsule[j, S] = warp(P[("gaps", f"{j} facet joint capsule ({s})")][0])
            v, t = P[("gaps", f"Intervertebral vein {j} ({s})")]; w = warp2(v); d0 = at(allb, w); w = push(aside(w))
            report.append(("vein", j, S, d0, at(allb, w), w)); add("vein", f"Intervertebral vein {j} ({s})", w, t)
            # flavum and fat: cut to shape (bone, nerve and ganglion are taken out), so the rest keeps its thickness
            raw = {"flavum": (warp, *P[("gaps", f"Ligamentum flavum {j} ({s})")]), "fat": (warp2, *P[("gaps", f"Foraminal fat {j} ({s})")])}
            raw = {k: (wf(v), t) for k, (wf, v, t) in raw.items()}
            allv = np.vstack([v for v, _ in raw.values()]); lo, h1 = allv.min(0) - 5, 0.4; sh = np.ceil((allv.max(0) + 5 - lo) / h1).astype(int)
            q = np.stack(np.meshgrid(*[lo[k] + h1 * np.arange(sh[k]) for k in range(3)], indexing="ij"), -1)
            dn = at(allb, q.reshape(-1, 3)).reshape(sh); nerve = np.zeros(sh, bool)
            for lv in ("L3", "L4", "L5", "S1"):
                p = np.array(R[lv + S]["pts"], float); p = np.vstack([np.linspace(a, b, 12) for a, b in zip(p[:-1], p[1:])])
                nerve |= cKDTree(p).query(q.reshape(-1, 3), distance_upper_bound=4)[0].reshape(sh) < 2.5
                nerve |= solid(*gang[lv + S], lo, sh, h1)
            gap = sum(at(SD[k], q.reshape(-1, 3)).reshape(sh) for k in JOINTS[j]) < GAP; lat = np.abs(q[..., 0] - midx)
            near = ndimage.distance_transform_edt(~solid(*raw["fat"], lo, sh, h1)) * h1 < 4
            fatm = near & (lat > 9) & (lat < 32) & (at(SOFT, q.reshape(-1, 3)).reshape(sh) < FAT); taken = nerve
            for kind, nm, n_tri in (("flavum", f"Ligamentum flavum {j} ({s})", 5000), ("fat", f"Foraminal fat {j} ({s})", 6000)):
                m = solid(*raw[kind], lo, sh, h1) & ~gap if kind == "flavum" else fatm; keep = m & (dn > CLEAR) & ~taken; taken = taken | keep
                lb, k = ndimage.label(keep); sz = np.bincount(lb.ravel()); sz[0] = 0; keep = (sz >= 15 / h1 ** 3)[lb]     # no crumbs under 15 mm3
                f = ndimage.distance_transform_edt(~keep) - ndimage.distance_transform_edt(keep)
                f = np.maximum(ndimage.gaussian_filter(f, .9) * h1, CLEAR - dn)
                w, t = mesh(np.pad(-f, 1, constant_values=-1.0), 0, (h1,) * 3, n_tri); w = np.asarray(w, float) - h1 + lo
                print("%s %s%s: %.0f mm3, in bone or nerve %.0f%%, kept %.0f mm3" % (kind, j, S, m.sum() * h1 ** 3, 100 * (1 - keep.sum() / m.sum()), keep.sum() * h1 ** 3))
                report.append((kind, j, S, at(allb, raw[kind][0]), at(allb, w), w))
                if kind == "flavum": add(kind, nm, w, np.asarray(t))
                else: own.append((kind, nm, w, np.asarray(t)))
                solids[f"{kind}_{j}{S}"] = q[keep].astype(np.float32)
    # facet joint: cartilage = the space between the two bone labels; capsule = a band round its open edge
    CV, CF, cparts, m0, k0, h0 = [], [], [], 0, 0, 0.35
    for (j, S), cap in capsule.items():
        A, B = (SD[k] for k in JOINTS[j]); lo, hi = cap.min(0) - 8, cap.max(0) + 8; side = {"L": "left", "R": "right"}[S]
        ax3 = [np.arange(lo[k], hi[k], h0) for k in range(3)]; q = np.stack(np.meshgrid(*ax3, indexing="ij"), -1).reshape(-1, 3)
        sh = [len(x) for x in ax3]; dA, dB, dn = (at(X, q).reshape(sh) for X in (A, B, allb)); near = cKDTree(cap).query(q)[0].reshape(sh)
        f = np.maximum.reduce([.05 - dA, .05 - dB, dA + dB - GAP, near - 8.0]); lb, _ = ndimage.label(f < 0)
        sz = np.bincount(lb.ravel()); sz[0] = 0; plate = lb == sz.argmax()
        f = np.where(plate, f, np.maximum(f, .2)); gap = np.median((dA + dB)[plate]); area = plate.sum() * h0 ** 3 / gap
        band = np.maximum(ndimage.distance_transform_edt(~plate) * h0 - CAPS, .1 - dn)
        band = np.where(plate, .3, band)
        for kind, nm, fld, n_tri in (("cartilage", f"{j} facet cartilage ({side})", f, 1800), ("capsule", f"{j} facet joint capsule ({side})", band, 4000)):
            lb, _ = ndimage.label(fld < 0); sz = np.bincount(lb.ravel()); sz[0] = 0
            fld = ndimage.gaussian_filter(np.where(lb == sz.argmax(), fld, np.maximum(fld, .2)), .6)
            v, t = mesh(np.pad(fld, 1, constant_values=1.0) * -1, 0, (h0,) * 3, n_tri); v = np.asarray(v, float) - h0 + lo; d = at(allb, v)
            print("%s %s%s: joint gap %.1f mm, joint surface about %.0f mm2" % (kind, j, S, gap, area))
            report.append((kind, j, S, d, d, v)); own.append((kind, nm, v, np.asarray(t)))
    for kind, nm, v, t in own:
        cparts.append({"kind": kind, "name": nm, "tri": [m0, len(t)]}); CV.append(v); CF.append(t + k0); k0 += len(v); m0 += len(t)
    print("part, level, side: % deeper than 1 mm in bone before and after the push; median distance to bone")
    tot = np.concatenate([r[4] for r in report])
    for k in ("flavum", "capsule", "cartilage", "fat", "vein", "ganglion"):
        rr = [r for r in report if r[0] == k]
        print("%-8s" % k, "  ".join("%s%s %.0f>%.0f%% %.1f" % (r[1], r[2], 100 * (r[3] < -1).mean(), 100 * (r[4] < -1).mean(), np.median(r[4])) for r in rr))
    for r in report:
        if r[0] == "vein":
            print("vein %s%s: nearest to a nerve centre line %.1f mm, %.0f%% of it inside a nerve" % (r[1], r[2], *(lambda d: (d.min(), 100 * (d < 2.4).mean()))(near_nerve.query(r[5])[0])))
    print("ALL: %.2f%% of %d points deeper than 1 mm" % (100 * (tot < -1).mean(), len(tot)))
    np.savez(os.path.join(WORK, "fine_check.npz"), **solids)
    save_mesh(os.path.join(OUT, "fine_lumb3r.bin.gz"), np.vstack(VV), np.vstack(FF))
    save_mesh(os.path.join(OUT, "fine_ct.bin.gz"), np.vstack(CV), np.vstack(CF))
    json.dump({"files": [{"file": "fine_lumb3r.bin.gz", "licence": "CC BY-SA 4.0, from hakak01/Lumb3r-vr (Z-Anatomy, BodyParts3D), warped onto this CT",
               "parts": parts}, {"file": "fine_ct.bin.gz", "licence": "CC BY-NC-SA 4.0, made from the CT and bone labels of CTSpinoPelvic1K case 0104",
               "parts": cparts}]}, open(os.path.join(OUT, "fine.json"), "w"), indent=0)


if __name__ == "__main__":
    main()
