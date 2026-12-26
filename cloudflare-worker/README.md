# KinoVault Live TV Proxy (Cloudflare Worker)

Relays public HTTP/HTTPS HLS streams for the static GitHub Pages build of KinoVault by upgrading `http://` feeds to `https://`, rewriting `.m3u8` segment URLs, and adding CORS headers while blocking localhost/private-network SSRF targets.

## Quick Deploy (Free Cloudflare Workers Plan)

1. Run from `cloudflare-worker/`:
   ```bash
   npx wrangler login
   npx wrangler deploy
   ```
2. Copy the deployed URL (for example `https://kinovault-live-proxy.<your-subdomain>.workers.dev`).
3. Either:
   - Paste it in KinoVault **Settings → Live TV Stream Proxy** and click **Verify & Save**, or
   - Add it as a GitHub repository secret named `VITE_LIVE_PROXY_URL` so GitHub Pages builds include it automatically for every visitor.
