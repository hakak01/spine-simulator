// Emulated Quest 3, new-ct/ only: MR starts with live X-ray, the button under the laser grows, the C-arm turns see-through
// when it hides the needle or the picture, the needle hub shows on the X-ray, all of it is put back after MR.
// Run: node tests/browser/mrscreen.cjs   (under 1 minute; OUT=folder saves the X-ray pictures there)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const IWER = fs.readFileSync(process.env.IWER || path.join(ROOT, 'node_modules/iwer/build/iwer.min.js'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1000, height: 800 } }), errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push(e.message));
  await page.route('http://app.test/**', (route) => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname), file = ROOT + p;
    if (!file.startsWith(ROOT + '/') || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
  await page.addInitScript(IWER);
  await page.addInitScript('const d = new IWER.XRDevice(IWER.metaQuest3); d.installRuntime({ forceInstall: true }); window.__xrd = d;');
  await page.goto('http://app.test/new-ct/index.html?mr=1');
  await page.waitForFunction(() => document.getElementById('loading').classList.contains('hide'), null, { timeout: 120000 });
  const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
  const until = (f, a) => page.waitForFunction(f, a, { timeout: 15000 }).then(() => true, () => false);
  await page.evaluate(() => { for (const h of ['left', 'right']) { const c = window.__xrd.controllers[h]; c.position.set(0, 1, 1); c.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); } window.sim.mr.enter(); });
  await until(() => window.sim.mr.on && window.sim.mr.placeIn === 0);
  ok(await page.evaluate(() => window.sim.state.live && window.sim.xr.panel.widgets.find((k) => k.id === 'live').when()), 'MR starts with live X-ray, LIVE button on the C-ARM SETUP panel');

  // laser on a button of the MR panel: it grows, and its new edge can be clicked too
  await page.evaluate(() => {
    const m = window.sim.mr, P = m.panel, k = P.widgets.find((w) => w.id === 'pg_view'), g = P.mesh.geometry.parameters, V = m.xr.monitor.position.constructor;
    P.mesh.updateWorldMatrix(true, false);
    const at = P.mesh.localToWorld(new V(((k.x + k.w / 2) / P.w - 0.5) * g.width, (0.5 - (k.y + k.h / 2) / P.h) * g.height, 0));
    const n = new V(0, 0, 1).transformDirection(P.mesh.matrixWorld), from = at.clone().addScaledVector(n, 0.5), q = P.mesh.getWorldQuaternion(m.xr.monitor.quaternion.clone());   // the laser (-Z) goes straight at the panel
    const c = window.__xrd.controllers.left; c.position.set(...from.toArray()); c.quaternion.set(...q.toArray());
  });
  ok(await until(() => window.sim.mr.panel.hover === 'pg_view'), 'laser on the LAYERS button');
  const r = await page.evaluate(() => {
    const P = window.sim.mr.panel, k = P.widgets.find((w) => w.id === 'pg_view'), b = P.box(k), uv = (x, y) => ({ x: x / P.w, y: 1 - y / P.h });
    return { k: [k.w, k.h], b: [b.w, b.h], edge: P.at(uv(k.x - 20, k.y + 20)).id, next: P.at(uv(k.x - 40, k.y + 20)).id };
  });
  ok(r.b[0] > r.k[0] + 20 && r.b[1] > r.k[1] + 40 && r.edge === 'pg_view' && r.next === 'pg_needle', `the button grows from ${r.k} to ${r.b} px, its edge clicks it, the next button still works`);
  await page.evaluate(() => { const c = window.__xrd.controllers.left; c.updateButtonValue('trigger', 1); setTimeout(() => c.updateButtonValue('trigger', 0), 200); });
  ok(await until(() => window.sim.mr.page === 'view'), 'trigger presses the big button');
  await page.evaluate(() => { const c = window.__xrd.controllers.left; c.position.set(0, 1, 1); c.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); });

  // the C-arm between the eyes and the needle
  const opacity = () => window.sim.mr.carmGrab.mats.map((m) => m.opacity);
  await page.evaluate(() => {
    const s = window.sim, t = s.setup.targetWorld(), up = s.carm.iso.clone().set(0, 1, 0), T = s.needle.tissue, p = t.clone();
    while (T.inBody(p)) p.y += 0.001;
    s.setObl(0); s.setTilt(0); s.needle.place(p, up.negate()); s.needle.advance(20); s.mr.rodNeedle.update = () => {};   // a fixed needle
    window.__xrd.position.set(t.x, t.y + 0.75, t.z + 0.05);
  });
  ok(await until(() => window.sim.mr.carmGrab.mats.every((m) => m.opacity < 0.2)), 'detector over the needle: the C-arm turns see-through');
  await page.evaluate(() => { const s = window.sim, t = s.setup.targetWorld(); window.__xrd.position.set(t.x, t.y + 0.3, t.z + 0.6); s.xr.monitor.position.set(t.x + 3, t.y + 0.5, t.z + 1); s.scene.updateMatrixWorld(true); });
  ok(await until(() => window.sim.mr.carmGrab.mats.every((m) => m.opacity === 1)), 'nothing hidden: the C-arm is solid again');

  // the hub on the X-ray: a faint ring looking down the needle (real pictures: about 10 % darker than beside it), never like metal
  for (const [name, obl, lo, hi] of [['side view', -90, 0, 0.06], ['down the needle', 0, 0.05, 0.18]]) {
    const h = await page.evaluate((obl) => {
      const s = window.sim, cv = document.getElementById('fluoro'), V = s.carm.iso.constructor, g = cv.getContext('2d'), n = cv.width;
      if (s.state.live) s.toggleLive();
      s.needle.advance(100); s.setObl(obl);
      s.carm.iso.copy(s.needle.hub(new V()).addScaledVector(s.needle.d, -0.01)); s.carm.updateModel();       // hub in the middle of the picture
      const px = () => { s.shot(); return g.getImageData(0, 0, n, n).data; }, a = px(), png = cv.toDataURL();
      const segs = s.needle.segments(), far = s.needle.hub(new V()).addScaledVector(s.needle.d, -3);
      s.needle.segments = () => segs; s.needle.hub = () => far.clone();      // the same picture with the hub far away
      const b = px(); delete s.needle.segments; delete s.needle.hub;
      const mm = 2 * s.carm.detR * 1000 * s.carm.SOD / s.carm.SID / n; let sa = 0, sb = 0;
      for (let y = -4; y <= 4; y += mm) for (let x = -4; x <= 4; x += mm) {
        const r = obl ? Math.abs(y) : Math.hypot(x, y); if (r < 2.5 || r > 3.1) continue;     // the hub wall
        const i = (Math.round(n / 2 + y / mm) * n + Math.round(n / 2 + x / mm)) * 4; sa += a[i]; sb += b[i];
      }
      return { dark: 1 - sa / sb, png };
    }, obl);
    ok(h.dark > lo && h.dark < hi, `${name}: the hub wall is ${(h.dark * 100).toFixed(0)} % darker than without a hub`);
    if (process.env.OUT) fs.writeFileSync(path.join(process.env.OUT, `hub-${obl}.png`), Buffer.from(h.png.split(',')[1], 'base64'));
  }
  await page.evaluate(() => window.sim.mr.exit());
  await until(() => !window.sim.mr.on);
  ok(await page.evaluate(() => !window.sim.state.live && window.sim.mr.carmGrab.mats.every((m) => m.opacity === 1 && !m.transparent)), 'after MR: live off as before, C-arm solid');
  ok(!errs.length, `console errors: ${errs.join(' | ') || 'none'}`);
  await browser.close();
})();
