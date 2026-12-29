# Testing

## Unit
- Clock offset picks the lowest round trip.
- Expected position: playing, paused, before anchor, past the end.
- Drift correction at each threshold.
- Server rejects play until both are ready.
- Invalid messages are rejected.
- Chat messages reject empty/whitespace-only and over-500-char payloads.
- Chat history stays capped in memory and does not mutate playback state or `seq`.
- Reactions reject emojis outside the allowlist.
- Room mode defaults to `sync` and preserves `hostId`.
- TURN credential helper generates short-lived HMAC-SHA1 credentials without returning `TURN_SECRET`.
- Signaling schemas reject invalid SDP/ICE payloads and enforce host/viewer roles.
- Stream mode allows play without file matching metadata while preserving the Ready gate.
- Stream mode ignores viewer `member:buffering` events so they never pause the room.
- Host browser detection accepts desktop Chrome/Edge only and rejects Firefox, Safari, and mobile browsers.
- Quality selector clamps selected bitrate to `STREAM_MAX_VIDEO_BITRATE_BPS` and flags options above the server limit as disabled.

## End to end (two browser contexts, short test video)
- [x] A plays, B plays
- [x] A pauses, B pauses, and the reverse
- [x] Seeking moves both
- [x] A third person is refused
- [x] Different files trigger a warning
- [x] Disconnect pauses the other person
- [x] Reconnect restores the position
- [x] Pressing play and pause rapidly leaves both in the same state
- [x] A sends a chat message, B receives it as plain text (HTML tags not executed)
- [x] Typing Space, arrows, or F in chat does not play, pause, seek, or fullscreen
- [x] Emoji reaction sent by one person appears briefly for both
- [x] Reconnecting restores recent in-memory chat messages
- [x] Stream mode (Stage 1): only host picks a file; viewer receives live WebRTC video and audio (no file matching banner); actual resolution and bitrate logged
- [x] Stream mode (Stage 1): muting or setting volume to 0 on host does not change viewer audio level
- [x] Stream mode (Stage 1): no video data passes through the app server
- [x] Stream mode (Stage 2): both host and viewer can play, pause, and seek; viewer shows host time and duration
- [x] Stream mode (Stage 2): pausing and seeking do not freeze the viewer's stream (frames keep advancing after resume)
- [x] Stream mode (Stage 2): viewer remote video `waiting` event and short host seek buffer do not pause the room
- [x] Stream mode (Stage 3): viewer disconnect pauses host, and viewer refresh/reconnect renegotiates and resumes cleanly
- [x] Stream mode: host-only quality selector (6/10/15 Mbps) applies live without reconnecting, disables options above server cap, keeps selection after viewer reconnect, and shows actual bitrate, resolution, and fps

## Manual (two devices, two networks)
- [ ] Difference stays under 300 ms after 30 minutes
- [ ] Throttled network pauses both while one buffers
- [ ] Switching tabs or locking the phone recovers correctly
- [ ] iPhone Safari and Android Chrome work
- [ ] No video data appears in the browser's network tab
- [ ] Stream mode works across two different networks with STUN/TURN configured
- [ ] Stream mode shows clear unsupported message on non-Chrome/Edge host browser (e.g., Firefox, Safari, mobile)
