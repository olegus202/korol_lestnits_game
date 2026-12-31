// Network protocol version + legacy local transport boundary.
//
// Real multiplayer lives in Multiplayer.js (host-authoritative star over
// BroadcastChannel or WebRTC DataChannel — one-code auto signaling or manual
// copy-paste codes, see WebRtcTransport.js / MqttSignaling.js). Only
// NET_PROTOCOL_VERSION is used from this file by the multiplayer layer;
// LocalAdapter/createNetworkAdapter are kept for backwards compatibility and
// local tooling.

// v2: Field boxes/monsters became fully local per player (no Field snapshots
// in STATE/WELCOME); gift messages (GIFT_OFFER/RESPONSE/DONE/CANCEL) added.
// v3: room chat added (CHAT guest->host / host->all, recent history in WELCOME).
export const NET_PROTOCOL_VERSION = 3;

export class NetworkAdapter {
  constructor() { this.connected = false; }
  async connect() { throw new Error('connect() not implemented'); }
  disconnect() { this.connected = false; }
  send(_action) { throw new Error('send() not implemented'); }
  onAction(_handler) { throw new Error('onAction() not implemented'); }
  onStatus(_handler) { throw new Error('onStatus() not implemented'); }
}

/** Default offline adapter: everything is local and synchronous. */
export class LocalAdapter extends NetworkAdapter {
  constructor() {
    super();
    this.connected = true;
    this._handlers = new Set();
    this._statusHandlers = new Set();
    this.role = 'local';
  }
  async connect() { this.connected = true; this._emitStatus('connected'); }
  disconnect() { this.connected = false; this._emitStatus('disconnected'); }
  onAction(handler) { this._handlers.add(handler); return () => this._handlers.delete(handler); }
  onStatus(handler) { this._statusHandlers.add(handler); return () => this._statusHandlers.delete(handler); }
  _emitStatus(s) { for (const h of this._statusHandlers) h(s); }
  send(action) {
    // Local play: dispatch the action to local game handlers asynchronously.
    const envelope = { ...action, v: NET_PROTOCOL_VERSION };
    for (const h of this._handlers) h(envelope);
    return true;
  }
}

export function createNetworkAdapter(mode = 'local') {
  if (mode === 'local') return new LocalAdapter();
  // Placeholder for the future online adapter. Keeps call-sites stable.
  console.warn(`[net] adapter "${mode}" is not implemented yet, falling back to local`);
  return new LocalAdapter();
}
