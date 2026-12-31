// Field gameplay: 10 rarity zones, timed boxes, 0 IQ MONSTER billboards, chase and delivery.
import * as THREE from 'three';
import { FIELD, ZONES, RARITIES, PLAYER, getRarity } from '../core/constants.js';
import { RNG } from '../core/rng.js';
import { getStrength, rollBoxTier, formatMoney } from '../core/rules.js';
import { createBoxModel } from '../render/props.js';
import { drawBoxLabel, sleepSpriteTexture, alertSpriteTexture } from '../render/textures.js';
import { createBoxModel as makeCarriedBox } from '../render/props.js';

const WAKE_DELAY = 0.55;
const CATCH_RADIUS = 1.3;
const clampTier = (t) => Math.max(0, Math.min(9, Number.isFinite(Number(t)) ? Math.round(Number(t)) : 0));

export class FieldSystem {
  constructor({ fieldScene, assets, state, audio, bus, player, callbacks = {} }) {
    this.sceneRoot = fieldScene.root;
    this.assets = assets;
    this.state = state;
    this.audio = audio;
    this.bus = bus;
    this.player = player;
    this.callbacks = callbacks;
    this.clock = 0;
    this.rng = new RNG((state.data.seed ^ 0xa53c9e1) >>> 0);
    this.slots = [];
    this.monsters = [];
    this.carried = null;
    this._deliverBlockedAt = -10;
    this._labelStrength = -1;
    // Multiplayer: 'local' (offline), 'host' (authoritative shared Field) or
    // 'guest' (visual/input proxy driven by host snapshots).
    this.netMode = 'local';
    this.localId = 'local';
    this.localActive = true;
    this.getParticipant = null;
    this.remoteCarried = new Map(); // host: peerId -> { slot, slotIndex, zoneIndex, tier, upgraded }
    this._pendingPickupSlot = -1;
    this._pendingPickupAt = -10;
    this._init();

    this.bus.on('upgradeBought', (e) => {
      if (e.key === 'strength') this.refreshLabels();
    });
    this.bus.on('stateReset', () => {
      if (this.netMode === 'guest') {
        // Personal reset: the shared Field belongs to the host.
        this.cancelCarry();
        this._pendingPickupSlot = -1;
        this.refreshLabels();
        return;
      }
      if (this.netMode === 'host') {
        for (const peerId of [...this.remoteCarried.keys()]) {
          try { this.callbacks.onRemoteCarryCleared?.(peerId, 'reset'); } catch { /* ignore */ }
        }
        this.remoteCarried.clear();
      }
      this.rng = new RNG((this.state.data.seed ^ 0xa53c9e1) >>> 0);
      this.cancelCarry();
      for (const m of this.monsters) this.sendHome(m, true);
      for (const slot of this.slots) {
        slot.respawnAt = 0;
        this.respawnSlot(slot);
        slot.expiresAt = this.clock + RARITIES[slot.tier].minutes * 60;
      }
      this.refreshLabels();
      this._notifyShared();
    });
  }

  _init() {
    const sleepTex = sleepSpriteTexture();
    const alertTex = alertSpriteTexture();
    this.sleepTex = sleepTex; this.alertTex = alertTex;

    // ---------------- boxes ----------------
    // Per-rarity limit: common zones hold 5 boxes, uncommon 4, rare 3,
    // superrare 2 and every rarer zone only 1 (20 slots total).
    for (const zone of ZONES) {
      const limit = getRarity(zone.tier).maxBoxes;
      for (let s = 0; s < limit; s++) {
        const container = new THREE.Group();
        this.sceneRoot.add(container);

        const canvas = document.createElement('canvas');
        canvas.width = 512; canvas.height = 220;
        const labelTex = new THREE.CanvasTexture(canvas);
        labelTex.colorSpace = THREE.SRGBColorSpace;
        labelTex.anisotropy = 4;
        const labelMat = new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false, toneMapped: false });
        const label = new THREE.Sprite(labelMat);
        label.scale.set(2.55, 1.1, 1);
        label.position.set(0, 2.05, 0);
        label.renderOrder = 4;
        container.add(label);

        const slot = {
          zoneIndex: zone.index, zone, slotIndex: s, x: 0, z: 0, container, canvas, labelTex, label,
          active: false, tier: 0, upgraded: false, expiresAt: 0, respawnAt: 0, model: null,
        };
        this.slots.push(slot);
        this._spawnSlotModel(slot);
        this.respawnSlot(slot);
        slot.expiresAt = this.clock + getRarity(slot.tier).minutes * 60;
      }
    }

    // ---------------- monsters ----------------
    const textures = this.assets.monsterTextures || [];
    ZONES.forEach((zone, i) => {
      const tex = textures.length ? textures[i % textures.length] : null;
      const rarity = RARITIES[zone.tier];
      const mat = new THREE.SpriteMaterial({
        map: tex, transparent: true, alphaTest: 0.02, depthWrite: true, toneMapped: false,
        color: 0xffffff, rotation: 0,
      });
      const sprite = new THREE.Sprite(mat);
      const aspect = tex?.userData?.width && tex?.userData?.height ? tex.userData.width / tex.userData.height : 0.75;
      const h = 3.35;
      const w = Math.max(1.35, Math.min(4.8, h * aspect));
      sprite.scale.set(w, h, 1);
      const homeZ = zone.endZ - FIELD.monsterEndInset;
      const home = new THREE.Vector3(0, 2.02, homeZ);
      sprite.position.copy(home);
      this.sceneRoot.add(sprite);

      const zzz = new THREE.Sprite(new THREE.SpriteMaterial({ map: sleepTex, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
      zzz.scale.set(1.15, 0.58, 1);
      this.sceneRoot.add(zzz);

      const alert = new THREE.Sprite(new THREE.SpriteMaterial({ map: alertTex, transparent: true, depthWrite: false, toneMapped: false }));
      alert.scale.set(0.8, 0.8, 1);
      alert.visible = false;
      this.sceneRoot.add(alert);

      // Base speed scale: 8.0 + 0.3 per zone. The base monster is 1.25x faster
      // (10.0 m/s), every higher zone is 2x faster (16.6 .. 21.4 m/s), so they
      // catch up even without speed upgrades.
      const baseSpeed = 8.0 + zone.index * 0.3;
      const speed = zone.index === 0 ? baseSpeed * 1.25 : baseSpeed * 2;
      const monster = {
        zoneIndex: zone.index, zone, tier: zone.tier, rarity,
        sprite, mat, zzz, alert, baseW: w, baseH: h,
        home, x: home.x, z: home.z, y: home.y,
        state: 'sleeping', wakeTimer: 0, speed, phase: i * 1.37, scale: 1,
        targetId: null, _netX: null, _netZ: null,
      };
      this.monsters.push(monster);
      this._updateMonsterVisual(monster, 0.01, 0);
    });
    this._labelStrength = getStrength(this.state.data);
    this.refreshLabels();
  }

  // -------------------------------------------------------------- boxes
  /** Pick a random valid spot for a slot inside its zone. */
  _placeSlot(slot, avoidPlayer = true) {
    const zone = slot.zone;
    const cfg = FIELD.boxSpawn;
    const minX = -(FIELD.halfWidth - cfg.marginX);
    const maxX = FIELD.halfWidth - cfg.marginX;
    const minZ = zone.startZ + cfg.startMarginZ;
    // Keep boxes in front of the sleeping monster: grabbing a box behind it
    // would leave the player no way back to the Center.
    const monsterZ = zone.endZ - FIELD.monsterEndInset;
    const maxZ = monsterZ - cfg.monsterClearance;
    const siblings = this.slots.filter((o) => o !== slot && o.zoneIndex === zone.index && o.active);
    const others = avoidPlayer && this.callbacks.getOtherPositions ? this.callbacks.getOtherPositions() : null;
    let pick = null;
    let fallback = null;
    let fallbackScore = -Infinity;
    for (let i = 0; i < cfg.attempts; i++) {
      const x = this.rng.range(minX, maxX);
      const z = this.rng.range(minZ, maxZ);
      // Track the roomiest candidate so even a failed search (e.g. 5 boxes
      // in one zone) does not stack boxes on top of each other.
      let score = Infinity;
      for (const o of siblings) score = Math.min(score, Math.hypot(o.x - x, o.z - z));
      if (avoidPlayer) {
        score = Math.min(score, Math.hypot(this.player.x - x, this.player.z - z));
        if (others) for (const o of others) score = Math.min(score, Math.hypot(o.x - x, o.z - z));
      }
      if (score > fallbackScore) { fallbackScore = score; fallback = { x, z }; }
      if (siblings.some((o) => Math.hypot(o.x - x, o.z - z) < cfg.slotSpacing)) continue;
      if (avoidPlayer && Math.hypot(this.player.x - x, this.player.z - z) < cfg.playerClearance) continue;
      if (others && others.some((o) => Math.hypot(o.x - x, o.z - z) < cfg.playerClearance)) continue;
      pick = { x, z };
      break;
    }
    if (!pick) pick = fallback || { x: 0, z: (minZ + maxZ) / 2 };
    slot.x = pick.x;
    slot.z = pick.z;
    slot.container.position.set(pick.x, 0, pick.z);
  }

  _spawnSlotModel(slot) {
    if (slot.model) { slot.container.remove(slot.model); slot.model = null; }
    slot.model = createBoxModel(slot.tier, { scale: 1.0 });
    slot.container.add(slot.model);
  }

  _redrawSlotLabel(slot) {
    const rarity = getRarity(slot.tier);
    drawBoxLabel(slot.canvas, {
      tier: slot.tier, price: rarity.price, minutes: rarity.minutes, reqStr: rarity.reqStr,
      strength: getStrength(this.state.data), upgraded: slot.upgraded,
    });
    slot.labelTex.needsUpdate = true;
  }

  refreshLabels() {
    const str = getStrength(this.state.data);
    this._labelStrength = str;
    for (const slot of this.slots) if (slot.active) this._redrawSlotLabel(slot);
  }

  _notifyShared() {
    if (this.netMode === 'guest') return;
    try { this.callbacks.onSharedChange?.(); } catch { /* network must never break gameplay */ }
  }

  _isSafePos(x, y, z) {
    return Math.abs(x) <= PLAYER.safeMaxX - 0.2
      && Math.abs(z) <= PLAYER.safeMaxZ - 0.2
      && Math.abs(y || 0) < 2;
  }

  respawnSlot(slot) {
    const roll = rollBoxTier(slot.zone.tier, this.state.data, this.rng);
    slot.tier = roll.tier;
    slot.upgraded = roll.upgraded;
    slot.active = true;
    slot.respawnAt = 0;
    slot.expiresAt = this.clock + getRarity(slot.tier).minutes * 60;
    this._placeSlot(slot, true);
    slot.container.visible = true;
    if (slot.model) {
      slot.container.remove(slot.model);
      slot.model = null;
    }
    this._spawnSlotModel(slot);
    slot.model.visible = true;
    this._redrawSlotLabel(slot);
  }

  /** Respawn delay for the box that was in this slot (rarer boxes wait longer). */
  _respawnDelay(slot) {
    const rarity = getRarity(slot.tier);
    return Math.max(4, rarity.respawnSeconds ?? 22);
  }

  /** Delivered boxes come back faster than expired ones. */
  _deliveryRespawnDelay(slot) {
    return Math.max(4, Math.round(this._respawnDelay(slot) * FIELD.deliveryRespawnFactor));
  }

  _expireSlot(slot) {
    slot.active = false;
    slot.respawnAt = this.clock + this._respawnDelay(slot);
    slot.model.visible = false;
    slot.label.visible = false;
    const dist = Math.hypot(this.player.x - slot.x, this.player.z - slot.z);
    if (dist < 22) this.audio.play('boxExpire');
  }

  timerSeconds(slot) {
    return Math.max(0, slot.expiresAt - this.clock);
  }

  getNearestSlot(maxDist = 2.25) {
    let best = null, bestD = maxDist;
    for (const slot of this.slots) {
      if (!slot.active) continue;
      const d = Math.hypot(this.player.x - slot.x, this.player.z - slot.z);
      if (d < bestD && Math.abs((this.player.y || 0)) < 1.6) { best = slot; bestD = d; }
    }
    return best;
  }

  canPickSlot(slot) {
    const strength = getStrength(this.state.data);
    return strength >= getRarity(slot.tier).reqStr;
  }

  tryPickup(slot) {
    if (!slot || !slot.active) return { ok: false, reason: 'empty' };
    if (this.carried) {
      this.callbacks.toast?.('Ты уже несёшь коробку — донеси её до Центра!', 'info');
      return { ok: false, reason: 'carrying' };
    }
    if (this.state.inventory.length >= 10) {
      this.callbacks.toast?.('Инвентарь полон (10/10). Продай коробки на Лестнице.', 'bad');
      this.audio.play('denied');
      return { ok: false, reason: 'full' };
    }
    const rarity = getRarity(slot.tier);
    if (!this.canPickSlot(slot)) {
      const str = getStrength(this.state.data);
      this.callbacks.toast?.(`Нужна сила ${rarity.reqStr} (у тебя ${str}). Прокачай силу в Центре.`, 'bad');
      this.audio.play('gateLocked');
      return { ok: false, reason: 'locked' };
    }
    if (this.netMode === 'guest') {
      // Guests ask the host; the host validates and broadcasts the result.
      const globalIdx = this.slots.indexOf(slot);
      if (this._pendingPickupSlot === globalIdx && this.clock - this._pendingPickupAt < 1.2) {
        return { ok: false, reason: 'pending' };
      }
      this._pendingPickupSlot = globalIdx;
      this._pendingPickupAt = this.clock;
      this.callbacks.onPickupRequest?.(slot);
      return { ok: true, pending: true };
    }
    const item = this.state.makeBoxItem({ zoneIndex: slot.zoneIndex, slotIndex: slot.slotIndex, tier: slot.tier, upgraded: slot.upgraded });
    slot.active = false;
    slot.respawnAt = 0;
    slot.model.visible = false;
    slot.label.visible = false;
    this.carried = { slot, zoneIndex: slot.zoneIndex, tier: slot.tier, item, rarity };
    // attach carried model to player's hands
    const box = makeCarriedBox(slot.tier, { scale: 0.86, carried: true });
    box.position.y = 0.08;
    this.player.setCarrying(true, box);
    // wake zone monster
    const m = this.monsters[slot.zoneIndex];
    if (m.state === 'sleeping' || m.state === 'returning') {
      m.state = 'waking';
      m.wakeTimer = WAKE_DELAY;
      m.alert.visible = true;
      m.targetId = this.localId;
    }
    this.audio.play('pickup');
    this.audio.play('wake');
    this.callbacks.onPickup?.(slot, rarity, item);
    this._notifyShared();
    return { ok: true, item };
  }

  cancelCarry() {
    if (!this.carried) return;
    this.carried = null;
    this.player.setCarrying(false, null);
  }

  _deliver() {
    const c = this.carried;
    if (!c) return;
    // capacity safety (inventory can change only via sale, but double check)
    if (!this.state.canAddBox()) {
      if (this.clock - this._deliverBlockedAt > 2.5) {
        this._deliverBlockedAt = this.clock;
        this.callbacks.toast?.('Инвентарь полон (10/10). Продай коробки на Лестнице.', 'bad');
        this.audio.play('denied');
      }
      return;
    }
    const slot = c.slot;
    slot.active = false;
    slot.respawnAt = this.clock + this._deliveryRespawnDelay(slot); // fresh box appears soon
    this.cancelCarry();
    this.state.addBoxToInventory(c.item);
    const m = this.monsters[c.zoneIndex];
    if (m) this._afterCarrierDone(c.zoneIndex, this.localId, { snap: false });
    this.audio.play('deliver');
    this.callbacks.onDeliver?.(c, c.item);
    this._notifyShared();
  }

  handleCaught(zoneIndex) {
    const c = this.carried;
    const zoneIdx = zoneIndex ?? (c ? c.zoneIndex : 0);
    if (c) {
      const slot = c.slot;
      // box returns to its slot on the field
      slot.active = true;
      slot.container.visible = true;
      slot.label.visible = true;
      if (slot.model) slot.model.visible = true;
      slot.expiresAt = Math.max(slot.expiresAt, this.clock + 75);
      slot.respawnAt = 0;
      this.cancelCarry();
    }
    const m = this.monsters[zoneIdx];
    if (m) this._afterCarrierDone(zoneIdx, this.localId, { snap: true });
    this._notifyShared();
  }

  // -------------------------------------------------------------- multiplayer helpers (host)
  _getCarrier(id, monster) {
    if (!monster) return null;
    if (id === this.localId) {
      if (this.carried && this.carried.zoneIndex === monster.zoneIndex) {
        return { id: this.localId, x: this.player.x, y: this.player.y || 0, z: this.player.z, remote: false };
      }
      return null;
    }
    const rc = this.remoteCarried.get(id);
    if (!rc || rc.zoneIndex !== monster.zoneIndex) return null;
    const p = this.getParticipant?.(id);
    if (!p) return null;
    return { id, x: p.x, y: p.y || 0, z: p.z, remote: true };
  }

  _nearestCarrier(monster, excludeId = null) {
    const list = [];
    if (excludeId !== this.localId) {
      const local = this._getCarrier(this.localId, monster);
      if (local) list.push(local);
    }
    for (const id of this.remoteCarried.keys()) {
      if (id === excludeId) continue;
      const c = this._getCarrier(id, monster);
      if (c) list.push(c);
    }
    let best = null;
    let bestD = Infinity;
    for (const c of list) {
      const d = Math.hypot(c.x - monster.x, c.z - monster.z);
      if (d < bestD) { best = c; bestD = d; }
    }
    return best;
  }

  /** A carrier delivered / was caught / left: retarget the monster or send it home. */
  _afterCarrierDone(zoneIndex, whoId, { snap = false } = {}) {
    const m = this.monsters[zoneIndex];
    if (!m) return;
    if (m.targetId !== whoId) return; // busy chasing someone else
    const next = this._nearestCarrier(m, whoId);
    if (next) {
      m.targetId = next.id;
      if (m.state === 'returning' || m.state === 'sleeping') {
        m.state = 'waking';
        m.wakeTimer = WAKE_DELAY;
        m.alert.visible = true;
      }
    } else {
      this.sendHome(m, snap);
    }
  }

  _returnCarryToSlot(rc, extraSec = 75) {
    const slot = rc?.slot;
    if (!slot) return;
    slot.active = true;
    slot.respawnAt = 0;
    slot.expiresAt = Math.max(slot.expiresAt || 0, this.clock + extraSec);
    slot.container.visible = true;
    if (slot.model) slot.model.visible = true;
    slot.label.visible = true;
  }

  /** Host: validate + apply a guest's pickup request. */
  hostHandlePickupRequest(peerId, slotIndex, pos = null) {
    if (this.netMode !== 'host') return { ok: false, reason: 'unavailable' };
    const idx = Number(slotIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= this.slots.length) return { ok: false, reason: 'unavailable' };
    const slot = this.slots[idx];
    if (!slot || !slot.active) return { ok: false, reason: 'taken' };
    if (this.remoteCarried.has(peerId)) return { ok: false, reason: 'carrying' };
    const p = this.getParticipant?.(peerId);
    if (!p) return { ok: false, reason: 'unavailable' };
    // Loose proximity check against the position sent with the request (falls
    // back to the guest's latest reported state). Tolerant to latency, strict
    // enough to reject pickups from the other end of the Field.
    const hasPos = pos && Number.isFinite(pos.x) && Number.isFinite(pos.z);
    const qx = hasPos ? pos.x : (p.x ?? 0);
    const qz = hasPos ? pos.z : (p.z ?? 0);
    const qy = hasPos ? (Number.isFinite(pos.y) ? pos.y : 0) : (p.y || 0);
    if (Math.hypot(qx - slot.x, qz - slot.z) > 5 || Math.abs(qy) > 2.5) {
      return { ok: false, reason: 'unavailable' };
    }
    if ((p.inventoryCount ?? 0) >= 10) return { ok: false, reason: 'full' };
    const reqStr = getRarity(slot.tier).reqStr;
    if ((p.strength ?? 0) < reqStr) return { ok: false, reason: 'locked', reqStr };
    // Grant: hide the box, remember who carries it, wake the zone monster.
    slot.active = false;
    slot.respawnAt = 0;
    slot.container.visible = false;
    if (slot.model) slot.model.visible = false;
    slot.label.visible = false;
    this.remoteCarried.set(peerId, {
      slot, slotIndex: idx, zoneIndex: slot.zoneIndex, tier: slot.tier, upgraded: Boolean(slot.upgraded),
    });
    const m = this.monsters[slot.zoneIndex];
    if (m && (m.state === 'sleeping' || m.state === 'returning')) {
      m.state = 'waking';
      m.wakeTimer = WAKE_DELAY;
      m.alert.visible = true;
      m.targetId = peerId;
    }
    // Give a freshly woken monster a clear target even if it was returning.
    if (m && (m.state === 'waking' || m.state === 'chasing') && !m.targetId) m.targetId = peerId;
    this._notifyShared();
    return { ok: true, tier: slot.tier, upgraded: Boolean(slot.upgraded), zoneIndex: slot.zoneIndex };
  }

  /** Host: a guest dropped the box (reset / request). */
  hostDropRemote(peerId) {
    if (this.netMode !== 'host') return;
    const rc = this.remoteCarried.get(peerId);
    if (!rc) return;
    this.remoteCarried.delete(peerId);
    this._returnCarryToSlot(rc, 75);
    this._afterCarrierDone(rc.zoneIndex, peerId, { snap: false });
    this._notifyShared();
  }

  /** Host: a guest disconnected — return their box to the Field. */
  hostRemovePeer(peerId) {
    if (this.netMode !== 'host') return;
    const rc = this.remoteCarried.get(peerId);
    if (!rc) return;
    this.remoteCarried.delete(peerId);
    this._returnCarryToSlot(rc, 75);
    this._afterCarrierDone(rc.zoneIndex, peerId, { snap: false });
    this._notifyShared();
  }

  _remoteDeliver(peerId, rc) {
    this.remoteCarried.delete(peerId);
    const slot = rc.slot;
    if (slot) {
      slot.active = false;
      slot.respawnAt = this.clock + this._deliveryRespawnDelay(slot);
      slot.container.visible = false;
      if (slot.model) slot.model.visible = false;
      slot.label.visible = false;
    }
    this._afterCarrierDone(rc.zoneIndex, peerId, { snap: false });
    try {
      this.callbacks.onRemoteDelivered?.(peerId, { zoneIndex: rc.zoneIndex, tier: rc.tier, upgraded: rc.upgraded });
    } catch { /* ignore */ }
    this._notifyShared();
  }

  _remoteCaught(peerId, m) {
    const rc = this.remoteCarried.get(peerId);
    if (!rc) return;
    this.remoteCarried.delete(peerId);
    this._returnCarryToSlot(rc, 75);
    this._afterCarrierDone(rc.zoneIndex, peerId, { snap: true });
    try {
      this.callbacks.onRemoteCaught?.(peerId, { zoneIndex: m.zoneIndex });
    } catch { /* ignore */ }
    this._notifyShared();
  }

  // -------------------------------------------------------------- multiplayer helpers (guest)
  acceptPickupGrant(msg) {
    if (this.netMode !== 'guest') return;
    this._pendingPickupSlot = -1;
    if (this.carried) return;
    const idx = Number(msg?.slot);
    const slot = this.slots[idx];
    if (!slot) return;
    const tier = clampTier(msg.tier);
    const upgraded = Boolean(msg.upgraded);
    const zi = Number(msg.zoneIndex);
    const zoneIndex = Number.isInteger(zi) && zi >= 0 && zi < ZONES.length ? zi : slot.zoneIndex;
    const item = this.state.makeBoxItem({ zoneIndex, slotIndex: slot.slotIndex, tier, upgraded });
    const rarity = getRarity(tier);
    this.carried = { slot, zoneIndex, tier, upgraded, item, rarity };
    const box = makeCarriedBox(tier, { scale: 0.86, carried: true });
    box.position.y = 0.08;
    this.player.setCarrying(true, box);
    slot.active = false;
    slot.container.visible = false;
    if (slot.model) slot.model.visible = false;
    slot.label.visible = false;
    this.audio.play('pickup');
    this.audio.play('wake');
    this.callbacks.onPickup?.(slot, rarity, item);
  }

  denyPickup(msg) {
    if (this.netMode !== 'guest') return;
    this._pendingPickupSlot = -1;
    const reason = msg?.reason || 'denied';
    const texts = {
      taken: 'Коробку уже забрал другой игрок.',
      carrying: 'Ты уже несёшь коробку — донеси её до Центра.',
      full: 'Инвентарь полон (10/10). Продай коробки на Лестнице.',
      locked: `Нужна сила ${msg?.reqStr ?? '?'} — прокачай силу в Центре.`,
      unavailable: 'Коробка сейчас недоступна.',
    };
    this.callbacks.toast?.(texts[reason] || 'Не получилось взять коробку.', 'bad');
    if (reason !== 'unavailable') this.audio.play('denied');
  }

  confirmDelivered(msg = {}) {
    if (this.netMode !== 'guest') return;
    const c = this.carried;
    if (!c) return;
    if (msg.zoneIndex != null && Number(msg.zoneIndex) !== c.zoneIndex) return;
    const carried = { slot: c.slot, zoneIndex: c.zoneIndex, tier: c.tier, upgraded: c.upgraded, item: c.item, rarity: c.rarity };
    this.cancelCarry();
    if (this.state.canAddBox()) {
      this.state.addBoxToInventory(carried.item);
      this.audio.play('deliver');
      this.callbacks.onDeliver?.(carried, carried.item);
    } else {
      this.callbacks.toast?.('Инвентарь полон (10/10). Коробка осталась на Поле.', 'bad');
    }
  }

  clearGuestCarry(reason = 'cancelled') {
    if (this.netMode !== 'guest') return;
    this._pendingPickupSlot = -1;
    const had = Boolean(this.carried);
    this.cancelCarry();
    if (had && reason !== 'reset') {
      this.callbacks.toast?.('Коробка потеряна — она вернулась на Поле.', 'bad');
      this.audio.play('denied');
    }
  }

  onGuestCaught(zoneIndex) {
    void zoneIndex;
    this._pendingPickupSlot = -1;
    this.cancelCarry();
  }

  // -------------------------------------------------------------- snapshots
  getSnapshot() {
    const r2 = (v) => Math.round(v * 100) / 100;
    const r1 = (v) => Math.round(v * 10) / 10;
    return {
      slots: this.slots.map((s, i) => ({
        i,
        a: s.active ? 1 : 0,
        t: s.tier,
        u: s.upgraded ? 1 : 0,
        x: r2(s.x),
        z: r2(s.z),
        e: s.active ? r1(Math.max(0, s.expiresAt - this.clock)) : 0,
        r: !s.active && s.respawnAt > 0 ? r1(Math.max(0, s.respawnAt - this.clock)) : 0,
      })),
      monsters: this.monsters.map((m) => ({
        i: m.zoneIndex,
        st: m.state,
        x: r2(m.x),
        z: r2(m.z),
        w: r1(Math.max(0, m.wakeTimer || 0)),
      })),
    };
  }

  applySnapshot(snap) {
    if (this.netMode !== 'guest' || !snap) return;
    const now = this.clock;
    if (Array.isArray(snap.slots)) {
      for (const ss of snap.slots) {
        const slot = this.slots[ss.i];
        if (!slot) continue;
        const active = Boolean(ss.a);
        const tier = clampTier(ss.t);
        const upgraded = Boolean(ss.u);
        const structural = slot.tier !== tier || slot.upgraded !== upgraded || (!active && !slot.model);
        slot.tier = tier;
        slot.upgraded = upgraded;
        const nx = Number(ss.x) || 0;
        const nz = Number(ss.z) || 0;
        if (slot.x !== nx || slot.z !== nz) {
          slot.x = nx;
          slot.z = nz;
          slot.container.position.set(nx, 0, nz);
        }
        slot.active = active;
        if (structural || !slot.model) {
          this._spawnSlotModel(slot);
          this._redrawSlotLabel(slot);
        }
        if (active) {
          slot.expiresAt = now + (Number(ss.e) || 0);
          slot.respawnAt = 0;
        } else {
          slot.expiresAt = now;
          slot.respawnAt = now + (Number(ss.r) || 0);
        }
        slot.container.visible = active;
        if (slot.model) slot.model.visible = active;
        slot.label.visible = active;
      }
    }
    if (Array.isArray(snap.monsters)) {
      for (const ms of snap.monsters) {
        const m = this.monsters[ms.i];
        if (!m) continue;
        if (ms.st && ms.st !== m.state) m.state = ms.st;
        const nx = Number(ms.x);
        const nz = Number(ms.z);
        if (Number.isFinite(nx)) m.x = nx;
        if (Number.isFinite(nz)) m.z = nz;
        if (typeof ms.w === 'number') m.wakeTimer = ms.w;
      }
    }
  }

  setNetworkMode(mode, { localId = 'local', getParticipant = null } = {}) {
    const next = mode === 'host' || mode === 'guest' ? mode : 'local';
    const prev = this.netMode;
    const prevLocalId = this.localId;
    this.netMode = next;
    this.localId = next === 'local' ? 'local' : (localId || 'local');
    this.getParticipant = next === 'host' ? getParticipant : null;
    this._pendingPickupSlot = -1;
    if (next === 'guest') {
      this.cancelCarry();
      for (const m of this.monsters) this.sendHome(m, true);
    } else if (prev === 'guest') {
      this.cancelCarry();
      for (const m of this.monsters) this.sendHome(m, true);
    }
    if (next !== 'host') this.remoteCarried.clear();
    if (next === 'local' && prev === 'host') {
      for (const m of this.monsters) {
        if (m.targetId === prevLocalId) m.targetId = this.localId;
        else if (m.state !== 'sleeping') this.sendHome(m, true);
      }
    }
    if (next === 'host') {
      for (const m of this.monsters) if (m.targetId === prevLocalId) m.targetId = this.localId;
    }
    if (prev !== next) this.refreshLabels();
  }

  // -------------------------------------------------------------- monsters
  sendHome(m, snap = false) {
    m.alert.visible = false;
    m.targetId = null;
    if (snap) {
      m.x = m.home.x; m.z = m.home.z; m.y = m.home.y;
      m.state = 'sleeping';
    } else {
      m.state = 'returning';
    }
  }

  _updateMonsterVisual(m, dt, t) {
    // vertical float
    let y;
    if (m.state === 'sleeping') y = 2.02 + Math.sin(t * 1.25 + m.phase) * 0.13;
    else if (m.state === 'waking') y = 2.05 + Math.abs(Math.sin(t * 22 + m.phase)) * 0.16;
    else if (m.state === 'chasing') y = 2.08 + Math.sin(t * 6.5 + m.phase) * 0.15;
    else y = 2.05;
    m.y = y;
    const jitterX = m.state === 'waking' ? Math.sin(t * 38 + m.phase) * 0.11 : 0;
    m.sprite.position.set(m.x + jitterX, y, m.z);
    // scale pulse
    const pulse = m.state === 'waking'
      ? 1 + 0.1 * Math.sin(t * 26)
      : m.state === 'chasing'
        ? 1.06 + 0.055 * Math.sin(t * 9 + m.phase)
        : 1 + 0.022 * Math.sin(t * 1.6 + m.phase);
    // woke monsters look a bit bigger and menacing
    const stateScale = m.state === 'sleeping' ? 0.94 : m.state === 'returning' ? 0.98 : 1.06;
    m.sprite.scale.set(m.baseW * pulse * stateScale, m.baseH * pulse * stateScale, 1);
    m.mat.rotation = m.state === 'sleeping' ? Math.sin(t * 0.7 + m.phase) * 0.05 : m.state === 'chasing' ? Math.sin(t * 4 + m.phase) * 0.07 : Math.sin(t * 30) * 0.035;
    m.mat.color.setRGB(
      m.state === 'chasing' ? 1.0 : m.state === 'waking' ? 1.0 : 0.9,
      m.state === 'chasing' ? 0.8 : m.state === 'waking' ? 0.86 : 0.94,
      m.state === 'chasing' ? 0.8 : m.state === 'waking' ? 0.86 : 1.0,
    );
    m.mat.opacity = m.state === 'sleeping' ? 0.94 : 1;
    // zzz
    m.zzz.visible = m.state === 'sleeping';
    if (m.zzz.visible) {
      const zb = Math.sin(t * 1.8 + m.phase);
      m.zzz.position.set(m.x + 0.65 + zb * 0.16, y + 1.15 + zb * 0.12, m.z + 0.05);
      m.zzz.material.opacity = 0.72 + 0.22 * Math.sin(t * 2.2 + m.phase);
      m.zzz.material.rotation = Math.sin(t * 0.9 + m.phase) * 0.14;
    }
    // alert "!"
    m.alert.visible = m.state === 'waking' || m.state === 'chasing';
    if (m.alert.visible) {
      m.alert.position.set(m.x, y + 1.95 + Math.sin(t * 10) * 0.06, m.z + 0.05);
      const as = m.state === 'waking' ? 0.95 : 0.82;
      m.alert.scale.set(as, as, 1);
    }
  }

  update(dt, t) {
    this.clock += dt;
    if (this.netMode === 'guest') {
      // Guest Field is a visual/input proxy: the host owns slots and monsters.
      for (const m of this.monsters) {
        if (m.state === 'waking' && m.wakeTimer > 0) m.wakeTimer = Math.max(0, m.wakeTimer - dt);
        this._updateMonsterVisual(m, dt, t);
      }
      return;
    }
    const isHost = this.netMode === 'host';
    let sharedChanged = false;
    // ---- slots timer / respawn
    for (const slot of this.slots) {
      const carriedByAnyone = (this.carried && this.carried.slot === slot)
        || (this.remoteCarried.size > 0 && [...this.remoteCarried.values()].some((rc) => rc.slot === slot));
      if (slot.active) {
        if (this.clock >= slot.expiresAt) { this._expireSlot(slot); sharedChanged = true; }
      } else if (!carriedByAnyone && slot.respawnAt > 0 && this.clock >= slot.respawnAt) {
        this.respawnSlot(slot);
        sharedChanged = true;
      }
    }
    // ---- host: guests deliver by reaching the Center (validated by positions)
    if (isHost && this.remoteCarried.size > 0) {
      for (const [peerId, rc] of [...this.remoteCarried.entries()]) {
        const p = this.getParticipant?.(peerId);
        if (!p) continue;
        const inSafe = Math.abs(p.x) < PLAYER.safeMaxX - 0.35
          && Math.abs(p.z) < PLAYER.safeMaxZ - 0.35
          && Math.abs(p.y || 0) < 0.8;
        if (inSafe) this._remoteDeliver(peerId, rc);
      }
    }
    // ---- monsters AI (local + host-authoritative for all participants)
    const px = this.player.x, pz = this.player.z, py = this.player.y || 0;
    for (const m of this.monsters) {
      let target = null;
      if (m.state === 'waking' || m.state === 'chasing') {
        target = m.targetId ? this._getCarrier(m.targetId, m) : null;
        if (!target) {
          target = this._nearestCarrier(m, null);
          if (target) {
            m.targetId = target.id;
          } else {
            this.sendHome(m, false);
          }
        }
      }
      if (m.state === 'returning') {
        const dx = m.home.x - m.x, dz = m.home.z - m.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.25) {
          m.x = m.home.x; m.z = m.home.z; m.state = 'sleeping';
        } else {
          const sp = 14 * dt;
          m.x += (dx / d) * Math.min(sp, d);
          m.z += (dz / d) * Math.min(sp, d);
        }
      } else if (m.state === 'waking') {
        m.wakeTimer -= dt;
        if (m.wakeTimer <= 0) {
          m.state = 'chasing';
          m.alert.scale.set(0.95, 0.95, 1);
        }
      } else if (m.state === 'chasing' && target) {
        const dx = target.x - m.x, dz = target.z - m.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.0001) {
          // monster glides toward its target, clamped to the strip width in the field
          const step = m.speed * dt;
          m.x += (dx / dist) * Math.min(step, dist);
          m.z += (dz / dist) * Math.min(step, dist);
          if (m.z > 20) {
            const lim = FIELD.halfWidth - 0.8;
            m.x = Math.max(-lim, Math.min(lim, m.x));
          } else m.x = Math.max(-2.1, Math.min(2.1, m.x));
          m.z = Math.max(8.7, Math.min(FIELD.endZ, m.z));
        }
        // caught?
        const d2 = Math.hypot(target.x - m.x, target.z - m.z);
        const safe = this._isSafePos(target.x, target.y, target.z);
        if (!safe && d2 <= CATCH_RADIUS) {
          if (!target.remote) {
            this._caughtBy = m.zoneIndex;
            this.callbacks.onCaught?.(m.zoneIndex);
          } else if (isHost) {
            this._remoteCaught(target.id, m);
          }
        }
      }
      this._updateMonsterVisual(m, dt, t);
    }
    // ---- delivery at the Center (local player, host or single-player)
    if (this.carried) {
      const inSafe = Math.abs(px) < PLAYER.safeMaxX - 0.35 && Math.abs(pz) < PLAYER.safeMaxZ - 0.35 && Math.abs(py) < 0.8;
      if (inSafe) { this._deliver(); sharedChanged = true; }
    }
    if (sharedChanged) this._notifyShared();
  }

  getChase() {
    const m = this.monsters.find((mm) => mm.state === 'waking' || mm.state === 'chasing');
    if (!m) return null;
    const dist = Math.hypot(this.player.x - m.x, this.player.z - m.z);
    return { monster: m, zoneIndex: m.zoneIndex, zone: m.zone, dist, speed: m.speed, state: m.state, catchRadius: CATCH_RADIUS };
  }

  /** Debug helper for tests: teleport player near an active slot. */
  debugState() {
    return {
      clock: this.clock,
      netMode: this.netMode,
      carried: this.carried ? { zone: this.carried.zoneIndex, tier: this.carried.tier } : null,
      remoteCarried: [...this.remoteCarried.keys()],
      activeSlots: this.slots.filter((s) => s.active).length,
      monsters: this.monsters.map((m) => ({ zone: m.zoneIndex, state: m.state, x: m.x, z: m.z, speed: m.speed, target: m.targetId || null })),
    };
  }
}
