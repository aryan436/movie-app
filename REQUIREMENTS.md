# Requirements

## Rooms
- Create a room with a random, hard-to-guess ID and a copyable invite link.
- The room creator chooses the mode:
  - **Both have the file** (default): existing synced local playback mode.
  - **Stream my file**: host plays the local file and streams it directly to the viewer over WebRTC.
- Maximum 2 people. A third sees "Room is full".
- Each person enters a display name. No sign-up.
- An empty room is deleted after 10 minutes.

## Movie file
- Pick by button or drag and drop.
- Play it with `URL.createObjectURL`. Revoke the URL when the file changes.
- Support MP4 (H.264 + AAC) and WebM. If the browser cannot play a file, say so clearly. MKV and AC3 audio often fail.
- In **Both have the file** mode:
  - Compare files using size, duration and a SHA-256 hash of the first and last 2 MB.
  - If they differ, warn both people and show the difference. Allow "Watch anyway".
- In **Stream my file** mode:
  - Only the host picks a file. File matching is turned off.
  - Only **desktop Chrome and Edge** are supported as the host browser (`video.captureStream()` with no `mozCaptureStream` fallback). Other browsers show a clear message recommending desktop Chrome/Edge or **Both have the file** mode.
  - Video is sent peer-to-peer over WebRTC and must never pass through or be stored on the app server.
  - Default video bitrate cap is **6 Mbps**; hosts have a **host-only quality selector** with **6 (default)**, **10**, and **15 Mbps** options, applied live via `RTCRtpSender.setParameters` without reconnecting and preserved when the viewer reconnects.
  - The server environment variable `STREAM_MAX_VIDEO_BITRATE_BPS` (default `6000000`) stays the upper limit; options above it are disabled in the selector.
  - The host's mute and volume controls must never change the audio level the viewer hears (host audio is routed through Web Audio with a separate gain node for the host's speakers).

## Playback
- Play, pause and seek by either person apply to both.
- Custom controls: play/pause, seek bar, time, volume, fullscreen.
- In **Stream my file** mode, the viewer sends play/pause/seek requests, the host's player applies them, and the viewer displays the host's time and duration. Drift correction is turned off in this mode only.
- In **Stream my file** mode, the viewer's remote video `waiting` events must not pause the room, and a short host buffer during a seek must not leave the room paused.
- Seeking and pausing in **Stream my file** mode must not freeze the viewer's stream.
- Volume, mute and fullscreen are personal and not synced.
- Keyboard: Space (play/pause), arrows (seek 10 s), F (fullscreen).
- Optional local subtitles: `.vtt`, and `.srt` converted to VTT.

## WebRTC connection (Stream my file mode)
- Signaling (offer, answer, ICE candidates) uses the existing Socket.IO connection.
- STUN and TURN settings come from server environment variables. Never expose a permanent TURN secret to the client; generate short-lived credentials server-side.
- Show the WebRTC connection state (`Waiting`, `Connecting`, `Connected`, `Reconnecting`, `Failed`), live **resolution, frame rate, and bitrate** stats, and a clear error message with a retry option if the connection fails.
- If the viewer's browser blocks autoplay, show "Tap to join".
- On disconnect or refresh, pause playback and renegotiate the WebRTC connection on reconnect.

## Status shown to users
- Who is in the room, and each person's state: choosing file, ready, buffering, disconnected.
- Who paused or seeked, for example "Asha paused".

## Text chat and emoji reactions
- Send short text messages inside a room. Messages are validated and length-limited on the server (1–500 characters after trimming).
- Messages are rendered as plain text only (no HTML or markdown execution).
- Chat history lives in memory only (capped at the most recent 200 messages per room) and is cleared when the room expires. Reconnecting within 2 minutes restores recent messages.
- Send quick emoji reactions from a fixed allowlist (`👍`, `❤️`, `😂`, `😮`, `😢`, `👏`, `🔥`, `🍿`). Reactions appear briefly as a floating overlay with the sender's name.
- Typing in the chat input must not trigger playback keyboard shortcuts (`Space`, arrow keys, `F`).
- Chat and reactions are independent of playback state and must not modify sync logic.

## Quality targets
- Playback difference under 300 ms on a normal home connection.
- Pause reaches the other person within 500 ms.
- Works on current Chrome, Edge, Firefox and Safari, on desktop and mobile.
- Dark theme, responsive layout.

## Not in version 1
Video or voice chat, groups larger than 2, sending the file between users, persistent chat history.
