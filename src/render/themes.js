/* Theme registry — the foundation of the future cosmetics shop.
 * A theme is pure data: UI CSS variables, piece colors, a block style, and
 * background parameters. Registering a new theme makes it appear in Settings
 * automatically; nothing else in the codebase changes.
 *
 * Piece colors are {h,s,l} tuples (not strings) so renderers can derive
 * light/dark/glow variants mathematically. UI colors are CSS strings (OKLCH). */
(function (T) {
  'use strict';

  const themes = Object.create(null);
  const order = [];

  function register(theme) {
    // chrome selects the UI skin the CSS applies (body[data-chrome]):
    // 'glass' = the modern neon panels, 'pixel' = beveled arcade panels.
    if (!theme.chrome) theme.chrome = 'glass';
    // background.kind selects the backdrop renderer: 'space' (starfield) or
    // 'city' (pixel skyline). Defaults to space for older theme defs.
    if (theme.background && !theme.background.kind) theme.background.kind = 'space';
    themes[theme.id] = theme;
    order.push(theme.id);
  }

  /* Retro Arcade — the pixel-art look (matches assets/sample-image.webp).
   * Flat pixel blocks, a night-city skyline backdrop, beveled chrome, and a
   * pixel font. This is the default. Registered first so it heads the list. */
  register({
    id: 'retro',
    name: 'Retro Arcade',
    chrome: 'pixel',
    ui: {
      '--bg': 'oklch(0.16 0.05 265)',            // deep night blue
      '--surface': 'oklch(0.28 0.07 262)',       // panel blue-grey
      '--surface-2': 'oklch(0.36 0.07 262)',
      '--ink': 'oklch(0.97 0.02 90)',            // warm off-white
      '--muted': 'oklch(0.80 0.09 90)',          // faded gold
      '--primary': 'oklch(0.86 0.16 92)',        // arcade yellow
      '--primary-ink': 'oklch(0.20 0.05 262)',
      '--accent': 'oklch(0.72 0.16 200)',        // cyan
      '--danger': 'oklch(0.62 0.2 25)',
      '--well-line': 'hsla(210, 40%, 70%, 0.08)',
    },
    pieces: {
      // Flat, saturated arcade colors — the pixel block style keeps them crisp.
      I: { h: 190, s: 90, l: 58 },
      O: { h: 48, s: 92, l: 58 },
      T: { h: 290, s: 62, l: 60 },
      S: { h: 130, s: 68, l: 50 },
      Z: { h: 356, s: 78, l: 56 },
      J: { h: 224, s: 74, l: 56 },
      L: { h: 28, s: 92, l: 54 },
      G: { h: 220, s: 10, l: 42 },
    },
    blockStyle: 'pixel',
    background: {
      kind: 'city',
      skyTop: '#1a1140', skyBottom: '#3a2a7a',   // night → dusk gradient
      moon: true, starDensity: 0.7,
    },
  });

  register({
    id: 'neon',
    name: 'Neon Arcade',
    chrome: 'glass',
    ui: {
      '--bg': 'oklch(0.11 0.008 285)',
      '--surface': 'oklch(0.16 0.014 285)',
      '--surface-2': 'oklch(0.21 0.018 285)',
      '--ink': 'oklch(0.95 0.008 285)',
      '--muted': 'oklch(0.70 0.02 285)',
      '--primary': 'oklch(0.82 0.16 75)',
      '--primary-ink': 'oklch(0.17 0.02 75)',
      '--accent': 'oklch(0.66 0.19 330)',
      '--danger': 'oklch(0.62 0.19 25)',
      '--well-line': 'hsla(45, 80%, 70%, 0.06)',
    },
    pieces: {
      I: { h: 190, s: 95, l: 60 },
      O: { h: 45, s: 95, l: 60 },
      T: { h: 285, s: 80, l: 62 },
      S: { h: 145, s: 75, l: 55 },
      Z: { h: 355, s: 85, l: 60 },
      J: { h: 220, s: 85, l: 62 },
      L: { h: 25, s: 95, l: 58 },
      G: { h: 45, s: 6, l: 38 },
    },
    blockStyle: 'glass',
    background: {
      hueBase: 265, hueStep: 14,     // nebula hue advances with level
      starDensity: 1.0, nebulaAlpha: 0.16, gridAlpha: 0.05,
    },
  });

  register({
    id: 'sunset',
    name: 'Synthwave Sunset',
    ui: {
      '--bg': 'oklch(0.10 0.02 310)',
      '--surface': 'oklch(0.16 0.03 320)',
      '--surface-2': 'oklch(0.21 0.04 320)',
      '--ink': 'oklch(0.95 0.01 340)',
      '--muted': 'oklch(0.70 0.04 330)',
      '--primary': 'oklch(0.75 0.17 25)',
      '--primary-ink': 'oklch(0.16 0.03 25)',
      '--accent': 'oklch(0.68 0.19 330)',
      '--danger': 'oklch(0.62 0.19 15)',
      '--well-line': 'hsla(320, 80%, 70%, 0.08)',
    },
    pieces: {
      I: { h: 180, s: 90, l: 62 },
      O: { h: 45, s: 100, l: 62 },
      T: { h: 300, s: 85, l: 65 },
      S: { h: 130, s: 65, l: 58 },
      Z: { h: 350, s: 95, l: 62 },
      J: { h: 235, s: 80, l: 66 },
      L: { h: 20, s: 100, l: 60 },
      G: { h: 320, s: 8, l: 38 },
    },
    blockStyle: 'glass',
    background: {
      hueBase: 320, hueStep: 10,
      starDensity: 0.6, nebulaAlpha: 0.22, gridAlpha: 0.09,
    },
  });

  register({
    id: 'aurora',
    name: 'Aurora Night',
    ui: {
      '--bg': 'oklch(0.09 0.015 220)',
      '--surface': 'oklch(0.15 0.02 200)',
      '--surface-2': 'oklch(0.20 0.025 200)',
      '--ink': 'oklch(0.94 0.01 180)',
      '--muted': 'oklch(0.68 0.03 190)',
      '--primary': 'oklch(0.80 0.14 170)',
      '--primary-ink': 'oklch(0.16 0.03 170)',
      '--accent': 'oklch(0.70 0.15 300)',
      '--danger': 'oklch(0.62 0.19 25)',
      '--well-line': 'hsla(170, 70%, 70%, 0.07)',
    },
    pieces: {
      I: { h: 175, s: 90, l: 60 },
      O: { h: 60, s: 75, l: 62 },
      T: { h: 290, s: 70, l: 66 },
      S: { h: 140, s: 80, l: 58 },
      Z: { h: 0, s: 70, l: 62 },
      J: { h: 210, s: 85, l: 62 },
      L: { h: 30, s: 80, l: 60 },
      G: { h: 200, s: 8, l: 38 },
    },
    blockStyle: 'glass',
    background: {
      hueBase: 160, hueStep: 18,
      starDensity: 1.4, nebulaAlpha: 0.18, gridAlpha: 0.04,
    },
  });

  const Themes = {
    register,                        // future shop items call this
    get: (id) => themes[id] || themes.retro,
    list: () => order.map((id) => themes[id]),

    /* Push a theme's UI colors into CSS custom properties, and flag the chrome
     * skin on <body> so the stylesheet can switch panel treatments. */
    applyCss(theme) {
      const root = document.documentElement;
      for (const k in theme.ui) root.style.setProperty(k, theme.ui[k]);
      if (document.body) document.body.dataset.chrome = theme.chrome || 'glass';
    },

    /* Color helpers shared by renderers. */
    css: (c, dl = 0, alpha = 1) =>
      alpha >= 1
        ? `hsl(${c.h}, ${c.s}%, ${Math.max(0, Math.min(100, c.l + dl))}%)`
        : `hsla(${c.h}, ${c.s}%, ${Math.max(0, Math.min(100, c.l + dl))}%, ${alpha})`,
  };

  T.Themes = Themes;
})(globalThis.Tetris = globalThis.Tetris || {});
