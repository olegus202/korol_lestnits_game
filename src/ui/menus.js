// Pause menu (tabs: main/settings/net/edits/help), settings persistence, edits
// index with previews + locked tiles, video modal, the "caught" cutscene and
// the multiplayer panel (one-code WebRTC, BroadcastChannel tabs, manual fallback).
import { RARITIES, SETTINGS_KEY } from '../core/constants.js';
import { loadJSON, saveJSON } from '../core/storage.js';
import { formatMoney, HOODIES } from '../core/rules.js';
import { loadPlayerName, savePlayerName, sanitizeName } from '../net/Multiplayer.js';

const DEFAULTS = {
  volume: 80,
  sfx: 80,
  music: 65,
  ambience: true,
  sens: 100,
  pointerLock: true,
  hints: true,
  quality: 'high',      // Графика: 'low' | 'medium' | 'high'
  resolution: 1080,     // Качество: высота кадра 480..1080 (p)
};

const $ = (id) => document.getElementById(id);

const NET_OFFLINE = {
  role: 'offline', transportKind: null, webrtcMode: null, phase: 'offline', busy: false, error: '',
  inviteCode: '', answerCode: '', selfHoodie: null, players: [], totalPlayers: 0,
  gifts: { incoming: [], outgoing: [] },
};

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'value') node.value = v;
    else if (k === 'disabled') node.disabled = Boolean(v);
    else if (k === 'readOnly') node.readOnly = Boolean(v);
    else if (k === 'rows') node.rows = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return node;
}

function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

export class Menus {
  constructor({ state, assets, audio, bus, callbacks = {} }) {
    this.state = state;
    this.assets = assets;
    this.audio = audio;
    this.bus = bus;
    this.callbacks = callbacks;
    this.settings = { ...DEFAULTS, ...loadJSON(SETTINGS_KEY, {}) };
    this.settings.quality = ['high', 'medium', 'low'].includes(this.settings.quality) ? this.settings.quality : 'high';
    this.settings.resolution = clamp(
      Math.round((Number(this.settings.resolution) || DEFAULTS.resolution) / 60) * 60,
      480, 1080,
    );

    this._paused = false;
    this._resetArmed = false;
    this._resetTimer = null;
    this._caught = null;
    this._caughtActive = false;
    this._caughtEnded = false;
    this._currentVideoEdit = null;
    this._videoEnded = false;
    this._tab = 'main';
    this._netState = { ...NET_OFFLINE, gifts: { incoming: [], outgoing: [] } };
    this._netDraft = { answer: '', invite: '', room: '' };
    this._netCopyTimer = null;
    this._giftDraft = { toId: '', kind: 'box', boxUid: '', amount: '' };
    this._giftModalGid = null;

    this.el = {
      modal: $('pause-modal'),
      tabs: Array.from(document.querySelectorAll('.pause-tab')),
      panels: Array.from(document.querySelectorAll('.pause-tab-panel')),
      summary: $('pause-summary'),
      resume: $('btn-resume'),
      close: $('pause-close'),
      pauseBtn: $('btn-pause'),
      openEdits: $('btn-open-edits'),
      reset: $('btn-reset-progress'),
      editsGrid: $('edits-grid'),
      editsViewed: $('edits-viewed-count'),
      editsTotal: $('edits-total-count'),
      editsBadge: $('edits-tab-badge'),
      helpRarities: $('help-rarities'),
      videoModal: $('video-modal'),
      videoPlayer: $('video-modal-player'),
      videoTitle: $('video-modal-title'),
      videoEyebrow: $('video-modal-eyebrow'),
      videoCaption: $('video-modal-caption'),
      videoClose: $('video-modal-close'),
      videoDone: $('video-modal-done'),
      caught: $('caught-overlay'),
      caughtTitle: $('caught-title'),
      caughtSub: $('caught-sub'),
      caughtVideo: $('caught-video'),
      caughtContinue: $('caught-continue'),
      caughtIndex: $('caught-open-index'),
      // network tab
      netRoot: $('net-root'),
      netName: $('net-name'),
      netBadge: $('net-tab-badge'),
      // gifts tab + incoming gift modal
      giftRoot: $('gift-root'),
      giftBadge: $('gift-tab-badge'),
      giftModal: $('gift-modal'),
      giftModalWindow: $('gift-modal-window'),
      // settings
      setVolume: $('set-volume'), setVolumeOut: $('set-volume-out'),
      setSfx: $('set-sfx'), setSfxOut: $('set-sfx-out'),
      setMusic: $('set-music'), setMusicOut: $('set-music-out'),
      setAmbience: $('set-ambience'),
      setSens: $('set-sens'), setSensOut: $('set-sens-out'),
      setPointerlock: $('set-pointerlock'),
      setHints: $('set-hints'),
      setGraphics: $('set-graphics'),
      setResolution: $('set-resolution'),
      setResolutionOut: $('set-resolution-out'),
      btnFullscreen: $('btn-fullscreen'),
    };

    this._buildHelpRarities();
    this._bind();
    this._bindNet();
    this._bindGift();
    this.applySettingsToForm();
    this.refreshEdits();
    this._renderNet();
    this._renderGiftTab();
    this._applyAudioSettings();
    this.callbacks.onSettingsChange?.(this.settings, { initial: true });
  }

  // ================================================================ settings
  getSettings() { return this.settings; }

  _readForm() {
    return {
      volume: clamp(Number(this.el.setVolume.value) || 0, 0, 100),
      sfx: clamp(Number(this.el.setSfx.value) || 0, 0, 100),
      music: clamp(Number(this.el.setMusic.value) || 0, 0, 100),
      ambience: this.el.setAmbience.checked,
      sens: clamp(Number(this.el.setSens.value) || 100, 20, 200),
      pointerLock: this.el.setPointerlock.checked,
      hints: this.el.setHints.checked,
      quality: ['high', 'medium', 'low'].includes(this.el.setGraphics.value) ? this.el.setGraphics.value : 'high',
      resolution: clamp(Math.round((Number(this.el.setResolution.value) || DEFAULTS.resolution) / 60) * 60, 480, 1080),
    };
  }

  applySettingsToForm() {
    const s = this.settings;
    this.el.setVolume.value = String(s.volume);
    this.el.setVolumeOut.textContent = `${s.volume}%`;
    this.el.setSfx.value = String(s.sfx);
    this.el.setSfxOut.textContent = `${s.sfx}%`;
    this.el.setMusic.value = String(s.music);
    this.el.setMusicOut.textContent = `${s.music}%`;
    this.el.setAmbience.checked = Boolean(s.ambience);
    this.el.setSens.value = String(s.sens);
    this.el.setSensOut.textContent = `${s.sens}%`;
    this.el.setPointerlock.checked = Boolean(s.pointerLock);
    this.el.setHints.checked = Boolean(s.hints);
    this.el.setGraphics.value = s.quality;
    this.el.setResolution.value = String(s.resolution);
    this.el.setResolutionOut.textContent = `${s.resolution}p`;
  }

  _applyAudioSettings() {
    this.audio.setSettings({
      volume: this.settings.volume / 100,
      sfx: this.settings.sfx / 100,
      music: this.settings.music / 100,
      ambience: Boolean(this.settings.ambience),
    });
  }

  _onSettingInput() {
    const prevAmbience = this.settings.ambience;
    this.settings = this._readForm();
    saveJSON(SETTINGS_KEY, this.settings);
    this.applySettingsToForm();
    this._applyAudioSettings();
    this.callbacks.onSettingsChange?.(this.settings, { initial: false });
    if (prevAmbience !== this.settings.ambience) this.callbacks.onAmbienceToggle?.(this.settings.ambience);
    if (this._currentVideoEdit) this.audio.setVideoVolume(this.el.videoPlayer);
    if (this._caughtActive) this.audio.setVideoVolume(this.el.caughtVideo);
  }

  // ================================================================ bindings
  _bind() {
    this.el.tabs.forEach((tab) => {
      tab.addEventListener('click', () => this.setTab(tab.dataset.tab));
    });
    document.querySelectorAll('[data-goto-tab]').forEach((btn) => {
      btn.addEventListener('click', () => this.setTab(btn.dataset.gotoTab));
    });
    this.el.resume.addEventListener('click', () => this.closePause());
    this.el.close.addEventListener('click', () => this.closePause());
    this.el.modal.querySelector('[data-close-pause]')?.addEventListener('click', () => this.closePause());
    this.el.pauseBtn.addEventListener('click', () => {
      if (this.callbacks.onPauseButton?.()) return;
      this.openPause('main');
    });
    this.el.openEdits.addEventListener('click', () => this.setTab('edits'));
    this.el.reset.addEventListener('click', () => this._onResetClick());

    // settings inputs
    for (const id of ['set-volume', 'set-sfx', 'set-music', 'set-sens']) {
      const input = $(id);
      input.addEventListener('input', () => {
        const out = $(`${id}-out`);
        if (out) out.textContent = `${input.value}%`;
        this._onSettingInput();
      });
    }
    this.el.setAmbience.addEventListener('change', () => this._onSettingInput());
    this.el.setPointerlock.addEventListener('change', () => this._onSettingInput());
    this.el.setHints.addEventListener('change', () => this._onSettingInput());
    this.el.setGraphics.addEventListener('change', () => this._onSettingInput());
    this.el.setResolution.addEventListener('input', () => {
      this.el.setResolutionOut.textContent = `${this.el.setResolution.value}p`;
      this._onSettingInput();
    });
    this.el.btnFullscreen.addEventListener('click', () => this._toggleFullscreen());
    document.addEventListener('fullscreenchange', () => this._updateFullscreenLabel());

    // video modal — videos cannot be skipped: closing is locked until playback ends
    this.el.videoClose.addEventListener('click', () => this.closeVideoModal());
    this.el.videoDone.addEventListener('click', () => this.closeVideoModal());
    this.el.videoModal.querySelector('[data-close-video]')?.addEventListener('click', () => this.closeVideoModal());
    this.el.videoPlayer.addEventListener('ended', () => {
      this._videoEnded = true;
      this._setVideoLock(false);
    });
    this.el.videoPlayer.addEventListener('error', () => {
      // Unplayable source: do not trap the player forever.
      if (this.isVideoModalOpen()) { this._videoEnded = true; this._setVideoLock(false); }
    });

    // caught overlay — the edit plays to the end before the player can continue
    this.el.caughtContinue.addEventListener('click', () => this._finishCaught({ openIndex: false }));
    this.el.caughtIndex.addEventListener('click', () => this._finishCaught({ openIndex: true }));
    this.el.caughtVideo.addEventListener('ended', () => {
      this._caughtEnded = true;
      this._setCaughtLock(false);
    });
    this.el.caughtVideo.addEventListener('error', () => {
      if (this._caughtActive) { this._caughtEnded = true; this._setCaughtLock(false); }
    });

    this.bus.on('editsChanged', () => this.refreshEdits());
    this.bus.on('stateReset', () => {
      this._resetArmed = false;
      this.el.reset.textContent = 'Сбросить прогресс';
      this.el.reset.classList.remove('btn--armed');
      this.refreshEdits();
      this.refreshSummary();
    });
    this.bus.on('coinsChanged', () => {
      if (this._paused) {
        this.refreshSummary();
        if (this._tab === 'gift') this._renderGiftTab();
      }
    });
    this.bus.on('inventoryChanged', () => {
      if (this._paused && this._tab === 'gift') this._renderGiftTab();
    });
  }

  _onResetClick() {
    if (!this._resetArmed) {
      this._resetArmed = true;
      this.el.reset.textContent = 'Точно сбросить? Нажми ещё раз';
      this.el.reset.classList.add('btn--armed');
      clearTimeout(this._resetTimer);
      this._resetTimer = setTimeout(() => {
        this._resetArmed = false;
        this.el.reset.textContent = 'Сбросить прогресс';
        this.el.reset.classList.remove('btn--armed');
      }, 4000);
      return;
    }
    clearTimeout(this._resetTimer);
    this._resetArmed = false;
    this.el.reset.textContent = 'Сбросить прогресс';
    this.el.reset.classList.remove('btn--armed');
    this.callbacks.onResetProgress?.();
  }

  async _toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch { /* fullscreen may be blocked */ }
    this._updateFullscreenLabel();
  }

  _updateFullscreenLabel() {
    this.el.btnFullscreen.textContent = document.fullscreenElement ? 'Выйти из полного экрана' : 'На весь экран';
  }

  // ================================================================ pause
  isPaused() { return this._paused; }

  openPause(tab = 'main') {
    if (!this._paused) {
      this._paused = true;
      this.el.modal.classList.remove('hidden');
      this.callbacks.onPauseChange?.(true);
    }
    this.setTab(tab);
  }

  closePause() {
    if (this.isVideoModalOpen()) {
      this.closeVideoModal();
      return;
    }
    if (!this._paused) return;
    this._paused = false;
    this.el.modal.classList.add('hidden');
    this.callbacks.onPauseChange?.(false);
  }

  togglePause(tab = 'main') {
    if (this._paused) this.closePause();
    else this.openPause(tab);
  }

  setTab(tabName) {
    if (!['main', 'settings', 'net', 'gift', 'edits', 'help'].includes(tabName)) tabName = 'main';
    this._tab = tabName;
    for (const tab of this.el.tabs) tab.classList.toggle('is-active', tab.dataset.tab === tabName);
    for (const panel of this.el.panels) panel.classList.toggle('is-active', panel.dataset.panel === tabName);
    if (tabName === 'main') this.refreshSummary();
    if (tabName === 'edits') this.refreshEdits();
    if (tabName === 'net') this._renderNet();
    if (tabName === 'gift') this._renderGiftTab();
    if (tabName === 'settings') { this.applySettingsToForm(); this._updateFullscreenLabel(); }
  }

  // ================================================================ network tab
  _bindNet() {
    const root = this.el.netRoot;
    if (root) {
      root.addEventListener('click', (ev) => {
        const btn = ev.target instanceof Element ? ev.target.closest('[data-net]') : null;
        if (!btn || btn.disabled) return;
        void this._onNetClick(btn);
      });
      root.addEventListener('input', (ev) => {
        const t = ev.target;
        if (t instanceof HTMLInputElement && t.id === 'net-room-input') { this._netDraft.room = t.value; return; }
        if (!(t instanceof HTMLTextAreaElement)) return;
        if (t.id === 'net-answer-input') this._netDraft.answer = t.value;
        else if (t.id === 'net-invite-input') this._netDraft.invite = t.value;
      });
      root.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter') return;
        const t = ev.target;
        if (!(t instanceof HTMLInputElement) || t.id !== 'net-room-input') return;
        ev.preventDefault();
        const btn = root.querySelector('[data-net="joinWebrtc"]');
        if (btn && !btn.disabled) void this._onNetClick(btn);
      });
      root.addEventListener('focusin', (ev) => {
        if (ev.target instanceof HTMLTextAreaElement && ev.target.readOnly) ev.target.select();
      });
    }
    const nameInput = this.el.netName;
    if (nameInput) {
      nameInput.value = loadPlayerName();
      nameInput.addEventListener('change', () => {
        const name = sanitizeName(nameInput.value);
        nameInput.value = name;
        savePlayerName(name);
        this.callbacks.onNetworkAction?.('nameChanged', name);
      });
      nameInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); nameInput.blur(); }
      });
    }
  }

  async _copyNetText(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
    } catch { /* clipboard permission or insecure context */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }

  async _autoCopyCode(text, okMsg) {
    const ok = await this._copyNetText(text);
    this.callbacks.onNetworkToast?.(
      ok ? okMsg : 'Код готов. Нажми «Скопировать», чтобы скопировать вручную.',
      ok ? 'good' : 'info',
    );
  }

  async _onNetClick(btn) {
    const action = btn.dataset.net;
    const cb = this.callbacks.onNetworkAction;
    if (!cb) return;
    if (action === 'copy') {
      const target = $(btn.dataset.copyTarget || '');
      const text = target
        ? String((target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) ? target.value : target.textContent || '')
        : '';
      const ok = await this._copyNetText(text);
      this.callbacks.onNetworkToast?.(
        ok ? 'Код скопирован в буфер обмена.' : 'Не удалось скопировать автоматически — текст выделен, нажми Ctrl+C.',
        ok ? 'good' : 'info',
      );
      if (!ok && target instanceof HTMLTextAreaElement) { target.focus(); target.select(); }
      return;
    }
    if (action === 'joinWebrtc') {
      const input = $('net-room-input');
      const code = String(input?.value || this._netDraft.room || '').trim();
      if (!code) {
        this.callbacks.onNetworkToast?.('Введи код комнаты, который прислал хост.', 'bad');
        input?.focus();
        return;
      }
      const ok = await cb('joinWebrtc', code);
      if (ok) this._netDraft.room = '';
      this._renderNet();
      return;
    }
    if (action === 'acceptAnswer') {
      const input = $('net-answer-input');
      const code = String(input?.value || '').trim();
      if (!code) {
        this.callbacks.onNetworkToast?.('Вставь код-ответ от друга.', 'bad');
        input?.focus();
        return;
      }
      const ok = await cb('acceptAnswer', code);
      if (ok) {
        this._netDraft.answer = '';
        this._renderNet();
      }
      return;
    }
    if (action === 'createAnswer') {
      const input = $('net-invite-input');
      const code = String(input?.value || '').trim();
      if (!code) {
        this.callbacks.onNetworkToast?.('Вставь код-приглашение от хоста.', 'bad');
        input?.focus();
        return;
      }
      const ok = await cb('createAnswer', code);
      if (ok) {
        this._netDraft.invite = '';
        this._renderNet();
      }
      return;
    }
    await cb(action);
  }

  setNetworkState(state) {
    const prev = this._netState;
    const rawGifts = state && state.gifts && typeof state.gifts === 'object' ? state.gifts : null;
    const nextGifts = {
      incoming: rawGifts && Array.isArray(rawGifts.incoming) ? rawGifts.incoming : [],
      outgoing: rawGifts && Array.isArray(rawGifts.outgoing) ? rawGifts.outgoing : [],
    };
    const next = state
      ? {
        ...NET_OFFLINE, ...state,
        players: Array.isArray(state.players) ? state.players : [],
        gifts: nextGifts,
      }
      : { ...NET_OFFLINE, players: [], gifts: { incoming: [], outgoing: [] } };
    this._netState = next;
    if (prev) {
      if (next.inviteCode && next.inviteCode !== prev.inviteCode) {
        this._netDraft.answer = '';
        const msg = next.webrtcMode === 'auto'
          ? 'Код комнаты скопирован. Отправь его другу.'
          : 'Код-приглашение скопирован. Отправь его другу.';
        void this._autoCopyCode(next.inviteCode, msg);
      }
      if (next.answerCode && next.answerCode !== prev.answerCode) {
        this._netDraft.invite = '';
        void this._autoCopyCode(next.answerCode, 'Код-ответ скопирован. Отправь его хосту.');
      }
    }
    if (next.role === 'offline') {
      this._netDraft.answer = '';
      this._netDraft.invite = '';
    }
    if (this.el.netBadge) {
      if (next.role !== 'offline') {
        this.el.netBadge.textContent = String(Math.max(1, next.totalPlayers || next.players.length || 1));
        this.el.netBadge.classList.remove('hidden');
      } else {
        this.el.netBadge.classList.add('hidden');
      }
    }
    this._renderNet();
    this._updateGiftBadge(next);
    if (this._tab === 'gift') this._renderGiftTab();
    this._syncGiftModal(next);
  }

  _renderNet() {
    const root = this.el.netRoot;
    if (!root) return;
    const ui = this._netState || NET_OFFLINE;
    root.replaceChildren();
    if (ui.error) root.append(h('div', { class: 'net-error', role: 'alert' }, `⚠ ${ui.error}`));
    if (ui.role === 'offline') root.append(this._renderNetOffline(ui));
    else if (ui.role === 'host') root.append(this._renderNetHost(ui));
    else root.append(this._renderNetGuest(ui));
  }

  _renderNetLook(ui) {
    const self = (ui.players || []).find((p) => p.self);
    if (!self) return null;
    if (self.role === 'host') {
      return h('div', { class: 'net-look' },
        h('span', { class: 'net-look__swatch is-host' }, '♛'),
        h('span', { class: 'net-look__text' }, 'Ты хост — белая рубашка, без кофты'),
      );
    }
    const hoodie = self.hoodie ? HOODIES[self.hoodie] : null;
    const swatch = h('span', { class: 'net-look__swatch' });
    swatch.style.background = hoodie ? hoodie.hex : '#8d97a7';
    const num = self.guestNumber ? `гость ${self.guestNumber}` : 'гость';
    return h('div', { class: 'net-look' },
      swatch,
      h('span', { class: 'net-look__text' }, hoodie ? `Твоя кофта: ${hoodie.label} · ${num}` : `Твой цвет: ${num}`),
    );
  }

  _renderNetOffline(ui) {
    const busy = Boolean(ui.busy);
    const roomInput = h('input', {
      id: 'net-room-input', class: 'net-room-input', type: 'text', maxlength: 12,
      placeholder: 'ABCD-EFGH', autocomplete: 'off', spellcheck: 'false',
      value: this._netDraft.room, 'aria-label': 'Код комнаты',
    });
    const cardCode = h('div', { class: 'net-card net-card--main' },
      h('div', { class: 'net-card__tag net-card__tag--easy' }, 'Рекомендуется · WebRTC напрямую'),
      h('h3', {}, 'По одному коду — другой браузер, телефон или город'),
      h('p', {}, 'Хост создаёт комнату и получает короткий код. Гость вводит этот код и сразу подключается — ответные коды не нужны. Подходит для разных браузеров, устройств в одной Wi-Fi и разных сетей через интернет.'),
      h('div', { class: 'net-join-row' },
        roomInput,
        h('button', { class: 'btn btn--primary', type: 'button', 'data-net': 'joinWebrtc', disabled: busy }, busy ? 'Подключаемся…' : 'Подключиться'),
      ),
      h('div', { class: 'net-row' },
        h('button', { class: 'btn btn--small btn--primary', type: 'button', 'data-net': 'hostWebrtc', disabled: busy }, busy ? 'Создаём комнату…' : 'Создать комнату (я хост)'),
      ),
      h('div', { class: 'net-hint' }, 'Хост — белая рубашка без кофты. Гости получают кофты по очереди: 1-й — красную, 2-й — зелёную, 3-й — синюю и так далее — 16 цветов, как в Minecraft.'),
    );
    const cardTabs = h('div', { class: 'net-card' },
      h('div', { class: 'net-card__tag' }, 'Без интернета и кодов'),
      h('h3', {}, 'В двух вкладках этого браузера'),
      h('p', {}, 'Открой игру ещё в одной вкладке или окне этого же браузера. Комната найдётся сама, коды не нужны.'),
      h('div', { class: 'net-card__actions' },
        h('button', { class: 'btn', type: 'button', 'data-net': 'hostBroadcast', disabled: busy }, 'Создать игру'),
        h('button', { class: 'btn', type: 'button', 'data-net': 'joinBroadcast', disabled: busy }, 'Найти игру'),
      ),
      h('div', { class: 'net-hint' }, busy ? 'Ищем или создаём комнату…' : 'Работает только внутри одного браузера на этом компьютере.'),
    );
    const manual = h('details', { class: 'net-manual' },
      h('summary', {}, 'Ручной режим по двум кодам (запасной)'),
      h('div', { class: 'net-hint' }, 'Если автоматическое подключение по коду не сработало (например, публичные серверы сигнализации заблокированы), хост и гость могут обменяться двумя кодами вручную: приглашение → ответ.'),
      h('div', { class: 'net-card__actions' },
        h('button', { class: 'btn btn--small', type: 'button', 'data-net': 'hostWebrtcManual', disabled: busy }, 'Создать комнату вручную'),
        h('button', { class: 'btn btn--small', type: 'button', 'data-net': 'joinWebrtcManual', disabled: busy }, 'Присоединиться вручную'),
      ),
    );
    return h('div', { class: 'net-methods' }, cardCode, h('div', { class: 'net-side' }, cardTabs, manual));
  }

  _renderNetPlayers(ui) {
    const list = h('div', { class: 'net-players' });
    if (!ui.players.length) {
      list.append(h('div', { class: 'net-player net-player--empty' }, 'Пока никого…'));
      return list;
    }
    for (const p of ui.players) {
      const isSelf = Boolean(p.self);
      const pending = p.joined === false;
      const hoodie = p.role === 'guest' && p.hoodie ? HOODIES[p.hoodie] : null;
      const swatch = h('span', { class: 'net-player__swatch', title: hoodie ? hoodie.label : '' });
      if (hoodie) swatch.style.background = hoodie.hex;
      else swatch.classList.add('is-empty');
      let roleText;
      if (p.role === 'host') roleText = 'хост · без кофты';
      else if (pending) roleText = 'гость · подключается…';
      else roleText = `гость ${p.guestNumber || ''}${hoodie ? ` · ${hoodie.label} кофта` : ''}`;
      list.append(h('div', { class: `net-player${isSelf ? ' is-self' : ''}${pending ? ' is-pending' : ''}` },
        h('span', { class: 'net-player__icon' }, p.role === 'host' ? '♛' : '👤'),
        swatch,
        h('span', { class: 'net-player__name' }, p.name || 'Игрок'),
        h('span', { class: 'net-player__role' }, `${roleText}${isSelf ? ' · ты' : ''}`),
      ));
    }
    return list;
  }

  _renderNetHost(ui) {
    const busy = Boolean(ui.busy);
    const connected = ui.players.filter((p) => p.joined !== false).length;
    const auto = ui.webrtcMode === 'auto';
    const wrap = h('div', { class: 'net-room' });
    const modeLine = ui.transportKind === 'broadcast'
      ? 'Способ: вкладки этого браузера'
      : auto ? 'WebRTC напрямую · один код комнаты · без своих серверов' : 'WebRTC по коду · обмен двумя кодами';
    wrap.append(h('div', { class: 'net-status' },
      h('span', { class: 'net-status__dot is-live' }),
      h('div', { class: 'net-status__text' },
        h('b', {}, connected > 1 ? `Комната открыта · игроков: ${connected}` : 'Комната открыта · ждём игроков'),
        h('small', {}, `${modeLine} · ты хост`),
      ),
    ));
    const look = this._renderNetLook(ui);
    if (look) wrap.append(look);
    if (ui.transportKind === 'webrtc' && auto) {
      const block = h('div', { class: 'net-code-block' });
      if (ui.inviteCode) {
        block.append(
          h('div', { class: 'net-label' }, 'Код комнаты для друзей'),
          h('div', { id: 'net-room-code-out', class: 'net-room-code' }, ui.inviteCode),
          h('div', { class: 'net-row' },
            h('button', { class: 'btn btn--small btn--primary', type: 'button', 'data-net': 'copy', 'data-copy-target': 'net-room-code-out' }, 'Скопировать код'),
          ),
          h('div', { class: 'net-hint' }, 'Отправь этот код другу. Он откроет игру → «Сеть» → введёт код → «Подключиться» и сразу окажется в комнате. Один код работает для всех гостей (до 8 игроков).'),
          h('div', { class: 'net-hint' }, 'Первые секунды после ввода кода идёт обмен данными через публичный MQTT-брокер (только служебные данные соединения), затем игра идёт напрямую P2P через WebRTC.'),
        );
      } else {
        block.append(
          h('div', { class: 'net-hint' }, busy ? 'Создаём комнату и готовим код…' : 'Код комнаты появится через пару секунд…'),
        );
      }
      wrap.append(h('div', { class: 'net-card net-card--flat' }, h('h3', {}, 'Подключение по коду'), block));
    } else if (ui.transportKind === 'webrtc') {
      const inv = h('div', { class: 'net-code-block' });
      if (ui.inviteCode) {
        inv.append(
          h('label', { class: 'net-label', for: 'net-invite-out' }, 'Код-приглашение для друга'),
          h('textarea', { id: 'net-invite-out', class: 'net-code', readOnly: true, rows: 3, value: ui.inviteCode }),
          h('div', { class: 'net-row' },
            h('button', { class: 'btn btn--small btn--primary', type: 'button', 'data-net': 'copy', 'data-copy-target': 'net-invite-out' }, 'Скопировать код'),
            h('button', { class: 'btn btn--small', type: 'button', 'data-net': 'createInvite', disabled: busy }, busy ? 'Создаём код…' : 'Создать новый код'),
          ),
          h('div', { class: 'net-hint' }, 'Отправь этот код другу. Он откроет «Сеть» → «Ручной режим по двум кодам» → «Присоединиться вручную», вставит код, нажмёт «Создать код-ответ» и пришлёт тебе ответный код.'),
        );
      } else {
        inv.append(
          h('div', { class: 'net-row' },
            h('button', { class: 'btn btn--small btn--primary', type: 'button', 'data-net': 'createInvite', disabled: busy },
              busy ? 'Создаём код…' : (connected > 1 ? 'Создать код-приглашение ещё одному игроку' : 'Создать код-приглашение')),
          ),
          h('div', { class: 'net-hint' }, 'Один код-приглашение — один друг. Можно подключать несколько игроков по очереди.'),
        );
      }
      inv.append(
        h('label', { class: 'net-label', for: 'net-answer-input' }, 'Код-ответ от друга'),
        h('textarea', { id: 'net-answer-input', class: 'net-code', rows: 2, placeholder: 'Вставь сюда код-ответ, который прислал друг…', value: this._netDraft.answer }),
        h('div', { class: 'net-row' },
          h('button', { class: 'btn btn--small btn--primary', type: 'button', 'data-net': 'acceptAnswer', disabled: busy }, busy ? 'Подключаем…' : 'Подключить друга'),
        ),
      );
      wrap.append(h('div', { class: 'net-card net-card--flat' }, h('h3', {}, 'Подключение по коду'), inv));
    } else {
      wrap.append(h('div', { class: 'net-hint net-hint--box' },
        'Открой игру во второй вкладке или окне этого браузера, зайди в паузу → «Сеть» → «Найти игру». Ничего копировать не нужно.'));
    }
    wrap.append(
      h('div', { class: 'net-section' },
        h('div', { class: 'net-label' }, `Игроки в комнате (${ui.players.length})`),
        this._renderNetPlayers(ui),
      ),
      h('div', { class: 'net-note' },
        'У каждого игрока свои коробки, свой 0 IQ MONSTER и своя логика бега и препятствий на Лестнице — всё считается локально и не тормозит от медленного интернета или чужой паузы. По сети передаются только аватары и подарки (вкладка «Подарки»).'),
      h('div', { class: 'net-row net-row--end' },
        h('button', { class: 'btn btn--small btn--ghost-danger', type: 'button', 'data-net': 'leave' }, 'Закрыть комнату'),
      ),
    );
    return wrap;
  }

  _renderNetGuest(ui) {
    const busy = Boolean(ui.busy);
    const transport = ui.transportKind === 'broadcast' ? 'вкладки этого браузера' : 'WebRTC по коду';
    const wrap = h('div', { class: 'net-room' });
    if (ui.phase === 'guest-input') {
      wrap.append(h('div', { class: 'net-card net-card--flat' },
        h('h3', {}, 'Присоединиться вручную'),
        h('div', { class: 'net-hint' }, 'Шаг 1. Вставь код-приглашение, который прислал хост. Шаг 2. Скопируй появившийся код-ответ и отправь его хосту.'),
        h('label', { class: 'net-label', for: 'net-invite-input' }, 'Код-приглашение от хоста'),
        h('textarea', { id: 'net-invite-input', class: 'net-code', rows: 3, placeholder: 'Вставь сюда код-приглашение…', value: this._netDraft.invite }),
        h('div', { class: 'net-row' },
          h('button', { class: 'btn btn--small btn--primary', type: 'button', 'data-net': 'createAnswer', disabled: busy }, busy ? 'Готовим код-ответ…' : 'Создать код-ответ'),
          h('button', { class: 'btn btn--small', type: 'button', 'data-net': 'leave' }, 'Отмена'),
        ),
      ));
      return wrap;
    }
    if (ui.phase === 'guest-waiting') {
      wrap.append(h('div', { class: 'net-status' },
        h('span', { class: 'net-status__dot is-wait' }),
        h('div', { class: 'net-status__text' },
          h('b', {}, 'Код-ответ готов — отправь его хосту'),
          h('small', {}, `Способ: ${transport} · ждём, пока хост вставит код-ответ`),
        ),
      ));
      wrap.append(h('div', { class: 'net-card net-card--flat' },
        h('label', { class: 'net-label', for: 'net-answer-out' }, 'Код-ответ для хоста'),
        h('textarea', { id: 'net-answer-out', class: 'net-code', readOnly: true, rows: 3, value: ui.answerCode }),
        h('div', { class: 'net-row' },
          h('button', { class: 'btn btn--small btn--primary', type: 'button', 'data-net': 'copy', 'data-copy-target': 'net-answer-out' }, 'Скопировать код-ответ'),
          h('button', { class: 'btn btn--small btn--ghost-danger', type: 'button', 'data-net': 'leave' }, 'Отменить'),
        ),
        h('div', { class: 'net-hint' }, 'Хост вставит этот код у себя в комнате и нажмёт «Подключить друга». После этого ты окажешься в игре.'),
      ));
      return wrap;
    }
    if (ui.phase === 'connecting') {
      const codeLine = ui.webrtcMode === 'auto' && ui.roomCode
        ? `Код комнаты: ${ui.roomCode} · ищем хоста и соединяемся…`
        : `Способ: ${transport}`;
      wrap.append(h('div', { class: 'net-status' },
        h('span', { class: 'net-status__dot is-wait' }),
        h('div', { class: 'net-status__text' },
          h('b', {}, 'Подключаемся к комнате…'),
          h('small', {}, codeLine),
        ),
      ));
      wrap.append(h('div', { class: 'net-hint net-hint--box' },
        'Обычно подключение занимает 2–5 секунд. Если дольше 30 секунд — проверь код комнаты, что хост в игре и что интернет работает.'));
      wrap.append(h('div', { class: 'net-row' },
        h('button', { class: 'btn btn--small btn--ghost-danger', type: 'button', 'data-net': 'leave' }, 'Отменить'),
      ));
      return wrap;
    }
    const host = (ui.players || []).find((p) => p.role === 'host');
    wrap.append(h('div', { class: 'net-status' },
      h('span', { class: 'net-status__dot is-live' }),
      h('div', { class: 'net-status__text' },
        h('b', {}, `Ты в сетевой игре · игроков: ${ui.players.length}`),
        h('small', {}, `${ui.transportKind === 'broadcast' ? 'Способ: вкладки этого браузера' : 'Способ: WebRTC по коду'} · хост: ${host?.name || '—'}`),
      ),
    ));
    const look = this._renderNetLook(ui);
    if (look) wrap.append(look);
    wrap.append(
      h('div', { class: 'net-section' },
        h('div', { class: 'net-label' }, `Игроки в комнате (${ui.players.length})`),
        this._renderNetPlayers(ui),
      ),
      h('div', { class: 'net-note' },
        'Твои коробки, 0 IQ MONSTER, погони и Лестница считаются локально в твоём браузере — сеть их не тормозит. По сети видны аватары игроков и работают подарки (вкладка «Подарки»). Личные монеты, инвентарь, прокачки, эдиты и смена в Зоне входа сохраняются только у тебя.'),
      h('div', { class: 'net-row net-row--end' },
        h('button', { class: 'btn btn--small btn--ghost-danger', type: 'button', 'data-net': 'leave' }, 'Покинуть игру'),
      ),
    );
    return wrap;
  }

  // ================================================================ gifts tab
  isGiftModalOpen() {
    return Boolean(this.el.giftModal && !this.el.giftModal.classList.contains('hidden'));
  }

  _bindGift() {
    const root = this.el.giftRoot;
    if (root) {
      root.addEventListener('click', (ev) => {
        const btn = ev.target instanceof Element ? ev.target.closest('[data-gift]') : null;
        if (!btn || btn.disabled) return;
        void this._onGiftClick(btn);
      });
      root.addEventListener('change', (ev) => {
        const t = ev.target;
        if (!(t instanceof HTMLSelectElement)) return;
        if (t.id === 'gift-to') { this._giftDraft.toId = t.value; this._updateGiftSendState(); }
        else if (t.id === 'gift-box') { this._giftDraft.boxUid = t.value; this._updateGiftSendState(); }
      });
      root.addEventListener('input', (ev) => {
        const t = ev.target;
        if (t instanceof HTMLInputElement && t.id === 'gift-amount') {
          this._giftDraft.amount = t.value;
          this._updateGiftSendState();
        }
      });
    }
    const modal = this.el.giftModalWindow;
    if (modal) {
      modal.addEventListener('click', (ev) => {
        const btn = ev.target instanceof Element ? ev.target.closest('[data-gift]') : null;
        if (!btn || btn.disabled) return;
        void this._onGiftClick(btn);
      });
    }
  }

  _giftDescription(offer) {
    if (!offer) return 'подарок';
    if (offer.kind === 'money') return `${formatMoney(offer.amount)} ₽`;
    const tier = Math.max(0, Math.min(RARITIES.length - 1, Math.round(Number(offer.item?.tier) || 0)));
    const r = RARITIES[tier];
    return `коробка «${r.name}» (${formatMoney(r.price)} ₽)${offer.item?.upgraded ? ' · улучшенная' : ''}`;
  }

  _updateGiftBadge(ui) {
    if (!this.el.giftBadge) return;
    const incoming = ui?.gifts?.incoming || [];
    const n = incoming.filter((g) => g.status === 'pending').length;
    if (n > 0) {
      this.el.giftBadge.textContent = String(n);
      this.el.giftBadge.classList.remove('hidden');
    } else {
      this.el.giftBadge.textContent = '0';
      this.el.giftBadge.classList.add('hidden');
    }
  }

  _renderGiftModalContent(offer) {
    const win = this.el.giftModalWindow;
    if (!win) return;
    win.replaceChildren(
      h('div', { class: 'gift-modal__icon' }, offer.kind === 'money' ? '💰' : '📦'),
      h('div', { class: 'eyebrow' }, 'ВХОДЯЩИЙ ПОДАРОК'),
      h('h2', { id: 'gift-modal-title' }, `${offer.fromName} дарит тебе подарок`),
      h('div', { class: 'gift-modal__gift' }, this._giftDescription(offer)),
      h('p', { class: 'gift-modal__hint' }, 'Подтверди подарок или отклони его. Если откажешься, всё вернётся отправителю.'),
      h('div', { class: 'gift-modal__actions' },
        h('button', { class: 'btn btn--primary', type: 'button', 'data-gift': 'accept', 'data-gid': offer.gid }, 'Принять'),
        h('button', { class: 'btn', type: 'button', 'data-gift': 'decline', 'data-gid': offer.gid }, 'Отклонить'),
      ),
    );
  }

  _hideGiftModal() {
    if (!this.isGiftModalOpen()) return;
    this.el.giftModal.classList.add('hidden');
    this.el.giftModalWindow?.replaceChildren();
    this.callbacks.onGiftModalChange?.(false);
  }

  _syncGiftModal(ui) {
    const incoming = ui?.gifts?.incoming || [];
    if (this._giftModalGid) {
      const current = incoming.find((g) => g.gid === this._giftModalGid);
      if (current && current.status === 'pending') return;
    }
    const next = incoming.find((g) => g.status === 'pending');
    if (!next) {
      this._giftModalGid = null;
      this._hideGiftModal();
      return;
    }
    // Swap the modal content directly when another offer is already waiting:
    // no close/open callback pair in between (keeps the cursor unlocked and
    // the game paused continuously).
    const wasOpen = this.isGiftModalOpen();
    this._giftModalGid = next.gid;
    this._renderGiftModalContent(next);
    this.el.giftModal.classList.remove('hidden');
    if (!wasOpen) this.callbacks.onGiftModalChange?.(true);
  }

  async _onGiftClick(btn) {
    const action = btn.dataset.gift;
    const cb = this.callbacks.onGiftAction;
    if (!cb) return;
    if (action === 'type') {
      this._giftDraft.kind = btn.dataset.kind === 'money' ? 'money' : 'box';
      this._renderGiftTab();
      return;
    }
    if (action === 'send') {
      const toId = this._giftDraft.toId || $('gift-to')?.value || '';
      if (!toId) {
        this.callbacks.onNetworkToast?.('Выбери получателя подарка.', 'bad');
        return;
      }
      if (this._giftDraft.kind === 'money') {
        const amount = String($('gift-amount')?.value ?? this._giftDraft.amount ?? '').trim();
        const ok = await cb('send', { toId, kind: 'money', amount });
        if (ok) this._giftDraft.amount = '';
      } else {
        const uid = this._giftDraft.boxUid || $('gift-box')?.value || '';
        if (!uid) {
          this.callbacks.onNetworkToast?.('Выбери коробку для подарка.', 'bad');
          return;
        }
        const ok = await cb('send', { toId, kind: 'box', uid });
        if (ok) this._giftDraft.boxUid = '';
      }
      this._renderGiftTab();
      return;
    }
    if (action === 'accept' || action === 'decline' || action === 'cancel') {
      const gid = btn.dataset.gid || '';
      if (!gid) return;
      const ok = await cb(action, gid);
      if (ok && (action === 'accept' || action === 'decline')) {
        this._syncGiftModal(this._netState || NET_OFFLINE);
      }
      this._renderGiftTab();
    }
  }

  _updateGiftSendState() {
    const btn = document.getElementById('gift-send-btn');
    if (!btn) return;
    const ui = this._netState || NET_OFFLINE;
    const players = (ui.players || []).filter((p) => !p.self && p.joined !== false);
    const inv = this.state.inventory || [];
    const hasTo = players.some((p) => p.id === this._giftDraft.toId);
    const hasBox = inv.some((it) => it && it.uid === this._giftDraft.boxUid);
    const can = ui.role !== 'offline' && hasTo && (this._giftDraft.kind === 'money' || hasBox);
    btn.disabled = !can;
  }

  _renderGiftTab() {
    const root = this.el.giftRoot;
    if (!root) return;
    const ui = this._netState || NET_OFFLINE;
    const gifts = ui.gifts || { incoming: [], outgoing: [] };
    const incoming = Array.isArray(gifts.incoming) ? gifts.incoming : [];
    const outgoing = Array.isArray(gifts.outgoing) ? gifts.outgoing : [];
    root.replaceChildren();
    if (ui.role === 'offline') {
      root.append(h('div', { class: 'gift-empty' },
        h('b', {}, 'Ты пока не в сетевой игре.'),
        h('span', {}, 'Открой вкладку «Сеть», создай комнату или подключись по коду — после этого здесь можно будет дарить коробки и монеты.'),
      ));
    }
    const wrap = h('div', { class: 'gift-layout' });
    if (ui.role !== 'offline') {
      const players = (ui.players || []).filter((p) => !p.self && p.joined !== false);
      if (!players.some((p) => p.id === this._giftDraft.toId)) this._giftDraft.toId = players[0]?.id || '';
      const inv = this.state.inventory || [];
      if (!inv.some((it) => it && it.uid === this._giftDraft.boxUid)) this._giftDraft.boxUid = inv[0]?.uid || '';
      if (this._giftDraft.kind !== 'money') this._giftDraft.kind = 'box';

      const form = h('div', { class: 'gift-card' }, h('h3', {}, '🎁 Подарить'));
      if (!players.length) {
        form.append(h('div', { class: 'net-hint' }, 'В комнате пока никого нет — пригласи друга по коду во вкладке «Сеть».'));
      } else {
        const toSelect = h('select', { id: 'gift-to', class: 'gift-select' });
        for (const p of players) {
          const label = p.role === 'host'
            ? `${p.name || 'Игрок'} · хост`
            : `${p.name || 'Игрок'} · гость ${p.guestNumber || ''}`;
          const opt = h('option', { value: p.id }, label.trim());
          if (p.id === this._giftDraft.toId) opt.selected = true;
          toSelect.append(opt);
        }
        form.append(h('label', { class: 'net-label', for: 'gift-to' }, 'Кому подарить'), toSelect);
        form.append(h('div', { class: 'gift-type-row' },
          h('button', { type: 'button', class: `gift-type${this._giftDraft.kind === 'box' ? ' is-active' : ''}`, 'data-gift': 'type', 'data-kind': 'box' }, '📦 Коробка'),
          h('button', { type: 'button', class: `gift-type${this._giftDraft.kind === 'money' ? ' is-active' : ''}`, 'data-gift': 'type', 'data-kind': 'money' }, '💰 Деньги'),
        ));
        if (this._giftDraft.kind === 'box') {
          if (inv.length) {
            const boxSelect = h('select', { id: 'gift-box', class: 'gift-select' });
            for (const it of inv) {
              const tier = Math.max(0, Math.min(RARITIES.length - 1, Math.round(Number(it.tier) || 0)));
              const r = RARITIES[tier];
              const opt = h('option', { value: it.uid }, `${r.name} · ${formatMoney(r.price)} ₽${it.upgraded ? ' · улучш.' : ''}`);
              if (it.uid === this._giftDraft.boxUid) opt.selected = true;
              boxSelect.append(opt);
            }
            form.append(h('label', { class: 'net-label', for: 'gift-box' }, 'Коробка из инвентаря'), boxSelect);
          } else {
            form.append(h('div', { class: 'net-hint net-hint--box' }, 'В инвентаре нет коробок — принеси коробку с Поля или выбери «Деньги».'));
          }
        } else {
          form.append(
            h('label', { class: 'net-label', for: 'gift-amount' }, 'Сумма подарка, ₽'),
            h('input', {
              id: 'gift-amount', class: 'gift-amount-input', type: 'number',
              min: '1', step: '1', max: String(Math.max(1, Math.floor(this.state.coins))),
              placeholder: 'например, 100', value: this._giftDraft.amount,
            }),
            h('div', { class: 'net-hint' }, `У тебя ${formatMoney(this.state.coins)} ₽.`),
          );
        }
        const can = this._giftDraft.kind === 'money' || inv.length > 0;
        form.append(h('div', { class: 'net-row' },
          h('button', { id: 'gift-send-btn', class: 'btn btn--primary', type: 'button', 'data-gift': 'send', disabled: !can }, 'Отправить подарок'),
        ));
        form.append(h('div', { class: 'net-hint' }, 'Получатель должен подтвердить или отклонить подарок. До ответа коробка или монеты удерживаются; при отказе, отмене или истечении 60 секунд всё вернётся.'));
      }
      wrap.append(form);

      const lists = h('div', { class: 'gift-lists' });
      if (incoming.length) {
        const sec = h('div', { class: 'gift-section' }, h('div', { class: 'net-label' }, `Входящие подарки (${incoming.length})`));
        for (const g of incoming) {
          const actions = h('div', { class: 'gift-item__actions' });
          if (g.status === 'pending') {
            actions.append(
              h('button', { class: 'btn btn--small btn--primary', type: 'button', 'data-gift': 'accept', 'data-gid': g.gid }, 'Принять'),
              h('button', { class: 'btn btn--small', type: 'button', 'data-gift': 'decline', 'data-gid': g.gid }, 'Отклонить'),
            );
          } else {
            actions.append(h('span', { class: 'gift-item__status' }, 'Ожидаем подтверждение отправителя…'));
          }
          sec.append(h('div', { class: 'gift-item' },
            h('div', { class: 'gift-item__icon' }, g.kind === 'money' ? '💰' : '📦'),
            h('div', { class: 'gift-item__body' },
              h('b', {}, `${g.fromName} → тебе`),
              h('small', {}, this._giftDescription(g)),
            ),
            actions,
          ));
        }
        lists.append(sec);
      }
      if (outgoing.length) {
        const sec = h('div', { class: 'gift-section' }, h('div', { class: 'net-label' }, `Отправленные подарки (${outgoing.length})`));
        for (const g of outgoing) {
          sec.append(h('div', { class: 'gift-item' },
            h('div', { class: 'gift-item__icon' }, g.kind === 'money' ? '💰' : '📦'),
            h('div', { class: 'gift-item__body' },
              h('b', {}, `Ты → ${g.toName}`),
              h('small', {}, `${this._giftDescription(g)} · ждём подтверждения`),
            ),
            h('div', { class: 'gift-item__actions' },
              h('button', { class: 'btn btn--small btn--ghost-danger', type: 'button', 'data-gift': 'cancel', 'data-gid': g.gid }, 'Отменить'),
            ),
          ));
        }
        lists.append(sec);
      }
      if (!incoming.length && !outgoing.length) {
        lists.append(h('div', { class: 'net-hint' }, 'Активных подарков пока нет. Входящие появятся здесь и всплывающим окном, когда кто-то тебе что-то подарит.'));
      }
      wrap.append(lists);
    }
    root.append(wrap);
    this._updateGiftSendState();
  }

  refreshSummary() {
    const s = this.state.data;
    const sum = this.state.getSummary();
    const items = [
      ['Монеты', `${formatMoney(sum.coins)} ₽`],
      ['Коробок в инвентаре', `${sum.boxes} / 10`],
      ['Продано коробок', formatMoney(s.stats.boxesSold || 0)],
      ['Доставлено в Центр', formatMoney(s.stats.boxesDelivered || 0)],
      ['Смена', `№${s.entrance.shiftNumber} · ${s.entrance.processed}/15`],
      ['Верных решений в Зоне входа', formatMoney(sum.correct)],
      ['Ошибок в Зоне входа', formatMoney(sum.wrong)],
      ['Пойман монстром', formatMoney(s.stats.caughtCount || 0)],
      ['Эдитов открыто', `${sum.edits.unlocked} / ${sum.edits.total}`],
    ];
    this.el.summary.innerHTML = items.map(([k, v]) => `<div class="pause-summary__item"><small>${k}</small><b>${v}</b></div>`).join('');
  }

  // ================================================================ edits index
  refreshEdits() {
    const edits = this.assets.edits || [];
    const sum = this.state.getEditsSummary();
    this.el.editsViewed.textContent = String(sum.unlocked);
    this.el.editsTotal.textContent = String(sum.total);
    if (this.el.editsBadge) this.el.editsBadge.textContent = `${sum.unlocked}/${sum.total}`;
    this.el.editsGrid.innerHTML = '';
    const isNew = new Set(this.state.data.newEdits || []);
    for (const edit of edits) {
      const unlocked = this.state.isEditViewed(edit.id);
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.edit = edit.id;
      card.className = 'edit-card ' + (unlocked ? 'is-unlocked' : 'is-locked') + (unlocked && isNew.has(edit.id) ? ' is-new' : '');
      const imgSrc = this.assets.previewUrl(edit.id);
      const dur = edit.duration ? `${Math.round(edit.duration)} сек` : '';
      if (unlocked) {
        card.innerHTML = `
          <div class="edit-card__thumb">
            <img src="${imgSrc}" alt="${escapeHtml(edit.title)}" draggable="false" />
            <div class="edit-card__shade"></div>
            <span class="edit-card__tag">${edit.starter ? 'СТАРТОВЫЙ' : 'ОТКРЫТО'}</span>
            ${isNew.has(edit.id) ? '<span class="edit-card__new">НОВЫЙ</span>' : ''}
            <div class="edit-card__play">▶</div>
            <div class="edit-card__body">
              <div class="edit-card__title">${escapeHtml(edit.title)}</div>
              <div class="edit-card__sub">${escapeHtml(edit.subtitle || '')}${dur ? ` · ${dur}` : ''}</div>
            </div>
          </div>`;
        card.title = `Смотреть эдит «${edit.title}»`;
        card.addEventListener('click', () => this.showVideoModal(edit.id));
      } else {
        card.innerHTML = `
          <div class="edit-card__thumb">
            <img src="${imgSrc}" alt="Закрытый эдит" draggable="false" />
            <div class="edit-card__shade"></div>
            <div class="edit-card__lock">🔒</div>
            <div class="edit-card__body">
              <div class="edit-card__title">???</div>
              <div class="edit-card__sub">Эдит ещё не открыт</div>
            </div>
          </div>`;
        card.title = 'Закрыто. Попадись 0 IQ MONSTER, чтобы открыть эдит.';
        card.addEventListener('click', () => {
          const sub = card.querySelector('.edit-card__sub');
          if (sub) {
            sub.textContent = 'Попадись 0 IQ MONSTER!';
            card.animate?.(
              [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }],
              { duration: 240 },
            );
            setTimeout(() => { if (sub.isConnected) sub.textContent = 'Эдит ещё не открыт'; }, 1800);
          }
          this.audio.play('denied');
        });
      }
      this.el.editsGrid.appendChild(card);
    }
  }

  // ================================================================ video modal
  isVideoModalOpen() { return !this.el.videoModal.classList.contains('hidden'); }
  isVideoEnded() { return this._videoEnded; }

  _setVideoLock(locked) {
    if (this.el.videoClose) this.el.videoClose.disabled = locked;
    if (this.el.videoDone) this.el.videoDone.disabled = locked;
    this.el.videoModal.classList.toggle('is-watching', locked);
  }

  showVideoModal(editId) {
    const edit = (this.assets.edits || []).find((e) => e.id === editId);
    if (!edit || !this.state.isEditViewed(editId)) return false;
    this._currentVideoEdit = edit;
    this._videoEnded = false;
    // Watching an edit from the index is optional viewing: the player may
    // close it or seek/skip at any time (unlike the forced intro / caught edit).
    this._setVideoLock(false);
    this.el.videoTitle.textContent = edit.title;
    this.el.videoEyebrow.textContent = edit.starter ? 'СТАРТОВЫЙ ЭДИТ' : 'ОТКРЫТЫЙ ЭДИТ';
    const dur = edit.duration ? `${Math.round(edit.duration)} сек · ` : '';
    this.el.videoCaption.textContent = `${dur}${edit.subtitle || ''}`.trim();
    this.el.videoModal.classList.remove('hidden');
    const player = this.el.videoPlayer;
    player.src = this.assets.editUrl(editId);
    player.currentTime = 0;
    player.muted = false;
    player.controls = true;
    this.audio.setVideoVolume(player);
    this.audio.play('click');
    const p = player.play();
    if (p && p.catch) {
      p.catch(() => {
        player.muted = true;
        player.play().catch(() => {});
      });
    }
    // Opening marks the edit as seen in the index (removes the NEW badge).
    this.state.markEditSeenInIndex(editId);
    this.refreshEdits();
    return true;
  }

  closeVideoModal(force = true) {
    void force;
    if (!this.isVideoModalOpen()) return false;
    const player = this.el.videoPlayer;
    try { player.pause(); } catch { /* ignore */ }
    player.removeAttribute('src');
    try { player.load(); } catch { /* ignore */ }
    player.controls = false;
    this._currentVideoEdit = null;
    this._videoEnded = false;
    this._setVideoLock(false);
    this.el.videoModal.classList.add('hidden');
    this.refreshEdits();
    return true;
  }

  // ================================================================ caught cutscene
  isCaughtOpen() { return this._caughtActive; }

  _setCaughtLock(locked) {
    if (this.el.caughtContinue) this.el.caughtContinue.disabled = locked;
    if (this.el.caughtIndex) this.el.caughtIndex.disabled = locked;
  }

  /**
   * cutscene: { edit, wasNew, boxLostTier, zoneNumber }
   */
  showCaught({ edit, wasNew = false, boxLost = false, onContinue }) {
    this._caughtActive = true;
    this._caughtEnded = false;
    this._setCaughtLock(true);
    this._caught = { edit, wasNew, boxLost, onContinue };
    this.el.caught.classList.remove('hidden');
    this.el.caughtTitle.textContent = '0 IQ MONSTER поставил эдит';
    const parts = [];
    parts.push(boxLost ? 'Коробка осталась на Поле.' : 'Ты успел(а) сбежать, но монстр догнал тебя у выхода.');
    if (wasNew) parts.push(`В коллекции новый эдит: «${edit.title}»!`);
    else parts.push(`Эдит из твоей коллекции: «${edit.title}».`);
    this.el.caughtSub.textContent = parts.join(' ');
    const video = this.el.caughtVideo;
    video.src = this.assets.editUrl(edit.id);
    video.currentTime = 0;
    video.muted = false;
    video.controls = false;
    video.loop = false;
    this.audio.setVideoVolume(video);
    this.audio.setAmbience('none');
    const p = video.play();
    if (p && p.catch) {
      p.catch(() => {
        video.muted = true;
        const p2 = video.play();
        if (p2 && p2.catch) p2.catch(() => {
          // Muted autoplay also blocked: let the player start the video manually.
          video.controls = true;
          this._caughtEnded = true;
          this._setCaughtLock(false);
        });
      });
    }
    this.callbacks.onCaughtShown?.();
  }

  _finishCaught({ openIndex = false, force = false } = {}) {
    if (!this._caughtActive) return;
    if (!this._caughtEnded && !force) return; // the edit must play to the end
    const video = this.el.caughtVideo;
    try { video.pause(); } catch { /* ignore */ }
    video.removeAttribute('src');
    try { video.load(); } catch { /* ignore */ }
    video.controls = false;
    this.el.caught.classList.add('hidden');
    this._caughtActive = false;
    this._caughtEnded = false;
    this._setCaughtLock(false);
    const cb = this._caught?.onContinue;
    this._caught = null;
    cb?.({ openIndex });
    if (openIndex) this.openPause('edits');
  }

  /** Force close (used on reset/fatal). */
  closeAll() {
    this._giftModalGid = null;
    this._hideGiftModal();
    if (this.isVideoModalOpen()) this.closeVideoModal(true);
    if (this._caughtActive) {
      const video = this.el.caughtVideo;
      try { video.pause(); } catch { /* ignore */ }
      video.removeAttribute('src');
      video.controls = false;
      this.el.caught.classList.add('hidden');
      this._caughtActive = false;
      this._caughtEnded = false;
      this._setCaughtLock(false);
      this._caught = null;
    }
    if (this._paused) {
      this._paused = false;
      this.el.modal.classList.add('hidden');
      this.callbacks.onPauseChange?.(false);
    }
  }

  // ================================================================ help
  _buildHelpRarities() {
    if (!this.el.helpRarities) return;
    this.el.helpRarities.innerHTML = '';
    for (const r of RARITIES) {
      const div = document.createElement('div');
      div.className = 'help-rarity';
      div.style.setProperty('--tier', r.color);
      div.innerHTML = `<i></i><div>${escapeHtml(r.name)}<small>₽${r.price} · ${r.minutes} мин · сила ${r.reqStr}</small></div>`;
      this.el.helpRarities.appendChild(div);
    }
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
