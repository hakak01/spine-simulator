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
  ok(await page.evaluate(() => window.sim.state.live && window.sim.mr.panel.widgets.find((k) => k.id === 'live').isOn()), 'MR starts with live X-ray');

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
  ok(r.b[0] > r.k[0] + 20 && r.b[1] > r.k[1] + 30 && r.edge === 'pg_view' && r.next === 'pg_carm', `the button grows from ${r.k.map(Math.round)} to ${r.b.map(Math.round)} px, its edge clicks it, the next button still works`);
  await page.evaluate(() => { const c = window.__xrd.controllers.left; c.updateButtonValue('trigger', 1); setTimeout(() => c.updateButtonValue('trigger', 0), 200); });
  ok(await until(() => window.sim.mr.page === 'view'), 'trigger presses the big button');
  await page.evaluate(() => { const c = window.__xrd.controllers.left; c.position.set(0, 1, 1); c.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); });

  // 2 VIEWS: the saved view and its lateral, both live; the C-arm stays; moving it goes back to one view
  const press = (id) => page.evaluate((i) => { const w = window.sim.mr.panel.widgets.find((k) => k.id === i); w.onClick(); }, id);
  await page.evaluate(() => { const m = window.sim.mr; m.page = 'inject'; window.sim.setObl(25); window.sim.setTilt(5); });
  await press('save');
  await page.evaluate(() => { window.sim.setObl(0); window.sim.setTilt(0); window.__s0 = window.sim.mr.ctx.two.stamp; });
  await press('two');
  ok(await until(() => window.sim.mr.ctx.two.stamp >= window.__s0 + 2), '2 VIEWS: both pictures drawn');
  const sum = () => window.sim.mr.ctx.two.cv.map((c) => { const d = c.getContext('2d').getImageData(0, 60, 512, 390).data; let t = 0; for (let i = 0; i < d.length; i += 40) t = (t * 31 + d[i]) % 1000003; return t; });
  const t1 = await page.evaluate(sum);
  let v = await page.evaluate(() => { const s = window.sim, m = s.mr; return { obl: s.carm.obl, tilt: s.carm.tilt, shown: !!m.view2.parent, map: m.xr.parts.screen.material.map === m.twoTex[0], px: m.panel.mesh.position.x, vx: m.view2.position.x }; });
  ok(t1[0] !== t1[1] && v.obl === 0 && v.tilt === 0 && v.shown && v.map && v.px < 0 && v.vx > 0, 'the saved picture and the lateral are shown side by side, the C-arm has not moved');
  await page.evaluate(() => { const s = window.sim, t = s.setup.targetWorld(), T = s.needle.tissue, p = t.clone(); while (T.inBody(p)) p.y += 0.001; s.mr.rodNeedle.update = () => {}; s.needle.place(p, t.clone().set(0, -1, 0)); s.needle.advance(35); });
  ok(await until(([a, f]) => { const b = new Function(`return (${f})()`)(); return b[0] !== a[0] && b[1] !== a[1]; }, [t1, sum.toString()]), 'the needle moves: both pictures follow');
  // eyes over the near edge of the block, looking at the needle: is the picture inside the view of the Quest 3 (about 48 degrees up)?
  v = await page.evaluate(async () => {
    const s = window.sim, m = s.mr, V = s.carm.iso.constructor, at = s.needle.E.clone(), eye = at.clone().add(new V(0, 0.65, 0.45)), d = window.__xrd;
    s.simRoot.localToWorld(at); d.position.set(...eye.toArray()); d.quaternion.set(-Math.sin(0.45), 0, 0, Math.cos(0.45)); m.setPatientView('ghost'); m.placeIn = 3;
    await new Promise((r) => setTimeout(r, 1500));
    const y = 0.03, look = at.clone().sub(eye), ang = (dy) => m.xr.monitor.localToWorld(new V(0, y + dy, 0)).sub(eye).angleTo(look) * 180 / Math.PI;
    return { low: ang(-0.21), top: ang(0.21) };
  });
  ok(v.low < 30 && v.top < 48, `looking at the needle, the picture is ${v.low.toFixed(0)}-${v.top.toFixed(0)} degrees above it: seen together`);
  if (process.env.OUT) {
    await page.screenshot({ path: path.join(process.env.OUT, 'mr-two.png') });
    for (const p of ['inject', 'carm', 'view', 'rod', 'block', 'needle', 'help']) fs.writeFileSync(path.join(process.env.OUT, `p-${p}.png`), Buffer.from((await page.evaluate((q) => { const m = window.sim.mr; m.page = q; m.drawPanel(); return m.panel.cv.toDataURL(); }, p)).split(',')[1], 'base64'));
  }
  await page.evaluate(() => { window.sim.moveCArm(5, 0); });
  ok(await page.evaluate(() => !window.sim.mr.ctx.two.on && !window.sim.mr.view2.parent && window.sim.mr.xr.parts.screen.material.map === window.sim.mr.oneTex), 'the C-arm moves: back to one view');
  await page.evaluate(() => window.sim.needle.remove());

  // the C-arm between the eyes and the needle
  const opacity = () => window.sim.mr.carmGrab.mats.map((m) => m.opacity);
  await page.evaluate(() => {
    const s = window.sim, t = s.setup.targetWorld(), up = s.carm.iso.clone().set(0, 1, 0), T = s.needle.tissue, p = t.clone();
    while (T.inBody(p)) p.y += 0.001;
    s.setObl(0); s.setTilt(0); s.needle.place(p, up.negate()); s.needle.advance(20); s.mr.rodNeedle.update = () => {};   // a fixed needle
    window.__xrd.position.set(t.x, t.y + 0.75, t.z + 0.05);
  });
  const parts = (on) => until((o) => window.sim.mr.carmModel.children.every((m) => m.visible === o), on);
  ok(await parts(false), 'needle at the patient: the C-arm model is gone');
  const heldSeen = await page.evaluate(() => { const g = window.sim.mr.carmGrab, u = g.update; g.update = () => true; g.held = {}; return new Promise((res) => setTimeout(() => { const v = window.sim.mr.carmModel.children.every((m) => m.visible); g.held = null; g.update = u; res(v); }, 600)); });
  ok(heldSeen, 'the C-arm is seen while he holds it');
  await page.evaluate(() => { window.sim.needle.remove(); window.sim.needle.held = false; });
  await page.evaluate(() => { const s = window.sim, t = s.setup.targetWorld(), b = s.xr.monitor.position; b.set(t.x, t.y, t.z); s.scene.updateMatrixWorld(true); });   // the picture is under the detector now
  ok(await parts(true) && await until(() => window.sim.mr.carmGrab.mats.every((m) => m.opacity < 0.2)), 'no needle, the detector is over the picture: the C-arm turns see-through');
  await page.evaluate(() => { const s = window.sim, t = s.setup.targetWorld(); window.__xrd.position.set(t.x, t.y + 0.3, t.z + 0.6); s.xr.monitor.position.set(t.x + 3, t.y + 0.5, t.z + 1); s.scene.updateMatrixWorld(true); });
  ok(await until(() => window.sim.mr.carmGrab.mats.every((m) => m.opacity === 1)), 'nothing hidden: the C-arm is solid again');

  await page.evaluate(() => { const s = window.sim, p = s.setup.targetWorld(); while (s.needle.tissue.inBody(p)) p.y += 0.001; s.needle.place(p, p.clone().set(0, -1, 0)); s.needle.advance(20); });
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
  ok(await page.evaluate(() => { const x = window.sim.xr, s = x.parts.screen; return s.scale.x === 1 && [x.panel, x.monBar].every((p) => p.mesh.parent === x.monitor) && x.helpPlane.parent === x.monitor && !window.sim.mr.panel.mesh.parent; }), 'after MR: the VR screen, set-up panel, buttons and help card are back');
  ok(!errs.length, `console errors: ${errs.join(' | ') || 'none'}`);
  await browser.close();
})();
