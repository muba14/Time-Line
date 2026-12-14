// Level candidate generator (dev tool).
// Usage: node tool/gen_levels.js <world> <seedStart> <count> [stage]
// Builds random grid graphs with the world's line types, solves them and
// scores how much of a puzzle they are: random play should usually fail,
// the special lines should change the best route, and the light should flow.
const E = require('../assets/game/engine.js');

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const ri = (r, a, b) => a + Math.floor(r() * (b - a + 1));
const shuffle = (r, a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function graph(r, cols, rows, n, extra) {
  const id = (x, y) => y * cols + x;
  const cells = new Map();
  const edges = new Set();
  const sx = ri(r, 0, cols - 1), sy = ri(r, 0, rows - 1);
  cells.set(id(sx, sy), [sx, sy]);
  let guard = 0;
  while (cells.size < n && guard++ < 5000) {
    const [x, y] = pick(r, [...cells.values()]);
    const [dx, dy] = pick(r, [[1, 0], [-1, 0], [0, 1], [0, -1]]);
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || cells.has(id(nx, ny))) continue;
    cells.set(id(nx, ny), [nx, ny]);
    edges.add([id(x, y), id(nx, ny)].sort((a, b) => a - b).join(','));
  }
  let added = 0; guard = 0;
  while (added < extra && guard++ < 500) {
    const [x, y] = pick(r, [...cells.values()]);
    const [dx, dy] = pick(r, [[1, 0], [0, 1]]);
    const k = id(x + dx, y + dy);
    if (x + dx >= cols || y + dy >= rows || !cells.has(k)) continue;
    const key = [id(x, y), k].sort((a, b) => a - b).join(',');
    if (edges.has(key)) continue;
    edges.add(key); added++;
  }
  const keys = [...cells.keys()];
  const index = new Map(keys.map((k, i) => [k, i]));
  return { nodes: keys.map(k => cells.get(k)), edges: [...edges].map(s => s.split(',').map(v => index.get(+v))) };
}

// share of random players who fail to paint the board
function failRate(lv, r, tries) {
  let wins = 0;
  for (let k = 0; k < tries; k++) {
    let st = E.initialState(lv);
    for (let i = 0; i < 60 && st.status === 'play'; i++) {
      let opts = E.options(lv, st).filter(o => o.state.status !== 'caught');
      const moves = opts.filter(o => o.target !== st.pos);
      if (moves.length && r() < 0.85) opts = moves;
      if (!opts.length) break;
      st = pick(r, opts).state;
    }
    if (st.status === 'won') wins++;
  }
  return 1 - wins / tries;
}

function make(world, seed, stage) {
  const r = rng(seed * 7919 + world * 131);
  const cols = 4, rows = 6;
  const n = ri(r, 9 + Math.round(stage * 2), 11 + Math.round(stage * 3));
  const g = graph(r, cols, rows, n, ri(r, 2, 3 + Math.round(stage * 2)));
  const raw = { nodes: g.nodes, edges: g.edges.map(e => e.slice()), start: ri(r, 0, g.nodes.length - 1), switches: {}, portals: [], shadows: [], rest: [] };
  const others = g.nodes.map((_, i) => i).filter(i => i !== raw.start);
  const free = () => shuffle(r, raw.edges.map((_, i) => i).filter(i => !raw.edges[i][2]));
  const mark = (count, make) => free().slice(0, count).forEach(e => {
    if (make.d && r() < 0.5) raw.edges[e] = [raw.edges[e][1], raw.edges[e][0]];
    raw.edges[e][2] = Object.assign({}, make);
  });
  const E0 = raw.edges.length;
  const portalPair = () => {
    const cand = shuffle(r, others.filter(i => !raw.portals.flat().includes(i)));
    for (let a = 0; a < cand.length; a++) for (let b = a + 1; b < cand.length; b++) {
      const A = g.nodes[cand[a]], B = g.nodes[cand[b]];
      if (Math.abs(A[0] - B[0]) + Math.abs(A[1] - B[1]) >= 3) { raw.portals.push([cand[a], cand[b]]); return; }
    }
  };
  const switches = () => {
    const sw = pick(r, others.filter(i => !raw.portals.flat().includes(i)));
    raw.switches[sw] = 0;
    free().slice(0, ri(r, 1, 3)).forEach(e => { raw.edges[e][2] = r() < 0.6 ? { g: 0, c: 1 } : { g: 0 }; });
  };
  const shadows = count => {
    const adj = g.nodes.map(() => []);
    raw.edges.forEach(([a, b]) => { adj[a].push(b); adj[b].push(a); });
    for (let i = 0; i < count; i++) {
      let v = pick(r, others);
      const route = [v];
      const len = ri(r, 2, 4);
      for (let k = 1; k < len; k++) {
        const opts = adj[v].filter(w => !route.includes(w));
        if (!opts.length) break;
        v = pick(r, opts); route.push(v);
      }
      if (route.length < 2) continue;
      const closes = route.length > 2 && adj[route[route.length - 1]].includes(route[0]);
      raw.shadows.push(closes && r() < 0.6 ? route : route.concat(route.slice(1, -1).reverse()));
    }
    raw.rest = [raw.start];
    for (let i = 0; i < ri(r, 1, 3); i++) { const v = pick(r, others); if (!raw.rest.includes(v) && !(raw.ice || []).includes(v)) raw.rest.push(v); }
  };

  const degree = i => raw.edges.filter(e => e[0] === i || e[1] === i).length;
  const special = () => new Set([raw.start, ...raw.portals.flat(), ...Object.keys(raw.switches).map(Number), ...(raw.ice || []), ...(raw.embers || [])]);
  const ice = count => {
    const used = special();
    const cand = shuffle(r, others.filter(i => !used.has(i) && degree(i) >= 2)).sort((a, b) => degree(b) - degree(a));
    raw.ice = (raw.ice || []).concat(cand.slice(0, count));
  };
  const embers = count => {
    const used = special();
    raw.embers = (raw.embers || []).concat(shuffle(r, others.filter(i => !used.has(i))).slice(0, count));
  };
  if (world === 1) mark(Math.round(E0 * (0.15 + stage * 0.35)), { f: 1 });
  if (world === 2) { mark(ri(r, 1, 2 + Math.round(stage * 2)), { x: 2 }); mark(Math.round(E0 * (0.2 + stage * 0.3)), { f: 1 }); mark(ri(r, 0, 1 + Math.round(stage * 2)), { d: 1 }); }
  if (world === 3) { portalPair(); if (stage > 0.5 && r() < 0.5) portalPair(); if (stage > 0.12) switches(); mark(Math.round(E0 * (0.1 + stage * 0.3)), { f: 1 }); }
  if (world === 4) {
    const m = r();
    if (m < 0.4) mark(Math.round(E0 * 0.3), { f: 1 }); else if (m < 0.7) mark(ri(r, 1, 2), { x: 2 }); else mark(ri(r, 1, 2), { d: 1 });
    shadows(ri(r, 1, 1 + Math.round(stage)));
  }
  if (world === 5) { ice(ri(r, 1, 2 + Math.round(stage * 2))); mark(Math.round(E0 * (0.1 + stage * 0.25)), { f: 1 }); if (stage > 0.6) mark(ri(r, 0, 1), { d: 1 }); }
  if (world === 6) { embers(ri(r, 1, 2 + Math.round(stage * 2))); const m = r(); if (m < 0.5) mark(Math.round(E0 * (0.1 + stage * 0.2)), { f: 1 }); else mark(ri(r, 1, 2), { x: 2 }); }
  if (world === 7) { portalPair(); if (r() < 0.5) ice(ri(r, 1, 2)); shadows(ri(r, 1, 1 + Math.round(stage))); }
  if (world === 8) {
    const kinds = shuffle(r, ['glass', 'double', 'oneway', 'portal', 'switch', 'ice', 'ember', 'shadow']).slice(0, 2 + Math.round(stage));
    if (kinds.includes('portal')) portalPair();
    if (kinds.includes('switch')) switches();
    if (kinds.includes('ice')) ice(ri(r, 1, 3));
    if (kinds.includes('ember')) embers(ri(r, 1, 3));
    if (kinds.includes('glass')) mark(Math.round(E0 * 0.3), { f: 1 });
    if (kinds.includes('double')) mark(ri(r, 1, 2), { x: 2 });
    if (kinds.includes('oneway')) mark(ri(r, 1, 2), { d: 1 });
    if (kinds.includes('shadow')) shadows(1);
  }
  return raw;
}

function evaluate(raw, seed) {
  if (raw.edges.length > 26) return null;
  const lv = E.prepare(raw);
  if (lv.shadows.some(s => s.path[0] === raw.start || s.path[1 % s.path.length] === raw.start)) return null;
  const A = E.solve(lv);
  if (!A || !A.plan) return null;
  const C = E.solve(lv, null, { ignoreGates: true, ignoreShadows: true });
  const D = lv.shadows.length ? E.solve(lv, null, { ignoreShadows: true }) : A;
  let st = E.initialState(lv), waits = 0, segs = 0, repaint = 0;
  for (const tg of A.plan) {
    const res = E.step(lv, st, tg);
    if (res.segs[0].edge === -1) waits++;
    res.segs.forEach(sg => { if (sg.edge !== -1 && !sg.painted) repaint++; });
    segs += res.segs.length;
    st = res.state;
  }
  const actions = A.plan.length;
  const flow = segs / actions;
  const mech = C && C.plan ? A.time - C.time : 0;
  const redundancy = repaint / Math.max(1, segs - waits);
  const shadowEffect = D && D.plan ? A.time - D.time : 6;
  const fail = failRate(lv, rng(seed || 1), 160);
  // do ice / embers actually change things? the best line without them must not work with them
  let matters = true;
  if ((raw.ice && raw.ice.length) || (raw.embers && raw.embers.length)) {
    const plain = E.prepare(Object.assign({}, raw, { ice: [], embers: [] }));
    const S0 = E.solve(plain);
    if (S0 && S0.plan) {
      let s0 = E.initialState(lv), ok = true;
      for (const tg of S0.plan) { const r2 = E.step(lv, s0, tg); if (!r2) { ok = false; break; } s0 = r2.state; }
      matters = !(ok && s0.status === 'won' && s0.t === S0.time);
    }
  }
  const score = fail * 22 + Math.min(mech, 6) * 1.5 + Math.min(actions, 12) * 0.5 + flow * 2 - waits * 2 +
    (lv.shadows.length ? Math.min(shadowEffect, 5) * 1.5 : 0);
  return { time: A.time, actions, waits, flow: +flow.toFixed(2), mech, shadowEffect, redundancy: +redundancy.toFixed(2), matters, fail: +fail.toFixed(2), score: +score.toFixed(1), plan: A.plan };
}

function acceptable(ev, world, stage) {
  if (!ev) return false;
  if (ev.actions < 4 || ev.actions > 20 || ev.time > 48) return false;
  if (ev.waits > 2) return false;
  // difficulty window grows through the world: early levels stay readable
  const lo = 0.3 + 0.4 * stage, hi = 0.86 + 0.13 * stage;
  if (ev.fail < lo || ev.fail > hi) return false;
  if (ev.redundancy > 0.2 + 0.3 * stage) return false;
  if ((world === 4 || world === 7) && ev.shadowEffect < 1) return false;
  if (!ev.matters) return false;
  return true;
}

if (require.main === module) {
  const world = +process.argv[2];
  const seed0 = +process.argv[3] || 1;
  const count = +process.argv[4] || 300;
  const stage = process.argv[5] === undefined ? 0.5 : +process.argv[5];
  const out = [];
  for (let s = seed0; s < seed0 + count; s++) {
    const raw = make(world, s, stage);
    const ev = evaluate(raw, s);
    if (!acceptable(ev, world, stage)) continue;
    delete ev.plan;
    out.push({ seed: s, ...ev, e: raw.edges.length });
  }
  out.sort((a, b) => b.score - a.score);
  out.slice(0, 8).forEach(o => console.log(JSON.stringify(o)));
  console.log('accepted', out.length, 'of', count);
}

module.exports = { make, evaluate, acceptable };
