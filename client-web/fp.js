// First-person view for Rimal — renders the same tile world in 3D (Three.js, MIT).
// The server and all game logic stay untouched: this is a second camera over the
// same map/players/mobs data the 2D renderer uses. Toggle with the "منظور" button or V.
import * as THREE from './vendor/three.module.js';

let renderer = null, scene = null, cam = null, canvas = null;
let ready = false, shown = false;
let world = null;
let yaw = 0, pitch = -0.04;
const bills = [];
let last = new Map();          // entity key -> {x, y} for facing
const ents = new Map();        // key -> {mesh, tex, kind, id}
const texCache = new Map();
let frames = 0, fpsT = 0, fpsEl = null;

function groundH(x, z) {
  return Math.sin(x * 0.17) * 0.10 + Math.cos(z * 0.14) * 0.08 + Math.sin((x + z) * 0.085) * 0.05;
}

function tex(url, sheet) {
  const key = url + (sheet ? '|sheet' : '');
  if (texCache.has(key)) return texCache.get(key);
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  if (sheet) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1 / 2, 1 / 4); }
  texCache.set(key, t);
  return t;
}

export function init(w) {
  if (ready) return;
  world = w;
  canvas = document.getElementById('fpc');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xf0c78d, 28, 130);
  scene.background = new THREE.Color(0xf3d09a);
  cam = new THREE.PerspectiveCamera(74, 1, 0.05, 400);

  const skyCv = document.createElement('canvas'); skyCv.width = 4; skyCv.height = 256;
  const sk = skyCv.getContext('2d');
  const skyG = sk.createLinearGradient(0, 0, 0, 256);
  skyG.addColorStop(0.00, '#c98f57');
  skyG.addColorStop(0.35, '#e7b87c');
  skyG.addColorStop(0.62, '#f7d9a6');
  skyG.addColorStop(1.00, '#fdeccb');
  sk.fillStyle = skyG; sk.fillRect(0, 0, 4, 256);
  const skyTex = new THREE.CanvasTexture(skyCv);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  scene.add(new THREE.Mesh(
    new THREE.SphereGeometry(300, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false })
  ));

  const sand = tex(w.art.tiles.sand);
  sand.wrapS = sand.wrapT = THREE.RepeatWrapping;
  sand.repeat.set((w.w + 180) / 3, (w.h + 180) / 3);

  // terrain runs past the map edges so the world doesn't end in a visible line
  const PAD = 90;
  const gw = w.w + PAD * 2, gh = w.h + PAD * 2;
  const geo = new THREE.PlaneGeometry(gw, gh, 140, 140);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const gx = p.getX(i) + gw / 2, gz = p.getZ(i) + gh / 2;
    p.setY(i, groundH(gx - PAD, gz - PAD));
  }
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: sand, color: 0xffd7a1 }));
  ground.position.set(w.w / 2, 0, w.h / 2);
  scene.add(ground);

  // water sheet over the water tiles' bounding box
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let y = 0; y < w.h; y++) {
    const row = w.rows[y] || '';
    for (let x = 0; x < w.w; x++) if (row[x] === '~') {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < z0) z0 = y; if (y > z1) z1 = y;
    }
  }
  if (x1 >= x0) {
    const wt = tex(w.art.tiles.water);
    wt.wrapS = wt.wrapT = THREE.RepeatWrapping;
    wt.repeat.set((x1 - x0 + 1) / 3, (z1 - z0 + 1) / 3);
    const wm = new THREE.Mesh(
      new THREE.PlaneGeometry(x1 - x0 + 1, z1 - z0 + 1),
      new THREE.MeshBasicMaterial({ map: wt, transparent: true, opacity: 0.92 })
    );
    wm.rotation.x = -Math.PI / 2;
    wm.position.set((x0 + x1 + 1) / 2, 0.06, (z0 + z1 + 1) / 2);
    scene.add(wm);
  }

  scene.add(new THREE.HemisphereLight(0xfff2dc, 0xc79457, 1.6));
  const sun = new THREE.DirectionalLight(0xffe6b8, 1.35);
  sun.position.set(-40, 70, -30);
  scene.add(sun);

  const sc = document.createElement('canvas'); sc.width = sc.height = 256;
  const g2 = sc.getContext('2d');
  const rg2 = g2.createRadialGradient(128, 128, 4, 128, 128, 128);
  rg2.addColorStop(0, 'rgba(255,246,220,1)');
  rg2.addColorStop(0.3, 'rgba(255,214,150,.55)');
  rg2.addColorStop(1, 'rgba(255,205,140,0)');
  g2.fillStyle = rg2; g2.fillRect(0, 0, 256, 256);
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(sc), depthWrite: false }));
  sunSprite.scale.set(60, 60, 1);
  sunSprite.position.set(w.w * 0.25, 26, -140);
  scene.add(sunSprite);

  // obstacles as painted billboards (front view, pivot on the bottom edge)
  const billTex = {
    palm: 'assets/art/billboard_palm.webp',
    rock: 'assets/art/billboard_rock.webp',
    tomb: 'assets/art/billboard_tomb.webp',
  };
  const makeBill = (url, h) => {
    const t = new THREE.TextureLoader().load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(h, h);
    geo.translate(0, h / 2, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: t, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide,
    }));
    bills.push(m);
    scene.add(m);
    return m;
  };
  let tombAt = null, bestScore = 0;
  for (let y = 1; y < w.h - 1; y++) {
    const row = w.rows[y] || '';
    for (let x = 1; x < w.w - 1; x++) {
      if (row[x] !== 'R') continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (((w.rows[y + dy] || '')[x + dx] || '.') === 'R') n++;
      }
      const score = n * 10 - (Math.abs(x - w.w / 2) + Math.abs(y - w.h / 2)) * 0.15;
      if (score > bestScore) { bestScore = score; tombAt = { x, y }; }
    }
  }
  world.tombAt = tombAt;
  for (let y = 0; y < w.h; y++) {
    const row = w.rows[y] || '';
    for (let x = 0; x < w.w; x++) {
      const ch = row[x];
      if (ch === 'T') {
        makeBill(billTex.palm, 2.5 + ((x * 7 + y * 3) % 5) * 0.12).position.set(x + 0.5, groundH(x, y), y + 0.5);
      } else if (ch === 'R') {
        if (tombAt && tombAt.x === x && tombAt.y === y) {
          makeBill(billTex.tomb, 3.4).position.set(x + 0.5, groundH(x, y), y + 0.5);
        } else {
          makeBill(billTex.rock, 0.95 + ((x * 5 + y * 11) % 4) * 0.1).position.set(x + 0.5, groundH(x, y), y + 0.5);
        }
      }
    }
  }

  // look controls
  let drag = false, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', e => { drag = true; lx = e.clientX; ly = e.clientY; });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    yaw -= (e.clientX - lx) * 0.0042;
    pitch = Math.max(-1.1, Math.min(0.55, pitch - (e.clientY - ly) * 0.0032));
    lx = e.clientX; ly = e.clientY;
  });
  addEventListener('pointerup', () => { drag = false; });
  addEventListener('pointercancel', () => { drag = false; });
  addEventListener('resize', resize);

  fpsEl = document.getElementById('fp-fps');
  ready = true;
  resize();
}

export function resize() {
  if (!ready) return;
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}

export function active() { return shown; }
export function ready_() { return ready; }

export function show() {
  if (!ready) return;
  shown = true;
  document.body.classList.add('fp');
  canvas.style.display = 'block';
  resize();
}

export function hide() {
  shown = false;
  document.body.classList.remove('fp');
  if (canvas) canvas.style.display = 'none';
}

function sheetMesh(url, scaleY) {
  const t = tex(url, true).clone();
  t.needsUpdate = true;
  t.repeat.set(1 / 2, 1 / 4);
  const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.18, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.scale.set(scaleY * 0.95, scaleY, 1);
  return { mesh, tex: t };
}

function facingFor(key, x, y) {
  const lp = last.get(key);
  let f = null;
  if (lp && (lp.x !== x || lp.y !== y)) {
    f = Math.abs(x - lp.x) >= Math.abs(y - lp.y) ? (x > lp.x ? 'right' : 'left') : (y > lp.y ? 'down' : 'up');
    last.set(key, { x, y });
  } else if (!lp) last.set(key, { x, y });
  return f;
}

const dirRow = { down: 0, up: 1, right: 2, left: 3 };

export function update(st) {
  if (!shown || !ready) return;
  const me = st.players.find(p => p.id === st.you);
  if (!me) return;
  const now = performance.now();

  // smooth follow so tile-by-tile server steps read as walking, not teleporting
  // ?camtomb=1 parks the camera in front of the tomb entrance (screenshot helper)
  const dbgTomb = location.search.indexOf('camtomb') >= 0 && world.tombAt;
  const tx = dbgTomb ? world.tombAt.x + 0.5 : me.x + 0.5;
  const tz = dbgTomb ? world.tombAt.y + 7 : me.y + 0.5;
  const ty = groundH(tx - 0.5, tz - 0.5) + 1.55;
  if (cam.position.distanceTo(new THREE.Vector3(tx, ty, tz)) > 12) cam.position.set(tx, ty, tz);
  else {
    cam.position.x += (tx - cam.position.x) * 0.22;
    cam.position.y += (ty - cam.position.y) * 0.22;
    cam.position.z += (tz - cam.position.z) * 0.22;
  }
  cam.rotation.set(0, 0, 0);
  cam.rotateY(yaw);
  cam.rotateX(pitch);

  const seen = new Set();

  const drawEntity = (key, kind, id, url, x, y, h, moving) => {
    seen.add(key);
    let e = ents.get(key);
    if (!e) {
      e = sheetMesh(url, h);
      e.kind = kind; e.id = id;
      scene.add(e.mesh);
      ents.set(key, e);
    }
    const f = facingFor(key, x, y) || e.facing || 'down';
    e.facing = f;
    e.tex.offset.set(moving ? 1 / 2 : 0, 1 - (dirRow[f] + 1) / 4);
    e.mesh.position.set(x + 0.5, groundH(x, y) + h / 2, y + 0.5);
    e.mesh.quaternion.copy(cam.quaternion);
    e.mesh.visible = true;
  };

  for (const p of st.players) {
    if (p.id === st.you || p.dead) continue;
    const url = st.art.players && st.art.players[p.c];
    if (!url) continue;
    const k = 'p' + p.id;
    const mv = now - (((st.lastPos || {})[k] || {}).at || 0) < 280;
    drawEntity(k, 'p', p.id, url, p.x, p.y, 1.9, mv);
  }
  for (const m of st.mobs) {
    if (m.dead) continue;
    const spec = (st.art.mobs || {})[m.k];
    if (!spec || !spec.img) continue;
    const k = 'm' + m.id;
    const mv = now - (((st.lastPos || {})[k] || {}).at || 0) < 280;
    drawEntity(k, 'm', m.id, spec.img, m.x, m.y, 1.35 * (spec.scale || 1), mv);
  }
  for (const [k, e] of ents) if (!seen.has(k)) e.mesh.visible = false;
  for (const b of bills) b.quaternion.copy(cam.quaternion);

  // cheap distance fade so far billboards don't clutter the horizon
  renderer.render(scene, cam);

  frames++;
  const dtms = now - (fpsEl && fpsEl._t ? fpsEl._t : now);
  if (fpsEl) {
    fpsT += dtms / 1000; fpsEl._t = now;
    if (fpsT > 0.5) { fpsEl.textContent = Math.round(frames / fpsT) + ' fps'; frames = 0; fpsT = 0; }
  }
}

window.FP = { init, show, hide, update, active, ready: ready_, resize };
