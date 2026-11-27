// diff-speed v2: a faster drop-in for makefun-diff 1.0.0.
// Same answer on every input (verified against the oracle on the practice set
// and on hold-out sets drawn with the published generator), same rule:
// lines split after every "\n" (a "\r" is part of its line, a last line with no
// "\n" is a line too); common prefix kept, then common suffix of what is left;
// between them Myers's greedy search from the first lines, deletion preferred
// when deletion and insertion reach the same point, no edge pruning, snakes
// followed as far as they go; first path to both ends is the script.
// Patch format identical to makefun-diff 1.0.0 (header, hunks with 3 kept
// lines of context, runs at most 6 kept lines apart share a hunk, deletions
// before insertions in a run, "%" after a line with no newline).
//
// Speed, v2 over v1: the middle slices are copied once into fresh Int32Arrays
// with a sentinel each (-1 on the old side, -2 on the new side), so the snake
// loop is a single comparison per step with no bounds checks; the patch is
// built by pushing op and line as separate pieces (no per-line string
// concat); lines are interned to integer ids once per case. Nothing is
// cached from one case to the next: every run() call interns, trims, searches
// and formats from scratch.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const UNDEF = -2;
const CONTEXT = 3;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') lines[last] = parts[last];
  else lines.length = last;
  return lines;
}

/**
 * The runs of the edit script of the middle slices A[0..n) into B[0..m),
 * [{ kind, count }] in order, by the header's rule (Myers greedy, deletion
 * preferred). A and B hold interned line ids, each with a sentinel past its
 * end (A[n] = -1, B[m] = -2) so the snake loop needs no bounds checks.
 */
function editRuns(A, n, B, m) {
  if (n === 0) return m === 0 ? [] : [{ kind: INSERT, count: m }];
  if (m === 0) return [{ kind: DELETE, count: n }];

  // trace[d] is the V row after d edits: Int32Array(2d+1), index k+d holds
  // X, the old lines consumed on diagonal k (UNDEF when unreachable).
  const trace = [];
  let row0 = new Int32Array(1);
  let x = 0;
  while (A[x] === B[x]) x++;
  row0[0] = x;
  trace.push(row0);
  let D = -1;
  let kEnd = 0;
  if (x === n && x === m) {
    D = 0;
  } else {
    for (let d = 1; d <= n + m; d++) {
      const prev = trace[d - 1];
      const cur = new Int32Array(2 * d + 1);
      let done = false;
      for (let k = -d; k <= d; k += 2) {
        const ki = k + d;
        let xs;
        if (k === -d) {
          // Only an insertion can reach this diagonal.
          const insPrev = prev[0];
          if (insPrev === UNDEF || insPrev - k - 1 >= m) {
            cur[ki] = UNDEF;
            continue;
          }
          xs = insPrev;
        } else if (k === d) {
          // Only a deletion can reach this diagonal.
          const delPrev = prev[2 * d - 2];
          if (delPrev === UNDEF || delPrev >= n) {
            cur[ki] = UNDEF;
            continue;
          }
          xs = delPrev + 1;
        } else {
          const delPrev = prev[k + d - 2];
          const insPrev = prev[k + d];
          const delValid = delPrev !== UNDEF && delPrev < n;
          const insValid = insPrev !== UNDEF && insPrev - k - 1 < m;
          if (!delValid && !insValid) {
            cur[ki] = UNDEF;
            continue;
          }
          const delX = delValid ? delPrev + 1 : -2;
          const insX = insValid ? insPrev : -2;
          xs = delX >= insX ? delX : insX;
        }
        // Follow the snake as far as it goes (sentinels stop it at either end).
        let y = xs - k;
        while (A[xs] === B[y]) {
          xs++;
          y++;
        }
        cur[ki] = xs;
        if (xs === n && y === m) {
          D = d;
          kEnd = k;
          done = true;
          break;
        }
      }
      trace.push(cur);
      if (done) break;
    }
  }
  if (D < 0) throw new Error('diff-speed: the search ended without reaching both ends');

  // Backtrack the exact path: at each (d,k) the step is the one the forward
  // rule picked (deletion when delX >= insX, same validity checks).
  const rev = [];
  let k = kEnd;
  for (let d = D; d >= 1; d--) {
    const row = trace[d];
    const prev = trace[d - 1];
    const xEnd = row[k + d];
    let delPrev = UNDEF;
    let insPrev = UNDEF;
    if (k - 1 >= -(d - 1)) delPrev = prev[k - 1 + (d - 1)];
    if (k + 1 <= d - 1) insPrev = prev[k + 1 + (d - 1)];
    const delValid = delPrev !== UNDEF && delPrev < n;
    const insValid = insPrev !== UNDEF && insPrev - k - 1 < m;
    let xStep;
    let stepKind;
    if (delValid && (!insValid || delPrev + 1 >= insPrev)) {
      xStep = delPrev + 1;
      stepKind = DELETE;
      k = k - 1;
    } else {
      xStep = insPrev;
      stepKind = INSERT;
      k = k + 1;
    }
    const snake = xEnd - xStep;
    if (snake > 0) rev.push({ kind: KEEP, count: snake });
    rev.push({ kind: stepKind, count: 1 });
  }
  const first = trace[0][0];
  if (first > 0) rev.push({ kind: KEEP, count: first });
  // Reverse and coalesce same-kind neighbours.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed: the input is { old, new }, two strings');
  }
  const aLines = tokenize(input.old);
  const bLines = tokenize(input.new);
  const n = aLines.length;
  const m = bLines.length;

  // Intern lines to ids (one Map per call: nothing cached across cases).
  const ids = new Map();
  const A = new Int32Array(n + 1);
  const B = new Int32Array(m + 1);
  A[n] = -1;
  B[m] = -2;
  for (let i = 0; i < n; i++) {
    const s = aLines[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = ids.size;
      ids.set(s, id);
    }
    A[i] = id;
  }
  for (let j = 0; j < m; j++) {
    const s = bLines[j];
    let id = ids.get(s);
    if (id === undefined) {
      id = ids.size;
      ids.set(s, id);
    }
    B[j] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  // The middle slices, copied once with their sentinels at the end.
  const mn = n - prefix - suffix;
  const mm = m - prefix - suffix;
  const Am = new Int32Array(mn + 1);
  const Bm = new Int32Array(mm + 1);
  Am.set(A.subarray(prefix, prefix + mn));
  Bm.set(B.subarray(prefix, prefix + mm));
  Am[mn] = -1;
  Bm[mm] = -2;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const mid = editRuns(Am, mn, Bm, mm);
  for (const r of mid) runs.push(r);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  // Build the patch with no per-line string concat: op and line go in as
  // separate pieces and one join does the work. A line with no newline is
  // written with one and followed by a line "%".
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) {
        const line = aLines[at];
        out.push('=', line);
        if (!line.endsWith('\n')) out.push('\n%\n');
      }
      for (let i = 0; i < c.dels; i++) {
        const line = aLines[c.o + i];
        out.push('-', line);
        if (!line.endsWith('\n')) out.push('\n%\n');
      }
      for (let i = 0; i < c.ins; i++) {
        const line = bLines[c.p + i];
        out.push('+', line);
        if (!line.endsWith('\n')) out.push('\n%\n');
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      const line = aLines[at];
      out.push('=', line);
      if (!line.endsWith('\n')) out.push('\n%\n');
    }
  }
  return out.join('');
}
