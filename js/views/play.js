/* pGTO — Play & Explain: play a preflop hand against chart-driven seats */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const C = global.Charts;
  const M = global.Model;
  const S = global.Store;
  const UI = global.UI;
  const $ = UI.$;

  function posList() { return C.POSITIONS.map((p) => p.id); }

  const st = {
    heroPos: null,
    heroHand: null,
    heroCombo: null,
    heroActed: false,
    nodeId: 'RFI:UTG',
    seq: [],
    contrib: {},
    waiting: false,
    over: false,
    busy: false,
  };

  function resetContrib() {
    const c = {};
    posList().forEach((p) => { c[p] = C.ANTE; });
    c.SB += 0.5;
    c.BB += 1;
    st.contrib = c;
  }

  function deal() {
    st.seq = [];
    st.over = false;
    st.waiting = false;
    st.busy = false;
    st.heroActed = false;
    st.heroHand = null;
    st.heroCombo = null;
    st.nodeId = 'RFI:UTG';
    const seats = posList();
    st.heroPos = seats[Math.floor(Math.random() * seats.length)];
    resetContrib();
    $('#explain').hidden = true;
    $('#play-feedback').innerHTML = '';
    render();
    step();
  }

  function step() {
    if (st.over || st.waiting) { render(); return; }
    const node = M.node(st.nodeId);
    if (!node) { finish('No stored node for this branch.'); return; }

    if (node.hero === st.heroPos && !st.heroActed) {
      st.waiting = true;
      if (!st.heroHand) {
        st.heroHand = M.sampleHand(M.stratOf(st.nodeId), Math.random);
        st.heroCombo = M.sampleCombo(st.heroHand, Math.random);
      }
      render();
      return;
    }

    // bot decides
    const strat = M.stratOf(st.nodeId);
    const hand = M.sampleHand(strat, Math.random);
    const mix = M.mixOf(st.nodeId, hand);
    const action = M.sampleAction(mix, Math.random);
    applyAction(node.hero, action, hand, mix, node);
    st.busy = true;
    render();
    setTimeout(() => {
      st.busy = false;
      const res = M.navigate(st.nodeId, action);
      if (res.error) { finish(res.error); return; }
      st.nodeId = res.nodeId;
      step();
    }, 620);
  }

  function applyAction(pos, action, hand, mix, node) {
    const act = node.actions.filter((a) => a.id === action)[0] || { label: action };
    if (action === 'r' && act.to != null) st.contrib[pos] = act.to;
    if (action === 'c' && act.to != null) st.contrib[pos] = act.to;
    st.seq.push({ pos, action, label: act.label, hand, mix, nodeId: node.id });
    if (pos === st.heroPos) st.heroActed = true;
  }

  function heroAct(action) {
    if (!st.waiting) return;
    const node = M.node(st.nodeId);
    const mix = M.mixOf(st.nodeId, st.heroHand);
    const w = mix[action] || 0;
    applyAction(st.heroPos, action, st.heroHand, mix, node);
    st.waiting = false;

    let msg;
    if (w >= 0.5) msg = '<span class="good">On chart</span> — this action is ' + Math.round(w * 100) + '% of the mix.';
    else if (w >= 0.15) msg = '<span style="color:#e0a43c">Mixing</span> — the chart takes this line ' + Math.round(w * 100) + '% of the time.';
    else msg = '<span class="bad">Off chart</span> — the chart does this only ' + Math.round(w * 100) + '% of the time.';
    const entries = Object.entries(mix).sort((a, b) => b[1] - a[1]);
    msg += '<div style="margin-top:5px;font-family:var(--mono);font-size:11px">' +
      entries.map(([a, v]) => UI.esc(M.actionLabel(st.nodeId, a)) + ' ' + Math.round(v * 100) + '%').join(' · ') + '</div>';
    $('#play-feedback').innerHTML = msg;

    render();
    setTimeout(() => {
      const res = M.navigate(st.nodeId, action);
      if (res.error) { finish(res.error); return; }
      st.nodeId = res.nodeId;
      step();
    }, 420);
  }

  function finish(reason) {
    st.over = true;
    st.waiting = false;
    render();
    $('#play-feedback').innerHTML = '<span class="muted">' + UI.esc(reason) + '</span>';
    S.logPlay({
      game: M.gameId(),
      hero: st.heroPos,
      hand: st.heroHand,
      seq: st.seq.map((s) => s.pos + ':' + s.action),
    });
    if (global.App) global.App.refreshHeader();
  }

  function potNow() {
    let p = 0;
    for (const k in st.contrib) p += st.contrib[k];
    return p;
  }

  function seatInfo(pos) {
    const acts = st.seq.filter((s) => s.pos === pos);
    const last = acts[acts.length - 1];
    return { acts, last };
  }

  function render() {
    let html = '';
    for (const pos of posList()) {
      const { last } = seatInfo(pos);
      const isHero = pos === st.heroPos;
      const folded = last && last.action === 'f';
      const cls = ['play-seat'];
      if (isHero) cls.push('hero');
      if (folded) cls.push('out');
      let hand = '';
      if (isHero && st.heroHand) hand = '<span class="h">' + st.heroCombo.map((c) => P.cardHtml(c)).join('') + '</span>';
      else if (st.over && last) hand = '<span class="h" style="opacity:.75">' + (last.hand || '??') + '</span>';
      else hand = '<span class="h" style="opacity:.35">' + (folded ? '' : '· ·') + '</span>';
      let act = '';
      if (last) {
        act = '<span class="a act-' + last.action + '">' + UI.esc(last.label) + '</span>';
      } else if (st.waiting && isHero) act = '<span class="a" style="color:#3ddc84">to act…</span>';
      else act = '<span class="a muted" style="opacity:.4">—</span>';
      html += '<div class="' + cls.join(' ') + '"><span class="pos">' + pos + '</span>' + hand + act + '</div>';
    }
    $('#play-table').style.setProperty('--pseats', String(Math.ceil(posList().length / 2)));
    $('#play-table').innerHTML = html;

    if (st.heroCombo) {
      $('#play-hand').innerHTML = '<div class="pcard"><span class="suit-' + P.SUITS[P.suitOfCard(st.heroCombo[0])] + '">' +
        P.rankChar(P.rankOfCard(st.heroCombo[0])) + '</span></div>' +
        '<div class="pcard"><span class="suit-' + P.SUITS[P.suitOfCard(st.heroCombo[1])] + '">' +
        P.rankChar(P.rankOfCard(st.heroCombo[1])) + '</span></div>';
    } else {
      $('#play-hand').innerHTML = '<span class="muted">—</span>';
    }
    $('#play-stack').innerHTML = 'Pot <b class="mono">' + potNow().toFixed(2) + 'bb</b>' +
      (st.heroPos ? ' · you are ' + st.heroPos : '');

    const node = M.node(st.nodeId);
    const box = $('#play-actions');
    if (st.over) {
      box.innerHTML = '<button class="primary-btn" id="play-again">Deal another hand</button>';
      const b = document.getElementById('play-again');
      if (b) b.onclick = deal;
    } else if (st.waiting && node) {
      let h = '';
      for (const a of node.actions) h += '<button data-a="' + a.id + '">' + UI.esc(a.label) + '</button>';
      box.innerHTML = h;
      box.querySelectorAll('button').forEach((b) => { b.onclick = () => heroAct(b.getAttribute('data-a')); });
    } else {
      box.innerHTML = '<span class="muted" style="font-size:11.5px">' +
        (st.busy ? 'Opponents acting…' : 'Waiting…') + '</span>';
    }
  }

  function explain() {
    const lines = [];
    for (const s of st.seq) {
      const entries = Object.entries(s.mix).sort((a, b) => b[1] - a[1]);
      const mixTxt = entries.map(([a, v]) => M.actionLabel(s.nodeId, a) + ' ' + Math.round(v * 100) + '%').join(' / ');
      let why = '';
      if (s.action === 'f') why = 'Range gives this hand up here.';
      else if (s.action === 'r') why = 'Raises for value / fold equity.';
      else if (s.action === 'c') why = 'Continues in position with a hand that realises equity.';
      else if (s.action === 'x') why = 'Keeps the pot small out of position.';
      lines.push('<div class="line"><span class="seat-tag">' + s.pos + '</span><div class="txt">' +
        '<b>' + UI.esc(s.hand || '') + '</b> — ' + UI.esc(s.label) + ' <span style="opacity:.7">(' + mixTxt + ')</span>. ' +
        why + '</div></div>');
    }

    const heroNode = st.seq.filter((s) => s.pos === st.heroPos)[0];
    let heroLine = '';
    if (heroNode) {
      const mix = heroNode.mix;
      const entries = Object.entries(mix).sort((a, b) => b[1] - a[1]);
      heroLine = '<div class="panel"><div class="panel-title">Your decision</div>' +
        '<div style="font-size:12.5px;line-height:1.7;color:var(--muted)">' +
        'You played <b style="color:var(--text)">' + UI.esc(M.actionLabel(heroNode.nodeId, heroNode.action)) + '</b> with ' +
        '<b style="color:var(--text)">' + UI.esc(st.heroHand) + '</b> from ' + st.heroPos + '. The chart mixes: ' +
        entries.map(([a, v]) => UI.esc(M.actionLabel(heroNode.nodeId, a)) + ' <b style="color:var(--text)">' +
          Math.round(v * 100) + '%</b>').join(' · ') + '.</div>' +
        '<div style="margin-top:8px;font-size:11.5px;color:#6c7885">Spot: ' + UI.esc(M.node(heroNode.nodeId).title) +
        ' · pot ' + M.node(heroNode.nodeId).pot.toFixed(2) + 'bb' +
        (M.node(heroNode.nodeId).toCall ? ' · call ' + M.node(heroNode.nodeId).toCall.toFixed(1) + 'bb' : '') +
        '</div></div>';
    }

    const finalPot = potNow();
    const note = st.seq.length
      ? '<div class="panel"><div class="panel-title">Hand summary</div>' +
        '<div style="font-size:12.5px;color:var(--muted);line-height:1.7">' +
        st.seq.length + ' actions · final pot ' + finalPot.toFixed(2) + 'bb · ' +
        (st.over ? 'preflop action closed' : 'hand still live') +
        '. Postflop is not modelled in this build, so the hand stops when preflop action closes.</div></div>'
      : '<div class="empty-state">No actions yet — deal a hand.</div>';

    $('#explain').innerHTML = '<div class="panel"><div class="panel-title">Why each seat acted that way</div>' +
      (lines.length ? lines.join('') : '<div class="muted">—</div>') + '</div>' + heroLine + note;
    $('#explain').hidden = false;
    $('#explain').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function mount() {
    $('#play-deal').onclick = deal;
    $('#play-explain').onclick = explain;
    render();
  }

  let playGame = null;
  function onShow() {
    if (playGame !== M.gameId()) {
      playGame = M.gameId();
      deal();
    }
  }

  global.ViewPlay = { mount, deal, explain, onShow };
})(typeof window !== 'undefined' ? window : globalThis);
