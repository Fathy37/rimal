// رمال 3D: الفارس الصحراوي — Quaternius UBC + UAL على نفس الريج، من غير ريتارجت.
// Three.js MIT، الموديل والأنيميشن Quaternius CC0 (انظر CREDITS.md).
import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const load = url => new Promise((res, rej) => loader.load(url, res, undefined, rej));

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe6c393);
scene.fog = new THREE.Fog(0xe6c393, 26, 150);

const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 600);
cam.position.set(2.4, 1.7, 3.6);
const camTarget = new THREE.Vector3(0, 1.0, 0);

// ---------- المشهد الصحراوي ----------
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(600, 600),
  new THREE.MeshStandardMaterial({ color: 0xc79a5f, roughness: 1, metalness: 0 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// كثبان بعيدة
for (let i = 0; i < 7; i++) {
  const d = new THREE.Mesh(
    new THREE.SphereGeometry(26 + Math.random() * 22, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: i % 2 ? 0xd2a86b : 0xc0904f, roughness: 1 })
  );
  const a = (i / 7) * Math.PI * 2 + 0.4;
  d.position.set(Math.cos(a) * (70 + Math.random() * 40), -6, Math.sin(a) * (70 + Math.random() * 40));
  d.scale.y = 0.16 + Math.random() * 0.1;
  scene.add(d);
}

const sun = new THREE.DirectionalLight(0xffd39a, 2.6);
sun.position.set(-16, 9, 14);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -14; sun.shadow.camera.right = 14;
sun.shadow.camera.top = 14; sun.shadow.camera.bottom = -14;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 60;
sun.shadow.bias = -0.0006;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xffe2b8, 0x8a6440, 0.55));
const rim = new THREE.DirectionalLight(0xffb673, 0.8);
rim.position.set(12, 5, -14);
scene.add(rim);

// ---------- الموديل ----------
const [rangerG, ual1, ual2, cutlassG] = await Promise.all([
  load('assets/models/moc_Male_Ranger.glb'),
  load('assets/models/ual1.glb'),
  load('assets/models/ual2.glb'),
  load('assets/models/w_cutlass.glb').catch(() => null),
]);

const model = rangerG.scene;
model.updateMatrixWorld(true);
let bb = new THREE.Box3().setFromObject(model);
const rawH = bb.max.y - bb.min.y;
const S = 1.8 / rawH;                      // الموديل جاي بالسنتيمتر
model.scale.setScalar(S);
model.updateMatrixWorld(true);
bb = new THREE.Box3().setFromObject(model);
model.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
model.traverse(o => {
  if (o.isMesh) {
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    if (/Head_Hood/i.test(o.name)) o.visible = false;
  }
});
scene.add(model);

// باليت صحراوي: بنبدّل لون الماتيريال، الخريطة الأصلية بتفضل
const PALETTE = [
  [/Hood/i, 0xb08553],
  [/Body_Belt|Belt/i, 0x5d3d22],
  [/Bracer|Pauldron/i, 0x6b4526],
  [/Boots/i, 0x4a2f19],
  [/Legs/i, 0xa8794a],
  [/Arms/i, 0xb08553],
  [/Body/i, 0xb08553],
];
model.traverse(o => {
  if (!o.isMesh || !o.material) return;
  const skin = /Face|Eye|Hair/i.test(o.name);
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  o.material = mats.map(m => {
    let col = 0xb98f5d;
    for (const [re, c] of PALETTE) if (re.test(o.name)) { col = c; break; }
    return new THREE.MeshStandardMaterial({
      map: skin ? (m.map || null) : null,
      color: skin ? 0xffffff : col,
      roughness: skin ? 0.65 : 0.92, metalness: 0.0,
    });
  });
  if (o.material.length === 1) o.material = o.material[0];
});

// عمامة على الراس
const head = model.getObjectByName('head') || model.getObjectByName('Head');
const chest = model.getObjectByName('spine_03') || model.getObjectByName('spine_02');
const clothMat = new THREE.MeshStandardMaterial({ color: 0xc2a172, roughness: 1, side: THREE.DoubleSide });
const turban = new THREE.Group();
const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58), clothMat);
const wrap1 = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.19, 8, 22), clothMat);
wrap1.rotation.set(Math.PI / 2 + 0.16, 0, 0.1); wrap1.position.y = -0.30;
const wrap2 = new THREE.Mesh(new THREE.TorusGeometry(0.70, 0.15, 8, 22), clothMat);
wrap2.rotation.set(Math.PI / 2 - 0.12, 0, -0.12); wrap2.position.y = -0.05;
turban.add(cap); turban.add(wrap1); turban.add(wrap2);
turban.traverse(o => { if (o.isMesh) o.castShadow = true; });
scene.add(turban);
const veil = new THREE.Mesh(
  new THREE.CylinderGeometry(0.088, 0.115, 0.20, 18, 1, true),
  new THREE.MeshStandardMaterial({ color: 0xbf9d6d, roughness: 1, side: THREE.DoubleSide })
);
veil.castShadow = true;
scene.add(veil);
const tail = new THREE.Mesh(
  new THREE.ConeGeometry(0.30, 0.46, 20, 1, true),
  new THREE.MeshStandardMaterial({ color: 0xb9976a, roughness: 1, side: THREE.DoubleSide })
);
tail.castShadow = true;
scene.add(tail);

// سيف في إيد hand_r
const hand = model.getObjectByName('hand_r');
let swordWrap = null;
if (cutlassG && hand) {
  const sword = cutlassG.scene;
  sword.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const inner = new THREE.Group();
  inner.add(sword);
  const sb = new THREE.Box3().setFromObject(sword);
  const sz = sb.getSize(new THREE.Vector3());
  if (sz.y >= sz.x && sz.y >= sz.z) inner.rotation.set(0, 0, 0);
  else if (sz.x >= sz.z) inner.rotation.set(0, 0, Math.PI / 2);
  else inner.rotation.set(-Math.PI / 2, 0, 0);
  inner.updateMatrixWorld(true);
  const sb2 = new THREE.Box3().setFromObject(inner);
  const grip = new THREE.Vector3((sb2.min.x + sb2.max.x) / 2, sb2.min.y + (sb2.max.y - sb2.min.y) * 0.12, (sb2.min.z + sb2.max.z) / 2);
  inner.position.sub(grip);
  inner.position.y += 0.05;
  swordWrap = new THREE.Group();
  swordWrap.add(inner);
  swordWrap.scale.setScalar(1 / S);
  swordWrap.rotation.set(0.75, 0, 0);
  hand.add(swordWrap);
}

// ---------- أنيميشن ----------
const mixer = new THREE.AnimationMixer(model);
const clips = new Map();
for (const c of [...ual2.animations, ...ual1.animations]) if (!clips.has(c.name)) clips.set(c.name, c);
const actions = {};
let current = null;
function play(name, fade = 0.22) {
  const clip = clips.get(name);
  if (!clip) return false;
  if (!actions[name]) actions[name] = mixer.clipAction(clip);
  const a = actions[name];
  a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.enabled = true; a.setEffectiveWeight(1);
  if (current && current !== a) { a.crossFadeFrom(current, fade, false); }
  a.play();
  current = a;
  for (const b of document.querySelectorAll('#bar button')) b.classList.toggle('on', b.dataset.clip === name);
  return true;
}
const first = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_Combo', 'Sword_Heavy_Combo'];
const labels = {
  Idle_Loop: 'وقوف', Walk_Loop: 'مشي', Jog_Fwd_Loop: 'جري',
  Sword_Regular_A: 'ضربة أ', Sword_Regular_B: 'ضربة ب',
  Sword_Regular_Combo: 'سلسلة', Sword_Heavy_Combo: 'ضربة تقيلة',
};
const bar = document.getElementById('bar');
for (const n of first) {
  if (!clips.has(n)) continue;
  const b = document.createElement('button');
  b.textContent = labels[n] || n; b.dataset.clip = n;
  b.onclick = () => play(n);
  bar.appendChild(b);
}
play(clips.has('Idle_Loop') ? 'Idle_Loop' : 'Jog_Fwd_Loop');

// ---------- ديكور ----------
const decorNames = ['palm', 'palm_a', 'palm_b', 'rock', 'boulder', 'dead_tree', 'scrub', 'grass_tuft'];
const decor = {};
await Promise.all(decorNames.map(async n => {
  try { decor[n] = (await load('assets/models/' + n + '.glb')).scene; } catch (e) { }
}));
function place(name, x, z, sc, rotY) {
  const src = decor[name];
  if (!src) return;
  const o = src.clone(true);
  o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  o.position.set(x, 0, z);
  o.rotation.y = rotY;
  o.scale.multiplyScalar(sc);
  scene.add(o);
}
const palms = ['palm', 'palm_a', 'palm_b'];
const spots = [[-4.2, -3.5, 1.15], [4.6, -4.8, 1.0], [-7.5, 2.5, 0.9], [7.2, 3.4, 1.25], [-2.4, -9, 0.85], [10.5, -1.5, 1.05]];
spots.forEach(([x, z, sc], i) => place(palms[i % 3], x, z, sc, Math.random() * 6.28));
[[-2.6, 1.2, 0.9], [3.1, 0.4, 0.7], [-5.2, -1.8, 1.2], [5.6, -2.2, 0.8], [0.6, -4.5, 0.6]].forEach(([x, z, sc], i) =>
  place(i % 3 === 0 ? 'boulder' : 'rock', x, z, sc, Math.random() * 6.28));
[[-8, -6, 1], [9, 5, 0.9]].forEach(([x, z, sc]) => place('dead_tree', x, z, sc, Math.random() * 6.28));
for (let i = 0; i < 22; i++) {
  const a = Math.random() * 6.28, r = 2 + Math.random() * 16;
  place('scrub', Math.cos(a) * r, Math.sin(a) * r, 0.3 + Math.random() * 0.45, Math.random() * 6.28);
}

// ---------- حلقة الرسم ----------
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  cam.aspect = w / h; cam.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const clock = new THREE.Clock();
let orbit = 0;
const tmp = new THREE.Vector3();
function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  mixer.update(dt);
  orbit += dt * 0.12;
  cam.position.set(Math.sin(orbit) * 0.55 + 0.95, 1.5, Math.cos(orbit) * 0.55 + 2.05);
  cam.lookAt(camTarget);
  if (head) {
    head.getWorldPosition(tmp);
    turban.position.set(tmp.x, tmp.y + 0.135, tmp.z);
    turban.scale.set(0.132, 0.098, 0.132);
    turban.rotation.y = model.rotation.y;
    tail.position.set(tmp.x - 0.06, tmp.y + 0.05, tmp.z - 0.11);
    tail.rotation.set(0.25, 0, 0.12);
    tail.scale.set(1, 1, 1);
  }
  renderer.render(scene, cam);
  requestAnimationFrame(tick);
}
tick();

window.RD = {
  play,
  clips: [...clips.keys()],
  tuneSword(pos, rot, sc) {
    if (!swordWrap) return 'no sword';
    if (pos) swordWrap.position.set(pos[0], pos[1], pos[2]);
    if (rot) swordWrap.rotation.set(rot[0] * Math.PI / 180, rot[1] * Math.PI / 180, rot[2] * Math.PI / 180);
    if (sc) swordWrap.scale.setScalar(sc / S);
    return 'ok';
  },
  info() {
    const b = new THREE.Box3().setFromObject(model);
    return { rawH: +rawH.toFixed(2), S: +S.toFixed(4), min: b.min.toArray().map(v => +v.toFixed(2)), max: b.max.toArray().map(v => +v.toFixed(2)), hasHand: !!hand, sword: !!swordWrap, meshes: (() => { const a = []; model.traverse(o => { if (o.isMesh) a.push(o.name); }); return a; })() };
  },
  cam(p, t) { cam.position.set(p[0], p[1], p[2]); if (t) camTarget.set(t[0], t[1], t[2]); },
  noOrbit(v) { orbit = 0; window.__noOrbit = v; },
};
