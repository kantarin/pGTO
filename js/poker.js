/* pGTO — poker core: cards, hand classes, combos, 7-card evaluator, range parsing.
 * No dependencies. Works from file:// too.
 */
(function (global) {
  'use strict';

  const RANKS = '23456789TJQKA'; // index 0..12 -> rank 2..14
  const SUITS = 'shdc';
  const SUIT_SYM = { s: '\u2660', h: '\u2665', d: '\u2666', c: '\u2663' };
  const SUIT_NAME = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };

  const HAND_CLASSES = []; // 169
  const HAND_INDEX = Object.create(null);

  function rankChar(r) { return RANKS[r - 2]; }
  function rankOfCard(c) { return (c >> 2) + 2; }
  function suitOfCard(c) { return c & 3; }
  function cardStr(c) { return rankChar(rankOfCard(c)) + SUITS[suitOfCard(c)]; }
  function cardFromStr(s) {
    const r = s[0].toUpperCase();
    const ri = RANKS.indexOf(r);
    const si = SUITS.indexOf(s[1].toLowerCase());
    if (ri < 0 || si < 0) throw new Error('bad card: ' + s);
    return ri * 4 + si;
  }
  function cardHtml(c) {
    const r = rankChar(rankOfCard(c));
    const s = SUITS[suitOfCard(c)];
    return '<span class="card suit-' + s + '">' + r + SUIT_SYM[s] + '</span>';
  }

  function makeClass(a, b) {
    // a,b are ranks 2..14
    const hi = Math.max(a, b), lo = Math.min(a, b);
    if (hi === lo) return rankChar(hi) + rankChar(hi);
    return rankChar(hi) + rankChar(lo) + (a === b ? '' : 's');
  }
  function classOfCards(c1, c2) {
    const r1 = rankOfCard(c1), r2 = rankOfCard(c2);
    if (r1 === r2) return rankChar(r1) + rankChar(r2);
    const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
    return rankChar(hi) + rankChar(lo) + (suitOfCard(c1) === suitOfCard(c2) ? 's' : 'o');
  }
  function classOfStr(s) {
    s = String(s).trim();
    if (!s) return null;
    const hi = s[0].toUpperCase(), lo = s[1].toUpperCase();
    if (RANKS.indexOf(hi) < 0 || RANKS.indexOf(lo) < 0) return null;
    if (hi === lo) return hi + lo;
    const kind = (s[2] || 's').toLowerCase();
    return (RANKS.indexOf(hi) > RANKS.indexOf(lo) ? hi + lo : lo + hi) + (kind === 'o' ? 'o' : 's');
  }

  // Build the 169 classes in grid order (rows A..2, cols A..2)
  (function buildClasses() {
    for (let i = 0; i < 13; i++) {
      for (let j = 0; j < 13; j++) {
        const ri = 14 - i, rj = 14 - j;
        let cls;
        if (i === j) cls = rankChar(ri) + rankChar(ri);
        else if (i < j) cls = rankChar(ri) + rankChar(rj) + 's';
        else cls = rankChar(rj) + rankChar(ri) + 'o';
        HAND_CLASSES.push(cls);
        HAND_INDEX[cls] = HAND_CLASSES.length - 1;
      }
    }
  })();

  const ALL_CLASSES_SORTED = Object.keys(HAND_INDEX).sort((a, b) => HAND_INDEX[a] - HAND_INDEX[b]);

  function comboCount(cls) {
    if (cls[0] === cls[1]) return 6;
    return cls[2] === 's' ? 4 : 12;
  }

  const comboCache = Object.create(null);
  function combosOf(cls) {
    if (comboCache[cls]) return comboCache[cls];
    const out = [];
    const r1 = RANKS.indexOf(cls[0]) + 2;
    const r2 = RANKS.indexOf(cls[1]) + 2;
    if (r1 === r2) {
      for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) out.push([(r1 - 2) * 4 + a, (r1 - 2) * 4 + b]);
    } else if (cls[2] === 's') {
      for (let s = 0; s < 4; s++) out.push([(r1 - 2) * 4 + s, (r2 - 2) * 4 + s]);
    } else {
      for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b) out.push([(r1 - 2) * 4 + a, (r2 - 2) * 4 + b]);
    }
    comboCache[cls] = out;
    return out;
  }

  /* ---------------- 7 card evaluator ---------------- */
  // score = category<<24 | k1<<20 | k2<<16 | k3<<12 | k4<<8 | k5<<4   (higher is better)
  const CAT = { HIGH: 0, PAIR: 1, TWO_PAIR: 2, TRIPS: 3, STRAIGHT: 4, FLUSH: 5, FULL_HOUSE: 6, QUADS: 7, STRAIGHT_FLUSH: 8 };
  const cnt = new Int8Array(13);
  const cs = new Int32Array(7);

  // packs up to 5 kickers (highest first) starting at bit 20
  function kick(mask, n, start) {
    let packed = 0, got = 0;
    const base = start === undefined ? 20 : start;
    for (let r = 12; r >= 0 && got < n; r--) {
      if (mask & (1 << r)) { packed |= (r + 2) << (base - 4 * got); got++; }
    }
    return packed;
  }

  function straightHigh(mask) {
    for (let hi = 12; hi >= 4; hi--) {
      let m = 0;
      for (let k = 0; k < 5; k++) m |= 1 << (hi - k);
      if ((mask & m) === m) return hi + 2;
    }
    const wheel = (1 << 12) | 1 | 2 | 4 | 8; // A,2,3,4,5
    if ((mask & wheel) === wheel) return 5;
    return 0;
  }

  function evaluate7(c0, c1, c2, c3, c4, c5, c6) {
    cs[0] = c0; cs[1] = c1; cs[2] = c2; cs[3] = c3; cs[4] = c4; cs[5] = c5; cs[6] = c6;
    const suitMask = [0, 0, 0, 0];
    const suitCnt = [0, 0, 0, 0];
    let allMask = 0;
    for (let i = 0; i < 7; i++) {
      const c = cs[i];
      const r = c >> 2, s = c & 3;
      suitMask[s] |= 1 << r;
      suitCnt[s]++;
      allMask |= 1 << r;
      cnt[r]++;
    }

    let flushSuit = -1;
    for (let s = 0; s < 4; s++) if (suitCnt[s] >= 5) flushSuit = s;

    if (flushSuit >= 0) {
      const fm = suitMask[flushSuit];
      const sf = straightHigh(fm);
      if (sf) { clearCnt(); return (CAT.STRAIGHT_FLUSH << 24) | (sf << 20); }
    }

    let quad = 0, trips = 0, trips2 = 0, pairs = 0, pairs2 = 0;
    for (let r = 12; r >= 0; r--) {
      const n = cnt[r];
      if (n === 4) { if (!quad) quad = r + 2; }
      else if (n === 3) { if (!trips) trips = r + 2; else if (!trips2) trips2 = r + 2; }
      else if (n === 2) { if (!pairs) pairs = r + 2; else if (!pairs2) pairs2 = r + 2; }
    }

    if (quad) {
      const out = (CAT.QUADS << 24) | (quad << 20) | kick(allMask & ~(1 << (quad - 2)), 1, 16);
      clearCnt(); return out;
    }
    if (trips && (trips2 || pairs)) {
      const second = Math.max(trips2, pairs);
      const out = (CAT.FULL_HOUSE << 24) | (trips << 20) | (second << 16);
      clearCnt(); return out;
    }
    if (flushSuit >= 0) {
      const out = (CAT.FLUSH << 24) | kick(suitMask[flushSuit], 5);
      clearCnt(); return out;
    }
    const sh = straightHigh(allMask);
    if (sh) { clearCnt(); return (CAT.STRAIGHT << 24) | (sh << 20); }
    if (trips) {
      const out = (CAT.TRIPS << 24) | (trips << 20) | kick(allMask & ~(1 << (trips - 2)), 2, 16);
      clearCnt(); return out;
    }
    if (pairs && pairs2) {
      const out = (CAT.TWO_PAIR << 24) | (pairs << 20) | (pairs2 << 16) |
        kick(allMask & ~(1 << (pairs - 2)) & ~(1 << (pairs2 - 2)), 1, 12);
      clearCnt(); return out;
    }
    if (pairs) {
      const out = (CAT.PAIR << 24) | (pairs << 20) | kick(allMask & ~(1 << (pairs - 2)), 3, 16);
      clearCnt(); return out;
    }
    const out = (CAT.HIGH << 24) | kick(allMask, 5);
    clearCnt(); return out;
  }

  function clearCnt() {
    for (let i = 0; i < 7; i++) cnt[cs[i] >> 2] = 0;
  }

  function categoryName(score) {
    const c = score >>> 24;
    return ['High card', 'Pair', 'Two pair', 'Trips', 'Straight', 'Flush', 'Full house', 'Quads', 'Straight flush'][c] || '?';
  }

  /* ---------------- range text parsing ---------------- */
  // Supports: "AA", "TT-77", "A2s+", "A5s-A2s", "KTo+", "AK", combos with weights "A5s:0.5",
  // and weighted groups "[50]A5s[/50]" is NOT supported — keep it simple & predictable.
  function parseHandToken(tok) {
    tok = tok.trim().toUpperCase().replace(/\s+/g, '');
    if (!tok) return [];
    let weight = 1;
    const wm = tok.match(/^(.*?)(?::(\d*\.?\d+))?$/);
    if (wm && wm[2] !== undefined) { weight = parseFloat(wm[2]); tok = wm[1]; }
    const out = [];
    const plus = tok.endsWith('+');
    if (plus) tok = tok.slice(0, -1);

    // range like TT-77 or A5s-A2s
    if (tok.includes('-')) {
      const [a, b] = tok.split('-');
      const expand = (s) => parseHandToken(s).map((x) => x[0]);
      let list;
      const ra = a[0], rb = b[0];
      const isPairRange = a.length === 2 && b.length === 2 && a[0] === a[1] && b[0] === b[1];
      if (isPairRange) {
        const hi = Math.max(RANKS.indexOf(ra), RANKS.indexOf(rb));
        const lo = Math.min(RANKS.indexOf(ra), RANKS.indexOf(rb));
        list = [];
        for (let i = lo; i <= hi; i++) list.push(RANKS[i] + RANKS[i]);
      } else {
        // A5s-A2s style: same high card, kicker range
        const kind = a.length > 2 ? a[2] : (b.length > 2 ? b[2] : 's');
        const hiIdx = RANKS.indexOf(ra);
        let lo1 = RANKS.indexOf(a[1]), lo2 = RANKS.indexOf(b[1]);
        if (lo1 > lo2) { const t = lo1; lo1 = lo2; lo2 = t; }
        list = [];
        for (let i = lo1; i <= lo2; i++) {
          if (RANKS[i] === ra) continue;
          list.push(ra + RANKS[i] + (kind === 'O' ? 'o' : 's'));
        }
      }
      for (const h of list) out.push([h, weight]);
      return out;
    }

    // pair
    if (tok.length === 2 && tok[0] === tok[1]) {
      if (plus) {
        const idx = RANKS.indexOf(tok[0]);
        for (let i = idx; i < 13; i++) out.push([RANKS[i] + RANKS[i], weight]);
      } else out.push([tok, weight]);
      return out;
    }
    // non pair
    const hi = tok[0], lo = tok[1];
    const kind = tok[2] || 's';
    if (plus) {
      const hiIdx = RANKS.indexOf(hi);
      const loIdx = RANKS.indexOf(lo);
      // A2s+ means A2s..AKs ; KTo+ means KTo..KQo
      for (let i = loIdx; i < hiIdx; i++) {
        if (RANKS[i] === hi) continue;
        out.push([hi + RANKS[i] + (kind === 'O' ? 'o' : 's'), weight]);
      }
      if (kind === 'S' || kind === 's') {
        // also include pairs? no.
      }
      return out;
    }
    out.push([hi + lo + (kind === 'O' ? 'o' : 's'), weight]);
    return out;
  }

  function parseRange(text) {
    const res = Object.create(null);
    String(text || '').split(/[,\s]+/).forEach((tok) => {
      if (!tok) return;
      for (const [cls, w] of parseHandToken(tok)) {
        if (!HAND_INDEX[cls] && HAND_INDEX[cls] !== 0) return;
        res[cls] = Math.max(res[cls] || 0, w);
      }
    });
    return res;
  }

  /* ---------------- tiny RNG ---------------- */
  function makeRng(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  global.PokerCore = {
    RANKS, SUITS, SUIT_SYM, SUIT_NAME, HAND_CLASSES, HAND_INDEX, ALL_CLASSES_SORTED,
    rankChar, rankOfCard, suitOfCard, cardStr, cardFromStr, cardHtml,
    classOfCards, classOfStr, makeClass, comboCount, combosOf,
    evaluate7, categoryName, CAT,
    parseRange, parseHandToken, makeRng,
  };
})(typeof window !== 'undefined' ? window : globalThis);
