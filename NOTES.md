# pGTO — technical notes

Everything here is about *how the numbers are made*, so the tool never pretends to be a solver
when it isn't.

---

## 1. Game & spot model

Two games live side by side in `GAME_DEFS` (`js/charts.js`). Each one is a full, independent
configuration: seats, stack, ante, open/3-bet sizing, range tables, EV assumptions and its own
spot tree built by `buildGame(def)`.

| id | game | stack | ante | start pot | open (SB) | seats |
|---|---|---|---|---|---|---|
| `NLHE-6Max-100` *(default)* | Cash 6-max | 100bb | none | 1.5bb | 2.5 (3.0) | UTG, HJ, CO, BTN, SB 99.5, BB 99 |
| `MTT-8Max-12.5-40` | MTT 8-max | 40bb | 12.5% (0.125×8) | 2.5bb | 2.2 (3.5) | UTG, UTG+1, LJ, HJ, CO, BTN, SB 39.5, BB 39 |

Common rules: 3-bet 3x in position / 4x out of position, 4-bet 2.3x.

Spot counts: cash **25** (5 opens + 15 facing an open + 4 facing a 3-bet + 1 BB vs limp),
MTT **42** (7 + 28 + 6 + 1).

Adding a third game means adding one `GAME_DEFS` entry — nothing else in the app hard-codes a game
(`Model` resolves nodes through `Charts.GAME`, permissions are stored per game as
`gameId|nodeId`, and the strategy view re-renders the seat row from `C.POSITIONS.length`).

A **spot** is a decision node keyed by *state*, not by a literal action history: `vs:UTG:BTN` is the
same node whether UTG+1 or LJ or CO did the folding, and it is never duplicated.

Node ids

| id | meaning | source |
|---|---|---|
| `RFI:<pos>` | first in, everyone folded | authored |
| `vs:<opener>:<pos>` | `<pos>` faces `<opener>`'s open, everyone between folded | modeled |
| `vs3:<opener>` | `<opener>` faces a 3-bet from the seat directly behind | modeled |
| `vsl:SB` | BB faces an SB limp | modeled |

Each node carries `pot`, `toCall`, `heroPaid`, `actions[{id,label,to}]`, `history[]`,
`strat{hand:{action:weight}}` and a `source` flag.

Action ids: `f` fold, `c` call, `r` raise, `x` check.

### Percentages

All frequencies are **combos-weighted**: `Σ combos(hand) · weight / 1326`. That is why a range of
"all pairs + AKo" is 5.7% and not "how many cells are red".

---

## 2. How the ranges are built (`js/charts.js`)

### Authored opens

Hands are grouped into six tiers (T1 strongest … T6 the rest). A spec assigns a weight per tier
and the weight can fade linearly across the tier:

```js
UTG: { T1: 1, T2: 1, T3: 1, T4: [1, 0.12] }   // T4 fades from 100% to 12% across the tier
```

T6 is ordered by `powerScore` so a fade into it opens the best trash first. Fold is the remainder,
so every hand always sums to 1. That is what produces the soft, partially-mixed edges you see in
the grid instead of a hard diagonal.

Cash 6-max 100bb: UTG 16.9%, HJ 20.8%, CO 25.7%, BTN 43.5%, SB 38.9% + 18.0% limp.
MTT 8-max 40bb: UTG 16.5%, UTG+1 17.6%, LJ 19.1%, HJ 23.3%, CO 26.2%, BTN 42.1%, SB 38.2% + 12.2% limp.

The two sets of tables are written separately (`rfi` per game), because the same hand is not opened
from the same seat at 40bb with an ante and at 100bb with none: the ante pulls opens wider and
slightly more suited/connected, the deeper stack tightens the early seats.

### Modeled defence / 3-bet / 4-bet

```
score(hand) = equity_vs_random   (precomputed table, js/data/equity-random.js)
            + 0.075 if pair
            + 0.035 if suited
            + connectedness bonus (0.022 / 0.012 / 0.005 by gap)
            + 0.02 if ace, + 0.012 for wheel aces
```

`selectByScore(targetPct, scoreFn, band)` sorts by that score and assigns weight
`clamp((target − cumulative) / band, 0, 1)`, so the last `band` of combos mixes instead of
snapping. A small explicit bluff list (`THREEBET_BLUFFS`: A5s–A2s, K9s, K8s, QTs, JTs, T9s, 98s,
87s, ATo, AJo, KQo) is added on top of the value 3-bets.

This gives realistic shapes and plausible frequencies, but it is **not** an equilibrium: no
blocker effects, no node locking, no multiway. The UI badges these spots as `Modeled`.

The per-game EV assumptions (`ev` on each def) drive the EV tab: `rfiFold` (chance the open takes
it down, by seat), `posReal` (equity realisation by seat) and `tax` (rake/postflop tax on the pot).
Cash is the deeper, rake-taxed game, so it uses a higher tax (0.11 / 0.09 / 0.05) and a lower
realisation for early seats than the MTT set.

---

## 3. Equity engine (`js/equity.js` + `js/poker.js`)

* Cards: `id = rank*4 + suit`, rank 2..14.
* Evaluator: single-pass 7-card evaluator. Flush/straight-flush via per-suit rank masks,
  rank groups via a 13-slot counter, score packed as
  `category<<24 | k1<<20 | k2<<16 | k3<<12 | k4<<8 | k5<<4`.
  Verified against a brute-force 21-combination reference over 20,000 random hands (0 mismatches).
* Equity: Monte Carlo over board runouts; villain combos are filtered for card removal and sampled
  by weight; xorshift32 RNG seeded per hand, so a spot always yields the same numbers.
  ~550k samples/second on a laptop; 169 hands × 3,000 samples ≈ 0.7 s, chunked with
  `setTimeout` so the UI stays responsive (no Web Workers → works from `file://`).

Sanity values: AA vs random 85.1%, 72o 34.7%, AA vs KK 83.0%, AKs vs 22 49.5%.

---

## 4. EV model (`Model.evForAction`)

```
EV(fold)  = 0                                     (sunk chips ignored)
EV(check) = eq · real · pot
EV(call)  = eq · real · (pot + toCall) − toCall
EV(raise) = f · pot + (1−f) · (eq_called · real · potIfCalled − invest)

potIfCalled = pot + 2·R − (2·heroPaid + toCall)
invest      = R − heroPaid
R           = hero's total contribution after the raise
f           = fold equity (⚙, default 55%)
real        = equity realisation: 0.95 in position / 0.86 out of position (⚙)
eq_called   = equity versus the top (1−f) of villain's range by the same power score
```

Assumptions to keep in mind: no postflop betting, no multiway, villain never re-raises.
It is a teaching model — good for comparing actions, not for quoting EV numbers.

`Strategy + EV` shows the EV the chart *gives up* by mixing:
`bestActionEV − Σ mix(a)·EV(a)`. `EV` shows `bestActionEV`.

---

## 5. Importing real solver data

The grid, trainer, drills and explanations all read from `Model.stratOf(nodeId)`, which returns
`Store.override(nodeId)` when present, otherwise the generated chart. So **any** node can be
replaced at runtime, per browser, with zero code changes:

**In the app:** Strategy → `⇩ Import` → paste JSON:

```json
{
  "AA":   { "r": 1 },
  "AKs":  { "r": 0.7, "c": 0.3 },
  "ATo":  { "f": 1 }
}
```

Weights 0–1, normalised per hand; omitted actions count as fold. Long form (`fold`/`call`/`raise`)
is accepted too.

**From a script** (e.g. a PioSOLVER / TexasSolver post-processing step producing JSON per node):

```js
// in the browser console, or a bundled .js file loaded after charts.js
Store.setOverride('vs:UTG:BTN', {
  AA: { r: 1 }, KK: { r: 0.85, c: 0.15 }, A5s: { r: 0.5, c: 0.5 }, /* … */
});
Model.invalidate();      // drop cached equities
ViewStrategy.refresh();
```

To make it permanent for everyone, write the same map into
`Charts.GAME.nodes['vs:UTG:BTN'].strat` **before** the first render (e.g. a `js/data/mysolver.js`
loaded after `charts.js`) and set `source: 'solver'` on the node.

Hand classes are the usual 169 (`AA`, `AKs`, `AKo`, …, `32o`); use `PokerCore.HAND_CLASSES` to
validate a file.

### Postflop solves — `js/solver.js`

Postflop → **Load solve** imports a *solved node* and binds it to the board on screen
(key `gameId|board`, e.g. `NLHE-6Max-100|Ks7d2c`). While a solve is attached:

* the 13×13 matrix draws **the file's** mixes (`solve.strategy[hand]` → ids `f/c/x/r`), not the model's
* the panel above the matrix lists per-action range frequencies (Peak's left-hand list), each size
  shown as a % of the solver's pot
* the Equity tab still prints pGTO Monte-Carlo equity (stated in the panel footer); the EV tab says
  "no EV in this file", because TexasSolver dumps carry strategies only
* a document with its own `board` / `spot` moves the app there on import
* **Remove** deletes the entry; a board change just hides it — each board keeps its own solve

`Solver.normalize()` accepts two shapes:

1. **TexasSolver / TexasHoldemSolverJava** `output_result.json`
   (console: `set_dump_rounds 2` … `dump_result out.json`):
   `{player, actions:["CHECK","BET 5.0"], strategy:{"AsKs":[0.4,0.6], "AKs":[…], …}, childrens:{…}}`.
   Combo keys are folded into the 169 classes by weight-averaging their combos (a class averages its
   own combos, so a mixed suit doesn't dominate); `actions` strings map to ids —
   `CHECK→x`, `CALL→c`, `FOLD→f`, `BET/RAISE/ALLIN n→r` (size parsed out of the string). Only the
   root node is read today; `childrens` is ignored.
2. **`pgto-solve/1`** — hand-writable:
   `{format, board, spot:"BTN|BB", pot, solver, actions:[{label,id?,size?,key?}], strategy:{AKs:{x:0.3,r:0.7}}}`.
   `samples/solver-example.json` is an *example*, not a solve.

TexasSolver sizes are absolute (bb); the panel divides by the document's `pot` (or the screen's pot
when absent) to print "% pot". Several actions may share an id (`Bet 2.1` / `Bet 8.8` both → `r`) —
the grid merges them, the panel keeps them separate. Parsing is local (`FileReader`, `JSON.parse`),
so it works from `file://` with no network.

---

## 6. Adding depth / game presets

`buildGame()` in `js/charts.js` is a pure function of the constants at the top of the file
(`ANTE`, `POSITIONS`, sizes, `RFI_SPEC`, `DEF`). To add a 25bb push/fold game, copy the file's
`buildGame` pattern, change `effStack`/sizes and register the result as another entry in
`Charts.GAMES`; the UI currently reads `Charts.GAME` for the single shipped game.

---

## 7. Postflop engine (`js/postflop.js`)

Board-aware analysis, no solver. What is exact and what is modelled:

```
equity       exact Monte Carlo on the board you give it: villain combo drawn from the
             opening range (weighted), the rest of the board dealt randomly, both sides
             scored with the 7-card evaluator. 1,600 samples ≈ 30–60 ms in the browser.
             Error ≈ ±1.2% (1/√n); the count is printed next to the number.
made hand    best-5 out of 5/6/7 cards (score5 + combinatorial pick), then named by how
             it relates to the board: overpair / top pair + kicker / set vs trips / …
draws        flush draw + backdoor, straight outs counted rank by rank
             (1 rank = gutshot, 2 = open-ended, 3 = double gutshot), outs shown
texture      paired / monotone / two-tone / connected / broadway + a 0..1 wetness score
pot math     required equity = toCall / (pot + toCall), SPR = stack / pot
```

The recommended line is a **teaching heuristic**, not an equilibrium:

| situation | rule (all thresholds on real equity vs their range) |
|---|---|
| facing a bet | fold if `eq < 0.92 × price`; raise for value if `eq > 70%` and SPR > 1.5; raise as a semi-bluff with 8+ outs and `eq > price + 12%`; otherwise call |
| checked to | bet 66% if `eq > 70%`; bet 50% if `eq > 62%`; bet 33% as a semi-bluff in position with 8+ outs; bet 33% as a cheap bluff under 34% equity on a dry board; otherwise check |

Every recommendation is printed with the inputs that produced it (equity, price, SPR,
texture, outs), so you can disagree with the model and see exactly why.

### The board grid (13×13 per board)

For every hand class in your calling range the grid runs the same simulation on the
current board (up to four combos per class, 90 samples each) and stores `eq`, a modelled
`mix` and a modelled EV:

```
mix   facing a bet:  raise = clamp((eq − 0.60)/0.22)·0.75
                     call  = clamp((eq − 0.92·price)/0.16)·(1 − raise)
                     fold  = rest
      checked to:    bet   = clamp((eq − 0.50)/0.20), check = rest
EV    EV(check) = eq · pot · 0.92
      EV(bet b) = 0.45·pot + 0.55·(eq·(pot+2b) − b)
      EV(call)  = eq·(pot+toCall) − toCall
```

This is what gives the Peak-style colour gradient across the grid, but it is a **model**:
a real solve would also depend on playability, blockers and the villain's own strategy.
Hands outside the calling range are drawn dark; clicking a cell loads that hand into the
analysis panel above.

What it does **not** do: no bet-size tree, no range narrowing (the villain range stays the
range that opened), no multiway, no blockers, no node locking. Range-vs-range equity
(`Postflop.rangeEquity`) exists and is used for the range-advantage note, but it is not fed
back into a solver.

---

## 8. Persistence

`localStorage['pgto.state.v1']` — one JSON blob:

```js
{ version, settings{…}, overrides{nodeId:{hand:{action:weight}}}, log[], drills[], play[],
  solves{boardKey:{actions[], actionFreq[], strategy{hand:{id:weight}}, ts}} }
```

`solves` holds imported postflop results (one per board, capped at 24, oldest evicted first).

`log` entries: `{nodeId, hand, action, mix, ok, agree, ts}` — this is what the Leak Finder reads.
Storage failure (private mode, blocked cookies) falls back to memory and the footer says so.

---

## 9. Test suite

```bash
npm test          # tests/run.js  (jsdom boots the real index.html)
# the suite also covers solver import: combo→class folding, action mapping, the
# modal load, the solver grid, removal, and a document that carries its own board
node tests/test_core.js      # evaluator vs brute force + range parser
node tests/bench_equity.js   # speed + known equity values
node tests/dump_spots.js     # print every spot's frequencies
```

---

## 10. Known gaps

* the app never *solves* anything: postflop it shows exact Monte-Carlo equity + a documented
  heuristic. Real equilibrium numbers only appear through **Load solve** (`js/solver.js`), and only
  for the nodes you import — no EV, no bet-size tree navigation (`childrens` is ignored), and hands
  missing from the file stay dark in the grid
* multiway pots: out of scope
* suit-specific (combo-level) mixing: not modelled — all four combos show the hand's mix
* depth presets: only 100bb cash and 40bb MTT
* no equity-graph across runouts (turn/river equity by card) — the street table is the current stand-in
