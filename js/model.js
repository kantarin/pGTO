/* pGTO — spot model: overrides, range queries, navigation, EV model, equity orchestration */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const C = global.Charts;
  const E = global.Equity;
  const Store = global.Store;
  const EQ_RANDOM = global.PGTO_EQ_RANDOM || {};

  const ACTION_COLOR = { f: '#3b7ea8', c: '#2f8f52', r: '#d1464b', x: '#5d6f7c' };
  const ACTION_NAME = { f: 'Fold', c: 'Call', r: 'Raise', x: 'Check' };

  /* ------------------------------------------------------------------ nodes */
  function node(id) { return C.GAME.nodes[id]; }
  function nodeIds() { return Object.keys(C.GAME.nodes); }
  function gameId() { return C.GAME.id; }
  function nodeIn(gid, id) {
    const g = C.game(gid) || C.GAME;
    return g.nodes[id] || null;
  }
  // overrides are stored per game, so ids like "RFI:UTG" can coexist
  function key(nodeId) { return C.GAME.id + '|' + nodeId; }

  /* --------------------------------------------------------------- strategy */
  function stratOf(nodeId) {
    const o = Store.override(key(nodeId));
    return o || node(nodeId).strat;
  }
  function sourceOf(nodeId) {
    return Store.hasOverride(key(nodeId)) ? 'user' : node(nodeId).source;
  }
  function mixOf(nodeId, hand) {
    const s = stratOf(nodeId)[hand] || {};
    let sum = 0;
    for (const a in s) sum += s[a];
    if (!(sum > 0)) return { f: 1 };
    const out = {};
    for (const a in s) if (s[a] > 0.0005) out[a] = s[a] / sum;
    return out;
  }
  function rangeMix(nodeId) {
    const n = node(nodeId);
    const s = stratOf(nodeId);
    const mix = {};
    let total = 0;
    for (const a of n.actions) mix[a.id] = 0;
    for (const h of P.HAND_CLASSES) {
      const st = s[h] || {};
      let w = 0;
      for (const a in st) w += st[a];
      total += P.comboCount(h) * Math.min(1, w);
      for (const a of n.actions) mix[a.id] += P.comboCount(h) * (st[a.id] || 0);
    }
    for (const a of n.actions) mix[a.id] = total > 0 ? mix[a.id] / total : 0;
    return { mix, totalPct: total / C.TOTAL_COMBOS };
  }
  function rangeFor(nodeId, actionId) {
    const s = stratOf(nodeId);
    const out = {};
    for (const h of P.HAND_CLASSES) {
      const w = (s[h] || {})[actionId] || 0;
      if (w > 0.001) out[h] = w;
    }
    return out;
  }
  function rangePct(range) {
    let sum = 0;
    for (const h in range) sum += P.comboCount(h) * Math.min(1, range[h]);
    return sum / C.TOTAL_COMBOS;
  }
  function rangeCombos(range) {
    let sum = 0;
    for (const h in range) sum += P.comboCount(h) * Math.min(1, range[h]);
    return Math.round(sum);
  }
  function shrink(range) {
    // normalise to a probability distribution for sampling
    const out = {};
    for (const h in range) if (range[h] > 0) out[h] = range[h];
    return out;
  }

  /* ------------------------------------------------------- villain's range */
  function villainRange(nodeId) {
    const n = node(nodeId);
    if (n.kind === 'rfi') return null;
    if (n.kind === 'vsRaise') return shrink(rangeFor('RFI:' + n.villainRange, 'r'));
    if (n.kind === 'vs3Bet') {
      const threebettor = n.history[n.history.length - 1].pos;
      const opener = n.hero;
      const prev = 'vs:' + opener + ':' + threebettor;
      if (C.GAME.nodes[prev]) return shrink(rangeFor(prev, 'r'));
      return null;
    }
    if (n.kind === 'vsLimp') return shrink(rangeFor('RFI:SB', 'c'));
    return null;
  }

  function villainLabel(nodeId) {
    const n = node(nodeId);
    if (n.kind === 'rfi') return 'random hand';
    if (n.kind === 'vsRaise') return n.villainRange + ' open range';
    if (n.kind === 'vs3Bet') return n.history[n.history.length - 1].pos + ' 3-bet range';
    if (n.kind === 'vsLimp') return 'SB limp range';
    return '—';
  }

  /* ------------------------------------------------------------- navigation */
  function navigate(nodeId, actionId) {
    const n = node(nodeId);
    const heroIdx = C.POS_INDEX[n.hero];
    const nextPos = heroIdx + 1 < C.POSITIONS.length ? C.POSITIONS[heroIdx + 1].id : null;
    const opener = n.villainRange;

    function defenseOf(op, pos) {
      const id = 'vs:' + op + ':' + pos;
      if (C.GAME.nodes[id]) return { nodeId: id };
      return { error: 'No stored decision for ' + pos + ' facing a ' + op + ' open.' };
    }
    function nextRfiSeat() {
      if (!nextPos || nextPos === 'BB') return { error: 'Everyone folded — the blinds take the pot.' };
      return { nodeId: 'RFI:' + nextPos };
    }

    if (actionId === 'x') {
      return { error: 'Preflop action closes here — postflop is out of scope in this build.' };
    }

    // hero folds or calls: the next seat still has to act
    if (actionId === 'f' || actionId === 'c') {
      if (actionId === 'c' && n.hero === 'BB') {
        return { error: 'The big blind closes the action — postflop is out of scope in this build.' };
      }
      if (n.kind === 'rfi') {
        if (actionId === 'c' && n.hero === 'SB') return { nodeId: 'vsl:SB' };
        return nextRfiSeat();
      }
      if (n.kind === 'vsRaise') return defenseOf(opener, nextPos);
      if (n.kind === 'vsLimp') return defenseOf('SB', nextPos);
      if (n.kind === 'vs3Bet') return defenseOf(n.history[n.history.length - 1].pos, nextPos);
      return { error: 'No stored solution for this branch.' };
    }

    // hero raises
    if (actionId === 'r') {
      if (n.kind === 'rfi') return defenseOf(n.hero, nextPos);
      if (n.kind === 'vsRaise') {
        // the 3-bet response is stored for the seat directly behind the opener
        const threebettor = C.POSITIONS[C.POS_INDEX[opener] + 1].id;
        if (n.hero === threebettor) return { nodeId: 'vs3:' + opener };
        return { error: '3-bet responses are stored for the first seat behind the opener only.' };
      }
      if (n.kind === 'vs3Bet') {
        return { error: 'The 4-bet pot is not stored in this build.' };
      }
      if (n.kind === 'vsLimp') return { error: 'Postflop is out of scope in this build.' };
    }
    return { error: 'Unknown action.' };
  }

  /* ----------------------------------------------------------------- equity */
  const eqCache = Object.create(null);

  function invalidate() {
    for (const k in eqCache) delete eqCache[k];
  }

  function equityFor(nodeId, opts) {
    const samples = (opts && opts.samples) || Store.settings().samples || 3000;
    const key = 'eq|' + C.GAME.id + '|' + nodeId + '|' + samples;
    if (eqCache[key]) return eqCache[key];
    const vrange = villainRange(nodeId);
    let promise;
    if (!vrange) {
      const map = {};
      for (const h of P.HAND_CLASSES) map[h] = { eq: EQ_RANDOM[h] || 0.5, samples: 0 };
      promise = Promise.resolve({ map, mode: 'random', samples: 0 });
    } else {
      const total = P.HAND_CLASSES.reduce((m, h) => m + P.comboCount(h) * (vrange[h] || 0), 0);
      if (!(total > 0)) {
        const map = {};
        for (const h of P.HAND_CLASSES) map[h] = { eq: 0.5, samples: 0 };
        promise = Promise.resolve({ map, mode: 'empty', samples: 0 });
      } else {
        const jobs = P.HAND_CLASSES.map((h, i) => ({
          key: h,
          run: (s) => E.handVsRange(h, vrange, s, 0x1234 + i * 7919),
        }));
        promise = E.runAsync(jobs, {
          samples,
          onProgress: opts && opts.onProgress,
        }).then((res) => ({ map: res, mode: 'range', samples }));
      }
    }
    eqCache[key] = promise;
    return promise;
  }

  /* equity against the part of villain's range that continues vs our raise */
  function equityVsCallsFor(nodeId, foldEq, opts) {
    const vrange = villainRange(nodeId);
    if (!vrange) return equityFor(nodeId, opts);
    const sorted = P.HAND_CLASSES.slice().sort((a, b) => C.powerScore(b) - C.powerScore(a));
    const cutoff = (1 - foldEq) * rangePctFull(vrange);
    const sub = {};
    let cum = 0;
    for (const h of sorted) {
      const w = vrange[h] || 0;
      if (!w) continue;
      const combos = P.comboCount(h) * w;
      if (cum >= cutoff * C.TOTAL_COMBOS) break;
      sub[h] = w;
      cum += combos;
    }
    const samples = (opts && opts.samples) || 1500;
    const key = 'eqc|' + C.GAME.id + '|' + nodeId + '|' + foldEq.toFixed(2) + '|' + samples;
    if (eqCache[key]) return eqCache[key];
    const jobs = P.HAND_CLASSES.map((h, i) => ({
      key: h,
      run: (s) => E.handVsRange(h, sub, s, 0x5678 + i * 104729),
    }));
    const promise = E.runAsync(jobs, { samples, onProgress: opts && opts.onProgress })
      .then((res) => ({ map: res, mode: 'range', samples }));
    eqCache[key] = promise;
    return promise;
  }

  function rangePctFull(range) {
    let sum = 0;
    for (const h in range) sum += P.comboCount(h) * (range[h] || 0);
    return sum / C.TOTAL_COMBOS;
  }

  /* --------------------------------------------------------------- EV model */
  /**
   * Deliberately simple, documented model (NOT solver output):
   *
   *   fold  : 0                       (chips already in the pot are sunk)
   *   check : eq * real * pot
   *   call  : eq * real * (pot + toCall) - toCall
   *   raise : f*pot + (1-f-t) * (eq_called * real * potIfCalled - invest) - t*invest
   *
   *   potIfCalled = pot + 2R - (2*heroPaid + toCall)
   *   invest      = R - heroPaid
   *
   * f = how often the field folds to the raise (per spot type, not one global number:
   *     at an open there are up to seven players behind, so f is small),
   * t = how often somebody re-raises and we give up the raise,
   * real = equity realisation, which depends on the hand (suited / connected / pair hands
   *        realise more of their raw equity) and on position.
   */
  // baseline fold equity for single-opponent spots (overridable in settings)
  const EV_DEFAULTS = {
    vsRaise: { fold: 0.55, tax: 0.09 },
    vs3Bet: { fold: 0.62, tax: 0.05 },
    vsLimp: { fold: 0.45, tax: 0.05 },
  };

  function foldEqFor(nodeId, settings) {
    const n = node(nodeId);
    const ev = (C.GAME.ev) || {};
    if (n.kind === 'rfi') {
      const table = ev.rfiFold || {};
      return table[n.hero] != null ? table[n.hero] : 0.25;
    }
    const d = EV_DEFAULTS[n.kind] || EV_DEFAULTS.vsRaise;
    return settings && settings.foldEquity != null ? settings.foldEquity : d.fold;
  }

  function taxFor(nodeId) {
    const n = node(nodeId);
    const ev = (C.GAME.ev) || {};
    const tax = ev.tax || {};
    if (tax[n.kind] != null) return tax[n.kind];
    return (EV_DEFAULTS[n.kind] || EV_DEFAULTS.vsRaise).tax;
  }

  function realizationFor(hand, nodeId, settings) {
    const oop = node(nodeId).hero === 'SB' || node(nodeId).hero === 'BB';
    const base = oop
      ? (settings.realizationOop != null ? settings.realizationOop : 0.86)
      : (settings.realizationIp != null ? settings.realizationIp : 0.95);
    let r = 0.66;
    const pair = hand[0] === hand[1];
    const suited = hand.length === 3 && hand[2] === 's';
    if (pair) r += 0.09;
    if (suited) r += 0.12;
    if (!pair) {
      const gap = Math.abs(P.RANKS.indexOf(hand[0]) - P.RANKS.indexOf(hand[1]));
      if (gap === 1) r += 0.09;
      else if (gap === 2) r += 0.05;
      else if (gap === 3) r += 0.02;
      if (hand[0] === 'A') r += 0.05;
    }
    // position scales the hand's realisation around a 0.95 baseline
    const posReal = (C.GAME.ev && C.GAME.ev.posReal) || {};
    const posScale = posReal[node(nodeId).hero] != null ? posReal[node(nodeId).hero] : 1;
    r = r * (base / 0.95) * posScale;
    return Math.max(0.35, Math.min(1.1, r));
  }

  function evForAction(nodeId, hand, actionId, eq, eqCalled, opts) {
    const n = node(nodeId);
    const P0 = n.pot, B = n.toCall, paid = n.heroPaid || 0;
    const real = realizationFor(hand, nodeId, opts);
    if (actionId === 'f') return 0;
    if (actionId === 'x') return eq * real * P0;
    if (actionId === 'c') return eq * real * (P0 + B) - B;
    if (actionId === 'r') {
      const act = n.actions.filter((a) => a.id === 'r')[0];
      if (!act) return 0;
      const R = act.to;
      const invest = R - paid;
      const potIfCalled = P0 + 2 * R - (2 * paid + B);
      let f = foldEqFor(nodeId, opts);
      const t = taxFor(nodeId);
      if (f + t > 0.95) f = Math.max(0, 0.95 - t);
      return f * P0 + (1 - f - t) * (eqCalled * real * potIfCalled - invest) - t * invest;
    }
    return 0;
  }

  function evTable(nodeId, eqMap, eqCalledMap, opts) {
    const n = node(nodeId);
    const out = {};
    for (const h of P.HAND_CLASSES) {
      const row = {};
      const e = (eqMap[h] || {}).eq || 0;
      const ec = (eqCalledMap[h] || {}).eq || e;
      let best = -Infinity;
      for (const a of n.actions) {
        const v = evForAction(nodeId, h, a.id, e, ec, opts);
        row[a.id] = v;
        if (v > best) best = v;
      }
      row.__best = best;
      out[h] = row;
    }
    return out;
  }

  /* --------------------------------------------------------------- sampling */
  function sampleHand(strat, rng) {
    // pick a hand weighted by combo count * total action weight
    const r = rng || Math.random;
    let total = 0;
    const arr = [];
    for (const h of P.HAND_CLASSES) {
      const s = strat[h] || {};
      let w = 0;
      for (const a in s) w += s[a];
      if (w <= 0) continue;
      const weight = P.comboCount(h) * Math.min(1, w);
      arr.push([h, weight]);
      total += weight;
    }
    if (!arr.length) return 'AA';
    let x = r() * total;
    for (const [h, w] of arr) {
      x -= w;
      if (x <= 0) return h;
    }
    return arr[arr.length - 1][0];
  }

  function sampleAction(mix, rng) {
    const r = rng || Math.random;
    let x = r();
    const keys = Object.keys(mix);
    for (const a of keys) {
      x -= mix[a];
      if (x <= 0) return a;
    }
    return keys[keys.length - 1];
  }

  function sampleCombo(hand, rng) {
    const combos = P.combosOf(hand);
    return combos[Math.floor((rng || Math.random)() * combos.length)];
  }

  /* --------------------------------------------------------------- helpers */
  function actionLabel(nodeId, actionId) {
    const n = node(nodeId);
    const a = n.actions.filter((x) => x.id === actionId)[0];
    return a ? a.label : ACTION_NAME[actionId] || actionId;
  }

  function kindLabel(kind) {
    return {
      rfi: 'Open (RFI)',
      vsRaise: 'Facing an open',
      vs3Bet: 'Facing a 3-bet',
      vsLimp: 'BB vs limp',
    }[kind] || kind;
  }

  function eqOfRange(nodeId) {
    // combined equity of hero's whole range vs villain's range
    const vrange = villainRange(nodeId);
    if (!vrange) return Promise.resolve(null);
    const hr = {};
    for (const h of P.HAND_CLASSES) {
      const s = stratOf(nodeId)[h] || {};
      let w = 0;
      for (const a in s) w += s[a];
      if (w > 0) hr[h] = Math.min(1, w);
    }
    return Promise.resolve(E.rangeVsRange(hr, vrange, 12000, 4711));
  }

  const api = {
    node, nodeIds, nodeIn, key, gameId, ACTION_COLOR, ACTION_NAME,
    stratOf, sourceOf, mixOf, rangeMix, rangeFor, rangePct, rangeCombos,
    villainRange, villainLabel, navigate, invalidate,
    equityFor, equityVsCallsFor, evForAction, evTable, foldEqFor, taxFor, realizationFor, EV_DEFAULTS,
    sampleHand, sampleAction, sampleCombo,
    actionLabel, kindLabel, eqOfRange,
  };
  Object.defineProperty(api, 'GAME', { get: () => C.GAME });
  global.Model = api;
})(typeof window !== 'undefined' ? window : globalThis);
