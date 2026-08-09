'use strict';
/* ============================================================
 * PLANET.io — 塊魂 × snake.io 風 3D 惑星吸収ゲーム (Three.js)
 *  - 惑星の「地表」を万有引力で歩き回る（マリオギャラクシー風）
 *  - 地面をクリック → そこへ歩く ／ 空をクリック → ジャンプ
 *  - 宇宙空間では惑星の引力に引かれて着地する
 *  - 小物を吸収して成長、やがて足元の星ごと飲み込む
 *  - Bot がコールドスタートを埋める
 * ============================================================ */

// ---------- ユーティリティ ----------
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const pick = arr => arr[(Math.random() * arr.length) | 0];

const V = () => new THREE.Vector3();
// 使い回し用テンポラリ（関数をまたいで保持しないこと）
const TMP_A = V(), TMP_B = V(), TMP_C = V(), TMP_D = V(), TMP_E = V();
const Q_TMP = new THREE.Quaternion();

// ---------- 設定 ----------
const WORLD = { w: 14000, h: 10000, ySpan: 1800 };
const PLANET_COUNT = 16;
const BOT_COUNT = 12;
const FREE_DEBRIS_TARGET = 450;
const JUMP_CD = 5;             // ジャンプのクールタイム（秒）
const WALL_TTL = 9;            // 軌跡の壁の寿命（秒）
const WALL_MIN_R = 20;         // 壁を使える最小サイズ
const HOOK_CD = 6;             // グラップラーのクールタイム（秒）
const LAND_RATIO = 0.35;       // 自分の何倍以上の星に着地できるか
const GRAV_K = 150;            // 惑星表面での引力加速度
const EAT_RATIO = 1.0;         // 少しでも大きければ吸収できる（膠着防止）
const PLAYER_START_R = 12;
const BLACKHOLE_R = 700;
const MAX_STUCK = 40;
const SINK = 0.75;             // 球がどれだけ地面に沈むか（中心高さ = p.r + m.r*SINK）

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

const cam3 = new THREE.PerspectiveCamera(62, 1, 1, 30000);
scene.add(new THREE.AmbientLight(0x8899cc, 0.7));
const sun = new THREE.DirectionalLight(0xffffff, 0.85);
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
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `hsla(${hue + rand(-30, 30)}, 50%, ${rand(28, 68)}%, ${rand(0.12, 0.3)})`;
    g.beginPath();
    g.ellipse(rand(0, 256), rand(0, 128), rand(8, 42), rand(5, 18), 0, 0, TAU);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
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

const sphereGeo = new THREE.SphereGeometry(1, 40, 26);

const _hslCtx = document.createElement('canvas').getContext('2d');
const _hslCache = new Map();
function hslToHex(h, s, l) {
  const key = `${h | 0},${s},${l}`;
  if (_hslCache.has(key)) return _hslCache.get(key);
  _hslCtx.fillStyle = `hsl(${h}, ${s}%, ${l}%)`;
  const v = parseInt(_hslCtx.fillStyle.slice(1), 16);
  _hslCache.set(key, v);
  return v;
}

// ---------- 背景（星・星雲・世界の境界） ----------
(function makeBackground() {
  const pts = [];
  for (let i = 0; i < 2600; i++) {
    pts.push(
      rand(-4000, WORLD.w + 4000),
      Math.random() < 0.5 ? rand(-6000, -800) : rand(800, 6000),
      rand(-4000, WORLD.h + 4000)
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 9, transparent: true, opacity: 0.85, fog: false })));

  for (let i = 0; i < 8; i++) {
    const hue = pick([220, 260, 290, 200, 320]);
    const spr = new THREE.Sprite(glowMaterial(hslToHex(hue, 70, 45)).clone());
    spr.material.opacity = 0.14;
    spr.position.set(rand(0, WORLD.w), rand(-6000, 6000) > 0 ? rand(2500, 5000) : rand(-5000, -2500), rand(0, WORLD.h));
    const s = rand(3000, 6000);
    spr.scale.set(s, s, 1);
    scene.add(spr);
  }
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
const sndJump = () => beep(500, 0.18, 'square', 0.05);
const sndLand = () => beep(160, 0.15, 'sine', 0.08);
const sndDrop = () => { beep(600, 0.12, 'square', 0.06); beep(320, 0.25, 'sawtooth', 0.06); };
const sndHook = () => beep(700, 0.1, 'square', 0.06);
const sndLatch = () => { beep(400, 0.1, 'sine', 0.07); beep(800, 0.15, 'triangle', 0.06); };

// ---------- ゲーム状態 ----------
let planets = [];
let debris = [];
let movers = [];
let particles = [];
let walls = [];   // 軌跡の壁 {owner, pos, born, r, _spr}
let player = null;
let gameState = 'menu'; // menu | playing | dead
let playTime = 0;
let apexAnnounced = false;
let simNow = 0;

// ---------- 入力 ----------
const pointer = { x: 0, y: 0, down: false };
let keyBoost = false;
let isTouch = false;
let jumpRequested = false;
let dropRequested = false;
let hookRequested = false;

let lastPointerActivity = 0;
canvas.addEventListener('pointermove', e => {
  pointer.x = e.clientX; pointer.y = e.clientY;
  lastPointerActivity = performance.now();
});
canvas.addEventListener('pointerdown', e => {
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.down = true;
  jumpRequested = true;
  lastPointerActivity = performance.now();
  initAudio();
});
window.addEventListener('pointerup', () => { pointer.down = false; });
const keys = { w: false, a: false, s: false, d: false, e: false };
const KEYMAP = {
  KeyW: 'w', ArrowUp: 'w',
  KeyA: 'a', ArrowLeft: 'a',
  KeyS: 's', ArrowDown: 's',
  KeyD: 'd', ArrowRight: 'd',
  KeyE: 'e',
};
window.addEventListener('keydown', e => {
  if (e.code === 'Space') { keyBoost = true; e.preventDefault(); }
  if (e.code === 'KeyM') muted = !muted;
  if (e.code === 'KeyQ') hookRequested = true;
  const k = KEYMAP[e.code];
  if (k) { keys[k] = true; e.preventDefault(); }
});
window.addEventListener('keyup', e => {
  if (e.code === 'Space') keyBoost = false;
  const k = KEYMAP[e.code];
  if (k) keys[k] = false;
});

const boostBtn = document.getElementById('boostBtn');
const dropBtn = document.getElementById('dropBtn');
const wallBtn = document.getElementById('wallBtn');
const hookBtn = document.getElementById('hookBtn');
let btnBoost = false;
let btnWall = false;
function showTouchButtons(show) {
  boostBtn.classList.toggle('hidden', !show);
  dropBtn.classList.toggle('hidden', !show);
  wallBtn.classList.toggle('hidden', !show);
  hookBtn.classList.toggle('hidden', !show);
}
window.addEventListener('touchstart', () => {
  if (!isTouch) { isTouch = true; if (gameState === 'playing') showTouchButtons(true); }
}, { passive: true });
boostBtn.addEventListener('pointerdown', e => { btnBoost = true; boostBtn.classList.add('pressed'); e.stopPropagation(); e.preventDefault(); });
window.addEventListener('pointerup', () => { btnBoost = false; boostBtn.classList.remove('pressed'); btnWall = false; wallBtn.classList.remove('pressed'); });
dropBtn.addEventListener('pointerdown', e => { dropRequested = true; e.stopPropagation(); e.preventDefault(); });
wallBtn.addEventListener('pointerdown', e => { btnWall = true; wallBtn.classList.add('pressed'); e.stopPropagation(); e.preventDefault(); });
hookBtn.addEventListener('pointerdown', e => { hookRequested = true; e.stopPropagation(); e.preventDefault(); });

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function pointerRay() {
  ndc.set((pointer.x / viewW) * 2 - 1, -(pointer.y / viewH) * 2 + 1);
  raycaster.setFromCamera(ndc, cam3);
  return raycaster.ray;
}

// レイと球の交点距離（なければ -1）
function raySphere(ro, rd, center, R) {
  TMP_A.copy(center).sub(ro);
  const b = TMP_A.dot(rd);
  const c = TMP_A.lengthSq() - R * R;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = b - Math.sqrt(disc);
  return t > 0 ? t : -1;
}

// ---------- 生成 ----------
function randomDir3() {
  const z = rand(-1, 1), a = rand(0, TAU), s = Math.sqrt(1 - z * z);
  return new THREE.Vector3(s * Math.cos(a), z, s * Math.sin(a));
}

function anyTangent(dir) {
  const t = Math.abs(dir.y) < 0.9 ? TMP_A.set(0, 1, 0) : TMP_A.set(1, 0, 0);
  return V().crossVectors(t, dir).normalize();
}

function spawnPlanet(r, x, z) {
  const p = {
    center: new THREE.Vector3(x, 0, z),
    r,
    hue: rand(0, 360),
    ring: Math.random() < 0.35,
    ringHue: rand(0, 360),
    dead: false,
  };
  planets.push(p);
  const count = Math.round(r / 4) + 20;
  for (let i = 0; i < count; i++) {
    const tier = r > 350 && Math.random() < 0.25 ? 2 : (Math.random() < 0.35 ? 1 : 0);
    spawnDebrisOnPlanet(p, tier);
  }
  return p;
}

function spawnDebrisOnPlanet(p, tier) {
  const t = DEBRIS_TIERS[tier];
  const dr = rand(t.rMin, t.rMax);
  const dir = randomDir3();
  debris.push({
    planet: p,
    dir,
    pos: V().copy(p.center).addScaledVector(dir, p.r + dr * 0.6),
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
    planet: null,
    dir: null,
    pos: new THREE.Vector3(rand(100, WORLD.w - 100), rand(-600, 600), rand(100, WORLD.h - 100)),
    r: rand(t.rMin, t.rMax),
    emoji: pick(t.emojis),
    dead: false,
  });
}

function findPlanetSpot(r) {
  for (let tries = 0; tries < 200; tries++) {
    const x = rand(r + 400, WORLD.w - r - 400);
    const z = rand(r + 400, WORLD.h - r - 400);
    let ok = true;
    for (const p of planets) {
      const dx = p.center.x - x, dz = p.center.z - z;
      if (Math.hypot(dx, dz) < p.r + r + 650) { ok = false; break; }
    }
    if (ok) return { x, z };
  }
  return { x: rand(600, WORLD.w - 600), z: rand(600, WORLD.h - 600) };
}

function createMover(opts) {
  const planet = opts.planet;
  const dir = opts.dir || randomDir3();
  const m = {
    state: planet ? 'walk' : 'fly',
    planet: planet || null,
    dir,                          // 惑星中心 → 自分の単位ベクトル（walk 時）
    heading: null,                // 進行方向（接ベクトル、walk 時）
    pos: V(),
    vel: V(),                     // fly 時の速度
    r: opts.r,
    color: opts.color != null ? opts.color : pick(PLAYER_COLORS),
    name: opts.name,
    bot: !!opts.bot,
    stuck: [],
    aiTarget: V(),                // 歩行の目標地点（ワールド座標）
    hasTarget: false,
    boost: false,
    protect: 3,
    jumpCooldown: 0,
    flyTime: 0,
    flyIdle: 0,
    inputActive: false,
    dropping: false,
    walling: false,
    lastWallPos: null,
    hook: null,        // {state:'fly'|'latched', target, pos, age}
    hookCd: 0,
    dead: false,
    maxR: opts.r,
    eaten: 0,
    stage: null,
    ai: { decideAt: 0, migrateAt: simNow + rand(20, 45) },
  };
  m.heading = anyTangent(dir);
  if (planet) m.pos.copy(planet.center).addScaledVector(dir, planet.r + m.r * SINK);
  else m.pos.copy(opts.pos);
  movers.push(m);
  return m;
}

function smallPlanetForSpawn(selfR) {
  const alive = planets.filter(p => !p.dead && p.r > selfR * 2);
  if (!alive.length) return null;
  alive.sort((a, b) => a.r - b.r);
  const candidates = alive.slice(0, Math.max(3, alive.length >> 1));
  // 大きな敵が少ない星を選ぶ
  for (let tries = 0; tries < 12; tries++) {
    const p = pick(candidates);
    let safe = true;
    for (const m of movers) {
      if (!m.dead && m.r > selfR * EAT_RATIO && m.planet === p) { safe = false; break; }
    }
    if (safe) return p;
  }
  return pick(candidates);
}

function spawnBot() {
  const r = rand(10, 26);
  const p = smallPlanetForSpawn(r);
  if (p) createMover({ planet: p, r, name: pick(BOT_NAMES), bot: true });
  else createMover({ pos: new THREE.Vector3(rand(400, WORLD.w - 400), rand(-400, 400), rand(400, WORLD.h - 400)), r, name: pick(BOT_NAMES), bot: true });
}

function initWorld() {
  planets = [];
  debris = [];
  movers = [];
  particles = [];
  while (walls.length) removeWallAt(0);
  for (let i = 0; i < PLANET_COUNT; i++) {
    // 小型の星を厚めに：序盤の足場＆中盤の「食べ頃」になる
    const r = i < 6 ? rand(90, 200) : i < 11 ? rand(200, 340) : rand(340, 540);
    const spot = findPlanetSpot(r);
    spawnPlanet(r, spot.x, spot.z);
  }
  for (let i = 0; i < FREE_DEBRIS_TARGET; i++) spawnFreeDebris();
  for (let i = 0; i < BOT_COUNT; i++) spawnBot();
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

function addStuck(m, emoji, size) {
  m.stuck.push({
    emoji,
    dir: randomDir3(),
    size: clamp(size * 1.7, 6, m.r * 0.8),
    _spr: null,
  });
  if (m.stuck.length > MAX_STUCK) {
    const removed = m.stuck.splice(0, m.stuck.length - MAX_STUCK);
    for (const s of removed) if (s._spr && s._spr.parent) s._spr.parent.remove(s._spr);
  }
}

function burst(pos, color, n, speed) {
  for (let i = 0; i < n; i++) {
    if (particles.length > 220) break;
    const d = randomDir3();
    particles.push({
      pos: pos.clone(),
      vel: d.multiplyScalar(rand(speed * 0.3, speed)),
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

// ---------- 移動（球面歩行と飛行） ----------
function maxSpeedFor(r) {
  return 300 * Math.pow(40 / (40 + r), 0.45);
}

function toFly(m, vel) {
  m.state = 'fly';
  m.planet = null;
  m.vel.copy(vel);
  m.flyTime = 0;
  m.flyIdle = 0;
  m.dropping = false;
}

function landOn(m, p) {
  m.state = 'walk';
  m.planet = p;
  m.dir.copy(m.pos).sub(p.center).normalize();
  // 速度の接線成分を進行方向として引き継ぐ
  TMP_A.copy(m.vel).addScaledVector(m.dir, -m.vel.dot(m.dir));
  if (TMP_A.lengthSq() > 1) m.heading.copy(TMP_A).normalize();
  else m.heading.copy(anyTangent(m.dir));
  m.vel.set(0, 0, 0);
  m.dropping = false;
  m.flyIdle = 0;
  m.jumpCooldown = Math.max(m.jumpCooldown, 0.4); // 着地してもクールタイムは残る
  burst(m.pos, 0xffffff, 8, 120);
  if (m === player) sndLand();
}

// 目標地点に向かって heading を回す（dir 周りの回転）
function steerToward(m, target, dt) {
  TMP_B.copy(target).sub(m.pos);
  TMP_B.addScaledVector(m.dir, -TMP_B.dot(m.dir)); // 接平面へ射影
  const len = TMP_B.length();
  if (len < 1) return 0;
  TMP_B.multiplyScalar(1 / len);
  const cos = clamp(m.heading.dot(TMP_B), -1, 1);
  let ang = Math.acos(cos);
  TMP_C.crossVectors(m.heading, TMP_B);
  const sign = TMP_C.dot(m.dir) >= 0 ? 1 : -1;
  const maxTurn = 3.4 * dt;
  ang = Math.min(ang, maxTurn);
  Q_TMP.setFromAxisAngle(m.dir, sign * ang);
  m.heading.applyQuaternion(Q_TMP);
  // 直交性の維持
  m.heading.addScaledVector(m.dir, -m.heading.dot(m.dir)).normalize();
  return len; // 目標までの距離（接平面上）
}

// 球面に沿って前進（dir と heading を大円に沿って回す）
function advanceOnSphere(m, dist) {
  const p = m.planet;
  const R = Math.max(p.r + m.r * SINK, 1);
  const th = dist / R;
  const cos = Math.cos(th), sin = Math.sin(th);
  TMP_A.copy(m.dir);
  m.dir.multiplyScalar(cos).addScaledVector(m.heading, sin).normalize();
  m.heading.multiplyScalar(cos).addScaledVector(TMP_A, -sin);
  m.heading.addScaledVector(m.dir, -m.heading.dot(m.dir)).normalize();
  m.pos.copy(p.center).addScaledVector(m.dir, R);
}

function drainPlanet(m, p, dt) {
  const drain = (26 + p.r * 0.35) * dt;
  const before = massOf(p.r);
  p.r = Math.max(0, p.r - drain);
  grow(m, (before - massOf(p.r)) * 0.5);
  if (Math.random() < 0.4) {
    TMP_A.copy(randomDir3()).multiplyScalar(p.r).add(p.center);
    burst(TMP_A, hslToHex(p.hue, 55, 55), 1, 200);
  }
  if (p.r < 14) {
    p.dead = true;
    grow(m, massOf(p.r) * 0.5);
    addStuck(m, '🪐', clamp(m.r * 0.2, 8, 40));
    m.eaten++;
    burst(p.center, hslToHex(p.hue, 55, 55), 22, 260);
    if (m === player) {
      sndEatBig();
      if (planets.every(pp => pp.dead)) announce('🌌 全ての惑星を飲み込んだ！この銀河はあなたのものだ');
    }
    // この星の上にいた者は宇宙へ放り出される
    for (const o of movers) {
      if (!o.dead && o.planet === p) {
        toFly(o, TMP_B.copy(o.dir).multiplyScalar(maxSpeedFor(o.r) * 0.8));
      }
    }
    // 表面の小物は浮遊デブリになる
    for (const deb of debris) {
      if (deb.planet === p) deb.planet = null;
    }
  }
}

function updateMover(m, dt) {
  if (m.dead) return;
  m.protect = Math.max(0, m.protect - dt);
  m.jumpCooldown = Math.max(0, m.jumpCooldown - dt);
  m.hookCd = Math.max(0, m.hookCd - dt);

  let maxV = maxSpeedFor(m.r);
  const boosting = m.boost && m.r > PLAYER_START_R * 0.9;
  if (boosting) {
    maxV *= 1.75;
    const loss = massOf(m.r) * 0.10 * dt;
    m.r = radiusFromMass(Math.max(massOf(PLAYER_START_R * 0.8), massOf(m.r) - loss));
    if (Math.random() < 0.35) {
      TMP_A.copy(m.pos).addScaledVector(m.state === 'walk' ? m.heading : TMP_B.copy(m.vel).normalize(), -m.r);
      burst(TMP_A, m.color, 1, 100);
    }
  }

  if (m.state === 'walk') {
    const p = m.planet;
    if (!p || p.dead) {
      toFly(m, TMP_A.copy(m.dir).multiplyScalar(maxV * 0.5));
    } else {
      // 操舵と前進
      let speedScale = 1;
      if (m.hasTarget) {
        const distToTarget = steerToward(m, m.aiTarget, dt);
        speedScale = clamp(distToTarget / (m.r * 2.5), 0, 1);
      } else {
        speedScale = 0;
      }
      if (speedScale > 0.02) advanceOnSphere(m, maxV * speedScale * dt);
      else m.pos.copy(p.center).addScaledVector(m.dir, p.r + m.r * SINK);

      // 足元の星を飲み込む（少しでも大きければ）
      if (m.r > p.r) drainPlanet(m, p, dt);
    }
  } else {
    // --- 飛行：万有引力 ---
    m.flyTime += dt;
    // 入力がある間は自由飛行。無操作が続いたときだけ引力が強まって落下する
    const active = m.bot ? (m.hasTarget && m.flyTime < 4) : m.inputActive;
    m.flyIdle = active ? 0 : m.flyIdle + dt;
    const gravMul = 1 + Math.min(m.flyIdle * 0.9, 3.5);
    const gravCap = (active && !m.dropping) ? 350 : 900;
    let nearestP = null, nearestD = Infinity, influenced = false;
    let nearestAnyP = null, nearestAnyD = Infinity;
    for (const p of planets) {
      if (p.dead) continue;
      TMP_A.copy(p.center).sub(m.pos);
      const d = Math.max(TMP_A.length(), 1);
      if (d - p.r < nearestAnyD) { nearestAnyD = d - p.r; nearestAnyP = p; }
      if (p.r > m.r) {
        if (d < nearestD) { nearestD = d; nearestP = p; }
        // ゲーム的な万有引力：減衰を緩めて（1/d^1.5）遠くからでも捕まるように
        if (d < p.r * 12) {
          influenced = true;
          const acc = Math.min(GRAV_K * (p.r * p.r) / Math.pow(d, 1.5) * gravMul, gravCap);
          m.vel.addScaledVector(TMP_A.multiplyScalar(1 / d), acc * dt);
        }
        // 着地
        if (d < p.r + m.r * SINK) {
          landOn(m, p);
          break;
        }
      } else {
        // 小さい星：弱い引力があり、ある程度の大きさなら着地して乗ったまま飲み込める
        if (d < p.r * 4) {
          const acc = Math.min(120 * (p.r * p.r) / (d * d), 180);
          m.vel.addScaledVector(TMP_A.multiplyScalar(1 / d), acc * dt);
        }
        if (p.r > m.r * LAND_RATIO) {
          if (d < p.r + m.r * SINK) {
            landOn(m, p);
            break;
          }
        } else if (d < m.r + p.r * 0.95) {
          // 小さすぎる星は触れるだけで飲み込む
          drainPlanet(m, p, dt);
          m.vel.multiplyScalar(Math.pow(0.25, dt));
        }
      }
    }

    if (m.state === 'fly') {
      const canLand = !!nearestP;
      if (m.dropping && nearestAnyP) {
        // ヒップドロップ：一番近い星へ一直線に急降下。
        // 大きい星なら着地、小さい星なら衝突してそのまま吸収が始まる
        TMP_A.copy(nearestAnyP.center).sub(m.pos);
        const td = Math.max(TMP_A.length(), 1);
        if (nearestAnyP.r <= m.r * LAND_RATIO && td < m.r + nearestAnyP.r * 0.9) {
          // 着地できない極小の星に接触 → ドロップ終了、その場で吸収
          m.dropping = false;
          m.vel.multiplyScalar(0.1);
        } else {
          const dropSpeed = maxV * 4 + 500;
          m.vel.copy(TMP_A).multiplyScalar(dropSpeed / td);
          if (Math.random() < 0.6) burst(m.pos, 0xffe9a8, 1, 80);
        }
      } else {
        m.dropping = false;
        // 入力中はフルコントロール、放置時のみ減衰
        const ctrl = active ? 1 : (canLand ? Math.max(0, 1 - Math.max(0, m.flyIdle - 1) / 2) : 1);
        if (m.hasTarget && ctrl > 0) {
          TMP_A.copy(m.aiTarget).sub(m.pos);
          const l = TMP_A.length();
          if (l > 1) m.vel.addScaledVector(TMP_A.multiplyScalar(1 / l), maxV * (active ? 2.6 : 1.3) * ctrl * dt);
        }
        // 放置が続いたら減速して引力に捕まる（軌道に乗って回り続けない）
        if (canLand && !active && m.flyIdle > 2.5) m.vel.multiplyScalar(Math.pow(0.6, dt));
        // どの星の影響圏にも入っていない → 最寄りの星へ弱く引かれる
        if (canLand && !influenced && !active) {
          TMP_A.copy(nearestP.center).sub(m.pos).normalize();
          m.vel.addScaledVector(TMP_A, 80 * gravMul * dt);
        }
        const vmax = maxV * 3.2 + 250;
        if (m.vel.length() > vmax) m.vel.setLength(vmax);
      }
      m.pos.addScaledVector(m.vel, dt);

      // 世界の外に出ない
      const P = m.pos;
      if (P.x < 0 || P.x > WORLD.w) { m.vel.x *= -0.5; P.x = clamp(P.x, 0, WORLD.w); }
      if (P.z < 0 || P.z > WORLD.h) { m.vel.z *= -0.5; P.z = clamp(P.z, 0, WORLD.h); }
      if (P.y < -WORLD.ySpan || P.y > WORLD.ySpan) { m.vel.y *= -0.5; P.y = clamp(P.y, -WORLD.ySpan, WORLD.ySpan); }
    }
  }

  // --- 小物の吸収（磁石つき） ---
  const reach = m.r + 8;
  const pullRange = m.r * 2.6 + 50;
  for (const deb of debris) {
    if (deb.dead) continue;
    if (m.r <= deb.r) continue;
    const dp = deb.pos;
    if (Math.abs(dp.x - m.pos.x) > pullRange || Math.abs(dp.z - m.pos.z) > pullRange || Math.abs(dp.y - m.pos.y) > pullRange) continue;
    const dd = dp.distanceToSquared(m.pos);
    if (dd < reach * reach) {
      deb.dead = true;
      grow(m, massOf(deb.r) * 1.0);
      addStuck(m, deb.emoji, deb.r);
      m.eaten++;
      burst(dp, 0xffe9a8, 3, 120);
      if (m === player) sndPop(deb.r);
    } else if (dd < pullRange * pullRange) {
      const dl = Math.sqrt(dd);
      const pull = 420 * (1 - dl / pullRange) * dt;
      TMP_A.copy(m.pos).sub(dp).multiplyScalar(pull / dl);
      dp.add(TMP_A);
      if (deb.planet) deb.dir.copy(dp).sub(deb.planet.center).normalize();
    }
  }
}

// ---------- Bot AI ----------
function updateBotAI(m, now) {
  if (now < m.ai.decideAt) return;
  m.ai.decideAt = now + rand(0.15, 0.35);
  m.boost = false;
  m.hasTarget = false;
  m.walling = false;

  // 1) 脅威から逃げる
  let threat = null, threatD = Infinity;
  for (const o of movers) {
    if (o === m || o.dead || o.protect > 0) continue;
    if (o.r > m.r * EAT_RATIO) {
      const d = o.pos.distanceTo(m.pos) - o.r;
      if (d < 520 && d < threatD) { threat = o; threatD = d; }
    }
  }
  if (threat) {
    TMP_A.copy(m.pos).sub(threat.pos).normalize();
    m.aiTarget.copy(m.pos).addScaledVector(TMP_A, 600);
    m.hasTarget = true;
    m.boost = threatD < 260 && m.r > 20;
    // 追い詰められたらジャンプで逃げる
    if (m.state === 'walk' && threatD < 150 && m.jumpCooldown <= 0 && Math.random() < 0.3) {
      botJump(m, null);
    }
    return;
  }

  // 2) 食べられる相手を狙う
  let prey = null, preyScore = 0;
  for (const o of movers) {
    if (o === m || o.dead || o.protect > 0) continue;
    if (m.r > o.r * EAT_RATIO) {
      const d = o.pos.distanceTo(m.pos);
      if (d < 900) {
        const score = massOf(o.r) / (d + 100);
        if (score > preyScore) { prey = o; preyScore = score; }
      }
    }
  }
  if (prey) {
    m.aiTarget.copy(prey.pos);
    m.hasTarget = true;
    m.boost = m.r > 40 && Math.random() < 0.3;
    // 大物 Bot は獲物を壁で囲い、グラップラーも使う
    m.walling = m.r > 60 && m.r > prey.r * 1.4 && Math.random() < 0.5;
    if (m.hookCd <= 0 && !m.hook && m.r > prey.r * 1.4 && Math.random() < 0.3) fireHook(m, null);
    return;
  }

  // 3) 飲み込める惑星に向かう（大きくなったら星を狩る）
  if (m.state === 'fly' || (m.planet && m.r > m.planet.r)) {
    let tp = null, tpd = Infinity;
    for (const p of planets) {
      if (p.dead) continue;
      const d = p.center.distanceTo(m.pos);
      if (m.r > p.r && d < 4000 && d < tpd) { tp = p; tpd = d; }
    }
    if (tp) {
      m.aiTarget.copy(tp.center);
      m.hasTarget = true;
      return;
    }
  }

  // 4) 同じ星の上（または近く）の小物を拾う
  let best = null, bestScore = 0;
  for (let i = 0; i < debris.length; i += 2) {
    const deb = debris[i];
    if (deb.dead || m.r <= deb.r) continue;
    if (m.state === 'walk' && deb.planet !== m.planet) continue;
    const d = deb.pos.distanceTo(m.pos);
    if (d < 1400) {
      const score = massOf(deb.r) / (d + 60);
      if (score > bestScore) { best = deb; bestScore = score; }
    }
  }
  if (best) {
    m.aiTarget.copy(best.pos);
    m.hasTarget = true;
    return;
  }

  // 5) たまに別の星へ移住ジャンプ
  if (m.state === 'walk' && now > m.ai.migrateAt) {
    m.ai.migrateAt = now + rand(20, 45);
    const others = planets.filter(p => !p.dead && p !== m.planet && p.r > m.r * 1.2);
    if (others.length && m.jumpCooldown <= 0) {
      botJump(m, pick(others));
      return;
    }
  }

  // 6) ぶらぶら歩く
  TMP_A.copy(m.heading).applyAxisAngle(m.dir, rand(-1, 1));
  m.aiTarget.copy(m.pos).addScaledVector(TMP_A, 300);
  m.hasTarget = true;
}

function botJump(m, targetPlanet) {
  if (m.state !== 'walk') return;
  let d;
  if (targetPlanet) {
    d = TMP_A.copy(targetPlanet.center).sub(m.pos).normalize().add(TMP_B.copy(m.dir).multiplyScalar(0.5)).normalize();
    m.aiTarget.copy(targetPlanet.center);
    m.hasTarget = true;
  } else {
    d = TMP_A.copy(m.dir).add(TMP_B.copy(m.heading).multiplyScalar(0.8)).normalize();
  }
  const speed = maxSpeedFor(m.r) * 2.8 + 300;
  toFly(m, V().copy(d).multiplyScalar(speed));
  m.jumpCooldown = JUMP_CD;
}

// ---------- グラップラー ----------
function fireHook(m, ray) {
  if (m.hookCd > 0 || m.hook || m.dead) return;
  const range = m.r * 6 + 400;
  // 射程内の「自分より小さい相手」から狙いに一番近いものを選ぶ
  let target = null, bestScore = Infinity;
  for (const o of movers) {
    if (o === m || o.dead || o.protect > 0) continue;
    if (m.r <= o.r * EAT_RATIO) continue;
    const d = o.pos.distanceTo(m.pos);
    if (d > range) continue;
    let score = d;
    if (ray) {
      // ポインタの向きに近い相手を優先（レイからの垂直距離）
      TMP_A.copy(o.pos).sub(ray.origin);
      const along = TMP_A.dot(ray.direction);
      if (along > 0) {
        TMP_B.copy(ray.direction).multiplyScalar(along);
        score = TMP_A.sub(TMP_B).length() * 0.8 + d * 0.2;
      }
    }
    if (score < bestScore) { bestScore = score; target = o; }
  }
  if (!target) {
    m.hookCd = 1; // 空振りは短い CD
    if (m === player) beep(200, 0.1, 'sine', 0.05);
    return;
  }
  m.hook = { state: 'fly', target, pos: m.pos.clone(), age: 0 };
  m.hookCd = HOOK_CD;
  if (m === player) sndHook();
}

function updateHooks(dt) {
  for (const m of movers) {
    if (m.dead || !m.hook) continue;
    const h = m.hook;
    const t = h.target;
    h.age += dt;
    if (t.dead || t.protect > 0) { m.hook = null; continue; }

    if (h.state === 'fly') {
      // フックがターゲットへ飛んでいく（軽くホーミング）
      TMP_A.copy(t.pos).sub(h.pos);
      const d = TMP_A.length();
      if (d < t.r + 24) {
        h.state = 'latched';
        h.age = 0;
        if (t.state === 'walk') toFly(t, V().copy(m.pos).sub(t.pos).normalize().multiplyScalar(200));
        if (m === player || t === player) sndLatch();
      } else if (h.age > 1.0) {
        m.hook = null; // ミス
      } else {
        h.pos.addScaledVector(TMP_A.multiplyScalar(1 / d), 1700 * dt);
      }
    } else {
      // 命中：巻き取る
      h.pos.copy(t.pos);
      const dd = m.pos.distanceTo(t.pos);
      if (h.age > 3 || dd > m.r * 6 + 700) { m.hook = null; continue; }
      if (t.state === 'walk') toFly(t, V().copy(m.pos).sub(t.pos).normalize().multiplyScalar(200));
      TMP_A.copy(m.pos).sub(t.pos).normalize();
      t.vel.addScaledVector(TMP_A, 1500 * dt);
      const reelMax = 700 + m.r * 0.5;
      if (t.vel.length() > reelMax) t.vel.setLength(reelMax);
      t.flyIdle = 0;
      if (Math.random() < 0.3) burst(t.pos, 0xffffff, 1, 60);
    }
  }
}

// ---------- 軌跡の壁 ----------
function removeWallAt(i) {
  const w = walls[i];
  if (w._spr) {
    scene.remove(w._spr);
    w._spr.material.dispose();
  }
  walls.splice(i, 1);
}

function updateWalls(dt) {
  // 設置：walling 中のムーバーは移動の軌跡に壁を残す（質量を消費）
  for (const m of movers) {
    if (m.dead || !m.walling || m.r <= WALL_MIN_R) continue;
    const loss = massOf(m.r) * 0.03 * dt;
    m.r = radiusFromMass(Math.max(massOf(WALL_MIN_R * 0.9), massOf(m.r) - loss));
    const spacing = Math.max(m.r * 0.7, 14);
    if (!m.lastWallPos || m.lastWallPos.distanceTo(m.pos) > spacing) {
      walls.push({ owner: m, pos: m.pos.clone(), born: simNow, r: Math.max(m.r * 0.75, 12), _spr: null });
      if (!m.lastWallPos) m.lastWallPos = new THREE.Vector3();
      m.lastWallPos.copy(m.pos);
    }
  }
  while (walls.length > 600) removeWallAt(0);

  // 寿命切れ・持ち主死亡で消滅
  for (let i = walls.length - 1; i >= 0; i--) {
    const w = walls[i];
    if (simNow - w.born > WALL_TTL || w.owner.dead) removeWallAt(i);
  }

  // 衝突：持ち主以外は通れない。持ち主より十分大きければ壊せる
  for (const m of movers) {
    if (m.dead) continue;
    for (let i = walls.length - 1; i >= 0; i--) {
      const w = walls[i];
      if (w.owner === m) continue;
      const minD = m.r * 0.7 + w.r;
      const dx = m.pos.x - w.pos.x; if (dx > minD || dx < -minD) continue;
      const dz = m.pos.z - w.pos.z; if (dz > minD || dz < -minD) continue;
      const dy = m.pos.y - w.pos.y; if (dy > minD || dy < -minD) continue;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= minD * minD) continue;
      if (m.r > w.owner.r * 1.15) {
        // 大きい相手は壁を突き破る
        burst(w.pos, w.owner.color, 4, 150);
        removeWallAt(i);
        continue;
      }
      // 押し戻す
      const d = Math.sqrt(Math.max(d2, 1));
      TMP_A.set(dx / d, dy / d, dz / d);
      m.pos.copy(w.pos).addScaledVector(TMP_A, minD);
      const vn = m.vel.dot(TMP_A);
      if (vn < 0) m.vel.addScaledVector(TMP_A, -vn);
      if (m.state === 'walk' && m.planet) {
        // 球面上に戻す
        m.dir.copy(m.pos).sub(m.planet.center).normalize();
        m.pos.copy(m.planet.center).addScaledVector(m.dir, m.planet.r + m.r * SINK);
        m.heading.addScaledVector(m.dir, -m.heading.dot(m.dir)).normalize();
      }
    }
  }
}

// ---------- 捕食 ----------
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
      const d = a.pos.distanceTo(b.pos);
      // agar.io 式：相手の中心を飲み込んだら吸収
      if (d < big.r) {
        small.dead = true;
        grow(big, massOf(small.r) * 0.82);
        big.eaten++;
        for (const s of small.stuck.slice(-6)) addStuck(big, s.emoji, s.size / 1.7);
        addStuck(big, '💫', clamp(small.r * 0.3, 6, 30));
        burst(small.pos, small.color, 20, 300);
        // 食べられた星は小物をばら撒く（snake.io 風）
        const dropN = Math.round(clamp(small.r / 5, 4, 14));
        for (let k = 0; k < dropN; k++) {
          const t = DEBRIS_TIERS[small.r > 60 && Math.random() < 0.4 ? 1 : 0];
          debris.push({
            planet: null, dir: null,
            pos: small.pos.clone().addScaledVector(randomDir3(), rand(small.r, small.r * 2.5)),
            r: rand(t.rMin, t.rMax),
            emoji: pick(t.emojis),
            dead: false,
          });
        }
        if (big === player) sndEatBig();
        if (small === player) onPlayerDeath(big);
        if (small.bot) setTimeout(() => spawnBot(), rand(2000, 5000));
      }
    }
  }
}

// ---------- 世界の維持 ----------
let maintainTimer = 0;
let galaxyRebirth = 0;
function maintainWorld(dt) {
  maintainTimer -= dt;
  if (maintainTimer > 0) return;
  maintainTimer = 1.0;

  debris = debris.filter(d => !d.dead);
  movers = movers.filter(m => !m.dead);
  planets = planets.filter(p => !p.dead);

  const target = FREE_DEBRIS_TARGET + planets.length * 55;
  const missing = target - debris.length;
  for (let i = 0; i < Math.min(missing, 35); i++) {
    if (planets.length && Math.random() < 0.7) {
      spawnDebrisOnPlanet(pick(planets), Math.random() < 0.3 ? 1 : 0);
    } else {
      spawnFreeDebris();
    }
  }

  let biggest = 0;
  for (const m of movers) biggest = Math.max(biggest, m.r);

  // 惑星の補充は固定サイズ分布（どんな星にも着地できるので、
  // 大きくなれば存在する全ての惑星を飲み込める）。
  // 王者が育ちすぎたら補充を止めて「銀河を食い尽くす」エンドゲームへ
  const endgame = biggest >= 500;
  if (!endgame && planets.length < PLANET_COUNT - 2) {
    const roll = Math.random();
    const r = roll < 0.4 ? rand(90, 200) : roll < 0.75 ? rand(200, 340) : rand(340, 540);
    const spot = findPlanetSpot(r);
    spawnPlanet(r, spot.x, spot.z);
  }

  // 「食べ頃」の星（自分より小さい星）も常に供給する
  if (!endgame && biggest > 120 && planets.length < PLANET_COUNT + 6) {
    const snacks = planets.filter(p => !p.dead && p.r < biggest * 0.95 && p.r > biggest * 0.25).length;
    if (snacks < 3) {
      const r = clamp(biggest * rand(0.4, 0.8), 80, 700);
      const spot = findPlanetSpot(r);
      spawnPlanet(r, spot.x, spot.z);
    }
  }

  // 銀河が食い尽くされたら、しばらくして新しい銀河が生まれる
  if (planets.length === 0) {
    galaxyRebirth += 1;
    if (galaxyRebirth >= 12) {
      galaxyRebirth = 0;
      for (let i = 0; i < PLANET_COUNT; i++) {
        const r = i < 6 ? rand(90, 200) : i < 11 ? rand(200, 340) : rand(340, 540);
        const spot = findPlanetSpot(r);
        spawnPlanet(r, spot.x, spot.z);
      }
      announce('✨ 新しい銀河が生まれた！');
    }
  } else {
    galaxyRebirth = 0;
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
  showTouchButtons(false);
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
const disposables = [];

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
    for (const s of m.stuck) if (s._spr && s._spr.parent) s._spr.parent.remove(s._spr);
    m.stuck.length = 0;
  } else {
    u.mat.color.set(m.color);
    u.mat.emissive.set(0x000000);
    u.glow.visible = false;
  }
}

function syncScene(dt) {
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
    p._obj.position.copy(p.center);
    p._obj.scale.setScalar(Math.max(p.r, 0.01));
  }

  for (const deb of debris) {
    if (deb.dead) continue;
    if (deb.planet && !deb.planet.dead) {
      deb.pos.copy(deb.planet.center).addScaledVector(deb.dir, deb.planet.r + deb.r * 0.6);
    } else if (deb.planet) {
      deb.planet = null;
    }
    if (!deb._obj) deb._obj = obj3dForDebris(deb);
    deb._obj.position.copy(deb.pos);
  }

  for (const m of movers) {
    if (m.dead) continue;
    if (!m._obj) m._obj = obj3dForMover(m);
    const obj = m._obj;
    const u = obj.userData;
    obj.position.copy(m.pos);
    u.ball.scale.setScalar(m.r);
    applyStage(m, obj);

    // 転がり：進行方向に垂直な軸で回転
    let speed = 0;
    if (m.state === 'walk') {
      speed = maxSpeedFor(m.r);
      AXIS_TMP.crossVectors(m.dir, m.heading).normalize();
    } else {
      speed = m.vel.length();
      if (speed > 1) AXIS_TMP.crossVectors(TMP_A.set(0, 1, 0), TMP_B.copy(m.vel).normalize()).normalize();
    }
    if (speed > 1 && AXIS_TMP.lengthSq() > 0.5) {
      Q_TMP.setFromAxisAngle(AXIS_TMP, (speed * dt) / Math.max(m.r, 8));
      u.ball.quaternion.premultiply(Q_TMP);
    }
    u.stuckRoot.quaternion.copy(u.ball.quaternion);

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

    const lh = clamp(m.r * 0.45, 14, 90);
    // ラベルは「上」方向（歩行中は地面の法線方向）に出す
    if (m.state === 'walk') TMP_A.copy(m.dir);
    else TMP_A.set(0, 1, 0);
    u.label.position.copy(TMP_A).multiplyScalar(m.r + lh);
    u.label.scale.set(lh * u.label.userData.aspect, lh, 1);

    if (u.glow.visible) {
      const gs = m.r * (m.stage === 'ブラックホール' ? 3.2 : 4.5);
      u.glow.scale.set(gs, gs, 1);
    }
    if (u.disk) u.disk.rotation.z += dt * 1.5;

    obj.visible = !(m.protect > 0 && Math.sin(simNow * 12) > 0.3);
  }

  // グラップラーのライン
  for (const m of movers) {
    if (m.dead) continue;
    if (m.hook) {
      if (!m._hookLine) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
        const mat = new THREE.LineBasicMaterial({ color: m.color, transparent: true, opacity: 0.9 });
        m._hookLine = new THREE.Line(geo, mat);
        m._hookLine.frustumCulled = false;
        m._hookLine.userData.cleanup = [geo, mat];
        scene.add(m._hookLine);
        disposables.push({ ent: m, obj: m._hookLine });
        m._hookTip = new THREE.Sprite(emojiMaterial('🪝'));
        scene.add(m._hookTip);
        disposables.push({ ent: m, obj: m._hookTip });
      }
      m._hookLine.visible = true;
      m._hookTip.visible = true;
      const arr = m._hookLine.geometry.attributes.position.array;
      arr[0] = m.pos.x; arr[1] = m.pos.y; arr[2] = m.pos.z;
      arr[3] = m.hook.pos.x; arr[4] = m.hook.pos.y; arr[5] = m.hook.pos.z;
      m._hookLine.geometry.attributes.position.needsUpdate = true;
      m._hookTip.position.copy(m.hook.pos);
      const hs = clamp(m.r * 0.6, 14, 50);
      m._hookTip.scale.set(hs, hs, 1);
    } else if (m._hookLine) {
      m._hookLine.visible = false;
      m._hookTip.visible = false;
    }
  }

  // 軌跡の壁
  for (const w of walls) {
    if (!w._spr) {
      w._spr = new THREE.Sprite(glowMaterial(w.owner.color).clone());
      scene.add(w._spr);
    }
    w._spr.position.copy(w.pos);
    const fade = clamp((WALL_TTL - (simNow - w.born)) / 2, 0, 1);
    w._spr.material.opacity = 0.75 * fade;
    const s = w.r * 2.8;
    w._spr.scale.set(s, s, 1);
  }

  for (const p of particles) {
    p.age += dt;
    p.pos.addScaledVector(p.vel, dt);
    p.vel.multiplyScalar(Math.pow(0.1, dt));
    if (!p._spr) {
      p._spr = new THREE.Sprite(glowMaterial(p.color).clone());
      scene.add(p._spr);
    }
    p._spr.position.copy(p.pos);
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

// ---------- カメラ（地表歩行ビュー） ----------
const camState = {
  pos: new THREE.Vector3(WORLD.w / 2, 1200, WORLD.h / 2 + 800),
  up: new THREE.Vector3(0, 1, 0),
  look: new THREE.Vector3(WORLD.w / 2, 0, WORLD.h / 2),
};

function nearestBigPlanet(m) {
  let best = null, bd = Infinity;
  for (const p of planets) {
    if (p.dead || p.r <= m.r) continue;
    const d = p.center.distanceTo(m.pos) - p.r;
    if (d < bd) { bd = d; best = p; }
  }
  return bd < 2500 ? best : null;
}

function updateCamera(focus, dt) {
  const upT = TMP_C, backT = TMP_D;
  if (focus.state === 'walk' && focus.planet) {
    upT.copy(focus.dir);
    backT.copy(focus.heading).negate();
  } else {
    const p = nearestBigPlanet(focus);
    if (p) upT.copy(focus.pos).sub(p.center).normalize();
    else upT.copy(camState.up);
    if (focus.vel.lengthSq() > 400) backT.copy(focus.vel).normalize().negate();
    else backT.copy(camState.pos).sub(focus.pos).normalize();
  }
  backT.addScaledVector(upT, -backT.dot(upT));
  if (backT.lengthSq() < 0.01) backT.copy(anyTangent(upT));
  backT.normalize();

  const hh = focus.r * 2.6 + 34;
  const dd = focus.r * 5.2 + 130;
  TMP_E.copy(focus.pos).addScaledVector(upT, hh).addScaledVector(backT, dd);

  const t = Math.min(1, dt * 3);
  camState.pos.lerp(TMP_E, t);
  camState.up.lerp(upT, t).normalize();

  // カメラが惑星にめり込まないように
  for (const p of planets) {
    if (p.dead) continue;
    const d = camState.pos.distanceTo(p.center);
    const min = p.r + 20;
    if (d < min) {
      camState.pos.sub(p.center).setLength(min).add(p.center);
    }
  }

  // 少し先を見る
  TMP_E.copy(focus.pos).addScaledVector(upT, focus.r * 0.6);
  if (focus.state === 'walk') TMP_E.addScaledVector(focus.heading, focus.r * 1.5);
  camState.look.lerp(TMP_E, Math.min(1, dt * 5));

  cam3.up.copy(camState.up);
  cam3.position.copy(camState.pos);
  cam3.lookAt(camState.look);
}

// ---------- メインループ ----------
let lastT = performance.now();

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
  // --- プレイヤー入力 ---
  if (gameState === 'playing' && player) {
    playTime += dt;
    player.boost = (!isTouch && pointer.down) || keyBoost || btnBoost;

    const kbTurn = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
    const kbFwd = (keys.w ? 1 : 0) - (keys.s ? 1 : 0);
    const kbActive = kbTurn !== 0 || kbFwd !== 0;

    // 直近に何か操作していれば「操縦中」＝空中フルコントロール
    const pointerRecent = (performance.now() - lastPointerActivity) < 1500;
    player.inputActive = kbActive || pointer.down || keyBoost || btnBoost || pointerRecent || keys.e || btnWall;
    player.walling = keys.e || btnWall;

    const ray = pointerRay();
    if (hookRequested) { fireHook(player, ray); hookRequested = false; }
    if (player.state === 'walk' && player.planet) {
      const p = player.planet;
      const R = p.r + player.r * SINK;
      const t = raySphere(ray.origin, ray.direction, p.center, R);
      if (kbActive) {
        // キーボード操作：A/D で旋回、W/S で前進・後退
        if (kbTurn) {
          Q_TMP.setFromAxisAngle(player.dir, -kbTurn * 2.8 * dt);
          player.heading.applyQuaternion(Q_TMP);
          player.heading.addScaledVector(player.dir, -player.heading.dot(player.dir)).normalize();
        }
        const f = kbFwd !== 0 ? kbFwd : 1; // 旋回だけでも前へ進む
        player.aiTarget.copy(player.pos).addScaledVector(player.heading, f * 600);
        player.hasTarget = true;
      } else if (t > 0) {
        // 地面クリック → その地点へ歩く
        player.aiTarget.copy(ray.origin).addScaledVector(ray.direction, t);
        player.hasTarget = true;
      } else {
        player.aiTarget.copy(ray.origin).addScaledVector(ray.direction, camState.pos.distanceTo(player.pos) + 600);
        player.hasTarget = true;
      }
      // 空クリック → ジャンプ（キーボード操作中でも有効）
      if (t <= 0 && jumpRequested && player.jumpCooldown <= 0) {
        const speed = maxSpeedFor(player.r) * 2.8 + 300;
        const loss = massOf(player.r) * 0.04;
        player.r = radiusFromMass(Math.max(massOf(PLAYER_START_R * 0.8), massOf(player.r) - loss));
        toFly(player, V().copy(ray.direction).multiplyScalar(speed));
        player.jumpCooldown = JUMP_CD;
        sndJump();
        burst(player.pos, 0xaaddff, 10, 200);
      }
      jumpRequested = false;
    } else {
      // 飛行中：S / ⬇️ボタンでヒップドロップ（最寄りの星へ急降下）
      if ((keys.s || dropRequested) && !player.dropping) {
        player.dropping = true;
        sndDrop();
        burst(player.pos, 0xffaa50, 8, 150);
      }
      // キーボードはカメラ基準（W前・A左・D右）、なければポインタの方向へ空中制御
      const kbFly = (keys.w ? 1 : 0); // S はドロップに使うので前進のみ
      if (kbFly || kbTurn) {
        TMP_A.copy(camState.look).sub(camState.pos).normalize();      // 前
        TMP_B.crossVectors(TMP_A, camState.up).normalize();           // 右
        TMP_C.set(0, 0, 0).addScaledVector(TMP_A, kbFly).addScaledVector(TMP_B, kbTurn);
        if (TMP_C.lengthSq() > 0.01) {
          player.aiTarget.copy(player.pos).addScaledVector(TMP_C.normalize(), 600);
          player.hasTarget = true;
        } else {
          player.hasTarget = false;
        }
      } else {
        player.aiTarget.copy(ray.origin).addScaledVector(ray.direction, camState.pos.distanceTo(player.pos) + 600);
        player.hasTarget = true;
      }
      jumpRequested = false;
    }
    dropRequested = false;
  } else {
    jumpRequested = false;
    dropRequested = false;
    hookRequested = false;
  }

  for (const m of movers) {
    if (m.bot) updateBotAI(m, simNow);
    updateMover(m, dt);
  }
  updateHooks(dt);
  updateWalls(dt);
  resolveEating();
  maintainWorld(dt);

  let focus = player;
  if (!focus) {
    for (const m of movers) if (!m.dead && (!focus || m.r > focus.r)) focus = m;
  }
  if (focus) updateCamera(focus, dt);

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
  const jl = document.getElementById('jumpLabel');
  if (player.jumpCooldown > 0) {
    jl.textContent = `ジャンプ ⏳ ${Math.ceil(player.jumpCooldown)}秒`;
    jl.className = 'cd';
  } else {
    jl.textContent = 'ジャンプ ✅';
    jl.className = '';
  }
  const hl = document.getElementById('hookLabel');
  if (player.hook) {
    hl.textContent = '🪝 巻き取り中…';
    hl.className = '';
  } else if (player.hookCd > 0) {
    hl.textContent = `🪝 フック ⏳ ${Math.ceil(player.hookCd)}秒`;
    hl.className = 'cd';
  } else {
    hl.textContent = '🪝 フック ✅ (Q)';
    hl.className = '';
  }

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

// ---------- ミニマップ ----------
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
    g.arc(p.center.x * sx, p.center.z * sy, Math.max(2, p.r * sx), 0, TAU);
    g.fill();
  }
  for (const m of movers) {
    if (m.dead) continue;
    g.fillStyle = m === player ? '#ffffff' : '#' + m.color.toString(16).padStart(6, '0');
    g.beginPath();
    g.arc(m.pos.x * sx, m.pos.z * sy, m === player ? 3 : Math.max(1.5, m.r * sx), 0, TAU);
    g.fill();
  }
  if (player) {
    g.strokeStyle = '#ffffff';
    g.beginPath();
    g.arc(player.pos.x * sx, player.pos.z * sy, 5.5, 0, TAU);
    g.stroke();
  }
}

// ---------- ゲーム開始 ----------
function startGame() {
  initAudio();
  const nameInput = document.getElementById('nameInput');
  const name = nameInput.value.trim() || '名無しの星';
  try { localStorage.setItem('planetio_name', name); } catch (e) { /* private mode */ }

  if (pointer.x === 0 && pointer.y === 0) { pointer.x = viewW / 2; pointer.y = viewH / 2; }
  const p = smallPlanetForSpawn(PLAYER_START_R);
  player = createMover({ planet: p, r: PLAYER_START_R, name, color: 0x6ec6ff });
  player.protect = 4;
  playTime = 0;
  apexAnnounced = false;
  camState.pos.copy(player.pos).addScaledVector(player.dir, 300);
  camState.up.copy(player.dir);
  camState.look.copy(player.pos);

  gameState = 'playing';
  document.getElementById('menu').classList.add('hidden');
  document.getElementById('dead').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  if (isTouch) showTouchButtons(true);
  announce('✨ 地面をクリックで歩く ／ 空をクリックでジャンプ！');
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
