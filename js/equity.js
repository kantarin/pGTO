/* pGTO — Monte Carlo equity engine (pure JS, no workers so it also runs from file://) */
(function (global) {
  'use strict';
  const P = global.PokerCore;

  const used = new Uint8Array(52);

  function poolFromRange(rangeMap, deadA, deadB) {
    const combos = [];
    const weights = [];
    let total = 0;
    for (const cls in rangeMap) {
      const w = rangeMap[cls];
      if (!(w > 0)) continue;
      const list = P.combosOf(cls);
      for (let i = 0; i < list.length; i++) {
        const a = list[i][0], b = list[i][1];
        if (a === deadA || b === deadA || a === deadB || b === deadB) continue;
        combos.push(list[i]);
        weights.push(w);
        total += w;
      }
    }
    return { combos, weights, total };
  }

  function pickWeighted(pool, rnd) {
    const r = rnd() * pool.total;
    let acc = 0;
    const c = pool.combos, w = pool.weights;
    for (let i = 0; i < c.length; i++) {
      acc += w[i];
      if (r <= acc) return c[i];
    }
    return c[c.length - 1];
  }

  /* equity of one hand class vs a weighted range: {cls: weight} (weights 0..1) */
  function handVsRange(cls, rangeMap, samples, seed) {
    const rnd = P.makeRng(seed == null ? 987654321 : seed);
    const heroCombos = P.combosOf(cls);
    const pools = new Array(heroCombos.length);
    let totalWeight = 0;
    for (let i = 0; i < heroCombos.length; i++) {
      const p = poolFromRange(rangeMap, heroCombos[i][0], heroCombos[i][1]);
      pools[i] = p;
      totalWeight += p.total;
    }
    if (!(totalWeight > 0)) return { eq: 0, samples: 0, note: 'empty range' };
    const n = samples || 4000;
    const board = new Int32Array(5);
    let score = 0;
    for (let i = 0; i < n; i++) {
      const hi = i % heroCombos.length;
      const h = heroCombos[hi];
      const pool = pools[hi];
      const v = pickWeighted(pool, rnd);
      const h1 = h[0], h2 = h[1], v1 = v[0], v2 = v[1];
      used[h1] = used[h2] = used[v1] = used[v2] = 1;
      for (let k = 0; k < 5; k++) {
        let c;
        do { c = (rnd() * 52) | 0; } while (used[c]);
        used[c] = 1;
        board[k] = c;
      }
      const hs = P.evaluate7(h1, h2, board[0], board[1], board[2], board[3], board[4]);
      const vs = P.evaluate7(v1, v2, board[0], board[1], board[2], board[3], board[4]);
      if (hs > vs) score += 1; else if (hs === vs) score += 0.5;
      used[h1] = used[h2] = used[v1] = used[v2] = 0;
      used[board[0]] = used[board[1]] = used[board[2]] = used[board[3]] = used[board[4]] = 0;
    }
    return { eq: score / n, samples: n };
  }

  function handVsHand(a1, a2, b1, b2, samples, seed) {
    const rnd = P.makeRng(seed || 4242);
    const n = samples || 20000;
    const board = new Int32Array(5);
    let score = 0;
    for (let i = 0; i < n; i++) {
      used[a1] = used[a2] = used[b1] = used[b2] = 1;
      for (let k = 0; k < 5; k++) {
        let c;
        do { c = (rnd() * 52) | 0; } while (used[c]);
        used[c] = 1; board[k] = c;
      }
      const s1 = P.evaluate7(a1, a2, board[0], board[1], board[2], board[3], board[4]);
      const s2 = P.evaluate7(b1, b2, board[0], board[1], board[2], board[3], board[4]);
      if (s1 > s2) score += 1; else if (s1 === s2) score += 0.5;
      used[a1] = used[a2] = used[b1] = used[b2] = 0;
      used[board[0]] = used[board[1]] = used[board[2]] = used[board[3]] = used[board[4]] = 0;
    }
    return { eq: score / n, samples: n };
  }

  function rangeVsRange(rangeA, rangeB, samples, seed) {
    const rnd = P.makeRng(seed || 777);
    const n = samples || 20000;
    const board = new Int32Array(5);
    let score = 0, done = 0;
    for (let i = 0; i < n; i++) {
      const poolA = poolFromRange(rangeA, -1, -1);
      const a = poolA.combos.length ? pickWeighted(poolA, rnd) : null;
      if (!a) break;
      const poolB = poolFromRange(rangeB, a[0], a[1]);
      if (!poolB.combos.length) break;
      const b = pickWeighted(poolB, rnd);
      used[a[0]] = used[a[1]] = used[b[0]] = used[b[1]] = 1;
      for (let k = 0; k < 5; k++) {
        let c;
        do { c = (rnd() * 52) | 0; } while (used[c]);
        used[c] = 1; board[k] = c;
      }
      const s1 = P.evaluate7(a[0], a[1], board[0], board[1], board[2], board[3], board[4]);
      const s2 = P.evaluate7(b[0], b[1], board[0], board[1], board[2], board[3], board[4]);
      if (s1 > s2) score += 1; else if (s1 === s2) score += 0.5;
      done++;
      used[a[0]] = used[a[1]] = used[b[0]] = used[b[1]] = 0;
      used[board[0]] = used[board[1]] = used[board[2]] = used[board[3]] = used[board[4]] = 0;
    }
    return { eq: done ? score / done : 0, samples: done };
  }

  /* ---- chunked runner so the UI never freezes ---- */
  function runAsync(jobs, opts) {
    // jobs: [{key, fn}] ; returns Promise<{[key]: result}>
    const samples = (opts && opts.samples) || 3000;
    const chunkMs = (opts && opts.chunkMs) || 24;
    const onProgress = (opts && opts.onProgress) || null;
    const results = {};
    let idx = 0;
    return new Promise((resolve) => {
      function step() {
        const t0 = Date.now();
        while (idx < jobs.length && Date.now() - t0 < chunkMs) {
          const j = jobs[idx];
          results[j.key] = j.run(samples);
          idx++;
        }
        if (onProgress) onProgress(idx / jobs.length, results);
        if (idx < jobs.length) setTimeout(step, 0);
        else resolve(results);
      }
      step();
    });
  }


  global.Equity = {
    handVsRange, handVsHand, rangeVsRange, runAsync,
    poolFromRange,
  };
})(typeof window !== 'undefined' ? window : globalThis);
