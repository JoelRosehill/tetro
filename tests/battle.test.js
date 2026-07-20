/* Battle-mode tests: sim effects, economy math, purchase validation, and a
 * full end-to-end match over real WebSockets with two scripted clients.
 * Run: node tests/battle.test.js */
'use strict';

const path = require('path');
const ROOT = path.join(__dirname, '..');

['constants', 'rng', 'events', 'board', 'game'].forEach((f) =>
  require(path.join(ROOT, 'src', 'core', f + '.js')));
require(path.join(ROOT, 'src', 'net', 'protocol.js'));
const T = globalThis.Tetris;

const { EconomyManager, PAYOUT_MULTIPLIER } = require(path.join(ROOT, 'server', 'economy'));
const { buildCatalog } = require(path.join(ROOT, 'server', 'catalog'));
const { PayloadExecutor } = require(path.join(ROOT, 'server', 'payload'));

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else { failed++; console.error('  ✗ FAIL:', msg); }
}
function section(n) { console.log('•', n); }

// ============================ ECONOMY =======================================
section('economy payout scale');
{
  const eco = new EconomyManager({ cBase: 100, startingBalance: 0 });
  eco.register('a');
  assert(PAYOUT_MULTIPLIER[1] === 1, '1 line = 1x');
  assert(PAYOUT_MULTIPLIER[2] === 2, '2 lines = 2x');
  assert(PAYOUT_MULTIPLIER[3] === 3, '3 lines = 3x');
  assert(PAYOUT_MULTIPLIER[4] === 20, '4 lines = 20x (5x bonus on 4 blocks)');

  eco.onServerClear('a', { lines: 1 });
  assert(eco.balanceOf('a') === 100, 'single pays C_base');
  eco.onServerClear('a', { lines: 3 });
  assert(eco.balanceOf('a') === 400, 'triple pays 3·C_base');
  eco.onServerClear('a', { lines: 4 });
  assert(eco.balanceOf('a') === 2400, 'tetris pays 20·C_base');
  eco.onServerClear('a', { lines: 0 });
  assert(eco.balanceOf('a') === 2400, 'zero-line clear pays nothing');
}

section('atomic debit');
{
  const eco = new EconomyManager({ cBase: 100, startingBalance: 500 });
  eco.register('a');
  assert(eco.tryDebit('a', 300) === true, 'affordable debit succeeds');
  assert(eco.balanceOf('a') === 200, 'balance reduced');
  assert(eco.tryDebit('a', 300) === false, 'overdraft rejected');
  assert(eco.balanceOf('a') === 200, 'balance untouched after rejection');
  // Burst of purchases can never take the wallet negative.
  const eco2 = new EconomyManager({ cBase: 100, startingBalance: 1000 });
  eco2.register('b');
  let ok = 0;
  for (let i = 0; i < 20; i++) if (eco2.tryDebit('b', 300)) ok++;
  assert(ok === 3 && eco2.balanceOf('b') === 100, 'burst spending stops at funds (3 of 20 succeeded)');
}

// ============================ SIM EFFECTS ====================================
section('sim effects');
{
  // Gravity Dampener: -30% fall speed.
  const g = T.Game({ seed: 7, levelMode: 'timed' });
  g.step();
  g.scheduleEffect({ kind: 'gravity_scale', scale: 0.7, atFrame: g.state.frame + 1, durationFrames: 600 });
  g.step();
  assert(g.state.effects.some((e) => e.kind === 'gravity_scale'), 'gravity effect active');
  const eff = g.state.effects.find((e) => e.kind === 'gravity_scale');
  assert(eff.data.scale === 0.7, 'scale is 0.7 (-30%)');
  for (let i = 0; i < 605; i++) g.step();
  assert(!g.state.effects.some((e) => e.kind === 'gravity_scale'), 'gravity effect expires after 10s');
}
{
  // Input Inversion swaps L/R inside the sim.
  const g = T.Game({ seed: 7, levelMode: 'timed' });
  g.step();
  const x0 = g.state.active.x;
  g.moveLeft();
  assert(g.state.active.x === x0 - 1, 'normal left moves left');
  g.scheduleEffect({ kind: 'invert_lr', atFrame: g.state.frame + 1, durationFrames: 180 });
  g.step();
  const x1 = g.state.active.x;
  g.moveLeft();
  assert(g.state.active.x === x1 + 1, 'inverted left moves RIGHT');
  g.moveRight();
  assert(g.state.active.x === x1, 'inverted right moves LEFT');
  for (let i = 0; i < 185; i++) g.step();
  const x2 = g.state.active.x;
  g.moveLeft();
  assert(g.state.active.x === x2 - 1, 'inversion expires after 3s');
}
{
  // Line Excavator removes the bottom row and drops the stack.
  const g = T.Game({ seed: 7, levelMode: 'timed' });
  g.step();
  const R = T.C.ROWS;
  for (let x = 0; x < T.C.COLS; x++) {
    g.state.matrix[R - 1][x] = 'G';
    g.state.matrix[R - 2][x] = x < 5 ? 'I' : 0;
  }
  g.scheduleEffect({ kind: 'clear_bottom_row', atFrame: g.state.frame + 1 });
  g.step();
  const bottom = g.state.matrix[R - 1];
  assert(bottom.filter((c) => c === 'I').length === 5, 'stack dropped into the excavated row');
  assert(bottom.filter((c) => c === 'G').length === 0, 'garbage row destroyed');
}
{
  // Garbage Nuke: 4 rows, one shared hole column.
  const g = T.Game({ seed: 7, levelMode: 'timed' });
  g.step();
  g.scheduleEffect({ kind: 'garbage', rows: 4, holeColumn: 3, atFrame: g.state.frame + 1 });
  g.step();
  const R = T.C.ROWS;
  let holesAligned = true, garbageRows = 0;
  for (let y = R - 4; y < R; y++) {
    const row = g.state.matrix[y];
    if (row[3] !== 0) holesAligned = false;
    if (row.filter((c) => c === 'G').length === T.C.COLS - 1) garbageRows++;
  }
  assert(garbageRows === 4, 'four garbage rows injected');
  assert(holesAligned, 'all four rows share hole column 3');
}
{
  // Grid Expansion: second hold slot.
  const g = T.Game({ seed: 7, levelMode: 'timed' });
  g.step();
  assert(g.holdPiece(1) === false, 'second slot locked before purchase');
  g.scheduleEffect({ kind: 'hold_slots', slots: 2, atFrame: g.state.frame + 1 });
  g.step();
  assert(g.state.holdSlots === 2, 'holdSlots upgraded');
  const type = g.state.active.type;
  assert(g.holdPiece(1) === true, 'second slot usable after purchase');
  assert(g.state.hold2 === type, 'piece stored in slot 2');
  assert(g.state.hold === null, 'slot 1 untouched');
}

section('shared speed ramp');
{
  const g = T.Game({ seed: 7, levelMode: 'timed' });
  g.step();
  assert(g.state.level === 1, 'starts at level 1');
  for (let i = 0; i < T.C.RAMP_FRAMES_PER_LEVEL; i++) g.step();
  assert(g.state.level === 2, 'level rises with match time, not lines');
  assert(g.state.lines === 0, 'no lines were cleared');
  // Solo mode still uses line-based leveling.
  const solo = T.Game({ seed: 7 });
  solo.step();
  for (let i = 0; i < T.C.RAMP_FRAMES_PER_LEVEL; i++) solo.step();
  assert(solo.state.level === 1, 'solo mode ignores the timed ramp');
}

section('effect determinism (client prediction == server replay)');
{
  // Two sims, same seed, same actions, same scheduled effects at the same
  // frames must produce byte-identical state. This is the property the whole
  // authoritative-replay design rests on.
  const script = (g) => {
    for (let f = 0; f < 500; f++) {
      if (f === 100) g.scheduleEffect({ kind: 'garbage', rows: 4, holeColumn: 6, atFrame: 130 });
      if (f === 200) g.scheduleEffect({ kind: 'invert_lr', atFrame: 230, durationFrames: 180 });
      if (f === 300) g.scheduleEffect({ kind: 'gravity_scale', scale: 0.7, atFrame: 330, durationFrames: 600 });
      if (f === 400) g.scheduleEffect({ kind: 'clear_bottom_row', atFrame: 430 });
      if (f % 40 === 5) g.moveLeft();
      if (f % 40 === 15) g.rotate(1);
      if (f % 40 === 25) g.moveRight();
      if (f % 80 === 60) g.hardDrop();
      g.step();
    }
  };
  const a = T.Game({ seed: 999, levelMode: 'timed' });
  const b = T.Game({ seed: 999, levelMode: 'timed' });
  script(a); script(b);
  assert(JSON.stringify(a.snapshot()) === JSON.stringify(b.snapshot()),
    'identical seeds + actions + effects produce identical state');
  // Control: the same seed and actions WITHOUT the effects must diverge —
  // otherwise the test above would pass even if effects did nothing.
  const c = T.Game({ seed: 999, levelMode: 'timed' });
  for (let f = 0; f < 500; f++) {
    if (f % 40 === 5) c.moveLeft();
    if (f % 40 === 15) c.rotate(1);
    if (f % 40 === 25) c.moveRight();
    if (f % 80 === 60) c.hardDrop();
    c.step();
  }
  assert(JSON.stringify(a.snapshot()) !== JSON.stringify(c.snapshot()),
    'effects actually change the outcome (control run diverges)');

  // A sim told to apply garbage at a different frame reaches a different
  // board — this is why the server pins an absolute activationFrame rather
  // than saying "apply now".
  const mk = (at) => {
    const g = T.Game({ seed: 555, levelMode: 'timed' });
    for (let f = 0; f < 200; f++) {
      if (f === 10) g.scheduleEffect({ kind: 'garbage', rows: 4, holeColumn: 6, atFrame: at });
      if (f % 20 === 3) g.moveLeft();
      if (f % 20 === 11) g.hardDrop();
      g.step();
    }
    return JSON.stringify(g.snapshot());
  };
  assert(mk(15) !== mk(120), 'garbage timing changes the resulting board');
}

// ============================ PURCHASE VALIDATION ============================
section('purchase validation');
{
  const cBase = 100;
  const catalog = buildCatalog(cBase);
  const eco = new EconomyManager({ cBase, startingBalance: 0 });
  eco.register('a'); eco.register('b');

  const sent = [];
  const scheduled = [];
  const room = {
    frame: 0,
    EFFECT_DELAY: 30,
    isAlive: (id) => ['a', 'b'].includes(id),
    nameOf: (id) => id,
    targetFrame: () => 0,
    rollHoleColumn: () => 4,
    scheduleSimEffect: (t, e) => scheduled.push([t, e]),
    broadcast: (t, p) => sent.push(['bc', t, p]),
    sendTo: (id, t, p) => sent.push([id, t, p]),
  };
  const ex = new PayloadExecutor(room, eco, catalog);

  // Broke player.
  ex.handlePurchase('a', { nonce: '1', abilityId: 'garbage_nuke', targetId: 'b' });
  let last = sent[sent.length - 1];
  assert(last[2].ok === false && last[2].reason === 'insufficient_funds', 'broke player rejected');
  assert(scheduled.length === 0, 'no effect scheduled on rejection');

  // Fund and retry.
  eco.credit('a', 2000, 'clear');
  ex.handlePurchase('a', { nonce: '2', abilityId: 'garbage_nuke', targetId: 'b' });
  assert(eco.balanceOf('a') === 0, 'high tier costs 20·C_base');
  assert(scheduled.length === 1 && scheduled[0][0] === 'b', 'effect targets the opponent');
  assert(scheduled[0][1].kind === 'garbage' && scheduled[0][1].rows === 4, '4 garbage rows');
  assert(scheduled[0][1].holeColumn === 4, 'server-rolled hole column used');
  assert(scheduled[0][1].atFrame === 30, 'activation is EFFECT_DELAY frames ahead');

  // Idempotency: replayed nonce must not double-charge.
  eco.credit('a', 2000, 'clear');
  const before = eco.balanceOf('a');
  ex.handlePurchase('a', { nonce: '2', abilityId: 'garbage_nuke', targetId: 'b' });
  assert(eco.balanceOf('a') === before, 'duplicate nonce ignored (no double charge)');

  // Unknown ability.
  ex.handlePurchase('a', { nonce: '4', abilityId: 'free_win', targetId: 'b' });
  last = sent[sent.length - 1];
  assert(last[2].reason === 'unknown_ability', 'unknown ability rejected');

  // Self-targeting an attack is rejected. Fresh executor: the nuke above put
  // that ability on cooldown, and cooldown is checked before target validity.
  const ecoS = new EconomyManager({ cBase, startingBalance: 100000 });
  ecoS.register('a');
  const sentS = [];
  const exS = new PayloadExecutor(
    Object.assign({}, room, { frame: 0, sendTo: (id, t, p) => sentS.push([id, t, p]), broadcast: () => {} }),
    ecoS, catalog);
  exS.handlePurchase('a', { nonce: 's1', abilityId: 'garbage_nuke', targetId: 'a' });
  assert(sentS[sentS.length - 1][2].reason === 'invalid_target', 'cannot nuke yourself');
  assert(ecoS.balanceOf('a') === 100000, 'rejected self-nuke costs nothing');

  // Rate limiting: use three DIFFERENT abilities so per-ability cooldowns
  // can't be what stops the third one.
  const eco2 = new EconomyManager({ cBase, startingBalance: 100000 });
  eco2.register('a');
  const room2 = Object.assign({}, room, { frame: 0 });
  const ex2 = new PayloadExecutor(room2, eco2, catalog);
  const burst = ['line_excavator', 'gravity_dampener', 'grid_expansion'];
  let accepted = 0;
  burst.forEach((id, i) => {
    if (ex2.handlePurchase('a', { nonce: 'r' + i, abilityId: id })) accepted++;
  });
  assert(accepted === 2, 'rate limit caps purchases per second (got ' + accepted + ')');
  // After the window passes, buying resumes.
  room2.frame = 120;
  assert(ex2.handlePurchase('a', { nonce: 'r9', abilityId: 'grid_expansion' }) === true,
    'purchases resume after the rate-limit window');

  // Grid Expansion is once per match.
  const eco3 = new EconomyManager({ cBase, startingBalance: 100000 });
  eco3.register('a');
  const ex3 = new PayloadExecutor(Object.assign({}, room, { frame: 0 }), eco3, catalog);
  ex3.handlePurchase('a', { nonce: 'g1', abilityId: 'grid_expansion' });
  ex3.room.frame = 600;
  ex3.handlePurchase('a', { nonce: 'g2', abilityId: 'grid_expansion' });
  const lastMsg = sent[sent.length - 1];
  assert(lastMsg[2].reason === 'already_owned' || eco3.balanceOf('a') === 100000 - 2000,
    'grid expansion cannot be bought twice');

  // Cooldown.
  const eco4 = new EconomyManager({ cBase, startingBalance: 100000 });
  eco4.register('a');
  const room4 = Object.assign({}, room, { frame: 0 });
  const ex4 = new PayloadExecutor(room4, eco4, catalog);
  ex4.handlePurchase('a', { nonce: 'c1', abilityId: 'line_excavator' });
  room4.frame = 10;
  const before4 = eco4.balanceOf('a');
  ex4.handlePurchase('a', { nonce: 'c2', abilityId: 'line_excavator' });
  assert(eco4.balanceOf('a') === before4, 'purchase during cooldown is free-of-charge rejected');
  room4.frame = 300;
  ex4.handlePurchase('a', { nonce: 'c3', abilityId: 'line_excavator' });
  assert(eco4.balanceOf('a') < before4, 'purchase allowed after cooldown expires');
}

// ============================ PAYOUT WIRING ==================================
section('payouts come from the server sim only');
{
  const { Room } = require(path.join(ROOT, 'server', 'room'));
  const room = new Room('pay', { cBase: 100 });
  const mk = (id, name) => ({ id, name, ready: false, inMatch: false, send: () => {} });
  room.add(mk('a', 'A'));
  room.add(mk('b', 'B'));
  room.startMatch();
  room.stopLoop();          // drive the sims manually

  const sim = room.players.get('a').sim;
  const R = T.C.ROWS;
  // Set up a tetris: rows 20-23 filled except column 6.
  for (let y = R - 4; y < R; y++) {
    for (let x = 0; x < T.C.COLS; x++) if (x !== 6) sim.state.matrix[y][x] = 'G';
  }
  sim.state.active = { type: 'I', rot: 1, x: 4, y: R - 5 };
  const before = room.economy.balanceOf('a');
  sim.hardDrop();
  assert(room.economy.balanceOf('a') === before + 2000,
    'a tetris on the server sim pays 20·C_base automatically');

  // Line Excavator clears a row but must NOT mint currency.
  const sim2 = room.players.get('b').sim;
  for (let x = 0; x < T.C.COLS; x++) sim2.state.matrix[R - 1][x] = 'G';
  const beforeB = room.economy.balanceOf('b');
  sim2.scheduleEffect({ kind: 'clear_bottom_row', atFrame: sim2.state.frame + 1 });
  sim2.step();
  assert(sim2.state.matrix[R - 1].every((c) => c === 0), 'excavator removed the row');
  assert(room.economy.balanceOf('b') === beforeB,
    'shop-caused clears pay nothing (no currency printing exploit)');

  // Top-out on the server sim eliminates the player.
  const simA = room.players.get('a').sim;
  simA.events.emit('gameover', { reason: 'test' });
  assert(room.players.get('a').eliminated === true, 'server top-out eliminates');
  assert(room.players.get('a').placement === 2, 'placement assigned from the bottom up');
  room.stopLoop();
}

// ============================ END-TO-END MATCH ===============================
section('end-to-end match over WebSocket');

const WebSocket = require(path.join(ROOT, 'server', 'node_modules', 'ws'));
const { spawn } = require('child_process');

function makeClient(port, name, onMsg) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const state = { name, id: null, wallet: 0, catalog: null, seed: null, msgs: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    state.msgs.push(m.type);
    if (m.type === 'welcome') state.id = m.payload.id;
    if (m.type === 'wallet') state.wallet = m.payload.balance;
    if (m.type === 'match_start') {
      state.catalog = m.payload.catalog;
      state.seed = m.payload.seed;
      state.you = m.payload.you;
    }
    if (onMsg) onMsg(state, m.type, m.payload);
  });
  state.send = (type, payload) => ws.send(JSON.stringify({ type, payload: payload || {} }));
  state.close = () => ws.close();
  state.ready = new Promise((res) => ws.on('open', res));
  return state;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async function e2e() {
  const PORT = 8199;
  const srv = spawn('node', [path.join(ROOT, 'server', 'index.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT) }),
    stdio: 'ignore',
  });
  await sleep(700);

  try {
    let ended = null;
    const a = makeClient(PORT, 'Alice', (s, t, p) => { if (t === 'match_end') ended = p; });
    const b = makeClient(PORT, 'Bob');
    await Promise.all([a.ready, b.ready]);

    a.send('hello', { name: 'Alice', room: 'test' });
    b.send('hello', { name: 'Bob', room: 'test' });
    await sleep(200);
    assert(a.id && b.id && a.id !== b.id, 'both clients received distinct ids');

    a.send('ready', { ready: true });
    b.send('ready', { ready: true });
    await sleep(3800);   // countdown (3.2s) + start

    assert(a.msgs.includes('match_start'), 'match started for Alice');
    assert(b.msgs.includes('match_start'), 'match started for Bob');
    assert(typeof a.seed === 'number' && a.seed !== b.seed, 'each player gets their own seed');
    assert(Array.isArray(a.catalog) && a.catalog.length === 6, 'catalog of 6 abilities delivered');

    const nuke = a.catalog.find((x) => x.id === 'garbage_nuke');
    assert(nuke.cost === 2000, 'high tier = 20·C_base with default C_base=100');

    // Alice can't afford anything yet.
    a.send('purchase', { nonce: 'x1', abilityId: 'garbage_nuke', targetId: b.id });
    await sleep(150);
    assert(a.msgs.includes('purchase_result'), 'purchase result returned');
    assert(a.wallet === 0, 'no funds deducted from an empty wallet');

    // Boards broadcast to spectators.
    await sleep(300);
    assert(a.msgs.includes('boards'), 'opponent board snapshots are broadcast');

    // Drive Alice into a top-out by hard-dropping constantly; the server sim
    // is authoritative, so this ends the match without any client saying so.
    for (let i = 0; i < 400; i++) {
      a.send('input', { actions: [[i * 3, 'H']] });
      if (i % 40 === 0) await sleep(30);
    }
    await sleep(2500);

    assert(a.msgs.includes('eliminated') || ended !== null,
      'server detected a top-out from its own simulation');
    if (ended) {
      assert(ended.standings.length === 2, 'standings include both players');
      assert(ended.standings[0].placement === 1, 'a winner was declared');
    }

    a.close(); b.close();
    await sleep(150);
  } finally {
    srv.kill();
    await sleep(150);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
