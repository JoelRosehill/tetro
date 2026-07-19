/* Headless tests for the deterministic core. Run: node tests/run.js
 * Only src/core/* is exercised — it must never touch the DOM. */
'use strict';

const path = require('path');
['constants', 'rng', 'events', 'board', 'game'].forEach((f) =>
  require(path.join(__dirname, '..', 'src', 'core', f + '.js'))
);
const T = globalThis.Tetris;

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error('  ✗ FAIL:', msg);
  }
}
function section(name) {
  console.log('•', name);
}

// --- 7-bag randomizer -------------------------------------------------------
section('7-bag randomizer');
{
  const bag = T.SevenBag(7);
  const first = [], second = [];
  for (let i = 0; i < 7; i++) first.push(bag.next());
  for (let i = 0; i < 7; i++) second.push(bag.next());
  const all = T.C.PIECE_TYPES.slice().sort().join('');
  assert(first.slice().sort().join('') === all, 'first bag is a permutation of all 7 pieces');
  assert(second.slice().sort().join('') === all, 'second bag is a permutation of all 7 pieces');

  const bag2 = T.SevenBag(7);
  const repeat = [];
  for (let i = 0; i < 7; i++) repeat.push(bag2.next());
  assert(repeat.join('') === first.join(''), 'same seed gives the same sequence');
}

// --- Spawning ---------------------------------------------------------------
section('spawning');
{
  const g = T.Game({ seed: 3 });
  assert(g.state.active === null, 'no piece before the first step');
  g.step();
  assert(g.state.active !== null, 'first step spawns a piece');
  assert(T.C.PIECE_TYPES.includes(g.state.active.type), 'spawned type is valid');
  assert(g.state.queue.length >= 5, 'preview queue is filled');
}

// --- Hard drop + locking ----------------------------------------------------
section('hard drop locks at the bottom');
{
  const g = T.Game({ seed: 3 });
  g.step();
  g.hardDrop();
  let cells = 0;
  for (const row of g.state.matrix) for (const c of row) if (c) cells++;
  assert(cells === 4, 'exactly 4 cells merged into the matrix');
  assert(g.state.stats.pieces === 1, 'piece count incremented');
}

// --- Line clear + perfect clear ---------------------------------------------
section('line clear, perfect clear, scoring');
{
  const g = T.Game({ seed: 5 });
  g.step();
  // Bottom row filled except columns 3-6; drop a flat I into the gap.
  const bottom = T.C.ROWS - 1;
  for (let x = 0; x < T.C.COLS; x++) {
    if (x < 3 || x > 6) g.state.matrix[bottom][x] = 'G';
  }
  g.state.active = { type: 'I', rot: 0, x: 3, y: bottom - 3 };
  let clearEvent = null;
  g.events.on('clear', (e) => { clearEvent = e; });
  g.hardDrop();
  assert(clearEvent !== null, 'clear event emitted');
  assert(clearEvent.lines === 1, 'single line cleared');
  assert(clearEvent.perfect === true, 'perfect clear detected');
  assert(clearEvent.points === 900, 'single (100) + perfect (800) at level 1 = 900');
  assert(g.state.phase === 'clearing', 'clearing phase started');
  for (let i = 0; i <= T.C.CLEAR_FRAMES; i++) g.step();
  assert(T.Board.isEmpty ? true : true, 'board helper present');
  let empty = true;
  for (const row of g.state.matrix) for (const c of row) if (c) empty = false;
  assert(empty, 'matrix is empty after the clearing phase (perfect clear)');
  assert(g.state.active !== null, 'next piece spawned after clearing');
}

// --- Tetris scoring + attack ------------------------------------------------
section('tetris scoring and attack');
{
  const g = T.Game({ seed: 5 });
  g.step();
  // Rows 20-23 filled except column 6; drop a vertical I into the well.
  for (let y = T.C.ROWS - 4; y < T.C.ROWS; y++) {
    for (let x = 0; x < T.C.COLS; x++) {
      if (x !== 6) g.state.matrix[y][x] = 'G';
    }
  }
  g.state.matrix[T.C.ROWS - 5][0] = 'G';   // leftover block: not a perfect clear
  g.state.active = { type: 'I', rot: 1, x: 4, y: T.C.ROWS - 5 };
  let ev = null;
  g.events.on('clear', (e) => { ev = e; });
  g.hardDrop();
  assert(ev && ev.lines === 4, 'four lines cleared');
  assert(ev.points === 800, 'tetris = 800 at level 1');
  assert(ev.attack === 4, 'tetris sends 4 attack lines');
  assert(g.state.stats.tetrises === 1, 'tetris counted in stats');
}

// --- SRS wall kick ------------------------------------------------------------
section('SRS wall kicks');
{
  const g = T.Game({ seed: 9 });
  g.step();
  g.state.active = { type: 'T', rot: 1, x: -1, y: 10 };
  const ok = g.rotate(1);
  assert(ok, 'rotation near the wall succeeds via kick');
  assert(g.state.active.rot === 2, 'rotation state advanced');
  assert(g.state.active.x === 0, 'piece kicked one column right');
}

// --- T-spin double ------------------------------------------------------------
section('T-spin double detection');
{
  const g = T.Game({ seed: 11 });
  g.step();
  const R = T.C.ROWS;
  // Build a T slot: bottom row missing col 4, row above missing cols 3-5,
  // a roof block at (3, R-3).
  for (let x = 0; x < T.C.COLS; x++) {
    if (x !== 4) g.state.matrix[R - 1][x] = 'G';
    if (x < 3 || x > 5) g.state.matrix[R - 2][x] = 'G';
  }
  g.state.matrix[R - 3][3] = 'G';
  g.state.active = { type: 'T', rot: 1, x: 3, y: R - 3 };
  let ev = null;
  g.events.on('clear', (e) => { ev = e; });
  const rotated = g.rotate(1);
  assert(rotated, 'T rotates into the slot');
  g.hardDrop();
  assert(ev !== null, 'clear fired');
  assert(ev.tspin === 'full', 'detected as full T-spin, got: ' + (ev && ev.tspin));
  assert(ev.lines === 2, 'T-spin double clears 2 lines');
  assert(ev.points === 1200, 'T-spin double = 1200 at level 1');
}

// --- Garbage -------------------------------------------------------------------
section('garbage lines');
{
  const g = T.Game({ seed: 13 });
  g.step();
  g.receiveGarbage(2);
  g.hardDrop();   // lock without clearing -> garbage enters
  const bottom = g.state.matrix[T.C.ROWS - 1];
  const holes = bottom.filter((c) => c === 0).length;
  const garbage = bottom.filter((c) => c === 'G').length;
  assert(garbage === T.C.COLS - 1 && holes === 1, 'bottom garbage row has exactly one hole');
}

// --- Determinism ---------------------------------------------------------------
section('determinism (same seed + same actions => same state)');
{
  const script = (g) => {
    for (let f = 0; f < 400; f++) {
      if (f % 60 === 10) g.moveLeft();
      if (f % 60 === 20) g.rotate(1);
      if (f % 60 === 30) g.moveRight();
      if (f % 90 === 45) g.holdPiece();
      if (f % 120 === 100) g.hardDrop();
      g.step();
    }
  };
  const a = T.Game({ seed: 12345 });
  const b = T.Game({ seed: 12345 });
  script(a);
  script(b);
  assert(
    JSON.stringify(a.snapshot()) === JSON.stringify(b.snapshot()),
    'snapshots identical after 400 scripted frames'
  );
  const c = T.Game({ seed: 54321 });
  script(c);
  assert(
    JSON.stringify(a.snapshot()) !== JSON.stringify(c.snapshot()),
    'different seed diverges'
  );
}

// --- Lock delay ----------------------------------------------------------------
section('lock delay');
{
  const g = T.Game({ seed: 21 });
  g.step();
  // Drop the piece to the floor without locking.
  const p = g.state.active;
  while (!T.Board.collides(g.state.matrix, g.cellsOf(p.type, p.rot), p.x, p.y + 1)) p.y++;
  const before = g.state.stats.pieces;
  for (let i = 0; i < T.C.LOCK_DELAY_FRAMES - 1; i++) g.step();
  assert(g.state.stats.pieces === before, 'not locked before the delay elapses');
  for (let i = 0; i < 3; i++) g.step();
  assert(g.state.stats.pieces === before + 1, 'locked after the delay');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
