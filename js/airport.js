// Airport ground layout: taxiways, aprons, terminals and stands (gates) with jet bridges and docking guidance
// displays, from OpenStreetMap (aeroway=*) where the airport is mapped. Where it isn't, a terminal, an apron, a
// parallel taxiway and gates are generated beside the longest runway. Also the taxi router: shortest paths over
// the taxiway graph, used by ground control.
// Geometry is kept in an airport frame (metres east / south of the airport reference point). Because the world
// frame is a plain equirectangular projection too, the airport frame maps into it with one offset and an x scale.
import * as THREE from 'three';
import * as W from './world.js';
import { overpassQuery } from './osm.js';
import { AIRCRAFT } from './data.js';
import { buildAircraft } from './models.js';

const D2R = Math.PI / 180, MPD = 6378137 * D2R;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = t => t * t * (3 - 2 * t);
const wrapLon = l => ((l + 540) % 360 + 360) % 360 - 180;

function segProj(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 > 1e-9 ? clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1) : 0;
  const x = ax + dx * t, z = az + dz * t;
  return { t, x, z, d: Math.hypot(px - x, pz - z) };
}
function inPoly(x, z, p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { if (((p[i][1] > z) !== (p[j][1] > z)) && (x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0])) c = !c; } return c; }
function polyDist(x, z, p) {
  let best = { d: 1e12, x: 0, z: 0, i: 0 };
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], r = segProj(x, z, a[0], a[1], b[0], b[1]); if (r.d < best.d) best = { d: r.d, x: r.x, z: r.z, i }; }
  best.inside = p.length > 2 && inPoly(x, z, p);
  return best;
}
const bbox = p => { let x0 = 1e12, x1 = -1e12, z0 = 1e12, z1 = -1e12; for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, z0, x1, z1]; };
const area = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a / 2); };
const lerpAng = (a, b, t) => a + ((((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) * t;

// triangle soup with colours (and optional uvs)
class Acc {
  constructor(uv) { this.p = []; this.c = []; this.u = uv ? [] : null; }
  tri(a, b, c, col, ua, ub, uc) { this.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.c.push(col.r, col.g, col.b); if (this.u) this.u.push(...(ua || [0, 0]), ...(ub || [0, 0]), ...(uc || [0, 0])); }
  quad(a, b, c, d, col, uv) { this.tri(a, b, c, col, uv && uv[0], uv && uv[1], uv && uv[2]); this.tri(a, c, d, col, uv && uv[0], uv && uv[2], uv && uv[3]); }
  mesh(mat) {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.u) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; return m;
  }
}
// text cells on one canvas
class Atlas {
  constructor(cols, rows, cw, ch) { this.c = document.createElement('canvas'); this.c.width = cols * cw; this.c.height = rows * ch; this.x = this.c.getContext('2d'); Object.assign(this, { cols, rows, cw, ch, n: 0, map: new Map() }); }
  add(key, draw) {
    if (this.map.has(key)) return this.map.get(key);
    if (this.n >= this.cols * this.rows) return this.map.values().next().value;
    const i = this.n++, cx = (i % this.cols) * this.cw, cy = Math.floor(i / this.cols) * this.ch, Wd = this.c.width, H = this.c.height;
    this.x.save(); this.x.translate(cx, cy); draw(this.x, this.cw, this.ch); this.x.restore();
    const r = [(cx + 1) / Wd, 1 - (cy + this.ch - 1) / H, (cx + this.cw - 1) / Wd, 1 - (cy + 1) / H]; this.map.set(key, r); return r;
  }
  texture() { const t = new THREE.CanvasTexture(this.c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
}
const dotTex = (() => { let t = null; return () => { if (t) return t; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); t = new THREE.CanvasTexture(c); return t; }; })();

// Where the forward left (L1) door is on an aircraft, in its body frame (+X right, +Y up, -Z forward).
export function doorOf(spec, model) {
  const f = spec.geo.fus, R = f.D / 2 * (f.sx || 1);
  return new THREE.Vector3(-R - 0.05, model.eye.y - 0.3, model.eye.z + clamp(f.L * 0.085, 1.6, 5.5));
}

export class Airport {
  constructor(ap, scene) {
    this.ap = ap; this.ident = ap.ident; this.scene = scene;
    this.ref = { lat: ap.lat, lon: ap.lon }; this.cos = Math.cos(ap.lat * D2R);
    const es = ap.rws.flatMap(r => [r.e1, r.e2]).filter(v => v != null && isFinite(v)).sort((a, b) => a - b);
    this.elevKnown = es.length > 0; this.elev = es.length ? es[es.length >> 1] : 0;
    this.group = new THREE.Group(); this.group.name = 'airport ' + ap.ident; scene.add(this.group);
    this.nodes = []; this.edges = []; this.stands = []; this.terminals = []; this.aprons = []; this.holds = []; this.bridges = []; this.parked = [];
    this.rws = ap.rws.map(r => { const a = this.A(r.lat1, r.lon1), b = this.A(r.lat2, r.lon2), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { rw: r, ax: a[0], az: a[1], bx: b[0], bz: b[1], len, ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len, w: r.w }; });
    this.ready = false; this.generated = false; this.disposed = false;
    this.place();
  }
  A(lat, lon) { return [wrapLon(lon - this.ref.lon) * MPD * this.cos, -(lat - this.ref.lat) * MPD]; }
  geo(x, z) { return { lat: this.ref.lat - z / MPD, lon: this.ref.lon + x / (MPD * this.cos) }; }
  hAt(x, z) { const g = this.geo(x, z); return W.heightAt(g.lat, g.lon); }
  place() { const p = W.toLocal(this.ref.lat, this.ref.lon); this.gx = p.x; this.gz = p.z; this.sx = W.origin.cos / this.cos; this.group.position.set(p.x, 0, p.z); this.group.scale.set(this.sx, 1, 1); this.over = W.origin.ver; }
  toA(x, z) { return [(x - this.gx) / this.sx, z - this.gz]; }
  toW(x, z) { return [this.gx + x * this.sx, this.gz + z]; }
  distW(x, z) { const a = this.toA(x, z); return Math.hypot(a[0], a[1]); }
  onRunway(x, z, m = 1) { for (const R of this.rws) { const dx = x - R.ax, dz = z - R.az, al = dx * R.ux + dz * R.uz, ac = Math.abs(-dx * R.uz + dz * R.ux); if (al > -m && al < R.len + m && ac < R.w / 2 + m) return R; } return null; }

  // ---------------- loading ----------------
  async load(onStatus) {
    let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180;
    for (const r of this.ap.rws) { la0 = Math.min(la0, r.lat1, r.lat2); la1 = Math.max(la1, r.lat1, r.lat2); lo0 = Math.min(lo0, r.lon1, r.lon2); lo1 = Math.max(lo1, r.lon1, r.lon2); }
    const m = 0.014, mo = m / this.cos;
    // elevation under the airport first, so everything sits on the ground
    const ps = [], tx = Math.floor(W.lon2tx(this.ref.lon, 12)), ty = Math.floor(W.lat2ty(this.ref.lat, 12));
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) ps.push(W.loadElev(12, tx + dx, ty + dy, 0));
    await Promise.race([Promise.all(ps), new Promise(r => setTimeout(r, 8000))]);
    if (!this.elevKnown) this.elev = Math.max(W.SEA + 1, W.rawElev(this.ref.lat, this.ref.lon));
    onStatus && onStatus('Loading taxiways, terminals and gates from OpenStreetMap…');
    const bb = `${(la0 - m).toFixed(5)},${(lo0 - mo).toFixed(5)},${(la1 + m).toFixed(5)},${(lo1 + mo).toFixed(5)}`;
    const q = `[out:json][timeout:50];(way["aeroway"~"^(taxiway|taxilane|parking_position)$"](${bb});node["aeroway"~"^(parking_position|gate|holding_position)$"](${bb});way["aeroway"~"^(apron|terminal)$"](${bb});way["building"="terminal"](${bb});relation["aeroway"~"^(apron|terminal)$"](${bb}););out body geom qt;`;
    let els = [];
    try { const js = await overpassQuery(q, 'apt2:' + this.ident, 30000, Date.now() + 45000); els = js.elements || []; } catch (e) { this.osmError = true; }
    if (this.disposed) return false;
    try { this.parse(els); } catch (e) { console.warn('airport layout', e); }
    if (!this.stands.some(s => s.node != null) || this.edges.filter(e => !e.dead).length < 4) this.generate();
    this.finish();
    this.ready = true;
    return true;
  }

  // ---------------- taxi graph ----------------
  addNode(x, z) { this.nodes.push({ x, z, e: [] }); return this.nodes.length - 1; }
  link(a, b, name = '', kind = 'taxiway') {
    if (a === b || a < 0 || b < 0) return -1;
    const n = this.nodes, d = Math.hypot(n[a].x - n[b].x, n[a].z - n[b].z), ei = this.edges.length;
    this.edges.push({ a, b, d, name, kind, dead: false });
    n[a].e.push({ to: b, ei }); n[b].e.push({ to: a, ei }); return ei;
  }
  unlink(ei) { const E = this.edges[ei]; E.dead = true; for (const k of [E.a, E.b]) { const nd = this.nodes[k]; nd.e = nd.e.filter(x => x.ei !== ei); } }
  nearestEdge(x, z, skipNode = -1, maxD = 1e9, stands = false) {
    let best = null;
    for (let i = 0; i < this.edges.length; i++) {
      const E = this.edges[i]; if (E.dead || E.a === skipNode || E.b === skipNode || (!stands && E.kind === 'stand')) continue;
      const a = this.nodes[E.a], b = this.nodes[E.b], r = segProj(x, z, a.x, a.z, b.x, b.z);
      if (r.d < (best ? best.d : maxD)) best = { ...r, ei: i };
    }
    return best;
  }
  splitAt(pr) {
    const E = this.edges[pr.ei], a = this.nodes[E.a], b = this.nodes[E.b];
    if (Math.hypot(pr.x - a.x, pr.z - a.z) < 3) return E.a;
    if (Math.hypot(pr.x - b.x, pr.z - b.z) < 3) return E.b;
    const n = this.addNode(pr.x, pr.z); this.unlink(pr.ei); this.link(E.a, n, E.name, E.kind); this.link(n, E.b, E.name, E.kind); return n;
  }
  nearestNode(x, z) { let bi = -1, bd = 1e12; this.nodes.forEach((n, i) => { if (!n.e.length) return; const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; bi = i; } }); return { i: bi, d: bd }; }

  parse(els) {
    const idx = new Map(), ppW = [], ppN = [], gates = [], holdIds = [];
    const poly = g => g.filter(Boolean).map(p => this.A(p.lat, p.lon));
    for (const el of els) {
      const t = el.tags || {};
      if (el.type === 'way') {
        const g = el.geometry; if (!g || g.length < 2) continue;
        if ((t.aeroway === 'taxiway' || t.aeroway === 'taxilane') && t.area !== 'yes') {
          let prev = -1; const name = (t.ref || t.name || '').replace(/^taxiway\s+/i, '').slice(0, 8);
          for (let k = 0; k < g.length; k++) {
            if (!g[k]) { prev = -1; continue; }
            const id = el.nodes ? el.nodes[k] : null; let i = id != null ? idx.get(id) : undefined;
            if (i === undefined) { const [x, z] = this.A(g[k].lat, g[k].lon); i = this.addNode(x, z); if (id != null) idx.set(id, i); }
            if (prev >= 0) this.link(prev, i, name, t.aeroway); prev = i;
          }
        } else if (t.aeroway === 'parking_position') ppW.push({ pts: poly(g), ref: t.ref || t.name || '' });
        else if (t.aeroway === 'apron') { const p = poly(g); if (p.length >= 3) this.aprons.push(p); }
        else if (t.aeroway === 'terminal' || t.building === 'terminal') { const p = poly(g); if (p.length >= 3) this.terminals.push(p); }
      } else if (el.type === 'node') {
        const [x, z] = this.A(el.lat, el.lon), ref = t.ref || t.name || '';
        if (t.aeroway === 'parking_position') ppN.push({ x, z, ref });
        else if (t.aeroway === 'gate') gates.push({ x, z, ref });
        else if (t.aeroway === 'holding_position') holdIds.push({ id: el.id, x, z });
      } else if (el.type === 'relation' && el.members) {
        const list = t.aeroway === 'apron' ? this.aprons : this.terminals;
        for (const mb of el.members) if (mb.role === 'outer' && mb.geometry && mb.geometry.length >= 3) list.push(poly(mb.geometry));
      }
    }
    // join taxiway ends that stop just short of (or on) another taxiway without sharing a node
    const N0 = this.nodes.length;
    for (let i = 0; i < N0; i++) {
      const nd = this.nodes[i]; if (nd.e.length !== 1) continue;
      const nb = nd.e[0].to, pr = this.nearestEdge(nd.x, nd.z, i, 12); if (!pr) continue;
      const E = this.edges[pr.ei]; if (E.a === nb || E.b === nb) continue;
      const j = this.splitAt(pr); if (j !== i) this.link(i, j, this.edges[nd.e[0].ei]?.name || '', 'taxiway');
    }
    this.holds = holdIds.map(h => { let i = idx.get(h.id); if (i === undefined || !this.nodes[i].e.length) { const nn = this.nearestNode(h.x, h.z); i = nn.d < 12 ? nn.i : -1; } return i >= 0 ? { node: i } : null; }).filter(Boolean);
    // stands
    const termNear = (x, z) => { let best = null; for (const p of this.terminals) { const r = polyDist(x, z, p); if (!best || r.d < best.d) best = r; } return best; };
    const graphD = (x, z) => { const g = this.nearestEdge(x, z, -1, 500); return g ? g.d : 1e9; };
    const raw = [];
    for (const w of ppW) {
      const P = w.pts; if (P.length < 2) continue;
      const a0 = P[0], b0 = P[P.length - 1];
      const tA = termNear(a0[0], a0[1]), tB = termNear(b0[0], b0[1]);
      let stopAtEnd;
      if (tA && tB && Math.min(tA.d, tB.d) < 90 && Math.abs(tA.d - tB.d) > 3) stopAtEnd = tB.d < tA.d;
      else stopAtEnd = graphD(a0[0], a0[1]) < graphD(b0[0], b0[1]);
      const path = stopAtEnd ? P : [...P].reverse(), S = path[path.length - 1], Q = path[path.length - 2];
      let fx = S[0] - Q[0], fz = S[1] - Q[1]; const L = Math.hypot(fx, fz); if (L < 1) continue;
      raw.push({ x: S[0], z: S[1], fx: fx / L, fz: fz / L, ref: w.ref, path });
    }
    for (const n of ppN) {
      if (raw.some(s => Math.hypot(s.x - n.x, s.z - n.z) < 20)) continue;
      const tn = termNear(n.x, n.z); let fx, fz;
      if (tn && tn.d < 100 && !tn.inside) { fx = tn.x - n.x; fz = tn.z - n.z; }
      else { const g = this.nearestEdge(n.x, n.z, -1, 400); if (!g || g.d < 6) continue; fx = n.x - g.x; fz = n.z - g.z; }
      const L = Math.hypot(fx, fz); if (L < 1) continue;
      raw.push({ x: n.x, z: n.z, fx: fx / L, fz: fz / L, ref: n.ref, path: null });
    }
    if (!raw.length) for (const gt of gates) {   // only passenger gates on the terminal wall: nose 10 m off the wall
      let best = null, bp = null; for (const p of this.terminals) { const r = polyDist(gt.x, gt.z, p); if (!best || r.d < best.d) { best = r; bp = p; } }
      if (!best || best.d > 40) continue;
      const a = bp[best.i], b = bp[(best.i + 1) % bp.length]; let nx = -(b[1] - a[1]), nz = b[0] - a[0]; const L = Math.hypot(nx, nz); if (L < 1) continue; nx /= L; nz /= L;
      if (inPoly(best.x + nx * 2, best.z + nz * 2, bp)) { nx = -nx; nz = -nz; }
      raw.push({ x: best.x + nx * 10, z: best.z + nz * 10, fx: -nx, fz: -nz, ref: gt.ref, path: null });
    }
    for (const s of raw.slice(0, 320)) {
      if (this.stands.some(o => Math.hypot(o.x - s.x, o.z - s.z) < 8)) continue;
      if (!s.ref) { let bd = 60; for (const g of gates) { const d = Math.hypot(g.x - s.x, g.z - s.z); if (d < bd && g.ref) { bd = d; s.ref = g.ref; } } }
      const entry = s.path ? s.path[0] : [s.x - s.fx * 55, s.z - s.fz * 55];
      const g = this.nearestEdge(entry[0], entry[1], -1, 160);
      if (!g) { s.node = null; this.stands.push(s); continue; }
      const j = this.splitAt(g), pts = s.path ? s.path : [[s.x, s.z]];
      let prev = j;
      for (const p of pts) { if (Math.hypot(p[0] - this.nodes[prev].x, p[1] - this.nodes[prev].z) < 1) continue; const i = this.addNode(p[0], p[1]); this.link(prev, i, '', 'stand'); prev = i; }
      if (prev === j) { s.node = null; this.stands.push(s); continue; }
      s.node = prev; s.entry = j; this.stands.push(s);
    }
  }

  // No usable OSM layout: a terminal, apron and gates beside the longest runway, joined by a parallel taxiway.
  generate() {
    this.generated = true;
    this.nodes = []; this.edges = []; this.stands = []; this.holds = []; this.aprons = []; this.terminals = [];
    const R = this.rws.reduce((a, b) => (b.len > a.len ? b : a));
    let side = 1;
    const others = this.rws.filter(r => r !== R);
    if (others.length) {
      const mx = others.reduce((s, r) => s + (r.ax + r.bx) / 2, 0) / others.length - (R.ax + R.bx) / 2, mz = others.reduce((s, r) => s + (r.az + r.bz) / 2, 0) / others.length - (R.az + R.bz) / 2;
      side = (mx * -R.uz + mz * R.ux) > 0 ? -1 : 1;
    }
    const nx = -R.uz * side, nz = R.ux * side, big = R.len > 2300;
    const off = R.w / 2 + (big ? 110 : 70), P = (al, ac) => [R.ax + R.ux * al + nx * ac, R.az + R.uz * al + nz * ac];
    const nG = clamp(Math.round(R.len / 380), 3, 10), sp = big ? 64 : 44, D = big ? 105 : 72, apr0 = off + 24, apr1 = apr0 + D, tDepth = big ? 34 : 22;
    const mid = R.len / 2, span = (nG - 1) * sp, e0 = Math.min(40, R.len * 0.03), stAl = [];
    for (let i = 0; i < nG; i++) stAl.push(mid - span / 2 + i * sp);
    const conn = [e0, mid, R.len - e0], als = new Set([...conn, ...stAl]);
    for (let a = 0; a <= R.len; a += 180) als.add(a);
    const sorted = [...als].filter(a => a >= e0 && a <= R.len - e0).sort((a, b) => a - b), par = new Map();
    let prev = -1;
    for (const a of sorted) { const [x, z] = P(a, off), i = this.addNode(x, z); par.set(a, i); if (prev >= 0) this.link(prev, i, 'A', 'taxiway'); prev = i; }
    conn.forEach((a, k) => { const [x, z] = P(a, 0), i = this.addNode(x, z); this.link(i, par.get(a), ['A1', 'B', 'A2'][k], 'taxiway'); });
    stAl.forEach((a, i) => {
      const [sx, sz] = P(a, apr1 - 9), s = { x: sx, z: sz, fx: nx, fz: nz, ref: String(i + 1), path: null };
      const k = this.addNode(sx, sz); this.link(par.get(a), k, '', 'stand'); s.node = k; s.entry = par.get(a); this.stands.push(s);
    });
    this.aprons.push([P(mid - span / 2 - 50, apr0), P(mid + span / 2 + 50, apr0), P(mid + span / 2 + 50, apr1), P(mid - span / 2 - 50, apr1)]);
    const term = [P(mid - span / 2 - 30, apr1), P(mid + span / 2 + 30, apr1), P(mid + span / 2 + 30, apr1 + tDepth), P(mid - span / 2 - 30, apr1 + tDepth)];
    this.terminals.push(term); this.genTerm = { poly: term, h: big ? 16 : 10 };
  }

  finish() {
    this.stands.forEach((s, i) => { s.i = i; s.hdg = Math.atan2(s.fx, -s.fz); s.lx = s.fz; s.lz = -s.fx; if (!s.ref) s.ref = String(i + 1); s.ref = String(s.ref).slice(0, 6); });
    for (const s of this.stands) { let m = 1e9; for (const o of this.stands) if (o !== s) m = Math.min(m, Math.hypot(o.x - s.x, o.z - s.z)); s.space = m; }
    for (const s of this.stands) {   // jet bridge: a rotunda by the terminal wall, ahead and left of the nose
      if (s.node == null) continue;
      const qx = s.x + s.lx * 10 + s.fx * 3, qz = s.z + s.lz * 10 + s.fz * 3;
      let best = null; for (const p of this.terminals) { const r = polyDist(qx, qz, p); if (!best || r.d < best.d) best = r; }
      if (!best || best.inside || best.d > 40) continue;
      if ((best.x - s.x) * s.fx + (best.z - s.z) * s.fz < 2) continue;
      let dx = qx - best.x, dz = qz - best.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const rx = best.x + dx * 3, rz = best.z + dz * 3, dd = Math.hypot(rx - s.x, rz - s.z);
      if (dd < 9 || dd > 48) continue;
      let sx2 = s.x + s.lx * 7 - rx, sz2 = s.z + s.lz * 7 - rz; const sl = Math.hypot(sx2, sz2) || 1; sx2 /= sl; sz2 /= sl;
      const Ls = clamp(sl - 8, 5, 15), gy = this.elev, ry = gy + 4.4;
      s.bridge = { rx, rz, gy, ry, idx: this.bridges.length, pose: 0, target: 0, stow: { x: rx + sx2 * Ls, z: rz + sz2 * Ls, y: ry, a: Math.atan2(sx2, sz2) }, dock: null, stand: s };
      this.bridges.push(s.bridge);
    }
    this.buildZone(); this.buildMeshes(); this.buildBridges(); this.buildVdgs(); this.buildRouteLights();
  }

  // the ground the taxiways, stands and aprons cover is levelled (world.js)
  buildZone() {
    const shapes = [], BL = 110, CS = 100, cells = new Map();
    for (const E of this.edges) if (!E.dead) { const a = this.nodes[E.a], b = this.nodes[E.b]; shapes.push({ seg: [a.x, a.z, b.x, b.z], hw: E.kind === 'taxilane' ? 15 : 21 }); }
    for (const s of this.stands) shapes.push({ seg: [s.x + s.fx * 8, s.z + s.fz * 8, s.x - s.fx * 55, s.z - s.fz * 55], hw: 30 });
    for (const p of this.aprons) if (area(p) < 6e6) shapes.push({ poly: p, bb: bbox(p) });
    if (this.genTerm) shapes.push({ poly: this.genTerm.poly, bb: bbox(this.genTerm.poly) });
    let X0 = 1e12, X1 = -1e12, Z0 = 1e12, Z1 = -1e12;
    for (const sh of shapes) {
      const b = sh.seg ? [Math.min(sh.seg[0], sh.seg[2]) - sh.hw, Math.min(sh.seg[1], sh.seg[3]) - sh.hw, Math.max(sh.seg[0], sh.seg[2]) + sh.hw, Math.max(sh.seg[1], sh.seg[3]) + sh.hw] : sh.bb;
      sh.box = b;
      X0 = Math.min(X0, b[0] - BL); Z0 = Math.min(Z0, b[1] - BL); X1 = Math.max(X1, b[2] + BL); Z1 = Math.max(Z1, b[3] + BL);
      for (let cx = Math.floor((b[0] - BL) / CS); cx <= Math.floor((b[2] + BL) / CS); cx++) for (let cz = Math.floor((b[1] - BL) / CS); cz <= Math.floor((b[3] + BL) / CS); cz++) {
        const k = cx + ',' + cz; let L = cells.get(k); if (!L) cells.set(k, L = []); L.push(sh);
      }
    }
    if (!shapes.length) return;
    const ref = this.ref, cos = this.cos, gN = this.geo(0, Z0), gS = this.geo(0, Z1), gW = this.geo(X0, 0), gE = this.geo(X1, 0);
    this.zone = {
      h: this.elev, n: gN.lat, s: gS.lat, w: gW.lon, e: gE.lon,
      weight: (lat, lon) => {
        const x = wrapLon(lon - ref.lon) * MPD * cos, z = -(lat - ref.lat) * MPD, L = cells.get(Math.floor(x / CS) + ',' + Math.floor(z / CS));
        if (!L) return 0;
        let d = 1e9;
        for (const sh of L) {
          const b = sh.box; if (x < b[0] - BL || x > b[2] + BL || z < b[1] - BL || z > b[3] + BL) continue;
          let dd;
          if (sh.seg) dd = segProj(x, z, sh.seg[0], sh.seg[1], sh.seg[2], sh.seg[3]).d - sh.hw;
          else { const r = polyDist(x, z, sh.poly); dd = r.inside ? -1 : r.d; }
          if (dd < d) { d = dd; if (d <= 0) break; }
        }
        return d <= 0 ? 1 : d >= BL ? 0 : smooth(1 - d / BL);
      },
    };
    W.addAptZone(this.zone);
  }

  // ---------------- meshes ----------------
  ribbon(acc, ax, az, bx, bz, w, col, lift, skipRw = true) {
    const L = Math.hypot(bx - ax, bz - az); if (L < 0.05) return;
    const n = Math.max(1, Math.ceil(L / 8)), px = -(bz - az) / L * w / 2, pz = (bx - ax) / L * w / 2;
    let x0 = ax, z0 = az, h0 = this.hAt(ax, az) + lift, r0 = skipRw && this.onRunway(ax, az);
    for (let k = 1; k <= n; k++) {
      const x1 = ax + (bx - ax) * k / n, z1 = az + (bz - az) * k / n, h1 = this.hAt(x1, z1) + lift, r1 = skipRw && this.onRunway(x1, z1);
      if (!(r0 || r1)) acc.quad([x0 + px, h0, z0 + pz], [x0 - px, h0, z0 - pz], [x1 - px, h1, z1 - pz], [x1 + px, h1, z1 + pz], col);
      x0 = x1; z0 = z1; h0 = h1; r0 = r1;
    }
  }
  buildMeshes() {
    const lines = new Acc(false), pave = new Acc(false);
    const Y = new THREE.Color('#d9ad2b'), RD = new THREE.Color('#b0302a'), GY = new THREE.Color('#77797c'), AP = new THREE.Color('#8b8d8f');
    for (const E of this.edges) {
      if (E.dead) continue;
      const a = this.nodes[E.a], b = this.nodes[E.b];
      this.ribbon(lines, a.x, a.z, b.x, b.z, E.kind === 'stand' ? 0.3 : 0.32, Y, 0.1);
      if (this.generated) this.ribbon(pave, a.x, a.z, b.x, b.z, E.kind === 'stand' ? 14 : 22, GY, 0.05);
    }
    if (this.generated) for (const p of this.aprons) {   // concrete apron (a rectangle here)
      const n = 8, c = p, h = (x, z) => this.hAt(x, z) + 0.04;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const pt = (u, v) => { const x = c[0][0] + (c[1][0] - c[0][0]) * u + (c[3][0] - c[0][0]) * v, z = c[0][1] + (c[1][1] - c[0][1]) * u + (c[3][1] - c[0][1]) * v; return [x, h(x, z), z]; };
        pave.quad(pt(i / n, j / n), pt((i + 1) / n, j / n), pt((i + 1) / n, (j + 1) / n), pt(i / n, (j + 1) / n), AP);
      }
    }
    // holding positions: two solid and two dashed lines across the taxiway
    for (const h of this.holds) {
      const n = this.nodes[h.node]; if (!n.e.length) continue;
      let dx = 0, dz = 0; for (const e of n.e) { const o = this.nodes[e.to], L = Math.hypot(o.x - n.x, o.z - n.z) || 1, s = dx * (o.x - n.x) + dz * (o.z - n.z) < 0 ? -1 : 1; dx += s * (o.x - n.x) / L; dz += s * (o.z - n.z) / L; }
      const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L; const px = -dz, pz = dx;
      for (const [o, dash] of [[-0.9, false], [-0.45, false], [0.45, true], [0.9, true]]) {
        const cx = n.x + dx * o, cz = n.z + dz * o;
        for (let k = -6; k < 6; k++) { if (dash && k % 2) continue; this.ribbon(lines, cx + px * k * 2, cz + pz * k * 2, cx + px * (k + 1) * 2, cz + pz * (k + 1) * 2, 0.15, Y, 0.1); }
      }
    }
    // stands: stop bar and lead-in extension
    for (const s of this.stands) {
      this.ribbon(lines, s.x + s.lx * 3, s.z + s.lz * 3, s.x - s.lx * 3, s.z - s.lz * 3, 0.45, Y, 0.11);
      this.ribbon(lines, s.x, s.z, s.x + s.fx * 6, s.z + s.fz * 6, 0.3, Y, 0.1);
      if (s.bridge) this.ribbon(lines, s.bridge.stow.x - 3, s.bridge.stow.z, s.bridge.stow.x + 3, s.bridge.stow.z, 0.25, RD, 0.1);
    }
    const lm = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    if (this.generated) { const pm = pave.mesh(lm); if (pm) { pm.receiveShadow = true; this.group.add(pm); } }
    const ln = lines.mesh(lm); if (ln) { ln.receiveShadow = true; this.group.add(ln); }
    // painted stand numbers on the ground and taxiway location signs (yellow on black)
    const at = new Atlas(16, 24, 128, 56), tx = new Acc(true), BLK = new THREE.Color('#ffffff');
    const black = at.add('__black', (x, w, h) => { x.fillStyle = '#111'; x.fillRect(0, 0, w, h); });
    const cell = (txt) => at.add(txt, (x, w, h) => { x.fillStyle = '#111'; x.fillRect(0, 0, w, h); x.strokeStyle = '#e8b923'; x.lineWidth = 3; x.strokeRect(3, 3, w - 6, h - 6); x.fillStyle = '#f2c230'; x.font = '700 38px "Barlow Condensed", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, w / 2, h / 2 + 2, w - 12); });
    for (const s of this.stands) {
      const uv = cell(s.ref), cx = s.x - s.fx * 7, cz = s.z - s.fz * 7, rx = -s.fz, rz = s.fx, hw = 3.2, hh = 1.4, y = this.hAt(cx, cz) + 0.12;
      tx.quad([cx - rx * hw - s.fx * hh, y, cz - rz * hw - s.fz * hh], [cx + rx * hw - s.fx * hh, y, cz + rz * hw - s.fz * hh], [cx + rx * hw + s.fx * hh, y, cz + rz * hw + s.fz * hh], [cx - rx * hw + s.fx * hh, y, cz - rz * hw + s.fz * hh], BLK,
        [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
    }
    let signs = 0;
    for (let i = 0; i < this.nodes.length && signs < 400; i++) {
      const n = this.nodes[i], es = n.e.filter(e => this.edges[e.ei].kind !== 'stand');
      if (es.length < 3 || new Set(es.map(e => this.edges[e.ei].name)).size < 2) continue;
      for (const e of es) {
        const name = this.edges[e.ei].name; if (!name) continue;
        const o = this.nodes[e.to], L = Math.hypot(o.x - n.x, o.z - n.z); if (L < 45) continue;
        const dx = (o.x - n.x) / L, dz = (o.z - n.z) / L, px = dz, pz = -dx;   // left of the way out of the junction
        const x = n.x + dx * 30 + px * 13, z = n.z + dz * 30 + pz * 13;
        if (this.onRunway(x, z, 30)) continue;
        this.sign(tx, x, z, -dx, -dz, name, cell(name), black); signs++;
      }
    }
    const tex = at.texture();
    const tm = tx.mesh(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, side: THREE.DoubleSide }));
    if (tm) this.group.add(tm);
    this.atlasTex = tex;
    if (this.genTerm) this.buildTerminal(this.genTerm);
  }
  // a two-faced sign board facing (dx, dz)
  sign(acc, x, z, dx, dz, name, uv, black) {
    const w = 0.7 + 0.42 * name.length, hw = w / 2, y0 = this.hAt(x, z) + 0.45, y1 = y0 + 0.95, t = 0.15, rx = dz, rz = -dx, C = new THREE.Color('#ffffff');
    const P = (s, f, y) => [x + rx * s + dx * f, y, z + rz * s + dz * f];
    const U = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]], Bk = [[black[0], black[1]], [black[2], black[1]], [black[2], black[3]], [black[0], black[3]]];
    acc.quad(P(-hw, t, y0), P(hw, t, y0), P(hw, t, y1), P(-hw, t, y1), C, U);          // front
    acc.quad(P(hw, -t, y0), P(-hw, -t, y0), P(-hw, -t, y1), P(hw, -t, y1), C, U);      // back (reads the right way from behind)
    acc.quad(P(-hw, -t, y1), P(hw, -t, y1), P(hw, t, y1), P(-hw, t, y1), C, Bk);
    acc.quad(P(-hw, -t, y0), P(-hw, t, y0), P(-hw, t, y1), P(-hw, -t, y1), C, Bk);
    acc.quad(P(hw, t, y0), P(hw, -t, y0), P(hw, -t, y1), P(hw, t, y1), C, Bk);
    for (const s of [-hw * 0.7, hw * 0.7]) acc.quad(P(s - 0.04, 0, y0 - 0.45), P(s + 0.04, 0, y0 - 0.45), P(s + 0.04, 0, y0), P(s - 0.04, 0, y0), C, Bk);
  }
  // a generated terminal: glass curtain wall, roof, and the airport code on the airside facade
  buildTerminal(T) {
    const p = T.poly, base = this.elev, top = base + T.h, wall = new Acc(true), roof = new Acc(false), Wt = new THREE.Color('#ffffff');
    for (let i = 0; i < 4; i++) {
      const a = p[i], b = p[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = L / 6;
      wall.quad([a[0], base - 2, a[1]], [b[0], base - 2, b[1]], [b[0], top, b[1]], [a[0], top, a[1]], Wt, [[0, 0], [u, 0], [u, (T.h + 2) / 4], [0, (T.h + 2) / 4]]);
    }
    roof.quad([p[0][0], top, p[0][1]], [p[1][0], top, p[1][1]], [p[2][0], top, p[2][1]], [p[3][0], top, p[3][1]], new THREE.Color('#9c9fa3'));
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d');
    x.fillStyle = '#5d7488'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#8fa7ba'; x.fillRect(2, 4, 60, 40); x.fillStyle = '#d6d8da'; x.fillRect(0, 48, 64, 16); x.fillStyle = '#3c4a57'; x.fillRect(30, 4, 3, 40);
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    const wm = wall.mesh(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, side: THREE.DoubleSide })), rm = roof.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    for (const m of [wm, rm]) if (m) { m.castShadow = true; m.receiveShadow = true; this.group.add(m); }
    // name board on the airside wall (edge 0 faces the apron)
    const nc = document.createElement('canvas'); nc.width = 512; nc.height = 96; const nx = nc.getContext('2d');
    nx.fillStyle = '#1d2733'; nx.fillRect(0, 0, 512, 96); nx.fillStyle = '#f2f4f6'; nx.font = '700 64px "Barlow Condensed", Arial, sans-serif'; nx.textAlign = 'center'; nx.textBaseline = 'middle'; nx.fillText(this.ident, 256, 52);
    const nt = new THREE.CanvasTexture(nc); nt.colorSpace = THREE.SRGBColorSpace;
    const a = p[0], b = p[1], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(40, L * 0.3), Math.min(7.5, L * 0.056)), new THREE.MeshBasicMaterial({ map: nt, side: THREE.DoubleSide }));
    const ox = ez / L, oz = -ex / L, cxp = (p[2][0] + p[3][0]) / 2 - mx, czp = (p[2][1] + p[3][1]) / 2 - mz, sgn = cxp * ox + czp * oz > 0 ? -1 : 1;   // outward from the building
    board.position.set(mx + ox * sgn * 0.3, top - 3.5, mz + oz * sgn * 0.3); board.rotation.y = Math.atan2(ox * sgn, oz * sgn);
    this.group.add(board);
  }

  // ---------------- jet bridges (instanced: rotunda, tunnel, cab, canopy, legs, wheels) ----------------
  buildBridges() {
    const n = this.bridges.length; if (!n) return;
    const mk = (geo, color) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color }), n); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; this.group.add(m); return m; };
    this.bm = {
      rot: mk(new THREE.CylinderGeometry(1.8, 1.8, 1, 16).translate(0, 0.5, 0), '#a7abaf'),
      tun: mk(new THREE.BoxGeometry(2.5, 2.8, 1).translate(0, 1.4, 0.5), '#b9bec4'),
      cab: mk(new THREE.BoxGeometry(3.3, 3.0, 3.2).translate(0, 1.5, 1.6), '#c4c8cc'),
      can: mk(new THREE.BoxGeometry(3.5, 3.1, 0.6).translate(0, 1.55, 0.3), '#2a2c2f'),
      leg: mk(new THREE.BoxGeometry(0.5, 1, 0.5).translate(0, 0.5, 0), '#5b5f64'),
      whl: mk(new THREE.BoxGeometry(2.6, 0.8, 1.1).translate(0, 0.4, 0), '#26282b'),
    };
    this._d = new THREE.Object3D();
    for (const b of this.bridges) this.poseBridge(b);
  }
  poseBridge(b) {
    if (!this.bm) return;
    const d = this._d, k = b.idx, p = smooth(clamp(b.pose, 0, 1)), cs = b.stow, cd = b.dock || b.stow;
    const set = (m) => { d.updateMatrix(); m.setMatrixAt(k, d.matrix); m.instanceMatrix.needsUpdate = true; };
    const cx = cs.x + (cd.x - cs.x) * p, cz = cs.z + (cd.z - cs.z) * p, cy = cs.y + (cd.y - cs.y) * p, a = lerpAng(cs.a, cd.a, p), fx = Math.sin(a), fz = Math.cos(a);
    d.rotation.set(0, 0, 0); d.scale.set(1, b.ry + 3.1 - b.gy, 1); d.position.set(b.rx, b.gy, b.rz); set(this.bm.rot);
    const dx = cx - b.rx, dz = cz - b.rz, L = Math.hypot(dx, dz) || 1, sx = b.rx + dx / L * 1.5, sz = b.rz + dz / L * 1.5;
    d.scale.set(1, 1, 1); d.position.set(sx, b.ry, sz); d.lookAt(cx, cy, cz);
    d.scale.set(1, 1, Math.hypot(cx - sx, cy - b.ry, cz - sz)); set(this.bm.tun);
    d.scale.set(1, 1, 1); d.rotation.set(0, a, 0); d.position.set(cx, cy, cz); set(this.bm.cab);
    d.position.set(cx + fx * 3.2, cy, cz + fz * 3.2); set(this.bm.can);
    d.rotation.set(0, a, 0); d.position.set(cx - fx * 0.6, b.gy + 0.8, cz - fz * 0.6); d.scale.set(1, Math.max(0.3, cy - b.gy - 0.8), 1); set(this.bm.leg);
    d.scale.set(1, 1, 1); d.position.set(cx - fx * 0.6, b.gy, cz - fz * 0.6); set(this.bm.whl);
  }
  // dock a bridge to a door: door point and outward direction in the airport frame
  setDock(b, door, ox, oz) {
    const back = 0.15 + 3.8;
    b.dock = { x: door.x + ox * back, z: door.z + oz * back, y: door.y - 1.05, a: Math.atan2(-ox, -oz) };
  }
  updateBridges(dt) {
    for (const b of this.bridges) {
      if (b.pose === b.target) continue;
      b.pose = b.target > b.pose ? Math.min(b.target, b.pose + dt / 16) : Math.max(b.target, b.pose - dt / 12);
      this.poseBridge(b);
    }
  }

  // ---------------- docking guidance display ----------------
  buildVdgs() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 192;
    this.vd = { c, x: c.getContext('2d'), tex: new THREE.CanvasTexture(c), stand: null, last: '' };
    this.vd.tex.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.Group();
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.8), new THREE.MeshBasicMaterial({ map: this.vd.tex, toneMapped: false }));
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.7, 2.1, 0.4).translate(0, 0, -0.22), new THREE.MeshLambertMaterial({ color: '#2b2e33' }));
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1, 0.25).translate(0, 0.5, -0.2), new THREE.MeshLambertMaterial({ color: '#5b5f64' }));
    g.add(scr, box, pole); g.visible = false; this.group.add(g); this.vd.g = g; this.vd.pole = pole;
  }
  showVdgs(s) {
    const v = this.vd; if (!v) return;
    if (!s) { v.g.visible = false; v.stand = null; return; }
    if (v.stand !== s) {
      v.stand = s;
      let wall = 0; for (let d = 4; d < 70 && !wall; d += 1) { const x = s.x + s.fx * d, z = s.z + s.fz * d; if (this.terminals.some(p => inPoly(x, z, p))) wall = d; }
      const d = wall ? wall - 0.6 : 16, x = s.x + s.fx * d, z = s.z + s.fz * d, h = this.elev + (wall ? 6.2 : 4.6);
      v.g.position.set(x, h, z); v.g.rotation.y = Math.atan2(-s.fx, -s.fz);
      v.pole.scale.y = wall ? 0.01 : h - this.elev; v.pole.position.y = -(h - this.elev);
    }
    v.g.visible = true;
  }
  // along: metres still to go (negative = past the stop), lat: metres left of the centre line
  drawVdgs(type, along, lat) {
    const v = this.vd; if (!v || !v.g.visible) return;
    const key = type + Math.round(along * 4) + ':' + Math.round(lat * 4); if (key === v.last) return; v.last = key;
    const x = v.x, A = '#ffb21e', R = '#ff3b30';
    x.fillStyle = '#050505'; x.fillRect(0, 0, 256, 192);
    x.textAlign = 'center'; x.font = '700 34px "IBM Plex Mono", Consolas, monospace';
    if (along > 60) { x.fillStyle = A; x.fillText(type, 128, 58); x.font = '600 22px "IBM Plex Mono", monospace'; x.fillText('STAND ' + (v.stand ? v.stand.ref : ''), 128, 100); return v.tex.needsUpdate = true; }
    if (along < -0.6) { x.fillStyle = R; x.fillText('TOO FAR', 128, 100); return v.tex.needsUpdate = true; }
    if (along < 0.45) { x.fillStyle = R; x.font = '700 64px "IBM Plex Mono", monospace'; x.fillText('STOP', 128, 104); x.font = '600 22px "IBM Plex Mono", monospace'; x.fillStyle = A; x.fillText(Math.abs(lat) < 1.2 ? 'OK' : 'OFF CENTRE', 128, 160); return v.tex.needsUpdate = true; }
    x.fillStyle = A; x.fillText(type, 128, 40);
    x.font = '700 40px "IBM Plex Mono", monospace'; x.fillText(along > 20 ? Math.round(along) + ' m' : along.toFixed(1) + ' m', 128, 92);
    // closing-rate bar and azimuth arrows
    const f = clamp(along / 20, 0, 1); x.fillStyle = A; x.fillRect(118, 104, 20, 70 * f + 4);
    if (Math.abs(lat) > 0.5) { x.fillStyle = R; x.beginPath(); const s = lat > 0 ? 1 : -1; x.moveTo(128 + s * 100, 140); x.lineTo(128 + s * 60, 118); x.lineTo(128 + s * 60, 162); x.fill(); }   // steer toward the arrow
    v.tex.needsUpdate = true;
  }

  // ---------------- route lights ("follow the greens") and the stop bar ----------------
  buildRouteLights() {
    const mk = (n, col, size) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setDrawRange(0, 0); const p = new THREE.Points(g, new THREE.PointsMaterial({ color: col, size, map: dotTex(), transparent: true, depthWrite: false, toneMapped: false })); p.frustumCulled = false; this.group.add(p); return p; };
    this.greens = mk(160, 0x5dff7a, 1.5); this.reds = mk(16, 0xff2a1a, 1.7);
  }
  // pts: route polyline (airport frame), s0: progress (m), hold: {s, x, z, dx, dz} or null, cleared
  setRouteLights(route, s0) {
    if (!this.greens) return;
    if (!route) { this.greens.geometry.setDrawRange(0, 0); this.reds.geometry.setDrawRange(0, 0); return; }
    const pa = this.greens.geometry.attributes.position.array, pts = route.pts, cum = route.cum, hold = route.hold && !route.cleared ? route.hold : null;
    const end = Math.min(cum[cum.length - 1], s0 + 700, hold ? hold.s - 2 : 1e9);
    let n = 0, k = 1;
    for (let s = Math.ceil((s0 + 4) / 12) * 12; s < end && n < 160; s += 12) {
      while (k < cum.length - 1 && cum[k] < s) k++;
      const t = clamp((s - cum[k - 1]) / Math.max(0.01, cum[k] - cum[k - 1]), 0, 1), x = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, z = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t;
      pa[n * 3] = x; pa[n * 3 + 1] = this.hAt(x, z) + 0.25; pa[n * 3 + 2] = z; n++;
    }
    this.greens.geometry.setDrawRange(0, n); this.greens.geometry.attributes.position.needsUpdate = true;
    const ra = this.reds.geometry.attributes.position.array; let m = 0;
    if (hold) for (let i = -6; i <= 6; i += 2) { const x = hold.x - hold.dz * i * 1.6, z = hold.z + hold.dx * i * 1.6; ra[m * 3] = x; ra[m * 3 + 1] = this.hAt(x, z) + 0.3; ra[m * 3 + 2] = z; m++; }
    this.reds.geometry.setDrawRange(0, m); this.reds.geometry.attributes.position.needsUpdate = true;
  }

  // ---------------- routing ----------------
  dijkstra(sources) {
    const n = this.nodes.length, dist = new Float64Array(n).fill(Infinity), next = new Int32Array(n).fill(-1), heap = [];
    const push = (i, d) => { heap.push([d, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = c * 2 + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    for (const s of sources) if (s.c < dist[s.i]) { dist[s.i] = s.c; push(s.i, s.c); }
    while (heap.length) {
      const [d, u] = pop(); if (d > dist[u]) continue;
      for (const e of this.nodes[u].e) { const E = this.edges[e.ei], nd = d + E.d * (E.kind === 'stand' ? 1.5 : 1); if (nd < dist[e.to]) { dist[e.to] = nd; next[e.to] = u; push(e.to, nd); } }
    }
    return { dist, next };
  }
  runwayEntries(R, end) {
    const tx = end === 1 ? R.ax : R.bx, tz = end === 1 ? R.az : R.bz, ux = end === 1 ? R.ux : -R.ux, uz = end === 1 ? R.uz : -R.uz, out = [];
    const scan = (latMax, costLat) => this.nodes.forEach((n, i) => {
      if (!n.e.length) return;
      const dx = n.x - tx, dz = n.z - tz, al = dx * ux + dz * uz, ac = Math.abs(-dx * uz + dz * ux);
      if (al < -150 || al > Math.min(900, R.len * 0.45) || ac > latMax) return;
      out.push({ i, c: Math.max(0, al) * 2.5 + ac * costLat });
    });
    scan(R.w / 2 + 3, 0);
    if (!out.length) scan(R.w / 2 + 170, 2);
    return { list: out, tx, tz, ux, uz };
  }
  // from: {x, z, h} in the airport frame (h = heading, radians); goal: {stand} or {R, end}
  route(from, goal) {
    let src, rwy = null;
    if (goal.stand) { if (goal.stand.node == null) return null; src = [{ i: goal.stand.node, c: 0 }]; }
    else { rwy = this.runwayEntries(goal.R, goal.end); src = rwy.list; }
    if (!src.length) return null;
    const { dist, next } = this.dijkstra(src), fx = Math.sin(from.h), fz = -Math.cos(from.h);
    let best = -1, bs = Infinity;
    this.nodes.forEach((n, i) => {
      if (!isFinite(dist[i])) return;
      const dx = n.x - from.x, dz = n.z - from.z, d = Math.hypot(dx, dz); if (d > 800) return;
      let s = dist[i] + d * 1.6 + Math.max(0, d - 35) * 8; if (d > 14 && (dx * fx + dz * fz) / d < -0.3 && !from.any) s += 600;
      if (s < bs) { bs = s; best = i; }
    });
    if (best < 0) return null;
    const ids = [best]; while (next[ids[ids.length - 1]] >= 0 && ids.length < 5000) ids.push(next[ids[ids.length - 1]]);
    const pts = ids.map(i => [this.nodes[i].x, this.nodes[i].z]), segName = [];
    for (let k = 1; k < ids.length; k++) { const e = this.nodes[ids[k - 1]].e.find(x => x.to === ids[k]); segName.push(e ? this.edges[e.ei].name : ''); }
    { const b = this.nodes[best]; if (Math.hypot(b.x - from.x, b.z - from.z) > 4) { pts.unshift([from.x, from.z]); segName.unshift(''); } }   // from where the aircraft is
    let lineup = null;
    if (rwy) {   // onto the centre line and along it
      const L = pts[pts.length - 1], al = (L[0] - rwy.tx) * rwy.ux + (L[1] - rwy.tz) * rwy.uz, cx = rwy.tx + rwy.ux * Math.max(al, 0), cz = rwy.tz + rwy.uz * Math.max(al, 0);
      if (Math.hypot(cx - L[0], cz - L[1]) > 3) { pts.push([cx, cz]); segName.push(''); }
      pts.push([cx + rwy.ux * 90, cz + rwy.uz * 90]); segName.push('');
      lineup = { x: cx, z: cz, ux: rwy.ux, uz: rwy.uz };
    }
    // drop zero-length steps
    for (let k = pts.length - 1; k > 0; k--) if (Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]) < 0.3) { pts.splice(k, 1); segName.splice(k - 1, 1); }
    const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    const names = []; for (const n of segName) if (n && !/^stand/.test(n) && names[names.length - 1] !== n) names.push(n);
    let hold = null;
    if (goal.R) {   // the holding point: where the route comes within the runway's protected strip
      const R = goal.R, lim = R.w / 2 + Math.max(40, R.w);
      const ac = p => Math.abs(-(p[0] - R.ax) * R.uz + (p[1] - R.az) * R.ux), al = p => (p[0] - R.ax) * R.ux + (p[1] - R.az) * R.uz;
      for (let k = 1; k < pts.length && !hold; k++) {
        const a = ac(pts[k - 1]), b = ac(pts[k]);
        if (a > lim && b <= lim && al(pts[k]) > -400 && al(pts[k]) < R.len + 400) {
          const t = (a - lim) / (a - b), L = cum[k] - cum[k - 1], dx = (pts[k][0] - pts[k - 1][0]) / (L || 1), dz = (pts[k][1] - pts[k - 1][1]) / (L || 1);
          hold = { s: cum[k - 1] + L * t, x: pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, z: pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t, dx, dz };
        }
      }
    }
    return { apt: this, pts, cum, segName, names, hold, lineup, goal, cleared: false, len: cum[cum.length - 1] };
  }

  // ---------------- parked airliners at other gates ----------------
  populate(exclude, max = 4) {
    const pool = ['a320', 'b738', 'b38m'].map(id => AIRCRAFT.find(a => a.id === id)).filter(Boolean); if (!pool.length) return;
    const cand = this.stands.filter(s => s.bridge && !exclude.includes(s) && s.space > 38);
    for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
    for (const s of cand) {
      if (this.parked.length >= max) break;
      if ([...exclude, ...this.parked.map(p => p.stand)].some(o => o && Math.hypot(o.x - s.x, o.z - s.z) < 70)) continue;
      const big = s.space > 64 && Math.random() < 0.4 ? AIRCRAFT.find(a => a.id === 'b789') : null;
      const spec = big || pool[Math.floor(Math.random() * pool.length)], m = buildAircraft(spec), g = spec.geo.gear;
      const px = s.x + s.fx * g.noseZ, pz = s.z + s.fz * g.noseZ, py = this.elev + g.h + 0.02;
      m.root.position.set(px, py, pz); m.root.rotation.set(0, -s.hdg, 0);
      for (const l of m.parts.lights) { l.sprite.material.opacity = 0; l.mesh.visible = false; }
      m.root.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
      this.group.add(m.root);
      if (s.bridge) {
        const dr = doorOf(spec, m), rx = -s.fz, rz = s.fx;   // body +X (right) in the airport frame
        const door = { x: px + rx * dr.x + s.fx * -dr.z, z: pz + rz * dr.x + s.fz * -dr.z, y: py + dr.y };
        this.setDock(s.bridge, door, -rx, -rz); s.bridge.pose = s.bridge.target = 1; this.poseBridge(s.bridge);
      }
      this.parked.push({ stand: s, model: m, spec });
    }
  }

  update(dt) {
    if (W.origin.ver !== this.over) this.place(); else { const p = W.toLocal(this.ref.lat, this.ref.lon); if (p.x !== this.gx || p.z !== this.gz) this.place(); }
    this.updateBridges(dt);
  }
  dispose() {
    this.disposed = true;
    if (this.zone) W.removeAptZone(this.zone);
    this.scene.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { if (m.map && m.map !== dotTex()) m.map.dispose(); m.dispose(); } } });
  }
}
