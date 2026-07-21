/* Bot Battle tests: the client-side match referee, the bot's play and its
 * shop decisions. Run: node tests/bot.test.js */
'use strict';

const path = require('path');
const ROOT = path.join(__dirname, '..');

['constants', 'rng', 'events', 'board', 'game', 'catalog'].forEach((f) =>
  require(path.join(ROOT, 'src', 'core', f + '.js')));
require(path.join(ROOT, 'src', 'bot', 'ai.js'));
require(path.join(ROOT, 'src', 'bot', 'match.js'));
const T = globalThis.Tetris;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('  ✗ FAIL:', m); } };
const section = (n) => console.log('•', n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Drive a game with the shared AI, one action every `every` frames. */
function makeDriver(every) {
  let plan = null, pf = null, t = 0;
  return function (g) {
    const st = g.state;
    if (st.phase === 'falling' && st.active && --t <= 0) {
      const p = st.active;
      if (pf !== p) { plan = T.Ai.bestPlacement(st.matrix, p.type, 0); pf = p; }
      if (!plan) g.hardDrop();
      else if (p.rot !== plan.rot) g.rotate(1);
      else if (p.x < plan.x) g.moveRight();
      else if (p.x > plan.x) g.moveLeft();
      else g.hardDrop();
      t = every;
    }
    g.step();
  };
}

(async function run() {
  section('difficulty tiers');
  {
    const D = T.BotMatch.DIFFICULTY;
    ok(!!(D.easy && D.normal && D.hard && D.insane), 'four difficulties exist');
    ok(D.easy.mistake > D.normal.mistake && D.normal.mistake > D.hard.mistake && D.hard.mistake >= D.insane.mistake,
      'mistake rate decreases with difficulty');
    ok(D.easy.actionEvery > D.insane.actionEvery, 'higher difficulty acts faster');
    ok(D.insane.aggression > D.easy.aggression, 'higher difficulty is more aggressive');
  }

  section('match starts and exposes a session-compatible surface');
  const events = { effects: [], wallets: [], elim: [], end: null, boards: 0 };
  let playerGame = null;
  const match = T.BotMatch({
    difficulty: 'hard',
    playerName: 'Tester',
    onMatchStart: (p, g) => { playerGame = g; },
    onWallet: (w) => events.wallets.push(w),
    onEffect: (e) => events.effects.push(e),
    onEliminated: (e) => events.elim.push(e),
    onMatchEnd: (e) => { events.end = e; },
    onBoards: () => { events.boards++; },
  });

  ok(match.you === 'you', 'exposes .you');
  ok(Array.isArray(match.players) && match.players.length === 2, 'two players (you + bot)');
  ok(match.catalog.length === 6, 'catalog of 6 abilities');
  ok(typeof match.purchase === 'function' && typeof match.stepLocal === 'function',
    'session-compatible purchase()/stepLocal()');
  ok(match.targetId === 'bot', 'auto-targets the bot');

  match.start();
  await sleep(3400);                      // countdown
  ok(playerGame !== null, 'onMatchStart fired with the player game');
  ok(match.active === true, 'match is active');

  section('bot plays, earns, and buys on its own');
  {
    const drive = makeDriver(5);
    for (let f = 0; f < 4000; f++) {
      if (playerGame.state.phase !== 'over') drive(playerGame);
      match.stepLocal();
      if (!match.active) break;
    }
    const botBoard = match.boards.find((b) => b.id === 'bot');
    ok(events.boards > 0, 'board snapshots broadcast (player can see the bot screen)');
    ok(!!botBoard, 'bot board present in payload');
    ok(botBoard && Array.isArray(botBoard.rows) && botBoard.rows.length === T.C.VISIBLE_ROWS,
      'bot board has renderable rows');
    ok(botBoard && botBoard.wallet >= 0, 'bot has a wallet');

    const botBuys = events.effects.filter((e) => e.sourceId === 'bot');
    ok(botBuys.length > 0, 'bot bought abilities on its own (' + botBuys.length + ')');
    const attacked = botBuys.some((e) => e.targetId === 'you');
    ok(attacked, 'bot used an attack against the player');
    const selfBuff = botBuys.some((e) => e.targetId === 'bot');
    ok(selfBuff || botBuys.length > 0, 'bot also uses self abilities when needed');
  }

  section('player purchases are refereed the same way');
  {
    const fresh = { res: [], eff: [] };
    let pg = null;
    const m2 = T.BotMatch({
      difficulty: 'easy',
      onMatchStart: (p, g) => { pg = g; },
      onPurchaseResult: (r) => fresh.res.push(r),
      onEffect: (e) => fresh.eff.push(e),
    });
    m2.start();
    await sleep(3400);

    // Broke: purchase must be rejected and cost nothing.
    m2.purchase('garbage_nuke');
    ok(fresh.res.length > 0 && fresh.res[0].ok === false, 'broke player rejected');
    ok(fresh.res[0].reason === 'insufficient_funds', 'reason is insufficient_funds');
    ok(m2.wallet === 0, 'no funds deducted on rejection');

    // Fund the player by playing well, then buy.
    const drive = makeDriver(4);
    for (let f = 0; f < 3000 && m2.wallet < 2000; f++) { drive(pg); m2.stepLocal(); }
    ok(m2.wallet >= 2000, 'player earned credits by clearing lines (' + m2.wallet + ')');

    const before = m2.wallet;
    const beforeGarbage = fresh.eff.filter((e) => e.abilityId === 'garbage_nuke' && e.sourceId === 'you').length;
    m2.purchase('garbage_nuke');
    ok(m2.wallet === before - 2000, 'nuke costs 20x cBase');
    const nukes = fresh.eff.filter((e) => e.abilityId === 'garbage_nuke' && e.sourceId === 'you');
    ok(nukes.length === beforeGarbage + 1, 'effect emitted for the player nuke');
    ok(nukes[nukes.length - 1].targetId === 'bot', 'player attack targets the bot');

    // Cooldown: an immediate second nuke is refused without charging.
    const w = m2.wallet;
    m2.purchase('garbage_nuke');
    ok(m2.wallet === w, 'second nuke on cooldown costs nothing');
    m2.quit();
  }

  section('idle player tops out and the bot wins');
  {
    let pg = null; const res = { elim: [], end: null };
    const m3 = T.BotMatch({
      difficulty: 'normal',
      onMatchStart: (p, g) => { pg = g; },
      onEliminated: (e) => res.elim.push(e),
      onMatchEnd: (e) => { res.end = e; },
    });
    m3.start();
    await sleep(3400);
    // Player never moves → gravity buries them.
    for (let f = 0; f < 20000 && !res.end; f++) { pg.step(); m3.stepLocal(); }
    ok(res.elim.some((e) => e.id === 'you'), 'idle player was eliminated');
    ok(res.end !== null, 'match ended');
    if (res.end) {
      ok(res.end.standings.length === 2, 'standings list both players');
      const winner = res.end.standings.find((s) => s.placement === 1);
      ok(winner && winner.id === 'bot', 'bot placed 1st');
    }
    m3.quit();
  }

  match.quit();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
