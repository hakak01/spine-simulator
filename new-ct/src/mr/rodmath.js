// Rod (needle) maths for MR: plain JS, no three.js, so Node can test it (tests/mr/rodmath.test.mjs).
//  - kneeRods: read the knee app's rod calibrations (localStorage 'knee-mr-settings-v1', read only) for each controller
//  - tipCheck: tip in the dent, rock 3 s, how far is the tip from the saved one?
//  - rodPastFrontMM: rod length from the controller front to the tip
// A pose sample is { R: [9] rotation grip -> room, row-major, t: [3] grip position in room (m) } (as calibmath.js).
import { eigSym3, swingDegFromMean } from './calibmath.js';
import { GRIP_TO_FRONT_M, ROD_AXIS_MIN_FORWARD, TIP_CHECK_MIN_SAMPLES, TIP_CHECK_MIN_SWING_DEG, TIP_CHECK_MAX_SHIFT_MM } from './config.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a) => scale(a, 1 / (norm(a) || 1));
const mulMV = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
const mulMtV = (M, v) => [M[0] * v[0] + M[3] * v[1] + M[6] * v[2], M[1] * v[0] + M[4] * v[1] + M[7] * v[2], M[2] * v[0] + M[5] * v[1] + M[8] * v[2]];
const vec3 = (a) => Array.isArray(a) && a.length === 3 && a.every((x) => typeof x === 'number' && isFinite(x));
const r6 = (a) => a.map((x) => +x.toFixed(6));

// ---------- the knee app's probe fine adjust (copied from Kn33-arthos js/probemath.js) ----------
/** Turn vector v about the grip X axis (tilt, + = shaft goes up) then about Y (turn, + = shaft goes right). */
export function tiltTurn(v, tiltDeg, turnDeg) {
  const a = tiltDeg * Math.PI / 180, b = -turnDeg * Math.PI / 180;
  const y = v[1] * Math.cos(a) - v[2] * Math.sin(a), z = v[1] * Math.sin(a) + v[2] * Math.cos(a);
  return [v[0] * Math.cos(b) + z * Math.sin(b), y, -v[0] * Math.sin(b) + z * Math.cos(b)];
}

/** Probe tip and shaft direction with the knee app's fine adjust (adjMM, adjDeg) applied. */
export function effective(p) {
  const tip = p.tipM.map((x, i) => x + p.adjMM[i] / 1000);
  const d0 = p.hasAxis ? unit(p.axis) : Math.hypot(...p.tipM) < 1e-6 ? [0, 0, -1] : unit(p.tipM);
  return { tip, axis: unit(tiltTurn(d0, p.adjDeg[0], p.adjDeg[1])), lenM: p.hasAxis ? p.lenM : Math.max(0.05, Math.hypot(...p.tipM)) };
}

// ---------- import from the knee app ----------
function rodOut(tip, axis, hasAxis, c, what) {
  return {
    hasTip: true, tipM: r6(tip), hasAxis: !!hasAxis, axis: r6(unit(axis)),
    tipRmsMM: +c.tipRmsMM || 0, swingDeg: +c.swingDeg || 0, tipSamples: +c.tipSamples || 0,
    axisErrDeg: hasAxis ? +c.axisErrDeg || 0 : 0, twistDeg: hasAxis ? +c.twistDeg || 0 : 0, offAxisMM: hasAxis ? +c.offAxisMM || 0 : 0,
    date: `${what}${c.date ? `, ${c.date}` : ''}`, source: 'knee app',
  };
}

/** The knee app's scope rod (settings.calib), or null if its tip is not calibrated. */
export function rodFromScope(c) {
  if (!c || !c.hasTip || !vec3(c.tipM)) return null;
  const hasAxis = !!c.hasAxis && vec3(c.axis) && norm(c.axis) > 0.5;
  const axis = hasAxis ? c.axis : norm(c.tipM) > 1e-6 ? c.tipM : [0, 0, -1];
  return rodOut(c.tipM, axis, hasAxis, c, 'knee app scope rod');
}

/** The knee app's probe rod (settings.probe) with its fine adjust, or null if its tip is not calibrated. */
export function rodFromProbe(p) {
  if (!p || !p.hasTip || !vec3(p.tipM)) return null;
  const q = { ...p, adjMM: vec3(p.adjMM) ? p.adjMM : [0, 0, 0],
    adjDeg: Array.isArray(p.adjDeg) && p.adjDeg.length === 2 ? p.adjDeg.map((x) => +x || 0) : [0, 0],
    hasAxis: !!p.hasAxis && vec3(p.axis) && norm(p.axis) > 0.5 };
  const e = effective(q);
  return rodOut(e.tip, e.axis, q.hasAxis, p, 'knee app probe rod');
}

/**
 * Rods of the two controllers from the knee app's settings object.
 * settings.calib = the RIGHT controller's rod, settings.probe = the LEFT one; settings.hands.swap = true swaps them
 * (Kn33-arthos js/hands.js). Returns { right: ROD | null, left: ROD | null, swap }.
 */
export function kneeRods(knee) {
  if (!knee || typeof knee !== 'object') return { right: null, left: null, swap: false };
  const swap = !!(knee.hands && knee.hands.swap);
  const scope = rodFromScope(knee.calib), probe = rodFromProbe(knee.probe);
  return swap ? { right: probe, left: scope, swap } : { right: scope, left: probe, swap };
}

// ---------- rod length past the controller ----------
/**
 * Rod length (mm) from the controller front to the tip, measured along the rod. The grip frame's -Z points along
 * the handle to the controller front (WebXR gripSpace); the front is GRIP_TO_FRONT_M ahead of the grip point.
 */
export function rodPastFrontMM(rod) {
  if (!rod || !rod.hasTip) return 0;
  const tip = rod.tipM, axis = unit(rod.hasAxis ? rod.axis : norm(tip) > 1e-6 ? tip : [0, 0, -1]);
  const ahead = -tip[2] - GRIP_TO_FRONT_M;                 // how far the tip is in front of the front plane
  const fwd = -axis[2];                                    // rod direction's forward part
  const len = fwd >= ROD_AXIS_MIN_FORWARD ? ahead / fwd : norm(tip) - GRIP_TO_FRONT_M;
  return Math.max(0, len * 1000);
}

// ---------- tip check ----------
/** Least-squares pivot (same method as calibmath.js pivotOnce): tip (grip frame), pivot (room), residuals (m). */
export function pivotLSQ(samples) {
  const n = samples.length, Rm = new Array(9).fill(0);
  let tm = [0, 0, 0], rt = [0, 0, 0];
  for (const s of samples) { for (let k = 0; k < 9; k++) Rm[k] += s.R[k] / n; tm = add(tm, scale(s.t, 1 / n)); rt = add(rt, scale(mulMtV(s.R, s.t), 1 / n)); }
  const M = new Array(9);                                  // I − R̄ᵀR̄
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += Rm[k * 3 + i] * Rm[k * 3 + j];
    M[i * 3 + j] = (i === j ? 1 : 0) - s;
  }
  const b = scale(sub(rt, mulMtV(Rm, tm)), -1);
  let tip = [0, 0, 0];
  for (const e of eigSym3(M)) tip = add(tip, scale(e.vector, dot(e.vector, b) / Math.max(e.value, 1e-12)));
  const pivot = add(mulMV(Rm, tip), tm);
  const res = samples.map((s) => norm(sub(add(mulMV(s.R, tip), s.t), pivot)));
  return { tip, pivot, res, Rm };
}

export const TIP_CHECK = { minSamples: TIP_CHECK_MIN_SAMPLES, minSwingDeg: TIP_CHECK_MIN_SWING_DEG, maxShiftMM: TIP_CHECK_MAX_SHIFT_MM };

/**
 * Tip check: the real tip rests in the dent while the controller rocks for about 3 s.
 * shiftMM = distance between the tip found now (pivot) and the saved tip (grip frame).
 * wanderMM = how far the saved tip moved in the room while rocking (0 if the saved tip is right).
 * Returns { ok, reason, pass, shiftMM, wanderMM, rmsMM, swingDeg, n, tip }.
 */
export function tipCheck(samples, savedTip) {
  const L = TIP_CHECK, n = samples.length;
  if (!vec3(savedTip)) return { ok: false, reason: 'No saved tip. Calibrate the rod first.', n };
  if (n < L.minSamples) return { ok: false, reason: `Too few samples (${n}). Keep the controller in view and rock for 3 s.`, n };
  const Rm = new Array(9).fill(0);
  for (const s of samples) for (let k = 0; k < 9; k++) Rm[k] += s.R[k] / n;
  const swingDeg = swingDegFromMean(Rm);
  if (swingDeg < L.minSwingDeg) return { ok: false, reason: `Rock more: ${swingDeg.toFixed(0)}°, need at least ${L.minSwingDeg}°.`, n, swingDeg };
  const r = pivotLSQ(samples);
  const rmsMM = Math.sqrt(r.res.reduce((s, x) => s + x * x, 0) / n) * 1000;
  const shiftMM = norm(sub(r.tip, savedTip)) * 1000;
  const pts = samples.map((s) => add(mulMV(s.R, savedTip), s.t));
  const c = scale(pts.reduce(add, [0, 0, 0]), 1 / n);
  const wanderMM = Math.max(...pts.map((p) => norm(sub(p, c)))) * 1000;
  return { ok: true, reason: '', pass: shiftMM <= L.maxShiftMM, shiftMM, wanderMM, rmsMM, swingDeg, n, tip: r.tip };
}
