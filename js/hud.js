// Head-up display, data strip, six-pack instrument panel and moving map.
import * as THREE from 'three';
import * as W from './world.js';

const D2R = Math.PI / 180, KT = 0.514444, FT = 0.3048;
const GREEN = '#a4eaa5', AMBER = '#FFC450', RED = '#FF7A5C';
const WHITE = '#E8ECF2', DIM = '#929CAB', YEL = '#F5C518', OK = '#70D68A', BOX = 'rgba(11,13,18,0.88)', HAIR = 'rgba(255,255,255,0.10)', HAIRL = 'rgba(255,255,255,0.17)';
const F = (s, w = 500) => `${w} ${s}px "IBM Plex Mono", ui-monospace, monospace`;
const B = (s, w = 600) => `${w} ${s}px "Barlow", system-ui, sans-serif`;
const BC = (s, w = 700) => `${w} ${s}px "Barlow Condensed", "Barlow", system-ui, sans-serif`;
const pad = (n, l) => String(Math.round(n)).padStart(l, '0');
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

export class Hud {
  constructor(hud, panel, map) {
    this.hc = hud; this.h = hud.getContext('2d');
    this.pc = panel; this.p = panel.getContext('2d');
    this.mc = map; this.m = map.getContext('2d');
    this.mapRange = 20; this.ranges = [1, 2, 5, 10, 20, 40, 80, 160];
    map.addEventListener('click', () => { const i = this.ranges.indexOf(this.mapRange); this.mapRange = this.ranges[(i + 1) % this.ranges.length]; });
    this.dpr = 1;
  }
  resize() {
    const d = this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.hc.width = innerWidth * d; this.hc.height = innerHeight * d;
    const pw = Math.min(1060, innerWidth), ph = Math.round(pw * 0.29);
    this.pc.width = pw * d; this.pc.height = ph * d; this.pc.style.width = pw + 'px'; this.pc.style.height = ph + 'px';
    this.pw = pw; this.ph = ph;
    this.mc.width = 230 * d; this.mc.height = 230 * d; this.mc.style.width = '230px'; this.mc.style.height = '230px';
  }
  units(u) {
    const met = u === 'metric';
    return { spd: v => met ? v * 3.6 : v / KT, spdU: met ? 'KM/H' : 'KT', alt: v => met ? v : v / FT, altU: met ? 'M' : 'FT', vs: v => met ? v : v / FT * 60, vsU: met ? 'M/S' : 'FPM' };
  }

  draw(s) {
    const c = this.h, d = this.dpr, Wd = innerWidth, Hd = innerHeight;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, Wd, Hd);
    const pl = s.plane; if (!pl) return;
    if (pl.isVehicle) { this.drawVehicle(c, s, Wd, Hd); return; }
    if (s.service) this.serviceBox(c, s.service, Wd, Hd);
    const U = this.units(s.units);
    const cockpit = s.view === 'cockpit';
    const conformal = cockpit && (pl.spec.mil || s.hudAlways) && s.hudOn;
    const showPanel = cockpit && s.panel && s.hudOn && !s.cockpit3d;
    if (conformal) this.hudSymbology(c, s, U, Wd, Hd);
    if (s.hudOn && !conformal && !showPanel && !(cockpit && s.cockpit3d)) this.edgeHud(c, s, U, Wd, Hd);
    if (s.hudOn) this.dataStrip(c, s, U, Wd, Hd);
    this.warnings(c, s, Wd, Hd);
    if (s.combatOn) this.targets(c, s, Wd, Hd);
    if (s.ops) this.opsPanel(c, s.ops, Wd, Hd);
    if (s.seaWarp > 1) { c.save(); c.font = BC(20, 700); c.textAlign = 'center'; c.fillStyle = YEL; c.fillText('TIME ×' + s.seaWarp, Wd / 2, 64); c.restore(); }
    // panel
    this.pc.style.display = showPanel ? 'block' : 'none';
    if (showPanel) this.drawPanel(s, U);
    this.mc.style.display = s.mapOn ? 'block' : 'none';
    if (s.mapOn) this.drawMap(s);
  }

  // ---------------- cars, armour, ships and the submarine ----------------
  drawVehicle(c, s, Wd, Hd) {
    const pl = s.plane;
    if (s.underwater) {   // water darkens the edges of the picture (the colour itself comes from the 3D scene)
      const g = c.createRadialGradient(Wd / 2, Hd / 2, Math.min(Wd, Hd) * 0.35, Wd / 2, Hd / 2, Math.hypot(Wd, Hd) * 0.55); g.addColorStop(0, 'rgba(0,8,12,0)'); g.addColorStop(1, 'rgba(0,8,12,' + Math.min(0.75, 0.45 + (s.camDepth || 0) / 400).toFixed(2) + ')'); c.fillStyle = g; c.fillRect(0, 0, Wd, Hd);
    }
    if (s.view === 'cockpit' && pl.cls === 'sub' && !s.inside) this.periscope(c, s, Wd, Hd);
    if (s.hudOn) {
      this.compass(c, pl.heading, Wd);
      if (!(s.inside && (pl.cls === 'car' || pl.cls === 'tank'))) this.vehDash(c, s, Wd, Hd);   // inside a car or tank the real gauges take over
      this.vehStrip(c, s, Wd, Hd);
      if (pl.armed && pl.cls !== 'sub' && !pl.crashed && !s.inside) this.reticle(c, s, Wd, Hd);
      if (s.seaWarp > 1) { c.save(); c.font = BC(18, 700); c.textAlign = 'right'; c.fillStyle = YEL; c.fillText('TIME ×' + s.seaWarp, Wd / 2 - 48, 54); c.restore(); }
    }
    const w = [], blink = Math.floor(performance.now() / 333) % 2 === 0, sp = pl.spec;
    if (s.combat && s.combat.mws > 0) w.push(['MISSILE', RED]);
    if (pl.torpWarn) w.push(['TORPEDO', RED]);
    if (pl.cls === 'sub' && pl.depth > sp.testDepth) w.push([pl.depth > sp.crushDepth ? 'CRUSH DEPTH' : 'TEST DEPTH', pl.depth > sp.crushDepth ? RED : AMBER]);
    if (pl.aground) w.push(['AGROUND', AMBER]);
    if (!sp.nuclear && pl.fuel <= 0) w.push(['NO FUEL', RED]); else if (!sp.nuclear && pl.fuel < sp.fuel * 0.1) w.push(['LOW FUEL', AMBER]);
    if (pl.hp < 50) w.push(['DAMAGE', AMBER]);
    if (w.length) {
      c.save(); c.font = BC(22, 700); c.textAlign = 'center';
      w.forEach(([txt, col], i) => { const y = 96 + i * 36, tw = c.measureText(txt).width + 36; c.fillStyle = BOX; c.fillRect(Wd / 2 - tw / 2, y - 23, tw, 32); c.fillStyle = col; c.fillRect(Wd / 2 - tw / 2, y + 6, tw, 3); c.globalAlpha = col === RED && !blink ? 0.35 : 1; c.fillText(txt, Wd / 2, y); c.globalAlpha = 1; });
      c.restore();
    }
    if (s.combatOn && (s.hudOn || !s.inside)) this.targets(c, s, Wd, Hd);   // from inside, H hides the target markers too
    if (s.service) this.serviceBox(c, s.service, Wd, Hd);
    this.pc.style.display = 'none';
    this.mc.style.display = s.mapOn ? 'block' : 'none';
    if (s.mapOn) this.drawMap(s);
  }
  compass(c, hdg, Wd) {
    const w = 360, x0 = Wd / 2 - w / 2, y = 8, pxd = 3;
    c.save(); c.fillStyle = BOX; c.fillRect(x0, y, w, 30); c.beginPath(); c.rect(x0, y, w, 30); c.clip();
    c.strokeStyle = WHITE; c.fillStyle = WHITE; c.lineWidth = 1; c.font = F(11, 600); c.textAlign = 'center';
    for (let h = Math.floor((hdg - 60) / 5) * 5; h <= hdg + 60; h += 5) {
      const x = Wd / 2 + (h - hdg) * pxd, hh = ((h % 360) + 360) % 360;
      c.beginPath(); c.moveTo(x, y + 30); c.lineTo(x, y + (hh % 10 ? 25 : 21)); c.stroke();
      if (hh % 30 === 0) c.fillText(({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' })[hh] || String(hh / 10).padStart(2, '0'), x, y + 15);
    }
    c.restore();
    c.fillStyle = YEL; c.beginPath(); c.moveTo(Wd / 2, y + 30); c.lineTo(Wd / 2 - 6, y + 38); c.lineTo(Wd / 2 + 6, y + 38); c.fill();
    c.fillStyle = WHITE; c.font = F(13, 600); c.textAlign = 'center'; c.fillText(pad(hdg, 3) + '°', Wd / 2, y + 54);
  }
  vehDash(c, s, Wd, Hd) {
    const pl = s.plane, sp = pl.spec, sea = pl.cls === 'ship' || pl.cls === 'sub', met = s.units === 'metric';
    const w = 300, h = 158, x = Math.round(Wd / 2 - w / 2), y = Hd - h - 16;
    c.save(); c.fillStyle = BOX; c.fillRect(x, y, w, h);
    const spd = sea ? Math.abs(pl.v) / KT : met ? Math.abs(pl.v) * 3.6 : Math.abs(pl.v) * 2.23694, unit = sea ? 'KT' : met ? 'KM/H' : 'MPH';
    c.fillStyle = WHITE; c.font = F(40, 600); c.textAlign = 'left'; c.fillText(sea ? spd.toFixed(1) : Math.round(spd), x + 14, y + 48);
    c.fillStyle = DIM; c.font = B(12, 600); c.fillText(unit + (pl.v < -0.2 ? ' ASTERN' : ''), x + 16, y + 66);
    const bar = (yy, label, frac, txt, col) => {
      c.fillStyle = DIM; c.font = B(12, 500); c.textAlign = 'left'; c.fillText(label, x + 14, yy);
      c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(x + 84, yy - 10, 130, 10); c.fillStyle = col || OK; c.fillRect(x + 84, yy - 10, 130 * clampN(frac, 0, 1), 10);
      c.fillStyle = WHITE; c.font = F(12); c.textAlign = 'right'; c.fillText(txt, x + w - 12, yy);
    };
    const dens = /petrol/i.test(sp.fuelName || '') ? 0.745 : 0.82, litres = pl.fuel / dens;
    const rng = pl.ff > 0 && Math.abs(pl.v) > 1 ? pl.fuel / pl.ff * Math.abs(pl.v) : null;
    const fuelTxt = sp.nuclear ? 'Reactor — unlimited' : (sea && pl.fuel > 5000 ? (pl.fuel / 1000).toFixed(0) + ' t' : Math.round(litres) + ' L') + (rng ? ' · ' + (sea ? Math.round(rng / 1852) + ' nm' : Math.round(rng / 1000) + ' km') : '');
    const fuelCol = !sp.nuclear && pl.fuel < sp.fuel * 0.1 ? AMBER : OK;
    c.textAlign = 'right';
    if (pl.cls === 'person') {
      const sp = pl.model.person.sp, av = Math.abs(pl.v);
      c.fillStyle = YEL; c.font = BC(20, 700); c.fillText(pl.air ? 'JUMPING' : av < 0.1 ? 'STANDING' : av > sp.walk * 1.45 ? 'RUNNING' : pl.v < 0 ? 'STEPPING BACK' : 'WALKING', x + w - 14, y + 34);
      c.fillStyle = DIM; c.font = B(11, 500); c.fillText(pl.puffed ? 'OUT OF BREATH' : 'SHIFT TO RUN', x + w - 14, y + 52);
      bar(y + 92, 'Breath', pl.stamina ?? 1, Math.round((pl.stamina ?? 1) * 100) + '%', pl.puffed ? AMBER : OK);
      const wk = pl.walked || 0;
      c.fillStyle = DIM; c.font = B(12, 500); c.textAlign = 'left'; c.fillText('Walked', x + 14, y + 114);
      c.fillStyle = WHITE; c.font = F(12); c.textAlign = 'right'; c.fillText((met ? (wk < 1000 ? Math.round(wk) + ' m' : (wk / 1000).toFixed(2) + ' km') : (wk < 1609 ? Math.round(wk * 3.281) + ' ft' : (wk / 1609.34).toFixed(2) + ' mi')) + ' · ' + Math.round(wk / (pl.model.person.H * 0.42)) + ' steps', x + w - 12, y + 114);
      c.fillStyle = WHITE; c.font = B(13, 600); c.textAlign = 'left';
      let st = pl.street || ''; while (st && c.measureText(st).width > w - 28) st = st.slice(0, -1);
      c.fillText(st || 'Off the street', x + 14, y + 142);
    } else if (pl.cls === 'car' || pl.cls === 'tank') {
      c.fillStyle = YEL; c.font = F(26, 700); c.fillText(pl.gear, x + w - 14, y + 44);
      c.fillStyle = DIM; c.font = B(11, 500); c.fillText(pl.engOff ? 'ENGINE OFF' : pl.fuel <= 0 ? 'NO FUEL' : sp.turbine ? 'TURBINE' : 'AUTO', x + w - 14, y + 62);
      bar(y + 92, sp.turbine ? 'N2' : 'RPM', pl.rpm / (sp.turbine ? 3000 : 6500), Math.round(pl.rpm) + (sp.turbine ? '' : ' rpm'), pl.rpm > 5800 ? AMBER : OK);
      bar(y + 114, 'Fuel', pl.fuel / sp.fuel, fuelTxt, fuelCol);
      bar(y + 136, 'Hull', pl.hp / 100, Math.max(0, Math.round(pl.hp)) + '%', pl.hp < 50 ? AMBER : OK);
      c.fillStyle = DIM; c.font = B(11, 500); c.textAlign = 'left'; c.fillText(pl.air ? 'AIRBORNE' : Math.abs(pl.pitch) > 0.2 ? 'STEEP SLOPE ' + Math.round(pl.pitch / D2R) + '°' : '', x + 14, y + 152);
    } else {
      const names = ['FULL ASTERN', 'HALF ASTERN', 'SLOW ASTERN', 'STOP', 'SLOW AHEAD', 'HALF AHEAD', 'FULL AHEAD', 'FLANK'];
      c.fillStyle = YEL; c.font = BC(20, 700); c.fillText(names[pl.order + 3], x + w - 14, y + 34);
      // rudder indicator
      const rx = x + w - 140, ry = y + 52; c.strokeStyle = HAIRL; c.strokeRect(rx, ry, 126, 8); c.fillStyle = WHITE; c.fillRect(rx + 63 + pl.rud * 60 - 2, ry - 2, 4, 12);
      c.fillStyle = DIM; c.font = B(11, 500); c.fillText('RUDDER ' + Math.abs(Math.round(pl.rud * 35)) + '° ' + (pl.rud > 0.02 ? 'R' : pl.rud < -0.02 ? 'L' : ''), x + w - 14, ry + 24);
      if (pl.cls === 'sub') {
        const du = met ? 1 : 1 / FT, dl = met ? ' m' : ' ft';
        c.fillStyle = WHITE; c.font = F(22, 600); c.textAlign = 'left'; c.fillText(Math.round(pl.depth * du) + dl, x + 14, y + 100);
        c.fillStyle = DIM; c.font = B(11, 500); c.fillText('DEPTH · ordered ' + Math.round(pl.depthOrder * du) + dl + ' · ' + (pl.depth < 1 ? 'SURFACED' : pl.depth <= 22 ? 'PERISCOPE DEPTH' : 'SUBMERGED'), x + 14, y + 116);
        c.fillText('Pitch ' + (pl.dpitch / D2R).toFixed(0) + '° · ' + (pl.ddepth > 0.2 ? 'descending' : pl.ddepth < -0.2 ? 'ascending' : 'level') + ' · test ' + Math.round(sp.testDepth * du) + dl, x + 14, y + 132);
        bar(y + 150, 'Hull', pl.hp / 100, Math.max(0, Math.round(pl.hp)) + '%', pl.hp < 50 ? AMBER : OK);
      } else {
        bar(y + 104, 'Fuel', pl.fuel / sp.fuel, fuelTxt, fuelCol);
        bar(y + 126, 'Hull', pl.hp / 100, Math.max(0, Math.round(pl.hp)) + '%', pl.hp < 50 ? AMBER : OK);
        c.fillStyle = DIM; c.font = B(11, 500); c.textAlign = 'left'; c.fillText(pl.aground ? 'AGROUND' : 'Turn rate ' + (pl.yawRate / D2R * 60).toFixed(0) + '°/min', x + 14, y + 148);
      }
    }
    c.restore();
  }
  vehStrip(c, s, Wd, Hd) {
    const pl = s.plane, cs = s.combat, w = pl.spec.weapons, rows = [];
    rows.push([pl.spec.name.length > 38 ? pl.spec.name.slice(0, 36) + '…' : pl.spec.name, '', '']);
    if (w && cs && cs.ammo) {
      if (w.gun) rows.push(['Gun', cs.ammo.gun, w.gun.name + (pl.wsel === 'gun' ? ' ◂' : ''), pl.wsel === 'gun' ? YEL : null]);
      if (w.mg) rows.push(['Coax', cs.ammo.mg, w.mg.name.replace(' coax', '') + (pl.wsel === 'mg' ? ' ◂' : ''), pl.wsel === 'mg' ? YEL : null]);
      if (w.torp) rows.push(['Torpedo', cs.ammo.torp, w.torp.name + (pl.wsel === 'torp' ? ' ◂' : ''), pl.wsel === 'torp' ? YEL : null]);
      for (const m of w.missiles || []) { const on = pl.cls === 'sub' ? pl.wsel === m.t : cs.wpn === m.t; rows.push([m.label || (m.t === 'radar' ? 'SAM' : 'Missile'), cs.ammo[m.t] || 0, m.name + (on ? ' ◂' : ''), on && pl.cls !== 'tank' ? (m.label === 'Nuclear' || m.label === 'Nuc torp' ? '#ff6a4d' : YEL) : null]); }
      rows.push([pl.cls === 'sub' ? 'Decoys' : pl.cls === 'ship' ? 'Chaff' : 'Smoke', cs.ammo.flares, '']);
      const g = pl.curGun(); if (g && g.rps < 1) rows.push(['Reload', pl.reload > 0 ? pl.reload.toFixed(1) + ' s' : 'READY', pl.fcs ? (pl.aligned ? 'FCS solution · on target' : 'FCS laying gun') : 'Manual aim', pl.reload > 0 ? AMBER : OK]);
    }
    if (s.combatOn) { rows.push(['Kills', cs.kills, '']); if (cs.sel) rows.push(['Target', cs.sel.name, (cs.sel.pos.distanceTo(pl.pos) / 1000).toFixed(2) + ' km' + (cs.locked ? ' · LOCK' : ''), cs.locked ? RED : null]); }
    c.save();
    const lh = 22, ww = 300, h = rows.length * lh + 16, x = Wd - ww - 16, y = Hd - h - 16;
    c.fillStyle = BOX; c.fillRect(x, y, ww, h);
    rows.forEach(([k, v, dtl, col], i) => {
      const yy = y + 8 + i * lh + 15;
      c.textAlign = 'left'; c.fillStyle = i ? DIM : WHITE; c.font = i ? B(13, 500) : B(13, 700); c.fillText(k, x + 12, yy);
      c.fillStyle = col || WHITE; c.font = F(13, 500); c.fillText(String(v), x + 86, yy);
      c.textAlign = 'right'; c.fillStyle = col && i ? col : DIM; c.font = B(12, 500); c.fillText(dtl || '', x + ww - 12, yy);
    });
    c.restore();
  }
  reticle(c, s, Wd, Hd) {
    const pl = s.plane, cs = s.combat, g = pl.curGun(); if (!g) return;
    const m = pl.muzzle(new THREE.Vector3()), d = pl.fcs && cs.sel ? cs.sel.pos.distanceTo(pl.pos) : 900;
    const p = this.project(m.addScaledVector(pl.aimDir, d), s.camera, Wd, Hd); if (p.z >= 1) return;
    c.save(); c.strokeStyle = pl.fcs && pl.aligned ? RED : GREEN; c.fillStyle = c.strokeStyle; c.lineWidth = 1.6;
    c.beginPath(); c.arc(p.x, p.y, 14, 0, Math.PI * 2); c.moveTo(p.x - 26, p.y); c.lineTo(p.x - 16, p.y); c.moveTo(p.x + 16, p.y); c.lineTo(p.x + 26, p.y); c.moveTo(p.x, p.y + 16); c.lineTo(p.x, p.y + 26); c.stroke();
    c.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    if (g.rps < 1 && pl.reload > 0) { c.strokeStyle = AMBER; c.beginPath(); c.arc(p.x, p.y, 19, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - pl.reload * g.rps)); c.stroke(); }
    c.font = F(11, 600); c.textAlign = 'center'; c.fillText(pl.fcs ? 'RNG ' + Math.round(d) + ' M' : g.name, p.x, p.y + 42);
    c.restore();
  }
  periscope(c, s, Wd, Hd) {
    const cx = Wd / 2, cy = Hd / 2, r = Math.min(Wd, Hd) * 0.46, pl = s.plane;
    c.save(); c.fillStyle = '#000'; c.beginPath(); c.rect(0, 0, Wd, Hd); c.arc(cx, cy, r, 0, Math.PI * 2, true); c.fill();
    const g = c.createRadialGradient(cx, cy, r * 0.75, cx, cy, r); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.75)'); c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.85)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx - r, cy); c.lineTo(cx + r, cy); c.moveTo(cx, cy - r); c.lineTo(cx, cy + r); c.stroke();
    for (let i = -8; i <= 8; i++) { if (!i) continue; c.beginPath(); c.moveTo(cx + i * r / 9, cy - 6); c.lineTo(cx + i * r / 9, cy + 6); c.stroke(); }
    const dir = s.camera.getWorldDirection(new THREE.Vector3()), brg = ((Math.atan2(dir.x, -dir.z) / D2R) + 360) % 360, rel = ((brg - pl.heading) + 360) % 360;
    c.fillStyle = '#e8ecf2'; c.font = F(14, 600); c.textAlign = 'center'; c.fillText('BRG ' + pad(brg, 3) + '°   REL ' + pad(rel, 3) + '°', cx, cy + r - 26);
    if (!s.scopeUp) { c.fillStyle = 'rgba(0,25,35,0.7)'; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill(); c.fillStyle = AMBER; c.font = BC(22, 700); c.fillText('PERISCOPE UNDER WATER — P for periscope depth', cx, cy - 20); }
    c.restore();
  }
  // airline and ground operations: objective, passengers, doors, flight plan, and taxi guidance
  opsPanel(c, o, Wd, Hd) {
    const w = Math.min(380, Wd - 32), x = 16, lh = 19;
    let h = 14 + (o.title ? 22 : 0) + o.lines.reduce((s, l) => s + lh + (l[2] != null ? 8 : 0), 0) + (o.hint ? 22 : 0);
    const T = o.taxi; if (T) h += 74 + (T.hold || T.cleared ? 26 : 0) + (T.dock ? 58 : 0) + (T.offRoute ? 20 : 0);
    let y = 16;
    c.save(); c.fillStyle = BOX; c.fillRect(x, y, w, h); c.fillStyle = '#5dff7a'; c.fillRect(x, y, 3, h);
    y += 8; c.textAlign = 'left';
    if (o.title) { c.fillStyle = WHITE; c.font = B(15, 700); c.fillText(o.title, x + 14, y + 15); y += 22; }
    const fit = (t, mw) => { if (c.measureText(t).width <= mw) return t; while (t.length > 4 && c.measureText(t + '…').width > mw) t = t.slice(0, -1); return t + '…'; };
    for (const [t, col, prog] of o.lines) {
      c.font = F(12.5, 500); c.fillStyle = col || WHITE; c.fillText(fit(t, w - 28), x + 14, y + 14); y += lh;
      if (prog != null) { c.fillStyle = 'rgba(255,255,255,0.1)'; c.fillRect(x + 14, y, w - 28, 4); c.fillStyle = OK; c.fillRect(x + 14, y, (w - 28) * clampN(prog, 0, 1), 4); y += 8; }
    }
    if (T) {
      y += 4; c.fillStyle = HAIR; c.fillRect(x + 10, y, w - 20, 1); y += 6;
      // ground speed, big
      c.fillStyle = T.gs > 30 ? AMBER : WHITE; c.font = BC(30, 700); c.fillText(Math.round(T.gs), x + 14, y + 30);
      c.fillStyle = DIM; c.font = B(11, 600); c.fillText('KT GS', x + 14, y + 44);
      c.font = B(12, 600); c.fillStyle = T.push ? YEL : T.assist ? OK : DIM;
      c.fillText(T.push ? 'PUSHBACK' : T.assist === 2 ? 'AUTO-TAXI ' + Math.round(T.assistV) + ' KT' : T.assist === 1 ? 'SPEED HOLD ' + Math.round(T.assistV) + ' KT' : 'MANUAL', x + 14, y + 60);
      // route and the next turn
      const rx = x + 92;
      if (T.to) {
        c.fillStyle = '#5dff7a'; c.font = B(14, 700); c.fillText(fit(T.to + (T.via ? ' via ' + T.via : ''), w - 106), rx, y + 16);
        c.fillStyle = WHITE; c.font = F(12); c.fillText(T.remain > 999 ? (T.remain / 1000).toFixed(1) + ' km to go' : Math.round(T.remain) + ' m to go', rx, y + 34);
        if (T.next) {
          const ax = rx + 14, ay = y + 52, a = clampN(T.next.ang, -2.4, 2.4);
          c.save(); c.translate(ax, ay); c.strokeStyle = YEL; c.lineWidth = 3; c.lineCap = 'round';
          c.beginPath(); c.moveTo(0, 10); c.lineTo(0, 0); const ex = Math.sin(a) * 11, ey = -Math.cos(a) * 11; c.lineTo(ex, ey); c.stroke();
          const hx = Math.sin(a), hy = -Math.cos(a); c.fillStyle = YEL; c.beginPath(); c.moveTo(ex + hx * 6, ey + hy * 6); c.lineTo(ex - hy * 5, ey + hx * 5); c.lineTo(ex + hy * 5, ey - hx * 5); c.fill(); c.restore();
          c.fillStyle = YEL; c.font = F(12, 600); c.fillText(`${T.next.ang > 0 ? 'Right' : 'Left'} in ${Math.round(T.next.d)} m${T.next.name ? ' onto ' + T.next.name : ''}`, rx + 34, y + 57);
        } else { c.fillStyle = DIM; c.font = F(12); c.fillText('Straight ahead', rx, y + 57); }
      } else { c.fillStyle = DIM; c.font = F(12); c.fillText('No taxi route · press 6', rx, y + 24); }
      y += 70;
      if (T.offRoute) { c.fillStyle = AMBER; c.font = F(12, 600); c.fillText(`Off the route by ${T.offRoute} m`, x + 14, y + 12); y += 20; }
      if (T.hold) {
        c.fillStyle = T.hold.d < 60 ? RED : 'rgba(255,122,92,0.6)'; c.fillRect(x + 14, y, w - 28, 22);
        c.fillStyle = WHITE; c.font = B(13, 700); c.fillText(`HOLD SHORT RWY ${T.hold.rwy} · ${Math.max(0, Math.round(T.hold.d))} m${T.hold.d < 45 ? ' · stop for clearance' : ''}`, x + 22, y + 16); y += 26;
      } else if (T.cleared) {
        c.fillStyle = 'rgba(112,214,138,0.85)'; c.fillRect(x + 14, y, w - 28, 22);
        c.fillStyle = '#0b1a10'; c.font = B(13, 700); c.fillText(`CLEARED FOR TAKEOFF RWY ${T.cleared}`, x + 22, y + 16); y += 26;
      }
      if (T.dock) {   // docking guidance: lateral bar and distance to the stop mark
        const D = T.dock, cx = x + w / 2, bw = w - 60;
        c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(cx - bw / 2, y + 4, bw, 14);
        c.fillStyle = YEL; c.fillRect(cx - 1, y + 1, 2, 20);
        const off = clampN(D.lat / 6, -1, 1) * bw / 2; c.fillStyle = Math.abs(D.lat) < 1 ? OK : AMBER; c.beginPath(); c.arc(cx + off, y + 11, 6, 0, Math.PI * 2); c.fill();
        const msg = D.along < -0.8 ? 'TOO FAR' : D.along < 0.5 ? 'STOP' : D.along < 15 ? D.along.toFixed(1) + ' m' : Math.round(D.along) + ' m';
        c.fillStyle = D.along < 0.5 ? RED : WHITE; c.font = BC(22, 700); c.textAlign = 'center'; c.fillText(msg + (Math.abs(D.lat) >= 1 ? (D.lat > 0 ? '  ◀ steer left' : '  steer right ▶') : ''), cx, y + 46); c.textAlign = 'left';
        y += 58;
      }
    }
    if (o.hint) { c.fillStyle = DIM; c.font = B(12, 600); c.fillText(fit(o.hint, w - 28), x + 14, y + 16); }
    c.restore();
  }
  serviceBox(c, sv, Wd, Hd) {
    const w = 470, h = 30 + sv.lines.length * 18 + (sv.prog != null ? 12 : 0), x = Wd / 2 - w / 2, y = Hd - h - 190 > 120 ? Hd - h - 190 : 120;
    c.save(); c.fillStyle = BOX; c.fillRect(x, y, w, h); c.fillStyle = YEL; c.fillRect(x, y, 3, h);
    c.fillStyle = WHITE; c.font = B(14, 700); c.textAlign = 'left'; c.fillText(sv.title, x + 14, y + 20);
    c.font = F(12); sv.lines.forEach((l, i) => { c.fillStyle = i === sv.lines.length - 1 && /^O stop/.test(l) ? DIM : WHITE; c.fillText(l, x + 14, y + 40 + i * 18); });
    if (sv.prog != null) { const by = y + h - 12; c.fillStyle = 'rgba(255,255,255,0.1)'; c.fillRect(x + 14, by, w - 28, 5); c.fillStyle = OK; c.fillRect(x + 14, by, (w - 28) * clampN(sv.prog, 0, 1), 5); }
    c.restore();
  }

  hudSymbology(c, s, U, Wd, Hd) {
    const pl = s.plane, cam = s.camera;
    const ppd = Hd / cam.fov;
    const cx = Wd / 2, cy = Hd / 2 - (s.view === 'cockpit' ? 0 : Hd * 0.06);
    c.save();
    c.strokeStyle = GREEN; c.fillStyle = GREEN; c.lineWidth = 1.6; c.font = F(13);
    c.shadowColor = 'rgba(0,0,0,0.7)'; c.shadowBlur = 3;
    // pitch ladder
    c.save(); c.beginPath(); c.rect(cx - 260, cy - Hd * 0.32, 520, Hd * 0.64); c.clip();
    c.translate(cx, cy); c.rotate(-pl.bank);
    const pd = pl.pitch / D2R;
    for (let a = -90; a <= 90; a += 5) {
      const y = (pd - a) * ppd;
      if (Math.abs(y) > Hd * 0.5) continue;
      if (a === 0) { c.beginPath(); c.moveTo(-240, y); c.lineTo(-50, y); c.moveTo(50, y); c.lineTo(240, y); c.stroke(); continue; }
      c.setLineDash(a < 0 ? [7, 5] : []);
      const w = a % 10 === 0 ? 70 : 40;
      c.beginPath(); c.moveTo(-w - 40, y + (a > 0 ? 8 : -8)); c.lineTo(-w - 40, y); c.lineTo(-40, y); c.moveTo(40, y); c.lineTo(w + 40, y); c.lineTo(w + 40, y + (a > 0 ? 8 : -8)); c.stroke();
      c.setLineDash([]);
      if (a % 10 === 0) { c.textAlign = 'right'; c.fillText(Math.abs(a), -w - 46, y + 4); c.textAlign = 'left'; c.fillText(Math.abs(a), w + 46, y + 4); }
    }
    c.restore();
    // boresight / waterline
    c.beginPath(); c.moveTo(cx - 22, cy); c.lineTo(cx - 9, cy); c.lineTo(cx - 4, cy + 6); c.lineTo(cx, cy); c.lineTo(cx + 4, cy + 6); c.lineTo(cx + 9, cy); c.lineTo(cx + 22, cy); c.stroke();
    // flight path marker
    const vb = pl.vel.clone().applyQuaternion(pl.q.clone().invert());
    if (pl.vel.length() > 15) {
      const fx = cx + Math.atan2(vb.x, -vb.z) / D2R * ppd, fy = cy - Math.atan2(vb.y, -vb.z) / D2R * ppd;
      c.beginPath(); c.arc(fx, fy, 7, 0, Math.PI * 2); c.moveTo(fx - 18, fy); c.lineTo(fx - 7, fy); c.moveTo(fx + 7, fy); c.lineTo(fx + 18, fy); c.moveTo(fx, fy - 7); c.lineTo(fx, fy - 14); c.stroke();
    }
    // bank scale
    c.save(); c.translate(cx, cy);
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const r = 175, t = (a - 90) * D2R; c.beginPath(); c.moveTo(Math.cos(t) * r, Math.sin(t) * r); c.lineTo(Math.cos(t) * (r + (a % 30 === 0 ? 12 : 7)), Math.sin(t) * (r + (a % 30 === 0 ? 12 : 7))); c.stroke(); }
    c.rotate(-pl.bank); c.beginPath(); c.moveTo(0, -170); c.lineTo(-6, -160); c.lineTo(6, -160); c.closePath(); c.stroke();
    c.restore();
    // heading tape
    const hy = 34, hw = 360;
    c.save(); c.beginPath(); c.rect(cx - hw / 2, hy - 20, hw, 46); c.clip();
    for (let h = Math.floor(pl.heading / 5) * 5 - 40; h <= pl.heading + 40; h += 5) {
      const x = cx + (h - pl.heading) * 4.4, hh = (h + 360) % 360;
      c.beginPath(); c.moveTo(x, hy + 10); c.lineTo(x, hy + (hh % 10 === 0 ? 0 : 5)); c.stroke();
      if (hh % 10 === 0) { c.textAlign = 'center'; c.fillText(hh === 0 ? 'N' : hh === 90 ? 'E' : hh === 180 ? 'S' : hh === 270 ? 'W' : pad(hh / 10, 2), x, hy - 4); }
    }
    c.restore();
    c.beginPath(); c.moveTo(cx, hy + 13); c.lineTo(cx - 6, hy + 21); c.lineTo(cx + 6, hy + 21); c.closePath(); c.fill();
    c.textAlign = 'center'; c.font = F(15, 600); c.fillText(pad(pl.heading, 3), cx, hy + 40);
    // speed tape (left) and altitude tape (right)
    const ty = cy, tx1 = cx - 300, tx2 = cx + 300, th = Hd * 0.42;
    const spd = U.spd(pl.ias), alt = U.alt(pl.pos.y);
    const tape = (x, val, step, minor, left, label, fmt) => {
      c.save(); c.beginPath(); c.rect(x - 60, ty - th / 2, 120, th); c.clip();
      c.textAlign = left ? 'right' : 'left'; c.font = F(12);
      const pxPer = th / (step * 6);
      for (let v = Math.floor((val - step * 4) / minor) * minor; v <= val + step * 4; v += minor) {
        const y = ty - (v - val) * pxPer, major = Math.abs(v % step) < 1e-6;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + (left ? -1 : 1) * (major ? 12 : 6), y); c.stroke();
        if (major) c.fillText(fmt(v), x + (left ? -16 : 16), y + 4);
      }
      c.restore();
      c.beginPath(); c.moveTo(x, ty - th / 2); c.lineTo(x, ty + th / 2); c.stroke();
      c.font = F(16, 600); c.textAlign = 'center';
      const bx = x + (left ? -48 : 48);
      c.fillStyle = 'rgba(8,14,8,0.75)'; c.fillRect(bx - 40, ty - 13, 80, 26); c.fillStyle = GREEN; c.strokeRect(bx - 40, ty - 13, 80, 26);
      c.fillText(fmt(val, true), bx, ty + 6);
      c.font = F(11); c.fillText(label, bx, ty - th / 2 - 6);
    };
    tape(tx1, spd, s.units === 'metric' ? 50 : 20, s.units === 'metric' ? 10 : 5, true, U.spdU, v => Math.max(0, Math.round(v)));
    tape(tx2, alt, s.units === 'metric' ? 100 : 500, s.units === 'metric' ? 20 : 100, false, U.altU, (v, b) => Math.round(v).toLocaleString('en-US'));
    c.font = F(13); c.textAlign = 'right';
    c.fillText('M ' + pl.mach.toFixed(2), tx1 + 10, ty + th / 2 + 18);
    c.fillText('G ' + pl.nzAero?.toFixed(1), tx1 + 10, ty + th / 2 + 36);
    c.fillText('α ' + (pl.alpha / D2R).toFixed(1), tx1 + 10, ty + th / 2 + 54);
    c.textAlign = 'left';
    c.fillText((pl.vel.y >= 0 ? '+' : '') + Math.round(U.vs(pl.vel.y)) + ' ' + U.vsU, tx2 - 10, ty + th / 2 + 18);
    if (s.agl < 2500 * FT) c.fillText('R ' + Math.round(U.alt(s.agl)), tx2 - 10, ty + th / 2 + 36);
    c.fillText('THR ' + Math.round(Math.min(pl.thr, 1) * 100) + (pl.abPos > 0.05 ? ' AB' : '') + (pl.reverser ? ' REV' : ''), tx2 - 10, ty + th / 2 + 54);
    // gun cross / pipper and CCIP
    if (s.combatOn && pl.spec.weapons) {
      const cs = s.combat, w = pl.spec.weapons;
      if (w.gun && cs.ammo.gun > 0) {
        const range = cs.sel && cs.sel.kind === 'air' && cs.selDist < 2000 ? cs.selDist : 750;
        const tof = range / w.gun.vel;
        const fwd = new THREE.Vector3(0, 0.015, -1).normalize().applyQuaternion(pl.q);
        const pt = pl.pos.clone().addScaledVector(fwd, w.gun.vel * tof).addScaledVector(pl.vel, tof); pt.y -= 0.5 * 9.81 * tof * tof;
        const sp = this.project(pt, cam, Wd, Hd);
        if (sp && sp.z < 1) { c.beginPath(); c.arc(sp.x, sp.y, 16, 0, Math.PI * 2); c.moveTo(sp.x - 2, sp.y); c.lineTo(sp.x + 2, sp.y); c.stroke(); c.font = F(11); c.textAlign = 'center'; c.fillText(Math.round(range) + 'm', sp.x, sp.y + 30); }
      }
      if (cs.ammo.bomb > 0 && pl.vel.y < 50) {
        const p = pl.pos.clone(), v = pl.vel.clone(); let hit = null;
        for (let i = 0; i < 900; i++) { v.y -= 9.81 * 0.05; v.multiplyScalar(1 - 0.00006 * v.length() * 0.5); p.addScaledVector(v, 0.05); if (i % 4 === 0 && p.y < W.heightLocal(p.x, p.z)) { hit = p; break; } }
        if (hit) { const sp = this.project(hit, cam, Wd, Hd); if (sp && sp.z < 1) { c.strokeStyle = GREEN; c.beginPath(); c.arc(sp.x, sp.y, 9, 0, Math.PI * 2); c.moveTo(sp.x, sp.y - 9); c.lineTo(cx, cy); c.stroke(); c.fillText('CCIP', sp.x + 14, sp.y + 4); } }
      }
    }
    c.restore();
  }
  // Flight-deck HUD for outside views: tapes hug the screen edges, heading strip on top, only the FPM in the middle.
  edgeHud(c, s, U, Wd, Hd) {
    const pl = s.plane, cam = s.camera, met = s.units === 'metric';
    c.save(); c.lineWidth = 1;
    // flight path marker, projected along the velocity vector
    if (pl.vel.length() > 15) {
      const sp = this.project(pl.pos.clone().addScaledVector(pl.vel, 60), cam, Wd, Hd);
      if (sp.z < 1) {
        for (const [col, lw] of [['rgba(0,0,0,0.55)', 4], [WHITE, 2]]) {
          c.strokeStyle = col; c.lineWidth = lw; c.beginPath();
          c.arc(sp.x, sp.y, 8, 0, Math.PI * 2); c.moveTo(sp.x - 22, sp.y); c.lineTo(sp.x - 8, sp.y); c.moveTo(sp.x + 8, sp.y); c.lineTo(sp.x + 22, sp.y); c.moveTo(sp.x, sp.y - 8); c.lineTo(sp.x, sp.y - 16); c.stroke();
        }
      }
    }
    // heading strip, top edge
    const hw = Math.min(440, Wd * 0.5), hh = 46, hx = Wd / 2 - hw / 2;
    c.fillStyle = BOX; c.fillRect(hx, 0, hw, hh);
    c.save(); c.beginPath(); c.rect(hx, 0, hw, hh); c.clip();
    const pxd = hw / 70;
    c.strokeStyle = DIM; c.fillStyle = DIM; c.font = B(12, 600); c.textAlign = 'center';
    for (let h = Math.floor(pl.heading / 5) * 5 - 40; h <= pl.heading + 40; h += 5) {
      const x = Wd / 2 + (h - pl.heading) * pxd, hd = ((h % 360) + 360) % 360;
      c.beginPath(); c.moveTo(x + 0.5, hh); c.lineTo(x + 0.5, hh - (hd % 10 === 0 ? 9 : 5)); c.stroke();
      if (hd % 10 === 0 && Math.abs(x - Wd / 2) > 34) { c.fillStyle = hd % 90 === 0 ? WHITE : DIM; c.fillText(hd === 0 ? 'N' : hd === 90 ? 'E' : hd === 180 ? 'S' : hd === 270 ? 'W' : pad(hd / 10, 2), x, hh - 14); }
    }
    if (pl.ap.on) { let dh = ((pl.ap.hdg - pl.heading + 540) % 360) - 180; dh = clampN(dh, -35, 35); const x = Wd / 2 + dh * pxd; c.fillStyle = YEL; c.fillRect(x - 6, hh - 4, 12, 4); c.fillRect(x - 2, hh - 9, 4, 5); }
    c.restore();
    this.readout(c, Wd / 2 - 30, 4, 60, 24, pad(pl.heading, 3), 'down');
    // tapes
    const th = Math.min(Hd * 0.46, 420), ty = Hd * 0.45 - th / 2, tw = 92, rowH = 24;
    const spd = U.spd(pl.ias), alt = U.alt(pl.pos.y);
    const p = pl.spec.perf;
    this.tape(c, 0, ty, tw, th, rowH, spd, met ? 50 : 20, met ? 10 : 5, true, v => Math.max(0, Math.round(v)),
      ['G/S', pad(U.spd(Math.hypot(pl.vel.x, pl.vel.z)), 3)], ['THR', Math.round(Math.min(pl.thr, 1) * 100) + (pl.abPos > 0.05 ? ' AB' : pl.reverser ? ' R' : '')],
      { bug: pl.ap.at ? U.spd(pl.ap.spd * KT) : null, red: [0, U.spd(p.vs * KT)], amber: [U.spd(p.vne * KT), 1e9], unit: U.spdU });
    this.tape(c, Wd - tw - 8, ty, tw + 8, th, rowH, alt, met ? 100 : 500, met ? 20 : 100, false, v => Math.round(v).toLocaleString('en-US'),
      ['V/S', (pl.vel.y >= 0 ? '+' : '') + Math.round(U.vs(pl.vel.y))], ['AGL', s.agl < 2500 * FT ? Math.round(U.alt(Math.max(0, s.agl))) : '----'],
      { bug: pl.ap.on ? U.alt(pl.ap.alt) : null, ground: U.alt(pl.pos.y - Math.max(0, s.agl)), unit: U.altU });
    c.restore();
  }
  readout(c, x, y, w, h, txt, notch) {
    c.fillStyle = '#0B0D12'; c.fillRect(x, y, w, h);
    c.strokeStyle = YEL; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    c.fillStyle = YEL; c.beginPath();
    if (notch === 'down') { c.moveTo(x + w / 2 - 5, y + h); c.lineTo(x + w / 2 + 5, y + h); c.lineTo(x + w / 2, y + h + 6); }
    else if (notch === 'right') { c.moveTo(x + w, y + h / 2 - 5); c.lineTo(x + w, y + h / 2 + 5); c.lineTo(x + w + 6, y + h / 2); }
    else { c.moveTo(x, y + h / 2 - 5); c.lineTo(x, y + h / 2 + 5); c.lineTo(x - 6, y + h / 2); }
    c.fill();
    c.fillStyle = WHITE; c.font = F(17, 600); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, x + w / 2, y + h / 2 + 1); c.textBaseline = 'alphabetic';
  }
  tape(c, x, y, w, h, rowH, val, step, minor, left, fmt, head, foot, o) {
    c.fillStyle = BOX; c.fillRect(x, y, w, h + rowH * 2);
    const row = (yy, [k, v]) => { c.fillStyle = DIM; c.font = B(12, 600); c.textAlign = 'left'; c.fillText(k, x + 8, yy + 16); c.fillStyle = WHITE; c.font = F(13, 500); c.textAlign = 'right'; c.fillText(v, x + w - 8, yy + 16); };
    row(y, head); row(y + rowH + h, foot);
    c.fillStyle = HAIR; c.fillRect(x, y + rowH, w, 1); c.fillRect(x, y + rowH + h - 1, w, 1);
    const t0 = y + rowH, cy = t0 + h / 2, ppu = h / (step * 5);
    const edge = left ? x + w - 1 : x + 1, dir = left ? -1 : 1;
    c.save(); c.beginPath(); c.rect(x, t0, w, h); c.clip();
    // coloured bands on the scale edge
    const band = (a, b, col) => { const y1 = cy - (b - val) * ppu, y2 = cy - (a - val) * ppu; c.fillStyle = col; c.fillRect(left ? edge - 4 : edge, Math.max(t0, y1), 4, Math.min(t0 + h, y2) - Math.max(t0, y1)); };
    if (o.red) band(o.red[0], o.red[1], RED);
    if (o.amber) band(o.amber[0], o.amber[1], AMBER);
    if (o.ground != null) { const gy = cy - (o.ground - val) * ppu; if (gy < t0 + h) { c.fillStyle = 'rgba(160,110,60,0.35)'; c.fillRect(x, gy, w, t0 + h - gy); c.fillStyle = AMBER; c.fillRect(x, gy, w, 2); } }
    c.strokeStyle = DIM; c.lineWidth = 1; c.font = F(12, 500); c.textAlign = left ? 'right' : 'left';
    for (let v = Math.floor((val - step * 3) / minor) * minor; v <= val + step * 3; v += minor) {
      const yy = Math.round(cy - (v - val) * ppu) + 0.5, major = Math.abs(v % step) < 1e-6;
      c.beginPath(); c.moveTo(edge, yy); c.lineTo(edge + dir * (major ? 10 : 5), yy); c.stroke();
      if (major && (left ? v >= 0 : true)) { c.fillStyle = DIM; c.fillText(fmt(v), edge + dir * 14, yy + 4); }
    }
    if (o.bug != null) { const by = clampN(cy - (o.bug - val) * ppu, t0 + 4, t0 + h - 4); c.fillStyle = YEL; c.fillRect(left ? edge - 8 : edge, by - 6, 8, 12); }
    c.restore();
    const rw = w - 22, rx = left ? x + 6 : x + w - rw - 6;
    this.readout(c, rx, cy - 14, rw, 28, fmt(val), left ? 'right' : 'left');
    c.fillStyle = DIM; c.font = B(11, 600); c.textAlign = left ? 'left' : 'right'; c.fillText(o.unit, left ? x + 8 : x + w - 8, t0 + 14);
  }
  project(p, cam, Wd, Hd) {
    const v = p.clone().project(cam);
    const behind = p.clone().sub(cam.position).dot(cam.getWorldDirection(new THREE.Vector3())) < 0;
    return { x: (v.x + 1) / 2 * Wd, y: (1 - v.y) / 2 * Hd, z: behind ? 2 : v.z };
  }
  dataStrip(c, s, U, Wd, Hd) {
    const pl = s.plane;
    const a = pl.spec.aero, names = a.flapNames;
    const flapTxt = a.flaps.length > 1 ? (names ? names[pl.flapIdx] : a.flaps[pl.flapIdx] + '°') : '—';
    const gear = pl.spec.geo.gear.retract ? (pl.gearPos > 0.99 ? 'Down' : pl.gearPos < 0.01 ? 'Up' : 'Moving') : 'Fixed';
    const eng = pl.spec.eng.type === 'piston' ? ['RPM', Math.round(700 + 2000 * pl.n1)] : ['N1', Math.round(pl.n1 * 100) + '%'];
    // [label, value, detail, colour]
    const rows = [
      ['Mach', pl.mach.toFixed(2), 'G ' + (pl.nzAero?.toFixed(1) ?? '1.0')],
      [eng[0], eng[1], pl.abPos > 0.05 ? 'Afterburner' : pl.reverser ? 'Reverse' : ''],
      ['Fuel', pl.fuel > 9999 ? (pl.fuel / 1000).toFixed(1) + ' t' : Math.round(pl.fuel) + ' kg', Math.round(pl.fuel / pl.spec.fuel * 100) + '%', pl.fuel < pl.spec.fuel * 0.08 ? AMBER : null],
      ['Flaps', flapTxt, pl.spoiler ? 'Speed brake' : ''],
      ['Gear', gear, pl.parking ? 'Parking brake' : pl.brake > 0.1 ? 'Brakes' : '', gear === 'Down' ? OK : gear === 'Moving' ? AMBER : null],
      ['Trim', (pl.trim * 100).toFixed(0), (s.scheme === 'simple' ? 'Simple' : 'Advanced') + (pl.fbw ? ' · FBW' : '')],
    ];
    if (pl.ap.on || pl.ap.at) rows.push(['Autopilot', pl.ap.on ? 'On' : 'Off', pl.ap.at ? 'A/T ' + Math.round(U.spd(pl.ap.spd * KT)) : '', OK]);
    if (s.combatOn && pl.spec.weapons) {
      const am = s.combat.ammo, sel = s.combat.wpn, nm = { ir: 'IR missile', radar: 'Radar missile', agm: 'Air-to-ground' }[sel] || sel;
      rows.push(['Weapon', nm || '—', `${sel ? am[sel] : 0} left`, YEL]);
      rows.push(['Gun', am.gun, `Bombs ${am.bomb} · Flares ${am.flares}`]);
    }
    if (s.combatOn) {
      rows.push(['Hull', Math.max(0, Math.round(pl.hp)) + '%', 'Kills ' + s.combat.kills, pl.hp < 50 ? AMBER : null]);
      if (s.combat.sel) rows.push(['Target', s.combat.sel.name, (s.combat.selDist / 1852).toFixed(1) + ' nm' + (s.combat.locked ? ' · Lock' : ''), s.combat.locked ? RED : null]);
    }
    c.save();
    const lh = 22, w = 286, h = rows.length * lh + 16;
    const panelUp = s.view === 'cockpit' && s.panel && !s.cockpit3d && Wd < this.pw + 2 * (w + 24);
    if (panelUp && Wd < w + 40) { c.restore(); return; }
    const x = Wd - w - 16, y = Hd - h - 16 - (panelUp ? this.ph : 0);
    c.fillStyle = BOX; c.fillRect(x, y, w, h);
    rows.forEach(([k, v, dtl, col], i) => {
      const yy = y + 8 + i * lh + 15;
      if (i && (i === 2 || i === 6)) { c.fillStyle = HAIR; c.fillRect(x + 10, yy - 16, w - 20, 1); }
      c.textAlign = 'left'; c.fillStyle = DIM; c.font = B(13, 500); c.fillText(k, x + 12, yy);
      c.fillStyle = col || WHITE; c.font = F(13, 500); c.fillText(String(v), x + 92, yy);
      c.textAlign = 'right'; c.fillStyle = DIM; c.font = B(12, 500); c.fillText(dtl || '', x + w - 12, yy);
    });
    c.restore();
  }
  warnings(c, s, Wd, Hd) {
    const pl = s.plane, t = performance.now() / 1000, blink = Math.floor(t * 3) % 2 === 0;
    const w = [];
    if (!pl.wow && pl.stall > 0.05 || (pl.alpha > pl.alphaS * 0.92 && !pl.onGround && pl.ias > 10)) w.push(['STALL', RED]);
    if (s.pullUp) w.push(['PULL UP', RED]);
    if (s.ta) w.push(['TRAFFIC', AMBER]);
    if (pl.overspeed) w.push(['OVERSPEED', RED]);
    if (pl.overG > 0) w.push(['OVER-G', AMBER]);
    if (s.combat && s.combat.mws > 0) w.push(['MISSILE', RED]);
    if (pl.fuel < pl.spec.fuel * 0.08) w.push(['LOW FUEL', AMBER]);
    if (s.gearWarn) w.push(['GEAR', RED]);
    if (pl.hp < 50 && s.combatOn) w.push(['DAMAGE', AMBER]);
    if (pl.parking && pl.thr > 0.6) w.push(['PARK BRAKE', AMBER]);
    if (!w.length) return;
    c.save(); c.font = BC(22, 700); c.textAlign = 'center';
    w.forEach(([txt, col], i) => {
      const y = (s.view === 'cockpit' ? Math.max(110, Hd * 0.2) : 82) + i * 36, tw = c.measureText(txt).width + 36;
      c.fillStyle = BOX; c.fillRect(Wd / 2 - tw / 2, y - 23, tw, 32);
      c.fillStyle = col; c.fillRect(Wd / 2 - tw / 2, y + 6, tw, 3);
      c.globalAlpha = col === RED && !blink && txt !== 'PULL UP' ? 0.35 : 1;
      c.fillText(txt, Wd / 2, y); c.globalAlpha = 1;
    });
    c.restore();
  }
  targets(c, s, Wd, Hd) {
    const cs = s.combat, cam = s.camera, pl = s.plane;
    c.save(); c.lineWidth = 1.6; c.font = F(12);
    const list = cs.allContacts ? cs.allContacts() : cs.enemies.filter(e => e.alive);
    const colOf = e => e.hostile ? 'rgba(255,120,100,0.9)' : e.kind === 'air' ? 'rgba(120,220,255,0.85)' : e.kind === 'ship' ? 'rgba(140,190,255,0.8)' : 'rgba(210,210,190,0.75)';
    for (const e of list) {
      if (!e.alive) continue;
      const d = e.pos.distanceTo(pl.pos), sel = e === cs.sel;
      if (!sel && !e.hostile && d > (e.kind === 'ground' ? 5000 : 25000)) continue;
      const sp = this.project(e.pos, cam, Wd, Hd);
      c.strokeStyle = c.fillStyle = sel ? (cs.locked ? RED : AMBER) : colOf(e);
      if (sp.z < 1 && sp.x > 0 && sp.x < Wd && sp.y > 0 && sp.y < Hd) {
        const r = sel ? 18 : e.hostile ? 10 : 6;
        if (sel && cs.locked) { c.beginPath(); c.moveTo(sp.x, sp.y - r * 1.4); c.lineTo(sp.x + r * 1.4, sp.y); c.lineTo(sp.x, sp.y + r * 1.4); c.lineTo(sp.x - r * 1.4, sp.y); c.closePath(); c.stroke(); }
        if (sel && !cs.locked && cs.lockT > 0) { const k = Math.min(1, cs.lockT / (cs.wpn === 'radar' ? 0.6 : 0.4)); c.beginPath(); c.arc(sp.x, sp.y, r * 2.6 - k * r * 1.2, 0, Math.PI * 2); c.stroke(); }
        if (e.hostile || sel) c.strokeRect(sp.x - r, sp.y - r, r * 2, r * 2);
        else { c.beginPath(); c.moveTo(sp.x, sp.y - r); c.lineTo(sp.x + r, sp.y); c.lineTo(sp.x, sp.y + r); c.lineTo(sp.x - r, sp.y); c.closePath(); c.stroke(); }
        if (sel || (e.hostile && d < 8000) || (!e.hostile && d < 2500)) { c.textAlign = 'left'; c.fillText(`${e.name} ${(d / 1852).toFixed(1)}`, sp.x + r + 4, sp.y - r + 10); }
        // gun lead (LCOS): where to put the nose for the bullets to meet the target
        if (sel && e.kind === 'air' && d < 2500 && pl.spec.weapons && pl.spec.weapons.gun) {
          const bv = pl.spec.weapons.gun.vel || 1000, tof = d / (bv + Math.max(0, pl.vel.clone().sub(e.vel || pl.vel).dot(e.pos.clone().sub(pl.pos).normalize()) * 0));
          const lead = e.pos.clone().addScaledVector(e.vel || pl.vel, tof).addScaledVector(pl.vel, -tof).add(new THREE.Vector3(0, 4.9 * tof * tof, 0));
          const lp = this.project(lead, cam, Wd, Hd);
          if (lp.z < 1) { c.strokeStyle = GREEN; c.beginPath(); c.arc(lp.x, lp.y, 12, 0, Math.PI * 2); c.moveTo(lp.x - 3, lp.y); c.lineTo(lp.x + 3, lp.y); c.stroke(); c.fillStyle = GREEN; c.textAlign = 'center'; c.fillText('GUN', lp.x, lp.y + 26); }
        }
      } else if (sel) {
        let dx = sp.x - Wd / 2, dy = sp.y - Hd / 2; if (sp.z >= 1) { dx = -dx; dy = -dy; }
        const a = Math.atan2(dy, dx), r = Math.min(Wd, Hd) * 0.3;
        c.save(); c.translate(Wd / 2 + Math.cos(a) * r, Hd / 2 + Math.sin(a) * r); c.rotate(a);
        c.beginPath(); c.moveTo(14, 0); c.lineTo(-8, -9); c.lineTo(-8, 9); c.closePath(); c.fill(); c.restore();
      }
    }
    for (const m of cs.missiles) {
      if (m.target !== pl) continue;
      const sp = this.project(m.p, cam, Wd, Hd);
      if (sp.z < 1) { c.strokeStyle = RED; c.beginPath(); c.arc(sp.x, sp.y, 8, 0, Math.PI * 2); c.stroke(); }
    }
    if (cs.sel && cs.lockT > 0 && !cs.locked) { c.fillStyle = AMBER; c.textAlign = 'center'; c.font = F(14, 600); c.fillText('LOCKING…', Wd / 2, Hd / 2 + 80); }
    if (cs.locked) { c.fillStyle = RED; c.textAlign = 'center'; c.font = F(14, 700); c.fillText(cs.wpn === 'ir' ? 'IR LOCK — SHOOT' : cs.wpn === 'radar' ? 'RADAR LOCK — SHOOT' : 'TGT LOCK — SHOOT', Wd / 2, Hd / 2 + 80); }
    if (cs.sel) this.targetInfo(c, s, Wd, Hd);
    this.radarScope(c, s, list, Wd, Hd);
    this.rwr(c, s, Wd, Hd);
    if (this.pip) this.pipFrame(c, s);
    c.restore();
  }
  // selected target data block: name, range, closure, altitude, aspect, weapon and lock state
  targetInfo(c, s, Wd, Hd) {
    const cs = s.combat, pl = s.plane, e = cs.sel, to = e.pos.clone().sub(pl.pos), d = to.length();
    const vc = -to.clone().normalize().dot((e.vel || new THREE.Vector3()).clone().sub(pl.vel));
    const asp = e.vel && e.vel.lengthSq() > 4 ? Math.round(e.vel.clone().normalize().angleTo(to.clone().negate().normalize()) / D2R) : null;
    const w = 212, h = 108, x = Wd - w - 16, y = 120 + (this.pip ? this.pip.h + 10 : 0);
    c.fillStyle = BOX; c.fillRect(x, y, w, h); c.strokeStyle = HAIRL; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, w, h);
    c.fillStyle = e.hostile ? RED : WHITE; c.font = B(14, 700); c.textAlign = 'left'; c.fillText((e.hostile ? 'BANDIT · ' : '') + e.name, x + 10, y + 20);
    c.font = F(12); c.fillStyle = WHITE;
    c.fillText(`RNG  ${(d / 1852).toFixed(1)} NM`, x + 10, y + 40);
    c.fillText(`VC   ${Math.round(vc / KT)} KT`, x + 112, y + 40);
    c.fillText(`ALT  ${Math.round(e.pos.y / FT)} FT`, x + 10, y + 58);
    if (asp != null) c.fillText(`ASP  ${asp}°`, x + 112, y + 58);
    if (pl.isVehicle && (!cs.wpnNames || !cs.wpnNames[cs.wpn] || pl.cls === 'tank' || (pl.cls === 'sub' && pl.wsel === 'torp'))) {
      const g = pl.cls === 'sub' ? null : pl.curGun();
      c.fillStyle = pl.fcs ? OK : AMBER; c.fillText(pl.cls === 'sub' ? (e.kind === 'ship' ? 'Mk 48 FIRING SOLUTION' : 'NOT A SHIP') : g ? `${g.name.split(' ')[0]} ${pl.fcs ? 'FCS SOLUTION' : d > g.range ? 'OUT OF RANGE' : 'NO SOLUTION'}` : 'NO WEAPON', x + 10, y + 80);
      c.fillStyle = DIM; c.fillText(e.designated ? 'DESIGNATED (U)' : cs.manualT > 0 ? 'MANUAL (T)' : 'AUTO TRACK', x + 10, y + 98);
      return;
    }
    c.fillStyle = cs.locked ? RED : AMBER; c.fillText(`${(cs.wpnNames && cs.wpnNames[cs.wpn]) || ({ ir: 'AIM-9 IR', radar: 'AIM-120', agm: 'AGM' })[cs.wpn] || 'GUN'} ${cs.locked ? 'LOCKED' : cs.lockT > 0 ? 'LOCKING' : 'NO LOCK'}`, x + 10, y + 80);
    c.fillStyle = DIM; c.fillText(e.designated ? 'DESIGNATED (U)' : cs.manualT > 0 ? 'MANUAL (T)' : 'AUTO TRACK', x + 10, y + 98);
  }
  // Radar scope (plan position): heading-up, range ring, contacts coloured by type, the locked one in red.
  radarScope(c, s, list, Wd, Hd) {
    const cs = s.combat, pl = s.plane, R = cs.radarRange, sz = 150, cx = 16 + sz / 2, cy = 40 + sz / 2;
    c.save(); c.fillStyle = 'rgba(4,12,6,0.82)'; c.beginPath(); c.arc(cx, cy, sz / 2, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(120,255,140,0.35)'; c.lineWidth = 1; for (const k of [0.33, 0.66, 1]) { c.beginPath(); c.arc(cx, cy, sz / 2 * k, 0, Math.PI * 2); c.stroke(); }
    c.beginPath(); c.moveTo(cx, cy - sz / 2); c.lineTo(cx, cy + sz / 2); c.moveTo(cx - sz / 2, cy); c.lineTo(cx + sz / 2, cy); c.stroke();
    c.fillStyle = 'rgba(160,255,170,0.9)'; c.font = F(10, 600); c.textAlign = 'left';
    c.fillText(cs.radarOn ? `RDR ${Math.round(R / 1852)} NM` : 'RDR STBY', cx - sz / 2, cy - sz / 2 - 4);
    if (cs.radarOn) {
      const hdg = Math.atan2(-new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q).x, -new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q).z);
      const sweep = (performance.now() / 1000 * 2) % (Math.PI * 2);
      c.strokeStyle = 'rgba(120,255,140,0.5)'; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(sweep) * sz / 2, cy - Math.cos(sweep) * sz / 2); c.stroke();
      for (const e of list) {
        if (!e.alive) continue;
        const dx = e.pos.x - pl.pos.x, dz = e.pos.z - pl.pos.z, d = Math.hypot(dx, dz); if (d > R) continue;
        if (!e.hostile && e.kind === 'ground' && e !== cs.sel) continue; // the scope shows air and sea; ground traffic only when selected
        const b = Math.atan2(-dx, -dz) - hdg, r = d / R * sz / 2, x = cx - Math.sin(b) * r, y = cy - Math.cos(b) * r;
        c.fillStyle = e === cs.sel ? (cs.locked ? '#ff4a3a' : '#ffc14d') : e.hostile ? '#ff7a5c' : e.kind === 'air' ? '#78dcff' : '#8cbcff';
        if (e.kind === 'air') { c.fillRect(x - 2.5, y - 2.5, 5, 5); const v = e.vel; if (v) { const vb = Math.atan2(-v.x, -v.z) - hdg; c.strokeStyle = c.fillStyle; c.beginPath(); c.moveTo(x, y); c.lineTo(x - Math.sin(vb) * 8, y - Math.cos(vb) * 8); c.stroke(); } }
        else { c.beginPath(); c.arc(x, y, e.kind === 'ship' ? 3.5 : 2.5, 0, Math.PI * 2); c.fill(); }
        if (e === cs.sel) { c.strokeStyle = c.fillStyle; c.strokeRect(x - 5, y - 5, 10, 10); }
      }
    }
    c.fillStyle = '#e8ecf2'; c.beginPath(); c.moveTo(cx, cy - 5); c.lineTo(cx + 4, cy + 4); c.lineTo(cx - 4, cy + 4); c.closePath(); c.fill();
    c.restore();
  }
  // Radar warning receiver: threats around you (enemy fighters, SAM and radar sites, warships), missiles flashing.
  rwr(c, s, Wd, Hd) {
    const cs = s.combat, pl = s.plane, sz = 104, cx = Wd - 16 - sz / 2 - (this.pip ? this.pip.w + 12 : 0), cy = 70 + sz / 2;
    const threats = cs.enemies.filter(e => e.alive && (e.kind === 'air' || e.type === 'sam' || e.type === 'radar' || e.type === 'aaa' || e.kind === 'ship') && e.pos.distanceTo(pl.pos) < 60000);
    const msl = cs.missiles.filter(m => m.target === pl);
    if (!threats.length && !msl.length) return;
    c.save(); c.fillStyle = 'rgba(6,10,8,0.8)'; c.beginPath(); c.arc(cx, cy, sz / 2, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(120,255,140,0.35)'; c.beginPath(); c.arc(cx, cy, sz / 4, 0, Math.PI * 2); c.stroke();
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q), hdg = Math.atan2(-fwd.x, -fwd.z);
    const put = (p, txt, col, inner) => { const b = Math.atan2(-(p.x - pl.pos.x), -(p.z - pl.pos.z)) - hdg, r = inner ? sz / 5 : sz / 2.6; const x = cx - Math.sin(b) * r, y = cy - Math.cos(b) * r; c.fillStyle = col; c.font = F(11, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, x, y); };
    for (const e of threats) put(e.pos, e.kind === 'air' ? (e.spec && /27/.test(e.spec.id) ? '29' : 'F') : e.type === 'sam' ? 'SA' : e.type === 'aaa' ? 'A' : e.kind === 'ship' ? 'N' : 'S', e.pos.distanceTo(pl.pos) < 15000 ? '#ffc14d' : '#a4eaa5', e.pos.distanceTo(pl.pos) < 15000);
    if (msl.length && (performance.now() % 400) < 220) for (const m of msl) put(m.p, 'M', '#ff4a3a', true);
    c.fillStyle = '#a4eaa5'; c.font = F(9, 600); c.textAlign = 'center'; c.fillText('RWR', cx, cy + sz / 2 + 10);
    c.restore();
  }
  pipFrame(c, s) {
    const p = this.pip; c.save();
    c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1.5; c.strokeRect(p.x + 0.5, p.y + 0.5, p.w, p.h);
    c.strokeStyle = s.combat.locked ? RED : GREEN; const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    c.beginPath(); c.moveTo(cx - 14, cy); c.lineTo(cx - 5, cy); c.moveTo(cx + 5, cy); c.lineTo(cx + 14, cy); c.moveTo(cx, cy - 14); c.lineTo(cx, cy - 5); c.moveTo(cx, cy + 5); c.lineTo(cx, cy + 14); c.stroke();
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(p.x, p.y + p.h - 20, p.w, 20); c.fillStyle = WHITE; c.font = F(11, 600); c.textAlign = 'left';
    c.fillText(`TGT CAM · ${p.name} · ${(p.d / 1852).toFixed(1)} NM`, p.x + 8, p.y + p.h - 6);
    c.restore();
  }
  // ---------------- instrument panel ----------------
  // Draw the same panel into another canvas (the 3D cockpit's panel texture).
  drawPanelTo(cv, s) {
    const keep = [this.p, this.pw, this.ph, this.dpr];
    this.p = cv.getContext('2d'); this.pw = cv.width; this.ph = cv.height; this.dpr = 1;
    try { this.drawPanel(s, this.units(s.units)); } finally { [this.p, this.pw, this.ph, this.dpr] = keep; }
  }
  drawPanel(s, U) {
    const c = this.p, d = this.dpr, W0 = this.pw, H0 = this.ph, pl = s.plane;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W0, H0);
    // panel body
    c.fillStyle = 'rgba(15,19,26,0.96)'; c.fillRect(0, 0, W0, H0);
    c.fillStyle = HAIRL; c.fillRect(0, 0, W0, 1);
    const r = Math.min(H0 * 0.21, W0 * 0.072), gx = W0 * 0.3, gy1 = H0 * 0.3, gy2 = H0 * 0.73, dx = r * 2.35;
    this.asi(c, gx - dx, gy1, r, pl, s);
    this.attitude(c, gx, gy1, r, pl);
    this.altimeter(c, gx + dx, gy1, r, pl);
    this.turnCoord(c, gx - dx, gy2, r, pl);
    this.headingInd(c, gx, gy2, r, pl);
    this.vsi(c, gx + dx, gy2, r, pl);
    // engine and systems column
    const ex = gx + dx * 2.1;
    this.gauge(c, ex, gy1, r * 0.82, pl.spec.eng.type === 'piston' ? 'RPM' : pl.spec.eng.type === 'turboprop' ? 'TQ %' : 'N1 %', pl.spec.eng.type === 'piston' ? (700 + 2000 * pl.n1) / 2700 : pl.n1, pl.spec.eng.type === 'piston' ? Math.round(700 + 2000 * pl.n1) : Math.round(pl.n1 * 100), pl.abPos > 0.05 ? 'AB' : '');
    this.gauge(c, ex, gy2, r * 0.82, 'FUEL', pl.fuel / pl.spec.fuel, pl.fuel > 9999 ? (pl.fuel / 1000).toFixed(1) + 't' : Math.round(pl.fuel), 'kg');
    // annunciators
    const ax = ex + r * 1.25, aw = Math.min(170, W0 - ax - 12);
    c.font = F(12, 600); c.textBaseline = 'middle';
    c.font = B(12, 600);
    const ann = (y, txt, on, col) => { c.fillStyle = '#0B0E13'; c.fillRect(ax, y, aw, 22); c.strokeStyle = on ? col : HAIR; c.strokeRect(ax + .5, y + .5, aw - 1, 21); c.fillStyle = on ? col : '#4A5363'; c.textAlign = 'center'; c.fillText(txt, ax + aw / 2, y + 12); };
    const gear = pl.spec.geo.gear.retract ? (pl.gearPos > 0.99 ? 'GEAR DOWN' : pl.gearPos < 0.01 ? 'GEAR UP' : 'GEAR MOVING') : 'GEAR FIXED';
    ann(H0 * 0.12, gear, pl.gearPos > 0.99 || (pl.gearPos > 0.01 && pl.gearPos < 0.99), pl.gearPos > 0.99 ? OK : RED);
    const a = pl.spec.aero; ann(H0 * 0.12 + 28, 'FLAPS ' + (a.flapNames ? a.flapNames[pl.flapIdx] : a.flaps[pl.flapIdx] ?? 0), pl.flapIdx > 0, AMBER);
    ann(H0 * 0.12 + 56, pl.parking ? 'PARKING BRAKE' : 'BRAKES', pl.parking || pl.brake > 0.1, RED);
    ann(H0 * 0.12 + 84, 'SPEED BRAKE', pl.spoiler > 0, AMBER);
    ann(H0 * 0.12 + 112, 'AUTOPILOT', pl.ap.on, OK);
    ann(H0 * 0.12 + 140, 'REVERSE', pl.reverser, AMBER);
    // trim indicator
    c.fillStyle = '#ddd'; c.textAlign = 'left'; c.font = F(11); c.fillText('TRIM', ax, H0 * 0.12 + 182);
    c.fillStyle = '#111'; c.fillRect(ax + 44, H0 * 0.12 + 174, aw - 44, 14);
    c.fillStyle = '#e8e6dc'; c.fillRect(ax + 44 + (aw - 44) * (0.5 - pl.trim * 0.5) - 2, H0 * 0.12 + 172, 4, 18);
    // throttle quadrant at left
    const tx = W0 * 0.06, ty0 = H0 * 0.18, th = H0 * 0.64;
    c.fillStyle = '#121310'; c.fillRect(tx - 12, ty0, 24, th);
    c.fillStyle = '#e8e6dc'; c.font = F(11); c.textAlign = 'center'; c.fillText('THR', tx, ty0 - 8);
    const tp = Math.min(pl.thr, 1.15) / 1.15;
    c.fillStyle = pl.abPos > 0.05 ? '#ff9a40' : '#bfbcae'; c.fillRect(tx - 22, ty0 + th * (1 - tp) - 8, 44, 16);
    if (pl.spec.eng.ab) { c.strokeStyle = '#ff9a40'; c.beginPath(); c.moveTo(tx - 14, ty0 + th * (1 - 1 / 1.15)); c.lineTo(tx + 14, ty0 + th * (1 - 1 / 1.15)); c.stroke(); }
    c.fillStyle = '#e8e6dc'; c.fillText(Math.round(Math.min(pl.thr, 1) * 100) + '%', tx, ty0 + th + 16);
    c.textBaseline = 'alphabetic';
  }
  face(c, x, y, r) {
    c.fillStyle = '#080B10'; c.beginPath(); c.arc(x, y, r * 1.08, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#0B0E13'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#2A323F'; c.lineWidth = 1.5; c.stroke();
  }
  needle(c, x, y, a, len, w = 3, col = '#f1efe6') {
    c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = col;
    c.beginPath(); c.moveTo(-w, 0); c.lineTo(0, -len); c.lineTo(w, 0); c.lineTo(0, len * 0.15); c.closePath(); c.fill(); c.restore();
  }
  ticks(c, x, y, r, a0, a1, n, major, labels) {
    c.strokeStyle = '#f1efe6'; c.fillStyle = '#f1efe6'; c.font = F(Math.max(9, r * 0.17)); c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n - Math.PI / 2, mj = i % major === 0;
      c.lineWidth = mj ? 2 : 1; c.beginPath(); c.moveTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92); c.lineTo(x + Math.cos(a) * r * (mj ? 0.76 : 0.84), y + Math.sin(a) * r * (mj ? 0.76 : 0.84)); c.stroke();
      if (mj && labels) c.fillText(labels(i), x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6);
    }
    c.textBaseline = 'alphabetic';
  }
  asi(c, x, y, r, pl) {
    this.face(c, x, y, r);
    const p = pl.spec.perf, max = Math.ceil(p.vne * 1.2 / 50) * 50, a0 = -150 * D2R, a1 = 150 * D2R, A = v => a0 + (a1 - a0) * Math.min(v, max) / max;
    c.lineWidth = r * 0.07;
    const arc = (v0, v1, col, rr) => { c.strokeStyle = col; c.beginPath(); c.arc(x, y, r * rr, A(v0) - Math.PI / 2, A(v1) - Math.PI / 2); c.stroke(); };
    arc(p.vs * 0.9, p.vapp * 1.3, '#e8e6dc', 0.82); arc(p.vs, p.vne * 0.85, '#3fae4a', 0.9); arc(p.vne * 0.85, p.vne, '#e0b030', 0.9); arc(p.vne, p.vne * 1.01, '#e03030', 0.9);
    this.ticks(c, x, y, r, a0 + Math.PI / 2 * 0, a1, 20, 4, i => Math.round(max * i / 20));
    c.font = F(r * 0.14); c.fillText('KNOTS', x, y + r * 0.38);
    this.needle(c, x, y, A(pl.ias / KT), r * 0.85);
  }
  attitude(c, x, y, r, pl) {
    this.face(c, x, y, r);
    c.save(); c.beginPath(); c.arc(x, y, r * 0.95, 0, Math.PI * 2); c.clip();
    c.translate(x, y); c.rotate(-pl.bank);
    const ppd = r / 30, off = pl.pitch / D2R * ppd;
    c.fillStyle = '#3d78b8'; c.fillRect(-r * 2, -r * 3 + off, r * 4, r * 3);
    c.fillStyle = '#7a5530'; c.fillRect(-r * 2, off, r * 4, r * 3);
    c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-r * 2, off); c.lineTo(r * 2, off); c.stroke();
    c.fillStyle = '#fff'; c.font = F(r * 0.11); c.textAlign = 'center';
    for (let a = -30; a <= 30; a += 5) { if (!a) continue; const yy = off - a * ppd, w = a % 10 ? r * 0.15 : r * 0.32; c.beginPath(); c.moveTo(-w, yy); c.lineTo(w, yy); c.stroke(); if (a % 10 === 0) c.fillText(Math.abs(a), -w - r * 0.12, yy + 3); }
    c.restore();
    c.save(); c.translate(x, y);
    c.strokeStyle = '#fff'; c.lineWidth = 2;
    for (const a of [-60, -30, -20, -10, 0, 10, 20, 30, 60]) { const t = (a - 90) * D2R; c.beginPath(); c.moveTo(Math.cos(t) * r * 0.95, Math.sin(t) * r * 0.95); c.lineTo(Math.cos(t) * r * (a % 30 ? 0.86 : 0.8), Math.sin(t) * r * (a % 30 ? 0.86 : 0.8)); c.stroke(); }
    c.rotate(-pl.bank); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -r * 0.78); c.lineTo(-r * 0.06, -r * 0.66); c.lineTo(r * 0.06, -r * 0.66); c.fill();
    c.restore();
    c.strokeStyle = '#ffb000'; c.lineWidth = 4; c.beginPath(); c.moveTo(x - r * 0.55, y); c.lineTo(x - r * 0.18, y); c.lineTo(x - r * 0.1, y + r * 0.08); c.moveTo(x + r * 0.55, y); c.lineTo(x + r * 0.18, y); c.lineTo(x + r * 0.1, y + r * 0.08); c.stroke();
    c.fillStyle = '#ffb000'; c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.fill();
  }
  altimeter(c, x, y, r, pl) {
    this.face(c, x, y, r);
    this.ticks(c, x, y, r, 0, Math.PI * 2, 50, 5, i => i < 50 ? i / 5 : '');
    const ft = pl.pos.y / FT;
    c.font = F(r * 0.13); c.fillText('ALT', x, y - r * 0.3);
    c.fillStyle = '#0a0a0a'; c.fillRect(x - r * 0.32, y + r * 0.22, r * 0.64, r * 0.22); c.fillStyle = '#e8e6dc'; c.font = F(r * 0.15, 600); c.fillText(Math.round(ft).toLocaleString('en-US'), x, y + r * 0.38);
    this.needle(c, x, y, ft / 100000 * Math.PI * 2, r * 0.9, 1.5, '#c8c6bb');
    this.needle(c, x, y, ft / 10000 * Math.PI * 2, r * 0.5, 4.5);
    this.needle(c, x, y, ft / 1000 * Math.PI * 2, r * 0.85, 2.5);
  }
  turnCoord(c, x, y, r, pl) {
    this.face(c, x, y, r);
    const rate = -pl.w.y / D2R; // deg/s yaw (approx)
    const tilt = Math.max(-40, Math.min(40, rate / 3 * 20)) * D2R;
    c.strokeStyle = '#fff'; c.lineWidth = 2;
    for (const a of [-20, 0, 20]) { const t = (a + 90) * D2R; c.beginPath(); c.moveTo(x + Math.cos(t) * r * 0.85, y + Math.sin(t) * r * 0.15 - r * 0.0); }
    c.font = F(r * 0.14); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText('L', x - r * 0.72, y + r * 0.35); c.fillText('R', x + r * 0.72, y + r * 0.35); c.fillText('2 MIN', x, y - r * 0.45);
    c.beginPath(); c.moveTo(x - r * 0.9, y + r * 0.05); c.lineTo(x - r * 0.7, y + r * 0.05); c.moveTo(x + r * 0.7, y + r * 0.05); c.lineTo(x + r * 0.9, y + r * 0.05);
    c.moveTo(x - r * 0.84, y + r * 0.34); c.lineTo(x - r * 0.66, y + r * 0.27); c.moveTo(x + r * 0.84, y + r * 0.34); c.lineTo(x + r * 0.66, y + r * 0.27); c.stroke();
    c.save(); c.translate(x, y); c.rotate(tilt); c.fillStyle = '#fff';
    c.fillRect(-r * 0.7, -2, r * 1.4, 4); c.beginPath(); c.arc(0, 0, r * 0.1, 0, Math.PI * 2); c.fill(); c.fillRect(-2, -r * 0.22, 4, r * 0.2); c.restore();
    // inclinometer
    c.fillStyle = '#d8d4b8'; c.beginPath(); c.ellipse(x, y + r * 0.55, r * 0.5, r * 0.12, 0, 0, Math.PI * 2); c.fill();
    const ball = Math.max(-1, Math.min(1, -pl.beta * 10)) * r * 0.4;
    c.fillStyle = '#111'; c.beginPath(); c.arc(x + ball, y + r * 0.55, r * 0.1, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#333'; c.beginPath(); c.moveTo(x - r * 0.12, y + r * 0.43); c.lineTo(x - r * 0.12, y + r * 0.67); c.moveTo(x + r * 0.12, y + r * 0.43); c.lineTo(x + r * 0.12, y + r * 0.67); c.stroke();
  }
  headingInd(c, x, y, r, pl) {
    this.face(c, x, y, r);
    c.save(); c.translate(x, y); c.rotate(-pl.heading * D2R);
    c.strokeStyle = '#fff'; c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let a = 0; a < 360; a += 5) {
      const t = (a - 90) * D2R, mj = a % 10 === 0;
      c.lineWidth = mj ? 2 : 1; c.beginPath(); c.moveTo(Math.cos(t) * r * 0.92, Math.sin(t) * r * 0.92); c.lineTo(Math.cos(t) * r * (mj ? 0.78 : 0.85), Math.sin(t) * r * (mj ? 0.78 : 0.85)); c.stroke();
      if (a % 30 === 0) { c.save(); c.rotate(a * D2R); c.font = F(r * (a % 90 ? 0.13 : 0.17), 600); c.fillText(a === 0 ? 'N' : a === 90 ? 'E' : a === 180 ? 'S' : a === 270 ? 'W' : a / 10, 0, -r * 0.63); c.restore(); }
    }
    if (pl.ap.on) { c.save(); c.rotate(pl.ap.hdg * D2R); c.fillStyle = '#e08a3a'; c.fillRect(-r * 0.08, -r * 0.98, r * 0.16, r * 0.1); c.restore(); }
    c.restore(); c.textBaseline = 'alphabetic';
    c.fillStyle = '#ffb000'; c.beginPath(); c.moveTo(x, y - r * 0.95); c.lineTo(x - 6, y - r * 0.8); c.lineTo(x + 6, y - r * 0.8); c.fill();
    c.strokeStyle = '#ffb000'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x, y - r * 0.35); c.lineTo(x, y + r * 0.35); c.moveTo(x - r * 0.3, y - r * 0.05); c.lineTo(x + r * 0.3, y - r * 0.05); c.moveTo(x - r * 0.12, y + r * 0.3); c.lineTo(x + r * 0.12, y + r * 0.3); c.stroke();
  }
  vsi(c, x, y, r, pl) {
    this.face(c, x, y, r);
    const max = pl.spec.mtow > 15000 || pl.spec.mil ? 6000 : 2000, fpm = pl.vel.y / FT * 60;
    const A = v => -Math.PI / 2 + Math.max(-1, Math.min(1, v / max)) * Math.PI * 0.85;
    c.strokeStyle = '#fff'; c.fillStyle = '#fff'; c.font = F(r * 0.14); c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = -10; i <= 10; i++) { const a = A(i * max / 10) - Math.PI / 2 + Math.PI / 2, mj = i % 2 === 0; c.lineWidth = mj ? 2 : 1; c.beginPath(); c.moveTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92); c.lineTo(x + Math.cos(a) * r * (mj ? 0.76 : 0.84), y + Math.sin(a) * r * (mj ? 0.76 : 0.84)); c.stroke(); if (mj && i % 4 === 0) c.fillText(Math.abs(i * max / 10000), x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6); }
    c.textBaseline = 'alphabetic'; c.fillText('VS ×1000', x + r * 0.2, y + r * 0.08);
    c.fillText('UP', x - r * 0.5, y - r * 0.25); c.fillText('DN', x - r * 0.5, y + r * 0.32);
    this.needle(c, x, y, A(fpm) + Math.PI / 2, r * 0.85);
  }
  gauge(c, x, y, r, label, frac, val, unit) {
    this.face(c, x, y, r);
    this.ticks(c, x, y, r, -135 * D2R, 135 * D2R, 10, 2, null);
    c.strokeStyle = '#e03030'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, r * 0.88, (135 * 0.9 - 90) * D2R, (135 - 90) * D2R); c.stroke();
    c.fillStyle = '#fff'; c.font = F(r * 0.17); c.textAlign = 'center'; c.fillText(label, x, y - r * 0.3);
    c.font = F(r * 0.2, 600); c.fillText(val + (unit && unit !== 'kg' ? ' ' + unit : ''), x, y + r * 0.5);
    this.needle(c, x, y, (-135 + 270 * Math.max(0, Math.min(1.05, frac))) * D2R, r * 0.8);
  }

  // ---------------- moving map ----------------
  drawMap(s) {
    const c = this.m, d = this.dpr, R = 115, pl = s.plane;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, 230, 230);
    c.save(); c.beginPath(); c.rect(0, 0, 230, 230); c.clip();
    c.fillStyle = BOX; c.fillRect(0, 0, 230, 230);
    const scale = R / (this.mapRange * 1852), hd = pl.heading * D2R;
    const toMap = (x, z) => { const dx = x - pl.pos.x, dz = z - pl.pos.z; const rx = dx * Math.cos(hd) + dz * Math.sin(hd), rz = -dx * Math.sin(hd) + dz * Math.cos(hd); return [R + rx * scale, R + rz * scale]; };
    // range rings
    c.strokeStyle = HAIR; c.lineWidth = 1;
    c.beginPath(); c.arc(R, R, R / 2, 0, Math.PI * 2); c.stroke();
    // runways & airports
    const g = W.toGeo(pl.pos.x, pl.pos.z), seen = new Set();
    const span = Math.ceil(this.mapRange / 30) + 1;
    c.font = F(10); c.textAlign = 'left';
    for (let a = -span; a <= span; a++) for (let o = -span; o <= span; o++) for (const rw of W.runwaysNear(g.lat + a * 0.5, g.lon + o * 0.5)) {
      if (seen.has(rw)) continue; seen.add(rw);
      const p1 = W.toLocal(rw.lat1, rw.lon1), p2 = W.toLocal(rw.lat2, rw.lon2);
      const m1 = toMap(p1.x, p1.z), m2 = toMap(p2.x, p2.z);
      if (Math.hypot(m1[0] - R, m1[1] - R) > R + 20) continue;
      c.strokeStyle = rw.grass ? '#8fbf6f' : '#e8e6dc'; c.lineWidth = Math.max(1.5, rw.w * scale);
      c.beginPath(); c.moveTo(m1[0], m1[1]); c.lineTo(m2[0], m2[1]); c.stroke();
    }
    // taxiways, the taxi route and the flight plan
    for (const P of s.mapPaths || []) {
      c.strokeStyle = c.fillStyle = P.col; c.lineWidth = P.w || 1.5; c.lineCap = 'round'; c.lineJoin = 'round';
      if (P.segs) { c.beginPath(); for (const [a, b] of P.segs) { const m1 = toMap(a[0], a[1]), m2 = toMap(b[0], b[1]); c.moveTo(m1[0], m1[1]); c.lineTo(m2[0], m2[1]); } c.stroke(); }
      else if (P.pts) { c.beginPath(); P.pts.slice(Math.max(0, P.from || 0)).forEach((p, i) => { const m = toMap(p[0], p[1]); if (i) c.lineTo(m[0], m[1]); else c.moveTo(m[0], m[1]); }); c.stroke(); }
      else if (P.dot) { const m = toMap(P.dot[0], P.dot[1]); c.beginPath(); c.arc(m[0], m[1], 4, 0, Math.PI * 2); c.fill(); if (P.label) { c.font = F(10, 600); c.textAlign = 'left'; c.fillText(P.label, m[0] + 6, m[1] + 3); } }
    }
    c.lineCap = 'butt';
    if (this.mapRange <= 80) for (const ap of new Set([...seen].map(r => r.apt))) {
      const a = W.airports.get(ap); if (!a || a.rws.reduce((m, r) => Math.max(m, r.len), 0) < (this.mapRange > 20 ? 1800 : 900)) continue;
      const p = W.toLocal(a.lat, a.lon), m = toMap(p.x, p.z);
      c.fillStyle = '#9fd0ff'; c.fillText(ap, m[0] + 6, m[1] - 4);
    }
    // ships, traffic, enemies
    c.fillStyle = '#6fb0ff';
    for (const sh of W.allShips()) { const m = toMap(sh.g.position.x, sh.g.position.z); c.fillRect(m[0] - 2, m[1] - 2, 4, 4); }
    c.fillStyle = '#e8e6dc';
    for (const t of W.allTraffic()) { const m = toMap(t.pos.x, t.pos.z); c.beginPath(); c.arc(m[0], m[1], 2.5, 0, Math.PI * 2); c.fill(); }
    if (s.combat) for (const e of s.combat.enemies) if (e.alive) { const m = toMap(e.pos.x, e.pos.z); c.fillStyle = e === s.combat.sel ? '#ffc14d' : '#ff5a4a'; c.beginPath(); c.moveTo(m[0], m[1] - 5); c.lineTo(m[0] + 4, m[1] + 4); c.lineTo(m[0] - 4, m[1] + 4); c.fill(); }
    for (const mk of s.mapMarks || []) { const m = toMap(mk.x, mk.z); c.fillStyle = mk.col; c.beginPath(); c.arc(m[0], m[1], 4, 0, Math.PI * 2); c.fill(); if (mk.label) { c.font = F(10, 600); c.textAlign = 'left'; c.fillText(mk.label, m[0] + 6, m[1] + 3); } }
    for (const t of s.torpedoes || []) { const m = toMap(t.p.x, t.p.z); c.fillStyle = t.owner === 'enemy' ? '#ff5a4a' : '#78dcff'; c.fillRect(m[0] - 1.5, m[1] - 1.5, 3, 3); }
    c.restore();
    // own aircraft
    c.fillStyle = YEL; c.beginPath(); c.moveTo(R, R - 9); c.lineTo(R + 7, R + 7); c.lineTo(R, R + 3); c.lineTo(R - 7, R + 7); c.closePath(); c.fill();
    // north pointer
    c.save(); c.translate(R, R); c.rotate(-hd); c.fillStyle = WHITE; c.font = B(13, 700); c.textAlign = 'center'; c.fillText('N', 0, -R / 2 - 6); c.restore();
    c.fillStyle = 'rgba(11,13,18,0.9)'; c.fillRect(0, 2 * R - 24, 2 * R, 24);
    c.fillStyle = WHITE; c.font = B(12, 600); c.textAlign = 'left'; c.fillText(this.mapRange + ' nm', 8, 2 * R - 8);
    c.fillStyle = DIM; c.font = F(11); c.textAlign = 'right'; c.fillText(`${g.lat.toFixed(3)} ${g.lon.toFixed(3)}`, 2 * R - 8, 2 * R - 8);
  }
}
