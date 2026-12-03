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

function retargetClip(clip) {
  const tracks = [];
  for (const t of clip.tracks) {
    const dot = t.name.lastIndexOf('.');
    const node = t.name.slice(0, dot), prop = t.name.slice(dot + 1);
    if (prop !== 'quaternion') continue;              // الدوران بس، مفيش إزاحة
    const to = BONE_MAP[node] || BONE_MAP_S[node];
    if (!to) continue;
    const nt = t.clone();
    nt.name = to + '.' + prop;
    tracks.push(nt);
  }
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
scene.fog = new THREE.Fog(0xf0c993, 14, 60);
const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
scene.add(new THREE.HemisphereLight(0xfff0d0, 0x9a7a50, 1.0));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
sun.position.set(-6, 10, 5); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 });
scene.add(sun);

const tl = new THREE.TextureLoader();
const dif = tl.load('assets/ground/sand_diff.webp'); dif.colorSpace = THREE.SRGBColorSpace;
const nor = tl.load('assets/ground/sand_nor.webp');
for (const t of [dif, nor]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10); }
const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48),
  new THREE.MeshStandardMaterial({ map: dif, normalMap: nor, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

FX.init(scene, cam);

let mixer, model, actions = {}, current = null, clipsRaw = {};
const LOOPS = { idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop' };
const ONCE = { sword: 'Sword_Attack', spell: 'Spell_Simple_Shoot', hit: 'Hit_Chest', death: 'Death01' };
const LABELS = { idle: 'وقفة', walk: 'مشي', jog: 'جري', sprint: 'سرعة', sword: 'ضربة سيف', spell: 'مهارة سحر', hit: 'إصابة', death: 'موت' };

function play(name, fade = 0.2) {
  const a = actions[name]; if (!a) return;
  const prev = current && actions[current];
  a.reset(); a.enabled = true;
  if (ONCE[name]) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
  else a.setLoop(THREE.LoopRepeat, Infinity);
  a.setEffectiveWeight(1).setEffectiveTimeScale(1);
  if (prev && prev !== a) prev.crossFadeTo(a, fade, false);
  a.play();
  current = name;
  document.querySelectorAll('#bar button').forEach(b => b.classList.toggle('on', b.dataset.k === name));
  document.getElementById('cur').textContent = LABELS[name];
  if (name === 'spell') later(spellFx, 380);
  if (name === 'sword') later(() => FX.sandPuff(front(1.3)), 300);
  if (name === 'hit') FX.spawnDamage(front(0.1, 1.9), 37, false);
  if (ONCE[name] && name !== 'death') {
    if (!MANUAL) clearTimeout(play._t);
    play._t = later(() => { if (current === name) play('idle', 0.25); }, a.getClip().duration * 1000 - 100);
  }
}
function front(d, y = 1.1) {
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(model.quaternion);
  return { x: model.position.x + f.x * d, y, z: model.position.z + f.z * d };
}
function spellFx() {
  const hand = model.getObjectByName('hand_r');
  const p = new THREE.Vector3(); if (hand) hand.getWorldPosition(p);
  FX.glow(p, 0x66aaff);
  later(() => { const e = front(3.2, 1.0); FX.explode(e); FX.glow(e, 0xff8844); FX.spawnDamage(e, 128, true); }, 350);
}

Promise.all([load('assets/models/ubc_male.glb'), load('assets/models/AnimationLibrary_Godot_Standard.gltf')]).then(([body, lib]) => {
  model = body.scene;
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3(), bb = new THREE.Box3();
  model.traverse(o => { if (o.isBone) bb.expandByPoint(o.getWorldPosition(v)); });
  const k = 1.9 / Math.max(0.05, bb.max.y - bb.min.y);
  const inner = new THREE.Group(); inner.add(model); scene.add(inner);
  model.scale.setScalar(k); model.updateMatrixWorld(true);
  const bb2 = new THREE.Box3();
  model.traverse(o => { if (o.isBone) bb2.expandByPoint(o.getWorldPosition(v)); });
  model.position.y = -bb2.min.y;
  model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  mixer = new THREE.AnimationMixer(model);
  const want = { ...LOOPS, ...ONCE };
  for (const [key, cn] of Object.entries(want)) {
    const c = lib.animations.find(x => x.name === cn);
    if (c) actions[key] = mixer.clipAction(retargetClip(c));
  }
  window.ANIM_READY = true;
  const bar = document.getElementById('bar');
  for (const key of Object.keys(LABELS)) {
    const b = document.createElement('button'); b.textContent = LABELS[key]; b.dataset.k = key;
    b.onclick = () => play(key); bar.appendChild(b);
  }
  const d = document.createElement('button'); d.textContent = 'عرض كامل'; d.onclick = demo; d.className = 'demo'; bar.appendChild(d);
  model = inner;
  inner.userData.hand = true;
  play('idle', 0);
}).catch(e => { document.getElementById('cur').textContent = 'فشل التحميل: ' + e.message; });

function demo() {
  const seq = [['idle', 1200], ['walk', 2200], ['jog', 2200], ['sprint', 2200], ['sword', 1800], ['spell', 2400], ['hit', 1500], ['death', 2500]];
  let t = 0;
  for (const [n, d] of seq) { later(() => play(n), t); t += d; }
  later(() => play('idle'), t + 300);
}
function tick(dt) {
  if (MANUAL) { simMs += dt * 1000; for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= simMs) { const t = timers.splice(i, 1)[0]; t.fn(); } }
  if (mixer) mixer.update(dt);
  camA += dt * 0.12;
  cam.position.set(Math.sin(camA) * 5.2, 1.7, Math.cos(camA) * 5.2);
  cam.lookAt(0, 1.0, 0);
  FX.update(dt);
}
window.ANIM = { play, demo, step(n, dt = 1 / 30) { for (let i = 0; i < n; i++) tick(dt); renderer.render(scene, cam); } };

let camA = 0.6, drag = null;
canvas.addEventListener('pointerdown', e => { drag = e.clientX; });
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointermove', e => { if (drag != null) { camA -= (e.clientX - drag) * 0.01; drag = e.clientX; } });
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
const clock = new THREE.Clock();
if (!MANUAL) renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta());
  if (drag != null) { if (mixer) mixer.update(dt); FX.update(dt); cam.position.set(Math.sin(camA) * 5.2, 1.7, Math.cos(camA) * 5.2); cam.lookAt(0, 1.0, 0); }
  else tick(dt);
  renderer.render(scene, cam);
});
