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
  if (name === 'sword') later(swordSlash, 280);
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

// ---------------------------------------------------------------- لبس البطل
// قطع لبس أصلية مصنوعة من نفس شبكة الجسم: بنقص مثلثات المنطقة، ننفخها شوية
// على الاتجاه العمودي، ونربطها بنفس الهيكل، فتتحرك مع الأنيميشن بالظبط.
function dressUp(root) {
  let body = null;
  root.traverse(o => { if (o.isSkinnedMesh && !body && o.geometry.attributes.position.count > 3000) body = o; });
  if (!body) { console.warn('dressUp: body mesh not found'); return; }
  const g = body.geometry, pos = g.attributes.position, nor = g.attributes.normal;
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const bones = body.skeleton.bones;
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
  const parts = {
    tunic: i => (is(i, /spine|clavicle/) && hh[i] > 0.5) || is(i, /upperarm/) || (is(i, /pelvis|thigh|calf/) && hh[i] > 0.31),
    pants: i => is(i, /pelvis|thigh|calf/) && hh[i] <= 0.31 && hh[i] > 0.15,
    boots: i => is(i, /calf|foot|ball/) && hh[i] <= 0.15,
    sash: i => is(i, /pelvis|spine_01/) && hh[i] > 0.505 && hh[i] < 0.565,
    wrap: i => is(i, /^head/) && hh[i] > 0.915,
    bracer: i => is(i, /lowerarm/) && hh[i] > 0.60 && hh[i] < 0.68,
  };
  const mats = {
    tunic: new THREE.MeshStandardMaterial({ color: 0x2f4d73, roughness: 1 }),
    pants: new THREE.MeshStandardMaterial({ color: 0xb89a66, roughness: 1 }),
    boots: new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.8 }),
    sash: new THREE.MeshStandardMaterial({ color: 0xe6dcc0, roughness: 0.9 }),
    wrap: new THREE.MeshStandardMaterial({ color: 0xe6dcc0, roughness: 0.95 }),
    bracer: new THREE.MeshStandardMaterial({ color: 0x5a3d22, roughness: 0.8 }),
  };
  const infl = { tunic: 0.011, pants: 0.0075, boots: 0.010, sash: 0.016, wrap: 0.022, bracer: 0.012 };
  const idx = g.index ? g.index.array : null;
  const tris = idx ? idx.length / 3 : n / 3;
  for (const key of Object.keys(parts)) {
    const f = parts[key];
    const P = [], N = [], SI = [], SW = [];
    for (let t = 0; t < tris; t++) {
      const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      if (!(f(a) && f(b) && f(c))) continue;
      for (const v of [a, b, c]) {
        const e = infl[key] * H;
        P.push(pos.getX(v) + nor.getX(v) * e, pos.getY(v) + nor.getY(v) * e, pos.getZ(v) + nor.getZ(v) * e);
        N.push(nor.getX(v), nor.getY(v), nor.getZ(v));
        SI.push(si.getX(v), si.getY(v), si.getZ(v), si.getW(v));
        SW.push(sw.getX(v), sw.getY(v), sw.getZ(v), sw.getW(v));
      }
    }
    if (!P.length) { console.log('dressUp: empty', key); continue; }
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    ng.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    ng.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    ng.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    const m = new THREE.SkinnedMesh(ng, mats[key]);
    m.bind(body.skeleton, body.bindMatrix);
    m.castShadow = true; m.frustumCulled = false;
    body.parent.add(m);
    console.log('dressUp', key, P.length / 9, 'tris');
  }
}

// سيف منحني (شكل أصلي): نصل مسحوب من منحنى + حرس + قبضة
function makeSword(hand) {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, 0); shape.lineTo(0.045, 0);
  shape.quadraticCurveTo(0.075, 0.55, 0.15, 0.92);
  shape.lineTo(0.10, 0.96);
  shape.quadraticCurveTo(0.0, 0.62, -0.0, 0.0);
  const bg = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false });
  bg.translate(-0.03, 0, -0.006);
  const blade = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: 0xcfd6dc, metalness: 0.9, roughness: 0.28 }));
  blade.position.y = 0.16;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.025, 0.045), new THREE.MeshStandardMaterial({ color: 0xc9a043, metalness: 0.8, roughness: 0.4 }));
  guard.position.y = 0.16;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0x4a2f1b, roughness: 0.9 }));
  grip.position.y = 0.08;
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshStandardMaterial({ color: 0xc9a043, metalness: 0.8, roughness: 0.4 }));
  pom.position.y = -0.005;
  g.add(blade, guard, grip, pom);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.name = 'sword';
  const ws = new THREE.Vector3(); hand.getWorldScale(ws);
  g.scale.setScalar(1 / ws.x);
  // القبضة في كف اليد: نضبط الاتجاه بالتجربة
  g.position.set(0, 0, 0);
  g.userData.ws = ws.x;
  hand.add(g);
  return g;
}

// ---------------------------------------------------------------- مؤثرات (جزيئات دائرية ناعمة)
const softTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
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
function swordSlash() {
  // أثر لامع من طرف النصل طول الضربة
  const sw = model.getObjectByName('sword');
  const tip = new THREE.Vector3(), mid = new THREE.Vector3();
  task(0.42, () => {
    if (!sw) return;
    sw.updateWorldMatrix(true, false);
    tip.set(0.1, 0.98, 0); sw.localToWorld(tip);
    mid.set(0.07, 0.6, 0); sw.localToWorld(mid);
    for (let i = 0; i < 4; i++) {
      const k = i / 4;
      puff({ x: tip.x + (mid.x - tip.x) * k * 0.7, y: tip.y + (mid.y - tip.y) * k * 0.7, z: tip.z + (mid.z - tip.z) * k * 0.7 },
        { x: rnd(-0.3, 0.3), y: rnd(-0.2, 0.4), z: rnd(-0.3, 0.3) }, rnd(0.25, 0.45), rnd(0.22, 0.34), 0xffc860, 0.3, 3);
    }
  });
  shake = 0.05;
  // غبار رملي تحت الضربة
  const gnd = front(1.4, 0.05);
  for (let i = 0; i < 10; i++) puff(gnd, { x: rnd(-1, 1), y: rnd(0.2, 0.9), z: rnd(-1, 1) }, rnd(0.5, 0.9), rnd(0.35, 0.6), 0xcfa66a, 2.2, 2.0, -0.2);
}
function spellFx() {
  const hand = model.getObjectByName('hand_r');
  const hp = new THREE.Vector3(); if (hand) hand.getWorldPosition(hp);
  const orb = sprite(true); orb.visible = true; orb.material.color.set(0x7fb8ff);
  const core = sprite(true); core.visible = true; core.material.color.set(0xffffff);
  task(0.35, u => { orb.position.copy(hp); core.position.copy(hp); orb.scale.setScalar(0.2 + u * 0.7); core.scale.setScalar(0.08 + u * 0.22); orb.material.opacity = 0.5 + u * 0.5; },
    () => {
      const tgt = front(3.0, 1.0);
      const from = hp.clone();
      task(0.32, u2 => {
        const x = from.x + (tgt.x - from.x) * u2, y = from.y + (tgt.y - from.y) * u2, z = from.z + (tgt.z - from.z) * u2;
        orb.position.set(x, y, z); core.position.set(x, y, z);
        for (let i = 0; i < 3; i++) puff({ x, y, z }, { x: rnd(-0.4, 0.4), y: rnd(-0.4, 0.4), z: rnd(-0.4, 0.4) }, rnd(0.25, 0.45), rnd(0.18, 0.3), i % 2 ? 0x7fb8ff : 0xb9e0ff, 0.2, 2);
      }, () => {
        scene.remove(orb); scene.remove(core);
        // انفجار: موجة أرضية + شرر + دخان + رقم ضرر
        const rg = new THREE.RingGeometry(0.2, 0.34, 48);
        const rm = new THREE.MeshBasicMaterial({ color: 0xaad4ff, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
        const ring = new THREE.Mesh(rg, rm); ring.rotation.x = -Math.PI / 2; ring.position.set(tgt.x, 0.06, tgt.z); scene.add(ring);
        task(0.5, u3 => { ring.scale.setScalar(1 + u3 * 7); rm.opacity = (1 - u3); }, () => { scene.remove(ring); rg.dispose(); rm.dispose(); });
        for (let i = 0; i < 46; i++) {
          const a = rnd(0, Math.PI * 2), sp = rnd(1.5, 5.5);
          puff(tgt, { x: Math.cos(a) * sp, y: rnd(0.5, 4.5), z: Math.sin(a) * sp }, rnd(0.4, 0.9), rnd(0.1, 0.26), i % 3 ? 0x8fc6ff : 0xffffff, 0.3, 2.2, 6);
        }
        for (let i = 0; i < 12; i++) puff({ x: tgt.x, y: 0.2, z: tgt.z }, { x: rnd(-2, 2), y: rnd(0.3, 1.4), z: rnd(-2, 2) }, rnd(0.7, 1.2), rnd(0.5, 0.9), 0xcfa66a, 2.4, 2.0, -0.1);
        FX.spawnDamage(tgt, 128, true);
        shake = 0.12;
      });
    });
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
  dressUp(model);
  const handR = model.getObjectByName('hand_r'); if (handR) makeSword(handR);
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
  camT += dt; camA = camBase + Math.sin(camT * 0.35) * 0.4;
  cam.position.set(Math.sin(camA) * 7.2, 1.8, Math.cos(camA) * 7.2);
  cam.lookAt(0, 1.0, 1.2);
  FX.update(dt); vfxUpdate(dt);
  if (shake > 0) { shake = Math.max(0, shake - dt * 0.4); cam.position.x += rnd(-shake, shake); cam.position.y += rnd(-shake, shake); }
}
window.ANIM = { play, demo, step(n, dt = 1 / 30) { for (let i = 0; i < n; i++) tick(dt); renderer.render(scene, cam); } };

let camBase = -Math.PI / 2, camT = 0, camA = camBase, drag = null;
canvas.addEventListener('pointerdown', e => { drag = e.clientX; });
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointermove', e => { if (drag != null) { camBase -= (e.clientX - drag) * 0.01; drag = e.clientX; } });
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
const clock = new THREE.Clock();
if (!MANUAL) renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta());
  if (drag != null) { if (mixer) mixer.update(dt); FX.update(dt); cam.position.set(Math.sin(camBase) * 7.2, 1.8, Math.cos(camBase) * 7.2); cam.lookAt(0, 1.0, 1.2); }
  else tick(dt);
  renderer.render(scene, cam);
});
