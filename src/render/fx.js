/* Visual effects: particle bursts, screen shake, well flash, hard-drop trails.
 * All effects respect reduced-motion (setReduced): particles/shake/trails are
 * skipped and flashes become gentle low-alpha fades. */
(function (T) {
  'use strict';

  const css = () => T.Themes.css;

  const particles = [];
  const trails = [];
  const rings = [];       // expanding impact rings on lock / landing
  let shakeAmp = 0;
  let shakeT = 0;
  let flash = null;       // { color, alpha, decay }
  let reduced = false;

  const Fx = {
    setReduced(v) { reduced = v; },
    get reduced() { return reduced; },

    /* Burst of glowing squares. x,y in canvas pixels. */
    burst(x, y, color, opts = {}) {
      if (reduced) return;
      const count = opts.count || 14;
      const speed = opts.speed || 220;
      for (let i = 0; i < count; i++) {
        const ang = opts.up
          ? -Math.PI / 2 + (Math.random() - 0.5) * 1.2
          : Math.random() * Math.PI * 2;
        const v = speed * (0.35 + Math.random() * 0.85);
        particles.push({
          x, y,
          vx: Math.cos(ang) * v,
          vy: Math.sin(ang) * v,
          g: opts.gravity !== undefined ? opts.gravity : 900,
          life: 1,
          decay: 1 / (opts.lifeSec || 0.55) * (0.8 + Math.random() * 0.4),
          size: (opts.size || 5) * (0.6 + Math.random() * 0.9),
          color,
        });
      }
    },

    /* Sweep of particles across a cleared row. */
    rowBurst(rowY, wellW, cellSize, colors) {
      if (reduced) return;
      const n = Math.floor(wellW / cellSize) * 2;
      for (let i = 0; i < n; i++) {
        const color = colors[i % colors.length];
        this.burst((i / n) * wellW + cellSize / 4, rowY, color, {
          count: 2, speed: 190, size: cellSize * 0.18, lifeSec: 0.6,
        });
      }
    },

    shake(amp) {
      if (reduced) return;
      shakeAmp = Math.max(shakeAmp, amp);
      shakeT = 0;
    },

    flashWell(color, strength) {
      flash = {
        color,
        alpha: reduced ? Math.min(strength, 0.18) : strength,
        decay: reduced ? 4 : 2.4,
      };
    },

    trail(colX, widthPx, fromY, toY, color) {
      if (reduced) return;
      trails.push({ x: colX, w: widthPx, fromY, toY, life: 1, color });
    },

    /* A soft shockwave where a piece settles — sells the weight of the drop. */
    ring(x, y, color, strength = 1) {
      if (reduced) return;
      rings.push({ x, y, life: 1, decay: 3.2, color, max: 34 * strength, w: 2.5 * strength });
    },

    update(dt) {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.g * dt;
        p.life -= p.decay * dt;
        if (p.life <= 0) particles.splice(i, 1);
      }
      for (let i = trails.length - 1; i >= 0; i--) {
        trails[i].life -= dt * 5;
        if (trails[i].life <= 0) trails.splice(i, 1);
      }
      if (shakeAmp > 0.2) {
        shakeT += dt;
        shakeAmp *= Math.pow(0.001, dt);   // fast exponential decay
      } else {
        shakeAmp = 0;
      }
      if (flash) {
        flash.alpha -= flash.decay * dt * flash.alpha;
        if (flash.alpha < 0.01) flash = null;
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        rings[i].life -= rings[i].decay * dt;
        if (rings[i].life <= 0) rings.splice(i, 1);
      }
    },

    shakeOffset() {
      if (shakeAmp <= 0.2) return { x: 0, y: 0 };
      return {
        x: Math.sin(shakeT * 143) * shakeAmp,
        y: Math.cos(shakeT * 97) * shakeAmp * 0.7,
      };
    },

    /* Draw on the FX canvas (already sized like the board canvas). */
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);

      if (trails.length) {
        for (const t of trails) {
          const grad = ctx.createLinearGradient(0, t.fromY, 0, t.toY);
          grad.addColorStop(0, css()(t.color, 10, 0));
          grad.addColorStop(1, css()(t.color, 10, 0.28 * t.life));
          ctx.fillStyle = grad;
          ctx.fillRect(t.x, t.fromY, t.w, t.toY - t.fromY);
        }
      }

      if (rings.length) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const r of rings) {
          const e = 1 - Math.pow(r.life, 2);        // ease outward
          const rad = r.max * e;
          ctx.globalAlpha = Math.max(0, r.life * 0.6);
          ctx.strokeStyle = css()(r.color, 14);
          ctx.lineWidth = r.w * r.life;
          ctx.beginPath();
          ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      if (particles.length) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const p of particles) {
          ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
          ctx.fillStyle = css()(p.color, 12);
          const s = p.size * (0.5 + p.life * 0.5);
          // Round particles read softer than hard squares.
          ctx.beginPath();
          ctx.arc(p.x, p.y, s / 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      if (flash) {
        ctx.fillStyle = flash.color;
        ctx.globalAlpha = Math.max(0, Math.min(0.9, flash.alpha));
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
      }
    },

    clear() {
      particles.length = 0;
      trails.length = 0;
      rings.length = 0;
      shakeAmp = 0;
      flash = null;
    },
  };

  T.Fx = Fx;
})(globalThis.Tetris = globalThis.Tetris || {});
