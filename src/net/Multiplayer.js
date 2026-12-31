// Serverless multiplayer controller.
//
// Topology: host-relayed star. One player hosts a room and relays player
// avatars and gift messages; guests connect through BroadcastChannel (same
// browser tabs), through a WebRTC DataChannel established with one short room
// code (auto signaling over public MQTT brokers), or with manual copy-paste
// invite/answer codes as a fallback.
//
// Field gameplay (boxes, 0 IQ MONSTERs, chases, respawns) and the Stairs
// (running, parkour, obstacles, biology teacher) are simulated locally by each
// player, so a slow internet connection or a paused host never freezes them.
// Over the network only player avatars (position/name/hoodie/carried box),
// room presence and gift offers travel.
//
// Multiplayer look: the host wears no hoodie (white shirt); guests get hoodies
// by join order — guest 1 red, guest 2 green, etc. (16 Minecraft-like colors).
// Gifts: a player can offer one of their boxes or coins; the recipient confirms
// or declines; the host relays guest-to-guest gift messages.
//
// Wire protocol (NET_PROTOCOL_VERSION = 3):
//   guest -> host : HELLO, PSTATE, BYE, CHAT, GIFT_* (to host or relayed via host)
//   host -> guest : WELCOME (includes recent chat history), STATE, CHAT, REJECT,
//                   HOST_CLOSING, GIFT_*
import { NET_PROTOCOL_VERSION } from './NetworkAdapter.js';
import {
  BroadcastHostTransport, BroadcastGuestTransport,
  WebRtcHostTransport, WebRtcGuestTransport,
  AutoWebRtcHostTransport, AutoWebRtcGuestTransport,
  randomId,
} from './WebRtcTransport.js';
import { HOODIES, getGuestHoodieKey } from '../core/rules.js';
import { RARITIES } from '../core/constants.js';
import { normalizeRoomCode } from './MqttSignaling.js';

const TICK_INTERVAL = 1 / 12;
const NAME_KEY = 'korol-lestnits-name-v1';
const MAX_PLAYERS = 8;
const GIFT_TTL_MS = 60000;
const MAX_GIFT_AMOUNT = 100000000;
const MAX_PENDING_GIFTS = 16;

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

export function sanitizeChatText(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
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

const GIFT_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;

function cleanGiftItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    tier: clampInt(raw.tier, 0, 0, RARITIES.length - 1),
    upgraded: Boolean(raw.upgraded),
    zone: clampInt(raw.zone, 1, 1, 10),
  };
}

function cleanGiftCore(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const gid = String(raw.gid || '');
  if (!GIFT_ID_RE.test(gid)) return null;
  if (raw.kind === 'money') {
    const amount = Math.floor(Number(raw.amount));
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_GIFT_AMOUNT) return null;
    return { gid, kind: 'money', amount };
  }
  if (raw.kind === 'box') {
    const item = cleanGiftItem(raw.item);
    if (!item) return null;
    return { gid, kind: 'box', item };
  }
  return null;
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
    this.incomingGifts = new Map(); // gid -> incoming gift offer
    this.outgoingGifts = new Map(); // gid -> outgoing gift offer (with escrow)
    this.chatLog = [];              // last chat messages (host: history for late joiners)
    this._chatCooldown = new Map(); // host: senderId -> last message timestamp
    this._chatLastSent = 0;         // guest: client-side send cooldown
    this._tickAcc = 0;
    this._giftAcc = 0;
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
    // Withdraw pending gift offers before closing so recipients drop them.
    for (const offer of this.outgoingGifts.values()) {
      if (offer.status !== 'pending') continue;
      try {
        if (prevRole === 'host') {
          t?.sendTo?.(offer.toId, { t: 'GIFT_CANCEL', gid: offer.gid, toId: offer.toId, fromId: this.hostId });
        } else if (prevRole === 'guest') {
          t?.send?.({ t: 'GIFT_CANCEL', gid: offer.gid, toId: offer.toId });
        }
      } catch { /* ignore */ }
    }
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

  _hostValidIds() {
    const ids = new Set([this.hostId]);
    for (const p of this.peers.values()) if (p.joined) ids.add(p.id);
    return ids;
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
    }
    this._syncGiftPeers(this._hostValidIds());
    if (peer.joined) this._hostBroadcastNow();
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
        chat: this.chatLog.slice(-30),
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
      case 'CHAT': {
        this._acceptChat(peerId, msg.text);
        break;
      }
      case 'GIFT_OFFER': {
        const core = cleanGiftCore(msg);
        if (!core) break;
        const targetId = String(msg.toId || '');
        if (!targetId || targetId === peerId) break;
        const relayed = {
          t: 'GIFT_OFFER', gid: core.gid, toId: targetId,
          fromId: peerId, fromName: peer.name,
          kind: core.kind,
        };
        if (core.kind === 'money') relayed.amount = core.amount;
        else relayed.item = core.item;
        if (targetId === this.hostId) {
          this._receiveGiftOffer(relayed);
        } else if (this.peers.has(targetId) && this.peers.get(targetId)?.joined) {
          this.transport?.sendTo?.(targetId, relayed);
        } else {
          this.transport?.sendTo?.(peerId, {
            t: 'GIFT_RESPONSE', gid: core.gid, fromId: targetId, toId: peerId,
            accept: false, reason: 'left',
          });
        }
        break;
      }
      case 'GIFT_RESPONSE': {
        const gid = String(msg.gid || '');
        const targetId = String(msg.toId || '');
        if (!gid || !targetId) break;
        const relayed = {
          t: 'GIFT_RESPONSE', gid, fromId: peerId, toId: targetId,
          accept: Boolean(msg.accept), reason: String(msg.reason || '').slice(0, 24),
        };
        if (targetId === this.hostId) this._handleGiftResponse(relayed);
        else if (this.peers.has(targetId) && this.peers.get(targetId)?.joined) {
          this.transport?.sendTo?.(targetId, relayed);
        }
        break;
      }
      case 'GIFT_DONE': {
        const gid = String(msg.gid || '');
        const targetId = String(msg.toId || '');
        if (!gid || !targetId) break;
        const relayed = { t: 'GIFT_DONE', gid, fromId: peerId, toId: targetId };
        if (targetId === this.hostId) this._handleGiftDone(relayed);
        else if (this.peers.has(targetId) && this.peers.get(targetId)?.joined) {
          this.transport?.sendTo?.(targetId, relayed);
        }
        break;
      }
      case 'GIFT_CANCEL': {
        const gid = String(msg.gid || '');
        const targetId = String(msg.toId || '');
        if (!gid || !targetId) break;
        const relayed = { t: 'GIFT_CANCEL', gid, fromId: peerId, toId: targetId };
        if (targetId === this.hostId) this._handleGiftCancel(relayed);
        else if (this.peers.has(targetId) && this.peers.get(targetId)?.joined) {
          this.transport?.sendTo?.(targetId, relayed);
        }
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
    // Field boxes/monsters are fully local per player; only public player
    // avatars (name, position, hoodie, carried box) are shared over the network.
    this.worldSeq += 1;
    this.world = { seq: this.worldSeq, players };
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

  // ------------------------------------------------------------ chat
  _sanitizeChatMessage(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const text = sanitizeChatText(raw.text);
    if (!text) return null;
    const fromId = String(raw.fromId || '').slice(0, 48);
    const role = raw.role === 'host' ? 'host' : 'guest';
    const hoodie = role === 'guest' && typeof raw.hoodie === 'string' && HOODIES[raw.hoodie] ? raw.hoodie : null;
    return {
      t: 'CHAT',
      fromId,
      fromName: sanitizeName(raw.fromName || 'Игрок'),
      role,
      hoodie,
      text,
      ts: Number.isFinite(Number(raw.ts)) ? Number(raw.ts) : Date.now(),
    };
  }

  /** Host: validate, rate-limit, store, broadcast and show a chat message. */
  _acceptChat(fromId, rawText) {
    if (this.role !== 'host') return false;
    const text = sanitizeChatText(rawText);
    if (!text || !fromId) return false;
    const now = Date.now();
    const last = this._chatCooldown.get(fromId) || 0;
    if (now - last < 250) return false;
    let fromName = 'Игрок';
    let role = 'guest';
    let hoodie = null;
    if (fromId === this.hostId) {
      fromName = sanitizeName(this.getProfile?.().name);
      role = 'host';
    } else {
      const peer = this.peers.get(fromId);
      if (!peer || !peer.joined) return false;
      fromName = sanitizeName(peer.name || 'Игрок');
      role = 'guest';
      hoodie = peer.hoodie || null;
    }
    this._chatCooldown.set(fromId, now);
    const msg = { t: 'CHAT', fromId, fromName, role, hoodie, text, ts: now };
    this.chatLog.push(msg);
    if (this.chatLog.length > 60) this.chatLog.shift();
    try { this.transport?.broadcast?.(msg); } catch { /* chat must not break net */ }
    try { this.handlers.onChatMessage?.({ ...msg }); } catch { /* ignore */ }
    return true;
  }

  /** Send a chat message (host or connected guest). */
  sendChat(rawText) {
    const text = sanitizeChatText(rawText);
    if (!text) return false;
    if (this.role === 'host') return this._acceptChat(this.hostId, text);
    if (this.role !== 'guest' || this.phase !== 'connected') return false;
    const now = Date.now();
    if (now - this._chatLastSent < 250) return false;
    this._chatLastSent = now;
    this.transport?.send?.({ t: 'CHAT', text });
    return true;
  }

  _onChatFromHost(raw) {
    const msg = this._sanitizeChatMessage(raw);
    if (!msg) return;
    this.chatLog.push(msg);
    if (this.chatLog.length > 60) this.chatLog.shift();
    try { this.handlers.onChatMessage?.({ ...msg }); } catch { /* ignore */ }
  }

  _setChatHistory(rawList) {
    const list = Array.isArray(rawList) ? rawList.map((m) => this._sanitizeChatMessage(m)).filter(Boolean) : [];
    this.chatLog = list.slice(-60);
    try { this.handlers.onChatHistory?.(this.chatLog.map((m) => ({ ...m }))); } catch { /* ignore */ }
  }

  // ------------------------------------------------------------ gifts
  _selfId() {
    return this.role === 'host' ? this.hostId : this.selfId;
  }

  _otherPlayerIds() {
    if (this.role === 'host') {
      const out = [];
      for (const p of this.peers.values()) if (p.joined) out.push(p.id);
      return out;
    }
    if (this.role === 'guest') {
      return (this.world?.players || [])
        .filter((p) => p.id && p.id !== this.selfId)
        .map((p) => p.id);
    }
    return [];
  }

  _playerName(id) {
    if (!id) return 'Игрок';
    if (this.role === 'host') {
      if (id === this.hostId) return sanitizeName(this.getProfile?.().name);
      return this.peers.get(id)?.name || 'Игрок';
    }
    const p = (this.world?.players || []).find((x) => x.id === id);
    return p ? p.name : 'Игрок';
  }

  _giftDescription(offer) {
    if (offer.kind === 'money') {
      const n = Math.max(0, Math.floor(Number(offer.amount) || 0));
      return `${n.toLocaleString('ru-RU')} ₽`;
    }
    const tier = clampInt(offer.item?.tier, 0, 0, RARITIES.length - 1);
    const r = RARITIES[tier];
    return `коробку «${r?.name || 'Коробка'}»`;
  }

  _notice(text, kind = 'info') {
    try { this.handlers.onNotice?.(text, kind); } catch { /* UI must not break net */ }
  }

  _sendGiftMessage(msg, toId) {
    if (this.role === 'host') {
      const peer = this.peers.get(toId);
      if (!peer || !peer.joined) return false;
      this.transport?.sendTo?.(toId, msg);
      return true;
    }
    if (this.role === 'guest') {
      this.transport?.send?.(msg);
      return true;
    }
    return false;
  }

  _sendGiftControl(msg, toId) {
    if (!toId) return;
    if (this.role === 'host') {
      if (!this.peers.has(toId)) return;
      this.transport?.sendTo?.(toId, { ...msg, toId, fromId: this.hostId });
      return;
    }
    if (this.role === 'guest') {
      this.transport?.send?.({ ...msg, toId });
    }
  }

  /**
   * Offer one of your boxes or some coins to another player.
   * The caller (main.js) has already escrowed the item/money from GameState;
   * it gets it back via handlers.onGiftRefund if the offer is declined,
   * cancelled, expires or the recipient leaves.
   */
  sendGift({ toId, kind, amount, item } = {}) {
    if (!this.connected) return { ok: false, error: 'Подарки доступны только в сетевой игре.' };
    const selfId = this._selfId();
    if (!selfId) return { ok: false, error: 'Сначала дождись подключения к комнате.' };
    const target = String(toId || '');
    if (!target || target === selfId) return { ok: false, error: 'Выбери другого игрока.' };
    if (!this._otherPlayerIds().includes(target)) return { ok: false, error: 'Этот игрок уже не в комнате.' };
    let pending = 0;
    for (const g of this.outgoingGifts.values()) if (g.status === 'pending') pending += 1;
    if (pending >= MAX_PENDING_GIFTS) return { ok: false, error: 'Слишком много активных подарков — дождись ответа.' };

    const gid = randomId('gift');
    let escrowItem = null;
    let wireItem = null;
    let wireAmount = 0;
    if (kind === 'money') {
      const amt = Math.floor(Number(amount));
      if (!Number.isFinite(amt) || amt <= 0 || amt > MAX_GIFT_AMOUNT) {
        return { ok: false, error: 'Некорректная сумма подарка.' };
      }
      wireAmount = amt;
    } else if (kind === 'box') {
      wireItem = cleanGiftItem(item);
      if (!wireItem || !item || typeof item !== 'object') return { ok: false, error: 'Не удалось выбрать коробку.' };
      escrowItem = item;
    } else {
      return { ok: false, error: 'Неизвестный тип подарка.' };
    }

    const offer = {
      gid, toId: target, toName: this._playerName(target),
      kind, amount: wireAmount, item: wireItem, escrowItem,
      createdAt: Date.now(), status: 'pending',
    };
    this.outgoingGifts.set(gid, offer);
    const wire = {
      t: 'GIFT_OFFER', gid, toId: target,
      fromId: selfId, fromName: sanitizeName(this.getProfile?.().name),
      kind,
    };
    if (kind === 'money') wire.amount = wireAmount;
    else wire.item = wireItem;
    if (!this._sendGiftMessage(wire, target)) {
      this.outgoingGifts.delete(gid);
      return { ok: false, error: 'Не удалось отправить подарок.' };
    }
    this._emit();
    return { ok: true, gid };
  }

  getIncomingGift(gid) {
    return this.incomingGifts.get(String(gid || '')) || null;
  }

  _receiveGiftOffer(raw) {
    const core = cleanGiftCore(raw);
    if (!core) return;
    const selfId = this._selfId();
    const fromId = String(raw?.fromId || '');
    const toId = String(raw?.toId || '');
    if (!selfId || !fromId || fromId === selfId || toId !== selfId) return;
    if (!this._otherPlayerIds().includes(fromId)) return;
    if (this.incomingGifts.has(core.gid)) return;
    if (this.incomingGifts.size >= MAX_PENDING_GIFTS) {
      this._sendGiftControl({ t: 'GIFT_RESPONSE', gid: core.gid, accept: false, reason: 'busy' }, fromId);
      return;
    }
    const offer = {
      gid: core.gid, fromId,
      fromName: sanitizeName(raw?.fromName || this._playerName(fromId)),
      kind: core.kind,
      amount: core.kind === 'money' ? core.amount : 0,
      item: core.kind === 'box' ? core.item : null,
      createdAt: Date.now(), status: 'pending',
    };
    this.incomingGifts.set(offer.gid, offer);
    this._notice(`${offer.fromName} дарит тебе ${this._giftDescription(offer)} — подтверди или отклони подарок.`, 'good');
    this._emit();
  }

  respondGift(gid, accept) {
    if (!this.connected) return false;
    const offer = this.incomingGifts.get(String(gid || ''));
    if (!offer || offer.status !== 'pending') return false;
    if (accept) {
      offer.status = 'accepting';
      this._sendGiftControl({ t: 'GIFT_RESPONSE', gid: offer.gid, accept: true }, offer.fromId);
      this._emit();
      return true;
    }
    this.incomingGifts.delete(offer.gid);
    this._sendGiftControl({ t: 'GIFT_RESPONSE', gid: offer.gid, accept: false, reason: 'declined' }, offer.fromId);
    this._notice(`Ты отклонил(а) подарок от ${offer.fromName}.`, 'info');
    this._emit();
    return true;
  }

  cancelGift(gid) {
    if (!this.connected) return false;
    const offer = this.outgoingGifts.get(String(gid || ''));
    if (!offer) return false;
    this._cancelOutgoing(offer, 'cancelled', true);
    return true;
  }

  _cancelOutgoing(offer, reason, notifyRecipient) {
    if (!offer || !this.outgoingGifts.has(offer.gid)) return;
    this.outgoingGifts.delete(offer.gid);
    if (notifyRecipient) this._sendGiftControl({ t: 'GIFT_CANCEL', gid: offer.gid }, offer.toId);
    try {
      this.handlers.onGiftRefund?.({ kind: offer.kind, amount: offer.amount, item: offer.escrowItem });
    } catch { /* inventory handler must not break net */ }
    const who = this._playerName(offer.toId) !== 'Игрок' ? this._playerName(offer.toId) : (offer.toName || 'Игрок');
    let text;
    if (reason === 'declined') text = `${who} отклонил(а) подарок — всё возвращено.`;
    else if (reason === 'expired') text = `Подарок для ${who} истёк — всё возвращено.`;
    else if (reason === 'left') text = `${who} вышел(ла) из игры — подарок отменён, всё возвращено.`;
    else text = 'Подарок отменён — всё возвращено.';
    this._notice(text, 'info');
    this._emit();
  }

  _handleGiftResponse(msg) {
    if (!msg || typeof msg !== 'object') return;
    const offer = this.outgoingGifts.get(String(msg.gid || ''));
    if (!offer || offer.status !== 'pending') return;
    if (String(msg.fromId || '') !== offer.toId) return;
    if (msg.accept) {
      this.outgoingGifts.delete(offer.gid);
      this._sendGiftControl({ t: 'GIFT_DONE', gid: offer.gid }, offer.toId);
      this._notice(`${offer.toName} принял(а) подарок!`, 'good');
      this._emit();
      return;
    }
    const reason = msg.reason === 'expired' ? 'expired' : msg.reason === 'left' ? 'left' : 'declined';
    this._cancelOutgoing(offer, reason, false);
  }

  _handleGiftDone(msg) {
    if (!msg || typeof msg !== 'object') return;
    const offer = this.incomingGifts.get(String(msg.gid || ''));
    if (!offer) return;
    if (String(msg.fromId || '') !== offer.fromId) return;
    this.incomingGifts.delete(offer.gid);
    let ok = false;
    try {
      ok = this.handlers.onGiftReceive?.({
        gid: offer.gid, kind: offer.kind, amount: offer.amount,
        item: offer.item, fromId: offer.fromId, fromName: offer.fromName,
      }) !== false;
    } catch { ok = false; }
    if (ok) this._notice(`Подарок от ${offer.fromName} получен: ${this._giftDescription(offer)}!`, 'good');
    else this._notice(`Не удалось принять подарок от ${offer.fromName}.`, 'bad');
    this._emit();
  }

  _handleGiftCancel(msg) {
    if (!msg || typeof msg !== 'object') return;
    const offer = this.incomingGifts.get(String(msg.gid || ''));
    if (!offer) return;
    if (String(msg.fromId || '') !== offer.fromId) return;
    this.incomingGifts.delete(offer.gid);
    this._notice(`${offer.fromName} отменил(а) подарок.`, 'info');
    this._emit();
  }

  _syncGiftPeers(validIds) {
    if (this.role !== 'host' && this.role !== 'guest') return;
    if (!(validIds instanceof Set)) return;
    for (const offer of [...this.outgoingGifts.values()]) {
      if (!validIds.has(offer.toId)) this._cancelOutgoing(offer, 'left', false);
    }
    let changed = false;
    for (const offer of [...this.incomingGifts.values()]) {
      if (!validIds.has(offer.fromId)) {
        this.incomingGifts.delete(offer.gid);
        changed = true;
      }
    }
    if (changed) this._emit();
  }

  _pruneGifts() {
    const now = Date.now();
    for (const offer of [...this.outgoingGifts.values()]) {
      if (offer.status === 'pending' && now - offer.createdAt > GIFT_TTL_MS) {
        this._cancelOutgoing(offer, 'expired', true);
      }
    }
    for (const offer of [...this.incomingGifts.values()]) {
      const age = now - offer.createdAt;
      if (offer.status === 'pending' && age > GIFT_TTL_MS) {
        this.incomingGifts.delete(offer.gid);
        this._sendGiftControl({ t: 'GIFT_RESPONSE', gid: offer.gid, accept: false, reason: 'expired' }, offer.fromId);
        this._notice(`Подарок от ${offer.fromName} истёк.`, 'info');
        this._emit();
      } else if (offer.status === 'accepting' && age > GIFT_TTL_MS + 15000) {
        // Accepted but the sender's final confirmation never arrived; drop it.
        this.incomingGifts.delete(offer.gid);
        this._emit();
      }
    }
  }

  _refundAllGifts() {
    for (const offer of this.outgoingGifts.values()) {
      try {
        this.handlers.onGiftRefund?.({ kind: offer.kind, amount: offer.amount, item: offer.escrowItem });
      } catch { /* ignore */ }
    }
    const changed = this.outgoingGifts.size > 0 || this.incomingGifts.size > 0;
    this.outgoingGifts.clear();
    this.incomingGifts.clear();
    return changed;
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
        this._setChatHistory(msg.chat);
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
      case 'CHAT': {
        this._onChatFromHost(msg);
        break;
      }
      case 'GIFT_OFFER': {
        this._receiveGiftOffer(msg);
        break;
      }
      case 'GIFT_RESPONSE': {
        this._handleGiftResponse(msg);
        break;
      }
      case 'GIFT_DONE': {
        this._handleGiftDone(msg);
        break;
      }
      case 'GIFT_CANCEL': {
        this._handleGiftCancel(msg);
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
    this.worldSeq += 1;
    this.world = { seq: this.worldSeq, players };
    const me = players.find((p) => p.id === this.selfId);
    this._setSelfHoodie(me?.hoodie || null);
    // Apply the guest snapshot immediately on receipt so remote avatars stay
    // live even when this tab's animation frames stall.
    try { this.handlers.onWorldUpdate?.(this.world); } catch { /* UI/scene must not break net */ }
    this._syncGiftPeers(new Set(players.map((p) => p.id)));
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
    // Refund any escrowed gifts before dropping the room state.
    this._refundAllGifts();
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
    this.chatLog = [];
    this._chatCooldown.clear();
    this._chatLastSent = 0;
    this._tickAcc = 0;
    this._giftAcc = 0;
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
    try { this.handlers.onChatClear?.(); } catch { /* ignore */ }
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
    const step = Math.max(0, dt);
    this._giftAcc += step;
    if (this._giftAcc >= 0.5) {
      this._giftAcc = 0;
      this._pruneGifts();
    }
    this._tickAcc += step;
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
    const gifts = { incoming: [], outgoing: [] };
    for (const g of this.incomingGifts.values()) {
      const liveName = this._playerName(g.fromId);
      gifts.incoming.push({
        gid: g.gid, fromId: g.fromId,
        fromName: liveName !== 'Игрок' ? liveName : (g.fromName || 'Игрок'),
        kind: g.kind, amount: g.amount || 0,
        item: g.item ? { ...g.item } : null,
        status: g.status || 'pending',
      });
    }
    for (const g of this.outgoingGifts.values()) {
      const liveName = this._playerName(g.toId);
      gifts.outgoing.push({
        gid: g.gid, toId: g.toId,
        toName: liveName !== 'Игрок' ? liveName : (g.toName || 'Игрок'),
        kind: g.kind, amount: g.amount || 0,
        item: g.item ? { ...g.item } : null,
        status: g.status || 'pending',
      });
    }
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
      gifts,
    };
  }

  _emit() {
    try { this.handlers.onRoomChange?.(this.getUiState()); } catch { /* UI must never break networking */ }
  }
}
