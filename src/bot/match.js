/* Bot Battle — a complete battle match played entirely client-side against an
 * AI opponent. No server, no network.
 *
 * It deliberately exposes the SAME surface as net/session.js (you, players,
 * catalog, wallet, boards, targetId, purchase(), cycleTarget(), …) and fires
 * the same callbacks, so the existing battle UI — shop panel, opponent rail,
 * attack feed, standings — drives it without a single change.
 *
 * Because there is no authoritative server here, this module *is* the referee:
 * it owns both wallets, validates purchases, routes abilities and garbage, and
 * decides the winner. That's fine for a local practice mode; online battles
 * still go through the real server.
 *
 * The bot plays with the shared AI (bot/ai.js) and buys abilities on its own,
 * so it uses every mechanic a human does. */
(function (T) {
  'use strict';

  /* Difficulty dials, tuned by simulation (see tests/bot.test.js):
   *   mistake  — chance of taking a second-rate placement (0 = optimal)
   *   actionEvery — frames between bot inputs; lower = faster hands
   *   buyEvery — frames between shop decisions
   *   aggression — 0..1 willingness to spend on attacks vs. save/self-heal */
  const DIFFICULTY = {
    easy:   { key: 'easy',   label: 'Easy',   botName: 'Bit',    mistake: 0.38, actionEvery: 16, buyEvery: 480, aggression: 0.25 },
    normal: { key: 'normal', label: 'Normal', botName: 'Byte',   mistake: 0.20, actionEvery: 9,  buyEvery: 300, aggression: 0.5 },
    hard:   { key: 'hard',   label: 'Hard',   botName: 'Nibble', mistake: 0.08, actionEvery: 5,  buyEvery: 180, aggression: 0.8 },
    insane: { key: 'insane', label: 'Insane', botName: 'K.O.',   mistake: 0.0,  actionEvery: 3,  buyEvery: 110, aggression: 1.0 },
  };

  const YOU = 'you', BOT = 'bot';
  const EFFECT_DELAY = 30;          // ~500ms warning window, same as the server
  const BOARD_EVERY = 8;            // board broadcast cadence (~7.5 Hz)

  function BotMatch(opts) {
    opts = opts || {};
    const diff = DIFFICULTY[opts.difficulty] || DIFFICULTY.normal;
    const cBase = opts.cBase || 100;
    const PAYOUT = T.Catalog.PAYOUT_MULTIPLIER;

    /* The player's equipped loadout limits what THEY can buy mid-match; the
     * bot always has the full kit so it stays a real opponent. */
    const catalog = T.Catalog.buildCatalog(cBase);          // bot's full catalog
    const equipped = Array.isArray(opts.abilities) && opts.abilities.length
      ? opts.abilities.slice()
      : Array.from(catalog.keys());
    const playerCatalog = new Map(
      Array.from(catalog.entries()).filter(([id]) => equipped.includes(id)));

    const players = [
      { id: YOU, name: opts.playerName || 'You' },
      { id: BOT, name: diff.botName },
    ];

    let playerGame = null, botGame = null;
    let frame = 0, phase = 'idle';
    let nextPlacement = 2, effectId = 1;
    const wallets = { [YOU]: 0, [BOT]: 0 };
    const cooldownUntil = new Map();      // `${who}:${ability}` → frame
    const owned = new Set();
    const eliminated = { [YOU]: false, [BOT]: false };
    const placements = {};

    // Bot brain state.
    let plan = null, planFor = null, actTimer = 0, buyTimer = 0;
    let botBlindUntil = 0;                // frame until which the bot "can't see"

    const self = {
      active: false,
      you: YOU,
      players,
      catalog: T.Catalog.catalogForClient(playerCatalog),
      cBase,
      wallet: 0,
      game: null,
      boards: [],
      targetId: BOT,                      // only ever one opponent
      standings: null,
      eliminated: false,
      placement: null,
      difficulty: diff,
      isLocal: true,
    };

    // --- helpers -------------------------------------------------------------
    const gameOf = (id) => (id === YOU ? playerGame : botGame);
    const nameOf = (id) => (players.find((p) => p.id === id) || {}).name || id;
    const alive = (id) => !eliminated[id] && phase === 'playing';

    function credit(id, amount, cause) {
      wallets[id] += amount;
      if (id === YOU) {
        self.wallet = wallets[YOU];
        if (opts.onWallet) opts.onWallet({ balance: wallets[YOU], delta: amount, cause });
      }
    }

    /* Single referee path for BOTH the player and the bot, so the bot is held
     * to exactly the same rules (funds, cooldowns, once-per-match, targeting). */
    function tryPurchase(buyerId, abilityId, nonce) {
      const entry = catalog.get(abilityId);
      const reject = (reason) => {
        if (buyerId === YOU && opts.onPurchaseResult) {
          opts.onPurchaseResult({ nonce, ok: false, reason, balance: wallets[YOU] });
        }
        return false;
      };
      if (!entry) return reject('unknown_ability');
      if (!alive(buyerId)) return reject('not_in_match');

      const key = `${buyerId}:${abilityId}`;
      if ((cooldownUntil.get(key) || 0) > frame) return reject('on_cooldown');
      if (entry.oncePerMatch && owned.has(key)) return reject('already_owned');

      const targetId = entry.category === 'self' ? buyerId : (buyerId === YOU ? BOT : YOU);
      if (!alive(targetId)) return reject('invalid_target');
      if (wallets[buyerId] < entry.cost) return reject('insufficient_funds');

      wallets[buyerId] -= entry.cost;
      if (buyerId === YOU) {
        self.wallet = wallets[YOU];
        if (opts.onWallet) opts.onWallet({ balance: wallets[YOU], delta: -entry.cost, cause: 'purchase' });
      }
      if (entry.cooldownFrames > 0) cooldownUntil.set(key, frame + entry.cooldownFrames);
      if (entry.oncePerMatch) owned.add(key);

      const target = gameOf(targetId);
      const atFrame = target.state.frame + EFFECT_DELAY;
      const data = applyEffect(abilityId, targetId, atFrame);

      if (buyerId === YOU && opts.onPurchaseResult) {
        opts.onPurchaseResult({ nonce, ok: true, balance: wallets[YOU] });
      }
      if (opts.onEffect) {
        opts.onEffect({
          effectId: effectId++, abilityId, sourceId: buyerId, targetId, atFrame,
          sourceName: nameOf(buyerId), targetName: nameOf(targetId), data,
        });
      }
      return true;
    }

    /* Maps an ability onto the target's simulation. Identical semantics to the
     * server's PayloadExecutor. */
    function applyEffect(abilityId, targetId, atFrame) {
      const g = gameOf(targetId);
      switch (abilityId) {
        case 'line_excavator':
          g.scheduleEffect({ kind: 'clear_bottom_row', atFrame });
          return undefined;
        case 'gravity_dampener':
          g.scheduleEffect({ kind: 'gravity_scale', scale: 0.7, atFrame, durationFrames: 600 });
          return undefined;
        case 'grid_expansion':
          g.scheduleEffect({ kind: 'hold_slots', slots: 2, atFrame });
          return undefined;
        case 'input_inversion':
          g.scheduleEffect({ kind: 'invert_lr', atFrame, durationFrames: 180 });
          return undefined;
        case 'garbage_nuke': {
          const holeColumn = Math.floor(Math.random() * T.C.COLS);
          g.scheduleEffect({ kind: 'garbage', rows: 4, holeColumn, atFrame });
          return { holeColumn };
        }
        case 'queue_blind':
          // UI-only for the human. The bot has no screen to black out, so we
          // model it as "flying blind": its placement quality drops while the
          // effect lasts, which keeps the ability meaningful in both directions.
          if (targetId === YOU) self.queueBlindUntil = performance.now() + 5000;
          else botBlindUntil = frame + 300;
          return { durationFrames: 300 };
        default:
          return undefined;
      }
    }

    // --- bot brain -----------------------------------------------------------
    function botPlay() {
      const st = botGame.state;
      if (st.phase !== 'falling' || !st.active) return;
      const p = st.active;
      if (planFor !== p) {
        const blinded = frame < botBlindUntil;
        plan = T.Ai.bestPlacement(st.matrix, p.type, diff.mistake + (blinded ? 0.35 : 0));
        planFor = p;
      }
      if (!plan) { botGame.hardDrop(); return; }
      if (p.rot !== plan.rot) { botGame.rotate(1); return; }
      if (p.x < plan.x) { botGame.moveRight(); return; }
      if (p.x > plan.x) { botGame.moveLeft(); return; }
      botGame.hardDrop();
    }

    /* Shop decisions: survive first, then attack with whatever is left. */
    function botShop() {
      if (!alive(BOT)) return;
      const myDanger = T.Ai.danger(botGame.state.matrix);
      const theirDanger = playerGame ? T.Ai.danger(playerGame.state.matrix) : 0;
      const cash = wallets[BOT];
      const afford = (id) => cash >= catalog.get(id).cost;

      // 1. Self-preservation when the stack gets high.
      if (myDanger > 0.55 && afford('line_excavator') && tryPurchase(BOT, 'line_excavator')) return;
      if (myDanger > 0.45 && afford('gravity_dampener') && tryPurchase(BOT, 'gravity_dampener')) return;

      // 2. Long-term value once comfortably rich.
      if (cash >= catalog.get('grid_expansion').cost * 1.5 && myDanger < 0.4 &&
          !owned.has(`${BOT}:grid_expansion`) && tryPurchase(BOT, 'grid_expansion')) return;

      // 3. Attack — the more aggressive the difficulty, the freer it spends.
      if (Math.random() > diff.aggression) return;
      // Kick them while they're down: nuke is worth most when they're already high.
      if (afford('garbage_nuke') && (theirDanger > 0.3 || Math.random() < 0.5) &&
          tryPurchase(BOT, 'garbage_nuke')) return;
      if (afford('input_inversion') && tryPurchase(BOT, 'input_inversion')) return;
      if (afford('queue_blind') && tryPurchase(BOT, 'queue_blind')) return;
    }

    // --- match lifecycle -----------------------------------------------------
    function eliminate(id, reason) {
      if (eliminated[id] || phase !== 'playing') return;
      eliminated[id] = true;
      placements[id] = nextPlacement--;
      const remaining = [YOU, BOT].filter((p) => !eliminated[p]);
      if (id === YOU) { self.eliminated = true; self.placement = placements[id]; self.active = false; }
      if (opts.onEliminated) {
        opts.onEliminated({ id, name: nameOf(id), reason, placement: placements[id], alive: remaining.length });
      }
      if (remaining.length <= 1) {
        if (remaining.length === 1) placements[remaining[0]] = 1;
        endMatch();
      }
    }

    function endMatch() {
      phase = 'ended';
      self.active = false;
      const standings = [YOU, BOT].map((id) => ({
        id, name: nameOf(id), placement: placements[id] || 99,
        score: gameOf(id) ? gameOf(id).state.score : 0,
        lines: gameOf(id) ? gameOf(id).state.lines : 0,
        earned: wallets[id],
      })).sort((a, b) => a.placement - b.placement);
      self.standings = standings;
      // Meta reward: coins for lines cleared, bonus for the win.
      if (opts.onCoins) {
        const me = standings.find((s2) => s2.id === YOU);
        if (me) opts.onCoins(me.lines * 6 + (me.placement === 1 ? 150 : 30));
      }
      if (opts.onMatchEnd) opts.onMatchEnd({ standings });
    }

    function boardsPayload() {
      const out = [];
      for (const p of players) {
        const g = gameOf(p.id);
        if (!g) continue;
        const st = g.state;
        out.push({
          id: p.id, name: p.name, alive: !eliminated[p.id],
          level: st.level, lines: st.lines, wallet: wallets[p.id],
          rows: st.matrix.slice(T.C.HIDDEN_ROWS).map((r) => r.map((c) => c || '.').join('')),
          effects: st.effects.map((e) => e.kind),
        });
      }
      return out;
    }

    function beginMatch() {
      frame = 0;
      phase = 'playing';
      nextPlacement = 2;
      wallets[YOU] = 0; wallets[BOT] = 0;
      self.wallet = 0; self.eliminated = false; self.placement = null; self.standings = null;
      self.queueBlindUntil = 0;
      cooldownUntil.clear(); owned.clear();
      eliminated[YOU] = false; eliminated[BOT] = false;
      plan = null; planFor = null; actTimer = 0; buyTimer = diff.buyEvery;
      botBlindUntil = 0;

      playerGame = T.Game({ seed: (Math.random() * 0xffffffff) >>> 0, levelMode: 'timed' });
      botGame = T.Game({ seed: (Math.random() * 0xffffffff) >>> 0, levelMode: 'timed' });
      self.game = playerGame;
      self.active = true;

      playerGame.events.on('clear', (e) => { if (e.lines) credit(YOU, PAYOUT[e.lines] * cBase, 'clear'); });
      botGame.events.on('clear', (e) => { if (e.lines) credit(BOT, PAYOUT[e.lines] * cBase, 'clear'); });
      playerGame.events.on('gameover', () => eliminate(YOU, 'topout'));
      botGame.events.on('gameover', () => eliminate(BOT, 'topout'));

      if (opts.onMatchStart) {
        opts.onMatchStart({
          you: YOU, players, cBase, catalog: self.catalog,
          wallet: 0, difficulty: diff.key,
        }, playerGame, playerGame);
      }
    }

    // --- public API (mirrors net/session.js) ---------------------------------
    self.start = function () {
      phase = 'countdown';
      if (opts.onCountdown) opts.onCountdown({ seconds: 3 });
      setTimeout(() => { if (phase === 'countdown') beginMatch(); }, 3200);
    };

    /* Driven once per frame from the main loop, right after the player's game
     * steps. The player's own game is stepped by the loop, not here. */
    self.stepLocal = function () {
      if (phase !== 'playing') return;
      frame++;

      if (alive(BOT)) {
        if (--actTimer <= 0) { botPlay(); actTimer = diff.actionEvery; }
        if (--buyTimer <= 0) { botShop(); buyTimer = diff.buyEvery; }
        botGame.step();
      }

      if (frame % BOARD_EVERY === 0) {
        self.boards = boardsPayload();
        if (opts.onBoards) opts.onBoards({ frame, boards: self.boards });
      }
    };

    self.purchase = function (abilityId) {
      const item = playerCatalog.get(abilityId);   // equipped-only for the human
      if (!item) return { ok: false, reason: 'unknown_ability' };
      const nonce = 'n' + (effectId) + Math.random().toString(36).slice(2, 6);
      tryPurchase(YOU, abilityId, nonce);
      return { ok: true, nonce, cost: item.cost };
    };

    self.cycleTarget = function () { return (self.targetId = BOT); };
    self.isQueueBlinded = function () { return performance.now() < (self.queueBlindUntil || 0); };
    self.nameOf = nameOf;
    self.quit = function () { phase = 'ended'; self.active = false; };

    return self;
  }

  BotMatch.DIFFICULTY = DIFFICULTY;
  T.BotMatch = BotMatch;
})(globalThis.Tetris = globalThis.Tetris || {});
