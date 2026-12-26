// Block calibration maths (SPEC.md feature 3): plain JS, no three.js, so Node tests can import it.
// Metres. Room = WebXR local-floor (y up). Points and directions are [x, y, z] arrays.
// Sim world = the simulator's own frame: patient prone, head toward -X, back (posterior) up = +Y, patient's left = +Z.
// Placement P = { R (3x3 row-major), t }: room point = R · sim point + t (the simRoot group in three.js).
// Session 3 adds at the end: needle entry point, real depth, the needle's step toward the real depth (bone stop,
// overshoot, leaves the skin, fully in), rod tip resting on the foam.
import * as C from './config.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : [0, 0, 0]; };
const DEG = 180 / Math.PI;
export const dist = (a, b) => len(sub(a, b));

// ---------- copied from Kn33-arthos js/boxmath.js (logic unchanged) ----------
// Quest anchor (v20.2): the saved box follows the real room across MR sessions.
// M = the anchor pose as a 4×4 column-major matrix (XRRigidTransform.matrix). Points/directions into and out of the anchor frame.
/** Room point -> anchor frame (rigid inverse: Rᵀ (p − t)). */
export function toAnchor(M, p) {
  const d = [p[0] - M[12], p[1] - M[13], p[2] - M[14]];
  return [0, 1, 2].map(c => M[c * 4] * d[0] + M[c * 4 + 1] * d[1] + M[c * 4 + 2] * d[2]);
}
/** Anchor-frame point -> room (R p + t). */
export function fromAnchor(M, p) {
  return [0, 1, 2].map(r => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);
}
/** Directions: rotation only. */
export const dirToAnchor = (M, v) => toAnchor(M, [v[0] + M[12], v[1] + M[13], v[2] + M[14]]);
export const dirFromAnchor = (M, v) => fromAnchor(M, v).map((x, i) => x - M[12 + i]);

/** Averages ~0.5 s of still samples. add() returns null while sampling, then { ok, mean, spreadMM }. */
export class Sampler {
  constructor(seconds = 0.5, maxSpreadM = 0.003) { this.sec = seconds; this.max = maxSpreadM; this.reset(); }
  reset() { this.t0 = null; this.pts = []; }
  get active() { return this.t0 !== null; }
  start(t) { this.t0 = t; this.pts = []; }
  add(t, p) {
    if (this.t0 === null) return null;
    this.pts.push(p);
    if (t - this.t0 < this.sec || this.pts.length < 3) return null;
    const n = this.pts.length, mean = this.pts.reduce((a, q) => add(a, q), [0, 0, 0]).map(v => v / n);
    const spread = Math.max(...this.pts.map(q => dist(q, mean)));
    this.reset();
    return { ok: spread <= this.max, mean, spreadMM: spread * 1000 };
  }
}
// ---------- end of the copied part ----------

/**
 * Block frame from the three touched stickers (room, m): 1 = head end near corner, 2 = head end far corner,
 * 3 = foot end near corner. eye (optional) = headset position, to check that the user stands at the near side.
 * Returns { ok, reason, p1, p2, p3, centre, n (top normal, up), foot (1 -> 3), far (near -> far), lengthM, widthM,
 *   d12M, d13M, angleDeg (corner at sticker 1), tiltDeg (top vs level), naturalSide, warn: [texts] }.
 * naturalSide = the patient's side next to the user when the head is at the 1-2 end ('left' | 'right').
 */
export function blockFrame(p1, p2, p3, eye = null) {
  const a = sub(p3, p1), b = sub(p2, p1), nn = cross(a, b);
  const d12M = len(b), d13M = len(a);
  if (d12M < 0.02 || d13M < 0.02 || len(nn) < 1e-4 * d12M * d13M) {
    return { ok: false, reason: 'The three stickers are on one line (or too close): touch them again.', warn: [] };
  }
  let n = unit(nn);
  if (n[1] < 0) n = mul(n, -1);                                   // top normal points up
  const foot = unit(sub(a, mul(n, dot(a, n))));                   // along the near side, head end -> foot end
  let far = unit(cross(n, foot));
  if (dot(far, b) < 0) far = mul(far, -1);                        // across, near side -> far side
  const centre = mul(add(p2, p3), 0.5);                           // middle of the diagonal 2-3 = middle of the top
  const angleDeg = Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (d13M * d12M)))) * DEG;
  const tiltDeg = Math.acos(Math.min(1, n[1])) * DEG;
  const leftIfHead12 = cross(foot, n);                            // patient's left = foot × up (sim: X × Y = Z)
  const naturalSide = dot(leftIfHead12, far) < 0 ? 'left' : 'right';   // the near side is -far
  const cm = (m) => (m * 100).toFixed(1);
  const warn = [];
  if (d12M < C.STICKER_MIN_APART_M) warn.push(`Stickers 1-2 are only ${cm(d12M)} cm apart (need ${C.STICKER_MIN_APART_M * 100} cm or more).`);
  if (d13M < C.STICKER_MIN_APART_M) warn.push(`Stickers 1-3 are only ${cm(d13M)} cm apart (need ${C.STICKER_MIN_APART_M * 100} cm or more).`);
  if (Math.abs(angleDeg - 90) > C.STICKER_ANGLE_TOL_DEG) warn.push(`The corner at sticker 1 is ${angleDeg.toFixed(0)}° (should be 90° ± ${C.STICKER_ANGLE_TOL_DEG}°): check the sticker order.`);
  if (tiltDeg > C.BLOCK_TILT_WARN_DEG) warn.push(`The block top is tilted ${tiltDeg.toFixed(0)}°: touch the stickers on the top.`);
  if (eye && dot(sub(eye, centre), far) > 0) warn.push('You seem to stand at the far side: stickers 1 and 3 should be on your side.');
  return { ok: true, reason: '', p1: [...p1], p2: [...p2], p3: [...p3], centre, n, foot, far,
    lengthM: dot(a, foot), widthM: dot(b, far), d12M, d13M, angleDeg, tiltDeg, naturalSide, warn };
}

/** Largest shift [toward the head, toward the patient's left] (mm) that keeps the foramen inside the block edges. */
export function shiftLimitMM(frame) {
  return [Math.max(0, frame.lengthM / 2 - C.SHIFT_EDGE_MARGIN_M) * 1000, Math.max(0, frame.widthM / 2 - C.SHIFT_EDGE_MARGIN_M) * 1000];
}

/** Shift clamped to the block. */
export function clampShift(frame, shiftMM) {
  const L = shiftLimitMM(frame);
  return shiftMM.map((v, i) => Math.max(-L[i], Math.min(L[i], v)));
}

/**
 * Where the patient lies on the block. o = { standSide: 'left' | 'right' (the patient's side next to the user),
 * target: foramen (sim, m), skinY: sim height placed at the block top (m), shiftMM: [toward the head, toward the patient's left] }.
 * Prone, true 1:1 size, spine along the block's long side, back up. The head is at the sticker 1-2 end when standSide is the
 * block's naturalSide, else at the sticker 3 end (the patient is turned so the user stands on the chosen side).
 * The foramen lies under the block centre + shift; a sim point at height skinY lands on the block top.
 * Returns { R, t, headAt12, head, foot, up, left } (room directions of the patient's axes).
 */
export function placement(frame, o) {
  const headAt12 = o.standSide === frame.naturalSide;
  const foot = headAt12 ? frame.foot : mul(frame.foot, -1), up = frame.n, left = cross(foot, up), head = mul(foot, -1);
  const R = [foot[0], up[0], left[0], foot[1], up[1], left[1], foot[2], up[2], left[2]];   // columns: sim X, Y, Z in the room
  const s = o.shiftMM || [0, 0];
  const at = add(frame.centre, add(mul(head, s[0] / 1000), add(mul(left, s[1] / 1000), mul(up, o.target[1] - o.skinY))));
  return { R, t: sub(at, rmul(R, o.target)), headAt12, head, foot, up, left };
}

const rmul = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const rtmul = (R, v) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
/** Sim point -> room. */
export const toRoom = (P, p) => add(rmul(P.R, p), P.t);
/** Room point -> sim (rigid inverse). */
export const toSim = (P, p) => rtmul(P.R, sub(p, P.t));
/** Height of a room point above the block top (m). */
export const aboveTop = (frame, p) => dot(sub(p, frame.centre), frame.n);

/**
 * Top of the skin at sim (x, z): the highest y in [yLo, yHi] that is inside the body. inBody([x, y, z]) -> boolean.
 * 1 mm steps from the top, refined to 0.1 mm. null if there is no body on that vertical line.
 */
export function skinTop(inBody, x, z, yHi, yLo, step = C.SKIN_SCAN_STEP_M) {
  for (let y = yHi; y >= yLo; y -= step) {
    if (!inBody([x, y, z])) continue;
    let hi = y + step, lo = y;                                     // hi outside, lo inside
    while (hi - lo > 1e-4) { const m = (hi + lo) / 2; if (inBody([x, m, z])) lo = m; else hi = m; }
    return lo;
  }
  return null;
}

/** Sim height of the skin over the foramen: the default skinY (the skin over the foramen sits on the block top). */
export function defaultSkinY(inBody, target) {
  return skinTop(inBody, target[0], target[2], target[1] + C.SKIN_SCAN_ABOVE_M, target[1] - C.SKIN_SCAN_BELOW_M);
}

/** skinY from the default and the lift (mm, + = patient moved up). */
export const skinYOf = (skinY0, liftMM) => skinY0 - liftMM / 1000;

/**
 * "Match skin here": p = the touched foam point (room). P = the current placement, frame = the block,
 * skinY0 = default skinY, liftMM = the current lift, inBody as for skinTop, target = foramen (sim, m).
 * Moves the patient up / down so the skin at that point is exactly at p. Limit ±SKIN_MATCH_LIMIT_MM.
 * Returns { ok, reason, liftMM (new, clamped), wantMM (unclamped), clamped, beforeMM (skin above (+) / below (-) the foam
 * there before), atSim (p in sim) }.
 */
export function skinMatch(frame, P, p, skinY0, liftMM, inBody, target) {
  const q = toSim(P, p);
  const ys = skinTop(inBody, q[0], q[2], target[1] + C.SKIN_SCAN_ABOVE_M, target[1] - C.SKIN_SCAN_BELOW_M);
  if (ys === null) return { ok: false, reason: 'No patient under that point: touch the foam over the patient\'s back, at the planned entry.' };
  const h = aboveTop(frame, p), skinYcur = skinYOf(skinY0, liftMM);
  const beforeMM = (ys - skinYcur - h) * 1000;                      // skin height there minus the touched height
  const wantMM = (skinY0 - (ys - h)) * 1000, lim = C.SKIN_MATCH_LIMIT_MM;
  const newLift = Math.max(-lim, Math.min(lim, wantMM));
  return { ok: true, reason: '', liftMM: newLift, wantMM, clamped: Math.abs(wantMM) > lim, beforeMM, atSim: q };
}

/** "Check: touch sticker 1": distance (mm) from the saved sticker 1, and PASS (≤ STICKER_CHECK_PASS_MM). */
export function stickerCheck(frame, p) {
  const mm = dist(p, frame.p1) * 1000;
  return { mm, pass: mm <= C.STICKER_CHECK_PASS_MM };
}

// ---------- the rod drives the needle (session 3, SPEC.md feature 4) ----------
// Used in sim world (metres, arrays) by src/mr/rodneedle.js; here only numbers, so Node can test them.

/**
 * Where the rod crosses the skin: search back from the tip along -dir until the point is out of the body, then refine.
 * inBody([x, y, z]) -> boolean. Returns { point, insideMM (tip distance inside the skin, along the rod) } or null
 * (tip not in the body, or no surface within maxMM).
 */
export function entryPoint(inBody, tip, dir, maxMM = C.ENTRY_SCAN_MAX_MM) {
  if (!inBody(tip)) return null;
  const at = (s) => [tip[0] - dir[0] * s, tip[1] - dir[1] * s, tip[2] - dir[2] * s];
  const step = 0.0005;
  let lo = 0, hi = null;                                         // lo: inside, hi: outside (distance back from the tip, m)
  for (let s = step; s <= maxMM / 1000; s += step) { if (inBody(at(s))) lo = s; else { hi = s; break; } }
  if (hi === null) return null;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (inBody(at(m))) lo = m; else hi = m; }
  return { point: at(lo), insideMM: lo * 1000 };
}

/**
 * May the rod make a new needle now? A needle enters only through the skin (session 4): the rod tip must have been seen
 * outside the virtual skin, or on it (less than ENTRY_MIN_MM inside), since the last removal or patient move. So a rod
 * left in the foam after a shift or REMOVE NEEDLE makes no needle the user did not push in.
 * s = { armed (seen outside since the last removal), tipIn (tip in the body), insideMM (tip inside the skin along the
 * rod, from entryPoint; null = no skin surface found) }.
 * Returns { armed (new value), enter (make the needle now), waitOut (tip in, no needle: "pull the rod back out") }.
 */
export function entryGate(s) {
  const deep = s.tipIn && s.insideMM !== null && s.insideMM >= C.ENTRY_MIN_MM;
  const armed = s.armed || !s.tipIn || (s.insideMM !== null && s.insideMM < C.ENTRY_MIN_MM);
  const enter = armed && deep;
  return { armed, enter, waitOut: s.tipIn && !enter && !(s.insideMM !== null && s.insideMM < C.ENTRY_MIN_MM) };
}

/** How far the real tip is past the entry point E along the track direction dir (mm; negative = back outside). */
export const realDepthMM = (E, dir, tip) => dot(sub(tip, E), dir) * 1000;

/**
 * Tip stuck to the skin (new-ct/): the depth asked for (mm). mode 'in' (trigger): in by itself, never back. 'back' (grip): out with the
 * hand, never deeper. '' (no button): it stays. startMM = depth when the button went down, travelMM = since then: the way the
 * trigger has pushed ('in', see pushSpeed), or the hand movement along the track ('back').
 */
export function handDepthMM(mode, depthMM, startMM, travelMM) {
  const want = Math.max(0, startMM + travelMM);
  return mode === 'in' ? Math.max(depthMM, want) : mode === 'back' ? Math.min(depthMM, want) : depthMM;
}

/** Trigger value 0..1 -> how fast the needle goes in (mm/s): fine control with a light press. */
export function pushSpeed(value) {
  const [lo, hi] = C.PUSH_MM_PER_S, v = Math.max(0, Math.min(1, value));
  return lo + (hi - lo) * v * v;
}

/**
 * The virtual needle's next step. s = { realMM (real tip past the entry, along the track), needleMM (virtual depth),
 * lengthMM (needle length), boneContact (the virtual needle is stopped by bone) }.
 * Returns { action: 'leave' | 'move' | 'hold', moveMM (+ push, - pull, for 'move'), overshootMM (real - needle depth, signed),
 *   warn (pushing through bone: stopped by bone and overshoot over the limit), full (real depth over the needle length) }.
 *  - leave: the real tip is more than LEAVE_SKIN_MM back out of the skin.
 *  - the needle follows the real depth (0 .. needle length) when it differs by more than the dead band (hand tremor);
 *    at a limit (skin, fully in) a half step is enough.
 *  - stopped by bone and the real tip deeper: hold (pushing through). Real tip back above the needle tip: the needle follows.
 */
export function rodStep(s) {
  const real = s.realMM, need = s.needleMM, L = s.lengthMM;
  const out = { action: 'hold', moveMM: 0, overshootMM: real - need, warn: false, full: real > L + 0.5 };
  if (real < -C.LEAVE_SKIN_MM) { out.action = 'leave'; return out; }
  const want = Math.max(0, Math.min(real, L)), delta = want - need;
  if (s.boneContact && delta > 0) { out.warn = real - need > C.OVERSHOOT_WARN_MM; return out; }
  const dead = want <= 0 || want >= L ? 0.13 : C.ROD_DEPTH_DEADBAND_MM;
  if (Math.abs(delta) > dead) { out.action = 'move'; out.moveMM = delta; }
  return out;
}

/**
 * Is the rod tip resting on the foam? tip = room point. Within REST_ON_FOAM_MM of the block top, over the block
 * (outline + REST_MARGIN_M). Returns { on, hMM (height above the block top, mm) }.
 */
export function restOnFoam(frame, tip) {
  const d = sub(tip, frame.centre), h = dot(d, frame.n) * 1000;
  const u = dot(d, frame.foot), v = dot(d, frame.far), m = C.REST_MARGIN_M;
  const over = Math.abs(u) <= frame.lengthM / 2 + m && Math.abs(v) <= frame.widthM / 2 + m;
  return { on: over && Math.abs(h) <= C.REST_ON_FOAM_MM, hMM: h };
}
