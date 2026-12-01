/* Headless smoke test: boots index.html in jsdom and exercises every screen. */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
let failures = 0;
const errors = [];

function check(name, cond, extra) {
  if (cond) console.log('  ok   ' + name);
  else { failures++; console.log('  FAIL ' + name + (extra ? ' → ' + extra : '')); }
}

(async () => {
  const { spawn } = require('child_process');
  const PORT = 8731;
  const server = spawn(process.execPath, [path.join(root, 'tools/serve.js'), String(PORT)], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 500));

  const dom = await JSDOM.fromURL('http://127.0.0.1:' + PORT + '/index.html', {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
  });
  dom.__server = server;
  dom.virtualConsole.on('jsdomError', (e) => errors.push(e.message + '\n' + (e.detail || '')));
  dom.window.addEventListener('error', (e) => errors.push(String(e.message)));

  await new Promise((r) => setTimeout(r, 700));
  const w = dom.window;
  const doc = w.document;

  console.log('\nload');
  check('no script errors', errors.length === 0, errors.join('\n'));
  check('globals present', !!(w.PokerCore && w.Charts && w.Model && w.UI && w.App));
  check('169 hand classes', w.PokerCore.HAND_CLASSES.length === 169);

  console.log('\nstrategy screen (default game: cash 6-max 100bb)');
  const C = w.Charts;
  check('default game is 100bb cash 6-max', C.gameId() === 'NLHE-6Max-100', C.gameId());
  check('matrix rendered', doc.querySelectorAll('#matrix .cell').length === 169);
  check('6 seats rendered', doc.querySelectorAll('#seats .seat').length === 6);
  check('mix bar segments', doc.querySelectorAll('#mix-bar .mix-seg').length >= 2);
  check('combos rendered', doc.querySelectorAll('#combo-grid .combo').length === 4);
  const mixTxt = doc.querySelector('#mix-bar').textContent;
  check('cash open size 2.5', /Raise 2\.5/.test(mixTxt), mixTxt);
  check('cash pot 1.50bb', /Pot 1\.50bb/.test(doc.querySelector('#pot-label').textContent), doc.querySelector('#pot-label').textContent);
  check('source badge', /Authored/i.test(doc.querySelector('#rail-src').textContent));
  const utgRfi = C.GAME.nodes['RFI:UTG'].mix.r;
  check('UTG open ~17%', utgRfi > 0.15 && utgRfi < 0.19, String(utgRfi));
  const btnRfi = C.GAME.nodes['RFI:BTN'].mix.r;
  check('BTN open ~43%', btnRfi > 0.38 && btnRfi < 0.5, String(btnRfi));
  const sb = C.GAME.nodes['RFI:SB'].mix;
  check('SB has a limp range', sb.c > 0.08, JSON.stringify(sb));

  // click a hand cell
  const cells = doc.querySelectorAll('#matrix .cell');
  cells[2].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('select hand updates detail', /AQs/.test(doc.querySelector('#detail-hand-name').textContent));

  // walk the tree: click the raise segment
  const raiseSeg = Array.from(doc.querySelectorAll('#mix-bar .mix-seg')).find((el) => el.getAttribute('data-a') === 'r');
  raiseSeg.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 50));
  check('navigated to a vs-raise node', w.ViewStrategy.currentNode() === 'vs:UTG:HJ', w.ViewStrategy.currentNode());

  w.App.go('strategy', 'RFI:BTN');
  await new Promise((r) => setTimeout(r, 50));
  check('deep link works', w.ViewStrategy.currentNode() === 'RFI:BTN');

  // modes
  const tabs = Array.from(doc.querySelectorAll('#mtabs button'));
  check('5 matrix tabs', tabs.length === 5);
  tabs.find((b) => b.getAttribute('data-mode') === 'aggregate').click();
  await new Promise((r) => setTimeout(r, 50));
  check('aggregate panel renders', doc.querySelector('#aggregate').innerHTML.length > 200);
  check('aggregate hidden matrix', doc.querySelector('#matrix').hidden === true);

  console.log('\nEV + equity modes');
  const evTab = Array.from(doc.querySelectorAll('#mtabs button')).find((b) => b.getAttribute('data-mode') === 'strategyev');
  evTab.click();
  await new Promise((r) => setTimeout(r, 2500));
  check('strategy+ev progress hidden', doc.querySelector('#matrix-progress').hidden === true);
  const evCell = doc.querySelectorAll('#matrix .cell')[0];
  check('ev cell shows number', /[0-9]\.[0-9]{2}/.test(evCell.textContent), evCell.textContent);
  const eqTab = Array.from(doc.querySelectorAll('#mtabs button')).find((b) => b.getAttribute('data-mode') === 'equity');
  eqTab.click();
  await new Promise((r) => setTimeout(r, 250));
  check('equity cells show %', /%/.test(doc.querySelectorAll('#matrix .cell')[0].textContent));

  console.log('\nedit mode');
  doc.querySelector('#btn-edit-range').click();
  const paintBtn = doc.querySelector('#action-row [data-paint="r"]');
  check('paint buttons appear', !!paintBtn);
  const target = Array.from(doc.querySelectorAll('#matrix .cell')).find((c) => c.getAttribute('data-h') === '72o');
  target.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('override saved', !!w.Store.override(w.Model.key('RFI:BTN')) && w.Model.mixOf('RFI:BTN', '72o').r === 1);
  check('badge switches to user edit', /Your edit/i.test(doc.querySelector('#rail-src').textContent));
  doc.querySelector('#btn-edit-range').click();
  doc.querySelector('#btn-reset-range').click();
  await new Promise((r) => setTimeout(r, 30));
  check('reset clears override', !w.Store.override(w.Model.key('RFI:BTN')));

  console.log('\nsettings modal');
  doc.querySelector('#btn-settings').click();
  check('modal opens', doc.querySelector('#modal-back').hidden === false);
  check('backup textarea filled', doc.querySelector('#backup-text').value.length > 50);
  doc.querySelector('#set-samples').value = '2500';
  doc.querySelector('#set-save').click();
  check('settings saved', w.Store.settings().samples === 2500);

  console.log('\ngame switching');
  w.ViewStrategy.switchGame('MTT-8Max-12.5-40');
  await new Promise((r) => setTimeout(r, 120));
  check('switched to MTT', w.Charts.gameId() === 'MTT-8Max-12.5-40');
  check('8 seats after switch', doc.querySelectorAll('#seats .seat').length === 8);
  check('MTT pot 2.50bb', /Pot 2\.50bb/.test(doc.querySelector('#pot-label').textContent), doc.querySelector('#pot-label').textContent);
  check('MTT open size 2.2', /Raise 2\.2/.test(doc.querySelector('#mix-bar').textContent));
  check('42 MTT spots', w.Model.nodeIds().length === 42, String(w.Model.nodeIds().length));
  check('game card shows MTT', /MTT/i.test(doc.querySelector('#gc-type').textContent));
  const savedGame = w.Store.settings().gameId;
  check('game id persisted', savedGame === 'MTT-8Max-12.5-40', savedGame);
  // overrides are per game: paint BTN in MTT, check the cash copy is untouched
  w.ViewStrategy.open('RFI:UTG');
  await new Promise((r) => setTimeout(r, 60));
  check('per-game node memory', w.ViewStrategy.currentNode() === 'RFI:UTG');
  // paint a hand in the MTT copy of a node that also exists in cash
  w.ViewStrategy.open('RFI:UTG');
  await new Promise((r) => setTimeout(r, 60));
  {
    const n = w.Model.node('RFI:UTG');
    const strat = JSON.parse(JSON.stringify(n.strat));
    strat['72o'] = { r: 1 };
    w.Store.setOverride(w.Model.key('RFI:UTG'), strat);
    w.Model.invalidate();
  }
  check('MTT override applied', w.Model.mixOf('RFI:UTG', '72o').r === 1, JSON.stringify(w.Model.mixOf('RFI:UTG', '72o')));
  w.ViewStrategy.switchGame('NLHE-6Max-100');
  await new Promise((r) => setTimeout(r, 120));
  check('switched back to cash', w.Charts.gameId() === 'NLHE-6Max-100' && doc.querySelectorAll('#seats .seat').length === 6);
  check('25 cash spots', w.Model.nodeIds().length === 25, String(w.Model.nodeIds().length));
  check('cash key scoped per game', w.Model.key('RFI:UTG') === 'NLHE-6Max-100|RFI:UTG', w.Model.key('RFI:UTG'));
  check('MTT edit invisible in cash', (w.Model.mixOf('RFI:UTG', '72o').r || 0) === 0,
    JSON.stringify(w.Model.mixOf('RFI:UTG', '72o')));
  check('MTT edit still stored', !!w.Store.override('MTT-8Max-12.5-40|RFI:UTG'));

  console.log('\nlibrary');
  w.App.go('library');
  await new Promise((r) => setTimeout(r, 50));
  check('library cards match spot count', doc.querySelectorAll('.lib-card').length === w.Model.nodeIds().length,
    doc.querySelectorAll('.lib-card').length + ' vs ' + w.Model.nodeIds().length);
  doc.querySelector('.lib-card').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 50));
  check('library card opens strategy', !doc.querySelector('#screen-strategy').hidden);


  console.log('\npostflop');
  {
    const PF = w.Postflop;
    const P = w.PokerCore;
    // engine: AA vs KK preflop ≈ 82%, and a known board
    const eq = PF.equityVsRange([P.cardFromStr('As'), P.cardFromStr('Ah')],
      [{ a: P.cardFromStr('Ks'), b: P.cardFromStr('Kh'), w: 1 }], [], { samples: 4000 });
    check('AA vs KK preflop ~82%', eq.eq > 0.79 && eq.eq < 0.86, eq.eq.toFixed(3));
    const eqFlop = PF.equityVsRange([P.cardFromStr('As'), P.cardFromStr('Ad')],
      PF.expandRange({ KK: 1 }, []), PF.cards('Ks7d2c'), { samples: 2000 });
    check('AA on K72 vs a set is ~8%', eqFlop && eqFlop.eq > 0.04 && eqFlop.eq < 0.13, eqFlop && eqFlop.eq.toFixed(3));
    check('made hand names', PF.madeHand(PF.cards('AsAd'), PF.cards('Ks7d2c')).name === 'Overpair');
    check('set detection', PF.madeHand(PF.cards('7h7s'), PF.cards('Ks7d2c')).name === 'Set');
    check('top pair', PF.madeHand(PF.cards('KdQh'), PF.cards('Ks7d2c')).name === 'Top pair');
    check('flush draw', PF.draws(PF.cards('AsKs'), PF.cards('Qs7s2d')).indexOf('Flush draw') >= 0);
    check('OESD', PF.draws(PF.cards('9s8s'), PF.cards('Ts7d2c')).indexOf('Open-ended straight draw') >= 0);
    check('texture monotone', PF.texture(PF.cards('Qs7s2s')).tags.indexOf('Monotone') >= 0);
    check('pot odds 5 into 10 = 25%', Math.abs(PF.potOdds(10, 5).required - 1 / 3) < 1e-9);
    const adv = PF.advice({ eq: 0.2, pot: 10, toCall: 10, street: 'turn', draws: [], texture: PF.texture(PF.cards('As7d2c')), position: 'oop', spr: 3 });
    check('model folds with 20% facing a pot bet', adv.action === 'Fold', adv.label);
  }

  w.App.go('postflop');
  await new Promise((r) => setTimeout(r, 400));
  check('postflop screen visible', !doc.getElementById('screen-postflop').hidden);
  check('spot list filled', doc.querySelectorAll('#pf-spot option').length >= 10, String(doc.querySelectorAll('#pf-spot option').length));
  check('hero cards dealt', doc.querySelectorAll('#pf-hero-big .pf-card.filled').length === 2);
  const boardCards = () => doc.querySelectorAll('#pf-flop .pf-card.filled, #pf-turn .pf-card.filled, #pf-river .pf-card.filled').length;
  check('board empty slots', doc.querySelectorAll('#pf-flop .pf-card.empty, #pf-turn .pf-card.empty, #pf-river .pf-card.empty').length === 5);
  // slot picking: turn is locked until the flop is there
  doc.querySelector('#pf-turn .pf-card').click();
  await new Promise((r) => setTimeout(r, 80));
  check('turn slot locked before flop', boardCards() === 0 && !doc.querySelector('.pf-deck-card'));
  // pick a specific flop card by hand
  doc.querySelector('#pf-flop .pf-card.empty').click();
  await new Promise((r) => setTimeout(r, 100));
  check('picker opened for the flop slot', doc.querySelectorAll('.pf-deck-card').length === 52, String(doc.querySelectorAll('.pf-deck-card').length));
  doc.querySelectorAll('.pf-deck-card')[0].click();
  await new Promise((r) => setTimeout(r, 150));
  check('hand-picked flop card lands in slot 1', boardCards() === 1, String(boardCards()));
  doc.querySelectorAll('#pf-flop .pf-card')[1].click();
  await new Promise((r) => setTimeout(r, 100));
  doc.querySelectorAll('.pf-deck-card')[5].click();
  await new Promise((r) => setTimeout(r, 150));
  check('second hand-picked card in slot 2', boardCards() === 2, String(boardCards()));
  doc.getElementById('pf-reset').click();
  await new Promise((r) => setTimeout(r, 120));
  doc.getElementById('pf-next').click();
  await new Promise((r) => setTimeout(r, 300));
  check('flop dealt', boardCards() === 3, String(boardCards()));
  const eqTxt = doc.getElementById('pf-eqbar').textContent;
  check('equity shown', /%/.test(eqTxt), eqTxt.slice(0, 80));
  check('advice rendered', doc.querySelectorAll('#pf-advice .adv-why li').length >= 1);
  // the board grid fills in for every hand in the range
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setTimeout(r, 50));
    if (doc.querySelectorAll('#pf-matrix .cell').length === 169 &&
        !/computing/.test((doc.getElementById('pf-mstatus') || {}).textContent || '')) break;
  }
  check('postflop grid has 169 cells', doc.querySelectorAll('#pf-matrix .cell').length === 169,
    String(doc.querySelectorAll('#pf-matrix .cell').length));
  check('grid covers the calling range', doc.querySelectorAll('#pf-matrix .cell:not(.dim)').length >= 20,
    String(doc.querySelectorAll('#pf-matrix .cell:not(.dim)').length));
  check('default spot is the widest defender', /:BB$/.test(w.ViewPostflop.state.spot), w.ViewPostflop.state.spot);
  doc.querySelector('#pf-mtabs [data-m="equity"]').click();
  await new Promise((r) => setTimeout(r, 120));
  check('equity mode prints a %', /%/.test(doc.querySelector('#pf-matrix .cell:not(.dim) .ev').textContent));
  doc.querySelector('#pf-mtabs [data-m="strategy"]').click();
  await new Promise((r) => setTimeout(r, 80));
  check('history has flop row', /Flop/.test(doc.getElementById('pf-history').textContent));
  doc.getElementById('pf-b75').click();
  await new Promise((r) => setTimeout(r, 300));
  check('villain bet sets price', parseFloat(doc.getElementById('pf-tocall').value) > 0, doc.getElementById('pf-tocall').value);
  doc.getElementById('pf-next').click();
  await new Promise((r) => setTimeout(r, 300));
  check('turn dealt', boardCards() === 4, String(boardCards()));
  doc.getElementById('pf-next').click();
  await new Promise((r) => setTimeout(r, 300));
  check('river dealt', boardCards() === 5, String(boardCards()));
  check('three streets in history', doc.querySelectorAll('#pf-history tr').length === 4);
  doc.getElementById('pf-pick-board').click();
  await new Promise((r) => setTimeout(r, 120));
  check('card picker has 52 cards', doc.querySelectorAll('.pf-deck-card').length === 52, String(doc.querySelectorAll('.pf-deck-card').length));
  w.UI.closeModal();

  console.log('\nsolver import');
  {
    const SV = w.Solver;
    // TexasSolver / Java dump: combo keys, string actions, nested tree
    const dump = {
      player: 0,
      actions: ['CHECK', 'BET 5.0', 'ALLIN'],
      strategy: { AsKs: [0.2, 0.8, 0], AhKh: [0.4, 0.6, 0], '7s2h': [1, 0, 0], AsAd: [0, 0, 1] },
      childrens: { CHECK: {}, 'BET 5.0': {} },
    };
    const sd = SV.normalize(dump);
    check('solver: combo keys collapse to hand classes', sd.strategy.AKs && Math.abs(sd.strategy.AKs.x - 0.3) < 1e-9,
      JSON.stringify(sd.strategy.AKs));
    check('solver: actions become ids', sd.actions.map((a) => a.id).join('') === 'xrr', sd.actions.map((a) => a.id).join(','));
    check('solver: bet size parsed', sd.actions[1].size === 5, String(sd.actions[1].size));
    check('solver: allin recognised', sd.actions[2].name === 'All-in', sd.actions[2].name);
    check('solver: range frequency adds to 1', Math.abs(sd.actionFreq.reduce((a, b) => a + b, 0) - 1) < 1e-6,
      String(sd.actionFreq.reduce((a, b) => a + b, 0)));
    check('solver: AA goes all-in in the file', sd.strategy.AA.r > 0.99, JSON.stringify(sd.strategy.AA));
    let threw = '';
    try { SV.parse('{"nope":1}'); } catch (e) { threw = e.message; }
    check('solver: bad file explains itself', /strategy/.test(threw), threw);

    // pGTO document: hand classes + id weights, carries board/pot/spot
    const pg = SV.parse(JSON.stringify({
      format: 'pgto-solve/1', board: 'Ks7d2c', spot: 'BTN|BB', pot: 6.5,
      actions: [{ label: 'Check' }, { label: 'Bet 5', size: 5 }],
      strategy: { AKs: { x: 0.3, r: 0.7 }, '72o': { x: 1 } },
    }));
    check('solver: pGTO doc keeps the board', pg.board === 'Ks7d2c', String(pg.board));
    check('solver: pGTO doc keeps the mix', pg.strategy.AKs.r === 0.7, JSON.stringify(pg.strategy.AKs));

    // load it through the modal, on the board that is on screen
    const st = w.ViewPostflop.state;
    const node = w.Model.node(st.spot);
    const hands = Object.keys(node.strat).filter((h) => (node.strat[h].c || 0) > 0).slice(0, 20);
    const strat = {};
    hands.forEach((h, i) => { strat[h] = i % 2 ? [0, 1] : [1, 0]; });
    doc.getElementById('pf-loadsolve').click();
    await new Promise((r) => setTimeout(r, 80));
    check('load modal opens with a textarea', !!doc.getElementById('sv-text'));
    doc.getElementById('sv-text').value = JSON.stringify({ actions: ['CHECK', 'BET 5.0'], strategy: strat });
    doc.getElementById('sv-load').click();
    await new Promise((r) => setTimeout(r, 500));
    const panel = doc.getElementById('pf-solvepanel');
    check('solver panel shown', !panel.hidden && panel.querySelectorAll('.sv-row').length === 2,
      String(panel.querySelectorAll('.sv-row').length));
    check('solver panel labels frequencies', /Check/.test(panel.textContent) && /%/.test(panel.textContent));
    check('grid now reports the solver', /solver/i.test(doc.getElementById('pf-mstatus').textContent),
      doc.getElementById('pf-mstatus').textContent);
    const key = w.Model.gameId() + '|' + w.Postflop.toStr(st.board);
    check('solve persisted for this board', !!w.Store.solve(key), key);
    check('only the solver hands stay lit', doc.querySelectorAll('#pf-matrix .cell:not(.dim)').length <= hands.length,
      doc.querySelectorAll('#pf-matrix .cell:not(.dim)').length + ' vs ' + hands.length);
    // remove → the model grid comes back
    doc.getElementById('pf-solvecx').click();
    await new Promise((r) => setTimeout(r, 500));
    check('remove restores the model grid', panel.hidden && /runouts/.test(doc.getElementById('pf-mstatus').textContent),
      doc.getElementById('pf-mstatus').textContent);
    check('solve removed from storage', !w.Store.solve(key));

    // a document that carries its own board moves the app to that board
    doc.getElementById('pf-loadsolve').click();
    await new Promise((r) => setTimeout(r, 80));
    doc.getElementById('sv-text').value = JSON.stringify({
      format: 'pgto-solve/1', board: 'Ks7d2c', pot: 6.5,
      actions: [{ label: 'Check' }, { label: 'Bet 5', size: 5 }],
      strategy: { AKs: { x: 0.3, r: 0.7 }, KQo: { x: 1 } },
    });
    doc.getElementById('sv-load').click();
    await new Promise((r) => setTimeout(r, 400));
    check('document board is applied', w.Postflop.toStr(w.ViewPostflop.state.board) === 'Ks7d2c',
      w.Postflop.toStr(w.ViewPostflop.state.board));
    check('two hands lit from that document', doc.querySelectorAll('#pf-matrix .cell:not(.dim)').length === 2,
      String(doc.querySelectorAll('#pf-matrix .cell:not(.dim)').length));

    // the file-picker path (FileReader) fills the textarea, so a real file works offline
    doc.getElementById('pf-loadsolve').click();
    await new Promise((r) => setTimeout(r, 80));
    const mbox = doc.getElementById('modal');
    const inp = mbox.querySelector('#sv-file');
    const payload = JSON.stringify({ format: 'pgto-solve/1', board: 'Ah9s4d', actions: [{ label: 'Check' }], strategy: { AKs: { x: 1 } } });
    Object.defineProperty(inp, 'files', { value: [new w.File([payload], 'out.json', { type: 'application/json' })], configurable: true });
    inp.onchange();
    await new Promise((r) => setTimeout(r, 150));
    check('file picker fills the textarea', /pgto-solve/.test(mbox.querySelector('#sv-text').value),
      mbox.querySelector('#sv-text').value.slice(0, 24));
    check('file picker shows the file name', /out\.json/.test(mbox.querySelector('#sv-fname').textContent),
      mbox.querySelector('#sv-fname').textContent);
    w.UI.closeModal();
    doc.getElementById('pf-solvecx').click();
    await new Promise((r) => setTimeout(r, 300));
  }

  console.log('\ntrainer');
  w.App.go('trainer');
  await new Promise((r) => setTimeout(r, 50));
  doc.querySelector('#tr-start').click();
  check('question rendered', doc.querySelectorAll('#tr-hand .pcard').length === 2);
  const btns = doc.querySelectorAll('#tr-actions button');
  check('action buttons', btns.length >= 2);
  btns[0].click();
  check('feedback shown', doc.querySelector('#tr-feedback').textContent.length > 10);
  check('logged', w.Store.state().log.length === 1);

  console.log('\ndrills');
  w.App.go('drills');
  await new Promise((r) => setTimeout(r, 60));
  check('drill matrix', doc.querySelectorAll('#drill-matrix .cell').length === 169);
  doc.querySelectorAll('#drill-matrix .cell')[0].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  doc.querySelector('#drill-check').click();
  check('drill scored', /F1/.test(doc.querySelector('#drill-foot').textContent), doc.querySelector('#drill-foot').textContent);

  console.log('\nplay');
  w.App.go('play');
  await new Promise((r) => setTimeout(r, 60));
  doc.querySelector('#play-deal').click();
  await new Promise((r) => setTimeout(r, 2500));
  check('play seats rendered', doc.querySelectorAll('#play-table .play-seat').length === C.POSITIONS.length);
  check('play produced actions or waits', doc.querySelectorAll('#play-table .a').length >= 1);

  console.log('\ntrainer follows the game');
  w.App.go('strategy');
  await new Promise((r) => setTimeout(r, 80));
  w.ViewStrategy.switchGame('NLHE-6Max-100');
  await new Promise((r) => setTimeout(r, 120));
  w.App.go('trainer');
  await new Promise((r) => setTimeout(r, 120));
  doc.querySelector('#tr-start').click();
  await new Promise((r) => setTimeout(r, 120));
  const q1 = w.ViewTrainer.state.q;
  check('cash question drawn', q1 && w.Charts.game('NLHE-6Max-100').nodes[q1.nodeId] != null, q1 && q1.nodeId);
  w.ViewStrategy.switchGame('MTT-8Max-12.5-40');
  await new Promise((r) => setTimeout(r, 150));
  w.App.go('trainer');
  await new Promise((r) => setTimeout(r, 200));
  const q2 = w.ViewTrainer.state.q;
  check('question re-drawn for MTT', q2 && w.Charts.game('MTT-8Max-12.5-40').nodes[q2.nodeId] != null, q2 && q2.nodeId);
  check('pool is the MTT tree', w.ViewTrainer.state.pool.length === 42, String(w.ViewTrainer.state.pool.length));
  w.ViewStrategy.switchGame('NLHE-6Max-100');
  await new Promise((r) => setTimeout(r, 150));

  console.log('\nleaks');
  w.App.go('leaks');
  await new Promise((r) => setTimeout(r, 50));
  check('leaks rendered', doc.querySelector('#leaks').innerHTML.length > 100);

  console.log('\nequity engine in browser');
  const eqRes = await new Promise((resolve) => {
    w.Model.equityFor('vs:BTN:BB', { samples: 1200 }).then(resolve);
  });
  check('equity map computed', eqRes && eqRes.map && eqRes.map.AA && eqRes.map.AA.eq > 0.6, JSON.stringify(eqRes && eqRes.map && eqRes.map.AA));
  check('AA beats a BTN open range', eqRes.map.AA.eq > 0.7, String(eqRes.map.AA.eq));

  console.log('\nerrors collected: ' + errors.length);
  if (errors.length) console.log(errors.join('\n---\n').slice(0, 4000));

  console.log('\n' + (failures ? failures + ' FAILURE(S)' : 'all checks passed'));
  try { dom.window.close(); } catch (e) {}
  server.kill();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
