import { describe, expect, it } from 'vitest';
import {
  chatSendSchema,
  clockPingSchema,
  fileSetSchema,
  memberBufferingSchema,
  memberReadySchema,
  playbackRequestSchema,
  reactionSendSchema,
  roomCreateSchema,
  roomJoinSchema,
  rtcIceSchema,
  rtcSdpSchema,
  streamTimeSchema,
} from './schemas.js';
import { CHAT_MESSAGE_MAX_LENGTH } from './types.js';

const VALID_HASH = 'a'.repeat(64);
const VALID_TOKEN = 't'.repeat(32);

describe('shared schemas', () => {
  it('accepts valid room:create and trims display name', () => {
    const result = roomCreateSchema.safeParse({ name: '  Asha  ' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe('Asha');
    }
  });

  it('rejects empty or overly long names', () => {
    expect(roomCreateSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(roomCreateSchema.safeParse({ name: 'a'.repeat(41) }).success).toBe(false);
    expect(roomCreateSchema.safeParse({}).success).toBe(false);
  });

  it('validates room:join with optional token', () => {
    expect(roomJoinSchema.safeParse({ roomId: 'abc12345_XYZ', name: 'Dev' }).success).toBe(true);
    expect(
      roomJoinSchema.safeParse({ roomId: 'abc12345_XYZ', name: 'Dev', token: VALID_TOKEN }).success,
    ).toBe(true);
    expect(roomJoinSchema.safeParse({ roomId: 'bad', name: 'Dev' }).success).toBe(false);
    expect(roomJoinSchema.safeParse({ roomId: 'valid/room', name: 'Dev' }).success).toBe(false);
    expect(roomJoinSchema.safeParse({ roomId: 'abc12345_XYZ', name: 'Dev', token: 'short' }).success).toBe(
      false,
    );
  });

  it('validates file:set and normalizes SHA-256 hash to lowercase', () => {
    const upper = 'F'.repeat(64);
    const result = fileSetSchema.safeParse({ size: 1024, duration: 120.5, hash: upper });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.hash).toBe(upper.toLowerCase());
    }

    expect(fileSetSchema.safeParse({ size: -1, duration: 120, hash: VALID_HASH }).success).toBe(false);
    expect(fileSetSchema.safeParse({ size: 12.5, duration: 120, hash: VALID_HASH }).success).toBe(false);
    expect(fileSetSchema.safeParse({ size: 100, duration: 0, hash: VALID_HASH }).success).toBe(false);
    expect(fileSetSchema.safeParse({ size: 100, duration: 10, hash: 'not-a-hash' }).success).toBe(false);
  });

  it('validates member ready and buffering flags', () => {
    expect(memberReadySchema.safeParse({ ready: true }).success).toBe(true);
    expect(memberReadySchema.safeParse({ ready: 'true' }).success).toBe(false);
    expect(memberBufferingSchema.safeParse({ buffering: false }).success).toBe(true);
    expect(memberBufferingSchema.safeParse({}).success).toBe(false);
  });

  it('validates playback:request', () => {
    expect(playbackRequestSchema.safeParse({ action: 'play', position: 0 }).success).toBe(true);
    expect(playbackRequestSchema.safeParse({ action: 'pause', position: 42.3 }).success).toBe(true);
    expect(playbackRequestSchema.safeParse({ action: 'seek', position: 99 }).success).toBe(true);
    expect(playbackRequestSchema.safeParse({ action: 'stop', position: 0 }).success).toBe(false);
    expect(playbackRequestSchema.safeParse({ action: 'seek', position: -5 }).success).toBe(false);
    expect(playbackRequestSchema.safeParse({ action: 'seek', position: Number.NaN }).success).toBe(false);
  });

  it('validates clock:ping', () => {
    expect(clockPingSchema.safeParse({ clientSentAt: Date.now() }).success).toBe(true);
    expect(clockPingSchema.safeParse({ clientSentAt: -1 }).success).toBe(false);
    expect(clockPingSchema.safeParse({ clientSentAt: '123' }).success).toBe(false);
  });

  it('validates chat:send and rejects empty or overly long messages', () => {
    const valid = chatSendSchema.safeParse({ text: '  hello <script>alert(1)</script>  ' });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.text).toBe('hello <script>alert(1)</script>');
    }

    expect(chatSendSchema.safeParse({ text: '   ' }).success).toBe(false);
    expect(chatSendSchema.safeParse({ text: '' }).success).toBe(false);
    expect(chatSendSchema.safeParse({ text: 'x'.repeat(CHAT_MESSAGE_MAX_LENGTH) }).success).toBe(true);
    expect(chatSendSchema.safeParse({ text: 'x'.repeat(CHAT_MESSAGE_MAX_LENGTH + 1) }).success).toBe(
      false,
    );
    expect(chatSendSchema.safeParse({}).success).toBe(false);
  });

  it('validates reaction:send against the fixed emoji allowlist', () => {
    expect(reactionSendSchema.safeParse({ emoji: '🍿' }).success).toBe(true);
    expect(reactionSendSchema.safeParse({ emoji: '❤️' }).success).toBe(true);
    expect(reactionSendSchema.safeParse({ emoji: '💀' }).success).toBe(false);
    expect(reactionSendSchema.safeParse({ emoji: '<b>hi</b>' }).success).toBe(false);
    expect(reactionSendSchema.safeParse({ emoji: '' }).success).toBe(false);
  });

  it('validates room mode and WebRTC signaling schemas', () => {
    expect(roomCreateSchema.safeParse({ name: 'Asha', mode: 'stream' }).success).toBe(true);
    expect(roomCreateSchema.safeParse({ name: 'Asha', mode: 'sync' }).success).toBe(true);
    expect(roomCreateSchema.safeParse({ name: 'Asha', mode: 'other' }).success).toBe(false);

    expect(rtcSdpSchema.safeParse({ sdp: { type: 'offer', sdp: 'v=0\r\n' } }).success).toBe(true);
    expect(rtcSdpSchema.safeParse({ sdp: { type: 'offer', sdp: '' } }).success).toBe(false);
    expect(rtcSdpSchema.safeParse({ sdp: { type: 'pranswer', sdp: 'v=0' } }).success).toBe(false);

    expect(
      rtcIceSchema.safeParse({
        candidate: { candidate: 'candidate:1 1 udp 2122260223 127.0.0.1 1234 typ host', sdpMid: '0', sdpMLineIndex: 0 },
      }).success,
    ).toBe(true);
    expect(rtcIceSchema.safeParse({ candidate: { candidate: 'x', sdpMLineIndex: -1 } }).success).toBe(
      false,
    );

    expect(streamTimeSchema.safeParse({ currentTime: 12.5, duration: 120 }).success).toBe(true);
    expect(streamTimeSchema.safeParse({ currentTime: -1, duration: 120 }).success).toBe(false);
  });
});
