// Remote player avatars for multiplayer: same character model as the local
// player (black boots/trousers, white shirt, round glasses), a floating name
// tag, carried box and smooth interpolation between network snapshots.
import * as THREE from 'three';
import { createPlayerCharacter } from '../render/character.js';
import { createBoxModel } from '../render/props.js';

const LABEL_W = 512;
const LABEL_H = 128;

function makeLabel(name, role) {
  const canvas = document.createElement('canvas');
  canvas.width = LABEL_W; canvas.height = LABEL_H;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.5, 0.625, 1);
  sprite.position.set(0, 2.2, 0);
  sprite.renderOrder = 60;
  const label = { canvas, ctx, tex, mat, sprite, key: '' };
  drawLabel(label, name, role);
  return label;
}

function drawLabel(label, name, role) {
  const key = `${name}|${role}`;
  if (label.key === key) return;
  label.key = key;
  const { ctx, canvas } = label;
  const isHost = role === 'host';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const text = `${isHost ? '♛ ' : ''}${name}`;
  ctx.font = '700 46px Manrope, "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.min(LABEL_W - 16, Math.max(170, ctx.measureText(text).width + 60));
  const x = (LABEL_W - w) / 2;
  const y = 22;
  const h = 84;
  const r = 34;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = isHost ? 'rgba(46, 34, 6, 0.82)' : 'rgba(10, 13, 19, 0.76)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = isHost ? 'rgba(255, 207, 74, 0.85)' : 'rgba(255, 255, 255, 0.32)';
  ctx.stroke();
  ctx.fillStyle = isHost ? '#ffe08a' : '#ffffff';
  ctx.fillText(text, LABEL_W / 2, y + h / 2 + 2, LABEL_W - 70);
  label.tex.needsUpdate = true;
}

function shortestAngle(from, to) {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff;
}

export class RemotePlayers {
  constructor({ scene }) {
    this.scene = scene;
    this.map = new Map(); // id -> remote avatar record
  }

  _create(id, p) {
    const character = createPlayerCharacter();
    character.setHoodie(p.hoodie || null);
    const root = character.root;
    const label = makeLabel(p.name, p.role);
    root.add(label.sprite);
    this.scene.add(root);
    const rec = {
      id, character, label, role: p.role, name: p.name, hoodie: p.hoodie || null,
      x: p.x, y: p.y, z: p.z, yaw: p.yaw || 0,
      tx: p.x, ty: p.y, tz: p.z, tyaw: p.yaw || 0,
      carryTier: p.carry ?? null, speed: p.spd || 0, grounded: true,
      snap: true,
    };
    if (rec.carryTier != null) this._setCarry(rec, rec.carryTier);
    root.position.set(rec.x, rec.y, rec.z);
    root.rotation.y = rec.yaw;
    this.map.set(id, rec);
    return rec;
  }

  _setCarry(rec, tier) {
    if (tier == null) {
      rec.character.setCarrying(false);
      return;
    }
    try {
      const box = createBoxModel(tier, { scale: 0.86, carried: true });
      rec.character.setCarrying(true, box);
    } catch {
      rec.character.setCarrying(false);
    }
  }

  _remove(id) {
    const rec = this.map.get(id);
    if (!rec) return;
    this.map.delete(id);
    try { this.scene.remove(rec.character.root); } catch { /* ignore */ }
    try { rec.label.mat.dispose(); rec.label.tex.dispose(); } catch { /* ignore */ }
  }

  clear() {
    for (const id of [...this.map.keys()]) this._remove(id);
  }

  /** Update avatars from the latest world players list (own player is skipped). */
  update(dt, players, localId) {
    if (!this.scene) return;
    const seen = new Set();
    if (Array.isArray(players)) {
      for (const p of players) {
        if (!p || !p.id || p.id === localId) continue;
        seen.add(p.id);
        let rec = this.map.get(p.id);
        if (!rec) rec = this._create(p.id, p);
        if (p.name !== rec.name || p.role !== rec.role) {
          rec.name = p.name; rec.role = p.role;
          drawLabel(rec.label, rec.name, rec.role);
        }
        const hoodie = p.hoodie || null;
        if (hoodie !== rec.hoodie) {
          rec.hoodie = hoodie;
          rec.character.setHoodie(hoodie);
        }
        rec.tx = Number(p.x) || 0;
        rec.ty = Number(p.y) || 0;
        rec.tz = Number(p.z) || 0;
        rec.tyaw = Number(p.yaw) || 0;
        rec.speed = Number(p.spd) || 0;
        rec.grounded = p.gr !== 0 && p.gr !== false;
        const carry = p.carry === null || p.carry === undefined ? null : Number(p.carry);
        if (carry !== rec.carryTier) {
          rec.carryTier = carry;
          this._setCarry(rec, carry);
        }
      }
    }
    for (const id of [...this.map.keys()]) {
      if (!seen.has(id)) this._remove(id);
    }
    const step = Math.max(0, Math.min(0.1, dt || 0));
    for (const rec of this.map.values()) {
      if (rec.snap) {
        rec.x = rec.tx; rec.y = rec.ty; rec.z = rec.tz; rec.yaw = rec.tyaw;
        rec.snap = false;
      } else {
        // Jump straight to the target if the correction is huge (teleport /
        // respawn in Center) so avatars do not fly across the whole map.
        const jump = Math.hypot(rec.tx - rec.x, rec.tz - rec.z) > 14;
        const k = jump ? 1 : 1 - Math.exp(-step * 16);
        rec.x += (rec.tx - rec.x) * k;
        rec.y += (rec.ty - rec.y) * k;
        rec.z += (rec.tz - rec.z) * k;
        if (jump) rec.yaw = rec.tyaw;
        else rec.yaw += (shortestAngle(rec.yaw, rec.tyaw) - rec.yaw) * k;
      }
      const root = rec.character.root;
      root.position.set(rec.x, rec.y, rec.z);
      root.rotation.y = rec.yaw;
      rec.character.update(step, { speed: rec.speed, grounded: rec.grounded, hasCarry: rec.carryTier != null });
    }
  }

  debugState() {
    return [...this.map.values()].map((rec) => ({
      name: rec.name, role: rec.role, hoodie: rec.hoodie,
      x: +rec.x.toFixed(2), y: +rec.y.toFixed(2), z: +rec.z.toFixed(2),
      yaw: +rec.yaw.toFixed(2), carry: rec.carryTier,
    }));
  }
}
