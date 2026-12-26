// Page check: phone (no WebXR), VR only, and MR offered (isSessionSupported stubbed, ?mr=1). Prints console errors.
// Run: node tests/browser/pagecheck.cjs   (Playwright + Chromium; the repo files are served by Playwright, no web server)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const OUT = (process.env.OUT || require('os').tmpdir()) + '/';
const URL0 = 'http://app.test/index.html';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
async function serve(page) {   // answer every request from the repo files (no web server needed)
  await page.route('http://app.test/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    const file = ROOT + path;
    if (!file.startsWith(ROOT + '/') || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    const ext = path.slice(path.lastIndexOf('.'));
    route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: TYPES[ext] || 'application/octet-stream' });
  });
}
const stub = (vr, ar) => `
  Object.defineProperty(navigator, 'xr', { value: { isSessionSupported: async (m) => m === 'immersive-vr' ? ${vr} : m === 'immersive-ar' ? ${ar} : false,
    addEventListener() {}, removeEventListener() {}, requestSession: async () => { throw new Error('no headset here'); } }, configurable: true });`;
const knee = JSON.stringify({
  calib: { hasTip: true, tipM: [0.01, -0.02, -0.17], hasAxis: true, axis: [0.05, -0.1, -0.99], tipRmsMM: 0.8, swingDeg: 30, tipSamples: 700, axisErrDeg: 0.4, twistDeg: 150, offAxisMM: 0.5, date: '1 Dec 2026, 10:00' },
  probe: { hasTip: true, tipM: [-0.01, -0.03, -0.16], hasAxis: false, axis: [0, 0, -1], adjMM: [0, 0, 0], adjDeg: [0, 0], tipRmsMM: 1.1, date: '2 Dec 2026' },
  hands: { swap: false } });

(async () => {
  const browser = await chromium.launch();
  for (const [name, init, q] of [['phone', '', ''], ['vr', stub(true, false), ''], ['mr', stub(true, true), '?mr=1']]) {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    const errs = [];
    page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/ReadPixels/.test(m.text()))) errs.push(`${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
    await serve(page);
    if (init) await page.addInitScript(init);
    if (name === 'mr') await page.addInitScript(`localStorage.setItem('knee-mr-settings-v1', ${JSON.stringify(knee)});`);
    await page.goto(URL0 + q);
    await page.waitForFunction(() => document.getElementById('loading').classList.contains('hide') || /Could not/.test(document.getElementById('loading').textContent), null, { timeout: 180000 });
    await page.waitForTimeout(1500);
    const info = await page.evaluate(() => ({
      loading: document.getElementById('loading').textContent, vrBtn: !!document.getElementById('vrbutton'),
      mrBtn: !document.getElementById('mrbutton').hidden, mrTab: !document.getElementById('tabbtn-mr').hidden, mr: !!(window.sim && window.sim.mr) }));
    console.log(name, JSON.stringify(info));
    if (name === 'phone') await page.screenshot({ path: OUT + 'phone.png' });
    if (name === 'mr') {
      await page.$eval('#tabbtn-mr', (b) => b.click());
      await page.$eval('[data-mrhand="left"]', (b) => b.click());
      await page.$eval('[data-mrview="ghost"]', (b) => b.click());
      await page.$eval('#mr-knee', (b) => b.click());
      const t = await page.evaluate(() => ({ list: document.getElementById('mr-list').innerText, note: document.getElementById('mr-note').innerText,
        saved: JSON.parse(localStorage.getItem('spine-mr-settings-v1')), knee: localStorage.getItem('knee-mr-settings-v1') }));
      console.log(t.list); console.log('NOTE:', t.note);
      console.log('saved:', t.saved.needleHand, t.saved.patientView, 'right rod source:', t.saved.rods.right.source, '| knee key unchanged:', t.knee === knee);
      await page.screenshot({ path: OUT + 'mr-tab.png' });
      const png = await page.evaluate(() => { const m = window.sim.mr; m.drawPanel(); return m.panel.cv.toDataURL(); });
      fs.writeFileSync(OUT + 'mr-panel.png', Buffer.from(png.split(',')[1], 'base64'));
      const help = await page.evaluate(() => { const m = window.sim.mr; if (m.helpCv) return m.helpCv.toDataURL(); m.page = 'help'; m.drawPanel(); return m.panel.cv.toDataURL(); });
      fs.writeFileSync(OUT + 'mr-help.png', Buffer.from(help.split(',')[1], 'base64'));
    }
    console.log(name, 'console errors/warnings:', errs.length ? errs : 'none');
    if (errs.length) process.exitCode = 1;
    await page.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
