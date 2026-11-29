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
index.html          — Front page listing all items by category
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
- The front page (`index.html`) is a static listing organized into three sections: Games, Tools, Math
- Keep things minimal. No unnecessary dependencies, libraries, or abstractions.
- Shared styles (nav, layout, typography) go in `shared/style.css`
- Every app page uses the same top nav: a `← Home` back link, the app name centered as `<h1 class="nav__title">` (the front-page card name, without the emoji), and the theme toggle. Apps don't repeat their name in the page body. Copy the `<header class="nav">` block from any existing app.
