// Lightweight performance helper for weak devices.
//
// IMPORTANT: it never changes the picture — no reduced resolution, no disabled
// bloom, no removed decorations or antialiasing. Only CPU-side scheduling of
// distant, purely visual animations is throttled (see `lowPower` in main.js),
// so gameplay, physics and the visual look stay identical to stronger devices.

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
    // Only scheduling of off-screen/distant visual animations is affected.
    this.lowPower = this.weak || this.veryWeak;

    this.fps = 0;
    this._acc = 0;
    this._frames = 0;
    this._lowFpsTime = 0;
    this._goodTime = 0;
  }

  reset() {
    this._acc = 0;
    this._frames = 0;
    this._lowFpsTime = 0;
    this._goodTime = 0;
  }

  /** Measure FPS; may toggle lowPower for throttling far visual updates only. */
  sample(rawDt, { measure = true } = {}) {
    if (!measure || (typeof document !== 'undefined' && document.hidden)) {
      this.reset();
      return;
    }
    if (!Number.isFinite(rawDt) || rawDt <= 0 || rawDt > 0.25) {
      this.reset();
      return;
    }
    this._acc += rawDt;
    this._frames += 1;
    if (this._acc < 1.2) return;
    const fps = this._frames / this._acc;
    this.fps = Math.round(fps * 10) / 10;
    this._acc = 0;
    this._frames = 0;

    if (this.weak || this.veryWeak) {
      this.lowPower = true;
      return;
    }
    if (fps < 34) {
      this._lowFpsTime += 1.2;
      this._goodTime = 0;
      if (this._lowFpsTime >= 2.4) this.lowPower = true;
    } else if (fps > 52) {
      this._goodTime += 1.2;
      this._lowFpsTime = 0;
      if (this._goodTime >= 8) this.lowPower = false;
    } else {
      this._lowFpsTime = 0;
      this._goodTime = 0;
    }
  }

  debug() {
    return {
      weak: this.weak,
      veryWeak: this.veryWeak,
      score: this.score,
      gpu: this.gpu,
      lowPower: this.lowPower,
      fps: this.fps,
      // Kept in the debug object for compatibility: visuals are never altered.
      scale: 1,
      bloomOff: false,
    };
  }
}
