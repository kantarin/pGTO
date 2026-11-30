/* pGTO — Leak Finder: what your own trainer history says about you */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const M = global.Model;
  const S = global.Store;
  const UI = global.UI;
  const $ = UI.$;

  function pctOf(x) { return Math.round(x * 100) + '%'; }

  function analyse() {
    const st = S.state();
    const log = st.log || [];
    const drills = st.drills || [];
    const leaks = [];

    const foldTooMuch = log.filter((e) => e.action === 'f' && ((e.mix.r || 0) + (e.mix.c || 0)) > 0.5);
    const raiseTooMuch = log.filter((e) => e.action === 'r' && (e.mix.r || 0) < 0.15);
    const flatTooMuch = log.filter((e) => (e.action === 'c') && (e.mix.c || 0) < 0.15);

    if (foldTooMuch.length >= 2) {
      const hands = topHands(foldTooMuch);
      leaks.push({
        title: 'You fold hands the chart continues with',
        detail: foldTooMuch.length + ' of ' + log.length + ' answers (' + pctOf(foldTooMuch.length / log.length) +
          '). Most frequent: ' + hands.join(', ') + '. These are usually the low-frequency mixes — the chart plays them 20–60% of the time, so folding is a small but real EV leak.',
        weight: foldTooMuch.length,
      });
    }
    if (raiseTooMuch.length >= 2) {
      leaks.push({
        title: 'You raise hands that are mostly folds',
        detail: raiseTooMuch.length + ' spots where the raise frequency was under 15%. Most frequent: ' +
          topHands(raiseTooMuch).join(', ') + '. Watch the bottom of the range — blockers matter more than raw cards here.',
        weight: raiseTooMuch.length,
      });
    }
    if (flatTooMuch.length >= 2) {
      leaks.push({
        title: 'You flat hands that are raise-or-fold',
        detail: flatTooMuch.length + ' spots where calling was under 15% of the mix. Most frequent: ' +
          topHands(flatTooMuch).join(', ') + '.',
        weight: flatTooMuch.length,
      });
    }

    // worst spots
    const bySpot = {};
    for (const e of log) {
      const k = e.game + '|' + e.nodeId;
      if (!bySpot[k]) bySpot[k] = { n: 0, ok: 0, agree: 0, id: e.nodeId, game: e.game, title: e.title };
      bySpot[k].n++;
      if (e.ok) bySpot[k].ok++;
      bySpot[k].agree += e.agree || 0;
    }
    const worst = Object.entries(bySpot)
      .filter(([, v]) => v.n >= 4)
      .map(([k, v]) => ({ k, acc: v.ok / v.n, n: v.n, v }))
      .sort((a, b) => a.acc - b.acc)
      .slice(0, 3);
    for (const w of worst) {
      if (w.acc > 0.85) continue;
      const gname = (M.GAME && M.GAME.id === w.v.game) ? '' : (w.v.game || '') + ' · ';
      leaks.push({
        title: 'Weakest spot: ' + gname + (w.v.title || w.v.id),
        detail: pctOf(w.acc) + ' accuracy over ' + w.n + ' hands. Open it in Strategy, then run Drills on this spot to rebuild the picture.',
        weight: (1 - w.acc) * 10,
      });
    }

    // worst hands
    const byHand = {};
    for (const e of log) {
      if (!byHand[e.hand]) byHand[e.hand] = { n: 0, bad: 0 };
      byHand[e.hand].n++;
      if (!e.ok) byHand[e.hand].bad++;
    }
    const hands = Object.entries(byHand).filter(([, v]) => v.bad >= 2).sort((a, b) => b[1].bad - a[1].bad).slice(0, 4);
    if (hands.length) {
      leaks.push({
        title: 'Hands you keep getting wrong',
        detail: hands.map(([h, v]) => h + ' (' + v.bad + '/' + v.n + ')').join(' · ') +
          '. Drill these three or four hands until the mix is automatic.',
        weight: 5,
      });
    }

    // drills
    if (drills.length) {
      const avg = drills.reduce((s, d) => s + d.f1, 0) / drills.length;
      const weakest = drills.slice().sort((a, b) => a.f1 - b.f1)[0];
      leaks.push({
        title: 'Range recall: F1 ' + pctOf(avg) + ' on average',
        detail: drills.length + ' drills. Hardest: ' + (weakest.title || weakest.nodeId) + ' (' + pctOf(weakest.f1) +
          '). Recall errors mean you know the shape of the range but not its edges.',
        weight: 3,
      });
    }

    return {
      log, drills, leaks: leaks.sort((a, b) => b.weight - a.weight).slice(0, 6),
      stats: S.stats(), bySpot, byHand,
    };
  }

  function topHands(entries) {
    const c = {};
    entries.forEach((e) => { c[e.hand] = (c[e.hand] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([h, n]) => h + '×' + n);
  }

  function render() {
    const a = analyse();
    const st = a.stats;
    const el = $('#leaks');

    if (!a.log.length && !a.drills.length) {
      el.innerHTML = '<div class="empty-state" style="grid-column:1/-1">' +
        'No history yet. Run a few hands in the <b>Trainer</b> or a range in <b>Drills</b> — the leaks show up here within a session or two.<br><br>' +
        'Everything is stored in this browser only (localStorage). There is no account, no server, no upload.</div>';
      return;
    }

    const head = '<div class="panel" style="grid-column:1/-1"><div class="panel-title">Your numbers</div>' +
      '<div class="stat-cards" style="grid-template-columns:repeat(4,1fr)">' +
      statCard(st.total, 'hands trained') +
      statCard(st.accuracy == null ? '—' : pctOf(st.accuracy), 'accuracy') +
      statCard(a.drills.length, 'drills') +
      statCard(st.streak, 'current streak') +
      '</div></div>';

    const items = a.leaks.length
      ? a.leaks.map((l, i) => '<div class="leak-item"><span class="rank">#' + (i + 1) + '</span>' +
        '<div class="body"><b>' + UI.esc(l.title) + '</b><span>' + UI.esc(l.detail) + '</span></div></div>').join('')
      : '<div class="empty-state" style="grid-column:1/-1">No clear leaks yet — keep training. ' +
        'Leaks need at least a handful of answers per spot before they mean anything.</div>';

    // spot table
    const rows = Object.entries(a.bySpot)
      .sort((x, y) => y[1].n - x[1].n)
      .slice(0, 12)
      .map(([k, v]) => '<tr><td class="name">' + UI.esc(v.title || v.id) + '</td><td>' + v.n + '</td><td>' +
        Math.round((v.ok / v.n) * 100) + '%</td><td>' + Math.round((v.agree / v.n) * 100) + '%</td></tr>')
      .join('');

    el.innerHTML = head + items +
      '<div class="panel" style="grid-column:1/-1"><div class="panel-title">Accuracy by spot</div>' +
      '<table class="tbl"><tr><th>Spot</th><th>Hands</th><th>On chart</th><th>Agreement</th></tr>' + rows + '</table>' +
      '<div style="margin-top:8px;font-size:11px;color:#6c7885">“On chart” counts answers whose chosen action is at least 15% of the chart mix. ' +
      '“Agreement” is the average chart weight of your choice.</div></div>';
  }

  function statCard(v, label) {
    return '<div class="stat-card"><b>' + v + '</b><span>' + label + '</span></div>';
  }

  function mount() {
    $('#leaks-clear').onclick = () => {
      if (!confirm('Clear all local training history? Charts and settings stay.')) return;
      S.clearLogs();
      render();
      if (global.App) global.App.refreshHeader();
    };
  }

  global.ViewLeaks = { mount, render };
})(typeof window !== 'undefined' ? window : globalThis);
