// Emulated Quest 3, new-ct/ only: the needle tip sticks to the skin. No button: only the angle follows the rod. Grip: slide, pull back,
// lift off. Trigger: in by itself. Also: hand tremor, a controller the headset lost, the C-arm model out of the way, contrast on A.
// Run: PART=a, b and c side by side (under a minute): a = touch, tilt, tremor, slide; b = trigger, bone, lost; c = let go, lift off.
// Rod and box come from saved settings, no calibration here.
const { chromium } = require('playwright');
const PART = process.env.PART || '';   // '' = all
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const IWER = fs.readFileSync(process.env.IWER || path.join(ROOT, 'node_modules/iwer/build/iwer.min.js'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const rod = { hasTip: true, tipM: [0, 0, -0.2], hasAxis: true, axis: [0, 0, -1], date: 'test', source: 'own' };
const SAVED = { version: 1, needleHand: 'right', patientView: 'solid', rods: { right: rod }, standSide: 'left',
  block: { has: true, p1: [-0.2, 0.85, -0.25], p2: [-0.2, 0.85, -0.55], p3: [0.2, 0.85, -0.25], date: 'test' } };

(async () => {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 700, height: 560 } }), errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => { errs.push(e.message); console.log('pageerror', e.message); });
  page.setDefaultTimeout(40000);
  await page.route('http://app.test/**', (route) => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname), file = ROOT + p;
    if (!file.startsWith(ROOT + '/') || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
  await page.addInitScript(IWER);
  await page.addInitScript(`localStorage.setItem('spine-mr-settings-v1', ${JSON.stringify(JSON.stringify(SAVED))});
    const d = new IWER.XRDevice(IWER.metaQuest3); d.installRuntime({ forceInstall: true }); window.__xrd = d;
    const gp = XRFrame.prototype.getPose;   // the emulator calls every pose "emulated"; window.__emu = true: a controller the headset lost
    XRFrame.prototype.getPose = function (...a) { const p = gp.apply(this, a); if (p) Object.defineProperty(p, 'emulatedPosition', { value: !!window.__emu }); return p; };`);
  await page.goto('http://app.test/new-ct/index.html?mr=1');
  await page.waitForFunction(() => document.getElementById('loading').classList.contains('hide'), null, { timeout: 120000 });
  const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg + (process.env.T ? ` [${Math.round(performance.now() / 1000)} s]` : '')); if (!c) process.exitCode = 1; };
  await page.evaluate(() => window.sim.mr.enter());
  await page.waitForFunction(() => window.sim.mr.on && window.sim.mr.placeIn === 0);
  await page.evaluate(() => {
    const s = window.sim, m = s.mr, V = s.simRoot.position.constructor, Qt = s.simRoot.quaternion.constructor, T = s.needle.tissue, c = window.__xrd.controllers.right;
    m.block.useSaved();
    if (s.state.live) m.ctx.toggleLive();   // the live X-ray is slow here without a graphics card (mrsession.cjs tests it)
    window.__says = []; const say0 = m.xr.say; m.xr.say = (t, a, tone) => { window.__says.push(t); return say0(t, a, tone); };
    const grip = () => m.ctrl.find((x) => x.source && x.source.handedness === 'right').g;
    const N = window.N = { q: new Qt().setFromAxisAngle(new V(1, 0, 0), -Math.PI / 2), tip: new V(0, 1.2, -0.4), off: new V() };   // straight down
    // every frame: the rod tip goes to N.tip (moving there in N.secs), turned by N.turn (deg) about x, plus N.shake (1 mm, 0.5 degrees at 8 Hz)
    N.go = (to, secs = 0, turn = N.turn) => new Promise((done) => {
      const a = N.tip.clone(), b = to.clone(), t0 = performance.now(), u0 = N.turn;
      const f = () => { const k = secs ? Math.min(1, (performance.now() - t0) / 1000 / secs) : 1; N.tip.copy(a).lerp(b, k); N.turn = u0 + (turn - u0) * k; if (k < 1) requestAnimationFrame(f); else setTimeout(settle, 300); };
      const t1 = performance.now(), settle = () => (window.__emu || N.shake || m.rodNeedle.tipSim.distanceTo(N.sim(N.tip)) < 0.0002 || performance.now() - t1 > 8000 ? setTimeout(done, 250) : setTimeout(settle, 50));   // the smoothed tip has come (a slow computer: few frames)
      f(); });
    N.turn = 0;
    N.k = () => { const t = performance.now() / 1000, w = N.shake ? Math.sin(2 * Math.PI * 8 * t) : 0;
      const G = new Qt().setFromAxisAngle(new V(1, 0, 0), (N.turn + w / 2 - 90) * Math.PI / 180), q = G.clone().multiply(N.rel.clone().invert());   // G: the grip, the rod points down
      const p = N.tip.clone().add(new V(w * 0.001, 0, 0)).sub(new V(0, 0, -0.2).applyQuaternion(G)).sub(N.rp.clone().applyQuaternion(q));
      c.position.set(p.x, p.y, p.z); c.quaternion.set(q.x, q.y, q.z, q.w); requestAnimationFrame(N.k); };
    // the emulator's grip sits a little off the controller's pose: measure it once
    c.position.set(0, 1, 1); c.quaternion.set(N.q.x, N.q.y, N.q.z, N.q.w);
    setTimeout(() => { const g = grip(), inv = N.q.clone().invert(); N.rel = inv.clone().multiply(g.quaternion); N.rp = g.position.clone().sub(new V(0, 1, 1)).applyQuaternion(inv); N.k(); N.ready = true; }, 500);
    N.sim = (p) => s.simRoot.worldToLocal(p.clone());
    const fx = s.setup.targetWorld().applyMatrix4(s.simRoot.matrixWorld);
    N.at = (dx, dz, mm) => { const p = new V(fx.x + dx, fx.y + 0.2, fx.z + dz); while (!T.inBody(N.sim(p))) p.y -= 0.0002; p.y -= mm / 1000; return p; };   // mm under the skin there
    N.btn = (id, on) => c.updateButtonValue(id, Number(on));
    N.s = () => { const n = s.needle, R = m.rodNeedle; return { state: n.state, depth: n.depth, E: n.E.toArray().map((x) => x * 1000), d: n.d.toArray(), punct: n.punctures, near: R.near, bone: n.boneContact, dot: m.markers.right.g.visible, tracked: R.tracked,
      rodOff: n.tip().distanceTo(N.sim(N.tip)) * 1000, lines: m.injectLines().map((l) => l.text), carm: m.carmModel.children.some((x) => x.visible), anim: !!s.contrast.anim }; };
  });
  await page.waitForFunction(() => window.N.ready);
  console.log('frames per second here:', await page.evaluate(() => new Promise((res) => { let n = 0; const t = performance.now(), f = () => { n++; if (performance.now() - t < 1000) requestAnimationFrame(f); else res(n); }; f(); })));
  const go = (dx, dz, mm, secs = 0.6, turn) => page.evaluate((a) => window.N.go(window.N.at(a.dx, a.dz, a.mm), a.secs, a.turn), { dx, dz, mm, secs, turn });
  const btn = (id, on) => page.evaluate(([i, o]) => window.N.btn(i, o), [id, on]).then(() => page.waitForTimeout(150));
  const S = () => page.evaluate(() => window.N.s());
  const d = (a, b) => Math.hypot(...a.map((x, i) => x - b[i])), ang = (a, b) => Math.acos(Math.min(1, a.reduce((t, x, i) => t + x * b[i], 0))) * 180 / Math.PI;

  const push = async (mm, v = 1) => { await page.evaluate((x) => window.N.btn('trigger', x), v);   // hold the trigger until that deep
    await page.waitForFunction((x) => window.sim.needle.depth >= x, mm, { polling: 'raf', timeout: 15000 }).catch(() => {}); await btn('trigger', 0); };

  let a = await S(), b, c;
  if (!PART || PART === 'a') {
  ok(a.state === 'none' && a.punct === 0, 'rod in the air: no needle in the skin');
  await go(0.02, 0.03, -10); await go(0.02, 0.03, 3);
  a = await S();
  ok(a.state === 'skin' && a.depth === 0 && a.punct === 0, `touch the skin: the tip sticks there, not in (depth ${a.depth}, punctures ${a.punct})`);
  ok(a.lines.some((l) => /Needle on the skin/.test(l)) && a.lines.some((l) => /Hold TRIGGER/.test(l)), 'the panel says: on the skin, TRIGGER = push in, GRIP = slide');
  ok(!a.carm, 'needle at the patient: no C-arm model in the way');
  // no button
  await go(0.035, 0.03, 25);
  b = await S();
  ok(d(a.E, b.E) < 0.01 && b.depth === 0, `no button, hand 15 mm aside and 25 mm down: the tip stays (moved ${d(a.E, b.E).toFixed(3)} mm)`);
  await go(0.035, 0.03, 25, 0.5, 20);
  b = await S();
  ok(d(a.E, b.E) < 0.01 && Math.abs(ang(a.d, b.d) - 20) < 1, `no button, hand turned 20 degrees: the needle turns ${ang(a.d, b.d).toFixed(1)}, the tip stays`);
  await go(0.02, 0.03, 1, 0.5, 0);
  // tremor
  const spread = (ms) => page.evaluate((t) => new Promise((res) => { const n = window.sim.needle, d0 = n.d.clone(), E0 = n.E.clone(), e = performance.now() + t; let w = 0, p = 0;
    const f = () => { w = Math.max(w, n.d.angleTo(d0) * 180 / Math.PI); p = Math.max(p, n.E.distanceTo(E0) * 1000); if (performance.now() < e) requestAnimationFrame(f); else res([w, p]); }; f(); }), ms);
  await page.evaluate(() => { window.N.shake = true; }); await page.waitForTimeout(700);
  const sh = await spread(2000);
  ok(sh[1] < 0.01 && sh[0] < 0.4, `tremor (1 mm, 0.5 degrees, 8 per second): the tip moves ${sh[1].toFixed(2)} mm, the angle ${sh[0].toFixed(2)} degrees`);
  await btn('squeeze', 1); await page.waitForTimeout(700);
  const sg = await spread(2000);
  ok(sg[1] < 0.6, `the same tremor with GRIP held: the tip moves ${sg[1].toFixed(2)} mm`);
  await page.evaluate(() => { window.N.shake = false; });
  // grip: over the skin
  await go(0, 0.05, 2);
  b = await S();
  const skin = await page.evaluate(() => { const n = window.sim.needle, T = n.tissue, u = n.E.clone().set(0, 1, 0); return T.inBody(n.E.clone().addScaledVector(u, -0.0005)) && !T.inBody(n.E.clone().addScaledVector(u, 0.0005)); });
  ok(b.state === 'skin' && b.depth === 0 && d(a.E, b.E) > 20 && b.rodOff < 3 && skin && b.punct === 0, `GRIP: the tip slides ${d(a.E, b.E).toFixed(0)} mm on the skin with the rod (${b.rodOff.toFixed(1)} mm from the rod tip, on the skin)`);
  await btn('squeeze', 0);
  }
  if (!PART || PART === 'b') {
  await go(0, 0.05, -10); await go(0, 0.05, 2);
  // trigger: in by itself, the hand does not move
  a = await S(); const t0 = Date.now();
  await push(20);
  b = await S();
  ok(Math.abs(b.depth - 20) <= 2 && d(a.E, b.E) < 0.01 && b.punct === 1 && !b.anim, `TRIGGER, hand still: ${b.depth.toFixed(1)} mm deep in ${((Date.now() - t0) / 1000).toFixed(1)} s, 1 puncture, no contrast`);
  await go(0, 0.05, 32);
  c = await S();
  ok(c.depth === b.depth, 'trigger let go, hand 30 mm deeper: the depth stays');
  const speed = (v) => page.evaluate((x) => new Promise((res) => { const n = window.sim.needle; n.advance(12 - n.depth); window.N.btn('trigger', x); setTimeout(() => { const d0 = n.depth, t = performance.now(); setTimeout(() => { const r = (n.depth - d0) / (performance.now() - t) * 1000; window.N.btn('trigger', 0); res(r); }, 900); }, 200); }), v);
  const slow = await speed(0.6), fast = await speed(1);
  ok(slow > 4 && slow < 11 && fast > 11 && fast < 19, `light press ${slow.toFixed(1)} mm/s, full press ${fast.toFixed(1)} mm/s`);
  // bone: it stops; a new press tries again
  await page.evaluate(() => { const n = window.sim.needle, T = n.tissue; n.advance(20 - n.depth); window.__bone = T.inBone; T.inBone = () => true; window.__buzz = 0; const f = n.onBone; n.onBone = () => { window.__buzz++; f(); }; });
  await btn('trigger', 1); await page.waitForTimeout(500);
  b = await S();
  ok(b.bone && b.depth === 20 && await page.evaluate(() => window.__buzz) === 1 && b.lines.some((l) => /BONE/.test(l)), 'TRIGGER on bone: the needle stops, one buzz, the panel says BONE');
  await btn('trigger', 0); await page.evaluate(() => { window.sim.needle.tissue.inBone = window.__bone; });
  await push(22);
  b = await S();
  ok(!b.bone && b.depth >= 22 && b.depth < 24, `turned past the bone, TRIGGER again: it goes in (${b.depth.toFixed(1)} mm), not stuck`);
  await page.evaluate(() => { const n = window.sim.needle; n.advance(15 - n.depth); });
  await go(0, 0.05, 27);
  c = await S();
  // the laser of the needle hand meets the panel while the rod is at the needle: the trigger is for the needle
  const pressed = await page.evaluate(() => new Promise((res) => { const P = window.sim.mr.panel, at = P.at; P.at = () => P.widgets.find((k) => k.id === 'pg_view');
    const mr = window.sim.mr, m = P.mesh, was = m.position.clone(), wq = m.quaternion.clone(), c = mr.ctrl.find((x) => x.source && x.source.handedness === 'right').c, V = was.constructor, Qt = wq.constructor;
    m.parent.worldToLocal(m.position.copy(c.localToWorld(new V(0, 0, -0.3)))); m.quaternion.copy(m.parent.getWorldQuaternion(new Qt()).invert().multiply(c.getWorldQuaternion(new Qt()))); m.updateMatrixWorld(true);   // square in the laser
    window.N.btn('trigger', 1); setTimeout(() => { const r = [window.sim.mr.page, window.sim.mr.rodNeedle.mode]; window.N.btn('trigger', 0); P.at = at; m.position.copy(was); m.quaternion.copy(wq); setTimeout(() => res(r), 200); }, 400); }));
  ok(pressed[0] !== 'view' && pressed[1] === 'in', `a panel button behind the needle is not pressed (page ${pressed[0]}, trigger = ${pressed[1]})`);
  // grip: only outward
  c = await S();
  await btn('squeeze', 1); await go(0, 0.05, 37);
  b = await S();
  ok(b.depth <= c.depth && b.depth > c.depth - 0.6, `GRIP and push: it does not go deeper (${b.depth.toFixed(1)} mm)`);
  await go(0, 0.05, 20);
  b = await S();
  ok(b.state === 'skin' && Math.abs(b.depth - (c.depth - 7)) <= 1, `GRIP and pull 7 mm further out: ${b.depth.toFixed(1)} mm deep`);
  await btn('squeeze', 0);
  // the headset loses the controller, no button: no message, the angle goes on
  await page.evaluate(() => { window.__emu = true; window.__says = []; });
  a = await S();
  await go(0, 0.05, 20, 0.5, 8); await page.waitForTimeout(1300);
  b = await S();
  ok(b.tracked && !(await page.evaluate(() => window.__says.some((t) => /not seen/.test(t)))) && Math.abs(ang(a.d, b.d) - 8) < 1 && b.depth === a.depth, `controller lost, no button: no message, the angle still follows (${ang(a.d, b.d).toFixed(1)} of 8 degrees)`);
  await btn('trigger', 1); await page.waitForTimeout(400); await btn('trigger', 0);
  b = await S();
  ok(b.tracked && !(await page.evaluate(() => window.__says.some((t) => /not seen/.test(t)))) && b.depth > a.depth + 1, `controller lost, TRIGGER held (eyes on the X-ray): it still goes in (${a.depth.toFixed(1)} -> ${b.depth.toFixed(1)} mm), no message`);
  a = await S(); await btn('squeeze', 1); await page.waitForTimeout(400);
  b = await S();
  ok(!b.tracked && await page.evaluate(() => window.__says.some((t) => /not seen/.test(t))) && b.depth === a.depth, 'controller lost while GRIP pulls: the message shows, the needle waits');
  await page.evaluate(() => { window.__emu = false; }); await page.waitForTimeout(600);
  b = await S();
  ok(b.tracked && Math.abs(b.depth - a.depth) <= 0.5, `seen again: no jump of the depth (${a.depth.toFixed(1)} -> ${b.depth.toFixed(1)} mm)`);
  await btn('squeeze', 0);
  }
  if (!PART || PART === 'c') {
  // let go: the hand goes away, the needle stays, but it is never out of reach
  if (PART) { await go(0, 0.05, -10); await go(0, 0.05, 2); await push(20); }
  await go(0, 0.05, 20, 0.4, 0); a = await S();
  await go(0.2, 0.05, -150, 0.6);
  b = await S();
  ok(!b.near && b.dot && !a.dot && b.depth === a.depth && d(a.E, b.E) < 0.01 && ang(a.d, b.d) < 0.5, `hand 15 cm away: the needle stays as it is (turned ${ang(a.d, b.d).toFixed(1)}), the green dot shows the rod tip (${a.dot} -> ${b.dot})`);
  await page.evaluate(() => new Promise((res) => { window.N.btn('trigger', 1); setTimeout(() => { window.N.btn('trigger', 0); setTimeout(res, 150); }, 120); }));
  ok((await S()).depth === a.depth, 'a short click there pushes nothing');
  await push(a.depth + 4);
  c = await S();
  ok(c.depth >= a.depth + 4 && c.depth < a.depth + 7, `TRIGGER held there: the needle goes in (${a.depth.toFixed(1)} -> ${c.depth.toFixed(1)} mm)`);
  await btn('squeeze', 1); await go(0.2, 0.05, -155, 0.4); await btn('squeeze', 0);
  b = await S();
  ok(Math.abs(b.depth - (c.depth - 5)) <= 0.8, `GRIP there and the hand 5 mm up: 5 mm out (${b.depth.toFixed(1)} mm)`);
  const scr = await page.evaluate(() => { const m = window.sim.mr, x = m.ctrl.find((k) => k.source && k.source.handedness === 'right'); const r = [m.grabCarm(x.source, x.c, 1), m.pull, m.grabCarm(x.source, x.c, Infinity), m.pull]; m.pull = false; return r; });
  ok(!scr[0] && !scr[1] && scr[2] && scr[3], 'GRIP there with the laser on the X-ray screen moves the screen, not the needle');
  await go(0, 0.05, 20, 0.6);
  await page.evaluate(() => window.N.btn('a-button', 1)); await page.waitForTimeout(300); await page.evaluate(() => window.N.btn('a-button', 0));
  ok((await S()).anim, 'A injects contrast');
  // grip: out of the skin, and touch again
  await btn('squeeze', 1); await go(0, 0.05, -10, 0.8);
  b = await S();
  ok(b.state === 'none', 'GRIP and lift: the needle leaves the skin');
  await btn('squeeze', 0); await go(0.01, 0.05, 2);
  b = await S();
  ok(b.state === 'skin' && b.depth === 0 && b.punct === 1, 'touch again: it sticks again, still 1 puncture');
  // his report: the needle stands on the skin, the hand is away. Grip fetches it, no place to find
  await go(0.2, 0.05, -150, 0.6);
  b = await S();
  ok(b.state === 'skin' && !b.near && b.lines.some((l) => /comes back to your rod/.test(l)), 'needle left on the skin, hand away: the panel says GRIP brings it back');
  if (process.env.SHOT) { await page.evaluate(() => { const D = window.__xrd, T = window.N.tip; D.position.set(T.x - 0.1, 1.5, T.z + 0.35); D.quaternion.set(-0.5, 0, 0, 0.866); }); await page.waitForTimeout(500); await page.screenshot({ path: process.env.SHOT }); }
  await btn('squeeze', 1); await page.waitForTimeout(200);
  const back = await page.evaluate(() => { const u = window.sim.needle.model.userData; return u.tip.getWorldPosition(window.N.tip.clone()).distanceTo(window.N.tip) * 1000; });
  b = await S();
  ok(b.state === 'none' && back < 1 && !b.dot, `GRIP there: the needle is back on the rod (${back.toFixed(2)} mm off)`);
  await btn('squeeze', 0); await go(0.01, 0.05, -10);
  // trigger already held when the rod meets the skin
  await btn('trigger', 1); await go(0.01, 0.05, 3, 0.5);
  await btn('trigger', 0);
  b = await S();
  ok(b.depth > 5 && b.punct === 2, `TRIGGER held before the skin: straight in, ${b.depth.toFixed(1)} mm`);
  // very deep, the rod still on the skin: the rod is at the needle, the angle is not let go
  await page.evaluate(() => { const n = window.sim.needle, T = n.tissue, f = T.inBone; T.inBone = () => false; n.advance(86 - n.depth); T.inBone = f; });
  await page.waitForTimeout(300);
  b = await S();
  ok(b.depth > 85 && b.near, `${b.depth.toFixed(0)} mm deep, rod tip on the skin: the needle is not let go`);
  await page.evaluate(() => { const n = window.sim.needle; n.advance(5 - n.depth); });
  // away from the patient: the C-arm model is back
  await btn('squeeze', 1); await go(0.01, 0.05, -20); await btn('squeeze', 0); 
  await page.evaluate(() => window.N.go(window.N.tip.clone().add({ x: 0.3, y: 0.4, z: 0.3 }), 0.8)); await page.waitForTimeout(1200);
  ok((await S()).carm, 'needle away from the patient: the C-arm model is back');
  }
  await page.evaluate(() => window.sim.mr.exit()); await page.waitForTimeout(500);
  ok(await page.evaluate(() => window.sim.mr.carmModel.children.every((m) => m.visible) && window.sim.needle.state === 'none'), 'after MR: C-arm model as before, no needle left');
  console.log('console errors:', errs.length ? errs : 'none'); if (errs.length) process.exitCode = 1;
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
