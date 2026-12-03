// رمال 3D — نسخة ثلاثية الأبعاد مستقلة (Three.js, MIT).
// صفحة منفصلة تماماً: لا تلمس index.html ولا game.js ولا السيرفر.
// الميلستون الأول: اللاعب يمشي في خريطة صغيرة بكاميرا 3D، بنفس أصولنا وأجوائنا.
import * as THREE from './vendor/three.module.js';

const CLS = {
  Blade:  { label: 'السيّاف', role: 'قريب وضربه قوي', img: 'assets/art/blade.webp',  portrait: 'assets/portraits/sayyaf.jpg' },
  Hunter: { label: 'الرامي', role: 'بعيد وسريع',      img: 'assets/art/hunter.webp', portrait: 'assets/portraits/rami.jpg' },
  Mystic: { label: 'العارف', role: 'سحر وعلاج',       img: 'assets/art/mystic.webp', portrait: 'assets/portraits/arif.jpg' },
};

const SIZE = 72;              // خريطة 72×72 وحدة
const HALF = SIZE / 2;
const PLAYER_H = 2.05;        // طول الشخصية في العالم
const WALK_SPEED = 4.6;       // وحدة/ثانية

// ---- أدوات مساعدة ----------------------------------------------------------

function rng(seed) {          // عشوائية ثابتة عشان الخريطة تبقى واحدة كل مرة
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function groundH(x, z) {      // تضاريس الكثبان: موجات ناعمة فوق بعض
  const cx = x - HALF, cz = z - HALF;
  return Math.sin(cx * 0.105) * 1.15 + Math.cos(cz * 0.088) * 0.92
       + Math.sin((cx + cz) * 0.052) * 0.7 + Math.sin(cx * 0.26 + cz * 0.18) * 0.16
       + Math.sin(cx * 0.52 + cz * 0.41) * 0.05;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// نفس التضاريس بس مسطحة شوية على الحواف عشان الأفق يبان مفتوح
function edgeFactor(x, z) { return clamp(Math.min(x, SIZE - x, z, SIZE - z) / 8 + 0.35, 0, 1); }
function terrainH(x, z) { return groundH(x, z) * edgeFactor(x, z); }

// ---- الحالة ----------------------------------------------------------------

let renderer, scene, cam, canvas;
let ground, sunSprite;
let px = HALF, pz = HALF + 12;          // موضع اللاعب
let camYaw = 0, camPitch = 0.36, camDist = 9.5;
let playerMesh, playerTex, playerShadow;
let chosen = 'Blade';
let playing = false;
let clock, frames = 0, fpsAcc = 0, fpsEl;
const props = [];                       // {x, z, r} للتصادم
const mobs = [];
const camPos = new THREE.Vector3();
const camTarget = new THREE.Vector3();
let lastT = 0, walkT = 0, bobT = 0;

// ---- إعداد المشهد ----------------------------------------------------------

function init() {
  canvas = document.getElementById('c3d');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xf0c993, 20, 88);
  scene.background = new THREE.Color(0xf2cd96);

  cam = new THREE.PerspectiveCamera(62, 1, 0.1, 420);

  buildSky();
  buildTerrain();
  buildProps();
  buildPlayer();
  buildMobs();

  bindInput();
  resize();
  window.addEventListener('resize', resize);

  clock = new THREE.Clock();
  lastT = performance.now();
  requestAnimationFrame(loop);
}

function buildSky() {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 512;
  const g = cv.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.00, '#b57c46');
  grad.addColorStop(0.30, '#dda86e');
  grad.addColorStop(0.58, '#f2d09b');
  grad.addColorStop(0.78, '#fbe6bf');
  grad.addColorStop(1.00, '#fdf0d4');
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);

  // سحاب ناعم على الدوم
  const cr = rng(0xC10D5);
  for (let i = 0; i < 16; i++) {
    const cx = cr() * 1024;
    const cy = 60 + cr() * 210;
    const rx = 60 + cr() * 150;
    const ry = rx * (0.22 + cr() * 0.2);
    const a = 0.10 + cr() * 0.14;
    const cg = g.createRadialGradient(cx, cy, 1, cx, cy, rx);
    cg.addColorStop(0, `rgba(255,244,224,${a})`);
    cg.addColorStop(0.55, `rgba(255,236,208,${a * 0.55})`);
    cg.addColorStop(1, 'rgba(255,230,200,0)');
    g.save();
    g.translate(cx, cy); g.scale(1, ry / rx); g.translate(-cx, -cy);
    g.fillStyle = cg; g.beginPath(); g.arc(cx, cy, rx, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  scene.add(new THREE.Mesh(
    new THREE.SphereGeometry(320, 24, 16),
    new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, depthWrite: false, fog: false }),
  ));

  // شمس مرسومة بتوهج
  const sc = document.createElement('canvas');
  sc.width = sc.height = 256;
  const s2 = sc.getContext('2d');
  const rg = s2.createRadialGradient(128, 128, 4, 128, 128, 128);
  rg.addColorStop(0, 'rgba(255,248,224,1)');
  rg.addColorStop(0.28, 'rgba(255,216,152,.6)');
  rg.addColorStop(1, 'rgba(255,206,142,0)');
  s2.fillStyle = rg; s2.fillRect(0, 0, 256, 256);
  const st = new THREE.CanvasTexture(sc);
  st.colorSpace = THREE.SRGBColorSpace;
  sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: st, depthWrite: false, fog: false }));
  sunSprite.scale.set(74, 74, 1);
  sunSprite.position.set(HALF - 60, 34, HALF - 150);
  scene.add(sunSprite);

  scene.add(new THREE.HemisphereLight(0xfff3de, 0xc08b4e, 1.55));
  const sun = new THREE.DirectionalLight(0xffe4b0, 1.45);
  sun.position.set(-46, 74, -38);
  scene.add(sun);
}

function buildTerrain() {
  const span = SIZE * 2;                 // الرملة بتكمل بره حدود الخريطة والفوج بيغطي الطرف
  const geo = new THREE.PlaneGeometry(span, span, 168, 168);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + HALF;
    const z = pos.getZ(i) + HALF;
    pos.setY(i, terrainH(x, z));
  }
  geo.computeVertexNormals();

  // تلوين بالارتفاع: قمم الكثبان أفتح والوديان أغمق، بيدي إحساس العمق
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < lo) lo = y; if (y > hi) hi = y; }
  const col = new Float32Array(pos.count * 3);
  const cTrough = new THREE.Color(0xc98a4d), cCrest = new THREE.Color(0xfff0d2);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.pow((pos.getY(i) - lo) / Math.max(0.001, hi - lo), 0.85);
    tmp.copy(cTrough).lerp(cCrest, t);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const tex = new THREE.TextureLoader().load('assets/art/tile_sand.webp');
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(span / 5, span / 5);
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, vertexColors: true }));
  ground.position.set(HALF, 0, HALF);
  scene.add(ground);
}

// ---- أصول مرسومة كـ billboards ---------------------------------------------

const BILL = {
  palm: 'assets/art/billboard_palm.webp',
  rock: 'assets/art/billboard_rock.webp',
  tomb: 'assets/art/billboard_tomb.webp',
};
const billboards = [];                  // تلف مع الكاميرا

function billboard(url, h) {
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(h, h);
  geo.translate(0, h / 2, 0);           // القاعدة على الأرض
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    map: t, transparent: true, alphaTest: 0.22, side: THREE.DoubleSide,
  }));
  billboards.push(m);
  scene.add(m);
  return m;
}

function buildProps() {
  const r = rng(0x51A1D3);
  const free = (x, z, min) => {
    if (Math.hypot(x - px, z - pz) < min + 3) return false;
    for (const p of props) if (Math.hypot(x - p.x, z - p.z) < min + p.r) return false;
    return true;
  };

  // مجموعات نخل
  for (let c = 0; c < 6; c++) {
    const cx = 8 + r() * (SIZE - 16), cz = 8 + r() * (SIZE - 16);
    const n = 2 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const x = cx + (r() - 0.5) * 5, z = cz + (r() - 0.5) * 5;
      if (!free(x, z, 1.4)) continue;
      const h = 3.4 + r() * 1.6;
      billboard(BILL.palm, h).position.set(x, terrainH(x, z), z);
      props.push({ x, z, r: 0.75 });
    }
  }

  // صخور مبعترة
  for (let i = 0; i < 34; i++) {
    const x = 4 + r() * (SIZE - 8), z = 4 + r() * (SIZE - 8);
    if (!free(x, z, 0.9)) continue;
    const h = 0.9 + r() * 1.5;
    billboard(BILL.rock, h).position.set(x, terrainH(x, z) - 0.05, z);
    props.push({ x, z, r: 0.55 });
  }

  // مدخل المقبرة: مجموعة صخور حواليها + الباب المرسوم
  const tx = SIZE - 16, tz = 15;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const x = tx + Math.cos(a) * 2.6, z = tz + Math.sin(a) * 2.6;
    billboard(BILL.rock, 1.5 + r() * 0.9).position.set(x, terrainH(x, z) - 0.05, z);
    props.push({ x, z, r: 0.7 });
  }
  billboard(BILL.tomb, 4.2).position.set(tx, terrainH(tx, tz) - 0.1, tz);
  props.push({ x: tx, z: tz, r: 1.1 });
}

// ---- اللاعب ----------------------------------------------------------------

const DIR_ROW = { down: 0, up: 1, right: 2, left: 3 };   // صفوف الشيت

function sheet(url) {
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.repeat.set(1 / 2, 1 / 4);            // 2 عمود × 4 صفوف في كل شيت
  return t;
}

function sprite(h, url) {
  const tex = sheet(url);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.18, side: THREE.DoubleSide }),
  );
  mesh.scale.set(h * 0.66, h, 1);
  const geo = mesh.geometry;
  geo.translate(0, 0.5, 0);              // نقطة الارتكاز تحت
  return { mesh, tex };
}

function shadowBlob(size) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  rg.addColorStop(0, 'rgba(90,55,20,.42)');
  rg.addColorStop(1, 'rgba(90,55,20,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

function buildPlayer() {
  const p = sprite(PLAYER_H, CLS[chosen].img);
  playerMesh = p.mesh;
  playerTex = p.tex;
  scene.add(playerMesh);
  playerShadow = shadowBlob(2.1);
  scene.add(playerShadow);
}

function setClass(key) {
  chosen = key;
  if (!playerMesh) return;
  const t = sheet(CLS[key].img);
  playerMesh.material.map = t;         // لازم نغيّر ماب الماتيريال نفسه
  playerMesh.material.needsUpdate = true;
  if (playerTex && playerTex !== t) playerTex.dispose();
  playerTex = t;
}

// ---- الوحوش (مشي عشوائي بس، مفيش قتال في الميلستون ده) ---------------------

function buildMobs() {
  const r = rng(0x7C0FFEE);
  for (let i = 0; i < 3; i++) {
    const s = sprite(1.45, 'assets/art/hyena.webp');
    const x = 10 + r() * (SIZE - 20), z = 10 + r() * (SIZE - 20);
    const sh = shadowBlob(1.5);
    scene.add(s.mesh); scene.add(sh);
    mobs.push({
      mesh: s.mesh, tex: s.tex, sh, x, z,
      tx: x, tz: z, speed: 1.5 + r() * 0.7, wait: r() * 2, row: 0,
    });
  }
}

// ---- الإدخال ---------------------------------------------------------------

const keys = new Set();
let stickX = 0, stickZ = 0;
let dragId = null, dragX = 0, dragY = 0;
const touches = new Map();
let pinchStart = 0, pinchDist0 = 0;

function bindInput() {
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    keys.add(k);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  });
  window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointerdown', e => {
    if (!playing) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) { dragId = e.pointerId; dragX = e.clientX; dragY = e.clientY; }
    else if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinchStart = camDist;
      pinchDist0 = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  canvas.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2 && pinchDist0 > 0) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      camDist = clamp(pinchStart * (pinchDist0 / Math.max(1, d)), 4.5, 20);
      return;
    }
    if (e.pointerId !== dragId) return;
    camYaw -= (e.clientX - dragX) * 0.0055;
    camPitch = clamp(camPitch + (e.clientY - dragY) * 0.004, 0.06, 1.05);
    dragX = e.clientX; dragY = e.clientY;
  });
  const end = e => {
    touches.delete(e.pointerId);
    if (e.pointerId === dragId) dragId = null;
    if (touches.size < 2) pinchDist0 = 0;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', e => {
    camDist = clamp(camDist + Math.sign(e.deltaY) * 0.8, 4.5, 20);
    e.preventDefault();
  }, { passive: false });

  // ستيك الموبايل
  const stick = document.getElementById('stick');
  const knob = document.getElementById('knob');
  let sid = null;
  const move = e => {
    if (e.pointerId !== sid) return;
    const r = stick.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const max = r.width * 0.34;
    const d = Math.hypot(dx, dy);
    if (d > max) { dx = dx / d * max; dy = dy / d * max; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    stickX = dx / max; stickZ = dy / max;
  };
  stick.addEventListener('pointerdown', e => { sid = e.pointerId; stick.setPointerCapture(e.pointerId); move(e); });
  stick.addEventListener('pointermove', move);
  const stop = e => {
    if (e.pointerId !== sid) return;
    sid = null; stickX = stickZ = 0; knob.style.transform = '';
  };
  stick.addEventListener('pointerup', stop);
  stick.addEventListener('pointercancel', stop);
}

// ---- الكاميرا والحركة ------------------------------------------------------

function forwardVec() { return new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw)); }
function rightVec()   { const f = forwardVec(); return new THREE.Vector3(-f.z, 0, f.x); }

function collide(nx, nz) {
  nx = clamp(nx, 2, SIZE - 2);
  nz = clamp(nz, 2, SIZE - 2);
  for (const p of props) {
    const dx = nx - p.x, dz = nz - p.z;
    const d = Math.hypot(dx, dz);
    const min = p.r + 0.5;
    if (d < min && d > 0.001) { nx = p.x + (dx / d) * min; nz = p.z + (dz / d) * min; }
  }
  return [nx, nz];
}

function step(dt) {
  const f = forwardVec(), r = rightVec();
  let mx = 0, mz = 0;
  if (keys.has('w') || keys.has('arrowup'))    { mx += f.x; mz += f.z; }
  if (keys.has('s') || keys.has('arrowdown'))  { mx -= f.x; mz -= f.z; }
  if (keys.has('d') || keys.has('arrowright')) { mx += r.x; mz += r.z; }
  if (keys.has('a') || keys.has('arrowleft'))  { mx -= r.x; mz -= r.z; }
  if (Math.abs(stickX) + Math.abs(stickZ) > 0.08) {
    mx += f.x * -stickZ + r.x * stickX;
    mz += f.z * -stickZ + r.z * stickX;
  }
  const len = Math.hypot(mx, mz);
  const moving = len > 0.05;
  if (moving) {
    mx /= len; mz /= len;
    const [nx, nz] = collide(px + mx * WALK_SPEED * dt, pz + mz * WALK_SPEED * dt);
    px = nx; pz = nz;
    walkT += dt;
    // اتجاه الشيت بالنسبة للكاميرا
    const along = mx * f.x + mz * f.z;      // + يبعد عن الكاميرا
    const side = mx * r.x + mz * r.z;       // + يمين الشاشة
    const row = Math.abs(along) >= Math.abs(side)
      ? (along > 0 ? DIR_ROW.up : DIR_ROW.down)
      : (side > 0 ? DIR_ROW.right : DIR_ROW.left);
    playerMesh.userData.row = row;
  } else {
    walkT = 0;
  }
  bobT += dt;

  // أنيميشن: عمود 0 وقفة، عمود 1 مشي
  const row = playerMesh.userData.row || DIR_ROW.down;
  const col = moving ? (Math.floor(walkT / 0.17) % 2) : 0;
  playerTex.offset.set(col / 2, 1 - (row + 1) / 4);

  const gy = terrainH(px, pz);
  const bob = moving ? Math.abs(Math.sin(walkT * 9)) * 0.07 : Math.sin(bobT * 1.8) * 0.02;
  playerMesh.position.set(px, gy + bob, pz);
  playerMesh.quaternion.copy(cam.quaternion);
  playerShadow.position.set(px, gy + 0.04, pz);

  // وحوش بتلف حوالين نفسها
  for (const m of mobs) {
    if (m.wait > 0) { m.wait -= dt; }
    else {
      const dx = m.tx - m.x, dz = m.tz - m.z, d = Math.hypot(dx, dz);
      if (d < 0.15) {
        m.wait = 0.8 + Math.random() * 2.4;
        m.tx = clamp(m.x + (Math.random() - 0.5) * 14, 4, SIZE - 4);
        m.tz = clamp(m.z + (Math.random() - 0.5) * 14, 4, SIZE - 4);
      } else {
        const [nx, nz] = collide(m.x + (dx / d) * m.speed * dt, m.z + (dz / d) * m.speed * dt);
        m.x = nx; m.z = nz;
        m.row = Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 2 : 3) : (dz > 0 ? 0 : 1);
      }
    }
    const mg = terrainH(m.x, m.z);
    m.mesh.position.set(m.x, mg, m.z);
    m.mesh.quaternion.copy(cam.quaternion);
    m.tex.offset.set(0, 1 - (m.row + 1) / 4);
    m.sh.position.set(m.x, mg + 0.03, m.z);
  }

  // كاميرا تالتة الشخص بتلف حوالين اللاعب
  camTarget.set(px, terrainH(px, pz) + PLAYER_H * 0.62, pz);
  const off = new THREE.Vector3(
    Math.sin(camYaw) * Math.cos(camPitch),
    Math.sin(camPitch),
    Math.cos(camYaw) * Math.cos(camPitch),
  ).multiplyScalar(camDist);
  const want = camTarget.clone().add(off);
  want.y = Math.max(want.y, terrainH(want.x, want.z) + 1.2);
  camPos.lerp(want, 1 - Math.pow(0.001, dt));
  cam.position.copy(camPos);
  cam.lookAt(camTarget);
  sunSprite.position.set(cam.position.x - 60, 34, cam.position.z - 150);
}

function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (!playing) return;

  step(dt);

  for (const b of billboards) b.quaternion.copy(cam.quaternion);

  renderer.render(scene, cam);

  frames++;
  fpsAcc += dt;
  if (fpsAcc > 0.5) {
    fpsEl.textContent = Math.round(frames / fpsAcc) + ' fps';
    frames = 0; fpsAcc = 0;
  }
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}

// ---- الواجهة ---------------------------------------------------------------

function buildIntro() {
  const row = document.getElementById('cls-row');
  for (const [key, c] of Object.entries(CLS)) {
    const b = document.createElement('button');
    b.className = 'cls' + (key === chosen ? ' sel' : '');
    b.innerHTML = `<img src="${c.portrait}" alt=""><b>${c.label}</b><small>${c.role}</small>`;
    b.onclick = () => {
      chosen = key;
      row.querySelectorAll('.cls').forEach(x => x.classList.remove('sel'));
      b.classList.add('sel');
    };
    row.appendChild(b);
  }
  document.getElementById('go').onclick = () => start();
}

function start() {
  playing = true;
  document.getElementById('intro').classList.add('hidden');
  document.body.classList.add('playing');
  if (matchMedia('(pointer: coarse)').matches) {
    document.body.classList.add('touch');
    document.getElementById('stick').classList.remove('hidden');
  }
  document.getElementById('hud').classList.remove('hidden');
  document.getElementById('tip').classList.remove('hidden');
  document.getElementById('who-name').textContent = CLS[chosen].label;
  document.getElementById('who-cls').textContent = 'منطقة الرمال · نسخة 3D';
  setTimeout(() => document.getElementById('tip').classList.add('gone'), 6000);
  setClass(chosen);
  camPos.set(px, terrainH(px, pz) + 6, pz + camDist);   // ابدأ ورا اللاعب
}

// ---- التشغيل ---------------------------------------------------------------

fpsEl = document.getElementById('fps');
init();
buildIntro();

const q = new URLSearchParams(location.search);
if (q.get('cls') && CLS[q.get('cls')]) chosen = q.get('cls');
if (q.get('play') === '1') start();
window.RIMAL3D = { start, setClass, get playing() { return playing; } };
