// Cockpit displays and round gauges, drawn live into canvases that the 3D cockpit maps onto its screens.
// Glass: PFD (Boeing, Airbus, Garmin G1000, Collins Pro Line), navigation display, engine pages (EICAS / ECAM /
// G1000 engine strip), FMS CDU, fighter MFD pages (radar, stores, situation), up-front control text.
// Analogue: airspeed, attitude, altimeter, VSI, heading, turn coordinator, engine and system dials.
import * as THREE from 'three';
import * as W from './world.js';

const D2R = Math.PI / 180, KT = 0.514444, FT = 0.3048;
const MONO = '"IBM Plex Mono", ui-monospace, monospace', SANS = '"Barlow", system-ui, sans-serif';
const fm = (s, w = 600) => `${w} ${s}px ${MONO}`, fs = (s, w = 600) => `${w} ${s}px ${SANS}`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad = (n, l) => String(Math.round(n)).padStart(l, '0');
const wrap360 = h => ((h % 360) + 360) % 360;
const MAG = '#ff5cf0', CYAN = '#3fe0f0', GRN = '#3dff7a', AMB = '#ffb52e', WHT = '#f2f4f6', RED = '#ff4a3a', GREY = '#8a929c';

// ---------- live values the displays read ----------
function vals(s) {
  const pl = s.plane, sp = pl.spec;
  const n = Math.max(1, Math.min(8, sp.eng.n || 1));
  const n1 = clamp(pl.n1 || 0, 0, 1.1);
  return {
    pl, sp, n,
    ias: (pl.ias || 0) / KT, alt: pl.pos.y / FT, vs: pl.vel.y / FT * 60, hdg: wrap360(pl.heading || 0), trk: wrap360(pl.track ?? pl.heading ?? 0),
    pitch: (pl.pitch || 0) / D2R, bank: (pl.bank || 0) / D2R, mach: pl.mach || 0, aoa: (pl.alpha || 0) / D2R, g: pl.nzAero || 1,
    gs: Math.hypot(pl.vel.x, pl.vel.z) / KT, n1: n1 * 100, egt: 380 + n1 * 520 + (pl.abPos || 0) * 120, n2: 55 + n1 * 45, thr: pl.thr || 0,
    ff: Math.max(0, (pl.ff || 0) * 3600), fuel: pl.fuel, fuelFrac: pl.fuel / sp.fuel, gear: pl.gearPos ?? 1, retract: !!sp.geo.gear.retract,
    flap: sp.aero.flapNames ? sp.aero.flapNames[pl.flapIdx] : String(sp.aero.flaps[pl.flapIdx] ?? 0), flapFrac: (pl.flapIdx || 0) / Math.max(1, sp.aero.flaps.length - 1),
    ap: pl.ap || {}, rpm: 700 + 2000 * n1, prop: sp.eng.type === 'turboprop', piston: sp.eng.type === 'piston', ab: pl.abPos || 0, rev: !!pl.reverser,
    agl: pl.agl ?? 9999, spd0: sp.perf.vs, vne: sp.perf.vne,
  };
}

// ---------- shared drawing pieces ----------
function attitude(c, v, x, y, w, h, o = {}) {
  const ppd = o.ppd || h / 40, sky = o.sky || '#2f7fd4', gnd = o.gnd || '#8a5a2c';
  c.save(); c.beginPath(); if (o.round) c.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0, 7); else c.rect(x, y, w, h); c.clip();
  c.translate(x + w / 2, y + h / 2); c.rotate(-v.bank * D2R); c.translate(0, v.pitch * ppd);
  const R = Math.hypot(w, h);
  c.fillStyle = sky; c.fillRect(-R, -R * 2, R * 2, R * 2); c.fillStyle = gnd; c.fillRect(-R, 0, R * 2, R * 2);
  c.strokeStyle = WHT; c.lineWidth = 2; c.beginPath(); c.moveTo(-R, 0); c.lineTo(R, 0); c.stroke();
  c.fillStyle = WHT; c.font = fm(Math.round(ppd * 1.6), 500); c.textAlign = 'right'; c.textBaseline = 'middle';
  for (let a = -30; a <= 30; a += 2.5) {
    if (!a) continue; const yy = -a * ppd, big = a % 10 === 0, mid = a % 5 === 0, hw = big ? w * 0.16 : mid ? w * 0.08 : w * 0.04;
    if (Math.abs(a - v.pitch) > 22) continue;
    c.lineWidth = 1.6; c.beginPath(); c.moveTo(-hw, yy); c.lineTo(hw, yy); c.stroke();
    if (big) { c.fillText(Math.abs(a), -hw - 4, yy); c.textAlign = 'left'; c.fillText(Math.abs(a), hw + 4, yy); c.textAlign = 'right'; }
  }
  c.restore();
  // bank scale
  c.save(); c.translate(x + w / 2, y + h / 2); c.strokeStyle = WHT; c.fillStyle = WHT; c.lineWidth = 2;
  const r = Math.min(w, h) * 0.42;
  for (const a of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) { const t = (a - 90) * D2R, l = Math.abs(a) % 30 === 0 ? 12 : 7; c.beginPath(); c.moveTo(Math.cos(t) * r, Math.sin(t) * r); c.lineTo(Math.cos(t) * (r + l), Math.sin(t) * (r + l)); c.stroke(); }
  c.beginPath(); c.moveTo(0, -r); c.lineTo(-6, -r - 10); c.lineTo(6, -r - 10); c.closePath(); c.fill();
  c.rotate(-v.bank * D2R); c.fillStyle = o.ptr || WHT; c.beginPath(); c.moveTo(0, -r + 2); c.lineTo(-7, -r + 13); c.lineTo(7, -r + 13); c.closePath(); c.fill();
  c.restore();
  // aircraft symbol
  c.save(); c.translate(x + w / 2, y + h / 2);
  const sym = o.sym || 'boeing', s = Math.min(w, h);
  if (sym === 'airbus') { c.fillStyle = '#111'; c.strokeStyle = '#ffe23a'; c.lineWidth = 3; for (const k of [-1, 1]) { c.fillRect(k * s * 0.12 - (k < 0 ? s * 0.1 : 0), -3, s * 0.1, 6); c.strokeRect(k * s * 0.12 - (k < 0 ? s * 0.1 : 0), -3, s * 0.1, 6); } c.fillRect(-4, -4, 8, 8); c.strokeRect(-4, -4, 8, 8); }
  else if (sym === 'g1000') { c.fillStyle = '#ffd400'; c.strokeStyle = '#000'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, 0); c.lineTo(-s * 0.2, s * 0.07); c.lineTo(-s * 0.08, s * 0.07); c.closePath(); c.fill(); c.stroke(); c.beginPath(); c.moveTo(0, 0); c.lineTo(s * 0.2, s * 0.07); c.lineTo(s * 0.08, s * 0.07); c.closePath(); c.fill(); c.stroke(); }
  else { c.fillStyle = '#000'; c.strokeStyle = WHT; c.lineWidth = 2.5; for (const k of [-1, 1]) { c.beginPath(); c.moveTo(k * s * 0.08, -3); c.lineTo(k * s * 0.22, -3); c.lineTo(k * s * 0.22, 3); c.lineTo(k * s * 0.11, 3); c.lineTo(k * s * 0.11, 14); c.lineTo(k * s * 0.08, 14); c.closePath(); c.fill(); c.stroke(); } c.fillRect(-4, -4, 8, 8); c.strokeRect(-4, -4, 8, 8); }
  c.restore();
}
function tape(c, x, y, w, h, val, step, label, left, o = {}) {
  c.save(); c.fillStyle = o.bg || 'rgba(70,76,86,0.88)'; c.fillRect(x, y, w, h);
  c.beginPath(); c.rect(x, y, w, h); c.clip();
  const ppu = h / (o.span || step * 6), cy = y + h / 2;
  c.strokeStyle = WHT; c.fillStyle = WHT; c.lineWidth = 2; c.font = fm(o.fs || 15, 500); c.textBaseline = 'middle'; c.textAlign = left ? 'right' : 'left';
  const minor = o.minor || step / 2;
  for (let v = Math.floor((val - (o.span || step * 6)) / minor) * minor; v <= val + (o.span || step * 6); v += minor) {
    if (o.min != null && v < o.min) continue;
    const yy = cy - (v - val) * ppu, major = Math.abs(v % step) < 1e-6;
    c.beginPath(); if (left) { c.moveTo(x + w, yy); c.lineTo(x + w - (major ? 12 : 7), yy); } else { c.moveTo(x, yy); c.lineTo(x + (major ? 12 : 7), yy); } c.stroke();
    if (major) c.fillText(o.fmt ? o.fmt(v) : v, left ? x + w - 16 : x + 16, yy);
  }
  if (o.red) { c.fillStyle = RED; const y1 = cy - (o.red - val) * ppu; c.fillRect(left ? x + w - 5 : x, y1, 5, y + h - y1); }
  if (o.bug != null) { const by = clamp(cy - (o.bug - val) * ppu, y + 4, y + h - 4); c.fillStyle = o.bugCol || MAG; c.fillRect(left ? x + w - 10 : x, by - 7, 10, 14); }
  c.restore();
  // readout
  const bw = w * 0.86, bx = left ? x + 2 : x + w - bw - 2;
  c.fillStyle = '#000'; c.strokeStyle = o.boxCol || WHT; c.lineWidth = 2;
  c.beginPath(); c.rect(bx, cy - 18, bw, 36); c.fill(); c.stroke();
  c.fillStyle = o.valCol || WHT; c.font = fm((o.fs || 15) + 7, 700); c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(o.fmt ? o.fmt(val, true) : Math.round(val), bx + bw / 2, cy + 1);
  if (label) { c.font = fm(13, 600); c.fillStyle = o.labCol || CYAN; c.fillText(label, x + w / 2, y - 10); }
}
function rose(c, cx, cy, r, hdg, o = {}) { // compass card, heading up
  c.save(); c.translate(cx, cy); c.strokeStyle = WHT; c.fillStyle = WHT; c.lineWidth = 2; c.textAlign = 'center'; c.textBaseline = 'middle';
  if (o.arc) { c.beginPath(); c.arc(0, 0, r, Math.PI * 1.17, Math.PI * 1.83); c.stroke(); } else { c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke(); }
  for (let a = 0; a < 360; a += 5) {
    const t = (a - hdg - 90) * D2R; if (o.arc && Math.sin(t) > -0.45) continue;
    const l = a % 10 === 0 ? 12 : 6; c.beginPath(); c.moveTo(Math.cos(t) * r, Math.sin(t) * r); c.lineTo(Math.cos(t) * (r - l), Math.sin(t) * (r - l)); c.stroke();
    if (a % 30 === 0) { c.save(); c.translate(Math.cos(t) * (r - 26), Math.sin(t) * (r - 26)); c.rotate(t + Math.PI / 2); c.font = fm(o.fs || 16, 600); c.fillText(a === 0 ? 'N' : a === 90 ? 'E' : a === 180 ? 'S' : a === 270 ? 'W' : a / 10, 0, 0); c.restore(); }
  }
  if (o.bug != null) { const t = (o.bug - hdg - 90) * D2R; c.fillStyle = MAG; c.save(); c.rotate(t + Math.PI / 2); c.fillRect(-8, -r - 2, 16, 9); c.restore(); }
  c.restore();
}
function box(c, x, y, w, h, txt, col = WHT, f = 16, bg = '#000', border = col) {
  c.fillStyle = bg; c.fillRect(x, y, w, h); c.strokeStyle = border; c.lineWidth = 1.5; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  c.fillStyle = col; c.font = fm(f, 600); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, x + w / 2, y + h / 2 + 1);
}
function arcGauge(c, cx, cy, r, frac, txt, o = {}) { // EICAS-style partial dial with a digital readout
  const a0 = Math.PI * 0.75, a1 = Math.PI * 0.75 + Math.PI * 1.25 * clamp(frac, 0, 1.1);
  c.save(); c.lineWidth = 3; c.strokeStyle = WHT; c.beginPath(); c.arc(cx, cy, r, a0, Math.PI * 2.0); c.stroke();
  if (o.red != null) { c.strokeStyle = RED; c.beginPath(); c.arc(cx, cy, r, Math.PI * 0.75 + Math.PI * 1.25 * o.red, Math.PI * 2.0); c.stroke(); }
  c.fillStyle = o.fill || 'rgba(150,160,170,0.35)'; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, r - 2, a0, a1); c.closePath(); c.fill();
  c.strokeStyle = o.needle || WHT; c.lineWidth = 3; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r); c.stroke();
  c.fillStyle = '#000'; c.strokeStyle = WHT; c.lineWidth = 1.5; c.fillRect(cx + 2, cy - r * 0.55, r * 1.05, r * 0.5); c.strokeRect(cx + 2, cy - r * 0.55, r * 1.05, r * 0.5);
  c.fillStyle = o.col || WHT; c.font = fm(Math.round(r * 0.36), 700); c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText(txt, cx + r * 1.02, cy - r * 0.3);
  c.restore();
}
function bar(c, x, y, w, h, frac, col = GRN, lab) {
  c.fillStyle = '#1a1d22'; c.fillRect(x, y, w, h); c.fillStyle = col; const f = clamp(frac, 0, 1); c.fillRect(x, y + h * (1 - f), w, h * f);
  c.strokeStyle = WHT; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  if (lab) { c.fillStyle = WHT; c.font = fm(12, 600); c.textAlign = 'center'; c.textBaseline = 'top'; c.fillText(lab, x + w / 2, y + h + 4); }
}

// nearby airports for map pages (refreshed every few seconds)
let aptCache = { t: 0, list: [] };
function nearbyAirports(pl) {
  const now = performance.now();
  if (now - aptCache.t > 4000) {
    aptCache.t = now; const g = W.toGeo(pl.pos.x, pl.pos.z), list = [];
    for (const a of W.airports.values()) { const d = W.distGeo(g, a); if (d < 150000) list.push({ id: a.ident, lat: a.lat, lon: a.lon, d }); }
    list.sort((a, b) => a.d - b.d); aptCache.list = list.slice(0, 30);
  }
  return aptCache.list;
}
// convert a world position to (range nm, relative bearing deg) from the aircraft
function relPolar(pl, p) { const dx = p.x - pl.pos.x, dz = p.z - pl.pos.z, d = Math.hypot(dx, dz); const brg = Math.atan2(dx, -dz) / D2R; return { nm: d / 1852, rel: ((brg - pl.heading + 540) % 360) - 180, d }; }

// ---------- glass displays ----------
const PAGES = {
  pfd(c, W_, H_, s, o) {
    const v = vals(s), st = o.style || 'boeing', ab = st === 'airbus';
    c.fillStyle = '#000'; c.fillRect(0, 0, W_, H_);
    if (st === 'g1000' || st === 'g3x') { // full-screen attitude with tapes overlaid and an HSI below
      attitude(c, v, 0, 0, W_, H_ * 0.72, { ppd: H_ / 50, sym: 'g1000', sky: '#1d6fd1', gnd: '#7a4e1e' });
      tape(c, W_ * 0.14, H_ * 0.1, W_ * 0.13, H_ * 0.52, v.ias, 10, '', true, { span: 60, red: 0, fmt: x => Math.max(0, Math.round(x)), bg: 'rgba(40,44,52,0.6)' });
      tape(c, W_ * 0.72, H_ * 0.1, W_ * 0.15, H_ * 0.52, v.alt, 100, '', false, { span: 600, minor: 20, fmt: (x, b) => b ? Math.round(x / 10) * 10 : x, bg: 'rgba(40,44,52,0.6)', fs: 13 });
      c.fillStyle = 'rgba(0,0,0,0.85)'; c.fillRect(0, H_ * 0.72, W_, H_ * 0.28);
      rose(c, W_ / 2, H_ * 0.72 + H_ * 0.28 + H_ * 0.02, H_ * 0.26, v.hdg, { fs: 12 });
      box(c, W_ / 2 - 28, H_ * 0.73, 56, 22, pad(v.hdg, 3) + '°', WHT, 14);
      c.fillStyle = '#2a3340'; c.fillRect(0, 0, W_, 22); c.fillStyle = CYAN; c.font = fm(12, 600); c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText('NAV1 113.90  108.00', 6, 11); c.textAlign = 'right'; c.fillStyle = MAG; c.fillText('GPS  ENR', W_ - 6, 11);
      c.fillStyle = WHT; c.textAlign = 'left'; c.font = fm(12, 600); c.fillText('TAS ' + Math.round(v.gs) + 'KT', 6, H_ * 0.69); c.textAlign = 'right'; c.fillText('OAT 12°C', W_ - 6, H_ * 0.69);
      return;
    }
    const ax = W_ * 0.2, aw = W_ * 0.58, ay = H_ * 0.16, ah = H_ * 0.58;
    attitude(c, v, ax, ay, aw, ah, { ppd: ah / 40, sym: ab ? 'airbus' : 'boeing', sky: ab ? '#1f8fe6' : '#2f7fd4', gnd: ab ? '#8b4f1f' : '#8a5a2c', ptr: ab ? '#ffe23a' : WHT });
    tape(c, W_ * 0.03, ay, W_ * 0.14, ah, v.ias, ab ? 10 : 20, ab ? '' : 'KT', true, { span: ab ? 80 : 120, minor: ab ? 10 : 10, red: v.spd0 * 0.92, bug: v.ap.at ? v.ap.spd : null, fmt: x => Math.max(0, Math.round(x)), boxCol: ab ? '#ffe23a' : WHT });
    tape(c, W_ * 0.8, ay, W_ * 0.15, ah, v.alt, ab ? 100 : 200, ab ? '' : 'FT', false, { span: ab ? 800 : 1200, minor: ab ? 100 : 100, bug: v.ap.on ? v.ap.alt / FT : null, fmt: (x, b) => b ? Math.round(x / 20) * 20 : Math.round(x), fs: 13, boxCol: ab ? '#ffe23a' : WHT, valCol: ab ? GRN : WHT });
    // vertical speed
    const vx = W_ * 0.955, vy = ay + ah / 2; c.strokeStyle = GREY; c.lineWidth = 2; c.beginPath(); c.moveTo(vx, ay + 10); c.lineTo(vx, ay + ah - 10); c.stroke();
    const vsy = vy - clamp(Math.sign(v.vs) * Math.sqrt(Math.abs(v.vs) / 6000), -1, 1) * ah * 0.44;
    c.strokeStyle = ab ? GRN : WHT; c.lineWidth = 3; c.beginPath(); c.moveTo(W_, vy); c.lineTo(vx, vsy); c.stroke();
    if (Math.abs(v.vs) > 400) { c.fillStyle = ab ? GRN : WHT; c.font = fm(13, 600); c.textAlign = 'center'; c.fillText(Math.round(v.vs / 100), vx, v.vs > 0 ? ay - 4 : ay + ah + 14); }
    // heading
    if (ab) { tape2h(c, ax, ay + ah + 8, aw, H_ * 0.09, v.hdg); }
    else { c.save(); c.beginPath(); c.rect(0, ay + ah + 4, W_, H_ - ay - ah); c.clip(); rose(c, W_ / 2, ay + ah + H_ * 0.42, H_ * 0.36, v.hdg, { arc: true, bug: v.ap.on ? v.ap.hdg : null, fs: 14 }); c.restore(); box(c, W_ / 2 - 30, ay + ah + 6, 60, 24, pad(v.hdg, 3), WHT, 16); }
    // flight mode annunciator
    c.fillStyle = '#000'; c.fillRect(0, 0, W_, H_ * 0.12); c.strokeStyle = GREY; c.lineWidth = 1;
    const cells = ab ? [v.ap.at ? 'SPEED' : 'MAN', v.ap.on ? 'ALT' : '', v.ap.on ? 'HDG' : '', v.ap.on ? 'AP1' : '', v.ap.at ? 'A/THR' : '']
      : [v.ap.at ? 'MCP SPD' : '', v.ap.on ? 'HDG SEL' : '', v.ap.on ? 'ALT HOLD' : ''];
    const cw = W_ / cells.length;
    cells.forEach((t, i) => { if (i) { c.beginPath(); c.moveTo(i * cw, 4); c.lineTo(i * cw, H_ * 0.11); c.stroke(); } c.fillStyle = GRN; c.font = fm(15, 600); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, i * cw + cw / 2, H_ * 0.06); });
    if (!ab && v.ap.on) { c.fillStyle = GRN; c.font = fm(20, 700); c.textAlign = 'center'; c.fillText('A/P', ax + aw / 2, ay + 18); }
    c.fillStyle = WHT; c.font = fm(15, 600); c.textAlign = 'left'; c.fillText(v.mach >= 0.4 ? '.' + pad(v.mach * 1000, 3) : 'GS ' + Math.round(v.gs), W_ * 0.03, ay + ah + 20);
    if (v.agl < 2500) { c.fillStyle = ab ? GRN : WHT; c.font = fm(20, 700); c.textAlign = 'center'; c.fillText(Math.max(0, Math.round(v.agl / FT)), ax + aw / 2, ay + ah - 26); }
  },
  nd(c, W_, H_, s, o) {
    const v = vals(s), pl = v.pl; c.fillStyle = '#000'; c.fillRect(0, 0, W_, H_);
    const cx = W_ / 2, cy = H_ * 0.84, r = H_ * 0.72, range = o.range || 40;
    rose(c, cx, cy, r, v.hdg, { arc: true, bug: v.ap.on ? v.ap.hdg : null, fs: 15 });
    c.strokeStyle = 'rgba(255,255,255,0.45)'; c.setLineDash([6, 6]); c.beginPath(); c.arc(cx, cy, r / 2, Math.PI * 1.17, Math.PI * 1.83); c.stroke(); c.setLineDash([]);
    c.fillStyle = WHT; c.font = fm(12, 500); c.textAlign = 'right'; c.fillText(range / 2, cx - r / 2 * 0.55, cy - r / 2 * 0.82);
    // airports
    const g = W.toGeo(pl.pos.x, pl.pos.z);
    for (const a of nearbyAirports(pl)) {
      const p = W.toLocal(a.lat, a.lon), q = relPolar(pl, p); if (q.nm > range || Math.abs(q.rel) > 70) continue;
      const rr = q.nm / range * r, x = cx + Math.sin(q.rel * D2R) * rr, y = cy - Math.cos(q.rel * D2R) * rr;
      c.strokeStyle = CYAN; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 6, 0, 7); c.stroke(); c.fillStyle = CYAN; c.font = fm(12, 600); c.textAlign = 'left'; c.fillText(a.id, x + 9, y + 4);
    }
    void g;
    // traffic (TCAS) and contacts
    for (const t of (s.contacts || [])) {
      const q = relPolar(pl, t.pos); if (q.nm > range || Math.abs(q.rel) > 70) continue;
      const rr = q.nm / range * r, x = cx + Math.sin(q.rel * D2R) * rr, y = cy - Math.cos(q.rel * D2R) * rr;
      if (t.kind !== 'air') continue;
      const dAlt = (t.pos.y - pl.pos.y) / FT / 100, near = q.nm < 6 && Math.abs(dAlt) < 12;
      c.fillStyle = near ? AMB : WHT; c.strokeStyle = c.fillStyle; c.beginPath(); c.moveTo(x, y - 7); c.lineTo(x + 6, y); c.lineTo(x, y + 7); c.lineTo(x - 6, y); c.closePath(); near ? c.fill() : c.stroke();
      c.font = fm(11, 600); c.textAlign = 'center'; c.fillText((dAlt >= 0 ? '+' : '-') + pad(Math.abs(dAlt), 2), x, y + (dAlt >= 0 ? -10 : 18));
    }
    // track line and aircraft symbol
    const tr = ((v.trk - v.hdg + 540) % 360 - 180) * D2R;
    c.strokeStyle = WHT; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(tr) * r, cy - Math.cos(tr) * r); c.stroke();
    c.strokeStyle = '#ffe23a'; c.lineWidth = 3; c.beginPath(); c.moveTo(cx, cy - 16); c.lineTo(cx, cy + 14); c.moveTo(cx - 12, cy - 2); c.lineTo(cx + 12, cy - 2); c.moveTo(cx - 5, cy + 12); c.lineTo(cx + 5, cy + 12); c.stroke();
    // corner data
    c.fillStyle = WHT; c.font = fm(14, 600); c.textAlign = 'left'; c.textBaseline = 'top';
    c.fillText('GS ' + Math.round(v.gs) + '  TAS ' + Math.round(v.gs), 8, 8);
    c.fillText('270°/12', 8, 28);
    c.textAlign = 'right'; c.fillStyle = MAG; c.fillText(nearbyAirports(pl)[0]?.id || '----', W_ - 8, 8);
    c.fillStyle = WHT; c.fillText(((nearbyAirports(pl)[0]?.d || 0) / 1852).toFixed(1) + ' NM', W_ - 8, 28);
    c.fillStyle = GRN; c.textAlign = 'left'; c.textBaseline = 'bottom'; c.fillText('MAP ' + range, 8, H_ - 6);
  },
  eicas(c, W_, H_, s, o) {
    const v = vals(s), st = o.style || 'boeing'; c.fillStyle = '#000'; c.fillRect(0, 0, W_, H_);
    const n = Math.min(4, v.n), cols = n, cw = W_ * (st === 'airbus' ? 0.62 : 0.7) / cols, r = Math.min(cw * 0.36, H_ * 0.11);
    const label = (t, x, y) => { c.fillStyle = CYAN; c.font = fm(14, 600); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x, y); };
    for (let i = 0; i < n; i++) {
      const x = cw * (i + 0.5) + 6;
      if (v.prop) {
        arcGauge(c, x, H_ * 0.14, r, v.n1 / 105, Math.round(v.n1) + '%', { red: 1.0 });
        arcGauge(c, x, H_ * 0.37, r, (v.egt - 200) / 800, Math.round(v.egt), { red: 0.95 });
      } else {
        arcGauge(c, x, H_ * 0.14, r, v.n1 / 110, (v.n1).toFixed(1), { red: 0.95, col: st === 'airbus' ? GRN : WHT });
        arcGauge(c, x, H_ * 0.37, r, (v.egt - 200) / 900, Math.round(v.egt), { red: 0.92, col: st === 'airbus' ? GRN : WHT });
      }
      c.fillStyle = st === 'airbus' ? GRN : WHT; c.font = fm(15, 600); c.textAlign = 'center'; c.fillText(v.n2.toFixed(1), x, H_ * 0.55); c.fillText((v.ff / v.n * 2.2 / 1000).toFixed(1), x, H_ * 0.61);
    }
    label(v.prop ? 'TRQ' : 'N1', W_ * 0.04, H_ * 0.14); label(v.prop ? 'ITT' : 'EGT', W_ * 0.04, H_ * 0.37); label(v.prop ? 'NG' : 'N2', W_ * 0.04, H_ * 0.55); label('FF', W_ * 0.04, H_ * 0.61);
    // right column: fuel, flaps, gear
    const rx = W_ * (st === 'airbus' ? 0.68 : 0.76);
    c.fillStyle = CYAN; c.font = fm(14, 600); c.textAlign = 'left'; c.fillText(st === 'airbus' ? 'FOB:' : 'TOTAL FUEL', rx, H_ * 0.08);
    c.fillStyle = GRN; c.font = fm(20, 700); c.fillText(Math.round(v.fuel / 10) * 10 + ' KG', rx, H_ * 0.15);
    c.fillStyle = CYAN; c.font = fm(14, 600); c.fillText('FLAPS', rx, H_ * 0.26);
    c.strokeStyle = WHT; c.lineWidth = 2; c.strokeRect(rx, H_ * 0.29, W_ * 0.05, H_ * 0.22); c.fillStyle = MAG; c.fillRect(rx + 2, H_ * 0.29 + 2, W_ * 0.05 - 4, (H_ * 0.22 - 4) * v.flapFrac);
    c.fillStyle = GRN; c.font = fm(18, 700); c.fillText(v.flap, rx + W_ * 0.07, H_ * 0.4);
    if (v.retract) {
      c.fillStyle = CYAN; c.font = fm(14, 600); c.fillText('GEAR', rx, H_ * 0.6);
      const dn = v.gear > 0.99, up = v.gear < 0.01, col = dn ? GRN : up ? GREY : AMB, t = dn ? 'DN' : up ? 'UP' : '';
      const bx = (x, y) => { c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(x, y, 38, 24); c.fillStyle = col; c.font = fm(14, 700); c.textAlign = 'center'; c.fillText(t, x + 19, y + 13); c.textAlign = 'left'; };
      bx(rx + 22, H_ * 0.64); bx(rx, H_ * 0.72); bx(rx + 44, H_ * 0.72);
    }
    // memo / alerts
    c.fillStyle = '#20242a'; c.fillRect(0, H_ * 0.68, W_ * 0.66, 2);
    const msgs = [];
    if (v.pl.parking) msgs.push(['PARKING BRAKE', AMB]);
    if (v.fuelFrac < 0.08) msgs.push(['FUEL LOW', AMB]);
    if (v.pl.spoiler) msgs.push(['SPEEDBRAKE EXTENDED', AMB]);
    if (v.ap.on) msgs.push([st === 'airbus' ? 'AP 1 ENGD' : 'AUTOPILOT', GRN]);
    if (v.rev) msgs.push(['REV', GRN]);
    msgs.forEach(([t, col], i) => { c.fillStyle = col; c.font = fm(15, 600); c.textAlign = 'left'; c.fillText(t, 10, H_ * 0.74 + i * 20); });
  },
  sd(c, W_, H_, s) { // Airbus lower ECAM / Boeing lower DU: a systems page with doors, temps and engines' secondary data
    const v = vals(s); c.fillStyle = '#000'; c.fillRect(0, 0, W_, H_);
    c.fillStyle = WHT; c.font = fm(16, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ENGINE', W_ / 2, 18);
    for (let i = 0; i < Math.min(4, v.n); i++) {
      const x = W_ * (0.2 + 0.6 * i / Math.max(1, Math.min(4, v.n) - 1 || 1));
      c.fillStyle = CYAN; c.font = fm(13, 600); c.fillText('OIL P', x, H_ * 0.2); c.fillStyle = GRN; c.font = fm(18, 700); c.fillText(Math.round(30 + v.n1 * 0.4), x, H_ * 0.27);
      c.fillStyle = CYAN; c.font = fm(13, 600); c.fillText('OIL T', x, H_ * 0.38); c.fillStyle = GRN; c.font = fm(18, 700); c.fillText(Math.round(60 + v.n1 * 0.6), x, H_ * 0.45);
      c.fillStyle = CYAN; c.font = fm(13, 600); c.fillText('VIB', x, H_ * 0.56); c.fillStyle = GRN; c.font = fm(18, 700); c.fillText((0.3 + v.n1 / 100).toFixed(1), x, H_ * 0.63);
    }
    c.strokeStyle = GREY; c.lineWidth = 1; c.beginPath(); c.moveTo(0, H_ * 0.78); c.lineTo(W_, H_ * 0.78); c.stroke();
    c.fillStyle = GRN; c.font = fm(14, 600); c.textAlign = 'left'; c.fillText('TAT +12 °C', 10, H_ * 0.85); c.fillText('SAT ' + Math.round(15 - v.alt * 0.00198) + ' °C', 10, H_ * 0.93);
    c.textAlign = 'right'; c.fillText(new Date().toISOString().slice(11, 16) + ' UTC', W_ - 10, H_ * 0.85); c.fillText('GW ' + Math.round((v.sp.empty + v.fuel) / 1000) + ' T', W_ - 10, H_ * 0.93);
  },
  g1000mfd(c, W_, H_, s) { // engine strip at left, moving map
    const v = vals(s), pl = v.pl; c.fillStyle = '#0b1a0e'; c.fillRect(0, 0, W_, H_);
    const sx = W_ * 0.2; c.fillStyle = '#000'; c.fillRect(0, 0, sx, H_);
    const row = (lab, val, frac, y, col = GRN) => { c.fillStyle = WHT; c.font = fm(11, 600); c.textAlign = 'left'; c.fillText(lab, 6, y); c.textAlign = 'right'; c.fillText(val, sx - 6, y); c.fillStyle = '#222'; c.fillRect(6, y + 4, sx - 12, 6); c.fillStyle = col; c.fillRect(6, y + 4, (sx - 12) * clamp(frac, 0, 1), 6); };
    c.fillStyle = WHT; c.font = fm(12, 700); c.textAlign = 'center'; c.fillText('RPM', sx / 2, 18);
    c.save(); c.translate(sx / 2, 62); c.strokeStyle = GRN; c.lineWidth = 6; c.beginPath(); c.arc(0, 0, 34, Math.PI, Math.PI * 1.85); c.stroke(); c.strokeStyle = RED; c.beginPath(); c.arc(0, 0, 34, Math.PI * 1.88, Math.PI * 2); c.stroke();
    const a = Math.PI + Math.PI * clamp((v.rpm - 500) / 2300, 0, 1); c.strokeStyle = WHT; c.lineWidth = 3; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * 32, Math.sin(a) * 32); c.stroke(); c.restore();
    c.fillStyle = WHT; c.font = fm(16, 700); c.fillText(Math.round(v.rpm / 10) * 10, sx / 2, 84);
    row('FFLOW GPH', (v.ff / 2.8).toFixed(1), v.ff / 50, 110); row('OIL PRES', Math.round(30 + v.n1 * 0.5), 0.6, 140); row('OIL TEMP', Math.round(150 + v.n1 * 0.5), 0.55, 170); row('EGT', Math.round(v.egt * 1.8 + 32), 0.6, 200); row('VAC', '5.0', 0.5, 230);
    row('FUEL QTY GAL', Math.round(v.fuel / 2.72), v.fuelFrac, 262); row('', '', v.fuelFrac, 280);
    // map
    const cx = sx + (W_ - sx) / 2, cy = H_ * 0.6, sc = (H_ * 0.45) / 20;
    c.save(); c.beginPath(); c.rect(sx, 0, W_ - sx, H_); c.clip();
    c.strokeStyle = 'rgba(120,170,120,0.25)'; for (let i = 1; i < 5; i++) { c.beginPath(); c.arc(cx, cy, i * 5 * sc, 0, 7); c.stroke(); }
    for (const ap of nearbyAirports(pl)) { const q = relPolar(pl, W.toLocal(ap.lat, ap.lon)); if (q.nm > 25) continue; const x = cx + Math.sin(q.rel * D2R) * q.nm * sc, y = cy - Math.cos(q.rel * D2R) * q.nm * sc; c.fillStyle = MAG; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); c.fillStyle = WHT; c.font = fm(11, 600); c.textAlign = 'left'; c.fillText(ap.id, x + 7, y + 4); }
    for (const t of (s.contacts || [])) { if (t.kind !== 'air') continue; const q = relPolar(pl, t.pos); if (q.nm > 25) continue; const x = cx + Math.sin(q.rel * D2R) * q.nm * sc, y = cy - Math.cos(q.rel * D2R) * q.nm * sc; c.fillStyle = CYAN; c.beginPath(); c.moveTo(x, y - 6); c.lineTo(x + 5, y); c.lineTo(x, y + 6); c.lineTo(x - 5, y); c.fill(); }
    c.fillStyle = WHT; c.beginPath(); c.moveTo(cx, cy - 12); c.lineTo(cx + 8, cy + 8); c.lineTo(cx, cy + 3); c.lineTo(cx - 8, cy + 8); c.closePath(); c.fill();
    c.restore();
    c.fillStyle = '#27323c'; c.fillRect(sx, 0, W_ - sx, 20); c.fillStyle = WHT; c.font = fm(12, 600); c.textAlign = 'left'; c.fillText('MAP - NAVIGATION MAP', sx + 6, 14); c.textAlign = 'right'; c.fillText('20NM', W_ - 6, 14);
  },
  cdu(c, W_, H_, s) {
    const v = vals(s); c.fillStyle = '#05070a'; c.fillRect(0, 0, W_, H_);
    const apt = nearbyAirports(v.pl)[0]?.id || 'KSFO';
    const lines = [['   PERF INIT     1/2', WHT], ['GW/CRZ CG        TRIP/CRZ ALT', GREY], [Math.round((v.sp.empty + v.fuel) / 100) / 10 + '/ 24.0%    FL' + pad(v.sp.perf.cruiseAlt / 100, 3), GRN], ['FUEL              COST INDEX', GREY], [(v.fuel / 1000).toFixed(1) + ' CALC          35', GRN], ['ZFW               MIN FUEL TEMP', GREY], [Math.round(v.sp.empty / 100) / 10 + '              -37°C', GRN], ['RESERVES          CRZ WIND', GREY], ['3.2             270°/012', GRN], ['ORIGIN', GREY], [apt, WHT], ['------------------------', GREY], ['<INDEX         N1 LIMIT>', WHT]];
    c.font = fm(Math.round(H_ / 15), 600); c.textAlign = 'left'; c.textBaseline = 'top';
    lines.forEach(([t, col], i) => { c.fillStyle = col; c.fillText(t, 6, 4 + i * H_ / 13.5); });
  },
  // ---- fighter MFD pages
  radar(c, W_, H_, s, o) {
    const pl = s.plane, cs = s.combat; c.fillStyle = '#030803'; c.fillRect(0, 0, W_, H_);
    const m = 34, x0 = m, x1 = W_ - m, y0 = m, y1 = H_ - m, range = (s.radarRange || 40);
    c.strokeStyle = 'rgba(80,255,120,0.35)'; c.lineWidth = 1;
    for (let i = 1; i < 4; i++) { const y = y0 + (y1 - y0) * i / 4; c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke(); }
    for (const a of [-30, 0, 30]) { const x = x0 + (x1 - x0) * (a + 60) / 120; c.beginPath(); c.moveTo(x, y0); c.lineTo(x, y1); c.stroke(); }
    c.strokeStyle = GRN; c.lineWidth = 2; c.strokeRect(x0, y0, x1 - x0, y1 - y0);
    // sweep line
    const t = performance.now() / 1000, sw = Math.sin(t * 1.6) * 60, sx = x0 + (x1 - x0) * (sw + 60) / 120;
    c.strokeStyle = 'rgba(120,255,150,0.5)'; c.beginPath(); c.moveTo(sx, y0); c.lineTo(sx, y1); c.stroke();
    for (const k of (s.contacts || [])) {
      if (k.kind !== 'air' && !o.gm) continue; if (k.kind === 'air' && o.gm) continue;
      const q = relPolar(pl, k.pos); if (q.nm > range || Math.abs(q.rel) > 60) continue;
      const x = x0 + (x1 - x0) * (q.rel + 60) / 120, y = y1 - (y1 - y0) * q.nm / range, sel = cs && k.ref === cs.sel;
      c.fillStyle = k.hostile ? '#ff6a50' : GRN; c.strokeStyle = c.fillStyle;
      if (sel) { c.lineWidth = 2; c.strokeRect(x - 9, y - 9, 18, 18); if (cs.locked) { c.beginPath(); c.moveTo(x - 14, y); c.lineTo(x, y - 14); c.lineTo(x + 14, y); c.lineTo(x, y + 14); c.closePath(); c.stroke(); } }
      c.fillRect(x - 5, y - 5, 10, 10);
      if (k.vel && k.kind === 'air') { const hv = Math.atan2(k.vel.x, -k.vel.z) / D2R - pl.heading; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.sin(hv * D2R) * 16, y - Math.cos(hv * D2R) * 16); c.stroke(); }
      c.font = fm(11, 600); c.textAlign = 'left'; c.fillText(Math.round(k.pos.y / FT / 1000), x + 8, y + 12);
    }
    c.fillStyle = GRN; c.font = fm(14, 700); c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText(range, 6, y0 + 10); c.fillText(o.gm ? 'GM' : 'CRM', x0 + 6, 16); c.fillText('RWS', x0 + 60, 16); c.textAlign = 'right'; c.fillText('A4  4B', x1 - 4, 16);
    const osb = ['FCR', 'SMS', 'HSD', 'SWAP'];
    osb.forEach((t, i) => { c.textAlign = 'center'; c.fillText(t, x0 + (x1 - x0) * (i + 0.5) / 4, H_ - 14); });
    if (cs && cs.sel) { c.textAlign = 'left'; c.fillText((cs.selDist / 1852).toFixed(1) + 'NM ' + (cs.locked ? 'STT' : 'TWS'), x0 + 4, y1 - 12); }
  },
  sms(c, W_, H_, s) {
    const v = vals(s), cs = s.combat; c.fillStyle = '#030803'; c.fillRect(0, 0, W_, H_);
    c.strokeStyle = GRN; c.fillStyle = GRN; c.lineWidth = 2; c.font = fm(15, 700); c.textAlign = 'center'; c.textBaseline = 'middle';
    // aircraft planform
    c.save(); c.translate(W_ / 2, H_ * 0.48); c.beginPath(); c.moveTo(0, -H_ * 0.3); c.lineTo(W_ * 0.05, -H_ * 0.12); c.lineTo(W_ * 0.38, H_ * 0.08); c.lineTo(W_ * 0.38, H_ * 0.13); c.lineTo(W_ * 0.06, H_ * 0.1); c.lineTo(W_ * 0.13, H_ * 0.28); c.lineTo(-W_ * 0.13, H_ * 0.28); c.lineTo(-W_ * 0.06, H_ * 0.1); c.lineTo(-W_ * 0.38, H_ * 0.13); c.lineTo(-W_ * 0.38, H_ * 0.08); c.lineTo(-W_ * 0.05, -H_ * 0.12); c.closePath(); c.stroke(); c.restore();
    if (cs && cs.ammo) {
      const a = cs.ammo, w = v.sp.weapons || {};
      const names = { ir: (w.missiles || []).find(m => m.t === 'ir')?.name || 'IR', radar: (w.missiles || []).find(m => m.t === 'radar')?.name || 'RDR', agm: (w.missiles || []).find(m => m.t === 'agm')?.name || 'AGM' };
      const list = [['ir', a.ir], ['radar', a.radar], ['agm', a.agm], ['bomb', a.bomb]].filter(e => e[1] > 0);
      list.forEach(([k, n], i) => { const sel = cs.wpn === k; const y = H_ * 0.2 + i * 30; c.fillStyle = sel ? '#000' : GRN; if (sel) { c.fillStyle = GRN; c.fillRect(W_ * 0.04, y - 12, W_ * 0.4, 24); c.fillStyle = '#000'; } c.textAlign = 'left'; c.fillText(n + ' ' + (k === 'bomb' ? (w.bombs?.name || 'BOMB') : names[k]), W_ * 0.05, y); });
      c.fillStyle = GRN; c.textAlign = 'center'; c.fillText('GUN ' + a.gun, W_ / 2, H_ * 0.82); c.fillText('CHAFF/FLR ' + a.flares, W_ / 2, H_ * 0.9);
    }
    c.textAlign = 'center'; c.fillText(cs && cs.wpn === 'agm' ? 'A-G' : 'A-A', W_ / 2, 16); c.fillText('SMS', W_ / 2, H_ - 14);
  },
  hsd(c, W_, H_, s) {
    const pl = s.plane, cs = s.combat; c.fillStyle = '#030805'; c.fillRect(0, 0, W_, H_);
    const cx = W_ / 2, cy = H_ * 0.62, r = H_ * 0.42, range = 40;
    c.strokeStyle = 'rgba(80,220,255,0.35)'; c.lineWidth = 1; for (const k of [0.5, 1]) { c.beginPath(); c.arc(cx, cy, r * k, 0, 7); c.stroke(); }
    rose(c, cx, cy, r, pl.heading, { fs: 12 });
    for (const k of (s.contacts || [])) {
      const q = relPolar(pl, k.pos); if (q.nm > range) continue; const rr = q.nm / range * r, x = cx + Math.sin(q.rel * D2R) * rr, y = cy - Math.cos(q.rel * D2R) * rr;
      c.fillStyle = k.hostile ? '#ff6a50' : k.kind === 'air' ? CYAN : '#9adf8f'; c.strokeStyle = c.fillStyle;
      if (k.kind === 'air') { c.beginPath(); c.arc(x, y, 5, Math.PI, 0); c.stroke(); } else { c.fillRect(x - 4, y - 4, 8, 8); }
      if (cs && k.ref === cs.sel) { c.lineWidth = 2; c.strokeRect(x - 9, y - 9, 18, 18); }
    }
    c.fillStyle = WHT; c.beginPath(); c.moveTo(cx, cy - 12); c.lineTo(cx + 7, cy + 8); c.lineTo(cx - 7, cy + 8); c.closePath(); c.fill();
    c.fillStyle = CYAN; c.font = fm(14, 700); c.textAlign = 'center'; c.fillText('HSD  ' + range, cx, 16);
  },
  ufc(c, W_, H_, s) {
    const v = vals(s), cs = s.combat; c.fillStyle = '#0a1a0c'; c.fillRect(0, 0, W_, H_);
    c.fillStyle = '#7dff9c'; c.font = fm(Math.round(H_ / 5.2), 700); c.textAlign = 'left'; c.textBaseline = 'top';
    const lines = [
      'UHF 251.00   STPT  1',
      'ALT ' + pad(v.alt, 5) + '  MACH ' + v.mach.toFixed(2),
      cs && cs.sel ? 'TGT ' + (cs.selDist / 1852).toFixed(1) + 'NM' + (cs.locked ? ' LOCK' : '') : 'HDG ' + pad(v.hdg, 3) + '   G ' + v.g.toFixed(1),
      'FUEL ' + pad(v.fuel * 2.2046, 5) + ' LB',
    ];
    lines.forEach((t, i) => c.fillText(t, 8, 6 + i * H_ / 4.3));
  },
  eng(c, W_, H_, s) { // military engine page: RPM, FTIT/EGT, nozzle, fuel flow, oil
    const v = vals(s); c.fillStyle = '#030803'; c.fillRect(0, 0, W_, H_);
    const n = Math.min(2, v.n);
    for (let i = 0; i < n; i++) { const x = W_ * (n === 1 ? 0.5 : 0.28 + 0.44 * i); arcGauge(c, x - W_ * 0.06, H_ * 0.25, W_ * 0.13, v.n1 / 110, Math.round(v.n1) + '%', { red: 0.97, col: GRN, needle: GRN }); arcGauge(c, x - W_ * 0.06, H_ * 0.6, W_ * 0.13, (v.egt - 200) / 900, Math.round(v.egt), { red: 0.92, col: GRN, needle: GRN }); }
    c.fillStyle = GRN; c.font = fm(15, 700); c.textAlign = 'center'; c.fillText('RPM', W_ / 2, H_ * 0.08); c.fillText('FTIT', W_ / 2, H_ * 0.44);
    c.fillText('FF ' + Math.round(v.ff * 2.2) + ' PPH   NOZ ' + Math.round(v.ab * 100) + '%', W_ / 2, H_ * 0.86); c.fillText('FUEL ' + Math.round(v.fuel * 2.2) + ' LB', W_ / 2, H_ * 0.94);
  },
  oit(c, W_, H_, s) { // A380 onboard information terminal: a checklist page
    const v = vals(s); c.fillStyle = '#0b0f16'; c.fillRect(0, 0, W_, H_);
    c.fillStyle = '#e8edf3'; c.font = fs(18, 700); c.textAlign = 'left'; c.textBaseline = 'top'; c.fillText('OIT · e-LOGBOOK', 10, 8);
    const rows = ['FLIGHT  FS380', 'ORIGIN  ' + (nearbyAirports(v.pl)[0]?.id || '----'), 'BLOCK FUEL  ' + Math.round(v.fuel / 1000) + ' T', 'ZFW  ' + Math.round(v.sp.empty / 1000) + ' T', 'PAX  484', 'CI  80'];
    c.font = fm(15, 600); rows.forEach((t, i) => { c.fillStyle = i % 2 ? '#9fb2c8' : '#e8edf3'; c.fillText(t, 12, 44 + i * 26); });
  },
  // Glareshield autopilot panels: Boeing MCP, Airbus FCU, small AFCS controller. Grey panel with amber / orange
  // windows, labelled push buttons, knobs; values come from the sim autopilot.
  mcp(c, W_, H_, s, o) {
    const v = vals(s), ap = v.ap, airbus = o.style === 'fcu', afcs = o.style === 'afcs';
    c.fillStyle = airbus ? '#5d6c7c' : afcs ? '#2c2f34' : '#59636d'; c.fillRect(0, 0, W_, H_);
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 2; c.strokeRect(1, 1, W_ - 2, H_ - 2);
    const fields = afcs ? [['HDG', pad(ap.hdg ?? v.hdg, 3)], ['ALT', pad(ap.alt != null ? ap.alt / FT : v.alt, 5)], ['VS', pad(ap.vs != null ? ap.vs / FT * 60 : 0, 4)]]
      : airbus ? [['SPD', pad(ap.spd != null ? ap.spd / KT : v.ias, 3)], ['HDG', pad(ap.hdg ?? v.hdg, 3)], ['ALT', pad(ap.alt != null ? ap.alt / FT : v.alt, 5)], ['V/S', ap.vs != null ? (ap.vs >= 0 ? '+' : '-') + pad(Math.abs(ap.vs / FT * 60) / 100, 2) : '-----']]
      : [['COURSE', pad(v.hdg, 3)], ['IAS/MACH', pad(ap.spd != null ? ap.spd / KT : v.ias, 3)], ['HEADING', pad(ap.hdg ?? v.hdg, 3)], ['ALTITUDE', pad(ap.alt != null ? ap.alt / FT : v.alt, 5)], ['V/S', pad(ap.vs != null ? ap.vs / FT * 60 : 0, 4)], ['COURSE', pad(v.hdg, 3)]];
    const n = fields.length, cw = W_ / n, fh = Math.round(H_ * 0.24);
    fields.forEach(([lab, val], i) => {
      const x0 = i * cw, cx = x0 + cw / 2;
      c.fillStyle = airbus ? '#e8eef3' : '#f0f0f0'; c.font = fs(Math.round(H_ * 0.11), 700); c.textAlign = 'center'; c.textBaseline = 'top'; c.fillText(lab, cx, H_ * 0.05);
      c.fillStyle = '#0a0a0a'; c.fillRect(cx - cw * 0.3, H_ * 0.2, cw * 0.6, fh);
      c.fillStyle = airbus ? '#ffb52e' : '#ff9d2e'; c.font = `700 ${Math.round(fh * 0.8)}px ${MONO}`; c.textBaseline = 'middle'; c.fillText(val, cx, H_ * 0.2 + fh / 2);
      c.fillStyle = '#16171a'; c.beginPath(); c.arc(cx, H_ * 0.66, H_ * 0.12, 0, 7); c.fill(); c.strokeStyle = '#888'; c.lineWidth = 1; c.stroke();
      const on = (lab.startsWith('HDG') || lab === 'HEADING') ? ap.on && ap.hdg != null : (lab.startsWith('ALT') ? ap.on && ap.alt != null : (lab.startsWith('IAS') || lab === 'SPD') ? !!ap.at : false);
      c.fillStyle = '#2a2d31'; c.fillRect(cx - cw * 0.22, H_ * 0.82, cw * 0.44, H_ * 0.13); if (on) { c.fillStyle = airbus ? '#3dff7a' : '#9dff8a'; c.fillRect(cx - cw * 0.1, H_ * 0.85, cw * 0.2, H_ * 0.03); }
    });
    if (!afcs) { c.fillStyle = ap.on ? '#3dff7a' : '#555'; c.font = fs(Math.round(H_ * 0.12), 700); c.textAlign = 'right'; c.textBaseline = 'bottom'; c.fillText(airbus ? 'AP1' : 'CMD A', W_ - 8, H_ - 4); }
  },
  fcu(c, W_, H_, s) { PAGES.mcp(c, W_, H_, s, { style: 'fcu' }); },
  // a wide screen showing several pages side by side (787 landscape displays): o.parts = [[kind, width fraction, opts], ...]
  split(c, W_, H_, s, o) {
    let x0 = 0;
    for (const [k, f, po] of o.parts || []) {
      const w = Math.round(W_ * f);
      c.save(); c.translate(x0, 0); c.beginPath(); c.rect(0, 0, w, H_); c.clip(); (PAGES[k] || (() => {}))(c, w, H_, s, po || {}); c.restore();
      if (x0) { c.fillStyle = '#3a4048'; c.fillRect(x0 - 1, 0, 2, H_); }
      x0 += w;
    }
  },
  // 787 auxiliary display: flight information strip over a short-range map
  aux(c, W_, H_, s) {
    const v = vals(s), pl = v.pl; c.fillStyle = '#000'; c.fillRect(0, 0, W_, H_);
    const hh = H_ * 0.3, o = s.ops || {};
    const row = (lab, val, y, col = WHT) => { c.font = fm(13, 600); c.textAlign = 'left'; c.fillStyle = CYAN; c.fillText(lab, 8, y); c.textAlign = 'right'; c.fillStyle = col; c.fillText(val, W_ - 8, y); };
    c.textBaseline = 'middle';
    row('FLT', (o.callsign || pl.spec.airline || 'FS').toUpperCase().replace(/\s+/g, '').slice(0, 9), hh * 0.15, MAG);
    row('UTC', new Date().toISOString().slice(11, 19), hh * 0.37);
    row('XPDR', o.squawk || '2000', hh * 0.59, GRN);
    row('GW', Math.round((v.sp.empty + v.fuel + (pl.payload || 0)) / 1000) + ' T', hh * 0.81);
    c.fillStyle = '#3a4048'; c.fillRect(0, hh, W_, 2);
    c.save(); c.translate(0, hh + 2); c.beginPath(); c.rect(0, 0, W_, H_ - hh - 2); c.clip(); PAGES.nd(c, W_, H_ - hh - 2, s, { range: 10 }); c.restore();
  },
  // electronic checklist (787 lower display)
  ecl(c, W_, H_, s) {
    const v = vals(s), pl = v.pl; c.fillStyle = '#05070a'; c.fillRect(0, 0, W_, H_);
    const air = pl.agl > 30 && !pl.wow, phase = !air ? (pl.engOff ? 'BEFORE START' : pl.ias < 20 ? 'BEFORE TAXI' : 'BEFORE TAKEOFF') : v.alt > 10000 / 1 && v.vs > -500 ? 'CRUISE' : v.gear > 0.5 ? 'LANDING' : 'DESCENT';
    const items = {
      'BEFORE START': [['Doors', !(s.ops && s.ops.doors)], ['Parking brake', !!pl.parking], ['Fuel', true], ['Beacon', true]],
      'BEFORE TAXI': [['Flaps', pl.flapIdx > 0], ['Engines', !pl.engOff], ['Flight controls', true]],
      'BEFORE TAKEOFF': [['Flaps', pl.flapIdx > 0], ['Transponder', true], ['Autobrake', true]],
      CRUISE: [['Autopilot', !!v.ap.on], ['Altimeters', true], ['Fuel', v.fuelFrac > 0.1]],
      DESCENT: [['Autobrake', true], ['Landing data', true], ['Approach briefing', true]],
      LANDING: [['Speedbrake', true], ['Landing gear', v.gear > 0.99], ['Flaps', pl.flapIdx >= 4]],
    }[phase];
    c.fillStyle = '#1b2c48'; c.fillRect(0, 0, W_, 34); c.fillStyle = WHT; c.font = fs(17, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(phase, W_ / 2, 17);
    items.forEach(([t, ok], i) => {
      const y = 62 + i * 38;
      c.strokeStyle = ok ? GRN : WHT; c.lineWidth = 2; c.strokeRect(14, y - 11, 22, 22);
      if (ok) { c.beginPath(); c.moveTo(18, y); c.lineTo(24, y + 7); c.lineTo(33, y - 7); c.stroke(); }
      c.fillStyle = ok ? GRN : WHT; c.font = fs(17, 600); c.textAlign = 'left'; c.fillText(t, 46, y);
    });
    const done = items.every(i => i[1]);
    c.fillStyle = done ? GRN : AMB; c.font = fs(16, 700); c.textAlign = 'center'; c.fillText(done ? '▸ CHECKLIST COMPLETE' : '▸ CHECKLIST INCOMPLETE', W_ / 2, H_ - 22);
  },
  // head-up display symbology for a combiner glass (transparent canvas, drawn in green); o.fov = vertical field in degrees
  hud(c, W_, H_, s, o) {
    const v = vals(s), pl = v.pl, ppd = H_ / (o.fov || 25), cx = W_ / 2, cy = H_ / 2, G = '#6dff9a';
    c.clearRect(0, 0, W_, H_);
    c.strokeStyle = G; c.fillStyle = G; c.lineWidth = 2; c.shadowColor = 'rgba(80,255,140,0.8)'; c.shadowBlur = 4;
    c.font = fm(14, 600); c.textBaseline = 'middle';
    // pitch ladder (conformal: one degree on the glass covers one degree of the view)
    c.save(); c.translate(cx, cy); c.rotate(-v.bank * D2R);
    for (let a = -30; a <= 30; a += 5) {
      const y = (v.pitch - a) * ppd; if (Math.abs(y) > H_ * 0.62) continue;
      if (a === 0) { c.beginPath(); c.moveTo(-W_, y); c.lineTo(-W_ * 0.06, y); c.moveTo(W_ * 0.06, y); c.lineTo(W_, y); c.stroke(); continue; }
      const hw = W_ * 0.15, gap = W_ * 0.05; if (a < 0) c.setLineDash([8, 6]);
      c.beginPath(); c.moveTo(-hw, y); c.lineTo(-gap, y); c.moveTo(gap, y); c.lineTo(hw, y); c.stroke(); c.setLineDash([]);
      c.beginPath(); c.moveTo(-hw, y); c.lineTo(-hw, y + (a > 0 ? 8 : -8)); c.moveTo(hw, y); c.lineTo(hw, y + (a > 0 ? 8 : -8)); c.stroke();
      c.textAlign = 'right'; c.fillText(Math.abs(a), -hw - 6, y); c.textAlign = 'left'; c.fillText(Math.abs(a), hw + 6, y);
    }
    c.restore();
    // bank scale and pointer
    c.save(); c.translate(cx, cy); const br = H_ * 0.42;
    for (const a of [-30, -20, -10, 0, 10, 20, 30]) { const t = (a + 90) * D2R; c.beginPath(); c.moveTo(-Math.cos(t) * br, Math.sin(t) * br); c.lineTo(-Math.cos(t) * (br + (a % 30 ? 7 : 12)), Math.sin(t) * (br + (a % 30 ? 7 : 12))); c.stroke(); }
    c.rotate(-v.bank * D2R); c.beginPath(); c.moveTo(0, br - 2); c.lineTo(-6, br - 12); c.lineTo(6, br - 12); c.closePath(); c.stroke(); c.restore();
    // boresight and flight path vector
    c.beginPath(); c.moveTo(cx - 10, cy); c.lineTo(cx - 4, cy); c.moveTo(cx + 4, cy); c.lineTo(cx + 10, cy); c.moveTo(cx, cy - 4); c.lineTo(cx, cy - 9); c.stroke();
    const gs = Math.hypot(pl.vel.x, pl.vel.z), fpa = gs > 5 ? Math.atan2(pl.vel.y, gs) / D2R : v.pitch;
    const drift = gs > 5 ? ((v.trk - v.hdg + 540) % 360) - 180 : 0;
    const fx = clamp(cx + drift * ppd, W_ * 0.15, W_ * 0.85), fy = clamp(cy - (fpa - v.pitch) * ppd, H_ * 0.15, H_ * 0.85);
    c.beginPath(); c.arc(fx, fy, 8, 0, 7); c.moveTo(fx - 8, fy); c.lineTo(fx - 22, fy); c.moveTo(fx + 8, fy); c.lineTo(fx + 22, fy); c.moveTo(fx, fy - 8); c.lineTo(fx, fy - 16); c.stroke();
    // speed and altitude boxes with trend tapes
    const tapeH = H_ * 0.5, t0 = cy - tapeH / 2;
    const vtape = (x, val, step, left) => {
      c.save(); c.beginPath(); c.rect(x - 40, t0, 80, tapeH); c.clip(); c.textAlign = left ? 'right' : 'left';
      const pu = tapeH / (step * 6);
      for (let k = Math.floor((val - step * 3) / step) * step; k <= val + step * 3; k += step) { const y = cy - (k - val) * pu; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (left ? -8 : 8), y); c.stroke(); if (k >= 0) c.fillText(Math.round(k), x + (left ? -12 : 12), y); }
      c.restore();
    };
    vtape(W_ * 0.2, v.ias, 10, true); vtape(W_ * 0.8, v.alt, 100, false);
    c.font = fm(17, 700);
    c.textAlign = 'center'; c.strokeRect(W_ * 0.2 - 56, cy - 13, 50, 26); c.fillText(Math.max(0, Math.round(v.ias)), W_ * 0.2 - 31, cy + 1);
    c.strokeRect(W_ * 0.8 + 6, cy - 13, 64, 26); c.fillText(Math.round(v.alt / 10) * 10, W_ * 0.8 + 38, cy + 1);
    c.font = fm(13, 600);
    if (v.ap.at && v.ap.spd != null) c.fillText(Math.round(v.ap.spd / KT), W_ * 0.2 - 31, t0 - 12);
    if (v.ap.on && v.ap.alt != null) c.fillText(Math.round(v.ap.alt / FT), W_ * 0.8 + 38, t0 - 12);
    c.fillText(v.mach >= 0.4 ? 'M .' + pad(v.mach * 1000, 3) : 'GS ' + Math.round(v.gs), W_ * 0.2 - 31, t0 + tapeH + 14);
    c.fillText((v.vs >= 0 ? '+' : '') + Math.round(v.vs / 10) * 10, W_ * 0.8 + 38, t0 + tapeH + 14);
    // heading scale along the bottom
    const hy = H_ * 0.9, hp = W_ * 0.012;
    c.save(); c.beginPath(); c.rect(W_ * 0.3, hy - 20, W_ * 0.4, 36); c.clip(); c.textAlign = 'center';
    for (let a = Math.floor(v.hdg / 5) * 5 - 20; a <= v.hdg + 20; a += 5) { const x = cx + (a - v.hdg) * hp * 2; c.beginPath(); c.moveTo(x, hy - 14); c.lineTo(x, hy - (a % 10 ? 8 : 4)); c.stroke(); if (a % 10 === 0) c.fillText(pad(wrap360(a) / 10, 2), x, hy + 6); }
    c.restore(); c.beginPath(); c.moveTo(cx, hy - 18); c.lineTo(cx - 5, hy - 26); c.lineTo(cx + 5, hy - 26); c.closePath(); c.stroke();
    // modes, radio altitude, flare cue
    c.textAlign = 'center'; c.font = fm(13, 600);
    c.fillText([v.ap.at ? 'SPD' : '', v.ap.on ? (v.ap.nav ? 'LNAV' : 'HDG SEL') : '', v.ap.on ? 'ALT' : ''].filter(Boolean).join('   ') || 'FD', cx, H_ * 0.06);
    if (v.ap.on) c.fillText('A/P', cx, H_ * 0.12);
    if (v.agl < 2500 / 3.28) { const ra = Math.round(v.agl / FT); c.font = fm(18, 700); c.fillText(ra, cx, cy + H_ * 0.3); if (ra < 50 && !pl.wow) { c.fillText('FLARE', cx, cy + H_ * 0.37); } }
    if (v.gear > 0.99 && !pl.wow) { c.font = fm(12, 600); c.textAlign = 'left'; c.fillText('FLAPS ' + v.flap, 8, H_ - 12); }
    c.shadowBlur = 0;
  },
  // B-52 centre panel: the vertical engine instrument stack, 8 columns of round dials.
  engstack(c, W_, H_, s) {
    const v = vals(s); c.fillStyle = '#2f3438'; c.fillRect(0, 0, W_, H_);
    const rows = [['RPM', v.n1 / 110], ['EGT', (v.egt - 200) / 900], ['FF', v.ff / 12000], ['OIL', 0.55]], cols = 8, cw = W_ / cols, rh = H_ / rows.length;
    rows.forEach(([lab, f], j) => {
      for (let i = 0; i < cols; i++) {
        const cx = (i + 0.5) * cw, cy = (j + 0.5) * rh, r = Math.min(cw, rh) * 0.42;
        c.fillStyle = '#0b0c0e'; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill(); c.strokeStyle = '#555b62'; c.lineWidth = 2; c.stroke();
        c.strokeStyle = WHT; c.lineWidth = 1;
        for (let k = 0; k <= 10; k++) { const a = (-225 + k * 27) * D2R; c.beginPath(); c.moveTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); c.lineTo(cx + Math.cos(a) * r * 0.95, cy + Math.sin(a) * r * 0.95); c.stroke(); }
        const a = (-225 + clamp(f + Math.sin(i * 1.7) * 0.01, 0, 1) * 270) * D2R; c.strokeStyle = WHT; c.lineWidth = 2.5; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.85); c.stroke();
        c.fillStyle = '#c8ccd2'; c.font = fs(Math.round(r * 0.32), 600); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(lab, cx, cy + r * 0.45);
      }
    });
  },
};
function tape2h(c, x, y, w, h, hdg) { // Airbus heading tape
  c.save(); c.fillStyle = 'rgba(70,76,86,0.9)'; c.fillRect(x, y, w, h); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.strokeStyle = WHT; c.fillStyle = WHT; c.lineWidth = 2; c.font = fm(15, 600); c.textAlign = 'center'; c.textBaseline = 'top';
  const ppd = w / 40;
  for (let a = Math.floor(hdg / 5) * 5 - 25; a <= hdg + 25; a += 5) { const xx = x + w / 2 + (a - hdg) * ppd; c.beginPath(); c.moveTo(xx, y); c.lineTo(xx, y + (a % 10 === 0 ? 12 : 6)); c.stroke(); if (a % 10 === 0) c.fillText(pad(wrap360(a) / 10, 2), xx, y + 14); }
  c.restore(); c.fillStyle = '#ffe23a'; c.fillRect(x + w / 2 - 1.5, y - 4, 3, h * 0.6);
}

// ---------- analogue gauges ----------
function dial(c, S, o) { // generic round dial: o = {min, max, a0, a1, major, minor, labels, arcs, label, value, needle}
  const r = S * 0.46, cx = S / 2, cy = S / 2, a0 = o.a0 ?? -135, a1 = o.a1 ?? 135, ang = v => (a0 + (a1 - a0) * (v - o.min) / (o.max - o.min) - 90) * D2R;
  for (const [f, t, col] of (o.arcs || [])) { c.strokeStyle = col; c.lineWidth = S * 0.035; c.beginPath(); c.arc(cx, cy, r * 0.86, ang(f), ang(t)); c.stroke(); }
  c.strokeStyle = WHT; c.fillStyle = WHT; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let v = o.min; v <= o.max + 1e-6; v += o.minor) { const a = ang(v), maj = Math.abs((v - o.min) / o.major - Math.round((v - o.min) / o.major)) < 1e-6, l = maj ? S * 0.08 : S * 0.045; c.lineWidth = maj ? S * 0.014 : S * 0.008; c.beginPath(); c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); c.lineTo(cx + Math.cos(a) * (r - l), cy + Math.sin(a) * (r - l)); c.stroke(); }
  c.font = `600 ${Math.round(S * 0.085)}px ${SANS}`;
  for (const [v, t] of (o.labels || [])) { const a = ang(v); c.fillText(t, cx + Math.cos(a) * r * 0.66, cy + Math.sin(a) * r * 0.66); }
  if (o.label) { c.font = `600 ${Math.round(S * 0.07)}px ${SANS}`; c.fillStyle = '#c8ccd2'; c.fillText(o.label, cx, cy + r * 0.38); }
  if (o.sub) { c.font = `500 ${Math.round(S * 0.055)}px ${SANS}`; c.fillStyle = '#9aa0a8'; c.fillText(o.sub, cx, cy + r * 0.52); }
  const needles = Array.isArray(o.value) ? o.value : [o.value];
  needles.forEach((val, i) => {
    const a = ang(clamp(val, o.min - (o.max - o.min) * 0.02, o.max + (o.max - o.min) * 0.02)), L = r * (i === 0 ? 0.9 : i === 1 ? 0.6 : 0.4), wd = S * (i === 0 ? 0.03 : 0.045);
    c.fillStyle = (o.needle || WHT); c.save(); c.translate(cx, cy); c.rotate(a); c.beginPath(); c.moveTo(-L * 0.15, -wd / 2); c.lineTo(L, 0); c.lineTo(-L * 0.15, wd / 2); c.closePath(); c.fill(); c.restore();
  });
  c.fillStyle = '#2a2d31'; c.beginPath(); c.arc(cx, cy, S * 0.05, 0, 7); c.fill();
}
const GAUGES = {
  asi: (c, S, v) => dial(c, S, { min: 0, max: Math.max(200, Math.ceil(v.vne * 1.1 / 20) * 20), a0: -160, a1: 160, major: v.vne > 300 ? 50 : 20, minor: v.vne > 300 ? 10 : 10, labels: [...Array(9)].map((_, i) => { const m = Math.max(200, Math.ceil(v.vne * 1.1 / 20) * 20) * i / 8; return [m, Math.round(m)]; }), arcs: [[v.spd0 * 0.85, v.spd0 * 1.9, '#2ecc71'], [v.spd0 * 0.75, v.spd0 * 1.1, '#e8e8e8'], [v.vne * 0.85, v.vne, '#f1c40f'], [v.vne, v.vne * 1.02, '#e74c3c']], label: 'AIRSPEED', sub: 'KNOTS', value: v.ias }),
  alt: (c, S, v) => { const a = Math.max(0, v.alt); dial(c, S, { min: 0, max: 1000, a0: 0, a1: 360, major: 100, minor: 20, labels: [...Array(10)].map((_, i) => [i * 100, i]), label: 'ALT', sub: Math.round(a).toLocaleString('en-US') + ' FT', value: [a % 1000, (a % 10000) / 10, a / 100] }); },
  vsi: (c, S, v) => dial(c, S, { min: -2000, max: 2000, a0: -170 + 90, a1: 170 + 90, major: 500, minor: 100, labels: [[-2000, '2'], [-1000, '1'], [0, '0'], [1000, '1'], [2000, '2']], label: 'VERT SPEED', sub: '×1000 FPM', value: clamp(v.vs, -2000, 2000) }),
  rpm: (c, S, v) => dial(c, S, { min: 0, max: 3500, a0: -130, a1: 130, major: 500, minor: 100, labels: [[0, '0'], [1000, '10'], [2000, '20'], [3000, '30']], arcs: [[2100, 2700, '#2ecc71'], [2700, 2750, '#e74c3c']], label: 'RPM', sub: '×100', value: v.rpm }),
  mp: (c, S, v) => dial(c, S, { min: 10, max: 75, a0: -130, a1: 130, major: 10, minor: 2, labels: [[10, '10'], [30, '30'], [50, '50'], [70, '70']], arcs: [[25, 61, '#2ecc71'], [61, 67, '#e74c3c']], label: 'MANIFOLD', sub: 'IN. HG', value: 12 + v.thr * 50 }),
  oilt: (c, S, v) => dial(c, S, { min: 0, max: 120, a0: -100, a1: 100, major: 40, minor: 10, labels: [[0, '0'], [40, '40'], [80, '80'], [120, '120']], arcs: [[60, 85, '#2ecc71']], label: 'OIL °C', value: 55 + v.n1 * 0.25 }),
  oilp: (c, S, v) => dial(c, S, { min: 0, max: 200, a0: -100, a1: 100, major: 50, minor: 10, labels: [[0, '0'], [100, '100'], [200, '200']], arcs: [[60, 90, '#2ecc71']], label: 'OIL PSI', value: 40 + v.n1 * 0.5 }),
  cool: (c, S, v) => dial(c, S, { min: 0, max: 150, a0: -100, a1: 100, major: 50, minor: 10, labels: [[0, '0'], [50, '50'], [100, '100'], [150, '150']], arcs: [[100, 121, '#2ecc71'], [121, 125, '#e74c3c']], label: 'COOLANT', value: 85 + v.n1 * 0.3 }),
  fuel: (c, S, v) => dial(c, S, { min: 0, max: 1, a0: -90, a1: 90, major: 0.25, minor: 0.125, labels: [[0, 'E'], [0.5, '½'], [1, 'F']], label: 'FUEL', value: v.fuelFrac }),
  gm: (c, S, v) => dial(c, S, { min: -5, max: 12, a0: -150, a1: 150, major: 1, minor: 0.5, labels: [[-4, '-4'], [0, '0'], [4, '4'], [8, '8'], [12, '12']], label: 'G', value: v.g }),
  aoa: (c, S, v) => dial(c, S, { min: -5, max: 35, a0: -130, a1: 130, major: 5, minor: 1, labels: [[0, '0'], [10, '10'], [20, '20'], [30, '30']], arcs: [[8, 14, '#2ecc71'], [25, 35, '#e74c3c']], label: 'AOA', value: v.aoa }),
  n1: (c, S, v) => dial(c, S, { min: 0, max: 110, a0: -135, a1: 135, major: 10, minor: 5, labels: [[0, '0'], [20, '2'], [40, '4'], [60, '6'], [80, '8'], [100, '10']], arcs: [[100, 110, '#e74c3c']], label: 'RPM %', value: v.n1 }),
  egt: (c, S, v) => dial(c, S, { min: 200, max: 1000, a0: -135, a1: 135, major: 100, minor: 50, labels: [[200, '2'], [400, '4'], [600, '6'], [800, '8'], [1000, '10']], arcs: [[900, 1000, '#e74c3c']], label: 'EGT ×100', value: v.egt }),
  ff: (c, S, v) => dial(c, S, { min: 0, max: 10000, a0: -135, a1: 135, major: 2000, minor: 500, labels: [[0, '0'], [4000, '4'], [8000, '8']], label: 'FF ×1000', value: v.ff * 2.2 }),
  hyd: (c, S) => dial(c, S, { min: 0, max: 4000, a0: -135, a1: 135, major: 1000, minor: 250, labels: [[0, '0'], [2000, '2'], [4000, '4']], arcs: [[2800, 3200, '#2ecc71']], label: 'HYD PSI', value: 3000 }),
  clock: (c, S) => { const d = new Date(); dial(c, S, { min: 0, max: 60, a0: 0, a1: 360, major: 5, minor: 1, labels: [...Array(12)].map((_, i) => [i * 5, i || 12]), label: 'CLOCK', value: [d.getSeconds(), d.getMinutes() + d.getSeconds() / 60, (d.getHours() % 12) * 5 + d.getMinutes() / 12] }); },
  ai(c, S, v) { attitude(c, v, S * 0.06, S * 0.06, S * 0.88, S * 0.88, { round: true, ppd: S / 60, sym: 'boeing', sky: '#3b86c9', gnd: '#6b4424' }); },
  hdg(c, S, v) { rose(c, S / 2, S / 2, S * 0.42, v.hdg, { fs: Math.round(S * 0.075), bug: v.ap.on ? v.ap.hdg : null }); c.strokeStyle = '#ffb52e'; c.lineWidth = S * 0.02; c.beginPath(); c.moveTo(S / 2, S * 0.22); c.lineTo(S / 2, S * 0.78); c.moveTo(S * 0.36, S * 0.42); c.lineTo(S * 0.64, S * 0.42); c.moveTo(S * 0.44, S * 0.72); c.lineTo(S * 0.56, S * 0.72); c.stroke(); },
  tc(c, S, v) { // turn coordinator
    c.strokeStyle = WHT; c.fillStyle = WHT; c.lineWidth = S * 0.012; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const a of [-20, 0, 20]) { const t = (a + 90) * D2R; c.beginPath(); c.moveTo(S / 2 - Math.cos(t) * S * 0.4, S / 2 + Math.sin(t) * S * 0.12 - S * 0.02); c.lineTo(S / 2 - Math.cos(t) * S * 0.46, S / 2 + Math.sin(t) * S * 0.14 - S * 0.02); c.stroke(); }
    c.font = `600 ${Math.round(S * 0.08)}px ${SANS}`; c.fillText('L', S * 0.14, S * 0.62); c.fillText('R', S * 0.86, S * 0.62); c.font = `600 ${Math.round(S * 0.06)}px ${SANS}`; c.fillText('TURN COORDINATOR', S / 2, S * 0.2);
    c.save(); c.translate(S / 2, S / 2); c.rotate(clamp(v.bank * 0.5, -30, 30) * D2R); c.lineWidth = S * 0.03; c.beginPath(); c.moveTo(-S * 0.33, 0); c.lineTo(S * 0.33, 0); c.moveTo(0, 0); c.lineTo(0, -S * 0.08); c.stroke(); c.beginPath(); c.arc(0, 0, S * 0.05, 0, 7); c.fill(); c.restore();
    c.fillStyle = '#1b1e22'; c.fillRect(S * 0.25, S * 0.72, S * 0.5, S * 0.1); c.fillStyle = '#111'; c.beginPath(); c.arc(S / 2 + clamp((v.pl.beta || 0) / D2R * 2, -1, 1) * S * 0.2, S * 0.77, S * 0.045, 0, 7); c.fill(); c.strokeStyle = WHT; c.lineWidth = 2; c.strokeRect(S * 0.25, S * 0.72, S * 0.5, S * 0.1);
  },
  sight(c, S) { // a gyro gunsight reticle (P-51 K-14) for the reflector glass
    c.clearRect(0, 0, S, S); c.strokeStyle = 'rgba(255,170,80,0.95)'; c.fillStyle = c.strokeStyle; c.lineWidth = S * 0.012;
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; c.beginPath(); c.arc(S / 2 + Math.cos(a) * S * 0.3, S / 2 + Math.sin(a) * S * 0.3, S * 0.02, 0, 7); c.fill(); }
    c.beginPath(); c.arc(S / 2, S / 2, S * 0.02, 0, 7); c.fill(); c.beginPath(); c.moveTo(S * 0.2, S / 2); c.lineTo(S * 0.4, S / 2); c.moveTo(S * 0.6, S / 2); c.lineTo(S * 0.8, S / 2); c.stroke();
  },
};

// A cockpit screen or gauge: a canvas texture and its draw function.
export function makeDisplay(kind, pxW, pxH, opts = {}) {
  const cv = document.createElement('canvas'); cv.width = pxW; cv.height = pxH;
  const c = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const round = kind.startsWith('g:');
  return {
    cv, tex, kind, round,
    draw(s) {
      if (!s || !s.plane) return;
      c.save();
      if (round) {
        const S = pxW, g = GAUGES[kind.slice(2)];
        c.fillStyle = opts.bezel || '#16181b'; c.fillRect(0, 0, S, S);
        c.fillStyle = '#0b0c0e'; c.beginPath(); c.arc(S / 2, S / 2, S * 0.48, 0, 7); c.fill();
        if (g) { if (kind === 'g:sight') { g(c, S, vals(s)); } else { c.save(); c.beginPath(); c.arc(S / 2, S / 2, S * 0.48, 0, 7); c.clip(); g(c, S, vals(s)); c.restore(); } }
        if (kind !== 'g:sight') { const gr = c.createRadialGradient(S * 0.35, S * 0.3, 0, S / 2, S / 2, S * 0.5); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.beginPath(); c.arc(S / 2, S / 2, S * 0.48, 0, 7); c.fill(); c.strokeStyle = '#3a3d42'; c.lineWidth = S * 0.03; c.beginPath(); c.arc(S / 2, S / 2, S * 0.48, 0, 7); c.stroke(); }
      } else {
        const p = PAGES[kind]; if (p) p(c, pxW, pxH, s, opts); else { c.fillStyle = '#000'; c.fillRect(0, 0, pxW, pxH); }
      }
      c.restore();
      tex.needsUpdate = true;
    },
  };
}
