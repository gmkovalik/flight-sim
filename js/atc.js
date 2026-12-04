// Air traffic control: clearance delivery, ground, tower, departure, center and approach controllers.
// Controllers hand the flight from one to the next, give altitudes, radar vectors to the final approach,
// takeoff and landing clearances, and traffic advisories; they notice altitude, heading and speed
// deviations. The player talks to them from the radio menu (` key, or click). Frequencies are simulated.
import * as W from './world.js';

const D2R = Math.PI / 180, FT = 0.3048, NM = 1852, KT = 0.514444;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap180 = a => ((a % 360) + 540) % 360 - 180;
const PHON = { A: 'Alfa', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel', I: 'India', J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray', Y: 'Yankee', Z: 'Zulu' };
const KIND = { clr: 'Clearance', ground: 'Ground', tower: 'Tower', dep: 'Departure', app: 'Approach', ctr: 'Center' };
const RANGE = { clr: [118.1, 121.4], ground: [121.6, 121.95], tower: [118.0, 120.95], dep: [124.0, 127.95], app: [119.0, 135.0], ctr: [125.0, 135.95] };
function hash(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function mhz(ident, kind) { const r = RANGE[kind], n = Math.round((r[1] - r[0]) / 0.025); return (r[0] + (hash(ident + kind) % (n + 1)) * 0.025).toFixed(3).replace(/0$/, ''); }
function placeName(ident) {
  const n = W.airportName(ident);
  const s = n ? n.replace(/\b(International|Intl\.?|Airport|Regional|Municipal|Field|Airfield|Air Base|AFB)\b.*$/i, '').replace(/[\s/–-]+$/, '').trim() : '';
  return s || (ident.length === 4 && ident[0] === 'K' ? ident.slice(1) : ident);
}
const fmtAlt = ft => ft >= 18000 ? 'flight level ' + Math.round(ft / 100) : Math.round(ft).toLocaleString('en-US');
const fmtHdg = h => String(Math.round(((h % 360) + 360) % 360) || 360).padStart(3, '0');
const spaced = s => s.split('').join(' ');
// what a controller sounds like: digits read one at a time, runways, callsigns and frequencies spelled out
function speakable(t) {
  return t
    .replace(/\bN(\d{1,5})([A-Z]{0,2})\b/g, (m, d, l) => 'November ' + spaced(d) + ' ' + l.split('').map(c => PHON[c]).join(' '))
    .replace(/\b(\d{3})\.(\d{1,3})\b/g, (m, a, b) => spaced(a) + ' point ' + spaced(b))
    .replace(/runway (\d{1,2})([LRC]?)\b/gi, (m, d, s) => 'runway ' + spaced(d) + ({ L: ' left', R: ' right', C: ' center' }[s] || ''))
    .replace(/(heading|squawk|flight level) (\d+)/g, (m, w, d) => w + ' ' + spaced(d))
    .replace(/\bwind (\d{3}) at/g, (m, d) => 'wind ' + spaced(d) + ' at')
    .replace(/\b(K|E|L|P|C|Y|R)([A-Z]{3})\b/g, (m, a, b) => placeName(a + b));
}

export class Atc {
  constructor(ops, fx) {
    this.ops = ops; this.fx = fx;
    const st = document.createElement('style');
    st.textContent = `#atcBox{position:fixed;top:16px;right:16px;width:350px;max-width:calc(100vw - 32px);background:rgba(11,13,18,.88);border:1px solid rgba(255,255,255,.1);border-left:3px solid #6fb0ff;border-radius:3px;font:12.5px/1.35 "IBM Plex Mono",ui-monospace,monospace;color:#E8ECF2;z-index:3;display:none}
#atcBox .ah{display:flex;gap:8px;align-items:center;padding:7px 10px 5px;font:600 13px "Barlow",system-ui,sans-serif;border-bottom:1px solid rgba(255,255,255,.08)}
#atcBox .ah b{color:#6fb0ff;font-family:"IBM Plex Mono",monospace}#atcBox .ah .sq{margin-left:auto;color:#929CAB;font-family:"IBM Plex Mono",monospace;font-weight:500}
#atcBox .as{padding:4px 10px;color:#F5C518;display:flex;gap:10px;align-items:center;flex-wrap:wrap;border-bottom:1px solid rgba(255,255,255,.06)}
#atcBox .as button,#atcBox .mn button{background:#1C222C;border:1px solid rgba(255,255,255,.12);color:#E8ECF2;border-radius:3px;cursor:pointer;font:500 12px "Barlow",system-ui,sans-serif;padding:2px 8px}
#atcBox .as button:hover,#atcBox .mn button:hover{background:#2A323F}
#atcBox .lg{padding:5px 10px 7px;pointer-events:none}#atcBox .lg p{margin:3px 0}#atcBox .lg .me{color:#929CAB}#atcBox .lg .fr{color:#6fb0ff}#atcBox .lg .old{opacity:.45}#atcBox .lg .bad{color:#FFC450}
#atcBox .mn{border-top:1px solid rgba(255,255,255,.08);padding:6px 10px 8px;display:flex;flex-direction:column;gap:4px}
#atcBox .mn button{text-align:left;padding:4px 8px;font-size:13px}#atcBox .mn kbd{color:#F5C518;font:600 12px "IBM Plex Mono",monospace;margin-right:8px}
#atcBox .ft{padding:3px 10px 6px;color:#929CAB;font:500 11.5px "Barlow",system-ui,sans-serif}`;
    document.head.appendChild(st);
    const el = this.el = document.createElement('div'); el.id = 'atcBox'; document.body.appendChild(el);
    el.addEventListener('mousedown', e => e.stopPropagation());
    el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; b.blur();
      if (b.dataset.i != null) this.choose(+b.dataset.i);
      else if (b.dataset.act === 'ap') this.setAP();
      else if (b.dataset.act === 'menu') this.toggleMenu();
    });
    this.reset();
  }
  reset() {
    Object.assign(this, { pl: null, spec: null, on: false, phase: 'off', st: null, log: [], q: [], t: 0, menu: false, as: null, ifr: false, ifrClr: false, sq: '1200', dep: '', dest: '', arr: null,
      stage: '', landClr: false, emerg: false, devs: [], adv: new Map(), ta: false, taT: 0, lastLanded: false, dirty: true, renderT: 0, initAlt: 0, cruise: 0, vfrIn: false, askedLand: false, low: false, spdWarned: false, vecT: 0, apptT: 0, goT: 0, holdBusy: false, hand: false, descended: false, asked3: false, toClr: false, spdBad: 0 });
    this.el.style.display = 'none';
  }
  attach(pl, spec, o) {
    this.reset();
    const ops = this.ops; this.pl = pl; this.spec = spec; this.on = true;
    if (!(o.mission && o.mission.callsign) && spec.mtow < 6000) ops.callsign = 'N' + (100 + hash(String(Math.random())) % 900) + 'AB'.charAt(hash('x' + Math.random()) % 2) + 'CDEFGHJKLMPRSTWXYZ'.charAt(hash('y' + Math.random()) % 18);
    this.dep = ops.dep; this.dest = ops.flight && ops.flight.dest || '';
    this.ifr = !!this.dest && this.dest !== this.dep;
    const km = this.ifr ? W.distGeo(W.airports.get(this.dep), W.airports.get(this.dest)) / 1000 : 0;
    const wpAlt = Math.max(0, ...(ops.mission && ops.mission.waypoints || []).map(w => +String(w).trim().split(/\s+/)[1] || 0));
    this.cruise = Math.round(clamp(Math.min(spec.perf.cruiseAlt || 10000, (km / 1.852) * 110 + 6000), 4000, 45000) / 1000) * 1000;
    if (wpAlt) this.cruise = Math.max(this.cruise, Math.round(wpAlt / 1000) * 1000);
    this.initAlt = Math.min(this.cruise, spec.eng.type === 'turbofan' ? 7000 : 5000);
    this.sq = this.ifr ? String(1000 + hash(ops.callsign + this.dest) % 6000).split('').map(c => +c % 8).join('') : '1200';
    const s = o.start;
    if (s === 'gate') { this.phase = 'ground'; this.tune('ground', this.dep); this.note(`ATC on: press \` (or click RADIO) to talk to ${KIND.ground}`); }
    else if (s === 'runway') {
      this.phase = 'tower'; this.tune('tower', this.dep);
      this.later(2.5, () => { this.tx(`${ops.callsign}, ${this.windStr()}, runway ${this.depRwy()}, cleared for takeoff.`); this.ops.everCleared = true; this.toClr = true; });
    } else if (s === 'final') {
      this.phase = 'twr'; this.setArr(this.dep, ops.depRw, ops.depEnd); this.tune('tower', this.dep);
      this.later(2, () => { this.tx(`${ops.callsign}, ${this.windStr()}, runway ${this.arrRwy()}, cleared to land.`); this.landClr = true; });
    } else if (s === 'pattern') {
      this.phase = 'twr'; this.setArr(this.dep, ops.depRw, ops.depEnd); this.vfrIn = true; this.tune('tower', this.dep);
      this.later(2, () => this.tx(`${ops.callsign}, make straight-in runway ${this.arrRwy()}, report three mile final.`));
    } else {   // cruise
      if (this.ifr) { this.phase = 'ctr'; this.ifrClr = true; this.tune('ctr', this.dep); this.later(2, () => this.assign({ alt: Math.round(pl.pos.y / FT / 1000) * 1000 }, `${ops.callsign}, radar contact, maintain ${fmtAlt(Math.round(pl.pos.y / FT / 1000) * 1000)}, proceed direct ${this.dest}.`)); }
      else { this.phase = 'vfr'; this.st = null; }
    }
    this.ops.stats.atc = this.devs;
    this.dirty = true;
  }

  // ---------------- radio ----------------
  station(kind, ident) { return { kind, ident, name: `${placeName(ident)} ${KIND[kind]}`, mhz: mhz(ident, kind) }; }
  tune(kind, ident) { this.st = this.station(kind, ident || this.dep); this.dirty = true; }
  push(o) { this.log.push({ ...o, t: this.t }); if (this.log.length > 40) this.log.shift(); this.dirty = true; }
  tx(text) {   // the controller on the current frequency speaks
    const from = this.st ? this.st.name : 'ATC';
    this.push({ from, text });
    this.speak(text);
  }
  me(text) { this.push({ me: true, text }); }
  note(text, bad) { this.push({ note: true, text, bad }); }
  speak(text) {
    if (!this.fx.voice() || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(speakable(text)); u.rate = 1.12; u.pitch = 0.92; u.volume = 0.9;
    const v = speechSynthesis.getVoices().filter(v => /^en/.test(v.lang)); if (v.length > 1) u.voice = v[1];
    speechSynthesis.speak(u);
  }
  later(s, fn) { this.q.push({ at: this.t + s, fn }); }
  handoff(kind, ident, then) {
    const ns = this.station(kind, ident), cs = this.ops.callsign;
    this.tx(`${cs}, contact ${ns.name} ${ns.mhz}.`);
    this.later(2, () => this.me(`${ns.mhz}, ${cs}.`));
    this.later(4.5, () => { this.st = ns; this.dirty = true; const vs = this.pl.vel.y, alt = this.pl.wow ? '' : `, ${vs > 2 ? 'passing ' : vs < -2 ? 'descending through ' : 'level '}${fmtAlt(Math.round(this.pl.pos.y / FT / 100) * 100)}${vs > 2 && this.as && this.as.alt ? ' for ' + fmtAlt(this.as.alt) : ''}`; this.me(`${ns.name}, ${cs}${alt}.`); if (then) this.later(2, then); });
  }
  windStr() { const w = this.ops.wind; return w.spd >= 1 ? `wind ${fmtHdg(w.dir)} at ${Math.round(w.spd)}` : 'wind calm'; }
  depRwy() { const o = this.ops; return o.depRw ? (o.depEnd === 1 ? o.depRw.id1 : o.depRw.id2) : ''; }
  arrRwy() { const a = this.arr; return a ? (a.end === 1 ? a.rw.id1 : a.rw.id2) : ''; }
  fromOps(kind, text) {   // messages from ground operations (taxi routes, takeoff clearance)
    if (!this.on) return false;
    const ident = (this.ops.groundApt() && this.ops.groundApt().ident) || this.dep;
    if (!this.st || this.st.kind !== kind || this.st.ident !== ident) this.st = this.station(kind, ident);
    this.tx(text);
    if (kind === 'tower' && /cleared for takeoff/.test(text)) { this.phase = 'tower'; this.toClr = true; }
    return true;
  }
  assign(a, text) {
    const A = this.as || {};
    this.as = { alt: a.alt !== undefined ? a.alt : A.alt ?? null, hdg: a.hdg !== undefined ? a.hdg : A.hdg ?? null, t: this.t, reached: false, bad: 0, warned: false, hBad: 0, hWarned: false, hT: a.hdg !== undefined ? this.t : A.hT || 0 };
    if (a.alt === undefined && A.alt != null) { this.as.reached = A.reached; this.as.warned = A.warned; }
    if (text) this.tx(text);
  }
  deviation(what, say) {
    this.devs.push(what); this.note('Pilot deviation: ' + what, true);
    if (say) this.tx(say);
  }
  setAP() {
    const pl = this.pl, A = this.as; if (!pl || !A) return;
    if (!pl.ap.on) { pl.ap.on = true; if (!pl.ap.spd) pl.ap.spd = Math.round(pl.ias / KT); }
    if (A.alt != null) pl.ap.alt = A.alt * FT;
    if (A.hdg != null) { pl.ap.nav = false; pl.ap.hdg = A.hdg % 360; }
    this.fx.toast(`Autopilot set: ${A.alt != null ? 'ALT ' + A.alt.toLocaleString() + ' ft' : ''}${A.hdg != null ? ' HDG ' + fmtHdg(A.hdg) : ''}`, 2);
  }
  setArr(ident, rw, end) {
    const ap = W.airports.get(ident); if (!ap) return;
    if (!rw) { const wd = this.ops.wind.dir * D2R; let sc = -1e12; for (const r of ap.rws) for (const e of [1, 2]) { const h = (e === 1 ? r.hdg1 : r.hdg2) * D2R, s = r.len * (r.grass ? 0.5 : 1) + Math.cos(h - wd) * this.ops.wind.spd * 40; if (s > sc) { sc = s; rw = r; end = e; } } }
    this.arr = { ident, ap, rw, end };
    this.ops.arrRw = { ap, rw, end, faf: false };
  }
  geo() {   // position relative to the arrival runway: along < 0 before the threshold, lat > 0 right of the centreline
    const a = this.arr, pl = this.pl; if (!a) return null;
    const t = a.end === 1 ? { lat: a.rw.lat1, lon: a.rw.lon1, e: a.rw.e1 } : { lat: a.rw.lat2, lon: a.rw.lon2, e: a.rw.e2 }, hd = (a.end === 1 ? a.rw.hdg1 : a.rw.hdg2);
    const tl = W.toLocal(t.lat, t.lon), h = hd * D2R, fx = Math.sin(h), fz = -Math.cos(h), dx = pl.pos.x - tl.x, dz = pl.pos.z - tl.z;
    return { tl, hd, fx, fz, along: dx * fx + dz * fz, lat: dx * Math.cos(h) + dz * Math.sin(h), e: (t.e ?? a.ap.elev ?? 0) / FT };
  }

  // ---------------- the radio menu ----------------
  items() {
    const o = this.ops, pl = this.pl, cs = o.callsign, L = [];
    if (!pl || pl.crashed) return L;
    const r = o.route, ph = this.phase;
    if (pl.wow && !o.landed && (ph === 'ground' || ph === 'tower')) {
      if (this.ifr && !this.ifrClr) L.push(['Request IFR clearance to ' + this.dest, () => this.reqClearance()]);
      if (o.atGate && !o.push && !o.doors) L.push(['Request pushback', () => { this.me(`${this.st ? this.st.name : 'Ground'}, ${cs}, request pushback.`); this.later(2, () => { this.tune('ground', this.dep); this.tx(`${cs}, pushback approved.`); this.later(1.2, () => o.togglePush()); }); }]);
      if (!r || !r.goal.R) L.push(['Request taxi to the runway', () => this.reqTaxi()]);
      if (r && r.hold && !r.cleared) L.push(['Ready for departure (at the hold line)', () => this.ready()]);
      if (this.toClr || (r && r.cleared)) L.push(['Read back takeoff clearance', () => this.me(`Cleared for takeoff runway ${this.depRwy()}, ${cs}.`)]);
    } else if (pl.wow && o.landed) {
      L.push(['Request taxi to parking', () => { this.me(`${this.st ? this.st.name : 'Ground'}, ${cs}, clear of the runway, request taxi to parking.`); this.later(2, () => { this.tune('ground', o.landApt || this.dest || this.dep); o.requestTaxi(false); }); }]);
    } else if (!pl.wow) {
      if (['dep', 'ctr', 'app'].includes(ph)) {
        L.push(['Request higher (+2,000 ft)', () => this.reqAlt(+2000)]);
        L.push(['Request lower (−2,000 ft)', () => this.reqAlt(-2000)]);
      }
      if ((ph === 'ctr' || ph === 'dep') && this.dest) L.push([`Request direct ${this.dest}`, () => { this.me(`${cs}, request direct ${this.dest}.`); this.later(2, () => { this.tx(`${cs}, cleared direct ${this.dest}.`); o.navI = Math.max(0, o.nav.length - 1); pl.ap.nav = true; if (this.as) this.as.hdg = null; }); }]);
      if (ph === 'ctr' && this.dest) L.push(['Request descent', () => { this.me(`${cs}, request descent.`); this.later(2, () => this.descend()); }]);
      if (ph === 'vfr' || (ph === 'twr' && this.vfrIn && !this.landClr)) {
        const near = o.nearestAirport(pl.pos.x, pl.pos.z, 60000);
        if (near) L.push([this.vfrIn && this.arr && this.arr.ident === near ? `Request landing clearance (${near})` : `Request landing at ${near}`, () => this.reqLanding(near)]);
      }
      if (ph === 'twr' && !this.landClr && !this.vfrIn) L.push(['Request landing clearance', () => this.reqLanding(this.arr ? this.arr.ident : this.dest)]);
      if (ph === 'twr' || ph === 'app') L.push(['Going around', () => this.goAround(true)]);
      if (!this.emerg) L.push(['Declare emergency (mayday)', () => this.emergency()]);
      if (this.as && (this.as.alt != null || this.as.hdg != null)) L.push(['Say again the last instruction', () => { const t = [...this.log].reverse().find(x => x.from && !x.me); if (t) this.tx(t.text); }]);
    }
    return L;
  }
  toggleMenu() { if (!this.on) return; this.menu = !this.menu; this.dirty = true; }
  choose(i) { const it = this.items()[i]; this.menu = false; this.dirty = true; if (it) it[1](); }
  reqClearance() {
    const o = this.ops, cs = o.callsign;
    this.tune('clr', this.dep);
    this.me(`${this.st.name}, ${cs}, IFR to ${this.dest}, request clearance.`);
    this.later(3, () => this.giveClearance());
  }
  giveClearance() {
    const o = this.ops, cs = o.callsign, dep = this.station('dep', this.dep);
    this.tx(`${cs}, cleared to ${this.dest} as filed, runway ${this.depRwy()} departure, climb and maintain ${fmtAlt(this.initAlt)}, expect ${fmtAlt(this.cruise)} ten minutes after departure, departure frequency ${dep.mhz}, squawk ${this.sq}.`);
    this.ifrClr = true;
    this.later(4, () => this.me(`Cleared to ${this.dest} as filed, ${fmtAlt(this.initAlt)}, squawk ${this.sq}, ${cs}.`));
    if (this.st && this.st.kind === 'clr') this.later(7, () => { this.tx(`${cs}, readback correct, contact ground ${mhz(this.dep, 'ground')} for push and taxi.`); this.later(2.5, () => this.tune('ground', this.dep)); });
  }
  reqTaxi() {
    const o = this.ops, cs = o.callsign;
    this.tune('ground', this.dep);
    this.me(`${this.st.name}, ${cs}, ${o.atGate ? 'at the gate' : 'on the apron'}, ready to taxi${this.ifrClr ? '' : this.ifr ? ', IFR to ' + this.dest : ', VFR'}.`);
    this.later(2.5, () => {
      if (this.ifr && !this.ifrClr) { this.tx(`${cs}, I have your clearance.`); this.later(1.5, () => this.giveClearance()); this.later(9, () => o.requestTaxi(false)); }
      else o.requestTaxi(false);
    });
  }
  ready() {
    const o = this.ops, r = o.route, cs = o.callsign;
    if (this.st && this.st.kind !== 'tower') this.tune('tower', this.dep);
    this.me(`${this.st.name}, ${cs}, holding short runway ${o.rwName(r.goal)}, ready for departure.`);
    const dh = r.hold.s - o.s;
    this.later(2.5, () => {
      if (dh > 60) this.tx(`${cs}, continue taxi, hold short runway ${o.rwName(r.goal)}, call me at the hold line.`);
      else this.atHold(r, true);
    });
  }
  atHold(r, asked) {   // the aircraft is stopped at the hold line: the tower clears it, or makes it wait for landing traffic
    const o = this.ops, cs = o.callsign;
    if (!this.on) { o.clear(r); return; }
    const go = () => { if (o.route === r && !r.cleared) o.clear(r); };
    if (!this.st || this.st.kind !== 'tower') {
      this.st = this.station('tower', this.dep); this.dirty = true;
      if (!asked) this.me(`${this.st.name}, ${cs}, holding short runway ${o.rwName(r.goal)}, ready.`);
    }
    if (!this.holdBusy && hash(cs + this.dep + Math.floor(Date.now() / 60000)) % 10 < 4) {
      this.holdBusy = true;
      this.later(2.5, () => this.tx(`${cs}, hold short runway ${o.rwName(r.goal)}, traffic on a three mile final, you're number one.`));
      this.later(22 + Math.random() * 15, go);
    } else this.later(2.5, go);
  }
  reqAlt(d) {
    const pl = this.pl, cs = this.ops.callsign, cur = this.as && this.as.alt != null ? this.as.alt : Math.round(pl.pos.y / FT / 1000) * 1000;
    const want = clamp(cur + d, 2000, Math.min(45000, (this.spec.perf.ceil || 41000)));
    this.me(`${cs}, request ${fmtAlt(want)}.`);
    this.later(2.5, () => this.assign({ alt: want }, `${cs}, ${want > pl.pos.y / FT ? 'climb' : 'descend'} and maintain ${fmtAlt(want)}.`));
  }
  descend() {
    const cs = this.ops.callsign, fe = this.destElev(), tgt = Math.max(fe + 3000, Math.min(11000 + Math.round(fe / 1000) * 1000, Math.round(this.pl.pos.y / FT / 1000) * 1000 - 4000));
    this.descended = true;
    this.assign({ alt: Math.round(tgt / 1000) * 1000 }, `${cs}, descend and maintain ${fmtAlt(Math.round(tgt / 1000) * 1000)}.`);
  }
  destElev() { const a = W.airports.get(this.dest); return a && a.elev != null ? a.elev / FT : 0; }
  reqLanding(ident) {
    const o = this.ops, cs = o.callsign, pl = this.pl;
    if (!ident) return;
    if (!this.arr || this.arr.ident !== ident) this.setArr(ident);
    this.tune('tower', ident); this.phase = 'twr'; this.vfrIn = true;
    const g = this.geo(), d = Math.hypot(g.along, g.lat) / NM;
    this.me(`${this.st.name}, ${cs}, ${Math.round(d)} miles out, ${fmtAlt(Math.round(pl.pos.y / FT / 100) * 100)}, inbound for landing.`);
    this.later(3, () => {
      if (d < 6 && g.along < 0 && Math.abs(g.lat) < 1.2 * NM) { this.landClr = true; this.tx(`${cs}, ${this.windStr()}, runway ${this.arrRwy()}, cleared to land.`); }
      else this.tx(`${cs}, ${this.st.name}, make straight-in runway ${this.arrRwy()}, report three mile final.`);
    });
  }
  goAround(said) {
    const o = this.ops, cs = o.callsign, g = this.geo(); if (!g) return;
    if (said) this.me(`${cs}, going around.`);
    this.landClr = false; this.goT = this.t;
    const fe = Math.round(g.e / 100) * 100, alt = Math.round((fe + 3000) / 1000) * 1000;
    this.later(2, () => {
      this.assign({ alt, hdg: Math.round(g.hd) }, `${cs}, roger, fly runway heading, climb and maintain ${fmtAlt(alt)}.`);
      if (this.ifr) this.later(25, () => this.handoff('app', this.arr.ident, () => { this.phase = 'app'; this.stage = 'vector'; this.vecT = 0; this.tx(`${cs}, radar contact, vectors for another approach runway ${this.arrRwy()}.`); }));
      else { this.vfrIn = true; this.later(20, () => this.tx(`${cs}, report three mile final runway ${this.arrRwy()}.`)); }
    });
  }
  emergency() {
    const o = this.ops, cs = o.callsign; this.emerg = true;
    this.me(`Mayday, mayday, mayday, ${cs}, declaring an emergency.`);
    const near = o.nearestAirport(this.pl.pos.x, this.pl.pos.z, 200000) || this.dest || this.dep;
    this.later(3, () => { this.setArr(near); this.landClr = true; this.as = null; this.tx(`${cs}, roger mayday, ${near} is the nearest airport, ${this.windStr()}, runway ${this.arrRwy()}, any runway available, cleared to land.`); });
  }

  // ---------------- per frame ----------------
  update(dt) {
    if (!this.on || !this.pl) return;
    const pl = this.pl, o = this.ops, cs = o.callsign;
    this.t += dt;
    for (let i = 0; i < this.q.length; i++) if (this.q[i].at <= this.t) { const f = this.q[i].fn; this.q.splice(i--, 1); f(); }
    if (pl.crashed) return;
    const altFt = pl.pos.y / FT, ph = this.phase;
    // departure: tower hands the flight to departure control
    if (!pl.wow && pl.agl > 120 && ['ground', 'tower', 'landed'].includes(ph)) {
      if (!this.toClr && !o.everCleared && !this.emerg && ph !== 'landed') this.deviation('took off without a takeoff clearance', `${cs}, you departed without a takeoff clearance, possible pilot deviation.`);
      this.toClr = false; this.landClr = false; this.arr = null;
      if (this.ifr) { this.phase = 'dep'; this.tune('tower', this.dep); this.handoff('dep', this.dep, () => this.assign({ alt: this.initAlt }, `${cs}, ${this.st.name}, radar contact, climb and maintain ${fmtAlt(this.initAlt)}.`)); }
      else { this.phase = 'vfr'; this.later(3, () => this.tx(`${cs}, frequency change approved. Call when you want to land.`)); }
    }
    // departure → center
    if (this.phase === 'dep' && (altFt > this.initAlt - 600 || this.distFrom(this.dep) > 25 * NM) && !this.hand) {
      this.hand = true; this.handoff('ctr', this.dep, () => { this.phase = 'ctr'; this.hand = false; this.assign({ alt: this.cruise }, `${cs}, ${this.st.name}, ${this.cruise > altFt ? 'climb' : 'maintain'} and maintain ${fmtAlt(this.cruise)}.`); });
    }
    // center: top of descent, then approach control
    if (this.phase === 'ctr' && this.dest && !this.hand) {
      const d = this.distFrom(this.dest) / NM, fe = this.destElev();
      if (!this.descended && d < (altFt - fe - 3000) / 1000 * 3 + 25 && altFt > fe + 6000) this.descend();
      if (d < 45) { this.hand = true; this.setArr(this.dest); this.handoff('app', this.dest, () => { this.phase = 'app'; this.hand = false; this.stage = 'vector'; this.vecT = 0; const a = Math.round((this.destElev() + 3000) / 1000) * 1000; this.assign({ alt: a }, `${cs}, ${this.st.name}, descend and maintain ${fmtAlt(a)}, expect ILS runway ${this.arrRwy()}, ${this.windStr()}.`); }); }
    }
    if (this.phase === 'app' && !this.hand) this.vectors(dt);
    // tower on arrival
    if (this.phase === 'twr' && this.arr && !pl.wow) {
      const g = this.geo(), aligned = Math.abs(wrap180(pl.heading - g.hd)) < 35, inCone = g.along < 0 && Math.abs(g.lat) < Math.max(400, -g.along * 0.25);
      if (this.vfrIn && !this.landClr && aligned && inCone && -g.along < 3.4 * NM && !this.asked3) { this.asked3 = true; this.me(`${this.st.name}, ${cs}, three mile final runway ${this.arrRwy()}.`); this.later(2.5, () => { this.landClr = true; this.tx(`${cs}, ${this.windStr()}, runway ${this.arrRwy()}, cleared to land.`); }); }
      if (!this.landClr && !this.askedLand && aligned && inCone && -g.along < 2 * NM && pl.agl < 400 && !this.asked3) { this.askedLand = true; this.tx(`${cs}, ${this.st.name}, say intentions. You are not cleared to land.`); }
      const low = pl.agl < 120 && -g.along < 4 * NM;
      if (low) this.low = true;
      if (this.low && pl.vel.y > 4 && pl.agl > 150 && this.t - this.goT > 30 && !o.landed) { this.low = false; this.goAround(false); }
    }
    // landing
    if (o.landed && !this.lastLanded) {
      const apt = o.landApt || (this.arr && this.arr.ident) || this.dep;
      if (!this.landClr && !this.emerg) this.deviation('landed without a landing clearance', `${cs}, you landed without a clearance. Possible pilot deviation, advise you call the tower.`);
      if (!this.st || this.st.kind !== 'tower') this.st = this.station('tower', apt);
      this.phase = 'landed'; this.landClr = false; this.as = null; this.vfrIn = false; this.asked3 = false; this.askedLand = false; this.low = false; this.descended = false; this.hand = false;
      this.later(1, () => this.tx(`${cs}, welcome to ${placeName(apt)}, turn off at the next taxiway, contact ground ${mhz(apt, 'ground')}.`));
      this.later(3.5, () => { this.st = this.station('ground', apt); this.dirty = true; this.me(`${this.st.name}, ${cs}, clear of the runway.`); });
    }
    this.lastLanded = o.landed;
    this.compliance(dt);
    this.traffic(dt);
  }
  distFrom(ident) { const a = W.airports.get(ident); if (!a) return 1e9; const l = W.toLocal(a.lat, a.lon); return Math.hypot(l.x - this.pl.pos.x, l.z - this.pl.pos.z); }
  vectors(dt) {
    const pl = this.pl, cs = this.ops.callsign, g = this.geo(); if (!g) return;
    this.vecT += dt;
    if (this.stage === 'vector') {
      const side = Math.sign(g.lat) || 1, h = g.hd * D2R;
      // the intercept fix 12 nm out, moved off to the aircraft's side when it is far from the centreline
      const off = Math.abs(g.lat) > 3 * NM || g.along > -8 * NM ? side * 3.5 * NM : 0, back = g.along > -8 * NM ? 15 * NM : 12 * NM;
      const tx = g.tl.x - g.fx * back + Math.cos(h) * off, tz = g.tl.z - g.fz * back + Math.sin(h) * off;
      const dist = Math.hypot(tx - pl.pos.x, tz - pl.pos.z), brg = Math.round((Math.atan2(tx - pl.pos.x, -(tz - pl.pos.z)) / D2R + 360) % 360 / 10) * 10;
      const established = g.along < -3 * NM && g.along > -25 * NM && Math.abs(g.lat) < 1.6 * NM && Math.abs(wrap180(pl.track - g.hd)) < 50;
      if (established || (dist < 2.5 * NM && g.along < -6 * NM)) {
        const ih = Math.round((g.hd - side * 30 + 360) % 360 / 10) * 10, a = this.as && this.as.alt;
        this.stage = 'cleared';
        this.assign({ hdg: established ? null : ih }, `${cs}, ${Math.max(1, Math.round(-g.along / NM - 8))} miles from the final approach fix, ${established ? '' : 'turn ' + (wrap180(ih - pl.heading) > 0 ? 'right' : 'left') + ' heading ' + fmtHdg(ih) + ', '}maintain ${fmtAlt(a || 3000)} until established, cleared ILS runway ${this.arrRwy()} approach.`);
        this.apptT = this.t;
        return;
      }
      const cur = this.as && this.as.hdg;
      if ((cur == null || Math.abs(wrap180(brg - cur)) >= 20) && this.vecT > 20) {
        this.vecT = 0;
        this.assign({ hdg: brg % 360 || 360 }, `${cs}, ${cur == null ? 'fly' : 'turn ' + (wrap180(brg - pl.heading) > 0 ? 'right' : 'left')} heading ${fmtHdg(brg)}, vectors ILS runway ${this.arrRwy()}.`);
      }
    } else if (this.stage === 'cleared') {
      if (this.as && this.as.hdg != null && Math.abs(g.lat) < 0.8 * NM) this.as.hdg = null;   // established: fly the localizer
      if ((Math.abs(g.lat) < 1 * NM && -g.along < 11 * NM) || this.t - this.apptT > 150) {
        this.stage = ''; this.hand = true;
        this.handoff('tower', this.arr.ident, () => { this.phase = 'twr'; this.hand = false; this.as = null; this.landClr = true; this.tx(`${cs}, ${this.st.name}, ${this.windStr()}, runway ${this.arrRwy()}, cleared to land.`); });
      }
    }
  }
  compliance(dt) {
    const pl = this.pl, A = this.as, cs = this.ops.callsign;
    if (pl.wow || this.emerg) return;
    if (A && A.alt != null) {
      const alt = pl.pos.y / FT, dev = alt - A.alt, vs = pl.vel.y;
      if (Math.abs(dev) < 200) A.reached = true;
      const wrong = A.reached ? Math.abs(dev) > 300 : (this.t - A.t > 25 && ((dev > 300 && vs > 1.5) || (dev < -300 && vs < -1.5)));
      A.bad = wrong ? A.bad + dt : Math.max(0, A.bad - dt);
      if (A.bad > 15 && !A.warned) { A.warned = true; this.deviation(`altitude (${Math.round(alt).toLocaleString()} ft, assigned ${A.alt.toLocaleString()})`, `${cs}, check altitude, maintain ${fmtAlt(A.alt)}.`); }
    }
    if (A && A.hdg != null && !(pl.ap.on && pl.ap.nav)) {
      const off = Math.abs(wrap180(pl.track - A.hdg));
      A.hBad = this.t - A.hT > 25 && off > 25 ? A.hBad + dt : Math.max(0, A.hBad - dt);
      if (A.hBad > 20 && !A.hWarned) { A.hWarned = true; this.deviation(`heading (assigned ${fmtHdg(A.hdg)})`, `${cs}, check heading, fly heading ${fmtHdg(A.hdg)}.`); }
    }
    if (!this.spec.mil && pl.pos.y / FT < 10000 && pl.ias / KT > 265 && !this.spdWarned && this.st) {
      this.spdBad = (this.spdBad || 0) + dt;
      if (this.spdBad > 12) { this.spdWarned = true; this.deviation('speed over 250 kt below 10,000 ft', `${cs}, reduce speed to 250 knots.`); }
    } else this.spdBad = 0;
  }
  traffic(dt) {
    const pl = this.pl, cs = this.ops.callsign; let ta = false;
    for (const tr of W.allTraffic()) {
      const dx = tr.pos.x - pl.pos.x, dz = tr.pos.z - pl.pos.z, d = Math.hypot(dx, dz), dy = (tr.pos.y - pl.pos.y) / FT;
      if (d < 1.2 * NM && Math.abs(dy) < 800 && !pl.wow) ta = true;
      if (d > 6 * NM || Math.abs(dy) > 2500 || pl.wow || !this.st || this.phase === 'landed') continue;
      const last = this.adv.get(tr); if (last != null && this.t - last < 150) continue;
      this.adv.set(tr, this.t);
      const rel = wrap180(Math.atan2(dx, -dz) / D2R - pl.heading), clock = ((Math.round(rel / 30) % 12) + 12) % 12 || 12;
      const th = Math.atan2(tr.vel.x, -tr.vel.z) / D2R, dd = Math.abs(wrap180(th - pl.track));
      const dir = dd < 45 ? 'same direction' : dd > 135 ? 'opposite direction' : wrap180(th - pl.track) > 0 ? 'crossing left to right' : 'crossing right to left';
      const lvl = Math.abs(dy) < 300 ? 'same altitude' : `${(Math.round(Math.abs(dy) / 100) * 100).toLocaleString('en-US')} feet ${dy > 0 ? 'above' : 'below'}`;
      this.tx(`${cs}, traffic ${clock} o'clock, ${Math.max(1, Math.round(d / NM))} mile${Math.round(d / NM) > 1 ? 's' : ''}, ${dir}, ${lvl}, ${tr.spec ? tr.spec.name.replace(/^(Airbus|Boeing|Cessna|Beechcraft|Lockheed C-130J)\s+/, '').split(' ')[0] : 'type unknown'}.`);
      break;
    }
    if (ta && !this.ta) { this.fx.say('Traffic, traffic', 'tcas'); this.taT = this.t; }
    this.ta = ta;
  }

  // ---------------- panel ----------------
  render(show) {
    const vis = show && this.on && !!this.pl;
    this.el.style.display = vis ? 'block' : 'none';
    if (!vis) return;
    const now = performance.now();
    if (!this.dirty && now - this.renderT < 500) return;
    this.dirty = false; this.renderT = now;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const st = this.st, A = this.as, its = this.menu ? this.items() : [];
    const asg = A && (A.alt != null || A.hdg != null) ? `<div class="as">${A.alt != null ? 'ALT ' + A.alt.toLocaleString() : ''}${A.hdg != null ? ' &nbsp;HDG ' + fmtHdg(A.hdg) : ''}${this.landClr ? ' &nbsp;CLRD LAND' : ''}<button data-act="ap" title="Set the autopilot to the assigned altitude and heading">Set AP</button></div>`
      : this.landClr ? '<div class="as">CLEARED TO LAND RWY ' + esc(this.arrRwy()) + '</div>' : '';
    const lines = this.log.slice(-5).map(m => {
      const age = this.t - m.t, cls = (m.me ? 'me' : '') + (m.bad ? ' bad' : '') + (age > 40 ? ' old' : '');
      return `<p class="${cls}">${m.me ? '▸ ' : m.from ? `<span class="fr">${esc(m.from)}:</span> ` : ''}${esc(m.text)}</p>`;
    }).join('');
    this.el.innerHTML = `<div class="ah"><b>COM1 ${st ? st.mhz : '122.75'}</b><span>${st ? esc(st.name) : 'Unicom (no ATC)'}</span><span class="sq">SQK ${this.sq}</span></div>${asg}<div class="lg">${lines || '<p class="me">No transmissions yet.</p>'}</div>` +
      (this.menu ? `<div class="mn">${its.length ? its.map((it, i) => `<button data-i="${i}"><kbd>${i + 1}</kbd>${esc(it[0])}</button>`).join('') : '<p class="me" style="margin:2px 0">Nothing to request right now.</p>'}</div>` : '') +
      `<div class="ft"><button data-act="menu" style="background:none;border:0;color:#6fb0ff;cursor:pointer;padding:0;font:inherit">${this.menu ? '` close · 1–' + Math.max(1, its.length) + ' choose' : '` RADIO — talk to ATC'}</button></div>`;
  }
}
