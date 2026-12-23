(() => {
  'use strict';

  const SNACKS_PER_SHELF = { wide: 6, narrow: 3 }; // matches the columns in style.css
  const FALL_MS = 600;

  const machine = document.querySelector('.machine');
  const glass = machine.querySelector('.glass');
  const shelves = machine.querySelector('.shelves');
  const flap = machine.querySelector('.drawer__flap');
  const displayName = document.querySelector('.display__name');
  const displayDesc = document.querySelector('.display__desc');
  const categoryButtons = [...document.querySelectorAll('.categories button')];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const slots = [...shelves.querySelectorAll('.slot')];

  // === Stock the machine ===

  // A second snack waits behind each one, so the coil isn't empty after a drop.
  for (const snack of shelves.querySelectorAll('img')) {
    const next = snack.cloneNode();
    next.classList.add('next');
    snack.before(next);
  }

  const gapsAfter = (perShelf) => (perShelf - slots.length % perShelf) % perShelf;

  const makeEmptySlot = (index) => {
    const slot = document.createElement('li');
    slot.className = 'slot slot--empty';
    slot.classList.toggle('slot--wide-only', index >= gapsAfter(SNACKS_PER_SHELF.narrow));
    slot.setAttribute('aria-hidden', 'true');

    const bay = document.createElement('span');
    bay.className = 'slot__bay';
    const button = document.createElement('span');
    button.className = 'slot__button';
    button.textContent = index === 0 ? 'Coming soon' : '';

    slot.append(bay, button);
    return slot;
  };

  shelves.append(...Array.from({ length: gapsAfter(SNACKS_PER_SHELF.wide) }, (_, index) => makeEmptySlot(index)));

  // === The display by the sign describes the snack you point at ===

  const idle = { name: displayName.textContent, desc: displayDesc.textContent };

  const describe = (target) => {
    const link = target?.closest('.slot a');
    displayName.textContent = link?.querySelector('.slot__button').textContent ?? idle.name;
    displayDesc.textContent = link?.querySelector('.slot__desc').textContent ?? idle.desc;
  };

  shelves.addEventListener('pointerover', (event) => describe(event.target));
  shelves.addEventListener('pointerleave', () => describe(null));
  shelves.addEventListener('focusin', (event) => describe(event.target));
  shelves.addEventListener('focusout', () => describe(null));

  // === Categories: point to preview one, click to keep it lit ===

  let pointedAt = null;
  let kept = null;

  const lightCategory = () => {
    machine.dataset.lit = pointedAt ?? kept ?? '';
    for (const button of categoryButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.category === kept));
    }
  };

  for (const button of categoryButtons) {
    const { category } = button.dataset;

    button.addEventListener('pointerenter', () => {
      pointedAt = category;
      lightCategory();
    });
    button.addEventListener('pointerleave', () => {
      pointedAt = null;
      lightCategory();
    });
    button.addEventListener('click', () => {
      kept = kept === category ? null : category;
      if (!kept) pointedAt = null;
      lightCategory();
    });
  }

  // === Click a snack: it drops, then its page opens ===

  let drop = null;

  const dropSnack = (link) => {
    const snack = link.querySelector('img:not(.next)');
    const floor = Math.min(glass.getBoundingClientRect().bottom, innerHeight);
    const distance = floor - snack.getBoundingClientRect().top;

    link.closest('.slot').classList.add('is-dropping');
    flap.animate(
      [{}, { transform: 'perspective(500px) rotateX(-28deg)' }, {}],
      { delay: FALL_MS * 0.75, duration: 400, easing: 'ease-out' },
    );
    return snack.animate(
      [
        { transform: 'none' },
        { transform: 'translateY(4px) rotate(9deg) scale(1.06)', offset: 0.25 },
        { transform: `translateY(${distance}px) rotate(70deg) scale(1.06)` },
      ],
      { duration: FALL_MS, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' },
    );
  };

  shelves.addEventListener('click', async (event) => {
    const link = event.target.closest('.slot a');
    const opensElsewhere = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
    if (!link || opensElsewhere || reducedMotion.matches) return;

    event.preventDefault();
    if (drop) return;

    drop = dropSnack(link);
    await drop.finished;
    location.href = link.href;
  });

  // Coming back with the browser's Back button can restore the page mid-drop.
  addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    drop?.cancel();
    drop = null;
    shelves.querySelector('.is-dropping')?.classList.remove('is-dropping');
  });
})();
