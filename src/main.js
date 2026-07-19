/* Bootstrap: wires core sim, engine, renderer, and UI together.
 * App state machine: menu -> countdown -> playing <-> paused -> gameover. */
(function (T) {
  'use strict';

  const SETTINGS_KEY = 'tetris.settings.v1';
  const SCORES_KEY = 'tetris.scores.v1';

  // --- Settings -------------------------------------------------------------
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const defaults = {
    theme: 'neon',
    blockStyle: 'glass',
    ghost: true,
    effects: !prefersReduced,
    music: true,
    volumes: { master: 0.8, sfx: 0.9, music: 0.5 },
  };

  function loadSettings() {
    try {
      return Object.assign({}, defaults, JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {});
    } catch {
      return Object.assign({}, defaults);
    }
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
  }

  function loadScores() {
    try {
      return JSON.parse(localStorage.getItem(SCORES_KEY)) || { best: 0, list: [] };
    } catch {
      return { best: 0, list: [] };
    }
  }
  function saveScores() {
    try { localStorage.setItem(SCORES_KEY, JSON.stringify(scores)); } catch {}
  }

  const settings = loadSettings();
  const scores = loadScores();

  // --- App state ------------------------------------------------------------
  let appState = 'menu';
  let game = null;
  let menuGame = null;           // empty board rendered behind the menu
  let playTime = 0;
  let softTickCounter = 0;
  let skipLockSfx = false;
  let settingsReturnTo = 'menu';

  const input = T.Input();

  // --- Game lifecycle -------------------------------------------------------
  function newSeed() {
    return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  }

  function startGame() {
    T.Screens.cancelCountdown();
    T.Audio.stopMusic();
    game = T.Game({ seed: newSeed() });
    wireGameEvents(game);
    input.setGame(game);
    input.setEnabled(false);
    T.Hud.reset();
    T.Fx.clear();
    playTime = 0;
    appState = 'countdown';
    T.Screens.countdown(() => {
      appState = 'playing';
      input.setEnabled(true);
      if (settings.music) T.Audio.startMusic(game.state.level);
    });
  }

  function pauseGame() {
    if (appState !== 'playing') return;
    appState = 'paused';
    input.setEnabled(false);
    T.Audio.stopMusic();
    T.Audio.play('click');
    T.Screens.show('pause');
  }

  function resumeGame() {
    appState = 'playing';
    T.Screens.hide();
    input.setEnabled(true);
    if (settings.music) T.Audio.startMusic(game.state.level);
  }

  function quitToMenu() {
    appState = 'menu';
    game = null;
    input.setEnabled(false);
    T.Audio.stopMusic();
    T.Fx.clear();
    T.Hud.reset();
    redrawPreviews();          // clear hold/next leftovers from the last game
    updateMenuBest();
    T.Screens.show('menu');
  }

  function onGameOver() {
    appState = 'gameover';
    input.setEnabled(false);
    T.Audio.stopMusic();
    T.Audio.play('gameover');
    T.Fx.shake(10);

    const st = game.state;
    const isBest = st.score > 0 && st.score > scores.best;
    if (isBest) scores.best = st.score;
    scores.list.push({ score: st.score, lines: st.lines, level: st.level, date: new Date().toISOString().slice(0, 10) });
    scores.list.sort((a, b) => b.score - a.score);
    scores.list = scores.list.slice(0, 5);
    saveScores();
    T.Hud.setHighScore(scores.best);

    const g = game, t = playTime;
    setTimeout(() => {
      if (appState !== 'gameover' || game !== g) return;
      T.Screens.setGameOverStats(g, t, isBest);
      T.Screens.show('gameover');
    }, 1000);
  }

  // --- Game event wiring (sfx + fx + banners) -------------------------------
  function wireGameEvents(g) {
    const ev = g.events;
    const R = T.Renderer;

    ev.on('move', () => T.Audio.play('move'));
    ev.on('rotate', () => T.Audio.play('rotate'));
    ev.on('hold', () => T.Audio.play('hold'));

    ev.on('softdrop', () => {
      if (softTickCounter++ % 3 === 0) T.Audio.play('softdrop');
    });

    ev.on('harddrop', (e) => {
      T.Audio.play('harddrop');
      skipLockSfx = true;
      T.Fx.shake(3 + Math.min(e.dist * 0.25, 3));
      const cells = g.cellsOf(e.type, e.rot);
      const color = R.theme.pieces[e.type];
      // Trail above each column of the landed piece + impact dust.
      const cols = {};
      for (const [cx, cy] of cells) {
        const bx = e.x + cx, by = e.y + cy;
        if (cols[bx] === undefined || by < cols[bx]) cols[bx] = by;
      }
      for (const bx in cols) {
        const c = R.cellCenter(+bx, cols[bx]);
        T.Fx.trail(c.x - R.cell / 2 + 2, R.cell - 4, Math.max(0, c.y - R.cell * (3 + e.dist * 0.35)), c.y + R.cell / 2, color);
      }
      for (const [cx, cy] of cells) {
        const c = R.cellCenter(e.x + cx, e.y + cy);
        T.Fx.burst(c.x, c.y + R.cell * 0.3, color, { count: 3, speed: 130, up: true, size: 3, lifeSec: 0.35, gravity: 500 });
      }
    });

    ev.on('lock', () => {
      if (skipLockSfx) skipLockSfx = false;
      else T.Audio.play('lock');
    });

    ev.on('clear', (e) => {
      // Sound: biggest applicable event wins.
      if (e.perfect) T.Audio.play('perfect');
      else if (e.lines === 4) T.Audio.play('tetris');
      else if (e.tspin) T.Audio.play('tspin');
      else if (e.lines > 0) T.Audio.play('clear' + Math.min(e.lines, 3));
      if (e.b2b) T.Audio.play('b2b');
      if (e.combo >= 1) T.Audio.play('combo', e.combo);

      // Banners for the big moments, toasts for the rest.
      if (e.perfect) T.Hud.banner('PERFECT CLEAR!', 'gold');
      else if (e.lines === 4) T.Hud.banner('TETRIS!');
      else if (e.tspin) T.Hud.banner(T.Hud.clearLabel(e), 'accent');
      else if (e.lines >= 2) T.Hud.toast(T.Hud.clearLabel(e));

      if (e.points > 0) T.Hud.toast(`+${e.points.toLocaleString('en-US')}`, e.points >= 800 ? 'gold' : '');
      if (e.b2b) T.Hud.toast('BACK-TO-BACK', 'accent');

      // Particles from every clearing row, colored like its cells.
      if (e.lines > 0) {
        const st = g.state;
        const size = R.boardSize;
        for (const rowY of e.rows) {
          const colors = [];
          for (let x = 0; x < T.C.COLS; x++) {
            const t = st.matrix[rowY][x];
            if (t) colors.push(R.theme.pieces[t] || R.theme.pieces.G);
          }
          const c = R.cellCenter(0, rowY);
          T.Fx.rowBurst(c.y, size.w, R.cell, colors.length ? colors : [R.theme.pieces.G]);
        }
        const shakeBy = { 1: 0, 2: 2, 3: 4, 4: 8 }[e.lines] + (e.tspin ? 4 : 0) + (e.perfect ? 4 : 0);
        if (shakeBy) T.Fx.shake(shakeBy);
        if (e.perfect) T.Fx.flashWell('#ffffff', 0.5);
        else if (e.lines === 4) T.Fx.flashWell('#fff6d8', 0.32);
        else if (e.tspin) T.Fx.flashWell('#f7d8ff', 0.28);
      }
    });

    ev.on('levelup', (e) => {
      T.Audio.play('levelup');
      T.Audio.setTempo(e.level);
      T.Hud.banner(`LEVEL ${e.level}`, 'gold');
    });

    ev.on('garbage', () => {
      T.Audio.play('garbage');
      T.Fx.shake(6);
    });

    ev.on('gameover', onGameOver);
  }

  // --- System keys (always active) ------------------------------------------
  function onSystemAction(action) {
    if (action === 'mute') {
      T.Hud.setMuted(T.Audio.toggleMute());
      return;
    }
    if (action === 'pause') {
      if (appState === 'playing') pauseGame();
      else if (appState === 'paused') resumeGame();
      else if (T.Screens.current === 'settings') closeSettings();
      return;
    }
    if (action === 'restart') {
      if (appState === 'playing' || appState === 'paused' || appState === 'gameover') {
        T.Screens.hide();
        startGame();
      }
    }
  }

  // --- Settings UI ----------------------------------------------------------
  const $ = (id) => document.getElementById(id);

  function applySettings() {
    const theme = T.Themes.get(settings.theme);
    T.Renderer.setTheme(theme);
    T.Renderer.setBlockStyle(settings.blockStyle);
    T.Renderer.setGhost(settings.ghost);
    T.Fx.setReduced(!settings.effects);
    T.Audio.setVolume('master', settings.volumes.master);
    T.Audio.setVolume('sfx', settings.volumes.sfx);
    T.Audio.setVolume('music', settings.volumes.music);
    redrawPreviews();
  }

  function redrawPreviews() {
    const g = game || menuGame;
    if (g) {
      T.Renderer.drawNext(g.state.queue);
      T.Renderer.drawHold(g.state.hold, g.state.canHold);
    }
  }

  function openSettings(returnTo) {
    settingsReturnTo = returnTo;
    T.Screens.show('settings');
  }
  function closeSettings() {
    T.Screens.show(settingsReturnTo);
  }

  function initSettingsUi() {
    const themeSel = $('set-theme');
    for (const t of T.Themes.list()) {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.name;
      themeSel.appendChild(o);
    }
    themeSel.value = settings.theme;
    themeSel.addEventListener('change', () => {
      settings.theme = themeSel.value;
      saveSettings();
      applySettings();
    });

    const styleSel = $('set-blockstyle');
    for (const s of T.BlockStyles.list()) {
      const o = document.createElement('option');
      o.value = s.id;
      o.textContent = s.name;
      styleSel.appendChild(o);
    }
    styleSel.value = settings.blockStyle;
    styleSel.addEventListener('change', () => {
      settings.blockStyle = styleSel.value;
      saveSettings();
      applySettings();
    });

    const bindCheck = (id, key, extra) => {
      const el = $(id);
      el.checked = settings[key];
      el.addEventListener('change', () => {
        settings[key] = el.checked;
        saveSettings();
        applySettings();
        if (extra) extra(el.checked);
      });
    };
    bindCheck('set-ghost', 'ghost');
    bindCheck('set-effects', 'effects');
    bindCheck('set-music', 'music', (on) => {
      if (!on) T.Audio.stopMusic();
      else if (appState === 'playing') T.Audio.startMusic(game.state.level);
    });

    const bindRange = (id, key) => {
      const el = $(id);
      el.value = Math.round(settings.volumes[key] * 100);
      el.addEventListener('input', () => {
        settings.volumes[key] = el.value / 100;
        saveSettings();
        T.Audio.setVolume(key === 'musicvol' ? 'music' : key, settings.volumes[key]);
      });
    };
    bindRange('set-master', 'master');
    bindRange('set-sfx', 'sfx');
    bindRange('set-musicvol', 'music');
  }

  function updateMenuBest() {
    $('menu-highscore').textContent = scores.best.toLocaleString('en-US');
    T.Hud.setHighScore(scores.best);
  }

  // --- Buttons ---------------------------------------------------------------
  function initButtons() {
    const click = (id, fn) => $(id).addEventListener('click', () => {
      T.Audio.play('click');
      fn();
    });
    click('btn-start', () => { T.Screens.hide(); startGame(); });
    click('btn-settings', () => openSettings('menu'));
    click('btn-resume', resumeGame);
    click('btn-pause-settings', () => openSettings('pause'));
    click('btn-quit', quitToMenu);
    click('btn-again', () => { T.Screens.hide(); startGame(); });
    click('btn-gomenu', quitToMenu);
    click('btn-settings-back', closeSettings);
  }

  // --- Main loop -------------------------------------------------------------
  let bgTime = 0;

  const loop = T.Loop({
    update() {
      if (appState === 'playing') {
        input.tick();
        game.step();
        playTime += 1 / 60;
      }
    },
    render(dt) {
      bgTime += dt;
      const level = game ? game.state.level : 1;
      T.Renderer.drawBackground(bgTime, level);
      const g = game || menuGame;
      if (g) T.Renderer.drawBoard(g);
      T.Renderer.drawFx(dt);
      if (game) T.Hud.update(game, playTime);
    },
  });

  // --- Boot ------------------------------------------------------------------
  function boot() {
    T.Hud.init();
    T.Screens.init();
    T.Renderer.init({
      wrap: $('well-inner'),
      bg: $('bg'),
      board: $('board'),
      fx: $('fx'),
      hold: $('hold'),
      next: $('next'),
    });

    menuGame = T.Game({ seed: 1 });   // never stepped — just an empty board

    T.Renderer.setTheme(T.Themes.get(settings.theme));
    T.Renderer.resize();
    applySettings();
    initSettingsUi();
    initButtons();
    updateMenuBest();

    input.attach();
    input.setSystemHandler(onSystemAction);

    // Unlock WebAudio on the first user gesture (browser autoplay policy).
    const unlock = () => T.Audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });

    window.addEventListener('resize', () => {
      T.Renderer.resize();
      redrawPreviews();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && appState === 'playing') pauseGame();
    });

    // User-provided assets (images/audio/skins) load in the background and
    // sprite caches refresh when they arrive.
    T.Assets.init(window.TETRIS_ASSETS || {}).then(() => {
      T.Renderer.setTheme(T.Themes.get(settings.theme));
      redrawPreviews();
    });

    T.Screens.show('menu');
    loop.start();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(globalThis.Tetris);
