// Drivable vehicles: cars, armour, surface ships and a nuclear submarine, with their physics, weapons and battles;
// plus realistic refuelling and rearming for every vehicle and aircraft: airfield fuel trucks and weapons loaders,
// real petrol stations from OpenStreetMap, battlefield supply trucks, a fleet oiler (UNREP) and air-to-air tankers.
import * as THREE from 'three';
import * as W from './world.js';
import { buildShip, SHIP_TYPES, buildAircraft, buildVehicle } from './models.js';
import { buildCar, buildHumvee, buildTank, buildTechnical, buildSubmarine, buildServiceTruck } from './vehmodels.js';
import { buildInterior } from './interiors.js';
import { buildPerson, animatePerson, defaultPerson } from './people.js';

const D2R = Math.PI / 180, KT = 0.514444, G = 9.80665;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), ZERO = new THREE.Vector3();
const fwdOf = h => new THREE.Vector3(Math.sin(h), 0, -Math.cos(h));
const rightOf = h => new THREE.Vector3(Math.cos(h), 0, Math.sin(h));
const isWater = (x, z) => { const g = W.toGeo(x, z); return W.groundInfo(g.lat, g.lon).water; };
const seabed = (x, z) => { const g = W.toGeo(x, z); return W.rawElev(g.lat, g.lon); };
const fmtT = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------------- vehicle catalogue ----------------
export const VEHICLES = [
  { id: 'v_walk', cat: 'On foot', cls: 'person', name: 'Walk (on foot)', mass: 70, power: 0.3, vmax: 5, vrev: 1, fuel: 1, fuelName: '', armor: 1, crew: '1',
    desc: 'Explore a city on foot. You start on the pavement of a street in the town or city the chosen airport serves, with pedestrians walking along the streets. Everyone, you included, is a man in a black suit, white tie and sunglasses. W/S walk, A/D turn, hold Shift to run, Space to jump.' },
  { id: 'v_sedan', cat: 'Cars and trucks', cls: 'car', name: 'Family sedan', body: 'sedan', paint: '#203c78', mass: 1500, power: 150, vmax: 58, vrev: 9, cda: 0.62, crr: 0.012, wheelbase: 2.8, grip: 0.95, fuel: 46, fuelName: 'Petrol', bsfc: 0.26, idle: 0.0002, armor: 1, crew: '1 + 4', gears: 6,
    desc: 'Mid-size saloon, 150 kW petrol engine, six-speed automatic, 60 litre tank. Refuel at real petrol stations from OpenStreetMap (O shows the nearest one).' },
  { id: 'v_suv', cat: 'Cars and trucks', cls: 'car', name: 'SUV', body: 'suv', paint: '#5b5f66', mass: 2100, power: 220, vmax: 55, vrev: 9, cda: 0.95, crr: 0.013, wheelbase: 2.9, grip: 0.9, fuel: 63, fuelName: 'Petrol', bsfc: 0.27, idle: 0.0003, armor: 1.2, crew: '1 + 6', gears: 8,
    desc: 'Seven-seat sport utility vehicle with a 220 kW V6 and an 85 litre tank.' },
  { id: 'v_pickup', cat: 'Cars and trucks', cls: 'car', name: 'Pickup truck', body: 'pickup', paint: '#a32020', mass: 2400, power: 290, vmax: 50, vrev: 9, cda: 1.05, crr: 0.014, wheelbase: 3.7, grip: 0.88, fuel: 74, fuelName: 'Petrol', bsfc: 0.28, idle: 0.0004, armor: 1.3, crew: '1 + 4', gears: 10,
    desc: 'Full-size pickup with a 290 kW V8 and a 100 litre tank.' },
  { id: 'v_humvee', cat: 'Cars and trucks', cls: 'car', name: 'HMMWV M1114 (armed)', body: 'humvee', paint: '#8b7d5a', mil: true, mass: 5500, power: 142, vmax: 31, vrev: 6, cda: 1.5, crr: 0.02, wheelbase: 3.3, grip: 0.8, fuel: 79, fuelName: 'JP-8', bsfc: 0.24, idle: 0.0006, armor: 2.5, crew: '4', gears: 4,
    weapons: { gun: { name: 'M2 .50 cal', rounds: 800, rps: 9.5, vel: 890, dmg: 9, spread: 0.004, range: 1800 }, missiles: [{ t: 'agm', name: 'BGM-71 TOW', n: 4 }, { t: 'davy', name: 'M29 Davy Crockett (W54, 20 t)', n: 1, label: 'Nuclear' }], bombs: null }, flares: 8, smoke: true,
    desc: 'Up-armoured Humvee, 6.5 litre turbo-diesel. Roof ring mount with an M2 .50 cal machine gun and a TOW anti-tank missile launcher (range 3.75 km), plus one M29 Davy Crockett recoilless nuclear round (R selects it; it lobs about 2 km, so fire it from far enough away). Supply trucks bring fuel and ammunition (O).' },
  { id: 'v_m1', cat: 'Armour', cls: 'tank', name: 'M1A2 Abrams', body: 'tank', style: 'm1', paint: '#a38f68', mil: true, mass: 66800, power: 1120, vmax: 18.6, vrev: 11, cda: 6, crr: 0.03, grip: 0.75, fuel: 1500, fuelName: 'JP-8', bsfc: 0.38, idle: 0.0085, armor: 7, crew: '4', turbine: true,
    weapons: { gun: { name: 'M256 120 mm', rounds: 42, rps: 1 / 6, vel: 1650, dmg: 170, spread: 0.0004, he: 0.9, shell: true, range: 4000 }, mg: { name: 'M240 7.62 mm coax', rounds: 10800, rps: 12, vel: 850, dmg: 4, spread: 0.004, range: 1100 }, missiles: [], bombs: null }, flares: 24, smoke: true,
    desc: 'Main battle tank. 1,500 hp AGT1500 gas turbine (thirsty: about 1,900 litres for 400 km), governed to 67 km/h. 120 mm smoothbore with a laser-rangefinder fire-control computer, coaxial machine gun, smoke grenades.' },
  { id: 'v_ddg', cat: 'Ships', cls: 'ship', hull: 'destroyer', name: 'Arleigh Burke-class destroyer', mil: true, mass: 9.2e6, power: 78000, vmax: 16.7, tau: 34, turnR: 460, fuel: 1.3e6, fuelName: 'F-76 marine diesel', burnFull: 5, hotel: 0.15, armor: 10, crew: '330', turbine: true, ciws: true,
    weapons: { gun: { name: 'Mk 45 5-inch/62', rounds: 600, rps: 0.33, vel: 808, dmg: 80, spread: 0.0012, he: 1.6, shell: true, range: 24000 }, missiles: [{ t: 'agm', name: 'RGM-84 Harpoon', n: 8 }, { t: 'radar', name: 'SM-2 Standard', n: 24 }, { t: 'tlam', name: 'BGM-109 Tomahawk', n: 16, label: 'Cruise' }, { t: 'tlamn', name: 'TLAM-N (W80, 150 kt)', n: 2, label: 'Nuclear' }], bombs: null }, flares: 60,
    desc: 'Guided-missile destroyer, 155 m, four LM2500 gas turbines (100,000 shp), more than 30 knots — about 32 at flank speed. 5-inch gun, Harpoon anti-ship and SM-2 air-defence missiles, Tomahawk land-attack cruise missiles (conventional and nuclear) from the vertical launchers, automatic Phalanx CIWS, chaff. Refuels at sea from a fleet oiler (UNREP).' },
  { id: 'v_pc', cat: 'Ships', cls: 'ship', hull: 'patrol', name: 'Patrol boat (Cyclone-class)', mil: true, mass: 3.3e5, power: 10000, vmax: 18, tau: 10, turnR: 110, fuel: 4e4, fuelName: 'F-76 marine diesel', burnFull: 0.65, hotel: 0.01, armor: 1.8, crew: '28',
    weapons: { gun: { name: 'Mk 38 25 mm', rounds: 900, rps: 3, vel: 1100, dmg: 14, spread: 0.002, he: 0.25, shell: true, range: 4000 }, missiles: [{ t: 'agm', name: 'BGM-176 Griffin', n: 6 }], bombs: null }, flares: 20,
    desc: '45 m coastal patrol ship, four diesels, 35 knots. 25 mm chain gun and Griffin missiles.' },
  { id: 'v_yacht', cat: 'Ships', cls: 'ship', hull: 'yacht', name: 'Sailing yacht', mass: 9000, power: 40, vmax: 4.3, tau: 10, turnR: 22, fuel: 150, fuelName: 'Diesel', burnFull: 0.0022, hotel: 0, armor: 0.6, crew: '2 + 4',
    desc: '14 m cruising yacht under its 40 kW auxiliary diesel, about 8 knots (its hull speed). Refuel at a fuel dock: stop within 300 m of the shore.' },
  { id: 'v_box', cat: 'Ships', cls: 'ship', hull: 'container', name: 'Container ship (300 m)', mass: 1.5e8, power: 60000, vmax: 12.6, tau: 380, turnR: 950, fuel: 8e6, fuelName: 'Heavy fuel oil', burnFull: 2.6, hotel: 0.12, armor: 9, crew: '24',
    desc: '14,000 TEU container ship. It takes minutes to gather way and a kilometre and a half to turn. Bunkering within 2 km of the coast.' },
  { id: 'v_ssn', cat: 'Submarines', cls: 'sub', name: 'Virginia-class attack submarine', mil: true, mass: 7.9e6, power: 30000, vmax: 10.3, vsub: 18, tau: 46, turnR: 380, nuclear: true, testDepth: 240, crushDepth: 450, axis: 3.4, armor: 2.5, crew: '135',
    weapons: { gun: null, torp: { name: 'Mk 48 ADCAP', n: 16 }, missiles: [{ t: 'agm', name: 'UGM-84 Harpoon', n: 4 }, { t: 'tlam', name: 'BGM-109 Tomahawk', n: 12, label: 'Cruise' }, { t: 'tlamn', name: 'TLAM-N (W80, 150 kt)', n: 2, label: 'Nuclear' }, { t: 'ntorp', name: 'Mk 45 ASTOR (W34, 11 kt)', n: 2, label: 'Nuc torp' }], bombs: null }, flares: 12,
    desc: 'Nuclear attack submarine, 115 m, 20 knots surfaced (wave-making drag) and 35 knots deep, where it is fastest, test depth about 240 m. Space or Enter fires the selected weapon, R selects: Mk 48 wire-guided torpedoes, tube-launched Harpoons, Tomahawk cruise missiles from the bow vertical launchers (conventional or TLAM-N nuclear, fired at the designated target or 40 km ahead), and the Mk 45 ASTOR nuclear torpedo. Noisemakers. Nuclear powered: it never needs fuel.' },
];
for (const s of VEHICLES) { s.mtow = s.mass; s.eng = { type: s.turbine ? 'turbofan' : 'piston', blades: 2, n: 1 }; s.flares = s.flares || 0; }
export const VEHICLE_MAP = new Map(VEHICLES.map(v => [v.id, v]));
const ORDERS = [-0.6, -0.4, -0.2, 0, 0.25, 0.5, 0.8, 1], ORDER_NAMES = ['Full astern', 'Half astern', 'Slow astern', 'Stop', 'Slow ahead', 'Half ahead', 'Full ahead', 'Flank speed'];
const SHIP_EYE = { destroyer: [0, 12.6, -31.6], patrol: [0, 6, -4.8], yacht: [0, 1.4, 4], container: [0, 35.6, 81.5] };
const SHIP_GUN = { destroyer: [0, 4.4, -61], patrol: [0, 2.2, -15.5] };
const SHIP_VLS = { destroyer: [0, 4, -45], patrol: [0, 3, 6] };

export function vehicleModel(spec) {
  let m;
  if (spec.cls === 'person') { const p = buildPerson(spec.look || defaultPerson()); m = { root: p.root, person: p, len: p.len, wid: p.wid, hgt: p.hgt, radius: p.radius, eye: p.eye }; }
  else if (spec.cls === 'car') m = spec.body === 'humvee' ? buildHumvee(spec.paint) : buildCar(spec.body, spec.paint);
  else if (spec.cls === 'tank') m = buildTank(spec.paint, spec.style);
  else if (spec.cls === 'sub') m = buildSubmarine();
  else {
    const T = SHIP_TYPES[spec.hull]; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const root = new THREE.Group(); root.add(buildShip(spec.hull, rnd));
    m = { root, len: T.L, wid: T.B, hgt: T.H, draft: T.draft, radius: T.L / 2, eye: new THREE.Vector3(...SHIP_EYE[spec.hull]) };
  }
  m.parts = { stores: [], gear: new THREE.Group(), lights: [] }; m.noseZ = -m.len / 2; m.hard = []; m.contacts = []; m.nozzles = [];
  return m;
}

// low-angle ballistic solution (gravity, no drag — matches the projectile model) with target lead; writes a unit vector
export function aimBallistic(from, tgt, relVel, v0, out) {
  let tx = tgt.x, ty = tgt.y, tz = tgt.z;
  for (let k = 0; k < 4; k++) {
    const dx = tx - from.x, dz = tz - from.z, dy = ty - from.y, R = Math.max(1, Math.hypot(dx, dz)), v2 = v0 * v0;
    const disc = v2 * v2 - G * (G * R * R + 2 * dy * v2);
    if (disc < 0) return null;
    const th = Math.atan((v2 - Math.sqrt(disc)) / (G * R)), t = R / (v0 * Math.cos(th));
    if (k === 3) { out.set(dx / R * Math.cos(th), Math.sin(th), dz / R * Math.cos(th)); return t; }
    tx = tgt.x + relVel.x * t; ty = tgt.y + relVel.y * t; tz = tgt.z + relVel.z * t;
  }
  return null;
}
function lineOfSight(a, b) {
  for (let i = 1; i < 14; i++) { const f = i / 14, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, y = a.y + (b.y - a.y) * f; if (W.heightLocal(x, z) > y + 0.5) return false; }
  return true;
}

// ---------------- the player's vehicle ----------------
export class Vehicle {
  constructor(spec, scene, opt = {}) {
    this.spec = spec; this.cls = spec.cls; this.isVehicle = true; this.scene = scene;
    this.model = vehicleModel(spec); scene.add(this.model.root);
    this._hp = 100; this.crashed = false; this.crashCause = ''; this.events = []; this.killer = '';
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.w = new THREE.Vector3();
    this.tgtPos = new THREE.Vector3();
    this.fuel = spec.nuclear ? 1 : spec.fuel * (opt.fuelFrac ?? 0.6);
    this.v = 0; this.vy = 0; this.hdg = 0; this.steer = 0; this.rud = 0; this.order = 0; this.yawRate = 0; this.pitch = 0; this.roll = 0;
    this.depth = 0; this.depthOrder = 0; this.dpitch = 0; this.aground = false;
    // fields the shared aircraft code reads (camera, sound, combat, HUD)
    this.heading = 0; this.agl = 0; this.ias = 0; this.V = 0; this.mach = 0; this.n1 = 0.2; this.thr = 0; this.abPos = 0; this.propSpin = 0;
    this.alpha = 0; this.alphaS = 1; this.stall = 0; this.onGround = true; this.wow = 1; this.storesMass = 0; this.nzAero = 1; this.ap = { on: false, at: false };
    this.gearPos = 0; this.engOff = false; this.ff = 0;
    this.tYaw = 0; this.tPitch = 0; this.aimDir = new THREE.Vector3(0, 0, -1); this.reload = 0; this.wsel = spec.weapons && spec.weapons.torp ? 'torp' : 'gun';
    this.fcs = false; this.aligned = false; this.firingNow = false; this.smokeT = 0; this.pingT = 0; this.firedT = 0; this.torpWarn = 0; this.msgT = 0; this.fxT = 0; this.collT = 0; this.waterT = 0;
    this.gear = 'P'; this.rpm = 800;
    // inside view (key 1): the cabin / driver's station / control room; 'sight' is the gunner's sight or periscope
    this.interior = buildInterior(spec, this.model); this.inner = 'interior';
    if (this.interior) { this.model.exterior = [...this.model.root.children]; this.model.root.add(this.interior.group); this.interior.group.visible = false; }
  }
  get inside() { return !!this.interior && this.inner === 'interior'; }
  stationName() {
    if (!this.interior) return this.cls === 'ship' ? 'Bridge' : this.cls === 'person' ? 'First person' : 'Cockpit view';
    if (this.inner === 'interior') return this.interior.label;
    return this.cls === 'sub' ? 'Periscope (photonics mast)' : this.cls === 'tank' ? "Gunner's sight" : 'Roof gunner';
  }
  toggleInner() { if (this.interior && this.armed) this.inner = this.inner === 'interior' ? 'sight' : 'interior'; return this.stationName(); }
  get hp() { return this._hp; }
  set hp(v) { const d = this._hp - v; this._hp = d > 0 ? this._hp - d / this.spec.armor : v; }
  get gearH() { return 0; }
  get mass() { return this.spec.mass + (this.spec.nuclear ? 0 : this.fuel); }
  get armed() { return !!(this.spec.weapons && (this.spec.weapons.gun || this.spec.weapons.torp)); }
  curGun() { const w = this.spec.weapons; if (!w) return null; return this.wsel === 'mg' ? w.mg : w.gun; }
  say(t, d = 2.5) { if (this.msgFn) this.msgFn(t, d); }

  place(x, z, hdg) {
    this.hdg = hdg; this.pos.set(x, 0, z); this.v = 0; this.vy = 0;
    if (this.cls === 'ship') this.pos.y = W.SEA;
    else if (this.cls === 'sub') this.pos.y = W.SEA - this.spec.axis;
    else this.pos.y = W.heightLocal(x, z) + 0.05;
    this.updateAttitude(0); this.sync();
  }
  // combat wiring: sensors, lock envelopes, weapon names, extra ammunition
  initCombat(cs) {
    const s = this.spec, w = s.weapons;
    cs.lockAnyAngle = this.cls === 'ship' || this.cls === 'sub';
    cs.lockRange = this.cls === 'car' ? { agm: 3750 } : this.cls === 'tank' ? { agm: 4000 } : { agm: 120000, radar: 150000, ir: 14000 };
    cs.sensor = this.cls === 'sub' ? ['ship'] : null;
    this.ranges = this.cls === 'sub' ? [10000, 20000, 40000] : this.cls === 'ship' ? [18520, 37040, 74080, 148160] : [2000, 4000, 8000, 16000];
    cs.radarRange = this.ranges[1];
    cs.wpnNames = {}; if (w) for (const m of w.missiles || []) cs.wpnNames[m.t] = m.name;
    if (w && w.mg) cs.ammo.mg = w.mg.rounds;
    if (w && w.torp) cs.ammo.torp = w.torp.n;
    cs.full = { ...cs.ammo };
    cs.autoWpn = false; cs.wpn = w && w.missiles && w.missiles.length ? w.missiles[0].t : 'agm';
  }
  cycleRange(cs) { const i = this.ranges.indexOf(cs.radarRange); cs.radarRange = this.ranges[(i + 1) % this.ranges.length]; return cs.radarRange; }

  // ---- per frame
  step(dt, keys, ctx) {
    const k = c => keys.has(c);
    if (this.crashed) { this.wreck(dt, ctx); this.sync(); return; }
    if (this.cls === 'person') this.stepWalk(dt, k, ctx);
    else if (this.cls === 'car' || this.cls === 'tank') this.stepLand(dt, k, ctx); else this.stepSea(dt, k, ctx);
    // fuel
    if (!this.spec.nuclear && ctx.fuelUse) { this.fuel = Math.max(0, this.fuel - this.ff * dt); if (this.fuel <= 0 && !this.outOfFuel) { this.outOfFuel = true; this.say('Out of fuel — engine stopped. Refuel with O', 5); } }
    if (this.fuel > 0) this.outOfFuel = false;
    this.smokeT = Math.max(0, this.smokeT - dt); this.pingT = Math.max(0, this.pingT - dt); this.firedT = Math.max(0, this.firedT - dt); this.torpWarn = Math.max(0, this.torpWarn - dt); this.msgT -= dt;
    // shared fields
    this.heading = ((this.hdg / D2R) % 360 + 360) % 360;
    this.V = Math.abs(this.v); this.ias = this.V;
    const fw = fwdOf(this.hdg); this.vel.set(fw.x * this.v, this.cls === 'car' || this.cls === 'tank' ? this.vy : 0, fw.z * this.v);
    this.tgtPos.copy(this.pos).y += this.cls === 'sub' ? 0 : this.model.hgt * (this.cls === 'ship' ? 0.3 : 0.45);
    if (this.armed) { this.updateAim(dt, ctx); this.fireGun(dt, ctx); }
    if (this.spec.ciws) this.ciws(dt, ctx.cs);
    if (this.hp <= 0) this.doCrash(this.killer || 'Destroyed');
    this.sync();
    this.effects(dt, ctx.cs);
  }

  stepLand(dt, k, ctx) {
    const s = this.spec, tank = this.cls === 'tank';
    const fw = k('KeyW') || k('ArrowUp'), bk = k('KeyS') || k('ArrowDown');
    const st = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    this.steer += clamp(st - this.steer, -dt * 2.6, dt * 2.6);
    const vAbs = Math.abs(this.v), engine = !this.engOff && this.fuel > 0;
    let thr = 0, brake = k('KeyB') ? 1 : 0;
    if (fw) { if (this.v < -0.4) brake = 1; else thr = 1; }
    if (bk) { if (this.v > 0.4) brake = 1; else thr = -1; }
    if (!engine) thr = 0;
    this.thr = Math.abs(thr);
    let F = 0;
    if (thr) {
      const vlim = thr > 0 ? s.vmax : s.vrev;
      F = Math.sign(thr) * Math.min(this.mass * G * s.grip, s.power * 1000 * 0.85 / Math.max(vAbs, 2.5)) * (vAbs < vlim || Math.sign(this.v) !== Math.sign(thr) ? 1 : 0) * (thr < 0 ? 0.55 : 1);
    }
    const drag = 0.5 * 1.225 * s.cda * this.v * vAbs, roll = s.crr * this.mass * G * Math.sign(this.v) * Math.min(1, vAbs / 0.5);
    const slope = this.air ? 0 : -this.mass * G * Math.sin(this.pitch);
    if (!this.air) this.v += (F - drag - roll + slope) / this.mass * dt;
    if (!this.air && (brake || (!thr && vAbs < 0.5))) { const b = s.grip * G * 0.85 * dt * (brake ? 1 : 0.5); this.v = Math.abs(this.v) <= b ? 0 : this.v - Math.sign(this.v) * b; }
    // fuel: brake-specific consumption on the power actually delivered, a part-load penalty, and idle
    const P = Math.abs(F * this.v) / 1000;
    this.ff = engine ? s.idle + P * s.bsfc * 1.35 / 3600 : 0;
    // transmission / engine speed for the sound and the dash
    if (tank) { this.gear = this.v < -0.2 ? 'R' : thr ? 'D' : 'N'; this.rpm = engine ? 1100 + 1900 * Math.min(1, Math.abs(F) / (this.mass * G * s.grip) + vAbs / s.vmax * 0.5) : 0; }
    else {
      const n = s.gears, band = s.vmax / n, g = this.v < -0.2 ? 0 : Math.min(n, Math.floor(vAbs / band) + 1);
      this.gear = this.v < -0.2 ? 'R' : vAbs < 0.2 && !thr ? 'P' : 'D' + g;
      this.rpm = engine ? 800 + (vAbs < 0.2 ? thr * 1200 : ((vAbs % band) / band * 0.55 + 0.35) * 5200 * (0.6 + 0.4 * this.thr)) : 0;
    }
    this.n1 = engine ? 0.18 + 0.7 * this.rpm / (tank ? 3000 : 6500) : 0; this.propSpin = this.rpm / 60 * (tank ? 0 : 1);
    // steering: tanks neutral-steer; wheeled vehicles follow the bicycle model up to the tyre grip
    let yr;
    if (tank) yr = this.steer * (0.6 - Math.min(0.3, vAbs * 0.016)) * (engine ? 1 : 0.2);
    else {
      const maxA = 0.62 / (1 + vAbs * 0.045), lim = s.grip * G / Math.max(vAbs, 1);
      yr = clamp(this.v / s.wheelbase * Math.tan(this.steer * maxA), -lim, lim);
    }
    if (this.air) yr = 0;
    this.yawRate = yr; this.hdg += yr * dt;
    const f = fwdOf(this.hdg), r = rightOf(this.hdg);
    this.pos.x += f.x * this.v * dt; this.pos.z += f.z * this.v * dt;
    this.collide(dt, ctx, f, r);
    // terrain: four contact points give height, pitch and roll; leave the ground over crests and land again
    const L2 = this.model.len * 0.4, W2 = this.model.wid * 0.4, x = this.pos.x, z = this.pos.z, H = W.heightLocal;
    const hF = H(x + f.x * L2, z + f.z * L2), hB = H(x - f.x * L2, z - f.z * L2), hR = H(x + r.x * W2, z + r.z * W2), hL = H(x - r.x * W2, z - r.z * W2);
    const gy = (hF + hB + hR + hL) / 4, prevY = this.pos.y;
    if (this.pos.y > gy + 0.08) { this.air = true; this.vy -= G * dt; this.pos.y += this.vy * dt; }
    if (this.pos.y <= gy + 0.08) {
      if (this.air && this.vy < -7 && ctx.crashes) { this.hp -= (-this.vy - 7) * 5; this.say('Hard landing', 1.5); this.killer = 'Wrecked on landing'; }
      this.air = false; this.vy = clamp((gy - prevY) / Math.max(dt, 1e-3), -15, 15) * 0.9; this.pos.y = gy;
      this.pitch += (Math.atan2(hF - hB, 2 * L2) - this.pitch) * Math.min(1, dt * 9);
      this.roll += (Math.atan2(hR - hL, 2 * W2) - this.roll) * Math.min(1, dt * 9);
    }
    this.q.setFromEuler(_e.set(this.pitch, -this.hdg, this.roll, 'YXZ'));
    this.agl = Math.max(0, this.pos.y - gy);
    // driving into the sea
    this.waterT -= dt;
    if (this.waterT <= 0) { this.waterT = 0.25; if (isWater(this.pos.x, this.pos.z) && gy <= W.SEA + 0.6) { ctx.cs.dust(this.pos.clone(), true); this.doCrash('Drove into the water'); } }
  }

  // on foot: walk, run (Shift, while you have the breath), turn, jump; buildings, cars and deep water stop you
  stepWalk(dt, k, ctx) {
    const p = this.model.person, sp = p.sp, H = W.heightLocal;
    const fw = k('KeyW') || k('ArrowUp'), bk = k('KeyS') || k('ArrowDown'), run = k('ShiftLeft') || k('ShiftRight');
    const st = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    if (this.stamina == null) { this.stamina = 1; this.walked = 0; this.streetT = 0; this.street = ''; this.puffed = false; }
    const running = fw && run && !this.puffed;
    const want = fw ? (running ? sp.run : sp.walk) : bk ? -sp.walk * 0.55 : 0;
    if (!this.air) this.v += clamp(want - this.v, -dt * 7, dt * (running ? 4.5 : 3.5));
    const fast = Math.abs(this.v) > sp.walk * 1.45;
    this.stamina = clamp(this.stamina + dt * (fast ? -1 / (p.look.age === 'older' ? 10 : p.look.build === 'heavy' ? 16 : 28) : 1 / 14), 0, 1);
    if (this.stamina <= 0.01 && !this.puffed) { this.puffed = true; this.say('Out of breath — walk for a bit', 2); }
    if (this.puffed && this.stamina > 0.35) this.puffed = false;
    this.yawRate = st * (fast ? 1.7 : 2.4); this.hdg += this.yawRate * dt;
    // move, sliding along walls and parked obstacles
    const f = fwdOf(this.hdg), dx = f.x * this.v * dt, dz = f.z * this.v * dt, y = this.pos.y + 1;
    const blocked = (x, z) => {
      const sg = Math.sign(this.v || 1), px = x + f.x * 0.3 * sg, pz = z + f.z * 0.3 * sg;
      if (W.obstacleHits([{ x: px, y, z: pz }]).building) return 'wall';
      if (isWater(px, pz) && H(px, pz) <= W.SEA + 0.5) return 'water';
      for (const c of W.groundVehicles({ x: px, y, z: pz }, 3)) if (Math.hypot(c.wx - px, c.wz - pz) < (c.n ? 2.2 : 1.6)) return 'car';
      return null;
    };
    if (dx || dz) {
      const b = blocked(this.pos.x + dx, this.pos.z + dz);
      if (!b) { this.pos.x += dx; this.pos.z += dz; }
      else if (!blocked(this.pos.x + dx, this.pos.z)) this.pos.x += dx;
      else if (!blocked(this.pos.x, this.pos.z + dz)) this.pos.z += dz;
      else { this.v *= 0.3; if (b === 'water' && this.msgT <= 0) { this.say('The water is too deep to wade into', 1.5); this.msgT = 3; } }
    }
    this.walked += Math.abs(this.v) * dt;
    // ground and jumping
    const gy = H(this.pos.x, this.pos.z) + 0.14;   // between the road surface and the raised pavement
    if (!this.air && k('Space') && !this.jumpHeld) { this.air = true; this.vy = p.look.age === 'older' ? 2.2 : 3.6; }
    this.jumpHeld = k('Space');
    if (this.air) { this.vy -= G * dt; this.pos.y += this.vy * dt; if (this.pos.y <= gy) { this.pos.y = gy; this.air = false; this.vy = 0; } }
    else this.pos.y = gy;
    this.pitch = 0; this.roll = 0; this.q.setFromEuler(_e.set(0, -this.hdg, 0, 'YXZ'));
    this.agl = Math.max(0, this.pos.y - gy);
    animatePerson(p, dt, this.v, this.air);
    this.n1 = 0; this.rpm = 0; this.ff = 0; this.thr = Math.abs(this.v) / sp.run; this.gear = '';
    // the street you are on, and (until you start walking) a move onto the nearest street once the map has loaded
    this.streetT -= dt;
    if (this.streetT <= 0) {
      this.streetT = 1;
      if (this.needStreet && this.walked < 3) {
        const s = W.streetSpot(this.pos.x, this.pos.z, 600);
        if (s) { this.needStreet = false; this.place(s.x, s.z, s.hdg); this.say(s.name ? 'You are on ' + s.name : 'You are on the street', 4); }
      }
      if (this.needStreet && (this.walked >= 3 || (this.needT = (this.needT || 0) + 1) > 120)) this.needStreet = false;
      this.street = W.streetName(this.pos.x, this.pos.z) || '';
    }
  }

  collide(dt, ctx, f, r) {
    const tank = this.cls === 'tank', vAbs = Math.abs(this.v), L2 = this.model.len * 0.5 * Math.sign(this.v || 1), y = this.pos.y + 1;
    this.collT -= dt; if (vAbs < 0.3) return;
    const pts = [{ x: this.pos.x + f.x * L2, y, z: this.pos.z + f.z * L2 }, { x: this.pos.x + f.x * L2 * 0.9 + r.x * this.model.wid * 0.45, y, z: this.pos.z + f.z * L2 * 0.9 + r.z * this.model.wid * 0.45 }, { x: this.pos.x + f.x * L2 * 0.9 - r.x * this.model.wid * 0.45, y, z: this.pos.z + f.z * L2 * 0.9 - r.z * this.model.wid * 0.45 }];
    const hit = W.obstacleHits(pts);
    if (hit.building) {
      if (tank && vAbs > 1.5) { W.breakBuilding(hit.bt, hit.building, vAbs * 4); this.v *= 0.4; ctx.cs.fx.sound('hit', this.pos, 1); }
      else {
        if (ctx.crashes && vAbs > 3) { this.hp -= vAbs * vAbs * 0.14; this.killer = 'Crashed into a building at ' + Math.round(vAbs * 3.6) + ' km/h'; }
        if (vAbs > 6) this.say('Crashed into a building', 2);
        this.pos.x -= f.x * this.v * dt * 3; this.pos.z -= f.z * this.v * dt * 3; this.v = -this.v * 0.15; ctx.cs.fx.sound('hit', this.pos, 1);
      }
    }
    for (const { t, q } of hit.trees) {
      if (tank || vAbs > 22) { W.breakTree(t, q, this.vel); this.v *= tank ? 0.85 : 0.5; if (!tank && ctx.crashes) { this.hp -= vAbs * 1.2; this.killer = 'Hit a tree'; } }
      else { if (ctx.crashes && vAbs > 3) { this.hp -= vAbs * vAbs * 0.12; this.killer = 'Hit a tree at ' + Math.round(vAbs * 3.6) + ' km/h'; } this.pos.x -= f.x * this.v * dt * 3; this.pos.z -= f.z * this.v * dt * 3; this.v = -this.v * 0.1; if (vAbs > 5) this.say('Hit a tree', 2); }
    }
    if (this.collT > 0) return;
    for (const c of W.groundVehicles(this.pos, this.model.len + 14)) {
      const d = Math.hypot(c.wx - this.pos.x, c.wz - this.pos.z); if (d > this.model.len * 0.5 + (c.n ? 4 : 2.3)) continue;
      this.collT = 0.6;
      if (tank) { W.hitVehicle(c, 999); this.v *= 0.9; ctx.cs.fx.sound('hit', this.pos, 1); this.say('Crushed a ' + W.vehicleName(c).toLowerCase(), 1.5); }
      else { const rel = Math.abs(this.v - (c.sp || 0) * 0.5); c.sp = 0; if (ctx.crashes && rel > 2) { this.hp -= rel * rel * (c.n ? 0.5 : 0.12); this.killer = c.n ? 'Hit by a train' : 'Collision with a ' + W.vehicleName(c).toLowerCase(); } this.v *= -0.2; ctx.cs.fx.sound('hit', this.pos, 1); if (rel > 4) this.say('Collision!', 1.5); }
      break;
    }
  }

  stepSea(dt, k, ctx) {
    const s = this.spec, sub = this.cls === 'sub';
    const st = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    if (st) this.rud = clamp(this.rud + st * dt * 0.45, -1, 1); else this.rud += clamp(-this.rud, -dt * 0.25, dt * 0.25);
    const vmax = sub ? s.vmax + (s.vsub - s.vmax) * clamp((this.depth - 4) / 26, 0, 1) : s.vmax,   // a submarine is fastest deep, clear of wave-making drag
      engine = !this.engOff && (s.nuclear || this.fuel > 0) && !this.aground;
    const target = engine ? ORDERS[this.order + 3] * vmax : 0;
    this.thr = Math.abs(ORDERS[this.order + 3]);
    const tau = s.tau * (Math.abs(target) < Math.abs(this.v) ? 1.7 : 1);
    this.v += (target - this.v) * (1 - Math.exp(-dt / tau));
    if (this.aground) this.v = 0;
    const rT = this.rud * this.v / s.turnR;
    this.yawRate += (rT - this.yawRate) * (1 - Math.exp(-dt / (2 + s.tau * 0.08)));
    this.hdg += this.yawRate * dt;
    const f = fwdOf(this.hdg);
    this.pos.x += f.x * this.v * dt; this.pos.z += f.z * this.v * dt;
    this.ff = s.nuclear || !engine ? 0 : s.hotel + s.burnFull * Math.abs(this.v / s.vmax) ** 3;
    this.n1 = engine ? 0.15 + 0.85 * Math.abs(this.v) / vmax : 0; this.propSpin = sub ? 4 : 5 + Math.abs(this.v) * 3; this.rpm = this.n1 * 100;
    // depth keeping (submarine): planes pitch the boat toward the ordered depth, trim tanks hold it when slow
    if (sub) {
      if (k('ArrowDown')) this.depthOrder = Math.min(s.crushDepth + 50, this.depthOrder + dt * 8);
      if (k('ArrowUp')) this.depthOrder = Math.max(0, this.depthOrder - dt * 8);
      const err = this.depthOrder - this.depth;
      const pT = Math.abs(this.v) > 1 ? clamp(-err * 0.012, -0.26, 0.26) : 0;
      this.dpitch += (pT - this.dpitch) * Math.min(1, dt * 0.5);
      const dd = -this.v * Math.sin(this.dpitch) + clamp(err * 0.04, -0.6, 0.6);
      this.depth = Math.max(0, this.depth + dd * dt); this.ddepth = dd;
      // sea floor
      const floor = seabed(this.pos.x, this.pos.z), bottom = W.SEA - s.axis - this.depth - 5.2;
      if (bottom < floor + 1) {
        if (dd > 1.5 || Math.abs(this.v) > 3) { this.hp -= (Math.abs(dd) + Math.abs(this.v)) * 4; this.killer = 'Collided with the sea floor'; this.say('Collision with the bottom!', 3); this.v *= 0.2; }
        this.depth = Math.max(0, W.SEA - s.axis - 5.2 - floor - 1); this.depthOrder = Math.min(this.depthOrder, this.depth);
      }
      if (this.depth > s.crushDepth) { this.hp -= dt * (this.depth - s.crushDepth) * 0.6; this.killer = 'Hull collapsed below crush depth'; }
      this.submerged = this.depth > 12;
      this.pos.y = W.SEA - s.axis - this.depth;
    } else this.pos.y = W.SEA;
    // running aground
    this.waterT -= dt;
    if (this.waterT <= 0) {
      this.waterT = 0.3;
      const bow = this.pos.clone().addScaledVector(f, this.model.len * 0.45 * Math.sign(this.v || 1)), draft = sub ? s.axis + 5.2 + this.depth : this.model.draft;
      const ground = seabed(bow.x, bow.z) > W.SEA - draft * 0.9 || !isWater(bow.x, bow.z) && seabed(bow.x, bow.z) > W.SEA;
      if (ground && !this.aground) { if (Math.abs(this.v) > 1) { this.hp -= Math.abs(this.v) * 6; this.killer = 'Ran aground'; } this.aground = true; this.v = 0; this.yawRate = 0; this.say('Ran aground! Back off with S (astern)', 4); }
      else if (!ground) this.aground = false;
      if (this.aground && ORDERS[this.order + 3] < 0) { this.aground = false; this.pos.addScaledVector(f, -2); }
    }
    this.updateAttitude(dt);
  }
  updateAttitude(dt) {
    if (this.cls === 'car' || this.cls === 'tank' || this.cls === 'person') { this.q.setFromEuler(_e.set(this.pitch, -this.hdg, this.roll, 'YXZ')); return; }
    const t = performance.now() / 1000, L = this.model.len, surf = this.cls !== 'sub' || this.depth < 6;
    const wave = surf ? 1 / Math.max(1, L / 25) : 0;
    const heel = clamp(-this.yawRate * this.v * (this.cls === 'sub' ? 0.3 : 0.9) / Math.max(1, L / 40), -0.2, 0.2);
    this.pitch = (this.cls === 'sub' ? this.dpitch : 0) + Math.sin(t * 0.55 + 1) * 0.02 * wave;
    this.roll = heel + Math.sin(t * 0.43) * 0.05 * wave;
    if (surf && this.cls === 'ship') this.pos.y = W.SEA + Math.sin(t * 0.7) * 0.4 * wave;
    this.q.setFromEuler(_e.set(this.pitch, -this.hdg, this.roll, 'YXZ'));
  }

  // ---- weapons
  muzzle(out) {
    const m = this.model;
    if (m.gun) { m.root.updateMatrixWorld(true); return out.copy(m.muzzle).applyMatrix4(m.gun.matrixWorld); }
    const g = SHIP_GUN[this.spec.hull] || [0, 2, -this.model.len / 2];
    return out.set(...g).applyQuaternion(this.q).add(this.pos);
  }
  updateAim(dt, ctx) {
    const cs = ctx.cs, gun = this.curGun(); if (!gun) return;
    const from = this.muzzle(_v3), sel = cs.sel;
    let want = null; this.fcs = false;
    if (sel && sel.alive && (sel.hostile || cs.manualT > 0 || sel.designated) && sel.pos.distanceTo(this.pos) < gun.range) {
      const rel = _v.copy(sel.vel || ZERO).sub(this.vel), aimAt = sel.tgtPos || sel.pos;
      if (aimBallistic(from, aimAt, rel, gun.vel, _v2) != null) { want = _v2; this.fcs = true; }
    }
    if (!want && ctx.view === 'cockpit' && this.inside) want = _v2.set(-Math.sin(this.tYaw) * Math.cos(this.tPitch), Math.sin(this.tPitch), -Math.cos(this.tYaw) * Math.cos(this.tPitch)).applyQuaternion(this.q);   // driving from inside: the turret holds where it is
    if (!want) { want = _v2.copy(ctx.camDir); if (ctx.view !== 'cockpit') { want.y += 0.1; want.normalize(); } }
    const l = _v.copy(want).applyQuaternion(_q.copy(this.q).invert());
    const yaw = Math.atan2(-l.x, -l.z), pitch = Math.asin(clamp(l.y, -1, 1));
    const lim = this.cls === 'tank' ? [-0.17, 0.35] : this.spec.body === 'humvee' ? [-0.25, 1.0] : [-0.25, 1.1];
    const rate = this.cls === 'tank' ? 0.7 : this.cls === 'ship' ? 0.5 : 1.2;
    const dy = angDiff(yaw, this.tYaw); this.tYaw += clamp(dy, -rate * dt, rate * dt);
    const pc = clamp(pitch, lim[0], lim[1]); this.tPitch += clamp(pc - this.tPitch, -rate * dt * 0.6, rate * dt * 0.6);
    this.aligned = Math.abs(angDiff(yaw, this.tYaw)) < 0.01 && Math.abs(pc - this.tPitch) < 0.01;
    if (this.model.turret) { this.model.turret.rotation.y = this.tYaw; this.model.gun.rotation.x = this.tPitch; this.model.root.updateMatrixWorld(true); this.aimDir.set(0, 0, -1).transformDirection(this.model.gun.matrixWorld); }
    else this.aimDir.set(-Math.sin(this.tYaw) * Math.cos(this.tPitch), Math.sin(this.tPitch), -Math.cos(this.tYaw) * Math.cos(this.tPitch)).applyQuaternion(this.q);
  }
  fireGun(dt, ctx) {
    const cs = ctx.cs, g = this.curGun(), key = this.wsel === 'mg' ? 'mg' : 'gun';
    this.reload = Math.max(0, this.reload - dt); this.firingNow = false;
    if (!g || !ctx.firing || this.cls === 'sub') return;
    if (cs.ammo[key] <= 0) { if (this.msgT <= 0) { this.say('Out of ' + g.name + ' ammunition — resupply with O'); this.msgT = 3; } return; }
    const from = this.muzzle(_v3).clone();
    if (g.rps >= 1) {
      const n = cs.fireBullets(from, this.aimDir.clone(), this.vel, g, 'player', dt);
      if (!cs.fx.infAmmo) cs.ammo[key] = Math.max(0, cs.ammo[key] - n);
      if (n) { this.firingNow = true; cs.fire.emit(from, this.vel, 0.05, 1.2, 0.5, [1, 0.8, 0.4, 1], [1, 0.5, 0.1, 0], 0); }
    } else if (this.reload <= 0) {
      cs.fireShell(from, this.aimDir.clone(), this.vel, g, 'player'); this.reload = 1 / g.rps; this.firedT = 4;
      if (!cs.fx.infAmmo) cs.ammo[key]--;
      if (this.cls === 'tank') this.recoil = 1;
    }
  }
  fireMissile(cs) {
    const w = this.spec.weapons; if (!w) { this.say('Unarmed'); return; }
    if (this.cls === 'sub' && this.wsel === 'torp') return this.fireTorpedo(cs);
    if (this.cls === 'sub' && this.wsel === 'ntorp') return this.fireTorpedo(cs, true);
    if (this.cls === 'sub') cs.wpn = this.wsel;
    const t = cs.wpn;
    if (t === 'tlam' || t === 'tlamn') return this.fireCruise(cs, t === 'tlamn');
    if (t === 'davy') return this.fireDavy(cs);
    if (!(cs.ammo[t] > 0)) { this.say('No ' + (cs.wpnNames[t] || 'missiles') + ' left'); return; }
    if (this.cls === 'sub' && this.depth > 40) { this.say('Come up to 40 m or shallower to launch Harpoon'); return; }
    if (!cs.locked) { this.say(cs.sel ? 'No lock yet — wait for the lock tone' : 'No target — look at one or press T'); return; }
    let from, dir, vel;
    if (this.cls === 'ship' || this.cls === 'sub') { const p = SHIP_VLS[this.spec.hull] || [0, 0, -40]; from = new THREE.Vector3(...p).applyQuaternion(this.q).add(this.pos); if (this.cls === 'sub') from.y = W.SEA + 2; dir = new THREE.Vector3(0, 1, 0); vel = this.vel.clone().add(new THREE.Vector3(0, 30, 0)); }
    else { from = this.muzzle(new THREE.Vector3()).add(new THREE.Vector3(0, 0.5, 0)); dir = this.aimDir.clone(); vel = this.vel.clone(); }
    cs.launch('player', t, from, vel, dir, cs.sel);
    if (!cs.fx.infAmmo) cs.ammo[t]--;
    this.firedT = 6;
    this.say((cs.wpnNames[t] || 'Missile') + ' away — ' + cs.sel.name);
  }
  fireTorpedo(cs, nuke) {
    const key = nuke ? 'ntorp' : 'torp';
    if (!(cs.ammo[key] > 0)) { this.say(nuke ? 'No ASTOR nuclear torpedoes left' : 'Torpedo room: all tubes empty'); return; }
    if (this.reload > 0) return;
    const f = fwdOf(this.hdg), r = rightOf(this.hdg), tube = (this.tube = ((this.tube || 0) + 1) % 4);
    const from = this.pos.clone().addScaledVector(f, this.model.len * 0.42).addScaledVector(r, (tube % 2 ? 1 : -1) * 1.6); from.y += tube < 2 ? 0.9 : -0.9;
    let dir = f.clone(), tgt = cs.sel && cs.sel.alive && cs.sel.kind === 'ship' ? cs.sel : null;
    if (tgt) { dir.set(tgt.pos.x - from.x, 0, tgt.pos.z - from.z).normalize(); }
    const o = nuke ? { speed: 21, range: 14000, dmg: 0, depth: Math.max(15, this.depth + 3), nuke: 11 } : { speed: 28, range: 38000, dmg: 420, depth: Math.max(8, this.depth + 3) };
    ordnance.push(new Torpedo(this.scene, 'player', from, dir, tgt, o));
    if (!cs.fx.infAmmo) cs.ammo[key]--;
    this.firedT = 10; this.reload = 1.2; cs.fx.sound('launch', from, 0.4);
    for (let i = 0; i < 14; i++) cs.smoke.emit(from.clone().addScaledVector(f, i * 0.6), new THREE.Vector3((Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2), 2.5, 0.4, 1.6, [0.9, 0.96, 1, 0.6], [1, 1, 1, 0], 0.5, 1.5);   // impulse bubble
    if (nuke) this.say('ASTOR away' + (tgt ? ' on ' + tgt.name : '') + ' — 11 kt, it detonates on the target or at 14 km. Open the range: 5 km or more!', 5);
    else this.say('Torpedo away' + (tgt ? ' — wire-guided on ' + tgt.name : ' — running straight, it will search when it is 400 m out'));
  }
  // Tomahawk land-attack missile: from the vertical launchers, at the designated target (any contact or a ground point)
  // or 40 km straight ahead; the nuclear TLAM-N airbursts over the target
  fireCruise(cs, nuke) {
    const key = nuke ? 'tlamn' : 'tlam';
    if (!(cs.ammo[key] > 0)) { this.say('No ' + (nuke ? 'TLAM-N' : 'Tomahawks') + ' left'); return; }
    if (this.cls === 'sub' && this.depth > 60) { this.say('Come up to 60 m or shallower to launch Tomahawk'); return; }
    if (!cs.nukes) return;
    const f = fwdOf(this.hdg), p = this.cls === 'sub' ? [0, 2, -this.model.len * 0.36] : SHIP_VLS[this.spec.hull] || [0, 4, -40];
    const from = new THREE.Vector3(...p).applyQuaternion(this.q).add(this.pos);
    let target = cs.sel && cs.sel.alive !== false ? cs.sel : null, name = target ? target.name : '';
    if (!target) { const q = this.pos.clone().addScaledVector(f, 40000); q.y = Math.max(W.SEA, W.heightLocal(q.x, q.z)) + 2; target = q; name = 'a point 40 km ahead'; }
    cs.nukes.launchCruise(from, this.hdg, target, { nuclear: nuke, kt: 150 });
    if (!cs.fx.infAmmo) cs.ammo[key]--;
    this.firedT = 8; cs.fx.sound('launch', from, 1);
    this.say((nuke ? 'TLAM-N away — 150 kt airburst over ' : 'Tomahawk away — ') + name + (nuke ? '. Stay 20 km clear.' : ''), 5);
  }
  // M29 Davy Crockett: a recoilless rifle lobbing a 20-ton W54 about 2 km (at the target if one is designated)
  fireDavy(cs) {
    if (!(cs.ammo.davy > 0)) { this.say('No Davy Crockett rounds left'); return; }
    const from = this.muzzle(new THREE.Vector3()).add(new THREE.Vector3(0, 0.4, 0)), V = 150, dir = new THREE.Vector3();
    const sel = cs.sel && cs.sel.alive ? cs.sel : null;
    if (!(sel && aimBallistic(from, sel.pos, (sel.vel || ZERO).clone().sub(this.vel), V, dir) != null)) {
      dir.copy(this.aimDir).setY(0).normalize(); const th = 0.5 * Math.asin(Math.min(1, 2000 * G / (V * V))); dir.multiplyScalar(Math.cos(th)).setY(Math.sin(th));
    }
    const range = sel ? Math.hypot(sel.pos.x - from.x, sel.pos.z - from.z) : 2000;
    if (range < 500) { this.say('Too close: the W54 needs at least 500 m (and 1 km is better)'); return; }
    cs.fireShell(from, dir, this.vel, { vel: V, dmg: 50, he: 0, spread: 0.002 }, 'player');
    cs.bullets[cs.bullets.length - 1].nuke = 0.02; cs.bullets[cs.bullets.length - 1].max = 60;
    if (!cs.fx.infAmmo) cs.ammo.davy--;
    this.firedT = 6; this.say('Davy Crockett away — ' + (range / 1000).toFixed(1) + ' km. Take cover!', 4);
  }
  countermeasure(cs) {
    if (!(cs.ammo.flares > 0)) { this.say(this.cls === 'sub' ? 'No noisemakers left' : this.cls === 'ship' ? 'No chaff left' : 'No smoke grenades left'); return; }
    if (!cs.fx.infAmmo) cs.ammo.flares = Math.max(0, cs.ammo.flares - (this.cls === 'tank' ? 2 : 1));
    if (this.cls === 'sub') { decoys.push({ p: this.pos.clone(), t: 0 }); this.say('Noisemaker launched'); return; }
    if (this.cls === 'ship') { cs.dropFlares(this.pos.clone().add(new THREE.Vector3(0, 20, 0)), this.vel, 'player', 4); for (let i = 0; i < 12; i++) cs.smoke.emit(this.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 60, 30 + Math.random() * 30, (Math.random() - 0.5) * 60)), ZERO, 14, 8, 30, [0.85, 0.85, 0.85, 0.5], [0.9, 0.9, 0.9, 0], 0.3, 0); this.say('Chaff and flares launched'); return; }
    const f = fwdOf(this.hdg + this.tYaw * -1);
    for (let i = 0; i < 16; i++) { const a = (i / 15 - 0.5) * 1.6; const d = f.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a); cs.smoke.emit(this.pos.clone().addScaledVector(d, 18 + Math.random() * 14).add(new THREE.Vector3(0, 2, 0)), d.multiplyScalar(2), 30 + Math.random() * 10, 6, 26, [0.85, 0.86, 0.85, 0.95], [0.8, 0.8, 0.8, 0], 0.4, 0.2); }
    this.smokeT = 30; cs.fx.sound('flare', this.pos, 1); this.say('Smoke screen');
  }
  ping(cs) { this.pingT = 12; cs.radarRange = 60000; cs.fx.sound('click', this.pos, 1); this.say('Active sonar ping — every escort now knows where you are', 3); setTimeout(() => { if (cs.radarRange === 60000) cs.radarRange = 20000; }, 12000); }
  ciws(dt, cs) {   // Phalanx: engages missiles coming at you inside 2.5 km
    for (const m of cs.missiles) {
      if (!m.alive || m.target !== this) continue;
      const d = m.p.distanceTo(this.pos); if (d > 2500) continue;
      const from = this.pos.clone().add(new THREE.Vector3(0, 12, 0));
      cs.fireBullets(from, m.p.clone().sub(from).normalize(), ZERO, this._ciws || (this._ciws = { rps: 75, vel: 1100, dmg: 2, spread: 0.006 }), 'ciws', dt);
      this.firingNow = true;
      if (Math.random() < dt * 1.6 * (1 - d / 2600)) { m.alive = false; cs.explosion(m.p.clone(), 0.6); this.say('CIWS splash — missile destroyed', 1.5); }
      break;
    }
  }
  key(e, cs) {
    const c = e.code, sea = this.cls === 'ship' || this.cls === 'sub';
    if (this.cls === 'person') return c === 'KeyR' || c === 'KeyC' || c === 'Enter' || c === 'NumpadEnter' || c === 'Space';   // nothing to fire on foot
    if (sea && (c === 'KeyW' || (c === 'ArrowUp' && this.cls === 'ship'))) { this.order = Math.min(4, this.order + 1); this.say('Engine order: ' + ORDER_NAMES[this.order + 3], 1.6); return true; }
    if (sea && (c === 'KeyS' || (c === 'ArrowDown' && this.cls === 'ship'))) { this.order = Math.max(-3, this.order - 1); this.say('Engine order: ' + ORDER_NAMES[this.order + 3], 1.6); return true; }
    if (this.cls === 'sub' && c === 'KeyP') { this.depthOrder = e.shiftKey ? 0 : 18; this.say(e.shiftKey ? 'Surface, surface, surface' : 'Make your depth 18 m — periscope depth', 2); return true; }
    if (this.cls === 'sub' && c === 'Space') { if (e.shiftKey) this.ping(cs); else if (!e.repeat) this.fireMissile(cs); return true; }
    if (c === 'KeyR') {
      const w = this.spec.weapons; if (!w) { this.say('Unarmed'); return true; }
      if (this.cls === 'tank') { this.wsel = this.wsel === 'gun' ? 'mg' : 'gun'; this.say('Selected ' + this.curGun().name); }
      else if (this.cls === 'sub') {
        const order = ['torp', ...w.missiles.map(m => m.t)].filter(t => cs.ammo[t] > 0); if (!order.length) { this.say('All weapons expended'); return true; }
        this.wsel = order[(order.indexOf(this.wsel) + 1) % order.length]; if (this.wsel !== 'torp' && this.wsel !== 'ntorp') cs.wpn = this.wsel;
        this.say('Selected ' + (this.wsel === 'torp' ? 'Mk 48 ADCAP torpedo' : cs.wpnNames[this.wsel]));
      }
      else { const order = (w.missiles || []).map(m => m.t).filter(t => cs.ammo[t] > 0); if (order.length) { cs.wpn = order[(order.indexOf(cs.wpn) + 1) % order.length]; cs.lockT = 0; this.say('Selected ' + cs.wpnNames[cs.wpn]); } else this.say('No missiles left'); }
      return true;
    }
    if (c === 'Enter' || c === 'NumpadEnter') { this.fireMissile(cs); return true; }
    if (c === 'KeyC') { this.countermeasure(cs); return true; }
    return false;
  }

  effects(dt, cs) {
    this.fxT += dt; if (this.fxT < 0.06) return; this.fxT = 0;
    const R = Math.random;
    if (this.cls === 'ship' || (this.cls === 'sub' && this.depth < 4)) {
      const sp = Math.abs(this.v); if (sp < 1) return;
      const f = fwdOf(this.hdg), r = rightOf(this.hdg), L = this.model.len, B = this.model.wid, sc = Math.max(1, B / 6);
      for (const s of [-1, 1]) {   // stern wake and bow wave
        const p = this.pos.clone().addScaledVector(f, -L * 0.48).addScaledVector(r, s * B * 0.3); p.y = W.SEA + 0.4;
        cs.smoke.emit(p, _v.copy(r).multiplyScalar(s * sp * 0.15), 10 + sp, 2 * sc, 9 * sc, [0.95, 0.97, 1, 0.55], [1, 1, 1, 0], 0.15, 0);
        const b = this.pos.clone().addScaledVector(f, L * 0.42).addScaledVector(r, s * B * 0.35); b.y = W.SEA + 0.6;
        if (R() < sp / 15) cs.smoke.emit(b, _v.copy(r).multiplyScalar(s * sp * 0.35).add(new THREE.Vector3(0, sp * 0.15, 0)), 2.5, 1.5 * sc, 5 * sc, [1, 1, 1, 0.6], [1, 1, 1, 0], 0.8, -3);
      }
    } else if (this.cls === 'sub') {
      if (this.depth < 40 && Math.abs(this.v) > 2) { const p = this.pos.clone(); p.y = W.SEA + 0.3; cs.smoke.emit(p, ZERO, 6, 3, 10, [0.9, 0.95, 1, 0.25], [1, 1, 1, 0], 0.2, 0); }   // surface swirl over a shallow boat
      const f = fwdOf(this.hdg), sp = Math.abs(this.v) / KT, blow = this.depthOrder === 0 && this.depth > 3;
      if (sp > 22 - this.depth / 12 && R() < 0.5) { const p = this.pos.clone().addScaledVector(f, -this.model.len * 0.5 - 1).add(new THREE.Vector3((R() - 0.5) * 2.5, (R() - 0.5) * 2.5, 0)); cs.smoke.emit(p, new THREE.Vector3(0, 1.2, 0), 2.5, 0.25, 0.9, [0.85, 0.95, 1, 0.45], [1, 1, 1, 0], 0.6, 1.5); }   // cavitation at the pump-jet
      if (blow) for (let i = 0; i < 3; i++) { const p = this.pos.clone().addScaledVector(f, (R() - 0.5) * this.model.len * 0.6).add(new THREE.Vector3((R() - 0.5) * 8, this.model.R * 0.6, 0)); cs.smoke.emit(p, new THREE.Vector3(0, 3, 0), 3, 0.5, 1.8, [0.9, 0.97, 1, 0.55], [1, 1, 1, 0], 0.3, 2.5); }   // blowing main ballast
    } else if (this.cls === 'tank' || this.spec.body === 'humvee') {
      if (Math.abs(this.v) > 3 && !this.air) { const p = this.pos.clone().addScaledVector(fwdOf(this.hdg), -this.model.len * 0.5); p.y += 0.6; cs.smoke.emit(p, new THREE.Vector3(0, 1, 0), 3, 2, 8, [0.55, 0.5, 0.42, 0.35], [0.6, 0.56, 0.5, 0], 1.2, 0.5); }
      if (this.cls === 'tank' && this.n1 > 0.3) { const p = this.pos.clone().addScaledVector(fwdOf(this.hdg), -this.model.len * 0.5); p.y += 1.8; cs.smoke.emit(p, new THREE.Vector3(0, 2, 0), 1.5, 0.6, 3, [0.35, 0.35, 0.35, 0.12], [0.5, 0.5, 0.5, 0], 1, 0.5); }
    }
    if (this.hp < 50) cs.trail(this.pos.clone().add(new THREE.Vector3(0, this.model.hgt * 0.6, 0)), 'damage');
    if (this.hp < 25) cs.trail(this.pos.clone().add(new THREE.Vector3(0, this.model.hgt * 0.5, 0)), 'fire');
  }
  doCrash(cause) { if (this.crashed) return; this.crashed = true; this.crashCause = cause; this.v = 0; this.events.push('crash'); }
  wreck(dt, ctx) {   // ships settle and sink, the sub goes down, land vehicles burn
    if (this.cls === 'person') { this.pitch = Math.max(-Math.PI / 2, this.pitch - dt * 3); this.q.setFromEuler(_e.set(this.pitch, -this.hdg, 0, 'YXZ')); return; }
    if (this.cls === 'ship') { this.pos.y -= dt * Math.max(0.15, 30 / this.model.len); this.roll += dt * 0.01; this.q.setFromEuler(_e.set(this.pitch, -this.hdg, this.roll, 'YXZ')); }
    else if (this.cls === 'sub') { this.depth += dt * 2; this.pos.y = W.SEA - this.spec.axis - this.depth; }
    if (Math.random() < dt * 6) ctx.cs.trail(this.pos.clone().add(new THREE.Vector3(0, this.model.hgt * 0.5, 0)), 'damage');
    if (this.cls !== 'sub' && Math.random() < dt * 4) ctx.cs.trail(this.pos.clone().add(new THREE.Vector3(0, this.model.hgt * 0.4, 0)), 'fire');
  }
  sync() { const r = this.model.root; r.position.copy(this.pos); r.quaternion.copy(this.q); if (this.recoil) { this.recoil = Math.max(0, this.recoil - 0.08); if (this.model.gun) this.model.gun.position.z = -2.45 + this.recoil * 0.4; } }
  shift(dx, dz) { this.pos.x -= dx; this.pos.z -= dz; this.sync(); }
  dispose() { this.scene.remove(this.model.root); }
  // where the camera sits in the 'cockpit' view, and how it is oriented
  viewPoint(outPos, outQ, look) {
    const m = this.model;
    if (this.inside) { outPos.copy(this.interior.eye).applyQuaternion(this.q).add(this.pos); outQ.copy(this.q).multiply(_q.setFromEuler(_e.set(look.pitch, look.yaw, 0, 'YXZ'))); return true; }
    if (this.cls === 'sub') {
      const scope = this.depth <= 22;   // periscope above the water at periscope depth
      outPos.copy(m.eye).applyQuaternion(this.q).add(this.pos); if (scope) outPos.y = Math.max(outPos.y, W.SEA + 1.6);
      outQ.setFromEuler(_e.set(look.pitch, -this.hdg + look.yaw, 0, 'YXZ'));
      return scope;
    }
    const e = this.armed && m.gunnerEye ? m.gunnerEye : m.eye;
    outPos.copy(e).applyQuaternion(this.q).add(this.pos);
    outQ.copy(this.q).multiply(_q.setFromEuler(_e.set(look.pitch, look.yaw, 0, 'YXZ')));
    return true;
  }
}

// ---------------- torpedoes, decoys and depth charges ----------------
let ordnance = [], decoys = [], charges = [];
const torpGeo = new THREE.CylinderGeometry(0.27, 0.27, 5.8, 10); torpGeo.rotateX(Math.PI / 2);
const torpMat = new THREE.MeshLambertMaterial({ color: '#2c2f33' });
class Torpedo {
  constructor(scene, owner, p, dir, target, o) {
    this.scene = scene; this.owner = owner; this.p = p.clone(); this.dir = dir.clone().setY(0).normalize(); this.target = target; this.o = o;
    this.dist = 0; this.alive = true; this.seen = new Set(); this.p.y = W.SEA - o.depth;
    this.mesh = new THREE.Mesh(torpGeo, torpMat); scene.add(this.mesh);
  }
  update(dt, cs, pl) {
    const o = this.o, sp = o.speed;
    // acquire: player torpedoes home on ships, enemy ASW torpedoes on the submarine (or a noisemaker)
    if (this.owner === 'enemy') for (const d of decoys) if (!this.seen.has(d) && d.p.distanceTo(this.p) < 1500) { this.seen.add(d); if (Math.random() < 0.5) this.decoy = d; }
    let aim = null;
    if (this.decoy) aim = this.decoy.p;
    else if (this.target === pl) aim = pl.crashed ? null : pl.pos;
    else if (this.target && this.target.alive) aim = this.target.pos;
    else if (this.dist > 400 && this.owner === 'player') {   // search
      let best = null, bd = 2800;
      for (const e of cs.allContacts()) { if (!e.alive || e.kind !== 'ship') continue; const to = _v.set(e.pos.x - this.p.x, 0, e.pos.z - this.p.z), d = to.length(); if (d < bd && this.dir.angleTo(to) < 50 * D2R) { bd = d; best = e; } }
      if (best) { this.target = best; aim = best.pos; }
    }
    if (aim) {
      const to = _v.set(aim.x - this.p.x, 0, aim.z - this.p.z).normalize(), a = Math.atan2(this.dir.x, -this.dir.z), b = Math.atan2(to.x, -to.z);
      const na = a + clamp(angDiff(b, a), -0.26 * dt, 0.26 * dt); this.dir.set(Math.sin(na), 0, -Math.cos(na));
      const ty = this.target === pl && !this.decoy ? aim.y : W.SEA - 5; this.p.y += clamp(ty - this.p.y, -3 * dt, 3 * dt);
    }
    this.p.addScaledVector(this.dir, sp * dt); this.dist += sp * dt;
    this.mesh.position.copy(this.p); this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), this.dir);
    if (Math.random() < dt * 8) cs.smoke.emit(this.p, new THREE.Vector3(0, 1.5, 0), 2, 0.4, 1.2, [0.9, 0.95, 1, 0.5], [1, 1, 1, 0], 0.5, 1);
    // hits
    if (this.decoy && this.p.distanceTo(this.decoy.p) < 15) { this.end(cs, true); return; }
    if (this.owner === 'enemy') { if (!pl.crashed && this.p.distanceTo(pl.pos) < 14) { if (!cs.fx.invuln) { pl.hp -= this.o.dmg; pl.killer = 'Torpedoed'; } this.end(cs, true); return; } }
    else for (const e of cs.allContacts()) {
      if (!e.alive || e.kind !== 'ship') continue;
      const d = Math.hypot(e.pos.x - this.p.x, e.pos.z - this.p.z);
      if (d < Math.max(9, e.radius * 0.7)) { e.damage(this.o.dmg, 'torpedo'); this.end(cs, true); cs.fx.msg('Torpedo hit — ' + e.name, 3); return; }
    }
    if (this.dist > o.range || seabed(this.p.x, this.p.z) > this.p.y) this.end(cs, false);
  }
  end(cs, boom) {
    this.alive = false; this.scene.remove(this.mesh);
    if (this.o.nuke && cs.nukes) { cs.nukes.detonate(this.p.clone(), this.o.nuke, 'water'); cs.fx.msg('ASTOR detonation', 3); return; }
    if (boom) cs.explosion(new THREE.Vector3(this.p.x, W.SEA, this.p.z), 2.4);
  }
}
export function updateOrdnance(dt, cs, pl) {
  for (const t of ordnance) if (t.alive) t.update(dt, cs, pl);
  ordnance = ordnance.filter(t => t.alive);
  for (const d of decoys) { d.t += dt; if (Math.random() < dt * 6) cs.smoke.emit(d.p, new THREE.Vector3(0, 2, 0), 2, 0.5, 2, [0.9, 0.95, 1, 0.5], [1, 1, 1, 0], 0.5, 1); }
  decoys = decoys.filter(d => d.t < 40);
  for (const c of charges) {   // depth charges sink to their set depth
    c.p.y -= 4 * dt;
    if (c.p.y <= c.y) {
      c.dead = true; cs.explosion(new THREE.Vector3(c.p.x, W.SEA, c.p.z), 1.6);
      if (pl && !pl.crashed) { const d = c.p.distanceTo(pl.pos); if (d < 35 && !cs.fx.invuln) { pl.hp -= 75 * (1 - d / 35); pl.killer = 'Depth charge'; cs.fx.msg('Depth charge close aboard!', 2); } }
    }
  }
  charges = charges.filter(c => !c.dead);
  if (pl && pl.cls === 'sub') pl.torpWarn = ordnance.some(t => t.owner === 'enemy' && t.p.distanceTo(pl.pos) < 6000) ? 1 : 0;
}
export function shiftOrdnance(dx, dz) { for (const a of [ordnance, decoys, charges]) for (const o of a) { o.p.x -= dx; o.p.z -= dz; } }
export function resetOrdnance(scene) { for (const t of ordnance) scene.remove(t.mesh); ordnance = []; decoys = []; charges = []; }
export const ordnanceList = () => ordnance;

// ---------------- battle opponents on land ----------------
const ARMOR = {
  tank: { name: 'T-72 tank', hp: 340, armored: true, vmax: 11, engage: 2600, minR: 700, gun: { vel: 1700, dmg: 140, he: 0.8, spread: 0, rps: 1 / 9, range: 3200 } },
  technical: { name: 'Technical', hp: 40, vmax: 17, engage: 1300, minR: 300, gun: { vel: 850, dmg: 5, spread: 0.008, rps: 9, range: 1500 } },
  truck: { name: 'Supply truck', hp: 45, vmax: 14, engage: 1e9, minR: 0, gun: null },
  aaa: { name: 'ZSU-23-4 Shilka', hp: 80, armored: true, vmax: 0, engage: 0, minR: 0, gun: { vel: 970, dmg: 6, spread: 0.006, rps: 14, range: 2500 } },
};
export class EnemyArmor {
  constructor(cs, type, x, z, hdg, skill) {
    const T = ARMOR[type]; this.cs = cs; this.type = type; this.T = T; this.kind = 'ground'; this.name = T.name; this.skill = skill;
    const m = type === 'tank' ? buildTank('#4f5638', 't72') : type === 'technical' ? buildTechnical() : { root: buildVehicle(type === 'aaa' ? 'aaa' : 'truck'), len: 8, wid: 2.6, hgt: 3 };
    this.m = m; this.obj = m.root;
    this.pos = new THREE.Vector3(x, W.heightLocal(x, z), z); this.vel = new THREE.Vector3(); this.hdg = hdg; this.v = 0; this.hp = T.hp; this.alive = true; this.radius = type === 'tank' ? 5 : 3.5;
    this.cd = 4 + Math.random() * 6; this.losT = 0; this.los = false; this.tYaw = 0; this.tPitch = 0; this.burst = 0; this.tgtPos = this.pos;
    this.place();
  }
  damage(d, src) {
    if (!this.alive) return;
    if (this.T.armored && src === 'gun') d *= 0.12;   // machine guns barely scratch armour
    this.hp -= d;
    if (this.hp <= 0) { this.alive = false; this.dying = 60; this.cs.kills++; this.cs.explosion(this.pos.clone().add(new THREE.Vector3(0, 2, 0)), this.type === 'tank' ? 2 : 1.3); if (this.m.turret && this.type === 'tank') { this.m.turret.position.y += 1.2; this.m.turret.rotation.z = 0.5; } this.cs.fx.msg(this.name + ' destroyed'); }
  }
  place() {
    const f = fwdOf(this.hdg), H = W.heightLocal, x = this.pos.x, z = this.pos.z, L = 3;
    const hF = H(x + f.x * L, z + f.z * L), hB = H(x - f.x * L, z - f.z * L);
    this.pos.y = (hF + hB) / 2;
    this.obj.position.copy(this.pos); this.obj.rotation.set(0, 0, 0); this.obj.quaternion.setFromEuler(_e.set(Math.atan2(hF - hB, 2 * L), -this.hdg, 0, 'YXZ'));
  }
  update(dt, pl) {
    const cs = this.cs;
    if (!this.alive) { this.dying -= dt; if (Math.random() < dt * 8) cs.trail(this.pos.clone().add(new THREE.Vector3(0, 3, 0)), 'damage'); if (Math.random() < dt * 4) cs.trail(this.pos.clone().add(new THREE.Vector3(0, 2, 0)), 'fire'); return; }
    const T = this.T, dx = pl.pos.x - this.pos.x, dz = pl.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    // movement: close to engagement range, halt to shoot, back off if too close; trucks run away
    let want = 0, wantH = this.hdg;
    const toH = Math.atan2(dx, -dz);
    if (this.type === 'truck') { if (d < 2500) { want = T.vmax; wantH = toH + Math.PI; } }
    else if (T.vmax) {
      if (d > T.engage) { want = T.vmax; wantH = toH; }
      else if (d < T.minR) { want = -T.vmax * 0.4; wantH = toH; }
      else { want = this.los ? 0 : T.vmax * 0.6; wantH = toH + (this.los ? 0 : Math.sin(this.cd) * 0.6); }
    }
    this.hdg += clamp(angDiff(wantH, this.hdg), -0.45 * dt, 0.45 * dt);
    this.v += clamp(want - this.v, -3 * dt, 2 * dt);
    const f = fwdOf(this.hdg), nx = this.pos.x + f.x * this.v * dt, nz = this.pos.z + f.z * this.v * dt;
    if (!isWater(nx + f.x * 20, nz + f.z * 20)) { this.pos.x = nx; this.pos.z = nz; } else { this.v = 0; this.hdg += dt; }
    this.vel.set(f.x * this.v, 0, f.z * this.v);
    this.place();
    this.tgtPos = this.pos.clone().add(new THREE.Vector3(0, 1.5, 0));
    if (!T.gun || pl.crashed) return;
    // line of sight, aim, fire
    this.losT -= dt;
    const eye = this.pos.clone().add(new THREE.Vector3(0, 2.6, 0));
    if (this.losT <= 0) { this.losT = 0.5; this.los = d < T.gun.range && lineOfSight(eye, pl.tgtPos || pl.pos); }
    const from = this.m.gun ? (this.obj.updateMatrixWorld(true), this.m.muzzle.clone().applyMatrix4(this.m.gun.matrixWorld)) : eye;
    const dir = new THREE.Vector3();
    if (aimBallistic(from, pl.tgtPos || pl.pos, pl.vel.clone().sub(this.vel), T.gun.vel, dir) == null) return;
    let aligned = true;
    if (this.m.turret) {
      const l = dir.clone().applyQuaternion(this.obj.quaternion.clone().invert()), y = Math.atan2(-l.x, -l.z), p = Math.asin(clamp(l.y, -1, 1));
      const rate = this.type === 'tank' ? 0.5 : 1.5;
      this.tYaw += clamp(angDiff(y, this.tYaw), -rate * dt, rate * dt); this.tPitch += clamp(clamp(p, -0.17, 0.35) - this.tPitch, -rate * dt, rate * dt);
      this.m.turret.rotation.y = this.tYaw; this.m.gun.rotation.x = this.tPitch;
      aligned = Math.abs(angDiff(y, this.tYaw)) < 0.02;
    }
    this.cd -= dt;
    if (!this.los || !aligned) return;
    const err = [0.007, 0.0035, 0.0018][this.skill] * (pl.smokeT > 0 ? 8 : 1) * (1 + Math.abs(pl.v) / 15);
    dir.x += (Math.random() - 0.5) * err * 2; dir.y += (Math.random() - 0.5) * err * 2; dir.z += (Math.random() - 0.5) * err * 2; dir.normalize();
    if (T.gun.rps < 1) { if (this.cd <= 0) { cs.fireShell(from, dir, this.vel, T.gun, 'enemy'); this.cd = 1 / T.gun.rps * (1.2 - this.skill * 0.15) + Math.random() * 2; } }
    else {   // bursts
      if (this.cd <= 0) { this.burst = 1.2 + Math.random(); this.cd = 2.5 + Math.random() * 3; }
      if (this.burst > 0) { this.burst -= dt; cs.fireBullets(from, dir, this.vel, T.gun, 'enemy', dt); if (Math.random() < dt * 4) cs.fx.sound('gunfar', this.pos, 1); }
    }
  }
  shift(dx, dz) { this.pos.x -= dx; this.pos.z -= dz; this.obj.position.copy(this.pos); }
}

// ---------------- naval AI hooks (called from Warship.update) ----------------
function steerShip(ship, tx, tz, dt, rate = 0.05) {
  const want = Math.atan2(-(tx - ship.g.position.x), -(tz - ship.g.position.z));
  ship.hdg += clamp(angDiff(want, ship.hdg), -rate * dt, rate * dt);
}
function navalAI(w, dt, pl) {
  const cs = w.cs, now = performance.now() / 1000, sp = w.ship, T = SHIP_TYPES[w.type] || { speed: 10 };
  const d = Math.hypot(pl.pos.x - w.pos.x, pl.pos.z - w.pos.z);
  const armed = w.type === 'destroyer' || w.type === 'frigate' || w.type === 'patrol';
  if (pl.cls === 'sub') {   // anti-submarine warfare: listen, close, torpedoes and depth charges
    if (!armed) return true;
    const A = w.asw || (w.asw = { known: null, lastT: -999, cd: 25 + Math.random() * 25, dc: 0, alerted: false });
    const range = (w.type === 'patrol' ? 3500 : 9000) * (0.7 + 0.25 * (cs.diff || 0));
    const loud = 0.1 + (Math.abs(pl.v) / 17.5) ** 2 + (pl.depth < 25 ? 0.4 : 0) + (pl.pingT > 0 ? 4 : 0) + (pl.firedT > 0 ? 1.5 : 0) + (pl.depth < 1 ? 2 : 0);
    if (d < range && Math.random() < dt * loud * (1 - d / range) * 0.7) {
      const err = d * 0.05; A.known = pl.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * err, 0, (Math.random() - 0.5) * err)); A.lastT = now;
      if (!A.alerted) { A.alerted = true; cs.fx.msg(w.name + ' has a sonar contact on you!', 3); }
    }
    if (A.known && now - A.lastT < 100) {
      steerShip(sp, A.known.x, A.known.z, dt, 0.06); sp.sp = T.speed * 1.4;
      const dk = Math.hypot(A.known.x - w.pos.x, A.known.z - w.pos.z);
      A.cd -= dt; A.dc -= dt;
      if (A.cd <= 0 && dk < 6000 && w.type !== 'patrol') {
        const from = w.pos.clone(), dir = new THREE.Vector3(A.known.x - from.x, 0, A.known.z - from.z).normalize();
        ordnance.push(new Torpedo(w.cs.scene, 'enemy', from, dir, pl, { speed: 23, range: 11000, dmg: 160, depth: Math.max(10, pl.depth) }));
        cs.fx.msg('TORPEDO IN THE WATER! Evade, launch noisemakers (C)', 4); A.cd = 50 + Math.random() * 30;
      }
      if (dk < 260 && A.dc <= 0) {
        for (let i = 0; i < 5; i++) charges.push({ p: w.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 80, 0, (Math.random() - 0.5) * 80)).setY(W.SEA), y: W.SEA - 3.4 - (pl.depth + (Math.random() - 0.5) * 50 * (2.2 - (cs.diff || 0) * 0.5)) });
        cs.fx.msg('Depth charges!', 2); A.dc = 22;
      }
    }
    return true;
  }
  if (pl.cls === 'ship' && armed) {   // surface action: close in, guns with a fire-control solution
    if (d < 40000) { if (d > (w.type === 'patrol' ? 2500 : 9000)) steerShip(sp, pl.pos.x, pl.pos.z, dt); else { const side = Math.atan2(-(pl.pos.x - w.pos.x), -(pl.pos.z - w.pos.z)) + Math.PI / 2; sp.hdg += clamp(angDiff(side, sp.hdg), -0.04 * dt, 0.04 * dt); } sp.sp = T.speed * 1.2; }
    const A = w.ng || (w.ng = { cd: 3 + Math.random() * 5 });
    A.cd -= dt;
    const patrol = w.type === 'patrol', range = patrol ? 4000 : 18000;
    if (A.cd <= 0 && d < range && !pl.crashed) {
      const gun = patrol ? { vel: 1100, dmg: 10, he: 0.25, spread: 0.004 } : { vel: 808, dmg: 55, he: 1.3, spread: 0.002 };
      const f = new THREE.Vector3(-Math.sin(sp.hdg), 0, -Math.cos(sp.hdg));
      const from = w.pos.clone().addScaledVector(f, sp.L * 0.35).add(new THREE.Vector3(0, 6, 0)), dir = new THREE.Vector3();
      if (aimBallistic(from, pl.tgtPos, pl.vel.clone().sub(w.vel), gun.vel, dir) != null) {
        const err = [0.006, 0.0035, 0.002][cs.diff || 0]; dir.x += (Math.random() - 0.5) * err * 2; dir.y += (Math.random() - 0.5) * err; dir.z += (Math.random() - 0.5) * err * 2; dir.normalize();
        cs.fireShell(from, dir, w.vel, gun, 'enemy');
      }
      A.cd = patrol ? 0.35 : 3.5 + Math.random() * 2;
    }
    return false;
  }
  if (!armed) return true;
  return false;
}

// ---------------- battles ----------------
export function setupBattle(cs, veh, o, classes) {
  const { Warship, Bandit } = classes;
  cs.mission = 'battle'; cs.done = false; cs.diff = o.difficulty; cs.navalAI = navalAI; cs.scene = cs.scene || veh.scene;
  const skill = o.difficulty, f = fwdOf(veh.hdg), r = rightOf(veh.hdg), p0 = veh.pos;
  const landAhead = (dmin, dmax) => {
    for (let k = 0; k < 80; k++) {
      const a = (Math.random() - 0.5) * 1.4, d = dmin + Math.random() * (dmax - dmin), dir = f.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
      const x = p0.x + dir.x * d, z = p0.z + dir.z * d, g = W.toGeo(x, z);
      if (W.rawElev(g.lat, g.lon) > 2 && !isWater(x, z)) return { x, z, dir };
    }
    return { x: p0.x + f.x * dmin, z: p0.z + f.z * dmin, dir: f };
  };
  if (veh.cls === 'car' || veh.cls === 'tank') {
    const c = landAhead(veh.cls === 'tank' ? 2800 : 1600, veh.cls === 'tank' ? 4200 : 2600), back = Math.atan2(-c.dir.x, c.dir.z);
    const side = new THREE.Vector3(-c.dir.z, 0, c.dir.x);
    const list = veh.cls === 'tank' ? [...Array(3 + skill).fill('tank'), 'aaa', 'truck', 'truck', 'technical'] : ['technical', 'technical', 'technical', 'truck', 'aaa', ...(skill >= 1 ? ['tank'] : []), ...(skill >= 2 ? ['technical', 'technical'] : [])];
    list.forEach((t, i) => { const off = (i - (list.length - 1) / 2) * (t === 'tank' ? 70 : 45), depth = t === 'truck' || t === 'aaa' ? 250 : 0; cs.addEnemy(new EnemyArmor(cs, t, c.x + side.x * off + c.dir.x * depth, c.z + side.z * off + c.dir.z * depth, back, skill)); });
    cs.fx.msg((veh.cls === 'tank' ? 'Enemy armour company' : 'Enemy patrol') + ' ' + (Math.hypot(c.x - p0.x, c.z - p0.z) / 1000).toFixed(1) + ' km ahead. ' + (veh.armed ? 'Weapons free.' : 'You are unarmed — evade!'), 6);
    return true;
  }
  if (veh.cls === 'ship') {
    const near = veh.spec.hull === 'patrol' || !veh.armed;
    const p = W.findWater(p0.x, p0.z, near ? 5000 : 14000, near ? 8000 : 20000, 200) || W.findWater(p0.x, p0.z, 4000, 30000, 300);
    if (!p) { cs.fx.msg('No open water for the enemy here'); return false; }
    const hdg = Math.atan2(-(p0.x - p.x), -(p0.z - p.z));
    const fleet = veh.spec.hull === 'destroyer' ? [['destroyer', 0, 0], ['frigate', 600, 500], ['frigate', -700, 300], ['patrol', 300, -800], ['patrol', -400, -900]] : near && !veh.armed ? [['patrol', 0, 0], ['patrol', 200, 300]] : [['patrol', 0, 0], ['patrol', 300, 200], ['patrol', -300, 250], ...(skill >= 1 ? [['frigate', 0, 900]] : [])];
    for (const [t, ox, oz] of fleet) cs.addEnemy(new Warship(cs, t, p.x + ox, p.z + oz, hdg));
    if (veh.spec.hull === 'destroyer' && o.bandits > 0 && o.enemySpec) for (let i = 0; i < Math.min(4, o.bandits); i++) {
      const bp = new THREE.Vector3(p.x + (i - 1) * 900, 2500 + i * 300, p.z + 3000); cs.addEnemy(new Bandit(cs, o.enemySpec, bp, new THREE.Vector3(p0.x - p.x, 0, p0.z - p.z).normalize(), skill, i));
    }
    cs.fx.msg('Enemy surface group ' + (Math.hypot(p.x - p0.x, p.z - p0.z) / 1852).toFixed(0) + ' nm away. ' + (veh.armed ? 'Battle stations!' : 'Pirates — run for it!'), 6);
    return true;
  }
  if (veh.cls === 'sub') {
    const p = W.findWater(p0.x, p0.z, 9000, 13000, 200) || W.findWater(p0.x, p0.z, 6000, 25000, 300);
    if (!p) { cs.fx.msg('No open water for a convoy here'); return false; }
    const hdg = Math.atan2(-(p0.x - p.x), -(p0.z - p.z)) + Math.PI / 2 * (Math.random() < 0.5 ? 1 : -1);
    const fw = new THREE.Vector3(-Math.sin(hdg), 0, -Math.cos(hdg)), sd = new THREE.Vector3(-fw.z, 0, fw.x);
    const at = (a, b) => [p.x + fw.x * a + sd.x * b, p.z + fw.z * a + sd.z * b];
    const fleet = [['container', 0, -300], ['tanker', -700, 250], ['destroyer', 1300, 0], ['frigate', -300, 1200], ['frigate', -400, -1300], ...(skill >= 2 ? [['patrol', 600, 700]] : [])];
    for (const [t, a, b] of fleet) { const [x, z] = at(a, b); const ws = new Warship(cs, t, x, z, hdg); ws.ship.sp = 6.5; cs.addEnemy(ws); }
    cs.fx.msg('Convoy of two merchants with three escorts, ' + (Math.hypot(p.x - p0.x, p.z - p0.z) / 1852).toFixed(0) + ' nm. Stay deep and slow to stay unheard.', 7);
    return true;
  }
  return false;
}

// ---------------- refuelling and rearming ----------------
const AAR = { f16: 'boom', f22: 'boom', a10: 'boom', b52: 'boom', f18: 'probe' };
const REC = { f16: [0, -0.1, 2.2], f22: [0, -0.15, 3.0], a10: [0, -0.25, -1.6], b52: [0, 0.3, 2.5], f18: [0.75, -0.25, -2.6] };
function makeHose(color = '#151515') {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color })); l.frustumCulled = false; return l;
}
function setHose(l, a, b, sag) {
  const p = l.geometry.attributes.position;
  for (let i = 0; i < 12; i++) { const t = i / 11; p.setXYZ(i, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * sag, a.z + (b.z - a.z) * t); }
  p.needsUpdate = true;
}
export class Service {
  constructor(scene, cs, msg, aircraft) { this.scene = scene; this.cs = cs; this.msg = msg; this.aircraft = aircraft; this.job = null; this.tanker = null; this.warp = 1; this.guide = null; }
  reset() {
    if (this.job) this.clearJob();
    if (this.tanker) { this.scene.remove(this.tanker.root); this.tanker = null; }
    this.warp = 1; this.guide = null; this.online = null; this.searching = false;
  }
  clearJob() { const j = this.job; if (!j) return; for (const t of j.trucks) this.scene.remove(t.m.root); for (const h of j.hoses) this.scene.remove(h); if (j.oiler) this.scene.remove(j.oiler.g); if (j.pump) this.scene.remove(j.pump); this.job = null; }
  cycleWarp() {
    if (!this.job && !(this.tanker && this.tanker.contact)) { this.msg('Time compression (.) works while refuelling or rearming'); return; }
    this.warp = this.warp === 1 ? 10 : this.warp === 10 ? 60 : 1; this.msg('Service time ×' + this.warp, 1.5);
  }
  maxFuel(pl) { const s = pl.spec; if (pl.isVehicle) return s.fuel; return Math.max(pl.fuel, Math.min(s.fuel, s.mtow - s.empty - pl.payload - pl.storesMass)); }
  ammoMissing() { const a = this.cs.ammo, f = this.cs.full || {}; return Object.keys(f).some(k => (a[k] || 0) < f[k]); }

  request(pl, shift) {
    if (this.job && this.job.phase === 'leave') this.clearJob();   // the crew drives off on its own; don't block a new request
    if (this.job) { this.msg('Refuelling stopped', 2); this.finish(pl); return; }
    if (pl.cls === 'person') { this.msg('No fuel needed on foot', 2); return; }
    if (pl.isVehicle) return this.requestVehicle(pl);
    const s = pl.spec;
    if (!pl.onGround && !pl.wow && pl.agl > 3) {
      if (shift && this.tanker) { this.scene.remove(this.tanker.root); this.tanker = null; this.msg('Tanker released — returning to base'); return; }
      return this.callTanker(pl);
    }
    const gs = Math.hypot(pl.vel.x, pl.vel.z);
    if (gs > 0.5) { this.msg('Come to a complete stop first'); return; }
    const apt = this.nearAirport(pl.pos);
    if (!apt || apt.d > 3500) { this.msg('Fuel trucks only serve airfields — taxi onto an airport'); return; }
    if (!pl.parking) { this.msg('Set the parking brake first (Shift+B)'); return; }
    if (pl.thr > 0.06) { this.msg('Throttle to idle first'); return; }
    const target = this.maxFuel(pl), rearm = !!(s.mil && s.weapons) && this.ammoMissing();
    if (pl.fuel >= target - 1 && !rearm) { this.msg(target < s.fuel - 1 ? 'Fuel is at the limit for maximum take-off weight' : 'Tanks are already full'); return; }
    const kind = s.eng.type === 'piston' ? 'avgas' : s.mil ? 'mil' : 'jet';
    const fuelName = kind === 'avgas' ? 'AvGas 100LL' : s.mil ? 'JP-8' : 'Jet A-1';
    // realistic delivery rates (kg/s): avgas bowser ~75 L/min, jet refueller ~300 L/min single-point, airliner 2 hoses ~2,600 L/min
    const rate = kind === 'avgas' ? 0.9 : s.mil ? (s.mtow > 50000 ? 28 : 16) : s.mtow < 20000 ? 4 : s.mtow < 100000 ? 18 : 36;
    const R = new THREE.Vector3(1, 0, 0).applyQuaternion(pl.q).setY(0).normalize(), F = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q).setY(0).normalize();
    const hdg = Math.atan2(F.x, -F.z), fuelPt = () => pl.pos.clone().addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(pl.q), s.span * 0.24).add(new THREE.Vector3(0, s.eng.type === 'piston' ? 0.8 : -0.3, 0));
    const trucks = [this.truck(kind, fuelPt().addScaledVector(R, 6 + (kind === 'jet' ? 1 : 0)).addScaledVector(F, 2), hdg, R, F, 1, fuelPt)];
    if (rearm) { const lp = () => pl.pos.clone().addScaledVector(new THREE.Vector3(-1, 0, 0).applyQuaternion(pl.q), s.span * 0.22).add(new THREE.Vector3(0, -0.6, 0)); trucks.push(this.truck('loader', lp().addScaledVector(R, -3.5), hdg, R, F, -1, lp)); }
    if (!s.mil) pl.engOff = true;
    this.job = { trucks, hoses: trucks.map(() => { const h = makeHose(); this.scene.add(h); return h; }), phase: 'arrive', t: 0, rate, target, fuelName, fuel: pl.fuel < target - 1, rearm, rearmT: 0, cur: null,
      connectT: kind === 'avgas' ? 40 : 75, discT: 40, engOff: !s.mil, title: rearm ? 'Refuel and rearm' : 'Refuelling', start: pl.fuel };
    this.msg((rearm ? 'Fuel truck and weapons loader' : (kind === 'avgas' ? 'AvGas bowser' : 'Fuel truck')) + ' on the way' + (!s.mil ? ' — engines shut down for refuelling' : ' — hot-pit refuelling, engines may idle'), 4);
  }
  requestVehicle(pl) {
    const s = pl.spec;
    if (s.nuclear) { this.msg('Nuclear powered — the reactor core lasts the life of the boat. No refuelling needed.', 4); return; }
    const sp = Math.abs(pl.v), cs = this.cs, R = rightOf(pl.hdg), F = fwdOf(pl.hdg);
    if (pl.cls === 'car' && !s.mil) {
      // stations in the loaded building tiles, plus any found by an earlier wide search
      const cands = W.fuelStations(pl.pos, 25000).concat((this.online || []).map(x => { const l = W.toLocal(x.lat, x.lon); return { x: l.x, z: l.z, name: x.name }; }));
      const st = cands.map(x => ({ ...x, d: Math.hypot(x.x - pl.pos.x, x.z - pl.pos.z) })).filter(x => x.d < 25000).sort((a, b) => a.d - b.d)[0];
      if (!st) {
        if (this.searching) { this.msg('Still searching OpenStreetMap for petrol stations…'); return; }
        this.searching = true; this.msg('Searching OpenStreetMap for the nearest petrol station…', 3);
        const g = W.toGeo(pl.pos.x, pl.pos.z);
        W.fuelStationsOnline(g.lat, g.lon, 20000).then(list => {
          this.searching = false;
          if (!list) { this.msg('Could not reach OpenStreetMap — try again in a moment', 4); return; }
          if (!list.length) { this.msg('No petrol stations within 20 km', 4); return; }
          this.online = list; this.requestVehicle(pl);
        });
        return;
      }
      if (st.d > 45) { this.guide = st; const brg = ((Math.atan2(st.x - pl.pos.x, -(st.z - pl.pos.z)) / D2R) + 360) % 360; this.msg(`Nearest fuel: ${st.name || 'petrol station'}, ${st.d > 1000 ? (st.d / 1000).toFixed(1) + ' km' : Math.round(st.d) + ' m'}, bearing ${String(Math.round(brg)).padStart(3, '0')}° (marked on the map)`, 6); return; }
      if (sp > 0.3) { this.msg('Stop at the pump first'); return; }
      if (pl.fuel >= s.fuel - 0.5) { this.msg('Tank is already full'); return; }
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.8, 0.5), new THREE.MeshLambertMaterial({ color: '#d8d8d8' })); pump.position.copy(pl.pos).addScaledVector(R, pl.model.wid / 2 + 1.1).addScaledVector(F, -pl.model.len * 0.25); pump.position.y = W.heightLocal(pump.position.x, pump.position.z) + 0.9; this.scene.add(pump);
      const h = makeHose(); this.scene.add(h);
      this.job = { trucks: [], hoses: [h], pump, phase: 'connect', t: 45, connectT: 45, discT: 20, rate: 0.47, target: s.fuel, fuelName: 'Petrol', fuel: true, rearm: false, title: 'Filling up at ' + (st.name || 'the petrol station'), start: pl.fuel, engOff: true,
        hoseFrom: () => pump.position.clone().add(new THREE.Vector3(0, 0.5, 0)), hoseTo: () => pl.pos.clone().addScaledVector(rightOf(pl.hdg), pl.model.wid / 2).addScaledVector(fwdOf(pl.hdg), -pl.model.len * 0.3).add(new THREE.Vector3(0, 0.9, 0)) };
      pl.engOff = true; this.guide = null; this.msg('Engine off — nozzle in. Pumping at 38 L/min', 3); return;
    }
    if (pl.cls === 'car' || pl.cls === 'tank') {
      if (sp > 0.3) { this.msg('Stop and call the supply trucks'); return; }
      const rearm = pl.armed && this.ammoMissing();
      if (pl.fuel >= s.fuel - 1 && !rearm) { this.msg('Fully fuelled and armed'); return; }
      const behind = pl.pos.clone().addScaledVector(F, -450);
      const fp = () => pl.pos.clone().addScaledVector(rightOf(pl.hdg), pl.model.wid / 2).add(new THREE.Vector3(0, 1.4, 0));
      const ap = () => pl.pos.clone().addScaledVector(rightOf(pl.hdg), -pl.model.wid / 2).add(new THREE.Vector3(0, 1.8, 0));
      const trucks = [this.truck('mil', fp().addScaledVector(R, 5.5), pl.hdg, R, F, 1, fp, behind.clone().addScaledVector(R, 25))];
      if (rearm) trucks.push(this.truck('ammo', ap().addScaledVector(R, -5.5), pl.hdg, R, F, -1, ap, behind.clone().addScaledVector(R, -25)));
      this.job = { trucks, hoses: trucks.map(() => { const h = makeHose(); this.scene.add(h); return h; }), phase: 'arrive', rate: pl.cls === 'tank' ? 3 : 1.2, target: s.fuel, fuelName: 'JP-8', fuel: pl.fuel < s.fuel - 1, rearm, rearmT: 0, connectT: 60, discT: 40, title: rearm ? 'Fuel and ammunition resupply' : 'Field refuelling', start: pl.fuel };
      this.msg('HEMTT ' + (rearm ? 'fuel tanker and ammunition truck' : 'fuel tanker') + ' on the way', 3); return;
    }
    // ships
    const dShore = this.shoreDist(pl.pos, s.hull === 'yacht' ? 400 : 2200);
    if (s.hull === 'yacht') {
      if (dShore > 300) { this.msg('Make for a fuel dock: stop within 300 m of the shore'); return; }
      if (sp > 0.3) { this.msg('Stop alongside first (S to slow, engine stop)'); return; }
      const h = makeHose(); this.scene.add(h);
      this.job = { trucks: [], hoses: [h], phase: 'connect', t: 60, connectT: 60, discT: 30, rate: 0.25, target: s.fuel, fuelName: 'Diesel', fuel: true, rearm: false, title: 'Fuel dock', start: pl.fuel, hoseFrom: () => pl.pos.clone().addScaledVector(rightOf(pl.hdg), 6).setY(W.SEA + 1.5), hoseTo: () => pl.pos.clone().addScaledVector(fwdOf(pl.hdg), 3).setY(W.SEA + 1) };
      this.msg('Fuel dock: lines on, nozzle in'); return;
    }
    if (!s.mil && dShore > 2000) { this.msg('Bunkering is only available within 2 km of the coast'); return; }
    const rearm = pl.armed && this.ammoMissing();
    if (pl.fuel >= s.fuel - 100 && !rearm) { this.msg('Bunkers are full'); return; }
    const og = new THREE.Group(); og.add(buildShip(s.mil ? 'tanker' : 'bulk')); this.scene.add(og);
    const start = pl.pos.clone().addScaledVector(F, -3000).addScaledVector(R, 600);
    og.position.copy(start).setY(W.SEA);
    const B = SHIP_TYPES[s.mil ? 'tanker' : 'bulk'].B;
    const oiler = { g: og, pos: start.setY(W.SEA), hdg: pl.hdg, sp: 0, B, off: pl.model.wid / 2 + 45 + B / 2 };
    const hoses = [makeHose('#202020'), makeHose('#202020')]; hoses.forEach(h => this.scene.add(h));
    this.job = { trucks: [], hoses, oiler, phase: 'arrive', rate: s.mil ? (s.hull === 'patrol' ? 6 : 158) : 278, target: s.fuel, fuelName: s.fuelName, fuel: pl.fuel < s.fuel - 100, rearm, rearmT: 0, connectT: 240, discT: 120,
      title: s.mil ? 'Underway replenishment (UNREP)' : 'Bunkering', start: pl.fuel, noVls: true };
    this.msg(s.mil ? 'Fleet oiler coming alongside to starboard — hold course, 5–16 knots' : 'Bunker tanker coming alongside — stay stopped', 5);
  }
  truck(kind, park, hdg, R, F, side, target, from) {
    const m = buildServiceTruck(kind); this.scene.add(m.root);
    const start = from ? from.clone() : park.clone().addScaledVector(R, side * 140).addScaledVector(F, -90);
    start.y = W.heightLocal(start.x, start.z);
    m.root.position.copy(start);
    return { m, kind, pos: start.clone(), park: park.clone(), exit: start.clone(), parkHdg: hdg, state: 'in', target, speed: 7 };
  }
  driveTruck(t, sdt) {
    if (t.state === 'parked' || t.state === 'gone') return;
    const goal = t.state === 'in' ? t.park : t.exit, d = Math.hypot(goal.x - t.pos.x, goal.z - t.pos.z);
    const step = Math.min(d, t.speed * sdt * (d < 15 ? 0.5 : 1));
    if (d > 0.3) { const dx = (goal.x - t.pos.x) / d, dz = (goal.z - t.pos.z) / d; t.pos.x += dx * step; t.pos.z += dz * step; t.h = Math.atan2(dx, -dz); }
    if (d - step < 0.3) { if (t.state === 'in') { t.state = 'parked'; t.h = t.parkHdg; } else { t.state = 'gone'; this.scene.remove(t.m.root); } }
    t.pos.y = W.heightLocal(t.pos.x, t.pos.z);
    t.m.root.position.copy(t.pos); t.m.root.rotation.set(0, -(t.h ?? t.parkHdg), 0);
  }
  update(dt, pl) {
    if (!pl) return;
    const sdt = dt * this.warp;
    if (this.tanker) this.updateTanker(dt, pl, sdt);
    if (this.guide && Math.hypot(this.guide.x - pl.pos.x, this.guide.z - pl.pos.z) < 45) { this.msg('At the petrol station — stop and press O', 3); this.guide = null; }
    const j = this.job; if (!j) { if (this.warp !== 1 && !(this.tanker && this.tanker.contact)) this.warp = 1; return; }
    for (const t of j.trucks) this.driveTruck(t, sdt);
    if (j.oiler) this.updateOiler(j, pl, dt, sdt);
    const moving = pl.isVehicle ? (pl.cls === 'ship' ? false : Math.abs(pl.v) > 0.6) : Math.hypot(pl.vel.x, pl.vel.z) > 0.6;
    if (moving && (j.phase === 'connect' || j.phase === 'pump')) { this.msg('Drive-off! The hose tore away — refuelling aborted', 4); this.finish(pl); return; }
    if (pl.crashed) { this.finish(pl); return; }
    switch (j.phase) {
      case 'arrive':
        if (j.trucks.length && j.trucks.every(t => t.state === 'parked')) { j.phase = 'connect'; j.t = j.connectT; this.msg(pl.isVehicle ? 'Trucks in position — connecting' : 'Truck in position — bonding cable, hose and nozzle connected', 3); }
        break;
      case 'connect': j.t -= sdt; if (j.t <= 0) { j.phase = 'pump'; this.msg((j.fuel ? 'Pumping ' + j.fuelName : '') + (j.rearm ? (j.fuel ? ' · ' : '') + 'loading weapons' : ''), 2.5); } break;
      case 'pump': {
        let busy = false;
        if (j.fuel && pl.fuel < j.target - 0.05) { pl.fuel = Math.min(j.target, pl.fuel + j.rate * sdt); busy = true; }
        if (j.rearm) {
          if (!j.cur) { j.cur = this.nextItem(j); j.rearmT = j.cur ? j.cur.time : 0; }
          if (j.cur) { busy = true; j.rearmT -= sdt; if (j.rearmT <= 0) { j.cur.apply(); j.done = (j.done || 0) + 1; j.cur = null; } }
          else j.rearm = false;
        }
        if (!busy) { j.phase = 'disconnect'; j.t = j.discT; this.msg('Complete — disconnecting', 2.5); }
        break;
      }
      case 'disconnect': j.t -= sdt; if (j.t <= 0) this.finish(pl); break;
      case 'leave':
        if (j.oiler) { j.oiler.leaving = true; if (j.oiler.pos.distanceTo(pl.pos) > 3500) this.clearJob(); }
        else if (j.trucks.every(t => t.state === 'gone')) this.clearJob();
        break;
    }
    if (!this.job) return;
    // hoses
    const show = j.phase === 'connect' || j.phase === 'pump' || j.phase === 'disconnect';
    j.hoses.forEach((h, i) => {
      h.visible = show; if (!show) return;
      if (j.trucks[i]) { const t = j.trucks[i]; t.m.root.updateMatrixWorld(true); setHose(h, t.m.hose.clone().applyMatrix4(t.m.root.matrixWorld), t.target(), 0.6); }
      else if (j.oiler) { const o = j.oiler, r = rightOf(pl.hdg), f = fwdOf(pl.hdg); const a = o.pos.clone().addScaledVector(r, -o.B / 2).addScaledVector(f, (i - 0.5) * 40).setY(W.SEA + 18); const b = pl.pos.clone().addScaledVector(r, pl.model.wid / 2).addScaledVector(f, (i - 0.5) * 40).setY(W.SEA + 6); setHose(h, a, b, 6); }
      else setHose(h, j.hoseFrom(), j.hoseTo(), 0.35);
    });
  }
  updateOiler(j, pl, dt, sdt) {
    const o = j.oiler, r = rightOf(pl.hdg), want = pl.pos.clone().addScaledVector(r, o.off);
    if (o.leaving) { o.sp = Math.min(10, o.sp + dt * 0.2); o.hdg += 0.01 * dt; }
    else {
      const to = want.sub(o.pos).setY(0), d = to.length();
      const vel = pl.vel.clone().setY(0).addScaledVector(to, d > 300 ? 0.02 : 0.05); if (vel.length() > 12) vel.setLength(12);
      o.sp = vel.length(); if (d > 120 && o.sp > 0.5) o.hdg += clamp(angDiff(Math.atan2(vel.x, -vel.z), o.hdg), -0.03 * dt, 0.03 * dt); else o.hdg += clamp(angDiff(pl.hdg, o.hdg), -0.02 * dt, 0.02 * dt);
      o.pos.addScaledVector(vel, dt);
      const along = d < 40 && Math.abs(pl.v) < 8.5;
      if (j.phase === 'arrive' && along) { j.phase = 'connect'; j.t = j.connectT; this.msg(pl.spec.mil ? 'Oiler alongside — shot lines across, rigging the span wire and fuel probe' : 'Bunker tanker alongside — hoses connecting', 4); }
      if ((j.phase === 'connect' || j.phase === 'pump') && (d > 90 || Math.abs(pl.v) > 9.5)) { this.msg('Emergency breakaway! Too far from the oiler or too fast (keep under 17 knots)', 4); this.finish(pl); }
    }
    if (o.leaving) { const f = fwdOf(o.hdg); o.pos.addScaledVector(f, o.sp * dt); }
    o.g.position.set(o.pos.x, W.SEA, o.pos.z); o.g.rotation.set(0, -o.hdg, 0);
  }
  nextItem(j) {   // one store / magazine at a time, at realistic crew loading times
    const a = this.cs.ammo, f = this.cs.full || {}, cs = this.cs, pl = cs.player;
    const names = { gun: (pl.spec.weapons.gun || {}).name || 'gun', mg: 'coax MG', ir: cs.wpnNames?.ir || 'IR missile', radar: cs.wpnNames?.radar || 'radar missile', agm: cs.wpnNames?.agm || 'missile', bomb: 'bomb', flares: pl.isVehicle ? (pl.cls === 'ship' ? 'chaff' : 'smoke grenades') : 'flares/chaff', torp: 'torpedo' };
    for (const k of ['gun', 'mg', 'ir', 'radar', 'agm', 'bomb', 'flares']) {
      if (!f[k] || (a[k] || 0) >= f[k]) continue;
      if (j.noVls && (k === 'agm' || k === 'radar')) continue;   // vertical launch cells cannot be reloaded at sea
      let time, add;
      if (k === 'gun') { if (pl.cls === 'tank') { time = 12; add = 1; } else if (pl.cls === 'ship') { time = 1.2; add = 1; } else { time = pl.isVehicle ? 60 : 180; add = f[k]; } }
      else if (k === 'mg') { time = 60; add = f[k]; }
      else if (k === 'flares') { time = 30; add = f[k]; }
      else { time = pl.isVehicle ? 40 : k === 'bomb' ? 90 : 75; add = 1; }
      return { name: names[k], time, apply: () => { a[k] = Math.min(f[k], (a[k] || 0) + add); if (!pl.isVehicle) { const st = pl.model.parts.stores.find(s => s.t === k && !s.mesh.visible); if (st) st.mesh.visible = true; } cs.updateStoresMass(); } };
    }
    return null;
  }
  finish(pl) {
    const j = this.job; if (!j) return;
    if (j.engOff || pl.engOff) { pl.engOff = false; if (!pl.isVehicle) this.msg('Refuelling complete — engines can be restarted (throttle up)', 3); }
    if (pl.isVehicle) pl.engOff = false;
    j.phase = 'leave'; this.warp = 1;
    for (const t of j.trucks) if (t.state !== 'gone') t.state = 'out';
    for (const h of j.hoses) h.visible = false;
    if (!j.trucks.length && !j.oiler) this.clearJob();
  }
  nearAirport(p) {
    const g = W.toGeo(p.x, p.z); let best = null, bd = 1e12;
    for (let a = -1; a <= 1; a++) for (let o = -1; o <= 1; o++) for (const rw of W.runwaysNear(g.lat + a * 0.5, g.lon + o * 0.5)) {
      const A = W.toLocal(rw.lat1, rw.lon1), B = W.toLocal(rw.lat2, rw.lon2), ab = { x: B.x - A.x, z: B.z - A.z }, L2 = ab.x * ab.x + ab.z * ab.z || 1;
      const t = clamp(((p.x - A.x) * ab.x + (p.z - A.z) * ab.z) / L2, 0, 1), d = Math.hypot(p.x - A.x - ab.x * t, p.z - A.z - ab.z * t);
      if (d < bd) { bd = d; best = rw; }
    }
    return best ? { rw: best, d: bd } : null;
  }
  shoreDist(p, max) {
    for (let r = 100; r <= max; r += 100) for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (seabed(x, z) > 0) return r; }
    return 1e9;
  }

  // ---- air-to-air refuelling: KC-135 boom for boom receivers, KC-130J drogue for probe receivers
  callTanker(pl) {
    const s = pl.spec, type = AAR[s.id];
    if (!type) { this.msg(s.mil ? `The ${s.name} has no in-flight refuelling ${s.id === 'su27' ? 'probe' : 'system'} — land at an airfield (O on the ground)` : 'Civil aircraft do not refuel in flight — land and call a fuel truck (O)', 4); return; }
    if (this.tanker) { const d = this.tanker.pos.distanceTo(pl.pos); this.msg(`${this.tanker.name} is ${(d / 1852).toFixed(1)} nm away at ${Math.round(this.tanker.pos.y / 0.3048 / 100) * 100} ft (Shift+O releases it)`, 4); return; }
    const spec = this.aircraft.find(a => a.id === (type === 'boom' ? 'b738' : 'c130'));
    const m = buildAircraft(spec); m.parts.gear.visible = false; this.scene.add(m.root);
    for (const l of m.parts.lights) l.sprite.material.opacity = 1;
    const F = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q).setY(0).normalize(), hdg = Math.atan2(F.x, -F.z);
    const alt = clamp(Math.max(pl.pos.y, W.heightLocal(pl.pos.x, pl.pos.z) + 1500), 1500, 8500);
    const speed = type === 'boom' ? clamp(pl.V, 140, 165) : clamp(pl.V, 115, 135);
    const pos = pl.pos.clone().addScaledVector(F, 3500); pos.y = alt;
    const L = spec.len;
    // boom (KC-135) or hose-and-drogue (KC-130J, left wing pod)
    let boom = null, hose = null, basket = null;
    if (type === 'boom') {
      boom = new THREE.Group(); boom.position.set(0, -1.6, L * 0.42);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1, 10).translate(0, -0.5, 0).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c8ccd0', metalness: 0.5, roughness: 0.4 }));
      tube.scale.set(1, 1, 14); boom.add(tube);
      const fins = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 0.9), tube.material); fins.position.z = 3; boom.add(fins);
      m.root.add(boom); boom.userData.tube = tube;
    } else {
      hose = makeHose('#303030'); this.scene.add(hose);
      basket = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.9, 14, 1, true).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#e8e8e8', side: THREE.DoubleSide })); this.scene.add(basket);
    }
    this.tanker = { root: m.root, model: m, spec, type, name: type === 'boom' ? 'KC-135R Stratotanker' : 'KC-130J Hercules tanker', pos, hdg, speed, alt, leg: 0, turning: 0, bank: 0, boom, hose, basket, contact: false, given: 0, vel: new THREE.Vector3() };
    this.msg(`${this.tanker.name} on station ${(3500 / 1852).toFixed(1)} nm ahead, ${Math.round(alt / 0.3048 / 100) * 100} ft, ${Math.round(speed / KT)} kt — join up behind and below`, 6);
  }
  updateTanker(dt, pl, sdt) {
    const t = this.tanker, L = t.spec.len;
    // racetrack: 8 minutes straight, then a standard-rate 180° turn
    t.leg += dt;
    if (!t.turning && t.leg > 480 && !t.contact) { t.turning = Math.PI; t.leg = 0; this.msg('Tanker turning — stay with it', 2); }
    if (t.turning > 0) { const d = Math.min(t.turning, 0.035 * dt); t.hdg -= d; t.turning -= d; t.bank += (0.4 - t.bank) * Math.min(1, dt); } else t.bank += (0 - t.bank) * Math.min(1, dt);
    const ahead = t.pos.clone().addScaledVector(fwdOf(t.hdg), 4000); if (W.heightLocal(ahead.x, ahead.z) > t.alt - 700) t.alt += 8 * dt;
    t.pos.y += clamp(t.alt - t.pos.y, -5 * dt, 5 * dt);
    t.vel.copy(fwdOf(t.hdg)).multiplyScalar(t.speed);
    t.pos.addScaledVector(t.vel, dt);
    t.root.position.copy(t.pos); t.root.quaternion.setFromEuler(_e.set(0.03, -t.hdg, -t.bank, 'YXZ')); t.root.updateMatrixWorld(true);
    // receiver point (receptacle or probe tip) and the tanker's contact point
    const rl = REC[pl.spec.id] || [0, 0, 0], e = pl.model.eye;
    const rec = new THREE.Vector3(rl[0], e.y + rl[1], e.z + rl[2]).applyQuaternion(pl.q).add(pl.pos);
    const inv = t.root.quaternion.clone().invert();
    let nominal;
    if (t.type === 'boom') nominal = new THREE.Vector3(0, -1.6, L * 0.42).add(new THREE.Vector3(0, -Math.sin(0.52) * 14, Math.cos(0.52) * 14)).applyMatrix4(t.root.matrixWorld);
    else { const sway = Math.sin(performance.now() / 700) * 0.4; nominal = new THREE.Vector3(-12 + sway, -3.5, L * 0.3 + 24).applyMatrix4(t.root.matrixWorld); }
    const err = rec.clone().sub(nominal), eT = err.clone().applyQuaternion(inv), relV = pl.vel.clone().sub(t.vel).length();
    t.err = eT; t.relV = relV; t.dist = pl.pos.distanceTo(t.pos);
    const full = pl.fuel >= pl.spec.fuel - 1;
    if (!t.contact) {
      const ok = t.type === 'boom' ? (Math.abs(eT.x) < 3.5 && Math.abs(eT.y) < 3 && Math.abs(eT.z) < 4 && relV < 3) : (err.length() < 1.3 && relV < 3.5);
      if (ok && !full && !pl.crashed) { t.contact = true; this.msg('CONTACT — fuel flowing', 2.5); }
    } else {
      const brk = t.type === 'boom' ? (Math.abs(eT.x) > 5 || Math.abs(eT.y) > 5 || Math.abs(eT.z) > 6) : err.length() > 3.5;
      if (brk || relV > 5) { t.contact = false; this.msg('Disconnect — ' + (brk ? 'outside the envelope' : 'closure too high'), 2.5); }
      else if (full) { t.contact = false; this.msg('Fuel complete — disconnect, clear to the right', 3); this.warp = 1; }
      else { const rate = (t.type === 'boom' ? (pl.spec.mtow > 50000 ? 45 : 20) : 13); const add = Math.min(pl.spec.fuel - pl.fuel, rate * sdt); pl.fuel += add; t.given += add; }
    }
    // boom / drogue visuals
    if (t.boom) {
      const pivot = new THREE.Vector3(0, -1.6, L * 0.42).applyMatrix4(t.root.matrixWorld);
      const tip = t.contact ? rec : (err.length() < 10 ? nominal.clone().lerp(rec, 0.5) : nominal);
      const dirL = tip.clone().sub(pivot).applyQuaternion(inv), len = dirL.length();
      t.boom.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dirL.normalize());
      t.boom.userData.tube.scale.z = clamp(len, 10, 18);
    } else {
      const pod = new THREE.Vector3(-12, -1.6, 1).applyMatrix4(t.root.matrixWorld), bp = t.contact ? rec : nominal;
      setHose(t.hose, pod, bp, 1.5); t.basket.position.copy(bp); t.basket.quaternion.copy(t.root.quaternion);
    }
    if (t.contact && pl.crashed) t.contact = false;
  }
  shift(dx, dz) {
    const sh = v => { v.x -= dx; v.z -= dz; };
    const j = this.job;
    if (j) { for (const t of j.trucks) { sh(t.pos); sh(t.park); sh(t.exit); t.m.root.position.copy(t.pos); } if (j.oiler) sh(j.oiler.pos); if (j.pump) sh(j.pump.position); }
    if (this.tanker) { sh(this.tanker.pos); this.tanker.root.position.copy(this.tanker.pos); }
    if (this.guide) { this.guide = { ...this.guide, x: this.guide.x - dx, z: this.guide.z - dz }; }
  }
  // text for the HUD box
  status(pl) {
    if (!pl) return null;
    const j = this.job, U = v => v > 9999 ? (v / 1000).toFixed(1) + ' t' : Math.round(v) + ' kg', warp = this.warp > 1 ? ` · time ×${this.warp}` : '';
    if (j && j.phase !== 'leave') {
      const lines = [];
      if (j.phase === 'arrive') { const t = j.trucks[0]; lines.push(t ? `Truck arriving — ${Math.round(Math.hypot(t.park.x - t.pos.x, t.park.z - t.pos.z))} m out` : j.oiler ? `Oiler closing — ${Math.round(j.oiler.pos.distanceTo(pl.pos))} m` : 'Arriving'); }
      if (j.phase === 'connect') lines.push(`Connecting — ${fmtT(j.t)}`);
      if (j.phase === 'pump' && j.fuel) { const eta = (j.target - pl.fuel) / j.rate; lines.push(`${j.fuelName}: ${U(pl.fuel)} / ${U(j.target)} · ${Math.round(j.rate * 60)} kg/min · ${fmtT(eta)} left`); }
      if (j.phase === 'pump' && j.cur) lines.push(`Loading ${j.cur.name} — ${fmtT(j.rearmT)}`);
      if (j.phase === 'disconnect') lines.push(`Disconnecting — ${fmtT(j.t)}`);
      if (j.noVls && j.rearm) lines.push('Vertical launch cells cannot be reloaded at sea');
      lines.push('O stop · . time compression' + warp);
      return { title: j.title, lines, prog: j.fuel ? clamp((pl.fuel - j.start) / Math.max(1, j.target - j.start), 0, 1) : null };
    }
    const t = this.tanker;
    if (t) {
      const e = t.err || new THREE.Vector3(), lines = [];
      if (t.contact) lines.push(`CONTACT — ${U(pl.fuel)} / ${U(pl.spec.fuel)} · given ${U(t.given)}${warp}`, 'Hold position: small corrections only');
      else if (t.dist > 400) { const b = Math.atan2(t.pos.x - pl.pos.x, -(t.pos.z - pl.pos.z)) / D2R, rel = ((b - pl.heading) % 360 + 540) % 360 - 180, clock = ((Math.round(rel / 30) + 12) % 12) || 12; lines.push(`${(t.dist / 1852).toFixed(1)} nm at ${clock} o'clock · ${Math.round(t.pos.y / 0.3048)} ft · ${Math.round(t.speed / KT)} kt TAS`); }
      else { lines.push(`${e.z > 0 ? 'FORWARD' : 'BACK'} ${Math.abs(e.z).toFixed(1)} m · ${e.y < 0 ? 'UP' : 'DOWN'} ${Math.abs(e.y).toFixed(1)} m · ${e.x < 0 ? 'RIGHT' : 'LEFT'} ${Math.abs(e.x).toFixed(1)} m`, `Closure ${(t.relV || 0).toFixed(1)} m/s${t.type === 'probe' ? ' — fly the probe into the basket' : ' — the boom operator plugs you in'}`); }
      return { title: t.name, lines, prog: t.contact ? pl.fuel / pl.spec.fuel : null };
    }
    if (this.guide) { const d = Math.hypot(this.guide.x - pl.pos.x, this.guide.z - pl.pos.z), b = ((Math.atan2(this.guide.x - pl.pos.x, -(this.guide.z - pl.pos.z)) / D2R) + 360) % 360; return { title: 'Fuel: ' + (this.guide.name || 'petrol station'), lines: [`${d > 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m'} · bearing ${String(Math.round(b)).padStart(3, '0')}°`], prog: null }; }
    return null;
  }
  marks() {
    const out = [];
    if (this.tanker) out.push({ x: this.tanker.pos.x, z: this.tanker.pos.z, col: '#78dcff', label: 'TKR' });
    if (this.job) { for (const t of this.job.trucks) if (t.state !== 'gone') out.push({ x: t.pos.x, z: t.pos.z, col: '#f5c518', label: '' }); if (this.job.oiler) out.push({ x: this.job.oiler.pos.x, z: this.job.oiler.pos.z, col: '#78dcff', label: 'AO' }); }
    if (this.guide) out.push({ x: this.guide.x, z: this.guide.z, col: '#70d68a', label: 'FUEL' });
    return out;
  }
}
