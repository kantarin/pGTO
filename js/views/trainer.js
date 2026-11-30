/* pGTO — Trainer: one hand, one spot, graded against the chart mix */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const M = global.Model;
  const S = global.Store;
  const UI = global.UI;
  const $ = UI.$;

  const state = {
    active: false,
    pool: [],
    filter: 'all',
    q: null,
    answered: false,
    session: { n: 0, agree: 0, ok: 0, streak: 0, best: 0 },
    history: [],
  };

  function buildPool() {
    const ids = M.nodeIds().filter((id) => {
      if (state.filter === 'all') return true;
      if (state.filter === 'open') return M.node(id).kind === 'rfi';
      if (state.filter === 'defense') return M.node(id).kind === 'vsRaise';
      if (state.filter === '3bet') return M.node(id).kind === 'vs3Bet' || M.node(id).kind === 'vsLimp';
      return true;
    });
    state.pool = ids;
  }

  function renderFilters() {
    const defs = [
      ['all', 'All spots'],
      ['open', 'Opens'],
      ['defense', 'Facing an open'],
      ['3bet', '3-bet pots'],
    ];
    $('#tr-filters').innerHTML = defs.map(([k, label]) =>
      '<button class="chip' + (state.filter === k ? ' on' : '') + '" data-f="' + k + '">' + label + '</button>').join('');
    $('#tr-filters').querySelectorAll('[data-f]').forEach((b) => {
      b.onclick = () => {
        state.filter = b.getAttribute('data-f');
        buildPool();
        renderFilters();
        if (!state.active) startSession();
        else nextQuestion();
      };
    });
  }

  function newQuestion() {
    buildPool();
    const nodeId = state.pool[Math.floor(Math.random() * state.pool.length)];
    const node = M.node(nodeId);
    const strat = M.stratOf(nodeId);
    const hand = M.sampleHand(strat, Math.random);
    const combo = M.sampleCombo(hand, Math.random);
    state.q = { nodeId, node, hand, combo };
    state.answered = false;
    renderQuestion();
  }

  function renderQuestion() {
    const q = state.q;
    if (!q) return;
    const n = q.node;
    $('#tr-meta').textContent = M.kindLabel(n.kind) + ' · ' + n.hero;
    $('#tr-hand').innerHTML = UI.bigCard(q.combo[0]) + UI.bigCard(q.combo[1]);
    $('#tr-context').innerHTML =
      '<span>' + q.hand + '</span>' +
      '<span>' + n.hero + ' · ' + n.pot.toFixed(2) + 'bb pot</span>' +
      (n.toCall ? '<span>' + n.toCall.toFixed(1) + 'bb to call</span>' : '<span>no bet yet</span>') +
      '<span>' + M.GAME.effStack + 'bb deep</span>';

    let html = '';
    for (const a of n.actions) {
      html += '<button data-a="' + a.id + '">' + UI.esc(a.label) + '</button>';
    }
    const box = $('#tr-actions');
    box.innerHTML = html;
    box.querySelectorAll('button').forEach((b) => {
      b.onclick = () => answer(b.getAttribute('data-a'));
    });
    $('#tr-feedback').innerHTML = '<span class="muted">Pick the action the chart likes with this hand.</span>';
  }

  function answer(action) {
    if (state.answered || !state.q) return;
    const q = state.q;
    const mix = M.mixOf(q.nodeId, q.hand);
    const w = mix[action] || 0;
    const best = Object.entries(mix).sort((a, b) => b[1] - a[1])[0];
    const ok = w >= 0.15;
    const good = w >= 0.5;

    state.answered = true;
    state.session.n++;
    state.session.agree += w;
    if (ok) {
      state.session.ok++;
      state.session.streak++;
      state.session.best = Math.max(state.session.best, state.session.streak);
    } else {
      state.session.streak = 0;
    }

    S.logAttempt({
      game: M.gameId(), title: q.node.title,
      nodeId: q.nodeId, hand: q.hand, action, mix, ok,
      agree: Math.round(w * 100) / 100,
    });

    let mixTxt = '';
    const entries = Object.entries(mix).sort((a, b) => b[1] - a[1]);
    mixTxt = entries.map(([a, v]) => M.actionLabel(q.nodeId, a) + ' ' + Math.round(v * 100) + '%').join(' · ');

    let head;
    if (good) head = '<span class="good">Correct.</span>';
    else if (ok) head = '<span style="color:#e0a43c;font-weight:650">Mixing spot.</span>';
    else head = '<span class="bad">Off-chart.</span>';

    let extra = '';
    if (w < 0.15) {
      extra = ' The chart prefers <b>' + UI.esc(M.actionLabel(q.nodeId, best[0])) + '</b> here.';
    } else if (w < 0.5) {
      extra = ' You took the ' + Math.round(w * 100) + '% branch — fine, but know the main line.';
    }

    $('#tr-feedback').innerHTML = head + ' <span class="mix">' + mixTxt + '</span>.' + extra +
      '<div style="margin-top:6px;font-size:11px;opacity:.65">' + UI.esc(q.node.title) + '</div>';

    $$buttons(true);
    updateSide();
    if (global.App) global.App.refreshHeader();
  }

  function $$buttons(disable) {
    $('#tr-actions').querySelectorAll('button').forEach((b) => { b.disabled = disable; });
  }

  function updateSide() {
    $('#tr-correct').textContent = state.session.ok;
    $('#tr-total').textContent = state.session.n;
    $('#tr-acc').textContent = state.session.n ? Math.round((state.session.ok / state.session.n) * 100) + '%' : '—';
    $('#tr-streak').textContent = state.session.streak;
    const agree = state.session.n ? Math.round((state.session.agree / state.session.n) * 100) : null;
    const all = S.stats();
    $('#tr-session').innerHTML =
      '<div class="row"><span>Agreement with chart</span><b>' + (agree == null ? '—' : agree + '%') + '</b></div>' +
      '<div class="row"><span>Best streak</span><b>' + state.session.best + '</b></div>' +
      '<div class="row"><span>All-time hands</span><b>' + all.total + '</b></div>' +
      '<div class="row"><span>All-time accuracy</span><b>' + (all.accuracy == null ? '—' : Math.round(all.accuracy * 100) + '%') + '</b></div>';
  }

  function startSession() {
    state.active = true;
    state.session = { n: 0, agree: 0, ok: 0, streak: 0, best: state.session.best || 0 };
    $('#tr-start').textContent = 'Next hand →';
    newQuestion();
    updateSide();
  }

  function mount() {
    buildPool();
    state.poolGame = M.gameId();
    renderFilters();
    updateSide();
    $('#tr-start').onclick = () => startSession();
    $('#tr-reset').onclick = () => {
      if (!confirm('Clear trainer history? This only wipes the local log.')) return;
      S.clearLogs();
      state.session = { n: 0, agree: 0, ok: 0, streak: 0, best: 0 };
      updateSide();
      if (global.App) global.App.refreshHeader();
    };
    document.addEventListener('keydown', (ev) => {
      if ($('#screen-trainer').hidden) return;
      if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA') return;
      if (!state.active) { if (ev.key === ' ') { startSession(); ev.preventDefault(); } return; }
      const key = ev.key.toLowerCase();
      if (state.answered && (ev.key === ' ' || ev.key === 'Enter')) { nextQuestion(); ev.preventDefault(); return; }
      const map = { f: 'f', c: 'c', r: 'r', x: 'x' };
      if (map[key]) {
        const node = state.q.node;
        const has = node.actions.some((a) => a.id === map[key]);
        if (has) { answer(map[key]); ev.preventDefault(); }
      }
    });
  }

  function nextQuestion() {
    if (!state.active) { startSession(); return; }
    newQuestion();
    updateSide();
  }

  function onShow() {
    const gid = M.gameId();
    if (state.poolGame !== gid) {
      // the game changed while we were away: rebuild the pool for the new spot tree
      state.poolGame = gid;
      buildPool();
      renderFilters();
      if (state.active) newQuestion();
    }
    updateSide();
  }

  global.ViewTrainer = { mount, onShow, nextQuestion, state };
})(typeof window !== 'undefined' ? window : globalThis);
