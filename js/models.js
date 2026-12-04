// Procedural 3D models: aircraft (from spec geometry), ships, ground vehicles.
// Aircraft axes: +X right, +Y up, -Z forward. Origin = centre of gravity.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const D2R = Math.PI / 180;

function airfoil(n, th) {
  const top = [], bot = [];
  for (let i = 0; i <= n; i++) {
    const x = (1 - Math.cos(Math.PI * i / n)) / 2;
    const t = 5 * th * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    top.push([x, t]); bot.push([x, -t]);
  }
  const ring = top.slice();
  for (let i = n - 1; i >= 1; i--) ring.push(bot[i]);
  return ring;
}

// One lifting panel spanning +X from the root. Chord runs +Z from the leading edge.
export function panel(cr, ct, semi, sweep, dih, th) {
  const ring = airfoil(8, th), m = ring.length;
  const pos = [], idx = [], uv = [];
  const tz = semi * Math.tan(sweep * D2R), ty = semi * Math.tan(dih * D2R);
  // uv: u = span (0 root → 1 tip), v = chord (0 leading edge → 1 trailing edge); top and bottom share the map
  for (const [x, y] of ring) { pos.push(0, y * cr, x * cr); uv.push(0, x); }
  for (const [x, y] of ring) { pos.push(semi, ty + y * ct, tz + x * ct); uv.push(1, x); }
  for (let i = 0; i < m; i++) { const j = (i + 1) % m; idx.push(i, j, m + j, i, m + j, m + i); }
  const ct0 = pos.length / 3; pos.push(semi, ty, tz + 0.4 * ct); uv.push(1, 0.4);
  const cr0 = ct0 + 1; pos.push(0, 0, 0.4 * cr); uv.push(0, 0.4);
  for (let i = 0; i < m; i++) { const j = (i + 1) % m; idx.push(ct0, m + i, m + j); idx.push(cr0, j, i); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
export function mirrorX(g) {
  const c = g.clone(); c.scale(-1, 1, 1);
  const ix = c.index.array;
  for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  c.computeVertexNormals();
  return c;
}
const both = g => mergeGeometries([g, mirrorX(g)]);

function fuselageRadius(t, f) { // t: 0 tail → 1 nose
  const nose = f.nose, tail = f.tail;
  if (t > 1 - nose) {
    const s = (t - (1 - nose)) / nose;
    if (f.shape === 'pointed') return 1 - s ** 1.7;
    if (f.shape === 'spinner') return s > 0.88 ? 0.55 * Math.sqrt(Math.max(0, 1 - ((s - 0.88) / 0.12) ** 2)) : 1 - 0.35 * (s / 0.88) ** 2;
    if (f.shape === 'blunt') return Math.sqrt(Math.max(0, 1 - s ** 5));
    return Math.sqrt(Math.max(0, 1 - s ** 2.4));
  }
  if (t < tail) { const s = 1 - t / tail; return 1 - 0.86 * s ** 1.4; }
  return 1;
}

// Lofted fuselage: superellipse cross-sections (half-width w, top, bottom, exponent n) along the length.
// UV matches the lathe convention used by the livery: u = 0 on top, 0.25 right side, 0.5 belly; v = 0 tail, 1 nose.
function section(f, t, ex) { // t: 0 = nose tip, 1 = tail tip; values in units of R
  const nose = f.nose, tail = f.tail, up = f.up || 0;
  if (f.intake) return jetSection(f, t, ex || {});
  if (f.win === 'ga') {
    const lerp = (a, b, s) => a + (b - a) * Math.min(1, Math.max(0, s)), sm = s => s * s * (3 - 2 * s);
    if (t < 0.17) { const s = sm(t / 0.17); return { w: lerp(0.6, 0.9, s), top: lerp(0.3, 0.46, s), bot: lerp(-0.55, -0.85, s), n: 3 }; }
    if (t < 0.3) { const s = (t - 0.17) / 0.13; return { w: lerp(0.9, 1, sm(s)), top: lerp(0.46, 1, s ** 0.8), bot: -0.88, n: lerp(3, 3.6, sm(s)) }; }
    if (t < 0.5) return { w: 1, top: 1, bot: -0.9, n: 3.6 };
    if (t < 0.6) { const s = sm((t - 0.5) / 0.1); return { w: lerp(1, 0.86, s), top: lerp(1, 0.78, s), bot: lerp(-0.9, -0.8, s), n: lerp(3.6, 3, s) }; }
    const s = (t - 0.6) / 0.4;
    return { w: lerp(0.86, 0.1, s ** 0.9), top: lerp(0.78, 0.36, s), bot: lerp(-0.8, 0.22, s ** 0.85), n: lerp(3, 2.4, s) };
  }
  // 747-style upper deck: the crown rises over the forward fuselage and fairs back into it
  // 747-style upper deck: a bulge on the upper half (added by the loft, weighted toward the crown),
  // rising over the flight deck and fairing back into the main deck
  const hump = f.hump ? f.hump.h / (f.D / 2 * (f.sy || 1)) * smooth01(t / (nose * 1.1)) * (1 - smooth01((t - (f.hump.len - 0.12)) / 0.12)) : 0;
  if (t < nose) {
    const a = t / nose;
    if (f.win === 'airliner') { // radome tip low, sloped windshield crown, rounded chin
      const tip = -0.3, cr = (p, q) => Math.max(0, 1 - (1 - a) ** p) ** q;
      return { w: Math.max(0.02, cr(2, 0.62)), top: tip + (1 - tip) * cr(2.2, 0.92), bot: tip - (1 + tip) * cr(2, 0.55), n: 2, hump };
    }
    const k = Math.sqrt(Math.max(0, 1 - (1 - a) ** 2));
    const tip = f.shape === 'blunt' ? -0.12 : -0.2;
    return { w: Math.max(0.02, k ** 0.85), top: tip + (1 - tip) * k ** 1.55, bot: tip - (1 + tip) * k ** 0.75, n: 2, hump };
  }
  if (t > 1 - tail) {
    const s = (t - (1 - tail)) / tail;
    return { w: Math.max(0.06, 1 - 0.9 * s ** 1.45), top: 1 - (1 - (up + 0.12)) * s ** 2.1, bot: -1 + (1 + up - 0.06) * s ** 1.25, n: 2 };
  }
  return { w: 1, top: 1, bot: -1, n: f.shape === 'blunt' ? 2.15 : 2, hump };
}
const humpY = (sc, cs) => (sc.hump || 0) * Math.max(0, cs) ** 2.2;   // upper-deck bulge, in units of R
function smooth01(s) { s = Math.min(1, Math.max(0, s)); return s * s * (3 - 2 * s); }
// point on the lofted fuselage skin at length fraction t (0 nose → 1 tail) and angle ph (0 top, +π/2 right side),
// pushed `off` metres outward; fuselage-local coordinates (add f.z to z)
function skinPoint(f, R, sx, sy, t, ph, off = 0, ex) {
  const sc = section(f, t, ex), c = (sc.top + sc.bot) / 2 * R * sy, h = (sc.top - sc.bot) / 2 * R * sy, w = sc.w * R * sx, e = 2 / sc.n;
  const sn = Math.sin(ph), cs = Math.cos(ph);
  const x = w * Math.sign(sn) * Math.abs(sn) ** e, y = c + h * Math.sign(cs) * Math.abs(cs) ** e + humpY(sc, cs) * R * sy;
  const nx = x / (w * w || 1), ny = (y - c) / (h * h || 1), nl = Math.hypot(nx, ny) || 1;
  return new THREE.Vector3(x + nx / nl * off, y + ny / nl * off, -f.L / 2 + t * f.L);
}
// a patch of skin between two length fractions that may vary with angle: (a0(ph), a1(ph)) over [ph0, ph1]
function skinPatch(f, R, sx, sy, ph0, ph1, t0, t1, off) {
  const NI = 10, NJ = 8, pos = [], idx = [];
  for (let j = 0; j <= NJ; j++) for (let i = 0; i <= NI; i++) {
    const ph = ph0 + (ph1 - ph0) * i / NI, ta = t0(ph), tb = t1(ph), t = ta + (tb - ta) * j / NJ;
    const p = skinPoint(f, R, sx, sy, t, ph, off); pos.push(p.x, p.y, p.z);
  }
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) { const a = j * (NI + 1) + i, b = a + NI + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------------- glazing: flight-deck windows, cabin shell, canopies ----------------
// Window panes are regions of the fuselage skin in (ph, t) space: ph = angle from the crown (right side, mirrored),
// t = length fraction from the nose, with t0(ph)..t1(ph) edges. The same regions make the glass outside and the
// cut-outs in the cockpit's inner shell, so the frames seen from inside are the real gaps between the panes.
function jexOf(g) {
  const f = g.fus, R = f.D / 2, sx = f.sx || 1, sy = f.sy || 1;
  if (!(f.intake && g.eng.kind === 'int')) return null;
  const e = g.eng, rw = e.r * (e.flat ? 1.25 : 1), rh = e.r * (e.flat ? 0.65 : 1);
  return { wEnd: ((e.n > 1 ? e.spread || 0 : 0) + rw) / (R * sx) + 0.05, hEnd: rh / (R * sy) + 0.05 };
}
export function fusPoint(spec, t, ph, off = 0) { const f = spec.geo.fus; const p = skinPoint(f, f.D / 2, f.sx || 1, f.sy || 1, t, ph, off, jexOf(spec.geo)); p.z += f.z; return p; }
export const tOfZ = (spec, z) => { const f = spec.geo.fus; return (z - f.z + f.L / 2) / f.L; };
const GLZ = new Map();
export function glazing(spec) {
  if (GLZ.has(spec.id)) return GLZ.get(spec.id);
  const f = spec.geo.fus, win = f.win, nz = f.nose, A = a => a * nz;
  const C = v => () => v;
  const P = (ph0, ph1, t0, t1) => ({ ph0, ph1, t0: typeof t0 === 'function' ? t0 : C(t0), t1: typeof t1 === 'function' ? t1 : C(t1) });
  const grow = (p, dph, dt) => P(Math.max(0, p.ph0 - dph), p.ph1 + dph, ph => p.t0(ph) - dt, ph => p.t1(ph) + dt);
  let out = null;
  if (spec.geo.canopy) out = { canopy: true };
  else if (win === 'airliner') {
    const sideP = 1.08, lo = ph => A(0.37 + 0.15 * (ph / sideP) ** 1.6), hi = ph => A(0.53 + 0.09 * (ph / sideP) ** 1.4);
    const d787 = f.deck === '787';   // two big panes a side, no eyebrow windows
    const panes = (d787 ? [[0.035, 0.6], [0.65, sideP]] : [[0.035, 0.43], [0.47, 0.8], [0.84, sideP]]).map(([a, b]) => P(a, b, lo, hi));
    if (!d787) panes.push(P(0.66, sideP - 0.04, ph => hi(ph) + A(0.045), ph => hi(ph) + A(0.11)));
    // design eye: the bottom of the windshield about 9° below the eye line (so the runway shows over the nose),
    // with at least 0.3 m of headroom under the crown
    const pe = fusPoint(spec, lo(0.5) + A(0.18), 0.9), wb = fusPoint(spec, lo(0.25), 0.25), crown = fusPoint(spec, tOfZ(spec, pe.z), 0).y;
    const ey = Math.min(wb.y + Math.tan(9 * D2R) * (pe.z - wb.z), crown - (spec.mtow > 150000 ? 0.45 : 0.3));
    out = { panes, mask: [P(0, sideP + 0.05, ph => lo(ph) - A(0.02), ph => hi(ph) + A(0.02))].concat(d787 ? [] : [P(0.62, sideP, ph => hi(ph) + A(0.035), ph => hi(ph) + A(0.12))]), maskCol: '#08090b', eye: [-Math.min(0.55, Math.abs(pe.x) * 0.4), ey, pe.z] };
  } else if (win === 'biz') {
    const sideP = 1.32, lo = ph => A(0.36 + 0.24 * (ph / sideP) ** 1.5), hi = ph => A(0.74 + 0.14 * (ph / sideP) ** 1.3);
    const panes = [P(0.03, 0.68, lo, hi), P(0.74, sideP, lo, hi)];
    const pm = fusPoint(spec, (lo(0.3) + hi(0.3)) / 2, 0.3);
    out = { panes, mask: [P(0, sideP + 0.04, ph => lo(ph) - A(0.014), ph => hi(ph) + A(0.014))], maskCol: '#15181c', eye: [-0.36, pm.y - 0.04, fusPoint(spec, hi(0.3), 0.3).z + 0.62] };
  } else if (win === 'ga') {
    const panes = [P(0, 1.08, 0.172, 0.288), P(1.16, 1.78, 0.305, 0.44), P(1.2, 1.72, 0.455, 0.56)];
    const pe = fusPoint(spec, 0.33, 0);
    out = { panes, mask: panes.map(p => grow(p, 0.03, 0.005)), maskCol: '#2f3338', eye: [-0.26, pe.y - 0.34, pe.z] };
  } else if (win === 'mil') {
    const big = spec.id === 'c130', sideP = big ? 1.22 : 1.36;
    const lo = ph => A((big ? 0.5 : 0.6) + 0.12 * (ph / sideP) ** 1.6), hi = ph => A((big ? 0.74 : 0.8) + 0.08 * (ph / sideP) ** 1.4);
    const panes = (big ? [[0.03, 0.34], [0.38, 0.74], [0.79, sideP]] : [[0.03, 0.3], [0.34, 0.64], [0.68, 1.0], [1.04, sideP]]).map(([a, b]) => P(a, b, lo, hi));
    const brow = big ? P(0.08, 0.72, ph => hi(ph) + A(0.04), ph => hi(ph) + A(0.14)) : P(0.1, 0.6, ph => hi(ph) + A(0.035), ph => hi(ph) + A(0.1));
    panes.push(brow);
    const pm = fusPoint(spec, (lo(0.3) + hi(0.3)) / 2, 0.3);
    out = { panes, mask: [P(0, sideP + 0.04, ph => lo(ph) - A(0.015), ph => hi(ph) + A(0.015)), grow(brow, 0.03, A(0.012))], maskCol: '#141618', eye: [-0.5, pm.y - 0.1, fusPoint(spec, hi(0.3), 0.3).z + 0.75] };
  } else out = {};
  GLZ.set(spec.id, out);
  return out;
}
// skin patch over ph0..ph1 between t0(ph)..t1(ph), with enough subdivisions for its size
function skinStrip(spec, ph0, ph1, t0, t1, off) {
  const f = spec.geo.fus, R = f.D / 2, sx = f.sx || 1, sy = f.sy || 1, ex = jexOf(spec.geo);
  const NI = Math.max(2, Math.ceil((ph1 - ph0) / 0.08)), NJ = Math.max(2, Math.ceil(Math.abs(t1((ph0 + ph1) / 2) - t0((ph0 + ph1) / 2)) * f.L / 0.12));
  const pos = [], idx = [];
  for (let j = 0; j <= NJ; j++) for (let i = 0; i <= NI; i++) {
    const ph = ph0 + (ph1 - ph0) * i / NI, a = t0(ph), b = t1(ph), t = a + (b - a) * j / NJ;
    const p = skinPoint(f, R, sx, sy, t, ph, off, ex); pos.push(p.x, p.y, p.z + f.z);
  }
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) { const a = j * (NI + 1) + i, b = a + NI + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// The fuselage skin between tA and tB seen from the inside, with the window panes (or the canopy opening) cut out.
export function cabinShell(spec, tA, tB, holes, off = -0.035) {
  const brk = new Set([0, Math.PI]);
  for (const h of holes) { brk.add(Math.max(0, h.ph0)); brk.add(Math.min(Math.PI, h.ph1)); }
  const xs = [...brk].sort((a, b) => a - b), geos = [];
  for (let k = 0; k + 1 < xs.length; k++) {
    const a = xs[k], b = xs[k + 1]; if (b - a < 1e-4) continue;
    const m = (a + b) / 2, act = holes.filter(h => h.ph0 <= a + 1e-6 && h.ph1 >= b - 1e-6).sort((p, q) => p.t0(m) - q.t0(m));
    let cur = () => tA;
    const push = (s0, s1) => { const lo = ph => Math.min(tB, Math.max(tA, s0(ph))), hi = ph => Math.min(tB, Math.max(tA, s1(ph))); if (hi(m) - lo(m) > 1e-4) geos.push(skinStrip(spec, a, b, lo, hi, off)); };
    for (const h of act) { const c0 = cur; push(c0, h.t0); cur = h.t1; }
    push(cur, () => tB);
  }
  const right = mergeGeometries(geos);
  return mergeGeometries([right, mirrorX(right)]);
}
// Bubble canopy lofted over the spine between two rails, with frames (bows, rails) and the pilot inside.
function buildCanopy(spec, darkM, enemy) {
  const g = spec.geo, c = g.canopy, N = 40, M = 26, railPh = c.rail || 0.95, sp = c.peak || 0.36;
  const prof = s => s < sp ? Math.sin(Math.PI / 2 * s / sp) ** 0.7 : Math.cos(Math.PI / 2 * (s - sp) / (1 - sp)) ** (c.tail || 1.25);
  const z0 = c.z - c.len / 2, st = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N, z = z0 + c.len * s, t = tOfZ(spec, z), T = fusPoint(spec, t, 0), Rl = fusPoint(spec, t, railPh);
    st.push({ s, z, wr: Math.min(Rl.x, c.w / 2), yr: Rl.y, apex: Math.max(T.y, Rl.y) + c.h * prof(s) });
  }
  const pt = (q, th, off = 0) => {
    const a = th * Math.PI / 2, sn = Math.sin(a), cs = Math.cos(a), lift = Math.min(1, (q.apex - q.yr) / Math.max(0.05, c.h));
    const x = q.wr * Math.sign(sn) * Math.abs(sn) ** 0.85 * (1 + 0.07 * cs * lift), y = q.yr + (q.apex - q.yr) * Math.abs(cs) ** 0.72;
    return new THREE.Vector3(x + Math.sign(x) * off, y + off * cs, q.z);
  };
  const pos = [], idx = [];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) { const p = pt(st[i], -1 + 2 * j / M, 0.012); pos.push(p.x, p.y, p.z); }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setIndex(idx); gg.computeVertexNormals();
  const glassM = new THREE.MeshStandardMaterial({ color: c.tint || '#9fb6c8', transparent: true, opacity: c.tint ? 0.42 : 0.24, roughness: 0.03, metalness: 0.15, envMapIntensity: 1.8, depthWrite: false, side: THREE.DoubleSide });
  const glass = new THREE.Mesh(gg, glassM); glass.renderOrder = 3;
  // frames: sills along both rails, bows across
  const frames = new THREE.Group(), frameM = std(enemy ? '#4d5548' : '#2c3035', 0.6, 0.4);
  for (const side of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3(st.map(q => pt(q, side, 0.02)));
    frames.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.028, 6), frameM));
  }
  for (const s of (c.bows || [])) {
    const i = Math.round(s * N), q = st[i], pts = []; for (let j = 0; j <= 16; j++) pts.push(pt(q, -1 + j / 8, 0.022));
    frames.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, c.bowR || 0.032, 6), frameM));
  }
  // pilot (seen from outside): helmet with visor, shoulders, headrest
  const inner = new THREE.Group(), [ex, ey, ez] = g.eye;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 14), std(enemy ? '#d8d8d0' : spec.mil ? '#4f5a43' : '#e8e8e4', 0.5, 0.1)); helmet.position.set(ex, ey + 0.05, ez + 0.03); inner.add(helmet);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.138, 20, 10, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.36, Math.PI * 0.24), std('#111418', 0.08, 0.9)); visor.rotation.y = Math.PI; visor.position.copy(helmet.position); inner.add(visor);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.26), std(spec.mil ? '#5b6150' : '#3a4a66', 0.85, 0)); torso.position.set(ex, ey - 0.34, ez + 0.1); inner.add(torso);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.5, 0.14), std('#25282c', 0.7, 0.2)); head.position.set(ex, ey - 0.05, ez + 0.3); inner.add(head);
  const grp = new THREE.Group(); grp.add(glass); grp.add(inner);
  return { glass: grp, frames, railPh, stations: st };
}
// Blended fighter body: ogive radome, forebody with cockpit spine, then the intake shoulders
// (side intakes widen the body, chin / under-body intakes deepen the belly), tapering aft
// onto the engine nozzles. ex: { wEnd, hEnd } = half-size of the nozzle area in units of R.
function jetGeom(f, ex) {
  const it = f.intake, wEnd = ex.wEnd || 0.5, hEnd = ex.hEnd || 0.5;
  const bw = Math.max(it === 'side' ? 1.42 : it === 'under' ? 1.3 : 1.1, wEnd * 0.98);
  const bb = it === 'chin' ? -1.34 : it === 'under' ? -1.38 : -1.0;
  const ti = f.nose + 0.07, tr = 0.035, te = 1 - Math.max(f.tail, 0.12) - 0.1;
  return { bw, bb, ti, tr, te, wEnd, hEnd };
}
function jetSection(f, t, ex) {
  const J = jetGeom(f, ex), lerp = (a, b, s) => a + (b - a) * Math.min(1, Math.max(0, s)), sm = s => { s = Math.min(1, Math.max(0, s)); return s * s * (3 - 2 * s); };
  if (t < f.nose) {
    const a = t / f.nose, k = 1 - (1 - a) ** 1.8;
    return { w: Math.max(0.02, 0.92 * k ** 0.85), top: -0.12 + 0.9 * k ** 1.15, bot: -0.12 - 0.73 * k ** 0.9, n: 2 };
  }
  if (t < J.ti) { const s = sm((t - f.nose) / (J.ti - f.nose)); return { w: lerp(0.92, 1, s), top: lerp(0.78, 0.82, s), bot: lerp(-0.85, -0.9, s), n: lerp(2, 2.3, s) }; }
  if (t < J.ti + J.tr) { const s = sm((t - J.ti) / J.tr); return { w: lerp(1, J.bw, s), top: lerp(0.82, 0.8, s), bot: lerp(-0.9, J.bb, s), n: lerp(2.3, 2.8, s) }; }
  if (t < J.te) { const s = (t - J.ti - J.tr) / (J.te - J.ti - J.tr); return { w: J.bw, top: lerp(0.8, 0.7, s), bot: J.bb, n: 2.8 }; }
  const s = sm((t - J.te) / (1 - J.te));
  return { w: lerp(J.bw, J.wEnd, s), top: lerp(0.7, J.hEnd, s), bot: lerp(J.bb, -J.hEnd, s), n: lerp(2.8, 2.3, s) };
}
// flat superellipse face, used for intake mouths and the jet tail cap
function superShape(hw, hh, n = 2.6) {
  const sh = new THREE.Shape(), e = 2 / n;
  for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2, s = Math.sin(a), c = Math.cos(a); const x = hw * Math.sign(s) * Math.abs(s) ** e, y = hh * Math.sign(c) * Math.abs(c) ** e; i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
  return new THREE.ShapeGeometry(sh);
}
function loftFuselage(f, R, sx, sy, ex) {
  const NZ = 120, NA = 64, pos = [], uv = [], idx = [];
  for (let j = 0; j <= NZ; j++) {
    const t = j / NZ, sc = section(f, t, ex), z = -f.L / 2 + t * f.L;
    const c = (sc.top + sc.bot) / 2 * R * sy, h = (sc.top - sc.bot) / 2 * R * sy, w = sc.w * R * sx, e = 2 / sc.n;
    for (let i = 0; i <= NA; i++) {
      const ph = i / NA * Math.PI * 2, sn = Math.sin(ph), cs = Math.cos(ph);
      pos.push(w * Math.sign(sn) * Math.abs(sn) ** e, c + h * Math.sign(cs) * Math.abs(cs) ** e + humpY(sc, cs) * R * sy, z);
      uv.push(i / NA, 1 - t);
    }
  }
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------------- painted textures ----------------
// Stable pseudo-random numbers from a string, so an aircraft always gets the same panel layout and numbers.
function rng(seed) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
// A colour canvas and a half-size bump canvas drawn with the same coordinates. Seams, rivets and recesses go to
// both (recessed seams dark in the bump map, rivet heads light); paint goes to the colour map only.
function paintKit(W, H, base) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
  const bc = document.createElement('canvas'); bc.width = W / 2; bc.height = H / 2; const b = bc.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, W, H);
  b.fillStyle = '#808080'; b.fillRect(0, 0, bc.width, bc.height); b.scale(0.5, 0.5);
  const gray = v => `rgb(${v | 0},${v | 0},${v | 0})`;
  const k = {
    cv, bc, x, b,
    seam(x0, y0, x1, y1, a = 0.16, d = 55, lw = 1.4) {
      x.strokeStyle = `rgba(0,0,0,${a})`; x.lineWidth = lw; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
      b.strokeStyle = gray(128 - d); b.lineWidth = Math.max(2, lw * 1.5); b.beginPath(); b.moveTo(x0, y0); b.lineTo(x1, y1); b.stroke();
    },
    box(x0, y0, w, h, r = 4, a = 0.3, d = 80, lw = 2) {
      r = Math.max(0, Math.min(r, w / 2, h / 2));
      x.strokeStyle = `rgba(0,0,0,${a})`; x.lineWidth = lw; x.beginPath(); x.roundRect(x0, y0, w, h, r); x.stroke();
      b.strokeStyle = gray(128 - d); b.lineWidth = Math.max(2, lw * 1.5); b.beginPath(); b.roundRect(x0, y0, w, h, r); b.stroke();
    },
    rivets(x0, y0, x1, y1, step = 7, a = 0.09) {
      const n = Math.max(1, Math.floor(Math.hypot(x1 - x0, y1 - y0) / step));
      x.fillStyle = `rgba(0,0,0,${a})`; b.fillStyle = gray(170);
      for (let i = 0; i <= n; i++) { const px = x0 + (x1 - x0) * i / n, py = y0 + (y1 - y0) * i / n; x.fillRect(px - 0.7, py - 0.7, 1.4, 1.4); b.fillRect(px - 1.2, py - 1.2, 2.4, 2.4); }
    },
    recess(path, d = 70) { b.fillStyle = gray(128 - d); b.beginPath(); path(b); b.fill(); },
    // soft blotches: paint that has weathered unevenly
    mottle(rnd, n, a, light = 0.5) {
      for (let i = 0; i < n; i++) {
        x.fillStyle = rnd() < light ? `rgba(255,255,255,${a * (0.4 + rnd())})` : `rgba(0,0,0,${a * (0.4 + rnd())})`;
        x.beginPath(); x.ellipse(rnd() * W, rnd() * H, 15 + rnd() * W * 0.06, 8 + rnd() * H * 0.05, rnd() * 3, 0, 7); x.fill();
      }
    },
    done(aniso = 8) {
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
      const bt = new THREE.CanvasTexture(bc); bt.anisotropy = aniso;
      return { map: t, bump: bt };
    },
  };
  return k;
}

const texCache = new Map();   // one set of textures per aircraft type (traffic reuses them instead of leaking a new set each)

// Body-frame z of the airliner cargo doors (right side, low; the livery paints them at the same places), and their size.
export function cargoDoors(spec) {
  const g = spec.geo, f = g.fus, wg = g.wing, lam = wg.taper, L = f.L;
  const cr = 2 * spec.S / (spec.span * (1 + lam)), yMac = (spec.span / 6) * (1 + 2 * lam) / (1 + lam), mac = (2 / 3) * cr * (1 + lam + lam * lam) / (1 + lam);
  const zWing = -(yMac * Math.tan(wg.sweep * D2R) + 0.25 * mac) + cr * 0.4, wide = L > 50;
  return { fwd: zWing - 0.11 * L, aft: zWing + 0.2 * L, wide, len: wide ? 2.7 : 1.3, h: 1.25, ph: Math.PI * 0.75 };
}
// a tail logo for the 'united' scheme: a globe of meridians and parallels on the fin (fin texture: u = height, v = chord)
function finGlobe(x, W, H, vt) {
  const h = vt.h, cr = vt.cr, ct = cr * vt.taper, tn = Math.tan(vt.sweep * D2R);
  const ch = s => cr + (ct - cr) * s / h, le = s => s * tn;
  const sc = h * 0.5, zc = le(sc) + ch(sc) * 0.52, r = Math.min(h * 0.27, ch(sc + h * 0.27) * 0.46);
  const P = (s, z) => [s / h * W, (1 - (z - le(s)) / ch(s)) * H];   // fin metres → canvas
  const path = (pts, close) => { x.beginPath(); pts.forEach((p, i) => { const [a, b] = P(p[0], p[1]); i ? x.lineTo(a, b) : x.moveTo(a, b); }); if (close) x.closePath(); };
  const circ = (rs, rz, n = 72) => [...Array(n + 1)].map((_, i) => { const a = i / n * Math.PI * 2; return [sc + Math.cos(a) * rs, zc + Math.sin(a) * rz]; });
  // disc, lit on one half
  path(circ(r, r), true); x.fillStyle = '#2f6fd6'; x.fill();
  path([...Array(37)].map((_, i) => { const a = -Math.PI / 2 + i / 36 * Math.PI; return [sc + Math.sin(a) * r, zc + Math.cos(a) * r]; }), true); x.fillStyle = '#4f8de6'; x.fill();
  x.strokeStyle = '#eef4ff'; x.lineWidth = Math.max(2, W * 0.004);
  for (const k of [-0.66, -0.33, 0, 0.33, 0.66]) { const s = sc + k * r, half = Math.sqrt(1 - k * k) * r; path([[s, zc - half], [s, zc + half]]); x.stroke(); }   // parallels
  for (const k of [0.25, 0.6, 0.9]) { path(circ(r, r * k)); x.stroke(); }   // meridians
  path([[sc - r, zc], [sc + r, zc]]); x.stroke();
  path(circ(r, r)); x.lineWidth = Math.max(3, W * 0.006); x.stroke();
}

// fuselage livery. uv: u = 0 top, 0.25 right side, 0.5 belly, 0.75 left side; v = 0 tail → 1 nose
function livery(spec) {
  const key = 'liv:' + spec.id;
  if (texCache.has(key)) return texCache.get(key);
  const g = spec.geo, f = g.fus, c = g.col, win = f.win;
  const L = f.L, circ = Math.PI * f.D * ((f.sx || 1) + (f.sy || 1)) / 2;
  const W = 2048, H = win === 'airliner' ? 2048 : 1024;
  const K = paintKit(W, H, c.body), x = K.x, rnd = rng(spec.id);
  const U = u => u * W, V = v => (1 - v) * H;
  const mU = m => m / circ * W, mV = m => m / L * H;   // metres → px around / along the body
  const lwV = Math.max(1.4, mU(0.012)), lwH = Math.max(1.4, mV(0.012));   // seam width in each direction (~1 cm)
  const dark = '#1d2731';
  const noseZ = f.z - L / 2, vAt = z => 1 - (z - noseZ) / L;
  const frames = (pitch, a = 0.07, d = 40, rv = true) => { // circumferential skin joints with a rivet row each side
    const nf = Math.floor(L / pitch);
    for (let i = 1; i < nf; i++) {
      const y = V(i / nf); K.seam(0, y, W, y, a, d, lwH);
      if (rv) { K.rivets(0, y - lwH * 2.5, W, y - lwH * 2.5, mU(0.05), a * 0.9); K.rivets(0, y + lwH * 2.5, W, y + lwH * 2.5, mU(0.05), a * 0.9); }
    }
  };
  const stringers = (us, a = 0.06, d = 35) => { for (const u of us) { K.seam(U(u), 0, U(u), H, a, d, lwV); K.rivets(U(u) + lwV * 3, 0, U(u) + lwV * 3, H, mV(0.05), a * 0.8); } };

  K.mottle(rnd, spec.mil ? 70 : 30, spec.mil ? 0.035 : 0.012);
  const united = c.scheme === 'united';
  if (united) {
    // blue belly: its edge runs along the lower body, dips to the chin at the nose and sweeps up into the tail
    const ub = v => v > 0.9 ? 0.355 + 0.145 * smooth01((v - 0.9) / 0.1) ** 0.8 : v < 0.22 ? 0.355 - 0.075 * smooth01((0.22 - v) / 0.22) : 0.355;
    x.fillStyle = c.belly;
    for (const side of [1, -1]) {
      x.beginPath();
      for (let i = 0; i <= 200; i++) { const v = i / 200, u = side > 0 ? ub(v) : 1 - ub(v); i ? x.lineTo(U(u), V(v)) : x.moveTo(U(u), V(v)); }
      x.lineTo(U(0.5), V(1)); x.lineTo(U(0.5), V(0)); x.closePath(); x.fill();
    }
  } else if (c.belly && c.belly !== c.body) { x.fillStyle = c.belly; x.fillRect(U(0.37), 0, U(0.26), H); }

  if (win === 'airliner') {
    // where the wing root sits along the body (same formula as buildAircraft)
    const wg = g.wing, lam = wg.taper, cr = 2 * spec.S / (spec.span * (1 + lam));
    const yMac = (spec.span / 6) * (1 + 2 * lam) / (1 + lam), mac = (2 / 3) * cr * (1 + lam + lam * lam) / (1 + lam);
    const rootLE = -(yMac * Math.tan(wg.sweep * D2R) + 0.25 * mac), vWing = vAt(rootLE + cr * 0.4);
    const wide = L > 50, vL1 = 1 - f.nose - 1.6 / L, vRear = 0.15;
    const doors = wide ? [vL1, (vL1 + vWing) / 2 + 0.03, vWing - 0.07, (vWing - 0.07 + vRear) / 2, vRear] : [vL1, vRear];
    const exits = wide ? [] : [vWing + 0.5 / L, vWing - 0.5 / L];   // narrow-body over-wing exits
    // cheat line under the windows, and the belly paint edge
    if (!united) {
      x.fillStyle = c.accent;
      for (const u of [0.262, 0.708]) x.fillRect(U(u), V(0.93), U(0.03), V(0.06) - V(0.93));
      x.fillStyle = 'rgba(255,255,255,0.9)';
      for (const u of [0.259, 0.738]) x.fillRect(U(u), V(0.93), U(0.003), V(0.06) - V(0.93));
    }
    // passenger windows with a light surround, set into the skin (the 787's are much taller)
    const rows = f.decks === 2 ? [0.225, 0.155] : [0.222];
    const vEnd = vL1 - 1.1 / L, vStart = vRear + 1.2 / L, span = vEnd - vStart, n = Math.floor(L * span / 0.53);
    const ww = mV(f.bigWin ? 0.28 : 0.25), wh = mU(f.bigWin ? 0.47 : 0.36);
    for (const r of rows) for (const side of [r, 1 - r]) for (let i = 0; i <= n; i++) {
      const v = vStart + span * i / n;
      if (doors.some(d => Math.abs(v - d) < 0.75 / L) || exits.some(d => Math.abs(v - d) < 0.35 / L)) continue;
      const cx = U(side), cy = V(v);
      x.fillStyle = '#b4bbc2'; x.beginPath(); x.roundRect(cx - wh / 2 - 3, cy - ww / 2 - 2, wh + 6, ww + 4, Math.min(ww / 2 + 2, 8)); x.fill();
      x.fillStyle = dark; x.beginPath(); x.roundRect(cx - wh / 2, cy - ww / 2, wh, ww, Math.min(ww / 2, 6)); x.fill();
      K.recess(p => p.roundRect(cx - wh / 2, cy - ww / 2, wh, ww, Math.min(ww / 2, 6)), 60);
    }
    // passenger doors: outline, small window, handle; on both decks for a double-decker
    const door = (u, v, wM, hM, glass = true) => {
      const w = mU(hM), h = mV(wM), x0 = U(u) - w / 2, y0 = V(v) - h / 2;
      K.box(x0, y0, w, h, Math.min(w, h) * 0.18, 0.4, 85, Math.max(2, lwV));
      if (glass) { x.fillStyle = dark; x.beginPath(); x.roundRect(U(u) + (u < 0.5 ? -1 : 1) * mU(0.48) - mU(0.11), V(v) - mV(0.11), mU(0.22), mV(0.22), 4); x.fill(); }
      x.fillStyle = 'rgba(40,40,40,0.5)'; x.fillRect(U(u) + (u < 0.5 ? 1 : -1) * mU(0.25), V(v) + h * 0.2, mU(0.15), Math.max(2, mV(0.05)));
    };
    for (const v of doors) for (const r of rows) { door(r + 0.012, v, 0.95, 1.9); door(1 - r - 0.012, v, 0.95, 1.9); }
    for (const v of exits) { door(0.232, v, 0.55, 1.0, false); door(0.768, v, 0.55, 1.0, false); }
    // cargo doors, right side low (forward and aft of the wing)
    for (const v of [vWing + 0.11, vWing - 0.2]) { const w = mU(1.25), h = mV(wide ? 2.7 : 1.3); K.box(U(0.375) - w / 2, V(v) - h / 2, w, h, 6, 0.32, 85, Math.max(2, lwV)); }
    // upper-deck windows along a 747-style hump
    if (f.hump) {
      const nu = Math.floor(L * (f.hump.len - f.nose - 0.03) / 0.53);
      for (const side of [0.12, 0.88]) for (let i = 1; i < nu; i++) {
        const v = 1 - f.nose - 0.02 - (f.hump.len - f.nose - 0.05) * i / nu, cx = U(side), cy = V(v);
        x.fillStyle = dark; x.beginPath(); x.roundRect(cx - wh / 2, cy - ww / 2, wh, ww, Math.min(ww / 2, 6)); x.fill();
        K.recess(p => p.roundRect(cx - wh / 2, cy - ww / 2, wh, ww, Math.min(ww / 2, 6)), 60);
      }
    }
    // structure: frames and stringer lines
    frames(0.53 * 2, 0.05, 30);
    stringers([0.1, 0.17, 0.3, 0.42, 0.58, 0.7, 0.83, 0.9], 0.045, 30);
    // radome joint and slightly different radome paint, static ports and probes plates by the nose
    const vR = 1 - f.nose * 0.42;
    x.fillStyle = 'rgba(120,130,140,0.07)'; x.fillRect(0, 0, W, V(vR));
    K.seam(0, V(vR), W, V(vR), 0.25, 80, lwH * 1.5);
    for (const u of [0.26, 0.74]) { const cx = U(u), cy = V(1 - f.nose - 0.012); K.box(cx - mU(0.2), cy - mV(0.15), mU(0.4), mV(0.3), 3, 0.25, 60, 1.5); x.fillStyle = 'rgba(0,0,0,0.5)'; x.beginPath(); x.arc(cx, cy, Math.max(2, mV(0.03)), 0, 7); x.fill(); }
    // nose gear doors on the belly, main-gear bay on the belly at the wing
    K.box(U(0.5) - mU(0.45), V(1 - f.nose - 0.01), mU(0.9), mV(2.6), 4, 0.25, 80, 2);
    K.box(U(0.5) - mU(1.1), V(vWing + 0.03), mU(2.2), mV(3.2), 6, 0.2, 70, 2);
    // airline titles and registration (fictional operator)
    x.fillStyle = c.titleCol || c.accent; x.font = united ? `600 ${Math.round(mU(0.95))}px "Barlow", "IBM Plex Sans", sans-serif` : `800 ${Math.round(mU(0.55))}px Barlow, "IBM Plex Sans", sans-serif`;
    for (const u of [0.175, 0.825]) {
      x.save(); x.translate(U(united ? (u < 0.5 ? 0.165 : 0.835) : u), V(vL1 - (united ? 0.15 : 0.12))); x.rotate(u < 0.5 ? -Math.PI / 2 : Math.PI / 2); x.scale(mV(1) / mU(1), 1);
      x.textAlign = 'center'; x.textBaseline = 'middle';
      if (united) { x.letterSpacing = Math.round(mU(0.22)) + 'px'; }
      x.fillText(c.titles || 'SKYLINE', 0, 0); x.restore();
    }
    x.fillStyle = '#2b3440'; x.font = `700 ${Math.round(mU(0.34))}px Barlow, sans-serif`;
    const reg = 'N' + (spec.id.replace(/[^0-9]/g, '') || '1') + 'FS';
    for (const u of [0.31, 0.69]) { x.save(); x.translate(U(u), V(0.09)); x.rotate(u < 0.5 ? -Math.PI / 2 : Math.PI / 2); x.scale(mV(1) / mU(1), 1); x.textAlign = 'center'; x.fillText(reg, 0, 0); x.restore(); }
    // painted tail cone in the fin colour
    x.fillStyle = c.tail; x.fillRect(0, V(0.07), W, V(0) - V(0.07));
    // exhaust grime aft of the wing root, along the lower body
    const gg = x.createLinearGradient(0, V(vWing - 0.05), 0, V(0.1)); gg.addColorStop(0, 'rgba(70,65,60,0.08)'); gg.addColorStop(1, 'rgba(70,65,60,0)');
    x.fillStyle = gg; x.fillRect(U(0.3), V(vWing - 0.05), U(0.4), V(0.1) - V(vWing - 0.05));
  } else if (win === 'ga') {
    // cheat lines: a broad accent stripe under the windows and a thin pinstripe, both sides
    for (const [u0, u1] of [[0.3, 0.335], [0.665, 0.7]]) { x.fillStyle = c.accent; x.fillRect(U(u0), V(0.98), U(u1 - u0), V(0.02) - V(0.98)); }
    for (const [u0, u1] of [[0.345, 0.352], [0.648, 0.655]]) { x.fillStyle = '#c9a24a'; x.fillRect(U(u0), V(0.9), U(u1 - u0), V(0.05) - V(0.9)); }
    // windows are real glass now (see glazing()); doors with handles, oil-door and cowling seams, baggage door
    for (const u of [0.165, 0.685]) { K.box(U(u), V(0.71), U(0.15), V(0.555) - V(0.71), 10, 0.35, 90, 3); x.fillStyle = 'rgba(30,30,30,0.6)'; x.fillRect(U(u + (u < 0.5 ? 0.11 : 0.02)), V(0.6), U(0.02), 6); }
    for (const u of [0.2, 0.75]) K.box(U(u), V(0.42), U(0.08), V(0.33) - V(0.42), 6, 0.3, 80, 2);
    K.seam(0, V(0.83), W, V(0.83), 0.22, 70, 2); K.seam(0, V(0.92), W, V(0.92), 0.15, 50, 2);
    K.box(U(0.04), V(0.9), U(0.08), V(0.85) - V(0.9), 5, 0.25, 60, 2); // oil door
    frames(0.45, 0.05, 30); stringers([0.12, 0.38, 0.62, 0.88], 0.04, 25);
    x.fillStyle = c.accent; x.font = `700 ${Math.round(H * 0.05)}px Barlow, sans-serif`;
    for (const [u, rot] of [[0.255, -Math.PI / 2], [0.745, Math.PI / 2]]) { x.save(); x.translate(U(u), V(0.25)); x.rotate(rot); x.textAlign = 'center'; x.fillText('N172FS', 0, 0); x.restore(); }
  } else if (win === 'biz') {
    x.fillStyle = c.accent;
    for (const u of [0.29, 0.69]) x.fillRect(U(u), 0, U(0.022), H);
    x.fillStyle = dark;
    const n = 5, v0 = 0.45, v1 = 0.78;
    for (const u of [0.21, 0.79]) for (let i = 0; i < n; i++) {
      const v = v0 + (v1 - v0) * (i + 0.5) / n, rx = Math.max(5, mU(0.24)), ry = (v1 - v0) / n * H * 0.32;
      x.fillStyle = '#b4bbc2'; x.beginPath(); x.ellipse(U(u), V(v), rx + 3, ry + 3, 0, 0, 7); x.fill();
      x.fillStyle = dark; x.beginPath(); x.ellipse(U(u), V(v), rx, ry, 0, 0, 7); x.fill();
      K.recess(p => p.ellipse(U(u), V(v), rx, ry, 0, 0, 7), 60);
    }
    K.box(U(0.73), V(0.86), U(0.12), V(0.8) - V(0.86), 8, 0.35, 90, 3);   // airstair door, left side
    frames(0.6, 0.05, 30); stringers([0.12, 0.38, 0.62, 0.88], 0.04, 25);
  } else if (win === 'mil') {
    frames(0.8, 0.09, 45); stringers([0.08, 0.2, 0.33, 0.45, 0.55, 0.67, 0.8, 0.92], 0.07, 35);
    K.box(U(0.2), V(0.88), mU(0.9), mV(1.8), 5, 0.4, 90, 2); K.box(U(0.8) - mU(0.9), V(0.88), mU(0.9), mV(1.8), 5, 0.4, 90, 2);
    x.fillStyle = 'rgba(20,20,20,0.55)'; x.font = `700 ${Math.round(mU(0.45))}px "IBM Plex Mono", monospace`;
    const num = String(10 + Math.floor(rnd() * 89)) + String(Math.floor(rnd() * 900) + 100);
    for (const u of [0.2, 0.8]) { x.save(); x.translate(U(u), V(0.25)); x.rotate(u < 0.5 ? -Math.PI / 2 : Math.PI / 2); x.scale(mV(1) / mU(1), 1); x.textAlign = 'center'; x.fillText(num, 0, 0); x.restore(); }
  } else {
    // fighter: an irregular panel layout, slightly different shades of grey panel to panel, rivet rows
    let v = 0;
    while (v < 1) {
      const dv = (0.6 + rnd() * 0.9) / L, v1 = Math.min(1, v + dv);
      const cuts = [0]; let u = 0;
      while (u < 1) { u += 0.07 + rnd() * 0.12; cuts.push(Math.min(1, u)); }
      for (let i = 0; i < cuts.length - 1; i++) {
        x.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${0.015 + rnd() * 0.03})` : `rgba(0,0,0,${0.015 + rnd() * 0.03})`;
        x.fillRect(U(cuts[i]), V(v1), U(cuts[i + 1] - cuts[i]), V(v) - V(v1));
        K.seam(U(cuts[i]), V(v1), U(cuts[i]), V(v), 0.14, 60, lwV);
        K.rivets(U(cuts[i]) + lwV * 3, V(v1), U(cuts[i]) + lwV * 3, V(v), mV(0.06), 0.07);
      }
      K.seam(0, V(v1), W, V(v1), 0.15, 60, lwH);
      K.rivets(0, V(v1) + lwH * 3, W, V(v1) + lwH * 3, mU(0.06), 0.07);
      v = v1;
    }
    // quick-release access panels with their fastener corners
    for (let i = 0; i < 26; i++) {
      const u = 0.05 + rnd() * 0.9, vv = 0.1 + rnd() * 0.75, w = mU(0.2 + rnd() * 0.35), h = mV(0.2 + rnd() * 0.45);
      K.box(U(u) - w / 2, V(vv) - h / 2, w, h, 3, 0.2, 70, Math.max(1.4, lwV * 0.8));
      x.fillStyle = 'rgba(0,0,0,0.25)'; for (const [a, b2] of [[0, 0], [1, 0], [0, 1], [1, 1]]) x.fillRect(U(u) - w / 2 + a * (w - 4) + 1, V(vv) - h / 2 + b2 * (h - 4) + 1, 2.4, 2.4);
    }
    // anti-glare panel ahead of the canopy, and walkway lines along the spine
    const cz = g.canopy ? g.canopy.z - g.canopy.len / 2 : noseZ + L * 0.2, vC = vAt(cz);
    x.fillStyle = 'rgba(25,28,32,0.55)';
    x.fillRect(0, V(Math.min(0.99, vC + 0.07)), U(0.05), V(vC) - V(Math.min(0.99, vC + 0.07))); x.fillRect(U(0.95), V(Math.min(0.99, vC + 0.07)), U(0.05), V(vC) - V(Math.min(0.99, vC + 0.07)));
    x.fillStyle = 'rgba(30,30,30,0.25)';
    for (const u of [0.03, 0.97]) x.fillRect(U(u) - 1, V(vC - 0.03), 2.5, V(0.35) - V(vC - 0.03));
    // modex number on the nose, rescue arrow and warning triangle under the canopy
    const num = String(100 + Math.floor(rnd() * 800));
    x.fillStyle = 'rgba(40,44,48,0.8)'; x.font = `700 ${Math.round(mU(0.32))}px "IBM Plex Mono", monospace`;
    for (const u of [0.19, 0.81]) { x.save(); x.translate(U(u), V(Math.min(0.95, vC + 0.1))); x.rotate(u < 0.5 ? -Math.PI / 2 : Math.PI / 2); x.scale(mV(1) / mU(1), 1); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(num, 0, 0); x.restore(); }
    for (const u of [0.13, 0.87]) {
      // drawn in metres: the map has many more pixels per metre around the body than along it
      const cx = U(u), cy = V(vC - 0.02), su = mU(0.09), sv = mV(0.09), up = u < 0.5 ? -1 : 1;   // apex points up the side
      const tri = (k, col) => { x.fillStyle = col; x.beginPath(); x.moveTo(cx + up * su * k, cy); x.lineTo(cx - up * su * 0.6 * k, cy + sv * 0.9 * k); x.lineTo(cx - up * su * 0.6 * k, cy - sv * 0.9 * k); x.fill(); };
      tri(1, '#c8322a'); tri(0.55, '#e6c23a');
    }
    if (c.accent) { x.fillStyle = c.accent; x.globalAlpha = 0.35; x.fillRect(0, V(0.99), W, V(0.94) - V(0.99)); x.globalAlpha = 1; }
  }
  if (f.shape === 'spinner' || spec.id === 'p51') { x.fillStyle = c.accent; x.fillRect(0, 0, W, V(0.92)); }
  // soft grime along the belly
  const gg = x.createLinearGradient(U(0.4), 0, U(0.5), 0); gg.addColorStop(0, 'rgba(60,55,50,0)'); gg.addColorStop(1, 'rgba(60,55,50,0.08)');
  x.fillStyle = gg; x.fillRect(U(0.4), 0, U(0.1), H); x.save(); x.translate(U(1), 0); x.scale(-1, 1); x.fillRect(U(0.4), 0, U(0.1), H); x.restore();
  const T = K.done();
  // roughness map: window glass (the dark paint) is mirror-smooth, paint is semi-gloss
  const rc = document.createElement('canvas'); rc.width = W / 4; rc.height = H / 4; const rx = rc.getContext('2d');
  rx.drawImage(K.cv, 0, 0, rc.width, rc.height);
  const id = rx.getImageData(0, 0, rc.width, rc.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const glass = Math.abs(d[i] - 29) + Math.abs(d[i + 1] - 39) + Math.abs(d[i + 2] - 49) < 40;
    const v = glass ? 10 : 95 + (spec.mil ? 40 : 0); d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
  }
  rx.putImageData(id, 0, 0);
  T.map.rough = new THREE.CanvasTexture(rc); T.map.bump = T.bump;
  texCache.set(key, T.map);
  return T.map;
}

// wings and tail surfaces. uv: u = span (root → tip), v = chord (leading → trailing edge); canvas y runs trailing → leading
function surfaceTex(spec, base, kind, spanM) {
  const key = kind + ':' + spec.id;
  if (texCache.has(key)) return texCache.get(key);
  const f = spec.geo.fus, air = f.win === 'airliner', jet = spec.mil && !f.win, ga = f.win === 'ga';
  const W = 1024, H = 256, K = paintKit(W, H, base), x = K.x, rnd = rng(spec.id + kind);
  const X = u => u * W, Y = v => (1 - v) * H;
  K.mottle(rnd, jet ? 40 : 20, jet ? 0.035 : 0.015);
  const fin = kind === 'fin', le = 0.12, rs = kind === 'wing' ? 0.66 : 0.62, hinge = kind === 'wing' ? 0.74 : 0.7;
  if (air && kind === 'wing') { // bare-metal leading-edge slats, with a seam between each
    x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(0, Y(le), W, Y(0) - Y(le));
    for (let i = 1; i < 7; i++) K.seam(X(0.1 + i * 0.13), Y(0), X(0.1 + i * 0.13), Y(le), 0.25, 80, 2);
  }
  for (const v of [le, 0.2, rs, hinge]) K.seam(0, Y(v), W, Y(v), v === hinge || v === le ? 0.22 : 0.1, v === hinge ? 90 : 50, 1.6);
  for (const v of [0.2, rs]) { K.rivets(0, Y(v) - 4, W, Y(v) - 4, 5, 0.07); K.rivets(0, Y(v) + 4, W, Y(v) + 4, 5, 0.07); }
  // ribs: chordwise rivet lines every ~0.5–0.8 m
  const nr = Math.max(4, Math.round(spanM / (air ? 0.8 : ga ? 0.4 : 0.6)));
  for (let i = 1; i < nr; i++) { const px = X(i / nr); K.rivets(px, Y(le), px, Y(hinge), 4, ga ? 0.1 : 0.06); if (i % (air ? 3 : 2) === 0) K.seam(px, Y(0.2), px, Y(rs), 0.08, 40, 1.8); }
  if (jet) for (let i = 0; i < 10; i++) { // access panels
    const u = 0.08 + rnd() * 0.8, v = 0.25 + rnd() * 0.3, w = 20 + rnd() * 50, h = 12 + rnd() * 25;
    K.box(X(u) - w / 2, Y(v) - h / 2, w, h, 3, 0.22, 70, 1.6);
  }
  if (air && kind === 'wing') { // fuel-tank access panels along the lower skin, and fuel cap
    for (let i = 0; i < 9; i++) { const u = 0.12 + i * 0.085; K.x.lineWidth = 1; K.box(X(u) - 10, Y(0.42) - 7, 20, 14, 7, 0.22, 70, 1.6); }
    x.fillStyle = 'rgba(0,0,0,0.3)'; x.beginPath(); x.arc(X(0.72), Y(0.35), 5, 0, 7); x.fill();
  }
  if (fin && jet) { // a small serial number on the fin
    x.fillStyle = 'rgba(30,30,30,0.6)'; x.font = '700 22px "IBM Plex Mono", monospace';
    x.save(); x.translate(X(0.35), Y(0.45)); x.rotate(-Math.PI / 2); x.textAlign = 'center'; x.fillText('AF ' + String(80 + Math.floor(rnd() * 19)) + '-' + String(100 + Math.floor(rnd() * 899)), 0, 0); x.restore();
  }
  if (fin && spec.geo.col.scheme === 'united') finGlobe(x, W, H, spec.geo.vt);
  // trailing-edge grime streaks
  for (let i = 0; i < 30; i++) { const px = rnd() * W; x.fillStyle = `rgba(40,38,35,${0.02 + rnd() * 0.04})`; x.fillRect(px, Y(1), 2 + rnd() * 6, Y(hinge) - Y(1)); }
  const T = K.done();
  texCache.set(key, T);
  return T;
}

// engine cowl (lathe uv: u around, v from the inlet (0) to the nozzle (1)): cowl joints, the thrust-reverser
// sleeve line, the fan-cowl split with its latches
function nacelleTex(spec, base) {
  const key = 'nac:' + spec.id;
  if (texCache.has(key)) return texCache.get(key);
  const W = 512, H = 256, K = paintKit(W, H, base), x = K.x, rnd = rng(spec.id + 'nac'), Y = v => (1 - v) * H;
  K.mottle(rnd, 14, 0.015);
  for (const v of [0.12, 0.3, 0.62]) K.seam(0, Y(v), W, Y(v), v === 0.62 ? 0.3 : 0.2, 80, 2);
  for (const u of [0.25, 0.75]) { K.seam(u * W, Y(0.3), u * W, Y(0.62), 0.22, 80, 2); for (let i = 0; i < 4; i++) { const yy = Y(0.36 + i * 0.07); x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(u * W - 7, yy - 2, 14, 4); } }
  for (const v of [0.3, 0.62]) K.rivets(0, Y(v) + 5, W, Y(v) + 5, 6, 0.08);
  const gg = x.createLinearGradient(0, Y(0.75), 0, Y(1)); gg.addColorStop(0, 'rgba(60,55,50,0)'); gg.addColorStop(1, 'rgba(60,55,50,0.18)');
  x.fillStyle = gg; x.fillRect(0, Y(1), W, Y(0.75) - Y(1));
  const T = K.done(); texCache.set(key, T); return T;
}

// Control-surface wedge: span along +X, chord along +Z from the hinge, thickness t0 (half) at the hinge to 0 at the trailing edge.
// uvr = [u at x=0, u at x=len, v at the hinge, v at the trailing edge] places it on its parent surface's texture.
function wedgeGeo(len, t0, dep, uvr = [0, 1, 0.7, 1]) {
  const P = [[0, t0, 0], [0, -t0, 0], [0, 0, dep]];
  const v = [], uv = [], add3 = (a, b, c) => { for (const p of [a, b, c]) { v.push(...p); uv.push(uvr[0] + (uvr[1] - uvr[0]) * p[0] / len, p[2] > dep * 0.5 ? uvr[3] : uvr[2]); } }, at = (p, x) => [x, p[1], p[2]];
  add3(at(P[0], 0), at(P[2], 0), at(P[2], len)); add3(at(P[0], 0), at(P[2], len), at(P[0], len));
  add3(at(P[1], 0), at(P[1], len), at(P[2], len)); add3(at(P[1], 0), at(P[2], len), at(P[2], 0));
  add3(at(P[0], 0), at(P[0], len), at(P[1], len)); add3(at(P[0], 0), at(P[1], len), at(P[1], 0));
  add3(at(P[0], 0), at(P[1], 0), at(P[2], 0)); add3(at(P[0], len), at(P[2], len), at(P[1], len));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  return g;
}
// Faired intake duct: rounded-rectangle section, full size at the mouth (-Z), blending away toward the rear.
function duct(hw, hh, L) {
  const NZ = 16, NA = 32, pos = [], idx = [];
  for (let j = 0; j <= NZ; j++) {
    const t = j / NZ, z = -L / 2 + t * L, k = t < 0.15 ? 0.92 + 0.08 * Math.sin(t / 0.15 * Math.PI / 2) : 1 - 0.75 * ((t - 0.15) / 0.85) ** 1.6;
    for (let i = 0; i <= NA; i++) { const a = i / NA * Math.PI * 2, s = Math.sin(a), c = Math.cos(a); pos.push(hw * k * Math.sign(s) * Math.abs(s) ** 0.6, hh * k * Math.sign(c) * Math.abs(c) ** 0.6, z); }
  }
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const dsCache = new WeakMap();
function dsMat(m) { let d = dsCache.get(m); if (!d) { d = m.clone(); d.side = THREE.DoubleSide; dsCache.set(m, d); } return d; }
const mats = {};
function mat(key, make) { return mats[key] || (mats[key] = make()); }
export function std(color, rough = 0.5, metal = 0.2) { return mat('s' + color + rough + metal, () => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })); }

export function buildAircraft(spec, opts = {}) {
  const g = spec.geo, f = g.fus, w = g.wing;
  const root = new THREE.Group();
  const col = opts.enemy ? { body: '#7f8a75', tail: '#7f8a75', accent: '#a33a2c', belly: '#9aa38f' } : g.col;
  const sx = f.sx || 1, sy = f.sy || 1, R = f.D / 2;
  const metal = col.metal ? 0.75 : 0.25, rough = col.metal ? 0.3 : 0.45;
  const liv = opts.enemy ? null : livery(spec);
  const bodyMat = new THREE.MeshStandardMaterial({ map: liv, roughnessMap: liv ? liv.rough : null, bumpMap: liv ? liv.bump : null, bumpScale: 1, color: opts.enemy ? col.body : 0xffffff, roughness: liv ? (col.metal ? 0.8 : 1) : rough, metalness: metal });
  const skinCol = spec.mil || col.metal ? col.body : '#c4c8cc';
  const skin = new THREE.MeshStandardMaterial({ color: skinCol, roughness: rough, metalness: metal });
  const tailM = new THREE.MeshStandardMaterial({ color: col.tail, roughness: rough, metalness: metal });
  // painted, panel-lined surfaces for the wing, the tailplane and the fin (plain colour for enemies)
  const surfM = (kind, base, spanM) => {
    if (opts.enemy) return kind === 'fin' ? tailM : skin;
    const T = surfaceTex(spec, base, kind, spanM);
    return new THREE.MeshStandardMaterial({ map: T.map, bumpMap: T.bump, bumpScale: 1, roughness: rough, metalness: metal });
  };
  const darkM = std('#22262a', 0.6, 0.3), metalM = std('#7d7f82', 0.35, 0.8), tireM = std('#141414', 0.9, 0);
  const chromeM = std('#cfd3d8', 0.18, 1.0), titanM = std('#3b3f45', 0.35, 0.85), lipM = std('#d9dde2', 0.22, 0.9), hubM = std('#9a9ea4', 0.3, 0.8);
  const nacM = skin.clone(); nacM.side = THREE.DoubleSide;
  if (!opts.enemy && g.eng.kind !== 'int') { const T = nacelleTex(spec, col.nacelle || skinCol); nacM.map = T.map; nacM.bumpMap = T.bump; nacM.bumpScale = 1; nacM.color.set(0xffffff); }
  const ductM = new THREE.MeshStandardMaterial({ color: '#2a2e33', roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide });
  const parts = { props: [], fans: [], surf: {}, flaps: [], gear: null, ab: [], lights: [], stores: [], spoilers: [], mats: [] };
  const airliner = f.win === 'airliner', bizjet = f.win === 'biz';

  // fuselage
  let fg, jex = null;
  if (f.intake && g.eng.kind === 'int') { // size the jet's tail around its actual nozzles
    const e = g.eng, rw = e.r * (e.flat ? 1.25 : 1), rh = e.r * (e.flat ? 0.65 : 1);
    jex = { wEnd: ((e.n > 1 ? e.spread || 0 : 0) + rw) / (R * sx) + 0.05, hEnd: rh / (R * sy) + 0.05 };
  }
  if (f.shape === 'round' || f.shape === 'blunt' || f.win === 'ga' || jex) fg = loftFuselage(f, R, sx, sy, jex);
  else {
    const N = 110, pts = [];
    for (let j = 0; j <= N; j++) { const t = j / N; pts.push(new THREE.Vector2(Math.max(0.001, R * fuselageRadius(t, f)), -f.L / 2 + t * f.L)); }
    fg = new THREE.LatheGeometry(pts, 64);
    fg.rotateX(-Math.PI / 2);
    const p = fg.attributes.position, tailStart = f.L * f.tail;
    for (let i = 0; i < p.count; i++) { const zz = p.getZ(i), d = zz - (f.L / 2 - tailStart); if (d > 0 && f.up) { const s = d / tailStart; p.setY(i, p.getY(i) + f.up * R * s * s); } }
    fg.scale(sx, sy, 1); fg.computeVertexNormals();
  }
  const fus = new THREE.Mesh(fg, bodyMat); fus.position.z = f.z; fus.castShadow = fus.receiveShadow = true; root.add(fus); parts.fus = fus;
  if (jex) bodyMat.side = THREE.DoubleSide;   // the open tail and the cockpit opening show the inside of the skin
  if (jex) { // the jet body is open at the back around the nozzles: close it with a dark engine-bay face
    const sc = section(f, 1, jex), cap = new THREE.Mesh(superShape(sc.w * R * sx * 0.97, (sc.top - sc.bot) / 2 * R * sy * 0.97, sc.n), darkM);
    cap.position.set(0, (sc.top + sc.bot) / 2 * R * sy, f.z + f.L / 2 - 0.35); root.add(cap);
  }
  const noseZ = f.z - f.L / 2, tailZ = f.z + f.L / 2;
  if (f.win === 'ga') { // cowling face with air inlets behind the spinner
    const sc = section(f, 0), cf = new THREE.Mesh(new THREE.CircleGeometry(1, 32), skin);
    cf.scale.set(sc.w * R * sx, (sc.top - sc.bot) / 2 * R * sy, 1); cf.position.set(0, (sc.top + sc.bot) / 2 * R * sy, noseZ + 0.01); cf.rotation.y = Math.PI; root.add(cf);
    for (const s of [1, -1]) { const inl = new THREE.Mesh(new THREE.CircleGeometry(0.09, 16), darkM); inl.scale.set(1.3, 0.8, 1); inl.position.set(s * 0.22, (sc.top + sc.bot) / 2 * R * sy + 0.12, noseZ - 0.005); inl.rotation.y = Math.PI; root.add(inl); }
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.25, 8), metalM); ex.position.set(0.18, -R * sy * 0.82, noseZ + 0.75); root.add(ex);
  }
  const glz = glazing(spec);
  if (glz.panes) {
    // flight-deck windows: glass panes that follow the nose, set in a dark seal / mask; the skin between the panes
    // is the frame (the cockpit's inner shell is cut from the same regions)
    const glassM = new THREE.MeshStandardMaterial({ color: '#0e161e', roughness: 0.05, metalness: 0.85, envMapIntensity: 1.5, side: THREE.DoubleSide });
    const maskM = new THREE.MeshStandardMaterial({ color: glz.maskCol || '#08090b', roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
    const ws = new THREE.Group(); root.add(ws); parts.canopy = ws;   // hidden in the cockpit view, like a canopy
    for (const s of [1, -1]) {
      const add = (geo, m) => { const o = new THREE.Mesh(geo, m); if (s < 0) o.scale.x = -1; o.position.z = f.z; ws.add(o); };
      for (const p of glz.mask || []) add(skinPatch(f, R, sx, sy, p.ph0, p.ph1, p.t0, p.t1, 0.01), maskM);
      for (const p of glz.panes) add(skinPatch(f, R, sx, sy, p.ph0, p.ph1, p.t0, p.t1, 0.02), glassM);
    }
    if (glz.eye) g.eye = glz.eye.slice();
  }
  if (f.scoop) { // P-51 belly radiator scoop: faired duct with a dark mouth
    const s = new THREE.Mesh(duct(0.36, 0.3, 2.8), skin); s.position.set(0, -R * sy - 0.08, f.z + 0.7); root.add(s);
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(1, 24), darkM); mouth.scale.set(0.3, 0.24, 1); mouth.rotation.y = Math.PI; mouth.position.set(0, -R * sy - 0.1, f.z + 0.7 - 1.38); root.add(mouth);
  }
  if (f.gun) { const gn = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.2, 8), darkM); gn.rotation.x = Math.PI / 2; gn.position.set(0, -0.2, noseZ - 0.3); root.add(gn); }

  // wing
  const lam = w.taper, cr = 2 * spec.S / (spec.span * (1 + lam)), ct = cr * lam, semi = spec.span / 2;
  const yMac = (spec.span / 6) * (1 + 2 * lam) / (1 + lam), mac = (2 / 3) * cr * (1 + lam + lam * lam) / (1 + lam);
  const rootLE = -(yMac * Math.tan(w.sweep * D2R) + 0.25 * mac);
  // raked wingtips (777, 787): the outer few metres swept back harder; flex: the wing bends up toward the tip
  const rk = w.raked ? semi * 0.075 : 0, semiB = semi - rk, rkSw = Math.min(68, w.sweep + 24), tipC = ct * 0.3;
  const flex = w.flex || 0, flexY = s => flex * (Math.abs(s) / semi) ** 2;
  const leLin = s => rootLE + s * Math.tan(w.sweep * D2R), chLin = s => cr + (ct - cr) * s / semi;
  const leAt = s => s <= semiB ? leLin(s) : leLin(semiB) + (s - semiB) * Math.tan(rkSw * D2R);
  const chordAt = s => s <= semiB ? chLin(s) : chLin(semiB) + (tipC - chLin(semiB)) * (s - semiB) / rk;
  const wyAt = s => w.y + s * Math.tan(w.dih * D2R) + flexY(s);
  let wingG = panel(cr, rk ? chLin(semiB) : ct, semiB, w.sweep, w.dih, w.th);
  if (rk) wingG = mergeGeometries([wingG, panel(chLin(semiB), tipC, rk, rkSw, w.dih, w.th * 0.9).translate(semiB, semiB * Math.tan(w.dih * D2R), semiB * Math.tan(w.sweep * D2R))]);
  wingG = both(wingG);
  if (flex) { const p = wingG.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + flexY(p.getX(i))); wingG.computeVertexNormals(); }
  const wingM = surfM('wing', skinCol, semi);
  const wing = new THREE.Mesh(wingG, wingM); wing.position.set(0, w.y, rootLE); root.add(wing);
  if (w.winglet) {
    const wl = panel(ct * 0.9, ct * 0.35, w.winglet, 38, 0, 0.08); wl.rotateZ(Math.PI / 2 - 0.2);
    const r = new THREE.Mesh(wl, tailM); r.position.set(semi - 0.05, wyAt(semi), leAt(semi)); root.add(r);
    const l = new THREE.Mesh(mirrorX(wl), tailM); l.position.set(-semi + 0.05, wyAt(semi), leAt(semi)); root.add(l);
    if (w.splitTip) { // lower blade of the split-tip (737 MAX "AT" winglet)
      const lb = panel(ct * 0.6, ct * 0.25, w.winglet * 0.45, 40, 0, 0.08); lb.rotateZ(-Math.PI / 2 + 0.75);
      const a = new THREE.Mesh(lb, tailM); a.position.set(semi - 0.05, wyAt(semi), leAt(semi) + ct * 0.15); root.add(a);
      const b = new THREE.Mesh(mirrorX(lb), tailM); b.position.set(-semi + 0.05, wyAt(semi), leAt(semi) + ct * 0.15); root.add(b);
    }
  }
  if (airliner) {
    // wing-to-body fairing
    const bf = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), skin);
    bf.scale.set(R * sx * 1.02, R * 0.42, cr * 0.95); bf.position.set(0, w.y - R * 0.12, rootLE + cr * 0.48); root.add(bf);
    // flap-track fairings ("canoes") under the trailing edge
    const canoe = new THREE.SphereGeometry(1, 14, 8);
    for (const fr of [0.2, 0.36, 0.52, 0.68]) for (const s of [1, -1]) {
      const st = semi * fr, ch = chordAt(st), c = new THREE.Mesh(canoe, skin);
      c.scale.set(ch * 0.045, ch * 0.07, ch * 0.32); c.position.set(s * st, wyAt(st) - ch * 0.05, leAt(st) + ch * 0.86); root.add(c);
    }
    // antennas, pitot probes, APU exhaust
    const ant = new THREE.BoxGeometry(0.04, 0.32, 0.38); ant.translate(0, 0.16, 0);
    for (const [zz, up] of [[noseZ + f.L * 0.3, 1], [noseZ + f.L * 0.55, 1], [noseZ + f.L * 0.42, -1]]) { const a = new THREE.Mesh(ant, darkM); a.position.set(0, up * R * sy * 0.99, zz); if (up < 0) a.rotation.z = Math.PI; root.add(a); }
    for (const s of [1, -1]) { const pt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.35, 6), chromeM); pt.rotation.z = Math.PI / 2; pt.position.set(s * R * sx * 0.86, -R * 0.15, noseZ + f.L * 0.035); root.add(pt); }
    const apu = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.11, R * 0.13, 0.4, 16, 1, true), ductM); apu.rotation.x = Math.PI / 2; apu.position.set(0, (f.up || 0) * R * 0.95, tailZ - 0.05); root.add(apu);
  }
  if (w.lex) {
    const ll = 0.22 * f.L, lg = both(panel(ll, 0.3, R * sx + 0.7, 72, 0, 0.02));
    const lex = new THREE.Mesh(lg, wingM); lex.position.set(0, w.y, rootLE - ll * 0.85); root.add(lex);
  }
  if (w.strut) for (const s of [1, -1]) {
    const a = new THREE.Vector3(s * R * 0.8, -R * 0.6, rootLE + cr * 0.4), b = new THREE.Vector3(s * semi * 0.55, wyAt(semi * 0.55) - 0.05, leAt(semi * 0.55) + cr * 0.4);
    const len = a.distanceTo(b), st = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, len, 6), skin);
    st.position.copy(a).add(b).multiplyScalar(0.5); st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); root.add(st);
  }
  // hinged surfaces
  const hinge = (x0, x1, frac, yfn, lefn, cfn, m, side, thk = w.th, uS = semi) => {
    const z0 = lefn(x0) + cfn(x0) * (1 - frac), z1 = lefn(x1) + cfn(x1) * (1 - frac);
    const ax = side > 0 ? x0 : -x1, az = side > 0 ? z0 : z1, bx = side > 0 ? x1 : -x0, bz = side > 0 ? z1 : z0;
    const grp = new THREE.Group(); grp.position.set(ax, yfn((x0 + x1) / 2), az);
    grp.rotation.y = -Math.atan2(bz - az, bx - ax);
    const len = Math.hypot(bx - ax, bz - az), dep = frac * (cfn(x0) + cfn(x1)) / 2;
    // wedge: full section thickness at the hinge tapering to a sharp trailing edge (skins over the wing's own surface)
    const xh = 1 - frac, chd = dep / frac;
    const t0 = Math.max(0.01, 1.08 * 5 * thk * chd * (0.2969 * Math.sqrt(xh) - 0.126 * xh - 0.3516 * xh * xh + 0.2843 * xh ** 3 - 0.1036 * xh ** 4)), hw = len / 2;
    const uvr = side > 0 ? [x0 / uS, x1 / uS, 1 - frac, 1] : [x1 / uS, x0 / uS, 1 - frac, 1];
    const wg = wedgeGeo(len, t0, dep, uvr);
    if (flex && yfn === wy) { // follow the wing's upward bend along the hinge line
      const p = wg.attributes.position, mid = flexY((x0 + x1) / 2);
      for (let i = 0; i < p.count; i++) { const f = p.getX(i) / len, s = side > 0 ? x0 + (x1 - x0) * f : x1 - (x1 - x0) * f; p.setY(i, p.getY(i) + flexY(s) - mid); }
      wg.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(wg, dsMat(m)); grp.add(mesh); root.add(grp); void hw;
    return mesh;
  };
  const wy = s => wyAt(s), ailOut = Math.min(semi * 0.95, semiB - 0.3);
  parts.surf.ailR = hinge(semi * 0.62, ailOut, 0.24, wy, leAt, chordAt, wingM, 1);
  parts.surf.ailL = hinge(semi * 0.62, ailOut, 0.24, wy, leAt, chordAt, wingM, -1);
  if (spec.aero.flapCL > 0) {
    const fx0 = Math.max(R * sx + 0.1, semi * 0.08);
    parts.flaps.push(hinge(fx0, semi * 0.6, 0.28, wy, leAt, chordAt, wingM, 1), hinge(fx0, semi * 0.6, 0.28, wy, leAt, chordAt, wingM, -1));
  }
  // horizontal tail
  const ht = g.ht, hcr = ht.cr, hct = hcr * ht.taper, hs = ht.span / 2;
  const htG = panel(hcr, hct, hs, ht.sweep, ht.dih || 0, 0.09), htM = surfM('tail', skinCol, hs);
  if (ht.allMoving) {
    for (const s of [1, -1]) {
      const pv = new THREE.Group(); pv.position.set(0, ht.y, ht.z + hcr * 0.4);
      const m = new THREE.Mesh(s > 0 ? htG : mirrorX(htG), htM); m.position.z = -hcr * 0.4; pv.add(m); root.add(pv);
      parts.surf[s > 0 ? 'stabR' : 'stabL'] = pv;
    }
  } else {
    const htm = new THREE.Mesh(both(htG), htM); htm.position.set(0, ht.y, ht.z); root.add(htm);
    const hle = s => ht.z + s * Math.tan(ht.sweep * D2R), hch = s => hcr + (hct - hcr) * s / hs, hy = s => ht.y + s * Math.tan((ht.dih || 0) * D2R);
    parts.surf.elR = hinge(0.25, hs * 0.97, 0.3, hy, hle, hch, htM, 1, 0.09, hs);
    parts.surf.elL = hinge(0.25, hs * 0.97, 0.3, hy, hle, hch, htM, -1, 0.09, hs);
  }
  // vertical tail(s)
  const vt = g.vt, vct = vt.cr * vt.taper, finM = surfM('fin', col.tail, vt.h);
  parts.surf.rud = [];
  for (let i = 0; i < vt.n; i++) {
    const s = vt.n === 1 ? 0 : (i ? 1 : -1);
    const fin = new THREE.Group();
    const fm = new THREE.Mesh(panel(vt.cr, vct, vt.h, vt.sweep, 0, 0.1), finM); fin.add(fm);
    if (col.tailStripe) for (const [s0, s1] of [[0.5, 0.6], [0.66, 0.7]]) { // painted stripes across the fin
      const ch = s => vt.cr + (vct - vt.cr) * s, a = s0 * vt.h, b = s1 * vt.h;
      const st = new THREE.Mesh(panel(ch(s0) * 1.002, ch(s1) * 1.002, b - a, vt.sweep, 0, 0.104), std(col.tailStripe, 0.4, 0.2));
      st.position.set(a, 0, a * Math.tan(vt.sweep * D2R) - 0.001); fin.add(st);
    }
    // rudder in fin frame
    const rz0 = vt.cr * 0.72, rz1 = vt.h * Math.tan(vt.sweep * D2R) + vct * 0.72;
    const rg = new THREE.Group(); rg.position.set(vt.h * 0.08, 0, rz0 + (rz1 - rz0) * 0.08); rg.rotation.y = -Math.atan2(rz1 - rz0, vt.h);
    const rl = Math.hypot(vt.h * 0.88, rz1 - rz0) * 0.95, rdp = vt.cr * 0.28;
    const rb = wedgeGeo(rl, Math.max(0.01, 0.1 * vt.cr * 0.33), rdp, [0.08, 0.96, 0.72, 1]);
    const rm = new THREE.Mesh(rb, dsMat(finM)); rg.add(rm); fin.add(rg); parts.surf.rud.push(rm);
    fin.rotation.z = Math.PI / 2 - s * (vt.cant || 0) * D2R;
    fin.position.set(s * (vt.spread || 0), vt.y, vt.z);
    root.add(fin);
  }
  // engines
  const e = g.eng;
  const nacelle = (r, len, shape = 'fan') => {
    const pp = [];
    for (let j = 0; j <= 16; j++) {
      const t = j / 16; let rr;
      if (shape === 'fan') rr = r * (t < 0.15 ? 0.95 + t * 0.6 : 1.04 - 0.3 * Math.max(0, t - 0.55) ** 1.2);
      else rr = r * (t < 0.2 ? 0.6 + t * 2 : 1 - 0.55 * Math.max(0, (t - 0.6) / 0.4) ** 2);
      pp.push(new THREE.Vector2(rr, -len / 2 + (1 - t) * len));
    }
    const lg = new THREE.LatheGeometry(pp, 24); lg.rotateX(-Math.PI / 2); return lg;
  };
  // high-bypass turbofan: cowl with inlet lip, recessed fan, bypass exit, core cowl and exhaust plug
  const cowlGeo = (r, len) => {
    const pp = [];
    for (let j = 0; j <= 28; j++) {
      const t = j / 28; // 0 = inlet, 1 = fan nozzle
      const rr = t < 0.3 ? r * (0.93 + 0.11 * Math.sin(t / 0.3 * Math.PI / 2)) : r * (1.04 - 0.22 * ((t - 0.3) / 0.7) ** 1.7);
      pp.push(new THREE.Vector2(rr, len / 2 - t * len));
    }
    const lg = new THREE.LatheGeometry(pp, 40); lg.rotateX(-Math.PI / 2); return lg;
  };
  const addPod = (x, y, z, r, len, m) => {
    const g = new THREE.Group(); g.position.set(x, y, z); root.add(g);
    g.add(new THREE.Mesh(cowlGeo(r, len), m === skin ? nacM : m));
    const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.93, r * 0.055, 10, 40), lipM); lip.position.z = -len / 2; g.add(lip);
    const duct = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, len * 0.22, 32, 1, true), ductM); duct.rotation.x = Math.PI / 2; duct.position.z = -len / 2 + len * 0.11; g.add(duct);
    // fan: spinner + swept blades, spins with N1
    const fan = new THREE.Group(); fan.position.z = -len / 2 + len * 0.2; g.add(fan);
    const nb = r > 1.5 ? 22 : 18, bl = [];
    for (let i = 0; i < nb; i++) { const b = new THREE.BoxGeometry(r * 0.2, r * 0.64, 0.025); b.translate(0, r * 0.25 + r * 0.32, 0); b.rotateY(0.55); b.rotateZ(i * Math.PI * 2 / nb); bl.push(b); }
    fan.add(new THREE.Mesh(mergeGeometries(bl), titanM));
    const spn = new THREE.Mesh(new THREE.ConeGeometry(r * 0.27, r * 0.55, 24), std('#e8eaec', 0.25, 0.6)); spn.rotation.x = -Math.PI / 2; spn.position.z = -r * 0.27; fan.add(spn);
    const back = new THREE.Mesh(new THREE.CircleGeometry(r * 0.9, 32), darkM); back.position.z = 0.06; back.rotation.y = Math.PI; fan.add(back);
    parts.fans.push(fan);
    // bypass exit ring, core cowl and plug
    const ex = new THREE.Mesh(new THREE.RingGeometry(r * 0.6, r * 0.82, 32), darkM); ex.position.z = len / 2 - 0.01; g.add(ex);
    const coreL = len * 0.34, core = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.46, r * 0.62, coreL, 32, 1, true), metalM);
    core.rotation.x = Math.PI / 2; core.position.z = len / 2 + coreL / 2 - 0.05; g.add(core);
    const plug = new THREE.Mesh(new THREE.ConeGeometry(r * 0.3, r * 0.85, 24), titanM); plug.rotation.x = Math.PI / 2; plug.position.z = len / 2 + coreL + r * 0.3; g.add(plug);
    const hot = new THREE.Mesh(new THREE.RingGeometry(r * 0.28, r * 0.46, 32), std('#1b1512', 0.8, 0.3)); hot.position.z = len / 2 + coreL - 0.06; g.add(hot);
    if (e.chevron) for (let i = 0; i < 12; i++) { // serrated nozzle edge
      const a = i * Math.PI / 6, cv = new THREE.Mesh(new THREE.ConeGeometry(r * 0.1, r * 0.22, 3), nacM);
      cv.position.set(Math.cos(a) * r * 0.81, Math.sin(a) * r * 0.81, len / 2 + r * 0.08); cv.rotation.x = Math.PI / 2; g.add(cv);
    }
    return g;
  };
  // pod centre height: slung under the wing, but never lower than the real ground clearance with the
  // gear down (big fans are close-coupled ahead of the wing, as on the 737 and A320)
  const propY = st => Math.max(wyAt(st) + (e.high ? -0.2 : 0.05), -g.gear.h + e.r + 0.3);   // prop tips clear the ground
  // ...but never so high that the cowl rises above the wing: the top of the pod tucks just under the wing surface
  const podY = st => Math.min(wyAt(st) - e.r * 1.02, Math.max(wyAt(st) - e.r * 1.45, -g.gear.h + e.r + 0.25 + e.r * 0.15));
  // swept pylon from the top of the pod up into the underside of the wing (no taller, so it never shows through)
  const addPylon = (x, y, z, r, len, st) => {
    const y0 = y + r * 0.78, hgt = Math.max(0.15, wyAt(st) - 0.05 - y0);
    const pg = panel(len * 0.95, len * 0.75, hgt, 24, 0, 0.11); pg.rotateZ(Math.PI / 2);
    const py = new THREE.Mesh(pg, skin); py.position.set(x, y0, z - len / 2 + len * 0.12); root.add(py);
  };
  const addProp = (x, y, z, r, blades, nac) => {
    const grp = new THREE.Group(); grp.position.set(x, y, z);
    const sp = new THREE.Mesh(new THREE.ConeGeometry(Math.max(0.15, r * 0.16), r * 0.45, 16), opts.enemy ? darkM : std(col.accent || '#333', 0.4, 0.4));
    sp.rotation.x = -Math.PI / 2; sp.position.z = -r * 0.2; grp.add(sp);
    const bl = new THREE.Group();
    for (let i = 0; i < blades; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(r * 0.09, r, 0.03), std('#1b1b1b', 0.6, 0.2));
      b.geometry.translate(0, r / 2, 0); b.rotation.z = i * Math.PI * 2 / blades; b.rotation.y = 0.25; bl.add(b);
    }
    grp.add(bl);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    grp.add(disc);
    root.add(grp); parts.props.push({ blades: bl, disc });
    if (nac) { const n = new THREE.Mesh(nacelle(nac.r, nac.len, 'prop'), skin); n.position.set(x, nac.y, z + nac.len / 2 - 0.2); root.add(n); }
  };
  if (e.kind === 'pod') {
    for (const st of e.st) for (const s of [1, -1]) {
      const x = s * st, z = leAt(st) - e.len * 0.3, y = podY(st);
      if (e.twin) { addPod(x - e.r * 1.05, y, z, e.r, e.len, skin); addPod(x + e.r * 1.05, y, z, e.r, e.len, skin); }
      else addPod(x, y, z, e.r, e.len, skin);
      addPylon(x, y, z, e.r, e.len, st);
    }
  } else if (e.kind === 'prop') {
    const blades = spec.eng.blades || 3;
    for (const st of e.st) for (const s of [1, -1]) {
      const nr = Math.max(0.35, e.r * 0.27), y = propY(st);
      addProp(s * st, y, leAt(st) - e.len * 0.55, e.r, blades, { r: nr, len: e.len, y });
    }
  } else if (e.kind === 'nose') {
    addProp(0, f.shape === 'spinner' ? -0.05 : 0, noseZ - 0.05, e.r, spec.eng.blades || 2, null);
  } else if (e.kind === 'aft') {
    for (const s of [1, -1]) {
      addPod(s * e.x, e.y, e.z, e.r, e.len, skin);
      const span = e.x - R * sx * 0.6, pg = panel(e.len * 0.55, e.len * 0.45, span, 15, 0, 0.12);
      const py = new THREE.Mesh(s > 0 ? pg : mirrorX(pg), skin); py.position.set(s * R * sx * 0.6, e.y, e.z - e.len * 0.25); root.add(py);
    }
  } else if (e.kind === 'int') {
    const n = e.n, sp = e.spread || 0;
    for (let i = 0; i < n; i++) {
      const xx = n === 1 ? 0 : (i ? sp : -sp);
      // faceted nozzle: the flat shading on 14 sides reads as the overlapping petals of a variable nozzle
      const nl = new THREE.Mesh(new THREE.CylinderGeometry(e.r * 0.88, e.r, 1.6, 14, 1, true), mat('petal', () => new THREE.MeshStandardMaterial({ color: '#55585c', roughness: 0.42, metalness: 0.85, flatShading: true, side: THREE.DoubleSide }))); nl.rotation.x = Math.PI / 2; nl.position.set(xx, 0, tailZ - 0.2);
      if (e.flat) nl.scale.set(1.25, 1, 0.65);
      root.add(nl);
      const ab = new THREE.Mesh(new THREE.ConeGeometry(e.r * 0.8, 5, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      ab.rotation.x = -Math.PI / 2; ab.position.set(xx, 0, tailZ + 3.1); root.add(ab); parts.ab.push(ab);
      const core = new THREE.Mesh(new THREE.CircleGeometry(e.r * 0.85, 16), new THREE.MeshBasicMaterial({ color: 0x331a10 })); core.position.set(xx, 0, tailZ + 0.55); root.add(core);
    }
    // intake openings: dark faces on the forward face of the intake shoulders / belly bulge
    if (jex) {
      const J = jetGeom(f, jex), zf = f.z - f.L / 2 + J.ti * f.L + 0.01, sc0 = section(f, J.ti, jex);
      const mouth = (x, y, hw, hh, n) => { const m = new THREE.Mesh(superShape(hw, hh, n), darkM); m.rotation.y = Math.PI; m.position.set(x, y, zf); root.add(m); };
      if (f.intake === 'side') {
        const hw = (J.bw - 1) / 2 * R * sx * 0.95, hh = 0.55 * (sc0.top - sc0.bot) / 2 * R * sy;
        for (const s of [1, -1]) mouth(s * (1 + J.bw) / 2 * R * sx, -0.12 * R * sy, hw, hh, 3);
      } else if (f.intake === 'chin') {
        mouth(0, (sc0.bot + J.bb) / 2 * R * sy - 0.02, 0.62 * R * sx, (sc0.bot - J.bb) / 2 * R * sy * 0.92, 2.6);
      } else { // under-body (Flanker): two intakes under the wing roots
        const hh = (sc0.bot - J.bb) / 2 * R * sy * 0.9;
        for (const s of [1, -1]) mouth(s * 0.55 * R * sx, (sc0.bot + J.bb) / 2 * R * sy, 0.36 * R * sx, hh, 3);
      }
    }
  }
  // canopy
  if (g.canopy) {
    const cn = buildCanopy(spec, darkM, opts.enemy);
    root.add(cn.glass); root.add(cn.frames); parts.canopy = cn.glass; parts.canopyFrames = cn.frames; parts.railPh = cn.railPh;
  }
  // gear
  const gr = g.gear, gearG = new THREE.Group(); root.add(gearG); parts.gear = gearG;
  const contacts = [];
  const wheelR = Math.max(0.17, gr.h * 0.16), big = spec.mtow > 60000;
  // tyre with sidewall bulge, hub cap on both faces
  const wheel = (x, y, z, r, wd) => {
    const tg = new THREE.Group(); tg.position.set(x, y + r, z); gearG.add(tg);
    const tp = []; for (let i = 0; i <= 12; i++) { const a = -Math.PI / 2 + Math.PI * i / 12; tp.push(new THREE.Vector2(r * 0.62 + (r * 0.38) * Math.cos(a), wd / 2 * Math.sin(a))); }
    const tyre = new THREE.Mesh(new THREE.LatheGeometry(tp, 24), tireM); tyre.rotation.z = Math.PI / 2; tg.add(tyre);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.6, r * 0.6, wd * 0.82, 20), hubM); hub.rotation.z = Math.PI / 2; tg.add(hub);
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.18, r * 0.18, wd * 0.95, 10), metalM); nut.rotation.z = Math.PI / 2; tg.add(nut);
  };
  // oleo strut: painted outer cylinder, chrome piston, torque link
  const strut = (x, y0, y1, z) => {
    const L = y1 - y0, rr = 0.06 + gr.h * 0.02;
    const up = new THREE.Mesh(new THREE.CylinderGeometry(rr * 1.25, rr * 1.25, L * 0.6, 14), std('#c9ccd0', 0.45, 0.5)); up.position.set(x, y1 - L * 0.3, z); gearG.add(up);
    const pis = new THREE.Mesh(new THREE.CylinderGeometry(rr * 0.85, rr * 0.85, L * 0.45, 12), chromeM); pis.position.set(x, y0 + L * 0.22, z); gearG.add(pis);
    return L;
  };
  // gear-bay door hanging beside a leg (from the top of the wheel up to the body); retracts with the gear group
  const doorM = dsMat(skin);
  const door = (x, y0, y1, z, len, s) => {
    const h = y1 - y0; if (h < 0.15) return;
    const d = new THREE.Mesh(new THREE.BoxGeometry(0.03, h, len), doorM); d.position.set(x, y0 + h / 2, z); d.rotation.z = s * 0.06; gearG.add(d);
  };
  const bigNose = spec.mtow > 20000;
  if (gr.type === 'tri') {
    const nr = wheelR * 0.8, nw = 0.25 + nr * 0.4, top = -R * sy * 0.6;
    if (bigNose) for (const s of [1, -1]) wheel(s * (nw * 0.62), -gr.h, gr.noseZ, nr, nw);
    else wheel(0, -gr.h, gr.noseZ, nr, nw);
    strut(0, -gr.h + nr, top, gr.noseZ);
    if (gr.retract) for (const s of [1, -1]) door(s * ((bigNose ? nw * 0.62 : 0) + nw * 0.5 + 0.06), -gr.h + nr * 2, top, gr.noseZ, nr * 2.4, s);
    contacts.push({ p: new THREE.Vector3(0, -gr.h, gr.noseZ), steer: true, brake: false });
  }
  for (const s of [1, -1]) {
    const x = s * gr.track, top = Math.min(w.y, -R * 0.3);
    if (big) {
      const axles = spec.mtow > 250000 ? [-1.45, 0, 1.45] : [-0.8, 0.8];
      for (const dz of axles) for (const dx of [-0.55, 0.55]) wheel(x + dx, -gr.h, gr.mainZ + dz, wheelR, 0.42);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, Math.abs(axles[0]) * 2 + 0.4, 12), metalM); beam.rotation.x = Math.PI / 2; beam.position.set(x, -gr.h + wheelR, gr.mainZ); gearG.add(beam);
      const axle = new THREE.CylinderGeometry(0.06, 0.06, 1.15, 10);
      for (const dz of axles) { const a = new THREE.Mesh(axle, metalM); a.rotation.z = Math.PI / 2; a.position.set(x, -gr.h + wheelR, gr.mainZ + dz); gearG.add(a); }
      strut(x, -gr.h + wheelR, top, gr.mainZ);
    } else {
      const ww = 0.22 + wheelR * 0.4;
      if (spec.mtow > 20000) for (const dx of [-1, 1]) wheel(x + dx * ww * 0.62, -gr.h, gr.mainZ, wheelR, ww);
      else wheel(x, -gr.h, gr.mainZ, wheelR, ww);
      strut(x, -gr.h + wheelR, top, gr.mainZ);
      if (!gr.retract && gr.type === 'tri' && spec.mtow < 3000) { // wheel spat
        const sp = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), skin); sp.scale.set(ww * 0.75, wheelR * 1.05, wheelR * 1.9); sp.position.set(x, -gr.h + wheelR * 1.05, gr.mainZ); gearG.add(sp);
      }
    }
    if (gr.retract) door(x + s * 0.22, -gr.h + wheelR * 2, top, gr.mainZ, big ? 1.6 : wheelR * 2.4, s);
    contacts.push({ p: new THREE.Vector3(x, -gr.h, gr.mainZ), steer: false, brake: true });
  }
  if (gr.type === 'tail') {
    wheel(0, -gr.tailH, gr.tailZ, wheelR * 0.45, 0.1);
    contacts.push({ p: new THREE.Vector3(0, -gr.tailH, gr.tailZ), steer: true, brake: false, tail: true });
  }
  // structure points for crash / scrape detection
  const hard = [
    new THREE.Vector3(0, 0, noseZ + 0.3), new THREE.Vector3(0, -R * sy * 0.9, f.z), new THREE.Vector3(0, -R * sy * 0.5 + (f.up || 0) * R * 0.6, tailZ - 0.4),
    new THREE.Vector3(semi, wyAt(semi), leAt(semi) + ct * 0.5), new THREE.Vector3(-semi, wyAt(semi), leAt(semi) + ct * 0.5),
  ];
  if (e.kind === 'pod') for (const st of e.st) for (const s of [1, -1]) hard.push(new THREE.Vector3(s * st, podY(st) - e.r * 0.95, leAt(st) - e.len * 0.3));
  if (e.kind === 'prop') for (const st of e.st) for (const s of [1, -1]) hard.push(new THREE.Vector3(s * st, propY(st) - e.r, leAt(st) - e.len * 0.55));
  if (e.kind === 'nose') hard.push(new THREE.Vector3(0, -e.r, noseZ));

  // ---- small details ----
  const lofted = !!(f.shape === 'round' || f.shape === 'blunt' || f.win === 'ga' || jex);
  const onSkin = (t, ph, off = 0) => { const p = skinPoint(f, R, sx, sy, t, ph, off, jex); p.z += f.z; return p; };
  // static dischargers: thin rods trailing from the wingtips and tailplane tips
  if (spec.mtow > 5000) {
    const wick = new THREE.CylinderGeometry(0.007, 0.012, 0.34, 5); wick.rotateX(Math.PI / 2); wick.translate(0, 0, 0.15);
    const addW = (x, y, z) => { const m = new THREE.Mesh(wick, darkM); m.position.set(x, y, z); root.add(m); };
    for (const s of [1, -1]) {
      for (const fr of [0.965, 0.99]) { const st = semi * fr; addW(s * st, wyAt(st), leAt(st) + chordAt(st) - 0.03); }
      if (!ht.allMoving) { const st = hs * 0.98; addW(s * st, ht.y + st * Math.tan((ht.dih || 0) * D2R), ht.z + st * Math.tan(ht.sweep * D2R) + hcr + (hct - hcr) * 0.98 - 0.02); }
    }
  }
  // blade antennas (top and belly), VHF whip behind the cabin on light aircraft
  const blade = (t, ph, h, len, flip) => {
    if (!lofted) return;
    const p = onSkin(t, ph), sh = new THREE.Shape();
    sh.moveTo(0, 0); sh.lineTo(len, 0); sh.lineTo(len * 0.55, h); sh.lineTo(len * 0.35, h); sh.closePath();
    const gg = new THREE.ExtrudeGeometry(sh, { depth: 0.025, bevelEnabled: false }); gg.translate(-len / 2, 0, -0.0125); gg.rotateY(-Math.PI / 2);
    const m = new THREE.Mesh(gg, darkM); m.position.copy(p); if (flip) m.rotation.z = Math.PI; root.add(m);
  };
  if (jex) {
    const ct = g.canopy ? (g.canopy.z + g.canopy.len * 0.75 - (f.z - f.L / 2)) / f.L : 0.4;
    blade(Math.min(0.8, ct + 0.06), 0, 0.22, 0.32); blade(0.55, Math.PI, 0.18, 0.28, true); blade(0.3, Math.PI, 0.12, 0.2, true);
    // nose air-data probe (long pitot on the F-16 and Flanker, short probes on the others)
    const long = spec.id === 'f16' || spec.id === 'su27';
    const sc = section(f, 0, jex), py = (sc.top + sc.bot) / 2 * R * sy;
    const pl = long ? 1.1 : 0.35, pr = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, pl, 8), chromeM);
    pr.rotation.x = Math.PI / 2; pr.position.set(0, py, noseZ - pl / 2 + 0.05); if (spec.id !== 'f22') root.add(pr);
    for (const s of [1, -1]) { // angle-of-attack vanes on the forebody
      const p = onSkin(0.09, s * Math.PI / 2 * 0.8, 0), v = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.01, 0.07), darkM);
      v.position.copy(p); v.position.x += s * 0.05; root.add(v);
    }
  } else if (f.win === 'ga' || f.win === 'biz') {
    blade(0.42, 0, 0.18, 0.22); blade(0.62, 0, 0.16, 0.2); blade(0.5, Math.PI, 0.12, 0.18, true);
    if (f.win === 'ga') {
      // pitot tube under the left wing, exhaust stack under the cowling, step on the gear leg
      const pt = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 6), chromeM); pt.rotation.x = Math.PI / 2;
      pt.position.set(-semi * 0.45, wyAt(semi * 0.45) - 0.1, leAt(semi * 0.45) - 0.05); root.add(pt);
      const pm = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.1, 0.03), chromeM); pm.position.set(-semi * 0.45, wyAt(semi * 0.45) - 0.05, leAt(semi * 0.45) + 0.1); root.add(pm);
      const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.3, 10, 1, true), std('#4a4038', 0.7, 0.6)); ex.material = dsMat(ex.material);
      const pe = onSkin(0.12, Math.PI, 0); ex.rotation.x = Math.PI / 2 - 0.5; ex.position.set(0.15, pe.y - 0.03, pe.z + 0.1); root.add(ex);
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.1), metalM); step.position.set(R * sx * 0.95, -R * sy * 0.75, f.z + f.L * 0.05); root.add(step);
    }
  } else if (airliner && lofted) {
    // satcom fairing on the crown, more VHF blades, wing-root landing lights
    const sat = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), skin);
    const ps = onSkin(0.62, 0); sat.scale.set(0.45, 0.22, 1.4); sat.position.copy(ps).y -= 0.03; root.add(sat);
    blade(0.35, Math.PI, 0.3, 0.4, true); blade(0.7, Math.PI, 0.25, 0.35, true);
    for (const s of [1, -1]) {
      const st = R * sx + 0.6, lg = new THREE.Mesh(new THREE.CircleGeometry(0.13, 16), std('#f4f6f8', 0.05, 1.0));
      lg.position.set(s * st, wyAt(st) - 0.05, leAt(st) - 0.01); lg.rotation.y = Math.PI; root.add(lg);
    }
  }
  // afterburner flame-holder ring visible inside each jet nozzle
  if (e.kind === 'int') for (let i = 0; i < e.n; i++) {
    const xx = e.n === 1 ? 0 : (i ? e.spread : -e.spread);
    const fh = new THREE.Mesh(new THREE.TorusGeometry(e.r * 0.45, 0.03, 6, 20), std('#2a2522', 0.8, 0.4)); fh.position.set(xx, 0, tailZ + 0.58); if (e.flat) fh.scale.set(1.25, 0.65, 1); root.add(fh);
  }

  // lights
  const light = (color, x, y, z, kind) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.035, spec.span * 0.0022), 8, 6), new THREE.MeshBasicMaterial({ color }));
    m.position.set(x, y, z); root.add(m);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.0 }));
    sp.scale.setScalar(2.5); sp.position.copy(m.position); root.add(sp);
    parts.lights.push({ kind, mesh: m, sprite: sp });
  };
  light(0xff2a2a, -semi, wyAt(semi), leAt(semi) + ct * 0.3, 'nav');
  light(0x2aff4a, semi, wyAt(semi), leAt(semi) + ct * 0.3, 'nav');
  light(0xffffff, 0, (f.up || 0) * R + 0.2, tailZ, 'nav');
  light(0xffffff, -semi, wyAt(semi), leAt(semi) + ct * 0.8, 'strobe');
  light(0xffffff, semi, wyAt(semi), leAt(semi) + ct * 0.8, 'strobe');
  if (!spec.mil || spec.mtow > 30000) { light(0xff3020, 0, R * sy + 0.1, f.z, 'beacon'); light(0xff3020, 0, -R * sy - 0.1, f.z + 1, 'beacon'); }

  // external stores
  const wp = spec.weapons;
  if (wp && !wp.internal && g.hard) {
    const queue = [];
    for (const m of wp.missiles) for (let i = 0; i < m.n; i++) queue.push(m.t);
    if (wp.bombs) for (let i = 0; i < Math.min(wp.bombs.n, 6); i++) queue.push('bomb');
    const stations = [];
    for (const h of g.hard) for (const s of [1, -1]) stations.push(s * h);
    let si = 0;
    for (const t of queue) {
      if (si >= stations.length) break;
      const x = stations[si++], st = Math.abs(x);
      const sst = Math.min(st, semi), tipRail = st > semi * 0.95, drop = tipRail ? 0 : t === 'bomb' ? 0.42 : 0.35;
      const sz = leAt(sst) + chordAt(sst) * 0.35, wy = wyAt(sst);
      const m = storeMesh(t); m.position.set(x, wy - drop, sz);
      root.add(m); parts.stores.push({ t, mesh: m });
      // pylon (stays on the wing after the store is fired); wingtip stations use a launch rail instead
      const pl = new THREE.Mesh(pylonGeo(tipRail ? 0.1 : drop - (t === 'bomb' ? 0.17 : 0.06), Math.min(1.5, chordAt(sst) * 0.7)), skin);
      pl.position.set(x, wy - 0.02, sz); root.add(pl);
    }
  }
  const ms = new Set();
  root.traverse(o => { if (o.isMesh) { const solid = !o.material.transparent && !o.material.isMeshBasicMaterial; o.castShadow = solid; o.receiveShadow = solid; if (o.material.isMeshStandardMaterial) ms.add(o.material); } });
  parts.mats = [...ms];
  const eye = new THREE.Vector3(...g.eye);
  const nozzles = [];
  if (e.kind === 'pod') for (const st of e.st) for (const s of [1, -1]) nozzles.push(new THREE.Vector3(s * st, podY(st), leAt(st) + e.len * 0.3));
  else if (e.kind === 'aft') for (const s of [1, -1]) nozzles.push(new THREE.Vector3(s * e.x, e.y, e.z + e.len / 2));
  else if (e.kind === 'int') for (let i = 0; i < e.n; i++) nozzles.push(new THREE.Vector3(e.n === 1 ? 0 : (i ? e.spread : -e.spread), 0, tailZ + 0.6));
  else if (e.kind === 'prop') for (const st of e.st) for (const s of [1, -1]) nozzles.push(new THREE.Vector3(s * st, wyAt(st), leAt(st) + e.len * 0.4));
  else nozzles.push(new THREE.Vector3(0, -R * 0.5, noseZ + 1.5));
  return { root, parts, contacts, hard, eye, radius: Math.max(spec.span, f.L) / 2, nozzles, tailZ, noseZ };
}

// ---------------- optional real 3D models (glTF/GLB) ----------------
// FlightSim/models/index.json maps an aircraft id to a file: { "c172": { "file": "c172.glb", "rotY": 0, "y": 0 } }.
// rotY turns the model so its nose points to -Z; it is scaled so its length matches the real aircraft.
let glbIndex = null, gltfLoader = null;
const glbCache = new Map();
export async function attachGLB(model, spec) {
  try {
    if (!glbIndex) glbIndex = await fetch('models/index.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
    const ent = glbIndex[spec.id]; if (!ent || !ent.file) return false;
    if (!gltfLoader) { const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'); gltfLoader = new GLTFLoader(); }
    let src = glbCache.get(ent.file);
    if (!src) { src = (await gltfLoader.loadAsync('models/' + ent.file)).scene; glbCache.set(ent.file, src); }
    const obj = src.clone(true);
    obj.rotation.y = (ent.rotY || 0) * D2R;
    const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3());
    const s = (ent.lengthM || spec.len) / Math.max(size.x, size.z);
    obj.scale.setScalar(s);
    const b2 = new THREE.Box3().setFromObject(obj), c = b2.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -c.y + (ent.y || 0), -c.z + (ent.z || 0));
    obj.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    // hide the procedural airframe, keep lights and anything animated that the model lacks (props)
    const keep = new Set(); for (const l of model.parts.lights) { keep.add(l.mesh); keep.add(l.sprite); }
    const hide = o => { if (o.userData.keep) return; if ((o.isMesh || o.isSprite) && !keep.has(o)) o.visible = false; for (const ch of o.children) hide(ch); };
    hide(model.root);
    model.parts.props = []; model.parts.fans = [];
    const holder = new THREE.Group(); holder.add(obj); model.root.add(holder); model.glb = holder;
    // gear group is hidden with the airframe; the model's own gear shows
    return true;
  } catch (e) { console.warn('GLB model failed for', spec.id, e); return false; }
}

export function storeMesh(t) {
  const g = new THREE.Group();
  if (t === 'bomb') {
    const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 1.6, 4, 10), std('#59613f', 0.6, 0.2)); b.rotation.x = Math.PI / 2; g.add(b);
  } else {
    const len = t === 'radar' ? 3.65 : t === 'agm' ? 2.5 : 2.9, r = t === 'agm' ? 0.15 : 0.08;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), std('#dfe1dc', 0.5, 0.2)); b.rotation.x = Math.PI / 2; g.add(b);
    const n = new THREE.Mesh(new THREE.ConeGeometry(r, r * 3, 10), std(t === 'agm' ? '#2a2f33' : '#cfcfc8', 0.4, 0.1)); n.rotation.x = -Math.PI / 2; n.position.z = -len / 2 - r * 1.5; g.add(n);
    // thin swept tail fins (and small mid-body strakes on the long-range missiles)
    const finM = dsMat(std('#b9bbb6', 0.5, 0.2));
    const fin = (span, root, tip, sweep, z) => {
      const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(span, sweep); s.lineTo(span, sweep + tip); s.lineTo(0, root); s.closePath();
      const geo = new THREE.ShapeGeometry(s); geo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)); // span → +Y, chord → +Z
      for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(geo, finM); m.position.set(0, 0, z); m.rotation.z = Math.PI / 4 + i * Math.PI / 2; m.translateY(r * 0.9); g.add(m); }
    };
    fin(r * 2.6, 0.32, 0.12, 0.17, len / 2 - 0.34);
    if (t !== 'ir') fin(r * 1.3, 0.5, 0.3, 0.12, -0.2);
  }
  return g;
}
// swept pylon between a wing and the store under it
function pylonGeo(h, len) {
  const s = new THREE.Shape(); s.moveTo(-len * 0.5, 0); s.lineTo(len * 0.5, 0); s.lineTo(len * 0.35, -h); s.lineTo(-len * 0.3, -h); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
  geo.translate(0, 0, -0.035); geo.rotateY(Math.PI / 2); // length along Z, thickness along X
  return geo;
}

let _glow;
export function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  _glow = new THREE.CanvasTexture(c); return _glow;
}

// ---------------- Ships and ground vehicles ----------------
// Built from merged, vertex-coloured primitives (one draw call each). Bow / front is -Z.
function box(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z);
  return colorize(g, color);
}
function colorize(g, color) {
  g = g.index ? g.toNonIndexed() : g; if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return g;
}
// cylinder along an axis ('y' default, 'x' or 'z'), centred at x,y,z
function cylG(r0, r1, h, x, y, z, color, axis = 'y', seg = 12) {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
  g.translate(x, y, z); return colorize(g, color);
}
function sphG(r, x, y, z, color, sy = 1, half = false) {
  const g = new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, half ? Math.PI / 2 : Math.PI); g.scale(1, sy, 1); g.translate(x, y, z); return colorize(g, color);
}
// a prism from a side profile (x,y pairs in the YZ plane: [z, y]) extruded across width w
function profG(pts, w, x, color) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }); g.translate(0, 0, -w / 2); g.rotateY(-Math.PI / 2); g.translate(x, 0, 0);
  return colorize(g, color);
}
// a block with rows of windows on all four sides (thin dark bands proud of the walls)
function winBlock(P, w, h, d, x, y, z, color, o = {}) {
  P.push(box(w, h, d, x, y, z, color));
  const rows = o.rows ?? Math.max(1, Math.floor(h / 2.8)), wc = o.win || '#1c2630', band = o.band ?? 0.45, e = 0.06;
  for (let i = 0; i < rows; i++) {
    const yy = y - h / 2 + h * (i + 0.62) / rows, bh = h / rows * band;
    if (o.sides !== false) for (const s of [-1, 1]) P.push(box(e, bh, d * 0.9, x + s * (w / 2 + e / 2), yy, z, wc));
    if (o.ends !== false) for (const s of [-1, 1]) P.push(box(w * 0.86, bh, e, x, yy, z + s * (d / 2 + e / 2), wc));
  }
}
const vcMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const nonIdx = g => (g.index ? g.toNonIndexed() : g);
const merge = P => mergeGeometries(P.map(nonIdx));

// Lofted ship hull: fine bow with flare and sheer, full midbody, transom stern. Painted with antifouling below
// the waterline, a black boot-top stripe and the hull colour above. y = 0 is the waterline.
function shipHull(L, B, H, d, o) {
  const N = 44, M = 9, pos = [], col = [];
  const bowF = o.bowF ?? 0.2, sternF = o.sternF ?? 0.12, transom = o.transom ?? 0.82, sheer = o.sheer ?? 0.1;
  const hullC = new THREE.Color(o.hull), af = new THREE.Color(o.below || '#7a2420'), bt = new THREE.Color(o.boot || '#151515');
  const st = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N; // 0 bow → 1 stern
    let hb = B / 2;
    if (s < bowF) hb *= Math.sin(Math.PI / 2 * s / bowF) ** (o.bluff ? 0.5 : 0.85);
    if (s > 1 - sternF) hb *= 1 - (1 - transom) * ((s - 1 + sternF) / sternF) ** 2;
    const deck = H - d + sheer * H * Math.max(0, 1 - s / 0.35) ** 2 + 0.03 * H * Math.max(0, (s - 0.8) / 0.2);
    const keel = -d * (s < 0.06 ? 0.25 + 0.75 * s / 0.06 : s > 0.94 ? 1 - 0.35 * (s - 0.94) / 0.06 : 1);
    const full = Math.min(1, Math.min(s / bowF, (1 - s) / (sternF * 1.4))); // 0 at the ends, 1 midships
    const z = -L / 2 + s * L;
    const ring = [];
    for (let j = 0; j <= M; j++) {
      const u = j / M, y = deck + (keel - deck) * u;
      const flare = 1 + (o.flare ?? 0.06) * (1 - full) * (1 - u); // bow flare: wider at the deck
      const p = 1.5 + 4 * full, w = hb * flare * Math.max(0, 1 - u ** p) ** (1 / (1.2 + full));
      ring.push([Math.max(0.02, w), y, z]);
    }
    st.push(ring);
  }
  const C = y => (y < -0.4 ? af : y < 0.7 ? bt : hullC);
  const tri = (a, b, c) => { for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); const k = C(p[1]); col.push(k.r, k.g, k.b); } };
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) for (const s of [1, -1]) {
    const a = st[i][j], b = st[i + 1][j], c = st[i + 1][j + 1], e = st[i][j + 1], X = p => [p[0] * s, p[1], p[2]];
    if (s > 0) { tri(X(a), X(b), X(c)); tri(X(a), X(c), X(e)); } else { tri(X(a), X(c), X(b)); tri(X(a), X(e), X(c)); }
  }
  // deck (cap) and transom
  const dk = new THREE.Color(o.deck || '#7d3a2c');
  for (let i = 0; i < N; i++) {
    const a = st[i][0], b = st[i + 1][0];
    for (const p of [[-a[0], a[1], a[2]], [b[0], b[1], b[2]], [a[0], a[1], a[2]], [-a[0], a[1], a[2]], [-b[0], b[1], b[2]], [b[0], b[1], b[2]]]) { pos.push(...p); col.push(dk.r, dk.g, dk.b); }
  }
  const T = st[N];
  for (let j = 0; j < M; j++) { const a = T[j], b = T[j + 1]; for (const p of [[-a[0], a[1], a[2]], [b[0], b[1], b[2]], [a[0], a[1], a[2]], [-a[0], a[1], a[2]], [-b[0], b[1], b[2]], [b[0], b[1], b[2]]]) { pos.push(...p); const k = C(p[1]); col.push(k.r, k.g, k.b); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return { g, deckAt: s => st[Math.round(Math.min(1, Math.max(0, s)) * N)][0][1], halfAt: s => st[Math.round(Math.min(1, Math.max(0, s)) * N)][0][0] };
}
// common ship fittings
function funnel(P, x, y, z, w, h, d, color, band) {
  P.push(box(w, h, d, x, y + h / 2, z, color), box(w * 1.04, h * 0.14, d * 1.04, x, y + h * 0.84, z, band || '#1a1a1a'), box(w * 0.6, 0.4, d * 0.5, x, y + h + 0.2, z, '#111'));
}
function lifeboat(P, x, y, z, len, color = '#f07a1a') {
  P.push(box(len * 0.28, len * 0.18, len, x, y, z, color), box(len * 0.24, len * 0.14, len * 0.7, x, y + len * 0.15, z, color === '#f07a1a' ? '#e9e5dc' : color));
  for (const s of [-1, 1]) P.push(box(0.15, len * 0.4, 0.15, x - Math.sign(x || 1) * len * 0.12, y + len * 0.12, z + s * len * 0.35, '#777')); // davits
}
function radarMast(P, x, y, z, h, s, color = '#e8e8e8') {
  P.push(box(0.5 * s, h, 0.5 * s, x, y + h / 2, z, color));
  P.push(box(4 * s, 0.25 * s, 0.25 * s, x, y + h * 0.75, z, color));
  P.push(box(3.2 * s, 0.25 * s, 0.4 * s, x, y + h + 0.3 * s, z, '#2a2a2a')); // radar scanner
  P.push(box(0.3 * s, 0.3 * s, 2.2 * s, x, y + h * 0.9, z - 0.5 * s, color));
  for (const sx of [-1, 1]) P.push(sphG(0.25 * s, x + sx * 1.8 * s, y + h * 0.75 + 0.3 * s, z, '#f0f0f0'));
}
function crane(P, x, y, z, h, jib, ang, color = '#d6b028') {
  P.push(cylG(0.9, 1.1, h, x, y + h / 2, z, color));
  P.push(box(2.2, 1.8, 2.4, x, y + h + 0.9, z, color));
  const g = new THREE.BoxGeometry(0.6, 0.6, jib); g.translate(0, 0, -jib / 2); g.rotateX(0.5); g.rotateY(ang); g.translate(x, y + h + 1.2, z); P.push(colorize(g, color));
}
function gunMount(P, x, y, z, s, dir = -1, color = '#8a9297') { // naval gun: faceted turret, barrel
  P.push(profG([[-2.2 * s, 0], [2.2 * s, 0], [2.0 * s, 1.6 * s], [-0.6 * s, 2.0 * s], [-1.8 * s, 1.2 * s]].map(([a, b]) => [a * -dir, b]), 2.6 * s, x, color).translate(0, y, z));
  P.push(cylG(0.16 * s, 0.22 * s, 5.5 * s, x, y + 1.0 * s, z + dir * 4.2 * s, '#5c6367', 'z', 8));
}
function ciws(P, x, y, z, s = 1) {
  P.push(cylG(1.0 * s, 1.2 * s, 1.6 * s, x, y + 0.8 * s, z, '#d9dcdd'), sphG(0.9 * s, x, y + 2.6 * s, z, '#eef0f0', 1.4), cylG(0.12 * s, 0.12 * s, 1.8 * s, x, y + 1.8 * s, z - 1.0 * s, '#3a3d40', 'z', 6));
}

export const SHIP_TYPES = {
  container: { L: 300, B: 45, H: 24, draft: 13, speed: 10, name: 'Container ship' },
  tanker: { L: 250, B: 44, H: 22, draft: 15, speed: 8, name: 'Oil tanker' },
  bulk: { L: 190, B: 32, H: 18, draft: 11, speed: 7, name: 'Bulk carrier' },
  cruise: { L: 290, B: 36, H: 14, draft: 8, speed: 10, name: 'Cruise ship' },
  ferry: { L: 160, B: 27, H: 12, draft: 6, speed: 11, name: 'Ferry' },
  fishing: { L: 24, B: 7, H: 3.5, draft: 3, speed: 5, name: 'Trawler' },
  yacht: { L: 14, B: 4.2, H: 1.6, draft: 2, speed: 4, name: 'Sailing yacht' },
  destroyer: { L: 155, B: 20, H: 9, draft: 6, speed: 13, name: 'Destroyer', mil: true, hp: 260 },
  frigate: { L: 120, B: 15, H: 8, draft: 5, speed: 12, name: 'Frigate', mil: true, hp: 180 },
  patrol: { L: 45, B: 8, H: 4, draft: 2.5, speed: 16, name: 'Patrol boat', mil: true, hp: 60 },
};
export function buildShip(type, rnd = Math.random) {
  const t = SHIP_TYPES[type], L = t.L, B = t.B, H = t.H, d = t.draft, P = [];
  const mil = !!t.mil, grey = '#7f878c', dgrey = '#5d6569';
  const hullC = { container: '#6e2a26', tanker: '#2f3a44', bulk: '#7a3b22', cruise: '#f4f4f0', ferry: '#f0f0ea', fishing: '#2f5c7d', yacht: '#f6f6f2', destroyer: grey, frigate: '#848c91', patrol: grey }[type];
  const deckC = mil ? '#4c5357' : type === 'cruise' || type === 'ferry' ? '#b9a98a' : type === 'yacht' ? '#c8a878' : type === 'tanker' ? '#8a3a2e' : '#7a3b2c';
  const hull = shipHull(L, B, H, d, { hull: hullC, deck: deckC, below: mil ? '#3a2a2a' : '#8a2a22', boot: mil ? '#202326' : '#151515', bowF: mil ? 0.3 : type === 'tanker' || type === 'bulk' ? 0.12 : 0.2, bluff: type === 'tanker' || type === 'bulk', flare: mil ? 0.12 : 0.07, sheer: mil ? 0.16 : type === 'yacht' ? 0.05 : 0.1, transom: mil ? 0.85 : 0.75 });
  P.push(hull.g);
  const top = H - d, S = s => -L / 2 + s * L; // deck height midships, z of a length fraction (0 bow)
  const bulwark = (s0, s1, h, c) => { for (const sx of [-1, 1]) P.push(box(0.25, h, (s1 - s0) * L, sx * (hull.halfAt((s0 + s1) / 2) - 0.12), top + h / 2, S((s0 + s1) / 2), c)); };
  const anchor = () => { for (const sx of [-1, 1]) P.push(box(0.4, B * 0.05, B * 0.05, sx * hull.halfAt(0.05) * 0.95, top - B * 0.05, S(0.05), '#1b1b1b')); };
  if (type === 'container' || type === 'tanker' || type === 'bulk') {
    anchor(); bulwark(0.02, 0.1, 1.5, hullC);
    // aft accommodation block with bridge and wings, funnel, lifeboat, masts
    const sz = S(type === 'container' ? 0.8 : 0.86), sw = B * 0.62, sh = type === 'container' ? 22 : 16, sd = type === 'container' ? 16 : 18;
    winBlock(P, sw, sh, sd, 0, top + sh / 2, sz, '#f2f0ea', { rows: Math.round(sh / 2.8) });
    P.push(box(B * 1.0, 2.6, 6, 0, top + sh + 1.3, sz - sd / 2 + 3, '#f2f0ea')); // bridge wings
    P.push(box(B * 0.9, 1.1, 0.1, 0, top + sh + 1.4, sz - sd / 2 - 0.05, '#1c2630')); // bridge windows
    funnel(P, 0, top + sh * 0.6, sz + sd / 2 + 4, B * 0.18, sh * 0.75, 7, type === 'tanker' ? '#c8352c' : '#2c5c8a', '#111');
    radarMast(P, 0, top + sh + 2.6, sz - 2, 7, 1.2);
    P.push(box(B * 0.12, B * 0.1, 8, B * 0.3, top + sh * 0.35, sz + sd / 2 + 2, '#f07a1a')); // free-fall lifeboat
    P.push(box(0.6, 12, 0.6, 0, top + 6, S(0.05), '#e8e8e8')); // foremast
    if (type === 'container') {
      const cols = ['#a3342a', '#2c5c8a', '#c8a03a', '#3a7a4a', '#d9d9d4', '#7a3f7a', '#d0702a', '#4b4f54', '#1f6b78', '#8c8c86'];
      for (let z = S(0.12); z < sz - sd / 2 - 8; z += 14) {
        const hb = hull.halfAt((z + L / 2) / L) * 0.92;
        P.push(box(hb * 2, 1.0, 0.6, 0, top + 0.5, z - 0.9, '#5d5f5c')); // hatch coaming
        for (let x = -hb + 1.3; x < hb - 1.2; x += 2.5) {
          const n = 2 + Math.floor(rnd() * 6);
          for (let k = 0; k < n; k++) P.push(box(2.42, 2.55, 12.1, x, top + 1 + k * 2.6 + 1.3, z + 6, cols[Math.floor(rnd() * cols.length)]));
        }
        P.push(box(hb * 2, 8, 0.5, 0, top + 5, z + 13, '#e6c419')); // lashing bridge
      }
    } else if (type === 'tanker') {
      P.push(box(1.4, 1.4, L * 0.66, 0, top + 1.6, S(0.45), '#6c7a5e'), box(2.2, 0.15, L * 0.66, 0, top + 2.5, S(0.45), '#7d8a6c')); // pipe rack and catwalk
      for (let s = 0.12; s < 0.76; s += 0.055) { P.push(box(B * 0.72, 0.6, 0.6, 0, top + 0.6, S(s), '#6c7a5e')); P.push(cylG(0.8, 0.8, 1.6, B * 0.25, top + 0.8, S(s), '#6c7a5e')); }
      P.push(box(B * 0.8, 2.4, 6, 0, top + 1.2, S(0.47), '#6c7a5e')); // manifold
      for (const sx of [-1, 1]) crane(P, sx * B * 0.3, top, S(0.47), 6, 14, sx * 1.4, '#e6e1d4');
    } else {
      for (let s = 0.13; s < 0.75; s += 0.12) P.push(box(B * 0.72, 2.4, L * 0.09, 0, top + 1.2, S(s), '#5a6f3a'), box(B * 0.74, 0.3, L * 0.092, 0, top + 2.45, S(s), '#4d6133'));
      for (let s = 0.19; s < 0.75; s += 0.12) crane(P, B * 0.22 * (s * 10 % 2 > 1 ? 1 : -1), top, S(s), 10, 24, 3.4, '#d6b028');
    }
  } else if (type === 'cruise' || type === 'ferry') {
    anchor();
    const decks = type === 'cruise' ? 10 : 5, base = top;
    // hull windows / portholes
    for (let r = 0; r < 2; r++) for (const sx of [-1, 1]) P.push(box(0.06, 0.8, L * 0.7, sx * (hull.halfAt(0.5) + 0.03), top - 2 - r * 2.6, S(0.5), '#1c2630'));
    for (let i = 0; i < decks; i++) {
      const w = B * (0.98 - i * 0.02), s0 = 0.1 + i * 0.012, s1 = type === 'cruise' ? 0.9 - i * 0.012 : 0.85, len = (s1 - s0) * L, y = base + i * 2.9 + 1.45;
      P.push(box(w, 2.9, len, 0, y, S((s0 + s1) / 2), '#f4f4f0'));
      if (i >= 1) for (const sx of [-1, 1]) { // balconies: dark glazing with white dividers
        P.push(box(0.08, 1.7, len * 0.98, sx * (w / 2 + 0.04), y + 0.15, S((s0 + s1) / 2), i < 3 ? '#26323c' : '#3b5566'));
        if (type === 'cruise' && i >= 3 && i < decks - 2) for (let k = 0; k < len; k += 9) P.push(box(0.3, 2.9, 0.15, sx * (w / 2 + 0.15), y, S(s0) + k, '#f4f4f0'));
      }
      P.push(box(w * 0.9, 1.5, 0.08, 0, y + 0.2, S(s0) - 0.04, '#1c2630')); // forward-facing windows
    }
    const topY = base + decks * 2.9;
    if (type === 'cruise') {
      for (let k = 0; k < 9; k++) for (const sx of [-1, 1]) lifeboat(P, sx * (B / 2 - 0.4), base + 3 * 2.9 + 1.4, S(0.3 + k * 0.045), 10, '#f2a71a');
      P.push(box(B * 0.5, 0.3, 18, 0, topY + 0.15, S(0.55), '#3fa5d8'), box(B * 0.3, 0.3, 10, 0, topY + 0.15, S(0.4), '#3fa5d8')); // pools
      P.push(box(B * 0.92, 1.2, 0.2, 0, topY + 0.6, S(0.6), '#e8e8e8')); // windscreen
      const fz = S(0.72); P.push(profG([[-8, 0], [8, 0], [6, 10], [-5, 12]], 7, 0, '#1f5f8a').translate(0, topY, fz)); // raked funnel
      P.push(box(B * 1.08, 3, 5, 0, base + (decks - 2) * 2.9, S(0.14), '#f4f4f0')); // bridge wings
      P.push(box(B * 1.06, 1.3, 0.1, 0, base + (decks - 2) * 2.9 + 0.3, S(0.14) - 2.55, '#1c2630'));
      radarMast(P, 0, topY, S(0.2), 8, 1.4);
    } else {
      for (let k = 0; k < 4; k++) for (const sx of [-1, 1]) lifeboat(P, sx * (B / 2 - 0.2), base + 2 * 2.9 + 1.4, S(0.35 + k * 0.1), 8);
      P.push(box(B * 0.7, 2.8, L * 0.08, 0, base - 3, S(0.985), '#c0c4c6')); // stern ramp door
      for (const sz of [0.55, 0.65]) funnel(P, 0, topY, S(sz), 4, 7, 6, '#f0f0ea', '#c8352c');
      radarMast(P, 0, topY, S(0.25), 6, 1);
      P.push(box(B * 1.02, 2.6, 4, 0, topY - 1.4, S(0.13), '#f0f0ea'));
    }
  } else if (type === 'fishing') {
    winBlock(P, B * 0.62, 2.6, 6, 0, top + 1.3, S(0.35), '#f0efe8', { rows: 1, band: 0.4 });
    winBlock(P, B * 0.5, 1.8, 3.5, 0, top + 3.5, S(0.33), '#f0efe8', { rows: 1, band: 0.5 });
    P.push(box(0.3, 9, 0.3, 0, top + 4.5, S(0.25), '#333'), box(3, 0.2, 0.2, 0, top + 7.5, S(0.25), '#333'));
    P.push(box(0.3, 6, 0.3, B * 0.42, top + 3, S(0.93), '#c84a1a'), box(0.3, 6, 0.3, -B * 0.42, top + 3, S(0.93), '#c84a1a'), box(B * 0.9, 0.35, 0.35, 0, top + 6, S(0.93), '#c84a1a')); // A-frame gantry
    P.push(cylG(0.9, 0.9, B * 0.6, 0, top + 1.2, S(0.75), '#4a6a3a', 'x', 12)); // net drum
    bulwark(0.04, 0.96, 0.9, hullC);
  } else if (type === 'yacht') {
    P.push(profG([[-3, 0], [2.5, 0], [2, 0.9], [-1.5, 1.1]], B * 0.5, 0, '#f4f4f0').translate(0, top, 0.5));
    P.push(box(B * 0.42, 0.35, 0.05, 0, top + 0.6, -1.5, '#1c2630'));
    P.push(cylG(0.08, 0.1, 17, 0, top + 8.5, -1, '#cfd3d6'), cylG(0.06, 0.06, 5.5, 0, top + 2.0, 1.75, '#cfd3d6', 'z'));
    const sail = new THREE.BufferGeometry(); sail.setAttribute('position', new THREE.Float32BufferAttribute([0, top + 2.1, -0.9, 0, top + 17, -1, 0, top + 2.1, 4.5], 3));
    const jib = new THREE.BufferGeometry(); jib.setAttribute('position', new THREE.Float32BufferAttribute([0, top + 1, -6.5, 0, top + 15, -1.2, 0, top + 1.2, -1.6], 3));
    for (const sg of [sail, jib]) { const two = new THREE.BufferGeometry(); const a = sg.attributes.position.array; two.setAttribute('position', new THREE.Float32BufferAttribute([...a, a[0], a[1], a[2], a[6], a[7], a[8], a[3], a[4], a[5]], 3)); two.computeVertexNormals(); P.push(colorize(two, '#f7f6f0')); }
    P.push(box(0.05, 0.6, 9, B * 0.45, top + 0.5, 0, '#cfd3d6'), box(0.05, 0.6, 9, -B * 0.45, top + 0.5, 0, '#cfd3d6')); // guard rails
  } else { // warships
    const s = L / 155, big = type === 'destroyer', patrol = type === 'patrol';
    anchor();
    if (patrol) {
      gunMount(P, 0, top, S(0.2), 0.45, -1, grey);
      winBlock(P, B * 0.6, 3, L * 0.2, 0, top + 1.5, S(0.45), grey, { rows: 1, band: 0.35 });
      P.push(profG([[-L * 0.06, 0], [L * 0.06, 0], [L * 0.04, 2.2], [-L * 0.03, 2.2]], B * 0.5, 0, grey).translate(0, top + 3, S(0.42)));
      P.push(box(B * 0.45, 0.8, 0.1, 0, top + 4.2, S(0.42) - L * 0.035, '#1c2630'));
      radarMast(P, 0, top + 5.2, S(0.47), 4, 0.6, dgrey);
      P.push(box(2.6, 1.2, 7, 0, top + 0.6, S(0.8), '#2b2e30')); // RHIB
      ciws(P, 0, top, S(0.9), 0.5);
    } else {
      // forecastle: gun, VLS, then the superstructure block with SPY faces and the mast, funnels, hangar, flight deck
      gunMount(P, 0, top, S(0.13), 1.0 * s, -1, grey);
      P.push(box(B * 0.3, 0.3, L * 0.07, 0, top + 0.15, S(0.21), '#3d4347')); // forward VLS
      for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) P.push(box(B * 0.3 / 4 - 0.25, 0.32, L * 0.07 / 8 - 0.25, -B * 0.15 + (j + 0.5) * B * 0.3 / 4, top + 0.17, S(0.21) - L * 0.035 + (i + 0.5) * L * 0.07 / 8, '#2b2f32'));
      const bz = S(0.36), bl = L * (big ? 0.2 : 0.18), bw = B * 0.7;
      P.push(profG([[-bl / 2, 0], [bl / 2, 0], [bl / 2, 7 * s], [-bl / 2 + 4 * s, 7 * s]], bw, 0, grey).translate(0, top, bz));
      P.push(profG([[-bl * 0.32, 0], [bl * 0.3, 0], [bl * 0.3, 4 * s], [-bl * 0.32 + 3 * s, 4 * s]], bw * 0.78, 0, grey).translate(0, top + 7 * s, bz - bl * 0.12));
      P.push(box(bw * 0.7, 1.1 * s, 0.12, 0, top + 9.2 * s, bz - bl * 0.12 - bl * 0.32 + 3 * s - 0.1, '#1c2630')); // bridge windows
      for (const sx of [-1, 1]) P.push(box(B * 0.95, 2 * s, 3 * s, 0, top + 9 * s, bz - bl * 0.3, grey)); // bridge wings
      if (big) { // AN/SPY-1 octagonal array faces
        for (const sx of [-1, 1]) { const g = new THREE.CircleGeometry(2.4 * s, 8); g.rotateY(sx * Math.PI / 2 + sx * -0.5); g.translate(sx * (bw / 2 - 0.4), top + 8.6 * s, bz - bl * 0.32); P.push(colorize(g, '#40474c')); }
        for (const sx of [-1, 1]) { const g = new THREE.CircleGeometry(2.4 * s, 8); g.rotateY(sx * Math.PI / 2 + sx * 0.5); g.translate(sx * (bw / 2 - 0.4), top + 8.6 * s, bz + bl * 0.36); P.push(colorize(g, '#40474c')); }
      } else P.push(box(bw * 0.6, 3 * s, 3 * s, 0, top + 12 * s, bz, dgrey));
      // lattice-look main mast with yards and domes
      const mz = bz + bl * 0.05, my = top + 11 * s;
      P.push(profG([[-2.4 * s, 0], [2.4 * s, 0], [0.6 * s, 14 * s], [-0.6 * s, 14 * s]], 2.4 * s, 0, dgrey).translate(0, my, mz));
      for (const k of [0.45, 0.7]) P.push(box(9 * s * (1.2 - k), 0.35 * s, 0.35 * s, 0, my + 14 * s * k, mz, dgrey));
      P.push(box(5 * s, 0.4 * s, 1.2 * s, 0, my + 14.5 * s, mz, '#2a2a2a'), sphG(0.9 * s, 0, my + 15.8 * s, mz, '#e8eaea'));
      // funnels (two on a destroyer), boats, harpoon canisters, aft superstructure and hangar
      const fz = [S(0.5), ...(big ? [S(0.62)] : [])];
      for (const z of fz) { P.push(profG([[-3 * s, 0], [3 * s, 0], [2.4 * s, 6 * s], [-2.4 * s, 6 * s]], 4.2 * s, 0, grey).translate(0, top + 4 * s, z)); P.push(box(3.4 * s, 0.6 * s, 3.4 * s, 0, top + 10.3 * s, z, '#1b1b1b')); }
      P.push(box(bw * 0.9, 4 * s, L * 0.22, 0, top + 2 * s, S(0.56), grey));
      for (const sx of [-1, 1]) { P.push(box(2.4 * s, 1.1 * s, 7 * s, sx * (bw / 2 + 1.4 * s), top + 3.4 * s, S(0.55), '#2b2e30')); P.push(box(0.2, 2.6 * s, 0.2, sx * (bw / 2 + 0.4 * s), top + 4.6 * s, S(0.53), dgrey)); }
      for (let i = 0; i < 4; i++) P.push(cylG(0.35 * s, 0.35 * s, 4 * s, (i - 1.5) * 0.85 * s, top + 4.6 * s, S(0.66), '#6e7679', 'z', 8));
      ciws(P, 0, top + 4 * s, S(0.3) + bl * 0.6, 0.9 * s); ciws(P, 0, top + 6 * s, S(0.74), 0.9 * s);
      P.push(box(B * 0.3, 0.3, L * 0.05, 0, top + 0.15, S(0.72), '#3d4347')); // aft VLS
      const hz = S(0.78); winBlock(P, bw, 6 * s, L * 0.08, 0, top + 3 * s, hz, grey, { rows: 0 });
      P.push(box(bw * 0.8, 5 * s, 0.1, 0, top + 2.6 * s, hz + L * 0.04 + 0.05, '#5a6064')); // hangar doors
      // flight deck with markings
      const fdz = S(0.9);
      P.push(box(B * 0.4, 0.05, 0.4, 0, top + 0.05, fdz, '#f0f0f0'));
      for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; P.push(box(0.4, 0.06, 1.2, Math.cos(a) * 5 * s, top + 0.06, fdz + Math.sin(a) * 5 * s, '#e8e8e8')); }
      P.push(box(0.4, 0.06, L * 0.15, 0, top + 0.06, fdz, '#f0d020'));
      bulwark(0.03, 0.12, 1.2, grey);
    }
  }
  return new THREE.Mesh(merge(P), vcMat);
}

// ---------------- road vehicles ----------------
// Each geometry: body in white (tinted per instance), glass and tyres dark, lights. Front is -Z.
function wheelSet(P, xs, zs, r, w) { for (const x of xs) for (const z of zs) { P.push(cylG(r, r, w, x, r, z, '#151515', 'x', 12), cylG(r * 0.55, r * 0.55, w + 0.02, x, r, z, '#8a8f94', 'x', 10)); } }
function carLights(P, w, y, zf, zr) {
  for (const s of [-1, 1]) { P.push(box(w * 0.18, 0.12, 0.05, s * w * 0.36, y, zf - 0.02, '#fff8e0'), box(w * 0.16, 0.12, 0.05, s * w * 0.36, y, zr + 0.02, '#b01818')); }
}
const CARS = {
  sedan: () => { const P = []; P.push(profG([[-2.25, 0.35], [2.25, 0.35], [2.3, 0.95], [1.2, 1.0], [0.6, 1.42], [-0.7, 1.42], [-1.35, 0.98], [-2.25, 0.9]], 1.78, 0, '#ffffff'));
    for (const s of [-1, 1]) P.push(profG([[0.55, 1.0], [1.05, 1.0], [0.55, 1.36], [-0.65, 1.36], [-1.15, 1.0]], 0.02, s * 0.9, '#1c2630'));
    P.push(profG([[-1.33, 0.99], [-0.72, 1.4], [-0.6, 1.4], [-1.2, 0.99]], 1.6, 0, '#1c2630'), profG([[1.18, 1.0], [0.62, 1.4], [0.5, 1.4], [1.05, 1.0]], 1.6, 0, '#1c2630'));
    wheelSet(P, [-0.8, 0.8], [-1.35, 1.4], 0.32, 0.22); carLights(P, 1.78, 0.8, -2.25, 2.25); return P; },
  hatch: () => { const P = []; P.push(profG([[-1.95, 0.35], [1.95, 0.35], [1.95, 1.0], [1.7, 1.45], [-0.5, 1.45], [-1.2, 0.95], [-1.95, 0.85]], 1.7, 0, '#ffffff'));
    for (const s of [-1, 1]) P.push(profG([[-0.5, 1.0], [1.6, 1.0], [1.6, 1.38], [-0.45, 1.38], [-1.0, 1.0]], 0.02, s * 0.86, '#1c2630'));
    P.push(profG([[-1.18, 0.97], [-0.52, 1.43], [-0.42, 1.43], [-1.05, 0.97]], 1.52, 0, '#1c2630'));
    wheelSet(P, [-0.76, 0.76], [-1.2, 1.25], 0.3, 0.2); carLights(P, 1.7, 0.8, -1.95, 1.95); return P; },
  suv: () => { const P = []; P.push(profG([[-2.4, 0.45], [2.4, 0.45], [2.4, 1.15], [2.25, 1.85], [-0.8, 1.85], [-1.6, 1.2], [-2.4, 1.1]], 1.9, 0, '#ffffff'));
    for (const s of [-1, 1]) P.push(profG([[-0.8, 1.25], [2.1, 1.25], [2.1, 1.75], [-0.75, 1.75], [-1.45, 1.25]], 0.02, s * 0.96, '#1c2630'));
    P.push(profG([[-1.58, 1.22], [-0.82, 1.82], [-0.72, 1.82], [-1.45, 1.22]], 1.72, 0, '#1c2630'));
    wheelSet(P, [-0.85, 0.85], [-1.45, 1.5], 0.4, 0.26); carLights(P, 1.9, 1.0, -2.4, 2.4); P.push(box(1.3, 0.06, 1.8, 0, 1.9, 0.6, '#2a2a2a')); return P; },
  pickup: () => { const P = []; P.push(profG([[-2.7, 0.5], [2.7, 0.5], [2.7, 1.2], [-1.7, 1.2], [-2.7, 1.15]], 1.95, 0, '#ffffff'));
    P.push(profG([[-1.7, 1.2], [0.4, 1.2], [0.4, 1.95], [-0.95, 1.95]], 1.85, 0, '#ffffff'));
    for (const s of [-1, 1]) P.push(profG([[-1.55, 1.3], [0.3, 1.3], [0.3, 1.85], [-0.95, 1.85]], 0.02, s * 0.94, '#1c2630'));
    P.push(box(1.8, 0.1, 2.2, 0, 1.15, 1.5, '#2a2a2a')); wheelSet(P, [-0.88, 0.88], [-1.7, 1.75], 0.42, 0.28); carLights(P, 1.95, 1.0, -2.7, 2.7); return P; },
  van: () => { const P = []; P.push(profG([[-2.6, 0.4], [2.6, 0.4], [2.6, 2.45], [-1.6, 2.45], [-2.5, 1.3], [-2.6, 1.1]], 2.0, 0, '#ffffff'));
    for (const s of [-1, 1]) P.push(profG([[-1.55, 1.4], [-0.5, 1.4], [-0.5, 2.1], [-1.45, 2.1], [-2.2, 1.4]], 0.02, s * 1.01, '#1c2630'));
    P.push(profG([[-2.48, 1.3], [-1.62, 2.35], [-1.52, 2.35], [-2.35, 1.3]], 1.84, 0, '#1c2630'));
    wheelSet(P, [-0.9, 0.9], [-1.65, 1.75], 0.36, 0.24); carLights(P, 2.0, 0.95, -2.6, 2.6); return P; },
  bus: () => { const P = []; P.push(box(2.55, 2.75, 12, 0, 1.75, 0, '#ffffff'));
    for (const s of [-1, 1]) P.push(box(0.03, 1.0, 10.6, s * 1.28, 2.25, 0.3, '#1c2630'));
    P.push(box(2.3, 1.5, 0.03, 0, 2.0, -6.01, '#1c2630'), box(2.0, 0.35, 0.04, 0, 2.95, -6.02, '#111'), box(2.4, 0.2, 11.5, 0, 3.18, 0, '#d8d8d8'));
    wheelSet(P, [-1.05, 1.05], [-3.9, 3.6], 0.5, 0.32); carLights(P, 2.55, 0.85, -6, 6); return P; },
  boxtruck: () => { const P = []; P.push(box(2.4, 2.3, 2.2, 0, 1.75, -3.0, '#ffffff'), box(2.5, 2.9, 6.0, 0, 2.15, 1.3, '#e6e6e6'));
    P.push(box(2.2, 1.0, 0.03, 0, 2.2, -4.11, '#1c2630'), box(2.3, 0.3, 9, 0, 0.7, -0.4, '#2a2a2a'));
    for (const s of [-1, 1]) P.push(box(0.03, 0.8, 1.0, s * 1.21, 2.2, -3.2, '#1c2630'));
    wheelSet(P, [-1.0, 1.0], [-3.0, 2.2, 3.4], 0.5, 0.3); carLights(P, 2.4, 1.0, -4.1, 4.3); return P; },
  semi: () => { const P = []; P.push(box(2.5, 2.9, 2.4, 0, 2.2, -7.2, '#ffffff'), box(2.45, 0.6, 1.6, 0, 1.0, -8.5, '#ffffff'), box(2.5, 3.0, 13.4, 0, 2.6, 0.8, '#dcdcdc'));
    P.push(box(2.3, 1.1, 0.03, 0, 2.8, -8.41, '#1c2630'), box(2.3, 0.4, 16.5, 0, 0.8, -0.6, '#222'), box(1.6, 0.15, 0.15, 0, 1.3, -9.32, '#bbb'));
    for (const s of [-1, 1]) P.push(cylG(0.13, 0.13, 2.0, s * 1.0, 4.4, -6.4, '#9a9fa4'));
    wheelSet(P, [-1.05, 1.05], [-8.0, -5.6, -4.4, 5.2, 6.4], 0.52, 0.3); carLights(P, 2.5, 1.1, -9.3, 7.5); return P; },
};
// [type, share of traffic, fixed colour or null for the random paint palette]
export const CAR_TYPES = [['sedan', 0.32, null], ['hatch', 0.18, null], ['suv', 0.2, null], ['pickup', 0.08, null], ['van', 0.08, null], ['bus', 0.04, '#f2c21a'], ['boxtruck', 0.06, null], ['semi', 0.04, null]];
export function carGeometries() { const out = {}; for (const [k] of CAR_TYPES) out[k] = merge(CARS[k]()); return out; }
export function carGeometry() { return carGeometries().sedan; }
// rail vehicles: locomotive and coach / freight wagon (front -Z), on 1.435 m gauge
export function trainGeometries() {
  const bogies = (P, L) => { for (const z of [-L * 0.36, L * 0.36]) { P.push(box(2.2, 0.6, 2.8, 0, 0.6, z, '#2a2a2a')); for (const zz of [-0.9, 0.9]) for (const x of [-0.72, 0.72]) P.push(cylG(0.46, 0.46, 0.14, x, 0.46, z + zz, '#3a3a3a', 'x', 10)); } };
  const loco = []; loco.push(profG([[-9.5, 1.1], [9.5, 1.1], [9.5, 4.1], [-8.6, 4.1], [-9.5, 3.1]], 2.9, 0, '#ffffff'));
  loco.push(box(2.6, 1.1, 0.04, 0, 3.3, -9.3, '#1c2630'), box(2.95, 0.3, 19, 0, 1.15, 0, '#2a2a2a'), box(1.4, 0.3, 4, 0, 4.25, 2, '#5a5f64'));
  for (const s of [-1, 1]) loco.push(box(0.03, 0.5, 14, s * 1.46, 3.1, 1.5, '#3a4048'), box(0.25, 0.2, 0.05, s * 0.9, 1.8, -9.52, '#fff8e0'));
  bogies(loco, 19);
  const coach = []; coach.push(box(2.85, 2.9, 22, 0, 2.55, 0, '#ffffff'), box(2.7, 0.35, 21.5, 0, 4.15, 0, '#bfc3c6'));
  for (const s of [-1, 1]) coach.push(box(0.03, 0.85, 20, s * 1.43, 2.95, 0, '#1c2630'), box(0.03, 2.0, 1.1, s * 1.43, 2.3, -9.8, '#59606a'), box(0.03, 2.0, 1.1, s * 1.43, 2.3, 9.8, '#59606a'));
  coach.push(box(2.9, 0.3, 22, 0, 1.1, 0, '#2a2a2a')); bogies(coach, 22);
  return { loco: merge(loco), coach: merge(coach) };
}

// ---------------- military ground vehicles ----------------
export function buildVehicle(kind) {
  const P = [], olive = '#4f5638', olive2 = '#5a6240', dark = '#2a2a24', metal = '#3d4230';
  const roadWheels = (n, x0, len, r, y = r) => { for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const z = -len / 2 + len * i / (n - 1); P.push(cylG(r, r, 0.28, s * x0, y, z, '#2e3226', 'x', 12), cylG(r * 0.45, r * 0.45, 0.32, s * x0, y, z, '#5a6046', 'x', 8)); } };
  const track = (x0, len, h, w = 0.62) => { for (const s of [-1, 1]) { P.push(box(w, 0.12, len + 0.6, s * x0, h + 0.06, 0, dark), box(w, 0.12, len, s * x0, 0.06, 0, dark)); for (const e of [-1, 1]) P.push(cylG(h / 2, h / 2, w, s * x0, h / 2, e * (len / 2 + 0.25), dark, 'x', 12)); } };
  const truckBase = (len, w, axles, cabCol = olive2) => {
    P.push(box(w * 0.9, 0.5, len, 0, 1.0, 0, '#2d3028'));
    P.push(profG([[-len / 2, 0.9], [-len / 2 + 2.6, 0.9], [-len / 2 + 2.6, 3.0], [-len / 2 + 0.6, 3.0], [-len / 2, 2.2]], w, 0, cabCol));
    P.push(profG([[-len / 2 + 0.05, 2.2], [-len / 2 + 0.6, 2.95], [-len / 2 + 0.7, 2.95], [-len / 2 + 0.15, 2.2]], w * 0.86, 0, '#1c2630'));
    for (const s of [-1, 1]) P.push(box(0.03, 0.6, 0.9, s * (w / 2 + 0.01), 2.45, -len / 2 + 1.6, '#1c2630'));
    for (const z of axles) for (const s of [-1, 1]) P.push(cylG(0.58, 0.58, 0.45, s * (w / 2 - 0.15), 0.58, z, '#1b1b18', 'x', 14), cylG(0.3, 0.3, 0.5, s * (w / 2 - 0.15), 0.58, z, '#4b5236', 'x', 8));
  };
  if (kind === 'tank') { // main battle tank: sloped glacis, skirts, road wheels, angular turret, long gun
    P.push(profG([[-3.9, 0.55], [3.5, 0.55], [3.8, 1.9], [-1.6, 1.95], [-3.9, 1.35]], 3.5, 0, olive));
    roadWheels(7, 1.45, 5.6, 0.38); track(1.45, 6.4, 0.8);
    for (const s of [-1, 1]) P.push(box(0.08, 0.7, 6.8, s * 1.82, 1.25, -0.1, olive2), box(0.6, 0.25, 7.2, s * 1.5, 1.85, 0, olive)); // side skirts, fenders
    P.push(profG([[-2.4, 0], [1.9, 0], [2.1, 0.75], [1.5, 1.05], [-1.8, 1.05], [-2.4, 0.6]], 3.3, 0, olive2).translate(0, 1.95, -0.1)); // turret
    P.push(box(0.9, 0.7, 0.4, 0, 2.4, -2.5, olive2), cylG(0.18, 0.2, 5.6, 0, 2.45, -5.4, metal, 'z', 10), cylG(0.27, 0.27, 0.9, 0, 2.45, -4.6, metal, 'z', 10)); // mantlet, gun, fume extractor
    P.push(cylG(0.38, 0.42, 0.35, 0.75, 3.15, 0.2, olive2), cylG(0.05, 0.05, 1.1, 0.75, 3.5, -0.3, dark, 'z', 6)); // commander cupola + MG
    P.push(box(0.5, 0.35, 0.45, -0.85, 3.12, -0.4, '#3a3f2c')); // sight
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) P.push(cylG(0.07, 0.07, 0.35, s * (1.35 - i * 0.12), 2.6, -1.95, dark, 'z', 6)); // smoke launchers
    P.push(box(3.0, 0.55, 0.9, 0, 2.3, 1.95, '#454b33')); // bustle rack
    P.push(box(2.8, 0.25, 1.2, 0, 2.0, 3.0, '#3a3f2c'), cylG(0.25, 0.25, 2.6, 0, 2.0, 3.85, '#3a3f2c', 'x', 10)); // engine deck, fuel drum
  } else if (kind === 'truck') { // 6x6 cargo truck with canvas cover
    truckBase(8.6, 2.5, [-3.0, 1.5, 3.0]);
    P.push(box(2.5, 0.25, 5.6, 0, 1.35, 1.3, olive2));
    for (const s of [-1, 1]) P.push(box(0.06, 0.6, 5.6, s * 1.22, 1.75, 1.3, olive2));
    const cv = new THREE.CylinderGeometry(1.25, 1.25, 5.6, 14, 1, false, -Math.PI / 2, Math.PI); cv.rotateX(Math.PI / 2); cv.translate(0, 2.0, 1.3); P.push(colorize(cv, '#5d6347'));
    P.push(box(2.5, 1.0, 0.06, 0, 1.6, 4.1, '#5d6347'), box(1.6, 0.5, 0.2, 0, 1.4, -4.35, '#2d3028'));
  } else if (kind === 'sam') { // SAM launcher truck: cab, 4 canisters raised at 50°, outriggers, generator
    truckBase(10, 2.7, [-3.4, -1.9, 2.4, 3.9]);
    P.push(box(2.6, 1.0, 1.8, 0, 1.75, -1.8, olive2));
    const can = []; for (const x of [-0.55, 0.55]) for (const y of [0, 1.0]) can.push(box(0.95, 0.95, 6.2, x, y, -3.1, '#5d6544'), box(0.98, 0.98, 0.1, x, y, -6.2, '#3a3f2c'));
    const cg = merge(can); cg.rotateX(0.85); cg.translate(0, 2.2, 3.6); P.push(cg);
    P.push(box(2.0, 0.6, 2.0, 0, 1.55, 3.6, '#454b33'));
    for (const s of [-1, 1]) for (const z of [-3.6, 3.8]) P.push(box(0.9, 0.15, 0.25, s * 1.7, 0.6, z, dark), box(0.15, 0.6, 0.15, s * 2.1, 0.35, z, dark));
  } else if (kind === 'radar') { // search radar: truck with a folding mast and a planar array
    truckBase(9, 2.6, [-3, 1.8, 3.2]);
    P.push(box(2.6, 2.2, 4.6, 0, 2.3, 1.6, '#5a6240'));
    for (const s of [-1, 1]) P.push(box(0.03, 0.4, 0.8, s * 1.31, 2.8, 0.6, '#1c2630'));
    P.push(cylG(0.25, 0.3, 3.2, 0, 5.0, 2.4, '#3d4230'), box(1.0, 0.6, 1.0, 0, 6.7, 2.4, '#3d4230'));
    P.push(box(6.0, 2.6, 0.35, 0, 7.9, 2.4, '#8f977c'), box(5.6, 2.2, 0.05, 0, 7.9, 2.2, '#6d745d'));
    for (let i = 0; i < 6; i++) P.push(box(0.04, 2.2, 0.06, -2.5 + i, 7.9, 2.18, '#5d6450'));
    P.push(box(1.4, 1.0, 1.4, 0.4, 3.9, 0.2, '#454b33'));
  } else if (kind === 'aaa') { // self-propelled AA gun: tracked hull, turret with four barrels and a dish radar
    P.push(profG([[-3.3, 0.5], [3.0, 0.5], [3.3, 1.5], [-2.0, 1.55], [-3.3, 1.2]], 3.1, 0, olive));
    roadWheels(6, 1.3, 4.6, 0.36); track(1.3, 5.4, 0.75, 0.5);
    P.push(profG([[-1.6, 0], [1.5, 0], [1.7, 0.75], [1.1, 1.1], [-1.4, 1.1]], 2.7, 0, olive2).translate(0, 1.55, 0.3));
    for (const x of [-0.45, 0.45]) for (const y of [0, 0.32]) P.push(cylG(0.06, 0.07, 3.2, x, 2.2 + y, -2.4, '#222', 'z', 6));
    P.push(box(1.4, 0.75, 0.4, 0, 2.3, -0.9, olive2));
    P.push(cylG(0.15, 0.15, 0.7, 0, 3.0, 1.0, '#333'), cylG(0.95, 0.65, 0.3, 0, 3.6, 1.0, '#9aa08a', 'z', 16));
  }
  return new THREE.Mesh(merge(P), vcMat);
}

// shared helpers for vehmodels.js
export { box, colorize, cylG, sphG, profG, wheelSet, vcMat, merge, CARS };
