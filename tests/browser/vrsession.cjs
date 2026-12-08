// Emulated Quest 3 VR session (Meta's IWER): VR must work as before MR was added.
// Tray needle + pen, X = shot, the C-ARM SETUP panel slider dragged with the controller ray, exit.
// Setup once: npm install --no-save iwer@2.9.2      Run: node tests/browser/vrsession.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const IWER = fs.readFileSync(process.env.IWER || path.join(ROOT, 'node_modules/iwer/build/iwer.min.js'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/ReadPixels|IWER|Can't change size while VR/.test(m.text()))) errs.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
  await page.route('http://app.test/**', (route) => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname), file = ROOT + p;
    if (!file.startsWith(ROOT + '/') || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: TYPES[p.slice(p.lastIndexOf('.'))] || 'application/octet-stream' });
  });
  await page.addInitScript(IWER);
  await page.addInitScript(`const d = new IWER.XRDevice(IWER.metaQuest3); d.installRuntime({ forceInstall: true }); window.__xrd = d;
    window.tap = (hand, id, ms = 200) => { const c = d.controllers[hand]; c.updateButtonValue(id, 1); setTimeout(() => c.updateButtonValue(id, 0), ms); };`);
  await page.goto('http://app.test/index.html');   // no ?mr: a VR-only page, as on a Quest before
  await page.waitForFunction(() => document.getElementById('loading').classList.contains('hide'), null, { timeout: 180000 });
  const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };

  await page.evaluate(async () => {
    const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    await window.sim.renderer.xr.setSession(s);
  });
  await page.waitForTimeout(1000);
  let r = await page.evaluate(() => ({ presenting: window.sim.renderer.xr.isPresenting, needle: window.sim.needle.state, pen: window.sim.pen.state,
    mrActive: !!(window.sim.mr && window.sim.mr.active()), bg: !!window.sim.scene.background }));
  ok(r.presenting && !r.mrActive && r.bg, 'VR session started (MR not active, room background kept)');
  ok(r.needle === 'free' && r.pen === 'tray', 'needle and pen wait on the tray');
  const shots = await page.evaluate(() => window.sim.state.shots);
  await page.evaluate(() => tap('left', 'x-button'));
  await page.waitForTimeout(500);
  ok(await page.evaluate(() => window.sim.state.shots) === shots + 1, 'left X = SHOT');

  // aim the right controller ray at 80 % along the Tilt slider of the C-ARM SETUP panel (the emulator's ray starts at the set pose)
  await page.evaluate(() => {
    const sim = window.sim, P = sim.xr.panel, mesh = P.mesh, V = mesh.position.constructor, M4 = mesh.matrixWorld.constructor, Qt = mesh.quaternion.constructor;
    mesh.updateMatrixWorld(true);
    const k = P.widgets.find((w) => w.id === 'tilt'), g = mesh.geometry.parameters;
    const want = mesh.localToWorld(new V((k.x + 0.8 * k.w) / P.w * g.width - g.width / 2, g.height / 2 - (k.y + k.h / 2) / P.h * g.height, 0));
    const n = new V(0, 0, 1).transformDirection(mesh.matrixWorld), from = want.clone().addScaledVector(n, 0.5);
    const q = new Qt().setFromRotationMatrix(new M4().lookAt(from, want, new V(0, 1, 0)));
    const c = window.__xrd.controllers.right;
    c.position.set(from.x, from.y, from.z); c.quaternion.set(q.x, q.y, q.z, q.w);
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => tap('right', 'trigger', 400));
  await page.waitForTimeout(800);
  r = await page.evaluate(() => ({ tilt: window.sim.carm.tilt, hover: window.sim.xr.panel.hover }));
  ok(Math.abs(r.tilt - 27) < 3, `setup panel slider dragged by the ray: tilt ${r.tilt}° (want about 27°)`);

  await page.evaluate(() => window.sim.renderer.xr.getSession().end());
  await page.waitForTimeout(600);
  r = await page.evaluate(() => ({ presenting: window.sim.renderer.xr.isPresenting, monitor: window.sim.xr.monitor.visible, needle: window.sim.needle.state }));
  ok(!r.presenting && !r.monitor && r.needle === 'none', 'VR exit: screen hidden, tray needle removed');
  console.log('console errors/warnings:', errs.length ? errs : 'none');
  if (errs.length) process.exitCode = 1;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
