const path = require('path');
require(path.join(__dirname, '..', 'js', 'poker.js'));
const P = globalThis.PokerCore;
console.log('classes', P.HAND_CLASSES.length, P.HAND_CLASSES.slice(0,5), P.HAND_INDEX['AKs'], P.HAND_INDEX['AKo']);
console.log('classOf', P.classOfStr('ak'), P.classOfStr('AKo'), P.classOfStr('KAs'));
// evaluator sanity
function ev(...s){ return P.evaluate7(...s.map(P.cardFromStr)); }
const cat=(x)=>P.categoryName(x)+' '+(x>>20);
console.log('royal', cat(ev('As','Ks','Qs','Js','Ts','2d','3c')));
console.log('wheel', cat(ev('As','2s','3s','4s','5s','Kd','Qc')));
console.log('quads', cat(ev('9s','9h','9d','9c','2s','3d','4c')));
console.log('boat', cat(ev('9s','9h','9d','2c','2s','3d','4c')));
console.log('flush', cat(ev('As','9s','7s','5s','2s','Kd','Qc')));
console.log('straight', cat(ev('9s','8h','7d','6c','5s','Kd','Qc')));
console.log('trips', cat(ev('9s','9h','9d','Kc','2s','3d','4c')));
console.log('twopair', cat(ev('9s','9h','8d','8c','2s','3d','4c')));
console.log('pair', cat(ev('9s','9h','Kd','8c','2s','3d','4c')));
console.log('high', cat(ev('9s','Jh','Kd','8c','2s','3d','4c')));
// full house from two trips

// range parse
console.log(Object.keys(P.parseRange('22+,A2s+,KTo+,A5s-A2s,TT-77:0.5')));
// brute force comparison vs a simple reference evaluator over random hands
function ref(cards){
  // enumerate all 21 five-card subsets, score by category with sorted ranks, take max
  const combos=[]; for(let a=0;a<3;a++)for(let b=a+1;b<4;b++)for(let c=b+1;c<5;c++)for(let d=c+1;d<6;d++)for(let e=d+1;e<7;e++)combos.push([a,b,c,d,e]);
  let best=null;
  for(const ix of combos){
    const cs=ix.map(i=>cards[i]);
    const ranks=cs.map(P.rankOfCard).sort((x,y)=>y-x);
    const suits=cs.map(P.suitOfCard);
    const flush=suits.every(s=>s===suits[0]);
    const uniq=[...new Set(ranks)];
    let straight=null;
    if(uniq.length===5){
      if(uniq[0]-uniq[4]===4) straight=uniq[0];
      else if(uniq[0]===14&&uniq[1]===5&&uniq[4]===2) straight=5;
    }
    const c={}; ranks.forEach(r=>c[r]=(c[r]||0)+1);
    const groups=Object.entries(c).map(([r,n])=>[+r,n]).sort((a,b)=> b[1]-a[1] || b[0]-a[0]);
    let cat,kick;
    if(straight&&flush){cat=8;kick=[straight];}
    else if(groups[0][1]===4){cat=7;kick=[groups[0][0],groups[1][0]];}
    else if(groups[0][1]===3&&groups[1][1]===2){cat=6;kick=[groups[0][0],groups[1][0]];}
    else if(flush){cat=5;kick=ranks;}
    else if(straight){cat=4;kick=[straight];}
    else if(groups[0][1]===3){cat=3;kick=[groups[0][0],...groups.slice(1).map(g=>g[0])];}
    else if(groups[0][1]===2&&groups[1][1]===2){cat=2;kick=[groups[0][0],groups[1][0],groups[2][0]];}
    else if(groups[0][1]===2){cat=1;kick=[groups[0][0],...groups.slice(1).map(g=>g[0])];}
    else {cat=0;kick=ranks;}
    const key=[cat,...kick];
    if(!best||cmpKey(key,best)>0) best=key;
  }
  return best;
}
function cmpKey(a,b){ for(let i=0;i<Math.max(a.length,b.length);i++){ const x=a[i]||0,y=b[i]||0; if(x!==y) return x-y; } return 0; }
const rnd=P.makeRng(1234);
let bad=0;
for(let t=0;t<20000;t++){
  const deck=[]; for(let i=0;i<52;i++)deck.push(i);
  for(let i=51;i>0;i--){const j=(rnd()*(i+1))|0; const tmp=deck[i];deck[i]=deck[j];deck[j]=tmp;}
  const h=deck.slice(0,7);
  const s=P.evaluate7(...h);
  const refKey=ref(h);
  const sCat=s>>>24;
  const sKick=[];
  // decode
  const nk = [5,4,3,3,1,5,2,2,1][sCat];
  for(let i=0;i<nk;i++){ sKick.push((s>>(20-4*i))&15); }
  const mine=[sCat,...sKick];
  if(cmpKey(mine,refKey)!==0){ bad++; if(bad<6) console.log('MISMATCH', h.map(P.cardStr), sCat, sKick, refKey); }
}
console.log('mismatches', bad);
