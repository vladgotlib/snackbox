(() => {
  'use strict';

  // Trial division up to sqrt(n): a million steps at the cap, so it stays instant.
  const MAX = 1e12;
  // Multiples are shown through ×12 first, then another 12 per "Show more".
  const STEP = 12;

  const $ = id => document.getElementById(id);
  const input = $('dm-input');
  const message = $('dm-message');
  const results = $('dm-results');
  const divisorNote = $('dm-divisor-note');
  const pairsEl = $('dm-pairs');
  const flatEl = $('dm-flat');
  const multiplesEl = $('dm-multiples');
  const moreBtn = $('dm-more');

  let current = null;
  let upTo = STEP;

  const fmt = n => n.toLocaleString('en-US');

  // Returns [[2, n/2], [3, n/3], ...] with the smaller factor first.
  // The trivial 1 × n pair is left out.
  const divisorPairs = n => {
    const pairs = [];
    for (let d = 2; d * d <= n; d++) {
      if (n % d === 0) pairs.push([d, n / d]);
    }
    return pairs;
  };

  // Chip markup is written here and only ever holds formatted numbers.
  const chip = html => {
    const li = document.createElement('li');
    li.innerHTML = html;
    return li;
  };

  const renderDivisors = n => {
    const pairs = divisorPairs(n);
    pairsEl.replaceChildren(
      ...pairs.map(([a, b]) => chip(`${fmt(a)} <span class="dm-dim">&times;</span> ${fmt(b)}`))
    );

    // The flat list is the complete one, so 1 and n go back on the ends.
    const small = pairs.map(([a]) => a);
    const large = pairs.filter(([a, b]) => a !== b).map(([, b]) => b).reverse();
    const all = n === 1 ? [1] : [1, ...small, ...large, n];

    if (n === 1) {
      divisorNote.textContent = '1 has just one divisor: itself.';
    } else if (pairs.length === 0) {
      divisorNote.textContent = `${fmt(n)} is prime — only 1 and itself.`;
    } else {
      divisorNote.textContent = `${fmt(n)} has ${all.length} divisors.`;
    }
    flatEl.textContent = all.map(fmt).join(', ');
    // With no pairs the note already says everything.
    flatEl.hidden = pairs.length === 0;
  };

  // Appends the multiples from ×from through ×upTo.
  const appendMultiples = (n, from) => {
    for (let k = from; k <= upTo; k++) {
      multiplesEl.append(chip(`${fmt(n * k)}<span class="dm-dim dm-tag">&times;${k}</span>`));
    }
  };

  const showMessage = text => {
    message.textContent = text;
    results.hidden = true;
    current = null;
  };

  const update = () => {
    const raw = input.value.replace(/[\s,_]/g, '');
    if (raw === '') return showMessage('');
    if (!/^\d+$/.test(raw)) return showMessage('Whole numbers only — no decimals, negatives, or letters.');
    const n = Number(raw);
    if (n < 1) return showMessage('Try 1 or bigger.');
    if (n > MAX) return showMessage(`Too big — the limit is ${fmt(MAX)}.`);

    message.textContent = '';
    current = n;
    upTo = STEP;
    renderDivisors(n);
    multiplesEl.replaceChildren();
    appendMultiples(n, 2);
    results.hidden = false;
  };

  input.addEventListener('input', update);
  // Select on focus so typing a new number replaces the old one.
  input.addEventListener('focus', () => input.select());

  moreBtn.addEventListener('click', () => {
    if (current === null) return;
    const from = upTo + 1;
    upTo += STEP;
    appendMultiples(current, from);
  });

  update();
})();
