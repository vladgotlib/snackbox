# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Snackbox is a lightweight collection of web games, small tools, and math toys (calculators and visualizations). No frameworks, no build step — just static HTML, CSS, and JavaScript served via Cloudflare Pages.

## Tech Stack

- Vanilla HTML, CSS, JavaScript — no frameworks, no bundlers, no transpilers
- Each game/tool/calculator is its own standalone HTML page
- No build step. Files are served as-is.

## Project Structure

```
index.html          — Front page: a vending machine stocked with every item
home/               — Front page style.css, script.js, coil art and paper-bag.svg
games/              — Browser games (each in its own subdirectory)
  game-name/
    index.html
    style.css
    script.js
tools/              — Small utilities (each in its own subdirectory)
  tool-name/
    index.html
    style.css
    script.js
math/               — Calculators and math visualizations (each in its own subdirectory)
  item-name/
    index.html
    style.css
    script.js
shared/             — Shared CSS/JS (e.g. common styles, nav)
  style.css
_redirects          — Cloudflare Pages redirects (e.g. old /calculators/ URLs → /math/)
```

## Development

Serve locally with any static file server:
```
npx serve .
# or
python -m http.server 8000
```

No install, no build, no compile. Just open files in a browser.

## Deployment

Hosted on Cloudflare Pages. Push to `main` triggers deploy. Build command: none. Output directory: `/` (repo root).

## Conventions

- Each item lives in its own subdirectory under its category (`games/`, `tools/`, `math/`)
- Every subdirectory has its own `index.html`, `style.css`, and `script.js` — fully self-contained
- The front page (`index.html`) is a vending machine. Each item is one `<li class="slot slot--games|math|tools">` with its link, picture, name and one-line description, grouped Games, Math, Tools. `home/script.js` fills the rest of the last shelf with empty coils.
- Each item has a `snack.svg` in its folder (viewBox `0 0 120 150`, standing on the bottom edge, lettering drawn as paths because SVG images can't load web fonts). Until it has one, the front page can point at `home/paper-bag.svg`.
- Keep things minimal. No unnecessary dependencies, libraries, or abstractions.
- Shared styles (nav, layout, typography) go in `shared/style.css`
- JavaScript follows the "JavaScript Style" section below.
- Every app page uses the same top nav: a `← Home` back link, the app name centered as `<h1 class="nav__title">` (the front-page card name, without the emoji), and the theme toggle. Apps don't repeat their name in the page body. Copy the `<header class="nav">` block from any existing app.

## JavaScript Style

Write current JavaScript. There is no transpiler, so the bar is "runs natively in current Chrome, Firefox, and Safari" — no legacy-browser fallbacks, and no old idioms kept out of habit.

- `const` by default, `let` only for bindings that get reassigned. Never `var`.
- Arrow functions for callbacks and small helpers.
- Template literals instead of `+` string concatenation.
- `for...of` and array methods (`map`, `filter`, `some`, `includes`, `at`, …) instead of index loops. A plain counting loop is fine when the number itself is the point.
- Destructuring, spread, default parameters, optional chaining (`?.`), and nullish coalescing (`??`) where they make the code shorter or clearer.
- `async`/`await` and `fetch`, not `.then()` chains or `XMLHttpRequest`.
- `===` and `!==`.
- Wrap each page script in `(() => { 'use strict'; … })();` so nothing leaks into the global scope. Scripts are classic `<script src>` files, not modules. The one exception is a function an inline HTML handler calls, such as `toggleTheme` in `shared/theme.js`.
- Build DOM from anything a user typed with `textContent`, `createElement`, `append`, and `replaceChildren`. `innerHTML` is only for markup written in the source.
- Before calling JS work done, re-read it for outdated patterns: `var`, `arguments`, `.apply`, `indexOf(…) !== -1`, `substr`, `Object.assign({}, …)`, `getElementsBy*`, `function` callbacks that could be arrows.

Many older files still use `var` and the older idioms. Don't rewrite them as a side effect of an unrelated change. New code added to them is written in the modern style; converting a whole file is its own change.
