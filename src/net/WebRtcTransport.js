// Serverless transports for multiplayer.
//
// Two ways to connect without any third-party programs, servers or sites:
//   1. BroadcastChannel — two or more tabs of the same browser (zero setup).
//   2. WebRTC DataChannel with manual copy-paste signaling codes.
//      No STUN/TURN servers are configured (`iceServers: []`), so browsers
//      exchange only direct (host) candidates: this works on one computer in
//      different browsers and between devices on the same Wi-Fi / LAN.
//
// Host side is a star: every guest keeps one link to the host, the host
// relays state between guests. `sendTo` / `broadcast` / callbacks are uniform
// for both transports so the multiplayer controller does not care which one
// is used.

const CHANNEL_NAME = 'korol-lestnits-mp-v1';
const SIGNAL_PREFIX = 'KL1:';
const ICE_TIMEOUT_MS = 2800;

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

export async function encodeSignal(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  const packed = await deflateBytes(bytes);
  if (packed) return SIGNAL_PREFIX + bytesToB64Url(packed);
  return 'KL0:' + bytesToB64Url(bytes);
}

export async function decodeSignal(code) {
  const raw = String(code || '').trim().replace(/\s+/g, '');
  if (!raw) throw new Error('Код пустой.');
  try {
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
// WebRTC DataChannel with manual signaling (no ICE servers)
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
    const pc = new RTCPeerConnection({ iceServers: [] });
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
    const pc = new RTCPeerConnection({ iceServers: [] });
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
