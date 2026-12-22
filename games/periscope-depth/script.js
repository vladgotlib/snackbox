(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const stage = $('stage'), cv = $('view'), ctx = cv.getContext('2d');
  const css = getComputedStyle(document.documentElement);
  const tok = n => css.getPropertyValue(n).trim();
  const COL = {
    housing: tok('--housing'), bezel: tok('--bezel'), ink: tok('--ink'), signal: tok('--signal'),
    skyTop: tok('--sky-top'), skyLow: tok('--sky-low'), seaFar: tok('--sea-far'), seaNear: tok('--sea-near'),
    ship: tok('--ship'), haze: tok('--haze'), wake: tok('--wake')
  };
  const F_NUM = '"Barlow Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  const F_LBL = '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace';
  const TAU = Math.PI * 2;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- world and camera ----------
  // One pinhole camera: the periscope head, CAM_H above the water, looking level at the horizon.
  // World axes: X to starboard, Y up, Z dead ahead. Everything in the scene goes through proj().
  const FR = 1.2;                       // focal length in view radii (about an 80 degree field)
  const CAM_H = 18;                     // eye height above the water
  const LANES = [100, 125, 155, 190];   // ranges the ships steam at
  const BOW_Z = 20;                     // torpedoes leave the bow tubes here, right at the bottom of the view
  const Z_END = 222;                    // a torpedo that gets this far has missed
  const T_SPEED = 44;                   // torpedo speed, world units per second, constant
  const T_LEN = 16, T_RAD = 1.1, T_Y = -0.6;   // torpedo hull, running just awash
  const MAXT = 10;                      // torpedoes per patrol
  const SINK = 3.4;                     // seconds for a hit ship to go under
  const TYPES = [
    { id: 'freighter', name: 'Freighter', tons: 3000,  len: 30, v: [8.5, 12] },
    { id: 'tanker',    name: 'Tanker',    tons: 6000,  len: 40, v: [12, 16] },
    { id: 'cruiser',   name: 'Cruiser',   tons: 10000, len: 35, v: [20, 26] }
  ];
  const RATINGS = [
    [270000, 'Ace of the deep'], [135000, 'Wolf of the convoy lanes'], [60000, 'Hunter'],
    [22500, 'A nuisance to shipping'], [1, 'Barely a ripple'], [0, 'Empty tubes, empty sea']
  ];

  // Scoring: (ship's tons + range + speed + center bonuses) × shot value × run
  const BONUS = 50;                     // the most any one bonus adds, as a percent of the ship's tons
  const V_SLOW = 8.5, V_FAST = 40;      // ship speeds that earn none and all of the speed bonus
  const HOLD_FREE = 3, HOLD_SLIDE = 12; // seconds a held shot keeps full value, then seconds it takes to bottom out
  const VALUE_MIN = 50;                 // percent a shot is still worth after that
  const MAX_RUN = 5;                    // the streak multiplier stops here

  const BEST_KEY = 'periscope-depth-best', SOUND_KEY = 'periscope-depth-sound';

  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const load = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

  // ---------- state ----------
  let W = 0, H = 0, dpr = 1, R = 180, cx = 0, cy = 0;
  let G = { yH: 0 };
  let time = 0, last = 0;
  let state = 'ready';
  let score = 0, shown = 0, torpedoes = MAXT, sunk = 0, streak = 0, bestStreak = 0, shots = 0, hits = 0;
  let best = Number(load(BEST_KEY)) || 0;
  let soundOn = load(SOUND_KEY) !== '0';
  let ships = [], torps = [], fx = [], pops = [], marks = [];
  let held = 0;                         // seconds since the last shot with a ship in view
  let reload = 0, spawnT = 0, endT = null, shake = 0, flash = 0, overAt = 0;
  let aimAng = 0, aimVisible = false, bearing = 45;
  const waves = Array.from({ length: 60 }, () => {
    const o = 0.03 + 1.07 * Math.pow(Math.random(), 1.7), Z = FR * CAM_H / o;   // even spread on screen, not in range
    return { X: rnd(-1.1, 1.1) * Z / FR, Z, l: rnd(1.6, 4.2), ph: rnd(0, TAU) };
  });

  // world point to screen: [x, y, pixels per world unit at that range]
  function proj(X, Y, Z) {
    const s = FR * R / Math.max(Z, 1.5);
    return [cx + X * s, G.yH + (CAM_H - Y) * s, s];
  }

  // ---------- colour helpers ----------
  const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const mix = (a, b, t) => `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
  const SHIP_RGB = hex(COL.ship), HAZE_RGB = hex(COL.haze), WAKE_RGB = hex(COL.wake).join(',');
  const STEEL = [hex(tok('--steel-lo')), hex(tok('--steel-hi'))], BRASS = [hex(tok('--brass-lo')), hex(tok('--brass-hi'))];
  const shipShade = Z => mix(SHIP_RGB, HAZE_RGB, clamp((Z - 60) / 330, 0, 0.42));

  // ---------- sound ----------
  let ac = null;
  function audio() {
    if (!soundOn) return null;
    try {
      ac ??= new AudioContext();
      if (ac.state === 'suspended') ac.resume();
    } catch { return null; }
    return ac;
  }
  function tone(f0, f1, dur, type, vol, delay = 0) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, vol, f0, f1) {
    const a = audio(); if (!a) return;
    const t = a.currentTime, n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) ch[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource(), lp = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; lp.type = 'lowpass';
    lp.frequency.setValueAtTime(f0, t); lp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(lp).connect(g).connect(a.destination); src.start(t);
  }
  const sfx = {
    ping() { tone(1380, 1360, 0.9, 'sine', 0.07); tone(1380, 1360, 0.7, 'sine', 0.025, 0.28); },
    launch() { noise(0.55, 0.22, 1100, 160); tone(190, 90, 0.3, 'sine', 0.09); },
    hit() { noise(1.3, 0.55, 700, 50); tone(120, 32, 1.0, 'sine', 0.5); },
    miss() { tone(260, 170, 0.22, 'triangle', 0.05); },
    bonus() { tone(660, 660, 0.12, 'triangle', 0.07, 0.25); tone(990, 990, 0.2, 'triangle', 0.07, 0.38); }
  };

  // ---------- layout ----------
  function resize() {
    const r = stage.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const sideRoom = (W - H) >= 340;
    stage.classList.toggle('compact', !sideRoom);              // no side room: the score calculation becomes a strip above the view
    const top = sideRoom ? 14 : $('top').offsetHeight, foot = sideRoom ? 14 : 44;
    R = Math.max(80, Math.min(sideRoom ? Infinity : W / 2 - 10, (H - top - foot) / 2));
    cx = W / 2; cy = Math.max(H / 2, top + R);
    document.documentElement.style.setProperty('--r', `${R.toFixed(1)}px`);
    document.documentElement.style.setProperty('--cy', `${cy.toFixed(1)}px`);
    geo();
  }
  function geo() {
    const bob = reduce ? 0 : Math.sin(time * 0.7) * R * 0.012;   // the scope nods with the swell
    G.yH = cy - R * 0.06 + bob;                                  // horizon: where level sight lines land
  }

  // ---------- ships ----------
  function pickType() {
    const w = [5, 3, 1 + Math.min(sunk, 8) * 0.35];
    let r = Math.random() * (w[0] + w[1] + w[2]);
    for (let i = 0; i < 3; i++) { if ((r -= w[i]) <= 0) return TYPES[i]; }
    return TYPES[0];
  }
  function spawn(frac) {
    const used = new Set(ships.filter(s => s.state === 'afloat').map(s => s.lane));
    const free = LANES.map((_, i) => i).filter(i => !used.has(i));
    if (!free.length) return;
    const lane = free[Math.random() * free.length | 0], Z = LANES[lane], type = pickType();
    const dir = Math.random() < 0.5 ? 1 : -1, edge = Z / FR;     // world half-width of the view at this range
    const ramp = 1 + Math.min(sunk, 14) * 0.05;
    ships.push({
      type, lane, Z, dir,
      X: frac != null ? frac * edge : -dir * (1.06 * edge + type.len / 2),
      v: rnd(type.v[0], type.v[1]) * ramp,
      state: 'afloat', t: 0, hit: 0
    });
  }

  // silhouettes in unit space: x from stern (-0.5) to bow (+0.5), y negative is up, waterline at 0
  const poly = pts => { ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.closePath(); ctx.fill(); };
  const box = (x0, x1, y0, y1) => ctx.fillRect(x0, y1, x1 - x0, y0 - y1);
  const SHAPES = {
    freighter() {
      poly([-0.5, 0, -0.5, -0.085, -0.37, -0.085, -0.37, -0.06, 0.29, -0.06, 0.29, -0.088, 0.47, -0.09, 0.5, -0.098, 0.455, 0]);
      box(-0.1, 0.08, -0.06, -0.15); box(-0.07, 0.05, -0.15, -0.19); box(-0.04, 0.02, -0.19, -0.275);
      box(-0.262, -0.248, -0.06, -0.27); box(0.193, 0.207, -0.06, -0.27);
      poly([-0.255, -0.2, -0.16, -0.075, -0.15, -0.075]); poly([0.2, -0.2, 0.11, -0.075, 0.12, -0.075]);
    },
    tanker() {
      poly([-0.5, 0, -0.5, -0.07, -0.3, -0.07, -0.3, -0.046, 0.37, -0.046, 0.37, -0.068, 0.48, -0.07, 0.5, -0.076, 0.465, 0]);
      box(-0.46, -0.33, -0.07, -0.125); box(-0.425, -0.375, -0.125, -0.2);
      box(0.02, 0.1, -0.046, -0.115); box(0.04, 0.08, -0.115, -0.14);
      box(0.234, 0.246, -0.046, -0.19); box(-0.166, -0.154, -0.046, -0.16);
    },
    cruiser() {
      poly([-0.5, 0, -0.49, -0.05, 0.43, -0.05, 0.5, -0.08, 0.45, 0]);
      box(0.27, 0.34, -0.05, -0.074); box(0.18, 0.25, -0.05, -0.09); box(-0.37, -0.3, -0.05, -0.074);
      poly([0.34, -0.066, 0.4, -0.07, 0.4, -0.062, 0.34, -0.058]); poly([0.25, -0.08, 0.31, -0.086, 0.31, -0.078, 0.25, -0.072]);
      box(0.02, 0.16, -0.05, -0.13); box(0.07, 0.125, -0.13, -0.2);
      box(-0.045, 0.0, -0.05, -0.155); box(-0.145, -0.1, -0.05, -0.155);
      box(0.09, 0.103, -0.2, -0.275); box(-0.214, -0.202, -0.05, -0.2);
    }
  };

  // ---------- scoring ----------
  // Every factor is a whole percent, so the figures on screen multiply out to exactly the points awarded.
  const bonus = share => Math.round(BONUS * clamp(share, 0, 1));
  const shotValue = () => Math.round(100 - (100 - VALUE_MIN) * clamp((held - HOLD_FREE) / HOLD_SLIDE, 0, 1));
  function scoreHit(s, value, run) {
    const { tons } = s.type, near = LANES[0], far = LANES.at(-1);
    const range = bonus((s.Z - near) / (far - near));
    const speed = bonus((s.v - V_SLOW) / (V_FAST - V_SLOW));
    const center = bonus(1 - 2 * Math.abs(s.hit));
    return { range, speed, center, total: Math.round(tons * (100 + range + speed + center) * value * run / 10000) };
  }

  // ---------- game flow ----------
  function hit(s, tx, value) {
    s.state = 'sinking'; s.t = 0; s.hit = clamp((tx - s.X) / s.type.len, -0.5, 0.5);
    hits++; sunk++; streak++; bestStreak = Math.max(bestStreak, streak);
    const { name, tons } = s.type, mult = Math.min(streak, MAX_RUN);
    const { range, speed, center, total } = scoreHit(s, value, mult);
    score += total;
    showCalc(name, [fmt(tons), ...[range, speed, center].map(b => `+${fmt(tons * b / 100)}`), `×${value}%`, `×${mult}`, `=${fmt(total)}`]);
    const note = [range >= 30 && 'Long range', speed >= 30 && 'Fast', center >= 40 && 'Dead center'].filter(Boolean).join(' · ');
    fx.push({ X: tx, Z: s.Z, len: s.type.len, t: 0 });
    pops.push({ X: tx, Y: s.type.len * 0.42, Z: s.Z, text: `+${fmt(total)}`, sub: mult > 1 ? `${name}  ×${mult}` : name, note, col: COL.ship, t: 0, dur: 1.9 });
    if (streak % 3 === 0 && torpedoes < MAXT) {
      torpedoes++;
      pops.push({ X: 0, Y: 0, Z: 58, text: '+1 torpedo', sub: '', col: COL.wake, t: -0.35, dur: 1.8 });
      sfx.bonus(); flashPip(torpedoes - 1);
    }
    shake = 1; flash = 1; spawnT = rnd(0.8, 2);
    sfx.hit(); hud();
  }
  function miss(t) {
    streak = 0;
    pops.push({ X: t.s * t.ux, Y: 3, Z: BOW_Z + t.s * t.uz, text: 'Miss', sub: '', col: COL.ship, t: 0, dur: 1.1, soft: true });
    sfx.miss(); hud();
  }
  function fire(ang) {
    if (state !== 'playing' || torpedoes <= 0 || reload > 0) return false;
    torpedoes--; shots++; reload = 0.4;
    torps.push({ ux: Math.sin(ang), uz: Math.cos(ang), s: 0, spin: rnd(0, TAU), value: shotValue() });   // s: distance run from the bow
    held = 0;
    sfx.launch(); hud();
    return true;
  }
  // The tapped pixel is a sight line; where it meets the water is the point to steer for.
  function aimAt(px, py) {
    const k = FR * R, below = py - G.yH;
    const Z = clamp(below > 1 ? CAM_H * k / below : 1e9, 45, 260);
    const X = (px - cx) * Z / k;
    return clamp(Math.atan2(X, Z - BOW_Z), -0.95, 0.95);        // gyro angle off the bow
  }
  function start() {
    score = 0; shown = 0; torpedoes = MAXT; sunk = 0; streak = 0; bestStreak = 0; shots = 0; hits = 0;
    torps = []; pops = []; marks = []; endT = null; reload = 0.25; held = 0;
    bearing = (Math.random() * 72 | 0) * 5;
    state = 'playing';
    $('panel').hidden = true;
    $('tons').textContent = '0';
    showRules(); sfx.ping(); hud();
  }
  function finish() {
    state = 'over'; overAt = performance.now();
    const record = score > best && score > 0;
    if (record) { best = score; save(BEST_KEY, String(best)); }
    $('intro').hidden = true; $('report').hidden = false;
    $('rEyebrow').textContent = record ? 'New best patrol' : 'Patrol report';
    $('rEyebrow').classList.toggle('record', record);
    $('rTons').textContent = fmt(score);
    $('rRating').textContent = RATINGS.find(r => score >= r[0])[1];
    $('rShips').textContent = sunk;
    $('rHits').textContent = `${hits}/${shots}`;
    $('rRun').textContent = bestStreak;
    $('go').textContent = 'New patrol';
    $('fine').hidden = true;
    $('panel').hidden = false;
    hud();
  }

  // ---------- HUD ----------
  const pipEls = [];
  for (let i = 0; i < MAXT; i++) { const el = document.createElement('i'); $('pips').append(el); pipEls.push(el); }
  function flashPip(i) { const el = pipEls[i]; if (!el) return; el.classList.add('new'); setTimeout(() => el.classList.remove('new'), 700); }
  const calcEls = ['cShip', 'cRange', 'cSpeed', 'cCenter', 'cValue', 'cRun', 'cTotal'].map($);
  function showCalc(name, figures) {
    $('cName').textContent = name;
    calcEls.forEach((el, i) => { el.textContent = figures[i]; });
  }
  // until the first hit there is nothing to add up, so show what each part can be worth
  function showRules() {
    const upTo = `+0–${BONUS}%`, [lo, hi] = [TYPES[0], TYPES.at(-1)].map(t => `${t.tons / 1000}k`);
    showCalc('Ship', [`${lo}–${hi}`, upTo, upTo, upTo, `×100–${VALUE_MIN}%`, `×1–${MAX_RUN}`, '–']);
  }
  let valueShown = null;
  function showValue() {
    const v = shotValue();
    if (v === valueShown) return;
    valueShown = v;
    $('value').textContent = `${v}%`;
    $('valueBar').style.transform = `scaleX(${v / 100})`;
    $('valueBar').classList.toggle('late', v < 100);
  }
  function hud() {
    pipEls.forEach((el, i) => el.classList.toggle('on', i < torpedoes));
    $('streak').textContent = streak >= 2 ? `×${Math.min(streak, MAX_RUN)} run` : '';
    $('best').textContent = fmt(Math.max(best, 0));
    $('snd').textContent = soundOn ? 'Sound on' : 'Sound off';
    $('snd').setAttribute('aria-pressed', String(soundOn));
  }

  // ---------- update ----------
  function update(dt) {
    geo();
    for (const s of ships) {
      if (s.state === 'afloat') s.X += s.dir * s.v * dt;
      else { s.t += dt; s.X += s.dir * s.v * dt * Math.max(0, 1 - s.t / 1.6) * 0.6; }
    }
    ships = ships.filter(s => s.state === 'afloat' ? Math.abs(s.X) < 1.3 * s.Z / FR + s.type.len : s.t < SINK);
    const afloat = ships.filter(s => s.state === 'afloat').length;
    const want = state === 'playing' && sunk >= 5 ? 3 : 2;
    spawnT -= dt;
    if (afloat < want && spawnT <= 0) { spawn(); spawnT = rnd(1.5, 3.5); }

    // a held shot loses value, but only while there is a torpedo to fire and something to fire it at
    if (state === 'playing' && torpedoes > 0 && ships.some(s => s.state === 'afloat' && Math.abs(s.X) < s.Z / FR)) held += dt;
    showValue();

    reload -= dt;
    for (const t of torps) {
      const z0 = BOW_Z + t.s * t.uz;
      t.s += T_SPEED * dt;
      const z1 = BOW_Z + t.s * t.uz;
      for (const s of ships) {
        if (s.state !== 'afloat' || s.Z <= z0 || s.Z > z1) continue;       // the nose crossed this ship's range this frame
        const tx = (s.Z - BOW_Z) / t.uz * t.ux;
        if (Math.abs(tx - s.X) <= s.type.len / 2) { hit(s, tx, t.value); t.dead = true; break; }
      }
      if (!t.dead && (z1 >= Z_END || Math.abs(t.s * t.ux) > 1.35 * z1 / FR)) { t.dead = true; miss(t); }
    }
    torps = torps.filter(t => !t.dead);

    for (const e of fx) e.t += dt;
    fx = fx.filter(e => e.t < 1.4);
    for (const p of pops) p.t += dt;
    pops = pops.filter(p => p.t < p.dur);
    for (const m of marks) m.t += dt;
    marks = marks.filter(m => m.t < 0.5);
    shake = Math.max(0, shake - dt * 2.2);
    flash = Math.max(0, flash - dt * 4);

    if (shown !== score) {
      shown += (score - shown) * Math.min(1, dt * 9);
      if (Math.abs(score - shown) < 5) shown = score;
      $('tons').textContent = fmt(shown);
    }
    if (state === 'playing' && torpedoes === 0 && !torps.length) {
      if (endT === null) endT = 1.3;
      endT -= dt;
      if (endT <= 0) finish();
    }
  }

  // ---------- draw: ships ----------
  function drawShip(s) {
    const [x, y, sc] = proj(s.X, 0, s.Z), L = s.type.len * sc;
    ctx.save();
    ctx.beginPath(); ctx.rect(x - L * 1.2, y - L, L * 2.4, L); ctx.clip();   // nothing shows below the waterline
    ctx.translate(x, y);
    if (s.state === 'sinking') {
      const k = s.t / SINK, hx = s.hit * L;
      ctx.translate(hx, 0);
      ctx.rotate((s.hit >= 0 ? 1 : -1) * 0.34 * Math.min(1, k * 1.6));
      ctx.translate(-hx, k * k * L * 0.36);
    }
    ctx.scale(L * s.dir, L);
    ctx.fillStyle = shipShade(s.Z);
    SHAPES[s.type.id]();
    ctx.restore();
    if (s.state === 'afloat') {
      ctx.strokeStyle = COL.wake; ctx.globalAlpha = 0.3; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x - L * 0.56, y + 0.5); ctx.lineTo(x + L * 0.56, y + 0.5); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // ---------- draw: torpedo, a lathed 3D hull seen through the same camera ----------
  // rings along the hull: [distance behind the nose as a share of length, radius as a share of full]
  const T_RINGS = [
    [0, 0.03], [0.02, 0.52], [0.05, 0.77], [0.09, 0.93], [0.14, 1], [0.24, 1], [0.4, 1], [0.55, 1], [0.68, 1],
    [0.78, 0.76], [0.88, 0.5], [0.96, 0.3], [1, 0.2]
  ];
  const T_SIDES = 14, T_TAIL = 8;                    // facets round the hull; index of the ring where the tail cone starts
  const T_FIN = [[0.80, 0.70], [0.86, 1.3], [0.975, 1.3], [0.975, 0.27]];
  const HL = (() => { const v = [-0.55, 0.78, -0.3], m = Math.hypot(...v); return v.map(c => c / m); })();   // sky glint direction

  function fillPoly(pts, colour, seam) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fillStyle = colour; ctx.fill();
    if (seam) { ctx.strokeStyle = colour; ctx.lineWidth = 0.7; ctx.lineJoin = 'round'; ctx.stroke(); }
  }
  function drawWake(t) {
    const tail = t.s - T_LEN * 1.03, SPAN = 85;
    if (tail <= 1) return;
    const q0 = Math.max(0, tail - SPAN), n = 12, left = [], right = [];
    for (let j = 0; j <= n; j++) {
      const q = q0 + (tail - q0) * j / n, age = (tail - q) / SPAN;          // 0 at the propellers
      const hw = T_RAD * (0.55 + 0.75 * Math.sqrt(age));                      // the bubble track spreads as it ages
      const X = q * t.ux, Z = BOW_Z + q * t.uz;
      left.push(proj(X - hw * t.uz, 0, Z + hw * t.ux));
      right.push(proj(X + hw * t.uz, 0, Z - hw * t.ux));
    }
    const a = proj(q0 * t.ux, 0, BOW_Z + q0 * t.uz), b = proj(tail * t.ux, 0, BOW_Z + tail * t.uz);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5) return;
    const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
    const a0 = 0.5 * Math.pow(1 - (tail - q0) / SPAN, 1.2);
    g.addColorStop(0, `rgba(${WAKE_RGB},${a0.toFixed(3)})`); g.addColorStop(1, `rgba(${WAKE_RGB},.5)`);
    fillPoly(left.concat(right.reverse()), g, false);
  }
  function drawTorp(t) {
    const ux = t.ux, uz = t.uz, vx = uz, vz = -ux;                          // u: heading. v: level, square to the hull
    const nX = t.s * ux, nZ = BOW_Z + t.s * uz;                             // nose
    const at = (a, th, r) => {                                              // a point on the hull, projected
      const c = Math.cos(th) * r;
      return proj(nX - a * T_LEN * ux + c * vx, T_Y + Math.sin(th) * r, nZ - a * T_LEN * uz + c * vz);
    };
    const rings = T_RINGS.map(([a, r]) => { const p = []; for (let k = 0; k < T_SIDES; k++) p.push(at(a, k / T_SIDES * TAU, r * T_RAD)); return p; });

    const segment = i => {
      const [a0, r0] = T_RINGS[i], [a1, r1] = T_RINGS[i + 1];
      const slope = (r0 - r1) * T_RAD / ((a1 - a0) * T_LEN);                // taper: tilts the surface toward the tail (or the nose)
      const mat = (a0 + a1) / 2 < 0.24 ? BRASS : STEEL;
      for (let k = 0; k < T_SIDES; k++) {
        const k2 = (k + 1) % T_SIDES, A = rings[i][k], B = rings[i][k2], C = rings[i + 1][k2], D = rings[i + 1][k];
        const area = (A[0] * B[1] - B[0] * A[1]) + (B[0] * C[1] - C[0] * B[1]) + (C[0] * D[1] - D[0] * C[1]) + (D[0] * A[1] - A[0] * D[1]);
        if (area >= 0) continue;                                            // facet faces away from the camera
        const th = (k + 0.5) / T_SIDES * TAU, c = Math.cos(th);
        let nx = c * vx - slope * ux, ny = Math.sin(th), nz = c * vz - slope * uz;
        const m = Math.hypot(nx, ny, nz); nx /= m; ny /= m; nz /= m;
        const sky = 0.5 + 0.5 * ny, glint = Math.pow(Math.max(0, nx * HL[0] + ny * HL[1] + nz * HL[2]), 8);
        fillPoly([A, B, C, D], mix(mat[0], mat[1], clamp(0.06 + 0.46 * Math.pow(sky, 1.6) + 0.5 * glint, 0, 1)), true);
      }
    };
    const fin = th => fillPoly(T_FIN.map(([a, r]) => at(a, th, r * T_RAD)), mix(STEEL[0], STEEL[1], 0.16 + 0.2 * Math.max(0, Math.sin(th))), true);

    // painter's order: the nose is always the far end, so work from nose to tail
    for (let i = 0; i < T_TAIL; i++) segment(i);
    const fX = nX - 0.9 * T_LEN * ux, fZ = nZ - 0.9 * T_LEN * uz, fins = [0, 0.25, 0.5, 0.75].map(f => f * TAU);
    const faces = th => Math.cos(th) * (vx * -fX + vz * -fZ) + Math.sin(th) * (CAM_H - T_Y) > 0;   // fin on the camera's side of the hull?
    fins.filter(th => !faces(th)).forEach(fin);
    for (let i = T_TAIL; i < T_RINGS.length - 1; i++) segment(i);
    fins.filter(faces).forEach(fin);
    fillPoly(rings[rings.length - 1], mix(STEEL[0], STEEL[1], 0.05), true);       // tail cap

    // propeller: a churned disc of water and four spinning blades
    const disc = []; for (let k = 0; k < T_SIDES; k++) disc.push(at(1.05, k / T_SIDES * TAU, T_RAD * 0.98));
    fillPoly(disc, `rgba(${WAKE_RGB},.24)`, false);
    const spin = t.spin + time * 23;
    for (let b = 0; b < 4; b++) {
      const th = spin + b * TAU / 4;
      fillPoly([at(1.05, th - 0.6, T_RAD * 0.16), at(1.05, th - 0.2, T_RAD * 0.95), at(1.05, th + 0.2, T_RAD * 0.95), at(1.05, th + 0.6, T_RAD * 0.16)], mix(STEEL[0], STEEL[1], 0.02), false);
    }
  }

  // ---------- draw: effects ----------
  function drawFx(e) {
    const k = e.t / 1.4, [x, y, sc] = proj(e.X, 0, e.Z), L = e.len * sc;
    const rise = k < 0.3 ? Math.sin(k / 0.3 * Math.PI / 2) : Math.cos((k - 0.3) / 0.7 * Math.PI / 2);
    const h = L * 0.8 * rise, w = L * (0.07 + 0.1 * k);
    ctx.globalAlpha = Math.max(0, 0.92 * (1 - k * k)); ctx.fillStyle = COL.wake;
    ctx.beginPath(); ctx.ellipse(x, y - h / 2, w, h / 2 + 1, 0, 0, TAU); ctx.fill();
    const fa = Math.max(0, 1 - k * 2.6);
    if (fa > 0) {
      ctx.globalAlpha = fa; ctx.fillStyle = COL.signal;
      ctx.beginPath(); ctx.arc(x, y - L * 0.07, L * (0.1 + 0.6 * k), 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath(); ctx.arc(x, y - L * 0.07, L * (0.05 + 0.26 * k), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function drawPop(p) {
    if (p.t < 0) return;
    const k = p.t / p.dur, q = proj(p.X, p.Y, p.Z), rise = k * R * 0.1;
    const big = Math.max(13, R * (p.soft ? 0.062 : 0.095)), small = Math.max(8, R * 0.042);
    let x = q[0], y = q[1] - rise;
    if (p.note) {                                                            // sits under the points: keep it clear of the reticle and the rim
      ctx.font = `500 ${small}px ${F_LBL}`;
      y = Math.min(q[1], G.yH - small * 1.9) - rise;
      const room = Math.max(0, Math.sqrt(Math.max(0, R * R - (y - cy) ** 2)) - R * 0.1 - ctx.measureText(p.note.toUpperCase()).width / 2);
      x = clamp(x, cx - room, cx + room);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = (p.soft ? 0.7 : 1) * Math.min(1, (1 - k) * 2.5);
    ctx.font = `700 ${big}px ${F_NUM}`;
    ctx.fillStyle = p.col; ctx.fillText(p.text, x, y);
    if (p.sub) {
      ctx.font = `500 ${small}px ${F_LBL}`;
      ctx.fillText(p.sub.toUpperCase(), x, y - big * 0.95);
    }
    if (p.note) ctx.fillText(p.note.toUpperCase(), x, y + small * 1.5);
    ctx.globalAlpha = 1;
  }
  function drawReticle() {
    const ink = 'rgba(12,18,22,.5)';
    ctx.strokeStyle = ink; ctx.fillStyle = 'rgba(12,18,22,.62)'; ctx.lineWidth = 1;
    const gap = R * 0.045, ext = R * 0.9;
    ctx.beginPath();
    ctx.moveTo(cx - ext, cy); ctx.lineTo(cx - gap, cy); ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + ext, cy);
    ctx.moveTo(cx, cy - ext * 0.7); ctx.lineTo(cx, cy - gap); ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + ext);
    for (let i = 1; i <= 8; i++) {
      const o = i * R * 0.1, h = (i % 5 === 0 ? 0.04 : 0.02) * R;
      ctx.moveTo(cx - o, cy - h); ctx.lineTo(cx - o, cy + h); ctx.moveTo(cx + o, cy - h); ctx.lineTo(cx + o, cy + h);
      ctx.moveTo(cx - h, cy + o); ctx.lineTo(cx + h, cy + o);
      if (i <= 6) { ctx.moveTo(cx - h, cy - o); ctx.lineTo(cx + h, cy - o); }
    }
    // bearing strip, true degrees, 5 degree ticks
    const by = cy - R * 0.8;
    for (let k = -4; k <= 4; k++) {
      const x = cx + k * R * 0.13, h = (k % 2 === 0 ? 0.045 : 0.025) * R;
      ctx.moveTo(x, by); ctx.lineTo(x, by + h);
    }
    ctx.stroke();
    ctx.font = `500 ${Math.max(8, R * 0.042)}px ${F_LBL}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    for (let k = -4; k <= 4; k += 2) {
      const deg = ((bearing + k * 5) % 360 + 360) % 360;
      ctx.fillText(String(deg).padStart(3, '0'), cx + k * R * 0.13, by - R * 0.012);
    }
    ctx.beginPath(); ctx.moveTo(cx, by + R * 0.06); ctx.lineTo(cx - R * 0.018, by + R * 0.09); ctx.lineTo(cx + R * 0.018, by + R * 0.09); ctx.closePath(); ctx.fill();
  }

  // ---------- draw: frame ----------
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COL.housing; ctx.fillRect(0, 0, W, H);
    const yH = G.yH;

    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.clip();
    if (shake > 0 && !reduce) ctx.translate((Math.random() - 0.5) * shake * R * 0.035, (Math.random() - 0.5) * shake * R * 0.035);
    const pad = R * 0.1, x0 = cx - R - pad, ww = 2 * R + 2 * pad;

    let g = ctx.createLinearGradient(0, cy - R, 0, yH);
    g.addColorStop(0, COL.skyTop); g.addColorStop(1, COL.skyLow);
    ctx.fillStyle = g; ctx.fillRect(x0, cy - R - pad, ww, yH - (cy - R - pad));
    const sunX = cx - R * 0.44, sunY = yH - R * 0.12;
    g = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, R * 0.6);
    g.addColorStop(0, 'rgba(255,246,222,.95)'); g.addColorStop(0.07, 'rgba(255,244,214,.6)'); g.addColorStop(0.3, 'rgba(255,240,205,.16)'); g.addColorStop(1, 'rgba(255,240,205,0)');
    ctx.fillStyle = g; ctx.fillRect(x0, cy - R - pad, ww, yH - (cy - R - pad));

    g = ctx.createLinearGradient(0, yH, 0, cy + R);
    g.addColorStop(0, COL.seaFar); g.addColorStop(0.28, '#3d5c62'); g.addColorStop(1, COL.seaNear);
    ctx.fillStyle = g; ctx.fillRect(x0, yH, ww, cy + R + pad - yH);
    g = ctx.createLinearGradient(0, yH, 0, yH + R * 0.09);
    g.addColorStop(0, 'rgba(227,217,195,.55)'); g.addColorStop(1, 'rgba(227,217,195,0)');
    ctx.fillStyle = g; ctx.fillRect(x0, yH, ww, R * 0.09);

    ctx.strokeStyle = COL.wake; ctx.lineWidth = 1; ctx.lineCap = 'butt';
    for (const w of waves) {
      const [wx, wy, sc] = proj(w.X + Math.sin(time * 0.35 + w.ph) * 0.5, 0, w.Z), l = Math.max(1.5, w.l * sc);
      ctx.globalAlpha = 0.07 + 0.13 * (0.5 + 0.5 * Math.sin(time * 0.9 + w.ph));
      ctx.beginPath(); ctx.moveTo(wx - l, wy); ctx.lineTo(wx + l, wy); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if (state === 'playing' && aimVisible) {
      const q = (Z_END - BOW_Z) / Math.cos(aimAng), a = proj(0, 0, BOW_Z), b = proj(q * Math.sin(aimAng), 0, Z_END);
      ctx.strokeStyle = COL.wake; ctx.globalAlpha = 0.22; ctx.lineWidth = 1; ctx.setLineDash([3, 6]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    for (const m of marks) {
      const k = m.t / 0.5;
      ctx.strokeStyle = COL.wake; ctx.globalAlpha = 0.8 * (1 - k); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx + m.x * R, cy + m.y * R, R * (0.02 + 0.05 * k), 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // wakes lie on the water; then ships and torpedo hulls together, farthest first
    for (const t of torps) drawWake(t);
    const things = ships.map(s => [s.Z, drawShip, s]).concat(torps.map(t => [BOW_Z + t.s * t.uz, drawTorp, t]));
    things.sort((a, b) => b[0] - a[0]);
    for (const [, paint, thing] of things) paint(thing);
    for (const e of fx) drawFx(e);
    for (const p of pops) drawPop(p);

    if (flash > 0) { ctx.fillStyle = `rgba(255,246,222,${0.2 * flash})`; ctx.fillRect(x0, cy - R - pad, ww, ww); }
    if (state !== 'playing') { ctx.fillStyle = 'rgba(10,15,19,.68)'; ctx.fillRect(x0, cy - R - pad, ww, ww); }
    ctx.restore();

    // scope optics and housing
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.clip();
    if (state === 'playing') drawReticle();
    const v = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R);
    v.addColorStop(0, 'rgba(5,8,10,0)'); v.addColorStop(0.8, 'rgba(5,8,10,.42)'); v.addColorStop(1, 'rgba(5,8,10,.94)');
    ctx.fillStyle = v; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    ctx.restore();
    ctx.lineWidth = Math.max(3, R * 0.03); ctx.strokeStyle = COL.bezel;
    ctx.beginPath(); ctx.arc(cx, cy, R + ctx.lineWidth / 2, 0, TAU); ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(226,232,226,.09)';
    ctx.beginPath(); ctx.arc(cx, cy, R + Math.max(3, R * 0.03), 0, TAU); ctx.stroke();
  }

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now; time += dt;
    update(dt); draw();
    requestAnimationFrame(frame);
  }

  // ---------- input ----------
  const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const inScope = (x, y) => Math.hypot(x - cx, y - cy) <= R;
  cv.addEventListener('pointerdown', e => {
    if (state !== 'playing') return;
    const [x, y] = local(e);
    if (!inScope(x, y)) return;
    e.preventDefault();
    aimAng = aimAt(x, y);
    if (fire(aimAng)) marks.push({ x: (x - cx) / R, y: (y - cy) / R, t: 0 });
  });
  cv.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const [x, y] = local(e);
    aimVisible = inScope(x, y);
    if (aimVisible) aimAng = aimAt(x, y);
  });
  cv.addEventListener('pointerleave', () => { aimVisible = false; });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  const begin = () => { if (state === 'over' && performance.now() - overAt < 600) return; if (state !== 'playing') start(); };
  $('go').addEventListener('click', e => { e.stopPropagation(); begin(); });
  $('panel').addEventListener('click', begin);
  $('snd').addEventListener('click', () => { soundOn = !soundOn; save(SOUND_KEY, soundOn ? '1' : '0'); if (soundOn) sfx.ping(); hud(); $('snd').blur(); });
  window.addEventListener('keydown', e => {
    if (e.target.closest('a, button')) return;
    if (state !== 'playing') { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); begin(); } return; }
    if (e.key === 'ArrowLeft') { aimAng = clamp(aimAng - 0.02, -0.75, 0.75); aimVisible = true; e.preventDefault(); }
    else if (e.key === 'ArrowRight') { aimAng = clamp(aimAng + 0.02, -0.75, 0.75); aimVisible = true; e.preventDefault(); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) fire(aimAng); }
  });
  window.addEventListener('resize', resize);
  const sizes = new ResizeObserver(resize);
  sizes.observe(stage); sizes.observe($('top'));

  // ---------- boot ----------
  resize();
  spawn(-0.3); spawn(0.42);
  showRules(); hud();
  last = performance.now();
  requestAnimationFrame(frame);
})();
