// Emulated Quest 3 MR session (Meta's IWER): enter MR, controller roles, rod calibration (pivot + spin), tip check,
// block calibration (stickers, shift, stand side, skin match, sticker 1 check), the rod drives the needle (entry, depth, re-aim,
// lean limit, bone stop + overshoot message, withdraw, leave the skin, jitter, contrast, lost controller, skin marker; session 4:
// needle removed by a shift and no new needle until the rod comes out, REMOVE NEEDLE, fully in, the 5-inch needle),
// exit, anchor restore in the next session.
// Setup once: npm install --no-save iwer@2.9.2      Run: node tests/browser/mrsession.cjs   (about 1 minute)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const OUT = (process.env.OUT || require('os').tmpdir()) + '/';
const IWER = fs.readFileSync(process.env.IWER || path.join(ROOT, 'node_modules/iwer/build/iwer.min.js'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

// page-side helpers: quaternion maths and a per-frame pose driver for the emulated controllers
const HELPERS = `
window.Q = {
  aa: (ax, a) => { const n = Math.hypot(...ax), s = Math.sin(a / 2); return [ax[0] / n * s, ax[1] / n * s, ax[2] / n * s, Math.cos(a / 2)]; },
  mul: (a, b) => [a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1], a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
                  a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3], a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2]],
  rot: (q, v) => { const [x, y, z, w] = q, ix = w*v[0] + y*v[2] - z*v[1], iy = w*v[1] + z*v[0] - x*v[2], iz = w*v[2] + x*v[1] - y*v[0], iw = -x*v[0] - y*v[1] - z*v[2];
    return [ix*w + iw*-x + iy*-z - iz*-y, iy*w + iw*-y + iz*-x - ix*-z, iz*w + iw*-z + ix*-y - iy*-x]; },
};
window.drive = (fn) => { cancelAnimationFrame(window.__did); const t0 = performance.now();
  const loop = () => { fn((performance.now() - t0) / 1000, window.__xrd); window.__did = requestAnimationFrame(loop); }; loop(); };
window.setPose = (hand, p, q) => { const c = window.__xrd.controllers[hand]; c.position.set(...p); c.quaternion.set(...q); };
window.tap = (hand, id) => { const c = window.__xrd.controllers[hand]; c.updateButtonValue(id, 1); setTimeout(() => c.updateButtonValue(id, 0), 200); };
`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/ReadPixels|IWER|Can't change size while VR/.test(m.text()))) errs.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
  await page.route('http://app.test/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname), file = ROOT + path;
    if (!file.startsWith(ROOT + '/') || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: TYPES[path.slice(path.lastIndexOf('.'))] || 'application/octet-stream' });
  });
  await page.addInitScript(IWER);
  await page.addInitScript(`const d = new IWER.XRDevice(IWER.metaQuest3); d.installRuntime({ forceInstall: true }); window.__xrd = d;
    // TEST ONLY: the emulator marks every controller pose as emulatedPosition (no real 6-DoF tracking). A real Quest 3
    // reports tracked controllers as emulatedPosition = false, so make the emulator say so too.
    const gp = XRFrame.prototype.getPose;
    XRFrame.prototype.getPose = function (...a) { const p = gp.apply(this, a); if (p) Object.defineProperty(p, 'emulatedPosition', { value: !!window.__emu }); return p; };   // window.__emu = true: a controller the headset lost
    // TEST ONLY: the emulator's persistent anchors use crypto.randomUUID, which a plain-http test page does not have
    // (the real app runs on https, where it exists).
    if (!crypto.randomUUID) crypto.randomUUID = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (Math.random() * 16) >> (c / 4)).toString(16));`);
  await page.addInitScript(HELPERS);
  await page.goto(`http://app.test/${process.env.APP || ''}index.html?mr=1`);   // APP=new-ct/ tests the copy with the new CT
  await page.waitForFunction(() => document.getElementById('loading').classList.contains('hide'), null, { timeout: 180000 });
  const step = async (name, fn, arg) => { const r = await page.evaluate(fn, arg); console.log(name, JSON.stringify(r)); return r; };
  const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };

  let r = await step('available', () => ({ mr: !!window.sim.mr, mrBtn: !document.getElementById('mrbutton').hidden }));
  ok(r.mr && r.mrBtn, 'MR offered with the emulated Quest 3');

  // both controllers point down (their lasers miss the panels)
  await page.evaluate(() => { const down = Q.aa([1, 0, 0], -Math.PI / 2); setPose('right', [0.25, 1.0, -0.2], down); setPose('left', [-0.25, 1.0, -0.2], down); });
  await page.evaluate(() => window.sim.mr.enter());
  await page.waitForTimeout(1500);
  r = await step('in MR', () => {
    const s = window.sim, mr = s.mr, xr = s.renderer.xr;
    return { presenting: xr.isPresenting, mode: xr.getSession() && xr.getSession().environmentBlendMode, active: mr.active(), bg: s.scene.background,
      panelOn: !!mr.panel.mesh.parent, mon: mr.xr.monitor.position.toArray().map((v) => +v.toFixed(2)), help: mr.view2 ? !mr.xr.helpPlane.parent && !mr.xr.panel.mesh.parent : mr.xr.helpPlane.material.map === mr.helpTex,
      patient: mr.soft.patient.visible, wristOn: mr.view2 ? (mr.xr.wristBar.mesh.parent ? 'shown' : 'one panel') : mr.xr.wristBar.mesh.parent && mr.ctrl.find((c) => c.g === mr.xr.wristBar.mesh.parent).source.handedness };
  });
  ok(r.presenting && r.mode === 'alpha-blend' && r.active, `immersive-ar session started (blend ${r.mode})`);
  ok(r.bg === null && r.panelOn && r.help, 'transparent background, MR panel and MR help card shown');
  ok(r.patient === false, 'patient HIDDEN by default');
  ok(r.mon[2] < -0.5 && r.mon[1] > 1.2, `C-arm screen placed beyond the target (${r.mon})`);
  const ONE = r.wristOn === 'one panel';   // new-ct/: one panel beside the picture, no wrist buttons
  ok(ONE || r.wristOn === 'left', ONE ? 'one panel: no wrist buttons, no set-up panel, no help card' : 'wrist buttons on the C-arm controller (left)');

  // C-arm controller (left): X shot, Y AP/LAT, stick click live, grip view. Needle controller (right): trigger inject
  // new-ct/: the needle tip sticks to the skin, the trigger drives it in, grip slides it and takes it out, A = contrast (more: mrstick.cjs)
  const STICK = await page.evaluate(() => !!window.sim.mr.rodNeedle.btn), INJ = STICK ? 'a-button' : 'trigger';
  // hold('trigger'): a test hand on the trigger, it presses until the needle is as deep as the rod tip (window.__need = mm still to go)
  const hold = (id) => STICK && page.evaluate((h) => { const c = window.__xrd.controllers.right; window.__servo = h === 'trigger';
    c.updateButtonValue('trigger', 0); c.updateButtonValue('squeeze', h === 'squeeze' ? 1 : 0);
    if (window.__need === undefined) { window.__need = 0; const f = () => { const n = window.sim.needle, R = window.sim.mr.rodNeedle;
      window.__need = window.__servo && n.state === 'skin' && !n.boneContact && n.depth < n.length - 0.01 ? R.tipSim.clone().sub(n.E).dot(n.inDir) * 1000 - n.depth : 0;
      if (window.__servo) c.updateButtonValue('trigger', n.boneContact || (n.state === 'skin' && n.depth > n.length - 0.01) ? 1 : window.__need > 0.3 ? Math.min(1, 0.05 + window.__need / 8) : 0);
      requestAnimationFrame(f); }; f(); } }, id);
  const shots0 = await page.evaluate(() => window.sim.state.shots);
  await page.evaluate(() => tap('left', 'x-button')); await page.waitForTimeout(500);
  await page.evaluate(() => tap('left', 'y-button')); await page.waitForTimeout(500);
  const live0 = await page.evaluate(() => window.sim.state.live);   // new-ct/: MR starts live
  await page.evaluate(() => tap('left', 'thumbstick')); await page.waitForTimeout(500);
  await page.evaluate(() => tap('left', 'squeeze')); await page.waitForTimeout(500);
  await page.evaluate((b) => tap('right', b), INJ); await page.waitForTimeout(500);
  r = await step('roles', () => ({ shots: window.sim.state.shots, obl: window.sim.carm.obl, live: window.sim.state.live, view: window.sim.soft.view,
    cread: document.getElementById('cread').textContent }));
  ok(r.shots === shots0 + 1, 'left X = SHOT');
  ok(r.obl === -90, 'left Y = AP/LAT');
  ok(r.live === !live0, 'left stick click = LIVE on / off');
  ok(r.view === 1, 'left grip = next anatomy view');
  ok(/needle tip/.test(r.cread), `right ${INJ} = inject contrast (asks for the needle first)`);
  await page.evaluate(() => { tap('left', 'thumbstick'); });
  await page.waitForTimeout(400);

  // LAYERS page (new-ct/ only so far): every layer button shows its layer, the table comes with the patient, its leg reaches the floor
  if (await page.evaluate(() => window.sim.mr.panel.widgets.some((k) => k.id === 'v_table'))) {
    r = await step('layers', () => { const s = window.sim, m = s.mr, W = (id) => m.panel.widgets.find((k) => k.id === id), [, table, , leg] = m.room;
      const views = s.VIEWS.map((v, i) => { W(`v_${i}`).onClick(); return s.soft.patient.visible && W(`v_${i}`).isOn() && s.soft.skinMat.opacity === v.skin && v.show.every((n) => !s.soft.parts[n] || s.soft.parts[n].visible); });
      const on = table.visible && table.parent === s.simRoot; W('v_table').onClick(); const off = !table.visible; W('v_table').onClick();
      s.simRoot.position.y = 0.1; m.fitLeg(); s.simRoot.updateMatrixWorld(true); const b = new s.camera.position.constructor(0, -0.375, 0).applyMatrix4(leg.matrixWorld).y;
      s.simRoot.position.y = 0; m.fitLeg(); m.setPatientView('hidden'); return { views, on, off, legFloor: b, hid: !table.visible }; });
    ok(r.views.every(Boolean), 'every layer button shows its layer');
    ok(r.on && r.off && r.hid && Math.abs(r.legFloor) < 1e-6, 'table: moves with the patient, button, hidden with the patient, leg on the floor');
  }

  // C-arm model in MR (new-ct/ only so far): hold it with the left grip. Detector = swing, the C = slide, off = grip is "next view" again
  if (await page.evaluate(() => window.sim.mr.panel.widgets.some((k) => k.id === 'v_carm'))) {
    const at = (x, y, z) => page.evaluate((o) => { const i = window.sim.carm.iso0 || (window.sim.carm.iso0 = window.sim.carm.iso.clone()); setPose('left', [i.x + o[0], i.y + o[1], i.z + o[2]], [0, 0, 0, 1]); }, [x, y, z]).then(() => page.waitForTimeout(300));
    const grip = (v) => page.evaluate((k) => window.__xrd.controllers.left.updateButtonValue('squeeze', k), v).then(() => page.waitForTimeout(300));
    const get = (name) => step(name, () => { const s = window.sim, c = s.carm, d = c.iso.clone().sub(c.iso0), g = s.mr.carmGrab.held; return { obl: c.obl, tilt: c.tilt, d: d.toArray(), held: g && g.part, on: c.model.visible, view: s.soft.view, laser: s.mr.ctrl.find((k) => k.source && k.source.handedness === 'left').c.userData.line.material.opacity }; });
    await page.evaluate(() => { window.sim.setPreset('AP'); window.sim.mr.setPatientView('ghost'); });
    const near = (x, y, t) => Math.abs(x - y) < t, ang = (z, x = 0) => Math.atan2(z, Math.hypot(0.445, x)) * 180 / Math.PI;
    await at(0, 0.445, 0.6); const a0 = await get('point at the detector'); await grip(1);
    await at(0, 0.445, 0.7); const a1 = await get('detector 10 cm to the left side');
    await at(0.1, 0.445, 0.7); const a2 = await get('detector 10 cm to the feet');
    await at(0, 0.445, 1.6); await at(0, -0.6, 0.8); const a3 = await get('past the lateral, under the table'); await at(0, 0.445, 0.6); const a4 = await get('back');
    ok(a0.on && a0.laser === 0.9 && a1.held === 'detector' && a1.view === a0.view, 'C-arm shown in MR, yellow laser, grip holds the detector (the layer stays)');
    ok(near(a1.obl, ang(0.255) - ang(0.155), 0.3) && near(a1.tilt, 0, 0.1), `detector swings with the hand: oblique ${a1.obl.toFixed(1)}`);
    ok(near(a2.tilt, -Math.atan2(0.1, 0.445) * 180 / Math.PI, 0.3), `detector to the feet = caudal tilt ${a2.tilt.toFixed(1)}`);
    ok(a3.obl === 95 && near(a3.tilt, 0, 0.1) && near(a4.obl, 0, 0.1) && near(a4.tilt, 0, 0.1), 'past the limit (95) and back: the C comes back with the hand');
    await grip(0); await at(0, 0.445, 0.8); const a5 = await get('let go'); ok(!a5.held && near(a5.obl, 0, 0.1), 'grip released: the C-arm stays');
    await at(0, -0.085, 0.6); await grip(1); await at(0.05, -0.085, 0.63); const b1 = await get('the C held: 5 cm to the feet, 3 cm to the left'); await grip(0);
    ok(b1.held === 'c' && near(b1.d[0], 0.05, 0.001) && near(b1.d[1], 0, 0.001) && near(b1.d[2], 0.03, 0.001) && near(b1.obl, 0, 0.01), 'the C slides with the hand, no turn');
    await page.screenshot({ path: OUT + 'mr-carm.png' });
    await page.evaluate(() => { const s = window.sim; s.carm.iso.copy(s.carm.iso0); s.moveCArm(0, 0); s.mr.toggleCarm(); });
    await page.evaluate(() => setPose('left', [-0.25, 1.0, -0.2], Q.aa([1, 0, 0], -Math.PI / 2))); await page.waitForTimeout(300);
    await grip(1); await grip(0); const b2 = await get('C-ARM off'); ok(!b2.on && !b2.held && b2.view !== a0.view, 'C-ARM off: hidden, grip = next layer');
    await page.evaluate(() => { const m = window.sim.mr; m.toggleCarm(); m.setPatientView('hidden'); });
    await page.waitForTimeout(300);
  }

  // ---------- rod calibration of the RIGHT controller: pivot, then spin ----------
  const TIP = [0.02, -0.03, -0.165], DENT = [0.3, 0.85, -0.25];
  await page.evaluate(() => window.sim.mr.startCalib('right'));
  await page.evaluate(({ TIP, DENT }) => {
    const base = Q.aa([1, 0, 0], -Math.PI / 2);
    drive((t) => { const ph = 2 * Math.PI * t / 2, q = Q.mul(Q.aa([Math.cos(ph), 0, Math.sin(ph)], 20 * Math.PI / 180), base);
      const v = Q.rot(q, TIP); setPose('right', [DENT[0] - v[0], DENT[1] - v[1], DENT[2] - v[2]], q); });
  }, { TIP, DENT });
  await page.waitForTimeout(500);
  await page.evaluate(() => tap('right', 'trigger'));
  await page.waitForTimeout(11000);
  await page.evaluate(() => tap('right', 'trigger'));
  await page.waitForTimeout(800);
  r = await step('pivot', () => { const m = window.sim.mr, c = m.cal; return { step: c.c.step, phase: c.c.phase, pass: c.pass, rms: c.c.result && c.c.result.rmsMM, n: c.c.result && c.c.result.n,
    reason: c.c.result && c.c.result.reason, nSamples: c.c.samples.length, live: c.c.live, lines: m.panelLines().map((l) => l.text).slice(0, 9),
    saved: (JSON.parse(localStorage.getItem('spine-mr-settings-v1')) || { rods: {} }).rods.right || {} }; });
  ok(r.pass === true && r.saved.hasTip && r.saved.source === 'own', `tip calibration PASS and saved (RMS ${r.rms && r.rms.toFixed(2)} mm, ${r.n} samples)`);
  const tipW = await page.evaluate(() => { const m = window.sim.mr, g = m.ctrl.find((c) => c.source && c.source.handedness === 'right').g;
    return g.position.clone().copy(new g.position.constructor().fromArray(m.cal.staging.tipM).applyQuaternion(g.quaternion).add(g.position)).toArray(); });
  const tipErr = Math.hypot(...tipW.map((x, i) => x - DENT[i])) * 1000;
  ok(tipErr < 1, `calibrated tip lands on the dent (${tipErr.toFixed(2)} mm)`);

  await page.evaluate(() => tap('right', 'a-button'));        // A: next step
  await page.waitForTimeout(500);
  await page.evaluate(({ TIP, DENT }) => {
    const base = Q.aa([1, 0, 0], -Math.PI / 2), n = Math.hypot(...TIP), axL = TIP.map((x) => x / n), d = Q.rot(base, axL);
    drive((t) => { const q = Q.mul(Q.aa(d, 60 * Math.PI / 180 * Math.sin(2 * Math.PI * t / 3)), base);
      const v = Q.rot(q, TIP); setPose('right', [DENT[0] - v[0], DENT[1] - v[1], DENT[2] - v[2]], q); });
  }, { TIP, DENT });
  await page.waitForTimeout(500);
  await page.evaluate(() => tap('right', 'trigger'));
  await page.waitForTimeout(11000);
  await page.evaluate(() => tap('right', 'trigger'));
  await page.waitForTimeout(800);
  r = await step('axis', () => { const c = window.sim.mr.cal; return { step: c.c.step, pass: c.pass, err: c.c.result && c.c.result.errDeg, twist: c.c.result && c.c.result.twistDeg,
    reason: c.c.result && c.c.result.reason, saved: (JSON.parse(localStorage.getItem('spine-mr-settings-v1')) || { rods: {} }).rods.right || {} }; });
  ok(r.pass === true && r.saved.hasAxis, `rod direction PASS and saved (error ${r.err && r.err.toFixed(2)}°, twist ${r.twist && r.twist.toFixed(0)}°) ${r.reason || ''}`);
  const axErr = Math.acos(Math.min(1, r.saved.axis.reduce((s, x, i) => s + x * TIP[i] / Math.hypot(...TIP), 0))) * 180 / Math.PI;
  console.log(`  axis vs simulated rod: ${axErr.toFixed(2)}° (grip frame of the emulator may differ from the set pose)`);
  await page.evaluate(() => tap('right', 'a-button'));        // A: finish
  await page.waitForTimeout(500);
  r = await step('done', () => ({ cal: window.sim.mr.cal, lines: window.sim.mr.panel.lines.map((l) => l.text) }));
  ok(r.cal === null && r.lines.some((l) => /RIGHT rod \(needle\).*direction/.test(l)), 'calibration finished, rod summary shown');

  // ---------- tip check: rock 3 s ----------
  await page.evaluate(() => window.sim.mr.startCheck('right'));
  await page.evaluate(({ TIP, DENT }) => {
    const base = Q.aa([1, 0, 0], -Math.PI / 2);
    drive((t) => { const ph = 2 * Math.PI * t, q = Q.mul(Q.aa([Math.cos(ph), 0, Math.sin(ph)], 15 * Math.PI / 180), base);
      const v = Q.rot(q, TIP); setPose('right', [DENT[0] - v[0], DENT[1] - v[1], DENT[2] - v[2]], q); });
  }, { TIP, DENT });
  await page.evaluate(() => tap('right', 'trigger'));
  await page.waitForTimeout(4500);
  r = await step('tip check', () => { const c = window.sim.mr.cal; return c && { phase: c.phase, r: c.result && { ok: c.result.ok, pass: c.result.pass, shift: c.result.shiftMM, n: c.result.n, reason: c.result.reason } }; });
  ok(r && r.phase === 'result' && r.r.ok && r.r.pass && r.r.shift < 1, `tip check stops by itself after 3 s and passes (shift ${r && r.r.shift && r.r.shift.toFixed(2)} mm, ${r && r.r.n} samples)`);
  const png = await page.evaluate(() => { const m = window.sim.mr; m.drawPanel(); return m.panel.cv.toDataURL(); });
  fs.writeFileSync(OUT + 'mr-panel-check.png', Buffer.from(png.split(',')[1], 'base64'));
  await page.evaluate(() => tap('right', 'a-button'));
  await page.waitForTimeout(400);
  await page.evaluate(() => cancelAnimationFrame(window.__did));

  // ---------- block calibration (session 2): touch stickers 1, 2, 3 with the RIGHT rod tip ----------
  // Block 40 x 30 cm, top at y = 0.85, in front of the user (headset near the origin, looking -z); head end on the user's left.
  const S1 = [-0.2, 0.85, -0.3], S2 = [-0.2, 0.85, -0.6], S3 = [0.2, 0.85, -0.3], CEN = [0, 0.85, -0.45];
  await page.evaluate(() => {   // tip offset at a fixed controller orientation: then a translation puts the tip anywhere
    window.__base = Q.aa([1, 0, 0], -Math.PI / 2); window.__p0 = [0.3, 1.1, -0.3];
    drive(() => setPose('right', window.__p0, window.__base));
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => {   // from the three.js grip (tipWorld() needs the XR frame, which page.evaluate is not in)
    const m = window.sim.mr, g = m.ctrl.find((c) => c.source && c.source.handedness === 'right').g;
    window.__t0 = new g.position.constructor().fromArray(m.rodOf('right').tipM).applyQuaternion(g.quaternion).add(g.position).toArray();
  });
  const touch = async (S, wait = 1000) => {
    await page.evaluate((S) => { const P = window.__p0.map((v, i) => v + S[i] - window.__t0[i]); drive(() => setPose('right', P, window.__base)); }, S);
    await page.waitForTimeout(300);
    await page.evaluate(() => tap('right', 'trigger'));
    await page.waitForTimeout(wait);
  };
  await page.evaluate(() => { window.sim.mr.page = 'block'; window.sim.mr.startBlock('cal'); });
  r = await step('block start', () => ({ cal: window.sim.mr.cal, job: window.sim.mr.block.job && window.sim.mr.block.job.kind }));
  ok(r.cal && r.cal.kind === 'block' && r.job === 's1', 'CALIBRATE BLOCK: asks for sticker 1, the needle controller trigger is captured');
  // new-ct/ only so far: the needle is drawn on the rod out of the skin, the skin shows once the box is calibrated
  const ONROD = await page.evaluate(() => !!window.sim.needle.setPoseOnly);
  const onRod = () => page.evaluate(() => { const s = window.sim, m = s.mr, n = s.needle, R = m.rodNeedle, t = n.model.userData.tip, h = n.model.userData.hubG;
    s.simRoot.updateMatrixWorld(true); const V = s.simRoot.position.constructor, a = t.getWorldPosition(new V()), b = h.getWorldPosition(new V());
    const g = m.ctrl.find((c) => c.source && c.source.handedness === 'right').g, rod = m.rodOf('right');
    const tip = new V().fromArray(rod.tipM).applyQuaternion(g.quaternion).add(g.position), dir = new V().fromArray(rod.axis).applyQuaternion(g.quaternion).normalize();
    return { on: n.model.visible, state: n.state, xray: n.xray ? !!n.xray() : false, tipMM: a.distanceTo(tip) * 1000, lenMM: a.distanceTo(b) * 1000, deg: a.clone().sub(b).angleTo(dir) * 180 / Math.PI, want: n.length, green: m.markers.right.g.visible, pt: m.soft.patient.visible, pv: document.querySelector('[data-mrview].sel').dataset.mrview }; });
  if (ONROD) { await page.evaluate(() => { window.sim.mr.setPatientView('solid'); }); await page.waitForTimeout(200);
    const t = await onRod(); ok(!t.pt && !t.on, 'touching stickers: a SOLID patient and the needle are cleared away');
    await page.evaluate(() => window.sim.mr.setPatientView('hidden')); }
  await touch(S1); await touch(S2); await touch(S3);
  if (ONROD) { await page.waitForTimeout(400); const t = await onRod(); ok(t.pt && t.pv === 'solid', 'box calibrated from HIDDEN: the skin is shown on the box'); }
  r = await step('block', () => {
    const m = window.sim.mr, B = m.block, f = B.frame, s = window.sim, v = s.setup.targetWorld().applyMatrix4(s.simRoot.matrixWorld);
    const T = s.needle.tissue, sim = s.setup.targetWorld(); let y = sim.y + 0.25; while (y > sim.y && !T.inBody(sim.clone().setY(y))) y -= 0.0005;
    const skin = sim.clone().setY(y).applyMatrix4(s.simRoot.matrixWorld);
    const head = s.setup.targetWorld().add(new s.simRoot.position.constructor(-0.3, 0, 0)).applyMatrix4(s.simRoot.matrixWorld);
    const saved = JSON.parse(localStorage.getItem('spine-mr-settings-v1')).block;
    return { cal: m.cal, has: saved.has, centre: f && f.centre, len: f && f.lengthM, wid: f && f.widthM, warn: f && f.warn, side: s.mr.block.P && window.sim.mr.block.P.headAt12,
      stand: JSON.parse(localStorage.getItem('spine-mr-settings-v1')).standSide, target: v.toArray(), skin: skin.toArray(), head: head.toArray(),
      mon: m.xr.monitor.position.toArray(), outline: B.group.visible, lines: m.panelLines().map((l) => l.text).slice(0, 4) };
  });
  const near = (a, b, t) => a.every((x, i) => Math.abs(x - b[i]) <= t);
  ok(r.cal === null && r.has && near(r.centre, CEN, 0.001) && Math.abs(r.len - 0.4) < 0.002 && Math.abs(r.wid - 0.3) < 0.002 && !r.warn.length,
    `block saved: 40 x 30 cm, centre ${r.centre && r.centre.map((x) => x.toFixed(3))}, no warnings`);
  ok(r.stand === 'left' && r.side === true, 'stickers say: the user stands on the patient\'s LEFT side, head at the 1-2 end');
  ok(Math.abs(r.target[0] - CEN[0]) < 0.001 && Math.abs(r.target[2] - CEN[2]) < 0.001, `patient placed: foramen under the block centre (${r.target.map((x) => x.toFixed(3))})`);
  ok(Math.abs(r.skin[1] - 0.85) < 0.002, `skin over the foramen at the foam top (y ${r.skin[1].toFixed(4)})`);
  ok(r.head[0] < -0.29, 'the patient\'s head lies toward stickers 1-2');
  ok(r.mon[2] < -0.75 && r.mon[1] > (ONE ? 1.1 : 1.2) && r.mon[1] < (ONE ? 1.2 : 1.35), `C-arm screen beyond the far side of the block (${r.mon.map((x) => x.toFixed(2))})`);
  ok(r.outline, 'block outline shown in the room');
  await page.waitForTimeout(600);
  r = await step('anchor', () => { const b = JSON.parse(localStorage.getItem('spine-mr-settings-v1')).block; return { id: b.anchorId, rel: b.relHas, state: window.sim.mr.block.anchorState }; });
  ok(r.rel && !!r.id, `Quest anchor made at sticker 1 and saved (${r.state})`);

  // shift and stand side
  const tgt = () => page.evaluate(() => window.sim.setup.targetWorld().applyMatrix4(window.sim.simRoot.matrixWorld).toArray());
  await page.evaluate(() => window.sim.mr.block.shift(20, 0)); await page.waitForTimeout(200);
  let t = await tgt();
  ok(Math.abs(t[0] - (CEN[0] - 0.02)) < 0.001 && Math.abs(t[2] - CEN[2]) < 0.001, 'shift HEAD 2 cm: the foramen moves 2 cm toward the head end');
  await page.evaluate(() => window.sim.mr.block.shift(0, -20)); await page.waitForTimeout(200);
  t = await tgt();
  ok(Math.abs(t[2] - (CEN[2] - 0.02)) < 0.001, 'shift PT RIGHT 2 cm: away from the user (the patient\'s right is the far side)');
  await page.evaluate(() => window.sim.mr.block.shift(null, null)); await page.waitForTimeout(200);
  t = await tgt();
  ok(near(t, [CEN[0], t[1], CEN[2]], 0.001), 'NO SHIFT: back to the centre');
  await page.evaluate(() => window.sim.mr.block.setStand('right')); await page.waitForTimeout(200);
  r = await step('stand right', () => { const s = window.sim; return { head: s.setup.targetWorld().add(new s.simRoot.position.constructor(-0.3, 0, 0)).applyMatrix4(s.simRoot.matrixWorld).toArray(),
    at12: s.mr.block.P.headAt12 }; });
  ok(!r.at12 && r.head[0] > 0.29, 'I STAND ON PATIENT\'S RIGHT: the patient turns round, head at the sticker 3 end');
  await page.evaluate(() => window.sim.mr.block.setStand('left')); await page.waitForTimeout(200);

  // match skin: the foam is 8 mm higher at the entry (6 cm to the patient's left of the foramen = toward the user)
  const ENTRY = [CEN[0], 0.858, CEN[2] + 0.06];
  const skinAt = () => page.evaluate((E) => {
    const s = window.sim, inv = s.simRoot.matrixWorld.clone().invert(), V = s.simRoot.position.constructor;
    const q = new V(...E).applyMatrix4(inv), T = s.needle.tissue; let y = q.y + 0.1; while (y > q.y - 0.1 && !T.inBody(q.clone().setY(y))) y -= 0.0002;
    return q.clone().setY(y).applyMatrix4(s.simRoot.matrixWorld).toArray();
  }, ENTRY);
  const before = await skinAt();
  await page.evaluate(() => window.sim.mr.startBlock('skin'));
  await touch(ENTRY);
  const after = await skinAt();
  r = await step('skin', () => ({ skin: JSON.parse(localStorage.getItem('spine-mr-settings-v1')).skin, msg: window.sim.mr.block.msg }));
  ok(r.skin.has && Math.abs(after[1] - ENTRY[1]) < 0.0015, `MATCH SKIN: skin at the touched point ${((before[1] - ENTRY[1]) * 1000).toFixed(1)} mm -> ${((after[1] - ENTRY[1]) * 1000).toFixed(1)} mm from the foam (lift ${r.skin.liftMM} mm)`);

  // check sticker 1: 2 mm off -> PASS
  await page.evaluate(() => window.sim.mr.startBlock('check'));
  await touch([S1[0] + 0.002, S1[1], S1[2]]);
  r = await step('check', () => JSON.parse(localStorage.getItem('spine-mr-settings-v1')).block.check);
  ok(r.has && r.pass && Math.abs(r.mm - 2) < 0.3, `CHECK STICKER 1: ${r.mm} mm -> PASS`);

  // ---------- the rod drives the needle (session 3) ----------
  // The right rod is calibrated (above) and the block is placed. The test moves the controller so the calibrated tip follows a line
  // through the virtual skin. Poses are set at a fixed orientation (translation only), or turned about the tip.
  await page.evaluate(() => {
    const s = window.sim, V = s.simRoot.position.constructor, T = s.needle.tissue, m = s.mr, N = window.N = {};
    window.__says = [];
    const xr = m.xr, say0 = xr.say; xr.say = (t, sec, tone) => { window.__says.push([t, tone || '']); return say0(t, sec, tone); };
    N.grip = () => m.ctrl.find((c) => c.source && c.source.handedness === 'right').g;
    N.tip = () => new V().fromArray(m.rodOf('right').tipM).applyQuaternion(N.grip().quaternion).add(N.grip().position).toArray();
    N.dir = () => new V().fromArray(m.rodOf('right').axis).applyQuaternion(N.grip().quaternion).normalize().toArray();
    N.inv = () => s.simRoot.matrixWorld.clone().invert();
    N.sim = (p) => new V(...p).applyMatrix4(N.inv());
    N.simDir = (d) => new V(...d).transformDirection(N.inv());
    N.ang = (a, b) => Math.acos(Math.min(1, a.dot(b))) * 180 / Math.PI;
    // controller turned to q instead of base: where the tip sits relative to the pose position, and the rod direction (no moving needed:
    // tip = p + R(q) a and dir = R(q) R(base)^-1 d0 for the fixed offsets a, d0 measured at base)
    N.qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
    N.cFor = (q, base, c0) => Q.rot(q, Q.rot(N.qinv(base), c0));
    N.dirFor = (q, base, d0) => Q.rot(Q.mul(q, N.qinv(base)), d0);
    N.dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
    // along the room line A + d * mm: first mm inside the body (skin) and the first bone after it
    N.scan = (A, d, maxMM) => {
      const p = new V(); let sk = null, bone = null;
      for (let mm = 0; mm <= maxMM; mm += 0.25) {
        p.set(A[0] + d[0] * mm / 1000, A[1] + d[1] * mm / 1000, A[2] + d[2] * mm / 1000).applyMatrix4(N.inv());
        if (sk === null) { if (T.inBody(p)) sk = mm; } else if (T.inBone(p)) { bone = mm; break; }
      }
      return { sk, bone };
    };
    // move the calibrated tip from -> to in `secs` seconds, controller orientation q (c = tip minus controller position at that orientation)
    N.go = ({ from, to, secs, q, c }) => {
      const t0 = performance.now(); q = q || window.__base;
      drive(() => { const k = Math.min(1, (performance.now() - t0) / 1000 / secs), tip = from.map((a, i) => a + (to[i] - a) * k);
        setPose('right', tip.map((x, i) => x - c[i]), q); });
    };
  });
  const base = await page.evaluate(() => window.__base);
  const c0 = await page.evaluate(() => window.__t0.map((x, i) => x - window.__p0[i]));   // tip minus pose position at the base orientation (measured before the sticker touches)
  const dR = await page.evaluate(() => window.N.dir());
  const cFor = (q) => page.evaluate(({ q, base, c0 }) => window.N.cFor(q, base, c0), { q, base, c0 });
  const dirFor = (q) => page.evaluate(({ q, base, dR }) => window.N.dirFor(q, base, dR), { q, base, dR });
  const geo = await page.evaluate(({ CEN, dR }) => {
    const N = window.N; let bone = null, rest = null;
    for (let u = -0.10; u <= 0.1001; u += 0.01) for (let v = -0.08; v <= 0.0801; v += 0.01) {
      const A = [CEN[0] + u, 0.9, CEN[2] + v], r = N.scan(A, dR, 200);
      if (r.sk !== null && r.bone !== null && r.bone - r.sk >= 38 && r.bone - r.sk <= 60) {
        const score = Math.abs(u) + Math.abs(v); if (!bone || score < bone.score) bone = { A, sk: r.sk, bone: r.bone, depthToBone: r.bone - r.sk, score };
      }
    }
    const T = window.sim.needle.tissue;   // a spot on the block top where the rod tip on the foam is still outside the virtual body
    for (let v = 0.13; v >= -0.13 && !rest; v -= 0.01) for (let u = -0.17; u <= 0.1701 && !rest; u += 0.02) {
      const p0 = [CEN[0] + u, 0.8505, CEN[2] + v], p1 = p0.map((x, i) => x + dR[i] * 0.0015);
      if (!T.inBody(N.sim(p0)) && !T.inBody(N.sim(p1))) rest = p0;
    }
    return { bone, rest };
  }, { CEN, dR });
  console.log('needle geometry', JSON.stringify({ dR: dR.map((x) => +x.toFixed(3)), bone: geo.bone && { skMM: geo.bone.sk, boneMM: geo.bone.bone, depthToBone: geo.bone.depthToBone }, rest: geo.rest }));
  ok(!!geo.bone && !!geo.rest, 'test geometry: a rod line that meets bone 38-60 mm below the skin, and a foam spot outside the body');
  const PART = process.env.PART || '';   // 'a', 'b' or 'c': a third of the needle checks, 'none': no needle checks (run the four side by side)
  if (geo.bone && geo.rest && PART !== 'none') {
    const A = geo.bone.A, line = (mm) => A.map((x, i) => x + dR[i] * (geo.bone.sk + mm) / 1000);   // tip on the line, mm past the skin
    const ns = () => page.evaluate(() => { const n = window.sim.needle, R = window.sim.mr.rodNeedle;
      return { state: n.state, depth: n.depth, lean: n.lean(), bone: n.boneContact, punct: n.punctures, over: R.info.overshootMM, warned: R.warned, tracked: R.tracked,
        visible: n.model.visible, d: n.d.toArray(), inDir: n.inDir.toArray(), E: n.E.toArray() }; });
    const move = async (from, to, secs, q, c) => { await page.evaluate((a) => window.N.go(a), { from, to, secs, q, c }); await page.waitForTimeout(secs * 1000 + 300);
      // then until the smoothed rod tip has come to the rod tip (a slow computer: few frames)
      if (!(await page.evaluate(() => window.__emu))) await page.waitForFunction((to) => { const N = window.N, R = window.sim.mr.rodNeedle; return N.dist(N.tip(), to) < 0.0002 && R.tipSim.distanceTo(N.sim(to)) < 0.0002; }, to, { timeout: 15000 }).catch(() => console.log('not settled'));
      if (STICK) await page.waitForFunction(() => window.__need <= 0.3, null, { timeout: 15000 }).catch(() => console.log('  (the needle did not come to the rod depth)'));
      await page.waitForTimeout(250); };
    await page.evaluate(() => { window.sim.mr.page = 'needle'; });

    const up = (p, dy) => [p[0], p[1] + dy, p[2]];
    let n;
    await hold('trigger');
    if (!PART || PART === 'a') {
    // out of the skin: no needle
    await move(line(-30), line(-30), 0.2, base, c0);
    n = await ns();
    ok(n.state === 'none', 'rod tip 30 mm above the skin: no needle');
    if (ONROD) { const t = await onRod(); console.log('on rod', JSON.stringify(t));
      ok(t.on && t.xray && t.tipMM < 0.5 && t.deg < 0.2 && Math.abs(t.lenMM - t.want) < 0.1 && !t.green, `out of the skin the needle lies on the rod (tip ${t.tipMM.toFixed(2)} mm, ${t.deg.toFixed(2)} deg off) and is on the X-ray`); }
    // push in to 10 mm
    const p0n = n.punct;
    await move(line(-30), line(10), 2, base, c0);
    n = await ns();
    ok(n.state === 'skin' && Math.abs(n.depth - 10) <= 1.2 && n.punct === p0n + 1, `the needle enters when the tip crosses the skin and follows the rod: depth ${n.depth.toFixed(1)} mm (rod 10 mm in)`);
    const e = await page.evaluate(({ dR }) => { const N = window.N, n = window.sim.needle, T = n.tissue, V = n.E.constructor, d = N.simDir(dR);
      return { in: T.inBody(n.E.clone().addScaledVector(d, 0.0005)), out: !T.inBody(n.E.clone().addScaledVector(d, -0.0005)) }; }, { dR });
    const Ar = n.E && await page.evaluate((E) => new (window.sim.simRoot.position.constructor)(...E).applyMatrix4(window.sim.simRoot.matrixWorld).toArray(), n.E);
    const offLine = (() => { const w = Ar.map((x, i) => x - A[i]), t = w.reduce((q, x, i) => q + x * dR[i], 0); return Math.hypot(...w.map((x, i) => x - t * dR[i])) * 1000; })();
    ok(e.in && e.out, 'entry point lies on the virtual skin surface');
    ok(offLine < 0.6, `entry point lies on the rod line (${offLine.toFixed(2)} mm off)`);

    // under 15 mm the rod re-aims the whole needle: turn the controller 6 degrees about the tip
    const q6 = await page.evaluate(({ base }) => { const q = Q.mul(Q.aa([1, 0, 0], 6 * Math.PI / 180), base); return q; }, { base });
    const c6 = await cFor(q6);
    await move(line(10), line(10), 0.4, q6, c6);
    n = await ns();
    const dirNow = await dirFor(q6);
    const angTo = await page.evaluate(({ dirNow, d }) => window.N.ang(window.N.simDir(dirNow), new (window.sim.simRoot.position.constructor)(...d)), { dirNow, d: n.d });
    ok(n.lean < 0.2 && angTo < 2.5 && Math.abs(n.depth - 10) <= 1.5, `under 15 mm the needle is re-aimed with the rod (${angTo.toFixed(1)}° from the rod, depth ${n.depth.toFixed(1)} mm)`);
    await move(line(10), line(10), 0.4, base, c0);
    const nAfterAim = await ns();
    // deep (30 mm): turning the controller 25 degrees only leans the hub, up to the limit of docs/needle-rules.md
    await move(line(10), line(30), 1.5, base, c0);
    n = await ns();
    ok(n.state === 'skin' && Math.abs(n.depth - 30) <= 1.2, `deep: depth ${n.depth.toFixed(1)} mm (rod 30 mm in)`);
    const inDir0 = n.inDir, depth0 = n.depth;
    const q25 = await page.evaluate(({ base }) => Q.mul(Q.aa([0, 0, 1], 25 * Math.PI / 180), base), { base });
    const c25 = await cFor(q25);
    await hold('');
    await move(line(30), line(30), 0.4, q25, c25);
    n = await ns();
    const turned = await page.evaluate(({ a, b }) => window.N.ang(new (window.sim.simRoot.position.constructor)(...a), new (window.sim.simRoot.position.constructor)(...b)), { a: n.inDir, b: inDir0 });
    ok(n.lean > 9 && n.lean < 10.4 && turned < 0.3 && Math.abs(n.depth - depth0) < 1.3, `deep: the hub leans only to the limit (${n.lean.toFixed(1)}°, max 10°), the track did not turn (${turned.toFixed(2)}°), depth ${n.depth.toFixed(1)} mm`);
    ok(await page.evaluate(() => window.__says.some(([t]) => /Deep tissue is holding the needle/.test(t))), 'deep: message "Deep tissue is holding the needle..."');
    await move(line(30), line(30), 0.4, base, c0);
    n = await ns();
    ok(n.lean < 0.8, `rod back on the track: the lean is gone (${n.lean.toFixed(2)}°)`);

    // bone: push on past the bone
    const toBone = geo.bone.depthToBone;
    await hold('trigger');
    await move(line(30), line(toBone + 8), 3, base, c0);
    n = await ns();
    ok(n.bone && Math.abs(n.depth - toBone) <= 6, `bone stops the virtual needle at ${n.depth.toFixed(1)} mm (straight line to bone: ${toBone.toFixed(1)} mm)`);
    if (STICK) ok(await page.evaluate(() => window.sim.mr.rodNeedle.lines().some((l) => /BONE CONTACT/.test(l.text))), 'NEEDLE page says BONE CONTACT');
    else {
    ok(n.warned && n.over > 3 && n.over < 15, `the rod is ${n.over.toFixed(1)} mm deeper than the needle: warning shown`);
    ok(await page.evaluate(() => window.__says.some(([t, tone]) => /Pushing through bone - pull back/.test(t) && tone === 'red')), 'red message "Pushing through bone - pull back"');
    const nLines = await page.evaluate(() => { const m = window.sim.mr; m.dirty = true; return m.panelLines().map((l) => l.text); });
    ok(nLines.some((l) => /Pushing through bone/.test(l)), 'NEEDLE page of the MR panel says it too');
    }
    const stopDepth = n.depth;
    await hold('squeeze');   // new-ct/: out with the hand, from where it is
    await move(line(toBone + 8), line(STICK ? toBone + 3 : stopDepth - 5), 1.5, base, c0);
    n = await ns();
    ok(!n.bone && Math.abs(n.depth - (stopDepth - 5)) <= 1.2 && !n.warned, `real depth back under the needle depth: the needle follows the rod again (${n.depth.toFixed(1)} mm)`);

    // withdraw: stays placed up to 5 mm out, leaves beyond
    if (STICK) { await move(line(toBone + 3), line(3), 1.5, base, c0); await hold(''); await move(line(3), line(-3), 0.5, base, c0); }
    else await move(line(stopDepth - 5), line(-3), 1.5, base, c0);
    n = await ns();
    ok(n.state === 'skin' && n.depth < 0.6, `rod tip 3 mm out of the skin: needle still placed at depth ${n.depth.toFixed(1)}`);
    await hold('squeeze');
    await move(line(-3), line(-7), 0.8, base, c0);
    n = await ns();
    ok(n.state === 'none', 'rod tip 7 mm out of the skin: the needle leaves the skin');
    const p1n = n.punct;
    await hold('trigger');
    await move(line(-7), line(6), 1.5, base, c0);
    n = await ns();
    ok(n.state === 'skin' && n.punct === p1n + 1 && Math.abs(n.depth - 6) <= 1.2, 'push in again: a new skin puncture');

    // hand tremor: +-0.3 mm every frame changes nothing (smoothing + dead band)
    await hold('');
    await page.evaluate(({ A, dR, sk, c }) => {
      const mid = A.map((x, i) => x + dR[i] * (sk + 6) / 1000); let f = 0;
      window.__dmin = 1e9; window.__dmax = -1e9;
      drive(() => { const a = (f++ % 2 ? 0.3 : -0.3) / 1000, tip = mid.map((x, i) => x + dR[i] * a + (i === 0 ? a : 0));
        setPose('right', tip.map((x, i) => x - c[i]), window.__base); });
      setTimeout(() => { const l = () => { const d = window.sim.needle.depth; window.__dmin = Math.min(window.__dmin, d); window.__dmax = Math.max(window.__dmax, d); window.__samp = requestAnimationFrame(l); }; l(); }, 600);
    }, { A, dR, sk: geo.bone.sk, c: c0 });
    await page.waitForTimeout(3000);
    const jit = await page.evaluate(() => { cancelAnimationFrame(window.__samp); return [window.__dmin, window.__dmax]; });
    ok(jit[1] - jit[0] < 0.6, `hand tremor of 0.3 mm: needle depth moved only ${(jit[1] - jit[0]).toFixed(2)} mm`);
    await hold('trigger');
    await move(line(6), line(20), 1, base, c0);

    // view: HIDDEN draws no needle, GHOST does; contrast works with the rod-driven needle
    await page.evaluate(() => window.sim.mr.setPatientView('hidden')); await page.waitForTimeout(300);
    let vis = (await ns()).visible;
    await page.evaluate(() => window.sim.mr.setPatientView('ghost')); await page.waitForTimeout(300);
    ok(vis === ONROD && (await ns()).visible, ONROD ? 'needle drawn in GHOST and in HIDDEN view' : 'needle drawn in GHOST view, not in HIDDEN view');
    await page.evaluate((b) => tap('right', b), INJ); await page.waitForTimeout(500);
    r = await step('contrast', () => ({ anim: !!window.sim.contrast.anim, cread: document.getElementById('cread').textContent }));
    ok(r.anim && !/needle tip/.test(r.cread), `${INJ} on the needle controller injects contrast through the rod-driven needle`);
    await page.waitForTimeout(3000);

    // lost controller: the needle freezes and says so; it follows again when the controller is seen
    await hold('squeeze');   // new-ct/: only the grip needs the hand (mrstick.cjs: the trigger goes on)
    await page.evaluate(() => { window.__emu = true; window.__says = []; });
    await move(line(20), line(35), 1, base, c0);
    await page.waitForFunction(() => !window.sim.mr.rodNeedle.tracked, null, { timeout: 15000 }).catch(() => {});
    n = await ns();
    ok(!n.tracked && Math.abs(n.depth - 20) <= 1.2, `controller lost: needle frozen at ${n.depth.toFixed(1)} mm while the rod moved 15 mm deeper`);
    ok(await page.evaluate(() => window.__says.some(([t, tone]) => /Controller not seen - look at your hands/.test(t) && tone === 'red')), 'message "Controller not seen - look at your hands"');
    await page.evaluate(() => { window.__emu = false; });
    await page.waitForTimeout(1500);
    n = await ns();
    if (STICK) ok(n.tracked && Math.abs(n.depth - 20) <= 1.2, `controller seen again after a long time: no jump of the needle (${n.depth.toFixed(1)} mm)`);
    else ok(n.tracked && Math.abs(n.depth - 35) <= 1.5, `controller seen again: the needle follows (${n.depth.toFixed(1)} mm)`);

    // screenshot: GHOST patient, needle in the block, headset looking down
    await page.evaluate(({ A, dR, sk, c }) => {
      const d = window.__xrd; window.__head = [[d.position.x, d.position.y, d.position.z], [d.quaternion.x, d.quaternion.y, d.quaternion.z, d.quaternion.w]];
      d.position.set(0, 1.35, 0.05); d.quaternion.set(...Q.aa([1, 0, 0], -50 * Math.PI / 180));
    }, { A, dR, sk: geo.bone.sk, c: c0 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: OUT + 'mr-needle-view.png' });
    await page.evaluate(() => { const d = window.__xrd; d.position.set(...window.__head[0]); d.quaternion.set(...window.__head[1]); });
    const pngN = await page.evaluate(() => { const m = window.sim.mr; m.drawPanel(); return m.panel.cv.toDataURL(); });
    fs.writeFileSync(OUT + 'mr-panel-needle.png', Buffer.from(pngN.split(',')[1], 'base64'));
    await page.evaluate(() => { window.sim.clearContrast(); window.sim.mr.setPatientView('hidden'); });

    }
    if (!PART || PART === 'c') {
    // skin marker: rod tip resting on the foam outside the patient shows on the next SHOT like the pen's metal tip
    await hold('squeeze');
    await move(line(PART === 'c' ? -15 : 35), line(-15), 1.2, base, c0);
    if (PART === 'c') { await page.evaluate(() => window.sim.mr.rodNeedle.removeNeedle()); await page.waitForTimeout(300); }   // the rod jumped here, maybe through the patient
    n = await ns();
    ok(n.state === 'none', 'rod withdrawn: needle gone');
    const here = await page.evaluate(() => window.N.tip());
    await move(here, up(here, 0.06), 0.8, base, c0);
    const above = up(geo.rest, 0.06);
    await move(up(here, 0.06), above, 1, base, c0);
    await move(above, geo.rest, 1, base, c0);
    r = await step('marker', () => { const p = window.sim.pen, x = p.xray(); window.sim.shot(); return { state: p.state, x: !!x, model: p.model.visible, needle: window.sim.needle.state, held: !!window.sim.needle.held,
      tip: p.tip.toArray(), img: !!window.sim.pen.xray() }; });
    if (ONROD) ok(r.state === 'none' && !r.x && r.needle === 'none' && r.held, 'rod tip resting on the foam: the needle itself is on the X-ray, no pen tip');
    else ok(r.state === 'rest' && r.x && !r.model && r.needle === 'none', 'rod tip resting on the foam: the pen\'s metal tip is shown on the SHOT (no pen drawn in the room)');
    await move(geo.rest, up(geo.rest, 0.006), 0.6, base, c0);
    r = await step('marker off', () => ({ state: window.sim.pen.state }));
    ok(r.state === 'none', 'rod tip lifted 6 mm: no marker');

    // new-ct/: the needle is laid flat on the skin, slides, then the hub is lifted: it must stay on the rod and on the X-ray
    if (ONROD) {
      const up0 = up(geo.rest, 0.006), q75 = await page.evaluate(({ base }) => Q.mul(Q.aa([0, 0, 1], 75 * Math.PI / 180), base), { base });
      const c75 = await cFor(q75), d75 = await dirFor(q75), T3 = line(3), B10 = T3.map((x, i) => x - d75[i] * 0.01);
      const lie = () => page.evaluate(() => { const s = window.sim, n = s.needle, R = s.mr.rodNeedle, x = n.xray();
        return { state: n.state, x: !!x, wait: R.waitOut, off: x ? (n.state === 'skin' ? n.tip() : x.segments[0][0]).distanceTo(R.tipSim) * 1000 : null, depth: n.depth }; });
      await move(up0, up(T3, 0.03), 0.8, q75, c75); await move(up(T3, 0.03), T3, 0.6, q75, c75);
      let l = await lie(); ok(l.state === 'skin' && l.x && l.off < 4, `needle laid flat on the skin: in the skin and on the X-ray (${l.off.toFixed(1)} mm from the rod tip)`);
      await move(T3, B10, 0.6, q75, c75);
      l = await lie(); ok(l.x && !l.wait && l.off < 4, `slid back 10 mm: still on the X-ray (${l.state}, ${l.off && l.off.toFixed(1)} mm off)`);
      await move(B10, B10, 0.4, base, c0);
      l = await lie(); ok(l.x && !l.wait && l.off < 4, `hub lifted: still on the X-ray (${l.state}, ${l.off && l.off.toFixed(1)} mm off)`);
      const D15 = B10.map((x, i) => x + dR[i] * 0.015);
      await hold('trigger');
      await move(B10, D15, 0.8, base, c0);
      l = await lie(); ok(l.state === 'skin' && l.depth > 10 && l.off < 4, `pushed 15 mm: the needle goes in (${l.depth.toFixed(1)} mm, ${l.off.toFixed(1)} mm off)`);
      await hold('squeeze');
      await move(D15, up(B10, 0.04), 0.8, base, c0);
      await move(line(-30), line(3), 0.8, base, c0);
      const side = [T3[0] + 0.02, T3[1], T3[2]], pn = (await ns()).punct;
      await move(T3, side, 0.8, base, c0);
      l = await lie(); ok(l.x && l.off < 4 && (await ns()).punct <= pn + 1, `tip slid 20 mm on the skin: the needle goes with it (${l.state}, ${l.off && l.off.toFixed(1)} mm off)`);
      await move(side, up0, 0.8, base, c0);
    }

    }
    if (!PART || PART === 'b') {
    // ----- the patient is shifted while the needle is in: the needle is removed, and no new needle appears until the rod
    // has come out of the virtual skin (a needle enters only through the skin) -----
    const lift = up(geo.rest, 0.006);
    await hold('trigger');
    await move(lift, up(line(-30), 0.03), 1, base, c0);
    await move(up(line(-30), 0.03), line(15), 1.5, base, c0);
    n = await ns();
    const pS = n.punct;
    ok(n.state === 'skin' && Math.abs(n.depth - 15) <= 1.2, `needle in for the shift check (${n.depth.toFixed(1)} mm)`);
    await page.evaluate(() => { window.__says = []; window.sim.mr.block.shift(20, 0); });
    await page.waitForTimeout(600);
    n = await ns();
    ok(n.state === 'none' && n.punct === pS, `patient shifted 2 cm: the needle is removed (${n.state}), no new puncture while the rod stays in the foam`);
    ok(await page.evaluate(() => window.__says.some(([t]) => /Patient moved on the block: needle removed/.test(t))), 'message "Patient moved on the block: needle removed"');
    const sLines = await page.evaluate(() => { const m = window.sim.mr; return m.rodNeedle.lines().map((l) => l.text); });
    ok(sLines.some((l) => /Pull the rod back out/.test(l)), 'NEEDLE page: pull the rod back out of the foam to start again');
    await move(line(15), line(-30), 1.2, base, c0);
    await page.evaluate(() => window.sim.mr.block.shift(null, null)); await page.waitForTimeout(400);
    await move(line(-30), line(12), 1.2, base, c0);
    n = await ns();
    ok(n.state === 'skin' && n.punct === pS + 1 && Math.abs(n.depth - 12) <= 1.2, `rod out and in again: a new needle (${n.depth.toFixed(1)} mm)`);
    // REMOVE NEEDLE (MR panel) with the rod in the foam: the same rule
    await page.evaluate(() => window.sim.mr.rodNeedle.removeNeedle()); await page.waitForTimeout(500);
    n = await ns();
    ok(n.state === 'none', 'REMOVE NEEDLE with the rod in the foam: no needle until the rod comes out');
    await move(line(12), line(-30), 1.2, base, c0);

    // ----- needle fully in: a rod line with no bone for longer than the 5-inch needle -----
    const free = await page.evaluate(({ CEN, dR }) => {
      const N = window.N; let best = null;
      for (let u = -0.16; u <= 0.1601; u += 0.01) for (let v = -0.12; v <= 0.1201; v += 0.01) {
        const A = [CEN[0] + u, 0.9, CEN[2] + v], r = N.scan(A, dR, 260);
        if (r.sk !== null && r.bone === null && r.sk < 100) { const s = Math.abs(u) + Math.abs(v); if (!best || s < best.s) best = { A, sk: r.sk, s }; }
      }
      return best;
    }, { CEN, dR });
    ok(!!free, `test geometry: a rod line with no bone for 140 mm past the skin (${free && free.A.map((x) => x.toFixed(3))})`);
    if (free) {
      const fl = (mm) => free.A.map((x, i) => x + dR[i] * (free.sk + mm) / 1000);
      await move(line(-30), fl(-30), 1, base, c0);
      await page.evaluate(() => { window.__says = []; });
      await move(fl(-30), fl(96), 3, base, c0);
      n = await ns();
      const len = await page.evaluate(() => window.sim.needle.length);
      ok(n.state === 'skin' && Math.abs(n.depth - len) < 0.01, `rod ${96} mm in: the ${len} mm needle holds at ${n.depth.toFixed(1)} mm`);
      ok(await page.evaluate(() => window.__says.some(([t]) => /Needle fully in/.test(t))), 'message "Needle fully in"');
      await hold('squeeze');
      await move(fl(96), fl(60), 1, base, c0);
      n = await ns();
      ok(Math.abs(n.depth - (STICK ? len - 36 : 60)) <= 1.2, `back 36 mm: the needle follows (${n.depth.toFixed(1)} mm)`);
      await hold('squeeze');
      await move(fl(60), fl(-30), 1.2, base, c0);
      await hold('trigger');

      // ----- the 5-inch (127 mm) needle -----
      await page.evaluate(() => { const m = window.sim.mr; if (window.sim.needle.length !== 127) m.toggleNeedleLength(); m.dirty = true; });
      await page.waitForTimeout(300);
      ok(await page.evaluate(() => window.sim.needle.length) === 127, '5-inch needle chosen (127 mm)');
      await page.evaluate(() => { window.__says = []; });
      await move(fl(-30), fl(20), 1.5, base, c0);
      n = await ns();
      ok(n.state === 'skin' && Math.abs(n.depth - 20) <= 1.2, `5-inch needle: enters and follows the rod (${n.depth.toFixed(1)} mm)`);
      const hub = await page.evaluate(() => { const n = window.sim.needle; return n.hub().distanceTo(n.tip()) * 1000; });
      ok(Math.abs(hub - 127) < 1.5, `5-inch needle: hub ${hub.toFixed(1)} mm from the tip`);
      await move(fl(20), fl(134), 3, base, c0);
      n = await ns();
      ok(Math.abs(n.depth - 127) < 0.01 && await page.evaluate(() => window.__says.some(([t]) => /Needle fully in/.test(t))), `5-inch needle fully in at ${n.depth.toFixed(1)} mm, message shown`);
      await hold('squeeze');
      await move(fl(134), fl(-30), 1.5, base, c0);
      n = await ns();
      ok(n.state === 'none', '5-inch needle: rod out, needle gone');
      await page.evaluate(() => { const m = window.sim.mr; if (window.sim.needle.length !== 89) m.toggleNeedleLength(); });
      await move(fl(-30), line(-30), 1, base, c0);
    }
    }
    await hold('');
    await page.evaluate(() => { window.sim.mr.rodNeedle.removeNeedle(); window.sim.mr.page = 'rod'; cancelAnimationFrame(window.__did); });
  }

  await page.evaluate(() => window.sim.mr.setPatientView('ghost')); await page.waitForTimeout(200);
  const pngB = await page.evaluate(() => { const m = window.sim.mr; m.drawPanel(); return m.panel.cv.toDataURL(); });
  fs.writeFileSync(OUT + 'mr-panel-block.png', Buffer.from(pngB.split(',')[1], 'base64'));
  await page.evaluate(() => {   // look down at the block: patient (GHOST), outline, sticker numbers, HEAD, magenta cross
    const d = window.__xrd; window.__head = [[d.position.x, d.position.y, d.position.z], [d.quaternion.x, d.quaternion.y, d.quaternion.z, d.quaternion.w]];
    d.position.set(0, 1.35, 0.05); d.quaternion.set(...Q.aa([1, 0, 0], -50 * Math.PI / 180));
    drive(() => setPose('right', [0.35, 0.95, -0.2], window.__base));
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: OUT + 'mr-block-view.png' });
  await page.evaluate(() => { const d = window.__xrd; d.position.set(...window.__head[0]); d.quaternion.set(...window.__head[1]); });
  await page.evaluate(() => { window.sim.mr.setPatientView('hidden'); window.sim.mr.page = 'rod'; cancelAnimationFrame(window.__did); });

  // ---------- needle on the LEFT: roles swap ----------
  await page.evaluate(() => window.sim.mr.setNeedleHand('left'));
  const s1 = await page.evaluate(() => window.sim.state.shots);
  await page.evaluate(() => tap('right', 'a-button')); await page.waitForTimeout(500);
  r = await step('swapped', () => ({ shots: window.sim.state.shots, panelX: window.sim.mr.panel.mesh.position.x, wrist: (window.sim.mr.ctrl.find((c) => c.g === window.sim.mr.xr.wristBar.mesh.parent) || { source: {} }).source.handedness }));
  ok(r.shots === s1 + 1 && (ONE ? r.panelX > 0 : r.wrist === 'right'), `needle LEFT: right A = SHOT, ${ONE ? 'the panel' : 'wrist buttons'} on the right`);

  // ---------- exit ----------
  await page.evaluate(() => window.sim.mr.exit());
  await page.waitForTimeout(800);
  r = await step('after exit', () => { const s = window.sim; return { presenting: s.renderer.xr.isPresenting, active: s.mr.active(), bg: !!s.scene.background,
    panelOn: !!s.mr.panel.mesh.parent, mon: s.mr.xr.monitor.position.toArray(), patient: s.mr.soft.patient.visible, after: !!s.mr.soft.after,
    mrBtn: !document.getElementById('mrbutton').hidden }; });
  ok(!r.presenting && !r.active && r.bg && !r.panelOn && r.patient && !r.after && r.mrBtn, 'MR exit restores the page (background, patient, panel, button)');
  ok(Math.abs(r.mon[0] + 0.45) < 1e-6 && Math.abs(r.mon[2] + 1.05) < 1e-6, 'VR screen position restored after MR');
  r = await step('simRoot', () => ({ p: window.sim.simRoot.position.toArray(), q: window.sim.simRoot.quaternion.toArray() }));
  ok(r.p.every((x) => x === 0) && r.q[3] === 1, 'after MR the patient is back in the virtual room (simRoot identity)');
  r = await step('needle after exit', () => ({ n: window.sim.needle.state, pen: window.sim.pen.state }));
  ok(r.n === 'none' && r.pen === 'none', 'after MR no needle and no pen marker are left for VR and the phone');

  // ---------- next MR session: the block comes back by its Quest anchor ----------
  await page.evaluate(() => window.sim.mr.enter());
  await page.waitForTimeout(2000);
  r = await step('anchor restore', () => { const B = window.sim.mr.block; return { state: B.anchorState, source: B.source, centre: B.frame && B.frame.centre,
    target: window.sim.setup.targetWorld().applyMatrix4(window.sim.simRoot.matrixWorld).toArray() }; });
  ok(r.source === 'anchor' && r.centre && near(r.centre, CEN, 0.001), `next session: block found by its Quest anchor (${r.state})`);
  ok(Math.abs(r.target[0] - CEN[0]) < 0.001 && Math.abs(r.target[2] - CEN[2]) < 0.001, 'next session: patient back on the block');
  await page.evaluate(() => window.sim.mr.exit());
  await page.waitForTimeout(800);
  console.log('console errors/warnings:', errs.length ? errs : 'none');
  if (errs.length) process.exitCode = 1;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
