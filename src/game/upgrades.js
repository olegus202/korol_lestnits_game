// Upgrades room: three kiosks (Speed / Strength / Luck) + HUD cards.
import * as THREE from 'three';
import { UPGRADE_DEFS, UPGRADE_KEYS, PLAYER } from '../core/constants.js';
import { getUpgradeCost, getPlayerSpeed, getCarrySpeedFactor, getLuckSaleMult, workerReward, getStrength, getStrengthOverride } from '../core/rules.js';
import { makeDynamicPanel, addSignPlane, addBox } from '../render/buildUtils.js';
import { drawKioskPanel, signTexture } from '../render/textures.js';
import { createUpgradeEmblem, glowSprite } from '../render/props.js';

const KIOSK_POSITIONS = {
  speed: { x: -32.55, z: -4.8 },
  strength: { x: -32.55, z: 0 },
  luck: { x: -32.55, z: 4.8 },
};
const PANEL_W = 2.15;
const PANEL_H = 1.15;
const PANEL_Y = 1.42;

// Visual order of the upgrade cards in the HUD: Luck, Strength, Speed.
// Keys, kiosks and prices keep their original bindings (1 = speed, 2 = strength, 3 = luck).
const CARD_ORDER = ['luck', 'strength', 'speed'];

const DESCRIPTIONS = {
  speed: (state) => {
    const cur = getPlayerSpeed(state.data);
    const next = PLAYER.walkSpeed + (state.getUpgradeLevel('speed') + 1) * UPGRADE_DEFS.speed.perLevel;
    return `Скорость бега: <b>${cur.toFixed(1)} → ${next.toFixed(1)} м/с</b>. Действует везде, кроме лабиринта биологии (там всегда стартовая ${PLAYER.walkSpeed.toFixed(1)} м/с). Помогает убегать от 0 IQ MONSTER и быстрее носить коробки.`;
  },
  strength: (state) => {
    const def = UPGRADE_DEFS.strength;
    const lvl = state.getUpgradeLevel('strength');
    const override = getStrengthOverride();
    if (override != null) {
      return `Сила: <b>${override}</b> — локальный запуск (не GitHub Pages): все коробки и этажи открыты. На GitHub Pages сила растёт на +${def.perLevel} за уровень без ограничения (коробки — сила 0…35, для 6 этажа нужно 67).`;
    }
    const cur = getStrength(state.data);
    const next = (lvl + 1) * def.perLevel;
    return `Сила: <b>${cur} → ${next}</b>. Каждый уровень добавляет +1 к силе. Коробки требуют силу 0…35 (королевские — 35), этажи Лестницы — до 67 (6 этаж). Уровень силы можно повышать без ограничений. Перенос тяжёлых коробок замедляет меньше.`;
  },
  luck: (state) => {
    const def = UPGRADE_DEFS.luck;
    const lvl = state.getUpgradeLevel('luck');
    const saleNow = Math.round((getLuckSaleMult(state.data) - 1) * 100);
    const rewardNow = workerReward(state.data, true);
    if (Number.isFinite(def.max) && lvl >= def.max) {
      return `Максимальный уровень удачи (${def.max}). Цена продажи коробок: <b>+${saleNow}%</b>, награда за верную проверку: <b>${rewardNow}</b>.`;
    }
    const saleNext = Math.round((getLuckSaleMult({ upgrades: { ...state.data.upgrades, luck: lvl + 1 } }) - 1) * 100);
    const rewardNext = workerReward({ upgrades: { ...state.data.upgrades, luck: lvl + 1 } }, true);
    return `Цена продажи коробок: <b>+${saleNow}% → +${saleNext}%</b>. Шанс более редких коробок на Поле, награда за верную проверку: <b>${rewardNow} → ${rewardNext}</b>.`;
  },
};

export class UpgradesSystem {
  constructor({ scene, hubWorld, state, audio, bus, hud, callbacks = {} }) {
    this.scene = scene;
    this.hubWorld = hubWorld;
    this.state = state;
    this.audio = audio;
    this.bus = bus;
    this.hud = hud;
    this.callbacks = callbacks;
    this.root = new THREE.Group();
    this.root.name = 'upgrades-dynamic';
    scene.add(this.root);

    this.kiosks = [];
    this.active = false;
    this.hoveredKey = null;
    this._cooldown = 0;

    this.el = {
      hud: document.getElementById('upgrades-hud'),
      cards: document.getElementById('upgrade-cards'),
    };
    this.cardEls = {};
    this._buildKiosks();
    this._buildCardsDom();

    this.bus.on('coinsChanged', () => this.refresh());
    this.bus.on('upgradeBought', (e) => {
      if (e?.key) this._pulseKiosk(e.key);
      this.refresh();
    });
    this.bus.on('upgradeDenied', (e) => {
      if (e?.reason === 'coins') {
        this.hud.toast(`Не хватает монет! Нужно ${e.cost}, у тебя ${this.state.coins}.`, 'bad');
        this.audio.play('denied');
        this._denyPulse(e.key);
      } else if (e?.reason === 'max') {
        this.hud.toast('Максимальный уровень уже достигнут.', 'info');
        this.audio.play('denied');
      }
    });
    this.bus.on('stateReset', () => this.refresh());
    this.refresh();
  }

  _buildKiosks() {
    const colliders = this.hubWorld.colliders;
    for (const key of UPGRADE_KEYS) {
      const def = UPGRADE_DEFS[key];
      const pos = KIOSK_POSITIONS[key];
      const accentNum = parseInt(def.accent.slice(1), 16);
      const group = new THREE.Group();
      group.position.set(pos.x, 0, pos.z);
      group.rotation.y = Math.PI / 2; // face +X (toward the room / player)
      this.root.add(group);

      // booth body (counter + back pillar)
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1c212b, roughness: 0.55, metalness: 0.35 });
      const trimMat = new THREE.MeshStandardMaterial({ color: accentNum, emissive: accentNum, emissiveIntensity: 0.45, roughness: 0.4, metalness: 0.25 });
      const counter = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.95, 0.7), bodyMat);
      counter.position.set(0, 0.475, 0.35); group.add(counter);
      const counterTop = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.08, 0.84), new THREE.MeshStandardMaterial({ color: 0x2c3342, roughness: 0.35, metalness: 0.5 }));
      counterTop.position.set(0, 0.99, 0.35); group.add(counterTop);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.055, 0.03), trimMat);
      strip.position.set(0, 0.82, 0.705); group.add(strip);
      // back pillars
      for (const sx of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.78, 0.5), bodyMat);
        pillar.position.set(sx * 1.28, 1.39, 0.06); group.add(pillar);
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), trimMat);
        lamp.position.set(sx * 1.28, 2.86, 0.24); group.add(lamp);
      }
      const topBeam = new THREE.Mesh(new THREE.BoxGeometry(2.72, 0.2, 0.56), bodyMat);
      topBeam.position.set(0, 2.86, 0.06); group.add(topBeam);
      // glowing sign with upgrade name on top
      const signGroup = new THREE.Group();
      const signTex = signTexture({
        title: `${def.icon} ${def.name.toUpperCase()}`, accent: def.accent, bg: '#0d1016',
        width: 768, height: 192, titlePx: 72, stripe: false,
      });
      const signMat = new THREE.MeshBasicMaterial({ map: signTex, transparent: true, toneMapped: false });
      const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.5), signMat);
      signMesh.position.set(0, 3.22, 0.3); signGroup.add(signMesh);
      group.add(signGroup);

      // emblem on a pedestal atop the counter
      const emblem = createUpgradeEmblem(key, accentNum);
      emblem.position.set(-0.82, 1.03, 0.35);
      emblem.scale.setScalar(0.56);
      group.add(emblem);

      // dynamic panel with level/cost
      const panel = makeDynamicPanel(1024, 512, (ctx, w, h, data, canvas) => {
        drawKioskPanel(canvas, data);
      });
      const panelMat = new THREE.MeshBasicMaterial({ map: panel.texture, toneMapped: false });
      const panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W * 0.72, PANEL_H * 0.72), panelMat);
      panelMesh.position.set(0.18, 1.52, 0.44);
      panelMesh.rotation.x = -0.17;
      group.add(panelMesh);

      // glow aura behind the kiosk
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(accentNum, 1, 1).material.map, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      glow.scale.set(5.6, 5.6, 1);
      glow.position.set(0, 2.0, 0.1);
      group.add(glow);

      // point light (one real per kiosk is fine)
      const light = new THREE.PointLight(accentNum, 9, 6.5, 1.8);
      light.position.set(0.6, 2.2, 1.4);
      group.add(light);

      // collider for the booth so the player can't walk through it
      colliders.push({
        minX: pos.x - 0.45, maxX: pos.x + 0.45, minY: 0, maxY: 2.0,
        minZ: pos.z - 1.35, maxZ: pos.z + 1.35, tag: `kiosk-${key}`,
      });

      this.kiosks.push({
        key, def, pos, group, panel, panelMesh, emblem, glow, light, trimMat,
        pulse: 0, deny: 0, baseEmissive: 0.45, baseLight: 9,
      });
    }
  }

  _buildCardsDom() {
    this.el.cards.innerHTML = '';
    for (const key of CARD_ORDER) {
      const def = UPGRADE_DEFS[key];
      const card = document.createElement('div');
      card.className = 'upgrade-card';
      card.dataset.key = key;
      card.style.setProperty('--accent', def.accent);
      card.innerHTML = `
        <div class="upgrade-card__head">
          <div class="upgrade-card__icon">${def.icon}</div>
          <div>
            <div class="upgrade-card__name">${def.name}</div>
            <div class="upgrade-card__lvl"></div>
          </div>
        </div>
        <div class="upgrade-card__desc"></div>
        <div class="upgrade-card__foot">
          <div class="upgrade-card__price"></div>
          <button class="btn btn--primary upgrade-card__buy"></button>
        </div>`;
      const buyBtn = card.querySelector('.upgrade-card__buy');
      buyBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.buy(key, 'hud');
      });
      card.addEventListener('click', (ev) => {
        if (ev.target === buyBtn) return;
        this.buy(key, 'card');
      });
      this.el.cards.appendChild(card);
      this.cardEls[key] = {
        card,
        lvl: card.querySelector('.upgrade-card__lvl'),
        desc: card.querySelector('.upgrade-card__desc'),
        price: card.querySelector('.upgrade-card__price'),
        buy: buyBtn,
      };
    }
  }

  refresh() {
    for (const key of UPGRADE_KEYS) {
      const def = UPGRADE_DEFS[key];
      const lvl = this.state.getUpgradeLevel(key);
      const cost = getUpgradeCost(this.state.data, key);
      const canAfford = cost != null && this.state.coins >= cost;
      const c = this.cardEls[key];
      if (!c) continue;
      const capped = Number.isFinite(def.max);
      c.lvl.textContent = capped ? `Уровень ${lvl} / ${def.max}` : `Уровень ${lvl} · без ограничений`;
      c.desc.innerHTML = DESCRIPTIONS[key](this.state);
      if (cost == null) {
        c.price.textContent = 'МАКСИМУМ';
        c.price.className = 'upgrade-card__price is-max';
        c.buy.textContent = 'Готово';
        c.buy.disabled = true;
      } else {
        c.price.textContent = `${cost} монет`;
        c.price.className = 'upgrade-card__price' + (canAfford ? '' : ' is-locked');
        c.buy.textContent = `Купить [${UPGRADE_KEYS.indexOf(key) + 1}]`;
        c.buy.disabled = !canAfford;
      }
    }
    for (const k of this.kiosks) this._redrawKioskPanel(k);
  }

  _redrawKioskPanel(kiosk) {
    const def = kiosk.def;
    const cost = getUpgradeCost(this.state.data, kiosk.key);
    kiosk.panel.redraw({
      key: kiosk.key, name: def.name, icon: def.icon, accent: def.accent,
      level: this.state.getUpgradeLevel(kiosk.key),
      max: Number.isFinite(def.max) ? def.max : null,
      cost,
      canAfford: cost != null && this.state.coins >= cost,
    });
  }

  _pulseKiosk(key) {
    const k = this.kiosks.find((x) => x.key === key);
    if (k) k.pulse = 1.0;
  }

  _denyPulse(key) {
    const k = this.kiosks.find((x) => x.key === key);
    if (k) k.deny = 1.0;
  }

  /** Attempt purchase. Returns true if bought. */
  buy(key, source = 'hud') {
    if (!UPGRADE_DEFS[key]) return false;
    if (this._cooldown > 0) return false;
    const res = this.state.buyUpgrade(key);
    if (res.ok) {
      this._cooldown = 0.25;
      this.audio.play('buy');
      this.hud.flash('gold');
      const def = UPGRADE_DEFS[key];
      this.hud.toast(`${def.icon} ${def.name}: уровень ${res.level}! −${res.cost} монет`, 'gold');
      this.callbacks.onBought?.({ key, ...res, source });
      this.refresh();
      return true;
    }
    this._cooldown = 0.2;
    return false;
  }

  /** Called every frame. Returns nearest interactable kiosk within range or null. */
  update(dt, t, inRoom) {
    if (this._cooldown > 0) this._cooldown -= dt;
    let nearest = null;
    let nearestDist = 2.9;
    const p = this.callbacks.getPlayerPos?.();
    for (const k of this.kiosks) {
      // animated emblem, glow and pulses
      k.emblem.rotation.y = t * 0.9;
      k.emblem.position.y = 1.05 + Math.sin(t * 2.2 + k.pos.z) * 0.04;
      const pulse = k.pulse > 0 ? k.pulse : 0;
      const deny = k.deny > 0 ? k.deny : 0;
      const glowPulse = 0.3 + 0.06 * Math.sin(t * 2 + k.pos.z) + pulse * 0.4 + deny * 0.3;
      k.glow.material.opacity = glowPulse;
      k.glow.scale.setScalar(5.4 + pulse * 1.2 - deny * 0.6);
      k.light.intensity = k.baseLight + Math.sin(t * 3 + k.pos.z) * 1.4 + pulse * 16 + deny * 6;
      const em = k.baseEmissive + 0.08 * Math.sin(t * 2.5 + k.pos.z) + pulse * 1.1;
      k.trimMat.emissiveIntensity = em;
      if (k.pulse > 0) k.pulse = Math.max(0, k.pulse - dt * 1.6);
      if (k.deny > 0) k.deny = Math.max(0, k.deny - dt * 2.0);
      if (k.deny > 0) {
        k.glow.material.color.setRGB(1, 0.25 + (1 - k.deny) * 0.5, 0.3);
      } else {
        k.glow.material.color.setRGB(1, 1, 1);
      }
      if (inRoom && p) {
        const d = Math.hypot(p.x - (k.pos.x + 1.0), p.z - k.pos.z);
        if (d < nearestDist) { nearest = k; nearestDist = d; }
      }
    }
    this.hoveredKey = nearest ? nearest.key : null;
    return nearest;
  }

  setHudVisible(visible) {
    if (this.active === visible) return;
    this.active = visible;
    this.el.hud.classList.toggle('hidden', !visible);
    if (visible) this.refresh();
  }

  /** Quick-buy by index 0..2 (keys 1/2/3). */
  buyByIndex(index) {
    const key = UPGRADE_KEYS[index];
    if (!key) return false;
    return this.buy(key, 'hotkey');
  }

  debugState() {
    return {
      kiosks: this.kiosks.map((k) => ({ key: k.key, x: k.pos.x, z: k.pos.z })),
      hovered: this.hoveredKey,
      hudVisible: this.active,
    };
  }
}

void addSignPlane; void addBox; void PANEL_Y;
