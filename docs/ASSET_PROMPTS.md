# Asset generation prompts (for GPT / gpt-image-1)

Copy a template, fill the `[BRACKETS]`, paste into ChatGPT (image mode) or the
`gpt-image-1` API. These are tuned to match the game's Retro Arcade look:
**Japanese** night-city palette, crisp pixel art, transparent sprites.

**Style anchor — keep this line in every prompt:** *"Japanese retro game pixel
art, Super Famicom / PC-98 era, 1990s Tokyo arcade aesthetic."* That's what
gives everything the consistent Japan feel.

## The one rule that makes it look right

Image models don't truly draw a 32×32 grid — they render ~1024px with soft
edges. So **generate large, then shrink**: after you get the PNG, downscale it
to the real tile size with **nearest-neighbour** (no smoothing). In most editors
that's Image → Resize → "Nearest neighbour". Or with the CLI tool (`sharp`):
`sharp(input).resize(32, 32, { kernel: 'nearest' })`.

Ask for transparency explicitly — `gpt-image-1` supports it (set
`background: "transparent"` in the API; in ChatGPT just say "transparent
background").

**If it keeps painting a sky/colored background anyway** (common in ChatGPT):
- Add, forcefully: *"The background must be empty and fully transparent
  (alpha). Do NOT draw any sky, gradient, or color behind the subject — only
  the subject itself on transparency."*
- If it still won't, don't fight it — generate on a **solid flat color you
  don't use elsewhere** (e.g. pure magenta `#ff00ff`) and key it out after.
  That's exactly how the game's cloud was made: it came back on navy, and the
  navy was removed with an image tool (ImageMagick flood-fill). Any editor's
  "magic wand → delete" or a background remover does the same.

---

## Template A — a single sprite / block tile (transparent)

```
Pixel art [WHAT IT IS], [SHORT DESCRIPTION].
Style: Japanese retro game pixel art, Super Famicom / PC-98 era, 1990s Tokyo
arcade aesthetic. Clean limited palette, hard-edged pixels, NO anti-aliasing,
NO blur, NO smooth gradients.
Main colors: [COLORS].
Shading: single light source from the top-left — a lighter highlight on the
top and left edges, a darker shade on the bottom and right edges (chunky
bevel), flat color in the middle.
Composition: one single object, centred, filling the frame with a few pixels
of padding. Front-on, no perspective.
Background: fully transparent (alpha) — the sprite is the only thing visible.
Do NOT include: text, letters, numbers, watermarks, borders, UI frames,
outer drop shadows, or more than one object.
```

Fill-in guide:
- `[WHAT IT IS]` — e.g. "square Tetris block", "power-up gem", "coin".
- `[SHORT DESCRIPTION]` — e.g. "a single glossy cyan cube tile".
- `[COLORS]` — name 2–4 exact colors, e.g. "cyan (#38bdf8) with a lighter cyan
  highlight and a dark teal shadow".

Generate at **1024×1024**, then downscale to **32×32** (or 16×16).

### Worked example — the flying cloud (what's in the game now)

```
Pixel art fluffy cloud, a single soft cumulus cloud.
Style: Japanese retro game pixel art, Super Famicom / PC-98 era, 1990s arcade
aesthetic. Clean limited palette, hard-edged pixels, NO anti-aliasing, NO blur.
Main colors: white top, light blue-grey mid tones, darker slate-blue underside.
Shading: light from top-left — bright white crown, shaded blue base.
Composition: one cloud, centred, filling the frame horizontally.
Background: empty and fully transparent (alpha). Do NOT draw any sky, stars,
gradient, or color behind the cloud — only the cloud on transparency.
Do NOT include: text, rain, other clouds, borders, outer shadow.
```

Generate at **1536×1024** (wide), key/trim the background, downscale to ~400px
wide. Lives in the manifest as `images: { 'sprite.cloud': 'assets/bg/cloud.png' }`
and drifts across the Retro sky automatically.

---

## Template B — the full 7-piece block set on one sheet (locks a consistent style)

```
Pixel art sprite sheet of the 7 Tetris block tiles, arranged in a single
horizontal row, evenly spaced, on a transparent background.
Each tile is one square block cell in this order and color:
1) I — cyan
2) O — yellow
3) T — purple
4) S — green
5) Z — red
6) J — blue
7) L — orange
Style: Japanese retro game pixel art, Super Famicom / PC-98 era arcade look,
identical shape and shading on every tile — only the hue changes. Hard-edged
pixels, NO anti-aliasing, NO blur.
Shading: light from the top-left — lighter top/left edge, darker bottom/right
edge, flat center (chunky bevel).
Background: fully transparent. Even spacing between tiles.
Do NOT include: text, labels, numbers, outlines around the whole sheet,
drop shadows.
```

Generate at **1536×1024**, then slice into 7 squares and downscale each to
32×32. Doing all seven in one image keeps them a matching set; a garbage block
`G` (grey) can be a quick eighth in the same style.

---

## Template C — full-screen Japanese night-city background (no transparency)

```
Pixel art Japanese city skyline at night, wide landscape.
Subject: a Tokyo-style cityscape — dark building silhouettes with rows of
small glowing windows, tall neon signs and billboards covered in Japanese
kanji and katakana, red paper lanterns (chōchin) glowing warm, a distant
Tokyo-tower-like structure, thin power lines crossing the sky.
Palette: deep night blues and purples, warm yellow and cyan window glow,
pops of neon pink and red from the signs, a soft moon.
Style: Japanese retro game pixel art, Super Famicom / PC-98 era, 1990s Tokyo
arcade aesthetic. Layered depth (foreground darker, background hazier),
hard-edged pixels, NO anti-aliasing, NO blur.
Mood: calm, nighttime, neon, nostalgic.
Composition: keep the vertical CENTER darker and uncluttered so a game board
can sit on top; concentrate the neon signs and detail in the left and right
thirds.
Do NOT include: readable English text, watermarks, people, foreground UI.
```

Swap in whatever you want: `torii gate on a hill`, `narrow izakaya alley with
lanterns`, `Akihabara arcade street`, `Mount Fuji behind the skyline`, `rainy
Shibuya crossing`. Keep the "Style:" line as-is so it matches everything else.

Generate at **1536×1024**, downscale to ~**480×270** for the pixel look, and
drop it in the manifest as `images: { 'bg.retro': 'assets/bg/yourfile.png' }`.

---

## Where each result goes (from assets/manifest.js)

| Asset | Manifest slot | Size after downscale |
|---|---|---|
| Block tiles I O T S Z J L G | `skins.retro.<piece>` | 16×16 or 32×32, square |
| Background | `images['bg.retro']` | ~480×270 or 640×360 |

## Tips

- If edges come out fuzzy, add: "very few, very large pixels, as if a 16×16
  sprite scaled up 20×" — then downscale hard.
- If it adds an unwanted outline, add "no black outline around the object".
- Ask for **one asset per image** for sprites (cleaner alpha); use the sheet
  (Template B) only when you want a guaranteed-matching set.
- Keep the same "Style:" and "Shading:" lines across every prompt so all your
  assets share one look.
