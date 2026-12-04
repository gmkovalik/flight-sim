// Life on and above the sea bed, around the camera when it is under water. The bed is dressed by biome (warm shallow
// water: coral reefs; temperate shallows: kelp forests and rocks; everywhere else: rocks, sponges, sea grass and the odd
// shipwreck) from a seeded grid, so a place always looks the same. Animals move with simple behaviours: schools of fish,
// sharks circling, squid jetting through the deep, drifting jellyfish that glow in the dark, manta rays, turtles and
// the occasional humpback whale. Bodies bend in the vertex shader (tail beats, wing flaps, swaying arms and plants).
import * as THREE from 'three';
import * as W from './world.js';

const CELL = 20, RAD = 6;   // 13 x 13 cells (260 m) around the camera; visibility is ~150 m
const rand = s => () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909), (s ^= s >>> 16) >>> 0) / 4294967296);
const hash = (i, j, k = 0) => (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) >>> 0;
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color();

// ---------- geometry helpers: non-indexed, with colour and a bend weight 'aw' ----------
function prep(g, col, wFn) {   // indexed input gets smooth normals; non-indexed (rocks, triangles) stays faceted
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.index) g.computeVertexNormals();
  const p = g.attributes.position, n = p.count, c = new Float32Array(n * 3), w = new Float32Array(n), cc = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const v = typeof col === 'function' ? col(x, y, z) : col; cc.set(v); c[i * 3] = cc.r; c[i * 3 + 1] = cc.g; c[i * 3 + 2] = cc.b;
    w[i] = wFn ? wFn(x, y, z) : 0;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aw', new THREE.BufferAttribute(w, 1));
  if (g.index) g = g.toNonIndexed(); else g.computeVertexNormals();
  return g;
}
const setW = (g, wFn) => { const p = g.attributes.position, a = g.attributes.aw; for (let i = 0; i < p.count; i++) a.setX(i, wFn(p.getX(i), p.getY(i), p.getZ(i))); return g; };
const mergeG = gs => { const out = new THREE.BufferGeometry(), keys = ['position', 'normal', 'color', 'aw']; for (const k of keys) { const arrs = gs.map(g => g.attributes[k].array), len = arrs.reduce((a, b) => a + b.length, 0), a = new Float32Array(len); let o = 0; for (const x of arrs) { a.set(x, o); o += x.length; } out.setAttribute(k, new THREE.BufferAttribute(a, gs[0].attributes[k].itemSize)); } return out; };
const xf = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => g.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz)));
const tri = (a, b, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3)); return g; };
function latheZ(prof, seg) { const g = new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(Math.max(0.0005, r), z)), seg); g.rotateX(Math.PI / 2); return g; }   // axis along +Z (profile z runs from front to back)

// ---------- animated materials ----------
const shared = { uT: { value: 0 }, uGlow: { value: 0 } };
function animMat(mode, o = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: o.rough ?? 0.75, metalness: o.metal ?? 0, side: THREE.DoubleSide, transparent: !!o.opacity, opacity: o.opacity ?? 1, depthWrite: !o.opacity, alphaTest: o.alphaTest || 0, map: o.map || null });
  if (o.emissive) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = 0; m.userData.glow = o.glowK || 1; }
  const U = { uF: { value: o.f ?? 1 }, uA: { value: o.a ?? 0.1 }, uK: { value: o.k ?? 1 } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared, U); m.userData.sh = sh;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      uniform float uT, uF, uA, uK; attribute float aw; attribute float iPh;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = iPh + instanceMatrix[3][0] * 0.071 + instanceMatrix[3][2] * 0.053;
      ${{
        wag: 'transformed.x += sin(uT * uF + ph - position.z * uK) * uA * aw;',
        flap: 'transformed.y += sin(uT * uF + ph) * uA * aw;',
        fluke: 'transformed.y += sin(uT * uF + ph - position.z * uK) * uA * aw;',
        sway: 'transformed.x += sin(uT * uF + ph + position.y * uK) * uA * aw; transformed.z += cos(uT * uF * 0.73 + ph * 1.7) * uA * 0.7 * aw;',
        pulse: 'float pl = sin(uT * uF + ph); transformed.xz *= 1.0 + 0.14 * pl * step(-0.01, position.y); transformed.y += 0.05 * pl * step(-0.01, position.y); transformed.x += sin(uT * 0.7 + ph - position.y * 1.3) * 0.12 * aw; transformed.z += cos(uT * 0.6 + ph - position.y * 1.1) * 0.12 * aw;',
        arms: 'transformed.x += sin(uT * uF + ph - position.z * uK) * uA * aw; transformed.y += cos(uT * uF * 0.8 + ph * 1.3 - position.z * uK * 0.7) * uA * 0.6 * aw;',
        none: '',
      }[mode]}`);
    // wet eyes: the near-black pupil colour is glossy whatever the body's roughness
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      if (dot(vColor.rgb, vec3(1.0)) < 0.004) roughnessFactor = 0.06;`);
    if (o.detail) {   // triplanar surface detail (polyps, pores, grain; fish scales) in the model's own space
      sh.uniforms.uDet = { value: o.scales ? scaleTex() : detailTex() }; sh.uniforms.uDS = { value: o.detail };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP, vLN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position; vLN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP, vLN; uniform sampler2D uDet; uniform float uDS;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 bw = abs(normalize(vLN)); bw = pow(bw, vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
          vec3 dt = texture2D(uDet, vLP.yz * uDS).rgb * bw.x + texture2D(uDet, vLP.xz * uDS).rgb * bw.y + texture2D(uDet, vLP.xy * uDS).rgb * bw.z;
          diffuseColor.rgb *= 0.45 + dt * 0.85;`);
    }
    if (o.emissive) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= uGlow;');
  };
  m.customProgramCacheKey = () => 'sea2-' + mode + (o.emissive ? 'e' : '') + (o.detail ? 'd' : '') + (o.scales ? 's' : '');
  return m;
}
function inst(geo, mat, max) {
  const g = geo.clone(); g.setAttribute('iPh', new THREE.InstancedBufferAttribute(Float32Array.from({ length: max }, () => Math.random() * 6.283), 1));
  const m = new THREE.InstancedMesh(g, mat, max); m.count = 0; m.frustumCulled = false; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
  return m;
}

// ---------- textures ----------
let _det = null;
function detailTex() {   // grey detail: mottling, polyp pits and grain (multiplied into the vertex colour)
  if (_det) return _det;
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#bdbdbd'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) { const v = 150 + Math.random() * 100, g = x.createRadialGradient(0, 0, 0, 0, 0, 30); g.addColorStop(0, `rgba(${v},${v},${v},0.5)`); g.addColorStop(1, `rgba(${v},${v},${v},0)`); x.save(); x.translate(Math.random() * 256, Math.random() * 256); x.fillStyle = g; x.fillRect(-30, -30, 60, 60); x.restore(); }
  for (let i = 0; i < 1400; i++) { const px = Math.random() * 256, py = Math.random() * 256, r = 0.8 + Math.random() * 2.2; x.fillStyle = 'rgba(40,36,32,0.55)'; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); x.fillStyle = 'rgba(255,255,255,0.35)'; x.beginPath(); x.arc(px - r * 0.4, py - r * 0.4, r * 0.5, 0, 7); x.fill(); }
  for (let i = 0; i < 6000; i++) { const v = Math.random() * 255; x.fillStyle = `rgba(${v},${v},${v},0.12)`; x.fillRect(Math.random() * 256, Math.random() * 256, 1, 1); }
  _det = new THREE.CanvasTexture(c); _det.wrapS = _det.wrapT = THREE.RepeatWrapping; _det.anisotropy = 4; return _det;
}
let _scl = null;
function scaleTex() {   // overlapping fish scales: lighter rims over a mid grey, 8 x 8 per tile
  if (_scl) return _scl;
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#b4b4b4'; x.fillRect(0, 0, 256, 256);
  for (let r = -1; r < 9; r++) for (let k = -1; k < 9; k++) {
    const cx = k * 32 + (r % 2 ? 16 : 0), cy = r * 32;
    for (const ox of [0, 256]) { const g = x.createRadialGradient(cx + ox, cy, 4, cx + ox, cy, 22); g.addColorStop(0, '#c8c8c8'); g.addColorStop(0.8, '#bcbcbc'); g.addColorStop(0.92, '#e6e6e6'); g.addColorStop(1, '#8c8c8c'); x.fillStyle = g; x.beginPath(); x.arc(cx + ox, cy, 22, 0, Math.PI); x.fill(); }
  }
  _scl = new THREE.CanvasTexture(c); _scl.wrapS = _scl.wrapT = THREE.RepeatWrapping; _scl.anisotropy = 4; return _scl;
}
function fanTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.strokeStyle = '#fff'; x.lineCap = 'round';
  const br = (px, py, a, len, w, d) => { if (d > 7 || len < 3) return; const ex = px + Math.cos(a) * len, ey = py + Math.sin(a) * len; x.lineWidth = w; x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.stroke(); for (const s of [-1, 1]) br(ex, ey, a + s * (0.25 + Math.random() * 0.35), len * (0.72 + Math.random() * 0.15), Math.max(0.8, w * 0.72), d + 1); };
  br(128, 256, -Math.PI / 2, 60, 7, 0);
  x.globalAlpha = 0.6; x.lineWidth = 0.8; for (let i = 0; i < 260; i++) { const a = Math.random() * Math.PI, r = 30 + Math.random() * 200; x.beginPath(); x.arc(128, 256, r, Math.PI + a * 0.9, Math.PI + a * 0.9 + 0.05); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------- models ----------
// ---------- organic fauna building blocks ----------
const C = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), Math.max(0, Math.min(1, t)));
// Smooth lofted body: rings of an ellipse along Z. f(u) → { z, w, h, hb?, y }; col(u, t, s, ring) with t = cos (1 back,
// -1 belly) and s = sin (±1 flanks). Indexed while normals are computed so the skin shades smoothly.
function loft(n, m, f, col, wFn) {
  const pos = [], cols = [], aw = [], idx = [], c = new THREE.Color();
  for (let i = 0; i <= n; i++) {
    const u = i / n, s = f(u);
    for (let j = 0; j < m; j++) {
      const a = j / m * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      pos.push(sa * Math.max(s.w, 0.0004), (s.y || 0) + ca * Math.max(ca > 0 ? s.h : (s.hb ?? s.h), 0.0004), s.z);
      c.set(col(u, ca, sa, s)); cols.push(c.r, c.g, c.b); aw.push(wFn ? wFn(s.z) : 0);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + (j + 1) % m, cc = (i + 1) * m + (j + 1) % m, d = (i + 1) * m + j; idx.push(a, d, b, b, d, cc); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setAttribute('aw', new THREE.Float32BufferAttribute(aw, 1));
  g.setIndex(idx); g.computeVertexNormals(); return g.toNonIndexed();
}
// An eye: a glossy dark pupil in a coloured iris, set into the skin facing (side, up, -fwd)
function eye(r, side, x, y, z, iris = '#c8a040', o = {}) {
  const g = new THREE.SphereGeometry(r, o.seg || 10, o.seg ? o.seg * 0.75 : 8), ax = new THREE.Vector3(side, o.up || 0, -(o.fwd ?? 0.3)).normalize();
  const out = prep(g, (px, py, pz) => { const d = (px * ax.x + py * ax.y + pz * ax.z) / r; return d > (o.pupil ?? 0.8) ? '#020304' : d > (o.ring ?? 0.45) ? C(iris, '#000000', (d - (o.ring ?? 0.45)) * 0.9) : d > 0.25 ? (o.rim || '#2a2a2a') : (o.skin || '#3a3a3a'); }, () => o.w || 0);
  return xf(out, x, y, z);
}
// A fin: smooth closed outline in its own plane (X runs aft, Y away from the body), coloured from the root out to a
// paler, thinner-looking edge with darker fin rays. Returned in the body's mid plane (x = 0), Y up, X → +Z.
function fin(pts, base, edge, rays = 0, segs = 6) {
  const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]); sh.splineThru([...pts.slice(1), pts[0]].map(p => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ShapeGeometry(sh, segs); let R = 0; const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) R = Math.max(R, Math.hypot(p.getX(i) - pts[0][0], p.getY(i) - pts[0][1]));
  const out = prep(g, (x, y) => { const d = Math.hypot(x - pts[0][0], y - pts[0][1]) / R, a = Math.atan2(y - pts[0][1], x - pts[0][0]); const c = C(base, edge, d ** 1.5); return rays && Math.sin(a * rays) > 0.55 && d > 0.15 ? c.multiplyScalar(0.72) : c; }, () => 0);
  out.rotateY(-Math.PI / 2); return out;
}
// place a fin: tilt (about the body axis), sweep (about the vertical), then move to x, y, z
const putFin = (g, x, y, z, tilt = 0, sweep = 0) => { g.rotateZ(tilt); g.rotateY(sweep); g.translate(x, y, z); return g; };

function fishGeo(o = {}) {   // length 1, nose at -Z; body to z = 0.32, tail fin beyond
  const H = o.h || 0.16, Wd = H * (o.flat || 0.42), um = o.um || 0.34, Lb = 0.82;
  const prof = u => (u < um ? (1 - (1 - u / um) ** 2) ** (o.snout || 0.7) : 0.2 + 0.8 * (0.5 + 0.5 * Math.cos(Math.PI * (u - um) / (1 - um)))) * (u > 0.95 ? Math.sqrt(Math.max(0, (1 - u) / 0.05)) : 1);
  const at = u => ({ z: -0.5 + u * Lb, h: H * prof(u), hb: H * prof(u) * (o.bellyK || 1.08), w: Wd * prof(u) ** 0.85, y: -0.08 * H * (u < 0.15 ? (1 - u / 0.15) ** 2 : 0) });
  const back = o.back || '#56606a', side = o.side || '#b8c2c8', belly = o.belly || '#e8ecee', fc = o.fin || '#9aa4ac';
  const col = (u, t, s) => {
    let c = t > 0 ? C(side, back, (t - 0.1) / 0.5) : C(side, belly, (-t - 0.2) / 0.5);
    if (o.bands) for (const [bu, bw, bc, ec] of o.bands) { const d = Math.abs(u - bu - t * 0.02); if (d < bw) c = new THREE.Color(d > bw * 0.82 && ec ? ec : bc); }
    if (o.stripes && Math.sin(t * o.stripes * Math.PI) > 0.55 && u > 0.2 && u < 0.92 && Math.abs(t) < 0.75) c = new THREE.Color(o.stripeCol);
    if (o.spots && Math.sin(u * 70) * Math.sin(t * 22 + s * 9) > 0.82) c.multiplyScalar(0.45);
    if (Math.abs(t - 0.22) < 0.035 && u > 0.3 && u < 0.92 && !o.bands) c.multiplyScalar(0.82);   // lateral line
    if (Math.abs(u - um * 0.82 + Math.abs(t) * 0.03) < 0.012 && Math.abs(t) < 0.8) c.multiplyScalar(0.7); // gill cover edge
    if (u < 0.025 && t < 0.1 && t > -0.45) c = new THREE.Color('#3a2a24');                                // mouth
    if (o.tailCol && u > 0.88) c = new THREE.Color(o.tailCol);
    return c;
  };
  const w = z => sstep(-0.25, 0.5, z) ** 1.6, wP = (x, y, z) => w(z);
  const parts = [loft(26, 14, at, col, w)];
  const e = at(0.13), ey = e.y + e.h * 0.28, ex = e.w * Math.sqrt(1 - 0.28 ** 2), re = H * (o.eye || 0.2);
  for (const s of [-1, 1]) parts.push(eye(re, s, s * (ex - re * 0.4), ey, e.z, o.iris || '#d0b060', { w: w(e.z) }));
  const tc = o.tailCol || fc, ts = o.tail || 1, zt = -0.5 + Lb * 0.94;
  const tail = o.round ? [[0, 0.22 * H], [0.1 * ts, 0.85 * H * ts], [0.19 * ts, 0.7 * H * ts], [0.22 * ts, 0], [0.19 * ts, -0.7 * H * ts], [0.1 * ts, -0.85 * H * ts], [0, -0.22 * H]]
    : [[0, 0.2 * H], [0.11 * ts, 0.9 * H * ts], [0.21 * ts, 1.3 * H * ts], [0.15 * ts, 0.35 * H], [0.12 * ts, 0], [0.15 * ts, -0.35 * H], [0.21 * ts, -1.3 * H * ts], [0.11 * ts, -0.9 * H * ts], [0, -0.2 * H]];
  parts.push(setW(putFin(fin(tail, tc, C(tc, '#ffffff', 0.35), 18), 0, 0, zt), wP));
  const fd = o.dorsal || 1.0, d0 = at(0.42);   // dorsal fin with a spiny front; its root follows the back
  const hug = (g, top) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const r = at(Math.max(0, Math.min(1, (p.getZ(i) + 0.5) / Lb))); p.setY(i, p.getY(i) + (top ? r.h * 0.85 : -r.hb * 0.85)); } return g; };
  parts.push(setW(hug(putFin(fin([[0, 0], [0.04, 0.55 * H * fd], [0.14, 0.62 * H * fd], [0.3, 0.4 * H * fd], [0.36, 0]], fc, C(fc, '#ffffff', 0.4), 26), 0, 0, d0.z), true), wP));
  const a0 = at(0.62);
  parts.push(setW(hug(putFin(fin([[0, 0], [0.03, -0.45 * H * fd], [0.12, -0.42 * H * fd], [0.2, 0]], fc, C(fc, '#ffffff', 0.4), 20), 0, 0, a0.z), false), wP));
  const p0 = at(0.3);
  for (const s of [-1, 1]) {
    parts.push(setW(putFin(fin([[0, 0], [0.05, 0.4 * H], [0.11, 0.48 * H], [0.12, 0.2 * H], [0.06, 0]], fc, C(fc, '#ffffff', 0.5), 14), s * p0.w * 0.8, -p0.h * 0.25, p0.z, -s * 1.1, s * 0.35), wP));   // pectoral
    parts.push(setW(putFin(fin([[0, 0], [0.04, 0.3 * H], [0.08, 0.28 * H], [0.06, 0]], fc, C(fc, '#ffffff', 0.4), 10), s * p0.w * 0.4, -p0.hb * 0.85, p0.z + 0.08, -s * 2.4), wP));   // pelvic
  }
  return mergeG(parts);
}
function sharkGeo() {   // grey reef / whitetip type, length 1: conical snout, gill slits, swept fins, heterocercal tail
  const Lb = 0.86, prof = u => (u < 0.32 ? Math.sin(Math.PI / 2 * u / 0.32) ** 0.75 : 0.14 + 0.86 * (0.5 + 0.5 * Math.cos(Math.PI * (u - 0.32) / 0.68)) ** 0.9) * (u > 0.96 ? Math.sqrt(Math.max(0, (1 - u) / 0.04)) : 1);
  const at = u => { const p = prof(u), hd = u < 0.25 ? 0.84 + 0.16 * u / 0.25 : 1; return { z: -0.5 + u * Lb, h: 0.092 * p * hd, hb: 0.082 * p * hd, w: 0.078 * p * (2 - hd), y: 0.012 * (1 - Math.min(1, u / 0.2)) }; };
  const back = '#59656e', belly = '#eceeed';
  const col = (u, t, s) => {
    let c = C(back, belly, (0.05 - t) / 0.22);
    if (t > 0.2) c = c.lerp(new THREE.Color('#4a555d'), (t - 0.2) * 0.4);
    if (u > 0.19 && u < 0.29 && Math.abs(s) > 0.55 && t > -0.45 && t < 0.35 && (u * 52) % 1 < 0.28) c.multiplyScalar(0.35);   // five gill slits
    if (u > 0.05 && u < 0.13 && t < -0.82 && Math.abs((u - 0.09) * 30 - s * s * 1.2) < 0.4) c = new THREE.Color('#3a2c2c');    // mouth
    if (u < 0.08 && t < -0.6 && Math.sin(s * 40) > 0.85) c.multiplyScalar(0.6);                                              // ampullae pores
    return c;
  };
  const w = z => sstep(-0.15, 0.5, z) ** 1.5, wP = (x, y, z) => w(z), fc = '#55616a', tip = '#f2f2f0';
  const parts = [loft(34, 16, at, col, w)];
  const e = at(0.11);
  for (const s of [-1, 1]) parts.push(eye(0.0105, s, s * e.w * 0.9, e.y + e.h * 0.25, e.z, '#3c4a50', { w: w(e.z), pupil: 0.86, ring: 0.6, skin: back, rim: '#3a444a' }));
  const hug = (g, top) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const r = at(Math.max(0, Math.min(1, (p.getZ(i) + 0.5) / Lb))); p.setY(i, p.getY(i) + r.y + (top ? r.h * 0.8 : -r.hb * 0.8)); } return g; };
  parts.push(setW(hug(putFin(fin([[0, 0], [0.05, 0.08], [0.085, 0.155], [0.095, 0.15], [0.09, 0.07], [0.13, 0.0]], fc, C(fc, tip, 0.25)), 0, 0, -0.2), true), wP));         // first dorsal
  parts.push(setW(hug(putFin(fin([[0, 0], [0.02, 0.035], [0.035, 0.04], [0.06, 0]], fc, fc), 0, 0, 0.18), true), wP));                                                   // second dorsal
  parts.push(setW(hug(putFin(fin([[0, 0], [0.02, -0.03], [0.04, -0.035], [0.05, 0]], '#a8b0b4', '#a8b0b4'), 0, 0, 0.2), false), wP));                                    // anal
  const zt = -0.5 + Lb * 0.93;   // caudal: long upper lobe, short lower lobe
  parts.push(setW(putFin(fin([[0, 0.02], [0.07, 0.07], [0.14, 0.15], [0.175, 0.19], [0.165, 0.15], [0.12, 0.06], [0.1, 0.015], [0.11, -0.04], [0.1, -0.09], [0.06, -0.05], [0.0, -0.015]], fc, C(fc, '#30383e', 0.5)), 0, at(0.93).y, zt), wP));
  const p0 = at(0.3);
  for (const s of [-1, 1]) {
    parts.push(setW(putFin(fin([[0, 0], [0.06, 0.12], [0.12, 0.21], [0.14, 0.22], [0.13, 0.15], [0.12, 0.05], [0.13, 0]], fc, C(fc, tip, 0.3)), s * p0.w * 0.75, -p0.hb * 0.45, p0.z - 0.04, -s * 1.95, s * 0.15), wP));  // pectoral
    parts.push(setW(putFin(fin([[0, 0], [0.03, 0.045], [0.06, 0.05], [0.055, 0]], fc, fc), s * 0.02, -at(0.6).hb * 0.8, -0.5 + Lb * 0.58, -s * 2.3), wP));                                                     // pelvic
  }
  return mergeG(parts);
}
function squidGeo(giant) {   // mantle first (-Z), arms trailing behind
  const mc = giant ? '#9a3b2c' : '#b85a3c', pale = giant ? '#d79a80' : '#e8b49a';
  const spots = (u, t, s, c) => (Math.sin(u * 90 + s * 7) * Math.sin(t * 17 + u * 30) > 0.7 ? c.multiplyScalar(0.7) : c);   // chromatophores
  // mantle: pointed tip (-Z) swelling to the collar; head with large eyes; arms and two long tentacles trail behind
  const parts = [loft(28, 14, u => { const p = u < 0.85 ? Math.sin(Math.PI / 2 * (u / 0.85)) ** 0.9 : 1 - (u - 0.85) * 1.4; return { z: -0.5 + u * 0.56, w: 0.08 * p, h: 0.085 * p, hb: 0.075 * p }; },
    (u, t, s) => spots(u, t, s, C(pale, mc, (t + 0.4) / 0.8)))];
  for (const s of [-1, 1]) parts.push(putFin(fin([[0, 0], [0.05, 0.06], [0.14, 0.14], [0.2, 0.06], [0.22, 0]], mc, C(mc, pale, 0.6)), 0, 0, -0.5, -s * Math.PI / 2));   // rhomboid fins at the tip
  parts.push(loft(10, 14, u => ({ z: 0.07 + u * 0.08, w: 0.062 * (1 - u * 0.35), h: 0.05 * (1 - u * 0.4), hb: 0.05 * (1 - u * 0.4) }), (u, t, s) => spots(u, t, s, C(pale, mc, (t + 0.6) / 1.0))));
  for (const s of [-1, 1]) parts.push(eye(giant ? 0.028 : 0.022, s, s * 0.05, 0.004, 0.1, giant ? '#b0b8c0' : '#c8b46c', { fwd: 0, pupil: 0.7, ring: 0.3, rim: '#d8d8d0' }));
  const arm = (a, L, r, k) => { const g = new THREE.CylinderGeometry(r * 0.2, r, L, 7, 14, true); g.translate(0, -L / 2, 0); g.rotateX(-Math.PI / 2); xf(g, Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0.14, Math.sin(a) * 0.12 * k, -Math.cos(a) * 0.12 * k);
    return prep(g, (x, y, z) => (Math.sin(z * 260) > 0.6 && (Math.cos(a) * y - Math.sin(a) * x) < 0 ? pale : mc), (x, y, z) => Math.max(0, (z - 0.12) / 0.9)); };
  for (let i = 0; i < 8; i++) parts.push(arm(i / 8 * Math.PI * 2, 0.3, 0.016, 1));
  for (const s of [-1, 1]) parts.push(arm(Math.PI / 2 + s * 0.4, giant ? 0.85 : 0.45, 0.008, 0.4));
  return mergeG(parts);
}
function jellyGeo() {
  const bell = new THREE.LatheGeometry([[0.0, 0.35], [0.18, 0.33], [0.36, 0.26], [0.47, 0.13], [0.5, 0.0], [0.46, -0.02]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
  const parts = [prep(bell, '#cfe7ff', () => 0)];
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, L = 1.4 + Math.random() * 1.2, g = new THREE.PlaneGeometry(0.012, L, 1, 10); g.translate(0, -L / 2, 0); g.rotateY(a); g.translate(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42); parts.push(prep(g, '#e6d4ff', (x, y) => -y)); }
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2, g = new THREE.PlaneGeometry(0.1, 0.8, 1, 8); g.translate(0, -0.4, 0); g.rotateY(a); parts.push(prep(g, '#f3c6e6', (x, y) => -y * 0.8)); }
  return mergeG(parts);
}
function mantaGeo() {   // oceanic manta, wingspan 1 along X, nose at -Z: smooth lens-shaped disc, cephalic lobes, eyes
  const NX = 40, NZ = 14;
  const plan = x => { const a = Math.abs(x * 2), le = -0.3 + 0.32 * a ** 1.6, te = 0.15 - 0.4 * a + 0.31 * a * a; return { c: Math.max(0.01, te - le), z0: le }; };   // swept leading edge, concave trailing edge
  const thick = (x, v) => (0.012 + 0.07 * Math.max(0, 1 - Math.abs(x) / 0.16) ** 1.5) * Math.sin(Math.PI * v) ** 0.6 * (1 - Math.abs(x * 2) ** 2 * 0.8);
  const surf = top => {
    const pos = [], idx = [];
    for (let i = 0; i <= NX; i++) for (let j = 0; j <= NZ; j++) {
      const x = i / NX - 0.5, v = j / NZ, pl = plan(x), z = pl.z0 + v * pl.c, droop = -0.04 * Math.abs(x * 2) ** 2;
      pos.push(x, droop + (top ? 1 : -0.45) * thick(x, v), z);
    }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { const a = i * (NZ + 1) + j, b = a + NZ + 1; top ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
  };
  const w = (x, y, z) => Math.max(0, Math.abs(x * 2) - 0.12) ** 1.5;
  const topC = (x, y, z) => {   // dark back with soft pale shoulder patches behind the head
    const a = Math.abs(x), pl = plan(x), v = (z - pl.z0) / pl.c, k = sstep(0.08, 0.13, a) * (1 - sstep(0.22, 0.3, a)) * sstep(0.1, 0.25, v) * (1 - sstep(0.4, 0.6, v));
    return C(C('#16191d', '#262a2f', Math.sin(x * 40 + z * 10) * 0.5 + 0.5), '#8a9094', k * 0.85);
  };
  const botC = (x, y, z) => { const a = Math.abs(x); if (a < 0.13 && a > 0.07 && z > -0.27 && z < -0.12 && (z * 90) % 1 < 0.3) return '#3a3e44'; return Math.sin(x * 60) * Math.sin(z * 55) > 0.88 ? '#30343a' : (a > 0.38 ? '#3a3e44' : '#eef0ee'); };  // gill slits, spots, dark wing margins
  const parts = [prep(surf(true), topC, w), prep(surf(false), botC, w)];
  const tail = new THREE.CylinderGeometry(0.003, 0.012, 0.42, 6); tail.rotateX(Math.PI / 2); tail.translate(0, 0, 0.35); parts.push(prep(tail, '#1b1d22', () => 0));
  for (const s of [-1, 1]) {   // cephalic lobes curled down in front of the mouth, eyes on the sides of the head
    const lobe = loft(8, 8, u => ({ z: -0.28 - u * 0.1, w: 0.012 * (1 - u * 0.4), h: 0.024 * (1 - u * 0.5), y: -0.01 - u * u * 0.035 }), (u, t) => (t < -0.3 ? '#d8dad8' : '#1a1d22'));
    lobe.translate(s * 0.085, 0, 0); parts.push(lobe);
    parts.push(eye(0.012, s, s * 0.098, 0.0, -0.25, '#6a5a40', { fwd: 0.2, skin: '#1a1d22', rim: '#1a1d22' }));
  }
  return mergeG(parts.filter(Boolean));
}
function turtleGeo() {   // green sea turtle, length 1 (shell 0.7): scuted carapace, beaked head with eyes, long fore flippers
  const shell = new THREE.SphereGeometry(0.5, 28, 16); shell.scale(0.72, 0.26, 0.92); shell.translate(0, 0, 0.02);
  const scute = (x, z) => {   // vertebral row down the middle, costal plates either side, marginal ring at the rim
    const r = Math.hypot(x / 0.72, (z - 0.02) / 0.92) * 2;
    if (r > 0.86) return Math.sin(Math.atan2(z, x) * 26) > 0.9 ? 0 : 1 - (r - 0.86) * 2;
    const cx = Math.abs(x) < 0.09 ? 0 : 1, row = Math.floor((z + 0.4) / (cx ? 0.21 : 0.17));
    const fz = ((z + 0.4) / (cx ? 0.21 : 0.17)) % 1, fx = cx ? (Math.abs(x) - 0.09) / 0.2 : Math.abs(x) / 0.09;
    return Math.min(fz, 1 - fz, cx ? Math.min(fx, 1.6 - fx) : 1 - fx) * (2.5 + row * 0.01);
  };
  const parts = [prep(shell, (x, y, z) => {
    if (y < 0) return C('#e2d6a8', '#c9b98e', -y * 6);
    const e = scute(x, z); if (e < 0.08) return '#2e2616';
    const streak = Math.sin(Math.atan2(z * 7 % 1 - 0.5, x * 7 % 1 - 0.5) * 9) * 0.5 + 0.5;
    return C('#4a3a20', '#8a6e3a', Math.min(1, e * 2) * 0.6 + streak * 0.3);
  }, () => 0)];
  const head = loft(14, 12, u => { const p = Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.95)) ** 0.6; return { z: -0.68 + u * 0.28, w: 0.075 * p, h: 0.065 * p, hb: 0.055 * p, y: 0.015 }; },
    (u, t, s) => (u < 0.12 && t < 0.2 ? '#3a3424' : (Math.sin(u * 60 + s * 8) * Math.sin(t * 9) > 0.35 ? '#d8cc9a' : '#6e6440')));   // beak and pale-edged head scales
  parts.push(head);
  for (const s of [-1, 1]) parts.push(eye(0.017, s, s * 0.058, 0.035, -0.6, '#3a2a18', { fwd: 0.35, up: 0.15, pupil: 0.7, ring: 0.35, skin: '#6e6440', rim: '#4a4430' }));
  const scales = (base) => (x, y, z) => (Math.sin(x * 70) * Math.sin(z * 70) > 0.25 ? C(base, '#e0d4a0', 0.55) : new THREE.Color(base));
  for (const s of [-1, 1]) {
    const f = prep(new THREE.ShapeGeometry(new THREE.Shape().moveTo(0, 0).splineThru([[0.12, -0.05], [0.32, -0.12], [0.5, -0.22], [0.52, -0.2], [0.3, -0.04], [0.1, 0.06], [0, 0.05], [0, 0]].map(p => new THREE.Vector2(...p))), 8), scales('#5e5636'), () => 0);
    f.rotateX(-Math.PI / 2); if (s < 0) f.scale(-1, 1, 1); f.translate(s * 0.26, -0.03, -0.24); setW(f, (x) => Math.max(0, Math.abs(x) - 0.26) * 2.2); parts.push(f);   // fore flipper
    const r = prep(new THREE.ShapeGeometry(new THREE.Shape().moveTo(0, 0).splineThru([[0.08, 0.02], [0.16, 0.06], [0.15, 0.1], [0.05, 0.07], [0, 0.04], [0, 0]].map(p => new THREE.Vector2(...p))), 6), scales('#5e5636'), () => 0);
    r.rotateX(Math.PI / 2); if (s < 0) r.scale(-1, 1, 1); r.translate(s * 0.2, -0.04, 0.33); parts.push(r);                                                                   // hind flipper
  }
  return mergeG(parts);
}
function whaleGeo() {   // humpback, length 1: knobbly head, ventral pleats, long white flippers, serrated flukes
  const Lb = 0.9, prof = u => (u < 0.3 ? Math.sin(Math.PI / 2 * (0.08 + 0.92 * u / 0.3)) ** 0.8 : 0.1 + 0.9 * (0.5 + 0.5 * Math.cos(Math.PI * (u - 0.3) / 0.7)) ** 0.85) * (u > 0.97 ? Math.sqrt(Math.max(0, (1 - u) / 0.03)) : 1);
  const at = u => { const p = prof(u); return { z: -0.5 + u * Lb, w: 0.1 * p, h: 0.085 * p * (u < 0.2 ? 0.8 + u : 1), hb: 0.105 * p, y: u < 0.12 ? -0.01 * (1 - u / 0.12) : 0 }; };
  const col = (u, t, s) => {
    if (t < -0.35 && u < 0.5) return (Math.sin(Math.atan2(s, t) * 70) > 0.3 ? C('#c9cccc', '#e6e8e8', u) : new THREE.Color('#4a4e52'));   // throat pleats
    if (t < -0.6) return Math.sin(u * 40) * Math.sin(s * 20) > 0.6 ? '#d8dcdc' : '#2a2e32';
    if (u < 0.14 && Math.abs(t + 0.05 - u * 0.4) < 0.05) return '#14161a';                                                              // mouth line
    return C('#1f2327', '#30353a', Math.sin(u * 30 + t * 4) * 0.5 + 0.5);
  };
  const w = z => sstep(-0.1, 0.5, z) ** 1.5, wP = (x, y, z) => w(z);
  const parts = [loft(40, 20, at, col, w)];
  const e = at(0.17);
  for (const s of [-1, 1]) parts.push(eye(0.008, s, s * e.w * 0.93, -e.hb * 0.15, e.z, '#2a2420', { w: w(e.z), skin: '#2a2e32' }));
  for (let i = 0; i < 18; i++) {   // tubercles on the rostrum and the lower jaw
    const u = 0.02 + (i % 9) * 0.017, a = at(u), side = i < 9 ? 1 : -1, s = (i * 0.37) % 1 - 0.5, b = new THREE.SphereGeometry(0.0055, 6, 4);
    parts.push(xf(prep(b, '#2a2e32', () => 0), s * a.w * 0.8, side > 0 ? a.y + a.h * Math.sqrt(1 - (s * 0.8) ** 2) : a.y - a.hb * 0.95, a.z));
  }
  const fp = [[0, 0], [0.04, 0.02], [0.1, 0.05], [0.16, 0.06], [0.22, 0.075], [0.28, 0.08], [0.33, 0.07], [0.3, 0.06], [0.2, 0.035], [0.1, 0.005], [0.05, -0.02]];   // long pectoral flipper
  for (const s of [-1, 1]) {
    const f = prep(new THREE.ShapeGeometry(new THREE.Shape().moveTo(0, 0).splineThru([...fp.slice(1), fp[0]].map(p => new THREE.Vector2(p[0] + Math.sin(p[0] * 70) * 0.004, p[1]))), 8), (x) => C('#eef0ee', '#3a3e42', Math.max(0, 0.6 - x * 3)), () => 0);
    f.rotateX(Math.PI / 2); f.rotateY(-0.5); if (s < 0) f.scale(-1, 1, 1); f.rotateZ(s * -0.45); f.translate(s * at(0.28).w * 0.8, -0.05, -0.5 + Lb * 0.28); setW(f, wP); parts.push(f);
  }
  const fl = []; for (let i = 0; i <= 12; i++) { const t = i / 12; fl.push([0.02 + 0.12 * t + 0.03 * t * t + (i % 2 ? 0.006 : 0), 0.004 + 0.15 * Math.sin(Math.PI / 2 * t)]); }   // serrated fluke, one half
  // outline in (x across, z aft): leading edges out to the tips, serrated trailing edges back to the central notch
  const flukePts = [...fl.map(([z, x]) => [x, z - 0.02]), [0.1, 0.12], [0.02, 0.03], [0, 0.04], [-0.02, 0.03], [-0.1, 0.12], ...fl.slice().reverse().map(([z, x]) => [-x, z - 0.02])];
  const fk = prep(new THREE.ShapeGeometry(new THREE.Shape().moveTo(0, 0).splineThru([...flukePts, [0, 0]].map(p => new THREE.Vector2(p[0], p[1]))), 4), (x) => C('#22262a', '#d8dcdc', Math.abs(x) * 3), () => 0);
  fk.rotateX(Math.PI / 2); fk.translate(0, 0, -0.5 + Lb * 0.93); setW(fk, wP); parts.push(fk);
  const d0 = at(0.66);
  parts.push(setW(putFin(fin([[0, 0], [0.02, 0.02], [0.05, 0.035], [0.06, 0.03], [0.07, 0]], '#1f2327', '#1f2327'), 0, d0.y + d0.h * 0.85, d0.z), wP));   // small dorsal on a hump
  return mergeG(parts);
}
// flora
function brainGeo() {
  const g = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 - 0.06 * Math.abs(Math.sin(x * 13 + Math.sin(z * 9) * 2.4 + y * 4)); p.setXYZ(i, x * k, y * k * 0.62, z * k); }
  return prep(g, (x, y, z) => (Math.abs(Math.sin(x * 13 + Math.sin(z * 9) * 2.4 + y * 4)) > 0.7 ? '#b3a06a' : '#d8c48c'), () => 0);
}
function stagGeo(seed) {
  const R = rand(seed), parts = [];
  const br = (p, dir, len, r, d) => {
    const g = new THREE.CylinderGeometry(r * 0.75, r, len, 5, 1, d < 2); g.translate(0, len / 2, 0); g.applyMatrix4(_m.makeRotationFromQuaternion(_q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir))); g.translate(p.x, p.y, p.z);
    parts.push(prep(g, d > 2 ? '#c9a0d8' : '#c8b088', () => 0));
    const e = p.clone().addScaledVector(dir, len);
    if (d < 2) for (let k = 0; k < 3; k++) { const nd = dir.clone().add(new THREE.Vector3(R() - 0.5, R() * 0.4, R() - 0.5).multiplyScalar(1.2)).normalize(); br(e, nd, len * (0.65 + R() * 0.2), r * 0.72, d + 1); }
  };
  for (let i = 0; i < 3; i++) br(new THREE.Vector3((R() - 0.5) * 0.3, 0, (R() - 0.5) * 0.3), new THREE.Vector3(R() - 0.5, 1.2, R() - 0.5).normalize(), 0.42, 0.05, 0);
  return mergeG(parts);
}
function tableGeo() {
  const stalk = new THREE.CylinderGeometry(0.08, 0.14, 0.5, 8); stalk.translate(0, 0.25, 0);
  const plate = new THREE.CylinderGeometry(1, 0.82, 0.07, 28); plate.translate(0, 0.52, 0);
  const p = plate.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z); p.setY(i, p.getY(i) + Math.sin(Math.atan2(z, x) * 5) * 0.04 * r); }
  return mergeG([prep(stalk, '#9c8a60', () => 0), prep(plate, (x, y) => (y > 0.53 ? '#8fa070' : '#6f7a58'), () => 0)]);
}
function spongeGeo(seed) {
  const R = rand(seed), parts = [];
  for (let i = 0; i < 4; i++) { const h = 0.5 + R() * 0.9, r = 0.09 + R() * 0.07, g = new THREE.CylinderGeometry(r * 1.25, r, h, 10, 3, true); g.translate(0, h / 2, 0); xf(g, (R() - 0.5) * 0.4, 0, (R() - 0.5) * 0.4, (R() - 0.5) * 0.3, 0, (R() - 0.5) * 0.3); parts.push(prep(g, '#ffffff', (x, y) => y * 0.15)); }
  return mergeG(parts);
}
function anemoneGeo() {
  const col = new THREE.CylinderGeometry(0.12, 0.15, 0.18, 12); col.translate(0, 0.09, 0);
  const parts = [prep(col, '#8a4a5a', () => 0)];
  for (let i = 0; i < 48; i++) { const a = i * 2.39996, r = Math.sqrt(i / 48) * 0.13, g = new THREE.ConeGeometry(0.012, 0.22, 4); g.translate(0, 0.11, 0); xf(g, Math.cos(a) * r, 0.18, Math.sin(a) * r, Math.cos(a) * r * 4, 0, -Math.sin(a) * r * 4); parts.push(prep(g, '#ffffff', (x, y) => Math.max(0, y - 0.18) * 4)); }
  return mergeG(parts);
}
function rockGeo(seed) {
  const R = rand(seed), g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
  const ph = [R() * 9, R() * 9, R() * 9];
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.22 * Math.sin(x * 2.3 + ph[0]) * Math.sin(y * 2.9 + ph[1]) + 0.12 * Math.sin(z * 5.1 + ph[2]); p.setXYZ(i, x * k, Math.max(-0.3, y * k * 0.7), z * k); }
  return prep(g, (x, y) => (y > 0.35 ? '#5f6b4c' : '#6b6558'), () => 0);
}
function kelpGeo() {
  const parts = [];
  for (let s = 0; s < 3; s++) {
    const g = new THREE.PlaneGeometry(0.06, 1, 1, 16), p = g.attributes.position; g.translate(0, 0.5, 0);
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (1 + 3 * Math.sin(y * 3.1) ** 2) + Math.sin(y * 6 + s) * 0.02); }
    g.rotateY(s * 2.1); g.translate((s - 1) * 0.05, 0, (s % 2) * 0.05); parts.push(prep(g, (x, y) => (y > 0.6 ? '#b48a2e' : '#8a6a24'), (x, y) => y * y));
  }
  return mergeG(parts);
}
function grassGeo(seed) {
  const R = rand(seed), parts = [];
  for (let i = 0; i < 16; i++) { const h = 0.3 + R() * 0.5, g = new THREE.PlaneGeometry(0.03, h, 1, 4); g.translate(0, h / 2, 0); xf(g, (R() - 0.5) * 0.5, 0, (R() - 0.5) * 0.5, (R() - 0.5) * 0.5, R() * 3, (R() - 0.5) * 0.5); parts.push(prep(g, '#5f8a3a', (x, y) => y * 1.5)); }
  return mergeG(parts);
}
function urchinGeo() {
  const parts = [prep(new THREE.SphereGeometry(0.06, 10, 8), '#2a1c2e', () => 0)];
  for (let i = 0; i < 40; i++) { const u = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize(), g = new THREE.ConeGeometry(0.004, 0.14, 3); g.translate(0, 0.07, 0); g.applyMatrix4(_m.makeRotationFromQuaternion(_q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), u))); parts.push(prep(g, '#3b2440', () => 0)); }
  return mergeG(parts);
}
function starGeo() {
  const s = new THREE.Shape(); for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI * 2, r = i % 2 ? 0.05 : 0.15; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 }); g.rotateX(-Math.PI / 2);
  return prep(g, '#ffffff', () => 0);
}
function wreckGeo() {   // a small steel freighter, broken in two and settled into the sand
  const parts = [], rust = (x, y, z) => { const n = Math.sin(x * 1.7 + z * 0.9) * Math.sin(y * 2.3 - z * 0.4); return n > 0.45 ? '#5a3a24' : n < -0.5 ? '#3b4a3c' : '#6e4a30'; };
  const hull = (z0, z1, bow) => {
    const pos = [], N = 10, M = 8;
    const S = (u, v) => { const z = z0 + (z1 - z0) * u, b = bow ? Math.min(1, (z - z0) / 9) ** 0.6 : 1, half = 5 * b, a = Math.PI * v; return [Math.cos(a) * half, 4.5 - Math.sin(a) * 4.5 * (0.7 + 0.3 * b), z]; };
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = S(i / N, j / M), b = S((i + 1) / N, j / M), c = S((i + 1) / N, (j + 1) / M), d = S(i / N, (j + 1) / M); pos.push(...a, ...b, ...c, ...a, ...c, ...d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return prep(g, rust, () => 0);
  };
  const fwd = hull(-26, -2, true); xf(fwd, 0, 0, 0, 0.04, 0, 0.18); parts.push(fwd);
  const aft = hull(1, 20, false); xf(aft, 0.8, -0.4, 0, -0.06, 0.12, -0.25); parts.push(aft);
  const deck = new THREE.BoxGeometry(9.6, 0.25, 22); deck.translate(0, 4.4, -14); xf(deck, 0, 0, 0, 0.04, 0, 0.18); parts.push(prep(deck, '#4e3b2c', () => 0));
  const house = new THREE.BoxGeometry(7, 4.5, 6); house.translate(0, 6.6, 12); xf(house, 0.8, -0.4, 0, -0.06, 0.12, -0.25); parts.push(prep(house, rust, () => 0));
  const funnel = new THREE.CylinderGeometry(1.1, 1.2, 5, 10); funnel.rotateZ(1.3); funnel.translate(7, 1.5, 6); parts.push(prep(funnel, '#4a3424', () => 0));
  const mast = new THREE.CylinderGeometry(0.2, 0.25, 12, 6); mast.rotateZ(0.9); mast.translate(-6, 6, -16); parts.push(prep(mast, '#3c3026', () => 0));
  return mergeG(parts);
}

// ---------- species ----------
const FISH = {
  sardine: { geo: () => fishGeo({ h: 0.12, back: '#3c5a74', side: '#c8d6e0', belly: '#eef3f6' }), len: [0.18, 0.25], n: [60, 90], speed: 1.6 },
  tang: { geo: () => fishGeo({ h: 0.34, flat: 0.22, um: 0.4, back: '#f0d020', side: '#f6dc2a', belly: '#f6e070', fin: '#e8c818', dorsal: 1.3, round: true, eye: 0.16, iris: '#202020', bands: [[0.9, 0.012, '#ffffff']] }), len: [0.18, 0.24], n: [14, 24], speed: 0.8, reef: true },
  chromis: { geo: () => fishGeo({ h: 0.24, back: '#1c6cc8', side: '#2a8ae6', belly: '#78c0f0', fin: '#2a7ad0', eye: 0.24, iris: '#5aa0e0' }), len: [0.1, 0.14], n: [30, 50], speed: 0.7, reef: true },
  snapper: { geo: () => fishGeo({ h: 0.21, back: '#d9c050', side: '#e8e2c8', belly: '#f6f2e0', stripes: 3, stripeCol: '#2c5ea8', fin: '#e0c040', iris: '#e0c040' }), len: [0.3, 0.45], n: [20, 34], speed: 1.0, reef: true },
  clown: { geo: () => fishGeo({ h: 0.28, flat: 0.5, back: '#f07818', side: '#f48a24', belly: '#f6a050', fin: '#e06a10', round: true, iris: '#f08020', eye: 0.24,
    bands: [[0.2, 0.06, '#ffffff', '#101010'], [0.5, 0.075, '#ffffff', '#101010'], [0.86, 0.04, '#ffffff', '#101010']] }), len: [0.08, 0.11], n: [4, 8], speed: 0.4, reef: true, near: true },
  jack: { geo: () => fishGeo({ h: 0.2, back: '#5c6c78', side: '#c4ccd2', belly: '#e4e8ea' }), len: [0.6, 0.9], n: [24, 40], speed: 1.4 },
  cod: { geo: () => fishGeo({ h: 0.18, back: '#6e6a4c', side: '#a8a284', belly: '#e0dccc' }), len: [0.5, 0.8], n: [10, 18], speed: 0.8, cold: true },
};

export class SeaLife {
  constructor(parent) {
    this.g = new THREE.Group(); parent.add(this.g);
    const M = (mode, o) => animMat(mode, o);
    const still = M('none', { rough: 0.9, detail: 1.6 }), swayM = M('sway', { f: 0.9, a: 0.1, k: 0.6, rough: 0.85, detail: 3 }), kelpM = M('sway', { f: 0.5, a: 0.7, k: 0.15, rough: 0.7 });
    const fanM = M('sway', { f: 0.8, a: 0.12, k: 1, alphaTest: 0.4, map: fanTex() });
    this.flora = {
      brain: inst(brainGeo(), still, 1400), stag: inst(stagGeo(7), still, 1200), table: inst(tableGeo(), still, 400), sponge: inst(spongeGeo(3), swayM, 700),
      anem: inst(anemoneGeo(), swayM, 500), rock: inst(rockGeo(11), still, 700), rock2: inst(rockGeo(29), still, 700), kelp: inst(kelpGeo(), kelpM, 1400),
      grass: inst(grassGeo(5), swayM, 1600), urchin: inst(urchinGeo(), still, 600), star: inst(starGeo(), still, 400),
      fan: inst((() => { const g = new THREE.PlaneGeometry(1, 1, 4, 4); g.translate(0, 0.5, 0); const out = g.toNonIndexed(); out.setAttribute('aw', new THREE.BufferAttribute(Float32Array.from({ length: out.attributes.position.count }, (_, i) => out.attributes.position.getY(i)), 1)); out.setAttribute('color', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 3).fill(1), 3)); out.computeVertexNormals(); return out; })(), fanM, 220),
      wreck: inst(wreckGeo(), M('none', { rough: 0.95, metal: 0.2, detail: 0.15 }), 4),
    };
    for (const m of Object.values(this.flora)) this.g.add(m);
    // fauna
    this.schools = [];
    this.fishMesh = {};
    for (const [k, sp] of Object.entries(FISH)) { const m = inst(sp.geo(), M('wag', { f: 9 * sp.speed + 4, a: 0.07, k: 6, rough: 0.35, metal: 0.25, detail: 5, scales: true }), 100); this.fishMesh[k] = m; this.g.add(m); }
    this.shark = inst(sharkGeo(), M('wag', { f: 2.2, a: 0.09, k: 4, rough: 0.5 }), 3); this.g.add(this.shark);
    this.squid = inst(squidGeo(false), M('arms', { f: 2.6, a: 0.05, k: 9, rough: 0.4, emissive: '#ff6a3c', glowK: 0.5 }), 10); this.g.add(this.squid);
    this.giant = inst(squidGeo(true), M('arms', { f: 0.9, a: 0.06, k: 6, rough: 0.45 }), 1); this.g.add(this.giant);
    this.jelly = inst(jellyGeo(), M('pulse', { f: 2.4, opacity: 0.55, rough: 0.2, emissive: '#7fd8ff', glowK: 1.2 }), 40); this.jelly.renderOrder = 3; this.g.add(this.jelly);
    this.manta = inst(mantaGeo(), M('flap', { f: 1.1, a: 0.16, rough: 0.6 }), 2); this.g.add(this.manta);
    this.turtle = inst(turtleGeo(), M('flap', { f: 1.5, a: 0.14, rough: 0.6 }), 3); this.g.add(this.turtle);
    this.whale = inst(whaleGeo(), M('fluke', { f: 0.5, a: 0.05, k: 3, rough: 0.55 }), 1); this.g.add(this.whale);
    this.mats = [...new Set([...Object.values(this.flora), ...Object.values(this.fishMesh), this.shark, this.squid, this.giant, this.jelly, this.manta, this.turtle, this.whale].map(m => m.material))];
    this.at = null; this.actors = []; this.biome = '';
  }
  // what the bed is like here
  biomeAt(depth, lat) {
    const a = Math.abs(lat);
    if (depth < 45 && a < 31) return 'reef';
    if (depth < 35 && a >= 28 && a < 62) return 'kelp';
    if (depth < 220) return 'shelf';
    return 'deep';
  }
  // ---- static bed dressing, rebuilt when the camera moves to another cell
  dress(cx, cz, bedH, lat) {
    const F = this.flora; for (const m of Object.values(F)) m.count = 0;
    const put = (m, x, y, z, s, ry = 0, col, tilt = 0) => {
      if (m.count >= m.instanceMatrix.count) return;
      _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(tilt, ry, tilt * 0.6, 'YXZ')), typeof s === 'number' ? _s.set(s, s, s) : s); m.setMatrixAt(m.count, _m);
      _c.set(col || '#ffffff'); m.setColorAt(m.count, _c); m.count++;
    };
    const ci = Math.floor(cx / CELL), cj = Math.floor(cz / CELL), sea = W.SEA;
    const cells = []; for (let i = ci - RAD; i <= ci + RAD; i++) for (let j = cj - RAD; j <= cj + RAD; j++) cells.push([i, j, (i - ci) ** 2 + (j - cj) ** 2]);
    cells.sort((a, b) => a[2] - b[2]);   // nearest first, so the instance budget goes where it is seen
    for (const [i, j] of cells) {
      const R = rand(hash(i, j, 77)), x0 = i * CELL, z0 = j * CELL, hc = bedH(x0 + CELL / 2, z0 + CELL / 2), depth = sea - hc;
      if (depth < 1.5) continue;
      const bio = this.biomeAt(depth, lat), at = () => { const x = x0 + R() * CELL, z = z0 + R() * CELL, y = bedH(x, z); return [x, y, z]; };
      const rich = 0.6 + 0.8 * R();
      if (R() < 0.0015 && depth > 12) { const [x, y, z] = at(); put(F.wreck, x, y - 1.2, z, 1, R() * 6.28, '#ffffff', 0.05); }
      if (bio === 'reef') {
        // coral heads (bommies): a mound of rock crowded with corals, fans, sponges and anemones; sand and sea grass between
        const PAL = ['#ff8a7a', '#ffb070', '#d070c0', '#7fd0a0', '#f0e080', '#9a7af0'], pick = a => a[Math.floor(R() * a.length)];
        const nh = R() < 0.25 * rich ? 0 : 1 + Math.floor(R() * 1.8 * rich);
        for (let h = 0; h < nh; h++) {
          const hx = x0 + 3 + R() * (CELL - 6), hz = z0 + 3 + R() * (CELL - 6), hy = bedH(hx, hz), hr = 2.5 + R() * 3.5, hh = 0.6 + R() * 1.8;
          put(F.rock, hx, hy - 0.3, hz, new THREE.Vector3(hr, hh, hr * (0.7 + R() * 0.5)), R() * 6, '#b8a890');
          const on = (f = 1) => { const a = R() * 6.283, r = Math.sqrt(R()) * hr * f, x = hx + Math.cos(a) * r, z = hz + Math.sin(a) * r, top = hh * 0.7 * (1 - (r / hr) ** 2); return [x, Math.max(bedH(x, z), hy + top - 0.25), z]; };
          for (let k = 0; k < 5; k++) { const [x, y, z] = on(); put(F.brain, x, y - 0.1, z, 0.35 + R() * 0.9, R() * 6, pick(['#e8d0a0', '#a8c890', '#d8a070', '#c0b0d8', '#e0b8a0'])); }
          for (let k = 0; k < 5; k++) { const [x, y, z] = on(); put(F.stag, x, y - 0.05, z, 0.9 + R() * 1.6, R() * 6, pick(['#ffffff', '#f0d0e0', '#d8f0d0', '#f8e0c0'])); }
          if (R() < 0.7) { const [x, y, z] = on(0.6); put(F.table, x, y, z, 0.8 + R() * 1.5, R() * 6, pick(['#ffffff', '#d0e0a0', '#e0c8a8']), (R() - 0.5) * 0.2); }
          for (let k = 0; k < 3; k++) { const [x, y, z] = on(); put(F.fan, x, y - 0.1, z, new THREE.Vector3(0.9 + R() * 1.2, 0.9 + R() * 1.4, 1), R() * 6, pick(PAL)); }
          for (let k = 0; k < 2; k++) { const [x, y, z] = on(); put(F.sponge, x, y - 0.05, z, 0.7 + R() * 1.2, R() * 6, pick(['#f08a30', '#b05ad0', '#e8d040', '#d04040'])); }
          for (let k = 0; k < 2; k++) { const [x, y, z] = on(); put(F.anem, x, y - 0.05, z, 0.8 + R() * 1.1, R() * 6, pick(['#ff9ad0', '#a0f0a0', '#f0f0a0', '#ffb080'])); }
          if (R() < 0.5) { const [x, y, z] = on(); put(F.urchin, x, y, z, 0.9 + R() * 0.4, R() * 6); }
        }
        for (let k = 0; k < 3 + 3 * R(); k++) { const [x, y, z] = at(); put(F.grass, x, y, z, 1 + R(), R() * 6, '#ffffff'); }
        for (let k = 0; k < 2; k++) { const [x, y, z] = at(); put(F.brain, x, y - 0.12, z, 0.3 + R() * 0.5, R() * 6, pick(['#e8d0a0', '#a8c890'])); }
        if (R() < 0.4) { const [x, y, z] = at(); put(F.star, x, y + 0.02, z, 1 + R(), R() * 6, pick(['#ff6a3a', '#e84040', '#3a6aff'])); }
      } else if (bio === 'kelp') {
        for (let k = 0; k < 6 * rich; k++) { const [x, y, z] = at(); const h = Math.min(depth - 1, 8 + R() * 16); put(F.kelp, x, y, z, new THREE.Vector3(2.2, h, 2.2), R() * 6, '#ffffff'); }
        for (let k = 0; k < 1; k++) { const [x, y, z] = at(); put(R() < 0.5 ? F.rock : F.rock2, x, y - 0.5, z, new THREE.Vector3(1.5 + R() * 3, 1 + R() * 2, 1.5 + R() * 3), R() * 6, '#9aa090'); }
        for (let k = 0; k < 2; k++) { const [x, y, z] = at(); put(F.urchin, x, y + 0.03, z, 1 + R() * 0.6, R() * 6); }
        if (R() < 0.5) { const [x, y, z] = at(); put(F.star, x, y + 0.02, z, 1.2, R() * 6, '#e07a30'); }
      } else if (bio === 'shelf') {
        for (let k = 0; k < R() * 1.6; k++) { const [x, y, z] = at(); put(R() < 0.5 ? F.rock : F.rock2, x, y - 0.6, z, new THREE.Vector3(1 + R() * 4, 0.6 + R() * 2.5, 1 + R() * 4), R() * 6, '#a09a8a'); }
        if (depth < 25) for (let k = 0; k < 3; k++) { const [x, y, z] = at(); put(F.grass, x, y, z, 1.2 + R(), R() * 6, '#ffffff'); }
        for (let k = 0; k < R() * 1.5; k++) { const [x, y, z] = at(); put(F.sponge, x, y, z, 0.6 + R(), R() * 6, ['#c8a070', '#a08060'][Math.floor(R() * 2)]); }
        if (R() < 0.3) { const [x, y, z] = at(); put(F.urchin, x, y + 0.03, z, 1, R() * 6); }
      } else {
        if (R() < 0.6) { const [x, y, z] = at(); put(F.rock2, x, y - 0.5, z, new THREE.Vector3(1 + R() * 3, 0.5 + R() * 2, 1 + R() * 3), R() * 6, '#7a7870'); }
        if (R() < 0.5) { const [x, y, z] = at(); put(F.sponge, x, y, z, 0.7 + R(), R() * 6, '#e8e4d8'); }   // glass sponges
        if (R() < 0.4) { const [x, y, z] = at(); put(F.anem, x, y, z, 0.6, R() * 6, '#f0b0c0'); }
      }
    }
    for (const m of Object.values(F)) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
  }
  // ---- animals
  spawn(cam, depth, bedAtCam, lat, bio, night) {
    this.actors = [];
    const R = Math.random, warm = Math.abs(lat) < 31, cold = Math.abs(lat) > 45;
    const kinds = bio === 'reef' ? ['chromis', 'tang', 'snapper', 'clown', 'sardine', 'jack'] : bio === 'deep' ? ['jack'] : cold ? ['cod', 'sardine', 'jack'] : ['sardine', 'jack', 'snapper'];
    for (const k of kinds) if (FISH[k]) this.actors.push({ type: 'school', k, n: Math.round(FISH[k].n[0] + R() * (FISH[k].n[1] - FISH[k].n[0])), sz: FISH[k].len, set: false, off: null });
    if (bio === 'reef' && R() < 0.6) this.actors.push({ type: 'school', k: 'chromis', n: 30, sz: FISH.chromis.len, set: false });
    const nSh = bio === 'deep' ? 1 : warm ? 2 + (R() < 0.4 ? 1 : 0) : 1;
    for (let i = 0; i < nSh; i++) this.actors.push({ type: 'shark', sz: 2.4 + R() * 2.2, set: false });
    if (depth > 60 || bio === 'deep' || night) this.actors.push({ type: 'squids', n: 6 + Math.floor(R() * 4), sz: 1.2 + R() * 0.5, set: false });
    if (depth > 140 || bio === 'deep') this.actors.push({ type: 'giant', sz: 10 + R() * 4, set: false });
    this.actors.push({ type: 'jelly', n: bio === 'deep' ? 36 : 18 + Math.floor(R() * 14), set: false });
    if (warm && bio !== 'deep') { this.actors.push({ type: 'manta', sz: 4 + R() * 2.5, set: false }); for (let i = 0; i < 2; i++) this.actors.push({ type: 'turtle', sz: 0.9 + R() * 0.3, set: false, i }); }
    if (R() < 0.5) this.actors.push({ type: 'whale', sz: 13 + R() * 2, set: false });
  }
  place(a, cam, bedH, minD = 40, maxD = 110) {   // a point in open water around the camera, clear of the bed and the surface
    const R = Math.random, ang = R() * Math.PI * 2, d = minD + R() * (maxD - minD), x = cam.x + Math.cos(ang) * d, z = cam.z + Math.sin(ang) * d;
    const bed = bedH(x, z), top = W.SEA - 3, lo = bed + 2;
    if (top - lo < 1) return null;
    const y = Math.max(lo, Math.min(top, cam.y + (R() - 0.5) * 30));
    return new THREE.Vector3(x, y, z);
  }
  update(cam, dt, depth, bedH, lat, day) {
    const t = (shared.uT.value += dt), cp = cam.position, bedHere = bedH(cp.x, cp.z), bio = this.biomeAt(W.SEA - bedHere, lat);
    // glow: bioluminescence shows in the dark (deep or at night)
    shared.uGlow.value = Math.min(1, Math.max(0, (depth - 60) / 200) + (1 - day) * 0.8);
    for (const m of this.mats) if (m.userData.glow) m.emissiveIntensity = m.userData.glow;
    // bed dressing
    const ci = Math.floor(cp.x / CELL), cj = Math.floor(cp.z / CELL), key = ci + ',' + cj + ',' + W.origin.ver;
    if (key !== this.at) { this.at = key; this.dress(cp.x, cp.z, bedH, lat); }
    // animals: (re)spawn the cast for this biome
    if (bio !== this.biome || !this.actors.length || this.origin !== W.origin.ver) { this.biome = bio; this.origin = W.origin.ver; this.spawn(cp, depth, bedHere, lat, bio, day < 0.3); }
    const counts = new Map(); const use = m => { const n = counts.get(m) || 0; counts.set(m, n + 1); return n; };
    const set = (m, i, p, yaw, pitch, s, col) => { if (i >= m.instanceMatrix.count) return; _m.compose(p, _q.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ')), typeof s === 'number' ? _s.set(s, s, s) : s); m.setMatrixAt(i, _m); if (col) { _c.set(col); m.setColorAt(i, _c); } };
    const R = Math.random;
    for (const a of this.actors) {
      // (re)place anything that has drifted out of sight
      if (!a.set || a.c.distanceTo(cp) > 170) {
        const p = this.place(a, cp, bedH, a.type === 'whale' ? 90 : a.type === 'jelly' ? 0 : 35, a.type === 'whale' ? 140 : 110); if (!p) continue;
        a.c = p; a.home = p.clone(); a.set = true; a.hd = R() * 6.283; a.ph = R() * 100; a.spd = 0.6 + R() * 0.8;
        if (a.type === 'school') a.off = Array.from({ length: a.n }, () => [new THREE.Vector3((R() - 0.5) * 2, (R() - 0.5) * 0.7, (R() - 0.5) * 2).multiplyScalar(2 + a.n * 0.09), a.sz[0] + R() * (a.sz[1] - a.sz[0]), R() * 6.28]);
        if (a.type === 'jelly') a.js = Array.from({ length: a.n }, () => ({ p: new THREE.Vector3(cp.x + (R() - 0.5) * 120, 0, cp.z + (R() - 0.5) * 120), s: 0.3 + R() * 0.9, v: (R() - 0.5) * 0.15, col: ['#cfe7ff', '#ffd0f0', '#e0ffd0'][Math.floor(R() * 3)] }));
      }
      const clampY = (p, m = 1.5) => { const b = bedH(p.x, p.z) + m; if (p.y < b) p.y += (b - p.y) * Math.min(1, dt * 2); if (p.y > W.SEA - 2) p.y = W.SEA - 2; };
      if (a.type === 'school') {
        const sp = FISH[a.k].speed * (FISH[a.k].reef ? 0.8 : 1.6);
        a.hd += Math.sin(t * 0.13 + a.ph) * 0.25 * dt;
        const toHome = a.home.clone().sub(a.c); if (toHome.length() > 25) a.hd += Math.sign(Math.sin(Math.atan2(toHome.x, -toHome.z) - a.hd)) * 0.5 * dt;   // stay near the reef
        const away = a.c.clone().sub(cp); if (away.length() < 12) a.hd += Math.sign(Math.sin(Math.atan2(away.x, -away.z) - a.hd)) * 2 * dt;     // shy of the camera (the boat)
        const vy = Math.sin(t * 0.21 + a.ph) * 0.3;
        a.c.x += Math.sin(a.hd) * sp * dt; a.c.z -= Math.cos(a.hd) * sp * dt; a.c.y += vy * dt; clampY(a.c, FISH[a.k].reef ? 1.2 : 3);
        const m = this.fishMesh[a.k], pitch = Math.atan2(vy, sp) * 0.5;
        for (const [o, s, ph] of a.off) {
          const sw = Math.sin(t * 0.5 + ph) * 0.6, c = Math.cos(a.hd), sn = Math.sin(a.hd);
          _p.set(a.c.x + o.x * c - o.z * sn + Math.sin(t * 0.8 + ph) * 0.4, a.c.y + o.y + Math.sin(t * 0.6 + ph * 2) * 0.2, a.c.z + o.x * sn + o.z * c);
          set(m, use(m), _p, -a.hd + sw * 0.25, pitch, s);
        }
      } else if (a.type === 'shark') {
        a.hd += (0.12 + 0.05 * Math.sin(t * 0.1 + a.ph)) * dt;
        const toHome = a.home.clone().sub(a.c); if (toHome.length() > 45) a.hd += Math.sign(Math.sin(Math.atan2(toHome.x, -toHome.z) - a.hd)) * 0.3 * dt;
        const sp = 1.6 + 0.4 * Math.sin(t * 0.3 + a.ph); a.c.x += Math.sin(a.hd) * sp * dt; a.c.z -= Math.cos(a.hd) * sp * dt; a.c.y += Math.sin(t * 0.17 + a.ph) * 0.4 * dt; clampY(a.c, 3);
        set(this.shark, use(this.shark), a.c, -a.hd, 0, a.sz, '#ffffff');
      } else if (a.type === 'squids' || a.type === 'giant') {
        const jet = Math.max(0, Math.sin(t * (a.type === 'giant' ? 0.6 : 1.4) + a.ph)) ** 3, sp = (a.type === 'giant' ? 0.6 : 0.9) + jet * (a.type === 'giant' ? 2.4 : 4);
        a.hd += Math.sin(t * 0.07 + a.ph) * 0.15 * dt; a.c.x += Math.sin(a.hd) * sp * dt; a.c.z -= Math.cos(a.hd) * sp * dt; a.c.y += Math.sin(t * 0.11 + a.ph) * 0.3 * dt; clampY(a.c, 4);
        const sc = 1 - jet * 0.06;
        if (a.type === 'giant') set(this.giant, use(this.giant), a.c, -a.hd, 0.05, _s.set(a.sz * sc, a.sz * sc, a.sz), '#ffffff');
        else for (let i = 0; i < a.n; i++) { _p.set(a.c.x + Math.sin(i * 2.3) * 4, a.c.y + Math.cos(i * 1.7) * 1.5, a.c.z + Math.cos(i * 2.9) * 4); set(this.squid, use(this.squid), _p, -a.hd + Math.sin(i) * 0.2, 0, a.sz * (0.8 + (i % 3) * 0.15), '#ffffff'); }
      } else if (a.type === 'jelly') {
        for (const j of a.js) {
          if (Math.hypot(j.p.x - cp.x, j.p.z - cp.z) > 75 || !j.y) { const ang = R() * 6.283, d = 20 + R() * 50; j.p.x = cp.x + Math.cos(ang) * d; j.p.z = cp.z + Math.sin(ang) * d; const b = bedH(j.p.x, j.p.z); j.p.y = b + 3 + R() * Math.max(1, Math.min(W.SEA - b - 6, 60)); j.y = true; }
          j.p.y += (j.v + 0.1 * Math.max(0, Math.sin(t * 2.4 + j.s * 9))) * dt; clampY(j.p, 2);
          set(this.jelly, use(this.jelly), j.p, j.s * 9, 0, j.s, j.col);
        }
      } else if (a.type === 'manta') {
        a.hd += 0.09 * dt; a.c.x += Math.sin(a.hd) * 1.3 * dt; a.c.z -= Math.cos(a.hd) * 1.3 * dt; const b = bedH(a.c.x, a.c.z); a.c.y += (Math.min(W.SEA - 4, b + 4 + Math.sin(t * 0.2) * 2) - a.c.y) * dt * 0.5;
        set(this.manta, use(this.manta), a.c, -a.hd, Math.sin(t * 1.1 + a.ph) * 0.05, a.sz, '#ffffff');
      } else if (a.type === 'turtle') {
        a.hd += Math.sin(t * 0.09 + a.ph) * 0.2 * dt; a.c.x += Math.sin(a.hd) * 0.7 * dt; a.c.z -= Math.cos(a.hd) * 0.7 * dt; a.c.y += Math.sin(t * 0.15 + a.ph) * 0.3 * dt; clampY(a.c, 1.5);
        set(this.turtle, use(this.turtle), a.c, -a.hd, Math.sin(t * 0.15 + a.ph) * 0.15, a.sz, '#ffffff');
      } else if (a.type === 'whale') {
        a.c.x += Math.sin(a.hd) * 2 * dt; a.c.z -= Math.cos(a.hd) * 2 * dt; a.c.y += (Math.max(bedH(a.c.x, a.c.z) + 8, Math.min(W.SEA - 8, a.home.y)) - a.c.y) * dt * 0.2;
        set(this.whale, use(this.whale), a.c, -a.hd, 0, a.sz, '#ffffff');
      }
    }
    for (const m of [...Object.values(this.fishMesh), this.shark, this.squid, this.giant, this.jelly, this.manta, this.turtle, this.whale]) {
      m.count = counts.get(m) || 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}
