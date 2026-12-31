// In-game multiplayer chat widget (HUD, collapsible; works with mouse + touch).
import { HOODIES } from '../core/rules.js';

const MAX_LINES = 60;

export class MultiplayerChat {
  constructor({ onSend, onFocusChange } = {}) {
    this.onSend = onSend;
    this.onFocusChange = onFocusChange;
    this.root = document.getElementById('mp-chat');
    this.toggle = document.getElementById('mp-chat-toggle');
    this.log = document.getElementById('mp-chat-log');
    this.form = document.getElementById('mp-chat-form');
    this.input = document.getElementById('mp-chat-input');
    this.unreadEl = document.getElementById('mp-chat-unread');
    this._enabled = false;
    this._collapsed = false;
    this._focusReported = false;
    this._unread = 0;
    this._blurTimer = null;
    try {
      if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) this._collapsed = true;
      else if ((Number(navigator.maxTouchPoints) || 0) > 0) this._collapsed = true;
    } catch { /* ignore */ }
    this.root?.classList.toggle('is-collapsed', this._collapsed);
    this._bind();
    this._updateToggle();
    this._showEmpty();
    this.setEnabled(false);
  }

  _bind() {
    this.toggle?.addEventListener('click', () => {
      this._setCollapsed(!this._collapsed);
    });
    this.form?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      this._submit();
    });
    this.input?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.input.blur();
      }
    });
    this.input?.addEventListener('focus', () => {
      if (this._collapsed) this._setCollapsed(false);
      this._resetUnread();
      this._reportFocus(true);
    });
    this.root?.addEventListener('focusout', () => {
      clearTimeout(this._blurTimer);
      this._blurTimer = setTimeout(() => {
        if (!this.root?.contains(document.activeElement)) this._reportFocus(false);
      }, 0);
    });
  }

  _reportFocus(focused) {
    if (this._focusReported === focused) return;
    if (focused && !this._enabled) return;
    this._focusReported = focused;
    try { this.onFocusChange?.(focused); } catch { /* UI must not break */ }
  }

  _setCollapsed(collapsed) {
    this._collapsed = Boolean(collapsed);
    this.root?.classList.toggle('is-collapsed', this._collapsed);
    if (this._collapsed) {
      if (this.input && document.activeElement === this.input) this.input.blur();
    } else {
      this._resetUnread();
    }
    this._updateToggle();
  }

  _updateToggle() {
    if (this.toggle) this.toggle.setAttribute('aria-expanded', this._collapsed ? 'false' : 'true');
    if (this.unreadEl) {
      if (this._unread > 0) {
        this.unreadEl.textContent = String(Math.min(99, this._unread));
        this.unreadEl.classList.remove('hidden');
      } else {
        this.unreadEl.textContent = '0';
        this.unreadEl.classList.add('hidden');
      }
    }
  }

  _resetUnread() {
    if (this._unread === 0) return;
    this._unread = 0;
    this._updateToggle();
  }

  _showEmpty() {
    if (!this.log) return;
    if (this.log.querySelector('.mp-chat__line')) return;
    this.log.replaceChildren();
    const empty = document.createElement('div');
    empty.className = 'mp-chat__empty';
    empty.textContent = 'Чат пуст. Нажми Enter или напиши сообщение.';
    this.log.append(empty);
  }

  _appendLine(msg) {
    if (!this.log || !msg) return;
    this.log.querySelector('.mp-chat__empty')?.remove();
    const row = document.createElement('div');
    row.className = 'mp-chat__line';
    const swatch = document.createElement('span');
    swatch.className = 'mp-chat__swatch';
    const hoodie = msg.role === 'guest' && msg.hoodie && HOODIES[msg.hoodie] ? HOODIES[msg.hoodie] : null;
    if (hoodie) swatch.style.background = hoodie.hex;
    else swatch.classList.add('is-host');
    const name = document.createElement('span');
    name.className = `mp-chat__name${msg.role === 'host' ? ' is-host' : ''}`;
    name.textContent = `${msg.role === 'host' ? '♛ ' : ''}${msg.fromName || 'Игрок'}:`;
    const text = document.createElement('span');
    text.className = 'mp-chat__text';
    text.textContent = String(msg.text || '');
    row.append(swatch, name, text);
    this.log.append(row);
    while (this.log.children.length > MAX_LINES) this.log.firstElementChild?.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }

  _submit() {
    if (!this.input) return;
    if (!this._enabled) return;
    const text = String(this.input.value || '').trim();
    if (!text) return;
    let ok = false;
    try { ok = Boolean(this.onSend?.(text)); } catch { ok = false; }
    if (!ok) return;
    this.input.value = '';
    this._resetUnread();
    this.input.blur();
  }

  setVisible(visible) {
    const v = Boolean(visible);
    if (!this.root) return;
    this.root.classList.toggle('hidden', !v);
    if (!v && this.input && document.activeElement === this.input) this.input.blur();
    if (!v) this._reportFocus(false);
  }

  setEnabled(enabled) {
    const en = Boolean(enabled);
    this._enabled = en;
    this.root?.classList.toggle('is-disabled', !en);
    if (this.input) {
      this.input.disabled = !en;
      this.input.placeholder = en ? 'Сообщение… (Enter)' : 'Подключение…';
    }
    if (!en && this.input && document.activeElement === this.input) this.input.blur();
  }

  canFocus() {
    return Boolean(this.root && !this.root.classList.contains('hidden') && this._enabled);
  }

  openAndFocus() {
    if (!this.canFocus()) return false;
    this._setCollapsed(false);
    this._resetUnread();
    try { this.input?.focus({ preventScroll: true }); } catch { try { this.input?.focus(); } catch { /* ignore */ } }
    return true;
  }

  closeInput() {
    if (this.input && document.activeElement === this.input) this.input.blur();
  }

  clear() {
    this._unread = 0;
    this._updateToggle();
    if (this.log) this.log.replaceChildren();
    this._showEmpty();
  }

  setHistory(list) {
    if (!this.log) return;
    this.log.replaceChildren();
    this._unread = 0;
    this._updateToggle();
    if (Array.isArray(list)) {
      for (const msg of list) this._appendLine(msg);
    }
    this._showEmpty();
    this.log.scrollTop = this.log.scrollHeight;
  }

  addMessage(msg) {
    if (!msg) return;
    this._appendLine(msg);
    if (this._collapsed || !this.root || this.root.classList.contains('hidden')) {
      this._unread += 1;
      this._updateToggle();
    }
  }

  debugState() {
    return {
      enabled: this._enabled, collapsed: this._collapsed, unread: this._unread,
      visible: Boolean(this.root && !this.root.classList.contains('hidden')),
    };
  }
}
