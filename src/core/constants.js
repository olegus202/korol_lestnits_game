// Core game constants shared by logic, rendering and UI.

export const SAVE_KEY = 'korol-lestnits-save-v1';
export const SETTINGS_KEY = 'korol-lestnits-settings-v1';

// Strength requirements go from 0 (common boxes) to 35 (royal boxes).
// A strength upgrade level gives +1 strength (strength value = upgrade
// level); strength upgrades have no level cap, and floor 6 needs 67 strength.
export const STRENGTH_PER_LEVEL = 1;

// maxBoxes — how many boxes of this rarity can be on the Field at once (one
// zone per rarity). respawnSeconds — delay before a new box appears after the
// previous one expires. Low rarities have more boxes and come back faster;
// rare tiers are limited to a single box and take longer to respawn.
export const RARITIES = [
  { key: 'common',    name: 'Обычная',           color: '#b4bfce', hex: 0xb4bfce, price: 10,  minutes: 5,  reqStr: 0,  short: 'Обыч.',    maxBoxes: 5, respawnSeconds: 10 },
  { key: 'uncommon',  name: 'Необычная',         color: '#4ee18b', hex: 0x4ee18b, price: 16,  minutes: 6,  reqStr: 4,  short: 'Необыч.',  maxBoxes: 4, respawnSeconds: 13 },
  { key: 'rare',      name: 'Редкая',            color: '#45b6ff', hex: 0x45b6ff, price: 28,  minutes: 7,  reqStr: 8,  short: 'Редкая',   maxBoxes: 3, respawnSeconds: 17 },
  { key: 'superrare', name: 'Сверхредкая',       color: '#8f7dff', hex: 0x8f7dff, price: 45,  minutes: 8,  reqStr: 12, short: 'Сверхред.', maxBoxes: 2, respawnSeconds: 22 },
  { key: 'epic',      name: 'Эпическая',         color: '#cc7bff', hex: 0xcc7bff, price: 70,  minutes: 9,  reqStr: 16, short: 'Эпич.',    maxBoxes: 1, respawnSeconds: 28 },
  { key: 'mythic',    name: 'Мифическая',        color: '#ff6b86', hex: 0xff6b86, price: 110, minutes: 10, reqStr: 19, short: 'Мифич.',   maxBoxes: 1, respawnSeconds: 34 },
  { key: 'legendary', name: 'Легендарная',       color: '#ffa040', hex: 0xffa040, price: 175, minutes: 11, reqStr: 23, short: 'Легенд.',  maxBoxes: 1, respawnSeconds: 42 },
  { key: 'ultra',     name: 'Ультра-легендарная', color: '#ffe04d', hex: 0xffe04d, price: 280, minutes: 12, reqStr: 27, short: 'Ультра',   maxBoxes: 1, respawnSeconds: 50 },
  { key: 'divine',    name: 'Божественная',      color: '#7df4ff', hex: 0x7df4ff, price: 440, minutes: 13, reqStr: 31, short: 'Божеств.', maxBoxes: 1, respawnSeconds: 60 },
  { key: 'royal',     name: 'Королевская',       color: '#ffd24a', hex: 0xffd24a, price: 700, minutes: 15, reqStr: 35, short: 'Королев.', maxBoxes: 1, respawnSeconds: 72 },
];

export const FIELD = {
  sections: 10,       // 10 zones: one zone per rarity (no sub-zones)
  startZ: 20,
  zoneLength: 40,     // 5x the old 8 m zone
  endZ: 420,          // startZ + 10 * zoneLength
  halfWidth: 14.0,    // 2x the old 7 m half-width
  // Boxes spawn at random spots inside their zone (on every (re)spawn).
  boxSpawn: {
    marginX: 1.8,           // keep clear of side fences
    startMarginZ: 2.4,      // keep clear of zone border / arch
    monsterClearance: 2.6,  // never spawn behind or next to the sleeping monster
    slotSpacing: 3.6,       // minimum distance between boxes of a zone
    playerClearance: 2.2,   // don't drop a respawned box right onto the player
    attempts: 48,           // more attempts for zones with 4-5 boxes
  },
  monsterEndInset: 8.0, // monster sleeps slightly closer to the zone start (8 m from far border)
  deliveryRespawnFactor: 0.64, // delivery respawns are faster than expiry respawns (14s/22s)
};

export const ZONES = Array.from({ length: FIELD.sections }, (_, i) => {
  const startZ = FIELD.startZ + i * FIELD.zoneLength;
  return {
    index: i,
    number: i + 1,
    tier: i, // one rarity per zone
    startZ,
    endZ: startZ + FIELD.zoneLength,
    centerZ: startZ + FIELD.zoneLength / 2,
  };
});

export const PLAYER = {
  radius: 0.34,
  height: 1.72,
  walkSpeed: 7.5,
  jumpSpeed: 6.2,
  gravity: 16,
  safeMinX: -8.35, safeMaxX: 8.35, safeMinZ: -8.35, safeMaxZ: 8.35,
  spawn: { x: 0, y: 0, z: 2.6, yaw: Math.PI, camYaw: 0 },
  // minPitch negative: the third-person camera can drop below the player and
  // look upward up to ~45° (Math.PI / 4); maxPitch keeps the top-down orbit.
  camera: { distance: 5.4, height: 1.52, defaultPitch: 0.27, minPitch: -Math.PI / 4, maxPitch: 0.9, fov: 62 },
};

export const UPGRADE_DEFS = {
  speed: {
    key: 'speed', name: 'Скорость', icon: '⚡', accent: '#4fc3ff',
    max: Infinity, // no level cap: can be upgraded indefinitely
    costs: [20, 35, 55, 80, 110, 145, 185, 230, 285, 350],
    costGrowth: 1.35, // price multiplier per level after the listed costs
    perLevel: 0.36,
  },
  strength: {
    key: 'strength', name: 'Сила', icon: '💪', accent: '#ff8a4c',
    max: Infinity, // no level cap: can be upgraded indefinitely
    perLevel: STRENGTH_PER_LEVEL, // +1 strength per level; floor 6 needs 67
    costs: [25, 45, 70, 100, 140, 185, 240, 305, 380, 470],
    costGrowth: 1.35, // price multiplier per level after the listed costs
  },
  luck: {
    key: 'luck', name: 'Удача', icon: '🍀', accent: '#4ee18b',
    max: 5, // luck is capped at 5 levels
    // Extra legacy prices are kept for refunding saves that had luck > 5.
    costs: [30, 50, 75, 110, 150, 200, 260, 330, 410, 510],
    salePerLevel: 0.05,      // +5% к продаже коробок за уровень
    rareDoublePerLevel: 0.012, // шанс +2 редкости
    rareSinglePerLevel: 0.04,  // шанс +1 редкость
    rareDoubleMax: 0.16,
    rareSingleMax: 0.46,
    workerPerLevel: 0.03,     // +3% к награде за смену (округление)
  },
};
export const UPGRADE_KEYS = ['speed', 'strength', 'luck'];

// Floor strength gates go from 0 (floor 1) to 67 (floor 6).
export const FLOORS = [
  { floor: 1, name: 'Базовый',      y: 3.4,  reqStr: 0,  mult: 1.0,  accent: '#56d88e', desc: 'Обычные ступеньки и коридор. Первая дверь продажи.' },
  { floor: 2, name: 'Бетонный',     y: 6.8,  reqStr: 13, mult: 1.65, accent: '#5db8ff', desc: 'Сломанный лестничный пролёт: перепрыгни провал.' },
  { floor: 3, name: 'Паркурный',    y: 10.2, reqStr: 27, mult: 2.5,  accent: '#ffb648', desc: 'Две ямы в полу коридора. Прыгай!' },
  { floor: 4, name: 'Опасный',      y: 13.6, reqStr: 40, mult: 3.75, accent: '#ff6c7a', desc: 'Тяжёлые мешки-молоты качаются поперёк коридора.' },
  { floor: 5, name: 'Королевский',  y: 17.0, reqStr: 54, mult: 5.5,  accent: '#ffd44d', desc: 'Сломанные ступени и движущиеся платформы над пропастью.' },
  { floor: 6, name: 'Кабинет биологии', y: 20.4, reqStr: 67, mult: 8.0, accent: '#7ef0a2', desc: 'Большой лабиринт кабинета биологии: учительница замечает и догоняет, если видит, и задаёт вопросы за 7 класс.' },
];

// 6th floor: biology classroom maze & teacher quiz.
export const BIOLOGY_CLASS = {
  floor: 6,
  reward: 50,
  questionCount: 100,
};

export const STAIRS = {
  corridorX: 4.0,
  corridorZ0: -59.5,
  corridorZ1: -38,
  landingX: 8.5,
  landingZ0: -38,
  landingZ1: -31.5,
  flightX: 4.0,          // half-width of flights and corridor (8 m wide)
  flightZLow: -22.4,
  flightZHigh: -31.5,
  walkwayX0: 4.85,
  walkwayX1: 8.5,
  walkwayZ0: -38,
  walkwayZ1: -21.6,
  bottomZ0: -22.4,
  bottomZ1: -21.6,
  // Flight 1 starts a bit further inside the tower, so there is a proper
  // full-width platform in front of the first step.
  firstFlightZLow: -24.6,
  // Where a failed stair run (falling into a pit / off the stairs) sends you:
  // the very bottom lobby of the tower.
  bottomSpawn: { x: 0, y: 0, z: -22.6 },
  wallHeight: 3.2,
  // Six floors: 6 * 3.4 = 20.4 top floor + room for the 6th corridor ceiling.
  shaftRoof: 24.3,
  gaps: {
    // Narrow enough to clear easily even on an upward ramp.
    2: [[-27.25, -26.7]],
    5: [[-26.3, -25.75], [-29.1, -28.55]],
  },
  pits: {
    3: [[-46.9, -44.3], [-53.9, -51.3]],
    5: [[-48.2, -43.8], [-55.4, -51.2]],
  },
  doorZ: -59.35,
  doorInteractZ: -57.6,
  pendulums: [
    { z: -43.1, phase: 0.0 },
    { z: -48.3, phase: 1.35 },
    { z: -53.5, phase: 2.6 },
  ],
  platforms: [
    // Moving platforms on floor 5 (oscillate along Z over pits).
    { id: 'p1', floor: 5, x: 0, width: 5.2, depth: 2.4, nearZ: -43.8, farZ: -48.2, period: 5.4, phase: 0 },
    { id: 'p2', floor: 5, x: 0, width: 5.2, depth: 2.4, nearZ: -51.2, farZ: -55.4, period: 4.8, phase: Math.PI },
  ],
};

export const WORLD = {
  hubHalf: 8.5,
  hubWallH: 4.4,
  hubCeil: 4.4,
  corridorHalf: 2.5,
  corridorH: 3.2,
  southCorridorHalf: 3.0,
  entrance: { x0: 20, x1: 34, z0: -8, z1: 8, glassX: 27.05, deskX0: 24.85, deskX1: 26.7, deskZ0: -2.35, deskZ1: 2.35 },
  upgrades: { x0: -34, x1: -20, z0: -8, z1: 8 },
  tower: { x0: -8.5, x1: 8.5, z0: -59.5, z1: -21 },
};

export const WORKER = {
  shiftLength: 15,
  listSize: 7,
  admitReward: 5,
  errorPenalty: 10,
  hallX: 29.9,
  windowX: 28.62,
  windowZ: 0,
  spawnPoint: { x: 30.0, z: 6.8 },
  exitLeftZ: -6.9,
  exitRightZ: 6.9,
};

export const LOCATION = {
  HUB: 'hub',
  FIELD: 'field',
  ENTRANCE: 'entrance',
  UPGRADES: 'upgrades',
  STAIRS: 'stairs',
  SOUTH_CORRIDOR: 'south_corridor',
};

export function getZoneByZ(z) {
  const idx = Math.floor((z - FIELD.startZ) / FIELD.zoneLength);
  if (idx < 0 || idx >= FIELD.sections) return null;
  return ZONES[idx];
}

export function getRarity(tier) {
  return RARITIES[Math.max(0, Math.min(RARITIES.length - 1, tier))];
}
