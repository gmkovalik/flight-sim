// Ramp service around an airliner at the gate: cargo doors open, belt loaders (and a container loader on wide-bodies)
// at the cargo doors, and baggage trains (a tug pulling carts) that drive loops around the aircraft, stop at the
// loader while bags ride the belt, and drive on. Everything is built in the aircraft's body frame (+X right, -Z forward,
// y = height above the ground) inside one group that follows the aircraft's position and heading.
import * as THREE from 'three';
import * as W from './world.js';
import { cargoDoors, fusPoint, tOfZ } from './models.js';

const D2R = Math.PI / 180;
const MATS = {};
const lam = c => MATS[c] || (MATS[c] = new THREE.MeshLambertMaterial({ color: c }));
const BOX = new THREE.BoxGeometry(1, 1, 1), CYL = new THREE.CylinderGeometry(1, 1, 1, 14).rotateZ(Math.PI / 2);
function bx(p, w, h, d, x, y, z, c) { const m = new THREE.Mesh(BOX, lam(c)); m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = true; p.add(m); return m; }
function wheel(p, x, z, r = 0.25, w = 0.16) { const m = new THREE.Mesh(CYL, lam('#151617')); m.scale.set(w, r, r); m.position.set(x, r, z); p.add(m); return m; }
const BAG_COLS = ['#1d1f24', '#3b2a24', '#24406e', '#6e2222', '#33553a', '#5c6168', '#7a5a2a', '#2b2b4a', '#8a8f96'];

// ---------- vehicles (each faces -Z, like the aircraft) ----------
function bagTug() {
  const g = new THREE.Group();
  bx(g, 1.35, 0.55, 2.3, 0, 0.62, 0, '#d9a51c');           // body
  bx(g, 1.2, 0.35, 0.9, 0, 1.05, -0.55, '#d9a51c');        // engine hood
  bx(g, 0.55, 0.45, 0.5, 0, 1.12, 0.45, '#22262b');        // seat
  for (const x of [-0.6, 0.6]) for (const z of [-0.2, 0.95]) bx(g, 0.06, 1.0, 0.06, x, 1.4, z, '#2a2d31');   // cab posts
  bx(g, 1.35, 0.06, 1.3, 0, 1.92, 0.38, '#e9ecef');         // roof
  bx(g, 0.18, 0.12, 0.18, 0, 2.01, 0.38, '#ff9a1a').userData.beacon = true;
  bx(g, 1.4, 0.18, 0.12, 0, 0.45, -1.2, '#202224');         // bumper
  bx(g, 0.1, 0.1, 0.5, 0, 0.42, 1.35, '#3a3d41');           // hitch
  for (const x of [-0.62, 0.62]) for (const z of [-0.75, 0.7]) wheel(g, x, z, 0.32, 0.22);
  return g;
}
function bagCart(uld, rnd) {
  const g = new THREE.Group();
  bx(g, 1.55, 0.12, 2.7, 0, 0.5, 0, '#6b7178');             // bed
  bx(g, 0.08, 0.08, 1.0, 0, 0.42, -1.75, '#3a3d41');        // drawbar
  for (const x of [-0.6, 0.6]) for (const z of [-1.0, 1.0]) wheel(g, x, z, 0.2, 0.12);
  if (uld) { // LD3 container: angled lower side so it fits the lower deck's curve
    const sh = new THREE.Shape(); sh.moveTo(-0.78, 0); sh.lineTo(0.38, 0); sh.lineTo(0.78, 0.55); sh.lineTo(0.78, 1.6); sh.lineTo(-0.78, 1.6); sh.closePath();
    const cg = new THREE.ExtrudeGeometry(sh, { depth: 1.5, bevelEnabled: false }).translate(0, 0, -0.75);
    const c = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ color: '#b9c0c7', roughness: 0.45, metalness: 0.7 })); c.position.y = 0.57; c.castShadow = true; g.add(c);
    bx(g, 1.2, 1.2, 0.02, -0.05, 1.3, -0.76, '#8a929a');     // door curtain
  } else {
    for (const x of [-0.72, 0.72]) for (const z of [-1.3, 1.3]) bx(g, 0.05, 1.4, 0.05, x, 1.25, z, '#3d4247');
    bx(g, 1.6, 0.05, 2.8, 0, 1.97, 0, '#2c5aa0');            // canopy
    bx(g, 0.03, 0.9, 2.5, 0.76, 1.3, 0, '#2c5aa0');          // side curtain (outboard)
    for (let i = 0; i < 9; i++) { const w = 0.35 + rnd() * 0.25, h = 0.22 + rnd() * 0.25, d = 0.5 + rnd() * 0.3; bx(g, w, h, d, -0.45 + (i % 3) * 0.45, 0.56 + h / 2 + Math.floor(i / 9) * 0.3, -0.9 + Math.floor(i / 3) * 0.85, BAG_COLS[Math.floor(rnd() * BAG_COLS.length)]); }
  }
  return g;
}
// Belt loader: the belt's top end touches the door sill at the local origin and runs down along +X.
function beltLoader(hTop, len, rnd) {
  const g = new THREE.Group(), lo = 0.75, ang = Math.atan2(hTop - lo, len), bl = Math.hypot(len, hTop - lo);
  bx(g, len - 1.2, 0.35, 1.7, (len + 1.2) / 2, 0.55, 0, '#e9ecef');      // chassis
  for (const x of [1.8, len - 0.6]) for (const z of [-0.75, 0.75]) wheel(g, x, z, 0.3, 0.2);
  const belt = new THREE.Group(); belt.position.set(0, hTop, 0); belt.rotation.z = -ang; g.add(belt);   // local +X runs down the belt
  bx(belt, bl, 0.12, 0.7, bl / 2, -0.06, 0, '#18191b');
  for (const z of [-0.42, 0.42]) bx(belt, bl, 0.22, 0.06, bl / 2, 0.02, z, '#f0c419');   // side rails
  bx(g, 0.12, hTop - 1.0, 0.12, len * 0.35, (hTop + 0.7) / 2 - 0.1, 0.55, '#8a9096');    // lift strut
  bx(g, 1.1, 1.3, 1.1, len - 0.9, 1.3, 1.25, '#e9ecef');                                  // driver's cab beside the belt
  bx(g, 1.0, 0.5, 0.02, len - 0.9, 1.6, 1.81, '#2b3a48');
  const bags = [];
  for (let i = 0; i < 5; i++) { const m = bx(belt, 0.55, 0.3, 0.4, 0, 0.17, 0, BAG_COLS[Math.floor(rnd() * BAG_COLS.length)]); m.visible = false; bags.push(m); }
  return { g, belt, bags, bl };
}
// Container (K-) loader: a scissor-lift front deck level with the sill, a lower rear deck, a cab at the back.
function kLoader(hTop) {
  const g = new THREE.Group();
  bx(g, 8.5, 0.4, 3.0, 4.6, 0.45, 0, '#e9ecef');
  for (const x of [1.2, 7.6]) for (const z of [-1.3, 1.3]) wheel(g, x, z, 0.32, 0.25);
  bx(g, 3.0, 0.2, 3.2, 1.6, hTop - 0.1, 0, '#c9ced3');                                    // front deck at the sill
  for (const s of [-1, 1]) { const a = Math.atan2(hTop - 0.9, 2.4); const b = bx(g, Math.hypot(2.4, hTop - 0.9), 0.1, 0.1, 1.6, (hTop + 0.9) / 2 - 0.1, s * 1.3, '#3d4247'); b.rotation.z = s * a; }
  for (const z of [-1.55, 1.55]) bx(g, 3.0, 0.35, 0.05, 1.6, hTop + 0.1, z, '#f0c419'); // guard rails
  bx(g, 3.4, 0.2, 3.0, 5.0, 1.25, 0, '#c9ced3');                                          // rear deck
  bx(g, 1.4, 1.7, 1.4, 7.9, 1.6, 1.0, '#e9ecef'); bx(g, 1.3, 0.6, 0.02, 7.9, 2.0, 0.29, '#2b3a48');
  const sh = new THREE.Shape(); sh.moveTo(-0.78, 0); sh.lineTo(0.38, 0); sh.lineTo(0.78, 0.55); sh.lineTo(0.78, 1.6); sh.lineTo(-0.78, 1.6); sh.closePath();
  const c = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 1.5, bevelEnabled: false }).translate(0, 0, -0.75), new THREE.MeshStandardMaterial({ color: '#b9c0c7', roughness: 0.45, metalness: 0.7 }));
  c.rotation.y = Math.PI / 2; c.position.set(1.9, hTop, 0); g.add(c);
  return { g, uld: c };
}

// ---------- paths ----------
function roundedLoop(P, r) {
  const out = [], n = P.length;
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), rr = Math.min(r, la / 2.2, lc / 2.2);
    const p0 = [b[0] + (a[0] - b[0]) / la * rr, b[1] + (a[1] - b[1]) / la * rr], p2 = [b[0] + (c[0] - b[0]) / lc * rr, b[1] + (c[1] - b[1]) / lc * rr];
    for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; out.push([u * u * p0[0] + 2 * u * t * b[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * b[1] + t * t * p2[1]]); }
  }
  const cum = [0]; for (let i = 1; i <= out.length; i++) { const p = out[i - 1], q = out[i % out.length]; cum.push(cum[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1])); }
  return { pts: out, cum, len: cum[cum.length - 1] };
}
function at(path, s) {
  const L = path.len; s = ((s % L) + L) % L;
  let lo = 0, hi = path.pts.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (path.cum[m] <= s) lo = m; else hi = m; }
  const p = path.pts[lo], q = path.pts[(lo + 1) % path.pts.length], f = (s - path.cum[lo]) / Math.max(1e-6, path.cum[lo + 1] - path.cum[lo]);
  return { x: p[0] + (q[0] - p[0]) * f, z: p[1] + (q[1] - p[1]) * f, h: Math.atan2(q[0] - p[0], -(q[1] - p[1])) };
}
// arc length of the point on the path nearest (x, z)
function sOf(path, x, z) { let best = 0, bd = 1e18; for (let i = 0; i < path.pts.length; i++) { const p = path.pts[i], d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < bd) { bd = d; best = path.cum[i]; } } return best; }

export class GroundService {
  constructor(scene) { this.g = new THREE.Group(); this.g.visible = false; scene.add(this.g); this.id = null; this.on = false; this.fade = 0; this.t = 0; }
  clear() { this.g.clear(); this.g.visible = false; this.id = null; this.on = false; this.fade = 0; }
  build(spec) {
    this.g.clear(); this.id = spec.id;
    const rnd = (() => { let h = 12345; return () => (h = (h * 16807) % 2147483647) / 2147483647; })();
    const cd = cargoDoors(spec), geo = spec.geo, f = geo.fus, gh = geo.gear.h, r = f.D / 2;
    const wg = geo.wing, lam = wg.taper, cr = 2 * spec.S / (spec.span * (1 + lam)), ct = cr * lam, semi = spec.span / 2;
    const yMac = (spec.span / 6) * (1 + 2 * lam) / (1 + lam), mac = (2 / 3) * cr * (1 + lam + lam * lam) / (1 + lam);
    const rootLE = -(yMac * Math.tan(wg.sweep * D2R) + 0.25 * mac);
    const leAt = s => rootLE + Math.min(s, semi) * Math.tan(wg.sweep * D2R), chordAt = s => cr + (ct - cr) * Math.min(s, semi) / semi;
    const e = geo.eng, engF = e.kind === 'pod' ? e.st.map(st => ({ st, zf: leAt(st) - e.len * 0.3 - e.len / 2 - 1, r: e.r })) : [];
    // the doors, opened: a dark opening in the skin and the door panel swung up and out
    const doorPt = (z, dph) => { const p = fusPoint(spec, tOfZ(spec, z), cd.ph + dph); return { x: p.x, y: p.y + gh, z }; };
    const dph = (cd.h / 2) / r;
    this.doorPanels = [];
    for (const z of [cd.fwd, cd.aft]) {
      const c = doorPt(z, 0), rot = Math.atan2(Math.cos(cd.ph), Math.sin(cd.ph));
      const hole = bx(this.g, 0.05, cd.h, cd.len, c.x + 0.01, c.y, z, '#121417'); hole.rotation.z = rot;
      const top = doorPt(z, -dph), pv = new THREE.Group(); pv.position.set(top.x + 0.03, top.y + 0.02, z); this.g.add(pv);
      const th = 30 * D2R, pan = bx(pv, cd.h, 0.07, cd.len, Math.cos(th) * cd.h / 2, Math.sin(th) * cd.h / 2, 0, '#eceeef'); pan.rotation.z = th;
      this.doorPanels.push(pv, hole);
    }
    // the lanes the baggage trains drive: one ahead of the wing (forward hold), one behind it (aft hold)
    const sF = doorPt(cd.fwd, dph), sA = doorPt(cd.aft, dph);
    const loadLen = cd.wide ? 9 : 7, xl = Math.max(sF.x, sA.x) + loadLen + 3, xo = xl + 13;
    const frontLim = x => { let z = leAt(x) - 5; for (const k of engF) if (Math.abs(x - k.st) < k.r + 5) z = Math.min(z, k.zf - 3); return z; };
    const teAt = x => x > semi + 2 ? -1e9 : leAt(x) + chordAt(x) + 6;
    let zB = 1e9, zA0 = -1e9; for (let x = xl; x <= xo; x += 1) { zB = Math.min(zB, frontLim(x)); zA0 = Math.max(zA0, teAt(x)); }
    const zF = zB - 20, zA1 = zA0 + 20;
    this.loops = [];
    const mk = (pts, stop, side) => { const p = roundedLoop(pts, 4); return { path: p, stop: sOf(p, stop[0], stop[1]), side, trains: [] }; };
    const stopF = Math.min(cd.fwd, zB - 2), stopA = Math.max(cd.aft, zA0 + 2);
    this.loops.push(mk([[xo, zF], [xl, zF], [xl, zB], [xo, zB]], [xl, stopF], 'fwd'));
    this.loops.push(mk([[xl, zA0], [xl, zA1], [xo, zA1], [xo, zA0]], [xl, stopA], 'aft'));
    // loaders, aimed from the door out toward where the trains stop
    this.loaders = [];
    const place = (sill, stopZ, kind) => {
      const dx = xl - 1.5 - sill.x, dz = stopZ - sill.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
      const o = kind === 'k' ? kLoader(sill.y) : beltLoader(sill.y + 0.05, loadLen, rnd);
      const grp = new THREE.Group(); grp.add(o.g); grp.rotation.y = Math.atan2(-uz, ux); grp.position.set(sill.x + 0.2 * ux, 0, sill.z + 0.2 * uz); this.g.add(grp);
      this.loaders.push({ ...o, grp, ux, uz, x0: grp.position.x, z0: grp.position.z, kind });
    };
    place(sF, stopF, cd.wide ? 'k' : 'belt');
    place(sA, stopA, 'belt');
    // two baggage trains on each loop, half a lap apart (ULD dollies for a wide-body's forward hold)
    for (const lp of this.loops) for (let k = 0; k < 2; k++) {
      const uld = cd.wide && lp.side === 'fwd', parts = [bagTug()];
      for (let i = 0; i < 3; i++) parts.push(bagCart(uld, rnd));
      for (const p of parts) this.g.add(p);
      lp.trains.push({ parts, s: lp.stop - 6 - k * lp.path.len / 2, v: 0, wait: 0, served: false });
    }
  }
  // active: doors open at the gate; unloading: true after landing (bags come down the belt)
  update(dt, pl, spec, active, unloading) {
    if (!pl || spec.geo.fus.win !== 'airliner') { if (this.g.visible) this.clear(); return; }
    if (active && this.id !== spec.id) this.build(spec);
    if (!this.id) return;
    this.fade = Math.max(0, Math.min(1, this.fade + (active ? dt : -dt) / 4));
    this.g.visible = this.fade > 0;
    if (!this.g.visible) return;
    this.t += dt;
    // follow the aircraft (heading only; the ramp is level)
    const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q);
    this.g.position.set(pl.pos.x, W.heightLocal(pl.pos.x, pl.pos.z), pl.pos.z); this.g.rotation.set(0, Math.atan2(-fw.x, -fw.z), 0);
    for (const d of this.doorPanels) d.visible = active;
    const back = (1 - this.fade) * 9;   // loaders drive in / back away
    for (const l of this.loaders) l.grp.position.set(l.x0 + l.ux * back, 0, l.z0 + l.uz * back);
    for (const lp of this.loops) {
      const L = lp.path.len;
      lp.trains.forEach((tr, i) => {
        const other = lp.trains[1 - i], gap = ((other.s - tr.s) % L + L) % L;   // distance to the train ahead
        const toStop = ((lp.stop - tr.s) % L + L) % L;
        let vt = 4.5;
        if (active && !tr.served && toStop < 14) vt = Math.max(0.5, toStop / 14 * 4.5);
        if (gap < 16) vt = Math.min(vt, Math.max(0, (gap - 12) / 4) * 4.5);
        if (tr.wait > 0) { tr.wait -= dt; vt = 0; if (tr.wait <= 0) tr.served = true; }
        else if (active && !tr.served && toStop < 0.4) { tr.wait = 12; vt = 0; }
        if (toStop > 30 && toStop < L - 30) tr.served = false;
        tr.v += Math.max(-3 * dt, Math.min(1.5 * dt, vt - tr.v)); tr.s += tr.v * dt;
        tr.parts.forEach((p, k) => { const q = at(lp.path, tr.s - (k ? 2.9 + (k - 1) * 3.4 : 0)); p.position.set(q.x, 0, q.z); p.rotation.y = -q.h; });
      });
      // bags ride the belt while a train is stopped at it
      const busy = lp.trains.some(tr => tr.wait > 0), bl = this.loaders[lp.side === 'fwd' ? 0 : 1];
      if (bl && bl.bags) bl.bags.forEach((b, k) => {
        b.visible = busy && active;
        const f = ((this.t * 0.45 + k / bl.bags.length) % 1), x = (unloading ? f : 1 - f) * bl.bl * 0.95 + 0.2;
        b.position.x = x;
      });
    }
  }
}
