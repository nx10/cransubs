# CRAN submission tracker

An unofficial tracker for R package submissions in the CRAN incoming queue, at https://nx10.github.io/cransubs. It is a static SvelteKit site that reads queue snapshots from the [cransubs-server](https://github.com/nx10/cransubs-server) API. It is not affiliated with CRAN or the R Project.

## Development

Requires Node 22.17+, 24 or 26+.

```sh
npm ci
npm run dev       # http://localhost:5173/
```

The API defaults to `https://cransubs.fly.dev`; set `VITE_API_URL` (e.g. in `.env.local`) to use another server.

```sh
npm test          # vitest unit tests
npm run check     # svelte-check / TypeScript
npm run lint      # prettier --check + eslint
npm run build     # static site in build/
```

Pushes to `main` are checked, built and deployed to GitHub Pages by `.github/workflows/deploy.yaml`.

Favicons generated from the Roboto font (Copyright 2011 Google Inc., Apache License 2.0).
