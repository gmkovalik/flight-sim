// The real world: projection, streamed terrain (elevation + imagery), runways from OurAirports,
// buildings and roads from OpenStreetMap, road traffic, ships, sky and clouds.
import * as THREE from 'three';
import { buildShip, SHIP_TYPES, carGeometry, glowTex } from './models.js';
import { AIRPORT_MAP } from './data.js';
import * as OSM from './osm.js';
import { initLandmarks, updateLandmarks } from './landmarks.js';

export const R_EARTH = 6378137;
const D2R = Math.PI / 180, MPD = R_EARTH * D2R;
export const SEA = -2;

// ---------------- projection ----------------
export const origin = { lat: 0, lon: 0, cos: 1, ver: 0 };
const wrap = d => ((d + 540) % 360) - 180;
export function setOrigin(lat, lon) { origin.lat = lat; origin.lon = wrap(lon); origin.cos = Math.cos(lat * D2R); origin.ver++; }
export function toLocal(lat, lon) { return { x: wrap(lon - origin.lon) * MPD * origin.cos, z: -(lat - origin.lat) * MPD }; }
export function toGeo(x, z) { return { lat: origin.lat - z / MPD, lon: wrap(origin.lon + x / (MPD * origin.cos)) }; }
export const lon2tx = (lon, z) => (lon + 180) / 360 * 2 ** z;
export const lat2ty = (lat, z) => { const r = lat * D2R; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
export const ty2lat = (y, z) => Math.atan(Math.sinh(Math.PI - 2 * Math.PI * y / 2 ** z)) / D2R;
export const tx2lon = (x, z) => x / 2 ** z * 360 - 180;
export function distGeo(a, b) { const dx = wrap(b.lon - a.lon) * MPD * Math.cos((a.lat + b.lat) / 2 * D2R), dz = (b.lat - a.lat) * MPD; return Math.hypot(dx, dz); }

// ---------------- request scheduler ----------------
// Each job belongs to a cache entry; a job whose entry nobody has asked for in 3 s is dropped.
let queue = []; let active = 0; const MAXNET = 16;
const CANCEL = { cancelled: true };
function schedule(prio, fn, entry) { return new Promise(res => { queue.push({ prio, fn, res, entry }); }); }
function pump() {
  if (!queue.length) return;
  const now = performance.now();
  queue = queue.filter(j => { if (j.entry && now - j.entry.want > 3000) { j.res(CANCEL); return false; } return true; });
  if (active >= MAXNET) return;
  const P = j => typeof j.prio === 'function' ? j.prio() : j.prio;
  queue.sort((a, b) => P(a) - P(b));
  while (queue.length && active < MAXNET) {
    const j = queue.shift(); active++;
    // start the next job as soon as one finishes instead of waiting for the next frame's pump
    j.fn().then(v => { active--; j.res(v); pump(); }, () => { active--; j.res(null); pump(); });
  }
}
export const netStats = () => ({ active, queued: queue.length });

// ---------------- elevation ----------------
const elev = new Map();
const scratch = document.createElement('canvas'); scratch.width = scratch.height = 256;
const sctx = scratch.getContext('2d', { willReadFrequently: true });
function loadImage(url) {
  return new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = rej; im.src = url; });
}
export function loadElev(z, x, y, prio = z) {
  const n = 2 ** z; x = ((x % n) + n) % n;
  if (y < 0 || y >= n) return Promise.resolve(null);
  const k = z + '/' + x + '/' + y;
  let e = elev.get(k);
  if (e) { e.want = performance.now(); return e.p; }
  e = { st: 0, d: null, want: performance.now() };
  e.p = schedule(prio, () => loadImage(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`), e).then(im => {
    if (im === CANCEL) { e.st = 3; elev.delete(k); return e; }
    if (!im) { e.st = 2; return e; }
    sctx.drawImage(im, 0, 0);
    const px = sctx.getImageData(0, 0, 256, 256).data, d = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) d[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    e.d = d; e.st = 1; return e;
  });
  elev.set(k, e);
  return e.p;
}
function sampleTile(d, fx, fy) {
  const px = Math.min(254.999, Math.max(0, fx * 256 - 0.5)), py = Math.min(254.999, Math.max(0, fy * 256 - 0.5));
  const x0 = px | 0, y0 = py | 0, tx = px - x0, ty = py - y0, i = y0 * 256 + x0;
  return (d[i] * (1 - tx) + d[i + 1] * tx) * (1 - ty) + (d[i + 256] * (1 - tx) + d[i + 257] * tx) * ty;
}
export function rawElev(lat, lon, maxZ = 12) {
  for (let z = maxZ; z >= 3; z--) {
    const fx = lon2tx(lon, z), fy = lat2ty(lat, z), x = Math.floor(fx), y = Math.floor(fy);
    const e = elev.get(z + '/' + x + '/' + y);
    if (e && e.st === 1) return sampleTile(e.d, fx - x, fy - y);
  }
  return 0;
}
export function hasElev(lat, lon) { const fx = lon2tx(lon, 12), fy = lat2ty(lat, 12); const e = elev.get('12/' + Math.floor(fx) + '/' + Math.floor(fy)); return !!(e && e.st); }

// ---------------- runways ----------------
export const runways = [];
export const airports = new Map(); // ident → {ident, lat, lon, elev, rws}
const rwBuckets = new Map();
const bkey = (la, lo) => Math.floor(la * 2) + ',' + Math.floor(lo * 2);
export let runwaysLoaded = false;
function addRunway(rw) {
  rw.cos = Math.cos(rw.lat1 * D2R);
  const dx = wrap(rw.lon2 - rw.lon1) * MPD * rw.cos, dz = -(rw.lat2 - rw.lat1) * MPD;
  rw.len = Math.hypot(dx, dz); if (rw.len < 300) return;
  rw.ux = dx / rw.len; rw.uz = dz / rw.len;
  rw.hdg1 = (Math.atan2(dx, -dz) / D2R + 360) % 360; rw.hdg2 = (rw.hdg1 + 180) % 360;
  rw.idx = runways.length; runways.push(rw);
  const m = 0.03;
  const a0 = Math.floor((Math.min(rw.lat1, rw.lat2) - m) * 2), a1 = Math.floor((Math.max(rw.lat1, rw.lat2) + m) * 2);
  const o0 = Math.floor((Math.min(rw.lon1, rw.lon2) - m) * 2), o1 = Math.floor((Math.max(rw.lon1, rw.lon2) + m) * 2);
  for (let a = a0; a <= a1; a++) for (let o = o0; o <= o1; o++) {
    const k = a + ',' + o;
    let b = rwBuckets.get(k); if (!b) rwBuckets.set(k, b = []); b.push(rw);
  }
  let ap = airports.get(rw.apt);
  if (!ap) airports.set(rw.apt, ap = { ident: rw.apt, lat: 0, lon: 0, elev: 0, rws: [] });
  ap.rws.push(rw);
  ap.lat = ap.rws.reduce((s, r) => s + (r.lat1 + r.lat2) / 2, 0) / ap.rws.length;
  ap.lon = ap.rws.reduce((s, r) => s + (r.lon1 + r.lon2) / 2, 0) / ap.rws.length;
  ap.elev = ap.rws[0].e1;
}
function parseCSVLine(s) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}
export async function loadRunways(onProgress) {
  const urls = ['https://davidmegginson.github.io/ourairports-data/runways.csv', 'https://ourairports.com/data/runways.csv'];
  let text = null;
  for (const u of urls) { try { const r = await fetch(u); if (r.ok) { text = await r.text(); break; } } catch (e) { /* next */ } }
  if (text) {
    const lines = text.split('\n'), H = parseCSVLine(lines[0]), I = n => H.indexOf(n);
    const ia = I('airport_ident'), il = I('length_ft'), iw = I('width_ft'), isf = I('surface'), ic = I('closed'), ilt = I('lighted'),
      a1 = I('le_ident'), la1 = I('le_latitude_deg'), lo1 = I('le_longitude_deg'), e1 = I('le_elevation_ft'),
      a2 = I('he_ident'), la2 = I('he_latitude_deg'), lo2 = I('he_longitude_deg'), e2 = I('he_elevation_ft');
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i]) continue;
      const c = parseCSVLine(lines[i]);
      if (c[ic] === '1' || !c[la1] || !c[la2] || !c[lo1] || !c[lo2]) continue;
      const lf = +c[il]; if (lf && lf < 1400) continue;
      const surf = (c[isf] || '').toUpperCase();
      if (/WATER|SNOW|ICE/.test(surf)) continue;
      const el1 = c[e1] !== '' ? +c[e1] * 0.3048 : null, el2 = c[e2] !== '' ? +c[e2] * 0.3048 : null;
      addRunway({ apt: c[ia], id1: c[a1] || '', id2: c[a2] || '', lat1: +c[la1], lon1: +c[lo1], lat2: +c[la2], lon2: +c[lo2],
        e1: el1 ?? el2, e2: el2 ?? el1, eKnown: el1 !== null || el2 !== null, w: Math.max(18, (+c[iw] || 100) * 0.3048), lit: c[ilt] === '1',
        grass: /GRASS|TURF|GRS|DIRT|GRAVEL|GRE|SAND|SOIL|GVL/.test(surf) });
    }
    runwaysLoaded = true;
  }
  // curated fallbacks for any airport without data
  for (const [icao, a] of AIRPORT_MAP) {
    if (airports.has(icao)) continue;
    const [, , , lat, lon, ef, hdg, len] = a;
    const dl = len / 2, dx = Math.sin(hdg * D2R) * dl, dz = -Math.cos(hdg * D2R) * dl, cs = Math.cos(lat * D2R);
    const d1 = String(Math.round(hdg / 10) || 36).padStart(2, '0'), d2 = String(Math.round(((hdg + 180) % 360) / 10) || 36).padStart(2, '0');
    addRunway({ apt: icao, id1: d1, id2: d2, lat1: lat + dz / MPD, lon1: lon - dx / (MPD * cs), lat2: lat - dz / MPD, lon2: lon + dx / (MPD * cs), e1: ef * 0.3048, e2: ef * 0.3048, eKnown: true, w: 45, lit: true, grass: false });
  }
  return runwaysLoaded;
}
export function runwaysNear(lat, lon) { return rwBuckets.get(bkey(lat, lon)) || []; }
// runway-relative coordinates of a point
function rwLocal(rw, lat, lon) {
  const dx = wrap(lon - rw.lon1) * MPD * rw.cos, dz = -(lat - rw.lat1) * MPD;
  return { along: dx * rw.ux + dz * rw.uz, across: -dx * rw.uz + dz * rw.ux };
}
function rwElevAt(rw, along) { return rw.e1 + (rw.e2 - rw.e1) * Math.min(1, Math.max(0, along / rw.len)); }
// Airport ground (taxiways, aprons, stands; see airport.js) is levelled to the airport's elevation. Each zone
// gives a weight: 1 on the pavement, falling to 0 over its blend distance.
const aptZones = [];
export function addAptZone(z) { aptZones.push(z); refreshTerrain(z); }
export function removeAptZone(z) { const i = aptZones.indexOf(z); if (i >= 0) aptZones.splice(i, 1); }
function zoneTouches(t) { for (const z of aptZones) if (!(t.n < z.s || t.s > z.n || t.e < z.w || t.w > z.e)) return true; return false; }
function flatten(lat, lon, h, list) {
  let surf = null, paved = false;
  for (const rw of list) {
    if (rw.e1 == null) continue;
    const p = rwLocal(rw, lat, lon);
    const da = Math.max(-p.along - 120, p.along - rw.len - 120, 0), dc = Math.max(Math.abs(p.across) - (rw.w / 2 + 70), 0);
    const d = Math.hypot(da, dc);
    if (d < 400) {
      const t = 1 - d / 400, s = t * t * (3 - 2 * t);
      h = h + (rwElevAt(rw, p.along) - h) * s;
      if (p.along >= -5 && p.along <= rw.len + 5 && Math.abs(p.across) <= rw.w / 2 + 2) surf = rw;
    }
  }
  // airport levelling applies on runways too, so a taxi route crossing a runway has no step at its edge
  for (const z of aptZones) {
    if (lat < z.s || lat > z.n || lon < z.w || lon > z.e) continue;
    const w = z.weight(lat, lon);
    if (w > 0) { h += (z.h - h) * w; if (w >= 1) paved = true; }
  }
  return { h, surf, paved };
}
export function groundInfo(lat, lon) {
  const raw = rawElev(lat, lon);
  const f = flatten(lat, lon, Math.max(raw, SEA), runwaysNear(lat, lon));
  return { h: f.h, rw: f.surf, paved: f.paved, water: !f.surf && !f.paved && raw < 0.5 && f.h <= SEA + 0.5, raw };
}
export function heightAt(lat, lon) { return flatten(lat, lon, Math.max(rawElev(lat, lon), SEA), runwaysNear(lat, lon)).h; }
export function heightLocal(x, z) { const g = toGeo(x, z); return heightAt(g.lat, g.lon); }

// ---------------- imagery ----------------
export const settingsRef = { maxZ: 17, imagery: 'esri', lod: 2.4 };
const IMG = {
  esri: { url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`, max: 19 },
  s2: { url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`, max: 15 },
  osm: { url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, max: 18 },
};
const texCache = new Map();
let maxAniso = 4;
export function setAniso(a) { maxAniso = a; }
function getTex(z, x, y, prio) {
  const k = settingsRef.imagery + z + '/' + x + '/' + y;
  let t = texCache.get(k);
  if (t) { t.refs++; t.want = performance.now(); return t; }
  t = { refs: 1, tex: null, st: 0, k, want: performance.now() };
  const src = IMG[settingsRef.imagery] || IMG.esri;
  t.p = schedule(prio, () => loadImage(src.url(z, x, y)), t).then(im => {
    if (im === CANCEL) { t.st = 3; if (texCache.get(k) === t) texCache.delete(k); return t; }
    if (!im) { t.st = 2; return t; }
    const tx = new THREE.Texture(im); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = maxAniso;
    tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping; tx.needsUpdate = true;
    t.tex = tx; t.st = 1; return t;
  });
  texCache.set(k, t);
  return t;
}
function releaseTex(t) { if (!t) return; if (--t.refs <= 0) { if (t.tex) t.tex.dispose(); if (texCache.get(t.k) === t) texCache.delete(t.k); } }

// ---------------- terrain shader ----------------
export const shared = {
  uTime: { value: 0 }, uDay: { value: new THREE.Color(1, 1, 1) }, uSun: { value: new THREE.Vector3(0, 1, 0) },
};
function patchTerrain(m) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = shared.uTime; sh.uniforms.uDay = shared.uDay; sh.uniforms.uSun = shared.uSun;
    sh.vertexShader = 'attribute float aw;\nvarying float vW;\nvarying vec3 vWP;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 wp = modelMatrix * vec4(transformed, 1.0);
      vec2 dd = wp.xz - cameraPosition.xz;
      wp.y -= dot(dd, dd) * 7.85e-8;
      vWP = wp.xyz; vW = aw;
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = 'uniform float uTime;\nuniform vec3 uDay;\nuniform vec3 uSun;\nvarying float vW;\nvarying vec3 vWP;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      if (vW > 0.01) {
        float w1 = sin(vWP.x * 0.031 + uTime * 1.1) * sin(vWP.z * 0.027 - uTime * 0.9);
        float w2 = sin((vWP.x - vWP.z) * 0.11 + uTime * 1.9) * 0.5 + sin((vWP.x * 0.7 + vWP.z) * 0.23 - uTime * 2.6) * 0.3;
        vec3 n = normalize(vec3(0.06 * w2, 1.0, 0.06 * w1));
        vec3 V = normalize(cameraPosition - vWP);
        float fr = pow(1.0 - max(dot(V, n), 0.0), 4.0);
        vec3 wc = mix(vec3(0.02, 0.07, 0.11), vec3(0.05, 0.12, 0.16), 0.5 + 0.3 * w1);
        wc = mix(wc, vec3(0.45, 0.55, 0.65) * uDay, fr * 0.6);
        float sp = pow(max(dot(reflect(-uSun, n), V), 0.0), 120.0) * 3.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, wc, 0.6 * vW) + sp * vW * vec3(1.0, 0.95, 0.85) / max(uDay, vec3(0.05));
      }
      diffuseColor.rgb *= uDay;`);
  };
  m.customProgramCacheKey = () => 'terrain1';
  return m;
}
const fallbackMat = patchTerrain(new THREE.MeshBasicMaterial({ color: 0x6f7a5c, side: THREE.DoubleSide }));

// ---------------- terrain tiles ----------------
const SEG = 32;
const tiles = new Map();
let terrainGroup;
let lastStats = { tiles: 0, loading: 0 };
class Tile {
  constructor(z, x, y) {
    this.z = z; this.x = x; this.y = y; this.k = z + '/' + x + '/' + y;
    this.n = ty2lat(y, z); this.s = ty2lat(y + 1, z); this.w = tx2lon(x, z); this.e = tx2lon(x + 1, z);
    this.clat = (this.n + this.s) / 2; this.clon = (this.w + this.e) / 2;
    this.size = (this.e - this.w) * MPD * Math.cos(this.clat * D2R);
    this.st = 0; this.used = 0; this.mesh = null; this.tex = null; this.hmin = 0; this.hmax = 0;
  }
}
function getTile(z, x, y) { const k = z + '/' + x + '/' + y; let t = tiles.get(k); if (!t) tiles.set(k, t = new Tile(z, x, y)); return t; }

async function loadTile(t) {
  t.st = 1;
  const imgMax = Math.min(settingsRef.maxZ, (IMG[settingsRef.imagery] || IMG.esri).max);
  const iz = Math.min(t.z, imgMax), sh = t.z - iz;
  // nearness (in tile sizes) matters most, then level: the ground under the aircraft refines first
  const pr = () => t.z * 0.3 + t.prio * 4;
  const tex = getTex(iz, t.x >> sh, t.y >> sh, pr);
  const ez = Math.min(t.z, 12), es = t.z - ez;
  const ep = loadElev(ez, t.x >> es, t.y >> es, () => pr() - 0.5);
  t.texE = tex; t.elevE = elev.get(ez + '/' + (t.x >> es) + '/' + (t.y >> es));
  const [ee] = await Promise.all([ep, tex.p]);
  if (t.st === -1) { releaseTex(tex); return; } // evicted while loading
  if (tex.st === 3 || (ee && ee.st === 3)) { releaseTex(tex); t.st = 0; return; } // cancelled — retry when wanted again
  t.tex = tex; t.iz = iz; t.ez = ez; t.edata = ee && ee.st === 1 ? ee.d : null;
  buildTileMesh(t);
  t.st = 2;
}
// grid heights of a tile: elevation, levelled under runways and airport ground
function tileHeights(t, hs, aw) {
  const n1 = SEG + 1, ez = t.ez, sc = 2 ** (t.z - ez), ex = t.x >> (t.z - ez), ey = t.y >> (t.z - ez);
  const lev = t.rl.length || (t.z >= 11 && zoneTouches(t));
  let hmin = 1e9, hmax = -1e9;
  for (let j = 0; j <= SEG; j++) for (let i = 0; i <= SEG; i++) {
    const k = j * n1 + i;
    let raw = 0;
    if (t.edata) { const fx = (t.x + i / SEG) / sc - ex, fy = (t.y + j / SEG) / sc - ey; raw = sampleTile(t.edata, fx, fy); }
    let h = Math.max(raw, SEA);
    if (lev) h = flatten(t.lats[j], t.lons[i], h, t.rl).h;
    hs[k] = h; if (aw) aw[k] = raw < -8 ? 1 : raw < -1 ? 0.5 : 0;
    hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
  }
  t.hs = hs; t.hmin = hmin; t.hmax = hmax;
}
// re-level the loaded tiles a new airport zone covers
function refreshTerrain(z) {
  for (const t of tiles.values()) {
    if (t.st !== 2 || !t.mesh || t.z < 11 || t.n < z.s || t.s > z.n || t.e < z.w || t.w > z.e) continue;
    tileHeights(t, t.hs, null); placeTile(t, true);
  }
}
function buildTileMesh(t) {
  const n1 = SEG + 1, cnt = n1 * n1 + 4 * n1;
  const pos = new Float32Array(cnt * 3), uv = new Float32Array(cnt * 2), aw = new Float32Array(cnt);
  const lats = [], lons = [], hs = new Float32Array(n1 * n1);
  const isc = 2 ** (t.z - t.iz), ix = t.x >> (t.z - t.iz), iy = t.y >> (t.z - t.iz);
  for (let j = 0; j <= SEG; j++) lats.push(ty2lat(t.y + j / SEG, t.z));
  for (let i = 0; i <= SEG; i++) lons.push(tx2lon(t.x + i / SEG, t.z));
  // runways touching this tile
  const rl = [];
  if (t.z >= 9) {
    const seen = new Set();
    for (let a = Math.floor((t.s - 0.01) * 2); a <= Math.floor((t.n + 0.01) * 2); a++) for (let o = Math.floor((t.w - 0.01) * 2); o <= Math.floor((t.e + 0.01) * 2); o++)
      for (const rw of (rwBuckets.get(a + ',' + o) || [])) {
        if (seen.has(rw)) continue; seen.add(rw);
        if (Math.max(rw.lat1, rw.lat2) + 0.005 < t.s || Math.min(rw.lat1, rw.lat2) - 0.005 > t.n) continue;
        if (Math.max(rw.lon1, rw.lon2) + 0.007 < t.w || Math.min(rw.lon1, rw.lon2) - 0.007 > t.e) continue;
        rl.push(rw);
      }
  }
  t.lats = lats; t.lons = lons; t.rl = rl;
  tileHeights(t, hs, aw);
  for (let j = 0; j <= SEG; j++) for (let i = 0; i <= SEG; i++) { const k = j * n1 + i; uv[k * 2] = (t.x + i / SEG) / isc - ix; uv[k * 2 + 1] = 1 - ((t.y + j / SEG) / isc - iy); }
  // skirts
  const skirt = Math.max(15, t.size * 0.015);
  const edges = [[0, 1, 0], [1, 0, SEG], [0, 1, SEG], [1, 0, 0]]; // [di, dj, fixed]
  let o = n1 * n1;
  const idx = [];
  for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) { const a = j * n1 + i, b = a + 1, c = a + n1, d = c + 1; idx.push(a, c, b, b, c, d); }
  t.skirtMap = [];
  for (let e = 0; e < 4; e++) {
    for (let s = 0; s <= SEG; s++) {
      const i = e === 0 || e === 2 ? s : (e === 1 ? SEG : 0), j = e === 0 ? 0 : e === 2 ? SEG : s;
      const src = j * n1 + i;
      t.skirtMap.push(src);
      uv[(o + s) * 2] = uv[src * 2]; uv[(o + s) * 2 + 1] = uv[src * 2 + 1]; aw[o + s] = aw[src];
      if (s < SEG) idx.push(src, o + s, (e === 0 || e === 2 ? src + 1 : src + n1), (e === 0 || e === 2 ? src + 1 : src + n1), o + s, o + s + 1);
    }
    o += n1;
  }
  t.skirt = skirt;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aw', new THREE.BufferAttribute(aw, 1));
  g.setIndex(idx);
  t.geo = g;
  let m;
  if (t.tex && t.tex.tex) m = patchTerrain(new THREE.MeshBasicMaterial({ map: t.tex.tex, side: THREE.DoubleSide }));
  else m = fallbackMat;
  t.mesh = new THREE.Mesh(g, m); t.mesh.frustumCulled = false; t.mesh.matrixAutoUpdate = true;
  t.mesh.renderOrder = -t.z;
  placeTile(t, true);
  terrainGroup.add(t.mesh); t.mesh.visible = false;
}
function placeTile(t, rebuild) {
  const c = toLocal(t.clat, t.clon);
  if (rebuild || Math.abs(t.bLat - origin.lat) > 0.2 || Math.abs(wrap(t.bLon - origin.lon)) > 0.5) {
    const n1 = SEG + 1, pos = t.geo.attributes.position.array;
    for (let j = 0; j <= SEG; j++) for (let i = 0; i <= SEG; i++) {
      const k = j * n1 + i, p = toLocal(t.lats[j], t.lons[i]);
      pos[k * 3] = p.x - c.x; pos[k * 3 + 1] = t.hs[k]; pos[k * 3 + 2] = p.z - c.z;
    }
    let o = n1 * n1;
    for (const src of t.skirtMap) { pos[o * 3] = pos[src * 3]; pos[o * 3 + 1] = pos[src * 3 + 1] - t.skirt; pos[o * 3 + 2] = pos[src * 3 + 2]; o++; }
    t.geo.attributes.position.needsUpdate = true;
    t.bLat = origin.lat; t.bLon = origin.lon;
  }
  t.mesh.position.set(c.x, 0, c.z);
  t.over = origin.ver;
}
function disposeTile(t) {
  if (t.mesh) { terrainGroup.remove(t.mesh); t.geo.dispose(); if (t.mesh.material !== fallbackMat) t.mesh.material.dispose(); }
  releaseTex(t.tex); t.tex = null; t.mesh = null; t.st = -1; tiles.delete(t.k);
}

function updateTerrain(camPos, now) {
  const g = toGeo(camPos.x, camPos.z);
  const lod = settingsRef.lod;
  const imgMax = Math.min(settingsRef.maxZ, (IMG[settingsRef.imagery] || IMG.esri).max);
  const meshMax = Math.max(imgMax, 15);
  // Quadtree walk. A tile is only replaced by its four children once all four are loaded, so a tile is never
  // swapped back and forth between a coarse ancestor and its own detail while neighbours stream in (that was
  // the flicker). Split/merge distances differ (hysteresis) so tiles at the LOD boundary don't toggle.
  const render = new Set();
  let loading = 0, desired = 0;
  const want = t => {
    t.used = now;
    if (t.st === 2) return true;
    if (t.st === 0) loadTile(t);
    else if (t.st === 1) { const nn = performance.now(); if (t.texE) t.texE.want = nn; if (t.elevE) t.elevE.want = nn; }
    loading++;
    return false;
  };
  const traverse = t => {
    // nearest point of tile to camera
    const la = Math.min(t.n, Math.max(t.s, g.lat)), lo = Math.min(t.e, Math.max(t.w, g.lon));
    const dh = Math.hypot(wrap(lo - g.lon) * MPD * Math.cos(la * D2R), (la - g.lat) * MPD);
    const dv = Math.max(0, camPos.y - (t.st === 2 ? t.hmax : 0));
    const d = Math.hypot(dh, dv);
    t.prio = Math.min(4, d / t.size) * 0.25;
    desired++;
    if (!want(t)) return;            // only a root tile can get here unloaded: wait for it
    t.split = t.z < meshMax && d < lod * t.size * (t.split ? 1.15 : 1);
    if (t.split) {
      const kids = [0, 1, 2, 3].map(c => getTile(t.z + 1, t.x * 2 + (c & 1), t.y * 2 + (c >> 1)));
      let all = true;
      for (const k of kids) if (k.st !== 2) { k.prio = Math.min(4, d / k.size) * 0.25 - 0.1; all = want(k) && all; }
      if (all) { desired--; for (const k of kids) traverse(k); return; }
    }
    render.add(t);
  };
  const RZ = 5, n = 2 ** RZ, cx = Math.floor(lon2tx(g.lon, RZ)), cy = Math.floor(lat2ty(Math.max(-84, Math.min(84, g.lat)), RZ));
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const y = cy + dy; if (y < 0 || y >= n) continue;
    traverse(getTile(RZ, ((cx + dx) % n + n) % n, y));
  }
  for (const t of tiles.values()) {
    if (!t.mesh) continue;
    const vis = render.has(t);
    if (vis && t.over !== origin.ver) placeTile(t, false);
    t.mesh.visible = vis;
  }
  // eviction
  if (tiles.size > 900) for (const t of [...tiles.values()]) if (now - t.used > 20 && t.z > RZ && t.st !== 1) disposeTile(t);
  lastStats = { tiles: render.size, loading, desired };
  // keep fine elevation near the camera for physics
  const ex = Math.floor(lon2tx(g.lon, 12)), ey = Math.floor(lat2ty(g.lat, 12));
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) loadElev(12, ex + dx, ey + dy, 0);
}
export const terrainStats = () => lastStats;

// ---------------- runway meshes ----------------
const rwMeshes = new Map();
let rwGroup, lightsOn = false;
function runwayTexture(rw) {
  const W = 128, H = 2048, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const mPerPx = rw.len / H, wpx = W;
  x.fillStyle = rw.grass ? '#5d7340' : '#3b3d3f'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 1400; i++) { x.fillStyle = `rgba(${rw.grass ? '40,60,30' : '255,255,255'},${Math.random() * 0.05})`; x.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 6, 2 + Math.random() * 20); }
  if (rw.grass) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
  // tyre marks near touchdown zones
  for (const end of [0, 1]) for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(15,15,15,0.18)'; const yy = end ? H - (300 + Math.random() * 500) / mPerPx : (300 + Math.random() * 500) / mPerPx; x.fillRect(W / 2 - 25 + Math.random() * 50, yy, 3, 30 + Math.random() * 120); }
  x.fillStyle = '#f2f2ee';
  const px = m => m / (rw.w / W); // across metres → px
  x.fillRect(px(1), 0, px(0.9), H); x.fillRect(W - px(1.9), 0, px(0.9), H);
  for (let y = 400 / mPerPx; y < H - 400 / mPerPx; y += 50 / mPerPx) x.fillRect(W / 2 - px(0.45), y, px(0.9), 30 / mPerPx);
  const keys = rw.w > 40 ? 12 : rw.w > 28 ? 8 : 6, kw = (W - px(6)) / (keys * 2);
  const label = (txt, atBottom) => {
    x.save(); x.translate(W / 2, atBottom ? H - 70 / mPerPx : 70 / mPerPx); if (!atBottom) x.rotate(Math.PI);
    x.scale(1, 18 / mPerPx / 30); x.font = `600 ${Math.min(52, W * 0.42)}px "IBM Plex Mono", monospace`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(txt.replace(/^0(?=\d)/, '').length ? txt : '', 0, 0); x.restore();
  };
  for (const end of [0, 1]) {
    const y0 = end ? H - 6 / mPerPx - 30 / mPerPx : 6 / mPerPx;
    for (let k = 0; k < keys; k++) { x.fillRect(px(3) + k * kw * 2 + (k >= keys / 2 ? kw : 0) - kw / 2, y0, kw, 30 / mPerPx); }
    // aiming point and touchdown zone markers
    const ap = end ? H - 400 / mPerPx : 400 / mPerPx;
    x.fillRect(W * 0.18, ap - (end ? 0 : 45 / mPerPx), W * 0.16, 45 / mPerPx); x.fillRect(W * 0.66, ap - (end ? 0 : 45 / mPerPx), W * 0.16, 45 / mPerPx);
    for (const dm of [150, 300, 600, 750]) { const yy = end ? H - dm / mPerPx : dm / mPerPx; x.fillRect(W * 0.2, yy, W * 0.08, 22 / mPerPx); x.fillRect(W * 0.72, yy, W * 0.08, 22 / mPerPx); }
  }
  label(rw.id1 || '', true); label(rw.id2 || '', false);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; return t;
}
function buildRunwayMesh(rw) {
  if (rw.e1 == null) rw.e1 = rw.e2 = rawElev((rw.lat1 + rw.lat2) / 2, (rw.lon1 + rw.lon2) / 2);
  const g = new THREE.PlaneGeometry(rw.w, rw.len, 1, 32); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uvs = g.attributes.uv;
  // follow the same flattened surface the terrain uses (crossing runways at an airport blend into each other),
  // and give each runway its own small lift so two crossing runways never share a depth and fight
  const lift = 0.22 + (rw.idx % 5) * 0.04;
  for (let i = 0; i < p.count; i++) {
    const v = uvs.getY(i), lat = rw.lat1 + (rw.lat2 - rw.lat1) * v, lon = rw.lon1 + wrap(rw.lon2 - rw.lon1) * v;
    p.setY(i, heightAt(lat, lon) + lift);
  }
  g.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ map: runwayTexture(rw) });
  const m = new THREE.Mesh(g, mat); m.renderOrder = 1;
  // lights
  const lp = [], lc = [];
  const step = 60, n = Math.floor(rw.len / step);
  const push = (al, ac, col) => { lp.push(al, ac); lc.push(col); };
  for (let i = 0; i <= n; i++) { const al = i * rw.len / n; push(al, rw.w / 2 + 1.5, 0xfff3d6); push(al, -rw.w / 2 - 1.5, 0xfff3d6); }
  for (let k = -6; k <= 6; k++) { push(-2, k * rw.w / 12, 0x40ff60); push(rw.len + 2, k * rw.w / 12, 0xff3030); }
  for (let i = 1; i <= 30; i++) push(-i * 30, 0, 0xfff8e0), push(-i * 30, 4, i % 5 === 0 ? 0xfff8e0 : 0x000000), push(-i * 30, -4, i % 5 === 0 ? 0xfff8e0 : 0x000000);
  rw.lightsLocal = { lp, lc };
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(lc.length * 3), 3));
  const colArr = new Float32Array(lc.length * 3); lc.forEach((c, i) => { const cc = new THREE.Color(c); colArr.set([cc.r, cc.g, cc.b], i * 3); });
  lg.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  const pts = new THREE.Points(lg, new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, map: glowTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  pts.frustumCulled = false;
  // PAPI on the left of each threshold
  const papi = [];
  for (const end of [1, 2]) for (let i = 0; i < 4; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.scale.setScalar(5); papi.push({ s, end, i }); rwGroup.add(s);
  }
  const o = { m, pts, papi, rw };
  rwGroup.add(m); rwGroup.add(pts);
  placeRunway(o);
  return o;
}
function placeRunway(o) {
  const rw = o.rw, a = toLocal(rw.lat1, rw.lon1), b = toLocal(rw.lat2, rw.lon2);
  const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
  o.m.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2); o.m.rotation.y = Math.atan2(-dx, -dz);
  const { lp } = rw.lightsLocal, arr = o.pts.geometry.attributes.position.array;
  for (let i = 0; i < lp.length / 2; i++) {
    const al = lp[i * 2], ac = lp[i * 2 + 1];
    arr[i * 3] = a.x + ux * al - uz * ac; arr[i * 3 + 2] = a.z + uz * al + ux * ac; arr[i * 3 + 1] = heightLocal(arr[i * 3], arr[i * 3 + 2]) + 0.6;
  }
  o.pts.geometry.attributes.position.needsUpdate = true;
  for (const p of o.papi) {
    const al = p.end === 1 ? 300 : rw.len - 300, side = p.end === 1 ? -1 : 1, ac = side * (rw.w / 2 + 15 + p.i * 9);
    const px = a.x + ux * al - uz * ac, pz = a.z + uz * al + ux * ac;
    p.s.position.set(px, heightLocal(px, pz) + 1.2, pz);
  }
  o.over = origin.ver;
}
function updateRunways(camPos) {
  const g = toGeo(camPos.x, camPos.z);
  const near = new Set();
  for (let a = -1; a <= 1; a++) for (let o = -1; o <= 1; o++) for (const rw of runwaysNear(g.lat + a * 0.5, g.lon + o * 0.5)) near.add(rw);
  for (const rw of near) {
    const d = distGeo(g, { lat: (rw.lat1 + rw.lat2) / 2, lon: (rw.lon1 + rw.lon2) / 2 });
    if (d < 45000 && !rwMeshes.has(rw.idx)) { if (hasElev(rw.lat1, rw.lon1) || rw.eKnown) rwMeshes.set(rw.idx, buildRunwayMesh(rw)); }
  }
  for (const [k, o] of rwMeshes) {
    const rw = o.rw, d = distGeo(g, { lat: (rw.lat1 + rw.lat2) / 2, lon: (rw.lon1 + rw.lon2) / 2 });
    if (d > 60000) { rwGroup.remove(o.m); rwGroup.remove(o.pts); o.m.geometry.dispose(); o.m.material.map.dispose(); o.m.material.dispose(); o.pts.geometry.dispose(); for (const p of o.papi) rwGroup.remove(p.s); rwMeshes.delete(k); continue; }
    if (o.over !== origin.ver) placeRunway(o);
    o.pts.visible = lightsOn || d < 0; o.pts.material.size = lightsOn ? 5 : 3;
    // PAPI colours from the camera's glide angle
    for (const p of o.papi) {
      const dx = camPos.x - p.s.position.x, dz = camPos.z - p.s.position.z, dh = Math.hypot(dx, dz);
      const ang = Math.atan2(camPos.y - p.s.position.y, dh) / D2R;
      const thr = [3.5, 3.17, 2.83, 2.5][p.i];
      p.s.material.color.set(ang > thr ? 0xffffff : 0xff2020);
      p.s.scale.setScalar(Math.max(3, dh * 0.0025));
      p.s.visible = dh < 15000;
    }
  }
}

// ---------------- OSM buildings, roads, cars, trees (osm.js) ----------------
export { buildingHit, obstacleHits, blast, breakTree, breakBuilding, ensureAirportHangars, setFx, osmStats, groundVehicles, vehicleName, hitVehicle, fuelStations, fuelStationsOnline, streetSpot, streetName, pedestrianCount } from './osm.js';

// ---------------- ships ----------------
let ships = [], shipGroup, shipTarget = 0;
const CIV = ['container', 'container', 'tanker', 'bulk', 'cruise', 'ferry', 'fishing', 'fishing', 'yacht', 'yacht'];
function wakeMesh(L, B) {
  const g = new THREE.BufferGeometry();
  const l = L * 4;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-B * 0.5, 0, -L * 0.45, B * 0.5, 0, -L * 0.45, B * 3, 0, l, -B * 0.5, 0, -L * 0.45, B * 3, 0, l, -B * 3, 0, l], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2));
  const c = document.createElement('canvas'); c.width = 32; c.height = 128; const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.75)');
  x.fillStyle = gr; x.fillRect(0, 0, 32, 128);
  const t = new THREE.CanvasTexture(c);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.7 }));
}
export function addShip(type, x, z, hdg, extra = {}) {
  const m = buildShip(type); const T = SHIP_TYPES[type];
  const g = new THREE.Group(); g.add(m);
  const wk = wakeMesh(T.L, T.B); wk.position.y = 0.3; g.add(wk);
  g.position.set(x, SEA, z); g.rotation.y = hdg;
  shipGroup.add(g);
  const s = { type, g, hdg, sp: T.speed * (0.6 + Math.random() * 0.5), L: T.L, B: T.B, H: T.H, check: 0, ...extra };
  ships.push(s); return s;
}
export function removeShip(s) { shipGroup.remove(s.g); s.g.traverse(o => { if (o.geometry) o.geometry.dispose(); }); ships = ships.filter(q => q !== s); }
export const allShips = () => ships;
export function findWater(cx, cz, rmin, rmax, tries = 40) {
  for (let i = 0; i < tries; i++) {
    const a = Math.random() * Math.PI * 2, r = rmin + Math.random() * (rmax - rmin);
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, g = toGeo(x, z);
    if (rawElev(g.lat, g.lon, 10) < -15) return { x, z };
  }
  return null;
}
function updateShips(dt, camPos, now) {
  for (const s of ships) {
    s.g.position.x += -Math.sin(s.hdg) * s.sp * dt; s.g.position.z += -Math.cos(s.hdg) * s.sp * dt;
    s.g.rotation.y = s.hdg;
    s.g.rotation.z = Math.sin(now * 0.4 + s.L) * 0.6 / Math.max(5, s.L * 0.3);
    s.g.rotation.x = Math.sin(now * 0.31 + s.B) * 0.3 / Math.max(5, s.L * 0.3);
    if (now > s.check) {
      s.check = now + 4;
      const ax = s.g.position.x - Math.sin(s.hdg) * (s.L + 600), az = s.g.position.z - Math.cos(s.hdg) * (s.L + 600), g = toGeo(ax, az);
      if (rawElev(g.lat, g.lon) > -3) s.hdg += Math.PI * (0.6 + Math.random() * 0.8);
    }
  }
  // civilian population
  const civ = ships.filter(s => !s.mil);
  for (const s of civ) if (Math.hypot(s.g.position.x - camPos.x, s.g.position.z - camPos.z) > 45000) removeShip(s);
  if (civ.length < shipTarget && Math.random() < 0.2) {
    const p = findWater(camPos.x, camPos.z, 2000, 30000, 6);
    if (p) addShip(CIV[Math.floor(Math.random() * CIV.length)], p.x, p.z, Math.random() * Math.PI * 2);
  }
}

// ---------------- air traffic ----------------
let traffic = [], trafficTarget = 0, trafficBuild = null;
export const allTraffic = () => traffic;
export function setTrafficBuilder(fn) { trafficBuild = fn; }
function updateTraffic(dt, camPos) {
  for (const t of traffic) {
    t.pos.addScaledVector(t.vel, dt);
    t.obj.position.copy(t.pos);
    if (t.pos.distanceTo(camPos) > 70000) t.dead = true;
  }
  traffic = traffic.filter(t => { if (t.dead) { scene.remove(t.obj); return false; } return true; });
  if (traffic.length < trafficTarget && trafficBuild && Math.random() < 0.05) {
    const t = trafficBuild(camPos);
    if (t) { traffic.push(t); scene.add(t.obj); }
  }
}

// ---------------- sky, sun, clouds ----------------
let scene, sky, sun, hemi, cloudGroup, clouds = [], cloudCfg = { cover: 2, base: 1400 };
export const env = { hour: 13, vis: 80000, fog: null, horizon: new THREE.Color(), zenith: new THREE.Color(), day: 1, sunDir: new THREE.Vector3(), inCloud: 0 };
// Cumulus clouds: clusters of sphere-lit soft puffs drawn as instanced billboards, sorted back to front.
function puffTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), id = x.createImageData(S, S);
  const rnd = []; for (let i = 0; i < 64 * 64; i++) rnd.push(Math.random());
  const vn = (px, py, f) => { const gx = px * f, gy = py * f, x0 = Math.floor(gx), y0 = Math.floor(gy), tx = gx - x0, ty = gy - y0, s = v => v * v * (3 - 2 * v);
    const r = (a, b) => rnd[((a & 63) * 64 + (b & 63))]; const a = r(x0, y0) + (r(x0 + 1, y0) - r(x0, y0)) * s(tx), b = r(x0, y0 + 1) + (r(x0 + 1, y0 + 1) - r(x0, y0 + 1)) * s(tx); return a + (b - a) * s(ty); };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = i / S * 2 - 1, v = j / S * 2 - 1, r = Math.hypot(u, v);
    let n = 0, amp = 0.5, fr = 4; for (let o = 0; o < 5; o++) { n += vn(i / S, j / S, fr) * amp; amp *= 0.5; fr *= 2; }
    const a = Math.max(0, Math.min(1, (1 - r) * 1.6 - 0.15 + (n - 0.5) * 0.9));
    const k = (j * S + i) * 4; id.data[k] = id.data[k + 1] = id.data[k + 2] = 255; id.data[k + 3] = Math.round(a * a * 255);
  }
  x.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c); return t;
}
let cloudMesh = null, cloudFrame = 0;
const cloudUni = { uTex: { value: null }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uBase: { value: new THREE.Color() }, uFogCol: { value: new THREE.Color() }, uFogDens: { value: 0.00004 } };
function makeCloudMesh(n) {
  const g = new THREE.InstancedBufferGeometry();
  const q = new THREE.PlaneGeometry(1, 1);
  g.index = q.index; g.setAttribute('position', q.attributes.position);
  g.setAttribute('offset', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('pinfo', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); // size, height fraction, random
  const m = new THREE.ShaderMaterial({
    uniforms: cloudUni, transparent: true, depthWrite: false,
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 offset; attribute vec3 pinfo;
      varying vec2 vUv; varying float vH; varying float vFog; varying float vNear; varying vec3 vR; varying vec3 vU; varying vec3 vF; varying float vRot;
      uniform float uFogDens;
      void main() {
        vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = offset + (camR * position.x + camU * position.y) * pinfo.x;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        vUv = position.xy * 2.0; vH = pinfo.y; vRot = pinfo.z * 6.2831;
        float d = length(mv.xyz);
        vFog = 1.0 - exp(-uFogDens * d);
        vNear = smoothstep(pinfo.x * 0.25, pinfo.x * 0.9, d);
        vR = camR; vU = camU; vF = normalize(cameraPosition - offset);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uTex; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uAmb; uniform vec3 uBase; uniform vec3 uFogCol;
      varying vec2 vUv; varying float vH; varying float vFog; varying float vNear; varying vec3 vR; varying vec3 vU; varying vec3 vF; varying float vRot;
      void main() {
        #include <logdepthbuf_fragment>
        float r2 = dot(vUv, vUv); if (r2 > 1.0) discard;
        float cs = cos(vRot), sn = sin(vRot);
        vec2 tuv = vec2(cs * vUv.x - sn * vUv.y, sn * vUv.x + cs * vUv.y) * 0.5 + 0.5;
        float a = texture2D(uTex, tuv).a;
        vec3 n = normalize(vR * vUv.x + vU * vUv.y + vF * sqrt(1.0 - r2));
        float lam = clamp(dot(n, uSun) * 0.55 + 0.45, 0.0, 1.0);
        float h = clamp(vH + vUv.y * 0.18, 0.0, 1.0);
        vec3 shadow = mix(uBase, uAmb, smoothstep(0.0, 0.7, h));
        vec3 col = mix(shadow, uSunCol, lam * mix(0.55, 1.0, h));
        float toward = pow(max(dot(-vF, uSun), 0.0), 6.0);
        col += uSunCol * toward * (1.0 - a) * 0.6;
        col = mix(col, uFogCol, vFog);
        float alpha = a * vNear * (1.0 - vFog * 0.6);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.count = n;
  return mesh;
}
export function setClouds(cover, baseM) {
  cloudCfg = { cover, base: baseM };
  if (cloudMesh) { cloudGroup.remove(cloudMesh); cloudMesh.geometry.dispose(); cloudMesh = null; }
  clouds = [];
  const nc = [0, 45, 110, 190, 300][cover] || 0;
  const puffs = [];
  for (let i = 0; i < nc; i++) {
    const Wc = (cover >= 3 ? 700 : 350) + Math.random() ** 1.5 * (cover >= 3 ? 2200 : 1500), Hc = Wc * (0.45 + Math.random() * 0.35) * (cover >= 4 ? 0.6 : 1);
    const c = { x: (Math.random() - 0.5) * 60000, z: (Math.random() - 0.5) * 60000, y: baseM + Math.random() * 150, W: Wc, H: Hc, p0: puffs.length };
    const np = Math.min(40, Math.round(10 + Wc / 70));
    for (let k = 0; k < np; k++) {
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * Wc * 0.45;
      const dome = 1 - (rr / (Wc * 0.5)) ** 2, yy = Math.random() ** 0.8 * Hc * Math.max(0.15, dome);
      const size = Wc * (0.28 + Math.random() * 0.22) * (1 - 0.35 * yy / Hc);
      puffs.push({ c, lx: Math.cos(a) * rr, lz: Math.sin(a) * rr * 0.8, ly: Math.max(size * 0.28, yy), size, h: yy / Hc, rnd: Math.random() });
    }
    c.np = np; clouds.push(c);
  }
  cloudPuffs = puffs;
  if (!puffs.length) return;
  if (!cloudUni.uTex.value) cloudUni.uTex.value = puffTexture();
  cloudMesh = makeCloudMesh(puffs.length); cloudGroup.add(cloudMesh);
  cloudFrame = 0;
}
let cloudPuffs = [], cloudOrder = [];
function updateClouds(camPos) {
  let inside = 0;
  for (const c of clouds) {
    if (c.x - camPos.x > 30000) c.x -= 60000; else if (camPos.x - c.x > 30000) c.x += 60000;
    if (c.z - camPos.z > 30000) c.z -= 60000; else if (camPos.z - c.z > 30000) c.z += 60000;
    const dx = (camPos.x - c.x) / (c.W * 0.5), dz = (camPos.z - c.z) / (c.W * 0.45), dy = (camPos.y - c.y - c.H * 0.4) / (c.H * 0.6);
    const d = Math.hypot(dx, dy, dz); if (d < 1) inside = Math.max(inside, 1 - d);
  }
  env.inCloud += (Math.min(1, inside * 2.5) - env.inCloud) * 0.1;
  // lighting
  const day = env.day, sd = env.sunDir;
  cloudUni.uSun.value.copy(sd);
  const warm = Math.max(0, 1 - Math.abs(sd.y - 0.05) / 0.25);
  cloudUni.uSunCol.value.setRGB(1.0, 1.0 - warm * 0.18, 1.0 - warm * 0.35).multiplyScalar(0.25 + 0.95 * day);
  cloudUni.uAmb.value.setRGB(0.70, 0.75, 0.84).multiplyScalar(0.2 + 0.8 * day);
  cloudUni.uBase.value.setRGB(0.42, 0.46, 0.53).multiplyScalar(0.2 + 0.8 * day);
  cloudUni.uFogCol.value.copy(env.horizon);
  cloudUni.uFogDens.value = 1.2 / env.vis;
  if (!cloudMesh) return;
  // back-to-front order, refreshed every few frames
  if (cloudFrame++ % 6 === 0) {
    const n = cloudPuffs.length;
    if (cloudOrder.length !== n) cloudOrder = Array.from({ length: n }, (_, i) => i);
    const dist = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = cloudPuffs[i], c = p.c; const x = c.x + p.lx - camPos.x, y = c.y + p.ly - camPos.y, z = c.z + p.lz - camPos.z; dist[i] = x * x + y * y + z * z; }
    cloudOrder.sort((a, b) => dist[b] - dist[a]);
    const off = cloudMesh.geometry.attributes.offset, inf = cloudMesh.geometry.attributes.pinfo;
    for (let k = 0; k < n; k++) {
      const p = cloudPuffs[cloudOrder[k]], c = p.c;
      off.array[k * 3] = c.x + p.lx; off.array[k * 3 + 1] = c.y + p.ly; off.array[k * 3 + 2] = c.z + p.lz;
      inf.array[k * 3] = p.size; inf.array[k * 3 + 1] = p.h; inf.array[k * 3 + 2] = p.rnd;
    }
    off.needsUpdate = true; inf.needsUpdate = true;
  }
}
export function setTime(hour) {
  if (env.uw) waterLight(0);
  env.hour = hour;
  const el = Math.sin((hour - 6) / 12 * Math.PI) * 62, az = (hour / 24) * 360 - 180 + 180;
  const e = el * D2R, a = (90 + (hour - 6) * 15) * D2R;
  env.sunDir.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
  const day = THREE.MathUtils.clamp((el + 6) / 22, 0, 1), dusk = Math.max(0, 1 - Math.abs(el - 2) / 12) * (el > -8 ? 1 : 0);
  env.day = 0.08 + 0.92 * day;
  const zen = new THREE.Color('#2f62a8').lerp(new THREE.Color('#04070f'), 1 - day);
  const hor = new THREE.Color('#bcd2e6').lerp(new THREE.Color('#121a28'), 1 - day).lerp(new THREE.Color('#e49a5c'), dusk * 0.6);
  env.zenith.copy(zen); env.horizon.copy(hor);
  shared.uDay.value.setRGB(env.day * (1 + dusk * 0.12), env.day * (1 - dusk * 0.05), env.day * (1 - dusk * 0.12) + (1 - day) * 0.05);
  shared.uSun.value.copy(env.sunDir);
  sun.position.copy(env.sunDir).multiplyScalar(1000); sun.intensity = 2.6 * day + 0.05;
  sun.color.set(dusk > 0.3 ? '#ffd2a0' : '#fff6e8');
  hemi.intensity = 0.25 + 0.9 * day; hemi.color.copy(zen).lerp(new THREE.Color(1, 1, 1), 0.5); hemi.groundColor.set('#5a5244').multiplyScalar(0.3 + 0.7 * day);
  sky.material.uniforms.uZen.value.copy(zen); sky.material.uniforms.uHor.value.copy(hor); sky.material.uniforms.uSun.value.copy(env.sunDir);
  sky.material.uniforms.uSunCol.value.set(dusk > 0.3 ? '#ffb070' : '#fff3dc').multiplyScalar(day > 0 || el > -3 ? 1 : 0);
  lightsOn = day < 0.55;
  scene.fog.color.copy(hor);
}
export function setVisibility(km) { env.vis = km * 1000; }
// under water the terrain shows only its tile skirts hanging below sea level (the sea bed is drawn separately)
export function setTerrainVisible(v) { if (terrainGroup) terrainGroup.visible = v; }
// daylight under water: dimmer with depth (about a third per 30 m) and filtered to blue-green; 0 restores it
export function waterLight(depth) {
  if (!(depth > 0)) { if (env.uw) { sun.intensity = env.uw.si; hemi.intensity = env.uw.hi; sun.color.copy(env.uw.sc); hemi.color.copy(env.uw.hc); hemi.groundColor.copy(env.uw.gc); env.uw = null; } return; }
  if (!env.uw) env.uw = { si: sun.intensity, hi: hemi.intensity, sc: sun.color.clone(), hc: hemi.color.clone(), gc: hemi.groundColor.clone() };
  const k = Math.exp(-depth / 30);
  sun.intensity = env.uw.si * k * 0.75; hemi.intensity = env.uw.hi * (0.12 + 0.6 * k);
  sun.color.setRGB(0.5, 0.88, 1.0); hemi.color.setRGB(0.25, 0.62, 0.75); hemi.groundColor.setRGB(0.02, 0.08, 0.1);
}

export function init(sc) {
  scene = sc;
  terrainGroup = new THREE.Group(); scene.add(terrainGroup);
  rwGroup = new THREE.Group(); scene.add(rwGroup);
  OSM.initOsm(scene);
  initLandmarks(scene);
  shipGroup = new THREE.Group(); scene.add(shipGroup);
  cloudGroup = new THREE.Group(); scene.add(cloudGroup);
  scene.fog = new THREE.FogExp2(0xbcd2e6, 0.00002);
  sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false,
    uniforms: { uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uAlt: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p; }`,
    fragmentShader: `uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uSun; uniform vec3 uSunCol; uniform float uAlt; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); float dip = -0.035 * sqrt(uAlt / 1000.0 + 0.001); float h = d.y - dip;
        vec3 zen = uZen * (1.0 - 0.55 * smoothstep(8000.0, 30000.0, uAlt));
        vec3 c = h > 0.0 ? mix(uHor, zen, pow(min(1.0, h * 1.6), 0.55)) : mix(uHor, uHor * 0.55, min(1.0, -h * 6.0));
        float sd = max(dot(d, uSun), 0.0);
        c += uSunCol * (pow(sd, 1600.0) * 30.0 + pow(sd, 90.0) * 0.4 + pow(sd, 8.0) * 0.12);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -100; sky.frustumCulled = false; sky.scale.setScalar(100000); scene.add(sky);
  sun = new THREE.DirectionalLight(0xffffff, 2.5); scene.add(sun); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  hemi = new THREE.HemisphereLight(0xbcd2e6, 0x5a5244, 0.9); scene.add(hemi);
}

export function setDensity(s) { shipTarget = s.ships; trafficTarget = s.air; OSM.setCarDensity(s.cars); }

export function update(dt, camera, opts) {
  const now = performance.now() / 1000;
  shared.uTime.value = now;
  const cp = camera.position;
  sky.position.copy(cp); sky.material.uniforms.uAlt.value = Math.max(0, cp.y);
  // sun shadows follow the player's aircraft (self-shadowing: wings on fuselage, etc.)
  const sf = env.shadowFocus || cp, sr = env.shadowRadius || 30;
  sun.target.position.copy(sf); sun.position.copy(sf).addScaledVector(env.sunDir, sr * 4);
  const sc = sun.shadow.camera;
  if (sc.right !== sr) { sc.left = -sr; sc.right = sr; sc.top = sr; sc.bottom = -sr; sc.near = 0.5; sc.far = sr * 8; sc.updateProjectionMatrix(); }
  updateTerrain(cp, now);
  updateRunways(cp);
  OSM.updateOsm(dt, cp, { agl: opts.agl, buildings: opts.buildings, trees: opts.trees, toGeo }, performance.now());
  updateLandmarks(cp, toGeo, opts.buildings !== false);
  updateShips(dt, cp, now);
  updateTraffic(dt, cp);
  updateClouds(cp);
  // haze thins with altitude, thickens in cloud
  const base = 1.9 / env.vis;
  const dens = base * (0.35 + 0.65 * Math.exp(-Math.max(0, cp.y) / 7000));
  scene.fog.density = dens + env.inCloud * 0.004;
  scene.fog.color.copy(env.horizon).lerp(new THREE.Color(0.8, 0.82, 0.85).multiplyScalar(env.day), env.inCloud);
  pump();
}

// Shift all free-moving objects after the floating origin moves.
export function shiftMovers(dx, dz) {
  for (const s of ships) { s.g.position.x -= dx; s.g.position.z -= dz; }
  for (const t of traffic) { t.pos.x -= dx; t.pos.z -= dz; t.obj.position.copy(t.pos); }
  for (const c of clouds) { c.x -= dx; c.z -= dz; }
  cloudFrame = 0;
  OSM.shiftOsm(dx, dz);
}
export function resetDynamic() {
  OSM.resetOsm();
  for (const s of [...ships]) removeShip(s);
  for (const t of traffic) scene.remove(t.obj); traffic = [];
}
export function airportName(ident) { const a = AIRPORT_MAP.get(ident); return a ? a[1] : ''; }
