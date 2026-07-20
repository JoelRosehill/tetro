# Game Design — Tetro Battle

**Status:** authoritative design, v1 · **Genre:** browser-based, high-speed, last-man-standing
multiplayer puzzle battle with a live sabotage economy.

## Core loop

Multiple players enter a synchronized match. The sole objective is to **survive until every other
player tops out**. There is no passive garbage: clearing lines never automatically attacks anyone.
Instead, every interaction between players flows through a **real-time economy and a live sabotage
shop** — lines earn currency, currency buys survival or sabotage.

Every clear forces the core decision: *spend now to survive the accelerating game, or stockpile
toward a 20× Tetris payout and a coordinated attack combo (Input Inversion → Garbage Nuke).*

## Economy

Currency is generated **only** by clearing lines on your own grid. With `C_base` the baseline value:

| Clear | Payout | Note |
|---|---|---|
| 1 line | `1 · C_base` | |
| 2 lines | `2 · C_base` | |
| 3 lines | `3 · C_base` | |
| 4 lines (Tetris) | `20 · C_base` | ×5 bonus on the total line value — the deliberate risk incentive |

Rules that keep the economy sound:

- Only clears caused by **the player locking pieces** pay out. Clears produced by shop effects
  (Line Excavator) pay nothing — the Excavator's `clear_bottom_row` is a board operation, not a
  lock-clear, and emits no clear event.
- Wallets are integer credits, server-owned. Eliminated players' wallets freeze.

## The live shop

A static shop panel is permanently visible beside the grid. **No pausing, no menus, no auctions.**

- Six items, fixed static prices, mapped to hotkeys `1`–`6`.
- Pressing a hotkey mid-drop sends the purchase instantly; the server validates the wallet, deducts,
  and executes the payload in real time (see architecture §8).

## Payload matrix

| Category | Ability | Cost | Effect |
|---|---|---|---|
| Self | **Line Excavator** | Low | Instantly destroys the bottom-most line of your grid; the stack drops down. Pays no currency. |
| Self | **Gravity Dampener** | Medium | −30% passive fall speed for 10 s (multiplies the current match gravity, so it stays meaningful late-game). |
| Self | **Grid Expansion** | High | Permanent second Hold slot for the rest of the match. |
| Attack | **Queue Blind** | Low | Blacks out the target's Next-piece preview for 5 s (server also masks their queue data on the wire — a modified client can't peek). |
| Attack | **Input Inversion** | Medium | Swaps the target's Left/Right inputs for 3 s. Applied inside the deterministic sim's input decode, so the victim's own prediction stays consistent. |
| Attack | **Garbage Nuke** | High | Instantly injects 4 garbage lines with a single randomized empty column (server-rolled) into the target's grid. The *only* source of garbage in the game. |

## Match flow & win condition

1. Synchronized countdown; every player receives their own piece seed from the server.
2. **Shared speed ramp:** gravity level is a function of *match time*, identical for every player.
   This is the design's pressure valve — with passive garbage stripped out, the ramp is what
   guarantees matches end (see risks below). Gravity Dampener modifies the ramp value for its owner.
3. Top-out ⇒ elimination: placement recorded, player becomes a spectator of the remaining boards.
   Frozen wallet, no purchases.
4. The match never pauses. Disconnected players' sims keep running under gravity (input starvation);
   a reconnect window restores them via snapshot before their board buries itself.
5. Match ends when one player remains alive; placements are final standings.

## Balance risks & open decisions (flagged, not decided)

1. **Turtling.** With no passive garbage, playing safe and never interacting is viable; only the
   speed ramp punishes it. The ramp curve must be aggressive enough that pure survival play loses
   to players who invest in Excavators/Dampeners — tune in playtests, this is the #1 balance knob.
2. **T-spins pay nothing** beyond raw line count under the exact payout scale. Fine for v1
   (simplifies the skill economy around Tetris stacking), but revisit if advanced players complain.
3. **Opponent wallet visibility.** Showing opponents' balances (even coarsely, poker-stack style)
   creates threat awareness and counterplay ("he can afford a Nuke — bank an Excavator").
   Hiding them maximizes surprise. Recommendation: show coarse tiers; decide before the shop UI.
4. **Targeting UX.** With N opponents, attack hotkeys need a target: Tab-cycle, click a mini-board,
   or smart default (current leader). Recommendation: click/Tab with "leader" as default.
5. **Second Hold keybinding.** Grid Expansion needs an input decision: separate key (`V`) vs. one
   key cycling both slots. Recommendation: separate key — cycling is a misdrop generator at speed.
6. **Nuke pricing vs. Tetris payout.** High tier = `20 · C_base` means one Tetris buys exactly one
   Nuke. The Inversion→Nuke combo costs `28 · C_base` — a Tetris plus a triple-and-change. Feels
   right on paper; validate that Low tier (`3 · C_base`) doesn't make Queue Blind spam degenerate
   (its cooldown is the real limiter).
