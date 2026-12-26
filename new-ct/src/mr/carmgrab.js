// MR: hold the C-arm model with the C-arm controller's grip and move it (SPEC.md section 11, session 5).
//  - detector or tube held: the C swings round the isocentre (oblique, tilt; same limits as the stick).
//  - the C held: the C-arm slides in the plane of the picture (as trigger + stick).
// All moves go through the normal C-arm controls (ctx.moveCArm, ctx.panCArm), so the X-ray and the setup coach follow.
import * as THREE from 'three';
import * as C from './config.js';

const DEG = 180 / Math.PI;
const wrap = (a) => ((a + 540) % 360) - 180;   // to -180..180

/** Inverse of CArm.dir(): the angles (degrees) that point the detector along u. Of the two solutions, the one with its tilt
 *  nearer to nearTilt. side = how far u is from the spine axis turn (0..1): near 0 (lateral) the tilt cannot be read from u. */
export function beamAngles(u, nearTilt) {
  let r = Math.hypot(u.x, u.y), tilt = Math.atan2(-u.x, u.y) * DEG;
  const side = r / (u.length() || 1);
  if (Math.abs(wrap(tilt - nearTilt)) > 90) { r = -r; tilt = wrap(tilt + 180); }   // swung past the lateral
  return { obl: Math.atan2(u.z, r) * DEG, tilt, side };
}

export class CarmGrab {
  constructor(mr) {
    this.mr = mr;
    this.held = null;     // { c: controller, part: 'detector' | 'tube' | 'c', at: held point in the controller frame, last, obl, tilt }
    this.ray = new THREE.Raycaster();
    this.ray.far = C.CARM_GRAB_REACH_M;
    this.parts = mr.carmModel.children.filter((m) => m.name);
  }

  /** The part of the C-arm this controller points at (or touches), or null. */
  hit(c) {
    if (!this.mr.carmModel.visible) return null;
    const r = this.ray.ray;
    r.direction.set(0, 0, -1).transformDirection(c.matrixWorld);
    r.origin.setFromMatrixPosition(c.matrixWorld).addScaledVector(r.direction, -C.CARM_GRAB_BACK_M);   // also when the hand is on it
    return this.ray.intersectObjects(this.parts, false)[0] || null;
  }

  /** Grip pressed. maxDist = distance to the C-arm screen on the same ray: the nearer one is taken. */
  start(c, maxDist) {
    const h = this.hit(c), carm = this.mr.ctx.carm;
    if (!h || h.distance - C.CARM_GRAB_BACK_M > maxDist) return false;
    this.held = { c, part: h.object.name, at: c.worldToLocal(h.point.clone()), obl: carm.obl, tilt: carm.tilt };
    this.held.last = this.point();
    return true;
  }

  /** The held point now, in the sim world. */
  point() { return this.mr.simRoot.worldToLocal(this.held.c.localToWorld(this.held.at.clone())); }

  /** Every frame. Returns true while the C-arm is held. */
  update(gripOn) {
    const g = this.held;
    if (!g) return false;
    if (!gripOn) { this.held = null; return false; }
    const { ctx } = this.mr, { carm } = ctx, p = this.point();
    if (g.part === 'c') {
      const d = p.clone().sub(g.last), f = carm.frame();
      ctx.panCArm(d.dot(f.detU.normalize()) * (carm.flip ? -1 : 1), d.dot(f.detV.normalize()));
    } else {
      const s = g.part === 'tube' ? -1 : 1;
      const [a, b] = [p, g.last].map((q) => beamAngles(q.clone().sub(carm.iso).multiplyScalar(s), g.tilt));
      g.obl += wrap(a.obl - b.obl);     // g.obl, g.tilt run on past the limits, so the C stays with the hand on the way back
      if (Math.min(a.side, b.side) > C.CARM_GRAB_TILT_MIN_SIDE) g.tilt += wrap(a.tilt - b.tilt);
      ctx.moveCArm(g.obl - carm.obl, g.tilt - carm.tilt);
    }
    g.last = p;
    return true;
  }
}
