// Rubik's Cube two-phase solver (Kociemba), derived from make.fun's house
// baseline two-phase 1.0.0 (baselines/two-phase/twophase.mjs, MIT; see
// LICENSE and NOTICE), itself derived from cubejs 1.3.2. Changes vs the
// baseline: pruning tables are built by a single BFS pass instead of
// repeated full scans (much faster start-up), the search shares one global
// node budget across calls so total work is bounded by node count and never
// by the wall clock, and helpers invert a cube / a move list so the driver
// can also solve the inverse cube (often far cheaper) and keep the shorter
// of the two.
//
//   initTables()                                  builds the tables once
//   solve(cube, {maxLength, nodes, first, budget}) {moves, nodes}: first
//       solution of at most maxLength moves (first: true stops there);
//       `budget`, when given, is a shared {remaining} counter decremented
//       per node across calls; the call stops when it (or `nodes`) runs out.
//   invertCube(cube)                              the inverse cube
//   invertMoves(moves)                            the move list that undoes
//       `moves` (reverse order, each move inverted)
//
// Deterministic: node counts only, never the clock.

import { BASIC, Cube } from './cube.mjs';

// ---------------------------------------------------------------- coordinates

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** permutationIndex: {get(cube), set(cube, index)} for the cubies start..end. */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** Moves allowed after a move of face f (no face twice running, opposite faces only in the order U D, R L, F B). */
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

/** Builds every table once. */
export function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336).fill(-1);
  // Fast merge: in the subgroup H the six non-slice edges sit in the eight
  // non-slice positions, so a URtoUL / UBtoDF coordinate (0..335) is just the
  // placement of three edges. Decode each coordinate's placement once with
  // the coordinate machinery itself (672 set() calls, not 113k pairs), then
  // combine only the disjoint pairs (20,160 of them, one per URtoDF value)
  // and read the URtoDF coordinate off the combined placement; pairs whose
  // placements collide never occur for a real cube and stay -1.
  {
    const ca = new Cube();
    const cb = new Cube();
    const posUL = new Array(336);
    const posDF = new Array(336);
    const maskUL = new Int16Array(336);
    const maskDF = new Int16Array(336);
    for (let x = 0; x < 336; x++) {
      COORD.URtoUL.set(ca, x);
      posUL[x] = [ca.ep.indexOf(0), ca.ep.indexOf(1), ca.ep.indexOf(2)];
      maskUL[x] = (1 << posUL[x][0]) | (1 << posUL[x][1]) | (1 << posUL[x][2]);
      COORD.UBtoDF.set(cb, x);
      posDF[x] = [cb.ep.indexOf(3), cb.ep.indexOf(4), cb.ep.indexOf(5)];
      maskDF[x] = (1 << posDF[x][0]) | (1 << posDF[x][1]) | (1 << posDF[x][2]);
    }
    const fake = { ep: new Array(12) };
    for (let x = 0; x < 336; x++) {
      const pu = posUL[x];
      for (let y = 0; y < 336; y++) {
        if (maskUL[x] & maskDF[y]) continue;
        const pd = posDF[y];
        const ep = fake.ep;
        for (let i = 0; i < 12; i++) ep[i] = -1;
        for (let i = 0; i < 3; i++) {
          ep[pu[i]] = i;
          ep[pd[i]] = 3 + i;
        }
        T.merge[x * 336 + y] = COORD.URtoDF.get(fake);
      }
    }
  }
  // Slice move table: the slice coordinate after a move depends only on the
  // slice itself (495 x 18), read off the FRtoBR table with perm part 0.
  const sliceMove = new Int16Array(N_SLICE1 * 18);
  for (let s = 0; s < N_SLICE1; s++) {
    for (let m = 0; m < 18; m++) sliceMove[s * 18 + m] = (T.FRtoBR[s * 24 * 18 + m] / 24) | 0;
  }
  // BFS pruning tables, each with its index math inlined and the state
  // decomposed once per state (not once per transition).
  {
    const size = N_SLICE1 * N_TWIST;
    const table = new Uint8Array(size).fill(255);
    table[0] = 0;
    const q = new Int32Array(size);
    let qh = 0;
    let qt = 0;
    let done = 1;
    q[qt++] = 0;
    const tw = T.twist;
    while (qh < qt) {
      const i = q[qh++];
      const twist = (i / N_SLICE1) | 0;
      const slice = i - twist * N_SLICE1;
      const d = table[i] + 1;
      const tb = twist * 18;
      const sb = slice * 18;
      for (let m = 0; m < 18; m++) {
        const j = tw[tb + m] * N_SLICE1 + sliceMove[sb + m];
        if (table[j] === 255) {
          table[j] = d;
          q[qt++] = j;
          if (++done === size) break;
        }
      }
      if (done === size) break;
    }
    T.sliceTwist = table;
  }
  {
    const size = N_SLICE1 * N_FLIP;
    const table = new Uint8Array(size).fill(255);
    table[0] = 0;
    const q = new Int32Array(size);
    let qh = 0;
    let qt = 0;
    let done = 1;
    q[qt++] = 0;
    const fl = T.flip;
    while (qh < qt) {
      const i = q[qh++];
      const flip = (i / N_SLICE1) | 0;
      const slice = i - flip * N_SLICE1;
      const d = table[i] + 1;
      const fb = flip * 18;
      const sb = slice * 18;
      for (let m = 0; m < 18; m++) {
        const j = fl[fb + m] * N_SLICE1 + sliceMove[sb + m];
        if (table[j] === 255) {
          table[j] = d;
          q[qt++] = j;
          if (++done === size) break;
        }
      }
      if (done === size) break;
    }
    T.sliceFlip = table;
  }
  // Phase-2 pruning tables: state (corner-or-edge coord, slice perm, parity).
  const phase2Table = (coordTable, coordSize) => {
    const size = N_SLICE2 * coordSize * N_PARITY;
    const table = new Uint8Array(size).fill(255);
    table[0] = 0;
    const q = new Int32Array(size);
    let qh = 0;
    let qt = 0;
    let done = 1;
    q[qt++] = 0;
    const fr = T.FRtoBR;
    while (qh < qt) {
      const i = q[qh++];
      const parity = i & 1;
      const t = i >> 1;
      const slice = t % N_SLICE2;
      const c = (t / N_SLICE2) | 0;
      const d = table[i] + 1;
      const cb = c * 18;
      const sb = slice * 18;
      const pm = PARITY_MOVE[parity];
      for (let k = 0; k < MOVES2.length; k++) {
        const m = MOVES2[k];
        const j = (coordTable[cb + m] * N_SLICE2 + fr[sb + m]) * 2 + pm[m];
        if (table[j] === 255) {
          table[j] = d;
          q[qt++] = j;
          if (++done === size) break;
        }
      }
      if (done === size) break;
    }
    return table;
  };
  T.sliceURFtoDLFParity = phase2Table(T.URFtoDLF, N_URFtoDLF);
  T.sliceURtoDFParity = phase2Table(T.URtoDF, N_URtoDF);
  // Combined (twist, flip) pruning table: the exact distance in the product
  // space, ignoring the slice. It tightens the phase-1 heuristic a lot over
  // max(sliceFlip, sliceTwist) alone, because the twist and flip parts of a
  // cube interact; the phase-1 tree shrinks by an order of magnitude or more.
  // Built by its own BFS (4,478,976 states) with the index math inlined.
  {
    const size = N_TWIST * N_FLIP;
    const table = new Uint8Array(size).fill(255);
    table[0] = 0;
    const q = new Int32Array(size);
    let qh = 0;
    let qt = 0;
    let done = 1;
    q[qt++] = 0;
    const tw = T.twist;
    const fl = T.flip;
    while (qh < qt) {
      const i = q[qh++];
      const twist = (i / N_FLIP) | 0;
      const flip = i - twist * N_FLIP;
      const d = table[i] + 1;
      const tb = twist * 18;
      const fb = flip * 18;
      for (let m = 0; m < 18; m++) {
        const j = tw[tb + m] * N_FLIP + fl[fb + m];
        if (table[j] === 255) {
          table[j] = d;
          q[qt++] = j;
          if (++done === size) break;
        }
      }
      if (done === size) break;
    }
    T.twistFlip = table;
  }
  T.ready = true;
}

// ---------------------------------------------------------------- inverse

/** The inverse cube: undoing it undoes the cube. */
export function invertCube(c) {
  const d = new Cube();
  for (let i = 0; i < 8; i++) {
    d.cp[c.cp[i]] = i;
    d.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    d.ep[c.ep[i]] = i;
    d.eo[c.ep[i]] = c.eo[i];
  }
  return d;
}

/** The move list that undoes `moves`: reverse order, each move inverted. */
export function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    out[i] = (m / 3 | 0) * 3 + (m % 3 === 1 ? 1 : 2 - (m % 3));
  }
  return out;
}

// ---------------------------------------------------------------- the search

/**
 * The first solution of `cube` of at most maxLength moves the search finds:
 * phase 1 by iterative deepening to the subgroup <U, D, R2, F2, L2, B2>, then
 * for each phase-1 solution phase 2 inside the moves left. With `first` false
 * it goes on for shorter ones until the node budget is spent. {moves, nodes};
 * moves is null when none fits maxLength within the budget. A shared `budget`
 * ({remaining}) is decremented per node across calls, so the driver can cap
 * the whole run's work; `nodes` caps this call alone. Deterministic: node
 * counts only, never the clock.
 */
export function solve(cube, { maxLength = 22, nodes = Infinity, first = true, budget = null } = {}) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice], T.twistFlip[twist * N_FLIP + flip]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodes || (budget !== null && --budget.remaining < 0)) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodes || (budget !== null && --budget.remaining < 0)) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}
