/* Overlay screens: menu, pause, game over, settings, countdown.
 * One overlay visible at a time; first focusable element receives focus so
 * the whole flow is keyboard-navigable. */
(function (T) {
  'use strict';

  const overlays = {};
  let current = null;

  const Screens = {
    init() {
      ['menu', 'pause', 'gameover', 'settings', 'countdown', 'lobby', 'standings',
       'home', 'loadout', 'shop', 'stats'].forEach((id) => {
        const el = document.getElementById(`screen-${id}`);
        if (el) overlays[id] = el;         // tolerate screens a page doesn't have
      });
    },

    show(name) {
      for (const id in overlays) {
        overlays[id].classList.toggle('active', id === name);
      }
      current = name;
      if (name && overlays[name]) {
        const focusable = overlays[name].querySelector('button, select, input');
        if (focusable) focusable.focus({ preventScroll: true });
      } else if (document.activeElement instanceof HTMLElement) {
        // Nothing visible: drop focus so Space/Enter can't re-click a hidden
        // overlay button during gameplay.
        document.activeElement.blur();
      }
    },

    hide() {
      this.show(null);
    },

    get current() { return current; },

    /* 3‑2‑1‑GO. Calls onDone when finished. */
    countdown(onDone) {
      this.show('countdown');
      const label = overlays.countdown.querySelector('.countdown-num');
      let n = 3;
      const tick = () => {
        if (n > 0) {
          label.textContent = n;
          label.classList.remove('pop');
          void label.offsetWidth;          // restart the pop animation
          label.classList.add('pop');
          T.Audio.play('countdown');
          n--;
          overlays.countdown._t = setTimeout(tick, 640);
        } else {
          label.textContent = 'GO!';
          label.classList.remove('pop');
          void label.offsetWidth;
          label.classList.add('pop');
          T.Audio.play('go');
          overlays.countdown._t = setTimeout(() => {
            this.hide();
            onDone();
          }, 420);
        }
      };
      tick();
    },

    cancelCountdown() {
      clearTimeout(overlays.countdown && overlays.countdown._t);
    },

    /* Fill the game-over panel with the run's numbers. */
    setGameOverStats(game, timeSec, isHighScore) {
      const st = game.state;
      const set = (id, v) => { document.getElementById(id).textContent = v; };
      set('go-score', st.score.toLocaleString('en-US'));
      set('go-lines', st.lines);
      set('go-level', st.level);
      set('go-pieces', st.stats.pieces);
      set('go-tetrises', st.stats.tetrises);
      set('go-tspins', st.stats.tspins);
      set('go-maxcombo', Math.max(0, st.stats.maxCombo));
      set('go-time', `${Math.floor(timeSec / 60)}:${String(Math.floor(timeSec % 60)).padStart(2, '0')}`);
      document.getElementById('go-newbest').hidden = !isHighScore;
    },
  };

  T.Screens = Screens;
})(globalThis.Tetris = globalThis.Tetris || {});
