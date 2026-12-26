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
    this.dirty = true; this.lastDraw = 0; this.placeIn = 0; this.exitArmed = -1e9;
    this.page = 'rod';         // MR panel page: 'inject' (the main one) | 'carm' (C-arm set-up) | 'view' (layers) | 'help' | SET-UP: 'rod' (rod calibration), 'block' (block + patient), 'needle'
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
    this.buildView2();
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
  /** The rod is at the needle in the skin: this controller's trigger and grip move the needle, its laser presses no button. */
  needleBusy(src) { return this.role(src) === 'needle' && this.needle.state === 'skin' && this.rodNeedle.near; }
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
      if (!pressed[C.BTN.trigger]) this.push = false; else if (edge(C.BTN.trigger)) this.push = true;   // not a trigger that pressed a panel button
      if (!pressed[C.BTN.grip]) this.pull = false;                // set in grabCarm: not a grip that moves the screen
      this.rodNeedle.btn = { push: this.push, grip: this.pull, value: src.gamepad.buttons[C.BTN.trigger].value };
      if (edge(C.BTN.a)) ctx.injectContrast();
      if (edge(C.BTN.stick)) ctx.toggleHideContrast();
      // stick up/down: nothing in MR (the rod advances the needle)
    }
  }
  /** Grip pressed: does this controller point at the C-arm (nearer than the screen)? Then it holds it. The needle's grip moves the needle. */
  grabCarm(src, c, screenDist) {
    if (this.role(src) === 'needle') return (this.pull = this.needleBusy(src) || screenDist === Infinity);
    if (!this.carmGrab.start(c, screenDist)) return false;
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
      monPos: xr.monitor.position.clone(), monQuat: xr.monitor.quaternion.clone(),
    };
    scene.background = null;                          // passthrough: the real room shows behind
    this.room.forEach((r) => { r.visible = false; });  // virtual floor and table (afterSoft() shows the table with the patient)
    this.room.slice(1).forEach((r) => this.simRoot.add(r));   // the table moves with the patient on the block
    this.carmModel.visible = settings.showCarm;
    if (this.setup.proc !== 'tfesi') this.ctx.setProc('tfesi');   // MR is for TFESI only
    const { rods, needleHand, block } = settings, rod = rods[needleHand];
    this.page = rod.hasTip && rod.hasAxis && block.has ? 'inject' : 'rod';   // everything calibrated: straight to the main page
    this.layout(true);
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
    this.carmGrab.held = null; this.carmGrab.setOpacity(1); this.carmGrab.show(true);
    if (this.ctx.isLive() !== s.live) this.ctx.toggleLive();
    xr.monitor.position.copy(s.monPos); xr.monitor.quaternion.copy(s.monQuat);   // VR keeps its own screen place
    this.ctx.setTwo(false);
    this.layout(false);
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
    if (this.on) this.layout(true);
    this.pageNote(`Needle controller: ${h}. The ${other(h)} controller has the C-arm controls.`);
  }

  /** The wrist buttons (VR only: the MR panel has all buttons) go on the left controller. */
  placeWrist() {
    const s = this.ctrl.find((x) => x.source && x.source.handedness === 'left'), mesh = this.xr.wristBar.mesh;
    if (this.on) mesh.removeFromParent(); else if (s && mesh.parent !== s.g) s.g.add(mesh);
  }

  // ---------- C-arm screen: low, just beyond the far side of the block, so the picture and the needle are seen together ----------
  /** MR: one picture and one panel, on the C-arm hand's side (nothing moves under the laser when 2 VIEWS adds the second picture).
   *  VR: the screen, set-up panel, help card and buttons of src/xr.js, as they were. */
  layout(on) {
    const { monitor, parts, panel, monBar, helpPlane } = this.xr, P = this.panel.mesh, k = C.PICTURE_M;
    const vrOnly = [panel.mesh, monBar.mesh, helpPlane], side = settings.needleHand === 'right' ? 1 : -1;
    const box = (m, w, h, y) => { const g = m.geometry.parameters; m.scale.set(on ? w / g.width : 1, on ? h / g.height : 1, 1); m.position.y = y; };
    box(parts.screen, k, k, C.MONITOR_SCREEN_Y_IN_GROUP_M);
    box(parts.bezel, k + 0.02, k + 0.02, on ? C.MONITOR_SCREEN_Y_IN_GROUP_M : -0.16);
    box(parts.msg, k, k * 0.156, on ? C.MONITOR_SCREEN_Y_IN_GROUP_M + k / 2 + 0.05 : 0.36);
    for (const m of vrOnly) if (on) m.removeFromParent(); else monitor.add(m);
    this.view2.removeFromParent();
    if (!on) { P.removeFromParent(); return; }
    P.position.set(-side * C.MR_PANEL_X_M, C.MONITOR_SCREEN_Y_IN_GROUP_M, C.MR_PANEL_Z_M);
    P.rotation.y = side * C.MR_PANEL_TURN_RAD;
    this.view2.position.set(side * C.VIEW2_X_M, C.MONITOR_SCREEN_Y_IN_GROUP_M, C.VIEW2_Z_M);
    this.view2.rotation.y = -side * C.VIEW2_TURN_RAD;
    monitor.add(P);
    if (this.ctx.two.on) monitor.add(this.view2);
  }

  /** 2 VIEWS: the first picture shows the saved C-arm position, the second (made here) its lateral. */
  buildView2() {
    this.twoTex = this.ctx.two.cv.map((cv) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; });
    this.oneTex = this.xr.parts.screen.material.map;
    this.view2 = new THREE.Group();
    const k = C.PICTURE_M, bezel = new THREE.Mesh(new THREE.BoxGeometry(k + 0.02, k + 0.02, 0.03), this.xr.parts.bezel.material);
    bezel.position.z = -0.017;
    this.view2.add(bezel, new THREE.Mesh(new THREE.PlaneGeometry(k, k), new THREE.MeshBasicMaterial({ map: this.twoTex[1] })));
  }

  /** From src/main.js: 2 VIEWS switched on or off (also off when the C-arm is moved). */
  twoChanged(on) {
    this.xr.parts.screen.material.map = on ? this.twoTex[0] : this.oneTex;
    if (this.on) this.layout(true);
    this.dirty = true;
  }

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
    m.position.copy(top).addScaledVector(far, C.BLOCK_HALF_WIDTH_M + C.MONITOR_BEYOND_FAR_EDGE_M);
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

  /** RAW grip pose of a controller this frame (never smoothed), or null if it is not tracked / only guessed (guess: then take the guess). */
  rawGrip(hand, guess = false) {
    const src = this.source(hand), fr = this.renderer.xr.getFrame(), ref = this.renderer.xr.getReferenceSpace();
    if (!src || !src.gripSpace || !fr || !ref) return null;
    let p = null;
    try { p = fr.getPose(src.gripSpace, ref); } catch (e) { return null; }
    if (!p || (p.emulatedPosition && !guess)) return null;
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
      const ball = new THREE.Mesh(new THREE.SphereGeometry(C.ROD_MARKER_RADIUS_M, 16, 12), new THREE.MeshBasicMaterial({ color: 0x3fe07a, depthTest: false }));   // seen through the solid patient
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]),
        new THREE.LineBasicMaterial({ color: 0x3fe07a, transparent: true, opacity: 0.6, depthTest: false }));
      ball.renderOrder = line.renderOrder = 20;
      g.add(ball, line);
      g.visible = false;
      this.scene.add(g);
      this.markers[h] = { g, ball, line };
    }
  }

  updateMarkers() {
    for (const h of HANDS) {
      const m = this.markers[h], rod = this.rodOf(h);
      const away = this.needle.state === 'skin' && !this.rodNeedle.near;   // the needle was let go: show where the rod is
      const covered = this.needle.model.visible && !away && !this.cal && this.page !== 'rod';   // the virtual needle lies there instead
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
    if (!cal && this.page === 'inject') return this.injectLines();
    if (!cal && this.page === 'carm') return this.xr.panel.lines;   // the set-up coach (src/setup.js)
    if (!cal && this.page === 'help') return this.helpLines();
    if (!cal && this.page === 'view') return [{ ok: null, text: 'Press a layer to see it. PATIENT: HIDDEN on the INJECT page hides the patient and the table.' },
      { ok: null, text: `C-ARM MODEL: point at it with the ${UPPER(other(settings.needleHand))} controller (the laser turns yellow) and hold GRIP. Detector or tube: swing it. The C: slide it.` }];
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

  /** INJECT page: what the needle does now, in short lines. */
  injectLines() {
    const n = this.needle, R = this.rodNeedle, ctx = this.ctx, out = [];
    if (R.why) out.push({ ok: false, text: R.why });
    else if (!R.tracked) out.push({ ok: false, text: `${C.MSG_LOST}.` });
    else if (n.state === 'skin') {
      out.push({ ok: !n.boneContact, text: `${n.depth ? `Needle ${n.depth.toFixed(0)} mm deep` : 'Needle on the skin'}${n.boneContact ? ': BONE' : ''} · notch ${n.notchClock()} o'clock` });
      out.push({ ok: null, text: 'Hold TRIGGER: it goes in by itself (press harder = faster).' });
      out.push({ ok: null, text: R.near ? 'Hold GRIP: slide, pull back, lift off.' : n.depth ? 'Hold GRIP and lift your hand: it comes out.' : 'Hold GRIP: the needle comes back to your rod.' });
    }
    else if (R.waitOut) out.push({ ok: false, text: 'Pull the rod out of the foam, then push it in again.' });
    else out.push({ ok: null, text: 'Needle out of the skin: touch the skin, the tip sticks there.' });
    const sv = ctx.savedLabel();
    if (ctx.two.on) out.push({ ok: null, text: 'Two views: saved and lateral. Move the C-arm to go back to one.' });
    else out.push({ ok: null, text: sv ? `Saved view: ${sv}` : 'No saved view: aim the C-arm, then press SAVE VIEW.' });
    return out;
  }

  helpLines() {
    const n = settings.needleHand, c = other(n), T = (text) => ({ ok: null, text });
    return [T(`${UPPER(n)} controller = needle. Touch the skin: the tip sticks. Hold TRIGGER: goes in by itself. Hold GRIP: slide, pull back, lift off.`),
      T(`${UPPER(n)}: ${aName(n)} = inject contrast. Stick left / right: turn the hub. Stick click: hide contrast.`),
      T(`${UPPER(c)} controller = C-arm. Stick: rotate and tilt. Trigger + stick: slide.`),
      T(`${UPPER(c)}: ${aName(c)} = shot, ${bName(c)} = AP / lateral, stick click = live, grip = next layer.`),
      T('Hold the C-arm model with GRIP to move it (not seen while the needle is at the patient). GRIP also moves the screen.'),
      T('Buttons: point the laser, the button grows, press the trigger.'),
      T('SET-UP, once: 1 RODS, then 2 BLOCK + PATIENT. While calibrating: that trigger = start / stop, A or X = next.')];
  }

  // ---------- MR panel: INJECT (a few big buttons), C-ARM, LAYERS, SET-UP (rods, block, needle), HELP ----------
  buildPanel() {
    const [w, h] = C.MR_PANEL_PX, P = new VRPanel(w, h, C.MR_PANEL_WIDTH_M), ctx = this.ctx, B = this.block, step = C.SHIFT_STEP_MM;
    this.panel = P;
    P.textPx = 28;
    const M = 20, GAP = 14, idle = () => !this.cal, on = (page) => () => idle() && this.page === page;
    const isSetup = () => ['rod', 'block', 'needle'].includes(this.page), blockJob = () => !!(this.cal && this.cal.kind === 'block');
    // a row of buttons of the same width: [id, label, click, isOn, tint]
    const row = (y, bh, when, defs) => defs.forEach(([id, label, click, isOn, tint], i) => {
      const bw = (w - 2 * M - (defs.length - 1) * GAP) / defs.length;
      P.button(id, M + i * (bw + GAP), y, bw, bh, label, () => { click(); this.dirty = true; }, isOn);
      Object.assign(P.widgets[P.widgets.length - 1], { when, tint });
    });
    const head = (y, when, label) => { P.heading(`h_${label}`, M, y, label); P.widgets[P.widgets.length - 1].when = when; };
    const slider = (y, when, ...a) => { P.slider(a[0], 50, y, w - 100, 48, ...a.slice(1)); P.widgets[P.widgets.length - 1].when = when; };
    const go = (page) => () => { this.page = page; }, at = (page) => () => this.page === page;
    row(16, 72, idle, [['pg_inject', 'INJECT', go('inject'), at('inject')], ['pg_carm', 'C-ARM', go('carm'), at('carm')], ['pg_view', 'LAYERS', go('view'), at('view')],
      ['pg_setup', 'SET-UP', () => { if (!isSetup()) this.page = 'rod'; }, isSetup], ['pg_help', 'HELP', go('help'), at('help')]]);
    for (const k of P.widgets) k.onTint = '#2563a8';                                     // pages blue, choices green
    // INJECT
    let q = on('inject');
    head(124, q, 'X-RAY');
    row(136, 112, q, [['shot', 'SHOT', () => ctx.shot(), undefined, '#8f2a22'], ['live', 'LIVE', () => ctx.toggleLive(), () => ctx.isLive()], ['two', '2 VIEWS', () => ctx.setTwo(!ctx.two.on), () => ctx.two.on]]);
    head(286, q, 'C-ARM POSITION');
    row(298, 92, q, [['ap', 'AP', () => ctx.setupCheck('AP')], ['lat', 'LATERAL', () => ctx.setupCheck('LAT')],
      ['save', 'SAVE VIEW', () => { ctx.saveCArm(); this.xr.say(`Saved view: ${ctx.savedLabel()}`, 2); }],
      ['saved', 'GO TO SAVED', () => { if (!ctx.gotoSavedCArm()) this.xr.say('No saved view yet. Press SAVE VIEW first.', 3); }]]);
    head(428, q, 'PATIENT');
    row(440, 78, q, C.PATIENT_VIEWS.map((v) => [`pv_${v}`, v.toUpperCase(), () => this.setPatientView(v), () => settings.patientView === v]));
    head(556, q, 'CONTRAST AND NEEDLE');
    row(568, 78, q, [['c_hide', 'HIDE CONTRAST', () => ctx.toggleHideContrast(), () => ctx.contrastHidden()], ['clear', 'CLEAR CONTRAST', () => ctx.clearContrast()], ['n_new', 'NEW NEEDLE', () => this.rodNeedle.removeNeedle()]]);
    row(912, 70, q, [['screen', 'SCREEN HERE', () => { const hp = this.headPos(); if (hp) this.placeMonitor(hp); }], ['exit', 'EXIT MR', () => this.exitPress(), undefined, '#8f2a22']]);
    // C-ARM
    q = on('carm');
    row(104, 70, q, [...['L3', 'L4', 'L5'].map((r) => [`root${r}`, `${r} ROOT`, () => ctx.setRoot(r), () => ctx.setup.root === r]),
      ...[['L', 'LEFT'], ['R', 'RIGHT']].map(([sd, t]) => [`side${sd}`, t, () => ctx.setSide(sd), () => ctx.setup.side === sd])]);
    const deg = (a, b) => (v) => (Math.abs(v) < 0.25 ? '0°' : `${Math.abs(v).toFixed(1)}° ${v > 0 ? a : b}`), half = (v) => Math.round(v * 2) / 2;
    slider(222, q, 'tilt', 'Tilt', -45, 45, () => ctx.carm.tilt, (v) => ctx.setTilt(half(v)), deg('cranial', 'caudal'));
    slider(316, q, 'obl', 'Oblique', -95, 95, () => ctx.carm.obl, (v) => ctx.setObl(half(v)), deg('left', 'right'));
    slider(410, q, 'pos', 'Along the spine', -100, 100, () => ctx.along(), (v) => ctx.setAlong(Math.round(v)), (v) => `${Math.abs(v).toFixed(0)} mm ${v >= 0 ? 'head' : 'feet'}`);
    row(478, 70, q, [['centre', 'CENTRE ON THE ROOT', () => ctx.setupCentre()], ['plate', '', () => ctx.setPlate(ctx.setup.plate === 'upper' ? 'lower' : 'upper')]]);
    // LAYERS
    q = on('view');
    const layer = (i) => [`v_${i}`, VIEWS[i].name.toUpperCase(), () => this.showLayer(i), () => settings.patientView !== 'hidden' && this.soft.view === i], all = VIEWS.map((v, i) => i);
    head(124, q, 'SEE-THROUGH LAYERS');
    for (let i = 0; i < all.length; i += 4) row(136 + i / 4 * 98, 84, q, all.slice(i, i + 4).map(layer));
    head(370, q, 'IN THE ROOM');
    row(382, 84, q, [['v_carm', 'C-ARM MODEL', () => this.toggleCarm(), () => settings.showCarm],
      ['v_table', 'TABLE', () => { settings.showTable = !settings.showTable; changed(); this.applyView(); }, () => settings.showTable], ['v_outline', 'BLOCK OUTLINE', () => B.toggleOutline(), () => settings.showOutline]]);
    // SET-UP
    row(104, 60, () => idle() && isSetup(), [['pg_rod', '1 RODS', go('rod'), at('rod')], ['pg_block', '2 BLOCK + PATIENT', go('block'), at('block')], ['pg_needle', '3 NEEDLE', go('needle'), at('needle')]]);
    for (const k of P.widgets.slice(-3)) k.onTint = '#2563a8';
    q = on('rod');
    row(186, 68, q, HANDS.map((hd) => [`nh_${hd}`, `NEEDLE IN ${UPPER(hd)} HAND`, () => this.setNeedleHand(hd), () => settings.needleHand === hd]));
    row(268, 68, q, HANDS.map((hd) => [`ch_${hd}`, `ROD ON ${UPPER(hd)} CONTROLLER`, () => { this.calHand = hd; }, () => this.calHand === hd]));
    row(350, 84, q, [['calib', 'CALIBRATE', () => this.startCalib(this.calHand)], ['check', 'TIP CHECK', () => this.startCheck(this.calHand)], ['knee', 'FROM KNEE APP', () => this.importKnee()]]);
    q = on('block');
    row(186, 84, q, [['b_cal', 'CALIBRATE BLOCK', () => this.startBlock('cal')], ['b_check', 'CHECK STICKER 1', () => this.startBlock('check')], ['b_saved', 'USE SAVED', () => B.useSaved()]]);
    row(284, 68, q, ['left', 'right'].map((sd) => [`st_${sd}`, `I STAND ON PATIENT'S ${UPPER(sd)}`, () => B.setStand(sd), () => settings.standSide === sd]));
    row(366, 68, q, [['head', 'HEAD 2 cm', step, 0], ['foot', 'FEET 2 cm', -step, 0], ['left', 'PT LEFT 2 cm', 0, step], ['right', 'PT RIGHT 2 cm', 0, -step],
      ['none', 'NO SHIFT', null, null]].map(([id, t, dh, dl]) => [`sh_${id}`, t, () => B.shift(dh, dl)]));
    row(448, 68, q, [['b_skin', 'MATCH SKIN HERE', () => this.startBlock('skin')], ['b_skin0', 'RESET SKIN', () => B.resetSkin()]]);
    q = on('needle');
    row(186, 76, q, [['len', '', () => this.toggleNeedleLength()], ['curve', 'BENT TIP', () => ctx.setCurved(!this.needle.curved), () => this.needle.curved], ['n_remove', 'REMOVE NEEDLE', () => this.rodNeedle.removeNeedle()]]);
    slider(318, q, 'flex', 'Needle bend', 0, 100, () => this.needle.flex * 100, (v) => { ctx.setFlex(v); this.dirty = true; }, (v) => (v < 2.5 ? '0% (rigid)' : v > 97.5 ? '100% (normal)' : `${Math.round(v / 5) * 5}%`));
    row(390, 68, q, [['n_smooth', 'SMOOTHING', () => { settings.filter.on = !settings.filter.on; this.rodNeedle.filter.reset(); changed(); }, () => settings.filter.on],
      ['n_debug', 'DEBUG', () => { settings.showDebug = !settings.showDebug; changed(); }, () => settings.showDebug]]);
    // a calibration or touch is running: only these
    row(24, 100, () => !!this.cal && !blockJob(), [['next', 'NEXT', () => this.calNext()], ['cancel', 'CANCEL', () => this.cancelCal()]]);
    row(24, 100, blockJob, [['b_cancel', 'CANCEL', () => this.cancelCal()]]);
    this.xr.addPanel(P, () => this.drawPanel());
  }

  drawPanel() {
    const P = this.panel, W = (id) => P.widgets.find((k) => k.id === id);
    W('len').label = `NEEDLE ${this.needle.length === 89 ? '3.5' : '5'} INCH`;
    W('exit').label = performance.now() - this.exitArmed < 4000 ? 'PRESS AGAIN' : 'EXIT MR';
    W('plate').label = this.ctx.setup.plate === 'upper' ? 'SQUARE: UPPER VERTEBRA' : 'SQUARE: LOWER VERTEBRA';
    P.lines = this.panelLines();
    P.textTop = this.cal ? 180 : { inject: 700, carm: 600, view: 520, help: 140, rod: 486, block: 566, needle: 508 }[this.page];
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
      this.applyView();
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
    if (this.ctx.two.stamp !== this.twoStamp) { this.twoStamp = this.ctx.two.stamp; this.twoTex.forEach((t) => { t.needsUpdate = true; }); }
    if (this.page === 'inject' && !this.cal) { const sig = this.injectLines().map((l) => l.text).join('|') + this.ctx.isLive() + this.ctx.contrastHidden(); if (sig !== this.sig) { this.sig = sig; this.dirty = true; } }
    if (this.coach !== this.xr.panel.lines) { this.coach = this.xr.panel.lines; if (this.page === 'carm') this.dirty = true; }
    const now = performance.now();
    if (this.dirty && now - this.lastDraw > 100) this.drawPanel();
  }
}
