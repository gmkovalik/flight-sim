// Famous landmarks, modelled by hand and placed at their real coordinates: the Colosseum, St Peter's, the Eiffel Tower,
// Big Ben, the Golden Gate Bridge, the Pyramids and more. Each one starts at a stored position and heading, then is
// fitted to its OpenStreetMap footprint (centre and orientation) so it sits exactly where it is in the imagery, and the
// generic OSM buildings underneath it are left out. Model frame: origin on the ground at the centre, +X along the
// landmark's main axis (its `bear`ing, degrees clockwise from north), +Y up.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { origin, toLocal, heightAt, env } from './world.js';
import { overpassQuery } from './osm.js';

const D2R = Math.PI / 180, MPD = 6378137 * D2R;
const V2 = (a, b) => new THREE.Vector2(a, b);

// ---------- materials and textures ----------
const glow = [];   // materials that light up at night: [material, strength]
function mat(color, o = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.85, metalness: o.metal ?? 0, map: o.map || null, transparent: !!o.opacity, opacity: o.opacity ?? 1, side: o.side || THREE.FrontSide, alphaTest: o.alphaTest || 0 });
  if (o.glow) { m.emissive = new THREE.Color(o.glowCol || color); if (o.map && o.glowMap !== false) m.emissiveMap = o.map; m.emissiveIntensity = 0; glow.push([m, o.glow]); }
  if (o.emissive) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = 1; }
  return m;
}
function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; return t;
}
function noise(x, w, h, n = 600, a = 0.06) { for (let i = 0; i < n; i++) { x.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${a * Math.random()})` : `rgba(255,255,255,${a * Math.random()})`; x.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 8, 2 + Math.random() * 8); } }
// arcades: tiers of round arches between pilasters, e.g. the Colosseum or the Leaning Tower (tiers listed bottom up as height fractions)
function arcadeTex(base, dark, bays, tiers, attic, rx) {
  return canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = base; x.fillRect(0, 0, w, h); noise(x, w, h);
    let y1 = h;
    tiers.forEach(f => {
      const th = f * h, y0 = y1 - th, bw = w / bays;
      for (let i = 0; i < bays; i++) {
        const cx = (i + 0.5) * bw, aw = bw * 0.58, top = y0 + th * 0.22;
        x.fillStyle = dark; x.beginPath(); x.moveTo(cx - aw / 2, y1 - th * 0.06); x.lineTo(cx - aw / 2, top + aw / 2); x.arc(cx, top + aw / 2, aw / 2, Math.PI, 0); x.lineTo(cx + aw / 2, y1 - th * 0.06); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(i * bw + 1, y0, bw * 0.08, th);   // pilaster
      }
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(0, y0, w, th * 0.05); x.fillStyle = 'rgba(255,255,255,0.15)'; x.fillRect(0, y0 + th * 0.05, w, th * 0.03);
      y1 = y0;
    });
    if (attic) { for (let i = 0; i < bays; i++) if (i % 2 === 0) { x.fillStyle = dark; x.fillRect((i + 0.4) * w / bays, y1 * 0.45, w / bays * 0.22, y1 * 0.2); } }
  }, rx, 1);
}
// a regular facade: columns of windows (lit at night through the emissive map)
function windowTex(base, win, cols, rows, rx = 1, ry = 1, deco) {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = base; x.fillRect(0, 0, w, h); noise(x, w, h, 200, 0.05);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { x.fillStyle = Math.random() < 0.3 ? '#e8c77a' : win; x.fillRect((c + 0.3) * w / cols, (r + 0.25) * h / rows, w / cols * 0.4, h / rows * 0.5); }
    if (deco) deco(x, w, h);
  }, rx, ry);
}
function latticeTex() {
  return canvasTex(128, 256, (x, w, h) => {
    x.clearRect(0, 0, w, h); x.strokeStyle = '#fff'; x.lineCap = 'square';
    x.lineWidth = 12; x.strokeRect(6, 6, w - 12, h - 12);
    x.lineWidth = 6; x.beginPath(); x.moveTo(0, 0); x.lineTo(w, h / 2); x.lineTo(0, h); x.moveTo(w, 0); x.lineTo(0, h / 2); x.lineTo(w, h); x.stroke();
    x.lineWidth = 3; x.beginPath(); x.moveTo(0, h / 4); x.lineTo(w, h / 4); x.moveTo(0, h * 3 / 4); x.lineTo(w, h * 3 / 4); x.stroke();
  }, 6, 10);
}

// ---------- geometry kit: parts grouped by material, merged into one mesh each ----------
function xform(g, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz))); return g;
}
class Kit {
  constructor() { this.m = new Map(); }
  add(g, mt, ...t) {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    if (t.length) xform(g, ...t);
    if (!this.m.has(mt)) this.m.set(mt, []); this.m.get(mt).push(g); return this;
  }
  box(w, h, d, x, y, z, mt, ry = 0) { return this.add(new THREE.BoxGeometry(w, h, d), mt, x, y + h / 2, z, ry); }   // y = bottom
  cyl(rt, rb, h, x, y, z, mt, seg = 24, o = {}) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg, 1, !!o.open, o.t0 || 0, o.tl || Math.PI * 2), mt, x, y + h / 2, z, o.ry || 0, o.rx || 0, o.rz || 0, o.sx || 1, 1, o.sz || 1); }
  lathe(pr, x, y, z, mt, seg = 32, sx = 1, sz = 1) { return this.add(new THREE.LatheGeometry(pr.map(([r, h]) => V2(Math.max(0, r), h)), seg), mt, x, y, z, 0, 0, 0, sx, 1, sz); }
  cone(r, h, x, y, z, mt, seg = 4, ry = Math.PI / 4) { return this.add(new THREE.ConeGeometry(r, h, seg), mt, x, y + h / 2, z, ry); }
  done() {
    const g = new THREE.Group();
    for (const [mt, gs] of this.m) { const mm = new THREE.Mesh(mergeGeometries(gs), mt); mm.castShadow = !mt.transparent; mm.receiveShadow = true; g.add(mm); }
    return g;
  }
}
// a parametric surface (u, v in 0..1)
function surf(nu, nv, fn) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = fn(i / nu, j / nv); pos.push(p[0], p[1], p[2]); uv.push(i / nu, j / nv); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const ellipse = (a, b, y) => u => [Math.cos(u * Math.PI * 2) * a, y, Math.sin(u * Math.PI * 2) * b];
const band = (e0, e1) => surf(96, 1, (u, v) => { const p = e0(u), q = e1(u); return [p[0] + (q[0] - p[0]) * v, p[1] + (q[1] - p[1]) * v, p[2] + (q[2] - p[2]) * v]; });
function shapeGeo(pts, depth, holes = []) {
  const s = new THREE.Shape(pts.map(p => V2(p[0], p[1])));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(p => V2(p[0], p[1]))));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 16 });
}
function columns(K, mt, n, x0, x1, z, y, h, r) { for (let i = 0; i < n; i++) K.cyl(r * 0.85, r, h, x0 + (x1 - x0) * i / Math.max(1, n - 1), y, z, mt, 10); }
const archPts = (w, h, n = 12) => { const p = [[-w / 2, 0], [w / 2, 0]]; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI; p.push([Math.cos(a) * w / 2, h - w / 2 + Math.sin(a) * w / 2]); } return p; };

// ---------- the models ----------
const B = {
  colosseum() {
    const K = new Kit(), A = 94, Bb = 78;
    const trav = mat('#cdb995', { map: arcadeTex('#cdb995', '#3a3128', 4, [0.22, 0.23, 0.23], true, 20), glow: 0.5, glowCol: '#ffc98a', side: THREE.DoubleSide });
    const inner = mat('#bfa983', { map: arcadeTex('#bfa983', '#3a3128', 4, [0.3, 0.3, 0.3], false, 16), glow: 0.35, glowCol: '#ffc98a', side: THREE.DoubleSide });
    const rows = canvasTex(64, 256, (x, w, h) => { x.fillStyle = '#a8916f'; x.fillRect(0, 0, w, h); noise(x, w, h, 150, 0.08); for (let i = 0; i < 16; i++) { x.fillStyle = 'rgba(40,30,20,0.45)'; x.fillRect(0, i * h / 16, w, h / 48); x.fillStyle = 'rgba(70,55,40,0.5)'; x.fillRect((i * 37) % w, i * h / 16, 6, h / 16); } }, 30, 1);
    const cavea = mat('#a8916f', { map: rows, side: THREE.DoubleSide }), sand = mat('#c9b38a'), dark = mat('#5e5040');
    // the outer ring stands to full height on the north side only; elsewhere the second ring is the outer face
    K.cyl(1, 1, 48, 0, 0, 0, trav, 96, { open: true, t0: Math.PI * 0.4, tl: Math.PI * 1.22, sx: A, sz: Bb });
    K.cyl(1, 1, 38, 0, 0, 0, inner, 96, { open: true, sx: A * 0.9, sz: Bb * 0.88 });
    K.add(band(ellipse(A * 0.9, Bb * 0.88, 38), ellipse(A * 0.78, Bb * 0.74, 31)), cavea);
    K.add(band(ellipse(A * 0.78, Bb * 0.74, 31), ellipse(44, 27, 5)), cavea);
    K.add(band(ellipse(44, 27, 5), ellipse(44, 27, 0)), dark);
    // arena: a reconstructed floor over half, the hypogeum's walls open in the other half
    const fl = new THREE.Shape(); fl.absellipse(0, 0, 43.5, 26.5, -Math.PI / 2, Math.PI / 2, false, 0);
    K.add(new THREE.ShapeGeometry(fl, 24), sand, 0, 1.5, 0, 0, -Math.PI / 2);
    K.add(new THREE.ShapeGeometry(new THREE.Shape().absellipse(0, 0, 43.5, 26.5, 0, Math.PI * 2, false, 0), 32), dark, 0, -2, 0, 0, -Math.PI / 2);
    for (let i = -5; i <= 5; i++) K.box(40, 4, 0.8, -21, -2, i * 4.4, cavea);
    return K.done();
  },
  stpeters() { // origin at the footprint centre: apse to the west (-X), facade to the east (+X); the dome over the crossing
    const K = new Kit(), dx = -38;
    const stone = mat('#ddd2b8', { glow: 0.45, glowCol: '#ffd9a0' });
    const fac = mat('#e2d8bf', { map: windowTex('#e2d8bf', '#4b4335', 6, 3, 1, 1, (x, w, h) => { for (let i = 0; i < 8; i++) { x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(i * w / 8, 0, w / 22, h); } }), glow: 0.5, glowCol: '#ffd9a0' });
    const lead = mat('#8d9ba2', { rough: 0.6, metal: 0.3, glow: 0.25, glowCol: '#cfe0ff' });
    K.box(150, 44, 52, 30, 0, 0, stone);                         // nave and aisles
    K.add(new THREE.CylinderGeometry(15, 15, 150, 20, 1, false, 0, Math.PI), lead, 30, 44, 0, 0, 0, Math.PI / 2);   // barrel roof
    K.box(60, 44, 150, dx, 0, 0, stone);                          // transepts
    for (const s of [-1, 1]) K.cyl(30, 30, 44, dx, 0, s * 75, stone, 24, { t0: s > 0 ? 0 : Math.PI, tl: Math.PI, ry: Math.PI / 2 });
    K.cyl(30, 30, 44, dx - 30, 0, 0, stone, 24, { t0: Math.PI, tl: Math.PI });   // west apse
    K.box(10, 50, 116, 104, 0, 0, fac);                           // facade and attic, with statues along the top
    for (let i = 0; i < 13; i++) K.box(1.6, 5.5, 1.6, 108, 50, -36 + i * 6, stone);
    for (const s of [-1, 1]) { K.box(14, 52, 14, 102, 0, s * 52, stone); K.cyl(3, 4, 8, 102, 52, s * 52, lead, 12); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { K.cyl(7, 7, 12, dx + sx * 36, 44, sz * 36, stone, 16); K.lathe([[7, 0], [6.5, 3], [4.5, 6], [0, 8]], dx + sx * 36, 56, sz * 36, lead, 16); }
    // drum with paired columns, the ribbed dome, lantern and cross
    K.cyl(22, 22, 30, dx, 44, 0, mat('#ddd2b8', { map: arcadeTex('#ddd2b8', '#3f3a30', 16, [0.8], false, 1), glow: 0.5, glowCol: '#ffd9a0' }), 32, { open: true });
    K.cyl(24, 24, 4, dx, 72, 0, stone, 32);
    K.lathe([...Array(13)].map((_, i) => { const a = i / 12 * Math.PI / 2; return [21.5 * Math.cos(a) ** 0.9, 76 + 44 * Math.sin(a) ** 1.25]; }), dx, 0, 0, lead, 32);
    for (let i = 0; i < 16; i++) K.add(surf(1, 12, (u, v) => { const a = v * Math.PI / 2, r = 21.9 * Math.cos(a) ** 0.9, t = i / 16 * Math.PI * 2 + (u - 0.5) * 0.04; return [dx + Math.cos(t) * r, 76 + 44 * Math.sin(a) ** 1.25, Math.sin(t) * r]; }), stone);
    K.cyl(4.5, 4.5, 11, dx, 118, 0, stone, 16); K.cone(4.8, 6, dx, 129, 0, lead, 16, 0);
    K.add(new THREE.SphereGeometry(1.4, 12, 8), mat('#c9a53a', { metal: 0.8, rough: 0.3 }), dx, 136, 0); K.box(0.4, 4, 0.4, dx, 136.5, 0, mat('#c9a53a', { metal: 0.8 })); K.box(0.4, 0.4, 2.2, dx, 139.2, 0, mat('#c9a53a', { metal: 0.8 }));
    return K.done();
  },
  stpeterssq() { // Bernini's colonnades around the obelisk; the square opens east toward Via della Conciliazione and west toward the basilica
    const K = new Kit(), st = mat('#e0d6c0', { glow: 0.4, glowCol: '#ffd9a0' }), a = 98, b = 118;
    for (const s of [-1, 1]) {
      const t0 = s > 0 ? 0.22 * Math.PI : 1.22 * Math.PI, tl = 0.56 * Math.PI;
      for (const k of [0, 1, 2, 3]) { const sc = 1 + k * 0.05; for (let i = 0; i <= 44; i++) { const t = t0 + tl * i / 44; K.cyl(0.75, 0.8, 15, Math.cos(t) * a * sc, 0, -Math.sin(t) * b * sc, st, 8); } }
      K.add(surf(40, 1, (u, v) => { const t = t0 + tl * u, sc = 0.98 + v * 0.2; return [Math.cos(t) * a * sc, 15, -Math.sin(t) * b * sc]; }), st);
      K.add(surf(40, 1, (u, v) => { const t = t0 + tl * u, sc = 0.98 + v * 0.2; return [Math.cos(t) * a * sc, 19.5, -Math.sin(t) * b * sc]; }), st);
      for (const sc of [0.98, 1.18]) K.add(surf(40, 1, (u, v) => { const t = t0 + tl * u; return [Math.cos(t) * a * sc, 15 + v * 4.5, -Math.sin(t) * b * sc]; }), st);
      for (let i = 0; i <= 28; i++) { const t = t0 + tl * i / 28; K.box(1, 3.2, 1, Math.cos(t) * a * 1.0, 19.5, -Math.sin(t) * b * 1.0, st); }
    }
    K.box(4, 8, 4, 0, 0, 0, st); K.add(new THREE.CylinderGeometry(1.1, 1.65, 25.5, 4), mat('#c4b49a', { glow: 0.4, glowCol: '#ffd9a0' }), 0, 8 + 12.75, 0, Math.PI / 4);
    K.cone(1.15, 2, 0, 33.5, 0, st); K.box(0.3, 3, 0.3, 0, 35.5, 0, mat('#c9a53a', { metal: 0.8 }));
    for (const s of [-1, 1]) { K.cyl(9, 9, 1, 0, 0, s * 52, st, 20); K.cyl(1.5, 2.5, 5, 0, 1, s * 52, st, 12); }
    return K.done();
  },
  pantheon() { // +X: the portico (north); the rotunda behind it
    const K = new Kit(), st = mat('#c9bea8', { glow: 0.4, glowCol: '#ffd29a' }), gr = mat('#9a948a'), lead = mat('#7d8488', { rough: 0.5, metal: 0.3 });
    const rc = -14;
    K.cyl(29, 29, 30, rc, 0, 0, st, 48);
    K.lathe([[29, 30], [28.5, 33], [26, 33.5], [25.5, 36], [23, 36.5], [21, 39], [16, 41.5], [9, 43.2], [4.5, 43.6], [4.5, 43.4]], rc, 0, 0, lead, 48);
    K.add(new THREE.CircleGeometry(4.5, 20), mat('#111'), rc, 43.65, 0, 0, -Math.PI / 2);
    K.box(10, 31, 40, 18, 0, 0, st);                                       // intermediate block
    K.box(34, 2, 34, 39, 0, 0, gr);
    for (const zz of [-15, -10.7, -6.4, -2.1, 2.1, 6.4, 10.7, 15]) K.cyl(0.65, 0.75, 14, 54, 2, zz, gr, 12);
    for (const zz of [-15, -6.4, 6.4, 15]) for (const xx of [46, 38]) K.cyl(0.65, 0.75, 14, xx, 2, zz, gr, 12);
    K.box(36, 3, 34, 39, 16, 0, st);
    K.add(shapeGeo([[-17, 0], [17, 0], [0, 8]], 36), st, 21, 19, 0, Math.PI / 2);
    K.add(shapeGeo([[-17.4, 0], [0, 8.2], [0, 8.6], [-17.4, 0.4]], 36), lead, 21, 19.2, 0, Math.PI / 2); K.add(shapeGeo([[17.4, 0], [0, 8.2], [0, 8.6], [17.4, 0.4]], 36), lead, 21, 19.2, 0, Math.PI / 2);
    return K.done();
  },
  vittoriano() { // +X: front (north, onto Piazza Venezia); the long side along Z
    const K = new Kit(), m = mat('#f1eee6', { glow: 0.55, glowCol: '#fff1d6' }), br = mat('#4a5a46', { metal: 0.6, rough: 0.45 }), gd = mat('#b99640', { metal: 0.7, rough: 0.35 });
    for (let i = 0; i < 6; i++) K.box(70 - i * 6, 5, 130 - i * 4, -i * 3, i * 4.5, 0, m);          // stepped terraces and stairs
    K.box(40, 34, 120, -16, 0, 0, m);
    // the curved portico of 16 columns, concave toward the front
    for (let i = 0; i < 16; i++) { const t = (i / 15 - 0.5) * 1.2; K.cyl(0.9, 1.0, 15, -16 + 10 - Math.cos(t) * 8 + 8, 34, Math.sin(t) * 52, m, 12); }
    K.add(surf(30, 1, (u, v) => { const t = (u - 0.5) * 1.25, r = v * 6; return [-6 - Math.cos(t) * 8 + 8 - r, 49, Math.sin(t) * 54]; }), m);
    K.box(14, 4, 112, -16, 49, 0, m);
    for (const s of [-1, 1]) { K.box(16, 22, 18, -12, 34, s * 55, m); K.box(8, 6, 4, -12, 56, s * 55, gd); K.box(3, 6, 3, -12, 62, s * 55, gd); }   // propylaea and their quadrigas
    K.box(6, 6, 3, 18, 26, 0, br); K.box(2, 4, 1.6, 18, 32, 0, br);           // equestrian statue
    K.box(4, 12, 10, 24, 20, 0, m); K.box(1.5, 5, 1.5, 26, 32, 0, gd);         // altar of the fatherland
    return K.done();
  },
  castel() {
    const K = new Kit(), br = mat('#b49c80', { glow: 0.35, glowCol: '#ffcf96' }), st = mat('#9a8670');
    K.box(86, 8, 86, 0, 0, 0, st);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.add(new THREE.CylinderGeometry(12, 13, 10, 5), st, sx * 43, 5, sz * 43, Math.PI / 4 + Math.atan2(sz, sx));
    K.cyl(32, 33, 21, 0, 0, 0, br, 48); K.box(34, 16, 30, 0, 21, 0, br); K.box(16, 9, 14, 0, 37, 0, br);
    K.box(1.5, 5, 1.5, 0, 46, 0, mat('#5f7a62', { metal: 0.5 })); K.box(5, 0.5, 1, 0, 49.5, 0, mat('#5f7a62', { metal: 0.5 }));
    return K.done();
  },
  eiffel() {
    const K = new Kit(), lt = latticeTex();
    const iron = mat('#705b45', { map: lt, alphaTest: 0.45, side: THREE.DoubleSide, metal: 0.4, rough: 0.7, glow: 1.1, glowCol: '#ffb347' });
    const solid = mat('#5e4c3a', { metal: 0.4, rough: 0.7, glow: 0.4, glowCol: '#ffb347' });
    const d = y => 4 + 50 * Math.exp(-y / 62), s = y => 3.5 + 9 * Math.exp(-y / 70), hs = [0, 15, 32, 50, 70, 95, 120, 150, 180];
    const seg = (c0x, c0z, s0, y0, c1x, c1z, s1, y1) => {
      const g = new THREE.CylinderGeometry(s1 * Math.SQRT2, s0 * Math.SQRT2, y1 - y0, 4, 1, true); g.rotateY(Math.PI / 4);
      const p = g.attributes.position, h = y1 - y0;
      for (let i = 0; i < p.count; i++) { const f = p.getY(i) / h + 0.5; p.setX(i, p.getX(i) + c0x + (c1x - c0x) * f); p.setZ(i, p.getZ(i) + c0z + (c1z - c0z) * f); p.setY(i, p.getY(i) + y0 + h / 2); }
      g.computeVertexNormals(); K.add(g, iron);
    };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i + 1 < hs.length; i++) seg(sx * d(hs[i]), sz * d(hs[i]), s(hs[i]), hs[i], sx * d(hs[i + 1]), sz * d(hs[i + 1]), s(hs[i + 1]), hs[i + 1]);
    const top = [180, 210, 240, 276], w = y => 10 * Math.exp(-(y - 180) / 115);
    for (let i = 0; i + 1 < top.length; i++) seg(0, 0, w(top[i]), top[i], 0, 0, w(top[i + 1]), top[i + 1]);
    for (const r of [0, Math.PI / 2]) for (const s2 of [-1, 1]) {   // the decorative arches under the first floor
      const g = new THREE.TorusGeometry(37, 1.1, 6, 40, Math.PI); xform(g, 0, 0, 0, 0, 0, 0, 1, 1.05, 1); g.translate(0, 0, s2 * 38); g.rotateY(r); K.add(g, solid);
    }
    K.box(72, 6, 72, 0, 54, 0, solid); K.box(76, 2.5, 76, 0, 60, 0, iron);
    K.box(42, 4, 42, 0, 113, 0, solid); K.box(45, 2, 45, 0, 117, 0, iron);
    K.box(17, 7, 17, 0, 272, 0, solid); K.box(10, 6, 10, 0, 279, 0, solid);
    K.cyl(1.2, 2.2, 30, 0, 285, 0, solid, 8); K.cyl(0.4, 0.8, 15, 0, 315, 0, solid, 6);
    return K.done();
  },
  arc() { // long side along X; the great arch passes through along Z
    const K = new Kit(), st = mat('#ddd3bd', { glow: 0.55, glowCol: '#ffe0b0' }), dk = mat('#3c3830');
    const outer = [[-22.5, 0], [22.5, 0], [22.5, 37], [-22.5, 37]], hole = archPts(14.6, 29.2).slice(2).concat([[-7.3, 0.01], [7.3, 0.01]]);
    const hp = [[-7.3, 0.01], [7.3, 0.01]]; for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI; hp.push([Math.cos(a) * 7.3, 21.9 + Math.sin(a) * 7.3]); } void hole;
    K.add(shapeGeo(outer, 22, [hp.slice(1).concat([hp[0]]).reverse()]), st, 0, 0, -11);
    K.box(45.6, 2.2, 22.6, 0, 37, 0, st); K.box(45, 10.5, 22, 0, 39.2, 0, st); K.box(45.8, 1.2, 22.8, 0, 48.8, 0, st);
    for (const s of [-1, 1]) { K.add(new THREE.PlaneGeometry(8.4, 18.7), dk, s * 22.55, 9.4, 0, s * Math.PI / 2); K.box(7, 11, 0.8, s * 15, 4, 11.3, st); K.box(7, 11, 0.8, s * 15, 4, -11.3, st); }
    return K.done();
  },
  notredame() { // +X toward the apse (east); the west facade with its two towers at -X
    const K = new Kit(), st = mat('#d3c8b0', { glow: 0.5, glowCol: '#ffe2b4' }), roof = mat('#66727a', { metal: 0.4, rough: 0.5 }), glass = mat('#2a2d48', { metal: 0.3, rough: 0.3, glow: 0.3, glowCol: '#6d5bd0' });
    K.box(100, 20, 40, -5, 0, 0, st); K.box(100, 33, 14, -5, 0, 0, st);
    K.add(shapeGeo([[-7, 0], [7, 0], [0, 10]], 100), roof, -55, 33, 0, Math.PI / 2);
    K.box(14, 33, 48, 8, 0, 0, st); K.add(shapeGeo([[-7, 0], [7, 0], [0, 10]], 48), roof, 8, 33, -24, 0);
    K.cyl(7, 7, 33, 45, 0, 0, st, 16, { t0: 0, tl: Math.PI }); K.cyl(20, 20, 20, 45, 0, 0, st, 20, { t0: 0, tl: Math.PI }); K.cone(7.5, 10, 45, 33, 0, roof, 12, 0);
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) K.add(new THREE.BoxGeometry(1.2, 1.2, 15), st, -45 + i * 13, 24, s * 14.5, 0, s * 0.55);   // flying buttresses
    K.box(14, 46, 41, -62, 0, 0, st);
    for (const s of [-1, 1]) K.box(14, 23, 14, -62, 46, s * 13.5, st);
    K.add(new THREE.CircleGeometry(4.8, 24), glass, -69.05, 26, 0, -Math.PI / 2);
    for (const zz of [-12, 0, 12]) K.add(new THREE.PlaneGeometry(5, 9), mat('#2f2a24'), -69.05, 4.5, zz, -Math.PI / 2);
    K.cyl(0.3, 2.2, 53, 8, 43, 0, roof, 8);   // the spire over the crossing
    K.add(new THREE.CircleGeometry(4.5, 24), glass, 8, 24, 24.05); K.add(new THREE.CircleGeometry(4.5, 24), glass, 8, 24, -24.05, Math.PI);
    return K.done();
  },
  louvre() {
    const K = new Kit(), gl = mat('#a9c3d1', { opacity: 0.55, metal: 0.7, rough: 0.1, side: THREE.DoubleSide, map: canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#c8dbe6'; x.fillRect(0, 0, w, h); x.strokeStyle = '#3a4650'; x.lineWidth = 3; for (let i = 0; i <= 8; i++) { x.beginPath(); x.moveTo(i * w / 8, 0); x.lineTo(i * w / 8, h); x.moveTo(0, i * h / 8); x.lineTo(w, i * h / 8); x.stroke(); } }, 3, 3), glow: 0.9, glowCol: '#ffe1a8' });
    K.cone(35.4 / Math.SQRT2, 21.6, 0, 0, 0, gl);
    for (const [x, z] of [[0, 34], [0, -34], [34, 0]]) K.cone(5.5, 4.8, x, 0, z, gl);
    K.add(new THREE.PlaneGeometry(26, 26), mat('#6a8794', { metal: 0.6, rough: 0.15 }), -36, 0.2, 0, 0, -Math.PI / 2);
    return K.done();
  },
  sacrecoeur() { // +X: the front (looking down over Paris)
    const K = new Kit(), w = mat('#f4f0e7', { glow: 0.6, glowCol: '#fff3dc' });
    K.box(70, 28, 40, 0, 0, 0, w); K.box(30, 28, 70, -5, 0, 0, w);
    K.box(12, 24, 34, 38, 0, 0, w); for (const zz of [-10, 0, 10]) K.add(new THREE.PlaneGeometry(6, 12), mat('#3b3a36'), 44.05, 6, zz, Math.PI / 2);
    K.cyl(13, 13, 20, -2, 28, 0, w, 24);
    K.lathe([[14, 0], [14.5, 6], [12.5, 16], [8, 24], [2.5, 28], [0, 29]], -2, 48, 0, w, 32);
    K.cyl(2.2, 2.4, 6, -2, 76, 0, w, 12); K.cone(2.4, 3, -2, 82, 0, w, 12, 0);
    for (const s of [-1, 1]) { K.cyl(5, 5, 8, 26, 24, s * 13, w, 16); K.lathe([[5.5, 0], [5, 4], [3, 7], [0, 9]], 26, 32, s * 13, w, 16); }
    K.box(12, 60, 12, -42, 0, 0, w); K.cyl(5, 5, 14, -42, 60, 0, w, 16); K.lathe([[5.5, 0], [5, 4], [2.5, 8], [0, 10]], -42, 74, 0, w, 16);
    return K.done();
  },
  bigben() {
    const K = new Kit(), st = mat('#c9b27a', { map: windowTex('#c9b27a', '#57492f', 3, 10, 1, 4), glow: 0.6, glowCol: '#ffd88a' }), roof = mat('#2e3b3c', { metal: 0.4, rough: 0.5 }), gold = mat('#c7a240', { metal: 0.8, rough: 0.3 });
    const face = canvasTex(256, 256, (x, w, h) => {
      x.fillStyle = '#efe6cf'; x.beginPath(); x.arc(128, 128, 120, 0, 7); x.fill(); x.strokeStyle = '#222'; x.lineWidth = 6; x.stroke();
      x.fillStyle = '#222'; x.font = '700 26px serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((t, i) => { const a = i / 12 * Math.PI * 2 - Math.PI / 2; x.fillText(t, 128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92); });
      x.lineWidth = 8; x.beginPath(); x.moveTo(128, 128); x.lineTo(128, 50); x.moveTo(128, 128); x.lineTo(180, 150); x.stroke();
    });
    const fm = mat('#efe6cf', { map: face, emissive: '#000' }); fm.emissive = new THREE.Color('#ffe9b0'); fm.emissiveMap = face; fm.emissiveIntensity = 0; glow.push([fm, 0.9]);
    K.box(12, 55, 12, 0, 0, 0, st); K.box(14, 12, 14, 0, 55, 0, st);
    for (const r of [0, 1, 2, 3]) K.add(new THREE.CircleGeometry(3.5, 32), fm, Math.sin(r * Math.PI / 2) * 7.05, 61, Math.cos(r * Math.PI / 2) * 7.05, r * Math.PI / 2);
    K.box(12.5, 10, 12.5, 0, 67, 0, st); K.cone(9.5, 16, 0, 77, 0, roof); K.cone(2.5, 4, 0, 93, 0, gold);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.cone(1.2, 6, sx * 6, 77, sz * 6, gold);
    return K.done();
  },
  londoneye() { // the wheel stands in the X-Y plane
    const K = new Kit(), wh = mat('#e9edf0', { metal: 0.6, rough: 0.35, glow: 0.7, glowCol: '#7ab8ff' }), cap = mat('#bcd3df', { opacity: 0.7, metal: 0.6, rough: 0.1 });
    const R = 60, hy = 75;
    K.add(new THREE.TorusGeometry(R, 1.2, 8, 96), wh, 0, hy, 0); K.add(new THREE.TorusGeometry(R - 4, 0.6, 6, 96), wh, 0, hy, 0);
    for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2, g = new THREE.CylinderGeometry(0.12, 0.12, R, 4); g.translate(0, R / 2, 0); g.rotateZ(a); K.add(g, wh, 0, hy, 0); }
    for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2; K.add(new THREE.SphereGeometry(1.6, 10, 8), cap, Math.cos(a) * (R + 2), hy + Math.sin(a) * (R + 2), 0, 0, 0, 0, 2.2, 1.3, 1.6); }
    K.cyl(3, 3, 6, 0, hy - 3, 0, wh, 16, { rx: Math.PI / 2 });
    for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(1.2, 1.8, Math.hypot(hy, 40), 10); g.translate(0, Math.hypot(hy, 40) / 2, 0); g.rotateX(-Math.atan2(40, hy)); g.rotateY(s * 0.3); K.add(g, wh, 0, 0, -40); }
    return K.done();
  },
  towerbridge() { // along X across the river; base at the water
    const K = new Kit(), st = mat('#cfc6b2', { glow: 0.55, glowCol: '#ffe0b0' }), bl = mat('#5f8fc4', { metal: 0.5, rough: 0.45 }), rf = mat('#3e4a4f', { metal: 0.4 });
    for (const s of [-1, 1]) {
      const x = s * 39.5;
      K.box(22, 16, 26, x, -6, 0, mat('#8f8a80')); K.box(18, 34, 22, x, 9, 0, st);
      for (const ax of [-1, 1]) for (const az of [-1, 1]) { K.box(4.5, 14, 4.5, x + ax * 7.5, 43, az * 9.5, st); K.cone(3.4, 8, x + ax * 7.5, 57, az * 9.5, rf); }
      K.box(14, 14, 18, x, 43, 0, st); K.cone(10, 10, x, 57, 0, rf);
      // the side spans' suspension chains down to the abutments
      for (const z of [-9, 9]) K.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x + s * 9, 36, z), new THREE.Vector3(x + s * 45, 16, z), new THREE.Vector3(x + s * 91, 12, z)]), 20, 0.7, 6), bl);
      K.box(82, 2.5, 18, x + s * 50, 8, 0, bl);
    }
    K.box(61, 2.5, 18, 0, 8, 0, bl);
    for (const z of [-5, 5]) { K.box(61, 4, 3, 0, 40, z, bl); }
    for (const s of [-1, 1]) K.box(20, 12, 24, s * 135, -4, 0, st);
    return K.done();
  },
  liberty() { // faces +X; right arm (torch) on the +Z side
    const K = new Kit(), cu = mat('#6fa898', { rough: 0.6, metal: 0.2, glow: 0.45, glowCol: '#bff5e4' }), st = mat('#b9b1a0'), gr = mat('#8d8a80');
    const star = []; for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2, r = i % 2 ? 36 : 52; star.push([Math.cos(a) * r, Math.sin(a) * r]); }
    K.add(shapeGeo(star, 8), gr, 0, 8, 0, 0, Math.PI / 2);
    K.add(new THREE.CylinderGeometry(10, 14, 39, 4), st, 0, 27.5, 0, Math.PI / 4);
    K.box(16, 3, 16, 0, 47, 0, st);
    K.lathe([[6.5, 0], [6, 10], [5, 20], [4.2, 26], [3.6, 30], [2.6, 32], [1.4, 33], [0, 33.5]], 0, 50, 0, cu, 20);
    K.add(new THREE.SphereGeometry(2.4, 16, 12), cu, 0.6, 85.5, 0);
    for (let i = 0; i < 7; i++) { const a = (i / 6 - 0.5) * Math.PI * 1.1; const g = new THREE.ConeGeometry(0.35, 3.2, 6); g.translate(0, 1.6, 0); g.rotateZ(-Math.PI / 2 + 0.25); g.rotateY(a); K.add(g, cu, 0.6, 87.3, 0); }
    K.add(new THREE.CylinderGeometry(0.9, 1.3, 12.5, 10), cu, 0.5, 88, 3.4, 0, 0.12);   // raised right arm
    K.cyl(1.2, 0.8, 1.5, 1.2, 94, 4.1, mat('#c9a53a', { metal: 0.8 }), 10); K.cone(0.9, 2.2, 1.2, 95.5, 4.1, mat('#ffcf5a', { emissive: '#ff9f1a' }), 10, 0);
    K.box(1.2, 6.5, 4, 2.6, 72, -3.5, cu);   // tablet
    return K.done();
  },
  empirestate() { // long axis along the cross streets
    const K = new Kit(), fac = mat('#c2bcae', { map: windowTex('#c2bcae', '#3b4049', 8, 8, 4, 20), glow: 0.4, glowCol: '#ffe0a0' });
    const tiers = [[130, 57, 0, 25], [100, 52, 25, 72], [80, 48, 72, 81], [58, 45, 81, 260], [50, 40, 260, 300], [38, 30, 300, 320], [28, 24, 320, 340], [20, 18, 340, 360], [12, 12, 360, 373]];
    for (const [l, w, y0, y1] of tiers) K.box(l, y1 - y0, w, 0, y0, 0, fac);
    K.cyl(4, 5, 8, 0, 373, 0, mat('#d8d4ca', { glow: 1.2, glowCol: '#ffffff' }), 12); K.cyl(1, 2, 12, 0, 381, 0, mat('#aaa'), 8); K.cyl(0.4, 0.8, 50, 0, 393, 0, mat('#888'), 6);
    return K.done();
  },
  goldengate() { // along X; deck 67 m above the water, towers 227 m
    const K = new Kit(), or = mat('#c0442f', { rough: 0.55, metal: 0.3, glow: 0.35, glowCol: '#ffb08a' }), cn = mat('#9a958c');
    const tx = 640, side = 343, deckY = 67, L = 1370;
    K.box(2 * L, 7.5, 27, 0, deckY - 7.5, 0, or); K.box(2 * L, 0.5, 25, 0, deckY, 0, mat('#4d4f52'));
    for (const s of [-1, 1]) {
      K.box(40, 25, 50, s * tx, -10, 0, cn);
      for (const z of [-14, 14]) { K.box(11, 100, 10, s * tx, 15, z, or); K.box(9, 112, 8, s * tx, 115, z, or); }
      for (const y of [70, 120, 165, 205, 222]) K.box(9, 5, 28, s * tx, y, 0, or);
      for (const z of [-14, 14]) { // side-span cables down to the anchorages
        K.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * tx, 227, z), new THREE.Vector3(s * (tx + side * 0.5), 135, z), new THREE.Vector3(s * (tx + side), deckY + 5, z)]), 24, 0.9, 6), or);
      }
      K.box(30, deckY + 15, 40, s * (tx + side), -10, 0, cn);
    }
    for (const z of [-14, 14]) {
      const pts = []; for (let i = 0; i <= 40; i++) { const x = -tx + 2 * tx * i / 40; pts.push(new THREE.Vector3(x, deckY + 3 + (227 - deckY - 3) * (x / tx) ** 2, z)); }
      K.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.9, 6), or);
      for (let x = -tx + 15; x < tx; x += 16) { const top = deckY + 3 + (227 - deckY - 3) * (x / tx) ** 2; K.box(0.15, top - deckY, 0.15, x, deckY, z, or); }
    }
    return K.done();
  },
  harbourbridge() { // along X; deck 49 m, arch top 134 m
    const K = new Kit(), stl = mat('#6f7579', { metal: 0.6, rough: 0.5, glow: 0.3, glowCol: '#c8e0ff' }), gr = mat('#b9ab92', { glow: 0.3, glowCol: '#ffe0b0' });
    const half = 251.5, deck = 49;
    K.box(1149, 3, 48, 0, deck - 3, 0, stl);
    for (const z of [-15, 15]) {
      for (const [top, y0] of [[134, 6], [118, 6]]) { const pts = []; for (let i = 0; i <= 40; i++) { const x = -half + 2 * half * i / 40; pts.push(new THREE.Vector3(x, y0 + (top - y0) * (1 - (x / half) ** 2), z)); } K.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 2.2, 6), stl); }
      for (let x = -half + 14; x < half; x += 14) { const yt = 6 + 128 * (1 - (x / half) ** 2), yb = Math.max(deck, 6 + 112 * (1 - (x / half) ** 2)); if (yt > deck) K.box(0.8, Math.abs(yt - yb) + 0.1, 0.8, x, Math.min(yt, yb), z, stl); if (yb > deck + 1) K.box(0.6, yb - deck, 0.6, x, deck, z, stl); }
    }
    for (const s of [-1, 1]) for (const z of [-20, 20]) K.box(22, 89, 18, s * (half + 22), 0, z, gr);
    return K.done();
  },
  operahouse() { // +X: the harbour end of Bennelong Point; shells cut from one sphere open toward it
    const K = new Kit(), tile = mat('#f3f0e6', { rough: 0.4, map: canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#f5f2ea'; x.fillRect(0, 0, w, h); x.strokeStyle = 'rgba(160,150,120,0.4)'; x.lineWidth = 2; for (let i = -8; i < 16; i++) { x.beginPath(); x.moveTo(i * 16, 0); x.lineTo(i * 16 + 64, h); x.stroke(); } }, 6, 6), glow: 0.5, glowCol: '#fff3dc' });
    tile.side = THREE.DoubleSide;
    const glass = mat('#2a3540', { metal: 0.6, rough: 0.15, side: THREE.DoubleSide, glow: 0.45, glowCol: '#ffd9a0' }), pod = mat('#c9a88c');
    const by = 6;
    K.box(160, by, 100, -5, 0, 0, pod);
    // a sail shell: a pointed-arch mouth (glass) leaning out toward dir, its roof sweeping back down to the podium
    const shell = (xm, cz, H, W, D, dir) => {
      const arch = u => { const s = 2 * u - 1, ya = H * Math.pow(1 - Math.abs(s), 0.7); return [xm + dir * 0.3 * ya, ya, cz + s * W]; };
      K.add(surf(16, 14, (u, v) => { const m = arch(u), a = v * Math.PI / 2; return [m[0] - dir * D * Math.sin(a) - dir * 0.3 * m[1] * Math.sin(a), by + m[1] * Math.cos(a), cz + (m[2] - cz) * (1 - 0.15 * v)]; }), tile);
      K.add(surf(16, 1, (u, v) => { const m = arch(u); return [xm - dir * 1.5 + (m[0] - xm + dir * 1.5) * v, by + m[1] * v, cz + (m[2] - cz) * v]; }), glass);
    };
    for (const cz of [-22, 22]) { const k = cz < 0 ? 1 : 0.88; shell(55, cz, 60 * k, 22 * k, 40 * k, 1); shell(28, cz, 50 * k, 19 * k, 32 * k, 1); shell(5, cz, 38 * k, 16 * k, 24 * k, 1); shell(-28, cz, 26 * k, 14 * k, 18 * k, -1); }
    shell(-62, 0, 18, 10, 12, 1); shell(-76, 0, 13, 8, 9, -1);
    return K.done();
  },
  pisa() { // leans toward +X
    const K = new Kit(), mb = mat('#eee8da', { map: arcadeTex('#eee8da', '#7a7466', 12, [1], false, 3), glow: 0.5, glowCol: '#fff0d0' }), pl = mat('#f2ede2');
    const T = new Kit();
    T.cyl(7.7, 7.7, 11, 0, 0, 0, mb, 32);
    for (let i = 0; i < 6; i++) { T.cyl(7.3, 7.3, 6.2, 0, 11 + i * 6.6, 0, mb, 32); T.cyl(7.9, 7.9, 0.5, 0, 11 + i * 6.6 + 6.2, 0, pl, 32); }
    T.cyl(5.2, 5.2, 7, 0, 50.6, 0, mb, 24); T.cyl(5.5, 5.5, 0.4, 0, 57.6, 0, pl, 24);
    const tw = T.done(); tw.rotation.z = -3.97 * D2R;
    const g = K.done(); g.add(tw); return g;
  },
  pyramid(base, h, cap = 0) {
    const K = new Kit(), m = mat('#c9ad80', { rough: 0.95, glow: 0.3, glowCol: '#ffd8a0', map: canvasTex(256, 256, (x, w, hh) => { x.fillStyle = '#c9ad80'; x.fillRect(0, 0, w, hh); for (let r = 0; r < 32; r++) { x.fillStyle = `rgba(0,0,0,${0.08 + (r % 2) * 0.05})`; x.fillRect(0, r * 8, w, 1.5); } noise(x, w, hh, 400, 0.08); }, 1, 6) });
    K.cone(base / Math.SQRT2, h, 0, 0, 0, m);
    if (cap) K.cone(base / Math.SQRT2 * cap, h * cap + 0.1, 0, h * (1 - cap), 0, mat('#ddcaa6', { rough: 0.7 }));
    return K.done();
  },
  sphinx() { // faces +X
    const K = new Kit(), m = mat('#c4a679', { rough: 0.95 });
    K.box(50, 12, 12, -6, 0, 0, m); K.box(16, 3, 4, 26, 0, -4, m); K.box(16, 3, 4, 26, 0, 4, m);
    K.box(10, 10, 9, 16, 10, 0, m); K.box(5, 7, 7, 20, 14, 0, m); K.box(4, 3, 10, 18, 15, 0, m);
    return K.done();
  },
  burj() {
    const K = new Kit(), gl = mat('#9fb3c2', { metal: 0.75, rough: 0.2, glow: 0.6, glowCol: '#cfe6ff' });
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3;
      for (let k = 0; k < 9; k++) { const y0 = k * 62, len = 62 - k * 6.5 - i * 2.2, top = y0 + 62 + (i === k % 3 ? 0 : -18); if (len < 6) break; const r = 14 + len / 2; K.add(new THREE.BoxGeometry(len, top - y0, 18 - k), gl, Math.cos(a) * r * 0.8, y0 + (top - y0) / 2, -Math.sin(a) * r * 0.8, a); }
    }
    K.cyl(14, 22, 600, 0, 0, 0, gl, 6); K.cyl(5, 12, 100, 0, 600, 0, gl, 6); K.cyl(0.8, 5, 128, 0, 700, 0, gl, 6);
    return K.done();
  },
  taj() {
    const K = new Kit(), w = mat('#f5f2ea', { glow: 0.55, glowCol: '#fff4e0' }), dk = mat('#3a3631'), rs = mat('#a5543a');
    K.box(300, 1, 120, -60, -0.5, 0, rs);
    K.box(95, 7, 95, 0, 0, 0, w);
    const oct = []; for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; oct.push([Math.cos(a) * 30.5, Math.sin(a) * 30.5]); }
    K.add(shapeGeo(oct, 32), w, 0, 7 + 32, 0, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; K.add(new THREE.PlaneGeometry(12, 22), dk, Math.cos(a) * 28.3, 7 + 11, -Math.sin(a) * 28.3, a + Math.PI / 2); }
    K.cyl(14, 14, 8, 0, 39, 0, w, 32);
    K.lathe([[14, 0], [17, 5], [18, 9], [16.5, 14], [11, 20], [5, 24], [1.5, 26], [0.8, 27], [0.3, 31]], 0, 47, 0, w, 40);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { K.cyl(4, 4, 6, sx * 18, 39, sz * 18, w, 12); K.lathe([[4.5, 0], [4.8, 2], [3.5, 4.5], [1, 6.5], [0, 7]], sx * 18, 45, sz * 18, w, 12); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x = sx * 44, z = sz * 44; K.cyl(2.2, 2.9, 40, x, 7, z, w, 12); for (const y of [20, 33]) K.cyl(3.2, 3.2, 0.8, x, 7 + y, z, w, 12); K.cyl(2.8, 2.8, 3, x, 47, z, w, 8); K.lathe([[3.2, 0], [2.6, 2], [0, 4]], x, 50, z, w, 12); }
    return K.done();
  },
  christ() { // faces +X, arms along Z
    const K = new Kit(), m = mat('#dcd8cc', { rough: 0.8, glow: 0.8, glowCol: '#f4f8ff' });
    K.box(9, 8, 9, 0, 0, 0, mat('#bdb7a8'));
    K.lathe([[3.6, 0], [3.2, 8], [2.6, 16], [2.4, 21], [2, 23]], 0, 8, 0, m, 16);
    K.box(2.6, 2.4, 28, 0, 28.5, 0, m); K.box(3.6, 3.5, 7, 0, 26.5, 0, m);
    K.add(new THREE.SphereGeometry(1.5, 12, 10), m, 0.2, 33, 0, 0, 0, 0, 1, 1.25, 1);
    return K.done();
  },
  spaceneedle() {
    const K = new Kit(), w = mat('#eceae4', { metal: 0.3, rough: 0.5, glow: 0.6, glowCol: '#ffffff' }), gd = mat('#d68b2e', { metal: 0.4, rough: 0.5 });
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
      const a = i * Math.PI * 2 / 3 + s * 0.18, pts = []; for (let k = 0; k <= 12; k++) { const y = k / 12 * 158, r = 4 + 15 * ((y - 110) / 110) ** 2; pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
      K.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.9, 6), w);
    }
    K.cyl(3, 3, 158, 0, 0, 0, w, 10);
    K.lathe([[4, 0], [22, 2], [28, 5], [29, 8], [24, 11], [14, 14], [4, 16]], 0, 150, 0, gd, 40); K.cyl(29.5, 29.5, 1.5, 0, 156, 0, w, 40);
    K.cyl(0.4, 1.5, 18, 0, 166, 0, w, 8);
    return K.done();
  },
  cntower() {
    const K = new Kit(), c = mat('#c9c5bc', { glow: 0.5, glowCol: '#bfe0ff' });
    K.cyl(4.5, 9, 447, 0, 0, 0, c, 6);
    for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; K.add(shapeGeo([[0, 0], [16, 0], [4, 330], [0, 335]], 2.5), c, 0, 0, 0, a, 0, 0); }
    K.lathe([[6, 0], [17, 4], [19, 12], [18, 20], [13, 26], [6, 30]], 0, 330, 0, c, 32); K.cyl(9, 9, 10, 0, 444, 0, c, 16);
    K.cyl(0.6, 3.5, 100, 0, 454, 0, mat('#ddd'), 8);
    return K.done();
  },
  brandenburg() { // long side along X
    const K = new Kit(), st = mat('#d8cfb7', { glow: 0.55, glowCol: '#ffe3b0' });
    K.box(65.5, 1.5, 11, 0, 0, 0, st);
    for (let i = 0; i < 6; i++) for (const z of [-4, 4]) K.cyl(0.8, 0.9, 13.5, -26 + i * 10.4, 1.5, z, st, 12);
    for (const s of [-1, 1]) K.box(5, 15, 11, s * 30.5, 0, 0, st);
    K.box(62, 4, 11, 0, 15, 0, st); K.box(36, 3.5, 9, 0, 19, 0, st); K.box(5, 3.5, 4, 0, 22.5, 0, mat('#4f6650', { metal: 0.5 }));
    return K.done();
  },
  sagrada() { // nave along X; spires in clusters at the facades, the tallest over the crossing
    const K = new Kit(), st = mat('#b9a98c', { glow: 0.45, glowCol: '#ffe2b8' }), mo = mat('#d9a64a', { metal: 0.3 });
    K.box(95, 45, 45, 0, 0, 0, st); K.box(60, 45, 60, 0, 0, 0, st); K.box(45, 45, 95, 12, 0, 0, st);
    const spire = (x, z, h, r) => { K.lathe([[r, 0], [r * 0.85, h * 0.4], [r * 0.6, h * 0.75], [r * 0.4, h * 0.88], [r * 0.55, h * 0.92], [0, h]], x, 0, z, st, 12); K.add(new THREE.SphereGeometry(r * 0.45, 8, 6), mo, x, h * 0.93, z); };
    for (const z of [-60, 60]) for (const x of [-4, 4, 20, 28]) spire(x, z, x > 10 || x < -2 ? 105 : 112, 4);
    for (const z of [-12, -4, 4, 12]) spire(-50, z, 100, 4);
    spire(12, 0, 172, 9); for (const [dx, dz] of [[-16, -16], [-16, 16], [16, -16], [16, 16]]) spire(12 + dx, dz, 135, 6); spire(40, 0, 138, 6);
    return K.done();
  },
};

// ---------- the catalogue ----------
// fit: an Overpass name pattern for the landmark's own OSM footprint; sym: rotational symmetry used to resolve the fitted
// heading (2 = either end, 4 = any side, 0 = keep the stored heading); ax: 'short' when the model's X is the footprint's short side;
// ex: where OSM's own buildings are left out (r = radius, or rect = [x0, x1, z0, z1] in the model frame); water: stands on the sea
export const LANDMARKS = [
  { id: 'COLOSSEUM', name: 'Colosseum', city: 'Rome', lat: 41.89021, lon: 12.49223, bear: 70, build: 'colosseum', fit: 'Colosseo|Colosseum|Anfiteatro Flavio', sym: 2, ex: { r: 100 } },
  { id: 'STPETERS', name: "St Peter's Basilica", city: 'Vatican City', lat: 41.90219, lon: 12.45366, bear: 90, build: 'stpeters', fit: 'Basilica (Papale )?di San Pietro|Saint Peter|St\\.? Peter', sym: 2, ex: { rect: [-115, 112, -82, 82] }, maxShift: 120 },
  { id: 'STPETERSSQ', name: "St Peter's Square", city: 'Vatican City', lat: 41.902229, lon: 12.457248, bear: 90, build: 'stpeterssq', ex: { r: 122 } },
  { id: 'PANTHEON', name: 'Pantheon', city: 'Rome', lat: 41.89861, lon: 12.47687, bear: 352, build: 'pantheon', fit: 'Pantheon', sym: 2, ex: { rect: [-45, 58, -32, 32] } },
  { id: 'VITTORIANO', name: 'Vittoriano', city: 'Rome', lat: 41.89464, lon: 12.48325, bear: 355, build: 'vittoriano', fit: 'Vittoriano|Altare della Patria|Monumento (Nazionale )?a Vittorio Emanuele', sym: 0, ex: { rect: [-50, 40, -68, 68] } },
  { id: 'SANTANGELO', name: "Castel Sant'Angelo", city: 'Rome', lat: 41.90306, lon: 12.46633, bear: 0, build: 'castel', fit: "Castel Sant.Angelo|Mausoleo di Adriano", sym: 4, ex: { r: 58 } },
  { id: 'EIFFEL', name: 'Eiffel Tower', city: 'Paris', lat: 48.85826, lon: 2.29450, bear: 46, build: 'eiffel', fit: 'Tour Eiffel|Eiffel Tower', sym: 4, ex: { r: 80 } },
  { id: 'ARCTRIOMPHE', name: 'Arc de Triomphe', city: 'Paris', lat: 48.87378, lon: 2.29504, bear: 28, build: 'arc', fit: "Arc de Triomphe", sym: 2, ex: { r: 30 } },
  { id: 'NOTREDAME', name: 'Notre-Dame de Paris', city: 'Paris', lat: 48.85297, lon: 2.34988, bear: 112, build: 'notredame', fit: 'Notre-Dame de Paris|Cath.drale Notre-Dame', sym: 2, ex: { rect: [-72, 68, -27, 27] } },
  { id: 'LOUVRE', name: 'Louvre Pyramid', city: 'Paris', lat: 48.86098, lon: 2.33579, bear: 25, build: 'louvre', fit: 'Pyramide du Louvre|Louvre Pyramid', sym: 4, ex: { r: 22 } },
  { id: 'SACRECOEUR', name: 'Sacré-Cœur', city: 'Paris', lat: 48.88672, lon: 2.34310, bear: 170, build: 'sacrecoeur', fit: 'Sacr.-C.ur', sym: 0, ex: { rect: [-50, 46, -38, 38] } },
  { id: 'BIGBEN', name: 'Big Ben', city: 'London', lat: 51.50073, lon: -0.12463, bear: 0, build: 'bigben', fit: 'Elizabeth Tower|Big Ben|Clock Tower', sym: 4, ex: { r: 9 } },
  { id: 'LONDONEYE', name: 'London Eye', city: 'London', lat: 51.50330, lon: -0.11956, bear: 23, build: 'londoneye', ex: { r: 12 } },
  { id: 'TOWERBRIDGE', name: 'Tower Bridge', city: 'London', lat: 51.50546, lon: -0.07536, bear: 0, build: 'towerbridge', line: 'Tower Bridge', water: true, ex: { rect: [-150, 150, -15, 15] } },
  { id: 'LIBERTY', name: 'Statue of Liberty', city: 'New York', lat: 40.68925, lon: -74.04450, bear: 125, build: 'liberty', ex: { r: 50 } },
  { id: 'EMPIRESTATE', name: 'Empire State Building', city: 'New York', lat: 40.74844, lon: -73.98566, bear: 119, build: 'empirestate', fit: 'Empire State Building', sym: 2, ex: { rect: [-68, 68, -32, 32] } },
  { id: 'GOLDENGATE', name: 'Golden Gate Bridge', city: 'San Francisco', lat: 37.81990, lon: -122.47826, bear: 352, build: 'goldengate', line: 'Golden Gate Bridge', water: true, ex: { rect: [-1400, 1400, -20, 20] }, far: 90000 },
  { id: 'HARBOURBRIDGE', name: 'Sydney Harbour Bridge', city: 'Sydney', lat: -33.85232, lon: 151.21076, bear: 350, build: 'harbourbridge', line: 'Sydney Harbour Bridge', water: true, ex: { rect: [-580, 580, -30, 30] } },
  { id: 'OPERAHOUSE', name: 'Sydney Opera House', city: 'Sydney', lat: -33.85681, lon: 151.21514, bear: 350, build: 'operahouse', fit: 'Sydney Opera House', sym: 2, ex: { r: 95 } },
  { id: 'PISA', name: 'Leaning Tower of Pisa', city: 'Pisa', lat: 43.72297, lon: 10.39659, bear: 180, build: 'pisa', fit: 'Torre (pendente )?di Pisa|Leaning Tower|Campanile', sym: 0, ex: { r: 10 } },
  { id: 'KHUFU', name: 'Great Pyramid of Giza', city: 'Giza', lat: 29.97917, lon: 31.13417, bear: 0, build: ['pyramid', 230, 139], fit: 'Khufu|Cheops|Great Pyramid', sym: 0, ex: { r: 165 }, far: 70000 },
  { id: 'KHAFRE', name: 'Pyramid of Khafre', city: 'Giza', lat: 29.97611, lon: 31.13083, bear: 0, build: ['pyramid', 215, 136, 0.18], fit: 'Khafre|Chephren', sym: 0, ex: { r: 155 }, far: 70000 },
  { id: 'MENKAURE', name: 'Pyramid of Menkaure', city: 'Giza', lat: 29.97250, lon: 31.12833, bear: 0, build: ['pyramid', 103, 61], fit: 'Menkaure|Mykerinos', sym: 0, ex: { r: 75 } },
  { id: 'SPHINX', name: 'Great Sphinx', city: 'Giza', lat: 29.97528, lon: 31.13761, bear: 90, build: 'sphinx', fit: 'Sphinx', sym: 0, ex: { r: 35 } },
  { id: 'BURJ', name: 'Burj Khalifa', city: 'Dubai', lat: 25.19714, lon: 55.27437, bear: 0, build: 'burj', fit: 'Burj Khalifa', sym: 0, ex: { r: 70 }, far: 110000 },
  { id: 'TAJ', name: 'Taj Mahal', city: 'Agra', lat: 27.17502, lon: 78.04216, bear: 0, build: 'taj', fit: 'Taj Mahal', sym: 0, ex: { r: 70 } },
  { id: 'CHRIST', name: 'Christ the Redeemer', city: 'Rio de Janeiro', lat: -22.95192, lon: -43.21049, bear: 120, build: 'christ', ex: { r: 8 } },
  { id: 'SPACENEEDLE', name: 'Space Needle', city: 'Seattle', lat: 47.62051, lon: -122.34931, bear: 0, build: 'spaceneedle', fit: 'Space Needle', sym: 0, ex: { r: 32 } },
  { id: 'CNTOWER', name: 'CN Tower', city: 'Toronto', lat: 43.64257, lon: -79.38706, bear: 0, build: 'cntower', fit: 'CN Tower', sym: 0, ex: { r: 25 }, far: 90000 },
  { id: 'BRANDENBURG', name: 'Brandenburg Gate', city: 'Berlin', lat: 52.51628, lon: 13.37770, bear: 0, build: 'brandenburg', fit: 'Brandenburger Tor', sym: 2, ex: { r: 36 } },
  { id: 'SAGRADA', name: 'Sagrada Família', city: 'Barcelona', lat: 41.40363, lon: 2.17436, bear: 135, build: 'sagrada', fit: 'Sagrada Fam.lia|Templ?e? Expiatori', sym: 2, ex: { r: 70 } },
];
export const buildLandmark = L => Array.isArray(L.build) ? B[L.build[0]](...L.build.slice(1)) : B[L.build]();
export const landmarkById = id => LANDMARKS.find(l => l.id === String(id).toUpperCase());

// ---------- fitting to OpenStreetMap ----------
function obb(p) {
  let best = null;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length], dx = q[0] - p[i][0], dz = q[1] - p[i][1], L = Math.hypot(dx, dz); if (L < 0.5) continue;
    const ux = dx / L, uz = dz / L; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const s of p) { const a = s[0] * ux + s[1] * uz, b = -s[0] * uz + s[1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const ar = (a1 - a0) * (b1 - b0); if (!best || ar < best.ar) best = { ar, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  if (b1 - b0 > a1 - a0) { [ux, uz] = [-uz, ux]; [a0, a1, b0, b1] = [b0, b1, -a1, -a0]; }
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  return { ux, uz, L: a1 - a0, W: b1 - b0, cx: ca * ux - cb * uz, cz: ca * uz + cb * ux };
}
const angDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
function pickBearing(b, def, sym) { let best = def, bd = 1e9; for (let k = 0; k < 360; k += 360 / sym) { const c = (b + k + 360) % 360, d = angDiff(c, def); if (d < bd) { bd = d; best = c; } } return best; }
const STORE = 'fs.landmarkFit.v1';
const fitCache = (() => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { return {}; } })();
async function fit(e) {
  const L = e.L, pat = L.fit || L.line; if (!pat) return;
  const c = fitCache[L.id]; if (c) { if (c.lat != null) Object.assign(e, c); place(e); return; }
  const R = L.line ? 2500 : 400, a = `(around:${R},${L.lat},${L.lon})`;
  const q = L.line ? `[out:json][timeout:25];way${a}["name"="${pat}"];out geom;` : `[out:json][timeout:25];(way${a}["name"~"${pat}",i];relation${a}["name"~"${pat}",i];);out geom;`;
  let js; try { js = await overpassQuery(q, 'lm2:' + L.id, 20000); } catch (err) { return; }
  const cs = Math.cos(L.lat * D2R), loc = n => [(n.lon - L.lon) * MPD * cs, -(n.lat - L.lat) * MPD];
  const out = {};
  if (L.line) { // a bridge: its heading from the deck's ways (principal axis of all their points)
    const P = []; for (const el of js.elements || []) for (const n of el.geometry || []) P.push(loc(n));
    if (P.length < 4) { fitCache[L.id] = {}; return; }
    let mx = 0, mz = 0; for (const p of P) { mx += p[0]; mz += p[1]; } mx /= P.length; mz /= P.length;
    let sxx = 0, szz = 0, sxz = 0; for (const p of P) { const x = p[0] - mx, z = p[1] - mz; sxx += x * x; szz += z * z; sxz += x * z; }
    const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(th), uz = Math.sin(th);
    out.bear = pickBearing(Math.atan2(ux, -uz) / D2R, L.bear, 2);
  } else {
    let best = null, ba = 0;
    for (const el of js.elements || []) {
      const rings = el.type === 'way' ? [el.geometry || []] : (el.members || []).filter(m => m.role !== 'inner' && m.geometry).map(m => m.geometry);
      const P = []; for (const r of rings) for (const n of r) P.push(loc(n)); if (P.length < 3) continue;
      const o = obb(P); if (!o) continue; const ar = o.L * o.W;
      if (Math.hypot(o.cx, o.cz) < (L.maxShift || 150) && ar > ba) { ba = ar; best = o; }
    }
    if (!best) { fitCache[L.id] = {}; return; }
    out.lat = L.lat - best.cz / MPD; out.lon = L.lon + best.cx / (MPD * cs);
    if (L.sym) { let ux = best.ux, uz = best.uz; if (L.ax === 'short') [ux, uz] = [-uz, ux]; out.bear = pickBearing(Math.atan2(ux, -uz) / D2R, L.bear, L.sym); }
  }
  fitCache[L.id] = out; try { localStorage.setItem(STORE, JSON.stringify(fitCache)); } catch (err) { /* full */ }
  Object.assign(e, out); place(e);
}

// ---------- live landmarks ----------
let scene = null, root = null, nextT = 0;
const live = new Map();
function place(e) {
  const p = toLocal(e.lat, e.lon), h = e.L.water ? 0 : heightAt(e.lat, e.lon);
  e.group.position.set(p.x, h - 0.3, p.z); e.group.rotation.y = Math.PI / 2 - e.bear * D2R; e.ver = origin.ver; e.h = h;
}
export function initLandmarks(sc) { scene = sc; root = new THREE.Group(); root.name = 'landmarks'; scene.add(root); }
export function updateLandmarks(camPos, toGeo, show, now = performance.now()) {
  if (!root) return;
  root.visible = show !== false;
  const night = Math.min(1, Math.max(0, (0.6 - env.day) / 0.35));
  for (const [m, k] of glow) m.emissiveIntensity = night * k;
  for (const e of live.values()) if (e.ver !== origin.ver) place(e);
  if (now < nextT) return; nextT = now + 1000;
  const g = toGeo(camPos.x, camPos.z), cs = Math.cos(g.lat * D2R);
  for (const L of LANDMARKS) {
    const d = Math.hypot((L.lon - g.lon) * MPD * cs, (L.lat - g.lat) * MPD), near = L.far || 50000, e = live.get(L.id);
    if (!e && d < near) {
      let grp; try { grp = buildLandmark(L); } catch (err) { console.warn('landmark', L.id, err); continue; }
      grp.name = L.name; const ne = { L, group: grp, lat: L.lat, lon: L.lon, bear: L.bear, ver: -1, h: 0 };
      root.add(grp); live.set(L.id, ne); place(ne); fit(ne);
    } else if (e && d > near * 1.3) {
      root.remove(e.group); e.group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); live.delete(L.id);
    } else if (e && !e.L.water && Math.abs(heightAt(e.lat, e.lon) - e.h) > 0.5) place(e);   // terrain finished loading
  }
}
// Is this point (an OSM building's centre) inside a landmark's own footprint? Those buildings are left out.
export function landmarkCovers(lat, lon) {
  for (const L of LANDMARKS) {
    if (Math.abs(L.lat - lat) > 0.015 || Math.abs(L.lon - lon) > 0.02) continue;
    const e = live.get(L.id) || { lat: fitCache[L.id]?.lat ?? L.lat, lon: fitCache[L.id]?.lon ?? L.lon, bear: fitCache[L.id]?.bear ?? L.bear };
    const cs = Math.cos(e.lat * D2R), x = (lon - e.lon) * MPD * cs, z = -(lat - e.lat) * MPD, b = e.bear * D2R;
    const mx = x * Math.sin(b) - z * Math.cos(b), mz = x * Math.cos(b) + z * Math.sin(b);
    const ex = L.ex || { r: 20 };
    if (ex.r ? Math.hypot(mx, mz) < ex.r : (mx > ex.rect[0] && mx < ex.rect[1] && mz > ex.rect[2] && mz < ex.rect[3])) return true;
  }
  return false;
}
export const landmarksLive = () => [...live.values()].map(e => ({ id: e.L.id, lat: e.lat, lon: e.lon, bear: e.bear }));
