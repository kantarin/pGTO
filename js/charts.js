/* pGTO — range model & spot builder.
 *
 * Builds a full preflop spot tree for the 8-max MTT game (40bb, 12.5% ante).
 *
 * DATA PROVENANCE (shown in the UI as a badge on every spot):
 *   - "authored"  : RFI (open) ranges, written hand-by-hand from study charts.
 *   - "modeled"   : facing-a-raise / facing-a-3bet ranges, derived from the
 *                   authored open ranges with an equity + playability model.
 * Neither is solver output. See NOTES.md for how to plug real solver data in.
 */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const EQ = global.PGTO_EQ_RANDOM || {};

  const GAME_ID = 'MTT-8Max-12.5-40';

  const POSITIONS = [
    { id: 'UTG', stack: 40, blind: 0, name: 'UTG' },
    { id: 'UTG+1', stack: 40, blind: 0, name: 'UTG+1' },
    { id: 'LJ', stack: 40, blind: 0, name: 'LJ' },
    { id: 'HJ', stack: 40, blind: 0, name: 'HJ' },
    { id: 'CO', stack: 40, blind: 0, name: 'CO' },
    { id: 'BTN', stack: 40, blind: 0, name: 'BTN' },
    { id: 'SB', stack: 39.5, blind: 0.5, name: 'SB' },
    { id: 'BB', stack: 39, blind: 1, name: 'BB' },
  ];
  const POS_INDEX = {};
  POSITIONS.forEach((p, i) => { POS_INDEX[p.id] = i; });
  const POS = {};
  POSITIONS.forEach((p) => { POS[p.id] = p; });

  const ANTE = 0.125;
  const START_POT = ANTE * 8 + 0.5 + 1; // 2.5

  /* ------------------------------------------------------------------ tiers */
  const TIER_LISTS = {
    T1: ['AA', 'KK', 'QQ', 'JJ', 'AKs', 'AKo'],
    T2: ['TT', '99', 'AQs', 'AJs', 'KQs', 'AQo'],
    T3: ['88', '77', '66', 'ATs', 'A9s', 'KJs', 'KTs', 'QJs', 'JTs', 'T9s', '98s', 'AJo', 'KQo'],
    T4: ['55', '44', '33', '22', 'A8s', 'A7s', 'A6s', 'A5s', 'A4s', 'A3s', 'A2s',
      'K9s', 'K8s', 'QTs', 'Q9s', 'J9s', 'T8s', '87s', '76s', '65s', '54s',
      'ATo', 'A9o', 'KJo', 'QJo'],
    T5: ['K7s', 'K6s', 'K5s', 'K4s', 'K3s', 'K2s', 'Q8s', 'Q7s', 'J8s', 'J7s', 'T7s',
      '97s', '86s', '75s', '64s', '53s', 'A8o', 'A7o', 'A6o', 'A5o', 'KTo', 'K9o',
      'QTo', 'JTo', '98o', '87o'],
  };

  function isSuited(c) { return c.length === 3 && c[2] === 's'; }
  function isPair(c) { return c[0] === c[1]; }
  function rankIdx(ch) { return P.RANKS.indexOf(ch); }

  function powerScore(cls) {
    const eq = EQ[cls] != null ? EQ[cls] : 0.45;
    let s = eq;
    if (isPair(cls)) s += 0.075;
    if (isSuited(cls)) s += 0.035;
    if (!isPair(cls)) {
      const hi = rankIdx(cls[0]), lo = rankIdx(cls[1]);
      const gap = hi - lo;
      if (gap === 1) s += 0.022;
      else if (gap === 2) s += 0.012;
      else if (gap === 3) s += 0.005;
      if (hi === 12) s += 0.02;      // ace blockers
      if (cls[0] === 'A' && lo <= 4) s += 0.012; // wheel aces play well
    }
    return s;
  }

  function playability(cls) {
    // implied-odds flavour: suited / connected hands realise more than raw equity suggests
    let p = 0;
    if (isPair(cls)) p += 0.05;
    if (isSuited(cls)) p += 0.05;
    if (!isPair(cls)) {
      const hi = rankIdx(cls[0]), lo = rankIdx(cls[1]);
      const gap = hi - lo;
      if (gap === 1) p += 0.045;
      else if (gap === 2) p += 0.028;
      else if (gap === 3) p += 0.012;
      if (hi === 12) p += 0.015;
    }
    return p;
  }

  const TIER_OF = {};
  const TIER_POS = {}; // 0 = strongest inside its tier
  const TIER_SIZE = {};
  Object.keys(TIER_LISTS).forEach((t) => {
    TIER_SIZE[t] = TIER_LISTS[t].length;
    TIER_LISTS[t].forEach((cls, i) => { TIER_OF[cls] = t; TIER_POS[cls] = i; });
  });
  // T6 = everything that is not explicitly tiered, ordered by power score
  const T6 = P.HAND_CLASSES.filter((c) => !TIER_OF[c]).sort((a, b) => powerScore(b) - powerScore(a));
  T6.forEach((cls, i) => { TIER_OF[cls] = 'T6'; TIER_POS[cls] = i; });
  TIER_SIZE.T6 = T6.length;

  /* ------------------------------------------------- range helpers */
  // value: number (constant weight) or [from,to] (linear ramp across the tier)
  function tierWeight(hand, spec) {
    const t = TIER_OF[hand];
    let v = spec[t];
    if (v === undefined) v = spec[t.toLowerCase()];
    if (v === undefined) return 0;
    if (typeof v === 'number') return v;
    const n = TIER_SIZE[t];
    const pos = TIER_POS[hand];
    const f = n <= 1 ? 0 : pos / (n - 1);
    return v[0] + (v[1] - v[0]) * f;
  }

  function combos(cls) { return P.comboCount(cls); }
  const TOTAL_COMBOS = 1326;

  // top-x% selection by score, with a soft band so the edge of the range mixes
  function selectByScore(targetPct, scoreFn, band) {
    const b = band === undefined ? 0.015 : band;
    const target = targetPct * TOTAL_COMBOS;
    const sorted = P.HAND_CLASSES.slice().sort((a, b2) => scoreFn(b2) - scoreFn(a));
    const out = {};
    let cum = 0;
    for (const h of sorted) {
      const start = cum;
      cum += combos(h);
      if (start >= target) { out[h] = 0; continue; }
      const w = Math.max(0, Math.min(1, (target - start) / (b * TOTAL_COMBOS)));
      out[h] = w;
    }
    return out;
  }

  function rangePct(strat, actionIds) {
    let sum = 0;
    for (const h in strat) {
      const s = strat[h];
      let w = 0;
      for (const a of actionIds) w += s[a] || 0;
      sum += combos(h) * Math.min(1, w);
    }
    return sum / TOTAL_COMBOS;
  }

  function normalize(strat) {
    for (const h in strat) {
      const s = strat[h];
      let sum = 0;
      for (const a in s) sum += s[a];
      if (sum > 1.0000001) {
        for (const a in s) s[a] = s[a] / sum;
      }
      // drop noise
      for (const a in s) {
        if (s[a] < 0.005) delete s[a];
        else s[a] = Math.round(s[a] * 1000) / 1000;
      }
      if (!Object.keys(s).length) delete strat[h];
    }
    return strat;
  }

  /* --------------------------------------------------------- RFI ranges */
  // Open (raise first in) charts, 40bb with a 12.5% ante, 8-max.
  // Tiers fade out at the bottom so the boundary mixes instead of being a hard line.
  const RFI_SPEC = {
    UTG: { T1: 1, T2: 1, T3: 1, T4: [1, 0.12] },
    'UTG+1': { T1: 1, T2: 1, T3: 1, T4: [1, 0.3] },
    LJ: { T1: 1, T2: 1, T3: 1, T4: [1, 0.55] },
    HJ: { T1: 1, T2: 1, T3: 1, T4: 1, T5: [0.28, 0] },
    CO: { T1: 1, T2: 1, T3: 1, T4: 1, T5: [0.78, 0.05] },
    BTN: { T1: 1, T2: 1, T3: 1, T4: 1, T5: [1, 0.62], T6: [0.32, 0] },
    SB: { T1: 1, T2: 1, T3: 1, T4: [1, 0.92], T5: [0.95, 0.4], T6: [0.26, 0.02] },
  };
  // SB mixes in a limping range instead of opening everything
  const SB_LIMP = { T5: [0.7, 0.15], T6: [0.3, 0.04] };

  function buildRfi(posId) {
    const spec = RFI_SPEC[posId];
    const strat = {};
    const isSB = posId === 'SB';
    const limpToggle = isSB ? SB_LIMP : null;
    for (const h of P.HAND_CLASSES) {
      let r = tierWeight(h, spec);
      let l = limpToggle ? tierWeight(h, limpToggle) * (1 - Math.min(1, r)) : 0;
      r = Math.min(1, Math.max(0, r));
      if (r + l > 1) { const k = 1 / (r + l); r *= k; l *= k; }
      const s = {};
      if (r > 0.004) s.r = r;
      if (l > 0.004) s.c = l;
      const f = 1 - r - l;
      if (f > 0.004) s.f = f;
      strat[h] = s;
    }
    return normalize(strat);
  }

  /* ------------------------------------------------ facing a raise (3bet) */
  // {opener: {ip:{cont,3bet}, sb:{...}, bb:{...}}} — percentages of all hands
  const DEF = {
    UTG: { ip: { cont: 0.105, three: 0.045 }, sb: { cont: 0.12, three: 0.055 }, bb: { cont: 0.24, three: 0.07 } },
    'UTG+1': { ip: { cont: 0.115, three: 0.048 }, sb: { cont: 0.13, three: 0.06 }, bb: { cont: 0.255, three: 0.075 } },
    LJ: { ip: { cont: 0.13, three: 0.055 }, sb: { cont: 0.145, three: 0.065 }, bb: { cont: 0.27, three: 0.08 } },
    HJ: { ip: { cont: 0.15, three: 0.06 }, sb: { cont: 0.165, three: 0.07 }, bb: { cont: 0.29, three: 0.085 } },
    CO: { ip: { cont: 0.18, three: 0.07 }, sb: { cont: 0.19, three: 0.08 }, bb: { cont: 0.32, three: 0.09 } },
    BTN: { sb: { cont: 0.24, three: 0.115 }, bb: { cont: 0.4, three: 0.12 } },
    SB: { bb: { cont: 0.44, three: 0.13 } },
  };

  // hands that 3-bet as bluffs (blockers / playability) — weight added on top of value 3bets
  const THREEBET_BLUFFS = {
    'A5s': 0.55, 'A4s': 0.5, 'A3s': 0.4, 'A2s': 0.35,
    'K9s': 0.35, 'K8s': 0.25, 'QTs': 0.3, 'JTs': 0.3, 'T9s': 0.25, '98s': 0.2, '87s': 0.15,
    'ATo': 0.2, 'AJo': 0.3, 'KQo': 0.35,
  };

  function heroClass(posId) {
    if (posId === 'SB') return 'sb';
    if (posId === 'BB') return 'bb';
    return 'ip';
  }

  function buildVsRaise(openerId, heroId) {
    const cls = heroClass(heroId);
    const t = DEF[openerId] && DEF[openerId][cls];
    if (!t) return null;
    const isBlind = cls === 'bb' || cls === 'sb';
    const threeScore = (h) => powerScore(h) + playability(h) * 0.5;
    const contScore = (h) => powerScore(h) + playability(h);
    const three = selectByScore(t.three, threeScore, 0.012);
    const cont = selectByScore(t.cont, contScore, 0.015);
    const strat = {};
    for (const h of P.HAND_CLASSES) {
      let w3 = Math.min(1, three[h] || 0);
      if (THREEBET_BLUFFS[h]) w3 = Math.min(1, w3 + THREEBET_BLUFFS[h] * (isBlind ? 0.5 : 0.6));
      const c = Math.max(0, (cont[h] || 0) - w3);
      const s = {};
      if (w3 > 0.004) s.r = w3;
      if (c > 0.004) s.c = c;
      const f = 1 - w3 - c;
      if (f > 0.004) s.f = f;
      strat[h] = s;
    }
    return normalize(strat);
  }

  /* ---------------------------------------------- facing a 3bet (4bet) */
  function buildVs3Bet(openerId) {
    const openPct = rangePct(buildRfi(openerId), ['r', 'c']);
    const cont = Math.max(0.04, openPct * 0.52);
    const four = Math.max(0.015, openPct * 0.17);
    const fourSet = selectByScore(four, (h) => powerScore(h) + (isPair(h) ? 0.03 : 0), 0.008);
    const contSet = selectByScore(cont, (h) => powerScore(h) + playability(h) * 0.8, 0.012);
    const strat = {};
    for (const h of P.HAND_CLASSES) {
      const w4 = Math.min(1, fourSet[h] || 0);
      const c = Math.max(0, (contSet[h] || 0) - w4);
      const s = {};
      if (w4 > 0.004) s.r = w4;
      if (c > 0.004) s.c = c;
      const f = 1 - w4 - c;
      if (f > 0.004) s.f = f;
      strat[h] = s;
    }
    return normalize(strat);
  }

  /* ------------------------------------------------------- pot / sizing */
  function round1(x) { return Math.round(x * 10) / 10; }

  function rfiSize(posId) { return posId === 'SB' ? 3.5 : 2.2; }
  function threeBetSize(openTo, heroId) {
    const oop = heroId === 'SB' || heroId === 'BB';
    return round1(openTo * (oop ? 4 : 3));
  }

  function mkNode(cfg) {
    const heroPos = POS[cfg.hero] || { blind: 0 };
    const node = {
      id: cfg.id,
      game: GAME_ID,
      kind: cfg.kind,
      hero: cfg.hero,
      heroPaid: heroPos.blind || 0,
      pot: round1(cfg.pot),
      toCall: round1(cfg.toCall || 0),
      actions: cfg.actions,
      history: cfg.history || [],
      strat: cfg.strat,
      source: cfg.source || 'modeled',
      title: cfg.title,
      villainRange: cfg.villainRange || null,
    };
    node.mix = {};
    let tot = 0;
    for (const a of node.actions) {
      let w = 0;
      for (const h in node.strat) w += combos(h) * (node.strat[h][a.id] || 0);
      node.mix[a.id] = w / TOTAL_COMBOS;
      tot += w;
    }
    node.mixTotal = tot / TOTAL_COMBOS;
    return node;
  }

  function historyBefore(upToIdx, acted) {
    // acted: {posId: {act, to}}
    const out = [];
    for (let i = 0; i < upToIdx; i++) {
      const p = POSITIONS[i].id;
      const a = acted[p] || { act: 'f' };
      out.push({ pos: p, act: a.act, to: a.to });
    }
    return out;
  }

  function buildGame() {
    const nodes = {};

    // ---- RFI nodes: everyone in front folded
    for (const pos of POSITIONS) {
      if (pos.id === 'BB') continue;
      const strat = buildRfi(pos.id);
      const actions = [{ id: 'f', label: 'Fold' }];
      if (pos.id === 'SB') {
        actions.push({ id: 'c', label: 'Call', to: 1 });
        actions.push({ id: 'r', label: 'Raise 3.5', to: 3.5 });
      } else {
        actions.push({ id: 'r', label: 'Raise 2.2', to: 2.2 });
      }
      nodes['RFI:' + pos.id] = mkNode({
        id: 'RFI:' + pos.id,
        kind: 'rfi',
        hero: pos.id,
        pot: START_POT,
        toCall: pos.id === 'SB' ? 0.5 : 0,
        actions,
        history: historyBefore(POS_INDEX[pos.id], {}),
        strat,
        source: 'authored',
        title: pos.id + ' — first in',
        villainRange: null,
      });
    }

    // ---- facing a single raise
    for (const opener of POSITIONS) {
      if (opener.id === 'BB') continue;
      const openTo = rfiSize(opener.id);
      for (const hero of POSITIONS) {
        if (POS_INDEX[hero.id] <= POS_INDEX[opener.id]) continue;
        if (hero.id === 'BB' && opener.id === 'SB') {
          // SB open -> BB has a call/fold/3bet decision (BB closes the action)
        }
        const strat = buildVsRaise(opener.id, hero.id);
        if (!strat) continue;
        const acted = { [opener.id]: { act: 'r', to: openTo } };
        for (let i = POS_INDEX[opener.id] + 1; i < POS_INDEX[hero.id]; i++) acted[POSITIONS[i].id] = { act: 'f' };
        const bet3 = threeBetSize(openTo, hero.id);
        const pot = START_POT + openTo;
        const heroPaid = hero.blind || 0;
        nodes['vs:' + opener.id + ':' + hero.id] = mkNode({
          id: 'vs:' + opener.id + ':' + hero.id,
          kind: 'vsRaise',
          hero: hero.id,
          pot,
          toCall: round1(openTo - heroPaid),
          actions: [
            { id: 'f', label: 'Fold' },
            { id: 'c', label: 'Call ' + round1(openTo), to: openTo },
            { id: 'r', label: 'Raise ' + bet3, to: bet3 },
          ],
          history: historyBefore(POS_INDEX[hero.id], acted),
          strat,
          source: 'modeled',
          title: hero.id + ' vs ' + opener.id + ' open',
          villainRange: opener.id,
        });
      }
    }

    // ---- opener facing a 3bet (hero = opener, 3bettor = next seat in)
    for (const opener of POSITIONS) {
      if (opener.id === 'BB' || opener.id === 'SB') continue;
      const openTo = rfiSize(opener.id);
      const idx = POS_INDEX[opener.id];
      const threebettor = POSITIONS[idx + 1];
      const bet3 = threeBetSize(openTo, threebettor.id);
      const strat = buildVs3Bet(opener.id);
      const acted = { [opener.id]: { act: 'r', to: openTo }, [threebettor.id]: { act: 'r', to: bet3 } };
      const bet4 = round1(bet3 * 2.3);
      nodes['vs3:' + opener.id] = mkNode({
        id: 'vs3:' + opener.id,
        kind: 'vs3Bet',
        hero: opener.id,
        pot: START_POT + openTo + bet3,
        toCall: round1(bet3 - openTo),
        actions: [
          { id: 'f', label: 'Fold' },
          { id: 'c', label: 'Call ' + bet3, to: bet3 },
          { id: 'r', label: 'Raise ' + bet4, to: bet4 },
        ],
        history: [acted[opener.id], { pos: threebettor.id, act: 'r', to: bet3 }],
        strat,
        source: 'modeled',
        title: opener.id + ' vs ' + threebettor.id + ' 3-bet',
        villainRange: threebettor.id,
      });
    }

    // ---- BB facing an SB limp
    {
      const raisePct = 0.16;
      const raiseSet = selectByScore(raisePct, (h) => powerScore(h) + playability(h) * 0.6, 0.012);
      const strat = {};
      for (const h of P.HAND_CLASSES) {
        const r = Math.min(1, raiseSet[h] || 0);
        const st = {};
        if (r > 0.004) st.r = r;
        const x = 1 - r;
        if (x > 0.004) st.x = x;
        strat[h] = st;
      }
      nodes['vsl:SB'] = mkNode({
        id: 'vsl:SB',
        kind: 'vsLimp',
        hero: 'BB',
        pot: START_POT + 1,
        toCall: 0,
        actions: [{ id: 'x', label: 'Check' }, { id: 'r', label: 'Raise 4.5', to: 4.5 }],
        history: [{ pos: 'SB', act: 'c', to: 1 }],
        strat: normalize(strat),
        source: 'modeled',
        title: 'BB vs SB limp',
        villainRange: 'SB',
      });
    }

    return {
      id: GAME_ID,
      name: 'MTT 8-max',
      types: ['MTT', '8Max', '12.5% ante'],
      ante: ANTE,
      effStack: 40,
      positions: POSITIONS,
      startPot: START_POT,
      nodes,
    };
  }

  const GAME = buildGame();

  global.Charts = {
    GAME, GAME_ID, POSITIONS, POS_INDEX, POS, ANTE, START_POT,
    TIER_LISTS, TIER_OF, powerScore, buildRfi, buildVsRaise, selectByScore,
    rangePct, combos, TOTAL_COMBOS, round1, rfiSize, threeBetSize,
  };
})(typeof window !== 'undefined' ? window : globalThis);
