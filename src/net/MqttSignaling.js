// Minimal MQTT 3.1.1-over-WebSocket signaling for one-code WebRTC rooms.
//
// A static GitHub Pages site has no backend of its own. To let a guest connect
// by entering only a short room code (without sending an answer code back to
// the host), the two browsers need a tiny rendezvous channel to exchange their
// WebRTC offer/answer. This module uses free public MQTT brokers over secure
// WebSockets (no account, no API key, no library). Only connection metadata
// (SDP offer/answer) passes through them; the game itself runs over a direct
// WebRTC DataChannel. No messages are retained on the broker, so an old room
// code stops existing as soon as the host closes the tab.
//
// MQTT packet subset used here:
//   CONNECT / CONNACK, SUBSCRIBE / SUBACK, PUBLISH (QoS 0), PINGREQ, DISCONNECT.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

const ROOM_ROOT = 'korol-lestnits-mp/v3';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_LENGTH = 8;

export function generateRoomCode() {
  let raw = '';
  try {
    const bytes = new Uint8Array(ROOM_LENGTH);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) raw += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  } catch {
    for (let i = 0; i < ROOM_LENGTH; i++) {
      raw += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function normalizeRoomCode(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidRoomCode(code) {
  const s = normalizeRoomCode(code);
  return s.length === ROOM_LENGTH && !/[01IO]/.test(s);
}

export function roomTopic(code) {
  return `${ROOM_ROOT}/${normalizeRoomCode(code)}`;
}

// ---------------------------------------------------------------------------
// MQTT wire helpers
// ---------------------------------------------------------------------------
function concatBytes(...chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

function mqttString(str) {
  const bytes = encoder.encode(String(str));
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function remainingLength(n) {
  const out = [];
  let x = Math.max(0, Math.floor(n));
  do {
    let b = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) b |= 0x80;
    out.push(b);
  } while (x > 0);
  return out;
}

function buildPacket(headerByte, body) {
  const rem = remainingLength(body.length);
  const out = new Uint8Array(1 + rem.length + body.length);
  out[0] = headerByte;
  out.set(rem, 1);
  out.set(body, 1 + rem.length);
  return out;
}

function connectPacket(clientId) {
  const body = concatBytes(
    mqttString('MQTT'),
    new Uint8Array([4, 0x02, 0, 60]), // level 3.1.1, clean session, keepalive 60 s
    mqttString(clientId),
  );
  return buildPacket(0x10, body);
}

function subscribePacket(packetId, topic) {
  const id = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const body = concatBytes(id, mqttString(topic), new Uint8Array([0])); // QoS 0
  return buildPacket(0x82, body);
}

function publishPacket(topic, payloadBytes) {
  return buildPacket(0x30, concatBytes(mqttString(topic), payloadBytes));
}

function pubackPacket(packetId) {
  return new Uint8Array([0x40, 0x02, (packetId >> 8) & 0xff, packetId & 0xff]);
}

function parsePackets(state, chunk) {
  state.buf = state.buf.length ? concatBytes(state.buf, chunk) : chunk;
  const packets = [];
  while (state.buf.length >= 2) {
    const header = state.buf[0];
    let mult = 1;
    let len = 0;
    let i = 1;
    let complete = false;
    while (i < state.buf.length) {
      const b = state.buf[i++];
      len += (b & 0x7f) * mult;
      if ((b & 0x80) === 0) { complete = true; break; }
      mult *= 128;
      if (mult > 128 ** 4) return packets;
    }
    if (!complete) break;
    if (state.buf.length < i + len) break;
    const body = state.buf.slice(i, i + len);
    state.buf = state.buf.slice(i + len);
    packets.push({ header, body });
  }
  return packets;
}

class MqttBrokerConnection {
  constructor(url, { clientId, onMessage, onClose } = {}) {
    this.url = url;
    this.clientId = clientId;
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.ws = null;
    this.connected = false;
    this._closedByUser = false;
    this._buffer = { buf: new Uint8Array(0) };
    this._packetId = 1;
    this._pingTimer = null;
  }

  connect(timeoutMs = 5000) {
    if (this.connected) return Promise.resolve(this);
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      const finish = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          try { ws?.close(); } catch { /* ignore */ }
          reject(err);
        } else {
          resolve(this);
        }
      };
      const timer = setTimeout(() => finish(new Error('Таймаут подключения к серверу сигнализации.')), timeoutMs);
      try {
        ws = new WebSocket(this.url, 'mqtt');
      } catch (err) {
        finish(err instanceof Error ? err : new Error('WebSocket недоступен.'));
        return;
      }
      this.ws = ws;
      try { ws.binaryType = 'arraybuffer'; } catch { /* ignore */ }
      ws.onopen = () => {
        if (this._closedByUser) { try { ws.close(); } catch { /* ignore */ } return; }
        try { ws.send(connectPacket(this.clientId)); } catch (err) { finish(err); }
      };
      ws.onmessage = (ev) => {
        const data = ev.data;
        if (data instanceof ArrayBuffer) {
          this._onBytes(new Uint8Array(data), finish);
        } else if (ArrayBuffer.isView(data)) {
          this._onBytes(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), finish);
        } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
          data.arrayBuffer().then((buf) => this._onBytes(new Uint8Array(buf), finish)).catch(() => {});
        }
      };
      ws.onerror = () => finish(new Error('Не удалось подключиться к серверу сигнализации.'));
      ws.onclose = () => {
        const wasConnected = this.connected;
        this._cleanup();
        if (!settled) finish(new Error('Сервер сигнализации закрыл соединение.'));
        else if (wasConnected && !this._closedByUser) this.onClose?.();
      };
    });
  }

  _onBytes(bytes, finish) {
    let packets;
    try { packets = parsePackets(this._buffer, bytes); } catch { return; }
    for (const { header, body } of packets) {
      const type = (header >> 4) & 0x0f;
      if (type === 2) { // CONNACK
        const code = body.length >= 2 ? body[1] : 1;
        if (code === 0) {
          this.connected = true;
          this._startPing();
          finish(null);
        } else {
          finish(new Error(`Сервер сигнализации отклонил подключение (MQTT ${code}).`));
        }
      } else if (type === 3) { // PUBLISH
        if (body.length < 2) continue;
        const qos = (header >> 1) & 0x03;
        const topicLen = (body[0] << 8) | body[1];
        if (body.length < 2 + topicLen) continue;
        const topic = decoder.decode(body.subarray(2, 2 + topicLen));
        let off = 2 + topicLen;
        let packetId = 0;
        if (qos > 0) {
          if (body.length < off + 2) continue;
          packetId = (body[off] << 8) | body[off + 1];
          off += 2;
        }
        if (qos === 1) this._sendRaw(pubackPacket(packetId));
        const payload = decoder.decode(body.subarray(off));
        try { this.onMessage?.(topic, payload); } catch { /* listener must not break socket */ }
      }
    }
  }

  _startPing() {
    if (this._pingTimer) return;
    this._pingTimer = setInterval(() => {
      if (this.connected) this._sendRaw(new Uint8Array([0xc0, 0x00]));
    }, 25000);
  }

  _sendRaw(bytes) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try { this.ws.send(bytes); return true; } catch { return false; }
  }

  subscribe(topic) {
    if (!this.connected) return false;
    const id = this._packetId++;
    if (this._packetId > 0xffff) this._packetId = 1;
    return this._sendRaw(subscribePacket(id, topic));
  }

  publish(topic, payload) {
    if (!this.connected) return false;
    const bytes = typeof payload === 'string' ? encoder.encode(payload) : payload;
    return this._sendRaw(publishPacket(topic, bytes));
  }

  _cleanup() {
    this.connected = false;
    if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
    this.ws = null;
  }

  close() {
    this._closedByUser = true;
    if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
    try {
      if (this.ws && this.ws.readyState === 1) this.ws.send(new Uint8Array([0xe0, 0x00]));
    } catch { /* ignore */ }
    try { this.ws?.close(); } catch { /* ignore */ }
    this._cleanup();
  }
}

/**
 * Multi-broker signaling client. It connects to every public broker in
 * parallel, resolves as soon as one is ready, and sends/receives messages on
 * all connected brokers. Both peers only need to share one reachable broker;
 * duplicate deliveries are filtered by the transport layer.
 */
export class MqttSignaling {
  constructor({ brokers = MQTT_BROKERS, onMessage } = {}) {
    this.brokers = Array.isArray(brokers) && brokers.length ? [...brokers] : [...MQTT_BROKERS];
    this.onMessage = onMessage;
    this.clientId = `kl-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    this._conns = new Map(); // url -> { conn, promise }
    this._topics = new Set();
    this._reconnectTimers = new Map();
    this._closed = false;
  }

  _connectBroker(url) {
    if (this._closed) return Promise.reject(new Error('Сигнализация закрыта.'));
    const prev = this._conns.get(url);
    if (prev?.conn?.connected) return Promise.resolve(prev.conn);
    if (prev?.promise) return prev.promise;
    const rec = { conn: null, promise: null };
    const conn = new MqttBrokerConnection(url, {
      clientId: this.clientId,
      onMessage: (topic, payload) => {
        if (!this._closed) {
          try { this.onMessage?.(topic, payload, url); } catch { /* ignore */ }
        }
      },
      onClose: () => {
        if (this._closed) return;
        rec.promise = null;
        const old = this._reconnectTimers.get(url);
        if (old) clearTimeout(old);
        this._reconnectTimers.set(url, setTimeout(() => {
          this._reconnectTimers.delete(url);
          if (this._closed) return;
          this._connectBroker(url).catch(() => {});
        }, 3000));
      },
    });
    rec.conn = conn;
    this._conns.set(url, rec);
    rec.promise = conn.connect(5000)
      .then(() => {
        for (const topic of this._topics) {
          try { conn.subscribe(topic); } catch { /* ignore */ }
        }
        return conn;
      })
      .catch((err) => {
        rec.promise = null;
        throw err;
      });
    return rec.promise;
  }

  /** Resolves when at least one broker is connected; the rest keep connecting. */
  connect() {
    if (this._closed) return Promise.reject(new Error('Сигнализация закрыта.'));
    const attempts = this.brokers.map((url) => this._connectBroker(url)
      .then((conn) => ({ conn }))
      .catch((err) => ({ err })));
    return new Promise((resolve, reject) => {
      let pending = attempts.length;
      let done = false;
      let lastErr = null;
      for (const attempt of attempts) {
        attempt.then((res) => {
          if (done) return;
          if (res.err) {
            lastErr = res.err;
            pending -= 1;
            if (pending === 0) {
              done = true;
              reject(lastErr || new Error('Нет доступных серверов сигнализации.'));
            }
            return;
          }
          done = true;
          resolve(res.conn);
        });
      }
    });
  }

  get connected() {
    for (const rec of this._conns.values()) if (rec.conn?.connected) return true;
    return false;
  }

  subscribe(topic) {
    const t = String(topic || '');
    if (!t) return;
    this._topics.add(t);
    for (const rec of this._conns.values()) {
      if (rec.conn?.connected) {
        try { rec.conn.subscribe(t); } catch { /* ignore */ }
      }
    }
  }

  publish(topic, payload) {
    let sent = false;
    for (const rec of this._conns.values()) {
      if (rec.conn?.connected) {
        try { if (rec.conn.publish(topic, payload)) sent = true; } catch { /* ignore */ }
      }
    }
    return sent;
  }

  close() {
    if (this._closed) return;
    this._closed = true;
    for (const timer of this._reconnectTimers.values()) clearTimeout(timer);
    this._reconnectTimers.clear();
    for (const rec of this._conns.values()) {
      try { rec.conn?.close(); } catch { /* ignore */ }
    }
    this._conns.clear();
    this._topics.clear();
  }
}
