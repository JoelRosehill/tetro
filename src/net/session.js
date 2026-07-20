/* BattleSession — the client half of a multiplayer match.
 *
 * Runs a LOCAL sim seeded by the server and streams every action to it. The
 * local sim is a prediction; the server runs the identical deterministic core
 * and its result is authoritative. Because both start from the same seed and
 * replay the same actions at the same frames, they stay in lockstep without
 * rollback.
 *
 * Effects arrive with an absolute activation frame in the near future, so the
 * local sim and the server sim apply sabotage on the same tick. */
(function (T) {
  'use strict';

  function BattleSession(opts) {
    const net = opts.net;
    const P = T.Protocol;

    const self = {
      active: false,
      you: null,
      players: [],          // [{id, name}]
      catalog: [],
      cBase: 100,
      wallet: 0,
      game: null,
      boards: [],           // latest opponent snapshots
      targetId: null,       // currently selected attack target
      queueBlindUntil: 0,   // performance.now() ms — UI-only effect
      standings: null,
      eliminated: false,
      placement: null,
    };

    // --- Outgoing: mirror every local action to the server ------------------
    function stamp(action) {
      if (!self.game || !self.active) return;
      net.queueAction(self.game.state.frame, action);
    }

    /* Wrap a Game so every input is also streamed. The wrapper is what the
     * input handler and UI talk to. */
    function wrapGame(game) {
      return {
        state: game.state,
        events: game.events,
        step: game.step,
        snapshot: game.snapshot,
        ghostY: game.ghostY,
        view: game.view,
        cellsOf: game.cellsOf,
        scheduleEffect: game.scheduleEffect,
        moveLeft() { if (game.moveLeft()) { stamp(P.ACTION.LEFT); return true; } stamp(P.ACTION.LEFT); return false; },
        moveRight() { if (game.moveRight()) { stamp(P.ACTION.RIGHT); return true; } stamp(P.ACTION.RIGHT); return false; },
        rotate(dir) {
          const a = dir === 1 ? P.ACTION.CW : dir === -1 ? P.ACTION.CCW : P.ACTION.R180;
          const ok = game.rotate(dir);
          stamp(a);
          return ok;
        },
        softDrop(on) {
          if (self._soft !== on) {
            self._soft = on;
            stamp(on ? P.ACTION.SOFT_ON : P.ACTION.SOFT_OFF);
          }
          game.softDrop(on);
        },
        hardDrop() { const ok = game.hardDrop(); stamp(P.ACTION.HARD); return ok; },
        holdPiece(slot) {
          const ok = game.holdPiece(slot);
          stamp(slot === 1 ? P.ACTION.HOLD2 : P.ACTION.HOLD);
          return ok;
        },
        receiveGarbage: game.receiveGarbage,
      };
    }

    // --- Incoming server messages ------------------------------------------
    net.on('welcome', (p) => { self.you = p.id; });

    net.on('lobby', (p) => {
      self.players = p.players;
      if (opts.onLobby) opts.onLobby(p);
    });

    net.on('countdown', (p) => {
      if (opts.onCountdown) opts.onCountdown(p);
    });

    net.on('match_start', (p) => {
      self.you = p.you;
      self.players = p.players;
      self.catalog = p.catalog;
      self.cBase = p.cBase;
      self.wallet = p.wallet || 0;
      self.eliminated = false;
      self.placement = null;
      self.standings = null;
      self.boards = [];
      self.queueBlindUntil = 0;
      self._soft = false;
      // Same seed the server used: our prediction starts identical.
      const raw = T.Game({ seed: p.seed, levelMode: 'timed' });
      self.game = wrapGame(raw);
      self.active = true;
      // Default target: first opponent.
      const others = p.players.filter((x) => x.id !== p.you);
      self.targetId = others.length ? others[0].id : null;
      if (opts.onMatchStart) opts.onMatchStart(p, self.game, raw);
    });

    net.on('wallet', (p) => {
      self.wallet = p.balance;
      if (opts.onWallet) opts.onWallet(p);
    });

    net.on('purchase_result', (p) => {
      if (typeof p.balance === 'number') self.wallet = p.balance;
      if (opts.onPurchaseResult) opts.onPurchaseResult(p);
    });

    /* Sim effect meant for us: schedule it at the server's activation frame so
     * our prediction and the server's replay diverge by nothing. If the notice
     * arrived late, the sim applies it on the next processed frame. */
    net.on('effect_apply', (eff) => {
      if (!self.game) return;
      self.game.scheduleEffect(eff);
    });

    /* Broadcast of every activation — drives banners, sounds, and the UI-only
     * Queue Blind. */
    net.on('effect', (p) => {
      if (p.targetId === self.you && p.abilityId === 'queue_blind') {
        const ms = ((p.data && p.data.durationFrames) || 300) / 60 * 1000;
        self.queueBlindUntil = performance.now() + ms;
      }
      if (opts.onEffect) opts.onEffect(p);
    });

    net.on('boards', (p) => {
      self.boards = p.boards;
      if (opts.onBoards) opts.onBoards(p);
    });

    net.on('eliminated', (p) => {
      if (p.id === self.you) {
        self.eliminated = true;
        self.placement = p.placement;
        self.active = false;
      }
      if (opts.onEliminated) opts.onEliminated(p);
    });

    net.on('match_end', (p) => {
      self.active = false;
      self.standings = p.standings;
      if (opts.onMatchEnd) opts.onMatchEnd(p);
    });

    net.on('__disconnected', () => {
      self.active = false;
      if (opts.onDisconnect) opts.onDisconnect();
    });

    // --- Public helpers ------------------------------------------------------
    self.purchase = function (abilityId) {
      const item = self.catalog.find((a) => a.id === abilityId);
      if (!item) return { ok: false, reason: 'unknown_ability' };
      const nonce = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const payload = { nonce, abilityId };
      if (item.category === 'attack') {
        if (!self.targetId) return { ok: false, reason: 'invalid_target' };
        payload.targetId = self.targetId;
      }
      net.send('purchase', payload);
      return { ok: true, nonce, cost: item.cost };
    };

    self.cycleTarget = function () {
      const others = self.boards.length
        ? self.boards.filter((b) => b.id !== self.you && b.alive).map((b) => b.id)
        : self.players.filter((p) => p.id !== self.you).map((p) => p.id);
      if (others.length === 0) { self.targetId = null; return null; }
      const i = others.indexOf(self.targetId);
      self.targetId = others[(i + 1) % others.length];
      return self.targetId;
    };

    self.isQueueBlinded = function () {
      return performance.now() < self.queueBlindUntil;
    };

    self.nameOf = function (id) {
      const p = self.players.find((x) => x.id === id);
      return p ? p.name : id;
    };

    return self;
  }

  T.BattleSession = BattleSession;
})(globalThis.Tetris = globalThis.Tetris || {});
