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
    renderSolvePanel();
    if (st.hero.length < 2) {
      st.eq = null;
      renderAnalysis(null);
      computeGrid();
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
      computeGrid();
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

  /* --------------------------------------------------------- imported solves */
  // One imported solver result can be attached to each board. The grid then draws
  // the solver's own mixes instead of the model's, and the panel above the matrix
  // lists the action frequencies of the whole range (Peak's left-hand list).
  const SV = global.Solver;

  function boardKey() {
    return st.board.length >= 3 ? M.gameId() + '|' + PF.toStr(st.board) : '';
  }

  function activeSolve() {
    const k = boardKey();
    if (!k || !SV) return null;
    const found = S.solve(k);
    return found && found.strategy ? found : null;
  }

  function clearActiveSolve() {
    const k = boardKey();
    if (k) S.clearSolve(k);
    grid.key = '';
    grid.data = null;
    compute();
  }

  function sizeLabel(a, solve) {
    if (a.size == null) return '';
    const pot = solve.pot || st.pot;
    if (!pot) return ' (' + a.size + ')';
    return ' (' + Math.round((a.size / pot) * 100) + '% pot)';
  }

  function renderSolvePanel() {
    const box = $('#pf-solvepanel');
    if (!box) return;
    const solve = activeSolve();
    if (!solve) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    const rows = SV.actionFrequencies(solve);
    const hands = Object.keys(solve.strategy).length;
    let html = '<div class="sv-head"><span class="sv-tag">SOLVER</span>' +
      '<b>' + UI.esc(solve.source || 'imported') + '</b>' +
      '<span class="muted">' + UI.esc(PF.toStr(st.board)) + ' · ' + hands + ' hands' +
      (solve.spot ? ' · ' + UI.esc(solve.spot) : '') + '</span>' +
      '<button class="mini-btn sv-clear" id="pf-solvecx">Remove</button></div>' +
      '<div class="sv-rows">';
    rows.forEach((a) => {
      const w = Math.max(0, Math.min(1, a.freq || 0));
      html += '<div class="sv-row"><span class="sv-name">' + UI.esc(a.name) + UI.esc(sizeLabel(a, solve)) + '</span>' +
        '<span class="sv-track"><i class="sv-fill sv-' + UI.esc(a.id) + '" style="width:' + (w * 100).toFixed(1) + '%"></i></span>' +
        '<b class="sv-pct">' + (w * 100).toFixed(1) + '%</b></div>';
    });
    html += '</div><div class="sv-note muted">mix from the file · equity numbers are pGTO Monte-Carlo</div>';
    box.innerHTML = html;
    const cx = $('#pf-solvecx');
    if (cx) cx.onclick = clearActiveSolve;
  }

  function solverRow(cls, mix, villain) {
    const combos = P.combosOf(cls).filter((c) => !usedCard(c[0]) && !usedCard(c[1]));
    if (!combos.length) return null;
    let sum = 0, n = 0;
    for (const pair of combos.slice(0, 4)) {
      const r = PF.equityVsRange([pair[0], pair[1]], villain, st.board, { samples: 90 });
      if (r) { sum += r.eq; n++; }
    }
    if (!n) return null;
    return { eq: sum / n, mix, ev: null };
  }

  function computeSolverGrid(solve) {
    const key = 'sv|' + boardKey() + '|' + (solve.ts || 0) + '|' + st.samples;
    if (grid.key === key && grid.data) { renderGrid(); return; }
    if (!solve || !Object.keys(solve.strategy).length) return;
    const token = ++grid.token;
    const villain = PF.expandRange(openerRange(), st.board.concat(st.hero));
    const classes = Object.keys(solve.strategy);
    const out = {};
    let i = 0;
    grid.data = null;
    grid.source = 'solver';
    $('#pf-matrix').innerHTML = '';
    const step = () => {
      if (token !== grid.token) return;
      const t0 = Date.now();
      while (i < classes.length && Date.now() - t0 < 14) {
        const row = solverRow(classes[i], solve.strategy[classes[i]], villain);
        if (row) out[classes[i]] = row;
        i++;
      }
      $('#pf-mstatus').textContent = 'solver · ' + Math.round((i / classes.length) * 100) + '%';
      if (i < classes.length) setTimeout(step, 0);
      else {
        grid.data = out;
        grid.key = key;
        renderGrid();
      }
    };
    step();
  }

  // a document may carry the board it was solved on
  function applySolveBoard(solve) {
    if (!solve || !solve.board || solve.board.length < 6) return false;
    let cards = null;
    try { cards = PF.cards(solve.board).slice(0, 5); } catch (e) { cards = null; }
    if (!cards || cards.length < 3) return false;
    st.board = cards;
    st.hero = st.hero.filter((c) => cards.indexOf(c) < 0);
    if (st.hero.length < 2) st.hero = [];
    return true;
  }

  // a document may name its spot ("BTN|BB") — use it when this game has that node
  function activeSpotFor(solve) {
    if (!solve || !solve.spot) return null;
    const id = 'vs:' + String(solve.spot).replace('|', ':');
    if (!M.GAME.nodes[id]) return null;
    const sel = $('#pf-spot');
    st.spot = id;
    if (sel) sel.value = id;
    return id;
  }

  function openSolveModal() {
    const body =
      '<div class="sv-modal">' +
      '<p class="muted">Paste a solver result or pick the file. Supported: <b>TexasSolver</b> output ' +
      '(<code>dump_result output_result.json</code>) and the pGTO JSON format. Everything is parsed on this ' +
      'device — nothing is uploaded.</p>' +
      '<p class="sv-help muted">TexasSolver console: <code>set_dump_rounds 2</code>, solve, then ' +
      '<code>dump_result out.json</code>. Any export with an <code>actions</code> list and a ' +
      '<code>strategy</code> map works.</p>' +
      '<div class="sv-file"><input type="file" id="sv-file" accept=".json,application/json" />' +
      '<span class="muted" id="sv-fname">no file chosen</span></div>' +
      '<textarea id="sv-text" spellcheck="false" placeholder="Paste the solver JSON here (or choose a file above)"></textarea>' +
      '<div class="sv-err" id="sv-err"></div>' +
      '<div class="sv-foot"><span class="muted">' + (st.board.length >= 3
        ? 'Attaches to <b>' + UI.esc(PF.toStr(st.board)) + '</b> · ' + streetLabel()
        : 'No board on screen — a file without a board needs a flop first') + '</span>' +
      '<span class="sv-btns"><button class="chip" data-close>Cancel</button>' +
      '<button class="chip on" id="sv-load">Load</button></span></div>' +
      '</div>';

    UI.modal(body, {
      onMount(box) {
        const text = box.querySelector('#sv-text');
        const err = box.querySelector('#sv-err');
        const file = box.querySelector('#sv-file');
        file.onchange = () => {
          const f = file.files && file.files[0];
          if (!f) return;
          box.querySelector('#sv-fname').textContent = f.name + ' · ' + Math.round(f.size / 102.4) / 10 + ' kb';
          const reader = new FileReader();
          reader.onload = () => { text.value = String(reader.result || ''); };
          reader.onerror = () => { err.textContent = 'could not read that file'; };
          reader.readAsText(f);
        };
        box.querySelector('#sv-load').onclick = () => {
          err.textContent = '';
          let solve;
          try { solve = SV.parse(text.value); } catch (e) { err.textContent = e.message; return; }
          // a document can carry its own board / spot: follow it
          applySolveBoard(solve);
          if (st.board.length < 3) {
            err.textContent = 'This file has no board — deal a flop first, then load it again so the ' +
              'result attaches to that board.';
            return;
          }
          activeSpotFor(solve);
          S.setSolve(boardKey(), solve);
          grid.key = '';
          UI.closeModal();
          UI.toast('Solver loaded · ' + PF.toStr(st.board));
          compute();
        };
      },
    });
    const ta = document.getElementById('sv-text');
    if (ta) setTimeout(() => ta.focus(), 30);
  }

  /* ------------------------------------------------------------ board grid */
  const grid = { mode: 'strategy', data: null, key: '', token: 0, source: 'model' };

  function usedCard(c) { return st.hero.indexOf(c) >= 0 || st.board.indexOf(c) >= 0; }

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }

  function modelMix(eq) {
    const od = PF.potOdds(st.pot, st.toCall);
    if (st.toCall > 0) {
      const raiseW = clamp01((eq - 0.60) / 0.22) * 0.75;
      const callW = clamp01((eq - od.required * 0.92) / 0.16) * (1 - raiseW);
      const foldW = clamp01(1 - raiseW - callW);
      return { r: raiseW, c: callW, f: foldW };
    }
    const betW = clamp01((eq - 0.50) / 0.20);
    return { r: betW, x: 1 - betW };
  }

  function modelEv(eq, mix) {
    const foldEq = 0.45;
    const bet = st.pot * 0.6;
    const evBet = foldEq * st.pot + (1 - foldEq) * (eq * (st.pot + 2 * bet) - bet);
    const evCheck = eq * st.pot * 0.92;
    if (st.toCall > 0) {
      const evCall = eq * (st.pot + st.toCall) - st.toCall;
      return { r: Math.max(evBet, evCall) + 0.4, c: evCall, f: 0, __best: Math.max(evCall, evBet + 0.4, 0) };
    }
    void mix;
    return { r: evBet, x: evCheck, __best: Math.max(evBet, evCheck) };
  }

  function gridRow(cls, villain) {
    const combos = P.combosOf(cls).filter((c) => !usedCard(c[0]) && !usedCard(c[1]));
    if (!combos.length) return null;
    let sum = 0, n = 0;
    for (const pair of combos.slice(0, 4)) {
      const r = PF.equityVsRange([pair[0], pair[1]], villain, st.board, { samples: 90 });
      if (r) { sum += r.eq; n++; }
    }
    if (!n) return null;
    const eq = sum / n;
    const mix = modelMix(eq);
    return { eq, mix, ev: modelEv(eq, mix) };
  }

  function computeGrid() {
    const key = M.gameId() + '|' + st.spot + '|' + PF.toStr(st.board) + '|' + st.pot + '|' + st.toCall;
    if (grid.key === key && grid.data) { renderGrid(); return; }
    if (st.board.length < 3) {
      grid.data = null;
      $('#pf-matrix').innerHTML = '';
      $('#pf-mstatus').textContent = 'deal a flop';
      return;
    }
    const solve = activeSolve();
    if (solve) { computeSolverGrid(solve); return; }
    const token = ++grid.token;
    grid.source = 'model';
    const villain = PF.expandRange(openerRange(), st.board.concat(st.hero));
    const classes = Object.keys(heroRange());
    const out = {};
    let i = 0;
    grid.data = null;
    $('#pf-matrix').innerHTML = '';
    const step = () => {
      if (token !== grid.token) return;
      const t0 = Date.now();
      while (i < classes.length && Date.now() - t0 < 14) {
        const row = gridRow(classes[i], villain);
        if (row) out[classes[i]] = row;
        i++;
      }
      $('#pf-mstatus').textContent = 'computing ' + Math.round((i / classes.length) * 100) + '%';
      if (i < classes.length) setTimeout(step, 0);
      else {
        grid.data = out;
        grid.key = key;
        renderGrid();
      }
    };
    step();
  }

  function renderGrid() {
    const el = $('#pf-matrix');
    if (!grid.data) {
      el.innerHTML = '';
      return;
    }
    const n = Object.keys(grid.data).length;
    const solver = activeSolve();
    $('#pf-mstatus').textContent = solver
      ? (grid.mode === 'ev' ? 'solver · no EV in this file' : 'solver · ' + n + ' hands')
      : n + ' hands · ' + (st.samples).toLocaleString() + ' runouts/hand';

    const eqMap = {};
    const evRows = {};
    for (const h in grid.data) {
      eqMap[h] = { eq: grid.data[h].eq };
      evRows[h] = grid.data[h].ev;
    }
    UI.renderMatrix(el, {
      mode: grid.mode,
      mixOf: (h) => (grid.data[h] ? grid.data[h].mix : { f: 1 }),
      skip: (h) => !grid.data[h],
      eqMap,
      evRows,
      evMin: -1,
      evMax: Math.max(st.pot, 1),
      onClick: (hand) => {
        if (!grid.data[hand]) return;
        const combo = P.combosOf(hand).filter((c) => !usedCard(c[0]) && !usedCard(c[1]))[0];
        if (!combo) return;
        st.hero = combo;
        compute();
      },
      onHover: (hand) => {
        const row = grid.data[hand];
        if (!row) { UI.hideTooltip(); return; }
        const bits = Object.keys(row.mix).filter((k) => row.mix[k] > 0.01)
          .map((k) => (M.ACTION_NAME[k] || k) + ' ' + Math.round(row.mix[k] * 100) + '%').join(' · ');
        const tail = row.ev
          ? '<span class="muted">best EV ' + row.ev.__best.toFixed(2) + ' bb</span>'
          : '<span class="muted">solver mix</span>';
        UI.tooltip('<b>' + UI.esc(hand) + '</b> · equity ' + (row.eq * 100).toFixed(1) + '%<br>' +
          bits + '<br>' + tail, 0, 0);
      },
      onLeave: () => UI.hideTooltip(),
    });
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
    const loadBtn = $('#pf-loadsolve');
    if (loadBtn) loadBtn.onclick = openSolveModal;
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

    UI.$$('#pf-mtabs button').forEach((b) => {
      b.onclick = () => {
        grid.mode = b.getAttribute('data-m');
        UI.$$('#pf-mtabs button').forEach((x) => x.classList.toggle('on', x === b));
        renderGrid();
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

  // the most instructive default: the widest defending range (usually BB vs BTN)
  function defaultSpot(list) {
    let best = list[0], bestW = -1;
    for (const id of list) {
      const node = M.node(id);
      let w = 0;
      for (const h in node.strat) w += (node.strat[h].c || 0) * P.comboCount(h);
      if (w > bestW) { bestW = w; best = id; }
    }
    return best;
  }

  function fillSpots(sel, keep) {
    const wanted = spots();
    sel.innerHTML = wanted.map((id) =>
      '<option value="' + id + '">' + UI.esc(spotLabel(id)) + '</option>').join('');
    st.spot = (keep && wanted.indexOf(keep) >= 0) ? keep : defaultSpot(wanted);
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
