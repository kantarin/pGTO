const path = require('path');
require(path.join(__dirname, '..', 'js', 'poker.js'));
require(path.join(__dirname, '..', 'js', 'equity.js'));
const P = globalThis.PokerCore, E = globalThis.Equity;

// known values for sanity: AA vs KK ~ 81.9/18.1 ; AKs vs 22 ~ 50/50
const aa = P.combosOf('AA')[0], kk = P.combosOf('KK')[0];
console.log('AA vs KK', E.handVsHand(aa[0], aa[1], kk[0], kk[1], 40000));
const ak = P.combosOf('AKs')[0], twos = P.combosOf('22')[0];
console.log('AKs vs 22', E.handVsHand(ak[0], ak[1], twos[0], twos[1], 40000));

// AA vs random hand range
const allRandom = {};
for (const c of P.HAND_CLASSES) allRandom[c] = 1;
let t = Date.now();
console.log('AA vs random', E.handVsRange('AA', allRandom, 20000));
t = Date.now();
console.log('72o vs random', E.handVsRange('72o', allRandom, 20000));
console.log('time per 20k samples (ms)', Date.now() - t);
// speed test: 169 hands x 3000
t = Date.now();
for (const c of P.HAND_CLASSES) E.handVsRange(c, allRandom, 3000);
console.log('169 x 3000 took', Date.now() - t, 'ms');
