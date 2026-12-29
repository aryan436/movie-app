# Architecture

```
Both have the file mode:
Browser A (local file) <--Socket.IO--> Server <--Socket.IO--> Browser B (local file)
                              room state only, no video

Stream my file mode:
Host Browser (local file) <--Socket.IO signaling/state--> Server <--Socket.IO signaling/state--> Viewer Browser
        \                                                                                            /
         \______________________ WebRTC P2P media (video.captureStream) ____________________________/
                                 (optional TURN relay via env config; never app server)
```

## Folders
```
client/src/
  pages/        Home, Room
  components/   Player, Controls, FilePicker, StatusBar, ChatPanel, Reactions
  sync/         clockOffset, expectedPosition, driftCorrection, useSyncedVideo
  stream/       useHostStream, useViewerStream, rtcHelpers
  lib/          fingerprint, subtitles, socket
server/src/     index, rooms, handlers, cleanup, turn
shared/src/     events, types, schemas
```

## Room state
```ts
type RoomMode = 'sync' | 'stream';

type Playback = {
  playing: boolean;
  position: number;   // seconds, at the moment of anchor
  anchor: number;     // server time in ms
  seq: number;        // increases on every change
};

type Member = {
  id: string;
  token: string;      // private, for reconnecting
  name: string;
  file?: { size: number; duration: number; hash: string };
  ready: boolean;
  buffering: boolean;
  connected: boolean;
};

type ChatMessage = {
  id: string;
  memberId: string;
  memberName: string;
  text: string;       // validated plain text, 1..500 chars
  sentAt: number;     // server time in ms
};

type ReactionEvent = {
  id: string;
  memberId: string;
  memberName: string;
  emoji: ReactionEmoji; // fixed allowlist
  sentAt: number;       // server time in ms
};

type Room = {
  id: string;
  mode: RoomMode;
  hostId: string;
  members: Member[];
  playback: Playback;
  messages: ChatMessage[];
  streamMeta?: { duration: number; currentTime: number };
};
```
Never send one member's token to the other.
Chat messages and reactions are broadcast on dedicated events (`chat:send`, `chat:message`, `chat:history`, `reaction:send`, `reaction:event`) and never modify `playback` or `seq`. Chat history is held in memory only (capped at 200 messages per room).

## WebRTC / TURN configuration
- Server reads `STUN_URLS`, `TURN_URLS`, `TURN_SECRET`, `TURN_TTL_SECONDS`, and `STREAM_MAX_VIDEO_BITRATE_BPS` (default `6000000` bps) from environment variables. The host-only quality selector offers 6 (default), 10, and 15 Mbps, capped by `STREAM_MAX_VIDEO_BITRATE_BPS`, applied live via `RTCRtpSender.setParameters`, and kept across viewer reconnects.
- When `TURN_SECRET` and `TURN_URLS` are configured, `server/src/turn.ts` generates short-lived HMAC-SHA1 TURN REST credentials (`username = "<expiry>:<memberId>"`, `credential = base64(HMAC-SHA1(TURN_SECRET, username))`) on `rtc:config` requests from authenticated members in `'stream'` rooms.
- `TURN_SECRET` is never sent to clients.
- Host audio is routed via Web Audio (`MediaElementAudioSourceNode` split directly to `MediaStreamAudioDestinationNode` for the viewer and through a separate `GainNode` to `AudioContext.destination` for the host's speakers) so host mute/volume never affects the viewer's audio.
- Video bytes never pass through or get stored on the app server.

## Deployment
- One Node service serves the built client and the WebSocket.
- HTTPS is required: the browser hashing API (`crypto.subtle`) only works on HTTPS or localhost.
- The host must support WebSockets.
- Run a single instance, since rooms are held in memory.
