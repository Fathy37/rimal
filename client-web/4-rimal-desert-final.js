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
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf0d3a6);
scene.fog = new THREE.Fog(0xf0d3a6, 30, 170);

const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 600);
cam.position.set(0, 3.1, 6.0);
const camTarget = new THREE.Vector3(0, 1.0, 0);

// ---------- المشهد الصحراوي: رمل أفتح من الشخصية ----------
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(600, 600),
  new THREE.MeshStandardMaterial({ color: 0xdcb478, roughness: 1, metalness: 0 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

for (let i = 0; i < 7; i++) {
  const d = new THREE.Mesh(
    new THREE.SphereGeometry(26 + Math.random() * 22, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: i % 2 ? 0xe6c390 : 0xd6ab6e, roughness: 1 })
  );
  const a = (i / 7) * Math.PI * 2 + 0.4;
  d.position.set(Math.cos(a) * (70 + Math.random() * 40), -6, Math.sin(a) * (70 + Math.random() * 40));
  d.scale.y = 0.16 + Math.random() * 0.1;
  scene.add(d);
}

const sun = new THREE.DirectionalLight(0xffe0b0, 2.9);
sun.position.set(-16, 9, 14);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -14; sun.shadow.camera.right = 14;
sun.shadow.camera.top = 14; sun.shadow.camera.bottom = -14;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 60;
sun.shadow.bias = -0.0006;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xffe9c8, 0x9c7048, 0.5));
const rim = new THREE.DirectionalLight(0xffb673, 0.9);
rim.position.set(12, 5, -14);
scene.add(rim);

// ---------- الموديل ----------
const [rangerG, ual1, ual2, cutlassG] = await Promise.all([
  load('assets/models/ubc_ranger_full.glb'),
  load('assets/models/ual1.glb'),
  load('assets/models/ual2.glb'),
  load('assets/models/w_cutlass.glb').catch(() => null),
]);

const model = rangerG.scene;
model.updateMatrixWorld(true);
let bb = new THREE.Box3().setFromObject(model);
const rawH = bb.max.y - bb.min.y;
const S = 1.8 / rawH;
model.scale.setScalar(S);
model.updateMatrixWorld(true);
bb = new THREE.Box3().setFromObject(model);
model.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
model.traverse(o => {
  if (o.isMesh) {
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    if (/Head_Hood/i.test(o.name)) o.visible = false;   // الكابوش بيتشال، الراس الأصلية تفضل
  }
});
scene.add(model);

// باليت: هدوم غامقة، جلد أفتح، رمل أفتح من الاتنين
const SKIN = 0xd7a878;
const PALETTE = [
  [/Belt/i, 0x2b1c12],
  [/Boots/i, 0x241608],
  [/Bracer|Pauldron/i, 0x6a4526],
  [/Legs/i, 0x5b3a22],
  [/Body/i, 0x4e3220],
  [/Arms/i, SKIN],
];
model.traverse(o => {
  if (!o.isMesh || !o.material) return;
  const skin = /Face|Eye|Hair|Sphere/i.test(o.name);
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  o.material = mats.map(m => {
    let col = SKIN;
    for (const [re, c] of PALETTE) if (re.test(o.name)) { col = c; break; }
    return new THREE.MeshStandardMaterial({
      map: skin ? (m.map || null) : null,
      color: skin ? 0xffffff : col,
      roughness: skin ? 0.7 : 0.92, metalness: 0.0,
    });
  });
  if (o.material.length === 1) o.material = o.material[0];
});

const head = model.getObjectByName('head') || model.getObjectByName('Head');
const chest = model.getObjectByName('spine_03') || model.getObjectByName('spine_02');
const calfL = model.getObjectByName('calf_l');
const calfR = model.getObjectByName('calf_r');

// غطرة قماش ورا الراس نازلة على الكتفين
const clothMat = new THREE.MeshStandardMaterial({ color: 0xb99a6e, roughness: 1, side: THREE.DoubleSide });


// بنطلون بيغطي السمانة لحد الجزمة
const greaveMat = new THREE.MeshStandardMaterial({ color: 0x5b3a22, roughness: 1, side: THREE.DoubleSide });
[calfL, calfR].forEach(c => {
  if (!c) return;
  const len = c.children.length ? c.children[0].position.length() : 40;
  const g = new THREE.Mesh(new THREE.CylinderGeometry(0.056 / S, 0.048 / S, len * 0.95, 14, 1, true), greaveMat);
  g.position.set(0, len * 0.45, 0);
  g.castShadow = true;
  c.add(g);
});

// ---------- سيف في hand_r ----------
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
  swordWrap.scale.setScalar(0.6 / S);      // 60% من الحجم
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
  if (current && current !== a) a.crossFadeFrom(current, fade, false);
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


// ---------- دمية تدريب بيتحسب عليها ضرر ----------
const dummy = new THREE.Group();
const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 1 });
const sackMat = new THREE.MeshStandardMaterial({ color: 0xa8865c, roughness: 1 });
const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.15, 12), woodMat);
post.position.y = 0.58;
const arms = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.08, 0.08), woodMat);
arms.position.y = 0.95;
const sack = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.42, 6, 12), sackMat);
sack.position.y = 0.78;
const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.12, 14), woodMat);
base.position.y = 0.06;
dummy.add(post, arms, sack, base);
dummy.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
dummy.position.set(1.30, 0, -1.35);
dummy.scale.setScalar(0.82);
dummy.rotation.y = -0.9;
scene.add(dummy);

const MAXHP = 120;
let hp = MAXHP;
const hud = document.createElement('div');
hud.id = 'hud';
hud.innerHTML = '<b>دمية التدريب</b><div id="hpwrap"><div id="hpbar"></div></div><span id="hptext"></span>';
document.body.appendChild(hud);
const style = document.createElement('style');
style.textContent = `#hud{position:fixed;top:86px;right:14px;background:rgba(24,16,8,.72);border:1px solid rgba(240,196,110,.45);border-radius:10px;padding:8px 12px;font-size:12px;color:#f4e9d4;text-align:right}
#hpwrap{width:150px;height:9px;background:#2a1c10;border-radius:5px;overflow:hidden;margin:5px 0 3px}
#hpbar{height:100%;width:100%;background:linear-gradient(90deg,#e0574a,#e8b64c);transition:width .18s}
.dmg{position:fixed;font-weight:bold;font-size:22px;color:#ffd27a;text-shadow:0 2px 6px #000;pointer-events:none;transition:transform .8s ease-out,opacity .8s}`;
document.head.appendChild(style);
const hpbar = hud.querySelector('#hpbar'), hptext = hud.querySelector('#hptext');
function updHud() { hpbar.style.width = Math.max(0, hp / MAXHP * 100) + '%'; hptext.innerHTML = '<span dir="ltr">' + Math.max(0, hp) + ' / ' + MAXHP + '</span>'; }
updHud();
syncDummy();

const dummyPos = new THREE.Vector3();
function popDamage(v) {
  dummy.getWorldPosition(dummyPos);
  const p = dummyPos.clone(); p.y += 1.35;
  p.project(cam);
  const el = document.createElement('div');
  el.className = 'dmg';
  el.textContent = '-' + v;
  el.style.left = ((p.x * 0.5 + 0.5) * innerWidth - 12) + 'px';
  el.style.top = ((-p.y * 0.5 + 0.5) * innerHeight - 10) + 'px';
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.transform = 'translateY(-46px)'; el.style.opacity = '0'; });
  setTimeout(() => el.remove(), 850);
}
let hitTimer = null, busy = false;
const srvLine = document.createElement('div');
srvLine.style.cssText = 'font-size:10px;opacity:.85;margin-top:4px';
srvLine.textContent = 'حالة الدمية من السيرفر...';
hud.appendChild(srvLine);
let lastServer = null;

async function syncDummy() {
  try {
    const r = await fetch('/api/dummy', { cache: 'no-store' });
    if (!r.ok) throw new Error('http ' + r.status);
    const st = await r.json();
    hp = st.hp; lastServer = st;
    srvLine.textContent = 'من السيرفر: ' + st.hp + '/' + st.maxHp + ' • ضربات ' + st.hits;
    updHud();
  } catch (e) {
    srvLine.textContent = 'السيرفر مش متاح — حساب محلي مؤقت';
  }
}

async function strike() {
  if (busy) return;
  busy = true;
  play('Sword_Regular_A', 0.1);
  clearTimeout(hitTimer);
  hitTimer = setTimeout(async () => {
    let dmg = null, fromServer = false;
    try {
      const r = await fetch('/api/dummy/hit', { method: 'POST', cache: 'no-store' });
      if (!r.ok) throw new Error('http ' + r.status);
      const st = await r.json();
      dmg = st.lastDamage; hp = st.hp; fromServer = true; lastServer = st;
      srvLine.textContent = 'من السيرفر: ' + st.hp + '/' + st.maxHp + ' • ضربات ' + st.hits + (st.reset ? ' • الدمية اتصلحت' : '');
    } catch (e) {
      dmg = 14 + Math.floor(Math.random() * 12);
      hp = Math.max(0, hp - dmg);
      srvLine.textContent = 'السيرفر مش متاح — حساب محلي مؤقت';
    }
    popDamage(dmg);
    updHud();
    sack.rotation.z = 0.25; dummy.rotation.y = -0.77;
    setTimeout(() => { sack.rotation.z = 0; dummy.rotation.y = -0.9; }, 180);
    setTimeout(() => { busy = false; play('Idle_Loop', 0.2); }, 420);
    window.__lastHitFromServer = fromServer;
  }, 260);
}
const hitBtn = document.createElement('button');
hitBtn.textContent = 'اضرب الدمية';
hitBtn.style.background = '#a8412f';
hitBtn.onclick = strike;
bar.appendChild(hitBtn);

// ---------- ديكور ----------
const decorNames = ['palm', 'palm_a', 'palm_b', 'rock', 'boulder', 'dead_tree', 'scrub'];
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
[[-4.2, -3.5, 1.15], [4.6, -4.8, 1.0], [-7.5, 2.5, 0.9], [7.2, 3.4, 1.25], [-2.4, -9, 0.85], [10.5, -1.5, 1.05]]
  .forEach(([x, z, sc], i) => place(palms[i % 3], x, z, sc, Math.random() * 6.28));
[[-2.6, 1.2, 0.9], [3.1, 0.4, 0.7], [-5.2, -1.8, 1.2], [5.6, -2.2, 0.8], [0.6, -4.5, 0.6]]
  .forEach(([x, z, sc], i) => place(i % 3 === 0 ? 'boulder' : 'rock', x, z, sc, Math.random() * 6.28));
[[-8, -6, 1], [9, 5, 0.9]].forEach(([x, z, sc]) => place('dead_tree', x, z, sc, Math.random() * 6.28));
for (let i = 0; i < 18; i++) {
  const a = Math.random() * 6.28, r = 2.5 + Math.random() * 15;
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
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  mixer.update(dt);
  renderer.render(scene, cam);
  requestAnimationFrame(tick);
}
tick();

window.RD = {
  play,
  strike,
  clips: [...clips.keys()],
  cam(p, t) { cam.position.set(p[0], p[1], p[2]); if (t) camTarget.set(t[0], t[1], t[2]); },
  info() {
    const b = new THREE.Box3().setFromObject(model);
    const names = []; model.traverse(o => { if (o.isMesh) names.push([o.name, o.visible]); });
    return { rawH: +rawH.toFixed(2), S: +S.toFixed(4), min: b.min.toArray().map(v => +v.toFixed(2)), max: b.max.toArray().map(v => +v.toFixed(2)), hasHand: !!hand, sword: !!swordWrap, meshes: names };
  },
};

// ---------- شبكة: اللاعب ككيان على السيرفر ----------
const hero = new THREE.Group();
scene.add(hero);
hero.add(model);

const net = { ws: null, me: null, map: { w: 0, h: 0 }, target: { x: 0, z: 0 }, hp: 0, mhp: 0, players: new Map(), connected: false };
const TILE = 0.55;
const toWorld = (x, y) => ({ wx: (x - net.map.w / 2) * TILE, wz: (y - net.map.h / 2) * TILE });

const netHud = document.createElement('div');
netHud.style.cssText = 'position:fixed;top:152px;right:14px;background:rgba(24,16,8,.75);border:1px solid rgba(240,196,110,.45);border-radius:10px;padding:8px 12px;font-size:12px;color:#f4e9d4;text-align:right;line-height:1.7;min-width:170px';
document.body.appendChild(netHud);
netHud.innerHTML = 'بنتصل بالسيرفر...';

// نسخة كاملة من نفس موديل الفارس لكل لاعب تاني (سكيند ميش بنسخ عضم)
function cloneSkinned(source) {
  const srcLookup = new Map(), cloneLookup = new Map();
  const clone = source.clone();
  (function walk(a, b) {
    srcLookup.set(b, a); cloneLookup.set(a, b);
    for (let i = 0; i < a.children.length; i++) walk(a.children[i], b.children[i]);
  })(source, clone);
  clone.traverse(node => {
    if (!node.isSkinnedMesh) return;
    const src = srcLookup.get(node);
    const bones = src.skeleton.bones;
    node.bindMode = src.bindMode;
    node.bindMatrix.copy(src.bindMatrix);
    node.bindMatrixInverse.copy(src.bindMatrixInverse);
    node.skeleton = src.skeleton.clone();
    node.skeleton.bones = bones.map(b => cloneLookup.get(b));
    node.bind(node.skeleton, node.bindMatrix);
  });
  return clone;
}

function nameSprite(name) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 8, 256, 48);
  ctx.fillStyle = '#ffe0a8'; ctx.font = 'bold 32px Tahoma'; ctx.textAlign = 'center';
  ctx.fillText(name, 128, 45);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: true, depthWrite: false }));
  spr.position.y = 2.05; spr.scale.set(0.30, 0.075, 1);
  return spr;
}

function remoteMesh(p) {
  const g = new THREE.Group();
  const body = cloneSkinned(model);
  body.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  g.add(body);
  const mx = new THREE.AnimationMixer(body);
  const acts = {};
  const idleC = clips.get('Idle_Loop'), walkC = clips.get('Walk_Loop');
  if (idleC) acts.idle = mx.clipAction(idleC);
  if (walkC) acts.walk = mx.clipAction(walkC);
  if (acts.idle) { acts.idle.play(); }
  g.userData.anim = { mixer: mx, acts, cur: acts.idle ? 'idle' : null };
  g.add(nameSprite(p.n));
  scene.add(g);
  return g;
}

function setRemoteAnim(g, key) {
  const a = g && g.userData && g.userData.anim;
  if (!a || !a.acts[key] || a.cur === key) return;
  const next = a.acts[key];
  const prev = a.cur && a.acts[a.cur];
  next.reset(); next.setEffectiveWeight(1); next.play();
  if (prev) next.crossFadeFrom(prev, 0.2, false);
  a.cur = key;
}

function netHudUpdate() {
  const me = net.me && net.players.get(net.me);
  const pos = me ? '(' + me.x + ',' + me.y + ')' : '—';
  netHud.innerHTML = (net.connected ? 'متصل بالسيرفر' : 'مش متصل') +
    '<br>اسمك: ' + (me ? me.n : '—') +
    '<br>صحتك: <b>' + (me ? me.hp + ' / ' + me.mhp : '—') + '</b>' +
    '<br>موقعك على السيرفر: ' + pos +
    '<br>لاعبين في العالم: ' + net.players.size;
}

function handleNet(m) {
  if (m.t === 'map') { net.map = { w: m.w, h: m.h }; }
  else if (m.t === 'entered') { net.me = m.you; }
  else if (m.t === 'snap') {
    const seen = new Set();
    for (const p of m.ps) {
      seen.add(p.id);
      const w = toWorld(p.x, p.y);
      const rec = net.players.get(p.id) || { id: p.id, x: p.x, y: p.y, hp: p.hp, mhp: p.mhp, n: p.n, mesh: null, wx: w.wx, wz: w.wz };
      rec.id = p.id; rec.x = p.x; rec.y = p.y; rec.hp = p.hp; rec.mhp = p.mhp; rec.n = p.n; rec.wx = w.wx; rec.wz = w.wz; rec.dead = p.dead;
      const jx = ((p.id * 37) % 7 - 3) * 0.16, jz = ((p.id * 53) % 7 - 3) * 0.16;
      rec.wx += jx; rec.wz += jz;
      if (p.id !== net.me && !rec.mesh) rec.mesh = remoteMesh(p);
      net.players.set(p.id, rec);
      if (p.id === net.me) { net.target.x = w.wx; net.target.z = w.wz; net.hp = p.hp; net.mhp = p.mhp; }
    }
    for (const [id, rec] of net.players) if (!seen.has(id)) { if (rec.mesh) scene.remove(rec.mesh); net.players.delete(id); }
    netHudUpdate();
  } else if (m.t === 'ev') {
    if (m.k === 'pvp_hit') {
      flashText('-' + m.dmg + ' على ' + m.n);
      // اللاعب اللي ضرب يبان بيضرب في نظر اللي اتضرب
      for (const rec of net.players.values()) {
        if (rec.n !== m.n || !rec.mesh || !rec.mesh.userData.anim) continue;
        const a = rec.mesh.userData.anim;
        const c = clips.get('Sword_Regular_A');
        if (!c) continue;
        const act = a.mixer.clipAction(c);
        act.reset(); act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; act.setEffectiveWeight(1); act.play();
        a.cur = 'attack';
        setTimeout(() => { act.stop(); a.cur = null; }, 800);
      }
    }
    else if (m.k === 'down') { flashText(m.n + ' وقع'); }
    else if (m.k === 'join') { flashText(m.n + ' دخل العالم'); }
  }
}

const flash = document.createElement('div');
flash.style.cssText = 'position:fixed;bottom:120px;left:0;right:0;text-align:center;font-size:15px;color:#ffd27a;text-shadow:0 2px 6px #000;opacity:0;transition:opacity .25s;pointer-events:none';
document.body.appendChild(flash);
let flashTimer = null;
function flashText(t) {
  flash.textContent = t; flash.style.opacity = '1';
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flash.style.opacity = '0'; }, 1600);
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(proto + '//' + location.host + '/ws');
  net.ws = ws;
  ws.onopen = () => {
    net.connected = true;
    ws.send(JSON.stringify({ t: 'guest', name: 'لاعب' + Math.floor(10 + Math.random() * 89) }));
    netHudUpdate();
  };
  ws.onclose = () => { net.connected = false; netHudUpdate(); setTimeout(connect, 2500); };
  ws.onerror = () => { };
  ws.onmessage = ev => { try { handleNet(JSON.parse(ev.data)); } catch (e) { } };
}
connect();

const keys = {};
addEventListener('keydown', e => { keys[e.key.toLowerCase()] = true; });
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
let lastMove = 0;
function moveTick(ts) {
  if (ts - lastMove > 150 && net.ws && net.ws.readyState === 1) {
    let dx = 0, dy = 0;
    if (keys['w'] || keys['arrowup']) dy = -1;
    else if (keys['s'] || keys['arrowdown']) dy = 1;
    else if (keys['a'] || keys['arrowleft']) dx = -1;
    else if (keys['d'] || keys['arrowright']) dx = 1;
    if (dx || dy) {
      lastMove = ts;
      net.ws.send(JSON.stringify({ t: 'move', dx, dy }));
      play('Walk_Loop', 0.12);
    }
  }
  requestAnimationFrame(moveTick);
}
requestAnimationFrame(moveTick);

function netAttack() {
  if (net.ws && net.ws.readyState === 1) {
    net.ws.send(JSON.stringify({ t: 'attack' }));
    play('Sword_Regular_A', 0.1);
  }
}
const atkBtn = document.createElement('button');
atkBtn.textContent = 'اهجم على أقرب لاعب';
atkBtn.style.background = '#8a3a2a';
atkBtn.onclick = netAttack;
bar.appendChild(atkBtn);

// ---------- كاميرا لعبة: من ورا اللاعب، بعيدة، بتشوف الأرض واللاعبين ----------
let CAM_DIST = 6.4, CAM_HEIGHT = 2.6;
let facingYaw = 0, camYaw = 0, lastTs = 0;
addEventListener('wheel', e => {
  CAM_DIST = Math.max(3.0, Math.min(14, CAM_DIST + Math.sign(e.deltaY) * 0.8));
}, { passive: true });

const heroTick = (ts) => {
  const dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.05) : 0.016;
  lastTs = ts;
  const px = hero.position.x, pz = hero.position.z;
  hero.position.x += (net.target.x - hero.position.x) * 0.25;
  hero.position.z += (net.target.z - hero.position.z) * 0.25;
  const mx2 = hero.position.x - px, mz2 = hero.position.z - pz;
  if (mx2 * mx2 + mz2 * mz2 > 0.00002) {
    facingYaw = Math.atan2(mx2, mz2);
    hero.rotation.y = facingYaw;
  }
  // الكاميرا بتيجي ورا اتجاه اللاعب وتلحق بالراحة
  let d = facingYaw - camYaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  camYaw += d * Math.min(1, dt * 3.2);
  const wantX = hero.position.x - Math.sin(camYaw) * CAM_DIST;
  const wantZ = hero.position.z - Math.cos(camYaw) * CAM_DIST;
  const k = Math.min(1, dt * 5);
  cam.position.x += (wantX - cam.position.x) * k;
  cam.position.z += (wantZ - cam.position.z) * k;
  cam.position.y += (hero.position.y + CAM_HEIGHT - cam.position.y) * k;
  camTarget.set(hero.position.x, 1.35, hero.position.z);
  cam.lookAt(camTarget);

  for (const rec of net.players.values()) {
    if (!rec.mesh) continue;
    const beforeX = rec.mesh.position.x, beforeZ = rec.mesh.position.z;
    rec.mesh.position.x += (rec.wx - rec.mesh.position.x) * 0.25;
    rec.mesh.position.z += (rec.wz - rec.mesh.position.z) * 0.25;
    const moved = Math.hypot(rec.mesh.position.x - beforeX, rec.mesh.position.z - beforeZ);
    if (rec.id !== net.me) rec.mesh.rotation.y = Math.atan2(hero.position.x - rec.mesh.position.x, hero.position.z - rec.mesh.position.z);
    if (rec.mesh.userData.anim) {
      rec.mesh.userData.anim.mixer.update(dt);
      setRemoteAnim(rec.mesh, moved > 0.004 ? 'walk' : 'idle');
    }
  }
  requestAnimationFrame(heroTick);
};
requestAnimationFrame(heroTick);

window.RD.net = {
  move(dx, dy) { if (net.ws && net.ws.readyState === 1) { net.ws.send(JSON.stringify({ t: 'move', dx, dy })); play('Walk_Loop', 0.12); } },
  attack: netAttack,
  state() { const me = net.me && net.players.get(net.me); return { connected: net.connected, me: net.me, players: [...net.players.values()].map(p => ({ id: p.id, n: p.n, x: p.x, y: p.y, hp: p.hp, mhp: p.mhp })), map: net.map, hero: [hero.position.x, hero.position.z] }; },
};
