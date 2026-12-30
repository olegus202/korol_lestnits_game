// Procedural WebAudio sound effects + subtle room/field ambience. No audio files needed.
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.ambGain = null;
    this.noiseBuffer = null;
    this.settings = { volume: 0.8, sfx: 0.8, ambience: true };
    this.ambienceProfile = 'none';
    this._ambNodes = [];
    this._lastStep = 0;
    this._unlocked = false;
  }

  get unlocked() { return this._unlocked && this.ctx && this.ctx.state === 'running'; }

  setSettings(partial) {
    Object.assign(this.settings, partial);
    if (this.master) this.master.gain.value = this.settings.volume;
    if (this.sfxGain) this.sfxGain.gain.value = this.settings.sfx;
    if (this.ambGain) this.ambGain.gain.value = this.settings.ambience ? 0.55 : 0;
  }

  // Must be called from a user gesture at least once (click / keydown / intro click).
  unlock() {
    if (!this.ctx) this._create();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this._unlocked = true;
  }

  _create() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.settings.volume;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.settings.sfx;
      this.sfxGain.connect(this.master);
      this.ambGain = this.ctx.createGain();
      this.ambGain.gain.value = this.settings.ambience ? 0.55 : 0;
      this.ambGain.connect(this.master);
      // 2 second noise buffer
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
      this.noiseBuffer = buf;
      // unlock on any subsequent interaction
      const resume = () => { if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {}); };
      window.addEventListener('pointerdown', resume, { passive: true });
      window.addEventListener('keydown', resume, { passive: true });
    } catch (err) {
      console.warn('[audio] init failed', err);
    }
  }

  setVideoVolume(video) {
    if (video) video.volume = Math.max(0, Math.min(1, this.settings.volume));
  }

  _tone({ freq = 440, endFreq = null, type = 'sine', dur = 0.15, gain = 0.2, delay = 0, slide = 'exp' }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) {
      if (slide === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t0 + dur);
      else osc.frequency.linearRampToValueAtTime(endFreq, t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.sfxGain);
    osc.start(t0); osc.stop(t0 + dur + 0.03);
  }

  _noise({ dur = 0.2, gain = 0.15, freq = 1000, q = 0.8, type = 'bandpass', delay = 0 }) {
    if (!this.ctx || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type; filt.frequency.value = freq; filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt); filt.connect(g); g.connect(this.sfxGain);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  play(name, opts = {}) {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const p = opts.pitch ?? 1;
    switch (name) {
      case 'click': this._tone({ freq: 620 * p, endFreq: 440 * p, type: 'triangle', dur: 0.07, gain: 0.12 }); break;
      case 'pickup':
        this._tone({ freq: 330, endFreq: 560, type: 'triangle', dur: 0.12, gain: 0.18 });
        this._noise({ dur: 0.12, gain: 0.12, freq: 700 });
        break;
      case 'deliver':
        [523, 659, 784].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.16, gain: 0.16, delay: i * 0.07 }));
        break;
      case 'coin':
        this._tone({ freq: 1320, endFreq: 1760, type: 'square', dur: 0.08, gain: 0.07 });
        this._tone({ freq: 1760, type: 'square', dur: 0.16, gain: 0.06, delay: 0.07 });
        break;
      case 'buy':
        [392, 523, 659, 1046].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.22, gain: 0.14, delay: i * 0.065 }));
        break;
      case 'denied':
        this._tone({ freq: 180, endFreq: 130, type: 'sawtooth', dur: 0.18, gain: 0.1 });
        this._tone({ freq: 150, endFreq: 110, type: 'sawtooth', dur: 0.2, gain: 0.09, delay: 0.12 });
        break;
      case 'correct':
        this._tone({ freq: 660, type: 'triangle', dur: 0.14, gain: 0.16 });
        this._tone({ freq: 990, type: 'triangle', dur: 0.24, gain: 0.14, delay: 0.09 });
        break;
      case 'wrong':
        this._tone({ freq: 220, endFreq: 140, type: 'sawtooth', dur: 0.28, gain: 0.12 });
        this._tone({ freq: 160, endFreq: 90, type: 'square', dur: 0.3, gain: 0.08, delay: 0.12 });
        break;
      case 'caught':
        this._tone({ freq: 420, endFreq: 55, type: 'sawtooth', dur: 0.8, gain: 0.18 });
        this._noise({ dur: 0.8, gain: 0.25, freq: 240, q: 0.4, type: 'lowpass' });
        break;
      case 'wake':
        this._tone({ freq: 160, endFreq: 280, type: 'sawtooth', dur: 0.3, gain: 0.12 });
        this._tone({ freq: 240, endFreq: 420, type: 'square', dur: 0.35, gain: 0.08, delay: 0.14 });
        break;
      case 'jump': this._tone({ freq: 300, endFreq: 480, type: 'sine', dur: 0.13, gain: 0.1 }); break;
      case 'land': this._noise({ dur: 0.09, gain: 0.12, freq: 180, type: 'lowpass' }); break;
      case 'hit':
        this._noise({ dur: 0.2, gain: 0.25, freq: 300, q: 0.5, type: 'lowpass' });
        this._tone({ freq: 110, endFreq: 60, type: 'sawtooth', dur: 0.22, gain: 0.16 });
        break;
      case 'fall': this._tone({ freq: 500, endFreq: 90, type: 'sine', dur: 0.35, gain: 0.12 }); break;
      case 'unlock':
        [523, 659, 784, 1046, 1318].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.3, gain: 0.14, delay: i * 0.09 }));
        break;
      case 'boxExpire': this._tone({ freq: 300, endFreq: 180, type: 'sine', dur: 0.25, gain: 0.08 }); break;
      case 'gateLocked': this._tone({ freq: 120, endFreq: 95, type: 'square', dur: 0.15, gain: 0.1 }); break;
      default: break;
    }
  }

  step(surface = 'hard') {
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this._lastStep < 260) return;
    this._lastStep = now;
    this._noise({ dur: 0.055, gain: surface === 'soft' ? 0.04 : 0.06, freq: surface === 'soft' ? 220 : 420, q: 0.9 });
  }

  // ---------------- Ambience ----------------
  setAmbience(profile) {
    if (profile === this.ambienceProfile) return;
    if (!this.ctx) return; // wait until audio is unlocked, caller re-applies when ctx exists
    this.ambienceProfile = profile;
    this._stopAmbience();
    if (profile === 'none' || !this.settings.ambience) return;
    const t0 = this.ctx.currentTime;
    const layer = this.ctx.createGain();
    layer.gain.setValueAtTime(0.0001, t0);
    layer.gain.exponentialRampToValueAtTime(profile === 'field' ? 0.16 : 0.1, t0 + 1.6);
    layer.connect(this.ambGain);
    const nodes = [layer];

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer; src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = profile === 'field' ? 'bandpass' : 'lowpass';
    filt.frequency.value = profile === 'field' ? 560 : 160;
    filt.Q.value = profile === 'field' ? 0.35 : 0.7;
    const g = this.ctx.createGain();
    g.gain.value = profile === 'field' ? 0.65 : 1;
    src.connect(filt); filt.connect(g); g.connect(layer);
    src.start();
    nodes.push(src);

    const hum = this.ctx.createOscillator();
    hum.type = 'sine';
    hum.frequency.value = profile === 'field' ? 68 : 50;
    const humG = this.ctx.createGain();
    humG.gain.value = profile === 'field' ? 0.05 : 0.11;
    hum.connect(humG); humG.connect(layer);
    hum.start();
    nodes.push(hum);

    if (profile === 'indoor') {
      const hum2 = this.ctx.createOscillator();
      hum2.type = 'triangle'; hum2.frequency.value = 100;
      const h2g = this.ctx.createGain(); h2g.gain.value = 0.035;
      hum2.connect(h2g); h2g.connect(layer); hum2.start();
      nodes.push(hum2);
    }
    // slow LFO for wind breathing
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = profile === 'field' ? 0.11 : 0.05;
    const lfoG = this.ctx.createGain(); lfoG.gain.value = profile === 'field' ? 0.07 : 0.03;
    lfo.connect(lfoG); lfoG.connect(g.gain); lfo.start();
    nodes.push(lfo);

    this._ambNodes = nodes.map((n) => ({ node: n, layer: n === layer }));
    this._ambLayer = layer;
  }

  _stopAmbience() {
    if (!this.ctx) return;
    if (this._ambLayer) {
      const t = this.ctx.currentTime;
      try {
        this._ambLayer.gain.cancelScheduledValues(t);
        this._ambLayer.gain.setTargetAtTime(0.0001, t, 0.25);
      } catch { /* ignore */ }
      const layer = this._ambLayer;
      setTimeout(() => { try { layer.disconnect(); } catch { /* ignore */ } }, 900);
    }
    for (const { node } of this._ambNodes || []) {
      if (node.stop) { try { node.stop(this.ctx.currentTime + 0.6); } catch { /* ignore */ } }
    }
    this._ambNodes = [];
    this._ambLayer = null;
  }
}
