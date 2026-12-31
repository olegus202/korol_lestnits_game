// In-game HUD controller: zone badge, coins, inventory, field/stairs/chase
// panels, prompts, toasts, flashes and danger vignette.
import { RARITIES, FLOORS, ZONES, getRarity, getZoneByZ } from '../core/constants.js';
import { formatMoney, getStrength } from '../core/rules.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor({ state, bus, assets }) {
    this.state = state;
    this.bus = bus;
    this.assets = assets;
    this.el = {
      root: $('hud'),
      zoneBadge: $('zone-badge'),
      zoneIcon: $('zone-icon'),
      zoneEyebrow: $('zone-eyebrow'),
      zoneTitle: $('zone-title'),
      zoneSub: $('zone-sub'),
      stats: { speed: $('stat-speed'), strength: $('stat-strength'), luck: $('stat-luck') },
      coinsValue: $('coins-value'),
      coinsDelta: $('coins-delta'),
      coinsPill: $('coins-pill'),
      fieldProgress: $('field-progress'),
      fieldLabel: $('field-progress-label'),
      fieldRarity: $('field-progress-rarity'),
      fieldTrack: $('field-progress-track'),
      fieldHint: $('field-progress-hint'),
      chaseAlert: $('chase-alert'),
      chaseTitle: $('chase-title'),
      chaseSub: $('chase-sub'),
      chaseMeter: $('chase-meter-fill'),
      danger: $('danger-vignette'),
      flash: $('flash-layer'),
      hoverCard: $('hover-card'),
      stairsHud: $('stairs-hud'),
      stairsFloors: $('stairs-floors'),
      stairsHint: $('stairs-hint'),
      prompt: $('context-prompt'),
      promptKey: document.querySelector('#context-prompt .keycap'),
      promptTitle: $('prompt-title'),
      promptSub: $('prompt-sub'),
      invCount: $('inventory-count'),
      invHint: $('inventory-hint'),
      invSlots: $('inventory-slots'),
      inventory: $('inventory'),
      inventoryToggle: $('inventory-toggle'),
      toasts: $('toasts'),
      controls: $('controls-hint'),
    };

    // Touch / narrow layouts collapse the inventory strip into a small pill;
    // the toggle expands it upward without covering the controls.
    this.el.inventoryToggle?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const open = this.el.inventory.classList.toggle('is-open');
      this.el.inventoryToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      this.el.inventoryToggle.setAttribute('aria-label', open ? 'Свернуть инвентарь' : 'Показать инвентарь');
    });

    this._zoneKey = '';
    this._coins = state.coins;
    this._coinsDeltaTimer = null;
    this._flashTimer = null;
    this._promptKey = null;
    this._hoverKey = null;
    this._fieldKey = '';
    this._chase = { visible: false, title: '', sub: '', pct: -1, state: '', zone: -1 };
    this._stairsKey = '';
    this._buildFieldTrack();
    this._buildStairsFloors();
    this._bindState();
    this.refreshCoins(false);
    this.refreshInventory();
    this.setStats({ speed: state.getUpgradeLevel('speed'), strength: getStrength(state.data), luck: state.getUpgradeLevel('luck') });
  }

  _bindState() {
    this.bus.on('coinsChanged', (e) => {
      this.refreshCoins(true, e);
    });
    this.bus.on('inventoryChanged', () => this.refreshInventory());
    this.bus.on('upgradeBought', () => this.setStats({
      speed: this.state.getUpgradeLevel('speed'),
      strength: getStrength(this.state.data),
      luck: this.state.getUpgradeLevel('luck'),
    }));
    this.bus.on('stateReset', () => {
      this.refreshCoins(false);
      this.refreshInventory();
      this.setStats({ speed: 0, strength: 0, luck: 0 });
    });
  }

  show() { this.el.root.classList.remove('hidden'); }
  hide() { this.el.root.classList.add('hidden'); }

  // ------------------------------------------------------------- zone badge
  setLocation({ icon, eyebrow, title, sub, theme = '' }) {
    const key = `${icon}|${eyebrow}|${title}|${sub}|${theme}`;
    if (key === this._zoneKey) return;
    this._zoneKey = key;
    this.el.zoneIcon.textContent = icon;
    this.el.zoneEyebrow.textContent = eyebrow;
    this.el.zoneTitle.textContent = title;
    this.el.zoneSub.textContent = sub;
    this.el.zoneBadge.className = 'zone-badge' + (theme ? ` is-${theme}` : '');
    this.el.root.dataset.theme = theme || 'hub';
  }

  setStats({ speed, strength, luck }) {
    this.el.stats.speed.textContent = String(speed);
    this.el.stats.strength.textContent = String(strength);
    this.el.stats.luck.textContent = String(luck);
  }

  // ------------------------------------------------------------- coins
  refreshCoins(animate = false, event = null) {
    const coins = this.state.coins;
    this.el.coinsValue.textContent = formatMoney(coins);
    if (animate && event) {
      const shown = event.delta !== 0 ? event.delta : event.requested;
      if (shown) {
        this.el.coinsDelta.textContent = `${shown > 0 ? '+' : '−'}${formatMoney(Math.abs(shown))}`;
        this.el.coinsDelta.className = 'coins-delta ' + (shown > 0 ? 'is-plus' : 'is-minus');
        clearTimeout(this._coinsDeltaTimer);
        this._coinsDeltaTimer = setTimeout(() => {
          this.el.coinsDelta.className = 'coins-delta';
        }, 1800);
        this.el.coinsPill.classList.remove('is-bump');
        void this.el.coinsPill.offsetWidth;
        this.el.coinsPill.classList.add('is-bump');
      }
    }
    this._coins = coins;
  }

  // ------------------------------------------------------------- inventory
  refreshInventory() {
    const items = this.state.inventory;
    const n = items.length;
    this.el.invCount.textContent = String(n);
    this.el.invSlots.innerHTML = '';
    if (n === 0) {
      this.el.invHint.textContent = 'Коробки продаются на Лестнице';
    } else {
      let base = 0;
      for (const it of items) base += it.price || RARITIES[it.tier]?.price || 0;
      const lo = Math.round(base * FLOORS[0].mult);
      const topFloor = FLOORS[FLOORS.length - 1];
      const hi = Math.round(base * topFloor.mult);
      this.el.invHint.textContent = `На 1 эт.: ₽${formatMoney(lo)} · на ${topFloor.floor} эт.: ₽${formatMoney(hi)} (без удачи)`;
    }
    for (let i = 0; i < 10; i++) {
      const item = items[i];
      const slot = document.createElement('div');
      if (!item) {
        slot.className = 'inv-slot is-empty';
        slot.title = 'Пустой слот';
      } else {
        const rarity = getRarity(item.tier);
        slot.className = 'inv-slot has-item';
        slot.style.setProperty('--tier', rarity.color);
        slot.title = `${rarity.name}${item.upgraded ? ' ★' : ''} · зона ${item.zone} · база ₽${item.price} · таймер ${item.minutes} мин`;
        slot.innerHTML = `<span class="inv-slot__box"></span><span class="inv-slot__tier">${rarity.short}</span><span class="inv-slot__price">₽${item.price}</span>`;
      }
      this.el.invSlots.appendChild(slot);
    }
  }

  // ------------------------------------------------------------- toasts / flash
  toast(text, kind = 'info', duration = 2800) {
    const node = document.createElement('div');
    const tones = { good: 'toast--good', bad: 'toast--bad', gold: 'toast--gold', info: 'toast--info' };
    node.className = `toast ${tones[kind] || 'toast--info'}`;
    node.textContent = text;
    while (this.el.toasts.children.length >= 4) this.el.toasts.firstElementChild.remove();
    this.el.toasts.appendChild(node);
    setTimeout(() => {
      node.classList.add('is-out');
      setTimeout(() => node.remove(), 320);
    }, Math.max(900, duration));
  }

  flash(kind = 'white') {
    const layer = this.el.flash;
    layer.className = 'flash-layer';
    if (kind === 'green') layer.classList.add('is-green');
    else if (kind === 'red') layer.classList.add('is-red');
    else if (kind === 'gold') layer.classList.add('is-gold');
    else layer.style.background = '#fff';
    if (kind === 'green' || kind === 'red' || kind === 'gold') layer.style.background = '';
    void layer.offsetWidth;
    layer.classList.add('is-flash');
    clearTimeout(this._flashTimer);
    this._flashTimer = setTimeout(() => { layer.classList.remove('is-flash'); }, 70);
  }

  // ------------------------------------------------------------- prompt
  setPrompt(prompt) {
    // prompt: { key, title, sub, locked } | null
    if (!prompt) {
      if (this._promptKey !== null) {
        this._promptKey = null;
        this.el.prompt.classList.add('hidden');
      }
      return;
    }
    const key = `${prompt.key || 'E'}|${prompt.title}|${prompt.sub || ''}|${prompt.locked ? 1 : 0}`;
    if (key === this._promptKey) return;
    this._promptKey = key;
    this.el.prompt.classList.remove('hidden');
    this.el.prompt.classList.toggle('is-locked', Boolean(prompt.locked));
    this.el.promptKey.textContent = prompt.key || 'E';
    this.el.promptTitle.textContent = prompt.title;
    this.el.promptSub.textContent = prompt.sub || '';
    this.el.prompt.querySelector('.context-prompt__text').style.display = prompt.sub ? '' : 'none';
  }

  // ------------------------------------------------------------- hover card
  setHoverCard(html) {
    if (!html) {
      if (this._hoverKey !== null) {
        this._hoverKey = null;
        this.el.hoverCard.classList.add('hidden');
      }
      return;
    }
    if (html === this._hoverKey) return;
    this._hoverKey = html;
    this.el.hoverCard.innerHTML = html;
    this.el.hoverCard.classList.remove('hidden');
  }

  // ------------------------------------------------------------- field progress
  _buildFieldTrack() {
    this.el.fieldTrack.innerHTML = '';
    this._segments = [];
    for (const zone of ZONES) {
      const rarity = RARITIES[zone.tier];
      const seg = document.createElement('i');
      seg.style.setProperty('--seg', rarity.color);
      seg.title = `Зона ${zone.number} · ${rarity.name}`;
      this.el.fieldTrack.appendChild(seg);
      this._segments.push(seg);
    }
  }

  /**
   * info: { zoneIndex, rarity, chaseZone, chaseState, hint } | null
   */
  updateFieldHud(info) {
    if (!info || info.zoneIndex == null) {
      if (this._fieldKey !== '__hidden__') {
        this._fieldKey = '__hidden__';
        this.el.fieldProgress.classList.add('hidden');
      }
      return;
    }
    const zone = ZONES[Math.max(0, Math.min(ZONES.length - 1, info.zoneIndex))];
    const rarity = RARITIES[zone.tier];
    const key = `${zone.index}|${info.chaseZone ?? -1}|${info.chaseState || ''}|${info.hint || ''}`;
    if (key === this._fieldKey) return;
    this._fieldKey = key;
    this.el.fieldProgress.classList.remove('hidden');
    this.el.fieldLabel.textContent = `ПОЛЕ · ЗОНА ${zone.number}/${ZONES.length}`;
    this.el.fieldRarity.textContent = rarity.name;
    this.el.fieldRarity.style.setProperty('--chip-color', rarity.color);
    this.el.fieldHint.textContent = info.hint || '';
    for (let i = 0; i < this._segments.length; i++) {
      const seg = this._segments[i];
      seg.className = '';
      if (i < zone.index) seg.classList.add('is-past');
      if (i === zone.index) seg.classList.add('is-current');
      if (info.chaseZone != null && i === info.chaseZone) seg.classList.add('is-chase');
    }
  }

  // ------------------------------------------------------------- chase alert
  updateChaseHud(chase) {
    const c = this._chase;
    if (!chase) {
      if (c.visible) {
        c.visible = false;
        c.title = ''; c.sub = ''; c.pct = -1; c.state = ''; c.zone = -1;
        this.el.chaseAlert.classList.add('hidden');
        this.el.danger.classList.remove('is-active');
        this.el.danger.style.opacity = '';
      }
      return;
    }
    if (!c.visible) {
      c.visible = true;
      this.el.chaseAlert.classList.remove('hidden');
      this.el.danger.classList.add('is-active');
    }
    const waking = chase.state === 'waking';
    const dist = Math.max(0, Math.round(chase.dist));
    const title = waking ? '0 IQ MONSTER ПРОСЫПАЕТСЯ!' : '0 IQ MONSTER ПРЕСЛЕДУЕТ!';
    let sub;
    if (dist <= 6) sub = `ОН СОВСЕМ РЯДОМ! Зона ${chase.zoneNumber} · ${dist} м`;
    else if (dist <= 14) sub = `Беги в Центр! Зона ${chase.zoneNumber} · до монстра ${dist} м`;
    else sub = `Беги в Центр! Зона ${chase.zoneNumber} · до монстра ${dist} м`;
    const pct = Math.round(Math.max(3, Math.min(100, (1 - (chase.dist - 1.3) / 24) * 100)));
    if (c.title !== title) { c.title = title; this.el.chaseTitle.textContent = title; }
    if (c.sub !== sub) { c.sub = sub; this.el.chaseSub.textContent = sub; }
    if (c.pct !== pct) { c.pct = pct; this.el.chaseMeter.style.width = `${pct}%`; }
    // extra vignette strength when monster is close
    const closeness = Math.max(0, Math.min(1, 1 - (chase.dist - 2) / 16));
    this.el.danger.style.opacity = String(0.55 + closeness * 0.45);
  }

  // ------------------------------------------------------------- stairs hud
  _buildStairsFloors() {
    this.el.stairsFloors.innerHTML = '';
    for (let i = 0; i < FLOORS.length; i++) {
      const def = FLOORS[i];
      const pip = document.createElement('div');
      pip.className = 'floor-pip';
      pip.dataset.floor = String(def.floor);
      pip.innerHTML = `<b>${def.floor}</b><small>${def.name} ×${def.mult}</small>`;
      pip.title = `${def.desc} · требуется сила ${def.reqStr}`;
      this.el.stairsFloors.appendChild(pip);
    }
  }

  updateStairsHud(info) {
    if (!info) {
      if (this._stairsKey !== '__hidden__') {
        this._stairsKey = '__hidden__';
        this.el.stairsHud.classList.add('hidden');
      }
      return;
    }
    const key = `${info.current}|${info.strength}|${info.hint}|${info.lockedGate ? info.lockedGate.floor : ''}`;
    if (key === this._stairsKey) return;
    this._stairsKey = key;
    this.el.stairsHud.classList.remove('hidden');
    const pips = this.el.stairsFloors.children;
    for (let i = 0; i < FLOORS.length; i++) {
      const def = FLOORS[i];
      const pip = pips[i];
      pip.classList.toggle('is-current', def.floor === info.current);
      pip.classList.toggle('is-locked', info.strength < def.reqStr);
    }
    let hint = info.hint || '';
    if (info.lockedGate) {
      hint = `Этаж «${info.lockedGate.name}» закрыт: нужна сила ${info.lockedGate.reqStr} (у тебя ${info.lockedGate.strength}). Прокачай силу в Центре.`;
    }
    this.el.stairsHint.textContent = hint;
  }

  updateStairsHintOnly(hint) {
    if (this._stairsKey !== '__hidden__' && hint) this.el.stairsHint.textContent = hint;
  }

  // ------------------------------------------------------------- misc
  setControlsVisible(visible) {
    this.el.controls.classList.toggle('is-hidden', !visible);
  }
}

export { getZoneByZ, getRarity };
