/* pGTO — postflop engine: board reading, made hands, draws, equity vs a range
 * on a given board, pot odds / SPR, and a documented teaching model for the
 * recommended line.
 *
 * This is NOT a solver: there is no bet-size tree and no range-vs-range
 * equilibrium. Equity numbers are exact Monte-Carlo estimates on the board you
 * give it; the advice is a heuristic (documented in NOTES.md §7).
 */
(function (global) {
  'use strict';

  const P = global.PokerCore;

  /* ------------------------------------------------------------------ cards */
  function cards(str) {
    const t = String(str || '').replace(/[^0-9a-zA-Z]/g, '');
    const out = [];
    for (let i = 0; i + 1 < t.length; i += 2) out.push(P.cardFromStr(t.slice(i, i + 2)));
    return out;
  }
  function toStr(list) { return list.map(P.cardStr).join(''); }
  function rankOf(c) { return (c >> 2) + 2; }
  function suitOf(c) { return c & 3; }

  /* ------------------------------------------------- 5-card scoring helpers */
  // returns a comparable array: [category, k1..k5]
  function score5(c0, c1, c2, c3, c4) {
    const list = [c0, c1, c2, c3, c4];
    const r = list.map(rankOf).sort((a, b) => b - a);
    const suits = list.map(suitOf);
    const flush = suits[0] === suits[1] && suits[1] === suits[2] && suits[2] === suits[3] && suits[3] === suits[4];

    const count = Object.create(null);
    for (const x of r) count[x] = (count[x] || 0) + 1;
    const groups = Object.keys(count).map(Number).sort((a, b) => (count[b] - count[a]) || (b - a));
    const sizes = groups.map((g) => count[g]);

    let straightHigh = 0;
    const uniq = Array.from(new Set(r)).sort((a, b) => b - a);
    if (uniq.length === 5) {
      if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0];
      else if (uniq[0] === 14 && uniq[1] === 5 && uniq[4] === 2) straightHigh = 5;
    }

    if (flush && straightHigh) return [8, straightHigh, 0, 0, 0, 0];
    if (sizes[0] === 4) return [7, groups[0], groups[1], 0, 0, 0];
    if (sizes[0] === 3 && sizes[1] === 2) return [6, groups[0], groups[1], 0, 0, 0];
    if (flush) return [5, r[0], r[1], r[2], r[3], r[4]];
    if (straightHigh) return [4, straightHigh, 0, 0, 0, 0];
    if (sizes[0] === 3) return [3, groups[0], groups[1], groups[2], 0, 0];
    if (sizes[0] === 2 && sizes[1] === 2) return [2, groups[0], groups[1], groups[2], 0, 0];
    if (sizes[0] === 2) return [1, groups[0], groups[1], groups[2], groups[3], 0];
    return [0, r[0], r[1], r[2], r[3], r[4]];
  }

  function cmpScore(a, b) {
    for (let i = 0; i < 6; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
  }

  // best 5-card score out of 5, 6 or 7 cards
  function bestScore(list) {
    const n = list.length;
    if (n < 5) return null;
    let best = null;
    for (let a = 0; a < n - 4; a++) {
      for (let b = a + 1; b < n - 3; b++) {
        for (let c = b + 1; c < n - 2; c++) {
          for (let d = c + 1; d < n - 1; d++) {
            for (let e = d + 1; e < n; e++) {
              const s = score5(list[a], list[b], list[c], list[d], list[e]);
              if (!best || cmpScore(s, best) > 0) best = s;
            }
          }
        }
      }
    }
    return best;
  }

  const CAT_NAME = ['High card', 'Pair', 'Two pair', 'Trips', 'Straight', 'Flush', 'Full house', 'Quads', 'Straight flush'];

  /* ------------------------------------------------------------ made hand */
  function madeHand(hole, board) {
    if (!hole || hole.length < 2 || !board || board.length < 3) return null;
    const sc = bestScore(hole.concat(board));
    const cat = sc[0];
    const holeR = hole.map(rankOf).sort((a, b) => b - a);
    const boardR = board.map(rankOf).sort((a, b) => b - a);
    const pocket = holeR[0] === holeR[1];
    const boardTop = boardR[0];
    const boardPairs = new Set(boardR).size !== boardR.length;

    let name = CAT_NAME[cat];
    let detail = '';

    if (cat === 1) {
      if (pocket) {
        if (holeR[0] > boardTop) { name = 'Overpair'; detail = P.rankChar(holeR[0]) + P.rankChar(holeR[1]); }
        else { name = 'Underpair'; detail = P.rankChar(holeR[0]) + P.rankChar(holeR[1]); }
      } else if (boardR.indexOf(holeR[0]) >= 0 || boardR.indexOf(holeR[1]) >= 0) {
        const hit = boardR.indexOf(holeR[0]) >= 0 ? holeR[0] : holeR[1];
        const kicker = holeR[0] === hit ? holeR[1] : holeR[0];
        const pos = boardR.indexOf(hit);
        const label = ['Top pair', 'Second pair', 'Third pair', 'Fourth pair'][pos] || 'Low pair';
        name = label;
        detail = P.rankChar(hit) + ' with ' + P.rankChar(kicker) + ' kicker';
      } else {
        name = 'Pair (board)';
        detail = 'playing the board pair';
      }
    } else if (cat === 2) {
      const holeInPlay = holeR.filter((r) => boardR.indexOf(r) >= 0 || r === sc[1] || r === sc[2]);
      name = 'Two pair';
      if (holeInPlay.length === 2) detail = 'both hole cards paired';
      else if (boardPairs) detail = 'board pair + hole card';
      else detail = 'two pair on board';
    } else if (cat === 3) {
      if (pocket) { name = 'Set'; detail = 'pocket pair hit the board'; }
      else if (boardPairs) { name = 'Trips'; detail = 'paired board + one hole card'; }
      else { name = 'Trips'; detail = ''; }
    } else if (cat === 4) {
      name = 'Straight';
      detail = P.rankChar(sc[1]) + '-high';
    } else if (cat === 5) {
      name = 'Flush';
      detail = '';
    } else if (cat === 6) {
      name = 'Full house';
    } else if (cat === 7) {
      name = 'Quads';
    } else if (cat === 8) {
      name = 'Straight flush';
    } else {
      name = 'High card';
      detail = P.rankChar(sc[1]) + '-high';
    }
    return { cat, name, detail, score: sc, label: name + (detail ? ' · ' + detail : '') };
  }

  /* ---------------------------------------------------------------- draws */
  function maskHasStraight(mask) {
    for (let hi = 12; hi >= 4; hi--) {
      let m = 0;
      for (let k = 0; k < 5; k++) m |= 1 << (hi - k);
      if ((mask & m) === m) return true;
    }
    const wheel = (1 << 12) | 1 | 2 | 4 | 8;
    return (mask & wheel) === wheel;
  }

  function draws(hole, board) {
    const out = [];
    if (!hole || hole.length < 2 || !board || board.length < 3 || board.length >= 5) return out;
    const all = hole.concat(board);

    const cnt = [0, 0, 0, 0];
    const heroCnt = [0, 0, 0, 0];
    all.forEach((c) => { cnt[suitOf(c)]++; });
    hole.forEach((c) => { heroCnt[suitOf(c)]++; });

    for (let s = 0; s < 4; s++) {
      if (cnt[s] === 4 && heroCnt[s] >= 1) {
        const boardHas = board.filter((c) => suitOf(c) === s).length;
        if (boardHas >= 2) out.push('Flush draw');
      } else if (board.length === 3 && cnt[s] === 3 && heroCnt[s] >= 1) {
        out.push('Backdoor flush');
      }
    }

    // straight outs: which single rank would complete a straight?
    let mask = 0;
    all.forEach((c) => { mask |= 1 << (rankOf(c) - 2); });
    let outs = 0;
    for (let r = 0; r < 13; r++) {
      if (mask & (1 << r)) continue;
      if (maskHasStraight(mask | (1 << r))) outs++;
    }
    if (outs >= 3) out.push('Double gutshot');
    else if (outs === 2) out.push('Open-ended straight draw');
    else if (outs === 1) out.push('Gutshot');

    // overcards only when nothing else is going on (a backdoor does not count)
    const realDraw = out.filter((d) => d !== 'Backdoor flush');
    const boardTop = Math.max.apply(null, board.map(rankOf));
    const overcards = hole.filter((c) => rankOf(c) > boardTop).length;
    if (realDraw.length === 0 && overcards === 2) out.push('Two overcards');

    const hasFlush = out.indexOf('Flush draw') >= 0;
    const hasStraight = out.some((d) => /Open-ended|Double gutshot|Gutshot/.test(d));
    if (hasFlush && hasStraight) out.unshift('Combo draw');

    return out;
  }

  function drawOuts(list) {
    let outs = 0;
    for (const d of list) {
      if (d === 'Flush draw') outs += 9;
      else if (d === 'Open-ended straight draw' || d === 'Double gutshot') outs += 8;
      else if (d === 'Gutshot') outs += 4;
      else if (d === 'Two overcards') outs += 6;
      else if (d === 'Backdoor flush') outs += 1.5;
    }
    return Math.min(outs, 21);
  }

  /* ------------- exact-ish equity by counting outs instead of sampling? no:
     we sample. But outs are still shown because they are the intuitive unit. */

  /* -------------------------------------------------------------- texture */
  function texture(board) {
    if (!board || board.length < 3) return { tags: [], wet: 0.3, paired: false, suited: 0 };
    const ranks = board.map(rankOf).sort((a, b) => b - a);
    const suits = board.map(suitOf);
    const cnt = [0, 0, 0, 0];
    suits.forEach((s) => { cnt[s]++; });
    const maxSuit = Math.max.apply(null, cnt);
    const uniq = new Set(ranks);
    const paired = uniq.size !== ranks.length;
    const span = ranks[0] - ranks[ranks.length - 1];
    const tags = [];

    if (paired) tags.push('Paired');
    if (board.length === 3) {
      if (maxSuit === 3) tags.push('Monotone');
      else if (maxSuit === 2) tags.push('Two-tone');
      else tags.push('Rainbow');
    } else if (maxSuit >= 4) tags.push('Flush possible');
    else if (maxSuit === 3) tags.push('Flush draw out there');

    if (span <= 4 && !paired) tags.push('Connected');
    else if (span <= 6) tags.push('Semi-connected');
    if (ranks[0] >= 13) tags.push('Broadway');
    if (ranks[0] <= 10) tags.push('Low board');

    let wet = 0.15;
    if (paired) wet += 0.1;
    if (maxSuit >= 3) wet += 0.3;
    if (span <= 4) wet += 0.3;
    else if (span <= 6) wet += 0.15;
    if (!paired && span <= 4 && maxSuit >= 2) wet += 0.1;
    wet = Math.min(1, Math.round(wet * 100) / 100);

    return { tags, wet, paired, maxSuit, span };
  }

  /* ---------------------------------------------------------------- equity */
  function expandRange(rangeMap, dead) {
    const deadSet = new Set(dead || []);
    const out = [];
    for (const cls in rangeMap) {
      const w = rangeMap[cls];
      if (!w) continue;
      const combos = P.combosOf(cls);
      for (const pair of combos) {
        if (deadSet.has(pair[0]) || deadSet.has(pair[1])) continue;
        out.push({ a: pair[0], b: pair[1], w });
      }
    }
    return out;
  }

  function pickWeighted(list, cum, rng) {
    const r = rng() * cum[cum.length - 1];
    let lo = 0, hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return list[lo];
  }

  function cumulative(list) {
    const cum = new Float64Array(list.length);
    let acc = 0;
    for (let i = 0; i < list.length; i++) { acc += list[i].w || 1; cum[i] = acc; }
    return cum;
  }

  // hero: [c1,c2] · villainCombos: output of expandRange · board: 0..5 cards
  function equityVsRange(hero, villainCombos, board, opts) {
    const samples = (opts && opts.samples) || 2000;
    const rng = (opts && opts.rng) || Math.random;
    const dead = new Set(hero.concat(board));
    const live = villainCombos.filter((v) => !dead.has(v.a) && !dead.has(v.b));
    if (!live.length) return null;
    const cum = cumulative(live);
    const need = 5 - board.length;
    const pool = [];
    for (let c = 0; c < 52; c++) if (!dead.has(c)) pool.push(c);

    let win = 0, tie = 0;
    const base = board.slice();
    const run = [];
    for (let s = 0; s < samples; s++) {
      const v = pickWeighted(live, cum, rng);
      const avail = pool.filter((c) => c !== v.a && c !== v.b);
      for (let k = 0; k < need; k++) {
        const idx = Math.floor(rng() * avail.length);
        run[k] = avail[idx];
        avail[idx] = avail[avail.length - 1];
        avail.pop();
      }
      const full = base.concat(run.slice(0, need));
      const hs = P.evaluate7(hero[0], hero[1], full[0], full[1], full[2], full[3], full[4]);
      const vs = P.evaluate7(v.a, v.b, full[0], full[1], full[2], full[3], full[4]);
      if (hs > vs) win++; else if (hs === vs) tie++;
    }
    return { eq: (win + tie * 0.5) / samples, samples, combos: live.length };
  }

  // both sides unknown: used for the "who has the range advantage" note
  function rangeEquity(rangeA, rangeB, board, opts) {
    const samples = (opts && opts.samples) || 600;
    const rng = (opts && opts.rng) || Math.random;
    const a = expandRange(rangeA, board);
    const b = expandRange(rangeB, board);
    if (!a.length || !b.length) return null;
    const cumA = cumulative(a), cumB = cumulative(b);
    const need = 5 - board.length;
    const pool0 = [];
    const used = new Set(board);
    for (let c = 0; c < 52; c++) if (!used.has(c)) pool0.push(c);
    let win = 0, tie = 0, n = 0;
    for (let s = 0; s < samples; s++) {
      const x = pickWeighted(a, cumA, rng);
      const y = pickWeighted(b, cumB, rng);
      if (x.a === y.a || x.a === y.b || x.b === y.a || x.b === y.b) continue;
      const avail = pool0.filter((c) => c !== x.a && c !== x.b && c !== y.a && c !== y.b);
      const run = [];
      for (let k = 0; k < need; k++) {
        const idx = Math.floor(rng() * avail.length);
        run[k] = avail[idx];
        avail[idx] = avail[avail.length - 1];
        avail.pop();
      }
      const full = board.concat(run);
      const sx = P.evaluate7(x.a, x.b, full[0], full[1], full[2], full[3], full[4]);
      const sy = P.evaluate7(y.a, y.b, full[0], full[1], full[2], full[3], full[4]);
      if (sx > sy) win++; else if (sx === sy) tie++;
      n++;
    }
    if (!n) return null;
    return { eq: (win + tie * 0.5) / n, samples: n };
  }

  /* --------------------------------------------------------------- pot math */
  function potOdds(pot, toCall) {
    if (!toCall || toCall <= 0) return { required: 0, ratio: null };
    return { required: toCall / (pot + toCall), ratio: (pot + toCall) / toCall };
  }
  function spr(pot, stack) {
    return pot > 0 ? stack / pot : 0;
  }

  /* ------------------------------------------------------------- the model */
  // Documented teaching heuristic — see NOTES.md §7. Not an equilibrium.
  function advice(o) {
    const eq = o.eq || 0;
    const pot = o.pot || 0;
    const toCall = o.toCall || 0;
    const street = o.street || 'flop';
    const drawsList = o.draws || [];
    const tex = o.texture || { tags: [], wet: 0.3 };
    const pos = o.position === 'ip' ? 'ip' : 'oop';
    const s = o.spr != null ? o.spr : spr(pot, o.stack || 0);
    const required = potOdds(pot, toCall).required;

    const outs = drawOuts(drawsList);
    const strongDraw = outs >= 8;
    const why = [];
    let action = 'Check';
    let size = 0;
    let tone = 'check';

    why.push('Equity vs their range: ' + (eq * 100).toFixed(1) + '%' +
      (o.samples ? ' (' + o.samples.toLocaleString() + ' runouts)' : ''));

    if (toCall > 0) {
      why.push('Need ' + (required * 100).toFixed(1) + '% to call ' + toCall.toFixed(1) +
        'bb into ' + pot.toFixed(1) + 'bb');
      if (eq < required * 0.92) {
        action = 'Fold'; tone = 'fold';
        why.push('Your equity is below the price — folding is the only line that does not lose money.');
        if (outs >= 4) why.push('You do have ' + outs + ' outs, but not enough to pay this price.');
      } else if (eq > 0.72 && s > 1.5) {
        action = 'Raise'; size = Math.min(o.stack || pot, Math.max(toCall * 3, toCall * 2.5)); tone = 'raise';
        why.push('Well ahead of the range that bets here — raise for value.');
      } else if (strongDraw && street !== 'river' && eq > required + 0.12) {
        action = 'Raise'; size = Math.min(o.stack || pot, Math.max(toCall * 3, toCall * 2.5)); tone = 'raise';
        why.push('Strong draw (' + outs + ' outs): raising keeps your equity and puts pressure on made hands.');
      } else {
        action = 'Call'; tone = 'call';
        why.push('Enough equity to continue, but not enough to raise.');
      }
    } else {
      const wet = tex.wet;
      if (eq > 0.7 && s > 0.75) {
        action = 'Bet'; size = Math.round(pot * 0.66 * 10) / 10; tone = 'raise';
        why.push('Clear value spot — target a big chunk of their range.');
        if (wet > 0.6) why.push('Board is wet (' + tex.tags.join(', ') + '): size up to charge the draws.');
      } else if (eq > 0.62) {
        action = 'Bet'; size = Math.round(pot * 0.5 * 10) / 10; tone = 'raise';
        why.push('Ahead of most of the range — a medium size keeps worse hands in.');
      } else if (strongDraw && street !== 'river' && pos === 'ip') {
        action = 'Bet'; size = Math.round(pot * 0.33 * 10) / 10; tone = 'raise';
        why.push('Semi-bluff: ' + outs + ' outs plus fold equity, and you are in position to take a free card later.');
      } else if (eq < 0.34 && pos === 'ip' && street !== 'river' && wet < 0.5) {
        action = 'Bet'; size = Math.round(pot * 0.33 * 10) / 10; tone = 'raise';
        why.push('Cheap bluff on a dry board: few hands in their range want to continue.');
      } else {
        action = 'Check'; tone = 'check';
        why.push('Showdown value or no fold equity — checking keeps the pot manageable.');
      }
    }

    if (s < 2 && eq > 0.55) why.push('SPR ' + s.toFixed(1) + ' — with this little behind you are committing with most strong hands.');
    if (s > 6) why.push('SPR ' + s.toFixed(1) + ' — deep stacks, so implied odds matter more than raw equity.');

    const label = action === 'Bet' || action === 'Raise'
      ? action + ' ' + size.toFixed(1) + 'bb'
      : action;

    return { action, size, label, tone, required, why, outs };
  }

  /* ---------------------------------------------------------- random helpers */
  function dealBoard(existing, n, rng) {
    const r = rng || Math.random;
    const used = new Set(existing);
    const out = existing.slice();
    while (out.length < n) {
      const c = Math.floor(r() * 52);
      if (used.has(c)) continue;
      used.add(c);
      out.push(c);
    }
    return out;
  }

  function sampleCombo(rangeMap, dead, rng) {
    const list = expandRange(rangeMap, dead || []);
    if (!list.length) return null;
    const cum = cumulative(list);
    const pick = pickWeighted(list, cum, rng || Math.random);
    return [pick.a, pick.b];
  }

  global.Postflop = {
    cards, toStr, score5, bestScore, cmpScore, CAT_NAME,
    madeHand, draws, drawOuts, texture,
    expandRange, equityVsRange, rangeEquity,
    potOdds, spr, advice, dealBoard, sampleCombo,
  };
})(typeof window !== 'undefined' ? window : globalThis);
