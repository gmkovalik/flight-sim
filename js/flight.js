// Six-degree-of-freedom flight dynamics. Body axes: +X right, +Y up, -Z forward.
// Body angular velocity w = (q pitch-up, -r, -p).  Aero moments: L roll(right +), M pitch(up +), N yaw(right +).
import * as THREE from 'three';

export const G = 9.80665;
const D2R = Math.PI / 180, KT = 0.514444, FT = 0.3048;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function atmos(h) {
  h = Math.max(-500, h);
  const T = Math.max(216.65, 288.15 - 0.0065 * h);
  const p = h < 11000 ? 101325 * Math.pow(T / 288.15, 5.2559) : 22632 * Math.exp(-(h - 11000) / 6341.6);
  return { T, p, rho: p / (287.05 * T), a: Math.sqrt(1.4 * 287.05 * T) };
}
const RHO0 = 1.225;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Zf = new THREE.Vector3(0, 0, -1);

export class Plane {
  constructor(spec, model, opt) {
    const s = spec, a = s.aero, c = s.ctrl;
    this.spec = spec; this.model = model; this.opt = opt;
    this.S = s.S; this.b = s.span; this.c = s.S / s.span; this.L = s.len;
    const AR = this.b * this.b / this.S, sw = s.geo.wing.sweep * D2R * 0.8;
    this.CLa = 2 * Math.PI * AR / (2 + Math.sqrt(AR * AR * (1 + Math.tan(sw) ** 2) + 4));
    this.alphaS = (a.clmax - a.cl0) / this.CLa;
    this.k = 1 / (Math.PI * a.e * AR);
    this.Cma = c.cma; this.Cmq = c.cmq;
    this.Cmde = Math.abs(c.cma) * this.alphaS * 1.6 + 0.3;
    this.Cm0 = 0.03;
    this.Clp = -0.5; this.Clb = -0.09; this.Clr = 0.06;
    this.Clda = c.roll * D2R * this.b / (2 * c.vref) * 0.5 * 1.15;
    this.Cnb = 0.12; this.Cnr = -0.16; this.Cndr = 0.075 * c.yaw; this.Cnda = -0.01; this.Cyb = -0.8; this.Cydr = 0.15;
    this.fbw = !!c.fbw; this.glim = c.glim; this.gneg = c.gneg || -1;
    this.aoaLim = (c.aoaLim || this.alphaS / D2R * 0.92) * D2R;
    this.fuel = s.fuel * opt.fuelFrac; this.payload = s.payloadMax * opt.payFrac;
    this.storesMass = 0;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.w = new THREE.Vector3();
    this.thr = 0; this.n1 = 0.22; this.abPos = 0; this.flapIdx = 0; this.flapPos = 0; this.gearDown = true; this.gearPos = 1;
    this.brake = 0; this.parking = false; this.spoiler = 0; this.spoilerPos = 0; this.trim = 0; this.reverser = false;
    this.de = 0; this.da = 0; this.dr = 0; this.lawI = 0; this.holdBank = 0; this.holding = false;
    this.hp = 100; this.crashed = false; this.crashCause = ''; this.onGround = false; this.wow = 0; this.damageEng = 1;
    this.heading = 0; this.track = 0; this.bank = 0; this.pitch = 0; this.gamma = 0; this.nzAero = 1; this.agl = 0; this.thrust = 0; this.ff = 0;
    this.gust = new THREE.Vector3(); this.nz = 1; this.alpha = 0; this.beta = 0; this.V = 0; this.mach = 0; this.ias = 0;
    this.stall = 0; this.overG = 0; this.overspeed = 0; this.propSpin = 0; this.propAngle = 0; this.lastTouch = 0; this.touchV = 0;
    this.ap = { on: false, at: false, hdg: 0, alt: 0, spd: 0, ti: 0 };
    this.events = [];
  }
  get mass() { return this.spec.empty + this.fuel + this.payload + this.storesMass; }
  get gearH() { return this.spec.geo.gear.h; }

  setFlightState(pos, hdgDeg, speed, onGround) {
    this.pos.copy(pos); this.heading = this.track = hdgDeg;
    const yaw = -hdgDeg * D2R;
    let pitch = 0;
    if (onGround && this.spec.geo.gear.type === 'tail') { const g = this.spec.geo.gear; pitch = Math.atan2(g.h - g.tailH, g.tailZ - g.mainZ); }
    this.q.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    const fwd = Zf.clone().applyQuaternion(this.q);
    this.vel.copy(fwd).multiplyScalar(speed);
    this.w.set(0, 0, 0);
    if (!onGround && speed > 0) {
      const rho = atmos(pos.y).rho, qb = 0.5 * rho * speed * speed;
      const CL = this.mass * G / (qb * this.S) - this.flapPos * this.spec.aero.flapCL;
      const alpha = clamp((CL - this.spec.aero.cl0) / this.CLa, -0.1, this.alphaS * 0.8);
      this.q.setFromEuler(new THREE.Euler(alpha, yaw, 0, 'YXZ'));
      this.vel.copy(fwd).multiplyScalar(speed);
      this.trim = clamp(-(this.Cm0 + this.Cma * alpha) / this.Cmde, -1, 1);
      this.lawI = this.trim; this.de = this.trim;
      this.gearDown = false; this.gearPos = 0;
    }
  }

  // ---- control law: pitch by load factor / rate, roll by rate with bank hold ----
  law(st, nzCmd, pCmd, yawIn, dt, assist) {
    const V = Math.max(st.V, 20), qb = st.qbar;
    const rq = qb * this.S * this.CLa * (this.Cmde / Math.abs(this.Cma)) / (this.mass * V);
    const Kq = Math.max(0.05, rq);
    const gam = st.gamma, phi = st.bank;
    let qCmd = G * (nzCmd - Math.cos(gam) * Math.cos(phi)) / V;
    const aMax = assist === 'simple' && !this.fbw ? this.alphaS * 0.88 : this.aoaLim;
    if (st.alpha > aMax - 0.05) qCmd = Math.min(qCmd, (aMax - st.alpha) * 3);
    if (st.alpha < -0.12) qCmd = Math.max(qCmd, (-0.12 - st.alpha) * 3);
    const qe = qCmd - st.q;
    this.lawI = clamp(this.lawI + qe * 2.2 / Kq * dt, -1, 1);
    const de = clamp(this.lawI + qe * 1.4 / Kq, -1, 1);
    const pss = Math.max(0.05, this.Clda / Math.abs(this.Clp) * 2 * V / this.b);
    const da = clamp(pCmd / pss + (pCmd - st.p) * 0.6 / pss, -1, 1);
    const rCmd = G * Math.sin(phi) * Math.cos(gam) / V;
    const dr = clamp(yawIn + st.beta * 5 + (rCmd - st.r) * 0.8, -1, 1);
    return { de, da, dr };
  }

  step(dt, inp, env) {
    if (this.crashed) return;
    const s = this.spec, a = s.aero, eg = s.eng, m = this.mass;
    const Ib = new THREE.Vector3(m * (0.34 * this.L / 2) ** 2, m * ((0.3 * this.b / 2) ** 2 + (0.34 * this.L / 2) ** 2) * 0.85, m * (0.3 * this.b / 2) ** 2);
    // --- lagged systems
    const nF = a.flaps.length - 1, flapT = nF > 0 ? this.flapIdx / nF : 0;
    this.flapPos += clamp(flapT - this.flapPos, -dt * 0.12, dt * 0.12);
    const gT = this.gearDown ? 1 : 0;
    if (!s.geo.gear.retract) this.gearDown = true;
    if (!(this.wow && !this.gearDown)) this.gearPos += clamp(gT - this.gearPos, -dt / 6, dt / 6);
    this.spoilerPos += clamp(this.spoiler - this.spoilerPos, -dt, dt);
    // --- engines
    const thr = clamp(this.thr, 0, eg.ab ? 1.15 : 1);
    const idle = eg.type === 'piston' ? 0.25 : 0.22;
    const tgt = this.fuel > 0 && this.damageEng > 0 && !this.engOff ? idle + (1 - idle) * Math.min(thr, 1) : 0;
    const spool = eg.spool || 1.2;
    this.n1 += (tgt - this.n1) * Math.min(1, dt / (tgt > this.n1 ? spool : spool * 0.7));
    this.abPos += clamp((eg.ab && thr > 1.005 && this.fuel > 0 ? (thr - 1) / 0.15 : 0) - this.abPos, -dt * 2, dt * 1.2);
    const alt = this.pos.y, atm = atmos(alt), sig = atm.rho / RHO0;
    // --- air-relative velocity
    const qi = _q.copy(this.q).invert();
    const turb = env.turb || 0;
    if (turb) {
      const I = [0, 1.2, 2.6, 5][turb] * (alt < 3000 ? 1 : 0.6);
      this.gust.multiplyScalar(1 - dt * 0.8).add(_v.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.7, Math.random() - 0.5).multiplyScalar(I * Math.sqrt(dt) * 3.5));
    } else this.gust.set(0, 0, 0);
    const wind = _v2.copy(env.wind);
    if (this.agl < 300) wind.multiplyScalar(0.55 + 0.45 * Math.max(0, this.agl) / 300);
    const rel = _v.copy(this.vel).sub(wind).sub(this.gust);
    const vb = rel.clone().applyQuaternion(qi);
    const V = vb.length(), u = -vb.z, vs = vb.x, wv = -vb.y;
    const alpha = V > 0.5 ? Math.atan2(wv, u) : 0, beta = V > 0.5 ? Math.asin(clamp(vs / V, -1, 1)) : 0;
    const qbar = 0.5 * atm.rho * V * V, M = V / atm.a;
    this.V = V; this.alpha = alpha; this.beta = beta; this.mach = M; this.ias = V * Math.sqrt(sig); this.qbar = qbar;
    const p = -this.w.z, q = this.w.x, r = -this.w.y;
    // attitude
    const fwd = Zf.clone().applyQuaternion(this.q), up = Y.clone().applyQuaternion(this.q), right = X.clone().applyQuaternion(this.q);
    const bank = Math.atan2(-right.y, up.y), pitchAng = Math.asin(clamp(fwd.y, -1, 1));
    const vsp = this.vel.length(), gamma = vsp > 1 ? Math.asin(clamp(this.vel.y / vsp, -1, 1)) : 0;
    this.bank = bank; this.pitch = pitchAng; this.gamma = gamma;
    this.heading = (Math.atan2(fwd.x, -fwd.z) / D2R + 360) % 360;
    this.track = vsp > 2 ? (Math.atan2(this.vel.x, -this.vel.z) / D2R + 360) % 360 : this.heading;
    const st = { V, qbar, alpha, beta, p, q, r, gamma, bank };

    // --- control surfaces
    const airborne = !this.wow && this.ias > s.perf.vs * KT * 0.7;
    const sens = inp.sens || 1;
    const useLaw = airborne && (this.fbw || inp.scheme === 'simple' || this.ap.on);
    if (useLaw) {
      let nzCmd, pCmd, yawIn = inp.yaw;
      const pmax = s.ctrl.roll * D2R * (inp.scheme === 'simple' ? Math.min(1, 0.6 + 0.4 * sens) : 1);
      if (this.ap.on) {
        let he = ((this.ap.hdg - this.heading + 540) % 360) - 180;
        const bankCmd = clamp(he * 1.6, -25, 25) * D2R;
        pCmd = clamp((bankCmd - bank) * 0.9, -0.12, 0.12);
        const vsCmd = clamp((this.ap.alt - alt) * 0.12, -12, 12) * (this.ias < s.perf.vs * KT * 1.2 ? 0.2 : 1);
        const gCmd = Math.asin(clamp(vsCmd / Math.max(V, 30), -0.3, 0.3));
        nzCmd = clamp(Math.cos(gamma) / Math.cos(bank) + (gCmd - gamma) * V / G * 0.7, 0.5, 1.6);
        yawIn = 0;
        if (Math.abs(inp.pitch) > 0.5 || Math.abs(inp.roll) > 0.5) { this.ap.on = false; this.events.push('apoff'); }
      } else {
        const neutral = Math.cos(gamma) / Math.max(0.39, Math.cos(bank));
        const pin = inp.pitch * sens;
        nzCmd = neutral + (pin >= 0 ? pin * (this.glim - neutral) : -pin * (this.gneg - neutral));
        if (inp.scheme === 'simple' && !this.fbw) nzCmd = neutral + (pin >= 0 ? pin * (Math.min(this.glim, 5) - neutral) * 0.85 : -pin * (Math.max(this.gneg, -1.5) - neutral));
        const rin = inp.roll;
        if (Math.abs(rin) > 0.04) { pCmd = rin * pmax; this.holding = false; }
        else {
          if (!this.holding) { this.holding = true; this.holdBank = bank; }
          let tgtBank = this.holdBank;
          if (inp.scheme === 'simple' && Math.abs(tgtBank) < 12 * D2R) tgtBank = 0;
          const lim = s.mil ? 999 : 33 * D2R;
          if (Math.abs(tgtBank) > lim) tgtBank = Math.sign(tgtBank) * lim;
          const err = ((tgtBank - bank + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          pCmd = clamp(err * 1.2, -pmax * 0.4, pmax * 0.4);
          if (s.mil && Math.abs(bank) > 1.4) pCmd = 0;
          this.holdBank = this.holding ? this.holdBank : bank;
        }
        if (!s.mil && Math.abs(bank) > 67 * D2R && Math.sign(pCmd) === Math.sign(bank)) pCmd = 0;
      }
      const o = this.law(st, nzCmd, pCmd, yawIn, dt, inp.scheme);
      this.de = o.de; this.da = o.da; this.dr = o.dr;
      if (!this.fbw && inp.scheme === 'advanced') this.trim = this.lawI;
    } else {
      this.de = clamp(inp.pitch * sens + this.trim, -1, 1);
      this.da = clamp(inp.roll * sens, -1, 1);
      this.dr = clamp(inp.yaw, -1, 1);
      if (this.wow) { this.lawI = clamp(this.trim + inp.pitch * 0.3, -1, 1); this.holding = false; }
      else this.lawI = this.de;
    }
    // --- aerodynamic coefficients
    const flapCL = a.flapCL * this.flapPos, flapCD = a.flapCD * this.flapPos;
    const aS = this.alphaS + flapCL / this.CLa * 0.35;
    const aa = Math.abs(alpha);
    const stallW = THREE.MathUtils.smoothstep(aa, aS, aS + 0.12);
    const clLin = a.cl0 + flapCL + this.CLa * alpha;
    const clFp = 1.15 * Math.sin(2 * alpha);
    let CL = (1 - stallW) * clLin + stallW * clFp;
    if (stallW < 1 && aa > aS) CL = (1 - stallW) * Math.sign(alpha) * Math.min(Math.abs(clLin), a.clmax + flapCL) + stallW * clFp;
    CL *= (1 - 0.45 * this.spoilerPos);
    this.stall = stallW;
    let k = this.k;
    const h = this.agl;
    if (h < this.b && h > 0) { const r16 = (16 * h / this.b) ** 2; k *= r16 / (1 + r16); }
    let CD = a.cd0 + flapCD + k * CL * CL + 0.02 * this.gearPos * (this.spec.mtow > 50000 ? 0.6 : 1) + 0.06 * this.spoilerPos + stallW * 1.4 * Math.sin(aa) ** 2;
    CD += Math.abs(beta) * 0.25;
    if (M > a.mcrit) { const dm = M - a.mcrit; CD += Math.min(a.cdw, 20 * dm ** 4 + (M > 0.95 ? a.cdw * Math.min(1, (M - 0.95) * 8) : 0)); if (M > 1.2) CD -= a.cdw * Math.min(0.4, (M - 1.2) * 0.3); }
    CD += this.storesMass > 0 ? 0.003 * Math.min(6, this.storesMass / 200) : 0;
    const CY = this.Cyb * beta + this.Cydr * this.dr;
    // --- forces in body
    const Fb = new THREE.Vector3();
    if (V > 0.5) {
      const vu = vb.clone().divideScalar(V);
      const liftDir = new THREE.Vector3().crossVectors(X, vu); if (liftDir.lengthSq() > 1e-6) liftDir.normalize();
      Fb.addScaledVector(liftDir, qbar * this.S * CL).addScaledVector(vu, -qbar * this.S * CD).addScaledVector(X, qbar * this.S * CY);
    }
    // thrust
    let T = 0, P = 0;
    const nfr = Math.max(0, (this.n1 - idle) / (1 - idle));
    if (eg.type === 'turbofan') {
      T = eg.n * eg.kn * 1000 * (0.03 + 0.97 * nfr ** 1.8) * Math.pow(sig, 0.7) * Math.max(0.3, 1 - eg.lapse * M + (eg.ab ? 0.25 * M * M : 0) * 0.5);
      if (eg.ab) T += this.abPos * eg.n * (eg.ab - eg.kn) * 1000 * Math.pow(sig, 0.8) * (1 + 0.6 * M);
      if (this.n1 < 0.05) T = 0;
    } else {
      const crit = eg.crit || 0;
      const alf = eg.type === 'piston' ? (alt < crit ? 1 : Math.pow(atmos(alt).rho / atmos(crit).rho, 1.1)) : Math.pow(sig, 0.7);
      P = eg.n * eg.kw * 1000 * (0.04 + 0.96 * nfr) * alf * (this.n1 > 0.05 ? 1 : 0);
      const eta = 0.8, V0 = eta / eg.kStatic;
      T = eta * P / Math.sqrt(V * V + V0 * V0) * 1.0;
    }
    T *= this.damageEng;
    if (this.reverser && this.wow) T = -Math.abs(T) * (eg.type === 'turbofan' ? 0.45 : 0.35);
    this.thrust = T;
    Fb.z -= T;
    // --- moments
    const Vr = Math.max(V, 12);
    const ph = p * this.b / (2 * Vr), qh = q * this.c / (2 * Vr), rh = r * this.b / (2 * Vr);
    const eff = 1 - 0.5 * stallW;
    const qref = this.glim * m * G / (this.S * (a.clmax + 0.1)) * 1.1;
    const auth = this.fbw || useLaw ? 1 : clamp(qref * 1.6 / Math.max(qbar, 1), 0.35, 1);
    const tNoise = Math.sin(env.time * 3.1) * Math.sin(env.time * 1.7 + 1);
    let Cl = this.Clb * beta * (1 + 2 * stallW) + this.Clp * ph * (1 - 1.7 * stallW) + this.Clr * rh + this.Clda * this.da * eff * auth + stallW * 0.05 * tNoise;
    let Cm = this.Cm0 + this.Cma * alpha + this.Cmq * qh + this.Cmde * this.de * auth - 0.06 * this.flapPos - stallW * 0.08 * Math.sign(alpha);
    let Cn = this.Cnb * beta + this.Cnr * rh + this.Cndr * this.dr + this.Cnda * this.da;
    const Mb = new THREE.Vector3(qbar * this.S * this.c * Cm, -qbar * this.S * this.b * Cn, -qbar * this.S * this.b * Cl);
    if (eg.type === 'piston' && eg.n === 1 && inp.torque) {
      const tq = T * this.b * 0.035 * (1 + Math.max(0, alpha) * 3) / (1 + V / 40);
      Mb.y += tq; // nose-left yaw
      Mb.z += T * this.b * 0.012; // roll left
    }
    // tiny angular damping keeps the body calm at zero airspeed
    Mb.addScaledVector(this.w, -0.15 * m * this.b);
    // --- world forces
    const F = Fb.clone().applyQuaternion(this.q);
    const nzAero = Fb.y / (m * G);
    F.y -= m * G;
    const tau = Mb.clone().applyQuaternion(this.q); // world torque
    // --- ground contact
    this.wow = 0;
    const wW = this.w.clone().applyQuaternion(this.q);
    let gi0 = null, gearF = 0;
    const contacts = this.model.contacts, nc = contacts.length;
    const kS = m * G / (nc * 0.12), cD = 2 * 0.6 * Math.sqrt(kS * m / nc);
    const gp = this.gearPos > 0.95 || !s.geo.gear.retract;
    const ground = env.ground;
    for (const c of contacts) {
      if (!gp) break;
      const rW = c.p.clone().applyQuaternion(this.q), wp = rW.clone().add(this.pos);
      const gi = ground(wp.x, wp.z); gi0 = gi;
      const pen = gi.h - wp.y;
      if (pen <= 0) continue;
      const pv = new THREE.Vector3().crossVectors(wW, rW).add(this.vel);
      if (gi.water && this.vel.length() > 12) { this.doCrash('Ditched in the water'); return; }
      if (pv.y < -6.5 && inp.crashes) { this.doCrash('Gear collapse — hard landing at ' + Math.round(-pv.y * 196.85) + ' ft/min'); return; }
      if (pv.y < -3.2 && inp.crashes) { this.hp -= (-pv.y - 3.2) * 12; this.events.push('hard'); }
      const Fn = Math.max(0, kS * Math.min(pen, 1.2) - cD * pv.y);
      this.wow++; gearF += Fn;
      if (pv.y < -0.5 && performance.now() - this.lastTouch > 1500) { this.touchV = pv.y; this.events.push('touch'); this.lastTouch = performance.now(); }
      let fw = Zf.clone();
      if (c.steer) { const sa = this.dr * (c.tail ? 0.5 : 1) * clamp(1.2 - this.vel.length() / 40, 0.12, 1) * 1.1; fw.applyAxisAngle(Y, -sa); }
      fw.applyQuaternion(this.q); fw.y = 0; if (fw.lengthSq() < 1e-6) continue; fw.normalize();
      const side = new THREE.Vector3(fw.z, 0, -fw.x);
      const vF = pv.dot(fw), vS = pv.dot(side);
      const mu = gi.rw ? (gi.rw.grass ? 0.05 : 0.015) : gi.paved ? 0.015 : gi.water ? 0.5 : 0.07;
      const br = c.brake ? Math.max(this.brake, this.parking ? 1 : 0) * 0.65 : 0;
      const share = m / nc;
      const Ff = -Math.sign(vF) * Math.min(Math.abs(vF) * share / dt * 0.4, (mu + br) * Fn);
      const Fs = -Math.sign(vS) * Math.min(Math.abs(vS) * share / dt * 0.4, 0.8 * Fn);
      const Fc = new THREE.Vector3(0, Fn, 0).addScaledVector(fw, Ff).addScaledVector(side, Fs);
      F.add(Fc); tau.add(new THREE.Vector3().crossVectors(rW, Fc));
    }
    // structure strikes / belly
    for (const hp of this.model.hard) {
      const rW = hp.clone().applyQuaternion(this.q), wp = rW.clone().add(this.pos);
      const gi = ground(wp.x, wp.z), pen = gi.h - wp.y;
      if (pen <= 0) continue;
      const pv = new THREE.Vector3().crossVectors(wW, rW).add(this.vel);
      if (inp.crashes && (pv.y < -4.5 || pv.length() > 95 || gi.water && pv.length() > 15 || pen > 2.5)) { this.doCrash(gi.water ? 'Ditched in the water' : 'Impact with terrain at ' + Math.round(pv.length() * 1.944) + ' kt'); return; }
      this.wow++;
      const Fn = Math.max(0, kS * 2 * Math.min(pen, 1.5) - cD * 2 * pv.y);
      const hv = new THREE.Vector3(pv.x, 0, pv.z), hl = hv.length();
      const Fc = new THREE.Vector3(0, Fn, 0);
      if (hl > 0.01) Fc.addScaledVector(hv, -Math.min(hl * m / nc / dt * 0.4, 0.45 * Fn) / hl);
      F.add(Fc); tau.add(new THREE.Vector3().crossVectors(rW, Fc));
      if (hl > 5) { this.hp -= dt * 6; this.events.push('scrape'); }
    }
    this.onGround = this.wow > 0;
    // --- integrate
    this.vel.addScaledVector(F, dt / m);
    this.pos.addScaledVector(this.vel, dt);
    const tb = tau.applyQuaternion(qi);
    const Iw = new THREE.Vector3(Ib.x * this.w.x, Ib.y * this.w.y, Ib.z * this.w.z);
    const gyro = new THREE.Vector3().crossVectors(this.w, Iw);
    this.w.x += (tb.x - gyro.x) / Ib.x * dt; this.w.y += (tb.y - gyro.y) / Ib.y * dt; this.w.z += (tb.z - gyro.z) / Ib.z * dt;
    const wl = this.w.length();
    if (wl > 1e-9) { _v3.copy(this.w).divideScalar(wl); this.q.multiply(new THREE.Quaternion().setFromAxisAngle(_v3, wl * dt)).normalize(); }
    // --- derived
    this.nz = nzAero + (gearF / (m * G));
    this.nzAero = nzAero;
    if (inp.crashes) {
      const lim = this.glim;
      if (nzAero > lim * 1.05 || nzAero < this.gneg * 1.05) { this.overG += dt; if (!this.fbw && (nzAero > lim * 1.55 || nzAero < this.gneg * 1.6)) { this.doCrash('Structural failure — ' + nzAero.toFixed(1) + ' g'); return; } }
      else this.overG = Math.max(0, this.overG - dt);
      const vne = s.perf.vne * KT, mmo = s.perf.mmo || 0.9;
      this.overspeed = this.ias > vne * 1.02 || M > mmo + 0.02 ? 1 : 0;
      if (this.ias > vne * 1.25 || M > mmo + 0.18) { this.hp -= dt * 25; if (this.hp <= 0) { this.doCrash('Airframe overspeed — flutter'); return; } }
    }
    // fuel
    if (inp.fuelUse) {
      let ff;
      if (eg.type === 'turbofan') ff = Math.max(0, T) * eg.tsfc * (1 + 2.2 * this.abPos) + eg.n * 0.02;
      else ff = P / 1000 * (eg.type === 'piston' ? 0.28 : 0.33) / 3600;
      this.fuel = Math.max(0, this.fuel - ff * dt); this.ff = ff;
    } else this.ff = 0;
    // propeller visual
    this.propSpin = this.n1 > 0.05 ? (eg.type === 'piston' ? 40 * (0.45 + 0.55 * nfr) : 26) : Math.max(0, this.propSpin - dt * 8);
    this.propAngle += this.propSpin * Math.PI * 2 * dt * 0.98;
    if (this.hp <= 0) this.doCrash(this.killer || 'Aircraft destroyed');
  }
  doCrash(cause) { if (this.crashed) return; this.crashed = true; this.crashCause = cause; this.events.push('crash'); }
}

export { KT, FT, D2R };
