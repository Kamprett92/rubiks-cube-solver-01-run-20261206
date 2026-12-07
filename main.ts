// Rubik's Cube solver entry: Kociemba two-phase with a fixed node budget.
//
// Reads every /input/<id>/cube.txt (or $MAKEFUN_INPUT_DIR) and writes the
// move list to /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR).
// Deterministic: the whole run is bounded by a fixed node budget, never by
// the wall clock, and it reads no clock, environment (beyond the two input /
// output directory overrides the harness itself sets) or file outside
// /bot, /input, /output and /tmp as a source of variation, so two runs write
// byte-identical outputs.
//
// Method (solver.mjs, derived from the kit's two-phase baseline, MIT):
// phase 1 reaches the subgroup <U, D, R2, F2, L2, B2> guided by combined
// pruning tables (slice+flip, slice+twist, twist+flip), phase 2 finishes
// inside it. The driver runs in phases, cheapest first, so every cube is
// answered even if the budget runs out:
//   0. a first solution of at most 22 moves for every cube (cheap, and the
//      baseline's own stopping point), so 10/10 are solved no matter what;
//   A. shorten to at most 20 moves: the cube, then its inverse (the inverse
//      is often far cheaper to solve, and its solution inverts back), then
//      the cube again with a larger cap;
//   B. shorten one more move where it is cheap: passes over the cubes,
//      shortest first (each move saved is worth the most there), cube then
//      inverse, until the budget is spent or nothing improves.
// A shared node budget caps all search in the run; per-attempt caps bound
// any single search. No cube is ever left unanswered for a longer search.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, invertCube, invertMoves, solve } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** The whole run's search budget, in nodes. The only bound on work. */
const BUDGET = { remaining: 70_000_000 };
/** Per-attempt node caps. */
const CAP_FIRST_20 = 2_000_000;
const CAP_INV_20 = 8_000_000;
const CAP_SECOND_20 = 10_000_000;
const CAP_IMPROVE = 2_000_000;

initTables();

interface Entry {
  id: string;
  cube: Cube;
  inv: Cube;
  best: number[];
}

const entries: Entry[] = [];
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) {
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), '\n');
    continue;
  }
  entries.push({ id, cube, inv: invertCube(cube), best: [] });
}

/** One bounded first-solution attempt; null when none fits in the cap. */
function attempt(cube: Cube, maxLength: number, cap: number): number[] | null {
  const r = solve(cube, { maxLength, first: true, nodes: cap, budget: BUDGET });
  return r.moves;
}

/** Phase 0: a <=22-move solution for every cube, the safety net. */
for (const e of entries) {
  e.best = attempt(e.cube, 22, Infinity) ?? [];
}

/** Phase A: shorten every cube to at most 20 moves. */
for (const e of entries) {
  if (e.best.length <= 20) continue;
  const a = attempt(e.cube, 20, CAP_FIRST_20);
  if (a !== null) {
    e.best = a;
    continue;
  }
  const b = attempt(e.inv, 20, CAP_INV_20);
  if (b !== null) {
    e.best = invertMoves(b);
    continue;
  }
  const c = attempt(e.cube, 20, CAP_SECOND_20);
  if (c !== null) e.best = c;
}

/** One improvement pass over `list`: each cube one move shorter if it comes cheap. Returns the cubes that improved. */
function improvePass(list: Entry[]): Entry[] {
  const improved: Entry[] = [];
  // Longest first: a move saved from 20 is far more likely to be found
  // than one saved from 19, for a nearly equal score gain.
  const order = list
    .filter((e) => e.best.length > 17)
    .sort((a, b) => b.best.length - a.best.length || (a.id < b.id ? -1 : 1));
  for (const e of order) {
    const target = e.best.length - 1;
    const a = attempt(e.cube, target, CAP_IMPROVE);
    if (a !== null) {
      e.best = a;
      improved.push(e);
      continue;
    }
    const b = attempt(e.inv, target, CAP_IMPROVE);
    if (b !== null) {
      e.best = invertMoves(b);
      improved.push(e);
    }
  }
  return improved;
}

/**
 * Phase B: improve while the budget lasts. Each pass only retries the cubes
 * the previous pass shortened (retrying a failed cube with the same cap
 * would deterministically fail again), so passes stop on their own when
 * nothing improves or a cube reaches 17 moves.
 */
let round: Entry[] = entries;
while (round.length > 0) {
  const improved = improvePass(round);
  if (improved.length === 0) break;
  round = improved;
}

for (const e of entries) {
  mkdirSync(join(O, e.id), { recursive: true });
  writeFileSync(join(O, e.id, 'solution.txt'), e.best.map(moveName).join(' ') + '\n');
}
