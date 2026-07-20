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

## Template B — edge tiles (build ANY shape from 1×1 bricks)

Don't draw the 7 tetrominoes as finished shapes. Instead draw a small set of
**1×1 tiles that differ only by which sides have an outer border**. For any
shape, the game looks at each cell, checks which of its 4 neighbours belong to
the same shape, and picks the tile whose borders fall on the *open* sides —
rotating it as needed. From this one set it can render the 7 standard pieces
**and** any random shape (the future "random-shape" attack) with clean,
connected outlines.

A cell has 4 sides; each side is either an outer border (no neighbour) or a
seam (neighbour present). That gives **six tiles** — the code rotates each to
cover every combination:

| Tile | Borders | A cell uses it when it has… |
|---|---|---|
| `center`   | 0 (none)          | neighbours on all four sides (interior) |
| `tee`      | 1 side            | neighbours on three sides |
| `straight` | 2 opposite sides  | neighbours on two opposite sides (line middle) |
| `corner`   | 2 adjacent sides  | neighbours on two adjacent sides (an L bend) |
| `end`      | 3 sides           | exactly one neighbour (a shape's tip) |
| `single`   | 4 sides           | no neighbours (a lone 1×1 block) |

> The two-border case genuinely needs **both** `straight` and `corner` — they
> aren't rotations of each other, and skipping one makes L-bends or lines look
> broken.

Generate them **greyscale/neutral**, not coloured: the game tints each shape to
its colour in code, so one tile set covers every colour (same trick the
skyscrapers use).

Prompt (one labelled sheet keeps them consistent):

```
Pixel art tile set for a block-stacking game: 6 identical square block faces
in a horizontal row on a fully transparent background. Every tile is the SAME
neutral light-grey block face; they differ ONLY by where a clean 2-pixel
darker border is drawn:
1) NO border on any side (plain face)
2) border on the TOP side only
3) border on LEFT and RIGHT sides only (open top and bottom)
4) border on TOP and LEFT sides only (open bottom and right)
5) border on TOP, LEFT and RIGHT sides (open bottom only)
6) border on ALL FOUR sides
Style: Japanese retro game pixel art, Super Famicom era. Soft top-left
highlight, bottom-right shade on the face. Hard-edged pixels, NO anti-aliasing,
NO blur, NO coloured hue (keep it grey). Even spacing, transparent background,
no text or labels.
```

Tiles 1–6 map to `center, tee, straight, corner, end, single`.

Generate at **1536×1024**, slice into 6 squares, downscale each to 32×32.
When you have them, they go in the manifest as
`skins: { edges: { center, tee, straight, corner, end, single } }`, and the
autotiling renderer picks + rotates one per cell. (That renderer isn't wired
yet — ping me once the tiles exist and I'll add it; I need the real art to get
the border thickness and rotation pixel-exact.)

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
