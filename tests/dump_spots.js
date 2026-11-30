const path = require('path');
require(path.join(__dirname, '..', 'js', 'poker.js'));
require(path.join(__dirname, '..', 'js', 'data/equity-random.js'));
require(path.join(__dirname, '..', 'js', 'charts.js'));
const C = globalThis.Charts, P = globalThis.PokerCore;
const g = C.GAME;
const ids = Object.keys(g.nodes);
console.log('nodes:', ids.length);
for (const id of ids) {
  const n = g.nodes[id];
  const mix = Object.entries(n.mix).map(([k,v])=>k+' '+ (v*100).toFixed(2)+'%').join(' | ');
  console.log(id.padEnd(18), 'pot', String(n.pot).padStart(5), 'vs', n.source.padEnd(8), mix);
}
// spot check: top of UTG range and a marginal hand
const utg = g.nodes['RFI:UTG'].strat;
console.log('\nUTG AA', utg.AA, '55', utg['55'], 'A5s', utg.A5s, 'ATo', utg.ATo, 'KQo', utg.KQo, '72o', utg['72o'], 'QJo', utg.QJo, '22', utg['22']);
const bbv = g.nodes['vs:BTN:BB'].strat;
console.log('BB vs BTN AA', bbv.AA, 'ATo', bbv.ATo, '76s', bbv['76s'], 'K5s', bbv.K5s, 'Q9o', bbv['Q9o']);
