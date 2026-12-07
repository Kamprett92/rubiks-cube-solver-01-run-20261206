[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Kamprett92/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Kamprett92/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

# Rubik's Cube Solver — Kociemba Two-Phase, Node-Budgeted

A fast, deterministic Rubik's Cube solver implementing Herbert Kociemba's
two-phase algorithm in TypeScript (Node 22, no dependencies, no network).
It reads each cube from `/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR`)
and writes the move list to `/output/<id>/solution.txt` (or
`$MAKEFUN_OUTPUT_DIR`), creating each output directory itself.

## Results on the kit's practice set

| | score | solved | time |
| --- | --- | --- | --- |
| this entry | **692,437** | 10/10 | ~13 s |
| house baseline two-phase 1.0.0 | 585,405 | 10/10 | ~6.4 s |

Solution lengths on the practice set: 19, 20, 20, 20, 19, 20, 20, 19, 20, 16
moves (par 14–16). Two runs write byte-identical outputs, including when
pinned to a single CPU (14 s there). The whole run stays far under the
60-second wall even on a slower single CPU, because all work is bounded by
a fixed node budget, never by the wall clock.

## Method

**Phase 1** moves the cube into the subgroup H (all corners and edges
correctly oriented, slice edges in the slice), using three coordinates:
corner twist (3^7), edge flip (2^11) and the slice coordinate. The search
is guided by three pruning tables at once — (slice, flip), (slice, twist)
and the combined (twist, flip) product table, which is the exact distance
in the twist/flip space and prunes the phase-1 tree far harder than the
separate tables alone.

**Phase 2** solves inside H using only the ten H-moves (quarter turns of
U/D, half turns of F/B/L/R), with corner-permutation, edge-permutation and
slice-permutation coordinates and combined (slice, corner) and (slice,
edge) pruning tables. Each phase-1 leaf is completed by depth-first search
bounded by the phase-2 heuristic, so the completion found for a leaf is
its shortest within the moves left.

**Tables** are built once at start-up by single BFS passes (a queue visits
each state once) instead of repeated full scans, and the merge table that
combines the two half-edge coordinates is built from decoded placements
instead of per-pair coordinate round-trips. Start-up is about 3.5 s.

**Driver** (`main.ts`) works in phases, cheapest first, under one shared
node budget of 70,000,000 nodes for the whole run:

1. a first solution of at most 22 moves for every cube, so all ten are
   answered even if the budget runs out;
2. shorten to at most 20 moves: the cube, then its inverse (the inverse is
   often far cheaper to solve, and its solution inverts back), then the
   cube again with a larger cap;
3. shorten one more move where it is cheap: passes over the cubes, longest
   first, cube then inverse, each pass retrying only the cubes the previous
   pass shortened, until the budget is spent or nothing improves.

The program reads no clock, no randomness and no environment beyond the
two input/output directory overrides the harness itself sets, so two runs
on the same set write the same bytes.

## Files

- `main.ts` — the driver: reads the cubes, runs the phases, writes answers.
- `solver.mjs` — the two-phase search, pruning tables, inverse helpers.
- `cube.mjs` — the cubie model and the 18 moves (Kociemba's facelet order).
- `LICENSE` (MIT), `NOTICE` — the solver derives from make.fun's
  two-phase 1.0.0, itself derived from cubejs 1.3.2; see NOTICE for the
  attributions.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
