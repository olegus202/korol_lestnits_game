// Pure game rules: economy formulas, luck rolls, shift/worker generation.
import { RARITIES, UPGRADE_DEFS, PLAYER, FLOORS, WORKER, FLOORS as _F } from './constants.js';

export const NAMES = [
  'Иванов Алексей', 'Петрова Мария', 'Сидоров Дмитрий', 'Кузнецова Анна',
  'Смирнов Иван', 'Волкова Елена', 'Козлов Сергей', 'Морозова Ольга',
  'Новиков Павел', 'Соколова Ирина', 'Попов Артём', 'Лебедева Наталья',
  'Орлов Михаил', 'Крылова Дарья', 'Зайцев Николай', 'Фёдорова Виктория',
  'Егоров Максим', 'Павлова Софья', 'Степанов Андрей', 'Романова Полина',
  'Гусев Кирилл', 'Белова Ксения', 'Тарасов Егор', 'Комарова Алиса',
  'Медведев Роман', 'Киселёва Вера', 'Фролов Денис', 'Громова Марина',
  'Воробьёв Илья', 'Чернова Алина',
];
export const CABINETS = [101, 104, 108, 112, 115, 203, 207, 210, 214, 218, 302, 305, 308, 312, 317];

/** Derives a person's gender from the Russian surname in "Фамилия Имя". */
export function genderFromName(fullName) {
  const surname = String(fullName || '').trim().split(/\s+/)[0] || '';
  return /(ова|ева|ёва|ина|ына|ская|цкая)$/i.test(surname) ? 'female' : 'male';
}

export const SKINS = {
  light:  { label: 'светлая', base: '#f0c8a4', shade: '#d6a17b', three: 0xf0c39d },
  tan:    { label: 'смуглая', base: '#d59d72', shade: '#b57c52', three: 0xd39a6d },
  pale:   { label: 'бледная', base: '#f4d8c4', shade: '#dcb8a0', three: 0xf1d4be },
  brown:  { label: 'тёмная',  base: '#a66f4c', shade: '#855436', three: 0xa56e4a },
};
export const HAIR_COLORS = {
  dark:  { label: 'тёмные',      hex: '#221b17', three: 0x261e19 },
  brown: { label: 'каштановые',  hex: '#654129', three: 0x5d3a24 },
  blond: { label: 'светлые',     hex: '#d8ae58', three: 0xd2a54a },
  red:   { label: 'рыжие',       hex: '#b54e2f', three: 0xb34b2d },
  gray:  { label: 'седые',       hex: '#a2a7ad', three: 0x9fa5ac },
};
export const HAIR_STYLES = { short: 'короткие', long: 'длинные', curly: 'кудрявые', bald: 'лысина' };
export const HATS = { none: 'без головного убора', cap: 'кепка', beanie: 'шапка' };
export const BEARDS = { none: 'без бороды', full: 'борода' };
export const SHIRTS = {
  blue:     { label: 'синяя',     hex: '#3f6fae', three: 0x3f6fae },
  green:    { label: 'зелёная',   hex: '#4b8a62', three: 0x4b8a62 },
  burgundy: { label: 'бордовая',  hex: '#84384a', three: 0x84384a },
  gray:     { label: 'серая',     hex: '#7c8591', three: 0x7c8591 },
  teal:     { label: 'бирюзовая', hex: '#2f8b8b', three: 0x2f8b8b },
  orange:   { label: 'оранжевая', hex: '#c26a34', three: 0xc26a34 },
  cream:    { label: 'светлая',   hex: '#d9d1bf', three: 0xd9d1bf },
};
// 16 Minecraft-style hoodie colours for multiplayer guests. The host stays
// without a hoodie (white shirt), guest 1 gets red, guest 2 green, etc.
export const HOODIES = {
  red:        { label: 'красная',        hex: '#B02E26', three: 0xb02e26 },
  green:      { label: 'зелёная',        hex: '#5E7C16', three: 0x5e7c16 },
  blue:       { label: 'синяя',          hex: '#3C44AA', three: 0x3c44aa },
  yellow:     { label: 'жёлтая',         hex: '#FED83D', three: 0xfed83d },
  orange:     { label: 'оранжевая',      hex: '#F9801D', three: 0xf9801d },
  purple:     { label: 'фиолетовая',     hex: '#8932B8', three: 0x8932b8 },
  cyan:       { label: 'бирюзовая',      hex: '#169C9C', three: 0x169c9c },
  lime:       { label: 'салатовая',      hex: '#80C71F', three: 0x80c71f },
  pink:       { label: 'розовая',        hex: '#F38BAA', three: 0xf38baa },
  magenta:    { label: 'пурпурная',      hex: '#C74EBD', three: 0xc74ebd },
  light_blue: { label: 'голубая',        hex: '#3AB3DA', three: 0x3ab3da },
  brown:      { label: 'коричневая',     hex: '#835432', three: 0x835432 },
  gray:       { label: 'серая',          hex: '#474F52', three: 0x474f52 },
  light_gray: { label: 'светло-серая',   hex: '#9D9D97', three: 0x9d9d97 },
  white:      { label: 'белая',          hex: '#F9FFFE', three: 0xf9fffe },
  black:      { label: 'чёрная',         hex: '#1D1D21', three: 0x1d1d21 },
};
export const GUEST_HOODIE_ORDER = [
  'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'cyan', 'lime',
  'pink', 'magenta', 'light_blue', 'brown', 'gray', 'light_gray', 'white', 'black',
];
export function getGuestHoodieKey(guestNumber) {
  const n = Math.max(1, Math.floor(Number(guestNumber) || 1));
  return GUEST_HOODIE_ORDER[(n - 1) % GUEST_HOODIE_ORDER.length];
}
export const CUES = {
  glasses: 'очки',
  hat: 'головной убор',
  beard: 'борода',
  hairColor: 'цвет волос',
  hairStyle: 'причёска',
};
export const BEHAVIOR_LABELS = {
  float: 'левитация над полом',
  twitch: 'неестественная тряска',
  stare: 'прижался к стеклу и сверлит взглядом',
  spin: 'голова вращается на 360°',
};
export const BEHAVIOR_KEYS = ['float', 'twitch', 'stare', 'spin'];
const CUES_KEYS = ['glasses', 'hat', 'beard', 'hairColor', 'hairStyle'];

// ---------------------------------------------------------------------------
// Upgrades & economy
// ---------------------------------------------------------------------------
export function getUpgradeLevel(state, key) {
  return state.upgrades?.[key] ?? 0;
}
export function getUpgradeCost(state, key) {
  const def = UPGRADE_DEFS[key];
  if (!def) return null;
  const level = getUpgradeLevel(state, key);
  if (Number.isFinite(def.max) && level >= def.max) return null;
  if (level < def.costs.length) return def.costs[level];
  // Speed/strength have no level cap: after the listed prices the cost keeps
  // growing geometrically so upgrades remain available indefinitely.
  const last = def.costs[def.costs.length - 1];
  const step = level - def.costs.length + 1;
  const growth = def.costGrowth ?? 1.35;
  return Math.max(1, Math.round((last * Math.pow(growth, step)) / 5) * 5);
}
export function getPlayerSpeed(state) {
  const lvl = getUpgradeLevel(state, 'speed');
  return PLAYER.walkSpeed + lvl * UPGRADE_DEFS.speed.perLevel;
}
// GitHub Pages hostnames look like "<user>.github.io". Any other launch
// (start.bat on localhost/LAN, file server, etc.) is treated as a local run.
const IS_GITHUB_PAGES = typeof location !== 'undefined'
  && /(^|\.)github\.io$/i.test((location && location.hostname) || '');

/**
 * Local runs (not GitHub Pages) pin strength to 100 so that every box and
 * floor is accessible; returns null on GitHub Pages where normal progression
 * applies. Exported so UI can describe the boost.
 */
export function getStrengthOverride() {
  return IS_GITHUB_PAGES ? null : 100;
}

/**
 * Strength value shown to the player and compared against box/floor
 * requirements: +1 per upgrade level (no level cap; floor 6 needs 67) on
 * GitHub Pages; fixed at 100 on local runs (not GitHub Pages).
 */
export function getStrength(state) {
  const override = getStrengthOverride();
  if (override != null) return override;
  return getUpgradeLevel(state, 'strength') * (UPGRADE_DEFS.strength.perLevel ?? 1);
}
export function getCarrySpeedFactor(state, carriedTier) {
  if (carriedTier == null) return 1;
  // Carrying a box is a bit heavier; high strength (upgrade level) offsets part of the penalty.
  const str = getUpgradeLevel(state, 'strength');
  const basePenalty = 0.03 + carriedTier * 0.008; // 3% .. 10%
  return 1 - Math.max(0.02, basePenalty - str * 0.004);
}
export function getLuckSaleMult(state) {
  return 1 + getUpgradeLevel(state, 'luck') * UPGRADE_DEFS.luck.salePerLevel;
}
export function workerReward(state, correct) {
  if (!correct) return -WORKER.errorPenalty;
  const luck = getUpgradeLevel(state, 'luck');
  return Math.round(WORKER.admitReward * (1 + luck * UPGRADE_DEFS.luck.workerPerLevel));
}
export function rollBoxTier(zoneTier, state, rng) {
  const luck = getUpgradeLevel(state, 'luck');
  const p2 = Math.min(UPGRADE_DEFS.luck.rareDoubleMax, luck * UPGRADE_DEFS.luck.rareDoublePerLevel);
  const p1 = Math.min(UPGRADE_DEFS.luck.rareSingleMax, luck * UPGRADE_DEFS.luck.rareSinglePerLevel);
  const r = rng.next();
  let add = 0;
  if (r < p2) add = 2;
  else if (r < p2 + p1) add = 1;
  const tier = Math.min(RARITIES.length - 1, zoneTier + add);
  return { tier, upgraded: add > 0 && tier > zoneTier, add };
}
export function getBoxSellPrice(tier, floorIndex, state) {
  const rarity = RARITIES[tier];
  const floor = FLOORS[floorIndex - 1];
  return Math.max(1, Math.round(rarity.price * floor.mult * getLuckSaleMult(state)));
}
export function getSellQuote(items, floorNumber, state) {
  let total = 0;
  const lines = [];
  for (const item of items) {
    const price = getBoxSellPrice(item.tier, floorNumber, state);
    total += price;
    lines.push({ item, price });
  }
  return {
    total,
    count: items.length,
    floorMult: FLOORS[floorNumber - 1].mult,
    luckMult: getLuckSaleMult(state),
  };
}
export function formatMoney(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

// ---------------------------------------------------------------------------
// Worker appearance
// ---------------------------------------------------------------------------
const MALE_HAIR_STYLES = ['short', 'short', 'short', 'curly', 'bald'];
const FEMALE_HAIR_STYLES = ['long', 'long', 'long', 'short', 'curly'];

/**
 * Random look for a worker. Gender comes from the name, so a female employee
 * never gets a beard/bald head and a male employee never gets long hair.
 */
export function randomWorkerAttrs(rng, gender = 'male') {
  const female = gender === 'female';
  const styles = female ? FEMALE_HAIR_STYLES : MALE_HAIR_STYLES;
  return {
    gender,
    skin: rng.pick(Object.keys(SKINS)),
    hairColor: rng.pick(Object.keys(HAIR_COLORS)),
    hairStyle: rng.pick(styles),
    glasses: rng.chance(0.42),
    beard: !female && rng.chance(0.36) ? 'full' : 'none',
    hat: rng.chance(0.3) ? rng.pick(['cap', 'beanie']) : 'none',
    shirt: rng.pick(Object.keys(SHIRTS)),
  };
}
export function cloneAttrs(attrs) {
  return { ...attrs };
}
export function mutateAttrsForCue(actual, cue, rng, gender = actual.gender || 'male') {
  const photo = cloneAttrs(actual);
  const female = gender === 'female';
  switch (cue) {
    case 'glasses':
      photo.glasses = !actual.glasses;
      break;
    case 'hat':
      photo.hat = actual.hat === 'none' ? rng.pick(['cap', 'beanie']) : 'none';
      break;
    case 'beard':
      // Only a male employee can be shown with/without a beard.
      photo.beard = female ? 'none' : (actual.beard === 'none' ? 'full' : 'none');
      break;
    case 'hairColor':
      photo.hairColor = rng.pick(Object.keys(HAIR_COLORS).filter((k) => k !== actual.hairColor));
      break;
    case 'hairStyle': {
      const styles = female ? FEMALE_HAIR_STYLES : MALE_HAIR_STYLES;
      photo.hairStyle = rng.pick(styles.filter((k) => k !== actual.hairStyle));
      break;
    }
    default:
      break;
  }
  return photo;
}

// ---------------------------------------------------------------------------
// Entrance shift / workers
// ---------------------------------------------------------------------------
export const ANOMALY_TYPES = ['name', 'cabinet', 'appearance', 'behavior'];

function buildWorker({ rng, employees, usedNames, anomalyType }) {
  const isAnomaly = anomalyType !== 'normal';
  const baseEmployee = rng.pick(employees);
  let docName = baseEmployee.name;
  let docCabinet = baseEmployee.cabinet;
  let behavior = null;
  let cue = null;

  if (anomalyType === 'name') {
    const outsiders = NAMES.filter((n) => !usedNames.has(n));
    docName = rng.pick(outsiders);
    docCabinet = rng.pick(CABINETS);
  } else if (anomalyType === 'cabinet') {
    const others = CABINETS.filter((c) => c !== baseEmployee.cabinet);
    // Prefer another employee's cabinet to make the list genuinely useful.
    const otherEmployeeCabinets = employees.map((e) => e.cabinet).filter((c) => c !== baseEmployee.cabinet);
    docCabinet = otherEmployeeCabinets.length && rng.chance(0.65) ? rng.pick(otherEmployeeCabinets) : rng.pick(others);
  } else if (anomalyType === 'behavior') {
    behavior = rng.pick(BEHAVIOR_KEYS);
  }

  // Gender always follows the document name, so look, photo and name agree.
  const gender = genderFromName(docName);
  const actual = randomWorkerAttrs(rng, gender);
  const photo = cloneAttrs(actual);
  if (anomalyType === 'appearance') {
    const cues = gender === 'female' ? CUES_KEYS.filter((c) => c !== 'beard') : CUES_KEYS;
    cue = rng.pick(cues);
    Object.assign(photo, mutateAttrsForCue(actual, cue, rng, gender));
  }

  return {
    isAnomaly,
    anomalyType: isAnomaly ? anomalyType : 'normal',
    gender,
    doc: { name: docName, cabinet: docCabinet, pass: `67-${rng.int(100, 999)}` },
    actualAttrs: actual,
    photoAttrs: photo,
    behavior,
    appearanceCue: cue,
    baseEmployee,
  };
}

export function generateShift(rng, number) {
  const chosenNames = rng.shuffle(NAMES).slice(0, WORKER.listSize);
  const chosenCabinets = rng.shuffle(CABINETS).slice(0, WORKER.listSize);
  const employees = chosenNames.map((name, i) => ({ name, cabinet: chosenCabinets[i] }));
  // Display list sorted by cabinet for a tidy desk sheet.
  const sortedEmployees = employees.slice().sort((a, b) => a.cabinet - b.cabinet || a.name.localeCompare(b.name, 'ru'));
  const usedNames = new Set(employees.map((e) => e.name));

  const anomalyCount = rng.int(5, 8);
  const types = [];
  // Guarantee at least one of each anomaly type when possible.
  for (const t of ANOMALY_TYPES) types.push(t);
  while (types.length < anomalyCount) types.push(rng.pick(ANOMALY_TYPES));
  const plan = rng.shuffle([...types.slice(0, Math.max(anomalyCount, 0)), ...Array(WORKER.shiftLength - anomalyCount).fill('normal')]);

  const workers = plan.map((anomalyType, i) => ({
    id: `${number}-${i}-${Math.floor(rng.next() * 1e6)}`,
    ...buildWorker({ rng, employees, usedNames, anomalyType }),
  }));

  return {
    number,
    employees: sortedEmployees,
    workers,
    anomalyCount,
  };
}

export function evaluateWorkerDecision(worker, admit) {
  const correct = admit ? !worker.isAnomaly : worker.isAnomaly;
  let explanation;
  if (worker.anomalyType === 'name') {
    explanation = `имя «${worker.doc.name}» отсутствует в списке на столе`;
  } else if (worker.anomalyType === 'cabinet') {
    const right = worker.baseEmployee?.cabinet;
    explanation = `кабинет в документе — ${worker.doc.cabinet}, а по списку должен быть ${right}`;
  } else if (worker.anomalyType === 'appearance') {
    explanation = `фото не совпадает с сотрудником: ${CUES[worker.appearanceCue] || 'внешность'}`;
  } else if (worker.anomalyType === 'behavior') {
    explanation = `странное поведение: ${BEHAVIOR_LABELS[worker.behavior] || 'аномалия'}`;
  } else {
    explanation = 'сотрудник был в порядке: документы и внешность совпадали';
  }
  return { correct, explanation };
}
