// Ground and airline operations: ground control taxi routes, pushback, taxi assist (speed hold and auto-taxi),
// takeoff clearance, docking guidance and jet bridges, doors, passengers, and missions (built in or designed
// by the player) with objectives, a flight plan for the autopilot and a result at the end.
import * as THREE from 'three';
import * as W from './world.js';
import { Airport, doorOf } from './airport.js';
import { GroundService } from './groundsvc.js';
import { landmarkById } from './landmarks.js';

const D2R = Math.PI / 180, KT = 0.514444, FT = 0.3048, NM = 1852;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapPi = a => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
function segProj(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 > 1e-9 ? clamp(((px - ax) * dx + (pz - az) * dz) / L2, 0, 1) : 0, x = ax + dx * t, z = az + dz * t;
  return { t, x, z, d: Math.hypot(px - x, pz - z) };
}
export function seatsOf(spec) { if (spec.mil) return 0; const m = /\+\s*(\d+)/.exec(spec.crew || ''); return m ? +m[1] : 0; }
const fmtT = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}:${String(m).padStart(2, '0')}` : `${m} min`; };
const money = v => (v < 0 ? '−$' : '$') + Math.round(Math.abs(v)).toLocaleString();

// a waypoint written as an airport code or "lat,lon"
export function parseWaypoint(txt) {
  const t = String(txt).trim(); if (!t) return null;
  const [id, alt] = t.split(/\s+/);
  let lat, lon, name;
  const ll = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/.exec(id);
  if (ll) { lat = +ll[1]; lon = +ll[2]; name = `${lat.toFixed(2)},${lon.toFixed(2)}`; }
  else {
    const ap = W.airports.get(id.toUpperCase()), lm = !ap && landmarkById(id);
    if (ap) { lat = ap.lat; lon = ap.lon; name = id.toUpperCase(); }
    else if (lm) { lat = lm.lat; lon = lm.lon; name = lm.id; }
    else return null;
  }
  return { name, lat, lon, alt: alt ? +alt || 0 : 0 };
}

export class Ops {
  constructor(scene, fx) {
    this.scene = scene; this.fx = fx; this.apts = new Map(); this.loads = new Map();
    this.tug = this.makeTug(); scene.add(this.tug);
    this.gsv = new GroundService(scene);
    this.reset();
  }
  toast(t, d = 4) { this.fx.toast(t, d); }
  say(t, k) { if (this.fx.say) this.fx.say(t, k); }
  reset() {
    for (const a of this.apts.values()) a.dispose();
    this.apts.clear(); this.loads.clear();
    Object.assign(this, { plane: null, model: null, spec: null, mission: null, flight: null, route: null, k: 1, s: 0, off: 0, push: null, assist: 0, assistV: 16, I: 0,
      stand: null, standApt: null, doors: false, atGate: false, parked: false, landed: false, touchApt: null, result: null, resultShown: false, warp: 1, objs: [], oi: 0,
      t: 0, holdT: 0, nav: [], navI: 0, autoT: 0, shutT: 0, ann: {}, takeoffT: 0, offBlockT: 0, panel: true, lastVel: new THREE.Vector3(), arrRw: null, wind: { dir: 270, spd: 0 }, everCleared: false, holdAsked: false, navT: null, landedT: 0, groundStart: false, tugT: 0, landApt: null, steerIn: 0 });
    this.stats = { comfort: 100, fpm: null, incursion: false, fuel0: 0, bridgeHit: false };
    this.tug.visible = false;
    if (this.gsv) this.gsv.clear();
  }

  // ---------------- airport layouts ----------------
  ensure(ident, onStatus) {
    if (this.apts.has(ident)) return this.loads.get(ident) || Promise.resolve(this.apts.get(ident));
    const ap = W.airports.get(ident); if (!ap) return Promise.resolve(null);
    const a = new Airport(ap, this.scene); this.apts.set(ident, a);
    const p = a.load(onStatus).then(() => { this.loads.delete(ident); this.resit(); return a.disposed ? null : a; }).catch(e => { console.warn('airport', ident, e); this.loads.delete(ident); return null; });
    this.loads.set(ident, p); return p;
  }
  // the airport's levelled ground can be a little lower or higher than the terrain was: keep an aircraft on the ground standing on it
  resit() {
    const pl = this.plane; if (!pl || pl.crashed) return;
    const g = this.spec.geo.gear, h = W.heightLocal(pl.pos.x, pl.pos.z) + g.h + (g.type === 'tail' ? 0.3 : 0), above = pl.pos.y - h;
    if ((pl.wow || pl.agl < 3) && Math.abs(above) < 3 && Math.hypot(pl.vel.x, pl.vel.z) < 60) { pl.pos.y = h + 0.03; if (pl.vel.y < 0) pl.vel.y = 0; }
  }
  nearestAirport(x, z, maxD) {
    const g = W.toGeo(x, z); let best = null, bd = maxD;
    for (let a = -1; a <= 1; a++) for (let o = -1; o <= 1; o++) for (const rw of W.runwaysNear(g.lat + a * 0.5, g.lon + o * 0.5)) {
      const d = W.distGeo(g, { lat: (rw.lat1 + rw.lat2) / 2, lon: (rw.lon1 + rw.lon2) / 2 }) - rw.len / 2; if (d < bd) { bd = d; best = rw.apt; }
    }
    return best;
  }
  groundApt() { const p = this.plane.pos; let best = null, bd = 7000; for (const a of this.apts.values()) { if (!a.ready) continue; const d = a.distW(p.x, p.z); if (d < bd) { bd = d; best = a; } } return best; }
  autoLoad(dt) {
    this.autoT -= dt; if (this.autoT > 0) return; this.autoT = 2;
    const pl = this.plane, low = pl.wow || pl.agl < 900;
    if (low && !this.loads.size) { const id = this.nearestAirport(pl.pos.x, pl.pos.z, 5000); if (id && !this.apts.has(id)) this.ensure(id); }
    const dest = this.flight && this.flight.dest;
    if (dest && !this.apts.has(dest) && !this.loads.size) { const ap = W.airports.get(dest); if (ap) { const l = W.toLocal(ap.lat, ap.lon); if (Math.hypot(l.x - pl.pos.x, l.z - pl.pos.z) < 60000) this.ensure(dest); } }
    for (const [id, a] of this.apts) if (a.ready && a.distW(pl.pos.x, pl.pos.z) > 120000 && id !== dest) { a.dispose(); this.apts.delete(id); }
  }
  pickStand(a, spec) {
    const big = spec.mtow > 20000, need = spec.span;
    const c = a.stands.filter(s => s.node != null && !a.parked.some(p => p.stand === s) && s !== this.stand);
    let good = c.filter(s => (!big || s.bridge) && s.space >= Math.min(need * 0.95, 75));
    if (!good.length) good = c.filter(s => s.space >= need * 0.75);
    if (!good.length) good = c;
    return good.length ? good[Math.floor(Math.random() * good.length)] : null;
  }
  // start at a gate: load the layout, choose a stand, return where the aircraft goes (world frame)
  async prepareGate(ident, spec, onStatus) {
    const a = await this.ensure(ident, onStatus); if (!a) return null;
    const st = this.pickStand(a, spec); if (!st) return null;
    this.stand = st; this.standApt = a; this.atGate = true;
    if (a.bridges.length > 3) a.populate([st], 4);
    const g = spec.geo.gear, [wx, wz] = a.toW(st.x + st.fx * g.noseZ, st.z + st.fz * g.noseZ);
    return { x: wx, z: wz, hdg: (st.hdg / D2R + 360) % 360, ref: st.ref, generated: a.generated };
  }

  // ---------------- the flight ----------------
  attach(pl, model, spec, o) {
    Object.assign(this, { plane: pl, model, spec, dep: o.dep, depRw: o.rw, depEnd: o.end, wind: o.wind || this.wind, groundStart: !!o.ground });
    this.door = doorOf(spec, model);
    this.callsign = (o.mission && o.mission.callsign) || ((spec.airline || 'Skyline') + ' ' + (100 + Math.floor(Math.random() * 900)));
    this.lastVel.copy(pl.vel);
    if (this.atGate) {
      pl.engOff = true; pl.n1 = 0; pl.parking = true; pl.thr = 0; this.doors = true;
      if (this.stand.bridge && spec.mtow > 20000) { this.dock(true); this.stand.bridge.pose = 1; this.standApt.poseBridge(this.stand.bridge); }
    }
    if (o.mission) this.setupMission(o.mission);
    this.stats.fuel0 = pl.fuel;
    pl.ap.nav = this.nav.length > 0;
  }
  setupMission(m) {
    const pl = this.plane, spec = this.spec, seats = seatsOf(spec);
    this.mission = m;
    const wps = (m.waypoints || []).map(parseWaypoint).filter(Boolean), destAp = m.dest ? W.airports.get(m.dest) : null;
    let pax = clamp(Math.round(m.pax || 0), 0, seats), cargo = Math.max(0, m.cargo || 0);
    // fuel plan: trip at cruise, plus taxi, climb and a 45-minute reserve
    const pts = [W.airports.get(this.dep), ...wps, destAp].filter(Boolean);
    let km = 0; for (let i = 1; i < pts.length; i++) km += W.distGeo(pts[i - 1], pts[i]) / 1000;
    const e = spec.eng, burnH = e.type === 'turbofan' ? e.n * e.kn * 1000 * 0.25 * e.tsfc * 3600 : e.n * e.kw * 0.65 * (e.type === 'piston' ? 0.28 : 0.33);
    const hours = km / (spec.perf.cruise * 1.852 * 0.85) + 0.75 + 0.25;
    if (m.fuel === 'auto' || m.fuel == null) pl.fuel = clamp(burnH * hours * 1.08 + 150, spec.fuel * 0.12, spec.fuel);
    else pl.fuel = spec.fuel * clamp(+m.fuel, 5, 100) / 100;
    // payload limited by maximum takeoff weight
    const room = Math.max(0, spec.mtow - spec.empty - pl.fuel);
    let pay = Math.min(spec.payloadMax, room, pax * 95 + cargo);
    if (pax * 95 + cargo > pay) { cargo = Math.max(0, Math.min(cargo, pay - pax * 95)); if (pax * 95 > pay) pax = Math.floor(pay / 95); }
    pl.payload = pax * 95 + cargo;
    this.flight = { pax, boarded: 0, deboarded: 0, cargo, dest: destAp ? m.dest : '', km, burnH, hours, startT: 0, boardRate: (seats > 250 ? 36 : 18) / 60 };
    if (pax && !this.atGate) this.flight.boarded = pax;   // already aboard
    this.nav = wps.map(w => ({ ...w, kind: 'wp' }));
    if (destAp) this.nav.push({ name: m.dest, lat: destAp.lat, lon: destAp.lon, kind: 'dest' });
    const O = [], rwName = this.depRw ? (this.depEnd === 1 ? this.depRw.id1 : this.depRw.id2) : '';
    const ground = this.groundStart;
    if (this.atGate) O.push({ id: 'board', label: pax ? `Board ${pax} passengers, then close the doors (9)` : 'Close the doors (9)' });
    if (ground && m.endAt === 'runway') O.push({ id: 'hold', label: `Taxi to runway ${rwName} and hold short` });
    else {
      if (this.atGate) O.push({ id: 'taxi', label: `Push back (7) and taxi to runway ${rwName}` });
      if (ground) O.push({ id: 'takeoff', label: `Take off from runway ${rwName}` });
      for (const w of wps) O.push({ id: 'wp', wp: w, label: `Fly over ${w.name}${w.alt ? ' at ' + w.alt.toLocaleString() + ' ft' : ''}` });
      if (destAp) O.push({ id: 'land', label: `Land at ${m.dest}${W.airportName(m.dest) ? ' (' + W.airportName(m.dest) + ')' : ''}` });
      if (destAp && (m.endAt === 'park' || pax)) O.push({ id: 'park', label: 'Taxi to the gate and park' });
      if (destAp && pax) O.push({ id: 'deboard', label: `Deboard ${pax} passengers` });
    }
    if (!O.length) O.push({ id: 'free', label: 'Fly' });
    this.objs = O; this.oi = 0;
    this.flight.sched = (this.atGate ? pax / this.flight.boardRate + 600 : 0) + (destAp ? km / (spec.perf.cruise * 1.852 * 0.85) * 3600 + 900 : 0);
    if (pax && this.atGate) this.toast(`${this.callsign} to ${this.flight.dest || '—'} · ${pax} passengers boarding · fuel ${(pl.fuel / 1000).toFixed(1)} t\n. speeds up boarding · 9 closes the doors`, 7);
  }

  // ---------------- keys ----------------
  key(code) {
    if (!this.plane) return false;
    switch (code) {
      case 'Digit6': this.requestTaxi(false); return true;
      case 'Digit7': this.togglePush(); return true;
      case 'Digit8': this.cycleAssist(); return true;
      case 'Digit9': this.toggleDoors(); return true;
      case 'Digit0': this.panel = !this.panel; return true;
    }
    return false;
  }
  canWarp() { const f = this.flight; return !!(this.plane && this.plane.wow && ((this.doors && f && (f.boarded < f.pax || (this.parked && f.deboarded < f.pax))) || (this.stand && this.stand.bridge && this.stand.bridge.pose !== this.stand.bridge.target))); }
  cycleWarp() { this.warp = this.warp >= 60 ? 1 : this.warp === 1 ? 10 : 60; this.toast('Ground time ×' + this.warp, 1.5); }

  // ---------------- doors and jet bridge ----------------
  doorWorld() { return this.door.clone().applyQuaternion(this.plane.q).add(this.plane.pos); }
  dock(on) {
    const a = this.standApt, s = this.stand; if (!a || !s || !s.bridge) return false;
    if (on) {
      const dw = this.doorWorld(), [ax, az] = a.toA(dw.x, dw.z), r = new THREE.Vector3(1, 0, 0).applyQuaternion(this.plane.q);
      const L = Math.hypot(r.x, r.z) || 1; a.setDock(s.bridge, { x: ax, z: az, y: dw.y }, -r.x / L, -r.z / L);
      s.bridge.target = 1;
    } else s.bridge.target = 0;
    return true;
  }
  atStand() {
    const s = this.stand, a = this.standApt; if (!s || !a) return null;
    const ng = this.noseA(a), along = (s.x - ng[0]) * s.fx + (s.z - ng[1]) * s.fz, lat = (ng[0] - s.x) * s.lx + (ng[1] - s.z) * s.lz;
    return { along, lat, ok: Math.abs(along) < 1.2 && Math.abs(lat) < 2.2 };
  }
  toggleDoors() {
    const pl = this.plane, f = this.flight;
    if (!pl.wow || pl.vel.length() > 0.3) { this.toast('Doors: stop on the ground first'); return; }
    if (this.doors) {
      if (f && f.pax && f.boarded < f.pax && !this.landed) { f.pax = Math.floor(f.boarded); pl.payload = f.pax * 95 + f.cargo; this.toast(`Doors closed early: ${f.pax} passengers aboard`, 4); }
      if (f && this.parked && f.deboarded < f.pax) { this.toast('Passengers are still leaving the aircraft', 3); return; }
      this.doors = false;
      if (this.stand && this.stand.bridge && this.stand.bridge.target > 0) this.dock(false);
      if (!this.landed && pl.engOff) { pl.engOff = false; this.offBlockT = this.t; this.toast('Doors closed and armed. Starting engines' + (this.stand && this.stand.bridge ? ', jet bridge pulling back' : '') + '.\n7 pushback · 6 taxi route · 8 taxi assist', 6); }
      else this.toast('Doors closed', 2);
    } else {
      if (!pl.parking) { this.toast('Set the parking brake first (Shift+B)'); return; }
      if (!pl.engOff) { pl.engOff = true; this.toast('Engines shut down', 2); }
      this.doors = true;
      const st = this.atStand(); if (st && st.ok && this.spec.mtow > 20000) this.dock(true);
      this.toast(this.stand && st && st.ok && this.stand.bridge ? 'Doors open, jet bridge coming' : 'Doors open', 3);
    }
  }

  // ---------------- pushback ----------------
  makeTug() {
    const g = new THREE.Group(), m = c => new THREE.MeshLambertMaterial({ color: c });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 5.2).translate(0, 0.95, 0), m('#d9b21f'));
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 1.6).translate(0, 1.95, 1.2), m('#2a2d31'));
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 3.2).translate(0, 0.55, -4.1), m('#3a3d41'));
    g.add(body, cab, bar);
    for (const x of [-1.15, 1.15]) for (const z of [-1.7, 1.7]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.4, 12).rotateZ(Math.PI / 2).translate(x, 0.5, z), m('#151515')); g.add(w); }
    g.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.visible = false; return g;
  }
  togglePush() {
    const pl = this.plane;
    if (this.push && !this.push.done) { this.push.ending = true; return; }
    if (!pl.wow || pl.vel.length() > 0.5) { this.toast('Pushback: stop the aircraft first'); return; }
    if (this.doors) { this.toast('Close the doors first (9)'); return; }
    if (this.stand && this.stand.bridge && this.stand.bridge.pose > 0.05) { this.toast('Waiting for the jet bridge to pull back', 2); return; }
    pl.parking = false; pl.thr = 0; this.assist = 0;
    if (pl.engOff) { pl.engOff = false; if (!this.offBlockT) this.offBlockT = this.t; }
    this.push = { v: 0, dist: 0, done: false, ending: false, off: 0, plan: this.pushPlan() };
    this.tug.visible = true; this.parked = false;
    this.toast('Ground crew: brakes released, pushing back.\nA / D swing the tail left / right · 7 to stop', 5);
  }
  // where the tug takes the aircraft: straight back onto the taxilane, then turned to face the way to the runway
  pushPlan() {
    const a = this.standApt || this.groundApt(), s = this.stand, pl = this.plane;
    if (!a || !s || s.entry == null || !a.nodes[s.entry]) return null;
    const e = a.nodes[s.entry], [px, pz] = a.toA(pl.pos.x, pl.pos.z), hd = pl.heading * D2R;
    const straight = clamp((e.x - px) * -Math.sin(hd) + (e.z - pz) * Math.cos(hd), 4, 120);
    let goal = null;
    if (!this.landed) { if (a.ident === this.dep && this.depRw) { const R = a.rws.find(q => q.rw === this.depRw); if (R) goal = { R, end: this.depEnd }; } goal = goal || this.bestRunway(a); }
    let hF = null;
    const r = goal && a.route({ x: e.x, z: e.z, h: hd + Math.PI, any: true }, goal);
    if (r) { const q = r.pts.find(p => Math.hypot(p[0] - e.x, p[1] - e.z) > 25); if (q) hF = Math.atan2(q[0] - e.x, -(q[1] - e.z)); }
    if (hF == null) {   // no route: face along the taxilane, whichever way needs the smaller turn
      const nb = e.e.filter(x => a.edges[x.ei].kind !== 'stand').map(x => a.nodes[x.to]);
      let best = 1e9; for (const n of nb) { const h = Math.atan2(n.x - e.x, -(n.z - e.z)), d = Math.abs(wrapPi(h - hd)); if (d < best) { best = d; hF = h; } }
    }
    return { straight, hF };
  }
  tugPose(off) {
    const pl = this.plane, g = this.spec.geo.gear, fw = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q); fw.y = 0; fw.normalize();
    const ng = new THREE.Vector3(0, -g.h, g.noseZ).applyQuaternion(pl.q).add(pl.pos);
    const side = new THREE.Vector3(-fw.z, 0, fw.x);
    this.tug.position.copy(ng).addScaledVector(fw, 4.2 + off * 0.6).addScaledVector(side, off * 0.9); this.tug.position.y = W.heightLocal(this.tug.position.x, this.tug.position.z);
    this.tug.rotation.set(0, Math.atan2(-fw.x, -fw.z) + Math.PI + off * 0.04, 0);
  }

  // ---------------- taxi route ----------------
  noseA(a) { const g = this.spec.geo.gear, p = new THREE.Vector3(0, 0, g.noseZ).applyQuaternion(this.plane.q).add(this.plane.pos); return a.toA(p.x, p.z); }
  fromA(a) { const p = this.plane.pos, [x, z] = a.toA(p.x, p.z); return { x, z, h: this.plane.heading * D2R, any: this.plane.vel.length() < 0.5 }; }
  bestRunway(a) {
    const wd = this.wind.dir * D2R; let best = null, sc = -1e12;
    for (const R of a.rws) for (const end of [1, 2]) { const h = (end === 1 ? R.rw.hdg1 : R.rw.hdg2) * D2R, s = R.len * (R.rw.grass ? 0.5 : 1) + Math.cos(h - wd) * this.wind.spd * 40; if (s > sc) { sc = s; best = { R, end }; } }
    return best;
  }
  rwName(g) { return g.end === 1 ? g.R.rw.id1 : g.R.rw.id2; }
  requestTaxi(auto) {
    const pl = this.plane;
    if (!pl.wow) { if (!auto) this.toast('Ground control gives taxi routes on the ground'); return; }
    const a = this.groundApt();
    if (!a) { if (!auto) this.toast(this.loads.size ? 'Ground: stand by, loading the airport layout…' : 'No airport layout here'); if (!this.loads.size) { const id = this.nearestAirport(pl.pos.x, pl.pos.z, 5000); if (id) this.ensure(id); } return; }
    let goal;
    if (this.landed) {
      if (!this.stand || this.standApt !== a) { this.stand = this.pickStand(a, this.spec); this.standApt = a; }
      if (!this.stand) { this.toast('Ground: no free stand here'); return; }
      goal = { stand: this.stand };
    } else {
      let g = null;
      if (a.ident === this.dep && this.depRw) { const R = a.rws.find(r => r.rw === this.depRw); if (R) g = { R, end: this.depEnd }; }
      goal = g || this.bestRunway(a);
    }
    const r = a.route(this.fromA(a), goal);
    if (!r) { this.toast('Ground: unable — no taxi route from here. Taxi closer to a taxiway and press 6 again.', 5); return; }
    this.route = r; this.k = 1; this.s = 0; this.holdT = 0;
    const where = goal.stand ? 'stand ' + goal.stand.ref : 'runway ' + this.rwName(goal), via = r.names.length ? ' via ' + r.names.slice(0, 6).join(', ') : '';
    this.holdAsked = false;
    const msg = `${this.callsign}, taxi to ${where}${via}${r.hold ? ', hold short of runway ' + this.rwName(goal) : ''}.`;
    if (this.radio('ground', msg)) this.toast('Follow the green lights · 8 taxi assist', 4);
    else { this.toast(`Ground: ${msg}\nFollow the green lights · 8 taxi assist`, 7); this.say(`Taxi to ${where}${via}`, 'atc'); }
  }
  pointAt(r, s) {
    const c = r.cum; s = clamp(s, 0, r.len); let k = 1; while (k < c.length - 1 && c[k] < s) k++;
    const t = (s - c[k - 1]) / Math.max(0.01, c[k] - c[k - 1]); return [r.pts[k - 1][0] + (r.pts[k][0] - r.pts[k - 1][0]) * t, r.pts[k - 1][1] + (r.pts[k][1] - r.pts[k - 1][1]) * t];
  }
  trackRoute(dt) {
    const r = this.route; if (!r) return;
    const a = r.apt, ng = this.noseA(a), P = r.pts;
    let best = null;
    const scan = (k0, k1) => { for (let k = Math.max(1, k0); k <= Math.min(P.length - 1, k1); k++) { const p = segProj(ng[0], ng[1], P[k - 1][0], P[k - 1][1], P[k][0], P[k][1]); if (!best || p.d < best.d - 0.01) best = { ...p, k }; } };
    scan(this.k - 1, this.k + 6); if (!best || best.d > 35) scan(1, P.length - 1);
    this.k = best.k; this.s = r.cum[best.k - 1] + best.t * (r.cum[best.k] - r.cum[best.k - 1]); this.off = best.d;
    const v = this.plane.vel.length();
    if (r.hold && !r.cleared) {   // tower clears you once you've stopped at the hold line
      const dh = r.hold.s - this.s;
      if (dh < 45 && dh > -2 && v < 0.6) { this.holdT += dt; if (this.holdT > 2.5 && !this.holdAsked) { this.holdAsked = true; if (this.fx.atHold) this.fx.atHold(r); else this.clear(r); } } else this.holdT = 0;
      if (dh < -4) { r.cleared = true; this.stats.incursion = true; this.toast('Runway incursion: you crossed the hold line without a clearance', 5); }
    }
    if (r.goal.R && r.lineup && this.s > r.len - 92) {   // lined up
      const hd = Math.abs(wrapPi(this.plane.heading * D2R - Math.atan2(r.lineup.ux, -r.lineup.uz)));
      if (hd < 0.2) { this.route = null; if (this.assist === 2 || this.assist === 1) this.assist = 0; a.setRouteLights(null); this.toast(`Lined up on runway ${this.rwName(r.goal)}. Full throttle to take off.`, 4); return; }
    }
    a.setRouteLights(r, this.s);
  }
  clear(r) {
    r.cleared = true; this.holdT = 0; this.everCleared = true;
    const g = r.goal, w = this.wind.spd ? `wind ${String(Math.round(this.wind.dir)).padStart(3, '0')} at ${Math.round(this.wind.spd)}` : 'wind calm';
    const msg = `${this.callsign}, runway ${this.rwName(g)}, ${w}, cleared for takeoff.`;
    if (!this.radio('tower', msg)) { this.toast('Tower: ' + msg, 6); this.say(`Runway ${this.rwName(g)}, cleared for takeoff`, 'atc'); }
  }
  radio(kind, text) { return !!(this.fx.radio && this.fx.radio(kind, text)); }
  nextTurn() {
    const r = this.route; if (!r) return null;
    for (let j = this.k; j < r.pts.length - 1; j++) {
      const a = r.pts[j - 1], b = r.pts[j], c = r.pts[j + 1], h1 = Math.atan2(b[0] - a[0], -(b[1] - a[1])), h2 = Math.atan2(c[0] - b[0], -(c[1] - b[1])), d = wrapPi(h2 - h1);
      if (r.cum[j] < this.s + 1) continue;
      if (Math.abs(d) > 0.42) return { d: r.cum[j] - this.s, ang: d, name: r.segName[j] || '' };
    }
    return null;
  }

  // ---------------- taxi assist ----------------
  cycleAssist() {
    const pl = this.plane;
    if (!pl.wow) { this.toast('Taxi assist works on the ground'); return; }
    if (this.push && !this.push.done) { this.toast('Wait for the pushback to finish'); return; }
    this.assist = this.assist === 0 ? 1 : this.assist === 1 && this.route ? 2 : 0;
    if (this.assist) { pl.parking = false; this.I = clamp(pl.thr, 0, 0.3); if (pl.engOff) { pl.engOff = false; } }
    this.toast(['Taxi assist off', `Taxi speed hold ${Math.round(this.assistV)} kt · you steer · Shift/Ctrl change speed`, `Auto-taxi: follows the green route at up to ${Math.round(this.assistV)} kt and stops at the hold line`][this.assist], 3);
  }
  pre(dt, inp, keys) {
    const pl = this.plane; if (!pl || pl.crashed) return;
    if (this.push && !this.push.done) { this.steerIn = clamp(inp.roll + inp.yaw, -1, 1); inp.yaw = 0; inp.roll = 0; pl.thr = 0; pl.brake = 0; pl.parking = false; return; }
    if (!this.assist) return;
    if (!pl.wow || keys.has('KeyB')) { this.assist = 0; this.toast('Taxi assist off', 1.5); return; }
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) this.assistV = clamp(this.assistV + dt * 6, 3, 30);
    if (keys.has('ControlLeft') || keys.has('ControlRight')) this.assistV = clamp(this.assistV - dt * 6, 3, 30);
    const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q); fw.y = 0; fw.normalize();
    const v = pl.vel.dot(fw); let vt = this.assistV * KT, steer = null;
    const r = this.route;
    if (r) {
      const a = r.apt, g = this.spec.geo.gear, wb = Math.max(2, g.mainZ - g.noseZ);
      if (this.assist === 2) {   // pure pursuit from the main gear
        const mg = new THREE.Vector3(0, 0, g.mainZ).applyQuaternion(pl.q).add(pl.pos), [rx, rz] = a.toA(mg.x, mg.z);
        const Ld = clamp(Math.abs(v) * 2.2 + wb * 0.8, 10, 38), [tx, tz] = this.pointAt(r, this.s + Ld - wb * 0.4);
        const alpha = wrapPi(Math.atan2(tx - rx, -(tz - rz)) - pl.heading * D2R), dist = Math.max(4, Math.hypot(tx - rx, tz - rz));
        const delta = Math.atan(2 * Math.sin(alpha) * wb / dist), gain = 1.1 * clamp(1.2 - Math.abs(v) / 40, 0.12, 1);
        steer = clamp(delta / gain, -1, 1);
        // slow for turns ahead
        for (let j = this.k; j < r.pts.length - 1; j++) {
          const d = r.cum[j] - this.s; if (d > 90) break; if (d < -2) continue;
          const A = r.pts[j - 1], B = r.pts[j], C = r.pts[j + 1], ang = Math.abs(wrapPi(Math.atan2(C[0] - B[0], -(C[1] - B[1])) - Math.atan2(B[0] - A[0], -(B[1] - A[1]))));
          const lim = (ang > 1.0 ? 6 : ang > 0.5 ? 9 : ang > 0.25 ? 13 : 99) * KT; if (lim < 50) vt = Math.min(vt, Math.sqrt(lim * lim + 2 * 0.5 * Math.max(0, d - 4)));
        }
      }
      const stopAt = s => { const d = s - this.s; vt = Math.min(vt, d < 0.4 ? 0 : Math.sqrt(2 * 0.45 * d)); };
      if (r.hold && !r.cleared) stopAt(r.hold.s - 1.5);
      if (r.goal.stand) {
        const st = this.atStand(), d = st ? st.along : r.len - this.s;   // stop with the nose wheel on the stop mark
        vt = Math.min(vt, d < 0.3 ? 0 : Math.sqrt(2 * 0.35 * (d - 0.3)));
        if (d < 40) vt = Math.min(vt, (d < 8 ? 1.5 : 3) * KT);
        if (this.assist === 2 && st && st.ok && v < 0.15) { pl.parking = true; this.assist = 0; this.toast('On the stop mark — parking brake set', 3); }
      }
    }
    const err = vt - v;
    this.I = clamp(this.I + err * 0.03 * dt, 0, 0.4);
    const lim = vt < 3 ? 0.15 : 0.7;   // at walking pace idle thrust alone is too much: brake early
    let thr = clamp(this.I + err * 0.07, 0, 0.5), brake = err < -lim ? clamp(-(err + lim) * (vt < 3 ? 0.8 : 0.35), 0, 1) : 0;
    if (vt < 0.05) { thr = 0; this.I = Math.max(0, this.I - dt * 0.2); if (v < 0.6) brake = 1; }
    pl.thr = thr; pl.brake = Math.max(pl.brake, brake);
    if (steer != null) { inp.yaw = clamp(steer + inp.yaw * 0.8 + inp.roll * 0.8, -1, 1); inp.roll = 0; }
  }

  // ---------------- per frame, after the flight model ----------------
  post(dt) {
    const pl = this.plane; if (!pl) return;
    if (pl.crashed) { if (this.mission && !this.result) this.finish(false, 'The aircraft crashed: ' + pl.crashCause); return; }
    this.t += dt;
    for (const a of this.apts.values()) a.update(dt * (this.warp || 1));
    this.autoLoad(dt);
    const v = Math.hypot(pl.vel.x, pl.vel.z), gdt = dt * this.warp;   // ground speed: the gear settling at spawn is not movement
    // pushback
    if (this.push && !this.push.done) {
      const P = this.push, tgt = P.ending ? 0 : 1.3;
      P.v += clamp(tgt - P.v, -dt * 0.5, dt * 0.35); P.dist += P.v * dt;
      const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q); fw.y = 0; fw.normalize();
      pl.vel.x = -fw.x * P.v; pl.vel.z = -fw.z * P.v;
      let r = -(this.steerIn || 0) * P.v / 24;
      if (Math.abs(this.steerIn || 0) > 0.1) P.manual = true;
      else if (P.plan && P.plan.hF != null && !P.manual && !P.ending && P.dist > P.plan.straight) {   // the tug swings the tail so the nose faces along the taxi route
        const err = wrapPi(P.plan.hF - pl.heading * D2R);
        r = clamp(err * 1.2, -P.v / 20, P.v / 20);
        if (Math.abs(err) < 0.035 || P.dist > P.plan.straight + 70) P.ending = true;
      } else if (P.plan && !P.manual && P.plan.hF == null && P.dist > P.plan.straight) P.ending = true;
      pl.w.y = -r;
      if (P.dist > 160) P.ending = true;
      this.tugPose(0);
      if (P.ending && P.v < 0.02) {
        P.done = true; pl.vel.set(0, pl.vel.y, 0); pl.w.y = 0; pl.parking = true; this.tugT = 0;
        this.toast('Pushback complete, tow bar disconnected. Parking brake set.', 4);
        setTimeout(() => { if (this.plane === pl && !this.route) this.requestTaxi(true); }, 2500);
      }
    } else if (this.push && this.push.done && this.tug.visible) {
      this.tugT += dt; this.tugPose(this.tugT * 4); if (this.tugT > 9) this.tug.visible = false;
    }
    if (this.warp > 1 && !this.canWarp()) { this.warp = 1; }
    // route and the stand
    if (this.route) this.trackRoute(dt);
    const sa = this.standApt;
    if (sa && this.stand && (this.landed || this.atGate)) {
      const st = this.atStand(), near = st && st.along > -3 && st.along < 160 && Math.abs(st.lat) < 30;
      if (near && this.landed) { sa.showVdgs(this.stand); sa.drawVdgs(this.spec.name.replace(/^(Airbus|Boeing|Cessna|Beechcraft)\s+/, '').split(' ')[0].toUpperCase(), st.along, st.lat); }
      else sa.showVdgs(null);
      if (this.landed && !this.parked && st && st.ok && v < 0.25 && pl.parking) {
        this.parked = true; this.route = null; sa.setRouteLights(null); this.shutT = this.t;
        this.toast(`Parked at stand ${this.stand.ref}${Math.abs(st.along) < 0.4 && Math.abs(st.lat) < 0.6 ? ' — right on the mark' : ''}. Engines shutting down.`, 5);
      }
      if (this.parked && !pl.engOff && this.t - this.shutT > 3) { pl.engOff = true; pl.thr = 0; }
      if (this.parked && pl.engOff && pl.n1 < 0.1 && !this.doors && this.t - this.shutT > 6) { this.doors = true; if (this.spec.mtow > 20000) this.dock(true); this.toast(this.stand.bridge && this.spec.mtow > 20000 ? 'Jet bridge connecting, doors opening' : 'Doors open', 3); }
      // moving with the bridge attached
      const b = this.stand.bridge;
      if (b && b.pose > 0.3 && v > 0.9 && this.t > 3) { b.pose = 0; b.target = 0; sa.poseBridge(b); this.doors = false; this.stats.bridgeHit = true; this.stats.comfort -= 10; this.toast('The aircraft moved with the jet bridge attached!', 4); }
    }
    // passengers
    const f = this.flight;
    if (f && f.pax) {
      const bridgeOk = !this.stand || !this.stand.bridge || this.spec.mtow <= 20000 || this.stand.bridge.pose > 0.98;
      if (this.atGate && !this.landed && this.doors && f.boarded < f.pax && bridgeOk) {
        f.boarded = Math.min(f.pax, f.boarded + f.boardRate * gdt);
        if (f.boarded >= f.pax && !this.ann.boarded) { this.ann.boarded = true; this.toast(`Boarding complete: ${f.pax} passengers. Close the doors (9).`, 5); }
      }
      if (this.parked && this.doors && f.deboarded < f.pax && bridgeOk) {
        f.deboarded = Math.min(f.pax, f.deboarded + f.boardRate * 1.4 * gdt);
        if (f.deboarded >= f.pax && !this.ann.off) { this.ann.off = true; this.toast('All passengers have left the aircraft.', 4); }
      }
      this.comfort(dt);
    }
    if (this.doors && v > 1 && this.t > 3 && !this.ann.doorWarn) { this.ann.doorWarn = true; this.toast('Doors are open!', 3); this.stats.comfort -= 3; }
    if (!this.doors) this.ann.doorWarn = false;
    // ramp service: cargo doors, loaders and baggage trains while the doors are open at a gate
    this.gsv.update(dt, pl, this.spec, this.doors && pl.wow && v < 0.5 && ((this.atGate && !this.landed) || this.parked), this.parked);
    this.announce();
    this.objectives(dt);
    this.navUpdate();
    this.lastVel.copy(pl.vel);
  }
  comfort(dt) {
    const pl = this.plane, f = this.flight; if (!f || f.boarded < 1) return;
    let p = 0;
    if (!pl.wow) {
      const g = Math.abs((pl.nzAero || 1) - 1); if (g > 0.3) p += (g - 0.3) * 8;
      const bank = Math.abs(pl.bank) / D2R; if (bank > 33) p += (bank - 33) * 0.15;
      const pitch = pl.pitch / D2R; if (pitch > 22) p += (pitch - 22) * 0.2; if (pitch < -12) p += (-12 - pitch) * 0.2;
      if (pl.stall > 0.05) p += 4; if (pl.overspeed) p += 2;
    } else {
      const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q), acc = pl.vel.clone().sub(this.lastVel).divideScalar(Math.max(dt, 1e-3));
      const al = Math.abs(acc.dot(fw)), lat = Math.hypot(acc.x - fw.x * acc.dot(fw), acc.z - fw.z * acc.dot(fw));
      if (lat > 2.5 && pl.vel.length() > 2) p += (lat - 2.5) * 1.5;
      if (al > 4 && pl.vel.length() > 2) p += (al - 4) * 0.8;
      const gg = W.toGeo(pl.pos.x, pl.pos.z), gi = W.groundInfo(gg.lat, gg.lon);
      if (!gi.rw && pl.vel.length() > 31 * KT) p += 0.6;
    }
    this.stats.comfort = Math.max(0, this.stats.comfort - p * dt * 0.5);
  }
  announce() {
    const pl = this.plane, f = this.flight, A = this.ann; if (!f || !f.pax || f.boarded < 1) return;
    const alt = pl.pos.y / FT, say = (k, t) => { if (!A[k]) { A[k] = true; this.toast(t, 5); } };
    if (!pl.wow && pl.agl > 30) say('to', 'Cabin: "Ladies and gentlemen, welcome aboard."');
    if (!pl.wow && alt > 10500 && pl.vel.y > 0) say('belt', 'Cabin: the seatbelt sign is off.');
    if (A.belt && !pl.wow && alt < 10000 && pl.vel.y < -1) say('prep', 'Cabin crew, prepare the cabin for landing.');
    if (this.landed && pl.vel.length() < 30 * KT && f.dest) say('welcome', `Cabin: "Welcome to ${W.airportName(f.dest) || f.dest}. Please stay seated until the seatbelt sign is off."`);
  }
  onTouch(fpm, apt) {
    if (this.plane.wow === 0) return;
    if (!this.touchApt && this.objs[this.oi] && this.objs[this.oi].id === 'land') { this.stats.fpm = fpm; this.touchApt = apt; }
    if (this.takeoffT && !this.landedT) this.landedT = this.t;
  }
  objectives(dt) {
    const pl = this.plane, O = this.objs[this.oi], m = this.mission;
    // landing at an airport, whatever the mission (for taxi-in)
    if (this.takeoffT && pl.wow && pl.vel.length() < 30 * KT && !this.landed) {
      const g = W.toGeo(pl.pos.x, pl.pos.z), gi = W.groundInfo(g.lat, g.lon);
      if (gi.rw || gi.paved) {
        this.landed = true; this.landApt = gi.rw ? gi.rw.apt : this.nearestAirport(pl.pos.x, pl.pos.z, 4000);
        if (this.flight && this.flight.dest) setTimeout(() => { if (!this.route && this.plane === pl && !pl.crashed) this.requestTaxi(true); }, 4000);
      }
    }
    if (!pl.wow && pl.agl > 15 && (!this.takeoffT || this.landed)) { if (!this.takeoffT) this.takeoffT = this.t; this.landed = false; this.parked = false; this.route = null; for (const a of this.apts.values()) { a.setRouteLights(null); a.showVdgs(null); } this.assist = 0; this.stand = null; this.atGate = false; }
    if (!m || this.result || !O) return;
    if (m.timeLimit && this.t > m.timeLimit * 60) { this.finish(false, `Time limit of ${m.timeLimit} min exceeded.`); return; }
    let done = false;
    switch (O.id) {
      case 'board': done = !this.doors; break;
      case 'taxi': done = (this.route && this.route.cleared && this.route.goal.R) || !!this.takeoffT; break;
      case 'hold': done = !!this.everCleared && !this.stats.incursion; if (this.stats.incursion) { this.finish(false, 'You crossed the hold line without a clearance.'); return; } break;
      case 'takeoff': done = !!this.takeoffT && pl.agl > 50 * FT; break;
      case 'wp': { const l = W.toLocal(O.wp.lat, O.wp.lon), d = Math.hypot(l.x - pl.pos.x, l.z - pl.pos.z), altOk = !O.wp.alt || Math.abs(pl.pos.y / FT - O.wp.alt) < 700; done = d < 2 * NM && altOk && !pl.wow; if (d < 2 * NM && !altOk && !this.ann['wpalt' + this.oi]) { this.ann['wpalt' + this.oi] = true; this.toast(`Over ${O.wp.name}: fly at ${O.wp.alt.toLocaleString()} ft (±700)`, 4); } break; }
      case 'land': done = this.landed && this.landApt === m.dest; if (this.landed && this.landApt && this.landApt !== m.dest && !this.ann.wrongApt) { this.ann.wrongApt = true; this.toast(`That was ${this.landApt}, not ${m.dest}`, 5); } break;
      case 'park': done = this.parked; break;
      case 'deboard': done = this.flight && this.flight.deboarded >= this.flight.pax; break;
      case 'free': done = false; break;
    }
    if (done) {
      this.oi++;
      const nx = this.objs[this.oi];
      this.toast('✓ ' + O.label.replace(/ \(\d\)/g, '') + (nx ? '\nNext: ' + nx.label : ''), 4);
      if (O.id === 'land' && m.maxFpm && this.stats.fpm != null && this.stats.fpm > m.maxFpm) { this.finish(false, `Touchdown at ${this.stats.fpm} ft/min, over the ${m.maxFpm} ft/min limit.`); return; }
      if (!nx) this.finish(true);
    }
  }
  navTarget() {
    const pl = this.plane; while (this.navI < this.nav.length - 1) { const w = this.nav[this.navI], l = W.toLocal(w.lat, w.lon); if (Math.hypot(l.x - pl.pos.x, l.z - pl.pos.z) < 1.5 * NM && w.kind === 'wp') this.navI++; else break; }
    const w = this.nav[this.navI]; if (!w) return null;
    if (w.kind === 'dest') {   // final approach: 8 nm out on the runway in use, then the threshold
      const ap = W.airports.get(w.name), l = W.toLocal(w.lat, w.lon), d = Math.hypot(l.x - pl.pos.x, l.z - pl.pos.z);
      if (ap && d < 70000) {
        if (!this.arrRw || this.arrRw.ap !== ap) {
          const wd = this.wind.dir * D2R; let best = null, sc = -1e12;
          for (const rw of ap.rws) for (const end of [1, 2]) { const h = (end === 1 ? rw.hdg1 : rw.hdg2) * D2R, s = rw.len * (rw.grass ? 0.5 : 1) + Math.cos(h - wd) * this.wind.spd * 40; if (s > sc) { sc = s; best = { rw, end }; } }
          this.arrRw = { ap, ...best, faf: false };
        }
        const R = this.arrRw, t = R.end === 1 ? { lat: R.rw.lat1, lon: R.rw.lon1, e: R.rw.e1 } : { lat: R.rw.lat2, lon: R.rw.lon2, e: R.rw.e2 }, hd = (R.end === 1 ? R.rw.hdg1 : R.rw.hdg2) * D2R;
        const tl = W.toLocal(t.lat, t.lon), fx = tl.x - Math.sin(hd) * 8 * NM, fz = tl.z + Math.cos(hd) * 8 * NM;
        if (!R.faf && Math.hypot(fx - pl.pos.x, fz - pl.pos.z) < 1.2 * NM) R.faf = true;
        const id = R.end === 1 ? R.rw.id1 : R.rw.id2;
        return R.faf ? { name: `RWY ${id}`, x: tl.x, z: tl.z, thr: { x: tl.x, z: tl.z, e: t.e || 0, hd }, rwy: id } : { name: `FINAL ${id}`, x: fx, z: fz, thr: { x: tl.x, z: tl.z, e: t.e || 0, hd }, rwy: id };
      }
    }
    const l = W.toLocal(w.lat, w.lon); return { name: w.name, x: l.x, z: l.z, alt: w.alt };
  }
  navUpdate() {
    const pl = this.plane; if (pl.wow) return;
    const T = this.navTarget(); this.navT = T; if (!T) return;
    if (pl.ap.on && pl.ap.nav) pl.ap.hdg = Math.round((Math.atan2(T.x - pl.pos.x, -(T.z - pl.pos.z)) / D2R + 360) % 360);
  }
  finish(ok, why = '') {
    if (this.result) return;
    const pl = this.plane, f = this.flight, m = this.mission, S = this.stats, L = [];
    const used = Math.max(0, S.fuel0 - pl.fuel), block = this.offBlockT ? this.t - this.offBlockT : this.t;
    if (!ok) L.push(why);
    if (f && f.dest && ok) L.push(`${this.callsign} · ${this.dep} → ${f.dest} · block time ${fmtT(block)}${f.sched ? ' (scheduled ' + fmtT(f.sched - (this.atGate ? f.pax / f.boardRate : 0)) + ')' : ''}`);
    if (S.fpm != null) L.push(`Touchdown ${S.fpm} ft/min${S.fpm < 200 ? ', smooth' : S.fpm < 400 ? '' : S.fpm < 600 ? ', firm' : ', hard'}`);
    if (f && f.pax) {
      const c = Math.round(S.comfort), stars = '★'.repeat(clamp(Math.round(c / 20), 1, 5)) + '☆'.repeat(5 - clamp(Math.round(c / 20), 1, 5));
      L.push(`${f.pax} passengers · comfort ${c}% ${stars}`);
      if (ok && f.km) { const rev = f.pax * (55 + f.km * 0.11), fuel = used * 0.85; L.push(`Revenue ${money(rev)} · fuel ${money(fuel)} (${(used / 1000).toFixed(1)} t) · result ${money(rev - fuel)}`); }
    } else if (used > 0) L.push(`Fuel used ${used > 2000 ? (used / 1000).toFixed(1) + ' t' : Math.round(used) + ' kg'} · time ${fmtT(this.t)}`);
    if (S.incursion) L.push('Runway incursion recorded.');
    if (S.bridgeHit) L.push('The aircraft moved with the jet bridge attached.');
    if (S.atc) L.push(S.atc.length ? `ATC: ${S.atc.length} deviation${S.atc.length > 1 ? 's' : ''} — ${S.atc.join('; ')}` : 'ATC: no deviations');
    this.result = { ok, title: ok ? (f && f.pax ? 'Flight complete' : 'Mission complete') : 'Mission failed', text: (m && m.name ? m.name + '\n' : '') + L.join('\n') };
  }

  // ---------------- display ----------------
  hud() {
    const pl = this.plane; if (!pl || !this.panel) return null;
    const f = this.flight, m = this.mission, lines = [], O = this.objs[this.oi];
    const title = m ? (f && f.dest ? `${this.callsign} · ${this.dep} → ${f.dest}` : m.name || 'Mission') : (this.route || this.atGate || pl.wow ? 'Ground' : null);
    if (O && O.id !== 'free') lines.push(['▸ ' + O.label, '#F5C518']);
    if (f && f.pax) {
      if (this.atGate && !this.landed && f.boarded < f.pax) lines.push([`Boarding ${Math.floor(f.boarded)} / ${f.pax}${this.warp > 1 ? ' · ×' + this.warp : ''}`, null, f.boarded / f.pax]);
      else if (this.parked && this.doors) lines.push([`Deboarding ${Math.floor(f.deboarded)} / ${f.pax}${this.warp > 1 ? ' · ×' + this.warp : ''}`, null, f.deboarded / f.pax]);
      else lines.push([`${f.pax} passengers · comfort ${Math.round(this.stats.comfort)}%`, this.stats.comfort < 70 ? '#FFC450' : null]);
    }
    if (pl.wow && (this.doors || this.atGate)) {
      const b = this.stand && this.stand.bridge;
      lines.push([`Doors ${this.doors ? 'open' : 'closed'}${b && this.spec.mtow > 20000 ? ' · jet bridge ' + (b.pose > 0.98 ? 'on' : b.pose < 0.02 ? 'clear' : 'moving') : ''}${pl.engOff ? ' · engines off' : ''}`, this.doors && pl.vel.length() > 0.5 ? '#FF7A5C' : null]);
    }
    let taxi = null;
    if (pl.wow && (this.route || this.push || this.assist || this.parked || pl.vel.length() > 0.3)) {
      taxi = { gs: pl.vel.length() / KT, assist: this.assist, assistV: this.assistV, push: this.push && !this.push.done };
      const r = this.route;
      if (r) {
        taxi.to = r.goal.stand ? 'STAND ' + r.goal.stand.ref : 'RWY ' + this.rwName(r.goal); taxi.via = r.names.slice(0, 5).join(' '); taxi.remain = Math.max(0, r.len - this.s);
        taxi.next = this.nextTurn(); if (taxi.next && taxi.next.d > 600) taxi.next = null;
        if (r.hold && !r.cleared) taxi.hold = { d: r.hold.s - this.s, rwy: this.rwName(r.goal) };
        if (r.hold && r.cleared && r.goal.R) taxi.cleared = this.rwName(r.goal);
        if (this.off > 25) taxi.offRoute = Math.round(this.off);
      }
      if (this.stand && this.landed && !this.parked) { const st = this.atStand(); if (st && st.along < 80 && st.along > -3) taxi.dock = st; }
    }
    if (!pl.wow && this.navT) {
      const T = this.navT, d = Math.hypot(T.x - pl.pos.x, T.z - pl.pos.z), brg = (Math.atan2(T.x - pl.pos.x, -(T.z - pl.pos.z)) / D2R + 360) % 360, gs = Math.max(30, Math.hypot(pl.vel.x, pl.vel.z));
      lines.push([`${T.name} ${(d / NM).toFixed(d < 10 * NM ? 1 : 0)} nm · ${String(Math.round(brg)).padStart(3, '0')}° · ${fmtT(d / gs)}${pl.ap.on && pl.ap.nav ? ' · AP NAV' : ''}`, '#9fd0ff']);
      if (T.thr) {
        const dt = Math.hypot(T.thr.x - pl.pos.x, T.thr.z - pl.pos.z);
        if (dt < 12 * NM) { const want = T.thr.e + Math.tan(3 * D2R) * dt, dev = (pl.pos.y - want) / FT; lines.push([`Glide path ${Math.abs(dev) < 60 ? 'on' : (dev > 0 ? '+' : '−') + Math.round(Math.abs(dev) / 10) * 10 + ' ft ' + (dev > 0 ? 'high' : 'low')} · RWY ${T.rwy}`, Math.abs(dev) > 300 ? '#FFC450' : '#70D68A']); }
      }
    }
    if (m && m.timeLimit && !this.result) lines.push([`Time ${fmtT(this.t)} of ${m.timeLimit} min`, this.t > m.timeLimit * 48 ? '#FFC450' : null]);
    // the next thing to press
    let hint = '';
    if (pl.wow) {
      if (this.atGate && this.doors && !this.landed) hint = f && f.pax && f.boarded < f.pax ? '. speeds up boarding · 9 close doors' : '9 close doors';
      else if (this.atGate && !this.landed && !this.push && this.stand && !this.route) hint = '7 push back · 6 taxi route';
      else if (this.push && !this.push.done) hint = 'A / D swing the tail · 7 stop';
      else if (this.route && !this.assist) hint = '8 taxi assist · follow the green lights';
      else if (!this.route && !this.parked && pl.vel.length() < 15) hint = '6 taxi route · 8 speed hold';
      else if (this.parked && f && f.pax && f.deboarded < f.pax) hint = '. speeds up deboarding';
    }
    if (!title && !lines.length && !taxi) return null;
    return { title: title || '', lines, taxi, hint };
  }
  // lines for the moving map, in the world frame
  mapPaths(range) {
    const pl = this.plane; if (!pl) return [];
    const out = [], a = this.route ? this.route.apt : this.groundApt();
    if (a && range <= 5) {
      const segs = []; for (const E of a.edges) { if (E.dead) continue; const p = a.nodes[E.a], q = a.nodes[E.b]; segs.push([a.toW(p.x, p.z), a.toW(q.x, q.z)]); }
      out.push({ segs, col: 'rgba(232,230,220,0.35)', w: 1.2 });
      if (this.stand && this.standApt === a) out.push({ dot: a.toW(this.stand.x, this.stand.z), col: '#F5C518', label: this.stand.ref });
    }
    if (this.route) { const r = this.route, pts = r.pts.map(p => r.apt.toW(p[0], p[1])); out.push({ pts, col: '#5dff7a', w: 3, from: this.k - 1 }); if (r.hold && !r.cleared) out.push({ dot: r.apt.toW(r.hold.x, r.hold.z), col: '#ff4a3a' }); }
    if (!pl.wow && this.nav.length) { const pts = [[pl.pos.x, pl.pos.z]]; const T = this.navT; if (T) pts.push([T.x, T.z]); for (let i = this.navI + 1; i < this.nav.length; i++) { const l = W.toLocal(this.nav[i].lat, this.nav[i].lon); pts.push([l.x, l.z]); } out.push({ pts, col: '#d77bff', w: 2 }); }
    return out;
  }
}
