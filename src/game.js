'use strict';

// НАЧАЛО — симулятор вселенных
// Основная логика: физика, рождение галактик, эволюция материи и интерфейс.

const TAU = Math.PI * 2;
const SOFT2 = 16;
const G_CORE = 200;
const HALO_FACTOR = 2.0;
const MAX_BODIES = 460;
const MAX_DUST = 260;
const HOLE_MAX_RADIUS = 26;
const WHITE_HOLE_LIFE = 65;
const STAR_LIFE_MULT = 5;
const HOLE_BLAST_RADIUS = 360;
// Чёрная дыра превращается в белую через 7 минут после появления,
// но только если её радиус к этому моменту стал в 11 раз больше изначального.
const WHITE_HOLE_AFTER = 7 * 60;
const WHITE_HOLE_GROW_RATIO = 11;

// Качество графики: реалистичные эффекты (свет от звезды, атмосфера, облака, параллакс)
// включаются только на десктопе (Windows EXE и настольные браузеры). На Android и мобильных
// устройствах остаётся облегчённая отрисовка, чтобы игра не лагала.
const REALISTIC_GFX = (() => {
try {
const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
if (/Android|iPhone|iPad|iPod|Mobile|Windows Phone|HarmonyOS/i.test(ua)) return false;
if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) return false;
return true;
} catch (err) {
return true;
}
})();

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
star: { label: 'Звезда', matter: 'ordinary', type: 'star', mass: 1.3, radius: 8.0, glow: 3.7, life: 440, c1: '#fff2d4', c2: '#ff8a45', catalog: true, desc: 'Горячее ядро, сливающее водород в гелий и излучающее свет.' },
planet: { label: 'Планета', matter: 'ordinary', type: 'planet', mass: 0.0009, radius: 5.4, glow: 1.8, life: 0, c1: '#b9e1ff', c2: '#4e86e6', catalog: true, desc: 'Крупное тело с атмосферой, отражающее свет соседних звёзд.' },
moon: { label: 'Спутник', matter: 'ordinary', type: 'planet', mass: 0.000003, radius: 3.25, glow: 1.25, life: 0, c1: '#e3e7ef', c2: '#7c8596', catalog: true, desc: 'Небольшое тело, обращающееся вокруг планеты.' },
dwarfPlanet: { label: 'Карликовая планета', matter: 'ordinary', type: 'planet', mass: 0.0002, radius: 3.35, glow: 1.35, life: 0, c1: '#eddabf', c2: '#9a7560', catalog: true, desc: 'Крупный ледяной или каменный мир, который не смог расчистить свою орбиту.' },
asteroid: { label: 'Астероид', matter: 'ordinary', type: 'small', mass: 0.0000000002, radius: 2.1, glow: 1.1, life: 0, c1: '#d4c7b3', c2: '#70644f', catalog: true, desc: 'Каменная или металлическая глыба — обломок древней планетезимали.' },
comet: { label: 'Комета', matter: 'ordinary', type: 'small', mass: 0.000000001, radius: 2.05, glow: 2.4, life: 0, c1: '#edfbff', c2: '#69d4ff', catalog: true, desc: 'Ледяной ком с хвостом, выходящим от ядра.' },
whiteDwarf: { label: 'Белый карлик', matter: 'ordinary', type: 'star', mass: 0.55, radius: 3.2, glow: 3.2, life: 775, c1: '#f8fcff', c2: '#8cc7ff', catalog: true, desc: 'Угасшее ядро звезды — очень плотное светящееся тело.' },
neutronStar: { label: 'Нейтронная звезда', matter: 'ordinary', type: 'star', mass: 1.45, radius: 2.2, glow: 5.0, life: 0, c1: '#eafdff', c2: '#76a9ff', catalog: true, desc: 'Сверхплотный остаток сверхновой: масса Солнца в объёме города.' },
pulsar: { label: 'Пульсар', matter: 'ordinary', type: 'star', mass: 1.4, radius: 2.3, glow: 5.0, life: 0, c1: '#d9f9ff', c2: '#6c8dff', catalog: true, desc: 'Быстро вращающаяся нейтронная звезда с узкими лучами.' },
blackHole: { label: 'Чёрная дыра', matter: 'ordinary', type: 'hole', mass: 12, radius: 10.5, glow: 2.6, life: 0, c1: '#ffd18f', c2: '#ff6b32', catalog: true, desc: 'Область искривлённого пространства, из которой не может выйти даже свет. Поглощая вещество, растёт до предела — а затем взрывается белой дырой.' },
whiteHole: { label: 'Белая дыра', matter: 'ordinary', type: 'hole', mass: 6, radius: 8.6, glow: 5.2, life: WHITE_HOLE_LIFE, c1: '#ffffff', c2: '#4fb4ff', catalog: false, desc: 'Временный выход из горизонта с голубым аккреционным диском: отталкивает и разбрасывает вещество и планеты, пока не рассеется.' },
quasar: { label: 'Квазар', matter: 'ordinary', type: 'hole', mass: 85, radius: 9.0, glow: 3.4, life: 1050, c1: '#fff6dd', c2: '#ff9a4f', catalog: true, desc: 'Активное ядро далёкой галактики с ярким диском и узкими струями.' },
nebula: { label: 'Туманность', matter: 'ordinary', type: 'cloud', mass: 22, radius: 26, glow: 2.0, life: 0, c1: '#e3a1ff', c2: '#5968ff', catalog: true, desc: 'Рассеянный газ и пыль, из которого рождаются звёзды.' },
cluster: { label: 'Шаровое скопление', matter: 'ordinary', type: 'cloud', mass: 240, radius: 13.5, glow: 2.2, life: 0, c1: '#ffe5b0', c2: '#ffac62', catalog: true, desc: 'Плотное скопление древних звёзд на общей орбите.' },
darkProtostar: { label: 'Тёмный протосгусток', matter: 'dark', type: 'star', mass: 0.65, radius: 8.8, glow: 3.3, life: 12, c1: '#e0d5ff', c2: '#6f58d9', catalog: true, desc: 'Протозвезда из тёмной материи без светового ядра.' },
darkStar: { label: 'Тёмная звезда', matter: 'dark', type: 'star', mass: 1.65, radius: 8.2, glow: 4.2, life: 700, c1: '#d8ceff', c2: '#4b349e', catalog: true, desc: 'Звезда, светящаяся лишь слабым фиолетовым свечением.' },
darkCluster: { label: 'Сгусток тёмной материи', matter: 'dark', type: 'cloud', mass: 75, radius: 15.5, glow: 2.1, life: 0, c1: '#b3a0ff', c2: '#2f236e', catalog: true, desc: 'Плотное облако невидимой материи, удерживаемое гравитацией.' },
darkHalo: { label: 'Тёмное гало', matter: 'dark', type: 'cloud', mass: 900, radius: 32, glow: 2.8, life: 0, c1: '#9b8bff', c2: '#1f1554', catalog: true, desc: 'Невидимое облако, удерживающее галактику на орбите.' },
antimatterProtostar: { label: 'Антипротозвезда', matter: 'antimatter', type: 'star', mass: 0.6, radius: 8.2, glow: 3.3, life: 9, c1: '#f5ffff', c2: '#ff6be2', catalog: true, desc: 'Нестабильный антигазовый сгусток перед разрядом.' },
antimatterStar: { label: 'Антизвезда', matter: 'antimatter', type: 'star', mass: 1.55, radius: 8.3, glow: 4.4, life: 170, c1: '#fbffff', c2: '#ff62dd', catalog: true, desc: 'Звезда из антиматерии. При столкновении с материей — аннигиляция.' },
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

// Живность планет: растения и животные, которых можно поселить на планету
// и наблюдать за тем, как они растут или вымирают в зависимости от условий.
const PLANET_SPECIES = [
{ id: 'lichen', label: 'Лишайник', c: '#8fe37a', cap: 16, threshold: 0.1, size: 0.7, desc: 'Зелёный ковёр у поверхности: выживает даже в суровом климате.' },
{ id: 'insect', label: 'Насекомое', c: '#ffd36e', cap: 22, threshold: 0.24, size: 0.8, desc: 'Мелкие быстрые рои — им нужно немного тепла и света.' },
{ id: 'reptile', label: 'Рептилия', c: '#58e0a0', cap: 12, threshold: 0.38, size: 1.0, desc: 'Чешуйчатые обитатели тёплых планет, греющиеся у звёзд.' },
{ id: 'bird', label: 'Птица', c: '#8fd8ff', cap: 10, threshold: 0.5, size: 1.05, desc: 'Парит над планетой в лучах ближайших звёзд.' },
{ id: 'mammal', label: 'Млекопитающее', c: '#f3b5ff', cap: 8, threshold: 0.62, size: 1.2, desc: 'Тёплый пушистый зверь — вершина местной живой природы.' },
];

function speciesFor(id) {
for (const sp of PLANET_SPECIES) if (sp.id === id) return sp;
return null;
}

// Тканевые узоры для материи: тела рисуются не однотонными кругами, а «тканью».
const clothPatternCache = new Map();
function clothPattern(c1, c2, seed = 1) {
const key = c1 + '|' + c2 + '|' + (seed % 5);
const cached = clothPatternCache.get(key);
if (cached) return cached;
const cv = document.createElement('canvas');
cv.width = 48;
cv.height = 48;
const c = cv.getContext('2d');
const rng = mulberry32(hashStr(key) >>> 0);
c.fillStyle = c2;
c.fillRect(0, 0, 48, 48);
for (let y = 0; y < 48; y += 4) {
c.fillStyle = hexToRgba(c1, 0.1 + 0.14 * (((y / 4) | 0) % 2));
c.fillRect(0, y, 48, 1.9);
}
for (let x = 0; x < 48; x += 8) {
c.fillStyle = hexToRgba(c1, 0.06);
c.fillRect(x, 0, 1.4, 48);
}
c.strokeStyle = hexToRgba(c1, 0.16);
c.lineWidth = 0.8;
for (let i = -48; i < 96; i += 8) {
c.beginPath();
c.moveTo(i, 0);
c.lineTo(i + 24, 48);
c.stroke();
}
for (let i = 0; i < 34; i++) {
c.fillStyle = rng() < 0.5 ? hexToRgba(c1, 0.1) : 'rgba(0,0,0,0.14)';
c.fillRect(Math.floor(rng() * 48), Math.floor(rng() * 48), 1.5, 1.5);
}
const pat = ctx.createPattern(cv, 'repeat');
clothPatternCache.set(key, pat);
return pat;
}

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
tool: 'select', // select | create | move | life
matter: 'ordinary',
kind: 'star',
species: PLANET_SPECIES[0].id,
ghostKind: 'star',
spawnDrag: null,
moveDrag: null,
lifeDrag: null,
orbitDrag: null,
view2: null,
library: [],
modalOpen: false,
planetGame: null,
rocketGame: null,
homeCutscene: null,
apartmentOpen: false,
aptGame: null,
aptMsg: null,
planetKeys: null,
_lastFocus: null,
_lastPct: -1,
_lastPhase: '',
_lastFrameAt: 0,
_lastUiSyncAt: 0,
};

const STORAGE_KEY = 'gigatool-black-hole-universes-v1';
const APP_VERSION = '2.3.1';
const APP_REPO = 'shokovri-hue/black-hole-universes';
const SALARY_AMOUNT = 100;
const SALARY_COOLDOWN = 20000;
const RENT_PERIOD_MS = 5 * 60 * 1000;
const RENT_COST = 1;
const RENT_MAX = 99;
const IS_ANDROID = /Android/i.test(navigator.userAgent) || !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
const TOUCH_CONTROL = IS_ANDROID;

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
rocketBtnMenu: $('#rocketBtnMenu'),
menuCrystalCount: $('#menuCrystalCount'),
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
toolOrbit: $('#toolOrbit'),
toolCreate: $('#toolCreate'),
toolMove: $('#toolMove'),
toolLife: $('#toolLife'),
matterButtons: $$('.matter-btn'),
matterNote: $('#matterNote'),
matterDesc: $('#matterDesc'),
  kindCount: $('#kindCount'),
  kindGrid: $('#kindGrid'),
  speciesRow: $('#speciesRow'),
  paletteTip: $('.palette-tip'),
zoomOut: $('#zoomOut'),
zoomIn: $('#zoomIn'),
zoomFit: $('#zoomFit'),
zoomVal: $('#zoomVal'),
inspector: $('#inspector'),
eventFeed: $('#eventFeed'),
modalRoot: $('#modalRoot'),
warp: $('#warp'),
planetUI: $('#planetUI'),
planetHudType: $('#planetHudType'),
planetHudName: $('#planetHudName'),
planetHudSpecies: $('#planetHudSpecies'),
planetScore: $('#planetScore'),
planetMoney: $('#planetMoney'),
planetWood: $('#planetWood'),
planetSaplings: $('#planetSaplings'),
planetToolNone: $('#planetToolNone'),
planetToolTree: $('#planetToolTree'),
planetPhoneBtn: $('#planetPhoneBtn'),
planetPhone: $('#planetPhone'),
phoneClock: $('#phoneClock'),
phoneName: $('#phoneName'),
phoneKind: $('#phoneKind'),
phoneStats: $('#phoneStats'),
liftOffBtn: $('#liftOffBtn'),
planetDist: $('#planetDist'),
planetGfxMode: $('#planetGfxMode'),
planetHint: $('#planetHint'),
exitPlanetBtn: $('#exitPlanetBtn'),
rocketUI: $('#rocketUI'),
rocketHudTitle: $('#rocketHudTitle'),
rocketHudInfo: $('#rocketHudInfo'),
rocketFuel: $('#rocketFuel'),
rocketShield: $('#rocketShield'),
rocketSpeed: $('#rocketSpeed'),
rocketHint: $('#rocketHint'),
exitRocketBtn: $('#exitRocketBtn'),
homeBtn: $('#homeBtn'),
planetAction: $('#planetAction'),
homeCut: $('#homeCut'),
homeCutCanvas: $('#homeCutCanvas'),
homeCutCaption: $('#homeCutCaption'),
apartment: $('#apartment'),
aptTitle: $('#aptTitle'),
aptText: $('#aptText'),
aptCrystals: $('#aptCrystals'),
aptMoney: $('#aptMoney'),
aptFood: $('#aptFood'),
aptRent: $('#aptRent'),
aptWood: $('#aptWood'),
aptExitBtn: $('#aptExitBtn'),
aptPayRentBtn: $('#aptPayRentBtn'),
aptScene: $('.apartment-scene'),
aptPlayer: $('#aptPlayer'),
aptPrompt: $('#aptPrompt'),
networkBtnMenu: $('#networkBtnMenu'),
networkState: $('#networkState'),
updatesBtnMenu: $('#updatesBtnMenu'),
appVersionBadge: $('#appVersionBadge'),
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
const mains = Array.isArray(u.galaxies) ? u.galaxies.filter(Boolean) : [];
for (const g of mains) {
const c = u.bodies.find(b => b.id === g.coreId);
if (c) return c;
}
return u.bodies.find(b => b.core && b.fixed) || u.bodies.find(b => b.core) || null;
}

function allCores(u) {
if (!u || !Array.isArray(u.bodies)) return [];
const list = [];
for (const b of u.bodies) {
if (b.core && !b.dead && b.kind !== 'whiteHole') list.push(b);
}
return list;
}

function nearestCore(u, x, y) {
let best = null;
let bestD = Infinity;
for (const b of u.bodies) {
if (b.dead || !b.core) continue;
const d = Math.hypot(b.x - x, b.y - y);
if (d < bestD) { bestD = d; best = b; }
}
return best;
}

function galaxyOf(u, id) {
if (!u || !Array.isArray(u.galaxies)) return null;
for (let i = 0; i < u.galaxies.length; i++) {
if (u.galaxies[i] && u.galaxies[i].id === id) return u.galaxies[i];
}
return null;
}

function orbitCenter(u, b) {
if (b && b.orbitGalaxy) {
const g = galaxyOf(u, b.orbitGalaxy);
const c = g ? u.bodies.find(x => x.id === g.coreId) : null;
if (c) return c;
}
return getCore(u);
}

function normalOrbitGalaxy(u) {
const core = getCore(u);
if (!core) return u && u.galaxyId ? u.galaxyId : null;
const g = u.galaxies && u.galaxies.find(x => x.coreId === core.id);
return g ? g.id : null;
}

// Ближайшее к точке массивное ядро (ядро галактики или её спутника), если точка рядом с ним.
function hostCoreAt(u, x, y) {
let best = null;
let bestD = Infinity;
for (const b of u.bodies) {
if (b.dead || !(b.core || b.secondaryCore) || b.kind === 'whiteHole') continue;
const d = Math.hypot(x - b.x, y - b.y);
const reach = b.radius * (b.core ? 2.4 : 2.9);
if (d < reach && d < bestD) {
bestD = d;
best = b;
}
}
return best;
}

function galaxyCores(u) {
const out = [];
for (const g of (u.galaxies || [])) {
if (!g) continue;
const b = u.bodies.find(x => x.id === g.coreId);
if (b) out.push({ g, b });
}
return out;
}

// Галактика, к которой тело ближе всего (по расстоянию до её ядра).
function galaxyOfBody(u, b) {
if (!b || !u) return null;
if (b.orbitGalaxy) {
const g = galaxyOf(u, b.orbitGalaxy);
if (g) return g;
}
let near = null;
let nd = Infinity;
for (const g of (u.galaxies || [])) {
if (!g) continue;
const d = Math.hypot(b.x - g.x, b.y - g.y);
if (d < nd) { nd = d; near = g; }
}
return near;
}

// Галактика, в пределах которой находится точка (или ближайшая к ней).
function galaxyOfPoint(u, x, y) {
let best = null;
let bestD = Infinity;
for (const g of (u.galaxies || [])) {
if (!g) continue;
const d = Math.hypot(x - g.x, y - g.y);
if (d < g.extent * 0.9 && d < bestD) {
bestD = d;
best = g;
}
}
return best || galaxyOfBody(u, { x, y });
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
function serializeGalaxy(g) {
const out = {};
for (const k of Object.keys(g)) {
if (k === 'dead' || k[0] === '_') continue;
out[k] = g[k];
}
return out;
}

function serializeUniverse(u) {
return {
v: 2,
id: u.id,
name: u.name,
isHome: !!u.isHome,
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
galaxyId: u.galaxyId,
galaxies: (u.galaxies || []).map(serializeGalaxy),
bodies: u.bodies.map(b => {
const out = {};
for (const k of Object.keys(b)) {
if (k === 'dead' || k[0] === '_') continue;
out[k] = b[k];
}
return out;
}),
dusts: u.dusts.map(d => ({ x: d.x, y: d.y, vx: d.vx, vy: d.vy, age: d.age, phase: d.phase, g: d.g })),
};
}

function validateGalaxy(raw) {
if (!raw || typeof raw !== 'object') return null;
if (!GALAXIES[raw.type]) return null;
if (![raw.id, raw.coreId].every(s => typeof s === 'string' && s)) return null;
if (![raw.x, raw.y, raw.vx, raw.vy, raw.radius, raw.coreMass, raw.extent].every(isFiniteNum)) return null;
const p = GALAXIES[raw.type];
return {
id: raw.id,
type: raw.type,
seed: isFiniteNum(raw.seed) ? (raw.seed >>> 0) : 1,
coreId: raw.coreId,
x: raw.x, y: raw.y, vx: raw.vx, vy: raw.vy,
radius: Math.max(40, raw.radius),
coreMass: Math.max(20, raw.coreMass),
coreRadius: Math.max(6, raw.coreRadius || p.coreRadius),
coreBaseRadius: isFiniteNum(raw.coreBaseRadius) ? Math.max(6, raw.coreBaseRadius) : Math.max(6, raw.coreRadius || p.coreRadius),
haloMass: isFiniteNum(raw.haloMass) ? Math.max(0, raw.haloMass) : p.coreMass * HALO_FACTOR,
extent: Math.max(40, raw.extent),
label: typeof raw.label === 'string' && raw.label ? raw.label : p.label,
formedCount: isFiniteNum(raw.formedCount) ? raw.formedCount : 0,
formTimer: isFiniteNum(raw.formTimer) ? raw.formTimer : 2.2,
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
pinned: !!raw.pinned,
pinX: isFiniteNum(raw.pinX) ? raw.pinX : 0,
pinY: isFiniteNum(raw.pinY) ? raw.pinY : 0,
pinGalaxy: typeof raw.pinGalaxy === 'string' ? raw.pinGalaxy : null,
habitable: !!raw.habitable,
trees: Array.isArray(raw.trees) ? raw.trees.filter(isFiniteNum).map(t => clamp(Math.round(t), -4000, 4000)) : [],
};
if (cfg.type === 'planet' && raw.matter === 'ordinary') body.habitable = true;
if (Array.isArray(raw.lifeList)) {
body.lifeList = raw.lifeList
.filter(sp => sp && speciesFor(sp.id))
.map(sp => ({ id: sp.id, pop: clamp(isFiniteNum(sp.pop) ? sp.pop : 1, 0, 60) }));
}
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
isHome: raw.isHome === true,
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
galaxies: [],
galaxyId: null,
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

const savedGalaxies = Array.isArray(raw.galaxies) ? raw.galaxies.map(validateGalaxy).filter(Boolean) : [];
const coreIds = new Set(u.bodies.filter(b => b.core).map(b => b.id));
const validGalaxies = savedGalaxies.filter(g => coreIds.has(g.coreId));
if (validGalaxies.length) {
u.galaxies = validGalaxies;
u.galaxyId = validGalaxies.some(g => g.id === raw.galaxyId) ? raw.galaxyId : validGalaxies[0].id;
}

if (!u.bodies.length || !u.bodies.some(b => b.core)) {
u.rng = mulberry32(u.seed >>> 0);
buildGalaxy(u);
} else if (!u.galaxies.length) {
// Старые сохранения (v1) — одна галактика из существующего ядра.
const core = getCore(u);
if (core) {
u.galaxies = [{
id: 'g-' + u.id,
type: u.type,
seed: u.seed,
coreId: core.id,
x: core.x, y: core.y, vx: 0, vy: 0,
radius: p.radius,
coreMass: p.coreMass,
coreRadius: p.coreRadius,
coreBaseRadius: p.coreRadius,
haloMass: p.coreMass * HALO_FACTOR,
extent: p.extent || p.radius,
label: p.label,
formedCount: u.formedCount,
formTimer: u.formTimer,
}];
u.galaxyId = u.galaxies[0].id;
}
}

u._extra = u.galaxies.slice(1);
u.visual = makeVisualGalaxy(u);
syncGalaxyPointers(u);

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

// Полная масса ядра галактики вместе с её невидимым тёмным гало.
function galaxyMass(g) {
if (!g) return 0;
return (g.coreMass || 0) + (g.haloMass || 0);
}

// Круговая скорость вокруг центра галактики g в точке, смещённой на локальные координаты (lx, ly).
function orbitVelocityInGalaxy(u, g, lx, ly) {
return orbitVelocityAround(u, lx, ly, 0, 0, galaxyMass(g));
}

// Скорость переноса галактики: её собственное движение вокруг главной галактики
// плюс (если она на орбите) вращение вокруг общего центра.
function galaxyDrift(u, g) {
return { vx: g.vx || 0, vy: g.vy || 0 };
}

function baseVelocity(u, pos, p, g) {
const gr = g || u.galaxies && u.galaxies[0] || { x: 0, y: 0, vx: 0, vy: 0, coreMass: p.coreMass, haloMass: (u.haloMass != null ? u.haloMass : p.coreMass * HALO_FACTOR) };
const drift = { vx: gr.vx || 0, vy: gr.vy || 0 };
const sec = p.secondary;
if (pos.secondary && sec) {
const lv = orbitVelocityAround(u, pos.x, pos.y, sec.x, sec.y, sec.mass);
return { vx: drift.vx + lv.vx, vy: drift.vy + lv.vy };
}
const v = orbitVelocityInGalaxy(u, gr, pos.x, pos.y);
return { vx: drift.vx + v.vx * 0.96, vy: drift.vy + v.vy * 0.96 };
}

function secondaryVelocity(u, p, rng) {
const sec = p.secondary;
if (!sec) return { vx: 0, vy: 0 };
const v = orbitVelocityAround(u, sec.x, sec.y, 0, 0, (p.coreMass + (p.haloMass || 0)));
return { vx: v.vx * 0.99, vy: v.vy * 0.99 };
}

function makeVisualGalaxy(u) {
const gal = (u.galaxies && u.galaxies.length) ? u.galaxies : [{ type: u.type, seed: u.seed, radius: GALAXIES[u.type].radius }];
const all = [];
for (const g of gal) {
const p = GALAXIES[g.type] || GALAXIES.spiral;
const rng = mulberry32(((g.seed ^ 0x51f15e) >>> 0) || 1);
const blobs = [];
const count = g.type === 'dwarf' ? 20 : 38;
for (let i = 0; i < count; i++) {
const pos = sampleGalaxyPos(g.type, p, rng);
const size = p.radius * (0.075 + rng() * 0.12) * (g.radius ? g.radius / p.radius : 1);
blobs.push({
x: pos.x,
y: pos.y,
size,
color: rng() < 0.45 ? p.color1 : p.color2,
alpha: 0.02 + rng() * 0.036,
secondary: !!pos.secondary,
});
}
all.push({ x: g.x || 0, y: g.y || 0, blobs });
}
return { galaxies: all };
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

function buildGalaxy(u, opts = {}) {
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
u.galaxies = [];
u.simTime = 0;
u.formedCount = 0;
u.formTimer = 2.2;
u.timeScale = 1;
u.dustEnabled = true;
u.selectedId = null;
u._lastSave = 0;

const coreId = 'core-' + u.id;
const g0 = {
id: 'g-' + u.id,
type,
seed: (u.seed || 1) >>> 0,
coreId,
x: 0, y: 0, vx: 0, vy: 0,
radius: p.radius,
coreMass: p.coreMass,
coreRadius: p.coreRadius,
coreBaseRadius: p.coreRadius,
haloMass: p.coreMass * HALO_FACTOR,
extent: p.extent || p.radius,
label: p.label,
formedCount: 0,
formTimer: 2.2,
};
u.galaxies.push(g0);
u.galaxyId = g0.id;
u.visual = makeVisualGalaxy(u);

u.bodies.push({
id: coreId,
kind: 'blackHole',
matter: 'ordinary',
x: 0, y: 0, vx: 0, vy: 0,
mass: p.coreMass,
radius: p.coreRadius,
bornAt: 0,
birthRadius: p.coreRadius,
age: 0, life: 0,
phase: rng() * TAU,
alpha: 1,
core: true,
fixed: true,
});

const matter = u.dominantMatter;
const giantChance = type === 'starburst' ? 0.13 : 0.065;
const starPositions = relaxStars(starPositionsFor(u, type, p, rng), type, p);
const primaryStars = [];
const sec = p.secondary;
for (let i = 0; i < p.starCount; i++) {
const pos = starPositions[i] || sampleBodyPos(u, type, p, rng);
if (pos.secondary && !sec) pos.secondary = false;
const vel = baseVelocity(u, pos, p, g0);
const giant = rng() < giantChance;
let mass = giant ? 4.4 + rng() * 1.6 : 0.72 + rng() * 1.65;
if (matter !== 'ordinary') mass *= 0.86;
const kind = starKindFor(matter);
const cfg = KINDS[kind];
const radius = giant ? 10 + rng() * 1.8 : cfg.radius * (0.86 + rng() * 0.22);
const life = (kind === 'star'
? (giant ? 84 + rng() * 34 : 100 + rng() * 52)
: (kind === 'darkStar' ? 130 + rng() * 64 : 27 + rng() * 14)) * STAR_LIFE_MULT;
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
orbitGalaxy: g0.id,
giant: giant || undefined,
secondary: pos.secondary || undefined,
palette: kind === 'star' ? (giant ? 0 : (rng() < 0.4 ? 1 : (rng() < 0.28 ? 2 : 0))) : undefined,
};
u.bodies.push(b);
if (!pos.secondary) primaryStars.push(b);
}

if (sec) {
const sv = secondaryVelocity(u, p, rng);
u.bodies.push({
id: newBodyId(),
kind: 'blackHole',
matter: 'ordinary',
x: sec.x, y: sec.y,
vx: sv.vx, vy: sv.vy,
mass: sec.mass,
radius: sec.coreRadius,
bornAt: u.simTime || 0,
birthRadius: sec.coreRadius,
compact: true,
age: 0, life: 0,
phase: rng() * TAU,
alpha: 1,
core: false,
fixed: false,
secondaryCore: true,
orbitGalaxy: g0.id,
});
}

if (p.protoCount) {
const pk = protoKindFor(matter);
const cfg = KINDS[pk];
for (let i = 0; i < p.protoCount; i++) {
const pos = sampleBodyPos(u, type, p, rng);
const vel = baseVelocity(u, pos, p, g0);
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
orbitGalaxy: g0.id,
});
}
}

// Планетные системы вокруг нескольких звёзд: 3–5 планет на кольцевых орбитах.
// Самая дальняя планета системы с вероятностью 30% может оказаться выброшенной
// за пределы галактики (всего 1–2 дальние планеты на галактику).
if (matter === 'ordinary' && primaryStars.length) {
const candidates = primaryStars.filter(b => b.mass < 5.5);
const systems = Math.min(4, candidates.length);
for (let s = 0; s < systems; s++) {
const idx = Math.floor(rng() * candidates.length);
const star = candidates.splice(idx, 1)[0];
buildPlanetSystem(u, g0, star, rng);
}
}

const clouds = Math.max(3, Math.round(p.dustClouds * u.dustAmount));
const perCloud = Math.max(5, Math.round(p.cloudDust));
for (let c = 0; c < clouds; c++) {
const center = sampleBodyPos(u, type, p, rng);
if (center.secondary && !p.secondary) center.secondary = false;
const cv = baseVelocity(u, center, p, g0);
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
g: g0.id,
});
}
}

// Пылевые облака вдоль спиральных рукавов.
if (type === 'spiral' || type === 'barred' || type === 'starburst' || type === 'interacting') {
const armClouds = type === 'starburst' ? 12 : 10;
for (let c = 0; c < armClouds; c++) {
const pos = sampleArmDust(u, type, p, rng);
if (!pos) continue;
const cv = baseVelocity(u, pos, p, g0);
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
g: g0.id,
});
}
}
}

// Небольшой запас свободной пыли в диске.
const loose = Math.min(22, Math.round(12 * u.dustAmount));
for (let i = 0; i < loose; i++) {
if (u.dusts.length >= MAX_DUST) break;
const pos = sampleBodyPos(u, type, p, rng);
const v = baseVelocity(u, pos, p, g0);
u.dusts.push({
x: pos.x, y: pos.y,
vx: v.vx + gauss(rng) * 2.2,
vy: v.vy + gauss(rng) * 2.2,
age: rng() * 5,
phase: rng() * TAU,
g: g0.id,
});
}

u.selectedId = null;
}

// Планетные системы: звезда получает набор кольцевых орбит (как в Солнечной системе).
// Ближние и средние планеты крутятся вокруг звезды, а самая дальняя с вероятностью 30%
// может быть выброшена за пределы галактики и улететь по прямой в межгалактическое пространство.
const PLANET_ORBIT_SLOTS = [26, 42, 62, 86, 114];
const FAR_PLANET_ESCAPE_CHANCE = 0.3;
// Вероятность, что планета системы рождается с готовой жизнью.
const LIFE_SPAWN_CHANCE = 0.42;

// Учитывает уже выброшенные планеты: в галактике не больше трёх «выброшенных»
// дальних планет, иначе галактика теряла бы слишком много систем.
function ejectedInGalaxy(u, gx) {
let n = 0;
for (const b of u.bodies) if (b.ejected && b.orbitGalaxy === gx) n++;
return n;
}

function buildPlanetSystem(u, g, star, rng) {
const gx = g.x || 0, gy = g.y || 0;
const gvx = g.vx || 0, gvy = g.vy || 0;
const planetCount = 3 + Math.floor(rng() * 3);
const basePhase = rng() * TAU;
const dir = rng() < 0.5 ? 1 : -1;
// Солнечная система с пригодной для жизни планетой: в каждой третьей системе
// вокруг своего солнца появляется планета, где живность чувствует себя как дома.
const habitableWorld = u.galaxies && u.galaxies[0] && u.galaxies[0].id === g.id
? ((u._systemSeq = (u._systemSeq || 0) + 1) % 3 === 1)
: false;
let farthest = null;
let farthestR = 0;
for (let j = 0; j < planetCount; j++) {
const r = star.radius + PLANET_ORBIT_SLOTS[Math.min(PLANET_ORBIT_SLOTS.length - 1, j)] + rng() * 6;
const ang = basePhase + j * 1.7 + rng() * 0.9;
const ux = Math.cos(ang), uy = Math.sin(ang);
const px = star.x + ux * r;
const py = star.y + uy * r;
const omega = Math.sqrt(G_CORE * u.gravity * Math.max(0.05, star.mass) / (r * r * r)) * dir;
const b = {
id: newBodyId(),
kind: (j === 0 && rng() < 0.25) ? 'dwarfPlanet' : 'planet',
matter: 'ordinary',
x: px, y: py,
vx: star.vx - uy * r * omega,
vy: star.vy + ux * r * omega,
mass: 0.00035 + rng() * 0.00125,
radius: 2.5 + rng() * 2.6,
age: rng() * 1.2,
life: 0,
phase: rng() * TAU,
alpha: 1,
core: false,
fixed: false,
pinned: false,
orbitGalaxy: g.id,
palette: Math.floor(rng() * 6),
aroundStar: star.id,
orbitR: r,
orbitPhase: ang,
orbitDir: dir,
};
u.bodies.push(b);
if (r > farthestR) { farthestR = r; farthest = b; }
// Планеты вокруг своей звезды: через прогревание обе планеты становятся пригодными для жизни.
b.habitable = true;
// Некоторые планеты рождаются с живыми существами — обитатели появляются сами.
if (b.kind === 'planet' && (rng() < LIFE_SPAWN_CHANCE || habitableWorld) && j < 2) {
if (habitableWorld && j === 0) {
// Пригодная для жизни планета: поселяем все виды, порог каждого снижен.
b.lifeList = PLANET_SPECIES.map(sp => ({ id: sp.id, pop: 4 + rng() * (sp.cap - 4) }));
b.autoLife = true;
continue;
}
const hab = planetHabitability(u, b);
const suitable = PLANET_SPECIES.filter(sp => hab >= sp.threshold);
const pool = suitable.length ? suitable : [PLANET_SPECIES[0]];
const want = Math.min(pool.length, 1 + Math.floor(rng() * 2));
const life = [];
const chosen = new Set();
for (let k = 0; k < want; k++) {
const sp = pool[Math.floor(rng() * pool.length)];
if (chosen.has(sp.id)) continue;
chosen.add(sp.id);
life.push({ id: sp.id, pop: 3 + rng() * 5 });
}
if (life.length) {
b.lifeList = life;
b.autoLife = true;
}
}
}
if (!farthest) return;
// Самая дальняя планета с вероятностью 30% выбрасывается из системы и галактики
// (но не больше трёх выброшенных планет на галактику).
if (rng() < FAR_PLANET_ESCAPE_CHANCE && ejectedInGalaxy(u, g.id) < 3) {
const dx = farthest.x - gx, dy = farthest.y - gy;
const d2 = dx * dx + dy * dy;
const d = Math.sqrt(d2);
if (d > 70) {
const circ = Math.sqrt(G_CORE * u.gravity * galaxyMass(g) * d2 / Math.pow(d2 + SOFT2, 1.5));
const vEsc = circ * 1.45;
const ang = Math.atan2(dy, dx) + (rng() - 0.5) * 0.6;
farthest.vx = gvx + Math.cos(ang) * vEsc;
farthest.vy = gvy + Math.sin(ang) * vEsc;
delete farthest.aroundStar;
delete farthest.orbitR;
delete farthest.orbitPhase;
delete farthest.orbitDir;
farthest.ejected = true;
}
}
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
galaxies: [],
galaxyId: null,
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

const extraCount = clamp(Math.round(config.galaxyCount || 1) - 1, 0, 2);
const willHave = 1 + extraCount;
const wantedSize = config.galaxySize || 'm';
for (let i = 0; i < extraCount; i++) {
spawnExtraGalaxy(u, { auto: false, sizeKind: wantedSize, companion: willHave > 2 });
}
if (extraCount > 0) {
setupExtraOrbits(u);
}
return u;
}

// ────────────────────────────────────────────────────────────────
// Дополнительные галактики внутри одной вселенной
// ────────────────────────────────────────────────────────────────
const GALAXY_TYPE_KEYS = Object.keys(GALAXIES);

function pickGalaxyType(u, rng) {
const used = new Set((u.galaxies || []).map(g => g.type));
const pool = GALAXY_TYPE_KEYS.filter(t => !used.has(t) && t !== 'dwarf');
const list = pool.length ? pool : GALAXY_TYPE_KEYS.filter(t => t !== 'dwarf');
return list[Math.floor(rng() * list.length)] || 'spiral';
}

function spawnExtraGalaxy(u, opts = {}) {
if (!u || !Array.isArray(u.galaxies)) return null;
const rng = u.rng || mulberry32((u.seed || 1) >>> 0);
const sizeKind = opts.sizeKind || 'm';
let type = opts.type;
if (!type) {
if (opts.auto) {
const partner = u.galaxies.some(g => g.type === 'interacting') || (u.profile && u.profile.secondary);
type = partner ? 'interacting' : pickGalaxyType(u, rng);
} else {
type = u.type;
}
}
if (!GALAXIES[type]) type = 'spiral';
const base = GALAXIES[type];
const SIZES = { s: 0.55, m: 0.78, l: 1.0 };
const scale = SIZES[sizeKind] || 0.78;
const p = Object.assign({}, base);
p.radius = base.radius * scale;
p.extent = (base.extent || base.radius) * scale;
p.coreRadius = base.coreRadius * Math.max(0.72, scale);
p.coreMass = base.coreMass * (0.45 + 0.55 * scale);
p.starCount = Math.max(26, Math.round(base.starCount * (0.4 + 0.6 * scale)));
p.dustClouds = Math.max(3, Math.round(base.dustClouds * (0.5 + 0.5 * scale)));
if (p.secondary) {
p.secondary = {
x: base.secondary.x * scale,
y: base.secondary.y * scale,
radius: base.secondary.radius * scale,
mass: base.secondary.mass * scale,
coreRadius: Math.max(6, base.secondary.coreRadius * Math.max(0.75, scale)),
};
}
const n = u.galaxies.length;
const id = 'g' + n + '-' + Math.random().toString(36).slice(2, 6);
const coreId = 'core-' + u.id + '-' + n;
const base0 = u.galaxies[0];
const prev = u.galaxies[u.galaxies.length - 1];
let ang = rng() * TAU;
if (prev && prev !== base0) {
ang = Math.atan2(prev.y - base0.y, prev.x - base0.x) + Math.PI * (0.55 + rng() * 0.4);
}
const orbitR = (n === 2 ? 620 : 980) + rng() * 220;
const orbitSpeed = Math.sqrt(G_CORE * u.gravity * ((base0.coreMass || 0) + (base0.haloMass || 0)) / orbitR) * 0.98;
const x = base0.x + Math.cos(ang) * orbitR;
const y = base0.y + Math.sin(ang) * orbitR;
const vx = (base0.vx || 0) - Math.sin(ang) * orbitSpeed;
const vy = (base0.vy || 0) + Math.cos(ang) * orbitSpeed;
const g = {
id,
type,
seed: Math.floor(rng() * 0x7fffffff),
coreId,
x, y,
vx, vy,
radius: p.radius,
coreMass: p.coreMass,
coreRadius: p.coreRadius,
coreBaseRadius: p.coreRadius,
haloMass: p.coreMass * HALO_FACTOR,
extent: p.extent,
label: p.label,
profile: p,
formedCount: 0,
formTimer: 2.2,
extra: true,
};
u.galaxies.push(g);
u._extra = u.galaxies.slice(1);

u.bodies.push({
id: coreId,
kind: 'blackHole',
matter: 'ordinary',
x, y, vx, vy,
mass: p.coreMass,
radius: p.coreRadius,
bornAt: u.simTime || 0,
birthRadius: p.coreRadius,
age: 0, life: 0,
phase: rng() * TAU,
alpha: 1,
core: true,
fixed: false,
galaxyId: id,
});

const matter = u.dominantMatter;
buildGalaxyBodySet(u, g, p, rng, matter);
refreshUniverseVisual(u);
syncGalaxyPointers(u);
return g;
}

// Создаёт звёзды, планеты, пыль и ядра спутников для галактики g в её локальных координатах.
function buildGalaxyBodySet(u, g, p, rng, matter, origin) {
const type = g.type;
const cx = g.x;
const cy = g.y;
const gx = g.id;
const giantChance = type === 'starburst' ? 0.13 : 0.065;
const sec = p.secondary;
const starPositions = relaxStars(starPositionsFor(u, type, p, rng), type, p);
const primaryStars = [];
for (let i = 0; i < p.starCount; i++) {
const pos = starPositions[i] || sampleBodyPos(u, type, p, rng);
if (pos.secondary && !sec) pos.secondary = false;
const vel = baseVelocity(u, pos, p, g);
const giant = rng() < giantChance;
let mass = giant ? 4.4 + rng() * 1.6 : 0.72 + rng() * 1.65;
if (matter !== 'ordinary') mass *= 0.86;
const kind = starKindFor(matter);
const cfg = KINDS[kind];
const radius = giant ? 10 + rng() * 1.8 : cfg.radius * (0.86 + rng() * 0.22);
const life = (kind === 'star'
? (giant ? 84 + rng() * 34 : 100 + rng() * 52)
: (kind === 'darkStar' ? 130 + rng() * 64 : 27 + rng() * 14)) * STAR_LIFE_MULT;
const b = {
id: newBodyId(),
kind,
matter,
x: cx + pos.x, y: cy + pos.y,
vx: vel.vx, vy: vel.vy,
mass,
radius,
age: rng() * 6,
life,
phase: rng() * TAU,
alpha: 1,
core: false,
fixed: false,
orbitGalaxy: gx,
giant: giant || undefined,
secondary: pos.secondary || undefined,
palette: kind === 'star' ? (giant ? 0 : (rng() < 0.4 ? 1 : (rng() < 0.28 ? 2 : 0))) : undefined,
};
u.bodies.push(b);
if (!pos.secondary) primaryStars.push(b);
}

if (sec) {
const sv = secondaryVelocity(u, p, rng);
u.bodies.push({
id: newBodyId(),
kind: 'blackHole',
matter: 'ordinary',
x: cx + sec.x, y: cy + sec.y,
vx: g.vx + sv.vx, vy: g.vy + sv.vy,
mass: sec.mass,
radius: sec.coreRadius,
bornAt: u.simTime || 0,
birthRadius: sec.coreRadius,
compact: true,
age: 0, life: 0,
phase: rng() * TAU,
alpha: 1,
core: false,
fixed: false,
secondaryCore: true,
orbitGalaxy: gx,
});
}

if (p.protoCount) {
const pk = protoKindFor(matter);
const cfg = KINDS[pk];
for (let i = 0; i < p.protoCount; i++) {
const pos = sampleBodyPos(u, type, p, rng);
const vel = baseVelocity(u, pos, p, g);
u.bodies.push({
id: newBodyId(),
kind: pk,
matter,
x: cx + pos.x, y: cy + pos.y,
vx: vel.vx, vy: vel.vy,
mass: 0.42 + rng() * 0.24,
radius: cfg.radius * (0.9 + rng() * 0.2),
age: rng() * 1.4,
life: 7 + rng() * 4,
phase: rng() * TAU,
alpha: 1,
core: false,
fixed: false,
orbitGalaxy: gx,
});
}
}

if (matter === 'ordinary' && primaryStars.length) {
const candidates = primaryStars.filter(b => b.mass < 5.5);
const systems = Math.min(4, candidates.length);
for (let s = 0; s < systems; s++) {
const idx = Math.floor(rng() * candidates.length);
const star = candidates.splice(idx, 1)[0];
buildPlanetSystem(u, g, star, rng);
}
}

const clouds = Math.max(3, Math.round(p.dustClouds * u.dustAmount));
const perCloud = Math.max(5, Math.round(p.cloudDust));
for (let c = 0; c < clouds; c++) {
const center = sampleBodyPos(u, type, p, rng);
if (center.secondary && !sec) center.secondary = false;
const cv = baseVelocity(u, center, p, g);
const spread = Math.max(4.2, p.radius * 0.021);
for (let j = 0; j < perCloud; j++) {
if (u.dusts.length >= MAX_DUST) break;
u.dusts.push({
x: cx + center.x + gauss(rng) * spread,
y: cy + center.y + gauss(rng) * spread,
vx: cv.vx + gauss(rng) * 1.1,
vy: cv.vy + gauss(rng) * 1.1,
age: rng() * 10,
phase: rng() * TAU,
g: gx,
});
}
}

if (type === 'spiral' || type === 'barred' || type === 'starburst' || type === 'interacting') {
const armClouds = type === 'starburst' ? 12 : 10;
for (let c = 0; c < armClouds; c++) {
const pos = sampleArmDust(u, type, p, rng);
if (!pos) continue;
const cv = baseVelocity(u, pos, p, g);
const n = 8 + Math.floor(rng() * 4);
for (let j = 0; j < n; j++) {
if (u.dusts.length >= MAX_DUST) break;
u.dusts.push({
x: cx + pos.x + gauss(rng) * 7,
y: cy + pos.y + gauss(rng) * 7,
vx: cv.vx + gauss(rng) * 0.9,
vy: cv.vy + gauss(rng) * 0.9,
age: rng() * 6,
phase: rng() * TAU,
g: gx,
});
}
}
}

const loose = Math.min(20, Math.round(12 * u.dustAmount));
for (let i = 0; i < loose; i++) {
if (u.dusts.length >= MAX_DUST) break;
const pos = sampleBodyPos(u, type, p, rng);
const v = baseVelocity(u, pos, p, g);
u.dusts.push({
x: cx + pos.x, y: cy + pos.y,
vx: v.vx + gauss(rng) * 2.2,
vy: v.vy + gauss(rng) * 2.2,
age: rng() * 5,
phase: rng() * TAU,
g: gx,
});
}
}

// Расставляет «общие» указатели: профиль основной галактики, её гало и общий охват вселенной.
function syncGalaxyPointers(u) {
if (!u || !Array.isArray(u.galaxies) || !u.galaxies.length) return;
const g0 = u.galaxies[0];
const p0 = GALAXIES[g0.type] || GALAXIES.spiral;
u.type = g0.type;
u.profile = p0;
u.haloMass = g0.haloMass != null ? g0.haloMass : p0.coreMass * HALO_FACTOR;
u.extent = u.galaxies.reduce((m, g) => {
const r = Math.hypot(g.x || 0, g.y || 0);
const ext = g.extent || (GALAXIES[g.type] ? GALAXIES[g.type].extent : 300);
return Math.max(m, r + ext);
}, 0) || 360;
if (!u.galaxies.some(g => g.id === u.galaxyId)) u.galaxyId = g0.id;
u._extra = u.galaxies.slice(1);
}

// Донастройка орбит дополнительных галактик: почти круговая орбита вокруг основной галактики.
function setupExtraOrbits(u) {
if (!u || !Array.isArray(u.galaxies) || u.galaxies.length < 2) return;
const g0 = u.galaxies[0];
const mu0 = G_CORE * u.gravity * ((g0.coreMass || 0) + (g0.haloMass || 0));
for (let i = 1; i < u.galaxies.length; i++) {
const g = u.galaxies[i];
const dx = g.x - g0.x, dy = g.y - g0.y;
const r2 = Math.max(1, dx * dx + dy * dy);
const r = Math.sqrt(r2);
const speed = Math.sqrt(mu0 * r2 / Math.pow(r2 + 900, 1.5));
const vx = -dy / r * speed * 0.98;
const vy = dx / r * speed * 0.98;
const dvx = vx - (g.vx || 0), dvy = vy - (g.vy || 0);
g.vx = vx; g.vy = vy;
for (const b of u.bodies) {
if (!b || b.dead) continue;
if (b.id === g.coreId) { b.vx = vx; b.vy = vy; continue; }
if (b.orbitGalaxy !== g.id) continue;
b.vx += dvx; b.vy += dvy;
}
for (const d of u.dusts) {
if (d.g !== g.id) continue;
d.vx += dvx; d.vy += dvy;
}
}
syncGalaxyPointers(u);
}

// Пересобирает визуальные пятна галактик (после добавления галактик).
function refreshUniverseVisual(u) {
if (!u) return;
u.visual = makeVisualGalaxy(u);
}

// Движение галактик друг вокруг друга: каждая галактика — это ядро, звёзды и гало,
// летящие единым целым. Гравитация ядер двигает галактики и увлекает их население.
function stepExtraGalaxies(u, h) {
if (!u || !Array.isArray(u.galaxies) || u.galaxies.length < 2) return;
const gs = u.galaxies;
const mu = G_CORE * u.gravity;
const n = gs.length;
const acc = [];
for (let i = 0; i < n; i++) acc.push({ ax: 0, ay: 0 });
for (let i = 0; i < n; i++) {
for (let j = i + 1; j < n; j++) {
const a = gs[i], b = gs[j];
const dx = b.x - a.x, dy = b.y - a.y;
const d2 = dx * dx + dy * dy + 900;
const inv = 1 / (d2 * Math.sqrt(d2));
const ma = (a.coreMass || 0) + (a.haloMass || 0) * 0.35;
const mb = (b.coreMass || 0) + (b.haloMass || 0) * 0.35;
acc[i].ax += dx * mu * mb * inv;
acc[i].ay += dy * mu * mb * inv;
acc[j].ax -= dx * mu * ma * inv;
acc[j].ay -= dy * mu * ma * inv;
}
}
for (let i = 1; i < n; i++) {
const g = gs[i];
const oldVx = g.vx || 0, oldVy = g.vy || 0;
let vx = oldVx + acc[i].ax * h;
let vy = oldVy + acc[i].ay * h;
const sp = Math.hypot(vx, vy);
if (sp > 140) { vx = vx / sp * 140; vy = vy / sp * 140; }
const dx = vx * h, dy = vy * h;
const dvx = vx - oldVx, dvy = vy - oldVy;
g.vx = vx; g.vy = vy;
g.x += dx; g.y += dy;
let moved = false;
for (const b of u.bodies) {
if (!b || b.dead) continue;
const attached = (b.id === g.coreId) || b.orbitGalaxy === g.id;
if (!attached) continue;
if (b.id === g.coreId) { b.x = g.x; b.y = g.y; b.vx = vx; b.vy = vy; moved = true; continue; }
b.x += dx; b.y += dy;
b.vx += dvx; b.vy += dvy;
moved = true;
}
if (moved) {
for (const d of u.dusts) {
if (d.g !== g.id) continue;
d.x += dx; d.y += dy;
d.vx += dvx; d.vy += dvy;
}
}
}
syncGalaxyPointers(u);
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
stepSatellitesPass(u, hh);
stepBodiesPass(u, hh);
stepSatellitesPass(u, hh);
return;
}
stepBodiesPass(u, h);
stepSatellitesPass(u, h);
}

// Планеты, спутники и захваченные чёрной дырой тела движутся по круговым орбитам
// вокруг своего хозяина (звезды или чёрной дыры). Позиция и скорость пересчитываются
// от текущего положения хозяина, поэтому галактика летит вместе со всеми своими планетами.
function stepSatellitesPass(u, h) {
let byId = null;
for (let i = 0; i < u.bodies.length; i++) {
const b = u.bodies[i];
if (b.dead || b.fixed || b.core || b.held || b.pinned) continue;
if (!b.aroundStar && !b.orbitHole) continue;
if (!byId) {
byId = new Map();
for (const o of u.bodies) if (!o.dead) byId.set(o.id, o);
}
let host = null;
if (b.aroundStar) host = byId.get(b.aroundStar) || null;
if (!host && b.orbitHole) host = byId.get(b.orbitHole) || null;
if (!host) {
delete b.aroundStar;
delete b.orbitHole;
delete b.orbitR;
delete b.orbitPhase;
delete b.orbitDir;
continue;
}
if (!isFiniteNum(b.orbitR) || !isFiniteNum(b.orbitPhase)) {
// Старые планеты без параметров орбиты — сажаем на круговую орбиту по текущему положению.
const dx = b.x - host.x, dy = b.y - host.y;
b.orbitR = Math.max((host.radius || 8) + (b.radius || 3) + 6, Math.hypot(dx, dy) || 30);
b.orbitPhase = Math.atan2(dy, dx);
b.orbitDir = 1;
}
const r = b.orbitR;
if (!(r > 0.01)) continue;
const dir = b.orbitDir || 1;
const omega = Math.sqrt(G_CORE * u.gravity * Math.max(0.01, host.mass) / (r * r * r)) * dir;
b.orbitPhase += omega * h;
const ux = Math.cos(b.orbitPhase), uy = Math.sin(b.orbitPhase);
b.x = host.x + ux * r;
b.y = host.y + uy * r;
b.vx = host.vx - uy * r * omega;
b.vy = host.vy + ux * r * omega;
}
}

function stepBodiesPass(u, h) {
const bodies = u.bodies;
const n = bodies.length;
const mu = G_CORE * u.gravity;
const axs = new Float64Array(n);
const ays = new Float64Array(n);

const galaxies = u.galaxies || [];
const nGal = galaxies.length;

// Зафиксированные относительно галактики тела движутся точно вместе с её ядром.
for (let i = 0; i < n; i++) {
const b = bodies[i];
if (!b || b.dead || !b.pinned) continue;
const g = galaxyOf(u, b.pinGalaxy) || galaxyOfBody(u, b);
b.x = (g ? g.x : 0) + (b.pinX || 0);
b.y = (g ? g.y : 0) + (b.pinY || 0);
b.vx = g ? (g.vx || 0) : 0;
b.vy = g ? (g.vy || 0) : 0;
}

for (let i = 0; i < n; i++) {
const b = bodies[i];
if (b.dead) continue;
if (b.fixed || b.core || b.held || b.pinned) continue;
if (b.aroundStar || b.orbitHole) continue;
let ax = 0, ay = 0;

// Невидимое тёмное гало каждой галактики — гладкий потенциал, удерживающий её диск.
for (let k = 0; k < nGal; k++) {
const g = galaxies[k];
const haloMass = g.haloMass || 0;
if (haloMass <= 0) continue;
const dx = b.x - g.x;
const dy = b.y - g.y;
const h2 = dx * dx + dy * dy + SOFT2;
const hf = mu * haloMass / (h2 * Math.sqrt(h2));
ax -= dx * hf;
ay -= dy * hf;
}

for (let j = 0; j < n; j++) {
if (i === j) continue;
const o = bodies[j];
if (o.dead) continue;
const dx = o.x - b.x;
const dy = o.y - b.y;
const d2 = dx * dx + dy * dy + SOFT2;
const inv = 1 / (d2 * Math.sqrt(d2));
// Белая дыра не притягивает, а отталкивает вещество.
const f = (o.kind === 'whiteHole' ? -1 : 1) * mu * o.mass * inv;
ax += dx * f;
ay += dy * f;
}
axs[i] = ax;
ays[i] = ay;
}

for (let i = 0; i < n; i++) {
const b = bodies[i];
if (b.dead || b.fixed || b.core || b.held || b.pinned) continue;
if (b.aroundStar || b.orbitHole) continue;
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
if (b.fixed || b.core || b.mass >= 15 || b.kind === 'whiteHole') attractors.push(b);
}
const cores = allCores(u);
const maxR2 = Math.pow((u.extent || 360) * 3.8, 2);
const maxAtt = Math.min(attractors.length, 14);
const galaxies = u.galaxies || [];

for (let i = 0; i < u.dusts.length; i++) {
const d = u.dusts[i];
let ax = 0, ay = 0;
for (let k = 0; k < galaxies.length; k++) {
const g = galaxies[k];
const haloMass = g.haloMass || 0;
if (haloMass <= 0) continue;
const dx = d.x - g.x;
const dy = d.y - g.y;
const h2 = dx * dx + dy * dy + 36;
const hf = mu * haloMass / (h2 * Math.sqrt(h2));
ax -= dx * hf;
ay -= dy * hf;
}
for (let k = 0; k < maxAtt; k++) {
const o = attractors[k];
const dx = o.x - d.x;
const dy = o.y - d.y;
const d2 = dx * dx + dy * dy + 36;
const inv = 1 / (d2 * Math.sqrt(d2));
const f = (o.kind === 'whiteHole' ? -1 : 1) * mu * o.mass * inv;
ax += dx * f;
ay += dy * f;
}
d.vx += ax * h;
d.vy += ay * h;
d.x += d.vx * h;
d.y += d.vy * h;
d.age += h;

let absorbed = false;
for (let k = 0; k < cores.length; k++) {
const c = cores[k];
const dx = d.x - c.x;
const dy = d.y - c.y;
const rr = c.radius + 4;
if (dx * dx + dy * dy < rr * rr) { absorbed = true; break; }
}
const r2 = d.x * d.x + d.y * d.y;
if (absorbed || r2 > maxR2) d.dead = true;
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
let moved = false;

const gal = galaxyOfPoint(u, x, y) || (u.galaxies && u.galaxies[0]);
const gx = gal ? gal.x : 0;
const gy = gal ? gal.y : 0;
const p = gal ? (gal.profile || GALAXIES[gal.type] || u.profile) : u.profile;
const sec = p.secondary || null;

// Сгусток не должен рождаться прямо на ядре: отодвигаем его на безопасную орбиту.
const nearCore = nearestCore(u, x, y);
if (nearCore) {
const ddx = x - nearCore.x, ddy = y - nearCore.y;
const dd = Math.hypot(ddx, ddy) || 0.001;
const safeR = nearCore.radius * 2.55 + 6;
if (dd < safeR) {
const k = (safeR + u.rng() * 24) / dd;
x = nearCore.x + ddx * k;
y = nearCore.y + ddy * k;
moved = true;
}
}
if (!moved && sec) {
const sxw = gx + sec.x, syw = gy + sec.y;
const safeSecR = sec.radius * 0.62;
const ddx = x - sxw, ddy = y - syw;
if (ddx * ddx + ddy * ddy < safeSecR * safeSecR) {
inSecondary = true;
const k = (safeSecR + u.rng() * 8) / Math.max(Math.hypot(ddx, ddy), 0.001);
x = sxw + ddx * k;
y = syw + ddy * k;
moved = true;
}
}
const mass = 0.36 + 0.032 * count + u.rng() * 0.22;
let tvx = svx / count, tvy = svy / count;
// Орбитальная скорость пересчитывается под ту галактику, где родился сгусток.
if (gal) {
if (inSecondary && sec) {
const sv = secondaryVelocity(u, p, u.rng);
const lv = orbitVelocityAround(u, x, y, gx + sec.x, gy + sec.y, sec.mass + (gal.haloMass || 0) * 0.4);
tvx = sv.vx + lv.vx + (gal.vx || 0);
tvy = sv.vy + lv.vy + (gal.vy || 0);
} else {
const ov = orbitVelocityInGalaxy(u, gal, x - gx, y - gy);
tvx = ov.vx + (gal.vx || 0);
tvy = ov.vy + (gal.vy || 0);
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
orbitGalaxy: gal ? gal.id : undefined,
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
b.life = (next === 'star'
? 76 + u.rng() * 44
: next === 'darkStar'
? 112 + u.rng() * 56
: 24 + u.rng() * 14) * STAR_LIFE_MULT;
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
delete b.bornAt;
delete b.birthRadius;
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
b.life = (120 + rng() * 50) * STAR_LIFE_MULT;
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
delete b.bornAt;
delete b.birthRadius;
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

function isHoleLike(b) {
return !!b && (b.kind === 'blackHole' || b.kind === 'quasar');
}

// Момент появления чёрной дыры (в единицах simTime). Он восстанавливается из возраста
// при загрузке старых сохранений, где этого поля ещё не было.
function holeBornAt(u, b) {
if (!isFiniteNum(b.bornAt)) {
b.bornAt = Math.max(0, (u && isFiniteNum(u.simTime) ? u.simTime : 0) - Math.max(0, b.age || 0));
}
if (!(b.birthRadius > 0)) b.birthRadius = Math.max(0.5, b.radius || 1);
return b.bornAt;
}

// Возраст чёрной дыры в секундах игрового времени с момента появления.
function holeLifetime(u, b) {
const now = u && isFiniteNum(u.simTime) ? u.simTime : 0;
return Math.max(b.age || 0, now - holeBornAt(u, b));
}

// Условие превращения в белую дыру: прошло 7 минут и радиус вырос в 11 раз.
function isWhiteHoleReady(u, b) {
if (!isHoleLike(b) || b.compact || b.secondaryCore) return false;
holeBornAt(u, b);
return holeLifetime(u, b) >= WHITE_HOLE_AFTER && b.radius >= b.birthRadius * WHITE_HOLE_GROW_RATIO - 1e-6;
}

function handleWhiteHoleGrowth(u) {
for (const b of u.bodies) {
if (b.dead) continue;
if (!isHoleLike(b)) continue;
if (isWhiteHoleReady(u, b)) burstIntoWhiteHole(u, b);
}
}

function stepLife(u, h) {
for (const b of u.bodies) {
if (b.dead) continue;
if (b.fixed && b.kind !== 'whiteHole') continue;
b.age += h;
const k = b.kind;
const cfg = KINDS[k];
if (!cfg) continue;

if (k === 'whiteHole') {
if (b.life > 0 && b.age >= b.life) {
if (b.core) {
// Белая дыра в центре галактики рассеивается — ядро рождается заново.
const gal = galaxyOfBody(u, b);
const baseR = gal && gal.coreBaseRadius ? gal.coreBaseRadius : (gal ? gal.coreRadius : b.radius);
const baseMass = gal ? gal.coreMass : Math.max(20, b.mass * 2);
b.kind = 'blackHole';
b.matter = 'ordinary';
b.radius = Math.max(6, Math.min(HOLE_MAX_RADIUS, baseR));
b.mass = Math.max(20, baseMass);
b.age = 0;
b.life = 0;
b.alpha = 1;
if (gal) gal.coreRadius = b.radius;
delete b.bornAt;
delete b.birthRadius;
addExplosion(u, b.x, b.y, Math.min(84, 30 + b.radius * 1.6), '#eaf8ff', 12);
addRing(u, b.x, b.y, Math.min(60, b.radius * 3), '#9fe4ff', 1.4, 3);
addEvent(u, 'Белая дыра рассеялась — ядро галактики снова стало чёрной дырой', 'violet');
} else {
b.dead = true;
addExplosion(u, b.x, b.y, Math.min(84, 30 + b.radius * 1.8), '#f2fbff', 12);
emitDust(u, b.x, b.y, 5, b.vx, b.vy);
addEvent(u, 'Белая дыра рассеялась', 'cyan');
}
} else if (b.life > 0 && b.age > b.life * 0.72) {
b.alpha = Math.max(0.2, (b.alpha ?? 1) - h * 0.35);
}
continue;
}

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
if (a.dead || a.pinned) continue;
for (const o of bodies) {
if (o === a || o.dead || o.pinned) continue;
if (o.matter === 'antimatter' || o.matter === 'dark') continue;
const cfg = KINDS[o.kind];
if (!cfg) continue;
const rad = a.radius + o.radius + 2.2;
const dx = o.x - a.x;
const dy = o.y - a.y;
if (dx * dx + dy * dy > rad * rad) continue;

if (o.fixed || o.core || o.kind === 'blackHole' || o.kind === 'quasar' || o.kind === 'whiteHole') {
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
const cores = allCores(u);
if (!cores.length) return;
for (const b of u.bodies) {
if (b.dead || b.fixed || b.core || b.held || b.pinned) continue;
for (const core of cores) {
if (core.dead || core.kind === 'whiteHole') continue;
const cr = core.radius;
const dx = b.x - core.x;
const dy = b.y - core.y;
// Ядро засасывает всё, что оказывается вплотную к горизонту событий.
const rr = cr + Math.min(b.radius, 10) * 0.45;
if (dx * dx + dy * dy > rr * rr) continue;

const gal = galaxyOfBody(u, core);
const baseCore = gal ? gal.coreMass : core.mass;
const baseRadius = gal ? (gal.coreBaseRadius || gal.coreRadius) : (core.baseRadius || (core.baseRadius = core.radius));
if (!(core.birthRadius > 0)) core.birthRadius = baseRadius;
if (!isFiniteNum(core.bornAt)) core.bornAt = Math.max(0, (u.simTime || 0) - Math.max(0, core.age || 0));
const isHole = b.kind === 'blackHole' || b.kind === 'quasar';
b.dead = true;
core.mass += b.mass * (isHole ? 0.9 : 0.22);
// Ядро растёт от каждого поглощённого тела до 11× от размера при появлении,
// а в белую дыру превращается не раньше чем через 7 минут после появления.
const maxCoreRadius = baseRadius * WHITE_HOLE_GROW_RATIO;
const grow = 1 + Math.max(0, core.mass / Math.max(1, baseCore) - 1) * 0.12;
const add = isHole ? Math.max(2, core.radius * 0.06 + b.radius * 0.2) : Math.max(0.5, core.radius * 0.06 + b.radius * 0.14);
core.radius = Math.min(maxCoreRadius, Math.max(baseRadius * Math.min(WHITE_HOLE_GROW_RATIO, grow), core.radius + add, baseRadius));
if (gal) gal.coreRadius = core.radius;
// Планеты и спутники поглощённого тела переходят на орбиту вокруг ядра.
for (const o of u.bodies) {
if (o.dead || o === b) continue;
if (o.aroundStar === b.id) o.aroundStar = core.id;
if (o.orbitHole === b.id) o.orbitHole = core.id;
}
addRing(u, core.x, core.y, Math.min(60, cr * 2.6), '#ffc07a', 1.0, 2.2);
if (isHole) {
addFlash(u, core.x, core.y, cr * 5, '#ffd6a0', 0.6);
addRing(u, core.x, core.y, core.radius * 3.2, '#ffe0b0', 1.3, 3);
addEvent(u, 'Чёрная дыра слилась с ядром галактики — ядро стало больше', 'violet');
} else if (b.mass >= 0.05) {
addFlash(u, core.x, core.y, cr * 4.2, '#ffb26c', 0.5);
addEvent(u, `Ядро засосало: ${KINDS[b.kind].label.toLowerCase()}`, 'amber');
}
break;
}
}
}

// Радиус горизонта событий чёрной дыры (не ядра галактики), внутри которого тело засасывается.
function holeAbsorbRadius(hole) {
return hole.radius * 1.35;
}

// Радиус, в пределах которого чёрная дыра захватывает пролетающие тела на орбиту.
function holeCaptureRadius(hole) {
return hole.radius * 4.6 + 8;
}

// Чёрная дыра засасывает всё, что оказалось вплотную к её горизонту событий.
function handleHoleAbsorption(u) {
for (const hole of u.bodies) {
if (hole.dead || hole.core || hole.compact || hole.kind === 'whiteHole') continue;
const hk = KINDS[hole.kind];
if (!hk || hk.type !== 'hole') continue;
const absR = holeAbsorbRadius(hole);
const absR2 = absR * absR;
for (const b of u.bodies) {
if (b === hole || b.dead || b.fixed || b.core || b.held || b.pinned) continue;
const bc = KINDS[b.kind];
if (!bc || bc.type === 'cloud' || bc.type === 'hole') continue;
const dx = b.x - hole.x;
const dy = b.y - hole.y;
if (dx * dx + dy * dy > absR2) continue;
absorbByHole(u, hole, b);
}
}
}

function absorbByHole(u, hole, b) {
const cfg = KINDS[b.kind];
b.dead = true;
hole.mass += b.mass;
// Радиус растёт от каждого поглощённого тела без прежнего потолка, но не больше
// 11× от размера при появлении — после этого дыра ждёт свои 7 минут.
if (!(hole.birthRadius > 0)) {
hole.birthRadius = Math.max(0.5, hole.radius || 1);
hole.bornAt = Math.max(0, (u.simTime || 0) - Math.max(0, hole.age || 0));
}
const maxRadius = hole.birthRadius * WHITE_HOLE_GROW_RATIO;
const grow = b.mass >= 0.05
? Math.max(0.6, hole.radius * 0.06 + b.radius * 0.14)
: Math.max(0.15, hole.radius * 0.015);
hole.radius = Math.min(maxRadius, hole.radius + grow);
addRing(u, hole.x, hole.y, hole.radius * 2.6, '#ffcf8a', 0.9, 2.4);
addFlash(u, hole.x, hole.y, hole.radius * 3.6, '#ffc27a', 0.45);
if (b.mass >= 0.05 && cfg) {
addEvent(u, `Чёрная дыра засосала: ${cfg.label.toLowerCase()}`, 'violet');
}
}

// Чёрная дыра достигла максимального размера и взрывается белой дырой:
// ударная волна разбрасывает планеты и тела от места взрыва.
function burstIntoWhiteHole(u, hole) {
if (!hole || hole.dead) return;
if (hole.kind !== 'blackHole' && hole.kind !== 'quasar') return;
const isCore = !!hole.core;
holeBornAt(u, hole);
const R = isCore ? Math.max(HOLE_BLAST_RADIUS, hole.radius * 4.4) : HOLE_BLAST_RADIUS;
const R2 = R * R;
addExplosion(u, hole.x, hole.y, Math.min(90, 34 + hole.radius * 1.6), '#eaf8ff', 16);
addRing(u, hole.x, hole.y, 52, '#bff0ff', 1.6, 3.4);
addFlash(u, hole.x, hole.y, 78, '#ffffff', 0.8);
addSparks(u, hole.x, hole.y, 40, '#d7f6ff', 12);
emitDust(u, hole.x, hole.y, 10, hole.vx, hole.vy);
for (const b of u.bodies) {
if (b === hole || b.dead || b.core || b.secondaryCore || b.fixed || b.pinned) continue;
const bc = KINDS[b.kind];
if (!bc || bc.type === 'hole' || bc.type === 'cloud') continue;
const dx = b.x - hole.x;
const dy = b.y - hole.y;
const d2 = dx * dx + dy * dy;
if (d2 > R2) continue;
const d = Math.sqrt(d2) || 0.001;
const k = 1 - d / R;
const push = 14 + 68 * k;
const nx = dx / d;
const ny = dy / d;
b.vx = b.vx * 0.35 + nx * push;
b.vy = b.vy * 0.35 + ny * push;
if (b.orbitHole !== undefined) delete b.orbitHole;
if (b.aroundStar !== undefined) delete b.aroundStar;
delete b.orbitR;
delete b.orbitPhase;
delete b.orbitDir;
delete b.orbitPhase0;
delete b.ejected;
delete b._outFlag;
}
hole.kind = 'whiteHole';
hole.matter = 'ordinary';
hole.mass = Math.max(1, hole.mass * 0.5);
hole.radius = Math.max(4, hole.radius * 0.82);
hole.age = 0;
hole.life = WHITE_HOLE_LIFE;
hole.alpha = 1;
delete hole._kicked;
if (isCore) {
const gal = galaxyOfBody(u, hole);
if (gal) gal.coreRadius = hole.radius;
addEvent(u, 'Ядро галактики взорвалось белой дырой — вещество и планеты разлетаются', 'cyan');
} else {
addEvent(u, 'Чёрная дыра взорвалась белой дырой — вещество и планеты разлетаются', 'cyan');
}
delete hole.bornAt;
delete hole.birthRadius;
}

// Тела, проходящие на некотором расстоянии от чёрной дыры, не разлетаются в стороны,
// а захватываются на круговую орбиту вокруг неё и крутятся только вокруг чёрной дыры.
function handleHoleCapture(u) {
for (const hole of u.bodies) {
if (hole.dead || hole.core || hole.compact || hole.kind === 'whiteHole') continue;
const hk = KINDS[hole.kind];
if (!hk || hk.type !== 'hole') continue;
const absR = holeAbsorbRadius(hole);
const capR = holeCaptureRadius(hole);
const capR2 = capR * capR;
const abs2 = absR * absR;
const muH = G_CORE * u.gravity * Math.max(0.01, hole.mass);
for (const b of u.bodies) {
if (b === hole || b.dead || b.fixed || b.core || b.held || b.pinned) continue;
if (b.aroundStar || b.orbitHole) continue;
const bc = KINDS[b.kind];
if (!bc || bc.type === 'cloud' || bc.type === 'hole') continue;
const rx = b.x - hole.x, ry = b.y - hole.y;
const r2 = rx * rx + ry * ry;
if (r2 > capR2) continue;
if (r2 <= abs2) continue; // уже внутри горизонта — засосёт handleHoleAbsorption
const r = Math.sqrt(r2) || 0.001;
const vx = b.vx - hole.vx, vy = b.vy - hole.vy;
// Оценка перицентра по энергии и моменту импульса: если траектория падает
// точно в горизонт — тело засосётся, иначе сажаем его на круговую орбиту.
const hAng = rx * vy - ry * vx;
const hh = hAng * hAng;
const energy = 0.5 * (vx * vx + vy * vy) - muH / Math.max(r, 1);
const e2 = 1 + 2 * energy * hh / (muH * muH);
let rp;
if (e2 >= 0) {
rp = hh / muH / (1 + Math.sqrt(e2));
} else {
const aOrb = -muH / (2 * energy);
rp = aOrb * (1 - Math.sqrt(Math.max(0, e2)));
}
if (energy < 0 && rp <= absR * 1.02) continue;
const rOrb = Math.max(absR * 1.7, Math.min(r, capR));
b.orbitHole = hole.id;
b.orbitR = rOrb;
b.orbitPhase = Math.atan2(ry, rx);
b.orbitDir = hAng >= 0 ? 1 : -1;
delete b.aroundStar;
delete b.orbitPhase0;
delete b.ejected;
addRing(u, hole.x, hole.y, hole.radius * 3.2, '#ffcf8a', 0.9, 2);
addEvent(u, `Чёрная дыра захватила: ${bc.label.toLowerCase()}`, 'violet');
}
}
}

function handleCollisions(u) {
const bs = u.bodies;
const n = bs.length;

for (let i = 0; i < n; i++) {
const a = bs[i];
if (a.dead || a.fixed || a.core || a.pinned) continue;
if (a.kind === 'whiteHole') continue;

for (let j = i + 1; j < n; j++) {
if (a.dead) break;
const b = bs[j];
if (b.dead || b.fixed || b.core || b.pinned) continue;
if (b.kind === 'whiteHole') continue;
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
const aHole = ka.type === 'hole';
const bHole = kb.type === 'hole';
const holePair = aHole && bHole && !a.compact && !b.compact;
const rr = (a.radius + b.radius) * (holePair ? 0.95 : (a.matter === 'dark' || b.matter === 'dark' ? 0.42 : 0.5));
if (dx * dx + dy * dy > rr * rr) continue;

// Две чёрные дыры не разлетаются, а сливаются в одну ещё более массивную.
if (holePair) {
const heavy = a.mass >= b.mass ? a : b;
const light = heavy === a ? b : a;
const total = heavy.mass + light.mass;
const nx = (heavy.x * heavy.mass + light.x * light.mass) / total;
const ny = (heavy.y * heavy.mass + light.y * light.mass) / total;
const nvx = (heavy.vx * heavy.mass + light.vx * light.mass) / total;
const nvy = (heavy.vy * heavy.mass + light.vy * light.mass) / total;
const oldR = heavy.radius;
const birthR = heavy.birthRadius > 0 ? heavy.birthRadius : Math.min(heavy.radius, light.radius);
const otherR = Math.min(heavy.radius, light.radius);
heavy.x = nx; heavy.y = ny;
heavy.vx = nvx; heavy.vy = nvy;
heavy.mass = total;
heavy.birthRadius = birthR;
heavy.radius = Math.min(birthR * WHITE_HOLE_GROW_RATIO, Math.max(heavy.radius, Math.cbrt(total) * 4.4, oldR * 0.92, Math.cbrt(oldR * oldR * oldR + otherR * otherR * otherR)));
heavy.age = 0;
heavy.life = 0;
delete heavy._kicked;
light.dead = true;
// Всё, что крутилось вокруг меньшей дыры, переходит на орбиту большей.
for (const o of u.bodies) {
if (o.dead) continue;
if (o.orbitHole === light.id) o.orbitHole = heavy.id;
if (o.aroundStar === light.id) o.aroundStar = heavy.id;
}
addRing(u, nx, ny, heavy.radius * 2.5, '#ffd08a', 1.2, 3.2);
addFlash(u, nx, ny, heavy.radius * 4.6, '#ffc27a', 0.6);
addSparks(u, nx, ny, heavy.radius * 2.4, '#ffe0b0', 7);
addEvent(u, 'Чёрные дыры слились в одну большую', 'violet');
continue;
}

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
// Обычная чёрная дыра не отбрасывает тела: вплотную засасывает (handleHoleAbsorption),
// чуть дальше — захватывает на орбиту (handleHoleCapture).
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

// Тела, вылетевшие за пределы галактики, продолжают полёт — их не возвращают обратно.
// Здесь мы только отмечаем их и сообщаем об этом.
function noteEscapes(u) {
const limit = Math.max(320, (u.extent || 360) * 1.55);
const limit2 = limit * limit;
for (const b of u.bodies) {
if (b.dead || b.fixed || b.core || b.held || b.pinned || b._outFlag) continue;
const r2 = b.x * b.x + b.y * b.y;
if (r2 <= limit2) continue;
if (b.x * b.vx + b.y * b.vy <= 0) continue;
b._outFlag = 1;
const cfg = KINDS[b.kind];
if (b.ejected) {
addEvent(u, 'Крайняя планета выброшена из системы и покидает галактику', 'cyan');
} else if (cfg && b.mass >= 0.05 && cfg.type !== 'cloud') {
addEvent(u, `Тело покинуло галактику и летит дальше: ${cfg.label.toLowerCase()}`, 'cyan');
}
}
}

function stepUniverse(u, h) {
stepExtraGalaxies(u, h);
stepBodies(u, h);
stepDustSystem(u, h);
stepLife(u, h);
stepPlantLife(u, h);
stepDustFormation(u, h);
handleAntimatterContacts(u);
handleCoreAccretion(u);
handleHoleAbsorption(u);
handleHoleCapture(u);
handleCollisions(u);
handleWhiteHoleGrowth(u);
noteEscapes(u);
compact(u.bodies);

if (u.bodies.length > MAX_BODIES) {
const keep = [];
const rest = [];
for (let i = 0; i < u.bodies.length; i++) {
const b = u.bodies[i];
// Ядра, планеты систем и спутники чёрных дыр не выкидываются при чистке.
if (b.core || b.fixed || b.pinned || b.aroundStar || b.orbitHole) keep.push(b);
else rest.push(b);
}
rest.sort((p, q) => q.mass - p.mass);
u.bodies = keep.concat(rest.slice(0, Math.max(0, MAX_BODIES - keep.length)));
}
}

// Жизнь планет: популяции видов растут, если планета достаточно пригодна для них,
// и постепенно вымирают, если условия выходят за рамки вида.
function planetHabitability(u, b) {
let best = 0;
for (const s of u.bodies) {
if (s === b || s.dead) continue;
const sc = KINDS[s.kind];
if (!sc || sc.type !== 'star' || s.matter !== 'ordinary') continue;
if (s.kind === 'whiteDwarf' || s.kind === 'neutronStar' || s.kind === 'pulsar') continue;
const d = Math.hypot(s.x - b.x, s.y - b.y);
const fall = Math.exp(-Math.pow((d - 44) / 150, 2));
if (fall > best) best = fall;
}
// Планеты солнечных систем пригодны для жизни вокруг своей звезды:
// близость к тёмному ядру галактики их не учитывает.
if (b.aroundStar) {
const inSystem = 0.68 + 0.32 * best;
return clamp(Math.max(best, inSystem), 0, 1);
}
const gal = galaxyOfBody(u, b);
if (gal && best < 0.45) {
const dc = Math.hypot(b.x - gal.x, b.y - gal.y);
if (dc < 130) best *= 0.35 + 0.65 * clamp(dc / 130, 0, 1);
}
return clamp(best, 0, 1);
}

function stepPlantLife(u, h) {
for (const b of u.bodies) {
if (b.dead || !Array.isArray(b.lifeList) || !b.lifeList.length) continue;
const cfg = KINDS[b.kind];
if (!cfg || cfg.type !== 'planet' || b.matter !== 'ordinary') { b.lifeList = []; continue; }
const hab = planetHabitability(u, b);
let changed = false;
for (const sp of b.lifeList) {
const spc = speciesFor(sp.id);
if (!spc) { sp.pop = 0; changed = true; continue; }
const hab = planetHabitability(u, b);
const threshold = b.habitable ? spc.threshold * 0.55 : spc.threshold;
if (hab >= threshold) {
if (sp.pop < spc.cap) sp.pop = Math.min(spc.cap, sp.pop + h * (0.12 + 0.34 * hab));
} else {
sp.pop = Math.max(0, sp.pop - h * (0.05 + 0.3 * (spc.threshold - hab)));
}
if (sp.pop <= 0.04) changed = true;
}
if (changed) b.lifeList = b.lifeList.filter(sp => sp.pop > 0.04);
}
}

function plantLifeOn(u, b, speciesId) {
const sp = speciesFor(speciesId);
if (!u || !b || !sp) return false;
const cfg = KINDS[b.kind];
if (!cfg || cfg.type !== 'planet' || b.matter !== 'ordinary') return false;
if (!Array.isArray(b.lifeList)) b.lifeList = [];
const existing = b.lifeList.find(x => x.id === speciesId);
if (existing) {
existing.pop = Math.min(sp.cap, existing.pop + 2);
} else {
b.lifeList.push({ id: speciesId, pop: 2 });
}
addRing(u, b.x, b.y, b.radius * 3.2, sp.c, 0.9, 2);
addSparks(u, b.x, b.y, b.radius * 2.2, sp.c, 5);
addEvent(u, `На планету поселена живность: ${sp.label.toLowerCase()}`, 'cyan');
return true;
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
// Пока открыт инспектор планеты, обновляем панель живности, чтобы видеть рост и угасание.
if (app.selId && dt > 0) {
app._lifeUiAt = (app._lifeUiAt || 0) + dt;
if (app._lifeUiAt > 0.9) {
app._lifeUiAt = 0;
const b = u.bodies.find(x => x.id === app.selId && !x.dead);
if (b && KINDS[b.kind] && KINDS[b.kind].type === 'planet') renderInspector();
}
}
if (u._lastSave > 2.5) {
u._lastSave = 0;
saveLibrary();
}
}

function spawnPosition(u, x, y) {
const cores = allCores(u);
if (!cores.length) return { x, y };
let px = x, py = y;
for (const core of cores) {
const dx = px - core.x;
const dy = py - core.y;
const d = Math.hypot(dx, dy);
const safeD = core.radius * 2.1 + 12;
if (d >= safeD) continue;
const ang = d > 0.01 ? Math.atan2(dy, dx) : u.rng() * TAU;
px = core.x + Math.cos(ang) * safeD;
py = core.y + Math.sin(ang) * safeD;
}
return { x: px, y: py };
}

// Ближайшая звезда (объект), вокруг которой orbiting-тело летит как спутник/планета.
function nearestStarTo(u, b) {
let best = null, bestD = Infinity;
for (const s of u.bodies) {
if (s === b || s.dead) continue;
const cfg = KINDS[s.kind];
if (!cfg || cfg.type !== 'star') continue;
if (s.matter !== 'ordinary') continue;
if (s.kind === 'whiteDwarf' || s.kind === 'neutronStar' || s.kind === 'pulsar') continue;
const d = Math.hypot(s.x - b.x, s.y - b.y);
if (d < bestD) { bestD = d; best = s; }
}
return { star: best, dist: bestD };
}

// Круговая скорость вокруг объекта в точке (x, y); учитывает и скорость самого объекта.
function orbitVelocityAroundBody(u, o, x, y, extraMass = 0) {
const lv = orbitVelocityAround(u, x, y, o.x, o.y, o.mass + extraMass);
return { vx: o.vx + lv.vx, vy: o.vy + lv.vy };
}

// Круговая скорость вокруг галактики, в которой находится точка (или вокруг её спутника).
function orbitVelocityAt(u, x, y) {
const host = hostCoreAt(u, x, y);
if (host && host.secondaryCore) {
const gal = galaxyCores(u).find(c => c.b === host);
if (gal) {
const sec = (gal.g.profile || GALAXIES[gal.g.type]).secondary;
if (sec) {
const sv = secondaryVelocity(u, gal.g.profile || GALAXIES[gal.g.type], u.rng);
const lv = orbitVelocityAround(u, x, y, host.x, host.y, host.mass + (gal.g.haloMass || 0) * 0.4);
return { vx: sv.vx + lv.vx + (gal.g.vx || 0), vy: sv.vy + lv.vy + (gal.g.vy || 0) };
}
}
}
const g = galaxyOfPoint(u, x, y) || (u.galaxies && u.galaxies[0]);
if (!g) return { vx: 0, vy: 0 };
const ov = orbitVelocityInGalaxy(u, g, x - g.x, y - g.y);
return { vx: ov.vx + (g.vx || 0), vy: ov.vy + (g.vy || 0) };
}

// Задать телу устойчивую орбиту вокруг ближайшей звезды, если оно находится рядом с ней.
function attachToStarIfNear(u, b, hc) {
if (!hc) return false;
const star = (hc.core || hc.secondaryCore) ? null : hc;
if (!star) return false;
const st = nearestStarTo(u, b);
if (st.star && Math.hypot(st.star.x - b.x, st.star.y - b.y) < 120) {
const dx = b.x - st.star.x, dy = b.y - st.star.y;
const r2 = dx * dx + dy * dy;
const r = Math.sqrt(r2);
if (r < 1) return false;
const speed = Math.sqrt(G_CORE * u.gravity * st.star.mass * r2 / Math.pow(r2 + SOFT2, 1.5));
const sign = (dx * b.vy - dy * b.vx) >= 0 ? 1 : -1;
b.vx = st.star.vx + (-dy / r) * speed * sign;
b.vy = st.star.vy + (dx / r) * speed * sign;
b.aroundStar = st.star.id;
b.orbitR = r;
b.orbitPhase = Math.atan2(dy, dx);
b.orbitDir = sign;
return true;
}
return false;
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
const sx = x, sy = y;
const gal = galaxyOfPoint(u, sx, sy) || (u.galaxies && u.galaxies[0]) || null;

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
pinned: false,
pinX: 0,
pinY: 0,
pinGalaxy: null,
userMade: true,
orbitGalaxy: gal ? gal.id : undefined,
};
if (kind === 'blackHole' || kind === 'quasar') {
body.bornAt = u.simTime || 0;
body.birthRadius = cfg.radius;
}
if (kind === 'planet' || kind === 'antimatterPlanet') {
body.palette = Math.floor(u.rng() * 6);
} else if (kind === 'star') {
body.palette = Math.floor(u.rng() * 3);
}
if (velocity) {
body.vx = velocity.vx;
body.vy = velocity.vy;
} else if (cfg.type === 'planet' || cfg.type === 'small') {
// Планета/спутник/комета рядом со звездой — на круговую орбиту вокруг неё.
const nearStar = nearestStarTo(u, body);
if (nearStar.star && nearStar.dist < 120) {
attachToStarIfNear(u, body, nearStar.star);
} else {
const ov = orbitVelocityAt(u, sx, sy);
body.vx = ov.vx;
body.vy = ov.vy;
}
} else {
const ov = orbitVelocityAt(u, sx, sy);
body.vx = ov.vx;
body.vy = ov.vy;
const hc = hostCoreAt(u, sx, sy);
if (hc && hc.secondaryCore) body.secondary = true;
}
u.bodies.push(body);
addRing(u, sx, sy, cfg.radius * 3.1 + 12, cfg.c1, 0.85, 2.4);
addFlash(u, sx, sy, cfg.radius * 3.6 + 10, cfg.c2, 0.45);
addEvent(u, `Создано: ${cfg.label.toLowerCase()}`, MATTER[cfg.matter].tone);
return body;
}

// После переноса тела в режиме перемещения: оно получает устойчивую орбитальную
// скорость вокруг ближайшего массивного соседа (звезды, чёрной дыры или ядра галактики).
function settleMovedBody(u, b) {
if (!u || !b) return;
delete b.held;
delete b._outFlag;
const cfg = KINDS[b.kind];
if (!cfg) return;
b.aroundStar = undefined;
b.orbitR = undefined;
b.orbitPhase = undefined;
b.orbitDir = undefined;
delete b.orbitHole;
if (cfg.type === 'planet' || cfg.type === 'small') {
const st = nearestStarTo(u, b);
if (st.star && st.dist < 90 + st.star.radius) {
const r = st.dist;
if (r > 0.5) {
const speed = Math.sqrt(G_CORE * u.gravity * st.star.mass / r);
const dx = b.x - st.star.x, dy = b.y - st.star.y;
const sign = (dx * b.vy - dy * b.vx) >= 0 ? 1 : -1;
b.vx = st.star.vx + (-dy / r) * speed * sign;
b.vy = st.star.vy + (dx / r) * speed * sign;
b.aroundStar = st.star.id;
b.orbitR = r;
b.orbitPhase = Math.atan2(dy, dx);
b.orbitDir = sign;
b.orbitGalaxy = b.orbitGalaxy || (galaxyOfBody(u, st.star) || {}).id;
return;
}
}
}
let host = null, best = Infinity;
for (const o of u.bodies) {
if (o === b || o.dead || o.mass < 0.05) continue;
const d = Math.hypot(o.x - b.x, o.y - b.y);
if (d < best) { best = d; host = o; }
}
if (host && best < 90 + host.radius) {
const rel = orbitVelocityAround(u, b.x - host.x, b.y - host.y, 0, 0, host.mass);
b.vx = host.vx + rel.vx;
b.vy = host.vy + rel.vy;
if (host.core) b.orbitGalaxy = (galaxyOfBody(u, host) || {}).id || b.orbitGalaxy;
} else {
const ov = orbitVelocityAt(u, b.x, b.y);
b.vx = ov.vx;
b.vy = ov.vy;
const g = galaxyOfPoint(u, b.x, b.y);
if (g) b.orbitGalaxy = g.id;
}
}

function regenerateUniverse(u) {
if (!u) return;
const keepCount = clamp((u.galaxies || []).length || 1, 1, 3);
u.seed = Math.floor(Math.random() * 0x7fffffff);
u.updatedAt = Date.now();
u.rng = mulberry32(u.seed);
buildGalaxy(u);
for (let i = 1; i < keepCount; i++) {
spawnExtraGalaxy(u, { auto: false, sizeKind: 'm' });
}
if (keepCount > 1) setupExtraOrbits(u);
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
// Рисует задник одной галактики в её собственных координатах (начало — центр галактики).
function drawGalaxyShape(u, g, now, visual) {
const p = (g.profile || GALAXIES[g.type] || u.profile);
const R = g.extent || p.extent || p.radius;
const phase = u.simTime || 0;
const type = g.type;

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
const sec = p.secondary || null;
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
if (type === 'interacting' && sec && Math.hypot(x - 0.16 * sec.x, y - 0.16 * sec.y) < 30) continue;
const size = RR * (0.056 + 0.032 * Math.sin(Math.PI * t)) * (0.85 + 0.3 * jitter(s * 3.7 + arm * 11.3 + (g.seed % 97)));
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
const blobs = (visual && visual.blobs) || [];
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

const coreB = u.bodies && u.bodies.find(b => b.id === g.coreId);
const cr = coreB ? coreB.radius : (p.coreRadius || 21);
const bx = coreB ? coreB.x - (g.x || 0) : 0;
const by = coreB ? coreB.y - (g.y || 0) : 0;
const bloom = ctx.createRadialGradient(bx, by, cr * 0.4, bx, by, cr * 6.2);
bloom.addColorStop(0, hexToRgba(p.color1, 0.13));
bloom.addColorStop(0.4, hexToRgba(p.color2, 0.05));
bloom.addColorStop(1, 'rgba(0,0,0,0)');
ctx.fillStyle = bloom;
ctx.beginPath();
ctx.arc(bx, by, cr * 6.2, 0, TAU);
ctx.fill();
}

function drawGalaxyBackdrop(u, now) {
const gs = (u.galaxies && u.galaxies.length) ? u.galaxies : [{
id: 'g0', type: u.type, x: 0, y: 0, extent: u.extent || 360, seed: u.seed || 1,
profile: u.profile || GALAXIES[u.type] || GALAXIES.spiral,
}];
const visuals = (u.visual && u.visual.galaxies) || [];
ctx.save();
ctx.globalCompositeOperation = 'lighter';
for (let i = 0; i < gs.length; i++) {
const g = gs[i];
const vis = visuals[i] || (visuals.find(v => v && Math.abs(v.x - (g.x || 0)) < 1 && Math.abs(v.y - (g.y || 0)) < 1));
ctx.save();
ctx.translate(g.x || 0, g.y || 0);
drawGalaxyShape(u, g, now, vis);
ctx.restore();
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

function drawWhiteHoleBody(u, b, now, c1, c2, alpha) {
const r = b.radius;
const phase = b.phase || 0;
const puls = 1 + Math.sin(now * 2.4 + phase) * 0.05;
const fade = b.life > 0 ? clamp(1 - (b.age || 0) / Math.max(1, b.life), 0, 1) : 1;
const angle = 0.2 + Math.sin(now * 0.3 + phase) * 0.04;

ctx.save();
ctx.globalCompositeOperation = 'lighter';

// Голубое сияние — белая дыра выбрасывает энергию наружу.
const haloR = r * (5.2 + 2.4 * fade) * puls;
const halo = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, haloR);
halo.addColorStop(0, `rgba(190,235,255,${0.4 * alpha})`);
halo.addColorStop(0.3, `rgba(90,180,255,${0.26 * alpha})`);
halo.addColorStop(0.65, `rgba(50,140,255,${0.1 * alpha})`);
halo.addColorStop(1, 'rgba(40,120,255,0)');
ctx.fillStyle = halo;
ctx.beginPath();
ctx.arc(0, 0, haloR, 0, TAU);
ctx.fill();

// Голубой аккреционный диск: слоистые голубые кольца вокруг горизонта.
ctx.save();
ctx.rotate(angle + now * 0.05);
const layers = 3;
for (let L = 0; L < layers; L++) {
const dr = r * (2.3 + L * 0.5) * puls;
const ry = dr * (0.3 + L * 0.045);
const lw = r * (0.5 - L * 0.12);
const lg = ctx.createLinearGradient(-dr, 0, dr, 0);
lg.addColorStop(0, 'rgba(20,90,255,0)');
lg.addColorStop(0.16, 'rgba(40,130,255,0.55)');
lg.addColorStop(0.42, 'rgba(90,190,255,0.9)');
lg.addColorStop(0.55, 'rgba(200,240,255,0.95)');
lg.addColorStop(0.76, 'rgba(70,165,255,0.55)');
lg.addColorStop(1, 'rgba(20,90,255,0)');
ctx.strokeStyle = lg;
ctx.globalAlpha = (0.66 - L * 0.13) * alpha;
ctx.lineWidth = Math.max(0.8, lw);
ctx.beginPath();
ctx.ellipse(0, 0, dr, ry, 0, 0, TAU);
ctx.stroke();
}
ctx.restore();

// Расходящиеся лучи-выбросы (голубые).
ctx.save();
ctx.rotate(now * 0.35 + phase);
for (let k = 0; k < 8; k++) {
const ang = k * (TAU / 8) + phase;
const len = r * (3.4 + 2.6 * fade) * (0.8 + 0.2 * Math.sin(now * 3 + k));
const ray = ctx.createLinearGradient(0, 0, Math.cos(ang) * len, Math.sin(ang) * len);
ray.addColorStop(0, `rgba(120,210,255,${0.5 * alpha})`);
ray.addColorStop(1, 'rgba(60,150,255,0)');
ctx.strokeStyle = ray;
ctx.lineWidth = Math.max(1, r * 0.14);
ctx.lineCap = 'round';
ctx.beginPath();
ctx.moveTo(0, 0);
ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
ctx.stroke();
}
ctx.restore();

// Частицы, летящие от центра.
for (let k = 0; k < 7; k++) {
const ang = phase + k * 1.9 + now * 0.6;
const rr = r * (1.5 + ((now * 0.9 + k * 0.37) % 1) * 3.2);
ctx.fillStyle = k % 2 ? 'rgba(210,244,255,0.85)' : 'rgba(90,185,255,0.7)';
ctx.beginPath();
ctx.arc(Math.cos(ang) * rr, Math.sin(ang) * rr, 1.2, 0, TAU);
ctx.fill();
}

// Светящееся ядро.
ctx.globalCompositeOperation = 'source-over';
ctx.globalAlpha = alpha * (0.6 + 0.4 * fade);
const core = ctx.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.05, 0, 0, r * 1.05);
core.addColorStop(0, '#ffffff');
core.addColorStop(0.45, '#dcf4ff');
core.addColorStop(0.8, '#7dcbff');
core.addColorStop(1, '#3f9cff');
ctx.fillStyle = core;
ctx.beginPath();
ctx.arc(0, 0, r, 0, TAU);
ctx.fill();

// Передняя дуга голубого диска поверх горизонта.
ctx.globalCompositeOperation = 'lighter';
ctx.save();
ctx.rotate(angle + now * 0.05);
const dr2 = r * 2.6 * puls;
const lip = ctx.createLinearGradient(-dr2, 0, dr2, 0);
lip.addColorStop(0, 'rgba(20,90,255,0)');
lip.addColorStop(0.35, 'rgba(70,170,255,0.7)');
lip.addColorStop(0.57, 'rgba(215,244,255,0.9)');
lip.addColorStop(0.8, 'rgba(80,170,255,0.5)');
lip.addColorStop(1, 'rgba(20,90,255,0)');
ctx.strokeStyle = lip;
ctx.globalAlpha = 0.5 * alpha;
ctx.lineWidth = Math.max(0.8, r * 0.2);
ctx.beginPath();
ctx.ellipse(0, 0, dr2, dr2 * 0.288, 0, 0.08, Math.PI - 0.08);
ctx.stroke();
ctx.restore();

ctx.globalAlpha = alpha;
ctx.strokeStyle = `rgba(190,235,255,${0.9 * alpha})`;
ctx.lineWidth = Math.max(1.1, r * 0.08);
ctx.beginPath();
ctx.arc(0, 0, r + Math.max(1.2, r * 0.07), 0, TAU);
ctx.stroke();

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
ctx.fillStyle = clothPattern(c1, c2, 4);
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

if (b.kind === 'whiteHole') {
drawWhiteHoleBody(u, b, now, c1, c2, alpha);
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

// Реалистичная планета: только на ПК/Windows (REALISTIC_GFX). На Android рисуется
// прежняя облегчённая «тканевая» планета.
if (REALISTIC_GFX && type === 'planet') {
drawRealisticPlanet(u, b, now, c1, c2, alpha);
if (Array.isArray(b.lifeList) && b.lifeList.length) drawPlanetLife(b, now, alpha);
ctx.restore();
ctx.restore();
return;
}

// Ядро тела.
ctx.globalCompositeOperation = 'source-over';
ctx.globalAlpha = alpha;

// Материя изображается не однотонным кругом, а «тканью»: основная заливка
// сохраняет форму тела, поверх которой лежит переплетение нитей.
if (b.kind === 'asteroid') {
drawIrregularBody(r, hashStr(b.id || 'ast'));
const ag = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0.2, 0, 0, r * 1.05);
ag.addColorStop(0, c1);
ag.addColorStop(0.6, c2);
ag.addColorStop(1, '#2c2824');
ctx.fillStyle = ag;
ctx.fill();
ctx.fillStyle = clothPattern(c1, c2, hashStr(b.id || 'ast'));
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
ctx.fillStyle = clothPattern(c1, '#2a1c63', 2);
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
ctx.fillStyle = clothPattern('#ffffff', c2, 3);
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
// Тканевая фактура поверх светотени.
ctx.fillStyle = clothPattern(c1, c2, 1);
ctx.fill();
const weave = ctx.createRadialGradient(-r * 0.34, -r * 0.36, r * 0.04, 0, 0, r * 1.04);
weave.addColorStop(0, 'rgba(255,255,255,0.2)');
weave.addColorStop(0.3, 'rgba(255,255,255,0.02)');
weave.addColorStop(0.62, 'rgba(0,0,0,0)');
weave.addColorStop(1, 'rgba(0,0,0,0.34)');
ctx.fillStyle = weave;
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

// Жизнь на планете: вокруг планеты кольцом видны обитатели.
if (type === 'planet' && Array.isArray(b.lifeList) && b.lifeList.length) {
drawPlanetLife(b, now, alpha);
}

ctx.restore();
ctx.restore();
}

// Обитатели планеты: живые существа кружат по кольцу вокруг неё, их число отражает популяцию.
function drawPlanetLife(b, now, alpha) {
const r = b.radius;
const bio = [];
for (const sp of b.lifeList) {
const spc = speciesFor(sp.id);
if (!spc || sp.pop <= 0.04) continue;
const n = clamp(Math.round(sp.pop), 1, 8);
for (let i = 0; i < n; i++) bio.push({ spc, i, n, phase: (sp.id.charCodeAt(0) + i * 1.7) });
}
if (!bio.length) return;
ctx.save();
ctx.globalCompositeOperation = 'lighter';
const orbitR = r * 1.9 + 3;
for (const it of bio) {
const sp = it.spc;
const ang = now * (0.5 + sp.size * 0.22) * (it.i % 2 ? 1 : -1) + it.phase + it.i * (TAU / it.n);
const rad = orbitR * (0.82 + 0.28 * jitter(it.phase * 3.3 + it.i));
const x = Math.cos(ang) * rad;
const y = Math.sin(ang) * rad * 0.55;
const sz = Math.max(1.1, r * 0.2 * sp.size);
const tw = 0.72 + 0.28 * Math.sin(now * 3 + it.phase);
// Ореол и тельце: у каждого вида свой цвет.
ctx.fillStyle = hexToRgba(sp.c, 0.2 * alpha * tw);
ctx.beginPath();
ctx.arc(x, y, sz * 2.4, 0, TAU);
ctx.fill();
ctx.fillStyle = hexToRgba(sp.c, 0.95 * alpha * tw);
ctx.beginPath();
ctx.arc(x, y, sz, 0, TAU);
ctx.fill();
// Заострённый «хвостик-ориентир» — движение вокруг планеты.
ctx.strokeStyle = hexToRgba(sp.c, 0.7 * alpha);
ctx.lineWidth = Math.max(0.8, sz * 0.42);
ctx.beginPath();
ctx.moveTo(x, y);
ctx.lineTo(x - Math.sin(ang) * sz * 2.2 * (it.i % 2 ? 1 : -1), y + Math.cos(ang) * sz * 1.3 * (it.i % 2 ? 1 : -1));
ctx.stroke();
}
ctx.restore();
}

// Реалистичная планета в космосе (только ПК/Windows): свет от ближайшей звезды,
// континенты, облака, терминатор и атмосферный ореол. На Android не вызывается.
function drawRealisticPlanet(u, b, now, c1, c2, alpha) {
const r = b.radius;
const seed = hashStr(b.id || 'planet');
let lx = -0.45, ly = -0.45;
if (u && Array.isArray(u.bodies)) {
let best = null, bestD = Infinity;
for (const o of u.bodies) {
if (o === b || o.dead || o.matter !== 'ordinary') continue;
const oc = KINDS[o.kind];
if (!oc || oc.type !== 'star') continue;
const d = Math.hypot(o.x - b.x, o.y - b.y);
if (d < bestD) { bestD = d; best = o; }
}
if (best) {
const d = bestD || 1;
lx = (best.x - b.x) / d;
ly = (best.y - b.y) / d;
}
}
const hx = lx * r * 0.42, hy = ly * r * 0.42;

ctx.save();
ctx.globalCompositeOperation = 'source-over';
ctx.globalAlpha = alpha;

// Атмосферный ореол.
ctx.save();
ctx.globalCompositeOperation = 'lighter';
const atmo = ctx.createRadialGradient(0, 0, r * 0.92, 0, 0, r * 1.42);
atmo.addColorStop(0, hexToRgba(c2, 0.34));
atmo.addColorStop(0.4, hexToRgba(c2, 0.16));
atmo.addColorStop(1, hexToRgba(c2, 0));
ctx.fillStyle = atmo;
ctx.beginPath();
ctx.arc(0, 0, r * 1.42, 0, TAU);
ctx.fill();
ctx.restore();

// Освещённый шар.
const base = ctx.createRadialGradient(hx, hy, r * 0.08, 0, 0, r * 1.02);
base.addColorStop(0, '#ffffff');
base.addColorStop(0.14, c1);
base.addColorStop(0.58, c2);
base.addColorStop(1, mixHex(c2, '#05060f', 0.6));
ctx.fillStyle = base;
ctx.beginPath();
ctx.arc(0, 0, r, 0, TAU);
ctx.fill();

// Континенты, облачные полосы и терминатор внутри диска.
ctx.save();
ctx.beginPath();
ctx.arc(0, 0, r * 0.995, 0, TAU);
ctx.clip();
// Тканевая фактура поверхности, чтобы планета не выглядела плоским градиентом.
ctx.globalAlpha = alpha * 0.4;
ctx.fillStyle = clothPattern(c1, c2, 1);
ctx.fillRect(-r - 1, -r - 1, r * 2 + 2, r * 2 + 2);
ctx.globalAlpha = alpha;
for (let i = 0; i < 7; i++) {
const ang = jitter(seed + i * 2.7) * TAU;
const rad = Math.sqrt(jitter(seed + i * 5.1)) * r * 0.82;
const cxp = Math.cos(ang) * rad;
const cyp = Math.sin(ang) * rad;
const rw = r * (0.14 + jitter(seed + i * 7.3) * 0.26);
const rh = rw * (0.55 + jitter(seed + i * 3.3) * 0.5);
const col = mixHex(c2, i % 2 ? '#e6d5a8' : '#2c4a34', 0.42);
ctx.fillStyle = hexToRgba(col, 0.42);
ctx.beginPath();
ctx.ellipse(cxp, cyp, rw, rh, jitter(seed + i) * Math.PI, 0, TAU);
ctx.fill();
}
const drift = (now || 0) * 0.02;
for (let i = 0; i < 5; i++) {
const ang = seed * 0.01 + i * 1.3 + drift;
const cxp = Math.cos(ang) * r * (0.2 + jitter(seed + i * 4.4) * 0.55);
const cyp = Math.sin(ang * 1.7) * r * 0.5;
ctx.strokeStyle = 'rgba(255,255,255,0.22)';
ctx.lineWidth = r * (0.07 + jitter(seed + i * 6.1) * 0.08);
ctx.lineCap = 'round';
ctx.beginPath();
ctx.ellipse(cxp, cyp, r * (0.3 + jitter(seed + i * 2.9) * 0.35), r * 0.14, ang, 0, Math.PI);
ctx.stroke();
}
const term = ctx.createLinearGradient(lx * r, ly * r, -lx * r * 1.05, -ly * r * 1.05);
term.addColorStop(0, 'rgba(0,0,0,0)');
term.addColorStop(0.45, 'rgba(0,0,0,0)');
term.addColorStop(0.72, 'rgba(2,4,14,0.55)');
term.addColorStop(1, 'rgba(1,2,8,0.9)');
ctx.fillStyle = term;
ctx.fillRect(-r - 2, -r - 2, r * 2 + 4, r * 2 + 4);
ctx.restore();

// Свет на освещённой кромке.
ctx.save();
ctx.globalCompositeOperation = 'lighter';
const rimAng = Math.atan2(ly, lx);
ctx.strokeStyle = hexToRgba(c1, 0.85);
ctx.lineWidth = Math.max(1, r * 0.08);
ctx.beginPath();
ctx.arc(0, 0, r * 0.97, rimAng - 1.15, rimAng + 1.15);
ctx.stroke();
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
if (app.mode !== 'universe' || app.modalOpen || app.tool !== 'create' || !u || !u.view) return;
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

// В режиме перемещения подсвечиваем тело, которое сейчас тащат.
if (app.moveDrag) {
const mv = u.bodies.find(b => b.id === app.moveDrag.id && !b.dead);
if (mv) drawSelection(u, mv, now, true);
}

drawGhost(u);
drawLifeCursor(u, now);
drawOrbitArrow(u);

ctx.restore();
drawVignette();
}

// Стрелка-вектор будущего импульса в режиме «Импульс».
function drawOrbitArrow(u) {
if (app.tool !== 'orbit' || app.modalOpen || !u || !u.view) return;
let body = null, ex = 0, ey = 0;
if (app.orbitDrag) {
body = u.bodies.find(b => b.id === app.orbitDrag.id && !b.dead);
if (!body) return;
const z = u.view.zoom;
ex = (app.orbitDrag.curX - app.orbitDrag.sx) / z;
ey = (app.orbitDrag.curY - app.orbitDrag.sy) / z;
} else if (app.pointer.overCanvas) {
const hit = bodyAtScreen(u, app.pointer.x, app.pointer.y);
if (!hit || hit.fixed || hit.core) return;
body = hit;
ex = 0;
ey = 0;
} else return;
const z = u.view.zoom;
ctx.save();
ctx.translate(body.x, body.y);
const r = Math.max(body.radius, 6 / z);
ctx.strokeStyle = 'rgba(159,230,255,0.9)';
ctx.lineWidth = 1.6 / z;
ctx.setLineDash([5 / z, 4 / z]);
ctx.beginPath();
ctx.arc(0, 0, r * 1.5 + 4 / z, 0, TAU);
ctx.stroke();
ctx.setLineDash([]);
if (ex || ey) {
const k = 2.2;
const tox = ex * k * 0.55;
const toy = ey * k * 0.55;
ctx.strokeStyle = 'rgba(159,230,255,0.95)';
ctx.lineWidth = 2.4 / z;
ctx.beginPath();
ctx.moveTo(0, 0);
ctx.lineTo(tox, toy);
ctx.stroke();
const ang = Math.atan2(toy, tox);
const head = 10 / z;
ctx.fillStyle = 'rgba(159,230,255,0.95)';
ctx.beginPath();
ctx.moveTo(tox, toy);
ctx.lineTo(tox - Math.cos(ang - 0.5) * head, toy - Math.sin(ang - 0.5) * head);
ctx.lineTo(tox - Math.cos(ang + 0.5) * head, toy - Math.sin(ang + 0.5) * head);
ctx.closePath();
ctx.fill();
}
ctx.restore();
}

// Курсор режима «Жизнь»: показывает планируемую планету и вид живности.
function drawLifeCursor(u, now) {
if (app.tool !== 'life' || app.modalOpen || !u || !u.view) return;
const sp = speciesFor(app.species) || PLANET_SPECIES[0];
let wx, wy, planet = null;
if (app.lifeDrag) {
planet = u.bodies.find(b => b.id === app.lifeDrag.targetId && !b.dead) || null;
if (planet) { wx = planet.x; wy = planet.y; }
} else if (app.pointer.overCanvas) {
const w = screenToWorld(u, app.pointer.x, app.pointer.y);
const hit = bodyAtScreen(u, app.pointer.x, app.pointer.y);
if (hit && KINDS[hit.kind] && KINDS[hit.kind].type === 'planet' && hit.matter === 'ordinary') {
planet = hit; wx = hit.x; wy = hit.y;
} else {
wx = w.x; wy = w.y;
}
} else {
return;
}
const z = u.view.zoom;
ctx.save();
ctx.translate(wx, wy);
ctx.globalAlpha = 0.95;
const rr = planet ? Math.max(planet.radius * 1.7 + 5 / z, 16 / z) : Math.max(14 / z, 8);
ctx.strokeStyle = planet ? hexToRgba(sp.c, 0.9) : hexToRgba(sp.c, 0.45);
ctx.lineWidth = 1.5 / z;
ctx.setLineDash([5 / z, 4 / z]);
ctx.beginPath();
ctx.arc(0, 0, rr, 0, TAU);
ctx.stroke();
ctx.setLineDash([]);
if (planet) {
// Образец вида-обитателя рядом с планетой.
ctx.fillStyle = hexToRgba(sp.c, 0.9);
ctx.beginPath();
ctx.arc(rr + 10 / z, -rr * 0.4 + Math.sin(now * 3) * 3 / z, Math.max(2.4 / z, 2.2), 0, TAU);
ctx.fill();
}
ctx.globalAlpha = 0.95;
const fs = clamp(12 / z, 13, 32);
ctx.font = `600 ${fs}px "Segoe UI", sans-serif`;
ctx.textAlign = 'left';
ctx.fillStyle = hexToRgba(sp.c, 0.95);
ctx.fillText(planet ? sp.label : 'Наведите на планету', rr + 10 / z, -rr - 6 / z);
ctx.restore();
}

// ────────────────────────────────────────────────────────────────
// Прогресс игрока: кристаллы, ракета, экипировка и инструменты
// ────────────────────────────────────────────────────────────────
const PROGRESS_KEY = 'gigatool-black-hole-universes-progress-v1';

const ROCKET_PARTS = [
{
id: 'hull', label: 'Корпус', icon: '🛸', max: 3, costs: [60, 140, 280],
bonus: ['Базовый корпус: скорость 300, топливо 100', 'Укреплённый корпус: скорость 380 (+25% топлива)', 'Корпус «Титан»: скорость 460 (+50% топлива)'],
desc: 'Определяет скорость полёта и запас топлива.',
},
{
id: 'engine', label: 'Двигатель', icon: '🔥', max: 3, costs: [50, 120, 240],
bonus: ['Ионный двигатель: тяга 1.0', 'Плазменный двигатель: тяга +35%', 'Кварковый двигатель: тяга +80%'],
desc: 'Разгон и торможение в космосе.',
},
{
id: 'shield', label: 'Защитный щит', icon: '🛡', max: 3, costs: [50, 120, 240],
bonus: ['Щит 1 уровня: +1 броня', 'Щит 2 уровня: +3 брони', 'Щит 3 уровня: +6 брони'],
desc: 'Поглощает столкновения с астероидами и дырами.',
},
{
id: 'tank', label: 'Топливный бак', icon: '⛽', max: 3, costs: [40, 100, 200],
bonus: ['Стандартный бак: 100 топлива', 'Увеличенный бак: +60 топлива', 'Сверхбак: +150 топлива'],
desc: 'Запас топлива для манёвров.',
},
{
id: 'drill', label: 'Бур', icon: '⛏', max: 3, costs: [40, 100, 200],
bonus: ['Ручной бур: +1 кристалл за жилу', 'Электрический бур: +2 кристалла', 'Плазменный бур: +3 кристалла'],
desc: 'Добывает больше кристаллов из жил на поверхности планеты.',
},
{
id: 'axe', label: 'Топор лесоруба', icon: '🪓', max: 3, costs: [30, 80, 160],
bonus: ['Ручной топор: 4 древесины с дерева', 'Стальной топор: 7 древесины', 'Титановый топор: 12 древесины'],
desc: 'Сколько древесины даёт одно срубленное дерево.',
},
{
id: 'suit', label: 'Скафандр', icon: '🧑‍🚀', max: 3, costs: [40, 100, 200],
bonus: ['Скафандр: обычная скорость', 'Усиленный скафандр: +15% скорости ходьбы', 'Скафандр «Атлас»: +30% скорости'],
desc: 'Скорость передвижения игрока на планете.',
},
];

const ROCKET_PART_IDS = ROCKET_PARTS.map(p => p.id);

function defaultProgress() {
const parts = {};
for (const p of ROCKET_PARTS) parts[p.id] = 0;
return { crystals: 0, wood: 0, money: 0, food: 0, rentDue: 1, rentNextAt: 0, lastSalaryAt: 0, parts, built: false };
}

let playerProgress = loadPlayerProgress();

function loadPlayerProgress() {
try {
const raw = JSON.parse(window.localStorage.getItem(PROGRESS_KEY) || 'null');
const def = defaultProgress();
if (!raw || typeof raw !== 'object') return def;
def.crystals = isFiniteNum(raw.crystals) ? Math.max(0, Math.floor(raw.crystals)) : 0;
def.wood = isFiniteNum(raw.wood) ? Math.max(0, Math.floor(raw.wood)) : 0;
def.money = isFiniteNum(raw.money) ? Math.max(0, Math.floor(raw.money)) : 0;
def.food = isFiniteNum(raw.food) ? Math.max(0, Math.floor(raw.food)) : 0;
def.rentDue = isFiniteNum(raw.rentDue) ? clamp(Math.floor(raw.rentDue), 0, 999) : def.rentDue;
def.rentNextAt = isFiniteNum(raw.rentNextAt) ? raw.rentNextAt : 0;
def.lastSalaryAt = isFiniteNum(raw.lastSalaryAt) ? raw.lastSalaryAt : 0;
def.built = !!raw.built;
if (raw.parts && typeof raw.parts === 'object') {
for (const id of ROCKET_PART_IDS) {
const v = raw.parts[id];
def.parts[id] = isFiniteNum(v) ? clamp(Math.round(v), 0, 3) : 0;
}
}
return def;
} catch (err) {
return defaultProgress();
}
}

function savePlayerProgress() {
try {
window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(playerProgress));
} catch (err) {
/* хранилище недоступно — прогресс держится в памяти */
}
refreshRocketUI();
}

function refreshSaplingHud() {
if (!el.planetSaplings) return;
const g = app.planetGame;
el.planetSaplings.textContent = String(g ? (g.saplingStock || 0) : 0);
}

function refreshRocketUI() {
if (el.menuCrystalCount) el.menuCrystalCount.textContent = String(playerProgress.money);
if (el.planetScore) el.planetScore.textContent = String(playerProgress.crystals);
if (el.planetMoney) el.planetMoney.textContent = String(playerProgress.money);
if (el.appVersionBadge) el.appVersionBadge.textContent = 'v' + APP_VERSION;
refreshApartmentStats();
if (el.planetToolNone) {
const hands = app.planetGame && app.planetGame.tools === 'hands';
el.planetToolNone.classList.toggle('active', !!hands);
el.planetToolNone.setAttribute('aria-pressed', String(!!hands));
}
if (el.planetToolTree) {
const tree = app.planetGame && app.planetGame.tools === 'tree';
el.planetToolTree.classList.toggle('active', !!tree);
el.planetToolTree.setAttribute('aria-pressed', String(!!tree));
}
if (el.liftOffBtn) el.liftOffBtn.textContent = playerProgress.built ? 'Взлёт на ракете' : 'Нужна ракета';
if (el.homeBtn) el.homeBtn.classList.toggle('hidden', !!(app.planetGame && app.planetGame.isEarth));
}

function addCrystals(n) {
const v = Math.max(0, Math.round(n));
if (!v) return 0;
playerProgress.crystals += v;
savePlayerProgress();
return v;
}

function addMoney(n) {
const v = Math.max(0, Math.round(n));
if (!v) return 0;
playerProgress.money = (playerProgress.money || 0) + v;
savePlayerProgress();
return v;
}

function refreshApartmentStats() {
if (el.aptCrystals) el.aptCrystals.textContent = String(playerProgress.crystals);
if (el.aptMoney) el.aptMoney.textContent = String(playerProgress.money || 0);
if (el.aptWood) el.aptWood.textContent = String(playerProgress.wood || 0);
if (el.aptFood) el.aptFood.textContent = String(playerProgress.food || 0);
if (el.aptRent) el.aptRent.textContent = String(playerProgress.rentDue || 0);
if (el.aptPayRentBtn) {
const due = Math.max(0, Math.floor(playerProgress.rentDue || 0));
el.aptPayRentBtn.textContent = due > 0 ? 'Оплатить квартплату (' + due + ' \u2726)' : 'Квартплата оплачена';
el.aptPayRentBtn.disabled = due <= 0;
}
}

function tickRent() {
const now = Date.now();
if (!playerProgress.rentNextAt) { playerProgress.rentNextAt = now + RENT_PERIOD_MS; savePlayerProgress(); return false; }
if (now < playerProgress.rentNextAt) return false;
const periods = Math.floor((now - playerProgress.rentNextAt) / RENT_PERIOD_MS) + 1;
playerProgress.rentDue = Math.min(RENT_MAX, (playerProgress.rentDue || 0) + periods * RENT_COST);
playerProgress.rentNextAt += periods * RENT_PERIOD_MS;
savePlayerProgress();
refreshApartmentStats();
return true;
}

function payRent() {
const due = Math.max(0, Math.floor(playerProgress.rentDue || 0));
if (due <= 0) return 'paid';
if ((playerProgress.crystals || 0) < due) return 'no-crystals';
playerProgress.crystals -= due;
playerProgress.rentDue = 0;
savePlayerProgress();
refreshApartmentStats();
return 'ok';
}

const SHOP_ITEMS = [
{ id: 'food1', label: 'Продукты (1 шт.)', icon: '\ud83e\udd6b', price: 25, food: 1, desc: 'Пополняет холодильник на 1 еду.' },
{ id: 'food3', label: 'Набор продуктов (3 шт.)', icon: '\ud83d\uded2', price: 60, food: 3, desc: 'Три порции еды для дома.' },
];

function buyShopItem(id) {
const it = SHOP_ITEMS.find(x => x.id === id);
if (!it) return false;
if ((playerProgress.money || 0) < it.price) return false;
playerProgress.money -= it.price;
playerProgress.food = (playerProgress.food || 0) + (it.food || 0);
savePlayerProgress();
refreshApartmentStats();
return true;
}

function renderShopModal() {
const rows = SHOP_ITEMS.map(it => {
const can = (playerProgress.money || 0) >= it.price;
return '<div class="rocket-row">'
+ '<div class="rocket-row-icon">' + it.icon + '</div>'
+ '<div class="rocket-row-info"><div class="rocket-row-name">' + esc(it.label) + '</div><div class="rocket-row-desc">' + esc(it.desc) + ' \u00b7 Цена: ' + it.price + ' \u20bd</div></div>'
+ '<div class="rocket-row-actions"><button class="btn' + (can ? ' primary' : ' ghost') + '" type="button" data-shop-buy="' + it.id + '"' + (can ? '' : ' disabled') + '>Купить за ' + it.price + ' \u20bd</button></div>'
+ '</div>';
}).join('');
const html = '<div class="modal-head"><div><div class="eyebrow">Город · Магазин</div><h2 id="modalTitle">Магазин</h2><p>Покупки оплачиваются деньгами (\u20bd). Деньги выдают на работе в городе, а кристаллами оплачивают квартплату.</p></div><button class="x-btn" type="button" data-modal-close aria-label="Закрыть окно">\u00d7</button></div>'
+ '<div class="rocket-panel"><div class="rocket-wallet"><span>Деньги: <b>' + (playerProgress.money || 0) + ' \u20bd</b></span><span>Еда в холодильнике: <b>' + (playerProgress.food || 0) + '</b></span></div>'
+ rows
+ '<div class="modal-actions"><button class="btn ghost" type="button" data-modal-close>Закрыть</button></div></div>';
openModal(html, {
labelledBy: 'modalTitle',
setup(card) {
card.addEventListener('click', e => {
const btn = e.target.closest('[data-shop-buy]');
if (!btn) return;
if (buyShopItem(btn.dataset.shopBuy)) {
closeModal();
renderShopModal();
}
});
},
});
}

function openShopModal() {
if (app.modalOpen) closeModal();
renderShopModal();
}

function collectSalary(g) {
const now = Date.now();
const left = SALARY_COOLDOWN - (now - (playerProgress.lastSalaryAt || 0));
if (left > 0) {
g._toast = { text: 'Работа: перерыв, зарплата через ' + Math.ceil(left / 1000) + ' с', until: g.time + 2.2 };
return false;
}
playerProgress.lastSalaryAt = now;
addMoney(SALARY_AMOUNT);
g._toast = { text: 'Зарплата получена: +' + SALARY_AMOUNT + ' \u20bd', until: g.time + 2.8 };
return true;
}

function rocketStats() {
const p = playerProgress.parts;
return {
speed: 300 + (p.hull >= 2 ? 80 : 0) + (p.hull >= 3 ? 80 : 0),
fuelMax: 100 + (p.hull >= 3 ? 25 : 0) + (p.tank >= 2 ? 60 : 0) + (p.tank >= 3 ? 90 : 0),
thrust: 1 + (p.engine === 1 ? 0 : 0) + (p.engine >= 2 ? 0.35 : 0) + (p.engine >= 3 ? 0.45 : 0),
shield: p.shield === 1 ? 1 : p.shield === 2 ? 3 : p.shield >= 3 ? 6 : 0,
drill: p.drill >= 3 ? 3 : p.drill === 2 ? 2 : 1,
axe: p.axe >= 3 ? 12 : p.axe === 2 ? 7 : p.axe >= 1 ? 4 : 2,
walk: p.suit >= 3 ? 1.3 : p.suit === 2 ? 1.15 : 1,
};
}

function partCost(id) {
const part = ROCKET_PARTS.find(p => p.id === id);
if (!part) return Infinity;
const lvl = playerProgress.parts[id] || 0;
return lvl >= part.max ? Infinity : part.costs[lvl];
}

function buyRocketPart(id) {
const part = ROCKET_PARTS.find(p => p.id === id);
if (!part) return false;
const lvl = playerProgress.parts[id] || 0;
if (lvl >= part.max) return false;
const cost = partCost(id);
if ((playerProgress.money || 0) < cost) return false;
playerProgress.money -= cost;
playerProgress.parts[id] = lvl + 1;
if (!playerProgress.built) playerProgress.built = true;
savePlayerProgress();
return true;
}

function renderRocketModal() {
const stats = rocketStats();
const wallet = '<div class="rocket-wallet"><span>Деньги: <b>' + (playerProgress.money || 0) + ' \u20bd</b></span><span>Кристаллы (на квартплату): <b>' + playerProgress.crystals + '</b></span><span>Древесина: <b>' + playerProgress.wood + '</b></span><span>Статус: <b>' + (playerProgress.built ? 'ракета построена' : 'не построена') + '</b></span></div>';
const rows = ROCKET_PARTS.map(part => {
const lvl = playerProgress.parts[part.id] || 0;
const cost = partCost(part.id);
const maxed = lvl >= part.max;
const bonus = maxed ? part.bonus[part.max - 1] : (lvl > 0 ? part.bonus[lvl] : part.bonus[0]);
const next = maxed ? 'Максимум' : 'Улучшить за ' + cost + ' \u20bd';
return '<div class="rocket-row">'
+ '<div class="rocket-row-icon">' + part.icon + '</div>'
+ '<div class="rocket-row-info">'
+ '<div class="rocket-row-name">' + esc(part.label) + ' · ур. ' + lvl + '/' + part.max + '</div>'
+ '<div class="rocket-row-desc">' + esc(bonus) + '</div>'
+ '</div>'
+ '<div class="rocket-row-actions">'
+ '<button class="btn' + (maxed ? ' ghost' : ' primary') + '" type="button" data-upgrade="' + part.id + '"' + (maxed || (playerProgress.money || 0) < cost ? ' disabled' : '') + '>' + esc(next) + '</button>'
+ '</div>'
+ '</div>';
}).join('');
const html = '<div class="modal-head">'
+ '<div>'
+ '<div class="eyebrow">Ангар</div>'
+ '<h2 id="modalTitle">Ракета и экипировка</h2>'
+ '<p>Улучшения ракеты и снаряжения покупаются за деньги (\u20bd): их выдают на работе в городе на Земле. Кристаллы идут на квартплату в своём доме; древесину можно обменять на кристаллы в лесопилке (10 древесины = 1 кристалл). На построенной ракете можно летать по космосу и садиться на планеты.</p>'
+ '</div>'
+ '<button class="x-btn" type="button" data-modal-close aria-label="Закрыть окно">×</button>'
+ '</div>'
+ '<div class="rocket-panel">'
+ wallet
+ rows
+ '<div class="modal-actions">'
+ '<button class="btn ghost" type="button" data-modal-close>Закрыть</button>'
+ '<span class="spacer"></span>'
+ '<span class="eyebrow">Скорость ' + stats.speed + ' · топливо ' + stats.fuelMax + ' · броня ' + stats.shield + '</span>'
+ '</div>'
+ '</div>';
openModal(html, {
labelledBy: 'modalTitle',
setup(card) {
card.addEventListener('click', e => {
const btn = e.target.closest('[data-upgrade]');
if (!btn) return;
if (buyRocketPart(btn.dataset.upgrade)) {
closeModal();
renderRocketModal();
}
});
},
});
}

function openRocketModal() {
if (app.modalOpen) closeModal();
renderRocketModal();
}

const netState = { room: '', name: '', channel: null, id: 'p' + Math.random().toString(36).slice(2, 8), players: new Map(), chat: [], timer: null };

function netGenCode() {
const cs = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
let out = '';
for (let i = 0; i < 6; i++) out += cs[Math.floor(Math.random() * cs.length)];
return out;
}

function netRenderUI() {
const st = document.getElementById('netStatus');
const pls = document.getElementById('netPlayers');
const log = document.getElementById('netChatLog');
if (st) st.textContent = netState.room ? ('Комната ' + netState.room + ' · игроков: ' + netState.players.size) : 'Вы не в комнате. Создайте комнату или присоединитесь по коду.';
if (pls) pls.innerHTML = Array.from(netState.players.values()).map(p => '<span class="net-player">' + esc(p.name) + (p.id === netState.id ? ' (вы)' : '') + '</span>').join('') || '<span class="net-player muted">Пока никого</span>';
if (log) log.innerHTML = netState.chat.map(m => '<div class="net-msg"><b>' + esc(m.name) + ':</b> ' + esc(m.text) + '</div>').join('');
}

function netLeave() {
if (netState.channel) { try { netState.channel.postMessage({ type: 'leave', id: netState.id }); netState.channel.close(); } catch (err) { /* noop */ } }
if (netState.timer) { clearInterval(netState.timer); netState.timer = null; }
netState.channel = null;
netState.room = '';
netState.players.clear();
netState.chat = [];
if (el.networkState) el.networkState.textContent = '•';
netRenderUI();
}

function netHandle(msg) {
if (!msg || !msg.id || msg.id === netState.id) return;
if (msg.type === 'hello') {
netState.players.set(msg.id, { id: msg.id, name: msg.name || 'Игрок' });
if (netState.channel) { try { netState.channel.postMessage({ type: 'here', id: netState.id, name: netState.name }); } catch (err) { /* noop */ } }
netRenderUI();
} else if (msg.type === 'here') {
netState.players.set(msg.id, { id: msg.id, name: msg.name || 'Игрок' });
netRenderUI();
} else if (msg.type === 'leave') {
netState.players.delete(msg.id);
netRenderUI();
} else if (msg.type === 'chat') {
netState.chat.push({ name: msg.name || 'Игрок', text: String(msg.text || '').slice(0, 200) });
if (netState.chat.length > 60) netState.chat.shift();
netRenderUI();
}
}

function netEnterRoom(code, name) {
netLeave();
code = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
if (!code) return false;
netState.room = code;
netState.name = (String(name || '').trim().slice(0, 20)) || 'Игрок';
netState.players.set(netState.id, { id: netState.id, name: netState.name });
if (typeof BroadcastChannel === 'function') {
try {
netState.channel = new BroadcastChannel('nachalo-net-' + code);
netState.channel.onmessage = ev => netHandle(ev.data);
netState.channel.postMessage({ type: 'hello', id: netState.id, name: netState.name });
netState.timer = setInterval(() => { try { netState.channel && netState.channel.postMessage({ type: 'hello', id: netState.id, name: netState.name }); } catch (err) { /* noop */ } }, 2000);
} catch (err) { netState.channel = null; }
}
if (el.networkState) el.networkState.textContent = code;
netRenderUI();
return true;
}

function openNetworkModal() {
const html = '<div class="modal-head"><div><div class="eyebrow">Сеть</div><h2 id="modalTitle">Сетевая игра</h2><p>Локальная комната по коду: откройте игру во втором окне/вкладке, создайте комнату или войдите по коду — игроки увидят друг друга и смогут общаться в чате.</p></div><button class="x-btn" type="button" data-modal-close aria-label="Закрыть окно">×</button></div>'
+ '<div class="rocket-panel net-panel">'
+ '<div class="form-field"><label for="netName">Ваше имя</label><input id="netName" class="text-input" type="text" maxlength="20" value="' + esc(netState.name || 'Пилот') + '"></div>'
+ '<div class="net-row"><div class="form-field"><label for="netRoom">Код комнаты</label><input id="netRoom" class="text-input" type="text" maxlength="8" placeholder="Например A1B2C3" value="' + esc(netState.room) + '"></div>'
+ '<div class="net-buttons"><button class="btn primary" id="netCreateBtn" type="button">Создать комнату</button><button class="btn ghost" id="netJoinBtn" type="button">Присоединиться</button><button class="btn ghost" id="netLeaveBtn" type="button">Выйти</button></div></div>'
+ '<div id="netStatus" class="upd-status"></div>'
+ '<div id="netPlayers" class="net-players"></div>'
+ '<div id="netChatLog" class="net-chat"></div>'
+ '<div class="net-chat-row"><input id="netChatInput" class="text-input" type="text" maxlength="200" placeholder="Сообщение…"><button class="btn primary" id="netSendBtn" type="button">Отправить</button></div>'
+ '<div class="modal-actions"><button class="btn ghost" type="button" data-modal-close>Закрыть</button></div></div>';
openModal(html, {
labelledBy: 'modalTitle',
onClose: () => netLeave(),
setup(card) {
const nameEl = card.querySelector('#netName');
const roomEl = card.querySelector('#netRoom');
const send = () => {
const input = card.querySelector('#netChatInput');
const text = input ? String(input.value || '').trim().slice(0, 200) : '';
if (!text || !netState.room) return;
const msg = { type: 'chat', id: netState.id, name: netState.name, text };
netState.chat.push({ name: netState.name, text });
if (netState.channel) { try { netState.channel.postMessage(msg); } catch (err) { /* noop */ } }
if (input) input.value = '';
netRenderUI();
};
const createBtn = card.querySelector('#netCreateBtn');
const joinBtn = card.querySelector('#netJoinBtn');
const leaveBtn = card.querySelector('#netLeaveBtn');
const sendBtn = card.querySelector('#netSendBtn');
const chatInput = card.querySelector('#netChatInput');
if (createBtn) createBtn.addEventListener('click', () => { if (netEnterRoom(netGenCode(), nameEl && nameEl.value)) { if (roomEl) roomEl.value = netState.room; } });
if (joinBtn) joinBtn.addEventListener('click', () => { if (!netEnterRoom(roomEl && roomEl.value, nameEl && nameEl.value)) { const st = card.querySelector('#netStatus'); if (st) st.textContent = 'Введите код комнаты.'; } });
if (leaveBtn) leaveBtn.addEventListener('click', () => netLeave());
if (sendBtn) sendBtn.addEventListener('click', send);
if (chatInput) chatInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
netRenderUI();
},
});
}

async function checkForUpdates() {
const res = { current: APP_VERSION, latest: '', hasUpdate: false, url: 'https://github.com/' + APP_REPO + '/releases/latest', error: '' };
try {
if (typeof fetch !== 'function') throw new Error('fetch недоступен');
const r = await fetch('https://api.github.com/repos/' + APP_REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
if (!r.ok) throw new Error('HTTP ' + r.status);
const data = await r.json();
res.latest = String(data.tag_name || '').replace(/^v/i, '');
res.url = data.html_url || res.url;
const cur = APP_VERSION.split('.').map(Number), lat = res.latest.split('.').map(Number);
for (let i = 0; i < 3; i++) {
if ((lat[i] || 0) > (cur[i] || 0)) { res.hasUpdate = true; break; }
if ((lat[i] || 0) < (cur[i] || 0)) break;
}
} catch (err) { res.error = String((err && err.message) || err); }
return res;
}

function openUpdatesModal() {
const html = '<div class="modal-head"><div><div class="eyebrow">Обновления</div><h2 id="modalTitle">Проверка обновлений</h2><p>Текущая версия: <b>v' + APP_VERSION + '</b>. Проверка идёт через GitHub Releases.</p></div><button class="x-btn" type="button" data-modal-close aria-label="Закрыть окно">×</button></div>'
+ '<div class="rocket-panel"><div id="updStatus" class="upd-status">Идёт проверка обновлений…</div>'
+ '<div class="modal-actions"><button class="btn primary" id="updCheckBtn" type="button">Проверить обновления</button><button class="btn ghost" type="button" data-modal-close>Закрыть</button></div></div>';
openModal(html, {
labelledBy: 'modalTitle',
setup(card) {
const btn = card.querySelector('#updCheckBtn');
const st = card.querySelector('#updStatus');
async function run() {
if (btn) btn.disabled = true;
if (st) st.textContent = 'Проверяем обновления…';
const res = await checkForUpdates();
if (btn) btn.disabled = false;
if (!st) return;
if (res.error) { st.textContent = 'Не удалось проверить обновления (нет сети или GitHub недоступен): ' + res.error; return; }
if (res.hasUpdate) st.innerHTML = 'Доступна новая версия <b>v' + esc(res.latest) + '</b> (у вас v' + APP_VERSION + '). <a href="' + esc(res.url) + '" target="_blank" rel="noopener">Открыть страницу релиза</a>';
else st.textContent = 'У вас последняя версия: v' + APP_VERSION + ' (на GitHub: v' + res.latest + ').';
}
if (btn) btn.addEventListener('click', run);
run();
},
});
}

// ────────────────────────────────────────────────────────────────
// Игра за игрока на поверхности планеты
// ────────────────────────────────────────────────────────────────
function hexToRgbArr(hex) {
if (!hex || hex[0] !== '#') return null;
let c = hex.slice(1);
if (c.length === 3) c = c.split('').map(x => x + x).join('');
if (c.length !== 6) return null;
const n = parseInt(c, 16);
return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(a, b, t) {
const pa = hexToRgbArr(a), pb = hexToRgbArr(b);
if (!pa || !pb) return a || b;
const k = clamp(t, 0, 1);
const ch = v => Math.round(v).toString(16).padStart(2, '0');
return '#' + ch(pa[0] + (pb[0] - pa[0]) * k) + ch(pa[1] + (pb[1] - pa[1]) * k) + ch(pa[2] + (pb[2] - pa[2]) * k);
}

const PLANET_NAMES = ['Аврора', 'Кеплер', 'Титан', 'Лира', 'Вега', 'Орион', 'Мираж', 'Селена', 'Фобос', 'Нова', 'Гелиос', 'Эос', 'Терра', 'Пандора', 'Атлантида', 'Каллисто'];
function planetDisplayName(b) {
if (b && typeof b.name === 'string' && b.name) return b.name;
const seed = hashStr(b.id || 'planet');
return PLANET_NAMES[seed % PLANET_NAMES.length] + '-' + (10 + (seed % 90));
}

// Рельеф поверхности планеты: детерминирован по семени планеты.
function planetTerrainY(seed, x) {
const s = (seed % 997) * 0.013;
return Math.sin(x * 0.0042 + s) * 46 + Math.sin(x * 0.011 + s * 2.3) * 20 + Math.sin(x * 0.027 + s * 4.1) * 7 + Math.sin(x * 0.0012 + s * 0.7) * 95;
}

function planetSkyPalette(g) {
const top = mixHex(g.c2, '#060b1c', 0.58);
const mid = mixHex(g.c2, '#24498a', 0.38);
const low = mixHex(g.c1, '#ffb57a', 0.5);
// Растительность и почва в цвет самой планеты: зелёная планета — зелёная флора,
// фиолетовая — фиолетовая, голубая — голубая и так далее.
const groundTop = mixHex(g.c2, g.c1, 0.24);
const groundMid = mixHex(g.c2, '#1a1620', 0.52);
const groundDeep = mixHex(g.c2, '#0d0a12', 0.78);
const tree = mixHex(g.c2, g.c1, 0.4);
const treeLight = mixHex(g.c1, '#ffffff', 0.42);
const treeDark = mixHex(g.c2, '#0b0612', 0.3);
const mist = mixHex(g.c1, g.c2, 0.45);
// Вода в тон планете: у фиолетовой планеты фиолетовый оттенок, у голубой — голубой.
const water = mixHex('#66ccff', g.c2, 0.22);
const waterDeep = mixHex('#154a8c', g.c2, 0.28);
return { top, mid, low, groundTop, groundMid, groundDeep, tree, treeLight, treeDark, mist, water, waterDeep };
}

// ── Вода на поверхности планеты ─────────────────────────────────
// Уровень воды подбирается так, чтобы вода занимала примерно 20–40% поверхности.
function planetWaterLevel(seed) {
const N = 160;
const vals = [];
for (let i = 0; i < N; i++) {
const x = -4000 + (8000 * i) / (N - 1);
vals.push(planetTerrainY(seed, x));
}
vals.sort((a, b) => a - b);
return Math.round(vals[Math.floor(N * 0.68)] * 10) / 10;
}

function planetWaterAt(g, wx) {
return !!g && g.waterLevel != null && planetTerrainY(g.seed, wx) > g.waterLevel;
}

function planetWaterCover(seed, level) {
let n = 0, wet = 0;
for (let x = -4000; x <= 4000; x += 40) {
n++;
if (planetTerrainY(seed, x) > level) wet++;
}
return n ? wet / n : 0;
}

function planetWaterFish(seed, level) {
const rng = mulberry32(((seed ^ 0x5a17) >>> 0));
const colors = ['#ffd27d', '#ff9b6b', '#9fe8ff', '#c3f5a2', '#ffc2e0'];
const list = [];
for (let x = -3800; x <= 3800; x += 130) {
const tx = x + (rng() - 0.5) * 60;
const ty = planetTerrainY(seed, tx);
if (ty < level + 22) continue;
if (rng() < 0.45) continue;
list.push({
homeX: tx,
amp: 26 + rng() * 46,
speed: 0.9 + rng() * 0.9,
phase: rng() * TAU,
depth: 10 + rng() * Math.min(46, ty - level - 14),
size: 0.8 + rng() * 0.55,
c: colors[Math.floor(rng() * colors.length)],
});
}
return list;
}

// Сдвигает точку на ближайшее сухое место (используется для зданий на Земле).
function drySpotNear(g, x) {
if (g.waterLevel == null) return x;
const ok = xx => planetTerrainY(g.seed, xx) <= g.waterLevel - 14;
if (ok(x)) return x;
for (let d = 40; d <= 1400; d += 40) {
if (ok(x + d)) return x + d;
if (ok(x - d)) return x - d;
}
return x;
}

const CRYSTAL_CELL = 320;

function startPlanetGame(u, b) {
if (!u || !b || b.dead) return false;
const cfg = KINDS[b.kind];
if (!cfg || cfg.type !== 'planet' || b.matter !== 'ordinary') return false;
const pal = colorsFor(b);
const seed = hashStr(b.id || 'planet') % 100000;
const pname = planetDisplayName(b);
const waterLevel = planetWaterLevel(seed);
const species = [];
for (const sp of (Array.isArray(b.lifeList) ? b.lifeList : [])) {
const spc = speciesFor(sp.id);
if (spc && sp.pop > 0.04) species.push({ id: sp.id, label: spc.label, c: spc.c, size: spc.size, pop: sp.pop });
}
const rng = mulberry32((seed ^ 0x51f15e) >>> 0);
const creatures = [];
for (const sp of species) {
const n = clamp(Math.round(sp.pop), 1, 6);
for (let i = 0; i < n; i++) {
const homeX = (rng() - 0.5) * 3200;
creatures.push({ sp: sp.id, c: sp.c, homeX, x: homeX, y: planetTerrainY(seed, homeX), dir: rng() < 0.5 ? 1 : -1, phase: rng() * TAU });
}
}
// Деревья планеты: часть растёт сама, остальные можно посадить инструментом «Деревья».
let trees = Array.isArray(b.trees) ? b.trees.slice() : [];
if (!trees.length) {
const n = 14 + (seed % 7);
for (let i = 0; i < n; i++) {
const tx = Math.round((rng() - 0.5) * 4200);
if (Math.abs(tx) < 70) continue;
trees.push(tx);
}
}
// Деревья растут только на суше: из воды их убираем, но не меньше 10 на сушу.
trees = trees.filter(tx => planetTerrainY(seed, tx) <= waterLevel - 8);
if (trees.length < 10) {
const extra = mulberry32((seed ^ 0x3c5e) >>> 0);
let guard = 0;
while (trees.length < 10 && guard++ < 400) {
const tx = Math.round((extra() - 0.5) * 7600);
if (Math.abs(tx) < 60) continue;
if (planetTerrainY(seed, tx) > waterLevel - 8) continue;
if (trees.some(o => Math.abs(o - tx) < 30)) continue;
trees.push(tx);
}
}
b.trees = trees;
const p0 = planetTerrainY(seed, 0);
app.planetGame = {
universeId: u.id,
planetId: b.id,
name: pname,
kindLabel: cfg.label,
seed,
c1: pal.c1,
c2: pal.c2,
pal: planetSkyPalette({ c1: pal.c1, c2: pal.c2 }),
gravity: clamp(0.72 + (b.radius / 5.4) * 0.12, 0.7, 1.05),
species,
creatures,
collected: new Set(),
waterLevel,
waterCover: planetWaterCover(seed, waterLevel),
fish: planetWaterFish(seed, waterLevel),
score: 0,
wood: 0,
tools: 'hands',
phoneOpen: false,
isEarth: false,
aptOpen: false,
autoWalk: null,
arrival: false,
buildings: null,
people: null,
trees,
saplings: [],
saplingStock: 0,
time: 0,
camX: -W * 0.42,
player: { x: 0, y: p0, vx: 0, vy: 0, onGround: true, facing: 1, walk: 0 },
};
if (!app.planetKeys) app.planetKeys = new Set();
app.planetKeys.clear();
refreshRocketUI();
if (el.planetPhone) el.planetPhone.classList.add('hidden');
if (el.planetPhoneBtn) {
el.planetPhoneBtn.classList.remove('active');
el.planetPhoneBtn.setAttribute('aria-pressed', 'false');
}
if (el.planetAction) el.planetAction.classList.add('hidden');
if (el.apartment) el.apartment.classList.add('hidden');
app.apartmentOpen = false;

if (el.universeUI) el.universeUI.classList.add('hidden');
if (el.planetUI) el.planetUI.classList.remove('hidden');
if (el.planetHudName) el.planetHudName.textContent = pname;
if (el.planetHudType) el.planetHudType.textContent = cfg.label + ' · поверхность планеты';
if (el.planetHudSpecies) el.planetHudSpecies.textContent = species.length ? 'Обитатели: ' + species.map(s => s.label).join(', ') : 'Жизни на планете пока нет';
if (el.planetScore) el.planetScore.textContent = String(playerProgress.crystals);
if (el.planetWood) el.planetWood.textContent = '0';
if (el.planetDist) el.planetDist.textContent = '0 м';
if (el.planetGfxMode) el.planetGfxMode.textContent = REALISTIC_GFX ? 'Графика: реалистичная (ПК)' : 'Графика: облегчённая';
if (el.planetHint) el.planetHint.textContent = REALISTIC_GFX
? 'WASD / курсор — идти · клик по экрану — посадить дерево (клик по дереву — срубить) · Shift — бег · Пробел — прыжок · T — телефон · Esc — выйти'
: 'WASD / курсор — идти · клик по экрану — посадить дерево (клик по дереву — срубить) · Пробел — прыжок · T — телефон · Esc — выйти';
if (el.homeBtn) el.homeBtn.classList.toggle('hidden', !!b.earth);
refreshSaplingHud();
document.title = pname + ' — поверхность планеты';
updateCursor();
return true;
}

function finishPlanetGame() {
if (!app.planetGame) return;
closeApartment();
app.planetGame = null;
if (app.planetKeys) app.planetKeys.clear();
if (el.planetPhone) el.planetPhone.classList.add('hidden');
if (el.planetPhoneBtn) {
el.planetPhoneBtn.classList.remove('active');
el.planetPhoneBtn.setAttribute('aria-pressed', 'false');
}
if (el.planetAction) el.planetAction.classList.add('hidden');
if (el.planetUI) el.planetUI.classList.add('hidden');
refreshSaplingHud();
}

function exitPlanetGame() {
if (!app.planetGame) return;
finishPlanetGame();
if (el.universeUI) el.universeUI.classList.remove('hidden');
const u = activeUniverse();
if (u) {
document.title = u.name + ' — НАЧАЛО';
syncUniverseUI();
renderInspector();
} else {
document.title = 'НАЧАЛО — симулятор вселенных';
}
updateCursor();
}

function playSelectedPlanet() {
const u = activeUniverse();
if (!u || !app.selId) return;
const b = u.bodies.find(x => x.id === app.selId && !x.dead);
if (b) startPlanetGame(u, b);
}

// Инструмент «Деревья»: игрок рубит ближайшее дерево или сажает новое.
function nearestTreeIndex(trees, x, range) {
let best = -1, bestD = range;
for (let i = 0; i < trees.length; i++) {
const d = Math.abs(trees[i] - x);
if (d < bestD) { bestD = d; best = i; }
}
return best;
}

// ── Управление курсором на поверхности планеты ──────────────────
function planetTreeAtScreen(g, sx, sy) {
if (!g || !Array.isArray(g.trees)) return -1;
const baseY = H * 0.62;
let best = -1, bd = 40;
for (let i = 0; i < g.trees.length; i++) {
const tx = g.trees[i];
const cx = tx - g.camX;
if (cx < -60 || cx > W + 60) continue;
const gy = baseY + planetTerrainY(g.seed, tx);
const h = 64 + jitter(tx * 0.37) * 76;
if (sy < gy - h - 24 || sy > gy + 14) continue;
const d = Math.abs(sx - cx);
if (d < bd) { bd = d; best = i; }
}
return best;
}

function earthBuildingAtScreen(g, sx, sy) {
if (!g || !g.isEarth || !Array.isArray(g.buildings)) return null;
const baseY = H * 0.62;
let best = null, bd = Infinity;
for (const b of g.buildings) {
const cx = b.x - g.camX;
if (Math.abs(sx - cx) > b.w / 2 + 8) continue;
const gy = baseY + planetTerrainY(g.seed, b.x);
if (sy < gy - b.h - 64 || sy > gy + 10) continue;
const d = Math.abs(sx - cx);
if (d < bd) { bd = d; best = b; }
}
return best;
}

function planetClickTarget(g, sx, sy) {
if (!g || g.aptOpen || g.arrival || g.phoneOpen) return null;
if (g.isEarth) {
const b = earthBuildingAtScreen(g, sx, sy);
if (b) return { type: 'building', b };
}
const ti = planetTreeAtScreen(g, sx, sy);
if (ti >= 0) return { type: 'tree', index: ti };
if ((g.saplingStock || 0) > 0) return { type: 'ground' };
return null;
}

function showPlanetToast(g, text, dur) {
if (!g) return;
g._toast = { text: text, until: g.time + (dur || 2.6) };
}

function plantPlanetTreeAt(g, wx) {
if (!g || !Array.isArray(g.trees)) return false;
if (planetWaterAt(g, wx)) { showPlanetToast(g, 'Здесь вода — дерево не посадить'); return false; }
if ((g.saplingStock || 0) <= 0) {
showPlanetToast(g, 'Нет саженцев: срубите дерево — оно даёт 2 саженца');
return false;
}
if (!Array.isArray(g.saplings)) g.saplings = [];
if (g.trees.length + g.saplings.length >= 60) return false;
const tx = Math.round(clamp(wx, -4000, 4000));
if (g.trees.some(t => Math.abs(t - tx) < 24)) return false;
if (g.saplings.some(s => Math.abs(s.x - tx) < 24)) return false;
g.saplings.push({ x: tx, age: 0 });
g.saplingStock -= 1;
refreshSaplingHud();
if (el.planetWood) el.planetWood.textContent = String(g.wood || 0);
return true;
}

function handlePlanetClick(e) {
const g = app.planetGame;
if (!g || g.phoneOpen || g.aptOpen || g.arrival || app.apartmentOpen) return;
if (e.pointerType === 'mouse' && e.button !== 0) return;
e.preventDefault();
app.pointer.x = e.clientX;
app.pointer.y = e.clientY;
app.pointer.overCanvas = e.target === canvas;
if (g.isEarth) {
const bld = earthBuildingAtScreen(g, e.clientX, e.clientY);
if (bld) {
if (Math.abs(g.player.x - bld.x) < bld.w / 2 + 55) {
g.autoWalk = null;
planetInteract();
} else if (isEarthInteractiveBuilding(bld)) {
g.autoWalk = { x: bld.x, kind: bld.kind };
showPlanetToast(g, bld.kind === 'market' ? 'Иду к лесопилке…' : (bld.kind === 'shop' ? 'Иду в магазин…' : (bld.kind === 'work' ? 'Иду на работу…' : 'Иду к дому…')), 2.6);
}
return;
}
}
const ti = planetTreeAtScreen(g, e.clientX, e.clientY);
if (ti >= 0) {
chopPlanetTree(g, ti);
return;
}
let wx = g.camX + e.clientX;
// Курсор попал в воду — ищем ближайший сухой берег.
if (planetWaterAt(g, wx)) {
let found = null;
for (let d = 30; d <= 600; d += 30) {
if (!planetWaterAt(g, wx + d)) { found = wx + d; break; }
if (!planetWaterAt(g, wx - d)) { found = wx - d; break; }
}
if (found === null) { showPlanetToast(g, 'Здесь вода — дерево не посадить'); return; }
wx = found;
}
plantPlanetTreeAt(g, wx);
}

function plantPlanetTree(g) {
if (!g || !Array.isArray(g.trees)) return false;
const px = g.player.x;
if (planetWaterAt(g, px)) { showPlanetToast(g, 'Здесь вода — дерево не посадить'); return false; }
// Рядом уже есть дерево — сначала рубим его.
if (nearestTreeIndex(g.trees, px, 80) >= 0) return false;
// Сажаем только из запаса: каждое срубленное дерево даёт два саженца.
if ((g.saplingStock || 0) <= 0) return false;
if (!Array.isArray(g.saplings)) g.saplings = [];
if (g.trees.length + g.saplings.length >= 60) return false;
// Сажаем на расстоянии пары шагов от игрока.
const tx = Math.round(clamp(px + g.player.facing * 46, -4000, 4000));
if (planetWaterAt(g, tx)) { showPlanetToast(g, 'Здесь вода — дерево не посадить'); return false; }
if (g.trees.some(t => Math.abs(t - tx) < 24)) return false;
if (g.saplings.some(s => Math.abs(s.x - tx) < 24)) return false;
g.saplings.push({ x: tx, age: 0 });
g.saplingStock -= 1;
refreshSaplingHud();
if (el.planetWood) el.planetWood.textContent = String(g.wood || 0);
return true;
}

function chopPlanetTree(g, idx) {
const axeBonus = rocketStats().axe || 2;
const tx = g.trees[idx];
if (tx === undefined) return;
g.trees.splice(idx, 1);
if (Array.isArray(g.saplings)) g.saplings = g.saplings.filter(s => s.x !== tx);
const wood = axeBonus;
g.wood = (g.wood || 0) + wood;
// С дерева — два саженца.
g.saplingStock = (g.saplingStock || 0) + 2;
playerProgress.wood = (playerProgress.wood || 0) + wood;
savePlayerProgress();
if (el.planetWood) el.planetWood.textContent = String(g.wood);
refreshSaplingHud();
}

function setPlanetTool(tool) {
const g = app.planetGame;
if (!g) return;
g.tools = tool === 'tree' ? 'tree' : 'hands';
refreshRocketUI();
}

// Телефон человечка: статистика планеты на экране смартфона.
function planetColorRu(c2) {
if (typeof c2 !== 'string' || c2[0] !== '#') return 'необычная';
const n = parseInt(c2.slice(1), 16);
const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
const sat = mx ? (mx - mn) / mx : 0;
if (sat < 0.18) return 'серая';
const hue = mx === r ? ((g - b) / (mx - mn) + 6) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
const deg = (hue * 60) % 360;
if (deg < 18 || deg >= 340) return 'красная';
if (deg < 45) return 'оранжевая';
if (deg < 70) return 'жёлтая';
if (deg < 160) return 'зелёная';
if (deg < 200) return 'бирюзовая';
if (deg < 250) return 'голубая';
if (deg < 290) return 'фиолетовая';
return 'розовая';
}

function planetHabitabilityLocal(g) {
const u = activeUniverse();
if (!u) return 1;
const b = u.bodies.find(x => x.id === g.planetId && !x.dead);
return b ? planetHabitability(u, b) : 1;
}

function planetPhoneRows(g) {
const u = activeUniverse();
const b = u ? u.bodies.find(x => x.id === g.planetId && !x.dead) : null;
const hab = planetHabitabilityLocal(g);
const speciesN = (g.species || []).length;
const pop = (g.species || []).reduce((s, sp) => s + Math.max(0, Math.round(sp.pop)), 0);
const trees = Array.isArray(g.trees) ? g.trees.length : 0;
const saplings = Array.isArray(g.saplings) ? g.saplings.length : 0;
const rows = [];
const add = (k, v) => rows.push({ k, v });
add('Название', g.name);
add('Тип', g.kindLabel);
add('Цвет планеты', planetColorRu(g.c2));
add('Пригодность', Math.round(hab * 100) + '%');
add('Вода', Math.round((g.waterCover || 0) * 100) + '% поверхности');
add('Деньги', String(playerProgress.money || 0) + ' \u20bd');
add('Еда', String(playerProgress.food || 0));
add('Квартплата', String(playerProgress.rentDue || 0) + ' \u2726');
add('Видов жизни', String(speciesN));
add('Население', String(pop));
add('Деревьев', String(trees));
add('Саженцев растёт', String(saplings));
add('Саженцев в запасе', String(g.saplingStock || 0));
add('Гравитация', g.gravity.toFixed(2) + ' g');
if (b) {
add('Радиус', b.radius.toFixed(1) + ' ед.');
add('Масса', b.mass < 0.01 ? b.mass.toFixed(5) : b.mass.toFixed(2));
add('Возраст', Math.round(b.age) + ' ед.');
add('Кристаллов собрано', String(g.score));
add('Древесины добыто', String(g.wood || 0));
}
add('Пройдено', Math.round(g.player.x) + ' м');
return rows;
}

function refreshPlanetPhone() {
const g = app.planetGame;
if (!g || !el.planetPhone || el.planetPhone.classList.contains('hidden')) return;
const rows = planetPhoneRows(g);
if (el.phoneName) el.phoneName.textContent = g.name;
if (el.phoneKind) el.phoneKind.textContent = g.kindLabel + ' · ' + planetColorRu(g.c2) + ' планета';
if (el.phoneClock) el.phoneClock.textContent = String(Math.floor(g.time / 60) % 24).padStart(2, '0') + ':' + String(Math.floor(g.time) % 60).padStart(2, '0');
if (el.phoneStats) {
let html = '';
for (const r of rows) html += '<div class="phone-row"><span>' + esc(r.k) + '</span><b>' + esc(r.v) + '</b></div>';
el.phoneStats.innerHTML = html;
}
}

function togglePlanetPhone(force) {
const g = app.planetGame;
if (!g) return false;
const open = force !== undefined ? !!force : !g.phoneOpen;
g.phoneOpen = open;
if (el.planetPhone) el.planetPhone.classList.toggle('hidden', !open);
if (el.planetPhoneBtn) {
el.planetPhoneBtn.classList.toggle('active', open);
el.planetPhoneBtn.setAttribute('aria-pressed', String(open));
}
if (open) refreshPlanetPhone();
return open;
}

// Взлёт и посадка ракеты, перелёт по космосу.
// ────────────────────────────────────────────────────────────────
// Дом: галактика Млечный путь, Земля, кат-сцена через дыры
// ────────────────────────────────────────────────────────────────
const WOOD_PER_CRYSTAL = 10;
const HOME_GALAXY_NAME = 'Млечный путь';
const HOME_CUT_DURATION = 9.6;
const HOME_CUT_RISE = 1.6;
const HOME_CUT_HOLE = 4.0;
const HOME_CUT_TUNNEL = 5.0;
const HOME_CUT_WHITE = 7.0;

function earthPalette() {
return {
top: '#2f6fd0',
mid: '#79b5ee',
low: '#d6ecff',
groundTop: '#5aa65f',
groundMid: '#2f6b3a',
groundDeep: '#16311c',
tree: '#3f8f4f',
treeLight: '#a6e68f',
treeDark: '#245a33',
mist: '#c3dcff',
water: '#63c9ff',
waterDeep: '#17518f',
};
}

function findEarthBody(u) {
if (!u || !Array.isArray(u.bodies)) return null;
return u.bodies.find(b => b.earth && !b.dead) || null;
}

function createEarthPlanet(u, star) {
if (!star) return null;
const r = star.radius + 62;
const ang = 0.6;
const ux = Math.cos(ang), uy = Math.sin(ang);
const dir = 1;
const omega = Math.sqrt(G_CORE * u.gravity * Math.max(0.05, star.mass) / (r * r * r)) * dir;
const b = {
id: newBodyId(),
kind: 'planet',
matter: 'ordinary',
x: star.x + ux * r,
y: star.y + uy * r,
vx: star.vx - uy * r * omega,
vy: star.vy + ux * r * omega,
mass: 0.0014,
radius: 5.4,
age: 0,
life: 0,
phase: 1.2,
alpha: 1,
core: false,
fixed: false,
pinned: false,
orbitGalaxy: star.orbitGalaxy,
palette: 2,
aroundStar: star.id,
orbitR: r,
orbitPhase: ang,
orbitDir: dir,
habitable: true,
};
u.bodies.push(b);
return b;
}

function addEarthToUniverse(u) {
if (!u || !Array.isArray(u.bodies)) return null;
const planets = u.bodies.filter(b => b.kind === 'planet' && b.matter === 'ordinary' && b.aroundStar && !b.dead);
let earth = planets.find(b => b.habitable && Array.isArray(b.lifeList) && b.lifeList.length) || planets[0] || null;
if (!earth) {
const star = u.bodies.find(b => b.kind === 'star' && !b.dead);
if (star) earth = createEarthPlanet(u, star);
}
if (!earth) return null;
earth.earth = true;
earth.name = 'Земля';
earth.palette = 2;
earth.habitable = true;
earth.lifeList = [{ id: 'mammal', pop: 6 }, { id: 'bird', pop: 5 }];
return earth;
}

// Вселенная-дом «Млечный путь» с планетой Земля создаётся при первом возвращении.
function ensureHomeUniverse() {
for (const u of app.library) {
if (!u.isHome) continue;
let earth = findEarthBody(u);
if (!earth) earth = addEarthToUniverse(u);
if (earth) return { universe: u, earth };
}
const u = createNewUniverse({ name: HOME_GALAXY_NAME, type: 'spiral', dominantMatter: 'ordinary', dustAmount: 0.9, galaxyCount: 1 });
u.isHome = true;
u.name = HOME_GALAXY_NAME;
u.timeScale = 0;
const earth = addEarthToUniverse(u);
if (!earth) return null;
app.library.push(u);
saveLibrary();
updateLibraryCount();
return { universe: u, earth };
}

function startEarthSurface(opts = {}) {
const home = ensureHomeUniverse();
if (!home) return false;
const u = home.universe, earth = home.earth;
app.activeId = u.id;
app.mode = 'universe';
app.selId = null;
if (!app.library.includes(u)) app.library.push(u);
if (!startPlanetGame(u, earth)) return false;
decorateEarthGame(app.planetGame, opts);
return true;
}

function earthBuildings() {
return [
{ kind: 'home', label: 'Ваш дом', x: 560, w: 230, h: 175, wall: '#f0e4cc', roof: '#7a3b34' },
{ kind: 'shop', label: 'Магазин', x: 280, w: 210, h: 155, wall: '#f1dfe0', roof: '#9a3f63' },
{ kind: 'work', label: 'Работа', x: 0, w: 220, h: 190, wall: '#cfd8ea', roof: '#2f5d9e' },
{ kind: 'market', label: 'Лесопилка', x: -280, w: 230, h: 150, wall: '#e7d8b8', roof: '#a84a3a' },
{ kind: 'house', label: 'Дом', x: 860, w: 190, h: 150, wall: '#e8dcc0', roof: '#6b4a30' },
{ kind: 'house', label: 'Дом', x: 1110, w: 200, h: 155, wall: '#efe2c4', roof: '#8a4a36' },
{ kind: 'tower', label: 'Башня', x: 1370, w: 180, h: 300, wall: '#93aac8' },
{ kind: 'tower', label: 'Башня', x: -580, w: 180, h: 290, wall: '#8fa6c4' },
{ kind: 'house', label: 'Дом', x: -850, w: 190, h: 150, wall: '#e6d8ba', roof: '#5e4632' },
{ kind: 'tower', label: 'Башня', x: -1120, w: 190, h: 320, wall: '#a9b7d0' },
{ kind: 'tower', label: 'Башня', x: 1630, w: 190, h: 320, wall: '#a9b7d0' },
];
}

function earthPeople(seed) {
const rng = mulberry32(((seed || 1) ^ 0x77aa11) >>> 0);
const shirts = ['#e0573e', '#3d8d6a', '#e4b44a', '#8a5cc9', '#3d7dc6', '#c9587f', '#5aa3a8', '#d97d3a'];
const list = [];
for (let i = 0; i < 18; i++) {
const homeX = -3400 + i * 400 + (rng() - 0.5) * 150;
list.push({
homeX,
x: homeX,
phase: rng() * TAU,
speed: 0.24 + rng() * 0.24,
amp: 90 + rng() * 200,
dir: 1,
shirt: shirts[i % shirts.length],
pants: rng() < 0.5 ? '#22314f' : '#3c3f4e',
hair: rng() < 0.5 ? '#2b1d16' : (rng() < 0.5 ? '#7a5230' : '#c9a45c'),
skin: rng() < 0.5 ? '#f0c9a0' : '#d9a777',
scale: 0.86 + rng() * 0.2,
});
}
return list;
}

function decorateEarthGame(g, opts = {}) {
if (!g) return;
g.isEarth = true;
g.name = 'Земля';
g.kindLabel = 'Планета Земля';
g.c1 = '#bfe3ff';
g.c2 = '#4c9f63';
g.pal = earthPalette();
g.gravity = 0.86;
g.wood = playerProgress.wood || 0;
// Вода на Земле; здания ставим только на сухие места.
g.waterLevel = planetWaterLevel(g.seed);
g.waterCover = planetWaterCover(g.seed, g.waterLevel);
g.fish = planetWaterFish(g.seed, g.waterLevel);
g.buildings = earthBuildings().map(b => Object.assign({}, b, { x: drySpotNear(g, b.x) }));
g.people = earthPeople(g.seed);
g.aptOpen = false;
g.autoWalk = null;
g.arrival = opts.arrival ? true : false;
g._toast = null;
if (el.planetHudName) el.planetHudName.textContent = 'Земля';
if (el.planetHudType) el.planetHudType.textContent = 'Планета Земля · поверхность';
if (el.planetHudSpecies) el.planetHudSpecies.textContent = 'Город: магазин, работа, лесопилка и дома · E — действие';
if (el.planetWood) el.planetWood.textContent = String(g.wood);
if (el.planetMoney) el.planetMoney.textContent = String(playerProgress.money || 0);
if (el.planetHint) el.planetHint.textContent = (TOUCH_CONTROL ? 'Курсор — идти · ' : 'WASD / стрелки — идти · ') + 'клик по дому, магазину или работе — действие · клик по экрану — посадить дерево · T — телефон · Esc — в космос';
if (el.homeBtn) el.homeBtn.classList.add('hidden');
refreshRocketUI();
document.title = 'Земля — НАЧАЛО';
}

// ── Взаимодействие на Земле ─────────────────────────────────────
function nearestEarthBuilding(g) {
if (!g || !g.isEarth || !Array.isArray(g.buildings)) return null;
let best = null, bd = Infinity;
for (const b of g.buildings) {
const d = Math.abs(g.player.x - b.x);
if (d < b.w / 2 + 55 && d < bd) { bd = d; best = b; }
}
return best;
}

function planetActionPrompt(g) {
if (!g || !g.isEarth || g.aptOpen || g.arrival) return '';
const b = nearestEarthBuilding(g);
if (!b) return '';
if (b.kind === 'market') {
const w = Math.floor(playerProgress.wood || 0);
const bundles = Math.floor(w / WOOD_PER_CRYSTAL);
return bundles > 0
? 'E — обменять древесину: ' + WOOD_PER_CRYSTAL + ' 🪵 = 1 ✦ (у вас ' + w + ' → +' + bundles + ' ✦)'
: 'Лесопилка: нужно ' + WOOD_PER_CRYSTAL + ' древесины для обмена (у вас ' + w + ')';
}
if (b.kind === 'shop') return 'E — зайти в магазин';
if (b.kind === 'work') {
const left = SALARY_COOLDOWN - (Date.now() - (playerProgress.lastSalaryAt || 0));
return left > 0 ? 'Работа: зарплата через ' + Math.ceil(left / 1000) + ' с' : 'E — получить зарплату (' + SALARY_AMOUNT + ' \u20bd)';
}
if (isEnterableEarthBuilding(b)) return 'E — войти в дом';
return '';
}

function isEarthInteractiveBuilding(b) {
return !!b && (isEnterableEarthBuilding(b) || b.kind === 'market' || b.kind === 'shop' || b.kind === 'work');
}

function isEnterableEarthBuilding(b) {
return !!b && (b.kind === 'home' || b.kind === 'house' || b.kind === 'tower');
}

function planetInteract() {
const g = app.planetGame;
if (!g || !g.isEarth) return false;
if (g.aptOpen) { closeApartment(); return true; }
if (g.phoneOpen || g.arrival) return false;
const b = nearestEarthBuilding(g);
if (!b) return false;
g.autoWalk = null;
if (b.kind === 'market') return sellWoodAtMarket(g);
if (b.kind === 'shop') { openShopModal(); return true; }
if (b.kind === 'work') return collectSalary(g);
if (isEnterableEarthBuilding(b)) { openApartment(g, false); return true; }
return false;
}

function sellWoodAtMarket(g) {
const w = Math.floor(playerProgress.wood || 0);
const bundles = Math.floor(w / WOOD_PER_CRYSTAL);
if (bundles <= 0) {
g._toast = { text: 'Лесопилка: нужно ' + WOOD_PER_CRYSTAL + ' древесины для обмена (у вас ' + w + ')', until: g.time + 2.6 };
return false;
}
const used = bundles * WOOD_PER_CRYSTAL;
playerProgress.wood = w - used;
g.wood = playerProgress.wood;
addCrystals(bundles);
if (el.planetWood) el.planetWood.textContent = String(g.wood);
g._toast = { text: 'Обменяно ' + used + ' древесины → +' + bundles + ' ✦' + (playerProgress.wood > 0 ? ' (осталось ' + playerProgress.wood + ')' : ''), until: g.time + 2.8 };
refreshPlanetPhone();
return true;
}

const APT_OBJECTS = [
{ id: 'door', x: 93, r: 6, label: () => 'E — выйти на улицу' },
{ id: 'fridge', x: 80, r: 6, label: () => 'E — поесть (еда: ' + (playerProgress.food || 0) + ')' },
{ id: 'desk', x: 65, r: 6, label: () => ((playerProgress.rentDue || 0) > 0 ? 'E — оплатить квартплату (' + playerProgress.rentDue + ' \u2726)' : 'Квитанция: квартплата оплачена') },
{ id: 'bed', x: 47, r: 6, label: () => 'E — отдохнуть на кровати' },
{ id: 'sofa', x: 25, r: 7, label: () => 'E — посидеть на диване' },
];

function aptNearestObject(x) {
let best = null, bd = 99;
for (const o of APT_OBJECTS) { const d = Math.abs(x - o.x); if (d < o.r && d < bd) { bd = d; best = o; } }
return best;
}

function showAptMessage(text) {
app.aptMsg = { text: String(text), until: Date.now() + 2600 };
}

function updateApartmentWalk(dt) {
const ag = app.aptGame;
if (!ag || !app.planetGame || !app.planetGame.aptOpen) return;
ag.time += dt;
const keys = app.planetKeys || (app.planetKeys = new Set());
let dir = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
if (dir !== 0) { ag.targetX = null; ag.facing = dir; ag.walk += dt * 7; }
else if (ag.targetX != null) {
const dx = ag.targetX - ag.x;
if (Math.abs(dx) < 1.2) ag.targetX = null;
else { dir = dx > 0 ? 1 : -1; ag.facing = dir; ag.walk += dt * 7; }
}
if (dir !== 0) ag.x = clamp(ag.x + dir * 38 * dt, 5, 95);
if (el.aptPlayer) {
el.aptPlayer.style.left = ag.x.toFixed(2) + '%';
el.aptPlayer.style.transform = 'translateX(-50%) scaleX(' + (ag.facing >= 0 ? 1 : -1) + ')';
el.aptPlayer.classList.toggle('walking', dir !== 0);
}
if (el.aptPrompt) {
let txt = '';
const obj = aptNearestObject(ag.x);
if (app.aptMsg && Date.now() < app.aptMsg.until) txt = app.aptMsg.text;
else if (obj) txt = obj.label();
if (el.aptPrompt.textContent !== txt) el.aptPrompt.textContent = txt;
el.aptPrompt.classList.toggle('hidden', !txt);
}
}

function apartmentInteract() {
const ag = app.aptGame;
if (!ag) return;
const obj = aptNearestObject(ag.x);
if (!obj) return;
if (obj.id === 'door') { closeApartment(); return; }
if (obj.id === 'desk') {
const due = Math.max(0, Math.floor(playerProgress.rentDue || 0));
if (due <= 0) { showAptMessage('Квартплата уже оплачена.'); return; }
const res = payRent();
if (res === 'ok') showAptMessage('Квартплата оплачена: -' + due + ' \u2726');
else showAptMessage('Не хватает кристаллов: нужно ' + due + ' \u2726');
return;
}
if (obj.id === 'fridge') {
if ((playerProgress.food || 0) > 0) {
playerProgress.food -= 1;
savePlayerProgress();
refreshApartmentStats();
showAptMessage('Вы поели. Еды осталось: ' + playerProgress.food);
} else showAptMessage('Холодильник пуст — купите продукты в магазине.');
return;
}
if (obj.id === 'bed') { showAptMessage('Вы отдохнули на кровати. Как хорошо дома!'); return; }
if (obj.id === 'sofa') { showAptMessage('Вы посидели на диване и посмотрели в окно.'); return; }
}

function openApartment(g, first) {
const gg = g || app.planetGame;
if (!gg) return false;
gg.aptOpen = true;
app.apartmentOpen = true;
if (app.planetKeys) app.planetKeys.clear();
tickRent();
app.aptGame = { x: 32, targetX: null, facing: 1, walk: 0, time: 0 };
app.aptMsg = null;
refreshApartmentStats();
const nearB = nearestEarthBuilding(gg);
const aptTitle = first ? 'Ваша квартира' : (nearB && nearB.kind === 'home' ? 'Ваш дом' : 'Дом на Земле');
if (el.aptTitle) el.aptTitle.textContent = aptTitle;
if (el.aptText) el.aptText.textContent = 'Вы дома. Ходите по комнате: A/D, стрелки или клик; E — действие у предмета (дверь — выйти, стол — квартплата кристаллами, холодильник — поесть, кровать и диван — отдохнуть). Деньги зарабатывают на работе в городе, продукты покупают в магазине.';
if (el.apartment) el.apartment.classList.remove('hidden');
if (el.planetAction) el.planetAction.classList.add('hidden');
updateApartmentWalk(0);
if (el.aptExitBtn) el.aptExitBtn.focus();
return true;
}

function closeApartment() {
const g = app.planetGame;
if (g) {
g.aptOpen = false;
g._actionPrompt = null;
if (app.planetKeys) app.planetKeys.clear();
}
app.apartmentOpen = false;
app.aptGame = null;
app.aptMsg = null;
if (el.aptPrompt) el.aptPrompt.classList.add('hidden');
if (el.apartment) el.apartment.classList.add('hidden');
if (el.aptExitBtn) el.aptExitBtn.blur();
}

// ── Отрисовка Земли ─────────────────────────────────────────────
function drawEarthBuildings(g, cam, baseY) {
for (const b of g.buildings || []) {
const sx = b.x - cam;
if (sx < -420 || sx > W + 420) continue;
const gy = baseY + planetTerrainY(g.seed, b.x);
const x0 = sx - b.w / 2, top = gy - b.h;
const wall = ctx.createLinearGradient(x0, top, x0 + b.w, gy);
wall.addColorStop(0, b.wall || '#dfd5c2');
wall.addColorStop(1, mixHex(b.wall || '#dfd5c2', '#3a3b52', 0.32));
ctx.fillStyle = wall;
ctx.fillRect(x0, top, b.w, b.h);
// Крыша
ctx.fillStyle = b.roof || '#7a3b34';
if (b.kind === 'tower') {
ctx.fillRect(x0 - 5, top - 12, b.w + 10, 14);
ctx.fillRect(sx - 3, top - 36, 6, 26);
} else {
ctx.beginPath();
ctx.moveTo(x0 - 10, top);
ctx.lineTo(sx, top - (b.kind === 'market' ? 46 : 54));
ctx.lineTo(x0 + b.w + 10, top);
ctx.closePath();
ctx.fill();
}
// Окна
const cols = Math.max(2, Math.floor(b.w / 44));
const rows = Math.max(1, Math.floor((b.h - 60) / 50));
const cw = b.w / cols;
const doorCol = Math.floor(cols / 2);
for (let r = 0; r < rows; r++) {
for (let c = 0; c < cols; c++) {
if (isEarthInteractiveBuilding(b)) {
if (r === rows - 1 && c === doorCol) continue;
}
const wx = x0 + c * cw + cw * 0.24;
const wy = top + 16 + r * 50;
ctx.fillStyle = (r + c) % 3 === 0 ? 'rgba(255, 226, 150, 0.88)' : 'rgba(150, 195, 235, 0.72)';
ctx.fillRect(wx, wy, cw * 0.52, 28);
ctx.strokeStyle = 'rgba(30, 36, 60, 0.35)';
ctx.lineWidth = 2;
ctx.strokeRect(wx, wy, cw * 0.52, 28);
}
}
if (isEarthInteractiveBuilding(b)) {
// Дверь
const dw = 34, dh = 56;
const dx = sx - dw / 2, dy = gy - dh;
ctx.fillStyle = '#5a3a24';
ctx.beginPath();
if (typeof ctx.roundRect === 'function') ctx.roundRect(dx, dy, dw, dh, 6); else ctx.rect(dx, dy, dw, dh);
ctx.fill();
ctx.fillStyle = '#d9b36a';
ctx.beginPath(); ctx.arc(dx + dw - 8, dy + dh * 0.52, 2.6, 0, TAU); ctx.fill();
if (b.label) {
ctx.font = '600 15px "Segoe UI", sans-serif';
ctx.textAlign = 'center';
const tw = ctx.measureText(b.label).width + 20;
ctx.fillStyle = 'rgba(10, 14, 30, 0.78)';
ctx.beginPath();
if (typeof ctx.roundRect === 'function') ctx.roundRect(sx - tw / 2, dy - 38, tw, 26, 8); else ctx.rect(sx - tw / 2, dy - 38, tw, 26);
ctx.fill();
ctx.fillStyle = '#ffe9b0';
ctx.fillText(b.label, sx, dy - 19);
ctx.textAlign = 'left';
}
}
}
}

function drawEarthPerson(g, pp, baseY, t) {
const sx = pp.x - g.camX;
if (sx < -70 || sx > W + 70) return;
const pty = planetTerrainY(g.seed, pp.x);
const gy = baseY + ((g.waterLevel != null && pty > g.waterLevel - 2) ? g.waterLevel - 2 : pty);
const stride = Math.sin(t * 6 * pp.speed + pp.phase) * 0.8;
ctx.save();
ctx.translate(sx, gy);
ctx.scale((pp.dir >= 0 ? 1 : -1) * pp.scale, pp.scale);
ctx.fillStyle = 'rgba(0,0,0,0.25)';
ctx.beginPath(); ctx.ellipse(0, 1, 14, 4, 0, 0, TAU); ctx.fill();
ctx.strokeStyle = pp.pants;
ctx.lineWidth = 6;
ctx.lineCap = 'round';
ctx.beginPath(); ctx.moveTo(-3, -20); ctx.lineTo(-3 - stride * 8, 0); ctx.stroke();
ctx.beginPath(); ctx.moveTo(3, -20); ctx.lineTo(3 + stride * 8, 0); ctx.stroke();
ctx.fillStyle = pp.shirt;
ctx.beginPath();
if (typeof ctx.roundRect === 'function') ctx.roundRect(-9, -42, 18, 24, 6); else ctx.rect(-9, -42, 18, 24);
ctx.fill();
ctx.strokeStyle = pp.shirt;
ctx.lineWidth = 5;
ctx.beginPath(); ctx.moveTo(4, -38); ctx.lineTo(10 + stride * 5, -26); ctx.stroke();
ctx.fillStyle = pp.skin;
ctx.beginPath(); ctx.arc(0, -50, 8, 0, TAU); ctx.fill();
ctx.fillStyle = pp.hair;
ctx.beginPath(); ctx.arc(0, -52, 8, Math.PI, TAU); ctx.fill();
ctx.restore();
}

// ── Кат-сцена «Домой» ─────────────────────────────────────────
function resizeHomeCutCanvas() {
const cv = el.homeCutCanvas;
if (!cv) return;
const w = Math.max(1, Math.round(W * DPR)), h = Math.max(1, Math.round(H * DPR));
if (cv.width !== w) cv.width = w;
if (cv.height !== h) cv.height = h;
}

function drawCutRocket(cc, x, y, scale, angle, flame) {
cc.save();
cc.translate(x, y);
cc.rotate(angle + Math.PI / 2);
cc.scale(scale, scale);
cc.fillStyle = '#dfe8f5';
cc.beginPath(); cc.moveTo(0, -22); cc.lineTo(10, 5); cc.lineTo(-10, 5); cc.closePath(); cc.fill();
cc.fillStyle = '#7fb8ff';
cc.beginPath(); cc.ellipse(0, -5, 4, 4, 0, 0, TAU); cc.fill();
cc.fillStyle = '#e0573e';
cc.beginPath(); cc.moveTo(-10, 7); cc.lineTo(-16, 17); cc.lineTo(-7, 12); cc.closePath(); cc.fill();
cc.beginPath(); cc.moveTo(10, 7); cc.lineTo(16, 17); cc.lineTo(7, 12); cc.closePath(); cc.fill();
if (flame) {
const fl = 22 + Math.random() * 12;
cc.fillStyle = '#ffb347';
cc.beginPath(); cc.moveTo(-5, 12); cc.lineTo(0, 12 + fl); cc.lineTo(5, 12); cc.closePath(); cc.fill();
cc.fillStyle = '#fff3c4';
cc.beginPath(); cc.moveTo(-2.4, 12); cc.lineTo(0, 12 + fl * 0.5); cc.lineTo(2.4, 12); cc.closePath(); cc.fill();
}
cc.restore();
}

function startHomeCutscene() {
if (!app.planetGame || app.planetGame.isEarth || app.homeCutscene) return false;
const from = app.planetGame.name || 'планеты';
const c2 = app.planetGame.c2 || '#4c9f63';
finishPlanetGame();
app.homeCutscene = { t: 0, from, c2, caption: null };
if (el.homeCut) el.homeCut.classList.remove('hidden');
resizeHomeCutCanvas();
if (el.homeCutCaption) el.homeCutCaption.textContent = '';
updateCursor();
return true;
}

function updateHomeCutscene(dt) {
const c = app.homeCutscene;
if (!c) return;
c.t += dt;
if (c.t >= HOME_CUT_DURATION) finishHomeCutscene();
}

function finishHomeCutscene() {
if (app.homeCutscene) {
app.homeCutscene = null;
if (el.homeCut) el.homeCut.classList.add('hidden');
}
startEarthSurface({ arrival: true });
}

function renderHomeCutscene(now) {
const c = app.homeCutscene;
const cv = el.homeCutCanvas;
if (!c || !cv) return;
resizeHomeCutCanvas();
const cc = cv.getContext('2d');
const w = W, h = H;
cc.setTransform(DPR, 0, 0, DPR, 0, 0);
cc.clearRect(0, 0, w, h);
const bg = cc.createLinearGradient(0, 0, 0, h);
bg.addColorStop(0, '#04050e');
bg.addColorStop(1, '#0a0716');
cc.fillStyle = bg;
cc.fillRect(0, 0, w, h);
for (let i = 0; i < 150; i++) {
const sx = jitter(i * 3.1 + 0.7) * w;
const sy = jitter(i * 7.3 + 1.9) * h;
const tw = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(now * (0.7 + jitter(i) * 1.6) + i));
cc.fillStyle = 'rgba(220,235,255,' + ((0.2 + 0.5 * jitter(i * 2.1)) * tw).toFixed(3) + ')';
cc.beginPath(); cc.arc(sx, sy, 0.6 + jitter(i * 5.3) * 1.5, 0, TAU); cc.fill();
}
const t = c.t;
const cx = w / 2, cy = h / 2;
// Масштаб кат-сцены под экран: на телефоне (APK) сцена сжимается, чтобы ракета и планеты не вылетали за край.
const fit = Math.min(1, w / 1000, h / 640);
const rs = 0.65 + 0.35 * fit;
const setCaption = txt => {
if (c.caption === txt) return;
c.caption = txt;
if (el.homeCutCaption) {
el.homeCutCaption.textContent = txt;
}
};

if (t < HOME_CUT_RISE) {
const k = t / HOME_CUT_RISE;
const pr = Math.max(w, h) * 0.62;
const py = h + pr - 250 * fit + k * 130 * fit;
const pg = cc.createRadialGradient(cx - 160 * fit, py - 320 * fit, 60 * rs, cx, py, pr);
pg.addColorStop(0, mixHex(c.c2, '#ffffff', 0.45));
pg.addColorStop(0.6, c.c2);
pg.addColorStop(1, mixHex(c.c2, '#04050e', 0.78));
cc.fillStyle = pg;
cc.beginPath(); cc.arc(cx, py, pr, 0, TAU); cc.fill();
const ry = h * 0.8 - k * h * 0.55;
drawCutRocket(cc, cx, ry, (1.7 + k * 0.4) * rs, -Math.PI / 2, true);
setCaption('Взлёт с планеты «' + c.from + '»');
} else if (t < HOME_CUT_HOLE) {
const k = (t - HOME_CUT_RISE) / (HOME_CUT_HOLE - HOME_CUT_RISE);
const R = (16 + k * 120) * rs;
const glow = cc.createRadialGradient(cx, cy, R * 0.4, cx, cy, R * 2.4);
glow.addColorStop(0, 'rgba(120, 180, 255, 0.5)');
glow.addColorStop(0.5, 'rgba(140, 90, 255, 0.18)');
glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
cc.fillStyle = glow;
cc.beginPath(); cc.arc(cx, cy, R * 2.4, 0, TAU); cc.fill();
for (let i = 0; i < 3; i++) {
cc.strokeStyle = 'rgba(255, 200, 130, ' + (0.55 - i * 0.15) + ')';
cc.lineWidth = 3 * rs;
cc.beginPath();
cc.ellipse(cx, cy, R * (1.35 + i * 0.22), R * (0.42 + i * 0.08), -0.35 + now * 0.3, 0, TAU);
cc.stroke();
}
cc.fillStyle = '#000';
cc.beginPath(); cc.arc(cx, cy, R, 0, TAU); cc.fill();
const rk = clamp(k * 1.25, 0, 1);
const rx = cx - 260 * fit * (1 - rk);
const ry = cy + 240 * fit * (1 - rk);
const sc = Math.max(0.16, 1.7 - rk * 1.5) * rs;
drawCutRocket(cc, rx, ry, sc, Math.atan2(cy - ry, cx - rx), true);
setCaption(k < 0.5 ? 'Перед ракетой открывается чёрная дыра…' : 'Ракета уходит за горизонт событий');
} else if (t < HOME_CUT_TUNNEL) {
const k = (t - HOME_CUT_HOLE) / (HOME_CUT_TUNNEL - HOME_CUT_HOLE);
const maxD = Math.hypot(w, h) * 0.56;
for (let i = 0; i < 90; i++) {
const a = jitter(i * 1.7 + 0.3) * TAU;
const sp = 0.3 + jitter(i * 2.9 + 0.9);
const d0 = ((jitter(i * 4.1 + 1.3) + k * (1.6 + sp)) % 1) * maxD;
const d1 = d0 + (70 + sp * 90) * rs;
cc.strokeStyle = 'rgba(190, 230, 255, ' + (0.25 + 0.55 * sp) + ')';
cc.lineWidth = (1 + sp * 1.6) * rs;
cc.beginPath();
cc.moveTo(cx + Math.cos(a) * d0, cy + Math.sin(a) * d0);
cc.lineTo(cx + Math.cos(a) * d1, cy + Math.sin(a) * d1);
cc.stroke();
}
cc.fillStyle = 'rgba(255,255,255,' + (0.25 + 0.35 * Math.sin(k * Math.PI)) + ')';
cc.beginPath(); cc.arc(cx, cy, 26 * rs, 0, TAU); cc.fill();
setCaption('Сквозь червоточину — в другую галактику…');
} else if (t < HOME_CUT_WHITE) {
const k = (t - HOME_CUT_TUNNEL) / (HOME_CUT_WHITE - HOME_CUT_TUNNEL);
// Спиральная галактика на фоне
cc.save();
cc.translate(cx, cy);
cc.rotate(now * 0.05);
for (let arm = 0; arm < 2; arm++) {
for (let i = 0; i < 40; i++) {
const rr = (60 + i * 9) * fit;
const th = arm * Math.PI + i * 0.11;
cc.fillStyle = 'rgba(' + (150 + i) + ', ' + (190 + i) + ', 255, ' + (0.12 + i * 0.004) + ')';
cc.beginPath(); cc.arc(Math.cos(th) * rr, Math.sin(th) * rr * 0.55, (5 + i * 0.14) * rs, 0, TAU); cc.fill();
}
}
cc.restore();
const R = (110 - k * 20) * rs;
const glow = cc.createRadialGradient(cx, cy, 2, cx, cy, R * 2.4);
glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
glow.addColorStop(0.3, 'rgba(200, 240, 255, 0.6)');
glow.addColorStop(0.7, 'rgba(90, 180, 255, 0.18)');
glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
cc.fillStyle = glow;
cc.beginPath(); cc.arc(cx, cy, R * 2.4, 0, TAU); cc.fill();
cc.fillStyle = '#ffffff';
cc.beginPath(); cc.arc(cx, cy, R * 0.5, 0, TAU); cc.fill();
for (let i = 0; i < 3; i++) {
cc.strokeStyle = 'rgba(120, 200, 255, ' + (0.6 - i * 0.15) + ')';
cc.lineWidth = 4 * rs;
cc.beginPath();
cc.ellipse(cx, cy, R * (1.1 + i * 0.26), R * (0.34 + i * 0.09), 0.3 + now * 0.35, 0, TAU);
cc.stroke();
}
const rk = clamp(k * 1.3, 0, 1);
const rx = cx + rk * 300 * fit;
const ry = cy - rk * 150 * fit;
drawCutRocket(cc, rx, ry, (0.5 + rk * 0.9) * rs, Math.atan2(-150, 300), false);
setCaption('Белая дыра · галактика Млечный путь');
} else {
const k = clamp((t - HOME_CUT_WHITE) / (HOME_CUT_DURATION - HOME_CUT_WHITE), 0, 1);
const R = (80 * rs) + k * Math.max(w, h) * 0.42;
const ex = cx, ey = cy + (40 + k * 60) * fit;
const eg = cc.createRadialGradient(ex - R * 0.35, ey - R * 0.35, R * 0.1, ex, ey, R);
eg.addColorStop(0, '#8fd4ff');
eg.addColorStop(0.55, '#2f6fd0');
eg.addColorStop(1, '#0b2c66');
cc.fillStyle = eg;
cc.beginPath(); cc.arc(ex, ey, R, 0, TAU); cc.fill();
cc.save();
cc.beginPath(); cc.arc(ex, ey, R, 0, TAU); cc.clip();
for (let i = 0; i < 14; i++) {
const a = jitter(i * 3.7 + 1) * TAU;
const d = jitter(i * 5.1 + 2) * R * 0.8;
cc.fillStyle = i % 3 === 0 ? 'rgba(110, 190, 120, 0.85)' : 'rgba(70, 150, 95, 0.8)';
cc.beginPath();
cc.ellipse(ex + Math.cos(a) * d, ey + Math.sin(a) * d, R * (0.1 + jitter(i * 2.3) * 0.14), R * (0.07 + jitter(i * 4.9) * 0.1), a, 0, TAU);
cc.fill();
}
for (let i = 0; i < 10; i++) {
const a = jitter(i * 6.3 + 3) * TAU + now * 0.05;
const d = jitter(i * 2.9 + 5) * R * 0.85;
cc.fillStyle = 'rgba(255,255,255,0.5)';
cc.beginPath();
cc.ellipse(ex + Math.cos(a) * d, ey + Math.sin(a) * d, R * (0.08 + jitter(i * 1.7) * 0.1), R * (0.03 + jitter(i * 3.3) * 0.04), a, 0, TAU);
cc.fill();
}
cc.restore();
const ag = cc.createRadialGradient(ex, ey, R * 0.96, ex, ey, R * 1.12);
ag.addColorStop(0, 'rgba(130, 200, 255, 0.55)');
ag.addColorStop(1, 'rgba(130, 200, 255, 0)');
cc.fillStyle = ag;
cc.beginPath(); cc.arc(ex, ey, R * 1.12, 0, TAU); cc.fill();
const rk = clamp(k * 1.15, 0, 1);
const rx = cx - 340 * fit * (1 - rk) + 30 * fit;
const ry = cy - 240 * fit * (1 - rk);
drawCutRocket(cc, rx, ry, Math.max(0.4, 1.4 - rk * 0.8) * rs, Math.atan2(120, 300), true);
if (k > 0.9) {
cc.fillStyle = 'rgba(255,255,255,' + (((k - 0.9) / 0.1) * 0.6).toFixed(3) + ')';
cc.fillRect(0, 0, w, h);
}
setCaption('Планета Земля · ваш дом');
}
}

function launchRocketFromPlanet() {
if (!app.planetGame) return false;
if (!playerProgress.built) return false;
const pg = app.planetGame;
const u = activeUniverse();
if (!u) return false;
const planet = u.bodies.find(b => b.id === pg.planetId && !b.dead);
exitPlanetGame();
if (!planet) return false;
const ov = orbitVelocityAt(u, planet.x, planet.y);
let sx = planet.x + planet.radius + 26, sy = planet.y - planet.radius - 26;
// Точка старта не должна попадать внутрь соседней планеты или звезды.
for (let pass = 0; pass < 6; pass++) {
let hit = null;
for (const b of u.bodies) {
if (b.dead || b.id === planet.id) continue;
const bcfg = KINDS[b.kind];
if (!bcfg || (bcfg.type !== 'planet' && bcfg.type !== 'star')) continue;
if (Math.hypot(sx - b.x, sy - b.y) < b.radius + 14) { hit = b; break; }
}
if (!hit) break;
const ang = Math.atan2(planet.y - hit.y, planet.x - hit.x);
const keep = hit.radius + 20 - Math.hypot(sx - hit.x, sy - hit.y);
sx += Math.cos(ang) * keep; sy += Math.sin(ang) * keep;
}
app.rocketGame = {
universeId: u.id,
planetId: planet.id,
planetName: pg.name,
x: sx, y: sy,
vx: planet.vx + (ov.vx - planet.vx) * 0.15 + 20, vy: planet.vy + (ov.vy - planet.vy) * 0.15 - 20,
fuel: rocketStats().fuelMax,
fuelMax: rocketStats().fuelMax,
shield: rocketStats().shield,
angle: -Math.PI / 2,
heading: -Math.PI / 2,
time: 0,
landedOn: planet.id,
landedAt: 0,
};
app._rocketLandGrace = 0.8;
app.planetKeys = app.planetKeys || new Set();
app.planetKeys.clear();
if (el.universeUI) el.universeUI.classList.add('hidden');
if (el.rocketUI) el.rocketUI.classList.remove('hidden');
if (el.rocketHudTitle) el.rocketHudTitle.textContent = 'Ракета у планеты ' + pg.name;
updateRocketHud();
updateCursor();
return true;
}

function updateRocketHud() {
const r = app.rocketGame;
if (!r) return;
if (el.rocketFuel) el.rocketFuel.textContent = String(Math.ceil(r.fuel));
if (el.rocketShield) el.rocketShield.textContent = String(r.shield);
if (el.rocketSpeed) el.rocketSpeed.textContent = String(Math.round(Math.hypot(r.vx, r.vy)));
const u = activeUniverse();
const near = u ? nearestPlanetTo(u, r.x, r.y, 260) : null;
const canLand = near && (near.id !== r.planetId || Math.hypot(near.x - r.x, near.y - r.y) > near.radius + 30);
if (el.rocketHudInfo) {
const dead = r.fuel <= 0;
el.rocketHudInfo.textContent = dead
? 'Двигатель заглох: топливо кончилось · ведите курсором · клик — посадка'
: (canLand
? 'В космосе · клик по экрану — сесть на планету ' + planetDisplayName(near)
: 'В космосе · ведите курсором к точке полёта · клик — посадка');
}
}

const ROCKET_TURN_RATE = 3.2;
const ROCKET_THRUST = 560;
const ROCKET_RETRO = 0.75;
const ROCKET_DAMP = 0.22;

function updateRocketGame(dt) {
const r = app.rocketGame;
if (!r) return;
const u = activeUniverse();
if (!u) { exitRocketGame(); return; }
r.time += dt;
app._rocketLandGrace = Math.max(0, (app._rocketLandGrace || 0) - dt);
const keys = app.planetKeys || (app.planetKeys = new Set());
const st = rocketStats();
const turn = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
let forward = keys.has('KeyW') || keys.has('ArrowUp');
const retro = keys.has('KeyS') || keys.has('ArrowDown');
// Управление курсором: ракета в центре экрана разворачивается носом к указателю
// и, как только нос смотрит на него, сама включает двигатель.
if (app.pointer.overCanvas && turn === 0 && !forward && !retro) {
const dxp = app.pointer.x - W / 2;
const dyp = app.pointer.y - H / 2;
const distP = Math.hypot(dxp, dyp);
if (distP > 26) {
const want = Math.atan2(dyp, dxp);
let diff = want - (r.angle || 0);
diff = Math.atan2(Math.sin(diff), Math.cos(diff));
const maxTurn = ROCKET_TURN_RATE * dt;
r.angle = (r.angle || 0) + clamp(diff, -maxTurn, maxTurn);
const off = Math.atan2(Math.sin(want - r.angle), Math.cos(want - r.angle));
if (Math.abs(off) < 0.55) forward = true;
}
}
r.angle = (r.angle || 0) + turn * ROCKET_TURN_RATE * dt;
const cosA = Math.cos(r.angle), sinA = Math.sin(r.angle);
const engineOn = r.fuel > 0;
if (engineOn && forward) {
const acc = ROCKET_THRUST * st.thrust * dt;
r.vx += cosA * acc;
r.vy += sinA * acc;
r.fuel = Math.max(0, r.fuel - dt * 4.5);
} else if (engineOn && retro) {
const acc = ROCKET_THRUST * st.thrust * ROCKET_RETRO * dt;
r.vx -= cosA * acc;
r.vy -= sinA * acc;
r.fuel = Math.max(0, r.fuel - dt * 3);
}
// Топливо кончилось — двигатель заглох: тяги нет (но поворачивать ракету можно).
// Лёгкое торможение космической среды: ракета не «улетает» от любого касания и лучше слушается.
const drag = Math.exp(-ROCKET_DAMP * dt);
r.vx *= drag; r.vy *= drag;
r.x += r.vx * dt;
r.y += r.vy * dt;
// Соприкосновение с планетой: мягко — посадка, жёстко — отскок (щит смягчает удар).
const surf = nearestPlanetTo(u, r.x, r.y, 400);
if (surf) {
const dx = r.x - surf.x, dy = r.y - surf.y;
const d = Math.hypot(dx, dy) || 1;
if (d < surf.radius + 6) {
const speed = Math.hypot(r.vx, r.vy);
if (speed < 95 && app._rocketLandGrace <= 0) {
r.landedOn = surf.id;
r.planetName = planetDisplayName(surf);
exitRocketGame(true);
startPlanetGame(u, surf);
return;
}
const nx = dx / d, ny = dy / d;
const push = surf.radius + 6 - d;
r.x += nx * push; r.y += ny * push;
const vn = r.vx * nx + r.vy * ny;
if (vn < 0) { r.vx -= 1.7 * vn * nx; r.vy -= 1.7 * vn * ny; }
if (r.shield > 0) r.shield = Math.max(0, r.shield - 1);
else { r.vx *= 0.5; r.vy *= 0.5; }
}
}
if (keys.has('KeyF') || keys.has('Space')) {
const nearest = nearestPlanetTo(u, r.x, r.y, 260);
if (nearest && (nearest.id !== r.planetId || Math.hypot(nearest.x - r.x, nearest.y - r.y) > nearest.radius + 30)) {
r.landedOn = nearest.id;
r.planetName = planetDisplayName(nearest);
exitRocketGame(true);
startPlanetGame(u, nearest);
return;
}
}
updateRocketHud();
}

function nearestPlanetTo(u, x, y, maxD) {
let best = null, bd = Infinity;
for (const b of u.bodies) {
if (b.dead || KINDS[b.kind].type !== 'planet' || b.matter !== 'ordinary') continue;
const d = Math.hypot(b.x - x, b.y - y) - b.radius;
if (d < bd) { bd = d; best = b; }
}
if (!best || bd > maxD) return null;
return best;
}

function tryLandRocket() {
const r = app.rocketGame;
if (!r) return;
const u = activeUniverse();
if (!u) return;
const p = nearestPlanetTo(u, r.x, r.y, 260);
if (p) {
if (p.id === r.planetId && Math.hypot(p.x - r.x, p.y - r.y) < p.radius + 30) return;
r.landedOn = p.id;
r.planetName = planetDisplayName(p);
exitRocketGame(true);
startPlanetGame(u, p);
}
}

function exitRocketGame(keepUniverse) {
if (!app.rocketGame) return;
app.rocketGame = null;
if (app.planetKeys) app.planetKeys.clear();
if (el.rocketUI) el.rocketUI.classList.add('hidden');
if (!keepUniverse) {
if (el.universeUI) el.universeUI.classList.remove('hidden');
const u = activeUniverse();
if (u) {
document.title = u.name + ' — НАЧАЛО';
syncUniverseUI();
renderInspector();
}
}
updateCursor();
}

function drawRocketBody(r) {
ctx.save();
ctx.translate(0, 0);
ctx.rotate(r.angle + Math.PI / 2);
ctx.fillStyle = '#dfe8f5';
ctx.beginPath();
ctx.moveTo(0, -18); ctx.lineTo(8, 4); ctx.lineTo(-8, 4); ctx.closePath(); ctx.fill();
ctx.fillStyle = '#7fb8ff';
ctx.beginPath(); ctx.ellipse(0, -4, 3.2, 3.2, 0, 0, TAU); ctx.fill();
ctx.fillStyle = '#e0573e';
ctx.beginPath(); ctx.moveTo(-8, 6); ctx.lineTo(-13, 14); ctx.lineTo(-6, 10); ctx.closePath(); ctx.fill();
ctx.beginPath(); ctx.moveTo(8, 6); ctx.lineTo(13, 14); ctx.lineTo(6, 10); ctx.closePath(); ctx.fill();
const keys = app.planetKeys;
const engineOn = r.fuel > 0;
const thrusting = engineOn && keys && (keys.has('KeyW') || keys.has('ArrowUp'));
const retro = engineOn && keys && (keys.has('KeyS') || keys.has('ArrowDown'));
if (thrusting) {
const fl = 16 + Math.random() * 10;
ctx.fillStyle = '#ffb347';
ctx.beginPath(); ctx.moveTo(-4, 10); ctx.lineTo(0, 10 + fl); ctx.lineTo(4, 10); ctx.closePath(); ctx.fill();
ctx.fillStyle = '#fff3c4';
ctx.beginPath(); ctx.moveTo(-2, 10); ctx.lineTo(0, 10 + fl * 0.55); ctx.lineTo(2, 10); ctx.closePath(); ctx.fill();
} else if (retro) {
ctx.fillStyle = '#8fd7ff';
ctx.beginPath(); ctx.moveTo(-8, -6); ctx.lineTo(0, -6 - 12 - Math.random() * 6); ctx.lineTo(8, -6); ctx.closePath(); ctx.fill();
}
ctx.restore();
}

function renderRocketGame(now) {
const r = app.rocketGame;
if (!r) return;
ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
ctx.globalAlpha = 1;
ctx.globalCompositeOperation = 'source-over';
const u = activeUniverse();
if (!u) return;
drawBackground(now, true);
const z = Math.max(1.4, (u.view && u.view.zoom) || 1.4);
ctx.save();
ctx.translate(W / 2, H / 2);
ctx.scale(z, z);
ctx.translate(-r.x, -r.y);
drawGalaxyBackdrop(u, u.simTime);
const visible = u.bodies.filter(b => !b.dead).sort((a, b) => bodyLayer(a) - bodyLayer(b));
for (const b of visible) drawBody(u, b, u.simTime);
// Маркер посадки на ближайшую планету.
const nearP = nearestPlanetTo(u, r.x, r.y, 400);
if (nearP) {
ctx.strokeStyle = 'rgba(159,230,255,0.8)';
ctx.lineWidth = 1.6 / z;
ctx.setLineDash([5 / z, 4 / z]);
ctx.beginPath(); ctx.arc(nearP.x, nearP.y, nearP.radius + 14 / z, 0, TAU); ctx.stroke();
ctx.setLineDash([]);
}
ctx.save();
ctx.translate(r.x, r.y);
drawRocketBody(r);
ctx.restore();
ctx.restore();
drawVignette();
}

function toggleRocketFromMenu() {
if (app.mode !== 'menu') return;
openRocketModal();
}

const PLANET_PHONE_KEYS = new Set();

function updatePlanetGame(dt) {
const g = app.planetGame;
if (!g) return;
g.time += dt;
if (g.aptOpen) { updateApartmentWalk(dt); return; }
if (g.autoWalk && (g.phoneOpen || g.arrival)) g.autoWalk = null;
const keys = (g.phoneOpen || g.arrival) ? PLANET_PHONE_KEYS : (app.planetKeys || (app.planetKeys = new Set()));
const p = g.player;
// Подсказка действий на Земле.
if (el.planetAction) {
const prompt = (g._toast && g.time < g._toast.until) ? g._toast.text : planetActionPrompt(g);
if (g._actionPrompt !== prompt) {
g._actionPrompt = prompt;
el.planetAction.textContent = prompt;
el.planetAction.classList.toggle('hidden', !prompt);
}
}
const left = keys.has('KeyA') || keys.has('ArrowLeft');
const right = keys.has('KeyD') || keys.has('ArrowRight');
const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
let dir = (right ? 1 : 0) - (left ? 1 : 0);
// Автоход к зданию, по которому кликнули: человечек доходит и входит.
if (g.autoWalk && (dir !== 0 || g.phoneOpen || g.arrival)) g.autoWalk = null;
if (g.autoWalk) {
const aw = g.autoWalk;
const b = Array.isArray(g.buildings) ? g.buildings.find(x => x.kind === aw.kind && Math.abs(x.x - aw.x) < 1) : null;
if (!b) g.autoWalk = null;
else {
const dxa = b.x - p.x;
if (Math.abs(dxa) < 26) {
g.autoWalk = null;
p.vx = 0;
planetInteract();
return;
}
dir = dxa > 0 ? 1 : -1;
}
}
// Управление курсором: человечек идёт к указателю, если клавиши не нажаты.
if (TOUCH_CONTROL && dir === 0 && !g.phoneOpen && !g.arrival && !g.autoWalk && app.pointer.overCanvas) {
const pointerX = g.camX + app.pointer.x;
const dpx = pointerX - p.x;
if (Math.abs(dpx) > 14) dir = dpx > 0 ? 1 : -1;
}
const suitK = (rocketStats().walk || 1);
const maxV = (REALISTIC_GFX && run ? 430 : 270) * suitK;
if (dir !== 0) p.facing = dir;
const target = dir * maxV;
const accel = p.onGround ? 2600 : 1400;
if (g.autoWalk && Math.abs(p.vx) < maxV) p.vx = clamp(p.vx + dir * accel * dt, -maxV, maxV);
else if (p.vx < target) p.vx = Math.min(target, p.vx + accel * dt);
else if (p.vx > target) p.vx = Math.max(target, p.vx - accel * dt);
// Прибытие домой после кат-сцены: человечек сам идёт к своему дому и заходит в квартиру.
if (g.arrival) {
const homeB = Array.isArray(g.buildings) ? g.buildings.find(b => b.kind === 'home') : null;
if (homeB) {
const dxh = homeB.x - p.x;
p.facing = dxh >= 0 ? 1 : -1;
p.vx = clamp(dxh * 4, -240, 240);
if (Math.abs(dxh) < 26) {
p.vx = 0;
g.arrival = false;
openApartment(g, true);
return;
}
} else {
g.arrival = false;
}
}
const jumpHeld = keys.has('Space') || keys.has('KeyW') || keys.has('ArrowUp');
if (jumpHeld && p.onGround) { p.vy = -590 * g.gravity; p.onGround = false; }
// Инструмент «Деревья»: F / рубить ближайшее дерево или сажать новое.
if ((keys.has('KeyF') || keys.has('Enter')) && !g._treeLock) {
g._treeLock = true;
const planted = plantPlanetTree(g);
if (!planted) {
// не сажаем — пробуем срубить ближайшее дерево в пределах досягаемости.
const hit = nearestTreeIndex(g.trees, p.x, 70);
if (hit >= 0) chopPlanetTree(g, hit);
}
}
if (!keys.has('KeyF') && !keys.has('Enter')) g._treeLock = false;
if (g._fHandled) { g._fHandled = false; }
// Рост посаженных деревьев (если хранился возраст саженцев).
if (Array.isArray(g.saplings)) {
for (const s of g.saplings) s.age = (s.age || 0) + dt;
for (let i = g.saplings.length - 1; i >= 0; i--) {
if (g.saplings[i].age > 6) { g.trees.push(g.saplings[i].x); g.saplings.splice(i, 1); }
}
}
p.vy += 1500 * dt;
if (p.vy > 1600) p.vy = 1600;
p.x += p.vx * dt;
p.y += p.vy * dt;
p.x = clamp(p.x, -4000, 4000);
const terrainY = planetTerrainY(g.seed, p.x);
g.playerInWater = g.waterLevel != null && terrainY > g.waterLevel - 6;
// В воде человечек плывёт по поверхности: ноги у кромки воды, тело покачивается.
const gy = g.playerInWater ? g.waterLevel - 6 + Math.sin(g.time * 2.1 + p.x * 0.01) * 2.4 : terrainY;
if (p.y >= gy) { p.y = gy; if (p.vy > 0) p.vy = 0; p.onGround = true; }
else p.onGround = false;
p.walk += dt * (p.onGround ? (1 + Math.abs(p.vx) * 0.012) : 0.4);

const targetCam = p.x - W * 0.42;
g.camX += (targetCam - g.camX) * Math.min(1, dt * 5);

// Сбор кристаллов рядом с игроком (на Земле кристаллов нет).
if (!g.isEarth) {
const drillK = rocketStats().drill || 1;
for (let cell = Math.floor((p.x - 40) / CRYSTAL_CELL); cell <= Math.floor((p.x + 40) / CRYSTAL_CELL); cell++) {
if (g.collected.has(cell)) continue;
if (jitter(g.seed + cell * 9.3) < 0.35) continue;
const wx = cell * CRYSTAL_CELL + 60 + jitter(g.seed + cell * 2.1) * (CRYSTAL_CELL - 120);
const cyTerrain = planetTerrainY(g.seed, wx);
if (g.waterLevel != null && cyTerrain > g.waterLevel - 6) continue;
const cy = cyTerrain - 30;
if (Math.abs(p.x - wx) < 26 && Math.abs((p.y - 22) - cy) < 55) {
g.collected.add(cell);
g.score += drillK;
addCrystals(drillK);
}
}
}

// Люди на Земле гуляют по своим делам.
if (Array.isArray(g.people)) {
for (const pp of g.people) {
pp.x = pp.homeX + Math.sin(g.time * pp.speed + pp.phase) * pp.amp;
pp.dir = Math.cos(g.time * pp.speed + pp.phase) >= 0 ? 1 : -1;
}
}

// Существа планеты: птицы летают, насекомые снуют, звери и рептилии бродят, лишайник лежит.
for (const cr of g.creatures) {
if (cr.sp === 'bird') {
cr.x = cr.homeX + Math.sin(g.time * 0.45 + cr.phase) * 280;
cr.y = -300 + Math.sin(g.time * 0.9 + cr.phase) * 50;
} else if (cr.sp === 'insect') {
cr.x = cr.homeX + Math.sin(g.time * 1.5 + cr.phase) * 50;
cr.y = planetTerrainY(g.seed, cr.x);
} else if (cr.sp === 'lichen') {
cr.x = cr.homeX;
cr.y = planetTerrainY(g.seed, cr.x);
} else {
cr.x = cr.homeX + Math.sin(g.time * 0.32 + cr.phase) * 190;
cr.dir = Math.cos(g.time * 0.32 + cr.phase) >= 0 ? 1 : -1;
cr.y = planetTerrainY(g.seed, cr.x);
}
}

const dm = Math.round(p.x) + ' м';
if (el.planetDist && el.planetDist.textContent !== dm) el.planetDist.textContent = dm;
if (g.phoneOpen) {
g._phoneTick = (g._phoneTick || 0) + dt;
if (g._phoneTick >= 0.4) { g._phoneTick = 0; refreshPlanetPhone(); }
}
}

function drawPlanetRidge(g, off, baseY, height, freq, color, alpha, scale) {
ctx.save();
ctx.globalAlpha = alpha;
ctx.fillStyle = color;
ctx.beginPath();
ctx.moveTo(-20, H + 10);
for (let sx = -20; sx <= W + 20; sx += 14) {
const wx = sx + off;
const h = Math.sin(wx * freq + g.seed * 0.01) * 0.5 + Math.sin(wx * freq * 2.3 + g.seed * 0.013) * 0.3 + Math.sin(wx * freq * 5.1 + 1.7) * 0.2;
const y = baseY - height * (0.55 + 0.45 * h * scale);
ctx.lineTo(sx, y);
}
ctx.lineTo(W + 20, H + 10);
ctx.closePath();
ctx.fill();
ctx.restore();
}

function drawPlanetGround(g, cam, baseY) {
const pal = g.pal;
ctx.save();
ctx.beginPath();
ctx.moveTo(-10, H + 10);
for (let sx = -10; sx <= W + 10; sx += 12) {
const wx = cam + sx;
ctx.lineTo(sx, baseY + planetTerrainY(g.seed, wx));
}
ctx.lineTo(W + 10, H + 10);
ctx.closePath();
// Градиент тянется от уровня земли до самого низа экрана: под землёй не остаётся тёмной полосы.
const deep = H + 60;
const grd = ctx.createLinearGradient(0, baseY - 140, 0, deep);
const span = Math.max(1, deep - (baseY - 140));
grd.addColorStop(0, pal.groundTop);
grd.addColorStop(clamp((baseY + 60 - (baseY - 140)) / span, 0.05, 0.9), mixHex(pal.groundTop, pal.groundMid, 0.55));
grd.addColorStop(clamp((H - (baseY - 140)) / span, 0.2, 0.95), pal.groundMid);
grd.addColorStop(1, pal.groundDeep);
ctx.fillStyle = grd;
ctx.fill();
ctx.lineWidth = REALISTIC_GFX ? 3 : 2;
ctx.strokeStyle = hexToRgba(pal.groundTop, 0.9);
ctx.beginPath();
let started = false;
for (let sx = -10; sx <= W + 10; sx += 12) {
const wx = cam + sx;
const y = baseY + planetTerrainY(g.seed, wx);
if (!started) { ctx.moveTo(sx, y); started = true; } else ctx.lineTo(sx, y);
}
ctx.stroke();
// Кристаллы и камни у поверхности.
if (REALISTIC_GFX) {
for (let i = 0; i < 46; i++) {
const cell = Math.floor(cam / 90) + i;
const wx = cell * 90 + jitter(g.seed + cell * 3.7) * 80;
const y = baseY + planetTerrainY(g.seed, wx);
const sx = wx - cam;
if (sx < -20 || sx > W + 20) continue;
const kind = jitter(g.seed + cell * 7.1);
if (kind < 0.62) {
ctx.strokeStyle = hexToRgba(pal.treeLight, 0.5);
ctx.lineWidth = 1.1;
for (let b = 0; b < 3; b++) {
ctx.beginPath();
ctx.moveTo(sx + b * 3, y + 2);
ctx.lineTo(sx + b * 3 + (jitter(cell + b) - 0.5) * 8, y - 9 - jitter(cell + b * 2) * 9);
ctx.stroke();
}
} else {
ctx.fillStyle = hexToRgba(pal.groundMid, 0.8);
ctx.beginPath();
ctx.ellipse(sx, y + 3, 4 + jitter(cell) * 4, 2.4, 0, 0, TAU);
ctx.fill();
}
}
}
ctx.restore();
}

function drawPlanetWater(g, cam, baseY, t) {
const lvl = g.waterLevel;
if (lvl == null) return;
const pal = g.pal;
const waterTop = pal.water || '#63c9ff';
const waterDeep = pal.waterDeep || '#17518f';
const waveAt = sx => Math.sin((cam + sx) * 0.021 + t * 1.9) * 1.8 + Math.sin((cam + sx) * 0.047 - t * 2.6) * 1.1;
const step = 8;
const segs = [];
let start = null;
for (let sx = -step * 2; sx <= W + step * 2; sx += step) {
const under = planetTerrainY(g.seed, cam + sx) > lvl;
if (under && start === null) start = sx;
else if (!under && start !== null) { segs.push([start, sx]); start = null; }
}
if (start !== null) segs.push([start, W + step * 2]);
ctx.save();
for (const seg of segs) {
const x0 = seg[0], x1 = seg[1];
if (x1 - x0 < step) continue;
ctx.save();
ctx.beginPath();
for (let sx = x0; sx <= x1; sx += step) {
const y = baseY + lvl + waveAt(sx);
if (sx === x0) ctx.moveTo(sx, y); else ctx.lineTo(sx, y);
}
for (let sx = x1; sx >= x0; sx -= step) {
ctx.lineTo(sx, baseY + planetTerrainY(g.seed, cam + sx) + 3);
}
ctx.closePath();
const grd = ctx.createLinearGradient(0, baseY + lvl - 4, 0, H + 30);
grd.addColorStop(0, hexToRgba(waterTop, 0.64));
grd.addColorStop(0.3, hexToRgba(mixHex(waterTop, waterDeep, 0.55), 0.78));
grd.addColorStop(1, hexToRgba(waterDeep, 0.92));
ctx.fillStyle = grd;
ctx.fill();
// Светлая кромка и блики на воде.
ctx.strokeStyle = hexToRgba(mixHex(waterTop, '#ffffff', 0.55), 0.8);
ctx.lineWidth = 2.2;
ctx.beginPath();
for (let sx = x0; sx <= x1; sx += step) {
const y = baseY + lvl + waveAt(sx);
if (sx === x0) ctx.moveTo(sx, y); else ctx.lineTo(sx, y);
}
ctx.stroke();
ctx.globalCompositeOperation = 'lighter';
for (let i = 0; i < 26; i++) {
const wx = Math.floor((cam + x0) / 60) * 60 + i * 60 + jitter(g.seed + i * 3.3) * 50;
const sx = wx - cam;
if (sx < x0 || sx > x1) continue;
const wy = planetTerrainY(g.seed, wx);
if (wy <= lvl + 2) continue;
const cy = baseY + lvl + 6 + jitter(g.seed + i * 7.7) * Math.min(40, wy - lvl - 4);
const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.4 + i * 1.7));
ctx.fillStyle = 'rgba(225, 245, 255,' + (0.18 + 0.32 * tw).toFixed(3) + ')';
ctx.beginPath();
ctx.ellipse(sx + Math.sin(t * 0.8 + i) * 6, cy, 9 + jitter(i) * 8, 1.4, 0, 0, TAU);
ctx.fill();
}
ctx.restore();
}
ctx.restore();
if (Array.isArray(g.fish)) drawPlanetFish(g, cam, baseY, t);
}

function drawPlanetFish(g, cam, baseY, t) {
const lvl = g.waterLevel;
if (lvl == null) return;
ctx.save();
ctx.globalAlpha = 0.85;
for (const f of g.fish) {
const fx = f.homeX + Math.sin(t * f.speed + f.phase) * f.amp;
const sx = fx - cam;
if (sx < -40 || sx > W + 40) continue;
const ty = planetTerrainY(g.seed, fx);
if (ty <= lvl + 4) continue;
const fy = baseY + Math.min(ty - 10, lvl + f.depth);
const dir = Math.cos(t * f.speed + f.phase) >= 0 ? 1 : -1;
ctx.save();
ctx.translate(sx, fy);
ctx.scale(dir * f.size, f.size);
ctx.fillStyle = f.c;
ctx.beginPath();
ctx.ellipse(0, 0, 9, 4, 0, 0, TAU);
ctx.fill();
ctx.beginPath();
ctx.moveTo(-7, 0);
ctx.lineTo(-14, -5);
ctx.lineTo(-14, 5);
ctx.closePath();
ctx.fill();
ctx.restore();
}
ctx.restore();
}

function drawPlanetTrees(g, cam, baseY) {
const pal = g.pal;
// Деревья планеты: растут в местах из списка g.trees, саженцы — молодые ростки.
const list = Array.isArray(g.trees) ? g.trees : [];
const saplings = Array.isArray(g.saplings) ? g.saplings : [];
for (let ti = 0; ti < list.length; ti++) {
const wx = list[ti];
const sx = wx - cam;
if (sx < -140 || sx > W + 140) continue;
const groundY = baseY + planetTerrainY(g.seed, wx);
const h = 64 + jitter(wx * 0.37) * 76;
ctx.fillStyle = mixHex(pal.groundDeep, '#3a2a1e', 0.5);
ctx.fillRect(sx - 3, groundY - h * 0.55, 6, h * 0.55 + 4);
const cxn = sx, cyn = groundY - h * 0.62;
for (let k = 0; k < 4; k++) {
const ox = (jitter(ti * 5 + k + wx * 0.01) - 0.5) * h * 0.34;
const oy = (jitter(ti * 7 + k + wx * 0.02) - 0.5) * h * 0.26;
const rad = h * (0.28 + 0.1 * jitter(ti + k + wx * 0.03));
const cg = ctx.createRadialGradient(cxn + ox - rad * 0.3, cyn + oy - rad * 0.35, rad * 0.1, cxn + ox, cyn + oy, rad);
cg.addColorStop(0, mixHex(pal.tree, pal.treeLight, 0.55));
cg.addColorStop(1, pal.treeDark);
ctx.fillStyle = cg;
ctx.beginPath();
ctx.arc(cxn + ox, cyn + oy, rad, 0, TAU);
ctx.fill();
}
}
for (const s of saplings) {
const sx = s.x - cam;
if (sx < -40 || sx > W + 40) continue;
const groundY = baseY + planetTerrainY(g.seed, s.x);
const h = 10 + (s.age || 0) * 5;
ctx.strokeStyle = pal.tree;
ctx.lineWidth = 2.4;
ctx.beginPath();
ctx.moveTo(sx, groundY);
ctx.lineTo(sx, groundY - h);
ctx.stroke();
ctx.fillStyle = mixHex(pal.tree, pal.treeLight, 0.5);
ctx.beginPath();
ctx.arc(sx, groundY - h, 4 + h * 0.18, 0, TAU);
ctx.fill();
}
}

function drawPlanetCreature(g, cr, baseY, t) {
const sx = cr.x - g.camX;
if (sx < -80 || sx > W + 80) return;
const cwy = (g.waterLevel != null && cr.sp !== 'bird' && cr.y > g.waterLevel - 4) ? g.waterLevel - 4 : cr.y;
const sy = baseY + cwy;
ctx.save();
if (cr.sp === 'bird') {
const flap = Math.sin(t * 9 + cr.phase) * 9;
ctx.strokeStyle = cr.c;
ctx.lineWidth = 2.2;
ctx.lineCap = 'round';
ctx.beginPath();
ctx.moveTo(sx - 12, sy - flap);
ctx.quadraticCurveTo(sx - 5, sy - 4, sx, sy);
ctx.quadraticCurveTo(sx + 5, sy - 4, sx + 12, sy - flap);
ctx.stroke();
ctx.fillStyle = '#fff';
ctx.beginPath();
ctx.arc(sx, sy, 1.8, 0, TAU);
ctx.fill();
} else if (cr.sp === 'insect') {
for (let k = 0; k < 3; k++) {
const ox = Math.sin(t * 4 + cr.phase + k * 2.1) * 14;
ctx.fillStyle = hexToRgba(cr.c, 0.9);
ctx.beginPath();
ctx.arc(sx + ox, sy - 8 - Math.abs(Math.sin(t * 6 + k)) * 6, 2.1, 0, TAU);
ctx.fill();
}
} else if (cr.sp === 'lichen') {
ctx.fillStyle = hexToRgba(cr.c, 0.75);
for (let k = 0; k < 5; k++) {
ctx.beginPath();
ctx.ellipse(sx + (k - 2) * 7, sy - 2, 5, 2.4, 0, 0, TAU);
ctx.fill();
}
} else if (cr.sp === 'reptile') {
const d = cr.dir || 1;
ctx.fillStyle = cr.c;
ctx.beginPath();
ctx.ellipse(sx, sy - 5, 10, 4.5, 0, 0, TAU);
ctx.fill();
ctx.beginPath();
ctx.arc(sx + d * 9, sy - 8, 3.4, 0, TAU);
ctx.fill();
ctx.strokeStyle = cr.c;
ctx.lineWidth = 2;
ctx.beginPath();
ctx.moveTo(sx - d * 9, sy - 5);
ctx.lineTo(sx - d * 19, sy - 1 + Math.sin(t * 5 + cr.phase) * 3);
ctx.stroke();
} else {
const d = cr.dir || 1;
const walk = Math.sin(t * 5 + cr.phase) * 3;
ctx.fillStyle = cr.c;
ctx.beginPath();
ctx.ellipse(sx, sy - 10, 12, 7, 0, 0, TAU);
ctx.fill();
ctx.beginPath();
ctx.arc(sx + d * 11, sy - 16, 5, 0, TAU);
ctx.fill();
ctx.strokeStyle = cr.c;
ctx.lineWidth = 2.2;
for (let k = 0; k < 2; k++) {
ctx.beginPath();
ctx.moveTo(sx - 5 + k * 10, sy - 5);
ctx.lineTo(sx - 5 + k * 10 + (k ? walk : -walk), sy);
ctx.stroke();
}
}
ctx.restore();
}

function drawPlanetCrystals(g, cam, baseY, t) {
const c0 = Math.floor((cam - 60) / CRYSTAL_CELL);
const c1 = Math.ceil((cam + W + 60) / CRYSTAL_CELL);
for (let cell = c0; cell <= c1; cell++) {
if (g.collected.has(cell)) continue;
if (jitter(g.seed + cell * 9.3) < 0.35) continue;
const wx = cell * CRYSTAL_CELL + 60 + jitter(g.seed + cell * 2.1) * (CRYSTAL_CELL - 120);
const cty = planetTerrainY(g.seed, wx);
if (g.waterLevel != null && cty > g.waterLevel - 6) continue;
const gy = baseY + cty;
const sx = wx - cam;
const bob = Math.sin(t * 2.2 + cell) * 5;
const cy = gy - 30 + bob;
const cg = ctx.createRadialGradient(sx, cy, 1, sx, cy, 26);
cg.addColorStop(0, 'rgba(150,235,255,0.65)');
cg.addColorStop(1, 'rgba(150,235,255,0)');
ctx.fillStyle = cg;
ctx.beginPath();
ctx.arc(sx, cy, 26, 0, TAU);
ctx.fill();
ctx.fillStyle = '#c9f4ff';
ctx.beginPath();
ctx.moveTo(sx, cy - 13);
ctx.lineTo(sx + 7, cy - 2);
ctx.lineTo(sx + 3, cy + 10);
ctx.lineTo(sx - 4, cy + 10);
ctx.lineTo(sx - 7, cy - 2);
ctx.closePath();
ctx.fill();
ctx.fillStyle = 'rgba(255,255,255,0.8)';
ctx.beginPath();
ctx.moveTo(sx, cy - 13);
ctx.lineTo(sx + 2, cy - 2);
ctx.lineTo(sx - 2, cy + 2);
ctx.closePath();
ctx.fill();
}
}

function drawPlanetPlayer(g, baseY) {
const p = g.player;
const sx = p.x - g.camX;
const sy = baseY + p.y;
const gyS = baseY + planetTerrainY(g.seed, p.x);
ctx.save();
if (g.playerInWater && g.waterLevel != null) {
// Круги на воде вокруг пловца.
ctx.strokeStyle = 'rgba(220, 245, 255, 0.5)';
ctx.lineWidth = 2;
for (let i = 0; i < 2; i++) {
const rr = 16 + i * 11 + Math.sin(g.time * 3 + i) * 3;
ctx.beginPath();
ctx.ellipse(sx, baseY + g.waterLevel + 2, rr, rr * 0.28, 0, 0, TAU);
ctx.stroke();
}
ctx.fillStyle = 'rgba(210, 240, 255, 0.32)';
ctx.beginPath();
ctx.ellipse(sx, baseY + g.waterLevel + 3, 17, 4.2, 0, 0, TAU);
ctx.fill();
} else {
ctx.fillStyle = 'rgba(0,0,0,0.32)';
ctx.beginPath();
ctx.ellipse(sx, gyS + 2, 18, 5, 0, 0, TAU);
ctx.fill();
}
ctx.restore();
ctx.save();
ctx.translate(sx, sy);
ctx.scale(p.facing >= 0 ? 1 : -1, 1);
const moving = Math.abs(p.vx) > 12 && p.onGround;
const air = !p.onGround;
const stride = moving ? Math.sin(p.walk * 3.2) : 0;
// Ноги
ctx.strokeStyle = '#1e2a44';
ctx.lineWidth = 7;
ctx.lineCap = 'round';
if (air) {
ctx.beginPath(); ctx.moveTo(-4, -22); ctx.lineTo(-10, -10); ctx.stroke();
ctx.beginPath(); ctx.moveTo(4, -22); ctx.lineTo(10, -12); ctx.stroke();
} else {
ctx.beginPath(); ctx.moveTo(-4, -22); ctx.lineTo(-4 - stride * 9, 0); ctx.stroke();
ctx.beginPath(); ctx.moveTo(4, -22); ctx.lineTo(4 + stride * 9, 0); ctx.stroke();
}
// Куртка
const bodyGrad = ctx.createLinearGradient(-10, -46, 10, -20);
bodyGrad.addColorStop(0, '#3d6dc6');
bodyGrad.addColorStop(1, '#16305f');
ctx.fillStyle = bodyGrad;
ctx.beginPath();
if (typeof ctx.roundRect === 'function') ctx.roundRect(-10, -46, 20, 26, 7); else ctx.rect(-10, -46, 20, 26);
ctx.fill();
// Рюкзак
ctx.fillStyle = '#263455';
ctx.beginPath();
ctx.ellipse(-11, -34, 5, 8, 0, 0, TAU);
ctx.fill();
// Рука
ctx.strokeStyle = '#3d6dc6';
ctx.lineWidth = 6;
ctx.beginPath();
if (g.phoneOpen) {
// Телефон в поднятой руке.
ctx.moveTo(0, -42);
ctx.lineTo(11, -44);
ctx.stroke();
ctx.fillStyle = '#0b1226';
ctx.beginPath();
if (typeof ctx.roundRect === 'function') ctx.roundRect(9, -58, 13, 22, 3); else ctx.rect(9, -58, 13, 22);
ctx.fill();
const scr = ctx.createLinearGradient(10, -56, 21, -38);
scr.addColorStop(0, '#9ff0ff');
scr.addColorStop(1, '#4f8fff');
ctx.fillStyle = scr;
ctx.fillRect(10.8, -56.2, 9.4, 18.4);
ctx.fillStyle = 'rgba(255,255,255,0.75)';
ctx.fillRect(12, -53.5, 6.8, 1.4);
ctx.fillRect(12, -50.5, 5, 1.2);
ctx.fillRect(12, -47.5, 6.2, 1.2);
ctx.strokeStyle = 'rgba(159,240,255,0.5)';
ctx.lineWidth = 2;
ctx.beginPath();
ctx.arc(15.5, -47, 18, -0.6, 0.9);
ctx.stroke();
} else {
ctx.moveTo(0, -42);
ctx.lineTo(8 + stride * 6, -28 - Math.abs(stride) * 4);
ctx.stroke();
}
// Голова
ctx.fillStyle = '#f0c9a0';
ctx.beginPath();
ctx.arc(1, -55, 9, 0, TAU);
ctx.fill();
// Волосы
ctx.fillStyle = '#2b1d16';
ctx.beginPath();
ctx.arc(1, -58, 9, Math.PI, TAU);
ctx.fill();
// Кепка
ctx.fillStyle = '#e0573e';
ctx.beginPath();
ctx.ellipse(8, -58, 6, 2.4, 0, 0, TAU);
ctx.fill();
// Шарф
ctx.fillStyle = '#e0573e';
ctx.beginPath();
if (typeof ctx.roundRect === 'function') ctx.roundRect(-8, -48, 16, 5, 2); else ctx.rect(-8, -48, 16, 5);
ctx.fill();
ctx.restore();
}

function renderPlanetGame(now) {
const g = app.planetGame;
if (!g) return;
ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
ctx.globalAlpha = 1;
ctx.globalCompositeOperation = 'source-over';
const t = g.time;
const baseY = H * 0.62;
const cam = g.camX;
const pal = g.pal;
const real = REALISTIC_GFX;

// Небо
const sky = ctx.createLinearGradient(0, 0, 0, H);
sky.addColorStop(0, pal.top);
sky.addColorStop(0.52, pal.mid);
sky.addColorStop(0.78, pal.low);
ctx.fillStyle = sky;
ctx.fillRect(0, 0, W, H);

if (real) {
// Звёзды в верхней части неба.
ctx.save();
ctx.globalCompositeOperation = 'lighter';
for (let i = 0; i < 70; i++) {
const sx = ((jitter(g.seed + i * 7.7) * (W + 400) - cam * 0.02) % (W + 400) + (W + 400)) % (W + 400) - 200;
const sy = jitter(g.seed + i * 3.1) * H * 0.45;
const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * (1 + jitter(i) * 2) + i));
ctx.fillStyle = 'rgba(220,235,255,' + ((0.25 + 0.5 * jitter(g.seed + i)) * tw).toFixed(3) + ')';
ctx.beginPath();
ctx.arc(sx, sy, 0.6 + jitter(i * 5.1) * 1.3, 0, TAU);
ctx.fill();
}
ctx.restore();

// Солнце: ореол, лучи, диск.
const sunX = W * 0.74;
const sunY = H * 0.2;
const sg = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, Math.max(W, H) * 0.42);
sg.addColorStop(0, 'rgba(255,248,225,0.95)');
sg.addColorStop(0.06, 'rgba(255,238,200,0.75)');
sg.addColorStop(0.22, hexToRgba(g.c1, 0.28));
sg.addColorStop(0.55, hexToRgba(g.c1, 0.1));
sg.addColorStop(1, 'rgba(255,255,255,0)');
ctx.fillStyle = sg;
ctx.fillRect(0, 0, W, H);
ctx.save();
ctx.globalCompositeOperation = 'lighter';
const rayG = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, W * 0.5);
rayG.addColorStop(0, 'rgba(255,246,220,0.35)');
rayG.addColorStop(1, 'rgba(255,246,220,0)');
ctx.fillStyle = rayG;
ctx.beginPath();
ctx.arc(sunX, sunY, W * 0.5, 0, TAU);
ctx.fill();
ctx.restore();
ctx.fillStyle = 'rgba(255,252,240,0.95)';
ctx.beginPath();
ctx.arc(sunX, sunY, Math.max(18, Math.min(W, H) * 0.032), 0, TAU);
ctx.fill();

// Облака с параллаксом.
for (let i = 0; i < 9; i++) {
const cw = 180 + jitter(g.seed + i * 11.3) * 220;
const cxp = ((i * 260 + t * (6 + i * 1.2) - cam * 0.08) % (W + cw * 2) + (W + cw * 2)) % (W + cw * 2) - cw;
const cyp = 40 + jitter(g.seed + i * 5.7) * H * 0.32;
const cg = ctx.createRadialGradient(cxp, cyp, 6, cxp, cyp, cw);
cg.addColorStop(0, 'rgba(255,255,255,0.2)');
cg.addColorStop(0.5, 'rgba(230,240,255,0.1)');
cg.addColorStop(1, 'rgba(230,240,255,0)');
ctx.fillStyle = cg;
ctx.beginPath();
ctx.ellipse(cxp, cyp, cw, cw * 0.24, 0, 0, TAU);
ctx.fill();
}

// Дальние горы: мягкие слои в цвете планеты.
drawPlanetRidge(g, cam * 0.22, baseY - 56, H * 0.2, 0.004, pal.mist, 0.42, 0.9);
drawPlanetRidge(g, cam * 0.48, baseY - 24, H * 0.14, 0.007, mixHex(pal.mist, pal.groundTop, 0.45), 0.7, 1.3);
}

drawPlanetGround(g, cam, baseY);
drawPlanetWater(g, cam, baseY, t);
drawPlanetTrees(g, cam, baseY);
if (g.isEarth) drawEarthBuildings(g, cam, baseY);
for (const cr of g.creatures || []) drawPlanetCreature(g, cr, baseY, t);
if (g.isEarth) for (const pp of g.people || []) drawEarthPerson(g, pp, baseY, t);
if (!g.isEarth) drawPlanetCrystals(g, cam, baseY, t);
drawPlanetPlayer(g, baseY);

if (real) {
const haze = ctx.createLinearGradient(0, H * 0.4, 0, H * 0.78);
haze.addColorStop(0, 'rgba(255,255,255,0)');
haze.addColorStop(0.55, hexToRgba(pal.mist, 0.1));
haze.addColorStop(1, hexToRgba(pal.mist, 0));
ctx.fillStyle = haze;
ctx.fillRect(0, H * 0.4, W, H * 0.4);
ctx.save();
ctx.globalCompositeOperation = 'lighter';
for (let i = 0; i < 26; i++) {
const dx = ((jitter(g.seed + i * 2.3) * W + Math.sin(t * 0.4 + i) * 30 - cam * 0.35) % W + W) % W;
const dy = H * (0.3 + jitter(g.seed + i * 4.1) * 0.55) + Math.sin(t * 0.7 + i * 1.7) * 14;
ctx.fillStyle = hexToRgba(g.c1, 0.22 + 0.18 * Math.sin(t * 1.5 + i));
ctx.beginPath();
ctx.arc(dx, dy, 1.1, 0, TAU);
ctx.fill();
}
ctx.restore();
drawVignette();
}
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
if (app.planetGame) {
const g = app.planetGame;
const clickable = !g.phoneOpen && !g.aptOpen && !g.arrival && app.pointer.overCanvas && planetClickTarget(g, app.pointer.x, app.pointer.y);
canvas.style.cursor = clickable ? 'pointer' : 'default';
return;
}
if (app.rocketGame) {
canvas.style.cursor = 'crosshair';
return;
}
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
if (app.lifeDrag) canvas.style.cursor = 'copy';
else if (app.spawnDrag) canvas.style.cursor = 'crosshair';
else if (app.orbitDrag) canvas.style.cursor = 'grabbing';
else if (app.moveDrag) canvas.style.cursor = 'grabbing';
else if (app.panDrag) canvas.style.cursor = 'grabbing';
else if (app.tool === 'create') canvas.style.cursor = 'crosshair';
else if (app.tool === 'life') {
const hover = app.pointer.overCanvas ? bodyAtScreen(u, app.pointer.x, app.pointer.y) : null;
canvas.style.cursor = (hover && KINDS[hover.kind] && KINDS[hover.kind].type === 'planet' && hover.matter === 'ordinary') ? 'copy' : 'not-allowed';
} else if (app.tool === 'orbit') {
const hover = app.pointer.overCanvas ? bodyAtScreen(u, app.pointer.x, app.pointer.y) : null;
canvas.style.cursor = (hover && !hover.fixed && !hover.core) ? 'crosshair' : 'default';
} else if (app.tool === 'move') {
const hover = app.pointer.overCanvas ? bodyAtScreen(u, app.pointer.x, app.pointer.y) : null;
canvas.style.cursor = (hover && !hover.fixed && !hover.core && !hover.pinned) ? 'move' : 'grab';
} else {
const hover = app.pointer.overCanvas ? bodyAtScreen(u, app.pointer.x, app.pointer.y) : null;
canvas.style.cursor = hover ? 'pointer' : 'grab';
}
}

function glyphStyle(kind) {
const c = KINDS[kind] || KINDS.star;
return `--g1:${c.c1};--g2:${c.c2};--g3:rgba(5,8,20,0.96);--gw:${hexToRgba(c.c2, 0.58)}`;
}

function syncModeUI() {
const pairs = [[el.toolSelect, 'select'], [el.toolOrbit, 'orbit'], [el.toolCreate, 'create'], [el.toolMove, 'move'], [el.toolLife, 'life']];
for (const [btn, name] of pairs) {
if (!btn) continue;
const active = app.tool === name;
btn.classList.toggle('active', active);
btn.setAttribute('aria-pressed', String(active));
}
}

const TOOL_TIPS = {
select: 'Нажмите на звезду, планету, чёрную дыру или облако, чтобы увидеть массу, возраст и состояние. Колесо мыши — масштаб, перетаскивание — панорама.',
orbit: 'Нажмите на звезду и потяните в сторону, чтобы задать ей направление и скорость полёта. Длина стрелки — сила импульса.',
create: 'Щёлкните по карте, чтобы создать выбранное тело. Потяните курсор при щелчке, чтобы задать начальную скорость.',
move: 'Потяните любое небесное тело по карте, чтобы перенести его. После отпускания оно встанет на новую орбиту.',
life: 'Выберите вид живности и нажмите на планету, чтобы поселить его. Затем наблюдайте, как популяция растёт или вымирает.',
};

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
if (el.paletteTip) {
if (app.tool === 'life' || app.tool === 'orbit' || app.tool === 'move') {
el.paletteTip.innerHTML = `<b>${esc(TOOL_TIPS[app.tool].split('.')[0])}.</b> ${esc(TOOL_TIPS[app.tool].split('.').slice(1).join('.').trim())}`;
} else if (current) {
el.paletteTip.innerHTML = `<b>${esc(current.label)}</b> · ${esc(current.desc)}`;
}
}

renderSpeciesRow();
syncModeUI();
}

// Строка выбора вида живности (появляется в палитре в режиме «Жизнь»).
function renderSpeciesRow() {
if (!el.speciesRow) return;
el.speciesRow.classList.toggle('hidden', app.tool !== 'life');
if (app.tool !== 'life') return;
el.speciesRow.innerHTML = PLANET_SPECIES.map(sp => {
const active = app.species === sp.id;
return `<button class="species-btn${active ? ' active' : ''}" type="button" data-species="${sp.id}" aria-pressed="${active}" title="${esc(sp.desc)}">
<span class="species-dot" style="background:${sp.c};box-shadow:0 0 10px ${hexToRgba(sp.c, 0.7)}"></span>
<span>${esc(sp.label)}</span>
</button>`;
}).join('');
}

function holeWhiteHint(b) {
const ratio = b.birthRadius > 0 ? b.radius / b.birthRadius : 1;
const u = typeof activeUniverse === 'function' ? activeUniverse() : null;
let elapsed = b.age || 0;
if (u && isFiniteNum(u.simTime)) {
const born = isFiniteNum(b.bornAt) ? b.bornAt : Math.max(0, u.simTime - Math.max(0, b.age || 0));
elapsed = Math.max(b.age || 0, u.simTime - born);
}
const left = Math.max(0, WHITE_HOLE_AFTER - elapsed);
return 'в белую дыру: через ' + fmtTime(left) + ' и рост ×11 (сейчас ×' + ratio.toFixed(1) + ')';
}

function bodyStatus(b) {
if (b.pinned) return 'зафиксирована относительно галактики';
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
case 'blackHole': {
if (b.core) return 'ядро галактики · ' + holeWhiteHint(b);
if (b.secondaryCore) return 'ядро галактики-спутника';
return 'аккрецирует вещество · ' + holeWhiteHint(b);
}
case 'quasar':
return 'активно поглощает материю · ' + holeWhiteHint(b);
case 'whiteHole':
return 'взрывается и разбрасывает вещество';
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

// Панель жизни планеты в инспекторе: обитатели, пригодность и кнопки «поселить».
function renderLifePanel(u, b) {
const cfg = KINDS[b.kind];
if (!cfg || cfg.type !== 'planet' || b.matter !== 'ordinary') return '';
const hab = planetHabitability(u, b);
const list = Array.isArray(b.lifeList) ? b.lifeList : [];
const habPct = Math.round(hab * 100);
const rows = list.map(sp => {
const spc = speciesFor(sp.id);
if (!spc) return '';
const pct = Math.round(clamp(sp.pop / spc.cap, 0, 1) * 100);
const ok = hab >= spc.threshold;
return `<div class="life-row${ok ? '' : ' is-declining'}">
<span class="life-dot" style="background:${spc.c};box-shadow:0 0 8px ${hexToRgba(spc.c, 0.7)}"></span>
<span class="life-name">${esc(spc.label)}</span>
<span class="life-bar"><i style="width:${pct}%;background:${spc.c}"></i></span>
<span class="life-n">${Math.max(1, Math.round(sp.pop))}</span>
</div>`;
}).join('');
const buttons = PLANET_SPECIES.map(spc => {
const has = list.some(sp => sp.id === spc.id);
return `<button class="life-add" type="button" data-add-life="${spc.id}" title="${esc(spc.desc)}">+ ${esc(spc.label)}${has ? '' : ' (поселить)'}</button>`;
}).join('');
return `<div class="insp-life">
<div class="life-head">
<span>Живность планеты</span>
<span class="life-hab${hab >= 0.5 ? ' good' : (hab >= 0.25 ? ' ok' : ' bad')}" title="Пригодность планеты для жизни">${habPct}% пригодна</span>
</div>
${rows ? `<div class="life-list">${rows}</div>` : '<p class="life-empty">На планете пока нет жизни. Поселите первых обитателей — и наблюдайте за ними.</p>'}
<div class="life-actions">${buttons}</div>
</div>`;
}

// Зафиксировать тело относительно галактики: оно движется вместе с её ядром
// и не реагирует на притяжение и столкновения, пока его не открепят.
function pinBody(u, b, on) {
if (!u || !b || b.fixed || b.core) return;
if (on) {
const g = galaxyOfBody(u, b);
b.pinned = true;
b.pinX = b.x - (g ? g.x : 0);
b.pinY = b.y - (g ? g.y : 0);
b.pinGalaxy = g ? g.id : null;
delete b.aroundStar;
delete b.orbitHole;
delete b.orbitR;
delete b.orbitPhase;
delete b.orbitDir;
delete b.orbitPhase0;
delete b.ejected;
delete b._outFlag;
b.vx = g ? (g.vx || 0) : 0;
b.vy = g ? (g.vy || 0) : 0;
if (g && !b.orbitGalaxy) b.orbitGalaxy = g.id;
} else {
b.pinned = false;
const ov = orbitVelocityAt(u, b.x, b.y);
b.vx = ov.vx;
b.vy = ov.vy;
delete b._outFlag;
}
}

function togglePinSelected() {
const u = activeUniverse();
if (!u || !app.selId) return;
const b = u.bodies.find(x => x.id === app.selId && !x.dead);
if (!b || b.fixed || b.core) return;
pinBody(u, b, !b.pinned);
addEvent(u, b.pinned ? 'Тело зафиксировано относительно галактики' : 'Тело откреплено и снова движется по орбите', 'cyan');
saveLibrary();
renderInspector();
}

function renderInspector() {
const u = activeUniverse();
if (!u) return;
const b = app.selId ? u.bodies.find(x => x.id === app.selId && !x.dead) : null;
if (!b) {
if (app.selId) app.selId = null;
const head = app.tool === 'create' ? 'Режим создания'
: app.tool === 'move' ? 'Режим перемещения'
: app.tool === 'orbit' ? 'Режим импульса'
: app.tool === 'life' ? 'Жизнь на планетах'
: 'Выберите объект';
el.inspector.innerHTML = `<div class="insp-empty">
<span class="insp-empty-mark" aria-hidden="true"></span>
<div>
<h3>${head}</h3>
<p>${TOOL_TIPS[app.tool] || TOOL_TIPS.select}</p>
</div>
</div>`;
return;
}

const cfg = KINDS[b.kind];
let title = cfg.label;
if (b.core) title = b.kind === 'whiteHole' ? 'Сверхмассивная белая дыра' : 'Сверхмассивная чёрная дыра';
else if (b.secondaryCore) title = 'Ядро галактики-спутника';
else if (b.kind === 'star' && b.giant) title = 'Звезда-сверхгигант';

const nearCore = nearestCore(u, b.x, b.y);
const dist = nearCore ? Math.hypot(b.x - nearCore.x, b.y - nearCore.y) : 0;
const matterLabel = b.core ? 'Обычная' : MATTER[b.matter].label;
const desc = b.core
? (b.kind === 'whiteHole'
? 'Ядро галактики выросло в 4 раза и взорвалось белой дырой: разбрасывает вещество и планеты, пока не рассеется. Затем ядро снова станет чёрной дырой.'
: 'Гравитационный центр галактики. Поглощает газ, пыль и тела, оказавшиеся слишком близко к горизонту событий. Растёт от поглощения и при 4-кратном размере взрывается белой дырой.')
: (b.secondaryCore
? 'Второе ядро взаимодействующей системы. Обращается вокруг главной чёрной дыры и искажает орбиты соседних звёзд.'
: cfg.desc);
const ageText = (b.fixed || b.core) ? 'с рождения' : fmtTime(b.age);
const pinLabel = b.pinned ? 'Открепить от галактики' : 'Зафиксировать относительно галактики';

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
${renderLifePanel(u, b)}
${(b.fixed || b.core) ? '' : `<div class="insp-actions">${(cfg.type === 'planet' && b.matter === 'ordinary') ? '<button class="btn primary" type="button" data-play-planet="1">Играть за игрока</button>' : ''}<button class="btn" type="button" data-pin-selected="1">${esc(pinLabel)}</button><button class="btn danger" type="button" data-delete-selected="1">Удалить объект</button></div>`}`;
}

// Кнопка в инспекторе: поселить выбранный вид на планету.
function addLifeToPlanet(speciesId) {
const u = activeUniverse();
if (!u || !app.selId) return;
const b = u.bodies.find(x => x.id === app.selId && !x.dead);
if (!b) return;
if (plantLifeOn(u, b, speciesId)) {
saveLibrary();
renderInspector();
}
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
const gs = u.galaxies || [];
const label = u.profile ? u.profile.label : 'Галактика';
el.uniType.textContent = gs.length > 1
? `${gs.length} ${plural(gs.length, 'галактика', 'галактики', 'галактик')} · ${label.toLowerCase()}`
: `${label} галактика`;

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
const onClose = app._modalOnClose;
app._modalOnClose = null;
if (typeof onClose === 'function') { try { onClose(); } catch (err) { /* noop */ } }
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
app._modalOnClose = typeof opts.onClose === 'function' ? opts.onClose : null;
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
<p>Выберите форму галактики, сколько их будет во вселенной, и материю, из которой они будут строиться. Дальше космическая пыль сама начнёт собираться в звёзды, планеты и живность.</p>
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
<legend>Сколько галактик во вселенной</legend>
<div class="radio-row galaxy-count-row" role="group" aria-label="Количество галактик">
<label class="radio-pill">
<input type="radio" name="uniGalaxyCount" value="1" checked>
<span><b>1</b><small>одна галактика</small></span>
</label>
<label class="radio-pill">
<input type="radio" name="uniGalaxyCount" value="2">
<span><b>2</b><small>пара галактик</small></span>
</label>
<label class="radio-pill">
<input type="radio" name="uniGalaxyCount" value="3">
<span><b>3</b><small>три галактики</small></span>
</label>
</div>
<span class="hint">Дополнительные галактики появляются рядом и связаны общей гравитацией.</span>
</fieldset>
<fieldset class="form-field fieldset-reset">
<legend>Материя вселенной</legend>
<div class="radio-row">
<label class="radio-pill">
<input type="radio" name="uniMatter" value="ordinary" checked>
<span><b>Обычная</b><small>звёзды и планеты</small></span>
</label>
<label class="radio-pill">
<input type="radio" name="uniMatter" value="dark">
<span><b>Тёмная материя</b><small>тёмные звёзды и сгустки</small></span>
</label>
<label class="radio-pill">
<input type="radio" name="uniMatter" value="antimatter">
<span><b>Антиматерия</b><small>нестабильный антисвет</small></span>
</label>
</div>
<span class="hint">Тёмная материя — такая же материя, как обычная: из неё строятся тёмные звёзды, сгустки и целые галактики.</span>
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
const gCountEl = card.querySelector('input[name="uniGalaxyCount"]:checked');
const galaxyCount = gCountEl ? Number(gCountEl.value) : 1;
const u = createNewUniverse({
name,
type: selectedType,
dominantMatter,
galaxyCount,
dustAmount: parseFloat(dust.value) || 1,
});
app.library.push(u);
saveLibrary();
closeModal();
enterUniverse(u, true);
addEvent(u, `Вселенная создана: ${u.galaxies.length} ${plural(u.galaxies.length, 'галактика', 'галактики', 'галактик')}. Пыль собирается в сгустки.`, 'cyan');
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
PLANET_SPECIES,
createUniverse: createNewUniverse,
stepUniverse,
stepBodies,
spawnBody: spawnUserBody,
spawnExtraGalaxy,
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
setSpecies,
zoomAt,
saveLibrary,
loadLibrary,
hydrateUniverse,
plantLife: (bodyId, speciesId) => {
const u = activeUniverse();
if (!u) return false;
const b = u.bodies.find(x => x.id === bodyId && !x.dead);
return b ? plantLifeOn(u, b, speciesId) : false;
},
settleBody: settleMovedBody,
startPlanetGame,
exitPlanetGame,
launchRocketFromPlanet,
exitRocketGame,
updateRocketGame,
ROCKET_PARTS,
progress() { return playerProgress; },
addCrystals,
addMoney,
buyShopItem,
payRent,
tickRent,
openShopModal,
openNetworkModal,
openUpdatesModal,
checkForUpdates,
APP_VERSION,
buyRocketPart,
rocketStats,
plantTree() { return app.planetGame ? plantPlanetTree(app.planetGame) : false; },
chopTree() {
if (!app.planetGame) return false;
const i = nearestTreeIndex(app.planetGame.trees, app.planetGame.player.x, 84);
if (i < 0) return false;
chopPlanetTree(app.planetGame, i);
return true;
},
setPlanetTool(tool) { setPlanetTool(tool); return app.planetGame ? app.planetGame.tools : null; },
togglePhone(force) { return togglePlanetPhone(force); },
planetRows() { return app.planetGame ? planetPhoneRows(app.planetGame) : []; },
startHomeCutscene,
finishHomeCutscene,
startEarthSurface,
homeInfo() {
const h = ensureHomeUniverse();
return h ? { universeId: h.universe.id, earthId: h.earth.id } : null;
},
planetInteract,
openApartment,
closeApartment,
sellWood() { return app.planetGame ? sellWoodAtMarket(app.planetGame) : false; },
tryLandRocket,
REALISTIC_GFX,
stepPlanet(dt) { updatePlanetGame(dt); },
pinBody,
togglePinSelected,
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
galaxies: (u.galaxies || []).map(g => ({ id: g.id, type: g.type, x: Math.round(g.x), y: Math.round(g.y), coreMass: Math.round(g.coreMass), coreRadius: Math.round(g.coreRadius), stars: u.bodies.filter(b => b.orbitGalaxy === g.id).length })),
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
const gcount = (u.galaxies || []).length || 1;
const gtxt = gcount > 1 ? `${gcount} ${plural(gcount, 'галактика', 'галактики', 'галактик')}` : `${p.label} галактика`;
return `<article class="lib-item">
<div>
<h3>${esc(u.name)}</h3>
<div class="lib-meta">
<span><i></i>${esc(gtxt)}</span>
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
app.moveDrag = null;
app.lifeDrag = null;
app.orbitDrag = null;
app.hoverBodyId = null;
u.selectedId = null;
// Материя вселенной, выбранная при создании, становится активной и в палитре.
app.matter = MATTER[u.dominantMatter] ? u.dominantMatter : 'ordinary';
if (!CATALOG_ORDER[app.matter].includes(app.kind)) app.kind = CATALOG_ORDER[app.matter][0];
if (!Array.isArray(u.effects)) u.effects = [];
if (!Array.isArray(u.events)) u.events = [];
if (!Array.isArray(u.galaxies) || !u.galaxies.length) syncGalaxyPointers(u);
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
app.spawnDrag = null;
app.moveDrag = null;
app.lifeDrag = null;
app.orbitDrag = null;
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

const ALLOWED_TOOLS = ['select', 'create', 'move', 'orbit', 'life'];

function releaseDrags() {
const u = activeUniverse();
if (app.moveDrag && u) {
const body = u.bodies.find(b => b.id === app.moveDrag.id && !b.dead);
if (body && body.held) settleMovedBody(u, body);
}
app.spawnDrag = null;
app.panDrag = null;
app.moveDrag = null;
app.lifeDrag = null;
app.orbitDrag = null;
app.hoverBodyId = null;
}

function setTool(tool) {
const next = ALLOWED_TOOLS.includes(tool) ? tool : 'select';
if (next !== app.tool) releaseDrags();
app.tool = next;
if (next === 'create') {
const list = CATALOG_ORDER[app.matter];
if (!list.includes(app.kind)) app.kind = list[0];
}
if (next === 'life' && !speciesFor(app.species)) app.species = PLANET_SPECIES[0].id;
syncModeUI();
if (activeUniverse()) {
renderPalette();
renderInspector();
}
updateCursor();
}

function setSpecies(id) {
if (!speciesFor(id)) return;
app.species = id;
if (app.tool !== 'life') {
releaseDrags();
app.tool = 'life';
}
if (activeUniverse()) {
renderPalette();
renderInspector();
}
updateCursor();
}

function setMatter(matter) {
if (!MATTER[matter]) return;
if (app.tool !== 'create') releaseDrags();
app.matter = matter;
app.kind = CATALOG_ORDER[matter][0];
app.tool = 'create';
if (activeUniverse()) {
renderPalette();
renderInspector();
}
updateCursor();
}

function selectKind(kind) {
if (!KINDS[kind]) return;
if (app.tool !== 'create') releaseDrags();
app.kind = kind;
app.matter = KINDS[kind].matter;
app.tool = 'create';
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
if (app.rocketGame) {
e.preventDefault();
app.pointer.x = e.clientX;
app.pointer.y = e.clientY;
app.pointer.overCanvas = e.target === canvas;
tryLandRocket();
return;
}
if (app.planetGame) {
handlePlanetClick(e);
return;
}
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

if (app.tool === 'move') {
if (hit && !hit.fixed && !hit.core && !hit.pinned) {
hit.held = true;
const hw = screenToWorld(u, x, y);
app.moveDrag = { id: hit.id, ox: hit.x - hw.x, oy: hit.y - hw.y, sx: x, sy: y, moved: false };
app.selId = hit.id;
u.selectedId = hit.id;
renderInspector();
updateCursor();
return;
}
// Мимо тела — обычная панорама.
app.panDrag = { sx: x, sy: y, cx: u.view.cx, cy: u.view.cy, moved: false, hitId: null };
updateCursor();
return;
}

if (app.tool === 'orbit') {
if (hit && !hit.fixed && !hit.core && !hit.pinned) {
releaseDrags();
app.orbitDrag = { id: hit.id, sx: x, sy: y, curX: x, curY: y };
app.selId = hit.id;
u.selectedId = hit.id;
renderInspector();
updateCursor();
return;
}
app.panDrag = { sx: x, sy: y, cx: u.view.cx, cy: u.view.cy, moved: false, hitId: null };
updateCursor();
return;
}

if (app.tool === 'life') {
releaseDrags();
const sp = speciesFor(app.species) || PLANET_SPECIES[0];
if (hit && KINDS[hit.kind] && KINDS[hit.kind].type === 'planet' && hit.matter === 'ordinary') {
app.selId = hit.id;
u.selectedId = hit.id;
app.lifeDrag = { targetId: hit.id, speciesId: sp.id, moved: false, sx: x, sy: y };
renderInspector();
updateCursor();
return;
}
app.lifeDrag = null;
const near = planetNearScreen(u, x, y);
if (near) {
app.selId = near.id;
u.selectedId = near.id;
plantLifeOn(u, near, sp.id);
saveLibrary();
renderInspector();
} else {
addEvent(u, 'Живность селят только на обычные планеты: нажмите на планету', 'amber');
}
updateCursor();
return;
}

app.panDrag = {
sx: x, sy: y,
cx: u.view.cx, cy: u.view.cy,
moved: false,
hitId: hit ? hit.id : null,
};
updateCursor();
}

// Планета (обычная) под курсором — с увеличенным радиусом попадания, чтобы жизнь было легко селить.
function planetNearScreen(u, sx, sy) {
const w = screenToWorld(u, sx, sy);
const z = u.view.zoom;
let best = null, bestD = Infinity;
for (const b of u.bodies) {
if (b.dead) continue;
const cfg = KINDS[b.kind];
if (!cfg || cfg.type !== 'planet' || b.matter !== 'ordinary') continue;
const hitR = Math.max(b.radius * 1.6, 18 / z);
const d = Math.hypot(w.x - b.x, w.y - b.y);
if (d <= hitR && d < bestD) { bestD = d; best = b; }
}
return best;
}

function onPointerMove(e) {
const x = e.clientX;
const y = e.clientY;
app.pointer.x = x;
app.pointer.y = y;
app.pointer.overCanvas = e.target === canvas;
if (app.planetGame || app.rocketGame) {
updateCursor();
return;
}

if (app.mode === 'universe' && !app.modalOpen) {
const u = activeUniverse();
if (!u || !u.view) return;

if (app.moveDrag) {
const drag = app.moveDrag;
const body = u.bodies.find(b => b.id === drag.id && !b.dead);
if (body) {
const w = screenToWorld(u, x, y);
body.x = w.x + drag.ox;
body.y = w.y + drag.oy;
body.vx = 0;
body.vy = 0;
if (Math.hypot(x - (drag.sx || x), y - (drag.sy || y)) > 0) drag.moved = true;
}
updateCursor();
return;
}

if (app.orbitDrag) {
app.orbitDrag.curX = x;
app.orbitDrag.curY = y;
updateCursor();
return;
}

if (app.lifeDrag) {
app.lifeDrag.sx = x;
app.lifeDrag.sy = y;
app.hoverBodyId = null;
updateCursor();
return;
}

if (app.tool === 'life') {
const near = app.pointer.overCanvas ? planetNearScreen(u, x, y) : null;
app.hoverBodyId = near ? near.id : null;
updateCursor();
return;
}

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

if ((app.tool === 'select' && !app.panDrag) || app.tool === 'move' || app.tool === 'orbit' || app.tool === 'life') {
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

if (app.moveDrag) {
const drag = app.moveDrag;
const body = u.bodies.find(b => b.id === drag.id && !b.dead);
app.moveDrag = null;
if (body) {
settleMovedBody(u, body);
addEvent(u, `Тело перенесено: ${KINDS[body.kind].label.toLowerCase()}`, 'cyan');
renderInspector();
saveLibrary();
}
updateCursor();
return;
}

if (app.orbitDrag) {
const drag = app.orbitDrag;
app.orbitDrag = null;
const body = u.bodies.find(b => b.id === drag.id && !b.dead);
if (body) {
const zoom = u.view.zoom;
const dx = (drag.curX - drag.sx) / zoom;
const dy = (drag.curY - drag.sy) / zoom;
if (Math.hypot(dx, dy) > 6 / zoom) {
const k = 2.2;
body.vx += dx * k;
body.vy += dy * k;
addRing(u, body.x, body.y, body.radius * 3 + 10, '#9fe6ff', 0.8, 2.2);
addEvent(u, `Импульс задан: ${KINDS[body.kind].label.toLowerCase()}`, 'cyan');
saveLibrary();
}
renderInspector();
}
updateCursor();
return;
}

if (app.lifeDrag) {
const drag = app.lifeDrag;
app.lifeDrag = null;
const planet = drag.targetId ? u.bodies.find(b => b.id === drag.targetId && !b.dead) : null;
if (planet && plantLifeOn(u, planet, drag.speciesId)) {
app.selId = planet.id;
u.selectedId = planet.id;
saveLibrary();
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
releaseDrags();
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
if (app.modalOpen) {
if (e.key === 'Tab') { trapFocus(e); return; }
if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
return;
}
if (app.homeCutscene) {
if (e.code === 'Space' || e.code === 'Enter' || e.key === 'Escape') {
e.preventDefault();
finishHomeCutscene();
}
return;
}
if (app.apartmentOpen) {
if (e.key === 'Escape') { e.preventDefault(); closeApartment(); return; }
if (e.code === 'KeyE' && !e.repeat) { e.preventDefault(); apartmentInteract(); return; }
if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD') {
e.preventDefault();
if (!app.planetKeys) app.planetKeys = new Set();
app.planetKeys.add(e.code);
}
return;
}
if (app.rocketGame) {
if (e.key === 'Escape') {
e.preventDefault();
exitRocketGame();
return;
}
if (e.code === 'KeyF') {
e.preventDefault();
tryLandRocket();
return;
}
if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') e.preventDefault();
if (!app.planetKeys) app.planetKeys = new Set();
app.planetKeys.add(e.code);
return;
}
if (app.planetGame) {
if (e.key === 'Escape') {
e.preventDefault();
if (app.planetGame.aptOpen) {
closeApartment();
return;
}
if (app.planetGame.phoneOpen) {
togglePlanetPhone(false);
return;
}
exitPlanetGame();
return;
}
if (e.code === 'KeyT') {
e.preventDefault();
if (!e.repeat) togglePlanetPhone();
return;
}
if (e.code === 'KeyE' && !e.repeat) {
e.preventDefault();
if (app.planetGame.isEarth) planetInteract();
return;
}
if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') e.preventDefault();
if (!app.planetKeys) app.planetKeys = new Set();
app.planetKeys.add(e.code);
return;
}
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
if (app.spawnDrag || app.panDrag || app.moveDrag || app.lifeDrag || app.orbitDrag) {
releaseDrags();
updateCursor();
return;
}
if (app.tool !== 'select') {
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
if (e.code === 'KeyM') {
e.preventDefault();
setTool('move');
return;
}
if (e.code === 'KeyR') {
e.preventDefault();
setTool('orbit');
return;
}
if (e.code === 'KeyL') {
e.preventDefault();
setTool('life');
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
if (app.planetKeys) app.planetKeys.delete(e.code);
if (e.code === 'Space') stopHold('key');
}

function bindEvents() {
window.addEventListener('resize', resizeCanvas);
window.addEventListener('pointermove', onPointerMove, { passive: true });
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerCancel);
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', () => {
stopHold('all');
if (app.planetKeys) app.planetKeys.clear();
});
window.addEventListener('beforeunload', () => saveLibrary());
document.addEventListener('visibilitychange', () => {
if (document.hidden) {
stopHold('all');
if (app.planetKeys) app.planetKeys.clear();
saveLibrary();
}
});
if (el.exitPlanetBtn) el.exitPlanetBtn.addEventListener('click', () => exitPlanetGame());
if (el.homeBtn) el.homeBtn.addEventListener('click', () => startHomeCutscene());
if (el.aptExitBtn) el.aptExitBtn.addEventListener('click', () => closeApartment());
if (el.aptPayRentBtn) el.aptPayRentBtn.addEventListener('click', () => {
const due = Math.max(0, Math.floor(playerProgress.rentDue || 0));
if (due <= 0) { showAptMessage('Квартплата уже оплачена.'); return; }
const res = payRent();
if (res === 'ok') showAptMessage('Квартплата оплачена: -' + due + ' \u2726');
else showAptMessage('Не хватает кристаллов: нужно ' + due + ' \u2726');
});
if (el.aptScene) el.aptScene.addEventListener('pointerdown', e => {
if (!app.apartmentOpen || !app.aptGame || !TOUCH_CONTROL) return;
if (e.target && e.target.closest && e.target.closest('button')) return;
const rect = el.aptScene.getBoundingClientRect();
if (!rect.width) return;
app.aptGame.targetX = clamp(((e.clientX - rect.left) / rect.width) * 100, 5, 95);
});
if (el.networkBtnMenu) el.networkBtnMenu.addEventListener('click', () => openNetworkModal());
if (el.updatesBtnMenu) el.updatesBtnMenu.addEventListener('click', () => openUpdatesModal());
if (el.homeCut) el.homeCut.addEventListener('click', () => finishHomeCutscene());
if (el.exitRocketBtn) el.exitRocketBtn.addEventListener('click', () => exitRocketGame());
if (el.liftOffBtn) el.liftOffBtn.addEventListener('click', () => launchRocketFromPlanet());
if (el.planetToolNone) el.planetToolNone.addEventListener('click', () => setPlanetTool('hands'));
if (el.planetToolTree) el.planetToolTree.addEventListener('click', () => setPlanetTool('tree'));
if (el.planetPhoneBtn) el.planetPhoneBtn.addEventListener('click', () => togglePlanetPhone());
if (el.planetAction) el.planetAction.addEventListener('click', () => planetInteract());
if (el.rocketBtnMenu) el.rocketBtnMenu.addEventListener('click', () => openRocketModal());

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
if (el.toolCreate) el.toolCreate.addEventListener('click', () => setTool('create'));
if (el.toolOrbit) el.toolOrbit.addEventListener('click', () => setTool('orbit'));
if (el.toolMove) el.toolMove.addEventListener('click', () => setTool('move'));
if (el.toolLife) el.toolLife.addEventListener('click', () => setTool('life'));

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

if (el.speciesRow) {
el.speciesRow.addEventListener('click', e => {
const btn = e.target.closest('.species-btn');
if (!btn) return;
setSpecies(btn.dataset.species);
const activeBtn = el.speciesRow.querySelector(`.species-btn[data-species="${btn.dataset.species}"]`);
if (activeBtn) activeBtn.focus();
});
}

el.inspector.addEventListener('click', e => {
const del = e.target.closest('[data-delete-selected]');
if (del) { deleteSelectedBody(); return; }
const pin = e.target.closest('[data-pin-selected]');
if (pin) { togglePinSelected(); return; }
const play = e.target.closest('[data-play-planet]');
if (play) { playSelectedPlanet(); return; }
const life = e.target.closest('[data-add-life]');
if (life) {
addLifeToPlanet(life.dataset.addLife);
} else if (e.target.closest('[data-set-tool]')) {
setTool(e.target.closest('[data-set-tool]').dataset.setTool);
}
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
tickRent();

if (app.homeCutscene) {
updateHomeCutscene(dt);
renderHomeCutscene(now);
requestAnimationFrame(loop);
return;
}

if (app.rocketGame) {
updateRocketGame(dt);
renderRocketGame(now);
requestAnimationFrame(loop);
return;
}

if (app.planetGame) {
updatePlanetGame(dt);
renderPlanetGame(now);
requestAnimationFrame(loop);
return;
}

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
refreshRocketUI();
updateSeedUI(true);
updateCursor();
requestAnimationFrame(loop);
}

if (document.readyState === 'loading') {
document.addEventListener('DOMContentLoaded', init);
} else {
init();
}


