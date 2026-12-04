// Drivable vehicles (player and battle opponents), the submarine and airfield / battlefield support trucks.
// Built from merged vertex-coloured primitives like the ships and traffic. Front is -Z, y = 0 at the ground.
// Each vehicle returns { root, turret?, gun?, muzzle (gun-local), radius, eye (root-local), len, wid, hgt }.
import * as THREE from 'three';
import { box, colorize, cylG, profG, wheelSet, vcMat, merge, CARS } from './models.js';

const repaint = (g, paint) => { const c = new THREE.Color(paint), a = g.attributes.color; for (let i = 0; i < a.count; i++) if (a.getX(i) > 0.99 && a.getY(i) > 0.99 && a.getZ(i) > 0.99) a.setXYZ(i, c.r, c.g, c.b); return g; };
const vMesh = P => { const m = new THREE.Mesh(merge(P), vcMat); m.castShadow = true; return m; };

export function buildCar(type, paint) {
  const root = new THREE.Group(), m = new THREE.Mesh(repaint(merge(CARS[type]()), paint), vcMat); m.castShadow = true; root.add(m);
  const d = { sedan: [4.5, 1.8, 1.45], hatch: [3.9, 1.7, 1.45], suv: [4.8, 1.9, 1.85], pickup: [5.4, 1.95, 1.95], van: [5.2, 2.0, 2.45] }[type] || [4.5, 1.8, 1.5];
  return { root, len: d[0], wid: d[1], hgt: d[2], radius: d[0] / 2, eye: new THREE.Vector3(-0.38, d[2] - 0.3, -0.2) };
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
  const hull = vMesh(P);
  const turret = new THREE.Group(); turret.position.set(0, 2.0, 0.45);
  turret.add(vMesh([box(1.2, 0.56, 0.06, 0, 0.42, -0.5, paint), box(0.42, 0.5, 0.06, -0.6, 0.4, -0.32, paint), box(0.42, 0.5, 0.06, 0.6, 0.4, -0.32, paint),
    box(0.08, 0.08, 0.5, -0.38, 0.32, -0.3, dk), box(0.08, 0.08, 0.5, 0.38, 0.32, -0.3, dk)]));
  const gun = new THREE.Group(); gun.position.set(0, 0.62, -0.32);
  gun.add(vMesh([box(0.2, 0.22, 0.95, 0, 0, 0.1, '#33352e'), cylG(0.045, 0.05, 1.15, 0, 0.02, -0.92, '#1b1c19', 'z', 8), cylG(0.07, 0.07, 0.38, 0, 0.02, -0.5, '#26271f', 'z', 8),
    box(0.26, 0.2, 0.22, 0.2, -0.02, 0.25, '#4a4d3a'), box(0.04, 0.2, 0.04, 0, -0.18, 0.55, dk), box(0.12, 0.05, 0.08, 0, -0.27, 0.58, dk)]));
  turret.add(gun);
  const root = new THREE.Group(); root.add(hull, turret);
  return { root, turret, gun, muzzle: new THREE.Vector3(0, 0.02, -1.5), len: 4.6, wid: 2.2, hgt: 2.6, radius: 2.5, eye: new THREE.Vector3(-0.42, 1.72, 0.05), gunnerEye: new THREE.Vector3(0, 2.75, 0.75) };
}

// Main battle tank: hull, turret (yaw) and gun (elevation). style 'm1' angular composite turret, 't72' cast dome.
export function buildTank(paint = '#a38f68', style = 'm1') {
  const P = [], dark = '#2a2a24', metal = '#3d4230', p2 = '#' + new THREE.Color(paint).multiplyScalar(0.85).getHexString();
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) { const z = -2.85 + 5.7 * i / 6; P.push(cylG(0.39, 0.39, 0.28, s * 1.5, 0.39, z, '#2e3226', 'x', 12), cylG(0.18, 0.18, 0.32, s * 1.5, 0.39, z, '#5a6046', 'x', 8)); }
  P.push(profG([[-3.95, 0.55], [3.6, 0.55], [3.85, 1.85], [-1.7, 1.95], [-3.95, 1.32]], 3.6, 0, paint));  // hull with sloped glacis
  for (const s of [-1, 1]) {
    P.push(box(0.64, 0.12, 7.0, s * 1.5, 0.84, 0, dark), box(0.64, 0.12, 6.4, s * 1.5, 0.06, 0, dark));  // track runs
    for (const e of [-1, 1]) P.push(cylG(0.4, 0.4, 0.64, s * 1.5, 0.42, e * 3.25, dark, 'x', 12));       // sprocket / idler
    P.push(box(0.1, 0.78, 6.9, s * 1.86, 1.22, -0.15, p2), box(0.62, 0.22, 7.4, s * 1.53, 1.86, 0, paint)); // skirts, fenders
  }
  P.push(box(3.0, 0.2, 1.6, 0, 1.98, 2.9, p2), box(2.6, 0.08, 1.2, 0, 2.09, 2.9, '#2f3127'));          // engine deck, grille
  P.push(box(0.5, 0.3, 0.2, -1.0, 1.5, -3.92, '#fff4d0'), box(0.5, 0.3, 0.2, 1.0, 1.5, -3.92, '#fff4d0'));
  if (style === 't72') P.push(cylG(0.38, 0.38, 2.6, 0, 2.15, 3.85, '#3a3f2c', 'x', 10));                 // external fuel drum
  const hull = vMesh(P);
  const T = [];
  if (style === 't72') { const g = new THREE.SphereGeometry(1.75, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, 0.55, 1.15); T.push(colorize(g, paint)); }
  else { T.push(profG([[-2.55, 0], [1.95, 0], [2.15, 0.78], [1.55, 1.08], [-1.9, 1.08], [-2.55, 0.62]], 3.4, 0, paint)); T.push(box(3.2, 0.6, 1.0, 0, 0.55, 2.35, p2)); }
  T.push(cylG(0.38, 0.42, 0.35, 0.8, 1.2, 0.3, p2), cylG(0.04, 0.04, 1.0, 0.8, 1.55, -0.15, dark, 'z', 6));        // commander cupola + MG
  T.push(box(0.55, 0.4, 0.5, -0.85, 1.25, -0.6, '#3a3f2c'), box(0.4, 0.22, 0.05, -0.85, 1.3, -0.86, '#1c2630'));    // gunner's sight
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) T.push(cylG(0.07, 0.07, 0.35, s * (1.4 - i * 0.12), 0.62, -2.0, dark, 'z', 6)); // smoke dischargers
  const turret = new THREE.Group(); turret.position.set(0, 1.95, 0.1); turret.add(vMesh(T));
  const gun = new THREE.Group(); gun.position.set(0, 0.52, -2.45);
  gun.add(vMesh([box(0.95, 0.72, 0.5, 0, 0, 0.1, p2), cylG(0.18, 0.21, 5.5, 0, 0, -2.9, metal, 'z', 10), cylG(0.27, 0.27, 0.9, 0, 0, -2.1, metal, 'z', 10), cylG(0.2, 0.2, 0.3, 0, 0, -5.55, metal, 'z', 10)]));
  turret.add(gun);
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
  const L = 115, R = 5.2, P = [], black = '#15171a', grey = '#24272b';
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const s = i / 48; let r;
    if (s < 0.1) r = R * Math.sqrt(Math.max(0, 1 - ((0.1 - s) / 0.1) ** 2));
    else if (s < 0.68) r = R;
    else { const u = (s - 0.68) / 0.32; r = R * (1 - u ** 1.6 * 0.86); }
    pts.push(new THREE.Vector2(Math.max(0.02, r), -L / 2 + s * L));
  }
  const hull = new THREE.LatheGeometry(pts, 28); hull.rotateX(Math.PI / 2); P.push(colorize(hull, black));
  const sz = -L / 2 + 0.27 * L;
  const sail = profG([[-5.2, 0], [4.4, 0], [3.6, 6.6], [-3.4, 6.6], [-5.2, 2.5]], 2.6, 0, black); sail.translate(0, R - 0.6, sz); P.push(sail);
  P.push(box(2.0, 0.25, 6.4, 0, R + 6.1, sz + 0.2, grey));
  for (const [x, z, h, r] of [[0, -1.6, 3.2, 0.24], [0.5, -0.4, 2.6, 0.2], [-0.5, 0.6, 2.2, 0.18], [0, 1.8, 1.6, 0.28]]) P.push(cylG(r, r, h, x, R + 6.2 + h / 2, sz + z, grey, 'y', 8)); // photonics and ESM masts
  for (const k of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {                                                          // cruciform stern planes
    const g = new THREE.BoxGeometry(0.35, 4.2, 5.5); g.translate(0, R * 0.42 + 2.1, 0); g.rotateZ(k); g.translate(0, 0, L / 2 - 9); P.push(colorize(g, black));
  }
  const shroud = new THREE.CylinderGeometry(1.7, 1.45, 3.2, 20, 1, true); shroud.rotateX(Math.PI / 2); shroud.translate(0, 0, L / 2 - 1.6); P.push(colorize(shroud, grey));
  P.push(box(0.5, 0.18, 22, 0, R + 0.05, -L / 2 + 0.55 * L, '#202226'));                                             // deck walkway
  const root = new THREE.Group(); const m = vMesh(P); m.material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); root.add(m);
  return { root, len: L, wid: 2 * R, hgt: 2 * R, radius: L / 2, eye: new THREE.Vector3(0, R + 8.2, sz - 1.6), sailTop: R + 6.6, R };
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
