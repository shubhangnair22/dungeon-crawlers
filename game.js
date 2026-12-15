/* Dungeon Crawlers — plain JavaScript, no libraries.
 * Top-down tower climber: 10 floors, waves of enemies, a boss per floor,
 * twin bosses on floor 10. Touch joystick + attack + 2 abilities.
 */
(() => {
'use strict';

// ===================== Utilities =====================
const $ = (s) => document.querySelector(s);
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const TAU = Math.PI * 2;
function angDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return Math.abs(d);
}
function hex2rgb(h) {
  h = h.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgb2hex(r, g, b) {
  return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
}
function mix(a, b, t) {
  const A = hex2rgb(a), B = hex2rgb(b);
  return rgb2hex(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t));
}
function shade(h, amt) {
  const A = hex2rgb(h);
  const f = amt < 0 ? (v) => v * (1 + amt) : (v) => v + (255 - v) * amt;
  return rgb2hex(f(A[0]), f(A[1]), f(A[2]));
}
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ===================== Game data =====================
const ROOM = { w: 920, h: 920 };
const WALL = 44;
const REGEN_EVERY = 15, REGEN_AMT = 10, CLEAR_HEAL = 20, MAX_FLOOR = 10;
const RED = '#ff6a5c', GREEN = '#6ee68a';

const CHARACTERS = {
  knight: {
    name: 'Knight', speed: 205, dmgMul: 1.0, rateMul: 1, weapon: 'sword', unlockFloor: 0,
    stats: { Speed: 2, Power: 1, 'Attack speed': 1 },
    ability: { id: 'wall', label: 'WALL', name: 'Shield Wall', cd: 20,
      desc: 'Become untouchable for 3s and knock nearby enemies back.' },
  },
  archer: {
    name: 'Archer', speed: 225, dmgMul: 1.12, rateMul: 0.95, weapon: 'bow', unlockFloor: 2,
    stats: { Speed: 2, Power: 2, 'Attack speed': 1 },
    ability: { id: 'leap', label: 'LEAP', name: 'Evasive Shot', cd: 14,
      desc: 'Leap away from the closest enemy, untouchable, firing arrows all around you.' },
  },
  rogue: {
    name: 'Rogue', speed: 250, dmgMul: 1.2, rateMul: 0.85, weapon: 'daggers', unlockFloor: 3,
    stats: { Speed: 3, Power: 2, 'Attack speed': 2 },
    ability: { id: 'dash', label: 'DASH', name: 'Shadow Dash', cd: 12,
      desc: 'Dash forward, untouchable, cutting every enemy you pass.' },
  },
  mage: {
    name: 'Mage', speed: 230, dmgMul: 1.45, rateMul: 0.8, weapon: 'spear', unlockFloor: 5,
    stats: { Speed: 2, Power: 3, 'Attack speed': 3 },
    ability: { id: 'nova', label: 'NOVA', name: 'Frost Nova', cd: 18,
      desc: 'Freeze nearby enemies for 3s and slow bosses.' },
  },
  storm: {
    name: 'Storm', speed: 215, dmgMul: 1.6, rateMul: 0.85, weapon: 'hammer', unlockFloor: 7,
    stats: { Speed: 2, Power: 3, 'Attack speed': 2 },
    ability: { id: 'stormhammer', label: 'STORM', name: 'Storm Hammer', cd: 27,
      desc: 'Summon a lightning hammer that bounces around the room for 10s, smashing enemies.' },
  },
};

const WEAPONS = {
  sword:   { name: 'Sword',   dmg: 22, range: 74,  arc: 110, rate: 0.38,
    special: { id: 'spin', label: 'SPIN', name: 'Whirlwind', cd: 15, desc: 'Spin in a full circle, hitting everything around you hard.' } },
  axe:     { name: 'Axe',     dmg: 36, range: 78,  arc: 140, rate: 0.62,
    special: { id: 'quake', label: 'QUAKE', name: 'Earthquake', cd: 22, desc: 'Slam the ground: big damage and stuns nearby enemies.' } },
  spear:   { name: 'Spear',   dmg: 26, range: 110, arc: 50,  rate: 0.45,
    special: { id: 'javelin', label: 'THROW', name: 'Javelin', cd: 14, desc: 'Throw a spear that pierces every enemy in a line.' } },
  daggers: { name: 'Daggers', dmg: 13, range: 62,  arc: 120, rate: 0.2,
    special: { id: 'fan', label: 'FAN', name: 'Blade Fan', cd: 16, desc: 'Fling 12 knives in every direction.' } },
  bow:     { name: 'Bow',     dmg: 44, range: 430, arc: 0,   rate: 1.15, ranged: true,
    special: { id: 'volley', label: 'VOLLEY', name: 'Arrow Volley', cd: 15, desc: 'Fire 7 arrows in a wide fan at the closest enemy.' } },
  hammer:  { name: 'Hammer',  dmg: 46, range: 74,  arc: 100, rate: 0.8,
    special: { id: 'bolt', label: 'BOLT', name: 'Thunder', cd: 20, desc: 'Lightning strikes the 5 closest enemies.' } },
};

// Power-ups offered after each floor. Most stack; Super Healer is one-time.
const PERKS = {
  fire:      { name: 'Fire',         color: '#d9824a', max: 5,
    desc: (l) => `Your hits set enemies on fire for 3s, burning ${5 * l} damage per second (more on higher floors).` },
  freeze:    { name: 'Freeze',       color: '#8fc3e6', max: 4,
    desc: (l) => `Your hits chill enemies, slowing them by ${Math.round(chillAmt(l) * 100)}% for 2s.` },
  static:    { name: 'Static',       color: '#e6dc8a', max: 4,
    desc: (l) => `Each hit jumps to ${l} nearby ${l > 1 ? 'enemies' : 'enemy'} for ${Math.round(staticPct(l) * 100)}% damage.` },
  health:    { name: 'Health',       color: '#d06a62', max: 10,
    desc: () => '+10 max health, and heal 10 now.' },
  strength:  { name: 'Strength',     color: '#c9a86a', max: 8,
    desc: (l) => `+15% damage on all attacks and abilities${l > 1 ? ` (total +${15 * l}%)` : ''}.` },
  speed:     { name: 'Speed',        color: '#9fd0a0', max: 4,
    desc: (l) => `+12% move speed${l > 1 ? ` (total +${12 * l}%)` : ''}.` },
  lifesteal: { name: 'Lifesteal',    color: '#b0607a', max: 5,
    desc: (l) => `Every 5 enemies defeated: +${l} max health and heal ${l}.` },
  superheal: { name: 'Super Healer', color: '#6ee68a', max: 1,
    desc: () => 'Regen becomes 15 health every 15s (was 10), and clearing a floor heals 25 (was 20).' },
};
// Rare rainbow card: picking it upgrades that power-up by 2 levels.
const RAINBOW_CHANCE = 0.03; // per card, so roughly 1 floor in 11 shows one
let forceRainbow = false;    // test hook only
// Weapon upgrades (offered on the power-up screen for the weapon you hold).
// Level 2: +30% damage. Level 3: a power on every 5th attack. Levels are kept per weapon for the run.
const WEAPON_MAX_LVL = 3, WEAPON_LV2_MUL = 1.3, POWER_EVERY = 5;
const WEAPON_POWERS = {
  sword:   'Every 5th attack is a stab: a long thrust for 2.5× damage.',
  axe:     'Every 5th attack is a stab: a long thrust for 2.5× damage.',
  bow:     'Every 5th arrow pierces through every enemy in its path.',
  hammer:  'Every 5th attack throws the hammer like a boomerang, hitting enemies on the way out and back.',
  spear:   'Every 5th attack sweeps all the way around you.',
  daggers: 'Every 5th attack also throws a dagger at the closest enemy for 2× damage.',
};
function weaponLevel(p, key = p.weapon) { return (p.wlvl && p.wlvl[key]) || 1; }
function weaponMul(lvl) { return lvl >= 2 ? WEAPON_LV2_MUL : 1; }
function weaponUpDesc(name, key, toLvl) {
  return toLvl >= 3 ? `${WEAPON_POWERS[key]}` : `+30% damage with the ${name}.`;
}

// Static chain damage: 25% at level 1 rising evenly to 50% at max level (4)
function staticPct(l) { return 0.25 + 0.25 * (Math.min(l, 4) - 1) / 3; }
function chillAmt(l) { return Math.min(0.6, 0.2 + 0.1 * l); }
function perk(id) { return (G && G.p.perks[id]) || 0; }
function strMul() { return 1 + 0.15 * perk('strength'); }
function regenAmt() { return perk('superheal') ? 15 : REGEN_AMT; }
function clearHeal() { return perk('superheal') ? 25 : CLEAR_HEAL; }

const COLORS = ['#5b7fa6', '#9a5f5a', '#5f8a64', '#9a8656', '#76608e', '#707780'];

const ENEMY = {
  slime:    { name: 'Slime',    hp: 30,  speed: 72,  dmg: 8,  r: 16, color: '#7d9a6a' },
  bat:      { name: 'Bat',      hp: 18,  speed: 145, dmg: 6,  r: 13, color: '#6f6280' },
  skeleton: { name: 'Skeleton', hp: 58,  speed: 84,  dmg: 12, r: 18, color: '#d6d0bf' },
  archer:   { name: 'Archer',   hp: 34,  speed: 88,  dmg: 7,  r: 16, color: '#8a8458', keep: 270 },
  healer:   { name: 'Healer',   hp: 42,  speed: 78,  dmg: 5,  r: 16, color: '#8fb5ad', keep: 210 },
  brute:    { name: 'Brute',    hp: 140, speed: 62,  dmg: 18, r: 25, color: '#8a5e4e' },
};

const BOSSES = [
  null,
  { name: 'Slime King',    color: '#6f8f5e', r: 46, attacks: ['slam', 'summon'], minion: 'slime' },
  { name: 'Bat Matriarch', color: '#5e5270', r: 40, attacks: ['spray', 'charge'], minion: 'bat' },
  { name: 'Bone Warden',   color: '#c9c2ae', r: 42, attacks: ['slam', 'ring', 'summon'], minion: 'skeleton' },
  { name: 'Goblin Chief',  color: '#7a8450', r: 42, attacks: ['charge', 'spray', 'summon'], minion: 'archer' },
  { name: 'Stone Golem',   color: '#7d7f84', r: 52, attacks: ['rain', 'slam', 'ring'] },
  { name: 'Bog Witch',     color: '#5f7f78', r: 40, attacks: ['spray', 'rain', 'summon'], minion: 'healer' },
  { name: 'Minotaur',      color: '#7e5a48', r: 48, attacks: ['charge', 'slam', 'rain'], minion: 'brute' },
  { name: 'Wraith Lord',   color: '#5a5e74', r: 42, attacks: ['ring', 'spray', 'charge'], minion: 'bat' },
  { name: 'Ash Drake',     color: '#8a5a4a', r: 52, attacks: ['rain', 'ring', 'spray', 'charge'] },
];
const TWINS = [
  { name: 'Ember King', color: '#9a5f4a', r: 46, attacks: ['ring', 'rain', 'charge'], minion: 'skeleton' },
  { name: 'Frost King', color: '#5f7896', r: 46, attacks: ['spray', 'slam', 'summon'], minion: 'archer' },
];

// ===================== Version & patch notes =====================
// Numbering: big update -> bump the middle number (1.5.0 -> 1.6.0);
// small update -> bump the last number (1.5.4 -> 1.5.5). The first number only changes when the owner says so.
// Add new entries at the TOP; the game shows the first entry's version.
const PATCH_NOTES = [
  { v: '1.5.6', type: 'small', title: 'Patch notes fix', notes: [
    'Older patch notes now use the names from that time (Characters, Classes, Stormsmith).' ] },
  { v: '1.5.5', type: 'small', title: 'Version numbers', notes: [
    'Added the version number and this Patch Notes screen.' ] },
  { v: '1.5.4', type: 'small', title: 'Pause button', notes: [
    'Phones turned sideways: the pause button is smaller and further in the corner, so it is harder to tap by accident.' ] },
  { v: '1.5.3', type: 'small', title: 'Landscape fix', notes: [
    'Every menu can now scroll when it does not fit on a sideways phone.',
    'Take / Keep buttons on the weapon screen stay pinned at the bottom.',
    'Power-up cards sit three across when the phone is sideways.' ] },
  { v: '1.5.2', type: 'small', title: 'Unlock fix', notes: [
    'Crawlers now unlock from your best floor, even if you reached it before they were added.' ] },
  { v: '1.5.1', type: 'small', title: 'Storm tweaks', notes: [
    'Stormsmith is now called Storm.',
    'Storm Hammer cooldown lowered from 32s to 27s.' ] },
  { v: '1.5.0', type: 'big', title: 'New crawler: Stormsmith', notes: [
    'Stormsmith unlocks at Floor 7 and starts with the Hammer. Strongest crawler.',
    'Storm Hammer: summons a lightning hammer that bounces around the room for 10 seconds (32s cooldown).' ] },
  { v: '1.4.1', type: 'small', title: 'Crawlers', notes: [
    'Classes are now called Crawlers.',
    'Weapon upgrade cards can now upgrade weapons you are not holding. The level is kept for when a boss drops that weapon.' ] },
  { v: '1.4.0', type: 'big', title: 'Weapon upgrades', notes: [
    'Weapon upgrade cards on the power-up screen. Level 2: +30% damage.',
    'Level 3 powers on every 5th attack: Sword and Axe stab, Bow pierces, Hammer boomerang, Spear sweep, Daggers throw.',
    'Weapons keep their level if you swap away and back.' ] },
  { v: '1.3.2', type: 'small', title: 'Balance', notes: [
    'Bow fires more slowly (1.15s between shots).',
    'Static chain damage now 25% at level 1, up to 50% at max level.' ] },
  { v: '1.3.1', type: 'small', title: 'Customize screen', notes: [
    'Smaller class picker with one details panel, so it fits without scrolling.' ] },
  { v: '1.3.0', type: 'big', title: 'Bow & Archer', notes: [
    'New weapon: Bow, with long range and high damage. Special: Arrow Volley.',
    'New class: Archer, unlocks at Floor 2. Ability: Evasive Shot.',
    'Characters are now called Classes (Customize Character is now Customize Class).' ] },
  { v: '1.2.1', type: 'small', title: 'Rainbow cards', notes: [
    'Rare rainbow power-up cards that upgrade two levels at once.' ] },
  { v: '1.2.0', type: 'big', title: 'Power-ups', notes: [
    'Pick 1 of 3 power-ups after each floor: Fire, Freeze, Static, Health, Strength, Speed, Lifesteal, Super Healer.' ] },
  { v: '1.1.0', type: 'big', title: 'Unlocks & keyboard', notes: [
    'Rogue unlocks at Floor 3, Mage at Floor 5. Best floor shown on the menu.',
    'Rebalanced characters: Knight < Rogue < Mage.',
    'Key hints on computers and an attack cooldown bar under your character.' ] },
  { v: '1.0.0', type: 'launch', title: 'Launch', notes: [
    '10 floors with a boss on each and twin bosses on Floor 10.',
    'Three characters (Knight, Rogue, Mage), 5 weapons, and touch controls in portrait and landscape.' ] },
];
const VERSION = PATCH_NOTES[0].v;

// ===================== Settings (saved on device) =====================
const SETTINGS_KEY = 'dungeonCrawlers.settings.v1';
const settings = { char: 'knight', color: COLORS[0], lefty: false, best: 0, unlocked: {}, seenVersion: '' };
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
  if (saved && typeof saved === 'object') Object.assign(settings, saved);
} catch (e) { /* storage unavailable: use defaults */ }
if (!settings.unlocked || typeof settings.unlocked !== 'object') settings.unlocked = {};
settings.best = Number(settings.best) || 0;
// Unlock any crawler the saved best floor already qualifies for. This covers players
// who reached a floor before that crawler was added to the game.
function syncUnlocks() {
  let changed = false;
  for (const [key, ch] of Object.entries(CHARACTERS)) {
    if (ch.unlockFloor && settings.best >= ch.unlockFloor && !settings.unlocked[key]) {
      settings.unlocked[key] = true; changed = true;
    }
  }
  if (changed) saveSettings();
}
syncUnlocks();
function isUnlocked(key) { return CHARACTERS[key] && (CHARACTERS[key].unlockFloor === 0 || !!settings.unlocked[key]); }
if (!isUnlocked(settings.char)) settings.char = 'knight';
if (!COLORS.includes(settings.color)) settings.color = COLORS[0];
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
}

// ===================== Canvas & view =====================
const canvas = $('#game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1, scale = 1, viewCX = 0, viewCY = 0;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  scale = clamp(Math.min(W, H) / 500, 0.6, 1.45);
  viewCX = W / 2;
  viewCY = H > W ? H * 0.42 : H / 2; // portrait: keep the hero above the thumbs
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
resize();

// ===================== Floor art (pre-rendered) =====================
let floorImg = null;
function floorTint(n) { return (n - 1) / (MAX_FLOOR - 1); }
function wallColor(n) { return mix('#4c4f56', '#4a4453', floorTint(n)); }

function buildFloor(n) {
  const c = document.createElement('canvas');
  c.width = ROOM.w; c.height = ROOM.h;
  const g = c.getContext('2d');
  const base = mix('#7b7e83', '#6f6a78', floorTint(n));
  g.fillStyle = shade(base, -0.25);
  g.fillRect(0, 0, ROOM.w, ROOM.h);
  const T = 55;
  for (let y = 0; y < ROOM.h; y += T) {
    for (let x = 0; x < ROOM.w; x += T) {
      g.fillStyle = shade(base, rand(-0.08, 0.06));
      g.fillRect(x + 1.5, y + 1.5, T - 3, T - 3);
      if (Math.random() < 0.18) { // worn spot
        g.fillStyle = 'rgba(0,0,0,0.06)';
        g.beginPath(); g.ellipse(x + rand(10, 45), y + rand(10, 45), rand(6, 16), rand(4, 10), rand(0, 3), 0, TAU); g.fill();
      }
    }
  }
  // cracks
  g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 1.5;
  for (let i = 0; i < 26; i++) {
    let x = rand(0, ROOM.w), y = rand(0, ROOM.h);
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 4; k++) { x += rand(-22, 22); y += rand(-22, 22); g.lineTo(x, y); }
    g.stroke();
  }
  // dark edges near walls
  const edge = 70;
  const grads = [
    [0, 0, 0, edge, 0, 0, ROOM.w, edge],
    [0, ROOM.h, 0, ROOM.h - edge, 0, ROOM.h - edge, ROOM.w, edge],
    [0, 0, edge, 0, 0, 0, edge, ROOM.h],
    [ROOM.w, 0, ROOM.w - edge, 0, ROOM.w - edge, 0, edge, ROOM.h],
  ];
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of grads) {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(rx, ry, rw, rh);
  }
  floorImg = c;
}
buildFloor(1);

// ===================== Sky =====================
const clouds = Array.from({ length: 8 }, () => ({ x: Math.random(), y: Math.random(), s: rand(0.6, 1.4), v: rand(5, 12) }));
let clock = 0;
function drawSky(n, camx, camy) {
  const t = floorTint(n);
  const gr = ctx.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, mix('#8fb0cc', '#424a69', t));
  gr.addColorStop(1, mix('#dfe7ee', '#c79c88', t));
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = `rgba(255,255,255,${lerp(0.38, 0.18, t)})`;
  const spanX = W + 400, spanY = H + 300;
  for (const c of clouds) {
    let px = (c.x * spanX - camx * 0.12 * scale + clock * c.v) % spanX; if (px < 0) px += spanX; px -= 200;
    let py = (c.y * spanY - camy * 0.12 * scale) % spanY; if (py < 0) py += spanY; py -= 150;
    const s = 46 * c.s * Math.max(scale, 0.8);
    ctx.beginPath();
    ctx.ellipse(px, py, s * 1.4, s * 0.55, 0, 0, TAU);
    ctx.ellipse(px + s * 0.8, py - s * 0.25, s * 0.9, s * 0.5, 0, 0, TAU);
    ctx.ellipse(px - s * 0.9, py + s * 0.05, s * 0.8, s * 0.4, 0, 0, TAU);
    ctx.fill();
  }
}

function drawRoom(n) {
  const wc = wallColor(n);
  const ow = ROOM.w + WALL * 2, oh = ROOM.h + WALL * 2;
  // shadow cast onto the sky
  ctx.fillStyle = 'rgba(20,24,35,0.25)';
  ctx.fillRect(-WALL + 20, -WALL + 34, ow, oh + 60);
  // tower face below the floor (depth)
  ctx.fillStyle = shade(wc, -0.35);
  ctx.fillRect(-WALL, ROOM.h + WALL, ow, 64);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2;
  for (let row = 0; row < 3; row++) {
    const y = ROOM.h + WALL + row * 21;
    ctx.beginPath(); ctx.moveTo(-WALL, y); ctx.lineTo(ROOM.w + WALL, y); ctx.stroke();
    for (let x = -WALL + (row % 2) * 30; x < ROOM.w + WALL; x += 60) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 21); ctx.stroke();
    }
  }
  // wall top
  ctx.fillStyle = wc;
  ctx.fillRect(-WALL, -WALL, ow, oh);
  // crenellations on the outer rim
  ctx.fillStyle = shade(wc, 0.14);
  const cs = 26, step = 52;
  for (let x = -WALL; x < ROOM.w + WALL - 4; x += step) {
    ctx.fillRect(x, -WALL, cs, 14);
    ctx.fillRect(x, ROOM.h + WALL - 14, cs, 14);
  }
  for (let y = -WALL; y < ROOM.h + WALL - 4; y += step) {
    ctx.fillRect(-WALL, y, 14, cs);
    ctx.fillRect(ROOM.w + WALL - 14, y, 14, cs);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3;
  ctx.strokeRect(-WALL + 1.5, -WALL + 1.5, ow - 3, oh - 3);
  // floor
  ctx.drawImage(floorImg, 0, 0);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 6;
  ctx.strokeRect(-3, -3, ROOM.w + 6, ROOM.h + 6);
  ctx.strokeStyle = shade(wc, 0.25); ctx.lineWidth = 2;
  ctx.strokeRect(-7, -7, ROOM.w + 14, ROOM.h + 14);
}

// ===================== Game state =====================
let state = 'menu';       // menu | customize | playing | paused | clear | over | win
let G = null;
const input = { jx: 0, jy: 0, attack: false, keys: new Set() };

function makePlayer() {
  const ch = CHARACTERS[settings.char];
  return {
    x: ROOM.w / 2, y: ROOM.h * 0.62, r: 18, hp: 100, maxHp: 100,
    char: settings.char, color: settings.color, speed: ch.speed, weapon: ch.weapon,
    face: -Math.PI / 2, atkCd: 0, swing: 0, swingDur: 0.18, swingA: 0,
    cd1: 0, cd2: 0, invuln: 0, shield: 0, dash: null, hurtFlash: 0, spin: 0,
    moving: false, walkT: 0, perks: {}, stealCount: 0, wlvl: {}, atkCount: 0, stab: 0, stabA: 0, hammerOut: false,
  };
}

function newRun() {
  G = {
    floor: 1, p: makePlayer(), enemies: [], projs: [], tele: [], spawns: [], fx: [], texts: [],
    waves: 0, wave: 0, phase: 'intro', phaseT: 0, time: 0, kills: 0, regenT: 0,
    cam: { x: ROOM.w / 2, y: ROOM.h * 0.62 }, shake: 0, bosses: [], bossPending: 0,
    dead: false, deadT: 0, drop: null,
  };
  startFloor(1);
  setState('playing');
}

function startFloor(n) {
  G.floor = n;
  G.enemies.length = 0; G.projs.length = 0; G.tele.length = 0; G.spawns.length = 0; G.fx.length = 0;
  G.bosses = []; G.bossPending = 0;
  const p = G.p;
  p.x = ROOM.w / 2; p.y = ROOM.h * 0.62; p.dash = null; p.spin = 0; p.stab = 0; p.hammerOut = false;
  G.cam.x = p.x; G.cam.y = p.y;
  G.waves = Math.min(2 + Math.floor(n / 3), 5);
  G.wave = 0; G.phase = 'intro'; G.phaseT = 1.6;
  buildFloor(n);
  let sub = n === MAX_FLOOR ? 'The final floor' : `${G.waves} waves, then a boss`;
  const fresh = [];
  for (const [key, ch] of Object.entries(CHARACTERS)) {
    if (ch.unlockFloor && n >= ch.unlockFloor && !settings.unlocked[key]) { settings.unlocked[key] = true; fresh.push(ch.name); }
  }
  if (n > settings.best) settings.best = n;
  saveSettings();
  if (fresh.length) sub = `${fresh.join(' & ')} crawler unlocked! Pick it in Customize Crawler`;
  banner(`Floor ${n}`, sub);
  rebuildBossBars();
}

// ===================== Spawning =====================
function enemyPool(n) {
  const pool = ['slime', 'slime'];
  if (n >= 2) pool.push('bat', 'bat');
  if (n >= 3) pool.push('skeleton', 'skeleton');
  if (n >= 4) pool.push('archer');
  if (n >= 5) pool.push('healer');
  if (n >= 6) pool.push('archer', 'skeleton');
  if (n >= 7) pool.push('brute');
  if (n >= 9) pool.push('brute');
  return pool;
}

function spawnPos(minDist = 320) {
  const p = G.p;
  for (let i = 0; i < 40; i++) {
    const x = rand(70, ROOM.w - 70), y = rand(70, ROOM.h - 70);
    if (Math.hypot(x - p.x, y - p.y) >= minDist) return { x, y };
  }
  return { x: p.x < ROOM.w / 2 ? ROOM.w - 90 : 90, y: p.y < ROOM.h / 2 ? ROOM.h - 90 : 90 };
}

function spawnWave() {
  const n = G.floor;
  const count = Math.min(3 + n + G.wave, 16);
  const pool = enemyPool(n);
  let healers = 0;
  for (let i = 0; i < count; i++) {
    let type = pool[randi(0, pool.length - 1)];
    if (type === 'healer') { if (healers >= 2) type = 'slime'; else healers++; }
    const pos = spawnPos();
    G.spawns.push({ type, x: pos.x, y: pos.y, t: 0.8 + i * 0.07, max: 0.8 + i * 0.07, r: ENEMY[type].r });
  }
}

function makeEnemy(type, x, y) {
  const d = ENEMY[type], f = G.floor;
  const hpM = 1 + 0.2 * (f - 1), dmM = 1 + 0.09 * (f - 1);
  const hp = Math.round(d.hp * hpM);
  return {
    type, x, y, r: d.r, hp, maxHp: hp, speed: d.speed * (1 + 0.02 * (f - 1)), dmg: Math.round(d.dmg * dmM),
    color: d.color, kx: 0, ky: 0, flash: 0, freeze: 0, stun: 0, slow: 0, hitCd: 0.6,
    shootT: rand(1.2, 2.6), healT: rand(1.5, 3), wob: rand(0, TAU), keep: d.keep || 0, boss: false, dead: false,
  };
}

function makeBoss(def, x, y) {
  const f = G.floor;
  const hp = f === MAX_FLOOR ? 1600 : 300 + 165 * f;
  return {
    type: 'boss', name: def.name, x, y, r: def.r, hp, maxHp: hp, color: def.color,
    speed: 58 + 3 * f, dmg: 12 + 2 * f, projDmg: Math.round(6 + 1.5 * f), aoeDmg: Math.round(15 + 2.5 * f),
    attacks: def.attacks, minion: def.minion || 'slime', ai: 0,
    interval: f === MAX_FLOOR ? 2.5 : Math.max(1.7, 3.3 - 0.16 * f),
    atkT: 1.6, windup: 0, pending: null, lock: 0, charging: false, cdx: 0, cdy: 0, chargeLeft: 0,
    kx: 0, ky: 0, flash: 0, freeze: 0, stun: 0, slow: 0, hitCd: 0.6, wob: 0, boss: true, dead: false,
  };
}

function queueBosses() {
  const p = G.p;
  const defs = G.floor === MAX_FLOOR ? TWINS : [BOSSES[G.floor]];
  // spawn on the far side of the room from the player
  const bx = clamp(ROOM.w - p.x, 160, ROOM.w - 160), by = clamp(ROOM.h - p.y, 160, ROOM.h - 160);
  defs.forEach((def, i) => {
    const off = defs.length > 1 ? (i === 0 ? -150 : 150) : 0;
    G.spawns.push({ boss: def, x: clamp(bx + off, 120, ROOM.w - 120), y: by, t: 1.5, max: 1.5, r: def.r });
    G.bossPending++;
  });
}

function updateSpawns(dt) {
  for (const s of G.spawns) {
    s.t -= dt;
    if (s.t <= 0) {
      if (s.boss) {
        const b = makeBoss(s.boss, s.x, s.y);
        G.enemies.push(b); G.bosses.push(b); G.bossPending--;
        rebuildBossBars();
        addRing(s.x, s.y, b.r, b.r * 3, 0.5, 'rgba(120,90,140,0.8)', 5);
        G.shake = Math.min(G.shake + 6, 12);
      } else {
        G.enemies.push(makeEnemy(s.type, s.x, s.y));
      }
    }
  }
  G.spawns = G.spawns.filter((s) => s.t > 0);
}

// ===================== Phase flow =====================
function updatePhase(dt) {
  const ph = G.phase;
  if (ph === 'intro') {
    G.phaseT -= dt;
    if (G.phaseT <= 0) { G.phase = 'waves'; G.phaseT = 0; }
  } else if (ph === 'waves') {
    if (G.enemies.length === 0 && G.spawns.length === 0) {
      G.phaseT -= dt;
      if (G.phaseT <= 0) {
        if (G.wave < G.waves) {
          G.wave++;
          spawnWave();
          banner(`Wave ${G.wave} / ${G.waves}`, '');
          G.phaseT = 1.0;
        } else {
          G.phase = 'boss';
          const names = G.floor === MAX_FLOOR ? 'Ember King & Frost King' : BOSSES[G.floor].name;
          banner(G.floor === MAX_FLOOR ? 'TWIN KINGS' : 'BOSS', names);
          queueBosses();
        }
      }
    }
  } else if (ph === 'boss') {
    if (G.bossPending === 0 && G.bosses.length > 0 && G.bosses.every((b) => b.dead)) floorCleared();
  } else if (ph === 'cleared') {
    G.phaseT -= dt;
    if (G.phaseT <= 0) {
      G.phase = 'done';
      if (G.floor === MAX_FLOOR) showWin(); else showClear();
    }
  }
}

function floorCleared() {
  G.phase = 'cleared'; G.phaseT = 1.6;
  for (const e of G.enemies) if (!e.dead) { e.dead = true; puff(e.x, e.y, e.color, 10); }
  G.projs = G.projs.filter((pr) => !pr.hostile);
  G.tele.length = 0; G.spawns.length = 0;
  const ch = clearHeal();
  healPlayer(ch);
  bossBarsEl.innerHTML = '';
  banner(G.floor === MAX_FLOOR ? 'Victory!' : `Floor ${G.floor} cleared`, `+${ch} health`);
}

// ===================== Combat helpers =====================
function addText(x, y, txt, color, size = 24) {
  if (G.texts.length > 70) G.texts.shift();
  G.texts.push({ x, y, txt, color, size, t: 0, life: 0.95 });
}
function addRing(x, y, r0, r1, life, color, w = 4) { G.fx.push({ kind: 'ring', x, y, r0, r1, t: 0, life, color, w }); }
function puff(x, y, color, n = 8) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(40, 160);
    G.fx.push({ kind: 'part', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, life: rand(0.3, 0.6), color, size: rand(3, 6) });
  }
}

function hurtPlayer(amt) {
  const p = G.p;
  if (p.invuln > 0 || G.dead || G.phase === 'cleared' || G.phase === 'done') return;
  amt = Math.max(1, Math.round(amt));
  p.hp -= amt; p.invuln = 0.45; p.hurtFlash = 0.35;
  if (!reduceMotion) G.shake = Math.min(G.shake + 6, 12);
  addText(p.x, p.y - p.r - 8, '-' + amt, RED, 28);
  if (navigator.vibrate) { try { navigator.vibrate(25); } catch (e) { /* ignore */ } }
  if (p.hp <= 0) {
    p.hp = 0; G.dead = true; G.deadT = 1.1;
    puff(p.x, p.y, p.color, 18);
  }
}
function healPlayer(amt) {
  const p = G.p, before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + amt);
  const got = Math.round(p.hp - before);
  if (got > 0) addText(p.x, p.y - p.r - 8, '+' + got, GREEN, 28);
}

// proc = true for the player's own hits (attacks, abilities, thrown weapons);
// false for burn ticks and static chains so effects don't trigger themselves.
function hitEnemy(e, amt, fromX, fromY, kb = 0, proc = true) {
  if (e.dead) return;
  amt = Math.max(1, Math.round(amt));
  e.hp -= amt; e.flash = 0.12;
  addText(e.x + rand(-8, 8), e.y - e.r - 4, '-' + amt, RED, proc ? (e.boss ? 26 : 22) : 19);
  if (proc) {
    const fl = perk('fire'), fz = perk('freeze'), st = perk('static');
    if (fl) { e.burn = 3; e.burnDps = 5 * fl * (1 + 0.1 * (G.floor - 1)); if (!(e.burnTick > 0)) e.burnTick = 0.5; }
    if (fz) { e.chill = 2; e.chillAmt = chillAmt(fz); }
    if (st) {
      const near = G.enemies
        .filter((o) => o !== e && !o.dead && Math.hypot(o.x - e.x, o.y - e.y) < 170 + o.r)
        .sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))
        .slice(0, st);
      for (const o of near) {
        G.fx.push({ kind: 'zap', x: e.x, y: e.y, x2: o.x, y2: o.y, t: 0, life: 0.22, seed: Math.random() });
        hitEnemy(o, amt * staticPct(st), e.x, e.y, 0, false);
      }
    }
  }
  if (kb && !e.boss) {
    const a = Math.atan2(e.y - fromY, e.x - fromX);
    e.kx += Math.cos(a) * kb; e.ky += Math.sin(a) * kb;
  }
  if (e.hp <= 0) {
    e.dead = true; G.kills++;
    const ls = perk('lifesteal');
    if (ls) {
      const p = G.p;
      p.stealCount++;
      if (p.stealCount >= 5) {
        p.stealCount = 0;
        p.maxHp += ls;
        healPlayer(ls);
      }
    }
    puff(e.x, e.y, e.color, e.boss ? 30 : 10);
    if (e.boss) { addRing(e.x, e.y, e.r, e.r * 4, 0.7, 'rgba(240,220,170,0.9)', 6); G.shake = reduceMotion ? 0 : 12; }
  }
}

function liveEnemies() { return G.enemies.filter((e) => !e.dead); }
function nearestEnemy(x, y, maxD) {
  let best = null, bd = maxD;
  for (const e of G.enemies) {
    if (e.dead) continue;
    const d = Math.hypot(e.x - x, e.y - y) - e.r;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

function shoot(x, y, a, speed, dmg, r = 8, color = '#e0c27a', kind = 'orb') {
  G.projs.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r, dmg, hostile: true, life: 4, color, kind, a });
}

// ===================== Player actions =====================
function canAct() { return state === 'playing' && G && !G.dead && G.phase !== 'done'; }

function fireArrow(x, y, a, dmg, speed = 820, range = 460, pierce = false) {
  G.projs.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r: 8, dmg, friendly: true, pierce,
    hit: new Set(), life: (pierce ? range * 1.4 : range) / speed, kind: 'parrow', a, power: pierce });
}

function playerAttack() {
  if (!canAct()) return;
  const p = G.p, w = WEAPONS[p.weapon], ch = CHARACTERS[p.char];
  if (p.atkCd > 0 || p.dash) return;
  if (p.weapon === 'hammer' && p.hammerOut) return; // hammer is still flying back
  p.atkCd = w.rate * ch.rateMul;
  const tgt = nearestEnemy(p.x, p.y, w.range + 90);
  if (tgt) p.face = Math.atan2(tgt.y - p.y, tgt.x - p.x);
  p.swingDur = Math.min(0.2, p.atkCd * 0.85); p.swing = p.swingDur; p.swingA = p.face;
  const lvl = weaponLevel(p);
  const base = w.dmg * ch.dmgMul * strMul() * weaponMul(lvl);
  const power = lvl >= WEAPON_MAX_LVL && (++p.atkCount % POWER_EVERY === 0);
  if (w.ranged) {
    // Bow: one heavy arrow at the closest enemy in range (or straight ahead); every 5th pierces at level 3
    fireArrow(p.x + Math.cos(p.face) * p.r, p.y + Math.sin(p.face) * p.r, p.face,
      base * rand(0.9, 1.1), 820, w.range + 30, power);
    if (power) addRing(p.x, p.y, p.r, p.r + 26, 0.25, 'rgba(240,215,140,0.9)', 3);
    return;
  }
  if (power) {
    if (p.weapon === 'sword' || p.weapon === 'axe') { weaponStab(p, w, base * 2.5); return; }
    if (p.weapon === 'hammer') { throwHammer(p, base * 1.3); return; }
    if (p.weapon === 'spear') {
      p.spin = 0.35; p.swing = 0;
      for (const e of liveEnemies()) if (dist(p, e) < w.range + e.r) hitEnemy(e, base * 1.3 * rand(0.9, 1.1), p.x, p.y, 180);
      addRing(p.x, p.y, 30, w.range + 10, 0.3, 'rgba(240,215,140,0.85)', 5);
      return;
    }
    if (p.weapon === 'daggers') {
      const t = nearestEnemy(p.x, p.y, 480);
      const a = t ? Math.atan2(t.y - p.y, t.x - p.x) : p.face;
      G.projs.push({ x: p.x, y: p.y, vx: Math.cos(a) * 680, vy: Math.sin(a) * 680, r: 9, dmg: base * 2, friendly: true,
        pierce: false, hit: new Set(), life: 0.75, kind: 'knife', a, power: true });
      // and still swing normally below
    }
  }
  const half = (w.arc * Math.PI) / 360;
  for (const e of G.enemies) {
    if (e.dead) continue;
    const d = dist(p, e);
    if (d - e.r > w.range) continue;
    const a = Math.atan2(e.y - p.y, e.x - p.x);
    const slack = Math.asin(Math.min(1, e.r / Math.max(d, 1)));
    if (d > e.r + p.r && angDiff(a, p.face) > half + slack) continue;
    hitEnemy(e, base * rand(0.9, 1.1), p.x, p.y, 150);
  }
}

// Level-3 Sword/Axe power: a long straight thrust
function weaponStab(p, w, dmg) {
  p.swing = 0; p.stab = 0.2; p.stabA = p.face;
  const ux = Math.cos(p.face), uy = Math.sin(p.face), reach = w.range * 1.7;
  for (const e of liveEnemies()) {
    const dx = e.x - p.x, dy = e.y - p.y;
    const along = dx * ux + dy * uy, side = Math.abs(dx * uy - dy * ux);
    if (along > -e.r && along < reach + e.r && side < e.r + 20) hitEnemy(e, dmg * rand(0.95, 1.05), p.x, p.y, 260);
  }
  G.fx.push({ kind: 'stab', x: p.x, y: p.y, a: p.face, len: reach, t: 0, life: 0.22 });
  if (!reduceMotion) G.shake = Math.min(G.shake + 3, 12);
}

// Level-3 Hammer power: boomerang throw that hits on the way out and on the way back
function throwHammer(p, dmg) {
  p.swing = 0; p.hammerOut = true;
  const a = p.face;
  G.projs.push({ x: p.x, y: p.y, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560, r: 16, dmg, friendly: true, pierce: true,
    hit: new Set(), life: 3, kind: 'hammer', a, spin: 0, traveled: 0, out: 330, returning: false });
}

function useAbility(slot) {
  if (!canAct()) return;
  const p = G.p, ch = CHARACTERS[p.char], w = WEAPONS[p.weapon];
  const s = 1 + 0.12 * (G.floor - 1), dm = ch.dmgMul * strMul();
  if (slot === 1) {
    if (p.cd1 > 0) return;
    p.cd1 = ch.ability.cd;
    const id = ch.ability.id;
    if (id === 'wall') {
      p.invuln = Math.max(p.invuln, 3); p.shield = 3;
      for (const e of liveEnemies()) {
        if (dist(p, e) < 190 + e.r) {
          hitEnemy(e, 15 * s * dm, p.x, p.y, 0);
          if (!e.boss) { const a = Math.atan2(e.y - p.y, e.x - p.x); e.kx += Math.cos(a) * 520; e.ky += Math.sin(a) * 520; }
        }
      }
      addRing(p.x, p.y, p.r, 200, 0.45, 'rgba(210,222,238,0.9)', 6);
    } else if (id === 'dash') {
      let dx = input.jx, dy = input.jy;
      const kv = keyVector(); if (kv.x || kv.y) { dx = kv.x; dy = kv.y; }
      let m = Math.hypot(dx, dy);
      if (m < 0.2) { dx = Math.cos(p.face); dy = Math.sin(p.face); m = 1; }
      dx /= m; dy /= m;
      p.face = Math.atan2(dy, dx);
      p.dash = { dx, dy, t: 0.22, hit: new Set(), dmg: 45 * s * dm };
      p.invuln = Math.max(p.invuln, 0.45);
    } else if (id === 'leap') {
      const t = nearestEnemy(p.x, p.y, 2000);
      const away = t ? Math.atan2(p.y - t.y, p.x - t.x) : p.face + Math.PI;
      p.dash = { dx: Math.cos(away), dy: Math.sin(away), t: 0.2, hit: new Set(), dmg: 0 };
      p.invuln = Math.max(p.invuln, 0.6);
      for (let i = 0; i < 10; i++) fireArrow(p.x, p.y, (i / 10) * TAU, 30 * s * dm, 760, 420);
      if (t) p.face = Math.atan2(t.y - p.y, t.x - p.x);
    } else if (id === 'stormhammer') {
      const t = nearestEnemy(p.x, p.y, 2000);
      const a = t ? Math.atan2(t.y - p.y, t.x - p.x) : p.face;
      G.projs.push({ x: p.x, y: p.y, vx: Math.cos(a) * 540, vy: Math.sin(a) * 540, r: 22, dmg: 40 * s * dm,
        friendly: true, pierce: true, hit: new Set(), life: 10, max: 10, kind: 'stormhammer', a, spin: 0, cool: new Map() });
      addRing(p.x, p.y, p.r, 120, 0.4, 'rgba(190,215,255,0.9)', 5);
      G.fx.push({ kind: 'bolt', x: p.x, y: p.y, t: 0, life: 0.35, seed: Math.random() });
    } else if (id === 'nova') {
      for (const e of liveEnemies()) {
        if (dist(p, e) < 220 + e.r) {
          hitEnemy(e, 28 * s * dm, p.x, p.y, 0);
          if (e.boss) e.slow = 3; else e.freeze = 3;
        }
      }
      addRing(p.x, p.y, p.r, 230, 0.5, 'rgba(170,215,245,0.95)', 7);
    }
  } else {
    if (p.cd2 > 0) return;
    p.cd2 = w.special.cd;
    const id = w.special.id;
    if (id === 'spin') {
      p.spin = 0.35;
      for (const e of liveEnemies()) if (dist(p, e) < 130 + e.r) hitEnemy(e, w.dmg * weaponMul(weaponLevel(p)) * 2.4 * dm * s, p.x, p.y, 220);
      addRing(p.x, p.y, 40, 135, 0.3, 'rgba(255,255,255,0.8)', 5);
    } else if (id === 'quake') {
      for (const e of liveEnemies()) {
        if (dist(p, e) < 220 + e.r) {
          hitEnemy(e, 55 * s * dm, p.x, p.y, 0);
          e.stun = Math.max(e.stun, e.boss ? 0.6 : 1.6);
        }
      }
      addRing(p.x, p.y, p.r, 230, 0.5, 'rgba(170,140,100,0.95)', 9);
      if (!reduceMotion) G.shake = 12;
    } else if (id === 'javelin') {
      const t = nearestEnemy(p.x, p.y, 800);
      const a = t ? Math.atan2(t.y - p.y, t.x - p.x) : p.face;
      p.face = a;
      G.projs.push({ x: p.x, y: p.y, vx: Math.cos(a) * 950, vy: Math.sin(a) * 950, r: 10, dmg: 85 * s * dm, friendly: true, pierce: true, hit: new Set(), life: 0.9, kind: 'javelin', a });
    } else if (id === 'fan') {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        G.projs.push({ x: p.x, y: p.y, vx: Math.cos(a) * 620, vy: Math.sin(a) * 620, r: 8, dmg: 28 * s * dm, friendly: true, pierce: false, hit: new Set(), life: 0.6, kind: 'knife', a });
      }
    } else if (id === 'volley') {
      const t = nearestEnemy(p.x, p.y, 700);
      const a = t ? Math.atan2(t.y - p.y, t.x - p.x) : p.face;
      p.face = a; p.swing = p.swingDur = 0.2; p.swingA = a;
      for (let i = -3; i <= 3; i++) fireArrow(p.x, p.y, a + i * 0.13, 45 * s * dm, 860, 520);
    } else if (id === 'bolt') {
      const targets = liveEnemies()
        .map((e) => ({ e, d: dist(p, e) })).filter((o) => o.d < 650)
        .sort((a, b) => a.d - b.d).slice(0, 5);
      for (const { e } of targets) {
        hitEnemy(e, 65 * s * dm, e.x, e.y, 0);
        e.stun = Math.max(e.stun, 0.3);
        G.fx.push({ kind: 'bolt', x: e.x, y: e.y, t: 0, life: 0.35, seed: Math.random() });
      }
      if (!targets.length) addRing(p.x, p.y, 10, 60, 0.3, 'rgba(230,230,170,0.8)', 3);
    }
  }
}

function keyVector() {
  const k = input.keys;
  let x = 0, y = 0;
  if (k.has('a') || k.has('arrowleft')) x -= 1;
  if (k.has('d') || k.has('arrowright')) x += 1;
  if (k.has('w') || k.has('arrowup')) y -= 1;
  if (k.has('s') || k.has('arrowdown')) y += 1;
  const m = Math.hypot(x, y);
  return m ? { x: x / m, y: y / m } : { x: 0, y: 0 };
}

function updatePlayer(dt) {
  const p = G.p;
  p.atkCd = Math.max(0, p.atkCd - dt);
  p.swing = Math.max(0, p.swing - dt);
  p.cd1 = Math.max(0, p.cd1 - dt);
  p.cd2 = Math.max(0, p.cd2 - dt);
  p.invuln = Math.max(0, p.invuln - dt);
  p.shield = Math.max(0, p.shield - dt);
  p.hurtFlash = Math.max(0, p.hurtFlash - dt);
  p.spin = Math.max(0, p.spin - dt);
  p.stab = Math.max(0, p.stab - dt);

  if (p.dash) {
    const d = p.dash, step = 1150 * dt;
    p.x += d.dx * step; p.y += d.dy * step;
    for (const e of G.enemies) {
      if (d.dmg > 0 && !e.dead && !d.hit.has(e) && dist(p, e) < e.r + p.r + 14) { d.hit.add(e); hitEnemy(e, d.dmg, p.x, p.y, 200); }
    }
    G.fx.push({ kind: 'ghost', x: p.x, y: p.y, t: 0, life: 0.25 });
    d.t -= dt;
    if (d.t <= 0) p.dash = null;
    p.moving = true;
  } else {
    let mx = input.jx, my = input.jy;
    const kv = keyVector();
    if (kv.x || kv.y) { mx = kv.x; my = kv.y; }
    const m = Math.hypot(mx, my);
    if (m > 1) { mx /= m; my /= m; }
    const spd = p.speed * (1 + 0.12 * perk('speed'));
    p.x += mx * spd * dt; p.y += my * spd * dt;
    p.moving = m > 0.12;
    if (p.moving) {
      p.walkT += dt * 12 * Math.min(1, m);
      if (p.swing <= 0) p.face = Math.atan2(my, mx);
    }
  }
  p.x = clamp(p.x, p.r, ROOM.w - p.r);
  p.y = clamp(p.y, p.r, ROOM.h - p.r);

  if (input.attack || input.keys.has('j') || input.keys.has(' ')) playerAttack();

  if (G.phase !== 'cleared' && G.phase !== 'done') {
    G.regenT += dt;
    if (G.regenT >= REGEN_EVERY) {
      G.regenT -= REGEN_EVERY;
      if (p.hp < p.maxHp) healPlayer(regenAmt());
    }
  }
}

// ===================== Enemies & bosses =====================
function clampToRoom(e) {
  e.x = clamp(e.x, e.r, ROOM.w - e.r);
  e.y = clamp(e.y, e.r, ROOM.h - e.r);
}

function slowFactor(e) {
  return (e.slow > 0 ? 0.5 : 1) * (e.chill > 0 ? 1 - (e.chillAmt || 0) : 1);
}

function updateEnemy(e, dt) {
  const p = G.p;
  e.flash = Math.max(0, e.flash - dt);
  e.hitCd -= dt;
  e.slow = Math.max(0, e.slow - dt);
  if (e.chill > 0) e.chill -= dt;
  if (e.burn > 0) {
    e.burn -= dt; e.burnTick -= dt;
    if (e.burnTick <= 0) { e.burnTick = 0.5; hitEnemy(e, e.burnDps * 0.5, e.x, e.y, 0, false); if (e.dead) return; }
  }
  const decay = Math.exp(-9 * dt);
  e.x += e.kx * dt; e.y += e.ky * dt; e.kx *= decay; e.ky *= decay;
  clampToRoom(e);
  if (e.freeze > 0) { e.freeze -= dt; return; }
  if (e.stun > 0) { e.stun -= dt; return; }
  if (e.boss) { updateBoss(e, dt); return; }

  const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
  const sp = e.speed * slowFactor(e);
  let vx = dx / d, vy = dy / d;
  if (e.keep) {
    e.wob += dt * 0.6;
    if (d < e.keep - 50) { vx = -vx; vy = -vy; }
    else if (d < e.keep + 30) { const s = Math.sin(e.wob) > 0 ? 1 : -1; const tx = -vy * s, ty = vx * s; vx = tx * 0.55; vy = ty * 0.55; }
  }
  if (e.type === 'bat') {
    e.wob += dt * 6;
    const s = Math.sin(e.wob) * 0.75;
    const ox = -vy * s, oy = vx * s; vx += ox; vy += oy;
  }
  e.x += vx * sp * dt; e.y += vy * sp * dt;
  clampToRoom(e);

  if (d < e.r + p.r && e.hitCd <= 0) { hurtPlayer(e.dmg); e.hitCd = 1.05; }

  if (e.type === 'archer') {
    e.shootT -= dt;
    if (e.shootT <= 0 && d < 560) {
      shoot(e.x, e.y, Math.atan2(dy, dx), 270, e.dmg, 6, '#d9c48a', 'arrow');
      e.shootT = rand(1.8, 2.6);
    }
  } else if (e.type === 'healer') {
    e.healT -= dt;
    if (e.healT <= 0) {
      e.healT = 3.2;
      const amt = Math.round(10 * (1 + 0.15 * (G.floor - 1)));
      let any = false;
      for (const o of G.enemies) {
        if (o === e || o.dead || o.hp >= o.maxHp) continue;
        if (dist(o, e) < 200 + o.r) {
          const got = Math.min(amt, o.maxHp - o.hp);
          o.hp += got; any = true;
          addText(o.x + rand(-8, 8), o.y - o.r - 4, '+' + got, GREEN, 22);
        }
      }
      if (any) addRing(e.x, e.y, e.r, 200, 0.5, 'rgba(130,220,150,0.7)', 3);
    }
  }
}

function updateBoss(b, dt) {
  const p = G.p;
  const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1;
  if (d < b.r + p.r && b.hitCd <= 0) { hurtPlayer(b.dmg); b.hitCd = 0.9; }

  if (b.charging) {
    const step = 720 * dt * (b.slow > 0 ? 0.6 : 1);
    b.x += b.cdx * step; b.y += b.cdy * step; b.chargeLeft -= step;
    const hitWall = b.x <= b.r || b.y <= b.r || b.x >= ROOM.w - b.r || b.y >= ROOM.h - b.r;
    clampToRoom(b);
    if (b.chargeLeft <= 0 || hitWall) {
      b.charging = false;
      if (hitWall) { addRing(b.x, b.y, b.r, b.r * 2, 0.35, 'rgba(200,180,150,0.8)', 4); if (!reduceMotion) G.shake = Math.min(G.shake + 5, 12); }
    }
    return;
  }
  if (b.lock > 0) { b.lock -= dt; return; }
  if (b.windup > 0) {
    b.windup -= dt;
    if (b.windup <= 0) bossAttack(b, b.pending);
    return;
  }
  const sp = b.speed * slowFactor(b);
  if (d > b.r + p.r + 6) { b.x += (dx / d) * sp * dt; b.y += (dy / d) * sp * dt; }
  clampToRoom(b);
  b.atkT -= dt * (b.slow > 0 ? 0.6 : 1);
  if (b.atkT <= 0) {
    b.pending = b.attacks[b.ai++ % b.attacks.length];
    b.windup = b.pending === 'slam' || b.pending === 'rain' ? 0.25 : 0.55;
    b.atkT = b.interval;
  }
}

function bossAttack(b, kind) {
  const p = G.p;
  const aim = Math.atan2(p.y - b.y, p.x - b.x);
  if (kind === 'slam') {
    G.tele.push({ type: 'circle', x: p.x, y: p.y, r: 115, t: 0, dur: 1.0, dmg: b.aoeDmg });
  } else if (kind === 'rain') {
    for (let i = 0; i < 5; i++) {
      const x = clamp(p.x + (i === 0 ? 0 : rand(-210, 210)), 40, ROOM.w - 40);
      const y = clamp(p.y + (i === 0 ? 0 : rand(-210, 210)), 40, ROOM.h - 40);
      G.tele.push({ type: 'circle', x, y, r: 72, t: 0, dur: 0.95 + i * 0.16, dmg: Math.round(b.aoeDmg * 0.75) });
    }
  } else if (kind === 'ring') {
    const n = 14, off = rand(0, TAU);
    for (let i = 0; i < n; i++) shoot(b.x, b.y, off + (i / n) * TAU, 210, b.projDmg, 9, '#e0a070');
  } else if (kind === 'spray') {
    for (let i = -2; i <= 2; i++) shoot(b.x, b.y, aim + i * 0.2, 260, b.projDmg, 9, '#d8b0e0');
  } else if (kind === 'charge') {
    const len = 520;
    b.lock = 0.8;
    G.tele.push({
      type: 'line', x: b.x, y: b.y, a: aim, len, w: b.r * 2, t: 0, dur: 0.8, dmg: 0,
      onDone: () => {
        if (b.dead) return;
        b.charging = true; b.cdx = Math.cos(aim); b.cdy = Math.sin(aim); b.chargeLeft = len; b.hitCd = 0;
      },
    });
  } else if (kind === 'summon') {
    const count = G.floor >= 6 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU);
      const x = clamp(b.x + Math.cos(a) * (b.r + 60), 60, ROOM.w - 60);
      const y = clamp(b.y + Math.sin(a) * (b.r + 60), 60, ROOM.h - 60);
      G.spawns.push({ type: b.minion, x, y, t: 0.7, max: 0.7, r: ENEMY[b.minion].r });
    }
  }
}

function separate() {
  const E = G.enemies, p = G.p;
  for (let i = 0; i < E.length; i++) {
    const a = E[i]; if (a.dead) continue;
    for (let j = i + 1; j < E.length; j++) {
      const b = E[j]; if (b.dead) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.r + b.r;
      if (d < min && d > 0.01) {
        const push = (min - d), ux = dx / d, uy = dy / d;
        const wa = a.boss ? 0 : b.boss ? 1 : 0.5, wb = b.boss ? 0 : a.boss ? 1 : 0.5;
        a.x -= ux * push * wa; a.y -= uy * push * wa;
        b.x += ux * push * wb; b.y += uy * push * wb;
      }
    }
    if (!a.boss && !a.charging) {
      const dx = a.x - p.x, dy = a.y - p.y, d = Math.hypot(dx, dy), min = a.r + p.r - 4;
      if (d < min && d > 0.01) { a.x += (dx / d) * (min - d); a.y += (dy / d) * (min - d); }
    }
  }
}

function updateProjs(dt) {
  const p = G.p;
  for (const pr of G.projs) {
    if (pr.kind === 'stormhammer') {
      pr.spin += dt * 16;
      // curve gently toward the nearest enemy, so it still bounces but finds targets
      const tgt = nearestEnemy(pr.x, pr.y, 600);
      if (tgt) {
        const cur = Math.atan2(pr.vy, pr.vx), want = Math.atan2(tgt.y - pr.y, tgt.x - pr.x);
        let d = want - cur; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
        const na = cur + clamp(d, -2.4 * dt, 2.4 * dt), sp = Math.hypot(pr.vx, pr.vy);
        pr.vx = Math.cos(na) * sp; pr.vy = Math.sin(na) * sp;
      }
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.life -= dt;
      if (pr.x < pr.r) { pr.x = pr.r; pr.vx = Math.abs(pr.vx); }
      if (pr.x > ROOM.w - pr.r) { pr.x = ROOM.w - pr.r; pr.vx = -Math.abs(pr.vx); }
      if (pr.y < pr.r) { pr.y = pr.r; pr.vy = Math.abs(pr.vy); }
      if (pr.y > ROOM.h - pr.r) { pr.y = ROOM.h - pr.r; pr.vy = -Math.abs(pr.vy); }
      for (const [e, t] of pr.cool) { if (t - dt <= 0) pr.cool.delete(e); else pr.cool.set(e, t - dt); }
      for (const e of G.enemies) {
        if (e.dead || pr.cool.has(e)) continue;
        if (Math.hypot(pr.x - e.x, pr.y - e.y) < pr.r + e.r) {
          pr.cool.set(e, 0.45);
          hitEnemy(e, pr.dmg, pr.x, pr.y, 220);
          G.fx.push({ kind: 'zap', x: pr.x, y: pr.y, x2: e.x, y2: e.y, t: 0, life: 0.2, seed: Math.random() });
        }
      }
      continue;
    }
    if (pr.kind === 'hammer') {
      pr.spin += dt * 18;
      const sp = Math.hypot(pr.vx, pr.vy);
      if (!pr.returning) {
        pr.traveled += sp * dt;
        const outside = pr.x < pr.r || pr.y < pr.r || pr.x > ROOM.w - pr.r || pr.y > ROOM.h - pr.r;
        if (pr.traveled >= pr.out || outside) { pr.returning = true; pr.hit = new Set(); }
      } else {
        const dx = p.x - pr.x, dy = p.y - pr.y, d = Math.hypot(dx, dy) || 1;
        pr.vx = (dx / d) * 620; pr.vy = (dy / d) * 620;
        if (d < p.r + 12) pr.life = 0;
      }
    }
    pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.life -= dt;
    if (pr.kind !== 'hammer' && (pr.x < -10 || pr.y < -10 || pr.x > ROOM.w + 10 || pr.y > ROOM.h + 10)) pr.life = 0;
    if (pr.kind === 'hammer' && pr.life <= 0) p.hammerOut = false;
    if (pr.life <= 0) continue;
    if (pr.hostile) {
      if (Math.hypot(pr.x - p.x, pr.y - p.y) < pr.r + p.r - 2) { hurtPlayer(pr.dmg); pr.life = 0; }
    } else {
      for (const e of G.enemies) {
        if (e.dead || pr.hit.has(e)) continue;
        if (Math.hypot(pr.x - e.x, pr.y - e.y) < pr.r + e.r) {
          pr.hit.add(e); hitEnemy(e, pr.dmg, pr.x - pr.vx, pr.y - pr.vy, 120);
          if (!pr.pierce) { pr.life = 0; break; }
        }
      }
    }
  }
  G.projs = G.projs.filter((pr) => pr.life > 0);
}

function updateTele(dt) {
  const p = G.p;
  for (const t of G.tele) {
    t.t += dt;
    if (t.t >= t.dur) {
      if (t.type === 'circle') {
        if (Math.hypot(p.x - t.x, p.y - t.y) < t.r + p.r * 0.5) hurtPlayer(t.dmg);
        addRing(t.x, t.y, t.r * 0.4, t.r * 1.1, 0.35, 'rgba(230,120,90,0.9)', 5);
        puff(t.x, t.y, '#8a7a6a', 6);
      }
      if (t.onDone) t.onDone();
    }
  }
  G.tele = G.tele.filter((t) => t.t < t.dur);
}

function updateFx(dt) {
  for (const f of G.fx) {
    f.t += dt;
    if (f.kind === 'part') { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 0.92; f.vy *= 0.92; }
  }
  G.fx = G.fx.filter((f) => f.t < f.life);
  for (const t of G.texts) t.t += dt;
  G.texts = G.texts.filter((t) => t.t < t.life);
}

function update(dt) {
  G.time += G.dead ? 0 : dt;
  if (G.dead) {
    G.deadT -= dt;
    updateFx(dt);
    if (G.deadT <= 0) showOver();
    return;
  }
  updatePlayer(dt);
  updatePhase(dt);
  updateSpawns(dt);
  for (const e of G.enemies) if (!e.dead) updateEnemy(e, dt);
  separate();
  for (const e of G.enemies) if (!e.dead) clampToRoom(e);
  updateProjs(dt);
  updateTele(dt);
  updateFx(dt);
  G.enemies = G.enemies.filter((e) => !e.dead);
  const k = 1 - Math.exp(-8 * dt);
  G.cam.x = lerp(G.cam.x, G.p.x, k);
  G.cam.y = lerp(G.cam.y, G.p.y, k);
  G.shake = Math.max(0, G.shake - dt * 30);
}

// ===================== Drawing =====================
function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); }
function shadowAt(x, y, r) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.55, r * 0.95, r * 0.42, 0, 0, TAU); ctx.fill();
}
function eyes(g, x, y, r, a, color = '#1b1b1f', size = 0.15) {
  const ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
  g.fillStyle = color;
  for (const s of [-1, 1]) { circle(g, x + ux * r * 0.45 + px * r * 0.3 * s, y + uy * r * 0.45 + py * r * 0.3 * s, r * size); g.fill(); }
}

// Shared hero drawing (also used for previews on the Customize screen)
function drawHero(g, x, y, r, color, charKey, face, flash = false) {
  g.fillStyle = flash ? '#ffffff' : color;
  circle(g, x, y, r); g.fill();
  g.lineWidth = Math.max(2, r * 0.16); g.strokeStyle = 'rgba(0,0,0,0.5)'; g.stroke();
  const ux = Math.cos(face), uy = Math.sin(face), px = -uy, py = ux;
  if (charKey === 'knight') {
    g.fillStyle = '#a9afb7'; circle(g, x - ux * r * 0.08, y - uy * r * 0.08, r * 0.66); g.fill();
    g.strokeStyle = '#2a2d33'; g.lineWidth = Math.max(2, r * 0.14);
    g.beginPath();
    g.moveTo(x + ux * r * 0.38 - px * r * 0.42, y + uy * r * 0.38 - py * r * 0.42);
    g.lineTo(x + ux * r * 0.38 + px * r * 0.42, y + uy * r * 0.38 + py * r * 0.42);
    g.stroke();
    g.fillStyle = '#b84a44'; circle(g, x - ux * r * 0.45, y - uy * r * 0.45, r * 0.2); g.fill(); // plume
  } else if (charKey === 'archer') {
    g.fillStyle = '#4f6a45'; circle(g, x - ux * r * 0.12, y - uy * r * 0.12, r * 0.7); g.fill();       // green hood
    g.strokeStyle = '#6b4f33'; g.lineWidth = Math.max(2, r * 0.14);                                   // quiver strap
    g.beginPath(); g.moveTo(x - px * r * 0.85 - ux * r * 0.3, y - py * r * 0.85 - uy * r * 0.3);
    g.lineTo(x + px * r * 0.85 - ux * r * 0.3, y + py * r * 0.85 - uy * r * 0.3); g.stroke();
    g.fillStyle = '#b84a44'; circle(g, x - ux * r * 0.55, y - uy * r * 0.55, r * 0.14); g.fill();     // feather tip
    eyes(g, x, y, r, face, '#1b1b1f', 0.13);
  } else if (charKey === 'storm') {
    g.fillStyle = '#4a5160'; circle(g, x - ux * r * 0.1, y - uy * r * 0.1, r * 0.7); g.fill();        // iron helm
    g.strokeStyle = '#f2d36b'; g.lineWidth = Math.max(2, r * 0.13);                                     // lightning stripe
    g.beginPath();
    g.moveTo(x - ux * r * 0.6 + px * r * 0.15, y - uy * r * 0.6 + py * r * 0.15);
    g.lineTo(x - ux * r * 0.1 - px * r * 0.15, y - uy * r * 0.1 - py * r * 0.15);
    g.lineTo(x - ux * r * 0.05 + px * r * 0.15, y - uy * r * 0.05 + py * r * 0.15);
    g.lineTo(x + ux * r * 0.35 - px * r * 0.1, y + uy * r * 0.35 - py * r * 0.1);
    g.stroke();
    eyes(g, x, y, r, face, '#cfe0ff', 0.13);
  } else if (charKey === 'rogue') {
    g.fillStyle = '#34333a'; circle(g, x - ux * r * 0.12, y - uy * r * 0.12, r * 0.72); g.fill();
    eyes(g, x, y, r, face, '#e8dfc4', 0.13);
  } else {
    g.fillStyle = '#463f63'; circle(g, x, y, r * 0.8); g.fill();
    g.fillStyle = '#5a5080'; circle(g, x - ux * r * 0.1, y - uy * r * 0.1, r * 0.48); g.fill();
    g.fillStyle = '#d8c27a'; circle(g, x - ux * r * 0.14, y - uy * r * 0.14, r * 0.16); g.fill();
    eyes(g, x + ux * r * 0.15, y + uy * r * 0.15, r, face, '#1b1b1f', 0.12);
  }
}

function drawBow(p) {
  // Bow held toward the facing direction; string pulls back right after a shot
  const a = p.face, ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
  const cx = p.x + ux * (p.r + 6), cy = p.y + uy * (p.r + 6);
  const R = 24, pull = p.swing > 0 ? 3 : 9;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#7a5a3a'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(cx - ux * 10, cy - uy * 10, R, a - 1.05, a + 1.05); ctx.stroke();
  const ex1 = cx - ux * 10 + Math.cos(a - 1.05) * R, ey1 = cy - uy * 10 + Math.sin(a - 1.05) * R;
  const ex2 = cx - ux * 10 + Math.cos(a + 1.05) * R, ey2 = cy - uy * 10 + Math.sin(a + 1.05) * R;
  ctx.strokeStyle = '#e8e2d0'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(ex1, ey1); ctx.lineTo(cx - ux * pull, cy - uy * pull); ctx.lineTo(ex2, ey2); ctx.stroke();
  if (p.atkCd <= 0) { // nocked arrow when ready
    ctx.strokeStyle = '#c9b48a'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(cx - ux * pull, cy - uy * pull); ctx.lineTo(cx + ux * 20, cy + uy * 20); ctx.stroke();
    ctx.fillStyle = '#dde1e5'; circle(ctx, cx + ux * 21, cy + uy * 21, 3); ctx.fill();
  }
  void px; void py;
}

function drawWeapon(p) {
  const w = WEAPONS[p.weapon];
  if (w.ranged) { drawBow(p); return; }
  if (p.weapon === 'hammer' && p.hammerOut) return; // it's in the air
  if (p.stab > 0) {
    const ux = Math.cos(p.stabA), uy = Math.sin(p.stabA), k = 1 - p.stab / 0.2;
    const len = w.range * (0.9 + 0.8 * Math.sin(Math.min(1, k * 1.6) * Math.PI / 2));
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#2b2e33'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(p.x + ux * p.r, p.y + uy * p.r); ctx.lineTo(p.x + ux * len, p.y + uy * len); ctx.stroke();
    ctx.strokeStyle = p.weapon === 'axe' ? '#cfd3d8' : '#eef0f2'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(p.x + ux * p.r, p.y + uy * p.r); ctx.lineTo(p.x + ux * len, p.y + uy * len); ctx.stroke();
    return;
  }
  const half = (w.arc * Math.PI) / 360;
  let a;
  if (p.swing > 0) {
    const k = 1 - p.swing / p.swingDur;
    a = p.swingA - half + 2 * half * k;
    // slash trail
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.beginPath(); ctx.moveTo(p.x, p.y);
    ctx.arc(p.x, p.y, w.range, p.swingA - half, a); ctx.closePath(); ctx.fill();
  } else {
    a = p.face + 0.9;
  }
  const len = Math.min(w.range, 100) * (p.swing > 0 ? 0.9 : 0.7);
  const ux = Math.cos(a), uy = Math.sin(a);
  const hx = p.x + ux * p.r * 0.7, hy = p.y + uy * p.r * 0.7;
  const tx = p.x + ux * len, ty = p.y + uy * len;
  ctx.lineCap = 'round';
  // handle
  ctx.strokeStyle = '#6b4f33'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + ux * 12, hy + uy * 12); ctx.stroke();
  const bx = hx + ux * 12, by = hy + uy * 12;
  if (p.weapon === 'spear') {
    ctx.strokeStyle = '#7a5a3a'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.fillStyle = '#d6dade';
    ctx.beginPath(); ctx.moveTo(tx + ux * 14, ty + uy * 14); ctx.lineTo(tx - uy * 6, ty + ux * 6); ctx.lineTo(tx + uy * 6, ty - ux * 6); ctx.closePath(); ctx.fill();
  } else if (p.weapon === 'axe' || p.weapon === 'hammer') {
    ctx.strokeStyle = '#7a5a3a'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.fillStyle = p.weapon === 'axe' ? '#cfd3d8' : '#8a8f97';
    ctx.save(); ctx.translate(tx, ty); ctx.rotate(a);
    if (p.weapon === 'axe') { ctx.beginPath(); ctx.moveTo(-6, 0); ctx.quadraticCurveTo(4, 20, 14, 16); ctx.lineTo(6, 0); ctx.closePath(); ctx.fill(); }
    else { ctx.fillRect(-9, -13, 18, 26); ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 2; ctx.strokeRect(-9, -13, 18, 26); }
    ctx.restore();
  } else {
    // sword / daggers
    ctx.strokeStyle = '#2b2e33'; ctx.lineWidth = p.weapon === 'daggers' ? 6 : 8;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = '#dde1e5'; ctx.lineWidth = p.weapon === 'daggers' ? 3.5 : 5;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(bx - uy * 7, by + ux * 7); ctx.lineTo(bx + uy * 7, by - ux * 7); ctx.stroke();
    if (p.weapon === 'daggers' && p.swing <= 0) {
      const a2 = p.face - 0.9, u2x = Math.cos(a2), u2y = Math.sin(a2);
      const sx = p.x + u2x * p.r * 0.7, sy = p.y + u2y * p.r * 0.7;
      ctx.strokeStyle = '#dde1e5'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + u2x * 26, sy + u2y * 26); ctx.stroke();
    }
  }
}

// Small meter under the hero: fills as the attack recovers, gold when ready
function drawAttackMeter(p) {
  const w = WEAPONS[p.weapon], max = w.rate * CHARACTERS[p.char].rateMul;
  const k = max > 0 ? 1 - p.atkCd / max : 1;
  const bw = 46, bh = 7, x = p.x - bw / 2, y = p.y + p.r + 12;
  ctx.fillStyle = 'rgba(15,15,18,0.75)';
  ctx.fillRect(x - 2, y - 2, bw + 4, bh + 4);
  ctx.fillStyle = k >= 1 ? '#e2c27e' : '#9aa1ab';
  ctx.fillRect(x, y, bw * clamp(k, 0, 1), bh);
  if (weaponLevel(p) >= WEAPON_MAX_LVL) {
    // pips count up to the next power attack; all lit = the next attack is the power
    const n = p.atkCount % POWER_EVERY, next = n === POWER_EVERY - 1;
    const pw = 7, gap = 3, total = (POWER_EVERY - 1) * pw + (POWER_EVERY - 2) * gap;
    for (let i = 0; i < POWER_EVERY - 1; i++) {
      const px = p.x - total / 2 + i * (pw + gap), py = y + bh + 5;
      ctx.fillStyle = 'rgba(15,15,18,0.75)'; ctx.fillRect(px - 1, py - 1, pw + 2, pw + 2);
      ctx.fillStyle = i < n ? (next ? `rgba(240,215,140,${0.7 + 0.3 * Math.sin(clock * 12)})` : '#e2c27e') : '#4a4f58';
      ctx.fillRect(px, py, pw, pw);
    }
  }
}

function drawPlayer() {
  const p = G.p;
  if (G.dead) return;
  const bob = p.moving ? Math.sin(p.walkT) * 1.5 : 0;
  shadowAt(p.x, p.y, p.r);
  if (p.spin > 0) {
    const w = WEAPONS[p.weapon];
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate((1 - p.spin / 0.35) * TAU * 1.5);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 130, 0, Math.PI * 0.8); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#dde1e5'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(p.r, 0); ctx.lineTo(Math.min(w.range, 100), 0); ctx.stroke();
    ctx.restore();
  } else {
    drawWeapon(p);
  }
  drawAttackMeter(p);
  const blink = p.hurtFlash > 0 && Math.floor(p.hurtFlash * 30) % 2 === 0;
  drawHero(ctx, p.x, p.y + bob, p.r, p.color, p.char, p.face, blink);
  if (p.shield > 0) {
    ctx.fillStyle = 'rgba(200,215,235,0.16)'; circle(ctx, p.x, p.y, p.r + 12); ctx.fill();
    ctx.strokeStyle = `rgba(210,225,245,${0.5 + 0.4 * Math.sin(clock * 10)})`; ctx.lineWidth = 3; ctx.stroke();
  } else if (p.invuln > 0 && !p.dash && Math.floor(clock * 20) % 2 === 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; circle(ctx, p.x, p.y, p.r + 4); ctx.stroke();
  }
}

function drawEnemy(e) {
  shadowAt(e.x, e.y, e.r);
  const p = G.p;
  const face = Math.atan2(p.y - e.y, p.x - e.x);
  const col = e.flash > 0 ? '#ffffff' : e.color;
  const g = ctx;
  if (e.type === 'slime') {
    const s = Math.sin(clock * 6 + e.wob) * 0.08;
    g.fillStyle = col; g.beginPath(); g.ellipse(e.x, e.y, e.r * (1 + s), e.r * (1 - s), 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2.5; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.ellipse(e.x - e.r * 0.35, e.y - e.r * 0.4, e.r * 0.3, e.r * 0.18, -0.5, 0, TAU); g.fill();
    eyes(g, e.x, e.y, e.r, face);
  } else if (e.type === 'bat') {
    const f = Math.abs(Math.sin(clock * 14 + e.wob));
    g.fillStyle = shade(e.color, -0.25);
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(e.x, e.y);
      g.lineTo(e.x + s * e.r * (1.2 + 1.2 * f), e.y - e.r * 0.8);
      g.lineTo(e.x + s * e.r * (1.0 + 0.9 * f), e.y + e.r * 0.4);
      g.closePath(); g.fill();
    }
    g.fillStyle = col; circle(g, e.x, e.y, e.r); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2; g.stroke();
    eyes(g, e.x, e.y, e.r, face, '#e9d38a', 0.17);
  } else if (e.type === 'boss') {
    drawBoss(e, face, col);
  } else {
    g.fillStyle = col; circle(g, e.x, e.y, e.r); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2.5; g.stroke();
    if (e.type === 'skeleton') {
      eyes(g, e.x, e.y, e.r, face, '#2a2622', 0.2);
    } else if (e.type === 'archer') {
      g.fillStyle = shade(e.color, -0.3); circle(g, e.x - Math.cos(face) * e.r * 0.15, e.y - Math.sin(face) * e.r * 0.15, e.r * 0.65); g.fill();
      eyes(g, e.x, e.y, e.r, face, '#e6dcc0', 0.13);
      g.strokeStyle = '#6b4f33'; g.lineWidth = 3;
      g.beginPath(); g.arc(e.x + Math.cos(face) * e.r * 0.6, e.y + Math.sin(face) * e.r * 0.6, e.r * 0.9, face - 1.1, face + 1.1); g.stroke();
    } else if (e.type === 'healer') {
      g.fillStyle = '#f2f4f2';
      g.fillRect(e.x - e.r * 0.15, e.y - e.r * 0.55, e.r * 0.3, e.r * 1.1);
      g.fillRect(e.x - e.r * 0.55, e.y - e.r * 0.15, e.r * 1.1, e.r * 0.3);
    } else if (e.type === 'brute') {
      g.fillStyle = '#d8d0bc';
      const ux = Math.cos(face), uy = Math.sin(face), px = -uy, py = ux;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(e.x + ux * e.r * 0.3 + px * e.r * 0.6 * s, e.y + uy * e.r * 0.3 + py * e.r * 0.6 * s);
        g.lineTo(e.x + ux * e.r * 0.9 + px * e.r * 1.05 * s, e.y + uy * e.r * 0.9 + py * e.r * 1.05 * s);
        g.lineTo(e.x + ux * e.r * 0.1 + px * e.r * 0.9 * s, e.y + uy * e.r * 0.1 + py * e.r * 0.9 * s);
        g.closePath(); g.fill();
      }
      eyes(g, e.x, e.y, e.r, face, '#2a1a14', 0.13);
    }
  }
  if (e.freeze > 0) { g.fillStyle = 'rgba(170,210,240,0.55)'; circle(g, e.x, e.y, e.r + 2); g.fill(); }
  if (e.chill > 0 && !(e.freeze > 0)) { g.strokeStyle = 'rgba(160,210,245,0.85)'; g.lineWidth = 3; circle(g, e.x, e.y, e.r + 3); g.stroke(); }
  if (e.burn > 0) {
    for (let i = 0; i < 3; i++) {
      const a = clock * 3 + i * 2.1 + e.wob;
      const fx = e.x + Math.cos(a) * e.r * 0.6, fy = e.y - e.r * 0.3 + Math.sin(a * 1.7) * e.r * 0.3;
      const h = 9 + 5 * Math.abs(Math.sin(clock * 12 + i));
      g.fillStyle = i % 2 ? 'rgba(240,160,70,0.85)' : 'rgba(230,100,50,0.8)';
      g.beginPath(); g.moveTo(fx - 5, fy); g.quadraticCurveTo(fx, fy - h * 1.4, fx + 5, fy); g.closePath(); g.fill();
    }
  }
  if (e.stun > 0) {
    g.fillStyle = '#efe3a0';
    for (let i = 0; i < 3; i++) {
      const a = clock * 5 + (i * TAU) / 3;
      circle(g, e.x + Math.cos(a) * e.r * 0.7, e.y - e.r - 6 + Math.sin(a) * 4, 3.5); g.fill();
    }
  }
  if (!e.boss && e.hp < e.maxHp) {
    const w = Math.max(28, e.r * 2), x = e.x - w / 2, y = e.y - e.r - 12;
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x - 1, y - 1, w + 2, 7);
    g.fillStyle = '#c75a55'; g.fillRect(x, y, w * Math.max(0, e.hp / e.maxHp), 5);
  }
}

function drawBoss(b, face, col) {
  const g = ctx;
  if (b.windup > 0 || b.lock > 0) {
    const k = 0.5 + 0.5 * Math.sin(clock * 25);
    g.strokeStyle = `rgba(230,100,80,${0.4 + 0.5 * k})`; g.lineWidth = 5;
    circle(g, b.x, b.y, b.r + 10 + k * 6); g.stroke();
  }
  // crown spikes
  g.fillStyle = shade(b.color, -0.3);
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + clock * 0.4;
    g.beginPath();
    g.moveTo(b.x + Math.cos(a - 0.22) * b.r * 0.92, b.y + Math.sin(a - 0.22) * b.r * 0.92);
    g.lineTo(b.x + Math.cos(a) * b.r * 1.28, b.y + Math.sin(a) * b.r * 1.28);
    g.lineTo(b.x + Math.cos(a + 0.22) * b.r * 0.92, b.y + Math.sin(a + 0.22) * b.r * 0.92);
    g.closePath(); g.fill();
  }
  g.fillStyle = col; circle(g, b.x, b.y, b.r); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 4; g.stroke();
  g.fillStyle = shade(b.color, 0.12); circle(g, b.x, b.y, b.r * 0.62); g.fill();
  g.fillStyle = '#c9a86a'; circle(g, b.x - Math.cos(face) * b.r * 0.2, b.y - Math.sin(face) * b.r * 0.2, b.r * 0.22); g.fill();
  eyes(g, b.x, b.y, b.r, face, '#f4e3a8', 0.13);
}

function drawTele(t) {
  const k = t.t / t.dur;
  if (t.type === 'circle') {
    ctx.fillStyle = 'rgba(200,60,50,0.16)'; circle(ctx, t.x, t.y, t.r); ctx.fill();
    ctx.fillStyle = 'rgba(205,70,55,0.34)'; circle(ctx, t.x, t.y, t.r * k); ctx.fill();
    ctx.strokeStyle = 'rgba(235,95,80,0.85)'; ctx.lineWidth = 3; circle(ctx, t.x, t.y, t.r); ctx.stroke();
  } else {
    ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(t.a);
    ctx.fillStyle = 'rgba(200,60,50,0.16)'; ctx.fillRect(0, -t.w / 2, t.len, t.w);
    ctx.fillStyle = 'rgba(205,70,55,0.34)'; ctx.fillRect(0, -t.w / 2, t.len * k, t.w);
    ctx.strokeStyle = 'rgba(235,95,80,0.85)'; ctx.lineWidth = 3; ctx.strokeRect(0, -t.w / 2, t.len, t.w);
    ctx.restore();
  }
}

function drawSpawn(s) {
  const k = 1 - s.t / s.max;
  const r = s.r * (0.6 + 0.8 * k) * (s.boss ? 1.3 : 1);
  ctx.fillStyle = `rgba(45,30,60,${0.25 + 0.35 * k})`; circle(ctx, s.x, s.y, r); ctx.fill();
  ctx.strokeStyle = `rgba(150,120,190,${0.4 + 0.5 * k})`; ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    const a = clock * 4 + (i * TAU) / 3;
    ctx.beginPath(); ctx.arc(s.x, s.y, r * 0.75, a, a + 1.2); ctx.stroke();
  }
}

function drawProj(pr) {
  if (pr.kind === 'arrow') {
    const a = Math.atan2(pr.vy, pr.vx);
    ctx.strokeStyle = '#e8dcb5'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(pr.x - Math.cos(a) * 14, pr.y - Math.sin(a) * 14); ctx.lineTo(pr.x + Math.cos(a) * 6, pr.y + Math.sin(a) * 6); ctx.stroke();
    ctx.fillStyle = '#c75a55'; circle(ctx, pr.x + Math.cos(a) * 6, pr.y + Math.sin(a) * 6, 4); ctx.fill();
  } else if (pr.kind === 'stormhammer') {
    const fade = pr.life < 1 ? pr.life : 1; // fades out in its last second
    ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(170,200,255,0.18)'; circle(ctx, pr.x, pr.y, 38); ctx.fill();
    ctx.strokeStyle = `rgba(210,225,255,${0.5 + 0.4 * Math.sin(clock * 20)})`; ctx.lineWidth = 3; circle(ctx, pr.x, pr.y, 30); ctx.stroke();
    ctx.save(); ctx.translate(pr.x, pr.y); ctx.rotate(pr.spin);
    ctx.strokeStyle = '#9fb3d6'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(10, 0); ctx.stroke();
    ctx.fillStyle = '#dfe8ff'; ctx.fillRect(8, -15, 20, 30);
    ctx.strokeStyle = '#6f86b8'; ctx.lineWidth = 2; ctx.strokeRect(8, -15, 20, 30);
    ctx.strokeStyle = '#f2d36b'; ctx.lineWidth = 2.5; // lightning mark on the head
    ctx.beginPath(); ctx.moveTo(20, -10); ctx.lineTo(14, 0); ctx.lineTo(20, 0); ctx.lineTo(14, 10); ctx.stroke();
    ctx.restore();
    if (Math.random() < 0.5) { // crackle
      const a = rand(0, TAU), r1 = 26, r2 = 44;
      ctx.strokeStyle = 'rgba(240,235,180,0.85)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pr.x + Math.cos(a) * r1, pr.y + Math.sin(a) * r1);
      ctx.lineTo(pr.x + Math.cos(a + 0.2) * (r1 + r2) / 2, pr.y + Math.sin(a + 0.2) * (r1 + r2) / 2);
      ctx.lineTo(pr.x + Math.cos(a - 0.1) * r2, pr.y + Math.sin(a - 0.1) * r2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (pr.kind === 'hammer') {
    ctx.save(); ctx.translate(pr.x, pr.y); ctx.rotate(pr.spin);
    ctx.strokeStyle = '#7a5a3a'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(10, 0); ctx.stroke();
    ctx.fillStyle = '#8a8f97'; ctx.fillRect(8, -12, 16, 24);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 2; ctx.strokeRect(8, -12, 16, 24);
    ctx.restore();
    ctx.strokeStyle = 'rgba(240,215,140,0.45)'; ctx.lineWidth = 3; circle(ctx, pr.x, pr.y, 26); ctx.stroke();
  } else if (pr.kind === 'parrow') {
    if (pr.power) { ctx.fillStyle = 'rgba(240,215,140,0.35)'; circle(ctx, pr.x, pr.y, 12); ctx.fill(); }
    const a = Math.atan2(pr.vy, pr.vx), ux = Math.cos(a), uy = Math.sin(a);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#d8c79c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(pr.x - ux * 22, pr.y - uy * 22); ctx.lineTo(pr.x + ux * 4, pr.y + uy * 4); ctx.stroke();
    ctx.fillStyle = '#e4e7ea';
    ctx.beginPath(); ctx.moveTo(pr.x + ux * 10, pr.y + uy * 10); ctx.lineTo(pr.x - uy * 4, pr.y + ux * 4); ctx.lineTo(pr.x + uy * 4, pr.y - ux * 4); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#a7c4a0'; ctx.lineWidth = 3; // fletching
    ctx.beginPath(); ctx.moveTo(pr.x - ux * 22 - uy * 4, pr.y - uy * 22 + ux * 4); ctx.lineTo(pr.x - ux * 16, pr.y - uy * 16); ctx.lineTo(pr.x - ux * 22 + uy * 4, pr.y - uy * 22 - ux * 4); ctx.stroke();
  } else if (pr.kind === 'javelin' || pr.kind === 'knife') {
    const a = Math.atan2(pr.vy, pr.vx), L = pr.kind === 'javelin' ? 38 : 14;
    ctx.strokeStyle = pr.kind === 'javelin' ? '#8a6a45' : '#dde1e5'; ctx.lineWidth = pr.kind === 'javelin' ? 5 : 4;
    ctx.beginPath(); ctx.moveTo(pr.x - Math.cos(a) * L, pr.y - Math.sin(a) * L); ctx.lineTo(pr.x + Math.cos(a) * 8, pr.y + Math.sin(a) * 8); ctx.stroke();
    if (pr.kind === 'javelin') { ctx.fillStyle = '#e4e7ea'; circle(ctx, pr.x + Math.cos(a) * 9, pr.y + Math.sin(a) * 9, 5); ctx.fill(); }
  } else {
    ctx.fillStyle = pr.color; circle(ctx, pr.x, pr.y, pr.r); ctx.fill();
    ctx.strokeStyle = 'rgba(40,20,20,0.7)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; circle(ctx, pr.x - pr.r * 0.3, pr.y - pr.r * 0.3, pr.r * 0.3); ctx.fill();
  }
}

function drawFx(f) {
  const k = f.t / f.life;
  if (f.kind === 'ring') {
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = f.color; ctx.lineWidth = f.w;
    circle(ctx, f.x, f.y, lerp(f.r0, f.r1, k)); ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (f.kind === 'part') {
    ctx.globalAlpha = 1 - k; ctx.fillStyle = f.color;
    circle(ctx, f.x, f.y, f.size * (1 - k * 0.5)); ctx.fill(); ctx.globalAlpha = 1;
  } else if (f.kind === 'ghost') {
    ctx.globalAlpha = 0.35 * (1 - k); ctx.fillStyle = G.p.color;
    circle(ctx, f.x, f.y, G.p.r); ctx.fill(); ctx.globalAlpha = 1;
  } else if (f.kind === 'stab') {
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = 'rgba(255,245,215,0.9)'; ctx.lineWidth = 14 * (1 - k) + 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x + Math.cos(f.a) * f.len, f.y + Math.sin(f.a) * f.len); ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (f.kind === 'zap') {
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = '#efe7a0'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(f.x, f.y);
    for (let i = 1; i < 5; i++) {
      const t = i / 5;
      ctx.lineTo(lerp(f.x, f.x2, t) + Math.sin(f.seed * 40 + i * 3) * 10, lerp(f.y, f.y2, t) + Math.cos(f.seed * 40 + i * 3) * 10);
    }
    ctx.lineTo(f.x2, f.y2); ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (f.kind === 'bolt') {
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = '#f1eec0'; ctx.lineWidth = 4;
    ctx.beginPath(); let x = f.x, y = f.y - 260; ctx.moveTo(x, y);
    for (let i = 1; i <= 6; i++) { x = f.x + Math.sin(f.seed * 50 + i * 2.3) * 18; y = f.y - 260 + (260 * i) / 6; ctx.lineTo(x, y); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(241,238,192,0.5)'; circle(ctx, f.x, f.y, 26 * (1 - k)); ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function drawTexts(cx, cy, ox, oy) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const t of G.texts) {
    const k = t.t / t.life;
    const sx = (t.x - cx) * scale + ox, sy = (t.y - cy) * scale + oy - k * 42;
    const pop = k < 0.12 ? 1 + (0.12 - k) * 3 : 1;
    ctx.font = `900 ${Math.round(t.size * pop)}px system-ui, -apple-system, sans-serif`;
    ctx.globalAlpha = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(15,12,12,0.9)';
    ctx.strokeText(t.txt, sx, sy);
    ctx.fillStyle = t.color; ctx.fillText(t.txt, sx, sy);
  }
  ctx.globalAlpha = 1;
}

let menuT = 0;
function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const n = G ? G.floor : 1;
  let cx, cy, ox = viewCX, oy = viewCY;
  if (G) { cx = G.cam.x; cy = G.cam.y; }
  else {
    cx = ROOM.w / 2 + Math.cos(menuT * 0.12) * 340;
    cy = ROOM.h / 2 + Math.sin(menuT * 0.09) * 340;
    oy = H / 2;
  }
  drawSky(n, cx, cy);
  let sx = 0, sy = 0;
  if (G && G.shake > 0 && !reduceMotion) { sx = rand(-1, 1) * G.shake; sy = rand(-1, 1) * G.shake; }
  ctx.save();
  ctx.translate(ox + sx, oy + sy);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);
  drawRoom(n);
  if (G) {
    for (const t of G.tele) drawTele(t);
    for (const s of G.spawns) drawSpawn(s);
    const sorted = G.enemies.filter((e) => !e.dead).sort((a, b) => a.y - b.y);
    for (const e of sorted) drawEnemy(e);
    drawPlayer();
    for (const pr of G.projs) drawProj(pr);
    for (const f of G.fx) drawFx(f);
  }
  ctx.restore();
  if (G) {
    drawTexts(cx, cy, ox + sx, oy + sy);
    const p = G.p;
    const low = p.hp > 0 && p.hp <= 25;
    if (p.hurtFlash > 0 || low) {
      const a = Math.max(p.hurtFlash * 1.2, low ? 0.18 + 0.1 * Math.sin(clock * 5) : 0);
      const gr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      gr.addColorStop(0, 'rgba(160,20,20,0)'); gr.addColorStop(1, `rgba(160,20,20,${clamp(a, 0, 0.55)})`);
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    }
  }
}

// ===================== HUD =====================
const hpFill = $('#hpFill'), hpText = $('#hpText'), regenFill = $('#regenFill'), floorInfo = $('#floorInfo');
const bossBarsEl = $('#bossBars');
const btnA1 = $('#btnAbility1'), btnA2 = $('#btnAbility2'), btnAtk = $('#btnAttack');
const hudCache = {};
function setIf(key, val, fn) { if (hudCache[key] !== val) { hudCache[key] = val; fn(val); } }

function rebuildBossBars() {
  bossBarsEl.innerHTML = '';
  if (!G) return;
  for (const b of G.bosses) {
    const el = document.createElement('div');
    el.className = 'bossbar';
    el.innerHTML = `<div class="name"></div><div class="bar"><div class="fill"></div></div>`;
    el.querySelector('.name').textContent = b.name;
    b._bar = el.querySelector('.fill');
    bossBarsEl.appendChild(el);
  }
}

function updateAbilityButton(btn, cd, max, label) {
  const p = cd > 0 ? cd / max : 0;
  btn.style.setProperty('--p', p.toFixed(3));
  const num = cd > 0 ? String(Math.ceil(cd)) : '';
  if (btn._num !== num) { btn._num = num; btn.querySelector('.cd').textContent = num; }
  if (btn._lbl !== label) { btn._lbl = label; const l = btn.querySelector('.lbl'); l.textContent = label; l.classList.toggle('long', label.length > 5); }
  btn.classList.toggle('ready', cd <= 0);
  btn.classList.toggle('cooling', cd > 0);
}

function updateHud() {
  if (!G) return;
  const p = G.p;
  const hp = Math.ceil(p.hp);
  setIf('hp', hp + '/' + p.maxHp, () => { hpFill.style.width = (hp / p.maxHp) * 100 + '%'; hpText.textContent = `${hp} / ${p.maxHp}`; });
  const rg = Math.round((G.regenT / REGEN_EVERY) * 100);
  setIf('rg', rg, () => { regenFill.style.width = rg + '%'; });
  let info = `Floor ${G.floor} / ${MAX_FLOOR}`;
  if (G.phase === 'waves' || G.phase === 'intro') info += ` · Wave ${Math.max(1, G.wave)}/${G.waves}`;
  else if (G.phase === 'boss') info += ' · Boss';
  else if (G.phase === 'cleared' || G.phase === 'done') info += ' · Cleared';
  setIf('info', info, (v) => { floorInfo.textContent = v; });
  for (const b of G.bosses) if (b._bar) b._bar.style.width = Math.max(0, (b.hp / b.maxHp) * 100) + '%';
  const ch = CHARACTERS[p.char], w = WEAPONS[p.weapon];
  setIf('ranged', !!w.ranged, (v) => document.body.classList.toggle('ranged', v));
  updateAbilityButton(btnA1, p.cd1, ch.ability.cd, ch.ability.label);
  updateAbilityButton(btnA2, p.cd2, w.special.cd, w.special.label);
  btnA1.setAttribute('aria-label', `${ch.ability.name} (crawler ability)`);
  btnA2.setAttribute('aria-label', `${w.special.name} (weapon ability)`);
}

// ===================== Banner =====================
const bannerEl = $('#banner'), bTitle = $('#bannerTitle'), bSub = $('#bannerSub');
let bannerTimer = null;
function banner(t, s) {
  bTitle.textContent = t; bSub.textContent = s || '';
  bannerEl.classList.remove('show'); void bannerEl.offsetWidth; bannerEl.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => bannerEl.classList.remove('show'), 1700);
}
function hideBanner() { clearTimeout(bannerTimer); bannerEl.classList.remove('show'); }

// ===================== Screens =====================
const screens = ['menu', 'customize', 'notes', 'pause', 'clear', 'perks', 'over', 'win'];
function setState(s) {
  state = s;
  for (const id of screens) $('#' + id).classList.toggle('show', id === s || (s === 'paused' && id === 'pause'));
  if (s === 'paused') $('#perkList').textContent = perkSummary();
  const inGame = s === 'playing' || s === 'paused' || s === 'clear' || s === 'perks';
  $('#hud').classList.toggle('hidden', !inGame);
  $('#controls').classList.toggle('hidden', s !== 'playing');
  if (s !== 'playing') releaseInputs();
  if (s === 'menu' || s === 'customize' || s === 'clear' || s === 'perks') hideBanner();
}

function goMenu() {
  G = null; buildFloor(1); rebuildBossBars(); updateMenuBest();
  setState('menu');
}

function fmtTime(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; }

function showOver() {
  $('#overSub').textContent = `You fell on Floor ${G.floor} of ${MAX_FLOOR}.`;
  $('#overStats').textContent = `Enemies defeated: ${G.kills} · Time: ${fmtTime(G.time)}`;
  setState('over');
}
function showWin() {
  $('#winStats').textContent = `Enemies defeated: ${G.kills} · Time: ${fmtTime(G.time)} · Health left: ${Math.ceil(G.p.hp)}`;
  setState('win');
}

function weaponRows(w, other) {
  const rows = [
    ['Damage', w.dmg, other && other.dmg, (v) => v],
    ['Speed', 1 / w.rate, other && 1 / other.rate, (v) => v.toFixed(1) + '/s'],
    ['Reach', w.range, other && other.range, (v) => v],
  ];
  return rows.map(([label, v, o, fmt]) => {
    let cls = '';
    if (o !== undefined && o !== null) cls = v > o + 0.01 ? 'up' : v < o - 0.01 ? 'down' : '';
    return `<div class="row"><span>${label}</span><span class="${cls}">${fmt(v)}</span></div>`;
  }).join('');
}

function showClear() {
  const cur = G.p.weapon;
  const opts = Object.keys(WEAPONS).filter((k) => k !== cur);
  G.drop = opts[randi(0, opts.length - 1)];
  const p = G.p, cl = weaponLevel(p, cur), nl = weaponLevel(p, G.drop);
  const eff = (k, l) => ({ ...WEAPONS[k], dmg: Math.round(WEAPONS[k].dmg * weaponMul(l)) });
  const cw = eff(cur, cl), nw = eff(G.drop, nl);
  const lvTag = (l) => (l > 1 ? ` <span class="wlv">Lv ${l}</span>` : '');
  $('#clearTitle').textContent = `Floor ${G.floor} cleared!`;
  $('#clearSub').textContent = `Health: ${Math.ceil(G.p.hp)} / ${G.p.maxHp}`;
  $('#dropText').innerHTML = `The boss dropped a <b>${nw.name}</b>.`;
  $('#compare').innerHTML = `
    <div class="wcard"><div class="tag">Yours</div><div class="wname">${cw.name}${lvTag(cl)}</div>${weaponRows(cw)}
      <div class="spec"><b>${cw.special.name}:</b> ${cw.special.desc}</div></div>
    <div class="wcard new"><div class="tag">New</div><div class="wname">${nw.name}${lvTag(nl)}</div>${weaponRows(nw, cw)}
      <div class="spec"><b>${nw.special.name}:</b> ${nw.special.desc}</div></div>`;
  if (cl > 1 || nl > 1) $('#dropText').innerHTML += ' Weapon levels are kept if you swap back later.';
  $('#takeBtn').textContent = `Take ${nw.name}`;
  $('#keepBtn').textContent = `Keep ${cw.name}`;
  setState('clear');
}

function nextFloor(take) {
  if (!G) return;
  if (take && G.drop) {
    G.p.weapon = G.drop; G.p.atkCount = 0;
    G.p.cd2 = Math.min(G.p.cd2, WEAPONS[G.drop].special.cd);
  }
  G.drop = null;
  showPerks();
}

function showPerks() {
  const p = G.p;
  const pool = Object.keys(PERKS).filter((id) => (p.perks[id] || 0) < PERKS[id].max);
  // Upgrade cards: one for the weapon you hold, plus one for a random other weapon,
  // so upgrading a weapon you don't have yet gives a reason to hope a boss drops it.
  if (weaponLevel(p) < WEAPON_MAX_LVL) pool.push('wup:' + p.weapon);
  const others = Object.keys(WEAPONS).filter((k) => k !== p.weapon && weaponLevel(p, k) < WEAPON_MAX_LVL);
  if (others.length) pool.push('wup:' + others[randi(0, others.length - 1)]);
  const picks = [];
  while (picks.length < 3 && pool.length) picks.push(pool.splice(randi(0, pool.length - 1), 1)[0]);
  G.perkChoices = picks;
  G.perkDouble = {};
  for (const id of picks) {
    const isW = id.startsWith('wup:');
    const lvl = isW ? weaponLevel(p, id.slice(4)) : p.perks[id] || 0;
    const max = isW ? WEAPON_MAX_LVL : PERKS[id].max;
    if (lvl + 2 <= max && (forceRainbow || Math.random() < RAINBOW_CHANCE)) G.perkDouble[id] = true;
  }
  const wrap = $('#perkCards');
  wrap.innerHTML = '';
  picks.forEach((id, i) => {
    const dbl = !!G.perkDouble[id], gain = dbl ? 2 : 1;
    if (id.startsWith('wup:')) { wrap.appendChild(weaponUpCard(p, id.slice(4), i, dbl, gain)); return; }
    const d = PERKS[id], lvl = p.perks[id] || 0;
    const b = document.createElement('button');
    b.className = 'perk-card' + (dbl ? ' rainbow' : '');
    b.style.setProperty('--pc', d.color);
    const lvlText = d.max === 1 ? 'One-time' : `${lvl ? `Level ${lvl}` : 'New'} → ${lvl + gain}`;
    b.innerHTML = `<span class="pk-key">${i + 1}</span>
      ${dbl ? '<div class="pk-rare">Rare</div>' : ''}
      <div class="pk-name"></div>
      <div class="pk-lvl">${lvlText}</div>
      <div class="pk-desc"></div>`;
    b.querySelector('.pk-name').textContent = dbl ? `${d.name} ×2` : d.name;
    b.querySelector('.pk-desc').textContent =
      dbl && id === 'health' ? '+20 max health, and heal 20 now. Upgrades twice!'
      : dbl ? `${d.desc(lvl + 2)} Upgrades twice!` : d.desc(lvl + 1);
    b.addEventListener('click', () => choosePerk(id));
    wrap.appendChild(b);
  });
  setState('perks');
}

function weaponUpCard(p, key, i, dbl, gain) {
  const w = WEAPONS[key], lvl = weaponLevel(p, key), to = lvl + gain, held = key === p.weapon;
  const b = document.createElement('button');
  b.className = 'perk-card weapon-up' + (dbl ? ' rainbow' : '');
  b.style.setProperty('--pc', '#b9c4d0');
  b.innerHTML = `<span class="pk-key">${i + 1}</span>
    ${dbl ? '<div class="pk-rare">Rare</div>' : `<div class="pk-weap">${held ? 'Your weapon' : 'Weapon upgrade'}</div>`}
    <div class="pk-name"></div>
    <div class="pk-lvl">Level ${lvl} → ${to}</div>
    <div class="pk-desc"></div>`;
  b.querySelector('.pk-name').textContent = `${w.name} Upgrade${dbl ? ' ×2' : ''}`;
  const parts = [];
  for (let l = lvl + 1; l <= to; l++) parts.push(weaponUpDesc(w.name, key, l));
  b.querySelector('.pk-desc').textContent = parts.join(' ') + (dbl ? ' Upgrades twice!' : '');
  if (!held) {
    const note = document.createElement('div');
    note.className = 'pk-note';
    note.textContent = `Not your current weapon. The level is saved for when a boss drops the ${w.name}.`;
    b.appendChild(note);
  }
  b.addEventListener('click', () => choosePerk('wup:' + key));
  return b;
}

function choosePerk(id) {
  if (!G || state !== 'perks') return;
  const p = G.p;
  const gain = G.perkDouble && G.perkDouble[id] ? 2 : 1;
  if (id.startsWith('wup:')) {
    const key = id.slice(4);
    p.wlvl[key] = Math.min(WEAPON_MAX_LVL, weaponLevel(p, key) + gain);
    if (key === p.weapon) p.atkCount = 0;
  } else {
    p.perks[id] = Math.min(PERKS[id].max, (p.perks[id] || 0) + gain);
  }
  if (id === 'health') { p.maxHp += 10 * gain; p.hp = Math.min(p.maxHp, p.hp + 10 * gain); }
  G.perkChoices = null; G.perkDouble = null;
  startFloor(G.floor + 1);
  setState('playing');
}

function perkSummary() {
  if (!G) return '';
  const parts = Object.entries(G.p.perks).filter(([, l]) => l > 0)
    .map(([id, l]) => PERKS[id].max === 1 ? PERKS[id].name : `${PERKS[id].name} ${l}`);
  for (const [k, l] of Object.entries(G.p.wlvl)) if (l > 1) parts.push(`${WEAPONS[k].name} Lv ${l}`);
  return parts.length ? 'Power-ups: ' + parts.join(' · ') : 'No power-ups yet';
}

// ===================== Customize screen =====================
function drawPreview(cv, key, size = 76) {
  const d = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = size * d; cv.height = size * d;
  const g = cv.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  g.fillStyle = '#6a6e75'; g.fillRect(0, 0, size, size);
  g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 1;
  const step = size / 4;
  for (let i = 0; i <= size; i += step) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, size); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(size, i); g.stroke(); }
  const c = size / 2, r = size * 0.29;
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(c, c + r * 0.55, r, r * 0.42, 0, 0, TAU); g.fill();
  drawHero(g, c, c, r, settings.color, key, Math.PI / 2);
}

function dots(n) { return '●'.repeat(n) + '○'.repeat(3 - n); }

// Compact picker: small tiles for every class, one details panel for the tapped class.
// Tapping an unlocked class selects it; tapping a locked one only shows its details.
let viewKey = null;
function buildCustomize() {
  if (!viewKey || !CHARACTERS[viewKey]) viewKey = settings.char;
  const tiles = $('#classTiles');
  tiles.innerHTML = '';
  for (const [key, ch] of Object.entries(CHARACTERS)) {
    const open = isUnlocked(key);
    const b = document.createElement('button');
    b.className = 'class-tile' + (settings.char === key ? ' selected' : '') +
      (viewKey === key ? ' viewing' : '') + (open ? '' : ' locked');
    b.setAttribute('aria-pressed', settings.char === key ? 'true' : 'false');
    b.setAttribute('aria-label', open ? ch.name : `${ch.name}, locked until Floor ${ch.unlockFloor}`);
    const cv = document.createElement('canvas');
    b.appendChild(cv);
    const nm = document.createElement('span');
    nm.className = 'ct-name';
    nm.textContent = ch.name;
    b.appendChild(nm);
    if (!open) {
      const lk = document.createElement('span');
      lk.className = 'ct-lock';
      lk.textContent = `Floor ${ch.unlockFloor}`;
      b.appendChild(lk);
    }
    b.addEventListener('click', () => {
      viewKey = key;
      if (isUnlocked(key)) { settings.char = key; saveSettings(); }
      buildCustomize();
    });
    tiles.appendChild(b);
    drawPreview(cv, key, 52);
  }
  const ch = CHARACTERS[viewKey], open = isUnlocked(viewKey);
  const tag = !open ? `<span class="ci-tag lock">Locked · Floor ${ch.unlockFloor}</span>`
    : settings.char === viewKey ? '<span class="ci-tag on">Selected</span>' : '';
  const stats = Object.entries(ch.stats)
    .map(([k, v]) => `<div class="ci-stat"><span>${k}</span><b>${dots(v)}</b></div>`).join('');
  $('#classInfo').innerHTML = `
    <div class="ci-head"><span class="ci-name">${ch.name}</span>${tag}</div>
    <div class="ci-stats">${stats}<div class="ci-stat"><span>Weapon</span><b class="w">${WEAPONS[ch.weapon].name}</b></div></div>
    <div class="ci-ab"><b>${ch.ability.name}</b> (${ch.ability.cd}s): ${ch.ability.desc}</div>`;
  const cl = $('#colorList');
  cl.innerHTML = '';
  COLORS.forEach((c, i) => {
    const sw = document.createElement('button');
    sw.className = 'swatch' + (settings.color === c ? ' selected' : '');
    sw.style.background = c;
    sw.setAttribute('aria-label', `Color ${i + 1}`);
    sw.addEventListener('click', () => { settings.color = c; saveSettings(); buildCustomize(); });
    cl.appendChild(sw);
  });
  updateLeftyButtons();
}

function updateLeftyButtons() {
  const t = settings.lefty ? 'Controls: Left-handed' : 'Controls: Right-handed';
  $('#leftyBtn').textContent = t;
  $('#pauseLeftyBtn').textContent = t;
  document.body.classList.toggle('lefty', !!settings.lefty);
}
function toggleLefty() { settings.lefty = !settings.lefty; saveSettings(); updateLeftyButtons(); }

// ===================== Input =====================
const joyZone = $('#joyZone'), joyBase = $('#joyBase'), joyKnob = $('#joyKnob');
const JOY_R = 56;
let joyId = null, joyCX = 0, joyCY = 0;

function resetJoy() {
  joyId = null; input.jx = 0; input.jy = 0;
  joyKnob.style.transform = '';
  joyBase.style.left = joyBase.style.top = joyBase.style.right = joyBase.style.bottom = '';
  joyBase.classList.remove('active');
}
function moveJoy(e) {
  const dx = e.clientX - joyCX, dy = e.clientY - joyCY;
  const d = Math.hypot(dx, dy);
  const k = d > JOY_R ? JOY_R / d : 1;
  joyKnob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  const mag = Math.min(d, JOY_R) / JOY_R;
  if (mag < 0.12 || d === 0) { input.jx = 0; input.jy = 0; return; }
  input.jx = (dx / d) * mag; input.jy = (dy / d) * mag;
}
joyZone.addEventListener('pointerdown', (e) => {
  if (joyId !== null) return;
  e.preventDefault();
  joyId = e.pointerId;
  try { joyZone.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  const zr = joyZone.getBoundingClientRect();
  // float the stick to wherever the thumb lands (kept fully on screen)
  joyCX = clamp(e.clientX, zr.left + 70, zr.right - 70);
  joyCY = clamp(e.clientY, zr.top + 70, zr.bottom - 70);
  joyBase.style.left = (joyCX - zr.left - 70) + 'px';
  joyBase.style.top = (joyCY - zr.top - 70) + 'px';
  joyBase.style.right = 'auto'; joyBase.style.bottom = 'auto';
  joyBase.classList.add('active');
  moveJoy(e);
});
joyZone.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) { e.preventDefault(); moveJoy(e); } });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  joyZone.addEventListener(t, (e) => { if (e.pointerId === joyId) resetJoy(); });
}

function bindHold(el, down, up) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    el.classList.add('pressed');
    down();
  });
  const rel = () => { el.classList.remove('pressed'); if (up) up(); };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, rel);
}
bindHold(btnAtk, () => { input.attack = true; playerAttack(); }, () => { input.attack = false; });
bindHold(btnA1, () => useAbility(1));
bindHold(btnA2, () => useAbility(2));

function releaseInputs() {
  resetJoy(); input.attack = false; input.keys.clear();
  for (const b of [btnAtk, btnA1, btnA2]) b.classList.remove('pressed');
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (k === 'escape' || k === 'p') {
    if (state === 'playing') setState('paused'); else if (state === 'paused') setState('playing');
    return;
  }
  if (state === 'perks' && G && G.perkChoices && ['1', '2', '3'].includes(k)) {
    const id = G.perkChoices[Number(k) - 1];
    if (id) choosePerk(id);
    return;
  }
  if (state !== 'playing') return;
  if (e.repeat) return;
  input.keys.add(k);
  if (k === 'k' || k === 'q') useAbility(1);
  if (k === 'l' || k === 'e') useAbility(2);
});
window.addEventListener('keyup', (e) => input.keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => { releaseInputs(); if (state === 'playing') setState('paused'); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing') setState('paused'); });
window.addEventListener('contextmenu', (e) => e.preventDefault());
// Block page bounce/zoom while playing, but let every menu panel scroll on small screens
document.addEventListener('touchmove', (e) => {
  const panel = e.target.closest && e.target.closest('.panel');
  if (panel && panel.scrollHeight > panel.clientHeight + 1) return;
  e.preventDefault();
}, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// Buttons
$('#playBtn').addEventListener('click', newRun);
$('#notesBtn').addEventListener('click', showNotes);
$('#notesBack').addEventListener('click', () => setState('menu'));
$('#customizeBtn').addEventListener('click', () => { viewKey = settings.char; buildCustomize(); setState('customize'); });
$('#customizeDone').addEventListener('click', () => setState('menu'));
$('#leftyBtn').addEventListener('click', toggleLefty);
$('#pauseLeftyBtn').addEventListener('click', toggleLefty);
$('#pauseBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); if (state === 'playing') setState('paused'); });
$('#resumeBtn').addEventListener('click', () => { if (G) setState('playing'); });
$('#pauseMenuBtn').addEventListener('click', goMenu);
$('#takeBtn').addEventListener('click', () => nextFloor(true));
$('#keepBtn').addEventListener('click', () => nextFloor(false));
$('#againBtn').addEventListener('click', newRun);
$('#overMenuBtn').addEventListener('click', goMenu);
$('#winAgainBtn').addEventListener('click', newRun);
$('#winMenuBtn').addEventListener('click', goMenu);

// ===================== Main loop =====================
let last = 0;
function frame(ts) {
  const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0;
  last = ts;
  clock += dt;
  if (state === 'playing' && G) update(dt);
  else if (!G) menuT += dt;
  render();
  updateHud();
  requestAnimationFrame(frame);
}
function updateVersionUI() {
  $('#versionLabel').textContent = `Version ${VERSION}`;
  $('#notesBtn .nb-v').textContent = `v${VERSION}`;
  // dot = there are notes this player hasn't opened yet
  $('#notesBtn').classList.toggle('has-new', settings.seenVersion !== VERSION);
}
function showNotes() {
  const esc = (t) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const label = { big: 'Big update', small: 'Small update', launch: 'Launch' };
  $('#notesList').innerHTML = PATCH_NOTES.map((n, i) => `
    <article class="note${i === 0 ? ' latest' : ''}">
      <div class="note-head"><span class="note-v">v${n.v}</span><span class="tag ${n.type}">${label[n.type]}</span>${i === 0 ? '<span class="tag now">Current</span>' : ''}</div>
      <div class="note-title">${esc(n.title)}</div>
      <ul>${n.notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </article>`).join('');
  settings.seenVersion = VERSION; saveSettings(); updateVersionUI();
  setState('notes');
  const p = document.querySelector('#notes .panel'); if (p) p.scrollTop = 0;
}

function updateMenuBest() {
  const el = $('#bestFloor');
  if (el) el.textContent = settings.best > 0 ? `Best: Floor ${settings.best} of ${MAX_FLOOR}` : '';
}
// Show keybind badges on devices with a mouse, or as soon as a key is pressed
const finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
document.body.classList.toggle('kbd', !!finePointer);
window.addEventListener('keydown', () => document.body.classList.add('kbd'));
updateLeftyButtons();
updateMenuBest();
updateVersionUI();
setState('menu');
requestAnimationFrame(frame);

// Small debug/test hook (harmless in production)
window.__dc = { get G() { return G; }, get state() { return state; }, newRun, useAbility, playerAttack, setInput: (x, y, atk) => { input.jx = x; input.jy = y; input.attack = atk; }, step: (dt) => { if (state === 'playing' && G) update(dt); }, nextFloor, choosePerk, PERKS, hitEnemy, set forceRainbow(v) { forceRainbow = v; } };
})();
