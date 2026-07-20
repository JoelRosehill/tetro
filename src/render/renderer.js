/* Canvas renderer. Three layers:
 *   #bg     — fullscreen starfield + nebula (hue follows level)
 *   #board  — well grid, locked stack, ghost, active piece
 *   #fx     — particles, trails, flashes (drawn by T.Fx)
 * Block cells are pre-rendered to offscreen sprites per (style, piece, size)
 * so the glow (shadowBlur) costs nothing per frame.
 *
 * drawMiniBoard() renders any game snapshot at any cell size — this is the
 * hook future multiplayer uses to show opponents' boards. */
(function (T) {
  'use strict';

  const K = () => T.C;
  const css = () => T.Themes.css;

  let els = null;              // { wrap, bg, board, fx, hold, next }
  let theme = null;
  let styleId = 'glass';
  let showGhost = true;
  let cell = 30;
  let dpr = 1;
  const spriteCache = new Map();
  let stars = [];
  let blobs = [];

  function makeStars() {
    const d = theme.background.starDensity;
    const n = Math.round(140 * d);
    stars = [];
    for (let i = 0; i < n; i++) {
      stars.push({
        x: Math.random(), y: Math.random(),
        size: 0.6 + Math.random() * 1.8,
        phase: Math.random() * Math.PI * 2,
        speed: 0.5 + Math.random() * 1.5,
        drift: 0.002 + Math.random() * 0.006,
      });
    }
    blobs = [];
    for (let i = 0; i < 3; i++) {
      blobs.push({
        x: Math.random(), y: Math.random() * 0.8,
        r: 0.35 + Math.random() * 0.3,
        dx: (Math.random() - 0.5) * 0.008,
        dy: (Math.random() - 0.5) * 0.005,
        hueOff: i * 40 - 40,
      });
    }
  }

  function sizeCanvas(canvas, w, h) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  // --- Block sprites --------------------------------------------------------
  function blockSprite(type, size, glow) {
    const key = `${styleId}|${type}|${size}|${glow ? 1 : 0}`;
    let sprite = spriteCache.get(key);
    if (sprite) return sprite;

    const pad = glow ? Math.ceil(size * 0.7) : 2;
    const c = document.createElement('canvas');
    c.width = (size + pad * 2) * dpr;
    c.height = (size + pad * 2) * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const color = theme.pieces[type] || theme.pieces.G;
    const skinImg = T.Assets.skinBlock(theme.id, type) || T.Assets.skinBlock('default', type);
    const style = skinImg ? T.BlockStyles.get('sprite') : T.BlockStyles.get(styleId);
    style.draw(ctx, pad, pad, size, color, { glow, img: skinImg });

    sprite = { canvas: c, pad };
    spriteCache.set(key, sprite);
    return sprite;
  }

  function drawCell(ctx, type, px, py, glow) {
    const s = blockSprite(type, cell, glow);
    ctx.drawImage(s.canvas, px - s.pad, py - s.pad, cell + s.pad * 2, cell + s.pad * 2);
  }

  // --- Public API -----------------------------------------------------------
  const Renderer = {
    init(elements) {
      els = elements;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
    },

    setTheme(t) {
      theme = t;
      T.Themes.applyCss(t);
      spriteCache.clear();
      makeStars();
    },
    get theme() { return theme; },

    setBlockStyle(id) {
      styleId = id;
      spriteCache.clear();
    },
    setGhost(v) { showGhost = v; },

    get cell() { return cell; },
    cellCenter(mx, my) {
      return { x: (mx + 0.5) * cell, y: (my - K().HIDDEN_ROWS + 0.5) * cell };
    },
    get boardSize() {
      return { w: K().COLS * cell, h: K().VISIBLE_ROWS * cell };
    },

    resize() {
      const stage = els.wrap.closest('#stage') || els.wrap.parentElement;
      const availH = stage.clientHeight - 64;   // room for stage + well padding
      // Measure the actual side panels (they differ between solo and battle
      // mode) instead of guessing a fraction of the stage width.
      let sidesW = 0;
      const gap = parseFloat(getComputedStyle(stage).gap) || 24;
      for (const child of stage.children) {
        if (child.id === 'well' || child.hidden) continue;
        sidesW += child.getBoundingClientRect().width + gap;
      }
      const availW = Math.max(160, stage.clientWidth - sidesW - 32);
      cell = Math.max(12, Math.floor(Math.min(availH / K().VISIBLE_ROWS, availW / K().COLS)));
      const w = K().COLS * cell;
      const h = K().VISIBLE_ROWS * cell;
      els.wrap.style.width = w + 'px';
      els.wrap.style.height = h + 'px';
      sizeCanvas(els.board, w, h);
      sizeCanvas(els.fx, w, h);
      sizeCanvas(els.bg, window.innerWidth, window.innerHeight);
      spriteCache.clear();
      this.resizePreviews();
    },

    resizePreviews() {
      const pc = Math.max(10, Math.round(cell * 0.5));
      sizeCanvas(els.next, pc * 5, pc * 15.5);
      sizeCanvas(els.hold, pc * 5, pc * 3.5);
      if (els.hold2) sizeCanvas(els.hold2, pc * 5, pc * 3.5);
    },

    // --- Background ---------------------------------------------------------
    drawBackground(timeSec, level) {
      const canvas = els.bg;
      const ctx = canvas.getContext('2d');
      const w = canvas.width / dpr, h = canvas.height / dpr;
      ctx.clearRect(0, 0, w, h);

      const bgc = theme.background;
      const hue = (bgc.hueBase + (level - 1) * bgc.hueStep) % 360;

      for (const b of blobs) {
        const bx = ((b.x + timeSec * b.dx) % 1.2) * w;
        const by = ((b.y + timeSec * b.dy) % 1) * h;
        const r = b.r * Math.max(w, h);
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, r);
        g.addColorStop(0, `hsla(${(hue + b.hueOff + 360) % 360}, 70%, 40%, ${bgc.nebulaAlpha})`);
        g.addColorStop(1, 'hsla(0, 0%, 0%, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.fillStyle = '#fff';
      for (const s of stars) {
        const tw = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(timeSec * s.speed + s.phase));
        ctx.globalAlpha = tw * 0.7;
        const sx = ((s.x + timeSec * s.drift) % 1) * w;
        ctx.fillRect(sx, s.y * h, s.size, s.size);
      }
      ctx.globalAlpha = 1;
    },

    // --- Board --------------------------------------------------------------
    drawBoard(game) {
      const ctx = els.board.getContext('2d');
      const { COLS, VISIBLE_ROWS, HIDDEN_ROWS } = K();
      const w = COLS * cell, h = VISIBLE_ROWS * cell;
      const st = game.state;
      ctx.clearRect(0, 0, w, h);

      // Well interior + grid.
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = theme.ui['--well-line'];
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < COLS; x++) {
        ctx.moveTo(x * cell + 0.5, 0);
        ctx.lineTo(x * cell + 0.5, h);
      }
      for (let y = 1; y < VISIBLE_ROWS; y++) {
        ctx.moveTo(0, y * cell + 0.5);
        ctx.lineTo(w, y * cell + 0.5);
      }
      ctx.stroke();

      // Locked stack (with clearing-rows dissolve).
      const clearing = st.phase === 'clearing';
      const p = clearing ? 1 - st.clearTimer / st.clearTotal : 0;
      for (let my = HIDDEN_ROWS; my < K().ROWS; my++) {
        const sy = (my - HIDDEN_ROWS) * cell;
        const isClearing = clearing && st.clearingRows.includes(my);
        for (let mx = 0; mx < COLS; mx++) {
          const t = st.matrix[my][mx];
          if (!t) continue;
          if (isClearing) {
            ctx.save();
            if (p < 0.35) {
              drawCell(ctx, t, mx * cell, sy, true);
              ctx.globalAlpha = (p / 0.35) * 0.85;
              ctx.fillStyle = '#fff';
              ctx.fillRect(mx * cell, sy, cell, cell);
            } else {
              const fade = 1 - (p - 0.35) / 0.65;
              ctx.globalAlpha = fade;
              drawCell(ctx, t, mx * cell, sy, true);
              ctx.globalAlpha = fade * 0.5;
              ctx.fillStyle = '#fff';
              ctx.fillRect(mx * cell, sy, cell, cell);
            }
            ctx.restore();
          } else {
            drawCell(ctx, t, mx * cell, sy, false);
          }
        }
      }

      // Ghost piece (outline, never solid).
      const act = st.active;
      if (act && showGhost && st.phase === 'falling') {
        const gy = game.ghostY();
        if (gy !== null && gy !== act.y) {
          const cells = game.cellsOf(act.type, act.rot);
          const color = theme.pieces[act.type];
          ctx.save();
          ctx.strokeStyle = css()(color, 8, 0.55);
          ctx.fillStyle = css()(color, 0, 0.08);
          ctx.lineWidth = 2;
          for (const [cx, cy] of cells) {
            const sx = (act.x + cx) * cell;
            const sy = (gy + cy - HIDDEN_ROWS) * cell;
            if (sy + cell <= 0) continue;
            ctx.fillRect(sx + 2, sy + 2, cell - 4, cell - 4);
            ctx.strokeRect(sx + 2, sy + 2, cell - 4, cell - 4);
          }
          ctx.restore();
        }
      }

      // Active piece.
      if (act && st.phase === 'falling') {
        const cells = game.cellsOf(act.type, act.rot);
        for (const [cx, cy] of cells) {
          const sy = (act.y + cy - HIDDEN_ROWS) * cell;
          if (sy + cell <= 0) continue;
          drawCell(ctx, act.type, (act.x + cx) * cell, sy, true);
        }
      }

      // Danger vignette when the stack reaches the top rows.
      let danger = false;
      for (let my = HIDDEN_ROWS; my < HIDDEN_ROWS + 4 && !danger; my++) {
        for (let mx = 0; mx < COLS; mx++) {
          if (st.matrix[my][mx]) { danger = true; break; }
        }
      }
      if (danger && st.phase !== 'over') {
        const g = ctx.createLinearGradient(0, 0, 0, cell * 5);
        g.addColorStop(0, 'rgba(255, 40, 40, 0.22)');
        g.addColorStop(1, 'rgba(255, 40, 40, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, cell * 5);
      }
    },

    drawFx(dt) {
      const ctx = els.fx.getContext('2d');
      const { w, h } = this.boardSize;
      T.Fx.update(dt);
      T.Fx.draw(ctx, w, h);
      const off = T.Fx.shakeOffset();
      els.wrap.style.transform = off.x || off.y ? `translate(${off.x}px, ${off.y}px)` : '';
    },

    // --- Previews (hold + next queue) ---------------------------------------
    drawPieceInBox(ctx, type, boxX, boxY, boxW, boxH, pc, dim) {
      const cells = K().PIECES[type].rots[0];
      let minX = 9, maxX = -9, minY = 9, maxY = -9;
      for (const [x, y] of cells) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      const pw = (maxX - minX + 1) * pc, ph = (maxY - minY + 1) * pc;
      const ox = boxX + (boxW - pw) / 2, oy = boxY + (boxH - ph) / 2;
      const color = theme.pieces[type];
      const style = T.BlockStyles.get(styleId === 'sprite' ? 'glass' : styleId);
      if (dim) ctx.globalAlpha = 0.35;
      for (const [x, y] of cells) {
        style.draw(ctx, ox + (x - minX) * pc, oy + (y - minY) * pc, pc, color, { glow: false });
      }
      ctx.globalAlpha = 1;
    },

    drawNext(queue) {
      const ctx = els.next.getContext('2d');
      const w = els.next.width / dpr, h = els.next.height / dpr;
      const pc = Math.max(10, Math.round(cell * 0.5));
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < Math.min(5, queue.length); i++) {
        this.drawPieceInBox(ctx, queue[i], 0, i * pc * 3 + (i === 0 ? 0 : pc * 0.5), w, pc * 3, i === 0 ? pc : pc * 0.82);
      }
    },

    drawHold(type, canHold, slot) {
      const canvas = slot === 1 ? els.hold2 : els.hold;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const w = canvas.width / dpr, h = canvas.height / dpr;
      ctx.clearRect(0, 0, w, h);
      if (type) {
        const pc = Math.max(10, Math.round(cell * 0.5));
        this.drawPieceInBox(ctx, type, 0, 0, w, h, pc, !canHold);
      }
    },

    /* Future multiplayer: render any snapshot small (opponent boards). */
    drawMiniBoard(ctx, snapshot, miniCell) {
      const { COLS, VISIBLE_ROWS, HIDDEN_ROWS } = K();
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(0, 0, COLS * miniCell, VISIBLE_ROWS * miniCell);
      for (let my = HIDDEN_ROWS; my < K().ROWS; my++) {
        for (let mx = 0; mx < COLS; mx++) {
          const t = snapshot.matrix[my][mx];
          if (!t) continue;
          const color = theme.pieces[t] || theme.pieces.G;
          ctx.fillStyle = css()(color, 0);
          ctx.fillRect(mx * miniCell, (my - HIDDEN_ROWS) * miniCell, miniCell - 0.5, miniCell - 0.5);
        }
      }
    },
  };

  T.Renderer = Renderer;
})(globalThis.Tetris = globalThis.Tetris || {});
