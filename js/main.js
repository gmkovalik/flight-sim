import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AIRCRAFT, AIRPORTS, AIRPORT_MAP } from './data.js';
import { buildAircraft, attachGLB } from './models.js';
import { buildCockpit } from './cockpit.js';
import * as W from './world.js';
import { Plane, atmos } from './flight.js';
import { Combat, Warship, Bandit } from './combat.js';
import { VEHICLES, VEHICLE_MAP, Vehicle, Service, setupBattle, updateOrdnance, shiftOrdnance, resetOrdnance, ordnanceList, vehicleModel } from './drive.js';
import { Hud } from './hud.js';
import { Underwater } from './underwater.js';
import { Strike } from './strike.js';
import { Sound } from './audio.js';
import { Ops, seatsOf, parseWaypoint } from './ops.js';
import { Atc } from './atc.js';
import { LOOKS, defaultPerson, speeds } from './people.js';
import { overpassQuery } from './osm.js';

const D2R = Math.PI / 180, KT = 0.514444, FT = 0.3048;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------------- settings & choices ----------------
const DEF = { scheme: 'simple', invert: false, mouseYoke: false, sens: 1, gamepad: true, crashes: true, fuelUse: true, torque: true, voice: true, units: 'imperial', lod: 1.7, maxZ: '17', imagery: 'esri', buildings: true, cars: 2, ships: 14, air: 6, fov: 65, scale: 1, panel: true, cockpit3d: true, trees: true, hudAlways: false, vol: 0.7 };
const DEFC = { ac: 'c172', apt: 'KSFO', rwy: '', start: 'runway', tod: 13, windDir: 270, windSpd: 8, turb: '1', clouds: '2', cloudBase: 4500, vis: 80, mission: 'free', bandits: 2, difficulty: '1', enemyType: 'su27', invuln: false, infAmmo: false, fuelPct: 60, payPct: 60, dest: 'KLAX', loadPct: 85, flightNo: '', missionId: 'b-sfo-lax' };
const COMBAT = new Set(['battle', 'dogfight', 'strike', 'naval']);
const isCombat = () => COMBAT.has(C.mission);
const store = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch (e) { return { ...d }; } };
const S = store('fs.settings', DEF), C = store('fs.choice', DEFC);
// one-time migration: the Cessna 172 is the default aircraft
try { if (!localStorage.getItem('fs.v2')) { C.ac = 'c172'; localStorage.setItem('fs.v2', '1'); } } catch (e) { /* storage unavailable */ }
const save = () => { try { localStorage.setItem('fs.settings', JSON.stringify(S)); localStorage.setItem('fs.choice', JSON.stringify(C)); } catch (e) { /* storage unavailable */ } };

// ---------------- renderer & scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true;   // used to open the cockpit tub in the fuselage shell
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(S.fov, innerWidth / innerHeight, 0.3, 2.5e6);
scene.add(camera);
W.init(scene); W.setAniso(renderer.capabilities.getMaxAnisotropy());
const uw = new Underwater(scene);
// image-based lighting for aircraft paint and metal (only PBR materials use it)
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const hud = new Hud($('hud'), $('panel'), $('map'));
const snd = new Sound();
const fx = {
  sound: (n, p, size) => snd.play(n, p ? p.distanceTo(camera.position) : 0, size),
  msg: (t, d) => toast(t, d), infAmmo: false, invuln: false,
};
const combat = new Combat(scene, fx);
const strike = new Strike(scene); strike.sound = fx.sound; combat.nukes = strike;
const service = new Service(scene, combat, (t, d) => toast(t, d), AIRCRAFT);
const ops = new Ops(scene, { toast: (t, d) => toast(t, d), say: (t, k) => S.voice && snd.say(t, k, 0) });
const atc = new Atc(ops, { toast: (t, d) => toast(t, d), say: (t, k) => S.voice && snd.say(t, k, 2), voice: () => S.voice });
ops.fx.radio = (k, t) => atc.fromOps(k, t);
ops.fx.atHold = r => atc.atHold(r);
let simRate = 1;   // time compression in cruise (autopilot on)
const ALL = [...AIRCRAFT, ...VEHICLES];
const specOf = id => ALL.find(a => a.id === id) || AIRCRAFT[0];
// blob shadow
const shTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 4, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false }));
shadow.renderOrder = 2; scene.add(shadow); shadow.visible = false;

function resize() {
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1) * S.scale);
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  hud.resize();
  combat.setScale(renderer.domElement.height / (2 * Math.tan(camera.fov * D2R / 2)));
}
addEventListener('resize', resize);

// ---------------- toast ----------------
let toastT = 0;
function toast(t, d = 3) { $('toast').textContent = t; toastT = performance.now() + d * 1000; }

// ---------------- state ----------------
let cockpit = null, tub = null;
let state = 'menu', plane = null, model = null, view = 'chase', hudOn = true, mapOn = true, panelOn = true, firing = false;
let flightStart = 0, endShown = false, crashT = 0, lightsOn = true, menuFromPause = false;
const look = { yaw: 0, pitch: 0, dist: 1, oyaw: 0.4, opitch: 0.15 };
const camState = { q: new THREE.Quaternion(), pos: new THREE.Vector3(), flyby: null, init: false };
const env = { wind: new THREE.Vector3(), turb: 1, time: 0, ground: null };
let callouts = {}, gpwsT = 0;

// ---------------- UI: aircraft ----------------
function specRows(a) {
  const e = a.eng;
  const eng = e.type === 'turbofan' ? `${e.n} × ${e.ab ? 'afterburning ' : ''}turbofan, ${e.kn} kN${e.ab ? ' dry / ' + e.ab + ' kN wet' : ''}` : `${e.n} × ${e.type}, ${Math.round(e.kw * 1.341)} hp`;
  const w = a.weapons;
  const arm = w ? [w.gun ? w.gun.name + ' (' + w.gun.rounds + ')' : null, ...w.missiles.filter(m => m.n).map(m => m.n + ' × ' + m.name), w.bombs ? w.bombs.n + ' × ' + w.bombs.name : null].filter(Boolean).join(', ') || 'None' : 'None';
  return [['Role', a.role], ['Crew', a.crew], ['Length / span', `${a.len} m / ${a.span} m`], ['Wing area', a.S + ' m²'], ['Empty / max weight', `${a.empty.toLocaleString()} / ${a.mtow.toLocaleString()} kg`],
    ['Engines', eng], ['Cruise', a.perf.cruise + ' kt TAS'], ['Never exceed', a.perf.mmo && a.perf.mmo > 1 ? 'Mach ' + a.perf.mmo : a.perf.vne + ' kt' + (a.perf.mmo ? ' / M ' + a.perf.mmo : '')],
    ['Stall / rotate', `${a.perf.vs} / ${a.perf.vr} kt`], ['Ceiling', a.perf.ceil.toLocaleString() + ' ft'], ['Controls', a.ctrl.fbw ? 'Fly-by-wire' : 'Conventional'], ['Limit load', `+${a.ctrl.glim} g`], ['Armament', arm]];
}
function vehRows(v) {
  if (v.cls === 'person') {
    const L = C.person || defaultPerson(), s = speeds(L);
    return [['Type', 'On foot'], ['Walking as', L.sex === 'm' ? 'Man' : 'Woman'], ['Height', (L.height || 1.7).toFixed(2) + ' m'], ['Walking', (s.walk * 3.6).toFixed(1) + ' km/h'], ['Running', (s.run * 3.6).toFixed(1) + ' km/h']];
  }
  const w = v.weapons, sea = v.cls === 'ship' || v.cls === 'sub';
  const arm = w ? [w.gun ? w.gun.name + ' (' + w.gun.rounds + ')' : null, w.mg ? w.mg.name : null, w.torp ? w.torp.n + ' × ' + w.torp.name : null, ...(w.missiles || []).map(m => m.n + ' × ' + m.name)].filter(Boolean).join(', ') : 'None';
  const mass = v.mass >= 1e6 ? Math.round(v.mass / 1000).toLocaleString() + ' t' : v.mass >= 10000 ? (v.mass / 1000).toFixed(1) + ' t' : v.mass.toLocaleString() + ' kg';
  const pw = v.power >= 5000 ? Math.round(v.power / 1000) + ' MW' : Math.round(v.power * 1.341).toLocaleString() + ' hp';
  const spd = sea ? Math.round(v.vmax / KT) + ' kt' + (v.vsub ? ' surfaced / ' + Math.round(v.vsub / KT) + ' kt dived' : '') : Math.round(v.vmax * 3.6) + ' km/h';
  const fuel = v.nuclear ? 'S9G reactor (no refuelling)' : v.fuel >= 10000 ? Math.round(v.fuel / 1000).toLocaleString() + ' t ' + v.fuelName : Math.round(v.fuel / (v.fuelName === 'Petrol' ? 0.745 : 0.82)) + ' L ' + v.fuelName;
  const rows = [['Type', v.cat], ['Crew', v.crew], ['Mass', mass], ['Power', pw + (v.turbine ? ', gas turbine' : '')], ['Top speed', spd], ['Fuel', fuel], ['Armament', arm]];
  if (v.testDepth) rows.push(['Test depth', v.testDepth + ' m']);
  return rows;
}
function renderAcList() {
  const cats = [...new Set(ALL.map(a => a.cat))];
  $('acList').innerHTML = cats.map(c => `<h4>${esc(c)}</h4>` + ALL.filter(a => a.cat === c).map(a => `<div class="item${a.id === C.ac ? ' sel' : ''}" tabindex="0" data-ac="${a.id}"><span>${esc(a.name)}</span><span>${a.mil ? 'MIL' : 'CIV'} · ${a.mtow >= 1e6 ? Math.round(a.mtow / 1000).toLocaleString() + ' t' : a.mtow >= 10000 ? Math.round(a.mtow / 1000) + ' t' : a.mtow + ' kg'}</span></div>`).join('')).join('');
}
function selectAc(id) {
  if (!ALL.some(x => x.id === id)) id = 'c172';
  C.ac = id; save(); renderAcList();
  const a = specOf(id), veh = VEHICLE_MAP.has(id), person = a.cls === 'person';
  if (person) { if (!C.person || C.person.seed !== LOOKS[C.person.sex]?.seed) { C.person = { ...LOOKS[C.person && C.person.sex === 'm' ? 'm' : 'f'] }; save(); } a.look = C.person; syncPersonUI(); }
  $('personBox').style.display = person ? '' : 'none';
  $('acName').textContent = a.name;
  $('acSpecs').innerHTML = (veh ? vehRows(a) : specRows(a)).map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('');
  $('payPct').closest('.row').style.display = veh ? 'none' : '';
  $('fuelPct').closest('.row').style.display = a.nuclear || person ? 'none' : '';
  $('acDesc').textContent = a.desc;
  preview.set(a);
  updateSummary();
}
// the person you walk as: the woman or the man (people.js LOOKS)
function syncPersonUI() { if (C.person) $('perSex').value = C.person.sex; }
$('perSex').addEventListener('change', () => { C.person = { ...LOOKS[$('perSex').value] }; save(); selectAc(C.ac); });
$('acList').addEventListener('click', e => { const it = e.target.closest('[data-ac]'); if (it) selectAc(it.dataset.ac); });
$('acList').addEventListener('keydown', e => { if (e.key === 'Enter') { const it = e.target.closest('[data-ac]'); if (it) selectAc(it.dataset.ac); } });

// rotating preview
const preview = (() => {
  const cv = $('acPrev');
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
  const sc = new THREE.Scene(); sc.background = new THREE.Color('#0F131A');
  const pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  sc.add(new THREE.HemisphereLight(0xdfe8f2, 0x20242c, 0.9)); const dl = new THREE.DirectionalLight(0xffffff, 2.4); dl.position.set(4, 6, 3); sc.add(dl);
  dl.castShadow = true; dl.shadow.mapSize.set(2048, 2048); dl.shadow.bias = -0.0005; dl.shadow.normalBias = 0.02;
  const fc = document.createElement('canvas'); fc.width = fc.height = 256; const fx = fc.getContext('2d');
  const gr = fx.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, 'rgba(66,78,98,0.9)'); gr.addColorStop(0.7, 'rgba(28,34,44,0.6)'); gr.addColorStop(1, 'rgba(15,19,26,0)');
  fx.fillStyle = gr; fx.fillRect(0, 0, 256, 256); fx.strokeStyle = 'rgba(245,197,24,0.5)'; fx.lineWidth = 1.5; fx.beginPath(); fx.arc(128, 128, 88, 0, Math.PI * 2); fx.stroke();
  const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace;
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: ft, transparent: true, depthWrite: false })); sc.add(grid);
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45 })); catcher.position.y = 0.01; catcher.receiveShadow = true; sc.add(catcher);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 2000);
  let obj = null, rad = 10, ang = 0.8, lookY = null;
  return {
    set(spec) {
      if (obj) sc.remove(obj);
      if (spec.cls) {   // vehicle, ship or submarine
        const m = vehicleModel(spec); obj = m.root; rad = m.radius; sc.add(obj);
        lookY = null; if (spec.cls === 'person') { rad = m.hgt * 0.55; lookY = m.hgt * 0.52; }
        obj.position.y = spec.cls === 'ship' ? (m.draft || 0) : spec.cls === 'sub' ? m.R : 0;
        obj.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
      } else { const m = buildAircraft(spec); obj = m.root; rad = m.radius; sc.add(obj); attachGLB(m, spec); obj.position.y = spec.geo.gear.h; }
      grid.scale.setScalar(rad * 1.6); catcher.scale.setScalar(rad * 3);
      dl.position.set(4, 7, 3).normalize().multiplyScalar(rad * 3);
      const c = dl.shadow.camera; c.left = c.bottom = -rad * 1.3; c.right = c.top = rad * 1.3; c.near = 0.1; c.far = rad * 8; c.updateProjectionMatrix();
    },
    render() {
      if (!obj || state !== 'menu' && !menuFromPause) return;
      const w = cv.clientWidth, h = cv.clientHeight; if (!w) return;
      if (cv.width !== Math.round(w * devicePixelRatio)) { r.setPixelRatio(devicePixelRatio); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
      ang += 0.004;
      const dd = rad * 3.3 / Math.min(1, cam.aspect / 1.6);
      cam.position.set(Math.sin(ang) * dd, lookY != null ? lookY * 1.25 : rad * 0.75, Math.cos(ang) * dd); cam.lookAt(0, lookY != null ? lookY : rad * 0.12, 0);
      r.render(sc, cam);
    },
  };
})();

// ---------------- UI: airports ----------------
function aptLabel(id) { const a = AIRPORT_MAP.get(id); return a ? `${a[0]} — ${a[1]}, ${a[2]}` : `${id} (runway data)`; }
function renderAptList() {
  const q = $('aptSearch').value.trim().toLowerCase();
  let rows = AIRPORTS.filter(a => !q || (a[0] + ' ' + a[1] + ' ' + a[2]).toLowerCase().includes(q));
  const groups = { civil: 'Major airports', scenic: 'Scenic and challenging', mil: 'Military air bases' };
  let html = '';
  for (const g of ['civil', 'scenic', 'mil']) {
    const list = rows.filter(a => a[8] === g); if (!list.length) continue;
    html += `<h4>${groups[g]}</h4>` + list.map(a => `<div class="item${a[0] === C.apt ? ' sel' : ''}" tabindex="0" data-apt="${a[0]}"><span>${a[0]} ${esc(a[1])}</span><span>${esc(a[2].split(',').pop().trim())}</span></div>`).join('');
  }
  if (q.length >= 2) {
    const Q = q.toUpperCase(), extra = [];
    for (const [id, ap] of W.airports) { if (extra.length > 60) break; if (id.startsWith(Q) && !AIRPORT_MAP.has(id)) extra.push(ap); }
    if (extra.length) html += '<h4>All runways worldwide (OurAirports)</h4>' + extra.map(ap => `<div class="item${ap.ident === C.apt ? ' sel' : ''}" tabindex="0" data-apt="${esc(ap.ident)}"><span>${esc(ap.ident)}</span><span>${ap.rws.length} rwy · ${Math.round(Math.max(...ap.rws.map(r => r.len)))} m</span></div>`).join('');
  }
  $('aptList').innerHTML = html || '<div class="item"><span>No match. Runway data loads in a few seconds — try again.</span></div>';
}
function bestRunway(ap) {
  const wd = C.windDir * D2R;
  let best = null, score = -1e9;
  for (const rw of ap.rws) for (const end of [1, 2]) {
    const h = (end === 1 ? rw.hdg1 : rw.hdg2) * D2R;
    const s = rw.len * (rw.grass ? 0.5 : 1) + Math.cos(h - wd) * C.windSpd * 40;
    if (s > score) { score = s; best = rw.idx + ':' + end; }
  }
  return best;
}
function selectApt(id) {
  C.apt = id; save(); renderAptList();
  const ap = W.airports.get(id);
  $('aptName').textContent = aptLabel(id);
  const sel = $('rwySel');
  if (!ap) { sel.innerHTML = '<option>Runway data loading…</option>'; return; }
  sel.innerHTML = ap.rws.flatMap(rw => [[rw, 1], [rw, 2]]).map(([rw, e]) => `<option value="${rw.idx}:${e}">RWY ${esc(e === 1 ? rw.id1 : rw.id2)} · ${Math.round(e === 1 ? rw.hdg1 : rw.hdg2)}° true · ${Math.round(rw.len).toLocaleString()} m × ${Math.round(rw.w)} m${rw.grass ? ' · grass' : ''}</option>`).join('');
  if (!C.rwy || !ap.rws.some(r => C.rwy.startsWith(r.idx + ':'))) C.rwy = bestRunway(ap);
  sel.value = C.rwy;
  const a = AIRPORT_MAP.get(id);
  $('aptInfo').textContent = `${ap.lat.toFixed(4)}°, ${ap.lon.toFixed(4)}° · elevation ${ap.elev != null ? Math.round(ap.elev / FT).toLocaleString() + ' ft' : 'unknown'}${a ? '' : ' · runway geometry from OurAirports'}`;
  if (state === 'menu') menuOrigin();
  updateSummary();
}
$('aptList').addEventListener('click', e => { const it = e.target.closest('[data-apt]'); if (it) selectApt(it.dataset.apt); });
$('aptList').addEventListener('keydown', e => { if (e.key === 'Enter') { const it = e.target.closest('[data-apt]'); if (it) selectApt(it.dataset.apt); } });
$('aptSearch').addEventListener('input', renderAptList);
$('rwySel').addEventListener('change', e => { C.rwy = e.target.value; save(); updateSummary(); });
$('startSel').addEventListener('change', e => { C.start = e.target.value; save(); updateSummary(); });

// ---------------- UI: weather, mission, settings ----------------
const bindRange = (id, key, fmt, after) => {
  const el = $(id), out = $(id + 'V');
  el.value = C[key];
  const upd = () => { C[key] = +el.value; if (out) out.textContent = fmt(+el.value); save(); after && after(); updateSummary(); };
  el.addEventListener('input', upd); if (out) out.textContent = fmt(+el.value);
};
bindRange('tod', 'tod', v => `${String(Math.floor(v)).padStart(2, '0')}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`, () => W.setTime(C.tod));
bindRange('windDir', 'windDir', v => v + '°');
bindRange('windSpd', 'windSpd', v => v + ' kt');
bindRange('cloudBase', 'cloudBase', v => v + ' ft');
bindRange('vis', 'vis', v => v + ' km', () => W.setVisibility(C.vis));
bindRange('bandits', 'bandits', v => String(v));
bindRange('fuelPct', 'fuelPct', v => v + '%');
bindRange('payPct', 'payPct', v => v + '%');
for (const id of ['turb', 'clouds', 'difficulty', 'enemyType']) {
  const el = $(id);
  if (id === 'enemyType') el.innerHTML = AIRCRAFT.filter(a => a.cat === 'Fighters' || a.id === 'p51' || a.id === 'a10').map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
  el.value = C[id]; el.addEventListener('change', () => { C[id] = el.value; save(); updateSummary(); });
}
$('startSel').value = C.start;
for (const id of ['invuln', 'infAmmo']) { $(id).checked = C[id]; $(id).addEventListener('change', () => { C[id] = $(id).checked; save(); }); }
document.querySelectorAll('input[name=mission]').forEach(r => { r.checked = r.value === C.mission; r.addEventListener('change', () => { C.mission = r.value; if (r.value === 'custom') { const m = curMission(); if (m) applyMission(m, true); } else if (r.value === 'airline' && C.start !== 'gate') { C.start = 'gate'; $('startSel').value = 'gate'; } save(); updateSummary(); }); });

// ---------------- airline flight and the mission designer ----------------
bindRange('loadPct', 'loadPct', v => v + '%', () => airlineInfo());
$('destIcao').value = C.dest; $('flightNo').value = C.flightNo;
$('destIcao').addEventListener('input', () => { C.dest = $('destIcao').value.trim().toUpperCase(); save(); airlineInfo(); updateSummary(); });
$('flightNo').addEventListener('input', () => { C.flightNo = $('flightNo').value.trim(); save(); });
function routeInfo(dep, dest, wps, spec) {
  const pts = [W.airports.get(dep), ...wps, dest ? W.airports.get(dest) : null].filter(Boolean);
  let km = 0; for (let i = 1; i < pts.length; i++) km += W.distGeo(pts[i - 1], pts[i]) / 1000;
  const h = km / (spec.perf.cruise * 1.852 * 0.85);
  return { km, h, txt: km ? `${Math.round(km / 1.852).toLocaleString()} nm · about ${Math.floor(h)}:${String(Math.round(h % 1 * 60)).padStart(2, '0')} in the air at ${spec.perf.cruise} kt` : '' };
}
function airlineInfo() {
  const a = specOf(C.ac), seats = a.cls ? 0 : seatsOf(a), el = $('airlineInfo'); if (!el) return;
  const bad = C.dest && W.airports.size && !W.airports.has(C.dest);
  el.textContent = a.cls || !seats ? `The ${a.name} carries no passengers; choose an airliner or a civil aircraft.` : bad ? `Unknown airport ${C.dest}` :
    `${Math.round(seats * C.loadPct / 100)} of ${seats} seats · ${C.apt} → ${C.dest || '(no destination: a local flight)'}${C.dest ? ' · ' + routeInfo(C.apt, C.dest, [], a).txt : ''}`;
  el.style.color = bad ? 'var(--bad)' : '';
}
const BUILTIN = [
  { id: 'b-sfo-lax', name: 'Bay Area shuttle', brief: 'A full A320 trip: board at a San Francisco gate, push back, taxi, fly down the coast and park at Los Angeles.', ac: 'a320', dep: 'KSFO', start: 'gate', dest: 'KLAX', pax: 156, cargo: 1500, waypoints: [], tod: 9, windDir: 290, windSpd: 12, clouds: '1', vis: 80, timeLimit: 0, maxFpm: 600, endAt: 'park', callsign: 'Skyline 214' },
  { id: 'b-sfo-taxi', name: 'Taxi practice at SFO', brief: 'Close the doors, push back, follow the green lights to the departure runway and stop at the hold line for your clearance.', ac: 'b738', dep: 'KSFO', start: 'gate', dest: '', pax: 0, cargo: 0, waypoints: [], tod: 14, windDir: 280, windSpd: 14, clouds: '2', vis: 60, timeLimit: 20, maxFpm: 0, endAt: 'runway', callsign: 'Skyline 52' },
  { id: 'b-hnl-ogg', name: 'Island hopper', brief: 'A King Air from Honolulu to Kahului on Maui with ten passengers, passing Molokai.', ac: 'kingair', dep: 'PHNL', start: 'gate', dest: 'PHOG', pax: 10, cargo: 200, waypoints: ['PHMK 8000'], tod: 16, windDir: 60, windSpd: 15, clouds: '2', vis: 90, timeLimit: 0, maxFpm: 500, endAt: 'park', callsign: 'Island 7' },
  { id: 'b-lhr-jfk', name: 'Transatlantic', brief: 'A 777-300ER from London Heathrow to New York JFK. Use the autopilot with NAV and time compression (.) in cruise.', ac: 'b77w', dep: 'EGLL', start: 'gate', dest: 'KJFK', pax: 340, cargo: 12000, waypoints: [], tod: 11, windDir: 250, windSpd: 10, clouds: '3', vis: 50, timeLimit: 0, maxFpm: 600, endAt: 'park', callsign: 'Skyline 1' },
  { id: 'b-sfo-hnl', name: 'Dreamliner to Hawaii', brief: 'A 787-9 from San Francisco to Honolulu. Watch the baggage trains load the holds, then fly it with the head-up display (cockpit view, key 1).', ac: 'b789', dep: 'KSFO', start: 'gate', dest: 'PHNL', pax: 240, cargo: 9000, waypoints: [], tod: 8, windDir: 290, windSpd: 10, clouds: '1', vis: 80, timeLimit: 0, maxFpm: 600, endAt: 'park', callsign: 'United 1787' },
  { id: 'b-cdg-fco', name: 'Paris to Rome', brief: 'An A320 from Charles de Gaulle to Rome Fiumicino. Wave to the Eiffel Tower on the way out, pass the Leaning Tower of Pisa, then fly low over St Peter\'s and the Colosseum before landing.', ac: 'a320', dep: 'LFPG', start: 'gate', dest: 'LIRF', pax: 168, cargo: 2000, waypoints: ['EIFFEL 3500', 'PISA 7000', 'STPETERS 3000', 'COLOSSEUM 2500'], tod: 10, windDir: 240, windSpd: 8, clouds: '1', vis: 90, timeLimit: 0, maxFpm: 600, endAt: 'park', callsign: 'Skyline 1866' },
  { id: 'b-rome-tour', name: 'Rome sightseeing', brief: 'A Skyhawk from Roma Urbe over the Eternal City: St Peter\'s and its square, Castel Sant\'Angelo, the Pantheon, the Vittoriano and the Colosseum, then back to Urbe.', ac: 'c172', dep: 'LIRU', start: 'runway', dest: 'LIRU', pax: 0, cargo: 0, waypoints: ['STPETERS 1500', 'SANTANGELO 1500', 'PANTHEON 1500', 'VITTORIANO 1500', 'COLOSSEUM 1500'], tod: 17, windDir: 250, windSpd: 6, clouds: '0', vis: 90, timeLimit: 0, maxFpm: 500, endAt: 'land', callsign: 'Cessna 3RM' },
  { id: 'b-paris-tour', name: 'Paris by night', brief: 'Take off from Le Bourget at dusk and fly over the lit-up city: Sacré-Cœur, the Arc de Triomphe, the Eiffel Tower, the Louvre Pyramid and Notre-Dame.', ac: 'c172', dep: 'LFPB', start: 'runway', dest: 'LFPB', pax: 0, cargo: 0, waypoints: ['SACRECOEUR 1800', 'ARCTRIOMPHE 1500', 'EIFFEL 1800', 'LOUVRE 1500', 'NOTREDAME 1500'], tod: 19.5, windDir: 230, windSpd: 6, clouds: '0', vis: 70, timeLimit: 0, maxFpm: 500, endAt: 'land', callsign: 'Cessna FPAR' },
  { id: 'b-london-tour', name: 'Thames run', brief: 'From London City along the river: Tower Bridge, the London Eye and Big Ben, then back to land at City.', ac: 'kingair', dep: 'EGLC', start: 'runway', dest: 'EGLC', pax: 6, cargo: 100, waypoints: ['TOWERBRIDGE 1500', 'LONDONEYE 1500', 'BIGBEN 1500'], tod: 14, windDir: 240, windSpd: 10, clouds: '2', vis: 60, timeLimit: 0, maxFpm: 500, endAt: 'land', callsign: 'Thames 1' },
  { id: 'b-nyc-tour', name: 'Hudson River tour', brief: 'From Teterboro down the Hudson to the Statue of Liberty, back past the Empire State Building.', ac: 'c172', dep: 'KTEB', start: 'runway', dest: 'KTEB', pax: 0, cargo: 0, waypoints: ['40.80,-73.97 1300', 'LIBERTY 1000', 'EMPIRESTATE 1500'], tod: 12, windDir: 300, windSpd: 8, clouds: '1', vis: 90, timeLimit: 0, maxFpm: 500, endAt: 'land', callsign: 'Cessna 1NY' },
  { id: 'b-goldengate', name: 'Under the Golden Gate', brief: 'From Half Moon Bay up the coast to the Golden Gate Bridge, a lap of the bay, and back.', ac: 'c172', dep: 'KHAF', start: 'runway', dest: 'KHAF', pax: 0, cargo: 0, waypoints: ['GOLDENGATE 1200', '37.81,-122.40 1500', '37.73,-122.50 1500'], tod: 18, windDir: 280, windSpd: 12, clouds: '1', vis: 80, timeLimit: 0, maxFpm: 500, endAt: 'land', callsign: 'Cessna 9GG' },
  { id: 'b-giza', name: 'The Pyramids', brief: 'A King Air from Cairo out over the Giza plateau: the Great Pyramid, Khafre, Menkaure and the Sphinx.', ac: 'kingair', dep: 'HECA', start: 'runway', dest: 'HECA', pax: 8, cargo: 100, waypoints: ['KHUFU 2500', 'MENKAURE 2000', 'SPHINX 2000'], tod: 16.5, windDir: 340, windSpd: 10, clouds: '0', vis: 70, timeLimit: 0, maxFpm: 500, endAt: 'land', callsign: 'Nile 4' },
  { id: 'b-sydney', name: 'Sydney Harbour', brief: 'Out of Sydney Kingsford Smith and over the harbour: the Opera House and the Harbour Bridge.', ac: 'c172', dep: 'YSSY', start: 'runway', dest: 'YSSY', pax: 0, cargo: 0, waypoints: ['OPERAHOUSE 1500', 'HARBOURBRIDGE 1500'], tod: 9, windDir: 160, windSpd: 10, clouds: '1', vis: 90, timeLimit: 0, maxFpm: 500, endAt: 'land', callsign: 'Cessna VHSY' },
  { id: 'b-haf-pattern', name: 'Pattern work', brief: 'Take off from Half Moon Bay in the Skyhawk, fly a circuit and land back on the runway gently.', ac: 'c172', dep: 'KHAF', start: 'runway', dest: 'KHAF', pax: 0, cargo: 0, waypoints: [], tod: 10, windDir: 300, windSpd: 8, clouds: '1', vis: 80, timeLimit: 15, maxFpm: 400, endAt: 'land', callsign: 'Cessna 4KS' },
];
let missions;
try { missions = JSON.parse(localStorage.getItem('fs.missions') || 'null'); } catch (e) { missions = null; }
if (!Array.isArray(missions) || !missions.length) missions = BUILTIN.map(m => ({ ...m }));
const saveMissions = () => { try { localStorage.setItem('fs.missions', JSON.stringify(missions)); } catch (e) { /* storage unavailable */ } };
const curMission = () => missions.find(m => m.id === C.missionId) || missions[0] || null;
const MD = { mdName: 'name', mdBrief: 'brief', mdAc: 'ac', mdDep: 'dep', mdStart: 'start', mdDest: 'dest', mdPax: 'pax', mdCargo: 'cargo', mdEnd: 'endAt', mdTod: 'tod', mdVis: 'vis', mdWindDir: 'windDir', mdWindSpd: 'windSpd', mdClouds: 'clouds', mdTime: 'timeLimit', mdFpm: 'maxFpm', mdCall: 'callsign' };
const NUMK = new Set(['pax', 'cargo', 'tod', 'vis', 'windDir', 'windSpd', 'timeLimit', 'maxFpm']);
$('mdAc').innerHTML = AIRCRAFT.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
function renderMissions() {
  const m = curMission();
  $('mdSel').innerHTML = missions.map(x => `<option value="${esc(x.id)}">${esc(x.name || 'Untitled')}${x.dep ? ' — ' + esc(x.dep) + (x.dest && x.dest !== x.dep ? ' → ' + esc(x.dest) : '') : ''}</option>`).join('');
  $('mdBox').querySelectorAll('input:not([type=file]),textarea,select:not(#mdSel)').forEach(el => { el.disabled = !m; });
  if (!m) { $('mdInfo').textContent = 'No missions. Press New to make one.'; return; }
  $('mdSel').value = m.id;
  for (const [id, k] of Object.entries(MD)) $(id).value = m[k] ?? '';
  $('mdWps').value = (m.waypoints || []).join('\n');
  missionInfo();
}
function missionInfo() {
  const m = curMission(); if (!m) return;
  const spec = AIRCRAFT.find(a => a.id === m.ac) || AIRCRAFT[0], errs = [], have = W.airports.size > 0;
  if (!m.dep) errs.push('Set a departure airport');
  else if (have && !W.airports.has(m.dep)) errs.push(`Unknown airport ${m.dep}`);
  if (m.dest && have && !W.airports.has(m.dest)) errs.push(`Unknown airport ${m.dest}`);
  const wps = (m.waypoints || []).map(w => ({ w, p: have ? parseWaypoint(w) : {} }));
  for (const x of wps) if (!x.p) errs.push(`Waypoint "${x.w}" not understood`);
  const seats = seatsOf(spec);
  if (m.pax > seats) errs.push(`The ${spec.name} has ${seats} seats`);
  if (m.pax && m.start !== 'gate') errs.push('Passengers board only with a gate start (they are counted as aboard)');
  if (m.endAt === 'runway' && m.start !== 'gate' && m.start !== 'runway') errs.push('"Cleared at the runway" needs a ground start');
  const r = have && m.dep ? routeInfo(m.dep, m.dest, wps.map(x => x.p).filter(Boolean), spec) : null;
  $('mdInfo').textContent = errs.length ? errs.join(' · ') : r && r.txt ? 'Route ' + r.txt : 'Local flight';
  $('mdInfo').style.color = errs.length && !/counted as aboard/.test(errs.join()) ? 'var(--bad)' : '';
}
function applyMission(m, ui) {
  if (AIRCRAFT.some(a => a.id === m.ac)) C.ac = m.ac;
  if (m.dep && W.airports.has(m.dep)) { if (C.apt !== m.dep) C.rwy = ''; C.apt = m.dep; }
  if (m.start) C.start = m.start;
  for (const k of ['tod', 'windDir', 'windSpd', 'vis']) if (m[k] !== '' && m[k] != null && isFinite(+m[k])) C[k] = +m[k];
  if (m.clouds != null && m.clouds !== '') C.clouds = String(m.clouds);
  save();
  if (!ui) return;
  selectAc(C.ac); if (W.airports.has(C.apt)) selectApt(C.apt);
  $('startSel').value = C.start; $('clouds').value = C.clouds;
  for (const id of ['tod', 'windDir', 'windSpd', 'vis']) { $(id).value = C[id]; $(id).dispatchEvent(new Event('input')); }
}
$('mdSel').addEventListener('change', () => { C.missionId = $('mdSel').value; save(); renderMissions(); if (C.mission === 'custom') applyMission(curMission(), true); updateSummary(); });
$('mdBox').addEventListener('input', e => {
  const m = curMission(); if (!m || e.target.id === 'mdSel' || e.target.id === 'mdFile') return;
  const id = e.target.id;
  if (id === 'mdWps') m.waypoints = e.target.value.split('\n').map(s => s.trim()).filter(Boolean);
  else if (MD[id]) { const k = MD[id]; let v = e.target.value; if (k === 'dep' || k === 'dest') v = v.trim().toUpperCase(); if (NUMK.has(k)) v = v === '' ? 0 : +v; m[k] = v; }
  saveMissions(); missionInfo();
  if (id === 'mdName' || id === 'mdDep' || id === 'mdDest') { const o = $('mdSel').selectedOptions[0]; if (o) o.textContent = (m.name || 'Untitled') + (m.dep ? ' — ' + m.dep + (m.dest && m.dest !== m.dep ? ' → ' + m.dest : '') : ''); }
  if (C.mission === 'custom' && ['mdAc', 'mdDep', 'mdStart'].includes(id)) { applyMission(m, false); updateSummary(); }
});
const newId = () => 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
$('mdNew').addEventListener('click', () => { const m = { id: newId(), name: 'New mission', brief: '', ac: C.ac && !VEHICLE_MAP.has(C.ac) ? C.ac : 'a320', dep: C.apt, start: 'gate', dest: '', pax: 0, cargo: 0, waypoints: [], tod: C.tod, windDir: C.windDir, windSpd: C.windSpd, clouds: C.clouds, vis: C.vis, timeLimit: 0, maxFpm: 0, endAt: 'park', callsign: '' }; missions.push(m); C.missionId = m.id; save(); saveMissions(); renderMissions(); $('mdName').focus(); $('mdName').select(); });
$('mdDup').addEventListener('click', () => { const s = curMission(); if (!s) return; const m = JSON.parse(JSON.stringify(s)); m.id = newId(); m.name = (s.name || 'Mission') + ' (copy)'; missions.push(m); C.missionId = m.id; save(); saveMissions(); renderMissions(); });
$('mdDel').addEventListener('click', () => { const s = curMission(); if (!s || !confirm(`Delete the mission "${s.name}"?`)) return; missions = missions.filter(x => x !== s); C.missionId = missions[0] ? missions[0].id : ''; save(); saveMissions(); renderMissions(); updateSummary(); });
$('mdExport').addEventListener('click', () => {
  const s = curMission(); if (!s) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify({ flightSimMission: 1, ...s }, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = (s.name || 'mission').replace(/[^\w-]+/g, '_') + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
});
$('mdImport').addEventListener('click', () => $('mdFile').click());
$('mdFile').addEventListener('change', async () => {
  const f = $('mdFile').files[0]; $('mdFile').value = ''; if (!f) return;
  try {
    const j = JSON.parse(await f.text()), list = Array.isArray(j) ? j : [j]; let n = 0;
    for (const o of list) {
      if (!o || typeof o !== 'object') continue;
      const m = { id: newId(), name: String(o.name || 'Imported mission').slice(0, 60), brief: String(o.brief || '').slice(0, 500), ac: String(o.ac || 'a320'), dep: String(o.dep || '').toUpperCase().slice(0, 8), start: ['gate', 'runway', 'final', 'pattern', 'cruise'].includes(o.start) ? o.start : 'gate',
        dest: String(o.dest || '').toUpperCase().slice(0, 8), waypoints: Array.isArray(o.waypoints) ? o.waypoints.map(String).slice(0, 40) : [], endAt: ['park', 'land', 'runway'].includes(o.endAt) ? o.endAt : 'park', callsign: String(o.callsign || '').slice(0, 24), clouds: String(o.clouds ?? '1') };
      for (const k of NUMK) m[k] = isFinite(+o[k]) ? +o[k] : 0;
      missions.push(m); C.missionId = m.id; n++;
    }
    save(); saveMissions(); renderMissions(); toast(n ? `Imported ${n} mission${n > 1 ? 's' : ''}` : 'No missions in that file');
  } catch (e) { toast('That file is not a mission (JSON)'); }
});
document.querySelectorAll('[data-set]').forEach(el => {
  const k = el.dataset.set;
  if (el.type === 'radio') el.checked = S[k] === el.value; else if (el.type === 'checkbox') el.checked = !!S[k]; else el.value = S[k];
  el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
    if (el.type === 'radio') { if (el.checked) S[k] = el.value; } else if (el.type === 'checkbox') S[k] = el.checked; else S[k] = el.type === 'range' ? +el.value : el.value;
    save(); applySettings(); renderKeys();
  });
});
function applySettings() {
  W.settingsRef.lod = +S.lod; W.settingsRef.maxZ = +S.maxZ;
  if (W.settingsRef.imagery !== S.imagery) W.settingsRef.imagery = S.imagery;
  W.setDensity({ ships: +S.ships, air: +S.air, cars: +S.cars });
  camera.fov = +S.fov; snd.setVolume(+S.vol); resize();
  $('ap').style.display = state === 'fly' && S.scheme === 'advanced' ? 'block' : 'none';
}
function renderKeys() {
  const t = (title, rows, on) => `<fieldset class="box"${on ? ' style="border-color:rgba(245,197,24,.45)"' : ''}><legend>${title}${on ? ' (active)' : ''}</legend><table class="keys">${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table></fieldset>`;
  const k = s => s.split(' ').map(x => `<kbd>${x}</kbd>`).join(' ');
  $('keysBox').innerHTML =
    t('Simple — WASD / arrows', [[k('W S') + ' or ' + k('↑ ↓'), 'Pitch down / up (stick forward / back)'], [k('A D') + ' or ' + k('← →'), 'Roll left / right'], [k('Q E'), 'Rudder left / right'], [k('Shift Ctrl'), 'Throttle up / down (also + − or PgUp PgDn); tap Shift again at 100% for afterburner'], ['', 'Automatic trim, turn coordination, wings-level and stall protection']], S.scheme === 'simple') +
    t('Advanced — full aircraft controls', [[k('↑ ↓') + ' / ' + k('Num8 Num2'), 'Elevator (push / pull)'], [k('← →') + ' / ' + k('Num4 Num6'), 'Ailerons'], [k('Q E'), 'Rudder and nosewheel steering'], [k('Shift Ctrl') + ' ' + k('PgUp PgDn'), 'Throttle up / down; ' + k('F1') + ' idle, ' + k('F2 F3') + ' step, ' + k('F4') + ' full / afterburner'], [k('[ ]') + ' / ' + k('Num7 Num1'), 'Elevator trim nose down / up'], [k('Y'), 'Mouse yoke on / off'], [k('Backspace'), 'Reverse thrust (on ground, idle)'], [k('P'), 'Autopilot (heading, altitude) — panel bottom right'], ['Gamepad', 'Left stick pitch/roll, right stick rudder, triggers throttle, A gun, B missile, X flares, Y camera']], S.scheme === 'advanced') +
    t('Aircraft systems', [[k('G'), 'Landing gear'], [k('F V'), 'Flaps extend / retract one notch'], [k('B'), 'Wheel brakes (hold); ' + k('Shift') + '+' + k('B') + ' parking brake'], [k('/'), 'Speed brake / spoilers'], [k('L'), 'Exterior lights'], [k('P'), 'Autopilot engage / disengage']]) +
    t('Air traffic control', [[k('`') + ' or ' + k("'"), 'Radio menu (or click RADIO in the ATC box, top right); then ' + k('1') + '–' + k('9') + ' to choose: IFR clearance, pushback, taxi, ready for departure, higher / lower, direct, descent, landing, going around, mayday'], ['', 'Controllers hand you from Clearance → Ground → Tower → Departure → Center → Approach → Tower → Ground. Fly the assigned altitude and heading (shown in the box; Set AP copies them to the autopilot). Deviations, takeoffs or landings without a clearance and speeding below 10,000 ft are noted in the flight result'], ['', 'Traffic advisories call out nearby aircraft; TRAFFIC warns when one is within about a mile']]) +
    t('Airports, taxiing and airline flights', [[k('6'), 'Ask ground control for a taxi route (to the runway, or to a stand after landing): green centreline lights lead the way, red stop bars at the hold line'], [k('7'), 'Pushback from the gate (doors closed); ' + k('A D') + ' swing the tail, ' + k('7') + ' again to stop'], [k('8'), 'Taxi assist: speed hold (you steer) → auto-taxi along the route → off. ' + k('Shift Ctrl') + ' change the taxi speed'], [k('9'), 'Doors open / closed (parking brake set). At a gate the jet bridge connects and passengers board or leave'], [k('0'), 'Operations panel on / off'], [k('A D'), 'On the ground below 40 kt also steer the nosewheel'], [k('.'), 'On the ground: speed up boarding ×10 / ×60 · in flight with the autopilot on: time ×2 / ×4'], [k('Shift') + '+' + k('P'), 'Autopilot NAV: fly the flight plan, then the final approach'], ['', 'Stop at the hold line and wait for the takeoff clearance. After landing, follow the docking display at the stand: stop on STOP and set the parking brake']]) +
    t('Views and display', [[k('Tab'), 'Next camera'], [k('1 2 3 4 5'), 'Cockpit, chase, orbit, fly-by, tower'], ['Mouse drag', 'Look around / orbit'], ['Wheel', 'Zoom'], [k('H'), 'HUD and data on / off'], [k('M'), 'Moving map'], [k('I'), 'Instrument panel'], [k('Esc'), 'Pause menu']]) +
    t('Combat', [[k('Space'), 'Guns (hold)'], [k('Enter'), 'Fire selected missile'], [k('R'), 'Select IR / radar / air-to-ground missile'], [k('T'), 'Next target (the sim also auto-tracks what you look at)'], [k('U'), 'Designate / lock what is in the centre of view (or a ground point)'], [k('K'), 'Radar range'], [k('Shift') + k('K'), 'Radar on / standby'], [k('J'), 'Target camera'], [k('N'), 'Release bomb (follow the CCIP pipper)'], [k('Shift') + k('N'), 'Release a B61 nuclear bomb (bomb-carrying aircraft; above 3,000 ft, then get 15 km clear)'], [k('C'), 'Flares']]) +
    t('Zoom', [[k('Z'), 'Zoom 1× / 2× / 4× / 8×'], [k('X'), 'Hold to zoom in close'], ['Mouse wheel', 'Zoom (cockpit) / camera distance']]) +
    t('Fuel and ammunition (all vehicles and aircraft)', [[k('O'), 'Call for fuel / rearm (press again to stop). Aircraft: stop on an airfield, parking brake (Shift+B), throttle idle. In the air: call a tanker (F-16, F-22, A-10, B-52 boom; F/A-18 probe), then fly formation behind it; ' + k('Shift') + '+' + k('O') + ' sends it home'], ['', 'Cars: O points you to the nearest real petrol station, then stop there and press O. Humvee and tank: supply trucks drive up. Warships: a fleet oiler comes alongside (UNREP), hold course at 5–16 kt. Yacht: within 300 m of shore. Submarine: nuclear, never refuels'], [k('.'), 'Speed up the service time ×1 / ×10 / ×60']]) +
    t('Cars and tanks', [[k('W S') + ' / ' + k('↑ ↓'), 'Accelerate / brake and reverse'], [k('A D') + ' / ' + k('← →'), 'Steer (tanks pivot on the spot)'], [k('B'), 'Hand brake'], [k('E'), 'Engine on / off'], ['Mouse drag', 'Look around: the turret or roof gun follows your view'], [k('Space'), 'Fire the gun (hold) · tanks: the fire-control computer lays the gun on a selected target'], [k('R'), 'Tank: main gun / coax machine gun · Humvee: TOW missile'], [k('Enter'), 'Fire missile (needs lock)'], [k('C'), 'Smoke grenades'], [k('1'), 'Inside view: driver\'s seat or the tank driver\'s periscopes; press 1 again for the gunner\'s sight or roof gun']]) +
    t('Ships and submarine', [[k('W S'), 'Engine telegraph ahead / astern (Stop, Slow, Half, Full, Flank)'], [k('A D'), 'Rudder'], [k('↑ ↓'), 'Submarine: order deeper / shallower'], [k('P'), 'Submarine: periscope depth; ' + k('Shift') + '+' + k('P') + ' surface'], [k('Space'), 'Ship: fire the gun (hold) · Submarine: active sonar ping'], [k('Enter'), 'Fire missile, or torpedo on the submarine'], [k('R'), 'Next weapon (torpedo / Harpoon on the sub)'], [k('C'), 'Chaff or noisemakers'], [k('1'), 'Ship: bridge · Submarine: control room (live mast displays, sonar, fire control); 1 again for the periscope'], [k('.'), 'Time compression ×1 / ×2 / ×4 / ×8 (drops to ×1 on a threat)']]);
}
function updateSummary() {
  const a = specOf(C.ac), ap = W.airports.get(C.apt);
  const [ri, e] = (C.rwy || '').split(':'), rw = ri ? W.runways[+ri] : null;
  if (a.cls) { const sea = a.cls === 'ship' || a.cls === 'sub'; $('sumLine').textContent = `${a.name} · ${sea ? 'off the coast near ' + C.apt : 'at ' + C.apt} · ${C.mission === 'free' ? (sea ? 'Free sailing' : 'Free drive') : 'Battle'}`; $('flyBtn').textContent = $('flyBtn').disabled ? 'Loading…' : sea ? 'Sail' : 'Drive'; return; }
  if (!$('flyBtn').disabled) $('flyBtn').textContent = 'Fly';
  const m = C.mission === 'custom' ? curMission() : null;
  const what = C.mission === 'airline' ? `Airline flight${C.dest ? ' to ' + C.dest : ''}` : m ? `Mission: ${m.name}` : ({ free: 'Free flight', battle: 'Battle', dogfight: 'Air combat', strike: 'Ground strike', naval: 'Naval strike', custom: 'My missions (none)' })[C.mission];
  $('sumLine').textContent = `${a.name} · ${C.apt}${rw && C.start !== 'gate' ? ' RWY ' + (e === '1' ? rw.id1 : rw.id2) : ''} · ${$('startSel').selectedOptions[0]?.textContent.split(/[,(]/)[0].trim() || ''} · ${what}`;
  airlineInfo();
}
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showTab(t) { document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === t)); document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.id === 'p-' + t)); }

// ---------------- menu background ----------------
function menuOrigin() {
  const ap = W.airports.get(C.apt), a = AIRPORT_MAP.get(C.apt);
  const lat = ap ? ap.lat : a ? a[3] : 37.6, lon = ap ? ap.lon : a ? a[4] : -122.4;
  W.setOrigin(lat, lon); W.resetDynamic();
  camState.menuElev = ap && ap.elev != null ? ap.elev : 0;
}

// ---------------- flight start ----------------
function geoAlong(rw, end, metres) {
  const f = metres / rw.len, la0 = end === 1 ? rw.lat1 : rw.lat2, lo0 = end === 1 ? rw.lon1 : rw.lon2, la1 = end === 1 ? rw.lat2 : rw.lat1, lo1 = end === 1 ? rw.lon2 : rw.lon1;
  return { lat: la0 + (la1 - la0) * f, lon: lo0 + (lo1 - lo0) * f };
}
// ---------------- vehicle start (cars, armour, ships, submarine) ----------------
let veh = null, seaWarp = 1;   // seaWarp: time compression for ships and the submarine (.)
async function loadElevAround(lat, lon, zs) {
  const ps = [];
  for (const z of zs) { const tx = Math.floor(W.lon2tx(lon, z)), ty = Math.floor(W.lat2ty(lat, z)); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) ps.push(W.loadElev(z, tx + dx, ty + dy, 0)); }
  await Promise.race([Promise.all(ps), new Promise(r => setTimeout(r, 9000))]);
}
// The centre of the town or city an airport serves (OpenStreetMap place nodes): the biggest nearby place wins.
async function findTown(lat, lon) {
  // the city the airport is listed under, geocoded with Nominatim (quick); Overpass place nodes as the fallback
  const a = AIRPORT_MAP.get(C.apt), key = 'fs.town.' + C.apt;
  try { const hit = JSON.parse(localStorage.getItem(key) || 'null'); if (hit) return hit; } catch (e) { /* storage unavailable */ }
  if (a && a[2]) {
    try {
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=en&q=' + encodeURIComponent(a[2]), { signal: ac.signal }); clearTimeout(to);
      const js = r.ok ? await r.json() : null;
      if (js && js[0] && W.distGeo({ lat, lon }, { lat: +js[0].lat, lon: +js[0].lon }) < 80000) {
        const t = { lat: +js[0].lat, lon: +js[0].lon, name: a[2].split(',')[0].trim() };
        try { localStorage.setItem(key, JSON.stringify(t)); } catch (e) { /* storage unavailable */ }
        return t;
      }
    } catch (e) { /* fall through to Overpass */ }
  }
  try {
    const js = await Promise.race([overpassQuery(`[out:json][timeout:25];node["place"~"^(city|town)$"](around:40000,${lat.toFixed(4)},${lon.toFixed(4)});out qt 80;`, 'town1:' + lat.toFixed(2) + ',' + lon.toFixed(2), 16000, Date.now() + 20000), new Promise(r => setTimeout(() => r(null), 21000))]);
    let best = null, bs = -1e9;
    for (const e of (js && js.elements) || []) {
      if (e.lat == null) continue;
      const pop = parseInt(String((e.tags && e.tags.population) || '').replace(/[^0-9]/g, '')) || (e.tags && e.tags.place === 'city' ? 150000 : 15000);
      const d = W.distGeo({ lat, lon }, { lat: e.lat, lon: e.lon }), sc = Math.log(pop) - d / 12000;
      if (sc > bs) { bs = sc; best = { lat: e.lat, lon: e.lon, name: (e.tags && (e.tags['name:en'] || e.tags.name)) || '' }; }
    }
    return best;
  } catch (e) { return null; }
}
async function startDrive(spec) {
  if (!W.airports.has(C.apt)) { toast('Runway data is still loading'); return; }
  snd.init(); applySettings();
  fx.infAmmo = C.infAmmo; fx.invuln = C.invuln;
  const ap = W.airports.get(C.apt), sea = spec.cls === 'ship' || spec.cls === 'sub';
  let [ri, ee] = (C.rwy || bestRunway(ap)).split(':'); let rw = W.runways[+ri]; const end = +ee || 1;
  if (!rw || rw.apt !== C.apt) rw = ap.rws[0];
  state = 'loading'; endShown = false;
  $('menu').classList.remove('show'); $('pause').classList.remove('show'); $('end').classList.remove('show'); $('loading').classList.add('show');
  if (veh) { veh.dispose(); veh = null; }
  if (model && !plane?.isVehicle) scene.remove(model.root);
  plane = null; model = null; cockpit = null; tub = null; service.reset(); resetOrdnance(scene); ops.reset(); atc.reset(); simRate = 1;
  let o = geoAlong(rw, end, 0), hdg = (end === 1 ? rw.hdg1 : rw.hdg2) * D2R;
  const person = spec.cls === 'person'; let town = null;
  if (person) {   // on foot: start in the middle of the town or city the airport serves
    spec.look = C.person || defaultPerson();
    $('loadText').textContent = 'Finding the nearest town…'; $('loadSub').textContent = '';
    town = await findTown(o.lat, o.lon);
    if (town) o = town;
  }
  W.setOrigin(o.lat, o.lon); W.resetDynamic(); combat.reset();
  W.setTime(C.tod); W.setVisibility(C.vis);
  $('loadText').textContent = sea ? 'Looking for open water…' : 'Fetching elevation…';
  await loadElevAround(o.lat, o.lon, sea ? [8, 10, 12] : [12]);
  if (sea) {   // nearest open water deep enough for the hull, searched in widening rings
    const need = spec.cls === 'sub' ? -70 : spec.hull === 'yacht' ? -6 : spec.hull === 'patrol' ? -10 : -25;
    let found = null;
    for (let r = 1500; r <= 120000 && !found; r += r < 20000 ? 1000 : 4000) for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r, g = W.toGeo(x, z);
      if (W.rawElev(g.lat, g.lon) < need) { found = g; break; }
    }
    if (!found) { $('loading').classList.remove('show'); exitToMenu(); toast(`No sea deep enough for the ${spec.name} near ${C.apt}. Pick a coastal airport such as KSFO, KSAN or LIRN.`, 7); return; }
    W.setOrigin(found.lat, found.lon); o = found;
    await loadElevAround(o.lat, o.lon, [10, 12]);
    let best = -1e9;   // head for the deepest water nearby
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, f = { x: Math.sin(a), z: -Math.cos(a) }; let s = 0; for (const d of [1000, 2500, 5000]) { const g = W.toGeo(f.x * d, f.z * d); s -= Math.max(-200, W.rawElev(g.lat, g.lon)); } if (s > best) { best = s; hdg = a; } }
  }
  const elev = sea ? 0 : (end === 1 ? rw.e1 : rw.e2) ?? W.rawElev(o.lat, o.lon);
  W.setClouds(+C.clouds, (elev || 0) + C.cloudBase * FT);
  veh = new Vehicle(spec, scene, { fuelFrac: C.fuelPct / 100 });
  veh.msgFn = (t, d) => toast(t, d);
  veh.model.root.traverse(ob => { if (ob.isMesh) ob.castShadow = true; });
  if (sea) veh.place(0, 0, hdg);
  else if (person) { veh.place(0, 0, hdg); veh.needStreet = true; }
  else { const g = geoAlong(rw, end, Math.min(60, rw.len * 0.05)), l = W.toLocal(g.lat, g.lon); veh.place(l.x, l.z, hdg); }
  plane = veh; model = veh.model;
  const wd = C.windDir * D2R, ws = C.windSpd * KT; env.wind.set(-Math.sin(wd) * ws, 0, Math.cos(wd) * ws); env.turb = +C.turb;
  combat.setPlayer(veh, 1); veh.initCombat(combat);
  view = 'chase'; camState.init = false; look.yaw = look.pitch = 0; look.dist = 1; seaWarp = 1;
  const t0 = performance.now();
  await new Promise(res => {
    const tick = () => {
      W.update(0.016, camera, { agl: 0, buildings: S.buildings, trees: S.trees });
      updateCamera(0.016);
      const st = W.terrainStats(), n = W.netStats(), prog = st.desired ? 1 - st.loading / st.desired : 0;
      $('loadBar').style.width = Math.round(Math.max(0.05, prog) * 100) + '%';
      $('loadText').textContent = `Streaming terrain and imagery — ${st.tiles} tiles ready`;
      $('loadSub').textContent = `${n.active} downloads active, ${n.queued} queued`;
      if ((st.loading <= 2 && performance.now() - t0 > 800) || performance.now() - t0 > 15000) res(); else setTimeout(tick, 120);
    };
    tick();
  });
  if (!sea) veh.place(veh.pos.x, veh.pos.z, veh.hdg);   // elevation refined while loading
  if (person && S.buildings) {   // wait for the streets, then stand on the pavement of the nearest one
    const t1 = performance.now();
    await new Promise(res => {
      const tick = () => {
        W.update(0.016, camera, { agl: 2, buildings: S.buildings, trees: S.trees }); updateCamera(0.016);
        const s = W.streetSpot(veh.pos.x, veh.pos.z, 700), os = W.osmStats();
        $('loadText').textContent = 'Loading the streets' + (town && town.name ? ' of ' + town.name : '') + '…';
        $('loadSub').textContent = os.loading + ' map downloads active';
        $('loadBar').style.width = Math.min(100, 30 + (performance.now() - t1) / 450) + '%';
        if (s || performance.now() - t1 > 45000) { if (s) { veh.place(s.x, s.z, s.hdg); veh.needStreet = false; veh.street = s.name; } res(); } else setTimeout(tick, 150);
      };
      tick();
    });
  }
  if (person) toast(`On foot${town && town.name ? ' in ' + town.name : ''}${veh.street ? ', ' + veh.street : ''} · W/S walk, A/D turn, Shift run, Space jump`, 6);
  else if (isCombat() || C.mission === 'battle') setupBattle(combat, veh, { difficulty: +C.difficulty, bandits: C.bandits, enemySpec: AIRCRAFT.find(a => a.id === C.enemyType) }, { Warship, Bandit });
  else toast(sea ? `${spec.name} · ${C.apt} coast · W/S engine orders, A/D rudder` : `${spec.name} · ${C.apt} · W/S drive, A/D steer`, 5);
  $('loading').classList.remove('show');
  state = 'fly'; flightStart = performance.now(); crashT = 0;
  applySettings();
  if (person) { $('hint').textContent = 'Esc menu · Tab camera · 1 first person · H HUD · M map · W/S walk · A/D turn · Shift run · Space jump · drag to look around'; return; }
  $('hint').textContent = 'Esc menu · Tab camera · H HUD · M map · O refuel / rearm · ' + (sea ? 'W/S engine order · A/D rudder' + (spec.cls === 'sub' ? ' · ↑/↓ depth · P periscope depth' : '') : 'W/S drive · A/D steer · B brake') + (spec.cls === 'sub' ? ' · Space fire · R weapon · Shift+Space sonar ping' : spec.weapons ? ' · Space fire · Enter missile' : '');
}

async function startFlight() {
  let mission = null;
  if (C.mission === 'custom') { const m = curMission(); if (!m) { toast('No mission selected — make one in the Mission tab'); return; } applyMission(m, false); mission = JSON.parse(JSON.stringify(m)); }
  if (VEHICLE_MAP.has(C.ac)) return startDrive(VEHICLE_MAP.get(C.ac));
  if (!W.airports.has(C.apt)) { toast('Runway data is still loading'); return; }
  if (veh) { veh.dispose(); veh = null; plane = null; model = null; }
  service.reset(); resetOrdnance(scene); ops.reset(); atc.reset(); simRate = 1;
  snd.init(); applySettings();
  fx.infAmmo = C.infAmmo; fx.invuln = C.invuln;
  const spec = AIRCRAFT.find(a => a.id === C.ac), ap = W.airports.get(C.apt);
  let [ri, ee] = (C.rwy || bestRunway(ap)).split(':'); let rw = W.runways[+ri]; const end = +ee || 1;
  if (!rw || rw.apt !== C.apt) rw = ap.rws[0];
  state = 'loading'; endShown = false;
  $('menu').classList.remove('show'); $('pause').classList.remove('show'); $('end').classList.remove('show'); $('loading').classList.add('show');
  // origin at the threshold
  const thr = geoAlong(rw, end, 0);
  W.setOrigin(thr.lat, thr.lon); W.resetDynamic(); combat.reset();
  W.setTime(C.tod); W.setVisibility(C.vis);
  $('loadText').textContent = 'Fetching elevation…';
  const tx = Math.floor(W.lon2tx(thr.lon, 12)), ty = Math.floor(W.lat2ty(thr.lat, 12));
  const ps = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) ps.push(W.loadElev(12, tx + dx, ty + dy, 0));
  await Promise.race([Promise.all(ps), new Promise(r => setTimeout(r, 8000))]);
  if (rw.e1 == null) { rw.e1 = rw.e2 = W.rawElev((rw.lat1 + rw.lat2) / 2, (rw.lon1 + rw.lon2) / 2); }
  const elev = end === 1 ? rw.e1 : rw.e2, hdg = end === 1 ? rw.hdg1 : rw.hdg2;
  W.setClouds(+C.clouds, elev + C.cloudBase * FT);
  pendingHangars = rw;
  // airline flight: passengers, the destination and a fuel plan
  if (C.mission === 'airline') {
    const seats = seatsOf(spec), dest = W.airports.has(C.dest) ? C.dest : C.apt;
    mission = { name: '', dest, pax: Math.round(seats * C.loadPct / 100), cargo: Math.round(spec.payloadMax * 0.1 * C.loadPct / 100), waypoints: [], endAt: 'park', callsign: C.flightNo, fuel: 'auto' };
  }
  // gate start: load the airport layout (OpenStreetMap, or a generated one) and pick a stand
  let gate = null;
  if (C.start === 'gate') {
    $('loadText').textContent = 'Loading the airport layout…';
    gate = await Promise.race([ops.prepareGate(C.apt, spec, t => { $('loadText').textContent = t; }), new Promise(r => setTimeout(() => r(null), 45000))]).catch(e => { console.warn(e); return null; });
    if (!gate) { ops.atGate = false; ops.stand = null; toast('No gate layout for this airport — starting on the runway', 5); }
  }
  // aircraft
  if (model) scene.remove(model.root);
  model = buildAircraft(spec); scene.add(model.root);
  cockpit = buildCockpit(spec, hud); cockpit.group.userData.keep = true; model.root.add(cockpit.group);
  // canopy aircraft: the pilot sits in an opening in the fuselage. A clip box (clipIntersection: only the
  // inside of all six planes is removed) cuts that opening in the shell while in the cockpit view.
  tub = null;
  if (spec.geo.canopy && model.parts.fus) {
    const [, ey, ez] = spec.geo.eye, hw = Math.max(0.42, spec.geo.canopy.w * 0.5);
    const box = [[1, 0, 0, hw], [-1, 0, 0, hw], [0, 1, 0, ey + 3], [0, -1, 0, -(ey - 0.9)], [0, 0, 1, ez + 0.9], [0, 0, -1, -(ez - 0.8)]];
    const local = box.map(([x, y, z, d]) => new THREE.Plane(new THREE.Vector3(x, y, z), -d));
    const planes = local.map(p => p.clone()), mat = model.parts.fus.material;
    mat.clippingPlanes = planes; mat.clipIntersection = true;
    tub = { local, planes };
  }
  attachGLB(model, spec);
  plane = new Plane(spec, model, { fuelFrac: C.fuelPct / 100, payFrac: spec.mil ? 0 : C.payPct / 100 });
  const a = spec.aero, nF = a.flaps.length - 1;
  let p, spd = 0, ground = true, alt;
  if (gate) {
    p = new THREE.Vector3(gate.x, W.heightLocal(gate.x, gate.z) + spec.geo.gear.h + 0.05, gate.z);
    plane.flapIdx = 0; plane.flapPos = 0; plane.thr = 0;
  } else if (C.start === 'runway' || C.start === 'gate') {
    const g = geoAlong(rw, end, Math.min(80, rw.len * 0.05)), l = W.toLocal(g.lat, g.lon);
    alt = W.heightAt(g.lat, g.lon) + spec.geo.gear.h + 0.15;
    p = new THREE.Vector3(l.x, alt, l.z);
    plane.flapIdx = spec.perf.vr > 120 && nF > 0 ? Math.min(nF, Math.ceil(nF / 3)) : 0; plane.flapPos = nF ? plane.flapIdx / nF : 0;
    plane.thr = 0;
  } else {
    ground = false;
    const back = C.start === 'final' ? -11112 : C.start === 'pattern' ? -5556 : -2000;
    const g = geoAlong(rw, end, back), l = W.toLocal(g.lat, g.lon);
    alt = C.start === 'final' ? elev + Math.tan(3 * D2R) * 11112 + 15 : C.start === 'pattern' ? elev + (spec.mtow > 6000 ? 3000 : 1500) * FT : spec.perf.cruiseAlt * FT;
    spd = (C.start === 'cruise' ? spec.perf.cruise * Math.sqrt(atmos(alt).rho / 1.225) * 0.97 : C.start === 'final' ? spec.perf.vapp : spec.perf.vapp * 1.3) * KT;
    if (C.start === 'cruise' && spec.perf.mmo) spd = Math.min(spd, spec.perf.mmo * 0.95 * atmos(alt).a * Math.sqrt(atmos(alt).rho / 1.225));
    p = new THREE.Vector3(l.x, alt, l.z);
    if (C.start === 'final') { plane.flapIdx = nF; plane.flapPos = nF ? 1 : 0; }
    else if (C.start === 'pattern') { plane.flapIdx = Math.min(nF, 1); plane.flapPos = nF ? plane.flapIdx / nF : 0; }
    plane.thr = C.start === 'final' ? 0.45 : C.start === 'pattern' ? 0.55 : 0.82;
    if (spec.eng.type === 'turbofan' && C.start === 'cruise') plane.thr = 0.9;
  }
  plane.setFlightState(p, gate ? gate.hdg : hdg, spd, ground);
  if (!ground) { plane.n1 = 0.22 + 0.78 * plane.thr; if (C.start === 'final') { plane.gearDown = true; plane.gearPos = 1; } }
  plane.agl = ground ? 0 : 500;
  if (ground && spec.geo.gear.type === 'tail') plane.pos.y += 0.3;
  model.root.position.copy(plane.pos); model.root.quaternion.copy(plane.q);
  // wind
  const wd = C.windDir * D2R, ws = C.windSpd * KT;
  env.wind.set(-Math.sin(wd) * ws, 0, Math.cos(wd) * ws); env.turb = +C.turb;
  combat.setPlayer(plane, spec.mil ? C.payPct / 100 : 0);
  view = ground && spec.geo.gear.type !== 'tail' ? 'chase' : 'chase'; camState.init = false; look.yaw = look.pitch = 0;
  // wait for terrain
  const t0 = performance.now();
  await new Promise(res => {
    const tick = () => {
      W.update(0.016, camera, { agl: 0, buildings: S.buildings, trees: S.trees });
      updateCamera(0.016);
      const st = W.terrainStats(), n = W.netStats();
      const prog = st.desired ? 1 - st.loading / st.desired : 0;
      $('loadBar').style.width = Math.round(Math.max(0.05, prog) * 100) + '%';
      $('loadText').textContent = `Streaming terrain and imagery — ${st.tiles} tiles ready`;
      $('loadSub').textContent = `${n.active} downloads active, ${n.queued} queued · elevation: AWS Terrain Tiles · imagery: ${S.imagery}`;
      if ((st.loading <= 2 && performance.now() - t0 > 800) || performance.now() - t0 > 15000) res(); else setTimeout(tick, 120);
    };
    tick();
  });
  if (ground) { // elevation may have refined while loading: sit the wheels on the ground as it is now, at rest
    plane.pos.y = W.heightLocal(plane.pos.x, plane.pos.z) + spec.geo.gear.h + 0.05 + (spec.geo.gear.type === 'tail' ? 0.3 : 0);
    plane.vel.set(0, 0, 0); plane.w.set(0, 0, 0);
    model.root.position.copy(plane.pos);
  }
  ops.attach(plane, model, spec, { mission, dep: C.apt, rw, end, wind: { dir: C.windDir, spd: C.windSpd }, ground });
  if (gate) { plane.vel.set(0, 0, 0); hud.mapRange = 2; }
  if (!isCombat()) atc.attach(plane, spec, { start: gate ? 'gate' : C.start === 'gate' ? 'runway' : C.start, mission });
  if (isCombat()) {
    if (!spec.weapons) toast('This aircraft is unarmed — evade!', 4);
    combat.setupMission(C.mission === 'battle' ? 'dogfight' : C.mission, { bandits: C.bandits, difficulty: +C.difficulty, enemyType: C.enemyType }, AIRCRAFT);
  } else if (mission && mission.brief) toast(mission.brief, 8);
  else if (!(mission && mission.pax && gate)) toast(`${aptLabel(C.apt).split(' — ')[0]} ${gate ? 'stand ' + gate.ref + (gate.generated ? ' (generated layout)' : '') : 'RWY ' + (end === 1 ? rw.id1 : rw.id2)} · wind ${String(C.windDir).padStart(3, '0')}/${C.windSpd} kt${gate ? '\n9 close doors · 7 push back · 6 taxi route · 8 taxi assist' : ''}`, gate ? 7 : 4);
  $('loading').classList.remove('show');
  state = 'fly'; flightStart = performance.now(); callouts = {}; crashT = 0;
  applySettings();
  $('hint').textContent = 'Esc menu · Tab camera · H HUD · M map · ' + (S.scheme === 'simple' ? 'WASD fly · Shift/Ctrl throttle · 1 cockpit' : 'arrows fly · PgUp/PgDn throttle') + ' · 6 taxi route · 7 pushback · 8 taxi assist · 9 doors · 0 ops panel';
}
$('flyBtn').addEventListener('click', () => { menuFromPause = false; startFlight(); });

// ---------------- input ----------------
const keys = new Set();
const axis = { pitch: 0, roll: 0, yaw: 0 };
let mouse = { x: 0, y: 0, down: false, lx: 0, ly: 0 };
const PREVENT = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F1', 'F2', 'F3', 'F4', 'Backspace', 'PageUp', 'PageDown', 'Slash', 'Enter', 'Quote']);
addEventListener('keydown', e => {
  if (e.target.tagName === 'TEXTAREA' || (e.target.tagName === 'INPUT' && /^(text|number)$/.test(e.target.type))) return;
  if (state === 'fly' && (PREVENT.has(e.code) || e.ctrlKey)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (state === 'fly' && plane && !plane.isVehicle && atc.on) {   // the ATC radio menu
    if (e.code === 'Backquote' || e.code === 'Quote') { atc.toggleMenu(); return; }
    if (atc.menu) {
      if (e.code === 'Escape') { atc.toggleMenu(); return; }
      const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code); if (m) { atc.choose(+m[1] - 1); return; }
    }
  }
  if (e.code === 'Escape') { if (state === 'fly') pause(); else if (state === 'paused') resume(); else if (menuFromPause) backToFlight(); return; }
  if (state !== 'fly' || !plane) return;
  const pl = plane, sp = pl.spec;
  if (e.code === 'KeyO') { service.request(pl, e.shiftKey); return; }
  if (e.code === 'Period') {
    if (pl.isVehicle && (pl.cls === 'ship' || pl.cls === 'sub') && !service.job && !(service.tanker && service.tanker.contact)) { seaWarp = seaWarp >= 8 ? 1 : seaWarp * 2; toast('Time compression ×' + seaWarp + (seaWarp > 1 ? ' — drops to ×1 on a threat' : ''), 1.6); }
    else if (!pl.isVehicle && ops.canWarp()) ops.cycleWarp();
    else if (!pl.isVehicle && !service.job && !(service.tanker && service.tanker.contact) && (simRate > 1 || (!pl.wow && pl.ap.on && pl.agl > 300))) { simRate = simRate >= 4 ? 1 : simRate * 2; toast('Time compression ×' + simRate + (simRate > 1 ? ' — autopilot cruise only' : ''), 1.6); }
    else if (!pl.isVehicle && !service.job) toast('Time compression: in flight with the autopilot on, above 1,000 ft · on the ground it speeds up boarding', 3);
    else service.cycleWarp();
    return;
  }
  if (pl.isVehicle) {
    if (pl.crashed) return;
    if (pl.key(e, combat)) return;
    switch (e.code) {
      case 'Tab': cycleView(); break;
      case 'Digit1': if (view === 'cockpit') { const n = pl.toggleInner(); camera.fov = +S.fov; camera.updateProjectionMatrix(); toast(n, 1.4); } else { setView('cockpit'); toast(pl.stationName() + (pl.interior && pl.armed ? ' — press 1 again for the ' + (pl.cls === 'sub' ? 'periscope' : pl.cls === 'tank' ? 'gunner\'s sight' : 'roof gun') : ''), 2); } break;
      case 'Digit2': setView('chase'); break; case 'Digit3': setView('orbit'); break; case 'Digit4': setView('flyby'); break; case 'Digit5': setView('tower'); break;
      case 'KeyH': hudOn = !hudOn; break;
      case 'KeyM': mapOn = !mapOn; break;
      case 'KeyL': lightsOn = !lightsOn; toast('Lights ' + (lightsOn ? 'on' : 'off')); break;
      case 'KeyT': combat.cycleTarget(); if (combat.sel) toast('Target: ' + combat.sel.name); break;
      case 'KeyU': combat.designate(); break;
      case 'KeyZ': zoomLevel = ZOOMS[(ZOOMS.indexOf(zoomLevel) + 1) % ZOOMS.length]; toast('Zoom ' + zoomLevel + '×', 1); break;
      case 'KeyK': { const r = pl.cycleRange(combat); toast((pl.cls === 'sub' ? 'Sonar' : 'Radar') + ' display ' + (r >= 10000 ? (r / 1852).toFixed(0) + ' nm' : (r / 1000).toFixed(0) + ' km'), 1.2); break; }
      case 'KeyJ': pipOn = !pipOn; toast('Target camera ' + (pipOn ? 'on' : 'off'), 1.2); break;
      case 'KeyE': if (pl.cls === 'car' || pl.cls === 'tank') { pl.engOff = !pl.engOff; toast('Engine ' + (pl.engOff ? 'off' : 'started')); } break;
    }
    return;
  }
  switch (e.code) {
    case 'KeyG': if (!sp.geo.gear.retract) toast('Fixed landing gear'); else if (pl.wow && pl.gearDown) toast('Gear lever locked — weight on wheels'); else { pl.gearDown = !pl.gearDown; toast('Gear ' + (pl.gearDown ? 'down' : 'up')); snd.play('gear'); } break;
    case 'KeyF': { const n = sp.aero.flaps.length - 1; if (!n) { toast('No flaps'); break; } pl.flapIdx = Math.min(n, pl.flapIdx + 1); toast('Flaps ' + (sp.aero.flapNames ? sp.aero.flapNames[pl.flapIdx] : sp.aero.flaps[pl.flapIdx] + '°')); break; }
    case 'KeyV': { const n = sp.aero.flaps.length - 1; if (!n) break; pl.flapIdx = Math.max(0, pl.flapIdx - 1); toast('Flaps ' + (sp.aero.flapNames ? sp.aero.flapNames[pl.flapIdx] : sp.aero.flaps[pl.flapIdx] + '°')); break; }
    case 'KeyB': if (e.shiftKey) { pl.parking = !pl.parking; toast('Parking brake ' + (pl.parking ? 'set' : 'released')); } break;
    case 'Slash': pl.spoiler = pl.spoiler ? 0 : 1; toast('Speed brake ' + (pl.spoiler ? 'extended' : 'retracted')); break;
    case 'Backspace': if (pl.wow && pl.thr < 0.3) { pl.reverser = !pl.reverser; toast('Reverse thrust ' + (pl.reverser ? 'on' : 'off')); } else if (pl.reverser) pl.reverser = false; else toast('Reverse only on the ground at idle'); break;
    case 'KeyL': lightsOn = !lightsOn; toast('Lights ' + (lightsOn ? 'on' : 'off')); break;
    case 'KeyP': if (e.shiftKey) { pl.ap.nav = !pl.ap.nav; toast(pl.ap.nav ? (ops.nav.length ? 'Autopilot NAV: following the flight plan' : 'NAV armed — no flight plan in this flight') : 'Autopilot NAV off (heading mode)', 2); updateAPPanel(); } else toggleAP(); break;
    case 'Digit6': case 'Digit7': case 'Digit8': case 'Digit9': case 'Digit0': ops.key(e.code); break;
    case 'KeyY': S.mouseYoke = !S.mouseYoke; save(); toast('Mouse yoke ' + (S.mouseYoke ? 'on' : 'off')); break;
    case 'Tab': cycleView(); break;
    case 'Digit1': setView('cockpit'); break; case 'Digit2': setView('chase'); break; case 'Digit3': setView('orbit'); break; case 'Digit4': setView('flyby'); break; case 'Digit5': setView('tower'); break;
    case 'KeyH': hudOn = !hudOn; break;
    case 'KeyM': mapOn = !mapOn; break;
    case 'KeyI': S.panel = !S.panel; save(); break;
    case 'KeyR': combat.cycleWeapon(); break;
    case 'Enter': case 'NumpadEnter': if (sp.weapons) combat.playerMissile(); break;
    case 'KeyN': if (e.shiftKey) combat.playerNuke(); else if (sp.weapons) combat.playerBomb(); break;
    case 'KeyT': combat.cycleTarget(); if (combat.sel) toast('Target: ' + combat.sel.name); break;
    case 'KeyU': combat.designate(); break;
    case 'KeyZ': zoomLevel = ZOOMS[(ZOOMS.indexOf(zoomLevel) + 1) % ZOOMS.length]; toast('Zoom ' + zoomLevel + '×', 1); break;
    case 'KeyK': if (e.shiftKey) { combat.radarOn = !combat.radarOn; toast('Radar ' + (combat.radarOn ? 'on' : 'off (standby)')); }
      else { const R = [10, 20, 40, 80, 160], i = R.indexOf(Math.round(combat.radarRange / 1852)); combat.radarRange = R[(i + 1) % R.length] * 1852; toast('Radar range ' + Math.round(combat.radarRange / 1852) + ' nm', 1.2); } break;
    case 'KeyJ': pipOn = !pipOn; toast('Target camera ' + (pipOn ? 'on' : 'off'), 1.2); break;
    case 'KeyC': combat.playerFlares(); break;
    case 'F1': pl.thr = 0; break;
    case 'F2': pl.thr = Math.max(0, pl.thr - 0.1); break;
    case 'F3': pl.thr = Math.min(1, pl.thr + 0.1); break;
    case 'F4': pl.thr = sp.eng.ab ? (pl.thr >= 1 ? 1.15 : 1) : 1; break;
  }
});
addEventListener('keyup', e => keys.delete(e.code));
// Ctrl is the throttle-down key; browsers never let a page block Ctrl+W, so ask before the tab closes mid-flight.
addEventListener('beforeunload', e => { if (plane && (state === 'fly' || state === 'paused')) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('blur', () => keys.clear());
const cv = renderer.domElement;
cv.addEventListener('mousedown', e => { mouse.down = true; mouse.lx = e.clientX; mouse.ly = e.clientY; });
addEventListener('mouseup', () => { mouse.down = false; });
addEventListener('mousemove', e => {
  mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = e.clientY / innerHeight * 2 - 1;
  if (mouse.down && state === 'fly' && !(S.mouseYoke && S.scheme === 'advanced')) {
    const dx = e.clientX - mouse.lx, dy = e.clientY - mouse.ly; mouse.lx = e.clientX; mouse.ly = e.clientY;
    if (view === 'cockpit') { look.yaw = plane && plane.isVehicle ? look.yaw - dx * 0.004 / zoomCur : clamp(look.yaw - dx * 0.005, -2.6, 2.6); look.pitch = clamp(look.pitch - dy * (plane && plane.isVehicle ? 0.004 / zoomCur : 0.005), -1.2, 1.3); }
    else { look.oyaw -= dx * 0.006; look.opitch = clamp(look.opitch + dy * 0.005, -1.4, 1.4); }
  }
});
cv.addEventListener('dblclick', () => { look.yaw = look.pitch = 0; look.oyaw = 0.4; look.opitch = 0.15; look.dist = 1; camera.fov = +S.fov; camera.updateProjectionMatrix(); });
cv.addEventListener('wheel', e => {
  if (state !== 'fly') return; e.preventDefault();
  if (view === 'cockpit' || view === 'tower') { camera.fov = clamp(camera.fov * (e.deltaY > 0 ? 1.08 : 0.92), 4, 100); camera.updateProjectionMatrix(); }
  else look.dist = clamp(look.dist * (e.deltaY > 0 ? 1.1 : 0.9), 0.3, 30);
}, { passive: false });

function readInput(dt) {
  const k = c => keys.has(c);
  const pl = plane, adv = S.scheme === 'advanced';
  let tp = 0, tr = 0, ty = 0;
  if (adv) {
    tp = (k('ArrowDown') || k('Numpad2') ? 1 : 0) - (k('ArrowUp') || k('Numpad8') ? 1 : 0);
    tr = (k('ArrowRight') || k('Numpad6') ? 1 : 0) - (k('ArrowLeft') || k('Numpad4') ? 1 : 0);
    ty = (k('KeyE') ? 1 : 0) - (k('KeyQ') ? 1 : 0);
  } else {
    tp = (k('KeyS') || k('ArrowDown') ? 1 : 0) - (k('KeyW') || k('ArrowUp') ? 1 : 0);
    tr = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    ty = (k('KeyE') ? 1 : 0) - (k('KeyQ') ? 1 : 0);
  }
  if (S.invert) tp = -tp;
  const ramp = (cur, tgt, up, down) => { const r = tgt === 0 || Math.sign(tgt) !== Math.sign(cur) ? down : up; return cur + clamp(tgt - cur, -r * dt, r * dt); };
  axis.pitch = ramp(axis.pitch, tp, 2.2, 4); axis.roll = ramp(axis.roll, tr, 3, 5); axis.yaw = ramp(axis.yaw, ty, 3, 5);
  let pitch = axis.pitch, roll = axis.roll, yaw = axis.yaw;
  if (adv && S.mouseYoke) {
    const dz = v => Math.abs(v) < 0.04 ? 0 : (v - Math.sign(v) * 0.04) / 0.96;
    roll = clamp(roll + dz(mouse.x) * 1.6, -1, 1); pitch = clamp(pitch + dz(mouse.y) * 1.6 * (S.invert ? -1 : 1), -1, 1);
  }
  // throttle
  // Shift = throttle up, Ctrl = throttle down (Ctrl+W is guarded by the beforeunload prompt).
  const tu = k('ShiftLeft') || k('ShiftRight') || k('Equal') || k('NumpadAdd') || k('PageUp');
  const td = k('ControlLeft') || k('ControlRight') || k('Minus') || k('NumpadSubtract') || k('PageDown');
  const tmax = pl.spec.eng.ab ? 1.15 : 1;
  if (tu && !keys.has('KeyB')) pl.thr = Math.min(pl.thr < 1 && pl.thr + dt * 0.5 >= 1 && !pl._abArm ? 1 : tmax, pl.thr + dt * 0.5);
  if (!tu) pl._abArm = pl.thr >= 1;
  if (td) pl.thr = Math.max(0, pl.thr - dt * 0.5);
  if (adv) {
    if (k('BracketLeft') || k('Numpad7')) pl.trim = clamp(pl.trim - dt * 0.25, -1, 1);
    if (k('BracketRight') || k('Numpad1')) pl.trim = clamp(pl.trim + dt * 0.25, -1, 1);
  } else if (pl.wow) pl.trim = clamp(pl.trim + (0 - pl.trim) * dt, -1, 1);
  pl.brake = k('KeyB') ? 1 : 0;
  // gamepad
  firing = k('Space');
  if (S.gamepad && navigator.getGamepads) {
    const gp = [...navigator.getGamepads()].find(g => g && g.connected);
    if (gp) {
      const ax = i => { const v = gp.axes[i] || 0; return Math.abs(v) < 0.08 ? 0 : v; };
      if (ax(0) || ax(1)) { roll = ax(0); pitch = ax(1) * (S.invert ? -1 : 1); }
      if (ax(2)) yaw = ax(2);
      const b = i => gp.buttons[i] && gp.buttons[i].pressed;
      if (b(7)) pl.thr = Math.min(tmax, pl.thr + dt * 0.5 * gp.buttons[7].value);
      if (b(6)) pl.thr = Math.max(0, pl.thr - dt * 0.5 * gp.buttons[6].value);
      if (b(0)) firing = true;
      gp._prev = gp._prev || [];
      const edge = i => b(i) && !padPrev[i];
      if (edge(1) && pl.spec.weapons) combat.playerMissile();
      if (edge(2)) combat.playerFlares();
      if (edge(3)) cycleView();
      if (edge(4)) pl.flapIdx = Math.max(0, pl.flapIdx - 1);
      if (edge(5)) pl.flapIdx = Math.min(pl.spec.aero.flaps.length - 1, pl.flapIdx + 1);
      if (edge(12)) pl.gearDown = !pl.gearDown;
      if (b(13)) pl.brake = 1;
      for (let i = 0; i < gp.buttons.length; i++) padPrev[i] = b(i);
    }
  }
  // on the ground at taxi speed the roll keys steer the nosewheel too (a tiller), so A / D or ← → taxi the aircraft
  if (pl.wow && pl.vel.length() < 20 && !S.mouseYoke) { yaw = clamp(yaw + roll, -1, 1); roll = 0; }
  return { pitch, roll, yaw, scheme: S.scheme, sens: +S.sens, crashes: S.crashes, fuelUse: S.fuelUse, torque: S.torque };
}
const padPrev = [];

function toggleAP() {
  const pl = plane;
  if (pl.ap.on) { pl.ap.on = false; toast('Autopilot disengaged'); snd.say('Autopilot', 'ap'); }
  else { pl.ap.on = true; pl.ap.hdg = Math.round(pl.heading); pl.ap.alt = Math.round(pl.pos.y / FT / 100) * 100 * FT; if (!pl.ap.spd) pl.ap.spd = Math.round(pl.ias / KT); toast('Autopilot engaged'); }
  updateAPPanel();
}
function updateAPPanel() {
  if (!plane) return;
  const ap = plane.ap;
  $('apState').textContent = ap.on ? 'ON' : 'OFF'; $('apState').classList.toggle('on', !!ap.on);
  $('apMaster').classList.toggle('on', !!ap.on); $('apAT').classList.toggle('on', !!ap.at); $('apNav').classList.toggle('on', !!ap.nav);
  $('apNavSt').textContent = ap.nav && ops.navT ? ops.navT.name.slice(0, 9) : ap.nav ? 'ARMED' : 'HDG';
  document.querySelectorAll('#ap .mode[data-ap="sync"]').forEach(b => b.classList.toggle('on', !!ap.on));
  $('apHdg').textContent = String(Math.round(ap.hdg)).padStart(3, '0'); $('apAlt').textContent = Math.round(ap.alt / FT).toLocaleString(); $('apSpd').textContent = Math.round(ap.spd);
}
$('ap').addEventListener('click', e => {
  const b = e.target.closest('[data-ap]'); if (!b || !plane) return;
  const ap = plane.ap, a = b.dataset.ap;
  if (a === 'master') toggleAP();
  else if (a === 'nav') { ap.nav = !ap.nav; if (ap.nav && !ops.nav.length) toast('No flight plan in this flight'); }
  else if (a === 'at') { ap.at = !ap.at; if (!ap.spd) ap.spd = Math.round(plane.ias / KT); ap.ti = plane.thr; }
  else if (a === 'sync') { ap.hdg = Math.round(plane.heading); ap.alt = Math.round(plane.pos.y / FT / 100) * 100 * FT; ap.spd = Math.round(plane.ias / KT); }
  else if (a === 'hdg-') ap.hdg = (ap.hdg + 355) % 360; else if (a === 'hdg+') ap.hdg = (ap.hdg + 5) % 360;
  else if (a === 'alt-') ap.alt = Math.max(0, ap.alt - 500 * FT); else if (a === 'alt+') ap.alt += 500 * FT;
  else if (a === 'spd-') ap.spd = Math.max(40, ap.spd - 5); else if (a === 'spd+') ap.spd += 5;
  updateAPPanel(); b.blur();
});

// ---------------- cameras ----------------
const VIEWS = ['cockpit', 'chase', 'orbit', 'flyby', 'tower'];
// Zoom: Z steps 1×/2×/4×/8×, holding X zooms to at least 6× in any view (eased). Applied on top of each view's own field of view.
const ZOOMS = [1, 2, 4, 8]; let zoomLevel = 1, zoomCur = 1, zoomApplied = 1, pipOn = false;
function applyZoom(dt) {
  const want = keys.has('KeyX') ? Math.max(6, zoomLevel) : zoomLevel;
  zoomCur += (want - zoomCur) * (1 - Math.exp(-dt * 8));
  if (Math.abs(zoomCur - want) < 0.01) zoomCur = want;
  camera.fov = clamp(camera.fov / zoomCur, 0.5, 120); zoomApplied = zoomCur; camera.updateProjectionMatrix();
}
function unapplyZoom() { if (zoomApplied !== 1) { camera.fov *= zoomApplied; zoomApplied = 1; } }
// Target camera (J): a picture-in-picture view from the aircraft toward the selected target, zoomed to fit it.
const tcam = new THREE.PerspectiveCamera(5, 1.4, 1, 400000);
function renderPip() {
  const sel = combat.sel; if (!pipOn || !sel || !plane || state !== 'fly') { hud.pip = null; return; }
  const w = Math.round(Math.min(360, innerWidth * 0.28)), h = Math.round(w * 0.68), x = innerWidth - w - 16, y = 120;
  const d = Math.max(30, sel.pos.distanceTo(plane.pos));
  tcam.position.copy(plane.pos).add(_v.set(0, -2, 0).applyQuaternion(plane.q));
  tcam.up.set(0, 1, 0); tcam.lookAt(sel.pos);
  tcam.fov = clamp(2 * Math.atan(Math.max(6, (sel.radius || 8) * 3) / d) / D2R, 0.15, 40); tcam.aspect = w / h; tcam.near = Math.max(0.5, d * 0.002); tcam.far = d * 4 + 20000; tcam.updateProjectionMatrix();
  const vis = model.root.visible; model.root.visible = false;
  const yGL = innerHeight - y - h;
  renderer.setScissorTest(true); renderer.setScissor(x, yGL, w, h); renderer.setViewport(x, yGL, w, h);
  renderer.clear(true, true, false); renderer.render(scene, tcam);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
  model.root.visible = vis;
  hud.pip = { x, y, w, h, name: sel.name, d };
}
function setView(v) { view = v; camState.init = false; camState.flyby = null; camera.fov = +S.fov; camera.updateProjectionMatrix(); toast(v[0].toUpperCase() + v.slice(1) + ' view', 1.2); }
function cycleView() { setView(VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]); }
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
function updateCamera(dt) {
  if (state === 'menu' || !plane) {
    const t = performance.now() / 1000 * 0.03, r = 2600;
    camera.position.set(Math.sin(t) * r, (camState.menuElev || 0) + 900, Math.cos(t) * r);
    camera.lookAt(0, camState.menuElev || 0, 0); camera.up.set(0, 1, 0);
    return;
  }
  const pl = plane, m = model, rad = m.radius;
  m.root.visible = !(pl.cls === 'person' && view === 'cockpit');   // first person: your own head would fill the view
  const near = view === 'cockpit' ? 0.04 : 0.3;
  if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
  if (pl.interior) {   // the inside view shows the cabin / control room and (for cars and the sub) hides the outer hull
    const ins = view === 'cockpit' && pl.inside; pl.interior.group.visible = ins;
    const hx = pl.interior.hideExterior; if (hx) m.exterior.forEach((o, i) => { if (hx === true || hx.includes(i)) o.visible = !ins; });
  }
  if (view === 'cockpit' && pl.isVehicle) {
    camState.scopeUp = pl.viewPoint(camera.position, camera.quaternion, look);
    camera.up.set(0, 1, 0);
  } else if (view === 'cockpit') {
    camera.position.copy(m.eye).applyQuaternion(pl.q).add(pl.pos);
    _q.setFromEuler(_e.set(look.pitch, look.yaw, 0, 'YXZ'));
    camera.quaternion.copy(pl.q).multiply(_q);
    // gentle g-induced head motion
    camera.position.addScaledVector(_v.set(0, -1, 0).applyQuaternion(pl.q), clamp((pl.nzAero || 1) - 1, -2, 6) * 0.012 * Math.min(rad, 6) / 6);
  } else if (view === 'chase' && pl.cls === 'person') {   // over the shoulder, at head height
    if (!camState.init) { camState.q.copy(pl.q); camState.init = true; }
    camState.q.slerp(pl.q, 1 - Math.exp(-dt * 4));
    const H = m.hgt, d = (H * 1.6 + 1.4) * look.dist;
    const off = _v.set(0, H * 0.45 + 0.35, d).applyQuaternion(_q.setFromEuler(_e.set(-look.opitch + 0.15, look.oyaw - 0.4, 0, 'YXZ'))).applyQuaternion(camState.q);
    camera.position.copy(pl.pos).add(off); camera.position.y += H * 0.55;
    camera.up.set(0, 1, 0); camera.lookAt(_v.set(0, H * 0.88, -H * 0.6).applyQuaternion(pl.q).add(pl.pos));
  } else if (view === 'chase') {
    if (!camState.init) { camState.q.copy(pl.q); camState.init = true; }
    camState.q.slerp(pl.q, 1 - Math.exp(-dt * 3.5));
    const subDeep = pl.isVehicle && pl.cls === 'sub' && pl.depth > 6, d = (subDeep ? rad * 1.05 + 8 : rad * 2.3 + 6) * look.dist;   // under water: close enough to see the boat through the water
    const off = _v.set(0, subDeep ? 7 : rad * 0.32 + 1.5, d).applyQuaternion(_q.setFromEuler(_e.set(-look.opitch + 0.15, look.oyaw - 0.4, 0, 'YXZ'))).applyQuaternion(camState.q);
    camera.position.copy(pl.pos).add(off);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camState.q).lerp(new THREE.Vector3(0, 1, 0), 0.5).normalize();
    camera.up.copy(up); camera.lookAt(_v.set(0, rad * 0.08, -rad * 0.5).applyQuaternion(pl.q).add(pl.pos));
  } else if (view === 'orbit') {
    const d = (rad * 2.6 + 6) * look.dist;
    camera.position.set(Math.sin(look.oyaw) * Math.cos(look.opitch) * d, Math.sin(look.opitch) * d, Math.cos(look.oyaw) * Math.cos(look.opitch) * d).add(pl.pos);
    camera.up.set(0, 1, 0); camera.lookAt(pl.pos);
  } else if (view === 'flyby') {
    if (!camState.flyby || camState.flyby.distanceTo(pl.pos) > Math.max(600, pl.vel.length() * 7)) {
      const v = pl.vel.length() > 5 ? pl.vel.clone().normalize() : new THREE.Vector3(0, 0, -1).applyQuaternion(pl.q);
      const side = new THREE.Vector3(-v.z, 0, v.x).normalize();
      camState.flyby = pl.pos.clone().addScaledVector(v, Math.max(80, pl.vel.length() * 4)).addScaledVector(side, rad * 1.5 + 12).add(new THREE.Vector3(0, rad * 0.4 + 4, 0));
      const gh = W.heightLocal(camState.flyby.x, camState.flyby.z); if (camState.flyby.y < gh + 3) camState.flyby.y = gh + 3;
    }
    camera.position.copy(camState.flyby); camera.up.set(0, 1, 0); camera.lookAt(pl.pos);
  } else if (view === 'tower') {
    if (!camState.tower || camState.towerOrigin !== W.origin.ver) {
      const g = W.toGeo(pl.pos.x, pl.pos.z); let best = null, bd = 1e12;
      for (let a = -1; a <= 1; a++) for (let o = -1; o <= 1; o++) for (const rw of W.runwaysNear(g.lat + a * 0.5, g.lon + o * 0.5)) { const d = W.distGeo(g, { lat: (rw.lat1 + rw.lat2) / 2, lon: (rw.lon1 + rw.lon2) / 2 }); if (d < bd) { bd = d; best = rw; } }
      if (best) {
        const a = W.toLocal(best.lat1, best.lon1), b = W.toLocal(best.lat2, best.lon2), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
        const ux = (b.x - a.x) / best.len, uz = (b.z - a.z) / best.len;
        camState.tower = new THREE.Vector3(mx - uz * 350, 0, mz + ux * 350); camState.tower.y = W.heightLocal(camState.tower.x, camState.tower.z) + 45;
      } else camState.tower = pl.pos.clone().add(new THREE.Vector3(300, 40, 300));
      camState.towerOrigin = W.origin.ver;
    }
    camera.position.copy(camState.tower); camera.up.set(0, 1, 0); camera.lookAt(pl.pos);
    const d = camera.position.distanceTo(pl.pos); camera.fov = clamp(2 * Math.atan(rad * 6 / Math.max(d, 1)) / D2R, 1.5, +S.fov); camera.updateProjectionMatrix();
  }
  // keep camera above ground
  if (pl.isVehicle && pl.cls === 'sub' && pl.depth > 6 && view !== 'cockpit' && view !== 'tower') {   // follow the boat under water
    const g = W.toGeo(camera.position.x, camera.position.z), bed = W.rawElev(g.lat, g.lon) + 3;
    camera.position.y = clamp(camera.position.y, bed, W.SEA - 1.5);
  } else {
    const gh = W.heightLocal(camera.position.x, camera.position.z) + (pl.isVehicle && pl.cls !== 'ship' ? 0.8 : 1.5);
    if (view !== 'cockpit' && camera.position.y < gh) camera.position.y = gh;
  }
  // blast shake: combat.shakeAt() falls off with distance from the camera
  const sk = combat.shakeAt(camera.position);
  if (sk > 0.001) {
    const tt = performance.now() / 1000;
    camera.rotateX((Math.sin(tt * 61) + Math.sin(tt * 37.3) * 0.6) * sk * 0.012);
    camera.rotateY((Math.sin(tt * 53.1) + Math.sin(tt * 29.7) * 0.6) * sk * 0.012);
    camera.rotateZ(Math.sin(tt * 44.7) * sk * 0.008);
  }
}

// ---------------- traffic ----------------
const TRAFFIC = AIRCRAFT.filter(a => !a.mil || a.id === 'c130');
W.setTrafficBuilder(cp => {
  const spec = TRAFFIC[Math.floor(Math.random() * TRAFFIC.length)];
  const m = buildAircraft(spec); m.parts.gear.visible = false;
  const a = Math.random() * Math.PI * 2, r = 20000 + Math.random() * 25000;
  const alt = spec.mtow > 20000 ? (4000 + Math.random() * 7500) : (900 + Math.random() * 2500);
  const pos = new THREE.Vector3(cp.x + Math.cos(a) * r, Math.max(alt, W.heightLocal(cp.x + Math.cos(a) * r, cp.z + Math.sin(a) * r) + 800), cp.z + Math.sin(a) * r);
  const hdg = Math.atan2(cp.x - pos.x, -(cp.z - pos.z)) + (Math.random() - 0.5) * 1.6;
  const spd = spec.perf.cruise * KT * (alt > 6000 ? 0.95 : 0.6);
  const vel = new THREE.Vector3(Math.sin(hdg) * spd, 0, -Math.cos(hdg) * spd);
  m.root.quaternion.setFromEuler(new THREE.Euler(0, -hdg, 0, 'YXZ'));
  for (const l of m.parts.lights) l.sprite.material.opacity = 1;
  return { obj: m.root, pos, vel, model: m, spec };
});

// ---------------- per-frame aircraft visuals and effects ----------------
let fxT = 0;
// Trees and buildings: test the aircraft's structure points against them and break what it hits.
let pendingHangars = null;
const _hp = [];
function obstacleCollisions(pl) {
  const pts = model.hard.concat(model.contacts.map(c => c.p));
  while (_hp.length < pts.length + 1) _hp.push(new THREE.Vector3());
  pts.forEach((p, i) => _hp[i].copy(p).applyQuaternion(pl.q).add(pl.pos));
  _hp[pts.length].copy(pl.pos);
  const hit = W.obstacleHits(_hp.slice(0, pts.length + 1));
  const V = pl.vel.length(), light = pl.spec.mtow < 6000;
  for (const { t, q } of hit.trees) {
    W.breakTree(t, q, pl.vel);
    snd.play('hit', 0, 1);
    if (S.crashes && !C.invuln) pl.hp -= (light ? 10 : 3) + V * (light ? 0.35 : 0.08) * Math.min(1.5, q.h / 12);
    pl.vel.multiplyScalar(light ? 0.94 : 0.985);
    if (pl.hp <= 0) pl.killer = 'Struck trees at ' + Math.round(V * 1.944) + ' kt';
  }
  if (hit.building) {
    W.breakBuilding(hit.bt, hit.building, V);
    if (V > 12) combat.explosion(pl.pos.clone(), Math.min(3, 0.6 + pl.spec.mtow / 60000), true);
    if (S.crashes && !C.invuln) { if (V > 12) pl.doCrash('Collided with a building at ' + Math.round(V * 1.944) + ' kt'); else { pl.hp -= 20; pl.vel.multiplyScalar(0.2); } }
  }
}
W.setFx({
  dust: (p, r, h) => { const v = new THREE.Vector3(); for (let i = 0; i < 10; i++) { v.set((Math.random() - 0.5) * r, Math.random() * 6, (Math.random() - 0.5) * r); combat.smoke.emit(p, v, 6 + Math.random() * 6, r * 0.4 + 4, r * 1.2 + h * 0.5, [0.62, 0.58, 0.52, 0.7], [0.7, 0.67, 0.62, 0], 0.6, 2); } },
  splinter: (p, h) => { const v = new THREE.Vector3(); for (let i = 0; i < 14; i++) { v.set((Math.random() - 0.5) * 12, Math.random() * 8, (Math.random() - 0.5) * 12); combat.smoke.emit(p, v, 1.5 + Math.random(), 0.4, 1.2, [0.25, 0.4, 0.2, 0.9], [0.35, 0.3, 0.2, 0], 1.5, -6); } },
});
{ // weapons knock down buildings and trees too
  window.__fs = { combat, service, strike, get plane() { return plane; }, get model() { return model; }, camera, W, look, setView: v => setView(v) };   // console debugging handle
  const ex = combat.explosion.bind(combat);
  combat.explosion = (p, size = 1, sound = true) => { ex(p, size, sound); W.blast(p, 14 * size); };
}
function syncModel(dt) {
  const pl = plane, m = model, P = m.parts;
  m.root.position.copy(pl.pos); m.root.quaternion.copy(pl.q);
  W.env.shadowFocus = pl.pos; W.env.shadowRadius = Math.max(8, m.radius * 1.25);
  const s = P.surf;
  if (s.ailR) { s.ailR.rotation.x = -pl.da * 0.4; s.ailL.rotation.x = pl.da * 0.4; }
  if (s.elR) { s.elR.rotation.x = -pl.de * 0.4; s.elL.rotation.x = -pl.de * 0.4; }
  if (s.stabR) { s.stabR.rotation.x = -pl.de * 0.25 - pl.da * 0.08; s.stabL.rotation.x = -pl.de * 0.25 + pl.da * 0.08; }
  for (const r of s.rud) r.rotation.x = pl.dr * 0.4;
  for (const f of P.flaps) f.rotation.x = pl.flapPos * 0.6;
  for (const p of P.props) { p.blades.rotation.z = -pl.propAngle; p.disc.material.opacity = clamp((pl.propSpin - 8) / 30, 0, 0.3) * (view === 'cockpit' ? 0.35 : 1); }
  for (const f of P.fans) f.rotation.z -= dt * (pl.crashed ? 0 : 1.5 + pl.n1 * 26);
  const envI = 0.15 + 0.85 * W.env.day; for (const mt of P.mats) mt.envMapIntensity = envI;
  if (cockpit) {
    cockpit.group.visible = view === 'cockpit' && S.cockpit3d && zoomCur < 1.6;   // zoomed in: look past the cockpit
    if (P.canopy) P.canopy.visible = view !== 'cockpit';   // the tinted outer shell would fog the view from inside
    if (tub) {
      if (view === 'cockpit' && S.cockpit3d) { m.root.updateMatrixWorld(); tub.local.forEach((p, i) => tub.planes[i].copy(p).applyMatrix4(m.root.matrixWorld)); }
      else tub.planes[0].set(_v.set(1, 0, 0), 1e9);   // nothing is inside all six planes → nothing clipped
    }
    if (cockpit.group.visible) { const cl = combat.radarOn ? combat.allContacts().filter(e => e.hostile || e.kind !== 'ground' || e === combat.sel).slice(0, 200).map(e => ({ pos: e.pos, vel: e.vel, kind: e.kind, hostile: !!e.hostile, ref: e, name: e.name })) : [];
      cockpit.update(pl, { plane: pl, units: S.units, combat, combatOn: !!(isCombat() || pl.spec.mil), contacts: cl, radarRange: Math.round(combat.radarRange / 1852), ops: { callsign: ops.callsign, squawk: atc.sq, doors: ops.doors } }); }
  }
  P.gear.visible = pl.gearPos > 0.02; P.gear.scale.y = 0.25 + 0.75 * pl.gearPos;
  const flick = 0.85 + Math.random() * 0.3;
  for (const ab of P.ab) { ab.material.opacity = pl.abPos * 0.85 * flick; ab.scale.set(1, 0.6 + pl.abPos * 0.6 * flick, 1); }
  const t = performance.now() / 1000, night = W.env.day < 0.55;
  for (const l of P.lights) {
    let on = lightsOn;
    if (l.kind === 'strobe') on = on && (t % 1.2) < 0.06;
    if (l.kind === 'beacon') on = on && (t % 1.0) < 0.12;
    l.mesh.visible = on || l.kind === 'nav';
    l.sprite.material.opacity = on ? (night ? 0.9 : l.kind === 'nav' ? 0.0 : 0.7) : 0;
    const ls = Math.min(1.4, 0.25 + m.radius * 0.03);
    l.sprite.scale.setScalar((l.kind === 'nav' ? 0.9 : 1.8) * ls);
  }
  // shadow
  const g = W.toGeo(pl.pos.x, pl.pos.z), gh = W.heightAt(g.lat, g.lon);
  const h = pl.pos.y - gh;
  shadow.visible = h < m.radius * 8 && !pl.crashed;
  if (shadow.visible) {
    shadow.position.set(pl.pos.x, gh + 0.35, pl.pos.z);
    shadow.rotation.y = -pl.heading * D2R;
    shadow.scale.set(pl.spec.span * 1.05, 1, pl.spec.len * 1.05);
    shadow.material.opacity = clamp(1 - h / (m.radius * 8), 0, 1) * W.env.day;
  }
  // effects
  fxT += dt;
  if (fxT > 0.04) {
    fxT = 0;
    if (pl.pos.y > 8300 && pl.n1 > 0.5) for (const n of m.nozzles) combat.trail(n.clone().applyQuaternion(pl.q).add(pl.pos), 'contrail', pl.vel);
    if ((pl.nzAero || 1) > 4.5 && pl.V > 140) for (const sx of [1, -1]) combat.trail(new THREE.Vector3(sx * pl.spec.span / 2, 0, 0).applyQuaternion(pl.q).add(pl.pos), 'vapor', pl.vel);
    if (pl.hp < 60) combat.trail(pl.pos.clone(), 'damage', pl.vel);
    if (pl.hp < 30) combat.trail(pl.pos.clone(), 'fire', pl.vel);
    if (pl.spec.eng.type === 'turbofan' && pl.n1 > 0.85 && pl.pos.y < 3000 && !pl.spec.mil && Math.random() < 0.2) for (const n of m.nozzles) combat.trail(n.clone().applyQuaternion(pl.q).add(pl.pos), 'exhaust', pl.vel);
    for (const tr of W.allTraffic()) if (tr.pos.y > 8300) for (const n of tr.model.nozzles) combat.trail(n.clone().applyQuaternion(tr.obj.quaternion).add(tr.pos), 'contrail', tr.vel);
  }
}

function processEvents() {
  const pl = plane;
  for (const ev of pl.events) {
    if (ev === 'touch') {
      const fpm = Math.round(-pl.touchV / FT * 60);
      snd.play('touch', 0, clamp(-pl.touchV / 2, 0.3, 1.5));
      { const tg = W.toGeo(pl.pos.x, pl.pos.z), ti = W.groundInfo(tg.lat, tg.lon); ops.onTouch(fpm, ti.rw ? ti.rw.apt : null); }
      if (pl.vel.length() > 20) { for (const c of model.contacts) if (c.brake) combat.trail(c.p.clone().applyQuaternion(pl.q).add(pl.pos), 'tyre'); toast(`Touchdown ${fpm} ft/min${fpm < 240 ? ' — smooth' : fpm < 600 ? '' : ' — firm'}`, 2.5); }
    } else if (ev === 'hard') toast('Hard landing — gear damaged', 2);
    else if (ev === 'apoff') { toast('Autopilot disconnect'); snd.say('Autopilot', 'ap'); updateAPPanel(); }
    else if (ev === 'crash') {
      combat.explosion(pl.pos.clone(), Math.min(4, 1 + pl.spec.mtow / 60000));
      model.root.visible = false; crashT = performance.now();
    }
  }
  pl.events.length = 0;
}

function gpws(dt) {
  const pl = plane; if (!S.voice || pl.crashed) return { pullUp: false, gearWarn: false };
  const agl = pl.agl, ft = agl / FT, vs = pl.vel.y;
  let pullUp = false;
  if (!pl.wow && !pl.onGround && agl > 6 && agl < 900 && pl.vel.length() > 25) {
    const ahead = pl.pos.clone().addScaledVector(pl.vel, 8), gh = W.heightLocal(ahead.x, ahead.z);
    const landing = pl.gearDown && pl.flapIdx > 0 && vs > -12;
    if (!landing && (ahead.y < gh + 15 || (vs < -15 && agl / -vs < 9))) pullUp = true;
  }
  if (pullUp) snd.say('Pull up', 'pull', 2.2);
  if (pl.gearDown && !pl.wow && vs < -0.5 && pl.spec.mtow > 5000) {
    for (const h of [1000, 500, 100, 50, 40, 30, 20, 10]) {
      if (ft < h && !callouts[h]) { callouts[h] = true; if (ft > h - 40) snd.say(h >= 100 ? String(h) : String(h), 'co' + h, 0.5); }
      if (ft > h + 60) callouts[h] = false;
    }
  }
  const gearWarn = pl.spec.geo.gear.retract && !pl.gearDown && !pl.wow && agl < 200 && pl.thr < 0.35 && vs < -1;
  if (gearWarn) snd.say('Too low, gear', 'gear', 4);
  if (pl.stall > 0.05 && !pl.wow && pl.spec.mtow > 20000) snd.say('Stall, stall', 'stall', 3);
  return { pullUp, gearWarn };
}

// ---------------- pause / end ----------------
function pause() { state = 'paused'; $('pause').classList.add('show'); $('ap').style.display = 'none'; }
function resume() { $('pause').classList.remove('show'); $('menu').classList.remove('show'); state = 'fly'; menuFromPause = false; $('backBtn').style.display = 'none'; applySettings(); }
function backToFlight() { resume(); }
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', () => { $('pause').classList.remove('show'); startFlight(); });
$('exitBtn').addEventListener('click', exitToMenu);
$('settingsBtn').addEventListener('click', () => { $('pause').classList.remove('show'); $('menu').classList.add('show'); menuFromPause = true; $('backBtn').style.display = 'inline-block'; showTab('settings'); });
$('backBtn').addEventListener('click', backToFlight);
$('endRestart').addEventListener('click', () => { $('end').classList.remove('show'); startFlight(); });
$('endMenu').addEventListener('click', () => { $('end').classList.remove('show'); exitToMenu(); });
$('endCont').addEventListener('click', () => { $('end').classList.remove('show'); state = 'fly'; });
function exitToMenu() {
  state = 'menu'; menuFromPause = false; $('pause').classList.remove('show'); $('backBtn').style.display = 'none'; $('menu').classList.add('show'); $('ap').style.display = 'none';
  if (veh) { veh.dispose(); veh = null; } else if (model) scene.remove(model.root);
  plane = null; model = null; combat.reset(); combat.player = null; shadow.visible = false; $('hint').textContent = '';
  service.reset(); resetOrdnance(scene); ops.reset(); atc.reset(); simRate = 1;
  menuOrigin();
}
function showEnd(title, text, cont) {
  $('endTitle').textContent = title; $('endText').textContent = text; $('endCont').style.display = cont ? 'inline-block' : 'none';
  $('end').classList.add('show'); endShown = true;
}

// ---------------- main loop ----------------
let last = performance.now(), simTime = 0, frames = 0;
const _camDir = new THREE.Vector3();
function frame(t) { requestAnimationFrame(frame); tick(t); }
window.__fs.tick = (n = 1, ms = 1000 / 60) => { for (let i = 0; i < n; i++) tick(last + ms); };   // debugging: step the sim without the display loop
window.__fs.atc = atc; window.__fs.ops = ops; window.__fs.keys = keys;
function tick(t) {
  const dt = clamp((t - last) / 1000, 0, 0.05); last = Math.max(last, t);
  if (state === 'fly' && plane && plane.isVehicle) {
    const pl = plane;
    camera.getWorldDirection(_camDir);
    if (seaWarp > 1 && (pl.torpWarn || combat.mws > 0 || pl.crashed || !(pl.cls === 'ship' || pl.cls === 'sub'))) { seaWarp = 1; toast('Time compression off', 1.5); }
    for (let i = 0; i < seaWarp; i++) {
      pl.step(dt, keys, { crashes: S.crashes, fuelUse: S.fuelUse, cs: combat, camDir: _camDir, view, firing: keys.has('Space') && pl.cls !== 'sub' });
      service.update(dt, pl);
      updateOrdnance(dt, combat, pl);
      combat.update(dt);
    }
    firing = pl.firingNow;
    for (const ev of pl.events) if (ev === 'crash') { combat.explosion(pl.pos.clone().add(new THREE.Vector3(0, pl.model.hgt * 0.5, 0)), Math.min(4, 1 + Math.cbrt(pl.spec.mass) / 40)); crashT = performance.now(); }
    pl.events.length = 0;
    W.env.shadowFocus = pl.pos; W.env.shadowRadius = Math.max(8, model.radius * 1.25);
    if (Math.hypot(pl.pos.x, pl.pos.z) > 12000) {
      const gg = W.toGeo(pl.pos.x, pl.pos.z), dx = pl.pos.x, dz = pl.pos.z;
      W.setOrigin(gg.lat, gg.lon);
      pl.shift(dx, dz); camera.position.x -= dx; camera.position.z -= dz;
      if (camState.flyby) { camState.flyby.x -= dx; camState.flyby.z -= dz; }
      W.shiftMovers(dx, dz); combat.shift(dx, dz); service.shift(dx, dz); shiftOrdnance(dx, dz);
    }
    if (pl.crashed && crashT && performance.now() - crashT > 3500 && !endShown) showEnd(pl.cls === 'ship' || pl.cls === 'sub' ? 'Lost' : 'Destroyed', `${pl.crashCause}. Time ${((performance.now() - flightStart) / 60000).toFixed(1)} min, ${combat.kills || 0} kills.`, false);
    if (combat.done && !combat.doneShown) { combat.doneShown = true; setTimeout(() => { if (state === 'fly') { state = 'end'; showEnd('Battle won', `All ${combat.kills} enemies destroyed in ${((performance.now() - flightStart) / 60000).toFixed(1)} minutes.`, true); } }, 2500); }
  } else if (state === 'fly' && plane) {
    const inp = readInput(dt);
    const pl = plane;
    ops.pre(dt, inp, keys);   // pushback and taxi assist take over the controls they need
    if (simRate > 1 && (pl.wow || !pl.ap.on || pl.agl < 300 || pl.crashed || combat.mws > 0 || service.job)) { simRate = 1; toast('Time compression off', 1.5); }
    const sdt = dt * simRate;
    // autothrottle
    if (pl.ap.at && !pl.crashed) { const err = pl.ap.spd - pl.ias / KT; pl.ap.ti = clamp(pl.ap.ti + err * 0.004 * dt, 0, 1); pl.thr = clamp(pl.ap.ti + err * 0.03, 0, 1); }
    const g = W.toGeo(pl.pos.x, pl.pos.z), gi = W.groundInfo(g.lat, g.lon);
    pl.agl = pl.pos.y - gi.h - pl.gearH;
    const low = pl.pos.y - gi.h < model.radius * 2 + 60;
    env.ground = low ? (x, z) => { const q = W.toGeo(x, z); return W.groundInfo(q.lat, q.lon); } : () => ({ h: -1e6 });
    const n = Math.ceil(sdt / (1 / 240)), h = sdt / n;
    for (let i = 0; i < n && !pl.crashed; i++) { simTime += h; env.time = simTime; pl.step(h, inp, env); }
    if (!pl.crashed && pl.agl < 700) obstacleCollisions(pl);
    if (pendingHangars && W.ensureAirportHangars(pendingHangars)) pendingHangars = null;
    processEvents();
    ops.post(sdt);
    atc.update(sdt);
    if (ops.result && !ops.resultShown && !pl.crashed) {
      ops.resultShown = true; const R = ops.result;
      setTimeout(() => { if (state === 'fly' && plane === pl) { state = 'end'; showEnd(R.title, R.text, true); } }, R.ok ? 2500 : 600);
    }
    if (!pl.crashed) syncModel(dt);
    if (firing && pl.spec.weapons && !pl.crashed) firing = combat.playerGun(dt); else firing = false;
    combat.update(dt);
    service.update(dt, pl);
    const warn = gpws(dt);
    pl._warn = warn;
    // floating origin
    if (Math.hypot(pl.pos.x, pl.pos.z) > 12000) {
      const gg = W.toGeo(pl.pos.x, pl.pos.z), dx = pl.pos.x, dz = pl.pos.z;
      W.setOrigin(gg.lat, gg.lon);
      pl.pos.x = 0; pl.pos.z = 0; camera.position.x -= dx; camera.position.z -= dz;
      if (camState.flyby) { camState.flyby.x -= dx; camState.flyby.z -= dz; }
      W.shiftMovers(dx, dz); combat.shift(dx, dz); service.shift(dx, dz);
    }
    if (pl.crashed && crashT && performance.now() - crashT > 2500 && !endShown) {
      const mins = ((performance.now() - flightStart) / 60000).toFixed(1);
      showEnd('Crashed', `${pl.crashCause}. Flight time ${mins} min.`, false);
    }
    if (combat.done && !combat.doneShown) { combat.doneShown = true; setTimeout(() => { if (state === 'fly') { state = 'end'; showEnd('Mission complete', `All ${combat.kills} targets destroyed in ${((performance.now() - flightStart) / 60000).toFixed(1)} minutes.`, true); } }, 2500); }
    if (frames++ % 15 === 0) {
      updateAPPanel();
      const pc = $('panel'), up = pc.style.display !== 'none' && pc.offsetHeight ? pc.offsetHeight + 10 : 16;
      $('ap').style.bottom = up + 'px';
    }
  } else if (state === 'end' && plane) { combat.update(dt); }
  unapplyZoom();
  if (state !== 'paused' && !(menuFromPause && state !== 'fly') && !window.__fs?.camHold) updateCamera(dt);
  if (plane && state === 'fly') applyZoom(dt);
  if (plane) combat.look = view === 'cockpit' || plane.isVehicle ? new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion) : null;
  W.update(state === 'paused' || menuFromPause ? 0 : dt * (plane && plane.isVehicle ? seaWarp : state === 'fly' ? simRate : 1), camera, { agl: plane ? (plane.isVehicle ? Math.max(2, camera.position.y - W.heightLocal(camera.position.x, camera.position.z)) : plane.agl) : 1000, buildings: S.buildings, trees: S.trees });
  const inside = !!plane && plane.isVehicle && view === 'cockpit' && plane.inside && state !== 'menu';
  if (inside) { plane.interior.update(plane, { dt, cs: combat, torps: ordnanceList(), units: S.units }); if (plane.interior.render) plane.interior.render(renderer, scene, plane, combat); }
  const camDepth = W.SEA - camera.position.y, underwater = !!plane && !inside && camDepth > 0.4;
  uw.update(camera, underwater, camDepth, dt);
  if (state === 'fly' || state === 'end' || strike.active) strike.update(state === 'paused' ? 0 : dt * (plane && plane.isVehicle ? seaWarp : 1), camera, combat);
  if (plane) hud.draw({ plane, camera, combat, combatOn: !!(isCombat() || plane.spec.mil), view, units: S.units, hudOn, mapOn, panel: S.panel, cockpit3d: S.cockpit3d, hudAlways: S.hudAlways, scheme: S.scheme, agl: plane.agl, pullUp: plane._warn?.pullUp, gearWarn: plane._warn?.gearWarn,
    service: service.status(plane), mapMarks: service.marks(), torpedoes: ordnanceList(), underwater, inside, seaWarp: plane.isVehicle ? seaWarp : simRate, camDepth, scopeUp: camState.scopeUp !== false,
    ops: plane.isVehicle ? null : ops.hud(), ta: !plane.isVehicle && atc.ta, mapPaths: plane.isVehicle ? null : ops.mapPaths(hud.mapRange) });
  else { hud.h.clearRect(0, 0, hud.hc.width, hud.hc.height); $('panel').style.display = 'none'; $('map').style.display = 'none'; }
  snd.update({ plane, view, combat, combatOn: !!plane, firing, paused: state !== 'fly' });
  atc.render(state === 'fly' && !!plane && !plane.isVehicle && hudOn);
  $('toast').style.opacity = performance.now() < toastT ? 1 : 0;
  renderer.render(scene, camera);
  renderPip();
  if (state === 'menu' || menuFromPause) preview.render();
}

// ---------------- boot ----------------
renderAcList(); renderKeys(); applySettings();
W.setTime(C.tod); W.setVisibility(C.vis); W.setClouds(+C.clouds, C.cloudBase * FT);
selectAc(C.ac);
renderAptList();
$('flyBtn').disabled = true; $('flyBtn').textContent = 'Loading…';
const a0 = AIRPORT_MAP.get(C.apt); if (a0) { W.setOrigin(a0[3], a0[4]); camState.menuElev = a0[5] * FT; }
W.loadRunways().then(ok => {
  $('dataState').textContent = ok ? `${W.runways.length.toLocaleString()} runways at ${W.airports.size.toLocaleString()} airports loaded` : 'Offline runway data unavailable — using built-in airports';
  $('flyBtn').disabled = false; $('flyBtn').textContent = 'Fly';
  selectApt(W.airports.has(C.apt) ? C.apt : 'KSFO');
  renderMissions(); airlineInfo();
});
renderMissions();
resize();
requestAnimationFrame(frame);
