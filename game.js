'use strict';
/* ============================================================
 * PLANET.io — 塊魂 × snake.io 風 惑星吸収ゲーム
 *  - 小さな隕石から始まり、小物を吸収して成長
 *  - 吸収した物は表面にくっつき「オリジナル惑星」になる
 *  - 大きい惑星の引力に捕まって着地、やがてその星ごと飲み込む
 *  - Bot がコールドスタートを埋める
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
const FREE_DEBRIS_TARGET = 550;
const GRAV_K = 150;            // 惑星表面での引力加速度
const EAT_RATIO = 1.12;        // 相手よりこの倍率大きければ吸収できる
const PLAYER_START_R = 12;
const BLACKHOLE_R = 700;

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

const PLAYER_COLORS = ['#6ec6ff', '#ff8a80', '#b9f6ca', '#ffd180', '#ea80fc', '#8c9eff', '#a7ffeb', '#ffff8d'];

// ---------- キャンバス ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let viewW = 0, viewH = 0, dpr = 1;

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  canvas.width = viewW * dpr;
  canvas.height = viewH * dpr;
}
window.addEventListener('resize', resize);
resize();

// ---------- サウンド ----------
let audioCtx = null, muted = false;
function initAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* 無音環境 */ }
  }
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
let camera = { x: WORLD.w / 2, y: WORLD.h / 2, scale: 0.5 };
let playTime = 0;
let apexAnnounced = false;

// ---------- 入力 ----------
const pointer = { x: 0, y: 0, down: false };
let keyBoost = false;

canvas.addEventListener('pointermove', e => { pointer.x = e.clientX; pointer.y = e.clientY; });
canvas.addEventListener('pointerdown', e => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.down = true; initAudio(); });
window.addEventListener('pointerup', () => { pointer.down = false; });
window.addEventListener('keydown', e => {
  if (e.code === 'Space') { keyBoost = true; e.preventDefault(); }
  if (e.code === 'KeyM') muted = !muted;
});
window.addEventListener('keyup', e => { if (e.code === 'Space') keyBoost = false; });

// タッチ用ブーストボタン
const boostBtn = document.getElementById('boostBtn');
let btnBoost = false;
let isTouch = false;
window.addEventListener('touchstart', () => {
  if (!isTouch) { isTouch = true; if (gameState === 'playing') boostBtn.classList.remove('hidden'); }
}, { passive: true });
boostBtn.addEventListener('pointerdown', e => { btnBoost = true; boostBtn.classList.add('pressed'); e.stopPropagation(); });
window.addEventListener('pointerup', () => { btnBoost = false; boostBtn.classList.remove('pressed'); });

// ---------- 座標変換 ----------
function screenToWorld(sx, sy) {
  return {
    x: camera.x + (sx - viewW / 2) / camera.scale,
    y: camera.y + (sy - viewH / 2) / camera.scale,
  };
}

// ---------- 生成 ----------
function makeCraters(r) {
  const n = 3 + ((Math.random() * 4) | 0);
  const list = [];
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), d = rand(0.15, 0.75);
    list.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, s: rand(0.08, 0.22) });
  }
  return list;
}

function spawnPlanet(r, x, y) {
  const hue = rand(0, 360);
  const p = {
    x, y, r,
    baseR: r,
    hue,
    color: `hsl(${hue}, 55%, 55%)`,
    dark: `hsl(${hue}, 55%, 32%)`,
    craters: makeCraters(r),
    ring: Math.random() < 0.35,
    ringHue: rand(0, 360),
    dead: false,
  };
  planets.push(p);
  // 表面に小物を配置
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
      ang: a,
      dead: false,
    });
  }
  return p;
}

function spawnDebrisOnPlanet(p, tier) {
  const t = DEBRIS_TIERS[tier];
  const dr = rand(t.rMin, t.rMax);
  const a = rand(0, TAU);
  const d = p.r + dr * 0.7;
  debris.push({
    x: p.x + Math.cos(a) * d,
    y: p.y + Math.sin(a) * d,
    r: dr,
    emoji: pick(t.emojis),
    ang: a,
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
    ang: rand(0, TAU),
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
    color: opts.color || pick(PLAYER_COLORS),
    name: opts.name,
    bot: !!opts.bot,
    stuck: [],           // 表面にくっついた小物 {emoji, ang, fr, size}
    spin: rand(0, TAU),
    targetX: opts.x, targetY: opts.y,
    boost: false,
    protect: 3,          // 無敵時間（秒）
    dead: false,
    maxR: opts.r,
    eaten: 0,
    ai: { decideAt: 0, wanderX: opts.x, wanderY: opts.y },
  };
  movers.push(m);
  return m;
}

function spawnPointNearSmallPlanet(selfR) {
  // 小さめの惑星の表面付近、かつ大きな敵から離れた場所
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

function addStuck(m, emoji, size) {
  m.stuck.push({
    emoji,
    ang: rand(0, TAU),
    fr: rand(0.55, 0.95),
    size: clamp(size * 1.7, 6, m.r * 0.8),
  });
  if (m.stuck.length > 48) m.stuck.splice(0, m.stuck.length - 48);
}

function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(speed * 0.3, speed);
    particles.push({
      x, y,
      vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: rand(0.3, 0.8), age: 0,
      size: rand(2, 5), color,
    });
  }
}

function stageOf(r) {
  let s = STAGES[0];
  for (const st of STAGES) if (r >= st.r) s = st;
  return s;
}

// ---------- 更新 ----------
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
    // ブーストは質量を消費
    const loss = massOf(m.r) * 0.10 * dt;
    m.r = radiusFromMass(Math.max(massOf(PLAYER_START_R * 0.8), massOf(m.r) - loss));
    if (Math.random() < 0.5) {
      const back = Math.atan2(m.vy, m.vx) + Math.PI + rand(-0.4, 0.4);
      particles.push({
        x: m.x + Math.cos(back) * m.r, y: m.y + Math.sin(back) * m.r,
        vx: Math.cos(back) * 120, vy: Math.sin(back) * 120,
        life: 0.4, age: 0, size: rand(2, 4), color: m.color,
      });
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
        if (Math.random() < 0.6) {
          const a = rand(0, TAU);
          particles.push({
            x: p.x + Math.cos(a) * p.r, y: p.y + Math.sin(a) * p.r,
            vx: (m.x - p.x) * 0.8, vy: (m.y - p.y) * 0.8,
            life: 0.5, age: 0, size: rand(2, 6), color: p.color,
          });
        }
        if (p.r < 14) {
          p.dead = true;
          grow(m, massOf(p.r) * 0.4);
          addStuck(m, '🪐', clamp(m.r * 0.2, 8, 40));
          m.eaten++;
          burst(p.x, p.y, p.color, 26, 260);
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
        const nx = px / pd, ny = py / pd; // 惑星方向
        m.x = p.x - nx * surface;
        m.y = p.y - ny * surface;
        // 内向き速度成分を除去（着地）+ 表面摩擦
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

  // 世界の端
  const margin = m.r;
  if (m.x < margin) { m.x = margin; m.vx = Math.abs(m.vx) * 0.5; }
  if (m.x > WORLD.w - margin) { m.x = WORLD.w - margin; m.vx = -Math.abs(m.vx) * 0.5; }
  if (m.y < margin) { m.y = margin; m.vy = Math.abs(m.vy) * 0.5; }
  if (m.y > WORLD.h - margin) { m.y = WORLD.h - margin; m.vy = -Math.abs(m.vy) * 0.5; }

  // 回転（移動量に応じて転がる）
  m.spin += (hypot(m.vx, m.vy) / Math.max(m.r, 8)) * dt * (m.vx >= 0 ? 1 : -1);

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
      burst(deb.x, deb.y, '#ffe9a8', 4, 120);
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
  for (let i = 0; i < debris.length; i += 2) { // 半分だけ見て軽量化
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
        // 吸収！
        small.dead = true;
        grow(big, massOf(small.r) * 0.82);
        big.eaten++;
        // 犠牲者のくっつき物を一部引き継ぐ（塊魂らしさ）
        for (const s of small.stuck.slice(-6)) addStuck(big, s.emoji, s.size / 1.7);
        addStuck(big, '💫', clamp(small.r * 0.3, 6, 30));
        burst(small.x, small.y, small.color, 24, 300);
        if (big === player) sndEatBig();
        if (small === player) onPlayerDeath(big);
        if (small.bot) setTimeout(() => { if (gameState !== 'menu') spawnBot(); }, rand(2000, 5000));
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

  // 死んだものを掃除
  debris = debris.filter(d => !d.dead);
  movers = movers.filter(m => !m.dead);
  planets = planets.filter(p => !p.dead);

  // 小物の補充
  const missing = FREE_DEBRIS_TARGET + PLANET_COUNT * 15 - debris.length;
  for (let i = 0; i < Math.min(missing, 12); i++) {
    if (planets.length && Math.random() < 0.55) {
      const p = pick(planets);
      spawnDebrisOnPlanet(p, Math.random() < 0.3 ? 1 : 0);
    } else {
      spawnFreeDebris();
    }
  }

  // 惑星の補充：常に「今の最大プレイヤーより大きい星」が存在するように
  if (planets.length < PLANET_COUNT - 2) {
    let biggest = 0;
    for (const m of movers) biggest = Math.max(biggest, m.r);
    const r = clamp(biggest * rand(1.15, 1.5), 180, 900);
    const spot = findPlanetSpot(r);
    spawnPlanet(r, spot.x, spot.y);
  }

  // Bot の補充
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

// ---------- メインループ ----------
let lastT = performance.now();
let simNow = 0;

function frame(t) {
  requestAnimationFrame(frame);
  const dt = clamp((t - lastT) / 1000, 0, 0.05);
  lastT = t;
  simNow += dt;
  update(dt);
  render();
}

function update(dt) {
  if (gameState === 'playing' && player) {
    playTime += dt;
    const w = screenToWorld(pointer.x, pointer.y);
    player.targetX = w.x;
    player.targetY = w.y;
    player.boost = pointer.down || keyBoost || btnBoost;
  }

  for (const m of movers) {
    if (m.bot) updateBotAI(m, simNow);
    updateMover(m, dt);
  }
  resolveEating();
  maintainWorld(dt);

  // パーティクル
  for (const p of particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.pow(0.1, dt);
    p.vy *= Math.pow(0.1, dt);
  }
  particles = particles.filter(p => p.age < p.life);

  // カメラ
  let focus = player;
  if (!focus) {
    // 観戦モード：一番大きい Bot を追う
    for (const m of movers) if (!focus || m.r > focus.r) focus = m;
  }
  if (focus) {
    const targetScale = clamp(60 / (focus.r + 40), 0.12, 1.15);
    camera.scale = lerp(camera.scale, targetScale, Math.min(1, dt * 2));
    camera.x = lerp(camera.x, focus.x, Math.min(1, dt * 4));
    camera.y = lerp(camera.y, focus.y, Math.min(1, dt * 4));
  }

  updateHud(dt);
}

// ---------- HUD ----------
let hudTimer = 0;
function updateHud(dt) {
  hudTimer -= dt;
  if (hudTimer > 0 || gameState !== 'playing' || !player) return;
  hudTimer = 0.25;

  const st = stageOf(player.r);
  document.getElementById('stageLabel').textContent = `${st.name}`;
  document.getElementById('sizeLabel').textContent = `サイズ ${Math.round(player.r)} ／ 吸収 ${player.eaten}`;

  const ranked = movers.slice().sort((a, b) => b.r - a.r).slice(0, 8);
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

let announceText = '', announceUntil = 0;
function announce(text) {
  announceText = text;
  announceUntil = simNow + 4;
}

// ---------- 描画 ----------
// 星空タイル（事前生成）
const starTile = document.createElement('canvas');
starTile.width = starTile.height = 1024;
(function makeStars() {
  const c = starTile.getContext('2d');
  c.fillStyle = '#05060f';
  c.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 4; i++) {
    const gx = rand(0, 1024), gy = rand(0, 1024);
    const hue = rand(200, 300);
    const g = c.createRadialGradient(gx, gy, 0, gx, gy, rand(200, 420));
    g.addColorStop(0, `hsla(${hue}, 70%, 45%, 0.10)`);
    g.addColorStop(1, `hsla(${hue}, 70%, 45%, 0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 1024);
  }
  for (let i = 0; i < 420; i++) {
    c.fillStyle = `rgba(255,255,255,${rand(0.35, 1)})`;
    const s = Math.random() < 0.88 ? rand(0.6, 1.6) : rand(1.8, 3);
    c.fillRect(rand(0, 1024), rand(0, 1024), s, s);
  }
})();

function drawStarfield() {
  const parallax = [0.15, 0.4];
  for (const p of parallax) {
    const size = 1024;
    const ox = -((camera.x * p * camera.scale) % size);
    const oy = -((camera.y * p * camera.scale) % size);
    ctx.globalAlpha = p === parallax[0] ? 0.9 : 0.65;
    for (let x = ox - size; x < viewW + size; x += size) {
      for (let y = oy - size; y < viewH + size; y += size) {
        ctx.drawImage(starTile, x, y, size, size);
      }
    }
  }
  ctx.globalAlpha = 1;
}

function drawPlanet(p) {
  const g = ctx.createRadialGradient(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.1, p.x, p.y, p.r);
  g.addColorStop(0, `hsl(${p.hue}, 60%, 68%)`);
  g.addColorStop(0.7, p.color);
  g.addColorStop(1, p.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.r, 0, TAU);
  ctx.fill();

  // クレーター
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (const cr of p.craters) {
    ctx.beginPath();
    ctx.arc(p.x + cr.x * p.r, p.y + cr.y * p.r, cr.s * p.r, 0, TAU);
    ctx.fill();
  }

  // 環
  if (p.ring) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(-0.35);
    ctx.strokeStyle = `hsla(${p.ringHue}, 70%, 75%, 0.5)`;
    ctx.lineWidth = p.r * 0.1;
    ctx.beginPath();
    ctx.ellipse(0, 0, p.r * 1.55, p.r * 0.42, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // 大気っぽい輪郭
  ctx.strokeStyle = `hsla(${p.hue}, 80%, 80%, 0.25)`;
  ctx.lineWidth = Math.max(2, p.r * 0.02);
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.r, 0, TAU);
  ctx.stroke();
}

function drawMover(m) {
  const st = stageOf(m.r);
  const isStar = st.name === '恒星';
  const isBH = st.name === 'ブラックホール';

  ctx.save();
  if (m.protect > 0 && Math.sin(simNow * 12) > 0) ctx.globalAlpha = 0.45;

  if (isBH) {
    // ブラックホール：降着円盤 + 漆黒
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.spin * 0.5);
    const rg = ctx.createRadialGradient(0, 0, m.r * 0.9, 0, 0, m.r * 1.7);
    rg.addColorStop(0, 'rgba(255,170,60,0.9)');
    rg.addColorStop(0.5, 'rgba(255,90,140,0.4)');
    rg.addColorStop(1, 'transparent');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.ellipse(0, 0, m.r * 1.7, m.r * 0.6, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,120,0.9)';
    ctx.lineWidth = Math.max(2, m.r * 0.03);
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, TAU);
    ctx.stroke();
  } else {
    if (isStar) {
      ctx.shadowColor = '#ffcf6e';
      ctx.shadowBlur = m.r * 0.8 * camera.scale;
    }
    const g = ctx.createRadialGradient(m.x - m.r * 0.3, m.y - m.r * 0.3, m.r * 0.1, m.x, m.y, m.r);
    if (isStar) {
      g.addColorStop(0, '#fff7d6');
      g.addColorStop(0.6, '#ffcf6e');
      g.addColorStop(1, '#ff8f3c');
    } else {
      g.addColorStop(0, lightenColor(m.color));
      g.addColorStop(1, m.color);
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(1.5, m.r * 0.03);
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, TAU);
    ctx.stroke();
  }

  // くっついた小物（塊魂スタイル：表面から少しはみ出す）
  if (!isBH && m.stuck.length) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const s of m.stuck) {
      const a = s.ang + m.spin;
      const d = s.fr * m.r;
      const size = Math.min(s.size, m.r * 0.8);
      if (size * camera.scale < 3) continue; // 小さすぎるものは描かない
      ctx.font = `${size}px sans-serif`;
      ctx.fillText(s.emoji, m.x + Math.cos(a) * d, m.y + Math.sin(a) * d);
    }
  }
  ctx.restore();

  // 名前
  const namePx = clamp(m.r * 0.35, 11 / camera.scale, 26 / camera.scale);
  ctx.font = `bold ${namePx}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = namePx * 0.15;
  ctx.strokeText(m.name, m.x, m.y - m.r - 6 / camera.scale);
  ctx.fillText(m.name, m.x, m.y - m.r - 6 / camera.scale);
}

function lightenColor(hex) {
  // #rrggbb を明るく
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) + 70);
  const g = Math.min(255, ((n >> 8) & 255) + 70);
  const b = Math.min(255, (n & 255) + 70);
  return `rgb(${r},${g},${b})`;
}

function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewW, viewH);
  drawStarfield();

  ctx.save();
  ctx.translate(viewW / 2, viewH / 2);
  ctx.scale(camera.scale, camera.scale);
  ctx.translate(-camera.x, -camera.y);

  // 世界の境界
  ctx.strokeStyle = 'rgba(120,150,255,0.25)';
  ctx.lineWidth = 6 / camera.scale;
  ctx.strokeRect(0, 0, WORLD.w, WORLD.h);

  // 可視範囲
  const vx0 = camera.x - viewW / 2 / camera.scale - 100;
  const vx1 = camera.x + viewW / 2 / camera.scale + 100;
  const vy0 = camera.y - viewH / 2 / camera.scale - 100;
  const vy1 = camera.y + viewH / 2 / camera.scale + 100;
  const visible = (x, y, r) => x + r > vx0 && x - r < vx1 && y + r > vy0 && y - r < vy1;

  for (const p of planets) {
    if (!p.dead && visible(p.x, p.y, p.r * 1.7)) drawPlanet(p);
  }

  // 小物
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const deb of debris) {
    if (deb.dead || !visible(deb.x, deb.y, deb.r * 2)) continue;
    if (deb.r * 2 * camera.scale < 2.5) {
      ctx.fillStyle = 'rgba(255,240,190,0.8)';
      ctx.fillRect(deb.x - 1.5 / camera.scale, deb.y - 1.5 / camera.scale, 3 / camera.scale, 3 / camera.scale);
    } else {
      ctx.font = `${deb.r * 2}px sans-serif`;
      ctx.fillText(deb.emoji, deb.x, deb.y);
    }
  }

  // 小さい順に描画（大きいのが上に来る）
  const sorted = movers.filter(m => !m.dead).sort((a, b) => a.r - b.r);
  for (const m of sorted) {
    if (visible(m.x, m.y, m.r * 2)) drawMover(m);
  }

  // パーティクル
  for (const p of particles) {
    ctx.globalAlpha = 1 - p.age / p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size / Math.sqrt(camera.scale), 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  drawMinimap();

  // アナウンス
  if (simNow < announceUntil) {
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(255,217,119,0.95)';
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 4;
    ctx.strokeText(announceText, viewW / 2, 70);
    ctx.fillText(announceText, viewW / 2, 70);
  }
}

function drawMinimap() {
  const mw = 180, mh = mw * WORLD.h / WORLD.w;
  const mx = 14, my = viewH - mh - 14;
  ctx.fillStyle = 'rgba(8,12,30,0.7)';
  ctx.strokeStyle = 'rgba(120,150,255,0.35)';
  ctx.lineWidth = 1;
  roundRect(mx, my, mw, mh, 6);
  ctx.fill();
  ctx.stroke();

  const sx = mw / WORLD.w, sy = mh / WORLD.h;
  for (const p of planets) {
    if (p.dead) continue;
    ctx.fillStyle = p.color;
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.arc(mx + p.x * sx, my + p.y * sy, Math.max(2, p.r * sx), 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const m of movers) {
    if (m.dead) continue;
    ctx.fillStyle = m === player ? '#ffffff' : m.color;
    ctx.beginPath();
    ctx.arc(mx + m.x * sx, my + m.y * sy, m === player ? 3.5 : Math.max(1.5, m.r * sx), 0, TAU);
    ctx.fill();
  }
  if (player) {
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(mx + player.x * sx, my + player.y * sy, 6, 0, TAU);
    ctx.stroke();
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- ゲーム開始 ----------
function startGame() {
  initAudio();
  const nameInput = document.getElementById('nameInput');
  let name = nameInput.value.trim() || '名無しの星';
  try { localStorage.setItem('planetio_name', name); } catch (e) { /* private mode */ }

  const pos = spawnPointNearSmallPlanet(PLAYER_START_R);
  player = createMover({ x: pos.x, y: pos.y, r: PLAYER_START_R, name, color: '#6ec6ff' });
  player.protect = 4;
  playTime = 0;
  apexAnnounced = false;
  camera.x = player.x;
  camera.y = player.y;
  camera.scale = 1.0;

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
