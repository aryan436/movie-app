# Sync protocol

## Events
| Direction | Event | Payload |
|---|---|---|
| client to server | `room:create` | name, mode? (`sync` \| `stream`) |
| client to server | `room:join` | roomId, name, token? |
| client to server | `file:set` | size, duration, hash |
| client to server | `member:ready` | ready |
| client to server | `member:buffering` | buffering |
| client to server | `playback:request` | action (play, pause, seek), position |
| client to server | `clock:ping` | clientSentAt |
| client to server | `chat:send` | text |
| client to server | `reaction:send` | emoji |
| client to server | `rtc:config` | (empty, ack returns `iceServers`) |
| client to server | `rtc:offer` | sdp (`RTCSessionDescriptionInit`, host only) |
| client to server | `rtc:answer` | sdp (`RTCSessionDescriptionInit`, viewer only) |
| client to server | `rtc:ice` | candidate (`RTCIceCandidateInit`) |
| client to server | `rtc:renegotiate` | (empty, viewer requests fresh offer) |
| server to client | `rtc:offer` | sdp |
| server to client | `rtc:answer` | sdp |
| server to client | `rtc:ice` | candidate |
| server to client | `rtc:renegotiate` | (empty) |
| client to server | `stream:time` | currentTime, duration (host only, throttled) |
| server to client | `stream:time` | currentTime, duration |
| server to client | `room:state` | roomId, mode, hostId, members, playback |
| server to client | `room:error` | code, message |
| server to client | `chat:message` | id, memberId, memberName, text, sentAt |
| server to client | `chat:history` | roomId, messages |
| server to client | `reaction:event` | id, memberId, memberName, emoji, sentAt |

`room:create` and `room:join` reply with `roomId`, `memberId`, and `token`. `clock:ping` replies with `serverTime`. `rtc:config` replies with `{ iceServers, maxVideoBitrateBps }` using short-lived TURN credentials when `TURN_SECRET` is configured.

## Clock offset
On join, and every 30 s, ping 5 times. Use the sample with the lowest round trip:
`offset = serverTime - (clientSentAt + roundTrip / 2)`
`serverNow = Date.now() + offset`

## Expected position
`playing ? position + max(0, serverNow - anchor) / 1000 : position`
Limit the result to the movie's duration.

## Server rules
- **Play:** allowed only when both are connected, ready and not buffering. Set `anchor = now + 500` so both start together.
- **Pause:** set `position` to the expected position now, `playing = false`.
- **Seek:** set the new position. If playing, set `anchor = now + 500`.
- Every change increases `seq` and is broadcast to both, including the sender.
- Process requests in arrival order. The latest wins.
- Buffering or disconnect pauses the room. It does not resume by itself.

## Client rules
- Ignore any state with an older `seq`.
- Pause: pause the video, then seek to `position`.
- Play: seek to the expected position and call `play()` at `anchor`.
- Controls only send requests. They do not change the video directly.
- **No echo loops:** video changes made by the app must not be sent back as requests.
- If the video is paused from outside the app (headphones, media keys, picture in picture), send a pause request.

## Drift correction (every 1 s while playing)
| Difference | Action |
|---|---|
| under 0.1 s | playbackRate 1 |
| 0.1 to 1 s | playbackRate 0.95 or 1.05 to close the gap |
| over 1 s | seek to the expected position |

## Edge cases
- **Autoplay blocked:** the Ready button click must unlock playback. If `play()` still fails, pause the room and show "Tap to join".
- **Background tab:** recompute and resync when the tab becomes visible.
- **Reconnect:** the token restores the same seat within 2 minutes, then the client applies the current state.
- **End of movie:** set `playing = false` at the duration.

## Stream my file mode (`mode === 'stream'`)
This mode keeps **Both have the file** (`mode === 'sync'`) unchanged.
- **Roles & host browser support:** the room creator is the `host`; the second member is the `viewer`. Only **desktop Chrome and Edge** are supported as host browsers (using `video.captureStream()`; no `mozCaptureStream` fallback).
- **Audio isolation:** host audio is routed through Web Audio with a separate gain node for the host's local speakers and an unaltered tap into the WebRTC `MediaStreamAudioDestinationNode`, so host mute/volume never changes what the viewer hears.
- **Bitrate limit & quality selector:** host chooses **6 Mbps (default)**, **10 Mbps**, or **15 Mbps** (host-only UI). Changes apply live via `RTCRtpSender.setParameters` without reconnecting and persist when the viewer reconnects. `rtc:config.maxVideoBitrateBps` (from `STREAM_MAX_VIDEO_BITRATE_BPS`, default `6_000_000`) stays the upper limit; options above it are disabled. Live stats display actual bitrate, resolution, and frame rate.
- **No file matching, no drift correction:** `file:set` hashing/comparison and the 1 s `playbackRate` drift loop are disabled in `'stream'` mode only.
- **Buffering rules:**
  - Viewer remote video `waiting` events never emit `member:buffering` and the server ignores `member:buffering: true` from the viewer in `'stream'` mode.
  - A short host buffer during a seek does not pause the room or leave it stuck paused (host suppresses buffering while seeking and during a brief post-seek grace window).
- **Playback control (Stage 2):** either peer sends `playback:request` (`play`, `pause`, `seek`). Server validates both are connected, ready, and not buffering for `play`, updates `playback` (`anchor = now`), increments `seq`, and broadcasts `room:state`.
  - The **host** applies `play`, `pause`, and `seek` to its local `<video>` (with echo prevention).
  - The **viewer** keeps its `<video srcObject={remoteStream}>` live without calling local `seek` or `playbackRate` adjustments, and renders the host's `currentTime` and `duration` received via `stream:time` (sent by the host ~every 500 ms while playing and immediately on pause/seek/metadata load).
- **Preventing freeze on seek/pause:** capture the `MediaStream` once from the host `<video>`, reuse the same `RTCRtpSender`s across pauses and seeks, and never tear down the peer connection on pause or seek. If a captured track ends or is replaced when changing files, swap tracks cleanly via `sender.replaceTrack()` (or re-offer when track layout changes).
- **Signaling & ICE:** only authenticated members in a `'stream'` room may call `rtc:config` or send signaling events. Server validates all signaling payloads with Zod (bounded SDP/candidate size), restricts `rtc:offer` and `stream:time` to the host, restricts `rtc:answer` and `rtc:renegotiate` to the viewer, and relays only JSON signaling to the peer.
- **Disconnect / refresh (Stage 3):** disconnect pauses the room (existing rule). On reconnect, clients fetch fresh `rtc:config` and the viewer emits `rtc:renegotiate`; the host builds a fresh peer connection, re-attaches its captured stream, and sends a new `rtc:offer`. If the host refreshed the page, it prompts the host to re-pick the file and starts a new offer once loaded.
- **Viewer autoplay blocked:** if `remoteVideo.play()` rejects, show "Tap to join"; clicking unlocks and plays the remote stream without breaking the host's stream.
- **Unsupported host browser:** if not desktop Chrome/Edge or `captureStream()` is unavailable, show a clear message and do not attempt to create an empty stream.
