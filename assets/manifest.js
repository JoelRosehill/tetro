/* ============================================================================
 * ASSET MANIFEST — drop your pixel art & audio here. No code changes needed.
 * ============================================================================
 * Everything is OPTIONAL. Anything missing (or that fails to load) falls back
 * to the built-in procedural graphics/sound, so you can add assets one at a
 * time and just refresh the browser to see them.
 *
 * Paths are relative to index.html, e.g. 'assets/skins/gb/I.png'.
 *
 * ─────────────────────────────────────────────────────────────────────────
 *  SLOTS
 * ─────────────────────────────────────────────────────────────────────────
 *
 *  images   Free-form images by id. Two ids are special and wired up already:
 *             'bg.retro'  → full-screen background for the Retro theme
 *                           (replaces the procedural pixel city).
 *             'bg.city'   → background used by ANY city-kind theme as a
 *                           fallback if the theme-specific one is absent.
 *             'game.solo' / 'game.battle' → card image in the game-select
 *                           carousel (e.g. 'assets/bg/solo-card.png'). Falls
 *                           back to a gradient + icon if absent.
 *           Recommended background size: 480×270 or 640×360 (16:9). It's
 *           drawn cover-fit with nearest-neighbour scaling, so small pixel
 *           art stays crisp. You can also add your own ids and read them
 *           later with T.Assets.image('your.id').
 *
 *  skins    Per-piece block images, grouped by skin name. A skin named after
 *           a theme id ('retro', 'neon', …) is used automatically when that
 *           theme is active; a skin named 'default' applies to every theme.
 *           Keys are the seven piece letters plus 'G' (garbage):
 *             I O T S Z J L G
 *           Use SQUARE images (one per cell). 16×16 or 32×32 pixel tiles are
 *           ideal — they're drawn at the current cell size with nearest-
 *           neighbour scaling. A block sprite should fill its whole tile
 *           (the engine doesn't add borders around skin images).
 *
 *  audio    Sound-effect overrides by name. Any you omit use the built-in
 *           synth. Valid names:
 *             move rotate softdrop harddrop lock hold garbage
 *             clear1 clear2 clear3 tetris tspin perfect combo b2b
 *             levelup gameover countdown go click
 *             purchase deny incoming attackSent ko victory   (battle mode)
 *           Formats: .wav / .ogg / .mp3.
 *
 *  music    One looping background track. Replaces the procedural chiptune.
 *
 * ─────────────────────────────────────────────────────────────────────────
 *  EXAMPLE — a Game-Boy-style pixel skin + city backdrop (uncomment, adjust)
 * ─────────────────────────────────────────────────────────────────────────
 *
 * globalThis.TETRIS_ASSETS = {
 *   images: {
 *     'bg.retro': 'assets/bg/city-night.png',   // 480×270 pixel skyline
 *   },
 *   skins: {
 *     retro: {                                   // used when Retro theme is on
 *       I: 'assets/skins/retro/I.png',           // 16×16 or 32×32 each
 *       O: 'assets/skins/retro/O.png',
 *       T: 'assets/skins/retro/T.png',
 *       S: 'assets/skins/retro/S.png',
 *       Z: 'assets/skins/retro/Z.png',
 *       J: 'assets/skins/retro/J.png',
 *       L: 'assets/skins/retro/L.png',
 *       G: 'assets/skins/retro/garbage.png',
 *     },
 *   },
 *   audio: {
 *     harddrop: 'assets/sfx/drop.wav',
 *     clear1: 'assets/sfx/line.wav',
 *     tetris: 'assets/sfx/tetris.wav',
 *   },
 *   music: 'assets/music/theme.mp3',
 * };
 * ========================================================================== */

globalThis.TETRIS_ASSETS = {
  images: {
    // Brand logo (loading screen + menus). Swap this file to rebrand.
    'brand.logo': 'assets/ui/logo.png',
    // Home-screen button art. Each image already carries its own frame, so the
    // tile drops its border when one is present. Missing ones fall back to the
    // built-in SVG glyphs.
    'ui.appearance': 'assets/ui/appearance.png',
    'ui.shop': 'assets/ui/shop.png',
    'ui.inventory': 'assets/ui/inventory.png',
    'ui.stats': 'assets/ui/stats.png',
    'ui.play': 'assets/ui/play.png',
    // Full-screen background for the Retro theme (replaces procedural skyline).
    'bg.retro': 'assets/bg/chatgpt-bg.png',
    // Drifting cloud sprite for the Retro theme's night sky (transparent PNG).
    'sprite.cloud': 'assets/bg/cloud.png',
    // Skyscraper pieces: a floor module (tiled vertically to varied heights)
    // and a roof cap placed on top of each building. When both are present the
    // Retro city builds its skyline from these instead of the procedural one.
    'sprite.floor': 'assets/bg/skyscraper-floor.png',
    'sprite.roof': 'assets/bg/skyscraper-roof.png',
    // Full-moon sprite for the Retro sky (replaces the procedural moon).
    'sprite.moon': 'assets/bg/moon.png',
  },
  skins: {},
  audio: {},
  music: null,
};
