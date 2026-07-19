# Design

Visual system for the Tetris game. The **default theme is "Neon Arcade"** — but every value here routes through the theme registry (`src/render/themes.js`), because themes/skins are future shop items. CSS custom properties are set from the active theme at runtime; this file documents the default.

## Scene

A dark room at night; the screen is an arcade cabinet. Black glass surface, arcade-marquee **amber** brand light, vivid piece colors that glow against the dark. Celebration effects flare gold.

## Color (OKLCH)

Strategy: **Restrained chrome, committed playfield.** UI chrome is near-black neutrals + one amber accent; the saturated color budget is spent inside the well (pieces, FX).

| Token         | Value                     | Use |
|---------------|---------------------------|-----|
| `--bg`        | `oklch(0.09 0 0)`         | Page background (pure near-black, chroma 0) |
| `--surface`   | `oklch(0.15 0.012 75)`    | HUD panels, overlays |
| `--surface-2` | `oklch(0.20 0.015 75)`    | Raised elements, hover |
| `--ink`       | `oklch(0.94 0.01 75)`     | Primary text (≥7:1 on bg) |
| `--muted`     | `oklch(0.68 0.02 75)`     | Secondary text (≥4.5:1 on surface) |
| `--primary`   | `oklch(0.82 0.16 75)`     | Brand amber: focus, active, score, CTA, celebration |
| `--accent`    | `oklch(0.62 0.19 330)`    | Second brand color (magenta): B2B badge, danger-adjacent flair |
| `--danger`    | `oklch(0.62 0.19 25)`     | Game over, destructive |

Piece colors (theme-owned, gameplay-functional — must stay mutually distinct):
I cyan `oklch(0.82 0.13 210)` · O gold `oklch(0.85 0.15 90)` · T purple `oklch(0.65 0.19 305)` · S green `oklch(0.78 0.17 150)` · Z red `oklch(0.63 0.19 25)` · J blue `oklch(0.55 0.16 262)` · L orange `oklch(0.74 0.16 55)`.

Text on amber fills: dark ink `oklch(0.17 0.02 75)` (pale fill exception). Text on magenta/red fills: white.

## Typography

- **Display / numerals**: Orbitron (Google Fonts, `display=swap`), tabular feel for score; fallback `ui-monospace, monospace`.
- **UI / body**: system-ui stack. One sans for all labels/body; Orbitron reserved for title, score digits, and banners.
- Fixed rem scale, ratio ≈1.2. No fluid clamp headings in HUD.

## Layout

- Center: the well (10×20 canvas stack). Left aside: HOLD + session stats. Right aside: NEXT (5) + score panel.
- Board cell size computed from viewport height; asides collapse to compact strips under 720px width.
- Semantic z-scale: `--z-board`, `--z-fx`, `--z-hud`, `--z-overlay`, `--z-toast`.

## Motion

- Easing: `cubic-bezier(0.16, 1, 0.3, 1)` (ease-out-expo family). UI transitions 150–250ms.
- **Juice ladder** (intensity must scale with achievement): move/rotate = sound only → lock = 90ms pulse → single/double = row flash + particles → triple = + more particles → Tetris/T-spin = + screen shake, banner, gold burst → perfect clear = full-screen flare.
- Hard drop: motion trail + impact dust + 2-frame 3px shake.
- Background: slow parallax starfield + nebula whose hue advances with level; level-up = brief bloom.
- `prefers-reduced-motion` and the in-game "reduce effects" setting: no shake/particles/trails; flashes become ≤200ms opacity fades; banners fade instead of pop.

## Components

- Buttons: flat dark surface, 1px amber border on focus/hover with soft outer glow; pressed = translateY(1px). Full state set (default/hover/focus-visible/active/disabled).
- Overlays (menu/pause/game over/settings): full-well scrim `oklch(0.09 0 0 / 0.82)`, panel on `--surface`, no glassmorphism.
- Badges (B2B, combo): small filled pills, Orbitron digits.

## Block styles (skin registry, `src/render/blockstyles.js`)

- `glass` (default): rounded cell, inner vertical gradient, top specular line, colored outer glow.
- `flat`: matte fill + darker edge, no glow.
- `pixel`: hard bevel highlight/shadow, no rounding — retro.
- `sprite` (asset-driven): drawn from user-provided skin images when present in `assets/manifest.js`; falls back to `glass`.

Ghost piece: 2px outline of piece color at 55% alpha + 8% fill — never a solid block.
