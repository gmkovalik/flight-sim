// Weapons, effects and opponents: particles, guns, missiles, bombs, flares, AI fighters, SAM sites, warships.
import * as THREE from 'three';
import { buildAircraft, buildVehicle, storeMesh } from './models.js';
import * as W from './world.js';
import { G } from './flight.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------- particles ----------------
// 2×2 atlas of billowy puffs: lumpy blobs with baked self-shadowing (lit from the top)
let puffAtlas = null;
function puffTex() {
  if (puffAtlas) return puffAtlas;
  const C = 128, N = C * 2, img = new ImageData(N, N), d = new Float32Array(C * C);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let cell = 0; cell < 4; cell++) {
    d.fill(0);
    const blobs = [];
    for (let b = 0; b < 16; b++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.27; blobs.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r, 0.1 + rnd() * 0.13]); }
    blobs.push([0.5, 0.5, 0.26]);
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
      const u = (x + 0.5) / C, v = (y + 0.5) / C; let s = 0;
      for (const [bx, by, br] of blobs) { const q = ((u - bx) ** 2 + (v - by) ** 2) / (br * br); if (q < 1) s += (1 - q) * (1 - q); }
      const n = (Math.sin(u * 61 + v * 17) * Math.sin(v * 47 - u * 23) + Math.sin((u + v) * 97)) * 0.06;
      d[y * C + x] = Math.max(0, s + n);
    }
    const ox = (cell & 1) * C, oy = (cell >> 1) * C;
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
      const den = d[y * C + x], up = d[Math.max(0, y - 4) * C + Math.min(C - 1, x + 2)];
      const shade = Math.max(0.5, Math.min(1.2, 0.86 + (den - up) * 0.9)), a = Math.min(1, den * 1.4);
      const e = Math.hypot((x + 0.5) / C - 0.5, (y + 0.5) / C - 0.5) * 2, edge = Math.max(0, Math.min(1, (1 - e) * 4));
      const i = ((oy + y) * N + ox + x) * 4, br = Math.min(255, 212 * shade);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = br; img.data[i + 3] = 255 * a * edge;
    }
  }
  const c = document.createElement('canvas'); c.width = c.height = N; c.getContext('2d').putImageData(img, 0, 0);
  puffAtlas = new THREE.CanvasTexture(c); return puffAtlas;
}
class Particles {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3); this.life = new Float32Array(max); this.ml = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.c0 = new Float32Array(max * 4); this.cm = new Float32Array(max * 4); this.c1 = new Float32Array(max * 4);
    this.km = new Float32Array(max); this.drag = new Float32Array(max); this.rise = new Float32Array(max); this.r0 = new Float32Array(max); this.spin = new Float32Array(max); this.sd = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.pa = new THREE.BufferAttribute(new Float32Array(max * 3), 3); this.sa = new THREE.BufferAttribute(new Float32Array(max), 1); this.ca = new THREE.BufferAttribute(new Float32Array(max * 4), 4);
    this.ra = new THREE.BufferAttribute(new Float32Array(max * 2), 2);
    for (const a of [this.pa, this.sa, this.ca, this.ra]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pa); g.setAttribute('size', this.sa); g.setAttribute('col', this.ca); g.setAttribute('rs', this.ra);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: puffTex() }, scale: { value: 500 }, light: { value: 1 }, lit: { value: additive ? 0 : 1 } }, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float size; attribute vec4 col; attribute vec2 rs; varying vec4 vC; varying vec2 vR; uniform float scale;
        void main(){ vC = col; vR = rs; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size <= 0.0 ? 0.0 : clamp(size * scale / -mv.z, 1.0, 1400.0); gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <logdepthbuf_pars_fragment>
        uniform sampler2D map; uniform float light; uniform float lit; varying vec4 vC; varying vec2 vR;
        void main(){
        #include <logdepthbuf_fragment>
          vec2 pc = gl_PointCoord - 0.5; float c = cos(vR.x), s = sin(vR.x);
          vec2 r = vec2(c * pc.x - s * pc.y, s * pc.x + c * pc.y) + 0.5;
          if (r.x < 0.01 || r.y < 0.01 || r.x > 0.99 || r.y > 0.99) discard;
          float cell = floor(vR.y * 3.999);
          vec4 t = texture2D(map, (r + vec2(mod(cell, 2.0), floor(cell / 2.0))) * 0.5);
          float sky = mix(1.0, mix(1.18, 0.62, gl_PointCoord.y) * light, lit);   // smoke: sunlit tops, dark bellies
          gl_FragColor = vec4(vC.rgb * t.rgb * sky, vC.a * t.a);
          if (gl_FragColor.a < 0.004) discard;
        }`,
    });
    this.obj = new THREE.Points(g, this.mat); this.obj.frustumCulled = false; this.obj.renderOrder = additive ? 3 : 2; scene.add(this.obj);
  }
  // o: { cm: mid colour, km: when the mid colour is reached (0..1), delay: seconds before it appears, spin: rad/s }
  emit(p, v, life, s0, s1, c0, c1, drag = 0.5, rise = 0, o) {
    const i = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
    this.p[i * 3] = p.x; this.p[i * 3 + 1] = p.y; this.p[i * 3 + 2] = p.z;
    this.v[i * 3] = v.x; this.v[i * 3 + 1] = v.y; this.v[i * 3 + 2] = v.z;
    this.life[i] = o && o.delay ? -o.delay : 0; this.ml[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.drag[i] = drag; this.rise[i] = rise;
    this.c0.set(c0, i * 4); this.c1.set(c1, i * 4);
    if (o && o.cm) { this.cm.set(o.cm, i * 4); this.km[i] = o.km || 0.3; }
    else { for (let k = 0; k < 4; k++) this.cm[i * 4 + k] = (c0[k] + c1[k]) / 2; this.km[i] = 0.5; }
    this.r0[i] = Math.random() * 6.283; this.spin[i] = o && o.spin !== undefined ? o.spin : (Math.random() - 0.5) * 0.8; this.sd[i] = Math.random();
  }
  update(dt) {
    let j = 0;
    const P = this.p, V = this.v, pa = this.pa.array, ca = this.ca.array, ra = this.ra.array;
    for (let i = 0; i < this.n; i++) {
      this.life[i] += dt;
      if (this.life[i] >= this.ml[i]) continue;
      if (j !== i) { // compact
        for (let k = 0; k < 3; k++) { P[j * 3 + k] = P[i * 3 + k]; V[j * 3 + k] = V[i * 3 + k]; }
        for (let k = 0; k < 4; k++) { this.c0[j * 4 + k] = this.c0[i * 4 + k]; this.cm[j * 4 + k] = this.cm[i * 4 + k]; this.c1[j * 4 + k] = this.c1[i * 4 + k]; }
        this.life[j] = this.life[i]; this.ml[j] = this.ml[i]; this.s0[j] = this.s0[i]; this.s1[j] = this.s1[i]; this.drag[j] = this.drag[i]; this.rise[j] = this.rise[i];
        this.km[j] = this.km[i]; this.r0[j] = this.r0[i]; this.spin[j] = this.spin[i]; this.sd[j] = this.sd[i];
      }
      pa[j * 3] = P[j * 3]; pa[j * 3 + 1] = P[j * 3 + 1]; pa[j * 3 + 2] = P[j * 3 + 2];
      if (this.life[j] < 0) { this.sa.array[j] = 0; ca[j * 4 + 3] = 0; j++; continue; } // waiting for its delay
      const f = Math.exp(-this.drag[j] * dt);
      V[j * 3] *= f; V[j * 3 + 1] = V[j * 3 + 1] * f + this.rise[j] * dt; V[j * 3 + 2] *= f;
      for (let k = 0; k < 3; k++) P[j * 3 + k] += V[j * 3 + k] * dt;
      pa[j * 3] = P[j * 3]; pa[j * 3 + 1] = P[j * 3 + 1]; pa[j * 3 + 2] = P[j * 3 + 2];
      const t = this.life[j] / this.ml[j], km = this.km[j];
      this.sa.array[j] = this.s0[j] + (this.s1[j] - this.s0[j]) * Math.sqrt(t);
      if (t < km) { const u = t / km; for (let k = 0; k < 4; k++) ca[j * 4 + k] = this.c0[j * 4 + k] + (this.cm[j * 4 + k] - this.c0[j * 4 + k]) * u; }
      else { const u = (t - km) / (1 - km); for (let k = 0; k < 4; k++) ca[j * 4 + k] = this.cm[j * 4 + k] + (this.c1[j * 4 + k] - this.cm[j * 4 + k]) * u; }
      ra[j * 2] = this.r0[j] + this.spin[j] * this.life[j]; ra[j * 2 + 1] = this.sd[j];
      j++;
    }
    this.n = j;
    this.obj.geometry.setDrawRange(0, j);
    this.pa.needsUpdate = this.sa.needsUpdate = this.ca.needsUpdate = this.ra.needsUpdate = true;
  }
  shift(dx, dz) { for (let i = 0; i < this.n; i++) { this.p[i * 3] -= dx; this.p[i * 3 + 2] -= dz; } }
}

// expanding pressure shell: a fresnel bubble that flashes and fades in a fraction of a second
function shellMat() {
  return new THREE.ShaderMaterial({
    uniforms: { uA: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying float vF;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * normal); vF = 1.0 - abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uA; varying float vF;
      void main(){
      #include <logdepthbuf_fragment>
        gl_FragColor = vec4(vec3(1.0, 0.93, 0.82) * pow(vF, 4.0) * uA, 1.0); }`,
  });
}

// ---------------- combat system ----------------
const MISSILE = {
  ir: { acc: 320, burn: 2.6, maxG: 38, life: 25, fuse: 9, seeker: 40, dmg: 95, name: 'IR' },
  radar: { acc: 230, burn: 5.0, maxG: 30, life: 45, fuse: 14, seeker: 60, dmg: 100, name: 'RDR' },
  agm: { acc: 160, burn: 3.5, maxG: 16, life: 40, fuse: 6, seeker: 35, dmg: 160, name: 'AGM' },
  sam: { acc: 240, burn: 6.0, maxG: 26, life: 45, fuse: 16, seeker: 60, dmg: 90, name: 'SAM' },
};
const SHIP_NAMES = { container: 'Container ship', tanker: 'Tanker', bulk: 'Bulk carrier', cruise: 'Cruise ship', ferry: 'Ferry', fishing: 'Trawler', yacht: 'Yacht', destroyer: 'Destroyer', frigate: 'Frigate', patrol: 'Patrol boat' };
// A neutral contact (traffic, ship, vehicle) wrapped so the sensors and weapons treat it like an enemy unit.
class Contact {
  constructor(cs, kind, name, radius, hp, getPos, getVel, onKill) {
    this.cs = cs; this.kind = kind; this.name = name; this.radius = radius; this.hp = hp; this.alive = true; this.hostile = false;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.getPos = getPos; this.getVel = getVel; this.onKill = onKill;
    getPos(this); getVel(this);
  }
  refresh() { if (this.alive) { this.getPos(this); this.getVel(this); } }
  damage(d) { if (!this.alive) return; this.hp -= d; if (this.hp <= 0) { this.alive = false; this.onKill(this); this.cs.fx.msg(this.name + ' destroyed'); } }
}
export class Combat {
  constructor(scene, fx) {
    this.scene = scene; this.fx = fx;
    this.fire = new Particles(scene, 3000, true);
    this.smoke = new Particles(scene, 7000, false);
    this.bullets = []; this.missiles = []; this.bombs = []; this.flares = []; this.enemies = []; this.friendlies = [];
    const tg = new THREE.BufferGeometry(); this.tracerPos = new Float32Array(1600 * 6); this.tracerCol = new Float32Array(1600 * 6);
    tg.setAttribute('position', new THREE.BufferAttribute(this.tracerPos, 3)); tg.setAttribute('color', new THREE.BufferAttribute(this.tracerCol, 3));
    this.tracers = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tracers.frustumCulled = false; scene.add(this.tracers);
    this.player = null; this.sel = null; this.wpn = 'ir'; this.lockT = 0; this.locked = false; this.mission = 'free'; this.kills = 0; this.score = 0; this.done = false;
    this.mws = 0; this.gunHeat = 0;
    this.cmap = new Map(); this.neutral = []; this.radarRange = 74080; this.radarOn = true; this.autoWpn = true; this.manualT = 0; this.contactT = 0; this.look = null;
    // explosion helpers: flash lights (always in the scene so shaders never recompile), shells, flying debris, lingering fires
    this.flashes = [];
    for (let i = 0; i < 3; i++) { const L = new THREE.PointLight(0xffa860, 0, 0, 2); scene.add(L); this.flashes.push({ L, t: 9, peak: 0, dur: 1 }); }
    this.shells = [];
    const sg = new THREE.SphereGeometry(1, 32, 16);
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(sg, shellMat()); m.visible = false; m.frustumCulled = false; m.renderOrder = 4; scene.add(m); this.shells.push({ m, t: 9, r: 1, dur: 0.4 }); }
    this.debris = []; this.burners = []; this.shakes = [];
  }
  reset() {
    for (const e of this.enemies) this.removeEnemy(e);
    for (const m of this.missiles) this.scene.remove(m.mesh);
    for (const b of this.bombs) this.scene.remove(b.mesh);
    this.enemies = []; this.missiles = []; this.bombs = []; this.bullets = []; this.flares = [];
    this.sel = null; this.kills = 0; this.done = false; this.fire.n = 0; this.smoke.n = 0; this.cmap.clear(); this.neutral = [];
    this.debris = []; this.burners = []; this.shakes = [];
    if (this.nukes) this.nukes.reset();
    for (const f of this.flashes) { f.t = 9; f.L.intensity = 0; }
    for (const s of this.shells) { s.t = 9; s.m.visible = false; }
  }
  setPlayer(plane, loadout) {
    this.player = plane;
    const w = plane.spec.weapons || null;
    this.ammo = { gun: w && w.gun ? w.gun.rounds : 0, ir: 0, radar: 0, agm: 0, bomb: w && w.bombs ? Math.round(w.bombs.n * loadout) : 0, flares: plane.spec.flares || 0, nuke: w && w.bombs ? (w.bombs.n >= 20 ? 2 : 1) : 0 };
    if (w) for (const m of w.missiles) this.ammo[m.t] = (this.ammo[m.t] || 0) + Math.round(m.n * Math.max(loadout, m.n ? 1 / m.n : 0));
    this.wpn = this.ammo.ir ? 'ir' : this.ammo.radar ? 'radar' : this.ammo.agm ? 'agm' : 'ir';
    this.full = { ...this.ammo }; this.lockAnyAngle = false; this.lockRange = null; this.sensor = null; this.autoWpn = true; this.navalAI = null;
    this.wpnNames = {}; if (w) for (const m of w.missiles) this.wpnNames[m.t] = m.name;
    this.storesShown = plane.model.parts.stores.slice();
    // hide stores beyond loadout
    const want = { ir: this.ammo.ir, radar: this.ammo.radar, agm: this.ammo.agm, bomb: this.ammo.bomb };
    for (const s of this.storesShown) { if (want[s.t] > 0) want[s.t]--; else s.mesh.visible = false; }
    this.updateStoresMass();
  }
  updateStoresMass() { if (!this.player) return; const a = this.ammo; this.player.storesMass = a.ir * 86 + a.radar * 160 + a.agm * 300 + a.bomb * 240 + a.gun * 0.3; }
  hideStore(t) { const s = this.player.model.parts.stores.find(s => s.t === t && s.mesh.visible); if (s) s.mesh.visible = false; }

  // ---- effects
  // A layered blast: flash + light, pressure shell, rolling fireball that turns into sooty smoke,
  // gravity-bound sparks, smoking debris arcs, ground dust surge / water column, lingering fires, shake.
  explosion(p, size = 1, sound = true) {
    const s = size, n = Math.min(3, s), rs = Math.sqrt(s), R = Math.random, v = new THREE.Vector3(), q = new THREE.Vector3();
    const g = W.toGeo(p.x, p.z), gi = W.groundInfo(g.lat, g.lon), agl = p.y - gi.h, ground = agl < 5 + 6 * s, water = ground && gi.water;
    const rnd = (m) => v.set(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(m);
    // 1. flash and light
    this.fire.emit(p, v.set(0, 0, 0), 0.14, 26 * s, 46 * s, [1, 1, 0.92, 1], [1, 0.7, 0.4, 0], 0, 0, { spin: 0 });
    const fl = this.flashes.reduce((a, b) => (b.t > a.t ? b : a));
    fl.L.position.copy(p); fl.L.position.y = Math.max(p.y, gi.h + 3); fl.t = 0; fl.peak = 12000 * s * s; fl.dur = 0.5 + 0.35 * rs;
    // 2. pressure shell
    const sh = this.shells.reduce((a, b) => (b.t > a.t ? b : a));
    sh.t = 0; sh.r = 32 * s; sh.dur = 0.28 + 0.12 * rs; sh.m.position.copy(p); sh.m.visible = true;
    // 3. fireball: hot white core rolling to orange then deep red, expanding fast and stalling under drag
    const fb = Math.round((water ? 10 : 22) * n);
    for (let i = 0; i < fb; i++) {
      q.copy(p).add(rnd(R() * 4 * s)); rnd((8 + R() * 26) * s); if (ground) v.y = Math.abs(v.y) * 0.8 + 4 * s;
      this.fire.emit(q, v, 0.7 + R() * 0.9 * rs, 6 * s, (16 + R() * 10) * s, [1, 0.88, 0.6, 0.75], [0.4, 0.06, 0.01, 0], 3.2, 5 * rs,
        { cm: [0.95, 0.38, 0.08, 0.6], km: 0.16, spin: (R() - 0.5) * 1.5 });
    }
    // 4. soot: appears as the fireball cools, starts ember-tinted, billows and drifts up
    const sm = Math.round(18 * n);
    for (let i = 0; i < sm; i++) {
      q.copy(p).add(rnd(R() * 6 * s)); rnd((4 + R() * 10) * s); v.y = Math.abs(v.y) + 2 * s;
      const k = 0.07 + R() * 0.06, life = (5 + R() * 7) * rs;
      this.smoke.emit(q, v, life, 10 * s, (40 + R() * 30) * s, [0.62, 0.3, 0.1, 0], [0.42, 0.4, 0.38, 0], 0.7, 2.6 * rs,
        { cm: [k, k * 0.95, k * 0.9, 0.9], km: 0.12, delay: 0.12 + R() * 0.35 });
    }
    // 5. sparks and embers falling under gravity
    const sp = Math.round(38 * n);
    for (let i = 0; i < sp; i++) {
      rnd((35 + R() * 70) * rs); if (ground) v.y = Math.abs(v.y);
      this.fire.emit(p, v, 0.8 + R() * 1.8, 1.6 * rs, 0.5, [1, 0.9, 0.55, 1], [1, 0.25, 0.05, 0], 0.7, -9.8, { cm: [1, 0.6, 0.2, 1], km: 0.4, spin: 0 });
    }
    // 6. debris chunks trailing smoke
    if (!water) {
      const nd = Math.round(3 + 4 * n);
      for (let i = 0; i < nd; i++) {
        rnd((20 + R() * 40) * rs); v.y = Math.abs(v.y) * 1.4 + 12 * rs;
        this.debris.push({ p: p.clone(), v: v.clone(), t: 0, life: 1.5 + R() * 2.5, s: (0.6 + R() * 0.8) * rs, acc: 0, fire: R() < 0.7 });
      }
    }
    // 7. ground and water interaction
    if (water) {
      for (let i = 0; i < 30 * n; i++) { // white column
        v.set((R() - 0.5) * 12 * rs, (30 + R() * 45) * rs, (R() - 0.5) * 12 * rs); q.set(p.x, gi.h, p.z);
        this.smoke.emit(q, v, 2.2 + R() * 2.5, 3 * s, 14 * s, [0.95, 0.97, 1, 0.95], [1, 1, 1, 0], 0.45, -9.8);
      }
      for (let i = 0; i < 22 * n; i++) { const a = R() * 6.283; v.set(Math.cos(a), 0.15, Math.sin(a)).multiplyScalar((18 + R() * 20) * rs); q.set(p.x, gi.h + 1, p.z);
        this.smoke.emit(q, v, 3 + R() * 2, 4 * s, 18 * s, [0.92, 0.95, 0.98, 0.7], [1, 1, 1, 0], 1.2, 0.5); }
    } else if (ground) {
      for (let i = 0; i < 26 * n; i++) { // radial dust surge hugging the ground
        const a = R() * 6.283; v.set(Math.cos(a), 0.06, Math.sin(a)).multiplyScalar((22 + R() * 26) * rs); q.set(p.x, gi.h + 1.5, p.z);
        this.smoke.emit(q, v, 3 + R() * 3, 4 * s, (16 + R() * 10) * s, [0.48, 0.41, 0.33, 0.75], [0.55, 0.5, 0.44, 0], 1.6, 0.6);
      }
      if (s >= 0.9) this.burners.push({ p: new THREE.Vector3(p.x, gi.h + 0.5, p.z), t: 0, life: 8 + 7 * s, s: Math.min(2.5, s), af: 0, as: 0 });
    }
    // 8. shake, delayed by the speed of sound
    this.shakes.push({ p: p.clone(), s, t: 0 });
    if (sound) this.fx.sound('boom', p, size);
  }
  shakeAt(cam) {
    let k = 0;
    for (const e of this.shakes) {
      const d = cam.distanceTo(e.p), ta = e.t - d / 340;
      if (ta < 0) continue;
      k += e.s * Math.exp(-ta * 3.2) * 70 / (d + 70);
    }
    if (this.nukes) k += this.nukes.shakeAt();
    return Math.min(2.5, k);
  }
  updateBlasts(dt) {
    const R = Math.random, v = new THREE.Vector3(), q = new THREE.Vector3();
    for (const f of this.flashes) { f.t += dt; const u = f.t / f.dur; f.L.intensity = u < 1 ? f.peak * Math.pow(1 - u, 2.2) * (0.85 + R() * 0.3) : 0; }
    for (const s of this.shells) {
      if (!s.m.visible) continue;
      s.t += dt; const u = s.t / s.dur;
      if (u >= 1) { s.m.visible = false; continue; }
      s.m.scale.setScalar(s.r * (0.15 + 0.85 * Math.pow(u, 0.6))); s.m.material.uniforms.uA.value = 0.9 * (1 - u) * (1 - u);
    }
    for (const d of this.debris) {
      d.t += dt; d.v.y -= 9.8 * dt; d.v.multiplyScalar(Math.exp(-0.25 * dt)); d.p.addScaledVector(d.v, dt);
      d.acc += dt;
      while (d.acc > 0.03) {
        d.acc -= 0.03; const fade = 1 - d.t / d.life;
        this.smoke.emit(d.p, v.set((R() - 0.5) * 2, 1, (R() - 0.5) * 2), 2 + R() * 2, 1.4 * d.s, 8 * d.s, [0.25, 0.22, 0.2, 0.55 * fade], [0.45, 0.43, 0.42, 0], 0.8, 1.2);
        if (d.fire && fade > 0.35) this.fire.emit(d.p, v.set(0, 0, 0), 0.25, 2.4 * d.s, 0.8 * d.s, [1, 0.75, 0.35, fade], [0.8, 0.2, 0.03, 0], 1, 0);
      }
      if (d.p.y < W.heightLocal(d.p.x, d.p.z)) d.t = d.life;
    }
    this.debris = this.debris.filter(d => d.t < d.life);
    for (const b of this.burners) {
      b.t += dt; const fade = Math.min(1, (b.life - b.t) / 3);
      b.af += dt * 26 * b.s * fade; b.as += dt * 7 * b.s * fade;
      while (b.af > 1) {
        b.af--; q.set(b.p.x + (R() - 0.5) * 6 * b.s, b.p.y, b.p.z + (R() - 0.5) * 6 * b.s);
        this.fire.emit(q, v.set((R() - 0.5) * 2, 3 + R() * 4, (R() - 0.5) * 2), 0.5 + R() * 0.6, 3 * b.s, 6 * b.s, [1, 0.8, 0.4, 0.9], [0.5, 0.08, 0.01, 0], 1, 6, { cm: [1, 0.45, 0.1, 0.8], km: 0.35 });
      }
      while (b.as > 1) {
        b.as--; q.set(b.p.x + (R() - 0.5) * 4 * b.s, b.p.y + 4 * b.s, b.p.z + (R() - 0.5) * 4 * b.s);
        const k = 0.06 + R() * 0.05;
        this.smoke.emit(q, v.set((R() - 0.5) * 2, 5 + R() * 4, (R() - 0.5) * 2), 10 + R() * 8, 5 * b.s, 38 * b.s, [k, k, k, 0.85], [0.4, 0.39, 0.38, 0], 0.35, 1.2, { cm: [k * 1.2, k * 1.2, k * 1.2, 0.7], km: 0.2 });
      }
    }
    this.burners = this.burners.filter(b => b.t < b.life);
    for (const e of this.shakes) e.t += dt;
    this.shakes = this.shakes.filter(e => e.t < 6);
    // smoke darkens at night instead of glowing grey in the dark
    this.smoke.mat.uniforms.light.value = 0.18 + 0.82 * (W.env.day !== undefined ? W.env.day : 1);
  }
  dust(p, water) {
    const v = new THREE.Vector3();
    for (let i = 0; i < 4; i++) { v.set((Math.random() - 0.5) * 6, 6 + Math.random() * 10, (Math.random() - 0.5) * 6); this.smoke.emit(p, v, 1.5, 2, 9, water ? [0.85, 0.9, 0.95, 0.8] : [0.45, 0.38, 0.3, 0.7], water ? [0.9, 0.95, 1, 0] : [0.5, 0.45, 0.38, 0], 1.5, -6); }
  }
  trail(p, kind, v0) {
    const v = v0 ? v0.clone().multiplyScalar(0.1) : new THREE.Vector3();
    if (kind === 'missile') { this.smoke.emit(p, v, 5, 2, 14, [0.85, 0.85, 0.85, 0.55], [0.9, 0.9, 0.9, 0], 0.6, 0.5); this.fire.emit(p, v, 0.12, 2.5, 1, [1, 0.8, 0.4, 1], [1, 0.4, 0.1, 0], 1); }
    else if (kind === 'contrail') this.smoke.emit(p, v, 26, 3, 30, [1, 1, 1, 0.42], [1, 1, 1, 0], 0.05, 0);
    else if (kind === 'damage') { this.smoke.emit(p, v.set((Math.random() - .5) * 3, 2, (Math.random() - .5) * 3), 6, 3, 24, [0.12, 0.12, 0.12, 0.65], [0.3, 0.3, 0.3, 0], 0.4, 1.5); }
    else if (kind === 'fire') this.fire.emit(p, v.set((Math.random() - .5) * 3, 3, (Math.random() - .5) * 3), 0.5, 3, 8, [1, 0.6, 0.2, 1], [0.5, 0.1, 0, 0], 1, 4);
    else if (kind === 'vapor') this.smoke.emit(p, v, 0.6, 1, 5, [1, 1, 1, 0.35], [1, 1, 1, 0], 2, 0);
    else if (kind === 'tyre') this.smoke.emit(p, v.set(0, 1, 0), 2.5, 1.5, 9, [0.75, 0.75, 0.75, 0.6], [0.8, 0.8, 0.8, 0], 1, 0.5);
    else if (kind === 'exhaust') this.smoke.emit(p, v, 1.2, 1, 5, [0.3, 0.3, 0.3, 0.12], [0.4, 0.4, 0.4, 0], 1, 0);
  }

  // ---- shooting
  fireBullets(origin, dir, baseVel, gun, owner, dt, acc) {
    gun._acc = (gun._acc || 0) + gun.rps * dt;
    let n = 0;
    while (gun._acc >= 1) {
      gun._acc -= 1; n++;
      const d = dir.clone();
      d.x += (Math.random() - 0.5) * gun.spread * 2; d.y += (Math.random() - 0.5) * gun.spread * 2; d.z += (Math.random() - 0.5) * gun.spread * 2;
      if (acc) d.add(acc);
      d.normalize();
      this.bullets.push({ p: origin.clone().addScaledVector(d, 4), v: d.multiplyScalar(gun.vel).add(baseVel), life: 0, owner, dmg: gun.dmg, tr: true });
    }
    return n;
  }
  // A single heavy round (tank gun, naval gun): ballistic, explodes on impact when it carries high explosive.
  fireShell(origin, dir, baseVel, gun, owner) {
    const d = dir.clone(), sp = gun.spread || 0;
    d.x += (Math.random() - 0.5) * sp * 2; d.y += (Math.random() - 0.5) * sp * 2; d.z += (Math.random() - 0.5) * sp * 2; d.normalize();
    this.bullets.push({ p: origin.clone(), v: d.clone().multiplyScalar(gun.vel).add(baseVel), life: 0, owner, dmg: gun.dmg, tr: true, he: gun.he || 0, max: 60, shell: true });
    const s = Math.min(2.5, 0.6 + (gun.he || 0.3));
    this.fire.emit(origin, baseVel, 0.12, 6 * s, 2 * s, [1, 0.9, 0.6, 1], [1, 0.5, 0.1, 0], 0);
    const v = new THREE.Vector3();
    for (let i = 0; i < 8; i++) { v.copy(d).multiplyScalar(4 + Math.random() * 10).add(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3)); this.smoke.emit(origin, v, 2.5 + Math.random() * 2, 1.5 * s, 7 * s, [0.75, 0.73, 0.7, 0.55], [0.8, 0.8, 0.8, 0], 1.2, 0.4); }
    this.fx.sound(owner === 'player' ? 'boom' : 'gunfar', origin, owner === 'player' ? 0.35 * s : 1);
  }
  playerGun(dt) {
    const pl = this.player, w = pl.spec.weapons;
    if (!w || !w.gun || this.ammo.gun <= 0) return false;
    const fwd = new THREE.Vector3(0, 0.015, -1).normalize().applyQuaternion(pl.q);
    const muzzle = new THREE.Vector3(0, 0, pl.model.noseZ + 1).applyQuaternion(pl.q).add(pl.pos);
    const n = this.fireBullets(muzzle, fwd, pl.vel, w.gun, 'player', dt);
    if (!this.fx.infAmmo) this.ammo.gun = Math.max(0, this.ammo.gun - n);
    if (n && Math.random() < 0.5) this.fire.emit(muzzle, pl.vel, 0.05, 2.5, 1, [1, 0.8, 0.4, 1], [1, 0.5, 0.1, 0], 0);
    this.updateStoresMass();
    return n > 0;
  }
  launch(owner, type, from, vel, fwd, target) {
    const spec = MISSILE[type];
    const mesh = storeMesh(type === 'sam' ? 'radar' : type); this.scene.add(mesh);
    const m = { owner, type, spec, p: from.clone(), v: vel.clone().addScaledVector(fwd, 25), t: 0, target, mesh, decoyChecked: new Set(), alive: true };
    this.missiles.push(m);
    this.fx.sound('launch', from, 1);
    return m;
  }
  playerMissile() {
    const pl = this.player, t = this.wpn;
    if (this.ammo[t] <= 0) { this.fx.msg('No ' + MISSILE[t].name + ' missiles'); return; }
    const tgt = this.locked ? this.sel : null;
    if (!tgt && t !== 'ir') { this.fx.msg('No lock'); return; }
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q);
    const st = pl.model.parts.stores.find(s => s.t === t && s.mesh.visible);
    const from = st ? st.mesh.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, -1.5, 0).applyQuaternion(pl.q).add(pl.pos);
    this.launch('player', t, from, pl.vel, fwd, tgt);
    if (!this.fx.infAmmo) { this.ammo[t]--; this.hideStore(t); }
    this.updateStoresMass();
    this.fx.msg((t === 'ir' ? 'FOX-2' : t === 'radar' ? 'FOX-3' : 'RIFLE') + (tgt ? ' — ' + tgt.name : ''));
  }
  playerBomb() {
    if (this.ammo.bomb <= 0) { this.fx.msg('No bombs'); return; }
    const pl = this.player;
    const mesh = storeMesh('bomb'); this.scene.add(mesh);
    const p = new THREE.Vector3(0, -1.6, 0).applyQuaternion(pl.q).add(pl.pos);
    this.bombs.push({ p, v: pl.vel.clone().add(new THREE.Vector3(0, -2, 0)), mesh, owner: 'player' });
    if (!this.fx.infAmmo) { this.ammo.bomb--; this.hideStore('bomb'); }
    this.updateStoresMass();
  }
  // B61 nuclear gravity bomb: a drag chute slows it so the aircraft can get clear; it airbursts 550 m above the ground
  playerNuke() {
    if (!(this.ammo.nuke > 0)) { this.fx.msg(this.player.spec.weapons && this.player.spec.weapons.bombs ? 'No B61 left' : 'This aircraft carries no nuclear weapons'); return; }
    const pl = this.player, gh = W.heightLocal(pl.pos.x, pl.pos.z);
    if (pl.pos.y - gh < 900) { this.fx.msg('Too low to release the B61 — climb above 3,000 ft over the ground', 3); return; }
    const mesh = storeMesh('bomb'); mesh.scale.setScalar(1.25); this.scene.add(mesh);
    const p = new THREE.Vector3(0, -1.8, 0).applyQuaternion(pl.q).add(pl.pos);
    this.bombs.push({ p, v: pl.vel.clone().add(new THREE.Vector3(0, -2, 0)), mesh, owner: 'player', nuke: 170, t: 0 });
    if (!this.fx.infAmmo) this.ammo.nuke--;
    this.fx.msg('B61 released — 170 kt airburst in about 30 s. Turn away and get 15 km clear!', 6);
  }
  dropFlares(pos, vel, owner, n = 2) {
    for (let i = 0; i < n; i++) {
      const v = vel.clone().multiplyScalar(0.85).add(new THREE.Vector3((Math.random() - 0.5) * 30, -15 - Math.random() * 10, (Math.random() - 0.5) * 30));
      this.flares.push({ p: pos.clone(), v, t: 0, owner });
    }
  }
  playerFlares() {
    if (this.ammo.flares <= 0) { this.fx.msg('No flares'); return; }
    this.dropFlares(this.player.pos, this.player.vel, 'player', 2);
    if (!this.fx.infAmmo) this.ammo.flares = Math.max(0, this.ammo.flares - 2);
    this.fx.sound('flare', this.player.pos, 1);
  }
  cycleWeapon() {
    const order = ['ir', 'radar', 'agm'].filter(t => this.ammo[t] > 0);
    if (!order.length) { this.fx.msg('No missiles'); return; }
    const i = order.indexOf(this.wpn); this.wpn = order[(i + 1) % order.length]; this.locked = false; this.lockT = 0;
    this.fx.msg('Selected ' + ({ ir: 'IR missile', radar: 'radar missile', agm: 'air-to-ground missile' })[this.wpn]);
  }
  cycleTarget() { // T: step through contacts in order of angle from where you are looking (hostiles first)
    const pl = this.player, fwd = this.lookDir();
    const list = this.allContacts().map(e => ({ e, a: fwd.angleTo(e.pos.clone().sub(pl.pos)) + (e.hostile ? 0 : 0.5), d: e.pos.distanceTo(pl.pos) })).filter(o => o.d < this.radarRange * 1.2).sort((a, b) => a.a - b.a).slice(0, 12);
    if (!list.length) { this.sel = null; return; }
    const i = list.findIndex(o => o.e === this.sel);
    this.sel = list[(i + 1) % list.length].e; this.locked = false; this.lockT = 0; this.manualT = 6;
  }

  // ---- sensors: everything you can track and shoot. Bandits and mission targets (hostile), and also air traffic,
  // ships, road vehicles and trains (neutral). Each neutral source gets a stable Contact wrapper.
  lookDir() { return (this.look || new THREE.Vector3(0, 0, -1).applyQuaternion(this.player.q)).clone().normalize(); }
  allContacts() { const l = this.enemies.filter(e => e.alive).map(e => (e.hostile = true, e)).concat(this.neutral); return this.sensor ? l.filter(e => this.sensor.includes(e.kind)) : l; }
  refreshContacts() {
    const pl = this.player, seen = new Set(), out = [], R = this.radarRange, sen = this.sensor;
    const get = (src, make) => { let c = this.cmap.get(src); if (!c) { c = make(); this.cmap.set(src, c); } seen.add(src); if (c.alive) out.push(c); return c; };
    if (!sen || sen.includes('air')) for (const t of W.allTraffic()) if (!t.dead && t.pos.distanceTo(pl.pos) < R) get(t, () => new Contact(this, 'air', (t.spec && t.spec.name) || 'Aircraft', t.model ? Math.max(8, t.model.radius * 0.6) : 15, 60,
      c => c.pos.copy(t.pos), c => c.vel.copy(t.vel), c => { t.dead = true; this.explosion(c.pos.clone(), 1.6); }));
    const enemyShips = new Set(this.enemies.map(e => e.ship).filter(Boolean));
    for (const s of W.allShips()) if (!enemyShips.has(s) && Math.hypot(s.g.position.x - pl.pos.x, s.g.position.z - pl.pos.z) < R) get(s, () => new Contact(this, 'ship', (SHIP_NAMES[s.type] || 'Ship'), s.L * 0.45, 40 + s.L * 1.2,
      c => c.pos.set(s.g.position.x, s.g.position.y + s.H * 0.4, s.g.position.z), c => c.vel.set(-Math.sin(s.hdg) * s.sp, 0, -Math.cos(s.hdg) * s.sp), c => { this.explosion(c.pos.clone(), 3); setTimeout(() => W.removeShip(s), 2500); }));
    const gv = W.groundVehicles && (!sen || sen.includes('ground')) ? W.groundVehicles(pl.pos, Math.min(R, 15000)) : [];
    gv.sort((a, b) => Math.hypot(a.wx - pl.pos.x, a.wz - pl.pos.z) - Math.hypot(b.wx - pl.pos.x, b.wz - pl.pos.z));
    for (const v of gv.slice(0, 350)) get(v, () => new Contact(this, 'ground', W.vehicleName(v), v.n ? 12 : 3.5, v.n ? 80 : 12,
      c => c.pos.set(v.wx, v.wy, v.wz), c => c.vel.set(v.vx || 0, 0, v.vz || 0), c => { W.hitVehicle(v, 999); this.explosion(c.pos.clone(), v.n ? 1.6 : 0.9); }));
    for (const [src, c] of this.cmap) if (!seen.has(src) && c !== this.sel) this.cmap.delete(src);
    this.neutral = out;
  }
  // Pick the target you are looking at: the contact closest to the view direction, bandits preferred, with hysteresis.
  autoTarget(dt) {
    const pl = this.player, fwd = this.lookDir();
    this.manualT = Math.max(0, (this.manualT || 0) - dt);
    const score = e => {
      const to = e.pos.clone().sub(pl.pos), d = to.length(), a = fwd.angleTo(to) / D2R;
      if (d > this.radarRange || d < 30) return Infinity;
      const lim = e.hostile ? 70 : 14; if (a > lim) return Infinity;
      return a + (e.hostile ? 0 : 10) + d / 4000;
    };
    if (this.manualT > 0 && this.sel && this.sel.alive) return;
    let best = null, bs = Infinity;
    for (const e of this.allContacts()) { const s = score(e); if (s < bs) { bs = s; best = e; } }
    const cur = this.sel && this.sel.alive ? score(this.sel) : Infinity;
    if (best && best !== this.sel && bs < cur - 4) { this.sel = best; this.lockT = 0; this.locked = false; }
    else if (!best && cur === Infinity && !(this.sel && this.sel.designated)) this.sel = null;
  }
  // U: designate exactly what is under the view centre: the nearest contact within 6°, else that point on the ground.
  designate() {
    const pl = this.player, fwd = this.lookDir();
    let best = null, ba = 6;
    for (const e of this.allContacts()) { const a = fwd.angleTo(e.pos.clone().sub(pl.pos)) / D2R; if (a < ba && e.pos.distanceTo(pl.pos) < this.radarRange) { ba = a; best = e; } }
    if (!best) {
      const p = pl.pos.clone(), step = fwd.clone().multiplyScalar(25);
      for (let i = 0; i < 1200; i++) { p.add(step); if (p.y < W.heightLocal(p.x, p.z)) { p.y = W.heightLocal(p.x, p.z) + 1; best = new Contact(this, 'ground', 'Ground point', 10, 1e9, c => {}, c => c.vel.set(0, 0, 0), () => {}); best.pos.copy(p); best.designated = true; break; } if (p.y < -100) break; }
    }
    if (!best) { this.fx.msg('Nothing to designate'); return; }
    this.sel = best; this.lockT = 0; this.locked = false; this.manualT = 30;
    this.fx.msg('Designated: ' + best.name + ' ' + (best.pos.distanceTo(pl.pos) / 1852).toFixed(1) + ' nm');
  }

  // ---- mission setup
  addEnemy(e) { this.enemies.push(e); if (e.obj) this.scene.add(e.obj); }
  removeEnemy(e) { if (e.obj) this.scene.remove(e.obj); if (e.ship) W.removeShip(e.ship); }
  setupMission(kind, opts, aircraftList) {
    this.mission = kind; this.done = false; this.diff = opts.difficulty;
    const pl = this.player;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q); fwd.y = 0; fwd.normalize();
    if (kind === 'dogfight') {
      const spec = aircraftList.find(a => a.id === opts.enemyType) || aircraftList.find(a => a.id === 'su27');
      for (let i = 0; i < opts.bandits; i++) {
        const d = 14000 + i * 1200, side = (i % 2 ? 1 : -1) * (600 + i * 500);
        const p = pl.pos.clone().addScaledVector(fwd, d).add(new THREE.Vector3(-fwd.z * side, 0, fwd.x * side));
        p.y = Math.max(pl.pos.y, W.heightLocal(p.x, p.z) + 1200) + (Math.random() - 0.5) * 800;
        this.addEnemy(new Bandit(this, spec, p, fwd.clone().negate(), opts.difficulty, i));
      }
      this.fx.msg(`${opts.bandits} bandit${opts.bandits > 1 ? 's' : ''} inbound — ${spec.name}`);
    } else if (kind === 'strike') {
      let c = null;
      for (let k = 0; k < 60 && !c; k++) {
        const ang = (Math.random() - 0.5) * 1.2, d = 9000 + Math.random() * 7000;
        const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
        const x = pl.pos.x + dir.x * d, z = pl.pos.z + dir.z * d, g = W.toGeo(x, z);
        if (W.rawElev(g.lat, g.lon) > 3) c = { x, z, dir };
      }
      if (!c) c = { x: pl.pos.x + fwd.x * 12000, z: pl.pos.z + fwd.z * 12000, dir: fwd };
      const kinds = ['tank', 'tank', 'truck', 'tank', 'truck', 'aaa', 'tank', 'truck'];
      kinds.forEach((k, i) => this.addEnemy(new GroundUnit(this, k, c.x + c.dir.z * i * 28 + (Math.random() - 0.5) * 6, c.z - c.dir.x * i * 28, Math.atan2(c.dir.z, -c.dir.x))));
      const sx = c.x + c.dir.x * 900, sz = c.z + c.dir.z * 900;
      this.addEnemy(new GroundUnit(this, 'sam', sx, sz, 0)); this.addEnemy(new GroundUnit(this, 'sam', sx + 60, sz + 40, 1)); this.addEnemy(new GroundUnit(this, 'radar', sx + 30, sz - 50, 0));
      this.fx.msg('Armour column ' + (Math.hypot(c.x - pl.pos.x, c.z - pl.pos.z) / 1852).toFixed(0) + ' nm ahead. SAM site nearby.');
    } else if (kind === 'naval') {
      let p = W.findWater(pl.pos.x, pl.pos.z, 9000, 30000, 120) || W.findWater(pl.pos.x, pl.pos.z, 25000, 90000, 200);
      if (!p) { this.fx.msg('No open water nearby — try a coastal airport'); return; }
      const hdg = Math.random() * Math.PI * 2;
      const fleet = [['destroyer', 0, 0], ['frigate', 600, 500], ['frigate', -700, 300], ['patrol', 300, -800], ['patrol', -400, -900]];
      for (const [t, ox, oz] of fleet) this.addEnemy(new Warship(this, t, p.x + ox, p.z + oz, hdg));
      this.fx.msg('Surface group ' + (Math.hypot(p.x - pl.pos.x, p.z - pl.pos.z) / 1852).toFixed(0) + ' nm away. Expect SAMs.');
    }
  }

  // ---- per-frame
  update(dt, ctl) {
    const pl = this.player; if (!pl) return;
    const now = performance.now() / 1000;
    // bullets
    let tn = 0;
    const tp = this.tracerPos, tc = this.tracerCol;
    const targets = this.enemies.filter(e => e.alive);
    const hitList = targets.concat(this.neutral.filter(c => c.alive && c.pos.distanceTo(pl.pos) < 4000));
    for (const b of this.bullets) {
      const p0 = b.p.clone();
      b.v.y -= G * dt; b.p.addScaledVector(b.v, dt); b.life += dt;
      if (b.life > (b.max || 3.5)) { b.dead = true; continue; }
      const list = b.owner === 'player' || b.owner === 'ciws' ? (b.owner === 'ciws' ? [] : hitList) : [pl];
      for (const t of list) {
        const tpos = t === pl ? (pl.tgtPos || pl.pos) : t.pos, rad = t === pl ? Math.max(pl.isVehicle ? 2.5 : 4, pl.model.radius * 0.55) : t.radius;
        if (Math.abs(tpos.x - b.p.x) > 400 || Math.abs(tpos.z - b.p.z) > 400) continue;
        if (segDist(p0, b.p, tpos) < rad) {
          b.dead = true;
          if (t === pl) { if (!this.fx.invuln) { pl.hp -= b.dmg * 0.7; pl.killer = pl.isVehicle ? (b.shell ? 'Hit by a shell' : 'Hit by gunfire') : 'Shot down by cannon fire'; } this.fx.sound('hit', pl.pos, 1); this.fire.emit(b.p, pl.vel, 0.2, 3, 1, [1, 0.9, 0.5, 1], [1, 0.4, 0.1, 0], 0); }
          else { t.damage(b.dmg, b.shell ? 'shell' : 'gun'); this.fire.emit(b.p, t.vel || new THREE.Vector3(), 0.25, 4, 1, [1, 0.9, 0.5, 1], [1, 0.4, 0.1, 0], 0); }
          if (b.nuke && this.nukes) this.nukes.detonate(b.p.clone(), b.nuke, 'ground');
          else if (b.he) { this.explosion(b.p.clone(), b.he); this.splash(b.p, 10 * b.he + 4, b.dmg * 0.4, b.owner); }
          break;
        }
      }
      if (!b.dead && b.shell && b.life > 0.05 && W.buildingHit(b.p.x, b.p.y, b.p.z)) { b.dead = true; this.explosion(b.p.clone(), Math.max(0.5, b.he)); }
      if (!b.dead && b.nuke && b.life > 0.3 && (b.p.y < W.heightLocal(b.p.x, b.p.z) + 1 || W.buildingHit(b.p.x, b.p.y, b.p.z)) && this.nukes) { b.dead = true; this.nukes.detonate(b.p.clone(), b.nuke, 'ground'); continue; }
      if (!b.dead && b.p.y < 9000) { const h = W.heightLocal(b.p.x, b.p.z); if (b.p.y < h) { b.dead = true; const gp = new THREE.Vector3(b.p.x, h, b.p.z); if (b.he) { this.explosion(gp, b.he); this.splash(gp, 10 * b.he + 4, b.dmg * 0.4, b.owner); } else this.dust(gp, h <= W.SEA + 0.5); } }
      if (!b.dead && tn < 1600 && b.tr) {
        const t2 = b.p.clone().addScaledVector(b.v, -0.018);
        tp.set([b.p.x, b.p.y, b.p.z, t2.x, t2.y, t2.z], tn * 6);
        const c = b.owner === 'player' ? [1, 0.85, 0.4] : [1, 0.35, 0.2];
        tc.set([c[0], c[1], c[2], c[0] * 0.2, c[1] * 0.2, c[2] * 0.2], tn * 6); tn++;
      }
    }
    this.bullets = this.bullets.filter(b => !b.dead);
    this.tracers.geometry.setDrawRange(0, tn * 2);
    this.tracers.geometry.attributes.position.needsUpdate = this.tracers.geometry.attributes.color.needsUpdate = true;
    // flares
    for (const f of this.flares) { f.t += dt; f.v.y -= 4 * dt; f.v.multiplyScalar(Math.exp(-1.2 * dt)); f.p.addScaledVector(f.v, dt); this.fire.emit(f.p, f.v, 0.35, 7, 2, [1, 0.95, 0.75, 1], [1, 0.5, 0.2, 0], 0.5); if (f.t > 1.5 && Math.random() < 0.5) this.smoke.emit(f.p, new THREE.Vector3(), 3, 2, 8, [0.9, 0.9, 0.9, 0.35], [1, 1, 1, 0], 0.3, 0.5); }
    this.flares = this.flares.filter(f => f.t < 4.5);
    // missiles
    this.mws = 0;
    for (const m of this.missiles) this.updateMissile(m, dt);
    this.missiles = this.missiles.filter(m => { if (!m.alive) this.scene.remove(m.mesh); return m.alive; });
    // bombs
    for (const b of this.bombs) {
      b.v.y -= G * dt; b.v.multiplyScalar(1 - 0.00006 * b.v.length() * dt * 10); b.p.addScaledVector(b.v, dt);
      if (b.nuke) {   // drag chute: horizontal speed bleeds off, descent settles near 45 m/s
        b.t += dt; if (b.t > 2) { b.v.x *= Math.exp(-0.35 * dt); b.v.z *= Math.exp(-0.35 * dt); if (b.v.y < -45) b.v.y += (-45 - b.v.y) * Math.min(1, dt * 1.5); }
        const hh = W.heightLocal(b.p.x, b.p.z), sea = Math.max(hh, W.SEA);
        if (b.p.y - sea < 550 && this.nukes) { b.dead = true; this.scene.remove(b.mesh); this.nukes.detonate(b.p.clone(), b.nuke, 'air'); continue; }
      }
      b.mesh.position.copy(b.p); b.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), b.v.clone().normalize());
      const h = W.heightLocal(b.p.x, b.p.z);
      let hitShip = null;
      for (const e of targets) if (e.ship && b.p.distanceTo(e.pos) < e.radius) hitShip = e;
      if (b.p.y <= h || hitShip) { b.dead = true; this.scene.remove(b.mesh); this.explosion(new THREE.Vector3(b.p.x, Math.max(b.p.y, h), b.p.z), 2.2); this.splash(b.p, 70, 220); }
    }
    this.bombs = this.bombs.filter(b => !b.dead);
    // enemies
    for (const e of this.enemies) if (e.alive || e.dying) e.update(dt, pl, now);
    // targeting / lock
    // sensors: refresh the contact list a few times a second, keep positions current every frame
    this.contactT -= dt;
    if (this.contactT <= 0) { this.contactT = 0.25; if (this.radarOn) this.refreshContacts(); else { this.neutral = []; } }
    for (const c of this.neutral) c.refresh();
    if (this.sel && this.sel.refresh) this.sel.refresh();
    if (this.sel && !this.sel.alive) this.sel = null;
    if (this.radarOn) this.autoTarget(dt);
    this.locked = false;
    if (this.sel) {
      const fwd = pl.isVehicle ? this.lookDir() : new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q), to = this.sel.pos.clone().sub(pl.pos), d = to.length(), ang = this.lockAnyAngle ? 0 : fwd.angleTo(to) / D2R;
      const LR = this.lockRange || {};
      const air = this.sel.kind === 'air';
      // automatic weapon choice: air-to-air for aircraft, air-to-ground for anything on the ground or at sea
      if (this.autoWpn) {
        if (air && this.wpn === 'agm') { const w = this.ammo.radar > 0 && d > 9000 ? 'radar' : this.ammo.ir > 0 ? 'ir' : this.ammo.radar > 0 ? 'radar' : null; if (w) { this.wpn = w; this.lockT = 0; } }
        else if (air && this.wpn === 'ir' && d > 14000 && this.ammo.radar > 0) { this.wpn = 'radar'; this.lockT = 0; }
        else if (air && this.wpn === 'radar' && d < 7000 && this.ammo.ir > 0) { this.wpn = 'ir'; this.lockT = 0; }
        else if (!air && this.wpn !== 'agm' && this.ammo.agm > 0) { this.wpn = 'agm'; this.lockT = 0; }
      }
      const ok = this.wpn === 'ir' ? air && d < (LR.ir || 14000) && ang < 35 : this.wpn === 'radar' ? air && d < (LR.radar || 90000) && ang < 70 : this.wpn === 'agm' ? !air && d < (LR.agm || 28000) && ang < 50 : false;
      if (ok && this.ammo[this.wpn] > 0) { this.lockT += dt; this.locked = this.lockT > (this.wpn === 'radar' ? 0.6 : 0.4); } else this.lockT = Math.max(0, this.lockT - dt * 2);
      this.selDist = d; this.selAng = ang;
    }
    // mission complete
    if (this.mission !== 'free' && !this.done && this.enemies.length && this.enemies.every(e => !e.alive)) {
      this.done = true; this.fx.msg('MISSION COMPLETE — all targets destroyed', 6); this.fx.sound('complete');
    }
    this.updateBlasts(dt);
    this.fire.update(dt); this.smoke.update(dt);
  }
  splash(p, radius, dmg, owner = 'player') {
    if (owner === 'player') {
      for (const e of this.enemies) if (e.alive) { const d = e.pos.distanceTo(p); if (d < radius) e.damage(dmg * (1 - d / radius), 'bomb'); }
      for (const e of this.neutral) if (e.alive) { const d = e.pos.distanceTo(p); if (d < radius + e.radius) e.damage(dmg * (1 - Math.min(1, d / (radius + e.radius))), 'bomb'); }
    }
    const pl = this.player; if (!pl || this.fx.invuln) return;
    const d = (pl.tgtPos || pl.pos).distanceTo(p), r = radius + (pl.isVehicle ? pl.model.radius * 0.4 : 0);
    if (owner !== 'player' && d < r) { pl.hp -= dmg * (1 - d / r); pl.killer = 'Shell blast'; }
    else if (owner === 'player' && d < radius * 0.6) { pl.hp -= 40; pl.killer = 'Caught in own blast'; }
  }
  updateMissile(m, dt) {
    const s = m.spec, pl = this.player;
    m.t += dt;
    const speed = m.v.length(), dir = m.v.clone().divideScalar(Math.max(1, speed));
    const rho = Math.exp(-Math.max(0, m.p.y) / 8500);
    if (m.t < s.burn) m.v.addScaledVector(dir, s.acc * dt);
    m.v.multiplyScalar(1 - (0.00042 * speed * rho * (m.t < s.burn ? 0.4 : 1)) * dt);
    m.v.y -= G * dt * 0.3;
    // target position
    let tgtPos = null, tgtVel = null;
    if (m.decoy) { tgtPos = m.decoy.p; tgtVel = m.decoy.v; if (m.decoy.t > 4.4) m.decoy = null; }
    else if (m.target === pl) { tgtPos = pl.tgtPos || pl.pos; tgtVel = pl.vel; }
    else if (m.target && m.target.alive) { tgtPos = m.target.tgtPos || m.target.pos; tgtVel = m.target.vel || new THREE.Vector3(); }
    if (tgtPos) {
      const r = tgtPos.clone().sub(m.p), R = r.length();
      if (dir.angleTo(r) > s.seeker * D2R * 1.5 && !m.decoy) { m.target = null; }
      else if (m.t > 0.35) {
        const vrel = tgtVel.clone().sub(m.v);
        const Vc = Math.max(200, -r.dot(vrel) / R);
        const Om = new THREE.Vector3().crossVectors(r, vrel).divideScalar(R * R);
        const acc = new THREE.Vector3().crossVectors(Om, r.clone().divideScalar(R)).multiplyScalar(4 * Vc);
        acc.addScaledVector(dir, -acc.dot(dir));
        acc.y += G * 0.3;
        const lim = s.maxG * G * clamp(speed / 500, 0.3, 1.2);
        if (acc.length() > lim) acc.setLength(lim);
        m.v.addScaledVector(acc, dt);
      }
      // flare decoys for IR missiles
      if (m.type === 'ir' || m.type === 'sam') for (const f of this.flares) {
        if (m.decoyChecked.has(f) || f.owner === m.owner) continue;
        const fr = f.p.clone().sub(m.p);
        if (dir.angleTo(fr) < 35 * D2R && fr.length() < 4000) { m.decoyChecked.add(f); if (Math.random() < (m.type === 'ir' ? 0.32 : 0.12)) { m.decoy = f; } }
      }
      // proximity fuse
      const p1 = m.p.clone().addScaledVector(m.v, dt);
      const dmin = segDist(m.p, p1, tgtPos);
      if (dmin < s.fuse && !m.decoy) {
        m.alive = false; this.explosion(tgtPos.clone().lerp(m.p, 0.5), 1.4);
        if (m.target === pl) { if (!this.fx.invuln) { pl.hp -= s.dmg * (0.6 + Math.random() * 0.5); pl.killer = 'Shot down by ' + (m.type === 'sam' ? 'a surface-to-air missile' : 'an air-to-air missile'); } }
        else if (m.target && m.target.damage) m.target.damage(s.dmg * (1 - dmin / s.fuse * 0.4), 'missile');
        if (m.type === 'agm' && m.target !== pl) { this.splash(tgtPos, 35, 110); if (W.blast) W.blast(tgtPos, 25); }
        return;
      }
      if (m.decoy && dmin < 15) { m.alive = false; this.explosion(m.p, 0.6); return; }
      if (m.target === pl && R < 9000) this.mws = Math.max(this.mws, 1 - R / 9000 + 0.1);
    }
    m.p.addScaledVector(m.v, dt);
    m.mesh.position.copy(m.p); m.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), m.v.clone().normalize());
    if (m.t < s.burn + 0.5) this.trail(m.p, 'missile', m.v);
    const h = W.heightLocal(m.p.x, m.p.z);
    if (m.p.y < h) { m.alive = false; this.explosion(new THREE.Vector3(m.p.x, h, m.p.z), 1.2); this.splash(m.p, 30, 150, m.owner); }
    if (m.t > s.life || (m.t > s.burn + 2 && speed < 180)) { m.alive = false; this.explosion(m.p, 0.5, false); }
  }
  shift(dx, dz) {
    const sh = v => { v.x -= dx; v.z -= dz; };
    if (this.nukes) this.nukes.shift(dx, dz);
    for (const b of this.bullets) sh(b.p);
    for (const m of this.missiles) sh(m.p);
    for (const b of this.bombs) sh(b.p);
    if (this.player && this.player.isVehicle) sh(this.player.tgtPos);
    for (const f of this.flares) sh(f.p);
    for (const e of this.enemies) if (e.shift) e.shift(dx, dz);
    for (const d of this.debris) sh(d.p);
    for (const b of this.burners) sh(b.p);
    for (const e of this.shakes) sh(e.p);
    for (const f of this.flashes) sh(f.L.position);
    for (const s of this.shells) sh(s.m.position);
    this.fire.shift(dx, dz); this.smoke.shift(dx, dz);
  }
  setScale(s) { this.fire.mat.uniforms.scale.value = s; this.smoke.mat.uniforms.scale.value = s; }
}
function segDist(a, b, p) {
  const ab = b.clone().sub(a), t = clamp(p.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq()), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}

// ---------------- AI fighter ----------------
export class Bandit {
  constructor(cs, spec, pos, dir, skill, i) {
    this.cs = cs; this.spec = spec; this.kind = 'air'; this.name = spec.name.split(' ').slice(-2).join(' ');
    const m = buildAircraft(spec, { enemy: true }); this.model = m; this.obj = m.root;
    m.parts.gear.visible = false;
    this.pos = pos.clone(); this.f = dir.clone().normalize(); this.speed = 240; this.vel = this.f.clone().multiplyScalar(this.speed);
    this.up = new THREE.Vector3(0, 1, 0); this.hp = 100; this.alive = true; this.radius = Math.max(8, m.radius * 0.6);
    this.skill = skill; this.gmax = [5, 7, 8.5][skill]; this.ammo = { ir: [1, 2, 2][skill], radar: [1, 2, 3][skill], flares: 30 };
    this.mcd = 15 + Math.random() * 10; this.fcd = 0; this.gun = spec.weapons && spec.weapons.gun ? { ...spec.weapons.gun, rps: spec.weapons.gun.rps * 0.6 } : null;
    this.jink = Math.random() * 10; this.i = i; this.smokeT = 0;
  }
  damage(d, src) {
    if (!this.alive) return;
    this.hp -= d;
    if (this.hp <= 0) { this.alive = false; this.dying = 6; this.cs.kills++; this.cs.explosion(this.pos, 1.8); this.cs.fx.msg('Splash one — ' + this.name + ' destroyed'); }
  }
  update(dt, pl, now) {
    const cs = this.cs;
    if (!this.alive) { // falling wreck
      this.dying -= dt; this.vel.y -= G * dt; this.pos.addScaledVector(this.vel, dt); this.obj.position.copy(this.pos);
      this.obj.rotateZ(dt * 2); cs.trail(this.pos, 'damage'); cs.trail(this.pos, 'fire');
      const h = W.heightLocal(this.pos.x, this.pos.z);
      if (this.pos.y < h || this.dying <= 0) { if (this.pos.y < h + 5) cs.explosion(this.pos, 2); this.dying = 0; this.obj.visible = false; }
      return;
    }
    const to = pl.pos.clone().sub(this.pos), d = to.length();
    const tLead = clamp(d / 900, 0, 2.5);
    const lead = pl.pos.clone().addScaledVector(pl.vel, tLead);
    let want = lead.sub(this.pos).normalize();
    // threat reaction
    const threat = cs.missiles.find(m => m.target === this && m.alive && m.p.distanceTo(this.pos) < 6000);
    if (threat) {
      const md = threat.p.clone().sub(this.pos).normalize();
      want = new THREE.Vector3().crossVectors(md, new THREE.Vector3(0, 1, 0)).normalize();
      if (want.dot(this.f) < 0) want.negate();
      want.y = -0.25; want.normalize();
      this.fcd -= dt;
      if (this.fcd <= 0 && this.ammo.flares > 0) { cs.dropFlares(this.pos, this.vel, 'enemy', 2); this.ammo.flares -= 2; this.fcd = 0.6 + Math.random() * 0.6; }
    } else if (this.skill > 0) {
      this.jink += dt;
      const j = Math.sin(this.jink * 0.7 + this.i) * 0.15;
      want.add(new THREE.Vector3(-want.z, 0, want.x).multiplyScalar(j)).normalize();
    }
    // terrain avoidance
    const ahead = this.pos.clone().addScaledVector(this.vel, 6);
    const hA = Math.max(W.heightLocal(this.pos.x, this.pos.z), W.heightLocal(ahead.x, ahead.z));
    if (this.pos.y - hA < 500) { want.y = Math.max(want.y, 0.6); want.normalize(); }
    // turn toward want
    const maxTurn = this.gmax * G / Math.max(this.speed, 80);
    const ang = this.f.angleTo(want);
    const oldF = this.f.clone();
    if (ang > 1e-4) {
      const axis = new THREE.Vector3().crossVectors(this.f, want);
      if (axis.lengthSq() < 1e-9) axis.copy(this.up);
      this.f.applyAxisAngle(axis.normalize(), Math.min(ang, maxTurn * dt)).normalize();
    }
    const lat = this.f.clone().sub(oldF).divideScalar(Math.max(dt, 1e-4)).multiplyScalar(this.speed);
    const upT = lat.add(new THREE.Vector3(0, G, 0)).normalize();
    this.up.lerp(upT, Math.min(1, dt * 4)).normalize();
    const tSpd = (threat ? 300 : d > 3000 ? 280 : 220) + this.skill * 10;
    this.speed += ((tSpd - this.speed) * 0.25 - G * this.f.y * 0.6) * dt;
    this.speed = clamp(this.speed, 110, 420);
    this.vel.copy(this.f).multiplyScalar(this.speed);
    this.pos.addScaledVector(this.vel, dt);
    const back = this.f.clone().negate(), right = new THREE.Vector3().crossVectors(this.up, back).normalize(), up2 = new THREE.Vector3().crossVectors(back, right);
    this.obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up2, back));
    this.obj.position.copy(this.pos);
    for (const ab of this.model.parts.ab) ab.material.opacity = 0.5;
    // weapons
    const off = this.f.angleTo(to) / D2R;
    if (this.gun && d < 1100 && off < 4 + (2 - this.skill)) {
      const aim = pl.pos.clone().addScaledVector(pl.vel, d / this.gun.vel).sub(this.pos).normalize();
      aim.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(0.02 * (3 - this.skill)));
      cs.fireBullets(this.pos.clone().addScaledVector(this.f, 10), aim, this.vel, this.gun, 'enemy', dt);
      if (Math.random() < dt * 4) cs.fx.sound('gunfar', this.pos, 1);
    }
    this.mcd -= dt;
    if (this.mcd <= 0 && off < 20 && d > 1500) {
      if (d < 9000 && this.ammo.ir > 0) { cs.launch('enemy', 'ir', this.pos.clone().addScaledVector(this.up, -2), this.vel, this.f, pl); this.ammo.ir--; this.mcd = 14 + Math.random() * 10; cs.fx.msg('MISSILE LAUNCH!'); }
      else if (d < 30000 && this.ammo.radar > 0) { cs.launch('enemy', 'radar', this.pos.clone().addScaledVector(this.up, -2), this.vel, this.f, pl); this.ammo.radar--; this.mcd = 18 + Math.random() * 10; cs.fx.msg('MISSILE LAUNCH!'); }
    }
    if (this.hp < 60) { this.smokeT += dt; if (this.smokeT > 0.05) { this.smokeT = 0; cs.trail(this.pos.clone().addScaledVector(this.f, -8), 'damage'); } }
    if (this.pos.y < W.heightLocal(this.pos.x, this.pos.z)) { this.damage(999); }
  }
  shift(dx, dz) { this.pos.x -= dx; this.pos.z -= dz; }
}

// ---------------- ground units ----------------
const NAMES = { tank: 'Tank', truck: 'Truck', sam: 'SAM launcher', radar: 'Search radar', aaa: 'AAA gun' };
export class GroundUnit {
  constructor(cs, type, x, z, rot) {
    this.cs = cs; this.type = type; this.kind = 'ground'; this.name = NAMES[type];
    this.obj = buildVehicle(type); this.obj.rotation.y = rot;
    this.pos = new THREE.Vector3(x, W.heightLocal(x, z), z); this.obj.position.copy(this.pos);
    this.vel = new THREE.Vector3(); this.hp = { tank: 120, truck: 40, sam: 70, radar: 60, aaa: 60 }[type]; this.alive = true; this.radius = 7;
    this.cd = 8 + Math.random() * 6;
  }
  damage(d) {
    if (!this.alive) return;
    this.hp -= d;
    if (this.hp <= 0) { this.alive = false; this.dying = 30; this.cs.kills++; this.cs.explosion(this.pos.clone().add(new THREE.Vector3(0, 2, 0)), 1.5); this.obj.scale.y = 0.5; this.cs.fx.msg(this.name + ' destroyed'); }
  }
  update(dt, pl) {
    const cs = this.cs;
    this.pos.y = W.heightLocal(this.pos.x, this.pos.z); this.obj.position.copy(this.pos);
    if (!this.alive) { this.dying -= dt; if (Math.random() < dt * 10) cs.trail(this.pos.clone().add(new THREE.Vector3(0, 3, 0)), 'damage'); if (Math.random() < dt * 5) cs.trail(this.pos.clone().add(new THREE.Vector3(0, 2, 0)), 'fire'); return; }
    const d = pl.pos.distanceTo(this.pos), agl = pl.pos.y - W.heightLocal(pl.pos.x, pl.pos.z);
    this.cd -= dt;
    if (this.type === 'sam' && this.cd <= 0 && d < 15000 && agl > 60 && pl.pos.y < 14000 && !pl.crashed) {
      const radarUp = cs.enemies.some(e => e.type === 'radar' && e.alive);
      if (radarUp || Math.random() < 0.3) {
        cs.launch('enemy', 'sam', this.pos.clone().add(new THREE.Vector3(0, 4, 0)), new THREE.Vector3(0, 30, 0), pl.pos.clone().sub(this.pos).normalize(), pl);
        cs.fx.msg('SAM LAUNCH!'); this.cd = 14 + Math.random() * 8;
      } else this.cd = 5;
    }
    if (this.type === 'aaa' && d < 3200 && agl > 20 && !pl.crashed) {
      const t = d / 900, aim = pl.pos.clone().addScaledVector(pl.vel, t).sub(this.pos).normalize();
      aim.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.05));
      cs.fireBullets(this.pos.clone().add(new THREE.Vector3(0, 3, 0)), aim, new THREE.Vector3(), this.gunSpec || (this.gunSpec = { rps: 8, vel: 900, dmg: 6, spread: 0.01 }), 'enemy', dt);
    }
  }
  shift(dx, dz) { this.pos.x -= dx; this.pos.z -= dz; }
}

// ---------------- warships ----------------
export class Warship {
  constructor(cs, type, x, z, hdg) {
    this.cs = cs; this.kind = 'ship'; this.type = type; this.name = SHIP_NAMES[type] || type;
    this.ship = W.addShip(type, x, z, hdg, { mil: true }); this.ship.sp *= 0.7;
    this.obj = null; this.alive = true; this.hp = { destroyer: 260, frigate: 180, patrol: 60, container: 340, tanker: 320, bulk: 260 }[type] || 150;
    this.armed = type === 'destroyer' || type === 'frigate' || type === 'patrol';
    this.radius = this.ship.L * 0.45; this.cd = 10 + Math.random() * 10; this.vel = new THREE.Vector3();
    this.pos = this.ship.g.position; this.tgtPos = new THREE.Vector3();
  }
  damage(d) {
    if (!this.alive) return;
    this.hp -= d;
    if (this.hp <= 0) { this.alive = false; this.dying = 60; this.cs.kills++; this.cs.explosion(this.pos.clone().add(new THREE.Vector3(0, 10, 0)), 3); this.cs.fx.msg(this.name + ' sunk'); this.ship.sp = 0; }
  }
  update(dt, pl) {
    const cs = this.cs;
    this.vel.set(-Math.sin(this.ship.hdg) * this.ship.sp, 0, -Math.cos(this.ship.hdg) * this.ship.sp);
    if (!this.alive) {
      this.dying -= dt; this.ship.g.position.y -= dt * 0.25; this.ship.g.rotation.z += dt * 0.004;
      if (Math.random() < dt * 8) cs.trail(this.pos.clone().add(new THREE.Vector3(0, 12, 0)), 'damage');
      if (this.dying < 0) { W.removeShip(this.ship); this.dying = 0; }
      return;
    }
    this.tgtPos.copy(this.pos).y += this.ship.H * 0.35;
    const d = pl.pos.distanceTo(this.pos);
    if (pl.isVehicle && cs.navalAI && cs.navalAI(this, dt, pl)) return;
    if (!this.armed) return;
    this.cd -= dt;
    if (this.type !== 'patrol' && this.cd <= 0 && d < 22000 && !pl.crashed) {
      cs.launch('enemy', 'sam', this.pos.clone().add(new THREE.Vector3(0, 12, 0)), new THREE.Vector3(0, 35, 0), pl.pos.clone().sub(this.pos).normalize(), pl);
      cs.fx.msg(pl.isVehicle ? 'ANTI-SHIP MISSILE INBOUND!' : 'SHIP SAM LAUNCH!'); this.cd = (this.type === 'destroyer' ? 12 : 18) + Math.random() * 8 + (pl.isVehicle ? 14 : 0);
    }
    if (d < 2500 && !pl.crashed) {
      const aim = pl.pos.clone().addScaledVector(pl.vel, d / 1000).sub(this.pos).normalize();
      aim.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.04));
      cs.fireBullets(this.pos.clone().add(new THREE.Vector3(0, 10, 0)), aim, new THREE.Vector3(), this.ciws || (this.ciws = { rps: 25, vel: 1100, dmg: 5, spread: 0.008 }), 'enemy', dt);
    }
  }
}
