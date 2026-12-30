// Entrance Zone: workers behind glass, document verification, green/red buttons,
// FIFO shift of 15 people, new list & workers each shift.
import * as THREE from 'three';
import { WORKER } from '../core/constants.js';
import { workerReward, evaluateWorkerDecision, CUES } from '../core/rules.js';
import { createWorkerModel } from '../render/character.js';
import { drawPortrait, drawListPaper } from '../render/textures.js';

const WINDOW = { x: 28.55, z: 0.2 };
const WALK_IN_TIME = 1.35;
const TURN_TIME = 0.3;
const REACT_TIME = 0.38;

function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

export class EntranceSystem {
  constructor({ scene, hubWorld, state, audio, bus, hud, callbacks = {} }) {
    this.scene = scene;
    this.state = state;
    this.audio = audio;
    this.bus = bus;
    this.hud = hud;
    this.callbacks = callbacks;
    this.deskButtons = hubWorld.deskButtons;
    this.root = new THREE.Group();
    this.root.name = 'entrance-dynamic';
    scene.add(this.root);

    // DOM
    this.el = {
      hud: document.getElementById('entrance-hud'),
      shiftNumber: document.getElementById('shift-number'),
      shiftProgress: document.getElementById('shift-progress'),
      shiftList: document.getElementById('shift-list'),
      paperPanel: document.getElementById('entrance-list-panel'),
      shiftToggle: document.getElementById('shift-toggle'),
      docPanel: document.getElementById('doc-panel'),
      docToggle: document.getElementById('doc-toggle'),
      docStatus: document.getElementById('doc-status'),
      docPhoto: document.getElementById('doc-photo'),
      docName: document.getElementById('doc-name'),
      docCabinet: document.getElementById('doc-cabinet'),
      docPass: document.getElementById('doc-pass'),
      btnAdmit: document.getElementById('btn-admit'),
      btnDeny: document.getElementById('btn-deny'),
      feedback: document.getElementById('decision-feedback'),
    };
    this.hudVisible = false;

    // 3D desk list sheet
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 720;
    this.deskCanvas = canvas;
    this.deskTex = new THREE.CanvasTexture(canvas);
    this.deskTex.colorSpace = THREE.SRGBColorSpace;
    this.deskTex.anisotropy = 4;
    const deskMat = new THREE.MeshStandardMaterial({ map: this.deskTex, roughness: 0.9, metalness: 0.0, emissive: 0x3a301e, emissiveIntensity: 0.25 });
    const deskPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.59), deskMat);
    deskPlane.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    deskPlane.position.set(25.56, 1.002, 0.44);
    this.root.add(deskPlane);

    // runtime state
    this.worker = null;
    this.model = null;
    this.mode = 'idle'; // idle | entering | waiting | reacting | exiting
    this.modeTime = 0;
    this.reactTotal = REACT_TIME;
    this.exitDir = -1;
    this.result = null;
    this._btnPulse = { green: 0, red: 0 };
    this._flicker = 0;

    this.bus.on('stateReset', () => this._hardReset());
    // HUD green/red buttons (mouse / touch). Keyboard F/R and the 3D desk
    // buttons go through the same decide() method.
    this.el.btnAdmit.addEventListener('click', () => this.decide(true, 'hud'));
    this.el.btnDeny.addEventListener('click', () => this.decide(false, 'hud'));
    // Collapsible HUD panels keep the phone/tablet screen mostly visible.
    this.el.shiftToggle?.addEventListener('click', () => {
      this._setPanelCollapsed('shift', !this.el.paperPanel.classList.contains('is-collapsed'));
    });
    this.el.docToggle?.addEventListener('click', () => {
      this._setPanelCollapsed('doc', !this.el.docPanel.classList.contains('is-collapsed'));
    });
    const compact = document.documentElement.classList.contains('touch-device') || window.innerWidth <= 760;
    if (compact) this._setPanelCollapsed('shift', true);
    else this._setPanelCollapsed('shift', false);
    if (compact) this._setPanelCollapsed('doc', false);
    this._hardReset();
  }

  _setPanelCollapsed(which, collapsed) {
    const panel = which === 'shift' ? this.el.paperPanel : this.el.docPanel;
    const btn = which === 'shift' ? this.el.shiftToggle : this.el.docToggle;
    if (!panel || !btn) return;
    panel.classList.toggle('is-collapsed', collapsed);
    btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    btn.setAttribute('aria-label', collapsed
      ? (which === 'shift' ? 'Развернуть список смены' : 'Развернуть документ')
      : (which === 'shift' ? 'Свернуть список смены' : 'Свернуть документ'));
  }

  _hardReset() {
    this._removeModel();
    this.result = null;
    this.mode = 'idle';
    const e = this.state.entrance;
    if (e.processed >= e.shift.workers.length) this.state.startNextShift();
    this._updateShiftTexts();
    this._renderShiftList();
    this._redrawDeskList();
    this._spawnWorker();
  }

  _removeModel() {
    if (this.model) {
      this.root.remove(this.model.root);
      this.model = null;
    }
    this.worker = null;
  }

  // -------------------------------------------------------------- UI helpers
  _updateShiftTexts() {
    const e = this.state.entrance;
    this.el.shiftNumber.textContent = `#${e.shift.number}`;
    this.el.shiftProgress.textContent = `${e.processed} / ${WORKER.shiftLength}`;
  }

  _renderShiftList() {
    const { shift } = this.state.entrance;
    this.el.shiftList.innerHTML = '';
    for (const emp of shift.employees) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = emp.name;
      const cab = document.createElement('span');
      cab.textContent = `каб. ${emp.cabinet}`;
      li.append(name, cab);
      this.el.shiftList.appendChild(li);
    }
  }

  _redrawDeskList() {
    const { shift } = this.state.entrance;
    drawListPaper(this.deskCanvas, shift.employees, shift.number);
    this.deskTex.needsUpdate = true;
  }

  _setButtons(enabled) {
    this.el.btnAdmit.disabled = !enabled;
    this.el.btnDeny.disabled = !enabled;
  }

  _setFeedback(text, kind = '') {
    this.el.feedback.textContent = text;
    this.el.feedback.className = 'decision-feedback' + (kind ? ` is-${kind}` : '');
  }

  _setDocStatus(text, kind = '') {
    this.el.docStatus.textContent = text;
    this.el.docStatus.className = 'doc-status' + (kind ? ` is-${kind}` : '');
  }

  _showDoc(worker) {
    const { doc, photoAttrs } = worker;
    drawPortrait(this.el.docPhoto, photoAttrs);
    this.el.docName.textContent = doc.name;
    this.el.docCabinet.textContent = `№ ${doc.cabinet}`;
    this.el.docPass.textContent = doc.pass;
    this.el.docPanel.classList.remove('is-switching');
    void this.el.docPanel.offsetWidth;
    this.el.docPanel.classList.add('is-switching');
  }

  _clearDoc() {
    const ctx = this.el.docPhoto.getContext('2d');
    ctx.clearRect(0, 0, this.el.docPhoto.width, this.el.docPhoto.height);
    ctx.fillStyle = '#1a1f27'; ctx.fillRect(0, 0, this.el.docPhoto.width, this.el.docPhoto.height);
    ctx.fillStyle = '#5e6b7c'; ctx.textAlign = 'center'; ctx.font = '700 18px Manrope, sans-serif';
    ctx.fillText('НЕТ ДАННЫХ', this.el.docPhoto.width / 2, this.el.docPhoto.height / 2);
    this.el.docName.textContent = '—';
    this.el.docCabinet.textContent = '—';
    this.el.docPass.textContent = '—';
  }

  // -------------------------------------------------------------- worker flow
  _spawnWorker() {
    const e = this.state.entrance;
    if (e.processed >= e.shift.workers.length) {
      this.state.startNextShift();
      this._updateShiftTexts();
      this._renderShiftList();
      this._redrawDeskList();
    }
    const worker = e.shift.workers[e.processed];
    this.worker = worker;
    this.mode = 'entering';
    this.modeTime = 0;
    this.result = null;
    this._setButtons(false);
    this._setFeedback('Сотрудник идёт к окну…', '');
    this._setDocStatus('Идёт к окну', '');
    this._showDoc(worker);
    const model = createWorkerModel(worker.actualAttrs);
    model.resetPose();
    model.root.position.set(WORKER.hallX, 0, WORKER.spawnPoint.z);
    model.root.rotation.y = Math.PI;
    this.root.add(model.root);
    this.model = model;
    this._updateShiftTexts();
  }

  _behaviorSuffix() {
    const w = this.worker;
    if (!w || !w.isAnomaly) return '';
    if (w.anomalyType === 'behavior') return ' · странное поведение';
    return '';
  }

  decide(admit, source = 'hud') {
    if (this.mode !== 'waiting' || !this.worker) return false;
    const worker = this.worker;
    const { correct, explanation } = evaluateWorkerDecision(worker, admit);
    const reward = workerReward(this.state.data, correct);
    const actualDelta = this.state.addCoins(reward, 'entrance');
    this.state.recordWorkerDecision({ correct, admit });
    this._updateShiftTexts();
    this.result = { correct, admit, reward, actualDelta, explanation, worker };
    this.mode = 'reacting';
    this.modeTime = 0;
    this.reactTotal = REACT_TIME;
    this._setButtons(false);
    if (correct) {
      this._setFeedback(`Верно! ${explanation}. +${reward} монет`, 'good');
      this._setDocStatus('✓ Верно', 'ok');
      this.audio.play('correct');
      this.audio.play('coin');
      this.hud.flash('green');
      this.hud.toast(`Верное решение! +${reward} монет${reward !== actualDelta ? ' (баланс не уходит в минус)' : ''}`, 'good');
    } else {
      this._setFeedback(`Ошибка: ${explanation}. −${WORKER.errorPenalty} монет`, 'bad');
      this._setDocStatus('✕ Ошибка', 'bad');
      this.audio.play('wrong');
      this.hud.flash('red');
      this.hud.toast(`Ошибка! ${explanation}. −${WORKER.errorPenalty} монет`, 'bad', 4200);
    }
    this._btnPulse[admit ? 'green' : 'red'] = 0.28;
    this.audio.play('click', { pitch: admit ? 1.1 : 0.85 });
    this.callbacks.onDecision?.(this.result);
    return true;
  }

  _beginExit() {
    this.mode = 'exiting';
    this.modeTime = 0;
    this.exitDir = this.result.admit ? -1 : 1;
    this.exitDuration = 1.65;
    if (this.model) {
      this.model.stareGlow.visible = false;
      this.model.root.position.set(WINDOW.x, 0, WINDOW.z);
    }
  }

  _finishExit() {
    this._removeModel();
    const e = this.state.entrance;
    const finishedShift = e.processed >= e.shift.workers.length;
    if (finishedShift) {
      this.state.startNextShift();
      this.hud.toast(`Смена №${e.shift.number - 1} закрыта! Новая смена №${e.shift.number}: новый список и 15 сотрудников.`, 'gold', 4600);
      this.audio.play('deliver');
      this._renderShiftList();
      this._redrawDeskList();
      this.callbacks.onShiftChanged?.(e.shift);
    }
    this._spawnWorker();
  }

  // -------------------------------------------------------------- per-frame
  update(dt, t) {
    // desk button animation + emissive pulse
    if (this.deskButtons) {
      const waiting = this.mode === 'waiting';
      for (const key of ['green', 'red']) {
        const b = this.deskButtons[key];
        const pulse = this._btnPulse[key];
        const k = pulse > 0 ? 1 - (pulse / 0.28) * 0.55 : 1;
        b.cap.scale.y = Math.max(0.35, k);
        b.cap.position.y = 0.12 - (1 - k) * 0.1;
        b.mat.emissiveIntensity = (waiting ? 0.75 + 0.35 * Math.sin(t * 4 + (key === 'red' ? 1.6 : 0)) : 0.35) + (pulse > 0 ? 1.4 : 0);
        if (pulse > 0) this._btnPulse[key] = Math.max(0, pulse - dt * 0.9);
      }
    }
    if (!this.model || !this.worker) {
      if (this.mode === 'idle') this._spawnWorker();
      return;
    }
    const m = this.model;
    const w = this.worker;
    this.modeTime += dt;
    const behavior = w.isAnomaly && w.anomalyType === 'behavior' ? w.behavior : null;

    if (this.mode === 'entering') {
      const total = WALK_IN_TIME + TURN_TIME;
      if (this.modeTime < WALK_IN_TIME) {
        const k = Math.min(1, this.modeTime / WALK_IN_TIME);
        const e = easeInOut(k);
        m.root.position.set(THREE.MathUtils.lerp(WORKER.hallX, WINDOW.x, e), 0, THREE.MathUtils.lerp(WORKER.spawnPoint.z, WINDOW.z, k));
        m.resetPose();
        m.root.rotation.y = Math.PI;
        m.walk(t, 1.25);
        // behavior hints even while walking (keeps it fair/obvious for behavior anomalies)
        if (behavior === 'float') m.root.position.y = 0.3 + Math.sin(t * 2.3) * 0.12;
        if (behavior === 'spin') m.headGroup.rotation.y = t * 4.4;
        if (behavior === 'twitch') { m.root.position.x += Math.sin(t * 44) * 0.045; m.headGroup.rotation.z = Math.sin(t * 29) * 0.2; }
      } else {
        const k = Math.min(1, (this.modeTime - WALK_IN_TIME) / TURN_TIME);
        m.root.position.set(WINDOW.x, 0, WINDOW.z);
        m.root.rotation.y = Math.PI + (Math.PI / 2) * easeInOut(k);
        m.idle(t);
      }
      if (this.modeTime >= total) {
        this.mode = 'waiting';
        this.modeTime = 0;
        m.root.position.set(WINDOW.x, 0, WINDOW.z);
        m.root.rotation.y = Math.PI * 1.5;
        this._setButtons(true);
        this._setDocStatus('Проверка', '');
        this._setFeedback('Сотрудник ждёт решения', '');
      }
    } else if (this.mode === 'waiting') {
      m.root.position.set(WINDOW.x, 0, WINDOW.z);
      m.root.rotation.y = Math.PI * 1.5;
      m.stareGlow.visible = false;
      m.idle(t);
      if (behavior) this._applyBehavior(m, behavior, t);
    } else if (this.mode === 'reacting') {
      const k = Math.min(1, this.modeTime / this.reactTotal);
      m.idle(t);
      // nod / recoil + glitch
      if (this.result?.correct) {
        m.headGroup.rotation.x = Math.sin(k * Math.PI) * 0.28;
        m.body.position.y = Math.sin(k * Math.PI) * 0.04;
        if (behavior) this._applyBehavior(m, behavior, t);
      } else {
        m.body.rotation.z = Math.sin(k * 34) * 0.09 * (1 - k * 0.4);
        m.headGroup.rotation.z = Math.sin(k * 41) * 0.22 * (1 - k * 0.3);
        m.root.position.x = WINDOW.x + Math.sin(k * 52) * 0.05;
        m.stareGlow.visible = behavior === 'stare';
      }
      if (this.modeTime >= this.reactTotal) this._beginExit();
    } else if (this.mode === 'exiting') {
      const k = Math.min(1, this.modeTime / this.exitDuration);
      const targetZ = this.exitDir < 0 ? WORKER.exitLeftZ : WORKER.exitRightZ;
      const e = easeInOut(k);
      m.root.position.set(THREE.MathUtils.lerp(WINDOW.x, 29.0, k), 0, THREE.MathUtils.lerp(WINDOW.z, targetZ, e));
      // face walking direction: left = -Z (π), right = +Z (2π)
      const startRot = Math.PI * 1.5;
      const endRot = this.exitDir < 0 ? Math.PI : Math.PI * 2;
      m.resetPose();
      m.root.rotation.y = THREE.MathUtils.lerp(startRot, endRot, Math.min(1, k * 5));
      m.stareGlow.visible = false;
      m.walk(t, 1.15);
      if (this.modeTime >= this.exitDuration) this._finishExit();
    }
  }

  _applyBehavior(m, behavior, t) {
    switch (behavior) {
      case 'float': {
        m.root.position.y = 0.36 + Math.sin(t * 2.1) * 0.15;
        m.legL.rotation.x = 0.2 + Math.sin(t * 2.4) * 0.18;
        m.legR.rotation.x = -0.15 + Math.sin(t * 2.4 + 1.5) * 0.16;
        m.armL.rotation.x = -0.25 + Math.sin(t * 1.7) * 0.1;
        m.armR.rotation.x = -0.25 + Math.sin(t * 1.7 + 2) * 0.1;
        break;
      }
      case 'twitch': {
        m.root.position.x += Math.sin(t * 47) * 0.032;
        m.root.position.z += Math.sin(t * 39 + 1) * 0.028;
        m.headGroup.rotation.z = Math.sin(t * 31) * 0.26;
        m.headGroup.rotation.y = Math.sin(t * 24) * 0.3;
        m.armL.rotation.x = Math.sin(t * 33) * 0.55 - 0.1;
        m.armR.rotation.x = Math.sin(t * 29 + 1.2) * 0.5;
        m.body.rotation.z = Math.sin(t * 27) * 0.055;
        break;
      }
      case 'stare': {
        // leans to the glass, hands "pressed" against it, red eyes
        m.root.position.x = 28.02 + Math.sin(t * 1.3) * 0.03;
        m.body.rotation.x = 0.24;
        m.headGroup.rotation.x = -0.12;
        m.headGroup.rotation.z = 0.13 + Math.sin(t * 1.6) * 0.025;
        m.armL.rotation.x = -1.42; m.armR.rotation.x = -1.42;
        m.armL.rotation.z = 0.18; m.armR.rotation.z = -0.18;
        m.stareGlow.visible = true;
        m.stareGlow.material.opacity = 0.72 + 0.24 * Math.sin(t * 5.5);
        break;
      }
      case 'spin': {
        m.headGroup.rotation.y = t * 5.6;
        m.headGroup.rotation.x = 0;
        break;
      }
      default: break;
    }
  }

  // -------------------------------------------------------------- public API
  setHudVisible(visible) {
    if (this.hudVisible === visible) return;
    this.hudVisible = visible;
    this.el.hud.classList.toggle('hidden', !visible);
    if (visible) {
      // sync queued decisions when tab was hidden etc.
      if (this.mode === 'waiting') this._setButtons(true);
    }
  }

  handleCanvasClick(raycaster) {
    if (!this.deskButtons || this.mode !== 'waiting') return false;
    const hits = raycaster.intersectObjects([this.deskButtons.green.group, this.deskButtons.red.group], true);
    if (!hits.length) return false;
    let obj = hits[0].object;
    while (obj && obj !== this.deskButtons.green.group && obj !== this.deskButtons.red.group) obj = obj.parent;
    if (obj === this.deskButtons.green.group) { this.decide(true, 'click'); return true; }
    if (obj === this.deskButtons.red.group) { this.decide(false, 'click'); return true; }
    return false;
  }

  debugState() {
    return {
      mode: this.mode, shift: this.state.entrance.shiftNumber, processed: this.state.entrance.processed,
      worker: this.worker ? { anomaly: this.worker.isAnomaly, type: this.worker.anomalyType, behavior: this.worker.behavior, doc: this.worker.doc } : null,
      result: this.result ? { correct: this.result.correct, reward: this.result.reward } : null,
      shiftLength: this.worker ? this.state.entrance.shift.workers.length : 0,
    };
  }
}

void CUES;
