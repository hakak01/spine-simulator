// Mixed reality (MR) mode for TFESI on Meta Quest 3: Quest Browser, WebXR immersive-ar with passthrough.
// Session 1 (SPEC.md features 1 and 2): enter / exit, patient view, C-arm screen placement, controller roles by the
// "needle controller" setting, help card, MR panel (right of the C-arm screen), MR tab on the page, rod calibration
// (own, with the copied Kn33-arthos Calibrator, or imported from the knee app) and the tip check.
// Session 2 (feature 3): the block and the patient on it are in block.js; this file adds its panel page and page buttons.
// Session 3 (feature 4): the rod drives the needle (rodneedle.js); this file adds its NEEDLE page and the help card text.
// Phone and VR mode do not use anything here: setupMR returns null when MR is not offered.
import * as THREE from 'three';
import { VRPanel } from '../vrpanel.js';
import { VIEWS } from '../softtissue.js';
import * as C from './config.js';
import { settings, changed, onChange, exportJSON, importJSON } from './settings.js';
import { Calibrator, rowMajor } from './calibration.js';
import { PIVOT_LIMITS, AXIS_LIMITS, swingDegFromMean } from './calibmath.js';
import { kneeRods, rodPastFrontMM, tipCheck } from './rodmath.js';
import { Block } from './block.js';
import { RodNeedle } from './rodneedle.js';
import { CarmGrab } from './carmgrab.js';

const HANDS = ['right', 'left'];
const UPPER = (h) => h.toUpperCase();
const other = (h) => (h === 'right' ? 'left' : 'right');
const aName = (h) => (h === 'right' ? 'A' : 'X');   // face buttons of each controller
const bName = (h) => (h === 'right' ? 'B' : 'Y');
const TIP_KEYS = ['hasTip', 'tipM', 'tipRmsMM', 'swingDeg', 'tipSamples', 'date'];
const AXIS_KEYS = ['hasAxis', 'axis', 'axisErrDeg', 'twistDeg', 'offAxisMM'];
const copyKeys = (from, to, keys) => { for (const k of keys) to[k] = JSON.parse(JSON.stringify(from[k])); };
const $ = (id) => document.getElementById(id);

/** MR is offered on the Quest Browser (or with ?mr=1) when the browser supports immersive-ar. */
export async function mrAvailable() {
  if (typeof navigator === 'undefined' || !navigator.xr) return false;
  const flag = new URLSearchParams(location.search).has(C.MR_URL_FLAG);
  if (!flag && !C.MR_UA_PATTERN.test(navigator.userAgent)) return false;
  try { return await navigator.xr.isSessionSupported('immersive-ar'); } catch (e) { return false; }
}

/**
 * o = { renderer, scene, xr (from setupXR), ctx (the setupXR context: shot, moveCArm, ...), room: [objects hidden in MR],
 *       carmModel, soft (SoftTissue), needle, setup, toggleNeedleLength, simRoot (sim world -> room group) }
 * Returns the MR object, or null if MR is not offered here.
 */
export async function setupMR(o) {
  if (!o.xr || !(await mrAvailable())) return null;
  return new MRMode(o);
}

class MRMode {
  constructor(o) {
    Object.assign(this, o);
    this.on = false;           // an MR session is running
    this.cal = null;           // calibration or tip check in progress: { kind: 'calib' | 'check', hand, ... }
    this.calHand = settings.needleHand;   // which controller's rod the calibration buttons act on
    this.note = null;          // last message on the panel: { ok, text }
    this.dirty = true; this.lastDraw = 0; this.placeIn = 0; this.exitArmed = -1e9; this.helpOn = true;
    this.page = 'rod';         // MR panel page: 'rod' (rod calibration) | 'block' (block + patient) | 'needle' (the rod-driven needle) | 'view' (layers, table, C-arm)
    // controllers: our own listeners on the same three.js objects that src/xr.js uses
    this.ctrl = [0, 1].map((i) => {
      const s = { c: o.renderer.xr.getController(i), g: o.renderer.xr.getControllerGrip(i), source: null };
      s.c.addEventListener('connected', (e) => { s.source = e.data; this.placeWrist(); this.dirty = true; });
      s.c.addEventListener('disconnected', () => { s.source = null; this.dirty = true; });
      return s;
    });
    this.buildMarkers();
    this.block = new Block(this);
    this.rodNeedle = new RodNeedle(this);
    this.carmGrab = new CarmGrab(this);
    this.buildHelp();
    this.buildPanel();
    this.buildPage();
    onChange(() => { this.dirty = true; this.pageRefresh(); });
    o.renderer.xr.addEventListener('sessionstart', () => { if (this.on) this.sessionStart(); });
    o.renderer.xr.addEventListener('sessionend', () => { if (this.on) this.sessionEnd(); });
  }

  // ---------- hooks used by src/xr.js ----------
  active() { return this.on; }
  needleHand() { return settings.needleHand; }
  role(src) { return src.handedness === settings.needleHand ? 'needle' : 'carm'; }
  /** A calibration or tip check owns this controller's trigger and A/X (its laser does not press buttons). */
  captures(src) { return !!(this.cal && this.cal.hand === src.handedness); }
  capturedInput(src, edge) {
    if (edge(C.BTN.trigger)) this.calTrigger();
    if (edge(C.BTN.a)) this.calNext();
  }
  /** Controller buttons in MR (not pointing at a button: then the trigger presses the button). */
  input(src, io) {
    const { edge, ax, ay, pressed, pb, dt } = io, ctx = this.ctx;
    if (this.role(src) === 'carm') {
      const c = this.ctrl.find((s) => s.source === src).c, held = this.carmGrab.update(pressed[C.BTN.grip]);
      if (held || (!pb && this.carmGrab.hit(c))) { c.userData.line.material.color.set(0xffe066); c.userData.line.material.opacity = 0.9; }   // yellow: grip holds the C-arm
      if (!held && (ax || ay)) {
        if (pressed[C.BTN.trigger] && !pb) ctx.panCArm(ax * C.CARM_MOVE_M_PER_S * dt, -ay * C.CARM_MOVE_M_PER_S * dt);
        else ctx.moveCArm(ax * C.CARM_TURN_DEG_PER_S[0] * dt, -ay * C.CARM_TURN_DEG_PER_S[1] * dt);
      }
      if (edge(C.BTN.a)) ctx.shot();
      if (edge(C.BTN.b)) ctx.togglePreset();
      if (edge(C.BTN.stick)) ctx.toggleLive();
    } else {
      if (ax) this.needle.spin(ax * C.HUB_TURN_RAD_PER_S * dt);   // turn the hub (also before the needle enters: the notch is kept)
      if (edge(C.BTN.trigger)) ctx.injectContrast();
      if (edge(C.BTN.stick)) ctx.toggleHideContrast();
      // stick up/down: nothing in MR (the rod advances the needle)
    }
  }
  /** Grip pressed: does this controller point at the C-arm (nearer than the screen)? Then it holds it. */
  grabCarm(src, c, screenDist) {
    if (this.role(src) !== 'carm' || !this.carmGrab.start(c, screenDist)) return false;
    this.pulse(src.handedness, ...C.BUZZ_CLICK);
    return true;
  }
  /** Grip pressed, not on the C-arm or its screen: the C-arm controller steps the anatomy view. */
  grip(src) { if (this.role(src) === 'carm') this.showLayer(this.soft.view + 1); }

  // ---------- entering and leaving ----------
  async enter() {
    const xr = this.renderer.xr;
    if (xr.isPresenting) return;
    this.on = true;
    try {
      const session = await navigator.xr.requestSession('immersive-ar', C.MR_SESSION_INIT);
      xr.setReferenceSpaceType('local-floor');
      await xr.setSession(session);
    } catch (e) {
      this.on = false;
      console.error(e);
      this.pageNote(`Could not start MR: ${e.message}`, false);
    }
  }

  exit() { const s = this.renderer.xr.getSession(); if (s) s.end(); }

  sessionStart() {
    const { scene, xr } = this;
    this.saved = {
      live: this.ctx.isLive(), bg: scene.background, room: this.room.map((r) => r.visible), carm: this.carmModel.visible,
      monPos: xr.monitor.position.clone(), monQuat: xr.monitor.quaternion.clone(), help: xr.helpPlane.material.map,
    };
    scene.background = null;                          // passthrough: the real room shows behind
    this.room.forEach((r) => { r.visible = false; });  // virtual floor and table (afterSoft() shows the table with the patient)
    this.room.slice(1).forEach((r) => this.simRoot.add(r));   // the table moves with the patient on the block
    this.carmModel.visible = settings.showCarm;
    if (this.setup.proc !== 'tfesi') this.ctx.setProc('tfesi');   // MR is for TFESI only
    const procBtn = xr.panel.widgets.find((k) => k.id === 'proc');
    if (procBtn) procBtn.when = () => !this.on;
    xr.monitor.add(this.panel.mesh);
    this.panel.mesh.visible = true;
    this.setHelp(this.helpOn);
    xr.setExitLabel('EXIT MR');
    if (!this.ctx.isLive()) this.ctx.toggleLive();    // MR starts with live X-ray: the picture always follows the C-arm and the needle
    this.calHand = settings.needleHand;
    this.placeIn = 8;                                 // wait until the headset pose is known, then place the screen
    this.block.sessionStart(this.renderer.xr.getSession());
    this.rodNeedle.sessionStart();
    this.applyView();
    this.placeWrist();
    this.dirty = true;
    $('mrbutton').hidden = true;
  }

  sessionEnd() {
    const { scene, xr } = this, s = this.saved;
    this.on = false;
    this.cal = null;
    this.block.sessionEnd();                          // simRoot back to identity
    this.rodNeedle.sessionEnd();                      // no needle, no pen marker left for VR / phone
    scene.background = s.bg;
    this.room.forEach((r, i) => { scene.add(r); r.visible = s.room[i]; });
    this.carmModel.visible = s.carm;
    this.carmGrab.held = null; this.carmGrab.setOpacity(1);
    if (this.ctx.isLive() !== s.live) this.ctx.toggleLive();
    xr.monitor.position.copy(s.monPos); xr.monitor.quaternion.copy(s.monQuat);   // VR keeps its own screen place
    xr.helpPlane.material.map = s.help; xr.helpPlane.material.needsUpdate = true;
    xr.helpPlane.visible = true;
    xr.monitor.remove(this.panel.mesh);
    xr.setExitLabel(null);
    xr.panel.draw();
    for (const m of Object.values(this.markers)) m.g.visible = false;
    this.applyView();
    this.placeWrist();
    $('mrbutton').hidden = false;
  }

  // ---------- patient view: HIDDEN / GHOST / SOLID ----------
  setPatientView(v) { settings.patientView = v; changed(); this.applyView(); this.pageNote(`Patient view: ${v}`); }

  applyView() {
    const soft = this.soft;
    if (!soft) return;
    soft.after = this.on ? (v) => this.afterSoft(v) : null;
    if (!this.on) soft.patient.visible = true;
    soft.apply();
  }

  /** A layer (anatomy view) as on the website: a hidden patient is shown first, and Skin is the full skin. */
  showLayer(i) {
    if (settings.patientView === 'hidden' || i % VIEWS.length === 0) this.setPatientView('solid');
    this.ctx.setView(i);
    this.dirty = true;
  }

  /** The table leg reaches the real floor (room y = 0), whatever the height of the block. */
  fitLeg() {
    const leg = this.room[3], h = leg.geometry.parameters.height;
    const top = this.simRoot.localToWorld(new THREE.Vector3(leg.position.x, h, leg.position.z)).y;
    leg.scale.y = Math.max(0.01, top / h);
    leg.position.y = h - h * leg.scale.y / 2;
  }

  /** The C is on the side away from the user (it is built on the patient's right). */
  fitCarm() {
    const far = this.block.P && settings.standSide === 'right';
    this.carmModel.children.find((m) => m.name === 'c').rotation.y = far ? Math.PI : 0;
  }

  toggleCarm() {
    settings.showCarm = !settings.showCarm; changed();
    if (!this.on) return;
    this.carmModel.visible = settings.showCarm;
    this.placeMonitorNow();                           // the screen stays behind the C
  }

  // runs after every anatomy-view change in MR (src/softtissue.js apply())
  afterSoft(v) {
    const soft = this.soft, pv = settings.patientView, shown = pv !== 'hidden' && !this.stickerTouch;
    soft.patient.visible = shown;
    this.room.slice(1).forEach((r) => { r.visible = settings.showTable && shown; });
    if (pv === 'ghost') {                              // skin 25 % + bones (+ the anatomy view's inner parts)
      const m = soft.skinMat;
      m.transparent = true; m.opacity = Math.min(v.skin, C.GHOST_SKIN_OPACITY); m.depthWrite = false; m.needsUpdate = true;
      if (soft.parts.bone) soft.parts.bone.visible = true;
    }
  }

  // ---------- needle controller ----------
  setNeedleHand(h) {
    settings.needleHand = h; changed();
    this.calHand = h;
    this.drawHelp();
    this.placeWrist();
    this.pageNote(`Needle controller: ${h}. The ${other(h)} controller has the C-arm controls.`);
  }

  /** The wrist buttons (EXIT, ERASE INK, ...) go on the C-arm controller in MR, on the left one in VR. */
  placeWrist() {
    const want = this.on ? other(settings.needleHand) : 'left';
    const s = this.ctrl.find((x) => x.source && x.source.handedness === want);
    const mesh = this.xr.wristBar.mesh;
    if (s && mesh.parent !== s.g) s.g.add(mesh);
  }

  // ---------- C-arm screen: just beyond the far side of the block (or behind the C-arm model), facing the user ----------
  monitorGap() { return settings.showCarm ? C.MONITOR_BEYOND_CARM_M : C.MONITOR_BEYOND_FAR_EDGE_M; }

  placeMonitor(head) {
    const m = this.xr.monitor;
    if (m.parent !== this.scene) return;              // being carried by a controller
    if (this.block.monitorSpot(m.position)) { m.lookAt(head); return; }
    // No block yet: the "block" is the skin over the TFESI target on the virtual patient.
    const target = this.setup.targetWorld(), top = target.clone(), T = this.needle.tissue;
    for (let i = 0; i < 400 && T.inBody(top); i++) top.y += 0.001;
    const far = new THREE.Vector3(target.x - head.x, 0, target.z - head.z);
    if (far.lengthSq() < 1e-6) far.set(0, 0, -1);
    far.normalize();
    m.position.copy(top).addScaledVector(far, C.BLOCK_HALF_WIDTH_M + this.monitorGap());
    m.position.y = top.y + C.MONITOR_SCREEN_ABOVE_TOP_M - C.MONITOR_SCREEN_Y_IN_GROUP_M;
    m.lookAt(head);
  }

  placeMonitorNow() { const hp = this.headPos(); if (hp) this.placeMonitor(hp); else this.placeIn = 5; }

  headPos() {
    const fr = this.renderer.xr.getFrame(), ref = this.renderer.xr.getReferenceSpace();
    if (!fr || !ref) return null;
    const p = fr.getViewerPose(ref);
    if (!p) return null;
    const a = p.transform.position;
    return new THREE.Vector3(a.x, a.y, a.z);
  }

  // ---------- controller poses ----------
  source(hand) {
    const s = this.ctrl.find((x) => x.source && x.source.handedness === hand);
    return s ? s.source : null;
  }

  /** RAW grip pose of a controller this frame (never smoothed), or null if it is not tracked / only guessed. */
  rawGrip(hand) {
    const src = this.source(hand), fr = this.renderer.xr.getFrame(), ref = this.renderer.xr.getReferenceSpace();
    if (!src || !src.gripSpace || !fr || !ref) return null;
    let p = null;
    try { p = fr.getPose(src.gripSpace, ref); } catch (e) { return null; }
    if (!p || p.emulatedPosition) return null;
    const a = p.transform.position, q = p.transform.orientation;
    return { position: new THREE.Vector3(a.x, a.y, a.z), quaternion: new THREE.Quaternion(q.x, q.y, q.z, q.w) };
  }

  rodOf(hand) { return this.cal && this.cal.kind === 'calib' && this.cal.hand === hand ? this.cal.staging : settings.rods[hand]; }

  tipWorld(hand, out = new THREE.Vector3()) {
    const g = this.rawGrip(hand), rod = this.rodOf(hand);
    if (!g) return out.set(0, 0, 0);
    return out.fromArray(rod.tipM).applyQuaternion(g.quaternion).add(g.position);
  }

  dirWorld(hand, out = new THREE.Vector3()) {
    const g = this.rawGrip(hand), rod = this.rodOf(hand);
    if (!g) return out.set(0, 0, -1);
    return out.fromArray(rod.axis).applyQuaternion(g.quaternion).normalize();
  }

  pulse(hand, strength, ms) {
    const src = this.source(hand), gp = src && src.gamepad, act = gp && gp.hapticActuators && gp.hapticActuators[0];
    try { if (act && act.pulse) act.pulse(strength, ms).catch(() => {}); } catch (e) { /* no vibration */ }
  }

  // ---------- rod markers: a sphere on the calibrated tip, a thin line along the rod ----------
  buildMarkers() {
    this.markers = {};
    for (const h of HANDS) {
      const g = new THREE.Group();
      const ball = new THREE.Mesh(new THREE.SphereGeometry(C.ROD_MARKER_RADIUS_M, 16, 12), new THREE.MeshBasicMaterial({ color: 0x3fe07a }));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]),
        new THREE.LineBasicMaterial({ color: 0x3fe07a, transparent: true, opacity: 0.6 }));
      g.add(ball, line);
      g.visible = false;
      this.scene.add(g);
      this.markers[h] = { g, ball, line };
    }
  }

  updateMarkers() {
    for (const h of HANDS) {
      const m = this.markers[h], rod = this.rodOf(h);
      const covered = this.needle.model.visible && !this.cal && this.page !== 'rod';   // the virtual needle lies there instead
      const show = (h === settings.needleHand || (this.cal && this.cal.hand === h)) && rod.hasTip && !covered;
      const g = show ? this.rawGrip(h) : null;
      m.g.visible = !!g;
      if (!g) continue;
      const tip = this.tipWorld(h), dir = this.dirWorld(h);
      const col = rod.hasAxis ? 0x3fe07a : 0xffc04d;  // green: tip + direction, orange: tip only
      m.ball.material.color.setHex(col); m.line.material.color.setHex(col);
      m.g.position.copy(tip);
      m.line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.negate());
      m.line.scale.z = Math.max(0.03, rodPastFrontMM(rod) / 1000);
    }
  }

  // ---------- calibration (copied Kn33-arthos Calibrator) and tip check ----------
  startCalib(hand) {
    const staging = JSON.parse(JSON.stringify(settings.rods[hand]));   // a PASS is copied to the settings, a FAIL is not
    const cal = { kind: 'calib', hand, staging, pass: null, lastPhase: 'ready' };
    cal.c = new Calibrator({
      store: () => staging, label: 'Rod', hand: () => UPPER(hand),
      rawGrip: () => this.rawGrip(hand),
      tipWorld: (v) => this.tipWorld(hand, v), dirWorld: (v) => this.dirWorld(hand, v),
      haptic: (s, ms) => this.pulse(hand, s, ms),
      onChange: () => { this.dirty = true; },
    });
    this.cal = cal;
    cal.c.go('tip');                                   // always start at step 1
    this.note = null;
  }

  startCheck(hand) {
    if (!settings.rods[hand].hasTip) { this.say(`The ${UPPER(hand)} rod has no saved tip. Calibrate it first.`, false); return; }
    this.cal = { kind: 'check', hand, phase: 'ready', samples: [], t0: null, result: null, live: '', sumR: null };
    this.note = null; this.dirty = true;
  }

  /** Block touches (block.js): 'cal' (stickers 1-2-3), 'check' (sticker 1), 'skin' (match skin here). */
  startBlock(kind) { if (this.block.start(kind)) { this.cal = { kind: 'block', hand: this.block.job.hand }; this.dirty = true; } }

  cancelCal() {
    if (this.cal && this.cal.kind === 'block') this.block.cancel();
    if (this.cal && this.cal.kind === 'calib' && this.cal.c.isRecording()) this.cal.c.phase = 'ready';
    this.cal = null; this.dirty = true;
  }

  calTrigger() {
    const cal = this.cal;
    if (!cal) return;
    if (cal.kind === 'block') { this.block.trigger(performance.now() / 1000); return; }
    if (cal.kind === 'calib') { cal.c.trigger(); this.checkCal(); return; }
    if (cal.phase === 'rec') { this.stopCheck(); return; }
    Object.assign(cal, { phase: 'rec', samples: [], t0: null, result: null, sumR: new Array(9).fill(0), live: 'Rock the controller…' });
    this.pulse(cal.hand, ...C.BUZZ_CLICK);
    this.dirty = true;
  }

  calNext() {
    const cal = this.cal;
    if (!cal) return;
    if (cal.kind === 'block') { this.cancelCal(); return; }   // A / X: stop the touch
    if (cal.kind === 'check') { if (cal.phase !== 'rec') this.cancelCal(); return; }
    const c = cal.c, rod = settings.rods[cal.hand];
    if (c.isRecording()) return;
    if (c.step === 'tip' && (cal.pass || rod.hasTip)) { cal.pass = null; c.go('axis'); }   // without a PASS: keep the saved tip
    else if (c.step === 'axis' && (cal.pass || rod.hasAxis)) {
      this.cal = null;
      this.say(`${UPPER(cal.hand)} rod calibration saved.`, true);
    }
    this.dirty = true;
  }

  /** After a recording stops: PASS / FAIL, and only a PASS is saved. */
  checkCal() {
    const cal = this.cal;
    if (!cal || cal.kind !== 'calib') return;
    const c = cal.c;
    if (c.phase === 'rec') cal.pass = null;
    if (cal.lastPhase === 'rec' && c.phase === 'result' && c.result) {
      const r = c.result, rod = settings.rods[cal.hand];
      const tip = c.step === 'tip';
      cal.pass = tip ? r.ok && r.rmsMM < PIVOT_LIMITS.okRmsMM : r.ok && r.errDeg < AXIS_LIMITS.okDeg;
      const keys = tip ? TIP_KEYS : AXIS_KEYS;
      if (cal.pass) {
        copyKeys(cal.staging, rod, keys);
        rod.source = 'own';
        if (!tip && !rod.date) rod.date = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
        changed();
      } else copyKeys(rod, cal.staging, keys);    // FAIL: the old calibration stays (also for step 2)
      this.dirty = true;
    }
    cal.lastPhase = c.phase;
  }

  stopCheck() {
    const cal = this.cal, end = cal.samples.length ? cal.samples[cal.samples.length - 1].time : 0;
    const s = cal.samples.filter((x) => x.time >= C.TIP_CHECK_TRIM_S && x.time <= end - C.TIP_CHECK_TRIM_S);
    cal.result = tipCheck(s, settings.rods[cal.hand].tipM);
    cal.phase = 'result';
    this.pulse(cal.hand, ...C.BUZZ_CLICK);
    const r = cal.result;
    if (r.ok) {
      this.note = { ok: r.pass, text: `Tip check ${UPPER(cal.hand)} rod: the tip moved ${r.shiftMM.toFixed(1)} mm from the saved one`
        + (r.pass ? ` (≤ ${C.TIP_CHECK_MAX_SHIFT_MM} mm): OK.` : ` (more than ${C.TIP_CHECK_MAX_SHIFT_MM} mm): RECALIBRATE.`)
        + ` The saved tip wandered ${r.wanderMM.toFixed(1)} mm while rocking ${r.swingDeg.toFixed(0)}°.` };
    }
    this.dirty = true;
  }

  updateCal(t) {
    const cal = this.cal;
    if (!cal) return;
    if (cal.kind === 'block') { if (!this.block.job) this.cal = null; return; }   // block.update() samples the touch
    if (cal.kind === 'calib') { cal.c.update(t); this.checkCal(); return; }
    if (cal.phase !== 'rec') return;
    if (cal.t0 === null) cal.t0 = t;
    const time = t - cal.t0, g = this.rawGrip(cal.hand);
    if (g) {
      const R = rowMajor(g.quaternion);
      cal.samples.push({ R, t: [g.position.x, g.position.y, g.position.z], time });
      for (let k = 0; k < 9; k++) cal.sumR[k] += R[k];
    }
    const n = cal.samples.length;
    cal.live = n ? `${time.toFixed(1)} s of ${C.TIP_CHECK_S} · rock ${swingDegFromMean(cal.sumR.map((x) => x / n)).toFixed(0)}° (need ${C.TIP_CHECK_MIN_SWING_DEG}°+)`
      : `${time.toFixed(1)} s · controller not seen`;
    if (time >= C.TIP_CHECK_S + 2 * C.TIP_CHECK_TRIM_S) this.stopCheck();
    this.dirty = true;
  }

  importKnee() {
    let knee = null;
    try { knee = JSON.parse(localStorage.getItem(C.KNEE_SETTINGS_KEY) || 'null'); } catch (e) { knee = null; }   // read only
    if (!knee) { this.say('No knee app settings in this browser. Calibrate in the knee app on this Quest first.', false); return; }
    const r = kneeRods(knee), got = [];
    for (const h of HANDS) {
      if (!r[h]) continue;
      settings.rods[h] = r[h];
      got.push(`${UPPER(h)} (${r[h].date}${r[h].hasAxis ? '' : ', NO direction: do the rod spin step'})`);
    }
    if (!got.length) { this.say('The knee app has no calibrated rod tip yet.', false); return; }
    changed();
    this.say(`Imported from the knee app${r.swap ? ' (hands swapped there)' : ''}: ${got.join('; ')}.`, true);
  }

  // ---------- texts ----------
  rodLines() {
    const out = [], nh = settings.needleHand;
    for (const h of [nh, other(nh)]) {
      const rod = settings.rods[h], job = h === nh ? 'needle' : 'C-arm hand';
      if (!rod.hasTip) {
        out.push({ ok: h === nh ? false : null, text: `${UPPER(h)} rod (${job}): not calibrated. Calibrate it or import it from the knee app.` });
        continue;
      }
      const len = rodPastFrontMM(rod);
      const when = rod.source === 'own' ? `calibrated here, ${rod.date}` : rod.date;
      out.push({ ok: rod.hasAxis, text: `${UPPER(h)} rod (${job}): tip ${rod.tipRmsMM.toFixed(1)} mm RMS, `
        + `${rod.hasAxis ? `direction ${rod.axisErrDeg.toFixed(1)}°` : 'NO direction: do step 2 (rod spin)'}; `
        + `${len.toFixed(0)} mm past the controller. ${when}` });
      if (h === nh && len < this.needle.length) {
        out.push({ ok: false, text: `The rod is only ${len.toFixed(0)} mm past the controller, shorter than the ${this.needle.length} mm needle: `
          + `the needle cannot go fully in.${this.needle.length > 89 ? ' Use the 3.5-inch needle.' : ''}` });
      }
    }
    return out;
  }

  panelLines() {
    const cal = this.cal, out = [];
    if (cal && cal.kind === 'block') return this.block.lines();
    if (!cal && this.page === 'block') return this.block.lines();
    if (!cal && this.page === 'needle') return this.rodNeedle.lines();
    if (!cal && this.page === 'view') return [{ ok: null, text: 'Press a layer to see it. PATIENT HIDDEN (top row) hides the patient and the table, so you see your hands and the block.' },
      { ok: null, text: `C-ARM: point at it with the ${UPPER(other(settings.needleHand))} controller (the laser turns yellow) and hold GRIP. Detector or tube: swing it. The C: slide it.` }];
    if (!cal) {
      out.push(...this.rodLines());
      if (this.note) out.push(this.note);
      out.push({ ok: null, text: `Rod buttons act on the ${UPPER(this.calHand)} controller. CALIBRATE: tip in the dent, then rod spin. TIP CHECK: tip in the dent, rock 3 s.` });
      return out;
    }
    const H = UPPER(cal.hand), A = aName(cal.hand);
    const swapA = (t) => (cal.hand === 'left' ? String(t).replace('(A)', '(X)') : t);
    if (cal.kind === 'check') {
      out.push({ ok: null, text: `TIP CHECK · ${H} rod` });
      out.push({ ok: null, text: '1. Rest the rod tip in the dent.' });
      out.push({ ok: null, text: `2. Press the ${H} TRIGGER, then rock the controller around the tip for ${C.TIP_CHECK_S} s (it stops by itself).` });
      if (cal.phase === 'rec') out.push({ ok: null, text: cal.live });
      if (cal.phase === 'result') {
        const r = cal.result;
        out.push(r.ok ? this.note : { ok: false, text: r.reason });
        out.push({ ok: null, text: `Trigger: again. ${A} or CANCEL: close.` });
      }
      return out;
    }
    const v = cal.c.view();
    out.push({ ok: null, text: `${H} ROD · ${v.title}` });
    for (const l of v.text.split('\n')) out.push({ ok: null, text: l });
    if (v.live) out.push({ ok: v.liveColor === '#3fe07a' ? true : v.liveColor === '#ff6b6b' ? false : null, text: v.live });
    if (v.result && cal.c.phase === 'result') {
      const r = cal.c.result, lines = v.result.split('\n');
      if (cal.pass !== null && r.ok) {
        out.push({ ok: cal.pass, text: `${cal.pass ? 'PASS' : 'FAIL'}: ${lines[0]}` });
        if (lines[1]) out.push({ ok: null, text: lines[1] });
        out.push({ ok: cal.pass, text: cal.pass ? 'Saved.' : `Not saved (pass: under ${cal.c.step === 'tip' ? `${PIVOT_LIMITS.okRmsMM} mm` : `${AXIS_LIMITS.okDeg}°`}). The old calibration is kept. Try again.` });
      } else out.push({ ok: false, text: `FAIL: ${lines[0]}` });
    }
    const rod = settings.rods[cal.hand], nextOk = cal.c.step === 'tip' ? cal.pass || rod.hasTip : cal.pass || rod.hasAxis;
    const nextTxt = cal.c.step === 'tip' ? (cal.pass ? 'step 2' : 'skip to step 2 (keep the saved tip)') : (cal.pass ? 'finish' : 'finish (keep the saved direction)');
    out.push({ ok: null, text: `${H} trigger: ${swapA(v.trig).replace(/ \(trigger\)/, '').toLowerCase() || 'start'}.`
      + (nextOk && !cal.c.isRecording() ? ` ${A}: ${nextTxt}.` : '') + ' The other controller presses CANCEL.' });
    return out;
  }

  say(text, ok = null) { this.note = { ok, text }; this.dirty = true; this.pageNote(text, ok); }

  // ---------- MR panel (right of the C-arm screen) ----------
  buildPanel() {
    const [w, h] = C.MR_PANEL_PX;
    const P = new VRPanel(w, h, C.MR_PANEL_WIDTH_M);
    this.panel = P;
    P.title = 'MIXED REALITY · TFESI';
    P.button('exit', 548, 8, 196, 52, 'EXIT MR', () => this.exitPress());
    const PV = { hidden: 'PATIENT HIDDEN', ghost: 'GHOST', solid: 'SOLID' };
    C.PATIENT_VIEWS.forEach((v, i) => P.button(`pv_${v}`, 24 + i * 244, 80, 232, 58, PV[v], () => this.setPatientView(v), () => settings.patientView === v));
    HANDS.forEach((hd, i) => P.button(`nh_${hd}`, 24 + i * 364, 150, 356, 58, `NEEDLE: ${UPPER(hd)} HAND`, () => this.setNeedleHand(hd), () => settings.needleHand === hd));
    P.button('len', 24, 220, 170, 58, '', () => { this.toggleNeedleLength(); this.dirty = true; });
    P.button('clear', 206, 220, 170, 58, 'CLEAR CONTRAST', () => this.ctx.clearContrast());
    P.button('help', 388, 220, 170, 58, 'HELP CARD', () => this.setHelp(!this.helpOn), () => this.helpOn);
    P.button('screen', 570, 220, 174, 58, 'SCREEN HERE', () => { const hp = this.headPos(); if (hp) this.placeMonitor(hp); });
    // four pages: LAYERS (anatomy layers, C-arm, table), RODS (rod calibration), BLOCK + PATIENT (block calibration, session 2), NEEDLE (the rod-driven needle, session 3)
    P.button('pg_rod', 24, 296, 171, 54, 'RODS', () => { this.page = 'rod'; this.dirty = true; }, () => this.page === 'rod');
    P.button('pg_block', 207, 296, 171, 54, 'BLOCK + PATIENT', () => { this.page = 'block'; this.dirty = true; }, () => this.page === 'block');
    P.button('pg_needle', 390, 296, 171, 54, 'NEEDLE', () => { this.page = 'needle'; this.dirty = true; }, () => this.page === 'needle');
    P.button('pg_view', 573, 296, 171, 54, 'LAYERS', () => { this.page = 'view'; this.dirty = true; }, () => this.page === 'view');
    // LAYERS page
    VIEWS.forEach((v, i) => P.button(`v_${i}`, 24 + (i % 3) * 244, 366 + Math.floor(i / 3) * 70, 232, 58, v.name.toUpperCase(), () => this.showLayer(i),
      () => settings.patientView !== 'hidden' && this.soft.view === i));
    P.button('v_carm', 268, 506, 232, 58, 'C-ARM', () => this.toggleCarm(), () => settings.showCarm);
    P.button('v_table', 512, 506, 232, 58, 'TABLE', () => { settings.showTable = !settings.showTable; changed(); this.applyView(); }, () => settings.showTable);
    // RODS page
    HANDS.forEach((hd, i) => P.button(`ch_${hd}`, 24 + i * 364, 366, 356, 58, `ROD ON ${UPPER(hd)} CONTROLLER`, () => { this.calHand = hd; this.dirty = true; }, () => this.calHand === hd));
    P.button('calib', 24, 436, 232, 62, 'CALIBRATE', () => this.startCalib(this.calHand));
    P.button('check', 268, 436, 232, 62, 'TIP CHECK', () => this.startCheck(this.calHand));
    P.button('knee', 512, 436, 232, 62, 'FROM KNEE APP', () => this.importKnee());
    P.button('next', 24, 436, 352, 62, 'NEXT', () => this.calNext());
    P.button('cancel', 392, 436, 352, 62, 'CANCEL', () => this.cancelCal());
    // BLOCK + PATIENT page
    const B = this.block, step = C.SHIFT_STEP_MM;
    P.button('b_cal', 24, 366, 232, 62, 'CALIBRATE BLOCK', () => this.startBlock('cal'));
    P.button('b_check', 268, 366, 232, 62, 'CHECK STICKER 1', () => this.startBlock('check'));
    P.button('b_saved', 512, 366, 232, 62, 'USE SAVED', () => B.useSaved());
    ['left', 'right'].forEach((sd, i) => P.button(`st_${sd}`, 24 + i * 364, 438, 356, 58, `I STAND ON PATIENT'S ${UPPER(sd)}`, () => B.setStand(sd), () => settings.standSide === sd));
    [['head', 'HEAD 2 cm', step, 0], ['foot', 'FEET 2 cm', -step, 0], ['left', 'PT LEFT 2 cm', 0, step], ['right', 'PT RIGHT 2 cm', 0, -step],
      ['none', 'NO SHIFT', null, null]].forEach(([id, t, dh, dl], i) => P.button(`sh_${id}`, 24 + i * 145, 506, 137, 58, t, () => B.shift(dh, dl)));
    P.button('b_skin', 24, 574, 300, 62, 'MATCH SKIN HERE', () => this.startBlock('skin'));
    P.button('b_skin0', 336, 574, 200, 62, 'RESET SKIN', () => B.resetSkin());
    P.button('b_outline', 548, 574, 196, 62, 'OUTLINE', () => B.toggleOutline(), () => settings.showOutline);
    P.button('b_cancel', 24, 366, 720, 62, 'CANCEL', () => this.cancelCal());
    // NEEDLE page
    P.button('n_debug', 24, 366, 232, 62, 'DEBUG', () => { settings.showDebug = !settings.showDebug; changed(); }, () => settings.showDebug);
    P.button('n_smooth', 268, 366, 232, 62, 'SMOOTHING', () => { settings.filter.on = !settings.filter.on; this.rodNeedle.filter.reset(); changed(); }, () => settings.filter.on);
    P.button('n_remove', 512, 366, 232, 62, 'REMOVE NEEDLE', () => { this.rodNeedle.removeNeedle(); this.dirty = true; });
    const idle = () => !this.cal, rodPage = () => this.page === 'rod', blockPage = () => this.page === 'block', needlePage = () => this.page === 'needle', blockJob = () => !!(this.cal && this.cal.kind === 'block');
    for (const k of P.widgets) {
      if (/^pg_/.test(k.id)) k.when = idle;
      if (['calib', 'check', 'knee'].includes(k.id) || /^ch_/.test(k.id)) k.when = () => idle() && rodPage();
      if (['next', 'cancel'].includes(k.id)) k.when = () => !!this.cal && !blockJob();
      if (/^(b_|st_|sh_)/.test(k.id)) k.when = () => idle() && blockPage();
      if (/^n_/.test(k.id)) k.when = () => idle() && needlePage();
      if (/^v_/.test(k.id)) k.when = () => idle() && this.page === 'view';
      if (k.id === 'b_cancel') k.when = blockJob;
    }
    P.mesh.position.set(...C.MR_PANEL_POS);
    P.mesh.rotation.y = C.MR_PANEL_TURN_RAD;
    this.xr.addPanel(P, () => this.drawPanel());
  }

  drawPanel() {
    const P = this.panel;
    P.widgets.find((k) => k.id === 'len').label = `NEEDLE ${this.needle.length === 89 ? '3.5' : '5'} IN`;
    P.widgets.find((k) => k.id === 'exit').label = performance.now() - this.exitArmed < 4000 ? 'PRESS AGAIN' : 'EXIT MR';
    P.lines = this.panelLines();
    P.textTop = this.cal ? (this.cal.kind === 'block' ? 470 : 540) : { rod: 540, block: 680, needle: 470, view: 610 }[this.page];
    P.draw();
    this.lastDraw = performance.now();
    this.dirty = false;
  }

  exitPress() {
    const now = performance.now();
    if (now - this.exitArmed < 4000) { this.exit(); return; }
    this.exitArmed = now;
    this.dirty = true;
    setTimeout(() => { this.dirty = true; }, 4050);
  }

  // ---------- help card (under the C-arm screen, in place of the VR help) ----------
  buildHelp() {
    this.helpCv = document.createElement('canvas');
    this.helpCv.width = 1024; this.helpCv.height = 408;
    this.helpTex = new THREE.CanvasTexture(this.helpCv);
    this.helpTex.colorSpace = THREE.SRGBColorSpace;
    this.drawHelp();
  }

  drawHelp() {
    const g = this.helpCv.getContext('2d'), n = settings.needleHand, c = other(n);
    g.fillStyle = '#11161c'; g.fillRect(0, 0, 1024, 408);
    const lines = [
      ['#9fe3ff', `MIXED REALITY (TFESI) · needle = ${UPPER(n)} controller (the rod)`],
      ['#cfe8ff', `${UPPER(n)}: stick left/right turn hub · trigger inject contrast · stick click hide`],
      ['#cfe8ff', `${UPPER(c)} = C-arm: stick rotate / tilt (+ trigger: move), or hold it with GRIP`],
      ['#cfe8ff', `${UPPER(c)}: ${aName(c)} shot · ${bName(c)} AP / LAT · stick click live · grip next view`],
      ['#cfe8ff', 'The rod IS the needle: push it in the foam. Bone stops the virtual one'],
      ['#cfe8ff', 'Point at a button + trigger to press it. Screen: point + hold grip'],
      ['#cfe8ff', 'Layers, table, rod + block calibration: MR panel (right of screen)'],
      ['#cfe8ff', 'Calibrating: that controller\'s trigger = start / stop, A or X = next'],
      ['#ffd27a', 'EXIT MR: under the screen or on the MR panel (press twice)'],
    ];
    g.font = '27px sans-serif'; g.textBaseline = 'alphabetic';
    lines.forEach(([col, t], i) => { g.fillStyle = col; g.fillText(t, 20, 40 + i * 43); });
    this.helpTex.needsUpdate = true;
  }

  setHelp(on) {
    this.helpOn = on;
    const hp = this.xr.helpPlane;
    if (this.on) { hp.material.map = this.helpTex; hp.material.needsUpdate = true; hp.visible = on; }
    this.dirty = true;
  }

  // ---------- page (2D) controls: MR tab and the Enter MR button ----------
  buildPage() {
    const btn = $('mrbutton');
    btn.hidden = false;
    btn.addEventListener('click', () => this.enter());
    $('tabbtn-mr').hidden = false;
    document.querySelectorAll('[data-mrhand]').forEach((b) => b.addEventListener('click', () => this.setNeedleHand(b.dataset.mrhand)));
    document.querySelectorAll('[data-mrview]').forEach((b) => b.addEventListener('click', () => this.setPatientView(b.dataset.mrview)));
    $('mr-knee').addEventListener('click', () => this.importKnee());
    document.querySelectorAll('[data-mrstand]').forEach((b) => b.addEventListener('click', () => this.block.setStand(b.dataset.mrstand)));
    const st = C.SHIFT_STEP_MM, SH = { head: [st, 0], foot: [-st, 0], left: [0, st], right: [0, -st], none: [null, null] };
    document.querySelectorAll('[data-mrshift]').forEach((b) => b.addEventListener('click', () => this.block.shift(...SH[b.dataset.mrshift])));
    $('mr-skin0').addEventListener('click', () => this.block.resetSkin());
    $('mr-forget').addEventListener('click', () => this.block.forget());
    $('mr-export').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([exportJSON()], { type: 'application/json' }));
      a.download = 'spine-mr-settings.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      this.pageNote('Settings exported (spine-mr-settings.json).', true);
    });
    $('mr-import').addEventListener('click', () => $('mr-file').click());
    $('mr-file').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = importJSON(await f.text());
      e.target.value = '';
      this.applyView(); this.drawHelp();
      this.pageNote(r.ok ? 'Settings imported.' : `Not imported: ${r.reason}`, r.ok);
    });
    this.pageRefresh();
  }

  pageRefresh() {
    document.querySelectorAll('[data-mrhand]').forEach((b) => b.classList.toggle('sel', b.dataset.mrhand === settings.needleHand));
    document.querySelectorAll('[data-mrview]').forEach((b) => b.classList.toggle('sel', b.dataset.mrview === settings.patientView));
    document.querySelectorAll('[data-mrstand]').forEach((b) => b.classList.toggle('sel', b.dataset.mrstand === settings.standSide));
    const ul = $('mr-list');
    ul.innerHTML = '';
    const block = this.block.lines().filter((l) => l !== this.block.msg);
    for (const l of [...this.rodLines(), ...block]) {
      const li = document.createElement('li');
      li.className = l.ok === true ? 'ok' : l.ok === false ? 'bad' : '';
      li.textContent = `${l.ok === true ? '✓ ' : l.ok === false ? '✗ ' : '• '}${l.text}`;
      ul.appendChild(li);
    }
  }

  pageNote(text, ok = null) {
    const el = $('mr-note');
    el.textContent = text;
    el.className = ok === true ? 'ok' : ok === false ? 'bad' : '';
  }

  // ---------- every frame (from the main loop) ----------
  update(dt = 0.014) {
    if (!this.on || !this.renderer.xr.isPresenting) return;
    if (this.placeIn > 0 && --this.placeIn === 0) {
      const head = this.headPos();
      if (head) this.placeMonitor(head); else this.placeIn = 5;
    }
    this.block.update(performance.now() / 1000);
    this.updateCal(performance.now() / 1000);
    const j = this.block.job, touch = !!j && j.kind !== 'skin';
    if (touch !== !!this.stickerTouch) { this.stickerTouch = touch; this.applyView(); }   // the patient would cover the stickers
    this.updateMarkers();
    this.rodNeedle.update(dt, performance.now());      // after the block: the patient's place is current
    this.carmGrab.fade(this.headPos(), dt);
    const now = performance.now();
    if (this.dirty && now - this.lastDraw > 100) this.drawPanel();
  }
}
