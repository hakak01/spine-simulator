// Tests for src/mr/blockmath.js: block frame from 3 stickers, patient placement and shift, skin match, sticker check,
// and the parts copied from Kn33-arthos boxmath.js (anchor frame, Sampler; same checks as its tests/box.test.mjs).
// Run: node tests/mr/blockmath.test.mjs
const M = await import(process.argv[2] || new URL('../../src/mr/blockmath.js', import.meta.url));
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const near = (a, b, tol = 1e-6) => (Array.isArray(a) ? a.every((x, i) => Math.abs(x - b[i]) <= tol) : Math.abs(a - b) <= tol);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

// ---------- copied parts (Kn33-arthos tests/box.test.mjs) ----------
{
  const c = Math.cos(Math.PI / 6), sn = Math.sin(Math.PI / 6);
  const A = [c, 0, -sn, 0, 0, 1, 0, 0, sn, 0, c, 0, 0.3, -0.1, 0.7, 1];
  const p = [0.12, 1.03, -0.45], q = M.toAnchor(A, p), back = M.fromAnchor(A, q);
  ok(M.dist(back, p) < 1e-12, 'anchor: room -> anchor -> room gives the same point');
  ok(near(M.dist(q, [0, 0, 0]), M.dist(p, [0.3, -0.1, 0.7])), 'anchor: frame keeps distances');
  const n = [0, 0, -1], m = M.dirFromAnchor(A, M.dirToAnchor(A, n));
  ok(M.dist(m, n) < 1e-12 && near(Math.hypot(...M.dirToAnchor(A, n)), 1), 'anchor: directions turn only, unit length kept');
  const A2 = [...A]; A2[12] += 0.05;
  ok(near(M.fromAnchor(A2, q)[0] - p[0], 0.05), 'anchor: next session, anchor 5 cm away -> the saved sticker follows it');
  const sm = new M.Sampler(0.5, 0.003); sm.start(0); let res = null;
  for (let i = 0; i <= 60 && !res; i++) res = sm.add(i / 100, [1 + (i % 2) * 0.0005, 2, 3]);
  ok(res && res.ok && near(res.mean[0], 1.00025, 1e-4), 'sampler: still tip -> ok, averaged');
  sm.start(0); res = null;
  for (let i = 0; i <= 60 && !res; i++) res = sm.add(i / 100, [1 + i * 0.001, 2, 3]);
  ok(res && !res.ok, 'sampler: moving tip -> not ok');
}

// ---------- block frame ----------
// Block 40 x 30 cm on a table, top at y = 0.9. The user stands at z = +0.6 (near side = +z), head end on the user's LEFT (-x).
const p1 = [-0.2, 0.9, 0.15], p2 = [-0.2, 0.9, -0.15], p3 = [0.2, 0.9, 0.15], eye = [0, 1.6, 0.6];
let f = M.blockFrame(p1, p2, p3, eye);
ok(f.ok && near(f.n, [0, 1, 0]) && near(f.foot, [1, 0, 0]) && near(f.far, [0, 0, -1]), 'frame: up, foot (1 -> 3), far (near -> far)');
ok(near(f.centre, [0, 0.9, 0]) && near(f.lengthM, 0.4) && near(f.widthM, 0.3), 'frame: centre of the top, 40 x 30 cm');
ok(near(f.angleDeg, 90) && near(f.tiltDeg, 0) && f.warn.length === 0, 'frame: right angle, level, no warnings');
ok(f.naturalSide === 'left', 'frame: head on the user\'s left -> the user stands on the patient\'s LEFT side');
ok(M.blockFrame([0.2, 0.9, 0.15], [0.2, 0.9, -0.15], [-0.2, 0.9, 0.15], eye).naturalSide === 'right', 'frame: head on the user\'s right -> patient\'s RIGHT side');
// tilted 5° about the long side, and a 2 mm touch error
{
  const t = 5 * Math.PI / 180, tilt = (p) => [p[0], 0.9 + (p[2]) * Math.sin(t), p[2] * Math.cos(t)];
  const g = M.blockFrame(tilt(p1), tilt(p2), [0.2, 0.9 + 0.15 * Math.sin(t) + 0.002, 0.15 * Math.cos(t)], eye);
  ok(g.ok && Math.abs(g.tiltDeg - 5) < 0.5 && g.warn.length === 0, `frame: tilted top followed (${g.tiltDeg.toFixed(2)}°), no warning`);
}
let w = M.blockFrame(p1, [-0.2, 0.9, -0.05], p3, eye);
ok(w.warn.some((x) => /1-2 are only 20.0 cm/.test(x)), 'frame: warns when stickers are under 25 cm apart');
w = M.blockFrame(p1, [-0.12, 0.9, -0.15], p3, eye);
ok(w.warn.some((x) => /corner at sticker 1 is 75°/.test(x)), 'frame: warns when the corner is not 90° ± 10°');
w = M.blockFrame(p1, p2, p3, [0, 1.6, -0.6]);
ok(w.warn.some((x) => /far side/.test(x)), 'frame: warns when the user stands at the far side');
ok(!M.blockFrame(p1, [0, 0.9, 0.15], p3).ok, 'frame: stickers on one line -> not ok');

// ---------- patient placement ----------
// a fake patient in sim world: a box body (back = skin at y = 0.85 + small slope), foramen 6 cm under the skin
const target = [0.1, 0.79, -0.42];
const skinAt = (x, z) => 0.85 + 0.05 * (z - target[2]);           // the back slopes 5 mm per 10 cm to the left
const inBody = ([x, y, z]) => Math.abs(x - 0.1) < 0.4 && Math.abs(z - target[2]) < 0.2 && y <= skinAt(x, z) && y > 0.6;
const y0 = M.defaultSkinY(inBody, target);
ok(near(y0, 0.85, 2e-4), `skin over the foramen found (${y0.toFixed(4)} m)`);
let P = M.placement(f, { standSide: 'left', target, skinY: y0, shiftMM: [0, 0] });
const R = P.R, det = R[0] * (R[4] * R[8] - R[5] * R[7]) - R[1] * (R[3] * R[8] - R[5] * R[6]) + R[2] * (R[3] * R[7] - R[4] * R[6]);
ok(near(det, 1, 1e-9), 'placement: rigid (rotation, no mirror, 1:1)');
ok(near(M.dist(M.toRoom(P, [0, 0, 0]), M.toRoom(P, [0.1, 0.2, 0.3])), Math.hypot(0.1, 0.2, 0.3), 1e-12), 'placement: true size');
let T = M.toRoom(P, target);
ok(near(T[0], 0, 1e-9) && near(T[2], 0, 1e-9), 'placement: foramen under the block centre');
ok(near(T[1], 0.9 - 0.06, 1e-4), `placement: skin over the foramen on the block top, foramen ${((0.9 - T[1]) * 1000).toFixed(1)} mm under it`);
ok(P.headAt12 && near(P.head, [-1, 0, 0]) && near(P.left, [0, 0, 1]), 'placement: head at the 1-2 end, patient\'s left toward the user (stand LEFT)');
ok(near(M.toSim(P, M.toRoom(P, [0.3, 0.8, -0.2])), [0.3, 0.8, -0.2], 1e-12), 'placement: room <-> sim round trip');
const headSim = [target[0] - 0.3, target[1], target[2]];          // 30 cm toward the head
ok(M.toRoom(P, headSim)[0] < -0.29, 'placement: the head lies toward stickers 1-2');
P = M.placement(f, { standSide: 'right', target, skinY: y0, shiftMM: [0, 0] });
ok(!P.headAt12 && near(P.head, [1, 0, 0]) && near(P.left, [0, 0, -1]) && M.toRoom(P, headSim)[0] > 0.29,
  'placement: stand RIGHT -> patient turned, head at the sticker 3 end, patient\'s right toward the user');
T = M.toRoom(P, target);
ok(near(T[0], 0, 1e-9) && near(T[2], 0, 1e-9) && near(T[1], 0.84, 1e-4), 'placement: turned patient, foramen still under the centre');

// ---------- shift ----------
P = M.placement(f, { standSide: 'left', target, skinY: y0, shiftMM: [20, -20] });
T = M.toRoom(P, target);
ok(near(T, [-0.02, 0.84, -0.02], 1e-4), 'shift: 2 cm toward the head and 2 cm to the patient\'s right');
ok(near(M.shiftLimitMM(f), [160, 110], 1e-6), 'shift limit: foramen stays 4 cm inside the block edges');
ok(near(M.clampShift(f, [200, -300]), [160, -110]), 'shift: clamped to the block');

// ---------- skin match ----------
P = M.placement(f, { standSide: 'left', target, skinY: y0, shiftMM: [0, 0] });
// entry 6 cm to the patient's left of the foramen: the skin there is 3 mm higher than over the foramen -> 3 mm above the foam
const entrySim = [target[0], skinAt(target[0], target[2] + 0.06), target[2] + 0.06];
const foam = M.toRoom(P, entrySim); foam[1] = 0.9;                // the user touches the foam top there
let m = M.skinMatch(f, P, foam, y0, 0, inBody, target);
ok(m.ok && near(m.beforeMM, 3, 0.2) && near(m.liftMM, -3, 0.2), `skin match: skin was ${m.beforeMM.toFixed(1)} mm above the foam -> patient down ${(-m.liftMM).toFixed(1)} mm`);
const P2 = M.placement(f, { standSide: 'left', target, skinY: M.skinYOf(y0, m.liftMM), shiftMM: [0, 0] });
ok(near(M.toRoom(P2, entrySim)[1], 0.9, 2e-4), 'skin match: after it, the skin at that point is on the foam top');
const high = [...foam]; high[1] = 0.95;                           // 5 cm of foam on top: patient up
m = M.skinMatch(f, P, high, y0, 0, inBody, target);
ok(m.ok && near(m.liftMM, 47, 0.3) && !m.clamped, `skin match: foam 5 cm higher -> patient up ${m.liftMM.toFixed(1)} mm`);
const tooHigh = [...foam]; tooHigh[1] = 1.0;
m = M.skinMatch(f, P, tooHigh, y0, 0, inBody, target);
ok(m.ok && m.clamped && m.liftMM === 60, 'skin match: limited to ±60 mm');
m = M.skinMatch(f, P, [0, 0.9, 0.5], y0, 0, inBody, target);
ok(!m.ok && /No patient/.test(m.reason), 'skin match: no patient under the point -> refused');

// ---------- sticker check ----------
let c = M.stickerCheck(f, [p1[0] + 0.002, p1[1], p1[2] + 0.001]);
ok(c.pass && near(c.mm, Math.hypot(2, 1), 1e-9), `sticker check: ${c.mm.toFixed(2)} mm -> PASS`);
c = M.stickerCheck(f, [p1[0] + 0.004, p1[1], p1[2]]);
ok(!c.pass, 'sticker check: 4 mm -> FAIL (recalibrate)');
// a frame rebuilt from anchor-saved points is the same frame
{
  const A = [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0.5, 0.2, -0.3, 1];
  const rel = [p1, p2, p3].map((p) => M.toAnchor(A, p)), g = M.blockFrame(...rel.map((r) => M.fromAnchor(A, r)));
  ok(near(g.centre, f.centre, 1e-12) && g.naturalSide === f.naturalSide, 'anchor: block rebuilt from the anchor frame is the same');
}
ok(near(M.aboveTop(f, [0.1, 0.93, 0.05]), 0.03, 1e-12) && dot(sub(f.p3, f.p1), f.foot) > 0, 'height above the block top');
