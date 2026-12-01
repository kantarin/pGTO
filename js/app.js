/* pGTO — router, shell, settings */
(function (global) {
  'use strict';
  const M = global.Model;
  const S = global.Store;
  const UI = global.UI;
  const $ = UI.$;

  const ROUTES = ['library', 'strategy', 'postflop', 'trainer', 'drills', 'play', 'leaks'];
  const mounted = {};
  let route = null;

  function showScreen(name) {
    ROUTES.forEach((r) => {
      const el = document.getElementById('screen-' + r);
      if (el) el.hidden = r !== name;
    });
    UI.$$('#nav .navbtn').forEach((b) => b.classList.toggle('on', b.getAttribute('data-route') === name));
  }

  function mountView(name) {
    if (mounted[name]) return;
    mounted[name] = true;
    const view = {
      library: global.ViewLibrary,
      strategy: global.ViewStrategy,
      postflop: global.ViewPostflop,
      trainer: global.ViewTrainer,
      drills: global.ViewDrills,
      play: global.ViewPlay,
      leaks: global.ViewLeaks,
    }[name];
    if (view && view.mount) view.mount();
  }

  function go(name, arg, push) {
    if (ROUTES.indexOf(name) < 0) name = 'strategy';
    route = name;
    if (push !== false) {
      const hash = '#/' + name + (arg ? '/' + encodeURIComponent(arg) : '');
      if (location.hash !== hash) {
        try { history.replaceState(null, '', hash); } catch (e) { location.hash = hash; }
      }
    }
    showScreen(name);
    mountView(name);
    if (name === 'strategy') {
      if (arg) global.ViewStrategy.open(arg);
      else global.ViewStrategy.refresh();
    }
    if (name === 'library') global.ViewLibrary.render();
    if (name === 'leaks') global.ViewLeaks.render();
    if (name === 'postflop' && global.ViewPostflop.onShow) global.ViewPostflop.onShow();
    if (name === 'trainer' && global.ViewTrainer.onShow) global.ViewTrainer.onShow();
    if (name === 'drills' && global.ViewDrills.onShow) global.ViewDrills.onShow();
    if (name === 'play' && global.ViewPlay.onShow) global.ViewPlay.onShow();
    refreshHeader();
  }

  function parseHash() {
    const raw = (location.hash || '').replace(/^#\/?/, '');
    if (!raw) return { name: 'strategy' };
    const parts = raw.split('/');
    return { name: parts[0], arg: parts[1] ? decodeURIComponent(parts[1]) : null };
  }

  function refreshHeader() {
    const st = S.stats();
    $('#hdr-streak').textContent = st.streak || 0;
    $('#hdr-acc').textContent = st.accuracy == null ? '—' : Math.round(st.accuracy * 100) + '%';
    const dr = (S.state().drills || []);
    const avgF1 = dr.length ? Math.round((dr.reduce((s, d) => s + d.f1, 0) / dr.length) * 100) : null;
    $('#foot-right').textContent = M.GAME.name + ' · ' + M.GAME.effStack + 'bb · ' + st.total + ' hands trained' + (avgF1 != null ? ' · drill F1 ' + avgF1 + '%' : '') +
      ' · ' + (S.canPersist() ? 'saved locally' : 'memory only (storage blocked)');
  }

  /* ---------------------------------------------------------------- settings */
  function openSettings() {
    const s = S.settings();
    const html =
      '<h2>Settings &amp; data</h2>' +
      '<p>Everything runs in this browser tab. Charts, edits and history live in localStorage — no account, no network calls.</p>' +
      '<label>Equity samples per hand (higher = tighter, slower)</label>' +
      '<input type="number" id="set-samples" min="500" max="20000" step="500" value="' + s.samples + '">' +
      '<label>EV model — villain folds to your raise <b id="fe-val">' + Math.round(s.foldEquity * 100) + '%</b></label>' +
      '<input type="range" id="set-fold" min="0" max="0.95" step="0.05" value="' + s.foldEquity + '" style="width:100%">' +
      '<label>Equity realisation — in position / out of position</label>' +
      '<div style="display:flex;gap:10px">' +
      '<input type="number" id="set-rip" min="0.5" max="1" step="0.01" value="' + s.realizationIp + '">' +
      '<input type="number" id="set-roop" min="0.5" max="1" step="0.01" value="' + s.realizationOop + '">' +
      '</div>' +
      '<div class="row"><button class="ghost-btn" data-close>Close</button>' +
      '<button class="primary-btn" id="set-save">Save settings</button></div>' +
      '<h2 style="margin-top:22px">Backup</h2>' +
      '<p>Your edits and history as JSON. Keep a copy if you reinstall the browser.</p>' +
      '<textarea id="backup-text" spellcheck="false">' + UI.esc(S.exportAll()) + '</textarea>' +
      '<div class="row">' +
      '<button class="ghost-btn" id="btn-download">Download file</button>' +
      '<button class="ghost-btn" id="btn-import">Import from box</button>' +
      '</div>' +
      '<div class="row"><button class="ghost-btn" style="border-color:#7a2b2f;color:#ff8c8f" id="btn-nuke">Reset everything</button></div>';

    const box = UI.modal(html, {
      onMount: (el) => {
        el.querySelector('#set-fold').oninput = (ev) => {
          el.querySelector('#fe-val').textContent = Math.round(ev.target.value * 100) + '%';
        };
        el.querySelector('#set-save').onclick = () => {
          S.setSetting('samples', Math.max(500, Math.min(20000, +el.querySelector('#set-samples').value || 3000)));
          S.setSetting('foldEquity', +el.querySelector('#set-fold').value || 0.55);
          S.setSetting('realizationIp', Math.max(0.5, Math.min(1, +el.querySelector('#set-rip').value || 0.95)));
          S.setSetting('realizationOop', Math.max(0.5, Math.min(1, +el.querySelector('#set-roop').value || 0.86)));
          M.invalidate();
          if (global.ViewStrategy) global.ViewStrategy.open(global.ViewStrategy.currentNode());
          UI.closeModal();
          UI.toast('Settings saved.');
        };
        el.querySelector('#btn-download').onclick = () => {
          const blob = new Blob([S.exportAll()], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'pgto-backup-' + new Date().toISOString().slice(0, 10) + '.json';
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        };
        el.querySelector('#btn-import').onclick = () => {
          try {
            S.importAll(el.querySelector('#backup-text').value);
            UI.closeModal();
            UI.toast('Imported.');
            global.location.reload();
          } catch (e) {
            UI.toast('Import failed: ' + e.message);
          }
        };
        el.querySelector('#btn-nuke').onclick = () => {
          if (!confirm('Delete all pGTO data in this browser (charts edits, history, settings)?')) return;
          S.resetAll();
          global.location.reload();
        };
      },
    });
    return box;
  }

  function openHelp() {
    UI.modal(
      '<h2>About this build</h2>' +
      '<p><b>pGTO</b> is a private, offline preflop explorer + trainer, inspired by the layout of Peak GTO. ' +
      'It opens straight from disk and never talks to a server.</p>' +
      '<p>Two games ship with it: <b>cash 6-max, 100bb, no ante</b> (default) and <b>MTT 8-max, 40bb, 12.5% ante</b>. ' +
      'Switch with <b>⇄ Change game</b> on the left; each game keeps its own spot tree, its own saved edits and its own last-opened spot.</p>' +
      '<h2 style="margin-top:16px">Where the ranges come from</h2>' +
      '<p>Every spot carries a badge:</p>' +
      '<p><span class="badge authored">Authored chart</span> — open (RFI) ranges written by hand for this build (one set per game: cash 6-max 100bb and MTT 8-max 40bb).</p>' +
      '<p><span class="badge modeled">Modeled</span> — defence / 3-bet / 4-bet spots generated from the authored opens with an equity + playability model. ' +
      'They are shaped correctly but they are <b>not</b> solver output.</p>' +
      '<p><span class="badge user">Your edit</span> — you changed the range in the grid; it is saved locally and overrides the source.</p>' +
      '<h2 style="margin-top:16px">What is exact</h2>' +
      '<p>Card equity is real: a 7-card evaluator plus Monte Carlo simulation (a few thousand samples per hand, seeded so results are reproducible). ' +
      'The EV tab is a documented model — fold equity and realisation are yours to set in ⚙.</p>' +
      '<h2 style="margin-top:16px">Postflop</h2>' +
      '<p>The <b>Postflop</b> screen plays a hand out street by street. On every board it computes your real equity ' +
      'against the opening range with the same Monte-Carlo engine (flop, turn and river are all exact runouts), then shows ' +
      'pot odds, SPR, your made hand, your draws and the line the teaching model prefers.</p>' +
      '<h2 style="margin-top:16px">What is not here</h2>' +
      '<p>No solver: no bet-size tree, no range-vs-range equilibrium, no multiway. The postflop advice is a documented ' +
      'heuristic (NOTES.md §7) built on top of exact equity — it tells you what a solid human line looks like, not what PioSOLVER would bet.</p>' +
      '<div class="row"><button class="primary-btn" data-close>Got it</button></div>'
    );
  }

  /* -------------------------------------------------------------------- boot */
  function boot() {
    // restore the last game before any view mounts
    const savedGame = S.settings().gameId;
    if (savedGame && global.Charts.game(savedGame)) global.Charts.setGame(savedGame);

    UI.$$('#nav .navbtn').forEach((b) => {
      b.onclick = () => go(b.getAttribute('data-route'));
    });
    $('#btn-settings').onclick = openSettings;
    $('#btn-help').onclick = openHelp;

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') UI.closeModal();
    });
    global.addEventListener('hashchange', () => {
      const r = parseHash();
      if (r.name !== route) go(r.name, r.arg, false);
    });

    const r = parseHash();
    go(r.name, r.arg, false);
    refreshHeader();
  }

  global.App = {
    go, goStrategy: (id) => go('strategy', id), refreshHeader, openSettings, openHelp,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof window !== 'undefined' ? window : globalThis);
