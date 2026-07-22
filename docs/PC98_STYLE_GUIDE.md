# PC-98 Style Guide — Tetro

The visual law for this game's UI. Every screen should look like it belongs on
an NEC PC-9801 running a late-80s/early-90s Japanese game.

This is a **working** guide, not a mood board: every rule below names the token
or selector that implements it, so you can check a screen against it.

---

## 1. What we're imitating

The PC-9801 was Japan's dominant home computer through the late 80s and 90s.
Its games — *Policenauts*, *Snatcher*, *YU-NO*, the Touhou PC-98 titles —
share a look that came from hardware limits, not decoration:

- **640×400, 16 colours from a 4096 palette.** Flat fills, no gradients worth
  the name, dithering where a blend was needed.
- **Text-forward interfaces.** Bitmap type in boxed panels, often a solid
  inverted strip for the panel's title.
- **Hard edges.** 1px frames. Where depth was implied, it was a hard offset
  block of black, never a soft blur.
- **High contrast on deep blue/black**, with saturated cyan and magenta doing
  the accent work.

The single most important inherited trait is **restraint**. PC-98 UI is quiet
and dense. If a screen here feels busy, it is wrong — that's the specific
failure this guide exists to prevent.

---

## 2. Where it lives in the code

| Concern | File |
|---|---|
| Palette (per theme) | `src/render/themes.js` → the `retro` theme's `ui` block |
| The PC-98 skin | `css/pixel.css` (scoped to `body[data-chrome="pixel"]`) |
| Layout/structure | `css/main.css` |
| Battle-only surfaces | `css/battle.css` |

The skin is switched by data attribute, not by class soup. A theme declares
`chrome: 'pixel'` and `src/render/themes.js` sets `document.body.dataset.chrome`.
Themes with `chrome: 'glass'` (Neon, Sunset, Aurora) keep the modern chrome in
`main.css` untouched — **never** write a PC-98 rule outside the
`body[data-chrome="pixel"]` scope.

---

## 3. Colour

Palette lives on the theme, so the skin works for any future PC-98 palette.

| Token | Value | Role |
|---|---|---|
| `--bg` | `oklch(0.16 0.05 265)` | Deep night blue. The screen. |
| `--surface` | `oklch(0.28 0.07 262)` | Panel fill |
| `--surface-2` | `oklch(0.36 0.07 262)` | Raised fill, inputs, button faces |
| `--ink` | `oklch(0.97 0.02 90)` | Warm off-white text |
| `--muted` | `oklch(0.80 0.09 90)` | Faded gold, secondary text |
| `--primary` | `oklch(0.86 0.16 92)` | Arcade amber — the confirm/primary colour |
| `--accent` | `oklch(0.72 0.16 200)` | Cyan — headings, active state, focus |
| `--danger` | `oklch(0.62 0.2 25)` | Red — elimination, incoming attacks |

Derived, in `css/pixel.css`:

```css
--pc-line:    color-mix(in oklab, var(--ink) 22%, transparent);  /* 1px frames  */
--pc-line-hi: var(--accent);                                      /* live frames */
--pc-fill:    color-mix(in oklab, var(--surface) 92%, transparent);
--pc-fill-2:  color-mix(in oklab, var(--surface-2) 92%, transparent);
--pc-drop:    2px 2px 0 rgba(0, 0, 0, 0.55);                      /* hard shadow */
```

**Rules**
- Two accents, no more: **amber** = yours/confirm, **cyan** = system/active.
  Magenta is allowed as a *third* only for opponent/attack states.
- Never introduce a colour outside the theme tokens. If you need one, add it
  to the theme.
- Gameplay piece colours are exempt — they are functional, not decorative.

---

## 4. Type

Three faces, strictly divided by job:

| Face | Used for | Never used for |
|---|---|---|
| **Press Start 2P** (`--font-pixel`) | Labels, numbers, headings, buttons — anything short | Sentences |
| **Outfit** (`--font-ui`) | Blurbs, descriptions, prose, form text | Headings |
| **Orbitron** (`--font-display`) | Glass chrome only | Anything in PC-98 chrome |

Press Start 2P is wide and has no lowercase rhythm, so it is **only** for short
uppercase strings. The moment a string becomes a sentence, it's Outfit. This is
the rule most likely to be broken; check it first.

**Size scale** (it runs large — these are the real values in `pixel.css`):

| Role | Size |
|---|---|
| Micro label (`.best`, `.subtitle`, badges) | `0.44–0.5rem` |
| Standard label (`.stats dt`, `.tile-label`) | `0.5–0.56rem` |
| Body label / button | `0.62rem` |
| Panel heading (`h2`) | `0.56rem`, coloured `--accent` |
| Screen title (`.hub-title`) | `0.9rem` |
| Score / wallet | `0.76–1rem` |

`letter-spacing: 0` on pixel type — the font already has its own spacing.
`line-height` 1.4–1.7; bitmap faces need the air.

---

## 5. Surfaces

**The one panel recipe.** Every panel, card, tile, row and input uses it:

```css
border-radius: 0;
background: var(--pc-fill);
border: 1px solid var(--pc-line);
box-shadow: var(--pc-drop);      /* 2px 2px 0 hard black */
backdrop-filter: none;
```

Live/important surfaces (the well, the mode preview) swap the border to
`--pc-line-hi` (cyan) and may take a `3px 3px 0` shadow. That is the **only**
permitted escalation.

**Title strips.** Section headings are inverted blocks, not text:

```css
background: var(--accent);
color: oklch(0.14 0.03 265);
padding: 6px 8px;
```

**Banned on this skin**
- `border-radius` above 0
- Soft/blurred `box-shadow`
- `backdrop-filter`
- Glows (`0 0 Npx`) — except sparingly on in-game FX, never on chrome
- Multi-stop gradients on chrome. A flat fill or nothing.
- Inset bevels of 3px+ (the previous chrome; it reads as noise here)

### 5.1 Dithering

The hardware faked shading by dithering, so that — not a gradient, not noise —
is how this skin gets texture. A 2px checkerboard laid *over* the flat fill:

```css
--pc-dither: repeating-conic-gradient(
  rgba(255,255,255,0.03) 0% 25%, transparent 0% 50%) 0 0 / 4px 4px;
```

Applied via `background-image` to panels, cards, tiles and rows. Keep it at or
below 3% — it should register as surface, never as pattern.

### 5.2 Scanlines

A fixed 1-in-3px horizontal scanline overlay sits above everything at 45%
opacity (`body[data-chrome="pixel"]::before`). It is the CRT these games ran
on. Non-interactive, and it must never make text harder to read.

### 5.3 Window chrome

Content that is "a program" — the loadout, shop and records screens — is framed
as a titled window:

```html
<div class="hub-window">
  <div class="win-bar"><span>SHOP.EXE</span>
    <span class="win-marks"><i></i><i></i></span></div>
  <div class="hub-body">…</div>
</div>
```

The title bar is a solid `--accent` strip with dark text and two small corner
blocks. Filenames (`LOADOUT.SYS`, `SHOP.EXE`, `RECORDS.DAT`) are the period
touch — use them, they cost nothing and sell the era.

**One dominant cyan element per screen.** The window bar is it. Section
headings inside must hug their text (`display: inline-block`), not run
full-bleed, or the screen degenerates into stacked bars.

### 5.4 Selection caret

Japanese menu UIs mark the focused row with a caret, not just a colour shift:

```css
content: '▶';  /* left of the row, --accent, revealed on hover/focus/active */
```

Rows reserve `padding-left: 26px` for it. This doubles as an accessibility win:
selection is signalled by shape as well as colour.

---

## 6. Controls

Buttons are flat and **invert** on hover — the classic PC-98 selection idiom:

```css
/* rest */   background: var(--pc-fill-2); border: 1px solid var(--pc-line); color: var(--ink);
/* hover */  background: var(--accent);    border-color: var(--accent);      color: <dark>;
/* active */ transform: translate(2px, 2px); box-shadow: none;   /* it "presses in" */
```

Primary buttons rest in `--primary` (amber) with `--primary-ink` text.

- Press = the element moving onto its own shadow. Never a scale.
- Focus = `outline: 2px solid var(--ink); outline-offset: 2px`. Always visible;
  keyboard play is a first-class path.
- Disabled = reduced opacity + `not-allowed`. Never a new colour.

---

## 7. Layout

- **Align to a grid.** Whole pixels, square corners, consistent gutters from
  the `--sp-*` scale. Nothing sits at a half pixel.
- **Dense, but breathing.** PC-98 packs information; it does not sprawl. Prefer
  a tight cluster with generous margin around it over evenly-spread content.
- **Symmetry is fine here.** Unlike modern marketing layout, the centred,
  mirrored arrangement (see the home hub) is period-correct.
- Wide content scrolls inside its own container; the page never scrolls
  sideways.

---

## 8. Motion

The hardware could not animate much, so neither do we.

**Allowed**
- Instant/linear state changes (`0.12s linear`) on hover and selection
- Discrete steps: the press offset, a blink, a hard flash
- Slow ambient drift (the hub logo, background parallax)
- Everything in-game: particles, shake, line-clear collapse — the *playfield*
  is not bound by chrome rules

**Not allowed**
- Easing curves with overshoot/spring on chrome
- Fades longer than ~250ms between UI states
- Anything that scales a panel

Every animation needs a `prefers-reduced-motion` path. The hub logo drift,
loading-screen tetromino rain and film grain all already respect it.

---

## 9. Icons

- Draw them on a **16×16 grid**, in whole units, as inline SVG `<rect>`/`<path>`
  with `fill: currentColor` so they inherit state colour.
- Solid shapes, no strokes thinner than 1 unit, no rounded joins.
- No emoji in chrome, no icon fonts, no third-party icon sets — they will not
  match the grid.

See the home tiles in `index.html` for the reference implementations
(appearance, shop, inventory, stats).

---

## 10. Japanese character

The world art is explicitly Japanese-retro (see
[ASSET_PROMPTS.md](ASSET_PROMPTS.md)): Tokyo skylines, neon kanji signage,
paper lanterns, Mount Fuji.

Keep that in the **art**, not the **chrome**. UI labels stay in English and
legible; the atmosphere comes from the backdrop, the palette and the type.
Decorative kanji in the interface would be costume, not design — and unreadable
to most players.

---

## 11. Review checklist

Before shipping a screen, check it against this:

- [ ] Every corner square; no `border-radius`
- [ ] Every shadow hard and offset; no blur on chrome
- [ ] Pixel font on short labels only; prose in Outfit
- [ ] Headings coloured `--accent`, or inverted title strips
- [ ] Buttons invert on hover; press moves onto the shadow
- [ ] Focus outline visible on every control
- [ ] No colour outside the theme tokens
- [ ] Reduced-motion path exists for every animation
- [ ] Rule scoped to `body[data-chrome="pixel"]` — glass themes unaffected
- [ ] Dither present on panels, scanlines over the page
- [ ] Exactly one dominant cyan element (the window bar)
- [ ] It looks *quieter* than what it replaced

That last one is the real test. This skin succeeds by subtraction.
