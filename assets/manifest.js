/* ============================================================================
 * ASSET MANIFEST — drop your art & audio here, no code changes needed.
 * ============================================================================
 * Everything is OPTIONAL. Anything missing (or failing to load) silently
 * falls back to the built-in procedural graphics/sound, so you can add assets
 * one at a time and refresh the browser to see them.
 *
 * Put files anywhere under assets/ and reference them below with relative
 * paths, e.g. 'assets/skins/crystal/I.png'.
 *
 *   skins   — per-piece block images (square PNGs work best, e.g. 128×128).
 *             A skin named after a theme id ('neon', 'sunset', 'aurora')
 *             is used automatically when that theme is active; a skin named
 *             'default' applies to every theme.
 *   audio   — sound effect overrides, keyed by SFX name. Valid names:
 *             move, rotate, softdrop, harddrop, lock, hold, clear1, clear2,
 *             clear3, tetris, tspin, perfect, combo, b2b, levelup, gameover,
 *             countdown, go, click, garbage
 *   music   — a background music file (looped). Replaces the procedural
 *             chiptune entirely.
 *   images  — free-form images for future features (backgrounds, logos…).
 *
 * Example (uncomment and adjust paths):
 *
 * globalThis.TETRIS_ASSETS = {
 *   skins: {
 *     default: {
 *       I: 'assets/skins/crystal/I.png',
 *       J: 'assets/skins/crystal/J.png',
 *       L: 'assets/skins/crystal/L.png',
 *       O: 'assets/skins/crystal/O.png',
 *       S: 'assets/skins/crystal/S.png',
 *       T: 'assets/skins/crystal/T.png',
 *       Z: 'assets/skins/crystal/Z.png',
 *       G: 'assets/skins/crystal/garbage.png',
 *     },
 *   },
 *   audio: {
 *     harddrop: 'assets/sfx/thud.wav',
 *     tetris: 'assets/sfx/tetris.ogg',
 *   },
 *   music: 'assets/music/theme.mp3',
 *   images: {},
 * };
 * ========================================================================== */

globalThis.TETRIS_ASSETS = {
  skins: {},
  audio: {},
  music: null,
  images: {},
};
