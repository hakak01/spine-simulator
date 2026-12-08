// Tests for src/mr/rodmath.js: knee app import, rod length past the controller, tip check.
// Run: node tests/mr/rodmath.test.mjs
const M = await import(process.argv[2] || new URL('../../src/mr/rodmath.js', import.meta.url));
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const near = (a, b, tol) => a.every((x, i) => Math.abs(x - b[i]) <= tol);
let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const unit = (a) => { const n = Math.hypot(...a); return a.map((x) => x / n); };
function rot(ax, ang) { const [x, y, z] = unit(ax), c = Math.cos(ang), s = Math.sin(ang), C = 1 - c;
  return [c + x*x*C, x*y*C - z*s, x*z*C + y*s, y*x*C + z*s, c + y*y*C, y*z*C - x*s, z*x*C - y*s, z*y*C + x*s, c + z*z*C]; }
const mul = (A, B) => { const r = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += A[i*3+k]*B[k*3+j]; r.push(s); } return r; };
const mv = (A, v) => [0, 1, 2].map((i) => A[i*3]*v[0] + A[i*3+1]*v[1] + A[i*3+2]*v[2]);

// ---------- knee app import ----------
const scope = { hasTip: true, tipM: [0.01, -0.02, -0.17], hasAxis: true, axis: unit([0.05, -0.1, -1]), tipRmsMM: 0.8, swingDeg: 30, tipSamples: 700,
  axisErrDeg: 0.4, twistDeg: 150, offAxisMM: 0.5, date: '1 Dec 2026' };
const probe = { hasTip: true, tipM: [-0.01, -0.03, -0.16], hasAxis: true, axis: unit([-0.05, -0.15, -1]), adjMM: [1, 0, -2], adjDeg: [0, 0],
  tipRmsMM: 1.1, swingDeg: 25, tipSamples: 650, axisErrDeg: 0.7, twistDeg: 120, offAxisMM: 0.6, date: '2 Dec 2026', lenM: 0.16 };
let r = M.kneeRods({ calib: scope, probe, hands: { swap: false } });
ok(r.right && r.right.source === 'knee app' && near(r.right.tipM, scope.tipM, 1e-6), 'knee import: right controller = settings.calib (scope rod)');
ok(r.left && near(r.left.tipM, [-0.009, -0.03, -0.162], 1e-6), 'knee import: left controller = settings.probe, fine adjust (adjMM) applied');
ok(r.right.hasAxis && near(r.right.axis, scope.axis, 1e-6) && Math.abs(Math.hypot(...r.left.axis) - 1) < 1e-6, 'knee import: axes copied as unit vectors');
r = M.kneeRods({ calib: scope, probe, hands: { swap: true } });
ok(r.swap && near(r.left.tipM, scope.tipM, 1e-6) && near(r.right.tipM, [-0.009, -0.03, -0.162], 1e-6), 'knee import: hands.swap = true swaps the controllers');
r = M.kneeRods({ calib: { ...scope, hasTip: false }, probe: { ...probe, hasAxis: false } });
ok(r.right === null, 'knee import: uncalibrated rod is skipped');
ok(r.left && !r.left.hasAxis, 'knee import: rod without axis is marked hasAxis = false');
const turned = M.rodFromProbe({ ...probe, adjMM: [0, 0, 0], adjDeg: [5, 0] });
const angle = Math.acos(turned.axis.reduce((s, x, i) => s + x * probe.axis[i], 0)) * 180 / Math.PI;
ok(Math.abs(angle - 5) < 0.01, `knee import: probe adjDeg tilt applied (${angle.toFixed(2)}°)`);
ok(M.kneeRods(null).right === null && M.kneeRods({}).left === null, 'knee import: no knee settings -> nothing');

// ---------- rod length past the controller ----------
ok(Math.abs(M.rodPastFrontMM({ hasTip: true, tipM: [0, 0, -0.165], hasAxis: true, axis: [0, 0, -1] }) - 120) < 1e-6, 'rod length: straight rod 165 mm from grip = 120 mm past the front');
const a20 = [Math.sin(20 * Math.PI / 180), 0, -Math.cos(20 * Math.PI / 180)];
const len20 = M.rodPastFrontMM({ hasTip: true, tipM: [0.02, 0, -0.165], hasAxis: true, axis: a20 });
ok(Math.abs(len20 - 120 / Math.cos(20 * Math.PI / 180)) < 1e-6, `rod length: oblique rod measured along the rod (${len20.toFixed(1)} mm)`);
ok(M.rodPastFrontMM({ hasTip: false, tipM: [0, 0, -0.2] }) === 0, 'rod length: no tip -> 0');

// ---------- tip check ----------
const tipTrue = [0.02, -0.04, -0.16], dent = [0.1, 0.85, -0.3], base = rot([0.2, 1, 0.1], 0.6);
function rock(coneDeg, noiseMM, n = 216) {   // 3 s at 72 Hz
  const out = [];
  for (let i = 0; i < n; i++) {
    const ph = 2 * Math.PI * i / 72;           // one rock per second
    const R = mul(rot([Math.cos(ph), Math.sin(ph), 0], coneDeg * Math.PI / 180), base);
    const t = dent.map((p, k) => p - mv(R, tipTrue)[k] + gauss() * noiseMM / 1000);
    out.push({ R, t });
  }
  return out;
}
let c = M.tipCheck(rock(15, 0.3), tipTrue);
console.log(`  saved tip right: shift ${c.shiftMM.toFixed(2)} mm, wander ${c.wanderMM.toFixed(2)} mm, swing ${c.swingDeg.toFixed(1)}°, n ${c.n}`);
ok(c.ok && c.pass && c.shiftMM < 1, 'tip check: right saved tip passes (shift under 1 mm)');
const slipped = tipTrue.map((x, i) => x + unit(tipTrue)[i] * -0.005);   // rod slid 5 mm back in its clamp
c = M.tipCheck(rock(15, 0.3), slipped);
console.log(`  saved tip 5 mm off: shift ${c.shiftMM.toFixed(2)} mm, wander ${c.wanderMM.toFixed(2)} mm`);
ok(c.ok && !c.pass && Math.abs(c.shiftMM - 5) < 1, 'tip check: 5 mm slip found and fails (> 3 mm)');
c = M.tipCheck(rock(4, 0.3), tipTrue);
ok(!c.ok && /Rock more/.test(c.reason), 'tip check: too small a rock is refused');
c = M.tipCheck(rock(15, 0.3, 40), tipTrue);
ok(!c.ok && /Too few/.test(c.reason), 'tip check: too few samples refused');
ok(!M.tipCheck(rock(15, 0.3), null).ok, 'tip check: no saved tip refused');
