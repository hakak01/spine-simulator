// Block calibration and the patient on the block (SPEC.md feature 3), used by src/mr/mr.js in MR only.
// Touch stickers 1, 2, 3 with the needle rod's tip (0.5 s still, Kn33-arthos Sampler), stand side, shift, "Match skin
// here", "Check: touch sticker 1", and a Quest persistent anchor at sticker 1 so the block comes back in the next MR
// session (same API calls as Kn33-arthos js/boxmode.js). Moves simRoot (sim world -> room); identity outside MR.
// The maths is in blockmath.js (tested in Node).
import * as THREE from 'three';
import * as C from './config.js';
import { settings, changed, clearBlock } from './settings.js';
import { Sampler, blockFrame, placement, clampShift, defaultSkinY, skinYOf, skinMatch, stickerCheck,
  toAnchor, fromAnchor, dist } from './blockmath.js';

const STEP_TEXT = { s1: 'sticker 1 (head end, near corner)', s2: 'sticker 2 (head end, far corner)', s3: 'sticker 3 (foot end, near corner)' };
const NEXT = { s1: 's2', s2: 's3' };
const UPPER = (h) => h.toUpperCase();
const r6 = (a) => a.map((v) => Math.round(v * 1e6) / 1e6);
const cm = (m) => (m * 100).toFixed(1);
const stamp = () => new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const SIDE = { L: 'left', R: 'right' };

/** A short text sprite (sticker number, HEAD) that always faces the user. */
function label(text, color) {
  const cv = document.createElement('canvas');
  cv.width = text.length > 1 ? 256 : 128; cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = 'rgba(17,22,28,0.75)'; g.beginPath(); g.roundRect(4, 4, cv.width - 8, 120, 28); g.fill();
  g.fillStyle = color; g.font = 'bold 88px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, cv.width / 2, 68);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(C.LABEL_SIZE_M * cv.width / 128, C.LABEL_SIZE_M, 1);
  s.renderOrder = 12;
  return s;
}

export class Block {
  constructor(mr) {
    this.mr = mr;
    this.frame = null;          // the block in the room THIS session (room positions from an earlier session are not valid)
    this.source = '';           // how it got here this session: 'calibrated' | 'anchor' | 'saved'
    this.version = 0;           // +1 every time the frame changes
    this.job = null;            // a touch in progress: { kind: 's1' | 's2' | 's3' | 'check' | 'skin', hand, sampler, live }
    this.pts = {};              // stickers touched so far (calibration)
    this.msg = null;            // last result: { ok, text }
    this.P = null;              // the patient's placement now (blockmath placement) or null
    this.session = null; this.anchor = null; this.wantAnchor = false; this.needRel = false; this.anchorState = '';
    this.key = ''; this.skinCache = new Map();
    this._v = new THREE.Vector3(); this._m = new THREE.Matrix4(); this._s = new THREE.Vector3();
    this.inBody = (p) => this.mr.needle.tissue.inBody(this._v.set(p[0], p[1], p[2]));
    this.buildOutline();
  }

  // ---------- the patient on the block (simRoot) ----------
  target() { return this.mr.setup.targetWorld().toArray(); }

  /** Sim height of the skin over the chosen foramen (cached per root and side). */
  skinY0() {
    const s = this.mr.setup, k = `${s.root}${s.side}`;
    if (!this.skinCache.has(k)) this.skinCache.set(k, defaultSkinY(this.inBody, this.target()));
    return this.skinCache.get(k);
  }

  lift() { return settings.skin.has ? settings.skin.liftMM : 0; }

  /** The patient's placement on the block now, or null (no block, or not in MR). */
  place() {
    const y0 = this.frame && this.mr.on ? this.skinY0() : null;
    if (y0 === null) return null;
    return placement(this.frame, { standSide: settings.standSide, target: this.target(), skinY: skinYOf(y0, this.lift()),
      shiftMM: clampShift(this.frame, settings.shiftMM) });
  }

  /** Move simRoot (and the outline) when anything that places the patient changed. Cheap when nothing did. */
  refresh() {
    const s = this.mr.setup, j = this.job;
    const key = [this.mr.on, this.version, settings.standSide, settings.shiftMM.join(','), this.lift(), s.root, s.side,
      settings.showOutline, j ? j.kind : '', Object.keys(this.pts).length].join('|');
    if (key === this.key) return;
    this.key = key;
    const root = this.mr.simRoot, P = this.place();
    this.P = P;
    if (!P) { root.position.set(0, 0, 0); root.quaternion.identity(); }
    else {
      const R = P.R, t = P.t;
      this._m.set(R[0], R[1], R[2], t[0], R[3], R[4], R[5], t[1], R[6], R[7], R[8], t[2], 0, 0, 0, 1);
      this._m.decompose(root.position, root.quaternion, this._s);
    }
    root.updateMatrixWorld(true);
    this.mr.fitLeg();
    this.mr.fitCarm();
    this.drawOutline();
    this.mr.dirty = true;
  }

  setStand(side) {
    settings.standSide = side; changed();
    const nat = this.frame ? this.frame.naturalSide : null;
    this.say(`You stand on the patient's ${UPPER(side)} side.` + (nat ? ` Head at the ${side === nat ? 'sticker 1-2' : 'sticker 3'} end.` : ''), true);
  }

  /** Shift the patient on the block (mm): + head = toward the head end, + left = toward the patient's left. */
  shift(dHead, dLeft) {
    const want = dHead === null ? [0, 0] : [settings.shiftMM[0] + dHead, settings.shiftMM[1] + dLeft];
    const got = this.frame ? clampShift(this.frame, want) : want.map((v) => Math.max(-150, Math.min(150, v)));
    settings.shiftMM = got.map((v) => Math.round(v));
    changed();
    const edge = got.some((v, i) => Math.abs(v - want[i]) > 0.5);
    this.say(edge ? 'Edge of the block: the foramen cannot move further that way.' : this.shiftText(), !edge);
  }

  shiftText() {
    const [h, l] = settings.shiftMM;
    if (!h && !l) return 'Patient not shifted: the foramen is under the block centre.';
    const part = (v, pos, neg) => (v ? `${cm(Math.abs(v) / 1000)} cm to the ${v > 0 ? pos : neg}` : '');
    return `Patient shifted ${[part(h, 'head', 'feet'), part(l, 'patient\'s left', 'patient\'s right')].filter(Boolean).join(' and ')}`
      + ` (total ${cm(Math.hypot(h, l) / 1000)} cm).`;
  }

  resetSkin() { settings.skin = { has: false, liftMM: 0, root: '', side: '', date: '' }; changed(); this.say('Skin match cleared: the skin over the foramen is at the foam top.', true); }

  toggleOutline() { settings.showOutline = !settings.showOutline; changed(); }

  /** Where the C-arm screen goes: just beyond the far side of the block, centre at screen height. null without a block. */
  monitorSpot(out) {
    const f = this.frame;
    if (!f) return null;
    const d = f.widthM / 2 + C.MONITOR_BEYOND_FAR_EDGE_M;
    out.set(f.centre[0] + f.far[0] * d, f.centre[1] + C.MONITOR_SCREEN_ABOVE_TOP_M - C.MONITOR_SCREEN_Y_IN_GROUP_M, f.centre[2] + f.far[2] * d);
    return out;
  }

  setFrame(f, source) {
    this.frame = f; this.source = source; this.version++;
    this.mr.dirty = true;
  }

  // ---------- touches with the needle rod's tip: stickers 1-2-3, sticker 1 check, skin match ----------
  /** kind: 'cal' | 'check' | 'skin'. Returns true if the touch started. */
  start(kind) {
    const hand = settings.needleHand;
    if (!settings.rods[hand].hasTip) { this.say(`The ${UPPER(hand)} rod (needle) has no calibrated tip. Calibrate it first (RODS page).`, false); return false; }
    if (kind !== 'cal' && !this.frame) { this.say('No block placed yet: CALIBRATE BLOCK (or USE SAVED) first.', false); return false; }
    if (kind === 'skin' && !this.P) { this.say('No skin found over the foramen: choose another root in the C-arm setup.', false); return false; }
    this.pts = {};
    this.job = { kind: kind === 'cal' ? 's1' : kind, hand, sampler: new Sampler(C.TOUCH_SAMPLE_S, C.TOUCH_MAX_SPREAD_M), live: '' };
    this.msg = null;
    return true;
  }

  cancel() { this.job = null; this.pts = {}; this.mr.dirty = true; }

  trigger(t) {
    const j = this.job;
    if (!j || j.sampler.active) return;
    j.sampler.start(t);
    j.live = 'Hold still…';
    this.mr.pulse(j.hand, ...C.BUZZ_CLICK);
    this.mr.dirty = true;
  }

  updateJob(t) {
    const j = this.job;
    if (!j || !j.sampler.active) return;
    if (!this.mr.rawGrip(j.hand)) { j.live = 'Controller not seen: look at your hands.'; this.mr.dirty = true; return; }
    const r = j.sampler.add(t, this.mr.tipWorld(j.hand).toArray());
    if (r) this.touched(r);
  }

  touched(r) {
    const j = this.job, H = UPPER(j.hand);
    this.mr.pulse(j.hand, r.ok ? 0.5 : 0.2, r.ok ? 40 : 90);           // as Kn33-arthos
    this.mr.dirty = true;
    if (!r.ok) { j.live = `Moved ${r.spreadMM.toFixed(1)} mm while sampling (limit ${C.TOUCH_MAX_SPREAD_M * 1000} mm). Hold still and press the ${H} trigger again.`; return; }
    j.live = '';
    if (NEXT[j.kind]) { this.pts[j.kind] = r.mean; j.kind = NEXT[j.kind]; return; }
    if (j.kind === 's3') { this.pts.s3 = r.mean; this.finishCal(); return; }
    this.job = null;
    if (j.kind === 'check') {
      const c = stickerCheck(this.frame, r.mean);
      settings.block.check = { has: true, mm: Math.round(c.mm * 10) / 10, pass: c.pass, date: stamp() };
      changed();
      this.msg = c.pass ? null : { ok: false, text: 'Sticker 1 is off: CALIBRATE BLOCK again.' };   // the check line shows the result
      this.mr.pageNote(`Sticker 1 check: the tip is ${c.mm.toFixed(1)} mm from the saved sticker 1 (pass ≤ ${C.STICKER_CHECK_PASS_MM} mm): `
        + (c.pass ? 'PASS.' : 'FAIL: calibrate the block again.'), c.pass);
      return;
    }
    // 'skin'
    const s = this.mr.setup, m = skinMatch(this.frame, this.P, r.mean, this.skinY0(), this.lift(), this.inBody, this.target());
    if (!m.ok) { this.say(m.reason, false); return; }
    settings.skin = { has: true, liftMM: Math.round(m.liftMM * 10) / 10, root: s.root, side: s.side, date: stamp() };
    changed();
    const b = m.beforeMM;
    this.say(`Skin matched: the virtual skin there was ${Math.abs(b).toFixed(1)} mm ${b >= 0 ? 'above' : 'under'} the foam. `
      + `Patient now ${Math.abs(m.liftMM).toFixed(1)} mm ${m.liftMM >= 0 ? 'up' : 'down'} from the start.`
      + (m.clamped ? ` LIMIT: it needed ${m.wantMM.toFixed(0)} mm (max ±${C.SKIN_MATCH_LIMIT_MM} mm). Check the block top and the rod tip.` : ''), !m.clamped);
  }

  finishCal() {
    const eye = this.mr.headPos(), f = blockFrame(this.pts.s1, this.pts.s2, this.pts.s3, eye && eye.toArray());
    if (!f.ok) { this.pts = {}; this.job.kind = 's1'; this.say(f.reason, false); return; }
    this.job = null; this.pts = {};
    const b = settings.block;
    Object.assign(b, { has: true, p1: r6(f.p1), p2: r6(f.p2), p3: r6(f.p3), date: stamp(), check: { has: false, mm: 0, pass: false, date: '' } });
    settings.standSide = f.naturalSide;                                 // the stickers say where the head is
    this.setFrame(f, 'calibrated');
    this.newAnchor();
    changed();                                                          // saved now: a new calibration must not be lost
    this.mr.placeMonitorNow();
    if (settings.patientView === 'hidden') this.mr.showLayer(0);        // the skin now lies on the box: show it
    this.say(`Block saved: ${cm(f.lengthM)} x ${cm(f.widthM)} cm, corner ${f.angleDeg.toFixed(1)}°. You stand on the patient's `
      + `${UPPER(f.naturalSide)} side (head at stickers 1-2).` + (f.warn.length ? ` ${f.warn.join(' ')}` : ''), !f.warn.length);
  }

  useSaved() {
    const b = settings.block;
    if (!b.has) { this.say('No saved block: CALIBRATE BLOCK.', false); return; }
    if (this.frame && this.source === 'anchor') { this.say('The block is already placed by its Quest anchor. CHECK STICKER 1 to be sure.', true); return; }
    const f = blockFrame(b.p1, b.p2, b.p3);
    if (!f.ok) { this.say(f.reason, false); return; }
    this.setFrame(f, 'saved');
    this.mr.placeMonitorNow();
    this.say((this.anchorState === 'looking' ? 'Saved block loaded; its Quest anchor is still being looked for (it moves the block when found). '
      : 'Saved block loaded WITHOUT a Quest anchor: the room may have shifted since. ') + 'CHECK STICKER 1; if FAIL, calibrate again.', null);
  }

  forget() {
    this.newAnchor(false);
    clearBlock();
    this.setFrame(null, '');
    this.cancel();
    this.say('Block forgotten (and the shift and skin match).', true);
  }

  // ---------- Quest anchor at sticker 1 (same API calls as Kn33-arthos js/boxmode.js) ----------
  sessionStart(session) {
    this.session = session; this.anchor = null; this.wantAnchor = false; this.needRel = false;
    this.setFrame(null, ''); this.job = null; this.pts = {}; this.msg = null; this.anchorState = '';
    const b = settings.block;
    if (b.has && b.anchorId && b.relHas && session && session.restorePersistentAnchor) {
      this.anchorState = 'looking';
      session.restorePersistentAnchor(b.anchorId).then((a) => {
        if (this.session !== session) return;
        this.anchor = a; this.anchorState = 'found'; this.mr.dirty = true;
      }).catch((e) => {
        console.warn('block anchor not restored', e); this.anchorState = 'missing';
        this.say('The saved block\'s Quest anchor was not found. CALIBRATE BLOCK again (or USE SAVED, then CHECK STICKER 1).', false);
      });
    }
  }

  sessionEnd() {
    this.session = null; this.anchor = null; this.wantAnchor = false; this.needRel = false;
    this.setFrame(null, ''); this.job = null; this.pts = {};
    this.refresh();                                                     // simRoot back to identity: VR and phone as before
  }

  /** Forget the old anchor (also the saved one) and, if make, ask for a new one at sticker 1. */
  newAnchor(make = true) {
    const b = settings.block, old = b.anchorId;
    if (this.anchor) { try { this.anchor.delete(); } catch (e) { /* already gone */ } }
    if (old && this.session && this.session.deletePersistentAnchor) this.session.deletePersistentAnchor(old).catch(() => {});
    this.anchor = null; this.needRel = false;
    b.anchorId = ''; b.relHas = false;
    this.wantAnchor = make && !!this.session; this.anchorState = this.wantAnchor ? 'new' : '';
  }

  /** Every frame in MR: make the anchor after a calibration, then keep the block on it. */
  updateAnchor(frame, ref) {
    if (!frame || !ref) return;
    const b = settings.block;
    if (this.wantAnchor && b.has) {
      this.wantAnchor = false;
      if (!frame.createAnchor || typeof XRRigidTransform === 'undefined') { this.anchorState = 'none'; return; }
      const session = this.session;
      frame.createAnchor(new XRRigidTransform({ x: b.p1[0], y: b.p1[1], z: b.p1[2] }, { x: 0, y: 0, z: 0, w: 1 }), ref).then((a) => {
        if (this.session !== session) { try { a.delete(); } catch (e) { /* gone */ } return; }
        this.anchor = a; this.needRel = true;
        if (a.requestPersistentHandle) {
          a.requestPersistentHandle().then((id) => { b.anchorId = id; changed(); }).catch((e) => console.warn('block anchor not saved', e));
        }
      }).catch((e) => console.warn('block anchor not created', e));
    }
    if (!this.anchor) return;
    let pose = null;
    try { pose = frame.getPose(this.anchor.anchorSpace, ref); } catch (e) { pose = null; }
    if (!pose) return;                                                  // anchor not tracked this frame: keep the block where it is
    const M = Array.from(pose.transform.matrix), K = ['p1', 'p2', 'p3'];
    if (this.needRel) {                                                 // first sight of a new anchor: stickers in its frame
      for (const k of K) b.rel[k] = r6(toAnchor(M, b[k]));
      b.relHas = true; this.needRel = false; this.anchorState = 'made';
      changed();
      return;
    }
    if (!b.relHas) return;
    const p = K.map((k) => fromAnchor(M, b.rel[k]));
    // the Quest refines its room map: follow the anchor, but rebuild the frame only when it moved more than 0.2 mm
    if (this.frame && p.every((q, i) => dist(q, this.frame[K[i]]) < C.ANCHOR_FOLLOW_M)) return;
    const f = blockFrame(...p);
    if (!f.ok) return;
    const first = this.source !== 'anchor' && this.source !== 'calibrated';
    this.setFrame(f, this.source === 'calibrated' ? 'calibrated' : 'anchor');
    if (first) { this.mr.placeMonitorNow(); this.say('Saved block found by its Quest anchor. CHECK STICKER 1 to be sure.', true); }
  }

  anchorText() {
    const b = settings.block;
    return { looking: 'Quest anchor: looking…', found: 'Quest anchor: found', made: b.anchorId ? 'Quest anchor: saved' : 'Quest anchor: made (saving…)',
      missing: 'Quest anchor: NOT found',
      new: 'Quest anchor: being made…', none: 'no Quest anchors in this browser' }[this.anchorState]
      || (b.has && !b.anchorId ? 'no Quest anchor' : '');
  }

  /** Every frame in MR (t in seconds). */
  update(t) {
    this.updateJob(t);
    this.updateAnchor(this.mr.renderer.xr.getFrame(), this.mr.renderer.xr.getReferenceSpace());
    this.refresh();
  }

  // ---------- texts ----------
  say(text, ok = null) { this.msg = { ok, text }; this.mr.dirty = true; this.mr.pageNote(text, ok); }

  /** Lines for the MR panel (BLOCK page) and the page's MR tab. */
  lines() {
    if (this.job) return this.jobLines();
    const out = [], b = settings.block, f = this.frame, s = this.mr.setup;
    if (!f) {
      out.push({ ok: false, text: !b.has ? 'Block: not calibrated. CALIBRATE BLOCK, then touch stickers 1, 2, 3 with the rod tip.'
        : `Block saved ${b.date}, not placed in this session yet (${this.anchorText() || 'no anchor'}). `
          + 'Wait for the anchor, or USE SAVED, or CALIBRATE BLOCK.' });
      out.push({ ok: null, text: `I stand on the patient's ${UPPER(settings.standSide)} side. ${this.shiftText()}` });
    } else {
      const how = { calibrated: `calibrated ${b.date}`, anchor: `saved ${b.date}, found by its anchor`, saved: `saved ${b.date}, loaded without anchor` }[this.source];
      out.push({ ok: !f.warn.length, text: `Block ${cm(f.lengthM)} x ${cm(f.widthM)} cm, corner ${f.angleDeg.toFixed(1)}°, top tilt ${f.tiltDeg.toFixed(1)}°. ${how}. ${this.anchorText()}` });
      for (const w of f.warn) out.push({ ok: false, text: w });
      const P = this.P;
      if (P) {
        out.push({ ok: null, text: `Patient prone, head at the ${P.headAt12 ? 'sticker 1-2' : 'sticker 3'} end: you stand on the patient's ${UPPER(settings.standSide)} side`
          + `${P.headAt12 ? '' : ' (turned round)'}. The ${s.root} ${SIDE[s.side]} foramen is under the magenta cross.` });
      }
      out.push({ ok: null, text: this.shiftText() });
    }
    const sk = settings.skin;
    out.push(sk.has ? { ok: true, text: `Skin matched ${sk.date}: patient ${Math.abs(sk.liftMM).toFixed(1)} mm ${sk.liftMM >= 0 ? 'up' : 'down'}.`
      + (sk.root !== s.root || sk.side !== s.side ? ` (Matched at ${sk.root} ${SIDE[sk.side] || ''}: match again for this root.)` : '') }
      : { ok: null, text: 'Skin not matched: the skin over the foramen is at the foam top. MATCH SKIN: rest the rod tip on the foam at the planned entry.' });
    if (b.check.has) out.push({ ok: b.check.pass, text: `Sticker 1 check ${b.check.date}: ${b.check.mm.toFixed(1)} mm (pass ≤ ${C.STICKER_CHECK_PASS_MM} mm) ${b.check.pass ? 'PASS' : 'FAIL'}.` });
    if (this.msg) out.push(this.msg);
    return out;
  }

  jobLines() {
    const j = this.job, H = UPPER(j.hand), out = [];
    const how = `Hold still and press the ${H} TRIGGER (${C.TOUCH_SAMPLE_S} s).`;
    if (NEXT[j.kind] || j.kind === 's3') {
      const n = { s1: 1, s2: 2, s3: 3 }[j.kind];
      out.push({ ok: null, text: `BLOCK CALIBRATION · ${n} of 3 · ${H} rod` });
      out.push({ ok: null, text: `Touch ${STEP_TEXT[j.kind]} with the rod tip. ${how}` });
      for (const k of ['s1', 's2']) if (this.pts[k]) out.push({ ok: true, text: `${STEP_TEXT[k]}: done.` });
    } else if (j.kind === 'check') {
      out.push({ ok: null, text: `CHECK · ${H} rod` });
      out.push({ ok: null, text: `Touch sticker 1 (head end, near corner) with the rod tip. ${how}` });
    } else {
      out.push({ ok: null, text: `MATCH SKIN · ${H} rod` });
      out.push({ ok: null, text: `Rest the rod tip ON the foam at the planned entry point (do not push in). ${how}` });
      out.push({ ok: null, text: 'The patient moves up or down so the virtual skin there is exactly at the foam top.' });
    }
    if (j.live) out.push({ ok: /Moved|not seen/.test(j.live) ? false : null, text: j.live });
    if (this.msg && this.msg.ok === false) out.push(this.msg);
    out.push({ ok: null, text: `${j.hand === 'right' ? 'A' : 'X'} or CANCEL (other controller): stop.` });
    return out;
  }

  // ---------- outline in the room: block top, sticker balls + numbers, HEAD, magenta cross over the foramen ----------
  buildOutline() {
    const g = new THREE.Group();
    g.visible = false;
    const pts = () => new THREE.BufferGeometry().setFromPoints([0, 0, 0, 0].map(() => new THREE.Vector3()));
    this.loop = new THREE.LineLoop(pts(), new THREE.LineBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.85 }));
    this.cross = new THREE.LineSegments(pts(), new THREE.LineBasicMaterial({ color: 0xff40d0, depthTest: false }));
    this.cross.renderOrder = 11;
    this.balls = C.STICKER_COLORS.map((c) => new THREE.Mesh(new THREE.SphereGeometry(C.STICKER_BALL_RADIUS_M, 16, 12), new THREE.MeshBasicMaterial({ color: c })));
    this.nums = C.STICKER_COLORS.map((c, i) => label(String(i + 1), `#${c.toString(16).padStart(6, '0')}`));
    this.head = label('HEAD', '#ffe066');
    g.add(this.loop, this.cross, this.head, ...this.balls, ...this.nums);
    this.group = g;
    this.mr.scene.add(g);
  }

  drawOutline() {
    const f = this.frame, j = this.job, calibrating = !!(j && /^s/.test(j.kind));
    const sp = calibrating ? [this.pts.s1, this.pts.s2, this.pts.s3] : f ? [f.p1, f.p2, f.p3] : [];
    this.group.visible = this.mr.on && settings.showOutline && sp.some(Boolean);
    if (!this.group.visible) return;
    const up = f ? f.n : [0, 1, 0], V = (p, h = C.OUTLINE_LIFT_M) => new THREE.Vector3(p[0] + up[0] * h, p[1] + up[1] * h, p[2] + up[2] * h);
    this.balls.forEach((b, i) => { b.visible = !!sp[i]; if (sp[i]) b.position.copy(V(sp[i], 0)); });
    this.nums.forEach((n, i) => { n.visible = !!sp[i]; if (sp[i]) n.position.copy(V(sp[i], 0.03)); });
    const show = !!f && !calibrating;
    this.loop.visible = show; this.cross.visible = show && !!this.P; this.head.visible = show && !!this.P;
    if (!show) return;
    const p4 = [f.p2[0] + f.p3[0] - f.p1[0], f.p2[1] + f.p3[1] - f.p1[1], f.p2[2] + f.p3[2] - f.p1[2]];
    const a = this.loop.geometry.attributes.position;
    [f.p1, f.p2, p4, f.p3].forEach((p, i) => a.setXYZ(i, ...V(p).toArray()));
    a.needsUpdate = true;
    this.loop.geometry.computeBoundingSphere();
    const P = this.P;
    if (!P) return;
    const s = clampShift(f, settings.shiftMM), o = new THREE.Vector3(...f.centre)
      .addScaledVector(new THREE.Vector3(...P.head), s[0] / 1000).addScaledVector(new THREE.Vector3(...P.left), s[1] / 1000)
      .addScaledVector(new THREE.Vector3(...up), C.OUTLINE_LIFT_M);
    const c = this.cross.geometry.attributes.position, k = C.TARGET_CROSS_M;
    const hd = new THREE.Vector3(...P.head).multiplyScalar(k), lf = new THREE.Vector3(...P.left).multiplyScalar(k);
    [o.clone().add(hd), o.clone().sub(hd), o.clone().add(lf), o.clone().sub(lf)].forEach((p, i) => c.setXYZ(i, p.x, p.y, p.z));
    c.needsUpdate = true;
    this.cross.geometry.computeBoundingSphere();
    const headEnd = P.headAt12 ? [(f.p1[0] + f.p2[0]) / 2, (f.p1[1] + f.p2[1]) / 2, (f.p1[2] + f.p2[2]) / 2]
      : [(f.p3[0] + p4[0]) / 2, (f.p3[1] + p4[1]) / 2, (f.p3[2] + p4[2]) / 2];
    this.head.position.copy(V(headEnd, 0.04));
  }
}
