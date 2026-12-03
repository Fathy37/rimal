// Rimal web client. Talks to the C# server over WebSocket (/ws).
// All art/audio comes from assets/theme.json (Ninja Adventure Asset Pack,
// Pixel-boy, CC0) so the look can be replaced without touching this file.
// Works with keyboard (desktop) and touch (mobile).

'use strict';

const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
ctx.imageSmoothingEnabled = false;

const SKILLS = {
  Blade:  { n: 'ضربة قوية', cd: 5000 },
  Hunter: { n: 'سهم نافذ',  cd: 4000 },
  Mystic: { n: 'جمرة',      cd: 4500 },
};
const CLASS_AR = { Blade: 'السيّاف', Hunter: 'الرامي', Mystic: 'العارف' };
const PORTRAITS = { Blade: 'assets/portraits/sayyaf.jpg', Hunter: 'assets/portraits/rami.jpg', Mystic: 'assets/portraits/arif.jpg' };
let inArena = false, arenaQueued = false, myArenaPts = 0;
const RANGES = { Blade: 1.8, Hunter: 5.5, Mystic: 4.5 }; // basic attack range, tiles (mirrors server)

let ws = null;
let theme = null;
let map = null;                 // {w, h, rows:[string]}
let you = 0;
let myClass = 'Blade';
let players = [], mobs = [], drops = [];
let myName = '', myLevel = 1, myXp = 0, myNext = 100, myCoins = 0;
let invItems = [];
let floats = [];                // damage numbers {x,y,txt,color,until}
let skillReadyAt = 0;
let deadUntil = 0;

// sprite/animation state (client-side only; server sends positions)
const images = {};              // url -> Image
const facing = {};              // entity key -> 'down'|'up'|'left'|'right'
const lastPos = {};             // entity key -> {x,y,at}
const attackFlash = {};         // player name -> timestamp until attack pose shows

const IS_TOUCH = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
if (IS_TOUCH) document.body.classList.add('touch');

// ---------- connect ----------

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onmessage = e => onMsg(JSON.parse(e.data));
  ws.onclose = () => {
    log('انقطع الاتصال بالسيرفر.', 'sys');
    setTimeout(connect, 2000);
  };
}

function send(o) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
  if (o && o.t === 'move') predictStep(o.dx, o.dy);
}

// move the local view of our own character immediately so input feels instant;
// the next authoritative snapshot snaps it back if the server disagrees
function predictStep(dx, dy) {
  const me = players.find(p => p.id === you);
  if (!me || me.dead || !map || (!dx && !dy)) return;
  const nx = me.x + dx, ny = me.y + dy;
  if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) return;
  const ch = (map.rows[ny] || '')[nx] || '.';
  if (ch === 'R' || ch === 'T' || ch === '~') return;
  me.x = nx; me.y = ny;
  const k = 'p' + me.id;
  facing[k] = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
  lastPos[k] = { x: nx, y: ny, at: performance.now() };
}

// ---------- audio ----------

const audio = { unlocked: false, music: null, sfx: {} };

function initAudio() {
  const a = (theme || {}).audio || {};
  if (a.music) {
    audio.music = new Audio();
    audio.music.preload = 'none';
    audio.music.src = a.music;
    audio.music.loop = true;
    audio.music.volume = (a.volume || {}).music ?? 0.35;
  }
  for (const [k, url] of Object.entries(a.sfx || {})) audio.sfx[k] = url;
}

function unlockAudio() {
  if (audio.unlocked) return;
  audio.unlocked = true;
  if (audio.music) { try { audio.music.load(); } catch (e) {} audio.music.play().catch(() => {}); }
}
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

function sfx(kind) {
  if (!audio.unlocked) return;
  const url = audio.sfx[kind];
  if (!url) return;
  const a = new Audio(url);
  a.volume = ((theme.audio || {}).volume || {}).sfx ?? 0.6;
  a.play().catch(() => {});
}

// ---------- auth / screens ----------

$('btn-register').onclick = () => {
  send({ t: 'register', user: $('user').value.trim(), pass: $('pass').value });
};
$('btn-login').onclick = () => {
  send({ t: 'login', user: $('user').value.trim(), pass: $('pass').value });
};
document.querySelectorAll('.cls').forEach(b => {
  b.onclick = () => {
    myClass = b.dataset.cls;
    send({ t: 'create_char', name: $('char-name').value.trim(), cls: b.dataset.cls });
  };
});

function show(id) {
  ['auth', 'create', 'game'].forEach(s => $(s).classList.toggle('hidden', s !== id));
}

// ---------- protocol ----------

function onMsg(m) {
  switch (m.t) {
    case 'ok':
      if (m.what === 'register') {
        $('auth-msg').textContent = 'اتعمل الحساب. دوس دخول.';
      } else if (m.what === 'login' && !m.hasChar) {
        $('auth-msg').textContent = '';
        show('create');
      }
      break;
    case 'error':
      if (!$('auth').classList.contains('hidden')) $('auth-msg').textContent = m.msg;
      else if (!$('create').classList.contains('hidden')) $('create-msg').textContent = m.msg;
      else log(m.msg, 'sys');
      break;
    case 'entered':
      you = m.you; myName = m.name; myLevel = m.lv; myXp = m.xp; myNext = m.next;
      $('btn-skill').textContent = (SKILLS[myClass] || {}).n || 'مهارة';
      document.body.classList.add('in-game');
      show('game');
      resize();
      break;
    case 'map':
      map = m;
      ground = null;
      break;
    case 'snap':
      notePositions(m.ps, m.ms);
      players = m.ps; mobs = m.ms; drops = m.ds || [];
      updateHud();
      break;
    case 'progress':
      myLevel = m.lv; myXp = m.xp; myNext = m.next;
      if (m.coins != null) myCoins = m.coins;
      if (m.ap != null) myArenaPts = m.ap;
      break;
    case 'inv':
      myCoins = m.coins;
      invItems = m.items || [];
      renderInv();
      break;
    case 'arena_top':
      renderTop(m.rows || []);
      break;
    case 'ev': {
      const me = players.find(p => p.id === you);
      if (m.k === 'hit' || m.k === 'skill') {
        attackFlash[m.by] = performance.now() + 250;
        sfx(m.k);
        const mob = mobs.find(x => x.id === m.id);
        if (mob) floats.push({
          x: mob.x, y: mob.y, txt: '-' + m.dmg,
          color: m.k === 'skill' ? '#f1c40f' : '#fff',
          until: performance.now() + 700,
        });
      } else if (m.k === 'mob_hit') {
        if (me && m.n === myName) {
          floats.push({ x: me.x, y: me.y, txt: '-' + m.dmg, color: '#e74c3c', until: performance.now() + 700 });
        }
        log(`${m.n} اتضرب (${m.dmg})`, 'sys');
      } else if (m.k === 'heal') {
        if (me && m.n === myName) {
          floats.push({ x: me.x, y: me.y, txt: '+' + m.amt, color: '#2ecc71', until: performance.now() + 800 });
        }
      } else if (m.k === 'mob_down') {
        sfx('mob_down');
        log(`${m.by} قضى على جرو الرمل (+${m.xp} خبرة، +${m.coins} كوينز)`, 'sys');
      } else if (m.k === 'level_up') {
        sfx('level_up');
        log(`${m.n} وصل لمستوى ${m.lv}!`, 'sys');
      } else if (m.k === 'pickup') {
        if (m.n === myName) sfx('pickup');
        log(`${m.n} لقط ${m.ar}`, 'sys');
      } else if (m.k === 'use') {
        if (m.n === myName) sfx('use');
        log(`${m.n} استخدم ${m.ar}`, 'sys');
      } else if (m.k === 'died') {
        log(`${m.n} مات`, 'sys');
        if (m.n === myName) {
          sfx('died');
          deadUntil = performance.now() + 5000;
          $('death').classList.remove('hidden');
        }
      } else if (m.k === 'revive') {
        log(`${m.n} رجع للحياة`, 'sys');
        if (m.n === myName) $('death').classList.add('hidden');
      } else if (m.k === 'pvp_hit' || m.k === 'pvp_skill') {
        attackFlash[m.by] = performance.now() + 250;
        sfx(m.k === 'pvp_skill' ? 'skill' : 'hit');
        const t = players.find(x => x.n === m.n);
        if (t) floats.push({ x: t.x, y: t.y, txt: '-' + m.dmg, color: m.k === 'pvp_skill' ? '#f1c40f' : '#ff8a80', until: performance.now() + 700 });
      } else if (m.k === 'arena_wait') {
        arenaQueued = true; syncArenaBtn();
        log('في قائمة الأرينا… أول ما ينضم منافس الماتش يبدأ. دوّس أرينا تاني للانسحاب', 'sys');
      } else if (m.k === 'arena_leave') {
        arenaQueued = false; syncArenaBtn();
        log('انسحبت من قائمة الأرينا', 'sys');
      } else if (m.k === 'arena_start') {
        arenaQueued = false;
        inArena = (m.a === myName || m.b === myName);
        syncArenaBtn();
        log(`ماتش أرينا: ${m.a} ضد ${m.b} — اللي يوصل بخصمه للصفر يكسب ٣ نقاط`, 'sys');
      } else if (m.k === 'arena_end') {
        inArena = false; syncArenaBtn();
        if (m.w === myName) { myArenaPts = m.pts; sfx('level_up'); }
        log(m.l ? `${m.w} كسب ماتش الأرينا ضد ${m.l} (+٣ نقاط — رصيده ${m.pts})` : `${m.w} كسب بالانسحاب (+٣ نقاط — رصيده ${m.pts})`, 'sys');
        updateHud();
      } else if (m.k === 'arena_draw') {
        inArena = false; syncArenaBtn();
        log(`ماتش الأرينا خلص بالتعادل (${m.a} و ${m.b})`, 'sys');
      } else if (m.k === 'join') {
        log(`${m.n} دخل اللعبة`, 'sys');
      } else if (m.k === 'leave') {
        log(`${m.n} خرج`, 'sys');
      }
      break;
    }
    case 'chat':
      log(`${m.from}: ${m.msg}`);
      break;
  }
}

// Track facing + movement per entity from snapshot deltas (server sends none).
function notePositions(ps, ms) {
  const now = performance.now();
  for (const p of ps) {
    const k = 'p' + p.id, lp = lastPos[k];
    if (lp && (lp.x !== p.x || lp.y !== p.y)) {
      facing[k] = Math.abs(p.x - lp.x) >= Math.abs(p.y - lp.y)
        ? (p.x > lp.x ? 'right' : 'left')
        : (p.y > lp.y ? 'down' : 'up');
      lastPos[k] = { x: p.x, y: p.y, at: now };
    } else if (!lp) lastPos[k] = { x: p.x, y: p.y, at: 0 };
  }
  for (const m of ms) {
    const k = 'm' + m.id, lp = lastPos[k];
    if (lp && (lp.x !== m.x || lp.y !== m.y)) {
      facing[k] = Math.abs(m.x - lp.x) >= Math.abs(m.y - lp.y)
        ? (m.x > lp.x ? 'right' : 'left')
        : (m.y > lp.y ? 'down' : 'up');
      lastPos[k] = { x: m.x, y: m.y, at: now };
    } else if (!lp) lastPos[k] = { x: m.x, y: m.y, at: 0 };
  }
}

function isMoving(key) {
  const lp = lastPos[key];
  return !!lp && performance.now() - lp.at < 260;
}

// ---------- HUD / log / inventory ----------

function updateHud() {
  const me = players.find(p => p.id === you);
  $('hud-name').textContent = myName ? `${myName} — ${CLASS_AR[myClass] || ''} — مستوى ${myLevel}` : '';
  if (me) {
    $('hud-hp').textContent = `${me.hp}/${me.mhp}`;
    const hf = $('hpfill');
    if (hf) hf.style.width = Math.max(0, Math.min(100, (me.hp / me.mhp) * 100)) + '%';
  }
  $('hud-xp').textContent = `${myXp}/${myNext}`;
  const xf = $('xpfill');
  if (xf) xf.style.width = (myNext ? Math.max(0, Math.min(100, (myXp / myNext) * 100)) : 0) + '%';
  $('hud-coins').textContent = `🪙 ${myCoins}`;
  $('hud-ap').textContent = `أرينا ${myArenaPts}`;
}

function renderTop(rows) {
  const el = $('top-list');
  el.innerHTML = '';
  if (!rows.length) {
    const d = document.createElement('div');
    d.className = 'top-row';
    d.textContent = 'لسه مفيش نقاط — العبوا ماتشات أرينا!';
    el.appendChild(d);
  }
  rows.forEach((r, i) => {
    const d = document.createElement('div');
    d.className = 'top-row' + (r.n === myName ? ' me' : '');
    d.textContent = `${i + 1}. ${r.n} — ${CLASS_AR[r.c] || r.c} — ${r.pts} نقطة`;
    el.appendChild(d);
  });
  $('top-panel').classList.remove('hidden');
}

function syncArenaBtn() {
  const b = $('btn-arena');
  if (b) b.classList.toggle('on', arenaQueued || inArena);
}

function log(text, cls) {
  const el = $('log');
  const d = document.createElement('div');
  if (cls) d.className = cls;
  d.textContent = text;
  el.appendChild(d);
  while (el.children.length > 8) el.removeChild(el.firstChild);
}

function renderInv() {
  $('inv-portrait').src = PORTRAITS[myClass] || '';
  $('inv-name').textContent = myName;
  $('inv-class').textContent = `${CLASS_AR[myClass] || ''} — مستوى ${myLevel}`;
  $('inv-coins').textContent = `🪙 ${myCoins} كوينز`;
  const list = $('inv-list');
  list.innerHTML = '';
  if (!invItems.length) {
    list.innerHTML = '<div class="inv-empty">فاضية — اضرب الوحوش ولمّع الغنائم</div>';
    return;
  }
  for (const it of invItems) {
    const row = document.createElement('div');
    row.className = 'inv-row';
    const icon = document.createElement('canvas');
    icon.width = icon.height = 32;
    icon.className = 'inv-icon';
    const dctx = icon.getContext('2d');
    dctx.imageSmoothingEnabled = false;
    const spec = (theme.drops || {})[it.id] || (theme.drops || {}).default;
    if (spec && images[spec.img]) dctx.drawImage(images[spec.img], 0, 0, 32, 32);
    row.appendChild(icon);
    const label = document.createElement('span');
    label.textContent = `${it.ar} ×${it.qty}`;
    row.appendChild(label);
    if (it.use) {
      const b = document.createElement('button');
      b.textContent = 'استخدام';
      b.onclick = () => send({ t: 'use', id: it.id });
      row.appendChild(b);
    }
    list.appendChild(row);
  }
}

// ---------- input: keyboard ----------

const DIRS = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};
const held = new Set();

window.addEventListener('keydown', e => {
  if ($('game').classList.contains('hidden')) return;
  const chatOpen = !$('chatbar').classList.contains('hidden');
  if (e.code === 'Enter') {
    toggleChat();
    e.preventDefault();
    return;
  }
  if (chatOpen) return;
  if (e.code === 'Space') { doAttack(); e.preventDefault(); return; }
  if (e.code === 'KeyQ') { doSkill(); return; }
  if (e.code === 'KeyI') { toggleInv(); return; }
  if (e.code === 'KeyZ') { setAuto(!auto); return; }
  if (e.code === 'KeyX') { send({ t: 'arena' }); return; }
  if (DIRS[e.code]) { setAuto(false); held.add(e.code); e.preventDefault(); }
});

window.addEventListener('keyup', e => held.delete(e.code));

setInterval(() => {
  if (!map || $('game').classList.contains('hidden')) return;
  for (const code of held) {
    const d = DIRS[code];
    if (d) { send({ t: 'move', dx: d[0], dy: d[1] }); break; }
  }
}, 140);

// ---------- auto-combat: chase + attack the nearest mob; any manual input stops it ----------

let auto = false;
function setAuto(on) {
  if (auto === on) return;
  auto = on;
  const b = $('btn-auto');
  if (b) b.classList.toggle('on', auto);
  log(auto ? 'الأوتو شغال: هيقاتل أقرب وحش لوحده. أي حركة منك بتوقفه.' : 'الأوتو اتوقف.', 'sys');
}

setInterval(() => {
  if (!auto || !map || $('game').classList.contains('hidden')) return;
  if (deadUntil > performance.now()) return;
  const me = players.find(p => p.id === you);
  if (!me || me.dead) return;
  if (inArena) {
    // arena auto: chase the opponent
    const opp = players.find(p => p.id !== you && p.ar && !p.dead);
    if (!opp) return;
    const rngA = (RANGES[myClass] || 1.8) + 0.25;
    const dA = Math.hypot(opp.x - me.x, opp.y - me.y);
    if (dA <= rngA) { send({ t: 'attack' }); return; }
    const adx = opp.x - me.x, ady = opp.y - me.y;
    if (Math.abs(adx) > Math.abs(ady)) send({ t: 'move', dx: Math.sign(adx), dy: 0 });
    else if (ady !== 0) send({ t: 'move', dx: 0, dy: Math.sign(ady) });
    else send({ t: 'move', dx: Math.sign(adx), dy: 0 });
    return;
  }
  const rng = (RANGES[myClass] || 1.8) + 0.25;
  let best = null, bd = 6.5; // auto aggro radius
  for (const m of mobs) {
    if (!m.a) continue;
    const d = Math.hypot(m.x - me.x, m.y - me.y);
    if (d < bd) { bd = d; best = m; }
  }
  if (!best) return;
  if (bd <= rng) { send({ t: 'attack' }); return; }
  const dx = best.x - me.x, dy = best.y - me.y;
  if (Math.abs(dx) > Math.abs(dy)) send({ t: 'move', dx: Math.sign(dx), dy: 0 });
  else if (dy !== 0) send({ t: 'move', dx: 0, dy: Math.sign(dy) });
  else if (dx !== 0) send({ t: 'move', dx: Math.sign(dx), dy: 0 });
}, 230);

// ---------- input: actions ----------

function doAttack() { setAuto(false); send({ t: 'attack' }); }

function doSkill() {
  setAuto(false);
  const now = performance.now();
  if (now < skillReadyAt) return;
  const cd = (SKILLS[myClass] || {}).cd || 4000;
  skillReadyAt = now + cd;
  send({ t: 'skill' });
  const b = $('btn-skill');
  b.classList.add('cooling');
  setTimeout(() => b.classList.remove('cooling'), cd);
}

function toggleChat() {
  const bar = $('chatbar');
  if (bar.classList.contains('hidden')) {
    bar.classList.remove('hidden');
    $('chat-input').focus();
  } else {
    const v = $('chat-input').value.trim();
    if (v) send({ t: 'chat', msg: v });
    $('chat-input').value = '';
    bar.classList.add('hidden');
    cv.focus();
  }
}

function toggleInv() { $('inv-panel').classList.toggle('hidden'); }

cv.addEventListener('pointerdown', e => {
  if (IS_TOUCH) return; // on touch, use the buttons/joystick
  setAuto(false);
  const t = tileAt(e.clientX, e.clientY);
  if (!t) return;
  const mob = mobs.find(m => m.a && m.x === t.x && m.y === t.y);
  if (mob) { doAttack(); return; }
  const me = players.find(p => p.id === you);
  if (me) {
    const dx = t.x - me.x, dy = t.y - me.y;
    if (Math.abs(dx) > Math.abs(dy)) send({ t: 'move', dx: Math.sign(dx), dy: 0 });
    else if (dy !== 0) send({ t: 'move', dx: 0, dy: Math.sign(dy) });
    else if (dx !== 0) send({ t: 'move', dx: Math.sign(dx), dy: 0 });
  }
});

// ---------- input: touch controls ----------

$('btn-attack').addEventListener('pointerdown', e => { e.preventDefault(); doAttack(); });
$('btn-auto').addEventListener('pointerdown', e => { e.preventDefault(); setAuto(!auto); });
$('btn-arena').addEventListener('pointerdown', e => { e.preventDefault(); send({ t: 'arena' }); });
$('hud-ap').addEventListener('pointerdown', e => {
  e.preventDefault();
  const p = $('top-panel');
  if (!p.classList.contains('hidden')) { p.classList.add('hidden'); return; }
  send({ t: 'arena_top' });
});
$('btn-skill').addEventListener('pointerdown', e => { e.preventDefault(); doSkill(); });
$('btn-inv').addEventListener('pointerdown', e => { e.preventDefault(); toggleInv(); });
$('btn-chat').addEventListener('pointerdown', e => { e.preventDefault(); toggleChat(); });

const joy = $('joy'), knob = $('joy-knob');
let joyActive = false, joyDir = null, joyTimer = null, joyPointerId = null;

function joyUpdate(e) {
  const r = joy.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let dx = e.clientX - cx, dy = e.clientY - cy;
  const max = r.width / 2;
  const len = Math.hypot(dx, dy) || 1;
  const clamped = Math.min(len, max);
  dx = dx / len * clamped; dy = dy / len * clamped;
  knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  if (Math.abs(dx) < 8 && Math.abs(dy) < 8) joyDir = null;
  else if (Math.abs(dx) > Math.abs(dy)) joyDir = [Math.sign(dx), 0];
  else joyDir = [0, Math.sign(dy)];
}

joy.addEventListener('pointerdown', e => {
  e.preventDefault();
  setAuto(false);
  joyActive = true; joyPointerId = e.pointerId;
  joy.setPointerCapture(e.pointerId);
  joyUpdate(e);
  if (!joyTimer) joyTimer = setInterval(() => {
    if (joyDir && !$('game').classList.contains('hidden'))
      send({ t: 'move', dx: joyDir[0], dy: joyDir[1] });
  }, 140);
});
joy.addEventListener('pointermove', e => {
  if (!joyActive || e.pointerId !== joyPointerId) return;
  joyUpdate(e);
});
function joyEnd(e) {
  if (e.pointerId !== joyPointerId) return;
  joyActive = false; joyDir = null; joyPointerId = null;
  clearInterval(joyTimer); joyTimer = null;
  knob.style.transform = 'translate(-50%, -50%)';
}
joy.addEventListener('pointerup', joyEnd);
joy.addEventListener('pointercancel', joyEnd);

// ---------- rendering ----------

function resize() {
  const t = theme.tileSize;
  const cols = Math.min(map ? map.w : 60, Math.floor(window.innerWidth / t));
  const rows = Math.min(map ? map.h : 40, Math.floor(window.innerHeight / t));
  cv.width = cols * t;
  cv.height = rows * t;
  ctx.imageSmoothingEnabled = false;
  gradeG = gradeM = gradeV = gradeS = null; // rebuild grade gradients for the new size
}

// warm desert grade + vignette gradients, cached per canvas size
let gradeG = null, gradeM = null, gradeV = null, gradeS = null;
function buildGrade() {
  const w = cv.width, h = cv.height;
  gradeG = ctx.createLinearGradient(0, 0, 0, h);
  gradeG.addColorStop(0, 'rgba(255,196,110,0.10)');
  gradeG.addColorStop(0.6, 'rgba(120,60,10,0.10)');
  gradeG.addColorStop(1, 'rgba(58,26,4,0.22)');
  gradeM = ctx.createLinearGradient(0, 0, 0, h);
  gradeM.addColorStop(0, '#fff3da');
  gradeM.addColorStop(1, '#e2b787');
  gradeS = ctx.createRadialGradient(w * 0.85, h * 0.06, 10, w * 0.85, h * 0.06, Math.max(w, h) * 0.7);
  gradeS.addColorStop(0, 'rgba(255,218,152,0.30)');
  gradeS.addColorStop(1, 'rgba(255,218,152,0)');
  gradeV = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.40, w / 2, h / 2, Math.max(w, h) * 0.72);
  gradeV.addColorStop(0, 'rgba(20,10,0,0)');
  gradeV.addColorStop(1, 'rgba(24,12,0,0.34)');
}

function drawShadow(sx, sy, rx, ry) {
  ctx.fillStyle = 'rgba(52,28,8,.34)';
  ctx.beginPath();
  ctx.ellipse(sx - rx * 0.45, sy + 1, rx, ry, -0.12, 0, Math.PI * 2);
  ctx.fill();
}
window.addEventListener('resize', resize);

function camera() {
  const me = players.find(p => p.id === you);
  const t = theme.tileSize;
  const cols = cv.width / t, rows = cv.height / t;
  const cx = me ? me.x : map.w / 2, cy = me ? me.y : map.h / 2;
  return {
    ox: Math.max(0, Math.min(map.w - cols, Math.round(cx - cols / 2))),
    oy: Math.max(0, Math.min(map.h - rows, Math.round(cy - rows / 2))),
  };
}

function tileAt(clientX, clientY) {
  if (!map || !theme) return null;
  const r = cv.getBoundingClientRect();
  const t = theme.tileSize;
  const { ox, oy } = camera();
  const x = Math.floor((clientX - r.left) / t) + ox;
  const y = Math.floor((clientY - r.top) / t) + oy;
  if (x < 0 || y < 0 || x >= map.w || y >= map.h) return null;
  return { x, y };
}

function groundTile(ch, wx, wy) {
  const spec = theme.tiles[ch] || theme.tiles['.'];
  const v = spec.variants;
  if (v && v.length) {
    const h = ((wx * 73856093) ^ (wy * 19349663)) >>> 0;
    const r = h % 100;
    if (r < 9) return v[0];
    if (r < 14 && v[1]) return v[1];
  }
  return spec.base;
}

function tilesetImg() { return images[theme.tileset]; }

// draw a tileset region [col,row,wTiles,hTiles] anchored bottom-center on tile (gx,gy)
function drawSpriteRegion(reg, gx, gy) {
  const t = theme.tileSize, s = theme.src, ts = tilesetImg();
  if (!ts) return;
  const [c, r, w, h] = reg;
  ctx.drawImage(
    ts, c * s, r * s, w * s, h * s,
    Math.round(gx * t + t / 2 - (w * t) / 2),
    Math.round((gy + 1) * t - h * t),
    w * t, h * t);
}

// ---- procedural painterly desert (mock-up style; visuals only) ----
let ground = null;
let waterTiles = [];

function hash2(x, y) { return ((x * 73856093) ^ (y * 19349663)) >>> 0; }

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function paintRock(g, px, py, t, h) {
  g.fillStyle = 'rgba(60,32,8,0.26)';
  g.beginPath();
  g.ellipse(px + t * 0.30, py + t * 0.88, t * 0.58, t * 0.18, -0.35, 0, Math.PI * 2);
  g.fill();
  const grad = g.createLinearGradient(px + t, py, px, py + t);
  grad.addColorStop(0, '#d3b78c');
  grad.addColorStop(0.55, '#a8895c');
  grad.addColorStop(1, '#6b522e');
  g.fillStyle = grad;
  rr(g, px + 3, py + 2, t - 6, t - 5, 5);
  g.fill();
  g.fillStyle = 'rgba(255,236,195,0.42)';
  rr(g, px + 5, py + 3, t - 13, 6, 3);
  g.fill();
  g.strokeStyle = 'rgba(70,50,25,0.45)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(px + 7 + h % 9, py + 9);
  g.lineTo(px + 11 + h % 7, py + t - 8);
  g.stroke();
}

function paintWater(g, px, py, t, h) {
  const wg = g.createLinearGradient(px, py, px + t, py + t);
  wg.addColorStop(0, '#74d2c4');
  wg.addColorStop(1, '#35828e');
  g.fillStyle = wg;
  g.fillRect(px, py, t, t);
  g.fillStyle = 'rgba(255,224,160,0.22)';
  g.fillRect(px + (h % 18), py + 5 + (h % 9), 9, 2);
  g.fillRect(px + (h % 11), py + 19 + (h % 5), 6, 1);
}

function buildGround() {
  if (!map || !theme) return;
  const t = theme.tileSize;
  ground = document.createElement('canvas');
  ground.width = map.w * t;
  ground.height = map.h * t;
  const g = ground.getContext('2d');
  const artT = (theme.art && theme.art.tiles) || {};
  const imgSand = images[artT.sand], imgDunes = images[artT.dunes];
  const imgWater = images[artT.water], imgRuins = images[artT.ruins];
  const imgTomb = images[artT.tomb];
  const painted = !!imgSand;
  const lg = g.createLinearGradient(ground.width, 0, 0, ground.height);
  lg.addColorStop(0, '#eec480');
  lg.addColorStop(0.5, '#d9a45f');
  lg.addColorStop(1, '#b87e40');
  g.fillStyle = lg;
  g.fillRect(0, 0, ground.width, ground.height);
  for (let i = 0; !painted && i < 26; i++) {
    const y0 = (i / 26) * ground.height + (hash2(i, 7) % 40);
    g.strokeStyle = i % 2 ? 'rgba(255,226,172,0.10)' : 'rgba(118,68,24,0.10)';
    g.lineWidth = 14 + (hash2(i, 3) % 18);
    g.beginPath();
    for (let x = 0; x <= ground.width; x += 24) {
      const y = y0 + Math.sin(x / 180 + i * 1.7) * 26 + Math.sin(x / 61 + i) * 7;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  waterTiles = [];
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const ch = (map.rows[y] || '')[x] || '.';
      const px = x * t, py = y * t;
      const h = hash2(x, y);
      if (painted) {
        // sample a 128px region of the 512 texture per tile so each texture
        // spans a 4x4-tile block (no checkerboard, keeps texture detail)
        const sx = (x % 4) * 128, sy = (y % 4) * 128;
        const bh = hash2(x >> 2, y >> 2);
        if (ch === '~') {
          if (imgWater) g.drawImage(imgWater, sx, sy, 128, 128, px, py, t, t);
          waterTiles.push({ x, y });
        } else if (ch === 'R') {
          let rocks = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            if (((map.rows[y + dy] || '')[x + dx] || '.') === 'R') rocks++;
          }
          const ri = (rocks >= 4 && imgTomb) ? imgTomb : (imgRuins || imgSand);
          g.drawImage(ri, sx, sy, 128, 128, px, py, t, t);
          paintRock(g, px, py, t, h);
        } else {
          const si = (bh % 4 === 0 && imgDunes) ? imgDunes : imgSand;
          g.drawImage(si, sx, sy, 128, 128, px, py, t, t);
        }
        continue;
      }
      if (ch === '~') { paintWater(g, px, py, t, h); waterTiles.push({ x, y }); continue; }
      for (let i = 0; i < 3; i++) {
        const sx = px + (h >> (i * 6)) % t, sy = py + (h >> (i * 6 + 3)) % t;
        g.fillStyle = i % 2 ? 'rgba(255,232,182,0.20)' : 'rgba(110,65,25,0.16)';
        g.fillRect(sx, sy, 2, 1);
      }
      if (h % 11 === 0) {
        g.strokeStyle = 'rgba(120,72,28,0.13)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.arc(px + t / 2 + (h % 9) - 4, py + t / 2, 4 + h % 9, Math.PI * 1.05, Math.PI * 1.9);
        g.stroke();
      }
      if (ch === 'R') paintRock(g, px, py, t, h);
    }
  }
  // soft sandy shoreline around water
  for (const w of waterTiles) {
    const px = w.x * t, py = w.y * t;
    const at = (x, y) => (map.rows[y] || '')[x] || '.';
    g.fillStyle = 'rgba(222,176,110,0.55)';
    if (at(w.x, w.y - 1) !== '~') { g.beginPath(); g.ellipse(px + t / 2, py + 1, t * 0.55, 3.5, 0, 0, Math.PI * 2); g.fill(); }
    if (at(w.x, w.y + 1) !== '~') { g.beginPath(); g.ellipse(px + t / 2, py + t - 1, t * 0.55, 3.5, 0, 0, Math.PI * 2); g.fill(); }
    if (at(w.x - 1, w.y) !== '~') { g.beginPath(); g.ellipse(px + 1, py + t / 2, 3.5, t * 0.55, 0, 0, Math.PI * 2); g.fill(); }
    if (at(w.x + 1, w.y) !== '~') { g.beginPath(); g.ellipse(px + t - 1, py + t / 2, 3.5, t * 0.55, 0, 0, Math.PI * 2); g.fill(); }
  }
}

function drawPalm(gx, gy) {
  const t = theme.tileSize;
  const cx = gx * t + t / 2, by = (gy + 1) * t;
  const sway = Math.sin(performance.now() / 900 + gx) * 1.5;
  ctx.strokeStyle = '#6b4526';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, by);
  ctx.quadraticCurveTo(cx - 3, by - t * 0.7, cx + 2 + sway, by - t * 1.25);
  ctx.stroke();
  const tx = cx + 2 + sway, ty = by - t * 1.25;
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI * 0.92 + i * (Math.PI / 3.1);
    const len = t * (0.62 + (i % 3) * 0.1);
    const ex = tx + Math.cos(a) * len, ey = ty + Math.sin(a) * len * 0.55 + t * 0.12;
    ctx.strokeStyle = i % 2 ? '#66803a' : '#7d9a48';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(tx + Math.cos(a) * len * 0.6, ty + Math.sin(a) * len * 0.28 - 4, ex, ey);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a5c2c';
  ctx.beginPath(); ctx.arc(tx - 2, ty + 3, 2.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(tx + 3, ty + 4, 2.2, 0, Math.PI * 2); ctx.fill();
}

function drawWaterShimmer(ox, oy, cols, rows, t) {
  const ph = performance.now() / 1000;
  for (const w of waterTiles) {
    const sx = (w.x - ox) * t, sy = (w.y - oy) * t;
    if (sx < -t || sy < -t || sx > cv.width || sy > cv.height) continue;
    const a = 0.10 + 0.10 * Math.sin(ph * 2 + (w.x * 3 + w.y * 5));
    ctx.fillStyle = `rgba(255,226,160,${a.toFixed(3)})`;
    ctx.fillRect(sx + ((ph * 14 + w.x * 7) % (t - 8)), sy + 8, 8, 2);
  }
}

function draw() {
  requestAnimationFrame(draw);
  if (!map || !theme || $('game').classList.contains('hidden')) return;
  if (window.FP && window.FP.active()) {
    window.FP.update({ players, mobs, drops, you, art: theme.art, lastPos });
    return;
  }
  const t = theme.tileSize;
  const { ox, oy } = camera();
  const cols = cv.width / t, rows = cv.height / t;
  const ts = tilesetImg();

  ctx.fillStyle = '#1a1207';
  ctx.fillRect(0, 0, cv.width, cv.height);

  // ground layer (prerendered painterly desert)
  if (!ground) buildGround();
  if (ground) ctx.drawImage(ground, ox * t, oy * t, cv.width, cv.height, 0, 0, cv.width, cv.height);
  drawWaterShimmer(ox, oy, cols, rows, t);

  // ground drops (bobbing icons)
  const bob = Math.sin(performance.now() / 300) * 2;
  for (const d of drops) {
    const spec = (theme.drops || {})[d.k] || (theme.drops || {}).default || {};
    const img = spec.img && images[spec.img];
    if (!img) continue;
    const px = (d.x - ox) * t, py = (d.y - oy) * t + bob;
    ctx.drawImage(img, px + t / 8, py + t / 8, t * 3 / 4, t * 3 / 4);
  }

  // obstacles + entities in one y-sorted pass so canopies overlap correctly
  const drawables = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const ch = (map.rows[oy + y] || '')[ox + x] || '.';
      if (ch === 'T') drawables.push({ y: oy + y + 0.5, kind: 'palm', gx: x, gy: y });
    }
  }
  for (const m of mobs) {
    if (!m.a) continue;
    drawables.push({ y: m.y, kind: 'mob', m });
  }
  for (const p of players) {
    drawables.push({ y: p.y + 0.01, kind: 'player', p });
  }
  drawables.sort((a, b) => a.y - b.y);

  for (const d of drawables) {
    if (d.kind === 'palm') {
      drawShadow(d.gx * t + t / 2, (d.gy + 1) * t - 3, t * 0.55, t * 0.16);
      drawPalm(d.gx, d.gy);
    } else if (d.kind === 'mob') {
      drawShadow((d.m.x - ox) * t + t / 2, (d.m.y - oy + 1) * t - 2, t * 0.34, t * 0.12);
      drawMob(d.m, ox, oy);
    } else {
      drawShadow((d.p.x - ox) * t + t / 2, (d.p.y - oy + 1) * t - 2, t * 0.34, t * 0.12);
      drawPlayer(d.p, ox, oy);
    }
  }

  // warm desert grade + vignette (visual only; damage numbers drawn after stay crisp)
  if (!gradeG) buildGrade();
  ctx.fillStyle = gradeG; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = gradeM; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = gradeS; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = gradeV; ctx.fillRect(0, 0, cv.width, cv.height);

  const now = performance.now();
  floats = floats.filter(f => f.until > now);
  for (const f of floats) {
    const rise = (1 - (f.until - now) / 700) * 14;
    ctx.fillStyle = f.color || '#fff';
    ctx.font = 'bold 13px Tahoma';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
    const px = (f.x - ox) * t + t / 2, py = (f.y - oy) * t - 6 - rise;
    ctx.strokeText(f.txt, px, py);
    ctx.fillText(f.txt, px, py);
  }

  // death countdown
  if (!$('death').classList.contains('hidden')) {
    const left = Math.max(0, Math.ceil((deadUntil - now) / 1000));
    $('death-count').textContent = left > 0 ? `هترجع بعد ${left} ثواني…` : 'بترجع…';
  }
}

function drawPlayer(p, ox, oy) {
  const t = theme.tileSize;
  const spec = (theme.players || {})[p.c] || {};
  const img = spec.img && images[spec.img];
  const key = 'p' + p.id;
  const gx = p.x - ox, gy = p.y - oy;
  if (gx < -2 || gy < -2 || gx > cv.width / t + 1 || gy > cv.height / t + 1) return;

  ctx.globalAlpha = p.dead ? 0.35 : 1;
  const artP = theme.art && (theme.art.players || {})[p.c];
  const aimg = artP && images[artP];
  if (aimg) {
    const sh = theme.art.sheet;
    const f = sh.frame;
    const row = (sh.dirRow || {})[facing[key] || 'down'] ?? 0;
    const col = isMoving(key) ? (sh.walkCol ?? 1) : (sh.idleCol ?? 0);
    const sc = sh.playerScale || 2;
    const w = t * sc, h = t * sc;
    ctx.drawImage(aimg, col * f, row * f, f, f, Math.round(gx * t + t / 2 - w / 2), Math.round((gy + 1) * t - h), w, h);
    if (p.id === you) {
      ctx.strokeStyle = 'rgba(255,210,120,.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(gx * t + t / 2, (gy + 1) * t - 4, t * 0.42, t * 0.15, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawEntityOverlay(p.n, p.hp, p.mhp, gx, gy - (sc - 1), p.id === you);
    ctx.globalAlpha = 1;
    return;
  }
  if (img) {
    const cs = theme.charSheet;
    const s = theme.src;
    const dir = facing[key] || 'down';
    const col = (cs.dirCol || {})[dir] ?? 0;
    let row = cs.idleRow || 0;
    if (attackFlash[p.n] && attackFlash[p.n] > performance.now() && cs.attackRow != null) row = cs.attackRow;
    else if (isMoving(key)) {
      const wr = cs.walkRows || [0];
      row = wr[Math.floor(performance.now() / (cs.frameMs || 140)) % wr.length];
    }
    ctx.drawImage(img, col * s, row * s, s, s, gx * t, gy * t, t, t);
    if (p.id === you) {
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(gx * t + 1.5, gy * t + 1.5, t - 3, t - 3);
    }
  }
  drawEntityOverlay(p.n, p.hp, p.mhp, gx, gy, p.id === you);
  ctx.globalAlpha = 1;
}

function drawMob(m, ox, oy) {
  const t = theme.tileSize;
  const spec = (theme.mobs || {})[m.k] || {};
  const img = spec.img && images[spec.img];
  const key = 'm' + m.id;
  const gx = m.x - ox, gy = m.y - oy;
  if (gx < -2 || gy < -2 || gx > cv.width / t + 1 || gy > cv.height / t + 1) return;

  const artM = theme.art && (theme.art.mobs || {})[m.k];
  const amimg = artM && artM.img && images[artM.img];
  if (amimg) {
    const sh = theme.art.sheet;
    const f = sh.frame;
    const row = (sh.dirRow || {})[facing[key] || 'down'] ?? 0;
    const col = isMoving(key) ? (sh.walkCol ?? 1) : (sh.idleCol ?? 0);
    const sc = artM.scale || 1.6;
    const w = t * sc, h = t * sc;
    ctx.drawImage(amimg, col * f, row * f, f, f, Math.round(gx * t + t / 2 - w / 2), Math.round((gy + 1) * t - h), w, h);
    if (m.aggro) {
      ctx.fillStyle = '#e74c3c';
      ctx.font = 'bold 15px Tahoma';
      ctx.textAlign = 'center';
      ctx.fillText('!', gx * t + t / 2, (gy + 1) * t - h - 6);
    }
    drawEntityOverlay(artM.label || m.k, m.hp, m.mhp, gx, gy - (sc - 1), false);
    return;
  }
  if (img) {
    const s = theme.src;
    const frames = spec.frames || 1;
    const f = Math.floor(performance.now() / (spec.frameMs || 300)) % frames;
    const flip = spec.flipLeft && (facing[key] === 'left');
    ctx.save();
    if (flip) {
      ctx.translate(gx * t + t, gy * t);
      ctx.scale(-1, 1);
      ctx.drawImage(img, f * s, 0, s, s, 0, 0, t, t);
    } else {
      ctx.drawImage(img, f * s, 0, s, s, gx * t, gy * t, t, t);
    }
    ctx.restore();
    if (m.aggro) {
      ctx.fillStyle = '#e74c3c';
      ctx.font = 'bold 13px Tahoma';
      ctx.textAlign = 'center';
      ctx.fillText('!', gx * t + t / 2, gy * t - 12);
    }
  }
  drawEntityOverlay(m.k === 'Sand Pup' ? 'جرو الرمل' : m.k, m.hp, m.mhp, gx, gy, false);
}

function drawEntityOverlay(label, hp, mhp, gx, gy, isYou) {
  const t = theme.tileSize;
  if (hp < mhp) {
    ctx.fillStyle = '#000';
    ctx.fillRect(gx * t + 2, gy * t - 4, t - 4, 3);
    ctx.fillStyle = '#e74c3c';
    ctx.fillRect(gx * t + 2, gy * t - 4, (t - 4) * Math.max(0, hp) / mhp, 3);
  }
  ctx.font = '11px Tahoma';
  ctx.textAlign = 'center';
  ctx.strokeStyle = 'rgba(0,0,0,.8)';
  ctx.lineWidth = 2.5;
  ctx.fillStyle = isYou ? '#ffe27a' : '#fff';
  const cx = gx * t + t / 2, ly = gy * t - 7;
  ctx.strokeText(label, cx, ly);
  ctx.fillText(label, cx, ly);
}

// ---------- boot ----------

function loadImages() {
  const urls = new Set();
  if (theme.tileset) urls.add(theme.tileset);
  for (const spec of Object.values(theme.players || {})) if (spec.img) urls.add(spec.img);
  for (const spec of Object.values(theme.mobs || {})) if (spec.img) urls.add(spec.img);
  for (const spec of Object.values(theme.drops || {})) if (spec.img) urls.add(spec.img);
  if (theme.art) {
    for (const u of Object.values(theme.art.tiles || {})) urls.add(u);
    for (const u of Object.values(theme.art.players || {})) urls.add(u);
    for (const spec of Object.values(theme.art.mobs || {})) if (spec.img) urls.add(spec.img);
  }
  return Promise.all([...urls].map(u => new Promise(res => {
    const im = new Image();
    im.onload = () => { images[u] = im; res(); };
    im.onerror = () => res(); // missing art never blocks the game
    im.src = u;
  })));
}

(async () => {
  theme = await (await fetch('assets/theme.json')).json();
  initAudio();
  await loadImages();
  connect();
  
// ---- view toggle: top-down <-> first person (same world, same server logic) ----
let fpPromise = null;
function ensureFP() {
  if (window.FP) return Promise.resolve(window.FP);
  if (!fpPromise) fpPromise = import('./fp.js').then(() => window.FP);
  return fpPromise;
}
function toggleView() {
  if (!map || !theme) return;
  if (window.FP && window.FP.active()) { window.FP.hide(); return; }
  log('بنجهز منظور الشخص الأول...');
  ensureFP().then(FP => {
    if (!FP) return;
    if (!FP.ready()) FP.init({ rows: map.rows, w: map.w, h: map.h, art: theme.art, tile: theme.tileSize, drops: theme.drops });
    FP.show();
  }).catch(err => log('تعذر فتح منظور الشخص الأول'));
}
const viewBtn = document.getElementById('btn-view');
if (viewBtn) viewBtn.addEventListener('click', toggleView);
window.addEventListener('keydown', e => { if (e.code === 'KeyV') toggleView(); });

requestAnimationFrame(draw);
})();
