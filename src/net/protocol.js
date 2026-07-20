/* Wire protocol for Tetro Battle (shared by browser client and Node server —
 * this file runs in both; keep it dependency-free).
 *
 * Authority model ("authoritative replay"):
 *   - The client streams frame-stamped semantic actions; its own sim predicts
 *     instantly (zero input latency).
 *   - The server runs the SAME deterministic sim per player and replays the
 *     client's action stream at the client's frame numbers, so both states are
 *     identical by construction — no rollback needed.
 *   - The server never trusts outcomes: clears, top-outs and payouts come from
 *     its own replay. Timing is bounded against the wall clock (a client whose
 *     frames advance faster than real time + tolerance is rejected), and
 *     stalling is impossible (the server force-advances starved sims).
 *   - Sabotage effects get an activationFrame in the target's near future,
 *     covering RTT so the target's local sim applies them on the same frame
 *     the server does. If the notice arrives late (lag spike), the client
 *     applies at its current frame and acks the actual frame; the server
 *     accepts it within a bound, else force-applies.
 */
(function (T) {
  'use strict';

  const Protocol = {
    VERSION: 2,

    /* Client → Server */
    C2S: {
      HELLO: 'hello',            // { name }
      READY: 'ready',            // { ready: bool }  (lobby)
      INPUT: 'input',            // { frame, actions: [[frame, ACTION, arg?], ...] }
                                 //   sent ~10 Hz or immediately on action;
                                 //   `frame` = client's current sim frame (heartbeat)
      PURCHASE: 'purchase',      // { nonce, abilityId, targetId? }
      EFFECT_ACK: 'effect_ack',  // { effectId, frame } — actual application frame
      LEAVE: 'leave',            // back to lobby / quit match
    },

    /* Server → Client */
    S2C: {
      WELCOME: 'welcome',        // { id, lobby }
      LOBBY: 'lobby',            // { players: [{id, name, ready}], inMatch }
      MATCH_START: 'match_start',// { seed(per-player, yours), players, cBase,
                                 //   catalog, startAt(server ms), wallet }
      COUNTDOWN: 'countdown',    // { seconds }
      WALLET: 'wallet',          // { balance, delta, cause }
      PURCHASE_RESULT: 'purchase_result', // { nonce, ok, balance, reason? }
      EFFECT: 'effect',          // { effectId, abilityId, sourceId, sourceName,
                                 //   targetId, atFrame, data? } — data carries
                                 //   server-rolled randomness (holeColumn).
                                 //   Broadcast: everyone sees the attack.
      EFFECT_APPLY: 'effect_apply', // sent only to the target: the exact sim
                                 //   effect object to schedule locally, so its
                                 //   prediction matches the server's replay.
      BOARDS: 'boards',          // { boards: [{id, snap}] } ~8 Hz spectator data
      ELIMINATED: 'eliminated',  // { id, placement, alive }
      MATCH_END: 'match_end',    // { standings: [{id, name, placement}] }
      ERROR: 'error',            // { message }
    },

    /* Semantic actions on the wire (client sim already executed them). */
    ACTION: {
      LEFT: 'L', RIGHT: 'R',
      CW: 'C', CCW: 'W', R180: 'F',
      SOFT_ON: 'S', SOFT_OFF: 's',
      HARD: 'H',
      HOLD: 'D', HOLD2: 'D2',
    },

    /* Ability ids — costs/cooldowns live server-side in the catalog and are
     * shipped to clients in MATCH_START for display. */
    ABILITIES: ['line_excavator', 'gravity_dampener', 'grid_expansion',
      'queue_blind', 'input_inversion', 'garbage_nuke'],

    /* Anti-cheat timing bounds (frames @ 60 Hz). */
    MAX_FRAME_LEAD: 12,          // client frames may lead wall clock by ≤200 ms
    STARVATION_GRACE: 120,       // force-advance a silent client after 2 s
    EFFECT_DELAY_FRAMES: 30,     // activation ~500 ms ahead: covers RTT and
                                 // doubles as the "INCOMING!" warning window
    EFFECT_ACK_TOLERANCE: 90,    // latest acceptable late-application (1.5 s)
  };

  T.Protocol = Protocol;
})(globalThis.Tetris = globalThis.Tetris || {});
