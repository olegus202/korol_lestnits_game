// Intro sequence: loader -> image 1 -> image 2 -> intro video -> game.
// Runs on a black backdrop, fades each slide smoothly and cannot be skipped.

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export class IntroController {
  constructor({ onDone, audio }) {
    this.onDone = onDone;
    this.audio = audio;
    this.el = {
      root: document.getElementById('intro'),
      stage: document.getElementById('intro-stage'),
      loader: document.getElementById('intro-loader'),
      fill: document.getElementById('intro-loader-fill'),
      text: document.getElementById('intro-loader-text'),
      unmute: document.getElementById('intro-unmute'),
      credit: document.getElementById('intro-credit'),
    };
    this.finished = false;
    this.playing = false;
    this._aborted = false;
    this._waitResolvers = [];
    this._currentVideo = null;
    this._currentAudio = null;

    this.el.unmute.addEventListener('click', () => this._enableSound());
  }

  // ---------------------------------------------------------------- loader
  setProgress(ratio, text = null) {
    const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    if (this.el.fill) this.el.fill.style.width = `${pct}%`;
    if (text && this.el.text) this.el.text.textContent = text;
  }

  hideLoader() {
    this.el.loader?.classList.add('is-hidden');
  }

  // ---------------------------------------------------------------- sequence
  async playSequence(assets) {
    if (this.playing || this.finished) return;
    this.playing = true;
    this._aborted = false;
    this.hideLoader();
    await sleep(380);

    // Slide 1: Programming&modeling.png
    const ok1 = await this._showImage(assets.intro.image1Url, 'intro-img-1', 'Programming & modeling');
    if (this._aborted || this.finished) return;
    void ok1;

    // Slide 2: Tihon.jpg
    if (!this._aborted) await this._showImage(assets.intro.image2Url, 'intro-img-2', '¿Tihón?');
    if (this._aborted || this.finished) return;

    // Slide 3: intro video (with sound if browser allows)
    if (!this._aborted) await this._playVideo(assets.intro.videoUrl);
    if (this.finished) return;
    this._complete();
  }

  _wait(ms) {
    return new Promise((resolve) => {
      if (this._aborted) { resolve(); return; }
      let done = false;
      const finish = () => { if (done) return; done = true; resolve(); };
      const timer = setTimeout(finish, ms);
      this._waitResolvers.push(() => { clearTimeout(timer); finish(); });
    });
  }

  async _showImage(url, className, caption = '') {
    const img = new Image();
    img.className = `intro-media ${className}`;
    img.alt = '';
    img.decoding = 'async';
    const loaded = new Promise((resolve) => {
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
    });
    img.src = url;
    this.el.stage.appendChild(img);
    const ok = await Promise.race([loaded, sleep(2500).then(() => true)]);
    if (this._aborted || this.finished) { img.remove(); return false; }
    if (!ok) { img.remove(); return false; }
    // force reflow so the transition always runs
    void img.offsetWidth;
    img.classList.add('is-visible');
    if (this.el.credit) this.el.credit.textContent = caption;
    await sleep(950);
    if (this._aborted || this.finished) { img.remove(); return false; }
    await this._wait(1650);
    img.classList.remove('is-visible');
    if (this.el.credit) this.el.credit.textContent = '';
    await this._wait(950);
    img.remove();
    return true;
  }

  async _playVideo(url) {
    const video = document.createElement('video');
    video.className = 'intro-media';
    video.src = url;
    video.playsInline = true;
    video.preload = 'auto';
    video.setAttribute('playsinline', '');
    if (this.el.credit) this.el.credit.textContent = 'Загрузка…';
    this.el.stage.appendChild(video);
    this._currentVideo = video;
    if (this.audio) this.audio.setVideoVolume(video);

    // Wait for metadata (or fail softly & skip)
    const ready = await new Promise((resolve) => {
      let settled = false;
      const ok = () => { if (!settled) { settled = true; resolve(true); } };
      const bad = () => { if (!settled) { settled = true; resolve(false); } };
      video.addEventListener('loadeddata', ok, { once: true });
      video.addEventListener('canplay', ok, { once: true });
      video.addEventListener('error', bad, { once: true });
      setTimeout(() => { if (!settled) { settled = true; resolve(video.readyState >= 2); } }, 3500);
    });
    if (this._aborted || this.finished) { video.remove(); return; }
    if (!ready) { video.remove(); return; }

    video.classList.add('is-visible');
    this.audio?.setVideoVolume(video);
    this.audio?.setAmbience('none');

    const playPromise = video.play();
    let needsUnmute = false;
    try {
      if (playPromise && typeof playPromise.then === 'function') await playPromise;
    } catch {
      // Autoplay with sound was blocked -> retry muted with an "enable sound" button.
      try {
        video.muted = true;
        needsUnmute = true;
        await video.play();
      } catch {
        // Even muted autoplay failed: show the big unmute/play button and wait for a click.
        needsUnmute = true;
        this.el.unmute.textContent = '▶ Запустить видео со звуком';
        this.el.unmute.classList.remove('hidden');
        this._pendingGesture = true;
      }
    }
    if (needsUnmute && !this._pendingGesture) {
      this.el.unmute.classList.remove('hidden');
      this.el.unmute.textContent = '🔇 Включить звук';
    }

    await new Promise((resolve) => {
      if (this._aborted || this.finished) { resolve(); return; }
      let done = false;
      const finish = () => { if (done) return; done = true; resolve(); };
      video.addEventListener('ended', finish, { once: true });
      this._waitResolvers.push(finish);
      // Safety: if video fails to actually progress (stalled/unsupported codec), do not block forever.
      let lastTime = -1;
      let stalledFor = 0;
      const iv = setInterval(() => {
        if (done) { clearInterval(iv); return; }
        if (video.paused) {
          stalledFor += 500;
          if (stalledFor > 15000) { clearInterval(iv); finish(); }
          return;
        }
        stalledFor = 0;
        if (Math.abs(video.currentTime - lastTime) > 0.01) lastTime = video.currentTime;
      }, 500);
      this._waitResolvers.push(() => { clearInterval(iv); finish(); });
    });

    this._currentVideo = null;
    try { video.pause(); } catch { /* ignore */ }
    this.el.unmute.classList.add('hidden');
    video.remove();
  }

  _enableSound() {
    const video = this._currentVideo;
    if (!video) return;
    video.muted = false;
    if (this.audio) video.volume = Math.max(0.05, Math.min(1, this.audio.settings.volume));
    this.el.unmute.classList.add('hidden');
    if (this._pendingGesture) {
      this._pendingGesture = false;
      video.play().catch(() => {
        this.el.unmute.textContent = '▶ Нажми, чтобы запустить видео';
        this.el.unmute.classList.remove('hidden');
      });
    }
  }

  /** Debug/fallback only: skips the intro without user-facing controls. */
  finishImmediately() {
    if (this.finished) return;
    this._aborted = true;
    for (const r of this._waitResolvers.splice(0)) { try { r(); } catch { /* ignore */ } }
    if (this._currentVideo) {
      try { this._currentVideo.pause(); } catch { /* ignore */ }
      this._currentVideo.remove();
      this._currentVideo = null;
    }
    // If the video hasn't started yet but playSequence awaits microtasks, guard with finished flag.
    if (this.playing) this._complete();
    else this._aborted = false;
  }

  _complete() {
    if (this.finished) return;
    this.finished = true;
    this.el.unmute.classList.add('hidden');
    this.el.root.classList.add('is-out');
    setTimeout(() => {
      this.el.root.classList.add('hidden');
      this.el.stage.innerHTML = '';
    }, 750);
    this.onDone?.();
  }

  /** Used by fatal error handling. */
  forceHide() {
    this.finished = true;
    this.el.root.classList.add('hidden');
  }
}
