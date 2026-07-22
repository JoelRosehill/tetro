/* Bootstrap: wires core sim, engine, renderer, and UI together.
 * App state machine: menu -> countdown -> playing <-> paused -> gameover. */
(function (T) {
  'use strict';

  const SETTINGS_KEY = 'tetris.settings.v1';
  const SCORES_KEY = 'tetris.scores.v1';

  // --- Settings -------------------------------------------------------------
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const defaults = {
    theme: 'retro',
    blockStyle: 'pixel',
    ghost: true,
    effects: !prefersReduced,
    music: true,
    botDifficulty: 'normal',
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

  // Battle mode
  let mode = 'solo';             // 'solo' | 'battle'
  let net = null;
  let session = null;
  let shop = null;
  let opponents = null;
  let hub = null;                // loadout + shop screens

  const input = T.Input();

  // --- Game lifecycle -------------------------------------------------------
  function newSeed() {
    return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  }

  function startGame() {
    mode = 'solo';
    setBattleChrome(false);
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
    if (hub) hub.refresh();
    T.Screens.show('home');
  }

  function onGameOver() {
    // Battle mode: the server decides eliminations and drives the UI; a local
    // top-out prediction must not pop the solo game-over screen.
    if (mode === 'battle') {
      input.setEnabled(false);
      T.Fx.shake(10);
      return;
    }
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
    // Meta reward: coins for the run, so solo play feeds the shop too.
    T.Profile.earn(st.lines * 8 + Math.floor(st.score / 200));
    T.Profile.recordMatch(false, st.lines);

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
      // Impact rings + dust along the bottom edge of the landed piece.
      for (const bx in cols) {
        const c = R.cellCenter(+bx, cols[bx]);
        T.Fx.ring(c.x, c.y + R.cell * 0.4, color, 1 + Math.min(e.dist * 0.05, 1));
      }
      for (const [cx, cy] of cells) {
        const c = R.cellCenter(e.x + cx, e.y + cy);
        T.Fx.burst(c.x, c.y + R.cell * 0.3, color, { count: 3, speed: 130, up: true, size: 3, lifeSec: 0.35, gravity: 500 });
      }
    });

    ev.on('lock', (e) => {
      if (skipLockSfx) { skipLockSfx = false; return; }
      T.Audio.play('lock');
      // A soft settle ring on a normal (non-hard-drop) lock.
      if (e && e.cells && e.cells.length) {
        let cx = 0, cy = 0;
        for (const [x, y] of e.cells) { cx += x; cy += y; }
        const c = R.cellCenter(cx / e.cells.length, cy / e.cells.length);
        T.Fx.ring(c.x, c.y, R.theme.pieces[e.type] || R.theme.pieces.G, 0.7);
      }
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

  // --- Battle mode ------------------------------------------------------------
  function setBattleChrome(on) {
    $('shop').hidden = !on;
    $('opponents').hidden = !on;
    if (!on) {
      input.setShopHandler(null);
      if (opponents) opponents.clear();
    }
    T.Renderer.resize();
    redrawPreviews();
  }

  function feed(text, kind) {
    const el = $('battle-feed');
    const div = document.createElement('div');
    div.className = `feed-item ${kind || ''}`;
    div.textContent = text;
    el.appendChild(div);
    setTimeout(() => div.remove(), 2600);
  }

  function serverUrl() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Served by our own Node server: same origin. Opened from file:// we
    // can't guess a host, so default to the local dev server.
    if (location.protocol === 'file:') return 'ws://localhost:8090';
    return `${proto}//${location.host}`;
  }

  function enterBattle() {
    mode = 'battle';
    const nick = $('lobby-nick');
    try { nick.value = localStorage.getItem('tetris.nick') || ''; } catch {}
    setLobbyStatus('Connecting…', '');
    T.Screens.show('lobby');

    if (net && net.connected) { sendHello(); return; }

    net = T.WsClient();
    session = T.BattleSession({
      net,
      onLobby: renderLobby,
      onCountdown: () => {
        T.Screens.cancelCountdown();
        T.Screens.countdown(() => {});   // visual only; server drives the start
      },
      onMatchStart: onBattleStart,
      onWallet: () => shop.refresh(),
      onPurchaseResult: (p) => shop.onResult(p),
      onEffect: onBattleEffect,
      onBoards: (p) => opponents.update(p.boards),
      onEliminated: onBattleEliminated,
      onMatchEnd: onBattleEnd,
      onDisconnect: () => {
        setLobbyStatus('Disconnected. Retrying…', 'err');
        if (appState === 'playing') {
          appState = 'menu';
          input.setEnabled(false);
          T.Screens.show('lobby');
        }
      },
    });

    shop = T.ShopUi();
    shop.init($('shop'));
    opponents = T.Opponents();
    opponents.init($('opponents'), session, (id) => {
      session.targetId = id;
      opponents.refreshTargeting();
      shop.refresh();
      T.Audio.play('click');
    });

    net.connect(serverUrl())
      .then(() => { setLobbyStatus('Connected', 'ok'); sendHello(); })
      .catch(() => setLobbyStatus('Could not reach the server. Run: node server/index.js', 'err'));
  }

  /* Practice battle against a local AI. Uses the same battle chrome and the
   * same session interface as online play — the only difference is that
   * T.BotMatch referees locally instead of a server. */
  function startBotBattle() {
    mode = 'battle';
    if (net) { net.disconnect(); net = null; }

    let nick = 'You';
    try { nick = localStorage.getItem('tetris.nick') || 'You'; } catch {}

    session = T.BotMatch({
      difficulty: settings.botDifficulty,
      playerName: nick,
      abilities: T.Profile.loadout,       // only what you equipped is on sale
      onCoins: (n) => T.Profile.earn(n),
      onCountdown: () => {
        T.Screens.cancelCountdown();
        T.Screens.hide();
        T.Screens.countdown(() => {});     // visual only; the match self-starts
      },
      onMatchStart: onBattleStart,
      onWallet: () => shop.refresh(),
      onPurchaseResult: (p) => shop.onResult(p),
      onEffect: onBattleEffect,
      onBoards: (p) => opponents.update(p.boards),
      onEliminated: onBattleEliminated,
      onMatchEnd: onBattleEnd,
    });

    shop = T.ShopUi();
    shop.init($('shop'));
    opponents = T.Opponents();
    opponents.init($('opponents'), session, () => {
      T.Audio.play('click');               // single opponent: nothing to cycle
    });

    session.start();
  }

  function sendHello() {
    const name = ($('lobby-nick').value || '').trim() || 'Player';
    try { localStorage.setItem('tetris.nick', name); } catch {}
    net.send('hello', { name, room: 'main' });
  }

  function setLobbyStatus(text, kind) {
    const el = $('lobby-status');
    el.textContent = text;
    el.className = `lobby-status ${kind || ''}`;
  }

  function renderLobby(p) {
    const ul = $('lobby-players');
    ul.innerHTML = '';
    for (const pl of p.players) {
      const li = document.createElement('li');
      if (pl.id === session.you) li.classList.add('is-you');
      li.innerHTML = `<span>${escapeHtml(pl.name)}${pl.id === session.you ? ' (you)' : ''}</span>
        <span class="tag ${pl.ready ? 'ready' : ''}">${pl.ready ? 'READY' : 'WAITING'}</span>`;
      ul.appendChild(li);
    }
    const me = p.players.find((x) => x.id === session.you);
    $('btn-ready').textContent = me && me.ready ? 'Not Ready' : 'Ready Up';
    if (p.players.length < 2) {
      setLobbyStatus('Waiting for another player — open this URL in a second window.', '');
    } else {
      setLobbyStatus(`${p.players.length} players in lobby`, 'ok');
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function onBattleStart(p, wrapped, rawGame) {
    T.Screens.cancelCountdown();
    T.Screens.hide();
    setBattleChrome(true);
    game = wrapped;
    wireGameEvents(rawGame);          // sfx/fx listen to the raw sim's events
    rawGame.events.on('effect', onLocalSimEffect);
    input.setGame(game);
    input.setEnabled(true);
    input.setShopHandler(onShopKey);
    T.Hud.reset();
    T.Fx.clear();
    shop.reset();
    shop.build(session);
    playTime = 0;
    appState = 'playing';
    if (settings.music) T.Audio.startMusic(1);
    feed('MATCH START', 'ko');
  }

  function onShopKey(kind, code) {
    if (kind === 'target') {
      const id = session.cycleTarget();
      if (id) {
        opponents.refreshTargeting();
        shop.refresh();
        T.Audio.play('click');
      }
      return;
    }
    shop.handleKey(code);
  }

  /* An ability activated somewhere in the match. */
  function onBattleEffect(p) {
    const item = session.catalog.find((a) => a.id === p.abilityId);
    const label = item ? item.name : p.abilityId;
    shop.onEffect(p);

    if (p.targetId === session.you && p.sourceId !== session.you) {
      // Incoming: the activation frame is ~500ms out, so this is a warning.
      feed(`⚠ ${label} — ${p.sourceName}`, 'incoming');
      T.Audio.play('incoming');
      T.Fx.flashWell('#ff4444', 0.3);
    } else if (p.sourceId === session.you && p.targetId !== session.you) {
      feed(`${label} → ${p.targetName}`, 'outgoing');
      T.Audio.play('attackSent');
      opponents.pulse(p.targetId, 'attack');
    } else if (p.sourceId === session.you) {
      feed(label, 'outgoing');       // self-buff
    }
  }

  /* The local sim actually applied an effect (activation frame reached). */
  function onLocalSimEffect(eff) {
    if (eff.kind === 'garbage') {
      T.Fx.shake(9);
      T.Audio.play('garbage');
      T.Hud.banner('GARBAGE!', 'accent');
    } else if (eff.kind === 'clear_bottom_row') {
      T.Fx.flashWell('#ffd76a', 0.3);
      T.Audio.play('clear1');
    } else if (eff.kind === 'invert_lr') {
      T.Hud.banner('INVERTED!', 'accent');
    } else if (eff.kind === 'gravity_scale') {
      T.Hud.banner('SLOW FALL', 'gold');
    } else if (eff.kind === 'hold_slots') {
      T.Hud.banner('HOLD II', 'gold');
    }
  }

  function onBattleEliminated(p) {
    if (p.id === session.you) {
      appState = 'spectating';
      input.setEnabled(false);
      T.Audio.stopMusic();
      T.Audio.play('gameover');
      T.Hud.banner(`ELIMINATED — #${p.placement}`, '');
      feed(`You placed #${p.placement}`, 'incoming');
    } else {
      feed(`${p.name} knocked out — ${p.alive} left`, 'ko');
      T.Audio.play('ko');
      opponents.update(session.boards);
    }
  }

  function onBattleEnd(p) {
    appState = 'standings';
    input.setEnabled(false);
    input.setShopHandler(null);
    T.Audio.stopMusic();
    const me = p.standings.find((s) => s.id === session.you);
    const won = me && me.placement === 1;
    if (won) T.Audio.play('victory');
    $('btn-rematch').textContent = session.isLocal ? 'Rematch' : 'Back to Lobby';
    $('standings-title').textContent = won ? 'Victory' : 'Match Over';
    $('standings-title').className = `screen-title ${won ? '' : 'danger'}`;
    const ol = $('standings-list');
    ol.innerHTML = '';
    for (const s of p.standings) {
      const li = document.createElement('li');
      if (s.id === session.you) li.classList.add('is-you');
      if (s.placement === 1) li.classList.add('winner');
      li.innerHTML = `<span class="place">#${s.placement}</span>
        <span class="who">${escapeHtml(s.name)}${s.id === session.you ? ' (you)' : ''}</span>
        <span class="num">${s.lines} lines · ¢${s.earned.toLocaleString('en-US')}</span>`;
      ol.appendChild(li);
    }
    T.Screens.show('standings');
  }

  function leaveBattle() {
    if (net) { net.send('leave', {}); net.disconnect(); net = null; }
    if (session && session.quit) session.quit();   // stop a local bot match
    session = null;
    mode = 'solo';
    game = null;
    appState = 'menu';
    input.setEnabled(false);
    input.setShopHandler(null);
    setBattleChrome(false);
    T.Audio.stopMusic();
    T.Fx.clear();
    T.Hud.reset();
    updateMenuBest();
    if (hub) hub.refresh();
    T.Screens.show('home');
  }

  // --- System keys (always active) ------------------------------------------
  function onSystemAction(action) {
    if (action === 'mute') {
      T.Hud.setMuted(T.Audio.toggleMute());
      return;
    }
    if (action === 'pause') {
      // Battle mode never pauses — the match clock belongs to the server.
      if (mode === 'battle') return;
      if (appState === 'playing') pauseGame();
      else if (appState === 'paused') resumeGame();
      else if (T.Screens.current === 'settings') closeSettings();
      return;
    }
    if (action === 'restart') {
      if (mode === 'battle') return;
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
      T.Renderer.drawHold(g.state.hold, g.state.canHold, 0);
      if (g.state.holdSlots >= 2) T.Renderer.drawHold(g.state.hold2, g.state.canHold, 1);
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
    themeSel.value = settings.theme;
    themeSel.addEventListener('change', () => {
      settings.theme = themeSel.value;
      // Adopt the theme's preferred block style so picking "Retro Arcade"
      // yields pixel blocks in one step; users can still override below.
      const t = T.Themes.get(themeSel.value);
      if (t.blockStyle) {
        settings.blockStyle = t.blockStyle;
        styleSel.value = t.blockStyle;
      }
      saveSettings();
      applySettings();
    });

    const styleSel = $('set-blockstyle');
    refreshSettingsOptions();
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

  /* Only owned themes / block skins appear in Settings — the rest live in the
   * shop until bought. Called again after a purchase so it appears at once. */
  function refreshSettingsOptions() {
    const themeSel = $('set-theme'), styleSel = $('set-blockstyle');
    if (!themeSel || !styleSel) return;
    const P = T.Profile;

    themeSel.innerHTML = '';
    for (const t of T.Themes.list()) {
      if (!P.isOwned('themes', t.id)) continue;
      const o = document.createElement('option');
      o.value = t.id; o.textContent = t.name;
      themeSel.appendChild(o);
    }
    if (!P.isOwned('themes', settings.theme)) {
      settings.theme = 'retro'; saveSettings(); applySettings();
    }
    themeSel.value = settings.theme;

    styleSel.innerHTML = '';
    for (const st of T.BlockStyles.list()) {
      if (!P.isOwned('blockStyles', st.id)) continue;
      const o = document.createElement('option');
      o.value = st.id; o.textContent = st.name;
      styleSel.appendChild(o);
    }
    if (!P.isOwned('blockStyles', settings.blockStyle)) {
      settings.blockStyle = 'pixel'; saveSettings(); applySettings();
    }
    styleSel.value = settings.blockStyle;
  }

  function updateMenuBest() {
    $('menu-highscore').textContent = scores.best.toLocaleString('en-US');
    T.Hud.setHighScore(scores.best);
  }

  // --- Full-screen hero mode selector ---------------------------------------
  // Each mode is a full-screen slide with its own live, auto-played preview.
  // Data-driven: add a MODES entry and a slide appears automatically.
  const MODES = [
    {
      id: 'solo', tag: 'Single Player', name: 'Classic Tetris',
      blurb: 'Clear lines and chase your best. Endless, pure, yours.',
      accent: '#3fd0f2',
      launch: () => { T.Screens.hide(); startGame(); },
    },
    {
      id: 'bot', tag: 'vs Computer', name: 'Bot Battle',
      blurb: 'Same sabotage economy, against an AI that buys and attacks back.',
      accent: '#8ee36b', preview: { garbage: true },
      difficulty: true,                    // renders the difficulty picker
      launch: () => startBotBattle(),
    },
    {
      id: 'battle', tag: 'Multiplayer', name: 'Battle Royale',
      blurb: 'Earn credits, buy sabotage, be the last stack standing.',
      accent: '#ff5c8a', preview: { garbage: true },
      launch: () => enterBattle(),
    },
  ];

  let hero = null;

  function initHero() {
    const track = $('hero-track');
    const dotsEl = $('hero-dots');
    if (!track) return;
    const slides = [], previews = [], dots = [];
    let index = 0;

    MODES.forEach((m, i) => {
      const slide = document.createElement('section');
      slide.className = 'hero-slide';
      slide.style.setProperty('--accent', m.accent);
      slide.setAttribute('role', 'option');
      slide.innerHTML = `
        <div class="hero-screen">
          <div class="hero-screen-frame">
            <canvas class="hero-preview"></canvas>
            <div class="hero-scan" aria-hidden="true"></div>
            <span class="hero-live"><i></i>LIVE</span>
          </div>
        </div>
        <div class="hero-info">
          <span class="hero-tag">${m.tag}</span>
          <h2 class="hero-name">${m.name}</h2>
          <p class="hero-blurb">${m.blurb}</p>
          ${m.difficulty ? '<div class="hero-diff" role="group" aria-label="Bot difficulty"></div>' : ''}
          <button class="hero-play" type="button">PLAY <span aria-hidden="true">▸</span></button>
        </div>`;
      track.appendChild(slide);
      slides.push(slide);

      // Difficulty picker (bot mode). Persisted, so it survives a reload.
      const diffWrap = slide.querySelector('.hero-diff');
      if (diffWrap) {
        const D = T.BotMatch.DIFFICULTY;
        ['easy', 'normal', 'hard', 'insane'].forEach((key) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'diff-btn' + (settings.botDifficulty === key ? ' is-on' : '');
          b.dataset.diff = key;
          b.textContent = D[key].label;
          b.title = `${D[key].label} — ${D[key].botName}`;
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            settings.botDifficulty = key;
            saveSettings();
            diffWrap.querySelectorAll('.diff-btn').forEach((x) =>
              x.classList.toggle('is-on', x.dataset.diff === key));
            T.Audio.play('click');
          });
          diffWrap.appendChild(b);
        });
      }

      previews.push(T.Preview(slide.querySelector('.hero-preview'), m.preview || {}));

      slide.querySelector('.hero-play').addEventListener('click', (e) => {
        e.stopPropagation();
        T.Audio.play('click');
        m.launch();
      });

      const dot = document.createElement('button');
      dot.className = 'hero-dot';
      dot.type = 'button';
      dot.setAttribute('aria-label', m.name);
      dot.addEventListener('click', () => go(i));
      dotsEl.appendChild(dot);
      dots.push(dot);
    });

    function go(i, quiet) {
      index = (i + MODES.length) % MODES.length;
      track.style.transform = `translateX(${-index * 100}%)`;
      slides.forEach((s, k) => s.classList.toggle('is-active', k === index));
      dots.forEach((d, k) => d.classList.toggle('is-active', k === index));
      $('screen-menu').style.setProperty('--accent', MODES[index].accent);
      previews.forEach((p, k) => (k === index ? p.start() : p.stop()));
      if (!quiet) T.Audio.play('move');
    }

    $('hero-prev').addEventListener('click', () => go(index - 1));
    $('hero-next').addEventListener('click', () => go(index + 1));

    // Trackpad / wheel — horizontal or vertical, debounced so one gesture = one step.
    const stage = track.parentElement;
    let wheelLock = 0;
    stage.addEventListener('wheel', (e) => {
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(d) < 6) return;
      const now = performance.now();
      if (now < wheelLock) { e.preventDefault(); return; }
      wheelLock = now + 380;
      go(index + (d > 0 ? 1 : -1));
      e.preventDefault();
    }, { passive: false });

    // Touch swipe.
    let sx = 0, sy = 0, sw = false;
    stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; sw = true; }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (!sw) return; sw = false;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) go(index + (dx < 0 ? 1 : -1));
    }, { passive: true });

    hero = {
      onKey(a) {
        if (a === 'left') go(index - 1);
        else if (a === 'right') go(index + 1);
        else if (a === 'launch') { T.Audio.play('click'); MODES[index].launch(); }
      },
      resize() { previews.forEach((p) => p.resize()); },
      step() { if (previews[index]) previews[index].step(); },
      render() { if (previews[index]) previews[index].render(); },
    };

    go(0, true);
    requestAnimationFrame(() => { hero.resize(); go(0, true); });
  }

  // --- Buttons ---------------------------------------------------------------
  function initButtons() {
    const click = (id, fn) => {
      const el = $(id);
      if (el) el.addEventListener('click', () => {
        T.Audio.play('click');
        fn();
      });
    };
    click('btn-settings', () => openSettings('menu'));
    click('btn-menu-loadout', () => hub.showHome());
    click('btn-ready', () => {
      const me = session && session.players.find((x) => x.id === session.you);
      net.send('ready', { ready: !(me && me.ready) });
    });
    click('btn-lobby-leave', leaveBattle);
    click('btn-rematch', () => {
      // Local bot matches have no lobby — rematch straight away.
      if (session && session.isLocal) { T.Screens.hide(); startBotBattle(); return; }
      T.Screens.show('lobby'); setBattleChrome(false); appState = 'menu';
    });
    click('btn-standings-menu', leaveBattle);
    $('lobby-nick').addEventListener('change', () => {
      if (net && net.connected) sendHello();
    });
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
        // Bot battles are refereed locally: advance the opponent + match logic
        // right after the player's own step so both sims share the tick.
        if (session && session.stepLocal) session.stepLocal();
        playTime += 1 / 60;
      } else if (appState === 'spectating' && session && session.stepLocal) {
        session.stepLocal();               // keep watching the bot after a top-out
      }
    },
    render(dt) {
      bgTime += dt;
      const level = game ? game.state.level : 1;
      T.Renderer.drawBackground(bgTime, level);

      // The gameplay stage stays hidden on every out-of-game screen so the
      // backdrop art reads clean behind the menus.
      const cur = T.Screens.current;
      const inMenu = cur === 'menu';
      document.body.classList.toggle('menu-open',
        inMenu || cur === 'home' || cur === 'loadout' || cur === 'shop' || cur === 'stats');
      if (inMenu && hero) {
        hero.step();
        hero.render();
      } else {
        const g = game || menuGame;
        if (g) T.Renderer.drawBoard(g);
      }

      T.Renderer.drawFx(dt);
      if (game) T.Hud.update(game, playTime);
      if (mode === 'battle' && session) {
        shop.refresh();
        T.Hud.setQueueBlind(session.isQueueBlinded());
      }
    },
  });

  // --- Boot ------------------------------------------------------------------
  async function boot() {
    T.Hud.init();
    T.Screens.init();
    T.Renderer.init({
      wrap: $('well-inner'),
      bg: $('bg'),
      board: $('board'),
      fx: $('fx'),
      hold: $('hold'),
      hold2: $('hold2'),
      next: $('next'),
    });

    menuGame = T.Game({ seed: 1 });   // never stepped — just an empty board

    T.Renderer.setTheme(T.Themes.get(settings.theme));
    T.Renderer.resize();
    T.Profile.load();
    applySettings();
    initSettingsUi();
    initButtons();
    initHero();
    hub = T.Hub({
      onPlay: () => T.Screens.show('menu'),
      onAppearance: () => openSettings('home'),
      bestScore: () => scores.best,
      onPurchase: (kind) => {
        // A newly bought theme/skin becomes selectable immediately.
        if (kind === 'themes' || kind === 'blockStyles') refreshSettingsOptions();
      },
    });
    hub.init();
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
      if (hero) hero.resize();
    });

    // Menu keyboard navigation (only while the mode-select screen is up).
    window.addEventListener('keydown', (e) => {
      if (T.Screens.current !== 'menu' || !hero) return;
      if (e.target instanceof Element && e.target.closest('input, select, textarea, summary')) return;
      if (e.code === 'ArrowLeft') { hero.onKey('left'); e.preventDefault(); }
      else if (e.code === 'ArrowRight') { hero.onKey('right'); e.preventDefault(); }
      else if (e.code === 'Enter') { hero.onKey('launch'); e.preventDefault(); }
    });

    document.addEventListener('visibilitychange', () => {
      // Battle matches keep running server-side; pausing would only blind you.
      if (document.hidden && appState === 'playing' && mode === 'solo') pauseGame();
    });

    startLoadingScreen();

    // Wait for user-provided assets, reporting real progress to the loader.
    await T.Assets.init(window.TETRIS_ASSETS || {}, setLoadProgress);
    T.Renderer.setTheme(T.Themes.get(settings.theme));
    redrawPreviews();
    if (hero) hero.resize();
    applyBrandLogo();
    applyTileArt();

    setLoadProgress(1, 1, 'ready');
    await new Promise((r) => setTimeout(r, 260));   // let the bar reach 100%

    const ls = $('loading-screen');
    if (ls) ls.classList.add('done');

    // Flow: loading → home hub → (Play) mode select.
    T.Screens.show('home');
    hub.refresh();
    loop.start();
  }

  // --- Loading screen ---------------------------------------------------------
  const LOAD_TIPS = [
    'Hold a piece with C — swap it back on the next drop.',
    'A Tetris pays 20× a single line. Risk it.',
    'In battle, cooldowns — not price — stop ability spam.',
    'Equip your loadout before a match: only equipped abilities go on sale.',
    'Hard drop with Space for two points a row.',
    'T-spins beat back-to-back multipliers into your score.',
  ];

  function startLoadingScreen() {
    const tip = $('load-tip');
    if (tip) tip.textContent = LOAD_TIPS[Math.floor(Math.random() * LOAD_TIPS.length)];

    // Drifting tetrominoes behind the logo.
    const rain = $('load-rain');
    if (rain && !T.Fx.reduced) {
      const cols = ['#38d0f8', '#ffd54a', '#ff5c8a', '#8ee36b', '#7b9cff'];
      for (let i = 0; i < 14; i++) {
        const el = document.createElement('i');
        el.style.left = (Math.random() * 100) + '%';
        el.style.background = cols[i % cols.length];
        el.style.animationDuration = (5 + Math.random() * 6) + 's';
        el.style.animationDelay = (-Math.random() * 8) + 's';
        el.style.transform = `scale(${0.6 + Math.random() * 0.9})`;
        rain.appendChild(el);
      }
    }
  }

  function setLoadProgress(loaded, total, label) {
    const pct = total ? Math.round((loaded / total) * 100) : 100;
    const fill = $('load-fill'), num = $('load-pct'), what = $('load-what');
    if (fill) fill.style.width = pct + '%';
    if (num) num.textContent = pct;
    if (what) what.textContent = label || (loaded >= total ? 'ready' : 'loading assets');
  }

  /* The logo is a swappable asset: manifest `brand.logo` overrides the file. */
  function applyBrandLogo() {
    const img = T.Assets.image('brand.logo');
    if (!img) return;
    for (const el of document.querySelectorAll('.brand-logo')) el.src = img.src;
  }

  /* Home-tile artwork, also swappable (manifest `ui.<key>`). The supplied art
   * carries its own frame, so the tile sheds its border and dither when an
   * image lands; tiles without art keep the built-in SVG glyph. */
  function applyTileArt() {
    for (const tile of document.querySelectorAll('[data-art]')) {
      const img = T.Assets.image('ui.' + tile.dataset.art);
      if (!img) continue;
      const box = tile.querySelector('.tile-box, .play-box');
      if (!box) continue;
      box.innerHTML = '';
      const el = document.createElement('img');
      el.src = img.src;
      el.alt = '';
      el.className = 'tile-art';
      box.appendChild(el);
      tile.classList.add('has-art');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(globalThis.Tetris);
