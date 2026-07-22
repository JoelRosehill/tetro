/* Player profile: persistent currency, owned items and the ability loadout.
 *
 * This is the meta-game layer that sits outside a match. Coins are earned by
 * playing and spent in the shop on abilities, themes and block skins; the
 * loadout decides which abilities you can actually buy *during* a battle.
 *
 * Everything lives in localStorage — losing it costs progress, not a save
 * file, so a corrupt/absent record just resets to the starting kit. */
(function (T) {
  'use strict';

  const KEY = 'tetris.profile.v1';
  const LOADOUT_MAX = 4;              // of the six abilities, bring four

  /* Meta-shop prices, in coins. Starter items cost nothing and are pre-owned;
   * everything else is a goal to play toward. */
  const CATALOG = {
    abilities: [
      { id: 'line_excavator',   price: 0,    starter: true },
      { id: 'queue_blind',      price: 0,    starter: true },
      { id: 'gravity_dampener', price: 0,    starter: true },
      { id: 'input_inversion',  price: 600 },
      { id: 'grid_expansion',   price: 900 },
      { id: 'garbage_nuke',     price: 1400 },
    ],
    themes: [
      { id: 'retro',  price: 0, starter: true },
      { id: 'neon',   price: 500 },
      { id: 'sunset', price: 700 },
      { id: 'aurora', price: 700 },
    ],
    blockStyles: [
      { id: 'pixel', price: 0, starter: true },
      { id: 'flat',  price: 250 },
      { id: 'glass', price: 400 },
    ],
  };

  function starters(kind) {
    return CATALOG[kind].filter((i) => i.starter).map((i) => i.id);
  }

  function fresh() {
    const abilities = starters('abilities');
    return {
      coins: 0,
      owned: {
        abilities,
        themes: starters('themes'),
        blockStyles: starters('blockStyles'),
      },
      loadout: abilities.slice(0, LOADOUT_MAX),
      stats: { matches: 0, wins: 0, linesTotal: 0 },
    };
  }

  let data = fresh();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {}
  }

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY));
      if (raw && typeof raw === 'object') {
        data = Object.assign(fresh(), raw);
        data.owned = Object.assign(fresh().owned, raw.owned || {});
        // Starters are always owned, even if an older save predates them.
        for (const kind of ['abilities', 'themes', 'blockStyles']) {
          for (const id of starters(kind)) {
            if (!data.owned[kind].includes(id)) data.owned[kind].push(id);
          }
        }
        data.loadout = (data.loadout || []).filter((id) => data.owned.abilities.includes(id));
        if (!data.loadout.length) data.loadout = data.owned.abilities.slice(0, LOADOUT_MAX);
      }
    } catch { data = fresh(); }
    return data;
  }

  const Profile = {
    LOADOUT_MAX,
    CATALOG,
    load,
    save,
    get data() { return data; },
    get coins() { return data.coins; },

    priceOf(kind, id) {
      const it = (CATALOG[kind] || []).find((x) => x.id === id);
      return it ? it.price : Infinity;
    },
    isOwned(kind, id) { return (data.owned[kind] || []).includes(id); },

    /** Buy a shop item. Returns { ok, reason }. */
    buy(kind, id) {
      if (!CATALOG[kind] || !CATALOG[kind].some((x) => x.id === id)) return { ok: false, reason: 'unknown' };
      if (this.isOwned(kind, id)) return { ok: false, reason: 'owned' };
      const price = this.priceOf(kind, id);
      if (data.coins < price) return { ok: false, reason: 'poor' };
      data.coins -= price;
      data.owned[kind].push(id);
      // A newly bought ability auto-equips if there's a free slot.
      if (kind === 'abilities' && data.loadout.length < LOADOUT_MAX) data.loadout.push(id);
      save();
      return { ok: true };
    },

    earn(coins) {
      if (!coins || coins < 0) return 0;
      data.coins += Math.round(coins);
      save();
      return data.coins;
    },

    // --- loadout -------------------------------------------------------------
    get loadout() { return data.loadout.slice(); },
    isEquipped(id) { return data.loadout.includes(id); },

    /** Toggle an owned ability in/out of the loadout. Returns {ok, reason}. */
    toggle(id) {
      if (!this.isOwned('abilities', id)) return { ok: false, reason: 'locked' };
      const i = data.loadout.indexOf(id);
      if (i >= 0) {
        if (data.loadout.length <= 1) return { ok: false, reason: 'min' };  // keep at least one
        data.loadout.splice(i, 1);
      } else {
        if (data.loadout.length >= LOADOUT_MAX) return { ok: false, reason: 'full' };
        data.loadout.push(id);
      }
      save();
      return { ok: true };
    },

    recordMatch(won, lines) {
      data.stats.matches++;
      if (won) data.stats.wins++;
      data.stats.linesTotal += lines || 0;
      save();
    },
  };

  T.Profile = Profile;
})(globalThis.Tetris = globalThis.Tetris || {});
