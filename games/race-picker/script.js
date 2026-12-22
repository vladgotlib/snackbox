(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- rules and race ----------
  // Heights are in screens: the view always shows exactly 1, so every screen size sees the same amount
  // of water ahead. A drop's `y` is how far its tip has run, from 0 to LENGTH at the sill.
  const LANES = 3, RACES = 8;
  const LENGTH = 3, START = 0.27;                // the tips start this far down the first screen
  const SILL_AT = 0.8, LEAD_AT = 0.58;           // where the sill, and the leading tip, sit in the view
  const STEP = 1 / 120;                          // fixed step, so every screen races at the same speed
  const CRAWL = 0.06, PER_MASS = 0.13;           // speed in screens a second: CRAWL + PER_MASS * mass
  const DRY = 3;                                 // seconds for extra water to mostly trail away
  const LAST_WATER = 2.6;                        // below this the glass is dry, so the run-in is about weight and place
  const EASE = 0.28;                             // seconds for speed to catch up with weight
  const TOP = 100, BOTTOM = 20;                  // what a call pays with the leader at the top, and at the sill

  // It holds its value at first, then falls away, so a look at the water is worth taking.
  const callValue = lead => Math.round((TOP - (TOP - BOTTOM) * clamp(lead / LENGTH, 0, 1) ** 1.6) / 5) * 5;
  const streakMult = streak => 1 + 0.25 * clamp(streak - 1, 0, 4);

  // One lane's water: stretches that are dry, spotted or full of beads. `water` is the weight a bead adds.
  function makeLane(rand) {
    const beads = [];
    for (let from = 0.16; from < LAST_WATER;) {
      const size = 0.26 + rand() * 0.34, kind = rand(), gap = kind < 0.36 ? 0.34 : kind < 0.68 ? 0.16 : 0.075;
      for (let y = from + gap * rand() * 0.6; y < Math.min(from + size, LAST_WATER); y += gap * (0.8 + rand() * 0.45)) {
        beads.push({ y, water: 0.08 + rand() * 0.16, dx: rand() * 0.36 - 0.18 });
      }
      from += size;
    }
    return { beads, phase: rand() * TAU };
  }
  const newRace = lanes => ({
    lanes, t: 0, order: [],
    drops: lanes.map(() => ({ y: 0, v: 0, mass: 1, next: 0, done: false }))
  });
  const leadOf = race => Math.max(...race.drops.map(d => d.y));
  function stepRace(race) {
    const events = [];
    race.t += STEP;
    race.drops.forEach((d, lane) => {
      if (d.done) return;
      d.mass += (1 - d.mass) * STEP / DRY;
      d.v += (CRAWL + PER_MASS * d.mass - d.v) * STEP / EASE;
      d.y += d.v * STEP;
      const { beads } = race.lanes[lane];
      while (d.next < beads.length && beads[d.next].y <= d.y) {
        const bead = beads[d.next++];
        d.mass += bead.water;
        events.push({ type: 'eat', lane, bead });
      }
    });
    // two tips can land in the same step: the one that got further past the sill was first
    const landed = race.drops.map((d, lane) => ({ d, lane })).filter(({ d }) => !d.done && d.y >= LENGTH).sort((a, b) => b.d.y - a.d.y);
    for (const { d, lane } of landed) {
      d.done = true; d.y = LENGTH; race.order.push(lane);
      events.push({ type: 'land', lane, first: race.order.length === 1 });
    }
    return events;
  }

  // How far down the course the view has scrolled when the leader has run this far.
  const cameraAt = lead => clamp(START + lead - LEAD_AT, 0, START + LENGTH - SILL_AT);

  // A race has no luck in it once the water is set, so a course can be run ahead of time and judged.
  function preview(lanes) {
    const race = newRace(lanes);
    let highest = 1, changes = 0, leader = -1;
    while (!race.order.length) {
      stepRace(race);
      const ys = race.drops.map(d => d.y), top = Math.max(...ys);
      highest = Math.min(highest, START + Math.min(...ys) - cameraAt(top));
      if (highest < 0.1) return null;                      // the last drop would be left behind, out of sight
      const now = ys.indexOf(top), second = Math.max(...ys.filter((_, i) => i !== now));
      if (now !== leader && top - second > 0.015) { if (leader >= 0) changes++; leader = now; }
    }
    const ys = race.drops.map(d => d.y).sort((a, b) => b - a);
    return { winner: race.order[0], margin: ys[0] - ys[1], highest, changes, time: race.t };
  }
  // Early streets have a clear winner, later ones are closer. Some must change hands on the way down, but
  // never all of them, or "not the leader" would always be right.
  function makeCourse(street, rand = Math.random) {
    const k = street / (RACES - 1), least = lerp(0.2, 0.02, k), most = lerp(0.4, 0.11, k), turns = rand() < 0.4 * Math.min(1, k * 3) ? 1 : 0;
    let best = null, bestMiss = Infinity;
    for (let i = 0; i < 400 && bestMiss > 0; i++) {
      const lanes = Array.from({ length: LANES }, () => makeLane(rand)), run = preview(lanes);
      if (!run) continue;
      const miss = Math.max(0, least - run.margin, run.margin - most) * 4 + Math.max(0, 0.18 - run.highest) * 3 + Math.max(0, turns - run.changes) * 0.3;
      if (miss < bestMiss) { best = { lanes, ...run }; bestMiss = miss; }
    }
    return best;
  }

  function newGame(rand = Math.random) {
    const game = { rand, street: -1, score: 0, streak: 0, right: 0, longest: 0, bestCall: 0, call: null, result: null, over: false };
    nextStreet(game);
    return game;
  }
  function nextStreet(game) {
    game.street++;
    game.course = makeCourse(game.street, game.rand);
    game.race = newRace(game.course.lanes);
    game.call = game.result = null;
  }
  // The first call is final. Returns whether it counted.
  function callWinner(game, lane) {
    if (game.call || game.race.order.length) return false;
    const value = callValue(leadOf(game.race)), mult = streakMult(game.streak);
    game.call = { lane, value, mult, pays: Math.round(value * mult) };
    return true;
  }
  function settle(game) {
    const { call, race } = game, winner = race.order[0], right = call?.lane === winner, points = right ? call.pays : 0;
    const behind = call && !right ? LENGTH - race.drops[call.lane].y : 0;
    game.score += points;
    game.streak = right ? game.streak + 1 : 0;
    game.right += Number(right);
    game.longest = Math.max(game.longest, game.streak);
    game.bestCall = Math.max(game.bestCall, points);
    game.result = { winner, right, points, behind, called: Boolean(call) };
    game.over = game.street === RACES - 1;
    return game.result;
  }

  // ---------- screen ----------
  const $ = id => document.getElementById(id);
  const stage = $('stage'), view = $('view');
  const NAMES = ['Pink', 'Amber', 'Blue'], COLORS = [[255, 45, 107], [255, 167, 38], [34, 220, 255]].map(c => c.map(v => v / 255));
  const VARS = ['var(--pink)', 'var(--amber)', 'var(--blue)'];
  const load = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
  const BEST_KEY = 'race-picker-best', SOUND_KEY = 'race-picker-sound';
  const write = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  let W = 0, H = 0, dpr = 1, quality = 1;         // quality drops if the device can't keep up
  let laneX = [0, 0, 0], R = 80;                  // each lane's middle, and the size of a drop, in CSS px
  let cam = 0;                                    // how far the view has scrolled, in screens
  // A drop's path wanders a little. The shader draws the wet trail with this same line.
  const path = (lane, y) => { const p = game.course.lanes[lane].phase; return laneX[lane] + R * (0.15 * Math.sin(y * 7.6 + p) + 0.05 * Math.sin(y * 17 + p * 1.7)); };

  // ---------- the wet window ----------
  const COMMON = `#version 300 es
    precision highp float;
    uniform vec2 uSize, uPixels;                  // the stage in CSS px, and the canvas in real ones
    uniform float uR, uCam, uSill, uTall;
    uniform float uLaneX[3], uPhase[3];
    uniform vec4 uDrop[3];                        // middle x and y, size in px, and how far it has settled on the sill
    uniform float uStretch[3];
    uniform vec3 uColor[3], uTint[3];             // a drop's color, and the light it gives off
    uniform sampler2D uSoft, uFar;                // the street outside: out of focus, and further out of focus
    const vec3 WHITE = vec3(0.92, 0.95, 1.0);
    float path(int i, float y) { return uLaneX[i] + uR * (0.15 * sin(y * 7.6 + uPhase[i]) + 0.05 * sin(y * 17.0 + uPhase[i] * 1.7)); }
    vec2 street(vec2 q) { return vec2(q.x / uSize.x, (q.y / uSize.y + uCam * 0.12) / uTall); }
    float join(float a, float b, float k) { float t = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, t) - k * t * (1.0 - t); }
    // distance to a drop's outline, in units of its size: a teardrop on the run, a dome once it settles
    float outline(vec2 q, float stretch, float settled) {
      vec2 t = vec2(q.x + 0.05 * sin(q.y * 1.7), q.y < 0.0 ? q.y / stretch : q.y);
      float tear = join(join(length(t * vec2(1.0, 0.97)) - 0.96, length(t - vec2(0.03, -1.02)) - 0.56, 0.55), length(t - vec2(-0.03, -1.82)) - 0.24, 0.5);
      vec2 p = q * vec2(0.80, 1.18);
      float dome = -join(0.93 - length(p * vec2(0.93, 1.04)), 0.74 - p.y, 0.22);
      return mix(tear, dome, settled);
    }`;
  const FULL = `#version 300 es
    void main() { gl_Position = vec4(vec2(gl_VertexID % 2 * 4 - 1, gl_VertexID / 2 * 4 - 1), 0, 1); }`;
  const CORNER = 'vec2 corner = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0;';
  const PLACE = 'vec2 place(vec2 q) { return vec2(q.x / uSize.x * 2.0 - 1.0, 1.0 - q.y / uSize.y * 2.0); }';

  // Pass 1: the street behind the glass, the mist on it, the trails wiped through the mist, and the sill.
  const GLASS = `${COMMON}
    uniform float uFade;
    out vec4 color;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      vec2 px = vec2(gl_FragCoord.x, uPixels.y - gl_FragCoord.y), q = px / uPixels * uSize;
      float y = q.y / uSize.y + uCam, wiped = 0.0, line = 0.0;
      vec3 clear = texture(uSoft, street(q)).rgb;
      vec3 mist = texture(uFar, street(q)).rgb * 0.95 + vec3(0.022, 0.023, 0.036) * (0.7 + 0.6 * noise(vec2(q.x, y * uSize.y) / 70.0));
      for (int i = 0; i < 3; i++) {
        vec4 d = uDrop[i];
        float side = q.x - uLaneX[i], up = d.y - q.y, above = smoothstep(0.2, 1.1, up / d.z);
        float glow = above * (0.30 + 0.70 * exp(-max(up, 0.0) / (uSize.y * 0.42)));
        float core = exp(-pow(side / (0.30 * uR), 2.0)), halo = exp(-abs(side) / (0.55 * uR));
        clear += (uColor[i] * core * 0.85 + uTint[i] * halo * 0.8) * glow;
        mist += uTint[i] * ((core * 0.45 + halo * 0.7) * glow + 0.07 * exp(-pow(side / (0.55 * uR), 2.0)) * (1.0 - above));
        float width = uR * (0.34 + 0.03 * sin(y * 21.0 + uPhase[i])), off = q.x - path(i, y);
        wiped = max(wiped, smoothstep(width + 1.2, width - 1.2, abs(off)) * above);
        line += exp(-pow((abs(off) - width) / 1.5, 2.0)) * above * (off < 0.0 ? -1.0 : 0.7);
      }
      vec3 c = mix(mix(clear, mist, 0.62), clear, wiped);
      c = c * (1.0 - 0.45 * abs(line)) + WHITE * 0.09 * max(line, 0.0);
      for (int i = 0; i < 3; i++) {                // each drop shades the glass under it and lights the glass around it
        vec4 d = uDrop[i];
        vec2 l = (q - d.xy) / d.z, s = l - vec2(0.05, 0.13);
        if (abs(l.x) > 3.4 || abs(l.y) > 4.0) continue;
        c *= 1.0 - 0.55 * smoothstep(0.20, -0.2, outline(s, uStretch[i], d.w));
        float far = max(outline(l, uStretch[i], d.w), 0.0);
        c += uTint[i] * (0.30 * exp(-far * 3.2) + 0.10 * exp(-far * 1.1)) * smoothstep(3.4, 2.0, length(l * vec2(1.0, 0.85)));
      }
      if (q.y > uSill) {                           // a wet sill, reflecting whatever is close to it
        float deep = q.y - uSill;
        c = mix(vec3(0.052, 0.050, 0.074), vec3(0.018, 0.018, 0.028), smoothstep(0.0, uSize.y * 0.16, deep));
        c += vec3(0.16, 0.16, 0.21) * smoothstep(3.0, 1.5, deep) - vec3(0.022) * smoothstep(1.5, 0.0, abs(deep - 13.0));
        for (int i = 0; i < 3; i++) {
          float side = (q.x - uDrop[i].x) / uR, close = exp(-max(uSill - uDrop[i].y - uR, 0.0) / (1.8 * uR));
          c += uTint[i] * close * (exp(-side * side * 0.7) * exp(-deep / (1.1 * uR)) * 0.9 + 1.4 * exp(-abs(side) * 0.8) * smoothstep(3.5, 1.0, deep));
        }
      }
      c *= 1.0 - 0.65 * pow(length((q / uSize - 0.5) * vec2(1.0, 0.9)) * 1.35, 3.0);
      color = vec4(c * uFade + (hash(px) - 0.5) * 0.016, 1);
    }`;

  // Pass 2: small beads. They never change during a race, so the graphics chip works out which ones still show.
  const AMBIENT = 0, WATER = 1, LEFT = 2, SPLASH = 3;  // scenery, water ahead, what a trail leaves behind, spray on landing
  const BEAD_V = `${COMMON}
    layout(location = 0) in vec4 aBead;            // x, y, size, seed
    layout(location = 1) in vec3 aKind;            // kind, lane, strength
    out vec2 vAt; flat out vec4 vLook; flat out vec3 vLight;
    ${PLACE}
    void main() {
      ${CORNER}
      int kind = int(aKind.x), lane = int(aKind.y);
      vec2 at; float r = aBead.z * uR, y = aBead.y;
      if (kind == ${AMBIENT}) {                    // scenery repeats as the view scrolls, and drops wipe it away
        float row = mod(y - uCam, 1.3) - 0.15;
        at = vec2(aBead.x * uSize.x, row * uSize.y);
        for (int i = 0; i < 3; i++) if (abs(at.x - path(i, row + uCam)) < uR * 0.42 + r && at.y < uDrop[i].y) r = 0.0;
        if (at.y + r > uSill) r = 0.0;
      } else if (kind == ${SPLASH}) {
        at = aBead.xy;
      } else {
        at = vec2(path(lane, y) + aBead.x * uR, (y - uCam) * uSize.y);
        vec4 d = uDrop[lane];
        if (kind == ${WATER}) r *= step(d.y + d.z * 0.62, at.y);
        else r *= smoothstep(d.y - d.z * 2.3, d.y - d.z * 3.2, at.y);
      }
      vAt = corner * 1.35;
      vLook = vec4(aBead.w * 6.283, fract(aBead.w * 7.31) * 6.283, aKind.z, max(r * uPixels.x / uSize.x, 0.001));
      vec3 night = texture(uFar, street(at)).rgb;
      vLight = kind == ${AMBIENT} ? night * 1.15 : uColor[lane] * (kind == ${LEFT} ? 0.55 : 0.70) + night * 0.25;
      gl_Position = vec4(place(at + vAt * r * vec2(1.0, 1.12)), 0, 1);
      if (r < 0.2) gl_Position = vec4(2, 2, 0, 1);
    }`;
  const BEAD_F = `${COMMON}
    in vec2 vAt; flat in vec4 vLook; flat in vec3 vLight;
    out vec4 color;
    float lump(vec2 p) { float a = atan(p.y, p.x); return length(p) / 0.94 * (1.0 + 0.07 * sin(2.0 * a + vLook.x) + 0.05 * sin(3.0 * a + vLook.y)); }
    void main() {
      float l = lump(vAt), solid = clamp((1.0 - l) * vLook.w * 0.8 + 0.5, 0.0, 1.0);
      float shade = 0.36 * smoothstep(1.12, 0.75, lump(vAt - vec2(0.07, 0.17)));
      vec2 a = vAt * pow(min(l, 1.0), 1.6) / max(length(vAt), 0.001);
      l = length(a);
      vec3 c = vLight * (0.42 + 1.25 * smoothstep(-0.55, 0.85, a.y)) * mix(1.0, 0.37, smoothstep(0.55, 1.0, l));
      c += (vLight * 0.35 + 0.02) * smoothstep(0.15, 0.8, a.y) * smoothstep(1.0, 0.72, l);
      c += WHITE * 0.85 * smoothstep(0.17, 0.07, length((a + vec2(0.40, 0.46)) * vec2(1.0, 1.25)));
      color = vec4(c * solid, solid + shade * (1.0 - solid)) * vLook.z;
    }`;

  // Pass 3: the three drops, each a lens full of its own light.
  const DROP_V = `${COMMON}
    flat out int vLane; out vec2 vAt;
    ${PLACE}
    void main() {
      ${CORNER}
      vLane = gl_InstanceID;
      vAt = vec2(corner.x * 2.0, corner.y < 0.0 ? -2.25 * uStretch[vLane] : 2.0);
      gl_Position = vec4(place(uDrop[vLane].xy + vAt * uDrop[vLane].z), 0, 1);
    }`;
  const DROP_F = `${COMMON}
    flat in int vLane; in vec2 vAt;
    uniform vec3 uSip[3];                          // the bead being swallowed: where it is and how big, in units of the drop
    uniform vec2 uRing;                            // which drop was called, and how far its ring has closed in
    out vec4 color;
    float body(vec2 q) {
      float d = outline(q, uStretch[vLane], uDrop[vLane].w);
      vec3 sip = uSip[vLane];
      return sip.z > 0.01 ? join(d, length(q - sip.xy) - sip.z, 0.36) : d;
    }
    float height(vec2 q) { return sqrt(1.0 - pow(1.0 - clamp(-body(q), 0.0, 1.0), 2.2)); }
    // a lens turns the world upside down, so the light above gathers in the belly and the neck stays dark
    vec3 inside(vec2 u) {
      vec3 c = uColor[vLane], dark = vec3(0.06, 0.032, 0.13);
      float t = clamp(0.47 - u.y * 0.47, 0.0, 1.0);
      vec3 r = mix(mix(c, vec3(1), 0.18), mix(c, vec3(1), 0.04), smoothstep(0.0, 0.3, t));
      r = mix(r, mix(c, dark, 0.42), smoothstep(0.3, 0.58, t));
      r = mix(r, mix(c, dark, 0.74), smoothstep(0.58, 0.92, t));
      float h = length(vec2(u.x * 0.91, t * 3.67 - 0.70));
      return mix(r, vec3(1), 0.55 * smoothstep(1.0, 0.0, h) * smoothstep(1.0, 0.0, h * 0.8));
    }
    void main() {
      vec2 l = vAt;
      float px = 0.9 * uSize.x / (uPixels.x * uDrop[vLane].z), d = body(l);
      vec4 result = vec4(0);
      if (int(uRing.x) == vLane) {
        float at = mix(0.62, 0.16, uRing.y), away = abs(outline(l, uStretch[vLane], uDrop[vLane].w) - at);
        float band = smoothstep(0.011 + px, 0.011, away) * uRing.y * (1.0 - uDrop[vLane].w);
        result = vec4(vec3(band), band) * 0.85;
      }
      if (d < px) {
        float e = 0.012, settled = uDrop[vLane].w;
        vec2 slope = -vec2(height(l + vec2(e, 0)) - height(l - vec2(e, 0)), height(l + vec2(0, e)) - height(l - vec2(0, e))) / (2.0 * e);
        // the neck is a cone at heart, and its point would show as a speck
        slope *= smoothstep(0.0, 0.34, length(l - vec2(0.03, -1.02 * uStretch[vLane]))) * smoothstep(0.0, 0.16, length(l - vec2(-0.03, -1.82 * uStretch[vLane])));
        if (uSip[vLane].z > 0.01) slope *= smoothstep(0.0, uSip[vLane].z * 1.3, length(l - uSip[vLane].xy));
        vec2 a = slope * 0.95 / sqrt(1.0 + dot(slope, slope) * 0.9);
        float rim = length(a), away = length(l);
        vec2 u = (l - vec2(0, mix(-0.42, 0.06, settled))) / vec2(0.98, mix(1.48, 0.90, settled));
        u *= 0.70 + 0.34 * dot(u, u);
        u += a * pow(rim, 7.0) * 0.30;
        vec3 tint = uTint[vLane], c = inside(u) * 1.05 + tint * (0.10 + 0.30 * smoothstep(0.1, 0.95, a.y));
        c *= mix(1.0, 0.62, smoothstep(0.55, 0.92, rim));
        c += tint * 1.5 * smoothstep(0.86, 1.0, rim);
        c += (tint * 1.1 + 0.02) * pow(max(dot(a, vec2(0.363, 0.932)), 0.0), 2.5) * smoothstep(1.02, 0.80, rim) * 0.75;
        float arc = smoothstep(0.085, 0.045, abs(away - 0.66)) * smoothstep(0.84, 0.93, dot(l / max(away, 0.001), vec2(-0.864, -0.503)));
        c += WHITE * (arc * 0.8 * (1.0 - settled) + 0.55 * smoothstep(0.055, 0.03, length(l - vec2(0.40, 0.46))));
        c += WHITE * pow(smoothstep(0.72, 0.97, rim), 2.0) * 0.22 * max(0.0, -a.y);
        result = mix(result, vec4(c, 1), smoothstep(px, -px, d));
      }
      color = result;
    }`;

  // ---------- drawing ----------
  const gl = view.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  let kit = null;                                  // everything that lives on the graphics chip
  function build(vertex, fragment) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getAttachedShaders(program).map(s => gl.getShaderInfoLog(s)).join('') || gl.getProgramInfoLog(program));
    }
    const at = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name, type } = gl.getActiveUniform(program, i);
      at[name.replace('[0]', '')] = { where: gl.getUniformLocation(program, name), type };
    }
    return { program, at };
  }
  const beadArray = () => {
    const vao = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const [i, size, from] of [[0, 4, 0], [1, 3, 16]]) {
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 28, from); gl.vertexAttribDivisor(i, 1);
    }
    return { vao, buffer, count: 0 };
  };
  function setUp() {
    kit = {
      glass: build(FULL, GLASS), bead: build(BEAD_V, BEAD_F), drop: build(DROP_V, DROP_F),
      empty: gl.createVertexArray(), beads: beadArray(), spray: beadArray(),
      soft: gl.createTexture(), far: gl.createTexture()
    };
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  const fill = (set, rows, use) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, set.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rows.flat()), use);
    set.count = rows.length;
  };
  const SEND = { [gl?.FLOAT]: 'uniform1fv', [gl?.FLOAT_VEC2]: 'uniform2fv', [gl?.FLOAT_VEC3]: 'uniform3fv', [gl?.FLOAT_VEC4]: 'uniform4fv' };
  function use({ program, at }, values) {
    gl.useProgram(program);
    for (const [name, { where, type }] of Object.entries(at)) {
      if (type === gl.SAMPLER_2D) gl.uniform1i(where, name === 'uFar' ? 1 : 0);
      else gl[SEND[type]](where, values[name]);
    }
  }

  // The street outside: a night sky and a few soft lights. Small, because all of it is out of focus.
  const SKIES = [['#0b0d20', '#150f22'], ['#081420', '#0d1424'], ['#120b22', '#1c0f20'], ['#0a1118', '#14121c']];
  const tall = () => 1 + 0.12 * cameraAt(LENGTH);
  function paintStreet(number) {
    if (!kit) return;
    const [top, low] = SKIES[number % SKIES.length], c = document.createElement('canvas'), x = c.getContext('2d');
    const lights = Array.from({ length: W < 700 ? 14 : 28 }, () => ({ x: Math.random(), y: 0.2 + Math.random() * 0.7, r: 12 + Math.random() * 24, a: 0.09 + Math.random() * 0.15, c: ['255,207,138', '255,90,72', '255,233,200', '122,167,255', '255,45,107', '34,220,255', '255,167,38'][Math.floor(Math.random() * 7)] }));
    const w = W * 0.5, h = H * tall() * 0.5;
    for (const [unit, texture, soft] of [[0, kit.soft, 1], [1, kit.far, 2.6]]) {
      c.width = Math.max(2, Math.round(w)); c.height = Math.max(2, Math.round(h));
      const sky = x.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, top); sky.addColorStop(0.55, low); sky.addColorStop(0.85, '#08080f'); sky.addColorStop(1, '#0a0911');
      x.fillStyle = sky; x.fillRect(0, 0, c.width, c.height);
      x.globalCompositeOperation = 'lighter';
      for (const l of lights) {
        const r = l.r * soft * (W < 700 ? 0.4 : 0.62), g = x.createRadialGradient(l.x * w, l.y * h, 0, l.x * w, l.y * h, r * 1.7), a = l.a / soft;
        g.addColorStop(0, `rgba(${l.c},${a})`); g.addColorStop(0.42, `rgba(${l.c},${a * 0.85})`); g.addColorStop(0.75, `rgba(${l.c},${a * 0.2})`); g.addColorStop(1, `rgba(${l.c},0)`);
        x.fillStyle = g; x.fillRect(l.x * w - r * 1.7, l.y * h - r * 1.7, r * 3.4, r * 3.4);
      }
      x.globalCompositeOperation = 'source-over';
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
  }
  // Bead sizes are honest: a bead's area on screen is the weight it adds.
  const beadSize = water => 0.66 * Math.sqrt(water);
  function layBeads() {
    if (!kit) return;
    const rows = [], rand = Math.random, unit = 1 / R, area = W * H * 1.3;
    const lane = x => laneX.some(at => Math.abs(x * W - at) < R * 1.1);
    for (let i = 0; i < Math.min(area / 1300, 1800); i++) { const x = rand(); if (!lane(x)) rows.push([x, rand() * 1.3, (0.8 + rand() * 1.1) * unit, rand(), AMBIENT, 0, 0.45]); }
    for (let i = 0; i < area / 13000; i++) { const x = rand(); if (!lane(x)) rows.push([x, rand() * 1.3, 0.035 + rand() * rand() * 0.09, rand(), AMBIENT, 0, 0.75]); }
    for (let i = 0; i < area / 90000; i++) { const x = rand(); if (!lane(x)) rows.push([x, rand() * 1.3, 0.12 + rand() * 0.15, rand(), AMBIENT, 0, 0.75]); }
    game.course.lanes.forEach(({ beads }, i) => {
      for (let y = -0.1; y < START + LENGTH - 0.1; y += (0.08 + rand() * 0.1)) rows.push([rand() * 0.3 - 0.15, y, 0.035 + rand() * 0.06, rand(), LEFT, i, 0.85]);
      for (const { y, water, dx } of beads) rows.push([dx, START + y, beadSize(water), rand(), WATER, i, 1]);
    });
    fill(kit.beads, rows, gl.STATIC_DRAW);
  }

  // What each drop looks like right now, worked out from the race.
  const looks = COLORS.map(() => ({ x: 0, y: 0, size: 1, settled: 0, stretch: 1, light: 1, landed: 0, gulp: 0, sip: [0, 0, 0] }));
  function pose(dt) {
    game.race.drops.forEach((d, i) => {
      const look = looks[i], { beads, phase } = game.course.lanes[i];
      look.landed = d.done ? look.landed + dt : 0;
      look.gulp = Math.max(0, look.gulp - dt * 3.2);
      const t = clamp(look.landed / 0.4, 0, 1), sway = d.v ? 0 : Math.sin(time * 2.1 + phase) * 0.012;
      look.settled = d.done ? 1 - (1 - t) ** 3 + Math.sin(t * Math.PI * 2) * 0.12 * (1 - t) : 0;
      const target = R * Math.min(1.36, 0.84 * d.mass ** 0.42);
      look.size = lerp(look.size, target, 1 - Math.exp(-dt * 11)) * (1 + sway * 0.4);
      const size = look.size * (1 + 0.05 * look.gulp * Math.sin(look.gulp * 16));
      look.stretch = lerp(look.stretch, 1 + clamp((d.v - 0.17) * 1.5, -0.12, 0.42) + sway, 1 - Math.exp(-dt * 8));
      const tip = (START + d.y - cam) * H, winner = game.race.order[0] === i;
      look.y = lerp(tip - 0.99 * size, tip - 0.627 * size, look.settled);
      look.x = path(i, look.y / H + cam);
      look.light = 1 + (d.done ? (winner ? 1.5 : 0.5) * Math.exp(-look.landed * 1.8) + (winner ? 0.35 : 0) : 0.35 * look.gulp);
      look.draw = size;
      // just before it touches the next bead, the tip reaches out and closes over it
      look.sip = [0, 0, 0];
      for (const bead of [beads[d.next], beads[d.next - 1]]) {
        if (!bead) continue;
        const r = beadSize(bead.water) * R / size, at = (START + bead.y - cam) * H, gap = (at - tip) / size - r;
        if (gap > 0.16 || gap < -1.2 || d.done) continue;
        const reach = clamp((0.16 - gap) / 0.18, 0, 1), k = reach * reach * (3 - 2 * reach);
        look.sip = [(path(i, START + bead.y) + bead.dx * R - look.x) / size * k, lerp(0.95 - r, (at - look.y) / size, k), r * 1.08];
        break;
      }
    });
  }
  function draw() {
    if (!kit || !game) return;
    const values = {
      uSize: [W, H], uPixels: [view.width, view.height], uR: [R], uCam: [cam], uSill: [(START + LENGTH - cam) * H], uTall: [tall()],
      uLaneX: laneX, uPhase: game.course.lanes.map(l => l.phase), uFade: [fade],
      uDrop: looks.flatMap(l => [l.x, l.y, l.draw, l.settled]), uStretch: looks.map(l => l.stretch),
      uColor: COLORS.flat(), uTint: looks.flatMap((l, i) => COLORS[i].map(v => v ** 1.6 * 0.62 * l.light)),
      uSip: looks.flatMap(l => l.sip), uRing: [game.call?.lane ?? -1, ring]
    };
    gl.viewport(0, 0, view.width, view.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, kit.soft);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, kit.far);
    gl.disable(gl.BLEND);
    use(kit.glass, values); gl.bindVertexArray(kit.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (fade < 0.02) return;
    gl.enable(gl.BLEND);
    use(kit.bead, values);
    gl.bindVertexArray(kit.beads.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, kit.beads.count);
    if (spray.length) {
      fill(kit.spray, spray.map(s => [s.x, s.y, s.r, s.seed, SPLASH, s.lane, clamp(s.life * 3, 0, 1)]), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(kit.spray.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, kit.spray.count);
    }
    use(kit.drop, values); gl.bindVertexArray(kit.empty); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, LANES);
  }

  // ---------- layout ----------
  const laneButtons = [...$('lanes').children], tags = laneButtons.map(b => b.querySelector('.tag')), paid = laneButtons.map(b => b.querySelector('.paid'));
  const dots = [...$('map').children];
  [laneButtons, dots].forEach(set => set.forEach((el, i) => el.style.setProperty('--c', VARS[i])));
  let size = '', shape = '', mapHeight = 0;
  function resize() {
    const r = stage.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const now = [r.width, r.height, devicePixelRatio, quality].join();
    if (now === size) return;
    size = now;
    W = r.width; H = r.height;
    dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(6e6 / (W * H))) * quality;
    view.width = Math.round(W * dpr); view.height = Math.round(H * dpr);
    if (shape === `${W},${H}`) return draw();        // only the resolution changed
    shape = `${W},${H}`;
    const compact = W < 700 || (W < 1000 && H > W * 0.9), gap = compact ? W * 0.295 : Math.min(W * 0.19, 300);
    stage.classList.toggle('compact', compact);
    laneX = [-1, 0, 1].map(i => W * (compact ? 0.505 : 0.525) + i * gap);
    R = Math.min(gap * 0.35, H * 0.095, 100);
    laneButtons.forEach((b, i) => { b.style.width = `${gap}px`; b.style.transform = `translateX(${laneX[i] - gap / 2}px)`; });
    stage.style.setProperty('--mid', `${laneX[1].toFixed(1)}px`);
    mapHeight = $('map').offsetHeight;
    paintStreet(game.street); layBeads();
    looks.forEach((l, i) => { l.size = R * 0.84 * game.race.drops[i].mass ** 0.42; });
    pose(0); label(); draw();
  }

  // ---------- sound ----------
  let ac = null, rain = null, soundOn = load(SOUND_KEY) !== '0';
  function audio() {
    if (!soundOn) return null;
    try {
      ac ??= new AudioContext();
      if (ac.state === 'suspended') ac.resume();
    } catch { return null; }
    return ac;
  }
  function tone(from, to, dur, type, vol, delay = 0) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  function hiss(a, dur) {
    const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate), data = buffer.getChannelData(0);
    data.forEach((_, i) => { data[i] = Math.random() * 2 - 1; });
    const source = a.createBufferSource(); source.buffer = buffer;
    return source;
  }
  // steady rain while a race is on, muffled as a close finish slows down
  function setRain(on) {
    if (!on) { rain?.source.stop(); rain = null; return; }
    const a = audio(); if (!a || rain) return;
    const source = hiss(a, 3), filter = a.createBiquadFilter(), g = a.createGain();
    source.loop = true; filter.type = 'lowpass'; filter.frequency.value = 1500; g.gain.value = 0.014;
    source.connect(filter).connect(g).connect(a.destination); source.start();
    rain = { source, filter, muffled: false };
  }
  function muffle(on) {
    if (!rain || rain.muffled === on) return;
    rain.muffled = on;
    rain.filter.frequency.setTargetAtTime(on ? 380 : 1500, ac.currentTime, 0.08);
  }
  function splash() {
    const a = audio(); if (!a) return;
    const t = a.currentTime, source = hiss(a, 0.35), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'bandpass'; f.Q.value = 0.7; f.frequency.setValueAtTime(2600, t); f.frequency.exponentialRampToValueAtTime(500, t + 0.35);
    g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    source.connect(f).connect(g).connect(a.destination); source.start(t);
  }
  const chord = (notes, gap, vol) => notes.forEach((f, i) => tone(f, f, 0.6, 'triangle', vol, i * gap));
  const sfx = {
    eat(lane, water) { const f = [430, 540, 680][lane] * (1.25 - water); tone(f, f * 1.9, 0.07, 'sine', 0.05 + water * 0.2); },
    call(lane) { const f = [523, 659, 784][lane]; tone(f, f, 0.35, 'triangle', 0.13); tone(f * 1.5, f * 1.5, 0.5, 'sine', 0.09, 0.09); },
    land(first) { if (first) splash(); tone(first ? 260 : 210, 90, 0.18, 'sine', first ? 0.25 : 0.1); },
    right() { chord([523, 659, 784, 1047], 0.08, 0.1); },
    wrong() { tone(294, 277, 0.35, 'triangle', 0.09, 0.05); tone(220, 196, 0.6, 'triangle', 0.1, 0.24); },
    over() { chord([392, 523, 659, 784], 0.13, 0.09); }
  };

  // ---------- game flow ----------
  const WAIT = 1.7, RESULT = 3, SKIP = 0.7, FADE = 0.28;     // seconds
  const HAIR = 0.04;                               // a win by less than this is "by a hair"
  let state = 'ready', phase = 'wait', clock = 0;  // phase: wait, race, result, then out to the next street
  let best = Number(load(BEST_KEY)) || 0, shown = 0, overAt = 0;
  let time = 0, rate = 1, fade = 1, ring = 0, spray = [];
  let game = newGame();

  function begin() {
    if (state === 'over' && performance.now() - overAt < 500) return;
    if (state === 'paused') return resume();
    if (state === 'over') { game = newGame(); openStreet(); }
    shown = 0; clock = 0;
    resume();
  }
  function openStreet() {
    phase = 'wait'; clock = 0; rate = 1; cam = 0; ring = 0; spray = [];
    looks.forEach(l => Object.assign(l, { size: R * 0.84, stretch: 1, landed: 0, gulp: 0 }));
    $('verdict').classList.remove('show');
    paintStreet(game.street); layBeads(); hud();
  }
  function resume() {
    state = 'playing';
    $('panel').hidden = true;
    setRain(true); hud();
  }
  function openPanel(section, text) {
    for (const id of ['intro', 'paused', 'report']) $(id).hidden = id !== section;
    $('go').textContent = text;
    $('panel').hidden = false;
    setRain(false); hud();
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
    shown = game.score;
    $('rRecord').hidden = !record;
    $('rScore').textContent = game.score;
    $('rRight').textContent = `${game.right} of ${RACES}`;
    $('rCall').textContent = game.bestCall;
    $('rRun').textContent = game.longest;
    $('verdict').classList.remove('show');
    openPanel('report', 'Play again');
    sfx.over();
  }
  function call(lane) {
    if (state !== 'playing' || (phase !== 'wait' && phase !== 'race') || !callWinner(game, lane)) return;
    ring = 0.01;
    const label = paid[lane];
    label.textContent = game.call.value;
    label.classList.remove('show'); void label.offsetWidth; label.classList.add('show');
    sfx.call(lane); hud();
  }
  const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
  function announce(run) {
    const { winner, right, points, called } = game.result, close = game.course.margin < HAIR ? ' by a hair' : '';
    const wins = `${NAMES[winner]} wins${close}`;
    $('verdict').style.setProperty('--c', VARS[winner]);
    $('vBig').textContent = right ? `+${points}` : wins;
    $('vSmall').textContent = right ? wins : `${called ? `You called ${NAMES[game.call.lane]}` : 'You didn’t call'}${run > 1 ? `, so your run of ${COUNT[run].toLowerCase()} ends` : ''}`;
    $('verdict').classList.toggle('won', right);
    $('verdict').classList.add('show');
    if (right) sfx.right(); else sfx.wrong();
  }
  function land({ lane, first }) {
    sfx.land(first);
    const x = path(lane, START + LENGTH), y = (START + LENGTH - cam) * H;
    for (let i = 0; i < (first ? 26 : 10); i++) {
      const angle = Math.PI * (0.12 + 0.76 * Math.random()), speed = H * (0.25 + Math.random() * 0.55) * (first ? 1 : 0.6);
      spray.push({ x: x + (Math.random() - 0.5) * R, y: y - 4, vx: Math.cos(angle) * speed, vy: -Math.sin(angle) * speed, floor: y + H * 0.05 * Math.random(), r: 0.03 + Math.random() * 0.075, seed: Math.random(), lane, life: 0.9 });
    }
    if (!first) return;
    const run = game.streak;
    settle(game);
    phase = 'result'; clock = 0;
    announce(run); hud();
  }
  // Two drops nearly level just above the sill: slow the last moment down.
  function pace() {
    if (phase !== 'race') return 1;
    const [first, second] = game.race.drops.map(d => d.y).sort((a, b) => b - a);
    return LENGTH - first < 0.2 && first - second < 0.075 ? 0.3 : 1;
  }
  let owed = 0;
  function advance(dt) {
    clock += dt;
    if (phase === 'wait') {
      fade = Math.min(1, fade + dt / FADE);
      if (clock > WAIT) { phase = 'race'; clock = 0; owed = 0; }
      return;
    }
    if (phase === 'out') {
      fade = Math.max(0, fade - dt / FADE);
      if (!fade) { nextStreet(game); openStreet(); }
      return;
    }
    rate = lerp(rate, pace(), 1 - Math.exp(-dt * 9));
    muffle(rate < 0.7);
    run(dt * rate);
    if (phase === 'result' && clock > RESULT) moveOn();
  }
  function run(dt) {
    for (owed += dt; owed >= STEP; owed -= STEP) {
      for (const e of stepRace(game.race)) {
        if (e.type === 'land') land(e);
        else { looks[e.lane].gulp = 1; sfx.eat(e.lane, e.bead.water); }
      }
    }
  }
  function moveOn() {
    if (game.over) finish();
    else phase = 'out';
  }
  // A tap or a key during the result goes straight to the next street.
  function skip() {
    if (state !== 'playing' || phase !== 'result' || clock < SKIP) return false;
    moveOn();
    return true;
  }

  // ---------- instruments ----------
  const calledName = document.createElement('i');
  $('cCalled').append('You called ', calledName, ' at ', document.createElement('span'));
  function hud() {
    const { call: made, streak, street, race } = game, idle = state !== 'playing' || phase === 'result' || phase === 'out';
    stage.classList.toggle('called', Boolean(made));
    stage.classList.toggle('idle', idle);
    stage.classList.toggle('tags', state === 'ready' || (state === 'playing' && phase === 'wait'));
    const settled = Boolean(game.result);
    $('cCalled').hidden = !made; $('cPays').hidden = !made || settled;
    $('worthNote').parentElement.hidden = settled;
    if (made) {
      calledName.textContent = NAMES[made.lane]; calledName.style.setProperty('--c', VARS[made.lane]);
      $('cCalled').lastChild.textContent = made.value;
      $('cPays').textContent = `Pays ${made.pays} if it wins`;
    }
    $('cStreak').hidden = settled || streakMult(streak) === 1;
    $('cStreak').textContent = `${COUNT[streak]} right in a row ×${streakMult(streak)}`;
    $('street').textContent = `Street ${street + 1} of ${RACES}`;
    $('worthNote').textContent = made ? 'if you called now' : 'if you call now';
    dots.forEach((el, i) => el.classList.toggle('called', made?.lane === i));
    $('best').textContent = best;
    $('snd').textContent = soundOn ? 'Sound on' : 'Sound off';
    $('snd').setAttribute('aria-pressed', String(soundOn));
    write($('worth'), String(callValue(leadOf(race))));
  }
  // The parts that move every frame.
  function label() {
    write($('worth'), String(callValue(leadOf(game.race))));
    write($('score'), String(Math.round(shown)));
    looks.forEach((l, i) => {
      const left = laneX[i] - parseFloat(laneButtons[i].style.width) / 2;
      tags[i].style.transform = `translate(${(l.x - left - l.draw * 0.98 - 10).toFixed(1)}px, ${(l.y - l.draw * 1.02).toFixed(1)}px)`;
      paid[i].style.transform = `translate(${(l.x - left).toFixed(1)}px, ${(l.y - l.draw * (2.1 * l.stretch + 0.6)).toFixed(1)}px) translateX(-50%)`;
      // a hair apart sideways, so two drops that are level never hide each other
      dots[i].style.transform = `translate(${(i - 1) * (mapHeight > 420 ? 5 : 3)}px, ${(game.race.drops[i].y / LENGTH * mapHeight).toFixed(1)}px)`;
    });
  }

  // ---------- main loop ----------
  let last = 0, slowFrames = 0, frames = 0;
  // If frames keep arriving late, draw the glass at a lower resolution. The text is not part of it and stays sharp.
  function watchSpeed(gap) {
    if (gap > 250) return;                         // a hitch or a hidden tab, not a slow device
    frames++; slowFrames += Number(gap > 21);
    if (frames < 60) return;
    if (slowFrames > 30 && quality > 0.6) { quality = Math.max(0.6, quality * 0.8); resize(); }
    frames = slowFrames = 0;
  }
  function frame(now) {
    const gap = now - last, dt = clamp(gap / 1000, 0, 0.05);
    last = now;
    if (state === 'playing') watchSpeed(gap);
    if (state !== 'paused') {
      time += dt;
      if (state === 'playing') advance(dt);
      if (state === 'over') run(dt);               // the last drops still come down behind the report
      const target = cameraAt(leadOf(game.race));
      cam += (target - cam) * (1 - Math.exp(-dt * 10));
      if (ring) ring = Math.min(1, ring + dt * 5);
      if (shown !== game.score) shown = Math.abs(game.score - shown) < 1 ? game.score : lerp(shown, game.score, Math.min(1, dt * 9));
      for (const s of spray) { s.life -= dt; s.vy += H * 2.2 * dt; s.x += s.vx * dt; s.y += s.vy * dt; if (s.y > s.floor) Object.assign(s, { y: s.floor, vx: 0, vy: 0 }); }
      spray = spray.filter(s => s.life > 0);
      pose(dt); label();
    }
    draw();
    requestAnimationFrame(frame);
  }

  // ---------- input ----------
  laneButtons.forEach((b, i) => b.addEventListener('click', e => {
    if (e.detail) b.blur();                        // after a tap or a click, Space should not press this lane again
    if (!skip()) call(i);
  }));
  view.addEventListener('click', () => skip());
  $('go').addEventListener('click', begin);
  $('snd').addEventListener('click', () => {
    soundOn = !soundOn; save(SOUND_KEY, soundOn ? '1' : '0');
    setRain(soundOn && state === 'playing'); if (soundOn) sfx.call(1);
    hud(); $('snd').blur();
  });
  window.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' || e.key.toLowerCase() === 'p') { if (state === 'paused') resume(); else pause(); return; }
    if (['1', '2', '3'].includes(e.key)) { call(Number(e.key) - 1); return; }
    if ((e.key === ' ' || e.key === 'Enter') && state !== 'off' && !e.target.closest('a, button')) {
      e.preventDefault();
      if (state === 'playing') skip(); else begin();
    }
  });
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  // ---------- boot ----------
  function noGraphics() {
    state = 'off'; kit = null;
    $('intro').querySelector('.lead').textContent = 'This game needs WebGL 2, and this browser has it turned off.';
    for (const p of $('intro').querySelectorAll('.body, .keys')) p.hidden = true;
    openPanel('intro', ''); $('go').hidden = true;
  }
  function start() {
    try {
      if (!gl) throw new Error('WebGL 2 unavailable');
      setUp();
    } catch (err) { console.error(err); noGraphics(); return; }
    size = ''; resize();
  }
  view.addEventListener('webglcontextlost', e => { e.preventDefault(); kit = null; pause(); });
  view.addEventListener('webglcontextrestored', start);

  start();
  hud();
  new ResizeObserver(resize).observe(stage);
  requestAnimationFrame(frame);
})();
