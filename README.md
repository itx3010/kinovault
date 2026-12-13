# KinoVault

Movie and TV discovery web app with unified TMDB catalog/search, Internet Archive public-domain full-length movie streaming, IMDb-to-TMDB resolution, and a JSON-configurable multi-server 16:9 cinema player.

## Live Demo (GitHub Pages)

Access the hosted web app directly at:
**https://itx3010.github.io/kinovault/**

- **Public-domain full movies** (Internet Archive) stream immediately with no API key required.
- **TMDB catalog, search & IMDb resolver**: click the top-right provider badge and paste your own TMDB API key — it is saved only in your browser's `localStorage` and never stored in the repository.
- **Custom player sources**: configure `PLAYER_BASE_URL` or your own servers JSON in the browser-local settings dialog.

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   Set `TMDB_API_KEY` (and optional `PLAYER_BASE_URL` / `PORT`) in `.env`.
3. Configure player sources:
   ```bash
   cp server/servers.example.json server/servers.json
   ```
   Edit `server/servers.json` with your authorized or self-hosted embed templates. Both `.env` and `server/servers.json` are gitignored.
4. Build and start:
   ```bash
   npm run build
   npm start
   ```
   Open `http://127.0.0.1:3001`.

## Scripts

- `npm run dev` — Run Vite frontend + Node API server in development mode
- `npm run build` — TypeScript check (`tsc --noEmit`) and production Vite build
- `npm start` — Serve production build and API on `PORT` (default `3001`)
- `npm test` — Run API and streaming verification tests
