/* pGTO — local persistence (100% on-device).
 * Everything lives in localStorage under one key; falls back to memory if storage is blocked.
 */
(function (global) {
  'use strict';
  const KEY = 'pgto.state.v1';

  const defaults = {
    version: 1,
    settings: {
      samples: 3000,
      foldEquity: 0.55,
      realizationIp: 0.95,
      realizationOop: 0.86,
      showStacks: true,
      gameId: 'NLHE-6Max-100',
      lastNode: null,
      lastNodeByGame: {},
    },
    overrides: {},   // nodeId -> {hand: {actionId: weight}}
    log: [],         // trainer attempts
    drills: [],      // drill results
    play: [],        // play & explain hands
    solves: {},      // boardKey -> normalised solver strategy (imported JSON)
  };

  let state = null;
  let canPersist = true;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function load() {
    try {
      const raw = global.localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        state = Object.assign(clone(defaults), parsed);
        state.settings = Object.assign(clone(defaults.settings), parsed.settings || {});
        state.overrides = parsed.overrides || {};
        // v1 stored overrides without a game prefix — those belong to the MTT game
        const fixed = {};
        Object.keys(state.overrides).forEach((k) => {
          fixed[k.indexOf('|') >= 0 ? k : 'MTT-8Max-12.5-40|' + k] = state.overrides[k];
        });
        state.overrides = fixed;
        state.log = parsed.log || [];
        state.drills = parsed.drills || [];
        state.play = parsed.play || [];
        state.solves = parsed.solves || {};
      } else {
        state = clone(defaults);
      }
    } catch (e) {
      state = clone(defaults);
      canPersist = false;
    }
  }

  let saveTimer = null;
  function save(now) {
    if (!canPersist) return;
    clearTimeout(saveTimer);
    const doSave = function () {
      try {
        global.localStorage.setItem(KEY, JSON.stringify(state));
      } catch (e) {
        canPersist = false;
      }
    };
    if (now) doSave(); else saveTimer = setTimeout(doSave, 120);
  }

  /* ------------------------------------------------------------ overrides */
  function override(nodeId) { return state.overrides[nodeId] || null; }
  function setOverride(nodeId, strat) {
    state.overrides[nodeId] = strat;
    save();
  }
  function clearOverride(nodeId) {
    delete state.overrides[nodeId];
    save();
  }
  function hasOverride(nodeId) { return !!state.overrides[nodeId]; }

  /* -------------------------------------------------------------- settings */
  function settings() { return state.settings; }
  function setSetting(k, v) { state.settings[k] = v; save(); }

  /* ---------------------------------------------------------------- solves */
  // Imported solver output: one entry per board ("game|board"). These are kept in
  // the same localStorage blob, so they survive a reload and stay offline.
  const MAX_SOLVES = 24;
  function solve(key) { return state.solves[key] || null; }
  function setSolve(key, solveObj) {
    const keys = Object.keys(state.solves).sort((a, b) => (state.solves[a].ts || 0) - (state.solves[b].ts || 0));
    while (keys.length >= MAX_SOLVES) delete state.solves[keys.shift()];
    state.solves[key] = Object.assign({ ts: Date.now() }, solveObj);
    save(true);
  }
  function clearSolve(key) {
    delete state.solves[key];
    save(true);
  }
  function solves() {
    return Object.keys(state.solves).map((k) => Object.assign({ key: k }, state.solves[k]))
      .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }

  /* ------------------------------------------------------------------ logs */
  function logAttempt(entry) {
    entry.ts = Date.now();
    state.log.push(entry);
    if (state.log.length > 4000) state.log = state.log.slice(-3000);
    save();
  }
  function logDrill(entry) {
    entry.ts = Date.now();
    state.drills.push(entry);
    if (state.drills.length > 500) state.drills = state.drills.slice(-400);
    save();
  }
  function logPlay(entry) {
    entry.ts = Date.now();
    state.play.push(entry);
    if (state.play.length > 500) state.play = state.play.slice(-400);
    save();
  }

  function stats() {
    const log = state.log;
    const total = log.length;
    const correct = log.filter((e) => e.ok).length;
    const bySpot = {};
    let streak = 0;
    for (let i = log.length - 1; i >= 0; i--) {
      if (log[i].ok) streak++; else break;
    }
    for (const e of log) {
      const k = e.nodeId;
      if (!bySpot[k]) bySpot[k] = { n: 0, ok: 0 };
      bySpot[k].n++;
      if (e.ok) bySpot[k].ok++;
    }
    return {
      total, correct, accuracy: total ? correct / total : null, streak, bySpot,
      hands: log.reduce((m, e) => { m[e.hand] = (m[e.hand] || 0) + 1; return m; }, {}),
    };
  }

  /* ---------------------------------------------------------------- export */
  function exportAll() { return JSON.stringify(state, null, 2); }
  function importAll(text) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') throw new Error('not a pGTO backup');
    state = Object.assign(clone(defaults), parsed);
    state.settings = Object.assign(clone(defaults.settings), parsed.settings || {});
    save(true);
  }
  function resetAll() {
    state = clone(defaults);
    save(true);
  }
  function clearLogs() {
    state.log = []; state.drills = []; state.play = [];
    save(true);
  }

  load();

  global.Store = {
    state: () => state,
    canPersist: () => canPersist,
    override, setOverride, clearOverride, hasOverride,
    settings, setSetting,
    solve, setSolve, clearSolve, solves,
    logAttempt, logDrill, logPlay, stats,
    exportAll, importAll, resetAll, clearLogs, save,
  };
})(typeof window !== 'undefined' ? window : globalThis);
