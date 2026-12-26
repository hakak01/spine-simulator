#!/usr/bin/env python3
"""Trace the real nerve roots L3, L4, L5, S1 (both sides) on the full-resolution CT and draw the check sheet.

A root is a grey blob (about 0-60 HU) in black fat. Points picked by eye (SEED) give a loose corridor; in every slice (sagittal
for L3-L5, axial for S1) the best blob is chosen, with one smooth path through all slices. Where no fat borders the blob the
point is marked "guessed". TAIL points lie inside the psoas or past the visible part: always "guessed".
Coordinates here are canonical CT mm (x right, y anterior, z up). roots_traced.json is in the mesh frame: minus (0, 49.5, 0).

Run: python3 new-ct/tools/fetch_ct.py WORKDIR && python3 new-ct/tools/trace_roots.py WORKDIR      (under 1 minute)
Writes new-ct/tools/roots_traced.json and docs/new-ct-nerves.png. Does NOT change new-ct/data/.
"""
import json, os, sys
from multiprocessing import Pool
import numpy as np
import nibabel as nib
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
WORK = sys.argv[1] if len(sys.argv) > 1 else "/tmp/newct"
SHIFT = np.array([0, 49.5, 0]); MID = 174.0
SEED = {
 "L3L": [(167.5,159,237),(164.1,160,233),(162,162.5,229.5),(159.9,164,227),(157.8,165,225.5),(155.7,166,224),(154.3,165.7,222.5),(150.8,167,219.5)],
 "L3R": [(181,157,238),(183.7,157.5,233.5),(185.8,160,229.5),(187.9,161,227.5),(190,161,226),(192.1,161,225),(194.2,161.7,224),(197,164,222)],
 "L4L": [(167,168.5,208),(164.1,170.2,202),(162,171.8,199),(159.9,172.5,197.5),(157.8,173,196.5),(155.7,173.2,195),(154.3,173.7,194.5),
         (150.8,176,192.5),(149,177.7,189.5),(146,181,184.5),(143,182.7,180.5)],
 "L4R": [(181,166,208),(183.7,167.5,204),(185.8,168.7,201.5),(187.9,170,198.5),(190,170.7,196.5),(192.1,171.2,195),(194.2,171.6,194),
         (197,173,193),(199,174.7,189),(202,178.3,184),(205,181.5,178.5)],
 "L5L": [(167.5,171,181),(164.1,172.6,177.5),(162,173,174.5),(159.9,174.7,170.5),(157.8,176,168.5),(155.7,177.5,167),(154.3,178.2,166),
         (150.8,179,163.5),(147.9,179.3,160.5),(146,180.8,153.5),(143,183.3,147),(140,187,139)],
 "L5R": [(181,170.5,180),(183.7,171,176.5),(185.8,171.7,174),(187.9,172.3,170.5),(190,172.7,168.5),(192.1,173.2,166.8),(194.2,174.3,165.5),
         (197,175.3,162.5),(199.8,176.5,159.5),(202,179.3,154),(205,182,147.5),(208,185.5,139.5)],
 "S1L": [(170,167.5,160),(166,167.3,154),(164.5,165.5,150),(161.5,165,146),(160,163.7,142),(158,164.5,138),(156.2,165,134),(153.5,166.8,130),
         (152.3,168.3,126),(149.7,170.5,122),(148,173,118)],
 "S1R": [(177,167.8,160),(179.5,166.5,154),(181.5,165,150),(183.5,165,146),(185,163.5,142),(187.3,163,138),(189.5,163,134),(191.3,164.8,130),
         (192.3,165.5,126),(195.8,166,122),(197,168,118)]}
TAIL = {"L3L": [(146.5,172,213.5),(141,175,205)], "L3R": [(201.5,169.5,212.5),(207,172.5,204)]}      # inside the psoas, in front of the L4 transverse process
LV = {"L3": 22, "L4": 23, "L5": 24}


def load():
    C, L = (nib.as_closest_canonical(nib.load(os.path.join(WORK, f"0104_{k}.nii.gz"))) for k in ("ct", "label"))
    n = np.array(C.header.get_zooms()[:3], float); lo, hi = np.array([152, 162, 96]), np.array([335, 341, 326]); c = tuple(map(slice, lo, hi))
    h, l = np.asarray(C.dataobj[c]).astype(np.float32), np.asarray(L.dataobj[c]).astype(np.uint8)
    label = (l > 0) & (l != 255); bone = label | (nd.gaussian_filter(h, 0.6) > 200)
    ring = nd.binary_dilation(bone, iterations=1); soft = ~ring | (~bone & (h < 40))            # voxels that touch bone are left out
    g = lambda a: nd.gaussian_filter(a.astype(np.float32), 1.1)
    D = g(soft); V = g(np.clip(h, -180, 150) * soft) / np.maximum(D, 1e-3); V[bone | (D < .12)] = np.nan
    edt = lambda m: nd.distance_transform_edt(~m, sampling=n).astype(np.float32)
    return dict(h=h, l=l, n=n, lo=lo, V=V, db=edt(bone), dl=edt(label))


def trace(key, jitter=None):
    V, db, n, lo = G["V"], G["db"], G["n"], G["lo"]
    ax = 2 if key[:2] == "S1" else 0; oth = [i for i in range(3) if i != ax]; mmp = n[oth]
    s = np.array(SEED[key], float); s = s[np.argsort(s[:, ax])]
    if jitter is not None:
        r = np.random.default_rng(jitter); s[:, oth] += r.normal(0, 0.8, 2) + r.normal(0, 0.8, (len(s), 2))
    k = np.arange(int(np.ceil(s[0, ax] / n[ax] - lo[ax])), int(np.floor(s[-1, ax] / n[ax] - lo[ax])) + 1); mm = (k + lo[ax]) * n[ax]
    pri = np.stack([np.interp(mm, s[:, ax], s[:, j]) for j in oth], 1)
    u, v = np.meshgrid(*[np.arange(-6, 7)] * 2, indexing="ij"); rad = np.hypot(u * mmp[0], v * mmp[1])
    core, ring = rad <= 1.7, (rad >= 2.6) & (rad <= 4.2)
    F = []
    for t, p in zip(k, pri):
        sl, dd, f = np.take(V, t, ax), np.take(db, t, ax), {}
        c = [int(round(p[i] / n[j] - lo[j])) for i, j in enumerate(oth)]
        A, B = np.meshgrid(np.arange(c[0] - 8, c[0] + 9), np.arange(c[1] - 8, c[1] + 9), indexing="ij")
        M = np.hypot((A + lo[oth[0]]) * mmp[0] - p[0], (B + lo[oth[1]]) * mmp[1] - p[1])
        for far, gap in ((3.5, 1.3), (5.5, 1.0), (5.5, 0.5)):                                    # widen only when bone leaves no choice
            if f:
                break
            for a, b, m in zip(*(q[(M <= far) & (dd[A, B] >= gap)] for q in (A, B, M))):
                P = sl[a - 6:a + 7, b - 6:b + 7]; cv, rv = P[core], P[ring]; cv, rv = cv[np.isfinite(cv)], rv[np.isfinite(rv)]
                if len(cv) < 5 or len(rv) < 6:
                    continue
                hu, fat = cv.mean(), np.percentile(rv, 20)
                con = np.clip(hu - np.median(np.minimum(rv, hu + 20)), -20, 60)                 # brighter than what is around it
                f[int(a), int(b)] = (con - 1.5 * max(0, hu - 50) - .7 * max(0, np.percentile(cv, 85) - 85)       # ligament and disc are brighter
                           - max(0, -5 - hu) - 9 * max(0, m - .8) ** 2, hu, fat)
        F.append(f)
    slope, best = np.diff(pri, axis=0), [{q: (x[0], None) for q, x in F[0].items()}]
    for i in range(1, len(F)):                                                                   # smooth path: dynamic programming
        Q = list(best[-1]); A, S, g = np.array(Q, float) * mmp, np.array([best[-1][q][0] for q in Q]), {}
        for q, x in F[i].items():
            e = S - 14 * ((np.array(q) * mmp - A - slope[i - 1]) ** 2).sum(1); j = int(np.argmax(e)); g[q] = (e[j] + x[0], Q[j])
        best.append(g)
    path = [max(best[-1], key=lambda q: best[-1][q][0])]
    for i in range(len(F) - 1, 0, -1):
        path.append(best[i][path[-1]][1])
    path = path[::-1]; P = np.zeros((len(k), 3)); P[:, ax] = mm
    for j in (0, 1):
        P[:, oth[j]] = nd.gaussian_filter1d((np.array([q[j] for q in path]) + lo[oth[j]]) * mmp[j], 1.5, mode="nearest")
    hu, fat = (np.array([F[i][q][z] for i, q in enumerate(path)]) for z in (1, 2))
    o = slice(None, None, -1) if P[0, 2] < P[-1, 2] else slice(None)                             # from the sac outward
    return P[o], hu[o], fat[o]


def job(a):
    return trace(*a)


def at(vol, p, order=1):
    return nd.map_coordinates(vol, (np.atleast_2d(p) / G["n"] - G["lo"]).T, order=order, mode="nearest")


def ganglion(key, P):
    """L3-L5: under the middle of the pedicle. S1: the widest spot of the root above its foramen (z 132-148 mm)."""
    if key[:2] == "S1":
        V = np.nan_to_num(G["V"], nan=-200); best = []
        g = np.stack(np.meshgrid(np.arange(-3.5, 3.6, .5), np.arange(-3.5, 3.6, .5), indexing="ij"), -1).reshape(-1, 2)
        for i, p in enumerate(P):
            if 132 <= p[2] <= 148:
                best.append(((at(V, np.c_[p[0] + g[:, 0], p[1] + g[:, 1], np.full(len(g), p[2])]) > -25).sum() * .25, i))
        a, i = max(best); return i, a
    m = G["l"] == LV[key[:2]]; j = slice(*(int(round(v / G["n"][1] - G["lo"][1])) for v in (P[:, 1].min() - 2, P[:, 1].min() + 6)))
    zt = int(round((P[len(P) // 2, 2] + 12) / G["n"][2] - G["lo"][2]))                          # a level through the pedicle
    x = (np.nonzero(m[:, j, zt].mean(1) > .6)[0] + G["lo"][0]) * G["n"][0]; x = x[(x < MID - 6) if key[2] == "L" else (x > MID + 6)]
    x = x[np.abs(x - MID) < 26]; c = (x.min() + x.max()) / 2
    return int(np.argmin(np.abs(P[:, 0] - c))), None


def main():
    keys = list(SEED); reps = 16
    with Pool(4) as pool:
        out = pool.map(job, [(k, None) for k in keys] + [(k, r) for k in keys for r in range(reps)], chunksize=4)
    res = {}
    for i, key in enumerate(keys):
        P, hu, fat = out[i]; J = np.stack([o[0] for o in out[len(keys) + i * reps: len(keys) + (i + 1) * reps]])
        sd = np.sqrt(((J - J.mean(0)) ** 2).sum(2).mean(0))
        vis = nd.median_filter(((hu - fat >= 30) & (fat < -20) & (hu > -30) & (hu < 60) & (sd < 1.5)).astype(int), 5, mode="nearest") > 0
        gi, area = ganglion(key, P)
        cum = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; T = TAIL.get(key, [])
        ix = sorted({int(np.argmin(np.abs(cum - t))) for t in np.linspace(0, cum[-1], 10 if T else 11)})
        ix[int(np.argmin([abs(a - gi) for a in ix]))] = gi                                       # the ganglion centre is one of the points
        pts = [list(P[a]) for a in ix] + [list(map(float, t)) for t in T]; src = ["traced" if vis[a] else "guessed" for a in ix] + ["guessed"] * len(T)
        pp = np.array(pts); c2 = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pp, axis=0), axis=1))]; t = np.arange(0, c2[-1], .5)
        fine = np.stack([np.interp(t, c2, pp[:, j]) for j in range(3)], 1); inb = (at((G["dl"] == 0).astype(np.float32), fine) > .5).sum()
        res[key] = dict(pts=(pp - SHIFT).round(1).tolist(), source=src, ganglion=ix.index(gi), ganglion_hu=round(float(hu[gi])), fat_hu=round(float(fat[gi])),
                        repeat_sd_mm=round(float(sd.mean()), 1), _P=P, _vis=vis, _pts=pp)
        print("%s %2d points, %2d traced | seen %3d%% of path | repeat SD %.1f mm (worst %.1f) | nearest bone %.1f mm, points in bone %d | ganglion x %+.0f z %.0f: %d HU, fat %d%s"
              % (key, len(pts), src.count("traced"), vis.mean() * 100, sd.mean(), sd.max(), at(G["dl"], pp).min(), inb, P[gi][0] - MID, P[gi][2], hu[gi], fat[gi], "" if area is None else ", area %.0f mm2" % area))
    js = {k: {a: b for a, b in v.items() if a[0] != "_"} for k, v in res.items()}
    json.dump({"frame": "mesh mm = canonical CT mm - (0, 49.5, 0)", "status": "new trace: show docs/new-ct-nerves.png to the surgeon again", "roots": js}, open(os.path.join(HERE, "roots_traced.json"), "w"), indent=0)
    sheet(res)


def sheet(res):
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    from matplotlib.patches import Ellipse
    n, lo, sh = G["n"], G["lo"], G["V"].shape; b = np.clip(nd.gaussian_filter(G["h"], .5), 130, 900) * .1 + 112
    I = np.where(np.isfinite(G["V"]), G["V"], b); offs = [10, 14, 18, 22, 28]
    e = [(lo[1] - .5) * n[1], (lo[1] + sh[1] - .5) * n[1], (lo[2] - .5) * n[2], (lo[2] + sh[2] - .5) * n[2]]
    col = {"L3": "#ffd400", "L4": "#00e5ff", "L5": "#ff7ad9", "S1": "#7dff5a"}
    fig, axs = plt.subplots(2, 5, figsize=(16.5, 16.2), facecolor="white")
    for r, sd in enumerate("LR"):
        for c, o in enumerate(offs):
            x = MID + (-o if sd == "L" else o); a = axs[r, c]
            a.imshow(I[int(round(x / n[0] - lo[0]))].T, origin="lower", extent=e, cmap="gray", vmin=-125, vmax=125, interpolation="bicubic")
            for lv in col:
                q = res[lv + sd]; P, vis = q["_P"], q["_vis"]
                if len(q["_pts"]) > len(P) or lv == "L3":                                         # add the guessed tail
                    t = np.array([P[-1]] + [list(p) for p in TAIL.get(lv + sd, [])]); w = np.linspace(0, len(t) - 1, 40)
                    P = np.r_[P, np.stack([np.interp(w, range(len(t)), t[:, j]) for j in range(3)], 1)]; vis = np.r_[vis, np.zeros(40, bool)]
                i = int(np.argmin(np.abs(P[:, 0] - x)))
                if abs(P[i, 0] - x) > .8:
                    continue
                a.add_patch(Ellipse((P[i, 1], P[i, 2]), 7, 7, fill=False, ec=col[lv], lw=1.6, ls="-" if vis[i] else (0, (2, 1.6))))
                a.text(P[i, 1] - 4.2, P[i, 2] + 3.2, lv, color=col[lv], fontsize=13, weight="bold", ha="left", va="bottom")
            a.set_xlim(204, 142); a.set_ylim(110, 244); a.set_xticks([]); a.set_yticks([])        # front of the patient is on the left
            a.set_title(f"{'LEFT' if sd == 'L' else 'RIGHT'}, {o} mm from midline", fontsize=13)
            a.plot([199, 189], [113.5] * 2, color="w", lw=3); a.text(194, 115, "10 mm", color="w", ha="center", fontsize=10)
    fig.suptitle("Traced nerves on the new CT (sagittal slices, front of the patient on the left)\nSolid ring = nerve seen on the CT.   Dashed ring = guessed (no clear fat around it)", fontsize=17, y=.992)
    fig.text(.5, .004, "CT: CTSpinoPelvic1K case 0104 / TCIA CT COLONOGRAPHY, CC BY-NC-SA 4.0. Not for clinical use.", ha="center", fontsize=10)
    fig.subplots_adjust(left=.005, right=.995, bottom=.022, top=.93, wspace=.02, hspace=.035); fig.savefig(os.path.join(ROOT, "docs", "new-ct-nerves.png"), dpi=125)


G = load()
if __name__ == "__main__":
    main()
