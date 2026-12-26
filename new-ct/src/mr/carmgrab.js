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
    this.mats = [...new Set(mr.carmModel.children.filter((m) => m.material.isMeshStandardMaterial).map((m) => m.material))];
    this.eye = new THREE.Raycaster();
    this.clear = 0; this.wait = 0; this.away = 0;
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

  /** Every frame: no C-arm model while the needle is at the patient (only while he holds it); else see-through while it hides the needle
   *  or the X-ray picture from the eyes (head: room position). */
  fade(head, dt) {
    const { needle, xr, carmModel } = this.mr, { hubG, tip } = needle.model.userData;
    this.clear -= dt; this.wait -= dt; this.away -= dt;
    if (needle.state === 'skin' || needle.held) this.away = C.CARM_AWAY_S;
    this.show(this.away <= 0 || !!this.held);
    if (head && carmModel.visible && this.wait <= 0) {
      this.wait = 0.1;
      const pts = needle.model.visible ? [hubG, tip].map((m) => m.getWorldPosition(new THREE.Vector3())) : [];
      const k = C.PICTURE_M * 0.45, pics = [[xr.monitor, C.MONITOR_SCREEN_Y_IN_GROUP_M]];
      if (this.mr.view2.parent) pics.push([this.mr.view2, 0]);
      for (const [m, dy] of pics) for (const [x, y] of [[0, 0], [-k, -k], [k, -k], [-k, k], [k, k]]) pts.push(m.localToWorld(new THREE.Vector3(x, y + dy, 0)));
      if (pts.some((p) => {
        this.eye.far = p.distanceTo(head);
        this.eye.set(head, p.sub(head).normalize());
        return this.eye.intersectObjects(this.parts, false).length > 0;
      })) this.clear = C.CARM_CLEAR_S;
    }
    this.setOpacity(this.clear > 0 ? C.CARM_CLEAR_OPACITY : 1);
  }

  /** The model's parts, not the model itself: a hidden C-arm can still be pointed at and held. */
  show(on) { for (const m of this.mr.carmModel.children) m.visible = on; }

  setOpacity(o) {
    for (const m of this.mats) if (m.opacity !== o) { m.opacity = o; m.transparent = o < 1; m.depthWrite = o === 1; m.needsUpdate = true; }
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
