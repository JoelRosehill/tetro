/* Keyboard input with DAS/ARR, processed on the fixed simulation tick so the
 * resulting action stream is frame-accurate (and therefore replayable /
 * transmittable — see src/net/protocol.js).
 *
 * Key events only set flags; tick() turns them into game actions. */
(function (T) {
  'use strict';

  const BINDINGS = {
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    softDrop: ['ArrowDown'],
    hardDrop: ['Space'],
    rotateCW: ['ArrowUp', 'KeyX'],
    rotateCCW: ['KeyZ', 'ControlLeft', 'ControlRight'],
    rotate180: ['KeyA'],
    hold: ['KeyC', 'ShiftLeft', 'ShiftRight'],
    pause: ['Escape', 'KeyP'],
    restart: ['KeyR'],
    mute: ['KeyM'],
  };

  function actionFor(code) {
    for (const action in BINDINGS) {
      if (BINDINGS[action].includes(code)) return action;
    }
    return null;
  }

  function Input() {
    let game = null;
    let enabled = false;          // gameplay keys active?
    let onSystem = () => {};      // pause/restart/mute — always active

    const held = Object.create(null);
    const queue = [];             // one-shot presses captured since last tick
    let dirOrder = [];            // most-recently-pressed direction wins
    let dasTimer = 0;
    let activeDir = 0;

    function keydown(e) {
      // Let form controls (settings sliders, selects, buttons) keep their
      // native keyboard behavior.
      if (e.target instanceof Element && e.target.closest('input, select, textarea, button, summary')) return;
      const action = actionFor(e.code);
      if (!action) return;
      if (['pause', 'restart', 'mute'].includes(action)) {
        e.preventDefault();
        if (!e.repeat) onSystem(action);
        return;
      }
      e.preventDefault();
      if (e.repeat || held[action]) return;
      held[action] = true;
      if (action === 'left' || action === 'right') {
        dirOrder = dirOrder.filter((d) => d !== action);
        dirOrder.push(action);
      } else {
        queue.push(action);
      }
    }

    function keyup(e) {
      const action = actionFor(e.code);
      if (!action) return;
      held[action] = false;
      if (action === 'left' || action === 'right') {
        dirOrder = dirOrder.filter((d) => d !== action);
      }
    }

    /* Called once per 60 Hz simulation frame, before game.step(). */
    function tick() {
      if (!game || !enabled) return;

      // One-shot actions.
      while (queue.length) {
        const a = queue.shift();
        if (a === 'rotateCW') game.rotate(1);
        else if (a === 'rotateCCW') game.rotate(-1);
        else if (a === 'rotate180') game.rotate(2);
        else if (a === 'hardDrop') game.hardDrop();
        else if (a === 'hold') game.holdPiece();
      }

      // Horizontal movement with DAS/ARR.
      const want = dirOrder.length ? (dirOrder[dirOrder.length - 1] === 'left' ? -1 : 1) : 0;
      if (want !== activeDir) {
        activeDir = want;
        dasTimer = 0;
        if (want !== 0) (want < 0 ? game.moveLeft : game.moveRight)();
      } else if (want !== 0) {
        dasTimer++;
        const das = T.C.DAS_FRAMES, arr = T.C.ARR_FRAMES;
        if (dasTimer >= das && (dasTimer - das) % arr === 0) {
          (want < 0 ? game.moveLeft : game.moveRight)();
        }
      }

      game.softDrop(!!held.softDrop);
    }

    function reset() {
      for (const k in held) held[k] = false;
      queue.length = 0;
      dirOrder = [];
      dasTimer = 0;
      activeDir = 0;
      if (game) game.softDrop(false);
    }

    return {
      attach() {
        window.addEventListener('keydown', keydown);
        window.addEventListener('keyup', keyup);
        window.addEventListener('blur', reset);
      },
      tick,
      reset,
      setGame(g) { game = g; reset(); },
      setEnabled(v) { enabled = v; if (!v) reset(); },
      setSystemHandler(fn) { onSystem = fn; },
      BINDINGS,
    };
  }

  T.Input = Input;
})(globalThis.Tetris = globalThis.Tetris || {});
