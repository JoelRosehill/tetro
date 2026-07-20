/* Room — one match. Owns the authoritative simulation of every player.
 *
 * Authoritative replay:
 *   Each player has a server-side sim running the SAME deterministic core the
 *   browser runs. Clients stream frame-stamped actions; the server applies
 *   each action at the frame the client claims and steps the sim forward.
 *   Because the core is deterministic, the server's board IS the client's
 *   board — no trust required, and no rollback needed.
 *
 *   Timing is bounded in both directions:
 *     - a client cannot run fast (frames are capped at wall-clock + MAX_FRAME_LEAD),
 *     - a client cannot stall (sims are force-advanced regardless of input).
 *
 *   Every line clear, top-out and payout is computed HERE, from the server's
 *   own sim. The protocol has no "I cleared N lines" message. */
'use strict';

const path = require('path');
const { EconomyManager } = require('./economy');
const { PayloadExecutor } = require('./payload');
const { buildCatalog, catalogForClient } = require('./catalog');

// Load the shared deterministic core (same files the browser loads).
const CORE = path.join(__dirname, '..', 'src', 'core');
require(path.join(CORE, 'constants.js'));
require(path.join(CORE, 'rng.js'));
require(path.join(CORE, 'events.js'));
require(path.join(CORE, 'board.js'));
require(path.join(CORE, 'game.js'));
require(path.join(__dirname, '..', 'src', 'net', 'protocol.js'));
const T = globalThis.Tetris;
const P = T.Protocol;

const TICK_MS = 1000 / 60;
const BOARD_BROADCAST_EVERY = 8;    // frames (~7.5 Hz spectator updates)

class Room {
  constructor(id, opts = {}) {
    this.id = id;
    this.players = new Map();      // id -> { id, name, send, ready, ... }
    this.frame = 0;                // room frame (drives cooldowns + wall clock)
    this.phase = 'lobby';          // 'lobby' | 'countdown' | 'playing' | 'ended'
    this.cBase = opts.cBase || 100;
    this.catalog = buildCatalog(this.cBase);
    this.economy = new EconomyManager({ cBase: this.cBase, startingBalance: 0 });
    this.economy.onWalletUpdate((pid, u) => this.sendTo(pid, 'wallet', u));
    this.executor = new PayloadExecutor(this, this.economy, this.catalog);
    this.EFFECT_DELAY = P.EFFECT_DELAY_FRAMES;
    this.timer = null;
    this.startedAt = 0;
    this.nextPlacement = 0;
    this.rngState = (Date.now() ^ 0x9e3779b9) >>> 0;
  }

  // --- RoomApi (used by PayloadExecutor) ------------------------------------
  isAlive(id) {
    const p = this.players.get(id);
    return !!p && p.inMatch && !p.eliminated;
  }
  nameOf(id) {
    const p = this.players.get(id);
    return p ? p.name : '?';
  }
  targetFrame(id) {
    const p = this.players.get(id);
    return p && p.sim ? p.sim.state.frame : this.frame;
  }
  rollHoleColumn() {
    // Server-owned randomness: never rolled by a client.
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState % T.C.COLS;
  }
  scheduleSimEffect(targetId, effect) {
    const p = this.players.get(targetId);
    if (!p || !p.sim) return;
    p.sim.scheduleEffect(effect);
    if (effect.kind === 'invert_lr') p.invertUntilFrame = effect.atFrame + effect.durationFrames;
    this.sendTo(targetId, 'effect_apply', effect);   // target's client mirrors it
  }

  // --- Membership ------------------------------------------------------------
  add(player) {
    this.players.set(player.id, player);
    this.economy.register(player.id);
    this.sendTo(player.id, 'welcome', { id: player.id, room: this.id });
    this.broadcastLobby();
  }

  remove(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (this.phase === 'playing' && p.inMatch && !p.eliminated) {
      this.eliminate(id, 'left');
    }
    this.players.delete(id);
    if (this.phase === 'lobby') this.broadcastLobby();
    else this.checkMatchEnd();
    if (this.players.size === 0) this.stopLoop();
  }

  setReady(id, ready) {
    const p = this.players.get(id);
    if (!p || this.phase !== 'lobby') return;
    p.ready = !!ready;
    this.broadcastLobby();
    this.maybeStart();
  }

  maybeStart() {
    if (this.phase !== 'lobby') return;
    const list = Array.from(this.players.values());
    if (list.length < 2) return;                 // need an opponent
    if (!list.every((p) => p.ready)) return;
    this.startCountdown();
  }

  // --- Match lifecycle -------------------------------------------------------
  startCountdown() {
    this.phase = 'countdown';
    this.broadcast('countdown', { seconds: 3 });
    setTimeout(() => {
      if (this.phase === 'countdown') this.startMatch();
    }, 3200);
  }

  startMatch() {
    this.phase = 'playing';
    this.frame = 0;
    this.nextPlacement = this.players.size;
    this.startedAt = Date.now();

    const roster = Array.from(this.players.values()).map((p) => ({ id: p.id, name: p.name }));

    for (const p of this.players.values()) {
      p.inMatch = true;
      p.eliminated = false;
      p.placement = null;
      p.lastInputFrame = 0;
      p.invertUntilFrame = 0;
      p.queueBlindUntil = 0;
      p.seed = (Math.random() * 0xffffffff) >>> 0;
      p.sim = T.Game({ seed: p.seed, levelMode: 'timed' });
      // Payouts come from the server's own sim — the only source of income.
      p.sim.events.on('clear', (ev) => {
        if (ev.lines > 0) this.economy.onServerClear(p.id, ev);
      });
      p.sim.events.on('gameover', () => this.eliminate(p.id, 'topout'));

      this.sendTo(p.id, 'match_start', {
        seed: p.seed,
        you: p.id,
        players: roster,
        cBase: this.cBase,
        catalog: catalogForClient(this.catalog),
        rampFramesPerLevel: T.C.RAMP_FRAMES_PER_LEVEL,
        wallet: this.economy.balanceOf(p.id),
      });
    }
    this.startLoop();
  }

  startLoop() {
    this.stopLoop();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }
  stopLoop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Authoritative 60 Hz tick. */
  tick() {
    if (this.phase !== 'playing') return;
    this.frame++;

    // Wall-clock ceiling: how far any sim is allowed to have advanced.
    const wallFrame = Math.floor((Date.now() - this.startedAt) / TICK_MS);
    const ceiling = wallFrame + P.MAX_FRAME_LEAD;

    for (const p of this.players.values()) {
      if (!p.inMatch || p.eliminated || !p.sim) continue;
      // Force-advance: a silent client still falls under gravity, so stalling
      // to dodge the speed ramp is impossible.
      while (p.sim.state.frame < ceiling && p.sim.state.phase !== 'over') {
        this.applyActionsForFrame(p, p.sim.state.frame + 1);
        p.sim.step();
      }
    }

    if (this.frame % BOARD_BROADCAST_EVERY === 0) this.broadcastBoards();
  }

  /** Replay the client's actions stamped for this frame. */
  applyActionsForFrame(p, frame) {
    const queued = p.pending && p.pending.get(frame);
    if (!queued) return;
    p.pending.delete(frame);
    for (const act of queued) this.applyAction(p, act);
  }

  applyAction(p, act) {
    const sim = p.sim;
    switch (act) {
      case P.ACTION.LEFT: sim.moveLeft(); break;
      case P.ACTION.RIGHT: sim.moveRight(); break;
      case P.ACTION.CW: sim.rotate(1); break;
      case P.ACTION.CCW: sim.rotate(-1); break;
      case P.ACTION.R180: sim.rotate(2); break;
      case P.ACTION.SOFT_ON: sim.softDrop(true); break;
      case P.ACTION.SOFT_OFF: sim.softDrop(false); break;
      case P.ACTION.HARD: sim.hardDrop(); break;
      case P.ACTION.HOLD: sim.holdPiece(0); break;
      case P.ACTION.HOLD2: sim.holdPiece(1); break;
    }
  }

  /** Client input packet: { actions: [[frame, action], ...] }. */
  onInput(id, msg) {
    const p = this.players.get(id);
    if (!p || !p.sim || p.eliminated || this.phase !== 'playing') return;
    if (!Array.isArray(msg.actions)) return;
    if (!p.pending) p.pending = new Map();

    const simFrame = p.sim.state.frame;
    const wallFrame = Math.floor((Date.now() - this.startedAt) / TICK_MS);
    for (const entry of msg.actions.slice(0, 240)) {
      if (!Array.isArray(entry)) continue;
      const [frame, action] = entry;
      if (typeof frame !== 'number' || typeof action !== 'string') continue;
      // Reject actions claiming to be from the future beyond tolerance
      // (speed-hack guard) — and schedule late ones for the next free frame.
      if (frame > wallFrame + P.MAX_FRAME_LEAD) continue;
      const at = Math.max(frame, simFrame + 1);
      if (!p.pending.has(at)) p.pending.set(at, []);
      p.pending.get(at).push(action);
    }
  }

  onPurchase(id, msg) {
    if (this.phase !== 'playing') return;
    this.executor.handlePurchase(id, msg);
  }

  // --- Eliminations ----------------------------------------------------------
  eliminate(id, reason) {
    const p = this.players.get(id);
    if (!p || p.eliminated) return;
    p.eliminated = true;
    p.placement = this.nextPlacement--;
    const alive = this.aliveIds();
    this.broadcast('eliminated', {
      id, name: p.name, reason, placement: p.placement, alive: alive.length,
    });
    this.checkMatchEnd();
  }

  aliveIds() {
    return Array.from(this.players.values())
      .filter((p) => p.inMatch && !p.eliminated)
      .map((p) => p.id);
  }

  checkMatchEnd() {
    if (this.phase !== 'playing') return;
    const alive = this.aliveIds();
    if (alive.length > 1) return;
    if (alive.length === 1) {
      const winner = this.players.get(alive[0]);
      winner.placement = 1;
      winner.eliminated = true;
    }
    this.endMatch();
  }

  endMatch() {
    this.phase = 'ended';
    this.stopLoop();
    const standings = Array.from(this.players.values())
      .map((p) => ({
        id: p.id, name: p.name, placement: p.placement || 99,
        score: p.sim ? p.sim.state.score : 0,
        lines: p.sim ? p.sim.state.lines : 0,
        earned: this.economy.balanceOf(p.id),
      }))
      .sort((a, b) => a.placement - b.placement);
    this.broadcast('match_end', { standings });

    // Reset to lobby so the group can immediately rematch.
    setTimeout(() => {
      if (this.phase !== 'ended') return;
      this.phase = 'lobby';
      this.frame = 0;
      for (const p of this.players.values()) {
        p.ready = false;
        p.inMatch = false;
        p.eliminated = false;
        p.sim = null;
        p.pending = null;
      }
      this.economy.wallets.clear();
      for (const p of this.players.values()) this.economy.register(p.id);
      this.executor = new PayloadExecutor(this, this.economy, this.catalog);
      this.broadcastLobby();
    }, 6000);
  }

  // --- Broadcasting ----------------------------------------------------------
  sendTo(id, type, payload) {
    const p = this.players.get(id);
    if (p && p.send) p.send(type, payload);
  }

  broadcast(type, payload) {
    for (const p of this.players.values()) if (p.send) p.send(type, payload);
  }

  broadcastLobby() {
    this.broadcast('lobby', {
      room: this.id,
      phase: this.phase,
      players: Array.from(this.players.values())
        .map((p) => ({ id: p.id, name: p.name, ready: !!p.ready })),
    });
  }

  /** Compact spectator view of every board (drives opponent mini-boards). */
  broadcastBoards() {
    const boards = [];
    for (const p of this.players.values()) {
      if (!p.inMatch || !p.sim) continue;
      const st = p.sim.state;
      boards.push({
        id: p.id,
        name: p.name,
        alive: !p.eliminated,
        level: st.level,
        lines: st.lines,
        wallet: this.economy.balanceOf(p.id),
        // Rows are packed as strings — small enough to send at 7.5 Hz.
        rows: st.matrix.slice(T.C.HIDDEN_ROWS).map((row) => row.map((c) => c || '.').join('')),
        effects: st.effects.map((e) => e.kind),
      });
    }
    this.broadcast('boards', { frame: this.frame, boards });
  }
}

module.exports = { Room };
