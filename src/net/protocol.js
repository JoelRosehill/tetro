/* Multiplayer protocol (design doc + constants). Nothing here runs today —
 * it documents the contract the single-player code already honors, so that
 * adding multiplayer later is additive:
 *
 *   1. The sim is deterministic: seed + ordered (frame, action) pairs fully
 *      define a game (src/core/game.js).
 *   2. Input is captured on fixed 60 Hz frames (src/engine/input.js), so the
 *      local action stream can be broadcast as-is.
 *   3. Renderer.drawMiniBoard(ctx, snapshot, cell) draws any opponent's board
 *      from a Game.snapshot() — or from a locally re-simulated mirror game.
 *   4. game.receiveGarbage(n) + the 'clear' event's `attack` field implement
 *      the garbage economy already.
 *
 * Planned match flow:
 *   server: MATCH_START { seed, players }        -> every client
 *   client: ACTIONS { playerId, frame, actions } -> relayed to all
 *   client: ATTACK { playerId, lines }           -> server routes as GARBAGE
 *   server: GARBAGE { fromId, lines }            -> target client
 *   client: TOPOUT { playerId }                  -> server declares placement
 *   server: SNAPSHOT_REQ / SNAPSHOT              -> late-join / desync repair
 */
(function (T) {
  'use strict';

  T.Protocol = {
    VERSION: 1,
    MSG: {
      HELLO: 'hello',
      MATCH_START: 'match_start',
      ACTIONS: 'actions',
      ATTACK: 'attack',
      GARBAGE: 'garbage',
      TOPOUT: 'topout',
      SNAPSHOT: 'snapshot',
      MATCH_END: 'match_end',
    },
    // Action codes for the wire (maps 1:1 to the Game input API).
    ACTION: {
      LEFT: 'L', RIGHT: 'R', CW: 'C', CCW: 'W', R180: 'F',
      SOFT_ON: 'S', SOFT_OFF: 's', HARD: 'H', HOLD: 'D',
    },
  };
})(globalThis.Tetris = globalThis.Tetris || {});
