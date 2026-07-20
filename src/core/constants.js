/* Core constants: board dimensions, piece data, SRS kicks, timing, scoring.
 * Pure data — no DOM, no rendering. Loaded first.
 * Namespace: globalThis.Tetris (works in browser and Node for tests). */
(function (T) {
  'use strict';

  const C = {};

  // --- Board ---------------------------------------------------------------
  C.COLS = 10;
  C.VISIBLE_ROWS = 20;
  C.HIDDEN_ROWS = 4;          // spawn/vanish zone above the visible field
  C.ROWS = C.VISIBLE_ROWS + C.HIDDEN_ROWS;

  // --- Timing (fixed 60 Hz simulation frames) ------------------------------
  C.FPS = 60;
  C.LOCK_DELAY_FRAMES = 30;   // 500 ms
  C.MAX_LOCK_RESETS = 15;
  C.CLEAR_FRAMES = 18;        // line-clear phase (~300 ms) — animation window
  C.SOFT_DROP_FACTOR = 20;
  C.DAS_FRAMES = 10;          // ~167 ms delayed auto shift (input side)
  C.ARR_FRAMES = 2;           // ~33 ms auto repeat rate (input side)

  // Guideline gravity: seconds per row at a given level (1-based), capped.
  C.GRAVITY_LEVEL_CAP = 20;
  C.gravitySeconds = function (level) {
    const l = Math.min(level, C.GRAVITY_LEVEL_CAP);
    return Math.pow(0.8 - (l - 1) * 0.007, l - 1);
  };

  // --- Pieces --------------------------------------------------------------
  // Each rotation state is a list of [x, y] cells inside the piece's bounding
  // box. y grows DOWNWARD (screen coordinates). Rotation order: 0=spawn,
  // 1=CW(R), 2=180, 3=CCW(L).
  C.PIECE_TYPES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];

  C.PIECES = {
    I: { size: 4, rots: [
      [[0, 1], [1, 1], [2, 1], [3, 1]],
      [[2, 0], [2, 1], [2, 2], [2, 3]],
      [[0, 2], [1, 2], [2, 2], [3, 2]],
      [[1, 0], [1, 1], [1, 2], [1, 3]],
    ] },
    J: { size: 3, rots: [
      [[0, 0], [0, 1], [1, 1], [2, 1]],
      [[1, 0], [2, 0], [1, 1], [1, 2]],
      [[0, 1], [1, 1], [2, 1], [2, 2]],
      [[1, 0], [1, 1], [0, 2], [1, 2]],
    ] },
    L: { size: 3, rots: [
      [[2, 0], [0, 1], [1, 1], [2, 1]],
      [[1, 0], [1, 1], [1, 2], [2, 2]],
      [[0, 1], [1, 1], [2, 1], [0, 2]],
      [[0, 0], [1, 0], [1, 1], [1, 2]],
    ] },
    O: { size: 4, rots: [
      [[1, 0], [2, 0], [1, 1], [2, 1]],
      [[1, 0], [2, 0], [1, 1], [2, 1]],
      [[1, 0], [2, 0], [1, 1], [2, 1]],
      [[1, 0], [2, 0], [1, 1], [2, 1]],
    ] },
    S: { size: 3, rots: [
      [[1, 0], [2, 0], [0, 1], [1, 1]],
      [[1, 0], [1, 1], [2, 1], [2, 2]],
      [[1, 1], [2, 1], [0, 2], [1, 2]],
      [[0, 0], [0, 1], [1, 1], [1, 2]],
    ] },
    T: { size: 3, rots: [
      [[1, 0], [0, 1], [1, 1], [2, 1]],
      [[1, 0], [1, 1], [2, 1], [1, 2]],
      [[0, 1], [1, 1], [2, 1], [1, 2]],
      [[1, 0], [0, 1], [1, 1], [1, 2]],
    ] },
    Z: { size: 3, rots: [
      [[0, 0], [1, 0], [1, 1], [2, 1]],
      [[2, 0], [1, 1], [2, 1], [1, 2]],
      [[0, 1], [1, 1], [1, 2], [2, 2]],
      [[1, 0], [0, 1], [1, 1], [0, 2]],
    ] },
  };

  // Spawn: bounding-box left at column 3, top inside the hidden zone so the
  // piece enters the visible field on its first gravity step.
  C.SPAWN_X = 3;
  C.SPAWN_Y = C.HIDDEN_ROWS - 3; // box top; occupied cells land in hidden rows

  // --- SRS wall kicks ------------------------------------------------------
  // Tables below use guideline coordinates (+y is UP); toScreen() flips y so
  // the game code can add offsets directly.
  const JLSTZ = {
    '0>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '1>0': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '1>2': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '2>1': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '2>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '3>2': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '3>0': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '0>3': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  };
  const IKICK = {
    '0>1': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '1>0': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '1>2': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
    '2>1': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '2>3': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '3>2': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '3>0': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '0>3': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  };
  const K180 = {
    '0>2': [[0, 0], [0, 1], [1, 0], [-1, 0]],
    '2>0': [[0, 0], [0, -1], [-1, 0], [1, 0]],
    '1>3': [[0, 0], [1, 0], [0, 1], [0, -1]],
    '3>1': [[0, 0], [-1, 0], [0, 1], [0, -1]],
  };

  function toScreen(table) {
    const out = {};
    for (const k in table) out[k] = table[k].map(([x, y]) => [x, -y]);
    return out;
  }
  C.KICKS_JLSTZ = toScreen(JLSTZ);
  C.KICKS_I = toScreen(IKICK);
  C.KICKS_180 = toScreen(K180);

  // --- Scoring (modern guideline) ------------------------------------------
  C.SCORE = {
    normal: [0, 100, 300, 500, 800],       // by lines cleared
    tspin: [400, 800, 1200, 1600],         // by lines cleared (0..3)
    tspinMini: [100, 200, 400],            // by lines cleared (0..2)
    perfect: [0, 800, 1200, 1800, 2000],   // bonus by lines cleared
    b2bMultiplier: 1.5,
    comboBase: 50,
    softDropPerCell: 1,
    hardDropPerCell: 2,
  };
  C.LINES_PER_LEVEL = 10;

  // Battle mode: shared speed ramp — level is a pure function of the match
  // frame (identical for every player), which is what forces matches to end
  // now that passive garbage is gone (docs/GAME_DESIGN.md).
  C.RAMP_FRAMES_PER_LEVEL = 1800;   // 30 s per level at 60 Hz

  // Attack table for future multiplayer (garbage lines sent).
  C.ATTACK = {
    normal: [0, 0, 1, 2, 4],
    tspin: [0, 2, 4, 6],
    perfectBonus: 10,
    b2bBonus: 1,
    combo: [0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5],
  };

  T.C = C;
})(globalThis.Tetris = globalThis.Tetris || {});
