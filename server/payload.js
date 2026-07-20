/* PayloadExecutor — validates purchases and applies sabotage/upgrade payloads
 * (docs §8.3). Runs synchronously on the room's thread; the whole path from
 * "check funds" to "schedule effect" has no await, so no double-spend.
 *
 * Every effect is scheduled at an absolute activation frame in the target's
 * near future (EFFECT_DELAY_FRAMES). Both the server's authoritative sim and
 * the target's predicting client apply it on that same frame, so the two
 * simulations stay identical — and the delay doubles as the target's
 * "INCOMING" warning window. */
'use strict';

const RATE_LIMIT = { windowFrames: 60, maxPurchases: 2 };

class PayloadExecutor {
  /**
   * @param {object} room  RoomApi: frame, isAlive, rollHoleColumn,
   *                       scheduleSimEffect, broadcast, sendTo
   * @param {import('./economy').EconomyManager} economy
   * @param {Map<string, object>} catalog
   */
  constructor(room, economy, catalog) {
    this.room = room;
    this.economy = economy;
    this.catalog = catalog;
    this.seenNonces = new Set();
    this.purchaseFrames = new Map();   // playerId -> [frame, ...]
    this.cooldownUntil = new Map();    // `${playerId}:${abilityId}` -> frame
    this.owned = new Set();            // oncePerMatch tracking
    this.nextEffectId = 1;
  }

  /** Entry point from the WS gateway. */
  handlePurchase(sourceId, msg) {
    const reject = (reason) => {
      this.room.sendTo(sourceId, 'purchase_result', {
        nonce: msg.nonce, ok: false, reason,
        balance: this.economy.balanceOf(sourceId),
      });
      return false;
    };

    if (!msg || typeof msg.nonce !== 'string') return false;
    if (this.seenNonces.has(msg.nonce)) return false;   // duplicate: already answered
    this.seenNonces.add(msg.nonce);

    const entry = this.catalog.get(msg.abilityId);
    if (!entry) return reject('unknown_ability');
    if (!this.room.isAlive(sourceId)) return reject('not_in_match');
    if (this.isRateLimited(sourceId)) return reject('rate_limited');

    const key = `${sourceId}:${entry.id}`;
    if ((this.cooldownUntil.get(key) || 0) > this.room.frame) return reject('on_cooldown');
    if (entry.oncePerMatch && this.owned.has(key)) return reject('already_owned');

    const targetId = entry.category === 'self' ? sourceId : msg.targetId;
    if (!targetId || !this.room.isAlive(targetId)) return reject('invalid_target');
    if (entry.category === 'attack' && targetId === sourceId) return reject('invalid_target');

    // Atomic: synchronous check-and-deduct, no await before the effect lands.
    if (!this.economy.tryDebit(sourceId, entry.cost)) return reject('insufficient_funds');

    if (entry.cooldownFrames > 0) {
      this.cooldownUntil.set(key, this.room.frame + entry.cooldownFrames);
    }
    if (entry.oncePerMatch) this.owned.add(key);

    const atFrame = this.room.targetFrame(targetId) + this.room.EFFECT_DELAY;
    const effectId = this.nextEffectId++;
    const data = this.applyEffect(entry.id, targetId, atFrame);

    this.room.broadcast('effect', {
      effectId, abilityId: entry.id, sourceId, targetId, atFrame,
      sourceName: this.room.nameOf(sourceId),
      targetName: this.room.nameOf(targetId),
      data,
    });
    this.room.sendTo(sourceId, 'purchase_result', {
      nonce: msg.nonce, ok: true, balance: this.economy.balanceOf(sourceId),
    });
    return true;
  }

  /** Maps the ability matrix onto sim effects; returns server-rolled data. */
  applyEffect(abilityId, targetId, atFrame) {
    switch (abilityId) {
      case 'line_excavator':
        this.room.scheduleSimEffect(targetId, { kind: 'clear_bottom_row', atFrame });
        return undefined;

      case 'gravity_dampener':   // -30% fall speed for 10 s
        this.room.scheduleSimEffect(targetId, {
          kind: 'gravity_scale', scale: 0.7, atFrame, durationFrames: 600,
        });
        return undefined;

      case 'grid_expansion':     // permanent 2nd hold slot
        this.room.scheduleSimEffect(targetId, { kind: 'hold_slots', slots: 2, atFrame });
        return undefined;

      case 'input_inversion':    // 3 s, inside the sim's move() — prediction-safe
        this.room.scheduleSimEffect(targetId, {
          kind: 'invert_lr', atFrame, durationFrames: 180,
        });
        return undefined;

      case 'garbage_nuke': {     // 4 rows, one shared random hole — server rolls it
        const holeColumn = this.room.rollHoleColumn();
        this.room.scheduleSimEffect(targetId, {
          kind: 'garbage', rows: 4, holeColumn, atFrame,
        });
        return { holeColumn };
      }

      case 'queue_blind':        // UI-only: never touches the sim. The server
        return { durationFrames: 300 };  // also masks the target's queue in
                                         // BOARDS broadcasts while it's active.
      default:
        return undefined;
    }
  }

  isRateLimited(playerId) {
    const now = this.room.frame;
    const stamps = (this.purchaseFrames.get(playerId) || [])
      .filter((f) => now - f < RATE_LIMIT.windowFrames);
    if (stamps.length >= RATE_LIMIT.maxPurchases) return true;
    stamps.push(now);
    this.purchaseFrames.set(playerId, stamps);
    return false;
  }
}

module.exports = { PayloadExecutor, RATE_LIMIT };
