(function () {
  // Trial division up to sqrt(n): a million steps at the cap, so it stays instant.
  const MAX = 1e12;
  // Multiples are shown through ×12 first, then another 12 per "Show more".
  const STEP = 12;

  const input = document.getElementById('dm-input');
  const message = document.getElementById('dm-message');
  const results = document.getElementById('dm-results');
  const divisorNote = document.getElementById('dm-divisor-note');
  const pairsEl = document.getElementById('dm-pairs');
  const flatEl = document.getElementById('dm-flat');
  const multiplesEl = document.getElementById('dm-multiples');
  const moreBtn = document.getElementById('dm-more');

  let current = null;
  let upTo = STEP;

  function fmt(n) {
    return n.toLocaleString('en-US');
  }

  // Returns [[2, n/2], [3, n/3], ...] with the smaller factor first.
  // The trivial 1 × n pair is left out.
  function divisorPairs(n) {
    const pairs = [];
    for (let d = 2; d * d <= n; d++) {
      if (n % d === 0) pairs.push([d, n / d]);
    }
    return pairs;
  }

  function chip(html) {
    const li = document.createElement('li');
    li.innerHTML = html;
    return li;
  }

  function renderDivisors(n) {
    const pairs = divisorPairs(n);
    const small = [];
    const large = [];
    pairsEl.textContent = '';
    pairs.forEach(function (p) {
      pairsEl.appendChild(chip(fmt(p[0]) + ' <span class="dm-dim">&times;</span> ' + fmt(p[1])));
      small.push(p[0]);
      if (p[1] !== p[0]) large.unshift(p[1]);
    });
    // The flat list is the complete one, so 1 and n go back on the ends.
    const all = n === 1 ? [1] : [1].concat(small, large, [n]);

    if (n === 1) {
      divisorNote.textContent = '1 has just one divisor: itself.';
    } else if (pairs.length === 0) {
      divisorNote.textContent = fmt(n) + ' is prime — only 1 and itself.';
    } else {
      divisorNote.textContent = fmt(n) + ' has ' + all.length + ' divisors.';
    }
    flatEl.textContent = all.map(fmt).join(', ');
    // With no pairs the note already says everything.
    flatEl.hidden = pairs.length === 0;
  }

  function renderMultiples(n, from) {
    if (from === 2) multiplesEl.textContent = '';
    for (let k = from; k <= upTo; k++) {
      multiplesEl.appendChild(chip(fmt(n * k) + '<span class="dm-dim dm-tag">&times;' + k + '</span>'));
    }
  }

  function show(text) {
    message.textContent = text;
    results.hidden = true;
    current = null;
  }

  function update() {
    const raw = input.value.replace(/[\s,_]/g, '');
    if (raw === '') return show('');
    if (!/^\d+$/.test(raw)) return show('Whole numbers only — no decimals, negatives, or letters.');
    const n = Number(raw);
    if (n < 1) return show('Try 1 or bigger.');
    if (n > MAX) return show('Too big — the limit is ' + fmt(MAX) + '.');

    message.textContent = '';
    current = n;
    upTo = STEP;
    renderDivisors(n);
    renderMultiples(n, 2);
    results.hidden = false;
  }

  input.addEventListener('input', update);
  // Select on focus so typing a new number replaces the old one.
  input.addEventListener('focus', function () { input.select(); });

  moreBtn.addEventListener('click', function () {
    if (current === null) return;
    const from = upTo + 1;
    upTo += STEP;
    renderMultiples(current, from);
  });

  update();
})();
