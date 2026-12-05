// People: the walking player and the pedestrians in the streets, all the same man in a black suit and sunglasses.
// Each is a cut-out of a photo (img/suitman.png: the body with the head, both arms and both legs cut apart)
// standing upright and turned to face the camera. The legs and arms swing at the hips and shoulders as he walks,
// fore and aft when you see him from the side and as lifted steps when he comes toward you or goes away, and he
// bobs with each step.
import * as THREE from 'three';

export const LOOKS = { m: { sex: 'm', age: 'adult', seed: 23, height: 1.8 } };
export const randomPerson = () => ({ ...LOOKS.m });
export const defaultPerson = () => ({ ...LOOKS.m });
export function speeds() { return { walk: 1.4, run: 4.6 }; }

// where each part sits in the atlas and in the photo (pixels): [atlas x, y, width, height, photo x, y]
const ATLAS = [1198, 682], PHOTO = { cx: 410, top: 42, bottom: 1345 };
const PARTS = { torso: [0, 0, 309, 682, 248, 40], armL: [313, 0, 281, 366, 10, 253], armR: [598, 0, 281, 363, 530, 256], legL: [883, 0, 158, 636, 248, 712], legR: [1045, 0, 149, 636, 405, 712] };
// the joints in the photo (shoulders and hips, pixels), and how far each part sits in front of the body
const PIVOT = { torso: null, armL: [282, 288], armR: [538, 288], legL: [330, 730], legR: [482, 730] };
const DEPTH = { torso: 0, armL: 0.012, armR: 0.012, legL: -0.012, legR: -0.012 };
const HANG = 0.5;   // the photo holds the arms out about 40°: turned down to hang at the sides

let mat = null, depthMat = null;
function material() {
  if (mat) return mat;
  const tex = new THREE.TextureLoader().load('img/suitman.png');
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  // lit by the sun and sky, keeping some of the photo's own light so he never goes black against the light
  mat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.42 });
  depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
  return mat;
}
const geos = new Map();
function partGeo(k, s) {   // a quad showing one part, its joint at the origin
  const key = k + s.toFixed(5); let g = geos.get(key); if (g) return g;
  const [ax, ay, w, h, ox, oy] = PARTS[k], pv = PIVOT[k] || [PHOTO.cx, PHOTO.bottom];
  g = new THREE.PlaneGeometry(w * s, h * s);
  g.translate((ox + w / 2 - pv[0]) * s, (pv[1] - (oy + h / 2)) * s, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (ax + uv.getX(i) * w) / ATLAS[0], 1 - (ay + (1 - uv.getY(i)) * h) / ATLAS[1]);
  geos.set(key, g); return g;
}

let viewCam = null;   // the camera last drawn with: people turn to face it
export function buildPerson(L = LOOKS.m) {
  const H = L.height || 1.8, s = H / (PHOTO.bottom - PHOTO.top), m = material();
  const root = new THREE.Group(), card = new THREE.Group(); root.add(card);
  card.rotation.y = Math.PI;   // facing the way he walks (-z) until a camera is known
  const part = {};
  for (const k of Object.keys(PARTS)) {
    const pv = PIVOT[k] || [PHOTO.cx, PHOTO.bottom], j = new THREE.Group(), mesh = new THREE.Mesh(partGeo(k, s), m);
    mesh.castShadow = true; mesh.customDepthMaterial = depthMat; mesh.position.z = DEPTH[k];
    if (k === 'torso') mesh.onBeforeRender = (r, sc, cam) => { if (cam.isPerspectiveCamera) viewCam = cam; };
    j.position.set((pv[0] - PHOTO.cx) * s, (PHOTO.bottom - pv[1]) * s, 0); j.add(mesh); card.add(j); part[k] = j;
  }
  part.armL.rotation.z = HANG; part.armR.rotation.z = -HANG;
  return {
    root, card, part, H, look: L, sp: speeds(L), phase: Math.random() * 6.28, idleT: Math.random() * 10,
    len: H * 0.3, wid: H * 0.32, hgt: H, radius: Math.max(0.45, H * 0.32), eye: new THREE.Vector3(0, H * 0.935, -0.08),
    dispose() {},
  };
}

// v: ground speed (m/s), air: off the ground.
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), Yax = new THREE.Vector3(0, 1, 0);
export function animatePerson(p, dt, v, air = false) {
  const av = Math.abs(v), P = p.part;
  // turn the picture to the camera, upright, and see how much of his walk is across the view
  let side = 0, fwdX = 1;
  if (viewCam) {
    p.root.updateWorldMatrix(true, false); p.root.getWorldPosition(_p); p.root.getWorldQuaternion(_q);
    const yaw = Math.atan2(viewCam.position.x - _p.x, viewCam.position.z - _p.z);
    _f.set(0, 0, -1).applyQuaternion(_q); _f.y = 0; _f.normalize();   // the way he faces
    _r.set(Math.cos(yaw), 0, -Math.sin(yaw));   // the picture's right, in the world
    fwdX = _f.dot(_r); side = Math.abs(fwdX);
    p.card.quaternion.copy(_q.invert()).multiply(_q2.setFromAxisAngle(Yax, yaw));
  }
  const run = av > p.sp.walk * 1.45, stride = p.H * (run ? 0.74 : 0.42);
  p.phase += dt * av * Math.PI / stride * Math.sign(v || 1);
  p.idleT += dt;
  if (air) {   // jumping: legs apart, arms up
    P.legL.rotation.z = -0.22; P.legR.rotation.z = 0.22; P.legL.scale.y = P.legR.scale.y = 1;
    P.armL.rotation.z = HANG + 0.5; P.armR.rotation.z = -HANG - 0.5; p.card.position.y = 0;
    return;
  }
  const go = Math.min(1, av / Math.max(0.3, p.sp.walk)), amp = go * (run ? 0.62 : 0.4), s = Math.sin(p.phase), c = Math.cos(p.phase);
  const sw = Math.sign(fwdX) || 1, front = 1 - side;
  // from the side: legs and arms swing fore and aft, in the picture's plane
  P.legL.rotation.z = sw * s * amp * side; P.legR.rotation.z = -sw * s * amp * side;
  // from in front or behind: each leg in turn lifts a little, foreshortened as it comes forward
  P.legL.scale.y = 1 - front * Math.max(0, s) * amp * 0.28; P.legR.scale.y = 1 - front * Math.max(0, -s) * amp * 0.28;
  const breath = Math.sin(p.idleT * 1.7) * 0.015 * (1 - go), arm = amp * (run ? 1.1 : 0.8);
  P.armL.rotation.z = HANG - sw * s * arm * side + front * s * arm * 0.12 + breath + (run ? 0.12 : 0);
  P.armR.rotation.z = -HANG + sw * s * arm * side + front * s * arm * 0.12 - breath - (run ? 0.12 : 0);
  p.card.position.y = -Math.abs(c) * (run ? 0.05 : 0.025) * go;
}
