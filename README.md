[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/xenopatijaya/diff-speed-20261127-v1/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/xenopatijaya/diff-speed-20261127-v1/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Diff Speed — a faster drop-in for makefun-diff 1.0.0

`make.fun` competition `diff-speed-01-run-20261126` — "Diff two texts faster".
`solve.js` is a dependency-free ES module whose `run(input)` returns, for
every case's `{ old, new }`, exactly the answer `makefun-diff 1.0.0` returns:
the same patch, as one JSON string. `main.ts` is the house baseline's driver,
unchanged: it reads every case from `/input/cases.json`, answers each one
alone with `run`, and writes `/output/answers.json`.

## How it is fast

The reference is a straightforward Myers greedy search over line strings.
This entry keeps the reference's exact rule and makes the search cheap:

- **Lines interned to integer ids** (one fresh `Map` per `run()` call;
  nothing is cached from one case to the next). Every comparison in the
  search is then one integer compare instead of a string compare.
- **Common prefix, then common suffix of what is left** — the same trim the
  reference does, on ids.
- **Myers greedy on the middle, deletion preferred on ties**, with the
  reference's exact validity checks (a deletion needs a line left to delete,
  an insertion needs a line left to insert; no edge diagonal is pruned; every
  snake is followed as far as it goes). The frontier `V` is one flat
  `Int32Array` row per edit distance, kept for the backtrack, so the search
  allocates no per-diagonal objects.
- **Sentinel-padded middle slices**: each side is copied once into a fresh
  `Int32Array` with a sentinel past its end (`-1` old, `-2` new), so the
  snake loop is a single comparison per step with no bounds checks.
- **Patch formatting with no per-line string concat**: the operator and the
  line go into the output array as separate pieces and one `join` does the
  work. A line with no trailing newline is written with one and followed by
  a line `%`, exactly as the reference does.

Nothing is read from anywhere else: no network, no files, no environment,
no cache across cases. Deterministic: the same input always yields the same
answer, byte for byte.

## The exact rule it reproduces

Lines are cut after every `\n` (the only separator; `\r` is part of its
line; a last line with no `\n` is a line too); two lines are equal only when
they are the same code units, newline or its absence included. The edit
script keeps the common prefix, then the common suffix of what is left;
between them Myers's greedy search from the first lines keeps, on each
diagonal, the path reaching furthest into the old text, and when a deletion
and an insertion reach the same point it keeps the deletion's; it never moves
past either text's end, prunes no edge diagonal, and follows every run of
equal lines as far as it goes; the first path to reach both ends is the
script. The patch header is `makefun-diff/1 old=N new=M hunks=H deleted=D
inserted=I`, then each hunk `@ os ol ns nl` with one line per covered line
(`=` kept, `-` deleted, `+` inserted); each change run lists its deletions
before its insertions and shows up to 3 kept lines before and after it, and
two runs at most 6 kept lines apart share a hunk. Identical texts are the
header line alone.

## Local validation (local numbers, not results)

- Practice set (4 cases, drand round 34285379): all 4 answers byte-identical
  to the oracle; ~587 ms CPU total (local, Node 24, 10 reps) vs ~1,558 ms
  for the house baseline on the same set — about 2.6x faster.
- Two hold-out sets (8 cases) drawn with the published generator from
  different seeds: all 8 answers byte-identical to the oracle; 552–599 ms
  CPU total per set (local).
- Differential fuzz vs the vendored oracle: 3,214 small and medium cases
  (empty, identical, `\r`, no trailing newline, single line, heavy repeats):
  0 mismatches.

## Run it

```sh
node main.ts   # reads $MAKEFUN_INPUT_DIR/cases.json (or /input/cases.json),
               # writes $MAKEFUN_OUTPUT_DIR/answers.json (or /output/answers.json)
```

Node 22+. No dependencies, no build step, no install.
