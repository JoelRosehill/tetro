# Product

## Register

product

## Users

Players opening the game in a desktop browser, usually in a dim room, hands on keyboard, wanting a quick "one more round" session. Later: the same players competing live against friends whose boards they can watch mid-match.

## Product Purpose

A browser Tetris that feels premium and *juicy* — modern guideline rules (SRS, hold, 7-bag, T-spins), rich animation feedback, and procedural sound. It is the single-player foundation for a future multiplayer battle game with a cosmetics shop (themes, block skins, abilities). Success = "this feels better than it has any right to" + the codebase absorbs multiplayer and shop features without rewrites.

## Brand Personality

Electric, precise, celebratory. An arcade cabinet at night: dark glass, marquee-gold light, vivid piece colors that pop. Feedback is loud when you earn it (Tetris, T-spin, combo) and quiet when you're just placing pieces.

## Anti-references

- Generic cyan/magenta "cyberpunk template" — the brand accent is arcade-marquee amber, not default neon blue.
- Flash-game clutter: no ads-era chrome, no busy borders, no comic fonts.
- Sterile "engineer Tetris": bare divs, no feedback, instant unanimated line clears.

## Design Principles

1. **Juice is earned** — animation intensity scales with achievement (single < tetris < T-spin < perfect clear). Never constant noise.
2. **The sim is sacred** — game core stays deterministic, serializable, and render-free so multiplayer sync is a transport problem, not a rewrite.
3. **Everything is a skin** — colors, block rendering, backgrounds, and sounds route through registries (theme / block-style / asset manifest) so the future shop is data, not code.
4. **Readability beats spectacle** — the stack, ghost piece, and next queue must stay instantly parseable during effects.
5. **Zero-friction start** — opens from a static file, no build step, no network required to play.

## Accessibility & Inclusion

- `prefers-reduced-motion` honored: shake/particles/trails replaced with gentle fades; also a manual toggle in settings.
- Piece identification never relies on color alone (distinct shapes are inherent to Tetris; ghost uses outline, not hue).
- HUD text ≥ 4.5:1 contrast on its surfaces; keyboard-only fully playable; visible focus states on all menu controls.
