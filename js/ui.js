/* pGTO — shared UI primitives: matrix renderer, tooltip, modal, toast */
(function (global) {
  'use strict';
  const P = global.PokerCore;
  const M = global.Model;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function pct(x, d) {
    const v = (x == null || isNaN(x)) ? 0 : x * 100;
    return v.toFixed(d == null ? (v < 1 ? 2 : 1) : d) + '%';
  }
  function bb(x, d) {
    if (x == null || isNaN(x)) return '—';
    const v = x.toFixed(d == null ? 2 : d);
    return (x > 0 ? '+' : '') + v;
  }
  function comboCount(hand) { return P.comboCount(hand); }

  const ORDER = ['r', 'c', 'x', 'f'];
  function orderedMix(mix) {
    const out = [];
    for (const a of ORDER) if (mix[a] > 0.0005) out.push([a, mix[a]]);
    for (const a in mix) if (ORDER.indexOf(a) < 0 && mix[a] > 0.0005) out.push([a, mix[a]]);
    return out;
  }

  function mixBackground(mix) {
    const parts = orderedMix(mix);
    if (!parts.length) return '#1a1f24';
    if (parts.length === 1) return M.ACTION_COLOR[parts[0][0]];
    let acc = 0;
    const stops = [];
    for (let i = 0; i < parts.length; i++) {
      const c = M.ACTION_COLOR[parts[i][0]];
      const from = acc * 100;
      acc += parts[i][1];
      const to = Math.min(100, acc * 100);
      stops.push(c + ' ' + from.toFixed(1) + '% ' + to.toFixed(1) + '%');
    }
    return 'linear-gradient(135deg, ' + stops.join(', ') + ')';
  }

  function heatColor(v, lo, hi, midLow, midHigh) {
    // v in [lo, hi] -> color between blue / slate / green
    const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
    const c1 = midLow || [45, 74, 96];
    const c2 = midHigh || [61, 190, 120];
    const c = [0, 1, 2].map((i) => Math.round(c1[i] + (c2[i] - c1[i]) * t));
    return 'rgb(' + c.join(',') + ')';
  }

  /* ------------------------------------------------------------------ matrix */
  function renderMatrix(el, opts) {
    const o = opts || {};
    const nodeId = o.nodeId;
    const mode = o.mode || 'strategy';
    const sel = o.selected;
    const marks = o.marks || null;
    const eqMap = o.eqMap || null;
    const evRows = o.evRows || null;
    const editable = !!o.editable;
    const marked = o.marked || null; // for drills: {hand: true}

    // callers may supply their own strategy source (postflop grid, drills …)
    const mixAt = o.mixOf || ((h) => M.mixOf(nodeId, h));
    const skip = o.skip || null;

    let html = '';
    for (let i = 0; i < 169; i++) {
      const hand = P.HAND_CLASSES[i];
      if (skip && skip(hand)) {
        html += '<div class="cell dim" data-h="' + esc(hand) + '" data-tip="' + esc(hand) + ' · not in range" style="background:#151a1f">' +
          '<span class="corner">' + esc(hand) + '</span></div>';
        continue;
      }
      const mix = mixAt(hand) || { f: 1 };
      let bg = mode === 'blank' ? '#1b2025' : mixBackground(mix);
      let inner = esc(hand);
      let extraClass = '';
      let title = '';

      if (mode === 'ev' || mode === 'strategyev') {
        const row = evRows && evRows[hand];
        if (!row) {
          bg = '#1a1f24';
          inner = '<span class="corner">' + esc(hand) + '</span>';
        } else if (mode === 'ev') {
          const v = row.__best;
          bg = heatColor(v, o.evMin != null ? o.evMin : -2, o.evMax != null ? o.evMax : 4, [78, 45, 48], [47, 132, 92]);
          inner = '<span class="ev">' + (v > 0 ? '+' : '') + v.toFixed(2) + '</span><span class="corner">' + esc(hand) + '</span>';
          title = hand + ' · best EV ' + bb(v) + ' bb';
        } else {
          let mixEv = 0;
          for (const a in row) {
            if (a === '__best') continue;
            mixEv += row[a] * (mix[a] || 0);
          }
          const loss = row.__best - mixEv;
          bg = heatColor(mixEv, o.evMin != null ? o.evMin : -1, o.evMax != null ? o.evMax : 3, [78, 45, 48], [47, 132, 92]);
          inner = '<span class="ev">' + (mixEv > 0 ? '+' : '') + mixEv.toFixed(2) + '</span><span class="corner">' + esc(hand) + '</span>';
          title = hand + ' · chart EV ' + bb(mixEv) + ' bb · best ' + bb(row.__best) + ' · gives up ' + loss.toFixed(2);
        }
      } else if (mode === 'equity') {
        const e = eqMap && eqMap[hand] ? eqMap[hand].eq : null;
        if (e == null) { bg = '#1a1f24'; inner = '—'; }
        else {
          bg = heatColor(e, 0.32, 0.68, [52, 72, 92], [58, 176, 116]);
          inner = '<span class="ev">' + (e * 100).toFixed(0) + '%</span><span class="corner">' + esc(hand) + '</span>';
        }
        title = hand + ' · equity ' + (e == null ? 'n/a' : pct(e));
      }

      if (P.HAND_CLASSES[i][0] === P.HAND_CLASSES[i][1]) extraClass += ' pair';
      if (sel === hand) extraClass += ' sel';
      if (marked && marked[hand]) extraClass += ' mark';
      if (marks && marks[hand]) {
        extraClass += ' ' + marks[hand];
        bg = marks[hand] === 'ok' ? '#1e4531' : (marks[hand] === 'miss' ? '#472023' : '#463719');
      }
      if (o.dim && o.dim(hand)) extraClass += ' dim';

      const dataTitle = title || hand;
      html += '<div class="cell' + extraClass + '" data-h="' + esc(hand) + '" data-tip="' + esc(dataTitle) +
        '" style="background:' + bg + '">' + inner + '</div>';
    }
    el.innerHTML = html;

    if (!el.__wired) {
      el.__wired = true;
      el.addEventListener('click', (ev) => {
        const cell = ev.target.closest('.cell');
        if (!cell) return;
        const hand = cell.getAttribute('data-h');
        if (el.__onClick) el.__onClick(hand, ev);
      });
      el.addEventListener('mouseover', (ev) => {
        const cell = ev.target.closest('.cell');
        if (!cell) return;
        if (el.__onHover) el.__onHover(cell.getAttribute('data-h'), cell, ev);
      });
      el.addEventListener('mouseleave', () => { if (el.__onLeave) el.__onLeave(); });
    }
    el.__onClick = o.onClick || null;
    el.__onHover = o.onHover || null;
    el.__onLeave = o.onLeave || null;
  }

  function bestOf(row) {
    let best = -Infinity;
    for (const k in row) {
      if (k === '__best') continue;
      if (row[k] > best) best = row[k];
    }
    return best;
  }
  /* ----------------------------------------------------------------- tooltip */
  const tip = { el: null };
  function tooltip(html, x, y) {
    if (!tip.el) tip.el = document.getElementById('tooltip');
    const el = tip.el;
    if (!html) { el.hidden = true; return; }
    el.innerHTML = html;
    el.hidden = false;
    const r = el.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
    el.style.left = Math.max(4, left) + 'px';
    el.style.top = Math.max(4, top) + 'px';
  }
  function hideTooltip() { if (tip.el) tip.el.hidden = true; }

  /* ------------------------------------------------------------------- toast */
  let toastTimer = null;
  function toast(msg, ms) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms || 2600);
  }

  /* ------------------------------------------------------------------- modal */
  function modal(html, opts) {
    const back = document.getElementById('modal-back');
    const box = document.getElementById('modal');
    box.innerHTML = html;
    back.hidden = false;
    back.onclick = (ev) => {
      if (ev.target === back) closeModal();
    };
    const closer = box.querySelector('[data-close]');
    if (closer) closer.onclick = closeModal;
    if (opts && opts.onMount) opts.onMount(box);
    return box;
  }
  function closeModal() {
    document.getElementById('modal-back').hidden = true;
  }

  /* ------------------------------------------------------------------ pieces */
  function cardHtml(card) {
    return P.cardHtml(card);
  }
  function bigCard(card) {
    const r = P.rankChar(P.rankOfCard(card));
    const s = P.SUITS[P.suitOfCard(card)];
    return '<div class="pcard"><span class="suit-' + s + '">' + r + '</span><small>' + P.SUIT_NAME[s] + '</small></div>';
  }
  function comboLabel(a, b) {
    return P.cardHtml(a) + P.cardHtml(b);
  }

  function chip(label, on, cls) {
    return '<button class="chip' + (on ? ' on' : '') + (cls ? ' ' + cls : '') + '">' + esc(label) + '</button>';
  }

  global.UI = {
    $, $$, esc, pct, bb, comboCount, orderedMix, mixBackground, heatColor,
    renderMatrix, tooltip, hideTooltip, toast, modal, closeModal,
    cardHtml, bigCard, comboLabel, chip, bestOf,
  };
})(typeof window !== 'undefined' ? window : globalThis);
