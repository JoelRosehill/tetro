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
  let cityBuffer = null;      // pre-rendered sky (gradient, stars, moon)
  let cityWindows = [];       // procedural windows eligible to twinkle
  let cityClouds = [];        // drifting foreground clouds (uses sprite.cloud)
  let cityBuildings = [];     // scrolling skyscraper layers (uses floor+roof sprites)
  let cityW = 0, cityH = 0;

  // Small deterministic PRNG so the skyline is stable across frames/resizes.
  function mulberry(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Build a pixel-art night skyline into an offscreen buffer once per size.
   * Layered building rows (far dim → near dark) with lit windows; the buffer
   * is blitted each frame and a few windows twinkle on top. */
  function makeCity(w, h) {
    cityW = w; cityH = h;
    const buf = document.createElement('canvas');
    buf.width = Math.round(w * dpr);
    buf.height = Math.round(h * dpr);
    const ctx = buf.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    const bg = theme.background;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, bg.skyTop || '#141033');
    sky.addColorStop(1, bg.skyBottom || '#3a2a7a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Stars in the upper sky.
    const rnd = mulberry(0x7e751);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < Math.round(90 * (bg.starDensity || 0.7)); i++) {
      const sx = Math.floor(rnd() * w), sy = Math.floor(rnd() * h * 0.55);
      const s = rnd() < 0.15 ? 2 : 1;
      ctx.globalAlpha = 0.4 + rnd() * 0.5;
      ctx.fillRect(sx, sy, s, s);
    }
    ctx.globalAlpha = 1;

    // Moon is drawn in drawCity (on top of the backdrop), not baked here.

    // Skyscrapers: if the floor + roof sprites are loaded, the skyline is built
    // from them (stacked, tinted, scrolling — see makeSkyline) and NOT baked
    // into this static buffer. Otherwise fall back to procedural buildings.
    const floorImg = T.Assets.image('sprite.floor');
    const roofImg = T.Assets.image('sprite.roof');
    const haveSprites = floorImg && roofImg;

    cityWindows = [];
    if (!haveSprites) {
      const layers = [
        { base: 0.62, colr: '#231a4a', wcol: '#5a4bd0', wa: 0.35, minW: 26, maxW: 46, minH: 0.12, maxH: 0.3, seed: 11 },
        { base: 0.78, colr: '#181235', wcol: '#7d6cf0', wa: 0.5, minW: 30, maxW: 60, minH: 0.16, maxH: 0.4, seed: 23 },
        { base: 1.0, colr: '#0d0a24', wcol: '#ffd66b', wa: 0.7, minW: 36, maxW: 74, minH: 0.2, maxH: 0.52, seed: 37 },
      ];
      const px = Math.max(2, Math.round(h / 260));
      for (const L of layers) {
        const r = mulberry(L.seed);
        let x = -r() * 40;
        const baseY = h * L.base;
        while (x < w + 40) {
          const bw = Math.round((L.minW + r() * (L.maxW - L.minW)));
          const bh = Math.round(h * (L.minH + r() * (L.maxH - L.minH)));
          const bx = Math.round(x), by = Math.round(baseY - bh);
          ctx.fillStyle = L.colr;
          ctx.fillRect(bx, by, bw, baseY - by);
          const gap = px * 3;
          for (let wy = by + gap; wy < baseY - px; wy += gap) {
            for (let wx = bx + gap; wx < bx + bw - px; wx += gap) {
              if (r() < 0.6) {
                const win = { x: wx, y: wy, s: px, base: L.wa, col: L.wcol };
                ctx.globalAlpha = L.wa * (0.5 + r() * 0.5);
                ctx.fillStyle = L.wcol;
                ctx.fillRect(wx, wy, px, px);
                if (L === layers[2] && r() < 0.25) cityWindows.push(win);
              }
            }
          }
          ctx.globalAlpha = 1;
          x += bw + Math.round(r() * 8);
        }
      }
    }
    cityBuffer = buf;

    cityBuildings = haveSprites ? makeSkyline(w, h, floorImg, roofImg) : [];

    // Drifting clouds live in the upper sky band (positions are fractions of
    // the viewport, so they survive a resize). Drawn live in drawCity from the
    // sprite.cloud asset — no cloud image, no clouds.
    const rc = mulberry(0x5c10d5);
    cityClouds = [];
    for (let i = 0; i < 3; i++) {
      cityClouds.push({
        x0: rc(),                        // start position, 0..1 of the loop span
        y: 0.05 + rc() * 0.28,           // top sky band
        scale: 0.55 + rc() * 0.55,       // relative width
        speed: 3 + rc() * 5,             // px/sec — gentle, slower than the city
        alpha: 0.5 + rc() * 0.4,         // fainter = further away
      });
    }
  }

  /* Pre-render one skyscraper: a roof cap over `floors` stacked floor tiles,
   * hue/brightness-shifted so each building looks distinct. Baked to its own
   * canvas so scrolling costs one drawImage per building per frame. */
  function makeBuilding(floorImg, roofImg, wPx, floors, tint) {
    const fH = Math.round(floorImg.height * (wPx / floorImg.width));
    const rH = Math.round(roofImg.height * (wPx / roofImg.width));
    const totalH = rH + floors * fH;
    const c = document.createElement('canvas');
    c.width = Math.round(wPx * dpr);
    c.height = Math.round(totalH * dpr);
    const cx = c.getContext('2d');
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.imageSmoothingEnabled = false;
    // Per-building recolor. hue-rotate shifts the blue body and the yellow
    // windows together; brightness sells depth.
    cx.filter = `hue-rotate(${tint.hue}deg) brightness(${tint.bright}) saturate(${tint.sat})`;
    for (let i = 0; i < floors; i++) {
      cx.drawImage(floorImg, 0, rH + i * fH, wPx, fH + 1); // +1 hides seam rounding
    }
    cx.drawImage(roofImg, 0, 0, wPx, rH);
    cx.filter = 'none';
    return { canvas: c, w: wPx, h: totalH };
  }

  /* Two parallax rows of skyscrapers laid across a strip wider than the
   * screen; drawCity scrolls each row rightward and wraps it. */
  function makeSkyline(w, h, floorImg, roofImg) {
    const rows = [
      // Far row: smaller, dimmer, slower.
      { seed: 0x51a3, wMin: 66, wMax: 104, fMin: 2, fMax: 4, speed: 5, alpha: 0.5, baseline: h * 0.99, bMin: 0.45, bMax: 0.8 },
      // Near row: larger, brighter, faster.
      { seed: 0x9c31, wMin: 96, wMax: 168, fMin: 2, fMax: 6, speed: 11, alpha: 0.5, baseline: h, bMin: 0.72, bMax: 1.25 },
    ];
    const built = [];
    for (const R of rows) {
      const r = mulberry(R.seed);
      const target = w * 1.6;
      const buildings = [];
      let x = 0;
      while (x < target) {
        const wPx = Math.round(R.wMin + r() * (R.wMax - R.wMin));
        const floors = R.fMin + Math.floor(r() * (R.fMax - R.fMin + 1));
        const tint = {
          hue: (r() * 2 - 1) * 45,                 // ±45° hue shift — clearly varied
          bright: R.bMin + r() * (R.bMax - R.bMin),
          sat: 0.7 + r() * 0.8,
        };
        const b = makeBuilding(floorImg, roofImg, wPx, floors, tint);
        b.x = x;
        buildings.push(b);
        x += wPx + Math.round(r() * 30 - 8);        // gap, occasionally slight overlap
      }
      built.push({ buildings, stripW: x, speed: R.speed, alpha: R.alpha, baseline: R.baseline });
    }
    return built;
  }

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
  /* Cells are pre-baked into padded sprites so the expensive parts — glow,
   * cast shadow, grain, gradients — are paid once per (style, piece, size)
   * instead of once per cell per frame.
   *
   * variant: 'stack' (settled, soft cast shadow, no glow)
   *          'active' (falling, glow + stronger shadow)
   *          'flat'   (previews: no glow, no shadow) */
  function blockSprite(type, size, variant) {
    const key = `${styleId}|${type}|${size}|${variant}`;
    let sprite = spriteCache.get(key);
    if (sprite) return sprite;

    const glow = variant === 'active';
    const shadow = variant !== 'flat';
    const pad = Math.ceil(size * (glow ? 0.75 : shadow ? 0.42 : 0.06)) + 2;

    const c = document.createElement('canvas');
    c.width = (size + pad * 2) * dpr;
    c.height = (size + pad * 2) * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const color = theme.pieces[type] || theme.pieces.G;
    const skinImg = T.Assets.skinBlock(theme.id, type) || T.Assets.skinBlock('default', type);
    const style = skinImg ? T.BlockStyles.get('sprite') : T.BlockStyles.get(styleId);

    // Cast shadow first, offset down-right from the top-left key light. Drawn
    // as a blurred silhouette of the block itself so it matches its shape.
    if (shadow) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = size * 0.3;
      ctx.shadowOffsetX = size * 0.055;
      ctx.shadowOffsetY = size * 0.1;
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#000';
      const inset = size * 0.08;
      const r = Math.max(2, size * 0.18);
      ctx.beginPath();
      ctx.moveTo(pad + inset + r, pad + inset);
      ctx.arcTo(pad + size - inset, pad + inset, pad + size - inset, pad + size - inset, r);
      ctx.arcTo(pad + size - inset, pad + size - inset, pad + inset, pad + size - inset, r);
      ctx.arcTo(pad + inset, pad + size - inset, pad + inset, pad + inset, r);
      ctx.arcTo(pad + inset, pad + inset, pad + size - inset, pad + inset, r);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Neon bloom for the piece in play.
    if (glow) {
      ctx.save();
      ctx.shadowColor = css()(color, 8, 0.95);
      ctx.shadowBlur = size * 0.6;
      ctx.fillStyle = css()(color, 0);
      const r = Math.max(2, size * 0.18);
      const gx = pad + size * 0.08, gs = size * 0.84;
      ctx.beginPath();
      ctx.moveTo(gx + r, pad + size * 0.08);
      ctx.arcTo(gx + gs, pad + size * 0.08, gx + gs, pad + size * 0.08 + gs, r);
      ctx.arcTo(gx + gs, pad + size * 0.08 + gs, gx, pad + size * 0.08 + gs, r);
      ctx.arcTo(gx, pad + size * 0.08 + gs, gx, pad + size * 0.08, r);
      ctx.arcTo(gx, pad + size * 0.08, gx + gs, pad + size * 0.08, r);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    style.draw(ctx, pad, pad, size, color, { glow, img: skinImg });

    sprite = { canvas: c, pad };
    spriteCache.set(key, sprite);
    return sprite;
  }

  function drawCell(ctx, type, px, py, variant) {
    const s = blockSprite(type, cell, variant || 'stack');
    ctx.drawImage(s.canvas, px - s.pad, py - s.pad, cell + s.pad * 2, cell + s.pad * 2);
  }

  function easeOutCubic(t) {
    const k = Math.max(0, Math.min(1, t));
    return 1 - Math.pow(1 - k, 3);
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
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
      cityBuffer = null;                 // rebuilt lazily by drawCity
      if (t.background.kind !== 'city') makeStars();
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

      if (theme.background.kind === 'city') {
        this.drawCity(ctx, w, h, timeSec);
        return;
      }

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

    /* Pixel-city backdrop. A user-supplied image at manifest key
     * `bg.<themeId>` (e.g. bg.retro) sits behind the dynamic city elements;
     * otherwise the procedural offscreen skyline is blitted. Clouds,
     * scrolling skyscrapers, moon, and twinkling windows draw on top. */
    drawCity(ctx, w, h, timeSec) {
      ctx.imageSmoothingEnabled = false;

      // Always run makeCity to populate cityBuildings, cityClouds, cityWindows
      // (needed regardless of whether a backdrop image replaces the buffer).
      if (!cityBuffer || cityW !== w || cityH !== h) makeCity(w, h);

      const img = T.Assets.image('bg.' + theme.id) || T.Assets.image('bg.city');
      if (img) {
        const scale = Math.max(w / img.width, h / img.height);
        const dw = img.width * scale, dh = img.height * scale;
        ctx.fillStyle = theme.background.skyBottom || '#000';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      } else {
        ctx.drawImage(cityBuffer, 0, 0, w, h);
      }

      // Moon — drawn on top of the backdrop image (or the procedural sky) when
      // the theme has one. Uses the sprite.moon asset if available.
      const bg = theme.background;
      if (bg.moon) {
        const moonImg = T.Assets.image('sprite.moon');
        const mx = w * 0.7, my = h * 0.09;
        const md = Math.max(64, h * 0.15);
        const glow = ctx.createRadialGradient(mx, my, md * 0.18, mx, my, md * 0.95);
        glow.addColorStop(0, 'rgba(255,250,220,0.22)');
        glow.addColorStop(1, 'rgba(255,250,220,0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(mx, my, md * 0.95, 0, Math.PI * 2); ctx.fill();
        if (moonImg) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(moonImg, mx - md / 2, my - md / 2, md, md * (moonImg.height / moonImg.width));
        } else {
          ctx.fillStyle = '#fdf6d8';
          ctx.beginPath(); ctx.arc(mx, my, md / 2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = bg.skyTop || '#141033';
          ctx.beginPath(); ctx.arc(mx + md * 0.25, my - md * 0.18, md * 0.46, 0, Math.PI * 2); ctx.fill();
        }
      }

      // Drifting clouds across the upper sky (skipped if the asset is absent).
      const cloud = T.Assets.image('sprite.cloud');
      if (cloud) {
        for (const c of cityClouds) {
          const cw = w * 0.3 * c.scale;
          const ch = cw * (cloud.height / cloud.width);
          const span = w + cw;                       // wrap off-screen → off-screen
          // Clouds drift LEFT (the city scrolls right) so the two layers move
          // against each other for parallax. Extra +span keeps the modulo
          // positive as time grows.
          const x = (((c.x0 * span - timeSec * c.speed) % span) + span) % span - cw;
          ctx.globalAlpha = c.alpha;
          ctx.drawImage(cloud, x, c.y * h, cw, ch);
        }
        ctx.globalAlpha = 1;
      }

      // Scrolling skyscrapers (sprite skyline), drifting rightward and wrapping.
      if (cityBuildings.length) {
        ctx.imageSmoothingEnabled = false;
        for (const row of cityBuildings) {
          const scroll = (timeSec * row.speed) % row.stripW;
          ctx.globalAlpha = row.alpha;
          for (const b of row.buildings) {
            const dx = (b.x + scroll) % row.stripW;
            const y = row.baseline - b.h;
            // Primary position plus the wrapped copy, so a building leaving the
            // right edge re-enters on the left seamlessly.
            if (dx <= w && dx + b.w >= 0) ctx.drawImage(b.canvas, dx, y, b.w, b.h);
            const wx = dx - row.stripW;
            if (wx <= w && wx + b.w >= 0) ctx.drawImage(b.canvas, wx, y, b.w, b.h);
          }
        }
        ctx.globalAlpha = 1;
      } else {
        // Procedural fallback: twinkle a handful of near-windows.
        for (let i = 0; i < cityWindows.length; i++) {
          const win = cityWindows[i];
          const tw = 0.5 + 0.5 * Math.sin(timeSec * 2 + i * 1.7);
          if (tw < 0.35) continue;
          ctx.globalAlpha = win.base * tw;
          ctx.fillStyle = win.col;
          ctx.fillRect(win.x, win.y, win.s, win.s);
        }
        ctx.globalAlpha = 1;
      }
    },

    // --- Board --------------------------------------------------------------
    drawBoard(game) {
      const ctx = els.board.getContext('2d');
      const { COLS, VISIBLE_ROWS, HIDDEN_ROWS } = K();
      const w = COLS * cell, h = VISIBLE_ROWS * cell;
      const st = game.state;
      ctx.clearRect(0, 0, w, h);

      // Well interior: a soft vertical gradient (lighter at the top, where the
      // key light is) rather than a flat wash, plus an inner top shadow so the
      // playfield reads as a recess rather than a sticker.
      const floor = ctx.createLinearGradient(0, 0, 0, h);
      floor.addColorStop(0, 'rgba(0, 0, 0, 0.30)');
      floor.addColorStop(0.55, 'rgba(0, 0, 0, 0.46)');
      floor.addColorStop(1, 'rgba(0, 0, 0, 0.58)');
      ctx.fillStyle = floor;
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

      const lip = ctx.createLinearGradient(0, 0, 0, cell * 1.1);
      lip.addColorStop(0, 'rgba(0, 0, 0, 0.5)');
      lip.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lip;
      ctx.fillRect(0, 0, w, cell * 1.1);

      // Locked stack. During a clear, rows flash then collapse: every row
      // above a cleared line slides down by the number of lines below it,
      // eased, so the stack settles instead of teleporting.
      const clearing = st.phase === 'clearing';
      const p = clearing ? 1 - st.clearTimer / st.clearTotal : 0;
      const FLASH_END = 0.42;                 // flash, then collapse
      const collapse = clearing && p > FLASH_END
        ? easeOutCubic((p - FLASH_END) / (1 - FLASH_END))
        : 0;

      for (let my = HIDDEN_ROWS; my < K().ROWS; my++) {
        const isClearing = clearing && st.clearingRows.includes(my);
        let sy = (my - HIDDEN_ROWS) * cell;

        if (clearing && !isClearing) {
          // How many cleared rows sit below this one?
          let below = 0;
          for (const r of st.clearingRows) if (r > my) below++;
          sy += below * cell * collapse;
        }

        for (let mx = 0; mx < COLS; mx++) {
          const t = st.matrix[my][mx];
          if (!t) continue;

          if (isClearing) {
            ctx.save();
            if (p < FLASH_END) {
              // Bloom to white, then the row squashes vertically as it goes.
              drawCell(ctx, t, mx * cell, sy, 'active');
              ctx.globalAlpha = Math.min(1, (p / FLASH_END) * 1.1);
              ctx.fillStyle = '#fff';
              roundRect(ctx, mx * cell + 2, sy + 2, cell - 4, cell - 4, cell * 0.16);
              ctx.fill();
            } else {
              const k = (p - FLASH_END) / (1 - FLASH_END);
              const squash = 1 - easeOutCubic(k);
              const ch = cell * squash;
              ctx.globalAlpha = squash;
              ctx.fillStyle = '#fff';
              ctx.fillRect(mx * cell + 1, sy + (cell - ch) / 2, cell - 2, ch);
            }
            ctx.restore();
          } else {
            drawCell(ctx, t, mx * cell, sy, 'stack');
          }
        }
      }

      // --- Active piece: sub-cell interpolation ------------------------------
      const act = st.active;
      const view = game.view;
      // Fractional row offset so the piece glides between cells rather than
      // stepping. Render-only: the simulation stays integer-celled.
      const drop = view ? view.dropProgress() : 0;
      const grounded = view ? view.isGrounded() : false;

      // Speed-reactive vibration: the faster it falls, the more the piece
      // trembles. Amplitude is capped well under a pixel-per-frame so it
      // reads as energy, not as jitter.
      let vibX = 0, vibY = 0;
      if (act && !grounded && view) {
        const speed = view.fallSpeed();               // rows per frame
        const intensity = Math.min(speed / 0.34, 1);  // soft drop ≈ full
        if (intensity > 0.06 && !T.Fx.reduced) {
          const amp = intensity * cell * 0.035;
          const t = performance.now() / 1000;
          vibX = Math.sin(t * 62) * amp;
          vibY = Math.sin(t * 83 + 1.7) * amp * 0.6;
        }
      }

      // Ghost piece (outline, never solid) — sits on the true landing row.
      if (act && showGhost && st.phase === 'falling') {
        const gy = game.ghostY();
        if (gy !== null && gy !== act.y) {
          const cells = game.cellsOf(act.type, act.rot);
          const color = theme.pieces[act.type];
          ctx.save();
          ctx.strokeStyle = css()(color, 10, 0.5);
          ctx.fillStyle = css()(color, 0, 0.07);
          ctx.lineWidth = Math.max(1.5, cell * 0.055);
          ctx.setLineDash([cell * 0.28, cell * 0.16]);
          ctx.lineDashOffset = -performance.now() / 90;   // slow crawl
          for (const [cx, cy] of cells) {
            const sx = (act.x + cx) * cell;
            const sy = (gy + cy - HIDDEN_ROWS) * cell;
            if (sy + cell <= 0) continue;
            const inset = cell * 0.1;
            roundRect(ctx, sx + inset, sy + inset, cell - inset * 2, cell - inset * 2, cell * 0.16);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // Active piece, drawn at its interpolated position.
      if (act && st.phase === 'falling') {
        const cells = game.cellsOf(act.type, act.rot);
        // A grounded piece eases down a hair as the lock delay runs out —
        // it reads as the piece settling under its own weight.
        const settle = grounded && view ? view.lockProgress() * cell * 0.06 : 0;
        const offsetY = (grounded ? settle : drop * cell) + vibY;
        for (const [cx, cy] of cells) {
          const sy = (act.y + cy - HIDDEN_ROWS) * cell + offsetY;
          if (sy + cell <= -cell) continue;
          drawCell(ctx, act.type, (act.x + cx) * cell + vibX, sy, 'active');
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
