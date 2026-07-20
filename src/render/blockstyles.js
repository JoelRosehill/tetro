/* Block style registry — pluggable cell renderers (future shop: block skins).
 * A style is a draw function (ctx, x, y, size, color, opts) where color is a
 * theme {h,s,l} tuple. 'sprite' draws user-provided images from the asset
 * manifest; the renderer falls back to 'glass' when no skin image exists.
 *
 * Every style renders a single cell into a cell-sized box. Glow and cast
 * shadow are painted by the renderer into pre-baked sprites, so per-frame
 * cost stays at one drawImage per cell. */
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

  /* Shared 64px noise tile — breaks the flatness of pure vector fills.
   * Generated once, reused by every style and size. */
  let noiseTile = null;
  function getNoise() {
    if (noiseTile) return noiseTile;
    const n = 64;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const cx = c.getContext('2d');
    const img = cx.createImageData(n, n);
    for (let i = 0; i < n * n; i++) {
      const v = 128 + (Math.random() - 0.5) * 46;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 20;
    }
    cx.putImageData(img, 0, 0);
    noiseTile = c;
    return noiseTile;
  }

  /* Neon glass (default): a lit face with a bevelled rim, an inner core
   * highlight, a bounce-light bottom edge, and a faint grain pass. The light
   * source is consistently top-left across every style. */
  register('glass', 'Neon Glass', function (ctx, x, y, size, color, opts = {}) {
    const C = css();
    const inset = Math.max(1, size * 0.055);
    const s = size - inset * 2;
    const r = Math.max(2.5, size * 0.19);
    const gx = x + inset, gy = y + inset;

    // Body: vertical gradient from lit top to shaded bottom.
    const body = ctx.createLinearGradient(gx, gy, gx, gy + s);
    body.addColorStop(0, C(color, 17));
    body.addColorStop(0.42, C(color, 2));
    body.addColorStop(1, C(color, -19));
    roundedPath(ctx, gx, gy, s, s, r);
    ctx.fillStyle = body;
    ctx.fill();

    // Inner core glow — makes the block read as emissive rather than painted.
    const core = ctx.createRadialGradient(
      gx + s * 0.5, gy + s * 0.58, s * 0.05,
      gx + s * 0.5, gy + s * 0.5, s * 0.72);
    core.addColorStop(0, C(color, 22, 0.55));
    core.addColorStop(1, C(color, 0, 0));
    ctx.fillStyle = core;
    ctx.fill();

    // Grain, clipped to the cell.
    ctx.save();
    roundedPath(ctx, gx, gy, s, s, r);
    ctx.clip();
    const pat = ctx.createPattern(getNoise(), 'repeat');
    if (pat) {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = pat;
      ctx.fillRect(gx, gy, s, s);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // Specular sweep across the top third.
    const spec = ctx.createLinearGradient(gx, gy, gx, gy + s * 0.5);
    spec.addColorStop(0, 'rgba(255,255,255,0.46)');
    spec.addColorStop(1, 'rgba(255,255,255,0)');
    roundedPath(ctx, gx + s * 0.1, gy + s * 0.07, s * 0.8, s * 0.34, r * 0.6);
    ctx.fillStyle = spec;
    ctx.fill();

    // Bounce light along the bottom inner edge.
    ctx.save();
    roundedPath(ctx, gx, gy, s, s, r);
    ctx.clip();
    const bounce = ctx.createLinearGradient(gx, gy + s - s * 0.24, gx, gy + s);
    bounce.addColorStop(0, C(color, 0, 0));
    bounce.addColorStop(1, C(color, 26, 0.5));
    ctx.fillStyle = bounce;
    ctx.fillRect(gx, gy + s - s * 0.24, s, s * 0.24);
    ctx.restore();

    // Rim: brighter top-left, darker bottom-right.
    roundedPath(ctx, gx + 0.5, gy + 0.5, s - 1, s - 1, r);
    const rim = ctx.createLinearGradient(gx, gy, gx + s, gy + s);
    rim.addColorStop(0, C(color, 34, 0.9));
    rim.addColorStop(0.5, C(color, 14, 0.45));
    rim.addColorStop(1, C(color, -12, 0.7));
    ctx.strokeStyle = rim;
    ctx.lineWidth = Math.max(1, size * 0.035);
    ctx.stroke();
  });

  /* Matte: solid, low-sheen, physical. Reads calmer than glass. */
  register('flat', 'Matte', function (ctx, x, y, size, color) {
    const C = css();
    const inset = Math.max(1, size * 0.05);
    const s = size - inset * 2;
    const r = Math.max(1.5, size * 0.1);
    const gx = x + inset, gy = y + inset;

    const body = ctx.createLinearGradient(gx, gy, gx, gy + s);
    body.addColorStop(0, C(color, 6));
    body.addColorStop(1, C(color, -8));
    roundedPath(ctx, gx, gy, s, s, r);
    ctx.fillStyle = body;
    ctx.fill();

    ctx.save();
    roundedPath(ctx, gx, gy, s, s, r);
    ctx.clip();
    const pat = ctx.createPattern(getNoise(), 'repeat');
    if (pat) { ctx.globalAlpha = 0.75; ctx.fillStyle = pat; ctx.fillRect(gx, gy, s, s); ctx.globalAlpha = 1; }
    // Shaded lower edge gives thickness without a glow.
    ctx.fillStyle = C(color, -20, 0.85);
    ctx.fillRect(gx, gy + s - Math.max(2, s * 0.14), s, Math.max(2, s * 0.14));
    ctx.restore();

    roundedPath(ctx, gx + 0.5, gy + 0.5, s - 1, s - 1, r);
    ctx.strokeStyle = C(color, 16, 0.4);
    ctx.lineWidth = 1;
    ctx.stroke();
  });

  /* Retro pixel bevel: hard light top/left, hard shadow bottom/right. */
  register('pixel', 'Pixel', function (ctx, x, y, size, color) {
    const C = css();
    const b = Math.max(2, Math.floor(size * 0.14));
    ctx.fillStyle = C(color, 2);
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = C(color, 24);
    ctx.fillRect(x, y, size, b);
    ctx.fillRect(x, y, b, size);
    ctx.fillStyle = C(color, -22);
    ctx.fillRect(x, y + size - b, size, b);
    ctx.fillRect(x + size - b, y, b, size);
    ctx.fillStyle = C(color, 10);
    ctx.fillRect(x + b, y + b, size - b * 2, size - b * 2);
    // Single pixel of specular in the top-left inner corner.
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(x + b, y + b, Math.max(2, b * 0.9), Math.max(2, b * 0.9));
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
