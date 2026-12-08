// Emulated Quest 3 MR session (Meta's IWER): enter MR, controller roles, rod calibration (pivot + spin), tip check,
// block calibration (stickers, shift, stand side, skin match, sticker 1 check), exit, anchor restore in the next session.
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
    XRFrame.prototype.getPose = function (...a) { const p = gp.apply(this, a); if (p) Object.defineProperty(p, 'emulatedPosition', { value: false }); return p; };
    // TEST ONLY: the emulator's persistent anchors use crypto.randomUUID, which a plain-http test page does not have
    // (the real app runs on https, where it exists).
    if (!crypto.randomUUID) crypto.randomUUID = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (Math.random() * 16) >> (c / 4)).toString(16));`);
  await page.addInitScript(HELPERS);
  await page.goto('http://app.test/index.html?mr=1');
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
      panelOn: !!mr.panel.mesh.parent, mon: mr.xr.monitor.position.toArray().map((v) => +v.toFixed(2)), help: mr.xr.helpPlane.material.map === mr.helpTex,
      patient: mr.soft.patient.visible, wristOn: mr.xr.wristBar.mesh.parent && mr.ctrl.find((c) => c.g === mr.xr.wristBar.mesh.parent).source.handedness };
  });
  ok(r.presenting && r.mode === 'alpha-blend' && r.active, `immersive-ar session started (blend ${r.mode})`);
  ok(r.bg === null && r.panelOn && r.help, 'transparent background, MR panel and MR help card shown');
  ok(r.patient === false, 'patient HIDDEN by default');
  ok(r.mon[2] < -0.5 && r.mon[1] > 1.2, `C-arm screen placed beyond the target (${r.mon})`);
  ok(r.wristOn === 'left', 'wrist buttons on the C-arm controller (left)');

  // C-arm controller (left): X shot, Y AP/LAT, stick click live, grip view. Needle controller (right): trigger inject
  const shots0 = await page.evaluate(() => window.sim.state.shots);
  await page.evaluate(() => tap('left', 'x-button')); await page.waitForTimeout(500);
  await page.evaluate(() => tap('left', 'y-button')); await page.waitForTimeout(500);
  await page.evaluate(() => tap('left', 'thumbstick')); await page.waitForTimeout(500);
  await page.evaluate(() => tap('left', 'squeeze')); await page.waitForTimeout(500);
  await page.evaluate(() => tap('right', 'trigger')); await page.waitForTimeout(500);
  r = await step('roles', () => ({ shots: window.sim.state.shots, obl: window.sim.carm.obl, live: window.sim.state.live, view: window.sim.soft.view,
    cread: document.getElementById('cread').textContent }));
  ok(r.shots === shots0 + 1, 'left X = SHOT');
  ok(r.obl === -90, 'left Y = AP/LAT');
  ok(r.live === true, 'left stick click = LIVE');
  ok(r.view === 1, 'left grip = next anatomy view');
  ok(/needle tip/.test(r.cread), 'right trigger = inject contrast (asks for the needle first)');
  await page.evaluate(() => { tap('left', 'thumbstick'); });
  await page.waitForTimeout(400);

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
  await touch(S1); await touch(S2); await touch(S3);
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
  ok(r.mon[2] < -0.75 && r.mon[1] > 1.2 && r.mon[1] < 1.35, `C-arm screen beyond the far side of the block (${r.mon.map((x) => x.toFixed(2))})`);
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
  r = await step('swapped', () => ({ shots: window.sim.state.shots, wrist: window.sim.mr.ctrl.find((c) => c.g === window.sim.mr.xr.wristBar.mesh.parent).source.handedness }));
  ok(r.shots === s1 + 1 && r.wrist === 'right', 'needle LEFT: right A = SHOT, wrist buttons on the right controller');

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
