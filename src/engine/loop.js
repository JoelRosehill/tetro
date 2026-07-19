/* Fixed-timestep game loop: simulation always steps at exactly 60 Hz no
 * matter the display refresh rate (crucial for determinism — a 144 Hz monitor
 * must not play a faster game). Rendering runs once per animation frame. */
(function (T) {
  'use strict';

  function Loop({ update, render }) {
    const STEP = 1 / 60;
    const MAX_ACC = 0.25;      // don't spiral after a background tab pause
    let raf = 0;
    let last = 0;
    let acc = 0;
    let running = false;

    function frame(now) {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, MAX_ACC);
      last = now;
      acc += dt;
      while (acc >= STEP) {
        acc -= STEP;
        update();
      }
      render(dt);
    }

    return {
      start() {
        if (running) return;
        running = true;
        last = performance.now();
        acc = 0;
        raf = requestAnimationFrame(frame);
      },
      stop() {
        running = false;
        cancelAnimationFrame(raf);
      },
      get running() { return running; },
    };
  }

  T.Loop = Loop;
})(globalThis.Tetris = globalThis.Tetris || {});
