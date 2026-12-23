(() => {
  'use strict';

  // === The grid ===
  // Everything is laid out in an equal-area projection (Albers), so every block really is the same size.
  // 26 x 26 blocks make a 2.6-mile square, and 26 x 26 of those make a 68-mile square.
  const { side: BLOCK, names: STATE_NAMES } = window.US;
  const SPLIT = 26;
  const SIZES = [0, BLOCK * SPLIT * SPLIT, BLOCK * SPLIT, BLOCK]; // square size at click 1, 2 and 3, in meters
  const US_BOX = { x0: -2.36e6, y0: -1.35e6, x1: 2.26e6, y1: 1.575e6 };
  const METERS_PER_MILE = 1609.344;

  const PHOTOS = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile';
  const MIN_ZOOM = 4;
  const MAX_ZOOM = 16;

  const $ = (id) => document.getElementById(id);
  const map = $('map');
  const photos = $('photos');
  const ink = $('ink');
  const aim = $('aim');
  const cellBox = $('cell');
  const tip = $('tip');
  const loupe = $('loupe');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const number = new Intl.NumberFormat('en-US');

  // === Projection ===
  const EARTH = 6371008.8;
  const rad = (d) => d * Math.PI / 180;
  const deg = (r) => r * 180 / Math.PI;
  const N = (Math.sin(rad(29.5)) + Math.sin(rad(45.5))) / 2;
  const C = Math.cos(rad(29.5)) ** 2 + 2 * N * Math.sin(rad(29.5));
  const RHO0 = EARTH * Math.sqrt(C - 2 * N * Math.sin(rad(37.5))) / N;

  const toMap = (lon, lat) => {
    const rho = EARTH * Math.sqrt(C - 2 * N * Math.sin(rad(lat))) / N;
    const t = N * rad(lon + 96);
    return [rho * Math.sin(t), RHO0 - rho * Math.cos(t)];
  };

  const toLonLat = (x, y) => {
    const rho = Math.hypot(x, RHO0 - y);
    const t = Math.atan2(x, RHO0 - y);
    return [deg(t / N) - 96, deg(Math.asin(Math.max(-1, Math.min(1, (C - (rho * N / EARTH) ** 2) / (2 * N)))))];
  };

  const milesBetween = ([lon1, lat1], [lon2, lat2]) => {
    const h = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
    return 2 * EARTH * Math.asin(Math.sqrt(h)) / METERS_PER_MILE;
  };

  // === Outlines, lakes and towns ===
  const decodeRing = (text) => {
    const points = [];
    let at = 0;
    let lon = 0;
    let lat = 0;
    const next = () => {
      let value = 0;
      let shift = 0;
      let part;
      do {
        part = text.charCodeAt(at++) - 63;
        value |= (part & 31) << shift;
        shift += 5;
      } while (part >= 32);
      return value & 1 ? ~(value >> 1) : value >> 1;
    };
    while (at < text.length) {
      lon += next();
      lat += next();
      points.push(toMap(lon / 1000, lat / 1000));
    }
    return points;
  };

  const addRing = (path, points, gap = 0) => {
    let last = points[0];
    path.moveTo(...last);
    for (const p of points) {
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < gap) continue;
      path.lineTo(...p);
      last = p;
    }
    path.closePath();
  };

  const land = new Path2D(); // every bend of the coast, for deciding what counts as land
  const lakes = new Path2D();

  // Each state on its own, so a close view only draws the ones it can see, no finer than it can show.
  const DETAIL = [{ over: 1200, gap: 2500 }, { over: 120, gap: 350 }, { over: 0, gap: 0 }]; // meters per pixel, meters between points
  const outlines = window.US.states.map(([, encoded]) => {
    const rings = encoded.map(decodeRing);
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const paths = DETAIL.map(() => new Path2D());
    for (const ring of rings) {
      addRing(land, ring);
      paths.forEach((path, i) => { if (i > 0 || ring.length > 12) addRing(path, ring, DETAIL[i].gap); });
      for (const [x, y] of ring) {
        box.x0 = Math.min(box.x0, x);
        box.x1 = Math.max(box.x1, x);
        box.y0 = Math.min(box.y0, y);
        box.y1 = Math.max(box.y1, y);
      }
    }
    return { box, paths };
  });
  const country = new Path2D();
  for (const { paths } of outlines) country.addPath(paths[0]);

  for (const ring of window.US.lakes) addRing(lakes, decodeRing(ring));

  const towns = window.US.towns.split('|').map((row) => {
    const [name, state, lon, lat, people] = row.split(',');
    const place = [lon / 1000, lat / 1000];
    const [x, y] = toMap(...place);
    return { name, state: STATE_NAMES[state], people: Number(people), place, x, y, reach: 0.16 * Math.sqrt(people) };
  });

  const nearestTown = (x, y) => {
    const here = toLonLat(x, y);
    let best = null;
    let bestScore = Infinity;
    for (const town of towns) {
      const score = Math.hypot(town.x - x, town.y - y) / METERS_PER_MILE - town.reach;
      if (score < bestScore) {
        best = town;
        bestScore = score;
      }
    }
    return { town: best, miles: milesBetween(here, best.place), near: bestScore < 2.5 };
  };

  const describePlace = (x, y) => {
    const { town, miles, near } = nearestTown(x, y);
    const name = `${town.name}, ${town.state}`;
    return near ? `Near ${name}` : `${number.format(Math.max(1, Math.round(miles)))} ${miles < 1.5 ? 'mile' : 'miles'} from ${name}`;
  };

  // === What counts as land ===
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const isLand = (x, y) => probe.isPointInPath(land, x, y) && !probe.isPointInPath(lakes, x, y, 'evenodd');

  // How much land each cell of an n x n grid holds, as a list of 0 to 1. Rows run bottom to top.
  const landShares = (x0, y0, size, columns, rows, detail) => {
    const { canvas } = probe;
    canvas.width = columns * detail;
    canvas.height = rows * detail;
    const scale = detail / size;
    probe.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
    probe.fill(land);
    probe.globalCompositeOperation = 'destination-out';
    probe.fill(lakes, 'evenodd');
    probe.globalCompositeOperation = 'source-over';
    probe.setTransform(1, 0, 0, 1, 0, 0);
    const { data } = probe.getImageData(0, 0, canvas.width, canvas.height);
    const shares = new Float32Array(columns * rows);
    for (let py = 0; py < canvas.height; py++) {
      for (let px = 0; px < canvas.width; px++) {
        shares[Math.floor(py / detail) * columns + Math.floor(px / detail)] += data[(py * canvas.width + px) * 4 + 3];
      }
    }
    return shares.map((sum) => sum / (255 * detail * detail));
  };

  // === State ===
  const game = {
    level: 1, // which click is next; 4 once the block is picked
    path: [], // the squares picked so far, as [column, row]
    winner: null,
    tries: 0,
    closest: Infinity,
    pick: null,
  };
  let hover = null;
  let view = null; // { x, y: map point at the anchor, k: pixels per meter, ax, ay: the anchor on screen }
  let width = 0;
  let height = 0;
  let ratio = 1;
  let moving = false;
  let frame = null; // works out the view we're in, or flying to, for the current window size
  let chrome = 1; // fades the grid and labels in after a zoom
  let line = 0; // how much of the line between the pins is drawn
  let ends = null; // { you, win } in map meters once revealed

  // The squares on offer now: which one we're inside, and which hold land
  let offer = null;

  const makeOffer = () => {
    const size = SIZES[game.level];
    if (game.level === 1) {
      const c0 = Math.floor(US_BOX.x0 / size);
      const r0 = Math.floor(US_BOX.y0 / size);
      const columns = Math.ceil(US_BOX.x1 / size) - c0;
      const rows = Math.ceil(US_BOX.y1 / size) - r0;
      offer = { size, c0, r0, columns, rows, shares: landShares(c0 * size, r0 * size, size, columns, rows, 16), least: 0.0015 };
      return;
    }
    const [c, r] = game.path.at(-1);
    const c0 = c * SPLIT;
    const r0 = r * SPLIT;
    const shares = landShares(c0 * size, r0 * size, size, SPLIT, SPLIT, 8);
    // A block has to be mostly land, unless this stretch of shore has nothing better.
    const least = game.level === 3 && Math.max(...shares) > 0.5 ? 0.5 : 0.002;
    offer = { size, c0, r0, columns: SPLIT, rows: SPLIT, shares, least };
  };

  const isOffered = ([c, r]) => {
    const i = c - offer.c0;
    const j = r - offer.r0;
    return i >= 0 && j >= 0 && i < offer.columns && j < offer.rows && offer.shares[j * offer.columns + i] > offer.least;
  };

  const drawWinner = () => {
    for (;;) {
      const c = Math.floor((US_BOX.x0 + Math.random() * (US_BOX.x1 - US_BOX.x0)) / BLOCK);
      const r = Math.floor((US_BOX.y0 + Math.random() * (US_BOX.y1 - US_BOX.y0)) / BLOCK);
      if (isLand((c + 0.5) * BLOCK, (r + 0.5) * BLOCK) && landShares(c * BLOCK, r * BLOCK, BLOCK, 1, 1, 8)[0] > 0.5) return [c, r];
    }
  };

  // === Views ===
  const toScreen = (x, y, v = view) => [v.ax + (x - v.x) * v.k, v.ay - (y - v.y) * v.k];
  const fromScreen = (sx, sy, v = view) => [v.x + (sx - v.ax) / v.k, v.y - (sy - v.ay) / v.k];

  // The part of the map the signs leave free
  const freeArea = () => {
    const box = map.getBoundingClientRect();
    const signs = $('signs').getBoundingClientRect();
    if (width > 860) return { x0: signs.right - box.left + 24, y0: 18, x1: width - 24, y1: height - 18 };
    if (map.dataset.stage === 'done') return { x0: 14, y0: 60, x1: width - 14, y1: signs.top - box.top - 34 };
    return { x0: 10, y0: signs.bottom - box.top + 10, x1: width - 10, y1: height - (game.level > 1 ? 60 : 14) };
  };

  const fit = ({ x0, y0, x1, y1 }) => {
    const free = freeArea();
    return {
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      k: Math.min((free.x1 - free.x0) / (x1 - x0), (free.y1 - free.y0) / (y1 - y0)),
      ax: (free.x0 + free.x1) / 2,
      ay: (free.y0 + free.y1) / 2,
    };
  };

  const cellArea = ([c, r], size) => ({ x0: c * size, y0: r * size, x1: (c + 1) * size, y1: (r + 1) * size });
  const levelView = () => fit(game.level === 1 ? US_BOX : cellArea(game.path.at(-1), SIZES[game.level - 1]));

  // Smooth pan and zoom in one move (van Wijk and Nuij, 2003)
  const zoomPath = (from, to) => {
    const w0 = width / from.k;
    const w1 = width / to.k;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const d2 = dx * dx + dy * dy;
    const rho = 1.3;
    const mix = (t) => ({ ax: from.ax + (to.ax - from.ax) * t, ay: from.ay + (to.ay - from.ay) * t });
    if (d2 < 1) return (t) => ({ ...mix(t), x: from.x, y: from.y, k: width / (w0 * (w1 / w0) ** t) });
    const d = Math.sqrt(d2);
    const b0 = (w1 * w1 - w0 * w0 + rho ** 4 * d2) / (2 * w0 * rho ** 2 * d);
    const b1 = (w1 * w1 - w0 * w0 - rho ** 4 * d2) / (2 * w1 * rho ** 2 * d);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    const total = (r1 - r0) / rho;
    return (t) => {
      const s = t * total;
      const u = w0 / (rho ** 2 * d) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
      return { ...mix(t), x: from.x + u * dx, y: from.y + u * dy, k: width * Math.cosh(rho * s + r0) / (w0 * Math.cosh(r0)) };
    };
  };

  const tween = (ms, step) => new Promise((done) => {
    if (reducedMotion.matches || ms === 0) {
      step(1);
      redraw();
      done();
      return;
    }
    const start = performance.now();
    const frame = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      step(t);
      paint();
      if (t < 1) requestAnimationFrame(frame);
      else done();
    };
    requestAnimationFrame(frame);
  });

  const wait = (ms) => new Promise((done) => setTimeout(done, reducedMotion.matches ? 0 : ms));
  const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

  const flyTo = async (target, ms) => {
    frame = target;
    const to = target();
    const at = zoomPath(view, to);
    for (const t of [1, 0.75, 0.5]) requestTiles(at(t)); // ask early for what we're about to see
    moving = true;
    chrome = 0;
    showHover(null);
    await tween(ms, (t) => { view = t === 1 ? to : at(easeInOut(t)); });
    moving = false;
    view = frame(); // the window may have changed size on the way
  };

  const showChrome = () => tween(260, (t) => { chrome = t; });

  // === Photos (WebGL) ===
  // Each photo tile is a small mesh bent into our projection.
  const gl = photos.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true });
  const tiles = new Map();
  const TOO_MANY_FAILURES = 6;
  let failures = 0; // photos in a row that didn't load
  let glParts = null;

  const setUpGl = () => {
    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec4 a; varying vec2 v; void main() { v = a.zw; gl_Position = vec4(a.xy, 0.0, 1.0); }'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 v; uniform sampler2D t; uniform float alpha; uniform vec3 tint; uniform float lift; void main() { vec3 c = texture2D(t, v).rgb; if (max(c.r, max(c.g, c.b)) < 0.016) discard; c = pow(c, vec3(lift)) * tint; gl_FragColor = vec4(c * alpha, alpha); }'));
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const at = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    glParts = Object.fromEntries(['alpha', 'tint', 'lift'].map((name) => [name, gl.getUniformLocation(program, name)]));
  };

  const tileLat = (y, z) => deg(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))));

  const getTile = (z, x, y) => {
    const key = `${z}/${y}/${x}`;
    let tile = tiles.get(key);
    if (tile) return tile;
    const cuts = z < 6 ? 12 : z < 9 ? 6 : z < 12 ? 3 : 1;
    const corners = [];
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (let j = 0; j <= cuts; j++) {
      for (let i = 0; i <= cuts; i++) {
        const [px, py] = toMap((x + i / cuts) / 2 ** z * 360 - 180, tileLat(y + j / cuts, z));
        corners.push([px, py, i / cuts, j / cuts]);
        box.x0 = Math.min(box.x0, px);
        box.x1 = Math.max(box.x1, px);
        box.y0 = Math.min(box.y0, py);
        box.y1 = Math.max(box.y1, py);
      }
    }
    tile = { key, cuts, corners, box, texture: null, asked: false, failed: 0, born: 0, used: 0 };
    tiles.set(key, tile);
    return tile;
  };

  const overlaps = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

  const tilesIn = (v, z, w = width, h = height) => {
    let lon0 = 180;
    let lon1 = -180;
    let lat0 = 90;
    let lat1 = -90;
    for (let i = 0; i <= 8; i++) {
      for (let j = 0; j <= 6; j++) {
        const [px, py] = fromScreen(w * i / 8, h * j / 6, v);
        const [lon, lat] = toLonLat(Math.max(US_BOX.x0, Math.min(US_BOX.x1, px)), Math.max(US_BOX.y0, Math.min(US_BOX.y1, py)));
        lon0 = Math.min(lon0, lon);
        lon1 = Math.max(lon1, lon);
        lat0 = Math.min(lat0, lat);
        lat1 = Math.max(lat1, lat);
      }
    }
    const row = (lat) => Math.floor((1 - Math.asinh(Math.tan(rad(lat))) / Math.PI) / 2 * 2 ** z);
    const column = (lon) => Math.floor((lon + 180) / 360 * 2 ** z);
    const [x0, y1] = fromScreen(0, 0, v);
    const [x1, y0] = fromScreen(w, h, v);
    const list = [];
    for (let y = row(lat1); y <= row(lat0); y++) {
      for (let x = column(lon0); x <= column(lon1); x++) {
        const tile = getTile(z, x, y);
        if (overlaps(tile.box, { x0, y0, x1, y1 })) list.push(tile);
      }
    }
    return list;
  };

  const zoomFor = (v) => {
    const lat = toLonLat(v.x, v.y)[1];
    const z = Math.log2(156543.03 * Math.cos(rad(lat)) * v.k * ratio);
    return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.ceil(z - 0.4)));
  };

  const load = (tile) => {
    tile.asked = true;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      tile.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tile.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      tile.born = performance.now();
      if (failures >= TOO_MANY_FAILURES) {
        failures = 0;
        showAsk();
      }
      failures = 0;
      redraw();
    };
    image.onerror = () => {
      failures++;
      tile.failed++;
      if (failures === TOO_MANY_FAILURES) showAsk();
      if (tile.failed > 3) return;
      setTimeout(() => {
        tile.asked = false;
        redraw();
      }, 2500 * tile.failed);
    };
    image.src = `${PHOTOS}/${tile.key}`;
  };

  // Keep the photos seen most recently and let go of the rest.
  const MAX_PHOTOS = 500;
  const forgetOldPhotos = () => {
    const loaded = [...tiles.values()].filter((tile) => tile.texture);
    if (loaded.length <= MAX_PHOTOS) return;
    loaded.sort((a, b) => a.used - b.used);
    for (const tile of loaded.slice(0, loaded.length - MAX_PHOTOS)) {
      gl.deleteTexture(tile.texture);
      tiles.delete(tile.key);
    }
  };

  const requestTiles = (v, w, h) => {
    for (const tile of tilesIn(v, zoomFor(v), w, h)) if (!tile.asked) load(tile);
  };

  const isDark = () => document.documentElement.dataset.theme === 'dark';

  const drawTile = (tile, v, w, h, alpha) => {
    const { cuts, corners } = tile;
    const data = new Float32Array(cuts * cuts * 24);
    let n = 0;
    const put = (i) => {
      const [x, y, tx, ty] = corners[i];
      data[n++] = (v.ax + (x - v.x) * v.k) / w * 2 - 1;
      data[n++] = 1 - (v.ay - (y - v.y) * v.k) / h * 2;
      data[n++] = tx;
      data[n++] = ty;
    };
    for (let j = 0; j < cuts; j++) {
      for (let i = 0; i < cuts; i++) {
        const a = j * (cuts + 1) + i;
        for (const c of [a, a + 1, a + cuts + 1, a + 1, a + cuts + 2, a + cuts + 1]) put(c);
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, tile.texture);
    gl.uniform1f(glParts.alpha, alpha);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, n / 4);
  };

  // Pure black means the service has no photo there (the Nevada Test Site, open water), so the shader
  // skips it and the wider view underneath shows through. Returns true while something is still fading in.
  const drawPhotos = (v, w = width, h = height, dark = isDark()) => {
    gl.viewport(0, 0, Math.round(w * ratio), Math.round(h * ratio));
    gl.clearColor(...(dark ? [0.2, 0.24, 0.2] : [0.5, 0.53, 0.36]), 1); // land, until its photo arrives
    gl.clear(gl.COLOR_BUFFER_BIT);
    const zoom = zoomFor(v);
    // The view from space is much darker than the aerial photos, so lift it.
    gl.uniform1f(glParts.lift, zoom <= 7 ? 0.72 : zoom <= 9 ? 0.86 : 1);
    gl.uniform3f(glParts.tint, ...(dark ? [0.6, 0.66, 0.78] : [1, 1, 1]));
    const now = performance.now();
    let fading = false;
    for (let z = MIN_ZOOM; z <= zoom; z++) {
      for (const tile of tilesIn(v, z, w, h)) {
        if (!tile.texture) continue;
        tile.used = now;
        const alpha = Math.min(1, (now - tile.born) / 220);
        if (alpha < 1) fading = true;
        drawTile(tile, v, w, h, alpha);
      }
    }
    return fading;
  };

  // === Outline, grid, labels and line ===
  const pen = ink.getContext('2d');

  // Where the pins, their names and the distance sit on screen
  const pinBoxes = () => {
    const box = map.getBoundingClientRect();
    return ['pin-you', 'pin-win', 'miles'].flatMap((id) => [...$(id).querySelectorAll('svg, b'), $(id)])
      .map((element) => element.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .map((r) => ({ x0: r.left - box.left, y0: r.top - box.top, x1: r.right - box.left, y1: r.bottom - box.top }));
  };

  // Small boxes along the line, so no town name ends up under it
  const lineBoxes = () => Array.from({ length: 49 }, (_, i) => {
    const [x, y] = toScreen(...lineAt(line * i / 48));
    return { x0: x - 6, y0: y - 6, x1: x + 6, y1: y + 6 };
  });

  const drawLabels = () => {
    const small = width <= 860;
    const most = small ? 9 : 16;
    const taken = ends ? [...pinBoxes(), ...lineBoxes()] : [];
    const em = small ? 13 : Math.max(14.5, Number.parseFloat(getComputedStyle(map).fontSize) * 0.9);
    pen.font = `700 ${em}px Overpass, sans-serif`;
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    const inside = game.level === 2 || game.level === 3 ? cellArea(game.path.at(-1), SIZES[game.level - 1]) : US_BOX;
    let shown = 0;
    for (const town of towns) {
      if (shown >= most) break;
      if (town.x < inside.x0 || town.x > inside.x1 || town.y < inside.y0 || town.y > inside.y1) continue;
      const [sx, sy] = toScreen(town.x, town.y);
      const w = pen.measureText(town.name).width;
      const box = { x0: sx - 8, y0: sy - em * 0.9, x1: sx + w + 16, y1: sy + em * 0.9 };
      if (box.x1 > width - 6 || taken.some((t) => overlaps(t, box))) continue;
      taken.push(box);
      shown++;
      pen.fillStyle = '#fff';
      pen.strokeStyle = '#0c171de0';
      pen.lineWidth = 3.5;
      pen.beginPath();
      pen.arc(sx, sy, em * 0.235, 0, Math.PI * 2);
      pen.stroke();
      pen.fill();
      pen.strokeText(town.name, sx + em * 0.55, sy + em * 0.1);
      pen.fillText(town.name, sx + em * 0.55, sy + em * 0.1);
    }
  };

  const drawInk = () => {
    const water = getComputedStyle(document.documentElement).getPropertyValue('--water');
    const dark = isDark();
    const v = view;
    const detail = DETAIL.findIndex(({ over }) => 1 / v.k > over);
    const [left, bottom] = fromScreen(0, height);
    const [right, top] = fromScreen(width, 0);
    const inView = outlines
      .filter(({ box }) => overlaps(box, { x0: left, y0: bottom, x1: right, y1: top }))
      .map(({ paths }) => paths[detail]);
    const screen = () => pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    const world = () => pen.setTransform(v.k * ratio, 0, 0, -v.k * ratio, (v.ax - v.x * v.k) * ratio, (v.ay + v.y * v.k) * ratio);

    // Water and neighboring countries are a flat color with the 48 states cut out of it.
    screen();
    pen.clearRect(0, 0, width, height);
    pen.fillStyle = water;
    pen.fillRect(0, 0, width, height);
    world();
    if (detail === 0) {
      pen.save();
      pen.shadowColor = dark ? '#000' : '#0b3a50b0';
      pen.shadowBlur = 16 * ratio;
      pen.shadowOffsetY = 7 * ratio;
      pen.fill(country);
      pen.restore();
    }
    pen.globalCompositeOperation = 'destination-out';
    for (const shape of inView) pen.fill(shape);
    pen.globalCompositeOperation = 'source-over';
    pen.lineJoin = 'round';
    pen.strokeStyle = '#ffffffa6';
    pen.lineWidth = 1.2 / v.k;
    for (const shape of inView) pen.stroke(shape);

    // Everything outside the square you're in steps back.
    if (game.path.length > 0 && game.level < 4) {
      const { x0, y0, x1, y1 } = cellArea(game.path.at(-1), SIZES[game.path.length]);
      const [sx, sy] = toScreen(x0, y1);
      const size = (x1 - x0) * v.k;
      screen();
      pen.fillStyle = dark ? '#0c171dad' : '#e4f0f5a6';
      pen.beginPath();
      pen.rect(0, 0, width, height);
      pen.rect(sx, sy, size, size);
      pen.fill('evenodd');
      pen.lineWidth = 3;
      pen.strokeStyle = '#ffcd00';
      pen.strokeRect(sx, sy, size, size);
    }

    if (chrome > 0 && !moving) {
      pen.globalAlpha = chrome;
      if (game.level < 4) {
        const { size, c0, r0, columns, rows } = offer;
        world();
        pen.save();
        const shown = new Path2D();
        for (const shape of inView) shown.addPath(shape);
        pen.clip(shown);
        pen.beginPath();
        for (let i = 0; i <= columns; i++) {
          pen.moveTo((c0 + i) * size, r0 * size);
          pen.lineTo((c0 + i) * size, (r0 + rows) * size);
        }
        for (let j = 0; j <= rows; j++) {
          pen.moveTo(c0 * size, (r0 + j) * size);
          pen.lineTo((c0 + columns) * size, (r0 + j) * size);
        }
        pen.lineWidth = 1 / v.k;
        pen.strokeStyle = '#ffffff75';
        pen.stroke();
        pen.restore();
      }
      screen();
      drawLabels();
      pen.globalAlpha = 1;
    }

    if (ends) {
      drawBlock(ends.you, '#ff2d3f');
      if (!$('pin-win').hidden) drawBlock(ends.win, '#ffcd00');
      if (line > 0) drawLine();
    }
  };

  // The shortest way over the ground, as far as it has been drawn
  const lineAt = (t) => {
    const unit = ([lon, lat]) => [Math.cos(rad(lat)) * Math.cos(rad(lon)), Math.cos(rad(lat)) * Math.sin(rad(lon)), Math.sin(rad(lat))];
    const a = unit(toLonLat(...ends.you));
    const b = unit(toLonLat(...ends.win));
    const angle = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    if (angle < 1e-7) return ends.you.map((p, i) => p + (ends.win[i] - p) * t);
    const [p, q] = [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)];
    const [x, y, z] = a.map((n, i) => n * p + b[i] * q);
    return toMap(deg(Math.atan2(y, x)), deg(Math.asin(z)));
  };

  const drawBlock = ([x, y], color) => {
    const size = BLOCK * view.k;
    if (size < 8) return;
    const [sx, sy] = toScreen(x - BLOCK / 2, y + BLOCK / 2);
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const [stroke, w] of [['#14181a', 6], [color, 3]]) {
      pen.strokeStyle = stroke;
      pen.lineWidth = w;
      pen.strokeRect(sx, sy, size, size);
    }
  };

  const drawLine = () => {
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.beginPath();
    for (let i = 0; i <= 48; i++) pen.lineTo(...toScreen(...lineAt(line * i / 48)));
    pen.lineCap = 'round';
    for (const [color, w, dash] of [['#14181a', 8, []], ['#ffcd00', 4, [14, 10]]]) {
      pen.strokeStyle = color;
      pen.lineWidth = w;
      pen.setLineDash(dash);
      pen.stroke();
    }
    pen.setLineDash([]);
  };

  // === Painting ===
  let queued = false;

  const place = (element, x, y) => { element.style.transform = `translate(${x}px, ${y}px)`; };

  const pinsAreTight = () => {
    const [you, win] = [toScreen(...ends.you), toScreen(...ends.win)];
    return Math.hypot(you[0] - win[0], you[1] - win[1]) < 260;
  };

  const paint = () => {
    if (!view) return;
    drawShots();
    const fading = drawPhotos(view);
    drawInk();
    if (ends) {
      place($('pin-you'), ...toScreen(...ends.you));
      place($('pin-win'), ...toScreen(...ends.win));
      if (line > 0) {
        // Pins close together on screen leave no room between them, so the distance goes above.
        const [you, win] = [toScreen(...ends.you), toScreen(...ends.win)];
        const [x, y] = pinsAreTight()
          ? [Math.max(70, Math.min(width - 70, (you[0] + win[0]) / 2)), Math.max(24, Math.min(you[1], win[1]) - $('pin-win').firstElementChild.clientHeight - 26)]
          : toScreen(...lineAt(line / 2));
        $('miles').style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      }
    }
    if (hover) showHover(hover);
    if (fading) redraw();
  };

  const redraw = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      requestVisible();
      paint();
    });
  };

  const requestVisible = () => { if (!moving && view) requestTiles(view); };

  // The two close-ups in the result
  const drawShots = () => {
    if (map.dataset.stage !== 'done' || !ends) return;
    for (const [id, [x, y], color] of [['shot-you', ends.you, '#ff2d3f'], ['shot-win', ends.win, '#ffcd00']]) {
      const canvas = $(id);
      const w = canvas.width / ratio;
      const h = canvas.height / ratio;
      const v = { x, y, k: w / (BLOCK * 2.1), ax: w / 2, ay: h / 2 };
      requestTiles(v, w, h);
      drawPhotos(v, w, h, false);
      const shot = canvas.getContext('2d');
      shot.clearRect(0, 0, canvas.width, canvas.height);
      shot.drawImage(photos, 0, photos.height - canvas.height, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      const size = canvas.width / 2.1;
      const at = (canvas.width - size) / 2;
      shot.lineWidth = 7;
      shot.strokeStyle = '#14181a';
      shot.strokeRect(at, at, size, size);
      shot.lineWidth = 4;
      shot.strokeStyle = color;
      shot.strokeRect(at, at, size, size);
    }
  };

  const resize = () => {
    ratio = Math.min(2, devicePixelRatio || 1);
    ({ clientWidth: width, clientHeight: height } = map);
    for (const canvas of [photos, ink]) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    if (!moving) view = frame();
    redraw();
  };

  // === Pointing ===
  const cellAt = (sx, sy) => {
    const [x, y] = fromScreen(sx, sy);
    const cell = [Math.floor(x / offer.size), Math.floor(y / offer.size)];
    return isOffered(cell) ? cell : null;
  };

  const showHover = (cell) => {
    hover = cell;
    cellBox.hidden = !cell;
    tip.hidden = !cell;
    if (!cell) return;
    const { x0, y0, x1, y1 } = cellArea(cell, offer.size);
    const [left, top] = toScreen(x0, y1);
    const size = offer.size * view.k;
    cellBox.style.width = `${size + 4}px`;
    cellBox.style.height = `${size + 4}px`;
    place(cellBox, left - 2, top - 2);
    tip.textContent = describePlace((x0 + x1) / 2, (y0 + y1) / 2);
    const x = Math.max(4, Math.min(width - tip.offsetWidth - 4, left + size / 2 - tip.offsetWidth / 2));
    const above = top - tip.offsetHeight - 10;
    place(tip, x, above > 4 ? above : top + size + 10);
  };

  const canPick = () => map.dataset.stage === 'pick' && !moving;

  const local = (event) => {
    const box = aim.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };

  // Fingers cover small squares, so touch gets a magnifier above the fingertip.
  const showLoupe = ([x, y]) => {
    loupe.hidden = false;
    const glass = loupe.getContext('2d');
    const size = 132 / 2.6;
    const from = [(x - size / 2) * ratio, (y - size / 2) * ratio, size * ratio, size * ratio, 0, 0, 132, 132];
    drawPhotos(view);
    glass.fillStyle = '#0c171d';
    glass.fillRect(0, 0, 132, 132);
    glass.drawImage(photos, ...from);
    glass.drawImage(ink, ...from);
    if (hover) {
      const { x0, y1 } = cellArea(hover, offer.size);
      const [left, top] = toScreen(x0, y1);
      const cell = offer.size * view.k * 2.6;
      glass.lineWidth = 3;
      glass.strokeStyle = '#ffcd00';
      glass.strokeRect((left - x) * 2.6 + 66, (top - y) * 2.6 + 66, cell, cell);
    }
    place(loupe, Math.max(4, Math.min(width - 144, x - 70)), y - 200 > 0 ? y - 200 : y + 60);
  };

  aim.addEventListener('pointermove', (event) => {
    if (!canPick()) return;
    if (event.pointerType === 'touch' && !event.buttons) return;
    const at = local(event);
    showHover(cellAt(...at));
    if (event.pointerType === 'touch') showLoupe(at);
  });
  aim.addEventListener('pointerdown', (event) => {
    if (!canPick() || event.pointerType !== 'touch') return;
    aim.setPointerCapture(event.pointerId);
    const at = local(event);
    showHover(cellAt(...at));
    showLoupe(at);
  });
  aim.addEventListener('pointerleave', () => showHover(null));
  aim.addEventListener('pointercancel', () => {
    loupe.hidden = true;
    showHover(null);
  });
  aim.addEventListener('pointerup', (event) => {
    loupe.hidden = true;
    if (!canPick() || event.button !== 0) return;
    const cell = cellAt(...local(event));
    if (cell) choose(cell);
  });

  aim.addEventListener('keydown', (event) => {
    if (!canPick()) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (step) {
      event.preventDefault();
      const start = hover ?? cellAt(view.ax, view.ay) ?? [offer.c0, offer.r0];
      const next = hover ? [start[0] + step[0], start[1] + step[1]] : start;
      if (isOffered(next)) showHover(next);
    } else if (event.key === 'Enter' && hover) {
      choose(hover);
    } else if (event.key === 'Escape') {
      zoomBack();
    }
  });

  // === Playing ===
  const ASKS = [
    null,
    ['Click 1 of 3', 'Pick a square, 68 miles wide'],
    ['Click 2 of 3', 'Pick a square, 2.6 miles wide'],
    ['Click 3 of 3', 'Pick your block, 534 feet wide'],
    ['Locked in', 'Now, where was the winner?'],
  ];

  const showAsk = () => {
    const [step, ask] = ASKS[game.level];
    $('plate-step').textContent = step;
    $('plate-ask').textContent = failures < TOO_MANY_FAILURES ? ask : 'The photos aren’t loading. Check your connection.';
  };

  const showLevel = () => {
    map.dataset.level = game.level;
    showAsk();
    [...$('steps').querySelectorAll('li')].forEach((row, i) => row.classList.toggle('is-now', i === game.level - 1));
    $('back').hidden = game.level < 2 || game.level > 3;
  };

  const enterLevel = async (ms) => {
    showLevel();
    makeOffer();
    await flyTo(levelView, ms);
    redraw();
    await showChrome();
  };

  const choose = async (cell) => {
    game.path.push(cell);
    game.level++;
    if (game.level <= 3) await enterLevel(1700);
    else await reveal(cell);
  };

  const zoomBack = async () => {
    if (!canPick() || game.level < 2) return;
    game.path.pop();
    game.level--;
    await enterLevel(1100);
  };

  const blockView = () => {
    const [x, y] = ends.you;
    const around = BLOCK * 4;
    return fit({ x0: x - around, x1: x + around, y0: y - around, y1: y + around });
  };

  // Close enough to see both pins, never closer than a neighborhood
  const revealView = () => {
    const { you, win } = ends;
    const gap = Math.max(Math.abs(you[0] - win[0]), Math.abs(you[1] - win[1]), BLOCK * 6);
    if (gap > 1.3e6) return fit(US_BOX);
    const pad = gap * 0.42;
    const [cx, cy] = [(you[0] + win[0]) / 2, (you[1] + win[1]) / 2];
    return fit({ x0: cx - gap / 2 - pad, x1: cx + gap / 2 + pad, y0: cy - gap / 2 - pad, y1: cy + gap / 2 + pad });
  };

  const distanceText = (miles) => {
    if (miles >= 10) return `${number.format(Math.round(miles))} miles`;
    if (miles >= 0.95) return `${miles.toFixed(1)} miles`;
    return `${number.format(Math.round(miles * 5280 / 10) * 10)} feet`;
  };

  // How many of the three clicks landed in the winner's square
  const clicksRight = () => {
    const [c, r] = game.winner;
    const right = [SPLIT ** 2, SPLIT, 1].findIndex((size, i) => Math.floor(c / size) !== game.path[i][0] || Math.floor(r / size) !== game.path[i][1]);
    return right === -1 ? 3 : right;
  };

  const NOTES = [
    'You were already out on click 1. Just like real Powerball.',
    'Click 1 was right, a 1 in 640 shot! Then you lost on click 2.',
    'Two clicks right! You were in the winning neighborhood, and still lost.',
    'Go buy a lottery ticket. Seriously.',
  ];

  const reveal = async ([c, r]) => {
    map.dataset.stage = 'reveal';
    showLevel();
    showHover(null);
    chrome = 0;
    const center = ([i, j]) => [(i + 0.5) * BLOCK, (j + 0.5) * BLOCK];
    ends = { you: center([c, r]), win: center(game.winner) };
    line = 0;
    await flyTo(blockView, 1500);
    $('pin-you').hidden = false;
    redraw();

    const right = clicksRight();
    const miles = right === 3 ? 0 : milesBetween(toLonLat(...ends.you), toLonLat(...ends.win));
    game.tries++;
    game.closest = Math.min(game.closest, miles);
    await wait(1300);

    await flyTo(revealView, 3400);
    await wait(250);
    $('pin-win').hidden = false;
    $('pin-you').hidden = right === 3;
    await wait(650);
    if (right < 3) {
      $('miles').hidden = false;
      await tween(1500, (t) => {
        line = 1 - (1 - t) ** 3;
        $('miles').textContent = distanceText(miles * line);
      });
      await wait(500);
    }

    $('result').classList.toggle('is-win', right === 3);
    $('miss').textContent = right === 3 ? 'You found it' : 'You missed by';
    $('far').textContent = right === 3 ? 'You won!' : distanceText(miles);
    $('where-you').textContent = describePlace(...ends.you);
    $('where-win').textContent = describePlace(...ends.win);
    $('note').textContent = NOTES[right];
    $('score').textContent = `${number.format(game.tries)} ${game.tries === 1 ? 'try' : 'tries'} so far. Closest: ${game.closest === 0 ? 'a direct hit' : distanceText(game.closest)}.`;
    $('result').hidden = false;
    $('again').hidden = false;
    map.dataset.stage = 'done';
    await flyTo(revealView, width > 860 ? 0 : 600); // the result sign can change how much room is left
    if (pinsAreTight()) $('miles').hidden = true; // the result says it, and there's no room for both
    redraw();
    await showChrome();
    $('again').focus({ preventScroll: true });
  };

  const newGame = async (ms) => {
    game.level = 1;
    game.path = [];
    game.winner = drawWinner();
    ends = null;
    line = 0;
    forgetOldPhotos();
    for (const id of ['pin-you', 'pin-win', 'miles', 'result', 'again']) $(id).hidden = true;
    map.dataset.stage = 'pick';
    if (!view) {
      showLevel();
      makeOffer();
      frame = levelView;
      resize();
      return;
    }
    await enterLevel(ms);
  };

  $('again').addEventListener('click', () => {
    aim.focus({ preventScroll: true });
    newGame(1200);
  });
  $('back').addEventListener('click', zoomBack);
  addEventListener('resize', resize);
  new MutationObserver(redraw).observe(document.documentElement, { attributeFilter: ['data-theme'] });

  if (!gl) {
    $('plate-step').textContent = 'Can’t draw the map';
    $('plate-ask').textContent = 'This browser has WebGL turned off.';
    return;
  }

  // Phones can take the graphics memory back while the page is in the background.
  photos.addEventListener('webglcontextlost', (event) => event.preventDefault());
  photos.addEventListener('webglcontextrestored', () => {
    tiles.clear();
    setUpGl();
    redraw();
  });

  const start = async () => {
    setUpGl();
    newGame(0);
    await document.fonts.ready;
    resize(); // the signs change size once their lettering arrives
  };
  start();
})();
