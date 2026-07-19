# TETRIS — Neon Arcade

A browser Tetris built for juice: modern guideline rules, neon-glow visuals,
particle effects, procedural sound, and an architecture deliberately shaped for
the features coming next (multiplayer battles, a cosmetics shop, abilities).

## Play it

No build step, no dependencies. Either:

- **Just open [index.html](index.html) in a browser** (double-click works — the
  game uses classic scripts specifically so `file://` is fine), or
- serve the folder for a nicer URL: `python3 -m http.server` then visit
  `http://localhost:8000` (or use the VS Code *Live Server* extension).

### Controls

| Key | Action |
|---|---|
| ← → | Move (hold to auto-repeat) |
| ↓ | Soft drop |
| Space | Hard drop |
| Z / X / ↑ | Rotate CCW / CW / CW |
| A | Rotate 180° |
| C / Shift | Hold |
| P / Esc | Pause |
| M | Mute |
| R | Restart |

### Rules implemented

SRS rotation with wall kicks (T-spin triple kicks included) · 7-bag randomizer ·
hold + 5-piece preview · ghost piece · guideline gravity curve · 500 ms lock
delay with 15 move-resets · T-spins (3-corner rule, minis) · back-to-back ·
combos · perfect clears · guideline scoring · levels every 10 lines · high
scores in localStorage.

## Project layout

```
index.html            page + script load order
css/main.css          UI chrome (theme colors arrive via CSS custom properties)
assets/manifest.js    ← drop your art & audio here (see below)
src/
  core/               deterministic simulation — NO rendering, NO DOM
    constants.js      board, pieces, SRS kicks, timings, scoring tables
    rng.js            seeded PRNG + 7-bag (same seed => same game)
    board.js          matrix ops (collide, merge, clear, garbage)
    game.js           the sim: gravity, lock delay, T-spins, scoring, events
    events.js         tiny emitter — the core only talks through events
  engine/
    loop.js           fixed 60 Hz timestep (determinism on any refresh rate)
    input.js          keyboard with DAS/ARR, frame-accurate action stream
    assets.js         asset registry with procedural fallbacks
    audio.js          WebAudio SFX synth + generative Korobeiniki chiptune
  render/
    themes.js         THEME REGISTRY (future shop items register here)
    blockstyles.js    BLOCK SKIN REGISTRY (glass / matte / pixel / sprite)
    renderer.js       canvas layers: background, board, fx + mini-board API
    fx.js             particles, screen shake, flashes, drop trails
  ui/
    hud.js            score/level/stats panels, banners, toasts
    screens.js        menu / pause / game over / settings / countdown
  net/
    protocol.js       multiplayer message contract (design doc, v1)
    adapter.js        NetAdapter interface + LocalAdapter (no-op today)
```

## Adding your own assets

Open [assets/manifest.js](assets/manifest.js) — it documents every slot
(block-skin images per piece, per-SFX audio overrides, background music).
Everything is optional; missing entries fall back to the built-in procedural
graphics and synth. Drop files under `assets/`, reference them in the
manifest, refresh.

## Themes & block styles (the future shop)

A theme is a data object in [src/render/themes.js](src/render/themes.js): UI
colors, seven piece colors, background parameters, preferred block style.
`Themes.register({...})` makes a new theme appear in Settings automatically —
that registry is where purchased cosmetics would plug in. Block rendering
styles work the same way in
[src/render/blockstyles.js](src/render/blockstyles.js).

## Multiplayer readiness (why the code is shaped like this)

1. **Deterministic core** — `src/core/game.js` uses a seeded RNG and steps at a
   fixed 60 Hz; *seed + ordered (frame, action) pairs fully define a game*.
   Two clients given the same seed can mirror each other exactly.
2. **Frame-accurate input** — `src/engine/input.js` emits actions on simulation
   frames, so the local action stream can be broadcast as-is.
3. **Events, not calls** — everything the sim does is announced via events;
   a network layer subscribes exactly like the renderer does today.
4. **Garbage economy already in the sim** — `game.receiveGarbage(n)`, the
   `attack` field on every clear, and an attack table in constants.
5. **Opponent views** — `Renderer.drawMiniBoard(ctx, snapshot, cellSize)`
   renders any `game.snapshot()` at any size; the hidden `#opponents` container
   in index.html is where those boards will mount.
6. **Transport seam** — swap `T.net = new LocalAdapter()` for a
   `WebSocketAdapter` (sketched in [src/net/adapter.js](src/net/adapter.js));
   message shapes are specified in [src/net/protocol.js](src/net/protocol.js).

## Tests

Core logic runs headless: `node tests/run.js` exercises the bag randomizer,
SRS kicks, line clears, T-spin detection, scoring, and determinism.
