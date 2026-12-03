// fx.js — Rimal combat / skill effects for Three.js (MIT, no deps).
// Drop into client-web/ next to rimal3d.js. Import style matches the repo:
//   import * as THREE from './vendor/three.module.js';
//   import { init, spawnDamage, arrow, glow, explode, sandPuff, update,
//            Cooldown, ManaPool, cooldownFraction, manaBarWidth } from './fx.js';
//
// API
//   init(scene, camera)            build all pools (call once, in the browser)
//   spawnDamage(pos, value, crit)  floating damage number (pos = {x,y,z})
//   arrow(from, to)                projectile, flies from->to in ~0.35s + impact puff
//   glow(pos, color)               additive glow that scales up and fades
//   explode(pos)                   orange burst (shared particle pool)
//   sandPuff(pos)                  tan sand burst (same particle pool)
//   update(dt)                     advance everything; dt clamped to 0.05
//   new Cooldown(duration)         start(now) / ready(now) / remaining(now) / fraction(now)
//   new ManaPool(max, value?)      spend(cost) / regen(dt, rate) / fraction()
//   cooldownFraction(cd, now)      0..1 elapsed fraction (pure)
//   manaBarWidth(mana)             e.g. "63.0%" (pure)
//   setCooldownUI(el, cd, now) / setManaBar(el, mana)  tiny DOM helpers (pure logic)
//
// Performance contract: fixed pools, no per-frame allocation. update() creates
// no objects (only reuses module-level temp vectors). Canvases / textures /
// materials / meshes are all created once in init(), never per spawn.
// Damage: 16 sprites. Arrows: 8. Glows: 8. Particles: ONE shared Points,
// 256 particles in preallocated Float32Arrays (explode + sandPuff share it).
// DOM is only touched inside init() (document.createElement('canvas')) and
// inside the set*UI helpers when the caller passes an element, so importing
// this module in Node (for the Cooldown/ManaPool logic test) does not crash.

import * as THREE from './vendor/three.module.js';

// ---------------------------------------------------------------- pools
const DMG_POOL = 16;
const DMG_LIFE = 0.9;
const ARROW_POOL = 8;
const ARROW_TIME = 0.35;
const GLOW_POOL = 8;
const GLOW_LIFE = 0.6;
const PARTICLE_MAX = 256;

// Reused temporaries — the only Vector3/Color objects in the hot path.
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

// ---------------------------------------------------------------- pure logic
// Time is always seconds, passed in by the caller (performance.now()/1000
// in the game, fake times in tests). No Date.now() anywhere in here.
export class Cooldown {
  constructor(duration = 1) {
    this.duration = duration;
    this.startedAt = -Infinity; // never started => ready
  }
  start(now) { this.startedAt = now; }
  ready(now) { return now - this.startedAt >= this.duration; }
  remaining(now) { return Math.max(0, this.duration - (now - this.startedAt)); }
  fraction(now) { // 0 = just started, 1 = ready
    if (this.duration <= 0) return 1;
    const f = (now - this.startedAt) / this.duration;
    return f < 0 ? 0 : f > 1 ? 1 : f;
  }
}

export class ManaPool {
  constructor(max = 100, value = null) {
    this.max = max;
    this.value = value === null ? max : Math.max(0, Math.min(max, value));
  }
  spend(cost) {
    if (cost <= 0) return true;
    if (this.value < cost) return false;
    this.value -= cost;
    return true;
  }
  regen(dt, rate) {
    if (dt <= 0 || rate <= 0) return;
    this.value = Math.min(this.max, this.value + rate * dt);
  }
  set(value) { this.value = Math.max(0, Math.min(this.max, value)); }
  fraction() {
    return this.max <= 0 ? 0 : Math.max(0, Math.min(1, this.value / this.max));
  }
}

export function nowSeconds() {
  return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
}
export function cooldownFraction(cd, now) { return cd.fraction(now); }
export function manaBarWidth(mana) { return (mana.fraction() * 100).toFixed(1) + '%'; }
export function setCooldownUI(el, cd, now) {
  if (!el) return;
  if (el.style) el.style.setProperty('--cooldown-fraction', String(cd.fraction(now)));
  if (el.dataset) el.dataset.ready = cd.ready(now) ? '1' : '0';
  if (el.textContent !== undefined) el.textContent = cd.ready(now) ? '' : cd.remaining(now).toFixed(1);
}
export function setManaBar(el, mana) {
  if (!el) return;
  if (el.style) el.style.width = manaBarWidth(mana);
  if (el.dataset) el.dataset.fraction = String(mana.fraction());
}

// ---------------------------------------------------------------- state
let _scene = null;
let _camera = null;
let _ready = false;

const _dmg = [];   // {sprite, canvas, ctx, texture, active, elapsed}
let _dmgCursor = 0;
const _arrows = []; // {group, from, to, t, active}
let _arrowCursor = 0;
const _glows = []; // {sprite, material, active, elapsed}
let _glowCursor = 0;
let _glowTex = null;

// One shared particle system for explode() + sandPuff().
const _pPos = new Float32Array(PARTICLE_MAX * 3);
const _pCol = new Float32Array(PARTICLE_MAX * 3);
const _pBase = new Float32Array(PARTICLE_MAX * 3);
const _pVel = new Float32Array(PARTICLE_MAX * 3);
const _pLife = new Float32Array(PARTICLE_MAX);
const _pMaxLife = new Float32Array(PARTICLE_MAX);
const _pGrav = new Float32Array(PARTICLE_MAX);
let _pCursor = 0;
let _pGeo = null;
let _pActive = 0;
for (let i = 0; i < PARTICLE_MAX; i++) _pPos[i * 3 + 1] = -9999; // park dead ones

function _drawDamage(slot, text, crit) {
  const ctx = slot.ctx;
  ctx.clearRect(0, 0, slot.canvas.width, slot.canvas.height);
  ctx.font = crit ? 'bold 56px sans-serif' : 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(text, 96, 48);
  ctx.fillStyle = crit ? '#ffd94a' : '#ffffff';
  ctx.fillText(text, 96, 48);
  slot.texture.needsUpdate = true;
}

// pos is {x,y,z}; count/speed/life in plain numbers; colours as hex ints.
function _burst(pos, count, colA, colB, speedMin, speedMax, lifeMin, lifeMax, grav, up) {
  _c1.setHex(colA);
  _c2.setHex(colB);
  for (let n = 0; n < count; n++) {
    // find a dead slot (round-robin scan, at most one full pass)
    let slot = -1;
    for (let k = 0; k < PARTICLE_MAX; k++) {
      const i = (_pCursor + k) % PARTICLE_MAX;
      if (_pLife[i] <= 0) { slot = i; _pCursor = (i + 1) % PARTICLE_MAX; break; }
    }
    if (slot < 0) return; // pool full: drop the rest, never allocate
    const i3 = slot * 3;
    const theta = Math.random() * Math.PI * 2;
    const z = Math.random() * 2 - 1;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    const speed = speedMin + Math.random() * (speedMax - speedMin);
    _pPos[i3] = pos.x; _pPos[i3 + 1] = pos.y; _pPos[i3 + 2] = pos.z;
    _pVel[i3] = r * Math.cos(theta) * speed;
    _pVel[i3 + 1] = (z * 0.7 + up) * speed;
    _pVel[i3 + 2] = r * Math.sin(theta) * speed;
    const mix = Math.random();
    _pBase[i3] = _c1.r + (_c2.r - _c1.r) * mix;
    _pBase[i3 + 1] = _c1.g + (_c2.g - _c1.g) * mix;
    _pBase[i3 + 2] = _c1.b + (_c2.b - _c1.b) * mix;
    _pCol[i3] = _pBase[i3]; _pCol[i3 + 1] = _pBase[i3 + 1]; _pCol[i3 + 2] = _pBase[i3 + 2];
    _pMaxLife[slot] = lifeMin + Math.random() * (lifeMax - lifeMin);
    _pLife[slot] = _pMaxLife[slot];
    _pGrav[slot] = grav;
    _pActive++;
  }
}

// ---------------------------------------------------------------- init
export function init(scene, camera) {
  if (typeof document === 'undefined') {
    throw new Error('fx.init() needs a DOM (document.createElement) — not available in Node');
  }
  _scene = scene;
  _camera = camera;

  // Damage numbers: one canvas + texture + sprite per pool slot, reused.
  for (let i = 0; i < DMG_POOL; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = 192; canvas.height = 96;
    const texture = new THREE.CanvasTexture(canvas);
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(material);
    sprite.visible = false;
    sprite.scale.set(1.4, 0.7, 1);
    scene.add(sprite);
    _dmg.push({ sprite, canvas, ctx: canvas.getContext('2d'), texture, active: false, elapsed: 0 });
  }

  // Shared radial glow texture (drawn once, reused by all glow sprites).
  const gc = document.createElement('canvas');
  gc.width = 128; gc.height = 128;
  const gctx = gc.getContext('2d');
  const grad = gctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(gc);
  for (let i = 0; i < GLOW_POOL; i++) {
    const material = new THREE.SpriteMaterial({
      map: _glowTex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0,
    });
    const sprite = new THREE.Sprite(material);
    sprite.visible = false;
    scene.add(sprite);
    _glows.push({ sprite, material, active: false, elapsed: 0 });
  }

  // Arrows: one Group per slot (shaft + tip + trail), reused.
  const shaftGeo = new THREE.BoxGeometry(0.05, 0.05, 0.6);
  const tipGeo = new THREE.ConeGeometry(0.07, 0.22, 6);
  const trailGeo = new THREE.BoxGeometry(0.02, 0.02, 0.9);
  for (let i = 0; i < ARROW_POOL; i++) {
    const group = new THREE.Group();
    const shaft = new THREE.Mesh(shaftGeo, new THREE.MeshBasicMaterial({ color: 0x8a6a3f }));
    const tip = new THREE.Mesh(tipGeo, new THREE.MeshBasicMaterial({ color: 0xd8d8d8 }));
    tip.rotation.x = Math.PI / 2; // cone +Y -> +Z
    tip.position.z = 0.4;
    const trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({
      color: 0xffe9a8, transparent: true, opacity: 0.45,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    trail.position.z = -0.55;
    group.add(shaft, tip, trail);
    group.visible = false;
    scene.add(group);
    _arrows.push({ group, from: new THREE.Vector3(), to: new THREE.Vector3(), t: 0, active: false });
  }

  // Particles: ONE Points object for every explosion / sand puff.
  _pGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(_pPos, 3);
  const colAttr = new THREE.BufferAttribute(_pCol, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  _pGeo.setAttribute('position', posAttr);
  _pGeo.setAttribute('color', colAttr);
  const points = new THREE.Points(_pGeo, new THREE.PointsMaterial({
    size: 0.22, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  }));
  points.frustumCulled = false;
  scene.add(points);

  _ready = true;
  return true;
}

function _needInit() {
  if (!_ready) throw new Error('fx: call init(scene, camera) before spawning effects');
}

// ---------------------------------------------------------------- spawns
export function spawnDamage(pos, value, crit = false) {
  _needInit();
  const slot = _dmg[_dmgCursor];
  _dmgCursor = (_dmgCursor + 1) % DMG_POOL;
  _drawDamage(slot, crit ? String(value) + '!' : String(value), crit);
  slot.sprite.position.set(pos.x, pos.y + 1.2, pos.z);
  slot.sprite.scale.set(crit ? 2.1 : 1.4, crit ? 1.05 : 0.7, 1);
  slot.sprite.material.opacity = 1;
  slot.sprite.visible = true;
  slot.active = true;
  slot.elapsed = 0;
}

export function arrow(from, to) {
  _needInit();
  const slot = _arrows[_arrowCursor];
  _arrowCursor = (_arrowCursor + 1) % ARROW_POOL;
  slot.from.set(from.x, from.y, from.z);
  slot.to.set(to.x, to.y, to.z);
  slot.t = 0;
  slot.active = true;
  slot.group.position.copy(slot.from);
  slot.group.visible = true;
}

export function glow(pos, color = 0x66ccff) {
  _needInit();
  const slot = _glows[_glowCursor];
  _glowCursor = (_glowCursor + 1) % GLOW_POOL;
  slot.material.color.setHex(typeof color === 'string' ? parseInt(color.replace('#', ''), 16) : color);
  slot.material.opacity = 0.9;
  slot.sprite.position.set(pos.x, pos.y + 0.6, pos.z);
  slot.sprite.scale.set(0.6, 0.6, 1);
  slot.sprite.visible = true;
  slot.active = true;
  slot.elapsed = 0;
}

export function explode(pos) {
  _needInit();
  _burst(pos, 40, 0xffdd55, 0xff4411, 3, 7, 0.5, 0.9, -6, 0.35);
}

export function sandPuff(pos) {
  _needInit();
  _burst(pos, 16, 0xd9b380, 0xa8824f, 1, 2.5, 0.6, 1.0, -2, 0.5);
}

// ---------------------------------------------------------------- update
// No `new` in this function or anything it calls: only reused temp vectors.
export function update(dt) {
  if (!_ready) return;
  if (!(dt > 0)) return;
  if (dt > 0.05) dt = 0.05;

  for (let i = 0; i < DMG_POOL; i++) {
    const s = _dmg[i];
    if (!s.active) continue;
    s.elapsed += dt;
    if (s.elapsed >= DMG_LIFE) { s.active = false; s.sprite.visible = false; continue; }
    s.sprite.position.y += 1.4 * dt;
    s.sprite.material.opacity = 1 - s.elapsed / DMG_LIFE;
  }

  for (let i = 0; i < ARROW_POOL; i++) {
    const a = _arrows[i];
    if (!a.active) continue;
    a.t += dt / ARROW_TIME;
    if (a.t >= 1) {
      a.active = false;
      a.group.visible = false;
      _burst(a.to, 8, 0xfff2cc, 0xd9b380, 0.5, 1.5, 0.3, 0.5, -2, 0.4); // impact puff
      continue;
    }
    _v1.lerpVectors(a.from, a.to, a.t);
    a.group.position.copy(_v1);
    _v2.copy(a.to).sub(a.from).normalize();
    _v3.copy(a.group.position).add(_v2);
    a.group.lookAt(_v3);
  }

  for (let i = 0; i < GLOW_POOL; i++) {
    const g = _glows[i];
    if (!g.active) continue;
    g.elapsed += dt;
    const f = g.elapsed / GLOW_LIFE;
    if (f >= 1) { g.active = false; g.sprite.visible = false; continue; }
    const s = 0.6 + f * 2.4;
    g.sprite.scale.set(s, s, 1);
    g.material.opacity = 0.9 * (1 - f);
  }

  if (_pActive > 0) {
    let any = false;
    for (let i = 0; i < PARTICLE_MAX; i++) {
      if (_pLife[i] <= 0) continue;
      any = true;
      _pLife[i] -= dt;
      const i3 = i * 3;
      if (_pLife[i] <= 0) {
        _pPos[i3 + 1] = -9999;
        _pCol[i3] = 0; _pCol[i3 + 1] = 0; _pCol[i3 + 2] = 0;
        _pActive--;
        continue;
      }
      _pVel[i3 + 1] += _pGrav[i] * dt;
      _pPos[i3] += _pVel[i3] * dt;
      _pPos[i3 + 1] += _pVel[i3 + 1] * dt;
      _pPos[i3 + 2] += _pVel[i3 + 2] * dt;
      const fade = _pLife[i] / _pMaxLife[i];
      _pCol[i3] = _pBase[i3] * fade;
      _pCol[i3 + 1] = _pBase[i3 + 1] * fade;
      _pCol[i3 + 2] = _pBase[i3 + 2] * fade;
    }
    if (any) {
      _pGeo.attributes.position.needsUpdate = true;
      _pGeo.attributes.color.needsUpdate = true;
    }
  }
}
