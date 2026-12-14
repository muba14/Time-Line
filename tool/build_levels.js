// Builds assets/game/levels.js: a handmade first level plus generated puzzles
// picked by score inside a difficulty band (number of moves of the best line).
// Usage: node tool/build_levels.js
const fs = require('fs');
const path = require('path');
const E = require('../assets/game/engine.js');
const G = require('./gen_levels.js');

const hand = {
  'First Light': {
    tip: 'Swipe or tap to send your light. Paint every line to clear the board.',
    nodes: [[1, 4], [1, 3], [1, 2], [0, 2], [2, 2], [1, 1], [1, 0]],
    edges: [[0, 1], [1, 2], [2, 3], [2, 4], [2, 5], [5, 6]],
    start: 0, rest: [],
  },
};

// Each world: ten names; the first one carries a tip. Slot 0 of Dawn is handmade.
// Difficulty (stage and the move band) rises from slot 0 to slot 9.
const WORLD_DEFS = [
  ['Dawn', ['First Light', 'Glass', 'Glow', 'Spark', 'Pulse', 'Candle', 'Lantern', 'Halo', 'Sunrise', 'Daybreak'], 'Glass lines can be crossed only once. Find a single stroke.'],
  ['Prism', ['Prism', 'Refract', 'Spectrum', 'Facet', 'Beam', 'Rainbow', 'Lens', 'Mirage', 'Hue', 'Aurora'], 'Double lines need two passes. Arrows only go one way.'],
  ['Warp', ['Portal', 'Key', 'Flip Side', 'Lattice', 'Wormhole', 'Circuit', 'Gateway', 'Fold', 'Loop', 'Paradox'], 'Step into a portal and you come out of its twin.'],
  ['Shadow', ['Shadow', 'Patrol', 'Dusk', 'Hide and Seek', 'Watcher', 'Penumbra', 'Umbra', 'Night Shift', 'Phantom', 'Midnight'], 'Shadows move when you move. Paint their lines while they are away. Rings let you wait.'],
  ['Frost', ['Frost', 'Glide', 'Icicle', 'Drift', 'Slipstream', 'Glacier', 'Snowfall', 'Crystal', 'Blizzard', 'Permafrost'], 'Ice won\'t hold your light: it slides straight on through.'],
  ['Ember', ['Ember', 'Cinder', 'Ash', 'Kindle', 'Flicker', 'Smolder', 'Wildfire', 'Blaze', 'Inferno', 'Phoenix'], 'Embers burn out once you enter them. One visit each.'],
  ['Eclipse', ['Eclipse', 'Corona', 'Totality', 'Twilight', 'Moonrise', 'Nightfall', 'Penumbral', 'Lunar', 'Blackout', 'Solstice'], 'Shadows, portals and ice together. Time your jumps.'],
  ['Infinity', ['Infinity', 'Nexus', 'Orbit', 'Vortex', 'Horizon', 'Zenith', 'Nebula', 'Singularity', 'Supernova', 'Time Line'], 'Everything you have learned, all at once.'],
];
const worlds = WORLD_DEFS.map(([name, names, tip], wi) => ({
  name,
  levels: names.map((n, k) => {
    if (wi === 0 && k === 0) return [n];
    const slot = wi === 0 ? k - 1 : k;              // Dawn's generated levels start one later
    const stage = Math.min(1, 0.05 + slot / 8.5);
    const lo = 5 + Math.round(slot * 0.8), hi = 9 + Math.round(slot * 1.1);
    // line count band: about 13-14 on average, growing through the world
    const eLo = 10 + Math.round(slot * 0.4), eHi = 13 + Math.round(slot * 0.4);
    const extra = (wi === 2 && k === 1) ? 'A switch flips every gate of its colour.' : undefined;
    return [n, stage, lo, hi, slot === 0 ? tip : extra, eLo, eHi];
  }),
}));

const SEEDS = +(process.env.SEEDS || 450);

// ONLY=0,1,2 builds just those worlds into a part file; MERGE=1 joins the parts.
const ONLY = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null;
const PART = n => path.join(require('os').tmpdir(), `tl_levels_part_${n}.json`);
const out = [];
if (process.env.MERGE) {
  worlds.forEach((w, wi) => { JSON.parse(fs.readFileSync(PART(wi), 'utf8')).forEach(l => out.push(l)); });
}
worlds.forEach((w, wi) => {
  if (process.env.MERGE || (ONLY && ONLY.indexOf(wi) === -1)) return;
  const usedSeeds = new Set();
  w.levels.forEach(([name, stage, lo, hi, tip, eLo, eHi], li) => {
    let raw, info = '';
    if (stage === undefined) {
      raw = JSON.parse(JSON.stringify(hand[name]));
    } else {
      let best = null;
      for (const widen of [0, 2, 4]) {
        for (let s = 1; s <= SEEDS && !(best && widen); s++) {
          if (usedSeeds.has(s)) continue;
          const cand = G.make(wi + 1, s, stage);
          const ev = G.evaluate(cand, s);
          if (!G.acceptable(ev, wi + 1, stage) || ev.actions < lo - widen || ev.actions > hi + widen) continue;
          if (cand.edges.length < eLo - (widen ? 1 : 0) || cand.edges.length > eHi + (widen ? 1 : 0)) continue;
          // world 3: the tutorial levels must actually use their new piece
          if (name === 'Key' && !Object.keys(cand.switches).length) continue;
          if (name === 'Portal' && Object.keys(cand.switches).length) continue;
          if (!best || ev.score > best.ev.score) best = { seed: s, ev, cand };
        }
        if (best) break;
      }
      if (!best) throw new Error('no candidate for ' + name);
      usedSeeds.add(best.seed);
      raw = best.cand;
      if (tip) raw.tip = tip;
      info = `seed ${best.seed} score ${best.ev.score} fail ${best.ev.fail} waits ${best.ev.waits} flow ${best.ev.flow}`;
    }
    const minX = Math.min(...raw.nodes.map(p => p[0])), minY = Math.min(...raw.nodes.map(p => p[1]));
    raw.nodes = raw.nodes.map(([x, y]) => [x - minX, y - minY]);
    const sol = E.solve(E.prepare(raw));
    if (!sol) throw new Error('unsolvable ' + name);
    const lvl = { world: wi, id: `${wi + 1}-${li + 1}`, name, par: sol.time };
    if (raw.tip) lvl.tip = raw.tip;
    Object.assign(lvl, { nodes: raw.nodes, edges: raw.edges, start: raw.start, rest: raw.rest || [] });
    if (raw.switches && Object.keys(raw.switches).length) lvl.switches = raw.switches;
    if (raw.portals && raw.portals.length) lvl.portals = raw.portals;
    if (raw.shadows && raw.shadows.length) lvl.shadows = raw.shadows;
    if (raw.ice && raw.ice.length) lvl.ice = raw.ice;
    if (raw.embers && raw.embers.length) lvl.embers = raw.embers;
    out.push(lvl);
    console.log(lvl.id.padEnd(5), name.padEnd(14), 'par', String(sol.time).padStart(2), 'moves', String(sol.plan.length).padStart(2), info);
  });
});

if (ONLY) {
  ONLY.forEach(wi => fs.writeFileSync(PART(wi), JSON.stringify(out.filter(l => l.world === wi))));
  process.exit(0);
}
const body = `/* Time Line — levels. Generated by tool/build_levels.js, verified by tool/verify_levels.js */
(function (root) {
  const WORLDS = ${JSON.stringify(worlds.map(w => w.name))};
  const LEVELS = [
${out.map(l => '    ' + JSON.stringify(l)).join(',\n')}
  ];
  root.TL_WORLDS = WORLDS;
  root.TL_LEVELS = LEVELS;
  if (typeof module !== 'undefined' && module.exports) module.exports = { WORLDS, LEVELS };
})(typeof window !== 'undefined' ? window : globalThis);
`;
fs.writeFileSync(path.join(__dirname, '../assets/game/levels.js'), body);
