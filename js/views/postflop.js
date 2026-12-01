/* pGTO — Postflop: board-aware hand analysis from flop to river. */
(function (global) {
  'use strict';

  const P = global.PokerCore;
  const C = global.Charts;
  const M = global.Model;
  const S = global.Store;
  const UI = global.UI;
  const PF = global.Postflop;
  const $ = UI.$;

  const STREETS = ['Flop', 'Turn', 'River'];

  const st = {
    spot: null,          // node id of the defender (vs:<opener>:<hero>)
    hero: [],
    board: [],
    pot: 6.5,
    toCall: 0,
    stack: 95,
    samples: 1600,
    eq: null,
    busy: false,
    rows: [],
    token: 0,
  };

  /* ------------------------------------------------------------- spot model */
  function spots() {
    return Object.keys(M.GAME.nodes)
      .filter((id) => /^vs:/.test(id))
      .sort((a, b) => {
        const na = M.node(a), nb = M.node(b);
        return (C.POS_INDEX[na.opener] - C.POS_INDEX[nb.opener]) || (C.POS_INDEX[na.hero] - C.POS_INDEX[nb.hero]);
      });
  }

  function spotParts(id) {
    const parts = String(id || st.spot || '').split(':');
    return { opener: parts[1], hero: parts[2] };
  }

  function spotLabel(id) {
    const p = spotParts(id);
    return p.hero + ' calls ' + p.opener + ' open';
  }

  function openerRange() {
    const id = 'RFI:' + spotParts().opener;
    const node = M.GAME.nodes[id];
    const out = {};
    if (!node) return out;
    for (const h in node.strat) {
      const w = node.strat[h].r || 0;
      if (w > 0) out[h] = w;
    }
    return out;
  }

  function heroRange() {
    const node = M.node(st.spot);
    const out = {};
    if (!node) return out;
    for (const h in node.strat) {
      const w = node.strat[h].c || 0;
      if (w > 0) out[h] = w;
    }
    return out;
  }

  function isIp() {
    const p = spotParts();
    return p.hero !== 'BB' && p.hero !== 'SB';
  }

  /* ---------------------------------------------------------------- helpers */
  function streetOf() {
    if (st.board.length >= 5) return 'river';
    if (st.board.length === 4) return 'turn';
    if (st.board.length === 3) return 'flop';
    return 'preflop';
  }

  function streetLabel() {
    const s = streetOf();
    return s === 'preflop' ? '—' : s.charAt(0).toUpperCase() + s.slice(1);
  }

  function deadCards() {
    return st.hero.concat(st.board);
  }

  function cardHtml(c, kind, idx, big) {
    const attrs = ' data-kind="' + kind + '" data-idx="' + idx + '"';
    if (c == null) {
      return '<button class="pf-card empty' + (big ? ' big' : '') + '"' + attrs + '>' +
        (kind === 'board' && idx >= 3 ? (idx === 3 ? 'T' : 'R') : '+') + '</button>';
    }
    const r = P.rankChar(P.rankOfCard(c));
    const suit = P.SUITS[P.suitOfCard(c)];
    return '<button class="pf-card filled' + (big ? ' big' : '') + ' suit-' + suit + '"' + attrs + '>' +
      '<b>' + r + '</b><span>' + P.SUIT_SYM[suit] + '</span></button>';
  }

  /* ------------------------------------------------------------------ cards */
  function renderCards() {
    // your hand: 2 slots
    let hero = '';
    for (let i = 0; i < 2; i++) hero += cardHtml(st.hero[i] == null ? null : st.hero[i], 'hero', i, true);
    $('#pf-hero-big').innerHTML = hero;

    // flop (0..2) / turn (3) / river (4)
    const flop = [0, 1, 2].map((i) => cardHtml(st.board[i] == null ? null : st.board[i], 'board', i, true)).join('');
    const turn = cardHtml(st.board[3] == null ? null : st.board[3], 'board', 3, true);
    const river = cardHtml(st.board[4] == null ? null : st.board[4], 'board', 4, true);
    $('#pf-flop').innerHTML = flop;
    $('#pf-turn').innerHTML = turn;
    $('#pf-river').innerHTML = river;

    UI.$$('.pf-slotrow .pf-card').forEach((el) => {
      el.onclick = () => {
        const kind = el.getAttribute('data-kind');
        const idx = parseInt(el.getAttribute('data-idx'), 10);
        if (kind === 'board' && idx > st.board.length) {
          UI.toast('Pick the ' + (idx <= 2 ? 'flop' : idx === 3 ? 'turn' : 'river') + ' in order — slot ' + (idx + 1) + ' comes later.');
          return;
        }
        pickCard(kind, idx);
      };
    });
  }

  const SLOT_NAME = (kind, idx) => {
    if (kind === 'hero') return 'your hand';
    if (idx <= 2) return 'the flop';
    return idx === 3 ? 'the turn' : 'the river';
  };

  function pickCard(kind, idx) {
    const current = kind === 'hero' ? st.hero[idx] : st.board[idx];
    const used = new Set(deadCards());
    if (current != null) used.delete(current);

    let html = '<h2>Pick ' + SLOT_NAME(kind, idx) + '</h2>' +
      '<p>Click a card to put it in that slot. Cards already in play are faded.</p><div class="pf-deck">';
    for (let s = 0; s < 4; s++) {
      for (let i = 0; i < 13; i++) {
        const c = i * 4 + s;
        const suit = P.SUITS[s];
        const taken = used.has(c);
        html += '<button class="pf-deck-card suit-' + suit + '" data-c="' + c + '"' + (taken ? ' disabled' : '') + '>' +
          P.rankChar(i + 2) + P.SUIT_SYM[suit] + '</button>';
      }
    }
    html += '</div><div class="row"><button class="ghost-btn" data-close>Cancel</button>' +
      '<button class="ghost-btn" data-clear>Clear</button></div>';

    UI.modal(html, {
      onMount: (box) => {
        box.querySelectorAll('.pf-deck-card').forEach((btn) => {
          btn.onclick = () => {
            const c = parseInt(btn.getAttribute('data-c'), 10);
            if (kind === 'hero') {
              st.hero[idx] = c;
              if (st.hero.length < 2) st.hero = st.hero.slice(0, idx).concat([c]);
            } else if (idx < st.board.length) {
              const next = st.board.slice();
              next[idx] = c;
              st.board = next;
            } else {
              st.board = st.board.concat([c]);
            }
            UI.closeModal();
            compute();
          };
        });
        const clear = box.querySelector('[data-clear]');
        if (clear) clear.onclick = () => {
          if (kind === 'hero') st.hero = [];
          else st.board = st.board.slice(0, idx);
          st.rows = [];
          UI.closeModal();
          compute();
        };
      },
    });
  }

  /* ---------------------------------------------------------------- equities */
  function compute() {
    renderCards();
    renderStreets();
    if (st.hero.length < 2) {
      st.eq = null;
      renderAnalysis(null);
      return;
    }
    const dead = deadCards();
    const combos = PF.expandRange(openerRange(), dead);
    const token = ++st.token;
    st.busy = true;
    $('#pf-status').textContent = 'Computing…';

    setTimeout(() => {
      if (token !== st.token) return;
      const res = combos.length && st.board.length <= 5
        ? PF.equityVsRange(st.hero, combos, st.board, { samples: st.samples })
        : null;
      if (token !== st.token) return;
      st.busy = false;
      st.eq = res;
      $('#pf-status').textContent = res
        ? res.samples.toLocaleString() + ' runouts · ' + res.combos + ' villain combos'
        : 'no villain combos left';
      renderAnalysis(res);
      recordStreet();
    }, 10);
  }

  function recordStreet() {
    const street = streetOf();
    if (street === 'preflop') return;
    const label = street.charAt(0).toUpperCase() + street.slice(1);
    const idx = STREETS.indexOf(label);
    st.rows[idx] = {
      street: label,
      board: PF.toStr(st.board),
      pot: st.pot,
      toCall: st.toCall,
      eq: st.eq ? st.eq.eq : null,
    };
    renderHistory();
  }

  /* ----------------------------------------------------------------- render */
  function renderStreets() {
    const cur = streetOf();
    const tabs = STREETS.map((name, i) => {
      const done = st.board.length >= (i === 0 ? 3 : i === 1 ? 4 : 5);
      const on = (cur === name.toLowerCase());
      return '<button class="pf-street' + (on ? ' on' : '') + (done ? ' done' : '') + '" data-street="' + i + '">' +
        name + '<span>' + (done ? '✓' : '·') + '</span></button>';
    }).join('');
    $('#pf-streets').innerHTML = tabs;
    const nextBtn = $('#pf-next');
    if (st.board.length < 3) nextBtn.textContent = 'Deal flop';
    else if (st.board.length === 3) nextBtn.textContent = 'Deal turn';
    else if (st.board.length === 4) nextBtn.textContent = 'Deal river';
    else { nextBtn.textContent = 'New hand'; }
    $('#pf-street-now').textContent = streetLabel();
  }

  function renderAnalysis(res) {
    const box = $('#pf-advice');
    const hand = st.hero.length === 2 && st.board.length >= 3 ? PF.madeHand(st.hero, st.board) : null;
    const drawList = hand ? PF.draws(st.hero, st.board) : [];
    const tex = PF.texture(st.board);

    // made hand line
    $('#pf-handline').innerHTML = hand
      ? '<b>' + UI.esc(hand.name) + '</b>' + (hand.detail ? ' <span class="muted">' + UI.esc(hand.detail) + '</span>' : '')
      : '<span class="muted">Pick two cards and a flop to see the hand.</span>';

    // tags: texture + draws
    const tags = [];
    tex.tags.forEach((t) => tags.push('<span class="pf-tag">' + UI.esc(t) + '</span>'));
    drawList.forEach((d) => tags.push('<span class="pf-tag draw">' + UI.esc(d) + '</span>'));
    if (drawList.length) {
      const outs = PF.drawOuts(drawList);
      if (outs > 0) tags.push('<span class="pf-tag outs">' + outs + ' outs</span>');
    }
    $('#pf-tags').innerHTML = tags.join('');

    if (!res) {
      $('#pf-eqbar').innerHTML = '';
      box.innerHTML = '<div class="adv-empty">No equity yet — deal a hand and a flop.</div>';
      return;
    }

    const eq = res.eq;
    const od = PF.potOdds(st.pot, st.toCall);
    const spr = PF.spr(st.pot, st.stack);
    const adv = PF.advice({
      eq,
      pot: st.pot,
      toCall: st.toCall,
      street: streetOf(),
      draws: drawList,
      texture: tex,
      position: isIp() ? 'ip' : 'oop',
      spr,
      stack: st.stack,
      samples: res.samples,
    });

    // equity bar: hero equity vs required equity marker
    const pctEq = Math.max(0, Math.min(1, eq));
    const marker = od.required > 0
      ? '<i class="pf-need" style="left:' + (od.required * 100).toFixed(1) + '%" title="price"></i>'
      : '';
    $('#pf-eqbar').innerHTML =
      '<div class="pf-eq-top"><span>Equity vs ' + UI.esc(spotParts().opener + ' open range') + '</span>' +
      '<b>' + (eq * 100).toFixed(1) + '%</b></div>' +
      '<div class="pf-eq-track"><div class="pf-eq-fill" style="width:' + (pctEq * 100).toFixed(1) + '%"></div>' + marker + '</div>' +
      '<div class="pf-eq-foot">' +
      '<span>pot ' + st.pot.toFixed(1) + 'bb</span>' +
      '<span>to call ' + st.toCall.toFixed(1) + 'bb</span>' +
      (od.required > 0 ? '<span>price ' + (od.required * 100).toFixed(1) + '%</span>' : '') +
      '<span>SPR ' + spr.toFixed(1) + '</span>' +
      '</div>';

    box.innerHTML =
      '<div class="adv-head ' + adv.tone + '"><span class="adv-dot"></span><b>' + UI.esc(adv.label) + '</b>' +
      '<span class="muted">' + (isIp() ? 'in position' : 'out of position') + ' · ' + streetLabel() + '</span></div>' +
      '<ul class="adv-why">' + adv.why.map((w) => '<li>' + UI.esc(w) + '</li>').join('') + '</ul>';
  }

  function renderHistory() {
    const rows = st.rows.filter(Boolean);
    if (!rows.length) {
      $('#pf-history').innerHTML = '<tr><td class="muted">No streets played yet.</td></tr>';
      return;
    }
    $('#pf-history').innerHTML =
      '<tr><th>Street</th><th>Board</th><th>Pot</th><th>Equity</th></tr>' +
      rows.map((r) => '<tr><td class="name">' + UI.esc(r.street) + '</td><td class="mono">' + UI.esc(r.board) +
        '</td><td class="mono">' + r.pot.toFixed(1) + '</td><td class="mono">' +
        (r.eq == null ? '—' : (r.eq * 100).toFixed(1) + '%') + '</td></tr>').join('');
  }

  /* ---------------------------------------------------------------- actions */
  function dealHand() {
    const range = heroRange();
    const combo = PF.sampleCombo(range, st.board, Math.random);
    if (!combo) { UI.toast('This spot has no calling range.'); return; }
    st.hero = combo;
    st.board = [];
    st.rows = [];
    const node = M.node(st.spot);
    st.pot = Math.round((node.pot + (node.toCall || 0)) * 10) / 10;
    st.toCall = 0;
    st.stack = Math.round((M.GAME.effStack - (node.toCall || 0)) * 10) / 10;
    $('#pf-pot').value = st.pot;
    $('#pf-tocall').value = 0;
    $('#pf-stack').value = st.stack;
    compute();
  }

  function dealNext() {
    if (st.board.length >= 5) { dealHand(); return; }
    const target = st.board.length < 3 ? 3 : st.board.length + 1;
    st.board = PF.dealBoard(st.board, target, Math.random);
    if (st.toCall > 0) { st.pot = Math.round((st.pot + st.toCall * 2) * 10) / 10; st.toCall = 0; }
    $('#pf-pot').value = st.pot;
    $('#pf-tocall').value = 0;
    compute();
  }

  function villainBet(frac) {
    const bet = Math.round(st.pot * frac * 10) / 10;
    st.toCall = bet;
    st.pot = Math.round((st.pot + bet) * 10) / 10;
    $('#pf-pot').value = st.pot;
    $('#pf-tocall').value = st.toCall;
    compute();
  }

  function callBet() {
    if (!st.toCall) return;
    st.pot = Math.round((st.pot + st.toCall * 2) * 10) / 10;
    st.toCall = 0;
    $('#pf-pot').value = st.pot;
    $('#pf-tocall').value = 0;
    compute();
  }

  function heroBet(frac) {
    const bet = Math.round(st.pot * frac * 10) / 10;
    st.pot = Math.round((st.pot + bet) * 10) / 10;
    st.toCall = 0;
    $('#pf-pot').value = st.pot;
    $('#pf-tocall').value = 0;
    compute();
  }

  /* ------------------------------------------------------------------- mount */
  function mount() {
    const sel = $('#pf-spot');
    fillSpots(sel, null);
    sel.onchange = () => { st.spot = sel.value; dealHand(); };

    $('#pf-deal').onclick = dealHand;
    $('#pf-reset').onclick = () => { st.board = []; st.rows = []; compute(); };
    $('#pf-next').onclick = dealNext;
    $('#pf-pick-hero').onclick = () => pickCard('hero', st.hero.length >= 2 ? 0 : st.hero.length);
    $('#pf-pick-board').onclick = () => pickCard('board', Math.min(st.board.length, 4));

    ['pot', 'tocall', 'stack'].forEach((k) => {
      const el = $('#pf-' + (k === 'tocall' ? 'tocall' : k));
      el.oninput = () => {
        st[k === 'tocall' ? 'toCall' : k] = parseFloat(el.value) || 0;
        compute();
      };
    });

    $('#pf-b33').onclick = () => villainBet(0.33);
    $('#pf-b50').onclick = () => villainBet(0.5);
    $('#pf-b75').onclick = () => villainBet(0.75);
    $('#pf-b100').onclick = () => villainBet(1);
    $('#pf-call').onclick = callBet;
    $('#pf-h33').onclick = () => heroBet(0.33);
    $('#pf-h66').onclick = () => heroBet(0.66);

    dealHand();
  }

  function fillSpots(sel, keep) {
    const wanted = spots();
    sel.innerHTML = wanted.map((id) =>
      '<option value="' + id + '">' + UI.esc(spotLabel(id)) + '</option>').join('');
    st.spot = (keep && wanted.indexOf(keep) >= 0) ? keep : wanted[0];
    sel.value = st.spot;
    pfGame = M.gameId();
  }

  let pfGame = null;
  function onShow() {
    const sel = $('#pf-spot');
    if (!sel) return;
    // the spot list belongs to the active game
    if (pfGame !== M.gameId()) {
      fillSpots(sel, st.spot);
      st.rows = [];
      dealHand();
    }
  }

  global.ViewPostflop = { mount, onShow, state: st, dealHand, dealNext, compute };
})(typeof window !== 'undefined' ? window : globalThis);
