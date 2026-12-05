// People: the walking player and the pedestrians in the streets. Each person is one skinned mesh (eleven bones, every
// part rigidly bound to one of them), built from its traits: age, sex, build, skin tone, hair and clothing, including
// traditional dress (sari, salwar kameez and kurta, abaya and hijab, thobe and ghutra, the Sikh dastar, dashiki and
// kufi, the West African gele). randomPerson() draws traits weighted by the region of the world.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const AGES = [['child', 'Child'], ['teen', 'Teenager'], ['adult', 'Adult'], ['older', 'Older adult']];
export const SEXES = [['f', 'Woman / girl'], ['m', 'Man / boy']];
export const BUILDS = [['slim', 'Slim'], ['average', 'Average'], ['heavy', 'Heavy']];
export const SKIN = ['#f6dccb', '#efc9a8', '#e0ac85', '#c68b60', '#a8704a', '#8a5537', '#6b3f28', '#4a2b1c'];
export const HAIRS = [['short', 'Short'], ['long', 'Long'], ['bun', 'Bun'], ['ponytail', 'Ponytail'], ['afro', 'Afro / natural'], ['curly', 'Short curls'], ['braids', 'Braids'], ['bald', 'Bald / shaved']];
export const HAIR_COL = [['#1b1714', 'Black'], ['#3b2618', 'Dark brown'], ['#5a3a22', 'Brown'], ['#8a6239', 'Light brown'], ['#c9a36b', 'Blond'], ['#8e3b1f', 'Red'], ['#9a9894', 'Grey'], ['#d8d6d0', 'White']];
export const OUTFITS = [
  ['casual', 'Casual (T-shirt and jeans)'], ['business', 'Business suit'], ['dress', 'Dress'], ['sport', 'Sportswear'], ['school', 'School uniform'], ['hivis', 'Work clothes (hi-vis)'],
  ['sari', 'Sari'], ['salwar', 'Salwar kameez'], ['kurta', 'Kurta pyjama'], ['dastar', 'Kurta with a dastar (Sikh turban)'], ['abaya', 'Abaya and hijab'], ['hijab', 'Modern clothes with a hijab'],
  ['thobe', 'Thobe and ghutra'], ['dashiki', 'Dashiki and kufi'], ['gele', 'Wrapper dress and gele'],
];
// walking and running speeds (m/s) and the height range by age
const AGE = {
  child: { h: [1.05, 1.35], walk: 1.15, run: 3.6 }, teen: { h: [1.5, 1.78], walk: 1.45, run: 5.2 },
  adult: { h: [1.55, 1.92], walk: 1.4, run: 4.6 }, older: { h: [1.5, 1.82], walk: 1.0, run: 2.1 },
};
export function speeds(look) { const a = AGE[look.age] || AGE.adult, k = look.build === 'heavy' ? 0.85 : 1; return { walk: a.walk * (look.build === 'heavy' ? 0.93 : 1), run: a.run * k }; }

const R = (rnd, a) => a[Math.floor(rnd() * a.length)];
const pickW = (rnd, w) => { let s = 0; for (const k in w) s += w[k]; let x = rnd() * s; for (const k in w) { x -= w[k]; if (x <= 0) return k; } return Object.keys(w)[0]; };
export function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------- who you meet where ----------------
function region(lat, lon) {
  if (lat > 5 && lat < 37 && lon > 60 && lon < 93) return 'southasia';
  if (lat > 12 && lat < 38 && lon > 34 && lon < 60) return 'gulf';
  if (lat > 18 && lat < 38 && lon > -18 && lon <= 34) return 'northafrica';
  if (lat > -36 && lat <= 18 && lon > -18 && lon < 52) return 'africa';
  if (lat > 18 && lat < 55 && lon >= 93 && lon < 146) return 'eastasia';
  if (lat > -11 && lat <= 18 && lon >= 93 && lon < 141) return 'seasia';
  if (lat < 33 && lat > -56 && lon > -118 && lon < -34) return 'latam';
  return 'west';   // Europe, North America, Australia: big, mixed cities
}
const SKIN_W = {   // indices into SKIN
  southasia: [0, 0, 1, 3, 4, 3, 1, 0], gulf: [0, 2, 4, 4, 2, 1, 0, 0], northafrica: [0, 2, 4, 4, 2, 1, 0, 0], africa: [0, 0, 0, 0, 1, 3, 5, 4],
  eastasia: [3, 5, 3, 1, 0, 0, 0, 0], seasia: [0, 1, 3, 4, 3, 1, 0, 0], latam: [1, 2, 3, 3, 2, 2, 1, 1], west: [5, 5, 3, 2, 2, 2, 2, 1],
};
const OUT_W = {   // traditional dress where it is everyday wear, a mix everywhere
  southasia: { f: { sari: 28, salwar: 30, casual: 18, dress: 4, business: 6, hijab: 6 }, m: { casual: 38, kurta: 22, dastar: 8, business: 14, hivis: 6, sport: 6 } },
  gulf: { f: { abaya: 55, hijab: 18, casual: 15, business: 6, dress: 3 }, m: { thobe: 50, casual: 28, business: 12, hivis: 6, sport: 4 } },
  northafrica: { f: { hijab: 40, abaya: 12, casual: 30, dress: 6, business: 8 }, m: { casual: 52, thobe: 10, business: 14, hivis: 10, sport: 10 } },
  africa: { f: { gele: 18, dashiki: 10, casual: 34, dress: 18, business: 10, hijab: 8 }, m: { casual: 46, dashiki: 16, business: 16, hivis: 10, sport: 8, thobe: 4 } },
  eastasia: { f: { casual: 46, dress: 18, business: 20, sport: 10 }, m: { casual: 46, business: 28, sport: 12, hivis: 10 } },
  seasia: { f: { casual: 38, hijab: 26, dress: 14, business: 14, sport: 5 }, m: { casual: 52, business: 18, sport: 12, hivis: 12, kurta: 3 } },
  latam: { f: { casual: 48, dress: 20, business: 18, sport: 12 }, m: { casual: 52, business: 20, sport: 14, hivis: 12 } },
  west: { f: { casual: 46, dress: 14, business: 18, sport: 12, hijab: 5, sari: 2, salwar: 2, gele: 1 }, m: { casual: 48, business: 22, sport: 12, hivis: 10, dastar: 2, dashiki: 2, thobe: 1, kurta: 1 } },
};
// The two people everyone is drawn as: a white woman and a white man in casual clothes (fixed seeds, so each always
// looks the same). The player picks one; pedestrians are one or the other at random.
export const LOOKS = {
  f: { age: 'adult', sex: 'f', build: 'average', skin: 1, hair: 'long', hairCol: '#5a3a22', outfit: 'casual', seed: 11, height: 1.67, glasses: false, cane: false },
  m: { age: 'adult', sex: 'm', build: 'average', skin: 1, hair: 'short', hairCol: '#3b2618', outfit: 'casual', seed: 23, height: 1.78, glasses: false, cane: false },
};
export function randomPerson(rnd = Math.random) { return { ...LOOKS[rnd() < 0.5 ? 'f' : 'm'] }; }
// the full mix of ages, builds, backgrounds and dress by region (not used at the moment)
export function variedPerson(rnd = Math.random, lat = 40, lon = 0) {
  const reg = region(lat, lon);
  const age = pickW(rnd, { child: 14, teen: 10, adult: 54, older: 22 }), sex = rnd() < 0.5 ? 'f' : 'm';
  const build = pickW(rnd, age === 'child' ? { slim: 45, average: 45, heavy: 10 } : { slim: 28, average: 46, heavy: 26 });
  const sw = SKIN_W[reg]; let s = 0; const tot = sw.reduce((a, b) => a + b, 0); let x = rnd() * tot, skin = 0; for (; skin < sw.length; skin++) { s += sw[skin]; if (x < s) break; }
  skin = Math.min(SKIN.length - 1, skin);
  let outfit = pickW(rnd, OUT_W[reg][sex]);
  if (age === 'child' && rnd() < 0.45) outfit = rnd() < 0.6 ? 'school' : 'sport';
  if ((age === 'child' || age === 'teen') && /business|hivis/.test(outfit)) outfit = 'casual';
  if (age === 'child' && /sari|abaya|thobe|gele/.test(outfit)) outfit = sex === 'f' ? 'dress' : 'casual';
  // hair: tightly curled hair is likelier with the deeper skin tones; grey with age
  const deep = skin >= 5;
  let hair = sex === 'f' ? pickW(rnd, deep ? { afro: 30, braids: 28, bun: 16, long: 12, ponytail: 8, short: 6 } : { long: 40, bun: 18, ponytail: 18, short: 16, curly: 8 })
    : pickW(rnd, deep ? { curly: 46, bald: 22, afro: 14, short: 14, braids: 4 } : { short: 66, curly: 12, long: 6, bald: 16 });
  if (age === 'older' && sex === 'm' && rnd() < 0.35) hair = 'bald';
  if (age === 'child' && hair === 'bald') hair = 'short';
  let hc = skin <= 2 && reg !== 'eastasia' && reg !== 'southasia' ? R(rnd, ['#1b1714', '#3b2618', '#5a3a22', '#5a3a22', '#8a6239', '#c9a36b', '#c9a36b', '#8e3b1f']) : R(rnd, ['#1b1714', '#1b1714', '#3b2618']);
  if (age === 'older') hc = rnd() < 0.75 ? (rnd() < 0.5 ? '#9a9894' : '#d8d6d0') : hc;
  else if (age === 'adult' && rnd() < 0.12) hc = '#9a9894';
  return { age, sex, build, skin, hair, hairCol: hc, outfit, seed: Math.floor(rnd() * 1e9), height: 0, glasses: age === 'older' ? rnd() < 0.5 : rnd() < 0.18, cane: age === 'older' && rnd() < 0.3 };
}
export const defaultPerson = () => ({ ...LOOKS.f });

// ---------------- clothing palettes ----------------
function clothes(L, rnd) {
  const f = L.sex === 'f', young = L.age === 'child' || L.age === 'teen';
  const tee = ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#ffffff', '#212121', '#6a1b9a', '#ef6c00', '#00838f', '#ad1457', '#9e9e9e', '#795548'];
  const jeans = ['#2b3a55', '#3b4b6b', '#1f2733', '#2a2a2a', '#b59d74', '#58606b'];
  const vivid = ['#c2185b', '#ff8f00', '#00897b', '#6a1b9a', '#d32f2f', '#1565c0', '#2e7d32', '#e65100', '#ad1457', '#f9a825'];
  const shoesC = ['#1a1a1a', '#f2f2f2', '#5d4037', '#424242', '#8d6e63'];
  const o = { top: R(rnd, tee), bottom: R(rnd, jeans), shoes: R(rnd, shoesC), accent: '#d4a017', sleeve: 'short', legs: 'trousers', hem: 0, head: null, headCol: null, extra: [] };
  switch (L.outfit) {
    case 'casual': o.sleeve = rnd() < 0.55 ? 'short' : 'long'; if (f && rnd() < 0.3) { o.legs = 'skirt'; o.bottom = R(rnd, ['#2b3a55', '#212121', '#795548', '#ad1457', '#558b2f']); } if (rnd() < 0.2) o.extra.push('bag'); break;
    case 'business': o.top = R(rnd, ['#1e2430', '#2f3540', '#3a3f47', '#111111', '#4a4038']); o.bottom = o.top; o.sleeve = 'long'; o.shoes = '#141414'; o.extra.push('collar'); if (!f) { o.extra.push('tie'); o.accent = R(rnd, ['#8e1b1b', '#1a3d7c', '#5b2c6f', '#2e5e3a', '#b08d2b']); } else if (rnd() < 0.45) o.legs = 'skirt'; if (rnd() < 0.3) o.extra.push('bag'); break;
    case 'dress': o.top = R(rnd, vivid.concat(['#f5f0e6', '#263238', '#81d4fa'])); o.bottom = o.top; o.legs = 'dress'; o.sleeve = rnd() < 0.5 ? 'short' : 'none'; o.shoes = R(rnd, ['#1a1a1a', '#8d6e63', '#c62828', '#f5f5f5']); break;
    case 'sport': o.top = R(rnd, ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#212121', '#ffffff', '#ff7043']); o.bottom = '#1a1a1a'; o.legs = rnd() < 0.6 ? 'shorts' : 'trousers'; o.shoes = R(rnd, ['#ffffff', '#ff5722', '#2196f3', '#cddc39']); o.sleeve = 'short'; break;
    case 'school': o.top = rnd() < 0.5 ? '#f5f5f5' : R(rnd, ['#1a237e', '#7b1f1f', '#1b5e20', '#37474f']); o.bottom = R(rnd, ['#263238', '#1a237e', '#5d5d5d']); o.legs = f && rnd() < 0.55 ? 'skirt' : young && rnd() < 0.3 ? 'shorts' : 'trousers'; o.sleeve = rnd() < 0.5 ? 'short' : 'long'; o.shoes = '#141414'; o.extra.push('backpack'); if (o.top === '#f5f5f5' && rnd() < 0.5) { o.extra.push('tie'); o.accent = '#1a237e'; } break;
    case 'hivis': o.top = '#c6e000'; o.bottom = '#25324a'; o.sleeve = rnd() < 0.5 ? 'short' : 'long'; o.shoes = '#3e2a1a'; o.extra.push('bands'); if (rnd() < 0.5) { o.head = 'hardhat'; o.headCol = R(rnd, ['#f5f5f5', '#fdd835', '#ff6f00']); } break;
    case 'sari': o.top = R(rnd, vivid); o.bottom = o.top; o.legs = 'robe'; o.hem = 0.03; o.sleeve = 'short'; o.accent = R(rnd, ['#d4a017', '#c9a227', '#ffffff', '#1a237e']); o.blouse = R(rnd, vivid.concat(['#d4a017'])); o.extra.push('pallu', 'border'); o.shoes = '#8d6e63'; break;
    case 'salwar': o.top = R(rnd, vivid.concat(['#f8bbd0', '#b2dfdb', '#fff59d'])); o.bottom = R(rnd, ['#f5f0e6', o.top, '#ffffff', '#212121']); o.legs = 'tunic'; o.sleeve = rnd() < 0.6 ? 'long' : 'short'; o.accent = R(rnd, vivid); o.extra.push('dupatta'); o.shoes = R(rnd, ['#8d6e63', '#d4a017', '#1a1a1a']); break;
    case 'kurta': o.top = R(rnd, ['#f5f0e6', '#ffffff', '#e3f2fd', '#fff8e1', '#e8f5e9', '#cfd8dc']); o.bottom = R(rnd, ['#f5f0e6', '#ffffff', '#cfd8dc']); o.legs = 'tunic'; o.sleeve = 'long'; o.shoes = '#6d4c41'; break;
    case 'dastar': o.top = R(rnd, ['#f5f0e6', '#ffffff', '#e3f2fd', '#cfd8dc', '#fff8e1']); o.bottom = R(rnd, ['#f5f0e6', '#2b3a55', '#ffffff']); o.legs = rnd() < 0.6 ? 'tunic' : 'trousers'; o.sleeve = 'long'; o.head = 'dastar'; o.headCol = R(rnd, ['#0d1b4c', '#ff8f00', '#111111', '#f5f5f5', '#7b1f1f', '#e91e63', '#1565c0', '#2e7d32']); o.shoes = '#3e2a1a'; break;
    case 'abaya': o.top = R(rnd, ['#111111', '#111111', '#1a1a2a', '#2b2320', '#263238']); o.bottom = o.top; o.legs = 'robe'; o.hem = 0.02; o.sleeve = 'long'; o.head = 'hijab'; o.headCol = rnd() < 0.6 ? '#111111' : R(rnd, ['#5d4037', '#37474f', '#880e4f', '#283593', '#f5f0e6']); o.shoes = '#111111'; break;
    case 'hijab': o.sleeve = 'long'; o.head = 'hijab'; o.headCol = R(rnd, ['#880e4f', '#283593', '#f5f0e6', '#5d4037', '#00695c', '#111111', '#ad1457', '#bcaaa4', '#1565c0']); if (rnd() < 0.5) { o.legs = 'robe'; o.hem = 0.04; o.bottom = R(rnd, ['#2b3a55', '#212121', '#5d4037', '#37474f']); } break;
    case 'thobe': o.top = rnd() < 0.85 ? '#f4f4f0' : R(rnd, ['#d7ccc8', '#b0bec5', '#5d4037']); o.bottom = '#f4f4f0'; o.legs = 'robe'; o.hem = 0.02; o.sleeve = 'long'; o.head = rnd() < 0.85 ? 'ghutra' : 'kufi'; o.headCol = rnd() < 0.55 ? '#f7f7f7' : '#c94a4a'; o.shoes = '#6d4c41'; o.extra.push('collar'); break;
    case 'dashiki': o.top = R(rnd, ['#f9a825', '#2e7d32', '#c62828', '#1565c0', '#6a1b9a', '#ef6c00', '#00838f']); o.bottom = rnd() < 0.5 ? o.top : R(rnd, ['#212121', '#b59d74', '#f5f0e6']); o.accent = R(rnd, ['#111111', '#d4a017', '#ffffff', '#c62828']); o.sleeve = rnd() < 0.6 ? 'short' : 'long'; o.legs = f ? 'robe' : 'trousers'; o.hem = 0.05; o.extra.push('embroidery'); if (rnd() < 0.6) { o.head = f ? 'gele' : 'kufi'; o.headCol = rnd() < 0.5 ? o.top : o.accent; } o.shoes = R(rnd, ['#6d4c41', '#1a1a1a', '#d4a017']); break;
    case 'gele': o.top = R(rnd, ['#f9a825', '#2e7d32', '#c62828', '#1565c0', '#6a1b9a', '#ef6c00', '#00838f', '#ad1457']); o.bottom = o.top; o.legs = 'robe'; o.hem = 0.03; o.sleeve = 'short'; o.accent = R(rnd, ['#d4a017', '#111111', '#ffffff']); o.extra.push('embroidery', 'border'); o.head = 'gele'; o.headCol = rnd() < 0.5 ? o.top : o.accent; o.shoes = R(rnd, ['#d4a017', '#6d4c41']); break;
  }
  if (L.age === 'older' && L.outfit === 'casual' && rnd() < 0.5) { o.top = R(rnd, ['#8d6e63', '#607d8b', '#9e9d24', '#5d4037', '#455a64', '#bcaaa4']); o.bottom = R(rnd, ['#5d5d5d', '#4e4237', '#2b3a55', '#b59d74']); o.sleeve = 'long'; }
  return o;
}

// ---------------- geometry ----------------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Color(), Y = new THREE.Vector3(0, 1, 0);
// ---------------- textures ----------------
// One 4×4 atlas, near-white so the vertex colour (skin tone, clothing colour) tints it: 0 skin, 1 woman's face,
// 2 man's face, 3 hair, 4 denim, 5 knitted cotton, 6 leather, 7 wool suiting, 8 plain.
const CELL_REP = [2, 1, 1, 2, 3, 3, 1, 3, 1];
function makeAtlas() {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S * 4; const x = cv.getContext('2d');
  const at = i => [(i % 4) * S, (3 - Math.floor(i / 4)) * S];
  const rnd = mulberry(99);
  const speck = (ox, oy, n, a, sz, dark = 0.5, w = S, h = S, x0 = 0, y0 = 0) => { for (let k = 0; k < n; k++) { const d = rnd() < dark; x.fillStyle = d ? `rgba(0,0,0,${a * rnd()})` : `rgba(255,255,255,${a * rnd()})`; x.fillRect(ox + x0 + rnd() * w, oy + y0 + rnd() * h, 0.6 + rnd() * sz, 0.6 + rnd() * sz); } };
  const blot = (ox, oy, n, col, r0, r1) => { for (let k = 0; k < n; k++) { const cx = ox + rnd() * S, cy = oy + rnd() * S, r = r0 + rnd() * (r1 - r0), g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2); } };
  x.save();
  // 0 skin: faint mottling and pores
  { const [ox, oy] = at(0); x.beginPath(); x.rect(ox, oy, S, S); x.clip(); x.fillStyle = '#f7f5f3'; x.fillRect(ox, oy, S, S); blot(ox, oy, 40, 'rgba(190,110,100,0.07)', 8, 30); blot(ox, oy, 30, 'rgba(255,255,255,0.08)', 6, 20); speck(ox, oy, 5000, 0.07, 1.2, 0.6); x.restore(); x.save(); }
  // 1, 2 faces (the front of the head; uv is remapped so the face fills the cell)
  for (const man of [false, true]) {
    const [ox, oy] = at(man ? 2 : 1); x.beginPath(); x.rect(ox, oy, S, S); x.clip();
    x.drawImage(cv, at(0)[0], at(0)[1], S, S, ox, oy, S, S);
    const cx = ox + 128, ey = oy + 118, P = (px, py) => [ox + px, oy + py];
    const rg = (px, py, r, col, sy = 1) => { x.save(); x.translate(ox + px, oy + py); x.scale(1, sy); const g = x.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(-r, -r, r * 2, r * 2); x.restore(); };
    // volume: darker toward the sides and under the brow, lighter forehead and nose bridge
    const side = x.createLinearGradient(ox, 0, ox + S, 0); side.addColorStop(0, 'rgba(80,40,30,0.28)'); side.addColorStop(0.22, 'rgba(80,40,30,0)'); side.addColorStop(0.78, 'rgba(80,40,30,0)'); side.addColorStop(1, 'rgba(80,40,30,0.28)'); x.fillStyle = side; x.fillRect(ox, oy, S, S);
    for (const s of [-1, 1]) { rg(128 + s * 46, 112, 30, 'rgba(90,45,35,0.22)', 0.6); rg(128 + s * 58, 160, 26, man ? 'rgba(200,90,80,0.08)' : 'rgba(220,90,90,0.16)', 0.8); rg(128 + s * 13, 150, 12, 'rgba(90,45,35,0.18)', 1.6); }
    rg(128, 70, 50, 'rgba(255,255,255,0.12)', 0.6); rg(128, 135, 9, 'rgba(255,255,255,0.18)', 2.2);
    // nostrils and the crease from nose to mouth corner
    x.fillStyle = 'rgba(70,30,25,0.5)'; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(cx + s * 7, oy + 158, 3.2, 1.8, 0, 0, Math.PI * 2); x.fill(); }
    x.strokeStyle = 'rgba(90,45,35,0.16)'; x.lineWidth = 3; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(cx + s * 16, oy + 160); x.quadraticCurveTo(cx + s * 28, oy + 178, cx + s * 24, oy + 196); x.stroke(); }
    // eyelids, creases and lashes around the modelled eyeballs
    for (const s of [-1, 1]) {
      const ex = cx + s * 48;
      x.strokeStyle = 'rgba(40,22,18,0.85)'; x.lineWidth = man ? 2.4 : 3.2; x.beginPath(); x.ellipse(ex, ey + 2, 15, 8, 0, Math.PI * 1.05, Math.PI * 1.95); x.stroke();
      x.strokeStyle = 'rgba(80,40,30,0.35)'; x.lineWidth = 1.6; x.beginPath(); x.ellipse(ex, ey - 2, 16, 10, 0, Math.PI * 1.1, Math.PI * 1.9); x.stroke();
      x.strokeStyle = 'rgba(80,40,30,0.3)'; x.lineWidth = 1.4; x.beginPath(); x.ellipse(ex, ey + 1, 14, 7, 0, Math.PI * 0.15, Math.PI * 0.85); x.stroke();
      if (!man) { x.strokeStyle = 'rgba(20,12,10,0.8)'; x.lineWidth = 1.2; for (let k = 0; k < 7; k++) { const a = Math.PI * (1.15 + k * 0.11), lx = ex + Math.cos(a) * 15, ly = ey + 2 + Math.sin(a) * 8; x.beginPath(); x.moveTo(lx, ly); x.lineTo(lx + Math.cos(a) * 4 + s * 1.5, ly - 4); x.stroke(); } }
      // eyebrow: a tapered arch of short strokes
      for (let k = 0; k < (man ? 70 : 45); k++) {
        const t = rnd(), bx = ex - s * 20 + s * t * 40, by = oy + 92 - Math.sin(t * Math.PI * 0.85 + 0.2) * (man ? 4 : 7) + (rnd() - 0.5) * (man ? 6 : 4) * (1 - t * 0.6);
        x.strokeStyle = `rgba(45,28,20,${0.5 + rnd() * 0.4})`; x.lineWidth = man ? 1.6 : 1.2; x.beginPath(); x.moveTo(bx, by); x.lineTo(bx + s * 4, by - 1.5); x.stroke();
      }
    }
    // lips
    const ly = oy + 198, lw = man ? 22 : 24, lc = man ? 'rgba(160,80,75,0.55)' : 'rgba(185,60,75,0.72)';
    x.fillStyle = lc; x.beginPath(); x.moveTo(cx - lw, ly); x.quadraticCurveTo(cx - lw * 0.5, ly - 8, cx - 3, ly - 6); x.quadraticCurveTo(cx, ly - 4, cx + 3, ly - 6); x.quadraticCurveTo(cx + lw * 0.5, ly - 8, cx + lw, ly); x.quadraticCurveTo(cx, ly + 2, cx - lw, ly); x.fill();
    x.beginPath(); x.moveTo(cx - lw * 0.92, ly + 0.5); x.quadraticCurveTo(cx, ly + (man ? 12 : 15), cx + lw * 0.92, ly + 0.5); x.quadraticCurveTo(cx, ly + 2, cx - lw * 0.92, ly + 0.5); x.fill();
    x.strokeStyle = 'rgba(60,20,20,0.7)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(cx - lw, ly); x.quadraticCurveTo(cx, ly + 3, cx + lw, ly); x.stroke();
    rg(128, 212, 14, 'rgba(255,255,255,0.12)', 0.5);   // lower-lip highlight below
    if (man) {   // shaved stubble on the jaw and upper lip
      x.save(); x.beginPath(); x.ellipse(cx, oy + 215, 80, 60, 0, 0, Math.PI * 2); x.rect(ox, oy + 230, S, 26); x.clip();
      for (let k = 0; k < 5000; k++) { const px = ox + rnd() * S, py = oy + 165 + rnd() * 91; if (Math.abs(py - ly) < 9 && Math.abs(px - cx) < lw + 4) continue; x.fillStyle = `rgba(40,40,55,${0.18 * rnd()})`; x.fillRect(px, py, 1.2, 1.2); }
      x.restore();
    }
    x.restore(); x.save();
  }
  // 3 hair: strands along the length
  { const [ox, oy] = at(3); x.beginPath(); x.rect(ox, oy, S, S); x.clip(); x.fillStyle = '#e2e2e2'; x.fillRect(ox, oy, S, S);
    for (let k = 0; k < 1400; k++) { const px = ox + rnd() * S, l = 30 + rnd() * 120, py = oy + rnd() * S - 40; x.strokeStyle = rnd() < 0.55 ? `rgba(0,0,0,${0.08 + rnd() * 0.22})` : `rgba(255,255,255,${0.1 + rnd() * 0.25})`; x.lineWidth = 0.6 + rnd(); x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + (rnd() - 0.5) * 8, py + l / 2, px + (rnd() - 0.5) * 6, py + l); x.stroke(); }
    x.restore(); x.save(); }
  // 4 denim: twill diagonals, slubs, fading
  { const [ox, oy] = at(4); x.beginPath(); x.rect(ox, oy, S, S); x.clip(); x.fillStyle = '#ededed'; x.fillRect(ox, oy, S, S);
    x.lineWidth = 1; for (let i = -S; i < S * 2; i += 3) { x.strokeStyle = `rgba(0,0,0,${0.08 + rnd() * 0.06})`; x.beginPath(); x.moveTo(ox + i, oy); x.lineTo(ox + i - S * 0.5, oy + S); x.stroke(); }
    speck(ox, oy, 2500, 0.18, 2.5, 0.35); blot(ox, oy, 10, 'rgba(255,255,255,0.12)', 20, 60);
    x.restore(); x.save(); }
  // 5 knitted cotton: fine rows, soft folds
  { const [ox, oy] = at(5); x.beginPath(); x.rect(ox, oy, S, S); x.clip(); x.fillStyle = '#f3f3f3'; x.fillRect(ox, oy, S, S);
    for (let y = 0; y < S; y += 2) { x.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.02})`; x.fillRect(ox, oy + y, S, 1); }
    for (let k = 0; k < 7; k++) { const y0 = rnd() * S, g = x.createLinearGradient(ox, oy + y0 - 14, ox, oy + y0 + 14); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.09)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.save(); x.translate(ox + S / 2, oy + y0); x.rotate((rnd() - 0.5) * 0.6); x.translate(-ox - S / 2, -oy - y0); x.fillRect(ox - 40, oy + y0 - 14, S + 80, 28); x.restore(); }
    speck(ox, oy, 1500, 0.06, 1.2); x.restore(); x.save(); }
  // 6 leather
  { const [ox, oy] = at(6); x.beginPath(); x.rect(ox, oy, S, S); x.clip(); x.fillStyle = '#e4e4e4'; x.fillRect(ox, oy, S, S); blot(ox, oy, 12, 'rgba(255,255,255,0.18)', 20, 50); speck(ox, oy, 3000, 0.08, 1.5); x.restore(); x.save(); }
  // 7 wool suiting: fine herringbone
  { const [ox, oy] = at(7); x.beginPath(); x.rect(ox, oy, S, S); x.clip(); x.fillStyle = '#ececec'; x.fillRect(ox, oy, S, S);
    x.lineWidth = 1; for (let c = 0; c < S; c += 8) for (let i = 0; i < S; i += 3) { x.strokeStyle = `rgba(0,0,0,${0.05 + rnd() * 0.05})`; x.beginPath(); const d = (c / 8) % 2 ? 1 : -1; x.moveTo(ox + c, oy + i); x.lineTo(ox + c + 8, oy + i + d * 4); x.stroke(); }
    speck(ox, oy, 1500, 0.07, 1.2); x.restore(); x.save(); }
  // 8 plain
  { const [ox, oy] = at(8); x.fillStyle = '#ffffff'; x.fillRect(ox, oy, S, S); }
  x.restore();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true;
  return t;
}
const personMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, map: makeAtlas() });
personMat.onBeforeCompile = sh => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aAtlas;\nvarying vec3 vAtlas;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvAtlas = aAtlas;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAtlas;').replace('#include <map_fragment>', `
    vec2 auv = vMapUv * vAtlas.z;
    vec2 cuv = (vAtlas.xy + fract(auv) * 0.96 + 0.02) * 0.25;
    diffuseColor *= textureGrad(map, cuv, dFdx(auv) * 0.24, dFdy(auv) * 0.24);`);
};
personMat.customProgramCacheKey = () => 'person-atlas-1';
export const peopleMaterial = personMat;
const BONE = { hips: 0, spine: 1, head: 2, lUp: 3, lFore: 4, rUp: 5, rFore: 6, lThigh: 7, lShin: 8, rThigh: 9, rShin: 10 };

function Builder(cellOf) {
  const geos = [];
  const put = (g, bone, col, pos, rot, scl, cell) => {
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    _e.set(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0);
    _m.compose(_p.set(...(pos || [0, 0, 0])), _q.setFromEuler(_e), _s.set(...(scl || [1, 1, 1])));
    g.applyMatrix4(_m);
    const n = g.attributes.position.count, c = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), at = new Float32Array(n * 3);
    _c.set(col);
    const k = cell ?? cellOf(col), ax = k % 4, ay = Math.floor(k / 4), rep = CELL_REP[k];
    for (let i = 0; i < n; i++) { c[i * 3] = _c.r; c[i * 3 + 1] = _c.g; c[i * 3 + 2] = _c.b; si[i * 4] = bone; sw[i * 4] = 1; at[i * 3] = ax; at[i * 3 + 1] = ay; at[i * 3 + 2] = rep; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setAttribute('aAtlas', new THREE.BufferAttribute(at, 3));
    geos.push(g); return g;
  };
  // a tapered limb from a to b (radii ra, rb), rounded at both ends
  const limb = (a, b, ra, rb, bone, col, caps = true, seg = 10) => {
    _a.set(...a); _b.set(...b); const L = _a.distanceTo(_b) || 0.001;
    const g = new THREE.CylinderGeometry(rb, ra, L, seg, 1, true);
    _q.setFromUnitVectors(Y, _p.copy(_b).sub(_a).normalize());
    const mid = _a.clone().add(_b).multiplyScalar(0.5);
    g.applyQuaternion(_q); g.translate(mid.x, mid.y, mid.z); put(g, bone, col);
    if (caps) { put(new THREE.SphereGeometry(ra, seg, 6), bone, col, a); put(new THREE.SphereGeometry(rb, seg, 6), bone, col, b); }
  };
  const sph = (r, bone, col, pos, scl, rot, ws = 12, hs = 8) => put(new THREE.SphereGeometry(r, ws, hs), bone, col, pos, rot, scl);
  const box = (w, h, d, bone, col, pos, rot) => put(new THREE.BoxGeometry(w, h, d), bone, col, pos, rot);
  // a lathe (radius r at height y) squashed front to back by zs
  const lathe = (prof, bone, col, zs = 1, xs = 1, seg = 16, z0 = 0) => put(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y)), seg), bone, col, [0, 0, z0], null, [xs, 1, zs]);
  // part of a sphere: an opening of 'gap' radians facing forward (-z), from the top down to theta
  const shell = (r, gap, theta0, theta1, bone, col, pos, scl, rot, ws = 20, hs = 10) => {
    const phiStart = 1.5 * Math.PI + gap / 2;
    return put(new THREE.SphereGeometry(r, ws, hs, phiStart, Math.PI * 2 - gap, theta0, theta1 - theta0), bone, col, pos, rot, scl);
  };
  return { geos, put, limb, sph, box, lathe, shell };
}

export function buildPerson(L) {
  const rnd = mulberry(L.seed || 1), ag = AGE[L.age] || AGE.adult, f = L.sex === 'f';
  const child = L.age === 'child', teen = L.age === 'teen', older = L.age === 'older';
  const H = L.height || (ag.h[0] + (ag.h[1] - ag.h[0]) * (f ? 0.15 + rnd() * 0.5 : 0.4 + rnd() * 0.6));
  const g = L.build === 'heavy' ? 1.3 : L.build === 'slim' ? 0.86 : 1;
  const o = clothes(L, rnd), skin = SKIN[L.skin] ?? SKIN[3];
  const skinC = new THREE.Color(skin), lip = '#' + skinC.clone().lerp(new THREE.Color('#7a2e2e'), 0.35).multiplyScalar(0.85).getHexString(), skinD = '#' + skinC.clone().multiplyScalar(0.9).getHexString();
  // proportions (fractions of the height); children have bigger heads and shorter legs
  const hr = H * (child ? 0.082 : teen ? 0.07 : 0.064) * (L.build === 'heavy' ? 1.04 : 1);
  const headC = H - hr * 1.02, neckTop = headC - hr * 0.62, shY = H * (child ? 0.79 : 0.815) - (older ? H * 0.01 : 0);
  const hipY = H * (child ? 0.5 : 0.53), kneeY = H * (child ? 0.26 : 0.285), ankY = H * 0.045, waistY = H * (child ? 0.6 : 0.615), chestY = H * 0.71;
  const sw = H * (child ? 0.1 : f ? 0.104 : 0.118) * (L.build === 'heavy' ? 1.12 : L.build === 'slim' ? 0.95 : 1);
  const hipW = H * (f && !child ? 0.098 : 0.086) * Math.sqrt(g), waistR = H * (f && !child ? 0.066 : 0.074) * g ** 1.25, chestR = sw * 0.84, depth = 0.62 * (L.build === 'heavy' ? 1.12 : 1);
  const legX = hipW * 0.58, thR = H * 0.05 * g ** 0.9, knR = H * 0.031 * Math.sqrt(g), anR = H * 0.02, uaR = H * 0.033 * g ** 0.85, faR = H * 0.026 * Math.sqrt(g), hand = H * 0.024;
  const elbowY = shY - H * 0.185, wristY = shY - H * 0.355, armX = sw + uaR * 0.25;
  const sleeve = o.sleeve, legs = o.legs, top = o.top, bottom = o.bottom;
  // which texture each colour wears
  const cells = new Map([[bottom, /casual|school|sport|hijab/.test(L.outfit) && legs === 'trousers' ? 4 : /business/.test(L.outfit) ? 7 : 5], [top, /business/.test(L.outfit) ? 7 : 5], [o.blouse, 5], [o.headCol, 5], [o.shoes, 6], [L.hairCol || '#2a1a10', 3], [skin, 0], [skinD, 0]]);
  const B = Builder(col => cells.get(col) ?? 8), { put, limb, sph, box, lathe, shell } = B;
  const robe = legs === 'robe' || legs === 'dress' || legs === 'skirt' || legs === 'tunic';
  const hemY = legs === 'robe' ? H * (0.035 + o.hem) : legs === 'dress' || legs === 'skirt' ? kneeY + H * (child ? 0.01 : 0.03) : legs === 'tunic' ? kneeY + H * 0.05 : 0;
  // --- pelvis (hips bone) and torso (spine bone)
  lathe([[0, hipY - H * 0.05], [hipW * 0.75, hipY - H * 0.05], [hipW * 1.02, hipY - H * 0.01], [hipW, hipY + H * 0.03], [waistR * 1.02, waistY]], BONE.hips, robe && legs !== 'tunic' ? (legs === 'robe' ? bottom : top) : legs === 'tunic' ? top : bottom, depth * 1.1);
  const torsoCol = o.outfit === 'sari' ? o.blouse : top;
  lathe([[waistR, waistY - 0.002], [waistR * 0.98 + (chestR - waistR) * 0.3, waistY + H * 0.035], [chestR, chestY], [chestR * 1.02, shY - H * 0.045], [chestR * 0.86, shY - H * 0.008], [H * 0.04, shY + H * 0.016], [0, shY + H * 0.02]], BONE.spine, torsoCol, depth);
  if (f && !child && !teen) for (const s of [-1, 1]) sph(H * 0.036 * Math.sqrt(g), BONE.spine, torsoCol, [s * H * 0.036, chestY - H * 0.002, -chestR * depth * 0.52], [1, 0.92, 0.85], null, 14, 10);   // bust
  if (L.build === 'heavy') sph(H * 0.07, BONE.spine, legs === 'tunic' || robe ? top : torsoCol, [0, waistY + H * 0.025, -waistR * depth * 0.4], [1.3, 0.95, 0.8], null, 16, 10);   // belly
  // shoulders
  for (const s of [-1, 1]) sph(uaR * 1.02, BONE.spine, sleeve === 'none' ? skin : torsoCol, [s * (sw - uaR * 0.6), shY - H * 0.02, 0], [1.1, 0.7, 1.05], [0, 0, s * 0.4], 14, 10);
  // --- neck, head and face
  limb([0, shY - H * 0.01, 0.002], [0, neckTop + hr * 0.1, 0.01], H * (f ? 0.034 : 0.039) * (L.build === 'heavy' ? 1.2 : 1), H * (f ? 0.029 : 0.033) * (L.build === 'heavy' ? 1.15 : 1), BONE.head, skin, false);
  { // the head, its front mapped onto the painted face (±60° around, 45° above and below the eyes' level)
    const g = new THREE.SphereGeometry(hr, 30, 22), uv = g.attributes.uv, cl = v => Math.min(0.99, Math.max(0.01, v));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, cl((uv.getX(i) - 0.75) * 3 + 0.5), cl((uv.getY(i) - 0.5) * 2 + 0.5));
    put(g, BONE.head, skin, [0, headC, 0], null, [0.86 * (L.build === 'heavy' ? 1.05 : 1), 1.02, 0.94], f ? 1 : 2);
  }
  sph(hr * 0.66, BONE.head, skin, [0, headC - hr * 0.45, -hr * 0.12], [0.95 * (L.build === 'heavy' ? 1.12 : 1), 0.72, 0.95]);   // jaw and chin
  const eyeCol = L.skin <= 1 && rnd() < 0.45 ? R(rnd, ['#3d6ea8', '#4f7f5a', '#6b7f8c']) : R(rnd, ['#3a2416', '#2a1a10', '#4a3020']);
  const hc = L.hairCol || '#2a1a10';
  for (const s of [-1, 1]) {
    sph(hr * 0.13, BONE.head, '#f2efe8', [s * hr * 0.33, headC + hr * 0.06, -hr * 0.79], [1, 0.8, 0.7], null, 10, 6);
    sph(hr * 0.075, BONE.head, eyeCol, [s * hr * 0.33, headC + hr * 0.06, -hr * 0.875], [1, 1, 0.5], null, 8, 6);
    sph(hr * 0.035, BONE.head, '#050505', [s * hr * 0.33, headC + hr * 0.06, -hr * 0.905], [1, 1, 0.4], null, 6, 4);
    sph(hr * 0.17, BONE.head, skinD, [s * hr * 0.86, headC - hr * 0.02, hr * 0.02], [0.38, 1, 0.7], null, 8, 6);   // ears
  }
  sph(hr * 0.12, BONE.head, skinD, [0, headC - hr * 0.12, -hr * 0.9], [0.85, 1.35, 1], null, 8, 6);   // nose
  void lip;   // lips are painted on the face
  if (L.sex === 'm' && (L.age === 'adult' || L.age === 'older') && rnd() < (o.outfit === 'dastar' ? 0.95 : o.outfit === 'thobe' ? 0.6 : 0.22))   // beard
    put(new THREE.SphereGeometry(hr * 0.99, 16, 8, Math.PI * 1.5 - 1.25, 2.5, Math.PI * 0.55, Math.PI * 0.33), BONE.head, hc, [0, headC - hr * 0.02, -hr * 0.03], null, [0.88, 1, 0.97]);
  if (L.glasses) for (const s of [-1, 1]) put(new THREE.TorusGeometry(hr * 0.15, hr * 0.022, 6, 14), BONE.head, '#1c1c1c', [s * hr * 0.33, headC + hr * 0.06, -hr * 0.95]);
  // hair (covered heads get their headwear instead)
  const head = o.head;
  if (!head || head === 'hardhat' || head === 'kufi') {
    const tilt = [0.5, 0, 0];
    switch (L.hair) {
      case 'bald': if (older || rnd() < 0.5) shell(hr * 1.02, 2.4, Math.PI * 0.34, Math.PI * 0.56, BONE.head, hc, [0, headC, 0], [0.9, 1.02, 0.97]); break;
      case 'afro': shell(hr * 1.3, 0, 0, Math.PI * 0.6, BONE.head, hc, [0, headC + hr * 0.12, hr * 0.12], [1, 0.95, 1], [0.55, 0, 0]); break;
      case 'curly': shell(hr * 1.1, 0, 0, Math.PI * 0.56, BONE.head, hc, [0, headC + hr * 0.04, hr * 0.03], [0.92, 1, 0.98], tilt); break;
      default: shell(hr * 1.05, 0, 0, Math.PI * 0.57, BONE.head, hc, [0, headC + hr * 0.03, hr * 0.02], [0.9, 1, 0.98], tilt);
    }
    if (L.hair === 'long') put(new THREE.CylinderGeometry(hr * 0.92, hr * 1.05, hr * 1.9 + (f ? H * 0.05 : 0), 18, 1, true, -Math.PI * 0.64, Math.PI * 1.28), BONE.head, hc, [0, headC - hr * 0.75 - (f ? H * 0.025 : 0), hr * 0.12], null, [0.98, 1, 0.92]);   // falls past the shoulders, framing the face
    if (L.hair === 'bun') sph(hr * 0.36, BONE.head, hc, [0, headC + hr * 0.55, hr * 0.75]);
    if (L.hair === 'ponytail') limb([0, headC + hr * 0.25, hr * 0.98], [0, headC - hr * 1.0, hr * 1.25], hr * 0.2, hr * 0.12, BONE.head, hc);
    if (L.hair === 'braids') for (let i = -2; i <= 2; i++) limb([i * hr * 0.25, headC - hr * 0.1, hr * 0.85], [i * hr * 0.3, headC - hr * 1.6, hr * 0.95], hr * 0.07, hr * 0.06, BONE.head, hc, true, 6);
  }
  if (head === 'hijab') {
    shell(hr * 1.13, 1.95, 0, Math.PI * 0.9, BONE.head, o.headCol, [0, headC + hr * 0.02, hr * 0.02], [0.92, 1.04, 1]);
    put(new THREE.CylinderGeometry(hr * 0.95, sw * 0.98, Math.max(0.05, headC - hr * 0.55 - (shY - H * 0.06)), 18, 1, true), BONE.spine, o.headCol, [0, (headC - hr * 0.55 + shY - H * 0.06) / 2, hr * 0.06], null, [1, 1, 0.85]);
  } else if (head === 'ghutra') {
    shell(hr * 1.12, 1.7, 0, Math.PI * 0.72, BONE.head, o.headCol, [0, headC + hr * 0.06, hr * 0.02], [0.93, 1.02, 1]);
    put(new THREE.CylinderGeometry(hr * 1.05, sw * 0.95, headC - shY + H * 0.02, 16, 1, true, -Math.PI * 0.65, Math.PI * 1.3), BONE.spine, o.headCol, [0, (headC + shY) / 2 - H * 0.02, hr * 0.15], null, [1, 1, 0.8]);
    put(new THREE.TorusGeometry(hr * 0.9, hr * 0.075, 6, 20), BONE.head, '#151515', [0, headC + hr * 0.62, hr * 0.06], [Math.PI / 2 + 0.12, 0, 0], [0.95, 1, 1]);
  } else if (head === 'dastar') {
    shell(hr * 1.2, 0, 0, Math.PI * 0.6, BONE.head, o.headCol, [0, headC + hr * 0.2, hr * 0.05], [0.9, 1.05, 1.02], [0.38, 0, 0]);
    for (let i = 0; i < 3; i++) put(new THREE.TorusGeometry(hr * (1.0 - i * 0.12), hr * 0.13, 6, 18), BONE.head, '#' + new THREE.Color(o.headCol).multiplyScalar(0.92 + i * 0.04).getHexString(), [0, headC + hr * (0.28 + i * 0.22), hr * (0.06 - i * 0.02)], [Math.PI / 2 - 0.3 - i * 0.06, 0, 0], [0.92, 1.05, 1]);
  } else if (head === 'kufi') {
    put(new THREE.CylinderGeometry(hr * 0.92, hr * 0.95, hr * 0.5, 16, 1), BONE.head, o.headCol, [0, headC + hr * 0.62, hr * 0.04], [0.08, 0, 0], [0.92, 1, 0.98]);
  } else if (head === 'gele') {
    shell(hr * 1.15, 1.6, 0, Math.PI * 0.62, BONE.head, o.headCol, [0, headC + hr * 0.12, hr * 0.05], [0.95, 1, 1], [0.3, 0, 0]);
    for (let i = 0; i < 3; i++) put(new THREE.TorusGeometry(hr * (1.05 - i * 0.05), hr * 0.18, 6, 18, Math.PI * 1.4), BONE.head, '#' + new THREE.Color(o.headCol).multiplyScalar(0.88 + i * 0.06).getHexString(), [0, headC + hr * (0.6 + i * 0.25), hr * 0.1], [Math.PI / 2 + 0.2 - i * 0.25, 0, i * 0.9], [1.1, 1.2, 1]);
  } else if (head === 'hardhat') {
    shell(hr * 1.14, 0, 0, Math.PI * 0.5, BONE.head, o.headCol, [0, headC + hr * 0.18, 0], [0.95, 0.95, 1.05]);
    put(new THREE.CylinderGeometry(hr * 1.22, hr * 1.22, hr * 0.06, 18), BONE.head, o.headCol, [0, headC + hr * 0.2, -hr * 0.12], null, [0.95, 1, 1.1]);
  }
  // --- clothing details on the torso
  if (o.extra.includes('collar')) for (const s of [-1, 1]) box(H * 0.03, H * 0.045, H * 0.012, BONE.spine, '#f5f5f5', [s * H * 0.018, shY - H * 0.012, -chestR * depth * 0.9], [0.25, 0, s * 0.45]);
  if (o.extra.includes('tie')) { box(H * 0.022, H * 0.15, H * 0.008, BONE.spine, o.accent, [0, shY - H * 0.1, -chestR * depth * 1.0 - H * 0.004], [-0.1, 0, 0]); }
  if (o.extra.includes('bands')) for (const y of [chestY - H * 0.02, chestY + H * 0.045]) put(new THREE.CylinderGeometry(chestR * 1.03, chestR * 1.03, H * 0.014, 18, 1, true), BONE.spine, '#cfd8dc', [0, y, 0], null, [1, 1, depth]);
  if (o.extra.includes('embroidery')) put(new THREE.TorusGeometry(H * 0.045, H * 0.009, 5, 18), BONE.spine, o.accent, [0, shY - H * 0.025, -chestR * depth * 0.6], [Math.PI / 2 - 0.5, 0, 0], [1.3, 1.7, 1]);
  if (o.extra.includes('pallu')) {   // the end of the sari over the left shoulder: across the front and down the back
    put(new THREE.BoxGeometry(H * 0.12, Math.hypot(sw * 1.9, shY - hipY), H * 0.01), BONE.spine, o.top, [0, (shY + hipY) / 2 + H * 0.02, -chestR * depth * 1.04 - H * 0.004], [0.08, 0, -Math.atan2(sw * 1.9, shY - hipY) * 0.8]);
    box(H * 0.13, shY - kneeY, H * 0.01, BONE.spine, o.top, [sw * 0.55, (shY + kneeY) / 2, chestR * depth * 1.05 + H * 0.006], [0.06, 0, 0]);
    box(H * 0.13, H * 0.02, H * 0.012, BONE.spine, o.accent, [sw * 0.55, kneeY + H * 0.01, chestR * depth * 1.05 + H * 0.012], [0.06, 0, 0]);
  }
  if (o.extra.includes('dupatta')) put(new THREE.TorusGeometry(sw * 0.8, H * 0.016, 6, 16, Math.PI), BONE.spine, o.accent, [0, shY - H * 0.01, -H * 0.01], [Math.PI * 0.62, 0, Math.PI], [1, 1, 1.4]);
  if (o.extra.includes('backpack')) box(sw * 1.3, H * 0.2, H * 0.08, BONE.spine, R(rnd, ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#212121']), [0, chestY, chestR * depth + H * 0.04]);
  if (o.extra.includes('bag')) box(H * 0.06, H * 0.1, H * 0.13, BONE.spine, R(rnd, ['#5d4037', '#212121', '#8d6e63', '#b71c1c']), [-sw - H * 0.04, hipY + H * 0.01, 0]);
  // --- skirts, dresses, tunics and robes (from the waist, on the hips bone)
  if (robe) {
    const flare = legs === 'robe' ? H * 0.155 : legs === 'tunic' ? hipW * 1.25 : hipW * 1.4;
    const rc = legs === 'robe' ? (o.outfit === 'sari' ? o.top : o.outfit === 'hijab' ? bottom : top) : legs === 'skirt' ? bottom : top;
    lathe([[waistR * 1.04, waistY], [hipW * 1.1, hipY], [flare, hemY]], BONE.hips, rc, depth * 1.12, 1, 18);
    if (o.extra.includes('border')) put(new THREE.CylinderGeometry(flare * 0.995, flare * 1.0, H * 0.02, 18, 1, true), BONE.hips, o.accent, [0, hemY + H * 0.01, 0], null, [1, 1, depth * 1.12]);
  }
  // --- arms (upper arm on the shoulder bone, forearm and hand on the elbow bone)
  const armCol = sleeve === 'none' ? skin : torsoCol;
  for (const [s, up, fore] of [[-1, BONE.lUp, BONE.lFore], [1, BONE.rUp, BONE.rFore]]) {
    const sh = [s * armX, shY - H * 0.015, 0], el = [s * (armX + H * 0.008), elbowY, H * 0.005], wr = [s * (armX + H * 0.004), wristY, -H * 0.01];
    if (sleeve === 'short') { const mid = [s * (armX + H * 0.005), shY - H * 0.09, 0]; limb(sh, mid, uaR * 1.05, uaR * 1.04, up, armCol, true); limb(mid, el, uaR * 0.95, faR * 1.02, up, skin); }
    else limb(sh, el, uaR, faR * 1.05, up, armCol);
    limb(el, wr, faR, faR * 0.8, fore, sleeve === 'long' ? armCol : skin);
    if (sleeve === 'long') put(new THREE.CylinderGeometry(faR * 1.02, faR * 1.02, H * 0.02, 10, 1, true), fore, '#' + new THREE.Color(armCol).multiplyScalar(0.85).getHexString(), [wr[0], wr[1] + H * 0.012, wr[2]]);
    sph(hand, fore, skin, [wr[0], wristY - hand * 1.1, wr[2]], [0.5, 1.15, 0.9]);   // palm and fingers
    sph(hand * 0.85, fore, skin, [wr[0], wristY - hand * 2.0, wr[2] + hand * 0.05], [0.42, 0.75, 0.85]);
    limb([wr[0] - s * hand * 0.1, wristY - hand * 0.6, wr[2] - hand * 0.55], [wr[0] - s * hand * 0.15, wristY - hand * 1.6, wr[2] - hand * 0.85], hand * 0.26, hand * 0.2, fore, skin, true, 6);   // thumb
    if (s > 0 && L.cane) limb([wr[0], wristY - hand, wr[2] - H * 0.02], [wr[0] + H * 0.02, ankY - H * 0.03 + (shY - wristY) * 0, wr[2] - H * 0.12], H * 0.011, H * 0.011, fore, '#4e342e', false, 6);
  }
  // --- legs (thigh on the hip bone, shin and shoe on the knee bone)
  const legCol = legs === 'shorts' ? skin : (legs === 'dress' || legs === 'skirt') ? (L.age === 'older' || rnd() < 0.3 ? '#' + skinC.clone().multiplyScalar(0.8).getHexString() : skin) : bottom;
  for (const [s, th, sh] of [[-1, BONE.lThigh, BONE.lShin], [1, BONE.rThigh, BONE.rShin]]) {
    const hp = [s * legX, hipY - H * 0.01, 0], kn = [s * legX * 0.9, kneeY, -H * 0.004], an = [s * legX * 0.86, ankY + anR, H * 0.006];
    if (legs === 'shorts') { const mid = [s * legX * 0.95, (hipY + kneeY) / 2 + H * 0.02, 0]; limb(hp, mid, thR * 1.08, thR * 0.92, th, bottom); limb(mid, kn, thR * 0.85, knR, th, skin); }
    else limb(hp, kn, thR, knR, th, legCol);
    limb(kn, an, knR * 0.96, anR, sh, legs === 'trousers' || legs === 'tunic' || legs === 'robe' ? bottom : legCol);
    // shoe: a rounded block pointing forward
    sph(H * 0.032, sh, o.shoes, [an[0], ankY * 0.55, an[2] - H * 0.045], [0.85, 0.55, 1.95], null, 10, 6);
    box(H * 0.052, ankY * 0.32, H * 0.14, sh, '#' + new THREE.Color(o.shoes).multiplyScalar(0.6).getHexString(), [an[0], ankY * 0.16, an[2] - H * 0.035]);
  }
  // --- merge into one skinned mesh
  const geo = mergeGeometries(B.geos, false); B.geos.forEach(q => q.dispose());
  geo.computeBoundingSphere(); geo.boundingSphere.radius = Math.max(geo.boundingSphere.radius, H * 0.75);
  const bones = []; const mk = (x, y, z, parent) => { const b = new THREE.Bone(); bones.push(b); const pw = parent ? parent.userData.w : [0, 0, 0]; b.position.set(x - pw[0], y - pw[1], z - pw[2]); b.userData.w = [x, y, z]; if (parent) parent.add(b); return b; };
  const hips = mk(0, hipY, 0, null), spine = mk(0, waistY, 0, hips), headB = mk(0, shY + H * 0.005, 0, spine);
  const lUp = mk(-armX, shY - H * 0.015, 0, spine), lFore = mk(-(armX + H * 0.008), elbowY, H * 0.005, lUp);
  const rUp = mk(armX, shY - H * 0.015, 0, spine), rFore = mk(armX + H * 0.008, elbowY, H * 0.005, rUp);
  const lTh = mk(-legX, hipY - H * 0.01, 0, hips), lSh = mk(-legX * 0.9, kneeY, -H * 0.004, lTh);
  const rTh = mk(legX, hipY - H * 0.01, 0, hips), rSh = mk(legX * 0.9, kneeY, -H * 0.004, rTh);
  const mesh = new THREE.SkinnedMesh(geo, personMat);
  mesh.add(hips); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
  const root = new THREE.Group(); root.add(mesh);
  const sp = speeds(L);
  return {
    root, mesh, bones, H, hipY, sp, look: L, outfit: o, phase: rnd() * 6.28, idleT: rnd() * 10,
    stoop: older ? 0.16 + rnd() * 0.08 : L.build === 'heavy' ? 0.03 : 0, swing: L.cane ? 0.35 : 1, robe: legs === 'robe',
    len: H * 0.3, wid: sw * 2.4, hgt: H, radius: Math.max(0.45, H * 0.32), eye: new THREE.Vector3(0, headC + hr * 0.06, -hr * 0.85),
    dispose() { geo.dispose(); },
  };
}

// ---------------- animation ----------------
// v: ground speed (m/s), air: off the ground. Swings the legs and arms in a walking or running gait.
export function animatePerson(p, dt, v, air = false) {
  const B = p.bones, H = p.H, av = Math.abs(v);
  const run = av > p.sp.walk * 1.45, stride = H * (run ? 0.74 : 0.42) * (p.look.age === 'older' ? 0.82 : 1);
  p.phase += dt * av * Math.PI / stride * Math.sign(v || 1);
  p.idleT += dt;
  const amp = Math.min(1, av / Math.max(0.3, p.sp.walk)) * (run ? 0.78 : 0.42) * (p.robe ? 0.75 : 1);
  const s = Math.sin(p.phase), c = Math.cos(p.phase);
  if (air) {   // jumping: knees up, arms out
    B[BONE.lThigh].rotation.x = B[BONE.rThigh].rotation.x = 0.7; B[BONE.lShin].rotation.x = B[BONE.rShin].rotation.x = -1.1;
    B[BONE.lUp].rotation.set(0.3, 0, -0.5); B[BONE.rUp].rotation.set(0.3, 0, 0.5); B[BONE.lFore].rotation.x = B[BONE.rFore].rotation.x = 0.6;
    B[BONE.hips].position.y = p.hipY; B[BONE.spine].rotation.set(-0.1, 0, 0);
    return;
  }
  const still = Math.max(0, 1 - av / 0.25), br = Math.sin(p.idleT * 1.7) * 0.012 * still;
  B[BONE.lThigh].rotation.x = s * amp; B[BONE.rThigh].rotation.x = -s * amp;
  B[BONE.lShin].rotation.x = -(0.04 + Math.max(0, Math.sin(p.phase + 1.9)) * amp * (run ? 2.0 : 1.35));
  B[BONE.rShin].rotation.x = -(0.04 + Math.max(0, Math.sin(p.phase + 1.9 + Math.PI)) * amp * (run ? 2.0 : 1.35));
  const arm = amp * (run ? 1.0 : 0.85) * p.swing;
  B[BONE.lUp].rotation.set(-s * arm, 0, -0.06 - (p.look.build === 'heavy' ? 0.1 : 0) - br);
  B[BONE.rUp].rotation.set(s * arm * (p.look.cane ? 0.2 : 1) + (p.look.cane ? 0.25 : 0), 0, 0.06 + (p.look.build === 'heavy' ? 0.1 : 0) + br);
  B[BONE.lFore].rotation.x = (run ? 1.35 : 0.15 + Math.max(0, -s) * arm * 0.6) + still * 0.05;
  B[BONE.rFore].rotation.x = (run ? 1.35 : 0.15 + Math.max(0, s) * arm * 0.6) + still * 0.05;
  B[BONE.hips].position.y = p.hipY - (run ? 0.03 : 0.012) * H / 1.7 * (1 - Math.abs(c)) * Math.min(1, av);
  B[BONE.hips].rotation.y = s * amp * 0.22;
  B[BONE.spine].rotation.set(-(p.stoop + (run ? 0.14 : 0.02) * Math.min(1, av / 3)) + br, -s * amp * 0.35, 0);   // negative x leans forward (people face -z)
  B[BONE.head].rotation.set(p.stoop * 0.6 + Math.sin(p.idleT * 0.31) * 0.05 * still, Math.sin(p.idleT * 0.23) * 0.35 * still, 0);
}
