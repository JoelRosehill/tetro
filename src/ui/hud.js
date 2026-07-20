/* HUD: score / level / lines / time / stats panels, hold + next previews,
 * combo & B2B badges, floating banners and toasts inside the well. */
(function (T) {
  'use strict';

  let el = {};
  let shownScore = 0;
  let lastQueueKey = '';
  let lastHoldKey = '';

  function fmt(n) {
    return n.toLocaleString('en-US');
  }

  function fmtTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  const Hud = {
    init() {
      el = {
        score: document.getElementById('hud-score'),
        highscore: document.getElementById('hud-highscore'),
        level: document.getElementById('hud-level'),
        lines: document.getElementById('hud-lines'),
        time: document.getElementById('hud-time'),
        pps: document.getElementById('hud-pps'),
        attack: document.getElementById('hud-attack'),
        combo: document.getElementById('hud-combo'),
        b2b: document.getElementById('hud-b2b'),
        toasts: document.getElementById('toasts'),
        banner: document.getElementById('banner'),
        muted: document.getElementById('hud-muted'),
        hold2Box: document.getElementById('hold2-box'),
        queueBlind: document.getElementById('queue-blind'),
      };
    },

    /* Queue Blind is a pure UI effect — the sim is untouched. */
    setQueueBlind(on) {
      if (el.queueBlind) el.queueBlind.hidden = !on;
    },

    reset() {
      shownScore = 0;
      lastQueueKey = '';
      lastHoldKey = '';
      el.banner.className = 'banner';
      el.toasts.innerHTML = '';
      if (el.hold2Box) el.hold2Box.hidden = true;
      this.setQueueBlind(false);
    },

    update(game, timeSec) {
      const st = game.state;

      // Score counts up toward the real value — feels earned, stays readable.
      if (shownScore !== st.score) {
        const diff = st.score - shownScore;
        shownScore += Math.ceil(Math.abs(diff) * 0.18) * Math.sign(diff);
        if (Math.abs(st.score - shownScore) < 2) shownScore = st.score;
        el.score.textContent = fmt(shownScore);
      }
      el.level.textContent = st.level;
      el.lines.textContent = st.lines;
      el.time.textContent = fmtTime(timeSec);
      const pps = timeSec > 0 ? (st.stats.pieces / timeSec).toFixed(2) : '0.00';
      el.pps.textContent = pps;
      el.attack.textContent = st.stats.attack;

      el.combo.hidden = st.combo < 1;
      if (st.combo >= 1) el.combo.textContent = `COMBO ×${st.combo}`;
      el.b2b.hidden = st.b2b < 1;
      if (st.b2b >= 1) el.b2b.textContent = `B2B ×${st.b2b}`;

      const qk = st.queue.slice(0, 5).join('');
      if (qk !== lastQueueKey) {
        lastQueueKey = qk;
        T.Renderer.drawNext(st.queue);
      }
      const hk = `${st.hold || ''}|${st.hold2 || ''}|${st.canHold ? 1 : 0}|${st.holdSlots}`;
      if (hk !== lastHoldKey) {
        lastHoldKey = hk;
        T.Renderer.drawHold(st.hold, st.canHold, 0);
        if (st.holdSlots >= 2) {
          el.hold2Box.hidden = false;
          T.Renderer.drawHold(st.hold2, st.canHold, 1);
        }
      }
    },

    setHighScore(n) {
      el.highscore.textContent = fmt(n);
    },

    setMuted(muted) {
      el.muted.hidden = !muted;
    },

    /* Small floating text (+points, combo). */
    toast(text, kind = '') {
      const div = document.createElement('div');
      div.className = `toast ${kind}`;
      div.textContent = text;
      el.toasts.appendChild(div);
      setTimeout(() => div.remove(), 1100);
    },

    /* Big center banner (TETRIS!, T-SPIN DOUBLE!, LEVEL 5). */
    banner(text, kind = '') {
      el.banner.textContent = text;
      el.banner.className = `banner show ${kind}`;
      clearTimeout(el.banner._t);
      el.banner._t = setTimeout(() => {
        el.banner.className = 'banner';
      }, 1000);
    },

    clearLabel(info) {
      const names = { 1: 'SINGLE', 2: 'DOUBLE', 3: 'TRIPLE', 4: 'TETRIS!' };
      let label;
      if (info.tspin === 'full') {
        label = `T-SPIN${info.lines ? ' ' + names[info.lines].replace('!', '') : ''}!`;
      } else if (info.tspin === 'mini') {
        label = `T-SPIN MINI${info.lines ? ' ' + names[info.lines].replace('!', '') : ''}`;
      } else {
        label = names[info.lines];
      }
      return label;
    },
  };

  T.Hud = Hud;
})(globalThis.Tetris = globalThis.Tetris || {});
