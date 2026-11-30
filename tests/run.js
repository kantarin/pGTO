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

  console.log('\nstrategy screen');
  check('matrix rendered', doc.querySelectorAll('#matrix .cell').length === 169);
  check('seats rendered', doc.querySelectorAll('#seats .seat').length === 8);
  check('mix bar segments', doc.querySelectorAll('#mix-bar .mix-seg').length >= 2);
  check('combos rendered', doc.querySelectorAll('#combo-grid .combo').length === 4);
  const mixTxt = doc.querySelector('#mix-bar').textContent;
  check('mix bar has raise %', /Raise 2\.2/.test(mixTxt), mixTxt);
  check('pot label', /Pot 2\.50bb/.test(doc.querySelector('#pot-label').textContent));
  check('source badge', /Authored/i.test(doc.querySelector('#rail-src').textContent));

  // click a hand cell
  const cells = doc.querySelectorAll('#matrix .cell');
  cells[2].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('select hand updates detail', /AQs/.test(doc.querySelector('#detail-hand-name').textContent));

  // walk the tree: click the raise segment
  const raiseSeg = Array.from(doc.querySelectorAll('#mix-bar .mix-seg')).find((el) => el.getAttribute('data-a') === 'r');
  raiseSeg.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 50));
  check('navigated to a vs-raise node', w.ViewStrategy.currentNode() === 'vs:UTG:UTG+1', w.ViewStrategy.currentNode());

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
  check('override saved', !!w.Store.override('RFI:BTN') && w.Model.mixOf('RFI:BTN', '72o').r === 1);
  check('badge switches to user edit', /Your edit/i.test(doc.querySelector('#rail-src').textContent));
  doc.querySelector('#btn-edit-range').click();
  doc.querySelector('#btn-reset-range').click();
  await new Promise((r) => setTimeout(r, 30));
  check('reset clears override', !w.Store.override('RFI:BTN'));

  console.log('\nsettings modal');
  doc.querySelector('#btn-settings').click();
  check('modal opens', doc.querySelector('#modal-back').hidden === false);
  check('backup textarea filled', doc.querySelector('#backup-text').value.length > 50);
  doc.querySelector('#set-samples').value = '2500';
  doc.querySelector('#set-save').click();
  check('settings saved', w.Store.settings().samples === 2500);

  console.log('\nlibrary');
  w.App.go('library');
  await new Promise((r) => setTimeout(r, 50));
  check('library cards', doc.querySelectorAll('.lib-card').length >= 40);
  doc.querySelector('.lib-card').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 50));
  check('library card opens strategy', !doc.querySelector('#screen-strategy').hidden);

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
  check('play seats rendered', doc.querySelectorAll('#play-table .play-seat').length === 8);
  check('play produced actions or waits', doc.querySelectorAll('#play-table .a').length >= 1);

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
