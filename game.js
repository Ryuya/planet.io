'use strict';
/* ============================================================
 * PLANET.io — 塊魂 × snake.io 風 3D 惑星吸収ゲーム (Three.js)
 *  - 小さな隕石から始まり、小物を吸収して成長
 *  - 吸収した物は球体の表面に 3D でくっつき「オリジナル惑星」になる
 *  - 大きい惑星の引力に捕まって着地、やがてその星ごと飲み込む
 *  - Bot がコールドスタートを埋める
 *
 * シミュレーションは平面 (x, y) で行い、3D では (x, 0, y) に配置する。
 * ============================================================ */

// ---------- ユーティリティ ----------
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const pick = arr => arr[(Math.random() * arr.length) | 0];
const hypot = Math.hypot;

// ---------- 設定 ----------
const WORLD = { w: 14000, h: 10000 };
const PLANET_COUNT = 10;
const BOT_COUNT = 12;
const FREE_DEBRIS_TARGET = 450;
const GRAV_K = 150;            // 惑星表面での引力加速度
const EAT_RATIO = 1.12;        // 相手よりこの倍率大きければ吸収できる
const PLAYER_START_R = 12;
const BLACKHOLE_R = 700;
const MAX_STUCK = 40;          // 表面にくっつく小物の最大数

const STAGES = [
  { r: 0,   name: 'いん石' },
  { r: 18,  name: '小惑星' },
  { r: 34,  name: '準惑星' },
  { r: 65,  name: '惑星' },
  { r: 130, name: '巨大惑星' },
  { r: 250, name: 'ガス巨星' },
  { r: 430, name: '恒星' },
  { r: BLACKHOLE_R, name: 'ブラックホール' },
];

const DEBRIS_TIERS = [
  { rMin: 3,  rMax: 6,  emojis: ['✨','⭐','🪨','🌿','🍄','🌸','🥕','⚽','🎈','🦴','🍎','💎'] },
  { rMin: 8,  rMax: 15, emojis: ['🌲','🌳','🏠','🚗','🚌','⛵','🗿','🐄','🐘','🎡','🏕️','⛄'] },
  { rMin: 18, rMax: 30, emojis: ['🏰','🚢','✈️','🛰️','🚀','🗼','⛰️','🏟️','🌋','🧊','🏯','🎢'] },
];

const BOT_NAMES = [
  'コスモ丸', 'デブリ王', 'ぐるぐる星', 'ポチ彗星', 'メガテラ', 'ちりつも',
  'ガスパール', 'クレーター', 'すいきん', 'かいおう', 'ノヴァ', 'アンドロメ子',
  'ばくれつ星', 'まんまる', 'ホシクイ', 'ブラッくん', 'イオりん', 'テラフォ',
];

const PLAYER_COLORS = [0x6ec6ff, 0xff8a80, 0xb9f6ca, 0xffd180, 0xea80fc, 0x8c9eff, 0xa7ffeb, 0xffff8d];

// ---------- Three.js セットアップ ----------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(clamp(window.devicePixelRatio || 1, 1, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060f);
scene.fog = new THREE.Fog(0x05060f, 6000, 16000);

const cam3 = new THREE.PerspectiveCamera(58, 1, 2, 30000);
scene.add(new THREE.AmbientLight(0x8899cc, 0.55));
const sun = new THREE.DirectionalLight(0xffffff, 0.95);
sun.position.set(0.4, 1, 0.35);
scene.add(sun);

let viewW = 0, viewH = 0;
function resize() {
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  renderer.setSize(viewW, viewH, false);
  cam3.aspect = viewW / viewH;
  cam3.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- テクスチャ生成 ----------
const texCache = new Map();

function emojiMaterial(emoji) {
  const key = 'e:' + emoji;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.font = '100px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(emoji, 64, 72);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
  texCache.set(key, mat);
  return mat;
}

function glowMaterial(color) {
  const key = 'g:' + color;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, colorToRgba(color, 0.6));
  grad.addColorStop(1, colorToRgba(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  texCache.set(key, mat);
  return mat;
}

function colorToRgba(hex, a) {
  return `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${a})`;
}

function planetTexture(hue) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, `hsl(${hue}, 55%, 62%)`);
  grad.addColorStop(0.5, `hsl(${hue}, 55%, 50%)`);
  grad.addColorStop(1, `hsl(${hue + 25}, 50%, 38%)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  // まだら模様とクレーター
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `hsla(${hue + rand(-30, 30)}, 50%, ${rand(28, 68)}%, ${rand(0.12, 0.3)})`;
    g.beginPath();
    g.ellipse(rand(0, 256), rand(0, 128), rand(8, 42), rand(5, 18), 0, 0, TAU);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

function nameSprite(name) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const fs = 44;
  g.font = `bold ${fs}px sans-serif`;
  const w = Math.ceil(g.measureText(name).width) + 24;
  c.width = w; c.height = fs + 20;
  g.font = `bold ${fs}px sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 8;
  g.strokeStyle = 'rgba(0,0,0,0.7)';
  g.strokeText(name, w / 2, c.height / 2);
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.fillText(name, w / 2, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  spr.userData.aspect = w / c.height;
  return spr;
}

// 共有ジオメトリ
const sphereGeo = new THREE.SphereGeometry(1, 40, 26);

const _hslCtx = document.createElement('canvas').getContext('2d');
const _hslCache = new Map();
function hslToHex(h, s, l) {
  const key = `${h | 0},${s},${l}`;
  if (_hslCache.has(key)) return _hslCache.get(key);
  _hslCtx.fillStyle = `hsl(${h}, ${s}%, ${l}%)`;
  const v = parseInt(_hslCtx.fillStyle.slice(1), 16); // #rrggbb に正規化される
  _hslCache.set(key, v);
  return v;
}

// ---------- 背景（星・星雲・世界の境界） ----------
(function makeBackground() {
  const pts = [];
  for (let i = 0; i < 2400; i++) {
    pts.push(
      rand(-3000, WORLD.w + 3000),
      Math.random() < 0.75 ? rand(-4500, -500) : rand(1200, 5000),
      rand(-3000, WORLD.h + 3000)
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 9, transparent: true, opacity: 0.85, fog: false }));
  scene.add(stars);

  // 星雲
  for (let i = 0; i < 7; i++) {
    const hue = pick([220, 260, 290, 200, 320]);
    const spr = new THREE.Sprite(glowMaterial(hslToHex(hue, 70, 45)).clone());
    spr.material.opacity = 0.16;
    spr.position.set(rand(0, WORLD.w), rand(-5000, -2500), rand(0, WORLD.h));
    const s = rand(3000, 6000);
    spr.scale.set(s, s, 1);
    scene.add(spr);
  }

  // 世界の境界線
  const b = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(WORLD.w, 0, 0),
    new THREE.Vector3(WORLD.w, 0, WORLD.h), new THREE.Vector3(0, 0, WORLD.h),
    new THREE.Vector3(0, 0, 0),
  ]);
  scene.add(new THREE.Line(b, new THREE.LineBasicMaterial({ color: 0x4a5ac0, transparent: true, opacity: 0.5 })));
})();

// ---------- サウンド ----------
let audioCtx = null, muted = false;
function initAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* 無音環境 */ }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
function beep(freq, dur, type = 'sine', vol = 0.08) {
  if (!audioCtx || muted) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
  o.connect(g).connect(audioCtx.destination);
  o.start();
  o.stop(audioCtx.currentTime + dur);
}
const sndPop = r => beep(clamp(900 - r * 2, 200, 900), 0.08, 'triangle', 0.05);
const sndEatBig = () => { beep(220, 0.25, 'sawtooth', 0.07); beep(110, 0.4, 'sine', 0.08); };
const sndDeath = () => { beep(300, 0.5, 'sawtooth', 0.1); beep(150, 0.8, 'sine', 0.1); };

// ---------- ゲーム状態 ----------
let planets = [];
let debris = [];
let movers = [];   // プレイヤー + Bot
let particles = [];
let player = null;
let gameState = 'menu'; // menu | playing | dead
let playTime = 0;
let apexAnnounced = false;
const camFollow = { x: WORLD.w / 2, y: WORLD.h / 2, dist: 900 };

// ---------- 入力 ----------
const pointer = { x: 0, y: 0, down: false };
let keyBoost = false;
let isTouch = false;

canvas.addEventListener('pointermove', e => { pointer.x = e.clientX; pointer.y = e.clientY; });
canvas.addEventListener('pointerdown', e => {
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.down = true;
  initAudio();
});
window.addEventListener('pointerup', () => { pointer.down = false; });
window.addEventListener('keydown', e => {
  if (e.code === 'Space') { keyBoost = true; e.preventDefault(); }
  if (e.code === 'KeyM') muted = !muted;
});
window.addEventListener('keyup', e => { if (e.code === 'Space') keyBoost = false; });

const boostBtn = document.getElementById('boostBtn');
let btnBoost = false;
window.addEventListener('touchstart', () => {
  if (!isTouch) { isTouch = true; if (gameState === 'playing') boostBtn.classList.remove('hidden'); }
}, { passive: true });
boostBtn.addEventListener('pointerdown', e => { btnBoost = true; boostBtn.classList.add('pressed'); e.stopPropagation(); e.preventDefault(); });
window.addEventListener('pointerup', () => { btnBoost = false; boostBtn.classList.remove('pressed'); });

// 画面座標 → 平面 y=0 上のワールド座標
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function screenToWorld(sx, sy) {
  ndc.set((sx / viewW) * 2 - 1, -(sy / viewH) * 2 + 1);
  raycaster.setFromCamera(ndc, cam3);
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  if (Math.abs(d.y) < 1e-6) return { x: camFollow.x, y: camFollow.y };
  const t = -o.y / d.y;
  return { x: o.x + d.x * t, y: o.z + d.z * t };
}

// ---------- 生成 ----------
function spawnPlanet(r, x, y) {
  const hue = rand(0, 360);
  const p = {
    x, y, r,
    hue,
    ring: Math.random() < 0.35,
    ringHue: rand(0, 360),
    dead: false,
  };
  planets.push(p);
  const count = Math.round(r / 10) + 10;
  for (let i = 0; i < count; i++) {
    const tier = r > 350 && Math.random() < 0.25 ? 2 : (Math.random() < 0.35 ? 1 : 0);
    spawnDebrisOnPlanet(p, tier);
  }
  // 惑星の周囲にも小物を散らす（近づくほど賑やかに）
  const around = Math.round(r / 12) + 10;
  for (let i = 0; i < around; i++) {
    const t = DEBRIS_TIERS[Math.random() < 0.8 ? 0 : 1];
    const a = rand(0, TAU);
    const d = r * rand(1.2, 2.8);
    debris.push({
      x: clamp(p.x + Math.cos(a) * d, 60, WORLD.w - 60),
      y: clamp(p.y + Math.sin(a) * d, 60, WORLD.h - 60),
      r: rand(t.rMin, t.rMax),
      emoji: pick(t.emojis),
      dead: false,
    });
  }
  return p;
}

function spawnDebrisOnPlanet(p, tier) {
  const t = DEBRIS_TIERS[tier];
  const dr = rand(t.rMin, t.rMax);
  const a = rand(0, TAU);
  const d = p.r + dr * 0.9;
  debris.push({
    x: p.x + Math.cos(a) * d,
    y: p.y + Math.sin(a) * d,
    r: dr,
    emoji: pick(t.emojis),
    dead: false,
  });
}

function spawnFreeDebris() {
  const roll = Math.random();
  const tier = roll < 0.7 ? 0 : roll < 0.93 ? 1 : 2;
  const t = DEBRIS_TIERS[tier];
  debris.push({
    x: rand(100, WORLD.w - 100),
    y: rand(100, WORLD.h - 100),
    r: rand(t.rMin, t.rMax),
    emoji: pick(t.emojis),
    dead: false,
  });
}

function findPlanetSpot(r) {
  for (let tries = 0; tries < 200; tries++) {
    const x = rand(r + 400, WORLD.w - r - 400);
    const y = rand(r + 400, WORLD.h - r - 400);
    let ok = true;
    for (const p of planets) {
      if (hypot(p.x - x, p.y - y) < p.r + r + 900) { ok = false; break; }
    }
    if (ok) return { x, y };
  }
  return { x: rand(600, WORLD.w - 600), y: rand(600, WORLD.h - 600) };
}

function createMover(opts) {
  const m = {
    x: opts.x, y: opts.y,
    vx: 0, vy: 0,
    r: opts.r,
    color: opts.color != null ? opts.color : pick(PLAYER_COLORS),
    name: opts.name,
    bot: !!opts.bot,
    stuck: [],           // {emoji, dir(単位ベクトル3D), size}
    targetX: opts.x, targetY: opts.y,
    boost: false,
    protect: 3,
    dead: false,
    maxR: opts.r,
    eaten: 0,
    stage: null,
    ai: { decideAt: 0, wanderX: opts.x, wanderY: opts.y },
  };
  movers.push(m);
  return m;
}

function spawnPointNearSmallPlanet(selfR) {
  const sorted = planets.filter(p => !p.dead).sort((a, b) => a.r - b.r);
  const candidates = sorted.slice(0, Math.max(3, sorted.length >> 1));
  let fallback = null;
  for (let tries = 0; tries < 40; tries++) {
    const p = candidates.length ? pick(candidates) : null;
    let x, y;
    if (p) {
      const a = rand(0, TAU);
      const d = p.r + selfR + rand(10, 100);
      x = p.x + Math.cos(a) * d;
      y = p.y + Math.sin(a) * d;
    } else {
      x = rand(400, WORLD.w - 400);
      y = rand(400, WORLD.h - 400);
    }
    x = clamp(x, 100, WORLD.w - 100);
    y = clamp(y, 100, WORLD.h - 100);
    if (!fallback) fallback = { x, y };
    let safe = true;
    for (const m of movers) {
      if (!m.dead && m.r > selfR * EAT_RATIO && hypot(m.x - x, m.y - y) < 900) { safe = false; break; }
    }
    if (safe) return { x, y };
  }
  return fallback || { x: rand(400, WORLD.w - 400), y: rand(400, WORLD.h - 400) };
}

function spawnBot() {
  const r = rand(10, 26);
  const pos = spawnPointNearSmallPlanet(r);
  createMover({ x: pos.x, y: pos.y, r, name: pick(BOT_NAMES), bot: true });
}

function initWorld() {
  planets = [];
  debris = [];
  movers = [];
  particles = [];
  for (let i = 0; i < PLANET_COUNT; i++) {
    const r = i < 3 ? rand(150, 220) : rand(220, 520);
    const spot = findPlanetSpot(r);
    spawnPlanet(r, spot.x, spot.y);
  }
  for (let i = 0; i < FREE_DEBRIS_TARGET; i++) spawnFreeDebris();
  for (let i = 0; i < BOT_COUNT; i++) spawnBot();
  // Bot をあらかじめ少し育てておく（コールドスタート対策）
  for (const m of movers) {
    m.r = rand(10, 60);
    m.maxR = m.r;
    const n = (m.r / 4) | 0;
    for (let i = 0; i < n; i++) addStuck(m, pick(DEBRIS_TIERS[0].emojis), rand(2, 5));
  }
}

// ---------- 吸収まわり ----------
function massOf(r) { return r * r; }
function radiusFromMass(m) { return Math.sqrt(Math.max(m, 1)); }

function grow(m, gainedMass) {
  m.r = radiusFromMass(massOf(m.r) + gainedMass);
  if (m.r > m.maxR) m.maxR = m.r;
}

function randomDir3() {
  // 球面上の一様乱数
  const z = rand(-1, 1), a = rand(0, TAU), s = Math.sqrt(1 - z * z);
  return new THREE.Vector3(s * Math.cos(a), z, s * Math.sin(a));
}

function addStuck(m, emoji, size) {
  m.stuck.push({
    emoji,
    dir: randomDir3(),
    size: clamp(size * 1.7, 6, m.r * 0.8),
    _spr: null,
  });
  if (m.stuck.length > MAX_STUCK) {
    const removed = m.stuck.splice(0, m.stuck.length - MAX_STUCK);
    for (const s of removed) if (s._spr) detachSprite(s._spr);
  }
}

function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    if (particles.length > 220) break;
    const a = rand(0, TAU);
    const s = rand(speed * 0.3, speed);
    particles.push({
      x, y, h: rand(-20, 40),
      vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: rand(-40, 120),
      life: rand(0.3, 0.8), age: 0,
      size: rand(6, 16), color,
      _spr: null,
    });
  }
}

function stageOf(r) {
  let s = STAGES[0];
  for (const st of STAGES) if (r >= st.r) s = st;
  return s;
}

// ---------- 更新（シミュレーションは 2D 平面） ----------
function maxSpeedFor(r) {
  return 300 * Math.pow(40 / (40 + r), 0.45);
}

function updateMover(m, dt) {
  if (m.dead) return;
  m.protect = Math.max(0, m.protect - dt);

  // --- 移動入力 ---
  const dx = m.targetX - m.x, dy = m.targetY - m.y;
  const d = hypot(dx, dy);
  let maxV = maxSpeedFor(m.r);
  const boosting = m.boost && m.r > PLAYER_START_R * 0.9;
  if (boosting) {
    maxV *= 1.75;
    const loss = massOf(m.r) * 0.10 * dt;
    m.r = radiusFromMass(Math.max(massOf(PLAYER_START_R * 0.8), massOf(m.r) - loss));
    if (Math.random() < 0.4) {
      const back = Math.atan2(m.vy, m.vx) + Math.PI + rand(-0.4, 0.4);
      burst(m.x + Math.cos(back) * m.r, m.y + Math.sin(back) * m.r, m.color, 1, 120);
    }
  }
  if (d > 4) {
    const wantVX = dx / d * maxV, wantVY = dy / d * maxV;
    const t = Math.min(1, dt * 3.2);
    m.vx += (wantVX - m.vx) * t;
    m.vy += (wantVY - m.vy) * t;
  } else {
    m.vx *= Math.pow(0.2, dt);
    m.vy *= Math.pow(0.2, dt);
  }

  // --- 惑星の引力・着地・惑星の吸収 ---
  for (const p of planets) {
    if (p.dead) continue;
    const px = p.x - m.x, py = p.y - m.y;
    const pd = Math.max(hypot(px, py), 1);

    if (m.r > p.r * 1.02) {
      // 自分の方が大きい → 星ごと飲み込む
      if (pd < m.r + p.r * 0.7) {
        const drain = (26 + p.r * 0.35) * dt;
        const before = massOf(p.r);
        p.r = Math.max(0, p.r - drain);
        grow(m, (before - massOf(p.r)) * 0.4);
        if (Math.random() < 0.5) {
          const a = rand(0, TAU);
          burst(p.x + Math.cos(a) * p.r, p.y + Math.sin(a) * p.r, hslToHex(p.hue, 55, 55), 1, 200);
        }
        if (p.r < 14) {
          p.dead = true;
          grow(m, massOf(p.r) * 0.4);
          addStuck(m, '🪐', clamp(m.r * 0.2, 8, 40));
          m.eaten++;
          burst(p.x, p.y, hslToHex(p.hue, 55, 55), 20, 260);
          if (m === player) sndEatBig();
        }
      }
    } else {
      // 相手の方が大きい → 万有引力
      const influence = p.r * 7;
      if (pd < influence) {
        const a = GRAV_K * (p.r * p.r) / (pd * pd);
        const acc = Math.min(a, 300);
        m.vx += px / pd * acc * dt;
        m.vy += py / pd * acc * dt;
      }
      // 着地（表面より内側には入れない）
      const surface = p.r + m.r * 0.35;
      if (pd < surface) {
        const nx = px / pd, ny = py / pd;
        m.x = p.x - nx * surface;
        m.y = p.y - ny * surface;
        const vn = m.vx * nx + m.vy * ny;
        if (vn > 0) { m.vx -= nx * vn; m.vy -= ny * vn; }
        m.vx *= Math.pow(0.5, dt);
        m.vy *= Math.pow(0.5, dt);
      }
    }
  }

  // --- 位置更新 ---
  m.x += m.vx * dt;
  m.y += m.vy * dt;

  const margin = m.r;
  if (m.x < margin) { m.x = margin; m.vx = Math.abs(m.vx) * 0.5; }
  if (m.x > WORLD.w - margin) { m.x = WORLD.w - margin; m.vx = -Math.abs(m.vx) * 0.5; }
  if (m.y < margin) { m.y = margin; m.vy = Math.abs(m.vy) * 0.5; }
  if (m.y > WORLD.h - margin) { m.y = WORLD.h - margin; m.vy = -Math.abs(m.vy) * 0.5; }

  // --- 小物の吸収（近くのものは磁石のように吸い寄せる） ---
  const reach = m.r + 6;
  const pullRange = m.r * 2.2 + 30;
  for (const deb of debris) {
    if (deb.dead) continue;
    if (m.r <= deb.r * 1.1) continue;
    const ddx = deb.x - m.x, ddy = deb.y - m.y;
    if (Math.abs(ddx) > pullRange || Math.abs(ddy) > pullRange) continue;
    const dd = ddx * ddx + ddy * ddy;
    if (dd < reach * reach) {
      deb.dead = true;
      grow(m, massOf(deb.r) * 0.9);
      addStuck(m, deb.emoji, deb.r);
      m.eaten++;
      burst(deb.x, deb.y, 0xffe9a8, 3, 120);
      if (m === player) sndPop(deb.r);
    } else if (dd < pullRange * pullRange) {
      const dl = Math.sqrt(dd);
      const pull = 340 * (1 - dl / pullRange) * dt;
      deb.x -= ddx / dl * pull;
      deb.y -= ddy / dl * pull;
    }
  }
}

// ---------- Bot AI ----------
function updateBotAI(m, now) {
  if (now < m.ai.decideAt) return;
  m.ai.decideAt = now + rand(0.15, 0.35);

  // 1) 脅威から逃げる
  let threat = null, threatD = Infinity;
  for (const o of movers) {
    if (o === m || o.dead || o.protect > 0) continue;
    if (o.r > m.r * EAT_RATIO) {
      const d = hypot(o.x - m.x, o.y - m.y) - o.r;
      if (d < 520 && d < threatD) { threat = o; threatD = d; }
    }
  }
  if (threat) {
    const a = Math.atan2(m.y - threat.y, m.x - threat.x) + rand(-0.5, 0.5);
    m.targetX = clamp(m.x + Math.cos(a) * 800, 100, WORLD.w - 100);
    m.targetY = clamp(m.y + Math.sin(a) * 800, 100, WORLD.h - 100);
    m.boost = threatD < 260 && m.r > 20;
    return;
  }
  m.boost = false;

  // 2) 食べられる相手（Bot/プレイヤー）を狙う
  let prey = null, preyScore = 0;
  for (const o of movers) {
    if (o === m || o.dead || o.protect > 0) continue;
    if (m.r > o.r * EAT_RATIO) {
      const d = hypot(o.x - m.x, o.y - m.y);
      if (d < 900) {
        const score = massOf(o.r) / (d + 100);
        if (score > preyScore) { prey = o; preyScore = score; }
      }
    }
  }
  if (prey) {
    m.targetX = prey.x;
    m.targetY = prey.y;
    m.boost = m.r > 40 && Math.random() < 0.3;
    return;
  }

  // 3) 飲み込める惑星に向かう
  let targetPlanet = null, tpd = Infinity;
  for (const p of planets) {
    if (p.dead) continue;
    if (m.r > p.r * 1.05) {
      const d = hypot(p.x - m.x, p.y - m.y);
      if (d < 3000 && d < tpd) { targetPlanet = p; tpd = d; }
    }
  }
  if (targetPlanet) {
    m.targetX = targetPlanet.x;
    m.targetY = targetPlanet.y;
    return;
  }

  // 4) 近くの小物を拾う
  let best = null, bestScore = 0;
  for (let i = 0; i < debris.length; i += 2) {
    const deb = debris[i];
    if (deb.dead || m.r <= deb.r * 1.1) continue;
    const d = hypot(deb.x - m.x, deb.y - m.y);
    if (d < 1100) {
      const score = massOf(deb.r) / (d + 60);
      if (score > bestScore) { best = deb; bestScore = score; }
    }
  }
  if (best) {
    m.targetX = best.x;
    m.targetY = best.y;
    return;
  }

  // 5) ぶらぶら
  if (hypot(m.ai.wanderX - m.x, m.ai.wanderY - m.y) < 200) {
    m.ai.wanderX = rand(400, WORLD.w - 400);
    m.ai.wanderY = rand(400, WORLD.h - 400);
  }
  m.targetX = m.ai.wanderX;
  m.targetY = m.ai.wanderY;
}

// ---------- プレイヤー同士の捕食 ----------
function resolveEating() {
  for (let i = 0; i < movers.length; i++) {
    const a = movers[i];
    if (a.dead) continue;
    for (let j = i + 1; j < movers.length; j++) {
      const b = movers[j];
      if (b.dead) continue;
      const big = a.r >= b.r ? a : b;
      const small = big === a ? b : a;
      if (big.r <= small.r * EAT_RATIO) continue;
      if (small.protect > 0) continue;
      const d = hypot(a.x - b.x, a.y - b.y);
      if (d < big.r - small.r * 0.25) {
        small.dead = true;
        grow(big, massOf(small.r) * 0.82);
        big.eaten++;
        for (const s of small.stuck.slice(-6)) addStuck(big, s.emoji, s.size / 1.7);
        addStuck(big, '💫', clamp(small.r * 0.3, 6, 30));
        burst(small.x, small.y, small.color, 20, 300);
        if (big === player) sndEatBig();
        if (small === player) onPlayerDeath(big);
        if (small.bot) setTimeout(() => spawnBot(), rand(2000, 5000));
      }
    }
  }
}

// ---------- 世界の維持 ----------
let maintainTimer = 0;
function maintainWorld(dt) {
  maintainTimer -= dt;
  if (maintainTimer > 0) return;
  maintainTimer = 1.0;

  debris = debris.filter(d => !d.dead);
  movers = movers.filter(m => !m.dead);
  planets = planets.filter(p => !p.dead);

  const missing = FREE_DEBRIS_TARGET + PLANET_COUNT * 15 - debris.length;
  for (let i = 0; i < Math.min(missing, 12); i++) {
    if (planets.length && Math.random() < 0.55) {
      const p = pick(planets);
      spawnDebrisOnPlanet(p, Math.random() < 0.3 ? 1 : 0);
    } else {
      spawnFreeDebris();
    }
  }

  if (planets.length < PLANET_COUNT - 2) {
    let biggest = 0;
    for (const m of movers) biggest = Math.max(biggest, m.r);
    const r = clamp(biggest * rand(1.15, 1.5), 180, 900);
    const spot = findPlanetSpot(r);
    spawnPlanet(r, spot.x, spot.y);
  }

  const botCount = movers.filter(m => m.bot).length;
  if (botCount < BOT_COUNT) spawnBot();
}

function onPlayerDeath(killer) {
  sndDeath();
  gameState = 'dead';
  document.getElementById('deadStats').innerHTML =
    `<b>${killer ? escapeHtml(killer.name) : '???'}</b> に飲み込まれた…<br>` +
    `最大サイズ: <b>${Math.round(player.maxR)}</b>（${stageOf(player.maxR).name}）<br>` +
    `吸収した数: <b>${player.eaten}</b> ／ 生存時間: <b>${formatTime(playTime)}</b>`;
  document.getElementById('dead').classList.remove('hidden');
  document.getElementById('hud').classList.add('hidden');
  boostBtn.classList.add('hidden');
  player = null;
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function formatTime(t) {
  const m = (t / 60) | 0, s = (t % 60) | 0;
  return m > 0 ? `${m}分${s}秒` : `${s}秒`;
}

// ---------- 3D オブジェクトの生成・同期 ----------
const disposables = []; // {ent, obj} スイープ用

function detachSprite(spr) {
  if (spr.parent) spr.parent.remove(spr);
}

function obj3dForPlanet(p) {
  const group = new THREE.Group();
  const tex = planetTexture(p.hue);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.05 });
  const mesh = new THREE.Mesh(sphereGeo, mat);
  group.add(mesh);
  const cleanup = [tex, mat];
  if (p.ring) {
    const ringGeo = new THREE.RingGeometry(1.35, 1.95, 56);
    const ringMat = new THREE.MeshBasicMaterial({
      color: hslToHex(p.ringHue, 70, 70),
      transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2 + 0.22;
    group.add(ring);
    cleanup.push(ringGeo, ringMat);
  }
  group.userData.mesh = mesh;
  group.userData.spinSpeed = rand(0.02, 0.1);
  group.userData.cleanup = cleanup;
  scene.add(group);
  disposables.push({ ent: p, obj: group });
  return group;
}

function obj3dForDebris(deb) {
  const spr = new THREE.Sprite(emojiMaterial(deb.emoji));
  const s = deb.r * 2.6;
  spr.scale.set(s, s, 1);
  scene.add(spr);
  disposables.push({ ent: deb, obj: spr });
  return spr;
}

function obj3dForMover(m) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: m.color, roughness: 0.6, metalness: 0.1 });
  const ball = new THREE.Mesh(sphereGeo, mat);
  group.add(ball);
  const stuckRoot = new THREE.Group();
  group.add(stuckRoot);
  const label = nameSprite(m.name);
  group.add(label);
  const glow = new THREE.Sprite(glowMaterial(0xffcf6e).clone());
  glow.visible = false;
  group.add(glow);
  group.userData = {
    ball, stuckRoot, label, glow, mat, disk: null,
    cleanup: [mat, label.material.map, label.material, glow.material],
  };
  scene.add(group);
  disposables.push({ ent: m, obj: group });
  return group;
}

const Q_TMP = new THREE.Quaternion();
const AXIS_TMP = new THREE.Vector3();

function applyStage(m, obj) {
  const st = stageOf(m.r);
  if (m.stage === st.name) return;
  m.stage = st.name;
  const u = obj.userData;
  if (st.name === '恒星') {
    u.mat.color.set(0xffcf6e);
    u.mat.emissive.set(0xff9330);
    u.mat.emissiveIntensity = 0.9;
    u.glow.visible = true;
  } else if (st.name === 'ブラックホール') {
    u.mat.color.set(0x05050a);
    u.mat.emissive.set(0x000000);
    u.mat.roughness = 0.2;
    u.glow.visible = true;
    if (!u.disk) {
      const g = new THREE.RingGeometry(1.15, 2.1, 56);
      const dm = new THREE.MeshBasicMaterial({
        color: 0xffaa50, transparent: true, opacity: 0.75,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      u.disk = new THREE.Mesh(g, dm);
      u.disk.rotation.x = -Math.PI / 2 + 0.35;
      obj.add(u.disk);
    }
    // ブラックホール化したら表面の物は飲み込まれる
    for (const s of m.stuck) if (s._spr) detachSprite(s._spr);
    m.stuck.length = 0;
  } else {
    u.mat.color.set(m.color);
    u.mat.emissive.set(0x000000);
    u.glow.visible = false;
  }
}

function syncScene(dt) {
  // 死んだエンティティの 3D オブジェクトを掃除（固有リソースは解放）
  for (let i = disposables.length - 1; i >= 0; i--) {
    const d = disposables[i];
    if (d.ent.dead) {
      scene.remove(d.obj);
      const cl = d.obj.userData && d.obj.userData.cleanup;
      if (cl) for (const res of cl) res.dispose();
      const disk = d.obj.userData && d.obj.userData.disk;
      if (disk) { disk.material.dispose(); disk.geometry.dispose(); }
      disposables.splice(i, 1);
    }
  }

  for (const p of planets) {
    if (p.dead) continue;
    if (!p._obj) p._obj = obj3dForPlanet(p);
    p._obj.position.set(p.x, 0, p.y);
    p._obj.scale.setScalar(Math.max(p.r, 0.01));
    p._obj.userData.mesh.rotation.y += p._obj.userData.spinSpeed * dt;
  }

  for (const deb of debris) {
    if (deb.dead) continue;
    if (!deb._obj) deb._obj = obj3dForDebris(deb);
    deb._obj.position.set(deb.x, deb.r * 0.4, deb.y);
  }

  for (const m of movers) {
    if (m.dead) continue;
    if (!m._obj) m._obj = obj3dForMover(m);
    const obj = m._obj;
    const u = obj.userData;
    obj.position.set(m.x, 0, m.y);
    u.ball.scale.setScalar(m.r);
    applyStage(m, obj);

    // 転がり：速度に垂直な軸で回転
    const speed = hypot(m.vx, m.vy);
    if (speed > 1) {
      AXIS_TMP.set(m.vy, 0, -m.vx).normalize();
      Q_TMP.setFromAxisAngle(AXIS_TMP, (speed * dt) / Math.max(m.r, 8));
      u.ball.quaternion.premultiply(Q_TMP);
    }
    u.stuckRoot.quaternion.copy(u.ball.quaternion);

    // くっついた小物（塊魂スタイル）
    for (const s of m.stuck) {
      if (!s._spr) {
        s._spr = new THREE.Sprite(emojiMaterial(s.emoji));
        u.stuckRoot.add(s._spr);
      }
      const rr = m.r * 1.05;
      s._spr.position.set(s.dir.x * rr, s.dir.y * rr, s.dir.z * rr);
      const sz = Math.min(s.size, m.r * 0.8);
      s._spr.scale.set(sz, sz, 1);
    }

    // 名前ラベル
    const lh = clamp(m.r * 0.45, 14, 90);
    u.label.position.set(0, m.r + lh, 0);
    u.label.scale.set(lh * u.label.userData.aspect, lh, 1);

    // 恒星・ブラックホールのグロー
    if (u.glow.visible) {
      const gs = m.r * (m.stage === 'ブラックホール' ? 3.2 : 4.5);
      u.glow.scale.set(gs, gs, 1);
    }
    if (u.disk) u.disk.rotation.z += dt * 1.5;

    // 無敵時間の点滅
    obj.visible = !(m.protect > 0 && Math.sin(simNow * 12) > 0.3);
  }

  // パーティクル
  for (const p of particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.h += p.vh * dt;
    p.vx *= Math.pow(0.1, dt);
    p.vy *= Math.pow(0.1, dt);
    if (!p._spr) {
      // opacity を個別に変えるためマテリアルは clone する（テクスチャは共有）
      p._spr = new THREE.Sprite(glowMaterial(p.color).clone());
      scene.add(p._spr);
    }
    p._spr.position.set(p.x, p.h, p.y);
    p._spr.scale.set(p.size, p.size, 1);
    p._spr.material.opacity = Math.max(0, 1 - p.age / p.life);
  }
  particles = particles.filter(p => {
    if (p.age >= p.life) {
      if (p._spr) {
        scene.remove(p._spr);
        p._spr.material.dispose();
      }
      return false;
    }
    return true;
  });
}

// ---------- メインループ ----------
let lastT = performance.now();
let simNow = 0;

function frame(t) {
  requestAnimationFrame(frame);
  const dt = clamp((t - lastT) / 1000, 0, 0.05);
  lastT = t;
  simNow += dt;
  update(dt);
  syncScene(dt);
  renderer.render(scene, cam3);
  drawMinimap();
}

function update(dt) {
  if (gameState === 'playing' && player) {
    playTime += dt;
    const w = screenToWorld(pointer.x, pointer.y);
    player.targetX = clamp(w.x, 0, WORLD.w);
    player.targetY = clamp(w.y, 0, WORLD.h);
    player.boost = (!isTouch && pointer.down) || keyBoost || btnBoost;
  }

  for (const m of movers) {
    if (m.bot) updateBotAI(m, simNow);
    updateMover(m, dt);
  }
  resolveEating();
  maintainWorld(dt);

  // カメラ：プレイヤー（いなければ最大の Bot）を後上方から追う
  let focus = player;
  if (!focus) {
    for (const m of movers) if (!m.dead && (!focus || m.r > focus.r)) focus = m;
  }
  if (focus) {
    const targetDist = clamp(focus.r * 5.5 + 150, 200, 5200);
    camFollow.dist = lerp(camFollow.dist, targetDist, Math.min(1, dt * 2));
    camFollow.x = lerp(camFollow.x, focus.x, Math.min(1, dt * 4));
    camFollow.y = lerp(camFollow.y, focus.y, Math.min(1, dt * 4));
  }
  cam3.position.set(camFollow.x, camFollow.dist * 0.9, camFollow.y + camFollow.dist * 0.72);
  cam3.lookAt(camFollow.x, 0, camFollow.y);

  updateHud(dt);
}

// ---------- HUD ----------
let hudTimer = 0;
function updateHud(dt) {
  hudTimer -= dt;
  if (hudTimer > 0 || gameState !== 'playing' || !player) return;
  hudTimer = 0.25;

  const st = stageOf(player.r);
  document.getElementById('stageLabel').textContent = st.name;
  document.getElementById('sizeLabel').textContent = `サイズ ${Math.round(player.r)} ／ 吸収 ${player.eaten}`;

  const ranked = movers.filter(m => !m.dead).sort((a, b) => b.r - a.r).slice(0, 8);
  const list = document.getElementById('lbList');
  list.innerHTML = '';
  for (const m of ranked) {
    const li = document.createElement('li');
    li.textContent = `${m.name} — ${Math.round(m.r)}`;
    if (m === player) li.className = 'me';
    list.appendChild(li);
  }

  if (!apexAnnounced && st.name === 'ブラックホール') {
    apexAnnounced = true;
    announce('🕳️ ブラックホールに進化！ あなたはこの銀河の頂点です');
  }
}

let announceTimer = null;
function announce(text) {
  const el = document.getElementById('announce');
  el.textContent = text;
  el.classList.remove('hidden');
  if (announceTimer) clearTimeout(announceTimer);
  announceTimer = setTimeout(() => el.classList.add('hidden'), 4000);
}

// ---------- ミニマップ（2D オーバーレイ） ----------
const minimapCanvas = document.getElementById('minimap');
const mmW = 180, mmH = Math.round(mmW * WORLD.h / WORLD.w);
minimapCanvas.width = mmW * 2;
minimapCanvas.height = mmH * 2;
minimapCanvas.style.width = mmW + 'px';
minimapCanvas.style.height = mmH + 'px';
const mmCtx = minimapCanvas.getContext('2d');

let mmTimer = 0;
function drawMinimap() {
  if (performance.now() < mmTimer) return;
  mmTimer = performance.now() + 120;
  const g = mmCtx;
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.clearRect(0, 0, mmW, mmH);
  g.fillStyle = 'rgba(8,12,30,0.72)';
  g.fillRect(0, 0, mmW, mmH);
  g.strokeStyle = 'rgba(120,150,255,0.35)';
  g.strokeRect(0.5, 0.5, mmW - 1, mmH - 1);
  const sx = mmW / WORLD.w, sy = mmH / WORLD.h;
  for (const p of planets) {
    if (p.dead) continue;
    g.fillStyle = `hsla(${p.hue}, 55%, 55%, 0.85)`;
    g.beginPath();
    g.arc(p.x * sx, p.y * sy, Math.max(2, p.r * sx), 0, TAU);
    g.fill();
  }
  for (const m of movers) {
    if (m.dead) continue;
    g.fillStyle = m === player ? '#ffffff' : '#' + m.color.toString(16).padStart(6, '0');
    g.beginPath();
    g.arc(m.x * sx, m.y * sy, m === player ? 3 : Math.max(1.5, m.r * sx), 0, TAU);
    g.fill();
  }
  if (player) {
    g.strokeStyle = '#ffffff';
    g.beginPath();
    g.arc(player.x * sx, player.y * sy, 5.5, 0, TAU);
    g.stroke();
  }
}

// ---------- ゲーム開始 ----------
function startGame() {
  initAudio();
  const nameInput = document.getElementById('nameInput');
  const name = nameInput.value.trim() || '名無しの星';
  try { localStorage.setItem('planetio_name', name); } catch (e) { /* private mode */ }

  const pos = spawnPointNearSmallPlanet(PLAYER_START_R);
  player = createMover({ x: pos.x, y: pos.y, r: PLAYER_START_R, name, color: 0x6ec6ff });
  player.protect = 4;
  playTime = 0;
  apexAnnounced = false;
  camFollow.x = player.x;
  camFollow.y = player.y;
  camFollow.dist = 400;

  gameState = 'playing';
  document.getElementById('menu').classList.add('hidden');
  document.getElementById('dead').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  if (isTouch) boostBtn.classList.remove('hidden');
  announce('✨ 小物を吸収して大きくなろう！');
}

document.getElementById('playBtn').addEventListener('click', startGame);
document.getElementById('retryBtn').addEventListener('click', startGame);
document.getElementById('nameInput').addEventListener('keydown', e => {
  if (e.key === 'Enter') startGame();
  e.stopPropagation();
});

try {
  const saved = localStorage.getItem('planetio_name');
  if (saved) document.getElementById('nameInput').value = saved;
} catch (e) { /* private mode */ }

// メニュー裏でも Bot が動き続ける（コールドスタート対策の観戦モード）
initWorld();
requestAnimationFrame(frame);
