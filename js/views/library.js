/* pGTO — Library of spots */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const M = global.Model;
  const UI = global.UI;
  const $ = UI.$;

  const KIND_LABEL = {
    rfi: 'Open (RFI)',
    vsRaise: 'Facing an open',
    vs3Bet: 'Facing a 3-bet',
    vsLimp: 'BB vs limp',
  };

  let filter = 'all';

  function thumb(nodeId) {
    let html = '<div class="thumb">';
    for (let i = 0; i < 169; i++) {
      const h = P.HAND_CLASSES[i];
      const mix = M.mixOf(nodeId, h);
      const bg = UI.mixBackground(mix);
      const pair = h[0] === h[1] ? ' p' : '';
      html += '<i class="' + pair + '" style="background:' + bg + '"></i>';
    }
    return html + '</div>';
  }

  function render() {
    const ids = M.nodeIds();
    const counts = { all: ids.length, rfi: 0, vsRaise: 0, vs3Bet: 0, vsLimp: 0 };
    ids.forEach((id) => { counts[M.node(id).kind]++; });

    $('#lib-filters').innerHTML = ['all', 'rfi', 'vsRaise', 'vs3Bet', 'vsLimp']
      .map((k) => '<button class="chip' + (filter === k ? ' on' : '') + '" data-f="' + k + '">' +
        (k === 'all' ? 'All' : KIND_LABEL[k]) + ' <span style="opacity:.6">' + counts[k] + '</span></button>')
      .join('');
    $('#lib-filters').querySelectorAll('[data-f]').forEach((b) => {
      b.onclick = () => { filter = b.getAttribute('data-f'); render(); };
    });

    const KIND_ORDER = { rfi: 0, vsRaise: 1, vs3Bet: 2, vsLimp: 3 };
    const list = ids.filter((id) => filter === 'all' || M.node(id).kind === filter);
    list.sort((a, b) => {
      const na = M.node(a), nb = M.node(b);
      const ka = KIND_ORDER[na.kind], kb = KIND_ORDER[nb.kind];
      if (ka !== kb) return ka - kb;
      const oa = na.villainRange ? global.Charts.POS_INDEX[na.villainRange] : 99;
      const ob = nb.villainRange ? global.Charts.POS_INDEX[nb.villainRange] : 99;
      if (oa !== ob) return oa - ob;
      return global.Charts.POS_INDEX[na.hero] - global.Charts.POS_INDEX[nb.hero];
    });

    $('#lib-sub').textContent = list.length + ' spots · ' + M.GAME.name + ' · ' +
      M.GAME.effStack + 'bb · ' +
      (M.GAME.ante > 0 ? (M.GAME.ante * 100).toFixed(1) + '% ante' : 'no ante');

    let html = '';
    for (const id of list) {
      const n = M.node(id);
      const rm = M.rangeMix(id);
      const cont = (rm.mix.r || 0) + (rm.mix.c || 0);
      const metaLabel = n.kind === 'rfi' ? 'Open' : (n.kind === 'vsLimp' ? 'Raise' : 'Continue');
      html += '<div class="lib-card" data-id="' + UI.esc(id) + '">' +
        '<div class="t">' + UI.esc(n.title || id) + '</div>' +
        thumb(id) +
        '<div class="m"><span>' + KIND_LABEL[n.kind] + '</span><span>' +
        metaLabel + ' ' + UI.pct(n.kind === 'vsLimp' ? (rm.mix.r || 0) : cont) + '</span></div>' +
        '</div>';
    }
    $('#lib-grid').innerHTML = html;
    $('#lib-grid').querySelectorAll('.lib-card').forEach((el) => {
      el.onclick = () => global.App.goStrategy(el.getAttribute('data-id'));
    });
  }

  global.ViewLibrary = { mount: render, render };
})(typeof window !== 'undefined' ? window : globalThis);
