// 3D cockpits, one layout per aircraft type, built around the pilot's eye point.
// Frame: aircraft axes (+X right, +Y up, -Z forward), same as models.js.
// The cabin walls are the fuselage skin seen from inside with the real window panes cut out (models.js glazing),
// so the window frames line up with the outside of the aircraft. Screens and dials are live canvases
// (instruments.js): Boeing / Airbus / Garmin / Collins glass, fighter MFDs, and round gauges for the older types.
import * as THREE from 'three';
import { makeDisplay } from './instruments.js';
import { glazing, cabinShell, fusPoint, tOfZ } from './models.js';

const D2R = Math.PI / 180;
const MC = new Map();
const lam = c => MC.get('l' + c) || MC.set('l' + c, new THREE.MeshLambertMaterial({ color: c })).get('l' + c);
const stdm = (c, r = 0.55, m = 0.25) => MC.get('s' + c + r + m) || MC.set('s' + c + r + m, new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m })).get('s' + c + r + m);
function rng(seed) { let h = 2166136261; for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; }

const STYLE = {
  boeing: { panel: '#56616b', shell: '#bcb7ad', floor: '#3b3e42', glare: '#22252a', trim: '#4a525a', seat: '#2f3a48', lab: '#e8e8e8' },
  b787: { panel: '#3a4047', shell: '#d2cec6', floor: '#2f3236', glare: '#1b1e22', trim: '#2c3137', seat: '#262a31', lab: '#eef1f4' },
  airbus: { panel: '#667789', shell: '#c3c8cb', floor: '#3c4046', glare: '#2a2e34', trim: '#56636f', seat: '#2b3646', lab: '#eef2f5' },
  biz: { panel: '#2d3035', shell: '#cfc6b6', floor: '#45403a', glare: '#1e2024', trim: '#3d4147', seat: '#d8ccb4', lab: '#e8e8e8' },
  ga: { panel: '#2a2c30', shell: '#9a9993', floor: '#3a3c3e', glare: '#1c1d20', trim: '#3a3d42', seat: '#4a4f58', lab: '#e2e2e2' },
  mil: { panel: '#3b4146', shell: '#58605a', floor: '#34393a', glare: '#1f2224', trim: '#4a5156', seat: '#4b5345', lab: '#f0f0f0' },
  fighter: { panel: '#3a3f44', shell: '#3d4247', floor: '#2b2e31', glare: '#1b1d1f', trim: '#4a4f55', seat: '#3e4436', lab: '#f2f2f2' },
  russian: { panel: '#4e8f96', shell: '#5f9ea4', floor: '#2f3a3a', glare: '#24302f', trim: '#3f7a80', seat: '#3d3f3a', lab: '#f6f6f0' },
  warbird: { panel: '#151617', shell: '#5c6447', floor: '#3a3d33', glare: '#1b1c1d', trim: '#2a2b2c', seat: '#47402f', lab: '#f0ead8' },
};

// Panel layouts. Display / gauge positions are in metres on the main panel: x from the centreline (+right),
// y down from the top edge (negative). ex = the pilot's eye x (left seat is negative).
const L = {
  c172: ex => ({ style: 'ga', ctl: 'yoke', yokeKind: 'ga', ph: 0.32, pd: 0.66, drop: 0.13, ped: 'ga', mag: true,
    disp: [['pfd', ex + 0.02, -0.12, 0.215, 0.16, { style: 'g1000' }], ['g1000mfd', 0.1, -0.12, 0.215, 0.16]],
    g: [['asi', -0.07, -0.265, 0.026], ['ai', 0.0, -0.265, 0.026], ['alt', 0.07, -0.265, 0.026]] }),
  extra: () => ({ style: 'ga', ctl: 'stick', ph: 0.26, pw: 0.5, pd: 0.72, drop: 0.12, ped: 'console', canopy: true,
    disp: [['pfd', -0.08, -0.1, 0.15, 0.1, { style: 'g3x' }]],
    g: [['gm', 0.1, -0.07, 0.036], ['rpm', 0.1, -0.17, 0.034], ['oilt', 0.19, -0.07, 0.026], ['oilp', 0.19, -0.15, 0.026], ['mp', -0.18, -0.21, 0.026], ['fuel', 0.0, -0.21, 0.024]] }),
  p51: () => ({ style: 'warbird', ctl: 'stick', ph: 0.34, pw: 0.64, pd: 0.62, drop: 0.14, ped: 'console', canopy: true, hud: 'k14',
    g: [['asi', -0.16, -0.07, 0.038], ['ai', 0, -0.075, 0.046], ['mp', 0.16, -0.07, 0.038], ['alt', -0.16, -0.17, 0.038], ['hdg', 0, -0.18, 0.042], ['rpm', 0.16, -0.17, 0.038],
      ['vsi', -0.26, -0.1, 0.03], ['tc', -0.26, -0.19, 0.03], ['cool', 0.26, -0.09, 0.028], ['oilt', 0.26, -0.17, 0.028], ['oilp', 0.26, -0.25, 0.028], ['clock', -0.26, -0.27, 0.024], ['fuel', -0.08, -0.27, 0.026], ['gm', 0.08, -0.27, 0.026]] }),
  kingair: ex => ({ style: 'biz', ctl: 'yoke', yokeKind: 'ram', ph: 0.4, pd: 0.72, drop: 0.16, ped: 'prop', glare: 'afcs', overhead: 'small',
    disp: [['pfd', ex, -0.15, 0.16, 0.2, { style: 'boeing' }], ['nd', 0.02, -0.15, 0.16, 0.2, { range: 20 }], ['pfd', -ex + 0.02, -0.15, 0.16, 0.2, { style: 'boeing' }]],
    g: [['n1', 0.16, -0.08, 0.024], ['egt', 0.16, -0.14, 0.024], ['rpm', 0.16, -0.2, 0.024], ['ff', 0.16, -0.26, 0.024], ['n1', 0.22, -0.08, 0.024], ['egt', 0.22, -0.14, 0.024], ['rpm', 0.22, -0.2, 0.024], ['ff', 0.22, -0.26, 0.024], ['ai', -0.13, -0.31, 0.026], ['asi', -0.19, -0.31, 0.022], ['alt', -0.07, -0.31, 0.022]] }),
  cj4: ex => ({ style: 'biz', ctl: 'yoke', yokeKind: 'ram', ph: 0.38, pd: 0.72, drop: 0.16, ped: 'jet', glare: 'afcs', overhead: 'small',
    disp: [['pfd', ex - 0.05, -0.14, 0.2, 0.155, { style: 'boeing' }], ['nd', ex + 0.17, -0.14, 0.2, 0.155, { range: 40 }], ['eicas', -ex - 0.17, -0.14, 0.2, 0.155, { style: 'boeing' }], ['pfd', -ex + 0.05, -0.14, 0.2, 0.155, { style: 'boeing' }]],
    g: [['ai', 0, -0.3, 0.03]] }),
  a320: ex => ({ style: 'airbus', ctl: 'airbus', ph: 0.5, pd: 0.86, drop: 0.2, ped: 'airbus', glare: 'fcu', overhead: 'airbus',
    disp: [['pfd', ex - 0.12, -0.13, 0.19, 0.19, { style: 'airbus' }], ['nd', ex + 0.12, -0.13, 0.19, 0.19, { range: 40 }], ['eicas', 0, -0.13, 0.19, 0.19, { style: 'airbus' }], ['nd', -ex - 0.12, -0.13, 0.19, 0.19, { range: 40 }], ['pfd', -ex + 0.12, -0.13, 0.19, 0.19, { style: 'airbus' }], ['sd', 0, -0.36, 0.19, 0.19]],
    g: [['ai', -0.22, -0.3, 0.038]] }),
  b738: ex => ({ style: 'boeing', ctl: 'yoke', yokeKind: 'boeing', ph: 0.5, pd: 0.86, drop: 0.2, ped: 'boeing', glare: 'mcp', overhead: 'boeing', trimWheels: true, gearLever: 0.2,
    disp: [['pfd', ex - 0.13, -0.13, 0.19, 0.19, { style: 'boeing' }], ['nd', ex + 0.1, -0.13, 0.19, 0.19, { range: 40 }], ['eicas', 0, -0.13, 0.19, 0.19, { style: 'boeing' }], ['nd', -ex - 0.1, -0.13, 0.19, 0.19, { range: 40 }], ['pfd', -ex + 0.13, -0.13, 0.19, 0.19, { style: 'boeing' }], ['sd', 0, -0.36, 0.19, 0.19]],
    g: [['ai', -0.21, -0.12, 0.034], ['clock', -0.21, -0.22, 0.026]] }),
  b38m: ex => ({ style: 'boeing', ctl: 'yoke', yokeKind: 'boeing', ph: 0.5, pd: 0.86, drop: 0.2, ped: 'boeing', glare: 'mcp', overhead: 'boeing', trimWheels: true, gearLever: 0.22,
    disp: [['pfd', ex - 0.09, -0.15, 0.17, 0.2, { style: 'boeing' }], ['nd', ex + 0.09, -0.15, 0.17, 0.2, { range: 40 }], ['eicas', 0, -0.15, 0.17, 0.2, { style: 'boeing' }], ['nd', -ex - 0.09, -0.15, 0.17, 0.2, { range: 40 }], ['pfd', -ex + 0.09, -0.15, 0.17, 0.2, { style: 'boeing' }], ['sd', 0, -0.38, 0.17, 0.17]],
    bez: [[ex, -0.15, 0.36, 0.215], [-ex, -0.15, 0.36, 0.215]], g: [['ai', -0.17, -0.32, 0.03]] }),
  b77w: ex => ({ style: 'boeing', ctl: 'yoke', yokeKind: 'boeing', ph: 0.52, pd: 0.9, drop: 0.2, ped: 'boeing3', glare: 'mcp', overhead: 'boeing', gearLever: 0.22,
    disp: [['pfd', ex - 0.13, -0.14, 0.2, 0.2, { style: 'boeing' }], ['nd', ex + 0.1, -0.14, 0.2, 0.2, { range: 40 }], ['eicas', 0, -0.14, 0.2, 0.2, { style: 'boeing' }], ['nd', -ex - 0.1, -0.14, 0.2, 0.2, { range: 40 }], ['pfd', -ex + 0.13, -0.14, 0.2, 0.2, { style: 'boeing' }], ['sd', 0, -0.38, 0.2, 0.2]],
    g: [['ai', -0.22, -0.33, 0.034]] }),
  // 787: five 15-inch landscape screens, dual head-up displays, keypads and cursor controls instead of CDUs
  b789: ex => ({ style: 'b787', ctl: 'yoke', yokeKind: 'boeing', ph: 0.56, pd: 0.9, drop: 0.2, ped: 'b787', glare: 'mcp', overhead: 'boeing', gearLever: 0.135, hud: 'dual', mood: true,
    disp: [['split', ex - 0.11, -0.14, 0.3, 0.225, { parts: [['pfd', 0.6, { style: 'boeing' }], ['aux', 0.4]] }], ['nd', ex + 0.215, -0.14, 0.3, 0.225, { range: 40 }],
      ['split', -ex - 0.215, -0.14, 0.3, 0.225, { parts: [['eicas', 0.55, { style: 'boeing' }], ['nd', 0.45, { range: 20 }]] }], ['split', -ex + 0.11, -0.14, 0.3, 0.225, { parts: [['aux', 0.4], ['pfd', 0.6, { style: 'boeing' }]] }],
      ['split', 0, -0.4, 0.3, 0.225, { parts: [['ecl', 0.5], ['sd', 0.5]] }], ['pfd', -0.06, -0.075, 0.085, 0.085, { style: 'boeing' }]],
    g: [] }),
  b744: ex => ({ style: 'boeing', ctl: 'yoke', yokeKind: 'boeing', ph: 0.52, pd: 0.9, drop: 0.2, ped: 'boeing', glare: 'mcp', overhead: 'boeing', gearLever: 0.22,
    disp: [['pfd', ex - 0.12, -0.14, 0.19, 0.19, { style: 'boeing' }], ['nd', ex + 0.1, -0.14, 0.19, 0.19, { range: 40 }], ['eicas', 0, -0.14, 0.19, 0.19, { style: 'boeing' }], ['nd', -ex - 0.1, -0.14, 0.19, 0.19, { range: 40 }], ['pfd', -ex + 0.12, -0.14, 0.19, 0.19, { style: 'boeing' }], ['sd', 0, -0.37, 0.19, 0.19]],
    g: [['ai', -0.22, -0.32, 0.034], ['alt', 0.22, -0.32, 0.03], ['asi', -0.3, -0.32, 0.03]] }),
  a388: ex => ({ style: 'airbus', ctl: 'airbus', ph: 0.52, pd: 0.9, drop: 0.2, ped: 'airbus', glare: 'fcu', overhead: 'airbus',
    disp: [['oit', ex - 0.36, -0.2, 0.17, 0.13], ['pfd', ex - 0.12, -0.14, 0.2, 0.2, { style: 'airbus' }], ['nd', ex + 0.12, -0.14, 0.2, 0.2, { range: 40 }], ['eicas', 0, -0.14, 0.2, 0.2, { style: 'airbus' }], ['nd', -ex - 0.12, -0.14, 0.2, 0.2, { range: 40 }], ['pfd', -ex + 0.12, -0.14, 0.2, 0.2, { style: 'airbus' }], ['oit', -ex + 0.36, -0.2, 0.17, 0.13], ['sd', 0, -0.38, 0.2, 0.2]],
    g: [['ai', -0.24, -0.31, 0.036]] }),
  c130: ex => ({ style: 'mil', ctl: 'yoke', yokeKind: 'ram', ph: 0.45, pd: 0.8, drop: 0.2, ped: 'c130', glare: 'afcs', overhead: 'boeing', hud: 'fold',
    disp: [['pfd', ex - 0.1, -0.15, 0.16, 0.21, { style: 'boeing' }], ['nd', ex + 0.08, -0.15, 0.16, 0.21, { range: 20 }], ['eicas', -ex - 0.08, -0.15, 0.16, 0.21, { style: 'boeing' }], ['pfd', -ex + 0.1, -0.15, 0.16, 0.21, { style: 'boeing' }]],
    g: [['ai', 0, -0.14, 0.04], ['asi', -0.06, -0.3, 0.025], ['alt', 0.06, -0.3, 0.025]] }),
  b52: ex => ({ style: 'mil', ctl: 'yoke', yokeKind: 'b52', ph: 0.42, pd: 0.78, drop: 0.2, ped: 'b52', glare: null, overhead: 'boeing',
    disp: [['engstack', 0, -0.17, 0.34, 0.26]],
    g: [['ai', ex, -0.12, 0.058], ['hdg', ex, -0.27, 0.05], ['asi', ex - 0.15, -0.1, 0.04], ['alt', ex + 0.15, -0.1, 0.04], ['aoa', ex - 0.15, -0.22, 0.034], ['vsi', ex + 0.15, -0.22, 0.034], ['clock', ex - 0.15, -0.32, 0.026],
      ['ai', -ex, -0.12, 0.058], ['hdg', -ex, -0.27, 0.05], ['asi', -ex - 0.15, -0.1, 0.04], ['alt', -ex + 0.15, -0.1, 0.04], ['vsi', -ex - 0.15, -0.22, 0.034], ['gm', -ex + 0.15, -0.22, 0.034]] }),
  f16: () => ({ style: 'fighter', ctl: 'side', ph: 0.34, pw: 0.62, pd: 0.62, drop: 0.16, ped: 'console', canopy: true, hud: 'tall',
    disp: [['ufc', 0, -0.055, 0.15, 0.07], ['radar', -0.19, -0.18, 0.13, 0.13], ['sms', 0.19, -0.18, 0.13, 0.13]],
    g: [['ai', 0, -0.165, 0.034], ['hdg', 0, -0.26, 0.034], ['asi', -0.075, -0.25, 0.024], ['alt', 0.075, -0.25, 0.024], ['n1', 0.27, -0.06, 0.022], ['egt', 0.27, -0.29, 0.022], ['aoa', -0.27, -0.06, 0.022], ['fuel', -0.27, -0.29, 0.022]] }),
  f18: () => ({ style: 'fighter', ctl: 'stick', ph: 0.36, pw: 0.66, pd: 0.62, drop: 0.15, ped: 'console', canopy: true, hud: 'wide',
    disp: [['ufc', 0, -0.05, 0.16, 0.075], ['radar', -0.2, -0.13, 0.135, 0.135], ['sms', 0.2, -0.13, 0.135, 0.135], ['hsd', 0, -0.24, 0.15, 0.15]],
    g: [['ai', -0.13, -0.28, 0.022], ['asi', -0.2, -0.28, 0.02], ['alt', 0.13, -0.28, 0.022], ['eng', 0, 0, 0]].slice(0, 3) }),
  f22: () => ({ style: 'fighter', ctl: 'side', ph: 0.36, pw: 0.64, pd: 0.62, drop: 0.15, ped: 'console', canopy: true, hud: 'wide',
    disp: [['ufc', -0.13, -0.05, 0.1, 0.07], ['ufc', 0, -0.05, 0.08, 0.06], ['eng', 0.13, -0.05, 0.1, 0.07], ['hsd', 0, -0.2, 0.2, 0.2], ['radar', -0.2, -0.21, 0.15, 0.15], ['sms', 0.2, -0.21, 0.15, 0.15]], g: [] }),
  su27: () => ({ style: 'russian', ctl: 'stick', ph: 0.36, pw: 0.64, pd: 0.62, drop: 0.15, ped: 'console', canopy: true, hud: 'wide',
    disp: [['radar', 0.22, -0.28, 0.12, 0.1]],
    g: [['ai', 0, -0.09, 0.05], ['hdg', 0, -0.22, 0.045], ['asi', -0.13, -0.08, 0.036], ['alt', 0.13, -0.08, 0.036], ['aoa', -0.13, -0.19, 0.031], ['vsi', 0.13, -0.19, 0.031],
      ['gm', -0.24, -0.08, 0.028], ['n1', 0.24, -0.08, 0.028], ['egt', 0.24, -0.17, 0.028], ['fuel', -0.24, -0.18, 0.028], ['clock', -0.24, -0.28, 0.024]] }),
  a10: () => ({ style: 'fighter', ctl: 'stick', ph: 0.36, pw: 0.7, pd: 0.62, drop: 0.15, ped: 'console', canopy: true, hud: 'wide',
    disp: [['ufc', 0, -0.05, 0.13, 0.06], ['hsd', -0.21, -0.14, 0.13, 0.13], ['sms', 0.21, -0.14, 0.13, 0.13]],
    g: [['ai', 0, -0.15, 0.045], ['hdg', 0, -0.27, 0.04], ['asi', -0.1, -0.25, 0.026], ['alt', 0.1, -0.25, 0.026], ['aoa', -0.31, -0.08, 0.022], ['vsi', -0.31, -0.15, 0.022], ['n1', 0.31, -0.08, 0.022], ['egt', 0.31, -0.15, 0.022], ['ff', 0.31, -0.22, 0.022], ['n1', 0.25, -0.3, 0.022], ['egt', 0.31, -0.3, 0.022]] }),
};

// ---------- canvas textures for the fixed parts: panel faces, consoles, overhead, pedestal ----------
function panelTexture(W, H, mPerPx, st, holes, kind, seed) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'), r = rng(seed);
  x.fillStyle = st.panel; x.fillRect(0, 0, W, H);
  // subtle texture and panel seams
  for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + r() * 0.02})`; x.fillRect(r() * W, r() * H, 2 + r() * 6, 2 + r() * 6); }
  x.strokeStyle = 'rgba(0,0,0,0.45)'; x.lineWidth = 2; x.strokeRect(1, 1, W - 2, H - 2);
  const px = m => m / mPerPx;
  // bezels, with buttons around MFD-type screens
  for (const h of holes) {
    const cx = W / 2 + px(h.x), cy = px(-h.y), w = px(h.w), hh = px(h.h);
    if (h.round) {
      x.fillStyle = '#121315'; x.beginPath(); x.arc(cx, cy, px(h.r) * 1.18, 0, 7); x.fill();
      for (const a of [0.8, 2.35, 3.9, 5.5]) { x.fillStyle = '#2a2c2f'; x.beginPath(); x.arc(cx + Math.cos(a) * px(h.r) * 1.08, cy + Math.sin(a) * px(h.r) * 1.08, px(0.0025), 0, 7); x.fill(); }
      continue;
    }
    const b = h.kind === 'radar' || h.kind === 'sms' || h.kind === 'hsd' || h.kind === 'eng' ? px(0.022) : h.kind === 'ufc' ? px(0.012) : px(0.014);
    x.fillStyle = '#17191c'; x.beginPath(); x.roundRect(cx - w / 2 - b, cy - hh / 2 - b, w + 2 * b, hh + 2 * b, px(0.006)); x.fill();
    x.strokeStyle = 'rgba(255,255,255,0.08)'; x.lineWidth = 2; x.stroke();
    if (b >= px(0.02)) { // option select buttons on all four sides
      x.fillStyle = '#3a3e43';
      for (let i = 0; i < 5; i++) { const f = (i + 0.5) / 5; const bw = px(0.012);
        x.fillRect(cx - w / 2 + w * f - bw / 2, cy - hh / 2 - b + px(0.004), bw, px(0.011)); x.fillRect(cx - w / 2 + w * f - bw / 2, cy + hh / 2 + b - px(0.015), bw, px(0.011));
        x.fillRect(cx - w / 2 - b + px(0.004), cy - hh / 2 + hh * f - bw / 2, px(0.011), bw); x.fillRect(cx + w / 2 + b - px(0.015), cy - hh / 2 + hh * f - bw / 2, px(0.011), bw); }
    } else if (h.kind === 'pfd' && h.style === 'g1000') { // Garmin bezel: knobs at the sides, softkeys along the bottom
      x.fillStyle = '#2b2e33'; x.fillRect(cx - w / 2 - px(0.035), cy - hh / 2 - px(0.01), w + px(0.07), hh + px(0.03));
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { x.fillStyle = '#0d0e10'; x.beginPath(); x.arc(cx + s * (w / 2 + px(0.018)), cy - hh / 3 + i * hh / 3, px(0.008), 0, 7); x.fill(); }
      for (let i = 0; i < 12; i++) { x.fillStyle = '#3c4046'; x.fillRect(cx - w / 2 + w * (i + 0.1) / 12, cy + hh / 2 + px(0.006), w / 12 * 0.8, px(0.01)); }
      x.fillStyle = '#17191c'; x.fillRect(cx - w / 2 - px(0.004), cy - hh / 2 - px(0.004), w + px(0.008), hh + px(0.008));
    }
  }
  // decorative switch clusters and labels in the free space
  const free = (xm, ym, rm) => holes.every(h => h.round ? Math.hypot(xm - h.x, ym - h.y) > h.r * 1.3 + rm : (Math.abs(xm - h.x) > h.w / 2 + 0.025 + rm || Math.abs(ym - h.y) > h.h / 2 + 0.025 + rm));
  const cell = 0.04;
  for (let ym = -cell; ym > -H * mPerPx + cell * 0.6; ym -= cell) for (let xm = -W * mPerPx / 2 + cell; xm < W * mPerPx / 2 - cell * 0.6; xm += cell) {
    if (!free(xm, ym, 0.012) || r() < (kind === 'fighter' ? 0.25 : 0.45)) continue;
    const cx = W / 2 + px(xm), cy = px(-ym), t = r();
    if (t < 0.45) { // toggle switch with guard plate and label
      x.fillStyle = '#9ea4aa'; x.beginPath(); x.arc(cx, cy, px(0.004), 0, 7); x.fill(); x.fillStyle = '#d9dde0'; x.fillRect(cx - px(0.0015), cy - px(0.011), px(0.003), px(0.01));
      x.fillStyle = st.lab; x.font = `600 ${Math.max(8, px(0.0065))}px "Barlow Condensed", sans-serif`; x.textAlign = 'center'; x.fillText(['ON', 'ARM', 'AUTO', 'NORM', 'TEST', 'OFF'][Math.floor(r() * 6)], cx, cy + px(0.016));
    } else if (t < 0.7) { // rotary knob
      x.fillStyle = '#0f1012'; x.beginPath(); x.arc(cx, cy, px(0.008), 0, 7); x.fill(); x.strokeStyle = '#e8e8e8'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + px(0.007) * Math.cos(r() * 6), cy + px(0.007) * Math.sin(r() * 6)); x.stroke();
    } else if (t < 0.85) { // lit annunciator / push button
      const lit = r() < 0.25; x.fillStyle = lit ? (r() < 0.5 ? '#3ad06a' : '#f0c040') : '#22262b'; x.fillRect(cx - px(0.009), cy - px(0.006), px(0.018), px(0.012));
      x.strokeStyle = '#5a5f66'; x.lineWidth = 1; x.strokeRect(cx - px(0.009), cy - px(0.006), px(0.018), px(0.012));
    } else { // screw heads
      x.fillStyle = 'rgba(0,0,0,0.5)'; x.beginPath(); x.arc(cx, cy, px(0.0025), 0, 7); x.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function switchPanelTex(W, H, st, seed, lit = 'boeing') {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'), r = rng(seed);
  x.fillStyle = st.panel; x.fillRect(0, 0, W, H);
  const cols = Math.max(2, Math.round(W / 170)), rows = Math.max(2, Math.round(H / 130));
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x0 = i * W / cols + 4, y0 = j * H / rows + 4, w = W / cols - 8, h = H / rows - 8;
    x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 2; x.strokeRect(x0, y0, w, h);
    x.fillStyle = st.lab; x.font = '600 11px "Barlow Condensed", sans-serif'; x.textAlign = 'center';
    x.fillText(['ELEC', 'FUEL', 'HYD', 'BLEED', 'PRESS', 'ANTI-ICE', 'LIGHTS', 'APU', 'FIRE', 'ENG START', 'AIR COND', 'OXYGEN', 'NAV', 'COMM', 'IFF', 'ECM', 'ARM', 'EXT LT'][Math.floor(r() * 18)], x0 + w / 2, y0 + 12);
    const n = 2 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const cx = x0 + w * (k + 0.5) / n, cy = y0 + h * 0.55;
      if (lit === 'airbus') { const on = r() < 0.15; x.fillStyle = '#101215'; x.fillRect(cx - 13, cy - 10, 26, 20); x.strokeStyle = '#aab3bc'; x.lineWidth = 1; x.strokeRect(cx - 13, cy - 10, 26, 20); if (on) { x.fillStyle = r() < 0.5 ? '#3fd9ff' : '#ffb52e'; x.font = '700 9px sans-serif'; x.fillText(r() < 0.5 ? 'ON' : 'FAULT', cx, cy + 3); } }
      else if (r() < 0.6) { x.fillStyle = '#a5abb1'; x.beginPath(); x.arc(cx, cy, 5, 0, 7); x.fill(); x.fillStyle = '#e4e7ea'; x.fillRect(cx - 2, cy - 15, 4, 13); }
      else { x.fillStyle = '#0e0f11'; x.beginPath(); x.arc(cx, cy, 10, 0, 7); x.fill(); x.strokeStyle = '#ddd'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + 9 * Math.cos(r() * 6), cy + 9 * Math.sin(r() * 6)); x.stroke(); }
    }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function buildCockpit(spec, _hud) {
  const g = spec.geo, [ex, ey, ez] = g.eye, id = spec.id;
  const lay = (L[id] || L.c172)(ex), st = STYLE[lay.style];
  const fighter = !!g.canopy, grp = new THREE.Group(); grp.visible = false;
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0, parent = grp) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); parent.add(o); return o; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r0, r1, h, n = 12) => new THREE.CylinderGeometry(r0, r1, h, n);
  const rnd = (w, h, d, r = 0.03) => { // a soft box with rounded edges (cushions, pads); h is the vertical size
    const s = new THREE.Shape(), x = w / 2 - r, y = d / 2 - r;
    s.moveTo(-x, -d / 2); s.lineTo(x, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -y); s.lineTo(w / 2, y); s.quadraticCurveTo(w / 2, d / 2, x, d / 2);
    s.lineTo(-x, d / 2); s.quadraticCurveTo(-w / 2, d / 2, -w / 2, y); s.lineTo(-w / 2, -y); s.quadraticCurveTo(-w / 2, -d / 2, -x, -d / 2);
    return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelThickness: r * 0.6, bevelSize: r * 0.6, bevelSegments: 2, curveSegments: 4 }).rotateX(-Math.PI / 2).translate(0, -h / 2, 0);
  };
  const strapM = lam('#2c3036'), buckleM = stdm('#c8ccd0', 0.3, 0.9);
  const harness = (x, yTop, yLap, z) => { // shoulder straps, lap belt and the rotary buckle
    for (const s of [-1, 1]) add(box(0.045, yTop - yLap, 0.008), strapM, x + s * 0.09, (yTop + yLap) / 2, z - 0.005, -0.1, 0, s * 0.18);
    add(box(0.38, 0.045, 0.008), strapM, x, yLap, z - 0.06);
    add(cyl(0.035, 0.035, 0.015, 16).rotateX(Math.PI / 2), buckleM, x, yLap, z - 0.07);
  };

  // ---------- geometry anchors ----------
  const pz = ez - lay.pd, glareY = ey - lay.drop, ph = lay.ph;
  const tPanel = tOfZ(spec, pz), tEye = tOfZ(spec, ez);
  const cab = fusPoint(spec, tPanel, Math.PI / 2, -0.06);   // inner half-width at the panel
  const pw = lay.pw || Math.min(Math.abs(cab.x) * 2 * 0.96, Math.abs(ex) * 2 + 0.75);
  const roofY = fusPoint(spec, tEye, 0, -0.05).y;
  const floorY = fighter ? ey - 0.95 : Math.max(fusPoint(spec, tEye, Math.PI, -0.05).y + 0.25, ey - (spec.mtow > 20000 ? 1.2 : 1.0));
  const tilt = fighter ? 0.18 : 0.12;

  // ---------- cabin shell with the window cut-outs, floor ----------
  const glz = glazing(spec);
  const tA = 0.002, tB = Math.min(0.95, tOfZ(spec, ez + (fighter ? 0.75 : 1.4)));
  let holes = glz.panes || [];
  if (fighter) { const rp = (g.canopy.rail || 0.95) + 0.02; holes = [{ ph0: 0, ph1: rp, t0: () => tOfZ(spec, g.canopy.z - g.canopy.len / 2) - 0.002, t1: () => tOfZ(spec, g.canopy.z + g.canopy.len / 2) + 0.002 }]; }
  const shellM = new THREE.MeshLambertMaterial({ color: st.shell, side: THREE.DoubleSide, emissive: new THREE.Color(st.shell).multiplyScalar(0.28) });
  try {
    const sg = cabinShell(spec, tA, tB, holes, fighter ? -0.03 : -0.045);
    if (sg.attributes.normal) sg.deleteAttribute('normal'); sg.computeVertexNormals(); // normals follow the winding; DoubleSide lights the inside
    grp.add(new THREE.Mesh(sg, shellM));
  } catch (e) { console.warn('cockpit shell', e); }
  if (!fighter) add(box(Math.abs(cab.x) * 2, 0.03, ez + 1.4 - pz), lam(st.floor), 0, floorY, (pz + ez + 1.4) / 2);

  // ---------- main panel ----------
  const pg = new THREE.Group(); pg.position.set(0, glareY, pz); pg.rotation.x = -tilt; grp.add(pg);
  const holesP = (lay.disp || []).map(([k, x, y, w, h, o]) => ({ kind: k, x, y, w, h, style: o && o.style }))
    .concat((lay.g || []).filter(q => q[3] > 0).map(([k, x, y, r]) => ({ kind: k, x, y, r, round: true })))
    .concat((lay.bez || []).map(([x, y, w, h]) => ({ kind: 'bez', x, y, w, h })));
  const mpp = pw / 2048, PH = Math.round(ph / mpp);
  const ptex = panelTexture(2048, PH, mpp, st, holesP, lay.style === 'fighter' || lay.style === 'russian' ? 'fighter' : 'deck', id);
  // panel face shaped as a T for fighters (the knee area is narrower), a straight board otherwise
  add(new THREE.PlaneGeometry(pw, ph).translate(0, -ph / 2, 0), new THREE.MeshLambertMaterial({ map: ptex }), 0, 0, 0, 0, 0, 0, pg);
  add(box(pw + 0.02, ph + 0.02, 0.12), lam(st.trim), 0, -ph / 2, -0.065, 0, 0, 0, pg);
  // glareshield: a padded coaming over the top of the panel
  const gd = fighter ? 0.3 : 0.36;
  const gs = add(box(pw + 0.04, 0.05, gd), lam(st.glare), 0, glareY + 0.022, pz - gd / 2 + 0.07);
  void gs;
  add(new THREE.CylinderGeometry(0.03, 0.03, pw + 0.04, 10, 1).rotateZ(Math.PI / 2), lam(st.glare), 0, glareY + 0.0, pz + 0.07);
  if (lay.mood) { // LED flood strip under the glareshield lip, washing the panel, and soft light lines along the side ledges
    add(box(pw * 0.92, 0.006, 0.012), new THREE.MeshBasicMaterial({ color: '#ffe3b8' }), 0, glareY - 0.03, pz + 0.095);
    const wash = add(new THREE.PlaneGeometry(pw * 0.95, 0.12), new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending }), 0, -0.05, 0.006, 0, 0, 0, pg); wash.renderOrder = 2;
  }
  // live screens and dials
  const displays = [];
  for (const [k, x, y, w, h, o] of (lay.disp || [])) {
    const pxW = Math.round(Math.min(768, Math.max(256, w * 3200))), pxH = Math.round(pxW * h / w);
    const d = makeDisplay(k, pxW, pxH, o || {}); displays.push(d);
    add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: d.tex, toneMapped: false }), x, y, 0.003, 0, 0, 0, pg);
  }
  for (const [k, x, y, r] of (lay.g || [])) {
    if (!(r > 0)) continue;
    const d = makeDisplay('g:' + k, 192, 192); displays.push(d);
    add(new THREE.CircleGeometry(r, 32), new THREE.MeshBasicMaterial({ map: d.tex, toneMapped: false }), x, y, 0.004, 0, 0, 0, pg);
    add(new THREE.TorusGeometry(r * 1.03, r * 0.07, 6, 28), stdm('#1a1b1d', 0.4, 0.6), x, y, 0.006, 0, 0, 0, pg);
    // glass cover catches a little light
    const gl = add(new THREE.CircleGeometry(r, 24), new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.06, roughness: 0.05, metalness: 0.9 }), x, y, 0.008, 0, 0, 0, pg); gl.renderOrder = 2;
  }

  // ---------- glareshield controls (autopilot) ----------
  if (lay.glare) {
    const w = lay.glare === 'afcs' ? 0.34 : 0.9, h = 0.06;
    const d = makeDisplay(lay.glare === 'fcu' ? 'fcu' : 'mcp', Math.round(w * 1400), Math.round(h * 1400), { style: lay.glare }); displays.push(d);
    add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: d.tex, toneMapped: false }), 0, glareY + 0.012, pz + 0.105, -0.55);
  }
  // ---------- head-up display / gunsight ----------
  if (lay.hud) {
    const hm = new THREE.MeshBasicMaterial({ color: 0xa8ffc0, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide });
    const fm = stdm('#1a1c1e', 0.6, 0.4);
    if (lay.hud === 'tall' || lay.hud === 'wide') {
      const hw = lay.hud === 'tall' ? 0.13 : 0.17, hh = lay.hud === 'tall' ? 0.17 : 0.12;
      add(box(hw + 0.04, 0.06, 0.12), fm, 0, glareY + 0.05, pz + 0.0);
      const c = add(new THREE.PlaneGeometry(hw, hh), hm, 0, glareY + 0.08 + hh / 2, pz + 0.02, -0.22); c.renderOrder = 3;
      for (const s of [-1, 1]) add(box(0.004, hh * 0.9, 0.008), stdm('#2b2e31', 0.5, 0.5), s * (hw / 2 + 0.002), glareY + 0.08 + hh * 0.45, pz + 0.02 - hh * 0.1, -0.22);
      add(box(hw, 0.004, 0.008), stdm('#2b2e31', 0.5, 0.5), 0, glareY + 0.08 + hh * 0.98, pz + 0.02 - hh * 0.21, -0.22);
    } else if (lay.hud === 'fold') {
      const c = add(new THREE.PlaneGeometry(0.13, 0.1), hm, ex, ey + 0.06, ez - 0.45, -0.05); c.renderOrder = 3;
      add(box(0.15, 0.02, 0.06), fm, ex, ey + 0.12, ez - 0.45);
    } else if (lay.hud === 'dual') {
      // airliner HUDs: a combiner glass folds down from the ceiling in front of each pilot, fed by a projector overhead
      const dd = 0.34, hw = 0.21, hh = 0.155, fov = 2 * Math.atan(hh / 2 / dd) / D2R;
      for (const sx of [ex, -ex]) {
        const d = makeDisplay('hud', 512, Math.round(512 * hh / hw), { fov }); displays.push(d);
        const cm = new THREE.MeshBasicMaterial({ map: d.tex, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
        const cz = ez - dd, top = ey + hh / 2;
        const tint = add(new THREE.PlaneGeometry(hw, hh), new THREE.MeshBasicMaterial({ color: '#7fa08a', transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide }), sx, ey, cz - 0.002); tint.renderOrder = 3;
        const gl = add(new THREE.PlaneGeometry(hw, hh), cm, sx, ey, cz); gl.renderOrder = 4;
        const fr = stdm('#202326', 0.5, 0.5);
        add(box(hw + 0.02, 0.016, 0.02), fr, sx, top + 0.008, cz);
        for (const s of [-1, 1]) add(box(0.01, hh, 0.012), fr, sx + s * (hw / 2 + 0.005), ey, cz);
        add(box(0.025, Math.max(0.02, roofY - 0.04 - top), 0.025), fr, sx, (roofY - 0.04 + top) / 2, cz + 0.03);   // stow arm to the ceiling
        add(box(0.14, 0.09, 0.24), stdm('#2a2d31', 0.6, 0.3), sx, roofY - 0.08, ez + 0.12);   // overhead projector unit
        add(new THREE.CircleGeometry(0.03, 16), new THREE.MeshBasicMaterial({ color: '#1a3a28' }), sx, roofY - 0.08, ez + 0.0, 0, Math.PI, 0);
      }
    } else if (lay.hud === 'k14') {
      add(box(0.11, 0.09, 0.2), stdm('#202124', 0.5, 0.5), 0, glareY + 0.07, pz + 0.0);
      const sd = makeDisplay('g:sight', 256, 256); displays.push(sd);
      const sm = new THREE.MeshBasicMaterial({ map: sd.tex, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      const c = add(new THREE.PlaneGeometry(0.1, 0.1), sm, 0, glareY + 0.17, pz + 0.07, -0.3); c.renderOrder = 3;
    }
  }

  // ---------- overhead panel ----------
  if (lay.overhead && !fighter) {
    const w = lay.overhead === 'small' ? 0.42 : 0.72, d = lay.overhead === 'small' ? 0.4 : 0.85;
    const t = switchPanelTex(Math.round(w * 1200), Math.round(d * 1200), lay.overhead === 'airbus' ? STYLE.airbus : st, id + 'oh', lay.overhead === 'airbus' ? 'airbus' : 'boeing');
    const oy = roofY - 0.07;
    add(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: t }), 0, oy, ez - 0.25, Math.PI / 2 + 0.45);
    add(box(w + 0.04, 0.05, d * 0.9), lam(st.trim), 0, oy + 0.03, ez - 0.25);
  }

  // ---------- pedestal / consoles and engine levers ----------
  const levers = [];
  const n = Math.min(8, spec.eng.n || 1);
  const lever = (x, y, z, knob, len = 0.16, w = 0.02) => {
    const lv = new THREE.Group(); lv.position.set(x, y, z); grp.add(lv);
    add(box(w * 0.6, len, w * 0.6), stdm('#8a8f96', 0.4, 0.7), 0, len / 2, 0, 0, 0, 0, lv);
    add(box(w * 2.4, 0.03, 0.04), stdm(knob, 0.5, 0.1), 0, len, 0, 0, 0, 0, lv);
    levers.push(lv); return lv;
  };
  if (['boeing', 'boeing3', 'b787', 'airbus', 'jet', 'prop', 'c130', 'b52'].includes(lay.ped)) {
    const pedW = lay.ped === 'b52' ? 0.5 : lay.ped === 'prop' || lay.ped === 'jet' ? 0.26 : 0.34, top = glareY - ph - 0.05, depth = 0.85;
    add(box(pedW, top - floorY, depth), lam(st.trim), 0, (top + floorY) / 2, pz + depth / 2 + 0.05);
    const pt = switchPanelTex(Math.round(pedW * 1400), Math.round(depth * 1400), st, id + 'ped', lay.style === 'airbus' ? 'airbus' : 'boeing');
    add(new THREE.PlaneGeometry(pedW * 0.98, depth * 0.98), new THREE.MeshLambertMaterial({ map: pt }), 0, top + 0.001, pz + depth / 2 + 0.05, -Math.PI / 2);
    // thrust / power levers
    const nl = lay.ped === 'b52' ? 8 : n;
    for (let i = 0; i < nl; i++) lever((i - (nl - 1) / 2) * Math.min(0.05, pedW * 0.7 / nl), top, pz + 0.3, lay.ped === 'airbus' ? '#2a2c30' : '#dcdcdc', 0.15, 0.018);
    if (lay.ped === 'prop' || lay.ped === 'c130') { // prop and condition levers
      for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.045; lever(x + pedW * 0.32, top, pz + 0.34, '#2e5fa8', 0.12, 0.014); }
      for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.045; lever(x - pedW * 0.32, top, pz + 0.36, '#c63a2c', 0.1, 0.014); }
    }
    // flap lever and speed brake
    lever(pedW * 0.38, top, pz + 0.45, '#e8e8e8', 0.09, 0.012); lever(-pedW * 0.38, top, pz + 0.25, '#e8e8e8', 0.1, 0.012);
    // CDUs / MCDUs on the forward pedestal
    const ncdu = lay.ped === 'boeing3' ? 3 : (lay.ped === 'prop' || lay.ped === 'b787' ? 0 : 2);
    if (lay.ped === 'b787') {
      // multifunction keypads forward, then a cursor control device (trackpad with palm rest) for each pilot
      const kc = document.createElement('canvas'); kc.width = 256; kc.height = 200; const kx = kc.getContext('2d');
      kx.fillStyle = '#2a2f35'; kx.fillRect(0, 0, 256, 200);
      const keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456789.0/';
      for (let i = 0; i < 48; i++) { const cx = 10 + (i % 8) * 30, cy = 50 + Math.floor(i / 8) * 24; kx.fillStyle = '#4a515a'; kx.fillRect(cx, cy, 26, 19); kx.fillStyle = '#e8eef3'; kx.font = '600 11px sans-serif'; kx.textAlign = 'center'; kx.fillText(keys[i % keys.length], cx + 13, cy + 14); }
      kx.fillStyle = '#0d1a14'; kx.fillRect(10, 8, 236, 34); kx.fillStyle = '#5dff8a'; kx.font = '600 16px monospace'; kx.textAlign = 'left'; kx.fillText('KP  SCRATCHPAD', 18, 30);
      const kt = new THREE.CanvasTexture(kc); kt.colorSpace = THREE.SRGBColorSpace;
      for (const s of [-1, 1]) {
        add(new THREE.PlaneGeometry(0.12, 0.094), new THREE.MeshLambertMaterial({ map: kt }), s * 0.085, top + 0.004, pz + 0.13, -Math.PI / 2 + 0.55);
        const ccd = new THREE.Group(); ccd.position.set(s * (pedW / 2 - 0.06), top + 0.02, pz + 0.68); grp.add(ccd);
        add(rnd(0.11, 0.04, 0.17, 0.02), stdm('#24282d', 0.7, 0.2), 0, 0, 0.03, 0, 0, 0, ccd);            // palm rest
        add(new THREE.PlaneGeometry(0.07, 0.06), stdm('#0e1012', 0.25, 0.4), 0, 0.022, -0.035, -Math.PI / 2, 0, 0, ccd);   // touch pad
        for (const k of [-1, 1]) add(box(0.025, 0.012, 0.018), lam('#55606b'), k * 0.022, 0.025, -0.08, 0, 0, 0, ccd);
      }
    }
    for (let i = 0; i < ncdu; i++) {
      const d = makeDisplay('cdu', 320, 260); displays.push(d);
      const x = ncdu === 3 ? (i - 1) * 0.11 : (i ? 1 : -1) * Math.min(0.09, pedW * 0.28);
      add(new THREE.PlaneGeometry(0.085, 0.07), new THREE.MeshBasicMaterial({ map: d.tex, toneMapped: false }), x, top + 0.004, pz + 0.12, -Math.PI / 2 + 0.6);
    }
    // 737 trim wheels with their white stripe
    if (lay.trimWheels) for (const s of [-1, 1]) {
      const tw = new THREE.Group(); tw.position.set(s * (pedW / 2 + 0.02), top - 0.18, pz + 0.55); grp.add(tw);
      add(cyl(0.11, 0.11, 0.04, 28).rotateZ(Math.PI / 2), lam('#1c1d20'), 0, 0, 0, 0, 0, 0, tw);
      add(box(0.042, 0.03, 0.02), lam('#e8e8e8'), 0, 0.1, 0, 0, 0, 0, tw); levers.trim = (levers.trim || []).concat(tw);
    }
  } else if (lay.ped === 'ga') { // push-pull throttle and mixture, flap switch, fuel selector on the floor
    const y = glareY - ph + 0.04;
    const th = new THREE.Group(); th.position.set(-0.02, y, pz + 0.02); grp.add(th);
    add(cyl(0.006, 0.006, 0.12, 8).rotateX(Math.PI / 2), stdm('#c0c4c8', 0.3, 0.8), 0, 0, 0.06, 0, 0, 0, th);
    add(cyl(0.017, 0.017, 0.02, 16).rotateX(Math.PI / 2), lam('#151515'), 0, 0, 0.12, 0, 0, 0, th); levers.push(th); th.userData.push = true;
    add(cyl(0.006, 0.006, 0.06, 8).rotateX(Math.PI / 2), stdm('#c0c4c8', 0.3, 0.8), 0.06, y, pz + 0.04);
    add(cyl(0.014, 0.014, 0.018, 8).rotateX(Math.PI / 2), lam('#b8241c'), 0.06, y, pz + 0.07);
    add(cyl(0.07, 0.07, 0.01, 24), lam('#2a2b2e'), 0, floorY + 0.04, ez - 0.15);
    add(box(0.02, 0.012, 0.12), lam('#c8c8c8'), 0, floorY + 0.05, ez - 0.15);
    if (lay.mag) add(cyl(0.012, 0.012, 0.03, 10).rotateX(Math.PI / 2), lam('#111'), -pw / 2 + 0.06, glareY - ph + 0.06, pz + 0.01);
  }
  if (fighter) { // side consoles with switch panels, throttle on the left
    const cw = 0.15, cy = ey - 0.48, len = 0.9, cz = ez + 0.05;
    const half = Math.min(0.31, Math.abs(fusPoint(spec, tEye, Math.PI / 2, -0.06).x) - 0.02);
    for (const s of [-1, 1]) {
      add(box(cw, 0.1, len), lam(st.trim), s * (half - cw / 2), cy - 0.05, cz);
      const t = switchPanelTex(Math.round(cw * 1500), Math.round(len * 1500), st, id + 'con' + s, 'boeing');
      add(new THREE.PlaneGeometry(cw, len), new THREE.MeshLambertMaterial({ map: t }), s * (half - cw / 2), cy + 0.001, cz, -Math.PI / 2);
    }
    // the tub: knee well under the panel and cockpit side walls up to the sill, so the panel does not float
    const tubM = lam(st.shell), wx = Math.max(half, pw / 2) + 0.02;
    add(box(pw, glareY - ph - (ey - 1.0), 0.04), tubM, 0, (glareY - ph + ey - 1.0) / 2, pz + 0.02);
    for (const s of [-1, 1]) {
      const sillY = Math.min(glareY, ey - 0.3);
      add(box(0.04, sillY - (cy - 0.15), ez + 0.5 - pz), tubM, s * wx, (sillY + cy - 0.15) / 2, (pz + ez + 0.5) / 2);
      add(box(0.06, 0.04, ez + 0.5 - pz), lam(st.glare), s * wx, sillY - 0.01, (pz + ez + 0.5) / 2); // padded sill
    }
    const th = new THREE.Group(); th.position.set(-(half - cw / 2), cy, ez - 0.05); grp.add(th);
    add(box(0.035, 0.12, 0.05), stdm('#25272a', 0.6, 0.3), 0, 0.06, 0, 0, 0, 0, th);
    add(box(0.07, 0.06, 0.09), stdm('#1a1b1d', 0.7, 0.2), -0.005, 0.13, 0, 0, 0, 0.15, th); levers.push(th);
    if (lay.style === 'warbird') { // P-51: plain bucket seat behind an armour plate, canopy crank on the right
      const sz = ez + 0.3;
      add(box(0.5, 0.75, 0.025), stdm('#3d4031', 0.7, 0.4), 0, ey - 0.25, sz + 0.06, -0.1);
      add(box(0.46, 0.5, 0.06), lam('#6b5a3d'), 0, ey - 0.42, sz, -0.12);
      add(box(0.44, 0.08, 0.42), lam('#6b5a3d'), 0, ey - 0.75, sz - 0.2);
      add(box(0.2, 0.16, 0.06), lam('#4a3b28'), 0, ey + 0.02, sz + 0.02, -0.1);
      const crank = new THREE.Group(); crank.position.set(wx - 0.03, ey - 0.38, ez - 0.15); grp.add(crank);
      add(cyl(0.04, 0.04, 0.015, 16).rotateZ(Math.PI / 2), stdm('#30332a', 0.6, 0.4), 0, 0, 0, 0, 0, 0, crank);
      add(cyl(0.007, 0.007, 0.05, 6).rotateZ(Math.PI / 2), lam('#c9b48a'), -0.03, 0.03, 0, 0, 0, 0, crank);
      add(box(0.02, 0.02, 0.5), stdm('#8a7a5a', 0.6, 0.3), -wx + 0.06, cy + 0.06, ez); // trim / fuel handles on the left
      for (let i = 0; i < 3; i++) add(cyl(0.022, 0.022, 0.02, 14), lam(['#b02020', '#2b5fb0', '#151515'][i]), -wx + 0.08, cy + 0.04, ez - 0.25 + i * 0.07);
    } else ejectionSeat(ez + 0.32);
  }

  // ---------- flight controls ----------
  const yokes = []; let stick = null;
  if (lay.ctl === 'yoke') {
    for (const x of [ex, -ex]) {
      const col = new THREE.Group(); col.position.set(x, glareY - ph * 0.55, pz + 0.04); grp.add(col);
      const kind = lay.yokeKind;
      add(box(0.045, 0.045, 0.26), stdm('#2a2d31', 0.6, 0.3), 0, 0, 0.13, 0, 0, 0, col);
      const wheel = new THREE.Group(); wheel.position.z = 0.27; col.add(wheel);
      const dark = stdm('#1b1c1e', 0.55, 0.15);
      if (kind === 'boeing') { // Boeing control wheel: hub with two grips joined by an arc
        add(box(0.12, 0.08, 0.04), dark, 0, 0, 0, 0, 0, 0, wheel);
        const arc = new THREE.TorusGeometry(0.16, 0.017, 8, 24, Math.PI * 0.75); arc.rotateZ(Math.PI * 1.125);
        add(arc, dark, 0, 0.03, 0, 0, 0, 0, wheel);
        for (const s of [-1, 1]) add(cyl(0.02, 0.02, 0.13, 10), dark, s * 0.155, -0.04, 0, 0, 0, s * 0.25, wheel);
        add(box(0.07, 0.035, 0.005), lam('#c8c8c8'), 0, 0.01, 0.022, 0, 0, 0, wheel);
      } else if (kind === 'b52') {
        add(box(0.3, 0.035, 0.035), dark, 0, 0, 0, 0, 0, 0, wheel); for (const s of [-1, 1]) add(box(0.035, 0.14, 0.04), dark, s * 0.15, 0.06, 0, 0, 0, 0, wheel);
      } else { // ram's horn (biz, C-130, GA)
        add(box(0.1, 0.05, 0.04), dark, 0, 0, 0, 0, 0, 0, wheel);
        for (const s of [-1, 1]) { add(box(0.12, 0.028, 0.03), dark, s * 0.09, 0, 0, 0, 0, 0, wheel); add(cyl(0.017, 0.015, 0.12, 10), dark, s * 0.16, 0.045, 0, 0, 0, -s * 0.15, wheel); }
      }
      yokes.push({ g: col, wheel, z0: col.position.z });
    }
  } else if (lay.ctl === 'airbus') {
    for (const s of [-1, 1]) {
      const x = s * (Math.abs(ex) + 0.42), cy = ey - 0.42;
      add(box(0.22, 0.05, 0.55), lam(st.trim), x, cy - 0.03, ez - 0.25);
      const ss = new THREE.Group(); ss.position.set(x, cy, ez - 0.35); grp.add(ss);
      add(cyl(0.022, 0.03, 0.06, 12), stdm('#16171a', 0.7, 0.1), 0, 0.03, 0, 0, 0, 0, ss);
      add(new THREE.CapsuleGeometry(0.022, 0.08, 4, 10), stdm('#1c1d20', 0.7, 0.1), 0, 0.11, -0.01, -0.25, 0, 0, ss);
      yokes.push({ g: ss, side: true });
    }
  } else if (lay.ctl === 'stick' || lay.ctl === 'side') {
    stick = new THREE.Group(); grp.add(stick);
    if (lay.ctl === 'side') { const half = Math.min(0.31, Math.abs(fusPoint(spec, tEye, Math.PI / 2, -0.06).x) - 0.02); stick.position.set(half - 0.075, ey - 0.48, ez - 0.12); }
    else stick.position.set(0, ey - 0.8, ez - 0.25);
    const len = lay.ctl === 'side' ? 0.06 : 0.42;
    add(cyl(0.014, 0.02, len, 10), stdm('#1d1e20', 0.6, 0.2), 0, len / 2, 0, 0, 0, 0, stick);
    add(new THREE.CapsuleGeometry(0.024, 0.07, 4, 10), stdm('#141517', 0.8, 0.1), 0, len + 0.05, -0.005, -0.2, 0, 0, stick);
    add(box(0.012, 0.012, 0.02), lam('#b02020'), 0, len + 0.1, -0.012, 0, 0, 0, stick);
    if (lay.ctl === 'stick') add(cyl(0.05, 0.06, 0.03, 14), lam('#1f2022'), 0, 0.01, 0, 0, 0, 0, stick);
  }
  // ---------- interior detail ----------
  function crewSeat(sx, sm) { // flight-deck seat: rails, pedestal, cushions, armrests, headrest, harness
    const base = floorY, sz = ez + 0.25;
    for (const s of [-1, 1]) add(box(0.03, 0.03, 0.9), stdm('#7d838a', 0.4, 0.8), sx + s * 0.18, base + 0.015, sz - 0.1); // floor tracks
    add(box(0.3, 0.3, 0.32), stdm('#33363b', 0.6, 0.4), sx, base + 0.17, sz);
    add(rnd(0.5, 0.1, 0.5), sm, sx, base + 0.4, sz - 0.03);
    add(rnd(0.5, 0.72, 0.13), sm, sx, base + 0.84, sz + 0.24, -0.14);
    add(rnd(0.4, 0.16, 0.08), lam(new THREE.Color(st.seat).multiplyScalar(0.8)), sx, base + 0.72, sz + 0.17, -0.14); // lumbar
    add(rnd(0.28, 0.2, 0.1), sm, sx, base + 1.32, sz + 0.3, -0.14);
    for (const s of [-1, 1]) { // folding armrests
      add(rnd(0.07, 0.05, 0.34, 0.015), sm, sx + s * 0.29, base + 0.67, sz + 0.02);
      add(box(0.03, 0.22, 0.04), stdm('#33363b', 0.6, 0.4), sx + s * 0.29, base + 0.56, sz + 0.17);
    }
    harness(sx, base + 1.12, base + 0.47, sz + 0.12);
  }
  function ejectionSeat(sz) { // ACES II / Martin-Baker style: bucket, rails, pack, head box, yellow-black firing handle
    const y0 = ey - 0.95, sm = lam(st.seat), frm = stdm('#30343a', 0.55, 0.5);
    for (const s of [-1, 1]) { add(box(0.05, 1.15, 0.1), frm, s * 0.27, y0 + 0.6, sz + 0.1, -0.12); add(box(0.04, 0.3, 0.42), frm, s * 0.25, y0 + 0.32, sz - 0.12); }
    add(rnd(0.46, 0.12, 0.44), lam('#2e3329'), 0, y0 + 0.3, sz - 0.12); // survival kit / cushion
    add(rnd(0.44, 0.7, 0.1), sm, 0, y0 + 0.75, sz + 0.12, -0.12); // back pad / parachute
    add(box(0.34, 0.3, 0.2), frm, 0, ey + 0.1, sz + 0.2, -0.1); // head box
    add(rnd(0.24, 0.16, 0.06), lam('#23262a'), 0, ey + 0.05, sz + 0.09, -0.1); // head pad
    // ejection handle loop between the knees (striped yellow / black)
    const stripeCv = document.createElement('canvas'); stripeCv.width = 64; stripeCv.height = 8; const sc = stripeCv.getContext('2d');
    for (let i = 0; i < 8; i++) { sc.fillStyle = i % 2 ? '#111' : '#f2c21a'; sc.fillRect(i * 8, 0, 8, 8); }
    const stripe = new THREE.CanvasTexture(stripeCv); stripe.colorSpace = THREE.SRGBColorSpace;
    add(new THREE.TorusGeometry(0.06, 0.012, 8, 20, Math.PI), new THREE.MeshLambertMaterial({ map: stripe }), 0, y0 + 0.37, sz - 0.36, -0.3);
    for (const s of [-1, 1]) add(box(0.016, 0.016, 0.3), new THREE.MeshLambertMaterial({ map: stripe }), s * 0.27, y0 + 0.72, sz - 0.05); // side rails' warning stripes
    harness(0, ey - 0.15, y0 + 0.4, sz + 0.05);
    add(box(0.12, 0.06, 0.05), lam('#c8a11a'), 0, ey + 0.27, sz + 0.25); // drogue gun / top latch
  }
  function rudderPedals(px, y, z, gap = 0.16) {
    const g = new THREE.Group(); g.position.set(px, y, z); grp.add(g);
    const pm = stdm('#2c2f33', 0.5, 0.6), pads = [];
    add(box(gap * 2 + 0.1, 0.03, 0.03), pm, 0, 0.02, 0.06, 0, 0, 0, g); // cross tube
    for (const s of [-1, 1]) {
      const p = new THREE.Group(); p.position.set(s * gap / 2 + s * 0.04, 0, 0); g.add(p);
      add(box(0.025, 0.22, 0.025), pm, 0, 0.11, 0.05, -0.3, 0, 0, p);
      const pad = add(rnd(0.09, 0.015, 0.16, 0.01), stdm('#1a1b1d', 0.8, 0.2), 0, 0.2, -0.0, Math.PI / 2 - 0.35, 0, 0, p);
      for (let k = 0; k < 4; k++) add(box(0.08, 0.004, 0.006), lam('#555a60'), 0, 0.15 + k * 0.03, -0.012 - k * 0.0105, -0.35, 0, 0, p); // grip ribs
      void pad; pads.push({ g: p, s, z0: 0 });
    }
    pedalSets.push(pads);
  }
  const pedalSets = [];
  const cabHalf = Math.abs(fusPoint(spec, tEye, Math.PI / 2, -0.06).x);
  if (!fighter) {
    // seats: the other pilot's seat is in view on two-crew flight decks
    const sm = lam(st.seat);
    for (const sx of [ex, -ex]) crewSeat(sx, sm);
    for (const sx of [ex, -ex]) rudderPedals(sx, floorY + 0.03, pz + 0.18);
    // carpet and kick plates
    add(box(Math.abs(cab.x) * 1.9, 0.005, ez + 1.2 - pz), lam(lay.style === 'airbus' ? '#3d4654' : lay.style === 'biz' ? '#5a5048' : '#3a3d42'), 0, floorY + 0.017, (pz + ez + 1.2) / 2);
    // sun visors: tinted panels hinged above each windshield
    const visM = new THREE.MeshStandardMaterial({ color: '#2a2418', transparent: true, opacity: 0.55, roughness: 0.3, side: THREE.DoubleSide, depthWrite: false });
    const vs = lay.style === 'ga' ? 0.7 : 1; for (const sx of [ex, -ex]) { const v = add(new THREE.PlaneGeometry(0.34 * vs, 0.14 * vs), visM, sx, roofY - 0.12 * vs, ez - 0.5 * vs, 0.5); v.renderOrder = 3; add(box(0.34, 0.012, 0.012), lam(st.trim), sx, roofY - 0.06, ez - 0.45); }
    // standby (whiskey) compass on the centre windshield post
    const cmp = new THREE.Group(); cmp.position.set(0, glareY + (lay.style === 'ga' ? 0.06 : 0.28), pz + (lay.style === 'ga' ? 0.0 : 0.12)); grp.add(cmp);
    add(box(0.07, 0.06, 0.06), lam('#16171a'), 0, 0, 0, 0, 0, 0, cmp);
    add(new THREE.PlaneGeometry(0.05, 0.03), new THREE.MeshBasicMaterial({ color: '#d8d2b8' }), 0, 0, 0.031, 0, 0, 0, cmp);
    add(box(0.002, 0.03, 0.002), lam('#d2242a'), 0, 0, 0.033, 0, 0, 0, cmp);
    add(box(0.015, 0.1, 0.015), lam('#16171a'), 0, 0.07, -0.02, 0, 0, 0, cmp);
    if (lay.style !== 'ga') {
      // side ledges under the side windows: tiller on the left, oxygen mask box, EFB tablet, cup holder, map light
      for (const s of [-1, 1]) {
        const lx = s * (cabHalf - 0.12), ly = ey - 0.36, lz = ez - 0.15;
        add(box(0.22, 0.06, 1.0), lam(st.trim), lx, ly, lz);
        const lt = switchPanelTex(260, 1100, st, id + 'ledge' + s, lay.style === 'airbus' ? 'airbus' : 'boeing');
        add(new THREE.PlaneGeometry(0.2, 0.96), new THREE.MeshLambertMaterial({ map: lt }), lx, ly + 0.031, lz, -Math.PI / 2);
        add(box(0.12, 0.07, 0.12), lam('#2a2d31'), lx, ly + 0.065, lz + 0.35); // O2 mask stowage
        add(box(0.1, 0.004, 0.035), lam('#e6c419'), lx, ly + 0.1, lz + 0.35);
        add(cyl(0.035, 0.035, 0.07, 14), lam('#1d1f22'), lx + s * 0.02, ly + 0.05, lz + 0.18); // cup holder
        if (s < 0 && spec.mtow > 20000) { // nose-wheel steering tiller
          const tl = new THREE.Group(); tl.position.set(lx + 0.03, ly + 0.05, lz - 0.32); grp.add(tl);
          add(cyl(0.06, 0.06, 0.012, 24), lam('#1a1b1e'), 0, 0.02, 0, 0, 0, 0, tl);
          add(cyl(0.01, 0.01, 0.06, 8), lam('#1a1b1e'), 0.045, 0.05, 0, 0, 0, 0, tl);
        }
        const efb = makeDisplay('g1000mfd', 320, 240); displays.push(efb); // electronic flight bag on the window frame
        add(box(0.2, 0.15, 0.012), lam('#0f1012'), s * (cabHalf - 0.06), ey - 0.12, ez - 0.55, 0, -s * 1.15, 0);
        const ep = add(new THREE.PlaneGeometry(0.18, 0.13), new THREE.MeshBasicMaterial({ map: efb.tex, toneMapped: false }), s * (cabHalf - 0.06) - s * 0.007, ey - 0.12, ez - 0.55 + 0.003, 0, -s * 1.15, 0);
        void ep;
        const ml = new THREE.Group(); ml.position.set(s * (cabHalf - 0.08), roofY - 0.18, ez + 0.1); grp.add(ml); // map / reading light
        add(cyl(0.025, 0.035, 0.05, 12), lam('#2a2c30'), 0, 0, 0, 0.6, 0, 0, ml);
      }
      // back wall: circuit-breaker panels, the flight-deck door and a jump seat
      const bz = ez + 1.25, bw = cabHalf * 2 * 0.95, bh = roofY - floorY;
      const cbCv = document.createElement('canvas'); cbCv.width = 1024; cbCv.height = 512; const cx = cbCv.getContext('2d');
      cx.fillStyle = st.panel; cx.fillRect(0, 0, 1024, 512);
      for (const [x0, w] of [[20, 300], [704, 300]]) {
        cx.fillStyle = 'rgba(0,0,0,0.25)'; cx.fillRect(x0, 30, w, 440);
        for (let r = 0; r < 18; r++) for (let c = 0; c < 12; c++) { const x = x0 + 14 + c * 24, y = 46 + r * 23; cx.fillStyle = '#e8e8e8'; cx.beginPath(); cx.arc(x, y, 7, 0, 7); cx.fill(); cx.fillStyle = '#121314'; cx.beginPath(); cx.arc(x, y, 5, 0, 7); cx.fill(); }
        cx.fillStyle = st.lab; cx.font = '700 14px sans-serif'; cx.fillText('P6 CIRCUIT BREAKERS', x0 + 70, 22);
      }
      cx.fillStyle = '#23262a'; cx.fillRect(380, 20, 264, 492); cx.fillStyle = '#9aa0a6'; cx.fillRect(600, 260, 26, 10); cx.fillStyle = '#111'; cx.fillRect(470, 80, 84, 60);
      const cbT = new THREE.CanvasTexture(cbCv); cbT.colorSpace = THREE.SRGBColorSpace; cbT.anisotropy = 4;
      add(new THREE.PlaneGeometry(bw, bh), new THREE.MeshLambertMaterial({ map: cbT, side: THREE.DoubleSide }), 0, (roofY + floorY) / 2, bz, 0, Math.PI, 0);
      add(rnd(0.4, 0.07, 0.3), lam(st.seat), cabHalf * 0.55, floorY + 0.5, bz - 0.18); // folded observer seat
      add(rnd(0.4, 0.5, 0.06), lam(st.seat), cabHalf * 0.55, floorY + 0.9, bz - 0.04);
      // dome light
      add(cyl(0.08, 0.08, 0.015, 20), new THREE.MeshBasicMaterial({ color: '#d9d6cc' }), 0, roofY - 0.02, ez + 0.4);
    } else {
      // GA cabin: door armrests and handles, rear bench, trim wheel between the seats, headsets on hooks
      for (const s of [-1, 1]) {
        add(rnd(0.06, 0.05, 0.4, 0.015), lam('#5d5f63'), s * (cabHalf - 0.04), ey - 0.4, ez + 0.05);
        add(box(0.02, 0.025, 0.12), stdm('#9aa0a6', 0.3, 0.8), s * (cabHalf - 0.05), ey - 0.28, ez - 0.25);
        const hs = new THREE.Group(); hs.position.set(s * (cabHalf - 0.08), roofY - 0.2, ez + 0.5); grp.add(hs); // headset
        add(new THREE.TorusGeometry(0.08, 0.012, 6, 16, Math.PI), lam('#202226'), 0, 0, 0, 0, Math.PI / 2, 0, hs);
        for (const k of [-1, 1]) add(cyl(0.04, 0.04, 0.035, 14).rotateX(Math.PI / 2), lam('#1a1b1e'), 0, -0.06, k * 0.08, 0, Math.PI / 2, 0, hs);
      }
      const rs = lam(st.seat);
      add(rnd(1.0, 0.1, 0.45), rs, 0, floorY + 0.38, ez + 0.95);
      add(rnd(1.0, 0.6, 0.12), rs, 0, floorY + 0.75, ez + 1.2, -0.12);
      const tw = new THREE.Group(); tw.position.set(0, floorY + 0.22, ez - 0.05); grp.add(tw);
      add(cyl(0.12, 0.12, 0.03, 24).rotateZ(Math.PI / 2), lam('#1c1d20'), 0, 0, 0, 0, 0, 0, tw);
      add(box(0.06, 0.2, 0.5), lam(st.trim), 0, floorY + 0.1, ez - 0.05); levers.trim = (levers.trim || []).concat(tw);
    }
  } else {
    rudderPedals(0, ey - 0.95, pz + 0.1, 0.2);
    // canopy rear-view mirrors on the front bow and a standby compass above the panel
    const mirM = new THREE.MeshStandardMaterial({ color: '#cfd6dc', roughness: 0.05, metalness: 1 });
    const cz = g.canopy.z - g.canopy.len / 2 + g.canopy.len * (g.canopy.bows ? Math.min(...g.canopy.bows) : 0.3);
    if (lay.style !== 'warbird') for (const s of [-1, 0, 1]) add(box(0.11, 0.035, 0.01), mirM, s * 0.15, ey + 0.16 - Math.abs(s) * 0.05, Math.max(cz, ez - 0.4), 0.3, -s * 0.4, 0);
    else add(box(0.1, 0.04, 0.01), mirM, 0, ey + 0.25, ez - 0.4, 0.3);
    add(box(0.06, 0.05, 0.05), lam('#16171a'), 0.22, glareY + 0.04, pz + 0.04);
    // canopy sill grab handles
    for (const s of [-1, 1]) add(new THREE.TorusGeometry(0.035, 0.008, 6, 12, Math.PI), lam('#d8b41a'), s * (Math.max(0.31, pw / 2) + 0.03), Math.min(glareY, ey - 0.3) + 0.02, ez - 0.2, 0, Math.PI / 2, 0);
  }
  // gear lever on the centre panel
  if (lay.gearLever) {
    const gx = lay.gearLever, gy = glareY - ph * 0.55;
    add(box(0.012, 0.012, 0.1), stdm('#c8ccd0', 0.3, 0.8), gx, gy, pz + 0.05);
    add(cyl(0.025, 0.025, 0.02, 16).rotateX(Math.PI / 2), lam('#e8e8e8'), gx, gy, pz + 0.1);
  }

  // ---------- update ----------
  let frame = 0;
  return {
    group: grp,
    update(pl, s) {
      if (!grp.visible) return;
      const pitch = pl.de || 0, roll = pl.da || 0;
      for (const y of yokes) {
        if (y.side) { y.g.rotation.x = pitch * 0.35; y.g.rotation.z = -roll * 0.35; }
        else { y.g.position.z = y.z0 + pitch * 0.07; y.wheel.rotation.z = -roll * 1.1; }
      }
      for (const ps of pedalSets) for (const p of ps) p.g.position.z = -p.s * (pl.dr || 0) * 0.06;
      if (stick) { stick.rotation.x = pitch * 0.25; stick.rotation.z = -roll * 0.25; }
      for (const lv of levers) { if (lv.userData.push) lv.position.z = pz + 0.02 + (1 - Math.min(1, pl.thr)) * 0.06; else lv.rotation.x = -0.9 * Math.min(1.1, pl.thr) + 0.45; }
      if (levers.trim) for (const tw of levers.trim) tw.rotation.x = (pl.trim || 0) * 30;
      // redraw a third of the screens each frame, round robin
      const k = Math.max(1, Math.ceil(displays.length / 3));
      for (let i = 0; i < k; i++) { const d = displays[(frame * k + i) % displays.length]; if (d) d.draw(s); }
      frame++;
    },
  };
}
