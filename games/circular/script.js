(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- marking ----------
  // A stroke is a list of [x, y] in board units: 1 is the board's shorter side. The mark is three whole numbers
  // that add up to the total. The stroke is spaced out evenly first, so drawing slowly earns nothing.
  const ROUND = 60, CLOSED = 20, SIZE = 20;
  const WORST = 0.1;                    // roundness is worth nothing once you miss by a tenth of the radius on average
  const LOOSE = 0.03, OPEN = 0.63;      // ends this close count as joined, and this far apart as wide open, in radii
  const FULL_SIZE = 0.75;               // a circle this wide gets full marks for size
  const LEAST = 0.25;                   // less of a turn than this is a line, not a circle
  const SAMPLES = 1500, DEGREES = 360;
  const GRADES = [
    [97, 'A+'], [93, 'A'], [90, 'A−'], [87, 'B+'], [83, 'B'], [80, 'B−'],
    [77, 'C+'], [73, 'C'], [70, 'C−'], [60, 'D'], [0, 'F']
  ];
  const gradeOf = total => GRADES.find(([least]) => total >= least)[1];
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  function spaceEvenly(points, count) {
    const at = [0];
    for (const [i, p] of points.slice(1).entries()) at.push(at[i] + apart(p, points[i]));
    const out = [];
    let j = 1;
    for (let i = 0; i < count; i++) {
      const s = at.at(-1) * i / (count - 1);
      while (j < points.length - 1 && at[j] < s) j++;
      const k = (s - at[j - 1]) / (at[j] - at[j - 1] || 1);
      out.push([lerp(points[j - 1][0], points[j][0], k), lerp(points[j - 1][1], points[j][1], k)]);
    }
    return out;
  }
  // Least-squares circle through a cloud of points, worked out around their middle. Null if they all sit on one line.
  function bestCircle(points) {
    const n = points.length, mean = f => points.reduce((sum, p) => sum + f(p), 0) / n;
    const mx = mean(p => p[0]), my = mean(p => p[1]);
    const near = points.map(([x, y]) => [x - mx, y - my]), avg = f => near.reduce((sum, [u, v]) => sum + f(u, v), 0) / n;
    const uu = avg(u => u * u), vv = avg((u, v) => v * v), uv = avg((u, v) => u * v);
    const a = avg((u, v) => u * (u * u + v * v)) / 2, b = avg((u, v) => v * (u * u + v * v)) / 2;
    const det = uu * vv - uv * uv;
    if (det <= 1e-7 * (uu + vv) ** 2) return null;
    const x = (a * vv - b * uv) / det, y = (b * uu - a * uv) / det;
    return { x: x + mx, y: y + my, r: Math.sqrt(x * x + y * y + uu + vv) };
  }
  function markCircle(stroke) {
    const points = spaceEvenly(stroke, SAMPLES), circle = bestCircle(points);
    const mark = { round: 0, closed: 0, size: 0, total: 0, circle, covered: 0, laps: 0, way: 1, wander: 0, off: [], worst: null };
    if (!circle) return mark;
    const { x, y, r } = circle;
    const miss = points.map(p => Math.hypot(p[0] - x, p[1] - y) / r - 1);   // + is outside the perfect circle, in radii
    const turn = [];                                                        // angle round the center, never jumping back
    for (const p of points) {
      const a = Math.atan2(p[1] - y, p[0] - x), was = turn.at(-1) ?? a;
      turn.push(a + TAU * Math.round((was - a) / TAU));
    }

    // average miss for each degree of the circle; degrees you never reached stay null
    const bins = Array.from({ length: DEGREES }, () => ({ sum: 0, abs: 0, n: 0 }));
    for (let i = 1; i < points.length; i++) {
      const [from, to] = [turn[i - 1], turn[i]].sort((a, b) => a - b).map(a => Math.floor(a / TAU * DEGREES));
      for (let d = from; d <= to; d++) {
        const bin = bins[(d % DEGREES + DEGREES) % DEGREES];
        bin.sum += miss[i]; bin.abs += Math.abs(miss[i]); bin.n++;
      }
    }
    mark.off = bins.map(b => b.n ? b.sum / b.n : null);
    mark.covered = bins.filter(b => b.n).length / DEGREES;
    const whole = turn.at(-1) - turn[0];
    mark.way = whole < 0 ? -1 : 1;
    mark.laps = Math.abs(whole) / TAU;
    mark.wander = points.slice(1).reduce((sum, p, i) => sum + apart(p, points[i]), 0) / (TAU * r);   // 1 is a tidy lap
    if (mark.covered < LEAST) return mark;

    const average = bins.reduce((sum, b) => sum + (b.n ? b.abs / b.n : WORST), 0) / DEGREES;
    mark.round = Math.round(ROUND * clamp(1 - average / WORST, 0, 1));
    if (!mark.round) return mark;                                           // a scribble earns nothing for being big

    // The ends may overrun: each one only has to land on the line drawn most of a lap away from it.
    const first = points[0], last = points.at(-1), swept = turn.map(a => mark.way * (a - turn[0]));
    let gap = apart(first, last);
    for (const [i, p] of points.entries()) {
      if (swept.at(-1) - swept[i] > TAU * 0.75) gap = Math.min(gap, apart(p, last));
      if (swept[i] > TAU * 0.75) gap = Math.min(gap, apart(p, first));
    }
    mark.closed = Math.round(CLOSED * clamp((OPEN - gap / r) / (OPEN - LOOSE), 0, 1));
    mark.size = Math.round(SIZE * Math.min(1, 2 * r / FULL_SIZE) * mark.covered);
    mark.total = mark.round + mark.closed + mark.size;

    // where you strayed most, looking at a few degrees at a time
    const smooth = mark.off.map((_, d) => {
      let sum = 0;
      for (let k = -4; k <= 4; k++) sum += mark.off[(d + k + DEGREES) % DEGREES] ?? 0;
      return sum / 9;
    });
    const at = smooth.reduce((top, v, d) => Math.abs(v) > Math.abs(smooth[top]) ? d : top, 0);
    mark.worst = { at, off: smooth[at] };
    return mark;
  }
  // Two bulges make an egg, three a triangle, four a square: whichever rhythm in the misses drowns out the rest.
  function shapeOf(off) {
    const swing = k => {
      let c = 0, s = 0;
      for (const [d, v] of off.entries()) { c += (v ?? 0) * Math.cos(k * d / DEGREES * TAU); s += (v ?? 0) * Math.sin(k * d / DEGREES * TAU); }
      return 2 * Math.hypot(c, s) / DEGREES;
    };
    const swings = [2, 3, 4, 5, 6].map(swing), top = Math.max(...swings);
    if (top < 0.03 || swings.some(v => v !== top && v > top * 0.6)) return null;
    return ['egg', 'triangle', 'square'][swings.indexOf(top)] ?? null;
  }
  // One line from the teacher, about whatever cost the most.
  function noteFor(mark) {
    const { round, closed, size, total, covered, laps, wander, off } = mark;
    if (covered < LEAST) return 'That’s a line.';
    if (covered < 0.85) return 'You stopped early.';
    if (total >= 97) return 'Put the compass away.';
    if (total >= 93) return 'Suspiciously good.';
    if (total >= 90) return 'Very good. Again.';
    if (!round && wander > 1.8) return 'That’s a scribble.';
    if (laps > 1.6) return 'Once round is enough.';
    const lost = { round: ROUND - round, closed: CLOSED - closed, size: SIZE - size }, most = Math.max(...Object.values(lost));
    if (lost.closed === most) return 'The ends don’t meet.';
    if (lost.size === most) return round >= 48 ? 'Good, but small.' : 'Bigger. Use the board.';
    const shape = shapeOf(off);
    if (shape) return `That’s ${shape === 'egg' ? 'an' : 'a'} ${shape}.`;
    return round >= 45 ? 'Nearly there.' : round >= 25 ? 'Wobbly. One smooth go.' : 'That’s a potato.';
  }

  // ---------- screen ----------
  const $ = id => document.getElementById(id);
  const stage = $('stage'), view = $('view'), ctx = view.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FONT = 'Sriracha, "Segoe Print", "Bradley Hand", "Chalkboard SE", cursive';
  const BEST_KEY = 'circular-best', SOUND_KEY = 'circular-sound';
  const load = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const ease = t => t * t * (3 - 2 * t);
  const mix = (a, b, t) => a.map((v, i) => Math.round(lerp(v, b[i], t)));
  const rgb = (c, a = 1) => `rgba(${c.join(',')},${a})`;

  const SLATE = [29, 33, 34];
  const COLORS = { white: [242, 240, 231], yellow: [255, 214, 92], red: [255, 117, 102] };
  const WOOD = [[88, 52, 24], [186, 126, 68], [240, 196, 134]];             // dark, middle, light
  const BRASS = [[92, 64, 22], [206, 160, 74], [255, 232, 168]];
  const STEEL = [[52, 58, 62], [142, 152, 158], [236, 242, 244]];

  let W = 0, H = 0, dpr = 1;
  let S = 1, boardH = 0, trayH = 60, line = 8;    // S: px per board unit. line: width of a chalk line
  const toBoard = ([x, y]) => [(x - W / 2) / S, (y - boardH / 2) / S];
  const toPx = ([x, y]) => [W / 2 + x * S, boardH / 2 + y * S];

  // ---------- sound ----------
  let ac = null, scrape = null, soundOn = load(SOUND_KEY) !== '0';
  function audio() {
    if (!soundOn) return null;
    try {
      ac ??= new AudioContext();
      if (ac.state === 'suspended') ac.resume();
    } catch { return null; }
    return ac;
  }
  function hiss(a, seconds) {
    const buffer = a.createBuffer(1, Math.floor(a.sampleRate * seconds), a.sampleRate), data = buffer.getChannelData(0);
    let rough = 0.5;
    for (let i = 0; i < data.length; i++) {
      if (i % 90 === 0) rough = lerp(rough, Math.random(), 0.5);            // chalk catches and slips on the slate
      data[i] = (Math.random() * 2 - 1) * (0.35 + rough * 0.9);
    }
    const source = a.createBufferSource();
    source.buffer = buffer;
    return source;
  }
  function burst(duration, volume, f0, f1 = f0, type = 'bandpass', delay = 0) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + delay, source = hiss(a, duration), filter = a.createBiquadFilter(), gain = a.createGain();
    filter.type = type; filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(f0, t); filter.frequency.exponentialRampToValueAtTime(f1, t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + duration * 0.15);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(filter).connect(gain).connect(a.destination);
    source.start(t);
  }
  function tone(f0, f1, duration, type, volume, delay = 0) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + delay, osc = a.createOscillator(), gain = a.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t); osc.frequency.exponentialRampToValueAtTime(f1, t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(a.destination);
    osc.start(t); osc.stop(t + duration + 0.05);
  }
  // One scrape runs all the time; the speed of the chalk sets how loud and how bright it is.
  function scrapeAt(speed, volume = 1) {
    if (!scrape) {
      if (!speed) return;
      const a = audio();
      if (!a) return;
      const source = hiss(a, 2.3), filter = a.createBiquadFilter(), gain = a.createGain();
      source.loop = true;
      filter.type = 'bandpass'; filter.Q.value = 0.7;
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(a.destination);
      source.start();
      scrape = { filter, gain };
    }
    const t = ac.currentTime;
    scrape.gain.gain.setTargetAtTime(soundOn ? volume * 0.3 * Math.min(1, speed / 2.2) : 0, t, 0.025);
    scrape.filter.frequency.setTargetAtTime(1700 + 1500 * Math.min(1, speed / 3), t, 0.04);
  }
  const sfx = {
    tap() { burst(0.05, 0.3, 2600, 1500); tone(420, 170, 0.06, 'triangle', 0.16); },
    plant() { tone(170, 70, 0.14, 'sine', 0.4); burst(0.07, 0.24, 900, 400); },
    write() { for (const i of [0, 1, 2]) burst(0.07, 0.11, 2700 + i * 260, 2000, 'bandpass', i * 0.085); },
    rule() { burst(0.2, 0.12, 2200, 2900); },
    grade() { burst(0.13, 0.22, 2100, 1500); burst(0.32, 0.16, 1700, 2700, 'bandpass', 0.17); },
    wipe() { burst(0.2, 0.28, 520, 900, 'lowpass'); },
    bell() { for (const [f, v] of [[2093, 0.1], [4190, 0.04], [5610, 0.02]]) { tone(f, f, 1.3, 'sine', v); tone(f, f, 1.5, 'sine', v, 0.16); } }
  };

  // ---------- chalk ----------
  // The slate has a tooth: high spots take chalk, low spots stay bare. The grain is one tile fixed to the board,
  // so every line, letter and smudge catches on the same spots.
  const TILE = 256;
  const tooth = (() => {
    const white = Float32Array.from({ length: TILE * TILE }, Math.random), field = new Float32Array(TILE * TILE), wrap = v => v & (TILE - 1);
    const at = (x, y) => white[wrap(y) * TILE + wrap(x)];
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const near = (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) / 4;
        const wide = (at(x - 3, y + 2) + at(x + 2, y + 3) + at(x + 3, y - 2) + at(x - 2, y - 3)) / 4;
        field[y * TILE + x] = at(x, y) * 0.42 + near * 0.9 + wide * 0.45;
      }
    }
    const sorted = Float32Array.from(field).sort();
    return { field, cut: share => sorted[Math.floor((1 - share) * (sorted.length - 1))] };
  })();
  function grain(color, share) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = TILE;
    const c = tile.getContext('2d'), image = c.createImageData(TILE, TILE), cut = tooth.cut(share);
    for (const [i, v] of tooth.field.entries()) {
      image.data.set(color, i * 4);
      image.data[i * 4 + 3] = 255 * clamp((v - cut) / 0.09 + 0.5, 0, 1);
    }
    c.putImageData(image, 0, 0);
    return ctx.createPattern(tile, 'repeat');
  }
  // halo: loose dust at the edges, in a color so close to the slate that overlaps don't show. body and core: the line itself.
  const CHALK = Object.fromEntries(Object.entries(COLORS).map(([name, color]) =>
    [name, { rgb: color, halo: grain(mix(SLATE, color, 0.42), 0.16), body: grain(color, 0.66), core: grain(color, 0.88) }]));

  // finer on sharp screens, so a grain stays about one real pixel and a half
  const setGrain = () => {
    const size = new DOMMatrix().scale(dpr > 1.4 ? 0.58 : 0.8);
    for (const { halo, body, core } of Object.values(CHALK)) for (const pattern of [halo, body, core]) pattern.setTransform(size);
  };

  function chalkLine(c, trace, width, color) {
    c.lineCap = c.lineJoin = 'round';
    for (const [spread, layer] of [[1.75, 'halo'], [1, 'body'], [0.6, 'core']]) {
      c.lineWidth = width * spread;
      c.strokeStyle = CHALK[color][layer];
      c.beginPath(); trace(c); c.stroke();
    }
  }
  function chalkText(c, text, x, y, size, color, { align = 'left', alpha = 1 } = {}) {
    if (alpha < 0.05) return;                     // this faint, rounding turns chalk darker than the slate
    c.font = `${size}px ${FONT}`;
    c.textAlign = align; c.textBaseline = 'alphabetic';
    c.globalAlpha = alpha * 0.42; c.fillStyle = rgb(CHALK[color].rgb); c.fillText(text, x, y);
    c.globalAlpha = alpha; c.fillStyle = CHALK[color].core; c.fillText(text, x, y);
    c.globalAlpha = 1;
  }

  // ---------- layers ----------
  const layer = () => { const el = document.createElement('canvas'); return { el, c: el.getContext('2d') }; };
  const board = layer(), ghost = layer(), old = layer(), mine = layer(), theirs = layer(), small = layer();
  const put = (l, alpha = 1, to = ctx) => { if (alpha > 0) { to.globalAlpha = alpha; to.drawImage(l.el, 0, 0, W, H); to.globalAlpha = 1; } };
  const clear = l => l.c.clearRect(0, 0, W, H);

  // The board: worn slate, sunlight through the classroom window, and the tray along the bottom.
  function paintBoard() {
    const { c } = board;
    c.fillStyle = rgb(SLATE); c.fillRect(0, 0, W, H);
    let g = c.createRadialGradient(W * 0.42, boardH * 0.4, 0, W * 0.42, boardH * 0.4, Math.hypot(W, boardH) * 0.62);
    g.addColorStop(0, 'rgba(255,255,255,.05)'); g.addColorStop(0.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.34)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);

    // light and old smears are painted small, then stretched, which blurs them
    const k = 1 / 14, s = small.c, w = Math.ceil(W * k), h = Math.ceil(boardH * k);
    small.el.width = w; small.el.height = h;
    s.lineCap = 'round';
    for (let i = 0; i < 26; i++) {                                          // years of a felt eraser
      const x = Math.random() * w, y = Math.random() * h, l = S * k * rnd(0.2, 0.55), a = rnd(-0.5, 0.35);
      s.strokeStyle = `rgba(226,232,226,${rnd(0.012, 0.034)})`; s.lineWidth = S * k * rnd(0.07, 0.15);
      s.beginPath(); s.moveTo(x - l * Math.cos(a), y - l * Math.sin(a)); s.quadraticCurveTo(x, y - l * 0.35, x + l * Math.cos(a), y + l * Math.sin(a)); s.stroke();
    }
    const pane = S * k * 0.36, gapX = pane * 0.12;                         // six panes of sun, slanting down from the left
    s.save();
    s.transform(1, 0.16, -0.42, 1, w * 0.5 - pane * 0.2, h * 0.5 - pane * 1.45);
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 3; col++) {
        s.fillStyle = `rgba(255,222,160,${0.088 - col * 0.013 - row * 0.01})`;
        s.fillRect((col - 1.5) * (pane + gapX), row * (pane * 1.35 + gapX), pane, pane * 1.35);
      }
    }
    s.restore();
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(small.el, 0, 0, w, h, 0, 0, W, boardH);
    c.globalAlpha = 0.05; c.fillStyle = CHALK.white.body; c.fillRect(0, 0, W, boardH); c.globalAlpha = 1;

    g = c.createLinearGradient(0, 0, 0, 16);                                // the nav's shadow
    g.addColorStop(0, 'rgba(0,0,0,.4)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, W, 16);
    paintTray(c);
  }
  function paintTray(c) {
    const y = boardH, lip = Math.round(trayH * 0.3);
    let g = c.createLinearGradient(0, y - 12, 0, y);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)');
    c.fillStyle = g; c.fillRect(0, y - 12, W, 12);
    g = c.createLinearGradient(0, y, 0, H);                                 // the ledge, then the face of the rail below it
    const at = lip / trayH;
    g.addColorStop(0, '#4a2c14'); g.addColorStop(at * 0.9, '#8d5c30'); g.addColorStop(at, '#d79f62');
    g.addColorStop(at + 0.05, '#a56f3b'); g.addColorStop(1, '#6b421f');
    c.fillStyle = g; c.fillRect(0, y, W, trayH);
    c.save();
    c.beginPath(); c.rect(0, y + lip + 2, W, trayH); c.clip();
    for (let i = 0; i < 16; i++) {                                          // wood grain
      const gy = y + lip + rnd(2, trayH - lip), sway = rnd(-5, 5);
      c.strokeStyle = `rgba(52,26,8,${rnd(0.1, 0.3)})`; c.lineWidth = rnd(0.6, 1.6);
      c.beginPath(); c.moveTo(-10, gy); c.bezierCurveTo(W * 0.3, gy + sway, W * 0.6, gy - sway, W + 10, gy + sway * 0.5); c.stroke();
    }
    c.restore();
    c.fillStyle = 'rgba(240,238,228,.13)';                                  // dust that has settled on the ledge
    for (let i = 0; i < W / 5; i++) c.fillRect(Math.random() * W, y + rnd(lip * 0.25, lip * 0.95), rnd(1, 3), 1);
    const ledge = y + lip * 0.86, u = trayH / 60, mid = W / 2;
    for (const [x, length, color] of [[-108, 30, 'yellow'], [82, 24, 'red'], [112, 15, 'white']]) stub(c, mid + x * u, ledge, length * u, 8 * u, CHALK[color].rgb);
  }
  function stub(c, x, base, length, thick, color) {
    c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(x + 2, base - 1, length, 3);
    const g = c.createLinearGradient(0, base - thick, 0, base);
    g.addColorStop(0, rgb(mix(color, [255, 255, 255], 0.35))); g.addColorStop(0.45, rgb(color)); g.addColorStop(1, rgb(mix(color, [40, 30, 24], 0.5)));
    c.fillStyle = g; c.beginPath(); c.roundRect(x, base - thick, length, thick, thick * 0.3); c.fill();
  }
  function paintEraserInTray() {
    const u = trayH / 60, w = 92 * u, x = W / 2 - w / 2, base = boardH + Math.round(trayH * 0.3) * 0.9, felt = 13 * u, wood = 11 * u;
    ctx.fillStyle = 'rgba(0,0,0,.42)'; ctx.beginPath(); ctx.ellipse(W / 2 + 4, base, w * 0.52, 4 * u, 0, 0, TAU); ctx.fill();
    let g = ctx.createLinearGradient(0, base - felt, 0, base);
    g.addColorStop(0, '#3d4247'); g.addColorStop(1, '#7f8685');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x + 2, base - felt, w - 4, felt, 2); ctx.fill();
    ctx.strokeStyle = 'rgba(20,22,24,.55)'; ctx.lineWidth = 1.2 * u;
    ctx.beginPath();
    for (let i = 1; i < 8; i++) { ctx.moveTo(x + w * i / 8, base - felt); ctx.lineTo(x + w * i / 8, base - 1); }
    ctx.stroke();
    g = ctx.createLinearGradient(0, base - felt - wood, 0, base - felt);
    g.addColorStop(0, '#f0c486'); g.addColorStop(0.3, '#c98f50'); g.addColorStop(1, '#84542a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x, base - felt - wood, w, wood, [5 * u, 5 * u, 1, 1]); ctx.fill();
  }

  // Wiped chalk never quite leaves. What was there is smeared by shrinking and stretching it, under what is left from before.
  function smudge(from) {
    const k = 1 / 9, w = Math.ceil(W * k), h = Math.ceil(H * k);
    small.el.width = w; small.el.height = h;
    for (const [dx, a] of [[-2.6, 0.3], [-1.2, 0.4], [0, 0.4], [1.2, 0.4], [2.6, 0.3]]) { small.c.globalAlpha = a; small.c.drawImage(from.el, dx, dx * 0.3, w, h); }
    const { c } = ghost;
    c.globalCompositeOperation = 'destination-in'; c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 0.2; c.drawImage(small.el, 0, 0, W, H);
    c.globalAlpha = 0.03; c.drawImage(from.el, 0, 0, W, H);
    c.globalAlpha = 1;
  }

  // ---------- state ----------
  let state = 'ready';                            // ready, drawing, marking, done, wiping
  let time = 0, last = 0, since = 0;              // since: seconds in this state
  let stroke = [];                                // your line, in board units
  let mark = null, sheet = null;                  // the mark, and everything the teacher is about to draw for it
  let best = Number(load(BEST_KEY)) || 0;
  let prompt = 1, fade = 0;                       // how much of the prompt and of the old drawing still shows
  let stick = null, pointer = null, pace = 0;     // the stick of chalk, the pointer drawing with it, and its speed
  let sweep = null, dust = [];
  const motes = Array.from({ length: 34 }, () => ({ x: rnd(-0.62, 0.62), y: rnd(-0.5, 0.5), z: rnd(0.4, 1), a: rnd(0, TAU), v: rnd(0.006, 0.02) }));
  const enter = next => { state = next; since = 0; };

  // ---------- your line ----------
  // Each new point adds one short curve between the middles of the last two steps, so the line is smooth
  // without moving: the marking uses the points themselves.
  function addPiece(i) {
    const [a, b, d] = [stroke[Math.max(0, i - 2)], stroke[Math.max(0, i - 1)], stroke[i]].map(toPx);
    const from = i < 2 ? b : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], to = [(b[0] + d[0]) / 2, (b[1] + d[1]) / 2];
    chalkLine(mine.c, c => { c.moveTo(...from); c.quadraticCurveTo(...b, ...to); }, line, 'white');
  }
  function finishLine() {
    const [a, b] = stroke.slice(-2).map(toPx);
    chalkLine(mine.c, c => { c.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); c.lineTo(...b); }, line, 'white');
  }
  function redrawLine() {
    clear(mine);
    for (let i = 1; i < stroke.length; i++) addPiece(i);
    if (state !== 'drawing' && stroke.length > 1) finishLine();
  }
  const shed = (x, y, n, color = 'white') => {
    if (reduce) return;
    for (let i = 0; i < n; i++) dust.push({ x: x + rnd(-3, 3), y, vx: rnd(-14, 14), vy: rnd(8, 46), r: rnd(0.6, 1.5), t: 0, life: rnd(0.5, 1.1), color });
  };

  function retire() {                             // whatever is on the board becomes the old drawing
    clear(old);
    put(mine, 1, old.c); put(theirs, 1, old.c);
    clear(mine); clear(theirs);
    smudge(old);
    stroke = []; mark = null; sheet = null;
  }
  function begin(point) {
    if (state === 'wiping') { sweep = null; clear(old); }
    if (state === 'marking' || state === 'done') { bake(); retire(); fade = 1; }
    stroke = [toBoard(point)];
    enter('drawing');
    pace = 0;
    sfx.tap(); shed(...point, 5);
    chalkLine(mine.c, c => { c.moveTo(...point); c.lineTo(point[0] + 0.1, point[1]); }, line, 'white');
  }
  function extend(point) {
    const p = toBoard(point), step = apart(p, stroke.at(-1));
    if (step * S < 0.6) return;
    stroke.push(p);
    pace += step * 14;                            // decays in update(), so it settles near board units per second
    addPiece(stroke.length - 1);
    if (Math.random() < step * 14) shed(...point, 1);
  }
  function lift() {
    pointer = null;
    const length = stroke.slice(1).reduce((sum, p, i) => sum + apart(p, stroke[i]), 0);
    if (length < 0.08) {                          // a tap, not a circle
      clear(mine); stroke = []; enter('ready');
      return;
    }
    finishLine();
    mark = markCircle(stroke);
    mark.record = best > 0 && mark.total > best;
    if (mark.total > best) { best = mark.total; save(BEST_KEY, String(best)); }
    enter('marking');
    sheet = makeSheet();
    const grade = gradeOf(mark.total).replace('+', ' plus').replace('−', ' minus');
    $('say').textContent = `${mark.total} out of 100, ${grade}. Round ${mark.round} of ${ROUND}, closed ${mark.closed} of ${CLOSED}, size ${mark.size} of ${SIZE}. ${noteFor(mark)}${mark.record ? ' New best.' : ''}`;
  }

  // ---------- what the teacher draws ----------
  // The sheet is a list of pieces, each with a start time, a length and a way to paint itself part done.
  // Once they are all finished they are painted one last time into their own layer.
  const COMPASS = { flyIn: 0.2, plant: 0.62, open: 0.7, start: 0.95, finish: 2.0, gone: 2.55 };
  const compassFits = m => m.circle && m.covered >= LEAST && m.circle.r < 0.9;
  function makeSheet() {
    const pieces = [], withCompass = compassFits(mark), spot = placeReport(reportSize());
    const add = (at, length, paint, sound) => pieces.push({ at, length, paint, sound, heard: false });
    let at = 0.3;
    if (withCompass) {
      const [x, y] = toPx([mark.circle.x, mark.circle.y]), r = mark.circle.r * S, from = startAngle();
      add(COMPASS.start, COMPASS.finish - COMPASS.start, (c, k) => {
        if (k > 0) chalkLine(c, () => c.arc(x, y, r, from, from + mark.way * TAU * ease(k), mark.way < 0), line * 0.62, 'yellow');
        if (k > 0 && !spot.inside) chalkLine(c, () => { c.moveTo(x - line * 0.7, y); c.lineTo(x + line * 0.7, y); c.moveTo(x, y - line * 0.7); c.lineTo(x, y + line * 0.7); }, line * 0.4, 'yellow');
      });
      if (mark.round) {
        add(COMPASS.finish + 0.05, 0.5, (c, k) => hatch(c, x, y, r, k));
        if (Math.abs(mark.worst.off) > 0.03) add(COMPASS.finish + 0.5, 0.3, (c, k) => ringWorst(c, x, y, r, k), sfx.rule);
      }
      at = COMPASS.finish + 0.3;
    }
    addReport(add, at, spot);
    return { pieces, withCompass, planted: false, end: Math.max(...pieces.map(p => p.at + p.length), withCompass ? COMPASS.gone : 0) };
  }
  const startAngle = () => Math.atan2(stroke[0][1] - mark.circle.y, stroke[0][0] - mark.circle.x);
  const onLine = (x, y, r, degree, share = 1) => {        // a point on your line at that degree, or part of the way out to it
    const d = Math.floor((degree % DEGREES + DEGREES) % DEGREES), a = degree / DEGREES * TAU, far = r * (1 + (mark.off[d] ?? 0) * share);
    return [x + far * Math.cos(a), y + far * Math.sin(a)];
  };
  // red strokes filling the space between the perfect circle and yours
  function hatch(c, x, y, r, k) {
    const step = clamp(620 / r, 1.6, 6), begins = startAngle() / TAU * DEGREES;
    chalkLine(c, () => {
      for (let d = 0; d < DEGREES * k; d += step) {
        const degree = begins + d * mark.way, off = mark.off[Math.floor((degree % DEGREES + DEGREES) % DEGREES)];
        if (off === null || Math.abs(off) * r < line * 0.9) continue;
        c.moveTo(...onLine(x, y, r, degree, 0.12)); c.lineTo(...onLine(x, y, r, degree + step * 0.8, 0.88));
      }
    }, line * 0.24, 'red');
  }
  function ringWorst(c, x, y, r, k) {
    const [wx, wy] = onLine(x, y, r, mark.worst.at, 0.5), size = Math.max(line * 2.6, Math.abs(mark.worst.off) * r * 0.95 + line * 1.6);
    loop(c, wx, wy, size * 1.15, size, k, line * 0.42);
  }
  // a quick hand-drawn ring that overshoots its own start
  function loop(c, x, y, rx, ry, k, width) {
    chalkLine(c, () => {
      for (let i = 0; i <= 44 * k; i++) {
        const t = i / 44, a = -2 + t * TAU * 1.12, grow = 0.94 + 0.13 * t;
        c.lineTo(x + rx * grow * Math.cos(a), y + ry * grow * Math.sin(a));
      }
    }, width, 'red');
  }

  // The sum goes wherever the drawing left the most room: beside it, under it, over it, or inside the circle.
  const reportSize = () => clamp(S * 0.046, 16, 36);    // height of its letters, in px
  function placeReport(u) {
    const px = stroke.map(toPx), xs = px.map(p => p[0]), ys = px.map(p => p[1]), pad = u * 0.7;
    const box = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    const middle = compassFits(mark) ? { p: toPx([mark.circle.x, mark.circle.y]), r: mark.circle.r * S } : null;
    if (middle) {
      box.left = Math.min(box.left, middle.p[0] - middle.r); box.right = Math.max(box.right, middle.p[0] + middle.r);
      box.top = Math.min(box.top, middle.p[1] - middle.r); box.bottom = Math.max(box.bottom, middle.p[1] + middle.r);
    }
    const tall = { w: u * 10.4, h: u * 10.3, wide: false }, wide = { w: u * 19, h: u * 6.1, wide: true };
    const midY = (box.top + box.bottom) / 2;
    const spots = [
      { ...tall, x: (box.right + W) / 2 - tall.w / 2, y: midY - tall.h / 2 },
      { ...tall, x: box.left / 2 - tall.w / 2, y: midY - tall.h / 2 },
      { ...wide, x: W / 2 - wide.w / 2, y: (box.bottom + boardH) / 2 - wide.h / 2 },
      { ...wide, x: W / 2 - wide.w / 2, y: box.top / 2 - wide.h / 2 }
    ];
    for (const s of spots) {
      s.x = clamp(s.x, pad, Math.max(pad, W - s.w - pad)); s.y = clamp(s.y, pad, Math.max(pad, boardH - s.h - pad));
      const over = [Math.min(s.x + s.w, box.right) - Math.max(s.x, box.left), Math.min(s.y + s.h, box.bottom) - Math.max(s.y, box.top)];
      s.over = Math.max(0, over[0]) * Math.max(0, over[1]);
    }
    if (middle && mark.round && Math.hypot(tall.w, tall.h) / 2 < middle.r * 0.94) {
      spots.push({ ...tall, x: middle.p[0] - tall.w / 2, y: middle.p[1] - tall.h / 2, over: 1, inside: true });
    }
    return spots.reduce((a, b) => b.over < a.over ? b : a);
  }
  function addReport(add, at, spot) {
    const u = reportSize(), { x, y, wide } = spot;
    if (spot.over > u * u) rubOut(spot, u);
    const wiped = (c, k, x0, w, paint) => {               // letters appear from left to right
      if (k <= 0) return;
      c.save(); c.beginPath(); c.rect(x0 - u, y - u * 2, u + w * k + (k >= 1 ? u : 0), spot.h + u * 4); c.clip(); paint(); c.restore();
    };
    const rows = [['Round', mark.round, ROUND], ['Closed', mark.closed, CLOSED], ['Size', mark.size, SIZE]], lead = wide ? 1.22 : 1.38;
    for (const [i, [name, got, of]] of rows.entries()) {
      const base = y + u * (1 + lead * i);
      add(at + i * 0.24, 0.24, (c, k) => wiped(c, k, x, u * 8, () => {
        chalkText(c, name, x, base, u, 'white');
        chalkText(c, String(got), x + u * 5.9, base, u * 1.1, 'white', { align: 'right' });
        chalkText(c, `/ ${of}`, x + u * 6.2, base, u * 0.8, 'white', { alpha: 0.6 });
      }), sfx.write);
    }
    const ruleY = y + u * (1.6 + lead * 2), sumY = ruleY + u * (wide ? 2.05 : 2.5), big = u * (wide ? 2.1 : 2.7);
    add(at + 0.76, 0.16, (c, k) => { if (k > 0) chalkLine(c, () => { c.moveTo(x, ruleY); c.lineTo(x + u * 8 * k, ruleY - u * 0.12 * k); }, line * 0.4, 'white'); }, sfx.rule);
    add(at + 0.95, 0.24, (c, k) => wiped(c, k, x, u * 7, () => chalkText(c, String(mark.total), x + u * 5.95, sumY, big, 'white', { align: 'right' })), sfx.write);

    const gx = wide ? x + u * 13.3 : x + u * 8.45, gy = wide ? y + u * 1.55 : sumY - big * 0.34, gs = u * (wide ? 2 : 1.95), grade = gradeOf(mark.total);
    add(at + 1.25, 0.42, (c, k) => {
      if (k <= 0) return;
      c.save(); c.translate(gx, gy); c.rotate(-0.1);
      chalkText(c, grade, 0, gs * 0.34, gs, 'red', { align: 'center', alpha: clamp(k * 3, 0, 1) });
      loop(c, 0, 0, u * 1.75, u * 1.4, clamp((k - 0.35) / 0.65, 0, 1), line * 0.4);
      c.restore();
    }, () => { sfx.grade(); hud(); if (mark.record) sfx.bell(); });
    const noteX = wide ? x + u * 9.4 : x, noteY = wide ? y + u * 4.35 : sumY + u * 1.75;
    add(at + 1.6, 0.36, (c, k) => wiped(c, k, noteX, u * 11, () => chalkText(c, noteFor(mark), noteX, noteY, u * 0.98, 'white')), sfx.write);
    add(at + 1.95, 0.3, (c, k) => {
      const lineY = noteY + u * 1.35;
      if (mark.record) chalkText(c, 'New best!', noteX, lineY, u * 0.86, 'yellow', { alpha: k });
      else chalkText(c, 'Draw another', noteX, lineY, u * 0.78, 'white', { alpha: k * 0.6 });
    });
  }
  // No room anywhere: rub a patch clean to write on.
  function rubOut({ x, y, w, h }, u) {
    const { c } = mine;
    c.save();
    c.globalCompositeOperation = 'destination-out'; c.lineCap = 'round'; c.lineWidth = u * 2.4;
    for (let row = 0; row * u < h; row++) {
      c.strokeStyle = 'rgba(0,0,0,.6)';
      c.beginPath(); c.moveTo(x, y + u * (0.6 + row)); c.lineTo(x + w, y + u * (0.3 + row)); c.stroke();
    }
    c.restore();
  }
  function bake() {
    if (!sheet || sheet.baked) return;
    clear(theirs);
    for (const p of sheet.pieces) p.paint(theirs.c, 1);
    sheet.baked = true;
    hud();
  }

  // ---------- the compass ----------
  // Two wooden legs standing on the board and meeting at a hinge in front of it. z is the height off the board: it lifts
  // a point up the screen, and throws its shadow further down and to the right.
  const solid = ([x, y, z]) => [x + z * 0.1, y - z * 0.6], shade = ([x, y, z]) => [x + z * 0.4, y + z * 0.36];
  function paintCompass(foot, tip, high) {
    const leg = Math.max(S * 0.4, apart(foot, tip) * 0.62), half = apart(foot, tip) / 2;
    const top = [(foot[0] + tip[0]) / 2, (foot[1] + tip[1]) / 2, high + Math.sqrt(leg * leg - half * half)];
    const F = [...foot, high], T = [...tip, high], knob = [top[0], top[1], top[2] + S * 0.085];
    const along = (a, b, k) => a.map((v, i) => lerp(v, b[i], k)), w = clamp(S * 0.034, 12, 34);

    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [spread, a] of [[1.7, 0.1], [1.2, 0.13], [0.8, 0.16]]) {
      ctx.strokeStyle = `rgba(0,0,0,${a})`; ctx.lineWidth = w * spread;
      ctx.beginPath(); ctx.moveTo(...shade(F)); ctx.lineTo(...shade(top)); ctx.lineTo(...shade(T)); ctx.moveTo(...shade(top)); ctx.lineTo(...shade(knob)); ctx.stroke();
    }
    const bar = (a, b, wa, wb, [dark, middle, light], cap = 'butt') => {
      const p = solid(a), q = solid(b), dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, n = [-dy / l, dx / l];
      const lit = clamp(-(n[0] * 0.55 + n[1] * 0.83), -1, 1), tint = v => rgb(v < 0 ? mix(middle, dark, -v) : mix(middle, light, v));
      const wide = Math.max(wa, wb) / 2, g = ctx.createLinearGradient(p[0] - n[0] * wide, p[1] - n[1] * wide, p[0] + n[0] * wide, p[1] + n[1] * wide);
      g.addColorStop(0, tint(-lit * 0.9 - 0.1)); g.addColorStop(0.5 + lit * 0.22, tint(0.45)); g.addColorStop(1, tint(lit * 0.9 - 0.1));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(p[0] - n[0] * wa / 2, p[1] - n[1] * wa / 2); ctx.lineTo(q[0] - n[0] * wb / 2, q[1] - n[1] * wb / 2);
      ctx.lineTo(q[0] + n[0] * wb / 2, q[1] + n[1] * wb / 2); ctx.lineTo(p[0] + n[0] * wa / 2, p[1] + n[1] * wa / 2);
      ctx.closePath(); ctx.fill();
      if (cap === 'round') { ctx.beginPath(); ctx.arc(...q, wb / 2, 0, TAU); ctx.fill(); }
    };
    const RUBBER = [[14, 14, 15], [48, 50, 52], [120, 124, 126]], STICK = [[176, 128, 30], COLORS.yellow, [255, 246, 208]];
    // the leg that holds still
    bar(top, along(top, F, 0.86), w, w * 0.62, WOOD);
    bar(along(top, F, 0.84), along(top, F, 0.92), w * 0.72, w * 0.5, STEEL);
    bar(along(top, F, 0.91), F, w * 0.4, w * 0.95, RUBBER, 'round');
    // the stay that locks the legs apart
    bar(along(top, F, 0.42), along(top, T, 0.42), w * 0.26, w * 0.26, BRASS);
    // the leg with the chalk
    bar(along(top, T, 0.9), T, w * 0.5, w * 0.42, STICK, 'round');
    bar(top, along(top, T, 0.84), w, w * 0.62, WOOD);
    bar(along(top, T, 0.81), along(top, T, 0.93), w * 0.82, w * 0.74, STEEL);
    const screw = solid(along(top, T, 0.42));
    ctx.fillStyle = rgb(BRASS[1]); ctx.beginPath(); ctx.arc(...screw, w * 0.3, 0, TAU); ctx.fill();
    // the hinge and its handle
    bar(top, knob, w * 0.62, w * 0.86, WOOD, 'round');
    const [hx, hy] = solid(top), g = ctx.createRadialGradient(hx - w * 0.25, hy - w * 0.3, 0, hx, hy, w * 0.8);
    g.addColorStop(0, rgb(BRASS[2])); g.addColorStop(0.45, rgb(BRASS[1])); g.addColorStop(1, rgb(BRASS[0]));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hx, hy, w * 0.74, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(60,38,10,.7)'; ctx.lineWidth = w * 0.11;
    ctx.beginPath(); ctx.moveTo(hx - w * 0.36, hy + w * 0.2); ctx.lineTo(hx + w * 0.36, hy - w * 0.2); ctx.stroke();
  }
  function moveCompass(t) {
    const { flyIn, plant, open, start, finish, gone } = COMPASS, [x, y] = toPx([mark.circle.x, mark.circle.y]), r = mark.circle.r * S;
    const from = startAngle(), closed = Math.min(r, S * 0.1), away = [W + S * 0.35, boardH * 0.55 + S * 0.2];
    let foot = [x, y], high = 0, reach = r, angle = from;
    if (t < plant) {
      const k = 1 - (1 - clamp((t - flyIn) / (plant - flyIn), 0, 1)) ** 2.4;
      foot = [lerp(away[0], x, k), lerp(away[1], y, k)]; high = S * 0.3 * (1 - k); reach = closed;
    } else if (t < start) {
      reach = lerp(closed, r, ease(clamp((t - open) / (start - open), 0, 1)));
    } else if (t < finish) {
      angle = from + mark.way * TAU * ease((t - start) / (finish - start));
    } else {
      const k = clamp((t - finish - 0.06) / (gone - finish - 0.06), 0, 1) ** 2;
      foot = [lerp(x, away[0], k), lerp(y, away[1], k)]; high = S * 0.3 * Math.sqrt(k); reach = lerp(r, closed, Math.min(1, k * 2));
      if (k >= 1) return;
    }
    if (t < flyIn) return;
    paintCompass(foot, [foot[0] + reach * Math.cos(angle), foot[1] + reach * Math.sin(angle)], high);
  }

  // ---------- the eraser ----------
  function startWipe() {
    if (state === 'wiping' || state === 'drawing' || state === 'ready') return;
    const px = stroke.map(toPx), circle = compassFits(mark) ? { p: toPx([mark.circle.x, mark.circle.y]), r: mark.circle.r * S } : null, spot = placeReport(reportSize());
    const xs = [...px.map(p => p[0]), spot.x, spot.x + spot.w], ys = [...px.map(p => p[1]), spot.y, spot.y + spot.h];
    if (circle) { xs.push(circle.p[0] - circle.r, circle.p[0] + circle.r); ys.push(circle.p[1] - circle.r, circle.p[1] + circle.r); }
    const box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    bake(); retire();
    fade = 0;
    if (reduce) { fade = 1; enter('ready'); return; }
    // back and forth across everything that was drawn, a little lower each time
    const tall = S * 0.27, passes = Math.max(2, Math.ceil((box[3] - box[2]) / (tall * 0.74))), path = [[W / 2, boardH + 10]];
    for (let i = 0; i < passes; i++) {
      const y = lerp(box[2] + tall * 0.3, box[3] - tall * 0.3, passes > 1 ? i / (passes - 1) : 0.5), ends = [box[0], box[1]];
      if (i % 2) ends.reverse();
      path.push([ends[0], y + tall * 0.1], [ends[1], y - tall * 0.1]);
    }
    path.push([W / 2, boardH + 10]);
    sweep = { path: spaceEvenly(path, 240), done: 0, tall, passes, heard: -1, time: 0.42 + passes * 0.15 };
    enter('wiping');
  }
  function moveEraser() {
    const { path, tall, passes } = sweep, k = clamp(since / sweep.time, 0, 1), to = Math.round(ease(k) * (path.length - 1));
    const { c } = old;
    c.save();
    c.globalCompositeOperation = 'destination-out'; c.lineCap = c.lineJoin = 'round'; c.lineWidth = tall;
    c.beginPath(); c.moveTo(...path[sweep.done]);
    for (let i = sweep.done; i <= to; i++) c.lineTo(...path[i]);
    c.stroke(); c.restore();
    const pass = Math.floor(ease(k) * (passes + 1));
    if (pass !== sweep.heard) { sweep.heard = pass; sfx.wipe(); }
    if (Math.random() < 0.6) shed(path[to][0], path[to][1] + tall * 0.4, 2);
    sweep.done = to;
    if (k >= 1) { sweep = null; clear(old); enter('ready'); }
  }
  function paintEraser() {
    const [x, y] = sweep.path[sweep.done], h = sweep.tall * 0.86, w = h * 0.5, before = sweep.path[Math.max(0, sweep.done - 3)];
    ctx.save();
    ctx.translate(x, y); ctx.rotate(clamp((x - before[0]) / S, -0.2, 0.2) * 0.9 + 0.1);
    ctx.fillStyle = 'rgba(0,0,0,.34)'; ctx.beginPath(); ctx.roundRect(-w / 2 + 8, -h / 2 + 11, w, h, 10); ctx.fill();
    ctx.fillStyle = '#4b5155'; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2 + 4, w, h, 8); ctx.fill();
    const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    g.addColorStop(0, '#f0c486'); g.addColorStop(0.35, '#c98f50'); g.addColorStop(1, '#8a582c');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h - 4, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(80,44,16,.35)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const o of [-0.26, -0.05, 0.2]) { ctx.moveTo(w * o, -h / 2 + 5); ctx.quadraticCurveTo(w * (o + 0.09), 0, w * o, h / 2 - 9); }
    ctx.stroke();
    ctx.restore();
  }

  // ---------- drawing a frame ----------
  function paintStick({ x, y, down }) {
    const length = S * 0.105 + 16, wide = line * 1.5, a = 0.86, off = down ? 0 : 5;
    const end = [x + Math.cos(a) * length, y + Math.sin(a) * length];
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = wide;
    ctx.beginPath(); ctx.moveTo(x + 3 + off, y + 4 + off); ctx.lineTo(end[0] + 11 + off, end[1] + 6 + off); ctx.stroke();
    ctx.save();
    ctx.translate(x - off * 0.3, y - off * 0.5); ctx.rotate(a);
    const g = ctx.createLinearGradient(0, -wide / 2, 0, wide / 2);
    g.addColorStop(0, '#c9c6ba'); g.addColorStop(0.35, '#ffffff'); g.addColorStop(0.7, '#e9e6da'); g.addColorStop(1, '#a9a598');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, wide * 0.1); ctx.lineTo(wide * 0.45, -wide / 2); ctx.lineTo(length, -wide / 2);
    ctx.ellipse(length, 0, wide * 0.22, wide / 2, 0, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(wide * 0.2, wide / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d8d5c8'; ctx.beginPath(); ctx.ellipse(length, 0, wide * 0.2, wide / 2, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  function paintPrompt() {
    const u = clamp(Math.min(S * 0.115, W * 0.115), 30, 92), y = boardH / 2;
    chalkText(ctx, 'Draw a circle.', W / 2, y, u, 'white', { align: 'center', alpha: prompt });
    chalkText(ctx, 'One go, no lifting.', W / 2, y + u * 0.92, u * 0.44, 'white', { align: 'center', alpha: prompt * 0.75 });
    chalkText(ctx, 'Big, round and closed gets full marks.', W / 2, y + u * 1.52, u * 0.44, 'white', { align: 'center', alpha: prompt * 0.75 });
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    put(board); put(ghost);
    if (state === 'wiping') put(old); else put(old, fade);
    if (prompt > 0) paintPrompt();
    put(mine);
    if (sheet) {
      if (sheet.baked) put(theirs);
      else for (const p of sheet.pieces) p.paint(ctx, clamp((since - p.at) / p.length, 0, 1));
    }
    if (!reduce) {
      for (const m of motes) {
        const [x, y] = toPx([m.x + m.z * 0.02 * Math.sin(time * 0.3 + m.a), m.y]);
        ctx.fillStyle = `rgba(255,236,196,${(0.1 + 0.16 * (0.5 + 0.5 * Math.sin(time * 0.7 + m.a * 3))) * m.z})`;
        ctx.beginPath(); ctx.arc(x, y, m.z * 1.5, 0, TAU); ctx.fill();
      }
    }
    for (const d of dust) {
      ctx.fillStyle = rgb(CHALK[d.color].rgb, 0.55 * (1 - d.t / d.life));
      ctx.fillRect(d.x, d.y, d.r, d.r);
    }
    if (state !== 'wiping') paintEraserInTray();
    if (stick && !sweep) paintStick(stick);
    if (state === 'marking' && sheet.withCompass && !reduce) moveCompass(since);
    if (sweep) paintEraser();
  }
  function update(dt) {
    since += dt;
    prompt = clamp(prompt + dt * (state === 'ready' ? 3 : -5), 0, 1);
    fade = Math.max(0, fade - dt * 3.5);
    pace *= Math.exp(-dt * 14);
    let speed = state === 'drawing' ? pace : 0, volume = 1;
    if (state === 'marking') {
      const { start, finish, plant } = COMPASS;
      if (sheet.withCompass && !reduce) {
        if (since >= plant && !sheet.planted) { sheet.planted = true; sfx.plant(); }
        if (since > start && since < finish) { const k = (since - start) / (finish - start); speed = 9 * k * (1 - k); volume = 0.6; }
      }
      for (const p of sheet.pieces) if (!p.heard && since >= p.at) { p.heard = true; p.sound?.(); }
      if (since >= sheet.end) { bake(); enter('done'); }
    }
    scrapeAt(speed, volume);
    if (sweep) moveEraser();
    for (const m of motes) { m.y -= m.v * dt; if (m.y < -0.52) { m.y = 0.52; m.x = rnd(-0.62, 0.62); } }
    for (const d of dust) { d.t += dt; d.vy += 130 * dt; d.x += d.vx * dt; d.y = Math.min(boardH + 4, d.y + d.vy * dt); }
    dust = dust.filter(d => d.t < d.life);
  }
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now; time += dt;
    update(dt); draw();
    requestAnimationFrame(frame);
  }
  function hud() {
    $('best').textContent = best;
    $('snd').textContent = soundOn ? 'Sound on' : 'Sound off';
    $('snd').setAttribute('aria-pressed', String(soundOn));
  }

  // ---------- layout ----------
  function resize() {
    const r = stage.getBoundingClientRect(), wide = Math.max(1, Math.round(r.width)), high = Math.max(1, Math.round(r.height)), sharp = Math.min(devicePixelRatio || 1, 2);
    if (wide === W && high === H && sharp === dpr) return;
    W = wide; H = high; dpr = sharp;
    trayH = H < 460 ? 46 : 60;
    boardH = H - trayH;
    S = Math.min(W, boardH);
    line = clamp(S * 0.0125, 5, 13);
    stage.style.setProperty('--tray', `${trayH}px`);
    for (const { c } of [{ c: ctx }, board, ghost, old, mine, theirs]) {
      c.canvas.width = Math.round(W * dpr); c.canvas.height = Math.round(H * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    setGrain();
    paintBoard();
    if (sweep) { sweep = null; enter('ready'); }
    redrawLine();
    remakeSheet();
  }
  // Same marks, new places. Anything already heard stays quiet.
  function remakeSheet() {
    if (!sheet) return;
    const { planted, pieces } = sheet, wasBaked = sheet.baked;
    redrawLine();
    sheet = makeSheet();
    sheet.planted = planted;
    for (const [i, p] of sheet.pieces.entries()) p.heard = pieces[i]?.heard ?? false;
    if (wasBaked) bake();
  }

  async function loadFont() {                     // canvas text doesn't wait for a web font by itself
    try { await document.fonts.load(`40px ${FONT}`); } catch { return; }
    remakeSheet();
  }

  // ---------- input ----------
  const local = e => { const r = view.getBoundingClientRect(); return [clamp(e.clientX - r.left, 0, W), clamp(e.clientY - r.top, 0, boardH - line * 0.6)]; };
  const onBoard = e => e.clientY - view.getBoundingClientRect().top < boardH;
  view.addEventListener('pointerdown', e => {
    if (pointer !== null || e.button !== 0 || !onBoard(e)) return;
    e.preventDefault();
    pointer = e.pointerId;
    try { view.setPointerCapture(pointer); } catch { /* the pointer is already gone */ }
    const p = local(e);
    stick = { x: p[0], y: p[1], down: true };
    begin(p);
  });
  view.addEventListener('pointermove', e => {
    if (e.pointerId === pointer) {
      const steps = e.getCoalescedEvents?.() ?? [];
      for (const step of steps.length ? steps : [e]) extend(local(step));
    } else if (pointer !== null || e.pointerType !== 'mouse') return;
    const p = local(e), here = pointer !== null || onBoard(e);
    stick = here ? { x: p[0], y: p[1], down: pointer !== null } : null;
    view.classList.toggle('chalk', here);
  });
  const release = e => {
    if (e.pointerId !== pointer) return;
    lift();
    if (stick) stick.down = false;
    if (e.pointerType !== 'mouse') stick = null;
  };
  view.addEventListener('pointerup', release);
  view.addEventListener('pointercancel', release);
  view.addEventListener('pointerleave', () => { if (pointer === null) stick = null; });
  view.addEventListener('contextmenu', e => e.preventDefault());
  $('wipe').addEventListener('click', startWipe);
  $('snd').addEventListener('click', () => { soundOn = !soundOn; save(SOUND_KEY, soundOn ? '1' : '0'); if (soundOn) sfx.tap(); hud(); });
  new ResizeObserver(resize).observe(stage);

  // ---------- boot ----------
  resize();
  hud();
  loadFont();
  last = performance.now();
  requestAnimationFrame(frame);
})();
