/* pGTO — range model & spot builder (multi-game).
 *
 * Two shipped games:
 *   - NLHE-6Max-100 : 6-max cash, 100bb, no ante, opens 2.5bb (SB 3bb)
 *   - MTT-8Max-12.5-40 : 8-max MTT, 40bb, 12.5% ante, opens 2.2bb (SB 3.5bb)
 *
 * DATA PROVENANCE (shown in the UI as a badge on every spot):
 *   - "authored"  : RFI (open) ranges, written tier by tier from study charts.
 *   - "modeled"   : facing-a-raise / facing-a-3bet ranges, derived from the
 *                   authored opens with an equity + playability model.
 * Neither is solver output. See NOTES.md for how to plug real solver data in.
 */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const EQ = global.PGTO_EQ_RANDOM || {};

  const TOTAL_COMBOS = 1326;
  function combos(cls) { return P.comboCount(cls); }
  function round1(x) { return Math.round(x * 10) / 10; }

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
  const TIER_POS = {};
  const TIER_SIZE = {};
  Object.keys(TIER_LISTS).forEach((t) => {
    TIER_SIZE[t] = TIER_LISTS[t].length;
    TIER_LISTS[t].forEach((cls, i) => { TIER_OF[cls] = t; TIER_POS[cls] = i; });
  });
  const T6 = P.HAND_CLASSES.filter((c) => !TIER_OF[c]).sort((a, b) => powerScore(b) - powerScore(a));
  T6.forEach((cls, i) => { TIER_OF[cls] = 'T6'; TIER_POS[cls] = i; });
  TIER_SIZE.T6 = T6.length;

  /* -------------------------------------------------------- range helpers */
  // value: number (constant weight) or [from,to] (linear ramp across the tier)
  function tierWeight(hand, spec) {
    if (!spec) return 0;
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
      out[h] = Math.max(0, Math.min(1, (target - start) / (b * TOTAL_COMBOS)));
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
      if (sum > 1.0000001) for (const a in s) s[a] = s[a] / sum;
      for (const a in s) {
        if (s[a] < 0.005) delete s[a];
        else s[a] = Math.round(s[a] * 1000) / 1000;
      }
      if (!Object.keys(s).length) delete strat[h];
    }
    return strat;
  }

  // hands that 3-bet as bluffs (blockers / playability) — added on top of value 3-bets
  const THREEBET_BLUFFS = {
    'A5s': 0.55, 'A4s': 0.5, 'A3s': 0.4, 'A2s': 0.35,
    'K9s': 0.35, 'K8s': 0.25, 'QTs': 0.3, 'JTs': 0.3, 'T9s': 0.25, '98s': 0.2, '87s': 0.15,
    'ATo': 0.2, 'AJo': 0.3, 'KQo': 0.35,
  };

  /* ===================================================================== */
  /*                            game definitions                            */
  /* ===================================================================== */
  const GAME_DEFS = [
    {
      id: 'NLHE-6Max-100',
      name: 'Cash 6-max',
      short: 'CASH',
      types: ['Cash', '6Max', '100bb'],
      ante: 0,
      effStack: 100,
      seats: [
        { id: 'UTG', stack: 100 },
        { id: 'HJ', stack: 100 },
        { id: 'CO', stack: 100 },
        { id: 'BTN', stack: 100 },
        { id: 'SB', stack: 99.5, blind: 0.5 },
        { id: 'BB', stack: 99, blind: 1 },
      ],
      openSizes: { default: 2.5, SB: 3.0 },
      threeBet: { ip: 3.0, oop: 4.0 },
      fourBet: 2.3,
      // Open ranges, 100bb, no ante, 6-handed. Deeper stacks keep the suited
      // connectors and small pairs in range a bit longer than at 40bb.
      rfi: {
        UTG: { T1: 1, T2: 1, T3: 1, T4: [1, 0.18] },
        HJ: { T1: 1, T2: 1, T3: 1, T4: [1, 0.86] },
        CO: { T1: 1, T2: 1, T3: 1, T4: 1, T5: [0.72, 0.02] },
        BTN: { T1: 1, T2: 1, T3: 1, T4: 1, T5: [1, 0.7], T6: [0.34, 0] },
        SB: { T1: 1, T2: 1, T3: 1, T4: [1, 0.9], T5: [0.95, 0.35], T6: [0.3, 0.02] },
      },
      limp: { T5: [0.85, 0.2], T6: [0.45, 0.05] },
      // defence targets, % of all hands: cont = call+3bet, three = 3bet part
      def: {
        UTG: { ip: { cont: 0.1, three: 0.05 }, sb: { cont: 0.11, three: 0.06 }, bb: { cont: 0.23, three: 0.09 } },
        HJ: { ip: { cont: 0.12, three: 0.055 }, sb: { cont: 0.13, three: 0.07 }, bb: { cont: 0.26, three: 0.1 } },
        CO: { ip: { cont: 0.15, three: 0.065 }, sb: { cont: 0.16, three: 0.08 }, bb: { cont: 0.29, three: 0.11 } },
        BTN: { sb: { cont: 0.22, three: 0.13 }, bb: { cont: 0.38, three: 0.16 } },
        SB: { bb: { cont: 0.4, three: 0.18 } },
      },
      limpRaise: 0.22,
      ev: {
        rfiFold: { UTG: 0.26, HJ: 0.29, CO: 0.33, BTN: 0.42, SB: 0.5 },
        tax: { rfi: 0.11, vsRaise: 0.09, vs3Bet: 0.05, vsLimp: 0.05 },
        posReal: { UTG: 0.95, HJ: 0.97, CO: 1.0, BTN: 1.05, SB: 0.96, BB: 0.99 },
      },
      note: 'No ante, deeper stacks: more suited hands and small pairs, more mixing.',
    },
    {
      id: 'MTT-8Max-12.5-40',
      name: 'MTT 8-max',
      short: 'MTT',
      types: ['MTT', '8Max', '12.5% ante'],
      ante: 0.125,
      effStack: 40,
      seats: [
        { id: 'UTG', stack: 40 },
        { id: 'UTG+1', stack: 40 },
        { id: 'LJ', stack: 40 },
        { id: 'HJ', stack: 40 },
        { id: 'CO', stack: 40 },
        { id: 'BTN', stack: 40 },
        { id: 'SB', stack: 39.5, blind: 0.5 },
        { id: 'BB', stack: 39, blind: 1 },
      ],
      openSizes: { default: 2.2, SB: 3.5 },
      threeBet: { ip: 3.0, oop: 4.0 },
      fourBet: 2.3,
      rfi: {
        UTG: { T1: 1, T2: 1, T3: 1, T4: [1, 0.12] },
        'UTG+1': { T1: 1, T2: 1, T3: 1, T4: [1, 0.3] },
        LJ: { T1: 1, T2: 1, T3: 1, T4: [1, 0.55] },
        HJ: { T1: 1, T2: 1, T3: 1, T4: 1, T5: [0.28, 0] },
        CO: { T1: 1, T2: 1, T3: 1, T4: 1, T5: [0.78, 0.05] },
        BTN: { T1: 1, T2: 1, T3: 1, T4: 1, T5: [1, 0.62], T6: [0.32, 0] },
        SB: { T1: 1, T2: 1, T3: 1, T4: [1, 0.92], T5: [0.95, 0.4], T6: [0.26, 0.02] },
      },
      limp: { T5: [0.7, 0.15], T6: [0.3, 0.04] },
      def: {
        UTG: { ip: { cont: 0.105, three: 0.045 }, sb: { cont: 0.12, three: 0.055 }, bb: { cont: 0.24, three: 0.07 } },
        'UTG+1': { ip: { cont: 0.115, three: 0.048 }, sb: { cont: 0.13, three: 0.06 }, bb: { cont: 0.255, three: 0.075 } },
        LJ: { ip: { cont: 0.13, three: 0.055 }, sb: { cont: 0.145, three: 0.065 }, bb: { cont: 0.27, three: 0.08 } },
        HJ: { ip: { cont: 0.15, three: 0.06 }, sb: { cont: 0.165, three: 0.07 }, bb: { cont: 0.29, three: 0.085 } },
        CO: { ip: { cont: 0.18, three: 0.07 }, sb: { cont: 0.19, three: 0.08 }, bb: { cont: 0.32, three: 0.09 } },
        BTN: { sb: { cont: 0.24, three: 0.115 }, bb: { cont: 0.4, three: 0.12 } },
        SB: { bb: { cont: 0.44, three: 0.13 } },
      },
      limpRaise: 0.16,
      ev: {
        rfiFold: { UTG: 0.18, 'UTG+1': 0.19, LJ: 0.21, HJ: 0.24, CO: 0.28, BTN: 0.36, SB: 0.42 },
        tax: { rfi: 0.12, vsRaise: 0.09, vs3Bet: 0.05, vsLimp: 0.05 },
        posReal: { UTG: 0.94, 'UTG+1': 0.95, LJ: 0.97, HJ: 0.99, CO: 1.02, BTN: 1.06, SB: 0.96, BB: 0.98 },
      },
      note: 'Antes in play and 40bb stacks: wider opens, more shove-adjacent mixes.',
    },
  ];

  /* ===================================================================== */
  /*                              game builder                              */
  /* ===================================================================== */
  function buildGame(def) {
    const POSITIONS = def.seats.map((s) => ({
      id: s.id, stack: s.stack, blind: s.blind || 0, name: s.id,
    }));
    const POS_INDEX = {};
    POSITIONS.forEach((p, i) => { POS_INDEX[p.id] = i; });
    const POS = {};
    POSITIONS.forEach((p) => { POS[p.id] = p; });
    const START_POT = round1(def.ante * POSITIONS.length + 0.5 + 1);

    function openSize(posId) {
      const s = def.openSizes[posId];
      return s != null ? s : def.openSizes.default;
    }
    function threeBetSize(openTo, heroId) {
      const oop = heroId === 'SB' || heroId === 'BB';
      return round1(openTo * (oop ? def.threeBet.oop : def.threeBet.ip));
    }
    function heroClass(posId) {
      if (posId === 'SB') return 'sb';
      if (posId === 'BB') return 'bb';
      return 'ip';
    }

    function buildRfi(posId) {
      const spec = def.rfi[posId];
      if (!spec) return null;
      const strat = {};
      const limpSpec = posId === 'SB' ? def.limp : null;
      for (const h of P.HAND_CLASSES) {
        let r = Math.min(1, Math.max(0, tierWeight(h, spec)));
        // a hand that mostly raises can still limp a little; hands that fold mostly
        // become limps at the limp spec's rate
        let l = limpSpec ? tierWeight(h, limpSpec) * (r >= 0.5 ? 0.2 : 1) : 0;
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

    function buildVsRaise(openerId, heroId) {
      const cls = heroClass(heroId);
      const t = def.def[openerId] && def.def[openerId][cls];
      if (!t) return null;
      const isBlind = cls === 'bb' || cls === 'sb';
      const three = selectByScore(t.three, (h) => powerScore(h) + playability(h) * 0.5, 0.012);
      const cont = selectByScore(t.cont, (h) => powerScore(h) + playability(h), 0.015);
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

    function mkNode(cfg) {
      const heroPos = POS[cfg.hero] || { blind: 0 };
      const node = {
        id: cfg.id,
        game: def.id,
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
      for (const a of node.actions) {
        let w = 0;
        for (const h in node.strat) w += combos(h) * (node.strat[h][a.id] || 0);
        node.mix[a.id] = w / TOTAL_COMBOS;
      }
      return node;
    }

    function historyBefore(upToIdx, acted) {
      const out = [];
      for (let i = 0; i < upToIdx; i++) {
        const p = POSITIONS[i].id;
        const a = acted[p] || { act: 'f' };
        out.push({ pos: p, act: a.act, to: a.to });
      }
      return out;
    }

    const nodes = {};

    // ---- RFI nodes: everyone in front folded
    for (const pos of POSITIONS) {
      if (pos.id === 'BB') continue;
      const strat = buildRfi(pos.id);
      if (!strat) continue;
      const open = openSize(pos.id);
      const actions = [{ id: 'f', label: 'Fold' }];
      if (pos.id === 'SB') {
        actions.push({ id: 'c', label: 'Call', to: 1 });
        actions.push({ id: 'r', label: 'Raise ' + open, to: open });
      } else {
        actions.push({ id: 'r', label: 'Raise ' + open, to: open });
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
      const openTo = openSize(opener.id);
      for (const hero of POSITIONS) {
        if (POS_INDEX[hero.id] <= POS_INDEX[opener.id]) continue;
        const strat = buildVsRaise(opener.id, hero.id);
        if (!strat) continue;
        const acted = { [opener.id]: { act: 'r', to: openTo } };
        for (let i = POS_INDEX[opener.id] + 1; i < POS_INDEX[hero.id]; i++) acted[POSITIONS[i].id] = { act: 'f' };
        const bet3 = threeBetSize(openTo, hero.id);
        nodes['vs:' + opener.id + ':' + hero.id] = mkNode({
          id: 'vs:' + opener.id + ':' + hero.id,
          kind: 'vsRaise',
          hero: hero.id,
          pot: START_POT + openTo,
          toCall: round1(openTo - (hero.blind || 0)),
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
      const openTo = openSize(opener.id);
      const idx = POS_INDEX[opener.id];
      const threebettor = POSITIONS[idx + 1];
      const bet3 = threeBetSize(openTo, threebettor.id);
      const strat = buildVs3Bet(opener.id);
      const bet4 = round1(bet3 * def.fourBet);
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
        history: [{ pos: opener.id, act: 'r', to: openTo }, { pos: threebettor.id, act: 'r', to: bet3 }],
        strat,
        source: 'modeled',
        title: opener.id + ' vs ' + threebettor.id + ' 3-bet',
        villainRange: threebettor.id,
      });
    }

    // ---- BB facing an SB limp
    if (def.limp) {
      const raiseSet = selectByScore(def.limpRaise, (h) => powerScore(h) + playability(h) * 0.6, 0.012);
      const strat = {};
      for (const h of P.HAND_CLASSES) {
        const r = Math.min(1, raiseSet[h] || 0);
        const st = {};
        if (r > 0.004) st.r = r;
        const x = 1 - r;
        if (x > 0.004) st.x = x;
        strat[h] = st;
      }
      const sbOpen = openSize('SB');
      const raiseTo = round1(sbOpen * 1.4);
      nodes['vsl:SB'] = mkNode({
        id: 'vsl:SB',
        kind: 'vsLimp',
        hero: 'BB',
        pot: START_POT + 1,
        toCall: 0,
        actions: [{ id: 'x', label: 'Check' }, { id: 'r', label: 'Raise ' + raiseTo, to: raiseTo }],
        history: [{ pos: 'SB', act: 'c', to: 1 }],
        strat: normalize(strat),
        source: 'modeled',
        title: 'BB vs SB limp',
        villainRange: 'SB',
      });
    }

    return {
      id: def.id,
      name: def.name,
      short: def.short,
      types: def.types,
      note: def.note,
      ante: def.ante,
      effStack: def.effStack,
      positions: POSITIONS,
      posIndex: POS_INDEX,
      pos: POS,
      startPot: START_POT,
      openSize,
      threeBetSize,
      nodes,
      ev: def.ev,
      limpRaise: def.limpRaise,
      buildRfi, buildVsRaise, buildVs3Bet,
    };
  }

  const GAMES = GAME_DEFS.map(buildGame);
  const BY_ID = {};
  GAMES.forEach((g) => { BY_ID[g.id] = g; });

  let active = GAMES[0];
  function setGame(id) {
    const g = BY_ID[id];
    if (!g) return false;
    active = g;
    return true;
  }
  function game(id) { return BY_ID[id] || null; }

  const api = {
    games: GAMES,
    game,
    setGame,
    gameId: () => active.id,
    TIER_LISTS, TIER_OF, powerScore, playability,
    selectByScore, rangePct, combos, TOTAL_COMBOS, round1, normalize,
  };
  ['GAME', 'GAME_ID', 'POSITIONS', 'POS_INDEX', 'POS', 'ANTE', 'START_POT'].forEach((k) => {
    Object.defineProperty(api, k, {
      get() {
        if (k === 'GAME') return active;
        if (k === 'GAME_ID') return active.id;
        if (k === 'POSITIONS') return active.positions;
        if (k === 'POS_INDEX') return active.posIndex;
        if (k === 'POS') return active.pos;
        if (k === 'ANTE') return active.ante;
        if (k === 'START_POT') return active.startPot;
        return null;
      },
    });
  });
  // per-game helper passthroughs for the active game
  api.buildRfi = (posId) => active.buildRfi(posId);
  api.buildVsRaise = (openerId, heroId) => active.buildVsRaise(openerId, heroId);

  global.Charts = api;
})(typeof window !== 'undefined' ? window : globalThis);
