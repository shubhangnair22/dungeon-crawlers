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
const REGEN_EVERY = 15, REGEN_AMT = 10, CLEAR_HEAL = 20, MAX_FLOOR = 20;
// Two towers of 10 floors. Floor numbers run 1-20; Tower 2 shows them as its own Floor 1-10.
const TOWER_FLOORS = 10, TWIN_FLOOR = 10, TOWER2_FIRST = 11, POOL_HEAL_SECS = 3;
function towerOf(n) { return n > TOWER_FLOORS ? 2 : 1; }
function localFloor(n) { return n > TOWER_FLOORS ? n - TOWER_FLOORS : n; }
function floorLabel(n) { return towerOf(n) === 2 ? `Tower 2 · Floor ${localFloor(n)}` : `Floor ${n}`; }
function floorLabelLong(n) { return `Tower ${towerOf(n)}, Floor ${localFloor(n)}`; }
// Damage keeps rising in Tower 2 but more gently, so Tower 2 is harder without being instant death
function dmgFloor(f) { return f <= TOWER_FLOORS ? f : TOWER_FLOORS + (f - TOWER_FLOORS) * 0.6; }
const RED = '#ff6a5c', GREEN = '#6ee68a';
// Bosses walk at most 85% of the slowest crawler's speed (Knight, 205), so you can always outrun one.
// (Charges and dashes are attacks and have their own speed.)
const BOSS_SPEED_CAP = 0.85 * 205;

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
  // Tower 2 only: drops from Tower 2 bosses; its upgrade cards appear once you reach Tower 2
  trident: { name: 'Trident', dmg: 36, range: 400, arc: 0,   rate: 0.8,  ranged: true, tower: 2,
    special: { id: 'tsunami', label: 'WAVE', name: 'Tsunami', cd: 18, desc: 'A huge wave bursts out around you. Massive damage up close, weaker as it spreads.' } },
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
  magnet:    { name: 'Coin Magnet',  color: '#e8c25a', max: 3,
    desc: (l) => `Pick up coins from farther away: +${Math.round(MAGNET_BONUS[l] * 100)}% range${l === 3 ? ' (max)' : ''}.` },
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
  trident: 'Every 5th attack throws 3 tridents in a fan.',
};
function weaponAvailable(k) { return !WEAPONS[k].tower || (G && G.floor >= TOWER2_FIRST); }
function weaponLevel(p, key = p.weapon) { return (p.wlvl && p.wlvl[key]) || 1; }
function weaponMul(lvl) { return lvl >= 2 ? WEAPON_LV2_MUL : 1; }
function weaponUpDesc(name, key, toLvl) {
  return toLvl >= 3 ? `${WEAPON_POWERS[key]}` : `+30% damage with the ${name}.`;
}

// Static chain damage: 25% at level 1 rising evenly to 50% at max level (4)
function staticPct(l) { return 0.25 + 0.25 * (Math.min(l, 4) - 1) / 3; }
function chillAmt(l) { return Math.min(0.6, 0.2 + 0.1 * l); }
function perk(id) { return (G && G.p.perks[id]) || 0; }
function strMul() { return (1 + 0.15 * perk('strength')) * (G && G.buffs && G.buffs.rage > 0 ? 1.5 : 1) * (1 + gs().dmgPct); }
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
  // ---- Tower 2: ocean creatures ----
  puffer:   { name: 'Pufferfish', hp: 40, speed: 68,  dmg: 6,  r: 16, color: '#cbb46c', poison: 3 },     // puffs up near you; poisons
  shark:    { name: 'Shark',      hp: 52, speed: 92,  dmg: 13, r: 19, color: '#6f8598' },                 // lunges in a line
  jelly:    { name: 'Jellyfish',  hp: 34, speed: 50,  dmg: 6,  r: 16, color: '#c79ad8' },                 // electric pulse that slows
  crab:     { name: 'Crab',       hp: 105, speed: 58, dmg: 12, r: 21, color: '#c0634a', armor: 0.3 },     // armored, can't be knocked back
  eel:      { name: 'Eel',        hp: 36, speed: 84,  dmg: 8,  r: 14, color: '#6c8f5e', keep: 280 },      // shoots shocking bolts
  squid:    { name: 'Squid',      hp: 44, speed: 72,  dmg: 8,  r: 17, color: '#8a6a9a', keep: 250 },      // ink splats + ink cloud that hides the view
  // mini-bosses (one per chosen floor, see MINI_FLOORS)
  slimeking:  { name: 'Slime Tyrant',      hp: 300, speed: 60, dmg: 14, r: 34, color: '#6f9a5a', mini: true },
  boneknight: { name: 'Bone Knight',       hp: 260, speed: 70, dmg: 16, r: 26, color: '#d6d0bf', mini: true },
  hammerhead: { name: 'Hammerhead',        hp: 200, speed: 88, dmg: 16, r: 26, color: '#5f7890', mini: true },
  hermit:     { name: 'Giant Hermit Crab', hp: 300, speed: 56, dmg: 16, r: 32, color: '#c8704e', mini: true, armor: 0.3 },
  seahorse: { name: 'Seahorse',   hp: 40, speed: 70,  dmg: 5,  r: 15, color: '#e2a868', keep: 210 },      // heals other sea creatures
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
// Tower 2 bosses, one per floor (index = Tower 2 floor 1-10). Later bosses have more attacks and attack faster.
const BOSSES2 = [
  null,
  { name: 'King Crab',          shape: 'crab',   color: '#b85a45', r: 50, attacks: ['charge', 'slam', 'summon'], minion: 'crab' },
  { name: 'Bloatfish',          shape: 'puffer', color: '#c7ae62', r: 48, attacks: ['bubbles', 'poisonspray', 'summon'], minion: 'puffer' },
  { name: 'Razorfin',           shape: 'shark',  color: '#677d90', r: 46, attacks: ['charge2', 'spray', 'bubbles'], minion: 'shark' },
  { name: 'Bloom Queen',        shape: 'jelly',  color: '#b78ad0', r: 48, attacks: ['shockrain', 'ring', 'summon'], minion: 'jelly' },
  { name: 'Inkmaw',             shape: 'squid',  color: '#8a5a7a', r: 50, attacks: ['ink', 'ring', 'rain', 'summon'], minion: 'eel' },
  { name: 'Voltcoil',           shape: 'eel',    color: '#5d8a5a', r: 44, attacks: ['bolts', 'whirlpool', 'charge', 'bolts'], minion: 'eel' },
  { name: 'Hammerhead Warlord', shape: 'hammer', color: '#5c6f86', r: 52, attacks: ['charge2', 'tidal', 'summon', 'spray'], minion: 'shark' },
  { name: 'Abyssal Siren',      shape: 'fish',   color: '#4f8f8a', r: 46, attacks: ['whirlpool', 'bubbles', 'shockrain', 'summon', 'ring'], minion: 'seahorse' },
  { name: 'The Kraken',         shape: 'squid',  color: '#7a4f6e', r: 60, attacks: ['tidal', 'ink', 'whirlpool', 'rain', 'summon'], minion: 'puffer' },
  { name: 'The Leviathan',      shape: 'hydra',    color: '#3f6f7f', r: 62, attacks: ['tidal', 'ring', 'whirlpool', 'charge2', 'poisonspray', 'bubbles', 'bolts'], minion: 'shark', final: true },
];

const TWINS = [
  { name: 'Ember King', color: '#9a5f4a', r: 46, attacks: ['ring', 'rain', 'charge'], minion: 'skeleton' },
  { name: 'Frost King', color: '#5f7896', r: 46, attacks: ['spray', 'slam', 'summon'], minion: 'archer' },
];

// ===================== Version & patch notes =====================
// Numbering: big update -> bump the middle number (2.0.0 -> 2.1.0);
// small update -> bump the last number (2.0.0 -> 2.0.1). The first number only changes when the owner says so.
// One push to GitHub = one update = one new entry here (everything changed since the last push).
// Also change CACHE_VERSION in sw.js to match, so installed copies pick up the new version.
// Add new entries at the TOP; the game shows the first entry's version.
const PATCH_NOTES = [
  { v: '2.7.2', type: 'small', title: 'Gear costs more to promote', notes: [
    'Promoting gear costs more now: Rusty to Iron 60 shards, Iron to Silver 150, Silver to Gold 375, Gold to Ancient 900.',
    'Gear you already promoted keeps its tier.' ] },
  { v: '2.7.1', type: 'small', title: 'Mastery shards, rainbow Ancient', notes: [
    'Creature mastery now pays shards: +10 for Bronze, +25 for Silver and +50 for Gold.',
    'Tiers you had already earned pay out once when you open the game.',
    'Ancient gear now has a rainbow outline instead of brown.',
    'Fixed: some details on the armor icons weren\u2019t centered.' ] },
  { v: '2.7.0', type: 'big', title: 'Gear', notes: [
    'New: Gear! Tap Gear on the main menu. You have 3 slots: Helm, Armor and Charm, with 10 pieces to find.',
    'Every piece climbs 5 tiers: Rusty, Iron, Silver, Gold and Ancient. Iron makes its stat stronger, Silver unlocks a special ability, Gold makes the ability stronger, and Ancient adds a big bonus.',
    'Earn shards by playing: every floor you clear, boss you beat and mini-boss you defeat pays shards, even if you fall. Spend them to promote your gear.',
    'Bosses and chests can drop gear, and mini-bosses always do. Break down pieces you don\u2019t need for more shards.',
    'Everyone gets a starter set: a Rusty Knight\u2019s Helm, Chainmail and Coin Purse.' ] },
  { v: '2.6.0', type: 'big', title: 'Creature mastery', notes: [
    'Every creature in the Creature Index now has 3 mastery tiers: Bronze, Silver and Gold. Defeat it enough times to earn them.',
    'Bronze: +5% damage to that creature. Silver: +10%. Gold: +15%, and it hits you 10% softer.',
    'Kills from before this update count, so you might already have some tiers!',
    'Tap any creature in the Index to see its tiers and how many kills you need.',
    'A message pops up during a run when you reach a new tier.',
    'The floor-4 mini-boss is now called the Slime Tyrant, so it isn\u2019t mixed up with the Slime King boss on floor 1.' ] },
  { v: '2.5.1', type: 'small', title: 'Shop fixes', notes: [
    'The Health Potion now goes in your bag. Drink it with the Item button whenever you need it, and it heals 60.',
    'Full Heal is gone from the Shop, because the Pool of Life heals you right after it anyway.',
    'Fixed: the weapon upgrade in the Shop said "Level 3 \u2192 4" when your weapon was already at the max level.' ] },
  { v: '2.5.0', type: 'big', title: 'Start at Tower 2', notes: [
    'Once you\u2019ve reached Tower 2, you can start new runs there. Use the arrows above Play to switch between Tower 1 and Tower 2.',
    'A Tower 2 start gives you 10 power-up picks (tap Pick the rest for me to let the game choose), then 700 coins to spend in the Shop.',
    'You keep your crawler\u2019s own weapon. Climbing the full tower still gives you more, so it\u2019s worth doing.' ] },
  { v: '2.4.2', type: 'small', title: 'Shiny coins, faster bosses', notes: [
    'Coins on the ground now float gently and sparkle, so they\u2019re easier to spot.',
    'Bosses walk a bit faster, so they\u2019re harder to kite. You can still always outrun them.' ] },
  { v: '2.4.1', type: 'small', title: 'Quality of life', notes: [
    'Coins no longer spin.',
    'The game now pauses by itself whenever the screen is covered or interrupted, including Apple Screen Time limits and Screen Distance.',
    'Picking up lots of coins at once shows one number counting up instead of a pile of +1s.',
    'Fixed: coins grabbed after the last enemy died were lost if you quit on the floor-cleared screen.',
    'Fixed: in portrait, boss health bars covered your coins and boosts.',
    'The switch-item button moved up so it doesn\u2019t sit on the joystick on smaller phones.',
    'The coin and boost labels under your health are a bit smaller, so they take less room.',
    'Chests no longer appear on top of the Pool of Life.' ] },
  { v: '2.4.0', type: 'big', title: 'Coins, chests & the Shop', notes: [
    'Enemies now drop coins. Walk over them to pick them up. After the last enemy on a floor dies, you have 4 seconds to grab what\u2019s left.',
    'Chests appear on some floors. Open one for a heal, Rage (+50% damage), Swiftness (+40% speed) or a pile of coins.',
    'Spike traps on some floors (sea urchins in Tower 2). They hurt enemies too, so lure them in!',
    '4 mini-bosses: the Slime King, the Bone Knight, the Hammerhead and the Giant Hermit Crab. Each one drops coins and a chest, and they\u2019re in the Creature Index.',
    'The Shop: after the Twin Kings, walk around a shop room before Tower 2. Spend your coins on weapons, upgrades, heals and new items.',
    'New items: Bombs, Rage Potion, Shield Charm and Phoenix Feather. Carry up to 3 kinds in your bag and use them with the new Item button (F on a keyboard, R to switch).',
    'New power-up card: Coin Magnet. Pick up coins from farther away, up to +50% at level 3.' ] },
  { v: '2.3.0', type: 'big', title: 'Play offline', notes: [
    'The game now saves a copy on your device after the first visit, so it opens even with no signal.',
    'Install it like an app: on Android and computers, tap Install app on the main menu. On iPhone, tap Share, then Add to Home Screen.',
    'It opens full screen from your home screen, with its own icon.',
    'New versions download in the background and switch over when you are on the main menu, never in the middle of a fight.' ] },
  { v: '2.2.0', type: 'big', title: 'Save & Continue', notes: [
    'Your run now saves automatically at the start of every floor and between floors.',
    'Close the game anytime: the main menu shows Continue to pick up where you left off, with your health, weapon, weapon levels and power-ups.',
    'If you leave in the middle of a floor, that floor starts over when you continue.',
    'Starting a New Run while you have a saved run asks you first. The pause menu now says Save & Quit.' ] },
  { v: '2.1.0', type: 'big', title: 'Squids, Index & the Leviathan', notes: [
    'New Tower 2 creature: the Squid. It shoots ink splats that hurt and smear your view, and squirts ink clouds that darken the screen around you.',
    'New Creature Index on the main menu: every creature and boss you have defeated, with kill counts. Ones you have not defeated yet are blacked out.',
    'The Leviathan now has three heads. Unless it is charging, each head uses a different attack at the same time, and glows in that attack\'s color just before.' ] },
  { v: '2.0.1', type: 'small', title: 'Fixes', notes: [
    'The Pool of Life now heals you over 3 seconds, with a healing animation.',
    'Customize Crawler: tapping a crawler shows its details. Only your chosen crawler says Selected; use the Select button to choose another.' ] },
  { v: '2.0.0', type: 'major', title: 'Tower 2: The Sunken Spire', notes: [
    'The game now has 20 floors. After beating Tower 1, a TOWER 2 screen leads you under the sea.',
    'A Pool of Life at the entrance of Tower 2 restores your health to full.',
    'New ocean world: sand floors, coral, seaweed, bubbles, light from the surface, and darker water the deeper you go.',
    'New sea creatures with their own abilities: Pufferfish (poison), Shark (lunges), Jellyfish (shocks and slows), Crab (armored), Eel (shocking bolts) and Seahorse (heals others).',
    'Ten new bosses, one per floor, ending with the Leviathan, who gets faster when badly hurt. New boss attacks include whirlpools, tidal waves, ink clouds, poison spray and bubbles.',
    'New weapon, the Trident (Tower 2 only): thrown, pierces through enemies. Level 3 throws 3 at once. Special: Tsunami, a wave that hits hardest up close.' ] },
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
const settings = { char: 'knight', color: COLORS[0], lefty: false, best: 0, unlocked: {}, seenVersion: '', kills: {} };
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
  if (saved && typeof saved === 'object') Object.assign(settings, saved);
} catch (e) { /* storage unavailable: use defaults */ }
if (!settings.unlocked || typeof settings.unlocked !== 'object') settings.unlocked = {};
if (!settings.kills || typeof settings.kills !== 'object') settings.kills = {};
settings.best = Number(settings.best) || 0;
settings.startTower = settings.startTower === 2 ? 2 : 1;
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
let ctx = canvas.getContext('2d');
const mainCtx = ctx;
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
function floorTint(n) { return (localFloor(n) - 1) / (TOWER_FLOORS - 1); }
function wallColor(n) { return mix('#4c4f56', '#4a4453', floorTint(n)); }

function buildFloor(n) {
  if (towerOf(n) === 2) { buildOceanFloor(n); return; }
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
  if (towerOf(n) === 2) { drawOceanSky(n, camx, camy); return; }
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
  if (towerOf(n) === 2) { drawReefRoom(n); return; }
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

// ===================== Tower 2: ocean art =====================
// Decorations that move (seaweed, fish) are stored per floor; still decorations are painted once into floorImg.
let oceanDeco = { weeds: [], fish: [] };
const bgBubbles = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), r: rand(2, 6), v: rand(14, 36), w: rand(0, TAU) }));
const bgFish = Array.from({ length: 6 }, () => ({ x: Math.random(), y: rand(0.15, 0.9), s: rand(0.6, 1.3), v: rand(10, 26) * (Math.random() < 0.5 ? -1 : 1) }));

function oceanDepth(n) { return (localFloor(n) - 1) / (TOWER_FLOORS - 1); } // 0 = shallow, 1 = abyss

function drawCoralBranch(g, x, y, len, a, w, col, depth) {
  const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
  g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
  if (depth > 0) {
    drawCoralBranch(g, x2, y2, len * 0.72, a - rand(0.3, 0.7), w * 0.75, col, depth - 1);
    drawCoralBranch(g, x2, y2, len * 0.72, a + rand(0.3, 0.7), w * 0.75, col, depth - 1);
  } else {
    g.fillStyle = shade(col, 0.25); circle(g, x2, y2, w * 0.7); g.fill();
  }
}

function buildOceanFloor(n) {
  const c = document.createElement('canvas');
  c.width = ROOM.w; c.height = ROOM.h;
  const g = c.getContext('2d');
  const t = oceanDepth(n);
  const sand = mix('#cdb98e', '#5d6e78', t);
  const gr = g.createRadialGradient(ROOM.w / 2, ROOM.h / 2, 80, ROOM.w / 2, ROOM.h / 2, ROOM.w * 0.75);
  gr.addColorStop(0, shade(sand, 0.06)); gr.addColorStop(1, shade(sand, -0.18));
  g.fillStyle = gr; g.fillRect(0, 0, ROOM.w, ROOM.h);
  // sunken flagstones of the tower poking through the sand
  for (let i = 0; i < 14; i++) {
    const x = rand(60, ROOM.w - 120), y = rand(60, ROOM.h - 120), w = rand(50, 90), h = rand(40, 70);
    g.fillStyle = `rgba(80,90,95,${0.12 + 0.1 * t})`; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2; g.strokeRect(x, y, w, h);
  }
  // sand grain
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';
    g.fillRect(rand(0, ROOM.w), rand(0, ROOM.h), 2, 2);
  }
  // ripple lines in the sand
  g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 2;
  for (let i = 0; i < 18; i++) {
    const y0 = rand(0, ROOM.h), amp = rand(4, 9), ph = rand(0, TAU);
    g.beginPath();
    for (let x = 0; x <= ROOM.w; x += 20) { const y = y0 + Math.sin(x / 40 + ph) * amp; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); }
    g.stroke();
  }
  // rocks with moss
  for (let i = 0; i < 9; i++) {
    const x = rand(40, ROOM.w - 40), y = rand(40, ROOM.h - 40), r = rand(10, 22);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.ellipse(x + 3, y + r * 0.5, r, r * 0.45, 0, 0, TAU); g.fill();
    g.fillStyle = mix('#7a7f80', '#4a5560', t); g.beginPath(); g.ellipse(x, y, r, r * 0.75, rand(0, 3), 0, TAU); g.fill();
    g.fillStyle = 'rgba(110,150,90,0.55)'; g.beginPath(); g.ellipse(x - r * 0.2, y - r * 0.3, r * 0.6, r * 0.3, 0, 0, TAU); g.fill();
  }
  // shells and starfish
  for (let i = 0; i < 14; i++) {
    const x = rand(30, ROOM.w - 30), y = rand(30, ROOM.h - 30);
    if (Math.random() < 0.5) {
      g.fillStyle = mix('#d98a6a', '#9a6a7a', t); g.save(); g.translate(x, y); g.rotate(rand(0, TAU));
      g.beginPath();
      for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU, rr = k % 2 ? 4 : 11; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      g.closePath(); g.fill(); g.restore();
    } else {
      g.fillStyle = 'rgba(240,225,200,0.8)'; g.beginPath(); g.ellipse(x, y, 7, 5, rand(0, 3), 0, TAU); g.fill();
      g.strokeStyle = 'rgba(150,120,90,0.6)'; g.lineWidth = 1; g.stroke();
    }
  }
  // coral reefs along the walls
  const corals = [mix('#d77a6e', '#8a5a7a', t), mix('#e0a25e', '#7a6a8e', t), mix('#b07ac8', '#5a5a9a', t), mix('#e07fa0', '#7a5070', t)];
  for (let i = 0; i < 26; i++) {
    const side = i % 4;
    const along = rand(40, ROOM.w - 40), inset = rand(14, 46);
    const x = side === 0 ? along : side === 1 ? along : side === 2 ? inset : ROOM.w - inset;
    const y = side === 0 ? inset : side === 1 ? ROOM.h - inset : along;
    const col = corals[randi(0, corals.length - 1)];
    const kind = Math.random();
    if (kind < 0.5) {
      const a = side === 0 ? Math.PI / 2 : side === 1 ? -Math.PI / 2 : side === 2 ? 0 : Math.PI;
      drawCoralBranch(g, x, y, rand(14, 22), a + rand(-0.4, 0.4), 6, col, 2);
    } else if (kind < 0.8) { // brain coral
      g.fillStyle = col; circle(g, x, y, rand(12, 18)); g.fill();
      g.strokeStyle = shade(col, -0.25); g.lineWidth = 1.5;
      for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(x, y, 4 + k * 3.5, rand(0, 3), rand(3, 6)); g.stroke(); }
    } else { // tube coral
      for (let k = 0; k < 4; k++) {
        const tx = x + rand(-12, 12), ty = y + rand(-12, 12);
        g.fillStyle = col; circle(g, tx, ty, 5.5); g.fill();
        g.fillStyle = shade(col, -0.4); circle(g, tx, ty, 2.5); g.fill();
      }
    }
  }
  // soft darkening toward the walls
  const edge = 80;
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
    [0, 0, 0, edge, 0, 0, ROOM.w, edge], [0, ROOM.h, 0, ROOM.h - edge, 0, ROOM.h - edge, ROOM.w, edge],
    [0, 0, edge, 0, 0, 0, edge, ROOM.h], [ROOM.w, 0, ROOM.w - edge, 0, ROOM.w - edge, 0, edge, ROOM.h]]) {
    const eg = g.createLinearGradient(x0, y0, x1, y1);
    eg.addColorStop(0, 'rgba(10,30,45,0.35)'); eg.addColorStop(1, 'rgba(10,30,45,0)');
    g.fillStyle = eg; g.fillRect(rx, ry, rw, rh);
  }
  floorImg = c;
  // swaying seaweed (drawn live) along the walls and in a few clumps
  oceanDeco.weeds = [];
  for (let i = 0; i < 22; i++) {
    const side = i % 4, along = rand(30, ROOM.w - 30);
    const x = side < 2 ? along : side === 2 ? rand(10, 34) : ROOM.w - rand(10, 34);
    const y = side === 0 ? rand(10, 34) : side === 1 ? ROOM.h - rand(10, 34) : along;
    oceanDeco.weeds.push({ x, y, h: rand(34, 62), ph: rand(0, TAU), col: Math.random() < 0.6 ? mix('#4f8a4a', '#2f5f5a', t) : mix('#6a9a3e', '#3f6a4a', t) });
  }
  for (let i = 0; i < 5; i++) {
    const cx = rand(160, ROOM.w - 160), cy = rand(160, ROOM.h - 160);
    for (let k = 0; k < 3; k++) oceanDeco.weeds.push({ x: cx + rand(-14, 14), y: cy + rand(-8, 8), h: rand(26, 44), ph: rand(0, TAU), col: mix('#4f8a4a', '#2f5f5a', t) });
  }
}

function drawOceanSky(n, camx, camy) {
  const t = oceanDepth(n);
  const gr = ctx.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, mix('#2f7f9f', '#10304a', t));
  gr.addColorStop(1, mix('#0f3a55', '#050f1c', t));
  ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  // light shafts from the surface (fade out in the abyss)
  ctx.save();
  ctx.globalAlpha = lerp(0.16, 0.04, t);
  ctx.fillStyle = '#d8f4ff';
  for (let i = 0; i < 5; i++) {
    const x = ((i * 0.23 + 0.05) * W - camx * 0.05 * scale + Math.sin(clock * 0.3 + i) * 30) % (W + 200);
    ctx.beginPath(); ctx.moveTo(x, -10); ctx.lineTo(x + 70, -10); ctx.lineTo(x + 170, H); ctx.lineTo(x + 30, H); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // distant fish silhouettes
  ctx.fillStyle = `rgba(8,25,40,${lerp(0.35, 0.55, t)})`;
  for (const f of bgFish) {
    const span = W + 300;
    let x = (f.x * span + clock * f.v - camx * 0.08 * scale) % span; if (x < 0) x += span; x -= 150;
    const y = f.y * H - camy * 0.05 * scale, s = 16 * f.s * Math.max(scale, 0.8), dir = Math.sign(f.v);
    ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.4, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - dir * s * 0.9, y); ctx.lineTo(x - dir * s * 1.5, y - s * 0.4); ctx.lineTo(x - dir * s * 1.5, y + s * 0.4); ctx.closePath(); ctx.fill();
  }
  // rising bubbles
  ctx.strokeStyle = 'rgba(220,245,255,0.45)'; ctx.lineWidth = 1.5;
  for (const b of bgBubbles) {
    const span = H + 40;
    let y = (b.y * span - clock * b.v) % span; if (y < 0) y += span; y -= 20;
    const x = b.x * W + Math.sin(clock + b.w) * 8;
    circle(ctx, x, y, b.r * Math.max(scale, 0.8)); ctx.stroke();
  }
}

// Tower 2 room: coral-crusted walls, sand floor, seaweed, rippling light
function drawReefRoom(n) {
  const t = oceanDepth(n);
  const wc = mix('#4a6a6e', '#263a48', t);
  const ow = ROOM.w + WALL * 2, oh = ROOM.h + WALL * 2;
  ctx.fillStyle = 'rgba(0,10,20,0.3)'; ctx.fillRect(-WALL + 20, -WALL + 34, ow, oh + 60);
  ctx.fillStyle = shade(wc, -0.35); ctx.fillRect(-WALL, ROOM.h + WALL, ow, 64);
  ctx.fillStyle = 'rgba(120,170,120,0.25)'; // algae on the tower face
  for (let x = -WALL; x < ROOM.w + WALL; x += 34) { ctx.beginPath(); ctx.ellipse(x + 10, ROOM.h + WALL + 8, 14, 7, 0, 0, TAU); ctx.fill(); }
  ctx.fillStyle = wc; ctx.fillRect(-WALL, -WALL, ow, oh);
  // barnacles and coral bumps instead of battlements
  for (let x = -WALL + 10; x < ROOM.w + WALL; x += 46) {
    for (const y of [-WALL + 10, ROOM.h + WALL - 10]) {
      ctx.fillStyle = shade(wc, 0.18); circle(ctx, x, y, 7); ctx.fill();
      ctx.fillStyle = shade(wc, -0.3); circle(ctx, x, y, 2.5); ctx.fill();
      ctx.fillStyle = mix('#c97a6a', '#7a5a7a', t); circle(ctx, x + 20, y + (y < 0 ? 6 : -6), 4.5); ctx.fill();
    }
  }
  for (let y = -WALL + 10; y < ROOM.h + WALL; y += 46) {
    for (const x of [-WALL + 10, ROOM.w + WALL - 10]) {
      ctx.fillStyle = shade(wc, 0.18); circle(ctx, x, y, 7); ctx.fill();
      ctx.fillStyle = shade(wc, -0.3); circle(ctx, x, y, 2.5); ctx.fill();
      ctx.fillStyle = mix('#e0a25e', '#7a6a8e', t); circle(ctx, x + (x < 0 ? 6 : -6), y + 20, 4.5); ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3; ctx.strokeRect(-WALL + 1.5, -WALL + 1.5, ow - 3, oh - 3);
  ctx.drawImage(floorImg, 0, 0);
  // the water itself: a blue-green veil that deepens floor by floor
  ctx.fillStyle = `rgba(${Math.round(lerp(30, 12, t))},${Math.round(lerp(130, 70, t))},${Math.round(lerp(160, 120, t))},${lerp(0.30, 0.48, t)})`;
  ctx.fillRect(0, 0, ROOM.w, ROOM.h);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 6; ctx.strokeRect(-3, -3, ROOM.w + 6, ROOM.h + 6);
  // rippling light on the sea floor (caustics)
  ctx.save();
  ctx.globalAlpha = lerp(0.20, 0.08, t);
  ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 3;
  for (let i = 0; i < 9; i++) {
    const cx = (i * 137 + clock * 18) % (ROOM.w + 200) - 100, cy = (i * 211) % ROOM.h;
    ctx.beginPath();
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8) * TAU, rr = 46 + Math.sin(clock * 1.5 + i + k * 1.7) * 14;
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * 0.6;
      if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
  // seaweed
  ctx.lineCap = 'round';
  for (const w of oceanDeco.weeds) {
    ctx.strokeStyle = w.col; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(w.x, w.y);
    const segs = 5;
    for (let k = 1; k <= segs; k++) {
      const sway = Math.sin(clock * 1.6 + w.ph + k * 0.6) * k * 2.4;
      ctx.lineTo(w.x + sway, w.y - (w.h * k) / segs);
    }
    ctx.stroke();
    ctx.fillStyle = shade(w.col, 0.15);
    const tipSway = Math.sin(clock * 1.6 + w.ph + segs * 0.6) * segs * 2.4;
    ctx.beginPath(); ctx.ellipse(w.x + tipSway, w.y - w.h, 4, 7, 0, 0, TAU); ctx.fill();
  }
}

function drawPool(pl) {
  if (!pl || pl.fade <= 0) return;
  ctx.save();
  ctx.globalAlpha = pl.fade;
  // light column
  const lc = ctx.createLinearGradient(pl.x, pl.y - 260, pl.x, pl.y);
  lc.addColorStop(0, 'rgba(170,255,230,0)'); lc.addColorStop(1, 'rgba(170,255,230,0.28)');
  ctx.fillStyle = lc;
  ctx.beginPath(); ctx.moveTo(pl.x - pl.r * 0.6, pl.y - 260); ctx.lineTo(pl.x + pl.r * 0.6, pl.y - 260); ctx.lineTo(pl.x + pl.r, pl.y); ctx.lineTo(pl.x - pl.r, pl.y); ctx.closePath(); ctx.fill();
  // stone rim
  ctx.fillStyle = '#6f7d7a'; circle(ctx, pl.x, pl.y, pl.r + 14); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3; ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(pl.x + Math.cos(a) * pl.r, pl.y + Math.sin(a) * pl.r); ctx.lineTo(pl.x + Math.cos(a) * (pl.r + 14), pl.y + Math.sin(a) * (pl.r + 14)); ctx.stroke();
  }
  // water
  const wg = ctx.createRadialGradient(pl.x, pl.y, 4, pl.x, pl.y, pl.r);
  wg.addColorStop(0, '#c8fff0'); wg.addColorStop(0.5, '#5fd9c4'); wg.addColorStop(1, '#1f8a96');
  ctx.fillStyle = wg; circle(ctx, pl.x, pl.y, pl.r); ctx.fill();
  // ripples
  for (let i = 0; i < 3; i++) {
    const k = (clock * 0.5 + i / 3) % 1;
    ctx.strokeStyle = `rgba(230,255,250,${0.6 * (1 - k)})`; ctx.lineWidth = 2;
    circle(ctx, pl.x, pl.y, pl.r * (0.2 + 0.8 * k)); ctx.stroke();
  }
  // sparkles
  for (let i = 0; i < 6; i++) {
    const a = clock * 0.8 + i * 1.05, rr = pl.r * (0.3 + 0.5 * ((i * 0.37) % 1));
    const s = 2 + 1.5 * Math.sin(clock * 6 + i);
    ctx.fillStyle = 'rgba(255,255,240,0.9)'; circle(ctx, pl.x + Math.cos(a) * rr, pl.y + Math.sin(a) * rr * 0.7, s); ctx.fill();
  }
  if (!pl.used) { // gentle pulse to invite the player in
    ctx.strokeStyle = `rgba(160,255,220,${0.5 + 0.4 * Math.sin(clock * 4)})`; ctx.lineWidth = 4;
    circle(ctx, pl.x, pl.y, pl.r + 22 + 4 * Math.sin(clock * 4)); ctx.stroke();
  }
  ctx.restore();
}

function drawHazard(hz) {
  const fade = Math.min(1, hz.t * 3, (hz.life - hz.t) * 2);
  ctx.save(); ctx.globalAlpha = Math.max(0, fade);
  const wg = ctx.createRadialGradient(hz.x, hz.y, 4, hz.x, hz.y, hz.r);
  wg.addColorStop(0, 'rgba(10,30,60,0.75)'); wg.addColorStop(0.55, 'rgba(40,110,160,0.45)'); wg.addColorStop(1, 'rgba(120,200,240,0.12)');
  ctx.fillStyle = wg; circle(ctx, hz.x, hz.y, hz.r); ctx.fill();
  ctx.strokeStyle = 'rgba(200,240,255,0.7)'; ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) { // spiral arms
    ctx.beginPath();
    for (let k = 0; k <= 20; k++) {
      const u = k / 20, a = -clock * 3 + i * (TAU / 4) + u * 4, rr = hz.r * (1 - u * 0.9);
      const x = hz.x + Math.cos(a) * rr, y = hz.y + Math.sin(a) * rr;
      if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(235,95,80,0.75)'; ctx.lineWidth = 2; circle(ctx, hz.x, hz.y, hz.r * 0.55); ctx.stroke();
  ctx.restore();
}

// ---- the three-headed Leviathan ----
const MOVING_ATTACKS = ['charge', 'charge2'];
const HEAD_COLORS = { tidal: '#7fc4f0', ring: '#e8a070', whirlpool: '#7fe0e0', poisonspray: '#8fd06a', bubbles: '#e8f6ff', bolts: '#f2e68a', spray: '#d8b0e0', ink: '#a07ab8' };
function hydraHead(b, i) {
  const face = b.face ?? Math.PI / 2, a = face + (i - 1) * 0.72;
  return { x: b.x + Math.cos(a) * b.r * 1.2, y: b.y + Math.sin(a) * b.r * 1.2, a };
}
function drawHydraShape(g, b, col, face) {
  const R = b.r * 0.62, ux = Math.cos(face), uy = Math.sin(face), px = -uy, py = ux;
  // tail: segments trailing behind the body
  for (let i = 9; i >= 1; i--) {
    const off = R * 0.6 + i * R * 0.45, wave = Math.sin(clock * 5 - i * 0.7) * R * 0.35 * Math.min(1, i / 3);
    const sx = b.x - ux * off + px * wave, sy = b.y - uy * off + py * wave, rr = R * (1 - i / 13);
    g.fillStyle = i % 2 ? col : shade(col, -0.12); circle(g, sx, sy, rr); g.fill();
    if (i % 2 === 0) { g.fillStyle = '#9fd4e0'; g.beginPath(); g.moveTo(sx + px * rr, sy + py * rr); g.lineTo(sx + px * rr * 1.5 - ux * rr * 0.4, sy + py * rr * 1.5 - uy * rr * 0.4); g.lineTo(sx + px * rr - ux * rr * 0.7, sy + py * rr - uy * rr * 0.7); g.fill(); }
  }
  g.fillStyle = col; circle(g, b.x, b.y, R); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 3; g.stroke();
  // three necks and heads
  for (let i = 0; i < 3; i++) {
    const h = hydraHead({ ...b, face }, i), sway = Math.sin(clock * 3 + i * 2) * R * 0.12;
    const hx = h.x + Math.cos(h.a + Math.PI / 2) * sway, hy = h.y + Math.sin(h.a + Math.PI / 2) * sway;
    g.strokeStyle = shade(col, -0.08); g.lineWidth = R * 0.55; g.lineCap = 'round';
    g.beginPath(); g.moveTo(b.x, b.y); g.quadraticCurveTo((b.x + hx) / 2 + Math.cos(h.a + 1.6) * sway, (b.y + hy) / 2 + Math.sin(h.a + 1.6) * sway, hx, hy); g.stroke();
    const atk = b.headAttacks ? b.headAttacks[i] : null;
    if (atk && b.windup > 0) { // this head's attack is coming: glow in that attack's color
      g.fillStyle = HEAD_COLORS[atk] || '#ffffff'; g.globalAlpha = 0.35 + 0.35 * Math.sin(clock * 25);
      circle(g, hx, hy, R * 0.75); g.fill(); g.globalAlpha = 1;
    }
    const HR = R * 0.48, hux = Math.cos(h.a), huy = Math.sin(h.a), hpx = -huy, hpy = hux;
    g.fillStyle = '#9fd4e0';
    for (const sgn of [-1, 1]) { g.beginPath(); g.moveTo(hx + hpx * sgn * HR * 0.6, hy + hpy * sgn * HR * 0.6); g.lineTo(hx - hux * HR * 1.3 + hpx * sgn * HR * 1.2, hy - huy * HR * 1.3 + hpy * sgn * HR * 1.2); g.lineTo(hx - hux * HR * 0.3 + hpx * sgn * HR * 0.5, hy - huy * HR * 0.3 + hpy * sgn * HR * 0.5); g.fill(); }
    g.fillStyle = col; circle(g, hx, hy, HR); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2.5; g.stroke();
    g.fillStyle = shade(col, 0.15); g.beginPath(); g.ellipse(hx + hux * HR * 0.6, hy + huy * HR * 0.6, HR * 0.55, HR * 0.4, h.a, 0, TAU); g.fill(); // snout
    g.fillStyle = b.enraged ? '#ff9a7a' : '#f2e6a0';
    for (const sgn of [-1, 1]) { circle(g, hx + hux * HR * 0.25 + hpx * sgn * HR * 0.42, hy + huy * HR * 0.25 + hpy * sgn * HR * 0.42, HR * 0.16); g.fill(); }
  }
}

// ---- ocean creature sprites (shared by enemies and bosses) ----
function drawPufferShape(g, x, y, R, col, face, inflate) {
  const sl = 4 + 8 * inflate;
  g.strokeStyle = shade(col, -0.4); g.lineWidth = Math.max(2, R * 0.1); g.lineCap = 'round';
  for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; g.beginPath(); g.moveTo(x + Math.cos(a) * R * 0.9, y + Math.sin(a) * R * 0.9); g.lineTo(x + Math.cos(a) * (R + sl), y + Math.sin(a) * (R + sl)); g.stroke(); }
  const bx = x - Math.cos(face) * R, by = y - Math.sin(face) * R; // tail
  g.fillStyle = shade(col, -0.2);
  g.beginPath(); g.moveTo(bx, by); g.lineTo(bx - Math.cos(face - 0.5) * R * 0.6, by - Math.sin(face - 0.5) * R * 0.6); g.lineTo(bx - Math.cos(face + 0.5) * R * 0.6, by - Math.sin(face + 0.5) * R * 0.6); g.closePath(); g.fill();
  g.fillStyle = col; circle(g, x, y, R); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = 'rgba(255,250,225,0.35)'; g.beginPath(); g.ellipse(x, y + R * 0.3, R * 0.6, R * 0.4, 0, 0, TAU); g.fill();
  for (let i = 0; i < 5; i++) { g.fillStyle = 'rgba(90,70,40,0.35)'; circle(g, x + Math.cos(i * 1.7) * R * 0.5, y - R * 0.2 + Math.sin(i * 2.3) * R * 0.3, R * 0.09); g.fill(); }
  eyes(g, x, y, R, face, '#1b1b1f', 0.17);
}
function drawSharkShape(g, x, y, R, col, a, hammer) {
  g.save(); g.translate(x, y); g.rotate(a);
  const tail = Math.sin(clock * 10) * 0.25;
  g.fillStyle = shade(col, -0.15);
  g.save(); g.translate(-R * 1.15, 0); g.rotate(tail);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(-R * 0.7, -R * 0.65); g.lineTo(-R * 0.45, 0); g.lineTo(-R * 0.7, R * 0.65); g.closePath(); g.fill(); g.restore();
  g.fillStyle = shade(col, -0.1); // side fins
  g.beginPath(); g.moveTo(R * 0.1, -R * 0.55); g.lineTo(-R * 0.45, -R * 1.0); g.lineTo(-R * 0.3, -R * 0.45); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(R * 0.1, R * 0.55); g.lineTo(-R * 0.45, R * 1.0); g.lineTo(-R * 0.3, R * 0.45); g.closePath(); g.fill();
  g.fillStyle = col; g.beginPath(); g.ellipse(0, 0, R * 1.35, R * 0.66, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = 'rgba(235,240,245,0.35)'; g.beginPath(); g.ellipse(R * 0.2, 0, R * 0.9, R * 0.28, 0, 0, TAU); g.fill();
  g.fillStyle = shade(col, -0.35); // dorsal fin seen from above
  g.beginPath(); g.moveTo(R * 0.35, 0); g.lineTo(-R * 0.35, -R * 0.16); g.lineTo(-R * 0.35, R * 0.16); g.closePath(); g.fill();
  if (hammer) {
    g.fillStyle = col; g.beginPath(); g.ellipse(R * 1.25, 0, R * 0.3, R * 0.95, 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.stroke();
    g.fillStyle = '#f2e6c0'; circle(g, R * 1.25, -R * 0.85, R * 0.1); g.fill(); circle(g, R * 1.25, R * 0.85, R * 0.1); g.fill();
  } else {
    g.fillStyle = '#1b1b1f'; circle(g, R * 0.95, -R * 0.3, R * 0.08); g.fill(); circle(g, R * 0.95, R * 0.3, R * 0.08); g.fill();
  }
  g.restore();
}
function drawJellyShape(g, x, y, R, col, glow) {
  g.strokeStyle = col; g.globalAlpha = 0.75; g.lineWidth = Math.max(2, R * 0.12); g.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const x0 = x + (i - 3) * R * 0.26;
    g.beginPath(); g.moveTo(x0, y + R * 0.2);
    for (let k = 1; k <= 5; k++) g.lineTo(x0 + Math.sin(clock * 3 + i + k) * R * 0.18, y + R * 0.2 + k * R * 0.32);
    g.stroke();
  }
  g.globalAlpha = 0.9;
  g.fillStyle = col; g.beginPath(); g.arc(x, y, R, Math.PI, 0); g.quadraticCurveTo(x, y + R * 0.45, x - R, y); g.fill();
  g.globalAlpha = 1;
  g.fillStyle = `rgba(255,255,255,${0.25 + 0.2 * glow})`; g.beginPath(); g.ellipse(x, y - R * 0.35, R * 0.55, R * 0.3, 0, 0, TAU); g.fill();
  if (glow > 0) { g.strokeStyle = `rgba(230,210,255,${glow})`; g.lineWidth = 3; circle(g, x, y, R + 6); g.stroke(); }
}
function drawCrabShape(g, x, y, R, col, face) {
  const ux = Math.cos(face), uy = Math.sin(face), px = -uy, py = ux;
  g.strokeStyle = shade(col, -0.3); g.lineWidth = Math.max(2, R * 0.12); g.lineCap = 'round';
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const bx = x + px * s * R * 0.8 - ux * (k - 1) * R * 0.35, by = y + py * s * R * 0.8 - uy * (k - 1) * R * 0.35;
    const wig = Math.sin(clock * 10 + k + s) * R * 0.08;
    g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + px * s * R * 0.55 + wig, by + py * s * R * 0.55 - ux * R * 0.15); g.stroke();
  }
  for (const s of [-1, 1]) { // claws
    const cx = x + ux * R * 1.05 + px * s * R * 0.6, cy = y + uy * R * 1.05 + py * s * R * 0.6;
    g.fillStyle = shade(col, 0.08); circle(g, cx, cy, R * 0.38); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2; g.stroke();
    g.strokeStyle = shade(col, -0.5); g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + ux * R * 0.38, cy + uy * R * 0.38); g.stroke();
  }
  g.fillStyle = col; g.beginPath(); g.ellipse(x, y, R * 1.1, R * 0.85, face + Math.PI / 2, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = 'rgba(255,230,210,0.3)'; g.beginPath(); g.ellipse(x - ux * R * 0.1, y - uy * R * 0.1, R * 0.6, R * 0.35, face + Math.PI / 2, 0, TAU); g.fill();
  for (const s of [-1, 1]) { g.fillStyle = '#1b1b1f'; circle(g, x + ux * R * 0.7 + px * s * R * 0.25, y + uy * R * 0.7 + py * s * R * 0.25, R * 0.12); g.fill(); }
}
function drawEelShape(g, x, y, R, col, a, segs, crest) {
  const ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
  for (let i = segs; i >= 1; i--) {
    const off = i * R * 0.55, wave = Math.sin(clock * 6 - i * 0.7) * R * 0.35 * Math.min(1, i / 3);
    const sx = x - ux * off + px * wave, sy = y - uy * off + py * wave, rr = R * (1 - i / (segs + 3));
    g.fillStyle = i % 2 ? col : shade(col, -0.12); circle(g, sx, sy, rr); g.fill();
    if (crest && i % 2 === 0) { g.fillStyle = '#9fd4e0'; g.beginPath(); g.moveTo(sx + px * rr, sy + py * rr); g.lineTo(sx + px * rr * 1.6 - ux * rr * 0.3, sy + py * rr * 1.6 - uy * rr * 0.3); g.lineTo(sx + px * rr - ux * rr * 0.6, sy + py * rr - uy * rr * 0.6); g.fill(); }
  }
  g.fillStyle = col; circle(g, x, y, R); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = '#f2e6a0'; for (const s of [-1, 1]) { circle(g, x + ux * R * 0.45 + px * s * R * 0.35, y + uy * R * 0.45 + py * s * R * 0.35, R * 0.14); g.fill(); }
  if (crest) { g.fillStyle = '#9fd4e0'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + px * s * R * 0.7, y + py * s * R * 0.7); g.lineTo(x - ux * R * 0.9 + px * s * R * 1.4, y - uy * R * 0.9 + py * s * R * 1.4); g.lineTo(x - ux * R * 0.3 + px * s * R * 0.6, y - uy * R * 0.3 + py * s * R * 0.6); g.fill(); } }
}
function drawSquidShape(g, x, y, R, col, face) {
  g.strokeStyle = shade(col, -0.15); g.lineCap = 'round';
  for (let i = 0; i < 8; i++) { // tentacles all around
    const a0 = (i / 8) * TAU + 0.2;
    g.lineWidth = R * 0.18;
    g.beginPath(); g.moveTo(x + Math.cos(a0) * R * 0.6, y + Math.sin(a0) * R * 0.6);
    for (let k = 1; k <= 5; k++) {
      const a = a0 + Math.sin(clock * 2.5 + i + k * 0.8) * 0.25, rr = R * (0.6 + k * 0.28);
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.stroke();
  }
  const ux = Math.cos(face), uy = Math.sin(face);
  g.fillStyle = col; g.beginPath(); g.ellipse(x - ux * R * 0.15, y - uy * R * 0.15, R * 1.05, R * 0.85, face, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 3; g.stroke();
  for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(255,220,240,0.25)'; circle(g, x + Math.cos(i * 1.3) * R * 0.5, y + Math.sin(i * 1.9) * R * 0.4, R * 0.1); g.fill(); }
  eyes(g, x, y, R, face, '#f4e3a8', 0.19);
}
function drawFishShape(g, x, y, R, col, a) { // the Siren: flowing fins
  g.save(); g.translate(x, y); g.rotate(a);
  g.strokeStyle = shade(col, 0.2); g.lineWidth = 4; g.lineCap = 'round';
  for (let i = -2; i <= 2; i++) {
    g.beginPath(); g.moveTo(-R * 0.9, i * R * 0.12);
    for (let k = 1; k <= 5; k++) g.lineTo(-R * 0.9 - k * R * 0.32, i * R * 0.25 + Math.sin(clock * 4 + k + i) * R * 0.18);
    g.stroke();
  }
  g.fillStyle = shade(col, 0.1);
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(0, s * R * 0.5); g.quadraticCurveTo(-R * 0.4, s * R * 1.4, -R * 0.8, s * R * 0.9); g.lineTo(-R * 0.3, s * R * 0.4); g.fill(); }
  g.fillStyle = col; g.beginPath(); g.ellipse(0, 0, R * 1.1, R * 0.7, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = '#f0e0c0'; for (let i = 0; i < 5; i++) { circle(g, R * 0.2 - i * R * 0.12, -R * 0.62 + Math.abs(i - 2) * R * 0.06, R * 0.09); g.fill(); } // shell crown
  g.fillStyle = '#d8fff4'; circle(g, R * 0.7, -R * 0.25, R * 0.12); g.fill(); circle(g, R * 0.7, R * 0.25, R * 0.12); g.fill();
  g.restore();
}
function drawSeahorseShape(g, x, y, R, col, face) {
  const s = Math.cos(face) >= 0 ? 1 : -1;
  g.strokeStyle = col; g.lineWidth = R * 0.45; g.lineCap = 'round';
  g.beginPath(); g.arc(x - s * R * 0.1, y + R * 0.55, R * 0.45, -Math.PI / 2, Math.PI * 1.2 * s, s < 0); g.stroke(); // curled tail
  g.fillStyle = col; g.beginPath(); g.ellipse(x, y, R * 0.55, R * 0.85, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2; g.stroke();
  g.fillStyle = col; circle(g, x + s * R * 0.15, y - R * 0.8, R * 0.45); g.fill(); g.stroke();
  g.strokeStyle = col; g.lineWidth = R * 0.22; g.beginPath(); g.moveTo(x + s * R * 0.3, y - R * 0.8); g.lineTo(x + s * R * 0.95, y - R * 0.7); g.stroke(); // snout
  g.fillStyle = shade(col, 0.2); g.beginPath(); g.moveTo(x - s * R * 0.45, y - R * 0.2); g.lineTo(x - s * R * 0.95, y + Math.sin(clock * 8) * R * 0.2); g.lineTo(x - s * R * 0.45, y + R * 0.3); g.fill(); // fin
  g.fillStyle = '#1b1b1f'; circle(g, x + s * R * 0.25, y - R * 0.9, R * 0.1); g.fill();
}

// Draw a Tower 2 enemy. Returns false if the type isn't an ocean creature.
function drawOceanEnemy(e, face, col) {
  const g = ctx;
  if (e.type === 'puffer') drawPufferShape(g, e.x, e.y, e.r, col, face, e.inflate);
  else if (e.type === 'shark') {
    const a = e.lunge > 0 || e.aimT > 0 ? Math.atan2(e.ldy, e.ldx) : (e.face ?? face);
    if (e.aimT > 0) { g.strokeStyle = 'rgba(235,95,80,0.8)'; g.lineWidth = 2; circle(g, e.x, e.y, e.r + 6 + Math.sin(clock * 30) * 2); g.stroke(); }
    drawSharkShape(g, e.x, e.y, e.r, col, a, false);
  } else if (e.type === 'jelly') drawJellyShape(g, e.x, e.y, e.r, col, e.shockT < 0.6 ? 0.8 : 0);
  else if (e.type === 'crab') drawCrabShape(g, e.x, e.y, e.r, col, face);
  else if (e.type === 'eel') drawEelShape(g, e.x, e.y, e.r, col, e.face ?? face, 5, false);
  else if (e.type === 'seahorse') drawSeahorseShape(g, e.x, e.y, e.r, col, face);
  else if (e.type === 'squid') drawSquidShape(g, e.x, e.y, e.r * 0.8, col, face);
  else return false;
  return true;
}

function drawOceanBoss(b, face, col) {
  const g = ctx, a = b.charging ? Math.atan2(b.cdy, b.cdx) : face;
  if (b.shape === 'crab') drawCrabShape(g, b.x, b.y, b.r, col, face);
  else if (b.shape === 'puffer') drawPufferShape(g, b.x, b.y, b.r, col, face, b.windup > 0 ? 1 : 0.4);
  else if (b.shape === 'shark') drawSharkShape(g, b.x, b.y, b.r * 0.9, col, a, false);
  else if (b.shape === 'hammer') drawSharkShape(g, b.x, b.y, b.r * 0.85, col, a, true);
  else if (b.shape === 'jelly') drawJellyShape(g, b.x, b.y, b.r, col, b.windup > 0 ? 1 : 0.35);
  else if (b.shape === 'squid') drawSquidShape(g, b.x, b.y, b.r * 0.8, col, face);
  else if (b.shape === 'eel') drawEelShape(g, b.x, b.y, b.r * 0.75, col, a, b.final ? 12 : 9, b.final);
  else if (b.shape === 'fish') drawFishShape(g, b.x, b.y, b.r, col, a);
  else if (b.shape === 'hydra') drawHydraShape(g, b, col, face);
  if (b.enraged) { g.strokeStyle = `rgba(120,210,250,${0.5 + 0.4 * Math.sin(clock * 12)})`; g.lineWidth = 4; circle(g, b.x, b.y, b.r + 16); g.stroke(); }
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
    coins: 0, bag: [], bagSel: 0, passives: {}, charm: 0,
  };
}

function freshRunState() {
  return {
    floor: 1, p: makePlayer(), enemies: [], projs: [], tele: [], spawns: [], fx: [], texts: [],
    waves: 0, wave: 0, phase: 'intro', phaseT: 0, time: 0, kills: 0, regenT: 0,
    cam: { x: ROOM.w / 2, y: ROOM.h * 0.62 }, shake: 0, bosses: [], bossPending: 0,
    dead: false, deadT: 0, drop: null, hazards: [], tsunamis: [], ink: 0,
    coins: [], chests: [], traps: [], bombs: [], buffs: { rage: 0, swift: 0 }, shop: null, shopNear: null, miniDone: false,
  };
}
// ----- Where a new run starts: Tower 1, or Tower 2 once you've reached it -----
// A Tower 2 start is a little weaker than a full climb on purpose: you get 10 power-up picks
// (or let the game pick them) and T2_START_COINS for the Shop, instead of everything Tower 1 would give you.
const T2_START_PICKS = 10, T2_START_COINS = 700;
function tower2Unlocked() { return settings.best >= TOWER2_FIRST; }
function startTower() { return settings.startTower === 2 && tower2Unlocked() ? 2 : 1; }
function updateTowerPick() {
  const t = settings.startTower === 2 ? 2 : 1, locked = t === 2 && !tower2Unlocked();
  $('#tpName').textContent = (locked ? '🔒 ' : '') + `Start at Tower ${t}`;
  $('#tpSub').textContent = t === 1 ? 'The full climb'
    : locked ? 'Reach Tower 2 once to unlock'
    : `${T2_START_PICKS} power-ups + ${T2_START_COINS} coins for the Shop`;
  $('#towerPick').classList.toggle('locked', locked);
  $('#playBtn').disabled = locked;
}
function switchTower() {
  settings.startTower = settings.startTower === 2 ? 1 : 2;
  saveSettings(); updateTowerPick();
}
function startRunGear() {
  G.gear = gearSnapshot(); G.gs = gearStatsFor(G.gear);
  const p = G.p, g = G.gs;
  p.maxHp = Math.round((100 + g.maxHp) * (1 + g.maxHpPct)); p.hp = p.maxHp;
  p.rerolls = g.rerolls;
  G.runShards = 0; G.shardLog = {}; G.runGear = []; G.rewarded = [];
}
function newRun() {
  clearRun();
  G = freshRunState();
  startRunGear();
  G.t2start = startTower() === 2;
  if (startTower() === 2) { startTower2Draft(); return; }
  startFloor(1);
  setState('playing');
}
function startTower2Draft() {
  G.floor = TOWER_FLOORS; G.phase = 'done'; G.draft = T2_START_PICKS;
  buildFloor(TOWER_FLOORS); rebuildBossBars();
  saveRun('perks');
  showPerks();
}
// "Pick the rest for me": choose randomly from the cards on offer until the draft is done
function draftRest() {
  if (!G || !G.draft || state !== 'perks') return;
  let guard = 0;
  while (G && G.draft && state === 'perks' && G.perkChoices && guard++ < 50) {
    const c = G.perkChoices; choosePerk(c[randi(0, c.length - 1)]);
  }
}

// ===================== Save & continue =====================
// The run is saved automatically at checkpoints: the start of each floor, after a floor is cleared,
// after the weapon choice, and at the Tower 2 screen. Progress inside a floor is not saved.
// Dying or winning deletes the save. Stored in this browser only (no login).
const RUN_KEY = 'dungeonCrawlers.run.v1';
function saveRun(stage) {
  if (!G || G.dead) return;
  const p = G.p;
  const data = {
    v: 1, stage, floor: G.floor, kills: G.kills, time: Math.round(G.time), savedAt: Date.now(),
    p: { char: p.char, color: p.color, hp: Math.max(1, Math.ceil(p.hp)), maxHp: p.maxHp, weapon: p.weapon,
      wlvl: p.wlvl, perks: p.perks, stealCount: p.stealCount || 0, seenTrident: !!p.seenTrident,
      coins: p.coins || 0, bag: p.bag, bagSel: p.bagSel || 0, passives: p.passives, charm: p.charm || 0 },
  };
  if (stage === 'shop' && G.shop) data.shop = G.shop.stands;
  if (G.draft) data.draft = G.draft;
  data.gear = G.gear || {}; data.t2start = !!G.t2start; data.rerolls = G.p.rerolls || 0;
  data.runShards = G.runShards || 0; data.shardLog = G.shardLog || {}; data.runGear = G.runGear || [];
  if (stage === 'floor') data.rewarded = (G.rewarded || []).slice();
  try { localStorage.setItem(RUN_KEY, JSON.stringify(data)); } catch (e) { /* storage full or blocked: play on without saving */ }
}
function loadRun() {
  try {
    const d = JSON.parse(localStorage.getItem(RUN_KEY) || 'null');
    if (d && d.v === 1 && d.floor >= 1 && d.floor <= MAX_FLOOR && d.p && CHARACTERS[d.p.char] && WEAPONS[d.p.weapon]
      && ['floor', 'cleared', 'perks', 'shop', 'tower'].includes(d.stage)) return d;
  } catch (e) { /* unreadable save: ignore it */ }
  return null;
}
function clearRun() { try { localStorage.removeItem(RUN_KEY); } catch (e) { /* ignore */ } }
function runLabel(d) {
  const where = d.draft ? 'Tower 2 start (choosing power-ups)' : d.stage === 'tower' ? 'Tower 2 entrance' : d.stage === 'shop' ? 'The Shop' : floorLabel(d.floor) + (d.stage === 'floor' ? '' : ' (cleared)');
  return `${where} · ${CHARACTERS[d.p.char].name.replace('\u00AD', '')}`;
}
function continueRun() {
  const d = loadRun();
  if (!d) { newRun(); return; }
  G = freshRunState();
  const p = G.p;
  Object.assign(p, {
    char: d.p.char, color: d.p.color, speed: CHARACTERS[d.p.char].speed, weapon: d.p.weapon,
    wlvl: d.p.wlvl || {}, perks: d.p.perks || {}, stealCount: d.p.stealCount || 0, seenTrident: !!d.p.seenTrident,
    coins: d.p.coins || 0, bag: (d.p.bag || []).filter((b) => ITEMS[b.id] && b.n > 0), passives: d.p.passives || {}, charm: d.p.charm || 0,
  });
  p.bagSel = clamp(d.p.bagSel || 0, 0, Math.max(0, p.bag.length - 1));
  p.maxHp = Math.max(1, d.p.maxHp || 100); p.hp = clamp(d.p.hp || p.maxHp, 1, p.maxHp);
  G.kills = d.kills || 0; G.time = d.time || 0;
  G.draft = d.stage === 'perks' ? clamp(Number(d.draft) || 0, 0, T2_START_PICKS) : 0;
  G.gear = d.gear || {}; G.gs = gearStatsFor(G.gear); G.t2start = !!d.t2start; G.p.rerolls = d.rerolls | 0;
  G.runShards = d.runShards | 0; G.shardLog = d.shardLog || {}; G.runGear = Array.isArray(d.runGear) ? d.runGear : [];
  G.rewarded = d.stage === 'floor' && Array.isArray(d.rewarded) ? d.rewarded : [];
  if (d.stage === 'floor') { G.keepRewarded = true;
    startFloor(d.floor);
    setState('playing');
    setTimeout(() => { if (G && state === 'playing' && G.phase === 'intro') banner('Run continued', floorLabel(d.floor)); }, 1700);
    return;
  }
  // between floors: rebuild the room behind the screen, then reopen the same step
  if (d.stage === 'shop') { enterShop(Array.isArray(d.shop) && d.shop.length ? d.shop : null); return; }
  G.floor = d.floor; G.phase = 'done'; buildFloor(d.floor); rebuildBossBars();
  if (d.stage === 'cleared') showClear();
  else if (d.stage === 'perks') showPerks();
  else setState('tower');
}
function updateContinueUI() {
  const d = loadRun(), btn = $('#continueBtn'), play = $('#playBtn');
  btn.classList.toggle('hidden', !d);
  if (d) $('#continueSub').textContent = runLabel(d);
  play.textContent = d ? 'New Run' : 'Play';
  play.classList.toggle('primary', !d);
}

function startFloor(n) {
  G.floor = n;
  G.enemies.length = 0; G.projs.length = 0; G.tele.length = 0; G.spawns.length = 0; G.fx.length = 0;
  G.bosses = []; G.bossPending = 0;
  const p = G.p;
  p.x = ROOM.w / 2; p.y = ROOM.h * 0.62; p.dash = null; p.spin = 0; p.stab = 0; p.hammerOut = false;
  G.cam.x = p.x; G.cam.y = p.y;
  const L = localFloor(n);
  G.waves = towerOf(n) === 2 ? Math.min(2 + Math.floor(L / 4), 4) : Math.min(2 + Math.floor(n / 3), 5);
  G.wave = 0; G.phase = 'intro'; G.phaseT = 1.6;
  G.pool = null; G.hazards = []; G.tsunamis = []; G.ink = 0;
  G.coins = []; G.chests = []; G.traps = []; G.bombs = []; G.buffs = { rage: 0, swift: 0, burst: 0 }; G.shop = null; G.shopNear = null; G.miniDone = false;
  G.lastStandUsed = false;
  if (!G.keepRewarded) G.rewarded = []; G.keepRewarded = false;
  if (n === TOWER2_FIRST) G.pool = { x: ROOM.w / 2, y: ROOM.h * 0.38, r: 74, used: false, fade: 1 };
  maybeChest(n);
  placeTraps(n);
  buildFloor(n);
  let sub = n === MAX_FLOOR ? 'The final floor' : n === TWIN_FLOOR ? 'Tower 1 finale' : `${G.waves} waves, then a boss`;
  const fresh = [];
  for (const [key, ch] of Object.entries(CHARACTERS)) {
    if (ch.unlockFloor && n >= ch.unlockFloor && !settings.unlocked[key]) { settings.unlocked[key] = true; fresh.push(ch.name); }
  }
  if (n > settings.best) settings.best = n;
  saveSettings();
  if (fresh.length) sub = `${fresh.join(' & ')} crawler unlocked! Pick it in Customize Crawler`;
  if (n === TOWER2_FIRST) {
    // Entrance of Tower 2: the Pool of Life comes first, the floor starts after the player uses it
    G.phase = 'pool';
    banner('Tower 2', 'Step into the Pool of Life');
  } else {
    banner(floorLabel(n), sub);
  }
  rebuildBossBars();
  saveRun('floor');
}

// ===================== Spawning =====================
function enemyPool(n) {
  if (towerOf(n) === 2) {
    const L = localFloor(n), pool = ['puffer', 'puffer', 'crab'];
    if (L >= 2) pool.push('shark', 'shark');
    if (L >= 3) pool.push('jelly', 'jelly');
    if (L >= 4) pool.push('eel', 'squid');
    if (L >= 5) pool.push('seahorse');
    if (L >= 6) pool.push('eel', 'shark');
    if (L >= 7) pool.push('crab', 'jelly', 'squid');
    if (L >= 9) pool.push('shark');
    return pool;
  }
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
  let count = towerOf(n) === 2 ? Math.min(4 + localFloor(n) + G.wave, 16) : Math.min(3 + n + G.wave, 16);
  const mini = MINI_FLOORS[n];
  if (mini && !G.miniDone && G.wave === Math.ceil(G.waves / 2)) {
    G.miniDone = true; count = Math.max(2, count - 4);
    const pos = spawnPos(360);
    G.spawns.push({ type: mini, x: pos.x, y: pos.y, t: 1.2, max: 1.2, r: ENEMY[mini].r });
    setTimeout(() => { if (G && G.floor === n) banner('Mini-boss!', ENEMY[mini].name); }, 0);
  }
  const pool = enemyPool(n);
  let healers = 0;
  for (let i = 0; i < count; i++) {
    let type = pool[randi(0, pool.length - 1)];
    if (type === 'healer' || type === 'seahorse') {
      if (healers >= 2) type = towerOf(n) === 2 ? 'puffer' : 'slime'; else healers++;
    }
    const pos = spawnPos();
    G.spawns.push({ type, x: pos.x, y: pos.y, t: 0.8 + i * 0.07, max: 0.8 + i * 0.07, r: ENEMY[type].r });
  }
}

function makeEnemy(type, x, y) {
  const d = ENEMY[type], f = G.floor;
  const hpM = 1 + 0.2 * (f - 1), dmM = 1 + 0.09 * (dmgFloor(f) - 1);
  const hp = Math.round(d.hp * hpM);
  return {
    type, x, y, r: d.r, hp, maxHp: hp, speed: d.speed * (1 + 0.02 * (f - 1)), dmg: Math.round(d.dmg * dmM),
    color: d.color, kx: 0, ky: 0, flash: 0, freeze: 0, stun: 0, slow: 0, hitCd: 0.6,
    shootT: rand(1.2, 2.6), healT: rand(1.5, 3), wob: rand(0, TAU), keep: d.keep || 0, boss: false, dead: false,
    armor: d.armor || 0, mini: !!d.mini, hideT: rand(3, 4.5), dashT: rand(1.5, 3), shockT: rand(2, 3.5), inflate: 0, baseR: d.r, poisonDps: d.poison ? Math.max(2, Math.round(d.poison * dmM)) : 0,
  };
}

function makeBoss(def, x, y) {
  const f = G.floor, df = dmgFloor(f), L = localFloor(f);
  let hp = f === TWIN_FLOOR ? 1600 : 300 + 165 * f;
  if (def.final) hp = Math.round(hp * 1.6);
  return {
    type: 'boss', name: def.name, shape: def.shape || null, x, y, r: def.r, hp, maxHp: hp, color: def.color,
    speed: 72 + 4 * df, dmg: Math.round(12 + 2 * df), projDmg: Math.round(6 + 1.5 * df), aoeDmg: Math.round(15 + 2.5 * df),
    attacks: def.attacks, minion: def.minion || 'slime', ai: 0, final: !!def.final, enraged: false,
    interval: f === TWIN_FLOOR ? 2.5 : towerOf(f) === 2 ? Math.max(1.35, 2.5 - 0.11 * L) : Math.max(1.7, 3.3 - 0.16 * f),
    atkT: 1.6, windup: 0, pending: null, lock: 0, charging: false, cdx: 0, cdy: 0, chargeLeft: 0,
    kx: 0, ky: 0, flash: 0, freeze: 0, stun: 0, slow: 0, hitCd: 0.6, wob: 0, boss: true, dead: false,
  };
}

function queueBosses() {
  const p = G.p;
  const defs = G.floor === TWIN_FLOOR ? TWINS : towerOf(G.floor) === 2 ? [BOSSES2[localFloor(G.floor)]] : [BOSSES[G.floor]];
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
  if (ph === 'pool') {
    const pl = G.pool, p = G.p;
    if (!pl.used && Math.hypot(p.x - pl.x, p.y - pl.y) < pl.r + p.r * 0.3) {
      // start a 3-second heal; health rises smoothly to full
      pl.used = true; pl.healT = 0; pl.healDur = POOL_HEAL_SECS; pl.healFrom = p.hp; pl.shown = 0; pl.tick = 0;
      p.poison = 0;
      addRing(pl.x, pl.y, pl.r * 0.4, pl.r * 2, 0.6, 'rgba(140,240,200,0.85)', 5);
      banner('Restoring health…', 'The Pool of Life');
    }
    if (pl.used && pl.healT < pl.healDur) {
      pl.healT = Math.min(pl.healDur, pl.healT + dt);
      const k = pl.healT / pl.healDur, ease = 1 - Math.pow(1 - k, 2);
      const target = pl.healFrom + (p.maxHp - pl.healFrom) * ease;
      if (target > p.hp) p.hp = target;
      // green numbers twice a second for what was restored since the last one
      pl.tick -= dt;
      if (pl.tick <= 0 || pl.healT >= pl.healDur) {
        pl.tick = 0.5;
        const gained = Math.round(p.hp - pl.healFrom) - pl.shown;
        if (gained > 0) { addText(p.x + rand(-10, 10), p.y - p.r - 8, '+' + gained, GREEN, 26); pl.shown += gained; }
      }
      // rising sparkles and bubbles around the player while healing
      if (Math.random() < 0.7) G.fx.push({ kind: 'spark', x: p.x + rand(-26, 26), y: p.y + rand(0, 14), vy: rand(-110, -60), t: 0, life: rand(0.6, 1.1) });
      if (Math.random() < 0.35) G.fx.push({ kind: 'bubble', x: p.x + rand(-20, 20), y: p.y + 10, vy: rand(-70, -40), t: 0, life: 0.8, color: 'rgba(170,255,225,0.85)' });
      if (pl.healT >= pl.healDur) {
        p.hp = p.maxHp;
        for (let i = 0; i < 3; i++) addRing(p.x, p.y, p.r, p.r * (3 + i), 0.6 + i * 0.2, 'rgba(140,240,200,0.85)', 5);
        for (let i = 0; i < 24; i++) G.fx.push({ kind: 'spark', x: p.x + rand(-30, 30), y: p.y + rand(-20, 20), vy: rand(-140, -60), t: 0, life: rand(0.8, 1.4) });
        banner('Health fully restored', 'The Pool of Life');
        G.phaseT = 1.8;
      }
    }
    if (pl.used && pl.healT >= pl.healDur) {
      G.phaseT -= dt; pl.fade = Math.max(0, pl.fade - dt * 0.6);
      if (G.phaseT <= 0) { G.phase = 'intro'; G.phaseT = 1.4; banner(floorLabel(G.floor), `${G.waves} waves, then a boss`); }
    }
  } else if (ph === 'intro') {
    G.phaseT -= dt;
    if (G.phaseT <= 0) { G.phase = 'waves'; G.phaseT = 0; }
  } else if (ph === 'waves') {
    if (G.enemies.length === 0 && G.spawns.length === 0) {
      G.phaseT -= dt;
      if (G.phaseT <= 0) {
        if (gs().waveHeal && G.p.hp < G.p.maxHp) healPlayer(gs().waveHeal); // Chainmail (Silver+)
        if (G.wave < G.waves) {
          G.wave++;
          spawnWave();
          banner(`Wave ${G.wave} / ${G.waves}`, '');
          G.phaseT = 1.0;
        } else {
          G.phase = 'boss';
          const f = G.floor;
          const names = f === TWIN_FLOOR ? 'Ember King & Frost King' : towerOf(f) === 2 ? BOSSES2[localFloor(f)].name : BOSSES[f].name;
          banner(f === TWIN_FLOOR ? 'TWIN KINGS' : f === MAX_FLOOR ? 'FINAL BOSS' : 'BOSS', names);
          queueBosses();
        }
      }
    }
  } else if (ph === 'boss') {
    if (G.bossPending === 0 && G.bosses.length > 0 && G.bosses.every((b) => b.dead)) floorCleared();
  } else if (ph === 'shop') {
    updateShop();
  } else if (ph === 'cleared') {
    G.phaseT -= dt; G.clearT += dt;
    if (G.coins.length === 0 && G.clearT >= 1.6) G.phaseT = 0; // everything collected: move on
    if (G.phaseT <= 0) {
      G.phase = 'done';
      if (G.floor === MAX_FLOOR) showWin(); else { saveRun('cleared'); showClear(); } // re-save: keeps coins grabbed after the last kill
    }
  }
}

function floorCleared() {
  addShards(towerOf(G.floor) === 2 ? SHARDS.floorT2 : SHARDS.floor, 'floor');
  G.phase = 'cleared'; G.phaseT = G.coins.length && G.floor !== MAX_FLOOR ? COIN_GRACE : 1.6; G.clearT = 0;
  for (const e of G.enemies) if (!e.dead) { e.dead = true; puff(e.x, e.y, e.color, 10); }
  G.projs = G.projs.filter((pr) => !pr.hostile);
  G.tele.length = 0; G.spawns.length = 0;
  const ch = clearHeal();
  healPlayer(ch);
  bossBarsEl.innerHTML = '';
  G.hazards = []; G.ink = 0; G.p.poison = 0;
  banner(G.floor === MAX_FLOOR ? 'Victory!' : `${floorLabel(G.floor)} cleared`, `+${ch} health` + (G.coins.length && G.floor !== MAX_FLOOR ? ' · grab your coins!' : ''));
  if (G.floor === MAX_FLOOR) clearRun(); else saveRun('cleared');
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

function hurtPlayer(amt, src) {
  const p = G.p;
  if (p.invuln > 0 || G.dead || G.phase === 'cleared' || G.phase === 'done' || G.phase === 'pool' || G.phase === 'shop') return false;
  if (p.charm > 0) { // Shield Charm: block the hit completely
    p.charm--; p.invuln = 0.45;
    addText(p.x, p.y - p.r - 8, 'Blocked', '#a8cff5', 24);
    addRing(p.x, p.y, p.r, p.r + 22, 0.3, 'rgba(150,200,255,0.9)', 4);
    return false;
  }
  if (src && masteryTier(src) >= 3) amt *= 1 - MASTERY_GUARD;
  amt *= Math.max(0.4, 1 - gs().dr - (towerOf(G.floor) === 2 ? gs().drT2 : 0));
  amt = Math.max(1, Math.round(amt));
  p.hp -= amt; p.invuln = 0.45; p.hurtFlash = 0.35;
  if (!reduceMotion) G.shake = Math.min(G.shake + 6, 12);
  addText(p.x, p.y - p.r - 8, '-' + amt, RED, 28);
  if (navigator.vibrate) { try { navigator.vibrate(25); } catch (e) { /* ignore */ } }
  if (p.hp <= 0) playerDown();
  return true;
}
// Status effects from Tower 2 creatures
function poisonPlayer(dps, secs = 4) {
  const p = G.p; secs *= gs().statusMul;
  p.poisonDps = p.poison > 0 ? Math.max(dps, p.poisonDps || 0) : dps;
  p.poison = Math.max(p.poison || 0, secs);
  if (!(p.poisonTick > 0)) p.poisonTick = 0.5;
}
function slowPlayer(secs) { if (gs().slowImmune) return; G.p.slowT = Math.max(G.p.slowT || 0, secs * gs().statusMul); }
function updatePlayerStatus(dt) {
  const p = G.p;
  if (p.slowT > 0) p.slowT -= dt;
  if (p.poison > 0 && !G.dead) {
    p.poison -= dt; p.poisonTick -= dt;
    if (p.poisonTick <= 0) {
      p.poisonTick = 0.5;
      const dmg = Math.max(1, Math.round(p.poisonDps * 0.5));
      if (G.phase !== 'cleared' && G.phase !== 'done' && G.phase !== 'pool' && G.phase !== 'shop') {
        p.hp -= dmg;   // poison ticks ignore the short hit-invulnerability
        addText(p.x + rand(-10, 10), p.y - p.r - 4, '-' + dmg, RED, 20);
        if (Math.random() < 0.6) G.fx.push({ kind: 'bubble', x: p.x + rand(-10, 10), y: p.y, vy: -50, t: 0, life: 0.6, color: 'rgba(150,220,110,0.8)' });
        if (p.hp <= 0) playerDown();
      }
    }
  }
  if (G.ink > 0) G.ink -= dt; else G.inkStr = 0;
  // whirlpools: pull toward the center, hurt in the middle
  for (const hz of G.hazards) {
    hz.t += dt;
    const dx = hz.x - p.x, dy = hz.y - p.y, d = Math.hypot(dx, dy) || 1;
    if (d < hz.r + p.r) {
      const pull = 150 * (1 - d / (hz.r + p.r));
      p.x += (dx / d) * pull * dt; p.y += (dy / d) * pull * dt;
      hz.tick -= dt;
      if (d < hz.r * 0.55 && hz.tick <= 0) { hz.tick = 0.5; hurtPlayer(hz.dmg, hz.src); }
    }
  }
  G.hazards = G.hazards.filter((hz) => hz.t < hz.life);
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
  if (e.mini) { amt = miniDamage(e, amt, fromX, fromY); if (amt <= 0) return; }
  amt *= 1 + MASTERY_DMG[masteryTier(ixKeyOf(e))];
  if (e.boss) amt *= 1 + gs().bossPct;
  if (e.armor) amt *= 1 - e.armor;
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
  if (kb && !e.boss && !e.armor) {
    const a = Math.atan2(e.y - fromY, e.x - fromX);
    e.kx += Math.cos(a) * kb; e.ky += Math.sin(a) * kb;
  }
  if (e.type === 'slimeking' && e.hp > 0) slimeKingSplit(e);
  if (e.hp <= 0) {
    e.dead = true; G.kills++;
    dropCoins(e.x, e.y, enemyCoins(e));
    onEnemyRewards(e);
    if (e.mini) { placeChest(e.x, e.y); banner(`${ENEMY[e.type].name} defeated`, 'It left a chest behind'); }
    const ixKey = ixKeyOf(e); // Creature Index: remember every kind you've defeated
    const tierBefore = masteryTier(ixKey);
    settings.kills[ixKey] = (settings.kills[ixKey] || 0) + 1; saveSettings();
    const tierNow = masteryTier(ixKey);
    if (tierNow > tierBefore) {
      let paid = 0;
      settings.masteryPaid = settings.masteryPaid || {};
      for (let t = Math.max(tierBefore, settings.masteryPaid[ixKey] || 0); t < tierNow; t++) paid += MASTERY_SHARDS[t];
      settings.masteryPaid[ixKey] = Math.max(settings.masteryPaid[ixKey] || 0, tierNow);
      if (paid) addShards(paid, 'mastery'); else saveSettings();
      toast(`${masteryName(ixKey)} mastery: ${MASTERY_TIERS[tierNow - 1]}!`, masteryReward(tierNow, ixKey) + (paid ? ` · +${paid} shards` : ''));
    }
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

function shoot(x, y, a, speed, dmg, r = 8, color = '#e0c27a', kind = 'orb', effect = null) {
  G.projs.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r, dmg, hostile: true, life: 4, color, kind, a, effect, wob: rand(0, TAU) });
}

// ===================== Player actions =====================
function canAct() { return state === 'playing' && G && !G.dead && G.phase !== 'done'; }

function fireTrident(p, a, dmg, range) {
  const speed = 760;
  G.projs.push({ x: p.x + Math.cos(a) * p.r, y: p.y + Math.sin(a) * p.r, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
    r: 11, dmg, friendly: true, pierce: true, hit: new Set(), life: range / speed, max: range / speed, kind: 'trident', a });
}
function fireArrow(x, y, a, dmg, speed = 820, range = 460, pierce = false) {
  G.projs.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r: 8, dmg, friendly: true, pierce,
    hit: new Set(), life: (pierce ? range * 1.4 : range) / speed, kind: 'parrow', a, power: pierce });
}

function playerAttack() {
  if (!canAct()) return;
  const p = G.p, w = WEAPONS[p.weapon], ch = CHARACTERS[p.char];
  if (p.atkCd > 0 || p.dash) return;
  if (p.weapon === 'hammer' && p.hammerOut) return; // hammer is still flying back
  p.atkCd = w.rate * ch.rateMul / (1 + gs().atkSpdPct);
  const tgt = nearestEnemy(p.x, p.y, w.range + 90);
  if (tgt) p.face = Math.atan2(tgt.y - p.y, tgt.x - p.x);
  p.swingDur = Math.min(0.2, p.atkCd * 0.85); p.swing = p.swingDur; p.swingA = p.face;
  const lvl = weaponLevel(p);
  const base = w.dmg * ch.dmgMul * strMul() * weaponMul(lvl);
  const power = lvl >= WEAPON_MAX_LVL && (++p.atkCount % POWER_EVERY === 0);
  if (p.weapon === 'trident') {
    // Trident: thrown, pierces every enemy in its path; level-3 power throws 3 in a fan
    const angles = power ? [-0.24, 0, 0.24] : [0];
    for (const da of angles) fireTrident(p, p.face + da, base * rand(0.92, 1.08), w.range + 40);
    if (power) addRing(p.x, p.y, p.r, p.r + 30, 0.3, 'rgba(120,220,240,0.9)', 3);
    return;
  }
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
    p.cd1 = ch.ability.cd * gs().cdMul;
    if (gs().burst) G.buffs.burst = gs().burst; // Swift Feather (Silver+)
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
    p.cd2 = w.special.cd * gs().cdMul;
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
    } else if (id === 'tsunami') {
      // expanding wave: each enemy is hit once as the wave front reaches it; damage falls off with distance
      G.tsunamis.push({ x: p.x, y: p.y, r: p.r, max: 340, speed: 560, hit: new Set(), dmg: 150 * s * dm * weaponMul(weaponLevel(p)) });
      addRing(p.x, p.y, 10, 70, 0.35, 'rgba(220,245,255,0.95)', 8);
      for (let i = 0; i < 24; i++) { const a = rand(0, TAU), sp = rand(120, 260); G.fx.push({ kind: 'drop', x: p.x, y: p.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: rand(0.4, 0.8) }); }
      if (!reduceMotion) G.shake = Math.min(G.shake + 6, 12);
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
    const spd = p.speed * (1 + 0.12 * perk('speed')) * (p.slowT > 0 ? 0.6 : 1) * (G.buffs.swift > 0 ? 1.4 : 1) * (1 + gs().speedPct) * (G.buffs.burst > 0 ? 1.3 : 1);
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

  if (G.phase !== 'cleared' && G.phase !== 'done' && G.phase !== 'shop') {
    G.regenT += dt;
    if (G.regenT >= REGEN_EVERY / gs().regenMul) {
      G.regenT -= REGEN_EVERY / gs().regenMul;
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
  if (e.mini && updateMini(e, dt, d)) return;
  const sp = e.speed * slowFactor(e);
  let vx = dx / d, vy = dy / d;
  if (e.keep) {
    e.wob += dt * 0.6;
    if (d < e.keep - 50) { vx = -vx; vy = -vy; }
    else if (d < e.keep + 30) { const s = Math.sin(e.wob) > 0 ? 1 : -1; const tx = -vy * s, ty = vx * s; vx = tx * 0.55; vy = ty * 0.55; }
  }
  if (e.type === 'shark' && e.lunge > 0) { // mid-lunge: fast straight line
    e.lunge -= dt; e.x += e.ldx * 520 * dt; e.y += e.ldy * 520 * dt; clampToRoom(e);
    if (d < e.r + p.r && e.hitCd <= 0) { if (hurtPlayer(e.dmg * 1.3, e.type)) thornsHit(e); e.hitCd = 1.05; }
    return;
  }
  if (e.type === 'shark' && e.aimT > 0) { e.aimT -= dt; if (e.aimT <= 0) { e.lunge = 0.45; } return; }
  if (e.type === 'jelly') { e.wob += dt * 2; vx = vx * 0.6 + Math.cos(e.wob) * 0.5; vy = vy * 0.6 + Math.sin(e.wob * 1.3) * 0.5; }
  if (e.type === 'crab') { e.wob += dt * 3; const s = Math.sin(e.wob) * 0.9; const ox = -vy * s, oy = vx * s * 0.5; vx += ox; vy += oy; }
  if (e.type === 'puffer') {
    const want = d < 120 ? 1 : 0;
    e.inflate = clamp(e.inflate + (want ? dt * 3 : -dt * 1.2), 0, 1);
    e.r = e.baseR * (1 + 0.6 * e.inflate);
  }
  if (e.type === 'bat') {
    e.wob += dt * 6;
    const s = Math.sin(e.wob) * 0.75;
    const ox = -vy * s, oy = vx * s; vx += ox; vy += oy;
  }
  const spMul = e.type === 'puffer' ? 1 - 0.5 * e.inflate : 1;
  e.x += vx * sp * spMul * dt; e.y += vy * sp * spMul * dt;
  clampToRoom(e);
  if (e.type === 'shark' || e.type === 'eel') e.face = Math.atan2(vy, vx);

  if (d < e.r + p.r && e.hitCd <= 0) {
    const hit = hurtPlayer(e.dmg, e.type); e.hitCd = 1.05;
    if (hit && e.type === 'puffer') poisonPlayer(e.poisonDps);
    if (hit) thornsHit(e);
  }

  if (e.type === 'shark') {
    e.dashT -= dt;
    if (e.dashT <= 0 && d < 430 && d > 90) {
      e.dashT = rand(2.6, 3.6); e.aimT = 0.5;
      const a = Math.atan2(dy, dx); e.ldx = Math.cos(a); e.ldy = Math.sin(a); e.face = a;
      G.tele.push({ type: 'line', x: e.x, y: e.y, a, len: 260, w: e.r * 1.6, t: 0, dur: 0.5, dmg: 0 });
    }
  } else if (e.type === 'jelly') {
    e.shockT -= dt;
    if (e.shockT <= 0 && d < 220) {
      e.shockT = rand(3.2, 4.2);
      G.tele.push({ type: 'circle', x: e.x, y: e.y, r: 95, t: 0, dur: 0.85, dmg: Math.round(e.dmg * 1.5), style: 'shock', onHit: () => slowPlayer(1.2) });
    }
  } else if (e.type === 'squid') {
    e.shootT -= dt;
    if (e.shootT <= 0 && d < 520) { // ink splat
      shoot(e.x, e.y, Math.atan2(dy, dx), 250, e.dmg, 11, '#2e2236', 'inksplat', 'ink');
      e.shootT = rand(1.9, 2.7);
    }
    e.inkT = (e.inkT ?? rand(3, 6)) - dt;
    if (e.inkT <= 0 && d < 340) { // squirt an ink cloud: the view goes dark around you for a moment
      e.inkT = rand(7, 9);
      if (!gs().inkImmune) { G.ink = Math.max(G.ink, 2.4 * gs().statusMul); G.inkStr = Math.max(G.inkStr || 0, 0.65); }
      for (let i = 0; i < 8; i++) G.fx.push({ kind: 'inkpuff', x: e.x + rand(-26, 26), y: e.y + rand(-26, 26), r: rand(18, 34), t: 0, life: rand(0.9, 1.4) });
    }
  } else if (e.type === 'eel') {
    e.shootT -= dt;
    if (e.shootT <= 0 && d < 560) {
      shoot(e.x, e.y, Math.atan2(dy, dx), 300, e.dmg, 7, '#e8e07a', 'zapbolt', 'slow');
      e.shootT = rand(2.0, 2.8);
    }
  }

  if (e.type === 'archer') {
    e.shootT -= dt;
    if (e.shootT <= 0 && d < 560) {
      shoot(e.x, e.y, Math.atan2(dy, dx), 270, e.dmg, 6, '#d9c48a', 'arrow');
      e.shootT = rand(1.8, 2.6);
    }
  } else if (e.type === 'healer' || e.type === 'seahorse') {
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
      if (any) addRing(e.x, e.y, e.r, 200, 0.5, e.type === 'seahorse' ? 'rgba(130,220,230,0.7)' : 'rgba(130,220,150,0.7)', 3);
    }
  }
}

function updateBoss(b, dt) {
  const p = G.p;
  const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1;
  if (d < b.r + p.r && b.hitCd <= 0) { if (hurtPlayer(b.dmg, ixKeyOf(b))) thornsHit(b); b.hitCd = 0.9; }

  if (b.charging) {
    const step = 720 * dt * (b.slow > 0 ? 0.6 : 1);
    b.x += b.cdx * step; b.y += b.cdy * step; b.chargeLeft -= step;
    const hitWall = b.x <= b.r || b.y <= b.r || b.x >= ROOM.w - b.r || b.y >= ROOM.h - b.r;
    clampToRoom(b);
    if (b.chargeLeft <= 0 || hitWall) {
      b.charging = false;
      if (b.afterCharge) { const f = b.afterCharge; b.afterCharge = null; f(); }
      if (hitWall) { addRing(b.x, b.y, b.r, b.r * 2, 0.35, 'rgba(200,180,150,0.8)', 4); if (!reduceMotion) G.shake = Math.min(G.shake + 5, 12); }
    }
    return;
  }
  if (b.boltsLeft > 0) {
    b.boltT -= dt;
    if (b.boltT <= 0) {
      b.boltsLeft--; b.boltT = 0.22;
      const bo = b.boltHead != null ? hydraHead(b, b.boltHead) : b;
      shoot(bo.x, bo.y, Math.atan2(p.y - bo.y, p.x - bo.x) + rand(-0.08, 0.08), 360, b.projDmg, 8, '#efe68a', 'zapbolt', 'slow');
    }
  }
  if (b.lock > 0) { b.lock -= dt; return; }
  if (b.windup > 0) {
    b.windup -= dt;
    if (b.windup <= 0) {
      if (b.headAttacks) { b.headAttacks.forEach((k, i) => bossAttack(b, k, i)); b.headAttacks = null; }
      else bossAttack(b, b.pending);
    }
    return;
  }
  if (b.final && !b.enraged && b.hp < b.maxHp * 0.5) {
    b.enraged = true; b.interval *= 0.75; b.speed *= 1.2;
    banner('The Leviathan is enraged!', 'It attacks faster now');
    addRing(b.x, b.y, b.r, b.r * 4, 0.8, 'rgba(120,200,240,0.9)', 8);
  }
  const sp = Math.min(b.speed, BOSS_SPEED_CAP) * slowFactor(b);
  if (d > b.r + p.r + 6) { b.x += (dx / d) * sp * dt; b.y += (dy / d) * sp * dt; }
  b.face = Math.atan2(dy, dx);
  clampToRoom(b);
  b.atkT -= dt * (b.slow > 0 ? 0.6 : 1);
  if (b.atkT <= 0) {
    b.pending = b.attacks[b.ai++ % b.attacks.length];
    b.windup = ['slam', 'rain', 'shockrain', 'whirlpool', 'tidal'].includes(b.pending) ? 0.25 : 0.55;
    b.atkT = b.interval;
    b.headAttacks = null;
    if (b.shape === 'hydra' && !MOVING_ATTACKS.includes(b.pending)) {
      const pool = b.attacks.filter((k) => !MOVING_ATTACKS.includes(k));
      const picks = [];
      while (picks.length < 3 && pool.length) picks.push(pool.splice(randi(0, pool.length - 1), 1)[0]);
      b.headAttacks = picks; b.windup = 0.65; // a little longer: three heads light up so you can read what's coming
    }
  }
}

function bossAttack(b, kind, head = null) {
  const p = G.p;
  const o = head != null ? hydraHead(b, head) : b; // origin: a Leviathan head, or the boss itself
  const aim = Math.atan2(p.y - o.y, p.x - o.x);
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
    for (let i = 0; i < n; i++) shoot(o.x, o.y, off + (i / n) * TAU, 210, b.projDmg, 9, '#e0a070');
  } else if (kind === 'spray') {
    for (let i = -2; i <= 2; i++) shoot(o.x, o.y, aim + i * 0.2, 260, b.projDmg, 9, '#d8b0e0');
  } else if (kind === 'bubbles') {
    for (let i = 0; i < 7; i++) shoot(o.x, o.y, aim + rand(-0.9, 0.9), rand(110, 170), b.projDmg, 15, 'rgba(200,235,255,0.55)', 'bubble');
  } else if (kind === 'poisonspray') {
    for (let i = -3; i <= 3; i++) shoot(o.x, o.y, aim + i * 0.16, 250, Math.round(b.projDmg * 0.8), 9, '#8fd06a', 'orb', 'poison');
  } else if (kind === 'bolts') {
    b.boltsLeft = 3; b.boltT = 0; b.boltHead = head;
  } else if (kind === 'shockrain') {
    for (let i = 0; i < 5; i++) {
      const x = clamp(p.x + (i === 0 ? 0 : rand(-220, 220)), 40, ROOM.w - 40);
      const y = clamp(p.y + (i === 0 ? 0 : rand(-220, 220)), 40, ROOM.h - 40);
      G.tele.push({ type: 'circle', x, y, r: 70, t: 0, dur: 0.95 + i * 0.15, dmg: Math.round(b.aoeDmg * 0.7), style: 'shock', onHit: () => slowPlayer(1.2) });
    }
  } else if (kind === 'ink') {
    if (!gs().inkImmune) { G.ink = 3.2 * gs().statusMul; G.inkStr = 0.92; }
    for (let i = 0; i < 10; i++) G.fx.push({ kind: 'inkpuff', x: o.x + rand(-40, 40), y: o.y + rand(-40, 40), r: rand(30, 60), t: 0, life: rand(1, 1.6) });
    for (let i = -2; i <= 2; i++) shoot(o.x, o.y, aim + i * 0.22, 240, b.projDmg, 9, '#3a2e3e');
  } else if (kind === 'whirlpool') {
    const x = clamp(p.x, 120, ROOM.w - 120), y = clamp(p.y, 120, ROOM.h - 120), dmg = Math.round(b.aoeDmg * 0.45);
    G.tele.push({ type: 'circle', x, y, r: 140, t: 0, dur: 1.0, dmg: 0, style: 'water',
      onDone: () => { if (G) G.hazards.push({ x, y, r: 140, t: 0, life: 3.2, tick: 0, dmg }); } });
  } else if (kind === 'tidal') {
    const vertical = Math.random() < 0.5, c = vertical ? p.x : p.y;
    G.tele.push({ type: 'band', vertical, c, half: 70, t: 0, dur: 1.15, dmg: b.aoeDmg });
  } else if (kind === 'charge2') {
    b.extraCharges = 1;
    bossAttack(b, 'charge');
  } else if (kind === 'charge') {
    const len = 520;
    b.lock = 0.8;
    G.tele.push({
      type: 'line', x: b.x, y: b.y, a: aim, len, w: b.r * 2, t: 0, dur: 0.8, dmg: 0,
      onDone: () => {
        if (b.dead) return;
        b.charging = true; b.cdx = Math.cos(aim); b.cdy = Math.sin(aim); b.chargeLeft = len; b.hitCd = 0;
        b.afterCharge = b.extraCharges > 0 ? () => { b.extraCharges--; bossAttack(b, 'charge'); } : null;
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
      if (pr.kind === 'bubble') { pr.wob += dt * 4; pr.x += Math.cos(pr.wob) * 30 * dt; pr.y += Math.sin(pr.wob * 0.7) * 30 * dt; }
      if (Math.hypot(pr.x - p.x, pr.y - p.y) < pr.r + p.r - 2) {
        const hit = hurtPlayer(pr.dmg, pr.src); pr.life = 0;
        if (hit && pr.effect === 'poison') poisonPlayer(Math.max(3, Math.round(pr.dmg * 0.3)));
        if (hit && pr.effect === 'slow') slowPlayer(1.2);
        if (pr.effect === 'ink') { // splat: a short smear of ink over your view
          G.ink = Math.max(G.ink, 1.2); G.inkStr = Math.max(G.inkStr || 0, 0.55);
          for (let i = 0; i < 5; i++) G.fx.push({ kind: 'inkpuff', x: pr.x + rand(-14, 14), y: pr.y + rand(-14, 14), r: rand(10, 18), t: 0, life: 0.7 });
        }
        if (pr.kind === 'bubble') addRing(pr.x, pr.y, pr.r, pr.r * 2, 0.3, 'rgba(200,235,255,0.8)', 2);
      }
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

function updateTsunamis(dt) {
  for (const w of G.tsunamis) {
    w.r += w.speed * dt;
    const k = Math.min(1, w.r / w.max);
    for (const e of G.enemies) {
      if (e.dead || w.hit.has(e)) continue;
      const d = Math.hypot(e.x - w.x, e.y - w.y);
      if (d < w.r + e.r) {
        w.hit.add(e);
        const fall = Math.max(0.2, 1 - Math.min(1, d / w.max)); // 100% at the center down to 20% at the edge
        hitEnemy(e, w.dmg * fall, w.x, w.y, 420 * fall);
        for (let i = 0; i < 4; i++) G.fx.push({ kind: 'drop', x: e.x, y: e.y, vx: rand(-90, 90), vy: rand(-140, -40), t: 0, life: 0.5 });
      }
    }
    w.done = k >= 1;
  }
  G.tsunamis = G.tsunamis.filter((w) => !w.done);
}

function updateTele(dt) {
  const p = G.p;
  for (const t of G.tele) {
    t.t += dt;
    if (t.t >= t.dur) {
      if (t.type === 'circle') {
        if (Math.hypot(p.x - t.x, p.y - t.y) < t.r + p.r * 0.5 && t.dmg) { if (hurtPlayer(t.dmg, t.src) && t.onHit) t.onHit(); }
        if (t.style === 'shock') {
          addRing(t.x, t.y, t.r * 0.3, t.r * 1.05, 0.3, 'rgba(220,190,255,0.95)', 4);
          for (let i = 0; i < 4; i++) G.fx.push({ kind: 'zap', x: t.x, y: t.y, x2: t.x + Math.cos(i * 1.6) * t.r, y2: t.y + Math.sin(i * 1.6) * t.r, t: 0, life: 0.2, seed: Math.random() });
        } else if (t.style === 'water') {
          addRing(t.x, t.y, t.r * 0.4, t.r * 1.1, 0.4, 'rgba(150,210,245,0.9)', 6);
        } else {
          addRing(t.x, t.y, t.r * 0.4, t.r * 1.1, 0.35, 'rgba(230,120,90,0.9)', 5);
          puff(t.x, t.y, towerOf(G.floor) === 2 ? '#c9b88e' : '#8a7a6a', 6);
        }
      } else if (t.type === 'band') {
        const inside = t.vertical ? Math.abs(p.x - t.c) < t.half + p.r * 0.5 : Math.abs(p.y - t.c) < t.half + p.r * 0.5;
        if (inside) hurtPlayer(t.dmg, t.src);
        G.fx.push({ kind: 'tide', c: t.c, half: t.half, vertical: t.vertical, t: 0, life: 0.6 });
        if (!reduceMotion) G.shake = Math.min(G.shake + 6, 12);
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
    if (!G.runCleared) { G.runCleared = true; clearRun(); }
    if (G.deadT <= 0) showOver();
    return;
  }
  updatePlayer(dt);
  updatePhase(dt);
  updateSpawns(dt);
  for (const e of G.enemies) {
    if (e.dead) continue;
    const np = G.projs.length, nt = G.tele.length, nh = G.hazards.length;
    updateEnemy(e, dt);
    const k = ixKeyOf(e);
    for (let i = np; i < G.projs.length; i++) if (G.projs[i].hostile && !G.projs[i].src) G.projs[i].src = k;
    for (let i = nt; i < G.tele.length; i++) if (!G.tele[i].src) G.tele[i].src = k;
    for (let i = nh; i < G.hazards.length; i++) if (!G.hazards[i].src) G.hazards[i].src = k;
  }
  separate();
  for (const e of G.enemies) if (!e.dead) clampToRoom(e);
  updateProjs(dt);
  updateTsunamis(dt);
  updateTele(dt);
  updateCoins(dt);
  updateChests(dt);
  updateTraps(dt);
  updateBombs(dt);
  updateBuffs(dt);
  updatePlayerStatus(dt);
  updateFx(dt);
  G.enemies = G.enemies.filter((e) => !e.dead);
  const k = 1 - Math.exp(-8 * dt);
  G.cam.x = lerp(G.cam.x, G.p.x, k);
  G.cam.y = lerp(G.cam.y, G.phase === 'shop' ? shopCamY() : G.p.y, k);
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

function drawTridentShape(g, x, y, a, len, alpha, glow) {
  g.save(); g.translate(x, y); g.rotate(a); g.globalAlpha = alpha; g.lineCap = 'round';
  if (glow) { g.strokeStyle = 'rgba(120,220,240,0.35)'; g.lineWidth = 12; g.beginPath(); g.moveTo(-len * 0.5, 0); g.lineTo(len * 0.5, 0); g.stroke(); }
  g.strokeStyle = '#2b3a40'; g.lineWidth = 6; g.beginPath(); g.moveTo(-len * 0.5, 0); g.lineTo(len * 0.36, 0); g.stroke();
  g.strokeStyle = '#d9b45a'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(-len * 0.5, 0); g.lineTo(len * 0.36, 0); g.stroke();
  // three prongs
  g.strokeStyle = '#bfe8f0'; g.lineWidth = 3.5;
  g.beginPath(); g.moveTo(len * 0.3, -8); g.lineTo(len * 0.3, 8); g.stroke();
  g.beginPath(); g.moveTo(len * 0.3, 0); g.lineTo(len * 0.56, 0); g.stroke();
  g.beginPath(); g.moveTo(len * 0.3, -8); g.lineTo(len * 0.48, -8); g.stroke();
  g.beginPath(); g.moveTo(len * 0.3, 8); g.lineTo(len * 0.48, 8); g.stroke();
  g.fillStyle = '#e8fbff';
  for (const [px, py] of [[len * 0.6, 0], [len * 0.52, -8], [len * 0.52, 8]]) { g.beginPath(); g.moveTo(px, py); g.lineTo(px - 6, py - 3); g.lineTo(px - 6, py + 3); g.closePath(); g.fill(); }
  g.restore();
}
function drawTridentHeld(p) {
  const w = WEAPONS.trident, max = w.rate * CHARACTERS[p.char].rateMul;
  const ready = 1 - Math.min(1, p.atkCd / Math.max(max, 0.01)); // re-forms out of water after each throw
  const a = p.face + (p.swing > 0 ? 0 : 0.55);
  drawTridentShape(ctx, p.x + Math.cos(a) * (p.r + 10), p.y + Math.sin(a) * (p.r + 10), a, 54, 0.25 + 0.75 * ready, ready >= 1);
}
function drawTridentProj(pr) {
  const a = Math.atan2(pr.vy, pr.vx);
  // water trail
  ctx.strokeStyle = 'rgba(150,215,240,0.45)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(pr.x - Math.cos(a) * 60, pr.y - Math.sin(a) * 60); ctx.lineTo(pr.x, pr.y); ctx.stroke();
  if (Math.random() < 0.5) G.fx.push({ kind: 'drop', x: pr.x, y: pr.y, vx: rand(-40, 40), vy: rand(-40, 40), t: 0, life: 0.35 });
  drawTridentShape(ctx, pr.x, pr.y, a, 58, 1, true);
}
function drawTsunami(w) {
  const k = Math.min(1, w.r / w.max), a = 1 - k * 0.8;
  ctx.save();
  ctx.globalAlpha = a;
  const g = ctx.createRadialGradient(w.x, w.y, Math.max(1, w.r - 46), w.x, w.y, w.r + 8);
  g.addColorStop(0, 'rgba(40,120,180,0)'); g.addColorStop(0.6, 'rgba(60,150,210,0.55)'); g.addColorStop(1, 'rgba(200,240,255,0.9)');
  ctx.fillStyle = g; circle(ctx, w.x, w.y, w.r + 8); ctx.fill();
  // foamy crest
  ctx.strokeStyle = 'rgba(245,252,255,0.95)'; ctx.lineWidth = 5;
  ctx.beginPath();
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * TAU, rr = w.r + Math.sin(t * 9 + clock * 12) * 6;
    const x = w.x + Math.cos(t) * rr, y = w.y + Math.sin(t) * rr;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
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
  if (p.weapon === 'trident') { drawTridentHeld(p); return; }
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
  const pl = G.pool;
  if (pl && pl.used && pl.healT < pl.healDur) {
    const k = pl.healT / pl.healDur;
    // column of light and a spiral of green rings climbing the player
    const col = ctx.createLinearGradient(p.x, p.y - 120, p.x, p.y + p.r);
    col.addColorStop(0, 'rgba(170,255,225,0)'); col.addColorStop(1, 'rgba(170,255,225,0.45)');
    ctx.fillStyle = col; ctx.fillRect(p.x - p.r - 6, p.y - 120, (p.r + 6) * 2, 120 + p.r);
    for (let i = 0; i < 3; i++) {
      const u = (clock * 0.9 + i / 3) % 1;
      ctx.strokeStyle = `rgba(150,255,210,${0.8 * (1 - u)})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(p.x, p.y + p.r * 0.6 - u * 70, p.r + 8, (p.r + 8) * 0.35, 0, 0, TAU); ctx.stroke();
    }
    // progress ring
    ctx.strokeStyle = 'rgba(120,240,190,0.95)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 12, -Math.PI / 2, -Math.PI / 2 + TAU * k); ctx.stroke();
  }
  if (p.poison > 0) { ctx.strokeStyle = `rgba(140,215,90,${0.55 + 0.3 * Math.sin(clock * 8)})`; ctx.lineWidth = 3; circle(ctx, p.x, p.y, p.r + 3); ctx.stroke(); }
  if (p.slowT > 0) { ctx.strokeStyle = 'rgba(200,170,255,0.8)'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]); circle(ctx, p.x, p.y, p.r + 7); ctx.stroke(); ctx.setLineDash([]); }
  if (p.shield > 0) {
    ctx.fillStyle = 'rgba(200,215,235,0.16)'; circle(ctx, p.x, p.y, p.r + 12); ctx.fill();
    ctx.strokeStyle = `rgba(210,225,245,${0.5 + 0.4 * Math.sin(clock * 10)})`; ctx.lineWidth = 3; ctx.stroke();
  } else if (p.invuln > 0 && !p.dash && Math.floor(clock * 20) % 2 === 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; circle(ctx, p.x, p.y, p.r + 4); ctx.stroke();
  }
}

function drawEnemy(e) {
  shadowAt(e.x, e.y, e.r);
  const face = e.portraitFace ?? Math.atan2(G.p.y - e.y, G.p.x - e.x);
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
  } else if (e.mini) {
    drawMini(e, face, col);
  } else if (drawOceanEnemy(e, face, col)) {
    // drawn above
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
  if (e.mini && !e.portraitFace) drawMiniBar(e);
  else if (!e.boss && !e.mini && e.hp < e.maxHp) {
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
  if (b.shape) { drawOceanBoss(b, face, col); return; }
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
  if (t.type === 'circle' && t.style === 'water') {
    ctx.fillStyle = 'rgba(80,160,220,0.16)'; circle(ctx, t.x, t.y, t.r); ctx.fill();
    ctx.strokeStyle = 'rgba(160,215,250,0.9)'; ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]); ctx.lineDashOffset = -clock * 40; circle(ctx, t.x, t.y, t.r); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(160,215,250,0.6)'; circle(ctx, t.x, t.y, t.r * (1 - k)); ctx.stroke();
  } else if (t.type === 'circle') {
    const shock = t.style === 'shock';
    ctx.fillStyle = 'rgba(200,60,50,0.16)'; circle(ctx, t.x, t.y, t.r); ctx.fill();
    ctx.fillStyle = shock ? 'rgba(180,90,200,0.34)' : 'rgba(205,70,55,0.34)'; circle(ctx, t.x, t.y, t.r * k); ctx.fill();
    ctx.strokeStyle = shock ? 'rgba(220,120,240,0.9)' : 'rgba(235,95,80,0.85)'; ctx.lineWidth = 3; circle(ctx, t.x, t.y, t.r); ctx.stroke();
  } else if (t.type === 'band') {
    const x = t.vertical ? t.c - t.half : 0, y = t.vertical ? 0 : t.c - t.half;
    const w = t.vertical ? t.half * 2 : ROOM.w, h = t.vertical ? ROOM.h : t.half * 2;
    ctx.fillStyle = 'rgba(200,60,50,0.14)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(205,70,55,0.30)';
    if (t.vertical) ctx.fillRect(x, 0, w, ROOM.h * k); else ctx.fillRect(0, y, ROOM.w * k, h);
    ctx.strokeStyle = 'rgba(235,95,80,0.85)'; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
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
  if (pr.kind === 'bubble') {
    ctx.fillStyle = 'rgba(190,230,255,0.25)'; circle(ctx, pr.x, pr.y, pr.r); ctx.fill();
    ctx.strokeStyle = 'rgba(235,250,255,0.9)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.strokeStyle = 'rgba(235,95,80,0.6)'; ctx.lineWidth = 1.5; circle(ctx, pr.x, pr.y, pr.r + 3); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; circle(ctx, pr.x - pr.r * 0.35, pr.y - pr.r * 0.35, pr.r * 0.22); ctx.fill();
    return;
  }
  if (pr.kind === 'inksplat') {
    ctx.fillStyle = '#2e2236';
    circle(ctx, pr.x, pr.y, pr.r); ctx.fill();
    for (let i = 0; i < 4; i++) { const a = i * 1.6 + pr.wob; circle(ctx, pr.x + Math.cos(a) * pr.r * 0.9, pr.y + Math.sin(a) * pr.r * 0.9, pr.r * 0.4); ctx.fill(); }
    ctx.strokeStyle = 'rgba(235,95,80,0.7)'; ctx.lineWidth = 2; circle(ctx, pr.x, pr.y, pr.r + 3); ctx.stroke();
    ctx.fillStyle = 'rgba(200,170,230,0.5)'; circle(ctx, pr.x - pr.r * 0.35, pr.y - pr.r * 0.35, pr.r * 0.25); ctx.fill();
    return;
  }
  if (pr.kind === 'zapbolt') {
    const a = Math.atan2(pr.vy, pr.vx);
    ctx.strokeStyle = 'rgba(240,230,130,0.95)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(pr.x, pr.y);
    for (let k = 1; k <= 4; k++) ctx.lineTo(pr.x - Math.cos(a) * k * 6 + Math.sin(clock * 40 + k) * 4, pr.y - Math.sin(a) * k * 6 + Math.cos(clock * 40 + k) * 4);
    ctx.stroke();
    ctx.fillStyle = '#fff6b0'; circle(ctx, pr.x, pr.y, pr.r * 0.8); ctx.fill();
    return;
  }
  if (pr.kind === 'trident') { drawTridentProj(pr); return; }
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
  if (f.kind === 'spark') {
    ctx.globalAlpha = 1 - k; ctx.fillStyle = '#d8ffe8';
    circle(ctx, f.x, f.y + f.vy * f.t, 3 * (1 - k * 0.5)); ctx.fill(); ctx.globalAlpha = 1; return;
  }
  if (f.kind === 'bubble') {
    ctx.globalAlpha = 1 - k; ctx.strokeStyle = f.color; ctx.lineWidth = 2;
    circle(ctx, f.x, f.y + f.vy * f.t, 4); ctx.stroke(); ctx.globalAlpha = 1; return;
  }
  if (f.kind === 'drop') {
    ctx.globalAlpha = (1 - k) * 0.8; ctx.fillStyle = '#bfe8ff';
    circle(ctx, f.x + f.vx * f.t, f.y + f.vy * f.t, 2.5); ctx.fill(); ctx.globalAlpha = 1; return;
  }
  if (f.kind === 'inkpuff') {
    ctx.globalAlpha = 0.7 * (1 - k); ctx.fillStyle = '#1e1426';
    circle(ctx, f.x, f.y, f.r * (1 + k)); ctx.fill(); ctx.globalAlpha = 1; return;
  }
  if (f.kind === 'tide') {
    ctx.globalAlpha = 1 - k;
    const x = f.vertical ? f.c - f.half : 0, y = f.vertical ? 0 : f.c - f.half;
    const w = f.vertical ? f.half * 2 : ROOM.w, h = f.vertical ? ROOM.h : f.half * 2;
    ctx.fillStyle = 'rgba(90,170,220,0.55)'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(240,252,255,0.9)'; ctx.lineWidth = 5;
    ctx.beginPath();
    if (f.vertical) for (let yy = 0; yy <= ROOM.h; yy += 20) ctx.lineTo(f.c + Math.sin(yy / 30 + clock * 8) * f.half * 0.8, yy);
    else for (let xx = 0; xx <= ROOM.w; xx += 20) ctx.lineTo(xx, f.c + Math.sin(xx / 30 + clock * 8) * f.half * 0.8);
    ctx.stroke(); ctx.globalAlpha = 1; return;
  }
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
    drawPool(G.pool);
    if (G.shop) drawShop();
    for (const tr of G.traps) drawTrap(tr);
    for (const c of G.chests) drawChest(c);
    drawCoins();
    for (const hz of G.hazards) drawHazard(hz);
    for (const t of G.tele) drawTele(t);
    for (const s of G.spawns) drawSpawn(s);
    const sorted = G.enemies.filter((e) => !e.dead).sort((a, b) => a.y - b.y);
    for (const e of sorted) drawEnemy(e);
    drawPlayer();
    for (const b of G.bombs) drawBomb(b);
    for (const pr of G.projs) drawProj(pr);
    for (const w of G.tsunamis) drawTsunami(w);
    for (const f of G.fx) drawFx(f);
  }
  ctx.restore();
  if (G && G.ink > 0) { // Inkmaw / Kraken ink: dark water everywhere except a small circle around you
    const px = (G.p.x - cx) * scale + ox + sx, py = (G.p.y - cy) * scale + oy + sy;
    const str = G.inkStr || 0.92, heavy = str > 0.85;
    const ig = ctx.createRadialGradient(px, py, (heavy ? 70 : 105) * scale, px, py, (heavy ? 240 : 290) * scale);
    const a = Math.min(1, G.ink) * str;
    ig.addColorStop(0, 'rgba(18,10,24,0)'); ig.addColorStop(1, `rgba(18,10,24,${a})`);
    ctx.fillStyle = ig; ctx.fillRect(0, 0, W, H);
  }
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
  setIf('poison', p.poison > 0, (v) => hpFill.classList.toggle('poisoned', v));
  const rg = Math.round((G.regenT / REGEN_EVERY) * 100);
  setIf('rg', rg, () => { regenFill.style.width = rg + '%'; });
  let info = towerOf(G.floor) === 2 ? `T2 · Floor ${localFloor(G.floor)}/${TOWER_FLOORS}` : `Floor ${G.floor} / ${TOWER_FLOORS}`;
  if (G.phase === 'pool') info = 'Tower 2 · Pool of Life';
  if (G.phase === 'shop') info = 'The Shop';
  if (G.draft) info = 'Tower 2 start';
  if (G.phase === 'waves' || G.phase === 'intro') info += ` · Wave ${Math.max(1, G.wave)}/${G.waves}`;
  else if (G.phase === 'boss') info += ' · Boss';
  else if ((G.phase === 'cleared' || G.phase === 'done') && G.phase !== 'shop') info += ' · Cleared';
  setIf('info', info, (v) => { floorInfo.textContent = v; });
  for (const b of G.bosses) if (b._bar) b._bar.style.width = Math.max(0, (b.hp / b.maxHp) * 100) + '%';
  const ch = CHARACTERS[p.char], w = WEAPONS[p.weapon];
  setIf('ranged', !!w.ranged && p.weapon !== 'trident', (v) => document.body.classList.toggle('ranged', v));
  setIf('trident', p.weapon === 'trident', (v) => document.body.classList.toggle('trident', v));
  updateAbilityButton(btnA1, p.cd1, ch.ability.cd, ch.ability.label);
  updateAbilityButton(btnA2, p.cd2, w.special.cd, w.special.label);
  btnA1.setAttribute('aria-label', `${ch.ability.name} (crawler ability)`);
  btnA2.setAttribute('aria-label', `${w.special.name} (weapon ability)`);
  updateChips();
  updateItemButton();
  updateShopPanel();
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
const screens = ['menu', 'confirmNew', 'customize', 'notes', 'index', 'gear', 'pause', 'clear', 'perks', 'tower', 'over', 'win'];
let gapReset = false; // set when play (re)starts, so time spent building a floor isn't mistaken for a covered screen
function setState(s) {
  state = s;
  if (s === 'playing') gapReset = true;
  if (s !== 'playing' && s !== 'paused') { const t = document.getElementById('toast'); if (t) t.classList.remove('show'); }
  for (const id of screens) $('#' + id).classList.toggle('show', id === s || (s === 'paused' && id === 'pause'));
  if (s === 'paused') $('#perkList').textContent = perkSummary();
  const inGame = s === 'playing' || s === 'paused' || s === 'clear' || s === 'perks';
  if (s === 'tower') hideBanner();
  $('#hud').classList.toggle('hidden', !inGame);
  $('#controls').classList.toggle('hidden', s !== 'playing');
  if (s !== 'playing') releaseInputs();
  if (s === 'menu' || s === 'customize' || s === 'clear' || s === 'perks') hideBanner();
}

function goMenu() {
  G = null; buildFloor(1); rebuildBossBars(); updateMenuBest(); updateContinueUI(); updateTowerPick();
  setState('menu');
  applyUpdateIfSafe();
}

function fmtTime(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; }

function showOver() {
  clearRun();
  $('#overSub').textContent = `You fell on ${floorLabelLong(G.floor)}.`;
  $('#overStats').textContent = `Enemies defeated: ${G.kills} · Coins: ${G.p.coins || 0} · Time: ${fmtTime(G.time)}`;
  fillRunRewards($('#overRewards'));
  setState('over');
}
function showWin() {
  clearRun();
  $('#winSub').textContent = `You defeated the ${BOSSES2[TOWER_FLOORS].name} on Tower 2, Floor 10.`;
  $('#winStats').textContent = `Enemies defeated: ${G.kills} · Time: ${fmtTime(G.time)} · Health left: ${Math.ceil(G.p.hp)}`;
  fillRunRewards($('#winRewards'));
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
  const opts = Object.keys(WEAPONS).filter((k) => k !== cur && weaponAvailable(k));
  G.drop = opts[randi(0, opts.length - 1)];
  const p = G.p, cl = weaponLevel(p, cur), nl = weaponLevel(p, G.drop);
  const eff = (k, l) => ({ ...WEAPONS[k], dmg: Math.round(WEAPONS[k].dmg * weaponMul(l)) });
  const cw = eff(cur, cl), nw = eff(G.drop, nl);
  const lvTag = (l) => (l > 1 ? ` <span class="wlv">Lv ${l}</span>` : '');
  $('#clearTitle').textContent = `Floor ${G.floor} cleared!`;
  $('#clearSub').textContent = `Health: ${Math.ceil(G.p.hp)} / ${G.p.maxHp}`;
  $('#dropText').innerHTML = G.drop === 'trident' && !G.p.seenTrident ? `The boss dropped a <b>${nw.name}</b>. New Tower 2 weapon!` : `The boss dropped a <b>${nw.name}</b>.`;
  if (G.drop === 'trident') G.p.seenTrident = true;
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
  saveRun('perks');
  showPerks();
}

function showPerks() {
  const p = G.p;
  const pool = Object.keys(PERKS).filter((id) => (p.perks[id] || 0) < PERKS[id].max);
  // Upgrade cards: one for the weapon you hold, plus one for a random other weapon,
  // so upgrading a weapon you don't have yet gives a reason to hope a boss drops it.
  if (weaponLevel(p) < WEAPON_MAX_LVL) pool.push('wup:' + p.weapon);
  const others = Object.keys(WEAPONS).filter((k) => k !== p.weapon && weaponAvailable(k) && weaponLevel(p, k) < WEAPON_MAX_LVL);
  if (others.length) pool.push('wup:' + others[randi(0, others.length - 1)]);
  const picks = [];
  while (picks.length < gs().cards && pool.length) picks.push(pool.splice(randi(0, pool.length - 1), 1)[0]);
  G.perkChoices = picks;
  G.perkDouble = {};
  for (const id of picks) {
    const isW = id.startsWith('wup:');
    const lvl = isW ? weaponLevel(p, id.slice(4)) : p.perks[id] || 0;
    const max = isW ? WEAPON_MAX_LVL : PERKS[id].max;
    if (lvl + 2 <= max && (forceRainbow || Math.random() < RAINBOW_CHANCE * gs().rainbowMul)) G.perkDouble[id] = true;
  }
  const drafting = !!G.draft;
  $('#perksTitle').textContent = drafting ? 'Tower 2 start' : 'Choose a Power-up';
  $('#perksSub').textContent = drafting ? `Power-up ${T2_START_PICKS - G.draft + 1} of ${T2_START_PICKS}. Pick one, or let the game pick the rest.` : 'Pick one to take to the next floor.';
  $('#perksRandom').classList.toggle('hidden', !drafting);
  $('#perksReroll').classList.toggle('hidden', !(p.rerolls > 0));
  $('#perksReroll').textContent = `Reroll cards (${p.rerolls || 0} left)`;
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
  if (G.draft) {
    G.draft--;
    if (G.draft > 0) { saveRun('perks'); showPerks(); return; }
    G.draft = 0; p.coins = T2_START_COINS; G.fromDraft = true;
    enterShop(); return;
  }
  if (G.floor === TOWER_FLOORS) { enterShop(); return; }
  startFloor(G.floor + 1);
  setState('playing');
}

function perkSummary() {
  if (!G) return '';
  const parts = Object.entries(G.p.perks).filter(([, l]) => l > 0)
    .map(([id, l]) => PERKS[id].max === 1 ? PERKS[id].name : `${PERKS[id].name} ${l}`);
  for (const [k, l] of Object.entries(G.p.wlvl)) if (l > 1) parts.push(`${WEAPONS[k].name} Lv ${l}`);
  let txt = parts.length ? 'Power-ups: ' + parts.join(' · ') : 'No power-ups yet';
  const p = G.p, extra = [`Coins: ${p.coins || 0}`];
  if (p.bag.length) extra.push('Bag: ' + p.bag.map((b) => `${ITEMS[b.id].name.replace(/s$/, '')} ×${b.n}`).join(', '));
  if (p.passives.phoenix) extra.push('Phoenix Feather');
  return txt + '\n' + extra.join(' · ');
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
    b.addEventListener('click', () => { viewKey = key; buildCustomize(); }); // view only; the Select button chooses
    tiles.appendChild(b);
    drawPreview(cv, key, 52);
  }
  const ch = CHARACTERS[viewKey], open = isUnlocked(viewKey);
  const tag = !open ? `<span class="ci-tag lock">Locked · Floor ${ch.unlockFloor}</span>`
    : settings.char === viewKey ? '<span class="ci-tag on">Selected</span>'
    : `<button class="ci-select" id="selectCrawler">Select</button>`;
  const stats = Object.entries(ch.stats)
    .map(([k, v]) => `<div class="ci-stat"><span>${k}</span><b>${dots(v)}</b></div>`).join('');
  $('#classInfo').innerHTML = `
    <div class="ci-head"><span class="ci-name">${ch.name}</span>${tag}</div>
    <div class="ci-stats">${stats}<div class="ci-stat"><span>Weapon</span><b class="w">${WEAPONS[ch.weapon].name}</b></div></div>
    <div class="ci-ab"><b>${ch.ability.name}</b> (${ch.ability.cd}s): ${ch.ability.desc}</div>`;
  const sel = $('#selectCrawler');
  if (sel) sel.addEventListener('click', () => { settings.char = viewKey; saveSettings(); buildCustomize(); });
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
  for (const b of [btnAtk, btnA1, btnA2, $('#btnItem')]) b.classList.remove('pressed');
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
  if (state === 'menu' && (k === 'arrowleft' || k === 'arrowright')) switchTower();
  if (k === 'r' && state === 'perks' && G && G.draft) draftRest();
  if (k === 'f') useItem();
  if (k === 'r') nextItem();
  if ((k === 'b' || k === 'enter') && G && G.phase === 'shop') shopAction();
  if (k === 'k' || k === 'q') useAbility(1);
  if (k === 'l' || k === 'e') useAbility(2);
});
window.addEventListener('keyup', (e) => input.keys.delete(e.key.toLowerCase()));
// Auto-pause whenever something covers or interrupts the game: switching apps, a call, notifications,
// Apple Screen Time limits, Screen Distance ("iPhone is too close") and similar system screens.
// Browsers report these in different ways, so we listen for all of them.
function autoPause() { releaseInputs(); if (state === 'playing') setState('paused'); }
window.addEventListener('blur', autoPause);
window.addEventListener('pagehide', autoPause);
document.addEventListener('freeze', autoPause);
document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });
// Some system screens don't send any event, but they do stop the page from drawing or take its focus.
// Only a change from focused to not focused counts, so a browser that never reports focus can't keep pausing the game.
let hadFocus = true;
setInterval(() => {
  const f = !document.hasFocus || document.hasFocus();
  if (hadFocus && !f && state === 'playing') autoPause();
  hadFocus = f;
}, 500);
window.addEventListener('contextmenu', (e) => e.preventDefault());
// Block page bounce/zoom while playing, but let every menu panel scroll on small screens
document.addEventListener('touchmove', (e) => {
  const panel = e.target.closest && e.target.closest('.panel, .ixd-box');
  if (panel && panel.scrollHeight > panel.clientHeight + 1) return;
  e.preventDefault();
}, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// Buttons
// New Run while a save exists asks first, so a saved run is never wiped by accident
$('#playBtn').addEventListener('click', () => {
  const d = loadRun();
  if (!d) { newRun(); return; }
  $('#confirmSub').textContent = `Your saved run (${runLabel(d)}) will be lost.`;
  setState('confirmNew');
});
$('#continueBtn').addEventListener('click', continueRun);
$('#tpPrev').addEventListener('click', switchTower);
$('#tpNext').addEventListener('click', switchTower);
$('#perksRandom').addEventListener('click', draftRest);
$('#confirmYes').addEventListener('click', newRun);
$('#confirmNo').addEventListener('click', () => setState('menu'));
$('#notesBtn').addEventListener('click', showNotes);
$('#indexBtn').addEventListener('click', showIndex);
$('#indexBack').addEventListener('click', () => { if (!$('#ixDetail').classList.contains('hidden')) { $('#ixDetail').classList.add('hidden'); return; } setState('menu'); });
$('#ixClose').addEventListener('click', () => $('#ixDetail').classList.add('hidden'));
$('#ixDetail').addEventListener('click', (e) => { if (e.target.id === 'ixDetail') $('#ixDetail').classList.add('hidden'); });
$('#towerGo').addEventListener('click', () => { if (!G) return; startFloor(TOWER2_FIRST); setState('playing'); });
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

// ===================== Coins, chests, traps, mini-bosses, items & shop (2.4.0) =====================
// Coins: enemies drop them on the ground and you walk over them to collect.
// They last until the floor ends: after the last kill there are COIN_GRACE seconds to grab what's left.
const COIN_DROP = {
  slime: [1, 1], bat: [1, 1], skeleton: [1, 2], archer: [1, 2], healer: [1, 2], brute: [4, 5],
  puffer: [1, 2], shark: [1, 2], jelly: [1, 2], crab: [4, 5], eel: [1, 2], squid: [1, 2], seahorse: [1, 2],
};
const MINI_COINS = 15, BOSS_COINS = 25, COIN_GRACE = 4;
const MAGNET_BONUS = [0, 0.17, 0.33, 0.5]; // Coin Magnet card: pickup range bonus by level (max 50% at level 3)
const COIN_REACH = 64;                     // base distance at which coins slide to you
function coinReach() { return COIN_REACH * (1 + MAGNET_BONUS[Math.min(3, perk('magnet'))]) * gs().reachMul; }
const GOLD = '#f2cf5b';

function dropCoins(x, y, total) {
  if (!G || total <= 0) return;
  if (towerOf(G.floor) === 2) total = Math.round(total * 1.3);
  if (G.p.passives && G.p.passives.lucky) total = Math.round(total * 1.5);
  if (gs().coinPct) total = Math.round(total * (1 + gs().coinPct));
  while (total > 0) {
    const v = total >= 6 ? 5 : 1; total -= v;
    const a = rand(0, TAU), s = rand(70, 200);
    G.coins.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: 0, vz: rand(170, 270), val: v, t: 0, ph: rand(0, 10) });
  }
}
function enemyCoins(e) {
  if (e.boss) return BOSS_COINS;
  if (e.mini) return MINI_COINS;
  const r = COIN_DROP[e.type];
  return r ? randi(r[0], r[1]) : 1;
}
function updateCoins(dt) {
  const p = G.p, reach = coinReach();
  for (const c of G.coins) {
    c.t += dt;
    if (c.vz !== 0 || c.z > 0) { // little bounce when dropped
      c.vz -= 950 * dt; c.z += c.vz * dt;
      if (c.z <= 0) { c.z = 0; c.vz = c.vz < -90 ? -c.vz * 0.4 : 0; }
    }
    const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy) || 1;
    if (c.t > 0.35 && d < reach) {
      const pull = 180 + 520 * (1 - d / reach);
      c.vx = (dx / d) * pull; c.vy = (dy / d) * pull;
    } else {
      const k = Math.exp(-4 * dt); c.vx *= k; c.vy *= k;
    }
    c.x = clamp(c.x + c.vx * dt, 10, ROOM.w - 10); c.y = clamp(c.y + c.vy * dt, 10, ROOM.h - 10);
    if (c.t > 0.35 && d < p.r + 12) {
      c.got = true; p.coins = (p.coins || 0) + c.val;
      coinPopup(c.val);
    }
  }
  G.coins = G.coins.filter((c) => !c.got);
}
// Coins picked up close together add into one rising "+N" instead of a pile of "+1"s
function coinPopup(v) {
  const p = G.p, t = G.coinTxt;
  if (t && G.texts.includes(t) && t.t < 0.45) { t.n += v; t.txt = '+' + t.n; t.t = 0; t.x = p.x; t.y = p.y - p.r - 18; t.size = Math.min(30, 19 + t.n * 0.5); return; }
  addText(p.x, p.y - p.r - 18, '+' + v, GOLD, v > 1 ? 22 : 19);
  G.coinTxt = G.texts[G.texts.length - 1]; G.coinTxt.n = v;
}
function drawCoin(g, x, y, r, spin, shine = -1) {
  const w = Math.max(0.25, Math.abs(Math.cos(spin)));
  g.fillStyle = '#9a7424'; g.beginPath(); g.ellipse(x, y + 1.5, r * w, r, 0, 0, TAU); g.fill();
  g.fillStyle = GOLD; g.beginPath(); g.ellipse(x, y, r * w, r, 0, 0, TAU); g.fill();
  g.strokeStyle = '#8a6a1e'; g.lineWidth = 1.5; g.stroke();
  if (w > 0.5) { g.fillStyle = 'rgba(255,250,220,0.7)'; g.beginPath(); g.ellipse(x - r * 0.25 * w, y - r * 0.3, r * 0.3 * w, r * 0.22, 0, 0, TAU); g.fill(); }
  if (shine >= 0 && shine <= 1) {
    // a bright streak sweeps across the face...
    g.save(); g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip();
    const sx = x - r * 1.6 + shine * r * 3.2;
    g.strokeStyle = 'rgba(255,255,240,0.85)'; g.lineWidth = r * 0.45;
    g.beginPath(); g.moveTo(sx - r * 0.6, y + r); g.lineTo(sx + r * 0.6, y - r); g.stroke();
    g.restore();
    // ...and a little star twinkles at the top
    const k = Math.sin(shine * Math.PI), sz = r * 0.9 * k;
    if (sz > 0.5) {
      const cx = x + r * 0.55, cy = y - r * 0.75;
      g.fillStyle = `rgba(255,255,235,${0.9 * k})`;
      g.beginPath(); g.moveTo(cx, cy - sz); g.lineTo(cx + sz * 0.22, cy - sz * 0.22); g.lineTo(cx + sz, cy); g.lineTo(cx + sz * 0.22, cy + sz * 0.22);
      g.lineTo(cx, cy + sz); g.lineTo(cx - sz * 0.22, cy + sz * 0.22); g.lineTo(cx - sz, cy); g.lineTo(cx - sz * 0.22, cy - sz * 0.22); g.closePath(); g.fill();
    }
  }
}
function drawCoins() {
  for (const c of G.coins) {
    const r = c.val > 1 ? 10 : 7;
    const ph = c.ph || 0, bob = c.z > 0 ? 0 : Math.sin(clock * 3 + ph) * 2.2;   // gentle float once it has landed
    const cyc = (clock * 0.55 + ph * 0.1) % 1, shine = cyc < 0.25 ? cyc / 0.25 : -1;  // glint about every 2 seconds
    const sh = 1 - bob * 0.06;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(c.x, c.y + r * 0.7, r * 0.9 * sh, r * 0.35 * sh, 0, 0, TAU); ctx.fill();
    drawCoin(ctx, c.x, c.y - c.z * 0.12 - 2 + bob, r, 0, shine);
  }
}

// ----- Timed boosts (from chests and potions) -----
const BUFF_SECS = 15;
function updateBuffs(dt) {
  const b = G.buffs;
  for (const k of Object.keys(b)) if (b[k] > 0) b[k] = Math.max(0, b[k] - dt);
}

// ----- Chests -----
// About 1 floor in 3 has one; mini-bosses always leave one behind.
const CHEST_CHANCE = 0.35;
const CHEST_LOOT = [['heal', 3], ['rage', 2], ['swift', 2], ['coins', 3]];
function placeChest(x, y) { G.chests.push({ x: clamp(x, 60, ROOM.w - 60), y: clamp(y, 60, ROOM.h - 60), open: false, t: 0 }); }
function maybeChest(n) {
  if (n === TWIN_FLOOR || n === MAX_FLOOR || Math.random() > CHEST_CHANCE) return;
  let pos = spawnPos(300);
  for (let i = 0; i < 20 && G.pool && Math.hypot(pos.x - G.pool.x, pos.y - G.pool.y) < G.pool.r + 70; i++) pos = spawnPos(300);
  placeChest(pos.x, pos.y);
}
function openChest(c) {
  c.open = true; c.t = 0;
  let total = CHEST_LOOT.reduce((s, [, w]) => s + w, 0), r = Math.random() * total, pick = 'heal';
  for (const [id, w] of CHEST_LOOT) { if ((r -= w) <= 0) { pick = id; break; } }
  const t2 = towerOf(G.floor) === 2;
  addRing(c.x, c.y, 10, 70, 0.45, 'rgba(250,220,130,0.9)', 4);
  for (let i = 0; i < 14; i++) G.fx.push({ kind: 'part', x: c.x, y: c.y - 10, vx: rand(-120, 120), vy: rand(-200, -40), t: 0, life: rand(0.4, 0.8), color: GOLD, size: rand(2, 4) });
  rollGear('chest');
  if (pick === 'heal') { const h = t2 ? 50 : 35; healPlayer(h); banner('Chest: Heal', `+${h} health`); }
  else if (pick === 'rage') { G.buffs.rage = BUFF_SECS; banner('Chest: Rage', `+50% damage for ${BUFF_SECS} seconds`); }
  else if (pick === 'swift') { G.buffs.swift = BUFF_SECS; banner('Chest: Swiftness', `+40% speed for ${BUFF_SECS} seconds`); }
  else { dropCoins(c.x, c.y, randi(15, 30)); banner('Chest: Coins!', 'Grab them'); }
}
function updateChests(dt) {
  const p = G.p;
  for (const c of G.chests) {
    c.t += dt;
    if (!c.open && Math.hypot(p.x - c.x, p.y - c.y) < p.r + 26) openChest(c);
  }
  G.chests = G.chests.filter((c) => !c.open || c.t < 2.5);
}
function drawChest(c) {
  const g = ctx, x = c.x, y = c.y, fade = c.open ? Math.max(0, 1 - Math.max(0, c.t - 1.6) / 0.9) : 1;
  g.globalAlpha = fade;
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(x, y + 16, 30, 9, 0, 0, TAU); g.fill();
  if (!c.open) { // soft glint so it's easy to spot
    const k = 0.5 + 0.5 * Math.sin(clock * 3 + x);
    g.fillStyle = `rgba(255,225,140,${0.12 + 0.12 * k})`; circle(g, x, y, 42); g.fill();
  }
  g.fillStyle = '#7a5230'; g.fillRect(x - 26, y - 6, 52, 22);                   // box
  g.strokeStyle = '#3d2814'; g.lineWidth = 2.5; g.strokeRect(x - 26, y - 6, 52, 22);
  g.fillStyle = '#c9a24e'; g.fillRect(x - 26, y + 1, 52, 4); g.fillRect(x - 3, y - 6, 6, 22);
  if (c.open) { // lid flipped back, light rising
    g.fillStyle = '#8a5f38'; g.fillRect(x - 26, y - 26, 52, 14); g.strokeRect(x - 26, y - 26, 52, 14);
    const gr = g.createLinearGradient(x, y - 70, x, y - 6);
    gr.addColorStop(0, 'rgba(255,230,150,0)'); gr.addColorStop(1, 'rgba(255,230,150,0.55)');
    g.fillStyle = gr; g.fillRect(x - 22, y - 70, 44, 64);
  } else {
    g.fillStyle = '#8a5f38'; g.beginPath(); g.moveTo(x - 26, y - 6); g.quadraticCurveTo(x, y - 26, x + 26, y - 6); g.closePath(); g.fill();
    g.strokeStyle = '#3d2814'; g.stroke();
    g.fillStyle = '#c9a24e'; g.fillRect(x - 3, y - 15, 6, 10);
    g.fillStyle = '#e9d68a'; g.fillRect(x - 4, y - 6, 8, 7);
  }
  g.globalAlpha = 1;
}

// ----- Spike traps (urchins in Tower 2) -----
// Each trap cycles: down → shaking warning → spikes up. Spikes hurt the player AND enemies.
const TRAP_PERIOD = 3.2, TRAP_WARN = 1.9, TRAP_UP = 2.5;
function trapDmg() { return Math.round(7 + dmgFloor(G.floor)); }
function placeTraps(n) {
  const t2 = towerOf(n) === 2;
  if (n === TWIN_FLOOR || n === MAX_FLOOR || (!t2 && n < 3)) return;
  if (Math.random() > (t2 ? 0.55 : 0.5)) return;
  const count = randi(3, t2 ? 5 : 4), T = 55, sx = ROOM.w / 2, sy = ROOM.h * 0.62;
  for (let tries = 0; tries < 80 && G.traps.length < count; tries++) {
    const x = t2 ? rand(100, ROOM.w - 100) : (randi(2, 14) + 0.5) * T;
    const y = t2 ? rand(100, ROOM.h - 100) : (randi(2, 14) + 0.5) * T;
    if (Math.hypot(x - sx, y - sy) < 170) continue;
    if (G.pool && Math.hypot(x - G.pool.x, y - G.pool.y) < 170) continue;
    if (G.traps.some((o) => Math.hypot(o.x - x, o.y - y) < 150)) continue;
    if (G.chests.some((o) => Math.hypot(o.x - x, o.y - y) < 90)) continue;
    G.traps.push({ x, y, t: rand(0, TRAP_PERIOD), urchin: t2, hit: new Set(), wasUp: false });
  }
}
function trapState(tr) { const u = tr.t % TRAP_PERIOD; return u >= TRAP_UP ? 'up' : u >= TRAP_WARN ? 'warn' : 'down'; }
function onTrap(tr, x, y, r) {
  return tr.urchin ? Math.hypot(x - tr.x, y - tr.y) < 30 + r * 0.6 : Math.abs(x - tr.x) < 27 + r * 0.45 && Math.abs(y - tr.y) < 27 + r * 0.45;
}
function updateTraps(dt) {
  if (!G.traps.length) return;
  const p = G.p, active = G.phase === 'waves' || G.phase === 'boss' || G.phase === 'intro';
  for (const tr of G.traps) {
    tr.t += dt;
    const up = trapState(tr) === 'up';
    if (up && !tr.wasUp) tr.hit.clear();
    tr.wasUp = up;
    if (!up || !active) continue;
    if (!tr.hit.has(p) && !p.dash && onTrap(tr, p.x, p.y, p.r)) { tr.hit.add(p); hurtPlayer(trapDmg()); }
    for (const e of G.enemies) {
      if (e.dead || tr.hit.has(e) || !onTrap(tr, e.x, e.y, e.r)) continue;
      tr.hit.add(e); hitEnemy(e, trapDmg() * 2, tr.x, tr.y, 0, false);
    }
  }
}
function drawTrap(tr) {
  const g = ctx, st = trapState(tr), u = tr.t % TRAP_PERIOD;
  const shake = st === 'warn' ? Math.sin(clock * 60) * 1.6 : 0;
  const x = tr.x + shake, y = tr.y;
  if (tr.urchin) {
    const ext = st === 'up' ? 1 : st === 'warn' ? 0.35 + 0.15 * Math.sin(clock * 30) : 0.2;
    g.strokeStyle = '#2a1a33'; g.lineWidth = 3; g.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + 0.2;
      g.beginPath(); g.moveTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12);
      g.lineTo(x + Math.cos(a) * (14 + 20 * ext), y + Math.sin(a) * (14 + 20 * ext)); g.stroke();
    }
    g.fillStyle = st === 'warn' ? '#7a4a8a' : '#4f3060'; circle(g, x, y, 14); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.18)'; circle(g, x - 4, y - 5, 4); g.fill();
    if (st === 'up') { g.strokeStyle = 'rgba(235,110,90,0.55)'; g.lineWidth = 2; circle(g, x, y, 36); g.stroke(); }
    return;
  }
  // metal plate with holes
  g.fillStyle = st === 'warn' ? '#6d6458' : '#5b5d62'; g.fillRect(x - 25, y - 25, 50, 50);
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.strokeRect(x - 25, y - 25, 50, 50);
  const h = st === 'up' ? 18 * Math.min(1, (u - TRAP_UP) / 0.08) : st === 'warn' ? 4 : 0;
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) {
    const cx = x - 15 + i * 15, cy = y - 13 + k * 15;
    g.fillStyle = '#26272b'; circle(g, cx, cy + 3, 3.4); g.fill();
    if (h > 0) {
      g.fillStyle = '#d8dce2'; g.beginPath(); g.moveTo(cx - 4.5, cy + 4); g.lineTo(cx, cy + 4 - h); g.lineTo(cx + 4.5, cy + 4); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1; g.stroke();
    }
  }
  if (st === 'warn') { g.strokeStyle = `rgba(235,110,90,${0.5 + 0.4 * Math.sin(clock * 25)})`; g.lineWidth = 3; g.strokeRect(x - 27, y - 27, 54, 54); }
}

// ----- Mini-bosses -----
// One appears in the middle wave of these floors. Each has one trick, drops coins and always leaves a chest.
const MINI_FLOORS = { 4: 'slimeking', 7: 'boneknight', 13: 'hammerhead', 16: 'hermit' };
function lungeAt(e, dur, aim, spd, len) {
  const p = G.p, a = Math.atan2(p.y - e.y, p.x - e.x);
  e.aimT = aim; e.lungeDur = dur; e.lungeSpd = spd; e.ldx = Math.cos(a); e.ldy = Math.sin(a); e.face = a;
  G.tele.push({ type: 'line', x: e.x, y: e.y, a, len, w: e.r * 1.6, t: 0, dur: aim, dmg: 0 });
}
// returns true when it handled this frame's movement
function updateMini(e, dt, d) {
  const p = G.p;
  if (e.lunge > 0) {
    e.lunge -= dt; e.x += e.ldx * e.lungeSpd * dt; e.y += e.ldy * e.lungeSpd * dt; clampToRoom(e);
    if (d < e.r + p.r && e.hitCd <= 0) { if (hurtPlayer(e.dmg * 1.3, e.type)) thornsHit(e); e.hitCd = 0.8; }
    if (e.lunge <= 0 && e.type === 'hammerhead' && !e.second) { e.second = true; lungeAt(e, 0.4, 0.32, 560, 260); }
    return true;
  }
  if (e.aimT > 0) { e.aimT -= dt; if (e.aimT <= 0) e.lunge = e.lungeDur; return true; }
  if (e.type === 'boneknight') {
    const want = Math.atan2(p.y - e.y, p.x - e.x);
    let df = want - (e.face ?? want); while (df > Math.PI) df -= TAU; while (df < -Math.PI) df += TAU;
    e.face = (e.face ?? want) + clamp(df, -1.5 * dt, 1.5 * dt);   // turns slowly: get behind him
    e.dashT -= dt;
    if (e.dashT <= 0 && d < 300 && d > 80) { e.dashT = rand(4, 5.5); lungeAt(e, 0.32, 0.6, 600, 210); }
    return false;
  }
  if (e.type === 'hammerhead') {
    e.face = Math.atan2(p.y - e.y, p.x - e.x);
    e.dashT -= dt;
    if (e.dashT <= 0 && d < 460 && d > 90) { e.dashT = rand(3.4, 4.4); e.second = false; lungeAt(e, 0.4, 0.55, 560, 260); }
    return false;
  }
  if (e.type === 'hermit') {
    if (e.hidden > 0) {
      e.hidden -= dt;
      if (e.hidden <= 0) { lungeAt(e, 0.6, 0.5, 620, 330); }
      return true;
    }
    e.hideT -= dt;
    if (e.hideT <= 0) { e.hideT = rand(4, 5); e.hidden = 1.6; addText(e.x, e.y - e.r - 14, 'Hiding!', '#e6d2b0', 20); }
    return false;
  }
  return false; // slime king: normal chase, splits when hurt (see hitEnemy)
}
// Damage changes for mini-bosses. Returns the new amount (0 = fully blocked).
function miniDamage(e, amt, fromX, fromY) {
  if (e.type === 'hermit' && e.hidden > 0) { blockText(e, 'Hidden'); return 0; }
  if (e.type === 'boneknight' && !(fromX === e.x && fromY === e.y)) {
    const a = Math.atan2(fromY - e.y, fromX - e.x);
    if (angDiff(a, e.face ?? a) < 1.0) { blockText(e, 'Blocked'); return amt * 0.15; }
  }
  return amt;
}
function blockText(e, t) {
  if ((e.blockTxt || 0) > clock) return;
  e.blockTxt = clock + 0.35;
  addText(e.x + rand(-6, 6), e.y - e.r - 16, t, '#cfd6de', 20);
}
function slimeKingSplit(e) {
  e.splits = e.splits || 0;
  while (e.splits < 3 && e.hp > 0 && e.hp < e.maxHp * (1 - 0.25 * (e.splits + 1))) {
    e.splits++;
    e.r = e.baseR - 3 * e.splits;
    for (let i = 0; i < 3; i++) {
      const a = rand(0, TAU), s = makeEnemy('slime', e.x + Math.cos(a) * e.r, e.y + Math.sin(a) * e.r);
      s.kx = Math.cos(a) * 260; s.ky = Math.sin(a) * 260; clampToRoom(s);
      G.enemies.push(s);
    }
    puff(e.x, e.y, e.color, 14);
    addRing(e.x, e.y, e.r, e.r * 2.2, 0.35, 'rgba(150,210,120,0.8)', 4);
  }
}
function drawMini(e, face, col) {
  const g = ctx;
  if (e.aimT > 0) { g.strokeStyle = 'rgba(235,95,80,0.85)'; g.lineWidth = 3; circle(g, e.x, e.y, e.r + 8 + Math.sin(clock * 30) * 2); g.stroke(); }
  if (e.type === 'slimeking') {
    const s = Math.sin(clock * 4 + e.wob) * 0.07;
    g.fillStyle = col; g.beginPath(); g.ellipse(e.x, e.y, e.r * (1 + s), e.r * (1 - s), 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 3; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.ellipse(e.x - e.r * 0.35, e.y - e.r * 0.4, e.r * 0.3, e.r * 0.17, -0.5, 0, TAU); g.fill();
    eyes(g, e.x, e.y, e.r, face);
    // crown
    const cy = e.y - e.r * (1 - s) - 2;
    g.fillStyle = '#e2bd4f'; g.beginPath(); g.moveTo(e.x - 16, cy + 4);
    g.lineTo(e.x - 16, cy - 10); g.lineTo(e.x - 8, cy - 3); g.lineTo(e.x, cy - 14); g.lineTo(e.x + 8, cy - 3); g.lineTo(e.x + 16, cy - 10); g.lineTo(e.x + 16, cy + 4);
    g.closePath(); g.fill(); g.strokeStyle = '#7a5f1c'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#c75a55'; circle(g, e.x, cy - 2, 2.6); g.fill();
  } else if (e.type === 'boneknight') {
    const f = e.face ?? face, ux = Math.cos(f), uy = Math.sin(f), px = -uy, py = ux;
    g.fillStyle = col; circle(g, e.x, e.y, e.r); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2.5; g.stroke();
    g.fillStyle = '#7d8590'; circle(g, e.x - ux * e.r * 0.1, e.y - uy * e.r * 0.1, e.r * 0.72); g.fill(); // helmet
    g.fillStyle = '#2a2622'; g.fillRect(e.x + ux * e.r * 0.3 - px * e.r * 0.35 - 2, e.y + uy * e.r * 0.3 - py * e.r * 0.35 - 2, 4, 4);
    eyes(g, e.x, e.y, e.r, f, '#e07a52', 0.14);
    // big shield in front
    g.save(); g.translate(e.x + ux * e.r * 0.95, e.y + uy * e.r * 0.95); g.rotate(f);
    g.fillStyle = '#6b6f78'; g.beginPath(); g.ellipse(0, 0, e.r * 0.28, e.r * 0.95, 0, 0, TAU); g.fill();
    g.strokeStyle = '#c9c2ae'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#c9c2ae'; circle(g, 0, 0, e.r * 0.14); g.fill();
    g.restore();
  } else if (e.type === 'hammerhead') {
    const a = e.lunge > 0 || e.aimT > 0 ? Math.atan2(e.ldy, e.ldx) : (e.face ?? face);
    drawSharkShape(g, e.x, e.y, e.r, col, a, true);
  } else if (e.type === 'hermit') {
    const f = e.lunge > 0 || e.aimT > 0 ? Math.atan2(e.ldy, e.ldx) : face;
    if (!(e.hidden > 0)) drawCrabShape(g, e.x, e.y, e.r * 0.8, col, f);
    // spiral shell on its back (all you see while it hides)
    const sx = e.x - Math.cos(f) * e.r * 0.35, sy = e.y - Math.sin(f) * e.r * 0.35, R = e.r * (e.hidden > 0 ? 0.95 : 0.8);
    g.fillStyle = e.flash > 0 ? '#ffffff' : '#d9c3a0'; circle(g, sx, sy, R); g.fill();
    g.strokeStyle = '#7a6040'; g.lineWidth = 3; g.stroke();
    g.beginPath();
    for (let i = 0; i <= 40; i++) { const t = i / 40, rr = R * (0.9 - 0.8 * t), aa = t * TAU * 2.2 + 0.6; const xx = sx + Math.cos(aa) * rr, yy = sy + Math.sin(aa) * rr; if (i) g.lineTo(xx, yy); else g.moveTo(xx, yy); }
    g.lineWidth = 2.5; g.stroke();
    if (e.hidden > 0) { g.strokeStyle = 'rgba(200,215,235,0.7)'; g.lineWidth = 3; circle(g, sx, sy, R + 5); g.stroke(); }
  }
}
function drawMiniBar(e) {
  const g = ctx, w = Math.max(80, e.r * 3), x = e.x - w / 2, y = e.y - e.r - 26;
  g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(x - 2, y - 2, w + 4, 10);
  g.fillStyle = '#d0763c'; g.fillRect(x, y, w * Math.max(0, e.hp / e.maxHp), 6);
  g.font = '800 15px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'bottom';
  g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.strokeText(ENEMY[e.type].name, e.x, y - 3);
  g.fillStyle = '#f1d6b0'; g.fillText(ENEMY[e.type].name, e.x, y - 3);
}

// ----- Items -----
// Every item lives in this one list so new ones are easy to add later.
//   kind 'instant' = used up the moment you buy it
//   kind 'bag'     = carried in the 3-slot bag, used with the Item button (keyboard F, switch with R)
//   kind 'passive' = always on once owned
//   forSale: false = exists, but the shop doesn't sell it yet
const BAG_SLOTS = 3, BAG_STACK = 9;
function bagSlots() { return BAG_SLOTS + gs().bagExtra; } // Coin Purse (Ancient) adds one
const ITEMS = {
  potion:   { name: 'Health Potion',   kind: 'bag', qty: 1, price: 150, desc: 'Goes in your bag. Drink it with the Item button whenever you need it: heals 60 health.' },
  // Not sold: the Pool of Life heals you to full right after the Shop, so an instant heal there is wasted
  fullheal: { name: 'Full Heal',       kind: 'instant', price: 300, forSale: false, desc: 'Heals you back to full health.' },
  heart:    { name: 'Heart Container', kind: 'instant', price: 350, desc: '+20 max health, and heals 20.' },
  bomb:     { name: 'Bombs',           kind: 'bag', qty: 2, price: 250, desc: '2 bombs. Throw one with the Item button: it explodes after 1 second and hits everything nearby.' },
  rage:     { name: 'Rage Potion',     kind: 'bag', qty: 1, price: 200, desc: 'Drink it whenever you want: +50% damage for 15 seconds.' },
  charm:    { name: 'Shield Charm',    kind: 'bag', qty: 1, price: 250, desc: 'Use it to block the next 3 hits completely.' },
  phoenix:  { name: 'Phoenix Feather', kind: 'passive', price: 600, desc: 'If you die, you come back once with half your health.' },
  lucky:    { name: 'Lucky Coin',      kind: 'passive', price: 300, forSale: false, desc: '+50% coins from now on.' },
};
// Prices are set so a player who grabs most coins (~800-950 by the shop) can afford about 3 things.
const WEAPON_PRICE = 300, UPGRADE_PRICE = 400;

function bagCount(p) { return p.bag.reduce((s, b) => s + b.n, 0); }
function addToBag(id, n) {
  const p = G.p, slot = p.bag.find((b) => b.id === id);
  if (slot) { if (slot.n >= BAG_STACK) return false; slot.n = Math.min(BAG_STACK, slot.n + n); return true; }
  if (p.bag.length >= bagSlots()) return false;
  p.bag.push({ id, n }); p.bagSel = p.bag.length - 1;
  return true;
}
function useItem() {
  if (!canAct()) return;
  const p = G.p, slot = p.bag[p.bagSel];
  if (!slot) return;
  if (slot.id === 'bomb') throwBomb();
  else if (slot.id === 'rage') { G.buffs.rage = BUFF_SECS; addRing(p.x, p.y, p.r, p.r * 3, 0.4, 'rgba(240,120,80,0.9)', 4); addText(p.x, p.y - p.r - 18, 'Rage!', '#f08a5a', 24); }
  else if (slot.id === 'potion') {
    if (p.hp >= p.maxHp) { addText(p.x, p.y - p.r - 18, 'Health is full', '#cfd6de', 20); return; } // don't waste it
    healPlayer(60); addRing(p.x, p.y, p.r, p.r * 2.6, 0.4, 'rgba(120,230,140,0.9)', 4);
  }
  else if (slot.id === 'charm') { p.charm = Math.min(6, (p.charm || 0) + 3); addRing(p.x, p.y, p.r, p.r * 2.6, 0.4, 'rgba(150,200,255,0.9)', 4); addText(p.x, p.y - p.r - 18, 'Shield ×' + p.charm, '#a8cff5', 22); }
  slot.n--;
  if (slot.n <= 0) { p.bag.splice(p.bagSel, 1); p.bagSel = Math.max(0, Math.min(p.bagSel, p.bag.length - 1)); }
}
function nextItem() { const p = G && G.p; if (p && p.bag.length > 1) p.bagSel = (p.bagSel + 1) % p.bag.length; }
function throwBomb() {
  const p = G.p, tgt = nearestEnemy(p.x, p.y, 380);
  let tx, ty;
  if (tgt) { tx = tgt.x; ty = tgt.y; } else { tx = p.x + Math.cos(p.face) * 200; ty = p.y + Math.sin(p.face) * 200; }
  G.bombs.push({ x0: p.x, y0: p.y, x: p.x, y: p.y, tx: clamp(tx, 20, ROOM.w - 20), ty: clamp(ty, 20, ROOM.h - 20), t: 0, fly: 0.45, fuse: 1.0 });
}
function updateBombs(dt) {
  for (const b of G.bombs) {
    b.t += dt;
    const k = Math.min(1, b.t / b.fly);
    b.x = lerp(b.x0, b.tx, k); b.y = lerp(b.y0, b.ty, k); b.h = Math.sin(k * Math.PI) * 60;
    if (b.t >= b.fuse) {
      b.done = true;
      const R = 130, dmg = (45 + 14 * dmgFloor(G.floor)) * strMul();
      for (const e of liveEnemies()) if (Math.hypot(e.x - b.x, e.y - b.y) < R + e.r) hitEnemy(e, dmg * rand(0.95, 1.05), b.x, b.y, 260);
      addRing(b.x, b.y, 20, R, 0.35, 'rgba(255,190,110,0.95)', 8);
      addRing(b.x, b.y, 10, R * 0.7, 0.45, 'rgba(255,120,70,0.8)', 5);
      puff(b.x, b.y, '#f0a050', 18); puff(b.x, b.y, '#5a5048', 12);
      if (!reduceMotion) G.shake = Math.min(G.shake + 9, 14);
    }
  }
  G.bombs = G.bombs.filter((b) => !b.done);
}
function drawBomb(b) {
  const g = ctx;
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(b.x, b.y + 10, 12, 5, 0, 0, TAU); g.fill();
  drawItemIcon(g, 'bomb', b.x, b.y - (b.h || 0), 34, b.fuse - b.t);
  if (b.t >= b.fly) { // landing ring showing the blast size
    g.strokeStyle = `rgba(240,120,80,${0.3 + 0.3 * Math.sin(clock * 20)})`; g.lineWidth = 2; g.setLineDash([6, 6]);
    circle(g, b.x, b.y, 130); g.stroke(); g.setLineDash([]);
  }
}

// Icons (canvas) for items and weapons: used on shop stands and on the Item button
function drawItemIcon(g, id, x, y, s, fuseLeft) {
  g.save(); g.translate(x, y); g.scale(s / 40, s / 40);
  g.lineJoin = 'round'; g.lineCap = 'round';
  const flask = (body, glow) => {
    g.fillStyle = '#d9e2ea'; g.fillRect(-4, -17, 8, 7);
    g.fillStyle = '#8a6a44'; g.fillRect(-5, -20, 10, 4);
    g.fillStyle = body; g.beginPath(); g.moveTo(-4, -10); g.lineTo(-13, 8); g.quadraticCurveTo(-14, 16, -6, 16); g.lineTo(6, 16); g.quadraticCurveTo(14, 16, 13, 8); g.lineTo(4, -10); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = glow; g.beginPath(); g.ellipse(-4, 6, 3, 5, 0.3, 0, TAU); g.fill();
  };
  if (id === 'potion') flask('#d0504a', 'rgba(255,220,210,0.6)');
  else if (id === 'fullheal') { flask('#e0605a', 'rgba(255,220,210,0.6)'); g.strokeStyle = GOLD; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-12, 2); g.lineTo(12, 2); g.stroke(); g.fillStyle = '#fff'; g.font = '900 11px system-ui'; g.textAlign = 'center'; g.fillText('MAX', 0, 13); }
  else if (id === 'rage') { flask('#e07a30', 'rgba(255,235,180,0.6)'); g.fillStyle = '#ffd36a'; g.beginPath(); g.moveTo(0, 13); g.quadraticCurveTo(-7, 6, 0, -3); g.quadraticCurveTo(7, 6, 0, 13); g.fill(); }
  else if (id === 'heart') {
    g.fillStyle = '#d0504a'; g.beginPath(); g.moveTo(0, 16); g.bezierCurveTo(-24, 0, -12, -20, 0, -8); g.bezierCurveTo(12, -20, 24, 0, 0, 16); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#fff'; g.font = '900 13px system-ui'; g.textAlign = 'center'; g.fillText('+20', 0, 5);
  } else if (id === 'bomb') {
    g.fillStyle = '#2b2d33'; circle(g, 0, 4, 13); g.fill(); g.strokeStyle = '#111'; g.lineWidth = 2; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.3)'; circle(g, -5, -1, 4); g.fill();
    g.fillStyle = '#6b6f78'; g.fillRect(-4, -12, 8, 5);
    g.strokeStyle = '#c9a86a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(0, -12); g.quadraticCurveTo(6, -20, 10, -16); g.stroke();
    const lit = fuseLeft !== undefined ? 0.5 + 0.5 * Math.sin(clock * 30) : 0.7;
    g.fillStyle = `rgba(255,200,80,${lit})`; circle(g, 10, -16, 4); g.fill();
  } else if (id === 'charm') {
    g.fillStyle = '#5a86c0'; g.beginPath(); g.moveTo(0, -17); g.lineTo(14, -11); g.lineTo(12, 4); g.quadraticCurveTo(8, 13, 0, 17); g.quadraticCurveTo(-8, 13, -12, 4); g.lineTo(-14, -11); g.closePath(); g.fill();
    g.strokeStyle = '#d9e6f5'; g.lineWidth = 2.5; g.stroke();
    g.fillStyle = '#d9e6f5'; g.font = '900 15px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('3', 0, 0);
  } else if (id === 'phoenix') {
    g.fillStyle = '#e8743a'; g.beginPath(); g.moveTo(-12, 16); g.quadraticCurveTo(-10, -6, 10, -18); g.quadraticCurveTo(14, 0, -12, 16); g.fill();
    g.fillStyle = '#f5c04a'; g.beginPath(); g.moveTo(-10, 13); g.quadraticCurveTo(-6, -2, 8, -13); g.quadraticCurveTo(8, 2, -10, 13); g.fill();
    g.strokeStyle = '#7a3a1a'; g.lineWidth = 2; g.beginPath(); g.moveTo(-14, 18); g.quadraticCurveTo(-4, 4, 9, -15); g.stroke();
  } else if (id === 'lucky') {
    drawCoin(g, 0, 0, 15, 0); g.fillStyle = '#4f8a4a'; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78; circle(g, Math.cos(a) * 4.5, Math.sin(a) * 4.5, 4); g.fill(); }
  } else if (id === 'coin') {
    drawCoin(g, 0, 0, 15, 0);
  }
  g.restore();
}
function drawWeaponIcon(g, key, x, y, s) {
  g.save(); g.translate(x, y); g.scale(s / 40, s / 40); g.lineCap = 'round'; g.lineJoin = 'round';
  const steel = '#e3e7ec', wood = '#9a7448', gold = '#c9a86a';
  const blade = (len, w) => { g.fillStyle = steel; g.beginPath(); g.moveTo(-w, 0); g.lineTo(-w, -len + w * 1.5); g.lineTo(0, -len); g.lineTo(w, -len + w * 1.5); g.lineTo(w, 0); g.closePath(); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.5; g.stroke(); };
  g.rotate(Math.PI / 4);
  if (key === 'sword') { g.translate(0, 8); blade(28, 3.5); g.fillStyle = gold; g.fillRect(-9, -1, 18, 4); g.fillStyle = wood; g.fillRect(-2.5, 3, 5, 9); }
  else if (key === 'axe') { g.translate(0, 8); g.fillStyle = wood; g.fillRect(-2.5, -24, 5, 36); g.fillStyle = steel; g.beginPath(); g.moveTo(2, -24); g.quadraticCurveTo(18, -20, 15, -6); g.lineTo(2, -10); g.closePath(); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.5; g.stroke(); }
  else if (key === 'spear') { g.translate(0, 14); g.fillStyle = wood; g.fillRect(-2, -26, 4, 32); g.translate(0, -24); blade(12, 4); }
  else if (key === 'daggers') { for (const s of [-1, 1]) { g.save(); g.translate(s * 7, 8); g.rotate(s * 0.25); blade(18, 3); g.fillStyle = gold; g.fillRect(-6, -1, 12, 3); g.fillStyle = wood; g.fillRect(-2, 2, 4, 6); g.restore(); } }
  else if (key === 'bow') { g.rotate(-Math.PI / 4); g.strokeStyle = wood; g.lineWidth = 4; g.beginPath(); g.moveTo(-6, -18); g.quadraticCurveTo(14, 0, -6, 18); g.stroke(); g.strokeStyle = steel; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-6, -18); g.lineTo(-6, 18); g.stroke(); g.strokeStyle = steel; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-12, 0); g.lineTo(16, 0); g.stroke(); }
  else if (key === 'hammer') { g.translate(0, 8); g.fillStyle = wood; g.fillRect(-2.5, -18, 5, 30); g.fillStyle = '#8d939c'; g.fillRect(-13, -28, 26, 13); g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.5; g.strokeRect(-13, -28, 26, 13); }
  else if (key === 'trident') { g.translate(0, 10); g.fillStyle = '#d9b45a'; g.fillRect(-2, -20, 4, 30); g.strokeStyle = '#bfe8f0'; g.lineWidth = 3; g.beginPath(); g.moveTo(-9, -30); g.lineTo(-9, -20); g.lineTo(9, -20); g.lineTo(9, -30); g.moveTo(0, -34); g.lineTo(0, -20); g.stroke(); }
  g.restore();
}

// ----- The shop (walk-around room between Tower 1 and Tower 2) -----
const SHOP_SPOTS = [[235, 330], [385, 330], [535, 330], [685, 330], [235, 530], [385, 530], [535, 530], [685, 530]];
const SHOP_DOOR = { x: ROOM.w / 2, y: 0 };
function shuffled(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = randi(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function makeStock() {
  const p = G.p, s = [];
  for (const k of shuffled(Object.keys(WEAPONS).filter((k) => k !== p.weapon && weaponAvailable(k))).slice(0, 2)) s.push({ type: 'weapon', key: k, price: WEAPON_PRICE });
  s.push({ type: 'wup', price: UPGRADE_PRICE });
  for (const id of ['potion', 'heart']) s.push({ type: 'item', id, price: ITEMS[id].price });
  const extras = Object.keys(ITEMS).filter((id) => ITEMS[id].forSale !== false && !['potion', 'heart'].includes(id));
  for (const id of shuffled(extras)) { if (s.length >= SHOP_SPOTS.length) break; s.push({ type: 'item', id, price: ITEMS[id].price }); }
  return s.map((st, i) => ({ ...st, x: SHOP_SPOTS[i][0], y: SHOP_SPOTS[i][1], sold: false }));
}
function standName(st) {
  if (st.type === 'weapon') return WEAPONS[st.key].name;
  if (st.type === 'wup') return `${WEAPONS[G.p.weapon].name} Upgrade`;
  return ITEMS[st.id].name;
}
function standDesc(st) {
  const p = G.p;
  if (st.type === 'weapon') {
    const w = WEAPONS[st.key], l = weaponLevel(p, st.key);
    return `Swap your ${WEAPONS[p.weapon].name} for this. Special: ${w.special.name}.${l > 1 ? ` Your Level ${l} is kept.` : ''}`;
  }
  if (st.type === 'wup') {
    const k = p.weapon, l = weaponLevel(p, k);
    if (l >= WEAPON_MAX_LVL) return `Your ${WEAPONS[k].name} is already at the max level (${WEAPON_MAX_LVL}). Switch weapons to upgrade another one.`;
    return `Upgrades the weapon you're holding. Level ${l} → ${l + 1}: ${weaponUpDesc(WEAPONS[k].name, k, l + 1)}`;
  }
  return ITEMS[st.id].desc;
}
// Why a stand can't be bought right now ('' = it can)
function standBlock(st) {
  const p = G.p;
  if (st.sold) return 'Sold';
  if (st.type === 'weapon' && st.key === p.weapon) return 'You have it';
  if (st.type === 'wup' && weaponLevel(p) >= WEAPON_MAX_LVL) return 'Max level';
  if (st.type === 'item') {
    const it = ITEMS[st.id];
    if (it.kind === 'bag' && !p.bag.find((b) => b.id === st.id) && p.bag.length >= bagSlots()) return 'Bag full';
    if (it.kind === 'passive' && p.passives[st.id]) return 'You have it';
    if (st.id === 'fullheal' && p.hp >= p.maxHp) return 'Health is full';
  }
  if ((p.coins || 0) < st.price) return `Need ${st.price - (p.coins || 0)} more`;
  return '';
}
function buyStand(st) {
  if (!G || G.phase !== 'shop' || standBlock(st)) return;
  const p = G.p;
  if (st.type === 'weapon') { p.weapon = st.key; p.atkCount = 0; p.cd2 = Math.min(p.cd2, WEAPONS[st.key].special.cd); }
  else if (st.type === 'wup') { p.wlvl[p.weapon] = Math.min(WEAPON_MAX_LVL, weaponLevel(p) + 1); p.atkCount = 0; }
  else {
    const it = ITEMS[st.id];
    if (st.id === 'fullheal') healPlayer(p.maxHp);
    else if (st.id === 'heart') { p.maxHp += 20; healPlayer(20); }
    else if (it.kind === 'bag') { if (!addToBag(st.id, it.qty || 1)) return; }
    else if (it.kind === 'passive') p.passives[st.id] = 1;
  }
  p.coins -= st.price; st.sold = true;
  addRing(st.x, st.y, 10, 60, 0.4, 'rgba(250,220,130,0.9)', 4);
  addText(st.x, st.y - 40, '-' + st.price, GOLD, 24);
  banner(`Bought: ${standName(st)}`, '');
  saveRun('shop');
}
function enterShop(stock) {
  G.floor = TOWER_FLOORS; G.phase = 'shop';
  G.enemies.length = 0; G.projs.length = 0; G.tele.length = 0; G.spawns.length = 0; G.fx.length = 0;
  G.coins = []; G.chests = []; G.traps = []; G.bombs = []; G.hazards = []; G.bosses = []; G.pool = null;
  G.buffs = { rage: 0, swift: 0 };
  const p = G.p;
  p.x = ROOM.w / 2; p.y = ROOM.h * 0.84; p.face = -Math.PI / 2; p.dash = null; p.poison = 0;
  G.cam.x = p.x; G.cam.y = p.y;
  G.shop = { stands: stock || makeStock() };
  buildFloor(TOWER_FLOORS); rebuildBossBars();
  banner('The Shop', G.fromDraft ? `You have ${T2_START_COINS} coins to spend` : 'Walk up to an item to buy it');
  G.shopIntroT = G.fromDraft ? 7 : 0; G.fromDraft = false;
  saveRun('shop');
  setState('playing');
}
// In the shop, nudge the camera so the item you're standing at is never hidden under the info panel
function shopCamY() {
  const p = G.p, st = G.shopNear;
  if (!st || st === 'door' || shopPanel.classList.contains('hidden')) return p.y;
  const pb = shopPanel.getBoundingClientRect().bottom + 14;
  const limit = st.y - 52 - (pb - viewCY) / scale;  // camera y that puts the stand's top just below the panel
  return Math.min(p.y, Math.max(limit, p.y - (H * 0.42 - 40) / scale));
}
function leaveShop() { if (!G || G.phase !== 'shop') return; G.shop = null; saveRun('tower'); setState('tower'); }
function shopTarget() {
  const p = G.p;
  if (p.y < 120 && Math.abs(p.x - SHOP_DOOR.x) < 110) return 'door';
  let best = null, bd = 88;
  for (const st of G.shop.stands) { const d = Math.hypot(p.x - st.x, p.y - st.y); if (d < bd) { bd = d; best = st; } }
  return best;
}
function updateShop() {
  const p = G.p;
  if (G.shopIntroT > 0) G.shopIntroT -= 1 / 60;
  // stands are solid: walk around them
  for (const st of G.shop.stands) {
    const dx = p.x - st.x, dy = p.y - st.y;
    if (Math.abs(dx) < 46 + p.r && Math.abs(dy) < 26 + p.r) {
      const ox = 46 + p.r - Math.abs(dx), oy = 26 + p.r - Math.abs(dy);
      if (ox < oy) p.x += Math.sign(dx || 1) * ox; else p.y += Math.sign(dy || 1) * oy;
    }
  }
  G.shopNear = shopTarget();
}
function drawShop() {
  const g = ctx, s = G.shop;
  // rug down the middle
  g.fillStyle = 'rgba(120,40,40,0.55)'; g.fillRect(ROOM.w / 2 - 70, 0, 140, ROOM.h);
  g.strokeStyle = 'rgba(220,180,110,0.6)'; g.lineWidth = 4; g.strokeRect(ROOM.w / 2 - 62, -10, 124, ROOM.h + 20);
  // the door to Tower 2 in the top wall, glowing like water
  const dx = SHOP_DOOR.x;
  const gr = g.createLinearGradient(0, -WALL, 0, 30);
  gr.addColorStop(0, '#0d2a3a'); gr.addColorStop(1, `rgba(90,190,230,${0.55 + 0.15 * Math.sin(clock * 2)})`);
  g.fillStyle = gr; g.beginPath(); g.moveTo(dx - 60, 4); g.lineTo(dx - 60, -WALL + 14); g.quadraticCurveTo(dx, -WALL - 20, dx + 60, -WALL + 14); g.lineTo(dx + 60, 4); g.closePath(); g.fill();
  g.strokeStyle = '#c9a86a'; g.lineWidth = 4; g.stroke();
  g.font = '900 22px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.strokeText('▲ TOWER 2', dx, 60); g.fillStyle = '#cdeefa'; g.fillText('▲ TOWER 2', dx, 60);
  g.font = '900 26px system-ui, sans-serif'; g.strokeText('SHOP', dx, ROOM.h - 60); g.fillStyle = '#f0dcae'; g.fillText('SHOP', dx, ROOM.h - 60);
  for (const st of s.stands) {
    const near = G.shopNear === st;
    if (near && !st.sold) { g.fillStyle = 'rgba(255,225,140,0.22)'; circle(g, st.x, st.y, 66); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(st.x - 44, st.y + 6, 92, 26);
    g.fillStyle = '#6e4c2c'; g.fillRect(st.x - 46, st.y - 22, 92, 44);  // table
    g.fillStyle = '#8a6440'; g.fillRect(st.x - 46, st.y - 22, 92, 30);
    g.strokeStyle = '#3d2814'; g.lineWidth = 2.5; g.strokeRect(st.x - 46, st.y - 22, 92, 44);
    if (st.sold) {
      g.font = '900 18px system-ui, sans-serif'; g.fillStyle = 'rgba(255,240,210,0.65)'; g.fillText('SOLD', st.x, st.y - 6);
      continue;
    }
    const bob = Math.sin(clock * 2.5 + st.x * 0.01) * 3;
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(st.x, st.y - 2, 18, 6, 0, 0, TAU); g.fill();
    if (st.type === 'item') drawItemIcon(g, st.id, st.x, st.y - 24 + bob, 46);
    else {
      drawWeaponIcon(g, st.type === 'wup' ? G.p.weapon : st.key, st.x, st.y - 24 + bob, 46);
      if (st.type === 'wup') { g.fillStyle = '#6ee68a'; g.beginPath(); g.moveTo(st.x + 26, st.y - 44 + bob); g.lineTo(st.x + 36, st.y - 30 + bob); g.lineTo(st.x + 16, st.y - 30 + bob); g.closePath(); g.fill(); g.fillRect(st.x + 22, st.y - 31 + bob, 8, 10); }
    }
    // price tag
    const can = (G.p.coins || 0) >= st.price;
    g.fillStyle = 'rgba(20,18,14,0.85)'; g.fillRect(st.x - 34, st.y + 26, 68, 24);
    drawCoin(g, st.x - 20, st.y + 38, 7, 0);
    g.font = '900 17px system-ui, sans-serif'; g.fillStyle = can ? '#f6e2a0' : '#d88a80'; g.textAlign = 'left';
    g.fillText(String(st.price), st.x - 9, st.y + 39); g.textAlign = 'center';
  }
}

// ----- Shop panel, Item button and status chips (DOM) -----
const shopPanel = $('#shopPanel'), shopBuy = $('#shopBuy'), btnItem = $('#btnItem'), btnItemNext = $('#btnItemNext'), hudChips = $('#hudChips');
function updateShopPanel() {
  const near = G && state === 'playing' && G.phase === 'shop' ? G.shopNear : null;
  const intro = !near && G && state === 'playing' && G.phase === 'shop' && G.shopIntroT > 0;
  let key = 'none';
  if (intro) key = 'intro';
  else if (near === 'door') key = 'door';
  else if (near) key = `st${G.shop.stands.indexOf(near)}|${standBlock(near)}|${G.p.weapon}|${G.p.coins}`;
  setIf('shopPanel', key, () => {
    shopPanel.classList.toggle('hidden', !near && !intro);
    const nm = shopPanel.querySelector('.sp-name'), ds = shopPanel.querySelector('.sp-desc');
    if (intro) {
      nm.textContent = 'Your power-ups';
      ds.textContent = perkSummary().split('\n')[0].replace(/^Power-ups: /, '');
      shopBuy.textContent = 'Got it'; shopBuy.disabled = false;
      return;
    }
    if (!near) return;
    if (near === 'door') {
      nm.textContent = 'Leave the shop';
      ds.textContent = 'Head into Tower 2. You can\u2019t come back to this shop.';
      shopBuy.textContent = 'Go to Tower 2'; shopBuy.disabled = false;
      return;
    }
    const why = standBlock(near);
    nm.textContent = standName(near);
    ds.textContent = standDesc(near);
    shopBuy.disabled = !!why;
    shopBuy.innerHTML = why ? why : `Buy · <span class="coin-ico"></span>${near.price}`;
  });
}
function shopAction() {
  if (!G || G.phase !== 'shop' || state !== 'playing') return;
  const near = G.shopNear;
  if (!near && G.shopIntroT > 0) { G.shopIntroT = 0; return; }
  if (near === 'door') leaveShop(); else if (near) buyStand(near);
}
function updateItemButton() {
  const p = G && G.p, slot = p && p.bag[p.bagSel];
  setIf('hasItem', !!slot, (v) => document.body.classList.toggle('has-item', v));
  setIf('multiItem', !!(p && p.bag.length > 1), (v) => document.body.classList.toggle('multi-item', v));
  if (!slot) return;
  setIf('itemIcon', slot.id, (id) => {
    const cv = btnItem.querySelector('canvas'), d = Math.min(window.devicePixelRatio || 1, 2), sz = 64;
    cv.width = sz * d; cv.height = sz * d;
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, sz, sz);
    drawItemIcon(g, id, sz / 2, sz / 2, 40);
    btnItem.setAttribute('aria-label', `Use ${ITEMS[id].name}`);
  });
  setIf('itemN', slot.n, (n) => { btnItem.querySelector('.cnt').textContent = n > 1 ? '×' + n : ''; });
}
function updateChips() {
  if (!G) return;
  const p = G.p, b = G.buffs || {};
  const parts = [`<span class="chip coin"><span class="coin-ico"></span>${p.coins || 0}</span>`];
  if (b.rage > 0) parts.push(`<span class="chip rage">Rage ${Math.ceil(b.rage)}</span>`);
  if (b.swift > 0) parts.push(`<span class="chip swift">Swift ${Math.ceil(b.swift)}</span>`);
  if (p.charm > 0) parts.push(`<span class="chip charm">Shield ${p.charm}</span>`);
  if (p.passives && p.passives.phoenix) parts.push('<span class="chip phoenix">Phoenix</span>');
  if (p.passives && p.passives.lucky) parts.push('<span class="chip coin">Lucky</span>');
  const html = parts.join('');
  setIf('chips', html, (v) => { hudChips.innerHTML = v; measureHud(); });
}
// Boss bars and the shop panel sit just below the top-left HUD, which grows when chips wrap to more rows
function measureHud() {
  const hl = document.querySelector('.hud-left');
  if (hl) document.documentElement.style.setProperty('--hudBottom', Math.round(hl.getBoundingClientRect().bottom) + 'px');
}
window.addEventListener('resize', () => setTimeout(measureHud, 50));
bindHold(btnItem, () => useItem(), () => {});
btnItemNext.addEventListener('pointerdown', (e) => { e.preventDefault(); nextItem(); });
shopBuy.addEventListener('click', shopAction);

// Phoenix Feather check, used everywhere the player can fall
// Spiked Plate (Silver+): enemies that touch you get hurt
function thornsHit(e) {
  const t = gs().thorns;
  if (!t || e.dead) return;
  hitEnemy(e, (8 + 1.5 * dmgFloor(G.floor)) * t, G.p.x, G.p.y, 120, false);
}
function playerDown() {
  const g = gs();
  if (g.lastStand && !G.lastStandUsed) { // Knight's Helm (Silver+)
    const p0 = G.p; G.lastStandUsed = true;
    p0.hp = 1 + (g.lastStandHeal || 0); p0.invuln = 1.5;
    addRing(p0.x, p0.y, p0.r, p0.r * 3.5, 0.5, 'rgba(230,235,245,0.95)', 6);
    addText(p0.x, p0.y - p0.r - 14, "Knight's Helm saved you!", '#e6ecf5', 22);
    return;
  }
  const p = G.p;
  if (p.passives && p.passives.phoenix) {
    p.passives.phoenix = 0;
    p.hp = Math.ceil(p.maxHp / 2); p.invuln = 2.2; p.poison = 0; p.hurtFlash = 0;
    for (let i = 0; i < 3; i++) addRing(p.x, p.y, p.r, p.r * (4 + i * 1.5), 0.6 + i * 0.15, 'rgba(255,170,80,0.9)', 6);
    for (let i = 0; i < 30; i++) G.fx.push({ kind: 'part', x: p.x, y: p.y, vx: rand(-260, 260), vy: rand(-260, 260), t: 0, life: rand(0.5, 0.9), color: i % 2 ? '#f5c04a' : '#e8743a', size: rand(3, 6) });
    for (const e of liveEnemies()) {
      const d = dist(p, e);
      if (d < 200 && !e.boss) { const a = Math.atan2(e.y - p.y, e.x - p.x); e.kx += Math.cos(a) * 520; e.ky += Math.sin(a) * 520; }
    }
    addText(p.x, p.y - p.r - 10, '+' + p.hp, GREEN, 30);
    banner('Phoenix Feather!', 'You rose again with half your health');
    // the run was saved at the start of this floor with the feather; mark it used there too
    try { const d = JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); if (d && d.p && d.p.passives) { d.p.passives.phoenix = 0; localStorage.setItem(RUN_KEY, JSON.stringify(d)); } } catch (e) { /* ignore */ }
    return;
  }
  p.hp = 0; G.dead = true; G.deadT = 1.1;
  puff(p.x, p.y, p.color, 18);
}

// ===================== Gear (2.7.0) =====================
// 3 slots (Helm, Armor, Charm). Every piece climbs 5 tiers, each one a step up:
//   Rusty   = base stat
//   Iron    = stronger stat
//   Silver  = unlocks the piece's special ability
//   Gold    = the ability gets stronger
//   Ancient = a big extra bonus (a stat, not an ability)
// Shards are earned by playing (floors, bosses, mini-bosses) and by breaking down gear; they promote gear.
// Gear is kept forever on this device. Each run uses the gear equipped when it started.
const GEAR_TIERS = ['Rusty', 'Iron', 'Silver', 'Gold', 'Ancient'];
const GEAR_TIER_COLORS = ['#8e949c', '#f4f6f9', '#a7b4c4', '#e8c24f', '#fff3dc'];
const GEAR_SLOTS = ['helm', 'armor', 'charm'];
const GEAR_SLOT_NAMES = { helm: 'Helm', armor: 'Armor', charm: 'Charm' };
const PROMOTE_COST = [60, 150, 375, 900];          // Rusty→Iron, Iron→Silver, Silver→Gold, Gold→Ancient (about 4 wins for one piece)
const BREAKDOWN_SHARDS = [5, 15, 40, 90, 200];     // by tier
const SHARDS = { floor: 3, floorT2: 5, boss: 10, mini: 8, final: 50 };
const GEAR_DROP = { boss: 0.35, bossT2: 0.5, final: 1, mini: 1, chest: 0.08, t2StartMul: 0.6 };
const GEAR_TIER_ODDS = { t1: [70, 25, 5, 0, 0], t2: [45, 35, 16, 4, 0], final: [0, 0, 60, 35, 5] };

// Each piece: stat at Rusty / Iron, ability at Silver / Gold, and the Ancient bonus.
// apply(g, tier) adds the piece's numbers into the run's gear stats `g`.
const GEAR = {
  knightHelm: { slot: 'helm', name: "Knight's Helm",
    stat: ['+15 max health', '+25 max health'],
    ability: ['Survive a deadly hit with 1 health, once per floor', 'Also heals 30 when it saves you'],
    ancient: '+20% max health',
    apply(g, t) { g.maxHp += t >= 1 ? 25 : 15; if (t >= 2) g.lastStand = 1; if (t >= 3) g.lastStandHeal = 30; if (t >= 4) g.maxHpPct += 0.2; } },
  huntersHood: { slot: 'helm', name: "Hunter's Hood",
    stat: ['+6% damage', '+10% damage'],
    ability: ['+10% damage to bosses', '+20% damage to bosses'],
    ancient: '+12% damage to everything',
    apply(g, t) { g.dmgPct += t >= 1 ? 0.10 : 0.06; if (t >= 2) g.bossPct += t >= 3 ? 0.20 : 0.10; if (t >= 4) g.dmgPct += 0.12; } },
  diversHelm: { slot: 'helm', name: "Diver's Helm",
    stat: ['Poison, slow and ink last 25% shorter', 'Poison, slow and ink last 40% shorter'],
    ability: ['Immune to ink clouds', 'Immune to ink and slow'],
    ancient: '+10% speed',
    apply(g, t) { g.statusMul *= t >= 1 ? 0.6 : 0.75; if (t >= 2) g.inkImmune = 1; if (t >= 3) g.slowImmune = 1; if (t >= 4) g.speedPct += 0.10; } },
  chainmail: { slot: 'armor', name: 'Chainmail',
    stat: ['+15 max health', '+25 max health'],
    ability: ['Heal 5 health every time you clear a wave', 'Heal 10 health every time you clear a wave'],
    ancient: 'Health regen comes 30% faster',
    apply(g, t) { g.maxHp += t >= 1 ? 25 : 15; if (t >= 2) g.waveHeal += t >= 3 ? 10 : 5; if (t >= 4) g.regenMul *= 1.3; } },
  spikedPlate: { slot: 'armor', name: 'Spiked Plate',
    stat: ['+10 max health', '+18 max health'],
    ability: ['Enemies that touch you take damage', 'Enemies that touch you take double damage'],
    ancient: 'Take 8% less damage from everything',
    apply(g, t) { g.maxHp += t >= 1 ? 18 : 10; if (t >= 2) g.thorns = t >= 3 ? 2 : 1; if (t >= 4) g.dr += 0.08; } },
  coralShell: { slot: 'armor', name: 'Coral Shell',
    stat: ['Take 5% less damage', 'Take 8% less damage'],
    ability: ['Take 10% less damage in Tower 2', 'Take 20% less damage in Tower 2'],
    ancient: '+25 max health',
    apply(g, t) { g.dr += t >= 1 ? 0.08 : 0.05; if (t >= 2) g.drT2 += t >= 3 ? 0.20 : 0.10; if (t >= 4) g.maxHp += 25; } },
  coinPurse: { slot: 'charm', name: 'Coin Purse',
    stat: ['+10% coins', '+20% coins'],
    ability: ['Pick up coins from 50% farther away', 'Pick up coins from twice as far away'],
    ancient: '+1 bag slot (4 instead of 3)',
    apply(g, t) { g.coinPct += t >= 1 ? 0.20 : 0.10; if (t >= 2) g.reachMul *= t >= 3 ? 2 : 1.5; if (t >= 4) g.bagExtra += 1; } },
  luckyClover: { slot: 'charm', name: 'Lucky Clover',
    stat: ['Rainbow cards 1.5× more likely', 'Rainbow cards 2× more likely'],
    ability: ['1 free power-up reroll per run', '2 free power-up rerolls per run'],
    ancient: 'Power-up choices show 4 cards instead of 3',
    apply(g, t) { g.rainbowMul *= t >= 1 ? 2 : 1.5; if (t >= 2) g.rerolls += t >= 3 ? 2 : 1; if (t >= 4) g.cards = 4; } },
  swiftFeather: { slot: 'charm', name: 'Swift Feather',
    stat: ['+5% speed', '+8% speed'],
    ability: ['Speed burst for 1.5 seconds after your crawler ability', 'Speed burst lasts 2.5 seconds'],
    ancient: 'Both abilities recharge 15% faster',
    apply(g, t) { g.speedPct += t >= 1 ? 0.08 : 0.05; if (t >= 2) g.burst = t >= 3 ? 2.5 : 1.5; if (t >= 4) g.cdMul *= 0.85; } },
  battleRune: { slot: 'charm', name: 'Battle Rune',
    stat: ['Abilities recharge 8% faster', 'Abilities recharge 12% faster'],
    ability: ['Beating a boss refreshes both abilities', 'Mini-bosses refresh them too'],
    ancient: '+10% attack speed',
    apply(g, t) { g.cdMul *= t >= 1 ? 0.88 : 0.92; if (t >= 2) g.refreshBoss = 1; if (t >= 3) g.refreshMini = 1; if (t >= 4) g.atkSpdPct += 0.10; } },
};
function blankGearStats() {
  return { maxHp: 0, maxHpPct: 0, dmgPct: 0, bossPct: 0, statusMul: 1, inkImmune: 0, slowImmune: 0, speedPct: 0, waveHeal: 0, regenMul: 1,
    thorns: 0, dr: 0, drT2: 0, coinPct: 0, reachMul: 1, bagExtra: 0, rainbowMul: 1, rerolls: 0, cards: 3, burst: 0, cdMul: 1,
    refreshBoss: 0, refreshMini: 0, atkSpdPct: 0, lastStand: 0, lastStandHeal: 0 };
}
function gearStatsFor(snap) {
  const g = blankGearStats();
  for (const sl of GEAR_SLOTS) { const it = snap && snap[sl]; if (it && GEAR[it.key]) GEAR[it.key].apply(g, it.tier); }
  return g;
}
function gs() { return (G && G.gs) || blankGearStats(); }

// ----- saved gear collection (settings.gear) -----
function initGear() {
  if (!settings.gear || !Array.isArray(settings.gear.items)) {
    // a starter set so new and returning players can see how gear works
    settings.gear = { items: [], equipped: {}, shards: 0, nextId: 1 };
    for (const key of ['knightHelm', 'chainmail', 'coinPurse']) {
      const it = newGearItem(key, 0); settings.gear.equipped[GEAR[key].slot] = it.id;
    }
    settings.gear.starterGift = true;
    saveSettings();
  }
  const sg = settings.gear;
  sg.items = sg.items.filter((it) => GEAR[it.key]).map((it) => ({ id: it.id, key: it.key, tier: clamp(it.tier | 0, 0, 4) }));
  sg.shards = Math.max(0, sg.shards | 0);
  for (const sl of GEAR_SLOTS) if (sg.equipped[sl] && !sg.items.some((it) => it.id === sg.equipped[sl] && GEAR[it.key].slot === sl)) delete sg.equipped[sl];
}
function newGearItem(key, tier) {
  const sg = settings.gear, it = { id: sg.nextId++, key, tier };
  sg.items.push(it);
  return it;
}
function equippedItem(sl) { const id = settings.gear.equipped[sl]; return settings.gear.items.find((it) => it.id === id) || null; }
function gearSnapshot() {
  const snap = {};
  for (const sl of GEAR_SLOTS) { const it = equippedItem(sl); if (it) snap[sl] = { key: it.key, tier: it.tier }; }
  return snap;
}
function gearName(it) { return `${GEAR_TIERS[it.tier]} ${GEAR[it.key].name}`; }

// ----- earning shards and finding gear during a run -----
function addShards(n, why) {
  if (!G || n <= 0) return;
  settings.gear.shards += n; saveSettings();
  G.runShards = (G.runShards || 0) + n;
  G.shardLog = G.shardLog || {};
  G.shardLog[why] = (G.shardLog[why] || 0) + 1;
  syncRunRewards();
}
// keep the run's reward summary in the saved run too, so quitting and continuing doesn't lose it
function syncRunRewards() {
  try {
    const d = JSON.parse(localStorage.getItem(RUN_KEY) || 'null');
    if (!d) return;
    d.runShards = G.runShards || 0; d.shardLog = G.shardLog || {}; d.runGear = G.runGear || [];
    localStorage.setItem(RUN_KEY, JSON.stringify(d));
  } catch (e) { /* ignore */ }
}
// a boss or mini-boss reward that must not be paid twice if you quit and replay the floor
function rewardOnce(key) {
  if (!G) return false;
  G.rewarded = G.rewarded || [];
  if (G.rewarded.includes(key)) return false;
  G.rewarded.push(key);
  try {
    const d = JSON.parse(localStorage.getItem(RUN_KEY) || 'null');
    if (d && d.stage === 'floor' && d.floor === G.floor) { d.rewarded = G.rewarded.slice(); localStorage.setItem(RUN_KEY, JSON.stringify(d)); }
  } catch (e) { /* ignore */ }
  return true;
}
function pickWeighted(weights) {
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) { if ((r -= weights[i]) < 0) return i; }
  return 0;
}
function rollGear(source) {
  if (!G) return;
  const t2 = towerOf(G.floor) === 2;
  let chance = source === 'final' ? GEAR_DROP.final : source === 'mini' ? GEAR_DROP.mini : source === 'chest' ? GEAR_DROP.chest : t2 ? GEAR_DROP.bossT2 : GEAR_DROP.boss;
  if (G.t2start && source !== 'final') chance *= GEAR_DROP.t2StartMul;
  if (Math.random() >= chance) return;
  const tier = pickWeighted(source === 'final' ? GEAR_TIER_ODDS.final : t2 ? GEAR_TIER_ODDS.t2 : GEAR_TIER_ODDS.t1);
  const keys = Object.keys(GEAR), key = keys[randi(0, keys.length - 1)];
  const it = newGearItem(key, tier); saveSettings();
  G.runGear = G.runGear || []; G.runGear.push({ key, tier }); syncRunRewards();
  toast(`New gear: ${gearName(it)}!`, 'Equip it from Gear on the main menu');
}
function onEnemyRewards(e) {
  const p = G.p;
  if (e.boss) {
    if (rewardOnce('boss:' + e.name)) {
      addShards(SHARDS.boss, 'boss');
      const final = G.floor === MAX_FLOOR;
      if (final) addShards(SHARDS.final, 'final');
      rollGear(final ? 'final' : 'boss');
    }
    if (gs().refreshBoss) refreshAbilities();
  } else if (e.mini) {
    if (rewardOnce('mini:' + e.type)) { addShards(SHARDS.mini, 'mini'); rollGear('mini'); }
    if (gs().refreshMini) refreshAbilities();
  }
  function refreshAbilities() { if (p.cd1 > 0 || p.cd2 > 0) { p.cd1 = 0; p.cd2 = 0; addText(p.x, p.y - p.r - 26, 'Abilities ready!', '#c9b6ff', 22); } }
}
function shardSummary() {
  const L = G.shardLog || {}, parts = [];
  if (L.floor) parts.push(`${L.floor} floor${L.floor > 1 ? 's' : ''}`);
  if (L.boss) parts.push(`${L.boss} boss${L.boss > 1 ? 'es' : ''}`);
  if (L.mini) parts.push(`${L.mini} mini-boss${L.mini > 1 ? 'es' : ''}`);
  if (L.mastery) parts.push(`${L.mastery} mastery tier${L.mastery > 1 ? 's' : ''}`);
  if (L.final) parts.push('the Leviathan bonus');
  return `+${G.runShards || 0} shards` + (parts.length ? ` (${parts.join(', ')})` : '');
}
function fillRunRewards(el) {
  el.innerHTML = '';
  const s = document.createElement('div'); s.className = 'rr-shards'; s.innerHTML = '<span class="shard-ico"></span>' + shardSummary(); el.appendChild(s);
  if (G.runGear && G.runGear.length) {
    const g = document.createElement('div'); g.className = 'rr-gear'; g.textContent = 'Gear found: ';
    G.runGear.forEach((it, i) => {
      const sp = document.createElement('span'); sp.className = 'tier-text t' + it.tier; sp.textContent = gearName(it);
      g.appendChild(sp); if (i < G.runGear.length - 1) g.appendChild(document.createTextNode(', '));
    });
    el.appendChild(g);
  }
}

// ----- gear icons (canvas) -----
function drawGearIcon(g, key, tier, x, y, s) {
  const col = GEAR_TIER_COLORS[tier], dark = 'rgba(0,0,0,0.55)';
  g.save(); g.translate(x, y); g.scale(s / 40, s / 40); g.lineJoin = 'round'; g.lineCap = 'round';
  // glow behind the shinier tiers
  if (tier >= 2) {
    const gl = g.createRadialGradient(0, 0, 4, 0, 0, 24);
    gl.addColorStop(0, tier === 4 ? 'rgba(255,255,255,0.5)' : tier === 3 ? 'rgba(255,215,100,0.45)' : 'rgba(220,230,245,0.35)');
    gl.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gl; g.beginPath(); g.arc(0, 0, 24, 0, TAU); g.fill();
  }
  g.fillStyle = col; g.strokeStyle = dark; g.lineWidth = 2;
  if (tier === 4) { // Ancient: rainbow outline that slowly turns
    let rb;
    if (g.createConicGradient) rb = g.createConicGradient(clock * 1.2, 0, 0);
    else rb = g.createLinearGradient(-18, -18, 18, 18);
    ['#ff5f6d', '#ffb347', '#ffe66d', '#7ee081', '#5ecbff', '#9b8cff', '#ff6fd8', '#ff5f6d'].forEach((cc, i, a) => rb.addColorStop(i / (a.length - 1), cc));
    g.strokeStyle = rb; g.lineWidth = 3;
  }
  const path = () => { g.fill(); g.stroke(); };
  switch (key) {
    case 'knightHelm':
      g.beginPath(); g.moveTo(-13, 12); g.lineTo(-13, -2); g.quadraticCurveTo(-13, -16, 0, -16); g.quadraticCurveTo(13, -16, 13, -2); g.lineTo(13, 12); g.closePath(); path();
      g.fillStyle = '#2a2d33'; g.fillRect(-10, -3, 20, 4); g.fillRect(-1.5, 1, 3, 9); break;
    case 'huntersHood':
      g.beginPath(); g.moveTo(-14, 14); g.quadraticCurveTo(-16, -8, 0, -17); g.quadraticCurveTo(16, -8, 14, 14); g.quadraticCurveTo(0, 8, -14, 14); g.closePath(); path();
      g.fillStyle = '#23262b'; g.beginPath(); g.ellipse(0, 2, 7, 8, 0, 0, TAU); g.fill();
      g.fillStyle = '#e8d38a'; g.fillRect(-4, 0, 2.5, 2.5); g.fillRect(1.5, 0, 2.5, 2.5); break;
    case 'diversHelm':
      g.beginPath(); g.arc(0, -1, 15, 0, TAU); path();
      g.fillStyle = 'rgba(120,200,230,0.85)'; g.beginPath(); g.arc(0, -1, 8, 0, TAU); g.fill(); g.stroke();
      g.fillStyle = col; for (const [bx, by] of [[0, -13], [12, -1], [-12, -1], [0, 11]]) { g.beginPath(); g.arc(bx, by, 2.5, 0, TAU); g.fill(); } break;
    case 'chainmail':
    case 'spikedPlate':
      g.beginPath(); g.moveTo(-15, -12); g.lineTo(-7, -15); g.quadraticCurveTo(0, -10, 7, -15); g.lineTo(15, -12); g.lineTo(12, 0); g.lineTo(11, 15); g.lineTo(-11, 15); g.lineTo(-12, 0); g.closePath(); path();
      if (key === 'chainmail') { // rings in staggered rows, centered on the plate
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1.2;
        let row = 0;
        for (let yy = -6; yy <= 10; yy += 4, row++) {
          const n = row % 2 ? 4 : 5, start = -((n - 1) * 4) / 2;
          for (let i = 0; i < n; i++) { g.beginPath(); g.arc(start + i * 4, yy, 1.6, 0, TAU); g.stroke(); }
        }
      } else { // mirrored spikes on the shoulders and sides, round stud in the middle
        g.fillStyle = '#e9ecf0';
        for (const [sx, sy, a] of [[-15, -12, -2.4], [15, -12, -0.74], [-12, 3, Math.PI], [12, 3, 0]]) { g.save(); g.translate(sx, sy); g.rotate(a); g.beginPath(); g.moveTo(0, -3); g.lineTo(7, 0); g.lineTo(0, 3); g.closePath(); g.fill(); g.stroke(); g.restore(); }
        g.beginPath(); g.arc(0, 1, 3.2, 0, TAU); g.fill(); g.stroke();
      }
      break;
    case 'coralShell':
      g.beginPath(); g.moveTo(0, 15); g.lineTo(-15, -2); g.quadraticCurveTo(-12, -16, 0, -16); g.quadraticCurveTo(12, -16, 15, -2); g.closePath(); path();
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1.5; for (const a of [-0.9, -0.45, 0, 0.45, 0.9]) { g.beginPath(); g.moveTo(0, 13); g.lineTo(Math.sin(a) * 15, -14 + Math.abs(a) * 6); g.stroke(); }
      g.fillStyle = '#fbe9ee'; g.beginPath(); g.arc(0, 9, 3, 0, TAU); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.2; g.stroke(); break;
    case 'coinPurse':
      g.beginPath(); g.moveTo(-6, -10); g.quadraticCurveTo(-16, 0, -13, 10); g.quadraticCurveTo(0, 17, 13, 10); g.quadraticCurveTo(16, 0, 6, -10); g.closePath(); path();
      g.fillStyle = '#5a3f22'; g.fillRect(-7, -13, 14, 4); drawCoin(g, 0, 3, 6, 0); break;
    case 'luckyClover':
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.arc(Math.cos(a) * 7, Math.sin(a) * 7 - 2, 7, 0, TAU); path(); }
      g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 4); g.quadraticCurveTo(3, 12, 8, 16); g.stroke(); break;
    case 'swiftFeather':
      g.beginPath(); g.moveTo(-12, 15); g.quadraticCurveTo(-12, -6, 12, -16); g.quadraticCurveTo(14, 4, -12, 15); g.closePath(); path();
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-14, 17); g.quadraticCurveTo(-2, 2, 11, -14); g.stroke(); break;
    case 'battleRune':
      g.beginPath(); g.moveTo(0, -16); g.lineTo(13, -6); g.lineTo(10, 13); g.lineTo(-10, 13); g.lineTo(-13, -6); g.closePath(); path();
      g.strokeStyle = tier >= 2 ? '#8a6dff' : '#2a2d33'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(-4, -8); g.lineTo(4, -1); g.lineTo(-4, 4); g.lineTo(4, 9); g.stroke(); break;
  }
  // moving shine on Silver, Gold and Ancient
  if (tier >= 2) {
    const k = ((clock * 0.6 + key.length * 0.13) % 1.6) / 1.6;
    if (k < 0.6) {
      g.save(); g.beginPath(); g.arc(0, 0, 17, 0, TAU); g.clip();
      const sx = -24 + (k / 0.6) * 48; g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(sx - 8, 18); g.lineTo(sx + 8, -18); g.stroke(); g.restore();
    }
  }
  if (tier === 4) { // Ancient: little sparkles
    const sc = ['#ff6f91', '#7ee081', '#5ecbff'];
    for (let i = 0; i < 3; i++) { const a = clock * 1.5 + i * 2.1, r = 19; const sz = 2 + 1.5 * Math.sin(clock * 4 + i); g.fillStyle = sc[i]; g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, Math.max(0.5, sz), 0, TAU); g.fill(); }
  }
  g.restore();
}

// ----- Gear screen -----
let gearSel = null, breakArm = 0;
function gearStatLines(snap) {
  const g = gearStatsFor(snap), out = [];
  if (g.maxHp) out.push(`+${g.maxHp} max health`);
  if (g.maxHpPct) out.push(`+${Math.round(g.maxHpPct * 100)}% max health`);
  if (g.dmgPct) out.push(`+${Math.round(g.dmgPct * 100)}% damage`);
  if (g.bossPct) out.push(`+${Math.round(g.bossPct * 100)}% boss damage`);
  if (g.dr) out.push(`${Math.round(g.dr * 100)}% less damage taken`);
  if (g.speedPct) out.push(`+${Math.round(g.speedPct * 100)}% speed`);
  if (g.coinPct) out.push(`+${Math.round(g.coinPct * 100)}% coins`);
  if (g.cdMul < 1) out.push(`abilities ${Math.round((1 - g.cdMul) * 100)}% faster`);
  if (g.atkSpdPct) out.push(`+${Math.round(g.atkSpdPct * 100)}% attack speed`);
  return out.length ? out.join(' · ') : 'Nothing equipped';
}
function gearCard(it, opts = {}) {
  const card = document.createElement('button');
  card.className = 'gear-card t' + (it ? it.tier : 'none') + (opts.slot ? ' slot' : '') + (it && opts.equipped ? ' equipped' : '');
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; card.appendChild(cv);
  if (it) {
    const c2 = cv.getContext('2d'); c2.scale(2, 2); drawGearIcon(c2, it.key, it.tier, 32, 32, 50);
    card.dataset.key = it.key; card.dataset.tier = it.tier;
  }
  const nm = document.createElement('div'); nm.className = 'gc-name'; nm.textContent = it ? GEAR[it.key].name : `No ${GEAR_SLOT_NAMES[opts.slot].toLowerCase()}`; card.appendChild(nm);
  const tl = document.createElement('div'); tl.className = 'gc-tier'; tl.textContent = it ? GEAR_TIERS[it.tier] : 'Empty'; card.appendChild(tl);
  if (opts.slot) { const sl = document.createElement('div'); sl.className = 'gc-slot'; sl.textContent = GEAR_SLOT_NAMES[opts.slot]; card.prepend(sl); }
  if (it) card.addEventListener('click', () => showGearDetail(it.id));
  card.setAttribute('aria-label', it ? `${gearName(it)}${opts.equipped ? ', equipped' : ''}` : `Empty ${GEAR_SLOT_NAMES[opts.slot]} slot`);
  return card;
}
function showGear() {
  initGear();
  const sg = settings.gear;
  $('#gearShards').innerHTML = `<span class="shard-ico"></span>${sg.shards} shards`;
  $('#gearNote').classList.toggle('hidden', !loadRun());
  const slots = $('#gearSlots'); slots.innerHTML = '';
  for (const sl of GEAR_SLOTS) slots.appendChild(gearCard(equippedItem(sl), { slot: sl, equipped: true }));
  $('#gearTotals').textContent = gearStatLines(gearSnapshot());
  const bag = $('#gearBag'); bag.innerHTML = '';
  const eq = new Set(Object.values(sg.equipped));
  const list = sg.items.slice().sort((a, b) => GEAR_SLOTS.indexOf(GEAR[a.key].slot) - GEAR_SLOTS.indexOf(GEAR[b.key].slot) || b.tier - a.tier || a.key.localeCompare(b.key));
  for (const it of list) bag.appendChild(gearCard(it, { equipped: eq.has(it.id) }));
  $('#gearEmpty').classList.toggle('hidden', list.length > 0);
  $('#gearDetail').classList.add('hidden');
  if (settings.gear.starterGift) { settings.gear.starterGift = false; saveSettings(); toast('A starter set of gear!', 'Play to earn shards and find better gear'); }
  setState('gear');
}
function showGearDetail(id) {
  const sg = settings.gear, it = sg.items.find((x) => x.id === id);
  if (!it) return;
  gearSel = id; breakArm = 0;
  const def = GEAR[it.key], box = $('#gearDetail');
  const cv = box.querySelector('canvas'); cv.width = 192; cv.height = 192;
  const c2 = cv.getContext('2d'); c2.setTransform(2, 0, 0, 2, 0, 0); c2.clearRect(0, 0, 96, 96); drawGearIcon(c2, it.key, it.tier, 48, 48, 74);
  const nm = box.querySelector('.gd-name'); nm.textContent = def.name; nm.className = 'gd-name tier-text t' + it.tier;
  box.querySelector('.gd-tier').textContent = `${GEAR_TIERS[it.tier]} ${GEAR_SLOT_NAMES[def.slot]}`;
  const rows = box.querySelector('.gd-rows'); rows.innerHTML = '';
  // one row per tier, in order; rows above your tier are locked
  const row = (tier, what, text, state) => {
    const r = document.createElement('div'); r.className = `gd-row t${tier} ${state}`;
    r.innerHTML = `<div class="gd-label"><span class="tier-text t${tier}"></span><span class="gd-what"></span></div><div class="gd-text"></div>`;
    r.querySelector('.tier-text').textContent = GEAR_TIERS[tier];
    r.querySelector('.gd-what').textContent = ' · ' + what + (state === 'off' ? ' · locked' : state === 'past' ? ' · replaced by Iron' : '');
    r.querySelector('.gd-text').textContent = text;
    rows.appendChild(r);
  };
  const t = it.tier;
  row(0, 'base stat', def.stat[0], t >= 1 ? 'past' : 'on');
  row(1, 'stronger stat', def.stat[1], t >= 1 ? 'on' : 'off');
  row(2, 'ability', def.ability[0], t >= 2 ? 'on' : 'off');
  row(3, 'stronger ability', def.ability[1], t >= 3 ? 'on' : 'off');
  row(4, 'Ancient bonus', def.ancient, t >= 4 ? 'on' : 'off');
  updateGearButtons();
  box.classList.remove('hidden');
}
function updateGearButtons() {
  const sg = settings.gear, it = sg.items.find((x) => x.id === gearSel);
  if (!it) return;
  const def = GEAR[it.key], isEq = sg.equipped[def.slot] === it.id;
  const eqB = $('#gearEquip'), prB = $('#gearPromote'), brB = $('#gearBreak');
  eqB.textContent = isEq ? 'Equipped' : 'Equip'; eqB.disabled = isEq;
  if (it.tier >= 4) { prB.textContent = 'Max tier (Ancient)'; prB.disabled = true; }
  else {
    const cost = PROMOTE_COST[it.tier];
    prB.innerHTML = `Promote to ${GEAR_TIERS[it.tier + 1]} · <span class="shard-ico"></span>${cost}`;
    prB.disabled = sg.shards < cost;
    if (sg.shards < cost) prB.innerHTML += ` <small>(need ${cost - sg.shards} more)</small>`;
  }
  brB.disabled = isEq;
  brB.innerHTML = isEq ? 'Equipped gear can\u2019t be broken down'
    : breakArm ? `Tap again to break it down for ${BREAKDOWN_SHARDS[it.tier]} shards`
    : `Break down · +<span class="shard-ico"></span>${BREAKDOWN_SHARDS[it.tier]}`;
  brB.classList.toggle('danger', !!breakArm);
}
function gearEquip() {
  const sg = settings.gear, it = sg.items.find((x) => x.id === gearSel);
  if (!it) return;
  sg.equipped[GEAR[it.key].slot] = it.id; saveSettings();
  const keep = gearSel; showGear(); showGearDetail(keep);
}
function gearPromote() {
  const sg = settings.gear, it = sg.items.find((x) => x.id === gearSel);
  if (!it || it.tier >= 4) return;
  const cost = PROMOTE_COST[it.tier];
  if (sg.shards < cost) return;
  sg.shards -= cost; it.tier++; saveSettings();
  const keep = gearSel; showGear(); showGearDetail(keep);
  toast(`${GEAR[it.key].name} is now ${GEAR_TIERS[it.tier]}!`, it.tier === 2 ? 'Its ability is unlocked' : it.tier === 3 ? 'Its ability got stronger' : it.tier === 4 ? 'Ancient bonus unlocked!' : 'Its stat got stronger');
}
function gearBreak() {
  const sg = settings.gear, it = sg.items.find((x) => x.id === gearSel);
  if (!it || Object.values(sg.equipped).includes(it.id)) return;
  if (!breakArm) { breakArm = 1; updateGearButtons(); return; }
  sg.shards += BREAKDOWN_SHARDS[it.tier];
  sg.items = sg.items.filter((x) => x.id !== it.id); saveSettings();
  gearSel = null; showGear();
}
$('#gearBtn').addEventListener('click', showGear);
$('#gearBack').addEventListener('click', () => { if (!$('#gearDetail').classList.contains('hidden')) { $('#gearDetail').classList.add('hidden'); return; } setState('menu'); });
$('#gearClose').addEventListener('click', () => $('#gearDetail').classList.add('hidden'));
$('#gearDetail').addEventListener('click', (e) => { if (e.target.id === 'gearDetail') $('#gearDetail').classList.add('hidden'); });
$('#gearEquip').addEventListener('click', gearEquip);
$('#gearPromote').addEventListener('click', gearPromote);
$('#gearBreak').addEventListener('click', gearBreak);
// keep the shine moving on the Gear screen
setInterval(() => {
  if (state !== 'gear') return;
  for (const card of document.querySelectorAll('#gear .gear-card[data-key]')) {
    const t = +card.dataset.tier; if (t < 2) continue;
    const cv = card.querySelector('canvas'), c2 = cv.getContext('2d'); c2.setTransform(2, 0, 0, 2, 0, 0); c2.clearRect(0, 0, 64, 64);
    drawGearIcon(c2, card.dataset.key, t, 32, 32, 50);
  }
  const box = $('#gearDetail');
  if (!box.classList.contains('hidden') && gearSel) {
    const it = settings.gear.items.find((x) => x.id === gearSel);
    if (it && it.tier >= 2) { const c2 = box.querySelector('canvas').getContext('2d'); c2.setTransform(2, 0, 0, 2, 0, 0); c2.clearRect(0, 0, 96, 96); drawGearIcon(c2, it.key, it.tier, 48, 48, 74); }
  }
}, 60);

// Power-up reroll (Lucky Clover at Silver or better)
function rerollPerks() {
  if (!G || !(G.p.rerolls > 0) || state !== 'perks') return;
  G.p.rerolls--;
  showPerks();
}
$('#perksReroll').addEventListener('click', rerollPerks);

// ===================== Main loop =====================
let last = 0;
const FRAME_GAP_PAUSE = 1.0; // seconds without drawing = the screen was covered, so pause
let lastReal = 0; // real clock (frame timestamps can be stale right after a long stall)
function frame(ts) {
  const now = performance.now();
  if (lastReal && !gapReset && (now - lastReal) / 1000 > FRAME_GAP_PAUSE && state === 'playing') autoPause();
  gapReset = false; lastReal = now;
  const gap = last ? (ts - last) / 1000 : 0;
  const dt = last ? Math.min(0.05, gap) : 0;
  last = ts;
  clock += dt;
  if (state === 'playing' && G) update(dt);
  else if (!G) menuT += dt;
  render();
  updateHud();
  requestAnimationFrame(frame);
}
// ===================== Creature Index =====================
// ===================== Creature mastery =====================
// Every creature in the Index has 3 tiers, earned by defeating it. Kills from before 2.6.0 count too.
// The bonus only applies against that one creature.
const MASTERY_GOALS = { t1: [15, 60, 150], t2: [10, 40, 100], mini: [1, 4, 10], boss: [1, 3, 6] };
// Each creature's own kill goals, based on how many a full run has (bot average):
// Bronze about half a run, Silver about 3 runs, Gold about 8 runs, so every creature takes similar effort.
const MASTERY_CREATURE_GOALS = {
  slime: [50, 300, 800], bat: [40, 250, 700], skeleton: [50, 300, 800], archer: [30, 200, 500], healer: [15, 80, 225], brute: [20, 100, 275],
  puffer: [35, 225, 600], crab: [30, 175, 450], shark: [45, 275, 700], jelly: [35, 200, 550], squid: [20, 100, 300], eel: [20, 125, 350], seahorse: [10, 55, 150],
};
const MASTERY_TIERS = ['Bronze', 'Silver', 'Gold'];
const MASTERY_DMG = [0, 0.05, 0.10, 0.15];   // extra damage you deal to it, by tier
const MASTERY_GUARD = 0.10;                  // Gold: it hits you for 10% less
const MASTERY_SHARDS = [10, 25, 50];         // shards for reaching Bronze / Silver / Gold
let masteryKind = null;
function masteryGoals(key) {
  if (!masteryKind) {
    masteryKind = {};
    const kinds = ['t1', 'boss', 't2', 'boss', 'mini'];
    INDEX_GROUPS.forEach((g, i) => { for (const it of g.items) masteryKind[it.key] = kinds[i]; });
  }
  return MASTERY_CREATURE_GOALS[key] || MASTERY_GOALS[masteryKind[key]] || null;
}
function masteryTier(key) {
  const goals = masteryGoals(key), n = (settings.kills && settings.kills[key]) || 0;
  if (!goals) return 0;
  return goals.filter((g) => n >= g).length;
}
function ixKeyOf(e) { return e.boss ? 'boss:' + e.name : e.type; }
function masteryName(key) { return key.startsWith('boss:') ? key.slice(5) : ENEMY[key] ? ENEMY[key].name : key; }
function masteryPlural(key) { const n = masteryName(key); return key.startsWith('boss:') || /s$/.test(n) ? n : n + 's'; }
// small message at the top of the screen when you reach a new tier
let toastTimer = null;
function toast(title, sub) {
  const el = $('#toast');
  el.querySelector('.t-title').textContent = title;
  el.querySelector('.t-sub').textContent = sub;
  el.classList.toggle('menu-pos', state !== 'playing' && state !== 'paused');
  el.classList.remove('hidden'); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}
function payPastMastery() {
  settings.masteryPaid = settings.masteryPaid || {};
  let total = 0;
  for (const grp of INDEX_GROUPS) for (const it of grp.items) {
    const tier = masteryTier(it.key), done = settings.masteryPaid[it.key] || 0;
    for (let t = done; t < tier; t++) total += MASTERY_SHARDS[t];
    if (tier > done) settings.masteryPaid[it.key] = tier;
  }
  if (total) { settings.gear.shards += total; saveSettings(); setTimeout(() => toast(`Mastery rewards: +${total} shards`, 'For the mastery tiers you\u2019ve already earned'), 600); }
}
function masteryReward(tier, key) {
  const who = masteryPlural(key);
  return tier === 3 ? `+15% damage to ${who}, and they hit you 10% softer` : `+${Math.round(MASTERY_DMG[tier] * 100)}% damage to ${who}`;
}

const INDEX_GROUPS = [
  { title: 'Tower 1 creatures', items: ['slime', 'bat', 'skeleton', 'archer', 'healer', 'brute'].map((t) => ({ key: t, enemy: t })) },
  { title: 'Tower 1 bosses', items: [...BOSSES.slice(1), ...TWINS].map((b) => ({ key: 'boss:' + b.name, boss: b })) },
  { title: 'Tower 2 creatures', items: ['puffer', 'shark', 'jelly', 'crab', 'eel', 'squid', 'seahorse'].map((t) => ({ key: t, enemy: t })) },
  { title: 'Tower 2 bosses', items: BOSSES2.slice(1).map((b) => ({ key: 'boss:' + b.name, boss: b })) },
  { title: 'Mini-bosses', items: ['slimeking', 'boneknight', 'hammerhead', 'hermit'].map((t) => ({ key: t, enemy: t })) },
];
function portraitEntity(item) {
  const base = { x: 0, y: 0, flash: 0, freeze: 0, stun: 0, slow: 0, hp: 1, maxHp: 1, wob: 0.6, dead: false, portraitFace: Math.PI / 2 };
  if (item.enemy) {
    const d = ENEMY[item.enemy];
    return { ...base, type: item.enemy, r: d.r, baseR: d.r, color: d.color, mini: !!d.mini, inflate: item.enemy === 'puffer' ? 0.35 : 0, shockT: 9, aimT: 0, lunge: 0, face: Math.PI * 0.25 };
  }
  const b = item.boss;
  return { ...base, type: 'boss', boss: true, name: b.name, shape: b.shape, r: b.r, color: b.color, final: !!b.final, windup: 0, lock: 0, charging: false, face: Math.PI / 2 };
}
function drawPortrait(cv, item, found) {
  const size = 72, d = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = size * d; cv.height = size * d;
  const g = cv.getContext('2d');
  const e = portraitEntity(item);
  // how far the sprite reaches beyond its radius (long bodies and tentacles need more room)
  const reach = { hammerhead: 2.0, boneknight: 1.7, hermit: 1.5, slimeking: 1.45, eel: 3.6, hydra: 3.0, squid: 2.2, shark: 1.9, hammer: 2.0, fish: 2.3, jelly: 2.0, crab: 1.8 }[e.shape || e.type] || 1.6;
  const sc = (size * 0.42) / (e.r * reach);
  const lift = e.shape === 'eel' || e.type === 'eel' ? -e.r * 0.9 : e.type === 'jelly' || e.shape === 'jelly' ? -e.r * 0.45 : 0;
  g.setTransform(d * sc, 0, 0, d * sc, (size / 2) * d, (size / 2) * d + lift * d * sc);
  ctx = g;
  try { drawEnemy(e); } finally { ctx = mainCtx; }
  if (!found) { // undiscovered: solid silhouette
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = '#06070a'; g.fillRect(0, 0, cv.width, cv.height);
    g.globalCompositeOperation = 'source-over';
  }
}
function showIxDetail(item) {
  const n = settings.kills[item.key] || 0, goals = masteryGoals(item.key), tier = masteryTier(item.key);
  const name = item.enemy ? ENEMY[item.enemy].name : item.boss.name;
  const box = $('#ixDetail');
  drawPortrait(box.querySelector('canvas'), item, n > 0);
  box.querySelector('.ixd-name').textContent = n ? name : '???';
  box.querySelector('.ixd-kills').textContent = n ? `Defeated ${n} time${n === 1 ? '' : 's'}` : 'Defeat one to learn what it is.';
  const list = box.querySelector('.ixd-tiers'); list.innerHTML = '';
  goals.forEach((g, i) => {
    const row = document.createElement('div');
    row.className = 'ixd-tier t' + (i + 1) + (i < tier ? ' done' : '');
    const left = document.createElement('div'); left.className = 'ixd-tname';
    left.textContent = `${MASTERY_TIERS[i]} · ${g} kill${g === 1 ? '' : 's'}`;
    const right = document.createElement('div'); right.className = 'ixd-treward';
    right.textContent = (i < tier ? '✓ ' : '') + masteryReward(i + 1, item.key).replace(masteryPlural(item.key), n ? masteryPlural(item.key) : 'it').replace('they hit', n ? 'they hit' : 'it hits') + ` · +${MASTERY_SHARDS[i]} shards`;
    row.appendChild(left); row.appendChild(right); list.appendChild(row);
  });
  const nextGoal = goals[tier];
  box.querySelector('.ixd-next').textContent = tier >= 3 ? 'Fully mastered!' : `${nextGoal - n} more to reach ${MASTERY_TIERS[tier]}`;
  box.classList.remove('hidden');
}
function showIndex() {
  const wrap = $('#indexList');
  wrap.innerHTML = '';
  let total = 0, found = 0, tiersTotal = 0, tiersDone = 0;
  for (const grp of INDEX_GROUPS) {
    const h = document.createElement('h3'); h.textContent = grp.title; wrap.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'ix-grid'; wrap.appendChild(grid);
    for (const item of grp.items) {
      const n = settings.kills[item.key] || 0, name = item.enemy ? ENEMY[item.enemy].name : item.boss.name;
      total++; if (n) found++;
      const card = document.createElement('div');
      card.className = 'ix-card' + (n ? ' found' : ' unknown') + (item.boss ? ' boss' : '');
      const cv = document.createElement('canvas'); card.appendChild(cv);
      const nm = document.createElement('div'); nm.className = 'ix-name'; nm.textContent = n ? name : '???'; card.appendChild(nm);
      const goals = masteryGoals(item.key), tier = masteryTier(item.key);
      tiersTotal += 3; tiersDone += tier;
      if (tier) card.classList.add('tier' + tier);
      const ct = document.createElement('div'); ct.className = 'ix-count';
      ct.textContent = !n ? 'Not yet defeated' : tier >= 3 ? `Gold · ${n}` : `${n} / ${goals[tier]}`;
      card.appendChild(ct);
      const pips = document.createElement('div'); pips.className = 'ix-pips';
      for (let i = 1; i <= 3; i++) { const sp = document.createElement('span'); if (i <= tier) sp.className = 'on t' + i; pips.appendChild(sp); }
      card.appendChild(pips);
      card.setAttribute('role', 'button'); card.tabIndex = 0;
      card.setAttribute('aria-label', n ? `${name}, defeated ${n} times, ${tier ? MASTERY_TIERS[tier - 1] + ' mastery' : 'no mastery yet'}` : 'Unknown creature, not yet defeated');
      card.addEventListener('click', () => showIxDetail(item));
      grid.appendChild(card);
      drawPortrait(cv, item, n > 0);
    }
  }
  $('#indexProgress').textContent = `${found} of ${total} discovered · Mastery: ${tiersDone} of ${tiersTotal} tiers`;
  $('#ixDetail').classList.add('hidden');
  setState('index');
  const p = document.querySelector('#index .panel'); if (p) p.scrollTop = 0;
}

// ===================== Offline & install =====================
// sw.js keeps a copy of the game on the device so it opens with no signal.
// New versions download in the background; the page only reloads into them on the main menu,
// never in the middle of a fight (a run in progress is safe anyway thanks to Save & Continue).
let updateWaiting = false, installPrompt = null;
function isStandalone() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches) || navigator.standalone === true;
}
function applyUpdateIfSafe() {
  if (updateWaiting && (state === 'menu' || state === 'customize' || state === 'notes' || state === 'index')) {
    updateWaiting = false;
    location.reload();
  }
}
function setupOffline() {
  try {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').catch(() => { /* not allowed here (e.g. inside a preview frame): the game still works online */ });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) return; // first install: nothing to refresh
        updateWaiting = true; applyUpdateIfSafe();
      });
    }
  } catch (e) { /* some embedded viewers block offline support entirely; the game still works */ }
  // Android / desktop Chrome: offer a real Install button
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); installPrompt = e;
    if (!isStandalone()) $('#installBtn').classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; $('#installBtn').classList.add('hidden'); });
  $('#installBtn').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch (e) { /* ignore */ }
    installPrompt = null; $('#installBtn').classList.add('hidden');
  });
  // iPhone / iPad Safari has no install button: show a one-line tip instead
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !isStandalone()) $('#iosTip').classList.remove('hidden');
}

function updateVersionUI() {
  $('#versionLabel').textContent = `Version ${VERSION}`;
  $('#notesBtn .nb-v').textContent = `v${VERSION}`;
  // dot = there are notes this player hasn't opened yet
  $('#notesBtn').classList.toggle('has-new', settings.seenVersion !== VERSION);
}
function showNotes() {
  const esc = (t) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const label = { major: 'Huge update', big: 'Big update', small: 'Small update', launch: 'Launch' };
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
  if (el) el.textContent = settings.best > 0 ? `Best: ${floorLabelLong(Math.min(settings.best, MAX_FLOOR))}` : '';
}
// Show keybind badges on devices with a mouse, or as soon as a key is pressed
const finePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
document.body.classList.toggle('kbd', !!finePointer);
window.addEventListener('keydown', () => document.body.classList.add('kbd'));
updateLeftyButtons();
initGear();
payPastMastery();
updateMenuBest();
updateVersionUI();
updateContinueUI();
updateTowerPick();
setState('menu');
setupOffline();
requestAnimationFrame(frame);

// Small debug/test hook (harmless in production)
window.__dc = { get G() { return G; }, get state() { return state; }, newRun, useAbility, playerAttack, setInput: (x, y, atk) => { input.jx = x; input.jy = y; input.attack = atk; }, step: (dt) => { if (state === 'playing' && G) update(dt); }, nextFloor, choosePerk, PERKS, hitEnemy, masteryTier, showIndex, showGear, drawGearIcon, startRunGear, gs, rollGear, addShards, GEAR, playerDown, switchTower, draftRest, set forceRainbow(v) { forceRainbow = v; }, enterShop, leaveShop, buyStand, setState, useItem, nextItem, addToBag, dropCoins, placeChest, startFloor, spawnWave, ENEMY, ITEMS, makeEnemy };
})();
