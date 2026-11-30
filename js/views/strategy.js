/* pGTO — Strategy screen */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const C = global.Charts;
  const M = global.Model;
  const S = global.Store;
  const UI = global.UI;
  const $ = UI.$;

  const state = {
    nodeId: 'RFI:UTG',
    hand: 'AKs',
    mode: 'strategy',
    editing: false,
    paint: 'r',
    eq: null,
    eqCalled: null,
    evRows: null,
    loadToken: 0,
    agg: null,
  };

  function posIdx(pos) { return C.POS_INDEX[pos]; }

  /* ------------------------------------------------------------------ seats */
  function seatStatus(node) {
    const hist = {};
    (node.history || []).forEach((h) => { hist[h.pos] = h; });
    const hi = posIdx(node.hero);
    return C.POSITIONS.map((p) => {
      if (hist[p.id]) return { act: hist[p.id].act, to: hist[p.id].to };
      if (p.id === node.hero) return { act: 'hero' };
      if (posIdx(p.id) < hi) return { act: 'f' };
      return { act: 'wait' };
    });
  }

  function seatNodeId(node, posId) {
    if (posId === node.hero) return node.id;
    const idx = posIdx(posId);
    if (node.kind === 'rfi' && idx < posIdx(node.hero)) return 'RFI:' + posId;
    if (node.kind === 'vsRaise') {
      const opener = node.villainRange;
      if (posId === opener) return 'RFI:' + opener;
      if (idx > posIdx(opener) && idx < posIdx(node.hero)) {
        const id = 'vs:' + opener + ':' + posId;
        return M.GAME.nodes[id] ? id : null;
      }
    }
    if (node.kind === 'vs3Bet') {
      const tb = node.history[node.history.length - 1].pos;
      if (posId === tb) {
        const id = 'vs:' + node.hero + ':' + posId;
        return M.GAME.nodes[id] ? id : null;
      }
    }
    if (node.kind === 'vsLimp' && posId === 'SB') return 'RFI:SB';
    return null;
  }

  function renderSeats(node) {
    const seatsEl = $('#seats');
    seatsEl.style.setProperty('--seats', String(C.POSITIONS.length));
    const st = seatStatus(node);
    const stacks = S.settings().showStacks !== false;
    let html = '';
    C.POSITIONS.forEach((p, i) => {
      const s = st[i];
      const tid = seatNodeId(node, p.id);
      const cls = ['seat'];
      if (p.id === node.hero) cls.push('hero');
      if (s.act === 'f') cls.push('folded');
      if (tid) cls.push('clickable');
      if (p.id === 'SB' || p.id === 'BB') cls.push(p.id.toLowerCase());
      let act = '';
      if (node.hero === p.id) act = '<span class="act act-hero">To act</span><span class="sub2">' + esc(node.pot.toFixed(1)) + 'bb pot · ' + (node.toCall ? esc(node.toCall.toFixed(1)) + ' to call' : 'unopened') + '</span>';
      else if (s.act === 'r') act = '<span class="act act-r">Raise</span><span class="sub2">to ' + fmt(s.to) + 'bb</span>';
      else if (s.act === 'c') act = '<span class="act act-c">Call</span><span class="sub2">' + fmt(node.pot) + 'bb pot</span>';
      else if (s.act === 'x') act = '<span class="act act-x">Check</span>';
      else if (s.act === 'f') act = '<span class="act act-f">Fold</span>';
      else act = '<span class="act act-wait">·</span>';
      const top = stacks ? p.stack + 'bb' : '';
      html += '<div class="' + cls.join(' ') + '" data-pos="' + p.id + '"' + (tid ? ' data-node="' + tid + '"' : '') + '>' +
        '<span class="pos">' + p.id + '</span><span class="stack">' + top + '</span>' +
        '<div class="status">' + act + '</div></div>';
    });
    $('#seats').innerHTML = html;
  }

  function esc(s) { return UI.esc(s); }
  function fmt(x) { return (x == null ? '—' : (Math.round(x * 10) / 10).toFixed(x % 1 === 0 ? 1 : 1)); }

  /* --------------------------------------------------------------- spot bar */
  function renderSpotBar(node) {
    const rm = M.rangeMix(node.id);
    $('#pot-label').textContent = 'Pot ' + node.pot.toFixed(2) + 'bb' + (node.toCall > 0 ? ' · ' + node.toCall.toFixed(1) + ' to call' : '');

    // position chips: where we are in the line
    let chips = '';
    C.POSITIONS.forEach((p) => {
      const isHero = p.id === node.hero;
      const acted = (node.history || []).some((h) => h.pos === p.id);
      chips += '<span class="pos-chip' + (isHero ? ' on' : (acted ? ' done' : '')) + '">' + p.id + '</span>';
    });
    $('#pos-chips').innerHTML = chips;

    // mix bar (largest first)
    const segs = node.actions
      .map((a) => ({ a, v: rm.mix[a.id] || 0 }))
      .sort((x, y) => y.v - x.v);
    let bar = '';
    for (const s of segs) {
      const c = M.ACTION_COLOR[s.a.id];
      bar += '<div class="mix-seg' + (s.v <= 0.0005 ? ' empty' : '') + '" data-a="' + s.a.id + '"' +
        ' style="flex:' + Math.max(s.v, 0.0001) + ' 1 0;background:' + c + '" title="' + esc(s.a.label) + ' — click to walk the tree">' +
        '<span class="lbl">' + esc(s.a.label) + '</span><span class="pct">' + UI.pct(s.v) + '</span></div>';
    }
    const mb = $('#mix-bar');
    mb.innerHTML = bar;
    mb.querySelectorAll('.mix-seg').forEach((el) => {
      el.onclick = () => playAction(el.getAttribute('data-a'));
    });

    // action buttons
    let acts = '';
    node.actions.forEach((a) => {
      acts += '<button class="act-btn" data-a="' + a.id + '">' + esc(a.label) + '</button>';
    });
    const ar = $('#action-row');
    ar.innerHTML = acts;
    ar.querySelectorAll('.act-btn').forEach((el) => {
      el.onclick = () => playAction(el.getAttribute('data-a'));
    });
  }

  function playAction(a) {
    if (state.editing) { UI.toast('Finish editing first (Done).'); return; }
    const node = M.node(state.nodeId);
    const res = M.navigate(node.id, a);
    if (res.error) { UI.toast(res.error); return; }
    open(res.nodeId);
  }

  /* ----------------------------------------------------------------- detail */
  function renderDetail(node) {
    const hand = state.hand;
    const mix = M.mixOf(node.id, hand);
    const combos = P.combosOf(hand);
    $('#detail-hand-name').textContent = hand + ' · ' + combos.length + ' combos';

    let html = '';
    for (const c of combos) {
      let rows = '';
      for (const a of node.actions) {
        const w = mix[a.id] || 0;
        if (w < 0.0005) continue;
        rows += '<div class="row"><span>' + esc(a.label) + '</span><b>' + Math.round(w * 100) + '%</b></div>';
      }
      html += '<div class="combo"><div class="cards">' + UI.comboLabel(c[0], c[1]) + '</div><div class="mix">' + rows + '</div></div>';
    }
    $('#combo-grid').innerHTML = html;

    const eq = state.eq && state.eq[hand];
    const eqc = state.eqCalled && state.eqCalled[hand];
    let foot = '';
    if (eq) {
      foot += 'Equity <b class="mono">' + UI.pct(eq.eq) + '</b> vs ' + esc(M.villainLabel(node.id));
      if (eqc && Math.abs(eqc.eq - eq.eq) > 0.005) foot += ' · <b class="mono">' + UI.pct(eqc.eq) + '</b> when called';
      foot += '.<br>';
    }
    foot += 'Combos share the hand-level strategy in this build — suit-specific mixes need solver output (see NOTES.md).';
    $('#detail-foot').innerHTML = foot;

  }

  /* ------------------------------------------------------------------- rail */
  function renderRail(node) {
    $('#rail-spot').innerHTML = '<b>' + esc(node.title || node.id) + '</b><br><span class="muted">' +
      esc(M.kindLabel(node.kind)) + ' · pot ' + node.pot.toFixed(1) + 'bb</span>';
    const src = M.sourceOf(node.id);
    const label = src === 'authored' ? 'Authored chart' : (src === 'user' ? 'Your edit' : 'Modeled');
    const cls = src === 'authored' ? 'authored' : (src === 'user' ? 'user' : 'modeled');
    $('#rail-src').innerHTML = '<span class="badge ' + cls + '">' + label + '</span>';

    const rm = M.rangeMix(node.id);
    let rows = '';
    for (const a of node.actions) {
      const v = rm.mix[a.id] || 0;
      rows += '<div class="rail-row"><span class="dot" style="background:' + M.ACTION_COLOR[a.id] + '"></span>' +
        esc(a.label) + '<span class="v">' + UI.pct(v) + '</span></div>';
    }
    const inRange = Math.round((1 - (rm.mix.f || 0)) * C.TOTAL_COMBOS);
    rows += '<div class="rail-row" style="margin-top:4px;color:#6c7885"><span class="dot" style="background:transparent"></span>combos played' +
      '<span class="v">' + inRange + '</span></div>';
    $('#rail-rows').innerHTML = rows;

    let legend = '';
    for (const a of node.actions) {
      legend += '<div class="legend-item"><span class="sw" style="background:' + M.ACTION_COLOR[a.id] + '"></span>' + esc(a.label) + '</div>';
    }
    legend += '<div class="legend-item" style="margin-top:4px"><span class="sw" style="background:' + M.ACTION_COLOR.f + '"></span>fold = blue in the grid</div>';
    $('#legend').innerHTML = legend;

    $('#btn-edit-range').textContent = state.editing ? '✓ Done editing' : '✎ Edit this range';
    $('#btn-edit-range').classList.toggle('primary-btn', state.editing);
    $('#btn-reset-range').hidden = !S.hasOverride(M.key(node.id));
  }

  /* ----------------------------------------------------------------- matrix */
  function renderMatrixView() {
    const node = M.node(state.nodeId);
    const mode = state.mode;
    const wrap = $('#matrix');
    const agg = $('#aggregate');
    const inNumeric = mode === 'ev' || mode === 'strategyev' || mode === 'equity';

    if (mode === 'aggregate') {
      wrap.hidden = true;
      agg.hidden = false;
      renderAggregate(node);
      $('#matrix-progress').hidden = true;
      return;
    }
    wrap.hidden = false;
    agg.hidden = true;

    let eqMap = null;
    if (mode === 'equity' && state.eq) eqMap = state.eq;
    let evMin = null, evMax = null;
    if (state.evRows) {
      evMin = Infinity; evMax = -Infinity;
      for (const h of P.HAND_CLASSES) {
        const r = state.evRows[h];
        if (!r) continue;
        let mixEv = 0;
        for (const a in r) {
          if (a === '__best') continue;
          mixEv += r[a] * ((M.mixOf(node.id, h) || {})[a] || 0);
        }
        if (mixEv < evMin) evMin = mixEv;
        if (mixEv > evMax) evMax = mixEv;
      }
    }
    UI.renderMatrix(wrap, {
      nodeId: node.id,
      mode,
      selected: state.hand,
      eqMap,
      evRows: state.evRows,
      evMin, evMax,
      editable: state.editing,
      onClick: onCellClick,
      onHover: onCellHover,
      onLeave: () => UI.hideTooltip(),
    });
    $('#matrix-progress').hidden = true;
  }

  function onCellClick(hand, ev) {
    if (state.editing) {
      const node = M.node(state.nodeId);
      const strat = JSON.parse(JSON.stringify(M.stratOf(node.id)));
      const w = ev.shiftKey ? 0.5 : 1;
      const s = {};
      s[state.paint] = w;
      const rest = 1 - w;
      if (rest > 0.0005) {
        // give the remainder to the action that already dominates this hand, else fold
        const cur = strat[hand] || {};
        let other = null, best = -1;
        for (const a in cur) {
          if (a === state.paint) continue;
          if (cur[a] > best) { best = cur[a]; other = a; }
        }
        if (!other) other = node.actions.filter((a) => a.id !== state.paint).map((a) => a.id).slice(-1)[0];
        s[other] = rest;
      }
      strat[hand] = s;
      S.setOverride(M.key(node.id), strat);
      M.invalidate();
      state.eq = null; state.eqCalled = null; state.evRows = null;
      state.hand = hand;
      refresh();
      return;
    }
    state.hand = hand;
    refresh();
  }

  function onCellHover(hand, cell, ev) {
    const node = M.node(state.nodeId);
    const mix = M.mixOf(node.id, hand);
    let html = '<div class="t">' + hand + ' · ' + P.comboCount(hand) + ' combos</div>';
    const sorted = Object.entries(mix).sort((a, b) => b[1] - a[1]);
    for (const [a, w] of sorted) {
      html += '<div class="r"><span>' + esc(M.actionLabel(node.id, a)) + '</span><b>' + Math.round(w * 100) + '%</b></div>';
    }
    if (state.eq && state.eq[hand]) {
      html += '<div class="r" style="margin-top:4px"><span>equity</span><b>' + UI.pct(state.eq[hand].eq) + '</b></div>';
    }
    if (state.evRows && state.evRows[hand]) {
      html += '<div class="r"><span>best EV</span><b>' + UI.bb(state.evRows[hand].__best) + '</b></div>';
    }
    UI.tooltip(html, ev.clientX, ev.clientY);
  }

  /* -------------------------------------------------------------- aggregate */
  function renderAggregate(node) {
    const el = $('#aggregate');
    const rm = M.rangeMix(node.id);
    const vrange = M.villainRange(node.id);
    let bars = '';
    for (const a of node.actions) {
      const w = rm.mix[a.id] || 0;
      bars += '<i style="width:' + (w * 100).toFixed(2) + '%;background:' + M.ACTION_COLOR[a.id] + '"></i>';
    }
    let rows = '';
    for (const a of node.actions) {
      const w = rm.mix[a.id] || 0;
      const combos = Math.round(w * C.TOTAL_COMBOS);
      rows += '<tr><td class="name">' + esc(a.label) + '</td><td>' + UI.pct(w) + '</td><td>' + combos + '</td></tr>';
    }

    // open frequency table for the game
    let openRows = '';
    for (const pos of C.POSITIONS) {
      const nid = 'RFI:' + pos.id;
      if (!M.GAME.nodes[nid]) continue;
      const r = M.rangeMix(nid);
      const isLimpSpot = r.mix.c != null && nid === 'RFI:SB' && r.mix.c > 0;
      openRows += '<tr><td class="name">' + pos.id + '</td><td>' + UI.pct(r.mix.r || 0) + '</td><td>' +
        (isLimpSpot ? UI.pct(r.mix.c || 0) : '—') + '</td></tr>';
    }

    el.innerHTML =
      '<div class="agg-grid">' +
      '<div class="panel"><div class="panel-title">Range composition</div>' +
      '<div class="stackbar">' + bars + '</div>' +
      '<table class="tbl"><tr><th>Action</th><th>Freq</th><th>Combos</th></tr>' + rows + '</table>' +
      '<div style="margin-top:10px;font-size:11.5px;color:#6c7885">' +
      'Villain: ' + esc(M.villainLabel(node.id)) + ' · pot ' + node.pot.toFixed(2) + 'bb' +
      (node.toCall ? ' · ' + node.toCall.toFixed(1) + 'bb to call' : '') + '</div></div>' +
      '<div class="panel"><div class="panel-title">Open frequency by seat (' + M.GAME.effStack + 'bb)</div>' +
      '<table class="tbl"><tr><th>Seat</th><th>Open</th><th>Limp</th></tr>' + openRows + '</table>' +
      '<div id="agg-eq" style="margin-top:10px;font-size:11.5px;color:#6c7885">Computing range equity…</div></div>' +
      '</div>';

    if (vrange) {
      const token = ++state.loadToken;
      M.eqOfRange(node.id).then((r) => {
        if (token !== state.loadToken) return;
        const box = document.getElementById('agg-eq');
        if (box && r) box.innerHTML = 'Hero range equity vs villain: <b class="mono" style="color:#e7ecf1">' +
          UI.pct(r.eq) + '</b> <span style="opacity:.7">(±' + (1 / Math.sqrt(r.samples)).toFixed(3) + ')</span>';
      });
    } else {
      const box = document.getElementById('agg-eq');
      if (box) box.textContent = 'No villain range at an RFI node — equity is measured against a random hand.';
    }
  }

  /* ------------------------------------------------------------- data loading */
  function ensureData(mode, cb) {
    const nodeId = state.nodeId;
    const token = ++state.loadToken;
    if (mode === 'equity') {
      if (state.eq) { cb(); return; }
      showProgress('Computing equities…');
      M.equityFor(nodeId, {
        onProgress: (f) => setProgress(f, 'Computing equities ' + Math.round(f * 100) + '%'),
      }).then((res) => {
        if (token !== state.loadToken) return;
        state.eq = res.map;
        cb();
      });
      return;
    }
    if (mode === 'ev' || mode === 'strategyev') {
      if (state.evRows) { cb(); return; }
      showProgress('Computing equities…');
      const st = S.settings();
      M.equityFor(nodeId, { onProgress: (f) => setProgress(f * 0.55, 'Equity vs range ' + Math.round(f * 100) + '%') })
        .then((res) => {
          if (token !== state.loadToken) return;
          state.eq = res.map;
          setProgress(0.6, 'Equity when called…');
          return M.equityVsCallsFor(nodeId, M.foldEqFor(nodeId, st), {
            onProgress: (f) => setProgress(0.55 + f * 0.4, 'Equity when called ' + Math.round(f * 100) + '%'),
          });
        })
        .then((res2) => {
          if (token !== state.loadToken || !res2) return;
          state.eqCalled = res2.map;
          state.evRows = M.evTable(nodeId, state.eq, state.eqCalled, st);
          cb();
        });
      return;
    }
    cb();
  }

  function showProgress(label) {
    const p = $('#matrix-progress');
    p.hidden = false;
    $('#mp-label').textContent = label;
    $('#mp-bar').style.width = '0%';
  }
  function setProgress(f, label) {
    $('#mp-label').textContent = label;
    $('#mp-bar').style.width = Math.round(f * 100) + '%';
  }

  /* ------------------------------------------------------------------- view */
  function refresh() {
    const node = M.node(state.nodeId);
    renderSeats(node);
    renderActionPaint();
    renderDetail(node);
    renderRail(node);
    renderMatrixView();
    $('#mf-left').textContent = '169 hands · ' + M.kindLabel(node.kind);
    const st = S.settings();
    if (state.mode === 'ev' || state.mode === 'strategyev') {
      $('#mf-right').textContent = 'model: fold equity ' + Math.round(M.foldEqFor(node.id, st) * 100) + '% · re-raise ' +
        Math.round(M.taxFor(node.id) * 100) + '% · single-hand, no re-equilibration';
    } else if (state.mode === 'equity') {
      $('#mf-right').textContent = 'equity: ' + M.villainLabel(node.id) + ' · ' + st.samples + ' samples';
    } else {
      $('#mf-right').textContent = '';
    }
    document.documentElement.dataset.node = node.id;
  }

  function open(nodeId) {
    if (!M.GAME.nodes[nodeId]) {
      // a link may point at a spot that belongs to the other game — follow it there
      const other = C.games.filter((g) => g.nodes[nodeId])[0];
      if (!other) { UI.toast('No data for ' + nodeId); return; }
      switchGame(other.id, nodeId);
      return;
    }
    state.nodeId = nodeId;
    S.setSetting('lastNode', nodeId);
    const map = Object.assign({}, S.settings().lastNodeByGame || {});
    map[C.gameId()] = nodeId;
    S.setSetting('lastNodeByGame', map);
    state.eq = null; state.eqCalled = null; state.evRows = null; state.agg = null;
    state.editing = false;
    refresh();
    if (state.mode === 'ev' || state.mode === 'strategyev' || state.mode === 'equity') {
      ensureData(state.mode, renderMatrixView);
    }
  }

  function setMode(mode) {
    state.mode = mode;
    UI.$$('#mtabs button').forEach((b) => b.classList.toggle('on', b.getAttribute('data-mode') === mode));
    if (mode === 'aggregate') { renderMatrixView(); return; }
    ensureData(mode, renderMatrixView);
  }

  function renderGameCard() {
    const g = M.GAME;
    $('#gc-type').textContent = g.types[0];
    $('#gc-size').textContent = g.types[1] || '';
    $('#gc-stack').textContent = g.effStack;
    $('#gc-ante').textContent = g.ante > 0 ? (g.ante * 100).toFixed(1) + '% ante' : 'no ante';
    $('#btn-stacks').textContent = (S.settings().showStacks === false ? 'Show' : 'Hide') + ' stacks';
  }

  function gamePicker() {
    const rows = C.games.map((g) => {
      const activeCls = g.id === C.gameId() ? ' style="border-color:#3ddc84;box-shadow:0 0 0 1px rgba(61,220,132,.25)"' : '';
      const nodes = Object.keys(g.nodes).length;
      return '<div class="game-opt" data-g="' + g.id + '"' + activeCls + '>' +
        '<div class="game-opt-top"><b>' + UI.esc(g.name) + '</b><span class="muted">' +
        g.effStack + 'bb · ' + (g.ante > 0 ? (g.ante * 100).toFixed(1) + '% ante' : 'no ante') + ' · ' +
        g.positions.length + '-max</span></div>' +
        '<div class="game-opt-sub">' + UI.esc(g.note || '') + '</div>' +
        '<div class="game-opt-foot">' + nodes + ' spots · start pot ' + g.startPot.toFixed(1) + 'bb · ' +
        (g.id === C.gameId() ? 'current' : 'switch →') + '</div>' +
        '</div>';
    }).join('');

    UI.modal('<h2>Game</h2><p>Each game has its own complete spot tree, its own ranges and its own saved edits.</p>' +
      '<div class="game-list">' + rows + '</div>' +
      '<div class="row"><button class="ghost-btn" data-close>Close</button></div>',
      {
        onMount: (el) => {
          el.querySelectorAll('.game-opt').forEach((opt) => {
            opt.onclick = () => switchGame(opt.getAttribute('data-g'));
          });
        },
      });
  }

  function switchGame(id, toNode) {
    const changed = C.setGame(id);
    if (!changed) { UI.toast('Unknown game'); return; }
    S.setSetting('gameId', id);
    M.invalidate();
    state.eq = null; state.eqCalled = null; state.evRows = null;
    state.editing = false;
    state.mode = 'strategy';
    UI.$$('#mtabs button').forEach((b) => b.classList.toggle('on', b.getAttribute('data-mode') === 'strategy'));
    const map = S.settings().lastNodeByGame || {};
    const first = 'RFI:' + C.POSITIONS[0].id;
    state.nodeId = toNode && M.GAME.nodes[toNode] ? toNode
      : (map[id] && M.GAME.nodes[map[id]]) ? map[id] : first;
    renderGameCard();
    UI.closeModal();
    refresh();
    if (global.App) {
      global.App.go('strategy', state.nodeId);
      global.App.refreshHeader();
    }
    UI.toast('Switched to ' + M.GAME.name + ' · ' + M.GAME.effStack + 'bb');
  }

  function mount() {
    renderGameCard();
    $('#btn-game').onclick = gamePicker;
    $('.game-card').onclick = (e) => {
      if (e.target.closest('#btn-stacks') || e.target.closest('#btn-game')) return;
      gamePicker();
    };
    $('#btn-stacks').onclick = () => {
      const s = S.settings();
      S.setSetting('showStacks', s.showStacks === false);
      renderGameCard();
      renderSeats(M.node(state.nodeId));
    };
    renderGameCard();

    UI.$$('#mtabs button').forEach((b) => {
      b.onclick = () => setMode(b.getAttribute('data-mode'));
    });

    $('#btn-edit-range').onclick = () => {
      state.editing = !state.editing;
      if (state.editing) {
        UI.toast('Editing: pick an action below, then click hands to paint it (shift-click = 50%).');
      }
      renderRail(M.node(state.nodeId));
      renderMatrixView();
      renderActionPaint();
    };
    $('#btn-reset-range').onclick = () => {
      S.clearOverride(M.key(state.nodeId));
      M.invalidate();
      state.eq = null; state.eqCalled = null; state.evRows = null;
      refresh();
      UI.toast('Range reset to its source.');
    };

    $('#btn-copy-link').onclick = () => {
      const link = location.href.split('#')[0] + '#/strategy/' + encodeURIComponent(state.nodeId);
      try {
        navigator.clipboard.writeText(link).then(
          () => UI.toast('Link copied: ' + state.nodeId),
          () => UI.toast(link)
        );
      } catch (e) { UI.toast(link); }
    };

    $('#btn-import-range').onclick = () => {
      const nid = state.nodeId;
      UI.modal(
        '<h2>Import a range into ' + UI.esc(nid) + '</h2>' +
        '<p>Paste solver output for this spot. It becomes a local override (badge turns blue) and is saved in this browser. ' +
        'Weights are 0–1 and are normalised per hand; any action you leave out is folded.</p>' +
        '<textarea id="imp-text" spellcheck="false" placeholder=\'{"AA":{"r":1},"AKs":{"r":0.7,"c":0.3},"ATo":{"f":1}}\'></textarea>' +
        '<div class="row"><button class="ghost-btn" data-close>Cancel</button>' +
        '<button class="primary-btn" id="imp-apply">Import</button></div>',
        {
          onMount: (el) => {
            el.querySelector('#imp-apply').onclick = () => {
              try {
                const obj = JSON.parse(el.querySelector('#imp-text').value);
                const strat = {};
                const node = M.node(nid);
                for (const h of P.HAND_CLASSES) {
                  const src = obj[h] || {};
                  const s = {};
                  let sum = 0;
                  for (const k in src) {
                    const a = k === 'fold' ? 'f' : k === 'call' ? 'c' : k === 'raise' ? 'r' : k === 'check' ? 'x' : k;
                    if (!node.actions.some((x) => x.id === a)) continue;
                    const w = Math.max(0, Math.min(1, Number(src[k]) || 0));
                    if (w > 0) { s[a] = w; sum += w; }
                  }
                  if (sum > 1) for (const a in s) s[a] = s[a] / sum;
                  if (sum > 0) strat[h] = s;
                }
                if (!Object.keys(strat).length) throw new Error('no hands in that JSON');
                S.setOverride(M.key(nid), strat);
                M.invalidate();
                state.eq = null; state.eqCalled = null; state.evRows = null;
                UI.closeModal();
                refresh();
                UI.toast('Imported ' + Object.keys(strat).length + ' hands into ' + nid + '.');
              } catch (err) {
                UI.toast('Import failed: ' + err.message);
              }
            };
          },
        }
      );
    };

    $('#seats').addEventListener('click', (ev) => {
      const seat = ev.target.closest('.seat[data-node]');
      if (!seat) return;
      open(seat.getAttribute('data-node'));
    });

    document.addEventListener('keydown', onKey);
    const st0 = S.settings();
    const map0 = st0.lastNodeByGame || {};
    const last = map0[C.gameId()] || (typeof st0.lastNode === 'string' ? st0.lastNode : null);
    state.nodeId = (last && M.GAME.nodes[last]) ? last : 'RFI:' + C.POSITIONS[0].id;
    state.hand = 'AKs';
    refresh();
  }

  function renderActionPaint() {
    const ar = $('#action-row');
    if (!state.editing) { renderSpotBar(M.node(state.nodeId)); return; }
    const node = M.node(state.nodeId);
    if (!node.actions.some((a) => a.id === state.paint)) state.paint = node.actions[0].id;
    let html = '<div style="display:flex;gap:6px;width:100%;align-items:center">' +
      '<span style="font-size:10.5px;color:#6c7885;letter-spacing:.5px">PAINT</span>';
    for (const a of node.actions) {
      const on = state.paint === a.id;
      html += '<button class="act-btn" data-paint="' + a.id + '" style="' + (on ? 'border-color:' + M.ACTION_COLOR[a.id] + ';color:#fff;background:' + M.ACTION_COLOR[a.id] + '22' : '') + '">' + esc(a.label) + '</button>';
    }
    html += '<button class="act-btn" id="paint-reset" style="flex:0 0 auto;padding:7px 10px">Reset</button></div>';
    ar.innerHTML = html;
    ar.querySelectorAll('[data-paint]').forEach((b) => {
      b.onclick = () => { state.paint = b.getAttribute('data-paint'); renderActionPaint(); };
    });
    const r = $('#paint-reset');
    if (r) r.onclick = () => { S.clearOverride(state.nodeId); M.invalidate(); state.eq = null; state.evRows = null; refresh(); };
  }

  function onKey(ev) {
    if (document.getElementById('screen-strategy').hidden) return;
    if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA') return;
    const idx = P.HAND_INDEX[state.hand];
    let next = null;
    if (ev.key === 'ArrowRight') next = idx % 13 === 12 ? null : idx + 1;
    if (ev.key === 'ArrowLeft') next = idx % 13 === 0 ? null : idx - 1;
    if (ev.key === 'ArrowDown') next = idx + 13 > 168 ? null : idx + 13;
    if (ev.key === 'ArrowUp') next = idx - 13 < 0 ? null : idx - 13;
    if (next != null) {
      state.hand = P.HAND_CLASSES[next];
      refresh();
      ev.preventDefault();
      return;
    }
    const node = M.node(state.nodeId);
    if (ev.key === '1' && node.actions[0]) playAction(node.actions[0].id);
    if (ev.key === '2' && node.actions[1]) playAction(node.actions[1].id);
    if (ev.key === '3' && node.actions[2]) playAction(node.actions[2].id);
  }

  global.ViewStrategy = {
    mount, open, refresh, setMode, switchGame, gamePicker, renderGameCard,
    state,
    currentNode: () => state.nodeId,
  };
})(typeof window !== 'undefined' ? window : globalThis);
