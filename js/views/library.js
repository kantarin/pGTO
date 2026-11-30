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

    const list = ids.filter((id) => filter === 'all' || M.node(id).kind === filter);
    list.sort((a, b) => {
      const na = M.node(a), nb = M.node(b);
      const ka = P.POS_INDEX ? 0 : 0;
      void ka;
      return (na.kind === nb.kind ? 0 : na.kind < nb.kind ? -1 : 1) || a.localeCompare(b);
    });

    $('#lib-sub').textContent = list.length + ' spots · ' + M.GAME.name + ' · ' +
      M.GAME.effStack + 'bb · ' + (M.GAME.ante * 100).toFixed(1) + '% ante';

    let html = '';
    for (const id of list) {
      const n = M.node(id);
      const rm = M.rangeMix(id);
      const main = n.actions
        .map((a) => ({ a, v: rm.mix[a.id] || 0 }))
        .sort((x, y) => y.v - x.v)[0];
      html += '<div class="lib-card" data-id="' + UI.esc(id) + '">' +
        '<div class="t">' + UI.esc(n.title || id) + '</div>' +
        thumb(id) +
        '<div class="m"><span>' + KIND_LABEL[n.kind] + '</span><span>' +
        UI.esc(main.a.label) + ' ' + UI.pct(main.v) + '</span></div>' +
        '</div>';
    }
    $('#lib-grid').innerHTML = html;
    $('#lib-grid').querySelectorAll('.lib-card').forEach((el) => {
      el.onclick = () => global.App.goStrategy(el.getAttribute('data-id'));
    });
  }

  global.ViewLibrary = { mount: render, render };
})(typeof window !== 'undefined' ? window : globalThis);
