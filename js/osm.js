// OpenStreetMap scenery: 3D buildings with roof shapes, hangars, roads and cars, trees and forests,
// and destruction (aircraft and weapons knock down trees and collapse buildings).
// Only functions touch the imports from world.js (the two modules import each other).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { carGeometries, CAR_TYPES, trainGeometries } from './models.js';
import { landmarkCovers } from './landmarks.js';
import { vehLamp } from './detail.js';
import { origin, toLocal, toGeo, lon2tx, lat2ty, ty2lat, tx2lon, heightAt, heightLocal, groundInfo, loadElev, env, runwaysNear } from './world.js';
import { buildPerson, randomPerson, animatePerson } from './people.js';

const D2R = Math.PI / 180, MPD = 6378137 * D2R, BZ = 15;
const wrapLon = l => ((l + 540) % 360 + 360) % 360 - 180;
const hash = s => { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
const OVERPASS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

const bTiles = new Map();
let scene, bGroup, cars = [], osmActive = 0, osmNext = 0, osmFail = 0, carDensity = 1, fx = null;
export function setFx(f) { fx = f; }
export function setCarDensity(n) { carDensity = n; }

function makeTile(x, y) {
  const n = ty2lat(y, BZ), s = ty2lat(y + 1, BZ), w = tx2lon(x, BZ), e = tx2lon(x + 1, BZ);
  return { x, y, k: x + '/' + y, n, s, w, e, clat: (n + s) / 2, clon: (w + e) / 2, st: 0 };
}

// ---------------- facade atlas ----------------
// 4x4 cells, one cell = one bay x one floor, wall colour multiplied in (white parts take the building's colour):
//  0 plaster + sash window   1 glass curtain wall   2 corrugated industrial   3 brick + tall window
//  4 ashlar stone, arched    5 concrete ribbon       6 apartment + balcony     7 shopfront (ground floor)
//  8 clapboard + shutters    9 dark glass tower      10 stucco + green shutters 11 Haussmann stone + iron balcony
// 12 lobby / entrance (gf)  13 stone, slit window   14 parking deck           15 blank wall with pilaster
const STYLE_OFF = Array.from({ length: 16 }, (_, i) => [(i % 4) * 0.25, 1 - (Math.floor(i / 4) + 1) * 0.25]);
let atlas, winAtlas;
function makeAtlas() {
  const S = 256, N = 4, c = document.createElement('canvas'), e = document.createElement('canvas');
  c.width = c.height = e.width = e.height = S * N;
  const x = c.getContext('2d'), w = e.getContext('2d');
  w.fillStyle = '#000'; w.fillRect(0, 0, S * N, S * N);
  let ox = 0, oy = 0;
  const cell = i => { ox = (i % N) * S; oy = Math.floor(i / N) * S; };
  const R = (cx, cy, cw, ch, col) => { x.fillStyle = col; x.fillRect(ox + cx, oy + cy, cw, ch); };
  const G = (cx, cy, cw, ch, col = '#ffcf8a') => { w.fillStyle = col; w.fillRect(ox + cx, oy + cy, cw, ch); };
  const noise = (n, a, s = 3) => { for (let i = 0; i < n; i++) { const v = Math.random() < 0.5 ? 0 : 255; x.fillStyle = `rgba(${v},${v},${v},${a})`; x.fillRect(ox + Math.random() * S, oy + Math.random() * S, s, s); } };
  const grime = (k = 0.14) => { const g = x.createLinearGradient(0, oy, 0, oy + S); g.addColorStop(0, `rgba(0,0,0,${k * 0.3})`); g.addColorStop(1, `rgba(0,0,0,${k})`); x.fillStyle = g; x.fillRect(ox, oy, S, S); };
  const glass = (cx, cy, cw, ch, sky = true) => {   // pane with a sky reflection at the top and a dim room behind
    const g = x.createLinearGradient(0, oy + cy, 0, oy + cy + ch); g.addColorStop(0, sky ? '#8fa6ba' : '#56687a'); g.addColorStop(0.35, '#4a5a6a'); g.addColorStop(1, '#2c3640');
    x.fillStyle = g; x.fillRect(ox + cx, oy + cy, cw, ch);
    x.fillStyle = 'rgba(255,255,255,0.12)'; x.beginPath(); x.moveTo(ox + cx, oy + cy + ch * 0.7); x.lineTo(ox + cx + cw * 0.5, oy + cy); x.lineTo(ox + cx + cw * 0.7, oy + cy); x.lineTo(ox + cx, oy + cy + ch); x.fill();
    if (Math.random() < 0.5) R(cx + 2, cy + 2, cw - 4, ch * (0.2 + Math.random() * 0.3), 'rgba(230,226,214,0.55)');   // blinds
  };
  const sash = (cx, cy, cw, ch, frame = '#e8e8e8') => { R(cx - 6, cy - 6, cw + 12, ch + 12, frame); glass(cx, cy, cw, ch); R(cx + cw / 2 - 3, cy, 6, ch, frame); R(cx, cy + ch * 0.45, cw, 5, frame); G(cx, cy, cw, ch); };
  // 0 plaster with a framed sash window and sill
  cell(0); R(0, 0, S, S, '#ffffff'); noise(500, 0.03); sash(70, 64, 116, 116, '#efefef'); R(56, 186, 144, 10, '#dcdcdc'); R(0, S - 6, S, 6, 'rgba(0,0,0,0.12)'); grime(0.1);
  // 1 glass curtain wall: two lights per bay, mullions and a spandrel band at each floor
  cell(1); { const g = x.createLinearGradient(ox, oy, ox + S, oy + S); g.addColorStop(0, '#6a849a'); g.addColorStop(0.5, '#9db4c6'); g.addColorStop(1, '#4b6378'); x.fillStyle = g; x.fillRect(ox, oy, S, S); }
  R(0, S - 40, S, 40, '#3a4752'); R(0, 0, 8, S, '#2f3b46'); R(124, 0, 8, S - 40, '#2f3b46'); R(0, S - 42, S, 3, '#6a7884'); G(8, 0, 116, S - 40, '#ffe0b0'); G(132, 0, 124, S - 40, '#fff0d8');
  // 2 corrugated cladding with a high strip window
  cell(2); R(0, 0, S, S, '#ffffff'); for (let i = 0; i < S; i += 16) { R(i, 0, 6, S, 'rgba(0,0,0,0.10)'); R(i + 7, 0, 3, S, 'rgba(255,255,255,0.6)'); }
  R(20, 22, S - 40, 26, '#56636f'); G(20, 22, S - 40, 26, '#d8e4ff'); for (let i = 0; i < 8; i++) R(10 + i * 31, 120, 3, 3, 'rgba(0,0,0,0.4)'); grime(0.2);
  // 3 brick with a tall window, stone lintel and sill
  cell(3); R(0, 0, S, S, '#ffffff');
  for (let r = 0; r < 16; r++) for (let k = 0; k < 9; k++) R(k * 32 - (r % 2) * 16, r * 16, 30, 14, `rgba(90,40,30,${0.05 + Math.random() * 0.14})`);
  for (let r = 0; r < 16; r++) R(0, r * 16 + 14, S, 2, 'rgba(255,255,255,0.35)');
  R(66, 30, 124, 14, '#e4ddd0'); R(62, 206, 132, 10, '#e4ddd0'); sash(78, 46, 100, 158, '#f0ece4'); grime(0.12);
  // 4 ashlar stone with an arched window and moulded surround
  cell(4); R(0, 0, S, S, '#ffffff'); for (let r = 0; r < 8; r++) { R(0, r * 32 + 30, S, 2, 'rgba(0,0,0,0.12)'); for (let k = 0; k < 4; k++) R(k * 64 + (r % 2) * 32, r * 32, 2, 32, 'rgba(0,0,0,0.1)'); }
  noise(800, 0.04, 2);
  x.fillStyle = '#e9e4d8'; x.beginPath(); x.moveTo(ox + 70, oy + 210); x.lineTo(ox + 70, oy + 90); x.arc(ox + 128, oy + 90, 58, Math.PI, 0); x.lineTo(ox + 186, oy + 210); x.fill();
  { const g = x.createLinearGradient(0, oy + 40, 0, oy + 200); g.addColorStop(0, '#8098ac'); g.addColorStop(0.4, '#46586a'); g.addColorStop(1, '#2a343e'); x.fillStyle = g; x.beginPath(); x.moveTo(ox + 82, oy + 200); x.lineTo(ox + 82, oy + 92); x.arc(ox + 128, oy + 92, 46, Math.PI, 0); x.lineTo(ox + 174, oy + 200); x.fill(); }
  R(125, 46, 6, 154, '#e9e4d8'); R(82, 120, 92, 5, '#e9e4d8'); R(60, 206, 136, 12, '#ddd6c6'); R(118, 30, 20, 18, '#ddd6c6'); G(82, 60, 92, 140);
  R(0, 0, S, 10, 'rgba(0,0,0,0.08)'); grime(0.1);
  // 5 board-marked concrete with a ribbon window and spandrel
  cell(5); R(0, 0, S, S, '#ffffff'); for (let i = 0; i < S; i += 32) R(0, i, S, 1, 'rgba(0,0,0,0.08)'); noise(1500, 0.05, 2);
  glass(0, 60, S, 120, false); for (let i = 0; i < S; i += 64) R(i, 60, 5, 120, '#5a5e62'); R(0, 56, S, 5, '#8a8e92'); G(0, 60, S, 120, '#ffe6c0');
  for (let i = 0; i < 10; i++) R(Math.random() * S, 180, 2, 30 + Math.random() * 40, 'rgba(0,0,0,0.08)'); grime(0.12);
  // 6 apartment: window and balcony door, concrete balcony slab with railing
  cell(6); R(0, 0, S, S, '#ffffff'); noise(500, 0.03); glass(30, 40, 90, 120); R(72, 40, 4, 120, '#f4f4f4'); glass(140, 30, 80, 190); G(30, 40, 90, 120); G(140, 30, 80, 190, '#ffd9a0');
  R(0, 214, S, 16, '#d0d0d0'); R(0, 228, S, 4, 'rgba(0,0,0,0.3)'); R(0, 150, S, 5, '#9aa0a4'); for (let i = 0; i < S; i += 14) R(i, 150, 3, 66, '#9aa0a4');
  R(0, 160, S, 54, 'rgba(160,170,180,0.25)');
  // 7 shopfront: fascia sign band, awning, big display window, door
  cell(7); R(0, 0, S, S, '#ffffff'); { const pal = ['#2a5a8a', '#8a2a2a', '#2a6a3a', '#3a3a3a', '#8a6a1a']; R(0, 0, S, 52, pal[Math.floor(Math.random() * pal.length)]); }
  for (let i = 0; i < 4; i++) R(30 + i * 52, 18, 34, 16, 'rgba(255,255,255,0.8)'); G(0, 0, S, 52, '#fff2d0');
  for (let i = 0; i < 8; i++) R(i * 32, 52, 32, 26, i % 2 ? '#e8e2d0' : '#b33a3a'); R(0, 78, S, 4, 'rgba(0,0,0,0.3)');
  glass(10, 86, 160, 150, false); R(10, 86, 160, 150, 'rgba(255,240,210,0.08)'); for (let i = 0; i < 6; i++) R(20 + i * 25, 190 - (i % 3) * 12, 18, 46 + (i % 3) * 12, `hsla(${i * 60},40%,55%,0.6)`);
  R(186, 92, 60, 150, '#3a3a3a'); glass(192, 98, 48, 138, false); R(236, 160, 3, 20, '#c0c0c0'); G(10, 86, 160, 150, '#fff6e0'); G(192, 98, 48, 138, '#fff0d0'); R(0, 236, S, 20, '#8a8a8a');
  // 8 painted clapboard with a shuttered window
  cell(8); R(0, 0, S, S, '#ffffff'); for (let i = 0; i < S; i += 18) { R(0, i + 15, S, 3, 'rgba(0,0,0,0.16)'); R(0, i, S, 2, 'rgba(255,255,255,0.5)'); }
  R(62, 54, 132, 148, '#f6f6f6'); glass(74, 66, 108, 124); R(126, 66, 4, 124, '#f6f6f6'); R(74, 126, 108, 4, '#f6f6f6'); G(74, 66, 108, 124);
  for (const sx of [30, 196]) { R(sx, 54, 30, 148, '#2e3e4e'); for (let i = 0; i < 14; i++) R(sx + 3, 60 + i * 10, 24, 3, 'rgba(255,255,255,0.18)'); }
  // 9 dark reflective tower glazing, one floor of tall lights with a slim slab edge
  cell(9); { const g = x.createLinearGradient(ox, oy, ox + S * 0.6, oy + S); g.addColorStop(0, '#2c4a5c'); g.addColorStop(0.55, '#5f8296'); g.addColorStop(1, '#1d3442'); x.fillStyle = g; x.fillRect(ox, oy, S, S); }
  R(0, S - 14, S, 14, '#1a2228'); for (let i = 0; i < S; i += 64) R(i, 0, 4, S, '#22303a'); G(4, 0, 60, S - 14, '#fff2d8'); G(132, 0, 60, S - 14, '#ffe6c0');
  // 10 Mediterranean stucco: tall window with green louvred shutters, stone sill
  cell(10); R(0, 0, S, S, '#ffffff'); noise(1200, 0.04, 4); grime(0.16);
  R(82, 44, 92, 168, '#f0ead8'); glass(92, 54, 72, 150); R(126, 54, 4, 150, '#f0ead8'); G(92, 54, 72, 150);
  for (const sx of [42, 174]) { R(sx, 44, 40, 168, '#3e6a4a'); for (let i = 0; i < 20; i++) R(sx + 3, 48 + i * 8, 34, 3, 'rgba(0,0,0,0.25)'); }
  R(72, 210, 112, 10, '#e2dccb');
  // 11 Haussmann: dressed stone, tall French window with a wrought-iron balcony rail, string course
  cell(11); R(0, 0, S, S, '#ffffff'); for (let r = 0; r < 6; r++) R(0, r * 43 + 41, S, 2, 'rgba(0,0,0,0.1)'); noise(600, 0.03, 2);
  R(76, 22, 104, 14, '#e8e2d2'); glass(88, 36, 80, 190); R(126, 36, 4, 190, '#ece6d8'); R(88, 110, 80, 4, '#ece6d8'); G(88, 36, 80, 190, '#ffd8a0');
  R(70, 186, 116, 4, '#1c1c1c'); for (let i = 0; i < 16; i++) R(72 + i * 7, 190, 2, 36, '#1c1c1c'); R(68, 226, 120, 8, '#d8d2c2'); R(0, 0, S, 6, '#d8d2c2');
  // 12 lobby / entrance: glazed doors under a canopy, stone base
  cell(12); R(0, 0, S, S, '#ffffff'); R(0, 0, S, 40, '#d0ccc4'); R(20, 40, S - 40, 10, '#4a4e52'); glass(30, 64, S - 60, 172, false);
  for (let i = 0; i < 5; i++) R(30 + i * 49, 64, 4, 172, '#3a3e42'); R(100, 140, 3, 26, '#c0c0c0'); R(153, 140, 3, 26, '#c0c0c0'); G(30, 64, S - 60, 172, '#fff4dc'); R(0, 236, S, 20, '#9a968e');
  // 13 church / castle stone with a narrow lancet window
  cell(13); R(0, 0, S, S, '#ffffff'); for (let r = 0; r < 10; r++) for (let k = 0; k < 5; k++) R(k * 56 + (r % 2) * 28 + 2, r * 26 + 2, 52, 22, `rgba(0,0,0,${0.03 + Math.random() * 0.1})`);
  x.fillStyle = '#3a4250'; x.beginPath(); x.moveTo(ox + 112, oy + 200); x.lineTo(ox + 112, oy + 90); x.lineTo(ox + 128, oy + 60); x.lineTo(ox + 144, oy + 90); x.lineTo(ox + 144, oy + 200); x.fill(); G(112, 70, 32, 130, '#ffcc80'); grime(0.2);
  // 14 parking deck: open bays between slab edges, a car or two
  cell(14); R(0, 0, S, S, '#ffffff'); R(0, 50, S, 160, '#2a2c2e'); R(0, 196, S, 14, '#c8c8c8'); for (let i = 0; i < S; i += 128) R(i, 50, 14, 160, '#e0e0e0');
  if (Math.random() < 0.7) { R(40, 160, 60, 30, '#8a2a2a'); R(150, 162, 58, 28, '#b0b4b8'); } G(0, 50, S, 20, '#e8f0ff'); grime(0.15);
  // 15 blank wall with a pilaster and a little staining
  cell(15); R(0, 0, S, S, '#ffffff'); noise(900, 0.04, 3); R(0, 0, 18, S, 'rgba(0,0,0,0.06)'); R(0, 0, S, 12, 'rgba(0,0,0,0.08)'); grime(0.18);
  const mk = cv => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  atlas = mk(c); winAtlas = mk(e);
}
const bUni = { uWin: { value: null }, uNight: { value: 0 } };
const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
wallMat.onBeforeCompile = sh => {
  sh.uniforms.uWin = bUni.uWin; sh.uniforms.uNight = bUni.uNight;
  sh.vertexShader = 'attribute vec2 aoff; attribute float seed; varying vec2 vOff; varying float vSeed;\n' +
    sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vOff = aoff; vSeed = seed;');
  sh.fragmentShader = 'uniform sampler2D uWin; uniform float uNight; varying vec2 vOff; varying float vSeed;\n' + sh.fragmentShader
    .replace('#include <map_fragment>', `vec2 auv = vOff + (fract(vMapUv) * 0.94 + 0.03) * 0.25;
      vec2 gdx = dFdx(vMapUv) * 0.235, gdy = dFdy(vMapUv) * 0.235;
      diffuseColor *= textureGrad(map, auv, gdx, gdy);
      // per-building weathering: bays vary a little in tone
      float st = fract(sin(floor(vMapUv.x) * 91.7 + vSeed * 13.1) * 4375.5);
      diffuseColor.rgb *= 0.95 + 0.07 * st;`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float wr = fract(sin(dot(floor(vMapUv) + vec2(vSeed * 31.0, vSeed * 17.0), vec2(12.9898, 78.233))) * 43758.5453);
      totalEmissiveRadiance += textureGrad(uWin, auv, gdx, gdy).rgb * uNight * step(0.5, wr) * (0.55 + 0.45 * wr);`);
};
const roofMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
// roofs: rows of tiles / shingles on slopes (rows run along the eaves), gravel, membrane seams and staining on flat roofs
function roofTex(kind) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  x.fillStyle = '#c8c8c8'; x.fillRect(0, 0, S, S);
  if (kind === 'tile') {
    for (let r = 0; r < 8; r++) for (let k = 0; k < 8; k++) {
      const v = 170 + Math.random() * 60, ox = k * 32 + (r % 2) * 16, oy = r * 32;
      const g = x.createLinearGradient(0, oy, 0, oy + 32); g.addColorStop(0, `rgb(${v * 0.75},${v * 0.75},${v * 0.75})`); g.addColorStop(0.85, `rgb(${v},${v},${v})`); g.addColorStop(1, '#4a4a4a');
      x.fillStyle = g; for (const w of [0, -S]) { x.beginPath(); x.roundRect(ox + w + 1, oy, 30, 32, [0, 0, 10, 10]); x.fill(); }
    }
    for (let i = 0; i < 25; i++) { x.fillStyle = `rgba(60,70,40,${Math.random() * 0.25})`; x.beginPath(); x.arc(Math.random() * S, Math.random() * S, 4 + Math.random() * 14, 0, 7); x.fill(); }   // moss and lichen
  } else {
    for (let i = 0; i < 9000; i++) { const v = 120 + Math.random() * 135; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.random() * S, Math.random() * S, 2, 2); }
    x.fillStyle = 'rgba(0,0,0,0.25)'; for (let i = 0; i < S; i += 64) { x.fillRect(i, 0, 2, S); x.fillRect(0, i, S, 1); }
    for (let i = 0; i < 12; i++) { const g = x.createRadialGradient(0, 0, 0, 0, 0, 40); g.addColorStop(0, 'rgba(0,0,0,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.save(); x.translate(Math.random() * S, Math.random() * S); x.fillStyle = g; x.fillRect(-40, -40, 80, 80); x.restore(); }   // ponding stains
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
roofMat.onBeforeCompile = sh => {
  sh.uniforms.uTile = { value: roofTex('tile') }; sh.uniforms.uFlat = { value: roofTex('flat') };
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRP; varying vec3 vRN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRP = position; vRN = normal;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRP; varying vec3 vRN; uniform sampler2D uTile, uFlat;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 rn = normalize(vRN);
      if (abs(rn.y) > 0.97) diffuseColor.rgb *= 0.35 + 0.8 * texture2D(uFlat, vRP.xz * 0.06).r;
      else if (abs(rn.y) > 0.15) { vec2 ruv = abs(rn.x) > abs(rn.z) ? vec2(vRP.z, vRP.y / max(0.2, sqrt(1.0 - rn.y * rn.y))) : vec2(vRP.x, vRP.y / max(0.2, sqrt(1.0 - rn.y * rn.y)));
        diffuseColor.rgb *= 0.3 + 0.85 * texture2D(uTile, ruv * 0.42).r; }`);
};
roofMat.customProgramCacheKey = () => 'roof-tex';
let doorMat;
function makeDoorMat() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#c9ced3'; x.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 128; i += 8) { x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(i, 0, 2, 256); }
  x.fillStyle = '#5a646e'; x.fillRect(0, 0, 3, 256); x.fillStyle = '#2b3138'; x.fillRect(0, 0, 128, 10);
  x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(10, 40, 108, 18);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
}

const WALLS = { 0: ['#e8e2d4', '#ddd3bf', '#f0ece2', '#d9cbb0', '#c9c2b4', '#e2d9c9', '#cfc7b8', '#e9dfcc'], 1: ['#c8d3dd', '#b9c7d3', '#d2dbe2', '#aebdca'], 2: ['#b9bfc4', '#a9b3bb', '#c4c6c2', '#8f9aa3', '#b7aea0'], 3: ['#b46a52', '#a55a45', '#c07c62', '#9a5240', '#c9a184'],
  4: ['#d8cfb8', '#cfc4a8', '#e0d8c4', '#c4b89c'], 5: ['#b8b6b0', '#c4c2bb', '#a8a6a0', '#cfcbc0'], 6: ['#eeeae0', '#e4ddd0', '#d8dde0', '#f0e6d8'], 7: ['#d8d4cc', '#c8c0b4', '#e0dcd4'],
  8: ['#f2f0ea', '#d8e0e4', '#e8dcc0', '#c8d4c4', '#e4e0d4'], 9: ['#ffffff'], 10: ['#e8c890', '#e0a870', '#f0dcb0', '#d89a68', '#e8d0a8', '#c87850'], 11: ['#e6dcc4', '#ece4d0', '#ddd2b8'],
  12: ['#d8d4cc', '#e0dcd4', '#c8c4bc'], 13: ['#c8bea8', '#b8b0a0', '#d4cab4', '#a8a090'], 14: ['#c4c4c0', '#b8b8b4'], 15: ['#d0ccc4', '#c4beb4', '#dcd8d0'] };
// facade from the building:material tag where the map has it
const MATERIAL_STYLE = { brick: 3, glass: 1, concrete: 5, reinforced_concrete: 5, stone: 4, sandstone: 4, limestone: 4, granite: 4, marble: 4, wood: 8, timber_framing: 8, metal: 2, steel: 2, plaster: 0, stucco: 10, render: 0 };
const ROOFS_FLAT = ['#6d6c69', '#5c5b59', '#7c7a76', '#8a8883', '#61656a'];
const ROOFS_PITCH = ['#8d4a3a', '#7a3f33', '#5a5d62', '#4a4d52', '#9a5a42', '#6e5a4c'];
const HOUSE = /^(house|detached|semidetached_house|bungalow|terrace|residential|farm|cabin|hut|shed|garage|villa|static_caravan)$/;
function bldHeight(t, r) {
  if (t.height) { const h = parseFloat(t.height); if (h > 0) return h; }
  if (t['building:levels']) { const l = parseFloat(t['building:levels']); if (l > 0) return l * 3.1 + 1.2; }
  const b = t.building;
  // no height in the data: a typical value for the building type and footprint (r = footprint area in m², not random)
  const a = r || 150;
  if (b === 'house' || b === 'detached' || b === 'semidetached_house' || b === 'bungalow' || b === 'terrace') return b === 'bungalow' ? 4.5 : a > 160 ? 7.5 : 6.5;
  if (b === 'garage' || b === 'shed' || b === 'garages' || b === 'roof' || b === 'hut' || b === 'carport') return 3;
  if (b === 'apartments' || b === 'residential') return a > 1500 ? 18 : a > 500 ? 13 : 9;
  if (b === 'commercial' || b === 'office' || b === 'retail' || b === 'hotel') return a > 3000 ? 14 : a > 800 ? 11 : 8;
  if (b === 'industrial' || b === 'warehouse') return a > 5000 ? 12 : 9;
  if (b === 'hangar' || t.aeroway === 'hangar') return a > 4000 ? 20 : 14;
  if (b === 'church' || b === 'cathedral') return a > 1500 ? 26 : 16;
  if (b === 'school' || b === 'university' || b === 'hospital' || b === 'civic' || b === 'public') return a > 3000 ? 14 : 10;
  return a < 60 ? 3.5 : a < 250 ? 6 : a < 1200 ? 9 : 12;
}
// facade style from the tags, the height and where in the world the building is (r: a stable 0..1 per building)
function styleOf(t, h, r, lat = 45, lon = 0) {
  const b = t.building || t['building:part'] || '', mat = MATERIAL_STYLE[(t['building:material'] || t['building:facade:material'] || '').toLowerCase()];
  if (b === 'hangar' || t.aeroway === 'hangar' || /industrial|warehouse|manufacture|garage$|garages|shed|service|storage_tank|hangar|farm_auxiliary|barn/.test(b)) return mat === 3 ? 3 : 2;
  if (b === 'parking' || t.amenity === 'parking') return 14;
  if (mat !== undefined) return mat === 1 && h > 60 ? 9 : mat;
  if (/church|cathedral|chapel|mosque|temple|synagogue|shrine|castle/.test(b) || t.amenity === 'place_of_worship') return 13;
  const eu = lat > 35 && lat < 62 && lon > -11 && lon < 32, med = eu && lat < 45.5, paris = lat > 48.6 && lat < 49.1 && lon > 2 && lon < 2.7;
  const americas = lon < -30, older = t.historic || /palace|museum|government|civic|public|townhall|courthouse/.test(b);
  if (older) return med ? 10 : eu ? 4 : 4;
  if (h > 60) return r < 0.65 ? 9 : 1;
  if (/office|commercial|retail|bank/.test(b) && h > 14) return r < 0.5 ? 1 : r < 0.8 ? 5 : 9;
  if (/school|university|college|hospital|kindergarten/.test(b)) return americas ? (r < 0.5 ? 3 : 5) : (r < 0.6 ? 5 : 3);
  if (/house|detached|semidetached_house|bungalow|terrace|villa|cabin|farm$/.test(b)) return americas || lat < -10 ? (r < 0.65 ? 8 : 3) : med ? 10 : r < 0.55 ? 0 : 3;
  if (paris && h > 12 && h < 40) return 11;
  if (/apartments|residential|dormitory/.test(b) || (b === 'yes' && h > 12)) return med ? (h > 22 ? 6 : 10) : eu ? (h > 25 ? 6 : r < 0.4 ? 0 : r < 0.75 ? 3 : 11) : (h > 30 ? 6 : r < 0.5 ? 3 : 5);
  if (/retail|commercial|supermarket|kiosk/.test(b)) return 7;
  if (r < 0.15) return 3;
  return med ? 10 : 0;
}
// a ground floor of shops or a lobby under the upper floors
function groundOf(t, style, h, r) {
  const b = t.building || '';
  if (h < 7 || style === 2 || style === 13 || style === 14 || style === 8) return -1;
  if (t.shop || t.amenity === 'restaurant' || t.amenity === 'cafe' || t.amenity === 'bank' || /retail|commercial|mixed|kiosk/.test(b) || t['building:use'] === 'retail') return 7;
  if (/office/.test(b) || style === 1 || style === 9) return 12;
  if (/apartments|residential|yes/.test(b) && h > 12) return (r < 0.55 || style === 11 || style === 10) ? 7 : 12;
  return -1;
}

// ---------------- polygon helpers ----------------
function area2(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a; }
function inPoly(x, z, p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { if (((p[i][1] > z) !== (p[j][1] > z)) && (x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0])) c = !c; } return c; }
function obb(p) { // minimum-area rectangle over edge directions
  let best = null;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length], dx = q[0] - p[i][0], dz = q[1] - p[i][1], L = Math.hypot(dx, dz); if (L < 0.5) continue;
    const ux = dx / L, uz = dz / L;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const s of p) { const a = s[0] * ux + s[1] * uz, b = -s[0] * uz + s[1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const ar = (a1 - a0) * (b1 - b0);
    if (!best || ar < best.ar) best = { ar, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  if (b1 - b0 > a1 - a0) { [ux, uz] = [-uz, ux]; [a0, a1, b0, b1] = [b0, b1, -a1, -a0]; } // u = long axis
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  return { ux, uz, L: a1 - a0, W: b1 - b0, cx: ca * ux - cb * uz, cz: ca * uz + cb * ux, ar: best.ar };
}

// geometry accumulators
class Acc {
  constructor(uv) { this.p = []; this.n = []; this.c = []; if (uv) { this.u = []; this.o = []; this.s = []; } }
  tri(a, b, c, col, ref, uva, uvb, uvc, off, seed) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (ref && nx * ref[0] + ny * ref[1] + nz * ref[2] < 0) { [b, c] = [c, b]; [uvb, uvc] = [uvc, uvb]; nx = -nx; ny = -ny; nz = -nz; }
    this.p.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) { this.n.push(nx, ny, nz); this.c.push(col.r, col.g, col.b); }
    if (this.u) { this.u.push(...uva, ...uvb, ...uvc); for (let k = 0; k < 3; k++) { this.o.push(off[0], off[1]); this.s.push(seed); } }
  }
  get count() { return this.p.length / 3; }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.u) { g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('aoff', new THREE.Float32BufferAttribute(this.o, 2)); g.setAttribute('seed', new THREE.Float32BufferAttribute(this.s, 1)); }
    g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); return m;
  }
}
const col = new THREE.Color(), col2 = new THREE.Color();

// wall quad from a to b (x,z), y0..y1, with outward normal o
function wallQuad(W, a, b, y0, y1, o, bay, floor, style, seed, c, vb = y0) {   // vb: the height where a floor starts (v = 0)
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.3 || y1 - y0 < 0.05) return;
  const u1 = Math.max(1, Math.round(len / bay)), v0 = (y0 - vb) / floor, v1 = vb === y0 ? Math.max(0.5, (y1 - y0) / floor) : (y1 - vb) / floor;
  const off = STYLE_OFF[style], ref = [o[0], 0, o[1]];
  W.tri([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], c, ref, [0, v0], [u1, v0], [u1, v1], off, seed);
  W.tri([a[0], y0, a[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], c, ref, [0, v0], [u1, v1], [0, v1], off, seed);
}

// ---------------- buildings ----------------
function addBuilding(t, el, pts, tg, Wl, Rf, Dr, ctx) {
  if (area2(pts) > 0) pts.reverse(); // clockwise in x,z → outward normal (-dz, dx)
  let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= pts.length; cz /= pts.length;
  let rad = 0; for (const p of pts) rad = Math.max(rad, Math.hypot(p[0] - cx, p[1] - cz));
  if (rad > 450 || rad < 1.2) return;
  const r = hash(el.id), hangar = tg.building === 'hangar' || tg.aeroway === 'hangar';
  let h = Math.min(600, bldHeight(tg, Math.abs(area2(pts)) / 2));
  const g = ctx.geo(cx, cz), base = heightAt(g.lat, g.lon);
  const minH = parseFloat(tg.min_height) || (parseFloat(tg['building:min_level']) || 0) * 3.1;
  if (tg['building:levels'] && tg['building:min_level'] && !tg.height) h += minH; // levels count from the ground
  const style = styleOf(tg, h, hash(el.id + 's'), g.lat, g.lon);
  const areaM = Math.abs(area2(pts)) / 2, ob = pts.length <= 12 ? obb(pts) : null;
  const rect = ob && areaM / ob.ar > 0.84;
  // roof shape
  let shape = tg['roof:shape'] || '';
  if (!shape) {
    if (hangar && rect) shape = 'round';
    else if (HOUSE.test(tg.building || '') && rect && areaM < 450 && h < 14) shape = (ob.L / ob.W > 1.35) ? 'gabled' : 'hipped';
    else if (HOUSE.test(tg.building || '') && areaM < 250 && pts.length <= 8) shape = 'pyramidal';
    else shape = 'flat';
  }
  if (shape === 'dome' || shape === 'onion' || shape === 'cone') shape = 'pyramidal';
  if (shape === 'skillion') shape = 'flat'; else if (/gambrel|mansard|half-hipped|saltbox/.test(shape)) shape = 'hipped';
  if ((shape === 'gabled' || shape === 'hipped' || shape === 'round') && !ob) shape = pts.length <= 16 ? 'pyramidal' : 'flat';
  if (shape !== 'flat' && shape !== 'pyramidal' && shape !== 'gabled' && shape !== 'hipped' && shape !== 'round') shape = 'flat';
  const obW = ob ? ob.W : rad * 1.4;
  const roofH = shape === 'flat' ? 0 : parseFloat(tg['roof:height']) || (parseFloat(tg['roof:levels']) > 0 ? parseFloat(tg['roof:levels']) * 2.8 : 0) || Math.min(shape === 'round' ? obW * 0.22 : 5, obW * (shape === 'round' ? 0.22 : tg['roof:shape'] === 'dome' ? 0.5 : 0.38));
  // height tag is the top of the roof; levels count only the walls (roof:levels sit on top)
  const eave = (tg.height && shape !== 'flat') ? Math.max(2.5, h - roofH) : h;
  const y0 = minH > 0 ? base + minH : base - 2, y1 = base + eave, top = y1 + roofH;
  const palette = WALLS[style];
  const bc = tg['building:colour'];
  col.set(bc && /^#?[0-9a-f]{6}$/i.test(bc) ? (bc[0] === '#' ? bc : '#' + bc) : palette[Math.floor(hash(el.id + 'w') * palette.length)]);
  const wallCol = col.clone();
  const BAY = { 1: 3.2, 2: 7, 5: 6, 9: 3.0, 11: 3.8, 13: 5, 14: 6, 15: 8 }, FLOOR = { 1: 3.8, 4: 3.6, 5: 3.6, 9: 3.7, 11: 3.4, 13: 6, 14: 3.0, 15: 4 };
  const bay = BAY[style] || 3.6, floor = style === 2 ? Math.max(4, eave) : (FLOOR[style] || 3.1);
  const seed = r;
  const ws = Wl.count, rs = Rf.count;
  // ground floor: shopfronts or a lobby (only from street level, not for parts raised on min_height)
  const gf = minH > 0 ? -1 : groundOf(tg, style, eave, hash(el.id + 'g')), gfTop = base + 4.2;
  const gfCol = gf === 7 ? wallCol.clone().lerp(new THREE.Color('#ffffff'), 0.4) : wallCol;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, o = [-dz / L, dx / L];
    if (gf >= 0 && L > 4) { wallQuad(Wl, a, b, y0, gfTop, o, gf === 7 ? 5.5 : 6, 4.2, gf, seed, gfCol, base); wallQuad(Wl, a, b, gfTop, y1, o, bay, floor, style, seed, wallCol, gfTop); }
    else wallQuad(Wl, a, b, y0, y1, o, L < 4 && style !== 2 ? Math.max(bay, L) : bay, floor, style, seed, wallCol, style === 2 ? y0 : base);
  }
  const up = [0, 1, 0];
  const roofCol = col2.set(shape === 'flat' ? ROOFS_FLAT[Math.floor(hash(el.id + 'r') * ROOFS_FLAT.length)] : ROOFS_PITCH[Math.floor(hash(el.id + 'r') * ROOFS_PITCH.length)]).clone();
  if (tg['roof:colour'] && /^#?[0-9a-f]{6}$/i.test(tg['roof:colour'])) roofCol.set(tg['roof:colour'][0] === '#' ? tg['roof:colour'] : '#' + tg['roof:colour']);
  if (shape === 'flat') {
    const v2 = pts.map(p => new THREE.Vector2(p[0], p[1]));
    let tris = []; try { tris = THREE.ShapeUtils.triangulateShape(v2, []); } catch (e) { tris = []; }
    for (const tr of tris) Rf.tri([pts[tr[0]][0], y1, pts[tr[0]][1]], [pts[tr[1]][0], y1, pts[tr[1]][1]], [pts[tr[2]][0], y1, pts[tr[2]][1]], roofCol, up);
    // parapet and rooftop plant on bigger buildings
    if (eave > 7 && style !== 2) {
      const pc = wallCol.clone().multiplyScalar(0.82);
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, o = [-dz / L, 0, dx / L];
        Rf.tri([a[0], y1, a[1]], [b[0], y1, b[1]], [b[0], y1 + 0.9, b[1]], pc, o); Rf.tri([a[0], y1, a[1]], [b[0], y1 + 0.9, b[1]], [a[0], y1 + 0.9, a[1]], pc, o);
      }
    }
    if (eave > 12 && areaM > 350 && style !== 13 && style !== 2 && !tg['building:part']) {   // lift / stair overruns and air-handling units on big flat roofs
      const n = Math.min(5, Math.floor(areaM / 600) + 1), hc = new THREE.Color(hash(el.id + 'hc') < 0.5 ? '#9da3a8' : '#b8b2a6');
      let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9; for (const p of pts) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); minz = Math.min(minz, p[1]); maxz = Math.max(maxz, p[1]); }
      for (let i = 0, tries = 0; i < n && tries < 20; tries++) {
        const x = minx + hash(el.id + 'x' + tries) * (maxx - minx), z = minz + hash(el.id + 'z' + tries) * (maxz - minz); if (!inPoly(x, z, pts)) continue;
        const s = 2 + hash(el.id + 's' + tries) * 3, hh = 1.2 + hash(el.id + 'h' + tries) * 1.8; boxInto(Rf, x, y1, z, s, hh, s * 0.7, hc); i++;
      }
    }
  } else {
    const { ux, uz, L, W, cx: ox, cz: oz } = ob || { ux: 1, uz: 0, L: 1, W: 1, cx, cz }, o = 0.35;
    const P = (a, b, y) => [ox + a * ux - b * uz, y, oz + a * uz + b * ux];
    const hl = L / 2 + o, hw = W / 2 + o;
    if (shape === 'gabled' || shape === 'hipped') {
      const ins = shape === 'hipped' ? Math.min(W / 2, L / 2 - 0.5) : 0;
      const A = P(-hl, -hw, y1), B = P(hl, -hw, y1), C = P(hl, hw, y1), D = P(-hl, hw, y1), R1 = P(-L / 2 + ins, 0, top), R2 = P(L / 2 - ins, 0, top);
      const sN = [-uz * -1 * -1, 0.6, 0], dn = (v) => v; // refs computed per face below
      const nrm = (a, b) => [-(b * -uz) * 0 + 0, 1, 0]; // upward-biased refs are enough for sloped faces
      const sideA = [uz * 1, 0.8, -ux * 1], sideB = [-uz, 0.8, ux];
      Rf.tri(A, B, R2, roofCol, [-(-uz), 0.8, -ux].map((v, i) => i === 0 ? uz : v)); Rf.tri(A, R2, R1, roofCol, [uz, 0.8, -ux]);
      Rf.tri(C, D, R1, roofCol, [-uz, 0.8, ux]); Rf.tri(C, R1, R2, roofCol, [-uz, 0.8, ux]);
      if (shape === 'hipped') { Rf.tri(D, A, R1, roofCol, [-ux, 0.8, -uz]); Rf.tri(B, C, R2, roofCol, [ux, 0.8, uz]); }
      else { // gable ends in wall colour
        const ge = wallCol.clone().multiplyScalar(0.95);
        Rf.tri(P(-L / 2, -W / 2, y1), P(-L / 2, W / 2, y1), P(-L / 2, 0, top), ge, [-ux, 0, -uz]);
        Rf.tri(P(L / 2, -W / 2, y1), P(L / 2, W / 2, y1), P(L / 2, 0, top), ge, [ux, 0, uz]);
      }
      void sN; void dn; void nrm; void sideA; void sideB;
    } else if (shape === 'pyramidal') {
      const apex = [cx, top, cz];
      for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; Rf.tri([a[0], y1, a[1]], [b[0], y1, b[1]], apex, roofCol, [(a[0] + b[0]) / 2 - cx, 1, (a[1] + b[1]) / 2 - cz]); }
    } else { // round: barrel vault across the short side, extruded along the long axis (hangars)
      const seg = 10, rc = col2.set('#aab2b8').clone();
      for (let i = 0; i < seg; i++) {
        const t0 = i / seg, t1 = (i + 1) / seg, b0 = -hw + 2 * hw * t0, b1 = -hw + 2 * hw * t1;
        const yA = y1 + roofH * Math.sin(Math.PI * t0), yB = y1 + roofH * Math.sin(Math.PI * t1);
        const n = [-(Math.cos(Math.PI * (t0 + t1) / 2)) * -uz * 0 + 0, 1, 0];
        const q = [P(-hl, b0, yA), P(hl, b0, yA), P(hl, b1, yB), P(-hl, b1, yB)];
        const bn = Math.cos(Math.PI * (t0 + t1) / 2); const ref = [-uz * -bn * -1, Math.sin(Math.PI * (t0 + t1) / 2) + 0.2, ux * -bn * -1];
        Rf.tri(q[0], q[1], q[2], rc, ref); Rf.tri(q[0], q[2], q[3], rc, ref); void n;
        // arched end walls
        for (const e of [-1, 1]) Rf.tri(P(e * L / 2, b0, y1), P(e * L / 2, b1, y1), P(e * L / 2, (b0 + b1) / 2, (yA + yB) / 2), wallCol, [e * ux, 0, e * uz]),
          Rf.tri(P(e * L / 2, b0, y1), P(e * L / 2, (b0 + b1) / 2, (yA + yB) / 2), P(e * L / 2, b0, yA), wallCol, [e * ux, 0, e * uz]),
          Rf.tri(P(e * L / 2, b1, y1), P(e * L / 2, b1, yB), P(e * L / 2, (b0 + b1) / 2, (yA + yB) / 2), wallCol, [e * ux, 0, e * uz]);
      }
    }
    if (hangar && ob) hangarDoor(Dr, ob, base, y1, ctx);
  }
  t.blds.push({ x: cx, z: cz, r: rad, top, base, pts, ws, wn: Wl.count - ws, rs, rn: Rf.count - rs, alive: true, col: wallCol, hangar });
}
function boxInto(A, x, y, z, w, h, d, c) {
  const X0 = x - w / 2, X1 = x + w / 2, Z0 = z - d / 2, Z1 = z + d / 2, Y1 = y + h;
  const q = (a, b, cc, dd, n) => { A.tri(a, b, cc, c, n); A.tri(a, cc, dd, c, n); };
  q([X0, Y1, Z0], [X1, Y1, Z0], [X1, Y1, Z1], [X0, Y1, Z1], [0, 1, 0]);
  q([X0, y, Z0], [X1, y, Z0], [X1, Y1, Z0], [X0, Y1, Z0], [0, 0, -1]); q([X0, y, Z1], [X1, y, Z1], [X1, Y1, Z1], [X0, Y1, Z1], [0, 0, 1]);
  q([X0, y, Z0], [X0, y, Z1], [X0, Y1, Z1], [X0, Y1, Z0], [-1, 0, 0]); q([X1, y, Z0], [X1, y, Z1], [X1, Y1, Z1], [X1, Y1, Z0], [1, 0, 0]);
}
// hangar door on the long side that faces the nearest runway
function hangarDoor(Dr, ob, base, y1, ctx) {
  const { ux, uz, L, W, cx, cz } = ob;
  let side = 1;
  const g = ctx.geo(cx, cz), rws = runwaysNear(g.lat, g.lon);
  if (rws.length) {
    let best = null, bd = 1e9;
    for (const rw of rws) { const p = ctx.local((rw.lat1 + rw.lat2) / 2, (rw.lon1 + rw.lon2) / 2), d = Math.hypot(p[0] - cx, p[1] - cz); if (d < bd) { bd = d; best = p; } }
    if (best) side = ((best[0] - cx) * -uz + (best[1] - cz) * ux) >= 0 ? 1 : -1;
  }
  const b = side * (W / 2 + 0.15), dl = L * 0.86, dh = Math.min(y1 - base - 0.5, Math.max(6, (y1 - base) * 0.82));
  const P = (a, y) => [cx + a * ux - b * uz, y, cz + a * uz + b * ux];
  const A = P(-dl / 2, base), B = P(dl / 2, base), C = P(dl / 2, base + dh), D = P(-dl / 2, base + dh);
  const rep = dl / 10;
  Dr.p.push(...A, ...B, ...C, ...A, ...C, ...D);
  const nx = -uz * side, nz = ux * side; for (let k = 0; k < 6; k++) Dr.n.push(nx, 0, nz);
  Dr.uv.push(0, 0, rep, 0, rep, 1, 0, 0, rep, 1, 0, 1);
}

// ---------------- trees ----------------
let treeGeo;
function treeGeometries() {
  if (treeGeo) return treeGeo;
  const vc = (g, c) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 3), cc = new THREE.Color(c); for (let i = 0; i < n; i++) { a[i * 3] = cc.r; a[i * 3 + 1] = cc.g; a[i * 3 + 2] = cc.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.attributes.uv) g.deleteAttribute('uv'); return g; };
  const trunk = (r, h) => vc(new THREE.CylinderGeometry(r * 0.7, r, h, 6).translate(0, h / 2, 0), '#5a4330');
  const con = [trunk(0.035, 0.3)];
  [[0.3, 0.42, 0.22], [0.24, 0.36, 0.45], [0.16, 0.32, 0.68]].forEach(([r, h, y]) => con.push(vc(new THREE.ConeGeometry(r, h, 8).translate(0, y + h / 2 - 0.08, 0), '#2f5a33')));
  const crown = new THREE.IcosahedronGeometry(0.34, 1); const p = crown.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 0.85 + Math.sin(i * 12.9898) * 0.15; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k); }
  const brd = [trunk(0.045, 0.45), vc(crown.translate(0, 0.64, 0), '#4b7a36'), vc(new THREE.IcosahedronGeometry(0.2, 0).translate(0.16, 0.52, 0.08), '#557f3a')];
  treeGeo = [mergeGeometries(con), mergeGeometries(brd)];
  for (const g of treeGeo) g.computeVertexNormals();
  return treeGeo;
}
const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
let treesOn = true;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _ax = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function scatterTrees(t, els, ctx) {
  const list = [], cap = 2400;
  const blds = t.blds, cell = 24, grid = new Map();
  for (const b of blds) { const r = b.r + 3; for (let x = Math.floor((b.x - r) / cell); x <= Math.floor((b.x + r) / cell); x++) for (let z = Math.floor((b.z - r) / cell); z <= Math.floor((b.z + r) / cell); z++) { const k = x + ',' + z; (grid.get(k) || grid.set(k, []).get(k)).push(b); } }
  const blocked = (x, z) => { const a = grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)); if (!a) return false; for (const b of a) if (Math.hypot(x - b.x, z - b.z) < b.r + 2.5) return true; return false; };
  const half = { w: (t.e - t.w) * MPD * Math.cos(t.clat * D2R) / 2, h: (t.n - t.s) * MPD / 2 };
  const add = (x, z, kind, h) => {
    if (list.length >= cap || Math.abs(x) > half.w || Math.abs(z) > half.h || blocked(x, z)) return;
    const g = ctx.geo(x, z), gi = groundInfo(g.lat, g.lon);
    if (gi.rw || gi.water || gi.raw < 0.3) return;
    list.push({ x, z, y: gi.h - 0.3, h, kind, alive: true, r: h * 0.28 });
  };
  for (const el of els) {
    const tg = el.tags || {};
    if (el.type === 'node' && tg.natural === 'tree') { const p = ctx.local(el.lat, el.lon); add(p[0], p[1], hash(el.id) < 0.25 ? 0 : 1, 7 + hash(el.id + 'h') * 9); continue; }
    if (el.type !== 'way' || !el.geometry) continue;
    const forest = tg.landuse === 'forest' || tg.natural === 'wood', park = tg.leisure === 'park' || tg.leisure === 'garden', res = tg.landuse === 'residential', scrub = tg.natural === 'scrub';
    if (tg.natural === 'tree_row') {
      const g = el.geometry.map(n => ctx.local(n.lat, n.lon));
      for (let i = 0; i + 1 < g.length; i++) { const L = Math.hypot(g[i + 1][0] - g[i][0], g[i + 1][1] - g[i][1]); for (let s = 0; s < L; s += 9) { const f = s / L; add(g[i][0] + (g[i + 1][0] - g[i][0]) * f, g[i][1] + (g[i + 1][1] - g[i][1]) * f, 1, 8 + hash(el.id + s) * 6); } }
      continue;
    }
    if (!(forest || park || res || scrub) || el.geometry.length < 4) continue;
    const poly = el.geometry.map(n => ctx.local(n.lat, n.lon));
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9; for (const p of poly) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); minz = Math.min(minz, p[1]); maxz = Math.max(maxz, p[1]); }
    minx = Math.max(minx, -half.w); maxx = Math.min(maxx, half.w); minz = Math.max(minz, -half.h); maxz = Math.min(maxz, half.h);
    if (maxx <= minx || maxz <= minz) continue;
    const per = forest ? 110 : park ? 380 : scrub ? 500 : 1100, area = (maxx - minx) * (maxz - minz);
    const n = Math.min(cap - list.length, Math.floor(area / per)), conifer = tg.leaf_type === 'needleleaved' ? 0.9 : tg.leaf_type === 'broadleaved' ? 0.05 : forest ? 0.4 : 0.15;
    let rnd = hash(el.id) * 1e6;
    const R = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
    for (let i = 0; i < n; i++) {
      const x = minx + R() * (maxx - minx), z = minz + R() * (maxz - minz);
      if (!inPoly(x, z, poly)) continue;
      const k = R() < conifer ? 0 : 1, h = scrub ? 2 + R() * 2 : (forest ? 11 : 7) + R() * (forest ? 12 : 8);
      add(x, z, k, h);
    }
  }
  t.trees = list;
  if (!list.length) return;
  const [cg, bg] = treeGeometries();
  t.treeMesh = [0, 1].map(kind => {
    const these = list.filter(q => q.kind === kind); if (!these.length) return null;
    const m = new THREE.InstancedMesh(kind ? bg : cg, treeMat, these.length);
    these.forEach((q, i) => {
      q.idx = i; q.mesh = m;
      const s = q.h, rot = hash(q.x * 7 + q.z) * 6.28;
      _q.setFromAxisAngle(_up, rot); _m.compose(_v.set(q.x, q.y, q.z), _q, _s.set(s * (0.85 + hash(q.z) * 0.3), s, s * (0.85 + hash(q.x) * 0.3)));
      m.setMatrixAt(i, _m);
      const tint = 0.78 + hash(q.x + q.z * 3) * 0.4; m.setColorAt(i, col.setRGB(tint * (0.9 + hash(q.x) * 0.2), tint, tint * (0.85 + hash(q.z) * 0.2)));
      q.rot = rot;
    });
    m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); t.group.add(m); return m;
  }).filter(Boolean);
}

// ---------------- tiles ----------------
async function fetchOSM(t) {
  const bb = `${t.s},${t.w},${t.n},${t.e}`;
  const q = `[out:json][timeout:40];(way["building"](${bb});way["building:part"](${bb});relation["building"](${bb});relation["building:part"](${bb});way["aeroway"="hangar"](${bb});nwr["amenity"="fuel"](${bb});way["railway"~"^(rail|light_rail|tram)$"]["tunnel"!="yes"]["service"!~"."](${bb});way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link)$"](${bb}););out geom qt;` +
    `(way["landuse"~"^(forest|residential)$"](${bb});way["natural"~"^(wood|tree_row|scrub)$"](${bb});way["leisure"~"^(park|garden)$"](${bb});node["natural"="tree"](${bb}););out geom qt;`;
  // cached responses make revisited areas appear instantly and spare the public servers
  const key = 'https://osm-cache.local/v5?' + encodeURIComponent(bb);
  let cache = null;
  try { cache = await caches.open('fs-osm'); const hit = await cache.match(key); if (hit) return hit.json(); } catch (e) { cache = null; }
  const url = OVERPASS[osmFail % OVERPASS.length];
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 50000);
  let r;
  try { r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ac.signal }); }
  finally { clearTimeout(to); }
  if (!r.ok) { const e = new Error('overpass ' + r.status); e.status = r.status; throw e; }
  const txt = await r.text();
  const js = JSON.parse(txt); // throws on an error page: never cache that
  if (!js || !Array.isArray(js.elements) || (js.remark && /runtime error|timed out/i.test(js.remark))) { const e = new Error('overpass bad reply'); e.status = 502; throw e; }
  if (cache) cache.put(key, new Response(txt, { headers: { 'Content-Type': 'application/json' } })).catch(() => {});
  return js;
}
// One Overpass query with mirror failover and a response cache (used for airport layouts).
export async function overpassQuery(q, key, timeout = 30000, deadline = Date.now() + 60000, sig = null) {
  const ck = 'https://osm-cache.local/q1?' + encodeURIComponent(key);
  let cache = null;
  try { cache = await caches.open('fs-osm'); const hit = await cache.match(ck); if (hit) return hit.json(); } catch (e) { cache = null; }
  let err = new Error('overpass unavailable');
  for (let i = 0; i < OVERPASS.length && Date.now() < deadline; i++) {
    if (sig && sig.aborted) throw new Error('cancelled');
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), Math.min(timeout, Math.max(1000, deadline - Date.now())));
    if (sig) sig.addEventListener('abort', () => ac.abort(), { once: true });
    try {
      const r = await fetch(OVERPASS[(osmFail + i) % OVERPASS.length], { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ac.signal });
      if (!r.ok) throw new Error('overpass ' + r.status);
      const txt = await r.text(), js = JSON.parse(txt);
      if (!js || !Array.isArray(js.elements) || (js.remark && /runtime error|timed out/i.test(js.remark))) throw new Error('overpass bad reply');
      if (cache) cache.put(ck, new Response(txt, { headers: { 'Content-Type': 'application/json' } })).catch(() => {});
      return js;
    } catch (e) { err = e; } finally { clearTimeout(to); }
  }
  throw err;
}
async function loadBTile(t) {
  t.st = 1; osmActive++;
  try {
    await loadElev(12, Math.floor(lon2tx(t.clon, 12)), Math.floor(lat2ty(t.clat, 12)), 0);
    const js = await fetchOSM(t);
    if (t.st === -1) return;
    buildBTile(t, js.elements || []);
    t.st = 2;
  } catch (e) { if (t.st !== -1) t.st = 0; osmFail++; osmNext = performance.now() + (e.status === 429 ? 15000 : 4000) + Math.random() * 3000; }
  finally { osmActive--; }
}
function tileCtx(t) {
  const cs = Math.cos(t.clat * D2R);
  return { local: (la, lo) => [wrapLon(lo - t.clon) * MPD * cs, -(la - t.clat) * MPD], geo: (x, z) => ({ lat: t.clat - z / MPD, lon: t.clon + x / (MPD * cs) }) };
}
function buildBTile(t, els) {
  if (!atlas) { makeAtlas(); wallMat.map = atlas; bUni.uWin.value = winAtlas; wallMat.needsUpdate = true; doorMat = makeDoorMat(); }
  const ctx = tileCtx(t);
  const Wl = new Acc(true), Rf = new Acc(false), Dr = { p: [], n: [], uv: [] };
  t.blds = []; t.roads = []; t.rails = []; t.fuel = []; t.group = new THREE.Group();
  for (const el of els) { // petrol stations (nodes, or the centre of the forecourt outline)
    const tg = el.tags; if (!tg || tg.amenity !== 'fuel') continue;
    let la = el.lat, lo = el.lon;
    if (la == null && el.geometry && el.geometry.length) { la = 0; lo = 0; for (const n of el.geometry) { la += n.lat; lo += n.lon; } la /= el.geometry.length; lo /= el.geometry.length; }
    if (la == null && el.bounds) { la = (el.bounds.minlat + el.bounds.maxlat) / 2; lo = (el.bounds.minlon + el.bounds.maxlon) / 2; }
    if (la == null || la > t.n || la <= t.s || lo < t.w || lo >= t.e) continue;
    const p = ctx.local(la, lo); t.fuel.push({ x: p[0], z: p[1], name: tg.name || tg.brand || '' });
  }
  const seen = new Set();
  const owned = g => { const c0 = g[0]; return !(c0.lat > t.n || c0.lat <= t.s || c0.lon < t.w || c0.lon >= t.e); }; // a building belongs to the tile holding its first node
  const ringPts = g => { const pts = []; for (let i = 0; i < g.length - 1; i++) pts.push(ctx.local(g[i].lat, g[i].lon)); return pts; };
  // Multipolygon relations: join the outer member ways into closed rings.
  const rings = rel => {
    const segs = (rel.members || []).filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry && m.geometry.length > 1).map(m => m.geometry.slice());
    const out = [], same = (a, b) => Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lon - b.lon) < 1e-9;
    while (segs.length) {
      let ring = segs.shift(), guard = 0;
      while (!same(ring[0], ring[ring.length - 1]) && guard++ < 400) {
        const end = ring[ring.length - 1], i = segs.findIndex(s => same(s[0], end) || same(s[s.length - 1], end));
        if (i < 0) break;
        const s = segs.splice(i, 1)[0]; ring = ring.concat(same(s[0], end) ? s.slice(1) : s.reverse().slice(1));
      }
      if (ring.length >= 4 && same(ring[0], ring[ring.length - 1])) out.push(ring);
    }
    return out;
  };
  // Collect every footprint first: building outlines, building:part pieces (the real 3D shape of complex buildings)
  const outlines = [], parts = [];
  for (const el of els) {
    if (!el.tags || seen.has(el.type + el.id)) continue;
    const tg = el.tags; if (!(tg.building || tg['building:part'] || tg.aeroway === 'hangar')) continue;
    seen.add(el.type + el.id);
    const geoms = el.type === 'way' ? (el.geometry && el.geometry.length >= 4 ? [el.geometry] : []) : el.type === 'relation' ? rings(el) : [];
    geoms.forEach((g, k) => {
      if (!owned(g)) return;
      const pts = ringPts(g); if (pts.length < 3) return;
      const rec = { el: k ? { id: el.id + '_' + k } : el, pts, tg };
      if (tg['building:part'] && tg['building:part'] !== 'no') parts.push(rec);
      else if (tg.building !== 'no' || tg.aeroway === 'hangar') outlines.push(rec);
    });
  }
  // An outline that has parts inside it is drawn by its parts only (otherwise it would hide them in a box)
  const pc = parts.map(p => { let x = 0, z = 0; for (const q of p.pts) { x += q[0]; z += q[1]; } return [x / p.pts.length, z / p.pts.length]; });
  // a famous landmark modelled in landmarks.js replaces whatever OSM has at its spot
  const covered = r => { let x = 0, z = 0; for (const q of r.pts) { x += q[0]; z += q[1]; } const g = ctx.geo(x / r.pts.length, z / r.pts.length); return landmarkCovers(g.lat, g.lon) || (razed.length > 0 && razedAt(g.lat, g.lon)); };
  for (let i = parts.length - 1; i >= 0; i--) if (covered(parts[i])) { parts.splice(i, 1); pc.splice(i, 1); }
  for (let i = outlines.length - 1; i >= 0; i--) if (covered(outlines[i])) outlines.splice(i, 1);
  for (const o of outlines) {
    let hasPart = false;
    for (const c of pc) if (inPoly(c[0], c[1], o.pts)) { hasPart = true; break; }
    if (!hasPart) addBuilding(t, o.el, o.pts, o.tg, Wl, Rf, Dr, ctx);
  }
  for (const p of parts) addBuilding(t, p.el, p.pts, p.tg.building ? p.tg : Object.assign({ building: 'yes' }, p.tg), Wl, Rf, Dr, ctx);
  for (const el of els) {
    if (el.type !== 'way' || !el.geometry || !el.tags) continue;
    const tg = el.tags;
    if (tg.building || tg['building:part'] || tg.aeroway === 'hangar') continue;
    if (tg.railway) {
      const g = el.geometry; if (g.length < 2) continue;
      const pts = g.map(n => ctx.local(n.lat, n.lon)), hs = g.map(n => heightAt(n.lat, n.lon) + (tg.bridge === 'yes' ? 6 : 0));
      const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      t.rails.push({ pts, hs, cum, len: cum[cum.length - 1], tram: tg.railway !== 'rail' });
    } else if (tg.highway) {
      const g = el.geometry; if (g.length < 2) continue;
      const pts = g.map(n => ctx.local(n.lat, n.lon)), hs = g.map(n => heightAt(n.lat, n.lon));
      const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const hw = tg.highway, sp = /motorway|trunk/.test(hw) ? 30 : /primary|secondary/.test(hw) ? 17 : 11;
      const lanes = parseInt(tg.lanes) || 0, hw0 = hw.replace('_link', '');
      const half = lanes ? Math.min(12, lanes * 1.7) : ({ motorway: 7.5, trunk: 7, primary: 5.6, secondary: 5, tertiary: 4.4 })[hw0] || 3.6;
      t.roads.push({ pts, hs, cum, len: cum[cum.length - 1], sp, hw0, oneway: tg.oneway === 'yes' || /motorway/.test(hw), w: /motorway|trunk/.test(hw) ? 3 : 1, name: tg.name || tg.ref || '', walk: !/motorway|trunk/.test(hw) && tg.foot !== 'no' && tg.bridge !== 'yes' && tg.tunnel !== 'yes', half: hw.includes('_link') ? Math.min(half, 4) : half, tunnel: tg.tunnel === 'yes' || tg.covered === 'yes', bridge: tg.bridge === 'yes', marked: /^(motorway|trunk|primary|secondary|tertiary)$/.test(hw0) });
    }
  }
  roadSurfaces(t, ctx);
  if (Wl.count) { t.wallMesh = Wl.mesh(wallMat); t.group.add(t.wallMesh); }
  if (Rf.count) { t.roofMesh = Rf.mesh(roofMat); t.group.add(t.roofMesh); }
  if (Dr.p.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(Dr.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Dr.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(Dr.uv, 2));
    t.group.add(new THREE.Mesh(g, doorMat));
  }
  scatterTrees(t, els, ctx);
  bGroup.add(t.group);
  placeBTile(t);
  spawnCars(t);
}
// Street surfaces for when you are down among them: asphalt, a dashed centre line on the bigger roads, and concrete
// pavements either side of the streets people walk along. Satellite photos of city streets are mostly building shadow.
const roadMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
const _rc = new THREE.Color();
function roadSurfaces(t, ctx) {
  const P = [], C = [];
  const quad = (a, b, c, d, col) => {
    _rc.set(col);
    // wind every flat face so its front faces up: a double-sided material lights a back face with its normal reversed
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) >= 0;
    for (const v of up ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) { P.push(v[0], v[1], v[2]); C.push(_rc.r, _rc.g, _rc.b); } };
  const hAt = (x, z) => { const g = ctx.geo(x, z); return heightAt(g.lat, g.lon); };
  for (const r of t.roads) {
    if (r.tunnel || r.len < 4) continue;
    // resample every ~8 m so the ribbon follows the ground between the mapped nodes
    const pts = [];
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 8));
      for (let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    pts.push(r.pts[r.pts.length - 1]);
    if (pts.length < 2) continue;
    const nrm = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
      return [-dz / L, dx / L];
    });
    const ys = pts.map((p, i) => r.bridge ? r.hs[0] + (r.hs[r.hs.length - 1] - r.hs[0]) * i / (pts.length - 1) + 6 : hAt(p[0], p[1]));
    const H = r.half, asphalt = r.sp >= 30 ? '#707276' : '#66686c', walk = r.walk && r.sp < 30;
    const edge = (i, off, dy) => [pts[i][0] + nrm[i][0] * off, ys[i] + dy, pts[i][1] + nrm[i][1] * off];
    let run = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      quad(edge(i, -H, 0.08), edge(i + 1, -H, 0.08), edge(i + 1, H, 0.08), edge(i, H, 0.08), asphalt);
      if (walk) for (const s of [-1, 1]) {   // kerbed pavement, a little higher than the road
        const i0 = s > 0 ? H : -H - 2.8, i1 = s > 0 ? H + 2.8 : -H;
        quad(edge(i, i0, 0.2), edge(i + 1, i0, 0.2), edge(i + 1, i1, 0.2), edge(i, i1, 0.2), '#9a9893');
        const k = s > 0 ? H : -H;   // kerb face
        quad(edge(i, k, 0.08), edge(i + 1, k, 0.08), edge(i + 1, k, 0.2), edge(i, k, 0.2), '#b5b2ab');
      }
      const seg = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      if (r.marked && !r.oneway && seg > 0.5 && (Math.floor(run / 3) % 3 !== 2)) quad(edge(i, -0.08, 0.1), edge(i + 1, -0.08, 0.1), edge(i + 1, 0.08, 0.1), edge(i, 0.08, 0.1), r.sp >= 17 ? '#d8b23a' : '#e6e6e0');
      run += seg;
    }
  }
  if (!P.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeVertexNormals();
  t.roadMesh = new THREE.Mesh(g, roadMat); t.roadMesh.receiveShadow = true; t.roadMesh.renderOrder = 1;
  t.group.add(t.roadMesh);
}
function placeBTile(t) { const c = toLocal(t.clat, t.clon); t.ax = c.x; t.az = c.z; if (t.group) t.group.position.set(c.x, 0, c.z); t.over = origin.ver; }
function disposeBTile(t) {
  t.st = -1; bTiles.delete(t.k);
  if (t.group) { bGroup.remove(t.group); t.group.traverse(o => { if (o.geometry && o.geometry !== treeGeo?.[0] && o.geometry !== treeGeo?.[1]) o.geometry.dispose(); }); }
  cars = cars.filter(c => c.t !== t); trains = trains.filter(c => c.t !== t);
  falling = falling.filter(f => f.t !== t);
}

// ---------------- distant skyline ----------------
// The detailed tiles only reach a few kilometres. Tall buildings (30 m and up, or 10+ floors) load from a much lighter
// query over zoom-12 tiles out to ~20 km, so a city's skyline stands on the horizon. Each piece is grouped by the
// detailed tile it falls in and hidden as soon as that tile has loaded its own full-detail copy.
const SZ = 12, skyTiles = new Map();
let skyActive = 0, skyNext = 0;
const TALL_H = '^([3-9][0-9]|[1-9][0-9]{2})([.,][0-9]+)?( ?m)?$', TALL_L = '^([1-9][0-9]+)$';
function makeSkyTile(x, y) {
  const n = ty2lat(y, SZ), s = ty2lat(y + 1, SZ), w = tx2lon(x, SZ), e = tx2lon(x + 1, SZ);
  return { x, y, k: x + '/' + y, n, s, w, e, clat: (n + s) / 2, clon: (w + e) / 2, st: 0, subs: [] };
}
async function loadSkyTile(t) {
  t.st = 1; skyActive++;
  try {
    await loadElev(12, t.x, t.y, 0);
    const bb = `${t.s},${t.w},${t.n},${t.e}`, sel = [];
    for (const k of ['way["building"]', 'way["building:part"]', 'relation["building"]'])
      sel.push(`${k}["height"~"${TALL_H}"](${bb});`, `${k}["building:levels"~"${TALL_L}"](${bb});`);
    t.ac = new AbortController();
    const js = await overpassQuery(`[out:json][timeout:90];(${sel.join('')});out geom qt;`, 'sky1:' + bb, 100000, Date.now() + 200000, t.ac.signal);
    if (t.st === -1) return;
    buildSkyTile(t, js.elements || []);
    t.st = 2;
  } catch (e) { t.err = String(e); if (t.st !== -1) t.st = 0; skyNext = performance.now() + 8000 + Math.random() * 6000; }
  finally { skyActive--; }
}
function buildSkyTile(t, els) {
  if (!atlas) { makeAtlas(); wallMat.map = atlas; bUni.uWin.value = winAtlas; wallMat.needsUpdate = true; doorMat = makeDoorMat(); }
  const ctx = tileCtx(t), seen = new Set(), outlines = [], parts = [];
  const owned = g => { const c0 = g[0]; return !(c0.lat > t.n || c0.lat <= t.s || c0.lon < t.w || c0.lon >= t.e); };
  for (const el of els) {
    if (!el.tags || seen.has(el.type + el.id)) continue; seen.add(el.type + el.id);
    const tg = el.tags;
    let geoms = [];
    if (el.type === 'way' && el.geometry && el.geometry.length >= 4) geoms = [el.geometry];
    else if (el.type === 'relation') for (const m of el.members || []) if (m.type === 'way' && m.role === 'outer' && m.geometry && m.geometry.length >= 4 && Math.abs(m.geometry[0].lat - m.geometry[m.geometry.length - 1].lat) < 1e-9 && Math.abs(m.geometry[0].lon - m.geometry[m.geometry.length - 1].lon) < 1e-9) geoms.push(m.geometry);
    geoms.forEach((g, k) => {
      if (!owned(g)) return;
      const pts = []; for (let i = 0; i < g.length - 1; i++) pts.push(ctx.local(g[i].lat, g[i].lon));
      if (pts.length < 3) return;
      let x = 0, z = 0; for (const q of pts) { x += q[0]; z += q[1]; }
      const c = [x / pts.length, z / pts.length], geo = ctx.geo(c[0], c[1]);
      if (landmarkCovers(geo.lat, geo.lon) || (razed.length > 0 && razedAt(geo.lat, geo.lon))) return;
      const rec = { el: k ? { id: el.id + '_' + k } : el, pts, tg, c, geo };
      if (tg['building:part'] && tg['building:part'] !== 'no') parts.push(rec); else if (tg.building !== 'no') outlines.push(rec);
    });
  }
  // group by the detailed (zoom-15) tile each building's centre falls in
  const groups = new Map(), put = (r, tg) => {
    const k = Math.floor(lon2tx(r.geo.lon, BZ)) + '/' + Math.floor(lat2ty(r.geo.lat, BZ));
    let s = groups.get(k); if (!s) groups.set(k, s = { k, Wl: new Acc(true), Rf: new Acc(false), blds: [] });
    addBuilding(s, r.el, r.pts, tg, s.Wl, s.Rf, { p: [], n: [], uv: [] }, ctx);
  };
  for (const o of outlines) if (!parts.some(p => inPoly(p.c[0], p.c[1], o.pts))) put(o, o.tg);
  for (const p of parts) put(p, p.tg.building ? p.tg : Object.assign({ building: 'yes' }, p.tg));
  t.group = new THREE.Group();
  for (const s of groups.values()) {
    if (!s.Wl.count && !s.Rf.count) continue;
    const g = new THREE.Group(); g.userData.k = s.k;
    if (s.Wl.count) g.add(s.Wl.mesh(wallMat));
    if (s.Rf.count) g.add(s.Rf.mesh(roofMat));
    t.subs.push(g); t.group.add(g);
  }
  t.count = outlines.length + parts.length;
  bGroup.add(t.group); placeSkyTile(t);
}
function placeSkyTile(t) { const c = toLocal(t.clat, t.clon); if (t.group) t.group.position.set(c.x, 0, c.z); t.over = origin.ver; }
function disposeSkyTile(t) {
  t.st = -1; skyTiles.delete(t.k);
  if (t.group) { bGroup.remove(t.group); t.group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
}
function updateSky(g, agl, now) {
  const cx = Math.floor(lon2tx(g.lon, SZ)), cy = Math.floor(lat2ty(g.lat, SZ)), want = agl < 20000 ? 2 : 0;
  const cand = [];
  for (let dy = -want; dy <= want; dy++) for (let dx = -want; dx <= want; dx++) {
    const k = (cx + dx) + '/' + (cy + dy);
    let t = skyTiles.get(k);
    if (!t) { t = makeSkyTile(cx + dx, cy + dy); skyTiles.set(k, t); }
    if (t.st === 0) cand.push([dx * dx + dy * dy, t]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  if (cand.length && skyActive < 2 && now > skyNext) { loadSkyTile(cand[0][1]); skyNext = now + 500; }
  for (const t of [...skyTiles.values()]) {
    if (Math.abs(t.x - cx) > 3 || Math.abs(t.y - cy) > 3) { if (t.st === 1 && t.ac) t.ac.abort(); disposeSkyTile(t); continue; }
    if (t.st !== 2) continue;
    if (t.over !== origin.ver) placeSkyTile(t);
    for (const s of t.subs) { const d = bTiles.get(s.userData.k); s.visible = !(d && d.st === 2) && !s.userData.razed; }
  }
}

// ---------------- road traffic and trains ----------------
// Several vehicle types (each its own instanced mesh), spread along the OSM roads; trains run on the railway lines.
const CARCOLS = ['#e8e8e8', '#1c1c1c', '#7a7f85', '#a32020', '#203c78', '#c9c9c4', '#3d4a3d', '#8a6d3b', '#5b5f66', '#f0f0ea', '#16324f', '#b9babc', '#2d2f33', '#6b1f2a'];
const CAR_MAX = 8000;
let carMeshes = {}, trainMeshes = {}, trains = [];
const pickType = () => { let x = Math.random(); for (const [k, w] of CAR_TYPES) { x -= w; if (x <= 0) return k; } return 'sedan'; };
function spawnCars(t) {
  if (t.rails && t.rails.length) for (const r of t.rails) if (r.len > 600 && trains.length < 40 && Math.random() < 0.7) {
    const ncar = r.tram ? 2 + Math.floor(Math.random() * 2) : 4 + Math.floor(Math.random() * 7);
    trains.push({ t, road: r, s: Math.random() * r.len, dir: Math.random() < 0.5 ? 1 : -1, sp: r.tram ? 9 : 22 + Math.random() * 14, n: ncar, tram: r.tram, freight: !r.tram && Math.random() < 0.35, col: new THREE.Color(r.tram ? '#d23c2a' : ['#c8352c', '#e8e8e8', '#2c5c8a', '#3a7a4a', '#f2c21a'][Math.floor(Math.random() * 5)]), seg: 0 });
  }
  if (!t.roads.length || !carDensity) return;
  const total = t.roads.reduce((s, r) => s + r.len * r.w, 0);
  const n = Math.min(420 * carDensity, Math.floor(total / (130 / carDensity)));
  for (let i = 0; i < n && cars.length < CAR_MAX; i++) {
    let x = Math.random() * total, road = t.roads[0];
    for (const r of t.roads) { x -= r.len * r.w; if (x <= 0) { road = r; break; } }
    if (road.len < 30) continue;
    const type = pickType(), fixed = CAR_TYPES.find(c => c[0] === type)[2];
    const heavy = type === 'bus' || type === 'semi' || type === 'boxtruck';
    if (heavy && road.sp < 12 && type === 'semi') continue; // semis stay on the main roads
    cars.push({ t, road, type, s: Math.random() * road.len, dir: road.oneway || Math.random() < 0.5 ? 1 : -1, sp: road.sp * (heavy ? 0.75 : 0.7 + Math.random() * 0.5), seg: 0, lane: road.oneway ? (Math.random() < 0.5 ? -1.8 : 1.8) * (road.w > 1 ? 1 : 0) : (road.w > 1 ? (Math.random() < 0.5 ? 2.0 : 5.6) : 2.0), col: new THREE.Color(fixed || CARCOLS[Math.floor(Math.random() * CARCOLS.length)]), hp: heavy ? 3 : 1 });
  }
}
const _cq = new THREE.Quaternion(), _cs = new THREE.Vector3(1, 1, 1);
function alongRoad(c, s, out) { // position and heading on a polyline at distance s
  const r = c.road; let i = Math.min(c.seg, r.pts.length - 2);
  while (i < r.pts.length - 2 && r.cum[i + 1] < s) i++;
  while (i > 0 && r.cum[i] > s) i--;
  const a = r.pts[i], b = r.pts[i + 1], sl = r.cum[i + 1] - r.cum[i] || 1, f = Math.min(1, Math.max(0, (s - r.cum[i]) / sl));
  out.dx = (b[0] - a[0]) / sl * c.dir; out.dz = (b[1] - a[1]) / sl * c.dir;
  out.x = c.t.ax + a[0] + (b[0] - a[0]) * f; out.z = c.t.az + a[1] + (b[1] - a[1]) * f; out.y = r.hs[i] + (r.hs[i + 1] - r.hs[i]) * f; out.i = i;
  return out;
}
const _pa = {};
function updateCars(dt, camPos) {
  const cnt = {}; for (const k in carMeshes) cnt[k] = 0;
  for (const c of cars) {
    if (c.dead) continue;
    const r = c.road;
    c.s += c.dir * c.sp * dt;
    if (c.s > r.len) { if (r.oneway) c.s = 0; else { c.s = r.len; c.dir = -1; } }
    else if (c.s < 0) { c.s = 0; c.dir = 1; }
    const p = alongRoad(c, c.s, _pa); c.seg = p.i;
    const x = p.x - p.dz * c.lane, z = p.z + p.dx * c.lane;
    c.wx = x; c.wy = p.y + 1; c.wz = z; c.vx = p.dx * c.sp; c.vz = p.dz * c.sp;
    if (Math.abs(x - camPos.x) > 9000 || Math.abs(z - camPos.z) > 9000) continue;
    const m = carMeshes[c.type]; if (!m || cnt[c.type] >= m.instanceMatrix.count) continue;
    _cq.setFromAxisAngle(_up, Math.atan2(-p.dx, -p.dz));
    _m.compose(_v.set(x, p.y + 0.05, z), _cq, _cs);
    m.setMatrixAt(cnt[c.type], _m); m.setColorAt(cnt[c.type], c.col); cnt[c.type]++;
  }
  for (const k in carMeshes) { const m = carMeshes[k]; m.count = cnt[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  // trains: each car follows the one ahead along the line
  const tc = { loco: 0, coach: 0 };
  for (const tr of trains) {
    if (tr.dead) continue;
    const r = tr.road; tr.s += tr.dir * tr.sp * dt;
    if (tr.s > r.len) { tr.s = r.len; tr.dir = -1; } else if (tr.s < 0) { tr.s = 0; tr.dir = 1; }
    for (let k = 0; k < tr.n; k++) {
      const loco = k === 0 || (!tr.tram && k === tr.n - 1 && !tr.freight), Lc = loco ? 19.6 : 22.6;
      const s = tr.s - tr.dir * (k === 0 ? 0 : 19.6 + (k - 0.5) * 22.6 - 11.3 + 9.8);
      if (s < 0 || s > r.len) continue;
      const p = alongRoad(tr, s, _pa); if (k === 0) { tr.seg = p.i; tr.wx = p.x; tr.wy = p.y + 2; tr.wz = p.z; tr.vx = p.dx * tr.sp; tr.vz = p.dz * tr.sp; }
      if (Math.abs(p.x - camPos.x) > 9000 || Math.abs(p.z - camPos.z) > 9000) continue;
      const key = loco ? 'loco' : 'coach', m = trainMeshes[key]; if (tc[key] >= m.instanceMatrix.count) continue;
      _cq.setFromAxisAngle(_up, Math.atan2(-p.dx, -p.dz) + (k === tr.n - 1 && loco && k ? Math.PI : 0));
      _m.compose(_v.set(p.x, p.y + 0.3, p.z), _cq, _cs);
      m.setMatrixAt(tc[key], _m); m.setColorAt(tc[key], tr.freight && !loco ? _cfr : tr.col); tc[key]++; void Lc;
    }
  }
  for (const k in trainMeshes) { const m = trainMeshes[k]; m.count = tc[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
}
const _cfr = new THREE.Color('#7a4a32');

// ---------------- pedestrians ----------------
// People of every age, build and background walk the pavements of the streets near the camera, drawn from the
// region's mix (people.js). Each is a skinned mesh, built when it appears and freed when it is left behind.
const PED_MAX = 64, PED_R = 260;
let peds = [], pedGroup = null, pedRoads = [], pedRoadT = 0;
const sideOff = r => (r.half || 4) + 1.4;   // the middle of the pavement
function pedPoint(q, out) {
  const p = alongRoad(q, q.s, out); q.seg = p.i;
  const off = q.side * q.off; out.x = p.x - p.dz * off * q.dir; out.z = p.z + p.dx * off * q.dir;
  return out;
}
function spawnPed(camPos, nearOK) {
  if (!pedRoads.length) return;
  for (let tries = 0; tries < 6; tries++) {
    const { t, r } = pedRoads[Math.floor(Math.random() * pedRoads.length)];
    if (t.st !== 2) continue;
    const q = { t, road: r, s: Math.random() * r.len, dir: Math.random() < 0.5 ? 1 : -1, side: Math.random() < 0.5 ? 1 : -1, off: sideOff(r) + Math.random() * 1.4, seg: 0, pause: 0 };
    const p = pedPoint(q, {}), d = Math.hypot(p.x - camPos.x, p.z - camPos.z);
    if (d > PED_R || (!nearOK && d < 60)) continue;
    const g = toGeo(p.x, p.z), look = randomPerson(Math.random, g.lat, g.lon);
    const person = buildPerson(look);
    q.person = person; q.sp = person.sp.walk * (0.8 + Math.random() * 0.35); q.mood = Math.random();
    person.root.matrixAutoUpdate = true; pedGroup.add(person.root);
    peds.push(q); return;
  }
}
function removePed(q) { pedGroup.remove(q.person.root); q.person.dispose(); q.dead = true; }
const _pp = {};
function updatePeds(dt, camPos, agl, now) {
  if (!pedGroup) { pedGroup = new THREE.Group(); scene.add(pedGroup); }
  const on = agl < 400 && carDensity > 0;
  pedGroup.visible = on;
  if (!on) { if (peds.length) { peds.forEach(removePed); peds = []; } return; }
  // streets you can walk along near the camera (refreshed every two seconds)
  if (now > pedRoadT) {
    pedRoadT = now + 2000; pedRoads = [];
    for (const t of bTiles.values()) if (t.st === 2 && t.roads) for (const r of t.roads) {
      if (!r.walk || r.len < 25) continue;
      const a = r.pts[0], b = r.pts[r.pts.length - 1], m = r.pts[r.pts.length >> 1];
      const near = [a, b, m].some(p => Math.hypot(t.ax + p[0] - camPos.x, t.az + p[1] - camPos.z) < PED_R + 150);
      if (near) for (let k = 0; k < Math.min(4, Math.ceil(r.len / 120)); k++) pedRoads.push({ t, r });   // longer streets get more people
    }
  }
  const want = Math.min(PED_MAX, Math.round(pedRoads.length * 1.2));
  for (let i = 0; i < 2 && peds.length < want; i++) spawnPed(camPos, peds.length < want * 0.5);
  for (const q of peds) {
    if (q.t.st !== 2) { removePed(q); continue; }
    const r = q.road;
    if (q.pause > 0) q.pause -= dt;   // stopping to look around now and then
    else {
      q.s += q.dir * q.sp * dt;
      if (q.s > r.len || q.s < 0) { q.s = Math.max(0, Math.min(r.len, q.s)); q.dir = -q.dir; }   // turn round, same pavement
      else if (Math.random() < dt * 0.01) q.pause = 2 + Math.random() * 6;
    }
    const p = pedPoint(q, _pp);
    if (Math.hypot(p.x - camPos.x, p.z - camPos.z) > PED_R + 120) { removePed(q); continue; }
    const o = q.person.root; o.position.set(p.x, heightLocal(p.x, p.z) + 0.2, p.z);
    o.rotation.y = Math.atan2(-p.dx, -p.dz);
    animatePerson(q.person, dt, q.pause > 0 ? 0 : q.sp);
  }
  peds = peds.filter(q => !q.dead);
}
export const pedestrianCount = () => peds.length;
export const pedestrians = () => peds;   // debugging
export function shiftPeds() { pedRoadT = 0; }
// The nearest walkable street to a point (world coordinates): a spot on its pavement, facing along it, and its name.
export function streetSpot(x, z, maxD = 400) {
  let best = null, bd = maxD;
  for (const t of bTiles.values()) if (t.st === 2 && t.roads) for (const r of t.roads) {
    if (!r.walk) continue;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const ax = t.ax + r.pts[i][0], az = t.az + r.pts[i][1], bx = t.ax + r.pts[i + 1][0], bz = t.az + r.pts[i + 1][1];
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1, u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
      const px = ax + vx * u, pz = az + vz * u, d = Math.hypot(px - x, pz - z) - (r.name ? 15 : 0) - (r.sp >= 17 ? 10 : 0);   // prefer named, bigger streets
      if (d < bd) { bd = d; const L = Math.sqrt(L2), off = sideOff(r); best = { x: px - vz / L * off, z: pz + vx / L * off, hdg: Math.atan2(vx, -vz), name: r.name }; }
    }
  }
  return best;
}
export function streetName(x, z) { const s = streetSpot(x, z, 30); return s ? s.name : ''; }
// Road vehicles and trains near a point, for the sensors (radar / targeting pod) and weapons.
export function groundVehicles(p, range) {
  const out = [], r2 = range * range;
  for (const c of cars) if (!c.dead && c.wx != null) { const dx = c.wx - p.x, dz = c.wz - p.z; if (dx * dx + dz * dz < r2) out.push(c); }
  for (const tr of trains) if (!tr.dead && tr.wx != null) { const dx = tr.wx - p.x, dz = tr.wz - p.z; if (dx * dx + dz * dz < r2) out.push(tr); }
  return out;
}
// Petrol stations near a point (world coordinates), from the OSM amenity=fuel tags.
export function fuelStations(p, range) {
  const out = [];
  for (const t of bTiles.values()) if (t.st === 2 && t.fuel) for (const s of t.fuel) { const x = t.ax + s.x, z = t.az + s.z; if (Math.hypot(x - p.x, z - p.z) < range) out.push({ x, z, name: s.name }); }
  return out;
}
// Wider search when no loaded building tile holds a station: ask Overpass for fuel stations around a point.
export async function fuelStationsOnline(lat, lon, radius = 20000) {
  const q = `[out:json][timeout:25];nwr["amenity"="fuel"](around:${Math.round(radius)},${lat.toFixed(5)},${lon.toFixed(5)});out center 60;`;
  for (let i = 0; i < OVERPASS.length; i++) {
    try {
      const r = await fetch(OVERPASS[(osmFail + i) % OVERPASS.length], { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) continue;
      const js = await r.json();
      return (js.elements || []).map(e => ({ lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, name: (e.tags && (e.tags.name || e.tags.brand)) || '' })).filter(e => e.lat != null);
    } catch (e) { /* try the next server */ }
  }
  return null;
}
export function vehicleName(c) { return c.n ? (c.tram ? 'Tram' : c.freight ? 'Freight train' : 'Train') : { sedan: 'Car', hatch: 'Car', suv: 'SUV', pickup: 'Pickup', van: 'Van', bus: 'Bus', boxtruck: 'Truck', semi: 'Semi truck' }[c.type] || 'Vehicle'; }
export function hitVehicle(c, dmg = 1) {
  if (c.dead) return false; c.hp = (c.hp || (c.n ? 6 : 1)) - dmg; if (c.hp > 0) return false;
  c.dead = true; c.sp = 0;
  if (fx && c.wx != null) { const p = new THREE.Vector3(c.wx, c.wy, c.wz); fx.dust(p, 6, 4); spawnDebris(p, c.n ? 30 : 10, c.col, 10, c.n ? 10 : 3); }
  return true;
}
// ---------------- destruction ----------------
let falling = [], collapsing = [], debris = [], debrisMesh;
const DMAX = 700;
function spawnDebris(p, n, c, speed, size) {
  for (let i = 0; i < n; i++) {
    if (debris.length >= DMAX) debris.shift();
    const v = new THREE.Vector3((Math.random() - 0.5) * speed, Math.random() * speed * 0.8 + 2, (Math.random() - 0.5) * speed);
    debris.push({ p: p.clone().add(new THREE.Vector3((Math.random() - 0.5) * size, Math.random() * size * 0.5, (Math.random() - 0.5) * size)), v, q: new THREE.Quaternion().random(), av: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6), s: new THREE.Vector3(0.4 + Math.random() * 1.6, 0.2 + Math.random() * 0.8, 0.4 + Math.random() * 1.4).multiplyScalar(Math.max(0.4, size / 10)), g: p.y - size, c: c.clone().multiplyScalar(0.7 + Math.random() * 0.4), life: 25 + Math.random() * 10 });
  }
}
export function breakTree(t, q, dir) {
  if (!q.alive) return; q.alive = false;
  const d = dir ? new THREE.Vector3(dir.x, 0, dir.z) : new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5);
  if (d.lengthSq() < 1e-6) d.set(1, 0, 0); d.normalize();
  falling.push({ t, q, ax: new THREE.Vector3(d.z, 0, -d.x), a: 0, w: 0.4 + Math.random() * 0.4 });
  const wp = new THREE.Vector3(t.ax + q.x, q.y + q.h * 0.6, t.az + q.z);
  if (fx) fx.splinter(wp, q.h);
}
export function breakBuilding(t, b, impact) {
  if (!b.alive) return; b.alive = false;
  const save = (m, s, n) => { if (!m || !n) return null; const a = m.geometry.attributes.position.array; return a.slice(s * 3, (s + n) * 3); };
  collapsing.push({ t, b, k: 0, wy: save(t.wallMesh, b.ws, b.wn), ry: save(t.roofMesh, b.rs, b.rn) });
  const h = b.top - b.base, c = new THREE.Vector3(t.ax + b.x, b.base + h * 0.5, t.az + b.z);
  spawnDebris(c, Math.min(80, 12 + Math.floor(b.r * h / 15)), b.col, 14 + (impact || 0) * 0.15, Math.min(30, b.r));
  if (fx) fx.dust(c, b.r, h);
}
function updateDestruction(dt) {
  for (const f of falling) {
    f.w += dt * (1.5 + f.a * 4); f.a = Math.min(1.45, f.a + f.w * dt);
    const q = f.q, s = q.h;
    _q.setFromAxisAngle(f.ax, f.a).multiply(new THREE.Quaternion().setFromAxisAngle(_up, q.rot));
    _m.compose(_v.set(q.x, q.y, q.z), _q, _s.set(s, s, s)); q.mesh.setMatrixAt(q.idx, _m); q.mesh.instanceMatrix.needsUpdate = true;
    if (f.a >= 1.45) f.done = true;
  }
  falling = falling.filter(f => !f.done);
  for (const c of collapsing) {
    c.k = Math.min(1, c.k + dt / 2.2);
    const e = 1 - (1 - c.k) ** 2, s = 1 - e * 0.94, b = c.b, base = b.base - 2;
    const apply = (m, st, src) => { if (!src) return; const a = m.geometry.attributes.position; for (let i = 0; i < src.length; i += 3) { a.array[st * 3 + i + 1] = base + (src[i + 1] - base) * s; a.array[st * 3 + i] = src[i] + Math.sin(i + c.k * 9) * e * 0.6; } a.needsUpdate = true; };
    apply(c.t.wallMesh, b.ws, c.wy); apply(c.t.roofMesh, b.rs, c.ry);
    if (fx && Math.random() < 0.3 * (1 - c.k)) fx.dust(new THREE.Vector3(c.t.ax + b.x, b.base + 2, c.t.az + b.z), b.r * 0.6, 4);
  }
  collapsing = collapsing.filter(c => c.k < 1);
  let n = 0;
  for (const d of debris) {
    d.life -= dt;
    if (d.p.y > d.g || d.v.y > 0) {
      d.v.y -= 9.81 * dt; d.v.multiplyScalar(1 - 0.2 * dt); d.p.addScaledVector(d.v, dt);
      _q.setFromEuler(new THREE.Euler(d.av.x * dt, d.av.y * dt, d.av.z * dt)); d.q.multiply(_q);
      if (d.p.y < d.g) { d.p.y = d.g; d.v.y *= -0.25; d.v.x *= 0.5; d.v.z *= 0.5; d.av.multiplyScalar(0.5); if (Math.abs(d.v.y) < 1) d.v.set(0, 0, 0); }
    }
    _m.compose(d.p, d.q, d.s); debrisMesh.setMatrixAt(n, _m); debrisMesh.setColorAt(n, d.c); n++;
  }
  debris = debris.filter(d => d.life > 0);
  debrisMesh.count = n; debrisMesh.instanceMatrix.needsUpdate = true; if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
}

// Collision query for a set of world points (aircraft structure). Returns the building hit and trees struck.
export function obstacleHits(points) {
  const out = { building: null, bt: null, trees: [] };
  for (const t of bTiles.values()) {
    if (t.st !== 2) continue;
    for (const p of points) {
      const lx = p.x - t.ax, lz = p.z - t.az;
      if (Math.abs(lx) > 1500 || Math.abs(lz) > 1500) continue;
      if (!out.building) for (const b of t.blds) {
        if (!b.alive || p.y > b.top || p.y < b.base - 3 || Math.abs(lx - b.x) > b.r || Math.abs(lz - b.z) > b.r) continue;
        if (inPoly(lx, lz, b.pts)) { out.building = b; out.bt = t; break; }
      }
      if (treesOn && t.trees) for (const q of t.trees) {
        if (!q.alive || Math.abs(lx - q.x) > q.r || Math.abs(lz - q.z) > q.r || p.y > q.y + q.h || p.y < q.y) continue;
        if (!out.trees.find(e => e.q === q)) out.trees.push({ t, q });
      }
    }
  }
  return out;
}
export function buildingHit(x, y, z) { const h = obstacleHits([{ x, y, z }]); return h.building; }
// A nuclear shock front: everything between radius r0 and r1 of p comes down (a few throw debris; the rest just fall)
const razed = [];   // [lat, lon, r]: flattened areas stay flat when their tiles load again
export function raze(lat, lon, r) {
  razed.push([lat, lon, r]);
  for (const t of skyTiles.values()) for (const s of t.subs) {   // distant skyline pieces inside the blast go too
    const [x, y] = s.userData.k.split('/').map(Number), la = ty2lat(y + 0.5, BZ), lo = tx2lon(x + 0.5, BZ);
    if (Math.hypot((lo - lon) * 111320 * Math.cos(lat * Math.PI / 180), (la - lat) * 110540) < r) s.userData.razed = true;
  }
}
export function razedAt(lat, lon) { for (const [a, o, r] of razed) { const dx = (lon - o) * 111320 * Math.cos(a * Math.PI / 180), dz = (lat - a) * 110540; if (dx * dx + dz * dz < r * r) return true; } return false; }
export function nukeBlast(p, r0, r1) {
  let nDeb = 0;
  scatterPeds(p, r1, r1 * 3);
  for (const t of bTiles.values()) {
    if (t.st !== 2) continue;
    const lx = p.x - t.ax, lz = p.z - t.az;
    if (Math.abs(lx) > r1 + 1800 || Math.abs(lz) > r1 + 1800) continue;
    for (const b of t.blds) {
      if (!b.alive) continue; const d = Math.hypot(lx - b.x, lz - b.z);
      if (d >= r0 && d < r1) { if (nDeb < 6 && Math.random() < 0.15) { nDeb++; breakBuilding(t, b, 120); } else { b.alive = false; const s = (m, st, n) => (m && n ? m.geometry.attributes.position.array.slice(st * 3, (st + n) * 3) : null); collapsing.push({ t, b, k: 0, wy: s(t.wallMesh, b.ws, b.wn), ry: s(t.roofMesh, b.rs, b.rn) }); } }
    }
    if (t.trees) for (const q of t.trees) if (q.alive) { const dx = q.x - lx, dz = q.z - lz, d = Math.hypot(dx, dz); if (d >= r0 && d < r1) breakTree(t, q, { x: dx, z: dz }); }
  }
}
// Pedestrians near an explosion run away from it; those right at it are gone.
function scatterPeds(p, rGone, rRun) {
  for (const q of peds) {
    if (q.dead) continue;
    const o = q.person.root.position, d = Math.hypot(o.x - p.x, o.z - p.z);
    if (d < rGone) removePed(q);
    else if (d < rRun) { const a = alongRoad(q, q.s, {}); if (a.dx * (o.x - p.x) + a.dz * (o.z - p.z) < 0) q.dir = -q.dir; q.sp = q.person.sp.run; q.pause = 0; }
  }
  peds = peds.filter(q => !q.dead);
}
// Weapons: knock down everything within a radius of p.
export function blast(p, radius) {
  scatterPeds(p, radius * 1.5, radius * 12 + 150);
  for (const t of bTiles.values()) {
    if (t.st !== 2) continue;
    const lx = p.x - t.ax, lz = p.z - t.az;
    if (Math.abs(lx) > 1600 || Math.abs(lz) > 1600) continue;
    for (const b of t.blds) if (b.alive && Math.hypot(lx - b.x, lz - b.z) < radius + b.r * 0.4 && p.y < b.top + radius) breakBuilding(t, b, 60);
    if (t.trees) for (const q of t.trees) if (q.alive) { const dx = q.x - lx, dz = q.z - lz; if (dx * dx + dz * dz < radius * radius * 1.6 && p.y < q.y + q.h + radius) breakTree(t, q, { x: dx, z: dz }); }
  }
}

// ---------------- airport hangars (where OSM has none) ----------------
const aptDone = new Set();
export function ensureAirportHangars(rw) {
  return true; // only real OSM hangars are drawn now (nothing invented)
  // eslint-disable-next-line no-unreachable
  if (!rw || aptDone.has(rw.apt + rw.idx)) return true;
  const mlat = (rw.lat1 + rw.lat2) / 2, mlon = (rw.lon1 + rw.lon2) / 2;
  const tx = Math.floor(lon2tx(mlon, BZ)), ty = Math.floor(lat2ty(mlat, BZ));
  const t0 = bTiles.get(tx + '/' + ty); if (!t0 || t0.st !== 2) return false; // wait for OSM
  aptDone.add(rw.apt + rw.idx);
  const m = toLocal(mlat, mlon);
  let near = 0;
  for (const t of bTiles.values()) if (t.st === 2 && t.blds) for (const b of t.blds) if (b.hangar && Math.hypot(t.ax + b.x - m.x, t.az + b.z - m.z) < 3000) near++;
  if (near) return true;
  const p1 = toLocal(rw.lat1, rw.lon1), p2 = toLocal(rw.lat2, rw.lon2), L = Math.hypot(p2.x - p1.x, p2.z - p1.z);
  const ux = (p2.x - p1.x) / L, uz = (p2.z - p1.z) / L, nx = -uz, nz = ux;
  const off = rw.w / 2 + Math.max(160, Math.min(260, L * 0.07));
  // pick the side with fewer buildings in the band
  const count = side => { let c = 0; for (const t of bTiles.values()) if (t.st === 2 && t.blds) for (const b of t.blds) { const dx = t.ax + b.x - m.x, dz = t.az + b.z - m.z, ac = dx * nx + dz * nz, al = dx * ux + dz * uz; if (Math.abs(al) < L * 0.4 && ac * side > off - 60 && ac * side < off + 120) c++; } return c; };
  const side = count(1) <= count(-1) ? 1 : -1;
  const n = L > 2500 ? 5 : L > 1400 ? 4 : 3, spacing = L > 2500 ? 95 : 70, Wd = L > 2500 ? 70 : 48, D = L > 2500 ? 60 : 40, H = L > 2500 ? 20 : 12;
  const t = { k: 'apt:' + rw.apt + rw.idx, x: tx, y: ty, st: 2, clat: mlat, clon: mlon, n: mlat, s: mlat, w: mlon, e: mlon, blds: [], roads: [], group: new THREE.Group() };
  const ctx = tileCtx(t);
  if (!atlas) { makeAtlas(); wallMat.map = atlas; bUni.uWin.value = winAtlas; wallMat.needsUpdate = true; doorMat = makeDoorMat(); }
  const Wl = new Acc(true), Rf = new Acc(false), Dr = { p: [], n: [], uv: [] }, apron = new Acc(false);
  for (let i = 0; i < n; i++) {
    const al = (i - (n - 1) / 2) * spacing, ac = side * (off + D / 2 + 70);
    const cx = al * ux + ac * nx, cz = al * uz + ac * nz;
    const pts = [[-Wd / 2, -D / 2], [Wd / 2, -D / 2], [Wd / 2, D / 2], [-Wd / 2, D / 2]].map(([a, b]) => [cx + a * ux + b * nx, cz + a * uz + b * nz]);
    addBuilding(t, { id: 'gen' + rw.idx + '_' + i }, pts, { building: 'hangar', height: String(H) }, Wl, Rf, Dr, ctx);
  }
  // concrete apron in front of the doors
  const ac0 = side * (off - 10), ac1 = side * (off + 70), al0 = -((n - 1) / 2) * spacing - Wd / 2 - 20, al1 = -al0;
  const corner = (al, ac) => { const x = al * ux + ac * nx, z = al * uz + ac * nz, g = ctx.geo(x, z); return [x, heightAt(g.lat, g.lon) + 0.25, z]; };
  const segs = 8, cc = new THREE.Color('#a9a8a3');
  for (let i = 0; i < segs; i++) {
    const a0 = al0 + (al1 - al0) * i / segs, a1 = al0 + (al1 - al0) * (i + 1) / segs;
    const A = corner(a0, ac0), B = corner(a1, ac0), C = corner(a1, ac1), Dd = corner(a0, ac1);
    apron.tri(A, B, C, cc, [0, 1, 0]); apron.tri(A, C, Dd, cc, [0, 1, 0]);
  }
  if (Wl.count) { t.wallMesh = Wl.mesh(wallMat); t.group.add(t.wallMesh); }
  if (Rf.count) { t.roofMesh = Rf.mesh(roofMat); t.group.add(t.roofMesh); }
  if (Dr.p.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(Dr.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Dr.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(Dr.uv, 2)); t.group.add(new THREE.Mesh(g, doorMat)); }
  const am = apron.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4 })); t.group.add(am);
  bTiles.set(t.k, t); bGroup.add(t.group); placeBTile(t);
  return true;
}

// ---------------- per-frame ----------------
export function initOsm(sc) {
  scene = sc;
  bGroup = new THREE.Group(); scene.add(bGroup);
  const cm = new THREE.MeshLambertMaterial({ vertexColors: true }), cg = carGeometries(), tg = trainGeometries();
  for (const [k, w] of CAR_TYPES) { const m = new THREE.InstancedMesh(cg[k], cm, Math.ceil(CAR_MAX * w * 1.5) + 50); m.frustumCulled = false; m.count = 0; m.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(m); carMeshes[k] = m; }
  for (const k of ['loco', 'coach']) { const m = new THREE.InstancedMesh(tg[k], cm, k === 'loco' ? 120 : 400); m.frustumCulled = false; m.count = 0; m.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(m); trainMeshes[k] = m; }
  debrisMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), DMAX);
  debrisMesh.frustumCulled = false; debrisMesh.count = 0; debrisMesh.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(debrisMesh);
}
export function updateOsm(dt, camPos, opts, now) {
  treesOn = opts.trees !== false;
  bGroup.visible = opts.buildings; for (const k in carMeshes) carMeshes[k].visible = opts.buildings && carDensity > 0; for (const k in trainMeshes) trainMeshes[k].visible = opts.buildings;
  bUni.uNight.value = Math.min(1, Math.max(0, (0.62 - env.day) / 0.4)) * 1.4;
  vehLamp.value = Math.min(1, Math.max(0, (0.55 - env.day) / 0.3));   // player vehicle head and tail lamps
  for (const t of bTiles.values()) { if (t.treeMesh) for (const m of t.treeMesh) m.visible = treesOn; if (t.roadMesh) t.roadMesh.visible = opts.agl < 900; }
  updateDestruction(dt);
  if (!opts.buildings) { if (pedGroup) pedGroup.visible = false; return; }
  updateCars(dt, camPos);
  updatePeds(dt, camPos, opts.agl, now);
  const { toGeo } = opts;
  const g = toGeo(camPos.x, camPos.z);
  updateSky(g, opts.agl, now);
  const cx = Math.floor(lon2tx(g.lon, BZ)), cy = Math.floor(lat2ty(g.lat, BZ));
  const want =opts.agl < 1500 ? 3 : opts.agl < 5000 ? 2 : opts.agl < 9000 ? 1 : 0;
  const cand = [];
  for (let dy = -want; dy <= want; dy++) for (let dx = -want; dx <= want; dx++) {
    const k = (cx + dx) + '/' + (cy + dy);
    let t = bTiles.get(k);
    if (!t) { t = makeTile(cx + dx, cy + dy); bTiles.set(k, t); }
    if (t.st === 0) cand.push([dx * dx + dy * dy, t]);
  }
  for (const t of bTiles.values()) if (t.st === 2 && t.over !== origin.ver) placeBTile(t);
  cand.sort((a, b) => a[0] - b[0]);
  if (cand.length && osmActive < 3 && now > osmNext) { loadBTile(cand[0][1]); osmNext = now + 300; }
  for (const t of [...bTiles.values()]) if (Math.abs(t.x - cx) > 5 || Math.abs(t.y - cy) > 5) { if (t.st !== 1) disposeBTile(t); }
}
export function shiftOsm(dx, dz) { for (const d of debris) { d.p.x -= dx; d.p.z -= dz; } }
export function resetOsm() { debris = []; falling = []; collapsing = []; }
export const osmStats = () => ({ tiles: [...bTiles.values()].filter(t => t.st === 2).length, sky: [...skyTiles.values()].filter(t => t.st === 2).length, skyBlds: [...skyTiles.values()].reduce((s, t) => s + (t.count || 0), 0), skyState: [...skyTiles.values()].map(t => t.k + ':' + t.st + (t.err ? ' ' + t.err : '')).join(' '), loading: osmActive, cars: cars.length, trains: trains.length, trees: [...bTiles.values()].reduce((s, t) => s + (t.trees ? t.trees.length : 0), 0) });
