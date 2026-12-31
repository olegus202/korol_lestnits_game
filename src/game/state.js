// Serializable player/session state. All fields here are plain JSON so the same
// structure can later be synchronized by a host in multiplayer.
import { SAVE_KEY, UPGRADE_DEFS, UPGRADE_KEYS, RARITIES, FLOORS } from '../core/constants.js';
import { getUpgradeCost, generateShift } from '../core/rules.js';
import { BIOLOGY_QUESTIONS } from '../core/biologyQuestions.js';
import { loadJSON, saveJSON, removeKey } from '../core/storage.js';
import { RNG, createSeed } from '../core/rng.js';

// v4: strength upgrade scale changed (old 1..10 levels -> raw strength).
// Older saves get their strength levels refunded/reset once on load so
// pre-update maxed strength does not open every gate on the new scale.
// v5: speed/strength lost their level caps (can be upgraded indefinitely);
// luck is capped at 5 levels (excess legacy levels are refunded).
// Strength now gives +1 per level (strength value = upgrade level; boxes need
// 0..5, floor 6 needs 10), so existing v5 strength levels keep their unlocks.
const SAVE_VERSION = 5;

export class GameState {
  constructor(assets, bus) {
    this.assets = assets;
    this.bus = bus;
    this.data = null;
    this.migrationNote = null;
    this.loadOrCreate();
  }

  _starterEditIds() {
    const starters = (this.assets.edits || []).filter((e) => e.starter).map((e) => e.id);
    if (!starters.length && this.assets.edits?.length) starters.push(this.assets.edits[0].id);
    return starters;
  }

  _fresh(seed = createSeed()) {
    const rng = new RNG((seed ^ 0x51a7c0de) >>> 0);
    const firstShift = generateShift(rng.fork('shift-1'), 1);
    const starters = this._starterEditIds();
    return {
      version: SAVE_VERSION,
      seed,
      createdAt: Date.now(),
      coins: 0,
      upgrades: { speed: 0, strength: 0, luck: 0 },
      inventory: [],
      viewedEdits: [...starters],
      newEdits: [],
      entrance: {
        shift: firstShift,
        shiftNumber: 1,
        processed: 0,       // decisions made in the current shift (0..15)
        totalProcessed: 0,
        correct: 0,
        wrong: 0,
        shiftsCompleted: 0,
      },
      stats: {
        boxesDelivered: 0,
        boxesSold: 0,
        coinsFromBoxes: 0,
        caughtCount: 0,
        bestFloor: 0,
        editsFound: 0,
      },
      // Biology classroom (floor 6): indices of questions already answered in
      // the current run, number of wrong answers in it, and whether the player
      // has answered all 100 correctly (teacher stops bothering them).
      bio: { answered: [], wrong: 0, master: false },
      uidCounter: 1,
    };
  }

  _normalizeBio() {
    const total = BIOLOGY_QUESTIONS.length;
    const raw = this.data.bio && typeof this.data.bio === 'object' ? this.data.bio : null;
    const answered = [];
    if (raw && Array.isArray(raw.answered)) {
      for (const v of raw.answered) {
        const n = Number(v);
        if (Number.isInteger(n) && n >= 0 && n < total && !answered.includes(n)) answered.push(n);
      }
    }
    this.data.bio = {
      answered,
      wrong: raw && Number.isFinite(Number(raw.wrong)) ? Math.max(0, Math.floor(Number(raw.wrong))) : 0,
      master: Boolean(raw && raw.master),
    };
  }

  /**
   * One-time migration from the old strength scale (levels 1..10, gates 1/3/5/7,
   * boxes 0..9): refund all coins spent on strength and reset strength to 0,
   * so old maxed saves do not open all floors/boxes on the new scale.
   */
  _migrateStrengthScale() {
    const str = this.data.upgrades?.strength || 0;
    if (str <= 0) return;
    const costs = UPGRADE_DEFS.strength.costs || [];
    let refund = 0;
    for (let i = 0; i < Math.min(str, costs.length); i++) refund += costs[i];
    this.data.coins = (this.data.coins || 0) + refund;
    this.data.upgrades.strength = 0;
    this.migrationNote = `Сила пересчитана под новую шкалу: уровни силы сброшены, ${refund} монет возвращено. Теперь сила растёт на +1 за уровень без ограничения (коробки — сила 0…5, этажи — до 10).`;
  }

  /** Luck is capped at 5 levels; refund any legacy levels above the cap. */
  _clampLuck() {
    const def = UPGRADE_DEFS.luck;
    const luck = this.data.upgrades?.luck || 0;
    if (!Number.isFinite(def.max) || luck <= def.max) return false;
    const costs = def.costs || [];
    let refund = 0;
    for (let i = def.max; i < Math.min(luck, costs.length); i++) refund += costs[i];
    this.data.upgrades.luck = def.max;
    if (refund > 0) this.data.coins = (this.data.coins || 0) + refund;
    const note = `Удача ограничена ${def.max} уровнями: лишние уровни возвращены, ${refund} монет начислено.`;
    this.migrationNote = this.migrationNote ? `${this.migrationNote} ${note}` : note;
    return true;
  }

  loadOrCreate() {
    const saved = loadJSON(SAVE_KEY, null);
    if (saved && this._isValid(saved)) {
      const oldVersion = Number(saved.version) || 0;
      this.data = saved;
      // Make sure new starter edits from asset updates are unlocked.
      for (const id of this._starterEditIds()) {
        if (!this.data.viewedEdits.includes(id)) this.data.viewedEdits.push(id);
      }
      if (oldVersion < 4) this._migrateStrengthScale();
      const luckClamped = this._clampLuck();
      if (oldVersion < SAVE_VERSION || luckClamped) {
        this.data.version = SAVE_VERSION;
        this._normalizeBio();
        this.save();
      } else {
        this._normalizeBio();
      }
    } else {
      this.data = this._fresh();
      this.save();
    }
  }

  _isValid(s) {
    return typeof s.coins === 'number'
      && s.upgrades && UPGRADE_KEYS.every((k) => typeof s.upgrades[k] === 'number')
      && Array.isArray(s.inventory)
      && s.entrance && s.entrance.shift && Array.isArray(s.entrance.shift.workers)
      && Array.isArray(s.entrance.shift.employees)
      && Array.isArray(s.viewedEdits) && Array.isArray(s.newEdits)
      && s.stats;
  }

  save() {
    const copy = JSON.parse(JSON.stringify(this.data));
    saveJSON(SAVE_KEY, copy);
  }

  reset() {
    removeKey(SAVE_KEY);
    this.data = this._fresh();
    this.save();
    this.bus?.emit('stateReset');
  }

  // --- coins ---------------------------------------------------------------
  get coins() { return this.data.coins; }

  addCoins(delta, reason = 'misc') {
    const before = this.data.coins;
    this.data.coins = Math.max(0, before + Math.round(delta));
    const actual = this.data.coins - before;
    this.bus?.emit('coinsChanged', { coins: this.data.coins, delta: actual, requested: delta, reason });
    return actual;
  }

  // --- inventory -----------------------------------------------------------
  get inventory() { return this.data.inventory; }

  canAddBox() { return this.data.inventory.length < 10; }

  makeBoxItem({ zoneIndex, slotIndex, tier, upgraded = false }) {
    const rarity = RARITIES[tier];
    return {
      uid: `box-${this.data.uidCounter++}-${Date.now().toString(36)}`,
      tier,
      rarity: rarity.name,
      price: rarity.price,
      minutes: rarity.minutes,
      reqStr: rarity.reqStr,
      zone: zoneIndex + 1,
      upgraded: Boolean(upgraded),
      stolenAt: Date.now(),
    };
  }

  addBoxToInventory(item) {
    if (this.data.inventory.length >= 10) return false;
    this.data.inventory.push(item);
    this.data.stats.boxesDelivered += 1;
    this.bus?.emit('inventoryChanged', { inventory: this.data.inventory });
    this.save();
    return true;
  }

  /** Remove a box from the inventory (returns it) — used to escrow a gift. */
  removeInventoryItem(uid) {
    const idx = this.data.inventory.findIndex((it) => it && it.uid === uid);
    if (idx < 0) return null;
    const [item] = this.data.inventory.splice(idx, 1);
    this.bus?.emit('inventoryChanged', { inventory: this.data.inventory });
    return item;
  }

  /** Put an escrowed box back into the inventory (gift declined/cancelled/expired). */
  restoreInventoryItem(item) {
    if (!item || typeof item !== 'object') return false;
    if (item.uid && this.data.inventory.some((it) => it && it.uid === item.uid)) return false;
    this.data.inventory.push(item);
    this.bus?.emit('inventoryChanged', { inventory: this.data.inventory });
    this.save();
    return true;
  }

  /** Add a box received as a gift (does not count as a Field delivery). */
  addGiftBox(item) {
    if (!item || typeof item !== 'object') return false;
    if (this.data.inventory.length >= 10) return false;
    this.data.inventory.push(item);
    this.bus?.emit('inventoryChanged', { inventory: this.data.inventory });
    this.save();
    return true;
  }

  clearInventory() {
    const items = this.data.inventory.slice();
    this.data.inventory = [];
    this.bus?.emit('inventoryChanged', { inventory: this.data.inventory });
    return items;
  }

  // --- upgrades ------------------------------------------------------------
  getUpgradeLevel(key) { return this.data.upgrades[key] ?? 0; }
  getUpgradeCost(key) { return getUpgradeCost(this.data, key); }

  buyUpgrade(key) {
    const def = UPGRADE_DEFS[key];
    if (!def) return { ok: false, reason: 'unknown' };
    const cost = this.getUpgradeCost(key);
    if (cost == null) {
      this.bus?.emit('upgradeDenied', { key, reason: 'max' });
      return { ok: false, reason: 'max' };
    }
    if (this.data.coins < cost) {
      this.bus?.emit('upgradeDenied', { key, reason: 'coins', cost });
      return { ok: false, reason: 'coins', cost };
    }
    this.data.coins -= cost;
    this.data.upgrades[key] += 1;
    const level = this.data.upgrades[key];
    this.bus?.emit('coinsChanged', { coins: this.data.coins, delta: -cost, requested: -cost, reason: 'upgrade' });
    this.bus?.emit('upgradeBought', { key, level, cost });
    this.save();
    return { ok: true, level, cost };
  }

  // --- edits ---------------------------------------------------------------
  isEditViewed(id) { return this.data.viewedEdits.includes(id); }

  unlockEdit(id) {
    if (!this.data.viewedEdits.includes(id)) {
      this.data.viewedEdits.push(id);
      if (!this.data.newEdits.includes(id)) this.data.newEdits.push(id);
      this.data.stats.editsFound = Math.max(this.data.stats.editsFound, 0) + 1;
      this.bus?.emit('editsChanged');
      this.save();
      return true;
    }
    return false;
  }

  markEditSeenInIndex(id) {
    const i = this.data.newEdits.indexOf(id);
    if (i >= 0) {
      this.data.newEdits.splice(i, 1);
      this.bus?.emit('editsChanged');
      this.save();
    }
  }

  getEditsSummary() {
    const total = this.assets.edits?.length || 0;
    const unlocked = this.assets.edits.filter((e) => this.isEditViewed(e.id)).length;
    return { total, unlocked };
  }

  // --- entrance ------------------------------------------------------------
  get entrance() { return this.data.entrance; }

  recordWorkerDecision({ correct, admit }) {
    const e = this.data.entrance;
    e.processed += 1;
    e.totalProcessed += 1;
    if (correct) e.correct += 1; else e.wrong += 1;
    this.bus?.emit('entranceProgress', { processed: e.processed, shiftNumber: e.shiftNumber });
    this.save();
    return e.processed;
  }

  needsNewShift() {
    return this.data.entrance.processed >= this.data.entrance.shift.workers.length;
  }

  startNextShift() {
    const e = this.data.entrance;
    e.shiftsCompleted += 1;
    e.shiftNumber += 1;
    e.processed = 0;
    const rng = new RNG((this.data.seed ^ (0x9e3779b9 * e.shiftNumber)) >>> 0);
    e.shift = generateShift(rng.fork(`shift-${e.shiftNumber}`), e.shiftNumber);
    this.bus?.emit('shiftChanged', { shift: e.shift, shiftNumber: e.shiftNumber });
    this.save();
    return e.shift;
  }

  // --- biology classroom (floor 6) ----------------------------------------
  get bio() { return this.data.bio; }

  /**
   * Record an answer to a biology question.
   * - every asked question is added to `answered` and never repeats;
   * - all 100 answered with zero mistakes -> `master: true` (teacher leaves you alone);
   * - all 100 answered but with mistakes -> the list resets to empty for a new run.
   */
  answerBioQuestion(questionIndex, correct) {
    const bio = this.data.bio;
    const total = BIOLOGY_QUESTIONS.length;
    const idx = Number(questionIndex);
    if (!bio.master && Number.isInteger(idx) && idx >= 0 && idx < total && !bio.answered.includes(idx)) {
      bio.answered.push(idx);
    }
    if (!correct && !bio.master) bio.wrong += 1;
    let completed = false;
    let reset = false;
    if (!bio.master && bio.answered.length >= total) {
      completed = true;
      if (bio.wrong === 0) {
        bio.master = true;
      } else {
        bio.answered = [];
        bio.wrong = 0;
        reset = true;
      }
    }
    this.save();
    return { answeredCount: bio.answered.length, wrong: bio.wrong, completed, master: bio.master, reset };
  }

  // --- stats ---------------------------------------------------------------
  get stats() { return this.data.stats; }

  recordSale({ total, count, floorNumber }) {
    this.data.stats.boxesSold += count;
    this.data.stats.coinsFromBoxes += total;
    this.data.stats.bestFloor = Math.max(this.data.stats.bestFloor || 0, floorNumber);
    this.save();
  }

  recordCaught() {
    this.data.stats.caughtCount += 1;
    this.save();
  }

  getSummary() {
    const s = this.data;
    return {
      coins: s.coins,
      boxes: s.inventory.length,
      totalProcessed: s.entrance.totalProcessed,
      correct: s.entrance.correct,
      wrong: s.entrance.wrong,
      caught: s.stats.caughtCount,
      edits: this.getEditsSummary(),
    };
  }
}
