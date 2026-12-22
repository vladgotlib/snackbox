(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---------- rules and physics ----------
  // Table coordinates: x runs across, z runs up the table from the open front edge. The table is 7 wide
  // and 8 long, or longer on tall screens. Everything here is in table units and seconds.
  const HALF_W = 3.5, LEN_MIN = 8, LEN_MAX = 13.4;
  const PUCK_R = 0.27, PAD_R = 0.44, STAR_R = 0.41;
  const STEP = 1 / 240;                          // fixed physics step, so every screen plays at the same speed
  const PAD_FOLLOW = 70;                         // how tightly the paddle tracks the pointer, per second
  const PAD_SPEED = 30;                          // top paddle speed: low enough that a flick can never jump past the puck
  const PAD_BOUNCE = 0.7, RAIL_BOUNCE = 0.86;    // speed kept after a bounce
  const MIN_KICK = 4.6;                          // a paddle always sends the puck off at least this fast
  const SWING = 9;                               // the harder the swing, the less each bit more adds
  const CRUISE = 12, DRAG = 18;                  // a puck knocked faster than CRUISE is quickly slowed back to it
  const PULL = 1.35;                             // downhill pull per degree of tilt
  const TILT_START = 3, TILT_STEP = 0.5, TILT_MAX = 9;
  const PUCKS = 3, STAR_POINTS = 50, RAIL_MULT = [1, 2, 3], FAST = 9.5, FAST_MULT = 1.5;
  const SERVE_AT = 0.62, SERVE_WAIT = 0.9;

  // Six stars each: [x, share of the way up the table]. Placed to stay clear of the printed lines.
  const LAYOUTS = [
    [[-2.25, 0.84], [2.15, 0.86], [-0.95, 0.71], [1.02, 0.7], [-2.3, 0.44], [2.45, 0.22]],
    [[-2.4, 0.62], [-1.6, 0.72], [0, 0.728], [1.6, 0.72], [2.4, 0.62], [0, 0.51]],
    [[-2.4, 0.9], [-2.4, 0.74], [-2.4, 0.6], [2.4, 0.9], [2.4, 0.74], [2.4, 0.6]],
    [[-2.4, 0.24], [-1.7, 0.38], [0, 0.51], [1.7, 0.62], [2.3, 0.76], [-2.3, 0.88]],
    [[-2.8, 0.93], [2.8, 0.93], [-1.7, 0.8], [1.7, 0.8], [-1, 0.31], [1, 0.31]],
    [[-2.1, 0.6], [2.1, 0.6], [-2.1, 0.41], [2.1, 0.41], [0, 0.27], [0, 0.51]],
    [[-2.45, 0.7], [-1.3, 0.78], [1.3, 0.78], [2.45, 0.7], [-2.8, 0.92], [2.8, 0.92]],
    [[-2.6, 0.2], [2.6, 0.2], [-1.6, 0.33], [1.6, 0.33], [0, 0.728], [0, 0.51]]
  ];

  // A longer table plays at a brisker pace, so a trip up and down it takes about as long. Speeds above are for the shortest.
  const paceFor = len => (len / LEN_MIN) ** 0.7;
  const midline = len => len / 2 + 0.1;
  const padLimit = (len, x, z) => ({
    x: clamp(x, PAD_R - HALF_W, HALF_W - PAD_R),
    z: clamp(z, PAD_R, midline(len) - PAD_R)
  });
  const layStars = (round, wait) => LAYOUTS[round % LAYOUTS.length].map(([x, up], i) => ({ x, up, on: false, wait: wait + i * 0.07 }));

  function newGame(len) {
    const g = {
      len, pace: paceFor(len), tilt: TILT_START, round: 0, pucks: PUCKS, over: false,
      score: 0, stars: 0, bestShot: 0, last: null,
      rails: 0, sinceHit: 1, targets: layStars(0, 0),
      pad: { x: 0, z: len * 0.2, vx: 0, vz: 0 }, aim: { x: 0, z: len * 0.2 },
      puck: {}
    };
    serve(g);
    return g;
  }
  function serve(g) {
    g.puck = { x: 0, y: 0, z: g.len * SERVE_AT, vx: rnd(-0.8, 0.8), vy: 0, vz: 0, state: 'wait', t: SERVE_WAIT };
    g.rails = 0;
  }
  function shotValue(rails, speed) {
    const rail = RAIL_MULT[Math.min(rails, RAIL_MULT.length - 1)], fast = speed >= FAST ? FAST_MULT : 1;
    return { rail, fast, points: Math.round(STAR_POINTS * rail * fast) };
  }

  function hitRails(g, events) {
    const p = g.puck, side = HALF_W - PUCK_R, back = g.len - PUCK_R;
    const bounce = (axis, at, sign) => {
      const v = p[`v${axis}`] * sign;
      p[axis] = at;
      if (v <= 0) return;
      p[`v${axis}`] = -v * RAIL_BOUNCE * sign;
      if (v < 0.4) return;                       // leaning on a rail is not a bank shot
      g.rails++;
      events.push({ type: 'rail', x: p.x, z: p.z, axis, sign, speed: v / g.pace });
    };
    if (p.x > side) bounce('x', side, 1);
    else if (p.x < -side) bounce('x', -side, -1);
    if (p.z > back) bounce('z', back, 1);
  }

  function hitPaddle(g, events) {
    const p = g.puck, m = g.pad, gap = PUCK_R + PAD_R;
    const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz);
    if (d >= gap) return;
    const nx = d > 1e-4 ? dx / d : 0, nz = d > 1e-4 ? dz / d : 1;
    p.x = m.x + nx * gap;
    p.z = m.z + nz * gap;

    const inward = p.vx * nx + p.vz * nz, push = m.vx * nx + m.vz * nz;
    if (inward < push) {
      const swing = push * SWING * g.pace / (SWING * g.pace + Math.abs(push));
      // never slower than the paddle behind it, or the paddle would run the puck over
      const out = Math.max(MIN_KICK * g.pace, push * 1.03, inward, swing + PAD_BOUNCE * (swing - inward));
      const wall = Math.sign(p.x), away = -p.vx * wall;
      p.vx += (out - inward) * nx; p.vz += (out - inward) * nz;
      // A mouse moves in jumps, so the paddle often catches the puck again within one swing. By a wall, that push
      // goes along the rail. It must not cancel the bounce the puck just got off it.
      const beside = Math.abs(m.x) + gap > HALF_W - PUCK_R && Math.abs(nz) > 0.2;
      if (g.sinceHit <= 0.08 && beside && away > 0 && -p.vx * wall < away) {
        p.vx = -away * wall;
        p.vz = clamp((out - p.vx * nx) / nz, -PAD_SPEED * 1.3, PAD_SPEED * 1.3);
      }
      g.rails = 0;
      if (g.sinceHit > 0.08) events.push({ type: 'hit', x: p.x - nx * PUCK_R, z: p.z - nz * PUCK_R, speed: Math.min(out / g.pace, CRUISE) });
      g.sinceHit = 0;
    }

    // Squeezed between paddle and rail: the puck slips out along the rail, and the rail throws it back off the wall.
    const side = HALF_W - PUCK_R;
    if (Math.abs(p.x) > side) {
      const wall = Math.sign(p.x), way = nz >= 0 ? 1 : -1, top = CRUISE * g.pace;
      p.x = wall * side;
      const ax = (p.x - m.x) * wall / gap, az = Math.sqrt(Math.max(0.04, 1 - ax * ax));   // paddle to puck: into the wall, along it
      p.z = m.z + way * az * gap;
      const kick = p.vx * wall > 0 ? p.vx * wall * RAIL_BOUNCE : -p.vx * wall;            // speed back off the wall
      // It must outrun the paddle in this one hit, since a second touch would shove it back into the wall. That can
      // leave it over top speed, so lean its path outward enough that the kick is still there once it has slowed.
      const chase = Math.max(0, m.vx * wall * ax + m.vz * way * az) * 1.03;
      const aim = Math.min(kick, top * 0.6), lean = Math.min(aim / Math.sqrt(top * top - aim * aim), az / ax / 2);
      const along = Math.max(p.vz * way, MIN_KICK * g.pace, Math.min(PAD_SPEED * 1.3, Math.max((chase + kick * ax) / az, chase / (az - lean * ax))));
      p.vz = way * along;
      p.vx = -wall * (Math.hypot(kick, along) > top ? Math.max(kick, lean * along) : kick);
    }
  }

  function hitStars(g, events) {
    const p = g.puck;
    g.targets.forEach((s, i) => {
      const z = s.up * g.len;
      if (!s.on || Math.hypot(p.x - s.x, p.z - z) > PUCK_R + STAR_R * 0.8) return;
      s.on = false; s.hit = true;
      const shot = shotValue(g.rails, Math.hypot(p.vx, p.vz) / g.pace);
      g.score += shot.points; g.stars++; g.last = shot; g.bestShot = Math.max(g.bestShot, shot.points);
      events.push({ type: 'star', i, x: s.x, z, ...shot });
    });
    if (!g.targets.every(s => s.hit)) return;
    g.round++;
    g.targets = layStars(g.round, 0.8);
    events.push({ type: 'clear', tilt: tiltFor(g.round) });
  }
  const tiltFor = round => Math.min(TILT_MAX, TILT_START + round * TILT_STEP);

  // Advance the game by one step and return what happened in it.
  function step(g, dt = STEP) {
    const events = [], p = g.puck, m = g.pad;
    const to = padLimit(g.len, g.aim.x, g.aim.z), dx = to.x - m.x, dz = to.z - m.z;
    const follow = Math.min((1 - Math.exp(-dt * PAD_FOLLOW)) / dt, PAD_SPEED / (Math.hypot(dx, dz) || 1));
    m.vx = dx * follow; m.vz = dz * follow;
    m.x += m.vx * dt; m.z += m.vz * dt;

    g.tilt += clamp(tiltFor(g.round) - g.tilt, -0.6 * dt, 0.6 * dt);
    for (const s of g.targets) if (!s.on && !s.hit && (s.wait -= dt) <= 0) s.on = true;

    if (p.state === 'wait') {
      p.t -= dt;
      if (p.t <= 0) p.state = 'live';
    } else if (p.state === 'live') {
      p.vz -= PULL * g.tilt * g.pace * dt;
      const v = Math.hypot(p.vx, p.vz), top = CRUISE * g.pace;
      if (v > top) { const slow = (top + (v - top) * Math.exp(-dt * DRAG)) / v; p.vx *= slow; p.vz *= slow; }
      g.sinceHit += dt;
      p.x += p.vx * dt; p.z += p.vz * dt;
      hitRails(g, events);
      hitPaddle(g, events);
      hitStars(g, events);
      if (p.z < 0) {                             // the middle of the puck is past the edge: it tips off
        p.state = 'falling'; p.t = 1; g.pucks--;
        events.push({ type: 'lost', x: p.x });
      }
    } else if (p.state === 'falling') {
      p.vy -= 16 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += clamp(p.vz, -1.8, -1.2) * dt;      // slow enough to watch it go
      p.t -= dt;
      if (p.t <= 0) {
        if (g.pucks > 0) { serve(g); events.push({ type: 'serve' }); }
        else { p.state = 'gone'; g.over = true; events.push({ type: 'over' }); }
      }
    }
    return events;
  }

  // Fit the running game to a table of another length (the window was resized).
  function stretch(g, len) {
    const k = len / g.len;
    g.len = len; g.pace = paceFor(len);
    if (g.puck.z > 0) g.puck.z *= k;
    Object.assign(g.pad, padLimit(len, g.pad.x, g.pad.z * k));
    g.aim = { x: g.pad.x, z: g.pad.z };
  }

  // ---------- screen ----------
  const $ = id => document.getElementById(id);
  // Three stacked canvases: the table with its stars (repainted only when they change), effects, then the 3D puck and paddle.
  const stage = $('stage'), scene = $('scene'), cv = $('view'), under = cv.getContext('2d');
  const fxc = $('fx'), ctx = fxc.getContext('2d'), gc = $('pieces'), gl = gc.getContext('webgl2', { antialias: false });
  const css = getComputedStyle(document.documentElement);
  const tok = n => css.getPropertyValue(n).trim();
  const INK = tok('--ink');
  const F_NUM = tok('--f-num'), F_TEXT = tok('--f-text');
  const BLUE = '#1f49cf', RED = '#e8432c', LAMINATE = '#f3f1e8';   // print colors, before the sunlight falls on them
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const load = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const BEST_KEY = 'bouncer-best', SOUND_KEY = 'bouncer-sound';

  // ---------- camera ----------
  // One pinhole camera above the player's end. Longer tables are seen from higher up.
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = v => { const m = Math.hypot(...v); return v.map(c => c / m); };

  let W = 1, H = 1, dpr = 1, cam = null;
  function aimCamera(len) {
    const k = (len - LEN_MIN) / (LEN_MAX - LEN_MIN);
    const eye = [0, lerp(15.5, 27, k), lerp(-6.4, -1.2, k)], to = [0, 0, lerp(3.5, len / 2 + 0.1, k)];
    const f = unit(sub(to, eye)), r = unit(cross([0, 1, 0], f));
    return { len, eye, to, f, r, up: cross(f, r), scale: 1, ox: 0, oy: 0 };
  }
  // table point to screen: [x, y, pixels per unit there]
  function proj(x, y, z, c = cam) {
    const d = sub([x, y, z], c.eye), s = c.scale / dot(d, c.f);
    return [c.ox + dot(d, c.r) * s, c.oy - dot(d, c.up) * s, s];
  }
  // screen point to the table surface
  function unproj(px, py) {
    const u = (px - cam.ox) / cam.scale, v = (cam.oy - py) / cam.scale;
    const d = cam.f.map((c, i) => c + cam.r[i] * u + cam.up[i] * v), t = -cam.eye[1] / Math.min(d[1], -1e-3);
    return { x: d[0] * t, z: cam.eye[2] + d[2] * t };
  }
  // The longest table that still fills the free space, as large as it goes.
  function fitCamera(box) {
    const w = box.r - box.l, h = box.b - box.t, fits = [];
    for (let len = LEN_MIN; len <= LEN_MAX + 1e-6; len += 0.2) {
      const c = aimCamera(len), end = len + 0.5;
      const pts = [[-4, 0.36, -0.1], [4, 0.36, -0.1], [-4, 0.36, end], [4, 0.36, end], [-3.9, -1.7, 0], [3.9, -1.7, 0]].map(p => proj(...p, c));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      c.scale = Math.min(w / (x1 - x0), h / (y1 - y0));
      c.ox = (box.l + box.r) / 2 - (x0 + x1) / 2 * c.scale;
      c.oy = (box.t + box.b) / 2 - (y0 + y1) / 2 * c.scale;
      fits.push(c);
    }
    const most = Math.max(...fits.map(c => c.scale));
    return fits.findLast(c => c.scale >= most * 0.985);
  }

  // ---------- the scene in 3D ----------
  // Two small shaders. TABLE paints the empty table and floor, once per window size. PIECE paints the puck
  // or the paddle with its shadow every frame, in a tile just big enough to hold it.
  const COMMON = `#version 300 es
    precision highp float;
    out vec4 O;
    uniform vec2 Mid;
    uniform float Scale, Len;
    uniform vec3 Eye, Fwd, Right, Up;
    const vec3 SUN = vec3(-.4808, .8143, .3257);
    vec3 ray(vec2 sub) { vec2 p = gl_FragCoord.xy + sub - Mid; return normalize(Fwd + (p.x * Right + p.y * Up) / Scale); }
    float rbox(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
    float disc(vec3 p, float r, float h, float k) { vec2 d = vec2(length(p.xz) - r + k, abs(p.y) - h + k); return min(max(d.x, d.y), 0.) + length(max(d, 0.)) - k; }
    float smin(float a, float b, float k) { float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }
    float window(vec3 p) {   // sunlight through a paned window: 1 in the light, 0 behind a bar
      vec2 w = mat2(.94, .34, -.34, .94) * ((p + SUN * ((7. - p.y) / SUN.y)).xz - vec2(-4.6, 6.6 + (Len - 8.) * .5));
      vec2 g = abs(fract(w / vec2(2.7, 3.5)) - .5);
      vec2 edge = step(abs(w), vec2(Len > 10. ? 8.1 : 5.4, 7.));      // whole panes only
      return smoothstep(.445, .41, g.x) * smoothstep(.455, .425, g.y) * edge.x * edge.y;
    }
    vec3 room(vec3 d) { return mix(vec3(.62, .42, .14), vec3(.92, .93, .95), smoothstep(-.2, 1., d.y)) + 1.5 * smoothstep(.80, .84, dot(d, normalize(vec3(-.55, .75, .5)))); }
    vec3 tone(vec3 c) { return pow(clamp(c / (1. + .1 * c), 0., 1.), vec3(1. / 2.2)); }
  `;
  const TABLE = `${COMMON}
    uniform sampler2D Print;
    vec2 near(vec2 a, vec2 b) { return a.x < b.x ? a : b; }
    vec2 map(vec3 p) {
      vec2 d = vec2(p.y + 3.1, 0.);
      d = near(d, vec2(rbox(p - vec3(0., -.5, Len * .5 + .02), vec3(3.62, .5, Len * .5 + .12), .06), 1.));
      vec3 q = p - vec3(0., .02, Len * .5 + .2);
      float rail = max(rbox(q, vec3(3.98, .34, Len * .5 + .28), .16), -rbox(q + vec3(0., 0., 1.), vec3(3.5, 1., Len * .5 + .8), .12));
      d = near(d, vec2(max(rail, -(p.z + .02)), 2.));
      return near(d, vec2(rbox(p - vec3(0., -.95, Len * .5 + .2), vec3(3.86, .72, Len * .5 + .14), .14), 3.));
    }
    vec3 normal(vec3 p) {
      vec3 n = vec3(0.);
      for (int i = 0; i < 4; i++) { vec3 e = .5773 * (2. * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.); n += e * map(p + .0015 * e).x; }
      return normalize(n);
    }
    vec3 light(vec3 rd) {
      float t = 8., id = 0.;
      for (int i = 0; i < 100; i++) { vec2 h = map(Eye + rd * t); id = h.y; if (h.x < .002) break; t += h.x * .95; }
      vec3 p = Eye + rd * t, n = normal(p), base = vec3(.80, .385, .028);
      bool level = id < 1.5 && n.y > .9;
      if (level) n = vec3(0., 1., 0.);
      float gloss = .03, shine = 0.;
      if (id > .5 && id < 1.5) { base = level && p.z > 0. ? pow(textureLod(Print, vec2((p.x + 3.5) / 7., 1. - p.z / Len), 0.).rgb, vec3(2.2)) : vec3(.02, .05, .35); gloss = .045; shine = .1; }
      else if (id > 1.5 && id < 2.5) { base = abs(n.y) < .6 && abs(p.x) < 3.515 && p.z < Len + .03 && p.y > .03 ? vec3(.62, .63, .66) : vec3(.014, .055, .5); gloss = .05; shine = .9; }
      else if (id > 2.5) base = vec3(.36, .15, .055) * (.8 + .35 * sin(p.z * 22. + sin(p.x * 3. + p.y * 14.) * 2. + sin(p.z * 3.) * 4.));

      float sun = 1., s = .02;
      for (int i = 0; i < 60; i++) { float h = map(p + n * .006 + SUN * s).x; sun = min(sun, 14. * h / s); s += clamp(h * .85, .014, .5); if (sun < .003 || s > 9.) break; }
      sun = clamp(sun, 0., 1.);
      float shut = 0., w = 1.;
      for (int i = 1; i < 6; i++) { float h = .0225 * float(i * i); shut += (h - map(p + n * h).x) * w; w *= .62; }
      float open = clamp(1. - 1.5 * shut, 0., 1.), pane = window(p);

      vec3 c = vec3(1.22, 1.06, .82) * max(dot(n, SUN), 0.) * sun * mix(id < .5 ? .52 : .66, 1., pane);
      c += vec3(.50, .55, .66) * (.55 + .45 * n.y) * open + vec3(.34, .22, .08) * (.5 - .5 * n.y) * open;
      c *= base * (id < .5 ? 1.18 : 1.);
      c += vec3(1., .95, .85) * pow(max(dot(n, normalize(SUN - rd)), 0.), id > 1.5 ? 90. : 160.) * shine * sun * mix(.3, 1., pane);
      if (id > .5) c += room(reflect(rd, n)) * (gloss + (1. - gloss) * pow(1. - max(dot(n, -rd), 0.), 5.)) * (id < 1.5 ? .35 : .75) * mix(.6, 1., open);
      return tone(c);
    }
    void main() {
      vec3 c = vec3(0.);
      for (int i = 0; i < 4; i++) c += light(ray(vec2(float(i & 1), float(i >> 1)) * .5 - .25));
      O = vec4(c / 4., 1.);
    }`;
  const PIECE = `${COMMON}
    uniform vec3 Pos;
    uniform float Puck;
    float map(vec3 p) {
      if (Puck > .5) {
        vec3 k = p - vec3(0., .075, 0.);
        return max(disc(k, .27, .05, .025), -(abs(length(k.xz) - .165) - .012 + max(0., .045 - k.y) * 2.));
      }
      float r = length(p.xz);
      float base = max(disc(p - vec3(0., .1, 0.), .44, .085, .05), -(length(vec2(r - .27, (p.y - .24) * 1.1)) - .115));
      float knob = length((p - vec3(0., .43, 0.)) * vec3(1., 1.15, 1.)) - .175;
      return smin(base, smin(disc(p - vec3(0., .25, 0.), .125, .2, .03), knob, .06), .07) * .8;
    }
    vec3 normal(vec3 p) {
      vec3 n = vec3(0.);
      for (int i = 0; i < 4; i++) { vec3 e = .5773 * (2. * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.); n += e * map(p + .0015 * e); }
      return normalize(n);
    }
    float sunAt(vec3 p) {
      float lit = 1., s = .02;
      for (int i = 0; i < 22; i++) { float h = map(p + SUN * s); lit = min(lit, 14. * h / s); s += clamp(h, .02, .3); if (lit < .01 || s > 1.4) break; }
      return clamp(lit, 0., 1.);
    }
    vec4 light(vec3 rd) {
      vec3 eye = Eye - Pos, mid = vec3(0., .25, 0.);
      float b = dot(mid - eye, rd), t = b - .75;
      bool hit = false;
      if (length(eye + rd * b - mid) < .62) for (int i = 0; i < 44; i++) { float h = map(eye + rd * t); if (h < .002) { hit = true; break; } t += h; if (t > b + .8) break; }
      if (hit) {
        vec3 p = eye + rd * t, n = normal(p), base = Puck > .5 && length(p.xz) < .15 && n.y > .8 ? vec3(.93, .9, .8) : vec3(.78, .055, .022);
        float sun = sunAt(p + n * .008), pane = window(p + Pos), open = clamp(.55 + p.y * 1.6, 0., 1.);
        vec3 c = vec3(1.22, 1.06, .82) * max(dot(n, SUN), 0.) * sun * mix(.66, 1., pane);
        c += vec3(.50, .55, .66) * (.55 + .45 * n.y) * open + vec3(.34, .3, .24) * (.5 - .5 * n.y);
        c = c * base + vec3(1., .95, .85) * pow(max(dot(n, normalize(SUN - rd)), 0.), 160.) * .9 * sun * mix(.3, 1., pane);
        c += room(reflect(rd, n)) * (.05 + .95 * pow(1. - max(dot(n, -rd), 0.), 5.)) * .7;
        return vec4(tone(c), 1.);
      }
      vec3 g = eye - rd * (Eye.y / rd.y), at = g + Pos;                 // the table under this pixel
      if (Pos.y < -.01 || abs(at.x) > 3.5 || at.z < 0. || at.z > Len) return vec4(0.);
      g.y = 0.;
      float shade = (1. - sunAt(g + vec3(0., .004, 0.))) * mix(.30, .42, window(at)), under = .22 * smoothstep(.16, 0., length(g.xz) - (Puck > .5 ? .27 : .44));
      float a = max(shade, under);
      return vec4(vec3(.07, .08, .16) * a, a);
    }
    void main() {
      vec4 c = vec4(0.);
      for (int i = 0; i < 4; i++) c += light(ray(vec2(float(i & 1), float(i >> 1)) * .5 - .25));
      O = c / 4.;
    }`;

  let shaders = null, tableImg = null, painted = '';
  const frameGap = () => new Promise(done => { requestAnimationFrame(done); });

  async function compile(source) {
    const part = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; };
    const p = gl.createProgram(), wait = gl.getExtension('KHR_parallel_shader_compile');
    gl.attachShader(p, part(gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }'));
    gl.attachShader(p, part(gl.FRAGMENT_SHADER, source));
    gl.linkProgram(p);
    while (wait && !gl.isContextLost() && !gl.getProgramParameter(p, wait.COMPLETION_STATUS_KHR)) await frameGap();
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'WebGL context lost');
    const at = {};
    for (const n of ['Mid', 'Scale', 'Len', 'Eye', 'Fwd', 'Right', 'Up', 'Print', 'Pos', 'Puck']) at[n] = gl.getUniformLocation(p, n);
    return { p, at };
  }
  // Point a shader at the current camera. Pixels count from the bottom left, as WebGL has it.
  function useShader({ p, at }) {
    gl.useProgram(p);
    gl.uniform2f(at.Mid, cam.ox * dpr, gc.height - cam.oy * dpr);
    gl.uniform1f(at.Scale, cam.scale * dpr);
    gl.uniform1f(at.Len, cam.len);
    gl.uniform3fv(at.Eye, cam.eye); gl.uniform3fv(at.Fwd, cam.f); gl.uniform3fv(at.Right, cam.r); gl.uniform3fv(at.Up, cam.up);
    return at;
  }

  // The printed playfield, drawn flat. The shader lays it on the table.
  function drawPrint(len) {
    const px = 1536 / 7, c = document.createElement('canvas');
    c.width = 1536; c.height = Math.round(len * px);
    const t = c.getContext('2d'), X = x => (x + HALF_W) * px, Y = z => (len - z) * px, mid = midline(len);
    const ring = (z, r, w, color) => { t.lineWidth = w * px; t.strokeStyle = color; t.beginPath(); t.arc(X(0), Y(z), r * px, 0, TAU); t.stroke(); };
    const blob = (z, r, color) => { t.fillStyle = color; t.beginPath(); t.arc(X(0), Y(z), r * px, 0, TAU); t.fill(); };
    t.fillStyle = LAMINATE; t.fillRect(0, 0, c.width, c.height);
    t.fillStyle = BLUE; t.fillRect(0, Y(mid + 0.035), c.width, 0.07 * px);
    blob(mid, 1.22, LAMINATE); ring(mid, 1.22, 0.17, BLUE); ring(mid, 1.02, 0.05, RED);
    for (const [r, color] of [[1.75, BLUE], [1.42, RED], [1.09, '#f0a81f'], [0.76, LAMINATE]]) blob(len, r, color);
    t.fillStyle = RED; t.fillRect(0, Y(0.62), c.width, 0.14 * px);
    t.fillStyle = BLUE; t.fillRect(0, Y(0.36), c.width, 0.36 * px);
    t.font = `800 ${0.36 * px}px ${F_NUM}`; t.textAlign = 'center'; t.textBaseline = 'middle';
    for (const side of [-1, 1]) { t.save(); t.translate(X(side * 3.14), Y(len * 0.71875)); t.rotate(side * Math.PI / 2); t.fillText('BANK ×2', 0, 0); t.restore(); }
    t.fillStyle = 'rgba(40,44,70,.42)';
    for (let x = -3.35; x < HALF_W; x += 0.2) for (let z = 0.72; z < len; z += 0.2) { t.beginPath(); t.arc(X(x), Y(z), 0.0145 * px, 0, TAU); t.fill(); }
    return c;
  }
  function renderTable() {
    if (!shaders || !cam) return;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawPrint(cam.len));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.uniform1i(useShader(shaders.table).Print, 0);
    gl.viewport(0, 0, gc.width, gc.height);
    gl.enable(gl.SCISSOR_TEST);
    const part = 512;                                    // in parts, so a slow GPU is never tied up for long
    for (let y = 0; y < gc.height; y += part) for (let x = 0; x < gc.width; x += part) {
      gl.scissor(x, y, part, part);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.flush();
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.deleteTexture(tex);
    tableImg = document.createElement('canvas');
    tableImg.width = gc.width; tableImg.height = gc.height;
    tableImg.getContext('2d').drawImage(gc, 0, 0);
    painted = '';
    draw();
  }
  function drawPieces(list) {
    if (!shaders) return;
    gl.viewport(0, 0, gc.width, gc.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const at = useShader(shaders.piece);
    gl.enable(gl.SCISSOR_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const { x, y, z, puck } of list) {
      const [sx, sy, u] = proj(x, y, z), half = u * (puck ? 0.42 : 0.82) * dpr;
      gl.scissor(Math.floor(sx * dpr - half), Math.floor(gc.height - sy * dpr - half * (puck ? 1 : 0.75)), Math.ceil(half * 2), Math.ceil(half * 2));
      gl.uniform3f(at.Pos, x, y, z); gl.uniform1f(at.Puck, puck ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  }

  // ---------- layout ----------
  const roomy = () => W >= 780 && W / H >= 1.3;       // room for the instruments beside the table
  let game, rerender = 0, size = '';
  function resize() {
    const r = stage.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const now = [r.width, r.height, devicePixelRatio, $('top').offsetHeight].join();
    if (now === size) return;
    size = now;
    W = r.width; H = r.height;
    dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(7e6 / (W * H)));
    for (const c of [cv, fxc, gc]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    painted = '';
    const side = roomy();
    stage.classList.toggle('compact', !side);
    cam = fitCamera(side ? { l: 226, r: W - 226, t: 18, b: H - 14 } : { l: 6, r: W - 6, t: $('top').offsetHeight + 4, b: H - 42 });
    if (game) stretch(game, cam.len);
    trail = [];
    stage.style.setProperty('--cy', `${clamp(proj(0, 0, cam.len / 2)[1], H * 0.3, H * 0.6).toFixed(1)}px`);
    placeStars();
    clearTimeout(rerender);
    if (tableImg) { draw(); rerender = setTimeout(renderTable, 120); }   // the old picture stretches while the window is being dragged
    else renderTable();
  }

  // Star outlines, already in screen space.
  let spots = [];
  function placeStars() {
    if (!game) return;
    const shape = pts => { const path = new Path2D(); pts.forEach(([x, z]) => { const [a, b] = proj(x, 0, z); path.lineTo(a, b); }); path.closePath(); return path; };
    spots = game.targets.map(({ x, up }) => {
      const z = up * game.len;
      const around = (n, radius) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU + Math.PI / 2, r = radius(i); return [x + Math.cos(a) * r, z + Math.sin(a) * r]; });
      return { disc: shape(around(40, () => STAR_R)), star: shape(around(10, i => i % 2 ? 0.145 : 0.31)), at: proj(x, 0, z) };
    });
  }

  // ---------- sound ----------
  let ac = null, hum = null, soundOn = load(SOUND_KEY) !== '0';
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
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  function hiss(a, dur) {
    const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource(); src.buffer = buf;
    return src;
  }
  function click(freq, dur, vol) {
    const a = audio(); if (!a) return;
    const t = a.currentTime, src = hiss(a, dur), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(a.destination); src.start(t);
  }
  // the table's air blower, running while a game is on
  function setHum(on) {
    if (!on) { hum?.stop(); hum = null; return; }
    const a = audio(); if (!a || hum) return;
    const f = a.createBiquadFilter(), g = a.createGain();
    hum = hiss(a, 2); hum.loop = true;
    f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0.018;
    hum.connect(f).connect(g).connect(a.destination); hum.start();
  }
  const SCALE = [784, 880, 988, 1175, 1319, 1568];      // each star in a layout rings a step higher
  const sfx = {
    hit(v) { const k = v / CRUISE; click(2300, 0.05, 0.25 + 0.6 * k); tone(620 + 260 * k, 300, 0.07, 'triangle', 0.1 + 0.2 * k); },
    rail(v) { const k = clamp(v / CRUISE, 0.1, 1); click(900, 0.06, 0.5 * k); tone(230, 120, 0.1, 'sine', 0.32 * k); },
    star(n) { const f = SCALE[n % SCALE.length]; tone(f, f, 0.7, 'sine', 0.13); tone(f * 2.76, f * 2.76, 0.28, 'sine', 0.05); tone(f * 2, f * 2, 0.45, 'triangle', 0.03); },
    clear() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, f, 0.5, 'triangle', 0.1, 0.12 + i * 0.09)); },
    lost() { tone(330, 82, 0.55, 'triangle', 0.16); click(300, 0.25, 0.3); },
    over() { [392, 330, 262].forEach((f, i) => tone(f, f, 0.4, 'triangle', 0.09, i * 0.15)); }
  };

  // ---------- game flow ----------
  let state = 'ready', best = Number(load(BEST_KEY)) || 0, shown = 0, overAt = 0;
  const TRAIL = 0.42;                                    // seconds of streak behind the puck
  let trail = [], fx = [], pops = [], shake = 0, time = 0;

  function begin() {
    if (state === 'over' && performance.now() - overAt < 500) return;
    if (state === 'paused') return resume();
    game = newGame(cam.len);
    trail = []; fx = []; pops = []; shown = 0;
    placeStars(); showShot(null); hud();
    resume();
  }
  function resume() {
    state = 'playing';
    $('panel').hidden = true;
    stage.classList.add('playing');
    setHum(true);
  }
  function openPanel(section, label) {
    for (const id of ['intro', 'paused', 'report']) $(id).hidden = id !== section;
    $('go').textContent = label;
    $('panel').hidden = false;
    stage.classList.remove('playing');
    setHum(false);
  }
  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    openPanel('paused', 'Resume');
  }
  function finish() {
    state = 'over'; overAt = performance.now();
    const record = game.score > best;
    if (record) { best = game.score; save(BEST_KEY, String(best)); }
    $('rRecord').hidden = !record;
    shown = game.score;
    $('score').textContent = $('rScore').textContent = fmt(shown);
    $('rStars').textContent = game.stars;
    $('rShot').textContent = game.bestShot;
    $('rTilt').textContent = `${tiltFor(game.round).toFixed(1)}°`;
    openPanel('report', 'Play again');
    sfx.over(); hud();
  }

  const pop = (x, z, text, sub = '', dur = 1.1) => pops.push({ x, z, text, sub, dur, t: 0 });
  const effects = {
    hit(e) { sfx.hit(e.speed); fx.push({ kind: 'ring', x: e.x, z: e.z, dur: 0.28, t: 0, size: 0.35 + e.speed / CRUISE * 0.5 }); if (e.speed > 10) shake = 0.5; },
    rail(e) { sfx.rail(e.speed); if (e.speed > 1.5) fx.push({ kind: 'rail', ...e, dur: 0.35, t: 0 }); },
    star(e) {
      sfx.star(game.stars - 1);
      fx.push({ kind: 'flare', x: e.x, z: e.z, dur: 0.6, t: 0 });
      pop(e.x, e.z, `+${e.points}`, [e.rail > 1 && `Bank ×${e.rail}`, e.fast > 1 && 'Hard'].filter(Boolean).join(', '));
      showShot(e); hud();
    },
    clear(e) { sfx.clear(); pop(0, midline(game.len) - 0.15, `${e.tilt.toFixed(1)}°`, 'Table cleared', 1.6); placeStars(); hud(); },
    lost() { sfx.lost(); trail = []; hud(); },
    serve() { trail = []; },
    over: finish
  };

  // ---------- instruments ----------
  const pips = Array.from({ length: PUCKS }, () => document.createElement('i'));
  $('pucks').append(...pips);
  function showShot(shot) {
    $('sStar').textContent = STAR_POINTS;
    $('sRailName').textContent = shot ? ['No rail', 'Off one rail', 'Off two rails'][shot.rail - 1] : 'Off a rail';
    $('sFastName').textContent = shot?.fast === 1 ? 'Soft hit' : 'Hit hard';
    $('sRail').textContent = shot ? `×${shot.rail}` : '×2, ×3';
    $('sFast').textContent = `×${shot?.fast ?? FAST_MULT}`;
    $('sTotal').textContent = shot ? `+${shot.points}` : '–';
  }
  function hud() {
    const tilt = game ? tiltFor(game.round) : TILT_START, left = game?.pucks ?? PUCKS;
    pips.forEach((el, i) => el.classList.toggle('off', i >= left));
    $('pucks').setAttribute('aria-label', `${left} of ${PUCKS} pucks left`);
    $('tilt').textContent = `${tilt.toFixed(1)}°`;
    $('bubble').style.transform = `translateX(${((tilt - TILT_START) / (TILT_MAX - TILT_START) * 34 + 14).toFixed(1)}px)`;
    $('best').textContent = fmt(best);
    $('snd').textContent = soundOn ? 'Sound on' : 'Sound off';
    $('snd').setAttribute('aria-pressed', String(soundOn));
  }

  // ---------- drawing ----------
  function paintTable() {
    under.setTransform(dpr, 0, 0, dpr, 0, 0);
    under.drawImage(tableImg, 0, 0, W, H);
    under.globalCompositeOperation = 'multiply';           // the discs are print, so sunlight and shadow show through
    under.fillStyle = BLUE;
    for (const { disc } of spots) under.fill(disc);
    under.globalCompositeOperation = 'source-over';
    game.targets.forEach((s, i) => {
      const { star, at: [x, y, u] } = spots[i];
      under.fillStyle = s.on ? '#ffcf45' : 'rgba(12,28,96,.55)';
      under.fill(star);
      if (!s.on) return;
      const r = u * 0.64, g = under.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,226,120,.5)'); g.addColorStop(1, 'rgba(255,210,90,0)');
      under.fillStyle = g; under.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  function drawTrail() {
    // a ribbon that narrows and fades toward its tail, built from slices that share their edges
    const live = trail.filter(p => time - p.t < TRAIL);
    const edges = live.map((p, i) => {
      const a = live[Math.max(0, i - 1)], b = live[Math.min(live.length - 1, i + 1)], [ax, ay] = proj(a.x, 0.05, a.z), [bx, by] = proj(b.x, 0.05, b.z);
      const [x, y, u] = proj(p.x, 0.05, p.z), k = 1 - (time - p.t) / TRAIL, m = Math.hypot(bx - ax, by - ay) || 1, half = u * PUCK_R * 0.9 * k / m;
      return { l: [x - (by - ay) * half, y + (bx - ax) * half], r: [x + (by - ay) * half, y - (bx - ax) * half], a: 0.6 * k * k * clamp(p.v / 9, 0, 1) };
    });
    for (let i = 1; i < edges.length; i++) {
      const { l, r, a } = edges[i - 1], next = edges[i];
      ctx.fillStyle = `rgba(232,67,44,${((a + next.a) / 2).toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(...l); ctx.lineTo(...next.l); ctx.lineTo(...next.r); ctx.lineTo(...r); ctx.fill();
    }
  }
  function drawFx(e) {
    const k = e.t / e.dur, [x, y, u] = proj(e.x, 0.05, e.z);
    ctx.lineCap = 'round';
    if (e.kind === 'ring') {
      ctx.strokeStyle = `rgba(26,29,58,${0.5 * (1 - k)})`; ctx.lineWidth = u * 0.05;
      ctx.beginPath(); ctx.ellipse(x, y, u * e.size * k, u * e.size * k * 0.85, 0, 0, TAU); ctx.stroke();
    } else if (e.kind === 'flare') {
      const r = u * (0.5 + 1.1 * k), g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,214,84,${0.9 * (1 - k)})`); g.addColorStop(1, 'rgba(255,214,84,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    } else {
      // sparks fan out from where the puck met the rail
      const [ix, iz] = e.axis === 'x' ? [-e.sign, 0] : [0, -e.sign], far = lerp(0.3, 0.62, Math.sqrt(k)), near = lerp(0.12, 0.55, k);
      ctx.strokeStyle = `rgba(255,186,20,${1 - k * k})`; ctx.lineWidth = Math.max(2, u * 0.055);
      const wall = [e.x - ix * PUCK_R, e.z - iz * PUCK_R];
      for (const q of [-1.05, -0.4, 0.4, 1.05]) {
        const dx = ix * Math.cos(q) - iz * Math.sin(q), dz = ix * Math.sin(q) + iz * Math.cos(q);
        const [ax, ay] = proj(wall[0] + dx * near, 0.1, wall[1] + dz * near), [bx, by] = proj(wall[0] + dx * far, 0.1, wall[1] + dz * far);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      }
    }
  }
  function drawPop(p) {
    const k = p.t / p.dur, [x0, y0, u] = proj(p.x, 0, p.z), size = Math.max(20, u * 0.42), small = Math.max(12, u * 0.17);
    ctx.globalAlpha = Math.min(1, (1 - k) * 3);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.font = `800 ${size}px ${F_NUM}`;
    const half = ctx.measureText(p.text).width / 2 + 8, x = clamp(x0, half, W - half), y = y0 - u * (0.55 + 0.35 * Math.sqrt(k)) - (p.sub ? small : 0);
    ctx.strokeStyle = 'rgba(250,248,240,.9)'; ctx.fillStyle = INK;
    ctx.lineWidth = size * 0.26; ctx.strokeText(p.text, x, y); ctx.fillText(p.text, x, y);
    if (p.sub) {
      ctx.font = `600 ${small}px ${F_TEXT}`; ctx.lineWidth = small * 0.4;
      ctx.strokeText(p.sub, x, y + size * 0.86); ctx.fillText(p.sub, x, y + size * 0.86);
    }
    ctx.globalAlpha = 1;
  }
  function draw() {
    if (!tableImg || !game) return;
    const lit = `${game.round}:${game.targets.map(s => Number(s.on)).join('')}`;
    if (lit !== painted) { painted = lit; paintTable(); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    scene.style.transform = shake > 0 && !reduce ? `translate(${(rnd(-3, 3) * shake).toFixed(1)}px, ${(rnd(-3, 3) * shake).toFixed(1)}px)` : '';
    const { puck, pad } = game, pieces = [{ x: pad.x, y: 0, z: pad.z }];
    if (puck.state === 'wait' && state === 'playing') {     // a serve: a ring closes on the puck, then it goes
      const k = clamp(puck.t / SERVE_WAIT, 0, 1), [x, y, u] = proj(puck.x, 0, puck.z);
      ctx.strokeStyle = `rgba(232,67,44,${0.9 - 0.6 * k})`; ctx.lineWidth = u * 0.06;
      ctx.beginPath(); ctx.ellipse(x, y, u * (0.36 + 0.7 * k), u * (0.36 + 0.7 * k) * 0.86, 0, 0, TAU); ctx.stroke();
    }
    drawTrail();
    for (const e of fx) drawFx(e);
    for (const p of pops) drawPop(p);
    if (puck.state !== 'gone') pieces.unshift({ x: puck.x, y: puck.y, z: puck.z, puck: true });
    drawPieces(pieces);
  }

  // ---------- main loop ----------
  let last = 0, owed = 0;
  const keys = new Set();
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now; time += dt;
    if (state === 'playing') {
      const dx = keys.has('ArrowRight') - keys.has('ArrowLeft'), dz = keys.has('ArrowUp') - keys.has('ArrowDown');
      if (dx || dz) game.aim = padLimit(game.len, game.aim.x + dx * 11 * dt, game.aim.z + dz * 11 * dt);
      for (owed += dt; owed >= STEP && state === 'playing'; owed -= STEP) for (const e of step(game)) effects[e.type](e);
      const { puck } = game;
      if (puck.state === 'live') trail.push({ x: puck.x, z: puck.z, t: time, v: Math.hypot(puck.vx, puck.vz) / game.pace });
      trail = trail.filter(p => time - p.t < TRAIL);
      if (shown !== game.score) {
        shown = game.score - shown < 2 ? game.score : shown + (game.score - shown) * Math.min(1, dt * 12);
        $('score').textContent = fmt(shown);
      } else if (!shown) $('score').textContent = '0';
    }
    if (state !== 'paused') {
      for (const e of [...fx, ...pops]) e.t += dt;
      fx = fx.filter(e => e.t < e.dur); pops = pops.filter(p => p.t < p.dur);
      shake = Math.max(0, shake - dt * 4);
    }
    draw();
    requestAnimationFrame(frame);
  }

  // ---------- input ----------
  const FINGER = 62;                                     // on touch the paddle rides above the fingertip, in sight
  function follow(e) {
    if (state !== 'playing') return;
    const r = cv.getBoundingClientRect(), lift = e.pointerType === 'mouse' ? 0 : FINGER;
    const { x, z } = unproj(e.clientX - r.left, e.clientY - r.top - lift);
    game.aim = padLimit(game.len, x, z);
  }
  cv.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') cv.setPointerCapture(e.pointerId); follow(e); });
  window.addEventListener('pointermove', e => { if (e.isPrimary) follow(e); });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  $('go').addEventListener('click', begin);
  $('snd').addEventListener('click', () => {
    soundOn = !soundOn; save(SOUND_KEY, soundOn ? '1' : '0');
    setHum(soundOn && state === 'playing'); if (soundOn) sfx.star(0);
    hud(); $('snd').blur();
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' || e.key === 'p') { if (state === 'paused') resume(); else pause(); return; }
    if (e.key.startsWith('Arrow') && state === 'playing') { keys.add(e.key); e.preventDefault(); return; }
    if ((e.key === ' ' || e.key === 'Enter') && state !== 'playing' && state !== 'off' && !e.repeat && !e.target.closest('a, button')) { e.preventDefault(); begin(); }
  });
  window.addEventListener('keyup', e => keys.delete(e.key));
  window.addEventListener('blur', () => { keys.clear(); pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  // ---------- boot ----------
  async function loadShaders() {
    if (!gl) throw new Error('WebGL 2 unavailable');
    const [table, piece] = await Promise.all([compile(TABLE), compile(PIECE)]);
    shaders = { table, piece };
    renderTable();
  }
  const noGraphics = () => {
    $('intro').querySelector('.lead').textContent = 'This game needs WebGL 2, and this browser has it turned off.';
    $('intro').querySelector('.body').hidden = true;
    openPanel('intro', ''); $('go').hidden = true;
    state = 'off';
  };
  gc.addEventListener('webglcontextlost', e => { e.preventDefault(); shaders = null; pause(); });
  gc.addEventListener('webglcontextrestored', () => loadShaders().catch(noGraphics));

  resize();
  game = newGame(cam.len);
  for (const s of game.targets) s.on = true;
  placeStars(); showShot(null); hud();
  const sizes = new ResizeObserver(resize);
  sizes.observe(stage); sizes.observe($('top'));
  requestAnimationFrame(frame);
  // the print uses the display font, so give it a moment to arrive; the table is redrawn if it comes later
  const font = document.fonts.load('800 40px Unbounded').catch(() => {});
  Promise.race([font, new Promise(done => { setTimeout(done, 900); })])
    .then(loadShaders)
    .then(() => font).then(() => { if (tableImg) renderTable(); })
    .catch(noGraphics);
})();
