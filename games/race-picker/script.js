(() => {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- rules and race ----------
  // Each drop starts at its own height and slides at one steady speed. Distances are shares of the whole run,
  // so every screen size shows the same race. A drop's `left` is how far its tip still has to go.
  const LANES = 3, RACES = 8;
  const NEAREST = 0.45, APART = 0.13;            // the lowest a drop can start, and the least the heights differ
  const QUICKEST = 5, SLOWEST = 7;               // seconds for the winner to land
  const TOP = 100, BOTTOM = 20;                  // what a call pays at the start, and as the winner lands

  // It holds its value at first, then falls away, so a moment spent watching is worth it.
  const callValue = share => Math.round((TOP - (TOP - BOTTOM) * clamp(share, 0, 1) ** 1.5) / 5) * 5;
  const streakMult = streak => 1 + 0.25 * clamp(streak - 1, 0, 4);

  function shuffled(list, rand) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
  // Landing times come first, then each drop gets the speed its distance needs. So a high, fast drop and a
  // low, slow one are equally likely to win, and only the eye can tell. The gaps shrink street by street.
  function makeRace(street, rand = Math.random) {
    const k = street / (RACES - 1), first = lerp(QUICKEST, SLOWEST, rand());
    const margin = lerp(1, 0.12, k) + rand() * lerp(0.5, 0.2, k);
    const times = shuffled([first, first + margin, first + margin + rand() * 0.8], rand);
    // three heights at random, never closer together than APART
    const room = 1 - NEAREST - APART * (LANES - 1);
    const spots = times.map(() => rand() * room).sort((a, b) => a - b).map((at, i) => NEAREST + at + i * APART);
    const drops = shuffled(spots, rand).map((from, i) => ({ from, left: from, time: times[i], speed: from / times[i], done: false }));
    return { t: 0, first, margin, drops, order: [] };
  }
  // How much of the race has gone, from 0 to 1 as the winner lands.
  const shareOf = race => race.t / race.first;
  // Moves the race on and returns the lanes that landed, soonest first.
  function runRace(race, dt) {
    race.t += dt;
    const landed = [];
    race.drops.forEach((d, lane) => {
      if (d.done) return;
      d.left = Math.max(0, d.from - d.speed * race.t);
      if (race.t >= d.time) { d.left = 0; d.done = true; landed.push(lane); }
    });
    landed.sort((a, b) => race.drops[a].time - race.drops[b].time);
    race.order.push(...landed);
    return landed;
  }

  function newGame(rand = Math.random) {
    const game = { rand, street: -1, score: 0, streak: 0, right: 0, longest: 0, bestCall: 0, call: null, result: null, over: false };
    nextStreet(game);
    return game;
  }
  function nextStreet(game) {
    game.street++;
    game.race = makeRace(game.street, game.rand);
    game.call = game.result = null;
  }
  // Calls open once the drops move, and the first one is final. Returns whether it counted.
  function callWinner(game, lane) {
    if (game.call || !game.race.t || game.race.order.length) return false;
    const value = callValue(shareOf(game.race)), mult = streakMult(game.streak);
    game.call = { lane, value, mult, pays: Math.round(value * mult) };
    return true;
  }
  function settle(game) {
    const { call, race } = game, winner = race.order[0], right = call?.lane === winner, points = right ? call.pays : 0;
    game.score += points;
    game.streak = right ? game.streak + 1 : 0;
    game.right += Number(right);
    game.longest = Math.max(game.longest, game.streak);
    game.bestCall = Math.max(game.bestCall, points);
    game.result = { winner, right, points, called: Boolean(call) };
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
  let runTop = 0, sill = 0;                       // where the highest start and the sill are, in CSS px
  const SILL_AT = 0.83;                           // the sill's place in the view
  const phases = COLORS.map((_, i) => i * 2.1);    // so no two trails bend alike
  const tipAt = left => sill - left * (sill - runTop);
  // A drop's path bends a little. The shader draws the wet streak along this same line.
  const path = (lane, y) => laneX[lane] + R * (0.12 * Math.sin(y * 7.6 + phases[lane]) + 0.04 * Math.sin(y * 17 + phases[lane] * 1.7));

  // ---------- the wet window ----------
  const COMMON = `#version 300 es
    precision highp float;
    uniform vec2 uSize, uPixels;                  // the stage in CSS px, and the canvas in real ones
    uniform float uR, uSill;
    uniform float uLaneX[3], uPhase[3], uLand[3]; // uLand: seconds since each drop landed
    uniform vec4 uDrop[3];                        // middle x and y, size in px, and how far it has settled on the sill
    uniform vec2 uWob[3];                         // how wide and how tall the wobble makes it right now
    uniform vec3 uColor[3], uTint[3];             // a drop's color, and the light it gives off
    uniform sampler2D uSoft, uFar;                // the street outside: out of focus, and further out of focus
    const vec3 WHITE = vec3(0.92, 0.95, 1.0);
    float path(int i, float y) { return uLaneX[i] + uR * (0.12 * sin(y * 7.6 + uPhase[i]) + 0.04 * sin(y * 17.0 + uPhase[i] * 1.7)); }
    float join(float a, float b, float k) { float t = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, t) - k * t * (1.0 - t); }
    // a point as the drop sees it, in units of its size. The drop bends along its path, so its shoulder stays in its streak.
    vec2 local(int i, vec2 p) {
      vec4 d = uDrop[i];
      float x = mix(d.x, path(i, p.y / uSize.y), smoothstep(0.0, 1.2, (d.y - p.y) / d.z));
      return vec2(p.x - x, p.y - d.y) / d.z / uWob[i];
    }
    // distance to a drop's outline: round, with a wide shoulder running up into its streak, then a puddle once it settles
    float outline(int i, vec2 q) {
      vec2 p = q - vec2(0.0, 0.50);
      float puddle = -join(0.80 - length(p * vec2(0.50, 0.92)), -p.y, 0.16);
      float body = mix(length(q) - 0.98, puddle, clamp(uDrop[i].w, 0.0, 1.0));
      float shoulder = length(vec2(q.x, max(q.y, 0.0))) - 0.25 * exp(-uLand[i] * 5.0) + 0.05 * smoothstep(0.0, 0.5, uLand[i]);
      return join(body, shoulder, 0.95 * exp(-uLand[i] * 4.0) + 0.02);
    }`;
  const FULL = `#version 300 es
    void main() { gl_Position = vec4(vec2(gl_VertexID % 2 * 4 - 1, gl_VertexID / 2 * 4 - 1), 0, 1); }`;
  const CORNER = 'vec2 corner = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0;';
  const PLACE = 'vec2 place(vec2 q) { return vec2(q.x / uSize.x * 2.0 - 1.0, 1.0 - q.y / uSize.y * 2.0); }';

  // Pass 1: the street behind the glass, the mist on it, the wet streaks wiped through the mist, and the sill.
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
      float y = q.y / uSize.y, wiped = 0.0, line = 0.0;
      vec3 clear = texture(uSoft, q / uSize).rgb, glow = vec3(0);
      vec3 mist = texture(uFar, q / uSize).rgb * 0.95 + vec3(0.022, 0.023, 0.036) * (0.7 + 0.6 * noise(q / 70.0));
      mist += vec3(0.020, 0.024, 0.036) * (0.8 + 0.4 * noise(q / 22.0));
      for (int i = 0; i < 3; i++) {                // a clean streak above each drop, slowly misting over again
        vec4 d = uDrop[i];
        float off = q.x - path(i, y), up = (d.y - q.y) / d.z, far = length((q - d.xy) / d.z * vec2(1.0, 0.85));
        float from = mix(0.9, 0.0, clamp(d.w, 0.0, 1.0)), above = smoothstep(from, from + 0.5, up), fresh = exp(-max(up - 1.2, 0.0) / 6.0);
        float width = uR * (0.17 + 0.10 * exp(-max(up - 1.0, 0.0) / 1.6) + 0.018 * sin(y * 37.0 + uPhase[i]));
        float inside = smoothstep(width + 1.5, width - 1.5, abs(off)) * above;
        wiped = max(wiped, inside * (0.15 + 0.75 * fresh));
        line += exp(-pow((abs(off) - width) / 1.4, 2.0)) * above * (0.25 + 0.75 * fresh) * (off < 0.0 ? -1.0 : 0.9);
        glow += uTint[i] * (inside * (0.09 + 0.62 * fresh) + 0.20 * exp(-abs(off) / (0.6 * uR)) * above * fresh + 0.42 * exp(-far * 1.15));
      }
      vec3 c = mix(mix(clear, mist, 0.80), clear * 1.25, wiped);
      c = c * (1.0 - 0.42 * abs(line)) + WHITE * 0.10 * max(line, 0.0) + glow;
      for (int i = 0; i < 3; i++) {                // each drop shades the glass under it, but not its own streak
        if (abs(q.x - uDrop[i].x) > uDrop[i].z * 3.4) continue;
        vec2 l = local(i, q - uDrop[i].z * vec2(0.09, 0.15));
        c *= 1.0 - 0.55 * smoothstep(0.22, -0.12, outline(i, l)) * smoothstep(-1.7, -0.6, l.y);
      }
      if (q.y > uSill) {                           // a wet sill, reflecting whatever is close to it
        float deep = q.y - uSill;
        c = mix(vec3(0.052, 0.050, 0.074), vec3(0.018, 0.018, 0.028), smoothstep(0.0, uSize.y * 0.16, deep));
        c += vec3(0.34, 0.34, 0.42) * smoothstep(3.0, 1.5, deep) - vec3(0.022) * smoothstep(1.5, 0.0, abs(deep - 13.0));
        for (int i = 0; i < 3; i++) {
          float side = (q.x - uDrop[i].x) / uR, close = exp(-max(uSill - uDrop[i].y - uR, 0.0) / (1.8 * uR)), t = uLand[i];
          c += uTint[i] * close * (exp(-side * side * 0.7) * exp(-deep / (1.1 * uR)) * 0.9 + 1.4 * exp(-abs(side) * 0.8) * smoothstep(3.5, 1.0, deep));
          if (t <= 0.0) continue;                  // rings spread over it from a landing
          float at = length(vec2(side, deep / uR * 3.4)), r = 1.0 + t * 3.4;
          float rings = exp(-pow((at - r) / 0.13, 2.0)) + 0.6 * exp(-pow((at - r * 0.68) / 0.10, 2.0)) + 0.35 * exp(-pow((at - r * 0.42) / 0.08, 2.0));
          c += (uTint[i] + WHITE * 0.12) * rings * exp(-t * 1.9) * smoothstep(1.5, 5.0, deep);
        }
      }
      c *= 1.0 - 0.65 * pow(length((q / uSize - 0.5) * vec2(1.0, 0.9)) * 1.35, 3.0);
      color = vec4(c * uFade + (hash(px) - 0.5) * 0.016, 1);
    }`;

  // Pass 2: small beads: rain sitting on the glass, beads a drop leaves in its streak, and spray from a landing. Rain and
  // streak beads never change, so the graphics chip works out which are wiped away and which have been left so far.
  const BEAD_V = `${COMMON}
    layout(location = 0) in vec4 aBead;            // x, y, size, seed
    layout(location = 1) in vec2 aKind;            // -1 for rain, a lane for spray, or a lane + 10 for its streak; and its strength
    out vec2 vAt; flat out vec4 vLook; flat out vec3 vLight;
    ${PLACE}
    void main() {
      ${CORNER}
      int kind = int(aKind.x), lane = kind % 10;
      vec2 at = aBead.xy, tall = vec2(1.0, 1.12); float r = aBead.z * uR, strength = aKind.y;
      if (kind < 0) {
        at *= uSize;
        for (int i = 0; i < 3; i++) if (abs(at.x - path(i, aBead.y)) < uR * 0.36 + r && at.y < uDrop[i].y) r = 0.0;
        if (at.y + r > uSill) r = 0.0;
      } else if (kind >= 10) {                     // long when the drop lets go of it, then it draws itself round
        at = vec2(path(lane, aBead.y) + aBead.x * uR, aBead.y * uSize.y);
        float age = (uDrop[lane].y - 1.30 * uDrop[lane].z - at.y) / uR;
        if (at.y + r > uSill - uR) r = 0.0;
        r *= smoothstep(0.0, 0.35, age) * (1.0 - 0.30 * smoothstep(0.0, 10.0, age));
        tall = vec2(1.0 - 0.18 * exp(-age * 2.2), 1.12 + 0.9 * exp(-age * 2.2));
        strength *= 0.45 + 0.55 * exp(-max(age, 0.0) / 7.0);
      }
      vAt = corner * 1.35;
      vLook = vec4(aBead.w * 6.283, fract(aBead.w * 7.31) * 6.283, strength, max(r * uPixels.x / uSize.x, 0.001));
      vec3 night = texture(uFar, at / uSize).rgb;
      vLight = kind < 0 ? night * 1.15 : uColor[lane] * 0.85 + night * 0.25;
      gl_Position = vec4(place(at + vAt * r * tall), 0, 1);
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

  // Pass 3: the three drops, thick and glossy.
  const DROP_V = `${COMMON}
    flat out int vLane; out vec2 vAt;
    ${PLACE}
    void main() {
      ${CORNER}
      vLane = gl_InstanceID;
      vAt = uDrop[vLane].xy + corner * vec2(2.4, 3.6) * uDrop[vLane].z;
      gl_Position = vec4(place(vAt), 0, 1);
    }`;
  const DROP_F = `${COMMON}
    flat in int vLane; in vec2 vAt;
    uniform vec2 uRing;                            // which drop was called, and how far its ring has closed in
    out vec4 color;
    // how far the glossy surface stands off the glass. The shoulder is thinner than the body.
    float height(vec2 q) {
      float r = mix(0.98, 0.25, smoothstep(-0.30, -1.70, q.y)), t = clamp(-outline(vLane, q) / r, 0.0, 1.0);
      return r * sqrt(max(1.0 - pow(1.0 - t, 2.2), 0.0));
    }
    void main() {
      vec2 q = local(vLane, vAt);
      float px = 0.9 * uSize.x / (uPixels.x * uDrop[vLane].z), d = outline(vLane, q), settled = clamp(uDrop[vLane].w, 0.0, 1.0);
      vec3 base = uColor[vLane];
      vec4 result = vec4(0);
      if (int(uRing.x) == vLane) {                 // open at the top, where the streak runs in
        float band = smoothstep(0.011 + px, 0.011, abs(d - mix(0.62, 0.17, uRing.y))) * uRing.y * exp(-uLand[vLane] * 14.0) * smoothstep(-1.7, -0.9, q.y);
        result = vec4(vec3(band), band) * 0.85;
      }
      if (d < px) {
        float e = 0.012;
        vec2 slope = -vec2(height(q + vec2(e, 0)) - height(q - vec2(e, 0)), height(q + vec2(0, e)) - height(q - vec2(0, e))) / (2.0 * e);
        vec2 a = slope * 0.95 / sqrt(1.0 + dot(slope, slope) * 0.9);
        float rim = length(a), up = smoothstep(-0.95, -1.9, q.y);
        // solid color, darker at the edges, with light soaking through underneath
        vec3 c = mix(base * base * 0.55, base, 0.35 + 0.50 * smoothstep(-0.7, 0.9, a.y));
        c *= mix(1.0, 0.40, smoothstep(0.62, 1.0, rim));
        c += base * 0.55 * smoothstep(0.45, 0.80, a.y) * smoothstep(1.0, 0.82, rim);
        c += mix(base, vec3(1), 0.5) * 0.35 * smoothstep(0.80, 0.97, rim) * max(a.x, 0.0);
        // one clean curve of light along the shoulder, a soft sheen around it, and a small glint opposite
        vec2 h = q - vec2(0.0, mix(0.0, 0.30, settled)); h.x *= mix(1.0, 0.62, settled);
        float turn = abs(atan(h.x, -h.y) + mix(1.02, 0.95, settled)), thick = 0.055 * sqrt(1.0 - pow(min(turn / 0.62, 1.0), 2.0)) * mix(1.0, 0.7, settled);
        float curve = length(vec2(length(h) - mix(0.70, 0.62, settled), max(turn - 0.52, 0.0) * 0.7)) - thick;
        c += WHITE * 0.13 * smoothstep(0.75, 0.0, length(q - vec2(-0.34, -0.36))) * (1.0 - settled);
        c = mix(c, vec3(1), smoothstep(0.022, -0.012, curve) * 0.88 * (1.0 - up));
        c = mix(c, vec3(1), 0.75 * up * exp(-pow((a.x + 0.42) / 0.16, 2.0)));
        c += WHITE * 0.30 * smoothstep(0.10, 0.03, length(a - vec2(0.55, 0.38))) * (1.0 - up);
        result = mix(result, vec4(c, 1), smoothstep(px, -px, d) * smoothstep(-2.0, -1.0, q.y));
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
    for (const [i, size, from] of [[0, 4, 0], [1, 2, 16]]) {
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 24, from); gl.vertexAttribDivisor(i, 1);
    }
    return { vao, buffer, count: 0 };
  };
  function setUp() {
    kit = {
      glass: build(FULL, GLASS), bead: build(BEAD_V, BEAD_F), drop: build(DROP_V, DROP_F),
      empty: gl.createVertexArray(), rain: beadArray(), streaks: beadArray(), spray: beadArray(),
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
  function paintStreet(number) {
    if (!kit) return;
    const [top, low] = SKIES[number % SKIES.length], c = document.createElement('canvas'), x = c.getContext('2d');
    const lights = Array.from({ length: W < 700 ? 14 : 28 }, () => ({ x: Math.random(), y: 0.2 + Math.random() * 0.7, r: 12 + Math.random() * 24, a: 0.09 + Math.random() * 0.15, c: ['255,207,138', '255,90,72', '255,233,200', '122,167,255', '255,45,107', '34,220,255', '255,167,38'][Math.floor(Math.random() * 7)] }));
    const w = W * 0.5, h = H * 0.5;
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
  function layRain() {
    if (!kit) return;
    const rows = [], area = W * H, unit = 1 / R;
    // clear of the lanes, so nothing in a drop's way looks as if it might matter
    const add = (count, size, strength) => {
      for (let i = 0; i < count; i++) {
        const x = Math.random();
        if (!laneX.some(at => Math.abs(x * W - at) < R * 1.5)) rows.push([x, Math.random(), size(), Math.random(), -1, strength]);
      }
    };
    add(Math.min(area / 1300, 1400), () => (0.8 + Math.random() * 1.1) * unit, 0.45);
    add(area / 13000, () => 0.05 + Math.random() * Math.random() * 0.12, 0.75);
    add(area / 90000, () => 0.16 + Math.random() * 0.2, 0.75);
    fill(kit.rain, rows, gl.STATIC_DRAW);
    // the beads each drop will leave in its streak on the way down
    const left = [];
    for (let lane = 0; lane < LANES; lane++) {
      for (let y = 0; y < SILL_AT; y += (0.35 + Math.random() * 0.75) * R / H) {
        left.push([(Math.random() - 0.5) * 0.26, y, 0.05 + Math.random() * Math.random() * 0.15, Math.random(), 10 + lane, 1]);
      }
    }
    fill(kit.streaks, left, gl.STATIC_DRAW);
  }

  // What each drop looks like right now, worked out from the race. The clock alone sets where its tip is, and every drop
  // wobbles the same way, so nothing here changes its speed or gives it away.
  const looks = COLORS.map(() => ({ x: 0, y: 0, size: 1, settled: 0, wide: 1, tall: 1, light: 1, landed: 0 }));
  function pose(dt) {
    const { t, drops, order } = game.race, going = 1 - Math.exp(-t * 4);
    drops.forEach((d, i) => {
      const look = looks[i], winner = order[0] === i;
      const landed = look.landed = d.done ? look.landed + dt : 0;
      // a jelly wobble: always a little, more as it sets off, most as it lands
      const slide = Math.sin(time * 4.3 + phases[i]) * (0.021 + 0.014 * going) - 0.05 * going - 0.15 * Math.exp(-t * 2.4) * Math.sin(t * 11);
      look.wide = 1 + slide * Math.exp(-landed * 8) + 0.22 * Math.exp(-landed * 2.9) * Math.sin(landed * 12.5);
      look.tall = 1 / look.wide;
      look.settled = 1 - Math.exp(-landed * 7);
      look.size = R * 0.9;
      look.y = tipAt(d.left) - lerp(0.98, 0.5, look.settled) * look.size * look.tall;
      look.x = path(i, look.y / H);
      look.light = d.done ? 1 + (winner ? 1.5 : 0.5) * Math.exp(-landed * 1.8) + (winner ? 0.35 : 0) : 1;
    });
  }
  function draw() {
    if (!kit || !game) return;
    const values = {
      uSize: [W, H], uPixels: [view.width, view.height], uR: [R], uSill: [sill],
      uLaneX: laneX, uPhase: phases, uFade: [fade],
      uDrop: looks.flatMap(l => [l.x, l.y, l.size, l.settled]), uWob: looks.flatMap(l => [l.wide, l.tall]), uLand: looks.map(l => l.landed),
      uColor: COLORS.flat(), uTint: looks.flatMap((l, i) => COLORS[i].map(v => v ** 1.6 * 0.37 * l.light)),
      uRing: [game.call?.lane ?? -1, ring]
    };
    gl.viewport(0, 0, view.width, view.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, kit.soft);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, kit.far);
    gl.disable(gl.BLEND);
    use(kit.glass, values); gl.bindVertexArray(kit.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (fade < 0.02) return;
    gl.enable(gl.BLEND);
    use(kit.bead, values);
    fill(kit.spray, spray.map(s => [s.x, s.y, s.r, s.seed, s.lane, clamp(s.life * 3, 0, 1)]), gl.DYNAMIC_DRAW);
    for (const set of [kit.rain, kit.streaks, kit.spray]) { gl.bindVertexArray(set.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, set.count); }
    use(kit.drop, values); gl.bindVertexArray(kit.empty); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, LANES);
  }

  // ---------- layout ----------
  const laneButtons = [...$('lanes').children], tags = laneButtons.map(b => b.querySelector('.tag')), paid = laneButtons.map(b => b.querySelector('.paid'));
  laneButtons.forEach((el, i) => el.style.setProperty('--c', VARS[i]));
  let size = '', shape = '';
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
    R = Math.min(gap * 0.35, H * 0.068, 80);
    sill = H * SILL_AT; runTop = R * 3.15 + (compact ? $('hud').offsetHeight * 0.62 : 0);
    laneButtons.forEach((b, i) => { b.style.width = `${gap}px`; b.style.transform = `translateX(${laneX[i] - gap / 2}px)`; });
    stage.style.setProperty('--mid', `${laneX[1].toFixed(1)}px`);
    stage.style.setProperty('--sill', `${sill.toFixed(1)}px`);
    paintStreet(game.street); layRain();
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
  // steady rain while a race is on
  function setRain(on) {
    if (!on) { rain?.stop(); rain = null; return; }
    const a = audio(); if (!a || rain) return;
    const filter = a.createBiquadFilter(), g = a.createGain();
    rain = hiss(a, 3); rain.loop = true; filter.type = 'lowpass'; filter.frequency.value = 1500; g.gain.value = 0.014;
    rain.connect(filter).connect(g).connect(a.destination); rain.start();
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
    go() { tone(620, 1180, 0.08, 'sine', 0.12); },
    call(lane) { const f = [523, 659, 784][lane]; tone(f, f, 0.35, 'triangle', 0.13); tone(f * 1.5, f * 1.5, 0.5, 'sine', 0.09, 0.09); },
    land(first) { if (first) splash(); tone(first ? 260 : 210, 90, 0.18, 'sine', first ? 0.25 : 0.1); },
    right() { chord([523, 659, 784, 1047], 0.08, 0.1); },
    wrong() { tone(294, 277, 0.35, 'triangle', 0.09, 0.05); tone(220, 196, 0.6, 'triangle', 0.1, 0.24); },
    over() { chord([392, 523, 659, 784], 0.13, 0.09); }
  };

  // ---------- game flow ----------
  const WAIT = 1.6, RESULT = 3, SKIP = 0.7, FADE = 0.28;     // seconds
  const HAIR = 0.2;                                // a win by less than this many seconds is "by a hair"
  let state = 'ready', phase = 'wait', clock = 0;  // phase: wait, race, result, then out to the next street
  let best = Number(load(BEST_KEY)) || 0, shown = 0, overAt = 0;
  let time = 0, fade = 1, ring = 0, spray = [];
  let game = newGame();

  function begin() {
    if (state === 'over' && performance.now() - overAt < 500) return;
    if (state === 'paused') return resume();
    game = newGame(); shown = 0; fade = 0;
    openStreet(); resume();
  }
  function openStreet() {
    phase = 'wait'; clock = 0; ring = 0; spray = [];
    looks.forEach(l => { l.landed = 0; });
    $('verdict').classList.remove('show');
    paintStreet(game.street); layRain(); hud();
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
    if (state !== 'playing' || phase !== 'race' || !callWinner(game, lane)) return;
    ring = 0.01;
    const label = paid[lane];
    label.textContent = game.call.value;
    label.classList.remove('show'); void label.offsetWidth; label.classList.add('show');
    sfx.call(lane); hud();
  }
  const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
  function announce(run) {
    const { winner, right, points, called } = game.result, close = game.race.margin < HAIR ? ' by a hair' : '';
    const wins = `${NAMES[winner]} wins${close}`;
    $('verdict').style.setProperty('--c', VARS[winner]);
    $('vBig').textContent = right ? `+${points}` : wins;
    $('vSmall').textContent = right ? wins : `${called ? `You called ${NAMES[game.call.lane]}` : 'You didn’t call'}${run > 1 ? `, so your run of ${COUNT[run].toLowerCase()} ends` : ''}`;
    $('verdict').classList.toggle('won', right);
    $('verdict').classList.add('show');
    if (right) sfx.right(); else sfx.wrong();
  }
  function land(lane) {
    const first = lane === game.race.order[0], x = path(lane, SILL_AT), y = sill;
    sfx.land(first);
    for (let i = 0; i < (first ? 18 : 9); i++) {
      const angle = Math.PI * (0.12 + 0.76 * Math.random()), speed = H * (0.25 + Math.random() * 0.55) * (first ? 1 : 0.6);
      spray.push({ x: x + (Math.random() - 0.5) * R, y: y - 4, vx: Math.cos(angle) * speed, vy: -Math.sin(angle) * speed, floor: y + H * 0.05 * Math.random(), r: 0.03 + Math.random() * 0.075, seed: Math.random(), lane, life: 0.9 });
    }
    if (!first) return;
    const before = game.streak;
    settle(game);
    phase = 'result'; clock = 0;
    announce(before); hud();
  }
  function advance(dt) {
    clock += dt;
    if (phase === 'wait') {
      fade = Math.min(1, fade + dt / FADE);
      if (clock > WAIT) { phase = 'race'; clock = 0; sfx.go(); run(0.001); hud(); }
      return;
    }
    if (phase === 'out') {
      fade = Math.max(0, fade - dt / FADE);
      if (!fade) { nextStreet(game); openStreet(); }
      return;
    }
    run(dt);
    if (phase === 'result' && clock > RESULT) moveOn();
  }
  function run(dt) { runRace(game.race, dt).forEach(land); }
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
    const { call: made, streak, street } = game, idle = state !== 'playing' || phase !== 'race';
    stage.classList.toggle('called', Boolean(made));
    stage.classList.toggle('idle', idle);
    stage.classList.toggle('tags', state === 'ready' || (state === 'playing' && phase === 'wait'));
    const settled = Boolean(game.result);
    $('cCalled').hidden = !made; $('cPays').hidden = !made || settled;
    $('worthNote').parentElement.hidden = settled || phase === 'wait';
    if (made) {
      calledName.textContent = NAMES[made.lane]; calledName.style.setProperty('--c', VARS[made.lane]);
      $('cCalled').lastChild.textContent = made.value;
      $('cPays').textContent = `Pays ${made.pays} if it wins`;
    }
    $('cStreak').hidden = settled || streakMult(streak) === 1;
    $('cStreak').textContent = `${COUNT[streak]} right in a row ×${streakMult(streak)}`;
    $('street').textContent = `Street ${street + 1} of ${RACES}`;
    $('worthNote').textContent = made ? 'if you called now' : 'if you call now';
    $('best').textContent = best;
    $('snd').textContent = soundOn ? 'Sound on' : 'Sound off';
    $('snd').setAttribute('aria-pressed', String(soundOn));
  }
  // The parts that move every frame.
  function label() {
    write($('worth'), String(callValue(shareOf(game.race))));
    write($('score'), String(Math.round(shown)));
    looks.forEach((l, i) => {
      const left = laneX[i] - parseFloat(laneButtons[i].style.width) / 2;
      tags[i].style.transform = `translate(${(l.x - left - l.size * 0.98 - 10).toFixed(1)}px, ${(l.y - l.size * 1.02).toFixed(1)}px)`;
      paid[i].style.transform = `translate(${(l.x - left).toFixed(1)}px, ${(l.y - l.size * 2.75).toFixed(1)}px) translateX(-50%)`;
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
    size = shape = ''; resize();                   // lay everything out again, even if the size is the same
  }
  view.addEventListener('webglcontextlost', e => { e.preventDefault(); kit = null; pause(); });
  view.addEventListener('webglcontextrestored', start);

  // behind the start panel the drops just hang near the top; the first real race is set when you press Start
  game.race.drops.forEach((d, i) => { d.left = [0.93, 1, 0.96][i]; });
  start();
  hud();
  new ResizeObserver(resize).observe(stage);
  requestAnimationFrame(frame);
})();
