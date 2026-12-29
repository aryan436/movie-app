# WatchRoom

Watch a movie together from two places. Each person opens their own copy of the file, and the app keeps play, pause and seek in sync. Video never leaves your device.

## Commands
```bash
npm install
npm run dev       # starts shared watch, server (:3010), and client (:5173)
npm run build     # builds shared, server, and client
npm start         # serves built client + WebSocket on one Node process
npm run typecheck # strict TypeScript check across workspaces
npm run lint      # ESLint across workspaces
npm test          # Vitest unit tests
npm run test:e2e  # Two-browser Playwright E2E tests (run npm run build first)
```

## Use
1. Create a room and copy the invite link.
2. Both choose the same local movie file (MP4 H.264 + AAC or WebM recommended).
3. Optional: load local `.vtt` or `.srt` subtitles (converted to VTT locally).
4. Both click **Ready**, then either person can play, pause, or seek.
5. Shortcuts: `Space` (play/pause), `←` / `→` (seek 10 s), `F` (fullscreen).

## Deploy with HTTPS
- **Single instance required:** rooms are held in memory (no database).
- **HTTPS required:** `crypto.subtle` (SHA-256 fingerprinting) only works on HTTPS or `localhost`.
- **WebSockets required:** ensure your host supports Socket.IO WebSocket upgrades.
- **Build & start on any Node host (Render, Railway, Fly.io, VPS behind Caddy/Nginx):**
  - Build command: `npm ci && npm run build`
  - Start command: `npm start`
  - Environment variables:
    - `NODE_ENV=production`
    - `PORT` (provided by your host; defaults to `3010`)
    - `CLIENT_ORIGIN` (optional, comma-separated; leave unset when client and server share the same origin)
    - `STUN_URLS` (optional, comma-separated; defaults to `stun:stun.l.google.com:19302`)
    - `TURN_URLS` (optional, comma-separated TURN/TURNS URLs for **Stream my file** mode across strict NATs)
    - `TURN_SECRET` (optional, permanent coturn `use-auth-secret` shared secret — stays strictly on the server; short-lived credentials are generated per room member)
    - `TURN_TTL_SECONDS` (optional, lifetime of generated TURN credentials in seconds; defaults to `3600`)
    - `STREAM_MAX_VIDEO_BITRATE_BPS` (optional, upper bitrate limit in bps for **Stream my file** mode; defaults to `6000000`. Set e.g. `15000000` to unlock the 10 and 15 Mbps host quality options)
  - Health check path: `/api/health`

## Manual checklist (two devices, two networks)
See [TESTING.md](TESTING.md) for the final real-world checks:
- Difference stays under 300 ms after 30 minutes
- Throttled network pauses both while one buffers
- Switching tabs or locking the phone recovers correctly
- iPhone Safari and Android Chrome work
- No video data appears in the browser's network tab

## Project documents
- `AGENTS.md`: rules for the coding agent
- `REQUIREMENTS.md`: what to build
- `ARCHITECTURE.md`: structure and data
- `SYNC_PROTOCOL.md`: how syncing works
- `TASKS.md`: build order
- `TESTING.md`: how to verify
