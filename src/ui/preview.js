/* Live game preview for the mode-select screen: a lightweight Tetris AI plays
 * a real T.Game instance and the result is drawn onto a slide's canvas, so
 * each mode looks like someone is actively playing it.
 *
 * The AI is a standard heuristic (aggregate height / holes / bumpiness /
 * lines) that picks the best placement for each piece, then drives the game's
 * own move/rotate/drop API toward it — so the preview is authentic play, not a
 * canned loop. Purely cosmetic: never touches the real game. */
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

  /* Best (rotation, x) for `type` on `matrix`; null if nothing fits. */
  function bestPlacement(matrix, type) {
    const rots = T.C.PIECES[type].rots;
    const cols = matrix[0].length;
    let best = null, bestScore = -Infinity;
    for (let rot = 0; rot < rots.length; rot++) {
      const cells = rots[rot];
      for (let px = -2; px <= cols; px++) {
        let py = 0;                        // start at the top of the matrix
        if (T.Board.collides(matrix, cells, px, py)) continue;  // column too tall / x out of bounds
        while (!T.Board.collides(matrix, cells, px, py + 1)) py++;
        const clone = matrix.map((r) => r.slice());
        let ok = true;
        for (const [cx, cy] of cells) {
          const x = px + cx, y = py + cy;
          if (y < 0 || x < 0 || x >= cols) { ok = false; break; }
          clone[y][x] = type;
        }
        if (!ok) continue;
        const score = evaluate(clone);
        if (score > bestScore) { bestScore = score; best = { rot, x: px }; }
      }
    }
    return best;
  }

  function Preview(canvas, opts) {
    opts = opts || {};
    const ctx = canvas.getContext('2d');
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let game = null;
    let plan = null;            // { rot, x } target for the active piece
    let planFor = null;         // active piece object the plan was made for
    let actTimer = 0;           // frames until next bot action
    let garbageTimer = 0;
    let running = false;

    const ACTION_EVERY = 5;     // frames between bot moves (watchable pace)

    function fresh() {
      game = T.Game({ seed: (Math.random() * 0xffffffff) >>> 0, levelMode: 'lines' });
      plan = null; planFor = null; actTimer = 0;
      garbageTimer = 180 + Math.floor(Math.random() * 240);
      // Warm up: fast-forward a few dozen placed pieces so the preview opens
      // mid-game (a full-looking board) instead of empty.
      const target = 40 + Math.floor(Math.random() * 30);
      let guard = 6000;
      while (game.state.stats.pieces < target && game.state.phase !== 'over' && guard-- > 0) {
        botTick();
        game.step();
      }
      if (game.state.phase === 'over') fresh();   // unlucky top-out: reroll
    }

    function botTick() {
      const st = game.state;
      if (st.phase !== 'falling' || !st.active) return;
      const p = st.active;
      if (planFor !== p) {                 // new piece → think
        plan = bestPlacement(st.matrix, p.type);
        planFor = p;
      }
      if (!plan) { game.hardDrop(); return; }
      if (p.rot !== plan.rot) { game.rotate(1); return; }
      if (p.x < plan.x) { game.moveRight(); return; }
      if (p.x > plan.x) { game.moveLeft(); return; }
      game.hardDrop();                     // aligned → slam it
    }

    const api = {
      start() { if (!game) fresh(); running = true; },
      stop() { running = false; },

      /* Advance the simulation. Called from the menu loop for the active
       * slide only (neighbours stay paused to save CPU). */
      step() {
        if (!running || !game) return;
        if (game.state.phase === 'over') { fresh(); return; }
        if (--actTimer <= 0) { botTick(); actTimer = ACTION_EVERY; }
        // Battle preview: periodic incoming garbage for flavour.
        if (opts.garbage && --garbageTimer <= 0) {
          game.receiveGarbage(1 + Math.floor(Math.random() * 3));
          garbageTimer = 200 + Math.floor(Math.random() * 260);
        }
        game.step();
      },

      resize() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        const r = canvas.getBoundingClientRect();
        canvas.width = Math.max(1, Math.round(r.width * dpr));
        canvas.height = Math.max(1, Math.round(r.height * dpr));
      },

      render() {
        if (!game) return;
        const { COLS, VISIBLE_ROWS, HIDDEN_ROWS, ROWS } = T.C;
        const cw = canvas.width / dpr, ch = canvas.height / dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, cw, ch);
        if (cw < 4 || ch < 4) return;

        const cell = Math.min(cw / COLS, ch / VISIBLE_ROWS);
        const bw = cell * COLS, bh = cell * VISIBLE_ROWS;
        const ox = (cw - bw) / 2, oy = (ch - bh) / 2;
        const theme = T.Renderer.theme;
        const css = T.Themes.css;

        // Screen recess.
        ctx.fillStyle = 'rgba(6, 8, 20, 0.92)';
        ctx.fillRect(ox, oy, bw, bh);
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 1; x < COLS; x++) { ctx.moveTo(ox + x * cell + 0.5, oy); ctx.lineTo(ox + x * cell + 0.5, oy + bh); }
        for (let y = 1; y < VISIBLE_ROWS; y++) { ctx.moveTo(ox, oy + y * cell + 0.5); ctx.lineTo(ox + bw, oy + y * cell + 0.5); }
        ctx.stroke();

        const st = game.state;
        const drawCell = (type, sx, sy) => {
          const color = theme.pieces[type] || theme.pieces.G;
          const b = Math.max(1, cell * 0.13);
          ctx.fillStyle = css(color, 0);
          ctx.fillRect(sx, sy, cell, cell);
          ctx.fillStyle = css(color, 18, 0.9);
          ctx.fillRect(sx, sy, cell, b); ctx.fillRect(sx, sy, b, cell);
          ctx.fillStyle = css(color, -18, 0.9);
          ctx.fillRect(sx, sy + cell - b, cell, b); ctx.fillRect(sx + cell - b, sy, b, cell);
        };

        for (let my = HIDDEN_ROWS; my < ROWS; my++) {
          const sy = oy + (my - HIDDEN_ROWS) * cell;
          for (let mx = 0; mx < COLS; mx++) {
            if (st.matrix[my][mx]) drawCell(st.matrix[my][mx], ox + mx * cell, sy);
          }
        }
        if (st.active && st.phase === 'falling') {
          for (const [cx, cy] of T.C.PIECES[st.active.type].rots[st.active.rot]) {
            const my = st.active.y + cy;
            if (my < HIDDEN_ROWS) continue;
            drawCell(st.active.type, ox + (st.active.x + cx) * cell, oy + (my - HIDDEN_ROWS) * cell);
          }
        }
      },
    };
    return api;
  }

  T.Preview = Preview;
})(globalThis.Tetris = globalThis.Tetris || {});
