/* Deterministic PRNG + 7-bag randomizer.
 * Same seed => same piece sequence, on every machine. This is what lets a
 * future multiplayer server hand both players one seed and keep them in sync. */
(function (T) {
  'use strict';

  // mulberry32 — small, fast, deterministic.
  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function SevenBag(seed) {
    const rng = makeRng(seed);
    let bag = [];
    return {
      next() {
        if (bag.length === 0) {
          bag = T.C.PIECE_TYPES.slice();
          for (let i = bag.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [bag[i], bag[j]] = [bag[j], bag[i]];
          }
        }
        return bag.pop();
      },
      // Column picker for garbage holes (kept on the same seed stream so
      // garbage placement is reproducible too).
      int(max) {
        return Math.floor(rng() * max);
      },
    };
  }

  T.makeRng = makeRng;
  T.SevenBag = SevenBag;
})(globalThis.Tetris = globalThis.Tetris || {});
