<h1 align="center">Tetro</h1>

<p align="center">
  <em>Modern browser Tetris with neon visuals, procedural sound and a multiplayer battle mode.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/javascript-es2022-f7df1e?style=flat-square&labelColor=0a0a0a">
  <img src="https://img.shields.io/badge/runtime-node.js-3c873a?style=flat-square&labelColor=0a0a0a&logo=node.js&logoColor=white">
  <img src="https://img.shields.io/badge/rendering-canvas%202d-8a8a8a?style=flat-square&labelColor=0a0a0a">
  <img src="https://img.shields.io/badge/mode-single%20%2B%20multiplayer-c89b6a?style=flat-square&labelColor=0a0a0a">
</p>

---

A browser Tetris built for juice: modern guideline rules, neon-glow visuals,
particle effects, and procedural sound — plus **Battle mode**, a
last-man-standing multiplayer format where clearing lines earns currency you
spend in a live sabotage shop.

## Play it

**The easy way — one click.** Run this once to add *Tetro Battle* to your
application menu and Desktop:

```bash
./launch.sh --install
```

After that, click the icon. It installs the server dependency on first run,
starts the server, and opens the game in your browser. Ctrl+C in the terminal
window stops it (or `./launch.sh --stop`).

You can also just run `./launch.sh` directly, or `PORT=9000 ./launch.sh` to use
a different port.

**Manually**, if you prefer:

```bash
cd server && npm install     # one dependency: ws
node index.js                # → http://localhost:8090
```

For **battle**, open that URL in two windows, click **Battle Online**, name
yourself, and both players hit **Ready Up**.

**Solo** needs no server at all — open [index.html](index.html) straight from
the file system (the client is dependency-free and runs from `file://`).

### Controls

| Key | Action |
|---|---|
| ← → | Move (hold to auto-repeat) |
| ↓ | Soft drop |
| Space | Hard drop |
| Z / X / ↑ | Rotate CCW / CW / CW |
| A | Rotate 180° |
| C / Shift | Hold |
| P / Esc | Pause (solo only — battles never pause) |
| M | Mute |
| R | Restart (solo only) |
| **1**–**6** | Buy shop ability (battle) |
| **Tab** | Cycle attack target (battle) |
| **V** | Second hold slot, once Grid Expansion is bought |

## Home hub

The game opens on a hub laid out from [assets/sketch.png](assets/sketch.png):
the logo drifting gently left-to-right, and five entry points — **Appearance**,
**Shop**, a large central **Play**, **Inventory** and **Global Stats** — with
coins and settings in the corner. Play leads to the mode selector.

The chrome is **PC-98**: flat dark panels, crisp 1px borders, hard 2px offset
shadows instead of soft blur, inverted title strips, and a tight navy / cyan /
amber palette. It replaced an earlier chunky-bevel treatment that read as noisy
by comparison — the point of this skin is restraint.

The full visual law — palette, type rules, the one panel recipe, motion limits
and a pre-ship checklist — is in
[docs/PC98_STYLE_GUIDE.md](docs/PC98_STYLE_GUIDE.md).

## Progression: loadout, shop and coins

Between loading and mode-select you land on your **Loadout** — the abilities
you'll take into battle. You own three to start and can equip up to four of
six; only equipped abilities go on sale in the in-match shop, so the kit you
bring is a real decision.

The **Shop** spends coins earned by playing (lines cleared, plus a bonus for
winning a bot match) on the rest: the remaining abilities, alternate themes,
and block skins. Anything you haven't bought stays locked — themes and skins
only appear in Settings once owned.

Progress lives in `localStorage` under `tetris.profile.v1`. Losing it costs
progress, not a save file: a missing or corrupt record just resets to the
starter kit.

**Branding is an asset.** The logo is `assets/logo.svg` and is swappable like
everything else — point `images['brand.logo']` at your own file in
[assets/manifest.js](assets/manifest.js) and it replaces the logo on the
loading screen and both hub screens, no code change.

## Bot Battle (vs computer — no server needed)

Pick **Bot Battle** in the mode selector to play the full battle format against
a local AI. Same economy, same six abilities, same last-standing win condition
— but refereed entirely in your browser, so it needs no server and no second
player. Good for practice and for testing changes.

The bot is a real opponent, not a script: it plays with the same placement AI
the menu previews use, earns credits from its own line clears, and spends them
on the same shop you do — healing itself when its stack gets dangerous and
attacking you when it's flush. You watch its board live in the opponent rail,
and you can attack it back.

| Difficulty | Bot | Blunder rate | Hands | Aggression |
|---|---|---|---|---|
| Easy | Bit | 38% | slow | low |
| Normal | Byte | 20% | medium | medium |
| Hard | Nibble | 8% | fast | high |
| Insane | K.O. | 0% (optimal) | fastest | relentless |

Difficulty is picked on the mode card and remembered. Note the bot is refereed
*client-side*, so it is not cheat-proof — that's fine for practice; online
battles still go through the authoritative server.

## Battle mode

Last player standing. **Passive garbage is removed entirely** — clearing lines
never automatically attacks anyone. Every interaction goes through the economy,
so each clear is a decision: bank it, or spend it to survive the shared speed
ramp that accelerates for everyone as the match runs.

**Earning** (`C_base` defaults to 100):

| Clear | Payout |
|---|---|
| 1 line | `1 × C_base` |
| 2 lines | `2 × C_base` |
| 3 lines | `3 × C_base` |
| **4 lines (Tetris)** | **`20 × C_base`** — a 5× bonus, the reason to risk stacking |

**Spending** (hotkeys `1`–`6`, no menus, mid-drop):

| # | Ability | Cost | Effect |
|---|---|---|---|
| 1 | Line Excavator | `3×` | Destroys your bottom row (earns nothing — no currency printing) |
| 2 | Gravity Dampener | `8×` | −30% fall speed for 10s |
| 3 | Grid Expansion | `20×` | Permanent second hold slot |
| 4 | Queue Blind | `3×` | Blacks out a target's next queue for 5s |
| 5 | Input Inversion | `8×` | Swaps a target's left/right for 3s |
| 6 | Garbage Nuke | `20×` | 4 garbage lines with one random hole into a target |

One Tetris buys exactly one high-tier attack. The classic combo — Input
Inversion into Garbage Nuke — costs `28 × C_base`.

Design rationale, balance risks and open questions:
[docs/GAME_DESIGN.md](docs/GAME_DESIGN.md). System architecture:
[docs/MULTIPLAYER_ARCHITECTURE.md](docs/MULTIPLAYER_ARCHITECTURE.md).

### Rules implemented

SRS rotation with wall kicks (T-spin triple kicks included) · 7-bag randomizer ·
hold + 5-piece preview · ghost piece · guideline gravity curve · 500 ms lock
delay with 15 move-resets · T-spins (3-corner rule, minis) · back-to-back ·
combos · perfect clears · guideline scoring · levels every 10 lines · high
scores in localStorage.

## Project layout

```
launch.sh             one-click launcher (--install adds a menu/Desktop entry)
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
    screens.js        menu / pause / game over / settings / lobby / standings
    shop.js           live shop panel: hotkeys, wallet, cooldowns
    opponents.js      opponent mini-boards + target selection
  net/
    protocol.js       wire protocol (message types, actions, timing bounds)
    client.js         WebSocket client with batching + reconnect
    session.js        battle session: prediction, effects, purchases
    adapter.js        transport seam (LocalAdapter for solo)
server/               authoritative game server (Node, depends only on ws)
  index.js            static hosting + WebSocket gateway
  room.js             one match: authoritative sims, eliminations, broadcasts
  economy.js          wallets + payout math (the money is only minted here)
  payload.js          purchase validation + sabotage execution
  catalog.js          server-owned prices and cooldowns
docs/
  GAME_DESIGN.md              rules, economy, balance risks
  MULTIPLAYER_ARCHITECTURE.md topology, protocols, module contracts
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

## How the multiplayer works

**Authoritative replay.** The server runs the *same* deterministic core the
browser runs, once per player. Clients stream frame-stamped actions; the server
replays them on its own simulation. Because the core is deterministic (same
seed + same actions ⇒ same board), the server's board *is* the client's board,
so prediction feels instant while the server stays the only authority.

What that buys, concretely:

1. **No outcome trust.** There is no "I cleared 4 lines" message in the
   protocol. Clears, top-outs and payouts are computed by the server's own
   simulation, so score and currency fraud aren't validated against — they're
   unrepresentable.
2. **No timing exploits.** Client frames are capped against the wall clock, so
   you can't run fast; starved simulations are force-advanced, so you can't
   stall to dodge the speed ramp.
3. **Frame-aligned sabotage.** Effects carry an absolute activation frame ~500ms
   out, so the server and the victim's predicting client apply them on the same
   tick. That delay doubles as the "INCOMING" warning window.
4. **Input Inversion lives in the simulation**, not the DOM — inverting keys at
   the browser layer would desync the victim's own prediction.
5. **Server-owned randomness.** Piece seeds and garbage hole columns come from
   the server; clients never roll anything that touches the simulation.
6. **Atomic wallets.** Each match is a single-threaded actor, so the
   check-and-deduct in `tryDebit` has no interleaving point — a purchase burst
   can't overdraw. Purchases are nonce-idempotent, so a duplicated packet can't
   double-charge.

## Tests

```bash
node tests/run.js          # 34 assertions: SRS kicks, T-spins, scoring, determinism
node tests/battle.test.js  # 69 assertions: economy, effects, purchase validation,
                           #   payout wiring, and a real two-client match over WS
node tests/bot.test.js     # 30 assertions: bot AI, difficulty tiers, local match
                           #   refereeing, bot shop decisions, win condition
```

`tests/battle.test.js` spawns an actual server and plays a full match against
it, so the WebSocket layer, authoritative replay, and elimination flow are all
covered rather than mocked.
