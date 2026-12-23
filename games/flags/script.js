(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const stage = $('stage'), view = $('view'), ctx = view.getContext('2d');
  const TAU = Math.PI * 2;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- countries ----------
  // Slugs match the files in flags/. The flags are public domain, in their true proportions,
  // from https://github.com/hampusborgos/country-flags (drawn from Wikimedia Commons).
  const COUNTRIES = [
    'Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Antigua', 'Argentina', 'Armenia', 'Australia',
    'Austria', 'Azerbaijan', 'Bahamas', 'Bahrain', 'Bangladesh', 'Barbados', 'Belarus', 'Belgium', 'Belize',
    'Benin', 'Bhutan', 'Bolivia', 'Bosnia-Herzegovina', 'Botswana', 'Brazil', 'Brunei', 'Bulgaria',
    'Burkina-Faso', 'Burundi', 'Cabo-Verde', 'Cambodia', 'Cameroon', 'Canada', 'Central-African-Republic',
    'Chad', 'Chile', 'China', 'Colombia', 'Comoros', 'Congo-Democratic-Republic-of', 'Congo', 'Costa-Rica',
    'Cote-d-Ivoire', 'Croatia', 'Cuba', 'Cyprus', 'Czech-Republic', 'Denmark', 'Djibouti', 'Dominica',
    'Dominican-Republic', 'Ecuador', 'Egypt', 'El-Salvador', 'Equatorial-Guinea', 'Eritrea', 'Estonia',
    'Eswatini', 'Ethiopia', 'Fiji', 'Finland', 'France', 'Gabon', 'Gambia', 'Georgia', 'Germany', 'Ghana',
    'Greece', 'Grenada', 'Guatemala', 'Guinea', 'Guinea-Bissau', 'Guyana', 'Haiti', 'Honduras', 'Hungary',
    'Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy', 'Jamaica', 'Japan', 'Jordan',
    'Kazakhstan', 'Kenya', 'Kiribati', 'Kosovo', 'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon', 'Lesotho',
    'Liberia', 'Libya', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Madagascar', 'Malawi', 'Malaysia',
    'Maldives', 'Mali', 'Malta', 'Marshall-Islands', 'Mauritania', 'Mauritius', 'Mexico', 'Micronesia',
    'Moldova', 'Monaco', 'Mongolia', 'Montenegro', 'Morocco', 'Mozambique', 'Myanmar', 'Namibia', 'Nauru',
    'Nepal', 'Netherlands', 'New-Zealand', 'Nicaragua', 'Niger', 'Nigeria', 'Korea-North', 'North-Macedonia',
    'Norway', 'Oman', 'Pakistan', 'Palau', 'Palestine', 'Panama', 'Papua-New-Guinea', 'Paraguay', 'Peru',
    'Philippines', 'Poland', 'Portugal', 'Qatar', 'Romania', 'Russia', 'Rwanda', 'St-Kitts-Nevis', 'St-Lucia',
    'St-Vincent-the-Grenadines', 'Samoa', 'San-Marino', 'Sao-Tome-and-Principe', 'Saudi-Arabia', 'Senegal',
    'Serbia', 'Seychelles', 'Sierra-Leone', 'Singapore', 'Slovakia', 'Slovenia', 'Solomon-Islands', 'Somalia',
    'South-Africa', 'Korea-South', 'South-Sudan', 'Spain', 'Sri-Lanka', 'Sudan', 'Suriname', 'Sweden',
    'Switzerland', 'Syria', 'Taiwan', 'Tajikistan', 'Tanzania', 'Thailand', 'Timor-Leste', 'Togo', 'Tonga',
    'Trinidad-and-Tobago', 'Tunisia', 'Turkey', 'Turkmenistan', 'Tuvalu', 'Uganda', 'Ukraine',
    'United-Arab-Emirates', 'United-Kingdom', 'United-States-of-America', 'Uruguay', 'Uzbekistan', 'Vanuatu',
    'Vatican-City', 'Venezuela', 'Vietnam', 'Yemen', 'Zambia', 'Zimbabwe'
  ];
  // Slugs whose name on the stamp isn't just the slug with its hyphens turned to spaces
  const NAMES = {
    'Antigua': 'Antigua & Barbuda', 'Bosnia-Herzegovina': 'Bosnia & Herzegovina', 'Congo-Democratic-Republic-of': 'DR Congo',
    'Cote-d-Ivoire': "Côte d'Ivoire", 'Guinea-Bissau': 'Guinea-Bissau', 'Korea-North': 'North Korea', 'Korea-South': 'South Korea',
    'Sao-Tome-and-Principe': 'São Tomé & Príncipe', 'St-Kitts-Nevis': 'St Kitts & Nevis',
    'St-Vincent-the-Grenadines': 'St Vincent & the Grenadines', 'Timor-Leste': 'Timor-Leste',
    'Trinidad-and-Tobago': 'Trinidad & Tobago', 'United-States-of-America': 'United States'
  };
  // Other names people type for them
  const ALIASES = {
    'Cabo-Verde': ['Cape Verde'], 'Congo': ['Republic of the Congo', 'Congo-Brazzaville'],
    'Congo-Democratic-Republic-of': ['Democratic Republic of the Congo', 'DRC', 'Congo-Kinshasa', 'Zaire'],
    'Cote-d-Ivoire': ['Ivory Coast'], 'Czech-Republic': ['Czechia'], 'Eswatini': ['Swaziland'], 'Korea-North': ['DPRK'],
    'Korea-South': ['Republic of Korea'], 'Myanmar': ['Burma'], 'Netherlands': ['Holland'], 'Timor-Leste': ['East Timor'],
    'Turkey': ['Türkiye'], 'United-Arab-Emirates': ['UAE'], 'United-Kingdom': ['UK', 'Great Britain', 'Britain'],
    'United-States-of-America': ['USA', 'US', 'America', 'United States of America'], 'Vatican-City': ['Holy See']
  };
  const nameOf = slug => NAMES[slug] ?? slug.replaceAll('-', ' ');

  // ---------- rules ----------
  const LOOK_MS = 4000;                 // how long the four stamps stay up
  const FRESH = 0.75;                   // how often the missing one is a flag you haven't collected

  const BEST_KEY = 'missing-flag-best', ALBUM_KEY = 'missing-flag-album', MODE_KEY = 'missing-flag-mode', SOUND_KEY = 'missing-flag-sound';
  const load = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
  function savedAlbum() {
    try { return [...new Set(JSON.parse(load(ALBUM_KEY) ?? '[]'))].filter(s => COUNTRIES.includes(s)); } catch { return []; }
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = t => 1 - (1 - t) ** 3;
  const easeInOut = t => t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
  const pick = list => list[Math.floor(Math.random() * list.length)];
  function shuffled(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  }
  // a small seeded generator, so the felt and the tilt of each stamp stay put when the window is resized
  const seeded = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // ---------- state ----------
  let phase = 'idle';                   // idle, deal, look, turn, guess, show, done
  let mode = load(MODE_KEY) === 'hard' ? 'hard' : 'easy';
  let streak = 0, best = Number(load(BEST_KEY)) || 0;
  let album = savedAlbum();             // slugs, in the order you named them
  let arriving = false;                 // the newest one is still on its way down to the shelf
  let page = { cards: [] };             // each card: { slug, tilt, name, gone, mark }
  let answer = null, upcoming = null, lastFour = [];
  let hurry = false, again = false, readyAt = 0;
  let soundOn = load(SOUND_KEY) !== '0';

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
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  function rustle(dur, vol, f0, f1, q, attack = 0.01) {
    const a = audio(); if (!a) return;
    const t = a.currentTime, n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) ch[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource(), bp = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(a.destination); src.start(t);
  }
  const sfx = {
    page() { rustle(0.5, 0.30, 900, 3800, 0.7, 0.16); },
    set() { tone(2300, 1900, 0.05, 'triangle', 0.06); tone(3100, 2600, 0.04, 'triangle', 0.04, 0.05); },
    thump() { tone(150, 48, 0.20, 'sine', 0.5); rustle(0.09, 0.35, 900, 220, 0.6, 0.003); },
    keep() { tone(784, 784, 0.12, 'triangle', 0.07); tone(1175, 1175, 0.24, 'triangle', 0.07, 0.10); },
    wrong() { tone(233, 220, 0.18, 'triangle', 0.09); tone(175, 165, 0.32, 'triangle', 0.09, 0.15); }
  };

  // ---------- light ----------
  // Everything on the desk is painted flat three times (colour, height, finish) and lit once per pixel
  // by a lamp at the top left. The result is an ordinary canvas that the game moves around.
  // Finish: red is gloss, green is metal, blue is how much paper or cloth grain shows.
  const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const grey = v => { const q = Math.round(clamp(v, 0, 1) * 255); return `rgb(${q},${q},${q})`; };
  function sheet(w, h) {
    const layer = () => { const c = canvasOf(w * dpr, h * dpr).getContext('2d'); c.scale(dpr, dpr); return c; };
    return { w, h, colour: layer(), height: layer(), finish: layer() };
  }
  const layersOf = s => [s.colour, s.height, s.finish];
  function paint(s, fills, path) {
    layersOf(s).forEach((c, i) => { c.fillStyle = fills[i]; c.beginPath(); path(c); c.fill(); });
  }
  const VERT = `#version 300 es
  out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=vec2(p.x,1.-p.y); gl_Position=vec4(p*2.-1.,0.,1.); }`;
  const FRAG = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o; uniform sampler2D C,B,F; uniform vec2 R,O; uniform float S; uniform bool K;
  float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  float hh(vec2 u){ return textureLod(B,u,0.).r*S; }
  void main(){
    vec4 a=texture(C,uv); if(a.a<.004){ o=vec4(0.); return; }
    vec2 px=1./R, q=uv*R+O; vec4 g=texture(F,uv); vec3 al=pow(a.rgb,vec3(2.2)); float h=hh(uv), e=.75;
    vec2 d=vec2(hh(uv+vec2(e*px.x,0.))-hh(uv-vec2(e*px.x,0.)),hh(uv+vec2(0.,e*px.y))-hh(uv-vec2(0.,e*px.y)))/(2.*e);
    d+=vec2(vn(q*1.7+vec2(.6,0.))-vn(q*1.7),vn(q*1.7+vec2(40.,40.6))-vn(q*1.7+40.))*g.b*.9;
    vec3 n=normalize(vec3(-d,1.)), L=normalize(vec3(-.50,-.72,.74)), V=vec3(0.,0.,1.);
    float sh=1., j=h21(gl_FragCoord.xy), mx=S*1.02-h; vec2 st=L.xy/L.z;
    if(K&&mx>.5) for(int i=0;i<24;i++){ float t=(float(i)+j)/24., z=mx*t; sh=min(sh,1.-clamp((hh(uv+st*z*px)-h-z)*.9/(.6+z*.16),0.,1.)); }
    float nl=max(dot(n,L),0.), sp=pow(max(dot(n,normalize(L+V)),0.),mix(60.,14.,1.-g.r)*(g.g>.5?.55:1.6));
    vec3 key=vec3(1.86,1.75,1.58), c=al*vec3(.17,.19,.22);
    c+=key*sh*(al*nl*(1.-g.g*.72)+mix(vec3(1.),al*1.5,g.g)*sp*g.r*(g.g>.5?2.1:.9));
    c*=.84; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); c=pow(clamp(c,0.,1.),vec3(1./2.2))+(h21(gl_FragCoord.xy+3.)-.5)*.014;
    o=vec4(clamp(c,0.,1.)*a.a,a.a); }`;
  const glCanvas = canvasOf(4, 4);
  const gl = glCanvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  let lamp = null;
  function setLamp() {
    lamp = null;
    if (!gl || gl.isContextLost()) return;
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(p)); return; }
    lamp = { p, at: Object.fromEntries(['C', 'B', 'F', 'R', 'O', 'S', 'K'].map(n => [n, gl.getUniformLocation(p, n)])) };
  }
  // Without WebGL 2 the flat colours are used as they are: plainer, but the same game.
  function lit(s, { depth, shadows = false, seed = 0 }) {
    const { width, height } = s.colour.canvas;
    if (!lamp || gl.isContextLost() || Math.max(width, height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return s.colour.canvas;
    glCanvas.width = width; glCanvas.height = height;
    gl.viewport(0, 0, width, height); gl.useProgram(lamp.p);
    const made = layersOf(s).map((c, i) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c.canvas);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.uniform1i(lamp.at[['C', 'B', 'F'][i]], i);
      return t;
    });
    gl.uniform2f(lamp.at.R, s.w, s.h); gl.uniform2f(lamp.at.O, seed * 37 % 611, seed * 71 % 487); gl.uniform1f(lamp.at.S, depth); gl.uniform1i(lamp.at.K, Number(shadows));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = canvasOf(width, height); out.getContext('2d').drawImage(glCanvas, 0, 0);
    for (const t of made) gl.deleteTexture(t);
    return out;
  }

  // ---------- layout ----------
  const RATIO = 252 / 304;              // a stamp's height over its width
  let W = 0, H = 0, dpr = 1;
  let L = null;                         // where everything sits, in CSS px
  let art = null;                       // the lit pieces that only change with the size
  let leaf = null, under = null, shelf = null;   // the page you see, the page a turn uncovers, and the desk with your collection on it
  const sprites = new Map();

  function measure() {
    const r = stage.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height); dpr = Math.min(window.devicePixelRatio || 1, 2);
    const wide = W > H * 1.05, tight = wide ? H < 260 : H < 470;   // tight: a phone with its keyboard open
    const squat = wide && H < 440;       // a phone on its side: no room for the shelf of small stamps
    const cols = wide ? 4 : 2, rows = wide ? 1 : 2, bar = tight ? 0 : wide ? squat ? 92 : clamp(H * 0.17, 126, 156) : 188;
    const ring = clamp(Math.min(W * 0.022, H * 0.026), 9, 24), head = ring * 1.7;
    const top = ring * 1.25 + (wide ? 8 : 3), room = H - bar - top - (wide ? 14 : 4), span = cols * 1.082 + 0.07;
    const byWidth = (W - 2 * (wide ? clamp(W * 0.03, 14, 56) : 10)) / span;
    const byHeight = (room - head - (tight ? 0 : 52)) / ((rows * 1.13 + 0.16 + (tight || squat ? 0 : 0.42)) * RATIO);
    const sw = Math.max(60, Math.floor(Math.min(byWidth, byHeight, 640))), sh = Math.round(sw * RATIO);
    const w = Math.round(sw * span), x = Math.round((W - w) / 2), h = Math.round(head + sh * (rows * 1.13 + 0.16));
    const mw = Math.round(sw * (wide ? 0.34 : 0.37)), mh = Math.round(mw * RATIO), pad = sw * 0.09, stepX = mw * 1.13, stepY = mh * 1.2;
    const text = clamp(W * 0.0125, 14, 20), labelAt = Math.max(13, sh * 0.10), first = labelAt + text * 1.35 + Math.max(10, sh * 0.05);
    const lines = tight || squat ? 0 : clamp(Math.floor((room - h - first - mh * 0.1) / stepY), 1, 4), perLine = Math.max(1, Math.floor((w * (wide ? 0.75 : 1) - pad * 1.4) / stepX));
    const low = tight ? 0 : squat ? first - 4 : first + lines * stepY + mh * 0.08, y = Math.round(top + Math.max(0, (room - h - low) / 2));
    const slots = Array.from({ length: lines * perLine }, (_, i) => ({ x: x + pad + mw / 2 + (i % perLine) * stepX, y: y + h + first + mh / 2 + Math.floor(i / perLine) * stepY }));
    const cards = Array.from({ length: 4 }, (_, i) => ({ x: sw * (0.035 + (i % cols + 0.5) * 1.082), y: head + sh * (0.08 + (Math.floor(i / cols) + 0.5) * 1.13), col: i % cols }));
    L = { wide, tight, squat, cols, rows, bar, ring, head, k: sw / 304, sw, sh, mw, mh, slots, perLine, lines, cards, leaf: { x, y, w, h }, low, labelY: y + h + labelAt, pad };
    stage.classList.toggle('tight', tight); stage.classList.toggle('tall', !wide); stage.classList.toggle('squat', squat);
    stage.style.setProperty('--bar', `${bar}px`); stage.style.setProperty('--edge', `${w < 900 ? 24 : x + 4}px`);
    Object.assign($('shelf').style, { left: `${x + pad}px`, top: `${L.labelY}px` });
    $('shelf').hidden = tight;
  }

  // ---------- drawing the stamps ----------
  const INKS = ['#0b4f9c', '#0b6b34', '#8a1a26', '#b3420f', '#5a2d82', '#0d6470'], VALUES = ['20', '35', '50', '75', '1.10', '2.00', '5'];
  const flags = new Map();
  function loadFlag(slug) {
    if (!flags.has(slug)) {
      const img = new Image(); img.src = `flags/${slug}.svg`;
      const ready = img.decode();
      ready.catch(() => flags.delete(slug));       // try again next time
      flags.set(slug, { img, ready });
    }
    return flags.get(slug).ready;
  }
  // the outline of a stamp, centred on 0,0, with half-round bites along each side
  function perforate(c, w, h, across, down) {
    const bite = w / across * 0.29;
    const side = (x, y, dx, dy, len, n) => {
      for (let i = 0; i < n; i++) {
        const p = (i + 0.5) * len / n, X = x + dx * p, Y = y + dy * p, a = Math.atan2(-dy, -dx);
        c.lineTo(X - dx * bite, Y - dy * bite); c.arc(X, Y, bite, a, a + Math.PI, true);
      }
      c.lineTo(x + dx * len, y + dy * len);
    };
    c.moveTo(-w / 2, -h / 2);
    side(-w / 2, -h / 2, 1, 0, w, across); side(w / 2, -h / 2, 0, 1, h, down);
    side(w / 2, h / 2, -1, 0, w, across); side(-w / 2, h / 2, 0, -1, h, down); c.closePath();
  }
  function stampArt(slug, w, named) {
    const key = `${slug}|${w}|${named}`;
    if (sprites.has(key)) return sprites.get(key);
    const h = Math.round(w * RATIO), k = w / 304, small = w < 0.6 * L.sw, n = COUNTRIES.indexOf(slug), s = sheet(w, h);
    for (const c of layersOf(s)) c.translate(w / 2, h / 2);
    paint(s, ['#f7f4ea', grey(1), 'rgb(26,0,40)'], c => perforate(c, w, h, small ? 15 : 21, small ? 12 : 17));
    const c = s.colour, boxW = 270 * k, boxH = 173 * k, { img } = flags.get(slug), r = img.naturalWidth / img.naturalHeight;
    const fw = Math.min(boxW, boxH * r), fh = fw / r, top = -h / 2 + 17 * k, y = top + (boxH - fh) / 2;
    c.drawImage(img, -fw / 2, y, fw, fh);
    if (slug !== 'Nepal') { c.strokeStyle = 'rgba(20,20,20,.30)'; c.lineWidth = Math.max(0.5, 0.7 * k); c.strokeRect(-fw / 2, y, fw, fh); }   // Nepal's isn't a rectangle
    const base = h / 2 - 23 * k, value = VALUES[n * 5 % VALUES.length];
    c.font = `500 ${24 * k}px Jost, sans-serif`; c.textAlign = 'right'; c.fillStyle = INKS[n * 7 % INKS.length];
    const room = boxW - (small ? 0 : c.measureText(value).width + 14 * k);
    if (!small) c.fillText(value, boxW / 2, base);
    if (named) {
      const name = nameOf(slug); c.textAlign = 'left'; c.fillStyle = '#1c2024';
      c.font = `600 ${27 * k}px Jost, sans-serif`;
      c.font = `600 ${27 * k * Math.min(1, room / c.measureText(name).width)}px Jost, sans-serif`;
      c.fillText(name, -boxW / 2, base);
    }
    const out = lit(s, { depth: 3.4, seed: n + 1 });
    sprites.set(key, out);
    return out;
  }
  // lift runs from 0 (flat on the page) to 1 (held well above it); the shadow follows
  function put(c, sprite, x, y, w, tilt = 0, lift = 0) {
    const k = w / 304, h = w * RATIO, s = 1 + lift * 0.10;
    c.save(); c.translate(x, y); c.rotate(tilt); c.scale(s, s);
    c.shadowColor = `rgba(0,0,0,${lerp(0.62, 0.40, lift)})`; c.shadowBlur = (4 + lift * 34) * k * dpr;
    c.shadowOffsetX = (1.6 + lift * 34) * k * dpr; c.shadowOffsetY = (2.6 + lift * 50) * k * dpr;
    c.drawImage(sprite, -w / 2, -h / 2, w, h); c.restore();
  }
  function space(c, x, y, w, strong) {
    const h = w * RATIO, k = w / 304;
    c.save(); c.fillStyle = 'rgba(255,255,255,.03)'; c.fillRect(x - w / 2, y - h / 2, w, h);
    c.strokeStyle = `rgba(255,255,255,${strong ? 0.36 : 0.26})`; c.lineWidth = Math.max(1, 1.6 * k); c.setLineDash([Math.max(2, 2.4 * k), Math.max(3, 5 * k)]); c.strokeRect(x - w / 2, y - h / 2, w, h);
    if (strong) { // the paper hinge that held it
      c.setLineDash([]); c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 3 * k * dpr; c.shadowOffsetY = 1.5 * k * dpr;
      c.fillStyle = '#b9b39c'; c.fillRect(x - 24 * k, y - h / 2 + 22 * k, 48 * k, 28 * k); c.shadowColor = 'transparent'; c.fillStyle = '#d0cab4'; c.fillRect(x - 24 * k, y - h / 2 + 22 * k, 48 * k, 11 * k);
    }
    c.restore();
  }
  // the clear strip that holds a row of stamps in
  function film(c, x, y, w, h) {
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
    c.fillStyle = 'rgba(208,228,240,.09)'; c.fillRect(x, y, w, h);
    const g = c.createLinearGradient(x, y, x + w, y + w * 0.12);
    for (const [at, a] of [[0, 0.05], [0.16, 0.02], [0.24, 0.22], [0.30, 0.03], [0.62, 0.02], [0.76, 0.10], [0.80, 0.34], [0.84, 0.05], [1, 0.02]]) g.addColorStop(at, `rgba(235,245,255,${a})`);
    c.fillStyle = g; c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,.42)'; c.fillRect(x, y, w, 1); c.restore();
  }
  // a round date stamp with wavy lines, worn like a real one
  function postmark(size) {
    const c = canvasOf(size * 1.9 * dpr, size * dpr).getContext('2d'), r = size * 0.46, rnd = seeded(5);
    c.scale(dpr, dpr); c.translate(size * 1.4, size / 2); c.rotate(-0.16);
    c.strokeStyle = c.fillStyle = '#141b38'; c.lineWidth = size * 0.022;
    for (const q of [r, r * 0.66]) { c.beginPath(); c.arc(0, 0, q, 0, TAU); c.stroke(); }
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 ${size * 0.115}px Jost, sans-serif`;
    const around = (text, from, step, flip) => [...text].forEach((ch, i) => { c.save(); c.rotate(from + step * (i - (text.length - 1) / 2)); c.translate(0, (flip ? 1 : -1) * r * 0.83); c.fillText(ch, 0, 0); c.restore(); });
    around('SNACKBOX', 0, 0.30, false); around('FLAG POST', 0, -0.28, true);
    const [day, month, year] = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase().split(' ');
    c.font = `700 ${size * 0.135}px Jost, sans-serif`; c.fillText(`${day} ${month}`, 0, -size * 0.06); c.fillText(year, 0, size * 0.09);
    for (const i of [-2, -1, 0, 1, 2]) { c.beginPath(); for (let x = -size * 1.32; x < -r - size * 0.03; x += 2) c.lineTo(x, i * size * 0.13 + Math.sin(x / size * 15) * size * 0.028); c.stroke(); }
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 420; i++) { c.globalAlpha = rnd() * 0.7; c.beginPath(); c.arc(lerp(-size * 1.4, size * 0.5, rnd()), lerp(-size / 2, size / 2, rnd()), size * 0.012 * rnd() + 0.3, 0, TAU); c.fill(); }
    return c.canvas;
  }
  const markAt = card => ({ x: card.x + L.sw * 0.25, y: card.y - L.sh * 0.20 });
  function putMark(c, card, scale = 1, alpha = 0.85) {
    const { x, y } = markAt(card), h = L.sh * 0.52, w = h * 1.9;
    c.save(); c.globalCompositeOperation = 'multiply'; c.globalAlpha = alpha; c.translate(x, y); c.scale(scale, scale); c.drawImage(art.mark, -w * 0.74, -h / 2, w, h); c.restore();
  }

  // ---------- drawing the desk ----------
  function deskArt() {
    const { leaf: p, low, ring } = L, s = sheet(W, H), rnd = seeded(21), end = p.y + p.h + low;
    paint(s, ['#22644f', grey(0.04), 'rgb(4,0,210)'], c => c.rect(0, 0, W, H));
    const c = s.colour; c.lineWidth = 0.6;
    for (const ink of ['rgba(10,50,40,.17)', 'rgba(150,215,190,.10)']) {   // loose fibres in the felt
      c.strokeStyle = ink; c.beginPath();
      for (let i = 0; i < W * H / 130; i++) { const x = rnd() * W, y = rnd() * H, a = rnd() * TAU, l = 2 + rnd() * 5; c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); }
      c.stroke();
    }
    const edge = clamp(L.k * 9, 4, 14);
    paint(s, ['#6b2029', grey(0.30), 'rgb(24,0,150)'], c => c.roundRect(p.x - edge, p.y - edge * 0.6, p.w + edge * 2, end - p.y + edge * 1.6, edge));
    for (const i of [3, 2, 1, 0]) paint(s, [['#1d1f24', '#2c2e35', '#1b1d21', '#2e3037'][i], grey(0.52 - i * 0.05), 'rgb(8,0,50)'], c => c.roundRect(p.x + i * 0.5, p.y + 4, p.w, end - p.y - 4 + i * 1.6, 3));
    for (const i of [3, 2, 1]) paint(s, [i % 2 ? '#33363d' : '#191b1f', grey(0.80 - i * 0.05), 'rgb(8,0,50)'], c => c.roundRect(p.x, p.y + 4, p.w, p.h - 4 + i * 1.7, 3));   // the other pages, a step down
    return lit(s, { depth: 24, shadows: true });
  }
  function leafArt() {
    const { leaf: p, ring } = L, s = sheet(p.w, p.h), gap = ring * 1.9, n = Math.floor((p.w - ring * 2) / gap);
    paint(s, ['#1e2025', grey(0.8), 'rgb(8,0,50)'], c => c.roundRect(0, 0, p.w, p.h, 3));
    art.rings = Array.from({ length: n + 1 }, (_, i) => (p.w - n * gap) / 2 + i * gap);
    paint(s, ['#08090b', grey(0.2), 'rgb(0,0,0)'], c => { for (const x of art.rings) { c.moveTo(x + ring * 0.42, ring * 0.72); c.arc(x, ring * 0.72, ring * 0.42, 0, TAU); } });
    return lit(s, { depth: 4, seed: 9 });
  }
  function ringArt() {
    const { leaf: p, ring } = L, s = sheet(p.w, ring * 2.2), wire = ring * 0.10;
    for (let i = 0; i < 7; i++) {
      const q = i / 7, r = wire * (1 - q);
      paint(s, ['#ccd2d6', grey(0.35 + 0.65 * Math.sqrt(1 - (1 - q) ** 2)), 'rgb(225,255,0)'], c => { for (const x of art.rings) for (const o of [-0.17, 0.17]) c.roundRect(x + o * ring - r, ring * 0.12, r * 2, ring * 1.86, r); });
    }
    return lit(s, { depth: ring * 0.2 });
  }
  // two sprung steel blades, tips at the left
  function tweezerArt() {
    const { leaf: p } = L, len = Math.min(L.sw * 1.22, (W - p.x - p.w * 0.785) * (L.wide ? 1.02 : 2)), u = len / 372, half = 34 * u, s = sheet(len + 24 * u, half * 2);
    const at = (t, side) => [8 * u + 372 * u * t, half + side * u * (Math.sin(Math.min(1, t * 1.04) * Math.PI) ** 0.8 * 19 + 2.4 * (1 - t)), u * (1.3 + 7.2 * Math.min(1, t * 1.7) ** 0.8)];
    for (const side of [-1, 1]) for (let i = 0; i < 12; i++) {
      const q = i / 12;
      paint(s, ['#b4bcc1', grey(0.30 + 0.70 * Math.sqrt(1 - (1 - q) ** 2)), 'rgb(215,255,0)'], c => { for (let j = 0; j <= 300; j++) { const [x, y, r] = at(j / 300, side); c.moveTo(x + r * (1 - q), y); c.arc(x, y, r * (1 - q), 0, TAU); } });
    }
    return { img: lit(s, { depth: 9 * u }), w: s.w, h: s.h, tip: 8 * u, len };
  }

  function buildShelf() {
    const c = canvasOf(W * dpr, H * dpr).getContext('2d'); c.scale(dpr, dpr); c.drawImage(art.desk, 0, 0, W, H);
    const { slots, mw, mh, leaf: p, perLine } = L, kept = album.slice(-slots.length || Infinity), rnd = seeded(3);
    slots.forEach(({ x, y }, i) => {
      const slug = kept[i], tilt = (rnd() - 0.5) * 0.05;
      if (slug && !(arriving && i === kept.length - 1) && flags.get(slug)?.img.naturalWidth) put(c, stampArt(slug, mw, true), x, y, mw, tilt);
      else space(c, x, y, mw, false);
    });
    for (let i = 0; i < slots.length; i += perLine) film(c, p.x + 7, slots[i].y + mh / 2 - mh * 0.07, p.w - 14, mh * 0.17);
    shelf = c.canvas;
  }
  function buildLeaf(cards) {
    const { leaf: p, sw, sh, rows, cols } = L, c = canvasOf(p.w * dpr, p.h * dpr).getContext('2d'); c.scale(dpr, dpr); c.drawImage(art.leaf, 0, 0, p.w, p.h);
    cards.forEach((card, i) => {
      const at = L.cards[i];
      if (card.gone) space(c, at.x, at.y, sw, true); else put(c, stampArt(card.slug, sw, card.name), at.x, at.y, sw, card.tilt);
      if (card.mark) putMark(c, at);
    });
    if (!cards.length) for (const at of L.cards) space(c, at.x, at.y, sw, false);
    for (let r = 0; r < rows; r++) film(c, 7, L.cards[r * cols].y + sh / 2 - sh * 0.052, p.w - 14, sh * 0.155);
    return c.canvas;
  }
  function relayout() {
    measure();
    view.width = Math.round(W * dpr); view.height = Math.round(H * dpr);
    sprites.clear();
    art = {}; art.leaf = leafArt(); art.rings = { at: art.rings, img: ringArt() }; art.desk = deskArt(); art.mark = postmark(L.sh * 0.52); art.tweezers = tweezerArt();
    buildShelf(); leaf = buildLeaf(page.cards); if (turning) under = buildLeaf(turning.cards);
    tool = { ...restPose() }; placeAsk(); draw();
  }

  // ---------- the frame ----------
  let turning = null;                   // { cards, t } while a page goes over
  let flying = null;                    // { slug, w, x, y, tilt, lift }: a stamp in the air
  let tool = null;                      // the tweezers: tip position, angle, lift
  let inking = null;                    // { i, scale, alpha }: the date stamp coming down on card i
  let jolt = 0;

  function restPose() {
    if (!L.wide || L.tight || L.squat) return { x: W + L.sw, y: H * 0.3, a: 0, lift: 0 };   // no room for them on a phone
    const { leaf: p, low } = L, len = art.tweezers.len;
    return { x: p.x + p.w * 0.785, y: p.y + p.h + low * 0.24, a: Math.asin(clamp(low * 0.56 / len, 0.05, 0.62)), lift: 0 };
  }
  function drawTool() {
    const { img, w, h, tip } = art.tweezers, k = L.k, l = tool.lift;
    if (tool.x > W + 20) return;
    ctx.save(); ctx.translate(tool.x, tool.y); ctx.rotate(tool.a);
    ctx.shadowColor = `rgba(0,0,0,${lerp(0.6, 0.35, l)})`; ctx.shadowBlur = (5 + l * 30) * k * dpr; ctx.shadowOffsetX = (3 + l * 34) * k * dpr; ctx.shadowOffsetY = (5 + l * 50) * k * dpr;
    ctx.drawImage(img, -tip, -h / 2, w, h); ctx.restore();
  }
  const drawRings = () => ctx.drawImage(art.rings.img, L.leaf.x, L.leaf.y - L.ring * 1.12, L.leaf.w, L.ring * 2.2);

  // The page rolls up from its loose bottom edge around a cylinder and goes over the rings, off the top.
  // It is drawn in thin rows: flat up to the roll, then the front climbing away, then the dark back.
  function drawTurn() {
    const { x, y, w, h } = L.leaf, r = h * 0.17, eye = Math.max(W, H) * 1.5, a = lerp(h, -(r * 1.4 + y), turning.t);
    ctx.drawImage(under, x, y, w, h);
    const lip = y + Math.max(0, a) + (a > 0 ? r : Math.max(0, r + a)), deep = h * 0.42;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h + L.low); ctx.clip();
    const g = ctx.createLinearGradient(0, lip - r, 0, lip + deep); g.addColorStop(0, 'rgba(0,0,0,.72)'); g.addColorStop(0.35, 'rgba(0,0,0,.42)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x, lip - r, w, deep + r); ctx.restore();
    if (a > 0) ctx.drawImage(leaf, 0, 0, w * dpr, a * dpr, x, y, w, a);
    drawRings();
    const over = a - (h - a - Math.PI * r);                    // how far back the turned part reaches
    if (a < h - Math.PI * r) { const top = y + over, s = ctx.createLinearGradient(0, top - h * 0.12, 0, top); s.addColorStop(0, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(0,0,0,.45)'); ctx.fillStyle = s; ctx.fillRect(x, top - h * 0.12, w, h * 0.12); }
    const bend = d => { const q = d / r; return q < Math.PI ? { q, y: a + r * Math.sin(q), z: r * (1 - Math.cos(q)) } : { q: Math.PI, y: a - (d - Math.PI * r), z: 2 * r }; };
    const step = Math.max(1.5, h / 190), mid = x + w / 2;
    for (let s = Math.max(0, a); s < h; s += step) {
      const f = bend(s - a), n = bend(Math.min(h, s + step) - a), z = 1 + f.z / eye, zn = 1 + n.z / eye;
      const y0 = H / 2 + (y + f.y - H / 2) * z, y1 = H / 2 + (y + n.y - H / 2) * zn, dy = Math.abs(y1 - y0) + 0.9, at = Math.min(y0, y1), wide = w * z;
      if (at > H || at + dy < 0) continue;
      if (f.q < Math.PI / 2) {
        ctx.drawImage(leaf, 0, s * dpr, w * dpr, Math.max(1, Math.min(step, h - s) * dpr), mid - wide / 2, at, wide, dy);
        ctx.fillStyle = `rgba(0,0,0,${(0.62 * Math.sin(f.q) ** 2).toFixed(3)})`;
      } else { const b = 0.45 + 0.75 * Math.max(0, Math.cos(f.q - 2.35)) ** 3; ctx.fillStyle = `rgb(${Math.round(38 * b)},${Math.round(40 * b)},${Math.round(47 * b)})`; }
      ctx.fillRect(mid - wide / 2, at, wide, dy);
    }
  }
  function draw() {
    if (!art) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (jolt) ctx.translate(0, jolt);
    ctx.drawImage(shelf, 0, 0, W, H);
    if (turning) drawTurn();
    else { ctx.drawImage(leaf, L.leaf.x, L.leaf.y, L.leaf.w, L.leaf.h); drawRings(); }
    if (inking) putMark(ctx, spot(inking.i), inking.scale, inking.alpha);
    if (!flying?.held) drawTool();
    if (flying) { put(ctx, stampArt(flying.slug, flying.art, true), flying.x, flying.y, flying.w, flying.tilt, flying.lift); if (flying.held) drawTool(); }
    // the lamp: warm at the top left, falling off across the desk
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const far = Math.hypot(W, H), g = ctx.createRadialGradient(W * 0.12, -H * 0.25, 0, W * 0.12, -H * 0.25, far * 1.12);
    g.addColorStop(0, '#fffaf0'); g.addColorStop(0.45, '#eceae6'); g.addColorStop(1, '#8b98a0');
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.2, 0, 0, W * 0.2, 0, far * 0.5); glow.addColorStop(0, 'rgba(255,236,205,.13)'); glow.addColorStop(1, 'rgba(255,236,205,0)');
    ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------- movement ----------
  const moves = new Set();
  function tick(now) {
    for (const m of moves) {
      const t = hurry ? 1 : clamp((now - m.from) / m.ms, 0, 1);
      m.step(t); if (t === 1) { moves.delete(m); m.done(); }
    }
    draw();
    if (moves.size) requestAnimationFrame(tick);
  }
  // resolves when the movement is over; with reduced motion, or in a hidden tab, it is over at once
  function move(ms, step) {
    if (reduce || hurry || document.hidden) { step(1); draw(); return Promise.resolve(); }
    return new Promise(done => { if (!moves.size) requestAnimationFrame(tick); moves.add({ ms, step, done, from: performance.now() }); });
  }
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const glide = (from, to, t) => Object.fromEntries(Object.keys(to).map(k => [k, lerp(from[k], to[k], t)]));

  async function turnTo(cards) {
    turning = { cards, t: 0 }; under = buildLeaf(cards); sfx.page();
    await move(720, t => { if (turning) turning.t = easeInOut(t); });
    page = { cards }; leaf = under; under = turning = null; draw(); readOut();
  }
  // Answering closes a phone's keyboard, which resizes the page while things are in the air,
  // so every position here is worked out again for each frame.
  const spot = i => ({ x: L.leaf.x + L.cards[i].x, y: L.leaf.y + L.cards[i].y });
  // the tweezers bring the missing stamp in from the right and set it down
  async function setDown(i) {
    const card = page.cards[i], rest = { ...tool };
    await move(260, t => { tool = glide(rest, { x: W + L.sw * 1.3, y: spot(i).y - L.sh * 0.9, a: -0.35, lift: 1 }, t * t); });
    const hold = f => ({ x: f.x + L.sw * 0.42, y: f.y - L.sh * 0.06, a: -0.42, lift: f.lift });
    await move(620, t => {
      const to = { ...spot(i), tilt: card.tilt, lift: 0 }, from = { x: W + L.sw * 0.8, y: to.y - L.sh * 0.8, tilt: 0.30, lift: 1 };
      flying = { slug: card.slug, art: L.sw, w: L.sw, held: true, ...glide(from, to, easeOut(t)) }; tool = hold(flying);
    });
    Object.assign(card, { gone: false, name: true }); flying = null; leaf = buildLeaf(page.cards); sfx.set();
    move(620, t => {
      const held = hold({ ...spot(i), lift: 0 }), out = { x: held.x + L.sw * 0.5, y: held.y - L.sh * 0.35, a: -0.42, lift: 0.8 };
      tool = t < 0.4 ? glide(held, out, easeOut(t / 0.4)) : glide(out, restPose(), easeInOut((t - 0.4) / 0.6));
    });
    draw();
  }
  async function thump(i) {
    await move(150, t => { inking = { i, scale: lerp(1.7, 1, t * t), alpha: 0.85 * t }; });
    inking = null; page.cards[i].mark = true; leaf = buildLeaf(page.cards); sfx.thump();
    await move(130, t => { jolt = Math.sin(t * Math.PI * 2) * 3 * (1 - t); });
    jolt = 0;
  }
  // a copy goes down to the next space in your collection
  async function keep(i) {
    const slug = album.at(-1);
    await move(560, t => {
      const slot = L.slots.at(Math.min(album.length, L.slots.length) - 1), q = easeInOut(t);
      if (!slot) { flying = null; return; }     // no shelf on a phone held sideways
      flying = { slug, art: L.sw, held: false, ...glide({ ...spot(i), w: L.sw * 0.7, tilt: 0.06 }, { ...slot, w: L.mw, tilt: 0 }, q), lift: 0.7 * (1 - q) + 0.35 * Math.sin(q * Math.PI) };
    });
    flying = null; arriving = false; buildShelf(); sfx.keep(); draw(); tally();
  }

  // ---------- a round ----------
  const CLUES = { easy: 'Which country is this?', hard: 'Which stamp is missing?' };
  function chooseFour() {
    const pool = COUNTRIES.filter(s => !lastFour.includes(s)), fresh = pool.filter(s => !album.includes(s));
    const missing = pick(fresh.length && Math.random() < FRESH ? fresh : pool);
    return { missing, four: shuffled([missing, ...shuffled(pool.filter(s => s !== missing)).slice(0, 3)]) };
  }
  function lineUp() {                   // choose the next round early, so its flags are already here
    upcoming = chooseFour(); upcoming.ready = Promise.all(upcoming.four.map(loadFlag)); upcoming.ready.catch(() => {});
  }
  const tilted = (slug, more) => ({ slug, tilt: (Math.random() - 0.5) * 0.034, name: true, gone: false, mark: false, ...more });

  async function play() {
    if (phase === 'show') { hurry = again = true; return; }        // don't wait for the last flourish
    if (phase !== 'idle' && phase !== 'done') return;
    phase = 'deal'; hurry = again = false; audio(); show('Remember these four');
    if (!upcoming) lineUp();
    const round = upcoming; upcoming = null;
    try { await round.ready; } catch {
      phase = 'idle'; show("The flags didn't load. Check your connection and try again."); return;
    }
    lastFour = round.four; answer = round.missing;
    await turnTo(round.four.map(slug => tilted(slug)));
    phase = 'look'; show('Remember these four');
    $('hand').animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: LOOK_MS, fill: 'forwards' });
    await wait(LOOK_MS);
    phase = 'turn'; show('Remember these four');
    let order = shuffled(round.four); while (order.every((s, i) => s === round.four[i])) order = shuffled(round.four);
    await turnTo(order.map(slug => tilted(slug, slug === answer ? { name: false, gone: mode === 'hard' } : {})));
    phase = 'guess'; show(CLUES[mode]); openAsk();
  }
  async function settle(guess) {        // guess is a slug, or null for "show me"
    if (phase !== 'guess') return;
    phase = 'show'; closeAsk(); $('pass').hidden = true;
    const i = page.cards.findIndex(c => c.slug === answer), right = guess === answer, first = right && !album.includes(answer), name = nameOf(answer);
    streak = right ? streak + 1 : 0;
    if (streak > best) { best = streak; save(BEST_KEY, String(best)); }
    if (first) { album.push(answer); arriving = true; save(ALBUM_KEY, JSON.stringify(album)); buildShelf(); }
    if (page.cards[i].gone) await setDown(i);
    else { page.cards[i].name = true; leaf = buildLeaf(page.cards); sfx.set(); draw(); }
    readOut(); tally();
    const full = first && album.length === COUNTRIES.length;
    show(full ? `${name}. That completes your album!` : first ? `${name}! That one's yours to keep.` : right ? `${name}! You have that one already.` : guess ? `That was ${name}, not ${nameOf(guess)}.` : `That was ${name}.`);
    $('go').focus({ preventScroll: true }); readyAt = performance.now() + 250;
    if (right) { await thump(i); if (first) await keep(i); } else sfx.wrong();
    lineUp();
    phase = 'done'; hurry = false; show();
    if (again) play();
  }

  // ---------- the strip under the album ----------
  function show(text) {
    if (text) $('say').textContent = text;
    const resting = ['idle', 'show', 'done'].includes(phase);
    $('controls').hidden = !resting; $('pass').hidden = phase !== 'guess'; $('clock').hidden = !['deal', 'look', 'turn'].includes(phase);
    if (phase === 'deal') for (const a of $('hand').getAnimations()) a.cancel();
    $('fine').hidden = phase !== 'idle'; $('shelf').disabled = phase !== 'idle' && phase !== 'done';
    $('go').textContent = phase === 'idle' ? 'Start' : 'Next page';
  }
  function tally() {
    $('streak').textContent = streak; $('best').textContent = best;
    $('count').textContent = album.length - Number(arriving); $('total').textContent = COUNTRIES.length;
    $('snd').textContent = soundOn ? 'Sound on' : 'Sound off'; $('snd').setAttribute('aria-pressed', String(soundOn));
  }
  function readOut() {                  // the same page, for screen readers
    $('read').replaceChildren(...page.cards.map((c, i) => { const li = document.createElement('li'); li.textContent = `Stamp ${i + 1}: ${c.gone ? 'missing' : c.name ? nameOf(c.slug) : 'a flag with no name'}`; return li; }));
  }

  // ---------- the answer box ----------
  const ask = $('ask'), box = $('guess'), list = $('list');
  const letters = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replaceAll('&', ' and ').replace(/\bsaint\b/g, 'st').replace(/[^a-z0-9]/g, '');
  const plain = s => letters(s.replace(/\b(the|and)\b|&/gi, ' '));
  const INDEX = COUNTRIES.map(slug => {
    const name = nameOf(slug), starts = [...name.matchAll(/[^\s-]+/g)].map(m => m.index);
    return { slug, name, starts, keys: starts.map(i => [letters(name.slice(i)), plain(name.slice(i))]), aliases: (ALIASES[slug] ?? []).map(a => ({ a, keys: [letters(a), plain(a)] })) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  let found = [], active = 0;

  // best match first: the whole name, how it starts, another name for it, then a later word in it
  function search(text) {
    const q = letters(text.replace(/^\s*the\s+/i, '')); if (!q) return [];
    const hits = [];
    for (const { slug, name, starts, keys, aliases } of INDEX) {
      const word = keys.findIndex(ks => ks.some(k => k.startsWith(q))), alias = aliases.find(({ keys: ks }) => ks.some(k => k.startsWith(q)));
      const exact = keys[0].includes(q) || aliases.some(({ keys: ks }) => ks.includes(q));
      if (word === -1 && !alias) continue;
      hits.push({ slug, name, rank: exact ? 0 : word === 0 ? 1 : alias ? 2 : 3, from: word === -1 ? -1 : starts[word], note: word === -1 ? alias.a : '' });
    }
    return hits.sort((a, b) => a.rank - b.rank).slice(0, L.wide && !L.tight ? 5 : 4).map(h => ({ ...h, q }));
  }
  function option({ slug, name, from, note, q }, i) {
    const li = document.createElement('li'), text = document.createElement('span');
    li.id = `opt${i}`; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === active)); li.dataset.slug = slug;
    let to = from; if (from >= 0) while (to < name.length && letters(name.slice(from, to)).length < q.length) to++;
    if (from >= 0) { const m = document.createElement('mark'); m.textContent = name.slice(from, to); text.append(name.slice(0, from), m, name.slice(to)); } else text.append(name);
    li.append(text);
    const hint = note || (i === active && L.wide ? 'Enter' : '');
    if (hint) { const s = document.createElement('small'); s.textContent = hint; li.append(s); }
    return li;
  }
  function suggest() {
    const typed = letters(box.value) !== '';
    if (found.length) list.replaceChildren(...found.map(option));
    else { const li = document.createElement('li'); li.className = 'none'; li.textContent = 'No country by that name'; list.replaceChildren(li); }
    list.hidden = !typed; box.setAttribute('aria-expanded', String(typed && found.length > 0));
    if (typed && found.length) box.setAttribute('aria-activedescendant', `opt${active}`); else box.removeAttribute('aria-activedescendant');
  }
  function placeAsk() {
    if (phase !== 'guess') return;
    const i = page.cards.findIndex(c => c.slug === answer), at = L.cards[i], { leaf: p, sw, sh, k } = L, hard = page.cards[i].gone;
    const h = clamp(sh * 0.18, 36, 62), w = hard ? Math.max(sw * 0.80, Math.min(150, sw * 0.94)) : sw * 0.9, y = p.y + at.y + (hard ? sh * 0.02 : sh / 2 - 12 * k - h);
    const below = H - y - h, need = 4 * 45 + 8;
    ask.classList.toggle('up', below < need && y > below); ask.classList.toggle('right', at.col === L.cols - 1);
    Object.assign(ask.style, { left: `${p.x + at.x - w / 2}px`, top: `${y}px`, width: `${w}px` }); ask.style.setProperty('--box', `${h}px`);
  }
  function openAsk() { box.value = ''; found = []; active = 0; ask.hidden = false; suggest(); placeAsk(); box.focus({ preventScroll: true }); }
  function closeAsk() { box.blur(); ask.hidden = true; }

  box.addEventListener('input', () => { found = search(box.value); active = 0; suggest(); });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { box.value = ''; found = []; suggest(); return; }
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !found.length) return;
    e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length; suggest();
  });
  ask.addEventListener('submit', e => {
    e.preventDefault();
    if (found.length) { settle(found[active].slug); return; }
    ask.classList.remove('no'); void ask.offsetWidth; ask.classList.add('no');
  });
  list.addEventListener('pointerdown', e => e.preventDefault());   // keep the keyboard up while choosing
  list.addEventListener('click', e => { const li = e.target.closest('[data-slug]'); if (li) settle(li.dataset.slug); });

  // ---------- the whole album ----------
  function openAlbum() {
    if (phase !== 'idle' && phase !== 'done') return;
    const have = new Set(album), left = COUNTRIES.length - have.size, n = document.createElement('b'); n.textContent = have.size;
    $('albumCount').replaceChildren(n, left ? ` of ${COUNTRIES.length}. Name a flag to fill its space.` : ` of ${COUNTRIES.length}. Every country, all yours.`);
    $('spaces').replaceChildren(...INDEX.map(({ slug, name }) => {
      const li = document.createElement('li'), label = document.createElement('span'); label.textContent = name;
      if (!have.has(slug)) { li.className = 'empty'; li.append(label); return li; }   // like a printed album: the name, waiting for its stamp
      const img = document.createElement('img');
      li.className = 'stamp'; img.loading = 'lazy'; img.alt = 'Collected:'; img.src = `flags/${slug}.svg`; label.title = name;
      li.append(img, label); return li;
    }));
    $('album').showModal(); $('album').scrollTop = 0;
  }
  $('shelf').addEventListener('click', openAlbum);
  $('shut').addEventListener('click', () => $('album').close());

  // ---------- controls ----------
  $('go').addEventListener('click', () => { if (performance.now() > readyAt) play(); });   // the Enter that sent the answer shouldn't also turn the page
  $('pass').addEventListener('click', () => settle(null));
  $('mode').addEventListener('change', e => { mode = e.target.value; save(MODE_KEY, mode); });
  $('snd').addEventListener('click', () => { soundOn = !soundOn; save(SOUND_KEY, soundOn ? '1' : '0'); tally(); if (soundOn) sfx.set(); });

  // ---------- boot ----------
  let resizing = 0;
  function resized() {
    const r = stage.getBoundingClientRect();
    if (Math.round(r.width) === Math.round(W) && Math.round(r.height) === Math.round(H)) return;
    clearTimeout(resizing); resizing = setTimeout(relayout, 60);
  }
  // a phone's keyboard covers the page without resizing it, so shrink the page to what is left
  window.visualViewport?.addEventListener('resize', () => {
    const v = window.visualViewport; if (v.scale > 1.01) return;
    document.body.style.height = v.height < window.innerHeight - 100 ? `${v.height}px` : ''; window.scrollTo(0, 0);
  });
  glCanvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lamp = null; });
  glCanvas.addEventListener('webglcontextrestored', () => { setLamp(); relayout(); });

  async function start() {
    document.querySelector(`#mode input[value="${mode}"]`).checked = true;
    setLamp(); tally(); show(); relayout();
    new ResizeObserver(resized).observe(stage);
    // four stamps to look at behind the Start button, and the ones you own
    const cover = shuffled(COUNTRIES).slice(0, 4), font = Promise.all(['500', '600', '700'].map(w => document.fonts.load(`${w} 20px Jost`)));
    await Promise.allSettled([...cover, ...album.slice(-L.slots.length || Infinity)].map(loadFlag).concat(Promise.race([font, wait(2500)])));
    if (phase === 'idle' && cover.every(s => flags.has(s))) { page = { cards: cover.map(slug => tilted(slug)) }; lastFour = cover; readOut(); }
    relayout(); lineUp();
  }
  start();
})();
