/*
 * Time Line — game engine
 * Pure, deterministic, turn-based rules shared by the game UI, the hint
 * system and the level verifier (node tool/verify_levels.js).
 *
 * Goal: paint every line with your light.
 *
 * Rules
 *  - The light sits on a point. Crossing one line takes one tick and paints it.
 *  - An action is: send the light along a line, or wait one tick on a ring.
 *  - Flow: arriving on a plain bend (two lines, not a ring, switch, portal or
 *    the start) the light keeps flowing onto the other line until it reaches a
 *    junction, something special, or a line it can't use.
 *  - Line types (third element of an edge):
 *      {d: 1}        one-way: only from the edge's first point to its second
 *      {f: 1}        glass: can be crossed (and painted) only once
 *      {x: 2}        double: needs two crossings to be fully painted
 *      {g: n, c: 1?} switch gate: open unless closed; entering a switch of
 *                    group n flips every gate of that group
 *  - Ice points (ice: [...]): the light doesn't stop on ice, it slides
 *    straight on through it if there is a usable line in the same direction.
 *  - Embers (embers: [...]): entering one ignites every line touching it
 *    (fully painted at once, glass included), then it burns out and can't be
 *    entered again.
 *  - Portals: arriving on one end of a portal pair moves the light to the
 *    other end instantly.
 *  - Shadows walk a fixed looping route, one point per tick. Ending a tick on
 *    a shadow's point, or swapping places with it, means you are caught.
 *    Their lines still need painting: slip in while they are away.
 *  - The level is cleared the moment every line is fully painted.
 */
(function (root) {
  'use strict';

  function gcd(a, b) { while (b) { const t = b; b = a % b; a = t; } return a; }
  function lcm(a, b) { return (a * b) / gcd(a, b); }

  function prepare(raw) {
    const lv = {
      id: raw.id,
      name: raw.name,
      tip: raw.tip || '',
      par: raw.par || 0,
      nodes: raw.nodes.map(p => ({ x: p[0], y: p[1] })),
      edges: [],
      adj: [],
      start: raw.start,
      switches: {},
      portal: {},
      portals: (raw.portals || []).map(p => p.slice()),
      shadows: (raw.shadows || []).map(path => ({ path: path.slice() })),
      rest: raw.rest ? raw.rest.slice() : null,
      cycle: 1,
      groups: 0,
      allMask: 0,
      dblMask: 0,
      flow: [],
    };
    for (let i = 0; i < lv.nodes.length; i++) lv.adj.push([]);
    raw.edges.forEach((e, i) => {
      const gate = e[2] || null;
      const edge = {
        a: e[0], b: e[1], gate, i,
        glass: !!(gate && gate.f), oneway: !!(gate && gate.d), double: !!(gate && gate.x === 2),
        sw: gate && gate.g !== undefined ? gate : null,
      };
      if (edge.sw) lv.groups = Math.max(lv.groups, gate.g + 1);
      lv.edges.push(edge);
      lv.allMask |= (1 << i);
      if (edge.double) lv.dblMask |= (1 << i);
      lv.adj[e[0]].push({ to: e[1], edge: i });
      lv.adj[e[1]].push({ to: e[0], edge: i });
    });
    Object.keys(raw.switches || {}).forEach(k => {
      lv.switches[+k] = raw.switches[k];
      lv.groups = Math.max(lv.groups, raw.switches[k] + 1);
    });
    lv.portals.forEach(([a, b]) => { lv.portal[a] = b; lv.portal[b] = a; });
    lv.shadows.forEach(s => { lv.cycle = lcm(lv.cycle, s.path.length); });
    lv.ice = lv.nodes.map(() => false);
    (raw.ice || []).forEach(i => { lv.ice[i] = true; });
    lv.emberBit = lv.nodes.map(() => -1);
    (raw.embers || []).forEach((i, k) => { lv.emberBit[i] = k; });
    lv.flow = lv.nodes.map((_, i) =>
      lv.adj[i].length === 2 && !canRest(lv, i) && i !== lv.start && !lv.ice[i] &&
      lv.switches[i] === undefined && lv.portal[i] === undefined);
    return lv;
  }

  function initialState(lv) {
    const b = lv.emberBit[lv.start];
    return { pos: lv.start, t: 0, tog: 0, p1: 0, p2: 0, em: b >= 0 ? (1 << b) : 0, moves: 0, status: 'play' };
  }

  function switchOpen(gate, tog) {
    const flipped = ((tog >> gate.g) & 1) === 1;
    return flipped ? !!gate.c : !gate.c;
  }

  /** Why a line can't be used from `from` right now: '' if it can. */
  function blockReason(lv, st, from, edgeIndex) {
    const e = lv.edges[edgeIndex];
    if (e.oneway && from !== e.a) return 'oneway';
    if (e.glass && ((st.p1 >> edgeIndex) & 1)) return 'broken';
    if (e.sw && !switchOpen(e.sw, st.tog)) return 'closed';
    const to = e.a === from ? e.b : e.a;
    const eb = lv.emberBit[to];
    if (eb >= 0 && ((st.em >> eb) & 1)) return 'burned';
    return '';
  }

  /** 0, 1 or 2 coats of paint on a line (glass and plain lines max out at 1). */
  function paintLevel(st, edgeIndex) {
    return ((st.p1 >> edgeIndex) & 1) + ((st.p2 >> edgeIndex) & 1);
  }

  function isPainted(lv, st) {
    return (st.p1 & lv.allMask) === lv.allMask && (st.p2 & lv.dblMask) === lv.dblMask;
  }

  function paintedCount(lv, st) {
    let n = 0, total = 0;
    lv.edges.forEach((e, i) => {
      const need = e.double ? 2 : 1;
      total += need;
      n += Math.min(need, paintLevel(st, i));
    });
    return { n, total };
  }

  function shadowAt(shadow, t) {
    return shadow.path[t % shadow.path.length];
  }

  function canRest(lv, node) {
    return !lv.rest || lv.rest.indexOf(node) !== -1;
  }

  // one tick: cross one line (or wait). Returns null if not allowed.
  function tick(lv, st, target) {
    let edge = -1;
    if (target === st.pos) {
      if (!canRest(lv, st.pos)) return null;
    } else {
      const link = lv.adj[st.pos].find(n => n.to === target);
      if (!link || blockReason(lv, st, st.pos, link.edge)) return null;
      edge = link.edge;
    }
    const nt = st.t + 1;
    let { tog, p1, p2, em } = st;
    let toggled = -1, painted = 0, warp = -1;
    const ignite = [];
    if (edge !== -1) {
      const bit = 1 << edge;
      if (!(p1 & bit)) { p1 |= bit; painted = 1; }
      else if (lv.edges[edge].double && !(p2 & bit)) { p2 |= bit; painted = 2; }
      if (lv.switches[target] !== undefined) { toggled = lv.switches[target]; tog ^= (1 << toggled); }
      if (lv.emberBit[target] >= 0) {
        em |= (1 << lv.emberBit[target]);
        lv.adj[target].forEach(n => {
          const b2 = 1 << n.edge, dbl = lv.edges[n.edge].double;
          if (!(p1 & b2) || (dbl && !(p2 & b2))) ignite.push(n.edge);
          p1 |= b2;
          if (dbl) p2 |= b2;
        });
      }
    }
    let pos = target;
    if (edge !== -1 && lv.portal[target] !== undefined) { warp = lv.portal[target]; pos = warp; }
    let caughtBy = -1;
    lv.shadows.forEach((s, i) => {
      const before = shadowAt(s, st.t), after = shadowAt(s, nt);
      if (caughtBy === -1 && (after === pos || (edge !== -1 && before === target && after === st.pos))) caughtBy = i;
    });
    const next = { pos, t: nt, tog, p1, p2, em, moves: st.moves, status: 'play' };
    if (caughtBy !== -1) next.status = 'caught';
    else if (isPainted(lv, next)) next.status = 'won';
    return { state: next, seg: { from: st.pos, to: target, warp, edge, t: st.t, toggled, painted, ignite, caughtBy } };
  }

  /**
   * Apply one action (including any flow that follows it).
   * Returns null if the action is not possible, otherwise
   * { state, segs: [ {from,to,warp,edge,t,toggled,painted,caughtBy} ... ] }.
   */
  function step(lv, st, target) {
    if (st.status !== 'play') return null;
    const res = tick(lv, st, target);
    if (!res) return null;
    const segs = [res.seg];
    let cur = res.state, prev = st.pos;
    let guard = 0;
    while (cur.status === 'play' && segs[segs.length - 1].edge !== -1 && segs[segs.length - 1].warp === -1 &&
      (lv.flow[cur.pos] || lv.ice[cur.pos]) && guard++ < 64) {
      let nxt;
      if (lv.ice[cur.pos]) {
        // slide straight on
        const A = lv.nodes[prev], B = lv.nodes[cur.pos];
        const dx = Math.sign(B.x - A.x), dy = Math.sign(B.y - A.y);
        nxt = lv.adj[cur.pos].find(n => {
          const N = lv.nodes[n.to];
          return Math.sign(N.x - B.x) === dx && Math.sign(N.y - B.y) === dy;
        });
      } else {
        nxt = lv.adj[cur.pos].find(n => n.to !== prev);
      }
      if (!nxt || blockReason(lv, cur, cur.pos, nxt.edge)) break;
      const r = tick(lv, cur, nxt.to);
      prev = cur.pos;
      cur = r.state;
      segs.push(r.seg);
    }
    cur.moves = st.moves + 1;
    return { state: cur, segs };
  }

  /** Every action possible right now: [{ target, end, nodes }]. */
  function options(lv, st) {
    const out = [];
    const targets = [st.pos].concat(lv.adj[st.pos].map(n => n.to));
    targets.forEach(target => {
      const r = step(lv, st, target);
      if (r) out.push({ target, end: r.state.pos, nodes: r.segs.map(s => s.to), state: r.state });
    });
    return out;
  }

  /**
   * Fastest plan (fewest ticks) to paint everything.
   * opts.ignoreGates / opts.ignoreShadows help the level tools.
   * Returns { plan: [targets], time } or null.
   */
  function solve(lv, from, opts) {
    opts = opts || {};
    let view = lv;
    if (opts.ignoreGates || opts.ignoreShadows) {
      view = Object.assign({}, lv, {
        edges: opts.ignoreGates ? lv.edges.map(e => Object.assign({}, e, { glass: false, oneway: false, sw: null })) : lv.edges,
        shadows: opts.ignoreShadows ? [] : lv.shadows,
      });
    }
    const L = view.shadows.length ? lv.cycle : 1;
    const start = from ? Object.assign({}, from) : initialState(lv);
    start.status = 'play';
    const key = s => s.pos + ',' + (s.t % L) + ',' + s.tog + ',' + s.p1 + ',' + s.p2 + ',' + s.em;
    const best = new Map();
    const buckets = [[{ s: start, plan: [] }]];
    best.set(key(start), start.t);
    const limit = start.t + 200;
    const maxStates = opts.maxStates || 250000;
    // optional time budget (ms): give up as "capped" instead of stalling a frame
    const clock = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();
    const deadline = opts.budgetMs ? clock() + opts.budgetMs : Infinity;
    let ticks = 0;
    for (let t = start.t; t <= limit && best.size < maxStates; t++) {
      const bucket = buckets[t - start.t];
      if (!bucket) continue;
      for (const item of bucket) {
        if (item.done) return { plan: item.plan, time: item.s.t - start.t };
        const s = item.s;
        if (best.get(key(s)) < s.t) continue;
        if ((++ticks & 255) === 0 && clock() > deadline) return { capped: true, plan: null };
        const targets = [s.pos].concat(view.adj[s.pos].map(n => n.to));
        for (const target of targets) {
          const r = step(view, s, target);
          if (!r || r.state.status === 'caught') continue;
          const plan = item.plan.concat([target]);
          const idx = r.state.t - start.t;
          if (r.state.status === 'won') {
            (buckets[idx] = buckets[idx] || []).push({ s: r.state, plan, done: true });
            continue;
          }
          const k = key(r.state);
          if (best.has(k) && best.get(k) <= r.state.t) continue;
          best.set(k, r.state.t);
          (buckets[idx] = buckets[idx] || []).push({ s: r.state, plan });
        }
      }
    }
    // null = no way to finish; { capped } = the search gave up before knowing
    return best.size >= maxStates ? { capped: true, plan: null } : null;
  }

  const api = {
    prepare, initialState, switchOpen, blockReason, paintLevel, isPainted, paintedCount,
    shadowAt, canRest, step, options, solve,
  };
  root.TLEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
