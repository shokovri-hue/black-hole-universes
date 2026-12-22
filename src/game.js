'use strict';

// НАЧАЛО — симулятор вселенных
// Основная логика: физика, рождение галактик, эволюция материи и интерфейс.

const TAU = Math.PI * 2;
const SOFT2 = 16;
const G_CORE = 200;
const HALO_FACTOR = 2.0;
const MAX_BODIES = 460;
const MAX_DUST = 260;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const nowSec = () => performance.now() / 1000;
const isFiniteNum = v => typeof v === 'number' && Number.isFinite(v);

function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  return (rng() + rng() + rng() + rng() - 2) * 1.5;
}

function jitter(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function hexToRgba(hex, alpha) {
  if (!hex || hex[0] !== '#') return hex || `rgba(255, 200, 140, ${alpha})`;
  let c = hex.slice(1);
  if (c.length === 3) c = c.split('').map(x => x + x).join('');
  if (c.length !== 6) return `rgba(255, 200, 140, ${alpha})`;
  const n = parseInt(c, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

function fmtMass(mass) {
  if (mass >= 5) return `${mass >= 50 ? Math.round(mass) : mass.toFixed(1)} M☉`;
  if (mass >= 0.05) return `${mass.toFixed(mass >= 1 ? 1 : 2)} M☉`;
  const earth = mass * 332946;
  if (earth >= 100) return `${Math.round(earth)} M⊕`;
  if (earth >= 1) return `${earth.toFixed(1)} M⊕`;
  if (earth >= 0.01) return `${earth.toFixed(2)} M⊕`;
  return `${earth.toPrecision(2)} M⊕`;
}

function newBodyId() {
  return 'b' + Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 10);
}

function fmtDate(ts) {
  try {
    return new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return '—';
  }
}

// ────────────────────────────────────────────────────────────────
// Каталог небесных тел
// ────────────────────────────────────────────────────────────────
const KINDS = {
  protostar: { label: 'Протозвезда', matter: 'ordinary', type: 'star', mass: 0.5, radius: 8.2, glow: 3.1, life: 10, c1: '#ffe7bc', c2: '#ff8652', catalog: true, desc: 'Газово-пылевой сгусток, который скоро вспыхнет звёздой.' },
  star: { label: 'Звезда', matter: 'ordinary', type: 'star', mass: 1.3, radius: 8.0, glow: 3.7, life: 88, c1: '#fff2d4', c2: '#ff8a45', catalog: true, desc: 'Горячее ядро, сливающее водород в гелий и излучающее свет.' },
  planet: { label: 'Планета', matter: 'ordinary', type: 'planet', mass: 0.0009, radius: 5.4, glow: 1.8, life: 0, c1: '#b9e1ff', c2: '#4e86e6', catalog: true, desc: 'Крупное тело с атмосферой, отражающее свет соседних звёзд.' },
  moon: { label: 'Спутник', matter: 'ordinary', type: 'planet', mass: 0.000003, radius: 3.25, glow: 1.25, life: 0, c1: '#e3e7ef', c2: '#7c8596', catalog: true, desc: 'Небольшое тело, обращающееся вокруг планеты.' },
  dwarfPlanet: { label: 'Карликовая планета', matter: 'ordinary', type: 'planet', mass: 0.0002, radius: 3.35, glow: 1.35, life: 0, c1: '#eddabf', c2: '#9a7560', catalog: true, desc: 'Крупный ледяной или каменный мир, который не смог расчистить свою орбиту.' },
  asteroid: { label: 'Астероид', matter: 'ordinary', type: 'small', mass: 0.0000000002, radius: 2.1, glow: 1.1, life: 0, c1: '#d4c7b3', c2: '#70644f', catalog: true, desc: 'Каменная или металлическая глыба — обломок древней планетезимали.' },
  comet: { label: 'Комета', matter: 'ordinary', type: 'small', mass: 0.000000001, radius: 2.05, glow: 2.4, life: 0, c1: '#edfbff', c2: '#69d4ff', catalog: true, desc: 'Ледяной ком с хвостом, выходящим от ядра.' },
  whiteDwarf: { label: 'Белый карлик', matter: 'ordinary', type: 'star', mass: 0.55, radius: 3.2, glow: 3.2, life: 155, c1: '#f8fcff', c2: '#8cc7ff', catalog: true, desc: 'Угасшее ядро звезды — очень плотное светящееся тело.' },
  neutronStar: { label: 'Нейтронная звезда', matter: 'ordinary', type: 'star', mass: 1.45, radius: 2.2, glow: 5.0, life: 0, c1: '#eafdff', c2: '#76a9ff', catalog: true, desc: 'Сверхплотный остаток сверхновой: масса Солнца в объёме города.' },
  pulsar: { label: 'Пульсар', matter: 'ordinary', type: 'star', mass: 1.4, radius: 2.3, glow: 5.0, life: 0, c1: '#d9f9ff', c2: '#6c8dff', catalog: true, desc: 'Быстро вращающаяся нейтронная звезда с узкими лучами.' },
  blackHole: { label: 'Чёрная дыра', matter: 'ordinary', type: 'hole', mass: 12, radius: 10.5, glow: 2.6, life: 0, c1: '#ffd18f', c2: '#ff6b32', catalog: true, desc: 'Область искривлённого пространства, из которой не может выйти даже свет.' },
  quasar: { label: 'Квазар', matter: 'ordinary', type: 'hole', mass: 85, radius: 9.0, glow: 3.4, life: 210, c1: '#fff6dd', c2: '#ff9a4f', catalog: true, desc: 'Активное ядро далёкой галактики с ярким диском и узкими струями.' },
  nebula: { label: 'Туманность', matter: 'ordinary', type: 'cloud', mass: 22, radius: 26, glow: 2.0, life: 0, c1: '#e3a1ff', c2: '#5968ff', catalog: true, desc: 'Рассеянный газ и пыль, из которого рождаются звёзды.' },
  cluster: { label: 'Шаровое скопление', matter: 'ordinary', type: 'cloud', mass: 240, radius: 13.5, glow: 2.2, life: 0, c1: '#ffe5b0', c2: '#ffac62', catalog: true, desc: 'Плотное скопление древних звёзд на общей орбите.' },
  darkProtostar: { label: 'Тёмный протосгусток', matter: 'dark', type: 'star', mass: 0.65, radius: 8.8, glow: 3.3, life: 12, c1: '#e0d5ff', c2: '#6f58d9', catalog: true, desc: 'Протозвезда из тёмной материи без светового ядра.' },
  darkStar: { label: 'Тёмная звезда', matter: 'dark', type: 'star', mass: 1.65, radius: 8.2, glow: 4.2, life: 140, c1: '#d8ceff', c2: '#4b349e', catalog: true, desc: 'Звезда, светящаяся лишь слабым фиолетовым свечением.' },
  darkCluster: { label: 'Сгусток тёмной материи', matter: 'dark', type: 'cloud', mass: 75, radius: 15.5, glow: 2.1, life: 0, c1: '#b3a0ff', c2: '#2f236e', catalog: true, desc: 'Плотное облако невидимой материи, удерживаемое гравитацией.' },
  darkHalo: { label: 'Тёмное гало', matter: 'dark', type: 'cloud', mass: 900, radius: 32, glow: 2.8, life: 0, c1: '#9b8bff', c2: '#1f1554', catalog: true, desc: 'Невидимое облако, удерживающее галактику на орбите.' },
  antimatterProtostar: { label: 'Антипротозвезда', matter: 'antimatter', type: 'star', mass: 0.6, radius: 8.2, glow: 3.3, life: 9, c1: '#f5ffff', c2: '#ff6be2', catalog: true, desc: 'Нестабильный антигазовый сгусток перед разрядом.' },
  antimatterStar: { label: 'Антизвезда', matter: 'antimatter', type: 'star', mass: 1.55, radius: 8.3, glow: 4.4, life: 34, c1: '#fbffff', c2: '#ff62dd', catalog: true, desc: 'Звезда из антиматерии. При столкновении с материей — аннигиляция.' },
  antimatterPlanet: { label: 'Антипланета', matter: 'antimatter', type: 'planet', mass: 0.0009, radius: 5.3, glow: 2.6, life: 62, c1: '#c9fdff', c2: '#ff6bdc', catalog: true, desc: 'Планета из противоположной материи в холодном циановом свечении.' },
  antimatterComet: { label: 'Антикомета', matter: 'antimatter', type: 'small', mass: 0.000000001, radius: 2.25, glow: 3.4, life: 38, c1: '#ffffff', c2: '#ff6fe7', catalog: true, desc: 'Ледяной ком из антиматерии с хвостом-антисветом.' },
};

const MATTER = {
  ordinary: { label: 'Обычная', note: 'видимая материя', description: 'Звёзды, планеты, кометы и газ. Основа видимой вселенной.', tone: 'amber' },
  dark: { label: 'Тёмная', note: 'невидимая материя', description: 'Тёмные звёзды и сгустки без излучения, только гравитационный след.', tone: 'violet' },
  antimatter: { label: 'Антиматерия', note: 'противоположная материя', description: 'Нестабильные антитела, которые ярко аннигилируют при контакте с обычной материей.', tone: 'magenta' },
};

const CATALOG_ORDER = {
  ordinary: ['star', 'protostar', 'planet', 'moon', 'dwarfPlanet', 'asteroid', 'comet', 'whiteDwarf', 'neutronStar', 'pulsar', 'blackHole', 'quasar', 'nebula', 'cluster'],
  dark: ['darkStar', 'darkProtostar', 'darkCluster', 'darkHalo'],
  antimatter: ['antimatterStar', 'antimatterProtostar', 'antimatterPlanet', 'antimatterComet'],
};

const BREED_TABLE = {
  protostar: { ordinary: 'protostar', dark: 'darkProtostar', antimatter: 'antimatterProtostar' },
  star: { ordinary: 'star', dark: 'darkStar', antimatter: 'antimatterStar' },
  planet: { ordinary: 'planet', dark: 'darkCluster', antimatter: 'antimatterPlanet' },
};

const CATALOG_UNITS = { ordinary: 'обычных объектов', dark: 'тёмных тел', antimatter: 'антител' };

const PROMOTE = {
  protostar: 'star',
  darkProtostar: 'darkStar',
  antimatterProtostar: 'antimatterStar',
};

// ────────────────────────────────────────────────────────────────
// 9 типов галактик — по всей выборке видимой вселенной
// ────────────────────────────────────────────────────────────────
const GALAXIES = {
  elliptical: { label: 'Эллиптическая', note: 'Плотный эллипсоид без рукавов', coreMass: 1150, coreRadius: 22, radius: 300, extent: 395, aspect: 1.34, halo: 1.35, starCount: 140, dustClouds: 6, cloudDust: 8, twist: 0, color1: '#ffd09a', color2: '#786bb5', dustColor: '#d8c0b3' },
  spiral: { label: 'Спиральная', note: 'Два ярких рукава, много газа', coreMass: 920, coreRadius: 21, radius: 345, extent: 360, aspect: 1.1, halo: 1.55, starCount: 136, dustClouds: 11, cloudDust: 9, twist: 2.3, color1: '#ffbe7d', color2: '#3e9bd8', dustColor: '#f6c99a' },
  barred: { label: 'Спиральная с баром', note: 'Яркий бар и рукава вокруг него', coreMass: 1000, coreRadius: 21, radius: 345, extent: 360, aspect: 1.1, halo: 1.5, starCount: 134, dustClouds: 10, cloudDust: 9, twist: 2.15, color1: '#ffbd7d', color2: '#3a93cf', dustColor: '#f4c69b', bar: true },
  lenticular: { label: 'Линзовидная', note: 'Плоский диск без выраженных рукавов', coreMass: 1100, coreRadius: 23, radius: 300, extent: 360, aspect: 1.28, halo: 1.45, starCount: 122, dustClouds: 5, cloudDust: 8, twist: 0, color1: '#ffd4a3', color2: '#9a7fd0', dustColor: '#d8b49b' },
  irregular: { label: 'Неправильная', note: 'Хаотичная форма без системы', coreMass: 760, coreRadius: 18, radius: 320, extent: 345, aspect: 1.05, halo: 1.25, starCount: 98, dustClouds: 8, cloudDust: 8, twist: 1.6, color1: '#ffcf94', color2: '#5794d0', dustColor: '#e8c3a2' },
  ring: { label: 'Кольцевая', note: 'Пустое ядро и широкое кольцо света', coreMass: 900, coreRadius: 19, radius: 335, extent: 365, aspect: 1.0, halo: 1.25, starCount: 88, dustClouds: 12, cloudDust: 10, twist: 0, color1: '#ffd39c', color2: '#4aa9dc', dustColor: '#f4ccb0' },
  dwarf: { label: 'Карликовая', note: 'Компактный мир из десятков звёзд', coreMass: 420, coreRadius: 16, radius: 172, extent: 190, aspect: 1.18, halo: 1.35, starCount: 52, dustClouds: 6, cloudDust: 8, twist: 1.4, color1: '#ffcf9f', color2: '#648fc9', dustColor: '#d3b6ba' },
  starburst: { label: 'Вспыхивающая', note: 'Бурная вспышка звездообразования', coreMass: 920, coreRadius: 21, radius: 330, extent: 350, aspect: 1.1, halo: 1.5, starCount: 126, dustClouds: 16, cloudDust: 10, twist: 2.4, color1: '#ffb273', color2: '#b96adf', dustColor: '#ffd0b0', protoCount: 5 },
  interacting: { label: 'Взаимодействующая', note: 'Две галактики в приливном союзе', coreMass: 1500, coreRadius: 21, radius: 330, extent: 360, aspect: 1.05, halo: 1.5, starCount: 160, dustClouds: 11, cloudDust: 8, twist: 2.3, color1: '#ffc38a', color2: '#4f9fd8', dustColor: '#efc5ab', secondary: { x: 215, y: -68, radius: 80, mass: 700, coreRadius: 14 } },
};

const GALAXY_ORDER = ['elliptical', 'spiral', 'barred', 'lenticular', 'irregular', 'ring', 'dwarf', 'starburst', 'interacting'];

// ────────────────────────────────────────────────────────────────
// Состояние игры
// ────────────────────────────────────────────────────────────────
const app = {
  mode: 'menu', // menu | universe
  phase: 'seed', // seed | hole
  pressure: 0,
  holding: false,
  holdSource: null,
  holeBornAt: 0,
  shake: 0,
  pointer: { x: 0, y: 0, overCanvas: false },
  activeId: null,
  selId: null,
  hoverBodyId: null,
  tool: 'select', // select | create
  matter: 'ordinary',
  kind: 'star',
  spawnDrag: null,
  library: [],
  modalOpen: false,
  _lastFocus: null,
  _lastPct: -1,
  _lastPhase: '',
  _lastFrameAt: 0,
  _lastUiSyncAt: 0,
};

const STORAGE_KEY = 'gigatool-black-hole-universes-v1';

// ────────────────────────────────────────────────────────────────
// DOM и холст
// ────────────────────────────────────────────────────────────────
const canvas = $('#space');
const ctx = canvas.getContext('2d', { alpha: false });

const el = {
  menuUI: $('#menuUI'),
  universeUI: $('#universeUI'),
  seedPanel: $('#seedPanel'),
  seedLabel: $('#seedLabel'),
  pressureText: $('#pressureText'),
  pressureFill: $('#pressureFill'),
  seedStatus: $('#seedStatus'),
  holdBtn: $('#holdBtn'),
  libraryBtnMenu: $('#libraryBtnMenu'),
  libraryCount: $('#libraryCount'),
  libraryBtnUni: $('#libraryBtnUni'),
  backBtn: $('#backBtn'),
  resetUniBtn: $('#resetUniBtn'),
  uniName: $('#uniName'),
  uniType: $('#uniType'),
  speedButtons: $('#speedButtons'),
  gravityRange: $('#gravityRange'),
  gravityVal: $('#gravityVal'),
  autoBtn: $('#autoBtn'),
  toolSelect: $('#toolSelect'),
  toolCreate: $('#toolCreate'),
  matterButtons: $$('.matter-btn'),
  matterNote: $('#matterNote'),
  matterDesc: $('#matterDesc'),
  kindCount: $('#kindCount'),
  kindGrid: $('#kindGrid'),
  paletteTip: $('.palette-tip'),
  zoomOut: $('#zoomOut'),
  zoomIn: $('#zoomIn'),
  zoomFit: $('#zoomFit'),
  zoomVal: $('#zoomVal'),
  inspector: $('#inspector'),
  eventFeed: $('#eventFeed'),
  modalRoot: $('#modalRoot'),
  warp: $('#warp'),
};

let W = window.innerWidth;
let H = window.innerHeight;
let DPR = 1;

const bgStars = (() => {
  const rng = mulberry32(77123);
  const colors = ['#ffffff', '#cfe4ff', '#ffe5c9', '#e5d1ff', '#bfeaff'];
  const arr = [];
  for (let i = 0; i < 270; i++) {
    arr.push({
      x: rng(),
      y: rng(),
      r: 0.4 + Math.pow(rng(), 3) * 1.8,
      a: 0.25 + rng() * 0.65,
      phase: rng() * TAU,
      speed: 0.4 + rng() * 1.4,
      color: colors[Math.floor(rng() * colors.length)],
    });
  }
  return arr;
})();

function activeUniverse() {
  return app.library.find(u => u.id === app.activeId) || null;
}

function getCore(u) {
  if (!u || !Array.isArray(u.bodies)) return null;
  return u.bodies.find(b => b.core && b.fixed) || u.bodies.find(b => b.core) || null;
}

function compact(arr) {
  let w = 0;
  for (let i = 0; i < arr.length; i++) {
    if (!arr[i].dead) {
      arr[w++] = arr[i];
    }
  }
  arr.length = w;
}

// ────────────────────────────────────────────────────────────────
// Сохранение вселенных
// ────────────────────────────────────────────────────────────────
function serializeUniverse(u) {
  return {
    v: 1,
    id: u.id,
    name: u.name,
    type: u.type,
    seed: u.seed,
    createdAt: u.createdAt,
    updatedAt: Date.now(),
    dominantMatter: u.dominantMatter,
    dustAmount: u.dustAmount,
    gravity: u.gravity,
    simTime: u.simTime,
    timeScale: u.timeScale,
    dustEnabled: u.dustEnabled,
    formedCount: u.formedCount,
    formTimer: u.formTimer,
    bodies: u.bodies.map(b => {
      const out = {};
      for (const k of Object.keys(b)) {
        if (k === 'dead' || k[0] === '_') continue;
        out[k] = b[k];
      }
      return out;
    }),
    dusts: u.dusts.map(d => ({ x: d.x, y: d.y, vx: d.vx, vy: d.vy, age: d.age, phase: d.phase })),
  };
}

function validateBody(raw) {
  if (!raw || typeof raw !== 'object' || !KINDS[raw.kind]) return null;
  if (![raw.x, raw.y, raw.vx, raw.vy, raw.mass, raw.radius].every(isFiniteNum)) return null;
  if (raw.radius <= 0 || raw.mass < 0) return null;
  const cfg = KINDS[raw.kind];
  const body = {
    ...raw,
    id: raw.id || newBodyId(),
    matter: cfg.matter,
    age: isFiniteNum(raw.age) ? raw.age : 0,
    life: isFiniteNum(raw.life) ? raw.life : (cfg.life || 0),
    phase: isFiniteNum(raw.phase) ? raw.phase : 0,
    alpha: isFiniteNum(raw.alpha) ? clamp(raw.alpha, 0, 1) : 1,
    fixed: !!raw.fixed,
    core: !!raw.core,
  };
  delete body.dead;
  return body;
}

function validateDust(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (![raw.x, raw.y, raw.vx, raw.vy].every(isFiniteNum)) return null;
  return {
    x: raw.x,
    y: raw.y,
    vx: raw.vx,
    vy: raw.vy,
    age: isFiniteNum(raw.age) ? raw.age : 0,
    phase: isFiniteNum(raw.phase) ? raw.phase : 0,
  };
}

function hydrateUniverse(raw) {
  if (!raw || typeof raw !== 'object' || !GALAXIES[raw.type]) return null;
  const p = GALAXIES[raw.type];
  const u = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : ('u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : 'Вселенная',
    type: raw.type,
    seed: isFiniteNum(raw.seed) ? (raw.seed >>> 0) : Math.floor(Math.random() * 0x7fffffff),
    createdAt: isFiniteNum(raw.createdAt) ? raw.createdAt : Date.now(),
    updatedAt: isFiniteNum(raw.updatedAt) ? raw.updatedAt : Date.now(),
    dominantMatter: MATTER[raw.dominantMatter] ? raw.dominantMatter : 'ordinary',
    dustAmount: isFiniteNum(raw.dustAmount) ? clamp(raw.dustAmount, 0.5, 1.8) : 1,
    gravity: isFiniteNum(raw.gravity) ? clamp(raw.gravity, 0.4, 2.4) : 1,
    simTime: isFiniteNum(raw.simTime) ? Math.max(0, raw.simTime) : 0,
    timeScale: [0, 1, 4, 12, 30].includes(raw.timeScale) ? raw.timeScale : 1,
    dustEnabled: raw.dustEnabled !== false,
    formedCount: isFiniteNum(raw.formedCount) ? Math.max(0, raw.formedCount) : 0,
    formTimer: isFiniteNum(raw.formTimer) ? raw.formTimer : 2.2,
    bodies: Array.isArray(raw.bodies) ? raw.bodies.map(validateBody).filter(Boolean) : [],
    dusts: Array.isArray(raw.dusts) ? raw.dusts.map(validateDust).filter(Boolean).slice(0, MAX_DUST) : [],
    effects: [],
    events: [],
    profile: p,
    haloMass: p.coreMass * HALO_FACTOR,
    extent: p.extent || p.radius,
    selectedId: null,
    view: null,
    fitZoom: 1,
    rng: null,
    visual: null,
    _lastSave: 0,
  };

  u.rng = mulberry32(((u.seed ^ 0x9e3779b9) + Math.floor(u.simTime * 997)) >>> 0);
  u.visual = makeVisualGalaxy(u);

  if (!u.bodies.length || !u.bodies.some(b => b.core)) {
    u.rng = mulberry32(u.seed >>> 0);
    buildGalaxy(u);
  }

  return u;
}

function saveLibrary() {
  try {
    const payload = { v: 1, savedAt: Date.now(), universes: app.library.map(serializeUniverse) };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('Не удалось сохранить библиотеку вселенных:', err);
  }
  updateLibraryCount();
}

function loadLibrary() {
  app.library = [];
  try {
    const txt = window.localStorage.getItem(STORAGE_KEY);
    if (!txt) return;
    const data = JSON.parse(txt);
    if (!data || !Array.isArray(data.universes)) return;
    for (const raw of data.universes) {
      const u = hydrateUniverse(raw);
      if (u && !app.library.some(x => x.id === u.id)) app.library.push(u);
    }
  } catch (err) {
    console.warn('Не удалось загрузить библиотеку вселенных:', err);
    app.library = [];
  }
}

// ────────────────────────────────────────────────────────────────
// Формы галактик и начальная генерация
// ────────────────────────────────────────────────────────────────
function rotateXY(x, y, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

function spiralPos(R, twist, rng, armFraction = 0.68) {
  const r = R * (0.13 + 0.86 * Math.pow(rng(), 0.86));
  const jit = gauss(rng) * R * 0.026;
  if (rng() < armFraction) {
    const arm = rng() < 0.5 ? 0 : Math.PI;
    const theta = arm + Math.log(1 + r / (R * 0.2)) * twist + gauss(rng) * 0.165;
    return { x: Math.cos(theta) * (r + jit), y: Math.sin(theta) * (r + jit), secondary: false, arm: true };
  }
  const th = rng() * TAU;
  return { x: Math.cos(th) * (r + jit), y: Math.sin(th) * (r + jit), secondary: false };
}

function sampleBodyPos(u, type, p, rng) {
  // Позиция для настоящего тела: не внутри ядра и не в «мёртвой зоне» возле него.
  const minR = Math.max(p.coreRadius * 2.55, p.radius * 0.19);
  const sec = p.secondary;
  const secMin = sec ? Math.max(sec.coreRadius * 2.4, sec.radius * 0.22) : 0;
  for (let attempt = 0; attempt < 12; attempt++) {
    const pos = sampleGalaxyPos(type, p, rng);
    if (pos.secondary && sec) {
      const rr = Math.hypot(pos.x - sec.x, pos.y - sec.y);
      if (rr >= secMin) return pos;
      continue;
    }
    const rr = Math.hypot(pos.x, pos.y);
    if (rr < minR) continue;
    if (sec) {
      const ds = Math.hypot(pos.x - sec.x, pos.y - sec.y);
      if (ds < sec.radius * 0.62) continue;
    }
    return pos;
  }
  // Резервный вариант, если выборка 12 раз попала в центр.
  const ang = rng() * TAU;
  const rr = p.radius * (0.42 + 0.38 * rng());
  return { x: Math.cos(ang) * rr, y: Math.sin(ang) * rr, secondary: false };
}

function sampleGalaxyPos(type, p, rng) {
  const R = p.radius;
  if (type === 'elliptical') {
    const r = R * Math.pow(rng(), 0.72) * 0.95;
    const th = rng() * TAU;
    const ex = Math.cos(th) * r * p.aspect;
    const ey = Math.sin(th) * r * 0.82;
    const q = rotateXY(ex, ey, -0.32);
    return { x: q.x, y: q.y, secondary: false };
  }
  if (type === 'spiral') {
    return spiralPos(R, p.twist, rng, 0.68);
  }
  if (type === 'barred') {
    if (rng() < 0.34) {
      const bx = (rng() - 0.5) * R * 0.64;
      const by = gauss(rng) * R * 0.07;
      const q = rotateXY(bx, by, -0.28);
      return { x: q.x, y: q.y, secondary: false };
    }
    return spiralPos(R, p.twist, rng, 0.6);
  }
  if (type === 'lenticular') {
    const r = R * Math.pow(rng(), 0.82) * 0.94;
    const th = rng() * TAU;
    const ex = Math.cos(th) * r * p.aspect;
    const ey = Math.sin(th) * r * 0.86;
    const q = rotateXY(ex, ey, -0.2);
    return { x: q.x, y: q.y, secondary: false };
  }
  if (type === 'irregular') {
    const r = R * Math.pow(rng(), 0.62);
    const th = rng() * TAU;
    const warp = 1 + 0.27 * Math.sin(th * 2 + 1.3) + 0.11 * Math.cos(th * 3);
    return {
      x: Math.cos(th) * r * 1.06 * warp + R * 0.07,
      y: Math.sin(th) * r * 0.82 + R * 0.035 * Math.sin((r / R) * 4),
      secondary: false,
    };
  }
  if (type === 'ring') {
    if (rng() < 0.74) {
      const r = R * (0.69 + 0.25 * rng());
      const th = rng() * TAU;
      return {
        x: Math.cos(th) * r * 1.03,
        y: Math.sin(th) * r * 0.86 + gauss(rng) * R * 0.022,
        secondary: false,
      };
    }
    const r = R * 0.22 * Math.pow(rng(), 0.8);
    const th = rng() * TAU;
    return { x: Math.cos(th) * r, y: Math.sin(th) * r * 0.85, secondary: false };
  }
  if (type === 'dwarf') {
    const r = R * Math.pow(rng(), 0.9);
    const th = rng() * TAU;
    const warp = 1 + 0.12 * Math.sin(th * 2 + 0.4);
    return { x: Math.cos(th) * r * 1.06 * warp + R * 0.04, y: Math.sin(th) * r * 0.84, secondary: false };
  }
  if (type === 'starburst') {
    return spiralPos(R, p.twist, rng, 0.55);
  }
  if (type === 'interacting') {
    const sec = p.secondary;
    if (sec && rng() >= 0.66) {
      const th = rng() * TAU;
      const rr = Math.min(sec.radius * 0.92, Math.abs(gauss(rng)) * sec.radius * 0.4 + Math.sqrt(rng()) * sec.radius * 0.34);
      return { x: sec.x + Math.cos(th) * rr, y: sec.y + Math.sin(th) * rr, secondary: true };
    }
    const q = spiralPos(R * 0.94, p.twist, rng, 0.7);
    if (sec) {
      q.x -= sec.x * 0.16;
      q.y -= sec.y * 0.16;
    }
    return q;
  }
  return spiralPos(R, p.twist || 2.2, rng, 0.7);
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

function sampleArmDust(u, type, p, rng) {
  const R = p.radius;
  const arms = type === 'starburst' ? 3 : 2;
  const offset = type === 'starburst' ? 0.35 : 0;
  const RR = type === 'interacting' ? R * 0.92 : R;
  const arm = Math.floor(rng() * arms);
  const t = 0.08 + rng() * 0.9;
  const r = RR * (0.2 + 0.78 * Math.pow(t, 0.97));
  const theta = offset + arm * (TAU / arms) + Math.log(1 + r / (RR * 0.2)) * ((p.twist || 2.2) * 1.16) + gauss(rng) * 0.055;
  const pos = { x: Math.cos(theta) * r, y: Math.sin(theta) * r * 0.88, secondary: false };
  if (p.secondary && Math.hypot(pos.x - p.secondary.x, pos.y - p.secondary.y) < p.secondary.radius * 0.6) return null;
  return pos;
}

function armStarSequence(R, twist, count, rng, arms, armFrac, offset = 0) {
  const list = [];
  const armCount = Math.round(count * armFrac);
  const perArm = Math.max(1, Math.ceil(armCount / arms));
  for (let i = 0; i < armCount; i++) {
    const arm = i % arms;
    const rank = Math.floor(i / arms);
    const t = clamp((rank + 0.2 + rng() * 0.6) / perArm, 0, 1);
    const r = R * (0.19 + 0.78 * Math.pow(t, 0.92)) + gauss(rng) * R * 0.008;
    const theta = offset + arm * (TAU / arms) + Math.log(1 + r / (R * 0.2)) * twist + gauss(rng) * 0.105;
    list.push({ x: Math.cos(theta) * r, y: Math.sin(theta) * r, secondary: false });
  }
  const diskCount = Math.max(0, count - armCount);
  for (let i = 0; i < diskCount; i++) {
    const r = R * (0.17 + 0.8 * Math.sqrt(rng()));
    const th = rng() * TAU;
    list.push({ x: Math.cos(th) * r, y: Math.sin(th) * r, secondary: false });
  }
  return shuffleInPlace(list, rng);
}

function starPositionsFor(u, type, p, rng) {
  const count = p.starCount;
  if (type === 'spiral') {
    return armStarSequence(p.radius, p.twist, count, rng, 2, 0.72);
  }
  if (type === 'starburst') {
    return armStarSequence(p.radius, p.twist, count, rng, 3, 0.66, 0.35);
  }
  if (type === 'barred') {
    const list = [];
    const barCount = Math.round(count * 0.28);
    for (let i = 0; i < barCount; i++) {
      const t = (i + 0.5) / barCount;
      const bx = (t * 2 - 1) * p.radius * 0.34 + gauss(rng) * p.radius * 0.012;
      const by = gauss(rng) * p.radius * 0.036;
      const q = rotateXY(bx, by, -0.28);
      list.push({ x: q.x, y: q.y, secondary: false });
    }
    const armCount = Math.round(count * 0.58);
    list.push(...armStarSequence(p.radius, p.twist, armCount, rng, 2, 1, 0));
    const diskCount = Math.max(0, count - barCount - armCount);
    for (let i = 0; i < diskCount; i++) {
      const rr = p.radius * (0.2 + 0.74 * Math.sqrt(rng()));
      const th = rng() * TAU;
      list.push({ x: Math.cos(th) * rr, y: Math.sin(th) * rr, secondary: false });
    }
    return shuffleInPlace(list, rng);
  }
  if (type === 'interacting' && p.secondary) {
    const sec = p.secondary;
    const primaryCount = Math.round(count * 0.68);
    const list = armStarSequence(p.radius * 0.94, p.twist, primaryCount, rng, 2, 0.72);
    const secMin = Math.max(sec.coreRadius * 2.4, sec.radius * 0.25);
    const secCount = count - primaryCount;
    for (let i = 0; i < secCount; i++) {
      const th = rng() * TAU;
      const rr = secMin + (sec.radius * 0.86 - secMin) * Math.pow(rng(), 0.72);
      list.push({ x: sec.x + Math.cos(th) * rr, y: sec.y + Math.sin(th) * rr, secondary: true });
    }
    return list;
  }
  const list = [];
  for (let i = 0; i < count; i++) list.push(sampleBodyPos(u, type, p, rng));
  return list;
}

function orbitVelocityAround(u, x, y, cx, cy, centralMass) {
  const dx = x - cx;
  const dy = y - cy;
  const r2 = dx * dx + dy * dy;
  const r = Math.max(Math.sqrt(r2), 0.001);
  const speed = Math.sqrt(G_CORE * u.gravity * centralMass * r2 / Math.pow(r2 + SOFT2, 1.5));
  return { vx: -dy / r * speed, vy: dx / r * speed };
}

function primaryGravityMass(u, p) {
  return p.coreMass + (u.haloMass || 0);
}

function baseVelocity(u, pos, p) {
  const sec = p.secondary;
  if (pos.secondary && sec) {
    // Звёзды галактики-спутника: круговая скорость вокруг ядра-компаньона
    // плюс перенос скорости самого компаньона вокруг главного ядра.
    const sv = secondaryVelocity(u, p, Math.random);
    const lv = orbitVelocityAround(u, pos.x, pos.y, sec.x, sec.y, sec.mass);
    return { vx: sv.vx + lv.vx, vy: sv.vy + lv.vy };
  }
  // Немного пониженная скорость: эллиптические орбиты, а не идеальные окружности.
  // В центральную массу входит и невидимое тёмное гало галактики.
  const v = orbitVelocityAround(u, pos.x, pos.y, 0, 0, primaryGravityMass(u, p));
  return { vx: v.vx * 0.96, vy: v.vy * 0.96 };
}

function secondaryVelocity(u, p, rng) {
  const sec = p.secondary;
  if (!sec) return { vx: 0, vy: 0 };
  // Почти круговая орбита спутника вокруг главного ядра и его гало.
  const v = orbitVelocityAround(u, sec.x, sec.y, 0, 0, primaryGravityMass(u, p));
  const k = 0.99;
  return { vx: v.vx * k, vy: v.vy * k };
}

function makeVisualGalaxy(u) {
  const p = GALAXIES[u.type] || GALAXIES.spiral;
  const rng = mulberry32((u.seed ^ 0x51f15e) >>> 0);
  const blobs = [];
  const count = u.type === 'dwarf' ? 20 : 38;
  for (let i = 0; i < count; i++) {
    const pos = sampleGalaxyPos(u.type, p, rng);
    const size = p.radius * (0.075 + rng() * 0.12);
    blobs.push({
      x: pos.x,
      y: pos.y,
      size,
      color: rng() < 0.45 ? p.color1 : p.color2,
      alpha: 0.02 + rng() * 0.036,
      secondary: !!pos.secondary,
    });
  }
  return { blobs };
}

function starKindFor(matter) {
  if (matter === 'dark') return 'darkStar';
  if (matter === 'antimatter') return 'antimatterStar';
  return 'star';
}

function protoKindFor(matter) {
  if (matter === 'dark') return 'darkProtostar';
  if (matter === 'antimatter') return 'antimatterProtostar';
  return 'protostar';
}

function relaxStars(positions, type, p) {
  // Мягкое разведение близких звёзд: ни одной плотной кучи, но структура галактики сохраняется.
  const minDist = type === 'dwarf' ? 20 : (type === 'elliptical' ? 19 : 15);
  const minD2 = minDist * minDist;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < positions.length; i++) {
      const a = positions[i];
      for (let j = i + 1; j < positions.length; j++) {
        const b = positions[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD2 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (minDist - d) * 0.5;
        dx /= d;
        dy /= d;
        a.x -= dx * push;
        a.y -= dy * push;
        b.x += dx * push;
        b.y += dy * push;
      }
    }
  }
  return positions;
}

function buildGalaxy(u) {
  const type = GALAXIES[u.type] ? u.type : 'spiral';
  const p = GALAXIES[type];
  const rng = u.rng || mulberry32((u.seed || 1) >>> 0);
  u.type = type;
  u.profile = p;
  u.extent = p.extent || p.radius;
  u.haloMass = p.coreMass * HALO_FACTOR;
  u.bodies = [];
  u.dusts = [];
  u.effects = [];
  u.events = [];
  u.simTime = 0;
  u.formedCount = 0;
  u.formTimer = 2.2;
  u.timeScale = 1;
  u.dustEnabled = true;
  u.selectedId = null;
  u._lastSave = 0;
  u.visual = makeVisualGalaxy(u);

  u.bodies.push({
    id: 'core-' + u.id,
    kind: 'blackHole',
    matter: 'ordinary',
    x: 0, y: 0, vx: 0, vy: 0,
    mass: p.coreMass,
    radius: p.coreRadius,
    age: 0, life: 0,
    phase: rng() * TAU,
    alpha: 1,
    core: true,
    fixed: true,
  });

  const matter = u.dominantMatter;
  const primaryStars = [];
  const giantChance = type === 'starburst' ? 0.13 : 0.065;
  const starPositions = relaxStars(starPositionsFor(u, type, p, rng), type, p);
  for (let i = 0; i < p.starCount; i++) {
    const pos = starPositions[i] || sampleBodyPos(u, type, p, rng);
    if (pos.secondary && !p.secondary) pos.secondary = false;
    const vel = baseVelocity(u, pos, p);
    const giant = rng() < giantChance;
    let mass = giant ? 4.4 + rng() * 1.6 : 0.72 + rng() * 1.65;
    if (matter !== 'ordinary') mass *= 0.86;
    const kind = starKindFor(matter);
    const cfg = KINDS[kind];
    const radius = giant ? 10 + rng() * 1.8 : cfg.radius * (0.86 + rng() * 0.22);
    const life = kind === 'star'
      ? (giant ? 84 + rng() * 34 : 100 + rng() * 52)
      : (kind === 'darkStar' ? 130 + rng() * 64 : 27 + rng() * 14);
    const b = {
      id: newBodyId(),
      kind,
      matter,
      x: pos.x, y: pos.y,
      vx: vel.vx, vy: vel.vy,
      mass,
      radius,
      age: rng() * 6,
      life,
      phase: rng() * TAU,
      alpha: 1,
      core: false,
      fixed: false,
      giant: giant || undefined,
      secondary: pos.secondary || undefined,
      palette: kind === 'star' ? (giant ? 0 : (rng() < 0.4 ? 1 : (rng() < 0.28 ? 2 : 0))) : undefined,
    };
    u.bodies.push(b);
    if (!pos.secondary) primaryStars.push(b);
  }

  if (p.secondary) {
    const sec = p.secondary;
    const sv = secondaryVelocity(u, p, rng);
    u.bodies.push({
      id: newBodyId(),
      kind: 'blackHole',
      matter: 'ordinary',
      x: sec.x, y: sec.y,
      vx: sv.vx, vy: sv.vy,
      mass: sec.mass,
      radius: sec.coreRadius,
      compact: true,
      age: 0, life: 0,
      phase: rng() * TAU,
      alpha: 1,
      core: false,
      fixed: false,
      secondaryCore: true,
    });
  }

  if (p.protoCount) {
    const pk = protoKindFor(matter);
    const cfg = KINDS[pk];
    for (let i = 0; i < p.protoCount; i++) {
      const pos = sampleBodyPos(u, type, p, rng);
      const vel = baseVelocity(u, pos, p);
      u.bodies.push({
        id: newBodyId(),
        kind: pk,
        matter,
        x: pos.x, y: pos.y,
        vx: vel.vx, vy: vel.vy,
        mass: 0.42 + rng() * 0.24,
        radius: cfg.radius * (0.9 + rng() * 0.2),
        age: rng() * 1.4,
        life: 7 + rng() * 4,
        phase: rng() * TAU,
        alpha: 1,
        core: false,
        fixed: false,
      });
    }
  }

  // Молодые планетные системы вокруг нескольких звёзд.
  if (matter === 'ordinary' && primaryStars.length) {
    const candidates = primaryStars.filter(b => b.mass < 5.5);
    const systems = Math.min(4, candidates.length);
    for (let s = 0; s < systems; s++) {
      const idx = Math.floor(rng() * candidates.length);
      const star = candidates.splice(idx, 1)[0];
      const count = 1 + (rng() < 0.55 ? 1 : 0);
      for (let j = 0; j < count; j++) {
        const dist = star.radius + 10 + rng() * 11 + j * 10;
        const ang = rng() * TAU;
        const px = star.x + Math.cos(ang) * dist;
        const py = star.y + Math.sin(ang) * dist;
        const lv = orbitVelocityAround(u, px, py, star.x, star.y, star.mass);
        u.bodies.push({
          id: newBodyId(),
          kind: 'planet',
          matter: 'ordinary',
          x: px, y: py,
          vx: star.vx + lv.vx, vy: star.vy + lv.vy,
          mass: 0.00035 + rng() * 0.00125,
          radius: 2.6 + rng() * 2.5,
          age: 0, life: 0,
          phase: rng() * TAU,
          alpha: 1,
          core: false,
          fixed: false,
          palette: Math.floor(rng() * 6),
          aroundStar: star.id,
        });
      }
    }
  }

  const clouds = Math.max(3, Math.round(p.dustClouds * u.dustAmount));
  const perCloud = Math.max(5, Math.round(p.cloudDust));
  for (let c = 0; c < clouds; c++) {
    const center = sampleBodyPos(u, type, p, rng);
    if (center.secondary && !p.secondary) center.secondary = false;
    const cv = baseVelocity(u, center, p);
    const spread = Math.max(4.2, p.radius * 0.021);
    for (let j = 0; j < perCloud; j++) {
      if (u.dusts.length >= MAX_DUST) break;
      u.dusts.push({
        x: center.x + gauss(rng) * spread,
        y: center.y + gauss(rng) * spread,
        vx: cv.vx + gauss(rng) * 1.1,
        vy: cv.vy + gauss(rng) * 1.1,
        age: rng() * 10,
        phase: rng() * TAU,
      });
    }
  }

  // Пылевые облака вдоль спиральных рукавов.
  if (type === 'spiral' || type === 'barred' || type === 'starburst' || type === 'interacting') {
    const armClouds = type === 'starburst' ? 12 : 10;
    for (let c = 0; c < armClouds; c++) {
      const pos = sampleArmDust(u, type, p, rng);
      if (!pos) continue;
      const cv = baseVelocity(u, pos, p);
      const n = 8 + Math.floor(rng() * 4);
      for (let j = 0; j < n; j++) {
        if (u.dusts.length >= MAX_DUST) break;
        u.dusts.push({
          x: pos.x + gauss(rng) * 7,
          y: pos.y + gauss(rng) * 7,
          vx: cv.vx + gauss(rng) * 0.9,
          vy: cv.vy + gauss(rng) * 0.9,
          age: rng() * 6,
          phase: rng() * TAU,
        });
      }
    }
  }

  // Небольшой запас свободной пыли в диске.
  const loose = Math.min(22, Math.round(12 * u.dustAmount));
  for (let i = 0; i < loose; i++) {
    if (u.dusts.length >= MAX_DUST) break;
    const pos = sampleBodyPos(u, type, p, rng);
    const v = baseVelocity(u, pos, p);
    u.dusts.push({
      x: pos.x, y: pos.y,
      vx: v.vx + gauss(rng) * 2.2,
      vy: v.vy + gauss(rng) * 2.2,
      age: rng() * 5,
      phase: rng() * TAU,
    });
  }

  u.selectedId = null;
}

function createNewUniverse(config) {
  const u = {
    id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: config.name,
    type: config.type,
    seed: Math.floor(Math.random() * 0x7fffffff),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    dominantMatter: MATTER[config.dominantMatter] ? config.dominantMatter : 'ordinary',
    dustAmount: clamp(config.dustAmount ?? 1, 0.5, 1.8),
    gravity: 1,
    simTime: 0,
    timeScale: 1,
    dustEnabled: true,
    formedCount: 0,
    formTimer: 2.2,
    bodies: [],
    dusts: [],
    effects: [],
    events: [],
    profile: null,
    extent: 360,
    selectedId: null,
    view: null,
    fitZoom: 1,
    rng: null,
    visual: null,
    _lastSave: 0,
  };
  u.rng = mulberry32(u.seed);
  buildGalaxy(u);
  return u;
}

// ────────────────────────────────────────────────────────────────
// События, эффекты и физика
// ────────────────────────────────────────────────────────────────
const EVENT_LIMIT = 6;
let feedQueued = false;

function addEvent(u, text, tone = 'amber') {
  if (!u) return;
  const first = u.events[0];
  if (first && first.text === text && first.tone === tone) {
    first.at = u.simTime || 0;
    first.n = (first.n || 1) + 1;
  } else {
    u.events.unshift({ text, tone, at: u.simTime || 0, n: 1 });
    if (u.events.length > EVENT_LIMIT) u.events.length = EVENT_LIMIT;
  }
  if (app.activeId === u.id) scheduleFeedRender();
}

function scheduleFeedRender() {
  if (feedQueued) return;
  feedQueued = true;
  requestAnimationFrame(() => {
    feedQueued = false;
    const u = activeUniverse();
    if (u && app.mode === 'universe') renderEventFeed(u);
  });
}

function pushEffect(u, fx) {
  if (!u.effects) u.effects = [];
  if (u.effects.length > 260) u.effects.splice(0, 40);
  u.effects.push({ life: 0, duration: 1, ...fx });
}

function addRing(u, x, y, size, color, duration = 1.15, width = 3.4) {
  pushEffect(u, { type: 'ring', x, y, size: Math.min(62, size), color, duration, width: Math.min(3.4, width * 0.82) });
}

function addFlash(u, x, y, size, color, duration = 0.55) {
  pushEffect(u, { type: 'flash', x, y, size: Math.min(78, size), color, duration });
}

function addSparks(u, x, y, size, color, count = 8) {
  const rng = u.rng || Math.random;
  for (let i = 0; i < count; i++) {
    const ang = rng() * TAU;
    const sp = size * (0.4 + rng() * 1.5);
    pushEffect(u, {
      type: 'spark',
      x, y,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      size: 1.1 + rng() * 1.3,
      color,
      duration: 0.65 + rng() * 0.65,
    });
  }
}

function addExplosion(u, x, y, size, color = '#ffd394', sparks = 9) {
  addFlash(u, x, y, size * 1.7, color, 0.6);
  addRing(u, x, y, size * 2.3, color, 1.2, 4.2);
  addSparks(u, x, y, size, color, sparks);
}

function emitDust(u, x, y, count, baseVx = 0, baseVy = 0) {
  const rng = u.rng || Math.random;
  for (let i = 0; i < count; i++) {
    if (u.dusts.length >= MAX_DUST) break;
    const ang = rng() * TAU;
    const rad = rng() * 7;
    const sp = 3 + rng() * 16;
    u.dusts.push({
      x: x + Math.cos(ang) * rad,
      y: y + Math.sin(ang) * rad,
      vx: baseVx + (rng() - 0.5) * 10 + Math.cos(ang) * sp * 0.3,
      vy: baseVy + (rng() - 0.5) * 10 + Math.sin(ang) * sp * 0.3,
      age: 0,
      phase: rng() * TAU,
    });
  }
}

function stepBodies(u, h) {
  const bodies = u.bodies;
  const n = bodies.length;
  const mu = G_CORE * u.gravity;
  // Для плавных орбит вокруг массивных ядер делим шаг на два подшага.
  if (h > 0.004) {
    const hh = h * 0.5;
    stepBodiesPass(u, hh);
    stepBodiesPass(u, hh);
    return;
  }
  stepBodiesPass(u, h);
}

function stepBodiesPass(u, h) {
  const bodies = u.bodies;
  const n = bodies.length;
  const mu = G_CORE * u.gravity;
  const axs = new Float64Array(n);
  const ays = new Float64Array(n);

  const haloMass = u.haloMass || 0;

  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (b.dead) continue;
    if (b.fixed) continue;
    let ax = 0, ay = 0;

    // Невидимое тёмное гало — гладкий центральный потенциал, удерживающий диск.
    if (haloMass > 0) {
      const h2 = b.x * b.x + b.y * b.y + SOFT2;
      const hf = mu * haloMass / (h2 * Math.sqrt(h2));
      ax -= b.x * hf;
      ay -= b.y * hf;
    }

    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const o = bodies[j];
      if (o.dead) continue;
      const dx = o.x - b.x;
      const dy = o.y - b.y;
      const d2 = dx * dx + dy * dy + SOFT2;
      const inv = 1 / (d2 * Math.sqrt(d2));
      const f = mu * o.mass * inv;
      ax += dx * f;
      ay += dy * f;
    }
    axs[i] = ax;
    ays[i] = ay;
  }

  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (b.dead || b.fixed) continue;
    b.vx += axs[i] * h;
    b.vy += ays[i] * h;
    b.x += b.vx * h;
    b.y += b.vy * h;
  }
}

function stepDustSystem(u, h) {
  if (!u.dusts.length) return;
  const mu = G_CORE * u.gravity;
  const attractors = [];
  for (const b of u.bodies) {
    if (b.dead) continue;
    if (b.fixed || b.mass >= 15) attractors.push(b);
  }
  const core = getCore(u);
  const coreR = core ? core.radius + 4 : 24;
  const maxR2 = Math.pow((u.extent || 360) * 3.8, 2);
  const maxAtt = Math.min(attractors.length, 12);
  const haloMass = u.haloMass || 0;

  for (let i = 0; i < u.dusts.length; i++) {
    const d = u.dusts[i];
    let ax = 0, ay = 0;
    if (haloMass > 0) {
      const h2 = d.x * d.x + d.y * d.y + 36;
      const hf = mu * haloMass / (h2 * Math.sqrt(h2));
      ax -= d.x * hf;
      ay -= d.y * hf;
    }
    for (let k = 0; k < maxAtt; k++) {
      const o = attractors[k];
      const dx = o.x - d.x;
      const dy = o.y - d.y;
      const d2 = dx * dx + dy * dy + 36;
      const inv = 1 / (d2 * Math.sqrt(d2));
      const f = mu * o.mass * inv;
      ax += dx * f;
      ay += dy * f;
    }
    d.vx += ax * h;
    d.vy += ay * h;
    d.x += d.vx * h;
    d.y += d.vy * h;
    d.age += h;

    const r2 = d.x * d.x + d.y * d.y;
    if (r2 < coreR * coreR || r2 > maxR2) d.dead = true;
  }
  compact(u.dusts);
}

function stepDustFormation(u, h) {
  u.formTimer += h;
  if (!u.dustEnabled || u.formTimer < 5 || u.dusts.length < 6) return;
  u.formTimer = 0;

  const dusts = u.dusts;
  const n = dusts.length;
  const used = new Uint8Array(n);
  const clusters = [];
  const RAD2 = 42 * 42;

  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const group = [i];
    for (let j = 0; j < n; j++) {
      if (used[j]) continue;
      const dx = dusts[j].x - dusts[i].x;
      const dy = dusts[j].y - dusts[i].y;
      if (dx * dx + dy * dy <= RAD2) group.push(j);
    }
    if (group.length >= 6) {
      const take = Math.min(group.length, 6 + Math.floor(u.rng() * 2));
      const chosen = group.slice(0, take);
      for (const idx of chosen) used[idx] = 1;
      clusters.push(chosen);
      if (clusters.length >= 2) break;
    }
  }

  if (!clusters.length) return;
  const room = Math.max(0, MAX_BODIES - u.bodies.length);
  const accepted = clusters.slice(0, room);
  if (!accepted.length) return;

  const protoKind = protoKindFor(u.dominantMatter);
  const cfg = KINDS[protoKind];
  const removeSet = new Set();
  const coreNow = getCore(u);
  const safeR = coreNow ? u.profile.radius * 0.4 : 0;
  const safeR2 = safeR * safeR;
  const sec = u.profile.secondary || null;
  const safeSecR = sec ? sec.radius * 0.62 : 0;
  const safeSec2 = safeSecR * safeSecR;

  for (const indices of accepted) {
    let sx = 0, sy = 0, svx = 0, svy = 0;
    for (const idx of indices) {
      const d = dusts[idx];
      sx += d.x; sy += d.y; svx += d.vx; svy += d.vy;
      removeSet.add(idx);
    }
    const count = indices.length;
    let x = sx / count;
    let y = sy / count;
    let inSecondary = false;
    // Сгусток не должен рождаться прямо на ядре: отодвигаем его на безопасную орбиту.
    if (sec && (x - sec.x) ** 2 + (y - sec.y) ** 2 < safeSec2) {
      inSecondary = true;
      const ddx = x - sec.x, ddy = y - sec.y;
      const k = (safeSecR + u.rng() * 8) / Math.max(Math.hypot(ddx, ddy), 0.001);
      x = sec.x + ddx * k;
      y = sec.y + ddy * k;
    } else if (safeR2 && x * x + y * y < safeR2) {
      const d = Math.hypot(x, y) || 0.001;
      const k = (safeR + u.rng() * 24) / d;
      x *= k;
      y *= k;
    }
    const mass = 0.36 + 0.032 * count + u.rng() * 0.22;
    let tvx = svx / count, tvy = svy / count;
    // Если переносили — считаем орбитальную скорость заново.
    if (safeR2 || sec) {
      const p = u.profile;
      if (inSecondary && sec) {
        const sv = secondaryVelocity(u, p, u.rng);
        const lv = orbitVelocityAround(u, x, y, sec.x, sec.y, sec.mass + (u.haloMass || 0) * 0.7);
        tvx = sv.vx + lv.vx; tvy = sv.vy + lv.vy;
      } else {
        const ov = orbitVelocityAround(u, x, y, 0, 0, primaryGravityMass(u, p));
        tvx = ov.vx; tvy = ov.vy;
      }
    }
    const body = {
      id: newBodyId(),
      kind: protoKind,
      matter: u.dominantMatter,
      x, y,
      vx: tvx,
      vy: tvy,
      mass,
      radius: cfg.radius * (0.86 + Math.min(0.25, mass * 0.18)),
      age: 0,
      // Рождённые из пыли сгустки разогреваются быстрее: первые звёзды зажигаются через 4–9 секунд.
      life: cfg.life * (0.38 + u.rng() * 0.5),
      phase: u.rng() * TAU,
      alpha: 1,
      core: false,
      fixed: false,
      formed: true,
    };
    u.bodies.push(body);
    u.formedCount++;
    addRing(u, x, y, cfg.radius * 2.8, cfg.c1, 1.3, 2.6);
    addFlash(u, x, y, cfg.radius * 3.4, cfg.c2, 0.65);
    const text = protoKind === 'protostar'
      ? 'Пыль стянулась в протозвезду'
      : protoKind === 'darkProtostar'
        ? 'Пыль сгустилась в тёмный протосгусток'
        : 'Пыль сжалась в антипротозвезду';
    addEvent(u, text, MATTER[u.dominantMatter].tone);
  }

  if (removeSet.size) {
    let w = 0;
    for (let i = 0; i < n; i++) {
      if (!removeSet.has(i)) dusts[w++] = dusts[i];
    }
    dusts.length = w;
  }
}

function promoteBody(u, b) {
  const next = PROMOTE[b.kind];
  if (!next) return;
  const cfg = KINDS[next];
  b.kind = next;
  b.matter = cfg.matter;
  b.age = 0;
  b.mass = Math.max(cfg.mass * 0.72, b.mass * 1.08 + 0.42);
  b.radius = cfg.radius * clamp(0.9 + b.mass * 0.06, 0.9, 1.32);
  b.life = next === 'star'
    ? 76 + u.rng() * 44
    : next === 'darkStar'
      ? 112 + u.rng() * 56
      : 24 + u.rng() * 14;
  b.phase = (b.phase || 0) + 1.1;
  delete b.dead;
  u.formedCount++;

  addFlash(u, b.x, b.y, cfg.radius * 5.2, cfg.c1, 0.85);
  addRing(u, b.x, b.y, cfg.radius * 5.4, cfg.c2, 1.25, 3.1);
  addSparks(u, b.x, b.y, cfg.radius * 2.8, cfg.c1, 6);

  const text = next === 'star'
    ? 'Протозвезда вспыхнула: родилась звезда'
    : next === 'darkStar'
      ? 'Тёмный протосгусток стал тёмной звездой'
      : 'Антипротозвезда вспыхнула антисветом';
  addEvent(u, text, MATTER[cfg.matter].tone);
}

function stellarDeath(u, b) {
  const kind = b.kind;
  const rng = u.rng;
  if (kind === 'star') {
    const mass = b.mass;
    delete b.giant;
    if (mass >= 8) {
      b.kind = 'blackHole';
      b.matter = 'ordinary';
      b.radius = 3.8 + Math.min(6, mass * 0.16);
      b.mass = Math.max(3.2, mass * 0.42);
      b.age = 0;
      b.life = 0;
      b.phase = rng() * TAU;
      b.alpha = 1;
      addExplosion(u, b.x, b.y, 66, '#ffd596', 14);
      emitDust(u, b.x, b.y, 7, b.vx, b.vy);
      addEvent(u, 'Сверхновая: на месте звезды — чёрная дыра', 'violet');
    } else if (mass >= 4) {
      b.kind = 'neutronStar';
      b.radius = KINDS.neutronStar.radius * (0.95 + Math.min(0.3, mass * 0.02));
      b.mass = Math.min(2.2, Math.max(1.25, mass * 0.28));
      b.age = 0;
      b.life = 0;
      b.phase = rng() * TAU;
      b.alpha = 1;
      addExplosion(u, b.x, b.y, 48, '#c8f2ff', 12);
      emitDust(u, b.x, b.y, 5, b.vx, b.vy);
      addEvent(u, 'Вспышка сверхновой: родилась нейтронная звезда', 'cyan');
    } else {
      b.kind = 'whiteDwarf';
      b.radius = KINDS.whiteDwarf.radius * (0.85 + Math.min(0.35, mass * 0.08));
      b.mass = Math.max(0.3, mass * 0.32);
      b.age = 0;
      b.life = 120 + rng() * 50;
      b.alpha = 1;
      addExplosion(u, b.x, b.y, 28, '#cfe9ff', 6);
      emitDust(u, b.x, b.y, 4, b.vx, b.vy);
      addEvent(u, 'Звезда сбросила оболочку: белый карлик', 'amber');
    }
    return;
  }

  if (kind === 'quasar') {
    b.kind = 'blackHole';
    b.matter = 'ordinary';
    b.radius = Math.max(7.5, b.radius * 0.9);
    b.mass = Math.max(9, b.mass * 0.4);
    b.age = 0;
    b.life = 0;
    b.phase = rng() * TAU;
    b.alpha = 1;
    addExplosion(u, b.x, b.y, 44, '#ffcf8e', 9);
    emitDust(u, b.x, b.y, 4, b.vx, b.vy);
    addEvent(u, 'Квазар утих: осталась чёрная дыра', 'amber');
    return;
  }

  if (kind === 'darkStar') {
    delete b.giant;
    b.kind = 'darkCluster';
    b.matter = 'dark';
    b.radius = Math.max(6.5, b.radius * 1.45);
    b.age = 0;
    b.life = 0;
    b.alpha = 1;
    addRing(u, b.x, b.y, b.radius * 3.6, '#b8a4ff', 1.4, 3);
    addFlash(u, b.x, b.y, b.radius * 4, '#7d67ff', 0.7);
    addSparks(u, b.x, b.y, b.radius * 2, '#c8b8ff', 5);
    addEvent(u, 'Тёмная звезда распалась в сгусток тёмной материи', 'violet');
  }
}

function antimatterBurst(u, b) {
  if (b.dead) return;
  const size = Math.min(58, 15 + b.radius * 2.3);
  addExplosion(u, b.x, b.y, size, '#ff7be5', b.kind === 'antimatterStar' ? 11 : 6);
  b.dead = true;
  if (b.kind === 'antimatterStar') {
    addEvent(u, 'Антизвезда аннигилировала вспышкой', 'magenta');
  }
}

function stepLife(u, h) {
  for (const b of u.bodies) {
    if (b.dead || b.fixed) continue;
    b.age += h;
    const k = b.kind;
    const cfg = KINDS[k];
    if (!cfg) continue;

    if (PROMOTE[k] && b.age >= b.life) {
      promoteBody(u, b);
      continue;
    }

    if (k === 'whiteDwarf') {
      if (b.age > b.life) {
        b.alpha = Math.max(0, (b.alpha ?? 1) - h * 0.018);
        if (b.alpha <= 0.16) b.dead = true;
      }
      continue;
    }

    if (b.matter === 'antimatter') {
      if (b.life > 0 && b.age >= b.life) antimatterBurst(u, b);
      continue;
    }

    if ((k === 'star' || k === 'quasar' || k === 'darkStar') && b.life > 0 && b.age >= b.life) {
      stellarDeath(u, b);
    }
  }
}

function handleAntimatterContacts(u) {
  const bodies = u.bodies;
  const antis = bodies.filter(b => !b.dead && b.matter === 'antimatter');
  if (!antis.length) return;

  for (const a of antis) {
    if (a.dead) continue;
    for (const o of bodies) {
      if (o === a || o.dead) continue;
      if (o.matter === 'antimatter' || o.matter === 'dark') continue;
      const cfg = KINDS[o.kind];
      if (!cfg) continue;
      const rad = a.radius + o.radius + 2.2;
      const dx = o.x - a.x;
      const dy = o.y - a.y;
      if (dx * dx + dy * dy > rad * rad) continue;

      if (o.fixed || o.core || o.kind === 'blackHole' || o.kind === 'quasar') {
        a.dead = true;
        o.mass += a.mass * 0.35;
        addExplosion(u, o.x, o.y, 24 + a.radius * 2.4, '#ffd9fb', 8);
        addEvent(u, 'Антиматерия поглощена горизонтом событий', 'magenta');
      } else {
        const mx = (a.x + o.x) / 2;
        const my = (a.y + o.y) / 2;
        const size = Math.min(70, 20 + a.radius * 2 + o.radius * 1.8);
        addExplosion(u, mx, my, size, '#ff7be5', 12);
        emitDust(u, mx, my, 2, (a.vx + o.vx) / 2, (a.vy + o.vy) / 2);
        a.dead = true;
        o.dead = true;
        addEvent(u, 'Аннигиляция: материя и антиматерия исчезли', 'magenta');
      }
      break;
    }
  }
}

function handleCoreAccretion(u) {
  const core = getCore(u);
  if (!core) return;
  const cr = core.radius;
  for (const b of u.bodies) {
    if (b === core || b.dead || b.fixed) continue;
    const dx = b.x - core.x;
    const dy = b.y - core.y;
    const rr = cr + Math.min(b.radius, 8) * 0.18;
    if (dx * dx + dy * dy > rr * rr) continue;

    b.dead = true;
    core.mass += b.mass * 0.22;
    const grow = 1 + Math.min(0.2, Math.max(0, core.mass / u.profile.coreMass - 1) * 0.05);
    core.radius = u.profile.coreRadius * grow;
    addRing(u, core.x, core.y, Math.min(56, cr * 2.6), '#ffc07a', 1.0, 2.2);
    if (b.mass >= 0.05) {
      addFlash(u, core.x, core.y, cr * 4.2, '#ffb26c', 0.5);
      addEvent(u, `Ядро поглотило: ${KINDS[b.kind].label.toLowerCase()}`, 'amber');
    }
  }
}

function handleCollisions(u) {
  const bs = u.bodies;
  const n = bs.length;

  for (let i = 0; i < n; i++) {
    const a = bs[i];
    if (a.dead || a.fixed || a.core) continue;

    for (let j = i + 1; j < n; j++) {
      if (a.dead) break;
      const b = bs[j];
      if (b.dead || b.fixed || b.core) continue;
      if (a.matter === 'antimatter' || b.matter === 'antimatter') continue;
      if (a.matter === 'dark' || b.matter === 'dark') continue;
      const ka = KINDS[a.kind];
      const kb = KINDS[b.kind];
      if (!ka || !kb) continue;
      if (ka.type === 'cloud' || kb.type === 'cloud') continue;
      const protoA = ka.type === 'star' && (a.kind === 'protostar' || a.kind === 'darkProtostar');
      const protoB = kb.type === 'star' && (b.kind === 'protostar' || b.kind === 'darkProtostar');
      // Протозвёзды ещё рыхлые: сквозь них звезда проходит без слияния.
      if ((protoA || protoB) && !ka.type.includes('hole') && !kb.type.includes('hole')) continue;
      // Остывшие остатки (белые карлики и нейтронные звёзды) слишком компактны,
      // чтобы сталкиваться с обычными звёздами: пропускаем их насквозь.
      const compactA = a.kind === 'whiteDwarf' || a.kind === 'neutronStar' || a.kind === 'pulsar';
      const compactB = b.kind === 'whiteDwarf' || b.kind === 'neutronStar' || b.kind === 'pulsar';
      if (compactA || compactB) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const rr = (a.radius + b.radius) * (a.matter === 'dark' || b.matter === 'dark' ? 0.42 : 0.5);
      if (dx * dx + dy * dy > rr * rr) continue;
      const aHole = ka.type === 'hole';
      const bHole = kb.type === 'hole';

      const aStar = a.kind === 'star' || a.kind === 'quasar' || a.kind === 'neutronStar';
      const bStar = b.kind === 'star' || b.kind === 'quasar' || b.kind === 'neutronStar';

      // Ядро-компаньон мягко отражает сближающиеся тела, не разрывая их орбиты.
      if (aHole || bHole) {
        const hole = aHole ? a : b;
        const victim = aHole ? b : a;
        if (hole.compact) {
          const rx = victim.x - hole.x;
          const ry = victim.y - hole.y;
          const rl = Math.hypot(rx, ry) || 1;
          const nx = rx / rl;
          const ny = ry / rl;
          const vn = (victim.vx - hole.vx) * nx + (victim.vy - hole.vy) * ny;
          if (vn < 0) {
            const mSum = hole.mass + victim.mass;
            const j = -(1 + 0.25) * vn * (hole.mass * victim.mass / mSum);
            victim.vx += (j / victim.mass) * nx;
            victim.vy += (j / victim.mass) * ny;
            hole.vx -= (j / hole.mass) * nx;
            hole.vy -= (j / hole.mass) * ny;
          }
          continue;
        }
        // Чёрная дыра отбрасывает попавшие в неё тела мощным гравитационным ударом.
        const hx = victim.x - hole.x;
        const hy = victim.y - hole.y;
        const hd = Math.hypot(hx, hy) || 1;
        const kick = 16 + 14 / (hole.radius * 0.1);
        victim.vx = hole.vx + (hx / hd) * kick;
        victim.vy = hole.vy + (hy / hd) * kick;
        hole.mass += victim.mass * 0.04;
        addRing(u, hole.x, hole.y, Math.min(46, hole.radius * 2.4), '#ffbe7d', 0.85, 2.2);
        if (!victim._kicked && victim.mass >= 1) {
          victim._kicked = 1;
          addEvent(u, 'Чёрная дыра отбросила звезду', 'amber');
        }
        continue;
      }

      // Две звезды проходят сквозь друг друга: упругий обмен импульсом без разрушения.
      if (aStar && bStar) {
        const relX = b.vx - a.vx;
        const relY = b.vy - a.vy;
        const closing = relX * dx + relY * dy;
        const dist2 = dx * dx + dy * dy + 9;
        if (closing < 0) {
          const mSum = a.mass + b.mass;
          const imp = -(1 + 0.2) * closing / dist2;
          a.vx -= imp * (b.mass / mSum) * dx;
          a.vy -= imp * (b.mass / mSum) * dy;
          b.vx += imp * (a.mass / mSum) * dx;
          b.vy += imp * (a.mass / mSum) * dy;
        }
        continue;
      }

      // Звезда и более лёгкое тело: выталкивание по импульсу.
      if ((aStar || bStar) && Math.min(a.mass, b.mass) < 0.5) {
        const heavy = aStar ? a : b;
        const light = aStar ? b : a;
        const lx = light.x - heavy.x;
        const ly = light.y - heavy.y;
        const d = Math.hypot(lx, ly) || 1;
        const need = (heavy.radius + light.radius) * 0.62;
        light.vx += (lx / d) * 2.4;
        light.vy += (ly / d) * 2.4;
        // удерживаем разлёт в пределах системы
        if (Math.hypot(light.vx, light.vy) > 900) { light.vx *= 0.2; light.vy *= 0.2; }
        if (d < need) {
          const push = (need - d);
          light.x += (lx / d) * push;
          light.y += (ly / d) * push;
        }
        continue;
      }

      // Обычное слияние тел.
      const heavy = a.mass >= b.mass ? a : b;
      const light = heavy === a ? b : a;
      const total = heavy.mass + light.mass;
      heavy.vx = (heavy.vx * heavy.mass + light.vx * light.mass) / total;
      heavy.vy = (heavy.vy * heavy.mass + light.vy * light.mass) / total;
      const newR = Math.sqrt(heavy.radius * heavy.radius + light.radius * light.radius) * 0.9;
      heavy.mass = total;
      heavy.radius = clamp(newR, Math.min(heavy.radius, light.radius), 34);
      light.dead = true;
      addRing(u, heavy.x, heavy.y, heavy.radius * 2.6, '#b9e2ff', 0.75, 2);
      if (heavy.kind === 'planet' || light.kind === 'planet' || heavy.kind === 'star') {
        addEvent(u, `Тела слились: ${KINDS[heavy.kind].label.toLowerCase()}`, 'cyan');
      }
    }
  }
}

function removeEscaped(u) {
  const extent = u.extent || 360;
  const limit = extent * 2.0;
  const limit2 = limit * limit;
  const hard2 = limit2 * 1.12;
  for (const b of u.bodies) {
    if (b.dead || b.fixed || b.core) continue;
    const r2 = b.x * b.x + b.y * b.y;
    if (r2 > hard2 || (r2 > limit2 && b.x * b.vx + b.y * b.vy > 0)) {
      // Слишком далёкое тело не исчезает: галактика возвращает его на внешнюю орбиту.
      const ang = Math.atan2(b.y, b.x);
      const rr = extent * (0.62 + u.rng() * 0.22);
      b.x = Math.cos(ang) * rr;
      b.y = Math.sin(ang) * rr;
      const ov = orbitVelocityAround(u, b.x, b.y, 0, 0, primaryGravityMass(u, u.profile));
      const dir = b.x * b.vy - b.y * b.vx >= 0 ? 1 : -1;
      b.vx = ov.vx * dir * 0.94;
      b.vy = ov.vy * dir * 0.94;
      if (!b._returned) {
        b._returned = 1;
        if (b.mass >= 0.05 && b.kind === 'star') addEvent(u, 'Галактика вернула звезду на внешнюю орбиту', 'cyan');
      }
    }
  }
}

function stepUniverse(u, h) {
  stepBodies(u, h);
  stepDustSystem(u, h);
  stepLife(u, h);
  stepDustFormation(u, h);
  handleAntimatterContacts(u);
  handleCoreAccretion(u);
  handleCollisions(u);
  removeEscaped(u);
  compact(u.bodies);

  if (u.bodies.length > MAX_BODIES) {
    const keep = [];
    const rest = [];
    for (let i = 0; i < u.bodies.length; i++) {
      const b = u.bodies[i];
      if (b.core || b.fixed) keep.push(b);
      else rest.push(b);
    }
    rest.sort((p, q) => q.mass - p.mass);
    u.bodies = keep.concat(rest.slice(0, Math.max(0, MAX_BODIES - keep.length)));
  }
}

function updateEffects(u, dt) {
  if (!u.effects || !u.effects.length) return;
  const drag = Math.exp(-1.6 * dt);
  for (const e of u.effects) {
    e.life += dt;
    if (e.type === 'spark') {
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vx *= drag;
      e.vy *= drag;
    }
  }
  compact(u.effects);
}

function updateUniverseSim(u, dt) {
  if (!u) return;
  if (u.timeScale > 0) {
    const simTotal = Math.min(0.5, dt * u.timeScale);
    const steps = Math.min(24, Math.max(1, Math.ceil(simTotal / 0.0185)));
    const h = simTotal / steps;
    for (let i = 0; i < steps; i++) stepUniverse(u, h);
    u.simTime += simTotal;
  }
  updateEffects(u, dt);
  u._lastSave += dt;
  if (u._lastSave > 2.5) {
    u._lastSave = 0;
    saveLibrary();
  }
}

function spawnPosition(u, x, y) {
  const core = getCore(u);
  if (!core || !u.profile) return { x, y };
  const dx = x - core.x;
  const dy = y - core.y;
  const d = Math.hypot(dx, dy);
  const safeD = core.radius * 2.1 + 12;
  if (d >= safeD) return { x, y };
  const ang = d > 0.01 ? Math.atan2(dy, dx) : u.rng() * TAU;
  return { x: core.x + Math.cos(ang) * safeD, y: core.y + Math.sin(ang) * safeD };
}

function spawnUserBody(u, kind, x, y, velocity) {
  if (!u) return null;
  const cfg = KINDS[kind];
  if (!cfg) return null;
  const pos = spawnPosition(u, x, y);
  x = pos.x;
  y = pos.y;
  if (u.bodies.length >= MAX_BODIES) {
    addEvent(u, 'Достигнут предел числа тел в этой вселенной', 'violet');
    return null;
  }
  const p = u.profile;
  const sec = p.secondary || null;
  const sx = x, sy = y;

  const mass = cfg.mass * (0.94 + u.rng() * 0.16);
  const body = {
    id: newBodyId(),
    kind,
    matter: cfg.matter,
    x: sx, y: sy,
    vx: 0, vy: 0,
    mass,
    radius: cfg.radius,
    age: 0,
    life: cfg.life > 0 ? cfg.life * (0.86 + u.rng() * 0.28) : 0,
    phase: u.rng() * TAU,
    alpha: 1,
    core: false,
    fixed: false,
    userMade: true,
  };
  if (kind === 'planet' || kind === 'antimatterPlanet') {
    body.palette = Math.floor(u.rng() * 6);
  } else if (kind === 'star') {
    body.palette = Math.floor(u.rng() * 3);
  }
  if (velocity) {
    body.vx = velocity.vx;
    body.vy = velocity.vy;
  } else {
    const nearSec = sec && Math.hypot(sx - sec.x, sy - sec.y) < sec.radius * 0.95;
    if (nearSec) {
      // Внутри галактики-спутника — орбита вокруг её ядра-компаньона.
      const pv = orbitVelocityAround(u, sec.x, sec.y, 0, 0, primaryGravityMass(u, p));
      const lv = orbitVelocityAround(u, sx, sy, sec.x, sec.y, sec.mass + (u.haloMass || 0) * 0.7);
      body.vx = pv.vx * 0.99 + lv.vx;
      body.vy = pv.vy * 0.99 + lv.vy;
      body.secondary = true;
    } else {
      const ov = orbitVelocityAround(u, sx, sy, 0, 0, primaryGravityMass(u, p));
      body.vx = ov.vx;
      body.vy = ov.vy;
    }
  }
  u.bodies.push(body);
  addRing(u, sx, sy, cfg.radius * 3.1 + 12, cfg.c1, 0.85, 2.4);
  addFlash(u, sx, sy, cfg.radius * 3.6 + 10, cfg.c2, 0.45);
  addEvent(u, `Создано: ${cfg.label.toLowerCase()}`, MATTER[cfg.matter].tone);
  return body;
}

function regenerateUniverse(u) {
  if (!u) return;
  u.seed = Math.floor(Math.random() * 0x7fffffff);
  u.updatedAt = Date.now();
  u.rng = mulberry32(u.seed);
  buildGalaxy(u);
  fitView(u);
  saveLibrary();
}

// ────────────────────────────────────────────────────────────────
// Камера и области просмотра
// ────────────────────────────────────────────────────────────────
function resizeCanvas() {
  W = window.innerWidth;
  H = window.innerHeight;
  DPR = clamp(window.devicePixelRatio || 1, 1, 2);
  canvas.width = Math.max(1, Math.round(W * DPR));
  canvas.height = Math.max(1, Math.round(H * DPR));
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  const u = activeUniverse();
  if (u && u.view) {
    const compact = W < 720;
    if (u._compact !== compact) fitView(u);
    else {
      const m = viewMetrics();
      u.view.ox = m.ox;
      u.view.oy = m.oy;
    }
  }
}

function viewMetrics() {
  const compact = W < 720;
  const left = compact ? 12 : 266 + (W >= 960 ? 34 : 0);
  const right = compact ? 12 : 276 + (W >= 1020 ? 34 : 0);
  const top = compact ? 160 : 88;
  const bottom = compact ? Math.min(330, Math.max(230, Math.round(H * 0.38))) : 24;
  return {
    compact,
    left,
    right,
    top,
    bottom,
    availW: Math.max(140, W - left - right),
    availH: Math.max(140, H - top - bottom),
    ox: compact ? 0 : (left - right) / 2,
    oy: compact ? (top - bottom) / 2 : 0,
  };
}

function fitView(u) {
  if (!u) return;
  const m = viewMetrics();
  const ext = (u.extent || 360) * 1.08;
  const z = clamp(Math.min(m.availW / (2 * ext), m.availH / (2 * ext)), 0.22, 2.4);
  u.view = { cx: 0, cy: 0, zoom: z, ox: m.ox, oy: m.oy };
  u.fitZoom = z;
  u._compact = m.compact;
  updateZoomUI();
}

function screenToWorld(u, sx, sy) {
  const v = u.view;
  return {
    x: v.cx + (sx - W / 2 - v.ox) / v.zoom,
    y: v.cy + (sy - H / 2 - v.oy) / v.zoom,
  };
}

function worldToScreen(u, wx, wy) {
  const v = u.view;
  return {
    x: W / 2 + v.ox + (wx - v.cx) * v.zoom,
    y: H / 2 + v.oy + (wy - v.cy) * v.zoom,
  };
}

function zoomAt(u, sx, sy, factor) {
  if (!u || !u.view) return;
  const before = screenToWorld(u, sx, sy);
  u.view.zoom = clamp(u.view.zoom * factor, u.fitZoom * 0.5, u.fitZoom * 7);
  const after = screenToWorld(u, sx, sy);
  u.view.cx += before.x - after.x;
  u.view.cy += before.y - after.y;
  updateZoomUI();
}

function updateZoomUI() {
  const u = activeUniverse();
  if (!u || !u.view || !u.fitZoom) return;
  el.zoomVal.textContent = Math.round((u.view.zoom / u.fitZoom) * 100) + '%';
}

function bodyAtScreen(u, sx, sy) {
  if (!u || !u.view) return null;
  const w = screenToWorld(u, sx, sy);
  const z = u.view.zoom;
  let best = null;
  let bestD = Infinity;
  for (let i = u.bodies.length - 1; i >= 0; i--) {
    const b = u.bodies[i];
    if (b.dead) continue;
    const cfg = KINDS[b.kind];
    if (!cfg) continue;
    let hitR = Math.max(b.radius * 1.3, 12 / z);
    if (cfg.type === 'cloud') hitR = b.radius * 1.25;
    else if (cfg.type === 'hole') hitR = Math.max(b.radius * 1.85, 15 / z);
    const dx = w.x - b.x;
    const dy = w.y - b.y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= hitR * hitR) {
      const score = d2 / (hitR * hitR) - (cfg.type === 'cloud' ? 0.35 : 0);
      if (score < bestD) {
        bestD = score;
        best = b;
      }
    }
  }
  return best;
}

// ────────────────────────────────────────────────────────────────
// Отрисовка: фон и стартовый экран
// ────────────────────────────────────────────────────────────────
const PLANET_PALETTES = [
  { c1: '#b9e1ff', c2: '#4e86e6' },
  { c1: '#ffd6a6', c2: '#df7b4a' },
  { c1: '#c8ffd9', c2: '#3b9b83' },
  { c1: '#ffc8e2', c2: '#9b5cc9' },
  { c1: '#f4e6c8', c2: '#a48258' },
  { c1: '#b6f3ff', c2: '#3a7fbf' },
];

const STAR_PALETTES = [
  { c1: '#fff1d2', c2: '#ff8e4c' },
  { c1: '#e4f2ff', c2: '#6b9be0' },
  { c1: '#fff8ec', c2: '#ffc78f' },
];

function colorsFor(b) {
  if (b.kind === 'planet' && Number.isInteger(b.palette)) {
    return PLANET_PALETTES[b.palette % PLANET_PALETTES.length];
  }
  if (b.kind === 'star' && Number.isInteger(b.palette)) {
    return STAR_PALETTES[b.palette % STAR_PALETTES.length];
  }
  const cfg = KINDS[b.kind] || KINDS.star;
  return { c1: cfg.c1, c2: cfg.c2 };
}

function seedPos() {
  return { x: W / 2, y: clamp(H * 0.43, 205, Math.max(205, H - 250)) };
}

function isOverSeed(x, y) {
  const p = seedPos();
  return Math.hypot(x - p.x, y - p.y) <= 86;
}

function isOverHole(x, y) {
  const p = seedPos();
  return Math.hypot(x - p.x, y - p.y) <= 128;
}

function drawBackground(now, dimmed) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#070814');
  g.addColorStop(0.48, '#04050d');
  g.addColorStop(1, '#06030c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const mul = dimmed ? 0.6 : 1;
  const blobs = [
    { x: W * (0.16 + 0.012 * Math.sin(now * 0.03)), y: H * 0.28, r: Math.max(W, H) * 0.48, c: `rgba(88,64,190,${0.095 * mul})` },
    { x: W * (0.84 + 0.01 * Math.cos(now * 0.025)), y: H * 0.42, r: Math.max(W, H) * 0.5, c: `rgba(33,110,174,${0.08 * mul})` },
    { x: W * 0.52, y: H * (0.94 + 0.01 * Math.sin(now * 0.02)), r: Math.max(W, H) * 0.46, c: `rgba(158,65,112,${0.052 * mul})` },
  ];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const b of blobs) {
    const rg = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
    rg.addColorStop(0, b.c);
    rg.addColorStop(0.55, b.c.replace(/[\d.]+\)$/, m => (parseFloat(m) * 0.34).toFixed(3) + ')'));
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();

  ctx.save();
  for (const s of bgStars) {
    const tw = 0.68 + 0.32 * Math.sin(now * s.speed + s.phase);
    ctx.globalAlpha = s.a * tw * (dimmed ? 0.7 : 1);
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x * W, s.y * H, s.r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawVignette() {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.34, W / 2, H / 2, Math.max(W, H) * 0.78);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.64)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawOrbitDecor(cx, cy, now) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.25);
  const orbits = [132, 200, 276, 360];
  for (let i = 0; i < orbits.length; i++) {
    const rx = orbits[i];
    const ry = rx * 0.335;
    ctx.strokeStyle = `rgba(164,200,255,${0.072 - i * 0.011})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
    ctx.stroke();

    const dir = i % 2 ? -1 : 1;
    const start = now * (0.055 + i * 0.009) * dir + i * 1.7;
    ctx.strokeStyle = 'rgba(255,208,160,0.17)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, start, start + 0.48);
    ctx.stroke();

    for (let k = 0; k < 2; k++) {
      const ang = now * (0.11 + i * 0.014) * dir + k * Math.PI + i * 2.1;
      const px = Math.cos(ang) * rx;
      const py = Math.sin(ang) * ry;
      ctx.fillStyle = k === 0 ? 'rgba(255,216,168,0.72)' : 'rgba(135,225,255,0.6)';
      ctx.beginPath();
      ctx.arc(px, py, k === 0 ? 1.7 : 1.2, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawSeed(x, y, now) {
  const p = clamp(app.pressure, 0, 1);
  const holding = app.holding;
  const r = lerp(74, 38, Math.pow(p, 1.2));
  const wobble = 1 + Math.sin(now * 2.3) * (0.017 + 0.02 * p) + (holding ? Math.sin(now * 21) * 0.005 * (0.4 + p) : 0);
  const orbRot = -0.26;

  ctx.save();
  ctx.translate(x, y);

  // Гравитационное свечение и падающая пыль.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const haloR = r * (2.8 + 1.6 * p);
  const halo = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, haloR);
  halo.addColorStop(0, `rgba(255,216,158,${0.2 + 0.28 * p})`);
  halo.addColorStop(0.35, `rgba(255,128,98,${0.12 + 0.16 * p})`);
  halo.addColorStop(1, 'rgba(255,100,140,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloR, 0, TAU);
  ctx.fill();

  if (p > 0.5) {
    ctx.strokeStyle = `rgba(255,206,154,${(p - 0.5) * 0.7})`;
    ctx.lineWidth = 1.4;
    for (let k = 0; k < 3; k++) {
      const rr = r + 22 + k * 14 + Math.sin(now * 3 + k) * 4;
      ctx.beginPath();
      ctx.arc(0, 0, rr, -0.6 + k * 1.2, 0.5 + k * 1.2);
      ctx.stroke();
    }
  }

  for (let i = 0; i < 16; i++) {
    const dir = i % 2 ? 1 : -1;
    const ang = now * (0.24 + i * 0.012) * dir + i * 2.399 + p * 0.8;
    const orbit = r * (1.35 + 0.14 * (i % 4)) + 16 * Math.sin(now * 1.2 + i);
    const q = rotateXY(Math.cos(ang) * orbit * 1.28, Math.sin(ang) * orbit * 0.57, orbRot);
    const alpha = (0.22 + 0.45 * (0.5 + 0.5 * Math.sin(i * 1.7 + p * 4))) * (1 - p * 0.25);
    ctx.fillStyle = i % 3 === 0 ? hexToRgba('#9fe6ff', alpha) : hexToRgba('#ffd09a', alpha);
    ctx.beginPath();
    ctx.arc(q.x, q.y, 1 + (i % 2) * 0.8, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Сжатая частица.
  ctx.save();
  ctx.scale(wobble, 2 - wobble);
  const grad = ctx.createRadialGradient(-r * 0.34, -r * 0.4, r * 0.06, 0, 0, r * 1.06);
  grad.addColorStop(0, '#fffaf0');
  grad.addColorStop(0.24, '#ffe2aa');
  grad.addColorStop(0.54, '#ff9d61');
  grad.addColorStop(0.82, '#b94569');
  grad.addColorStop(1, '#3a102f');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,238,212,0.55)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.8, 0, TAU);
  ctx.stroke();

  if (p > 0.42) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r - 1, 0, TAU);
    ctx.clip();
    ctx.strokeStyle = `rgba(28,5,32,${(p - 0.42) * 1.45})`;
    ctx.lineWidth = 1.15;
    ctx.lineJoin = 'round';
    for (let k = 0; k < 7; k++) {
      const angStart = k * 0.9 + 0.3;
      let rr = r * 0.26;
      let ang = angStart;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
      for (let s = 1; s <= 4; s++) {
        rr += r * 0.2;
        ang += Math.sin(k * 3.1 + s * 1.7) * 0.16;
        ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();

  if (p > 0.62) {
    ctx.save();
    const cr = r * (0.1 + 0.55 * Math.pow((p - 0.62) / 0.38, 1.3));
    const dg = ctx.createRadialGradient(0, 0, 0, 0, 0, cr);
    dg.addColorStop(0, 'rgba(3,2,10,0.97)');
    dg.addColorStop(0.65, 'rgba(9,2,20,0.72)');
    dg.addColorStop(1, 'rgba(9,2,20,0)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(0, 0, cr, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Кольцо давления.
  const ringR = r + 30;
  ctx.lineCap = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(180,210,255,0.1)';
  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, TAU);
  ctx.stroke();
  if (p > 0.004) {
    const ag = ctx.createLinearGradient(-ringR, 0, ringR, 0);
    ag.addColorStop(0, '#ffce8f');
    ag.addColorStop(0.5, '#ff8e7a');
    ag.addColorStop(1, '#7fe7ff');
    ctx.strokeStyle = ag;
    ctx.beginPath();
    ctx.arc(0, 0, ringR, -Math.PI / 2, -Math.PI / 2 + TAU * p);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMainHole(x, y, now) {
  const age = Math.max(0, now - app.holeBornAt);
  const grow = easeOutCubic(clamp(age / 1.15, 0, 1));
  const hover = app.pointer.overCanvas && isOverHole(app.pointer.x, app.pointer.y) ? 1 : 0;
  const R = 9 + 27 * grow;
  const disk = 2.95 * R * (1 + hover * 0.035 + Math.sin(now * 1.9) * 0.014);

  ctx.save();
  ctx.translate(x, y);
  ctx.globalCompositeOperation = 'lighter';

  const halo = ctx.createRadialGradient(0, 0, R * 1.2, 0, 0, R * 5.7);
  halo.addColorStop(0, `rgba(255,176,104,${0.25 + hover * 0.06})`);
  halo.addColorStop(0.35, 'rgba(255,110,86,0.11)');
  halo.addColorStop(1, 'rgba(255,110,86,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, R * 5.7, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = `rgba(121,226,255,${0.06 + hover * 0.06})`;
  ctx.lineWidth = 1.2;
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    ctx.arc(0, 0, R * (4.1 + k * 0.55) + Math.sin(now * 1.1 + k) * 3, -0.7 + k * 0.9, 0.5 + k * 0.9);
    ctx.stroke();
  }

  const rot = -0.24 + Math.sin(now * 0.35) * 0.035;
  ctx.save();
  ctx.rotate(rot);
  for (let layer = 0; layer < 3; layer++) {
    const dr = disk * (1 + layer * 0.17);
    const ry = dr * (0.3 + layer * 0.055);
    const lw = (R * 0.66 - layer * R * 0.16) * grow;
    if (lw <= 0.2) continue;
    const g = ctx.createLinearGradient(-dr, 0, dr, 0);
    g.addColorStop(0, 'rgba(255,110,60,0)');
    g.addColorStop(0.16, 'rgba(255,122,74,0.55)');
    g.addColorStop(0.42, 'rgba(255,216,166,0.95)');
    g.addColorStop(0.57, 'rgba(255,255,255,1)');
    g.addColorStop(0.76, 'rgba(255,164,90,0.6)');
    g.addColorStop(1, 'rgba(255,110,60,0)');
    ctx.strokeStyle = g;
    ctx.globalAlpha = (0.42 - layer * 0.09) * (0.3 + 0.7 * grow);
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(0, 0, dr, ry, 0, 0, TAU);
    ctx.stroke();
  }

  for (let k = 0; k < 9; k++) {
    const ang = now * (0.55 + k * 0.09) + k * 1.7;
    const rr = disk * (0.92 + 0.16 * Math.sin(k * 2.1));
    const px = Math.cos(ang) * rr;
    const py = Math.sin(ang) * rr * 0.33;
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = k % 3 === 0 ? '#b8f1ff' : '#ffe2b8';
    ctx.beginPath();
    ctx.arc(px, py, 1.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Горизонт событий.
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fill();

  // Фотонное кольцо.
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = 'rgba(255,238,208,0.9)';
  ctx.lineWidth = Math.max(1.3, R * 0.066);
  ctx.beginPath();
  ctx.arc(0, 0, R + 2, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(111,223,255,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, R + 5.5, 0, TAU);
  ctx.stroke();

  // Передняя дуга диска.
  ctx.save();
  ctx.rotate(rot);
  const dr2 = disk * 1.015;
  const lip = ctx.createLinearGradient(-dr2, 0, dr2, 0);
  lip.addColorStop(0, 'rgba(255,110,60,0)');
  lip.addColorStop(0.35, 'rgba(255,200,142,0.75)');
  lip.addColorStop(0.58, 'rgba(255,255,255,0.92)');
  lip.addColorStop(0.8, 'rgba(255,160,96,0.5)');
  lip.addColorStop(1, 'rgba(255,110,60,0)');
  ctx.strokeStyle = lip;
  ctx.globalAlpha = (0.3 + 0.14 * grow) * (1 + hover * 0.25);
  ctx.lineWidth = R * 0.3;
  ctx.beginPath();
  ctx.ellipse(0, 0, dr2, dr2 * 0.3, 0, 0.08, Math.PI - 0.08);
  ctx.stroke();
  ctx.restore();

  if (hover) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(180,232,255,0.45)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, 116 + Math.sin(now * 3) * 2, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(210,234,255,0.8)';
    ctx.font = '600 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ВОЙТИ ВО ВСЕЛЕННУЮ', 0, 140);
  }

  ctx.restore();
}

function drawMenu(now) {
  drawBackground(now, false);
  const pos = seedPos();
  const sh = app.shake;
  const sx = sh > 0 ? Math.sin(now * 57) * sh * 6 : 0;
  const sy = sh > 0 ? Math.cos(now * 49) * sh * 4 : 0;

  ctx.save();
  ctx.translate(sx, sy);
  drawOrbitDecor(pos.x, pos.y, now);
  if (app.phase === 'seed') drawSeed(pos.x, pos.y, now);
  else drawMainHole(pos.x, pos.y, now);
  ctx.restore();
  drawVignette();
}

// ────────────────────────────────────────────────────────────────
// Отрисовка вселенной
// ────────────────────────────────────────────────────────────────
function drawGalaxyBackdrop(u, now) {
  const p = u.profile;
  const R = u.extent || 360;
  const phase = u.simTime || 0;
  const type = u.type;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Общее гало галактики — вытянутое, в зависимости от формы.
  ctx.save();
  if (type === 'elliptical') {
    ctx.rotate(-0.32);
    ctx.scale(p.aspect || 1.3, 0.86);
  } else if (type === 'lenticular') {
    ctx.rotate(-0.2);
    ctx.scale(p.aspect || 1.25, 0.9);
  } else if (type === 'ring') {
    ctx.scale(1.04, 0.88);
  } else {
    ctx.scale(1, 0.86);
  }
  const rad = type === 'dwarf' ? R * 1.1 : R * 0.95;
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
  halo.addColorStop(0, hexToRgba(p.color1, 0.13));
  halo.addColorStop(0.28, hexToRgba(p.color2, 0.07));
  halo.addColorStop(0.68, hexToRgba(p.color2, 0.026));
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, rad, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Тёплое ядро-балдж вокруг сверхмассивной чёрной дыры.
  const bulge = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.34);
  bulge.addColorStop(0, hexToRgba(p.color1, 0.13));
  bulge.addColorStop(0.45, hexToRgba(p.color1, 0.045));
  bulge.addColorStop(0.8, hexToRgba(p.color2, 0.018));
  bulge.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bulge;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.34, 0, TAU);
  ctx.fill();

  // Спиральные рукава: мягкие облака газа вдоль логарифмических спиралей.
  if (type === 'spiral' || type === 'barred' || type === 'starburst' || type === 'interacting') {
    const twist = p.twist || 2.2;
    const arms = type === 'starburst' ? 3 : 2;
    const rot = phase * 0.012;
    const offset = type === 'starburst' ? 0.35 : 0;
    // Взаимодействующая пара: газовые рукава относятся только к основной галактике.
    const RR = type === 'interacting' ? R * 0.92 : R;
    for (let arm = 0; arm < arms; arm++) {
      const base = offset + arm * (TAU / arms);
      ctx.save();
      ctx.rotate(rot);
      for (let s = 0; s < 34; s++) {
        const t = (s + 0.5) / 34;
        const rr = RR * (0.19 + 0.78 * Math.pow(t, 0.96));
        const theta = base + Math.log(1 + rr / (RR * 0.2)) * (twist * 1.16) + Math.sin(s * 1.7 + arm * 2) * 0.03;
        const x = Math.cos(theta) * rr;
        const y = Math.sin(theta) * rr * 0.86;
        if (type === 'interacting' && Math.hypot(x - 0.16 * 215, y - 0.16 * -68) < 30) continue;
        const size = RR * (0.056 + 0.032 * Math.sin(Math.PI * t)) * (0.85 + 0.3 * jitter(s * 3.7 + arm * 11.3 + (u.seed % 97)));
        const a = (type === 'starburst' ? 0.12 : 0.095) * Math.sin(Math.PI * Math.min(1, t * 1.25 + 0.05)) + 0.006;
        const col = s % 4 === 0 ? p.color1 : p.color2;
        const bg = ctx.createRadialGradient(x, y, 0, x, y, size);
        bg.addColorStop(0, hexToRgba(col, a));
        bg.addColorStop(0.5, hexToRgba(col, a * 0.42));
        bg.addColorStop(1, hexToRgba(col, 0));
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  if (type === 'ring') {
    ctx.save();
    ctx.scale(1.04, 0.86);
    ctx.strokeStyle = hexToRgba(p.color2, 0.065);
    ctx.lineWidth = R * 0.26;
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.8, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  if (p.secondary) {
    ctx.save();
    const sec = p.secondary;
    ctx.strokeStyle = hexToRgba(p.color2, 0.05);
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(sec.x * 0.55, sec.y * 0.2 - 38, sec.x, sec.y);
    ctx.stroke();
    ctx.restore();
  }

  if (p.bar) {
    ctx.save();
    ctx.rotate(-0.28 + phase * 0.012);
    const bg = ctx.createLinearGradient(-R * 0.4, 0, R * 0.4, 0);
    bg.addColorStop(0, hexToRgba(p.color1, 0));
    bg.addColorStop(0.5, hexToRgba(p.color1, 0.13));
    bg.addColorStop(1, hexToRgba(p.color1, 0));
    ctx.strokeStyle = bg;
    ctx.lineWidth = 26;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-R * 0.36, 0);
    ctx.lineTo(R * 0.36, 0);
    ctx.stroke();
    ctx.restore();
  }

  // Газовые рукава: широкие мягкие полосы вдоль спиралей.
  if (type === 'spiral' || type === 'barred' || type === 'starburst') {
    const arms = type === 'starburst' ? 3 : 2;
    const offset = type === 'starburst' ? 0.35 : 0;
    for (let arm = 0; arm < arms; arm++) {
      const base = offset + arm * (TAU / arms);
      ctx.save();
      ctx.rotate(phase * 0.012);
      for (let s = 0; s < 60; s++) {
        const t = (s + 0.5) / 60;
        const rr = R * (0.2 + 0.78 * Math.pow(t, 0.97));
        const theta = base + Math.log(1 + rr / (R * 0.2)) * ((p.twist || 2.2) * 1.16) + Math.sin(s * 0.6 + arm * 2) * 0.05;
        const x = Math.cos(theta) * rr;
        const y = Math.sin(theta) * rr * 0.86;
        const size = R * (0.118 + 0.06 * Math.sin(Math.PI * t));
        const a = (type === 'starburst' ? 0.05 : 0.042) * Math.sin(Math.PI * Math.min(1, t * 1.25 + 0.05)) + 0.003;
        const col = Math.floor(s / 7) % 4 === 0 ? p.color1 : p.color2;
        const bg = ctx.createRadialGradient(x, y, 0, x, y, size);
        bg.addColorStop(0, hexToRgba(col, a));
        bg.addColorStop(0.55, hexToRgba(col, a * 0.4));
        bg.addColorStop(1, hexToRgba(col, 0));
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Туманности и гало — мягкие цветные пятна.
  const blobs = (u.visual && u.visual.blobs) || [];
  const drift = phase * 0.004;
  const dc = Math.cos(drift), ds = Math.sin(drift);
  for (let i = 0; i < blobs.length; i++) {
    const blob = blobs[i];
    const size = blob.size * (1 + 0.035 * Math.sin(now * 0.25 + blob.x * 0.01));
    const bx = blob.x * dc - blob.y * ds;
    const by = blob.x * ds + blob.y * dc;
    const bg = ctx.createRadialGradient(bx, by, 0, bx, by, size);
    bg.addColorStop(0, hexToRgba(blob.color, blob.alpha * 0.9));
    bg.addColorStop(0.52, hexToRgba(blob.color, blob.alpha * 0.3));
    bg.addColorStop(1, hexToRgba(blob.color, 0));
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(bx, by, size, 0, TAU);
    ctx.fill();
  }

  const core = getCore(u);
  if (core) {
    const cr = core.radius;
    const bloom = ctx.createRadialGradient(core.x, core.y, cr * 0.4, core.x, core.y, cr * 6.2);
    bloom.addColorStop(0, hexToRgba(p.color1, 0.13));
    bloom.addColorStop(0.4, hexToRgba(p.color2, 0.05));
    bloom.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bloom;
    ctx.beginPath();
    ctx.arc(core.x, core.y, cr * 6.2, 0, TAU);
    ctx.fill();
  }

  ctx.restore();
}

function drawDust(u, now) {
  if (!u.dusts.length) return;
  const colors = u.dominantMatter === 'dark'
    ? ['#b9a5ff', '#7c66e0', '#dfd6ff']
    : u.dominantMatter === 'antimatter'
      ? ['#ff9ce9', '#9eeeff', '#ffffff']
      : ['#ffd3a2', '#a9d4ff', '#fff0d8'];
  const z = u.view ? u.view.zoom : 1;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const d of u.dusts) {
    if (d.dead) continue;
    const k1 = jitter(d.phase * 91.7 + 1.3);
    const k2 = jitter(d.phase * 17.3 + 5.1);
    const tw = 0.62 + 0.38 * Math.sin(now * (1.1 + k2 * 1.4) + d.phase);
    const a = (0.34 + k1 * 0.34) * tw;
    const col = colors[Math.floor(k1 * 3) % 3];
    const stretch = 0.035 + k2 * 0.055;
    // Пылинка: мягкое облачко, светящаяся точка и короткий шлейф.
    if (k1 > 0.34) {
      const gr = 5.5 + k2 * 8.5;
      const dg = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, gr);
      dg.addColorStop(0, hexToRgba(col, 0.1 * tw));
      dg.addColorStop(0.5, hexToRgba(col, 0.035 * tw));
      dg.addColorStop(1, hexToRgba(col, 0));
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(d.x, d.y, gr, 0, TAU);
      ctx.fill();
    }
    if (k2 > 0.3) {
      ctx.strokeStyle = hexToRgba(col, a * 0.58);
      ctx.lineWidth = Math.max(0.8, (0.8 + k1) / Math.sqrt(z));
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - d.vx * stretch, d.y - d.vy * stretch);
      ctx.stroke();
    }
    ctx.fillStyle = hexToRgba(col, Math.min(0.94, a * 1.85));
    ctx.beginPath();
    ctx.arc(d.x, d.y, 1.05 + k1 * 1.55, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function bodyLayer(b) {
  const cfg = KINDS[b.kind];
  if (!cfg) return 0;
  if (b.core) return 5;
  if (cfg.type === 'cloud') return 0;
  if (cfg.type === 'small' || cfg.type === 'planet') return 1;
  if (cfg.type === 'hole') return 3;
  return 2;
}

function drawClusterBody(b, c1, c2, alpha, now) {
  const r = b.radius;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 2.4);
  glow.addColorStop(0, hexToRgba(c1, 0.24 * alpha));
  glow.addColorStop(0.5, hexToRgba(c2, 0.09 * alpha));
  glow.addColorStop(1, hexToRgba(c2, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.4, 0, TAU);
  ctx.fill();
  const seed = hashStr(b.id || 'cluster');
  for (let i = 0; i < 11; i++) {
    const ang = jitter(seed + i * 3.1) * TAU + now * 0.025 * (i % 2 ? 1 : -1);
    const rr = Math.sqrt(jitter(seed + i * 7.7)) * r * 0.86;
    const x = Math.cos(ang) * rr;
    const y = Math.sin(ang) * rr * (0.75 + 0.2 * jitter(i));
    const size = 0.9 + jitter(seed + i * 2.3) * 1.25;
    const tw = 0.7 + 0.3 * Math.sin(now * 1.6 + i * 1.7);
    ctx.fillStyle = hexToRgba(i % 3 === 0 ? '#fff5dc' : c1, 0.8 * alpha * tw);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawBlackHoleBody(u, b, now, c1, c2, alpha) {
  const r = b.radius;
  const phase = b.phase || 0;
  const core = !!b.core;
  const sim = (u && u.simTime) || 0;
  const angle = 0.2 + Math.sin(now * 0.3 + phase) * 0.04;
  const puls = 1 + Math.sin(now * 1.4 + phase) * 0.035;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const haloR = r * (core ? 7.5 : 4.6);
  const halo = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, haloR);
  halo.addColorStop(0, core ? 'rgba(255,194,124,0.18)' : 'rgba(255,170,105,0.17)');
  halo.addColorStop(0.35, 'rgba(255,110,85,0.07)');
  halo.addColorStop(1, 'rgba(255,110,85,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloR, 0, TAU);
  ctx.fill();

  // Внешнее притягивающее кольцо — пыль, которую затягивает в аккреционный диск.
  ctx.save();
  ctx.rotate(angle + sim * 0.06);
  ctx.strokeStyle = `rgba(255,196,138,${core ? 0.16 : 0.13})`;
  ctx.lineWidth = Math.max(0.7, r * 0.045);
  ctx.beginPath();
  ctx.ellipse(0, 0, r * (core ? 4.2 : 3.9), r * (core ? 1.25 : 1.15), 0, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 0.7;
  for (let k = 0; k < 6; k++) {
    const ang = sim * (core ? 0.35 : 0.5) + k * 1.05 + phase;
    const rr = r * (core ? 4.2 : 3.9) * (0.92 + 0.16 * jitter(phase + k));
    const px = Math.cos(ang) * rr;
    const py = Math.sin(ang) * rr * (core ? 0.3 : 0.29);
    ctx.fillStyle = k % 2 ? 'rgba(255,224,182,0.75)' : 'rgba(180,224,255,0.55)';
    ctx.beginPath();
    ctx.arc(px, py, 1.25, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.rotate(angle + sim * 0.07);

  if (b.kind === 'quasar') {
    const jl = r * 9.5 * puls;
    for (const dir of [-1, 1]) {
      const jg = ctx.createLinearGradient(0, 0, 0, dir * jl);
      jg.addColorStop(0, 'rgba(220,246,255,0.5)');
      jg.addColorStop(0.4, 'rgba(128,208,255,0.18)');
      jg.addColorStop(1, 'rgba(100,170,255,0)');
      ctx.strokeStyle = jg;
      ctx.lineWidth = Math.max(1.4, r * 0.3);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, dir * jl);
      ctx.stroke();
    }
  }

  const layers = core ? 3 : 2;
  for (let L = 0; L < layers; L++) {
    const dr = r * (2.55 + L * 0.46) * puls;
    const ry = dr * (0.28 + L * 0.045);
    const lw = r * (core ? 0.62 : 0.52) * (1 - L * 0.23);
    const lg = ctx.createLinearGradient(-dr, 0, dr, 0);
    lg.addColorStop(0, 'rgba(255,120,70,0)');
    lg.addColorStop(0.18, 'rgba(255,122,76,0.42)');
    lg.addColorStop(0.43, 'rgba(255,220,172,0.88)');
    lg.addColorStop(0.55, 'rgba(255,255,255,0.95)');
    lg.addColorStop(0.75, 'rgba(255,160,96,0.5)');
    lg.addColorStop(1, 'rgba(255,120,70,0)');
    ctx.strokeStyle = lg;
    ctx.globalAlpha = (0.62 - L * 0.12) * alpha * (core ? 1 : 0.95);
    ctx.lineWidth = Math.max(0.7, lw);
    ctx.beginPath();
    ctx.ellipse(0, 0, dr, ry, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();

  // Горизонт событий.
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = alpha;
  const horizon = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.05, 0, 0, r * 1.05);
  horizon.addColorStop(0, '#0a0714');
  horizon.addColorStop(0.55, '#020106');
  horizon.addColorStop(1, '#000000');
  ctx.fillStyle = horizon;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  // Фотонное кольцо.
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = 'rgba(255,245,224,0.9)';
  ctx.lineWidth = Math.max(1.15, r * 0.075);
  ctx.beginPath();
  ctx.arc(0, 0, r + Math.max(1.2, r * 0.06), 0, TAU);
  ctx.stroke();

  // Передняя дуга аккреционного диска.
  ctx.save();
  ctx.rotate(angle + sim * 0.07);
  const dr2 = r * 2.6 * puls;
  const lip = ctx.createLinearGradient(-dr2, 0, dr2, 0);
  lip.addColorStop(0, 'rgba(255,120,70,0)');
  lip.addColorStop(0.35, 'rgba(255,206,152,0.74)');
  lip.addColorStop(0.57, 'rgba(255,255,255,0.92)');
  lip.addColorStop(0.8, 'rgba(255,160,96,0.5)');
  lip.addColorStop(1, 'rgba(255,120,70,0)');
  ctx.strokeStyle = lip;
  ctx.globalAlpha = (core ? 0.46 : 0.38) * alpha;
  ctx.lineWidth = Math.max(0.8, r * 0.25);
  ctx.beginPath();
  ctx.ellipse(0, 0, dr2, dr2 * 0.288, 0, 0.08, Math.PI - 0.08);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawCometBody(b, now, c1, c2, alpha) {
  const r = b.radius;
  const ang = Math.atan2(b.vy || 0, b.vx || 0);
  const speed = Math.hypot(b.vx || 0, b.vy || 0);
  const len = clamp(r * 6 + speed * 0.22, r * 7, r * 19);
  const anti = b.matter === 'antimatter';

  ctx.save();
  ctx.rotate(ang);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const tg = ctx.createLinearGradient(0, 0, -len, 0);
  tg.addColorStop(0, hexToRgba(c1, 0.85 * alpha));
  tg.addColorStop(0.32, hexToRgba(c2, 0.46 * alpha));
  tg.addColorStop(1, hexToRgba(c2, 0));
  ctx.strokeStyle = tg;
  ctx.lineCap = 'round';
  ctx.lineWidth = r * 1.55;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-len, 0);
  ctx.stroke();
  ctx.lineWidth = r * 0.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-len * 0.62, -r * 0.8);
  ctx.stroke();

  const haloR = r * 5;
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, haloR);
  halo.addColorStop(0, hexToRgba(c1, 0.42 * alpha));
  halo.addColorStop(0.4, hexToRgba(c2, 0.2 * alpha));
  halo.addColorStop(1, hexToRgba(c2, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloR, 0, TAU);
  ctx.fill();

  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0.2, 0, 0, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.45, c1);
  g.addColorStop(1, c2);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.restore();

  if (anti) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = hexToRgba('#ff6fdc', 0.55 * alpha);
    ctx.lineWidth = Math.max(0.8, r * 0.18);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.9 + Math.sin(now * 4 + (b.phase || 0)) * 0.8, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 1.8, 0);
    ctx.lineTo(r * 1.8, 0);
    ctx.moveTo(0, -r * 1.8);
    ctx.lineTo(0, r * 1.8);
    ctx.stroke();
  }

  ctx.restore();
}

function drawIrregularBody(r, seed) {
  ctx.beginPath();
  const sides = 9;
  for (let i = 0; i < sides; i++) {
    const ang = (i / sides) * TAU;
    const rr = r * (0.74 + jitter(seed + i * 4.7) * 0.42);
    const x = Math.cos(ang) * rr;
    const y = Math.sin(ang) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawBody(u, b, now) {
  const cfg = KINDS[b.kind];
  if (!cfg) return;
  const { c1, c2 } = colorsFor(b);
  const r = b.radius;
  const alpha = b.alpha ?? 1;
  const phase = b.phase || 0;
  const type = cfg.type;
  // Масштаб отрисовки: в обзорном виде звёзды выглядят аккуратнее и не сливаются.
  const z = u && u.view ? u.view.zoom : 1;
  let visualK = type === 'star' ? clamp(0.56 + 0.44 * clamp(z / 1.2, 0, 1), 0.56, 1) : 1;
  // В тесной группе звёзды рисуются компактнее, чтобы не складываться в белые пятна.
  if (type === 'star' && u && Array.isArray(u.bodies)) {
    let minD2 = Infinity;
    for (let i = 0; i < u.bodies.length; i++) {
      const o = u.bodies[i];
      if (o === b || o.dead || o.matter !== 'ordinary') continue;
      const oc = KINDS[o.kind];
      if (!oc || oc.type !== 'star') continue;
      const ddx = o.x - b.x;
      const ddy = o.y - b.y;
      const dd = ddx * ddx + ddy * ddy;
      if (dd < minD2) minD2 = dd;
    }
    if (minD2 < 52 * 52) {
      const nearK = clamp((Math.sqrt(minD2) - 11) / 41, 0, 1);
      visualK *= 0.5 + 0.5 * nearK;
    }
  }

  ctx.save();
  ctx.translate(b.x, b.y);
  if (visualK !== 1) ctx.scale(visualK, visualK);

  if (type === 'cloud') {
    const rr = r * 2.4;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const puls = 1 + 0.025 * Math.sin(now * 0.8 + phase);
    for (let i = 0; i < 3; i++) {
      const ang = phase + i * 2.1 + now * 0.015;
      const ox = Math.cos(ang) * r * 0.42;
      const oy = Math.sin(ang) * r * 0.3;
      const rad = rr * (0.72 + i * 0.15) * puls;
      const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, rad);
      g.addColorStop(0, hexToRgba(i === 1 ? c1 : c2, 0.19 * alpha));
      g.addColorStop(0.45, hexToRgba(c2, 0.075 * alpha));
      g.addColorStop(1, hexToRgba(c2, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, TAU);
      ctx.fill();
    }
    if (b.kind === 'cluster') drawClusterBody(b, c1, c2, alpha, now);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (b.kind === 'blackHole' || b.kind === 'quasar') {
    drawBlackHoleBody(u, b, now, c1, c2, alpha);
    ctx.restore();
    return;
  }

  if (b.kind === 'comet' || b.kind === 'antimatterComet') {
    drawCometBody(b, now, c1, c2, alpha);
    ctx.restore();
    return;
  }

  const isDark = b.matter === 'dark';
  const isAnti = b.matter === 'antimatter';
  const isPulsar = b.kind === 'pulsar';
  const isProto = b.kind === 'protostar' || b.kind === 'darkProtostar' || b.kind === 'antimatterProtostar';

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Лучи пульсара.
  if (isPulsar) {
    ctx.save();
    ctx.rotate(now * 1.25 + phase);
    for (const dir of [-1, 1]) {
      const len = r * 11;
      const bg = ctx.createLinearGradient(0, 0, dir * len, 0);
      bg.addColorStop(0, 'rgba(190,242,255,0.55)');
      bg.addColorStop(1, 'rgba(120,155,255,0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(dir * len, -r * 1.7);
      ctx.lineTo(dir * len, r * 1.7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Аккреционный мини-диск протозвезды.
  if (isProto) {
    ctx.save();
    ctx.rotate(now * 0.5 + phase);
    ctx.strokeStyle = hexToRgba(c2, 0.4 * alpha);
    ctx.lineWidth = Math.max(1, r * 0.22);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.85, r * 0.56, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // Кольцо планеты (у части планет).
  const ringed = b.kind === 'planet' && (jitter(hashStr(b.id || 'planet')) < 0.3);
  if (ringed) {
    ctx.save();
    ctx.rotate(-0.42 + phase * 0.15);
    ctx.strokeStyle = hexToRgba(c1, 0.45 * alpha);
    ctx.lineWidth = r * 0.28;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.9, r * 0.55, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // Внешнее свечение. Облака и туманности — только мягкая дымка, без яркого ядра.
  const isCloud = type === 'cloud';
  const tw = 1 + 0.06 * Math.sin(now * (isAnti ? 4.2 : 2.1) + phase);
  let glowMul = cfg.glow || 2.5;
  if (b.giant) glowMul *= 0.82;
  if (isDark) glowMul = Math.max(2.4, glowMul * 0.85);
  if (isCloud) glowMul = 1.75;
  const haloR = r * glowMul * tw;
  const halo = ctx.createRadialGradient(0, 0, r * (isCloud ? 0.55 : 0.15), 0, 0, haloR);
  if (isCloud) {
    halo.addColorStop(0, hexToRgba(c1, 0.2 * alpha));
    halo.addColorStop(0.42, hexToRgba(c2, 0.14 * alpha));
    halo.addColorStop(1, hexToRgba(c2, 0));
  } else if (isAnti) {
    halo.addColorStop(0, hexToRgba(c1, 0.15 * alpha));
    halo.addColorStop(0.35, hexToRgba(c2, 0.1 * alpha));
    halo.addColorStop(0.7, hexToRgba(c2, 0.03 * alpha));
    halo.addColorStop(1, hexToRgba(c2, 0));
  } else if (isDark) {
    halo.addColorStop(0, hexToRgba(c1, 0.11 * alpha));
    halo.addColorStop(0.35, hexToRgba(c2, 0.13 * alpha));
    halo.addColorStop(1, hexToRgba(c2, 0));
  } else {
    const k = type === 'star' ? 0.125 : type === 'planet' ? 0.12 : 0.11;
    halo.addColorStop(0, hexToRgba(c1, k * alpha));
    halo.addColorStop(0.34, hexToRgba(c2, k * 0.5 * alpha));
    halo.addColorStop(1, hexToRgba(c2, 0));
  }
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloR, 0, TAU);
  ctx.fill();

  // Мягкие «крылья» туманности: асимметричные цветные лепестки.
  if (isCloud) {
    ctx.save();
    ctx.rotate(phase + now * 0.02);
    for (let k = 0; k < 3; k++) {
      ctx.save();
      ctx.rotate(k * 2.1 + phase);
      const wing = ctx.createRadialGradient(r * 0.25, 0, 0, r * 0.25, 0, r * 1.12);
      wing.addColorStop(0, hexToRgba(k % 2 ? c2 : c1, 0.14 * alpha));
      wing.addColorStop(1, hexToRgba(c2, 0));
      ctx.fillStyle = wing;
      ctx.beginPath();
      ctx.ellipse(r * 0.25, 0, r * 0.86, r * 0.48, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  if (b.kind === 'star' && b.giant) {
    const extra = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 3.2);
    extra.addColorStop(0, 'rgba(255,190,120,0.1)');
    extra.addColorStop(1, 'rgba(255,120,80,0)');
    ctx.fillStyle = extra;
    ctx.beginPath();
    ctx.arc(0, 0, r * 3.2, 0, TAU);
    ctx.fill();
  }

  // Облака не имеют твёрдого ядра: рисуем только цветную дымку и растворяемся к краям.
  if (isCloud) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    const shadow = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 2.5);
    shadow.addColorStop(0, 'rgba(7,6,18,0.26)');
    shadow.addColorStop(0.72, 'rgba(7,6,18,0.08)');
    shadow.addColorStop(1, 'rgba(7,6,18,0)');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.5, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.restore();
    return;
  }

  // Ядро тела.
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = alpha;

  if (b.kind === 'asteroid') {
    drawIrregularBody(r, hashStr(b.id || 'ast'));
    const ag = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0.2, 0, 0, r * 1.05);
    ag.addColorStop(0, c1);
    ag.addColorStop(0.6, c2);
    ag.addColorStop(1, '#2c2824');
    ctx.fillStyle = ag;
    ctx.fill();
  } else if (isDark) {
    const dg = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.04, 0, 0, r * 1.02);
    dg.addColorStop(0, c1);
    dg.addColorStop(0.36, c2);
    dg.addColorStop(0.84, '#140d31');
    dg.addColorStop(1, '#06040f');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(c1, 0.55 * alpha);
    ctx.lineWidth = Math.max(0.9, r * 0.11);
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.5, r - ctx.lineWidth * 0.4), 0, TAU);
    ctx.stroke();
  } else if (isAnti) {
    const ag = ctx.createRadialGradient(-r * 0.28, -r * 0.3, r * 0.04, 0, 0, r);
    ag.addColorStop(0, '#ffffff');
    ag.addColorStop(0.26, '#c7fbff');
    ag.addColorStop(0.58, c2);
    ag.addColorStop(1, '#8a2ca7');
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = hexToRgba('#ff7be8', 0.58 * alpha);
    ctx.lineWidth = Math.max(0.8, r * 0.13);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.74 + Math.sin(now * 3 + phase) * 0.7, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 1.6, 0);
    ctx.lineTo(r * 1.6, 0);
    ctx.moveTo(0, -r * 1.6);
    ctx.lineTo(0, r * 1.6);
    ctx.stroke();
    ctx.restore();
  } else {
    const grad = ctx.createRadialGradient(-r * 0.34, -r * 0.36, r * 0.04, 0, 0, r * 1.04);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.16, c1);
    grad.addColorStop(0.6, c2);
    grad.addColorStop(1, hexToRgba(c2, 0.92));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
  }

  // Затенение планет.
  if (type === 'planet' || type === 'small') {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    const shade = ctx.createRadialGradient(-r * 0.38, -r * 0.38, r * 0.1, r * 0.28, r * 0.28, r * 1.2);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(0.58, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.58)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    // Мягкий блик.
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.38, r * 0.22, r * 0.13, -0.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  if (b.kind === 'protostar') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (0.34 + 0.18 * Math.sin(now * 5 + phase)) * alpha;
    ctx.strokeStyle = c1;
    ctx.lineWidth = Math.max(1, r * 0.12);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.55 + Math.sin(now * 3 + phase) * 1.2, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}

function drawEffects(u, now) {
  if (!u.effects || !u.effects.length) return;
  ctx.save();
  for (const e of u.effects) {
    const t = clamp(e.life / (e.duration || 1), 0, 1);
    const a = 1 - t;
    if (e.type === 'ring') {
      const rad = e.size * (0.24 + 0.92 * easeOutCubic(t));
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1;
      ctx.strokeStyle = hexToRgba(e.color || '#ffd394', a * 0.85);
      ctx.lineWidth = Math.max(0.6, (e.width || 3.4) * (1 - t) + 0.7);
      ctx.beginPath();
      ctx.arc(e.x, e.y, rad, 0, TAU);
      ctx.stroke();
    } else if (e.type === 'flash') {
      const rad = Math.min(80, e.size || 30) * (0.3 + 0.75 * easeOutCubic(t));
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, rad);
      g.addColorStop(0, hexToRgba(e.color || '#ffe7bd', 0.44 * a));
      g.addColorStop(0.45, hexToRgba(e.color || '#ffb878', 0.13 * a));
      g.addColorStop(1, hexToRgba(e.color || '#ffb878', 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(e.x, e.y, rad, 0, TAU);
      ctx.fill();
    } else if (e.type === 'spark') {
      const len = 0.055;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = hexToRgba(e.color || '#ffd394', a * 0.88);
      ctx.lineWidth = e.size || 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x - e.vx * len, e.y - e.vy * len);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSelection(u, b, now, selected) {
  if (!u.view) return;
  const z = u.view.zoom;
  const r = Math.max(b.radius * 1.35 + 6 / z, 13 / z);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(now * 0.25);
  ctx.strokeStyle = selected ? 'rgba(116,230,255,0.86)' : 'rgba(190,220,255,0.3)';
  ctx.lineWidth = (selected ? 1.5 : 1.1) / z;
  ctx.setLineDash([7 / z, 5 / z]);
  ctx.lineDashOffset = -now * 12 / z;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawGhost(u) {
  if (app.tool !== 'create' || !u || !u.view || app.modalOpen) return;
  const cfg = KINDS[app.kind];
  if (!cfg) return;

  let wx, wy, vx = 0, vy = 0, dragging = false;
  if (app.spawnDrag) {
    wx = app.spawnDrag.wx;
    wy = app.spawnDrag.wy;
    const dx = (app.spawnDrag.curX - app.spawnDrag.sx) / u.view.zoom;
    const dy = (app.spawnDrag.curY - app.spawnDrag.sy) / u.view.zoom;
    vx = dx / 0.9;
    vy = dy / 0.9;
    dragging = Math.hypot(dx, dy) > 5 / u.view.zoom;
  } else if (app.pointer.overCanvas) {
    const w = screenToWorld(u, app.pointer.x, app.pointer.y);
    const sp = spawnPosition(u, w.x, w.y);
    wx = sp.x;
    wy = sp.y;
  } else {
    return;
  }

  const z = u.view.zoom;
  const r = Math.max(cfg.radius, 2.4);
  ctx.save();
  ctx.translate(wx, wy);
  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = hexToRgba(cfg.c1, 0.9);
  ctx.lineWidth = 1.4 / z;
  ctx.setLineDash([5 / z, 4 / z]);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.36;
  ctx.beginPath();
  ctx.moveTo(-r - 5 / z, 0); ctx.lineTo(r + 5 / z, 0);
  ctx.moveTo(0, -r - 5 / z); ctx.lineTo(0, r + 5 / z);
  ctx.stroke();

  if (dragging) {
    const ex = vx * 0.85;
    const ey = vy * 0.85;
    ctx.globalAlpha = 0.9;
    const lg = ctx.createLinearGradient(0, 0, ex, ey);
    lg.addColorStop(0, hexToRgba(cfg.c2, 0.9));
    lg.addColorStop(1, hexToRgba(cfg.c1, 0.25));
    ctx.strokeStyle = lg;
    ctx.lineWidth = 2 / z;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    const ang = Math.atan2(ey, ex);
    const head = 8 / z;
    ctx.fillStyle = hexToRgba(cfg.c1, 0.9);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ang - 0.5) * head, ey - Math.sin(ang - 0.5) * head);
    ctx.lineTo(ex - Math.cos(ang + 0.5) * head, ey - Math.sin(ang + 0.5) * head);
    ctx.closePath();
    ctx.fill();
  }

  const fs = clamp(12 / z, 13, 32);
  ctx.font = `600 ${fs}px "Segoe UI", sans-serif`;
  ctx.textAlign = 'left';
  ctx.globalAlpha = 0.95;
  ctx.fillStyle = hexToRgba(cfg.c1, 0.95);
  ctx.fillText(cfg.label, r + 8 / z, -r - 6 / z);
  ctx.restore();
}

function drawUniverse(u, now) {
  drawBackground(now, true);
  if (!u.view) fitView(u);
  const v = u.view;
  const z = v.zoom;
  const sh = u.shake || 0;
  const sx = sh > 0 ? Math.sin(now * 55) * sh * 4 : 0;
  const sy = sh > 0 ? Math.cos(now * 47) * sh * 3 : 0;

  ctx.save();
  ctx.translate(W / 2 + v.ox + sx, H / 2 + v.oy + sy);
  ctx.scale(z, z);
  ctx.translate(-v.cx, -v.cy);

  drawGalaxyBackdrop(u, u.simTime);

  const visible = [];
  for (const b of u.bodies) {
    if (b.dead) continue;
    visible.push(b);
  }
  visible.sort((a, b) => bodyLayer(a) - bodyLayer(b));

  drawDust(u, u.simTime);
  for (const b of visible) drawBody(u, b, u.simTime);
  drawEffects(u, now);

  const selected = u.selectedId ? u.bodies.find(b => b.id === u.selectedId) : null;
  if (selected && !selected.dead) drawSelection(u, selected, now, true);
  if (app.hoverBodyId && (!selected || app.hoverBodyId !== selected.id)) {
    const hov = u.bodies.find(b => b.id === app.hoverBodyId);
    if (hov && !hov.dead) drawSelection(u, hov, now, false);
  }

  drawGhost(u);

  ctx.restore();
  drawVignette();
}

function renderFrame(now, dt) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  const u = activeUniverse();
  if (app.mode === 'universe' && u) drawUniverse(u, now);
  else drawMenu(now);
}

// ────────────────────────────────────────────────────────────────
// Интерфейс: стартовый экран, палитра, инспектор, события
// ────────────────────────────────────────────────────────────────
function updateLibraryCount() {
  if (!el.libraryCount) return;
  const n = app.library.length;
  el.libraryCount.textContent = String(n);
  el.libraryBtnMenu.setAttribute('aria-label', `Мои вселенные: ${n}`);
}

function updateSeedUI(force = false) {
  const pct = Math.round(clamp(app.pressure, 0, 1) * 100);
  if (!force && pct === app._lastPct && app.phase === app._lastPhase) return;
  app._lastPct = pct;
  app._lastPhase = app.phase;

  const hole = app.phase === 'hole';
  el.seedPanel.classList.toggle('is-hole', hole);
  el.pressureFill.style.width = (hole ? 100 : pct) + '%';
  el.pressureText.textContent = (hole ? 100 : pct) + '%';

  if (hole) {
    el.seedLabel.textContent = 'Горизонт событий';
    el.seedStatus.textContent = 'Чёрная дыра сформировалась. Нажмите на неё в центре экрана или войдите во вселенную кнопкой ниже.';
    el.holdBtn.textContent = 'Войти во вселенную';
    el.holdBtn.classList.remove('is-holding');
    el.holdBtn.setAttribute('aria-label', 'Войти во вселенную');
    return;
  }

  el.seedLabel.textContent = 'Первая частица';
  let status;
  if (pct <= 0) status = 'Частица стабильна. Удерживайте кнопку или нажимайте на неё несколько раз, чтобы сжать частицу.';
  else if (pct < 35) status = 'Частица уплотняется. Продолжайте удерживать.';
  else if (pct < 72) status = 'Гравитация нарастает: вещество сжимается к центру.';
  else status = 'Метрика пространства трещит. Ещё немного — и родится чёрная дыра!';
  el.seedStatus.textContent = status;

  const holding = app.holding && app.phase === 'seed';
  el.holdBtn.textContent = holding ? 'Сжимаю… не отпускайте' : 'Удерживайте, чтобы сжать';
  el.holdBtn.classList.toggle('is-holding', holding);
  el.holdBtn.setAttribute('aria-label', holding ? 'Частица сжимается. Не отпускайте' : 'Удерживайте, чтобы сжать частицу');
}

function updateCursor() {
  if (!canvas) return;
  if (app.modalOpen) {
    canvas.style.cursor = 'default';
    return;
  }
  if (app.mode === 'menu') {
    if (app.phase === 'seed') {
      if (app.holding) canvas.style.cursor = 'grabbing';
      else if (app.pointer.overCanvas && isOverSeed(app.pointer.x, app.pointer.y)) canvas.style.cursor = 'grab';
      else canvas.style.cursor = 'default';
    } else {
      canvas.style.cursor = (app.pointer.overCanvas && isOverHole(app.pointer.x, app.pointer.y)) ? 'pointer' : 'default';
    }
    return;
  }
  const u = activeUniverse();
  if (!u) return;
  if (app.spawnDrag) canvas.style.cursor = 'crosshair';
  else if (app.panDrag) canvas.style.cursor = 'grabbing';
  else if (app.tool === 'create') canvas.style.cursor = 'crosshair';
  else {
    const hover = app.pointer.overCanvas ? bodyAtScreen(u, app.pointer.x, app.pointer.y) : null;
    canvas.style.cursor = hover ? 'pointer' : 'grab';
  }
}

function glyphStyle(kind) {
  const c = KINDS[kind] || KINDS.star;
  return `--g1:${c.c1};--g2:${c.c2};--g3:rgba(5,8,20,0.96);--gw:${hexToRgba(c.c2, 0.58)}`;
}

function syncModeUI() {
  const select = app.tool === 'select';
  el.toolSelect.classList.toggle('active', select);
  el.toolSelect.setAttribute('aria-pressed', String(select));
  el.toolCreate.classList.toggle('active', !select);
  el.toolCreate.setAttribute('aria-pressed', String(!select));
}

function renderPalette() {
  const matter = app.matter;
  for (const btn of el.matterButtons) {
    const active = btn.dataset.matter === matter;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  const info = MATTER[matter];
  el.matterNote.textContent = info.note;
  el.matterDesc.textContent = info.description;

  const list = CATALOG_ORDER[matter];
  el.kindCount.textContent = `${list.length} ${plural(list.length, 'вид', 'вида', 'видов')}`;
  el.kindGrid.innerHTML = list.map(kind => {
    const c = KINDS[kind];
    const active = app.tool === 'create' && app.kind === kind;
    return `<button class="kind-btn${active ? ' active' : ''}" type="button" data-kind="${kind}" aria-pressed="${active}">
      <span class="glyph" data-kind="${kind}" style="${glyphStyle(kind)}" aria-hidden="true"></span>
      <span class="kind-name">${esc(c.label)}</span>
    </button>`;
  }).join('');

  const current = KINDS[app.kind];
  if (current && el.paletteTip) {
    el.paletteTip.innerHTML = `<b>${esc(current.label)}</b> · ${esc(current.desc)}`;
  }
  syncModeUI();
}

function bodyStatus(b) {
  switch (b.kind) {
    case 'protostar':
    case 'darkProtostar':
    case 'antimatterProtostar':
      return 'сжимается и разогревается';
    case 'star':
      return b.giant ? 'сверхгигант, ярко светит' : 'светится';
    case 'whiteDwarf':
      return 'остывает';
    case 'neutronStar':
      return 'сверхплотный остаток';
    case 'pulsar':
      return 'вращается и излучает';
    case 'blackHole':
      return b.core ? 'ядро галактики' : (b.secondaryCore ? 'ядро галактики-спутника' : 'аккрецирует вещество');
    case 'quasar':
      return 'активно поглощает материю';
    case 'planet':
      return 'обращается по орбите';
    case 'moon':
      return 'малый спутник';
    case 'dwarfPlanet':
      return 'карликовый мир';
    case 'asteroid':
      return 'дрейфует по орбите';
    case 'comet':
      return 'летит, оставляя хвост';
    case 'nebula':
      return 'облако газа и пыли';
    case 'cluster':
      return 'сотни старых звёзд';
    case 'darkStar':
      return 'слабо светится в темноте';
    case 'darkCluster':
      return 'сгусток без излучения';
    case 'darkHalo':
      return 'удерживает галактику';
    case 'antimatterStar':
      return 'нестабильна, скоро аннигилирует';
    case 'antimatterPlanet':
      return 'нестабильна при контакте';
    case 'antimatterComet':
      return 'нестабильный антилёд';
    default:
      return 'наблюдается';
  }
}

function renderInspector() {
  const u = activeUniverse();
  if (!u) return;
  const b = app.selId ? u.bodies.find(x => x.id === app.selId && !x.dead) : null;
  if (!b) {
    if (app.selId) app.selId = null;
    el.inspector.innerHTML = `<div class="insp-empty">
      <span class="insp-empty-mark" aria-hidden="true"></span>
      <div>
        <h3>${app.tool === 'create' ? 'Режим создания' : 'Выберите объект'}</h3>
        <p>${app.tool === 'create'
          ? 'Щёлкните по карте, чтобы создать выбранное тело. Потяните курсор при щелчке, чтобы задать начальную скорость.'
          : 'Нажмите на звезду, планету, чёрную дыру или облако, чтобы увидеть его массу, возраст и состояние.'}</p>
      </div>
    </div>`;
    return;
  }

  const cfg = KINDS[b.kind];
  let title = cfg.label;
  if (b.core) title = 'Сверхмассивная чёрная дыра';
  else if (b.secondaryCore) title = 'Ядро галактики-спутника';
  else if (b.kind === 'star' && b.giant) title = 'Звезда-сверхгигант';

  const core = getCore(u);
  const dist = core ? Math.hypot(b.x - core.x, b.y - core.y) : 0;
  const matterLabel = b.core ? 'Обычная' : MATTER[b.matter].label;
  const desc = b.core
    ? 'Гравитационный центр галактики. Поглощает газ, пыль и тела, оказавшиеся слишком близко к горизонту событий.'
    : (b.secondaryCore
      ? 'Второе ядро взаимодействующей системы. Обращается вокруг главной чёрной дыры и искажает орбиты соседних звёзд.'
      : cfg.desc);
  const ageText = (b.fixed || b.core) ? 'с рождения' : fmtTime(b.age);

  el.inspector.innerHTML = `<div class="insp-head">
      <span class="glyph" data-kind="${b.kind}" style="${glyphStyle(b.kind)}" aria-hidden="true"></span>
      <div class="insp-title">
        <h3>${esc(title)}</h3>
        <span>${esc(matterLabel)} · ${esc(bodyStatus(b))}</span>
      </div>
    </div>
    <p class="insp-desc">${esc(desc)}</p>
    <dl class="insp-grid">
      <div><dt>Масса</dt><dd>${esc(fmtMass(b.mass))}</dd></div>
      <div><dt>Радиус</dt><dd>${b.radius.toFixed(1)} ед.</dd></div>
      <div><dt>Возраст</dt><dd>${esc(ageText)}</dd></div>
      <div><dt>До ядра</dt><dd>${Math.round(dist)} ед.</dd></div>
    </dl>
    ${(b.fixed || b.core) ? '' : '<div class="insp-actions"><button class="btn danger" type="button" data-delete-selected="1">Удалить объект</button></div>'}`;
}

function renderEventFeed(u) {
  if (!u || !el.eventFeed) return;
  const list = (u.events || []).slice(0, 3);
  if (!list.length) {
    el.eventFeed.innerHTML = '';
    return;
  }
  el.eventFeed.innerHTML = list.map(ev => `<div class="event-item" data-tone="${esc(ev.tone || 'amber')}">
      <span class="ev-dot" aria-hidden="true"></span>
      <span class="ev-time">${fmtTime(ev.at || 0)}</span>
      <span>${esc(ev.text)}${ev.n > 1 ? ` ×${ev.n}` : ''}</span>
    </div>`).join('');
}

function syncUniverseUI() {
  const u = activeUniverse();
  if (!u) return;
  el.uniName.textContent = u.name;
  el.uniName.title = u.name;
  el.uniType.textContent = `${u.profile.label} галактика`;

  $$('#speedButtons button').forEach(btn => {
    const sp = Number(btn.dataset.speed);
    const active = sp === u.timeScale;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  el.gravityRange.value = String(u.gravity);
  el.gravityVal.textContent = '×' + Number(u.gravity).toFixed(1);
  el.autoBtn.classList.toggle('active', !!u.dustEnabled);
  el.autoBtn.setAttribute('aria-pressed', String(!!u.dustEnabled));
  el.autoBtn.textContent = u.dustEnabled ? 'Пыль → тела' : 'Пыль: пауза';
  el.autoBtn.title = u.dustEnabled ? 'Пыль превращается в небесные тела: включено' : 'Пыль превращается в небесные тела: выключено';

  syncModeUI();
  renderPalette();
  renderInspector();
  renderEventFeed(u);
  updateZoomUI();
  document.title = `${u.name} — НАЧАЛО`;
}

// ────────────────────────────────────────────────────────────────
// Модальные окна
// ────────────────────────────────────────────────────────────────
function closeModal() {
  if (!app.modalOpen) return;
  app.modalOpen = false;
  el.modalRoot.classList.add('hidden');
  el.modalRoot.innerHTML = '';
  const f = app._lastFocus;
  app._lastFocus = null;
  if (f && document.contains(f) && typeof f.focus === 'function') {
    try { f.focus({ preventScroll: true }); } catch (e) { /* noop */ }
  }
  updateCursor();
}

function openModal(html, opts = {}) {
  if (app.modalOpen) closeModal();
  const prevFocus = document.activeElement;
  app._lastFocus = prevFocus && typeof prevFocus.focus === 'function' ? prevFocus : null;
  app.modalOpen = true;
  app.hoverBodyId = null;
  app.spawnDrag = null;

  el.modalRoot.innerHTML = `<div class="modal-backdrop" data-modal-close></div>
    <section class="modal-card${opts.narrow ? ' narrow' : ''}" role="dialog" aria-modal="true" aria-labelledby="${opts.labelledBy || 'modalTitle'}">
      ${html}
    </section>`;
  el.modalRoot.classList.remove('hidden');

  const card = $('.modal-card', el.modalRoot);
  $$('[data-modal-close]', el.modalRoot).forEach(node => node.addEventListener('click', closeModal));
  if (opts.setup) opts.setup(card);
  updateCursor();

  requestAnimationFrame(() => {
    if (!app.modalOpen) return;
    const target = card.querySelector('[autofocus]') || card.querySelector('input, button');
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }
  });
}

function drawGalaxyIcon(cv, type) {
  const p = GALAXIES[type];
  if (!p) return;
  const w = 220, h = 140;
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d');
  const rng = mulberry32((hashStr(type) + 1337) >>> 0);
  c.clearRect(0, 0, w, h);
  c.fillStyle = '#03040b';
  c.fillRect(0, 0, w, h);

  const bg = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.55);
  bg.addColorStop(0, hexToRgba(p.color2, 0.16));
  bg.addColorStop(0.55, hexToRgba(p.color1, 0.04));
  bg.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);

  const ext = (p.extent || p.radius) * 1.03;
  const scale = Math.min(w / (2 * ext), h / (2 * ext));
  const cx = w / 2;
  const cy = h / 2;

  c.save();
  c.globalCompositeOperation = 'lighter';
  if (type === 'ring') {
    c.strokeStyle = hexToRgba(p.color2, 0.14);
    c.lineWidth = 8;
    c.beginPath();
    c.ellipse(cx, cy, p.radius * 0.8 * scale, p.radius * 0.68 * scale, 0, 0, TAU);
    c.stroke();
  }

  const count = type === 'dwarf' ? 110 : 205;
  for (let i = 0; i < count; i++) {
    const pos = sampleGalaxyPos(type, p, rng);
    const x = cx + pos.x * scale;
    const y = cy + pos.y * scale;
    if (x < 2 || x > w - 2 || y < 2 || y > h - 2) continue;
    const isWarm = rng() < 0.58;
    c.fillStyle = hexToRgba(isWarm ? p.color1 : p.color2, 0.32 + rng() * 0.56);
    c.beginPath();
    c.arc(x, y, 0.55 + rng() * (type === 'dwarf' ? 0.85 : 1.15), 0, TAU);
    c.fill();
  }

  const coreR = Math.max(5, p.coreRadius * scale * 2.2);
  const cg = c.createRadialGradient(cx, cy, 0, cx, cy, coreR);
  cg.addColorStop(0, 'rgba(255,247,226,0.98)');
  cg.addColorStop(0.25, hexToRgba(p.color1, 0.8));
  cg.addColorStop(0.55, hexToRgba(p.color2, 0.28));
  cg.addColorStop(1, hexToRgba(p.color2, 0));
  c.fillStyle = cg;
  c.beginPath();
  c.arc(cx, cy, coreR, 0, TAU);
  c.fill();

  if (p.secondary) {
    const sx = cx + p.secondary.x * scale;
    const sy = cy + p.secondary.y * scale;
    const sg = c.createRadialGradient(sx, sy, 0, sx, sy, 7);
    sg.addColorStop(0, 'rgba(255,240,220,0.96)');
    sg.addColorStop(0.45, hexToRgba(p.color1, 0.6));
    sg.addColorStop(1, hexToRgba(p.color2, 0));
    c.fillStyle = sg;
    c.beginPath();
    c.arc(sx, sy, 7, 0, TAU);
    c.fill();
  }
  c.restore();
}

function openNewUniverseModal() {
  const defaultName = app.library.length
    ? `Вселенная ${String(app.library.length + 1).padStart(2, '0')}`
    : 'Первая вселенная';

  const galaxyButtons = GALAXY_ORDER.map(key => {
    const g = GALAXIES[key];
    return `<button class="galaxy-option" type="button" data-galaxy="${key}" aria-pressed="false">
      <canvas width="220" height="140" data-type="${key}" aria-hidden="true"></canvas>
      <span class="gx-name">${esc(g.label)}</span>
      <span class="gx-note">${esc(g.note)}</span>
    </button>`;
  }).join('');

  const html = `<div class="modal-head">
      <div>
        <div class="eyebrow">Новый мир</div>
        <h2 id="modalTitle">Создать вселенную</h2>
        <p>Выберите форму галактики и материю, из которой она будет строиться. Дальше космическая пыль начнёт сама собираться в звёзды, планеты и другие тела.</p>
      </div>
      <button class="x-btn" type="button" data-modal-close aria-label="Закрыть окно">×</button>
    </div>
    <form id="newUniverseForm" novalidate>
      <div class="form-field">
        <label for="uniNameInput">Название вселенной</label>
        <input id="uniNameInput" class="text-input" name="uname" type="text" maxlength="32" autocomplete="off" spellcheck="false" autofocus value="${esc(defaultName)}" aria-describedby="uniFormError">
        <span class="hint">До 32 символов. Название появится в библиотеке вселенных.</span>
      </div>
      <fieldset class="form-field fieldset-reset">
        <legend>Тип галактики</legend>
        <div class="galaxy-grid" role="group" aria-label="Тип галактики">${galaxyButtons}</div>
      </fieldset>
      <div class="wizard-bottom">
        <div class="form-field">
          <label for="dustRange">Космическая пыль</label>
          <div class="dust-range-row">
            <input id="dustRange" name="dust" type="range" min="0.5" max="1.8" step="0.1" value="1">
            <output id="dustOut" for="dustRange">×1.0</output>
          </div>
          <span class="hint">Чем больше пыли, тем быстрее появляются первые протозвёзды и планеты.</span>
        </div>
        <fieldset class="form-field fieldset-reset">
          <legend>Основная материя</legend>
          <div class="radio-row">
            <label class="radio-pill">
              <input type="radio" name="uniMatter" value="ordinary" checked>
              <span><b>Обычная</b><small>звёзды и планеты</small></span>
            </label>
            <label class="radio-pill">
              <input type="radio" name="uniMatter" value="dark">
              <span><b>Тёмная</b><small>тёмные звёзды</small></span>
            </label>
            <label class="radio-pill">
              <input type="radio" name="uniMatter" value="antimatter">
              <span><b>Антиматерия</b><small>нестабильный антисвет</small></span>
            </label>
          </div>
          <span class="hint">Материю каждого нового тела можно менять в редакторе.</span>
        </fieldset>
      </div>
      <p class="form-error" id="uniFormError" role="alert"></p>
      <div class="modal-actions">
        <button class="btn ghost" type="button" data-modal-close>Отмена</button>
        <span class="spacer"></span>
        <button class="btn primary" type="submit">Создать вселенную</button>
      </div>
    </form>`;

  openModal(html, {
    labelledBy: 'modalTitle',
    setup(card) {
      $$('canvas[data-type]', card).forEach(cv => drawGalaxyIcon(cv, cv.dataset.type));
      let selectedType = 'spiral';

      const setGalaxy = key => {
        selectedType = key;
        $$('.galaxy-option', card).forEach(btn => {
          btn.setAttribute('aria-pressed', String(btn.dataset.galaxy === key));
        });
      };
      setGalaxy('spiral');

      $$('.galaxy-option', card).forEach(btn => {
        btn.addEventListener('click', () => {
          setGalaxy(btn.dataset.galaxy);
          btn.focus();
        });
      });

      const dust = $('#dustRange', card);
      const dustOut = $('#dustOut', card);
      dust.addEventListener('input', () => {
        dustOut.textContent = '×' + Number(dust.value).toFixed(1);
      });

      const form = $('#newUniverseForm', card);
      const nameInput = $('#uniNameInput', card);
      const errorEl = $('#uniFormError', card);

      nameInput.addEventListener('input', () => {
        nameInput.removeAttribute('aria-invalid');
        errorEl.textContent = '';
      });

      form.addEventListener('submit', e => {
        e.preventDefault();
        const name = nameInput.value.trim().replace(/\s+/g, ' ');
        if (name.length < 2) {
          errorEl.textContent = 'Введите название вселенной — хотя бы 2 символа.';
          nameInput.setAttribute('aria-invalid', 'true');
          nameInput.focus();
          return;
        }
        if (name.length > 32) {
          errorEl.textContent = 'Название должно быть короче 33 символов.';
          nameInput.setAttribute('aria-invalid', 'true');
          nameInput.focus();
          return;
        }
        const checked = card.querySelector('input[name="uniMatter"]:checked');
        const dominantMatter = checked ? checked.value : 'ordinary';
        const u = createNewUniverse({
          name,
          type: selectedType,
          dominantMatter,
          dustAmount: parseFloat(dust.value) || 1,
        });
        app.library.push(u);
        saveLibrary();
        closeModal();
        enterUniverse(u, true);
        addEvent(u, 'Галактика создана. Пыль собирается в сгустки.', 'cyan');
        syncUniverseUI();
      });
    },
  });
}

// Публичный отладочный API: позволяет проверить баланс и сценарий в консоли браузера.
window.BlackHoleUniverses = {
  app,
  KINDS,
  GALAXIES,
  createUniverse: createNewUniverse,
  stepUniverse,
  stepBodies,
  spawnBody: spawnUserBody,
  enterUniverse,
  leaveUniverse,
  fitView,
  buildGalaxy,
  addEvent,
  collapseSeed,
  openNewUniverseModal,
  openLibraryModal,
  renderPalette,
  syncUniverseUI,
  selectKind,
  setMatter,
  setTool,
  zoomAt,
  saveLibrary,
  state() {
    const u = activeUniverse();
    if (!u) return { mode: app.mode, phase: app.phase, pressure: app.pressure, library: app.library.length };
    return {
      mode: app.mode,
      id: u.id,
      name: u.name,
      type: u.type,
      simTime: u.simTime,
      timeScale: u.timeScale,
      dust: u.dusts.length,
      bodies: u.bodies.length,
      kinds: u.bodies.reduce((acc, b) => { acc[b.kind] = (acc[b.kind] || 0) + 1; return acc; }, {}),
      events: u.events.slice(0, 3).map(e => e.text),
    };
  },
};

function openLibraryModal() {
  const list = app.library.slice().sort((a, b) => b.createdAt - a.createdAt);
  let bodyHtml;
  if (!list.length) {
    bodyHtml = `<div class="empty-state"><b>Пока ни одной вселенной</b>Сожмите первую частицу до 100%, нажмите на чёрную дыру и создайте свой первый мир.</div>`;
  } else {
    bodyHtml = `<div class="lib-list">${list.map(u => {
      const p = GALAXIES[u.type] || GALAXIES.spiral;
      const bodies = u.bodies.filter(b => !b.dead).length;
      const isCurrent = app.mode === 'universe' && app.activeId === u.id;
      return `<article class="lib-item">
        <div>
          <h3>${esc(u.name)}</h3>
          <div class="lib-meta">
            <span><i></i>${esc(p.label)} галактика</span>
            <span>${esc(MATTER[u.dominantMatter].label)} материя</span>
            <span>${bodies} ${plural(bodies, 'тело', 'тела', 'тел')}</span>
            <span>${Math.round(u.dusts.length)} ${plural(u.dusts.length, 'частица', 'частицы', 'частиц')} пыли</span>
            <span>${esc(fmtDate(u.createdAt))}</span>
          </div>
        </div>
        <div class="lib-actions">
          <button class="btn primary" type="button" data-enter="${esc(u.id)}">${isCurrent ? 'Продолжить' : 'Войти'}</button>
          <button class="btn danger" type="button" data-delete="${esc(u.id)}">Удалить</button>
        </div>
      </article>`;
    }).join('')}</div>`;
  }

  const html = `<div class="modal-head">
      <div>
        <div class="eyebrow">Библиотека</div>
        <h2 id="modalTitle">Мои вселенные</h2>
        <p>${list.length ? `Сохранено ${list.length} ${plural(list.length, 'вселенная', 'вселенные', 'вселенных')}. Каждая хранится вместе со своим семенем и продолжает эволюцию с момента последнего входа.` : 'Здесь появятся все миры, которые вы создадите.'}</p>
      </div>
      <button class="x-btn" type="button" data-modal-close aria-label="Закрыть окно">×</button>
    </div>
    ${bodyHtml}`;

  openModal(html, {
    narrow: true,
    labelledBy: 'modalTitle',
    setup(card) {
      card.addEventListener('click', e => {
        const enterBtn = e.target.closest('[data-enter]');
        if (enterBtn) {
          const u = app.library.find(x => x.id === enterBtn.dataset.enter);
          if (!u) return;
          const isCurrent = app.mode === 'universe' && app.activeId === u.id;
          closeModal();
          if (!isCurrent) enterUniverse(u, true);
          return;
        }
        const delBtn = e.target.closest('[data-delete]');
        if (delBtn) {
          const id = delBtn.dataset.delete;
          const u = app.library.find(x => x.id === id);
          if (!u) return;
          if (!window.confirm(`Удалить вселенную «${u.name}»? Это действие нельзя отменить.`)) return;
          const wasActive = app.activeId === id;
          app.library = app.library.filter(x => x.id !== id);
          if (wasActive) app.activeId = null;
          saveLibrary();
          if (wasActive) {
            closeModal();
            goToMenu();
          } else {
            openLibraryModal();
          }
        }
      });
    },
  });
}

function triggerWarp() {
  el.warp.classList.remove('active');
  void el.warp.offsetWidth;
  el.warp.classList.add('active');
  window.setTimeout(() => el.warp.classList.remove('active'), 900);
}

function enterUniverse(u, viaWarp) {
  if (!u) return;
  if (app.modalOpen) closeModal();
  saveLibrary();
  app.activeId = u.id;
  app.mode = 'universe';
  app.tool = 'select';
  app.selId = null;
  app.spawnDrag = null;
  app.panDrag = null;
  app.hoverBodyId = null;
  u.selectedId = null;
  if (!Array.isArray(u.effects)) u.effects = [];
  if (!Array.isArray(u.events)) u.events = [];
  fitView(u);

  el.menuUI.classList.add('hidden');
  el.universeUI.classList.remove('hidden');
  syncUniverseUI();
  updateCursor();
  if (viaWarp) triggerWarp();
}

function goToMenu() {
  app.activeId = null;
  app.selId = null;
  app.tool = 'select';
  app.spawnDrag = null;
  app.panDrag = null;
  app.hoverBodyId = null;
  app.mode = 'menu';
  app.phase = 'seed';
  app.pressure = 0;
  app.holding = false;
  app.holdSource = null;
  app.holeBornAt = 0;
  app.shake = 0;
  app._lastPct = -1;
  app._lastPhase = '';
  el.universeUI.classList.add('hidden');
  el.menuUI.classList.remove('hidden');
  document.title = 'НАЧАЛО — симулятор вселенных';
  updateSeedUI(true);
  updateLibraryCount();
  updateCursor();
}

function leaveUniverse() {
  const u = activeUniverse();
  if (u) saveLibrary();
  if (app.modalOpen) closeModal();
  goToMenu();
}

// ────────────────────────────────────────────────────────────────
// Управление: сжатие, мышь, клавиатура
// ────────────────────────────────────────────────────────────────
function startHold(source) {
  if (app.mode !== 'menu' || app.phase !== 'seed' || app.modalOpen || app.holding) return;
  app.holding = true;
  app.holdSource = source;
  app._holdStartedAt = nowSec();
  app._ignoreClickOnce = false;
  updateSeedUI(true);
  updateCursor();
}

function stopHold(source = 'all') {
  if (!app.holding) return;
  const src = app.holdSource;
  const match = source === 'all'
    || src === source
    || (source === 'pointer' && (src === 'button' || src === 'canvas'));
  if (!match) return;
  app.holding = false;
  app.holdSource = null;
  app._holdEndedAt = nowSec();
  app._lastHoldDuration = app._holdEndedAt - (app._holdStartedAt || 0);
  updateSeedUI(true);
  updateCursor();
}

function collapseSeed() {
  if (app.phase !== 'seed') return;
  const fromButton = app.holdSource === 'button';
  app.phase = 'hole';
  app.pressure = 1;
  app.holding = false;
  app.holdSource = null;
  app.holeBornAt = nowSec();
  app.shake = 1;
  app._lastPct = -1;
  if (fromButton) {
    // Отпускание кнопки после долгого удержания не должно само открывать мастер.
    app._ignoreClickOnce = true;
    window.setTimeout(() => { app._ignoreClickOnce = false; }, 1600);
  }
  updateSeedUI(true);
  updateCursor();
}

function onHoldButtonClick() {
  if (app.mode !== 'menu') return;
  if (app.phase === 'hole') {
    if (app._ignoreClickOnce) {
      app._ignoreClickOnce = false;
      return;
    }
    openNewUniverseModal();
    return;
  }
  if (app.phase !== 'seed' || app.modalOpen) return;
  // Удержание мышью/пальцем уже сжимало частицу — одиночный click после него игнорируем.
  if (app.holding) return;
  const recent = app._holdEndedAt && (nowSec() - app._holdEndedAt < 0.35);
  const wasLongHold = recent && app._lastHoldDuration >= 0.28;
  if (wasLongHold) return;
  // Короткое нажатие тоже сжимает частицу — так можно «качать» её кликами.
  app.pressure = Math.min(1, app.pressure + 0.07);
  if (app.pressure >= 1) collapseSeed();
  else updateSeedUI(true);
}

function setTool(tool) {
  const next = tool === 'create' ? 'create' : 'select';
  app.tool = next;
  app.spawnDrag = null;
  if (next === 'create') {
    const list = CATALOG_ORDER[app.matter];
    if (!list.includes(app.kind)) app.kind = list[0];
  }
  syncModeUI();
  if (activeUniverse()) {
    renderPalette();
    renderInspector();
  }
  updateCursor();
}

function setMatter(matter) {
  if (!MATTER[matter]) return;
  app.matter = matter;
  app.kind = CATALOG_ORDER[matter][0];
  app.tool = 'create';
  app.spawnDrag = null;
  if (activeUniverse()) {
    renderPalette();
    renderInspector();
  }
  updateCursor();
}

function selectKind(kind) {
  if (!KINDS[kind]) return;
  app.kind = kind;
  app.matter = KINDS[kind].matter;
  app.tool = 'create';
  app.spawnDrag = null;
  if (activeUniverse()) {
    renderPalette();
    renderInspector();
  }
  updateCursor();
}

function deleteSelectedBody() {
  const u = activeUniverse();
  if (!u || !app.selId) return;
  const idx = u.bodies.findIndex(b => b.id === app.selId);
  if (idx < 0) return;
  const b = u.bodies[idx];
  if (b.fixed || b.core) return;
  const cfg = KINDS[b.kind];
  u.bodies.splice(idx, 1);
  app.selId = null;
  u.selectedId = null;
  addRing(u, b.x, b.y, b.radius * 3.2 + 12, cfg.c2, 0.85, 2.6);
  addSparks(u, b.x, b.y, b.radius * 2.4 + 6, cfg.c1, 6);
  addEvent(u, `Удалено: ${cfg.label.toLowerCase()}`, 'cyan');
  renderInspector();
  saveLibrary();
}

function onCanvasPointerDown(e) {
  if (app.modalOpen) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const x = e.clientX;
  const y = e.clientY;

  if (app.mode === 'menu') {
    if (app.phase === 'seed') {
      if (isOverSeed(x, y)) {
        e.preventDefault();
        startHold('canvas');
      }
    } else if (app.phase === 'hole') {
      if (isOverHole(x, y)) {
        e.preventDefault();
        openNewUniverseModal();
      }
    }
    return;
  }

  const u = activeUniverse();
  if (!u || !u.view) return;
  e.preventDefault();
  app.pointer.x = x;
  app.pointer.y = y;
  app.pointer.overCanvas = true;

  if (app.tool === 'create') {
    const w = screenToWorld(u, x, y);
    const sp = spawnPosition(u, w.x, w.y);
    app.spawnDrag = { sx: x, sy: y, wx: sp.x, wy: sp.y, curX: x, curY: y };
    app.panDrag = null;
    app.hoverBodyId = null;
    updateCursor();
    return;
  }

  const hit = bodyAtScreen(u, x, y);
  app.panDrag = {
    sx: x, sy: y,
    cx: u.view.cx, cy: u.view.cy,
    moved: false,
    hitId: hit ? hit.id : null,
  };
  updateCursor();
}

function onPointerMove(e) {
  const x = e.clientX;
  const y = e.clientY;
  app.pointer.x = x;
  app.pointer.y = y;
  app.pointer.overCanvas = e.target === canvas;

  if (app.mode === 'universe' && !app.modalOpen) {
    const u = activeUniverse();
    if (!u || !u.view) return;

    if (app.panDrag) {
      const drag = app.panDrag;
      const dx = x - drag.sx;
      const dy = y - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
      if (drag.moved) {
        u.view.cx = drag.cx - dx / u.view.zoom;
        u.view.cy = drag.cy - dy / u.view.zoom;
        app.hoverBodyId = null;
        updateCursor();
        return;
      }
    }

    if (app.spawnDrag) {
      app.spawnDrag.curX = x;
      app.spawnDrag.curY = y;
    }

    if (app.tool === 'select' && !app.panDrag) {
      const hover = app.pointer.overCanvas ? bodyAtScreen(u, x, y) : null;
      app.hoverBodyId = hover ? hover.id : null;
    } else if (!app.spawnDrag) {
      app.hoverBodyId = null;
    }
  } else if (app.mode === 'menu') {
    app.hoverBodyId = null;
  }
  updateCursor();
}

function onPointerUp(e) {
  stopHold('pointer');
  if (app.mode !== 'universe') return;
  const u = activeUniverse();
  if (!u || !u.view) return;

  if (app.spawnDrag) {
    const drag = app.spawnDrag;
    app.spawnDrag = null;
    const zoom = u.view.zoom;
    const dxWorld = (drag.curX - drag.sx) / zoom;
    const dyWorld = (drag.curY - drag.sy) / zoom;
    const moved = Math.hypot(drag.curX - drag.sx, drag.curY - drag.sy) > 6;
    const velocity = moved ? { vx: dxWorld / 0.9, vy: dyWorld / 0.9 } : null;
    const body = spawnUserBody(u, app.kind, drag.wx, drag.wy, velocity);
    if (body) {
      app.selId = body.id;
      u.selectedId = body.id;
      renderInspector();
    }
    updateCursor();
    return;
  }

  if (app.panDrag) {
    const drag = app.panDrag;
    app.panDrag = null;
    if (!drag.moved) {
      const hit = bodyAtScreen(u, e.clientX, e.clientY);
      app.selId = hit ? hit.id : null;
      u.selectedId = app.selId;
      renderInspector();
    }
    updateCursor();
  }
}

function onPointerCancel() {
  stopHold('pointer');
  app.spawnDrag = null;
  app.panDrag = null;
  app.hoverBodyId = null;
  updateCursor();
}

function onWheel(e) {
  if (app.modalOpen) return;
  const u = activeUniverse();
  if (app.mode !== 'universe' || !u || !u.view) return;
  e.preventDefault();
  const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  const factor = Math.exp(-clamp(delta, -320, 320) * 0.0016);
  zoomAt(u, e.clientX, e.clientY, factor);
  app.hoverBodyId = null;
}

function trapFocus(e) {
  const card = $('.modal-card', el.modalRoot);
  if (!card) return;
  const items = $$('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]', card)
    .filter(n => n.offsetParent !== null);
  if (!items.length) {
    e.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey) {
    if (active === first || !card.contains(active)) {
      e.preventDefault();
      last.focus();
    }
  } else if (active === last || !card.contains(active)) {
    e.preventDefault();
    first.focus();
  }
}

function onKeyDown(e) {
  if (e.key === 'Tab' && app.modalOpen) {
    trapFocus(e);
    return;
  }
  if (e.key === 'Escape') {
    if (app.modalOpen) {
      closeModal();
      return;
    }
    if (app.mode === 'universe') {
      if (app.spawnDrag || app.panDrag) {
        app.spawnDrag = null;
        app.panDrag = null;
        updateCursor();
        return;
      }
      if (app.tool === 'create') {
        setTool('select');
        return;
      }
      if (app.selId) {
        app.selId = null;
        const u = activeUniverse();
        if (u) u.selectedId = null;
        renderInspector();
        return;
      }
      return;
    }
    stopHold('all');
    return;
  }

  if (app.modalOpen) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  const target = e.target;
  const tag = target && target.tagName ? target.tagName : '';
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable);
  if (typing) return;

  if (app.mode === 'menu') {
    if (e.code === 'Space') {
      const isOtherControl = (tag === 'BUTTON' || tag === 'A') && target !== el.holdBtn;
      if (isOtherControl) return;
      if (app.phase === 'seed') {
        e.preventDefault();
        if (!e.repeat) startHold('key');
      } else if (app.phase === 'hole') {
        if (target === el.holdBtn) return;
        e.preventDefault();
        if (!e.repeat) openNewUniverseModal();
      }
    }
    return;
  }

  if (app.mode === 'universe') {
    const u = activeUniverse();
    if (!u) return;
    if (e.code === 'Space') {
      if (tag === 'BUTTON' || tag === 'A') return;
      e.preventDefault();
      if (e.repeat) return;
      u.timeScale = u.timeScale === 0 ? 1 : 0;
      saveLibrary();
      syncUniverseUI();
      return;
    }
    if (e.code === 'Delete' || e.code === 'Backspace') {
      if (app.selId) {
        e.preventDefault();
        deleteSelectedBody();
      }
      return;
    }
    if (e.code === 'KeyC') {
      e.preventDefault();
      setTool('create');
      return;
    }
    if (e.code === 'KeyZ') {
      e.preventDefault();
      setTool('select');
      return;
    }
    if (e.code === 'KeyP') {
      e.preventDefault();
      u.timeScale = u.timeScale === 0 ? 1 : 0;
      saveLibrary();
      syncUniverseUI();
    }
  }
}

function onKeyUp(e) {
  if (e.code === 'Space') stopHold('key');
}

function bindEvents() {
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => stopHold('all'));
  window.addEventListener('beforeunload', () => saveLibrary());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopHold('all');
      saveLibrary();
    }
  });

  canvas.addEventListener('pointerdown', onCanvasPointerDown);
  canvas.addEventListener('pointerenter', e => {
    app.pointer.x = e.clientX;
    app.pointer.y = e.clientY;
    app.pointer.overCanvas = true;
    updateCursor();
  });
  canvas.addEventListener('pointerleave', () => {
    app.pointer.overCanvas = false;
    app.hoverBodyId = null;
    updateCursor();
  });
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  el.holdBtn.addEventListener('pointerdown', e => {
    if (app.mode !== 'menu' || app.phase !== 'seed') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    startHold('button');
  });
  el.holdBtn.addEventListener('click', onHoldButtonClick);
  el.holdBtn.addEventListener('dragstart', e => e.preventDefault());

  el.backBtn.addEventListener('click', leaveUniverse);
  el.libraryBtnMenu.addEventListener('click', openLibraryModal);
  el.libraryBtnUni.addEventListener('click', openLibraryModal);

  el.resetUniBtn.addEventListener('click', () => {
    const u = activeUniverse();
    if (!u) return;
    if (!window.confirm('Сгенерировать вселенную заново? Все созданные объекты и текущая эволюция будут потеряны.')) return;
    regenerateUniverse(u);
    app.selId = null;
    app.spawnDrag = null;
    app.panDrag = null;
    addEvent(u, 'Вселенная перестроена заново: новое семя, новая пыль', 'cyan');
    syncUniverseUI();
  });

  el.speedButtons.addEventListener('click', e => {
    const btn = e.target.closest('button[data-speed]');
    if (!btn) return;
    const u = activeUniverse();
    if (!u) return;
    const speed = Number(btn.dataset.speed);
    u.timeScale = [0, 1, 4, 12, 30].includes(speed) ? speed : 1;
    saveLibrary();
    syncUniverseUI();
  });

  el.gravityRange.addEventListener('input', () => {
    const u = activeUniverse();
    if (!u) return;
    u.gravity = clamp(parseFloat(el.gravityRange.value) || 1, 0.4, 2.4);
    el.gravityVal.textContent = '×' + u.gravity.toFixed(1);
  });
  el.gravityRange.addEventListener('change', saveLibrary);

  el.autoBtn.addEventListener('click', () => {
    const u = activeUniverse();
    if (!u) return;
    u.dustEnabled = !u.dustEnabled;
    if (u.dustEnabled) u.formTimer = Math.max(u.formTimer, 4.4);
    saveLibrary();
    syncUniverseUI();
  });

  el.toolSelect.addEventListener('click', () => setTool('select'));
  el.toolCreate.addEventListener('click', () => setTool('create'));

  for (const btn of el.matterButtons) {
    btn.addEventListener('click', () => setMatter(btn.dataset.matter));
  }

  el.kindGrid.addEventListener('click', e => {
    const btn = e.target.closest('.kind-btn');
    if (!btn) return;
    selectKind(btn.dataset.kind);
    const activeBtn = el.kindGrid.querySelector(`.kind-btn[data-kind="${btn.dataset.kind}"]`);
    if (activeBtn) activeBtn.focus();
  });

  el.inspector.addEventListener('click', e => {
    if (e.target.closest('[data-delete-selected]')) deleteSelectedBody();
  });

  el.zoomIn.addEventListener('click', () => {
    const u = activeUniverse();
    if (u && u.view) zoomAt(u, W / 2 + u.view.ox, H / 2 + u.view.oy, 1.25);
  });
  el.zoomOut.addEventListener('click', () => {
    const u = activeUniverse();
    if (u && u.view) zoomAt(u, W / 2 + u.view.ox, H / 2 + u.view.oy, 0.8);
  });
  el.zoomFit.addEventListener('click', () => {
    const u = activeUniverse();
    if (u) fitView(u);
  });
}

// ────────────────────────────────────────────────────────────────
// Главный цикл
// ────────────────────────────────────────────────────────────────
function stepMenu(dt) {
  if (app.phase === 'seed' && app.holding && !app.modalOpen) {
    app.pressure = Math.min(1, app.pressure + dt / 3.1);
    if (app.pressure >= 1) collapseSeed();
    else updateSeedUI();
  }
  if (app.shake > 0) app.shake = Math.max(0, app.shake - dt * 0.85);
}

function loop(ts) {
  const now = ts / 1000;
  const dt = app._lastFrameAt ? clamp(now - app._lastFrameAt, 0.001, 0.085) : 0.016;
  app._lastFrameAt = now;

  if (app.mode === 'menu') {
    stepMenu(dt);
  } else {
    const u = activeUniverse();
    if (u) updateUniverseSim(u, dt);
  }

  renderFrame(now, dt);
  requestAnimationFrame(loop);
}

function init() {
  loadLibrary();
  resizeCanvas();
  bindEvents();
  updateLibraryCount();
  updateSeedUI(true);
  updateCursor();
  requestAnimationFrame(loop);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}


