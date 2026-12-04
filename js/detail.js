// Surface detail for vertex-coloured models: procedural canvas textures applied triplanar in model space (merged
// primitives carry no UVs), plus a per-vertex material class read from the vertex colour so one draw call can mix
// glossy paint, glass, rubber, chrome and glowing lamps.
import * as THREE from 'three';

const cache = {};
function canvasTex(key, size, draw, srgb = false) {
  if (cache[key]) return cache[key];
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); draw(x, size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return (cache[key] = t);
}
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function speckle(x, S, n, a, lo = 0, hi = 255, w = 1) { for (let i = 0; i < n; i++) { const v = lo + rnd() * (hi - lo); x.fillStyle = `rgba(${v},${v},${v},${a})`; x.fillRect(rnd() * S, rnd() * S, w, w); } }
function blots(x, S, n, r0, r1, lo, hi, a) {
  for (let i = 0; i < n; i++) {
    const r = r0 + rnd() * (r1 - r0), v = lo + rnd() * (hi - lo), px = rnd() * S, py = rnd() * S;
    for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {   // wrap so the tile is seamless
      const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, r); g.addColorStop(0, `rgba(${v},${v},${v},${a})`); g.addColorStop(1, `rgba(${v},${v},${v},0)`);
      x.fillStyle = g; x.fillRect(px + ox - r, py + oy - r, 2 * r, 2 * r);
    }
  }
}

// Grey detail textures: 0.5 grey (128) is neutral, the shader maps it to x1.
export const TEX = {
  // factory paint: faint orange peel, a little road grime low down is done in the shader
  paint: () => canvasTex('paint', 256, (x, S) => { seed = 11; x.fillStyle = '#808080'; x.fillRect(0, 0, S, S); blots(x, S, 160, 2, 6, 110, 150, 0.25); speckle(x, S, 3000, 0.08); }),
  // military armour: mottled paint, weld seams, chips and scratches, rust streaks
  armor: () => canvasTex('armor', 512, (x, S) => {
    seed = 23; x.fillStyle = '#808080'; x.fillRect(0, 0, S, S); blots(x, S, 120, 10, 60, 90, 170, 0.35); blots(x, S, 300, 2, 8, 70, 160, 0.4);
    x.strokeStyle = 'rgba(50,50,50,0.55)'; x.lineWidth = 2;
    for (let i = 0; i < 5; i++) { const p = rnd() * S; x.beginPath(); x.moveTo(0, p); x.lineTo(S, p); x.stroke(); x.beginPath(); x.moveTo(p, 0); x.lineTo(p, S); x.stroke(); }
    x.fillStyle = 'rgba(40,40,40,0.6)'; for (let i = 0; i < 260; i++) { const px = rnd() * S, py = rnd() * S; x.beginPath(); x.arc(px, py, 1.6, 0, 7); x.fill(); }     // bolts
    x.strokeStyle = 'rgba(210,210,210,0.45)'; x.lineWidth = 1;
    for (let i = 0; i < 90; i++) { const px = rnd() * S, py = rnd() * S, a = rnd() * 6.3, l = 4 + rnd() * 26; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); }
    for (let i = 0; i < 40; i++) { const px = rnd() * S, py = rnd() * S, l = 20 + rnd() * 90, g = x.createLinearGradient(px, py, px, py + l); g.addColorStop(0, 'rgba(70,50,35,0.4)'); g.addColorStop(1, 'rgba(70,50,35,0)'); x.fillStyle = g; x.fillRect(px, py, 2 + rnd() * 3, l); }
    speckle(x, S, 9000, 0.1);
  }),
  // submarine anechoic coating: rubber tiles in a staggered grid with gaps, patches and missing tiles
  tiles: () => canvasTex('tiles', 512, (x, S) => {
    seed = 5; x.fillStyle = '#626262'; x.fillRect(0, 0, S, S);
    const n = 8, t = S / n;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const off = (r % 2) * t / 2, v = 118 + rnd() * 26, miss = rnd() < 0.015;
      x.fillStyle = miss ? '#2c2c2c' : `rgb(${v},${v},${v})`;
      for (const ox of [0, -S]) x.fillRect(c * t + off + ox + 1.5, r * t + 1.5, t - 3, t - 3);
    }
    blots(x, S, 60, 10, 50, 100, 160, 0.25); blots(x, S, 30, 3, 10, 200, 230, 0.25);   // salt and faded patches
    speckle(x, S, 12000, 0.12);
  }),
  // upholstery: woven fabric with a fine diagonal weave
  fabric: () => canvasTex('fabric', 256, (x, S) => {
    seed = 7; x.fillStyle = '#808080'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < S; i += 2) { x.fillStyle = `rgba(${i % 4 ? 255 : 0},${i % 4 ? 255 : 0},${i % 4 ? 255 : 0},0.1)`; x.fillRect(0, i, S, 1); x.fillRect(i, 0, 1, S); }
    speckle(x, S, 8000, 0.14); blots(x, S, 40, 8, 30, 100, 150, 0.15);
  }),
  // grained plastic and painted steel for dashboards and consoles
  grain: () => canvasTex('grain', 256, (x, S) => { seed = 9; x.fillStyle = '#808080'; x.fillRect(0, 0, S, S); speckle(x, S, 16000, 0.18, 60, 200); blots(x, S, 50, 5, 20, 105, 150, 0.2); }),
  // diamond tread plate for floors
  tread: () => canvasTex('tread', 128, (x, S) => {
    seed = 3; x.fillStyle = '#707070'; x.fillRect(0, 0, S, S); x.fillStyle = '#b0b0b0';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { x.save(); x.translate(c * 16 + (r % 2) * 8 + 8, r * 16 + 8); x.rotate(r % 2 ? 0.8 : -0.8); x.fillRect(-6, -1.5, 12, 3); x.restore(); }
    speckle(x, S, 2000, 0.15);
  }),
  // tank track: steel links with rubber pads and end connectors
  track: () => canvasTex('track', 128, (x, S) => {
    seed = 4; x.fillStyle = '#505050'; x.fillRect(0, 0, S, S);
    for (let r = 0; r < 4; r++) { x.fillStyle = '#909090'; x.fillRect(0, r * 32 + 2, S, 22); x.fillStyle = '#3a3a3a'; x.fillRect(12, r * 32 + 6, 42, 14); x.fillRect(74, r * 32 + 6, 42, 14); x.fillStyle = '#b8b8b8'; x.fillRect(0, r * 32 + 26, S, 3); }
    speckle(x, S, 3000, 0.2);
  }),
};

// material classes picked from the vertex colour
// 0 paint, 1 glass, 2 rubber / black plastic, 3 chrome / bare metal, 4 head lamp, 5 tail lamp, 6 track
export function classOf(r, g, b) {
  const lum = 0.3 * r + 0.59 * g + 0.11 * b, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (r > 0.995 && g > 0.995 && b > 0.995) return 0;
  if (r > 0.97 && g > 0.9 && b > 0.75 && b < 0.95) return 4;
  if (r > 0.5 && g < 0.2 && b < 0.2) return 5;
  if (b > r + 0.03 && lum < 0.2) return 1;
  if (lum < 0.11 && mx - mn < 0.05) return 2;
  if (lum > 0.45 && lum < 0.8 && mx - mn < 0.04) return 3;
  return 0;
}
// adds the aCls attribute; `over(i, r, g, b)` may return a class to force one
export function classify(geo, over) {
  const c = geo.attributes.color, n = c.count, a = new Float32Array(n), s = new THREE.Color();
  for (let i = 0; i < n; i++) {   // vertex colours are linear; classify on the sRGB value the palette was written in
    s.setRGB(c.getX(i), c.getY(i), c.getZ(i)).convertLinearToSRGB(); const o = over && over(s.r, s.g, s.b); a[i] = o ?? classOf(s.r, s.g, s.b);
  }
  geo.setAttribute('aCls', new THREE.BufferAttribute(a, 1)); return geo;
}

// Inject triplanar detail into any lit or unlit material. tex: TEX key, scale: repeats per metre, k: strength.
// opts.cls: use the aCls attribute (paint / glass / rubber / chrome / lamps). opts.paint: [rough, metal] for class 0.
export function addDetail(mat, tex, scale = 1, k = 0.6, opts = {}) {
  const t = TEX[tex]();
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uDtl = { value: t }; sh.uniforms.uDtS = { value: scale }; sh.uniforms.uDtK = { value: k };
    sh.uniforms.uLamp = opts.lamp || { value: 0 };
    const cls = !!opts.cls;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vDP; varying vec3 vDN; ${cls ? 'attribute float aCls; varying float vCls;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vDP = position; vDN = normal; ${cls ? 'vCls = aCls;' : ''}`);
    let f = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vDP; varying vec3 vDN; uniform sampler2D uDtl; uniform float uDtS, uDtK, uLamp; ${cls ? 'varying float vCls;' : ''}
      vec3 triD(vec3 p, vec3 n) { vec3 w = pow(abs(normalize(n)), vec3(6.0)); w /= (w.x + w.y + w.z);
        return texture2D(uDtl, p.zy * uDtS).rgb * w.x + texture2D(uDtl, p.xz * uDtS).rgb * w.y + texture2D(uDtl, p.xy * uDtS).rgb * w.z; }`);
    const C = cls ? 'float c = floor(vCls + 0.5);' : 'float c = 0.0;';
    f = f.replace('#include <color_fragment>', `#include <color_fragment>
      ${C}
      vec3 dTex = triD(vDP, vDN);
      float dK = uDtK * (c == 1.0 ? 0.08 : c == 3.0 ? 0.3 : c >= 4.0 && c < 6.0 ? 0.1 : c == 6.0 ? 1.6 : 1.0);
      diffuseColor.rgb *= clamp(1.0 + (dTex.r - 0.5) * 2.0 * dK, 0.15, 1.8);
      ${opts.grime ? 'diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.1, 0.9, vDP.y));' : ''}`);
    if (sh.fragmentShader.includes('roughnessmap_fragment')) {
      const pr = opts.paint || [0.45, 0.2];
      f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = c == 1.0 ? 0.04 : c == 2.0 ? 0.88 : c == 3.0 ? 0.22 : c == 4.0 || c == 5.0 ? 0.15 : c == 6.0 ? 0.7 : ${pr[0].toFixed(3)};
        roughnessFactor = clamp(roughnessFactor + (dTex.g - 0.5) * 0.5, 0.02, 1.0);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = c == 1.0 ? 0.6 : c == 2.0 ? 0.0 : c == 3.0 ? 0.95 : c == 6.0 ? 0.55 : c >= 4.0 ? 0.1 : ${pr[1].toFixed(3)};`);
    }
    if (cls) f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (c == 4.0) totalEmissiveRadiance += vec3(1.0, 0.95, 0.8) * (0.25 + uLamp * 2.5);
      if (c == 5.0) totalEmissiveRadiance += vec3(0.9, 0.05, 0.03) * (0.15 + uLamp * 1.2);`);
    sh.fragmentShader = f;
  };
  const key = 'dtl-' + tex + scale + k + (opts.cls ? 'c' : '') + (opts.grime ? 'g' : '') + (opts.paint || '') + (mat.customProgramCacheKey ? mat.customProgramCacheKey() : '');
  mat.customProgramCacheKey = () => key;
  mat.needsUpdate = true;
  return mat;
}

// Painted markings (hull numbers, unit numbers): a text decal on a thin plane, slightly weathered.
// w, h in metres; the plane faces +Z — rotate it onto the surface. o: { color, font, stencil }
export function decal(text, w, h, o = {}) {
  const H = 128, W = Math.round(H * w / h), c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = o.color || '#e8e8e2'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = H * 0.92; x.font = `${o.weight || 700} ${fs}px ${o.font || '"Arial Narrow", Arial, sans-serif'}`;
  while (x.measureText(text).width > W * 0.96 && fs > 10) { fs -= 4; x.font = `${o.weight || 700} ${fs}px ${o.font || '"Arial Narrow", Arial, sans-serif'}`; }
  x.fillText(text, W / 2, H * 0.54);
  if (o.stencil) { x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000'; x.fillRect(0, H * 0.47, W, H * 0.05); }   // stencil bridges
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < W * H / 60; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.6})`; x.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 1 + Math.random() * 2); }   // chipped paint
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.3, roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}

// shared lamp switch for player vehicles (0 day → 1 night)
export const vehLamp = { value: 0 };
// standard vehicle material: vertex colours with classes, physically based, triplanar detail
const mats = {};
export function vehicleMat(tex = 'paint', scale = 1.5, k = 0.5, paint = [0.32, 0.35], grime = true) {
  const key = tex + scale + k + paint + grime;
  if (mats[key]) return mats[key];
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: paint[0], metalness: paint[1], envMapIntensity: 1.1 });
  return (mats[key] = addDetail(m, tex, scale, k, { cls: true, paint, grime, lamp: vehLamp }));
}
