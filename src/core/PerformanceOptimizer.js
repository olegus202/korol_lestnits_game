// Automatic performance optimization for weak devices.
//
// Detects low-end hardware (few cores / low memory / software or old iGPU,
// coarse-pointer mobile devices, Save-Data), lowers the internal render
// resolution and disables the expensive bloom pass when frame rate drops, and
// exposes a `lowPower` flag so the main loop can throttle purely visual updates
// of distant rooms. When performance recovers, resolution is raised again
// gradually with hysteresis to avoid oscillation.

export function guessLowEndDevice() {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator;
  if (nav.connection?.saveData) return true;
  const cores = Number(nav.hardwareConcurrency) || 0;
  const mem = Number(nav.deviceMemory) || 0;
  if (cores && cores <= 2) return true;
  if (mem && mem <= 2) return true;
  let coarse = false;
  try { coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; } catch { /* ignore */ }
  const touch = (Number(nav.maxTouchPoints) || 0) > 1;
  if ((coarse || touch) && ((cores && cores <= 4) || (mem && mem <= 4))) return true;
  return false;
}

function detectGpuString(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return String(gl.getParameter(gl.RENDERER) || '');
  } catch {
    return '';
  }
}

export class PerformanceOptimizer {
  constructor(renderer, { lowEndGuess = false } = {}) {
    this.renderer = renderer;
    this.gpu = detectGpuString(renderer);
    const gpuLower = this.gpu.toLowerCase();
    let score = lowEndGuess ? 3 : 0;
    if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(gpuLower)) score += 5;
    else if (/intel.*(gma|hd graphics [2-5]\b|uhd graphics [0-9]{3}\b)|mali-[4-5]|adreno.*[2-4]\d{2}|powervr/.test(gpuLower)) score += 3;
    this.score = score;
    this.weak = score >= 3;
    this.veryWeak = score >= 5;

    // Dynamic resolution scale multiplier (applied on top of the quality DPR).
    this.scale = this.veryWeak ? 0.62 : this.weak ? 0.78 : 1;
    this.minScale = this.veryWeak ? 0.42 : 0.5;
    // Weak devices start without the bloom composer; stronger devices only
    // lose it if FPS stays low even at the minimum resolution.
    this.bloomOff = this.weak || this.veryWeak;
    this.reduced = this.weak || this.veryWeak;

    this.fps = 0;
    this._acc = 0;
    this._frames = 0;
    this._cooldown = 0;
    this._good = 0;
  }

  get lowPower() {
    return this.reduced || this.bloomOff || this.scale < 0.85;
  }

  /** Reset averaging after tab switches / loading stalls. */
  reset() {
    this._acc = 0;
    this._frames = 0;
    this._good = 0;
  }

  /**
   * Feed a frame's raw (unclamped) delta in seconds. Returns an event object:
   * { changed, scaleChanged, bloomChanged }. `changed` means main.js should
   * re-apply renderer settings.
   */
  sample(rawDt, { measure = true } = {}) {
    const none = { changed: false, scaleChanged: false, bloomChanged: false };
    if (!measure || (typeof document !== 'undefined' && document.hidden)) {
      this.reset();
      return none;
    }
    if (!Number.isFinite(rawDt) || rawDt <= 0 || rawDt > 0.25) {
      // Tab was hidden, a video/modal stalled the loop, etc. — ignore this frame.
      this.reset();
      return none;
    }
    this._acc += rawDt;
    this._frames += 1;
    this._cooldown = Math.max(0, this._cooldown - rawDt);
    if (this._acc < 1.2) return none;

    const fps = this._frames / this._acc;
    this.fps = Math.round(fps * 10) / 10;
    this._acc = 0;
    this._frames = 0;
    if (this._cooldown > 0) return none;

    let scaleChanged = false;
    let bloomChanged = false;
    if (fps < 42) {
      this._good = 0;
      if (this.scale > this.minScale + 1e-3) {
        this.scale = Math.max(this.minScale, Math.round((this.scale - 0.1) * 100) / 100);
        this.reduced = true;
        this._cooldown = 1.8;
        scaleChanged = true;
      } else if (!this.bloomOff) {
        this.bloomOff = true;
        this.reduced = true;
        this._cooldown = 2.0;
        bloomChanged = true;
      } else if (!this.reduced) {
        this.reduced = true;
        this._cooldown = 2.0;
      }
    } else if (fps > 56) {
      this._good += 1.2;
      if (this._good >= 6 && this.scale < 1) {
        this.scale = Math.min(1, Math.round((this.scale + 0.05) * 100) / 100);
        if (this.scale >= 0.95 && !this.bloomOff && !this.weak && !this.veryWeak) this.reduced = false;
        this._good = 0;
        this._cooldown = 2.5;
        scaleChanged = true;
      }
    } else {
      this._good = 0;
    }
    return { changed: scaleChanged || bloomChanged, scaleChanged, bloomChanged };
  }

  debug() {
    return {
      weak: this.weak,
      veryWeak: this.veryWeak,
      score: this.score,
      gpu: this.gpu,
      scale: this.scale,
      minScale: this.minScale,
      bloomOff: this.bloomOff,
      reduced: this.reduced,
      lowPower: this.lowPower,
      fps: this.fps,
    };
  }
}
