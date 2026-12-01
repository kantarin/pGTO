/* pGTO — solver import: read a solved strategy (TexasSolver / GTO export) and
 * normalise it into the shape the app can draw.
 *
 * Two accepted inputs:
 *
 * 1. TexasSolver / TexasHoldemSolverJava output (`output_result.json`):
 *      { "player": 0, "actions": ["CHECK", "BET 5.0"],
 *        "strategy": { "AsKs": [0.4, 0.6], ... }, "childrens": { … } }
 *    Hands may be combos ("AsKs", "qd7c") or classes ("AKs", "77").
 *
 * 2. pGTO solve document (easy to hand-write or generate):
 *      { "format": "pgto-solve/1", "board": "Ks7d2c", "spot": "BTN|BB",
 *        "pot": 6.5, "solver": "TexasSolver",
 *        "actions": [{ "label": "Check" }, { "label": "Bet 5", "size": 5 }],
 *        "strategy": { "AKs": { "x": 0.4, "r": 0.6 } } }
 */
(function (global) {
  'use strict';

  const P = global.PokerCore;

  const PAIR_RE = /^[2-9TJQKA]{2}$/i;
  const CLASS_RE = /^[2-9TJQKA]{2}[SO]$/i;
  const COMBO_RE = /^([2-9TJQKA][shdc]){2}$/i;

  function keyToClass(key) {
    const s = String(key || '').trim();
    if (PAIR_RE.test(s)) {
      const up = s.toUpperCase();
      return up[0] === up[1] ? up : null;
    }
    if (CLASS_RE.test(s)) {
      const up = s[0].toUpperCase() + s[1].toUpperCase() + s[2].toLowerCase();
      return P.HAND_INDEX[up] != null ? up : null;
    }
    if (COMBO_RE.test(s)) {
      try {
        const c1 = P.cardFromStr(s.slice(0, 2));
        const c2 = P.cardFromStr(s.slice(2, 4));
        if (c1 === c2) return null;
        return P.classOfCards(c1, c2);
      } catch (e) { return null; }
    }
    return null;
  }

  function isClassKey(k) { return !!keyToClass(k) && !COMBO_RE.test(String(k)); }

  function actionInfo(label, pot) {
    const raw = String(label == null ? '' : label).trim();
    const u = raw.toUpperCase();
    if (/FOLD/.test(u)) return { id: 'f', name: 'Fold', size: null };
    if (/CHECK/.test(u)) return { id: 'x', name: 'Check', size: null };
    if (/CALL/.test(u)) return { id: 'c', name: 'Call', size: null };
    if (/ALL[\s-]?IN/.test(u)) return { id: 'r', name: 'All-in', size: null };
    const m = u.match(/(-?\d+(?:\.\d+)?)/);
    const size = m ? Math.abs(parseFloat(m[1])) : null;
    if (/RAISE/.test(u)) return { id: 'r', name: 'Raise', size };
    if (/BET/.test(u)) return { id: 'r', name: 'Bet', size };
    if (size != null) return { id: 'r', name: 'Bet', size };
    return { id: 'r', name: raw || 'Bet', size };
  }

  function normalizeBoard(v) {
    if (!v) return null;
    if (Array.isArray(v)) return v.map((c) => String(c)).join('');
    const s = String(v).replace(/[^0-9a-zA-Z]/g, '');
    return s || null;
  }

  // find the node to display: the document itself, or its result/root child
  function pickNode(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.strategy) return raw;
    const keys = ['result', 'root', 'node', 'data'];
    for (const k of keys) if (raw[k] && raw[k].strategy) return raw[k];
    return null;
  }

  function normalize(raw) {
    const node = pickNode(raw);
    if (!node) throw new Error('no "strategy" object found — paste the solver\'s output_result.json');
    if (!node.strategy || typeof node.strategy !== 'object') throw new Error('"strategy" must be an object of hand → weights');

    const doc = raw && raw.format ? raw : null;
    const pot = (doc && doc.pot) || (node.pot != null ? node.pot : null);

    // actions
    let actions = [];
    const rawActions = (doc && doc.actions) || node.actions || [];
    if (Array.isArray(rawActions)) {
      actions = rawActions.map((a) => {
        if (a && typeof a === 'object') {
          const info = actionInfo(a.label || a.name || a.action || '', pot);
          return {
            key: String(a.key || a.label || a.name || info.name),
            id: a.id || info.id,
            name: a.name || info.name,
            size: a.size != null ? a.size : info.size,
            freq: a.freq != null ? a.freq : null,
          };
        }
        const info = actionInfo(a, pot);
        return { key: String(a), id: info.id, name: info.name, size: info.size, freq: null };
      });
    } else if (rawActions && typeof rawActions === 'object') {
      actions = Object.keys(rawActions).map((k) => {
        const info = actionInfo(k, pot);
        return { key: k, id: info.id, name: info.name, size: info.size, freq: rawActions[k] };
      });
    }
    if (!actions.length) throw new Error('no "actions" list — the file may be a partial dump');

    // strategy → 169 classes
    const out = {};
    let combos = 0;
    for (const hand in node.strategy) {
      const cls = keyToClass(hand);
      if (!cls) continue;
      const val = node.strategy[hand];
      let weights = null;
      if (Array.isArray(val)) weights = val.slice();
      else if (val && typeof val === 'object') {
        weights = actions.map((a) => {
          for (const k of [a.key, a.id, a.name]) if (k != null && val[k] != null) return val[k];
          return 0;
        });
      }
      if (!weights) continue;

      const comboFactor = COMBO_RE.test(String(hand)) ? 1 : P.comboCount(cls);
      combos += comboFactor;
      if (!out[cls]) out[cls] = { total: 0, sum: actions.map(() => 0) };
      const bucket = out[cls];
      bucket.total += comboFactor;
      for (let i = 0; i < actions.length; i++) bucket.sum[i] += (weights[i] || 0) * comboFactor;
    }
    if (!Object.keys(out).length) throw new Error('no recognisable hands in "strategy" (expected "AKs", "AsKs", "77" …)');

    const strategy = {};
    const perAction = actions.map(() => 0);
    let totalWeight = 0;
    for (const cls in out) {
      const b = out[cls];
      const mix = {};
      let total = 0;
      for (let i = 0; i < actions.length; i++) {
        const w = b.sum[i] / (b.total || 1);
        // several actions can share an id (Bet 25% / Bet 100%) — merge for the grid
        const id = actions[i].id;
        mix[id] = (mix[id] || 0) + w;
        perAction[i] += w * b.total;
        total += w;
      }
      totalWeight += b.total;
      // normalise tiny rounding drift
      if (total > 0 && Math.abs(total - 1) > 0.001) {
        for (const id in mix) mix[id] = mix[id] / total;
      }
      strategy[cls] = mix;
    }

    return {
      source: (doc && doc.solver) || (node.player != null ? 'TexasSolver' : 'solver'),
      format: (doc && doc.format) || 'texassolver',
      board: normalizeBoard((doc && doc.board) || node.board),
      spot: (doc && doc.spot) || null,
      pot: pot,
      player: node.player != null ? node.player : null,
      actions,
      actionFreq: perAction.map((v) => (totalWeight ? v / totalWeight : 0)),
      strategy,
      combos,
    };
  }

  // weighted frequency of each action over the whole range
  function rangeFrequencies(solve) {
    const totals = {};
    const counts = {};
    let weight = 0;
    for (const cls in solve.strategy) {
      const n = P.comboCount(cls);
      weight += n;
      const mix = solve.strategy[cls];
      for (const id in mix) totals[id] = (totals[id] || 0) + mix[id] * n;
    }
    for (const id in totals) counts[id] = weight ? totals[id] / weight : 0;
    return counts;
  }

  // per-action (including each bet size) frequency, for the Peak-style list
  function actionFrequencies(solve) {
    return solve.actions.map((a, i) => ({
      key: a.key,
      id: a.id,
      name: a.name,
      size: a.size,
      freq: solve.actionFreq ? solve.actionFreq[i] : 0,
    }));
  }

  function parse(text) {
    let raw;
    try { raw = JSON.parse(String(text)); } catch (e) { throw new Error('not valid JSON: ' + e.message); }
    return normalize(raw);
  }

  global.Solver = {
    parse, normalize, keyToClass, isClassKey, actionInfo, rangeFrequencies, actionFrequencies,
  };
})(typeof window !== 'undefined' ? window : globalThis);
