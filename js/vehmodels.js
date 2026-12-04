// Drivable vehicles (player and battle opponents), the submarine and airfield / battlefield support trucks.
// Built from merged vertex-coloured primitives like the ships and traffic. Front is -Z, y = 0 at the ground.
// Each vehicle returns { root, turret?, gun?, muzzle (gun-local), radius, eye (root-local), len, wid, hgt }.
import * as THREE from 'three';
import { box, colorize, cylG, profG, wheelSet, vcMat, merge, CARS } from './models.js';
import { TEX, vehicleMat, classify, decal } from './detail.js';

const repaint = (g, paint) => { const c = new THREE.Color(paint), a = g.attributes.color; for (let i = 0; i < a.count; i++) if (a.getX(i) > 0.99 && a.getY(i) > 0.99 && a.getZ(i) > 0.99) a.setXYZ(i, c.r, c.g, c.b); return g; };
const vMesh = P => { const m = new THREE.Mesh(merge(P), vcMat); m.castShadow = true; return m; };

// Player cars: rounded bodies with real wheel arches, a narrower glass greenhouse with pillars and roof, spoked alloy
// wheels with brakes, lamps that glow, grille, bumpers, mirrors, handles, door shut lines and number plates.
// lower: top edge of the body front → rear as [z, y]; cab: greenhouse [base front, top front, top rear, base rear].
const CAR_SPECS = {
  sedan: { L: 4.5, W: 1.8, H: 1.45, yb: 0.3, r: 0.32, wz: [-1.35, 1.4], lower: [[-2.25, 0.42], [-2.3, 0.62], [-2.22, 0.82], [-1.95, 0.9], [-1.3, 0.98], [1.25, 1.0], [2.0, 0.98], [2.28, 0.88], [2.3, 0.62], [2.25, 0.42]], cab: [[-1.3, 0.97], [-0.55, 1.43], [0.6, 1.44], [1.3, 0.99]] },
  hatch: { L: 3.9, W: 1.7, H: 1.45, yb: 0.3, r: 0.3, wz: [-1.2, 1.25], lower: [[-1.95, 0.42], [-2.0, 0.62], [-1.9, 0.85], [-1.2, 0.95], [1.7, 1.0], [1.95, 0.95], [1.98, 0.6], [1.95, 0.42]], cab: [[-1.2, 0.94], [-0.45, 1.43], [1.6, 1.45], [1.92, 0.98]] },
  suv: { L: 4.8, W: 1.9, H: 1.85, yb: 0.42, r: 0.4, wz: [-1.45, 1.5], lower: [[-2.4, 0.55], [-2.45, 0.8], [-2.35, 1.05], [-1.65, 1.15], [2.3, 1.2], [2.42, 1.1], [2.42, 0.6], [2.38, 0.55]], cab: [[-1.65, 1.13], [-0.8, 1.82], [2.2, 1.85], [2.38, 1.18]] },
  pickup: { L: 5.4, W: 1.95, H: 1.95, yb: 0.45, r: 0.42, wz: [-1.7, 1.75], bed: [0.5, 2.62], lower: [[-2.7, 0.55], [-2.75, 0.85], [-2.6, 1.12], [-1.75, 1.22], [2.65, 1.25], [2.72, 1.1], [2.72, 0.6], [2.65, 0.55]], cab: [[-1.75, 1.2], [-1.0, 1.92], [0.35, 1.95], [0.42, 1.22]] },
  van: { L: 5.2, W: 2.0, H: 2.45, yb: 0.36, r: 0.36, wz: [-1.65, 1.75], solidCab: true, lower: [[-2.6, 0.45], [-2.65, 0.75], [-2.55, 1.15], [-2.0, 1.3], [2.55, 1.35], [2.62, 1.2], [2.62, 0.6], [2.55, 0.45]], cab: [[-2.0, 1.28], [-1.5, 2.35], [2.5, 2.45], [2.58, 1.33]] },
};
let plateN = 0;
export function buildCar(type, paint) {
  const S = CAR_SPECS[type] || CAR_SPECS.sedan, P = [], W = S.W, glass = '#1c2630', blk = '#151515', chrome = '#b8bcc0', trim = '#202020';
  const ext = (pts, w, col, bev) => {   // rounded extrusion of a [z, y] outline, centred on x = 0
    const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) sh.lineTo(p[0], p[1]); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: w - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 3, curveSegments: 6 });
    g.translate(0, 0, -(w - 2 * bev) / 2); g.rotateY(-Math.PI / 2); return colorize(g, col);
  };
  const beam = (z0, y0, z1, y1, x, wd, th, col) => { const L = Math.hypot(z1 - z0, y1 - y0), g = new THREE.BoxGeometry(th, wd, L); g.rotateX(-Math.atan2(y1 - y0, z1 - z0)); g.translate(x, (y0 + y1) / 2, (z0 + z1) / 2); return colorize(g, col); };
  // body side outline: bottom edge with an arch over each wheel, then the top edge back to the front
  const bottom = [], lw = S.lower, ra = S.r + 0.07;
  for (const zc of S.wz) { const t0 = Math.asin(Math.max(-1, Math.min(1, (S.yb - S.r) / ra))); for (let k = 0; k <= 12; k++) { const t = Math.PI - t0 - (Math.PI - 2 * t0) * k / 12; bottom.push([zc + ra * Math.cos(t), S.r + ra * Math.sin(t)]); } }
  const outline = [lw[0], [lw[0][0] + 0.06, S.yb], ...bottom, [lw[lw.length - 1][0] - 0.06, S.yb], ...lw.slice(1).reverse()];
  P.push(ext(outline, W, paint, 0.07));
  for (const zc of S.wz) P.push(box(W - 0.36, ra, ra * 1.9, 0, S.r + ra * 0.35, zc, blk));                     // wheel-well liners
  // greenhouse: glass block, painted roof, A / B / C pillars, belt moulding
  const c = S.cab, Wc = W * (S.solidCab ? 0.97 : 0.86);
  P.push(ext(c, Wc, S.solidCab ? paint : glass, 0.06));
  if (S.solidCab) { for (const s of [-1, 1]) P.push(beam(c[0][0] + 0.55, c[0][1] + 0.12, c[0][0] + 1.4, c[0][1] + 0.12, s * Wc / 2, 0.75, 0.04, glass), box(0.03, 0.62, 2.4, s * Wc / 2, c[0][1] + 0.55, 0.9, glass));
    P.push(beam(c[0][0] + 0.02, c[0][1] + 0.08, c[1][0] - 0.02, c[1][1] - 0.08, 0, Wc - 0.2, 0.05, glass)); }
  else {
    P.push(ext([[c[1][0] + 0.05, c[1][1] + 0.04], [c[2][0] - 0.05, c[2][1] + 0.04], [c[2][0] - 0.12, c[2][1] - 0.05], [c[1][0] + 0.16, c[1][1] - 0.05]], Wc + 0.03, paint, 0.03));   // roof panel
    for (const s of [-1, 1]) {
      const x = s * (Wc / 2 + 0.01), zb = (c[0][0] + c[3][0]) / 2 + 0.1;
      P.push(beam(c[0][0], c[0][1], c[1][0], c[1][1], x, 0.09, 0.05, paint), beam(c[3][0], c[3][1], c[2][0], c[2][1], x, 0.16, 0.05, paint));
      P.push(box(0.05, c[1][1] - c[0][1], 0.11, x, (c[0][1] + c[1][1]) / 2, zb, trim));                                                    // B pillar
      P.push(box(0.04, 0.03, c[3][0] - c[0][0], s * (W / 2 - 0.03), c[0][1] + 0.01, (c[0][0] + c[3][0]) / 2, trim));                          // belt moulding
    }
  }
  // front and rear: lamps, grille, intakes, bumpers, plates, wipers, exhaust
  const faceZ = (y, rear) => { const pts = rear ? lw.slice().reverse() : lw; for (let i = 0; i < pts.length - 1; i++) { const [z0, y0] = pts[i], [z1, y1] = pts[i + 1]; if ((y - y0) * (y - y1) <= 0 && y0 !== y1) return z0 + (z1 - z0) * (y - y0) / (y1 - y0) + (rear ? 0.05 : -0.05); } return pts[1][0] + (rear ? 0.05 : -0.05); };   // ±0.05: the bevel grows the outline
  const ly = (lw[1][1] + lw[2][1]) / 2 + 0.06, zf = faceZ(ly, false), zr = faceZ(ly, true);
  for (const s of [-1, 1]) {
    P.push(box(W * 0.2, 0.11, 0.1, s * W * 0.34, ly, zf + 0.03, '#fff8e0'), box(W * 0.05, 0.05, 0.1, s * W * 0.43, ly - 0.09, zf + 0.04, '#e09018'));   // headlamp, indicator
    P.push(box(W * 0.22, 0.12, 0.08, s * W * 0.35, ly, zr - 0.02, '#b01818'), box(W * 0.06, 0.12, 0.08, s * W * 0.21, ly, zr - 0.02, '#f0f0f0'));     // tail lamp, reversing lamp
    // mirrors and door handles
    P.push(box(0.16, 0.11, 0.08, s * (W / 2 + 0.07), c[0][1] + 0.12, c[0][0] + 0.22, paint), box(0.012, 0.08, 0.06, s * (W / 2 + 0.07), c[0][1] + 0.12, c[0][0] + 0.265, '#9aa8b4'));
    const doors = S.solidCab ? [c[0][0] + 0.15] : [c[0][0] + 0.05, (c[0][0] + c[3][0]) / 2 + 0.1, c[3][0] - 0.1];
    for (let i = 0; i < doors.length; i++) P.push(box(0.01, (S.solidCab ? 1.15 : c[0][1]) - S.yb - 0.1, 0.012, s * (W / 2 + 0.004), (S.yb + (S.solidCab ? 1.25 : c[0][1])) / 2, doors[i], trim));
    for (let i = 0; i < doors.length - 1; i++) P.push(box(0.03, 0.03, 0.14, s * (W / 2 + 0.012), c[0][1] - 0.1, doors[i + 1] - 0.18, chrome));
    P.push(box(0.02, 0.1, (S.wz[1] - S.wz[0]) - 2 * ra, s * (W / 2 + 0.005), S.yb + 0.06, (S.wz[0] + S.wz[1]) / 2, trim));                                // sill
  }
  P.push(box(W * 0.42, 0.13, 0.06, 0, ly - 0.06, zf + 0.04, '#111111'), box(W * 0.36, 0.02, 0.065, 0, ly - 0.06, zf + 0.035, chrome));               // grille with chrome bar
  P.push(box(W * 0.6, 0.08, 0.06, 0, S.yb + 0.12, faceZ(S.yb + 0.12, false) + 0.02, '#111111'));                                                    // lower intake
  P.push(box(W + 0.02, 0.14, 0.14, 0, S.yb + 0.1, lw[0][0] + 0.04, blk), box(W + 0.02, 0.14, 0.14, 0, S.yb + 0.1, lw[lw.length - 1][0] - 0.04, blk)); // bumpers
  for (const s of [-1, 1]) P.push(box(0.52, 0.12, 0.012, 0, S.yb + 0.24, s < 0 ? faceZ(S.yb + 0.24, false) - 0.008 : faceZ(S.yb + 0.24, true) + 0.008, '#f2f2ea'));   // plates
  P.push(cylG(0.035, 0.035, 0.2, W * 0.3, S.yb + 0.02, lw[lw.length - 1][0], chrome, 'z', 10));                                                     // exhaust
  for (const s of [-1, 1]) P.push(box(0.6, 0.02, 0.025, s * 0.3, c[0][1] + 0.06, c[0][0] + 0.1, trim));                                               // wipers
  if (S.bed) { P.push(box(W - 0.22, 0.04, S.bed[1] - S.bed[0], 0, lw[4][1] + 0.005, (S.bed[0] + S.bed[1]) / 2, '#1a1a1a')); for (const s of [-1, 1]) P.push(box(0.08, 0.05, S.bed[1] - S.bed[0], s * (W / 2 - 0.06), lw[4][1] + 0.03, (S.bed[0] + S.bed[1]) / 2, trim)); }
  P.push(box(0.05, 0.06, 0.14, 0, c[2][1] + 0.04, c[2][0] - 0.25, blk));                                                                               // shark-fin antenna
  // wheels: rounded tyre, alloy with five spokes, brake disc and caliper
  for (const zc of S.wz) for (const s of [-1, 1]) {
    const x = s * (W / 2 - 0.15), tw = 0.22, rr = S.r * 0.64, x0 = x + s * tw / 2;
    const prof = [[rr, -tw / 2], [S.r - 0.05, -tw / 2], [S.r - 0.01, -tw / 2 + 0.03], [S.r, 0], [S.r - 0.01, tw / 2 - 0.03], [S.r - 0.05, tw / 2], [rr, tw / 2]].map(([r, y]) => new THREE.Vector2(r, y));
    const ty = new THREE.LatheGeometry(prof, 24); ty.rotateZ(Math.PI / 2); ty.translate(x, S.r, zc); P.push(colorize(ty, blk));
    P.push(cylG(rr, rr, 0.02, x0 - s * 0.05, S.r, zc, '#2c2c2c', 'x', 20), cylG(rr * 0.85, rr * 0.85, 0.02, x0 - s * 0.12, S.r, zc, '#6a6a6a', 'x', 20));   // dark barrel, brake disc
    P.push(box(0.06, rr * 0.5, rr * 0.35, x0 - s * 0.1, S.r + rr * 0.55, zc + rr * 0.25, '#b01818'));                                                     // caliper
    { const g = new THREE.TorusGeometry(rr * 0.95, 0.025, 6, 24); g.rotateY(Math.PI / 2); g.translate(x0 - s * 0.02, S.r, zc); P.push(colorize(g, chrome)); }   // rim lip
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + zc, g = new THREE.BoxGeometry(0.03, rr * 0.86, 0.07); g.translate(0, rr * 0.45, 0); g.rotateX(a); g.translate(x0 - s * 0.03, S.r, zc); P.push(colorize(g, chrome)); }
    P.push(cylG(rr * 0.22, rr * 0.22, 0.04, x0 - s * 0.02, S.r, zc, chrome, 'x', 12));                                                                   // centre cap
  }
  const m = new THREE.Mesh(classify(merge(P)), vehicleMat('paint', 1.5, 0.35, [0.28, 0.45])); m.castShadow = true;
  const root = new THREE.Group(); root.add(m);
  const plate = ['KX', 'TR', 'BM', 'LV', 'GD'][plateN % 5] + ' ' + (310 + plateN++ * 137) % 900 + ' ' + 'AEHMRZ'[plateN % 6] + 'B';
  for (const s of [-1, 1]) { const d = decal(plate, 0.5, 0.11, { color: '#1a1a1a', weight: 600 }); d.position.set(0, S.yb + 0.24, (s < 0 ? faceZ(S.yb + 0.24, false) - 0.016 : faceZ(S.yb + 0.24, true) + 0.016)); d.rotation.y = s < 0 ? Math.PI : 0; root.add(d); }
  return { root, len: S.L, wid: W, hgt: S.H, radius: S.L / 2, eye: new THREE.Vector3(-0.38, S.H - 0.3, -0.2) };
}

// HMMWV with a roof ring mount: M2 .50 cal behind a gun shield (turret turns, gun elevates)
export function buildHumvee(paint = '#8b7d5a') {
  const P = [], dk = '#2b2a24', glass = '#1c2630';
  P.push(box(2.18, 0.62, 4.6, 0, 0.86, 0, paint));                                                      // body tub
  P.push(profG([[-2.3, 1.17], [-0.62, 1.17], [-0.62, 1.34], [-2.3, 1.27]], 2.18, 0, paint));          // hood
  P.push(profG([[-0.62, 1.17], [1.35, 1.17], [1.35, 1.92], [-0.22, 1.92], [-0.62, 1.38]], 2.02, 0, paint)); // armoured cabin
  P.push(profG([[-0.6, 1.4], [-0.24, 1.9], [-0.16, 1.9], [-0.52, 1.4]], 1.8, 0, glass));             // windscreen
  P.push(box(0.06, 0.5, 0.04, 0, 1.65, -0.42, dk));
  for (const s of [-1, 1]) {
    P.push(box(0.03, 0.42, 0.65, s * 1.02, 1.62, -0.05, glass), box(0.03, 0.42, 0.62, s * 1.02, 1.62, 0.8, glass));
    P.push(box(0.05, 0.05, 0.36, s * 1.03, 1.3, -0.05, dk), box(0.05, 0.05, 0.36, s * 1.03, 1.3, 0.8, dk));
  }
  P.push(box(2.18, 0.42, 0.95, 0, 1.38, 1.83, paint), box(1.9, 0.08, 0.9, 0, 1.6, 1.83, dk));          // rear cargo deck
  P.push(box(1.7, 0.28, 0.12, 0, 0.92, -2.34, dk));                                                     // grille
  for (const s of [-1, 1]) P.push(box(0.28, 0.12, 0.05, s * 0.72, 1.12, -2.33, '#fff4d0'), box(0.18, 0.14, 0.04, s * 0.95, 1.12, 2.31, '#b01818'));
  P.push(box(0.6, 0.15, 0.3, 0, 1.36, -1.6, dk));
  for (const s of [-1, 1]) P.push(box(0.36, 0.32, 1.0, s * 0.95, 0.96, -1.55, paint), box(0.36, 0.32, 1.0, s * 0.95, 0.96, 1.55, paint));
  wheelSet(P, [-0.93, 0.93], [-1.6, 1.62], 0.44, 0.34);
  P.push(cylG(0.62, 0.62, 0.14, 0, 1.99, 0.45, '#5b553f', 'y', 16));                                   // turret ring
  // details: hood vents, brush guard, tow shackles, mirrors, antennas, jerrycans, door handles and hinges, CTIS hubs
  for (let i = 0; i < 6; i++) P.push(box(1.1, 0.02, 0.05, 0, 1.36, -1.95 + i * 0.12, dk));
  P.push(box(1.9, 0.08, 0.08, 0, 1.12, -2.46, dk), box(1.9, 0.08, 0.08, 0, 0.72, -2.46, dk));
  for (const s of [-1, 1]) {
    P.push(box(0.08, 0.5, 0.08, s * 0.9, 0.92, -2.46, dk), box(0.1, 0.12, 0.12, s * 0.62, 0.62, -2.52, '#3a3a30'));
    P.push(box(0.05, 0.26, 0.2, s * 1.2, 1.7, -0.55, dk), box(0.012, 0.22, 0.16, s * 1.23, 1.7, -0.55, '#9aa8b4'));
    P.push(box(0.03, 0.06, 0.14, s * 1.04, 1.45, 0.2, '#55554a'), box(0.03, 0.06, 0.14, s * 1.04, 1.45, 1.05, '#55554a'));
    for (const z of [-0.55, 0.3]) P.push(box(0.04, 0.12, 0.06, s * 1.04, 1.7, z, dk));
    for (const z of [-1.6, 1.62]) P.push(cylG(0.13, 0.13, 0.06, s * 1.12, 0.44, z, '#3a3a30', 'x', 10), cylG(0.04, 0.04, 0.1, s * 1.16, 0.44, z, '#55554a', 'x', 6));
  }
  for (let i = 0; i < 3; i++) P.push(box(0.17, 0.47, 0.34, -0.7 + i * 0.2, 1.84, 2.15, '#4f5338'));
  P.push(cylG(0.06, 0.06, 0.12, 0.95, 1.98, 1.95, dk), cylG(0.008, 0.014, 2.6, 0.95, 3.3, 1.95, '#222', 'y', 4));
  const hvMesh = parts => { const m = new THREE.Mesh(classify(merge(parts)), vehicleMat('armor', 0.8, 0.5, [0.8, 0.1])); m.castShadow = true; return m; };
  const hull = hvMesh(P);
  for (const [z, ry, x, t] of [[-2.36, Math.PI, -0.55, 'HQ-12'], [2.34, 0, -0.55, 'HQ-12']]) { const d = decal(t, 0.5, 0.13, { color: '#1b1b18', stencil: true }); d.position.set(x, 1.03, z); d.rotation.y = ry; hull.add(d); }
  const turret = new THREE.Group(); turret.position.set(0, 2.0, 0.45);
  turret.add(hvMesh([box(1.2, 0.56, 0.06, 0, 0.42, -0.5, paint), box(0.42, 0.5, 0.06, -0.6, 0.4, -0.32, paint), box(0.42, 0.5, 0.06, 0.6, 0.4, -0.32, paint),
    box(0.08, 0.08, 0.5, -0.38, 0.32, -0.3, dk), box(0.08, 0.08, 0.5, 0.38, 0.32, -0.3, dk)]));
  const gun = new THREE.Group(); gun.position.set(0, 0.62, -0.32);
  gun.add(hvMesh([box(0.2, 0.22, 0.95, 0, 0, 0.1, '#33352e'), cylG(0.045, 0.05, 1.15, 0, 0.02, -0.92, '#1b1c19', 'z', 8), cylG(0.07, 0.07, 0.38, 0, 0.02, -0.5, '#26271f', 'z', 8),
    box(0.26, 0.2, 0.22, 0.2, -0.02, 0.25, '#4a4d3a'), box(0.04, 0.2, 0.04, 0, -0.18, 0.55, dk), box(0.12, 0.05, 0.08, 0, -0.27, 0.58, dk)]));
  turret.add(gun);
  const root = new THREE.Group(); root.add(hull, turret);
  return { root, turret, gun, muzzle: new THREE.Vector3(0, 0.02, -1.5), len: 4.6, wid: 2.2, hgt: 2.6, radius: 2.5, eye: new THREE.Vector3(-0.42, 1.72, 0.05), gunnerEye: new THREE.Vector3(0, 2.92, 0.95) };
}

// Main battle tank: hull, turret (yaw) and gun (elevation). style 'm1' angular composite turret, 't72' cast dome.
export function buildTank(paint = '#a38f68', style = 'm1') {
  const P = [], K = [], dark = '#2a2a24', metal = '#3d4230', trk = '#2b2b29', rub = '#141414', p2 = '#' + new THREE.Color(paint).multiplyScalar(0.85).getHexString(), p3 = '#' + new THREE.Color(paint).multiplyScalar(0.7).getHexString();
  const t72 = style === 't72', aMat = vehicleMat('armor', 0.55, 0.75, [0.82, 0.12]), kMat = vehicleMat('track', 1.25, 0.9, [0.75, 0.4], false);
  const mesh = (parts, mat) => { const m = new THREE.Mesh(classify(merge(parts)), mat); m.castShadow = true; return m; };
  // running gear: rubber-tyred dual road wheels with hubs, return rollers, toothed drive sprocket (rear) and idler (front)
  const wz = i => -2.85 + 5.7 * i / 6;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) for (const o of [-0.1, 0.1]) {
      const x = s * 1.5 + o, wy = 0.48; P.push(cylG(0.39, 0.39, 0.12, x, wy, wz(i), rub, 'x', 20), cylG(0.31, 0.31, 0.14, x, wy, wz(i), p3, 'x', 20));
      if (o * s > 0) { P.push(cylG(0.15, 0.17, 0.08, x + s * 0.06, wy, wz(i), metal, 'x', 10)); for (let b = 0; b < 6; b++) { const a = b / 6 * Math.PI * 2; P.push(cylG(0.025, 0.025, 0.04, x + s * 0.1, wy + Math.sin(a) * 0.1, wz(i) + Math.cos(a) * 0.1, '#55554c', 'x', 6)); } }
      P.push(box(0.12, 0.12, 0.5, s * 1.32, wy + 0.03, wz(i) + 0.25, p3));                                                                                   // road arm
    }
    for (const z of [-1.9, 0, 1.9]) P.push(cylG(0.13, 0.13, 0.32, s * 1.5, 0.95, z, p3, 'x', 12));                                                         // return rollers
    const sp = 3.25 * (t72 ? 1 : 1);
    P.push(cylG(0.44, 0.44, 0.18, s * 1.5, 0.48, sp, p3, 'x', 22), cylG(0.2, 0.2, 0.3, s * 1.5, 0.48, sp, metal, 'x', 12));                                  // sprocket
    for (let k = 0; k < 13; k++) { const a = k / 13 * Math.PI * 2; P.push(box(0.2, 0.09, 0.09, s * 1.5, 0.48 + Math.sin(a) * 0.48, sp + Math.cos(a) * 0.48, metal)); }
    P.push(cylG(0.38, 0.38, 0.24, s * 1.5, 0.46, -sp, p3, 'x', 22), cylG(0.12, 0.12, 0.3, s * 1.5, 0.46, -sp, metal, 'x', 10));                              // idler
    // track: top and ground runs, wrapped around the sprocket and idler, links read from the track texture
    K.push(box(0.64, 0.09, 6.5, s * 1.5, 1.1, 0, trk), box(0.64, 0.09, 6.5, s * 1.5, 0.045, 0, trk));
    for (const e of [-1, 1]) { const g = new THREE.CylinderGeometry(0.53, 0.53, 0.64, 18, 1, true, e > 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI); g.rotateZ(Math.PI / 2); g.translate(s * 1.5, 0.57, e * 3.25); K.push(colorize(g, trk)); }
    for (let i = 0; i < 34; i++) K.push(box(0.66, 0.04, 0.05, s * 1.5, 0.0, -3.2 + i * 0.194, trk), box(0.66, 0.04, 0.05, s * 1.5, 1.15, -3.2 + i * 0.194, trk));   // grousers / end connectors
  }
  // hull: sloped glacis, driver's hatch with periscopes, lights with guards, tow hooks, skirts in bolted panels, fenders, engine deck
  P.push(profG([[-3.95, 0.55], [3.6, 0.55], [3.85, 1.85], [-1.7, 1.95], [-3.95, 1.32]], 3.0, 0, paint));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) P.push(box(0.09, 0.74, 0.98, s * 1.86, 1.22, -3.3 + i * 1.0, i % 2 ? paint : p2));                                       // skirt panels
    for (let i = 0; i < 7; i++) for (const y of [0.95, 1.5]) P.push(cylG(0.03, 0.03, 0.03, s * 1.91, y, -3.55 + i * 1.0, dark, 'x', 6));
    P.push(box(0.62, 0.06, 7.6, s * 1.53, 1.86, 0, paint), box(0.62, 0.3, 0.05, s * 1.53, 1.7, -3.8, dark));                                              // fender, mud flap
    P.push(box(0.36, 0.22, 0.14, s * 1.15, 1.55, -3.98, '#fff4d0'), box(0.42, 0.06, 0.3, s * 1.15, 1.7, -4.02, dark), box(0.06, 0.28, 0.3, s * 1.36, 1.55, -4.02, dark));  // headlights + guards
    P.push(box(0.12, 0.2, 0.3, s * 0.8, 0.95, -4.0, metal), box(0.14, 0.14, 0.12, s * 1.1, 1.6, 3.88, '#b01818'), box(0.14, 0.14, 0.12, s * 1.1, 1.42, 3.88, '#e09018'));  // tow hooks, tail lights
  }
  P.push(box(0.9, 0.06, 0.7, 0, 1.97, -2.35, p2), ...[-0.3, 0, 0.3].map(x => box(0.2, 0.1, 0.1, x, 2.0, -2.72, '#1c2630')));                           // driver's hatch + periscopes
  P.push(box(3.0, 0.2, 1.7, 0, 1.98, 2.9, p2));
  for (let i = 0; i < 9; i++) P.push(box(2.5, 0.04, 0.07, 0, 2.1, 2.2 + i * 0.16, dark));                                                                  // engine deck louvres
  P.push(box(2.4, 0.7, 0.08, 0, 1.25, 3.84, dark), ...Array.from({ length: 8 }, (_, i) => box(2.3, 0.04, 0.04, 0, 0.98 + i * 0.075, 3.89, '#1e1e1a')));   // exhaust grille
  P.push(cylG(0.02, 0.02, 0.5, 1.2, 1.2, 3.86, '#555', 'x', 4), box(1.6, 0.06, 0.06, 0, 1.75, 3.9, metal));                                                // tow cable, rail
  if (t72) { P.push(cylG(0.38, 0.38, 2.6, 0, 2.15, 3.85, '#3a3f2c', 'x', 14)); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) P.push(cylG(0.26, 0.26, 0.75, s * 1.55, 2.08, 1.2 + i * 0.8, p2, 'z', 12)); }  // unditching log + fuel drums
  const hull = new THREE.Group(); hull.add(mesh(P, aMat), mesh(K, kMat));
  // turret
  const T = [];
  if (t72) { const g = new THREE.SphereGeometry(1.75, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, 0.55, 1.15); T.push(colorize(g, paint)); }
  else {
    T.push(profG([[-2.55, 0], [1.95, 0], [2.15, 0.78], [1.55, 1.08], [-1.9, 1.08], [-2.55, 0.62]], 3.4, 0, paint));
    for (const s of [-1, 1]) for (const z of [-1.6, -0.4, 0.8]) T.push(box(0.02, 0.9, 0.03, s * 1.705, 0.5, z, p3));                              // armour module seams
    for (const s of [-1, 1]) T.push(box(0.9, 0.03, 0.6, s * 0.75, 1.095, 1.4, p3));                                                                        // blow-out panels
    // bustle rack: frame, stowage boxes, rolled tarps and bags
    T.push(box(3.3, 0.05, 0.05, 0, 1.0, 2.75, dark), box(3.3, 0.05, 0.05, 0, 0.35, 2.75, dark));
    for (let i = 0; i < 7; i++) T.push(box(0.05, 0.7, 0.05, -1.6 + i * 0.53, 0.67, 2.75, dark));
    T.push(box(0.9, 0.5, 0.6, -1.05, 0.6, 2.4, '#5a5a44'), box(0.7, 0.42, 0.55, 0.0, 0.56, 2.42, '#4f5338'), cylG(0.22, 0.22, 1.1, 1.05, 0.55, 2.4, '#6b6447', 'x', 12), cylG(0.16, 0.16, 0.9, 1.0, 0.92, 2.45, '#3f4a30', 'x', 10));
  }
  T.push(cylG(0.4, 0.44, 0.3, 0.8, 1.2, 0.3, p2, 'y', 20), box(0.55, 0.4, 0.5, 0.8, 1.5, 0.3, p3), cylG(0.04, 0.04, 1.1, 0.8, 1.55, -0.3, dark, 'z', 8), box(0.14, 0.2, 0.3, 0.8, 1.52, 0.05, '#444438'));   // commander's station + .50 cal
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; T.push(box(0.1, 0.08, 0.05, 0.8 + Math.cos(a) * 0.42, 1.36, 0.3 + Math.sin(a) * 0.42, '#1c2630')); }                 // vision blocks
  T.push(cylG(0.35, 0.35, 0.12, -0.75, 1.15, 0.6, p2, 'y', 18), cylG(0.03, 0.03, 0.9, -0.75, 1.45, 0.1, dark, 'z', 6), box(0.5, 0.35, 0.05, -0.75, 1.4, 0.35, p2));                // loader's hatch, M240, shield
  T.push(box(0.55, 0.4, 0.5, -0.85, 1.25, -0.6, '#3a3f2c'), box(0.42, 0.24, 0.05, -0.85, 1.3, -0.86, '#1c2630'), box(0.4, 0.04, 0.3, -0.85, 1.42, -0.8, p3));                    // gunner's primary sight
  if (!t72) T.push(box(0.5, 0.45, 0.45, -0.05, 1.33, 0.9, p2), box(0.3, 0.2, 0.04, -0.05, 1.36, 0.66, '#1c2630'));                                                                 // CITV
  for (const [x, h] of [[-1.3, 2.6], [1.35, 2.2]]) T.push(cylG(0.08, 0.08, 0.15, x, 1.15, 1.7, dark, 'y', 8), cylG(0.008, 0.015, h, x, 1.15 + h / 2, 1.7, '#222', 'y', 4));     // antennas
  T.push(cylG(0.015, 0.015, 0.6, 0.3, 1.4, 1.9, dark), box(0.08, 0.08, 0.08, 0.3, 1.72, 1.9, dark));                                                                              // crosswind sensor
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) T.push(cylG(0.065, 0.065, 0.32, s * (1.45 - (i % 3) * 0.13), 0.55 + Math.floor(i / 3) * 0.15, -1.95, dark, 'z', 8)); // smoke dischargers
  const turret = new THREE.Group(); turret.position.set(0, 1.95, 0.1); turret.add(mesh(T, aMat));
  const gun = new THREE.Group(); gun.position.set(0, 0.52, -2.45);
  const bc = t72 ? metal : p2;
  const G = [box(0.95, 0.72, 0.5, 0, 0, 0.1, p2), box(0.75, 0.55, 0.3, 0, 0, -0.2, p3), cylG(0.18, 0.2, 5.5, 0, 0, -2.9, bc, 'z', 16), cylG(0.27, 0.27, 0.9, 0, 0, -2.1, bc, 'z', 16)];   // mantlet, barrel, bore evacuator
  for (let i = 0; i < 4; i++) G.push(cylG(0.215, 0.215, 0.05, 0, 0, -1.1 - i * 0.95, dark, 'z', 16));                                                                                          // thermal sleeve bands
  G.push(cylG(0.2, 0.2, 0.3, 0, 0, -5.55, bc, 'z', 16), box(0.12, 0.1, 0.12, 0, 0.24, -5.5, dark));                                                                                         // muzzle + reference sensor
  gun.add(mesh(G, aMat));
  turret.add(gun);
  // unit markings: bumper number on the glacis, tactical number on both turret sides
  const ink = t72 ? '#e8e6dc' : '#1b1b18', num = t72 ? '512' : 'B-23';
  for (const s of [-1, 1]) { const d = decal(num, t72 ? 0.9 : 1.1, 0.42, { color: ink, stencil: !t72 }); if (t72) { d.position.set(s * 1.62, 0.32, 0); d.rotation.set(0, s * Math.PI / 2, 0); d.rotateX(-0.35); } else { d.position.set(s * 1.715, 0.6, -0.6); d.rotation.y = s * Math.PI / 2; } turret.add(d); }
  { const d = decal(t72 ? '512' : '1-64 AR  B-23', 1.6, 0.18, { color: ink, stencil: !t72 }); d.position.set(0, 1.0, -4.01); d.rotation.y = Math.PI; hull.add(d); }
  const root = new THREE.Group(); root.add(hull, turret);
  return { root, turret, gun, muzzle: new THREE.Vector3(0, 0, -5.8), len: 7.9, wid: 3.7, hgt: 2.9, radius: 4.2, eye: new THREE.Vector3(-0.6, 1.7, -2.6), gunnerEye: new THREE.Vector3(-0.85, 3.35, -0.3) };
}

// Technical: pickup with a heavy machine gun on a post in the bed
export function buildTechnical(paint = '#b8aa86') {
  const c = buildCar('pickup', paint);
  const turret = new THREE.Group(); turret.position.set(0, 1.25, 1.4); turret.add(vMesh([box(0.12, 0.9, 0.12, 0, 0.45, 0, '#2a2a24')]));
  const gun = new THREE.Group(); gun.position.set(0, 0.95, 0);
  gun.add(vMesh([box(0.18, 0.2, 0.8, 0, 0, 0, '#2a2a24'), cylG(0.04, 0.045, 1.1, 0, 0.02, -0.9, '#151515', 'z', 8)]));
  turret.add(gun); c.root.add(turret);
  return { ...c, turret, gun, muzzle: new THREE.Vector3(0, 0.02, -1.45) };
}

// Nuclear attack submarine (Virginia-class proportions): hull of revolution, sail with masts, cruciform stern, pump-jet.
// Origin on the hull axis; the bow is -Z.
export function buildSubmarine() {
  const L = 115, R = 5.2, P = [], skin = '#33373d', tile2 = '#2b2e33', mast = '#3e4349', glass = '#1c2630';
  // hull of revolution: elliptical bow, parallel midbody, long tapered stern cone into the pump-jet
  const hullR = s => s < 0.1 ? R * Math.sqrt(Math.max(0, 1 - ((0.1 - s) / 0.1) ** 2)) : s < 0.68 ? R : R * (1 - ((s - 0.68) / 0.32) ** 1.6 * 0.86);
  const rAt = z => hullR((z + L / 2) / L);
  const pts = []; for (let i = 0; i <= 140; i++) { const s = i / 140; pts.push(new THREE.Vector2(Math.max(0.02, hullR(s)), -L / 2 + s * L)); }
  const hullG = new THREE.LatheGeometry(pts, 72); hullG.rotateX(Math.PI / 2);
  const tiles = TEX.tiles().clone(); tiles.needsUpdate = true; tiles.repeat.set(10, 34);
  const hullM = new THREE.MeshStandardMaterial({ color: '#68707a', map: tiles, bumpMap: tiles, bumpScale: 2, roughness: 0.78, metalness: 0.05, envMapIntensity: 0.6 });
  const hull = new THREE.Mesh(hullG, hullM); hull.castShadow = true;

  // sail: teardrop planform with a rounded cap, fillet at the deck, bridge windows and raised masts
  const sz = -L / 2 + 0.27 * L, SH = 6.2;
  const sh = new THREE.Shape(), NS = 28;
  for (let i = 0; i <= NS; i++) {   // y = forward; nose radius 1.3, tapers to a 0.15 m trailing edge
    const a = Math.PI * i / NS, x = Math.cos(a) * 1.3, y = 3.6 + Math.sin(a) * 1.3 * 1.25; i ? sh.lineTo(x, y) : sh.moveTo(x, y);
  }
  for (let i = 0; i <= 14; i++) { const u = i / 14, w = 1.3 * (1 - u) ** 0.85 + 0.12 * u; sh.lineTo(-w, 3.6 - u * 8.8); }
  for (let i = 14; i >= 0; i--) { const u = i / 14, w = 1.3 * (1 - u) ** 0.85 + 0.12 * u; sh.lineTo(w, 3.6 - u * 8.8); }
  const sail = new THREE.ExtrudeGeometry(sh, { depth: SH, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.28, bevelSegments: 4, curveSegments: 8 });
  sail.rotateX(-Math.PI / 2); sail.translate(0, R - 0.5, sz); P.push(colorize(sail, skin));
  const fil = new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2); fil.scale(2.1, 0.9, 6.6); fil.translate(0, R - 0.25, sz + 0.9); P.push(colorize(fil, skin));
  const top = R - 0.5 + SH + 0.35;
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) P.push(box(0.04, 0.32, 0.42, s * (1.18 - i * 0.18), top - 0.35, sz - 3.6 + i * 0.55, glass));   // bridge windows
  P.push(box(0.9, 0.04, 1.0, 0, top + 0.01, sz - 3.3, tile2), box(0.7, 0.04, 0.8, 0, top + 0.01, sz - 0.5, tile2));                                   // bridge and mast hatches
  const mastAt = (x, z, h, head) => { P.push(cylG(0.2, 0.22, h, x, top + h / 2, sz + z, mast, 'y', 10)); head(top + h, sz + z, x); };
  mastAt(0.35, -2.1, 3.0, (y, z, x) => { P.push(box(0.5, 0.75, 0.5, x, y + 0.35, z, mast), box(0.04, 0.26, 0.3, x, y + 0.4, z - 0.26, glass), cylG(0.12, 0.12, 0.1, x, y + 0.6, z - 0.26, glass, 'z', 10)); });  // photonics mast
  mastAt(-0.35, -1.2, 2.4, (y, z, x) => { P.push(box(0.45, 0.6, 0.45, x, y + 0.3, z, mast), box(0.04, 0.22, 0.26, x, y + 0.32, z - 0.23, glass)); });
  mastAt(0, 0.2, 1.8, (y, z, x) => { P.push(cylG(0.32, 0.32, 0.5, x, y + 0.25, z, '#575d64', 'y', 14), cylG(0.02, 0.02, 0.9, x, y + 0.95, z, mast)); });                // ESM radome
  mastAt(0, 1.6, 1.2, (y, z, x) => { P.push(box(0.5, 0.5, 0.9, x, y + 0.25, z, mast)); });                                                                         // snorkel head
  for (const z of [-3.9, 2.4]) P.push(box(0.4, 0.06, 0.3, 0, top + 0.02, sz + z, tile2));

  // hydroplanes: tapered fins with rounded edges
  const fin = (span, cr, ct, sweep, th) => {
    const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(span, sweep); s.lineTo(span, sweep + ct); s.lineTo(0, cr); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: true, bevelThickness: th * 0.45, bevelSize: th * 0.4, bevelSegments: 3 });
    g.translate(0, 0, -th / 2); g.rotateX(Math.PI / 2); return g;   // span +x, chord +z (aft), thickness along y
  };
  const zs = L / 2 - 12;
  for (let k = 0; k < 4; k++) {   // cruciform stern: rudders up / down, stern planes with end plates
    const r0 = rAt(zs + 2) * 0.92, g = fin(4.6 - (k === 3 ? 0.6 : 0), 6.2, 3.4, 2.6, 0.32); g.translate(r0, 0, zs); g.rotateZ(k * Math.PI / 2); P.push(colorize(g, skin));
    if (k === 0 || k === 2) { const e = fin(1.6, 3.0, 2.2, 0.5, 0.18); e.rotateZ(Math.PI / 2); e.translate(r0 + 4.5, -0.8, zs + 2.8); e.rotateZ(k * Math.PI / 2); P.push(colorize(e, skin)); }
  }
  const zb = -L / 2 + 13;
  for (const k of [0, Math.PI]) { const g = fin(2.6, 2.8, 1.6, 0.9, 0.24); g.translate(R - 0.15, -0.8, zb); g.rotateZ(k); P.push(colorize(g, skin)); }   // retractable bow planes

  // pump-jet propulsor: aerofoil duct, stator vanes, hub cone and the rotor glimpsed inside
  const zd = L / 2 - 2.2, duct = [];
  const half = u => 1.5 * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1015 * u ** 4), rm = u => 2.05 - 0.3 * u;
  for (let i = 0; i <= 16; i++) { const u = 1 - i / 16; duct.push(new THREE.Vector2(rm(u) - half(u), u * 4.2)); }   // inner surface, aft → fore
  for (let i = 1; i <= 16; i++) { const u = i / 16; duct.push(new THREE.Vector2(rm(u) + half(u), u * 4.2)); }       // outer surface, fore → aft
  const dg = new THREE.LatheGeometry(duct, 40); dg.rotateX(Math.PI / 2); dg.translate(0, 0, zd - 2.1); P.push(colorize(dg, skin));
  for (let i = 0; i < 11; i++) { const g = new THREE.BoxGeometry(0.1, 1.35, 0.9); g.translate(0, 1.2, 0); g.rotateZ(i / 11 * Math.PI * 2); g.rotateY(0); g.translate(0, 0, zd - 1.6); P.push(colorize(g, tile2)); }
  for (let i = 0; i < 7; i++) { const g = new THREE.BoxGeometry(0.06, 1.35, 0.55); g.rotateY(0.6); g.translate(0, 1.15, 0); g.rotateZ(i / 7 * Math.PI * 2 + 0.2); g.translate(0, 0, zd); P.push(colorize(g, '#6e5a3a')); }
  const hub = new THREE.ConeGeometry(0.62, 3.0, 20); hub.rotateX(Math.PI / 2); hub.translate(0, 0, zd + 1.4); P.push(colorize(hub, tile2));

  // casing details: payload-tube and VLS hatches, escape trunks, safety track, cleats, flank arrays, towed-array fairing
  const deckY = z => Math.sqrt(Math.max(0, rAt(z) ** 2 - 0.05)) + 0.01;
  const disc = (r, z, col = tile2, x = 0) => { const y = deckY(z); P.push(cylG(r, r, 0.08, x, y + 0.03, z, col, 'y', 28), cylG(r * 0.88, r * 0.88, 0.1, x, y + 0.04, z, skin, 'y', 28)); };
  disc(1.15, sz - 9.5); disc(1.15, sz - 12.2);                       // Virginia payload tubes
  disc(0.55, sz + 7.5); disc(0.55, sz + 30); disc(0.5, sz - 16.5);    // escape trunks and weapons shipping hatch
  for (let z = -L / 2 + 10; z < L / 2 - 26; z += 0.9) P.push(box(0.06, 0.05, 0.6, 0.4, deckY(z) + 0.02, z, tile2));   // safety track
  for (const z of [-L / 2 + 14, sz - 6, sz + 12, sz + 24]) for (const s of [-1, 1]) P.push(box(0.3, 0.12, 0.6, s * 0.95, deckY(z) - 0.02, z, mast));
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const z = -14 + i * 9.5; P.push(box(0.12, 2.0, 7.2, s * (R - 0.02), -0.3, z, '#3a3e44')); }       // wide aperture arrays
  { const a = 0.75, cx = Math.sin(a) * (R + 0.12), cy = Math.cos(a) * (R + 0.12); P.push(cylG(0.2, 0.2, 40, cx, cy, 5, tile2, 'z', 10)); }             // towed-array fairing
  const chin = new THREE.SphereGeometry(1, 24, 10); chin.scale(2.6, 1.4, 6); chin.translate(0, -R + 0.6, -L / 2 + 9); P.push(colorize(chin, skin));     // bow sonar dome blister
  for (const zz of [-L / 2 + 7, L / 2 - 18]) for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {                                                   // draft marks
    const z = zz, r = rAt(z), y = -1 - i * 0.6; P.push(box(0.04, 0.1, 0.42, s * Math.sqrt(Math.max(0.1, r * r - y * y)) * 1.003, y, z, '#d8d8d4'));
  }

  const m = new THREE.Mesh(merge(P), vehicleMat('tiles', 1.4, 0.75, [0.75, 0.05], false)); m.castShadow = true;
  classify(m.geometry);
  const root = new THREE.Group(); root.add(hull, m);
  for (const s of [-1, 1]) {   // hull number on both sides of the sail, high up (low-visibility grey like a boat back from patrol)
    const d = decal('774', 2.6, 1.3, { color: '#d6d8d4' }); d.position.set(s * 1.5, top - 1.3, sz - 2.2); d.rotation.y = s * (Math.PI / 2 - 0.13); root.add(d);
  }
  return { root, len: L, wid: 2 * R, hgt: 2 * R, radius: L / 2, eye: new THREE.Vector3(0, R + 8.2, sz - 1.6), sailTop: R - 0.5 + SH + 0.35, R };
}

// Ground support: 'avgas' bowser, 'jet' refueller, 'mil' HEMTT fuel tanker, 'ammo' HEMTT cargo, 'loader' weapons loader.
// Returns { root, hose (local point where the hose leaves the truck), len }.
export function buildServiceTruck(kind) {
  const P = [];
  const cab = (w, col, z0) => {
    P.push(profG([[z0, 0.9], [z0 + 2.4, 0.9], [z0 + 2.4, 2.9], [z0 + 0.5, 2.9], [z0, 2.1]], w, 0, col));
    P.push(profG([[z0 + 0.05, 2.1], [z0 + 0.5, 2.85], [z0 + 0.6, 2.85], [z0 + 0.15, 2.1]], w * 0.86, 0, '#1c2630'));
  };
  let hose = new THREE.Vector3(0, 1.2, 3), len = 8;
  if (kind === 'loader') {
    P.push(box(1.9, 0.6, 3.4, 0, 0.6, 0, '#e0b21c'), box(0.9, 0.9, 0.9, 0, 1.3, 1.0, '#e0b21c'), box(0.4, 0.35, 2.6, 0, 1.0, -1.4, '#333'), box(1.2, 0.12, 1.6, 0, 1.2, -2.6, '#555'));
    wheelSet(P, [-0.85, 0.85], [-1.1, 1.1], 0.3, 0.25); len = 4; hose = new THREE.Vector3(0, 1.2, -2.6);
  } else if (kind === 'avgas') {
    cab(2.2, '#f2f2ee', -3.5); P.push(box(2.1, 0.4, 6.8, 0, 0.8, 0.2, '#333'));
    P.push(cylG(1.0, 1.0, 4.0, 0, 2.0, 1.4, '#f2f2ee', 'z', 16), box(2.05, 0.22, 4.02, 0, 1.55, 1.4, '#c8202a'), box(1.4, 0.9, 0.7, 0, 1.6, 3.55, '#7a7f85'));
    wheelSet(P, [-0.95, 0.95], [-2.4, 2.2], 0.45, 0.3); hose = new THREE.Vector3(0.9, 1.4, 3.6); len = 7;
  } else if (kind === 'jet') {
    cab(2.5, '#f2f2ee', -5.2); P.push(box(2.4, 0.45, 10, 0, 0.85, 0, '#333'));
    P.push(profG([[-2.5, 1.1], [4.4, 1.1], [4.4, 3.2], [-2.3, 3.2]], 2.5, 0, '#e6e6e0'), box(2.52, 0.25, 6.9, 0, 2.2, 0.95, '#2c5c8a'));
    P.push(box(2.2, 0.15, 1.4, 0, 3.4, 3.6, '#7a7f85'), box(0.08, 1.0, 1.4, -1.1, 3.9, 3.6, '#e0b21c'), box(0.08, 1.0, 1.4, 1.1, 3.9, 3.6, '#e0b21c'));
    wheelSet(P, [-1.05, 1.05], [-3.6, 1.8, 3.2], 0.52, 0.32); hose = new THREE.Vector3(1.1, 1.6, 4.5); len = 10;
  } else if (kind === 'ammo') {
    cab(2.45, '#4f5638', -5.0); P.push(box(2.4, 0.45, 9.5, 0, 0.95, 0, '#2d3028'), box(2.45, 0.2, 6.2, 0, 1.35, 1.4, '#5a6240'));
    for (let i = 0; i < 3; i++) P.push(box(1.0, 0.8, 1.2, -0.55, 1.85, -0.6 + i * 1.6, '#6b6a3a'), box(1.0, 0.8, 1.2, 0.55, 1.85, -0.6 + i * 1.6, '#5f5e34'));
    P.push(box(0.4, 0.4, 3.2, 0.5, 2.6, 3.3, '#3d4230'));
    wheelSet(P, [-1.05, 1.05], [-3.4, -1.8, 2.0, 3.4], 0.58, 0.36); hose = new THREE.Vector3(0, 1.6, 4.5); len = 10;
  } else {   // 'mil': HEMTT M978 fuel tanker
    cab(2.45, '#4f5638', -5.0); P.push(box(2.4, 0.45, 9.5, 0, 0.95, 0, '#2d3028'));
    P.push(cylG(1.15, 1.15, 5.6, 0, 2.3, 1.4, '#555c40', 'z', 16), box(1.9, 0.9, 0.9, 0, 1.6, 4.4, '#3d4230'));
    wheelSet(P, [-1.05, 1.05], [-3.4, -1.8, 2.0, 3.4], 0.58, 0.36); hose = new THREE.Vector3(0.9, 1.6, 4.6); len = 10;
  }
  for (const s of [-1, 1]) P.push(box(0.25, 0.14, 0.05, s * 0.8, 1.0, -len / 2 - 0.02, '#fff4d0'), box(0.3, 0.2, 0.12, s * 0.5, 3.0, -len / 2 + 0.6, '#f0a020'));
  const root = new THREE.Group(); root.add(vMesh(P));
  return { root, hose, len };
}
