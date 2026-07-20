# Multiplayer Architecture — Tetro Battle

**Status:** design, v1 · **Scope:** competitive multiplayer with live shop economy and sabotage abilities
**Relation to current code:** the shipped single-player game (`src/`) was built for this — its deterministic,
render-free core ports to the shared simulation package below almost mechanically.

---

## 1. System topology

```
                    ┌────────────────────────── Node.js (TypeScript) ──────────────────────────┐
                    │                        AUTHORITATIVE GAME SERVER                          │
                    │                                                                           │
                    │  ┌─────────┐   ┌──────────────────────── Room (actor) ─────────────────┐ │
   Browser A        │  │ Lobby / │   │  MatchClock (60 Hz)                                   │ │
┌─────────────┐     │  │ Match-  │   │  ┌────────────┐ ┌────────────┐      ┌──────────────┐  │ │
│ Predicted   │◄─┐  │  │ maker   │   │  │ SimRunner  │ │ SimRunner  │ ...  │ EconomyMgr   │  │ │
│ Sim + Render│  │  │  └─────────┘   │  │ (player A) │ │ (player B) │      │ (wallets)    │  │ │
│ ShopOverlay │  │  │                │  └─────┬──────┘ └─────┬──────┘      └──────┬───────┘  │ │
└──────┬──────┘  │  │                │        │ clear/topout events               │          │ │
       │         │  │                │        ▼                                   ▼          │ │
       │         │  │                │  MatchDirector (ramp, KOs)       PayloadExecutor     │ │
       │         │  │                └──────────────────────────────────────────────────────┘ │
       │         │  └───────────────────────────────────────────────────────────────────────--┘
       │         │
       │  WebRTC DataChannel (unreliable, unordered)  ── inputs @60Hz, state digests, pings
       │  WSS (reliable, ordered)                     ── auth, lobby, purchases, snapshots,
       │                                                 wallet updates, effect broadcasts,
       └─────────────────────────────────────────────    WebRTC signaling (SDP/ICE)
```

**Authority model:** the server runs every player's board simulation itself, from the raw inputs.
Clients never report outcomes — no "I cleared 4 lines" messages exist in the protocol. Line clears,
top-outs, garbage, and payouts are all computed server-side by the same deterministic sim the client
uses for prediction. Cheating is reduced to input-level cheating (bot play), which is handled by
behavioral heuristics, not protocol trust.

### Channel matrix

| Traffic | Channel | Why |
|---|---|---|
| Movement / rotation / drop inputs | RTC DataChannel, `ordered:false, maxRetransmits:0` | UDP-like; a lost input packet must never stall the stream (no head-of-line blocking) |
| State digests (checksums), pings | RTC DataChannel | Loss-tolerant; next digest supersedes |
| Lobby, matchmaking, auth | WSS | Transactional |
| Shop purchases + results | WSS | Money must be exactly-once, ordered |
| Effect broadcasts (sabotage activations) | WSS | Everyone must see them, exactly once |
| Snapshots (join/resync) | WSS | Large, must arrive intact |
| SDP/ICE signaling | WSS | Bootstrap for the DataChannel |

Server-side WebRTC: [`werift`](https://github.com/shinyoshiaki/werift-webrtc) (pure TS) or
`node-datachannel` (native, faster). **Fallback:** if ICE fails (corporate NAT), inputs degrade to
the WSS channel automatically — playable, slightly worse under packet loss. Never block a match on
WebRTC availability.

---

## 2. Reusing the existing codebase

| Exists today (vanilla JS) | Becomes (TypeScript) |
|---|---|
| `src/core/*` — deterministic sim, seeded 7-bag, frame-stepped, event-emitting | `packages/core` — **shared by client and server**, the single most important property of this design |
| `game.receiveGarbage(n)` | Garbage injection reused by **Garbage Nuke only** — passive garbage and the attack table are disabled in battle mode (see GAME_DESIGN.md: all inter-player interaction flows through the shop) |
| `src/net/protocol.js` sketch | `packages/core/src/protocol.ts` (typed, versioned) |
| `Renderer.drawMiniBoard(snapshot)` | Opponent board rendering |
| `src/engine/input.js` frame-stamped actions | Input bitmask encoder for the wire |
| Event emitter pattern (`'clear'`, `'lock'`, …) | Same events, now consumed by `EconomyManager` / `MatchDirector` server-side |

**Rendering:** keep the custom Canvas renderer. PixiJS (WebGL batching) becomes worth it only when
rendering many live opponent boards (>8) with full effects; the seam is already `drawMiniBoard()`.
Don't pay the dependency until profiling says so.

**Client language:** the client migrates to TypeScript with a Vite build as part of this phase — the
no-build constraint was a single-player convenience, and the shared sim package forces the change
anyway.

---

## 3. Repository structure (monorepo)

```
tetro/
├── packages/
│   └── core/                      # ⭐ shared deterministic simulation (isomorphic)
│       ├── src/
│       │   ├── constants.ts       # board, pieces, SRS kicks, timings
│       │   ├── rng.ts             # mulberry32 + seeded 7-bag
│       │   ├── board.ts           # matrix ops incl. garbage injection, bottom-row clear
│       │   ├── sim.ts             # the Game: step(frame), applyAction, effects hooks
│       │   ├── effects.ts         # timed sim modifiers (gravity scale, input inversion…)
│       │   ├── snapshot.ts        # serialize / restore / checksum (xxhash over matrix+state)
│       │   └── protocol.ts        # every wire message type, action bitmasks, versioning
│       └── package.json
├── server/
│   ├── src/
│   │   ├── index.ts               # bootstrap: uWebSockets.js listener + RTC gateway
│   │   ├── net/
│   │   │   ├── WsGateway.ts       # auth, lobby, reliable messaging, signaling relay
│   │   │   └── RtcGateway.ts      # DataChannel per session, input ingestion
│   │   ├── match/
│   │   │   ├── Room.ts            # one actor per match: owns clock, sims, economy
│   │   │   ├── MatchClock.ts      # drift-corrected 60 Hz tick
│   │   │   ├── SimRunner.ts       # per-player: jitter buffer → sim.step, digest emit
│   │   │   └── MatchDirector.ts   # shared gravity ramp, eliminations, placements, match end
│   │   ├── economy/
│   │   │   ├── EconomyManager.ts  # ⭐ wallets, payout math (this doc §6)
│   │   │   └── ShopCatalog.ts     # server-owned costs/cooldowns (client copy is display-only)
│   │   └── shop/
│   │       └── PayloadExecutor.ts # ⭐ purchase validation + effect application (§8)
│   └── package.json
├── client/
│   ├── src/
│   │   ├── main.ts
│   │   ├── net/
│   │   │   ├── WsClient.ts        # reliable channel, reconnect w/ snapshot restore
│   │   │   └── RtcChannel.ts      # DataChannel setup, input send w/ redundancy
│   │   ├── game/
│   │   │   ├── PredictedSim.ts    # local instance of packages/core sim
│   │   │   └── Reconciler.ts      # digest check → rollback & replay
│   │   ├── input/InputEncoder.ts  # keyboard → per-frame action bitmask
│   │   ├── shop/
│   │   │   ├── ShopController.ts  # ⭐ hotkeys, predicted balance, purchase packets (§7)
│   │   │   ├── PredictedWallet.ts # authoritative balance + optimistic reservations
│   │   │   └── ShopOverlay.ts     # static side-panel UI (DOM, not canvas)
│   │   └── render/                # ported Canvas renderer + themes + fx + mini-boards
│   └── package.json
└── (current src/ remains until the port completes; tests/run.js logic moves to packages/core tests)
```

---

## 4. Core loops

### 4.1 Input wire format (client → server, unreliable)

Per-frame actions are a bitmask; every packet **re-sends the last 3 frames** so any single packet
loss (and most double losses) costs nothing — the classic redundancy trick that makes unreliable
transport safe for an input-driven authoritative sim:

```ts
// packages/core/src/protocol.ts
export const enum ActionBit {
  Left = 1 << 0, Right = 1 << 1, SoftDrop = 1 << 2, HardDrop = 1 << 3,
  RotCW = 1 << 4, RotCCW = 1 << 5, Rot180 = 1 << 6, Hold = 1 << 7,
}

/** 12 bytes fixed: [u16 seq][u32 frame][u8 x3 masks: frame-2, frame-1, frame][u8 flags][u16 crc] */
export interface InputPacket { seq: number; frame: number; masks: [number, number, number]; }
```

Server side, `SimRunner` keeps a small jitter buffer (2–3 frames) and a `lastAppliedFrame`; gaps
larger than the redundancy window trigger a reliable snapshot resync rather than guessing.

### 4.2 Server room tick (authoritative)

```ts
// server/src/match/Room.ts (core loop)
tick(): void {                                   // called at exactly 60 Hz by MatchClock
  this.frame++;
  for (const runner of this.runners.values()) {
    runner.applyBufferedInputs(this.frame);      // decode bitmask → sim actions (effects-aware, §8)
    runner.sim.step();                           // deterministic step — identical code to client
  }
  this.drainSimEvents();                         // 'clear' → EconomyManager (no passive garbage!)
                                                 // 'topout' → placement, match-end check
  if (this.frame % 15 === 0) this.rtc.broadcastDigests(this.digests());  // checksums, unreliable
  if (this.frame % 120 === 0) this.ws.broadcastPresences();              // scores/boards for HUD
}
```

`Room` is a single-threaded actor: **all wallet mutations and sim mutations for a match happen on
one event-loop turn** — this is what makes check-then-deduct atomic without locks (§8).

### 4.3 Client prediction & reconciliation

```ts
// client/src/game/Reconciler.ts (core loop)
onLocalInput(mask: number): void {
  this.inputLog.push({ frame: this.sim.frame + 1, mask });
  this.rtc.sendInputs(this.inputLog.lastN(3));       // redundancy window
  this.sim.applyMask(mask); this.sim.step();         // predict immediately — zero input latency
}

onServerDigest(d: { frame: number; checksum: number }): void {
  const local = this.history.checksumAt(d.frame);
  if (local === d.checksum) { this.history.discardThrough(d.frame); return; }
  this.ws.requestSnapshot();                          // rare: rollback path
}

onSnapshot(s: Snapshot): void {
  this.sim.restore(s);                                // authoritative state at s.frame
  for (const i of this.inputLog.since(s.frame)) {     // replay unacked local inputs
    this.sim.applyMask(i.mask); this.sim.step();      // 10×24 matrix: replaying 30 frames is ~free
  }
}
```

Opponent boards are **not** predicted — they render from digests/presences and interpolate; only
your own board needs zero-latency feel.

---

## 5. Determinism contract (what keeps prediction honest)

1. Server issues the piece seed per player at `MATCH_START`; the seeded 7-bag lives in the shared sim.
2. Every random value that touches the sim (garbage hole columns) is chosen **by the server** and
   shipped inside the effect/garbage event — never rolled locally.
3. Sabotage effects that alter simulation behavior carry an **`activationFrame`** (server picks
   `currentFrame + ~8`, ≈133 ms in the future) so the server sim and the target's predicted sim
   apply them on the same tick. UI-only effects (Queue Blind) don't need this.
4. Checksums cover: matrix, active piece, queue indices, hold, effect list, garbage pending.

---

## 6. Economy mathematics (server-owned, exact per spec)

Payout for a clear of `n` lines, with `C_base` the baseline single-line value:

| Lines | Formula | Payout |
|---|---|---|
| 1 | `1 × C_base` | `C_base` |
| 2 | `2 × C_base` | `2·C_base` |
| 3 | `3 × C_base` | `3·C_base` |
| 4 | `4 × C_base × 5` (Tetris bonus ×5 on total block value) | `20·C_base` |

Implementation is a lookup table (`[0, 1, 2, 3, 20]`) — no float math anywhere in the economy;
wallets are integer credits.

> ⚠ **Design flag, decide before launch:** under this exact scale, T-spins pay nothing beyond their
> line count (a T-spin double pays `2·C_base`). Competitively that makes Tetris stacking the only
> economy strategy. The payout table is a single constant, so adding T-spin rows later is a one-line
> change — but it changes balance, so it's flagged, not implemented.

Suggested cost tiers (server constants in `ShopCatalog.ts`, tune in playtests):
`LOW = 3·C_base`, `MEDIUM = 8·C_base`, `HIGH = 20·C_base` — a Tetris exactly affords one High ability.

---

## 7. Ability matrix → execution semantics

The key architectural split: **sim effects** (must run inside the deterministic simulation on both
server and predicting client, keyed to `activationFrame`) vs **UI effects** (rendering-only, no
determinism concerns).

| Ability | Tier | Kind | Execution |
|---|---|---|---|
| Line Excavator | Low | sim | `board.clearBottomRow()` on own sim at activation frame |
| Gravity Dampener | Med | sim | timed modifier `{ gravityScale: 0.7, duration: 600 frames }` on own sim |
| Grid Expansion | High | sim | permanent flag `holdSlots: 2` on own sim (match duration) |
| Queue Blind | Low | **UI** | target client hides Next-preview panel for 300 frames; server relays + also masks queue data in presence broadcasts so a hacked client can't peek |
| Input Inversion | Med | sim | timed modifier `{ invertLR: true, duration: 180 frames }` — applied in the sim's **input-decode layer**, so the target's own prediction stays consistent (inverting at the DOM layer would desync predicted vs authoritative state) |
| Garbage Nuke | High | sim | 4 garbage rows, **one shared random empty column** (server-rolled), via the existing `receiveGarbage` path at activation frame |

Fairness/abuse guards (all server-side): per-ability cooldowns, per-player purchase rate limit
(≤2/s), no attack targeting during a target's top-out animation, `Grid Expansion` purchasable once.

---

## 8. Required modules

Shared types used by all three (`packages/core/src/protocol.ts`):

```ts
export type PlayerId = string;

export type AbilityId =
  | 'line_excavator' | 'gravity_dampener' | 'grid_expansion'     // self
  | 'queue_blind' | 'input_inversion' | 'garbage_nuke';          // attack

export interface ServerClearEvent {
  playerId: PlayerId;
  frame: number;
  lines: 1 | 2 | 3 | 4;
  tspin: 'none' | 'mini' | 'full';
  b2b: boolean;
  perfect: boolean;
}

export interface PurchaseRequest {
  type: 'shop/purchase';
  nonce: string;               // client-generated UUID: idempotency + result correlation
  abilityId: AbilityId;
  targetId?: PlayerId;         // required for attack abilities
}

export type PurchaseRejectReason =
  | 'insufficient_funds' | 'unknown_ability' | 'invalid_target'
  | 'on_cooldown' | 'rate_limited' | 'not_in_match' | 'already_owned';

export interface PurchaseResult {
  type: 'shop/result';
  nonce: string;
  ok: boolean;
  balance: number;             // authoritative post-transaction balance
  reason?: PurchaseRejectReason;
}

export interface EffectStart {
  type: 'shop/effect';
  abilityId: AbilityId;
  sourceId: PlayerId;
  targetId: PlayerId;
  activationFrame: number;     // sim effects: when both sims apply it
  data?: { holeColumn?: number };  // server-rolled randomness rides along
}

export interface WalletUpdate {
  type: 'wallet/update';
  balance: number;
  delta: number;
  cause: 'clear' | 'purchase' | 'refund';
}
```

### 8.1 `server/src/economy/EconomyManager.ts`

```ts
import type { PlayerId, ServerClearEvent, WalletUpdate } from '@tetro/core/protocol';

/** Exact payout scale (spec §2): index = lines cleared. 4 lines = 4 blocks-worth × 5 bonus = 20. */
const PAYOUT_MULTIPLIER = [0, 1, 2, 3, 20] as const;

export interface EconomyConfig {
  cBase: number;               // integer credits — never floats in money paths
  startingBalance: number;
}

type WalletListener = (playerId: PlayerId, update: WalletUpdate) => void;

/**
 * Owns all wallet state for one Room. Lives on the Room actor's thread:
 * every method is synchronous, which is what makes tryDebit atomic.
 * Consumes ONLY server-simulated clear events — client claims don't exist
 * in the protocol, so payout fraud is structurally impossible.
 */
export class EconomyManager {
  private readonly wallets = new Map<PlayerId, number>();
  private readonly listeners: WalletListener[] = [];

  constructor(private readonly cfg: EconomyConfig) {}

  register(playerId: PlayerId): void {
    this.wallets.set(playerId, this.cfg.startingBalance);
  }

  balanceOf(playerId: PlayerId): number {
    return this.wallets.get(playerId) ?? 0;
  }

  /** Wired to each SimRunner's 'clear' event by the Room. */
  onServerClear(ev: ServerClearEvent): void {
    const payout = PAYOUT_MULTIPLIER[ev.lines] * this.cfg.cBase;
    if (payout > 0) this.credit(ev.playerId, payout, 'clear');
  }

  credit(playerId: PlayerId, amount: number, cause: WalletUpdate['cause']): void {
    const balance = this.balanceOf(playerId) + amount;
    this.wallets.set(playerId, balance);
    this.notify(playerId, { type: 'wallet/update', balance, delta: amount, cause });
  }

  /**
   * Atomic check-and-deduct. Synchronous on the Room actor — there is no
   * interleaving point between the check and the write, so no double-spend
   * even if a client spams purchases in one network burst.
   */
  tryDebit(playerId: PlayerId, amount: number): boolean {
    const current = this.balanceOf(playerId);
    if (current < amount) return false;
    const balance = current - amount;
    this.wallets.set(playerId, balance);
    this.notify(playerId, { type: 'wallet/update', balance, delta: -amount, cause: 'purchase' });
    return true;
  }

  onWalletUpdate(fn: WalletListener): void {
    this.listeners.push(fn);                     // Room forwards these over WSS
  }

  private notify(playerId: PlayerId, update: WalletUpdate): void {
    for (const fn of this.listeners) fn(playerId, update);
  }
}
```

### 8.2 `client/src/shop/ShopController.ts`

```ts
import type { AbilityId, PurchaseRequest, PurchaseResult } from '@tetro/core/protocol';

export interface AbilityView {
  id: AbilityId;
  name: string;
  cost: number;                // display copy of the server catalog (server re-checks everything)
  category: 'self' | 'attack';
  hotkey: string;              // KeyboardEvent.code, e.g. 'Digit1' — never collides with gameplay keys
  cooldownMs: number;
}

interface ReliableChannel { send(msg: PurchaseRequest): void; }
interface TargetSelector { currentTarget(): string | null; }   // Tab-cycled opponent selection
interface ShopOverlayUi {
  flash(id: AbilityId, kind: 'sent' | 'ok' | 'insufficient' | 'cooldown' | 'rejected'): void;
  setBalance(predicted: number): void;
  setCooldown(id: AbilityId, untilMs: number): void;
}

/** Authoritative balance + optimistic in-flight reservations = predicted balance. */
export class PredictedWallet {
  private authoritative = 0;
  private readonly reservations = new Map<string, number>();  // nonce → amount

  get predicted(): number {
    let reserved = 0;
    for (const amount of this.reservations.values()) reserved += amount;
    return this.authoritative - reserved;
  }
  setAuthoritative(balance: number): void { this.authoritative = balance; }
  reserve(nonce: string, amount: number): void { this.reservations.set(nonce, amount); }
  /** On result or timeout the reservation dissolves; the authoritative number is truth. */
  release(nonce: string): void { this.reservations.delete(nonce); }
}

export class ShopController {
  private readonly pending = new Map<string, { abilityId: AbilityId; timer: number }>();
  private readonly cooldownUntil = new Map<AbilityId, number>();
  private static readonly TIMEOUT_MS = 3000;

  constructor(
    private readonly ws: ReliableChannel,
    private readonly catalog: readonly AbilityView[],
    private readonly wallet: PredictedWallet,
    private readonly targeting: TargetSelector,
    private readonly ui: ShopOverlayUi,
  ) {}

  attach(): void {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.target instanceof Element && e.target.closest('input, select, textarea, button')) return;
      const ability = this.catalog.find((a) => a.hotkey === e.code);
      if (ability) { e.preventDefault(); this.tryPurchase(ability); }
    });
  }

  tryPurchase(ability: AbilityView): void {
    const now = performance.now();
    if ((this.cooldownUntil.get(ability.id) ?? 0) > now) {
      this.ui.flash(ability.id, 'cooldown');
      return;
    }
    // Local predicted-balance gate: saves a round trip on obvious rejections.
    // The server is still the only authority — this check is UX, not security.
    if (this.wallet.predicted < ability.cost) {
      this.ui.flash(ability.id, 'insufficient');
      return;
    }
    const targetId = ability.category === 'attack'
      ? this.targeting.currentTarget() ?? undefined
      : undefined;
    if (ability.category === 'attack' && !targetId) {
      this.ui.flash(ability.id, 'rejected');
      return;
    }

    const nonce = crypto.randomUUID();
    this.wallet.reserve(nonce, ability.cost);              // optimistic deduction
    this.ui.setBalance(this.wallet.predicted);
    this.ui.flash(ability.id, 'sent');

    const timer = window.setTimeout(() => this.settle(nonce, null), ShopController.TIMEOUT_MS);
    this.pending.set(nonce, { abilityId: ability.id, timer });
    this.ws.send({ type: 'shop/purchase', nonce, abilityId: ability.id, targetId });
  }

  /** Wire to WsClient's 'shop/result' messages. */
  onResult(msg: PurchaseResult): void { this.settle(msg.nonce, msg); }

  private settle(nonce: string, msg: PurchaseResult | null): void {
    const entry = this.pending.get(nonce);
    if (!entry) return;
    this.pending.delete(nonce);
    clearTimeout(entry.timer);
    this.wallet.release(nonce);
    if (msg) this.wallet.setAuthoritative(msg.balance);    // server truth wins, always
    if (msg?.ok) {
      const ability = this.catalog.find((a) => a.id === entry.abilityId);
      if (ability) {
        const until = performance.now() + ability.cooldownMs;
        this.cooldownUntil.set(ability.id, until);
        this.ui.setCooldown(ability.id, until);
      }
      this.ui.flash(entry.abilityId, 'ok');
    } else {
      this.ui.flash(entry.abilityId, 'rejected');          // timeout or server rejection
    }
    this.ui.setBalance(this.wallet.predicted);
  }
}
```

### 8.3 `server/src/shop/PayloadExecutor.ts`

```ts
import type { AbilityId, EffectStart, PlayerId, PurchaseRejectReason, PurchaseRequest, PurchaseResult } from '@tetro/core/protocol';
import type { EconomyManager } from '../economy/EconomyManager';

export interface CatalogEntry {
  id: AbilityId;
  cost: number;                       // server-owned — client copy is display only
  category: 'self' | 'attack';
  cooldownFrames: number;
  oncePerMatch?: boolean;             // Grid Expansion
}

/** The Room surface PayloadExecutor needs — keeps it testable without a real Room. */
export interface RoomApi {
  readonly frame: number;
  isAlive(id: PlayerId): boolean;
  rollHoleColumn(): number;                                  // server-owned randomness
  scheduleSimEffect(target: PlayerId, effect: SimEffect): void;
  broadcastReliable(msg: EffectStart): void;
  sendReliable(to: PlayerId, msg: PurchaseResult): void;
}

export type SimEffect =
  | { kind: 'clear_bottom_row'; atFrame: number }
  | { kind: 'gravity_scale'; scale: number; atFrame: number; durationFrames: number }
  | { kind: 'hold_slots'; slots: number; atFrame: number }
  | { kind: 'invert_lr'; atFrame: number; durationFrames: number }
  | { kind: 'garbage'; rows: number; holeColumn: number; atFrame: number };
// 'queue_blind' is deliberately absent: it is UI-only and never touches the sim.

const FPS = 60;
/** Applied ~133ms ahead so server sim and the target's predicted sim activate on the same tick. */
const ACTIVATION_DELAY_FRAMES = 8;
const RATE_LIMIT = { windowFrames: FPS, maxPurchases: 2 };

export class PayloadExecutor {
  private readonly seenNonces = new Set<string>();                    // idempotency (bounded per match)
  private readonly purchaseTimestamps = new Map<PlayerId, number[]>(); // rate limiting (frames)
  private readonly cooldownUntil = new Map<string, number>();          // `${playerId}:${abilityId}` → frame
  private readonly owned = new Set<string>();                          // oncePerMatch tracking

  constructor(
    private readonly room: RoomApi,
    private readonly economy: EconomyManager,
    private readonly catalog: ReadonlyMap<AbilityId, CatalogEntry>,
  ) {}

  /** Entry point, called by WsGateway. Synchronous end-to-end on the Room actor. */
  handlePurchase(sourceId: PlayerId, msg: PurchaseRequest): void {
    const reject = (reason: PurchaseRejectReason) =>
      this.room.sendReliable(sourceId, {
        type: 'shop/result', nonce: msg.nonce, ok: false,
        balance: this.economy.balanceOf(sourceId), reason,
      });

    if (this.seenNonces.has(msg.nonce)) return;              // duplicate delivery: already answered
    this.seenNonces.add(msg.nonce);

    const entry = this.catalog.get(msg.abilityId);
    if (!entry) return reject('unknown_ability');
    if (!this.room.isAlive(sourceId)) return reject('not_in_match');
    if (this.isRateLimited(sourceId)) return reject('rate_limited');

    const key = `${sourceId}:${entry.id}`;
    if ((this.cooldownUntil.get(key) ?? 0) > this.room.frame) return reject('on_cooldown');
    if (entry.oncePerMatch && this.owned.has(key)) return reject('already_owned');

    const targetId = entry.category === 'self' ? sourceId : msg.targetId;
    if (!targetId || !this.room.isAlive(targetId) || (entry.category === 'attack' && targetId === sourceId)) {
      return reject('invalid_target');
    }

    // Atomic: tryDebit is synchronous on this same actor — no await between check and effect.
    if (!this.economy.tryDebit(sourceId, entry.cost)) return reject('insufficient_funds');

    this.cooldownUntil.set(key, this.room.frame + entry.cooldownFrames);
    if (entry.oncePerMatch) this.owned.add(key);

    const atFrame = this.room.frame + ACTIVATION_DELAY_FRAMES;
    const data = this.applyEffect(entry.id, targetId, atFrame);

    this.room.broadcastReliable({
      type: 'shop/effect', abilityId: entry.id, sourceId, targetId,
      activationFrame: atFrame, data,
    });
    this.room.sendReliable(sourceId, {
      type: 'shop/result', nonce: msg.nonce, ok: true,
      balance: this.economy.balanceOf(sourceId),
    });
  }

  /** Maps the ability matrix onto sim effects. Returns server-rolled data clients need. */
  private applyEffect(id: AbilityId, targetId: PlayerId, atFrame: number): EffectStart['data'] {
    switch (id) {
      case 'line_excavator':
        this.room.scheduleSimEffect(targetId, { kind: 'clear_bottom_row', atFrame });
        return undefined;
      case 'gravity_dampener':   // −30% fall speed for 10 s
        this.room.scheduleSimEffect(targetId, { kind: 'gravity_scale', scale: 0.7, atFrame, durationFrames: 10 * FPS });
        return undefined;
      case 'grid_expansion':     // permanent second hold slot
        this.room.scheduleSimEffect(targetId, { kind: 'hold_slots', slots: 2, atFrame });
        return undefined;
      case 'input_inversion':    // 3 s, applied inside the sim's input decode (prediction-safe)
        this.room.scheduleSimEffect(targetId, { kind: 'invert_lr', atFrame, durationFrames: 3 * FPS });
        return undefined;
      case 'garbage_nuke': {     // 4 rows, one shared random empty column — server rolls it
        const holeColumn = this.room.rollHoleColumn();
        this.room.scheduleSimEffect(targetId, { kind: 'garbage', rows: 4, holeColumn, atFrame });
        return { holeColumn };
      }
      case 'queue_blind':        // UI-only: the broadcast alone instructs the target's client;
        return undefined;        // server also masks that player's queue in presence packets
    }
  }

  private isRateLimited(id: PlayerId): boolean {
    const now = this.room.frame;
    const stamps = (this.purchaseTimestamps.get(id) ?? []).filter((f) => now - f < RATE_LIMIT.windowFrames);
    if (stamps.length >= RATE_LIMIT.maxPurchases) return true;
    stamps.push(now);
    this.purchaseTimestamps.set(id, stamps);
    return false;
  }
}
```

---

## 9. Security posture (summary)

- **No outcome trust:** clears, garbage, KOs computed only from inputs by the server sim.
- **No price trust:** costs live in `ShopCatalog.ts`; the client copy is cosmetic.
- **Exactly-once money:** nonce idempotency + reliable WSS for all transactions.
- **No double-spend:** single-threaded Room actor; `tryDebit` has no interleaving point.
- **No peeking:** Queue Blind also masks queue data server-side, not just in the target's UI.
- **Randomness:** every sim-affecting roll (bags, hole columns) is server-owned.
- **Rate limits** on purchases and input packet frequency (drop >65 packets/s per session).

## 10. Delivery roadmap

1. **Port** `src/core` → `packages/core` (TS), carry over `tests/run.js` assertions, add snapshot
   checksum + effects module. Exit: same 34 assertions green in TS.
2. **Server skeleton:** WsGateway + Room + MatchClock + SimRunner; WS-only inputs first (playable).
3. **Client port:** Vite + TS, existing renderer wrapped, PredictedSim + Reconciler against the dev server.
4. **RTC upgrade:** signaling over WS, DataChannel inputs with redundancy, WS fallback kept.
5. **Economy + shop:** EconomyManager, ShopCatalog, PayloadExecutor, ShopOverlay + hotkeys.
6. **Sabotage effects** in the shared sim (they're deterministic modifiers, so they come almost free).
7. Playtest balance: `C_base`, tier costs, cooldowns, the T-spin payout question (§6).
