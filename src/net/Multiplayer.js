// Serverless multiplayer controller.
//
// Topology: host-authoritative star. One player hosts a room (their browser
// owns the shared Field: boxes, monsters, chases, respawns), guests connect to
// the host through BroadcastChannel (same browser tabs), through a WebRTC
// DataChannel established with one short room code (auto signaling over public
// MQTT brokers), or with manual copy-paste invite/answer codes as a fallback.
// Multiplayer look: the host wears no hoodie (white shirt); guests get hoodies
// by join order — guest 1 red, guest 2 green, etc. (16 Minecraft-like colors).
//
// Everything personal stays local: coins, inventory, upgrades, edits and the
// Entrance shift are saved in each player's own localStorage. Over the network
// only the shared world (Field snapshot + player positions/names/animations)
// and Field intents/events travel.
//
// Wire protocol (NET_PROTOCOL_VERSION):
//   guest -> host : HELLO, PSTATE, PICKUP_REQ, DROP_REQ, BYE
//   host -> guest : WELCOME, STATE, PICKUP_OK, PICKUP_DENY, CAUGHT_TO,
//                   DELIVERED_TO, CARRY_CLEARED, REJECT, HOST_CLOSING
import { NET_PROTOCOL_VERSION } from './NetworkAdapter.js';
import {
  BroadcastHostTransport, BroadcastGuestTransport,
  WebRtcHostTransport, WebRtcGuestTransport,
  AutoWebRtcHostTransport, AutoWebRtcGuestTransport,
} from './WebRtcTransport.js';
import { HOODIES, getGuestHoodieKey } from '../core/rules.js';
import { normalizeRoomCode } from './MqttSignaling.js';

const TICK_INTERVAL = 1 / 12;
const NAME_KEY = 'korol-lestnits-name-v1';
const MAX_PLAYERS = 8;

const round2 = (v) => Math.round(v * 100) / 100;
const round3 = (v) => Math.round(v * 1000) / 1000;
const clampNum = (v, fallback, min, max) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
};
const clampInt = (v, fallback, min, max) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
};

export function sanitizeName(raw) {
  const s = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  return s || 'Игрок';
}

export function loadPlayerName() {
  try {
    const saved = localStorage.getItem(NAME_KEY);
    if (saved && sanitizeName(saved) !== 'Игрок') return sanitizeName(saved);
  } catch { /* storage blocked */ }
  const generated = sanitizeName(`Игрок-${100 + Math.floor(Math.random() * 900)}`);
  savePlayerName(generated);
  return generated;
}

export function savePlayerName(name) {
  try { localStorage.setItem(NAME_KEY, sanitizeName(name)); } catch { /* ignore */ }
}

function cleanCarry(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 9 ? n : null;
}

function guestPState(profile) {
  const p = profile || {};
  return {
    t: 'PSTATE',
    name: sanitizeName(p.name),
    paused: p.paused ? 1 : 0,
    x: round2(clampNum(p.x, 0, -500, 500)),
    y: round2(clampNum(p.y, 0, -30, 90)),
    z: round2(clampNum(p.z, 0, -500, 500)),
    yaw: round3(clampNum(p.yaw, 0, -200, 200)),
    spd: round2(clampNum(p.spd, 0, 0, 40)),
    gr: p.gr === false || p.gr === 0 ? 0 : 1,
    carry: cleanCarry(p.carry),
    str: clampInt(p.str, 0, 0, 70),
    inv: clampInt(p.inv, 0, 0, 10),
  };
}

function sanitizeGuestPState(msg) {
  return {
    x: clampNum(msg.x, 0, -500, 500),
    y: clampNum(msg.y, 0, -30, 90),
    z: clampNum(msg.z, 0, -500, 500),
    yaw: clampNum(msg.yaw, 0, -200, 200),
    spd: clampNum(msg.spd, 0, 0, 40),
    gr: msg.gr ? 1 : 0,
    paused: msg.paused ? 1 : 0,
    carry: cleanCarry(msg.carry),
    str: clampInt(msg.str, 0, 0, 70),
    inv: clampInt(msg.inv, 0, 0, 10),
  };
}

function normalizePublicPlayer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '');
  if (!id) return null;
  const role = raw.role === 'host' ? 'host' : 'guest';
  const hoodie = role === 'guest' && typeof raw.hoodie === 'string' && HOODIES[raw.hoodie]
    ? raw.hoodie : null;
  return {
    id,
    name: sanitizeName(raw.name),
    role,
    hoodie,
    guestNumber: role === 'guest' ? clampInt(raw.guestNumber, 0, 0, 99) : 0,
    paused: raw.paused ? 1 : 0,
    x: round2(clampNum(raw.x, 0, -500, 500)),
    y: round2(clampNum(raw.y, 0, -30, 90)),
    z: round2(clampNum(raw.z, 0, -500, 500)),
    yaw: round3(clampNum(raw.yaw, 0, -200, 200)),
    spd: round2(clampNum(raw.spd, 0, 0, 40)),
    gr: raw.gr === false || raw.gr === 0 ? 0 : 1,
    carry: cleanCarry(raw.carry),
  };
}

export class MultiplayerController {
  /**
   * @param {object} opts
   * @param {() => object} opts.getProfile  local player: { name, paused, x,y,z,yaw, spd, gr, carry, str, inv }
   * @param {object} opts.handlers
   */
  constructor({ getProfile, handlers = {} }) {
    this.getProfile = getProfile;
    this.handlers = handlers;

    this.role = 'offline';        // 'offline' | 'host' | 'guest'
    this.transportKind = null;    // 'broadcast' | 'webrtc' | null
    this.webrtcMode = null;       // 'auto' (one room code) | 'manual' (two copy-paste codes) | null
    this.phase = 'offline';       // 'offline' | 'hosting' | 'connecting' | 'guest-input' | 'guest-waiting' | 'connected'
    this.transport = null;
    this.selfId = null;
    this.hostId = null;
    this.selfHoodie = null;       // guest: assigned hoodie key; host: null (white shirt)
    this.peers = new Map();       // host: peerId -> { id, name, joined, state, guestNumber, hoodie }
    this.world = null;            // host: built locally; guest: latest STATE/WELCOME { seq, players, field }
    this.worldSeq = 0;
    this.inviteCode = '';
    this.answerCode = '';
    this.roomCode = '';
    this.error = '';
    this.busy = false;
    this._tickAcc = 0;
    this._joinToken = 0;
  }

  get connected() {
    if (this.role === 'host') return true;
    if (this.role === 'guest') return this.phase === 'connected';
    return false;
  }

  // ------------------------------------------------------------ host actions
  async hostBroadcast() {
    if (this.role !== 'offline' || this.busy) return;
    this.busy = true; this.error = '';
    this._emit();
    try {
      const t = new BroadcastHostTransport();
      this._bindHostTransport(t);
      await t.start();
      if (!this.busy || this.role !== 'offline') { t.close(); return; }
      this.transport = t;
      this.transportKind = 'broadcast';
      this.role = 'host';
      this.phase = 'hosting';
      this.hostId = t.hostId;
      this.selfId = t.hostId;
      this.world = null;
      this.busy = false;
      this.handlers.onRoleChange?.('host', 'offline');
      this.handlers.onNotice?.('Комната открыта! Открой игру во второй вкладке этого браузера и нажми «Найти игру».', 'info');
      this._emit();
    } catch (err) {
      this._fail(err?.message || 'Не удалось создать комнату.');
    }
  }

  /** One-code WebRTC host: connects signaling and returns a short room code. */
  async hostWebrtc() {
    if (this.role !== 'offline' || this.busy) return;
    if (typeof RTCPeerConnection === 'undefined') {
      this.error = 'WebRTC не поддерживается этим браузером. Используй способ «В двух вкладках этого браузера».';
      this._emit();
      return;
    }
    this.busy = true; this.error = '';
    this._emit();
    const t = new AutoWebRtcHostTransport();
    this._bindHostTransport(t);
    this.transport = t;
    this.transportKind = 'webrtc';
    this.webrtcMode = 'auto';
    this.role = 'host';
    this.phase = 'hosting';
    this.hostId = t.hostId;
    this.selfId = t.hostId;
    this.selfHoodie = null;
    this.inviteCode = '';
    this.answerCode = '';
    this.world = null;
    this.handlers.onRoleChange?.('host', 'offline');
    try {
      const code = await t.start();
      if (this.role !== 'host' || this.transport !== t) return;
      this.inviteCode = code;
      this.roomCode = code;
      this.busy = false;
      this.handlers.onNotice?.('Комната создана! Отправь код другу — он введёт его и сразу подключится.', 'info');
      this._emit();
    } catch (err) {
      if (this.role === 'host' && this.transport === t) {
        this._fail(err?.message || 'Не удалось создать комнату.');
      }
    }
  }

  /** Legacy manual host flow: invite code -> answer code. */
  async hostWebrtcManual() {
    if (this.role !== 'offline' || this.busy) return;
    if (typeof RTCPeerConnection === 'undefined') {
      this.error = 'WebRTC не поддерживается этим браузером. Используй способ «В двух вкладках этого браузера».';
      this._emit();
      return;
    }
    this.busy = true; this.error = '';
    this._emit();
    try {
      const t = new WebRtcHostTransport();
      this._bindHostTransport(t);
      this.transport = t;
      this.transportKind = 'webrtc';
      this.webrtcMode = 'manual';
      this.role = 'host';
      this.phase = 'hosting';
      this.hostId = t.hostId;
      this.selfId = t.hostId;
      this.selfHoodie = null;
      this.inviteCode = '';
      this.answerCode = '';
      this.world = null;
      this.busy = false;
      this.handlers.onRoleChange?.('host', 'offline');
      this.handlers.onNotice?.('Комната создана. Нажми «Создать код-приглашение» и отправь код другу.', 'info');
      this._emit();
    } catch (err) {
      this._fail(err?.message || 'Не удалось создать комнату.');
    }
  }

  async createInvite() {
    if (this.role !== 'host' || this.transportKind !== 'webrtc' || this.webrtcMode !== 'manual' || this.busy) return;
    this.busy = true; this.error = '';
    this._emit();
    try {
      const code = await this.transport.createOffer();
      if (this.role !== 'host') return;
      this.inviteCode = code;
      this.busy = false;
      this._emit();
    } catch (err) {
      if (this.role !== 'host') return;
      this.busy = false;
      this.error = err?.message || 'Не удалось создать код-приглашение.';
      this._emit();
    }
  }

  async acceptAnswer(code) {
    if (this.role !== 'host' || this.transportKind !== 'webrtc' || this.webrtcMode !== 'manual' || this.busy) return false;
    const text = String(code || '').trim();
    if (!text) { this.error = 'Вставь код-ответ от друга.'; this._emit(); return false; }
    this.busy = true; this.error = '';
    this._emit();
    try {
      await this.transport.acceptAnswer(text);
      if (this.role !== 'host') return false;
      this.busy = false;
      this.inviteCode = '';
      this._emit();
      return true;
    } catch (err) {
      if (this.role !== 'host') return false;
      this.busy = false;
      this.error = err?.message || 'Не удалось принять код-ответ.';
      this._emit();
      return false;
    }
  }

  // ------------------------------------------------------------ guest actions
  async joinBroadcast() {
    if (this.role !== 'offline' || this.busy) return;
    const token = ++this._joinToken;
    this.busy = true; this.error = '';
    this._emit();
    let t = null;
    try {
      t = new BroadcastGuestTransport();
      this._bindGuestTransport(t);
      await t.join(3000);
      if (token !== this._joinToken || !this.busy || this.role !== 'offline') { t.close(); return; }
      this.transport = t;
      this.transportKind = 'broadcast';
      this.role = 'guest';
      this.phase = 'connecting';
      this.hostId = t.hostId;
      this.selfId = null;
      this.world = null;
      this.busy = false;
      this.handlers.onRoleChange?.('guest', 'offline');
      this._sendGuestHello();
      this._emit();
    } catch (err) {
      if (t) t.close();
      if (token !== this._joinToken) return;
      this.busy = false;
      this.role = 'offline';
      this.transportKind = null;
      this.phase = 'offline';
      this.error = err?.message || 'Не удалось найти игру.';
      this._emit();
    }
  }

  /** One-code WebRTC guest: enter the host's room code and connect. */
  async joinWebrtc(code) {
    if (this.role !== 'offline' || this.busy) return false;
    this.error = '';
    if (typeof RTCPeerConnection === 'undefined') {
      this.error = 'WebRTC не поддерживается этим браузером. Используй способ «В двух вкладках этого браузера».';
      this._emit();
      return false;
    }
    const text = String(code || '').trim();
    if (!text) {
      this.error = 'Введи код комнаты от хоста.';
      this._emit();
      return false;
    }
    this.busy = true;
    const t = new AutoWebRtcGuestTransport();
    this._bindGuestTransport(t);
    this.transport = t;
    this.transportKind = 'webrtc';
    this.webrtcMode = 'auto';
    this.role = 'guest';
    this.phase = 'connecting';
    this.hostId = null;
    this.selfId = null;
    this.selfHoodie = null;
    this.world = null;
    this.inviteCode = '';
    this.answerCode = '';
    this.roomCode = normalizeRoomCode(text);
    this.handlers.onRoleChange?.('guest', 'offline');
    this._emit();
    try {
      await t.connect(text);
      if (this.role !== 'guest' || this.transport !== t) return false;
      this.busy = false;
      this._emit();
      return true;
    } catch (err) {
      if (this.role !== 'guest' || this.transport !== t) return false;
      this.busy = false;
      const message = err?.message || 'Не удалось подключиться к комнате.';
      this._resetOffline();
      this.error = message;
      this._emit();
      return false;
    }
  }

  /** Legacy manual guest flow: paste invite code -> get answer code. */
  joinWebrtcManual() {
    if (this.role !== 'offline' || this.busy) return;
    this.error = '';
    if (typeof RTCPeerConnection === 'undefined') {
      this.error = 'WebRTC не поддерживается этим браузером. Используй способ «В двух вкладках этого браузера».';
      this._emit();
      return;
    }
    const t = new WebRtcGuestTransport();
    this._bindGuestTransport(t);
    this.transport = t;
    this.transportKind = 'webrtc';
    this.webrtcMode = 'manual';
    this.role = 'guest';
    this.phase = 'guest-input';
    this.hostId = null;
    this.selfId = null;
    this.selfHoodie = null;
    this.world = null;
    this.inviteCode = '';
    this.answerCode = '';
    this.handlers.onRoleChange?.('guest', 'offline');
    this._emit();
  }

  async createAnswer(inviteCode) {
    if (this.role !== 'guest' || this.transportKind !== 'webrtc' || this.webrtcMode !== 'manual' || this.busy) return false;
    const text = String(inviteCode || '').trim();
    if (!text) { this.error = 'Вставь код-приглашение от хоста.'; this._emit(); return false; }
    this.busy = true; this.error = ''; this.answerCode = '';
    this._emit();
    try {
      const code = await this.transport.createAnswer(text);
      if (this.role !== 'guest') return false;
      this.answerCode = code;
      this.phase = 'guest-waiting';
      this.busy = false;
      this._emit();
      return true;
    } catch (err) {
      if (this.role !== 'guest') return false;
      this.busy = false;
      this.phase = 'guest-input';
      this.error = err?.message || 'Не удалось создать код-ответ.';
      this._emit();
      return false;
    }
  }

  leave({ silent = false } = {}) {
    const prevRole = this.role;
    if (prevRole === 'offline') {
      this._joinToken += 1;
      this.busy = false;
      if (this.transport) { try { this.transport.close(); } catch { /* ignore */ } this.transport = null; }
      if (!silent) { this.error = ''; this._emit(); }
      return;
    }
    const t = this.transport;
    if (prevRole === 'host') {
      try { t?.broadcast?.({ t: 'HOST_CLOSING' }); } catch { /* ignore */ }
      for (const peer of [...this.peers.values()]) {
        if (peer.joined) {
          try { this.handlers.onPeerLeft?.(peer.id, peer.name); } catch { /* ignore */ }
        }
      }
    } else if (prevRole === 'guest') {
      try { t?.send?.({ t: 'BYE' }); } catch { /* ignore */ }
    }
    this._resetOffline();
    if (!silent) this.handlers.onNotice?.('Ты вышел из сетевой игры. Твой прогресс сохранён.', 'info');
    this._emit();
  }

  // ------------------------------------------------------------ transport wiring
  _bindHostTransport(t) {
    t.onPeerOpen = (peerId) => this._onHostPeerOpen(peerId);
    t.onMessage = (peerId, msg) => this._onHostMessage(peerId, msg);
    t.onPeerClose = (peerId) => this._onHostPeerClose(peerId);
    t.onError = (message) => this._onTransportError(message);
  }

  _bindGuestTransport(t) {
    t.onOpen = () => { if (this.role === 'guest') this._sendGuestHello(); };
    t.onMessage = (msg) => this._onGuestMessage(msg);
    t.onClose = () => this._onGuestHostLeft();
    t.onError = (message) => this._onTransportError(message);
  }

  _onTransportError(message) {
    if (this.role === 'offline') return;
    this.error = message || 'Ошибка соединения.';
    this._emit();
  }

  _sendGuestHello() {
    const prof = this.getProfile?.() || {};
    this.transport?.send({ t: 'HELLO', v: NET_PROTOCOL_VERSION, name: sanitizeName(prof.name) });
  }

  // ------------------------------------------------------------ host internals
  _hostJoinedCount() {
    let n = 0;
    for (const p of this.peers.values()) if (p.joined) n += 1;
    return n;
  }

  _nextGuestNumber() {
    const used = new Set();
    for (const p of this.peers.values()) {
      if (p.joined && p.guestNumber) used.add(p.guestNumber);
    }
    for (let n = 1; n <= MAX_PLAYERS - 1; n++) {
      if (!used.has(n)) return n;
    }
    return MAX_PLAYERS - 1;
  }

  _onHostPeerOpen(peerId) {
    if (this.role !== 'host') return;
    if (!this.peers.has(peerId)) this.peers.set(peerId, { id: peerId, name: '', joined: false, state: null });
    // In auto mode the room code stays valid for the next guests.
    if (this.webrtcMode === 'manual') this.inviteCode = '';
    this._emit();
  }

  _onHostPeerClose(peerId) {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    this.peers.delete(peerId);
    try { this.transport?.dropPeer?.(peerId); } catch { /* ignore */ }
    if (peer.joined) {
      try { this.handlers.onPeerLeft?.(peerId, peer.name); } catch { /* ignore */ }
      this.handlers.onNotice?.(`${peer.name || 'Игрок'} вышел из игры.`, 'info');
      this._hostBroadcastNow();
    }
    this._emit();
  }

  _onHostMessage(peerId, msg) {
    if (this.role !== 'host' || !msg || typeof msg !== 'object') return;
    let peer = this.peers.get(peerId);
    if (msg.t === 'HELLO') {
      if (!peer) { peer = { id: peerId, name: '', joined: false, state: null }; this.peers.set(peerId, peer); }
      if (peer.joined) return;
      if (msg.v !== NET_PROTOCOL_VERSION) {
        this.transport?.sendTo?.(peerId, { t: 'REJECT', text: 'Версия игры не совпадает с хостом. Обнови страницу (F5).' });
        this.peers.delete(peerId);
        try { this.transport?.dropPeer?.(peerId); } catch { /* ignore */ }
        this._emit();
        return;
      }
      if (this._hostJoinedCount() >= MAX_PLAYERS - 1) {
        this.transport?.sendTo?.(peerId, { t: 'REJECT', text: 'В комнате уже максимум игроков.' });
        this.peers.delete(peerId);
        try { this.transport?.dropPeer?.(peerId); } catch { /* ignore */ }
        this._emit();
        return;
      }
      peer.name = sanitizeName(msg.name);
      peer.joined = true;
      peer.guestNumber = this._nextGuestNumber();
      peer.hoodie = getGuestHoodieKey(peer.guestNumber);
      peer.state = peer.state || null;
      const world = this._buildHostWorld();
      this.transport?.sendTo?.(peerId, {
        t: 'WELCOME', v: NET_PROTOCOL_VERSION,
        hostId: this.hostId, selfId: peerId,
        players: world.players.map((p) => ({
          id: p.id, name: p.name, role: p.role,
          hoodie: p.hoodie || null, guestNumber: p.guestNumber || 0,
        })),
        world,
      });
      const hoodieLabel = HOODIES[peer.hoodie]?.label || 'цветная';
      this.handlers.onNotice?.(`${peer.name} подключился к игре (гость ${peer.guestNumber}, ${hoodieLabel} кофта)!`, 'good');
      this._hostBroadcastNow();
      this._emit();
      return;
    }
    if (!peer || !peer.joined) return;
    switch (msg.t) {
      case 'PSTATE': {
        peer.state = sanitizeGuestPState(msg);
        const nm = sanitizeName(msg.name);
        if (nm !== peer.name && String(msg.name || '').trim()) { peer.name = nm; this._emit(); }
        break;
      }
      case 'PICKUP_REQ': {
        const slotIndex = Number(msg.slot);
        let result = { ok: false, reason: 'unavailable' };
        if (Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < 64) {
          const pos = { x: Number(msg.x), y: Number(msg.y), z: Number(msg.z) };
          result = this.handlers.onPickupRequest?.(peerId, slotIndex, pos) || result;
        }
        if (result && result.ok) {
          this.transport?.sendTo?.(peerId, {
            t: 'PICKUP_OK', slot: slotIndex, tier: result.tier,
            upgraded: Boolean(result.upgraded), zoneIndex: result.zoneIndex,
          });
        } else {
          const deny = { t: 'PICKUP_DENY', slot: slotIndex, reason: result?.reason || 'denied' };
          if (result?.reqStr != null) deny.reqStr = result.reqStr;
          this.transport?.sendTo?.(peerId, deny);
        }
        this._hostBroadcastNow();
        break;
      }
      case 'DROP_REQ': {
        this.handlers.onDropRequest?.(peerId);
        this._hostBroadcastNow();
        break;
      }
      case 'BYE': {
        this._onHostPeerClose(peerId);
        break;
      }
      default: break;
    }
  }

  _hostPublicSelf() {
    const p = this.getProfile?.() || {};
    return {
      id: this.hostId,
      name: sanitizeName(p.name),
      role: 'host',
      hoodie: null,
      guestNumber: 0,
      paused: p.paused ? 1 : 0,
      x: round2(clampNum(p.x, 0, -500, 500)),
      y: round2(clampNum(p.y, 0, -30, 90)),
      z: round2(clampNum(p.z, 0, -500, 500)),
      yaw: round3(clampNum(p.yaw, 0, -200, 200)),
      spd: round2(clampNum(p.spd, 0, 0, 40)),
      gr: 1,
      carry: cleanCarry(p.carry),
    };
  }

  _hostPublicGuest(peer) {
    const s = peer.state || {};
    return {
      id: peer.id,
      name: peer.name || 'Игрок',
      role: 'guest',
      hoodie: peer.hoodie || null,
      guestNumber: peer.guestNumber || 0,
      paused: s.paused ? 1 : 0,
      x: round2(clampNum(s.x, 0, -500, 500)),
      y: round2(clampNum(s.y, 0, -30, 90)),
      z: round2(clampNum(s.z, 0, -500, 500)),
      yaw: round3(clampNum(s.yaw, 0, -200, 200)),
      spd: round2(clampNum(s.spd, 0, 0, 40)),
      gr: s.gr ? 1 : 0,
      carry: cleanCarry(s.carry),
    };
  }

  _buildHostWorld() {
    const self = this._hostPublicSelf();
    const players = [self];
    for (const peer of this.peers.values()) {
      if (peer.joined) players.push(this._hostPublicGuest(peer));
    }
    const fieldSnap = this.handlers.getFieldSnapshot?.() || { slots: [], monsters: [] };
    this.worldSeq += 1;
    this.world = { seq: this.worldSeq, players, field: fieldSnap };
    // Let the host apply its own fresh world to remote avatars right away
    // (event-driven, independent of requestAnimationFrame).
    try { this.handlers.onWorldUpdate?.(this.world); } catch { /* UI/scene must not break net */ }
    return this.world;
  }

  _hostBroadcastNow() {
    if (this.role !== 'host') return;
    const world = this._buildHostWorld();
    if (this._hostJoinedCount() > 0) {
      this.transport?.broadcast?.({ t: 'STATE', world });
    }
  }

  /** Force an immediate host snapshot (after a local/remote Field event). */
  flush() {
    if (this.role !== 'host') return;
    this._hostBroadcastNow();
  }

  // ------------------------------------------------------------ guest internals
  _onGuestMessage(msg) {
    if (this.role !== 'guest' || !msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'WELCOME': {
        if (msg.v !== NET_PROTOCOL_VERSION) {
          this._onGuestRejected({ text: 'Версия игры не совпадает с хостом. Обнови страницу (F5).' });
          return;
        }
        this.selfId = String(msg.selfId || '');
        this.hostId = String(msg.hostId || '');
        this._setGuestWorld(msg.world);
        this.phase = 'connected';
        this.answerCode = '';
        this.error = '';
        const hostName = (this.world?.players || []).find((p) => p.role === 'host')?.name || 'хост';
        this.handlers.onNotice?.(`Ты в сетевой игре! Хост: ${hostName}.`, 'good');
        this._emit();
        this.handlers.onConnected?.();
        break;
      }
      case 'STATE': {
        if (this.phase !== 'connected') break;
        this._setGuestWorld(msg.world);
        break;
      }
      case 'REJECT': {
        this._onGuestRejected(msg);
        break;
      }
      case 'PICKUP_OK': {
        this.handlers.onPickupGrant?.(msg);
        break;
      }
      case 'PICKUP_DENY': {
        this.handlers.onPickupDeny?.(msg);
        break;
      }
      case 'CAUGHT_TO': {
        this.handlers.onCaughtTo?.(msg);
        break;
      }
      case 'DELIVERED_TO': {
        this.handlers.onDeliveredTo?.(msg);
        break;
      }
      case 'CARRY_CLEARED': {
        this.handlers.onCarryCleared?.(msg);
        break;
      }
      case 'HOST_CLOSING': {
        this._onGuestHostLeft();
        break;
      }
      default: break;
    }
  }

  _setGuestWorld(raw) {
    const players = Array.isArray(raw?.players)
      ? raw.players.map(normalizePublicPlayer).filter(Boolean).slice(0, MAX_PLAYERS)
      : [];
    const f = raw && typeof raw.field === 'object' && raw.field ? raw.field : {};
    const fieldSnap = {
      slots: Array.isArray(f.slots) ? f.slots : [],
      monsters: Array.isArray(f.monsters) ? f.monsters : [],
    };
    this.worldSeq += 1;
    this.world = { seq: this.worldSeq, players, field: fieldSnap };
    const me = players.find((p) => p.id === this.selfId);
    this._setSelfHoodie(me?.hoodie || null);
    // Apply the guest snapshot immediately on receipt so the shared Field and
    // remote avatars stay live even when this tab's animation frames stall.
    try { this.handlers.onWorldUpdate?.(this.world); } catch { /* UI/scene must not break net */ }
  }

  _setSelfHoodie(key) {
    const next = key && HOODIES[key] ? key : null;
    if (this.selfHoodie === next) return;
    this.selfHoodie = next;
    try { this.handlers.onSelfHoodieChange?.(next); } catch { /* UI/scene must not break net */ }
  }

  _onGuestRejected(msg) {
    if (this.role !== 'guest') return;
    const wasConnected = this.phase === 'connected';
    this._resetOffline();
    this.error = msg?.text || 'Хост отклонил подключение.';
    this.handlers.onHostLeft?.({ wasConnected, rejected: true });
    this._emit();
  }

  _onGuestHostLeft() {
    if (this.role !== 'guest') return;
    const wasConnected = this.phase === 'connected';
    const wasWaiting = this.phase === 'guest-waiting' || this.phase === 'connecting';
    this._resetOffline();
    if (wasConnected) {
      this.handlers.onNotice?.('Хост закрыл комнату — ты снова в одиночной игре.', 'info');
    } else if (wasWaiting && !this.error) {
      this.error = 'Хост закрыл комнату или соединение не установилось.';
    }
    this.handlers.onHostLeft?.({ wasConnected });
    this._emit();
  }

  _resetOffline() {
    const prev = this.role;
    const t = this.transport;
    const hadHoodie = this.selfHoodie;
    // Detach first: closing a transport fires onclose/onPeerClose callbacks
    // synchronously or asynchronously, and they must not re-enter while offline.
    this.role = 'offline';
    this.phase = 'offline';
    this.transport = null;
    this.transportKind = null;
    this.webrtcMode = null;
    this.selfId = null;
    this.hostId = null;
    this.selfHoodie = null;
    this.inviteCode = '';
    this.answerCode = '';
    this.roomCode = '';
    this.busy = false;
    this.peers.clear();
    this.world = null;
    this._tickAcc = 0;
    this._joinToken += 1;
    if (t) {
      try {
        t.onPeerOpen = null; t.onMessage = null; t.onPeerClose = null; t.onError = null;
        t.onOpen = null; t.onClose = null;
        t.close?.();
      } catch { /* ignore */ }
    }
    if (hadHoodie) {
      try { this.handlers.onSelfHoodieChange?.(null); } catch { /* ignore */ }
    }
    if (prev !== 'offline') this.handlers.onRoleChange?.('offline', prev);
  }

  _fail(message) {
    this._resetOffline();
    this.error = message || 'Ошибка сети.';
    this.busy = false;
    this._emit();
  }

  // ------------------------------------------------------------ gameplay bridge
  /** Host: live participant data for FieldSystem (used for remote targets). */
  getParticipant(id) {
    if (this.role !== 'host') return null;
    if (id === this.hostId) {
      const p = this.getProfile?.() || {};
      return {
        x: p.x, y: p.y, z: p.z,
        paused: Boolean(p.paused), active: !p.paused,
        strength: p.str ?? 0, inventoryCount: p.inv ?? 0,
      };
    }
    const peer = this.peers.get(id);
    if (!peer || !peer.joined || !peer.state) return null;
    const s = peer.state;
    return {
      x: s.x, y: s.y, z: s.z,
      paused: Boolean(s.paused), active: !s.paused,
      strength: s.str ?? 0, inventoryCount: s.inv ?? 0,
    };
  }

  /** Guest: ask the host to pick up a Field box. */
  requestPickup(slotIndex) {
    if (this.role !== 'guest' || this.phase !== 'connected') return false;
    const p = this.getProfile?.() || {};
    this.transport?.send?.({
      t: 'PICKUP_REQ', slot: Number(slotIndex),
      x: round2(clampNum(p.x, 0, -500, 500)),
      y: round2(clampNum(p.y, 0, -30, 90)),
      z: round2(clampNum(p.z, 0, -500, 500)),
    });
    return true;
  }

  /** Guest: drop the carried box (e.g. before resetting own progress). */
  requestDrop() {
    if (this.role !== 'guest' || this.phase !== 'connected') return false;
    this.transport?.send?.({ t: 'DROP_REQ' });
    return true;
  }

  sendCaughtTo(peerId, info = {}) {
    if (this.role !== 'host') return;
    this.transport?.sendTo?.(peerId, { t: 'CAUGHT_TO', zoneIndex: info.zoneIndex ?? 0 });
  }

  sendDeliveredTo(peerId, info = {}) {
    if (this.role !== 'host') return;
    this.transport?.sendTo?.(peerId, {
      t: 'DELIVERED_TO',
      zoneIndex: info.zoneIndex ?? 0,
      tier: info.tier ?? 0,
      upgraded: Boolean(info.upgraded),
    });
  }

  sendCarryCleared(peerId, reason = 'cancelled') {
    if (this.role !== 'host') return;
    this.transport?.sendTo?.(peerId, { t: 'CARRY_CLEARED', reason });
  }

  /** Called every frame (even while paused) from the main loop. */
  tick(dt) {
    if (this.role === 'offline' || !this.transport) return;
    this._tickAcc += Math.max(0, dt);
    if (this._tickAcc < TICK_INTERVAL) return;
    this._tickAcc %= TICK_INTERVAL;
    if (this.role === 'host') {
      if (this._hostJoinedCount() > 0) this._hostBroadcastNow();
    } else if (this.role === 'guest') {
      if (this.phase === 'connected' || this.phase === 'connecting') {
        this.transport.send(guestPState(this.getProfile?.() || {}));
      }
    }
  }

  // ------------------------------------------------------------ UI state
  refreshUi() { this._emit(); }

  getUiState() {
    const players = [];
    if (this.role === 'host') {
      const prof = this.getProfile?.() || {};
      players.push({
        id: this.hostId, name: sanitizeName(prof.name), role: 'host',
        hoodie: null, guestNumber: 0, self: true, joined: true,
      });
      for (const p of this.peers.values()) {
        players.push({
          id: p.id, name: p.name || 'Подключается…', role: 'guest',
          hoodie: p.hoodie || null, guestNumber: p.guestNumber || 0,
          self: false, joined: p.joined,
        });
      }
    } else if (this.role === 'guest' && this.world) {
      for (const p of this.world.players) {
        players.push({
          id: p.id, name: p.name, role: p.role,
          hoodie: p.hoodie || null, guestNumber: p.guestNumber || 0,
          self: p.id === this.selfId, joined: true,
        });
      }
    }
    let phase = this.phase;
    if (this.role === 'host') phase = this._hostJoinedCount() > 0 ? 'connected' : 'hosting';
    return {
      role: this.role,
      transportKind: this.transportKind,
      webrtcMode: this.webrtcMode,
      phase,
      busy: this.busy,
      error: this.error || '',
      inviteCode: this.inviteCode,
      answerCode: this.answerCode,
      roomCode: this.roomCode,
      selfId: this.selfId,
      hostId: this.hostId,
      selfHoodie: this.selfHoodie,
      players,
      totalPlayers: players.length,
    };
  }

  _emit() {
    try { this.handlers.onRoomChange?.(this.getUiState()); } catch { /* UI must never break networking */ }
  }
}
