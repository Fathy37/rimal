// رمال 3D: صفحة عرض الأنيميشن (منفصلة عن اللعبة). Three.js MIT, Quaternius CC0.
import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';
import * as FX from './fx.js';

const BONE_MAP = {
  'DEF-head': 'Head', 'DEF-neck': 'neck_01',
  'DEF-spine.003': 'spine_03', 'DEF-spine.002': 'spine_02', 'DEF-spine.001': 'spine_01',
  'DEF-hips': 'pelvis', 'root': 'root',
};
for (const S of ['L', 'R']) {
  const u = S.toLowerCase();
  BONE_MAP['DEF-shoulder.' + S] = 'clavicle_' + u;
  BONE_MAP['DEF-upper_arm.' + S] = 'upperarm_' + u;
  BONE_MAP['DEF-forearm.' + S] = 'lowerarm_' + u;
  BONE_MAP['DEF-hand.' + S] = 'hand_' + u;
  BONE_MAP['DEF-thigh.' + S] = 'thigh_' + u;
  BONE_MAP['DEF-shin.' + S] = 'calf_' + u;
  BONE_MAP['DEF-foot.' + S] = 'foot_' + u;
  BONE_MAP['DEF-toe.' + S] = 'ball_' + u;
  for (const [lib, ubc] of [['f_index', 'index'], ['f_middle', 'middle'], ['f_ring', 'ring'], ['f_pinky', 'pinky'], ['thumb', 'thumb']]) {
    for (const n of ['01', '02', '03']) BONE_MAP['DEF-' + lib + '.' + n + '.' + S] = ubc + '_' + n + '_' + u;
  }
}

const BONE_MAP_S = {};   // GLTFLoader بيشيل النقط من أسماء العظام
for (const k of Object.keys(BONE_MAP)) BONE_MAP_S[k.replace(/\./g, '')] = BONE_MAP[k];

function retargetClip(clip, pass) {
  const tracks = [];
  for (const t of clip.tracks) {
    const dot = t.name.lastIndexOf('.');
    const node = t.name.slice(0, dot), prop = t.name.slice(dot + 1);
    if (prop !== 'quaternion') continue;              // الدوران بس، مفيش إزاحة
    const to = pass ? (node === 'root' ? null : node) : (BONE_MAP[node] || BONE_MAP_S[node]);
    if (!to) continue;
    const nt = t.clone();
    nt.name = to + '.' + prop;
    tracks.push(nt);
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}


// ---- ريتارجت بالدوران العالمي: بيحوّل أنيميشن UAL (محاور عظام مختلفة) لهيكل MakeHuman
function boneList(sc) { const a = []; sc.traverse(n => { if (n.isBone) a.push(n); }); return a; }
function captureRest(sc) {
  sc.updateMatrixWorld(true); const R = new Map();
  for (const b of boneList(sc)) { const q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc2 = new THREE.Vector3(); b.matrixWorld.decompose(pos, q, sc2); R.set(b, { wq: q, wp: pos, lq: b.quaternion.clone(), lp: b.position.clone(), mw: b.matrixWorld.clone() }); }
  sc.userData.rest = R; return R;
}
function parentQ(b, R) { return b.parent && R.has(b.parent) ? R.get(b.parent).wq : (() => { const q = new THREE.Quaternion(); b.parent && b.parent.matrixWorld.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q; })(); }
function retargetWorld(clip, srcScene, tgtScene) {
  const SR = srcScene.userData.rest || captureRest(srcScene), TR = tgtScene.userData.rest || captureRest(tgtScene);
  const sb = boneList(srcScene), tb = boneList(tgtScene); const S = {}; sb.forEach(b => S[b.name.toLowerCase()] = b);
  const qi = {}; let pi = null, times = null;
  for (const t of clip.tracks) { const d = t.name.lastIndexOf('.'), n = t.name.slice(0, d).toLowerCase(), pr = t.name.slice(d + 1);
    if (pr === 'quaternion') { qi[n] = t.createInterpolant(); if (!times || t.times.length > times.length) times = t.times; } else if (pr === 'position' && n === 'pelvis') pi = t.createInterpolant(); }
  if (!times) return null;
  const tgtPel = tb.find(b => b.name === 'pelvis'), srcPel = S['pelvis'];
  const kH = tgtPel && srcPel ? TR.get(tgtPel).wp.y / Math.max(1e-3, SR.get(srcPel).wp.y) : 1;
  const out = {}; tb.forEach(b => out[b.name] = []); const posOut = [];
  // تصحيح وضع الراحة: أدّي عظام الدراع والرجل نفس اتجاه وضع الراحة في المصدر (T-pose)
  const fixQ = new Map(); const TBn = {}; tb.forEach(b => TBn[b.name] = b);
  const dirOf = (R, a, b2) => R.get(b2).wp.clone().sub(R.get(a).wp).normalize();
  for (const sd of ['l', 'r']) for (const [a, c, re] of [['upperarm', 'lowerarm', /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/], ['thigh', 'calf', /^(thigh|calf|foot|ball)/]]) {
    const ta = TBn[a + '_' + sd], tc = TBn[c + '_' + sd], sa = S[a + '_' + sd], sc2 = S[c + '_' + sd]; if (!ta || !tc || !sa || !sc2) continue;
    const q = new THREE.Quaternion().setFromUnitVectors(dirOf(TR, ta, tc), dirOf(SR, sa, sc2));
    fixQ.set(ta, q);
  }
  const tmp = new THREE.Quaternion(), inv = new THREE.Quaternion();
  for (let f = 0; f < times.length; f++) {
    const t = times[f]; const SW = new Map(), TW = new Map(), LS = new Map();
    for (const b of sb) { const it = qi[b.name.toLowerCase()]; const lq = it ? new THREE.Quaternion().fromArray(it.evaluate(t)) : SR.get(b).lq; LS.set(b, lq); const pw = SW.get(b.parent); SW.set(b, (pw ? pw.clone() : parentQ(b, SR)).multiply(lq)); }
    for (const b of tb) {
      const s = S[b.name.toLowerCase()]; const pw = TW.get(b.parent) || parentQ(b, TR); let wq;
      let lq; if (s) { lq = TR.get(b).lq.clone().multiply(inv.copy(SR.get(s).lq).invert().multiply(LS.get(s))); } else lq = TR.get(b).lq.clone();
      wq = pw.clone().multiply(lq);
      TW.set(b, wq); out[b.name].push(lq.x, lq.y, lq.z, lq.w);
    }
    if (pi && tgtPel && srcPel) {
      const lp = new THREE.Vector3().fromArray(pi.evaluate(t)); const wpS = lp.applyMatrix4(SR.has(srcPel.parent) ? SR.get(srcPel.parent).mw : srcPel.parent.matrixWorld);
      const d = wpS.sub(SR.get(srcPel).wp).multiplyScalar(kH); const wpT = TR.get(tgtPel).wp.clone().add(d);
      const l = wpT.applyMatrix4(new THREE.Matrix4().copy(TR.has(tgtPel.parent) ? TR.get(tgtPel.parent).mw : tgtPel.parent.matrixWorld).invert()); posOut.push(l.x, l.y, l.z);
    }
  }
  const tracks = []; const ts = Array.from(times);
  for (const b of tb) { if (!S[b.name.toLowerCase()] && b.name !== 'pelvis') continue; tracks.push(new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', ts, out[b.name])); }
  if (posOut.length) tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', ts, posOut));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const load = u => new Promise((res, rej) => loader.load(u, res, undefined, rej));

const MANUAL = /manual=1/.test(location.search);
let simMs = 0; const timers = [];
function later(fn, ms) { if (!MANUAL) return setTimeout(fn, ms); const t = { at: simMs + ms, fn }; timers.push(t); return t; }
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf2cd96);
scene.fog = new THREE.Fog(0xe9c79b, 22, 95);
const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
scene.add(new THREE.HemisphereLight(0xbfd6ea, 0x9a7a50, 0.55));
const sun = new THREE.DirectionalLight(0xffe6bd, 3.1);
sun.position.set(-9, 13, 7); sun.castShadow = true;
sun.shadow.mapSize.set(3072, 3072);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035;
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 70 });
scene.add(sun);

const tl = new THREE.TextureLoader();
const dif = tl.load('assets/ground/sand_diff.webp'); dif.colorSpace = THREE.SRGBColorSpace;
const nor = tl.load('assets/ground/sand_nor.webp');
for (const t of [dif, nor]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14); }
// ---- تضاريس خفيفة: كثبان رملية هادية، مسطحة حوالين ساحة اللعب ----
function terrainH(x, z) {
  const d = Math.hypot(x, z);
  const f = Math.min(1, Math.max(0, (d - 8.5) / 14));
  if (f <= 0) return 0;
  return f * (Math.sin(x * 0.075 + 1.3) * Math.cos(z * 0.09 - 0.6) * 1.05
            + Math.sin(x * 0.17) * Math.cos(z * 0.15) * 0.45
            + Math.sin(x * 0.40 + 2.1) * Math.sin(z * 0.36) * 0.13);
}
const gGeo = new THREE.PlaneGeometry(130, 130, 108, 108);
gGeo.rotateX(-Math.PI / 2);
{ const p = gGeo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, terrainH(p.getX(i), p.getZ(i)));
  gGeo.computeVertexNormals(); }
const ground = new THREE.Mesh(gGeo,
  new THREE.MeshStandardMaterial({ map: dif, normalMap: nor, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.95, metalness: 0 }));
ground.receiveShadow = true; scene.add(ground);

// ---- سماء متدرّجة ----
const R = (a, b) => a + Math.random() * (b - a);
(function skyDome() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.0, '#3f7fb5'); g.addColorStop(0.35, '#7fa9c4');
  g.addColorStop(0.62, '#cfc0a0'); g.addColorStop(0.80, '#eec99a'); g.addColorStop(1.0, '#f3d3a4');
  x.fillStyle = g; x.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(110, 24, 16),
    new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false }));
  scene.add(sky);
})();

// ---- ديكور المشهد: نخل، صخور، حطام، مقبرة، عشب ----
const decorLib = {}, decorDone = { v: false };
function dryMat(m) {
  if (!m) return m;
  const c = m.color;
  if (!c) return m;
  // أي خامة خضرا في الديكور تتحول للون صحراوي جاف
  if (c.g > c.r * 1.12 && c.g > c.b * 1.12) {
    const mm = m.clone(); mm.color = new THREE.Color(0xa89258); mm.map = null; mm.needsUpdate = true; return mm;
  }
  return m;
}
function placeDecor(obj, x, z, sc, ry, y) {
  const g = new THREE.Group(); g.add(obj);
  obj.traverse(q => {
    if (!q.isMesh) return;
    if (Array.isArray(q.material)) q.material = q.material.map(dryMat); else q.material = dryMat(q.material);
  });
  g.position.set(x, y || 0, z); g.scale.setScalar(sc); g.rotation.y = ry;
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; if (o.material) { o.material.envMapIntensity = 0.4; } } });
  scene.add(g); return g;
}
async function decorate() {
  const names = ['palm', 'palm_a', 'palm_b', 'rock', 'boulder', 'dead_tree', 'skull', 'bones', 'scrub', 'grass_tuft'];
  await Promise.all(names.map(async n => { try { decorLib[n] = (await load('assets/models/' + n + '.glb')).scene; } catch (e) { } }));
  const clone = n => { const s = decorLib[n]; return s ? s.clone(true) : null; };
  // نخ على الأطراف
  const palms = ['palm', 'palm_a', 'palm_b'];
  for (let i = 0; i < 16; i++) {
    const o = clone(palms[i % 3]); if (!o) continue;
    const a = (i / 16) * Math.PI * 2 + R(-0.18, 0.18), r = R(13, 34);
    const px = Math.sin(a) * r, pz = Math.cos(a) * r;
    placeDecor(o, px, pz, R(0.85, 1.25), R(0, 6.28), terrainH(px, pz) - 0.05);
  }
  // صخور
  for (let i = 0; i < 22; i++) {
    const o = clone(i % 3 === 0 ? 'boulder' : 'rock'); if (!o) continue;
    const a = R(0, 6.28), r = R(6.5, 40);
    const px = Math.sin(a) * r, pz = Math.cos(a) * r;
    placeDecor(o, px, pz, R(0.5, 1.6), R(0, 6.28), terrainH(px, pz) + R(-0.08, -0.02));
  }
  // شجر ميت + مقبرة على جهة واحدة
  for (let i = 0; i < 7; i++) {
    const o = clone('dead_tree'); if (!o) continue;
    const a = 2.2 + R(-0.7, 0.7), r = R(9, 26);
    const px = Math.sin(a) * r, pz = Math.cos(a) * r;
    placeDecor(o, px, pz, R(0.7, 1.1), R(0, 6.28), terrainH(px, pz) - 0.06);
  }
  for (let i = 0; i < 9; i++) {
    const o = clone(i % 2 ? 'skull' : 'bones'); if (!o) continue;
    const a = 2.2 + R(-0.8, 0.8), r = R(5.5, 18);
    const px = Math.sin(a) * r, pz = Math.cos(a) * r;
    placeDecor(o, px, pz, R(0.5, 1.0), R(0, 6.28), terrainH(px, pz) + 0.01);
  }
  // عشب وشجيرات صغيرة
  for (let i = 0; i < 26; i++) {
    const o = clone(i % 3 === 0 ? 'scrub' : 'grass_tuft'); if (!o) continue;
    const a = R(0, 6.28), r = R(4.5, 32);
    const px = Math.sin(a) * r, pz = Math.cos(a) * r;
    o.traverse(q => { if (q.isMesh && q.material) { const mm = q.material.clone(); mm.color = new THREE.Color(0xa89258); mm.map = null; mm.needsUpdate = true; q.material = mm; } });
    placeDecor(o, px, pz, R(0.28, 0.6), R(0, 6.28), terrainH(px, pz) - 0.02);
  }
  // طريق ترابي
  const pGeo = new THREE.PlaneGeometry(2.6, 78, 6, 90);
  pGeo.rotateX(-Math.PI / 2); pGeo.rotateY(0.9);
  { const p = pGeo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, terrainH(p.getX(i), p.getZ(i)) + 0.04);
    pGeo.computeVertexNormals(); }
  // حواف ناعمة للطريق (alphaMap بيقرا القناة الخضراء: تدرّج رمادي)
  const ac = document.createElement('canvas'); ac.width = 64; ac.height = 256;
  const ax = ac.getContext('2d'); const img = ax.createImageData(64, 256);
  for (let yy = 0; yy < 256; yy++) {
    const fy = Math.min(1, Math.min(yy, 255 - yy) / 26);
    for (let xx = 0; xx < 64; xx++) {
      const fx = Math.min(1, Math.min(xx, 63 - xx) / 18);
      const v = Math.round(255 * fx * fy);
      const o = (yy * 64 + xx) * 4; img.data[o] = v; img.data[o + 1] = v; img.data[o + 2] = v; img.data[o + 3] = 255;
    }
  }
  ax.putImageData(img, 0, 0);
  const at = new THREE.CanvasTexture(ac);
  const pmat = new THREE.MeshStandardMaterial({ map: dif.clone(), color: 0xb2966f, roughness: 1, transparent: true, opacity: 0.32, depthWrite: false, alphaMap: at });
  pmat.map.repeat.set(0.9, 22); pmat.map.needsUpdate = true;
  pmat.polygonOffset = true; pmat.polygonOffsetFactor = -2;
  const pt = new THREE.Mesh(pGeo, pmat);
  pt.receiveShadow = true; pt.renderOrder = 1;
  scene.add(pt);
  decorDone.v = true;
}
decorate();

// ---- غبار في الهوا ----
let motes = null;
function makeMotes() {
  const N = 160, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { pos[i * 3] = R(-18, 18); pos[i * 3 + 1] = R(0.1, 5.5); pos[i * 3 + 2] = R(-18, 18); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  motes = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.07, map: softTex, transparent: true, opacity: 0.45, depthWrite: false, sizeAttenuation: true, color: 0xffeccd }));
  scene.add(motes);
}



FX.init(scene, cam);
// ---------------------------------------------------------------- مؤثرات (جزيئات دائرية ناعمة)
const softTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
makeMotes();
const parts = [], tasks = [];
const POOL = [];
function sprite(additive) {
  const m = new THREE.SpriteMaterial({ map: softTex, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
  const s = new THREE.Sprite(m); s.visible = false; scene.add(s); return s;
}
for (let i = 0; i < 160; i++) POOL.push({ s: sprite(true), live: false });
function puff(pos, vel, life, size, color, grow = 1, drag = 1.5, g = 0) {
  const p = POOL.find(q => !q.live); if (!p) return;
  p.live = true; p.t = 0; p.life = life; p.size = size; p.grow = grow; p.drag = drag; p.g = g;
  p.v = new THREE.Vector3(vel.x, vel.y, vel.z);
  p.s.position.set(pos.x, pos.y, pos.z); p.s.material.color.set(color); p.s.visible = true;
  p.s.scale.setScalar(size);
}
function task(dur, fn, done) { tasks.push({ t: 0, dur, fn, done }); }
function vfxUpdate(dt) {
  for (const p of POOL) if (p.live) {
    p.t += dt; const u = p.t / p.life;
    if (u >= 1) { p.live = false; p.s.visible = false; continue; }
    p.v.multiplyScalar(Math.max(0, 1 - p.drag * dt)); p.v.y -= p.g * dt;
    p.s.position.addScaledVector(p.v, dt);
    p.s.scale.setScalar(p.size * (1 + (p.grow - 1) * u));
    p.s.material.opacity = (1 - u) * (1 - u);
  }
  for (let i = tasks.length - 1; i >= 0; i--) {
    const k = tasks[i]; k.t += dt; const u = Math.min(1, k.t / k.dur);
    k.fn(u, dt);
    if (u >= 1) { if (k.done) k.done(); tasks.splice(i, 1); }
  }
}
let shake = 0;
const rnd = (a, b) => a + Math.random() * (b - a);

// ================================================================ الأبطال الثمانية
const M = (color, rough = 0.9, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
const GLOW = (color) => M(color, 0.4, 0, { emissive: color, emissiveIntensity: 1.2 });
// ---- خامات بالكود (قماش، جلد، معدن) + بيئة انعكاس بسيطة للمعادن ----
function canvasTex(w, h, draw, rep = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 4; return t;
}
let _weave = null, _leather = null;
function weaveTex() {
  return _weave || (_weave = canvasTex(128, 128, (x, w, h) => {
    x.fillStyle = '#d8d8d8'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 4) for (let j = 0; j < h; j += 4) { const v = ((i + j) / 4) % 2 ? 190 : 235; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(i, j, 4, 2); x.fillStyle = `rgb(${v - 25},${v - 25},${v - 25})`; x.fillRect(i, j + 2, 4, 2); }
    for (let k = 0; k < 300; k++) { x.fillStyle = 'rgba(0,0,0,0.05)'; x.fillRect(Math.random() * w, Math.random() * h, 2, 1); }
  }));
}
function leatherTex() {
  return _leather || (_leather = canvasTex(128, 128, (x, w, h) => {
    x.fillStyle = '#c8c8c8'; x.fillRect(0, 0, w, h);
    for (let k = 0; k < 900; k++) { const v = 150 + Math.random() * 90; x.fillStyle = `rgba(${v},${v},${v},0.5)`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 0, 6.3); x.fill(); }
  }));
}
let _env = null;
function envTex() {
  if (_env) return _env;
  const sc = new THREE.Scene();
  const g = new THREE.SphereGeometry(20, 24, 16), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const y = g.attributes.position.getY(i) / 20; const t = (y + 1) / 2; const c = new THREE.Color().setHSL(0.09, 0.45, 0.25 + 0.6 * t * t); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  sc.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  for (const [x, y, z, s] of [[8, 10, 6, 5], [-10, 6, -4, 3], [0, 14, -8, 4]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.4, s), new THREE.MeshBasicMaterial({ color: 0xfff4dc })); m.position.set(x, y, z); sc.add(m); }
  const pm = new THREE.PMREMGenerator(renderer); _env = pm.fromScene(sc, 0.02).texture; return _env;
}
const METAL = (c, r = 0.25, m = 1) => M(c, r, m, { envMap: envTex(), envMapIntensity: 1.3 });

// نوع الجسم + تفاصيل اللبس + السلاح + المهارات (النص من ورقة التصميم، الباقي مقترح مننا)
const HEROES = [
  { id: 'sayyaf', name: 'السياف', role: 'ضرر قريب سريع', body: 'male', model: 'hero_ual', flip: false, tint: 'none',
    look: { tunic: 0x2b3f63, pants: 0xe2d6b8, boots: 0x3a2616, sash: 0xb3262e, wrap: 0xb3262e, hem: 0.33, sleeves: true, head: 'band', cloth: true },
    gear: ['sword'],
    skills: [
      { n: 'ضربة خاطفة', d: 'ضربة سريعة. كل ضربة بتزوّد سرعة السياف شوية.', clip: 'Sword_Regular_B', fx: 'quick', c: 0x9fd8ff },
      { n: 'سلسلة النصل', d: 'تلات ضربات ورا بعض، وكل ضربة أسرع وأقوى من اللي قبلها.', clip: 'Sword_Regular_Combo', fx: 'chain', c: 0xffd27a, sig: true },
      { n: 'اندفاع البرق', d: 'يخترق صف الأعداء بسرعة ويضرب كل واحد فيهم.', clip: 'Sword_Dash', fx: 'dashthru', c: 0x8fe0ff },
      { n: 'دوامة السيوف', d: 'يلف حوالين نفسه ويضرب كل اللي قريب.', clip: 'Sword_Heavy_Combo', fx: 'whirl', c: 0xffb347 },
      { n: 'رقصة النصل', d: 'حالة على نفسه: سرعة حركة وهجوم أعلى لمدة قصيرة.', clip: 'Interact', fx: 'haste', c: 0x7affc8, buff: true },
      { n: 'جرح عميق', d: 'ضربة تنزّف العدو وتضعّف دفاعه.', clip: 'Sword_Regular_C', fx: 'bleed', c: 0xff4a4a, debuff: true },
    ] },
];

// ---- لبس بقطع مقصوصة من شبكة الجسم ومربوطة على نفس الهيكل ----
function dressUp(root, L) {
  let body = null, best = 0;
  root.traverse(o => { if (o.isSkinnedMesh && o.geometry.attributes.position.count > best) { best = o.geometry.attributes.position.count; body = o; } });
  if (!body) return;
  const g = body.geometry, pos = g.attributes.position, nor = g.attributes.normal;
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, bones = body.skeleton.bones;
  const n = pos.count;
  let y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < n; i++) { const y = pos.getY(i); if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const H = y1 - y0;
  const cat = new Array(n), hh = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    hh[i] = (pos.getY(i) - y0) / H;
    let bi = 0, bw = -1;
    const w = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)], ix = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)];
    for (let j = 0; j < 4; j++) if (w[j] > bw) { bw = w[j]; bi = ix[j]; }
    cat[i] = (bones[bi] ? bones[bi].name : '').toLowerCase();
  }
  const is = (i, re) => re.test(cat[i]);
  const hem = L.hem;
  const P = {
    tunic: i => (is(i, /spine|clavicle/) && hh[i] > 0.5) || (L.sleeves && is(i, /upperarm/)) || (is(i, /pelvis|thigh|calf|foot/) && hh[i] > hem && hh[i] > 0.04 && hem < 0.25 ? hh[i] > hem : (is(i, /pelvis|thigh|calf/) && hh[i] > hem)),
    pants: i => hem > 0.18 && is(i, /pelvis|thigh|calf/) && hh[i] <= hem && hh[i] > 0.15,
    boots: i => is(i, /calf|foot|ball/) && hh[i] <= 0.15,
    sash: i => is(i, /pelvis|spine_01/) && hh[i] > 0.505 && hh[i] < 0.565,
  };
  if (L.head === 'turban') P.wrap = i => is(i, /^head/) && hh[i] > 0.915;
  if (L.head === 'band') P.wrap = i => is(i, /^head/) && hh[i] > 0.935 && hh[i] < 0.965;
  if (L.head === 'hood') P.wrap = i => (is(i, /^head/) && hh[i] > 0.90) || (is(i, /neck/) && hh[i] > 0.86);
  const mats = { tunic: M(L.tunic, 1), pants: M(L.pants, 1), boots: M(L.boots, 0.8), sash: M(L.sash, 0.9), wrap: M(L.wrap, 0.95) };
  if (L.cloth) { const wv = weaveTex(); for (const k of ['tunic', 'pants', 'sash', 'wrap']) { mats[k].map = wv; } const lt = leatherTex(); mats.boots.map = lt; }
  const infl = { tunic: 0.011, pants: 0.0075, boots: 0.010, sash: 0.016, wrap: L.head === 'hood' ? 0.03 : 0.022 };
  const uvA = g.attributes.uv;
  const idx = g.index ? g.index.array : null;
  const tris = idx ? idx.length / 3 : n / 3;
  for (const key of Object.keys(P)) {
    const f = P[key];
    const A = [], Nn = [], SI = [], SW = [], UV = [];
    for (let t = 0; t < tris; t++) {
      const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      if (!(f(a) && f(b) && f(c))) continue;
      for (const v of [a, b, c]) {
        const e = infl[key] * H;
        A.push(pos.getX(v) + nor.getX(v) * e, pos.getY(v) + nor.getY(v) * e, pos.getZ(v) + nor.getZ(v) * e);
        Nn.push(nor.getX(v), nor.getY(v), nor.getZ(v)); if (uvA) UV.push(uvA.getX(v) * 28, uvA.getY(v) * 28);
        SI.push(si.getX(v), si.getY(v), si.getZ(v), si.getW(v));
        SW.push(sw.getX(v), sw.getY(v), sw.getZ(v), sw.getW(v));
      }
    }
    if (!A.length) continue;
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.Float32BufferAttribute(A, 3));
    ng.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    if (UV.length) ng.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    ng.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    ng.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    const m = new THREE.SkinnedMesh(ng, mats[key]);
    m.bind(body.skeleton, body.bindMatrix);
    m.castShadow = true; m.frustumCulled = false;
    body.parent.add(m);
  }
}


// ---- راس من UBC تحت الهود (الرانجر ملوش راس) + تغيير لون اللبس بشيدر ----
function cutGeometry(mesh, pred) {
  const g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const bones = mesh.skeleton.bones, idx = g.index ? g.index.array : null, tris = idx ? idx.length / 3 : pos.count / 3;
  const dom = i => { let bi = 0, bw = -1; const w = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)], ix = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)]; for (let j = 0; j < 4; j++) if (w[j] > bw) { bw = w[j]; bi = ix[j]; } return (bones[bi] ? bones[bi].name : '').toLowerCase(); };
  const A = [], N = [], U = [], SI = [], SW = [];
  for (let t = 0; t < tris; t++) {
    const v3 = [0, 1, 2].map(k => idx ? idx[t * 3 + k] : t * 3 + k);
    if (!v3.every(v => pred(dom(v)))) continue;
    for (const v of v3) { A.push(pos.getX(v), pos.getY(v), pos.getZ(v)); N.push(nor.getX(v), nor.getY(v), nor.getZ(v)); if (uv) U.push(uv.getX(v), uv.getY(v)); SI.push(si.getX(v), si.getY(v), si.getZ(v), si.getW(v)); SW.push(sw.getX(v), sw.getY(v), sw.getZ(v), sw.getW(v)); }
  }
  if (!A.length) return null;
  const ng = new THREE.BufferGeometry();
  ng.setAttribute('position', new THREE.Float32BufferAttribute(A, 3)); ng.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  if (U.length) ng.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  ng.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); ng.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  return ng;
}
// الراس: بنحمّل جسم UBC بهيكله هو، ونقص منه الراس بس، ونخلي عظامه تنسخ حركة عظام الرانجر كل فريم
let headRig = null;
function addHead(root, ubc) {
  const sc = ubc.scene; let bodyMesh = null;
  sc.traverse(o => { if (o.isSkinnedMesh) { if (/SuperHero|Sphere/i.test(o.name)) bodyMesh = o; } });
  sc.traverse(o => { if (!o.isMesh) return; o.frustumCulled = false; o.castShadow = true; });
  if (bodyMesh) { const ng = cutGeometry(bodyMesh, n => /^head$|neck/.test(n)); if (ng) bodyMesh.geometry = ng; else bodyMesh.visible = false; if (bodyMesh.material) { bodyMesh.material = bodyMesh.material.clone(); bodyMesh.material.vertexColors = false; } }
  const pairs = []; const rb = {}; root.traverse(o => { if (o.isBone) rb[o.name] = o; });
  sc.traverse(o => { if (o.isBone && rb[o.name]) pairs.push([o, rb[o.name]]); });
  headRig = { scene: sc, pairs };
}
function syncHead() { if (!headRig) return; for (const [u, r] of headRig.pairs) { u.position.copy(r.position); u.quaternion.copy(r.quaternion); u.scale.copy(r.scale); } for (const ex of Object.values(extras)) for (const [u, r] of ex.pairs) { u.position.copy(r.position); u.quaternion.copy(r.quaternion); u.scale.copy(r.scale); } }
// شعر/حواجب/دقن (Quaternius UBC): نفس هيكل الراس، بنربط عظامها بعظام الرانجر
let extras = {};
async function setExtra(slot, file) {
  if (extras[slot]) { extras[slot].scene.parent && extras[slot].scene.parent.remove(extras[slot].scene); delete extras[slot]; }
  if (!file || !heroRoot) return;
  const g = await load('assets/models/' + file + '.glb'); const sc = g.scene;
  sc.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; if (o.material) { o.material = o.material.clone(); o.material.vertexColors = false; if (slot === 'hair' && o.material.color) o.material.color.set(new URLSearchParams(location.search).get('haircol') || '#4a3626'); } } });
  const rb = {}; model.traverse(o => { if (o.isBone) rb[o.name] = o; });
  const pairs = []; sc.traverse(o => { if (o.isBone && rb[o.name]) pairs.push([o, rb[o.name]]); });
  sc.position.copy(model.position); sc.scale.copy(model.scale); sc.rotation.copy(model.rotation);
  heroRoot.add(sc); extras[slot] = { scene: sc, pairs };
}
function setHood(on) { model.traverse(o => { if (/Hood/.test(o.name)) o.visible = on; }); }

function tintOutfit(root, mode) {
  root.traverse(o => { if (!o.isMesh || !o.material) return; const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const mt of ms) { if (!/Ranger/i.test(mt.name || '')) continue;
      mt.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  { vec3 c = diffuseColor.rgb; if (c.g > c.r * 1.08 && c.g > c.b * 1.12) { float k = c.g; diffuseColor.rgb = mode_tint(k); } }'.replace('mode_tint(k)', mode === 'indigo' ? 'vec3(k * 0.30, k * 0.42, k * 1.05)' : 'c')); };
      mt.customProgramCacheKey = () => 'tint_' + mode; mt.needsUpdate = true; } });
}

// ---- قطع مربوطة على العظام (مصنوعة بالكود، مقاس بالمتر) ----
function attach(boneName, obj, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const b = model.getObjectByName(boneName); if (!b) return null;
  const ws = new THREE.Vector3(); b.getWorldScale(ws);
  const h = new THREE.Group(); h.scale.setScalar(1 / ws.x);
  h.position.set(pos[0] / ws.x, pos[1] / ws.x, pos[2] / ws.x);
  h.rotation.set(rot[0], rot[1], rot[2]);
  h.add(obj); b.add(h);
  obj.traverse(o => { if (o.isMesh) o.castShadow = false; });
  return h;
}
let collarGroup = null;
function buildCollar() {
  if (new URLSearchParams(location.search).get('collar') === '0') return;
  const m = new THREE.MeshStandardMaterial({ color: 0x1b232c, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide });
  const geo = new THREE.CylinderGeometry(0.049, 0.064, 0.052, 20, 1, true);
  const mesh = new THREE.Mesh(geo, m);
  collarGroup = attach('neck_01', mesh, [0, 0.026, 0], [0, 0, 0]);
  if (collarGroup) collarGroup.userData.inner = mesh;
}
const cyl = (r, h, mat, seg = 12) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
function blade(len, w, mat) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(w, 0); s.quadraticCurveTo(w * 1.6, len * 0.6, w * 3.2, len); s.lineTo(w * 2.0, len + 0.03); s.quadraticCurveTo(0, len * 0.65, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false }); g.translate(-w * 0.5, 0, -0.006);
  return new THREE.Mesh(g, mat);
}
const GOLD = () => M(0xc9a043, 0.4, 0.8), STEEL = () => M(0xcfd6dc, 0.28, 0.9), WOOD = () => M(0x4a2f1b, 0.9);
function buildGear(spec) {
  const [name, arg] = spec.split(':');
  const col = arg ? parseInt(arg, 16) : 0xc9a043;
  if (name === 'sword') { buildSword(); return; }
  if (name === 'scabbard') { buildScabbard(); return; }
  if (name === 'cape') { buildCape(); return; }
  if (name === 'pauldrons') {
    for (const s of ['l', 'r']) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), M(col, 0.45, 0.7)); m.scale.set(1.1, 0.8, 1.1);
      attach('upperarm_' + s, m, [0, 0.0, 0], [0, 0, 0]);
    }
  } else if (name === 'mace') {
    const g = new THREE.Group(); const h = cyl(0.02, 0.5, WOOD()); h.position.y = 0.2; const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), M(0x6a6a70, 0.4, 0.8)); head.position.y = 0.48;
    g.add(h, head); for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.06, 6), STEEL()); const a = i / 6 * Math.PI * 2; sp.position.set(Math.cos(a) * 0.075, 0.48, Math.sin(a) * 0.075); sp.rotation.z = -Math.cos(a) * 1.4; sp.rotation.x = Math.sin(a) * 1.4; g.add(sp); }
    attach('hand_r', g, [0, 0, 0]);
  } else if (name === 'shield') {
    const g = new THREE.Group(); const d = cyl(0.27, 0.035, M(col, 0.5, 0.6), 24); d.rotation.x = Math.PI / 2;
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), STEEL()); boss.position.z = 0.03;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.02, 8, 28), STEEL());
    g.add(d, boss, rim); attach('lowerarm_l', g, [0, 0.12, 0.12], [0, Math.PI / 2, 0]);
  } else if (name === 'dagger' || name === 'dagger2') {
    for (const s of (name === 'dagger2' ? ['r', 'l'] : ['r'])) {
      const g = new THREE.Group(); const b = blade(0.3, 0.025, STEEL()); b.position.y = 0.1;
      const gr = cyl(0.016, 0.1, WOOD()); gr.position.y = 0.04; const cg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.018, 0.03), GOLD()); cg.position.y = 0.1;
      g.add(b, gr, cg); attach('hand_' + s, g, [0, 0, 0]);
    }
  } else if (name === 'bow') {
    const g = new THREE.Group();
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.018, 8, 28, Math.PI * 0.8), WOOD()); arc.rotation.z = Math.PI / 2 - Math.PI * 0.4; arc.position.x = -0.38;
    const str = cyl(0.004, 0.62, M(0xe6dcc0)); str.position.x = 0;
    g.add(arc, str); g.rotation.x = Math.PI / 2; attach('hand_l', g, [0, 0, 0]);
  } else if (name === 'staff') {
    const g = new THREE.Group(); const sh = cyl(0.022, 1.7, WOOD()); sh.position.y = 0.25;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), GLOW(col)); orb.position.y = 1.15; orb.name = 'orb';
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 6, 16), GOLD()); ring.position.y = 1.05; ring.rotation.x = Math.PI / 2;
    g.add(sh, orb, ring); attach('hand_r', g, [0, 0, 0]);
  } else if (name === 'quiver') {
    const g = new THREE.Group(); const q = cyl(0.06, 0.45, M(0x5a3a22, 0.9)); const f = cyl(0.045, 0.1, M(0xe6dcc0)); f.position.y = 0.26;
    g.add(q, f); attach('spine_03', g, [0, 0.0, -0.15], [0.25, 0, 0.2]);
  } else if (name === 'drum') {
    const g = new THREE.Group(); const d = cyl(0.17, 0.2, M(0x8a3a22, 0.8)); const top = cyl(0.175, 0.012, M(0xe6dcc0, 0.9)); top.position.y = 0.105;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 6, 20), GOLD()); rim.rotation.x = Math.PI / 2; rim.position.y = 0.1;
    g.add(d, top, rim); attach('pelvis', g, [0, 0.0, 0.24], [Math.PI / 2 - 0.4, 0, 0]);
    for (const s of ['l', 'r']) { const st = cyl(0.012, 0.28, WOOD()); const kn = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), WOOD()); kn.position.y = 0.14; const gg = new THREE.Group(); gg.add(st, kn); attach('hand_' + s, gg, [0, 0.0, 0]); }
  }
}

// ---------------------------------------------------------------- تحميل البطل
let mixer = null, model = null, heroRoot = null, current = null, actions = {}, libAnims = null, heroIdx = -1, ready = false;
const dummies = [];
function front(d, y = 1.1) { return { x: heroRoot.position.x, y, z: heroRoot.position.z + d }; }
function clearHero() {
  headRig = null; extras = {};
  if (window.__ualScene) { if (window.__mhChild) window.__ualScene.remove(window.__mhChild); window.__mhChild = null; window.__ualScene.traverse(o => { if (o.isSkinnedMesh) o.visible = true; }); }
  if (heroRoot) { scene.remove(heroRoot); heroRoot = null; }
  actions = {}; mixer = null; current = null;
}

// ---- إعادة ربط ميش MakeHuman بهيكل UAL (نفس الهيكل اللي الأنيميشن اتعمل عليه) ----
function rebindSkeleton(root, sk) {
  const idx = {}, lc = {}; sk.bones.forEach((b, i) => { idx[b.name] = i; lc[b.name.toLowerCase()] = i; });
  let n = 0;
  root.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const remap = o.skeleton.bones.map(b => {
      let k = idx[b.name] !== undefined ? idx[b.name] : lc[b.name.toLowerCase()];
      if (k === undefined) { let p = b.parent; while (p && k === undefined) { k = idx[p.name] !== undefined ? idx[p.name] : lc[p.name.toLowerCase()]; p = p.parent; } }
      return k === undefined ? -1 : k;
    });
    const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    window.__rebind = window.__rebind || [];
    window.__rebind.push({ mesh: o.name, unmatched: o.skeleton.bones.map((b, i) => remap[i] < 0 ? b.name : null).filter(Boolean).slice(0, 25),
      boneNames: o.skeleton.bones.map((b, i) => b.name + '>' + remap[i]).filter(x => /hand|arm|finger|thumb/i.test(x)).slice(0, 40) });
    const nsi = new Uint16Array(si.count * 4);
    for (let v = 0; v < si.count; v++) {
      let tot = 0; const w = [0, 0, 0, 0];
      for (let c = 0; c < 4; c++) {
        const j = si.getComponent(v, c), wv = sw.getComponent(v, c), nj = remap[j];
        if (nj >= 0 && wv > 0) { nsi[v * 4 + c] = nj; w[c] = wv; tot += wv; } else { nsi[v * 4 + c] = 0; w[c] = 0; }
      }
      if (tot > 0) for (let c = 0; c < 4; c++) sw.setComponent(v, c, w[c] / tot); else { window.__zero = (window.__zero || 0) + 1; }
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(nsi, 4)); sw.needsUpdate = true;
    o.skeleton = sk; n++;
  });
  return n;
}
const IDLE_CLIP = 'Idle_No_Loop';
function poseForCull(clip, t) {
  for (const k in actions) { const a = actions[k]; if (a) { a.stop(); a.enabled = false; } }
  const a = actions[clip];
  if (a) { a.reset(); a.enabled = true; a.setEffectiveWeight(1); a.play(); a.time = t; }
  if (mixer) mixer.update(0);
  model.updateMatrixWorld(true);
}
function buildArmSleeves() {
  // كم طويل من قماش التونيك بيغطي الكتف للمعصم — بيغطي جلد الدراع المشوّه
  const cloth = M(0x3f3d33, 0.95); cloth.map = weaveTex();
  for (const side of ['l', 'r']) {
    const up = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.052, 0.38, 18, 1, false), cloth);
    up.position.y = 0.13; attach('upperarm_' + side, up, [0, 0, 0], [0, 0, 0]);
    const lo = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.043, 0.32, 16, 1, false), cloth);
    lo.position.y = 0.125; attach('lowerarm_' + side, lo, [0, 0, 0], [0, 0, 0]);
    const elb = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 10), cloth);
    attach('lowerarm_' + side, elb, [0, 0, 0], [0, 0, 0]);

  }
}
function rebuildArmWeights(mh, sk) {
  const body = mh.getObjectByName('Human');
  if (!body || !sk) return 0;
  const g = body.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const V = body.position.constructor;
  const names = ['clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r'];
  const armIdx = new Set(), segs = [];
  sk.bones.forEach((b, i) => { if (names.indexOf(b.name) >= 0) armIdx.add(i); });
  if (armIdx.size < 4) return 0;
  sk.bones.forEach((b, i) => {
    if (!armIdx.has(i)) return;
    const a = new V(), t2 = new V();
    b.getWorldPosition(a);
    const ch = b.children.find(c => c.isBone);
    if (ch) ch.getWorldPosition(t2); else t2.copy(a).add(new V(0, -0.08, 0));
    segs.push({ i, a: a.clone(), b2: t2.clone() });
  });
  const dist = (p, s2) => {
    const ab = new V().subVectors(s2.b2, s2.a), ap = new V().subVectors(p, s2.a);
    const tt = Math.max(0, Math.min(1, ap.dot(ab) / Math.max(1e-9, ab.lengthSq())));
    return ap.sub(ab.multiplyScalar(tt)).length();
  };
  const p = new V();
  let n = 0;
  for (let v = 0; v < pos.count; v++) {
    let armW = 0;
    for (let k = 0; k < 4; k++) { const bi = si.getComponent(v, k), w = sw.getComponent(v, k); if (w > 0 && armIdx.has(bi)) armW += w; }
    if (armW < 0.5) continue;
    p.fromBufferAttribute(pos, v).applyMatrix4(body.matrixWorld);
    const ds = segs.map(s2 => ({ i: s2.i, d: dist(p, s2) })).sort((x, y) => x.d - y.d).slice(0, 2);
    const w0 = 1 / Math.pow(ds[0].d + 0.01, 2), w1 = 1 / Math.pow(ds[1].d + 0.01, 2), sum = w0 + w1;
    for (let k = 0; k < 4; k++) { si.setComponent(v, k, 0); sw.setComponent(v, k, 0); }
    si.setComponent(v, 0, ds[0].i); sw.setComponent(v, 0, w0 / sum);
    si.setComponent(v, 1, ds[1].i); sw.setComponent(v, 1, w1 / sum);
    n++;
  }
  sw.needsUpdate = true; si.needsUpdate = true;
  window.__armRebuilt = n;
  return n;
}
function snapArmWeights(mh) {
  const body = mh.getObjectByName('Human');
  if (!body || !body.geometry) return 0;
  const g = body.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  let n = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), ax = Math.abs(pos.getX(i));
    if (y < 0.80 || ax < 0.09) continue;
    let bw = -1, bi = 0;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
    for (let k = 0; k < 4; k++) { si.setComponent(i, k, k === 0 ? bi : 0); sw.setComponent(i, k, k === 0 ? 1 : 0); }
    n++;
  }
  sw.needsUpdate = true; si.needsUpdate = true;
  window.__snapped = n;
  return n;
}
function cullArmSkin(mh, sk) {
  // الدراع بقى مغطى بالكم، فجلد الدراع المشوّه بيتشال خالص
  const armIdx = new Set();
  sk.bones.forEach((b, i) => {
    const nm = (b.name || '').toLowerCase();
    if (/clavicle|shoulder|neck|spine|head/.test(nm)) return;
    if (/upperarm|lowerarm|hand|thumb|index|middle|ring|pinky|finger/.test(nm)) armIdx.add(i);
  });
  let culled = 0;
  mh.traverse(o => {
    if (!o.isSkinnedMesh || o.name !== 'Human') return;
    const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    if (!si || !sw || !g.index) return;
    const sa = si.array, wa = sw.array, src = g.index.array, N = g.attributes.position.count;
    const dom = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      let bw = -1, bi = -1;
      for (let k = 0; k < 4; k++) { const w = wa[i * 4 + k]; if (w > bw) { bw = w; bi = sa[i * 4 + k]; } }
      dom[i] = armIdx.has(bi) ? 1 : 0;
    }
    const out = [];
    for (let f = 0; f < src.length; f += 3) {
      const a = src[f], b = src[f + 1], c = src[f + 2];
      if (dom[a] && dom[b] && dom[c]) { culled++; continue; }
      out.push(a, b, c);
    }
    g.setIndex(out); g.index.needsUpdate = true;
  });
  return culled;
}
function cullStretched(mh, sk) {
  const bones = sk.bones, n = bones.length;
  let culled = 0;
  const POSES = [['Idle_No_Loop', 0.6], ['Sword_Regular_A', 0.35], ['Sword_Heavy_Combo', 0.7], ['Walk_Loop', 0.4]];
  mh.traverse(o => {
    if (!o.isSkinnedMesh) return;
    // المسح لميش الجسم (Human) بس. أي ميش تاني (هدوم/شعر/عيون/جير) ميتلمسش خالص.
    if (o.name !== 'Human') return;
    const TH = 1.8;
    const g = o.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    if (!si || !sw || !g.index) return;
    const sa = si.array, wa = sw.array, N = pos.count;
    const mats = bones.map(b => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, o.bindMatrix));
    const sp = new Float32Array(N * 3), v = new THREE.Vector3(), acc = new THREE.Vector3(), t = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      v.fromBufferAttribute(pos, i); acc.set(0, 0, 0); let tot = 0;
      for (let k = 0; k < 4; k++) { const w = wa[i * 4 + k], b = sa[i * 4 + k]; if (!w || b >= n) continue; t.copy(v).applyMatrix4(mats[b]); acc.addScaledVector(t, w); tot += w; }
      if (tot > 0) acc.multiplyScalar(1 / tot); else acc.copy(v);
      sp[i * 3] = acc.x; sp[i * 3 + 1] = acc.y; sp[i * 3 + 2] = acc.z;
    }
    const bp = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { t.fromBufferAttribute(pos, i).applyMatrix4(o.bindMatrix); bp[i * 3] = t.x; bp[i * 3 + 1] = t.y; bp[i * 3 + 2] = t.z; }
    const d2 = (a, b, arr) => { const dx = arr[a * 3] - arr[b * 3], dy = arr[a * 3 + 1] - arr[b * 3 + 1], dz = arr[a * 3 + 2] - arr[b * 3 + 2]; return dx * dx + dy * dy + dz * dz; };
    const src = g.index.array, badTri = new Set();
    let c = 0;
    for (const [pclip, pt] of POSES) {
    poseForCull(pclip, pt);
    const mats = bones.map(b => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, o.bindMatrix));
    const sp = new Float32Array(N * 3), v = new THREE.Vector3(), acc = new THREE.Vector3(), t = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      v.fromBufferAttribute(pos, i); acc.set(0, 0, 0); let tot = 0;
      for (let k = 0; k < 4; k++) { const w = wa[i * 4 + k], b = sa[i * 4 + k]; if (!w || b >= n) continue; t.copy(v).applyMatrix4(mats[b]); acc.addScaledVector(t, w); tot += w; }
      if (tot > 0) acc.multiplyScalar(1 / tot); else acc.copy(v);
      sp[i * 3] = acc.x; sp[i * 3 + 1] = acc.y; sp[i * 3 + 2] = acc.z;
    }
    for (let f = 0; f < src.length; f += 3) {
      const a = src[f], b = src[f + 1], d = src[f + 2];
      // منطقة الرقبة العمودية: محمية من المسح (هي الظاهرة فوق فتحة التونيك)
      const py = (pos.getY(a) + pos.getY(b) + pos.getY(d)) / 3, px = Math.abs((pos.getX(a) + pos.getX(b) + pos.getX(d)) / 3);
      const pz = Math.abs((pos.getZ(a) + pos.getZ(b) + pos.getZ(d)) / 3);
      if (py > 1.20 && py < 1.72 && px < 0.18) continue;
      if (py > 1.02 && py < 1.72 && px < 0.36 && pz < 0.30) continue;
      const es = [Math.sqrt(d2(a, b, sp)), Math.sqrt(d2(b, d, sp)), Math.sqrt(d2(d, a, sp))];
      const eb = [Math.sqrt(d2(a, b, bp)), Math.sqrt(d2(b, d, bp)), Math.sqrt(d2(d, a, bp))];
      let bad = false;
      for (let e = 0; e < 3; e++) if (es[e] > eb[e] * TH + 0.006) { bad = true; break; }
      if (!bad) {
        const heron = (x, y, z) => { const s2 = (x + y + z) / 2; const v = s2 * (s2 - x) * (s2 - y) * (s2 - z); return v > 0 ? Math.sqrt(v) : 0; };
        const as = heron(es[0], es[1], es[2]), ab = heron(eb[0], eb[1], eb[2]);
        if (ab > 1e-9 && as > ab * 2.6 + 2e-5) bad = true;
      }
      if (bad) badTri.add(f);
    }
    }
    const keep = [];
    for (let f = 0; f < src.length; f += 3) if (!badTri.has(f)) keep.push(src[f], src[f + 1], src[f + 2]);
    c = badTri.size;
    // شيل الشظايا: مكوّنات صغيرة معزولة
    let out = keep;
    if (keep.length) {
      const parent = new Map();
      const find = a => { let r = a; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(a) !== r) { const nx = parent.get(a); parent.set(a, r); a = nx; } return r; };
      const uni = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
      for (let f = 0; f < keep.length; f += 3) {
        for (let e = 0; e < 3; e++) { const v = keep[f + e]; if (!parent.has(v)) parent.set(v, v); }
        uni(keep[f], keep[f + 1]); uni(keep[f + 1], keep[f + 2]);
      }
      const cnt = new Map();
      for (let f = 0; f < keep.length; f += 3) { const r = find(keep[f]); cnt.set(r, (cnt.get(r) || 0) + 1); }
      out = [];
      for (let f = 0; f < keep.length; f += 3) if ((cnt.get(find(keep[f])) || 0) >= 14) out.push(keep[f], keep[f + 1], keep[f + 2]);
      c += (keep.length - out.length) / 3;
    }
    if (c) { g.setIndex(out); g.index.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); culled += c; }
  });
  play(IDLE_CLIP, 0);
  window.__culled = culled;
  return culled;
}
function trimCoveredTorso(mh) {
  const body = mh.getObjectByName('Human');
  if (!body || !body.geometry || !body.geometry.index) return 0;
  const g = body.geometry, pos = g.attributes.position, src = g.index.array;
  const keep = [];
  for (let f = 0; f < src.length; f += 3) {
    const a = src[f], b = src[f + 1], c = src[f + 2];
    const px = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const py = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const pz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    const neckR = Math.hypot(px, pz - 0.017);
    const covered = py > 0.70 && py < 1.62 && Math.abs(px) < 0.34 && Math.abs(pz) < 0.30 && neckR > 0.105;
    if (covered) continue;
    keep.push(a, b, c);
  }
  const cut = (src.length - keep.length) / 3;
  if (cut > 0) { g.setIndex(keep); g.index.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); }
  window.__torsoCut = cut;
  return cut;
}
function closeTunicNeck(mh) {
  const tun = mh.getObjectByName('Humanrehmanpolanski_viking_tunic');
  if (!tun || !tun.geometry || !tun.geometry.index) return 0;
  const g = tun.geometry, pos = g.attributes.position, idx = g.index.array;
  const em = new Map();
  for (let f = 0; f < idx.length; f += 3) for (let e = 0; e < 3; e++) {
    const a = idx[f + e], c = idx[f + (e + 1) % 3], k = a < c ? a + '_' + c : c + '_' + a;
    em.set(k, (em.get(k) || 0) + 1);
  }
  const bv = new Set(), adj = new Map();
  for (const [k, c] of em) if (c === 1) {
    const q = k.split('_'), a = +q[0], d = +q[1]; bv.add(a); bv.add(d);
    if (!adj.has(a)) adj.set(a, []); adj.get(a).push(d);
    if (!adj.has(d)) adj.set(d, []); adj.get(d).push(a);
  }
  const cx = 0, cz = 0.017, R = 0.075;
  const ring = [...bv].filter(v => pos.getY(v) > 1.42 && Math.hypot(pos.getX(v) - cx, pos.getZ(v) - cz) < 0.17);
  if (!ring.length) return 0;
  const inRing = new Set(ring), order = [], seen = new Set();
  let cur = ring[0];
  while (cur !== undefined && !seen.has(cur)) {
    order.push(cur); seen.add(cur);
    cur = (adj.get(cur) || []).find(w => inRing.has(w) && !seen.has(w));
  }
  const n = order.length;
  const rad = order.map(v => Math.hypot(pos.getX(v) - cx, pos.getZ(v) - cz));
  const yy = order.map(v => pos.getY(v));
  const sm = (arr, w, it) => { let a = arr.slice(); for (let k = 0; k < it; k++) { const b = a.slice(); for (let i = 0; i < n; i++) { let t2 = 0, c2 = 0; for (let j = -w; j <= w; j++) { const t = (i + j + n) % n; t2 += b[t]; c2++; } a[i] = t2 / c2; } } return a; };
  const radS = sm(rad, 3, 7), yyS = sm(yy, 3, 7);
  for (let i = 0; i < n; i++) {
    const v = order[i], dx = pos.getX(v) - cx, dz = pos.getZ(v) - cz, d = Math.hypot(dx, dz) || 1e-6;
    const r2 = Math.min(radS[i], R);
    pos.setX(v, cx + dx / d * r2); pos.setZ(v, cz + dz / d * r2); pos.setY(v, yyS[i]);
  }
  for (const v of order) for (const w of adj.get(v) || []) {
    if (inRing.has(w) || pos.getY(w) < 1.40) continue;
    pos.setX(w, pos.getX(w) * 0.55 + pos.getX(v) * 0.45);
    pos.setZ(w, pos.getZ(w) * 0.55 + pos.getZ(v) * 0.45);
  }
  for (const v of order) for (const w of adj.get(v) || []) {
    if (inRing.has(w) || pos.getY(w) < 1.40) continue;
    pos.setX(w, pos.getX(w) * 0.55 + pos.getX(v) * 0.45);
    pos.setZ(w, pos.getZ(w) * 0.55 + pos.getZ(v) * 0.45);
  }
  pos.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere();
  window.__neckClosed = n;
  return n;
}
function buildUndershirt(mh) {
  // قميص داخلي مبني من مثلثات الجسم نفسه (نفس الأوزان) — يقفل فتحة رقبة التونيك
  const body = mh.getObjectByName('Human');
  if (!body || !body.isSkinnedMesh) return;
  const g = body.geometry, pos = g.attributes.position, idx = g.index.array;
  g.computeBoundingBox();
  const bb = g.boundingBox, h = bb.max.y - bb.min.y, w = bb.max.x - bb.min.x;
  const y0 = bb.min.y + h * 0.66, y1 = bb.min.y + h * 0.84;
  const keep = [];
  for (let f = 0; f < idx.length; f += 3) {
    let cy = 0, cx = 0;
    for (let e = 0; e < 3; e++) { const i = idx[f + e]; cy += pos.getY(i); cx += pos.getX(i); }
    cy /= 3; cx /= 3;
    if (cy < y0 || cy > y1) continue;
    if (Math.abs(cx) > w * 0.20) continue;
    keep.push(idx[f], idx[f + 1], idx[f + 2]);
  }
  if (!keep.length) return;
  const ng = new THREE.BufferGeometry();
  for (const k in g.attributes) ng.setAttribute(k, g.attributes[k]);
  ng.setIndex(keep);
  const mat = new THREE.MeshStandardMaterial({ color: 0x232a33, roughness: 0.92, metalness: 0.05, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
  const mesh = new THREE.SkinnedMesh(ng, mat);
  mesh.name = 'undershirt';
  mesh.bindMode = 'attached';
  mesh.bind(body.skeleton, body.bindMatrix);
  mesh.frustumCulled = false;
  mesh.castShadow = false; mesh.receiveShadow = true;
  mesh.position.copy(body.position); mesh.quaternion.copy(body.quaternion); mesh.scale.copy(body.scale);
  (body.parent || mh).add(mesh);
  window.__undershirtTris = keep.length / 3;
}
async function setupUALHero(H, body, ual1, ual2) {
  const rig = ual2.scene;
  let sk = window.__ualSkel;
  if (!sk) { rig.traverse(o => { if (!sk && o.isSkinnedMesh && o.skeleton.bones.length > 60) sk = o.skeleton; }); window.__ualSkel = sk; }
  rig.traverse(o => { if (o.isSkinnedMesh) o.visible = false; });
  const mh = body.scene;
  rebindSkeleton(mh, sk);
  mh.traverse(o => { if (o.isBone) o.name = 'x' + o.name; });
  rig.updateMatrixWorld(true); mh.updateMatrixWorld(true);
  const bu = new THREE.Box3().setFromObject(rig), bm = new THREE.Box3().setFromObject(mh);
  const s = (bu.max.y - bu.min.y) / Math.max(0.01, bm.max.y - bm.min.y);
  mh.scale.setScalar(s);
  mh.position.set(0, bu.min.y - bm.min.y * s, 0);
  mh.updateMatrixWorld(true);
  rig.add(mh); rig.updateMatrixWorld(true);
  try { closeTunicNeck(mh); } catch (e) { console.warn('neck', e && e.message); }
  try {
    const tun = mh.getObjectByName('Humanrehmanpolanski_viking_tunic');
    if (tun && tun.material) { tun.material.side = 2; tun.material.needsUpdate = true; }
  } catch (e) {}
  if (!new URLSearchParams(location.search).has('nocull')) setTimeout(() => { try { const ac = cullArmSkin(mh, sk); console.log('armcull', ac); cullStretched(mh, sk); } catch (e) { console.warn('cull', e && e.message); } }, 1500);
  mh.traverse(o => { if (o.isSkinnedMesh) { o.bindMatrix.copy(o.matrixWorld); o.bindMatrixInverse.copy(o.matrixWorld).invert(); o.frustumCulled = false; } if (o.isMesh) { const mm = Array.isArray(o.material) ? o.material[0] : o.material; o.castShadow = !(mm && (mm.transparent || mm.alphaTest > 0)); if (mm) mm.envMapIntensity = 0.6; } });
  window.__ualScene = rig; window.__mhChild = mh;
  model = rig;
  heroRoot = new THREE.Group(); heroRoot.add(rig); scene.add(heroRoot);
  for (const g of H.gear) buildGear(g);
  try { buildArmSleeves(); } catch (e) { console.warn('sleeves', e && e.message); }
  setBlade(new URLSearchParams(location.search).get('blade') || 'katana');
  mixer = new THREE.AnimationMixer(rig);
  const need = new Set([IDLE_CLIP,'Sword_Idle','Walk_Loop','Jog_Fwd_Loop','Sprint_Loop','Sword_Attack','Sword_Regular_A','Sword_Regular_B','Sword_Regular_C','Sword_Regular_Combo','Sword_Heavy_Combo','Sword_Dash','Sword_Block']);
  H.skills.forEach(s2 => need.add(s2.clip));
  for (const cn of need) { const c = ual2.animations.find(x => x.name === cn) || ual1.animations.find(x => x.name === cn); if (c) actions[cn] = mixer.clipAction(c); }
  buildSkillButtons(H);
  play(IDLE_CLIP, 0);
  document.getElementById('sdesc').textContent = 'اختار مهارة';
  ready = true;
}

async function selectHero(i) {
  ready = false; heroIdx = i;
  const H = HEROES[i];
  document.querySelectorAll('#heroes button').forEach((b, k) => b.classList.toggle('on', k === i));
  document.getElementById('hname').textContent = H.name + ' · ' + H.role;
  const [ual1, ual2] = await Promise.all([window.__ual1 || load('assets/models/ual1.glb'), window.__ual2 || load('assets/models/ual2.glb')]); window.__ual1 = ual1; window.__ual2 = ual2;
  const [body, lib] = await Promise.all([load('assets/models/' + (H.model === 'hero_ual' ? 'hero_mh' : H.model) + '.glb'), libAnims ? Promise.resolve(libAnims) : load('assets/models/AnimationLibrary_Godot_Standard.gltf')]);
  libAnims = lib;
  if (heroIdx !== i) return;
  clearHero();
  if (H.model === 'hero_ual') { await setupUALHero(H, body, ual1, ual2); return; }
  const m = body.scene; model = m; const MH = /^hero_(mh|ual)$/.test(H.model); if (MH) { captureRest(m); captureRest(ual2.scene); }
  m.updateMatrixWorld(true);
  const v = new THREE.Vector3(), bb = new THREE.Box3();
  m.traverse(o => { if (o.isBone) bb.expandByPoint(o.getWorldPosition(v)); });
  const k = MH ? 1.0 : (H.body === 'female' ? 1.8 : 1.92) / Math.max(0.05, bb.max.y - bb.min.y);
  m.scale.setScalar(k); m.updateMatrixWorld(true);
  const bb2 = new THREE.Box3(); m.traverse(o => { if (o.isBone) bb2.expandByPoint(o.getWorldPosition(v)); });
  m.position.y = -bb2.min.y;
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  if (H.flip) m.rotation.y = Math.PI;
  if (MH) { m.traverse(o => { if (o.isMesh && o.material) { o.material.envMapIntensity = 0.6; } }); } else if (H.model) { const ubc = await load('assets/models/ubc_male.glb'); if (heroIdx !== i) return; addHead(m, ubc); tintOutfit(m, new URLSearchParams(location.search).get('tint') || H.tint || 'none'); if (new URLSearchParams(location.search).get('hood') === '0') m.traverse(o => { if (/Hood/.test(o.name)) o.visible = false; }); } else dressUp(m, H.look);
  heroRoot = new THREE.Group(); heroRoot.add(m); scene.add(heroRoot);
  if (headRig) { headRig.scene.position.copy(m.position); headRig.scene.scale.copy(m.scale); headRig.scene.rotation.copy(m.rotation); heroRoot.add(headRig.scene); }
  for (const g of H.gear) buildGear(g);
  if (MH) setBlade(new URLSearchParams(location.search).get('blade') || 'katana');
  if (!MH) { const q = new URLSearchParams(location.search); setBlade(q.get('blade') || 'katana'); await setExtra('brows', 'hair_Brows'); const hr = q.get('hair') || 'SimpleParted'; if (hr !== 'none') await setExtra('hair', 'hair_' + hr); setHood(hr === 'none' && q.get('hood') !== '0'); }
  mixer = new THREE.AnimationMixer(m);
  const need = new Set(['Sword_Idle', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Sword_Attack', 'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C', 'Sword_Regular_Combo', 'Sword_Heavy_Combo', 'Sword_Dash', 'Sword_Block']); H.skills.forEach(s => need.add(s.clip));
  const mhAnims = MH ? body.animations : [];
  for (const cn of need) { if (MH) { const cm = mhAnims.find(x => x.name === cn); if (cm) { actions[cn] = mixer.clipAction(cm); continue; } } const c2 = ual2.animations.find(x => x.name === cn) || ual1.animations.find(x => x.name === cn); if (c2 && MH) { const rc = retargetWorld(c2, ual2.animations.includes(c2) ? ual2.scene : ual1.scene, m); if (rc) actions[cn] = mixer.clipAction(rc); continue; } if (c2) { actions[cn] = mixer.clipAction(retargetClip(c2, true)); continue; } const c = lib.animations.find(x => x.name === cn); if (c) actions[cn] = mixer.clipAction(retargetClip(c)); }
  buildSkillButtons(H);
  play(IDLE_CLIP, 0);
  document.getElementById('sdesc').textContent = 'اختار مهارة';
  ready = true;
}
function buildSkillButtons(H) {
  const bar = document.getElementById('skills'); bar.innerHTML = '';
  H.skills.forEach((s, i) => {
    const b = document.createElement('button'); b.textContent = (s.sig ? '★ ' : '') + s.n; b.onclick = () => cast(i); bar.appendChild(b);
  });
  { const b = document.createElement('button'); b.textContent = 'تقريب'; b.className = 'mv'; b.onclick = () => { camClose = !camClose; }; bar.appendChild(b); }
  for (const [k, lab] of [['Walk_Loop', 'مشي'], ['Jog_Fwd_Loop', 'جري'], ['Sprint_Loop', 'سرعة'], ['Sword_Idle', 'وقفة']]) {
    const b = document.createElement('button'); b.textContent = lab; b.className = 'mv'; b.onclick = () => play(k); bar.appendChild(b);
  }
}
function play(name, fade = 0.2) {
  const a = actions[name]; if (!a) return;
  const once = !/_Loop$|^Sword_Idle$/.test(name);
  const prev = current && actions[current];
  a.reset(); a.enabled = true;
  if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } else a.setLoop(THREE.LoopRepeat, Infinity);
  a.setEffectiveWeight(1).setEffectiveTimeScale(1);
  if (prev && prev !== a) prev.crossFadeTo(a, fade, false);
  a.play(); current = name;
  // وقفة/مشي = السيف في الغمد، ضربة/سلسلة/مهارة = السيف مسحوب في الإيد
  setDrawn(!/^Sword_Idle$|_Loop$/.test(name));
  if (once) { const my = a; later(() => { if (current === name) play('Sword_Idle', 0.25); }, Math.max(400, a.getClip().duration * 1000 - 100)); }
}
function handPos(side = 'r') { const h = model.getObjectByName('hand_' + side); const p = new THREE.Vector3(); if (h) h.getWorldPosition(p); return p; }

// ---- أهداف تدريب ----
function setupDummies() {
  for (const z of [3.0, 4.6]) {
    const g = new THREE.Group();
    const post = cyl(0.07, 1.3, WOOD()); post.position.y = 0.65;
    const bodyM = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.7, 14), M(0xb89a66, 1)); bodyM.position.y = 1.05;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), M(0xb89a66, 1)); head.position.y = 1.55;
    g.add(post, bodyM, head); g.position.set(0, 0, z); g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    scene.add(g); dummies.push(g);
  }
}
setupDummies();

// ---------------------------------------------------------------- مؤثرات المهارات
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function ringGround(p, color, size = 6, dur = 0.5, y = 0.06) {
  const rg = new THREE.RingGeometry(0.2, 0.32, 48);
  const rm = new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const r = new THREE.Mesh(rg, rm); r.rotation.x = -Math.PI / 2; r.position.set(p.x, y, p.z); scene.add(r);
  task(dur, u => { r.scale.setScalar(1 + u * size); rm.opacity = 0.9 * (1 - u); }, () => { scene.remove(r); rg.dispose(); rm.dispose(); });
}
function burstAt(p, color, n = 30, sp = 4, g = 5, size = 0.2) {
  for (let i = 0; i < n; i++) { const a = rnd(0, 6.28); const s = rnd(sp * 0.3, sp); puff(p, { x: Math.cos(a) * s, y: rnd(0.5, sp), z: Math.sin(a) * s }, rnd(0.4, 0.9), rnd(size * 0.5, size), color, 0.3, 2, g); }
}
function dust(p, n = 10) { for (let i = 0; i < n; i++) puff({ x: p.x, y: 0.15, z: p.z }, { x: rnd(-1.6, 1.6), y: rnd(0.3, 1.2), z: rnd(-1.6, 1.6) }, rnd(0.7, 1.2), rnd(0.5, 0.9), 0xcfa66a, 2.4, 2, -0.1); }
function flyTo(from, to, dur, color, size, onHit, trail = 3) {
  const o = sprite(true); o.visible = true; o.material.color.set(color); o.scale.setScalar(size);
  const c = sprite(true); c.visible = true; c.material.color.set(0xffffff); c.scale.setScalar(size * 0.4);
  task(dur, u => {
    const x = from.x + (to.x - from.x) * u, y = from.y + (to.y - from.y) * u, z = from.z + (to.z - from.z) * u;
    o.position.set(x, y, z); c.position.set(x, y, z);
    for (let i = 0; i < trail; i++) puff({ x, y, z }, { x: rnd(-0.3, 0.3), y: rnd(-0.3, 0.3), z: rnd(-0.3, 0.3) }, rnd(0.2, 0.4), size * rnd(0.5, 0.8), color, 0.2, 2);
  }, () => { scene.remove(o); scene.remove(c); if (onHit) onHit(); });
}
function arrowMesh(from, to, dur, color, onEnd, through) {
  const a = new THREE.Group();
  const sh = cyl(0.012, 0.7, WOOD()); sh.rotation.x = Math.PI / 2;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.1, 6), STEEL()); tip.rotation.x = Math.PI / 2; tip.position.z = 0.4;
  a.add(sh, tip); scene.add(a); a.position.copy(from); a.lookAt(to);
  task(dur, u => {
    a.position.set(from.x + (to.x - from.x) * u, from.y + (to.y - from.y) * u, from.z + (to.z - from.z) * u);
    puff(a.position, { x: 0, y: 0, z: 0 }, 0.25, 0.14, color, 0.3, 2);
    if (through) through(a.position);
  }, () => { scene.remove(a); if (onEnd) onEnd(); });
}
function numberAt(z, val, crit) { FX.spawnDamage({ x: 0, y: 1.9, z }, val, crit); }
function stars(p) { task(1.5, () => { puff({ x: p.x + rnd(-0.25, 0.25), y: p.y, z: p.z + rnd(-0.25, 0.25) }, { x: 0, y: 0.3, z: 0 }, 0.5, 0.14, 0xffe27a, 0.4, 2); }); }
function aura(color, dur = 2, radius = 0.7, up = 1.2, rate = 3) {
  task(dur, () => { for (let i = 0; i < rate; i++) { const a = rnd(0, 6.28), r = rnd(0.2, radius); puff({ x: heroRoot.position.x + Math.cos(a) * r, y: 0.1, z: heroRoot.position.z + Math.sin(a) * r }, { x: 0, y: up, z: 0 }, rnd(0.6, 1.0), 0.16, color, 0.3, 0.2); } });
}
function setAlpha(a) { model.traverse(o => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const mm of ms) { mm.transparent = a < 1; mm.opacity = a; } } }); }
function slashTrail(color, dur = 0.4, hand = 'r') {
  task(dur, () => { const p = handPos(hand); for (let i = 0; i < 3; i++) puff({ x: p.x + rnd(-0.1, 0.1), y: p.y + rnd(-0.1, 0.1), z: p.z + rnd(-0.1, 0.1) }, { x: rnd(-0.3, 0.3), y: rnd(-0.2, 0.3), z: rnd(-0.3, 0.3) }, rnd(0.25, 0.4), rnd(0.22, 0.34), color, 0.3, 3); });
}
const T1 = () => V3(0, 1.2, 3.0), T2 = () => V3(0, 1.2, 4.6);

// ================= سيف السياف: نصل معقوف + مقبض ملفوف + حرس ذهب + رونات بتنوّر وقت المهارات
const GRIP = (new URLSearchParams(location.search).get('grip') || '90,-45,-90').split(',').map(Number);
const GRIPPOS = (new URLSearchParams(location.search).get('gpos') || '-0.03,0.11,-0.01').split(',').map(Number);
let swordMats = [], swordGroup = null, glow = 0, trailOn = false;
function buildSword() {
  const g = new THREE.Group();
  const L = 0.86, W = 0.036, bend = 0.11;
  const sh = new THREE.Shape(); const N = 14;
  const cx = t => bend * t * t;
  const wd = t => W * (1 - 0.55 * t) * (t > 0.93 ? (1 - t) / 0.07 * 0.6 + 0.4 : 1);
  sh.moveTo(cx(0) - W * 0.5, 0);
  for (let i = 1; i <= N; i++) { const t = i / N; sh.lineTo(cx(t) - wd(t) * 0.35, t * L); }
  sh.lineTo(cx(1) + 0.012, L + 0.035);
  for (let i = N; i >= 0; i--) { const t = i / N; sh.lineTo(cx(t) + wd(t) * 0.65, t * L * (i === N ? 0.985 : 1)); }
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.005, bevelSegments: 2 });
  bg.translate(0, 0, -0.004);
  const bm = METAL(0xdfe6ec, 0.22, 1); swordMats.push(bm);
  { const bt = canvasTex(256, 64, (x, w, h) => { x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, w, h); for (let k = 0; k < 500; k++) { const v = 170 + Math.random() * 85; x.fillStyle = `rgba(${v},${v},${v},0.5)`; x.fillRect(Math.random() * w, Math.random() * h, 10 + Math.random() * 60, 1); } x.fillStyle = 'rgba(80,90,110,0.35)'; x.fillRect(0, h * 0.42, w, h * 0.16); }); bt.wrapS = bt.wrapT = THREE.RepeatWrapping; bt.repeat.set(1 / 0.9, 1 / 0.12); bm.map = bt; bm.roughnessMap = bt; }
  const bl = new THREE.Mesh(bg, bm); bl.position.y = 0.1; g.add(bl);
  // رونات مضيئة على النصل
  const runeM = new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.0 }); swordMats.push(runeM); g.userData.rune = runeM;
  for (let i = 0; i < 6; i++) { const t = 0.2 + i * 0.1; const r = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03 - (i % 2) * 0.012, 0.012), runeM); r.position.set(cx(t) + 0.004, 0.1 + t * L, 0.0); g.add(r); }
  // حرس + مقبض + رأس المقبض
  const gm = METAL(0xc9a043, 0.3, 0.9);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.022, 0.038), gm); guard.position.y = 0.095; g.add(guard);
  for (const s of [-1, 1]) { const k = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), gm); k.position.set(s * 0.085, 0.095, 0); g.add(k); }
  const gripM = M(0x6e1c22, 0.8); gripM.map = leatherTex();
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.2, 12), gripM); grip.position.y = -0.0; g.add(grip);
  for (let i = 0; i < 7; i++) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.0205, 0.0035, 6, 14), gm); w.rotation.x = Math.PI / 2; w.position.y = -0.085 + i * 0.026; g.add(w); }
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), gm); pom.position.y = -0.105; g.add(pom);
  // خرزة وشرابة حمرا
  const tas = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.06, 8), M(0xb3262e, 0.9)); tas.position.set(0, -0.15, 0); tas.rotation.x = Math.PI; g.add(tas);
  const tip = new THREE.Object3D(); tip.position.set(cx(1), 0.1 + L, 0); tip.name = 'swtip'; g.add(tip);
  const base = new THREE.Object3D(); base.position.set(0, 0.16, 0); base.name = 'swbase'; g.add(base);
  const mid = new THREE.Object3D(); mid.position.set(cx(0.6), 0.1 + L * 0.6, 0); mid.name = 'swmid'; g.add(mid);
  const r = GRIP.map(v => v * Math.PI / 180);
  swordGroup = attach('hand_r', g, GRIPPOS, r);
  swordGroup.userData.inner = g;
}
const BLADES = {
  katana: { f: 'w_katana', c: [-0.27, -0.25], tip: [0.54, 0.28], ang: 30, s: 0.95 },
  falchion: { f: 'w_falchion', c: [-0.35, -0.33], tip: [0.5, 0.5], ang: 45, s: 0.72 },
  cutlass: { f: 'w_cutlass', c: [-0.33, -0.41], tip: [0.52, 0.44], ang: 44, s: 0.72 }
};
let bladeNode = null, bladeTok = 0;
async function setBlade(kind) {
  const g = swordGroup && swordGroup.userData.inner; if (!g) return;
  const tok = ++bladeTok;
  if (bladeNode) { bladeNode.parent && bladeNode.parent.remove(bladeNode); bladeNode = null; }
  const procVis = kind === 'code'; g.children.forEach(o => { if (!/^sw(tip|mid|base)$/.test(o.name)) o.visible = procVis; });
  if (procVis) { swordMats[0].emissive.set(0); return; }
  const B = BLADES[kind] || BLADES.katana; const gl = await load('assets/models/' + B.f + '.glb'); if (tok !== bladeTok) return;
  const sc = gl.scene; const phi = (90 - B.ang) * Math.PI / 180;
  const mats = []; sc.traverse(o => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; o.material = o.material.clone(); o.material.emissive = new THREE.Color(0); o.material.metalness = 0.3; o.material.roughness = 0.5; mats.push(o.material); } });
  sc.position.set(-B.c[0], -B.c[1], 0);
  const rot = new THREE.Group(); rot.rotation.z = phi; rot.scale.setScalar(B.s); rot.add(sc);
  const mirror = new URLSearchParams(location.search).get('mirror') === '1'; if (mirror) rot.scale.x *= -1;
  const wrap = new THREE.Group(); wrap.add(rot); g.add(wrap); bladeNode = wrap;
  swordMats[0] = mats[0];
  const P = (px, py) => { const x = (px - B.c[0]) * B.s, y = (py - B.c[1]) * B.s; return [x * Math.cos(phi) - y * Math.sin(phi), x * Math.sin(phi) + y * Math.cos(phi)]; };
  const t = P(B.tip[0], B.tip[1]); g.getObjectByName('swtip').position.set(t[0], t[1], 0);
  g.getObjectByName('swmid').position.set(t[0] * 0.6, t[1] * 0.6, 0); g.getObjectByName('swbase').position.set(0, t[1] * 0.2, 0);
}
let scabGroup = null;
function setDrawn(drawn) {
  if (swordGroup) swordGroup.visible = drawn;
  if (scabGroup) scabGroup.visible = !drawn;
}
function buildScabbard() {
  const g = new THREE.Group(); g.name = 'scabbardG';
  const sm = M(0x2a1a12, 0.7); sm.map = leatherTex();
  const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.02, 0.82, 10), sm); sc.position.y = -0.38; g.add(sc);
  const gm = METAL(0xc9a043, 0.3, 0.9);
  for (const y of [-0.0, -0.75]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.04, 10), gm); b.position.y = y; g.add(b); }
  const gripM = M(0x3a2a1c, 0.85); gripM.map = leatherTex();
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.13, 8), gripM); grip.position.y = 0.085; g.add(grip);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.027, 10, 8), gm); pom.position.y = 0.155; g.add(pom);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.02, 0.032), gm); guard.position.y = 0.012; g.add(guard);
  g.rotation.z = 0.15;
  g.rotation.x = -0.75;
  scabGroup = attach('pelvis', g, [-0.17, 0.03, -0.05], [0, 0, 0]);
}
// عباية قصيرة: شبكة بتتحرك بالكود
let cape = null;
function buildCape() {
  const g = new THREE.PlaneGeometry(0.46, 0.95, 8, 14);
  const m = M(0x8a1f2a, 0.85); m.side = THREE.DoubleSide; m.map = weaveTex();
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.frustumCulled = false;
  const trim = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.07, 8, 1), M(0xc9a043, 0.5, 0.6)); trim.visible = false;
  const holder = new THREE.Group(); holder.add(mesh); scene.add(holder);
  cape = { holder, mesh, base: g.attributes.position.array.slice(), t: 0, last: new THREE.Vector3(), vel: 0 };
}
const _cp = new THREE.Vector3();
function updateCape(dt) {
  if (!cape || !model) return;
  const sp = model.getObjectByName('spine_03'), nk = model.getObjectByName('neck_01'); if (!sp) return;
  sp.getWorldPosition(_cp); const nkp = new THREE.Vector3(); (nk || sp).getWorldPosition(nkp);
  const mv = _cp.distanceTo(cape.last) / Math.max(dt, 1e-3); cape.last.copy(_cp); cape.vel += (Math.min(mv, 8) - cape.vel) * Math.min(1, dt * 4);
  cape.t += dt;
  const yaw = heroRoot ? heroRoot.rotation.y : 0;
  cape.holder.position.set(_cp.x, nkp.y - 0.02, _cp.z); cape.holder.rotation.set(0, yaw + Math.PI, 0);
  // الشبكة معلّقة من أعلى (y=0) لتحت، وتتحرك للخلف مع السرعة
  const pa = cape.mesh.geometry.attributes.position, b = cape.base;
  cape.holder.position.addScaledVector(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), -0.16);
  for (let i = 0; i < pa.count; i++) {
    const x = b[i * 3], y = b[i * 3 + 1]; const k = (0.475 - y) / 0.95;       // 0 فوق، 1 تحت
    const wave = Math.sin(cape.t * 3 + x * 5 + k * 4) * 0.025 * k + Math.sin(cape.t * 7 + k * 6) * 0.012 * k * cape.vel * 0.3;
    pa.setXYZ(i, x * (1 + k * 0.25), y - 0.475 * 0 + 0.0, wave + k * k * (0.06 + cape.vel * 0.07) + k * 0.05);
  }
  pa.needsUpdate = true; cape.mesh.geometry.computeVertexNormals(); cape.mesh.position.y = -0.475 * 0 - 0.475;
}
// ======== أثر النصل: شريط بين طرف النصل وقاعدته
const TR_N = 9; const trail = { pts: [], mesh: null };
(function initTrail() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TR_N * 2 * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TR_N * 2 * 4), 4));
  const idx = []; for (let i = 0; i < TR_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(idx);
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  trail.mesh = new THREE.Mesh(g, m); trail.mesh.frustumCulled = false; scene.add(trail.mesh); trail.color = new THREE.Color(0x9fd8ff);
})();
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
function updateTrail(dt) {
  if (!swordGroup) return;
  const g = swordGroup.userData.inner; const tip = g.getObjectByName('swtip'), base = g.getObjectByName('swmid');
  tip.getWorldPosition(_a); base.getWorldPosition(_b);
  trail.pts.unshift({ a: _a.clone(), b: _b.clone(), age: 0 });
  if (trail.pts.length > TR_N) trail.pts.pop();
  for (const p of trail.pts) p.age += dt;
  const pos = trail.mesh.geometry.attributes.position, col = trail.mesh.geometry.attributes.color;
  for (let i = 0; i < TR_N; i++) {
    const p = trail.pts[Math.min(i, trail.pts.length - 1)] || { a: _a, b: _b, age: 1 };
    pos.setXYZ(i * 2, p.a.x, p.a.y, p.a.z); pos.setXYZ(i * 2 + 1, p.b.x, p.b.y, p.b.z);
    const al = trailOn ? Math.max(0, 1 - i / TR_N) * 0.6 : 0;
    col.setXYZW(i * 2, trail.color.r, trail.color.g, trail.color.b, al); col.setXYZW(i * 2 + 1, 1, 1, 1, al * 0.2);
  }
  pos.needsUpdate = true; col.needsUpdate = true;
  // نصل بيلمع وجزيئات من الحافة وقت الإضاءة
  const rune = g.userData.rune; if (rune) { rune.opacity = Math.min(1, glow * 1.2); rune.color.copy(trail.color); }
  const bm = swordMats[0]; if (bm) { bm.emissive.copy(trail.color); bm.emissiveIntensity = glow * 0.9; }
  if (glow > 0.15 && Math.random() < 0.8) puff({ x: _a.x + rnd(-0.03, 0.03), y: _a.y + rnd(-0.03, 0.03), z: _a.z + rnd(-0.03, 0.03) }, { x: rnd(-0.2, 0.2), y: rnd(0.2, 0.6), z: rnd(-0.2, 0.2) }, 0.45, 0.07, trail.color.getHex(), 0.4, 2);
}
let glowT = 0; function glowFor(sec, color) { trail.color.set(color); glow = 1; glowT = sec; trailOn = true; }
function swing(sec, color) { trail.pts.length = 0; trail.color.set(color); trailOn = true; later(() => { trailOn = false; }, sec * 1000); }
// ======== مهارات السياف
function ghosts(n, dur, color) {   // صور خلفية (afterimages) بسيطة: وهج على شكل جسم
  for (let i = 0; i < n; i++) later(() => { const p = heroRoot.position; for (let k = 0; k < 8; k++) puff({ x: p.x + rnd(-0.15, 0.15), y: rnd(0.2, 1.8), z: p.z + rnd(-0.1, 0.1) }, { x: 0, y: 0, z: 0 }, 0.45, rnd(0.3, 0.5), color, 0.6, 1); }, i * dur / n);
}
const FXS = {
  quick(c) { swing(0.5, c); glowFor(0.8, c); later(() => { burstAt(front(1.2, 1.2), c, 10, 2.5, 3, 0.18); numberAt(3.0, 34); haste(1); }, 300); },
  chain(c) {
    glowFor(3.0, c);
    [0.30, 0.52, 0.80].forEach((f, i) => later(() => {
      swing(0.45, c); const p = front(1.2, 1.1 + i * 0.1); burstAt(p, c, 10 + i * 6, 2.5 + i, 3, 0.18 + i * 0.04); ringGround(front(1.2, 0), c, 2 + i, 0.3); numberAt(3.0, 30 + i * 22, i === 2); haste(i + 1); shake = 0.04 + i * 0.03;
    }, 3000 * f));
  },
  dashthru(c) {
    glowFor(1.6, c);
    const z0 = 0;
    later(() => { swing(1.2, c); const hit = new Set(); task(0.5, u => { const z = z0 + u * 5.6; heroRoot.position.z = z; for (let i = 0; i < 3; i++) puff({ x: rnd(-0.2, 0.2), y: rnd(0.2, 1.7), z }, { x: 0, y: 0, z: -2 }, 0.4, 0.4, c, 0.5, 1);
      for (const dz of [3.0, 4.6]) if (!hit.has(dz) && z >= dz - 0.4) { hit.add(dz); burstAt(V3(0, 1.2, dz), c, 16, 3.5, 4); numberAt(dz, 58, true); shake = 0.07; } },
      () => { later(() => { task(0.4, u => { heroRoot.position.z = 5.6 * (1 - u); }, () => { heroRoot.position.z = 0; }); }, 500); }); }, 350);
  },
  whirl(c) {
    glowFor(4.4, c);
    [0.25, 0.4, 0.55, 0.7, 0.85].forEach((f, i) => later(() => { swing(0.5, c); ringGround(heroRoot.position, c, 4 + i, 0.5, 0.07 + i * 0.01); burstAt(front(1.2, 1.1), c, 10, 3, 2); if (i % 2 === 0) { numberAt(3.0, 38 + i * 4, i === 4); shake = 0.05; } }, 4330 * f));
  },
  haste(c) {
    glowFor(4.0, c); statusAura(c, 4.0);
    later(() => { for (let i = 0; i < 3; i++) later(() => ringGround(heroRoot.position, c, 5 + i, 0.6, 0.07), i * 180); burstAt(V3(0, 1.0, 0), c, 30, 3, 1, 0.2); FX.spawnDamage({ x: 0, y: 2.2, z: 0 }, 'سرعة ↑', false); }, 400);
    later(() => FX.spawnDamage({ x: 0, y: 2.2, z: 0 }, 'هجوم ↑', false), 900);
  },
  bleed(c) {
    glowFor(1.2, c); swing(0.6, c);
    later(() => { burstAt(front(1.2, 1.2), c, 18, 3, 4); numberAt(3.0, 40, false); shake = 0.05; FX.spawnDamage({ x: 0, y: 2.3, z: 3.0 }, 'نزيف', true); }, 330);
    later(() => FX.spawnDamage({ x: 0, y: 2.6, z: 3.0 }, 'دفاع ↓', false), 800);
    task(4.0, () => { if (Math.random() < 0.4) puff({ x: rnd(-0.12, 0.12), y: 1.5, z: 3.0 + 0.2 }, { x: 0, y: -0.5, z: 0 }, 0.7, 0.09, 0xc01818, 0.5, 0.4, 3); });
    for (let i = 0; i < 4; i++) later(() => numberAt(3.0, 12), 1000 + i * 800);
  },
};
let hastePow = 0; function haste(n) { hastePow = n; }
function statusAura(c, dur) { task(dur, () => { const p = heroRoot.position; for (let i = 0; i < 2; i++) { const a = rnd(0, 6.28); puff({ x: p.x + Math.cos(a) * 0.5, y: rnd(0.1, 1.9), z: p.z + Math.sin(a) * 0.5 }, { x: 0, y: 0.8, z: 0 }, 0.6, 0.16, c, 0.4, 1); } }); }
function puffN(p, color, life = 1.6) { const q = POOL_N.find(z => !z.live); if (!q) return; q.live = true; q.t = 0; q.life = life; q.v = new THREE.Vector3(rnd(-0.2, 0.2), rnd(0.1, 0.4), rnd(-0.2, 0.2)); q.s.position.set(p.x, p.y, p.z); q.s.material.color.set(color); q.s.visible = true; q.size = rnd(0.9, 1.5); q.s.scale.setScalar(q.size); }
const POOL_N = []; for (let i = 0; i < 90; i++) { const s = sprite(false); POOL_N.push({ s, live: false }); }
function vfxUpdateN(dt) { for (const q of POOL_N) if (q.live) { q.t += dt; const u = q.t / q.life; if (u >= 1) { q.live = false; q.s.visible = false; continue; } q.s.position.addScaledVector(q.v, dt); q.s.scale.setScalar(q.size * (1 + u * 0.8)); q.s.material.opacity = 0.55 * Math.sin(u * Math.PI); } }

function cast(i) {
  if (!ready) return;
  const H = HEROES[heroIdx], s = H.skills[i];
  heroRoot.position.set(0, 0, 0); heroRoot.rotation.y = 0;
  document.getElementById('sdesc').textContent = s.n + ': ' + s.d;
  play(s.clip, 0.12);
  FXS[s.fx](s.c);
}

// ---------------------------------------------------------------- UI + حلقة
function buildUI() {
  const bar = document.getElementById('heroes');
  HEROES.forEach((h, i) => { const b = document.createElement('button'); b.innerHTML = '<b>' + h.name + '</b><small>' + h.role + '</small>'; b.onclick = () => selectHero(i); bar.appendChild(b); });
}
buildUI();
let camSway = 1, camClose = false, camFocus = false; let camBase = -Math.PI / 2, camT = 0, camA = camBase, drag = null;
function faceCam() {
  const hb = model.getObjectByName('head') || model.getObjectByName('Head') || model.getObjectByName('neck_01') || model.getObjectByName('spine_03');
  const cl = model.getObjectByName('clavicle_l'), cr = model.getObjectByName('clavicle_r');
  const hp = new THREE.Vector3(); if (hb) hb.getWorldPosition(hp); else hp.set(0, 1.55, 0);
  const up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(0, 0, 1);
  if (cl && cr) {
    const a = new THREE.Vector3(), b = new THREE.Vector3(); cl.getWorldPosition(a); cr.getWorldPosition(b);
    const right = b.sub(a).normalize();
    fwd.crossVectors(right, up).normalize();
  }
  const s = window.__ff || -1;
  cam.position.copy(hp).addScaledVector(fwd, 1.55 * s).addScaledVector(up, 0.03);
  cam.lookAt(hp.x, hp.y - 0.03, hp.z);
}
function tick(dt) {
  if (MANUAL) { simMs += dt * 1000; for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= simMs) { const t = timers.splice(i, 1)[0]; t.fn(); } }
  if (mixer) mixer.update(dt);
  syncHead();
  camT += dt; camA = camBase + Math.sin(camT * 0.35) * 0.4 * camSway;
  const D = camClose ? 3.0 : 4.6; cam.position.set(Math.sin(camA) * D, camClose ? 1.5 : 1.7, Math.cos(camA) * D);
  cam.lookAt(0, camClose ? 1.15 : 1.0, camClose ? 0.4 : 1.4);
  if (motes) { motes.rotation.y += dt * 0.012; motes.position.y = Math.sin(camT * 0.2) * 0.15; }
  FX.update(dt); vfxUpdate(dt); vfxUpdateN(dt);
  if (glowT > 0) { glowT -= dt; if (glowT <= 0) glow = 0; } else glow = Math.max(0, glow - dt * 2);
  updateCape(dt); updateTrail(dt);
  if (camFocus && model) { const D2 = camFocus === 2 ? 1.35 : 1.9;
    if (camFocus === 2) { const hp = handPos('r'); cam.position.set(hp.x + Math.sin(camA) * D2, hp.y + 0.18, hp.z + Math.cos(camA) * D2); cam.lookAt(hp.x, hp.y + 0.06, hp.z); }
    else { faceCam(); } }
  if (window.__camLock) { const c = window.__camLock; cam.position.set(c[0], c[1], c[2]); cam.lookAt(c[3], c[4], c[5]); }
  if (shake > 0) { shake = Math.max(0, shake - dt * 0.4); cam.position.x += rnd(-shake, shake); cam.position.y += rnd(-shake, shake); }
}
{
  const o = document.getElementById('opts'); const q = new URLSearchParams(location.search);
  const mk = (txt, fn) => { const b = document.createElement('button'); b.textContent = txt; b.onclick = fn; o.appendChild(b); };
  for (const [k, t] of [['katana', 'كاتانا'], ['falchion', 'فالكشن'], ['cutlass', 'كتلاس'], ['code', 'سيف الكود']]) mk('سيف: ' + t, () => setBlade(k));
  for (const [k, t] of [['SimpleParted', 'مفروق'], ['Buzzed', 'حليق'], ['Long', 'طويل'], ['Buns', 'كعكة']]) mk('شعر: ' + t, () => { setHood(false); setExtra('hair', 'hair_' + k); });
  mk('بالقلنسوة', () => { setExtra('hair', null); setHood(true); });
}
window.RT = { cam: () => cam, sc: () => scene, get mixer() { return mixer; }, retargetWorld, captureRest, THREE, get model() { return model; }, ual: () => window.__ual2 };
window.ROSTER = { scabTune(z, x, px, py, pz) { const g = model.getObjectByName('scabbardG'); if (!g) return 'none'; g.rotation.z = z; g.rotation.x = x; if (px !== undefined) g.position.set(px, py, pz); return [g.rotation.z, g.rotation.x, g.position.toArray().map(v => +v.toFixed(3))]; }, playAny(n) { if (!actions[n]) { const c = (window.__ual2 && window.__ual2.animations.find(x => x.name === n)) || (window.__ual1 && window.__ual1.animations.find(x => x.name === n)); if (c && mixer) actions[n] = mixer.clipAction(c); } play(n, 0); }, setBlade, setExtra, setHood,  headinfo() { const h = model.getObjectByName('HeadCut'); if (!h) return 'none'; const g = h.geometry; g.computeBoundingBox(); return [g.attributes.position.count, g.boundingBox.min.toArray(), g.boundingBox.max.toArray(), h.material.type, !!h.material.map, h.material.transparent, h.material.opacity, h.material.alphaTest, h.visible]; }, meshes() { const out = []; model.traverse(o => { if (o.isMesh) { const b = new THREE.Box3().setFromObject(o); out.push([o.name, o.visible, +b.min.y.toFixed(2), +b.max.y.toFixed(2), +b.min.x.toFixed(2), +b.max.x.toFixed(2)]); } }); return out; }, hide(re) { model.traverse(o => { if (o.isMesh && new RegExp(re).test(o.name)) o.visible = false; }); }, dbg() { const h = model.getObjectByName('hand_r'); h.updateMatrixWorld(true); const out = {}; h.traverse(o => { if (o.isBone) { const v = new THREE.Vector3(); o.getWorldPosition(v); h.worldToLocal(v); out[o.name] = v.toArray().map(x => +(x / 1).toFixed(4)); } }); const ws = new THREE.Vector3(); h.getWorldScale(ws); out._ws = ws.x; return out; }, angle(a) { camBase = a; camSway = 0; }, play(n) { play(n, 0); }, closeup(v) { camClose = v; }, focus(v) { camFocus = v; }, hand: () => handPos('r').toArray(), camAt(p, t) { window.__camLock = p.concat(t); }, grip(a, p) { if (swordGroup) { swordGroup.rotation.set(a[0] * Math.PI / 180, a[1] * Math.PI / 180, a[2] * Math.PI / 180); const ws = new THREE.Vector3(); const hb = model.getObjectByName('hand_r'); if (hb) hb.getWorldScale(ws); swordGroup.position.set(p[0] / ws.x, p[1] / ws.x, p[2] / ws.x); } }, select: selectHero, cast, step(n, dt = 1 / 30) { for (let i = 0; i < n; i++) tick(dt); renderer.render(scene, cam); }, ready: () => ready, count: HEROES.length, heroes: HEROES.map(h => h.name) };
canvas.addEventListener('pointerdown', e => { drag = e.clientX; });
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointermove', e => { if (drag != null) { camBase -= (e.clientX - drag) * 0.01; drag = e.clientX; } });
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const clock = new THREE.Clock();
if (!MANUAL) renderer.setAnimationLoop(() => { tick(Math.min(0.05, clock.getDelta())); renderer.render(scene, cam); });
selectHero(0);
