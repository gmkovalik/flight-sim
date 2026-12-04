// Strategic weapons: nuclear detonations (air, surface and underwater bursts) and Tomahawk cruise missiles.
// A detonation is a blinding flash, a fireball that cools into a rolling toroidal cap on a dust stem (or, under water,
// a spray dome, a hollow water column and a base surge), a shock front that knocks down buildings, trees and anything
// in its way as it passes, and a scorched ground zero. Real proportions (fireball, cloud height, blast radius) scaled by
// yield; the cloud rises in about a minute instead of ten.
import * as THREE from 'three';
import * as W from './world.js';
import * as OSM from './osm.js';

const R = Math.random, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const NCAP = 900, NSTEM = 320, NSURGE = 360, NPUFF = NCAP + NSTEM + NSURGE;

// a soft, lumpy puff (alpha) for the cloud billboards
let _puffTex = null;
function puffTex() {
  if (_puffTex) return _puffTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const a = R() * 6.283, d = R() * 30, px = 64 + Math.cos(a) * d, py = 64 + Math.sin(a) * d, r = 18 + R() * 26;
    const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
  }
  const id = x.getImageData(0, 0, 128, 128), p = id.data;   // fine grain
  for (let i = 0; i < p.length; i += 4) { const e = Math.hypot((i / 4) % 128 - 64, Math.floor(i / 512) - 64) / 64; p[i + 3] = Math.min(255, p[i + 3] * (0.75 + 0.5 * R()) * (1 - sstep(0.75, 1, e))); }
  x.putImageData(id, 0, 0);
  _puffTex = new THREE.CanvasTexture(c); return _puffTex;
}

const PUFF_VS = `
attribute vec4 aP; // kind, a, b, rnd
attribute float aS;
uniform float uT, uH, uCapR, uStemR, uStemTop, uSurgeR, uBase, uWater;
uniform vec3 uC;
varying vec2 vUv; varying float vHeat, vA, vKind; varying vec3 vW;
uniform float uHeat, uStemA, uSurgeA, uCapA;
void main(){
  float k = aP.x, th = aP.y * 6.2832, b = aP.z, r = aP.w;
  vec3 c; float s; float a = 1.0; float heat = 0.0;
  if (k < 0.5) {            // cap: a rolling toroidal vortex, filled in the middle
    float ph = b * 6.2832 + uT * (0.12 + 0.05 * r);
    float Rr = uCapR * (aS < 0.18 ? 0.15 : 0.6), rt = uCapR * (0.34 + 0.22 * r);
    if (uWater > 0.5) { Rr *= 0.8; }
    c = uC + vec3(cos(th) * (Rr + rt * cos(ph)), uH + rt * sin(ph) * 0.72 + uCapR * 0.08, sin(th) * (Rr + rt * cos(ph)));
    s = uCapR * (0.42 + 0.38 * aS); a = uCapA;
    heat = uHeat * clamp(0.55 - 0.45 * sin(ph) - 0.3 * r + (aS < 0.18 ? 0.25 : 0.0), 0.0, 1.0);
  } else if (k < 1.5) {     // stem: dust (or water) drawn up under the cap, wide at the foot
    float y = b;
    float rad = uStemR * (0.35 + 0.65 * r) * (1.0 + 2.6 * pow(1.0 - y, 6.0));
    float tw = th + y * 3.0 + uT * 0.05;
    c = uC + vec3(cos(tw) * rad, uBase + y * (uStemTop - uBase), sin(tw) * rad);
    s = uStemR * (1.1 + 1.2 * aS) * (1.0 + 1.5 * pow(1.0 - y, 4.0)); a = uStemA * smoothstep(1.0, 0.9, y);
    heat = uHeat * 0.5 * y * y;
  } else {                  // base surge / dust skirt along the ground
    float rad = uSurgeR * (0.55 + 0.45 * b);
    c = uC + vec3(cos(th) * rad, uBase + uSurgeR * 0.05 * (0.3 + r), sin(th) * rad);
    s = uSurgeR * (0.12 + 0.12 * aS); a = uSurgeA * (0.5 + 0.5 * b);
  }
  float ang = r * 6.2832 + uT * (r - 0.5) * 0.05; vec2 q = vec2(cos(ang) * position.x - sin(ang) * position.y, sin(ang) * position.x + cos(ang) * position.y);
  vec4 mv = viewMatrix * vec4(c, 1.0); mv.xy += q * s;
  gl_Position = projectionMatrix * mv;
  vUv = uv; vHeat = heat; vA = a; vKind = k; vW = c;
}`;
const PUFF_FS = `
uniform sampler2D uTex; uniform vec3 uLv, uSun, uAmb, uCol, uCol2, uFog, uCam; uniform float uFogD, uAlpha, uDay;
varying vec2 vUv; varying float vHeat, vA, vKind; varying vec3 vW;
void main(){
  vec4 t = texture2D(uTex, vUv); float al = t.a * vA * uAlpha; if (al < 0.01) discard;
  vec2 d = vUv * 2.0 - 1.0; vec3 n = normalize(vec3(d, sqrt(max(0.05, 1.0 - dot(d, d)))));
  float dif = clamp(dot(n, uLv) * 0.6 + 0.45, 0.0, 1.0);
  vec3 base = vKind > 0.5 ? uCol2 : uCol;
  vec3 col = base * (uAmb + uSun * dif);
  vec3 hot = mix(vec3(0.9, 0.25, 0.05), vec3(1.0, 0.85, 0.55), clamp(vHeat * 1.3 - 0.2, 0.0, 1.0));
  col = mix(col, hot * (1.2 + 3.0 * vHeat), clamp(vHeat * 1.4, 0.0, 1.0));
  float fd = length(vW - uCam); col = mix(col, uFog, 1.0 - exp(-fd * fd * uFogD * uFogD));
  gl_FragColor = vec4(col, min(1.0, al * 1.6));
  #include <colorspace_fragment>
}`;
const BALL_FS = `
uniform float uT, uA, uK; varying vec3 vN, vP; uniform vec3 uCam;
float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y), mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main(){
  vec3 p = vN * 3.0 + vec3(0.0, -uT * 0.6, 0.0);
  float f = n3(p) * 0.5 + n3(p * 2.1) * 0.3 + n3(p * 4.3) * 0.2;
  float rim = pow(1.0 - abs(dot(normalize(vP - uCam), vN)), 1.5);
  vec3 c = mix(vec3(1.0, 0.97, 0.9), vec3(1.0, 0.55, 0.12), clamp(uK + f * 0.5 - 0.2, 0.0, 1.0));
  c = mix(c, vec3(0.45, 0.08, 0.02), clamp(uK * 1.2 - 0.4 + rim * 0.5 * uK, 0.0, 1.0));
  gl_FragColor = vec4(c * (3.0 - 2.0 * uK) * (0.8 + 0.4 * f), uA);
}`;
const BALL_VS = `varying vec3 vN, vP; void main(){ vN = normalize(position); vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

class Detonation {
  constructor(sys, p, kt, mode) {
    this.sys = sys; this.p = p.clone(); this.kt = kt; this.mode = mode; this.t = 0; this.done = false;
    const water = mode === 'water';
    const gi = (() => { const g = W.toGeo(p.x, p.z); return W.groundInfo(g.lat, g.lon); })();
    this.ground = water ? W.SEA : Math.max(gi.h, W.SEA);
    this.Rf = 66 * Math.pow(kt, 0.4) * (water ? 0.6 : 1);                 // fireball
    this.R5 = 1000 * Math.cbrt(kt) * (mode === 'air' ? 0.85 : 0.7);       // 5 psi: most buildings down
    this.H = water ? Math.min(3500, 1400 + 600 * Math.cbrt(kt)) : 2400 * Math.pow(kt, 0.35);   // cloud top
    this.Rc = this.H * (water ? 0.32 : 0.34);
    this.h0 = mode === 'air' ? p.y : this.ground + this.Rf * 0.4;
    this.shockR = 0; this.playerHit = false; this.hitSet = new Set();
    // cloud billboards
    const g = new THREE.InstancedBufferGeometry(); g.copy(new THREE.PlaneGeometry(1, 1)); g.instanceCount = NPUFF;
    const P = new Float32Array(NPUFF * 4), S = new Float32Array(NPUFF);
    for (let i = 0; i < NPUFF; i++) { const k = i < NCAP ? 0 : i < NCAP + NSTEM ? 1 : 2; P.set([k, R(), k === 1 ? Math.pow(R(), 0.8) : R(), R()], i * 4); S[i] = R(); }
    g.setAttribute('aP', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('aS', new THREE.InstancedBufferAttribute(S, 1));
    const dust = water ? new THREE.Color('#e9eef1') : new THREE.Color('#8f7f6c'), capC = water ? new THREE.Color('#f1f3f4') : new THREE.Color('#d2c4b2');
    this.u = {
      uT: { value: 0 }, uH: { value: 0 }, uCapR: { value: 1 }, uStemR: { value: 1 }, uStemTop: { value: 0 }, uSurgeR: { value: 1 }, uBase: { value: this.ground }, uWater: { value: water ? 1 : 0 },
      uC: { value: new THREE.Vector3(p.x, 0, p.z) }, uHeat: { value: 1 }, uStemA: { value: 0 }, uSurgeA: { value: 0 }, uCapA: { value: 0 },
      uTex: { value: puffTex() }, uLv: { value: new THREE.Vector3() }, uSun: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uCol: { value: capC }, uCol2: { value: dust },
      uFog: { value: new THREE.Color() }, uFogD: { value: 0 }, uCam: { value: new THREE.Vector3() }, uAlpha: { value: 1 }, uDay: { value: 1 },
    };
    this.cloud = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false }));
    this.cloud.frustumCulled = false; this.cloud.renderOrder = 6; sys.scene.add(this.cloud);
    // fireball
    this.bu = { uT: { value: 0 }, uA: { value: 1 }, uK: { value: 0 }, uCam: { value: new THREE.Vector3() } };
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({ uniforms: this.bu, vertexShader: BALL_VS, fragmentShader: BALL_FS, transparent: true, depthWrite: false, toneMapped: false }));
    this.ball.position.set(p.x, this.h0, p.z); this.ball.renderOrder = 7; this.ball.frustumCulled = false; sys.scene.add(this.ball);
    // condensation (Wilson) cloud for air and water bursts: a translucent shell riding the shock for a few seconds
    this.wil = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.62), new THREE.MeshBasicMaterial({ color: '#f4f6f8', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.wil.position.set(p.x, water ? W.SEA : this.h0, p.z); this.wil.frustumCulled = false; sys.scene.add(this.wil);
    this.light = sys.light;   // one light for all detonations, always in the scene (adding lights recompiles every shader)
    // scorched ground zero
    if (!water) this.scorch = makeScorch(p, this.R5 * 0.85, sys.scene);
    // the area stays flattened when its building tiles load again
    if (!water) { const gg = W.toGeo(p.x, p.z); OSM.raze(gg.lat, gg.lon, this.R5); }
  }
  update(dt, cam, cs) {
    const t = (this.t += dt), u = this.u, water = this.mode === 'water', Rf = this.Rf;
    // fireball: grows in under a second, glows white, then orange and red, and rises as it fades into the cap
    const rb = Rf * Math.min(1, Math.pow(t / 0.7, 0.4)) * (water ? 0.7 : 1);
    const rise = (this.H - this.h0) * (1 - Math.exp(-t / 26)) * sstep(0, 6, t + 2) + this.h0;
    this.ball.scale.setScalar(rb); this.ball.position.y = water ? W.SEA + rb * 0.3 : Math.max(this.h0, rise - this.Rc * 0.1 * sstep(3, 12, t));
    this.bu.uT.value = t; this.bu.uK.value = sstep(0.2, 9, t); this.bu.uA.value = (water ? 0.6 : 1) * (1 - sstep(4, 12, t)); this.bu.uCam.value.copy(cam.position); this.ball.visible = t < 12;
    // cap, stem and surge
    u.uT.value = t; u.uH.value = water ? Math.max(rise * 0.85, W.SEA + 80 * t) : rise;
    u.uCapR.value = Rf * 0.85 + (this.Rc - Rf * 0.85) * (1 - Math.exp(-t / 28));
    u.uCapA.value = sstep(2, 7, t) * (water ? 0.9 : 1);
    u.uStemR.value = water ? Rf * 0.9 + this.Rc * 0.25 * sstep(0, 20, t) : Rf * 0.22 + this.Rc * 0.12 * (1 - Math.exp(-t / 30));
    u.uStemTop.value = u.uH.value - u.uCapR.value * 0.25;
    u.uStemA.value = (this.mode === 'air' ? 0.75 * sstep(this.h0 > this.ground + Rf * 2.5 ? 8 : 2, 22, t) : sstep(1, 8, t)) * (water ? 1 : 0.95);
    u.uSurgeR.value = water ? this.R5 * 1.2 * (1 - Math.exp(-t / 22)) : Math.min(this.shockR, this.R5 * 1.25);
    u.uSurgeA.value = sstep(water ? 4 : 1, water ? 12 : 4, t) * (1 - sstep(90, 160, t)) * (this.mode === 'air' && this.h0 > this.ground + this.R5 ? 0.3 : 0.85);
    u.uHeat.value = Math.exp(-t / 14) * (water ? 0.2 : 1);
    u.uAlpha.value = 1 - sstep(210, 300, t);
    // lighting the cloud: sun direction in view space, ambient from the sky
    const day = W.env.day, sd = W.env.sunDir;
    u.uLv.value.copy(sd).transformDirection(cam.matrixWorldInverse);
    u.uSun.value.setRGB(1, 0.95, 0.85).multiplyScalar(0.25 + 0.95 * day); u.uAmb.value.copy(W.env.horizon).multiplyScalar(0.55).addScalar(0.06 * day + 0.02);
    const sf = this.sys.scene.fog; u.uFog.value.copy(sf ? sf.color : W.env.horizon); u.uFogD.value = sf && sf.density ? sf.density * 0.35 : 0; u.uCam.value.copy(cam.position);
    // condensation shell
    const wa = this.mode !== 'air' && !water ? 0 : sstep(0.6, 1.4, t) * (1 - sstep(2.5, 6, t)) * 0.55;
    this.wil.material.opacity = wa; this.wil.visible = wa > 0.01; this.wil.scale.set(1, water ? 0.55 : 1, 1).multiplyScalar(Rf * 1.4 + 340 * t);
    // light: blinding flash, then the glow of the fireball
    this.light.intensity = (4e10 * Math.exp(-t / 0.35) + 3e8 * Math.exp(-t / 6)) * (water ? 0.15 : 1) * Math.pow(Math.min(this.kt, 500) / 150, 0.6); this.light.position.copy(this.ball.position);
    if (this.scorch) this.scorch.material.uniforms.uT.value = t;
    // shock front: fast at first, then the speed of sound
    const r0 = this.shockR; this.shockR = 340 * t + Rf * 2.2 * (1 - Math.exp(-t / 0.6));
    const rmax = this.R5 * 1.35;
    if (!water && r0 < rmax) OSM.nukeBlast(new THREE.Vector3(this.p.x, this.ground, this.p.z), r0, Math.min(this.shockR, rmax));
    if (cs && r0 < this.R5 * 2.5) this.hitContacts(cs, r0, this.shockR);
    if (t > 310) this.dispose();
  }
  hitContacts(cs, r0, r1) {
    const c = this.p, k = this.mode === 'water' ? 0.5 : 1;
    const dist = e => Math.hypot(e.pos.x - c.x, e.pos.z - c.z, this.mode === 'water' ? 0 : (e.pos.y - this.h0) * 0.6);
    for (const e of cs.enemies.concat(cs.neutral)) {
      if (!e.alive || this.hitSet.has(e)) continue; const d = dist(e);
      if (d < r1) { this.hitSet.add(e); if (d < this.R5 * 1.3 * k) e.damage(d < this.R5 * k ? 1e6 : 400, 'nuclear'); }
    }
    const pl = cs.player;
    if (pl && !this.playerHit && !pl.crashed) {
      const d = this.mode === 'water' ? Math.hypot(pl.pos.x - c.x, pl.pos.z - c.z, (pl.pos.y - c.y) * 0.5) : dist(pl);
      if (d < r1) {
        this.playerHit = true; this.sys.shock(d, this);
        if (!cs.fx.invuln) {
          const rk = this.R5 * (pl.isVehicle ? (pl.cls === 'tank' ? 0.55 : pl.cls === 'sub' ? 0.6 : 0.8) : 0.9);
          if (d < rk) { pl.hp = -1000; pl.killer = 'Nuclear blast'; if (pl.doCrash) pl.doCrash('Nuclear blast'); }
          else if (d < rk * 2) { pl.hp -= 70 * (1 - (d - rk) / rk); pl.killer = 'Nuclear blast'; cs.fx.msg('Blast wave!', 2); }
        }
      }
    }
  }
  shift(dx, dz) {
    this.p.x -= dx; this.p.z -= dz; this.u.uC.value.x -= dx; this.u.uC.value.z -= dz;
    for (const o of [this.ball, this.wil, this.scorch]) if (o) { o.position.x -= dx; o.position.z -= dz; }
  }
  dispose() {
    this.done = true; const sc = this.sys.scene; this.light.intensity = 0;
    for (const o of [this.cloud, this.ball, this.wil, this.scorch]) if (o) { sc.remove(o); if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }
  }
}
function makeScorch(p, Rb, scene) {
  const NR = 40, NS = 72, pos = [], uv = [], idx = [];
  for (let i = 0; i <= NR; i++) for (let j = 0; j <= NS; j++) {
    const r = Rb * 1.25 * Math.pow(i / NR, 1.3), a = j / NS * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    pos.push(Math.cos(a) * r, W.heightLocal(x, z) + 2.5 + r * 0.0006, Math.sin(a) * r); uv.push(r / Rb, j / NS);
  }
  for (let i = 0; i < NR; i++) for (let j = 0; j < NS; j++) { const a = i * (NS + 1) + j, b = a + NS + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { uT: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vL; void main(){ vUv = uv; vL = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uT; varying vec2 vUv; varying vec3 vL;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){ float r = vUv.x, n = n2(vL.xz * 0.02) * 0.6 + n2(vL.xz * 0.11) * 0.4;
        float a = (1.0 - smoothstep(0.55 + 0.3 * n, 1.2, r)) * 0.88;
        vec3 c = mix(vec3(0.05, 0.04, 0.035), vec3(0.22, 0.17, 0.12), smoothstep(0.2, 1.0, r + n * 0.3));
        float ember = step(0.86, n2(vL.xz * 0.35)) * exp(-uT / 40.0) * (1.0 - smoothstep(0.3, 0.9, r));
        c += vec3(1.0, 0.35, 0.05) * ember * 2.0;
        gl_FragColor = vec4(c, a * smoothstep(0.0, 1.5, uT)); }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.position.set(p.x, 0, p.z); mesh.renderOrder = 1; scene.add(mesh); return mesh;
}

// ---------------- Tomahawk cruise missiles ----------------
let _tlamGeo = null;
function tlamMesh(nuclear) {
  if (!_tlamGeo) {
    const parts = [];
    const body = new THREE.CylinderGeometry(0.26, 0.26, 5.2, 14); body.rotateX(Math.PI / 2); parts.push(body);
    const nose = new THREE.SphereGeometry(0.26, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2); nose.rotateX(-Math.PI / 2); nose.translate(0, 0, -2.6); parts.push(nose);
    const w = new THREE.BoxGeometry(2.65, 0.04, 0.32); w.translate(0, -0.1, 0.1); parts.push(w);
    for (const a of [0, 1, 2, 3]) { const f = new THREE.BoxGeometry(0.03, 0.42, 0.34); f.translate(0, 0.42, 2.35); f.rotateZ(a * Math.PI / 2 + Math.PI / 4); parts.push(f); }
    const inl = new THREE.BoxGeometry(0.22, 0.12, 0.6); inl.translate(0, -0.3, 1.2); parts.push(inl);
    _tlamGeo = parts.map(g => g.index ? g.toNonIndexed() : g);
  }
  const grp = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: nuclear ? '#d8d8d2' : '#c9ccce', roughness: 0.45, metalness: 0.4 });
  for (const g of _tlamGeo) grp.add(new THREE.Mesh(g, m));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.265, 0.25, 14).rotateX(Math.PI / 2).translate(0, 0, -1.6), new THREE.MeshStandardMaterial({ color: nuclear ? '#c22' : '#d9a21c' })); grp.add(band);
  return grp;
}
class Cruise {
  constructor(sys, from, hdg, target, o) {
    this.sys = sys; this.p = from.clone(); this.v = new THREE.Vector3(0, 40, 0); this.target = target; this.o = o; this.t = 0; this.alive = true; this.dist = 0;
    this.hdg = hdg; this.mesh = tlamMesh(o.nuclear); sys.scene.add(this.mesh);
  }
  tgt() { const t = this.target; return t.alive === false ? null : (t.tgtPos || t.pos || t); }
  update(dt, cs) {
    const t = (this.t += dt), tp = this.tgt() || this.last; if (!tp) { this.end(cs); return; } this.last = tp.clone ? tp.clone() : tp;
    const dx = tp.x - this.p.x, dz = tp.z - this.p.z, dh = Math.hypot(dx, dz);
    const want = Math.atan2(dx, -dz); let da = ((want - this.hdg + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    if (t > 3) this.hdg += clamp(da, -0.25 * dt, 0.25 * dt);
    const sp = t < 3 ? 40 + t * 40 : Math.min(245, 160 + (t - 3) * 25);
    // terrain following: look ahead and hold 50 m over land, 25 m over the sea; pop up for the terminal dive or the airburst
    const fx = Math.sin(this.hdg), fz = -Math.cos(this.hdg);
    let gmax = W.SEA; for (const k of [0, 200, 500, 900]) gmax = Math.max(gmax, W.heightLocal(this.p.x + fx * k, this.p.z + fz * k));
    let alt = gmax + (gmax > W.SEA + 2 ? 50 : 25);
    if (this.o.nuclear && dh < 4000) alt = Math.max(alt, W.heightLocal(tp.x, tp.z) + 520);
    else if (!this.o.nuclear && dh < 1500) alt = dh < 600 ? tp.y : alt + 250;
    const vy = t < 3 ? 40 : clamp((alt - this.p.y) * 0.9, -60, 45);
    this.v.set(fx * (t < 3 ? 8 : sp), vy, fz * (t < 3 ? 8 : sp));
    const y0 = this.p.y; this.p.addScaledVector(this.v, dt); this.dist += sp * dt;
    if (y0 < W.SEA && this.p.y >= W.SEA) for (let i = 0; i < 24; i++) cs.smoke.emit(new THREE.Vector3(this.p.x, W.SEA + 0.5, this.p.z), new THREE.Vector3((R() - 0.5) * 8, 8 + R() * 20, (R() - 0.5) * 8), 2 + R() * 1.5, 2, 9, [0.95, 0.97, 1, 0.9], [1, 1, 1, 0], 0.5, -9.8);   // the capsule broaches
    this.mesh.position.copy(this.p); this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), this.v.clone().normalize());
    const back = this.p.clone().addScaledVector(this.v.clone().normalize(), -3);
    if (t < 3.5) { cs.fire.emit(back, this.v.clone().multiplyScalar(-0.3), 0.15, 2.2, 0.8, [1, 0.85, 0.5, 1], [1, 0.4, 0.1, 0], 0); cs.smoke.emit(back, new THREE.Vector3(), 6, 2.5, 14, [0.92, 0.92, 0.92, 0.75], [1, 1, 1, 0], 0.3, 0.3); }
    else if (R() < dt * 10) cs.smoke.emit(back, new THREE.Vector3(), 0.8, 0.4, 2, [0.6, 0.6, 0.6, 0.15], [0.7, 0.7, 0.7, 0], 0.5, 0);
    // arrival
    if (this.o.nuclear ? dh < 260 : (dh < 25 && Math.abs(this.p.y - tp.y) < 25) || this.p.y < W.heightLocal(this.p.x, this.p.z) + 1) {
      if (this.o.nuclear) { this.sys.detonate(this.p.clone(), this.o.kt, 'air'); cs.fx.msg('Detonation', 3); }
      else { cs.explosion(this.p.clone(), 2.6); cs.splash(this.p, 70, 500); OSM.blast(this.p, 30); cs.fx.msg('Tomahawk impact', 2.5); }
      this.end(cs); return;
    }
    if (this.dist > 1600000) this.end(cs);
  }
  end() { this.alive = false; this.sys.scene.remove(this.mesh); }
}

// ---------------- the system ----------------
export class Strike {
  constructor(scene) {
    this.scene = scene; this.dets = []; this.cruise = []; this.flash = 0; this.shakes = [];
    this.light = new THREE.PointLight(0xfff0d8, 0, 0, 2); scene.add(this.light);
    const d = document.createElement('div'); d.id = 'nukeflash';
    d.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:40;opacity:0;background:radial-gradient(circle at 50% 45%, #fff 0%, #fffbe8 55%, #ffe9b8 100%)';
    document.body.appendChild(d); this.flashEl = d;
  }
  detonate(p, kt, mode) {
    const d = new Detonation(this, p, kt, mode); this.dets.push(d); return d;
  }
  launchCruise(from, hdg, target, o) { const c = new Cruise(this, from, hdg, target, o); this.cruise.push(c); return c; }
  shock(dist, det) { this.shakes.push({ t: 0, k: clamp(det.R5 * 2.2 / Math.max(dist, 1), 0.15, 2.2) }); if (this.sound) this.sound('boom', null,Math.min(8, 3 + det.kt / 40)); }
  shakeAt() { let k = 0; for (const s of this.shakes) k += s.k * Math.exp(-s.t * 0.9) * (1 + 0.5 * Math.sin(s.t * 23)); return k; }
  update(dt, cam, cs) {
    let fl = 0;
    for (const d of this.dets) {
      d.update(dt, cam, cs);
      const dist = cam.position.distanceTo(d.ball.position);
      fl += (Math.exp(-d.t / 0.18) + 0.35 * Math.exp(-d.t / 1.6)) * (d.mode === 'water' ? 0.25 : 1) / (1 + (dist / (d.R5 * 6)) ** 2);
    }
    this.dets = this.dets.filter(d => !d.done);
    for (const c of this.cruise) if (c.alive) c.update(dt, cs); this.cruise = this.cruise.filter(c => c.alive);
    for (const s of this.shakes) s.t += dt; this.shakes = this.shakes.filter(s => s.t < 8);
    this.flash = Math.min(1, fl); this.flashEl.style.opacity = this.flash > 0.004 ? this.flash.toFixed(3) : '0';
  }
  shift(dx, dz) { for (const d of this.dets) d.shift(dx, dz); for (const c of this.cruise) { c.p.x -= dx; c.p.z -= dz; if (c.last) { c.last.x -= dx; c.last.z -= dz; } if (c.target && c.target.isVector3) { c.target.x -= dx; c.target.z -= dz; } } }
  reset() { for (const d of this.dets) d.dispose(); for (const c of this.cruise) c.end(); this.dets = []; this.cruise = []; this.shakes = []; this.flash = 0; this.flashEl.style.opacity = '0'; }
  get active() { return this.dets.length > 0; }
}
