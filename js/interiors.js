// Inside views (key 1) for the drivable vehicles: car, SUV, pickup and Humvee cabins with working instruments and a
// turning steering wheel, the M1 Abrams driver's station behind its three vision periscopes, and the control room of a
// Virginia-class submarine with live photonics-mast displays, sonar waterfalls, fire control, navigation and ship control.
// Coordinates are root-local: front is -Z, y = 0 on the ground (on the hull axis for the submarine).
import * as THREE from 'three';
import * as W from './world.js';
import { box, colorize, cylG, profG, merge } from './models.js';
import { addDetail } from './detail.js';

const D2R = Math.PI / 180, KT = 0.514444, FT = 0.3048;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const pad = (n, w) => String(Math.round(n)).padStart(w, '0');
const MONO = (px, wt = 600) => `${wt} ${px}px "JetBrains Mono", Consolas, monospace`;
const SANS = (px, wt = 600) => `${wt} ${px}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;

// ---------------- geometry helpers ----------------
function beam(a, b, t, color, t2 = t) {   // a box from point a to point b, t wide and t2 thick
  const A = V(...a), B = V(...b), g = new THREE.BoxGeometry(t, t2, A.distanceTo(B));
  const dir = B.clone().sub(A).normalize(), m = new THREE.Matrix4().lookAt(A, B, Math.abs(dir.y) > 0.98 ? V(0, 0, 1) : V(0, 1, 0));
  m.setPosition(A.add(B).multiplyScalar(0.5)); g.applyMatrix4(m); return colorize(g, color);
}
function boxR(w, h, d, x, y, z, rx, ry, rz, color) {
  const g = new THREE.BoxGeometry(w, h, d); g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'))); g.translate(x, y, z); return colorize(g, color);
}
// a plate W×H (local XY, thickness t) with a hw×hh hole in the middle, placed by mtx
function plateHole(P, Wd, H, hw, hh, t, mtx, color, oy = 0) {
  const hb = H / 2 + oy - hh / 2, ht = H / 2 - oy - hh / 2;   // heights of the strips below and above the hole
  const parts = [new THREE.BoxGeometry((Wd - hw) / 2, H, t).translate(-(Wd + hw) / 4, 0, 0), new THREE.BoxGeometry((Wd - hw) / 2, H, t).translate((Wd + hw) / 4, 0, 0),
    new THREE.BoxGeometry(hw, hb, t).translate(0, -H / 2 + hb / 2, 0), new THREE.BoxGeometry(hw, ht, t).translate(0, H / 2 - ht / 2, 0)];
  for (const g of parts) { g.applyMatrix4(mtx); P.push(colorize(g, color)); }
}
// bake soft overhead lighting into the vertex colours (for the unlit interiors)
function bake(g, amb = 0.66, up = 0.26, fwd = 0.08) {
  const n = g.attributes.normal, c = g.attributes.color;
  for (let i = 0; i < c.count; i++) { const f = amb + up * n.getY(i) + fwd * (n.getZ(i) * 0.7 + n.getX(i) * 0.3); c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f); }
  return g;
}
function makeScreen(w, h, cw, ch) {
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, fog: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  return { mesh, cv, c: cv.getContext('2d'), tex, mat, w: cw, h: ch };
}
function aim(obj, pos, target, up) { obj.position.copy(pos); if (up) obj.up.copy(up); obj.lookAt(target); obj.up.set(0, 1, 0); return obj; }   // +Z of a plane faces the target

// ---------------- canvas instruments ----------------
function dial(c, cx, cy, r, val, max, major, minorN, label, red, fmt = v => v) {
  c.save(); c.translate(cx, cy);
  c.strokeStyle = '#2a2f36'; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
  const ang = f => Math.PI * 0.75 + clamp(f, 0, 1.03) * Math.PI * 1.5;
  if (red != null) { c.strokeStyle = '#c0282a'; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, r - 5, ang(red / max), ang(1)); c.stroke(); }
  c.strokeStyle = '#e9edf2'; c.fillStyle = '#e9edf2'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = SANS(r * 0.2, 600);
  const n = Math.round(max / major);
  for (let i = 0; i <= n * minorN; i++) {
    const a = ang(i / (n * minorN)), big = i % minorN === 0, r0 = r - (big ? 14 : 8);
    c.lineWidth = big ? 2.4 : 1.2; c.beginPath(); c.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); c.lineTo(Math.cos(a) * (r - 2), Math.sin(a) * (r - 2)); c.stroke();
    if (big) c.fillText(fmt(i / minorN * major), Math.cos(a) * (r - 28), Math.sin(a) * (r - 28));
  }
  c.font = SANS(r * 0.15, 500); c.fillStyle = '#8a929c'; c.fillText(label, 0, r * 0.42);
  const a = ang(val / max); c.strokeStyle = '#ff4a2a'; c.lineWidth = 3.5; c.beginPath(); c.moveTo(-Math.cos(a) * 12, -Math.sin(a) * 12); c.lineTo(Math.cos(a) * (r - 10), Math.sin(a) * (r - 10)); c.stroke();
  c.fillStyle = '#1a1d22'; c.beginPath(); c.arc(0, 0, 9, 0, Math.PI * 2); c.fill();
  c.restore();
}
const GRN = '#4dff7a', AMB = '#ffb43a', RD = '#ff4d4d', CYN = '#66e0ff', WHT = '#e8eef4', DIMC = '#7f8c99';
function panelBg(c, w, h, title, sub) {
  c.fillStyle = '#04080b'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#0f1c26'; c.fillRect(0, 0, w, 30); c.fillStyle = CYN; c.font = SANS(20, 700); c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(title, 10, 16);
  if (sub) { c.fillStyle = DIMC; c.font = SANS(16, 500); c.textAlign = 'right'; c.fillText(sub, w - 10, 16); }
  c.textBaseline = 'alphabetic';
}
function row(c, x, y, k, v, col = WHT, sz = 19) { c.textAlign = 'left'; c.fillStyle = DIMC; c.font = SANS(sz - 2, 500); c.fillText(k, x, y); c.fillStyle = col; c.font = MONO(sz, 600); c.fillText(v, x + 118, y); }

// ---------------- car, SUV, pickup and Humvee cabins ----------------
// hf / hb: bonnet front and back [z, y]; wt: windscreen top [z, y]; rear: roof rear [z, y]; rb: base of the rear glass / cab back
const CAB = {
  sedan: { hf: [-2.25, 0.9], hb: [-1.33, 0.99], wt: [-0.72, 1.40], roof: 1.42, rear: [0.6, 1.4], rb: [1.18, 1.0], belt: 1.0, hw: 0.89, floor: 0.42, eye: [-0.38, 1.15, -0.1], spd: [240, 20, 4], rpm: 7 },
  suv: { hf: [-2.4, 1.12], hb: [-1.58, 1.22], wt: [-0.82, 1.82], roof: 1.85, rear: [2.2, 1.8], rb: [2.3, 1.22], belt: 1.25, hw: 0.95, floor: 0.58, eye: [-0.4, 1.56, -0.32], spd: [240, 20, 4], rpm: 7 },
  pickup: { hf: [-2.7, 1.15], hb: [-1.7, 1.2], wt: [-0.95, 1.94], roof: 1.95, rear: [0.38, 1.95], rb: [0.38, 1.3], belt: 1.3, hw: 0.93, floor: 0.62, eye: [-0.4, 1.63, -0.38], cabBack: true, spd: [220, 20, 4], rpm: 6 },
  humvee: { hf: [-2.3, 1.27], hb: [-0.6, 1.4], wt: [-0.22, 1.9], roof: 1.92, rear: [1.35, 1.92], rb: [1.35, 1.42], belt: 1.42, hw: 1.0, floor: 0.78, eye: [-0.45, 1.69, 0.14], cabBack: true, mil: true, spd: [140, 20, 4], rpm: 4 },
};
function carCabin(spec) {
  const C = CAB[spec.body === 'humvee' ? 'humvee' : spec.body] || CAB.sedan, mil = !!C.mil, paint = spec.paint;
  const P = [], hw = C.hw, [ex, ey, ez] = C.eye, hb = C.hb, wt = C.wt, roof = C.roof, belt = C.belt, fl = C.floor, rear = C.rear, rb = C.rb;
  const trim = mil ? '#4a4a3a' : '#2b2c30', dashC = mil ? '#3c3d31' : '#202125', liner = mil ? '#5c5b48' : '#bcb7ac', seat = mil ? '#3d3c30' : '#34363c', doorC = mil ? '#56553f' : '#3a3c42', floorC = mil ? '#2e2e26' : '#1b1c1f';
  const dashRear = Math.max(hb[0] + 0.12, ez - 0.62), dTop = hb[1] - 0.01, back = C.cabBack ? rear[0] : rb[0];
  // bonnet and wings, seen through the windscreen
  P.push(profG([[C.hf[0], C.hf[1]], [hb[0] + 0.02, hb[1] - 0.02], [hb[0] + 0.02, hb[1] - 0.42], [C.hf[0], C.hf[1] - 0.32]], hw * 2 - 0.02, 0, paint));
  for (const s of [-1, 1]) P.push(beam([s * (hw - 0.05), C.hf[1] + 0.015, C.hf[0] + 0.08], [s * (hw - 0.05), hb[1] - 0.005, hb[0]], 0.09, paint, 0.06));
  if (mil) P.push(box(0.5, 0.12, 0.3, 0.25, C.hf[1] + 0.05, C.hf[0] + 0.7, '#2b2a24'));   // air intake on the Humvee bonnet
  for (const x0 of [-0.04, 0.62]) P.push(beam([x0, hb[1] + 0.012, hb[0] - 0.035], [x0 - 0.56, hb[1] + 0.02, hb[0] - 0.015], 0.016, '#0c0c0d'));   // wipers
  // dashboard
  P.push(profG([[hb[0] - 0.02, dTop], [dashRear, dTop + 0.01], [dashRear + 0.04, dTop - 0.12], [dashRear, dTop - 0.44], [hb[0] - 0.02, dTop - 0.44]], hw * 2 - 0.05, 0, dashC));
  P.push(box(0.46, 0.06, 0.2, ex, dTop + 0.035, dashRear + 0.02, dashC));                                     // instrument binnacle
  for (const s of [-1, 1]) P.push(box(0.1, 0.06, 0.03, s * (hw - 0.16), dTop - 0.1, dashRear + 0.045, '#15161a'));   // vents
  if (mil) { P.push(box(0.34, 0.2, 0.28, 0.05, dTop + 0.1, dashRear - 0.08, '#2f3328'), box(0.3, 0.16, 0.26, 0.05, dTop + 0.28, dashRear - 0.08, '#2f3328')); for (let i = 0; i < 4; i++) P.push(cylG(0.012, 0.012, 0.02, -0.06 + i * 0.07, dTop + 0.12, dashRear + 0.07, '#9aa088', 'z', 8)); }   // SINCGARS radios
  // steering column shroud, centre console, gear selector, floor
  P.push(box(2 * hw, 0.04, back - hb[0], 0, fl, (back + hb[0]) / 2, floorC));
  P.push(box(0.24, 0.3, 0.8, 0, fl + 0.17, ez - 0.05, trim), box(0.05, 0.06, 0.07, 0.0, fl + 0.38, ez - 0.12, '#101012'));
  // doors, sills, armrests, side mirrors
  for (const s of [-1, 1]) {
    P.push(box(0.08, belt - fl, back - hb[0], s * (hw - 0.04), (belt + fl) / 2, (back + hb[0]) / 2, doorC));
    P.push(box(0.13, 0.03, back - hb[0], s * (hw - 0.06), belt, (back + hb[0]) / 2, trim));
    P.push(box(0.1, 0.05, 0.45, s * (hw - 0.11), belt - 0.22, ez + 0.05, trim), box(0.02, 0.03, 0.1, s * (hw - 0.09), belt - 0.12, ez - 0.25, '#8d9096'));
    const mz = hb[0] + 0.3;
    P.push(box(0.2, 0.13, 0.09, s * (hw + 0.15), belt + 0.08, mz, mil ? '#2b2a24' : paint), box(0.17, 0.1, 0.01, s * (hw + 0.15), belt + 0.08, mz + 0.05, '#6f8497'), box(0.12, 0.04, 0.04, s * (hw + 0.05), belt + 0.03, mz, mil ? '#2b2a24' : paint));
    // pillars: A, B and the roof rail
    P.push(beam([s * (hw - 0.05), hb[1], hb[0]], [s * (hw - 0.09), wt[1], wt[0]], mil ? 0.15 : 0.08, trim, mil ? 0.12 : 0.07));
    P.push(box(0.1, roof - belt, mil ? 0.16 : 0.12, s * (hw - 0.06), (roof + belt) / 2, ez + 0.45, trim));
    P.push(box(0.1, mil ? 0.16 : 0.08, rear[0] - wt[0], s * (hw - 0.06), roof - (mil ? 0.1 : 0.06), (rear[0] + wt[0]) / 2, liner));
    if (!C.cabBack) P.push(beam([s * (hw - 0.14), rb[1], rb[0]], [s * (hw - 0.16), roof - 0.03, rear[0]], 0.3, liner, 0.06));   // C-pillar
  }
  if (mil) P.push(beam([0, hb[1], hb[0]], [0, wt[1], wt[0]], 0.1, trim, 0.08));   // split armoured windscreen
  // windscreen header, headlining, sun visors, interior mirror
  P.push(box(2 * hw, 0.08, 0.12, 0, wt[1] - 0.015, wt[0] + 0.04, liner));
  P.push(box(2 * hw, 0.04, rear[0] - wt[0], 0, roof - 0.03, (rear[0] + wt[0]) / 2, liner));
  for (const s of [-1, 1]) P.push(boxR(0.36, 0.015, 0.17, s * 0.4, wt[1] - 0.05, wt[0] + 0.14, 0.25, 0, 0, liner));
  P.push(box(0.025, 0.06, 0.025, 0, wt[1] - 0.06, wt[0] + 0.09, '#111'), box(0.26, 0.075, 0.03, 0, wt[1] - 0.11, wt[0] + 0.11, '#141416'), box(0.24, 0.06, 0.005, 0, wt[1] - 0.11, wt[0] + 0.127, '#53677a'));
  if (mil) { P.push(cylG(0.62, 0.62, 0.08, 0, roof - 0.02, 0.45, '#3e3e32', 'y', 20)); P.push(box(0.5, 0.05, 0.25, 0, fl + 0.45, 0.6, '#2b2a24')); }   // gunner's ring and sling platform
  // seats
  const seatAt = (x, z, w = 0.5) => {
    P.push(box(w, 0.12, 0.5, x, fl + 0.32, z, seat));
    P.push(beam([x, fl + 0.38, z + 0.25], [x, ey + 0.02, z + 0.38], w, seat, 0.12));
    if (w < 1) P.push(box(0.26, 0.2, 0.1, x, ey + 0.14, z + 0.41, seat));
  };
  seatAt(ex, ez + 0.1); seatAt(-ex, ez + 0.1);
  if (back - ez > 1.15) seatAt(0, ez + 0.88, 2 * hw - 0.22);
  // the back of the cab (pickup, Humvee) or the parcel shelf (saloon, SUV)
  if (C.cabBack) {
    plateHole(P, 2 * hw, roof - belt, mil ? 0.7 : 1.1, (roof - belt) * (mil ? 0.35 : 0.5), 0.05, new THREE.Matrix4().makeTranslation(0, (roof + belt) / 2, rear[0]), liner);
    P.push(box(2 * hw, belt - fl, 0.05, 0, (belt + fl) / 2, rear[0], doorC));
  } else P.push(box(2 * hw, 0.03, 0.4, 0, rb[1] - 0.02, rb[0] - 0.22, trim), box(2 * hw, rb[1] - fl, 0.05, 0, (rb[1] + fl) / 2, rb[0], doorC));
  const mat = addDetail(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75, metalness: 0.05 }), mil ? 'armor' : 'fabric', mil ? 1.5 : 7, mil ? 0.55 : 0.45);   // woven trim and grained plastic / scuffed painted steel
  const group = new THREE.Group(), cab = new THREE.Mesh(merge(P), mat); cab.castShadow = true; cab.receiveShadow = true; group.add(cab);
  // windscreen glass (a faint tint)
  const gq = new THREE.BufferGeometry(); gq.setAttribute('position', new THREE.Float32BufferAttribute([-hw + 0.05, hb[1], hb[0], hw - 0.05, hb[1], hb[0], hw - 0.09, wt[1], wt[0], -hw + 0.09, wt[1], wt[0]], 3)); gq.setIndex([0, 1, 2, 0, 2, 3]);
  const glass = new THREE.Mesh(gq, new THREE.MeshBasicMaterial({ color: mil ? '#a7c2b6' : '#b8d0e0', transparent: true, opacity: mil ? 0.12 : 0.07, depthWrite: false, side: THREE.DoubleSide })); glass.renderOrder = 4; group.add(glass);
  // steering wheel
  const wheel = new THREE.Group(); wheel.position.set(ex, ey - 0.37, ez - 0.42); wheel.rotation.x = -0.42; group.add(wheel);
  const spin = new THREE.Group(); wheel.add(spin);
  const rimG = new THREE.TorusGeometry(0.185, 0.021, 8, 36);
  spin.add(new THREE.Mesh(merge([colorize(rimG, '#141416'), box(0.33, 0.04, 0.025, 0, -0.025, 0, '#1f1f23'), box(0.04, 0.15, 0.025, 0, -0.1, 0, '#1f1f23'), colorize(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 18).rotateX(Math.PI / 2), mil ? '#2e2f28' : '#26262b'), box(0.03, 0.03, 0.01, 0, 0.0, 0.03, mil ? '#555' : '#9aa0a8')]), mat));
  wheel.add(new THREE.Mesh(colorize(new THREE.CylinderGeometry(0.035, 0.05, 0.36, 10).rotateX(Math.PI / 2).translate(0, 0, -0.2), '#1b1b1e'), mat));
  // instruments: cluster behind the wheel, and the centre screen (navigation / Blue Force Tracker)
  const cl = makeScreen(0.39, 0.135, 512, 176); aim(cl.mesh, V(ex, dTop - 0.065, dashRear + 0.052), V(ex, ey, ez)); group.add(cl.mesh);
  const ctr = makeScreen(0.23, 0.14, 320, 196); aim(ctr.mesh, V(mil ? 0.32 : 0.0, dTop - 0.17, dashRear + 0.05), V(0, ey, ez + 0.3)); group.add(ctr.mesh);
  let t = 0, odo = 0;
  return {
    group, eye: V(ex, ey, ez), hideExterior: true, label: mil ? "Driver's seat (Humvee)" : "Driver's seat",
    update(pl, info) {
      const vAbs = Math.abs(pl.v); odo += vAbs * info.dt;
      spin.rotation.z = -pl.steer * 0.62 / (1 + vAbs * 0.045) * 14;
      t += info.dt; if (t < 0.066) return; t = 0;
      const met = info.units === 'metric', c = cl.c, s = pl.spec, sp = vAbs * (met ? 3.6 : 2.23694), [mxK, stK] = met ? [C.spd[0], C.spd[1]] : [Math.round(C.spd[0] * 0.62 / 10) * 10, 10];
      const night = W.env.day < 0.45, glow = night ? 1 : 0.85;
      c.fillStyle = '#050608'; c.fillRect(0, 0, 512, 176); c.globalAlpha = glow;
      dial(c, 92, 90, 80, sp, mxK, stK, C.spd[2] / 2, met ? 'km/h' : 'mph', null);
      dial(c, 420, 90, 80, pl.engOff || pl.fuel <= 0 ? 0 : pl.rpm / 1000, C.rpm, 1, 5, '×1000 r/min', C.rpm * (C.rpm > 5 ? 0.85 : 0.8));
      c.textAlign = 'center'; c.fillStyle = WHT; c.font = MONO(44, 700); c.fillText(pl.gear, 256, 62);
      c.font = MONO(17, 500); c.fillStyle = '#cfd6de'; c.fillText(String(Math.floor(odo / 1000 * (met ? 1 : 0.621))).padStart(6, '0') + (met ? ' km' : ' mi'), 256, 92);
      const f = pl.fuel / s.fuel; c.fillStyle = '#20252b'; c.fillRect(196, 112, 120, 10); c.fillStyle = f < 0.1 ? AMB : '#e9edf2'; c.fillRect(196, 112, 120 * clamp(f, 0, 1), 10);
      c.font = SANS(15, 600); c.fillStyle = DIMC; c.fillText('E', 186, 122); c.fillText('F', 326, 122);
      const rng = pl.ff > 0 && vAbs > 1 ? pl.fuel / pl.ff * vAbs / 1000 * (met ? 1 : 0.621) : null;
      c.fillStyle = '#cfd6de'; c.font = SANS(16, 500); c.fillText(rng ? 'Range ' + Math.round(rng) + (met ? ' km' : ' mi') : (mil ? 'JP-8' : 'Fuel') + ' ' + Math.round(f * 100) + '%', 256, 146);
      if (f < 0.1) { c.fillStyle = AMB; c.font = SANS(16, 700); c.fillText('LOW FUEL', 256, 168); }
      else if (pl.engOff) { c.fillStyle = RD; c.font = SANS(16, 700); c.fillText('ENGINE OFF', 256, 168); }
      else if (pl.air) { c.fillStyle = AMB; c.font = SANS(16, 700); c.fillText('AIRBORNE', 256, 168); }
      c.globalAlpha = 1; cl.tex.needsUpdate = true;
      // centre screen
      const d = ctr.c; d.fillStyle = mil ? '#071008' : '#06090d'; d.fillRect(0, 0, 320, 196);
      const h = pl.heading, hr = Math.floor(W.env.hour), mn = Math.floor((W.env.hour - hr) * 60);
      if (mil) {   // Blue Force Tracker: north-up, 4 km across
        d.strokeStyle = '#173a1c'; d.lineWidth = 1; for (let i = 1; i < 4; i++) { d.beginPath(); d.moveTo(i * 80, 0); d.lineTo(i * 80, 196); d.stroke(); d.beginPath(); d.moveTo(0, i * 49); d.lineTo(320, i * 49); d.stroke(); }
        const sc = 160 / 2000;
        for (const e of info.cs.allContacts ? info.cs.allContacts() : []) { if (!e.alive || e.kind !== 'ground') continue; const x = 160 + (e.pos.x - pl.pos.x) * sc, y = 98 + (e.pos.z - pl.pos.z) * sc; if (x < 0 || x > 320 || y < 0 || y > 196) continue; d.fillStyle = e.hostile ? RD : CYN; d.fillRect(x - 3, y - 3, 6, 6); }
        d.save(); d.translate(160, 98); d.rotate(h * D2R); d.fillStyle = '#5aa7ff'; d.beginPath(); d.moveTo(0, -9); d.lineTo(6, 7); d.lineTo(-6, 7); d.fill(); d.restore();
        d.fillStyle = GRN; d.font = MONO(15, 600); d.textAlign = 'left'; d.fillText('BFT  ' + pad(h, 3) + '°', 8, 18); d.textAlign = 'right'; d.fillText(pad(hr, 2) + ':' + pad(mn, 2) + 'L', 312, 18);
        d.textAlign = 'left'; d.fillStyle = DIMC; d.font = SANS(14, 500); d.fillText('4 km · red = hostile', 8, 188);
      } else {
        d.textAlign = 'center'; d.fillStyle = WHT; d.font = MONO(34, 600); d.fillText(pad(hr, 2) + ':' + pad(mn, 2), 160, 52);
        d.font = SANS(22, 600); d.fillStyle = CYN; d.fillText(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(h / 45) % 8] + '  ' + pad(h, 3) + '°', 160, 92);
        d.fillStyle = DIMC; d.font = SANS(18, 500); d.fillText('FM 101.3 · Radio', 160, 130);
        d.fillText(Math.round(16 + 8 * W.env.day) + ' °C outside', 160, 160);
      }
      ctr.tex.needsUpdate = true;
    },
  };
}

// ---------------- M1 Abrams driver's station ----------------
// The driver sits in the hull centre-front under a hatch, looking out through three vision periscopes in an arc.
function tankDriver(spec) {
  const P = [], E = V(0, 1.8, -2.42), wall = '#d9dbd0', dark = '#2a2c28', r = 0.2, step = 0.8, hwH = 0.135, hhH = 0.078, plW = 2 * r * Math.tan(step / 2) + 0.004, plH = 0.32;
  const glassMat = new THREE.MeshBasicMaterial({ color: '#4f8a62', transparent: true, opacity: 0.2, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const group = new THREE.Group();
  for (const a of [step, 0, -step]) {
    const C = E.clone().addScaledVector(V(-Math.sin(a), 0, -Math.cos(a)), r), mtx = new THREE.Matrix4().makeRotationY(a).setPosition(C);
    plateHole(P, plW, plH, hwH, hhH, 0.03, mtx, wall);
    for (const [w, h, x, y] of [[hwH + 0.02, 0.012, 0, hhH / 2 + 0.006], [hwH + 0.02, 0.012, 0, -hhH / 2 - 0.006], [0.012, hhH, hwH / 2 + 0.006, 0], [0.012, hhH, -hwH / 2 - 0.006, 0]]) { const g = new THREE.BoxGeometry(w, h, 0.1).translate(x, y, -0.065); g.applyMatrix4(mtx); P.push(colorize(g, '#101210')); }
    const g = new THREE.PlaneGeometry(hwH, hhH).translate(0, 0, -0.11); g.applyMatrix4(mtx); const gm = new THREE.Mesh(g, glassMat); gm.renderOrder = 4; group.add(gm);
    const lip = new THREE.BoxGeometry(plW * 0.9, 0.04, 0.05).translate(0, hhH / 2 + 0.05, 0.03); lip.applyMatrix4(mtx); P.push(colorize(lip, '#5a5d52'));   // brow pad, above the block
  }
  const ex = 2 * r / Math.cos(step / 2) / 2 * Math.sin(step * 1.5) + 0.002, ez = E.z - r / Math.cos(step / 2) * Math.cos(step * 1.5);
  for (const s of [-1, 1]) {
    P.push(box(0.03, plH, E.z + 0.45 - ez, s * (ex + 0.015), E.y, (E.z + 0.45 + ez) / 2, wall));                    // upper side walls
    P.push(box(0.42, 0.03, 0.58, s * 0.42, E.y - plH / 2, E.z + 0.21, wall));                                         // ledges
    P.push(box(0.03, E.y - plH / 2 - 0.95, 1.25, s * 0.62, (E.y - plH / 2 + 0.95) / 2, E.z, wall));                   // lower side walls
    P.push(beam([s * 0.55, 1.0, E.z - 0.4], [s * 0.55, E.y - 0.2, E.z + 0.3], 0.03, '#1b1c19'));                     // cable runs
  }
  P.push(box(0.5, 0.03, 0.75, 0, E.y + plH / 2 + 0.015, E.z + 0.1, wall));                                          // hatch
  P.push(cylG(0.24, 0.24, 0.02, 0, E.y + plH / 2 - 0.005, E.z + 0.12, '#9a9d92', 'y', 20), box(0.2, 0.025, 0.03, 0, E.y + plH / 2 - 0.03, E.z + 0.2, dark));
  P.push(box(0.44, plH, 0.03, 0, E.y, E.z + 0.45, wall));
  P.push(beam([0, E.y - plH / 2, E.z - 0.2], [0, 0.95, E.z - 0.8], 1.24, '#cfd2c6', 0.03));                         // inside of the glacis
  P.push(box(1.24, 0.03, 1.4, 0, 0.95, E.z - 0.05, dark), box(1.24, 1.05, 0.03, 0, 1.45, E.z + 0.62, '#bfc2b6'));
  // controls: T-bar steering yoke, gear selector, instrument panels
  P.push(box(0.12, 0.2, 0.18, 0.32, E.y - 0.62, E.z - 0.05, '#3a3d36'), box(0.03, 0.08, 0.03, 0.32, E.y - 0.48, E.z - 0.05, '#111'));
  const mat = addDetail(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }), 'armor', 2.2, 0.6);   // scuffed painted steel, welds and bolts
  group.add(new THREE.Mesh(bake(merge(P), 0.52, 0.22, 0.1), mat));
  group.add(new THREE.Mesh(box(0.08, 0.02, 0.08, 0, E.y + plH / 2 - 0.01, E.z + 0.35, '#e6ffe6'), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })));   // dome light
  // what the driver sees of the outside of the hull (the hull itself is hidden here: its glacis passes just under the eye)
  const paint = spec.paint || '#a38f68', p2 = '#' + new THREE.Color(paint).multiplyScalar(0.85).getHexString(), X = [];
  X.push(profG([[-3.95, 1.32], [-2.68, 1.675], [-2.68, 1.3], [-3.95, 1.0]], 3.6, 0, paint));
  for (const s of [-1, 1]) X.push(box(0.62, 0.22, 7.4, s * 1.53, 1.86, 0, paint), box(0.1, 0.78, 6.9, s * 1.86, 1.22, -0.15, p2));
  X.push(box(0.5, 0.3, 0.2, -1.0, 1.5, -3.92, '#fff4d0'), box(0.5, 0.3, 0.2, 1.0, 1.5, -3.92, '#fff4d0'));
  const hullOut = new THREE.Mesh(merge(X), addDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), 'armor', 0.55, 0.75)); hullOut.receiveShadow = true; group.add(hullOut);
  const tbar = new THREE.Group(); tbar.position.set(0, E.y - 0.52, E.z - 0.2); group.add(tbar);
  tbar.add(new THREE.Mesh(bake(merge([cylG(0.016, 0.016, 0.5, 0, 0, 0, '#2c2c2c', 'x', 8), cylG(0.026, 0.026, 0.11, -0.25, 0, 0, '#101010', 'x', 10), cylG(0.026, 0.026, 0.11, 0.25, 0, 0, '#101010', 'x', 10), cylG(0.02, 0.025, 0.3, 0, -0.15, 0.02, '#2c2c2c')])), mat));
  const did = makeScreen(0.2, 0.14, 300, 210); aim(did.mesh, V(0.24, E.y - 0.26, E.z - 0.16), E); group.add(did.mesh);
  const warn = makeScreen(0.16, 0.11, 240, 165); aim(warn.mesh, V(-0.24, E.y - 0.26, E.z - 0.16), E); group.add(warn.mesh);
  for (const sc of [did, warn]) { const p = sc.mesh.geometry.parameters, b = new THREE.Mesh(new THREE.PlaneGeometry(p.width + 0.035, p.height + 0.035), new THREE.MeshBasicMaterial({ color: '#25281f', fog: false, side: THREE.DoubleSide })); b.position.copy(sc.mesh.position); b.quaternion.copy(sc.mesh.quaternion); b.translateZ(-0.004); group.add(b); }   // bezels
  let t = 0;
  return {
    group, eye: E, hideExterior: [0], label: "Driver's station",   // hide the hull, keep the turret and gun
    update(pl, info) {
      tbar.rotation.z = -pl.steer * 0.45;
      t += info.dt; if (t < 0.1) return; t = 0;
      const met = info.units === 'metric', c = did.c, s = pl.spec, sp = Math.abs(pl.v) * (met ? 3.6 : 2.23694);
      c.fillStyle = '#020603'; c.fillRect(0, 0, 300, 210); c.textAlign = 'left';
      c.fillStyle = GRN; c.font = SANS(18, 700); c.fillText("DRIVER'S INTEGRATED DISPLAY", 10, 22);
      c.font = MONO(46, 700); c.fillText(String(Math.round(sp)).padStart(3, ' '), 10, 78); c.font = SANS(18, 600); c.fillText(met ? 'KM/H' : 'MPH', 100, 78);
      c.font = MONO(38, 700); c.textAlign = 'right'; c.fillText(pl.gear, 290, 76); c.textAlign = 'left';
      c.font = MONO(17, 500); c.fillStyle = '#b8ffcc';
      c.fillText('TURBINE ' + (pl.engOff || pl.fuel <= 0 ? 'OFF' : Math.round(pl.rpm) + ' N2'), 10, 108);
      c.fillText('FUEL ' + Math.round(pl.fuel) + ' L  ' + Math.round(pl.fuel / s.fuel * 100) + '%', 10, 132);
      c.fillText('HDG ' + pad(pl.heading, 3) + '°  SLOPE ' + Math.round(pl.pitch / D2R) + '°', 10, 156);
      c.fillText('TURRET ' + pad(((-pl.tYaw / D2R) % 360 + 360) % 360, 3) + '° REL', 10, 180);
      c.fillStyle = pl.hp < 50 ? AMB : GRN; c.fillText('HULL ' + Math.max(0, Math.round(pl.hp)) + '%', 10, 204);
      did.tex.needsUpdate = true;
      const w = warn.c; w.fillStyle = '#060606'; w.fillRect(0, 0, 240, 165);
      const lamps = [['MASTER CAUTION', pl.hp < 50 || pl.fuel < s.fuel * 0.1, AMB], ['LOW FUEL', pl.fuel < s.fuel * 0.1, AMB], ['ENGINE OFF', pl.engOff || pl.fuel <= 0, RD], ['SMOKE', pl.smokeT > 0, CYN], ['FIRE', pl.hp < 25, RD]];
      lamps.forEach(([txt, on, col], i) => { const y = 6 + i * 31; w.fillStyle = on ? col : '#1d1f1d'; w.fillRect(8, y, 224, 26); w.fillStyle = on ? '#000' : '#444'; w.font = SANS(17, 700); w.textAlign = 'center'; w.fillText(txt, 120, y + 19); });
      warn.tex.needsUpdate = true;
    },
  };
}

// ---------------- Virginia-class control room ----------------
function subRoom(spec, model) {
  const P = [], Lt = [], sz = model.eye.z + 1.6, Dk = -0.7, Cy = Dk + 2.5, z0 = sz - 6.5, z1 = sz + 5.5, zc = (z0 + z1) / 2, LEN = z1 - z0, WX = 3.4;
  const E = V(0.3, Dk + 0.2 + 1.62, sz + 4.1);
  const deck = '#59626b', wallC = '#c3c8c9', ceil = '#d7dad6', cons = '#4a535b', consD = '#2a3036', bezel = '#16191c', railC = '#9aa1a6', seatC = '#2e3a4a';
  const group = new THREE.Group(), screens = {};
  const scr = (key, w, h, cw, ch, pos, n, up) => { const s = makeScreen(w, h, cw, ch); aim(s.mesh, pos.clone().addScaledVector(n, 0.012), pos.clone().add(n), up); group.add(s.mesh); screens[key] = s; return s; };
  // shell: deck, deckhead, side walls with frames, bulkheads with a watertight door, ladder aft
  P.push(box(2 * WX, 0.06, LEN, 0, Dk, zc, deck));
  for (let z = z0 + 0.6; z < z1; z += 1.2) P.push(box(2 * WX - 0.2, 0.065, 0.04, 0, Dk + 0.001, z, '#4c545c'));
  P.push(box(2 * WX, 0.06, LEN, 0, Cy, zc, ceil));
  for (const s of [-1, 1]) {
    P.push(box(0.06, Cy - Dk, LEN, s * WX, (Cy + Dk) / 2, zc, wallC));
    P.push(beam([s * WX, Cy - 0.6, zc], [s * (WX - 0.6), Cy, zc], LEN, '#ced2d0', 0.04));                    // curved shoulder of the hull
    for (let z = z0 + 0.75; z < z1; z += 1.5) P.push(box(0.1, Cy - Dk, 0.12, s * (WX - 0.05), (Cy + Dk) / 2, z, '#aeb3b5'));   // hull frames
  }
  P.push(box(2 * WX, Cy - Dk, 0.06, 0, (Cy + Dk) / 2, z0, '#b5bbbe'), box(2 * WX, Cy - Dk, 0.06, 0, (Cy + Dk) / 2, z1, '#b5bbbe'));
  P.push(box(0.95, 1.8, 0.04, 0, Dk + 1.0, z0 + 0.04, '#7a8288'), box(0.8, 1.6, 0.05, 0, Dk + 0.98, z0 + 0.06, '#6a7278'), cylG(0.12, 0.12, 0.05, 0, Dk + 1.0, z0 + 0.1, '#c9b037', 'z', 14));
  for (const s of [-1, 1]) P.push(cylG(0.03, 0.03, Cy - Dk, -2.2 + s * 0.22, (Cy + Dk) / 2, z1 - 0.3, railC));
  for (let y = Dk + 0.3; y < Cy; y += 0.3) P.push(cylG(0.018, 0.018, 0.44, -2.2, y, z1 - 0.3, railC, 'x', 8));
  // overhead: pipes, cable trays, emergency air manifolds, lights
  const pipes = [[-2.9, 0.09, '#e8e8e8'], [-2.65, 0.06, '#7f8a93'], [-2.4, 0.05, '#2c5aa0'], [2.2, 0.07, '#d8c048'], [2.5, 0.05, '#3f7a4a'], [2.8, 0.08, '#b04030'], [-0.7, 0.05, '#9aa3aa'], [0.9, 0.04, '#cfcfcf']];
  for (const [x, r, c] of pipes) P.push(cylG(r, r, LEN, x, Cy - 0.12 - r, zc, c, 'z', 10));
  for (const s of [-1, 1]) P.push(box(0.42, 0.05, LEN, s * 1.9, Cy - 0.28, zc, '#8a9096'), box(0.36, 0.04, LEN, s * 1.9, Cy - 0.25, zc, '#3d4247'));
  for (let z = z0 + 1; z < z1; z += 2.5) P.push(box(0.16, 0.12, 0.4, -2.75, Cy - 0.42, z, '#d9b21f'), cylG(0.06, 0.06, 0.6, -3.15, Dk + 0.6, z + 0.3, '#b3201a'));
  for (let z = z0 + 1.2; z < z1 - 0.5; z += 2.0) for (const x of [-1.0, 1.35]) Lt.push(box(0.3, 0.03, 1.3, x, Cy - 0.04, z, '#fffbea'));
  // ship control station (forward): helmsman and planesman with yokes, diving officer's panel above
  P.push(profG([[z0 + 0.5, Dk], [z0 + 1.45, Dk], [z0 + 1.45, Dk + 0.72], [z0 + 1.05, Dk + 0.82], [z0 + 0.6, Dk + 1.62], [z0 + 0.5, Dk + 1.62]], 3.3, 0, cons));
  const nSC = V(0, 0.45, 0.8).normalize();
  for (const s of [-1, 1]) {
    P.push(boxR(1.32, 0.8, 0.02, s * 0.8, Dk + 1.22, z0 + 0.82, -Math.asin(nSC.y), 0, 0, bezel));
    P.push(beam([s * 0.8, Dk + 0.84, z0 + 1.2], [s * 0.8, Dk + 0.84, z0 + 1.55], 0.05, '#222'), box(0.38, 0.05, 0.05, s * 0.8, Dk + 0.84, z0 + 1.57, '#111'), box(0.05, 0.12, 0.05, s * 0.8 - 0.19, Dk + 0.87, z0 + 1.57, '#111'), box(0.05, 0.12, 0.05, s * 0.8 + 0.19, Dk + 0.87, z0 + 1.57, '#111'));
    P.push(cylG(0.05, 0.08, 0.42, s * 0.8, Dk + 0.21, z0 + 2.1, '#3b3f44'), box(0.5, 0.1, 0.5, s * 0.8, Dk + 0.47, z0 + 2.1, seatC), box(0.5, 0.62, 0.08, s * 0.8, Dk + 0.82, z0 + 2.36, seatC));
  }
  scr('helm', 1.25, 0.72, 512, 296, V(-0.8, Dk + 1.22, z0 + 0.83), nSC);
  scr('dive', 1.25, 0.72, 512, 296, V(0.8, Dk + 1.22, z0 + 0.83), nSC);
  P.push(box(3.0, 0.66, 0.05, 0, Dk + 2.03, z0 + 0.05, bezel));
  scr('ballast', 2.9, 0.58, 1024, 205, V(0, Dk + 2.03, z0 + 0.08), V(0, 0, 1));
  // port side: sonar and fire control; starboard: navigation, ESM / radio, reactor plant
  const consoleAt = (s, z, key, title) => {
    const x = s * WX, ang = 0.3, n = V(-s * Math.cos(ang), Math.sin(ang), 0);
    P.push(box(0.75, 0.78, 1.22, x - s * 0.4, Dk + 0.39, z, cons), box(0.38, 0.04, 1.12, x - s * 0.92, Dk + 0.8, z, consD), box(0.3, 0.02, 0.5, x - s * 0.92, Dk + 0.83, z, '#15181b'));
    P.push(boxR(0.14, 0.82, 1.24, x - s * 0.2, Dk + 1.26, z, 0, 0, -s * ang, consD));
    const c = V(x - s * 0.2, Dk + 1.26, z).addScaledVector(n, 0.07);
    scr(key, 1.12, 0.68, 480, 292, c, n);
    const cx = x - s * 1.5;
    P.push(cylG(0.05, 0.08, 0.42, cx, Dk + 0.21, z, '#3b3f44'), box(0.5, 0.1, 0.5, cx, Dk + 0.47, z, seatC), box(0.08, 0.6, 0.5, cx - s * 0.27, Dk + 0.82, z, seatC));
  };
  consoleAt(-1, sz - 2.9, 'bb', 'sonar broadband'); consoleAt(-1, sz - 1.58, 'ta', 'towed array'); consoleAt(-1, sz - 0.26, 'fc', 'fire control'); consoleAt(-1, sz + 1.06, 'wpn', 'weapons');
  consoleAt(1, sz - 0.6, 'esm', 'esm'); consoleAt(1, sz + 0.72, 'rx', 'reactor');
  P.push(box(0.95, 0.9, 1.7, WX - 0.6, Dk + 0.45, sz - 2.5, cons), box(0.05, 0.35, 1.7, WX - 0.13, Dk + 1.1, sz - 2.5, consD));
  scr('nav', 0.84, 1.52, 300, 540, V(WX - 0.6, Dk + 0.915, sz - 2.5), V(-Math.sin(0.25), Math.cos(0.25), 0), V(0, 0, -1));
  // the conn: raised platform, handrail, two photonics-mast displays and the overhead repeater
  P.push(box(2.6, 0.2, 2.4, 0.3, Dk + 0.1, sz + 3.4, '#3c444c'));
  for (const [x, z] of [[-1.0, sz + 2.2], [1.6, sz + 2.2], [-1.0, sz + 4.6], [1.6, sz + 4.6]]) P.push(cylG(0.025, 0.025, 1.0, x, Dk + 0.7, z, railC, 'y', 8));
  P.push(beam([-1.0, Dk + 1.2, sz + 2.2], [-1.0, Dk + 1.2, sz + 4.6], 0.04, railC), beam([1.6, Dk + 1.2, sz + 2.2], [1.6, Dk + 1.2, sz + 4.6], 0.04, railC));
  const mastX = [E.x - 0.68, E.x + 0.68], my = Dk + 1.72, mz = sz + 1.95;
  for (const x of mastX) P.push(box(1.24, 0.8, 0.1, x, my, mz - 0.06, bezel), box(0.12, my - Dk, 0.12, x, (my + Dk) / 2 - 0.2, mz - 0.12, cons));
  P.push(box(1.1, 0.24, 0.06, E.x, Cy - 0.33, sz + 1.38, bezel), beam([E.x, Cy - 0.2, sz + 1.36], [E.x, Cy, sz + 1.36], 0.05, '#333'));
  scr('rep', 1.02, 0.18, 512, 90, V(E.x, Cy - 0.33, sz + 1.415), V(0, 0, 1));
  const lab = [scr('lab1', 1.12, 0.09, 512, 42, V(mastX[0], my - 0.355, mz), V(0, 0, 1)), scr('lab2', 1.12, 0.09, 512, 42, V(mastX[1], my - 0.355, mz), V(0, 0, 1))];
  const room = addDetail(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }), 'grain', 3, 0.45), lightM = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  group.add(new THREE.Mesh(bake(merge(P)), room), new THREE.Mesh(merge(Lt), lightM));
  // live mast picture: a render target from the photonics mast head; display 2 is a zoomed low-light TV channel
  const rt = new THREE.WebGLRenderTarget(768, 432); rt.texture.colorSpace = THREE.SRGBColorSpace;
  const mastCam = new THREE.PerspectiveCamera(32, 16 / 9, 0.5, 90000);
  const visMat = new THREE.MeshBasicMaterial({ map: rt.texture, fog: false, toneMapped: false });
  const irMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: rt.texture }, uZoom: { value: 0.25 }, uT: { value: 0 }, uGain: { value: 2 } },
    vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: `#include <logdepthbuf_pars_fragment>
      uniform sampler2D map; uniform float uZoom, uT, uGain; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        #include <logdepthbuf_fragment>
        vec2 uv = 0.5 + (vUv - 0.5) * uZoom; vec3 c = texture2D(map, uv).rgb; float l = dot(c, vec3(0.299, 0.587, 0.114));
        float g = 1.0 - exp(-l * uGain); g += (h(floor(vUv * vec2(640.0, 360.0)) + uT) - 0.5) * 0.09; g *= 0.93 + 0.07 * sin(vUv.y * 1100.0);
        vec2 d = abs(vUv - 0.5); float ret = (d.x < 0.0018 && d.y > 0.03 && d.y < 0.16) || (d.y < 0.003 && d.x > 0.02 && d.x < 0.09) ? 1.0 : 0.0;
        gl_FragColor = vec4(mix(g * vec3(0.78, 1.0, 0.8), vec3(0.1, 0.1, 0.1), ret), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const down = makeScreen(1.12, 0.63, 480, 270);
  const disp = mastX.map((x, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.63), i ? irMat : visMat); m.position.set(x, my + 0.02, mz); group.add(m); return m; });
  // sonar waterfall buffers
  const wf = [document.createElement('canvas'), document.createElement('canvas')]; for (const c of wf) { c.width = 256; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 256, 200); }
  const track = []; let t = 0, trT = 0, fc = 0, chart = null, chartT = 0, mastUp = false, mastBrg = 0;
  const contacts = (pl, cs) => (cs && cs.allContacts ? cs.allContacts() : []).filter(e => e.alive && (e.kind === 'ship' || e.kind === 'sub')).map(e => {
    const dx = e.pos.x - pl.pos.x, dz = e.pos.z - pl.pos.z, d = Math.hypot(dx, dz), brg = ((Math.atan2(dx, -dz) / D2R) + 360) % 360;
    return { e, d, brg, spd: e.vel ? Math.hypot(e.vel.x, e.vel.z) : 0, crs: e.vel ? ((Math.atan2(e.vel.x, -e.vel.z) / D2R) + 360) % 360 : 0 };
  }).sort((a, b) => a.d - b.d);
  const waterfall = (k, pl, cl, towed) => {
    const c = wf[k], x = c.getContext('2d'); x.drawImage(c, 0, 1);
    const img = x.createImageData(256, 1), self = Math.abs(pl.v) / KT / 30, flow = towed && Math.abs(pl.v) / KT > 12, acc = new Float32Array(256);
    for (let i = 0; i < 256; i++) acc[i] = Math.random() * (0.16 + self * 0.45 + (flow ? 0.5 : 0));
    const put = (b, lvl) => { const xi = b / (towed ? 180 : 360) * 256; for (let j = -3; j <= 3; j++) { const ii = Math.round(xi) + j; if (ii >= 0 && ii < 256) acc[ii] += lvl * Math.exp(-(j * j) / 2.2) * (0.75 + Math.random() * 0.5); } };
    for (const o of cl) {
      if (o.d > 60000) continue;
      const lvl = clamp(1.25 - Math.log10(Math.max(o.d, 300) / 1000) * 0.55, 0, 1.1) * (0.45 + Math.min(1, o.spd / 9)) * 0.75;
      if (towed) { const rel = Math.abs(((o.brg - pl.heading + 540) % 360) - 180); put(180 - rel, lvl); }
      else { const rel = ((o.brg - pl.heading) + 360) % 360; if (rel < 150 || rel > 210) put(o.brg, lvl); }   // the hull array is deaf in the baffles astern
    }
    for (let i = 0; i < 256; i++) { const g = clamp(acc[i], 0, 1); img.data[i * 4] = 40 * g; img.data[i * 4 + 1] = 255 * g; img.data[i * 4 + 2] = 110 * g; img.data[i * 4 + 3] = 255; }
    x.putImageData(img, 0, 0);
  };
  const red = new THREE.Color(1, 0.3, 0.28), white = new THREE.Color(1, 1, 1), warnC = new THREE.Color(1, 0.55, 0.2);
  return {
    group, eye: E, hideExterior: true, label: 'Control room',
    get mastUp() { return mastUp; },
    render(renderer, scene, pl, cs) {   // the live mast picture, at half the frame rate
      mastUp = pl.depth <= 22;
      for (const [i, m] of disp.entries()) m.material = mastUp ? (i ? irMat : visMat) : down.mat;
      if (!mastUp || (fc = (fc + 1) % 2)) return;
      mastCam.position.set(0, model.R + 10.2, model.eye.z).applyQuaternion(pl.q).add(pl.pos);   // above the tallest mast mastCam.position.y = Math.max(mastCam.position.y, W.SEA + 1.7) + Math.sin(performance.now() / 900) * 0.15;
      const sel = cs && cs.sel && cs.sel.alive ? cs.sel : null;
      if (sel) { mastCam.up.set(0, 1, 0); mastCam.lookAt(sel.pos.x, Math.max(sel.pos.y, W.SEA) + 4, sel.pos.z); mastBrg = ((Math.atan2(sel.pos.x - pl.pos.x, -(sel.pos.z - pl.pos.z)) / D2R) + 360) % 360; }
      else { mastBrg = pl.heading; const h = pl.hdg; mastCam.up.set(0, 1, 0); mastCam.lookAt(mastCam.position.x + Math.sin(h) * 100, mastCam.position.y - 0.8, mastCam.position.z - Math.cos(h) * 100); }
      const ext = model.exterior || []; for (const o of ext) o.visible = true; group.visible = false;
      const au = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
      const prev = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(scene, mastCam); renderer.setRenderTarget(prev);
      renderer.shadowMap.autoUpdate = au; for (const o of ext) o.visible = false; group.visible = true;
      irMat.uniforms.uT.value = (irMat.uniforms.uT.value + 1.7) % 100; irMat.uniforms.uGain.value = 1.6 + (1 - W.env.day) * 9;
    },
    update(pl, info) {
      const cs = info.cs, met = info.units === 'metric', du = met ? 1 : 1 / FT, dl = met ? ' M' : ' FT', s = pl.spec, kt = Math.abs(pl.v) / KT;
      // lighting: rigged for red at night, flashing amber with a torpedo in the water
      const night = W.env.day < 0.35, flash = pl.torpWarn && Math.floor(performance.now() / 400) % 2 === 0;
      room.color.copy(flash ? warnC : night ? red : white); lightM.color.copy(flash ? warnC : night ? red : white);
      trT -= info.dt; if (trT <= 0) { trT = 4; const g = W.toGeo(pl.pos.x, pl.pos.z); track.push(g); if (track.length > 400) track.shift(); }
      t += info.dt; if (t < 0.12) return; t = 0;
      const cl = contacts(pl, cs), sel = cs && cs.sel;
      waterfall(0, pl, cl, false); waterfall(1, pl, cl, true);
      // sonar broadband
      let c = screens.bb.c; panelBg(c, 480, 292, 'SONAR · SPHERICAL ARRAY · BROADBAND', 'TRUE BEARING');
      c.imageSmoothingEnabled = false; c.drawImage(wf[0], 0, 0, 256, 200, 8, 48, 464, 236);
      c.strokeStyle = '#2b5a3a'; c.fillStyle = DIMC; c.font = SANS(14, 500); c.textAlign = 'center';
      for (let b = 0; b <= 360; b += 45) { const x = 8 + b / 360 * 464; c.beginPath(); c.moveTo(x, 40); c.lineTo(x, 48); c.stroke(); c.fillText(pad(b % 360, 3), x, 38 + 0); }
      const hx = 8 + pl.heading / 360 * 464; c.strokeStyle = CYN; c.beginPath(); c.moveTo(hx, 48); c.lineTo(hx, 60); c.stroke();
      if (sel) { const o = cl.find(q => q.e === sel); if (o) { const x = 8 + o.brg / 360 * 464; c.strokeStyle = AMB; c.strokeRect(x - 6, 48, 12, 236); } }
      screens.bb.tex.needsUpdate = true;
      // towed array
      c = screens.ta.c; panelBg(c, 480, 292, 'SONAR · TB-29 TOWED ARRAY', 'RELATIVE BEARING (AMBIGUOUS)');
      c.drawImage(wf[1], 0, 0, 256, 200, 8, 48, 464, 236); c.fillStyle = DIMC; c.font = SANS(14, 500); c.textAlign = 'center';
      for (let b = 0; b <= 180; b += 30) c.fillText(pad(b, 3), 8 + b / 180 * 464, 38);
      if (kt > 12) { c.fillStyle = AMB; c.font = SANS(22, 700); c.fillText('FLOW NOISE — SLOW BELOW 12 KT', 240, 170); }
      screens.ta.tex.needsUpdate = true;
      // fire control: target motion analysis
      c = screens.fc.c; panelBg(c, 480, 292, 'FIRE CONTROL · TARGET MOTION ANALYSIS', cl.length + ' CONTACTS');
      const R = 105, cx = 120, cy = 172, scl = R / 30000;
      c.strokeStyle = '#1d3b4a'; c.lineWidth = 1; for (const k of [1, 2, 3]) { c.beginPath(); c.arc(cx, cy, R * k / 3, 0, Math.PI * 2); c.stroke(); }
      c.fillStyle = '#5aa7ff'; c.beginPath(); c.arc(cx, cy, 4, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#5aa7ff'; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, cy - 18); c.stroke();
      for (const o of cl) { const a = (o.brg - pl.heading) * D2R, r = o.d * scl; if (r > R) continue; c.fillStyle = o.e.hostile ? RD : WHT; c.fillRect(cx + Math.sin(a) * r - 3, cy - Math.cos(a) * r - 3, 6, 6); if (o.e === sel) { c.strokeStyle = AMB; c.strokeRect(cx + Math.sin(a) * r - 7, cy - Math.cos(a) * r - 7, 14, 14); } }
      c.font = MONO(14, 500); c.textAlign = 'left';
      cl.slice(0, 7).forEach((o, i) => { c.fillStyle = o.e === sel ? AMB : o.e.hostile ? '#ff8f8f' : WHT; c.fillText(`S${i + 1} ${pad(o.brg, 3)} ${(o.d / 1000).toFixed(1).padStart(5)}K ${pad(o.crs, 3)} ${Math.round(o.spd / KT).toString().padStart(2)}KT`, 238, 58 + i * 22); });
      if (sel && sel.alive) { const o = cl.find(q => q.e === sel); if (o) { c.fillStyle = o.d < 38000 ? GRN : AMB; c.font = SANS(17, 700); c.fillText(o.d < 38000 ? 'SOLUTION · MK 48 RUN ' + Math.floor(o.d / 28 / 60) + ':' + pad(o.d / 28 % 60, 2) : 'OUT OF MK 48 RANGE', 238, 230); } }
      c.fillStyle = DIMC; c.font = SANS(14, 500); c.fillText('T next contact · Enter fire · R weapon', 238, 276);
      screens.fc.tex.needsUpdate = true;
      // weapons
      c = screens.wpn.c; panelBg(c, 480, 292, 'WEAPONS CONTROL · TUBES 1–4', 'TORPEDO ROOM');
      const nt = cs && cs.ammo ? cs.ammo.torp || 0 : 0, nh = cs && cs.ammo ? cs.ammo.agm || 0 : 0;
      for (let i = 0; i < 4; i++) { const ok = nt > i; c.fillStyle = ok ? '#0f2a17' : '#1a1a1a'; c.fillRect(10, 42 + i * 38, 300, 32); c.fillStyle = ok ? GRN : DIMC; c.font = MONO(16, 600); c.fillText(`TUBE ${i + 1}  ${ok ? 'MK 48 ADCAP  READY' : 'EMPTY'}`, 18, 64 + i * 38); }
      c.font = MONO(16, 500); c.fillStyle = WHT; c.fillText('MK 48 STOWED  ' + Math.max(0, nt - 4), 324, 64); c.fillText('UGM-84        ' + nh, 324, 92); c.fillText('DECOYS        ' + (cs && cs.ammo ? cs.ammo.flares : 0), 324, 120);
      c.fillStyle = pl.wsel === 'torp' ? AMB : CYN; c.fillText('SELECTED ' + (pl.wsel === 'torp' ? 'MK 48' : 'HARPOON'), 324, 148);
      const run = (info.torps || []).filter(q => q.owner === 'player'); c.fillStyle = DIMC; c.font = SANS(16, 600); c.fillText(run.length ? 'WEAPONS RUNNING' : 'NO WEAPONS IN THE WATER', 18, 216);
      run.slice(0, 3).forEach((q, i) => { c.fillStyle = q.target ? GRN : AMB; c.font = MONO(15, 500); c.fillText(`#${i + 1} RUN ${(q.dist / 1000).toFixed(1)} KM  ${q.target ? 'WIRE · HOMING ' + q.target.name.toUpperCase().slice(0, 16) : 'SEARCHING'}`, 18, 240 + i * 20); });
      screens.wpn.tex.needsUpdate = true;
      // ESM / radio (needs a mast above the water)
      c = screens.esm.c; panelBg(c, 480, 292, 'ESM · RADIO ROOM', mastUp ? 'MAST UP' : 'MASTS LOWERED');
      if (!mastUp) { c.fillStyle = DIMC; c.font = SANS(22, 600); c.textAlign = 'center'; c.fillText('No ESM below periscope depth', 240, 150); c.fillText('P = come to periscope depth', 240, 182); }
      else { const em = cl.filter(o => o.e.hostile && o.d < 80000).slice(0, 8); c.font = MONO(16, 500); c.textAlign = 'left'; if (!em.length) { c.fillStyle = DIMC; c.fillText('NO RADAR INTERCEPTS', 16, 70); } em.forEach((o, i) => { c.fillStyle = o.d < 20000 ? RD : AMB; c.fillText(`BRG ${pad(o.brg, 3)}  SEARCH RADAR  ${o.d < 20000 ? 'STRONG — COUNTER-DETECTION RISK' : 'WEAK'}`, 16, 66 + i * 24); }); }
      screens.esm.tex.needsUpdate = true;
      // reactor plant
      c = screens.rx.c; panelBg(c, 480, 292, 'PROPULSION · S9G REACTOR', 'STEAM PLANT');
      const pw = clamp(0.06 + 0.94 * (kt / 35) ** 3, 0.06, 1); c.fillStyle = '#132029'; c.fillRect(16, 50, 448, 26); c.fillStyle = pw > 0.9 ? AMB : GRN; c.fillRect(16, 50, 448 * pw, 26);
      c.fillStyle = '#000'; c.font = SANS(18, 700); c.textAlign = 'left'; c.fillText('REACTOR POWER ' + Math.round(pw * 100) + '%', 22, 70);
      row(c, 16, 112, 'Tavg', (281 + pw * 16).toFixed(1) + ' °C'); row(c, 16, 140, 'Pressure', (155.1 + pw * 0.6).toFixed(1) + ' bar'); row(c, 16, 168, 'Shaft', Math.round(Math.abs(pl.v) / s.vsub * 138) + ' RPM' + (pl.v < -0.2 ? ' ASTERN' : ''));
      row(c, 16, 196, 'Bell', ['FULL ASTERN', 'HALF ASTERN', 'SLOW ASTERN', 'STOP', 'ONE THIRD', 'TWO THIRDS', 'FULL', 'FLANK'][pl.order + 3], CYN); row(c, 16, 224, 'Plant', pl.hp < 50 ? 'DAMAGE — CASUALTY DRILL' : 'NORMAL', pl.hp < 50 ? AMB : GRN);
      screens.rx.tex.needsUpdate = true;
      // helm and diving
      c = screens.helm.c; panelBg(c, 512, 296, 'SHIP CONTROL · HELM', 'STEERING');
      c.save(); c.beginPath(); c.rect(16, 44, 480, 60); c.clip(); c.fillStyle = '#0b141b'; c.fillRect(16, 44, 480, 60); c.strokeStyle = WHT; c.fillStyle = WHT; c.font = MONO(15, 500); c.textAlign = 'center';
      for (let hh = Math.floor((pl.heading - 50) / 5) * 5; hh <= pl.heading + 50; hh += 5) { const x = 256 + (hh - pl.heading) * 4.6, q = ((hh % 360) + 360) % 360; c.beginPath(); c.moveTo(x, 104); c.lineTo(x, q % 10 ? 96 : 90); c.stroke(); if (q % 10 === 0) c.fillText(pad(q, 3), x, 80); }
      c.restore(); c.fillStyle = AMB; c.beginPath(); c.moveTo(256, 104); c.lineTo(248, 116); c.lineTo(264, 116); c.fill();
      row(c, 20, 150, 'Course', pad(pl.heading, 3) + '°', WHT, 24); row(c, 20, 184, 'Rudder', Math.abs(Math.round(pl.rud * 35)) + '° ' + (pl.rud > 0.02 ? 'RIGHT' : pl.rud < -0.02 ? 'LEFT' : 'AMIDSHIPS'), WHT, 24);
      row(c, 20, 218, 'Speed', kt.toFixed(1) + ' KT', WHT, 24); row(c, 20, 252, 'Turn', (pl.yawRate / D2R * 60).toFixed(0) + ' °/MIN', WHT, 24);
      c.textAlign = 'right'; c.fillStyle = CYN; c.font = SANS(24, 700); c.fillText(['ALL BACK FULL', 'BACK TWO THIRDS', 'BACK ONE THIRD', 'ALL STOP', 'AHEAD ONE THIRD', 'AHEAD TWO THIRDS', 'AHEAD FULL', 'AHEAD FLANK'][pl.order + 3], 496, 150);
      screens.helm.tex.needsUpdate = true;
      c = screens.dive.c; panelBg(c, 512, 296, 'SHIP CONTROL · DIVING', 'DEPTH CONTROL');
      const bed = (() => { const g = W.toGeo(pl.pos.x, pl.pos.z); return W.SEA - W.rawElev(g.lat, g.lon) - pl.depth - s.axis - 5.2; })();
      c.fillStyle = pl.depth > s.testDepth ? RD : WHT; c.font = MONO(54, 700); c.textAlign = 'left'; c.fillText(Math.round(pl.depth * du) + dl, 20, 100);
      row(c, 20, 140, 'Ordered', Math.round(pl.depthOrder * du) + dl, CYN, 22); row(c, 20, 170, 'Rate', (-(pl.ddepth || 0) * du * 60).toFixed(0) + (met ? ' M/MIN' : ' FT/MIN'), WHT, 22);
      row(c, 20, 200, 'Pitch', (pl.dpitch / D2R).toFixed(1) + '°', WHT, 22); row(c, 20, 230, 'Under keel', Math.max(0, Math.round(bed * du)) + dl, bed < 30 ? AMB : WHT, 22);
      row(c, 20, 260, 'Planes', Math.round(clamp(pl.dpitch / 0.26, -1, 1) * 20) + '° ' + (pl.dpitch > 0.01 ? 'RISE' : pl.dpitch < -0.01 ? 'DIVE' : ''), WHT, 22);
      const bx = 440, by0 = 44, bh = 240, dm = s.crushDepth * 1.1; c.fillStyle = '#0b141b'; c.fillRect(bx, by0, 40, bh);
      c.fillStyle = '#5aa7ff'; c.fillRect(bx, by0 + bh * clamp(pl.depth / dm, 0, 1) - 3, 40, 6); c.fillStyle = CYN; c.fillRect(bx - 8, by0 + bh * clamp(pl.depthOrder / dm, 0, 1) - 1, 56, 2);
      c.fillStyle = AMB; c.fillRect(bx, by0 + bh * s.testDepth / dm, 40, 2); c.fillStyle = RD; c.fillRect(bx, by0 + bh * s.crushDepth / dm, 40, 2);
      screens.dive.tex.needsUpdate = true;
      // ballast control panel: main ballast tanks, trim, hull openings
      c = screens.ballast.c; c.fillStyle = '#04080b'; c.fillRect(0, 0, 1024, 205); c.fillStyle = CYN; c.font = SANS(24, 700); c.textAlign = 'left'; c.fillText('BALLAST CONTROL · MAIN BALLAST TANKS · TRIM · HULL OPENINGS', 16, 30);
      const flood = clamp(pl.depth / 8, 0, 1), blow = pl.depthOrder === 0 && pl.depth > 3;
      c.strokeStyle = '#8fa3b4'; c.lineWidth = 2; c.beginPath(); c.ellipse(512, 120, 420, 50, 0, 0, Math.PI * 2); c.stroke();
      for (const [x, w, n] of [[150, 150, 'MBT 1 FWD'], [724, 150, 'MBT 2 AFT']]) { c.fillStyle = '#0b2030'; c.fillRect(x, 92, w, 56); c.fillStyle = blow ? '#e0e8f0' : '#2a6db0'; c.fillRect(x, 92 + 56 * (1 - flood), w, 56 * flood); c.fillStyle = WHT; c.font = SANS(17, 600); c.fillText(n + ' ' + Math.round(flood * 100) + '%', x + 6, 168); }
      c.fillStyle = '#0b2030'; c.fillRect(440, 100, 144, 40); c.fillStyle = '#2a6db0'; c.fillRect(440, 100, 72 + clamp(pl.dpitch * 300, -70, 70), 40); c.fillStyle = WHT; c.fillText('TRIM', 492, 126);
      c.font = SANS(18, 700); c.fillStyle = blow ? AMB : GRN; c.fillText(blow ? 'BLOWING MAIN BALLAST' : pl.depth < 1 ? 'VENTS SHUT · SURFACED' : 'VENTS SHUT · RIG FOR DIVE', 16, 196);
      c.fillStyle = GRN; c.textAlign = 'right'; c.fillText('HULL OPENINGS: GREEN BOARD', 1008, 196);
      screens.ballast.tex.needsUpdate = true;
      // overhead repeater
      c = screens.rep.c; c.fillStyle = '#080202'; c.fillRect(0, 0, 512, 90); c.fillStyle = '#ff5a3a'; c.font = MONO(30, 700); c.textAlign = 'center';
      c.fillText(`${pad(pl.depth * du, 4)}${dl.trim()}  ${kt.toFixed(1)}KT  ${pad(pl.heading, 3)}°`, 256, 58); screens.rep.tex.needsUpdate = true;
      // navigation chart: land and depth, own track, contacts
      chartT -= 0.12;
      const span = 12000, nc = screens.nav.c, cw = 300, ch = 540, ppm = cw / span, rows = 54, cols = 30;
      if (!chart || chartT <= 0) {
        chartT = 3; chart = document.createElement('canvas'); chart.width = cols; chart.height = rows; const x = chart.getContext('2d'), img = x.createImageData(cols, rows);
        chart.cx = pl.pos.x; chart.cz = pl.pos.z; chart.ver = W.origin.ver;
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const wx = pl.pos.x + (i + 0.5 - cols / 2) / ppm * (cw / cols), wz = pl.pos.z + (j + 0.5 - rows / 2) / ppm * (ch / rows), g = W.toGeo(wx, wz), e = W.rawElev(g.lat, g.lon), k = (j * cols + i) * 4;
          if (e > 0.5) { img.data[k] = 196; img.data[k + 1] = 178; img.data[k + 2] = 120; }
          else { const dd = clamp(-e / 400, 0, 1); img.data[k] = 150 - 130 * dd; img.data[k + 1] = 200 - 150 * dd; img.data[k + 2] = 230 - 120 * dd; }
          img.data[k + 3] = 255;
        }
        x.putImageData(img, 0, 0);
      }
      nc.imageSmoothingEnabled = true; const ox = chart.ver === W.origin.ver ? (chart.cx - pl.pos.x) * ppm : 0, oz = chart.ver === W.origin.ver ? (chart.cz - pl.pos.z) * ppm : 0;
      nc.fillStyle = '#9cc8e6'; nc.fillRect(0, 0, cw, ch); nc.drawImage(chart, ox, oz, cw, ch);
      const me = W.toGeo(pl.pos.x, pl.pos.z), mlat = 111320, mlon = 111320 * Math.cos(me.lat * D2R);
      nc.strokeStyle = '#c03080'; nc.lineWidth = 2; nc.beginPath(); track.forEach((g, i) => { const x = cw / 2 + (g.lon - me.lon) * mlon * ppm, y = ch / 2 - (g.lat - me.lat) * mlat * ppm; if (i) nc.lineTo(x, y); else nc.moveTo(x, y); }); nc.lineTo(cw / 2, ch / 2); nc.stroke();
      for (const o of cl) { const x = cw / 2 + (o.e.pos.x - pl.pos.x) * ppm, y = ch / 2 + (o.e.pos.z - pl.pos.z) * ppm; nc.fillStyle = o.e.hostile ? '#d02020' : '#202020'; nc.fillRect(x - 3, y - 3, 6, 6); }
      nc.save(); nc.translate(cw / 2, ch / 2); nc.rotate(pl.hdg); nc.fillStyle = '#103070'; nc.beginPath(); nc.moveTo(0, -12); nc.lineTo(6, 8); nc.lineTo(-6, 8); nc.fill(); nc.restore();
      nc.fillStyle = 'rgba(255,255,255,0.85)'; nc.fillRect(0, 0, cw, 70); nc.fillStyle = '#0d2238'; nc.font = MONO(15, 600); nc.textAlign = 'left';
      nc.fillText('ECDIS-N · 12 KM', 8, 18); nc.fillText(`${Math.abs(me.lat).toFixed(4)}°${me.lat >= 0 ? 'N' : 'S'} ${Math.abs(me.lon).toFixed(4)}°${me.lon >= 0 ? 'E' : 'W'}`, 8, 40); nc.fillText(`COG ${pad(pl.heading, 3)}  SOG ${kt.toFixed(1)}`, 8, 62);
      screens.nav.tex.needsUpdate = true;
      // mast labels and the lowered-mast card
      const ln = (i, txt, col) => { const L = lab[i], q = L.c; q.fillStyle = '#05080a'; q.fillRect(0, 0, 512, 42); q.fillStyle = col; q.font = SANS(24, 700); q.textAlign = 'center'; q.fillText(txt, 256, 30); L.tex.needsUpdate = true; };
      ln(0, mastUp ? `PHOTONICS MAST 1 · COLOUR HD · BRG ${pad(mastBrg, 3)}° · 32° FOV` : 'PHOTONICS MAST 1 · LOWERED', mastUp ? CYN : DIMC);
      ln(1, mastUp ? `MAST 2 · LOW-LIGHT TV · 4× · ${sel && sel.alive ? 'TRACKING ' + sel.name.toUpperCase().slice(0, 18) : 'AHEAD'}` : 'PHOTONICS MAST 2 · LOWERED', mastUp ? GRN : DIMC);
      if (!mastUp) { const q = down.c; q.fillStyle = '#05080a'; q.fillRect(0, 0, 480, 270); q.fillStyle = '#5c6f80'; q.font = SANS(30, 700); q.textAlign = 'center'; q.fillText('MAST LOWERED', 240, 120); q.font = SANS(20, 500); q.fillStyle = DIMC; q.fillText(`Depth ${Math.round(pl.depth * du)}${dl.toLowerCase()} — P for periscope depth`, 240, 158); down.tex.needsUpdate = true; }
    },
  };
}

export function buildInterior(spec, model) {
  if (spec.cls === 'car') return carCabin(spec);
  if (spec.cls === 'tank') return tankDriver(spec);
  if (spec.cls === 'sub') return subRoom(spec, model);
  return null;
}
