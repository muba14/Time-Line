/* Time Line — rendering, input, menus, sound. Rules live in engine.js. */
(function () {
  'use strict';

  const E = window.TLEngine;
  const LEVELS = window.TL_LEVELS;
  const WORLDS = window.TL_WORLDS;
  const WORLD_DESC = [
    'Paint every line. Glass takes a single stroke.',
    'Double lines and one-way arrows.',
    'Portals and switches bend the board.',
    'They move when you move.',
    'Ice never holds your light. It slides straight on.',
    'Embers ignite every line they touch. Once.',
    'Shadows, portals and ice share the night.',
    'Everything at once. The last line.',
  ];
  const WORLD_COLORS = ['#4df3ff', '#ffb547', '#b48cff', '#ff3b5c', '#bfefff', '#ff8a3d', '#8f7bff', '#ffffff'];

  const C = {
    bg0: '#050816', bg1: '#0b1433', line: '#1d2a57', dim: '#4a5ca0',
    cyan: '#4df3ff', red: '#ff3b5c', text: '#dce6ff', white: '#ffffff',
  };
  const GROUP = ['#ff4fd8', '#9dff6a', '#ffd84d'];
  const GLASS = '#9fdcff';
  const PORTAL = ['#b48cff', '#ff9d5c', '#5cffc4'];
  const ICE = '#bfefff';
  const EMBER = '#ff8a3d';
  const MOVE_MS = 200;
  const SEG_MS = 125;
  const JUMP_MS = 240;
  const now = () => performance.now();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const $ = s => document.querySelector(s);

  // ------------------------------------------------------------------ save
  const SAVE_KEY = 'time_line_save_v2';
  // unlockAll = test mode: every level open + bonus crystals; off by default, switch on in Settings
  const save = { v: 2, stars: {}, sound: true, haptics: true, unlockAll: false, spent: 0, owned: [], equip: {} };
  function mergeSave(o) {
    if (!o || typeof o !== 'object' || o.v !== 2) {
      if (o && typeof o === 'object') {
        if (typeof o.sound === 'boolean') save.sound = o.sound;
        if (typeof o.haptics === 'boolean') save.haptics = o.haptics;
      }
      return;
    }
    if (o.stars) Object.keys(o.stars).forEach(k => { save.stars[k] = Math.max(save.stars[k] || 0, +o.stars[k] || 0); });
    if (typeof o.sound === 'boolean') save.sound = o.sound;
    if (typeof o.haptics === 'boolean') save.haptics = o.haptics;
    if (typeof o.unlockAll === 'boolean') save.unlockAll = o.unlockAll;
    if (typeof o.spent === 'number') save.spent = Math.max(save.spent, o.spent);
    if (Array.isArray(o.owned)) o.owned.forEach(x => { if (typeof x === 'string' && save.owned.indexOf(x) === -1) save.owned.push(x); });
    if (o.equip && typeof o.equip === 'object') Object.keys(o.equip).forEach(k => { if (typeof o.equip[k] === 'string') save.equip[k] = o.equip[k]; });
  }
  try { const s = localStorage.getItem(SAVE_KEY); if (s) mergeSave(JSON.parse(s)); } catch (e) { /* storage unavailable */ }
  function host(msg) {
    try { if (window.TimeLineHost) window.TimeLineHost.postMessage(JSON.stringify(msg)); } catch (e) { /* no host */ }
  }
  function persist() {
    const s = JSON.stringify(save);
    try { localStorage.setItem(SAVE_KEY, s); } catch (e) { /* ignore */ }
    host({ type: 'save', data: s });
  }
  function buzz(kind) {
    if (!save.haptics) return;
    if (window.TimeLineHost) host({ type: 'haptic', kind });
    else if (navigator.vibrate) { try { navigator.vibrate(kind === 'heavy' ? 40 : kind === 'medium' ? 18 : 8); } catch (e) { /* ignore */ } }
  }

  // ----------------------------------------------------------------- sound
  const Sound = (() => {
    let ac = null, master = null, wet = null;
    function ensure() {
      if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain(); master.gain.value = 0.55; master.connect(ac.destination);
      const delay = ac.createDelay(1.0); delay.delayTime.value = 0.27;
      const fb = ac.createGain(); fb.gain.value = 0.33;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2000;
      delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(master);
      wet = ac.createGain(); wet.gain.value = 0.4; wet.connect(delay);
      return ac;
    }
    function tone(freq, o) {
      if (!save.sound) return;
      const a = ensure(); if (!a) return;
      o = Object.assign({ type: 'sine', dur: 0.35, vol: 0.15, attack: 0.006, when: 0, slide: 0, wet: true }, o);
      const t0 = a.currentTime + o.when;
      const osc = a.createOscillator(); osc.type = o.type;
      osc.frequency.setValueAtTime(freq, t0);
      if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t0 + o.dur);
      const g = a.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(o.vol, t0 + o.attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
      osc.connect(g); g.connect(master); if (o.wet) g.connect(wet);
      osc.start(t0); osc.stop(t0 + o.dur + 0.05);
    }
    const SCALE = [0, 3, 5, 7, 10];
    const note = i => { const oct = Math.floor(i / 5), d = ((i % 5) + 5) % 5; return 220 * Math.pow(2, (SCALE[d] + 12 * oct) / 12); };
    return {
      unlock() { ensure(); },
      // painting climbs the scale as the board fills up
      paint(i, fresh) { const n = 5 + Math.min(i, 14); tone(note(n), { type: 'triangle', dur: 0.42, vol: fresh ? 0.13 : 0.07 }); if (fresh) tone(note(n) * 2, { dur: 0.22, vol: 0.03 }); },
      wait() { tone(note(2), { dur: 0.32, vol: 0.11 }); tone(note(4), { dur: 0.2, vol: 0.03, when: 0.03 }); },
      sw() { tone(note(9), { dur: 0.5, vol: 0.1 }); tone(note(12), { dur: 0.6, vol: 0.08, when: 0.08 }); },
      warp() { tone(330, { dur: 0.3, vol: 0.08, slide: 990 }); tone(660, { dur: 0.35, vol: 0.04, slide: 1320, when: 0.05 }); },
      glass() { [2400, 1900, 2700].forEach((f, i) => tone(f, { type: 'triangle', dur: 0.1, vol: 0.025, when: i * 0.025, slide: f * 0.7 })); },
      blocked() { tone(120, { dur: 0.18, vol: 0.16, slide: 70, wet: false }); },
      caught() { tone(220, { type: 'sawtooth', dur: 0.75, vol: 0.06, slide: 55 }); tone(233, { type: 'sawtooth', dur: 0.75, vol: 0.045, slide: 58 }); },
      win() { [7, 9, 10, 12, 14, 15, 17].forEach((n, i) => tone(note(n), { type: 'triangle', dur: 0.8, vol: 0.09, when: i * 0.07 })); },
      ice() { tone(1320, { dur: 0.3, vol: 0.04, slide: 1760 }); },
      ignite() { tone(160, { type: 'sawtooth', dur: 0.35, vol: 0.05, slide: 60, wet: false }); [880, 1170, 1480].forEach((f, i) => tone(f, { type: 'triangle', dur: 0.25, vol: 0.05, when: 0.03 + i * 0.04 })); },
      rewind() { tone(880, { dur: 0.2, vol: 0.05, slide: 330 }); },
      ui() { tone(1760, { dur: 0.06, vol: 0.025, wet: false }); },
    };
  })();

  // ---------------------------------------------------------------- canvas
  const cv = $('#c');
  let ctx = cv.getContext('2d');
  let W = 0, H = 0, DPR = 1;
  const stars = Array.from({ length: 90 }, (_, i) => ({
    x: (Math.sin(i * 91.7) * 0.5 + 0.5), y: (Math.sin(i * 37.3 + 1) * 0.5 + 0.5),
    r: 0.4 + ((i * 7) % 10) / 10 * 1.1, p: i * 1.7,
  }));

  // Layers: #bg (gradient + stars) and #clock (rotated with CSS) are drawn
  // once; the game canvas on top only holds the board and is cleared each frame.
  const bgEl = $('#bg'), clockEl = $('#dial');
  function buildLayers() {
    bgEl.width = cv.width; bgEl.height = cv.height;
    bgEl.style.width = W + 'px'; bgEl.style.height = H + 'px';
    const b = bgEl.getContext('2d');
    b.setTransform(DPR, 0, 0, DPR, 0, 0);
    const g = b.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, Math.max(W, H) * 0.85);
    g.addColorStop(0, C.bg1); g.addColorStop(1, C.bg0);
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    b.fillStyle = C.star || '#9fb4ff';
    stars.forEach((st, i) => {
      b.globalAlpha = 0.12 + 0.2 * ((i * 37) % 10) / 10;
      b.beginPath(); b.arc(st.x * W, st.y * H, st.r, 0, Math.PI * 2); b.fill();
    });
    b.globalAlpha = 1;
    const R = Math.min(W, H) * 0.46, size = Math.ceil((R + 4) * 2);
    clockEl.width = Math.ceil(size * DPR); clockEl.height = Math.ceil(size * DPR);
    clockEl.style.width = size + 'px'; clockEl.style.height = size + 'px';
    const c = clockEl.getContext('2d');
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.translate(size / 2, size / 2);
    c.strokeStyle = '#7f95ff';
    c.globalAlpha = 0.05; c.lineWidth = 1; c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.stroke();
    c.globalAlpha = 0.07;
    for (let k = 0; k < 60; k++) {
      const a = k / 60 * Math.PI * 2, l = k % 5 === 0 ? 14 : 6;
      c.lineWidth = k % 5 === 0 ? 1.4 : 1;
      c.beginPath(); c.moveTo(Math.cos(a) * R, Math.sin(a) * R); c.lineTo(Math.cos(a) * (R - l), Math.sin(a) * (R - l)); c.stroke();
    }
  }

  function resize() {
    // 2x is sharp on every phone; 3x canvases cost more than twice the work
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    buildLayers();
    layoutBoard();
  }
  window.addEventListener('resize', resize);

  // ----------------------------------------------------------------- state
  let screen = 'title';
  let currentWorld = 0;
  let clockAngle = 0;
  const G = {
    index: -1, raw: null, lv: null, st: null, history: [],
    anim: null, queue: [], hint: null, usedHint: false, rewound: false, fx: [], particles: [], trail: [],
    gateVis: [], nodeDist: [], edgeDelay: [], revealStep: 85, introAt: 0,
    layout: { s: 1, ox: 0, oy: 0, unit: 80 }, shakeUntil: 0, flashUntil: 0, winAt: 0, ended: false,
    tipTimer: 0, preview: [], runId: 0,
  };

  const isDone = i => (save.stars[LEVELS[i].id] || 0) > 0;
  const isUnlocked = i => save.unlockAll || i === 0 || isDone(i - 1);
  const worldLevels = w => LEVELS.map((l, i) => i).filter(i => LEVELS[i].world === w);

  // --------------------------------------------------------------- screens
  function show(name) {
    screen = name;
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === name));
    if (name === 'worlds') renderWorlds();
    if (name === 'levels') renderLevels();
    if (name === 'game') requestAnimationFrame(layoutBoard);
    if (typeof updateWallets === 'function') updateWallets();
  }

  function gemRow(n) {
    let h = '<span class="gems">';
    for (let i = 0; i < 3; i++) h += `<i class="${i < n ? 'on' : ''}"></i>`;
    return h + '</span>';
  }

  function renderWorlds() {
    const list = $('#world-list');
    list.innerHTML = '';
    WORLDS.forEach((name, w) => {
      const idx = worldLevels(w);
      const unlocked = isUnlocked(idx[0]);
      const done = idx.filter(isDone).length;
      const gems = idx.reduce((a, i) => a + (save.stars[LEVELS[i].id] || 0), 0);
      const b = document.createElement('button');
      b.className = 'world' + (unlocked ? '' : ' locked');
      let track = '';
      idx.forEach((i, k) => { track += (k ? '<b></b>' : '') + `<i class="${isDone(i) ? 'done' : ''}"></i>`; });
      b.innerHTML = `<div class="num">0${w + 1}</div><div class="name">${name}</div>
        <div class="desc">${unlocked ? WORLD_DESC[w] : 'Finish ' + WORLDS[w - 1] + ' to unlock.'}</div>
        <div class="track">${track}</div>
        <div class="meta">${unlocked ? gems + ' / ' + idx.length * 3 + ' ◆' : 'locked'}</div>
        <div class="accent" style="border-color:${WORLD_COLORS[w]}"></div>`;
      b.addEventListener('click', () => {
        Sound.ui();
        if (!unlocked) { buzz('light'); return; }
        currentWorld = w; show('levels');
      });
      if (done === idx.length) b.querySelector('.num').style.color = WORLD_COLORS[w];
      list.appendChild(b);
    });
  }

  function renderLevels() {
    $('#levels-title').textContent = WORLDS[currentWorld];
    const idx = worldLevels(currentWorld);
    const gems = idx.reduce((a, i) => a + (save.stars[LEVELS[i].id] || 0), 0);
    $('#levels-stars').textContent = gems + ' ◆';
    const list = $('#level-list');
    list.innerHTML = '<div class="lvl-list"></div>';
    const wrap = list.firstChild;
    let nextMarked = false;
    idx.forEach(i => {
      const l = LEVELS[i];
      const unlocked = isUnlocked(i);
      const done = isDone(i);
      const next = unlocked && !done && !nextMarked;
      if (next) nextMarked = true;
      const b = document.createElement('button');
      b.className = 'lvl' + (done ? ' done' : '') + (next ? ' next' : '') + (unlocked ? '' : ' locked');
      b.innerHTML = `<div class="dot">${l.id}</div><div class="info"><div class="lname">${l.name}</div>
        <div class="lmeta">${done ? gemRow(save.stars[l.id]) : ''}<span>${unlocked ? l.edges.length + ' lines · par ' + l.par : 'locked'}</span></div></div>`;
      b.addEventListener('click', () => {
        Sound.ui();
        if (!unlocked) { buzz('light'); return; }
        startLevel(i);
      });
      wrap.appendChild(b);
    });
  }

  // ---------------------------------------------------------------- level
  function startLevel(i, quick) {
    hideOverlay();
    G.runId++;
    G.dead = true; G.raw = LEVELS[i]; clearDead();
    G.index = i;
    G.raw = LEVELS[i];
    G.lv = E.prepare(G.raw);
    G.st = E.initialState(G.lv);
    G.history = [];
    G.anim = null; G.queue = []; G.hint = null; G.usedHint = false; G.rewound = false;
    G.fx = []; G.particles = []; G.trail = []; G.ended = false; G.winAt = 0;
    G.gateVis = G.lv.edges.map(e => ({ open: e.sw && !E.switchOpen(e.sw, 0) ? 0 : 1, shake: -1e9 }));
    const d = G.lv.nodes.map(() => 99);
    d[G.lv.start] = 0; const q = [G.lv.start];
    while (q.length) { const v = q.shift(); G.lv.adj[v].forEach(n => { if (d[n.to] === 99) { d[n.to] = d[v] + 1; q.push(n.to); } }); }
    G.lv.portals.forEach(([a, b]) => { if (d[a] === 99) d[a] = d[b]; if (d[b] === 99) d[b] = d[a]; });
    G.nodeDist = d.map(v => (v === 99 ? 6 : v));
    G.revealStep = quick ? 30 : 85;
    G.edgeDelay = G.lv.edges.map(e => Math.min(G.nodeDist[e.a], G.nodeDist[e.b]) * G.revealStep);
    G.introAt = now() + (quick ? 0 : 1050);
    $('#hud-id').textContent = G.raw.id;
    $('#hud-name').textContent = G.raw.name;
    $('#btn-wait').style.visibility = G.lv.rest && G.lv.rest.length ? 'visible' : 'hidden';
    buildClock();
    updateHud();
    setTip(G.raw.tip || '');
    show('game');
    if (!quick) {
      $('#banner-id').textContent = WORLDS[G.raw.world] + ' · ' + G.raw.id;
      $('#banner-name').textContent = G.raw.name;
      const b = $('#banner');
      b.classList.add('show');
      clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('show'), 950);
    }
  }

  // HUD ring: how much of the board is painted
  function buildClock() {
    $('#clock-svg').innerHTML = '<circle cx="22" cy="22" r="18" stroke="#1d2a57" stroke-width="3"/>' +
      '<circle id="clock-fill" cx="22" cy="22" r="18" stroke="#4df3ff" stroke-width="3" transform="rotate(-90 22 22)" stroke-dasharray="0 200" style="transition:stroke-dasharray .35s ease;filter:drop-shadow(0 0 3px #4df3ff)"/>';
  }

  function updateHud() {
    const st = G.st;
    const pc = E.paintedCount(G.lv, st);
    $('#hud-moves').textContent = `Lines ${pc.n}/${pc.total} · Time ${st.t} · Par ${G.raw.par}`;
    $('#clock-t').textContent = st.t;
    const len = 2 * Math.PI * 18;
    const fill = $('#clock-fill');
    if (fill) fill.setAttribute('stroke-dasharray', `${(len * pc.n / pc.total).toFixed(1)} 200`);
    G.preview = st.status === 'play' ? E.options(G.lv, st).filter(o => o.target !== st.pos) : [];
    $('#btn-wait').classList.toggle('off', !E.canRest(G.lv, st.pos) || !G.lv.rest || !G.lv.rest.length);
  }

  function setTip(text, flash, keep) {
    const tip = $('#tip');
    clearTimeout(G.tipTimer);
    tip.textContent = text;
    tip.classList.toggle('flash', !!flash);
    if (flash && !keep) G.tipTimer = setTimeout(() => setTip(G.raw ? (G.raw.tip || '') : ''), 2600);
  }

  // --------------------------------------------------------------- layout
  function layoutBoard() {
    if (!G.raw) return;
    const hud = $('#hud').getBoundingClientRect();
    const bar = $('#bar').getBoundingClientRect();
    const top = hud.bottom > 0 ? hud.bottom : 90;
    const bottom = bar.height > 0 ? H - bar.top + 46 : 150;
    const xs = G.raw.nodes.map(n => n[0]), ys = G.raw.nodes.map(n => n[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const bw = maxX - minX, bh = maxY - minY;
    const padX = 46, padY = 34;
    const availW = W - padX * 2, availH = H - top - bottom - padY * 2;
    let s = Math.min(bw ? availW / bw : Infinity, bh ? availH / bh : Infinity);
    s = Math.min(s, 132);
    if (!isFinite(s) || s <= 0) s = 90;
    const cx = W / 2, cy = top + (H - top - bottom) / 2;
    G.layout = { s, ox: cx - (minX + bw / 2) * s, oy: cy - (minY + bh / 2) * s, unit: s };
  }
  function P(i) {
    const n = G.lv.nodes[i];
    return { x: G.layout.ox + n.x * G.layout.s, y: G.layout.oy + n.y * G.layout.s };
  }

  // --------------------------------------------------------------- actions
  const animating = t => G.anim && t < G.anim.end;
  const later = (fn, ms) => { const run = G.runId; setTimeout(() => { if (G.runId === run) fn(); }, ms); };

  // turn the engine's segments into animation keyframes
  function buildAnim(prev, segs, t0) {
    const keys = [{ node: prev.pos, t: prev.t, at: 0 }];
    const single = segs.length === 1 && segs[0].warp === -1;
    let at = 0;
    const paints = {}, burns = {};
    segs.forEach(sg => {
      const dur = single ? MOVE_MS : SEG_MS;
      if (sg.edge !== -1) paints[sg.edge] = { s: t0 + at, e: t0 + at + dur, from: sg.from, coat: sg.painted };
      at += dur;
      if (sg.ignite && sg.ignite.length) {
        burns[sg.to] = t0 + at;
        sg.ignite.forEach(ei => { if (ei !== sg.edge) paints[ei] = { s: t0 + at, e: t0 + at + 300, from: sg.to, coat: G.lv.edges[ei].double ? 2 : 1, fire: true }; });
        at += 120;
      } else if (G.lv.emberBit[sg.to] >= 0) burns[sg.to] = t0 + at;
      keys.push({ node: sg.to, t: sg.t + 1, at, seg: sg });
      if (sg.warp !== -1) { at += JUMP_MS; keys.push({ node: sg.warp, t: sg.t + 1, at, jump: true }); }
    });
    return { keys, start: t0, end: t0 + at, paints, burns };
  }

  function act(target) {
    if (!G.st || G.st.status !== 'play' || overlayOpen()) return;
    const t = now();
    if (animating(t)) { if (G.queue.length < 3) G.queue.push(target); return; }
    const prev = G.st;
    const res = E.step(G.lv, prev, target);
    if (!res) {
      if (target === prev.pos) setTip(G.lv.rest && G.lv.rest.length ? 'Your light can only wait on a ring.' : 'Nothing to wait for here. Keep painting.', true);
      else {
        const link = G.lv.adj[prev.pos].find(n => n.to === target);
        if (link) {
          G.gateVis[link.edge].shake = t;
          const why = E.blockReason(G.lv, prev, prev.pos, link.edge);
          if (why === 'oneway') setTip('That line only runs the other way.', true);
          if (why === 'broken') setTip('That glass is already used. Rewind to try another stroke.', true);
          if (why === 'closed') setTip('That gate is shut. Find its switch.', true);
          if (why === 'burned') setTip('That ember has burned out.', true);
        }
      }
      Sound.blocked(); buzz('light');
      return;
    }
    G.history.push(prev);
    clearDead();
    G.st = res.state;
    G.hint = null;
    G.anim = buildAnim(prev, res.segs, t);
    let painted = E.paintedCount(G.lv, prev).n;
    G.anim.keys.forEach(k => {
      const sg = k.seg;
      if (!sg) return;
      const at = k.at - (sg.edge === -1 ? 0 : (res.segs.length === 1 && sg.warp === -1 ? MOVE_MS : SEG_MS));
      if (sg.edge === -1) { G.fx.push({ kind: 'ripple', node: sg.from, t0: t }); Sound.wait(); return; }
      if (sg.painted) painted++;
      const n = painted, fresh = !!sg.painted;
      later(() => Sound.paint(n, fresh), Math.max(0, at));
      if (G.lv.edges[sg.edge].glass) later(() => Sound.glass(), k.at);
      if (sg.toggled !== -1) {
        G.fx.push({ kind: 'switch', node: sg.to, g: sg.toggled, t0: t + k.at });
        later(() => { Sound.sw(); buzz('medium'); }, k.at);
      }
      if (sg.ignite && sg.ignite.length) {
        G.fx.push({ kind: 'ignite', node: sg.to, t0: t + k.at });
        later(() => { Sound.ignite(); buzz('heavy'); }, k.at);
      }
      if (G.lv.ice[sg.from] && sg.from !== prev.pos) later(() => Sound.ice(), Math.max(0, at));
      if (sg.warp !== -1) {
        G.fx.push({ kind: 'warp', node: sg.to, t0: t + k.at }, { kind: 'warp', node: sg.warp, t0: t + k.at + JUMP_MS * 0.5 });
        later(() => { Sound.warp(); buzz('medium'); }, k.at);
      }
    });
    buzz('light');
    updateHud();
    const total = G.anim.end - t;
    if (res.state.status === 'won') { G.winAt = t + total; later(onWin, total + 650); }
    else if (res.state.status === 'caught') later(onCaught, total + 40);
    else later(() => checkDead(res.state), total + 60);
  }

  // tell the player as soon as the board can no longer be finished
  function checkDead(st) {
    if (G.st !== st || st.status !== 'play') return;
    const sol = E.solve(G.lv, st, { maxStates: 60000, budgetMs: 35 });
    if (sol !== null) return;
    G.dead = true;
    const stuck = !E.options(G.lv, st).length;
    setTip(stuck ? 'Wrong turn: no moves left. Rewind and try another route.' : 'Wrong turn: from here not every line can be painted. Rewind a step and try another way.', true, true);
    $('#bar [data-action=undo]').classList.add('pulse');
    Sound.blocked(); buzz('medium');
  }

  function clearDead() {
    if (!G.dead) return;
    G.dead = false;
    $('#bar [data-action=undo]').classList.remove('pulse');
    setTip(G.raw ? (G.raw.tip || '') : '');
  }

  function undo() {
    if (!G.history.length || G.ended) return;
    hideOverlay();
    const t = now();
    const cur = G.st;
    G.st = G.history.pop();
    G.rewound = true;
    clearDead();
    G.queue = []; G.hint = null;
    const a = P(cur.pos);
    G.anim = { keys: [{ node: cur.pos, t: cur.t, at: 0 }, { node: G.st.pos, t: G.st.t, at: 220, jumpBack: true }], start: t, end: t + 220, paints: {}, burns: {}, rewind: true, from: a };
    G.fx.push({ kind: 'rewind', t0: t });
    Sound.rewind(); buzz('light');
    updateHud();
  }

  function restart() {
    if (G.index < 0) return;
    Sound.rewind();
    startLevel(G.index, true);
  }

  function hint() {
    if (!G.st || G.st.status !== 'play') return;
    const sol = E.solve(G.lv, G.st);
    if (!sol || !sol.plan) { setTip(sol ? 'Too many possibilities to look ahead from here. Try a few moves.' : 'This board can no longer be finished. Rewind a few steps.', true); buzz('light'); return; }
    if (!sol.plan.length) return;
    G.usedHint = true;
    const first = sol.plan[0];
    const r = E.step(G.lv, G.st, first);
    G.hint = { node: r ? r.state.pos : first, path: r ? r.segs.map(s => s.to) : [], t0: now() };
    setTip(first === G.st.pos ? 'Wait here for one tick.' : 'Send your light to the glowing point.', true);
    Sound.ui();
  }

  function onWin() {
    if (G.ended) return;
    G.ended = true;
    const par = G.raw.par, time = G.st.t;
    const inPar = time <= par;
    const clean = !G.rewound && !G.usedHint;
    const gems = 1 + (inPar ? 1 : 0) + (clean ? 1 : 0);
    const id = G.raw.id;
    const first = !save.stars[id];
    const before = earned();
    save.stars[id] = Math.max(save.stars[id] || 0, gems);
    const gained = earned() - before;
    persist();
    const last = G.index === LEVELS.length - 1;
    const worldEnd = last || LEVELS[G.index + 1].world !== G.raw.world;
    let extra = '';
    if (last) extra = '<p class="ending">Every line is lit. Thank you for playing.</p>';
    else if (worldEnd && first) extra = `<p class="ending">${WORLDS[G.raw.world]} complete · ${WORLDS[G.raw.world + 1]} unlocked</p>`;
    const note = gems === 3 ? 'A perfect line.' : !inPar ? 'There is a faster route. Can you find it?' : 'Now do it without rewinding.';
    showOverlay(`
      <div class="kicker">${G.raw.id} · ${G.raw.name}</div>
      <h3>Lit</h3>
      <div class="big-gems">${[0, 1, 2].map(k => `<i class="${k < gems ? 'on' : ''}"></i>`).join('')}</div>
      <ul class="goals">
        <li class="ok">Paint every line</li>
        <li class="${inPar ? 'ok' : ''}">Par time <b>${time}/${par}</b></li>
        <li class="${clean ? 'ok' : ''}">No rewind or hint</li>
      </ul>
      <p>${note}</p>${gained ? `<p class="earned">+${gained} ✦ crystals</p>` : ''}${extra}
      <div class="row">
        <button class="ghost" data-action="to-levels">Levels</button>
        <button class="ghost" data-action="restart">Retry</button>
        <button class="primary" data-action="${last ? 'to-worlds' : 'next'}">${last ? 'Finish' : 'Next'}</button>
      </div>`);
    document.querySelectorAll('.big-gems i').forEach((el, k) => setTimeout(() => el.classList.add('in'), 220 + k * 160));
  }

  function onCaught() {
    G.shakeUntil = now() + 380; G.flashUntil = now() + 420;
    Sound.caught(); buzz('heavy');
    later(() => {
      if (G.st.status !== 'caught') return;
      showOverlay(`
        <div class="kicker">${G.raw.id} · ${G.raw.name}</div>
        <h3>Caught</h3>
        <p>A shadow reached your light.<br>Rewind time and try another route.</p>
        <div class="row">
          <button class="ghost" data-action="restart">Restart</button>
          <button class="primary" data-action="undo">Rewind</button>
        </div>`, 'red');
    }, 420);
  }

  // --------------------------------------------------------------- overlay
  function showOverlay(html, cls) {
    const card = $('#card');
    card.className = 'card' + (cls ? ' ' + cls : '');
    card.innerHTML = html;
    $('#overlay').classList.add('show');
  }
  function hideOverlay() { $('#overlay').classList.remove('show'); }
  function overlayOpen() { return $('#overlay').classList.contains('show'); }

  function legendIcon(kind) {
    const icons = {
      light: '<path d="M15 7l8 8-8 8-8-8z" fill="#4df3ff" stroke="none"/>',
      paint: '<path d="M3 15h12" stroke="#4df3ff" stroke-width="3"/><path d="M15 15h12" stroke="#1d2a57" stroke-width="3"/>',
      glass: '<path d="M2 15h26" stroke="#9fdcff" stroke-width="2.5" stroke-dasharray="6 4"/>',
      double: '<path d="M2 12h26M2 18h26" stroke="#4a5ca0" stroke-width="2"/><path d="M2 12h26" stroke="#ffb547" stroke-width="2"/>',
      oneway: '<path d="M2 15h26" stroke="#1d2a57" stroke-width="2.5"/><path d="M10 10l5 5-5 5M17 10l5 5-5 5" stroke="#dce6ff" stroke-width="2"/>',
      portal: '<circle cx="15" cy="15" r="8" stroke="#b48cff" stroke-width="2" stroke-dasharray="5 3"/><circle cx="15" cy="15" r="3" fill="#b48cff" stroke="none"/>',
      switch: '<path d="M15 9l6 6-6 6-6-6z" stroke="#ff4fd8" stroke-width="2"/>',
      shadow: '<circle cx="15" cy="15" r="6" fill="#ff3b5c" stroke="none"/><circle cx="15" cy="15" r="2" fill="#050816" stroke="none"/>',
      rest: '<circle cx="15" cy="15" r="6" stroke="#4a5ca0" stroke-width="2"/>',
      ice: '<path d="M7 10.4l16 9.2M7 19.6l16-9.2M15 5.8v18.4" stroke="#bfefff" stroke-width="1.8"/>',
      ember: '<circle cx="15" cy="15" r="7" fill="#ff8a3d" stroke="none"/><circle cx="15" cy="15" r="3" fill="#ffe1a8" stroke="none"/>',
    };
    return `<svg viewBox="0 0 30 30">${icons[kind]}</svg>`;
  }

  function openSettings(confirmReset) {
    showOverlay(`
      <h3>Settings</h3>
      <div style="margin-top:18px">
        <button class="setting" data-action="toggle-sound"><span>Sound</span><i class="toggle ${save.sound ? 'on' : ''}"></i></button>
        <button class="setting" data-action="toggle-haptics"><span>Haptics</span><i class="toggle ${save.haptics ? 'on' : ''}"></i></button>
        <button class="setting" data-action="toggle-unlock"><span>Test mode: all levels + ${TEST_BONUS} ✦</span><i class="toggle ${save.unlockAll ? 'on' : ''}"></i></button>
      </div>
      <div class="legend">
        <div>${legendIcon('light')}Your light. Swipe or tap to send it; it flows on until a junction.</div>
        <div>${legendIcon('paint')}Every line you cross is painted. Paint them all to clear the board.</div>
        <div>${legendIcon('glass')}Glass. Can be crossed only once.</div>
        <div>${legendIcon('double')}Double line. Needs two passes.</div>
        <div>${legendIcon('oneway')}One-way. Only in the direction of the arrows.</div>
        <div>${legendIcon('portal')}Portal. Enter one, leave from its twin.</div>
        <div>${legendIcon('ice')}Ice. Your light slides straight on through it.</div>
        <div>${legendIcon('ember')}Ember. Entering it paints every line it touches, then it burns out.</div>
        <div>${legendIcon('switch')}Switch. Flips every gate of its colour.</div>
        <div>${legendIcon('shadow')}Shadow. Moves when you move. Don't get caught.</div>
        <div>${legendIcon('rest')}Ring. Lets you wait a tick.</div>
      </div>
      <div class="row">
        <button class="ghost ${confirmReset ? 'danger' : ''}" data-action="${confirmReset ? 'reset-yes' : 'reset'}">${confirmReset ? 'Tap again to erase' : 'Reset progress'}</button>
        <button class="primary" data-action="close">Done</button>
      </div>`);
  }

  // ------------------------------------------------------------- dispatch
  function back() {
    if (overlayOpen()) {
      if (screen === 'game' && G.st && G.st.status === 'caught') { undo(); return; }
      if (screen === 'game' && G.ended) { hideOverlay(); show('levels'); return; }
      hideOverlay(); return;
    }
    if (screen === 'shop') { show(shopBack === 'game' ? 'levels' : shopBack); updateWallets(); return; }
    if (screen === 'game') { show('levels'); return; }
    if (screen === 'levels') { show('worlds'); return; }
    if (screen === 'worlds') { show('title'); return; }
    host({ type: 'exit' });
  }

  function handleAction(a) {
    Sound.unlock();
    switch (a) {
      case 'play': {
        Sound.ui();
        const first = LEVELS.findIndex((l, i) => isUnlocked(i) && !isDone(i));
        currentWorld = first === -1 ? 0 : LEVELS[first].world;
        show('worlds');
        break;
      }
      case 'back': Sound.ui(); back(); break;
      case 'shop': Sound.ui(); hideOverlay(); openShop(); break;
      case 'settings': Sound.ui(); openSettings(false); break;
      case 'close': Sound.ui(); hideOverlay(); if (screen === 'worlds') renderWorlds(); break;
      case 'toggle-sound': save.sound = !save.sound; persist(); openSettings(false); Sound.ui(); break;
      case 'toggle-haptics': save.haptics = !save.haptics; persist(); openSettings(false); buzz('medium'); break;
      case 'toggle-unlock':
        save.unlockAll = !save.unlockAll; persist(); openSettings(false); Sound.ui(); updateWallets();
        if (screen === 'worlds') renderWorlds();
        if (screen === 'levels') renderLevels();
        break;
      case 'reset': openSettings(true); buzz('light'); break;
      case 'reset-yes':
        save.stars = {}; save.spent = 0; save.owned = []; save.equip = {}; persist(); hideOverlay(); updateWallets();
        if (screen === 'worlds') renderWorlds();
        if (screen === 'levels') renderLevels();
        if (screen === 'game') show('worlds');
        break;
      case 'undo': undo(); break;
      case 'wait': if (G.st) act(G.st.pos); break;
      case 'hint': hint(); break;
      case 'restart': restart(); break;
      case 'next': Sound.ui(); if (G.index < LEVELS.length - 1) { currentWorld = LEVELS[G.index + 1].world; startLevel(G.index + 1); } break;
      case 'to-levels': Sound.ui(); hideOverlay(); currentWorld = G.raw.world; show('levels'); break;
      case 'to-worlds': Sound.ui(); hideOverlay(); show('worlds'); break;
    }
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (el) handleAction(el.dataset.action);
  });
  $('#overlay').addEventListener('click', e => {
    if (e.target.id !== 'overlay') return;
    if (screen === 'game' && (G.ended || (G.st && G.st.status === 'caught'))) return;
    hideOverlay();
  });

  // ---------------------------------------------------------------- input
  let down = null;
  cv.addEventListener('pointerdown', e => {
    Sound.unlock();
    if (screen !== 'game') return;
    down = { x: e.clientX, y: e.clientY };
  });
  cv.addEventListener('pointerup', e => {
    if (screen !== 'game' || !down || !G.st) { down = null; return; }
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    const swipe = Math.hypot(dx, dy) > 30;
    down = null;
    if (swipe) { moveToward(dx, dy, 0.55); return; }
    tapAt(e.clientX, e.clientY);
  });

  function moveToward(dx, dy, minDot) {
    const pos = G.st.pos;
    const len = Math.hypot(dx, dy) || 1;
    const p0 = P(pos);
    let best = -1, bestDot = minDot;
    G.lv.adj[pos].forEach(n => {
      const p1 = P(n.to);
      const vx = p1.x - p0.x, vy = p1.y - p0.y, vl = Math.hypot(vx, vy) || 1;
      const dot = (vx * dx + vy * dy) / (vl * len);
      if (dot > bestDot) { bestDot = dot; best = n.to; }
    });
    if (best !== -1) act(best);
  }

  function tapAt(x, y) {
    const pos = G.st.pos;
    const radius = Math.max(30, G.layout.unit * 0.42);
    let nearest = -1, nd = Infinity;
    G.lv.nodes.forEach((_, i) => {
      const p = P(i); const d = Math.hypot(p.x - x, p.y - y);
      if (d < nd) { nd = d; nearest = i; }
    });
    if (nearest === pos && nd < radius) { act(pos); return; }
    if (nearest !== -1 && nd < radius) {
      const pv = G.preview.find(v => v.target === nearest) || G.preview.find(v => v.end === nearest) ||
        G.preview.find(v => v.nodes.indexOf(nearest) !== -1);
      if (pv) act(pv.target);
      else if (G.lv.adj[pos].some(n => n.to === nearest)) act(nearest);
      return;
    }
    const p0 = P(pos);
    moveToward(x - p0.x, y - p0.y, 0.82);
  }

  window.addEventListener('keydown', e => {
    Sound.unlock();
    if (e.key === 'Escape') { back(); return; }
    if (screen !== 'game' || !G.st) return;
    const dirs = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] };
    if (dirs[e.key]) { e.preventDefault(); moveToward(dirs[e.key][0], dirs[e.key][1], 0.6); }
    else if (e.key === ' ' || e.key === '.') { e.preventDefault(); act(G.st.pos); }
    else if (e.key === 'z' || e.key === 'Backspace') undo();
    else if (e.key === 'r') restart();
    else if (e.key === 'h') hint();
  });

  // ------------------------------------------------------------------ shop
  const SHOP = {
    light: [
      { id: 'diamond', name: 'Diamond', price: 0 },
      { id: 'orb', name: 'Orb', price: 60 },
      { id: 'ring', name: 'Halo', price: 120 },
      { id: 'star', name: 'Star', price: 160 },
      { id: 'prism', name: 'Prism', price: 200 },
      { id: 'crystal', name: 'Crystal', price: 260 },
    ],
    color: [
      { id: 'cyan', name: 'Cyan', price: 0, c: '#4df3ff' },
      { id: 'gold', name: 'Gold', price: 80, c: '#ffd15c' },
      { id: 'rose', name: 'Rose', price: 80, c: '#ff6fae' },
      { id: 'lime', name: 'Lime', price: 100, c: '#9dff6a' },
      { id: 'violet', name: 'Violet', price: 120, c: '#b48cff' },
      { id: 'moon', name: 'Moonlight', price: 160, c: '#f1f5ff' },
      { id: 'rainbow', name: 'Rainbow', price: 400, c: null },
    ],
    trail: [
      { id: 'soft', name: 'Soft', price: 0 },
      { id: 'sparks', name: 'Sparks', price: 100 },
      { id: 'ribbon', name: 'Ribbon', price: 150 },
      { id: 'stardust', name: 'Stardust', price: 220 },
    ],
    theme: [
      { id: 'night', name: 'Night', price: 0, bg0: '#050816', bg1: '#0b1433', line: '#1d2a57', dim: '#4a5ca0', star: '#9fb4ff' },
      { id: 'deep', name: 'Deep Sea', price: 150, bg0: '#02121a', bg1: '#063342', line: '#114457', dim: '#3f8a9c', star: '#8fe9ff' },
      { id: 'dusk', name: 'Dusk', price: 150, bg0: '#140616', bg1: '#36132f', line: '#4b2046', dim: '#9a5a8e', star: '#ffb3d9' },
      { id: 'forest', name: 'Forest', price: 150, bg0: '#04120a', bg1: '#0d2d1b', line: '#1c4632', dim: '#4f8f6a', star: '#b6ffcf' },
      { id: 'mono', name: 'Mono', price: 250, bg0: '#000000', bg1: '#121212', line: '#2b2b2b', dim: '#6d6d6d', star: '#ffffff' },
    ],
  };
  const TEST_BONUS = 5000;

  // crystals come from progress, so old saves get theirs too
  function earned() {
    let n = 0;
    Object.keys(save.stars).forEach(k => { const g = save.stars[k] || 0; if (g > 0) n += 5 + g * 10; });
    return n;
  }
  const balance = () => Math.max(0, earned() + (save.unlockAll ? TEST_BONUS : 0) - save.spent);
  const owns = (cat, id) => SHOP[cat][0].id === id || save.owned.indexOf(cat + ':' + id) !== -1;
  const equipped = cat => SHOP[cat].find(it => it.id === save.equip[cat] && owns(cat, it.id)) || SHOP[cat][0];

  function updateWallets() {
    document.querySelectorAll('[data-wallet]').forEach(el => { el.textContent = balance(); });
  }

  // apply theme + colour to the drawing palette
  function applyLook(t) {
    const th = equipped('theme');
    if (C.bg0 !== th.bg0) {
      Object.assign(C, { bg0: th.bg0, bg1: th.bg1, line: th.line, dim: th.dim });
      C.star = th.star;
      document.body.style.background = th.bg0;
      resize();
    }
    const col = equipped('color');
    C.cyan = col.c || `hsl(${Math.round((t / 18) % 360)}, 95%, 66%)`;
  }

  let shopTab = 'light', shopBack = 'title', confirmId = null;

  function openShop() {
    shopBack = screen === 'shop' ? shopBack : screen;
    confirmId = null;
    show('shop');
    renderShop();
  }

  function renderShop() {
    updateWallets();
    document.querySelectorAll('#shop-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === shopTab));
    const grid = $('#shop-grid');
    grid.innerHTML = '';
    const eq = equipped(shopTab);
    SHOP[shopTab].forEach(it => {
      const own = owns(shopTab, it.id);
      const b = document.createElement('button');
      b.className = 'item' + (eq.id === it.id ? ' equipped' : '') + (confirmId === it.id ? ' confirm' : '');
      const label = eq.id === it.id ? 'Equipped' : own ? 'Owned · tap to use' : confirmId === it.id ? `Tap again to buy · ${it.price} ✦` : `${it.price} ✦`;
      b.innerHTML = `<canvas width="300" height="188"></canvas><div class="iname">${it.name}</div><div class="iprice ${own && eq.id !== it.id ? 'owned' : ''}">${label}</div>`;
      b.addEventListener('click', () => shopTap(it, b));
      grid.appendChild(b);
      drawPreview(b.querySelector('canvas'), shopTab, it);
    });
  }

  function shopTap(it, el) {
    Sound.unlock();
    const note = $('#shop-note');
    note.classList.remove('warn');
    if (owns(shopTab, it.id)) {
      save.equip[shopTab] = it.id; persist(); confirmId = null;
      Sound.sw(); buzz('light');
      note.textContent = `${it.name} equipped.`;
      renderShop();
      return;
    }
    if (balance() < it.price) {
      note.textContent = `You need ${it.price - balance()} more ✦. Earn them with new ◆.`;
      note.classList.add('warn');
      el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
      Sound.blocked(); buzz('light');
      return;
    }
    if (confirmId !== it.id) { confirmId = it.id; Sound.ui(); note.textContent = `Buy ${it.name} for ${it.price} ✦?`; renderShop(); return; }
    save.spent += it.price;
    save.owned.push(shopTab + ':' + it.id);
    save.equip[shopTab] = it.id;
    confirmId = null;
    persist();
    Sound.win(); buzz('medium');
    note.textContent = `${it.name} is yours.`;
    renderShop();
  }

  document.querySelectorAll('#shop-tabs button').forEach(b => b.addEventListener('click', () => {
    shopTab = b.dataset.tab; confirmId = null; Sound.ui();
    $('#shop-note').classList.remove('warn');
    $('#shop-note').textContent = 'Earn ✦ crystals with every new ◆ and every first clear.';
    renderShop();
  }));

  // the light, in any of its shapes
  function drawLightShape(shape, x, y, r, col, core) {
    if (GL) {
      const g = GL; GL = null;
      circle(x, y, r + g.b * 0.7, g.c, null, 0, 0.1);
      circle(x, y, r + g.b * 0.3, g.c, null, 0, 0.2);
      GL = g;
    }
    const keep = GL; GL = null;
    try { drawShapeBody(shape, x, y, r, col, core); } finally { GL = keep; }
  }
  function drawShapeBody(shape, x, y, r, col, core) {
    ctx.fillStyle = col; ctx.strokeStyle = col;
    const poly = (n, rad, rot) => { ctx.beginPath(); for (let k = 0; k < n; k++) { const a = rot + k * Math.PI * 2 / n; ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); } ctx.closePath(); };
    if (shape === 'orb') { circle(x, y, r * 0.9, col); circle(x, y, r * 0.38, core); return; }
    if (shape === 'ring') { circle(x, y, r * 0.85, null, col, Math.max(2.5, r * 0.3)); circle(x, y, r * 0.25, core); return; }
    if (shape === 'star') {
      ctx.beginPath();
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r * 1.15; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      ctx.closePath(); ctx.fill(); circle(x, y, r * 0.28, core); return;
    }
    if (shape === 'prism') { poly(3, r * 1.15, -Math.PI / 2); ctx.fill(); poly(3, r * 0.42, -Math.PI / 2); ctx.fillStyle = core; ctx.fill(); return; }
    if (shape === 'crystal') { poly(6, r, 0); ctx.fill(); poly(6, r * 0.4, 0); ctx.fillStyle = core; ctx.fill(); return; }
    diamond(x, y, r, col); diamond(x, y, r * 0.41, core);
  }

  function trailStyle() { return equipped('trail').id; }

  function emitTrail(px, py, t, rewind) {
    const style = trailStyle();
    const base = rewind ? '#a9b8ff' : C.cyan;
    if (style === 'ribbon') return;
    const rate = style === 'sparks' ? 1 : style === 'stardust' ? 0.9 : 0.7;
    const n = style === 'sparks' ? 2 : 1;
    for (let k = 0; k < n; k++) {
      if (Math.random() > rate) continue;
      const sp = style === 'sparks' ? 110 : 40;
      const c = style === 'stardust' ? `hsl(${Math.round(Math.random() * 360)}, 90%, 72%)` : (style === 'sparks' && Math.random() < 0.4 ? '#ffffff' : base);
      G.particles.push({ x: px, y: py, vx: (Math.random() - 0.5) * sp, vy: (Math.random() - 0.5) * sp, r: 1 + Math.random() * (style === 'stardust' ? 2.4 : 1.8), c, t0: t, life: (style === 'stardust' ? 700 : 380) + Math.random() * 300 });
    }
  }
  const trailLife = () => (trailStyle() === 'ribbon' ? 560 : 260);
  const trailWidth = () => (trailStyle() === 'ribbon' ? 3.4 : 2.2);

  // a little scene for a shop card
  function drawPreview(canvas, cat, it) {
    const saved = ctx;
    const c2 = canvas.getContext('2d');
    ctx = c2;
    const w = canvas.width, h = canvas.height;
    const th = cat === 'theme' ? it : equipped('theme');
    const col = cat === 'color' ? (it.c || null) : (equipped('color').c || null);
    const shape = cat === 'light' ? it.id : equipped('light').id;
    const trail = cat === 'trail' ? it.id : equipped('trail').id;
    c2.setTransform(1, 0, 0, 1, 0, 0);
    const g = c2.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.7);
    g.addColorStop(0, th.bg1); g.addColorStop(1, th.bg0);
    c2.fillStyle = g; c2.fillRect(0, 0, w, h);
    for (let k = 0; k < 14; k++) circle((Math.sin(k * 91.7) * 0.5 + 0.5) * w, (Math.sin(k * 37.3 + 1) * 0.5 + 0.5) * h, 1 + (k % 3) * 0.5, th.star, null, 0, 0.35);
    const y = h * 0.56, x0 = w * 0.12, x1 = w * 0.88, xm = w * 0.62;
    c2.lineCap = 'round';
    line(x0, y, x1, y, th.line, 6);
    line(x0 + 40, y - 46, x0 + 40, y, th.line, 6);
    const paint = k => col || `hsl(${Math.round(k * 300)}, 95%, 66%)`;
    if (col) { glow(col, 14); line(x0, y, xm, y, col, 6); noGlow(); }
    else { for (let k = 0; k < 12; k++) { const a = x0 + (xm - x0) * k / 12, b = x0 + (xm - x0) * (k + 1) / 12; glow(paint(k / 12), 12); line(a, y, b, y, paint(k / 12), 6); } noGlow(); }
    // trail
    if (trail === 'ribbon') { for (let k = 0; k < 8; k++) line(xm - 70 + k * 8, y, xm - 62 + k * 8, y, paint(0.8), 9 * (k / 8), 0.5 * k / 8); }
    else {
      for (let k = 0; k < (trail === 'sparks' ? 16 : trail === 'stardust' ? 14 : 8); k++) {
        const px = xm - 10 - Math.abs(Math.sin(k * 12.9)) * 80, py = y + Math.sin(k * 7.3) * (trail === 'sparks' ? 22 : 12);
        const c = trail === 'stardust' ? `hsl(${(k * 47) % 360}, 90%, 72%)` : trail === 'sparks' && k % 3 === 0 ? '#ffffff' : paint(0.9);
        circle(px, py, 1.5 + (k % 3), c, null, 0, 0.75);
      }
    }
    glow(paint(0.95), 24);
    drawLightShape(shape, xm, y, 17, paint(0.95), '#ffffff');
    noGlow();
    circle(x1, y, 6, th.dim);
    ctx = saved;
  }

  // --------------------------------------------------------------- render
  // Glow is faked with two soft, wider passes under the shape. Canvas
  // shadowBlur looks the same but is very slow in Android's WebView.
  let GL = null;
  function glow(color, blur) { GL = blur > 0 ? { c: color, b: blur } : null; }
  function noGlow() { GL = null; }
  function line(x0, y0, x1, y1, color, width, alpha) {
    const a = alpha === undefined ? 1 : alpha;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    if (GL) {
      ctx.strokeStyle = GL.c;
      ctx.globalAlpha = a * 0.14; ctx.lineWidth = width + GL.b; ctx.stroke();
      ctx.globalAlpha = a * 0.26; ctx.lineWidth = width + GL.b * 0.45; ctx.stroke();
    }
    ctx.globalAlpha = a;
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function circle(x, y, r, fill, stroke, width, alpha) {
    const a = alpha === undefined ? 1 : alpha;
    r = Math.max(0, r);
    if (GL && fill) {
      ctx.fillStyle = GL.c;
      ctx.globalAlpha = a * 0.12; ctx.beginPath(); ctx.arc(x, y, r + GL.b * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = a * 0.22; ctx.beginPath(); ctx.arc(x, y, r + GL.b * 0.25, 0, Math.PI * 2); ctx.fill();
    } else if (GL && stroke) {
      ctx.strokeStyle = GL.c;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.globalAlpha = a * 0.14; ctx.lineWidth = (width || 2) + GL.b; ctx.stroke();
      ctx.globalAlpha = a * 0.26; ctx.lineWidth = (width || 2) + GL.b * 0.45; ctx.stroke();
    }
    ctx.globalAlpha = a;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width || 2; ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  function diamondPath(x, y, r) {
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
  }
  function diamond(x, y, r, fill, stroke, width) {
    const a = ctx.globalAlpha;
    if (GL) {
      ctx.fillStyle = GL.c;
      ctx.globalAlpha = a * 0.12; diamondPath(x, y, r + GL.b * 0.6); ctx.fill();
      ctx.globalAlpha = a * 0.22; diamondPath(x, y, r + GL.b * 0.28); ctx.fill();
      ctx.globalAlpha = a;
    }
    diamondPath(x, y, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width || 2; ctx.stroke(); }
  }

  let shownAngle = NaN;
  function drawBackground(t) {
    const target = (screen === 'game' && G.st) ? G.st.t * (Math.PI * 2 / 60) : t / 9000;
    clockAngle += (target - clockAngle) * 0.08;
    if (Math.abs(clockAngle - shownAngle) > 0.0005 || isNaN(shownAngle)) {
      shownAngle = clockAngle;
      clockEl.style.transform = `translate(-50%, -50%) rotate(${clockAngle.toFixed(4)}rad)`;
    }
  }

  function drawTitleDeco(t) {
    const y = H * 0.5 + 64;
    const x0 = W * 0.12, x1 = W * 0.88, xm = (x0 + x1) / 2;
    const k = ((t / 3200) % 1);
    const prog = ease(Math.min(1, k * 1.25));
    const px = x0 + (x1 - x0) * prog;
    line(x0, y, x1, y, C.line, 2.5);
    glow(C.cyan, 12); line(x0, y, px, y, C.cyan, 2.5, 0.9); noGlow();
    ctx.setLineDash([7, 5]); line(xm - 30, y - 34, xm + 30, y - 34, GLASS, 2, 0.6); ctx.setLineDash([]);
    circle(x0, y, 4, C.dim);
    circle(x1, y, 4, C.dim);
    glow(C.cyan, 18); diamond(px, y, 7, C.cyan); noGlow();
    diamond(px, y, 3, C.white);
  }

  // where the light is on screen and the fractional time for shadows
  function animPoint(t) {
    const a = G.anim;
    if (!a || t >= a.end) { const p = P(G.st.pos); return { x: p.x, y: p.y, i: -1, f: 1, moving: false, scale: 1 }; }
    const el = t - a.start;
    let i = 0;
    while (i < a.keys.length - 2 && el > a.keys[i + 1].at) i++;
    const k0 = a.keys[i], k1 = a.keys[i + 1];
    const span = k1.at - k0.at || 1;
    let f = clamp((el - k0.at) / span, 0, 1);
    if (a.keys.length === 2 || a.rewind) f = ease(f);
    if (k1.jump) {
      const A = P(k0.node), B = P(k1.node);
      return f < 0.5 ? { x: A.x, y: A.y, i, f: 0, moving: false, scale: 1 - f * 2 } : { x: B.x, y: B.y, i, f: 1, moving: false, scale: f * 2 - 1 };
    }
    const A = P(k0.node), B = P(k1.node);
    return { x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f, i, f, moving: k0.node !== k1.node, scale: 1 };
  }

  function shadowPos(s, ap) {
    const a = G.anim;
    if (!a || ap.i === -1) return P(E.shadowAt(s, G.st.t));
    const t0 = a.keys[ap.i].t, t1 = a.keys[ap.i + 1].t;
    const A = P(E.shadowAt(s, t0)), B = P(E.shadowAt(s, t1));
    const f = ease(ap.f);
    return { x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f };
  }

  // paint shown on a line, taking the running animation into account
  function shownPaint(i, t) {
    const st = G.st;
    let lvl = E.paintLevel(st, i);
    const pa = G.anim && G.anim.paints[i];
    if (pa && t < pa.e && pa.coat) {
      const f = clamp((t - pa.s) / (pa.e - pa.s), 0, 1);
      return { full: pa.coat - 1, partial: t < pa.s ? 0 : f, from: pa.from, coat: pa.coat, fire: pa.fire };
    }
    return { full: lvl, partial: 0 };
  }

  function drawLine(e, i, t, A, B, lw, win) {
    const paint = shownPaint(i, t);
    const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    const px = -(B.y - A.y) / len, py = (B.x - A.x) / len;
    const lanes = e.double ? [-3.2, 3.2] : [0];
    const pulse = win ? 0.5 + 0.5 * Math.sin((t - G.winAt) / 120 - (G.nodeDist[e.a] || 0)) : 0;
    lanes.forEach((off, lane) => {
      const ax = A.x + px * off, ay = A.y + py * off, bx = B.x + px * off, by = B.y + py * off;
      const width = e.double ? lw * 0.62 : lw;
      const lit = paint.full > lane;
      if (e.glass && !lit) {
        ctx.setLineDash([9, 5]); glow(GLASS, 8);
        line(ax, ay, bx, by, GLASS, width * 0.85, 0.75);
        noGlow(); ctx.setLineDash([]);
      } else if (!lit) {
        line(ax, ay, bx, by, e.double ? '#3a3f6e' : C.line, width);
      }
      if (lit) {
        glow(C.cyan, 12 + pulse * 14);
        line(ax, ay, bx, by, e.glass ? '#bff6ff' : C.cyan, width, 0.95);
        noGlow();
        if (e.glass) { ctx.setLineDash([2, 12]); line(ax, ay, bx, by, C.white, width * 0.6, 0.7); ctx.setLineDash([]); }
      } else if (paint.partial > 0 && paint.coat - 1 === lane) {
        const fromA = paint.from === e.a;
        const sx = fromA ? ax : bx, sy = fromA ? ay : by, ex = fromA ? bx : ax, ey = fromA ? by : ay;
        const col = paint.fire ? EMBER : C.cyan;
        glow(col, 14);
        line(sx, sy, sx + (ex - sx) * paint.partial, sy + (ey - sy) * paint.partial, col, width, 0.95);
        noGlow();
      }
    });
    if (e.double && paint.full < 2) {
      // little marker: how many coats still needed
      const mx = (A.x + B.x) / 2 + px * 11, my = (A.y + B.y) / 2 + py * 11;
      circle(mx, my, 2.2, paint.full >= 1 ? C.cyan : '#ffb547', null, 0, 0.9);
      circle(mx + (B.x - A.x) / len * 6, my + (B.y - A.y) / len * 6, 2.2, '#ffb547', null, 0, 0.9);
    }
  }

  function drawGate(e, i, t, appear, unit) {
    const vis = G.gateVis[i];
    const A = P(e.a), B = P(e.b);
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    const len = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    const ux = (B.x - A.x) / len, uy = (B.y - A.y) / len, px = -uy, py = ux;
    const since = t - vis.shake;
    const sh = since < 380 ? Math.sin(since / 24) * 5 * (1 - since / 380) : 0;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (e.oneway) {
      const sz = clamp(unit * 0.09, 6, 9) * appear;
      const drift = ((t / 900) % 1) * 6;
      [-1, 1].forEach(j => {
        const o = j * 9 + drift - 3 + sh;
        const cx = mx + ux * o, cy = my + uy * o;
        ctx.globalAlpha = 0.9; ctx.strokeStyle = C.text; ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx - ux * sz + px * sz, cy - uy * sz + py * sz);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx - ux * sz - px * sz, cy - uy * sz - py * sz);
        ctx.stroke(); ctx.globalAlpha = 1;
      });
    }
    if (e.glass && sh) {
      line(mx - px * 8 + ux * sh, my - py * 8 + uy * sh, mx + px * 8 + ux * sh, my + py * 8 + uy * sh, GLASS, 2, 0.8);
    }
    if (!e.sw) return;
    const open = E.switchOpen(e.sw, G.st.tog) ? 1 : 0;
    vis.open += (open - vis.open) * 0.2;
    const color = GROUP[e.sw.g];
    const half = clamp(unit * 0.15, 11, 16) * appear;
    const gap = vis.open * half * 0.62;
    const cx = mx + ux * sh, cy = my + uy * sh;
    if (vis.open < 0.5) glow(color, 14);
    const alpha = 1 - vis.open * 0.55;
    line(cx + px * gap, cy + py * gap, cx + px * half, cy + py * half, color, 3.6, alpha);
    line(cx - px * gap, cy - py * gap, cx - px * half, cy - py * half, color, 3.6, alpha);
    noGlow();
    diamond(mx, my, 3 * appear, color);
  }

  function drawIce(p, t) {
    glow(ICE, 10);
    ctx.strokeStyle = ICE; ctx.lineWidth = 1.8; ctx.globalAlpha *= 0.95;
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI / 3 + Math.PI / 6;
      ctx.beginPath(); ctx.moveTo(p.x - Math.cos(a) * 9, p.y - Math.sin(a) * 9); ctx.lineTo(p.x + Math.cos(a) * 9, p.y + Math.sin(a) * 9); ctx.stroke();
    }
    noGlow();
    circle(p.x, p.y, 2.6, C.white);
  }

  function drawEmber(p, t, burned, i) {
    if (burned) {
      circle(p.x, p.y, 6.5, '#241a1e', '#4d3a36', 1.5);
      line(p.x - 3, p.y - 3, p.x + 3, p.y + 3, '#6b524b', 1.5);
      line(p.x + 3, p.y - 3, p.x - 3, p.y + 3, '#6b524b', 1.5);
      return;
    }
    const fl = 1 + Math.sin(t / 90 + i * 1.7) * 0.08 + Math.sin(t / 37 + i) * 0.05;
    glow(EMBER, 20);
    circle(p.x, p.y, 7.5 * fl, EMBER);
    noGlow();
    circle(p.x, p.y, 3.2 * fl, '#ffe1a8');
  }

  function drawPortal(p, k, t) {
    const col = PORTAL[k % PORTAL.length];
    glow(col, 14);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(t / 700 * (k % 2 ? -1 : 1));
    ctx.setLineDash([6, 4]);
    circle(0, 0, 11, null, col, 2.2);
    ctx.setLineDash([]);
    ctx.restore();
    noGlow();
    circle(p.x, p.y, 4 + Math.sin(t / 300) * 0.8, col);
  }

  function drawBoard(t) {
    const lv = G.lv, st = G.st, L = G.layout;
    const intro = t - G.introAt;
    const ap = animPoint(t);
    if (G.queue.length && !animating(t)) act(G.queue.shift());
    const unit = L.unit;
    const lw = clamp(unit * 0.04, 2.6, 4);
    const win = st.status === 'won' && t > G.winAt;

    ctx.save();
    if (t < G.shakeUntil) {
      const a = (G.shakeUntil - t) / 380 * 7;
      ctx.translate((Math.random() - 0.5) * a, (Math.random() - 0.5) * a);
    }
    ctx.lineCap = 'round';

    // lines
    lv.edges.forEach((e, i) => {
      const appear = clamp((intro - G.edgeDelay[i]) / 280, 0, 1);
      if (appear <= 0) return;
      let A = P(e.a), B = P(e.b);
      if (appear < 1) {
        if (G.nodeDist[e.b] < G.nodeDist[e.a]) { const tmp = A; A = B; B = tmp; }
        B = { x: A.x + (B.x - A.x) * ease(appear), y: A.y + (B.y - A.y) * ease(appear) };
        line(A.x, A.y, B.x, B.y, e.glass ? GLASS : C.line, lw, e.glass ? 0.6 : 1);
        return;
      }
      drawLine(e, i, t, A, B, lw, win);
    });
    lv.edges.forEach((e, i) => {
      if (!e.oneway && !e.sw && !e.glass) return;
      const appear = clamp((intro - G.edgeDelay[i] - 200) / 260, 0, 1);
      if (appear > 0) drawGate(e, i, t, appear, unit);
    });

    // where each move would end
    const idle = st.status === 'play' && !animating(t) && !overlayOpen();
    if (idle && intro > 400) {
      G.preview.forEach(v => {
        const p = P(v.end);
        circle(p.x, p.y, 15 + Math.sin(t / 380) * 1.5, null, C.cyan, 1.4, 0.18);
      });
    }

    // points
    const portalOf = {};
    lv.portals.forEach(([a, b], k) => { portalOf[a] = k; portalOf[b] = k; });
    lv.nodes.forEach((_, i) => {
      const appear = clamp((intro - G.nodeDist[i] * G.revealStep + 40) / 220, 0, 1);
      if (appear <= 0) return;
      const p = P(i);
      ctx.globalAlpha = appear;
      if (lv.ice[i]) drawIce(p, t);
      else if (lv.emberBit[i] >= 0) {
        const burned = ((st.em >> lv.emberBit[i]) & 1) && !(G.anim && G.anim.burns && G.anim.burns[i] > t);
        drawEmber(p, t, burned, i);
      } else if (portalOf[i] !== undefined) drawPortal(p, portalOf[i], t);
      else if (lv.switches[i] !== undefined) {
        const g = lv.switches[i], on = ((st.tog >> g) & 1) === 1;
        glow(GROUP[g], on ? 16 : 6);
        diamond(p.x, p.y, 9, on ? GROUP[g] : C.bg0, GROUP[g], 2);
        noGlow();
        if (!on) diamond(p.x, p.y, 3, GROUP[g]);
      } else if (lv.rest && lv.rest.indexOf(i) !== -1) {
        circle(p.x, p.y, 7, C.bg0, C.dim, 2);
      } else if (!lv.flow[i]) {
        circle(p.x, p.y, 3.6, win ? C.cyan : C.dim);
      }
      ctx.globalAlpha = 1;
    });

    // shadows
    if (intro > 300) {
      lv.shadows.forEach(s => {
        const p = shadowPos(s, ap);
        if (!animating(t) && st.status === 'play') {
          const nx = P(E.shadowAt(s, st.t + 1));
          ctx.setLineDash([3, 6]);
          line(p.x, p.y, nx.x, nx.y, C.red, 2, 0.45);
          ctx.setLineDash([]);
          circle(nx.x, nx.y, 11 + Math.sin(t / 300) * 1.2, null, C.red, 1.5, 0.45);
        }
        glow(C.red, 18);
        circle(p.x, p.y, 8.5, C.red);
        noGlow();
        circle(p.x, p.y, 3, C.bg0);
      });
    }

    // hint
    if (G.hint && st.status === 'play') {
      const p = P(G.hint.node);
      const a = 0.55 + 0.45 * Math.sin((t - G.hint.t0) / 180);
      glow(C.cyan, 16);
      ctx.setLineDash([4, 5]);
      circle(p.x, p.y, 21, null, C.cyan, 2, a);
      ctx.setLineDash([]);
      noGlow();
    }

    // light
    const px = ap.x, py = ap.y;
    if (ap.moving) {
      G.trail.push({ x: px, y: py, t0: t, rw: !!(G.anim && G.anim.rewind) });
      emitTrail(px, py, t, !!G.anim.rewind);
    }
    if (G.trail.length) {
      const life = trailLife(), tw = trailWidth();
      G.trail = G.trail.filter(q => t - q.t0 < life);
      for (let j = 1; j < G.trail.length; j++) {
        const a0 = G.trail[j - 1], a1 = G.trail[j], fade = 1 - (t - a1.t0) / life;
        if (Math.hypot(a1.x - a0.x, a1.y - a0.y) > unit * 1.5) continue;
        line(a0.x, a0.y, a1.x, a1.y, a1.rw ? '#a9b8ff' : C.cyan, lw * tw * fade, 0.55 * fade);
      }
    }
    if (intro > 0) {
      const caught = st.status === 'caught';
      const col = caught ? C.red : G.dead ? '#6f7fb8' : C.cyan;
      const pulse = (1 + Math.sin(t / 420) * 0.06) * ap.scale;
      glow(col, 26);
      drawLightShape(equipped('light').id, px, py, 11 * pulse, col, C.white);
      noGlow();
    }

    // effects
    G.fx = G.fx.filter(f => {
      const age = t - f.t0;
      if (age < 0) return true;
      if (f.kind === 'ripple') {
        if (age > 600) return false;
        const p = P(f.node), q = age / 600;
        circle(p.x, p.y, 10 + q * 30, null, C.cyan, 2, (1 - q) * 0.7);
        return true;
      }
      if (f.kind === 'switch') {
        if (age > 700) return false;
        const p = P(f.node), q = age / 700;
        circle(p.x, p.y, 10 + q * Math.max(60, unit), null, GROUP[f.g], 2.5, (1 - q) * 0.8);
        return true;
      }
      if (f.kind === 'ignite') {
        if (age > 650) return false;
        const p = P(f.node), q = age / 650;
        if (!f.sparked) { f.sparked = true; for (let j = 0; j < 26; j++) { const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 160; G.particles.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 1.2 + Math.random() * 2, c: Math.random() < 0.6 ? EMBER : '#ffe1a8', t0: t, life: 400 + Math.random() * 500 }); } }
        circle(p.x, p.y, 8 + q * Math.max(50, unit * 0.9), null, EMBER, 3, (1 - q) * 0.9);
        return true;
      }
      if (f.kind === 'warp') {
        if (age > 500) return false;
        const p = P(f.node), q = age / 500;
        circle(p.x, p.y, 6 + q * 34, null, PORTAL[0], 2.5, (1 - q) * 0.9);
        return true;
      }
      if (f.kind === 'rewind') {
        if (age > 260) return false;
        ctx.fillStyle = `rgba(120,140,255,${0.08 * (1 - age / 260)})`;
        ctx.fillRect(-20, -20, W + 40, H + 40);
        return true;
      }
      return false;
    });
    if (win && !G.winBurst) { G.winBurst = true; burst(st.pos); Sound.win(); buzz('medium'); }
    if (!win) G.winBurst = false;
    G.particles = G.particles.filter(p => {
      const age = t - p.t0;
      if (age > p.life) return false;
      const q = age / p.life;
      const x = p.x + p.vx * age / 1000, y = p.y + p.vy * age / 1000;
      circle(x, y, p.r * (1 - q), p.c, null, 0, 1 - q);
      return true;
    });
    if (t < G.flashUntil) {
      ctx.fillStyle = `rgba(255,59,92,${0.22 * (G.flashUntil - t) / 420})`;
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    ctx.restore();
  }

  function burst(node) {
    const p = P(node), t = now();
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 260;
      G.particles.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 1.5 + Math.random() * 2.5, c: Math.random() < 0.6 ? C.cyan : C.white, t0: t, life: 700 + Math.random() * 700 });
    }
  }

  let lastDraw = 0, cleared = false;
  function busy(t) {
    if (screen !== 'game' || !G.lv) return false;
    return (G.anim && t < G.anim.end + 80) || G.queue.length || G.fx.length || G.particles.length ||
      G.trail.length || t < G.introAt + 1500 || t < G.shakeUntil || t < G.flashUntil || (G.st && G.st.status === 'won');
  }
  function frame() {
    requestAnimationFrame(frame);
    const t = now();
    // idle boards only pulse gently, 30 fps is plenty and saves battery
    if (!busy(t) && t - lastDraw < 30) return;
    lastDraw = t;
    applyLook(t);
    drawBackground(t);
    const draws = screen === 'title' || (screen === 'game' && G.lv);
    if (!draws) {
      // menus: nothing on the game canvas, so don't touch it at all
      if (!cleared) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); cleared = true; }
      return;
    }
    cleared = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (screen === 'title') drawTitleDeco(t);
    if (screen === 'game' && G.lv) drawBoard(t);
  }

  // ------------------------------------------------------------- host API
  window.TL = {
    loadSave(json) {
      try { mergeSave(typeof json === 'string' ? JSON.parse(json) : json); } catch (e) { /* ignore */ }
      if (screen === 'worlds') renderWorlds();
      if (screen === 'levels') renderLevels();
      if (screen === 'shop') renderShop();
      updateWallets();
    },
    back,
    // used by automated tests and screenshots
    _debug: { G, act, startLevel, show, save, solve: () => { const r = E.solve(G.lv, G.st); return r ? r.plan : null; }, checkDead },
  };

  const foot = document.querySelector('.foot');
  if (foot) foot.textContent = `${LEVELS.length} puzzles · ${WORLDS.length} worlds`;
  updateWallets();
  resize();
  requestAnimationFrame(frame);
})();
