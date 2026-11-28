# CRAN submission tracker

Website: https://nx10.github.io/cransubs

Server repo: https://github.com/nx10/cransubs-server

An unofficial tracker for R package submissions in the CRAN incoming queue. It is not affiliated with CRAN or the R Project.

## How it works

- This repository is a static frontend. It is prerendered with SvelteKit and served from GitHub Pages.
- In the browser, the page fetches the current queue snapshot from the [cransubs-server](https://github.com/nx10/cransubs-server) API (`GET /snap`). It refreshes in the background, aligned to the server's capture interval, and pauses while the tab is hidden.
- The backend lazily reads the CRAN incoming directory (https://cran.r-project.org/incoming/, via FTP) and caches it in memory. When nobody is looking at the page, there is no traffic to CRAN, and concurrent users do not add traffic either.
- A big shout-out to the CRAN team members who review many packages every week.

## Development

Stack: SvelteKit 2 (Svelte 5 runes), `@sveltejs/adapter-static`, Tailwind CSS 4, shadcn-svelte (bits-ui), date-fns and TypeScript. Node 22.12 or newer is required; CI uses Node 24.

```sh
npm ci              # install dependencies
npm run dev         # dev server at http://localhost:5173/
npm run check       # svelte-check / TypeScript
npm run lint        # prettier --check + eslint
npm run format      # prettier --write
npm test            # vitest unit tests
npm run build       # static site in build/ (base path /cransubs)
npm run preview     # serve the build at http://localhost:4173/cransubs/
```

### API URL

The API base URL defaults to `https://cransubs.fly.dev`. To use another server, such as a local cransubs-server, set `VITE_API_URL` at dev or build time:

```sh
VITE_API_URL=http://localhost:8080 npm run dev
```

You can also put it in a `.env.local` file (git-ignored). The value is baked into the build.

### Deployment

Every push to `main` runs `.github/workflows/deploy.yaml`, which checks, lints, tests and builds the site, then deploys it to GitHub Pages.

## Alternatives

- [r-hub/cransays CRAN incoming dashboard (website)](https://r-hub.github.io/cransays/articles/dashboard.html)
- [CRAN incoming directory (website)](https://cran.r-project.org/incoming/)
- [foghorn (R package)](https://cran.r-project.org/web/packages/foghorn/index.html)

## References

- [R journal (2018): Changes on CRAN (Kurt Hornik, Uwe Ligges and Achim Zeileis)](https://journal.r-project.org/archive/2018-1/cran.pdf)
- [[R-pkg-devel] Meaning and consequences of action pending in the submission pipeline](https://stat.ethz.ch/pipermail/r-package-devel/2019q1/003631.html)
- [CRAN Analysis: Edgar Ruiz (2018)](https://github.com/edgararuiz-zz/cran-stages)
