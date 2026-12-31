// Staircase logic: floor HUD, strength gates, pendulum knockback, sale doors.
import { FLOORS, STAIRS, WORLD, BIOLOGY_CLASS } from '../core/constants.js';
import { getStrength, getSellQuote } from '../core/rules.js';

const FLOOR_H = 3.4;

export class StairsSystem {
  constructor({ stairsScene, state, audio, bus, player, callbacks = {} }) {
    this.scene = stairsScene;
    this.state = state;
    this.audio = audio;
    this.bus = bus;
    this.player = player;
    this.callbacks = callbacks;
    this._hitCooldown = 0;
    this._lastStrength = -1;
    this._lastFloorAnnounced = -1;
    this.scene.setStrength(getStrength(this.state.data));
    this._lastStrength = getStrength(this.state.data);
  }

  floorAtY(y) {
    if (y < 1.7) return 0;
    return Math.max(1, Math.min(FLOORS.length, Math.round(y / FLOOR_H)));
  }

  update(dt, t, inStairs) {
    this.scene.update(dt, t);
    const strength = getStrength(this.state.data);
    if (strength !== this._lastStrength) {
      this._lastStrength = strength;
      this.scene.setStrength(strength);
    }
    if (this._hitCooldown > 0) this._hitCooldown -= dt;

    // Pendulum collisions on floor 4 corridor
    if (inStairs && this._hitCooldown <= 0) {
      const p = this.player;
      const floor = this.floorAtY(p.y);
      if (floor === 4 && Math.abs(p.y - FLOORS[3].y) < 1.25 && p.z < -38.4 && p.z > -58.8 && Math.abs(p.x) < STAIRS.flightX) {
        const cy = p.y + 0.95;
        const heads = this.scene.getPendulumHeads(t);
        const headsNext = this.scene.getPendulumHeads(t + 0.03);
        for (let i = 0; i < heads.length; i++) {
          const h = heads[i];
          const dx = p.x - h.x, dz = p.z - h.z;
          const horiz = Math.hypot(dx, dz);
          if (horiz < 0.96 && Math.abs(cy - h.y) < 1.38) {
            const dirX = Math.sign(headsNext[i].x - h.x) || Math.sign(dx) || 1;
            const dirZ = p.z >= h.z ? 1 : -1;
            this._hitCooldown = 1.15;
            p.applyKnockback(dirX * 9.8, dirZ * 2.6);
            this.audio.play('hit');
            this.callbacks.onPendulumHit?.(h.z);
            break;
          }
        }
      }
    }
  }

  getHudState(player, inStairs) {
    const strength = getStrength(this.state.data);
    const current = this.floorAtY(player.y);
    let hint;
    if (current === 0) {
      hint = 'Поднимись по лестнице на 1 этаж — там дверь продажи';
    } else {
      const def = FLOORS[current - 1];
      const n = this.state.inventory.length;
      if (n === 0) hint = `${def.name} этаж · ×${def.mult} · в конце коридора дверь продажи`;
      else hint = `${def.name} этаж · ×${def.mult} · продай ${n} коробк${n === 1 ? 'у' : n < 5 ? 'и' : ''} у двери (E)`;
      if (current === BIOLOGY_CLASS.floor) {
        const bio = this.state.data.bio || {};
        if (bio.master) hint = `Кабинет биологии · ×${def.mult} · учительница больше не пристаёт — продай коробки у двери`;
        else hint = `Кабинет биологии · лабиринт (вид от первого лица) · учительница ищет по следам: верно +50 и 30 сек доброты, ошибка — конфуз и возврат к началу лабиринта`;
      }
    }
    // Contextual notice if the player is at a locked gate: either pressing
    // against the climb barrier at the top of a flight (z ~ -30.8) or the
    // corridor tape gate (z ~ -32.9) on the floor they stand on.
    let lockedGate = null;
    if (inStairs && player.z < -29.4 && player.z > -34.6 && Math.abs(player.x) < STAIRS.flightX + 0.8) {
      const fy = this.floorAtY(player.y);
      if (fy >= 1 && fy <= FLOORS.length) {
        const def = FLOORS[fy - 1];
        if (def.reqStr > strength) {
          lockedGate = { floor: fy, reqStr: def.reqStr, strength, name: def.name };
        }
      }
    }
    return { current, floors: FLOORS, strength, hint, lockedGate };
  }

  /** Returns floor number if the player is close enough to a sale door, else null. */
  getNearDoor(player) {
    if (Math.abs(player.x) > 2.3) return null;
    if (player.z > STAIRS.doorInteractZ + 0.2 || player.z < STAIRS.corridorZ0) return null;
    const f = this.floorAtY(player.y);
    if (f < 1 || f > FLOORS.length) return null;
    if (Math.abs(player.y - FLOORS[f - 1].y) > 0.6) return null;
    return f;
  }

  getDoorQuote(floor) {
    const items = this.state.inventory;
    const quote = getSellQuote(items, floor, this.state.data);
    return { floor, def: FLOORS[floor - 1], ...quote };
  }

  sellAtDoor(floor) {
    const items = this.state.inventory;
    if (!items.length) return { ok: false, reason: 'empty' };
    const quote = this.getDoorQuote(floor);
    const sold = this.state.clearInventory();
    const actual = this.state.addCoins(quote.total, 'sale');
    this.state.recordSale({ total: actual, count: sold.length, floorNumber: floor });
    this.audio.play('coin');
    this.audio.play('deliver');
    this.callbacks.onSale?.({ ...quote, total: actual, sold, floor });
    return { ok: true, ...quote, total: actual, sold };
  }

  /** For tests/debug. */
  debugInfo() {
    return { strength: this._lastStrength, gates: this.scene.gates.map((g) => ({ floor: g.floor, req: g.reqStr, locked: g.collider.enabled })) };
  }
}

export { FLOOR_H };
void WORLD;
