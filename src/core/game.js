/* The game simulation. Deterministic and render-free:
 *   same seed + same action sequence at the same frames  =>  same state.
 * All outside communication happens through the event emitter. This is the
 * contract that makes future multiplayer possible (see src/net/protocol.js):
 * a server hands every player a seed, clients exchange (frame, action) pairs,
 * and any client can re-simulate any opponent's board.
 *
 * Rules: SRS + wall kicks, 7-bag, hold, 5-piece preview, guideline gravity,
 * 500ms lock delay with 15 move-resets, T-spins (3-corner), back-to-back,
 * combos, perfect clears, garbage API (unused in single player). */
(function (T) {
  'use strict';

  function Game(opts) {
    // levelMode 'lines' (single player: level from lines cleared) or 'timed'
    // (battle mode: level is a pure function of the frame — the shared ramp).
    const cfg = Object.assign({ seed: 1, startLevel: 1, levelMode: 'lines' }, opts);
    const K = T.C;
    const B = T.Board;

    const events = T.Emitter();
    const bag = T.SevenBag(cfg.seed);

    const state = {
      seed: cfg.seed,
      frame: 0,
      matrix: B.create(K.ROWS, K.COLS),
      queue: [],
      active: null,
      hold: null,
      hold2: null,               // second slot, unlocked by the Grid Expansion ability
      holdSlots: 1,
      canHold: true,
      effects: [],               // active timed modifiers [{kind, until, data}]
      phase: 'falling',          // 'falling' | 'clearing' | 'over'
      clearingRows: [],
      clearTimer: 0,
      clearTotal: K.CLEAR_FRAMES,
      score: 0,
      lines: 0,
      level: cfg.startLevel,
      startLevel: cfg.startLevel,
      combo: -1,
      b2b: -1,
      pendingGarbage: 0,
      overReason: null,
      stats: {
        pieces: 0, holds: 0, tetrises: 0, tspins: 0,
        maxCombo: 0, attack: 0, perfectClears: 0,
      },
    };

    // Per-piece transient state (not part of the serialized snapshot).
    let gravityAcc = 0;
    let softDropping = false;
    let lockTimer = 0;
    let lockResets = 0;
    let lowestY = 0;
    let lastRotation = null;     // { kick } — null once the piece moves/falls
    let pendingEffects = [];     // scheduled sim effects [{kind, atFrame, ...}]

    function refillQueue() {
      while (state.queue.length < 7) state.queue.push(bag.next());
    }

    function cellsOf(p) {
      return K.PIECES[p.type].rots[p.rot];
    }

    function collides(p, dx, dy, rot) {
      const r = rot === undefined ? p.rot : rot;
      return B.collides(state.matrix, K.PIECES[p.type].rots[r], p.x + dx, p.y + dy);
    }

    function grounded() {
      return state.active !== null && collides(state.active, 0, 1);
    }

    function spawn(forcedType) {
      refillQueue();
      const type = forcedType !== undefined ? forcedType : state.queue.shift();
      refillQueue();
      const p = { type, rot: 0, x: K.SPAWN_X, y: K.SPAWN_Y };
      if (collides(p, 0, 0)) {
        p.y -= 1;                 // one row of leniency before block-out
        if (collides(p, 0, 0)) return gameOver('blockout');
      }
      state.active = p;
      gravityAcc = 0;
      lockTimer = 0;
      lockResets = 0;
      lowestY = p.y;
      lastRotation = null;
      events.emit('spawn', { type });
    }

    function gameOver(reason) {
      state.phase = 'over';
      state.overReason = reason;
      state.active = null;
      events.emit('gameover', { reason, state: snapshot() });
    }

    /* Lock-delay bookkeeping shared by move + rotate while grounded. */
    function touchLockReset() {
      if (grounded()) {
        if (lockResets < K.MAX_LOCK_RESETS) {
          lockResets++;
          lockTimer = 0;
        }
      } else {
        lockTimer = 0;
      }
    }

    // --- T-spin detection (3-corner rule) ----------------------------------
    function detectTspin() {
      const p = state.active;
      if (!p || p.type !== 'T' || !lastRotation) return null;
      const corners = [[0, 0], [2, 0], [0, 2], [2, 2]];
      const frontByRot = { 0: [0, 1], 1: [1, 3], 2: [2, 3], 3: [0, 2] };
      const occ = corners.map(([cx, cy]) => {
        const x = p.x + cx, y = p.y + cy;
        if (x < 0 || x >= K.COLS || y < 0 || y >= K.ROWS) return true;
        return state.matrix[y][x] !== 0;
      });
      const total = occ.filter(Boolean).length;
      if (total < 3) return null;
      const front = frontByRot[p.rot];
      const fullFront = occ[front[0]] && occ[front[1]];
      if (fullFront || lastRotation.kick === 4) return 'full';
      return 'mini';
    }

    // --- Locking & clearing --------------------------------------------------
    function lock() {
      const p = state.active;
      const tspin = detectTspin();
      const cells = cellsOf(p);
      B.merge(state.matrix, cells, p.x, p.y, p.type);
      state.stats.pieces++;
      state.canHold = true;

      // Lock-out: the whole piece settled above the visible field.
      if (cells.every(([, cy]) => p.y + cy < K.HIDDEN_ROWS)) {
        events.emit('lock', { type: p.type });
        return gameOver('lockout');
      }

      const rows = B.fullRows(state.matrix);
      events.emit('lock', {
        type: p.type,
        cells: cells.map(([cx, cy]) => [p.x + cx, p.y + cy]),
      });
      state.active = null;

      if (rows.length > 0) {
        startClear(rows, tspin);
      } else {
        state.combo = -1;
        if (tspin) scoreTspinNoLines(tspin);
        if (state.pendingGarbage > 0) applyGarbage();
        if (state.phase !== 'over') spawn();
      }
    }

    function scoreTspinNoLines(kind) {
      const K2 = K.SCORE;
      const base = kind === 'full' ? K2.tspin[0] : K2.tspinMini[0];
      const points = base * state.level;
      state.score += points;
      state.stats.tspins++;
      events.emit('clear', {
        lines: 0, rows: [], tspin: kind, b2b: false, combo: -1,
        points, attack: 0, perfect: false, level: state.level,
      });
    }

    function startClear(rows, tspin) {
      const S = K.SCORE, A = K.ATTACK;
      const n = rows.length;

      state.combo++;
      state.stats.maxCombo = Math.max(state.stats.maxCombo, state.combo);

      const b2bEligible = n === 4 || tspin !== null;
      const b2bActive = b2bEligible && state.b2b >= 0;
      state.b2b = b2bEligible ? state.b2b + 1 : -1;

      let base;
      if (tspin === 'full') base = S.tspin[n];
      else if (tspin === 'mini') base = S.tspinMini[Math.min(n, 2)];
      else base = S.normal[n];

      // Perfect clear check on a copy (rows are visually collapsed later).
      const probe = B.clone(state.matrix);
      B.clearRows(probe, rows);
      const perfect = B.isEmpty(probe);

      let points = Math.floor(base * (b2bActive ? S.b2bMultiplier : 1)) * state.level;
      if (state.combo > 0) points += S.comboBase * state.combo * state.level;
      if (perfect) points += S.perfect[n] * state.level;
      state.score += points;

      let attack = tspin ? A.tspin[n] : A.normal[n];
      if (b2bActive) attack += A.b2bBonus;
      attack += A.combo[Math.min(state.combo < 0 ? 0 : state.combo, A.combo.length - 1)];
      if (perfect) attack += A.perfectBonus;
      state.stats.attack += attack;

      if (n === 4) state.stats.tetrises++;
      if (tspin) state.stats.tspins++;
      if (perfect) state.stats.perfectClears++;

      const prevLevel = state.level;
      state.lines += n;
      if (cfg.levelMode === 'lines') {
        state.level = state.startLevel + Math.floor(state.lines / K.LINES_PER_LEVEL);
      }

      state.phase = 'clearing';
      state.clearingRows = rows;
      state.clearTimer = K.CLEAR_FRAMES;

      events.emit('clear', {
        lines: n, rows: rows.slice(), tspin, b2b: b2bActive,
        combo: state.combo, points, attack, perfect, level: state.level,
      });
      if (state.level > prevLevel) events.emit('levelup', { level: state.level });
    }

    function finishClear() {
      T.Board.clearRows(state.matrix, state.clearingRows);
      state.clearingRows = [];
      state.phase = 'falling';
      if (state.pendingGarbage > 0) applyGarbage();
      if (state.phase !== 'over') spawn();
    }

    function applyGarbage() {
      const count = state.pendingGarbage;
      state.pendingGarbage = 0;
      const hole = bag.int(K.COLS);
      const topped = T.Board.addGarbage(state.matrix, count, hole);
      events.emit('garbage', { count });
      if (topped) gameOver('garbage');
    }

    // --- Sim effects (battle mode sabotage/upgrades) -------------------------
    // Effects are scheduled at an absolute frame and applied inside step(), so
    // a client predicting its own board and the server replaying it stay
    // byte-identical as long as they schedule the same effects (which the
    // server guarantees by picking the activation frame — see net/protocol.js).

    function effectActive(kind) {
      for (const e of state.effects) if (e.kind === kind) return e;
      return null;
    }

    function scheduleEffect(eff) {
      pendingEffects.push(eff);
    }

    /* Board-mutating effects wait for the 'falling' phase (injecting rows
     * while clearingRows indexes are live would corrupt the collapse). */
    function processPendingEffects() {
      if (pendingEffects.length === 0) return;
      const rest = [];
      for (const eff of pendingEffects) {
        if (eff.atFrame > state.frame) { rest.push(eff); continue; }
        const needsBoard = eff.kind === 'garbage' || eff.kind === 'clear_bottom_row';
        if (needsBoard && state.phase !== 'falling') { rest.push(eff); continue; }
        applyEffectNow(eff);
        if (state.phase === 'over') break;
      }
      pendingEffects = rest;
    }

    function nudgeActiveUp() {
      const p = state.active;
      if (!p) return;
      let tries = 4;
      while (tries-- > 0 && collides(p, 0, 0)) p.y--;
      if (collides(p, 0, 0)) gameOver('blockout');
    }

    function applyEffectNow(eff) {
      switch (eff.kind) {
        case 'gravity_scale':
          state.effects.push({ kind: eff.kind, until: state.frame + eff.durationFrames, data: { scale: eff.scale } });
          break;
        case 'invert_lr':
          state.effects.push({ kind: eff.kind, until: state.frame + eff.durationFrames, data: {} });
          break;
        case 'hold_slots':
          state.holdSlots = eff.slots;
          break;
        case 'clear_bottom_row': {
          state.matrix.splice(K.ROWS - 1, 1);
          state.matrix.unshift(new Array(K.COLS).fill(0));
          nudgeActiveUp();
          break;
        }
        case 'garbage': {
          const topped = T.Board.addGarbage(state.matrix, eff.rows, eff.holeColumn);
          nudgeActiveUp();
          events.emit('garbage', { count: eff.rows });
          if (topped) return gameOver('garbage');
          break;
        }
      }
      events.emit('effect', eff);
    }

    function expireEffects() {
      if (state.effects.length === 0) return;
      state.effects = state.effects.filter((e) => e.until === undefined || e.until > state.frame);
    }

    // --- Public input API ----------------------------------------------------
    function move(dx) {
      const p = state.active;
      if (!p || state.phase !== 'falling') return false;
      // Input Inversion lives in the sim (not the DOM) so the victim's own
      // prediction and the server replay flip the same inputs identically.
      if (effectActive('invert_lr')) dx = -dx;
      if (collides(p, dx, 0)) return false;
      p.x += dx;
      lastRotation = null;
      touchLockReset();
      events.emit('move', { dx });
      return true;
    }

    function rotate(dir) {
      const p = state.active;
      if (!p || state.phase !== 'falling') return false;
      const from = p.rot;
      const to = (p.rot + dir + 4) % 4;
      let table;
      if (dir === 2 || dir === -2) table = K.KICKS_180;
      else if (p.type === 'I') table = K.KICKS_I;
      else if (p.type === 'O') table = { [`${from}>${to}`]: [[0, 0]] };
      else table = K.KICKS_JLSTZ;
      const kicks = table[`${from}>${to}`] || [[0, 0]];
      for (let i = 0; i < kicks.length; i++) {
        const [dx, dy] = kicks[i];
        if (!collides(p, dx, dy, to)) {
          p.rot = to;
          p.x += dx;
          p.y += dy;
          lastRotation = { kick: i };
          touchLockReset();
          events.emit('rotate', { dir, kick: i });
          return true;
        }
      }
      return false;
    }

    function softDrop(on) {
      softDropping = !!on;
    }

    function hardDrop() {
      const p = state.active;
      if (!p || state.phase !== 'falling') return false;
      let dist = 0;
      while (!collides(p, 0, dist + 1)) dist++;
      p.y += dist;
      if (dist > 0) lastRotation = null;
      state.score += dist * K.SCORE.hardDropPerCell;
      events.emit('harddrop', { dist, x: p.x, type: p.type, rot: p.rot, y: p.y });
      lock();
      return true;
    }

    /* slot 0 = classic hold; slot 1 exists once Grid Expansion is bought.
     * One hold action per spawned piece, shared across slots. */
    function holdPiece(slot) {
      const s = slot === 1 ? 1 : 0;
      if (s === 1 && state.holdSlots < 2) return false;
      if (!state.canHold || !state.active || state.phase !== 'falling') return false;
      const cur = state.active.type;
      const swap = s === 1 ? state.hold2 : state.hold;
      if (s === 1) state.hold2 = cur;
      else state.hold = cur;
      state.canHold = false;
      state.stats.holds++;
      if (swap) spawn(swap);
      else spawn();
      events.emit('hold', { held: cur, slot: s, got: state.active ? state.active.type : null });
      return true;
    }

    function receiveGarbage(count) {
      state.pendingGarbage += count;
      events.emit('garbageQueued', { pending: state.pendingGarbage });
    }

    // --- Per-frame step (fixed 60 Hz) ----------------------------------------
    function step() {
      if (state.phase === 'over') return;
      state.frame++;

      // Battle mode: the level (and therefore gravity) is a pure function of
      // the frame — every player in the match rides the same ramp.
      if (cfg.levelMode === 'timed') {
        const ramp = 1 + Math.floor(state.frame / K.RAMP_FRAMES_PER_LEVEL);
        if (ramp > state.level) {
          state.level = ramp;
          events.emit('levelup', { level: ramp });
        }
      }

      expireEffects();
      processPendingEffects();
      if (state.phase === 'over') return;

      if (state.phase === 'clearing') {
        state.clearTimer--;
        if (state.clearTimer <= 0) finishClear();
        return;
      }

      let p = state.active;
      if (!p) {
        spawn();          // first piece of the game (lazy so a countdown can
        return;           // show an empty board before play starts)
      }

      if (grounded()) {
        gravityAcc = 0;
        lockTimer++;
        if (lockTimer >= K.LOCK_DELAY_FRAMES) lock();
        return;
      }

      let rowsPerFrame = 1 / (K.gravitySeconds(state.level) * K.FPS);
      const damp = effectActive('gravity_scale');
      if (damp) rowsPerFrame *= damp.data.scale;
      gravityAcc += softDropping ? Math.max(rowsPerFrame * K.SOFT_DROP_FACTOR, 0.34) : rowsPerFrame;

      while (gravityAcc >= 1 && state.active) {
        gravityAcc -= 1;
        if (!collides(p, 0, 1)) {
          p.y++;
          lastRotation = null;
          lockTimer = 0;
          if (p.y > lowestY) {
            lowestY = p.y;
            lockResets = 0;
          }
          if (softDropping) {
            state.score += K.SCORE.softDropPerCell;
            events.emit('softdrop', {});
          }
        } else {
          gravityAcc = 0;
          break;
        }
      }
    }

    // --- Views ---------------------------------------------------------------
    function ghostY() {
      const p = state.active;
      if (!p) return null;
      let d = 0;
      while (!collides(p, 0, d + 1)) d++;
      return p.y + d;
    }

    /* JSON-able snapshot — future spectating / reconnect (net/protocol.js). */
    function snapshot() {
      return {
        matrix: T.Board.clone(state.matrix),
        active: state.active ? Object.assign({}, state.active) : null,
        hold: state.hold,
        hold2: state.hold2,
        holdSlots: state.holdSlots,
        effects: state.effects.map((e) => ({ kind: e.kind, until: e.until })),
        next: state.queue.slice(0, 5),
        score: state.score,
        lines: state.lines,
        level: state.level,
        combo: state.combo,
        b2b: state.b2b,
        phase: state.phase,
      };
    }

    /* --- Render-only views -------------------------------------------------
     * These READ transient state and never mutate it, so they cannot affect
     * determinism. The renderer uses them to draw between grid cells; the
     * simulation itself remains strictly integer-celled. */
    const view = {
      /* Fractional progress toward the next row, 0..1 — lets the renderer
       * glide the active piece instead of snapping it row to row. */
      dropProgress: () => (state.phase === 'falling' && !grounded() ? Math.min(gravityAcc, 1) : 0),
      /* 0..1 how far into the lock delay a grounded piece is. */
      lockProgress: () => (grounded() ? Math.min(lockTimer / K.LOCK_DELAY_FRAMES, 1) : 0),
      isGrounded: () => grounded(),
      isSoftDropping: () => softDropping,
      /* Rows per frame after effects — drives speed-reactive motion. */
      fallSpeed: () => {
        let r = 1 / (K.gravitySeconds(state.level) * K.FPS);
        const damp = effectActive('gravity_scale');
        if (damp) r *= damp.data.scale;
        return softDropping ? Math.max(r * K.SOFT_DROP_FACTOR, 0.34) : r;
      },
    };

    return {
      state, events, step, snapshot, ghostY, view,
      moveLeft: () => move(-1),
      moveRight: () => move(1),
      rotate, softDrop, hardDrop, holdPiece, receiveGarbage,
      scheduleEffect,            // battle mode: sabotage/upgrade payloads
      cellsOf: (type, rot) => T.C.PIECES[type].rots[rot],
    };
  }

  T.Game = Game;
})(globalThis.Tetris = globalThis.Tetris || {});
