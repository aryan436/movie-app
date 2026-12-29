# Build phases

## 1. Setup
- [x] Workspaces, TypeScript, lint, dev script
- [x] Shared event types and schemas

## 2. Rooms
- [x] Create and join, invite link, 2-person limit
- [x] Member list, reconnect, cleanup

## 3. Local player
- [x] File picker and custom controls
- [x] Unsupported format message
- [x] Fingerprint and mismatch warning

## 4. Sync
- [x] Server playback state
- [x] Clock offset and expected position, with unit tests
- [x] Play, pause, seek, Ready gate
- [x] Drift correction, buffering, echo prevention

## 5. Polish
- [x] Status messages, keyboard shortcuts, subtitles
- [x] Mobile layout

## 6. Ship
- [x] End-to-end tests
- [ ] Deploy with HTTPS
- [ ] Complete the manual checks in TESTING.md

## 7. Chat & reactions
- [x] Update docs (`REQUIREMENTS.md`, `ARCHITECTURE.md`, `TASKS.md`, `TESTING.md`)
- [x] Shared event types and Zod schemas for chat & reactions
- [x] Server in-memory chat history (capped) and validated handlers
- [x] Client chat panel (plain text) and emoji reactions overlay
- [x] Shortcut isolation while typing, unit tests, and E2E tests

## 8. Stream my file mode (WebRTC)
- [x] Update docs (`REQUIREMENTS.md`, `ARCHITECTURE.md`, `SYNC_PROTOCOL.md`, `TASKS.md`, `TESTING.md`, `README.md`)
- [x] Stage 1: One-way video and audio (desktop Chrome/Edge host, Web Audio isolation, ~6 Mbps cap, stats, TURN helper, signaling)
- [x] Stage 2: Synced controls (host/viewer play, pause, seek, host time/duration, buffering rules, non-freeze seek/pause)
- [x] Stage 3: Disconnect/refresh pause + renegotiation on reconnect + retry on failure
- [x] Host-only quality selector (6 / 10 / 15 Mbps) capped by `STREAM_MAX_VIDEO_BITRATE_BPS`, live `setParameters`, kept on reconnect, plus FPS stats
