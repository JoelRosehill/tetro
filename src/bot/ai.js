/* Tetris placement AI — shared by the menu previews and the battle bot.
 *
 * Classic 4-feature heuristic: for every rotation and column, drop the piece,
 * score the resulting board, and keep the best. Weights are the well-known
 * Lee-Yiyuan set, which plays a clean, low, hole-averse stack.
 *
 * Pure: takes a matrix + piece type, returns { rot, x }. Never mutates the
 * board it is given, so it is safe to run against a live game's matrix. */
(function (T) {
  'use strict';

  const WEIGHTS = { agg: -0.51, lines: 0.76, holes: -0.36, bump: -0.18 };

  function evaluate(m) {
    const rows = m.length, cols = m[0].length;
    const heights = new Array(cols).fill(0);
    for (let x = 0; x < cols; x++) {
      for (let y = 0; y < rows; y++) { if (m[y][x]) { heights[x] = rows - y; break; } }
    }
    let agg = 0; for (const h of heights) agg += h;
    let holes = 0;
    for (let x = 0; x < cols; x++) {
      let seen = false;
      for (let y = 0; y < rows; y++) { if (m[y][x]) seen = true; else if (seen) holes++; }
    }
    let bump = 0; for (let x = 0; x < cols - 1; x++) bump += Math.abs(heights[x] - heights[x + 1]);
    let lines = 0; for (let y = 0; y < rows; y++) { if (m[y].every((c) => c)) lines++; }
    return WEIGHTS.agg * agg + WEIGHTS.lines * lines + WEIGHTS.holes * holes + WEIGHTS.bump * bump;
  }

  /* Every legal landing for `type`, with its score. */
  function placements(matrix, type) {
    const rots = T.C.PIECES[type].rots;
    const cols = matrix[0].length;
    const out = [];
    for (let rot = 0; rot < rots.length; rot++) {
      const cells = rots[rot];
      for (let px = -2; px <= cols; px++) {
        let py = 0;                                    // start at the top of the matrix
        if (T.Board.collides(matrix, cells, px, py)) continue;
        while (!T.Board.collides(matrix, cells, px, py + 1)) py++;
        const clone = matrix.map((r) => r.slice());
        let ok = true;
        for (const [cx, cy] of cells) {
          const x = px + cx, y = py + cy;
          if (y < 0 || x < 0 || x >= cols) { ok = false; break; }
          clone[y][x] = type;
        }
        if (!ok) continue;
        out.push({ rot, x: px, score: evaluate(clone) });
      }
    }
    return out;
  }

  /**
   * Best placement for `type`.
   * @param {number} mistake 0..1 chance of deliberately picking a worse spot —
   *        this is the difficulty dial; 0 plays optimally.
   */
  function bestPlacement(matrix, type, mistake) {
    const all = placements(matrix, type);
    if (!all.length) return null;

    if (mistake && Math.random() < mistake) {
      // Slip: take a *second-rate* move, not a terrible one. Picking from the
      // top handful degrades play gently (weaker but still surviving); picking
      // from the worst half just makes the bot top itself out in seconds.
      all.sort((a, b) => b.score - a.score);
      const k = Math.min(all.length - 1, 4);
      if (k > 0) {
        const pick = all[1 + Math.floor(Math.random() * k)];
        return { rot: pick.rot, x: pick.x };
      }
    }
    let best = all[0];
    for (const p of all) if (p.score > best.score) best = p;
    return { rot: best.rot, x: best.x };
  }

  /* Highest occupied row, as a 0..1 "how buried am I" danger reading. */
  function danger(matrix) {
    const rows = matrix.length, cols = matrix[0].length;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (matrix[y][x]) return 1 - (y / rows);
      }
    }
    return 0;
  }

  T.Ai = { evaluate, placements, bestPlacement, danger };
})(globalThis.Tetris = globalThis.Tetris || {});
