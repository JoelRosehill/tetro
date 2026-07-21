/* Shared ability catalog — the single source of truth for shop prices,
 * cooldowns and hotkeys. Loaded by the browser (bot battles validate locally)
 * and by the authoritative server (server/catalog.js re-exports this), so the
 * two can never drift apart.
 *
 * Tiers are multiples of C_base so the whole economy scales with one number
 * (docs/GAME_DESIGN.md): LOW = 3, MEDIUM = 8, HIGH = 20 — a Tetris pays 20,
 * exactly one High-tier ability. */
(function (T) {
  'use strict';

  const TIER = { LOW: 3, MEDIUM: 8, HIGH: 20 };

  /* cooldownFrames at 60 Hz. Cooldowns, not price, stop Low-tier spam. */
  const ABILITIES = [
    {
      id: 'line_excavator', name: 'Line Excavator', category: 'self',
      tier: 'LOW', tierMult: TIER.LOW, cooldownFrames: 240, hotkey: 'Digit1',
      blurb: 'Destroy your bottom row',
    },
    {
      id: 'gravity_dampener', name: 'Gravity Dampener', category: 'self',
      tier: 'MEDIUM', tierMult: TIER.MEDIUM, cooldownFrames: 900, hotkey: 'Digit2',
      blurb: '-30% fall speed, 10s',
    },
    {
      id: 'grid_expansion', name: 'Grid Expansion', category: 'self',
      tier: 'HIGH', tierMult: TIER.HIGH, cooldownFrames: 0, oncePerMatch: true, hotkey: 'Digit3',
      blurb: '2nd hold slot, forever',
    },
    {
      id: 'queue_blind', name: 'Queue Blind', category: 'attack',
      tier: 'LOW', tierMult: TIER.LOW, cooldownFrames: 420, hotkey: 'Digit4',
      blurb: 'Blind their queue, 5s',
    },
    {
      id: 'input_inversion', name: 'Input Inversion', category: 'attack',
      tier: 'MEDIUM', tierMult: TIER.MEDIUM, cooldownFrames: 900, hotkey: 'Digit5',
      blurb: 'Swap their L/R, 3s',
    },
    {
      id: 'garbage_nuke', name: 'Garbage Nuke', category: 'attack',
      tier: 'HIGH', tierMult: TIER.HIGH, cooldownFrames: 600, hotkey: 'Digit6',
      blurb: '4 garbage lines into target',
    },
  ];

  /* Payout per lines cleared (index = lines). 4 lines = 4 blocks × 5 bonus. */
  const PAYOUT_MULTIPLIER = [0, 1, 2, 3, 20];

  function buildCatalog(cBase) {
    const map = new Map();
    for (const a of ABILITIES) {
      map.set(a.id, Object.assign({}, a, { cost: a.tierMult * cBase }));
    }
    return map;
  }

  /* Plain-array display copy (what the shop UI renders). */
  function catalogForClient(catalog) {
    return Array.from(catalog.values()).map((a) => ({
      id: a.id, name: a.name, category: a.category, cost: a.cost,
      cooldownFrames: a.cooldownFrames, hotkey: a.hotkey, blurb: a.blurb,
      tier: a.tier, oncePerMatch: !!a.oncePerMatch,
    }));
  }

  T.Catalog = { TIER, ABILITIES, PAYOUT_MULTIPLIER, buildCatalog, catalogForClient };
})(globalThis.Tetris = globalThis.Tetris || {});
