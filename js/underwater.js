// Under-water rendering for the submarine's outside views: depth-graded water colour and visibility, daylight that
// fades and turns blue-green with depth, the sea surface seen from below (Snell's window with total internal reflection
// outside it), sun shafts near the surface, drifting particles (marine snow) and a sea bed from the bathymetry with
// caustics in shallow water.
import * as THREE from 'three';
import * as W from './world.js';
import { SeaLife } from './sealife.js';

const SNOW = 2600, BOX = 44, RAYS = 18, GRID = 72, SPAN = 1500;
// sand ripples, pebbles and grain for the sea bed (tiled in world space)
function sandTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#c8c8c8'; x.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) { const v = 190 + 40 * Math.sin(y * 0.18 + Math.sin(y * 0.031) * 4) ** 3; x.fillStyle = `rgba(${v},${v},${v},0.5)`; x.fillRect(0, y, 256, 2); }
  for (let i = 0; i < 5000; i++) { const v = 140 + Math.random() * 115; x.fillStyle = `rgba(${v},${v * 0.98},${v * 0.92},0.6)`; x.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2); }
  for (let i = 0; i < 60; i++) { const v = 90 + Math.random() * 90; x.fillStyle = `rgb(${v},${v * 0.95},${v * 0.88})`; x.beginPath(); x.ellipse(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 2, Math.random() * 3, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const fogFrag =`float fd = length(vW - uCam); float ff = 1.0 - exp(-fd * fd * uFogD * uFogD); col = mix(col, uFog, ff);`;

export class Underwater {
  constructor(scene) {
    this.scene = scene; this.on = false; this.fog = new THREE.Color();
    const g = this.group = new THREE.Group(); g.visible = false; scene.add(g);
    // a backdrop of open water in every direction (hides the sky dome)
    this.back = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false }));
    this.back.scale.setScalar(1800); this.back.renderOrder = -99; this.back.frustumCulled = false; g.add(this.back);
    // the underside of the sea surface
    const sg = new THREE.PlaneGeometry(8000, 8000, 1, 1); sg.rotateX(Math.PI / 2);
    this.surf = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uSunW: { value: new THREE.Vector3(0, 1, 0) }, uSky: { value: new THREE.Color() }, uSkyH: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uFogD: { value: 0.01 } },
      vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
#include <logdepthbuf_vertex>
}`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
uniform vec3 uCam, uSunW, uSky, uSkyH, uSunC, uDeep, uFog; uniform float uT, uFogD; varying vec3 vW;
        void main(){
          #include <logdepthbuf_fragment>
          vec3 v = normalize(vW - uCam); vec2 p = vW.xz; float t = uT;
          vec3 n = normalize(vec3(0.07 * sin(p.x * 0.31 + t * 1.3) + 0.05 * sin(p.y * 0.53 - t * 1.7) + 0.035 * sin((p.x + p.y) * 0.97 + t * 2.3) + 0.02 * sin(p.x * 2.1 - t * 3.1),
                                  1.0, 0.07 * cos(p.y * 0.29 + t * 1.1) + 0.05 * cos(p.x * 0.47 + t * 1.9) + 0.035 * cos((p.x - p.y) * 0.83 - t * 2.5) + 0.02 * cos(p.y * 2.3 + t * 2.7)));
          float c = dot(v, n);
          float win = smoothstep(0.64, 0.70, c);                                    // Snell's window: 97 degrees across
          vec3 sky = mix(uSkyH, uSky, clamp((c - 0.66) * 3.0, 0.0, 1.0)) * 1.35;
          float s = max(dot(v, uSunW), 0.0); sky += uSunC * (pow(s, 600.0) * 6.0 + pow(s, 40.0) * 0.5);
          vec3 tir = uDeep * (1.1 + 0.25 * sin(p.x * 0.8 + t) * sin(p.y * 0.7 - t * 1.2));   // total internal reflection of the deep water
          vec3 col = mix(tir, sky, win);
          col *= 0.9 + 0.2 * smoothstep(0.985, 1.0, n.y);
          ${fogFrag}
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.surf.frustumCulled = false; g.add(this.surf);
    // marine snow: particles wrapped in a box that travels with the camera
    const pos = new Float32Array(SNOW * 3), rnd = new Float32Array(SNOW);
    for (let i = 0; i < SNOW; i++) { pos[i * 3] = Math.random() * BOX; pos[i * 3 + 1] = Math.random() * BOX; pos[i * 3 + 2] = Math.random() * BOX; rnd[i] = Math.random(); }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
    this.snow = new THREE.Points(pg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uCol: { value: new THREE.Color() }, uPx: { value: 600 } },
      vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec3 uCam; uniform float uT, uPx; attribute float rnd; varying float vA;
        void main(){
          vec3 q = position + vec3(sin(uT * 0.3 + rnd * 20.0) * 0.4, -uT * (0.02 + rnd * 0.05), cos(uT * 0.25 + rnd * 17.0) * 0.4);
          vec3 w = uCam - ${(BOX / 2).toFixed(1)} + mod(q - (uCam - ${(BOX / 2).toFixed(1)}), ${BOX.toFixed(1)});
          vec4 mv = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mv;
          #include <logdepthbuf_vertex>
          float d = -mv.z; gl_PointSize = clamp(uPx * (0.018 + rnd * 0.03) / max(d, 0.5), 1.0, 9.0);
          vA = (1.0 - smoothstep(${(BOX * 0.25).toFixed(1)}, ${(BOX * 0.5).toFixed(1)}, d)) * (0.35 + 0.5 * rnd);
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
uniform vec3 uCol; varying float vA; void main(){
#include <logdepthbuf_fragment>
vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.1, length(c)) * vA; gl_FragColor = vec4(uCol, a);
        #include <colorspace_fragment>
      }`,
    }));
    this.snow.frustumCulled = false; g.add(this.snow);
    // sun shafts: long soft planes hanging from the surface along the refracted sun direction
    this.rayMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uT: { value: 0 }, uI: { value: 0 }, uCol: { value: new THREE.Color(0.55, 0.85, 0.9) }, uCam: { value: new THREE.Vector3() } },
      vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
attribute float ph; varying vec2 vUv; varying float vPh; varying vec3 vW; void main(){ vUv = uv; vPh = ph; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
#include <logdepthbuf_vertex>
}`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
uniform float uT, uI; uniform vec3 uCol, uCam; varying vec2 vUv; varying float vPh; varying vec3 vW;
        void main(){
#include <logdepthbuf_fragment>
float side = sin(3.14159 * vUv.x); side *= side; float along = pow(vUv.y, 1.6) * smoothstep(0.0, 0.08, 1.0 - vUv.y);
          float fl = 0.55 + 0.45 * sin(uT * (0.6 + vPh) + vPh * 9.0) * sin(uT * 0.37 + vPh * 4.0);
          float d = length(vW - uCam); float a = side * along * fl * uI * exp(-d / 35.0) * smoothstep(1.0, 6.0, d);
          gl_FragColor = vec4(uCol * a, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.rays = [];
    for (let i = 0; i < RAYS; i++) {
      const pg2 = new THREE.PlaneGeometry(1, 1, 1, 1).translate(0, -0.5, 0); pg2.setAttribute('ph', new THREE.BufferAttribute(new Float32Array(4).fill(Math.random()), 1));
      const m = new THREE.Mesh(pg2, this.rayMat); m.frustumCulled = false; m.renderOrder = 5; g.add(m);
      this.rays.push({ m, x: 0, z: 0, w: 1.5 + Math.random() * 4, l: 30 + Math.random() * 50, set: false });
    }
    // the sea bed from the bathymetry, with caustics where it is shallow
    const bg = new THREE.PlaneGeometry(SPAN, SPAN, GRID, GRID); bg.rotateX(-Math.PI / 2);
    bg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bg.attributes.position.count * 3), 3)); this.base = Float32Array.from(bg.attributes.position.array);
    this.bedMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.bedU = { uT: { value: 0 }, uCaust: { value: 0 }, uSea: { value: W.SEA } };
    this.bedMat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.bedU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCW = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vCW; uniform float uT, uCaust, uSea; uniform sampler2D uSand;
        float caust(vec2 p, float t){ float c = 0.0; for (int i = 0; i < 3; i++) { p = p * 1.6 + vec2(sin(p.y * 0.9 + t), cos(p.x * 0.8 - t * 1.1)); c += 0.45 / (1.0 + 7.0 * abs(sin(p.x) + cos(p.y))); } return c; }`)
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 sd = texture2D(uSand, vCW.xz * 0.11).rgb * 0.6 + texture2D(uSand, vCW.xz * 0.013).rgb * 0.6; diffuseColor.rgb *= sd;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uCaust * caust(vCW.xz * 0.22, uT * 0.9) * exp(-max(uSea - vCW.y, 0.0) / 22.0);');
    };
    this.bed = new THREE.Mesh(bg, this.bedMat); g.add(this.bed);   // no crisp shadows: light this deep is diffuse
    this.bedAt = null; this.bedT = 0;
    this.bedU.uSand = { value: sandTex() };
    // reefs, kelp, wrecks and animals
    this.life = new SeaLife(g);
    this.bedH = (x, z) => { const geo = W.toGeo(x, z), e = W.rawElev(geo.lat, geo.lon); return Math.min(e, W.SEA - 0.4) + Math.sin(x * 0.07) * Math.cos(z * 0.06) * 0.8 + Math.sin(x * 0.23 + z * 0.19) * 0.35; };
    // the boat's floodlights, for the deep and the night (always in the scene: adding a light later recompiles every shader)
    this.lamp = new THREE.SpotLight(0xdff4ff, 0, 90, 0.55, 0.6, 1.6); scene.add(this.lamp, this.lamp.target);
  }

  buildBed(cx, cz) {
    const g = this.bed.geometry, p = g.attributes.position, c = g.attributes.color, sea = W.SEA;
    const sand = new THREE.Color('#8f8660'), mud = new THREE.Color('#4f5340'), rock = new THREE.Color('#5e5a52'), col = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const lx = this.base[i * 3], lz = this.base[i * 3 + 2];
      const x = cx + lx, z = cz + lz, geo = W.toGeo(x, z), e = W.rawElev(geo.lat, geo.lon);
      const h = Math.min(e, sea - 0.4), n = Math.sin(x * 0.07) * Math.cos(z * 0.06) * 0.8 + Math.sin(x * 0.23 + z * 0.19) * 0.35;
      p.setXYZ(i, lx, h + n, lz);
      const deep = THREE.MathUtils.clamp((sea - h) / 120, 0, 1), r = (Math.sin(x * 0.011 + z * 0.017) + Math.sin(x * 0.041 - z * 0.029)) * 0.25 + 0.5;
      col.copy(sand).lerp(mud, deep * 0.8).lerp(rock, r > 0.8 ? 0.6 : 0); c.setXYZ(i, col.r, col.g, col.b);
    }
    p.needsUpdate = true; c.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere();
    this.bed.position.set(cx, 0, cz);
  }

  update(camera, active, depth, dt) {
    W.waterLight(active ? depth : 0);
    if (active !== this.on) W.setTerrainVisible(!active);
    this.group.visible = active; this.on = active;
    if (!active) { this.bedAt = null; this.lamp.intensity = 0; return; }
    const cp = camera.position, t = performance.now() / 1000, day = W.env.day, sun = W.env.sunDir;
    // water colour and visibility: light green-blue near the surface, darkening to indigo and black with depth
    const k = Math.exp(-depth / 70), lum = 0.1 + 0.9 * day;
    this.fog.setRGB(0.004 + 0.07 * k, 0.025 + 0.29 * k, 0.05 + 0.32 * k).multiplyScalar(lum);
    const scene = this.scene; scene.fog.color.copy(this.fog); scene.fog.density = 0.0105;
    this.back.position.copy(cp); this.back.material.color.copy(this.fog);
    // surface from below
    const su = this.surf.material.uniforms; this.surf.position.set(cp.x, W.SEA - 0.25, cp.z);   // just under the terrain's own sea surface, which would show grey from below
    su.uCam.value.copy(cp); su.uT.value = t; su.uFog.value.copy(this.fog); su.uFogD.value = 0.0105;
    const el = Math.asin(THREE.MathUtils.clamp(sun.y, -1, 1)), tw = Math.asin(Math.cos(el) / 1.333), hz = Math.hypot(sun.x, sun.z) || 1;   // refracted sun, seen from below
    su.uSunW.value.set(sun.x / hz * Math.sin(tw), Math.cos(tw), sun.z / hz * Math.sin(tw)).normalize();
    su.uSky.value.copy(W.env.zenith).lerp(new THREE.Color(1, 1, 1), 0.25); su.uSkyH.value.copy(W.env.horizon);
    su.uSunC.value.setRGB(1, 0.97, 0.9).multiplyScalar(sun.y > 0 ? day : 0); su.uDeep.value.copy(this.fog).multiplyScalar(1.4);
    // marine snow
    const sn = this.snow.material.uniforms; sn.uCam.value.copy(cp); sn.uT.value = t; sn.uPx.value = innerHeight / Math.tan(camera.fov * Math.PI / 360) * 0.5;
    sn.uCol.value.setRGB(0.55, 0.7, 0.68).multiplyScalar(0.25 + 0.75 * lum * Math.max(0.25, k));
    // sun shafts: only by day and only in the upper water
    const rayI = sun.y > 0.05 ? day * Math.exp(-depth / 30) * 0.32 : 0; this.rayMat.uniforms.uI.value = rayI; this.rayMat.uniforms.uT.value = t; this.rayMat.uniforms.uCam.value.copy(cp);
    const up = su.uSunW.value;
    for (const r of this.rays) {
      r.m.visible = rayI > 0.01; if (!r.m.visible) continue;
      if (!r.set || Math.hypot(r.x - cp.x, r.z - cp.z) > 45) {   // respawn around (and slightly up-sun of) the camera
        const a = Math.random() * Math.PI * 2, d = 4 + Math.random() * 38, back = (depth + 10) * Math.tan(tw);
        r.x = cp.x + Math.cos(a) * d + up.x * back; r.z = cp.z + Math.sin(a) * d + up.z * back; r.set = true;
      }
      const top = new THREE.Vector3(r.x, W.SEA, r.z), toCam = cp.clone().sub(top), zA = toCam.sub(up.clone().multiplyScalar(toCam.dot(up))).normalize(), xA = new THREE.Vector3().crossVectors(up, zA);
      r.m.matrixAutoUpdate = false; r.m.matrix.makeBasis(xA.multiplyScalar(r.w), up.clone().multiplyScalar(r.l), zA).setPosition(top); r.m.matrixWorldNeedsUpdate = true;
    }
    // sea bed: rebuilt around the camera as it moves (and after the floating origin shifts)
    this.bedT -= dt;
    const far = !this.bedAt || this.bedAt.ver !== W.origin.ver || Math.hypot(cp.x - this.bedAt.cx, cp.z - this.bedAt.cz) > SPAN * 0.2;
    if (far || this.bedT <= 0) {
      this.bedAt = { cx: cp.x, cz: cp.z, ver: W.origin.ver }; this.bedT = 6;
      this.buildBed(cp.x, cp.z);
    }
    this.bedU.uT.value = t; this.bedU.uCaust.value = sun.y > 0 ? day * 0.9 : 0;
    // sea life, and the floodlights when it is dark
    const geo = W.toGeo(cp.x, cp.z);
    this.life.update(camera, dt, depth, this.bedH, geo.lat, day);
    const dark = Math.min(1, Math.max(0, (depth - 40) / 120) + (1 - day) * 0.9);
    this.lamp.intensity = dark * 9000; camera.getWorldDirection(this.lamp.target.position); this.lamp.position.copy(cp).addScaledVector(this.lamp.target.position, -2); this.lamp.target.position.multiplyScalar(30).add(cp);
    if (depth > 250) sn.uCol.value.setRGB(0.25, 0.75, 0.85).multiplyScalar(0.55);   // bioluminescent plankton in the deep
  }
}
