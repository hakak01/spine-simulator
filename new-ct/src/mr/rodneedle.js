// The rod drives the needle (SPEC.md feature 4), MR only. Used by src/mr/mr.js every frame.
// The real rod on the needle controller IS the needle: no tray, no grip, no stick advance.
//  - tip = the calibrated rod tip, direction = the calibrated axis, both from the One Euro smoothed grip pose
//    (calibration and touches use the raw pose, never this one);
//  - the needle enters when the real tip is 1 mm inside the virtual skin (entry point = where the rod crosses it),
//    only through the skin: after a needle is removed (patient moved, REMOVE NEEDLE, ...) the tip must first come out;
//  - the existing hand logic of src/xr.js holdNeedle feeds src/needle.js: the virtual hub is a needle length behind
//    the tip on the rod, needle.aim() gets hub -> entry (under 15 mm the rod re-aims the needle, deeper the needle rules
//    of docs/needle-rules.md hold the shaft: lean limit, bend, bevel drift) and needle.advance() follows the real depth;
//  - bone stops the virtual needle (one buzz + tick); pushing the real rod on is "Pushing through bone - pull back";
//  - the needle leaves the skin when the real tip is 5 mm back out of it; it may enter again at once, where the rod is now;
//  - under 15 mm deep a tip that slides on the skin takes the entry point with it (rodOffMM);
//  - out of the skin, near the patient, the needle is on the X-ray too, as in a real picture (needle.held).
// The decisions are plain numbers in blockmath.js (entryPoint, entryGate, realDepthMM, rodOffMM, rodStep, restOnFoam), tested in Node.
import * as THREE from 'three';
import * as C from './config.js';
import { settings } from './settings.js';
import { PoseFilter } from './oneeuro.js';
import { entryPoint, entryGate, realDepthMM, rodOffMM, rodStep, restOnFoam } from './blockmath.js';
import { rodPastFrontMM } from './rodmath.js';

const UPPER = (h) => h.toUpperCase();
const DEG = Math.PI / 180;

export class RodNeedle {
  constructor(mr) {
    this.mr = mr;
    this.filter = new PoseFilter();
    this.inv = new THREE.Matrix4();
    this.tipRoom = new THREE.Vector3(); this.dirRoom = new THREE.Vector3();
    this.tipSim = new THREE.Vector3(); this.dirSim = new THREE.Vector3();
    this.E = new THREE.Vector3(); this.hub = new THREE.Vector3(); this.nd = new THREE.Vector3();
    this.lastAim = new THREE.Vector3();
    this.xTip = new THREE.Vector3(); this.xDir = new THREE.Vector3();   // the needle out of the skin on the last live picture
    this.reset();
  }

  /** Forget everything (MR session start / end, hand change). The needle itself is removed by the caller. */
  reset() {
    this.hand = settings.needleHand;
    this.filter.reset();
    this.tracked = true; this.lostFor = 0; this.lostMsgAt = -1e9;
    this.why = '';                    // why the rod is not driving the needle now ('' = it is)
    this.lastAim.set(0, 0, 0);
    this.lastBuzz = -1e9; this.warned = false; this.fullShown = false;
    this.rest = { on: false, hMM: 0 };
    this.info = { realMM: 0, needleMM: 0, overshootMM: 0, restMM: null };
    this.placeKey = ''; this.sig = '';
    this.armed = false;               // the rod tip was seen outside the virtual skin since the last removal: it may enter
    this.waitOut = false;             // no needle, and the tip is still inside the skin: "pull the rod back out"
    this.onRod = false;               // the rod's pose is known: out of the skin the virtual needle is drawn on the rod
  }

  // ---------- session ----------
  sessionStart() {
    const n = this.mr.needle;
    if (n.state !== 'none') n.remove();                   // a needle from the phone or VR does not belong to this rod
    this.reset();
  }

  sessionEnd() {
    const mr = this.mr, n = mr.needle;
    n.held = false;
    if (n.state !== 'none') n.remove();
    n.model.visible = n.state !== 'none';                 // VR / phone draw the needle as before
    this.reset();
  }

  removeNeedle() {
    const n = this.mr.needle;
    if (n.state !== 'none') n.remove();
    this.lastAim.set(0, 0, 0); this.warned = false; this.fullShown = false;
    this.armed = false;               // a new needle enters only through the skin: the rod tip must come out first
  }

  // ---------- X-ray, out of the skin ----------
  /** The needle in the hand, near the patient, is on the X-ray. The live picture is made again only when it moved. */
  heldUpdate() {
    const mr = this.mr, n = mr.needle, was = !!n.held;
    n.held = n.state === 'none' && this.onRod && !this.why && this.tipSim.distanceTo(mr.setup.targetWorld()) < C.XRAY_NEAR_M;
    if (n.held ? was && this.xTip.distanceTo(this.tipSim) < C.XRAY_MOVE_MM / 1000 && this.xDir.angleTo(this.dirSim) < C.XRAY_MOVE_DEG * DEG : !was) return;
    this.xTip.copy(this.tipSim); this.xDir.copy(this.dirSim);
    mr.ctx.redraw();
  }

  // ---------- messages ----------
  say(text, sec = 3, tone = '') { const xr = this.mr.xr; if (xr && xr.say) xr.say(text, sec, tone); }

  // ---------- every frame (from mr.update) ----------
  update(dt, nowMs) {
    const mr = this.mr, needle = mr.needle, B = mr.block, tissue = needle.tissue;
    if (!mr.on || !mr.renderer.xr.isPresenting) return;
    const hand = settings.needleHand, rod = settings.rods[hand];
    if (hand !== this.hand) { this.removeNeedle(); this.reset(); }
    // the rod can drive the needle only with a calibrated tip + direction, a placed block, and no calibration running
    const wasOnRod = this.onRod;
    this.why = ''; this.onRod = false;
    if (mr.cal) this.why = 'Paused: a calibration or touch is running.';
    else if (!rod.hasTip) this.why = `The ${UPPER(hand)} rod (needle) has no calibrated tip. Calibrate it on the RODS page.`;
    else if (!rod.hasAxis) this.why = `The ${UPPER(hand)} rod has no calibrated direction. Do step 2 (rod spin) on the RODS page.`;
    else if (!B.frame || !B.P) this.why = 'No block placed: CALIBRATE BLOCK on the BLOCK + PATIENT page. The needle works when the patient lies on the block.';
    if (this.why) {
      this.removeNeedle(); this.waitOut = false;
      const gr = !mr.cal && rod.hasTip && rod.hasAxis ? mr.rawGrip(hand) : null;
      if (gr) this.pose(gr, rod, dt);                      // no box yet: the needle already lies on the rod
      this.finish();
      return;
    }
    // the patient moved on the block (shift, stand side, skin match, other root): the old needle track no longer fits
    const key = [settings.standSide, settings.shiftMM.join(','), B.lift(), mr.setup.root, mr.setup.side].join('|');
    if (key !== this.placeKey) {
      if (this.placeKey && needle.state === 'skin') { this.removeNeedle(); this.say('Patient moved on the block: needle removed. Pull the rod out.', 3); }
      this.placeKey = key;
      this.armed = false;                // the skin moved under the rod: it must be seen outside the new skin before it enters
    }

    // controller pose: raw, then the One Euro filter (needle only)
    const g = mr.rawGrip(hand);
    if (!g) {
      this.lostFor += dt;
      this.onRod = wasOnRod && this.lostFor < C.TRACK_LOST_S;   // a frame or two without a pose: no flicker
      if (this.lostFor >= C.TRACK_LOST_S) {
        this.tracked = false;                              // frozen: the needle stays where it is
        if (nowMs - this.lostMsgAt > C.TRACK_MSG_S * 1000) { this.lostMsgAt = nowMs; this.say(C.MSG_LOST, C.TRACK_MSG_S + 0.5, 'red'); }
      }
      this.finish();
      return;
    }
    if (!this.tracked) { this.filter.reset(); this.tracked = true; this.lastAim.set(0, 0, 0); }
    this.lostFor = 0;
    this.pose(g, rod, dt);

    const inBody = B.inBody;
    const T = this.tipSim.toArray(), D = this.dirSim.toArray();

    // ----- the real tip crosses the virtual skin: the needle enters there (only from outside: entryGate) -----
    this.waitOut = false;
    if (needle.state !== 'skin') {
      const tipIn = inBody(T), hit = tipIn ? entryPoint(inBody, T, D) : null;
      const gate = entryGate({ armed: this.armed, tipIn, insideMM: hit ? hit.insideMM : null });
      this.armed = gate.armed; this.waitOut = gate.waitOut;
      if (gate.enter) {
        needle.place(this.E.fromArray(hit.point), this.dirSim);
        this.lastAim.copy(this.dirSim); this.warned = false; this.fullShown = false;
      }
    }

    // ----- not deep, and the rod crosses the skin elsewhere: the tip slid on the skin, so the needle goes with the rod -----
    if (needle.state === 'skin' && !needle.isDeep() && rodOffMM(needle.E.toArray(), T, D) > C.SLIDE_MM) {
      const hit = entryPoint(inBody, T, D);
      if (hit) {
        needle.punctures--;                // the same puncture, moved
        needle.place(this.E.fromArray(hit.point), this.dirSim);
        this.lastAim.copy(this.dirSim);
      } else { this.removeNeedle(); this.armed = true; }   // off the skin
    }

    if (needle.state === 'skin') {
      // ----- direction: the hand logic of src/xr.js holdNeedle, with the hub a needle length behind the real tip -----
      this.hub.copy(this.tipSim).addScaledVector(this.dirSim, -needle.length * 0.001);
      this.nd.copy(needle.E).sub(this.hub);
      const dist = this.nd.length();
      if (dist > 1e-4) {
        this.nd.multiplyScalar(1 / dist);
        if (this.lastAim.lengthSq() < 0.5 || this.nd.angleTo(this.lastAim) > C.ROD_AIM_MIN_DEG * DEG) {
          this.lastAim.copy(this.nd);
          needle.aim(this.nd);           // under 15 mm: re-aim the whole needle; deeper: lean the hub, up to the limit
        }
      }
      // ----- depth: the needle follows the real tip along the track; bone stops it -----
      const real = realDepthMM(needle.E.toArray(), needle.inDir.toArray(), T);
      const st = rodStep({ realMM: real, needleMM: needle.depth, lengthMM: needle.length, boneContact: needle.boneContact });
      if (st.action === 'leave') {
        this.removeNeedle();
        this.armed = true;               // he pulled it out: it may enter again at once, also when the tip slid and is still under the skin beside it
      } else if (st.action === 'move') {
        needle.advance(st.moveMM);       // a push into bone stops there: needle.onBone = one buzz + tick
      }
      if (needle.state === 'skin') {
        const over = real - needle.depth;
        this.info.realMM = real; this.info.needleMM = needle.depth; this.info.overshootMM = over;
        if (needle.boneContact && over > C.OVERSHOOT_WARN_MM) {
          if (nowMs - this.lastBuzz > C.OVERSHOOT_BUZZ_S * 1000) {
            this.lastBuzz = nowMs;
            mr.pulse(hand, 0.8, 80);
            this.say(C.MSG_BONE_RED, 1.5, 'red');
          }
          this.warned = true;
        } else this.warned = false;
        if (st.full && !this.fullShown) { this.fullShown = true; this.say('Needle fully in', C.FULLY_IN_MSG_S); }
        else if (real < needle.length - 3) this.fullShown = false;
      }
    }

    // ----- out of the skin: does the rod tip rest on the foam? -----
    if (needle.state !== 'skin') {
      this.rest = restOnFoam(B.frame, this.tipRoom.toArray());
      this.info.restMM = this.rest.hMM;
    } else { this.rest = { on: false, hMM: 0 }; this.info.restMM = null; }
    this.finish();
  }

  /** Smoothed rod tip and direction, in the room and in the sim world. */
  pose(g, rod, dt) {
    const f = settings.filter, tipM = new THREE.Vector3().fromArray(rod.tipM);
    let pos = g.position, quat = g.quaternion;
    if (f.on) { this.filter.update(g.position, g.quaternion, dt, f.minCutoffHz, f.beta, tipM.length()); pos = this.filter.position; quat = this.filter.quaternion; }
    this.tipRoom.copy(tipM).applyQuaternion(quat).add(pos);
    this.dirRoom.fromArray(rod.axis).applyQuaternion(quat).normalize();
    this.inv.copy(this.mr.simRoot.matrixWorld).invert();
    this.tipSim.copy(this.tipRoom).applyMatrix4(this.inv);
    this.dirSim.copy(this.dirRoom).transformDirection(this.inv);
    this.onRod = true;
  }

  /** Out of the skin: draw the needle on the real rod. A drawing only: the state stays 'none'. */
  drawOnRod() {
    const n = this.mr.needle;
    n.setPoseOnly(this.hub.copy(this.tipSim).addScaledVector(this.dirSim, -n.length * 0.001), this.dirSim);
  }

  /** End of every frame: what is drawn, and a redraw of the NEEDLE page of the MR panel when its text changed. */
  finish() {
    const mr = this.mr, n = mr.needle;
    // the virtual needle always lies on the real rod, in every patient view (not when the rod is not seen)
    if (n.state === 'none' && this.onRod) this.drawOnRod();
    n.model.visible = n.state !== 'none' || this.onRod;
    this.heldUpdate();
    if (mr.page !== 'needle' || mr.cal) return;
    const sig = this.lines().map((l) => l.text).join('|');
    if (sig !== this.sig) { this.sig = sig; mr.dirty = true; }
  }

  // ---------- texts (NEEDLE page of the MR panel) ----------
  lines() {
    const mr = this.mr, n = mr.needle, out = [], hand = settings.needleHand, rod = settings.rods[hand];
    if (this.why) out.push({ ok: false, text: this.why });
    else if (!this.tracked) out.push({ ok: false, text: `${C.MSG_LOST}. The needle is frozen.` });
    if (n.state === 'skin') {
      out.push({ ok: true, text: `Needle in the skin: depth ${n.depth.toFixed(1)} mm of ${n.length} · notch ${n.notchClock()} o'clock`
        + `${n.curved ? ' · bent tip' : ''}${n.boneContact ? ' · BONE CONTACT' : ''}` });
      out.push({ ok: null, text: n.isDeep()
        ? `Deeper than 15 mm: hub lean ${n.lean().toFixed(0)}° of max ${n.maxLean().toFixed(0)}°. Withdraw to under 15 mm to redirect.`
        : 'Under 15 mm: the rod re-aims the whole needle.' });
      if (this.warned) out.push({ ok: false, text: `${C.MSG_BONE_RED}: the virtual needle is stopped by bone ${this.info.overshootMM.toFixed(1)} mm before your rod.` });
    } else if (!this.why && this.waitOut) {
      out.push({ ok: false, text: 'No needle: the rod tip is inside the virtual skin. Pull the rod back out of the foam, then push in again (a needle enters only through the skin).' });
    } else if (!this.why) {
      out.push({ ok: null, text: `Needle out of the skin. Notch ${n.notchClock()} o'clock (stick left/right turns the hub). Push the rod into the foam: the needle enters where the rod tip crosses the virtual skin.` });
      out.push(this.rest.on ? { ok: true, text: `Rod tip rests on the foam (${this.rest.hMM.toFixed(1)} mm): the X-ray shows the needle there.` }
        : { ok: null, text: 'Hold the rod tip on the skin: the X-ray shows the needle, so you can find the entry point.' });
    }
    if (rod.hasTip && rodPastFrontMM(rod) < n.length) out.push({ ok: false, text: `The rod is only ${rodPastFrontMM(rod).toFixed(0)} mm past the controller: the ${n.length} mm needle cannot go fully in.` });
    out.push({ ok: null, text: `Smoothing (One Euro) is ${settings.filter.on ? 'ON' : 'OFF'}. Stick left/right turns the hub. REMOVE NEEDLE, then pull the rod out, starts again.` });
    if (settings.showDebug) {
      const i = this.info;
      out.push({ ok: null, text: `DEBUG · tracking: ${this.tracked ? 'ok' : `LOST ${this.lostFor.toFixed(1)} s`} · needle: ${n.state}` });
      out.push({ ok: null, text: n.state === 'skin'
        ? `DEBUG · real depth ${i.realMM.toFixed(1)} mm · needle depth ${i.needleMM.toFixed(1)} mm · overshoot ${i.overshootMM.toFixed(1)} mm`
        : 'DEBUG · real depth - · needle depth - · overshoot -' });
      out.push({ ok: null, text: `DEBUG · rod tip to the foam top: ${i.restMM === null ? '-' : `${i.restMM.toFixed(1)} mm`}${this.rest.on ? ' (resting)' : ''}` });
    }
    return out;
  }
}
