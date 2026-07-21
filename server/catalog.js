/* ShopCatalog (server view). The ability data itself lives in the shared
 * src/core/catalog.js so the browser (bot battles) and the authoritative
 * server can never disagree about prices or cooldowns. This module just
 * re-exports it in CommonJS form.
 *
 * The client receives a display copy in MATCH_START, but the server re-checks
 * every value on purchase — a tampered client gains nothing. */
'use strict';

const path = require('path');
require(path.join(__dirname, '..', 'src', 'core', 'catalog.js'));

const C = globalThis.Tetris.Catalog;

module.exports = {
  TIER: C.TIER,
  ABILITIES: C.ABILITIES,
  PAYOUT_MULTIPLIER: C.PAYOUT_MULTIPLIER,
  buildCatalog: C.buildCatalog,
  catalogForClient: C.catalogForClient,
};
