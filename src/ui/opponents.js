/* Opponent mini-boards. Rendered from the server's periodic `boards` payload
 * (rows arrive as compact strings) — never predicted, since only your own
 * board needs zero-latency feel.
 *
 * Clicking a board (or Tab) selects it as the attack target. */
(function (T) {
  'use strict';

  function Opponents() {
    let root = null;
    let session = null;
    const cards = new Map();   // playerId -> { el, canvas, ctx, nameEl, walletEl }
    let onSelect = () => {};

    function makeCard(b) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'opp-card';
      el.innerHTML = `
        <span class="opp-head">
          <span class="opp-name"></span>
          <span class="opp-wallet"></span>
        </span>
        <canvas class="opp-canvas" width="100" height="200"></canvas>
        <span class="opp-fx"></span>
        <span class="opp-dead">OUT</span>`;
      el.addEventListener('click', () => onSelect(b.id));
      root.appendChild(el);
      return {
        el,
        canvas: el.querySelector('canvas'),
        ctx: el.querySelector('canvas').getContext('2d'),
        nameEl: el.querySelector('.opp-name'),
        walletEl: el.querySelector('.opp-wallet'),
        fxEl: el.querySelector('.opp-fx'),
      };
    }

    const Opp = {
      init(el, sess, selectFn) {
        root = el;
        session = sess;
        onSelect = selectFn || (() => {});
        this.clear();
      },

      clear() {
        cards.clear();
        if (root) root.innerHTML = '';
      },

      /* Draw all opponents from a boards payload. */
      update(boards) {
        if (!root) return;
        const theme = T.Renderer.theme;
        const seen = new Set();

        for (const b of boards) {
          if (b.id === session.you) continue;
          seen.add(b.id);
          let card = cards.get(b.id);
          if (!card) { card = makeCard(b); cards.set(b.id, card); }

          card.nameEl.textContent = b.name;
          card.walletEl.textContent = shortMoney(b.wallet);
          card.el.classList.toggle('dead', !b.alive);
          card.el.classList.toggle('targeted', session.targetId === b.id);
          // Coarse threat tier: can this opponent afford a High-tier attack?
          card.el.classList.toggle('threat', b.alive && b.wallet >= 20 * session.cBase);
          card.fxEl.textContent = (b.effects || [])
            .map((k) => ({ gravity_scale: 'SLOW', invert_lr: 'INV' }[k] || ''))
            .filter(Boolean).join(' ');

          drawMini(card.ctx, b.rows, theme);
        }

        for (const [id, card] of cards) {
          if (!seen.has(id)) { card.el.remove(); cards.delete(id); }
        }
      },

      /* Flash a card when it takes/deals an attack. */
      pulse(playerId, kind) {
        const card = cards.get(playerId);
        if (!card) return;
        card.el.classList.remove('hit', 'buffed');
        void card.el.offsetWidth;
        card.el.classList.add(kind === 'attack' ? 'hit' : 'buffed');
      },

      refreshTargeting() {
        for (const [id, card] of cards) {
          card.el.classList.toggle('targeted', session.targetId === id);
        }
      },
    };

    function shortMoney(n) {
      if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k';
      return String(n);
    }

    function drawMini(ctx, rows, theme) {
      const W = ctx.canvas.width, H = ctx.canvas.height;
      const cols = T.C.COLS;
      const cell = W / cols;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, 0, W, H);
      if (!rows) return;
      for (let y = 0; y < rows.length; y++) {
        const row = rows[y];
        for (let x = 0; x < cols; x++) {
          const ch = row[x];
          if (!ch || ch === '.') continue;
          const color = theme.pieces[ch] || theme.pieces.G;
          ctx.fillStyle = T.Themes.css(color, 0);
          ctx.fillRect(x * cell, y * cell, cell - 0.4, cell - 0.4);
        }
      }
    }

    return Opp;
  }

  T.Opponents = Opponents;
})(globalThis.Tetris = globalThis.Tetris || {});
