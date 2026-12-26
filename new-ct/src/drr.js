// Fluoroscopy image ("DRR": digitally reconstructed radiograph) from the CT volume.
// GPU: march X-rays from the tube through the CT and sum attenuation.
// CPU: auto-brightness, edge enhancement, noise, round field, like an image intensifier.
import * as THREE from 'three';

const VERT = /* glsl */`
in vec3 position; in vec2 uv; out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const FRAG = /* glsl */`
precision highp float; precision highp sampler3D;
uniform sampler3D vol;
uniform vec3 dims, spacing;          // voxels, mm per voxel
uniform vec3 src, detC, detU, detV;  // tube, detector centre and half-axes (mm, volume frame)
uniform float stepMM;
uniform float nOn, nR, nMu;          // needle: on/off, radius (mm), attenuation relative to water
#define NSEG 8
uniform vec3 nA[NSEG], nB[NSEG];     // steel needle as up to 8 straight pieces (a curved needle bends)
uniform int nSegs;
uniform vec3 nHub, nHubEnd;          // plastic hub from nHub to nHubEnd
uniform float mOn;                   // marker pen: metal tip from mA to mB
uniform vec3 mA, mB;
uniform sampler3D cTex;              // injected contrast (density 0..1) on a small grid
uniform float cOn, cMu;              // contrast on/off, attenuation of full-strength contrast vs water
uniform vec3 cOrigin, cDims, cSp;    // grid corner (needle grid voxel index), size (voxels), mm per voxel
in vec2 vUv; out vec4 outColor;

// length of the ray inside a cylinder a-b of radius r
float cylChord(vec3 ro, vec3 rd, vec3 a, vec3 b, float r) {
  vec3 ba = b - a; float L = length(ba); vec3 ax = ba / L;
  ro += rd * dot(0.5 * (a + b) - ro, rd);   // start near the cylinder (keeps float precision)
  vec3 oc = ro - a;
  float dax = dot(rd, ax), oax = dot(oc, ax);
  vec3 dp = rd - dax * ax, op = oc - oax * ax;
  float A = dot(dp, dp), B = dot(dp, op), C = dot(op, op) - r * r;
  float t0 = -1e6, t1 = 1e6;
  if (A < 1e-8) { if (C > 0.0) return 0.0; }
  else {
    float disc = B * B - A * C;
    if (disc <= 0.0) return 0.0;
    float sq = sqrt(disc);
    t0 = (-B - sq) / A; t1 = (-B + sq) / A;
  }
  if (abs(dax) > 1e-6) {
    float ta = -oax / dax, tb = (L - oax) / dax;
    t0 = max(t0, min(ta, tb)); t1 = min(t1, max(ta, tb));
  } else if (oax < 0.0 || oax > L) return 0.0;
  return max(0.0, t1 - t0);
}

// steel shaft: mean of 8 rays spread over 1.5 pixels, so its edge is smooth (no steps)
const vec2 SPREAD[8] = vec2[8](vec2(1, -3), vec2(-1, 3), vec2(5, 1), vec2(-3, -5), vec2(-5, 5), vec2(-7, -1), vec2(3, 7), vec2(7, -7));
float shaftPath(vec2 q, vec2 px) {
  float sum = 0.0;
  for (int j = 0; j < 8; j++) {
    vec2 s = q + SPREAD[j] * px * 1.5 / 16.0;
    vec3 rd = normalize(detC + detU * s.x + detV * s.y - src);
    float st = 0.0;
    for (int i = 0; i < NSEG; i++) { if (i >= nSegs) break; st += cylChord(src, rd, nA[i], nB[i], nR); }
    sum += min(st * nMu, 170.0);
  }
  return sum / 8.0;
}

// relative linear attenuation (water = 1) at an effective energy of ~55 keV
float muOf(float v) {
  float hu = v * 2550.0 - 1000.0;
  float m = max(0.0, 1.0 + hu * 0.001);
  return m * (1.0 + max(0.0, hu - 50.0) * 0.0009);
}
vec4 pack(float x) {
  x = clamp(x / 2000.0, 0.0, 0.999999);
  vec3 e = fract(x * vec3(1.0, 255.0, 65025.0));
  e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0);
  return vec4(e, 1.0);
}
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  vec3 P = detC + detU * q.x + detV * q.y;
  vec3 d = normalize(P - src);
  d += 1e-5 * (1.0 - step(1e-5, abs(d)));
  vec3 bmax = (dims - 1.0) * spacing;
  vec3 t0 = (vec3(0.0) - src) / d, t1 = (bmax - src) / d;
  vec3 tmin = min(t0, t1), tmax = max(t0, t1);
  float tn = max(max(max(tmin.x, tmin.y), tmin.z), 0.0);
  float tf = min(min(tmax.x, tmax.y), tmax.z);
  float sum = 0.0, shaft = 0.0;
  if (tf > tn) {
    int n = int((tf - tn) / stepMM);
    vec3 p = src + d * (tn + 0.5 * stepMM);
    vec3 tc = (p / spacing + 0.5) / dims;
    vec3 dtc = (d * stepMM / spacing) / dims;
    for (int i = 0; i < 2000; i++) {
      if (i >= n) break;
      sum += muOf(texture(vol, tc).r);
      tc += dtc;
    }
    sum *= stepMM;
  }
  if (cOn > 0.5) {
    vec3 cmin = (cOrigin - 0.5) * cSp, cmax = (cOrigin + cDims - 0.5) * cSp;
    vec3 a0 = (cmin - src) / d, a1 = (cmax - src) / d;
    vec3 amin = min(a0, a1), amax = max(a0, a1);
    float cn = max(max(max(amin.x, amin.y), amin.z), 0.0);
    float cf = min(min(amax.x, amax.y), amax.z);
    if (cf > cn) {
      float cstep = 0.75;
      int m = int((cf - cn) / cstep);
      vec3 p = src + d * (cn + 0.5 * cstep);
      vec3 tc = (p / cSp - cOrigin + 0.5) / cDims;
      vec3 dtc = (d * cstep / cSp) / cDims;
      float cs = 0.0;
      for (int i = 0; i < 600; i++) {
        if (i >= m) break;
        cs += texture(cTex, tc).r;
        tc += dtc;
      }
      sum += cs * cstep * cMu;
    }
  }
  if (mOn > 0.5) sum += min(cylChord(src, d, mA, mB, 1.0) * 90.0, 200.0);
  if (nOn > 0.5) {
    shaft = shaftPath(q, 2.0 * vec2(dFdx(vUv.x), dFdy(vUv.y)));      // kept apart (alpha): no edge enhancement on it
    // hollow plastic hub: a faint ring round the shaft when looking down the needle, about 10 % darker, as measured in a real picture (SPEC.md 11, no. 6)
    sum += (cylChord(src, d, nHub, nHubEnd, 3.2) - cylChord(src, d, nHub, nHubEnd, 2.4)) * 0.38;
  }
  outColor = vec4(pack(sum).rgb, shaft / 170.0);  // water-equivalent path length, mm
}`;

export class DRR {
  // grid: {dims, spacing} of volTex. cSpacing: mm per voxel of the contrast grid.
  // Both grids start at the same point (centre of voxel 0).
  constructor(renderer, volTex, grid, cSpacing = grid.spacing) {
    this.renderer = renderer;
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        vol: { value: volTex },
        dims: { value: new THREE.Vector3(...grid.dims) },
        spacing: { value: new THREE.Vector3(...grid.spacing) },
        src: { value: new THREE.Vector3() }, detC: { value: new THREE.Vector3() },
        detU: { value: new THREE.Vector3() }, detV: { value: new THREE.Vector3() },
        stepMM: { value: 1.0 },
        nOn: { value: 0 }, nR: { value: 0.36 }, nMu: { value: 90 },
        nA: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
        nB: { value: Array.from({ length: 8 }, () => new THREE.Vector3(0, 1, 0)) },
        nSegs: { value: 0 }, nHub: { value: new THREE.Vector3(0, 1, 0) },
        nHubEnd: { value: new THREE.Vector3(0, 2, 0) },
        mOn: { value: 0 }, mA: { value: new THREE.Vector3() }, mB: { value: new THREE.Vector3(0, 1, 0) },
        cTex: { value: null }, cOn: { value: 0 }, cMu: { value: 40 },
        cOrigin: { value: new THREE.Vector3() }, cDims: { value: new THREE.Vector3(1, 1, 1) },
        cSp: { value: new THREE.Vector3(...cSpacing) },
      },
      depthTest: false, depthWrite: false,
    });
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.targets = {};
  }

  target(size) {
    if (!this.targets[size]) {
      this.targets[size] = new THREE.WebGLRenderTarget(size, size, {
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
        type: THREE.UnsignedByteType, depthBuffer: false,
      });
    }
    return this.targets[size];
  }

  // needle: null, or {segments: [[a, b], ...], hub, hubEnd, radius} in volume mm
  setNeedle(n, pixelMM = 0.27) {
    const u = this.mat.uniforms;
    u.nOn.value = n ? 1 : 0;
    if (!n) return;
    // keep a thin needle visible at low resolution: widen it, but keep the same total shadow
    const r = Math.max(n.radius, 0.7 * pixelMM);
    u.nR.value = r;
    u.nMu.value = 90 * (n.radius / r) * (n.radius / r);
    const segs = n.segments.slice(0, 8);
    segs.forEach(([a, b], i) => { u.nA.value[i].copy(a); u.nB.value[i].copy(b); });
    u.nSegs.value = segs.length;
    u.nHub.value.copy(n.hub); u.nHubEnd.value.copy(n.hubEnd);
  }

  // marker pen metal tip: null or {a, b} in volume mm
  setMarker(m) {
    const u = this.mat.uniforms;
    u.mOn.value = m ? 1 : 0;
    if (m) { u.mA.value.copy(m.a); u.mB.value.copy(m.b); }
  }

  // contrast: Contrast object (see contrast.js)
  setContrast(c) {
    const u = this.mat.uniforms, k = c.uniforms();
    u.cTex.value = c.tex;
    u.cOn.value = k.on ? 1 : 0;
    u.cOrigin.value.set(...k.origin);
    u.cDims.value.set(...k.dims);
  }

  // frame: {src, detC, detU, detV} in volume mm. Returns Float32Array of path sums (row 0 = bottom), without
  // the steel needle shaft: that is in this.shaft, for toImage.
  render(frame, size, stepMM) {
    const u = this.mat.uniforms;
    u.src.value.copy(frame.src); u.detC.value.copy(frame.detC);
    u.detU.value.copy(frame.detU); u.detV.value.copy(frame.detV);
    u.stepMM.value = stepMM;
    const r = this.renderer, rt = this.target(size);
    const prevTarget = r.getRenderTarget(), prevXR = r.xr.enabled;
    r.xr.enabled = false;
    r.setRenderTarget(rt);
    r.render(this.scene, this.cam);
    const px = new Uint8Array(size * size * 4);
    r.readRenderTargetPixels(rt, 0, 0, size, size, px);
    r.setRenderTarget(prevTarget);
    r.xr.enabled = prevXR;
    const out = new Float32Array(size * size), shaft = this.shaft = new Float32Array(size * size);
    for (let i = 0, j = 0; i < out.length; i++, j += 4) {
      out[i] = (px[j] / 255 + px[j + 1] / 65025 + px[j + 2] / 16581375) * 2000;
      shaft[i] = px[j + 3] / 255 * 170;
    }
    return out;
  }
}

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length), dst = new Float32Array(src.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0; const o = y * w;
    for (let x = -r; x <= r; x++) acc += src[o + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc / n;
      acc += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return dst;
}

let seed = 12345;
function randn() { // fast gaussian-ish noise
  let s = 0;
  for (let i = 0; i < 3; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; s += seed / 4294967296; }
  return (s - 1.5) * 2;
}

// Turn path sums into a fluoroscopy picture. Dense (bone, metal, contrast) = dark.
export function toImage(sums, size, opts = {}) {
  const { flip = false, noise = 1, k = 0.012, shaft = null } = opts;
  // auto brightness (like a C-arm's ABC): exposure set by the centre of the field,
  // then a fixed, physical contrast: brightness ~ transmitted X-ray intensity.
  const vals = [];
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y += 2) for (let x = 0; x < size; x += 2) {
    const dx = (x - c) / c, dy = (y - c) / c;
    if (dx * dx + dy * dy < 0.3) vals.push(sums[y * size + x]);
  }
  vals.sort((a, b) => a - b);
  // ignore air outside the body (a lateral view near the skin, e.g. the sacral hiatus)
  const body = vals.filter((v) => v > 60);
  const ref = body.length > vals.length * 0.25 ? body[Math.floor(body.length * 0.5)] : vals[Math.floor(vals.length * 0.5)];
  const K = k; // display contrast (attenuation per mm water, softened by camera gamma)
  const blur = boxBlur(sums, size, size, Math.max(2, Math.round(size / 120)));
  const img = new ImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = flip ? size - 1 - x : x;
      const i = y * size + sx;
      const dx = (x - c) / c, dy = (y - c) / c, r2 = dx * dx + dy * dy;
      const o = ((size - 1 - y) * size + x) * 4; // canvas row 0 = top
      if (r2 > 1) { d[o] = d[o + 1] = d[o + 2] = 0; d[o + 3] = 255; continue; }
      let s = sums[i] + 0.9 * (sums[i] - blur[i]);         // edge enhancement
      if (shaft) s += 1.8 * shaft[i];                       // needle: as dark as before, but no white border
      let v = 0.58 * Math.exp(-K * (s - ref));             // dense = dark, air = white
      v = Math.min(1, v) * 0.96 + 0.03;
      v += noise * randn() * (0.012 + 0.025 * (1 - v));     // quantum mottle, more where dose is low
      v *= 1 - 0.18 * r2;                                   // intensifier vignetting
      const edge = Math.min(1, (1 - r2) * 40);              // soft round edge
      const b = Math.max(0, Math.min(255, v * 255 * edge));
      d[o] = b; d[o + 1] = b; d[o + 2] = b; d[o + 3] = 255;
    }
  }
  return img;
}
