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

// ================================================================ الأبطال الثمانية
const M = (color, rough = 0.9, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
const GLOW = (color) => M(color, 0.4, 0, { emissive: color, emissiveIntensity: 1.2 });

// نوع الجسم + تفاصيل اللبس + السلاح + المهارات (النص من ورقة التصميم، الباقي مقترح مننا)
const HEROES = [
  { id: 'sidra', name: 'سدرة', role: 'حماية', body: 'female',
    look: { tunic: 0x3f5f45, pants: 0x4a3a2a, boots: 0x2e2218, sash: 0xc9a043, wrap: 0x8a6a2a, hem: 0.30, sleeves: false, head: 'none' },
    gear: ['pauldrons:0xc9a043', 'shield:0xc9a043', 'mace'],
    skills: [
      { n: 'ضربة درع', d: 'ضربة قريبة بالدرع تدفع العدو.', clip: 'Punch_Jab', fx: 'shockwave', c: 0xf3d27a },
      { n: 'جدار الشوك', d: 'تستفز الأعداء ناحيتها وترد جزء من الضرر عليهم. (من ورقة التصميم)', clip: 'Interact', fx: 'thorns', c: 0x6fae4a, sig: true },
      { n: 'صرخة التحدي', d: 'موجة تجبر اللي حواليها يركزوا عليها.', clip: 'Spell_Simple_Shoot', fx: 'shout', c: 0xe0603a },
    ] },
  { id: 'nimr', name: 'نمر', role: 'ضرر قريب', body: 'male',
    look: { tunic: 0x8a4a22, pants: 0x3b2c20, boots: 0x2a1c12, sash: 0xd9a441, wrap: 0x5a2e14, hem: 0.34, sleeves: false, head: 'band' },
    gear: ['dagger2'],
    skills: [
      { n: 'مخلب', d: 'ضربة سريعة بنصلين.', clip: 'Punch_Cross', fx: 'slashfast', c: 0xffb347 },
      { n: 'انقضاض', d: 'يقفز على هدف ويشلّه ثانية ونص. (من ورقة التصميم)', clip: 'Jump_Start', fx: 'pounce', c: 0xffd27a, sig: true },
      { n: 'عاصفة مخالب', d: 'ثلاث ضربات متتالية حوالين نفسه.', clip: 'Sword_Attack', fx: 'flurry', c: 0xffa040 },
    ] },
  { id: 'hilan', name: 'هيلان', role: 'ضرر قريب، اغتيال', body: 'female',
    look: { tunic: 0x2d2540, pants: 0x1f1a2c, boots: 0x15121c, sash: 0x7a3a8a, wrap: 0x2d2540, hem: 0.22, sleeves: true, head: 'hood' },
    gear: ['dagger'],
    skills: [
      { n: 'طعنة', d: 'طعنة سريعة.', clip: 'Punch_Jab', fx: 'slashfast', c: 0xc77dff },
      { n: 'ظل', d: 'يختفي ويطعن من الضهر، والضرر أكبر لو الهدف مشلول أو مستفز. (من ورقة التصميم)', clip: 'Roll', fx: 'shadow', c: 0x9a5bd6, sig: true },
      { n: 'قنبلة دخان', d: 'دخان يخبّيها لثواني.', clip: 'Interact', fx: 'smoke', c: 0x4a4258 },
    ] },
  { id: 'shihab', name: 'شهاب', role: 'ضرر بعيد', body: 'male',
    look: { tunic: 0xa78a58, pants: 0x5a4a32, boots: 0x3a2a1c, sash: 0x7a3a22, wrap: 0xe6dcc0, hem: 0.30, sleeves: true, head: 'turban' },
    gear: ['bow', 'quiver'],
    skills: [
      { n: 'سهم', d: 'سهم سريع على هدف واحد.', clip: 'Pistol_Shoot', fx: 'arrow', c: 0xffe9a8 },
      { n: 'سهم مخترق', d: 'سهم يعدّي من صف أعداء كاملين. (من ورقة التصميم)', clip: 'Pistol_Shoot', fx: 'pierce', c: 0xfff2c0, sig: true },
      { n: 'وابل سهام', d: 'مطر سهام على منطقة.', clip: 'Spell_Simple_Shoot', fx: 'volley', c: 0xffe9a8 },
    ] },
  { id: 'marjana', name: 'مرجانة', role: 'سحر نار', body: 'female',
    look: { tunic: 0xa8321f, pants: 0x7a2418, boots: 0x3a1a12, sash: 0xf0b03a, wrap: 0xf0b03a, hem: 0.10, sleeves: true, head: 'band' },
    gear: ['staff:0xff6a2a'],
    skills: [
      { n: 'كرة نار', d: 'كرة نار على هدف.', clip: 'Spell_Simple_Shoot', fx: 'bolt', c: 0xff7a2a },
      { n: 'أرض محروقة', d: 'بقعة على الأرض تحرق كل اللي واقف فيها كذا ثانية. (من ورقة التصميم)', clip: 'Spell_Simple_Shoot', fx: 'firepatch', c: 0xff6a1a, sig: true },
      { n: 'نيزك', d: 'نيزك ينزل من السما ويفجّر المنطقة.', clip: 'Spell_Simple_Shoot', fx: 'meteor', c: 0xff4a10 },
    ] },
  { id: 'ghaym', name: 'غيم', role: 'سحر تحكم', body: 'male',
    look: { tunic: 0x2f6b75, pants: 0x234f58, boots: 0x1c2e32, sash: 0xd8e6ea, wrap: 0x2f6b75, hem: 0.10, sleeves: true, head: 'hood' },
    gear: ['staff:0x5ac8ff'],
    skills: [
      { n: 'برق', d: 'شرارة برق سريعة.', clip: 'Spell_Simple_Shoot', fx: 'bolt', c: 0xbfe8ff },
      { n: 'مطر ثقيل', d: 'منطقة تبطّأ الأعداء وتبلّلهم، والمبلّل ياخد ضرر زيادة من النار. (من ورقة التصميم)', clip: 'Spell_Simple_Shoot', fx: 'rain', c: 0x6ab8ff, sig: true },
      { n: 'ضباب', d: 'ضباب يقلل الرؤية.', clip: 'Interact', fx: 'fog', c: 0xdce8ee },
    ] },
  { id: 'noura', name: 'نورة', role: 'دعم وعلاج', body: 'female',
    look: { tunic: 0xf0e8d4, pants: 0xe0d4b4, boots: 0x8a6a3a, sash: 0x3fae8a, wrap: 0xf0e8d4, hem: 0.08, sleeves: true, head: 'band' },
    gear: ['staff:0x6affc0'],
    skills: [
      { n: 'شعاع نور', d: 'شعاع صغير يضرر الأعداء.', clip: 'Spell_Simple_Shoot', fx: 'bolt', c: 0xfff2a0 },
      { n: 'نبع', d: 'علاج على مدة لمنطقة، ودرع مؤقت على حليف واحد. (من ورقة التصميم)', clip: 'Interact', fx: 'spring', c: 0x6affc0, sig: true },
      { n: 'درع', d: 'درع واقي يحمي حليف.', clip: 'Spell_Simple_Shoot', fx: 'bubble', c: 0x8fe8ff },
    ] },
  { id: 'qaddar', name: 'قدار', role: 'دعم وتعزيز', body: 'male',
    look: { tunic: 0x7a2a22, pants: 0x3b2a20, boots: 0x2a1c12, sash: 0xe0b040, wrap: 0xe0b040, hem: 0.28, sleeves: false, head: 'turban' },
    gear: ['drum', 'pauldrons:0xe0b040'],
    skills: [
      { n: 'ضربة طبل', d: 'ضربة طبل تدّي الفريق دفعة بسيطة.', clip: 'Punch_Cross', fx: 'drumhit', c: 0xffd060 },
      { n: 'طبل الحرب', d: 'يزوّد سرعة وضرر الفريق القريب منه. (من ورقة التصميم)', clip: 'Interact', fx: 'warDrum', c: 0xffc040, sig: true },
      { n: 'هتاف', d: 'هتاف يرفع معنويات الفريق ويحمّسه.', clip: 'Spell_Simple_Shoot', fx: 'cheer', c: 0xffa030 },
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
  const infl = { tunic: 0.011, pants: 0.0075, boots: 0.010, sash: 0.016, wrap: L.head === 'hood' ? 0.03 : 0.022 };
  const idx = g.index ? g.index.array : null;
  const tris = idx ? idx.length / 3 : n / 3;
  for (const key of Object.keys(P)) {
    const f = P[key];
    const A = [], Nn = [], SI = [], SW = [];
    for (let t = 0; t < tris; t++) {
      const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      if (!(f(a) && f(b) && f(c))) continue;
      for (const v of [a, b, c]) {
        const e = infl[key] * H;
        A.push(pos.getX(v) + nor.getX(v) * e, pos.getY(v) + nor.getY(v) * e, pos.getZ(v) + nor.getZ(v) * e);
        Nn.push(nor.getX(v), nor.getY(v), nor.getZ(v));
        SI.push(si.getX(v), si.getY(v), si.getZ(v), si.getW(v));
        SW.push(sw.getX(v), sw.getY(v), sw.getZ(v), sw.getW(v));
      }
    }
    if (!A.length) continue;
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.Float32BufferAttribute(A, 3));
    ng.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    ng.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    ng.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    const m = new THREE.SkinnedMesh(ng, mats[key]);
    m.bind(body.skeleton, body.bindMatrix);
    m.castShadow = true; m.frustumCulled = false;
    body.parent.add(m);
  }
}

// ---- قطع مربوطة على العظام (مصنوعة بالكود، مقاس بالمتر) ----
function attach(boneName, obj, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const b = model.getObjectByName(boneName); if (!b) return null;
  const ws = new THREE.Vector3(); b.getWorldScale(ws);
  const h = new THREE.Group(); h.scale.setScalar(1 / ws.x);
  h.position.set(pos[0] / ws.x, pos[1] / ws.x, pos[2] / ws.x);
  h.rotation.set(rot[0], rot[1], rot[2]);
  h.add(obj); b.add(h);
  obj.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return h;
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
  if (heroRoot) { scene.remove(heroRoot); heroRoot = null; }
  actions = {}; mixer = null; current = null;
}
async function selectHero(i) {
  ready = false; heroIdx = i;
  const H = HEROES[i];
  document.querySelectorAll('#heroes button').forEach((b, k) => b.classList.toggle('on', k === i));
  document.getElementById('hname').textContent = H.name + ' · ' + H.role;
  const [body, lib] = await Promise.all([load('assets/models/ubc_' + H.body + '.glb'), libAnims ? Promise.resolve(libAnims) : load('assets/models/AnimationLibrary_Godot_Standard.gltf')]);
  libAnims = lib;
  if (heroIdx !== i) return;
  clearHero();
  const m = body.scene; model = m;
  m.updateMatrixWorld(true);
  const v = new THREE.Vector3(), bb = new THREE.Box3();
  m.traverse(o => { if (o.isBone) bb.expandByPoint(o.getWorldPosition(v)); });
  const k = (H.body === 'female' ? 1.8 : 1.92) / Math.max(0.05, bb.max.y - bb.min.y);
  m.scale.setScalar(k); m.updateMatrixWorld(true);
  const bb2 = new THREE.Box3(); m.traverse(o => { if (o.isBone) bb2.expandByPoint(o.getWorldPosition(v)); });
  m.position.y = -bb2.min.y;
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  dressUp(m, H.look);
  heroRoot = new THREE.Group(); heroRoot.add(m); scene.add(heroRoot);
  for (const g of H.gear) buildGear(g);
  mixer = new THREE.AnimationMixer(m);
  const need = new Set(['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop']); H.skills.forEach(s => need.add(s.clip));
  for (const cn of need) { const c = lib.animations.find(x => x.name === cn); if (c) actions[cn] = mixer.clipAction(retargetClip(c)); }
  buildSkillButtons(H);
  play('Idle_Loop', 0);
  document.getElementById('sdesc').textContent = 'اختار مهارة';
  ready = true;
}
function buildSkillButtons(H) {
  const bar = document.getElementById('skills'); bar.innerHTML = '';
  H.skills.forEach((s, i) => {
    const b = document.createElement('button'); b.textContent = (s.sig ? '★ ' : '') + s.n; b.onclick = () => cast(i); bar.appendChild(b);
  });
  for (const [k, lab] of [['Walk_Loop', 'مشي'], ['Jog_Fwd_Loop', 'جري'], ['Idle_Loop', 'وقفة']]) {
    const b = document.createElement('button'); b.textContent = lab; b.className = 'mv'; b.onclick = () => play(k); bar.appendChild(b);
  }
}
function play(name, fade = 0.2) {
  const a = actions[name]; if (!a) return;
  const once = !/_Loop$/.test(name);
  const prev = current && actions[current];
  a.reset(); a.enabled = true;
  if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } else a.setLoop(THREE.LoopRepeat, Infinity);
  a.setEffectiveWeight(1).setEffectiveTimeScale(1);
  if (prev && prev !== a) prev.crossFadeTo(a, fade, false);
  a.play(); current = name;
  if (once) { const my = a; later(() => { if (current === name) play('Idle_Loop', 0.25); }, Math.max(400, a.getClip().duration * 1000 - 100)); }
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

const FXS = {
  shockwave(c) { later(() => { const p = front(1.3, 0.8); ringGround(p, c, 3, 0.4); burstAt(p, c, 14, 2.5); dust(p, 6); shake = 0.05; numberAt(3.0, 48); }, 300); },
  thorns(c) { later(() => {
      for (let i = -3; i <= 3; i++) { const cone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.0, 7), M(0x6a8a3a, 0.9)); cone.position.set(i * 0.38, -0.5, 2.0); cone.rotation.z = i * 0.06; cone.castShadow = true; scene.add(cone);
        const delay = Math.abs(i) * 0.04; task(0.6 + delay, u => { const k = Math.max(0, (u * (0.6 + delay) - delay) / 0.3); cone.position.y = -0.5 + Math.min(1, k) * 0.9; }, null);
        later(() => { }, 0); setTimeout(() => scene.remove(cone), MANUAL ? 0 : 3400); if (MANUAL) later(() => scene.remove(cone), 3400); }
      ringGround(V3(0, 0, 2.0), c, 5, 0.6); for (const z of [3.0, 4.6]) { const p = V3(0, 1.9, z); task(1.6, () => puff({ x: p.x + rnd(-0.2, 0.2), y: p.y, z: p.z + rnd(-0.2, 0.2) }, { x: 0, y: 0.5, z: 0 }, 0.5, 0.2, 0xff5a3a, 0.3, 2)); }
      later(() => { numberAt(3.0, 22); numberAt(4.6, 22); }, 900); shake = 0.06; }, 350); },
  shout(c) { later(() => { for (let i = 0; i < 3; i++) later(() => ringGround(heroRoot.position, c, 8, 0.7, 0.08 + i * 0.01), i * 160); aura(c, 0.6, 0.6, 2, 4); shake = 0.07; }, 300); },
  slashfast(c) { slashTrail(c, 0.3); later(() => { const p = front(1.2, 1.2); burstAt(p, c, 10, 2.5, 3, 0.18); numberAt(3.0, 31); }, 250); },
  pounce(c) {
    const z0 = heroRoot.position.z;
    later(() => { const t0 = 0.36; task(t0, u => { heroRoot.position.z = z0 + (2.4 - 0.0) * u; heroRoot.position.y = Math.sin(u * Math.PI) * 0.9; puff(V3(0, 0.8 + heroRoot.position.y, heroRoot.position.z), { x: 0, y: 0, z: -1 }, 0.3, 0.3, c, 0.3, 2); },
      () => { heroRoot.position.y = 0; const p = V3(0, 0.5, 3.0); dust(p, 10); ringGround(p, c, 4, 0.4); burstAt(V3(0, 1.1, 3.0), c, 16, 3, 5); numberAt(3.0, 64, true); stars(V3(0, 2.1, 3.0)); shake = 0.1; later(() => { task(0.45, u => { heroRoot.position.z = 2.4 * (1 - u); }, null); }, 1600); }); }, 550); },
  flurry(c) { for (let i = 0; i < 3; i++) later(() => { slashTrail(c, 0.25, i % 2 ? 'l' : 'r'); const p = V3((i - 1) * 0.5, 1.2, 1.0); burstAt(p, c, 8, 2, 3, 0.16); dust(front(1.2), 3); numberAt(3.0, 24 + i * 6); shake = 0.04; }, 280 + i * 330); },
  shadow(c) {
    later(() => { setAlpha(0.15); burstAt(V3(0, 1, 0), c, 24, 2.5, 0, 0.3); for (let i = 0; i < 14; i++) puff(V3(rnd(-0.4, 0.4), rnd(0.2, 1.8), rnd(-0.3, 0.3)), { x: 0, y: 0.4, z: 0 }, 0.9, 0.5, c, 1.6, 1); }, 120);
    later(() => { heroRoot.position.z = 3.6; heroRoot.rotation.y = Math.PI; setAlpha(0.15); burstAt(V3(0, 1, 3.6), c, 24, 2.5, 0, 0.3); }, 700);
    later(() => { setAlpha(1); slashTrail(c, 0.3); burstAt(V3(0, 1.3, 3.2), 0xffffff, 18, 3.5, 3); numberAt(3.0, 142, true); shake = 0.09; }, 1000);
    later(() => { task(0.4, u => { heroRoot.position.z = 3.6 * (1 - u); }, () => { heroRoot.rotation.y = 0; }); }, 2200); },
  smoke(c) { later(() => { for (let i = 0; i < 40; i++) { const p = puffN(V3(rnd(-0.6, 0.6), rnd(0.1, 1.6), rnd(-0.6, 0.6)), c); } setAlpha(0.35); later(() => setAlpha(1), 2200); }, 300); },
  arrow(c) { later(() => { arrowMesh(handPos('l'), T1(), 0.28, c, () => { burstAt(T1(), c, 12, 2.5, 4); numberAt(3.0, 45); }); }, 380); },
  pierce(c) { later(() => { const from = handPos('l'), hit = new Set(); arrowMesh(from, V3(0, 1.2, 6.5), 0.55, c, null, p => { for (const z of [3.0, 4.6]) if (!hit.has(z) && p.z >= z) { hit.add(z); burstAt(V3(0, 1.2, z), c, 14, 3, 4); numberAt(z, 88, true); shake = 0.05; } }); }, 400); },
  volley(c) { later(() => { for (let i = 0; i < 16; i++) later(() => { const x = rnd(-1.4, 1.4), z = rnd(3.2, 5.0); arrowMesh(V3(x * 0.5, 7, z - 2.5), V3(x, 0.2, z), 0.4, c, () => { burstAt(V3(x, 0.3, z), 0xcfa66a, 4, 1.5, 3, 0.2); }); }, i * 90); later(() => { numberAt(3.0, 30); numberAt(4.6, 30); }, 900); }, 350); },
  bolt(c) { later(() => { const op = handPos('r'); op.y += 0.6; flyTo(op, T1(), 0.3, c, 0.55, () => { burstAt(T1(), c, 24, 3.5, 5); ringGround(V3(0, 0, 3.0), c, 3, 0.4); numberAt(3.0, 56); shake = 0.05; }); }, 380); },
  firepatch(c) { later(() => {
      const p = V3(0, 0, 3.8); ringGround(p, 0xff9a3a, 9, 0.6); ringGround(p, 0xff4a10, 6, 0.9);
      task(3.2, () => { for (let i = 0; i < 5; i++) { const a = rnd(0, 6.28), r = Math.sqrt(Math.random()) * 1.9; puff({ x: p.x + Math.cos(a) * r, y: 0.1, z: p.z + Math.sin(a) * r }, { x: 0, y: rnd(1.0, 2.4), z: 0 }, rnd(0.5, 0.9), rnd(0.3, 0.55), Math.random() < 0.5 ? 0xff7a1a : 0xffc040, 0.3, 0.3); } }, null);
      for (let i = 0; i < 4; i++) later(() => { numberAt(3.0, 18); numberAt(4.6, 18); }, 700 + i * 700); }, 450); },
  meteor(c) { later(() => { const to = V3(0, 0.3, 3.8), from = V3(-4, 12, 1.5); flyTo(from, to, 0.7, c, 1.1, () => { ringGround(to, 0xffa040, 10, 0.7); ringGround(to, 0xff4010, 6, 0.5); burstAt(V3(0, 0.6, 3.8), 0xffa040, 60, 6, 6, 0.3); dust(to, 16); numberAt(3.0, 190, true); numberAt(4.6, 190, true); shake = 0.22; }, 5); }, 500); },
  rain(c) { later(() => { const p = V3(0, 0, 3.8);
      const cl = sprite(false); cl.visible = true; cl.material.color.set(0x7a8a9a); cl.scale.set(5, 2.4, 1); cl.position.set(0, 4.8, 3.8); task(3.6, u => { cl.material.opacity = Math.min(1, u * 5) * (1 - Math.max(0, (u - 0.85) / 0.15)); }, () => scene.remove(cl));
      task(3.4, () => { for (let i = 0; i < 7; i++) { const a = rnd(0, 6.28), r = Math.sqrt(Math.random()) * 2.2; puff({ x: p.x + Math.cos(a) * r, y: 4.2, z: p.z + Math.sin(a) * r }, { x: 0, y: -9, z: 0 }, 0.45, 0.1, c, 0.3, 0, 0); } if (Math.random() < 0.3) { const a = rnd(0, 6.28), r = rnd(0, 2.2); puff({ x: p.x + Math.cos(a) * r, y: 0.1, z: p.z + Math.sin(a) * r }, { x: 0, y: 0.5, z: 0 }, 0.3, 0.3, 0xcfe8ff, 1.8, 1); } }, null);
      ringGround(p, c, 9, 0.8); for (let i = 0; i < 3; i++) later(() => { numberAt(3.0, 14); numberAt(4.6, 14); }, 800 + i * 900); }, 450); },
  fog(c) { later(() => { for (let i = 0; i < 38; i++) puffN(V3(rnd(-2.2, 2.2), rnd(0.1, 1.2), rnd(0.5, 5.0)), c, 3.0); }, 350); },
  spring(c) { later(() => { const p = V3(0, 0, 2.6); ringGround(p, c, 7, 0.9); ringGround(p, 0xffffff, 4, 0.6);
      task(3.0, () => { for (let i = 0; i < 4; i++) { const a = rnd(0, 6.28), r = Math.sqrt(Math.random()) * 1.7; puff({ x: p.x + Math.cos(a) * r, y: 0.1, z: p.z + Math.sin(a) * r }, { x: 0, y: rnd(0.8, 1.8), z: 0 }, rnd(0.8, 1.2), rnd(0.12, 0.22), Math.random() < 0.5 ? c : 0xffffff, 0.3, 0.2); } }, null);
      for (let i = 0; i < 3; i++) later(() => FX.spawnDamage({ x: 0, y: 1.9, z: 0 }, '+' + (30 + i * 4), false), 700 + i * 800); }, 500); },
  bubble(c) { later(() => {
      const g = new THREE.SphereGeometry(1.1, 24, 16), mt = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.0, depthWrite: false });
      const s = new THREE.Mesh(g, mt); s.position.set(0, 1.0, 0); heroRoot.add(s);
      task(3.0, u => { mt.opacity = 0.28 * Math.min(1, u * 8) * (1 - Math.max(0, (u - 0.85) / 0.15)) + 0.04 * Math.sin(u * 30); s.scale.setScalar(0.6 + Math.min(1, u * 6) * 0.4); }, () => { heroRoot.remove(s); g.dispose(); mt.dispose(); });
      burstAt(V3(0, 1, 0), c, 20, 2.5, 0, 0.2); ringGround(heroRoot.position, c, 4, 0.6); }, 400); },
  drumhit(c) { later(() => { ringGround(heroRoot.position, c, 5, 0.5); burstAt(V3(0, 1.0, 0.3), c, 10, 2, 2, 0.16); shake = 0.04; }, 280); },
  warDrum(c) { for (let i = 0; i < 4; i++) later(() => { ringGround(heroRoot.position, c, 9, 0.75, 0.07 + i * 0.01); burstAt(V3(0, 1.0, 0.3), c, 8, 2, 1, 0.16); shake = 0.05; }, 350 + i * 420); aura(c, 2.4, 1.2, 1.6, 3); },
  cheer(c) { later(() => { burstAt(V3(0, 2.2, 0), c, 40, 4, 3, 0.25); ringGround(heroRoot.position, c, 7, 0.7); aura(c, 1.4, 1.0, 2.0, 4); shake = 0.05; }, 400); },
};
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
let camBase = -Math.PI / 2, camT = 0, camA = camBase, drag = null;
function tick(dt) {
  if (MANUAL) { simMs += dt * 1000; for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= simMs) { const t = timers.splice(i, 1)[0]; t.fn(); } }
  if (mixer) mixer.update(dt);
  camT += dt; camA = camBase + Math.sin(camT * 0.35) * 0.4;
  cam.position.set(Math.sin(camA) * 5.6, 1.7, Math.cos(camA) * 5.6 + 0.0);
  cam.lookAt(0, 1.0, 1.9);
  FX.update(dt); vfxUpdate(dt); vfxUpdateN(dt);
  if (shake > 0) { shake = Math.max(0, shake - dt * 0.4); cam.position.x += rnd(-shake, shake); cam.position.y += rnd(-shake, shake); }
}
window.ROSTER = { select: selectHero, cast, step(n, dt = 1 / 30) { for (let i = 0; i < n; i++) tick(dt); renderer.render(scene, cam); }, ready: () => ready, count: HEROES.length, heroes: HEROES.map(h => h.name) };
canvas.addEventListener('pointerdown', e => { drag = e.clientX; });
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointermove', e => { if (drag != null) { camBase -= (e.clientX - drag) * 0.01; drag = e.clientX; } });
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const clock = new THREE.Clock();
if (!MANUAL) renderer.setAnimationLoop(() => { tick(Math.min(0.05, clock.getDelta())); renderer.render(scene, cam); });
selectHero(0);
