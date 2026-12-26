// Soft tissues for the see-through views: dural sac, nerve roots, arteries, veins,
// discs, muscles and the thoracolumbar fascia. Meshes come from this patient's CT
// (tools/soft_tissue.py); nerve roots L3-S1 are traced on the CT (roots_source in ct.json: traced
// or guessed); fine parts at L3-S1 come from tools/fine_parts.py (data/fine.json); roots S2-S4 and lumbar segmental arteries are modelled.
import * as THREE from 'three';

export const VIEWS = [
  { name: 'Skin', skin: 1, show: [] },
  { name: 'Fascia', skin: 0.1, show: ['fascia', 'psoas', 'gluteal', 'sac', 'roots', 'ganglia', 'arteries', 'veins', 'discs', 'rectum', 'bone'] },
  { name: 'Muscles', skin: 0.1, show: ['erector', 'psoas', 'gluteal', 'sac', 'roots', 'ganglia', 'arteries', 'veins', 'discs', 'rectum', 'bone'] },
  { name: 'Nerves + vessels', skin: 0.1, show: ['sac', 'roots', 'ganglia', 'arteries', 'veins', 'discs', 'rectum', 'bone'] },
  { name: 'Ligaments', skin: 0.1, bone: 0.35, show: ['flavum', 'capsule', 'cartilage', 'sac', 'roots', 'ganglia', 'discs', 'bone'] },
  { name: 'Foramen', skin: 0.1, bone: 0.35, show: ['fat', 'veinF', 'cartilage', 'flavum', 'sac', 'roots', 'ganglia', 'arteries', 'veins', 'discs', 'bone'] },
  { name: 'Bones', skin: 0.22, show: ['bone'] },
];

const MATS = {
  sac: { color: 0xe9dfa6, roughness: 0.5, transparent: true, opacity: 0.6, depthWrite: false },
  roots: { color: 0xf2cf3a, roughness: 0.45 },
  arteries: { color: 0xc8322b, roughness: 0.4 },
  veins: { color: 0x3558b8, roughness: 0.45 },
  discs: { color: 0xa9c9d8, roughness: 0.6 },
  erector: { color: 0x9a3a33, roughness: 0.75 },
  psoas: { color: 0xa2443b, roughness: 0.75 },
  gluteal: { color: 0x8f3630, roughness: 0.8 },
  fascia: { color: 0xe8e3d6, roughness: 0.35, metalness: 0.05 },
  // fine parts, L3-4 to L5-S1 (data/fine.json, made by tools/fine_parts.py)
  flavum: { color: 0xe6c34a, roughness: 0.5 },
  capsule: { color: 0xd8e4ea, roughness: 0.4, transparent: true, opacity: 0.55, depthWrite: false },
  cartilage: { color: 0x7fc6e8, roughness: 0.25 },
  fat: { color: 0xf3d98b, roughness: 0.6, transparent: true, opacity: 0.4, depthWrite: false },
  veinF: { color: 0x3558b8, roughness: 0.45 },
  ganglia: { color: 0xf0a52e, roughness: 0.45 },
  rectum: { color: 0xb86b5e, roughness: 0.6, transparent: true, opacity: 0.55, depthWrite: false },
};

export class SoftTissue {
  constructor(patient, skinMat, boneMesh) {
    this.patient = patient;
    this.skinMat = skinMat;
    this.parts = { bone: boneMesh };
    this.view = 0;
  }

  // load in the background; the app works without it
  async load(meta, fetchBin, meshGeometry) {
    const soft = meta.soft;
    if (!soft) return;
    const add = (name, geom) => {
      const m = new THREE.Mesh(geom, new THREE.MeshStandardMaterial(MATS[name] || MATS.erector));
      if (name === 'sac' || name === 'rectum') m.renderOrder = 2;
      this.parts[name] = m;
      this.patient.add(m);
    };
    await Promise.all(Object.entries(soft.files).map(async ([name, file]) => {
      if (name === 'ligament') return;     // sacrococcygeal ligament: broken chips on this CT, not drawn (the needle still feels it)
      try { add(name, meshGeometry(await fetchBin(`data/${file}`))); } catch (e) { console.warn('soft tissue', name, e.message); }
    }));
    // nerve roots: a tube along each root, thicker at the dorsal root ganglion
    const roots = new THREE.Group(), ganglia = new THREE.Group();
    const rootMat = new THREE.MeshStandardMaterial(MATS.roots);
    const ganglion = (P, g) => {
      const drg = new THREE.Mesh(new THREE.SphereGeometry(3.6, 12, 10), rootMat);
      drg.position.copy(P[g]);
      drg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), P[g + 1].clone().sub(P[g - 1]).normalize());
      drg.scale.set(1, 1.7, 1);
      ganglia.add(drg);
    };
    for (const [lv, sides] of Object.entries(meta.anatomy.roots)) {
      for (const [s, pts] of Object.entries(sides)) {
        const P = pts.map((p) => new THREE.Vector3(...p));
        const start = P[0].clone().add(P[0].clone().sub(P[1]).setLength(4));   // begins inside the sac
        const curve = new THREE.CatmullRomCurve3([start, ...P]);
        roots.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 2.4, 8, false), rootMat));
        ganglion(P, meta.anatomy.ganglia?.[lv]?.[s] ?? 2);
        const end = new THREE.Mesh(new THREE.SphereGeometry(2.4, 8, 6), rootMat);
        end.position.copy(P[P.length - 1]);
        roots.add(end);
      }
    }
    // sacral roots (S1 traced, S2-S4 modelled): canal -> foramen -> in front of the sacrum
    const S = meta.anatomy.sacral;
    if (S) {
      for (const [lv, sides] of Object.entries(S.roots)) {
        for (const [s, pts] of Object.entries(sides)) {
          const P = pts.map((p) => new THREE.Vector3(...p)), g = S.ganglia?.[lv]?.[s];
          const curve = new THREE.CatmullRomCurve3(P);
          roots.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, g ? 2.4 : 1.9, 8, false), rootMat));
          if (g) ganglion(P, g);
        }
      }
    }
    // ganglion impar and the two sympathetic trunks joining at it (modelled)
    const I = meta.anatomy.impar;
    if (I) {
      for (const pts of Object.values(I.trunks)) {
        const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
        roots.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.9, 6, false), rootMat));
      }
      const gang = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), rootMat);
      gang.position.set(...I.ganglion);
      gang.scale.set(2.2, 1.6, 3.2);   // oval, about 4 x 3 x 6 mm
      roots.add(gang);
    }
    this.parts.roots = roots;
    this.parts.ganglia = ganglia;      // simple ovals; loadFine() puts the real shape in their place
    this.patient.add(roots, ganglia);
    // sacral epidural veins (modelled), joined to the real veins
    if (S && this.parts.veins) {
      const g = new THREE.Group();
      g.add(this.parts.veins);
      for (const line of S.veins) {
        const pts = line.filter((p) => p[2] > S.hiatus_apex[2]);   // lower down they came out through thin bone and gaps (blue crumbs)
        if (pts.length < 2) continue;
        const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
        g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 6, 0.9, 6, false), this.parts.veins.material));
      }
      this.parts.veins = g;
      this.patient.add(g);
    }
    // lumbar segmental arteries (modelled), joined to the real arteries
    if (soft.lumbar_arteries && this.parts.arteries) {
      const g = new THREE.Group();
      g.add(this.parts.arteries);
      for (const lv of Object.values(soft.lumbar_arteries)) {
        for (const pts of Object.values(lv)) {
          const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
          g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 1.1, 6, false), this.parts.arteries.material));
        }
      }
      this.parts.arteries = g;
      this.patient.add(g);
    }
    // median sacral artery and vein (modelled)
    if (I && I.vessels) {
      for (const [name, part] of [['artery', 'arteries'], ['vein', 'veins']]) {
        const pts = I.vessels[name];
        if (!pts || !this.parts[part]) continue;
        let g = this.parts[part];
        if (!g.isGroup) { const grp = new THREE.Group(); grp.add(g); this.patient.add(grp); this.parts[part] = g = grp; }
        const mat = g.children[0].material;
        const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
        g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 4, 0.8, 6, false), mat));
      }
    }
    this.apply();
    await this.loadFine(fetchBin, meshGeometry);
  }

  // fine parts, L3-4 to L5-S1: flavum, capsule, cartilage, foraminal fat, intervertebral veins, ganglia
  async loadFine(fetchBin, meshGeometry) {
    try {
      const { files } = JSON.parse(new TextDecoder().decode(await fetchBin('data/fine.json')));
      for (const f of files) {
        const g = meshGeometry(await fetchBin(`data/${f.file}`)), groups = {};
        for (const { kind, tri } of f.parts) {        // tri = [first triangle, count]; parts of one kind follow each other or not
          const name = { vein: 'veinF', ganglion: 'ganglia' }[kind] || kind;
          (groups[name] ||= []).push(tri);
        }
        for (const [name, tris] of Object.entries(groups)) {      // one mesh per kind
          const geom = new THREE.BufferGeometry(), all = g.index.array;
          geom.setAttribute('position', g.attributes.position);
          geom.setAttribute('normal', g.attributes.normal);
          const idx = new Uint32Array(tris.reduce((n, t) => n + t[1] * 3, 0));
          let k = 0;
          for (const [a, n] of tris) { idx.set(all.subarray(a * 3, (a + n) * 3), k); k += n * 3; }
          geom.setIndex(new THREE.BufferAttribute(idx, 1));
          const m = new THREE.Mesh(geom, new THREE.MeshStandardMaterial(MATS[name]));
          if (MATS[name].transparent) m.renderOrder = 2;
          if (this.parts[name]) this.patient.remove(this.parts[name]);
          this.parts[name] = m;
          this.patient.add(m);
        }
      }
    } catch (e) { console.warn('fine parts', e.message); }
    this.apply();
  }

  setView(i) {
    this.view = ((i % VIEWS.length) + VIEWS.length) % VIEWS.length;
    this.apply();
    return VIEWS[this.view].name;
  }

  apply() {
    const v = VIEWS[this.view], m = this.skinMat;
    m.transparent = v.skin < 1;
    m.opacity = v.skin;
    m.depthWrite = v.skin >= 1;
    m.needsUpdate = true;
    for (const [name, obj] of Object.entries(this.parts)) {
      obj.visible = v.skin >= 1 ? name === 'bone' : v.show.includes(name);
    }
    const b = this.parts.bone;         // see-through bone, drawn after the parts inside it
    b.material.transparent = !!v.bone;
    b.material.opacity = v.bone || 1;
    b.material.needsUpdate = true;
    b.renderOrder = v.bone ? 3 : 0;
    if (this.after) this.after(v);   // MR patient view (src/mr/mr.js) adjusts on top of the anatomy view
  }
}
