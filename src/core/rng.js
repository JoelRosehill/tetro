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
    // Explicit state (not a closed-over generator) so it can be captured and
    // restored — snapshots for multiplayer resync need the bag mid-stream.
    let s = seed >>> 0;
    let bag = [];
    function rnd() {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return {
      next() {
        if (bag.length === 0) {
          bag = T.C.PIECE_TYPES.slice();
          for (let i = bag.length - 1; i > 0; i--) {
            const j = Math.floor(rnd() * (i + 1));
            [bag[i], bag[j]] = [bag[j], bag[i]];
          }
        }
        return bag.pop();
      },
      // Column picker for garbage holes (kept on the same seed stream so
      // garbage placement is reproducible too).
      int(max) {
        return Math.floor(rnd() * max);
      },
      getState() {
        return { s, bag: bag.slice() };
      },
      setState(st) {
        s = st.s >>> 0;
        bag = st.bag.slice();
      },
    };
  }

  T.makeRng = makeRng;
  T.SevenBag = SevenBag;
})(globalThis.Tetris = globalThis.Tetris || {});
