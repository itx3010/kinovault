# 101 (formerly KinoVault)

Movie, TV, and Live TV streaming web and Android app with unified TMDB catalog/search, Netflix-style profiles, offline downloads, verified Live TV channels, and a JSON-configurable multi-server 16:9 cinema player.

## Live Demo (GitHub Pages)

Access the hosted web app directly at:
**https://itx3010.github.io/kinovault/**

- **TMDB catalog, search & IMDb resolver**: open Settings and paste your own TMDB API key — it is saved only in your browser's `localStorage` and never stored in the repository.
- **Custom player sources**: configure `PLAYER_BASE_URL` or your own servers JSON in the browser-local settings dialog.

## Android Downloads

Get the latest APKs from [GitHub Releases (`v1.3.0`)](https://github.com/itx3010/kinovault/releases/tag/v1.3.0):

- **Full Android & Android TV (`101-1.3.0-android.apk`, ~143 MB):** [Download Full APK](https://github.com/itx3010/kinovault/releases/download/v1.3.0/101-1.3.0-android.apk) — standalone build with bundled GeckoView (`com.itx3010.kinovault`).
- **Lite Android (`KinoVault-Lite-1.2.1-android.apk`, ~1.9 MB):** [Download Lite APK](https://github.com/itx3010/kinovault/releases/download/v1.3.0/KinoVault-Lite-1.2.1-android.apk) — ultra-lightweight edition (`com.itx3010.kinovault.lite`, Android 5.0+) that installs side-by-side with the full app.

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
- `npm test` — Run API, migration, and filter verification tests
