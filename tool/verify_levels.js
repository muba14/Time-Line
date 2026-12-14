// Verifies every level: valid structure, solvable, stored par is the fastest
// time, and the best line replays through the real step() rules.
// Usage: node tool/verify_levels.js   (exit code 1 on any problem)
const E = require('../assets/game/engine.js');
const { WORLDS, LEVELS } = require('../assets/game/levels.js');

let failures = 0;
const fail = (id, msg) => { failures++; console.error(`✗ ${id}: ${msg}`); };

const ids = new Set();
LEVELS.forEach(raw => {
  const id = raw.id;
  if (ids.has(id)) fail(id, 'duplicate id');
  ids.add(id);
  const n = raw.nodes.length;
  const inRange = i => Number.isInteger(i) && i >= 0 && i < n;
  if (!inRange(raw.start)) return fail(id, 'start out of range');
  if (raw.edges.length > 30) fail(id, 'too many lines for the paint bitmask');
  const seenPos = new Set();
  raw.nodes.forEach(p => { const k = p.join(','); if (seenPos.has(k)) fail(id, 'two points share ' + k); seenPos.add(k); });
  const seenEdge = new Set();
  raw.edges.forEach(e => {
    if (!inRange(e[0]) || !inRange(e[1]) || e[0] === e[1]) fail(id, 'bad line ' + JSON.stringify(e));
    const k = [e[0], e[1]].sort((a, b) => a - b).join('-');
    if (seenEdge.has(k)) fail(id, 'duplicate line ' + k);
    seenEdge.add(k);
  });
  (raw.rest || []).forEach(v => { if (!inRange(v)) fail(id, 'bad ring ' + v); });
  (raw.ice || []).concat(raw.embers || []).forEach(v => { if (!inRange(v) || v === raw.start) fail(id, 'bad ice/ember ' + v); });
  (raw.portals || []).forEach(p => { if (!inRange(p[0]) || !inRange(p[1]) || p[0] === p[1]) fail(id, 'bad portal'); });
  (raw.shadows || []).forEach(s => {
    s.forEach((v, i) => {
      const w = s[(i + 1) % s.length];
      if (v !== w && !seenEdge.has([v, w].sort((a, b) => a - b).join('-'))) fail(id, `shadow jumps ${v}->${w}`);
    });
  });

  const lv = E.prepare(raw);
  const sol = E.solve(lv);
  if (!sol) return fail(id, 'unsolvable');
  if (sol.time !== raw.par) fail(id, `par ${raw.par} but fastest is ${sol.time}`);
  let st = E.initialState(lv);
  for (const target of sol.plan) {
    const res = E.step(lv, st, target);
    if (!res) return fail(id, 'plan step rejected');
    st = res.state;
  }
  if (st.status !== 'won') fail(id, 'plan does not paint everything');
  if (st.t !== raw.par) fail(id, 'replayed time differs from par');
  console.log(`✓ ${id.padEnd(4)} ${raw.name.padEnd(14)} par ${String(raw.par).padStart(2)}  ${sol.plan.length} moves  ${raw.edges.length} lines`);
});

if (WORLDS.length * 10 !== LEVELS.length) fail('all', 'expected 10 levels per world');
if (failures) { console.error(`\n${failures} problem(s)`); process.exit(1); }
console.log(`\nAll ${LEVELS.length} levels verified.`);
