/* EconomyManager — owns all wallet state for one room (docs §6, §8.1).
 * Synchronous on the room's single thread: tryDebit has no interleaving point
 * between check and write, so double-spend is structurally impossible.
 * Consumes only server-simulated clear events; client claims don't exist. */
'use strict';

/** Exact payout scale (docs/GAME_DESIGN.md): index = lines cleared.
 *  4 lines = 4 blocks-worth × 5 Tetris bonus = 20. */
const PAYOUT_MULTIPLIER = [0, 1, 2, 3, 20];

class EconomyManager {
  /** @param {{cBase: number, startingBalance: number}} cfg */
  constructor(cfg) {
    this.cfg = cfg;
    this.wallets = new Map();
    this.listeners = [];
  }

  register(playerId) {
    this.wallets.set(playerId, this.cfg.startingBalance);
  }

  balanceOf(playerId) {
    return this.wallets.get(playerId) || 0;
  }

  /** Wired to each player's server-side sim 'clear' event. */
  onServerClear(playerId, ev) {
    const mult = PAYOUT_MULTIPLIER[ev.lines] || 0;
    const payout = mult * this.cfg.cBase;
    if (payout > 0) this.credit(playerId, payout, 'clear');
  }

  credit(playerId, amount, cause) {
    const balance = this.balanceOf(playerId) + amount;
    this.wallets.set(playerId, balance);
    this.notify(playerId, { balance, delta: amount, cause });
  }

  /** Atomic check-and-deduct. Returns false (untouched wallet) on shortfall. */
  tryDebit(playerId, amount) {
    const current = this.balanceOf(playerId);
    if (current < amount) return false;
    const balance = current - amount;
    this.wallets.set(playerId, balance);
    this.notify(playerId, { balance, delta: -amount, cause: 'purchase' });
    return true;
  }

  onWalletUpdate(fn) {
    this.listeners.push(fn);
  }

  notify(playerId, update) {
    for (const fn of this.listeners) fn(playerId, update);
  }
}

module.exports = { EconomyManager, PAYOUT_MULTIPLIER };
