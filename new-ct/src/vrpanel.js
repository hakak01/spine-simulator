// A flat control panel for VR: buttons and sliders drawn on a canvas, used with a
// controller ray. Trigger clicks a button; hold the trigger on a slider and move to drag.
import * as THREE from 'three';

const GROW = 26;   // px: the button under the laser is drawn, and can be clicked, this much bigger on every side

export class VRPanel {
  constructor(wPx, hPx, widthM) {
    this.w = wPx; this.h = hPx;
    this.cv = document.createElement('canvas');
    this.cv.width = wPx; this.cv.height = hPx;
    this.g = this.cv.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthM, widthM * hPx / wPx),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true }));
    this.widgets = [];
    this.hover = null;
    this.lines = [];
    this.title = '';
    this.textTop = 0;
    this.textPx = 24;
  }

  /** Small grey heading over a row of buttons (y = its baseline). Not clickable. */
  heading(id, x, y, label) { this.widgets.push({ type: 'heading', id, x, y, w: -1, h: 0, label }); }

  button(id, x, y, w, h, label, onClick, isOn = () => false) {
    this.widgets.push({ type: 'button', id, x, y, w, h, label, onClick, isOn });
  }

  slider(id, x, y, w, h, label, min, max, get, set, fmt) {
    this.widgets.push({ type: 'slider', id, x, y, w, h, label, min, max, get, set, fmt });
  }

  px(uv) { return { x: uv.x * this.w, y: (1 - uv.y) * this.h }; }

  /** Where a button is now: bigger when the laser is on it (kept inside the panel). */
  box(k) {
    if (k.type !== 'button' || this.hover !== k.id) return k;
    const x = Math.max(4, k.x - GROW), y = Math.max(4, k.y - GROW);
    return { x, y, w: Math.min(this.w - 4, k.x + k.w + GROW) - x, h: Math.min(this.h - 4, k.y + k.h + GROW) - y };
  }

  at(uv) {
    const p = this.px(uv), hot = this.widgets.find((k) => k.type === 'button' && k.id === this.hover && (!k.when || k.when())), b = hot && this.box(hot);
    if (b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return hot;   // the big button lies on top
    return this.widgets.find((k) => (!k.when || k.when()) && p.x >= k.x && p.x <= k.x + k.w && p.y >= k.y - 6 && p.y <= k.y + k.h + 6) || null;
  }

  drag(k, uv) { // set a slider from a point on the panel
    const p = this.px(uv);
    const f = Math.max(0, Math.min(1, (p.x - k.x) / k.w));
    k.set(k.min + f * (k.max - k.min));
  }

  draw() {
    const g = this.g, W = this.w, H = this.h;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(17,22,28,0.94)';
    g.beginPath(); g.roundRect(0, 0, W, H, 28); g.fill();
    g.fillStyle = '#9fe3ff'; g.font = 'bold 34px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillText(this.title, 24, 48);
    for (const k of [...this.widgets].sort((a, b) => (a.id === this.hover) - (b.id === this.hover))) {   // the button under the laser is drawn last
      if (k.when && !k.when()) continue;
      const hot = this.hover === k.id;
      if (k.type === 'heading') {
        g.fillStyle = '#8fa1b3'; g.font = 'bold 21px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
        g.fillText(k.label, k.x, k.y);
      } else if (k.type === 'button') {
        const on = k.isOn(), b = this.box(k);
        g.fillStyle = on ? k.onTint || '#1f6f3f' : k.tint || (hot ? '#46586c' : '#2a3542');   // tint, onTint: own colours (MR panel)
        g.strokeStyle = hot ? '#ffe066' : on ? (k.onTint ? '#5b9bd8' : '#2c9a57') : '#4a5a6c'; g.lineWidth = hot ? 5 : 3;
        g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 14); g.fill(); g.stroke();
        let fs = Math.round(b.h * 0.42);
        g.fillStyle = '#fff'; g.font = `bold ${fs}px sans-serif`;
        while (fs > 12 && g.measureText(k.label).width > b.w - 16) { fs -= 2; g.font = `bold ${fs}px sans-serif`; }
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(k.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
      } else {
        const v = k.get(), f = (v - k.min) / (k.max - k.min);
        g.fillStyle = '#cfe8ff'; g.font = '26px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
        g.fillText(`${k.label}: ${k.fmt(v)}`, k.x, k.y - 8);
        const ty = k.y + k.h / 2;
        g.fillStyle = '#3a4757'; g.beginPath(); g.roundRect(k.x, ty - 7, k.w, 14, 7); g.fill();
        g.fillStyle = '#3fa7ff'; g.beginPath(); g.roundRect(k.x, ty - 7, k.w * f, 14, 7); g.fill();
        const zx = k.x + k.w * (k.min < 0 ? -k.min / (k.max - k.min) : 0);
        g.fillStyle = '#8fa1b3'; g.fillRect(zx - 1.5, ty - 14, 3, 28);           // zero mark
        g.fillStyle = hot ? '#ffe066' : '#ffffff';
        g.beginPath(); g.arc(k.x + k.w * f, ty, hot ? 19 : 16, 0, Math.PI * 2); g.fill();
      }
    }
    // checklist / feedback text
    let y = this.textTop;
    g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.font = `${this.textPx}px sans-serif`;
    const lh = this.textPx * 1.25;
    for (const l of this.lines) {
      g.fillStyle = l.ok === true ? '#6fdc8c' : l.ok === false ? '#ffb36b' : '#cfe8ff';
      const words = `${l.ok === true ? '✓ ' : l.ok === false ? '✗ ' : '• '}${l.text}`.split(' ');
      let line = '';
      for (const w of words) {
        const t = line ? `${line} ${w}` : w;
        if (g.measureText(t).width > W - 48) { g.fillText(line, 24, y); y += lh; line = `   ${w}`; } else line = t;
      }
      g.fillText(line, 24, y); y += lh * 1.2;
      if (y > H - 10) break;
    }
    this.tex.needsUpdate = true;
  }
}
