/* Block style registry — pluggable cell renderers (future shop: block skins).
 * A style is a draw function (ctx, x, y, size, color, opts) where color is a
 * theme {h,s,l} tuple. 'sprite' draws user-provided images from the asset
 * manifest; the renderer falls back to 'glass' when no skin image exists. */
(function (T) {
  'use strict';

  const styles = Object.create(null);
  const order = [];
  const css = () => T.Themes.css;

  function register(id, name, draw) {
    styles[id] = { id, name, draw };
    order.push(id);
  }

  function roundedPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* Glass neon (default): rounded cell, vertical gradient, specular top line,
   * colored glow when opts.glow. */
  register('glass', 'Neon Glass', function (ctx, x, y, size, color, opts = {}) {
    const C = css();
    const inset = Math.max(1, size * 0.06);
    const s = size - inset * 2;
    const r = Math.max(2, size * 0.16);
    const gx = x + inset, gy = y + inset;

    if (opts.glow) {
      ctx.save();
      ctx.shadowColor = C(color, 5, 0.9);
      ctx.shadowBlur = size * 0.55;
      roundedPath(ctx, gx, gy, s, s, r);
      ctx.fillStyle = C(color, 0);
      ctx.fill();
      ctx.restore();
    }

    const grad = ctx.createLinearGradient(gx, gy, gx, gy + s);
    grad.addColorStop(0, C(color, 14));
    grad.addColorStop(0.5, C(color, 0));
    grad.addColorStop(1, C(color, -14));
    roundedPath(ctx, gx, gy, s, s, r);
    ctx.fillStyle = grad;
    ctx.fill();

    // Specular highlight along the top edge.
    const hg = ctx.createLinearGradient(gx, gy, gx, gy + s * 0.45);
    hg.addColorStop(0, 'rgba(255,255,255,0.5)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    roundedPath(ctx, gx + s * 0.12, gy + inset, s * 0.76, s * 0.3, r * 0.7);
    ctx.fillStyle = hg;
    ctx.fill();

    roundedPath(ctx, gx, gy, s, s, r);
    ctx.strokeStyle = C(color, 22, 0.65);
    ctx.lineWidth = 1;
    ctx.stroke();
  });

  /* Matte flat: solid fill, darker bottom-right edge, no glow. */
  register('flat', 'Matte', function (ctx, x, y, size, color) {
    const C = css();
    const inset = Math.max(1, size * 0.05);
    const s = size - inset * 2;
    ctx.fillStyle = C(color, 0);
    ctx.fillRect(x + inset, y + inset, s, s);
    ctx.fillStyle = C(color, -16);
    ctx.fillRect(x + inset, y + inset + s - Math.max(2, s * 0.12), s, Math.max(2, s * 0.12));
    ctx.strokeStyle = C(color, -24, 0.8);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + inset + 0.5, y + inset + 0.5, s - 1, s - 1);
  });

  /* Retro pixel bevel: hard light top/left, hard shadow bottom/right. */
  register('pixel', 'Pixel', function (ctx, x, y, size, color) {
    const C = css();
    const b = Math.max(2, Math.floor(size * 0.14));
    ctx.fillStyle = C(color, 0);
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = C(color, 20);
    ctx.fillRect(x, y, size, b);
    ctx.fillRect(x, y, b, size);
    ctx.fillStyle = C(color, -20);
    ctx.fillRect(x, y + size - b, size, b);
    ctx.fillRect(x + size - b, y, b, size);
    ctx.fillStyle = C(color, 8);
    ctx.fillRect(x + b, y + b, size - b * 2, size - b * 2);
  });

  /* Sprite: user-provided skin image (opts.img). Renderer resolves the image
   * per piece from the asset manifest before calling. */
  register('sprite', 'Custom Skin', function (ctx, x, y, size, color, opts = {}) {
    if (opts.img) {
      ctx.drawImage(opts.img, x, y, size, size);
    } else {
      styles.glass.draw(ctx, x, y, size, color, opts);
    }
  });

  T.BlockStyles = {
    register,
    get: (id) => styles[id] || styles.glass,
    /* Styles users can pick in Settings ('sprite' appears only when a skin
     * asset is actually present). */
    list: () => order.filter((id) => id !== 'sprite').map((id) => styles[id]),
  };
})(globalThis.Tetris = globalThis.Tetris || {});
