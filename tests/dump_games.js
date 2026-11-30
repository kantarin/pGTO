const path = require('path');
require(path.join(__dirname, '..', 'js', 'poker.js'));
require(path.join(__dirname, '..', 'js', 'data', 'equity-random.js'));
require(path.join(__dirname, '..', 'js', 'charts.js'));
const C = globalThis.Charts;
for (const g of C.games) {
  console.log('\n=== ' + g.id + ' · ' + g.name + ' · ' + g.types.join(' / ') + ' · startPot ' + g.startPot + ' ===');
  const ids = Object.keys(g.nodes);
  console.log('nodes:', ids.length);
  for (const id of ids) {
    const n = g.nodes[id];
    const mix = n.actions.map(a => a.id + ' ' + ((n.mix[a.id]||0)*100).toFixed(1) + '%').join(' | ');
    console.log('  ' + id.padEnd(16) + ' pot ' + String(n.pot).padStart(5) + '  ' + mix);
  }
}
