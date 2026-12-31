// Multiplayer transports.
//
// Three serverless ways to connect (no programs to install, no accounts):
//   1. BroadcastChannel — two or more tabs of the same browser (zero setup).
//   2. One-code WebRTC: the host gets a short room code, the guest enters it
//      and connects immediately. Offer/answer are exchanged automatically over
//      free public MQTT brokers (see MqttSignaling.js); public STUN and TURN
//      (Open Relay) handle NAT traversal. Game traffic itself is always direct
//      P2P over the encrypted WebRTC DataChannel.
//   3. Manual WebRTC: invite/answer codes are copied by hand (works even when
//      the public signaling brokers are blocked).
//
// Host side is a star: every guest keeps one link to the host, the host
// relays state between guests. `sendTo` / `broadcast` / callbacks are uniform
// for both transports so the multiplayer controller does not care which one
// is used.
//
// Two WebRTC flavors are provided:
//   - WebRtcHostTransport / WebRtcGuestTransport: legacy manual offer/answer
//     copy-paste (works without any signaling service, needs two codes).
//   - AutoWebRtcHostTransport / AutoWebRtcGuestTransport: one short room code;
//     offer/answer are exchanged automatically over free public MQTT brokers
//     (see MqttSignaling.js), so the guest just enters the code and connects.

import {
  MqttSignaling, generateRoomCode, normalizeRoomCode, isValidRoomCode, roomTopic,
} from './MqttSignaling.js';

const CHANNEL_NAME = 'korol-lestnits-mp-v1';
const SIGNAL_PREFIX = 'KL1:';
const COMPACT_PREFIX = 'KL2:';
const ICE_TIMEOUT_MS = 3500;
const MAX_CANDIDATES = 12;

// Public STUN/TURN servers. STUN only discovers the peer's public IP:port;
// TURN is a fallback relay for strict NAT/CGNAT when a direct P2P path cannot
// be found (the public Open Relay project, no account required). Game traffic
// stays encrypted end-to-end inside WebRTC DTLS; STUN/TURN never see it.
const STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
];
const TURN_URLS = [
  'turn:openrelay.metered.ca:80',
  'turn:openrelay.metered.ca:443',
  'turn:openrelay.metered.ca:443?transport=tcp',
];
const RTC_CONFIG = {
  iceServers: [
    { urls: STUN_URLS },
    { urls: TURN_URLS, username: 'openrelayproject', credential: 'openrelayproject' },
  ],
  iceCandidatePoolSize: 2,
};

// ---------------------------------------------------------------------------
// Signaling code codec (JSON -> deflate-raw -> base64url)
// ---------------------------------------------------------------------------
function bytesToB64Url(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64UrlToBytes(str) {
  let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deflateBytes(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function inflateBytes(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Браузер не умеет распаковывать коды (нет DecompressionStream).');
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

// --- Compact signaling (KL2) ------------------------------------------------
// A WebRTC data-channel SDP is ~590+ characters, but almost all of it is fixed
// boilerplate. We keep only what is unique per connection (ICE credentials,
// DTLS fingerprint, host/srflx/relay candidates, setup role) and rebuild a
// minimal valid SDP on the receiving side. This shrinks invite/answer codes
// from ~620 to ~215 characters (a bit more when STUN adds srflx candidates).
// Anything unusual (non-UDP candidates, other fingerprint algorithms) falls
// back to the full SDP format (KL1).
function hexToB64Url(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytesToB64Url(bytes);
}

function b64UrlToHex(str) {
  const bytes = b64UrlToBytes(str);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

/** Pack SDP into the compact object, or return null when it is not a plain data-channel SDP. */
function packSdpCompact(kind, sid, sdp) {
  const data = { t: kind === 'offer' ? 'o' : 'a', s: String(sid || ''), u: '', p: '', f: '', c: [] };
  let fingerprintAlgo = '';
  let setup = '';
  let sawApplication = false;
  const lines = String(sdp || '').split(/\r?\n/);
  for (const line of lines) {
    if (line.startsWith('m=')) {
      if (line.startsWith('m=application ') && line.includes('UDP/DTLS/SCTP') && line.includes('webrtc-datachannel')) sawApplication = true;
      continue;
    }
    if (line.startsWith('a=ice-ufrag:')) data.u = line.slice(12).trim();
    else if (line.startsWith('a=ice-pwd:')) data.p = line.slice(10).trim();
    else if (line.startsWith('a=fingerprint:')) {
      const value = line.slice(14).trim();
      const sp = value.indexOf(' ');
      if (sp <= 0) return null;
      fingerprintAlgo = value.slice(0, sp).toLowerCase();
      const hex = value.slice(sp + 1).replace(/:/g, '').toLowerCase();
      if (!/^[0-9a-f]+$/.test(hex) || hex.length % 2 !== 0) return null;
      data.f = hexToB64Url(hex);
    } else if (line.startsWith('a=setup:')) setup = line.slice(8).trim();
    else if (line.startsWith('a=candidate:')) {
      const parts = line.slice(12).trim().split(/\s+/);
      // foundation component transport priority address port typ type ...
      if (parts.length < 8) return null;
      const component = Number(parts[1]);
      const transport = String(parts[2]).toLowerCase();
      const priority = Number(parts[3]);
      const address = parts[4];
      const port = Number(parts[5]);
      const typ = String(parts[7]).toLowerCase();
      const typeCode = typ === 'host' ? 0 : typ === 'srflx' ? 1 : typ === 'relay' ? 2 : -1;
      // Only UDP media-component candidates are needed for the DataChannel;
      // skip TCP ones if a browser happens to gather them as well.
      if (component !== 1 || transport !== 'udp') continue;
      if (typeCode < 0) return null;
      if (!address || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
      if (!Number.isFinite(priority) || priority < 0) return null;
      if (data.c.length >= MAX_CANDIDATES) return null;
      // Chrome hides LAN IPs behind an mDNS UUID hostname
      // ("xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.local"). Pack that 16-byte UUID
      // as "@" + base64url to keep the code short.
      const mdns = typeCode === 0
        ? /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.local$/i.exec(address)
        : null;
      const packedAddress = mdns ? '@' + hexToB64Url(mdns[1].replace(/-/g, '').toLowerCase()) : address;
      const entry = [packedAddress, port, Math.round(priority), typeCode];
      if (typeCode !== 0) {
        // srflx/relay candidates carry the base (mapped-from) address.
        const ri = parts.indexOf('raddr');
        const rpi = parts.indexOf('rport');
        const raddr = ri >= 0 && parts[ri + 1] ? parts[ri + 1] : '0.0.0.0';
        const rport = rpi >= 0 ? Number(parts[rpi + 1]) : 0;
        entry.push(raddr, Number.isInteger(rport) && rport >= 0 && rport <= 65535 ? rport : 0);
      }
      // Skip duplicate candidates (multiple STUN servers can yield the same one).
      const key = entry.join('|');
      if (!data._seen) data._seen = new Set();
      if (data._seen.has(key)) continue;
      data._seen.add(key);
      data.c.push(entry);
    }
  }
  if (!sawApplication || !data.u || !data.p || !data.f || !data.c.length) return null;
  if (fingerprintAlgo !== 'sha-256') return null;
  if (setup && setup !== 'actpass' && setup !== 'active' && setup !== 'passive' && setup !== 'holdconn') return null;
  if (data.u.length > 64 || data.p.length > 128 || data.f.length > 96 || data.s.length > 32) return null;
  if (!/^[A-Za-z0-9+/_-]+$/.test(data.u) || !/^[A-Za-z0-9+/_-]+$/.test(data.p)) return null;
  if (setup && setup !== (kind === 'offer' ? 'actpass' : 'active')) data.su = setup;
  delete data._seen;
  return data;
}

/** Rebuild a minimal data-channel SDP from the compact object. */
function unpackSdpCompact(data) {
  const kind = data.t === 'o' ? 'offer' : 'answer';
  const setup = data.su || (kind === 'offer' ? 'actpass' : 'active');
  const hex = b64UrlToHex(data.f);
  if (hex.length !== 64) throw new Error('bad fingerprint');
  const fingerprint = hex.toUpperCase().match(/../g).join(':');
  const lines = [
    'v=0',
    'o=- 1 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=extmap-allow-mixed',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
  ];
  data.c.forEach((cand, i) => {
    if (!Array.isArray(cand) || cand.length < 3) throw new Error('bad candidate');
    let address = String(cand[0]);
    const port = Number(cand[1]);
    const priority = Number(cand[2]);
    if (address.startsWith('@')) {
      const hex = b64UrlToHex(address.slice(1));
      const g = hex.length === 32 ? hex.match(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/) : null;
      if (!g) throw new Error('bad candidate');
      address = `${g[1]}-${g[2]}-${g[3]}-${g[4]}-${g[5]}.local`;
    }
    if (!address || address.length > 120 || /[\r\n\s]/.test(address)) throw new Error('bad candidate');
    if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('bad candidate');
    if (!Number.isFinite(priority) || priority < 0) throw new Error('bad candidate');
    const typeCode = cand.length > 3 ? Number(cand[3]) : 0;
    const typeName = typeCode === 1 ? 'srflx' : typeCode === 2 ? 'relay' : typeCode === 0 ? 'host' : '';
    if (!typeName) throw new Error('bad candidate');
    let extra = '';
    if (typeName !== 'host') {
      const raddr = String(cand[4] ?? '0.0.0.0');
      const rport = Number(cand[5] ?? 0);
      if (!raddr || raddr.length > 120 || /[\r\n\s]/.test(raddr)) throw new Error('bad candidate');
      if (!Number.isInteger(rport) || rport < 0 || rport > 65535) throw new Error('bad candidate');
      extra = ` raddr ${raddr} rport ${rport}`;
    }
    lines.push(`a=candidate:${i + 1} 1 udp ${Math.round(priority)} ${address} ${port} typ ${typeName}${extra}`);
  });
  lines.push(
    `a=ice-ufrag:${data.u}`,
    `a=ice-pwd:${data.p}`,
    'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${fingerprint}`,
    `a=setup:${setup}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
  );
  return { t: kind, sid: String(data.s || ''), sdp: `${lines.join('\r\n')}\r\n` };
}

export async function encodeSignal(obj) {
  // Compact path for regular offer/answer payloads.
  if (obj && (obj.t === 'offer' || obj.t === 'answer') && obj.sdp && typeof obj.sdp === 'string') {
    const compact = packSdpCompact(obj.t, obj.sid, obj.sdp);
    if (compact) {
      const bytes = new TextEncoder().encode(JSON.stringify(compact));
      const packed = await deflateBytes(bytes);
      if (packed) return COMPACT_PREFIX + bytesToB64Url(packed);
    }
  }
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  const packed = await deflateBytes(bytes);
  if (packed) return SIGNAL_PREFIX + bytesToB64Url(packed);
  return 'KL0:' + bytesToB64Url(bytes);
}

export async function decodeSignal(code) {
  const raw = String(code || '').trim().replace(/\s+/g, '');
  if (!raw) throw new Error('Код пустой.');
  try {
    if (raw.startsWith(COMPACT_PREFIX)) {
      const packed = b64UrlToBytes(raw.slice(COMPACT_PREFIX.length));
      const bytes = await inflateBytes(packed);
      const data = JSON.parse(new TextDecoder().decode(bytes));
      if (!data || (data.t !== 'o' && data.t !== 'a') || typeof data.u !== 'string' || typeof data.p !== 'string'
        || typeof data.f !== 'string' || !Array.isArray(data.c)) {
        throw new Error('bad compact payload');
      }
      return unpackSdpCompact(data);
    }
    if (raw.startsWith('KL1:')) {
      const packed = b64UrlToBytes(raw.slice(4));
      const bytes = await inflateBytes(packed);
      return JSON.parse(new TextDecoder().decode(bytes));
    }
    if (raw.startsWith('KL0:')) {
      return JSON.parse(new TextDecoder().decode(b64UrlToBytes(raw.slice(4))));
    }
    if (raw.startsWith('{')) return JSON.parse(raw);
  } catch (err) {
    throw new Error('Не удалось прочитать код. Скопируй его целиком, без пропусков.');
  }
  throw new Error('Это не код приглашения Короля Лестниц.');
}

export function randomId(prefix = 'p') {
  let s = '';
  try {
    const a = new Uint32Array(2);
    crypto.getRandomValues(a);
    s = a[0].toString(36) + a[1].toString(36);
  } catch {
    s = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }
  return `${prefix}-${s.slice(0, 10)}`;
}

function waitIceGathering(pc, timeoutMs = ICE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') { resolve(); return; }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { pc.removeEventListener('icegatheringstatechange', onState); } catch { /* ignore */ }
      clearTimeout(timer);
      resolve();
    };
    const onState = () => { if (pc.iceGatheringState === 'complete') finish(); };
    pc.addEventListener('icegatheringstatechange', onState);
    const timer = setTimeout(finish, timeoutMs);
  });
}

function parseMessage(raw) {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(String(raw)); } catch { return null; }
}

// ===========================================================================
// BroadcastChannel (same browser, multiple tabs)
// ===========================================================================
export class BroadcastHostTransport {
  constructor() {
    this.kind = 'broadcast';
    this.hostId = randomId('h');
    this.peers = new Map();
    this.channel = null;
    this.onPeerOpen = null;
    this.onMessage = null;
    this.onPeerClose = null;
    this.onError = null;
  }

  async start() {
    if (typeof BroadcastChannel === 'undefined') {
      throw new Error('Этот браузер не поддерживает BroadcastChannel — используй способ «По коду».');
    }
    this.channel = new BroadcastChannel(CHANNEL_NAME);
    this.channel.onmessage = (ev) => this._onChannel(ev.data);
  }

  _post(to, data) {
    try { this.channel?.postMessage({ mp: 'kl', v: 1, from: this.hostId, to, data }); } catch { /* channel closed */ }
  }

  _onChannel(m) {
    if (!m || m.mp !== 'kl') return;
    const from = m.from;
    const data = m.data;
    if (!from || !data || typeof data !== 'object') return;
    if (data.t === '__DISCOVER') {
      // Discovery is broadcast to '*': any open room answers.
      if (!this.peers.has(from)) this.peers.set(from, { id: from });
      this._post(from, { t: '__HOST_HERE' });
      this.onPeerOpen?.(from);
      return;
    }
    if (m.to !== this.hostId) return;
    if (!this.peers.has(from)) return;
    if (data.t === '__BYE') {
      this.peers.delete(from);
      this.onPeerClose?.(from);
      return;
    }
    this.onMessage?.(from, data);
  }

  async createOffer() { throw new Error('Для этого способа коды не нужны.'); }
  async acceptAnswer() { throw new Error('Для этого способа коды не нужны.'); }

  sendTo(peerId, data) {
    if (!this.peers.has(peerId)) return;
    this._post(peerId, data);
  }

  broadcast(data) {
    for (const id of this.peers.keys()) this._post(id, data);
  }

  dropPeer(peerId) {
    this.peers.delete(peerId);
  }

  close() {
    if (!this.channel) return;
    this._post('*', { t: '__HOST_CLOSED' });
    try { this.channel.close(); } catch { /* ignore */ }
    this.channel = null;
    this.peers.clear();
  }
}

export class BroadcastGuestTransport {
  constructor() {
    this.kind = 'broadcast';
    this.guestId = randomId('g');
    this.hostId = null;
    this.channel = null;
    this.onOpen = null;
    this.onMessage = null;
    this.onClose = null;
    this.onError = null;
    this._closed = false;
  }

  async join(timeoutMs = 3000) {
    if (typeof BroadcastChannel === 'undefined') {
      throw new Error('Этот браузер не поддерживает BroadcastChannel — используй способ «По коду».');
    }
    this.channel = new BroadcastChannel(CHANNEL_NAME);
    return new Promise((resolve, reject) => {
      let settled = false;
      let discoverTimer = null;
      const cleanup = () => {
        clearInterval(discoverTimer);
        clearTimeout(timeoutTimer);
        this.channel.onmessage = (ev) => this._onChannel(ev.data);
      };
      const finish = (fn, arg) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn(arg);
      };
      this.channel.onmessage = (ev) => {
        const m = ev.data;
        if (!m || m.mp !== 'kl' || m.to !== this.guestId) return;
        if (m.data && m.data.t === '__HOST_HERE') {
          this.hostId = m.from;
          finish(resolve, { hostId: m.from });
        }
      };
      const discover = () => {
        try { this.channel.postMessage({ mp: 'kl', v: 1, from: this.guestId, to: '*', data: { t: '__DISCOVER' } }); } catch { /* ignore */ }
      };
      discoverTimer = setInterval(discover, 350);
      const timeoutTimer = setTimeout(() => {
        finish(reject, new Error('Игра не найдена. Открой вторую вкладку этого браузера и в ней нажми «Создать игру».'));
      }, timeoutMs);
      discover();
    });
  }

  _onChannel(m) {
    if (this._closed || !m || m.mp !== 'kl' || m.from !== this.hostId) return;
    if (m.to !== this.guestId && m.to !== '*') return;
    const data = m.data;
    if (!data || typeof data !== 'object') return;
    if (data.t === '__HOST_CLOSED') { this._handleClosed(); return; }
    this.onMessage?.(data);
  }

  _handleClosed() {
    if (this._closed) return;
    this._closed = true;
    this.onClose?.();
  }

  send(data) {
    if (this._closed || !this.channel || !this.hostId) return;
    try { this.channel.postMessage({ mp: 'kl', v: 1, from: this.guestId, to: this.hostId, data }); } catch { /* ignore */ }
  }

  close() {
    this._closed = true;
    if (this.channel) {
      try { this.channel.close(); } catch { /* ignore */ }
      this.channel = null;
    }
  }
}

// ===========================================================================
// WebRTC DataChannel with manual copy-paste signaling (legacy fallback)
// ===========================================================================
export class WebRtcHostTransport {
  constructor() {
    this.kind = 'webrtc';
    this.hostId = randomId('h');
    this.pending = new Map(); // sid -> { sid, pc, dc, open }
    this.peers = new Map();   // sid -> { pc, dc }
    this.onPeerOpen = null;
    this.onMessage = null;
    this.onPeerClose = null;
    this.onError = null;
  }

  async createOffer() {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC не поддерживается этим браузером.');
    }
    // Only one invite is pending at a time: discard a stale unused offer.
    this._closePending();
    const sid = randomId('p');
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const entry = { sid, pc, dc: null, open: false };
    this.pending.set(sid, entry);
    const dc = pc.createDataChannel('korol', { ordered: true });
    entry.dc = dc;
    this._wireChannel(sid, entry, dc);
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'failed' || st === 'closed') this._connectionLost(sid, st);
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') this._connectionLost(sid, 'ice-failed');
    };
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitIceGathering(pc);
      if (!this.pending.has(sid) || pc.connectionState === 'closed') {
        throw new Error('Не удалось собрать сетевые адреса. Проверь подключение к сети.');
      }
      return await encodeSignal({ t: 'offer', sid, sdp: pc.localDescription.sdp });
    } catch (err) {
      if (this.pending.get(sid) === entry) this.pending.delete(sid);
      try { pc.close(); } catch { /* ignore */ }
      throw err;
    }
  }

  _wireChannel(sid, entry, dc) {
    dc.onopen = () => {
      entry.open = true;
      if (this.pending.get(sid) !== entry) return;
      this.pending.delete(sid);
      this.peers.set(sid, { pc: entry.pc, dc });
      this.onPeerOpen?.(sid);
    };
    dc.onmessage = (ev) => {
      if (!this.peers.has(sid)) return;
      const msg = parseMessage(ev.data);
      if (msg) this.onMessage?.(sid, msg);
    };
    dc.onclose = () => this._peerGone(sid);
    dc.onerror = () => { /* onclose / connection state handles cleanup */ };
  }

  _connectionLost(sid, reason) {
    const entry = this.pending.get(sid);
    if (entry) {
      this.pending.delete(sid);
      try { entry.pc.close(); } catch { /* ignore */ }
      if (!entry.open) {
        this.onError?.('Не удалось соединиться. Убедитесь, что вы в одной сети (Wi-Fi), и создайте новый код-приглашение.');
      }
      return;
    }
    if (this.peers.has(sid)) this._peerGone(sid);
    void reason;
  }

  _peerGone(sid) {
    const peer = this.peers.get(sid);
    if (!peer) return;
    this.peers.delete(sid);
    try { peer.dc.close(); } catch { /* ignore */ }
    try { peer.pc.close(); } catch { /* ignore */ }
    this.onPeerClose?.(sid);
  }

  _closePending() {
    for (const entry of this.pending.values()) {
      try { entry.dc?.close(); } catch { /* ignore */ }
      try { entry.pc.close(); } catch { /* ignore */ }
    }
    this.pending.clear();
  }

  async acceptAnswer(code) {
    let msg;
    try { msg = await decodeSignal(code); } catch (err) { throw new Error(err?.message || 'Некорректный код-ответ.'); }
    if (!msg || msg.t !== 'answer' || !msg.sdp || !msg.sid) {
      throw new Error('Это не код-ответ. Нужен код, который прислал друг после нажатия «Создать код-ответ».');
    }
    const entry = this.pending.get(msg.sid);
    if (!entry) {
      throw new Error('Код-ответ не подходит к текущему приглашению. Создай новый код-приглашение и попроси друга сгенерировать ответ заново.');
    }
    try {
      await entry.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
    } catch (err) {
      throw new Error('Не удалось применить код-ответ. Проверь, что код скопирован целиком.');
    }
    return { sid: msg.sid };
  }

  sendTo(peerId, data) {
    const peer = this.peers.get(peerId);
    if (!peer || peer.dc.readyState !== 'open') return;
    try { peer.dc.send(JSON.stringify(data)); } catch { /* ignore */ }
  }

  broadcast(data) {
    for (const id of this.peers.keys()) this.sendTo(id, data);
  }

  dropPeer(peerId) {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    this.peers.delete(peerId);
    try { peer.dc.close(); } catch { /* ignore */ }
    try { peer.pc.close(); } catch { /* ignore */ }
  }

  close() {
    this._closePending();
    for (const peer of this.peers.values()) {
      try { peer.dc.close(); } catch { /* ignore */ }
      try { peer.pc.close(); } catch { /* ignore */ }
    }
    this.peers.clear();
  }
}

export class WebRtcGuestTransport {
  constructor() {
    this.kind = 'webrtc';
    this._pc = null;
    this._dc = null;
    this._closed = false;
    this.onOpen = null;
    this.onMessage = null;
    this.onClose = null;
    this.onError = null;
  }

  async createAnswer(inviteCode) {
    let invite;
    try { invite = await decodeSignal(inviteCode); } catch (err) { throw new Error(err?.message || 'Некорректный код-приглашения.'); }
    if (!invite || invite.t !== 'offer' || !invite.sdp || !invite.sid) {
      throw new Error('Это не код-приглашение. Нужен код, который прислал хост после нажатия «Создать код-приглашение».');
    }
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC не поддерживается этим браузером. Используй способ «В двух вкладках этого браузера».');
    }
    this._cleanupConnection();
    this._closed = false;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this._pc = pc;
    pc.ondatachannel = (ev) => {
      if (this._pc !== pc) return;
      this._dc = ev.channel;
      this._wireChannel(ev.channel);
    };
    pc.onconnectionstatechange = () => {
      if (this._pc !== pc) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this._handleClosed();
    };
    pc.oniceconnectionstatechange = () => {
      if (this._pc !== pc) return;
      if (pc.iceConnectionState === 'failed') this._handleClosed();
    };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: invite.sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitIceGathering(pc);
      return await encodeSignal({ t: 'answer', sid: invite.sid, sdp: pc.localDescription.sdp });
    } catch (err) {
      if (this._pc === pc) this._cleanupConnection();
      throw new Error('Не удалось создать код-ответ. Проверь, что код-приглашение скопирован целиком.');
    }
  }

  _wireChannel(dc) {
    dc.onopen = () => {
      if (this._closed) return;
      this.onOpen?.();
    };
    dc.onmessage = (ev) => {
      if (this._closed) return;
      const msg = parseMessage(ev.data);
      if (msg) this.onMessage?.(msg);
    };
    dc.onclose = () => this._handleClosed();
    dc.onerror = () => { /* handled by onclose */ };
  }

  _handleClosed() {
    if (this._closed) return;
    this._closed = true;
    this.onClose?.();
  }

  _cleanupConnection() {
    if (this._dc) { try { this._dc.close(); } catch { /* ignore */ } }
    if (this._pc) { try { this._pc.close(); } catch { /* ignore */ } }
    this._dc = null;
    this._pc = null;
  }

  send(data) {
    if (this._closed || !this._dc || this._dc.readyState !== 'open') return;
    try { this._dc.send(JSON.stringify(data)); } catch { /* ignore */ }
  }

  close() {
    this._closed = true;
    this._cleanupConnection();
  }
}

// ===========================================================================
// WebRTC DataChannel with one-code automatic signaling (public MQTT brokers)
// ===========================================================================
export class AutoWebRtcHostTransport {
  constructor() {
    this.kind = 'webrtc';
    this.hostId = randomId('h');
    this.roomCode = '';
    this.pending = new Map();   // sid -> { sid, guestId, pc, dc, open, offerMsg, lastOfferAt, timer }
    this.peers = new Map();     // sid -> { pc, dc, guestId, open }
    this.guestLinks = new Map(); // guestId -> sid
    this.onPeerOpen = null;
    this.onMessage = null;
    this.onPeerClose = null;
    this.onError = null;
    this._sig = null;
    this._topics = null;
    this._closed = false;
    this._started = false;
  }

  async start() {
    if (this._started) return this.roomCode;
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC не поддерживается этим браузером.');
    }
    this._closed = false;
    this._started = true;
    this.roomCode = generateRoomCode();
    const root = roomTopic(this.roomCode);
    this._topics = {
      join: `${root}/join`,
      answer: `${root}/answer`,
      offer: `${root}/offer`,
    };
    this._sig = new MqttSignaling({
      onMessage: (topic, payload) => this._onSignal(topic, payload),
    });
    this._sig.subscribe(this._topics.join);
    this._sig.subscribe(this._topics.answer);
    try {
      await this._sig.connect();
    } catch (err) {
      this.close();
      throw new Error('Не удалось подключиться к сервису автоматического подключения. Проверь интернет или используй ручной режим.');
    }
    if (this._closed) throw new Error('Комната закрыта.');
    return this.roomCode;
  }

  _onSignal(topic, raw) {
    if (this._closed || !this._topics) return;
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || msg.v !== 3) return;
    if (topic === this._topics.join && msg.t === 'join') this._onJoin(msg);
    else if (topic === this._topics.answer && msg.t === 'answer') this._onAnswer(msg);
  }

  _onJoin(msg) {
    const guestId = String(msg.from || '');
    if (!/^[A-Za-z0-9_-]{4,48}$/.test(guestId)) return;
    const existingSid = this.guestLinks.get(guestId);
    if (existingSid) {
      if (this.peers.has(existingSid)) return; // already connected
      const pending = this.pending.get(existingSid);
      if (pending) {
        const now = Date.now();
        if (pending.offerMsg && now - pending.lastOfferAt > 700) {
          pending.lastOfferAt = now;
          this._sig?.publish(this._topics.offer, JSON.stringify(pending.offerMsg));
        }
        return;
      }
      this.guestLinks.delete(guestId);
    }
    if (this.pending.size + this.peers.size >= 12) return;

    const sid = randomId('p');
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const entry = {
      sid, guestId, pc, dc: null, open: false,
      offerMsg: null, lastOfferAt: 0, timer: null,
    };
    this.pending.set(sid, entry);
    this.guestLinks.set(guestId, sid);
    const dc = pc.createDataChannel('korol', { ordered: true });
    entry.dc = dc;
    this._wireChannel(sid, entry, dc);
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st !== 'failed' && st !== 'closed') return;
      if (this.pending.has(sid)) this._dropPending(sid);
      else if (this.peers.has(sid)) this._peerGone(sid);
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState !== 'failed') return;
      if (this.pending.has(sid)) this._dropPending(sid);
      else if (this.peers.has(sid)) this._peerGone(sid);
    };
    entry.timer = setTimeout(() => {
      if (this.pending.has(sid)) this._dropPending(sid);
    }, 25000);

    (async () => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await waitIceGathering(pc);
        if (this._closed || this.pending.get(sid) !== entry) return;
        entry.offerMsg = {
          v: 3, t: 'offer', to: guestId, sid,
          sdp: pc.localDescription.sdp,
        };
        entry.lastOfferAt = Date.now();
        this._sig?.publish(this._topics.offer, JSON.stringify(entry.offerMsg));
      } catch {
        if (this.pending.has(sid)) this._dropPending(sid);
      }
    })();
  }

  _onAnswer(msg) {
    const sid = String(msg.sid || '');
    const entry = this.pending.get(sid);
    if (!entry || entry.answered) return;
    if (String(msg.from || '') !== entry.guestId) return;
    if (!msg.sdp) return;
    entry.answered = true;
    entry.pc.setRemoteDescription({ type: 'answer', sdp: String(msg.sdp) }).catch(() => {
      if (this.pending.has(sid)) this._dropPending(sid);
    });
  }

  _wireChannel(sid, entry, dc) {
    dc.onopen = () => {
      if (this._closed) {
        try { dc.close(); } catch { /* ignore */ }
        return;
      }
      entry.open = true;
      if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
      if (this.pending.get(sid) !== entry) return;
      this.pending.delete(sid);
      this.peers.set(sid, { pc: entry.pc, dc, guestId: entry.guestId, open: true });
      this.onPeerOpen?.(sid);
    };
    dc.onmessage = (ev) => {
      if (!this.peers.has(sid)) return;
      const msg = parseMessage(ev.data);
      if (msg) this.onMessage?.(sid, msg);
    };
    dc.onclose = () => {
      if (this.peers.has(sid)) this._peerGone(sid);
      else if (this.pending.has(sid)) this._dropPending(sid);
    };
    dc.onerror = () => { /* onclose / connection state handles cleanup */ };
  }

  _dropPending(sid) {
    const entry = this.pending.get(sid);
    if (!entry) return;
    this.pending.delete(sid);
    if (entry.timer) clearTimeout(entry.timer);
    if (this.guestLinks.get(entry.guestId) === sid) this.guestLinks.delete(entry.guestId);
    try { entry.dc?.close(); } catch { /* ignore */ }
    try { entry.pc.close(); } catch { /* ignore */ }
  }

  _peerGone(sid) {
    const peer = this.peers.get(sid);
    if (!peer) {
      if (this.pending.has(sid)) this._dropPending(sid);
      return;
    }
    this.peers.delete(sid);
    if (this.guestLinks.get(peer.guestId) === sid) this.guestLinks.delete(peer.guestId);
    try { peer.dc.close(); } catch { /* ignore */ }
    try { peer.pc.close(); } catch { /* ignore */ }
    this.onPeerClose?.(sid);
  }

  sendTo(peerId, data) {
    const peer = this.peers.get(peerId);
    if (!peer || peer.dc.readyState !== 'open') return;
    try { peer.dc.send(JSON.stringify(data)); } catch { /* ignore */ }
  }

  broadcast(data) {
    for (const id of this.peers.keys()) this.sendTo(id, data);
  }

  dropPeer(peerId) {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    this.peers.delete(peerId);
    if (this.guestLinks.get(peer.guestId) === peerId) this.guestLinks.delete(peer.guestId);
    try { peer.dc.close(); } catch { /* ignore */ }
    try { peer.pc.close(); } catch { /* ignore */ }
  }

  close() {
    if (this._closed && !this._sig && !this.pending.size && !this.peers.size) return;
    this._closed = true;
    try { this._sig?.close(); } catch { /* ignore */ }
    this._sig = null;
    for (const sid of [...this.pending.keys()]) this._dropPending(sid);
    for (const peer of this.peers.values()) {
      try { peer.dc.close(); } catch { /* ignore */ }
      try { peer.pc.close(); } catch { /* ignore */ }
    }
    this.peers.clear();
    this.guestLinks.clear();
    this.onPeerOpen = null;
    this.onMessage = null;
    this.onPeerClose = null;
    this.onError = null;
  }
}

export class AutoWebRtcGuestTransport {
  constructor() {
    this.kind = 'webrtc';
    this._pc = null;
    this._dc = null;
    this._sid = null;
    this._guestId = randomId('g');
    this._sig = null;
    this._topics = null;
    this._joinTimer = null;
    this._openTimer = null;
    this._closed = false;
    this.onOpen = null;
    this.onMessage = null;
    this.onClose = null;
    this.onError = null;
  }

  async connect(roomCode) {
    if (this._closed) throw new Error('Соединение отменено.');
    const normalized = normalizeRoomCode(roomCode);
    if (!isValidRoomCode(normalized)) {
      throw new Error('Неверный код комнаты. Нужен код из 8 символов, который показывает хост (например, ABCD-EFGH).');
    }
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC не поддерживается этим браузером.');
    }
    const root = roomTopic(normalized);
    this._topics = {
      join: `${root}/join`,
      answer: `${root}/answer`,
      offer: `${root}/offer`,
    };
    this._sig = new MqttSignaling({
      onMessage: (topic, payload) => this._onSignal(topic, payload),
    });
    this._sig.subscribe(this._topics.offer);
    try {
      await this._sig.connect();
    } catch {
      this._cleanup();
      this._closed = true;
      throw new Error('Не удалось подключиться к сервису автоматического подключения. Проверь интернет или используй ручной режим.');
    }
    if (this._closed) {
      this._cleanup();
      throw new Error('Соединение отменено.');
    }
    this._startJoinLoop();
    this._openTimer = setTimeout(() => {
      if (this._closed) return;
      if (!this._dc || this._dc.readyState !== 'open') {
        this._fail('Хост не ответил. Проверь код комнаты и попробуй ещё раз.');
      }
    }, 30000);
    return true;
  }

  _startJoinLoop() {
    this._stopJoinLoop();
    const sendJoin = () => {
      if (this._closed || this._sid) return;
      this._sig?.publish(this._topics.join, JSON.stringify({
        v: 3, t: 'join', from: this._guestId,
      }));
    };
    sendJoin();
    this._joinTimer = setInterval(sendJoin, 1300);
  }

  _stopJoinLoop() {
    if (this._joinTimer) { clearInterval(this._joinTimer); this._joinTimer = null; }
  }

  _onSignal(topic, raw) {
    if (this._closed || !this._topics || topic !== this._topics.offer) return;
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || msg.v !== 3 || msg.t !== 'offer') return;
    if (msg.to !== this._guestId || !msg.sdp || !msg.sid) return;
    if (this._sid) return; // already handling an offer / connected
    this._sid = String(msg.sid);
    this._stopJoinLoop();
    void this._handleOffer(msg);
  }

  async _handleOffer(msg) {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this._pc = pc;
    pc.ondatachannel = (ev) => {
      if (this._pc !== pc) return;
      this._dc = ev.channel;
      this._wireChannel(ev.channel, pc);
    };
    pc.onconnectionstatechange = () => {
      if (this._pc !== pc) return;
      const st = pc.connectionState;
      if (st === 'failed' || st === 'closed') this._connectionFailed(pc);
    };
    pc.oniceconnectionstatechange = () => {
      if (this._pc !== pc) return;
      if (pc.iceConnectionState === 'failed') this._connectionFailed(pc);
    };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: String(msg.sdp) });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitIceGathering(pc);
      if (this._closed || this._pc !== pc) return;
      this._sig?.publish(this._topics.answer, JSON.stringify({
        v: 3, t: 'answer', from: this._guestId, sid: this._sid, sdp: pc.localDescription.sdp,
      }));
    } catch {
      if (this._pc === pc) this._fail('Не удалось создать ответ. Попробуй подключиться ещё раз.');
    }
  }

  _wireChannel(dc, pc) {
    dc.onopen = () => {
      if (this._closed || this._pc !== pc) return;
      if (this._openTimer) { clearTimeout(this._openTimer); this._openTimer = null; }
      // P2P is up; the signaling channel is no longer needed.
      try { this._sig?.close(); } catch { /* ignore */ }
      this._sig = null;
      this.onOpen?.();
    };
    dc.onmessage = (ev) => {
      if (this._closed) return;
      const msg = parseMessage(ev.data);
      if (msg) this.onMessage?.(msg);
    };
    dc.onclose = () => {
      if (this._pc === pc) this._handleClosed();
    };
    dc.onerror = () => { /* handled by onclose */ };
  }

  _connectionFailed(pc) {
    if (this._pc !== pc) return;
    if (this._dc && this._dc.readyState === 'open') return;
    this._fail('Не удалось соединиться с хостом. Проверь код комнаты, сеть и попробуй ещё раз.');
  }

  _handleClosed() {
    if (this._closed) return;
    this._closed = true;
    this._cleanup();
    this.onClose?.();
  }

  _fail(message) {
    if (this._closed) return;
    this._closed = true;
    this._cleanup();
    this.onError?.(message);
    this.onClose?.();
  }

  _cleanup() {
    this._stopJoinLoop();
    if (this._openTimer) { clearTimeout(this._openTimer); this._openTimer = null; }
    try { this._sig?.close(); } catch { /* ignore */ }
    this._sig = null;
    if (this._dc) { try { this._dc.close(); } catch { /* ignore */ } }
    if (this._pc) { try { this._pc.close(); } catch { /* ignore */ } }
    this._dc = null;
    this._pc = null;
  }

  send(data) {
    if (this._closed || !this._dc || this._dc.readyState !== 'open') return;
    try { this._dc.send(JSON.stringify(data)); } catch { /* ignore */ }
  }

  close() {
    this._closed = true;
    this._cleanup();
  }
}
