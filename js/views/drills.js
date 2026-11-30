/* pGTO — Drills: reproduce a range from memory */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const C = global.Charts;
  const M = global.Model;
  const S = global.Store;
  const UI = global.UI;
  const $ = UI.$;

  const state = {
    nodeId: null,
    action: 'r',
    marked: {},
    checked: false,
    marks: {},
  };

  function pickNode() {
    const ids = M.nodeIds();
    state.nodeId = ids[Math.floor(Math.random() * ids.length)];
  }

  function primaryAction(nodeId) {
    const rm = M.rangeMix(nodeId);
    const node = M.node(nodeId);
    if ((rm.mix.r || 0) >= 0.05) return 'r';
    const best = node.actions
      .filter((a) => a.id !== 'f')
      .sort((a, b) => (rm.mix[b.id] || 0) - (rm.mix[a.id] || 0))[0];
    return best ? best.id : 'f';
  }

  function newDrill(keepNode) {
    if (!keepNode) pickNode();
    if (!M.node(state.nodeId)) pickNode();
    state.action = primaryAction(state.nodeId);
    state.marked = {};
    state.checked = false;
    state.marks = {};
    render();
  }

  function render() {
    const node = M.node(state.nodeId);
    const label = M.actionLabel(state.nodeId, state.action);
    const verb = M.ACTION_NAME[state.action] || label;
    const size = label.replace(verb, '').trim();
    const rm = M.rangeMix(state.nodeId);

    $('#drill-prompt').innerHTML = state.checked
      ? '<b>Result</b> — green: you got it, red: missed, amber: extra.'
      : 'Paint the <b>' + UI.esc(verb) + '</b> range for <b>' + UI.esc(node.title) + '</b>' +
        (size ? ' <span class="muted">(' + UI.esc(verb.toLowerCase()) + ' to ' + UI.esc(size) + 'bb)</span>' : '') +
        '. Click every hand that ' + UI.esc(verb.toLowerCase()) + 's at least half the time.' +
        ' <span class="muted">(chart: ' + UI.pct(rm.mix[state.action] || 0) + ')</span>';

    UI.renderMatrix($('#drill-matrix'), {
      nodeId: state.nodeId,
      mode: 'blank',
      selected: null,
      marked: state.marked,
      marks: state.checked ? state.marks : null,
      onClick: (hand) => {
        if (state.checked) return;
        if (state.marked[hand]) delete state.marked[hand];
        else state.marked[hand] = true;
        renderMatrixOnly();
        updateFoot();
      },
    });
    updateFoot();
    $('#drill-check').textContent = state.checked ? 'Next spot →' : 'Check';
    $('#drill-check').onclick = () => {
      if (state.checked) { S.save(); newDrill(false); return; }
      check();
    };
  }

  function renderMatrixOnly() {
    const node = M.node(state.nodeId);
    void node;
    UI.renderMatrix($('#drill-matrix'), {
      nodeId: state.nodeId,
      mode: 'blank',
      marked: state.marked,
      marks: state.checked ? state.marks : null,
      onClick: (hand) => {
        if (state.checked) return;
        if (state.marked[hand]) delete state.marked[hand];
        else state.marked[hand] = true;
        renderMatrixOnly();
        updateFoot();
      },
    });
  }

  function updateFoot() {
    if (state.checked) return;
    const n = Object.keys(state.marked).length;
    let combos = 0;
    for (const h in state.marked) combos += P.comboCount(h);
    $('#drill-foot').textContent = n ? n + ' hands marked · ' + combos + ' combos' : 'Nothing marked yet.';
  }

  function check() {
    const strat = M.stratOf(state.nodeId);
    const truth = {};
    for (const h of P.HAND_CLASSES) {
      const w = (strat[h] || {})[state.action] || 0;
      if (w >= 0.5) truth[h] = true;
    }
    let tp = 0, tpc = 0, fc = 0, tc = 0;
    state.marks = {};
    for (const h of P.HAND_CLASSES) {
      const t = !!truth[h], m = !!state.marked[h];
      const c = P.comboCount(h);
      if (t) tc += c;
      if (m) fc += c;
      if (t && m) { tp += c; tpc += c; state.marks[h] = 'ok'; }
      else if (t && !m) state.marks[h] = 'miss';
      else if (!t && m) state.marks[h] = 'extra';
    }
    const precision = fc ? tp / fc : 0;
    const recall = tc ? tp / tc : 1;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    state.checked = true;
    render();

    $('#drill-foot').innerHTML = '<b style="color:' + (f1 > 0.85 ? '#3ddc84' : f1 > 0.6 ? '#e0a43c' : '#ff8c8f') + '">' +
      'F1 ' + Math.round(f1 * 100) + '%</b> · precision ' + Math.round(precision * 100) + '% · recall ' +
      Math.round(recall * 100) + '% · chart range ' + UI.pct(tc / C.TOTAL_COMBOS) + ' (' + tc + ' combos), you painted ' + fc;

    S.logDrill({
      game: M.gameId(), title: M.node(state.nodeId).title,
      nodeId: state.nodeId, action: state.action, f1, precision, recall, combos: tc,
    });
  }

  function mount() {
    $('#drill-clear').onclick = () => {
      if (state.checked) { newDrill(false); return; }
      state.marked = {};
      renderMatrixOnly();
      updateFoot();
    };
    newDrill(false);
  }

  let drillGame = null;
  function onShow() {
    const gid = M.gameId();
    if (drillGame !== gid) {
      drillGame = gid;
      state.nodeId = null;
      newDrill(false);
    } else {
      newDrill(true);
    }
  }

  global.ViewDrills = { mount, newDrill, onShow };
})(typeof window !== 'undefined' ? window : globalThis);
