// 3D cockpit interior, built around the pilot's eye point.
// Frame: aircraft axes (+X right, +Y up, -Z forward), same as models.js.
import * as THREE from 'three';

const lam = (c) => new THREE.MeshLambertMaterial({ color: c });

export function buildCockpit(spec, hud) {
  const g = spec.geo, f = g.fus, [ex, ey, ez] = g.eye;
  const R = f.D / 2 * (f.sx || 1);
  const fighter = !!g.canopy, sidestick = /^a3/.test(spec.id), big = spec.mtow > 20000;
  const grp = new THREE.Group(); grp.visible = false;
  const shell = lam(spec.mil ? '#3d4247' : '#4a4f56'), dark = lam('#1d2025'), trim = lam('#2b2f35'), seatM = lam(spec.mil ? '#2c3226' : '#39414d');
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); grp.add(o); return o; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  // dimensions
  const hw = fighter ? 0.42 : Math.max(Math.abs(ex) + 0.32, Math.min(R * 0.86, Math.abs(ex) + 0.8));
  const pd = fighter ? 0.62 : Math.min(0.95, Math.max(0.55, 0.45 + R * 0.22));
  const pw = fighter ? 0.74 : hw * 2 * 0.94, ph = pw * 0.29;
  const glareY = ey - (fighter ? 0.2 : big ? 0.24 : 0.16), pz = ez - pd, pcx = fighter ? 0 : 0;
  const tilt = 0.22;

  // instrument panel with live gauges (drawn by the HUD's panel renderer)
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = Math.round(1024 * 0.29);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const panelM = new THREE.MeshBasicMaterial({ map: tex });
  const pnl = add(new THREE.PlaneGeometry(pw, ph), panelM, pcx, glareY - ph / 2 - 0.02, pz, -tilt);
  // panel housing and glareshield
  add(box(pw + 0.06, ph + 0.06, 0.08), dark, pcx, pnl.position.y, pz - 0.05, -tilt);
  add(box(pw + 0.1, 0.06, 0.34), trim, pcx, glareY + 0.01, pz - 0.1);
  add(box(pw + 0.1, 0.03, 0.05), dark, pcx, glareY - 0.005, pz + 0.07);
  // sub-panel down to the floor
  const floorY = ey - (fighter ? 0.85 : big ? 1.15 : 0.95);
  add(box(pw, glareY - ph - floorY, 0.1), dark, pcx, (glareY - ph + floorY) / 2, pz - 0.02);
  add(box(hw * 2, 0.04, 2.4), lam('#24272c'), 0, floorY, ez - 0.2);

  const levers = [];
  let yokes = [], stick = null;
  if (fighter) {
    // side consoles, HUD combiner, canopy bow, centre stick, throttle on the left console
    for (const s of [1, -1]) add(box(0.16, 0.08, 1.2), trim, s * 0.33, ey - 0.42, ez + 0.05);
    for (const s of [1, -1]) add(box(0.02, 0.4, 1.4), shell, s * 0.43, ey - 0.62, ez);
    if (spec.mil) { // HUD combiner only on combat jets
      const hudGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.11), new THREE.MeshBasicMaterial({ color: 0x9fe0b0, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide }));
      hudGlass.position.set(0, glareY + 0.09, pz + 0.02); hudGlass.rotation.x = -0.25; grp.add(hudGlass);
      add(box(0.04, 0.07, 0.04), dark, 0, glareY + 0.03, pz + 0.02);
    }
    stick = new THREE.Group(); stick.position.set(0, ey - 0.78, ez - 0.25); grp.add(stick);
    const sg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 8), dark); sg.position.y = 0.21; stick.add(sg);
    const gripG = new THREE.Mesh(box(0.05, 0.12, 0.06), lam('#15171a')); gripG.position.y = 0.46; stick.add(gripG);
    const th = new THREE.Group(); th.position.set(-0.33, ey - 0.38, ez - 0.05); grp.add(th);
    const tl = new THREE.Mesh(box(0.05, 0.12, 0.07), lam('#15171a')); tl.position.y = 0.06; th.add(tl); levers.push(th);
    // ejection seat sides (seen when looking around)
    for (const s of [1, -1]) add(box(0.06, 0.9, 0.12), seatM, s * 0.27, ey - 0.35, ez + 0.32);
  } else {
    // side walls under the window line and the roof
    const sill = ey - (big ? 0.18 : 0.12), roofY = ey + (big ? 0.42 : 0.3), len = 2.4, zc = ez + 0.2;
    for (const s of [1, -1]) {
      add(box(0.04, sill - floorY, len), shell, s * hw, (sill + floorY) / 2, zc);
      add(box(0.14, 0.04, len), trim, s * (hw - 0.06), sill, zc);
    }
    add(box(hw * 2, 0.04, len * 0.8), shell, 0, roofY, ez + 0.45);
    // overhead panel (airliners)
    if (big) {
      const oc = document.createElement('canvas'); oc.width = 256; oc.height = 256; const o = oc.getContext('2d');
      o.fillStyle = '#2a2f36'; o.fillRect(0, 0, 256, 256);
      for (let r = 0; r < 9; r++) for (let c = 0; c < 10; c++) { o.fillStyle = Math.random() < 0.15 ? '#c8a74a' : Math.random() < 0.1 ? '#6fb37a' : '#141619'; o.fillRect(10 + c * 24, 10 + r * 27, 16, 11); }
      o.strokeStyle = '#4a525e'; for (let i = 1; i < 4; i++) { o.beginPath(); o.moveTo(0, i * 64); o.lineTo(256, i * 64); o.stroke(); }
      const ot = new THREE.CanvasTexture(oc); ot.colorSpace = THREE.SRGBColorSpace;
      add(new THREE.PlaneGeometry(hw * 1.1, 0.9), new THREE.MeshBasicMaterial({ map: ot, color: 0xb0b0b0 }), 0, roofY - 0.05, ez - 0.05, Math.PI / 2 + 0.35);
    }
    // windshield frame: A-pillars, centre post, side window posts, top frame
    const post = (x0, y0, z0, x1, y1, z1, t = 0.055) => {
      const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), L = a.distanceTo(b);
      const m = new THREE.Mesh(box(t, L, t), dark); m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); grp.add(m);
    };
    const topZ = pz + 0.55, botZ = pz - 0.08;
    if (big || f.win === 'biz' || spec.eng.type === 'turboprop') post(0, glareY, botZ, 0, roofY, topZ);
    for (const s of [1, -1]) {
      post(s * pw / 2, glareY, botZ, s * hw * 0.98, roofY, topZ);
      post(s * hw, sill, topZ + 0.35, s * hw, roofY, topZ + 0.35);
      if (big) post(s * hw, sill, topZ + 1.0, s * hw, roofY, topZ + 1.0);
    }
    post(-hw, roofY, topZ, hw, roofY, topZ, 0.07);
    // pedestal with throttle levers
    const nEng = Math.min(4, spec.eng.n || 1), pedW = big ? 0.36 : 0.2;
    add(box(pedW, glareY - ph - floorY - 0.1, 0.8), dark, 0, (glareY - ph + floorY) / 2 - 0.08, pz + 0.42);
    const pedTop = glareY - ph - 0.05;
    for (let i = 0; i < nEng; i++) {
      const lv = new THREE.Group(); lv.position.set((i - (nEng - 1) / 2) * (pedW / (nEng + 1)), pedTop, pz + 0.35); grp.add(lv);
      const arm = new THREE.Mesh(box(0.02, 0.16, 0.02), lam('#8a8f96')); arm.position.y = 0.08; lv.add(arm);
      const knob = new THREE.Mesh(box(0.05, 0.03, 0.04), lam('#d8d8d8')); knob.position.y = 0.17; lv.add(knob);
      levers.push(lv);
    }
    // seats (pilot's own is behind the eye; the other is visible)
    for (const s of [1, -1]) {
      const sx = s * Math.abs(ex);
      add(box(0.5, 0.12, 0.5), seatM, sx, ey - 0.58, ez + 0.1);
      add(box(0.5, 0.75, 0.12), seatM, sx, ey - 0.2, ez + 0.4);
    }
    // controls: yokes or Airbus sidesticks
    const pilots = [ex, -ex];
    for (const x of pilots) {
      if (sidestick) {
        const st = new THREE.Group(); st.position.set(x + Math.sign(x || -1) * 0.48, sill - 0.02, ez - 0.25); grp.add(st);
        const sm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.14, 8), lam('#15171a')); sm.position.y = 0.07; st.add(sm);
        yokes.push({ g: st, side: true });
      } else {
        const col = new THREE.Group(); col.position.set(x, glareY - ph * 0.9, pz + 0.05); grp.add(col);
        const shaft = new THREE.Mesh(box(0.04, 0.04, 0.3), dark); shaft.position.z = 0.15; col.add(shaft);
        const wheel = new THREE.Group(); wheel.position.z = 0.3; col.add(wheel);
        const hub = new THREE.Mesh(box(0.1, 0.06, 0.04), lam('#24272c')); wheel.add(hub);
        for (const s of [1, -1]) {
          const arm = new THREE.Mesh(box(0.13, 0.03, 0.03), lam('#24272c')); arm.position.set(s * 0.1, 0.0, 0); wheel.add(arm);
          const horn = new THREE.Mesh(box(0.035, 0.13, 0.035), lam('#181a1d')); horn.position.set(s * 0.17, 0.05, 0); wheel.add(horn);
        }
        yokes.push({ g: col, wheel, z0: col.position.z });
      }
    }
  }
  let frame = 0;
  return {
    group: grp,
    update(pl, s) {
      if (!grp.visible) return;
      const pitch = pl.de || 0, roll = pl.da || 0;
      for (const y of yokes) {
        if (y.side) { y.g.rotation.x = pitch * 0.35; y.g.rotation.z = -roll * 0.35; }
        else { y.g.position.z = y.z0 + pitch * 0.07; y.wheel.rotation.z = -roll * 1.1; }
      }
      if (stick) { stick.rotation.x = pitch * 0.25; stick.rotation.z = -roll * 0.25; }
      for (const lv of levers) lv.rotation.x = -0.9 * Math.min(1.1, pl.thr) + 0.45;
      if (frame++ % 3 === 0) { hud.drawPanelTo(cv, s); tex.needsUpdate = true; }
    },
  };
}
