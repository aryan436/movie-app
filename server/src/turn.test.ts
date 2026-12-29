import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_VIDEO_BITRATE_BPS,
  DEFAULT_STUN_URLS,
  buildIceServers,
  getMaxVideoBitrateBps,
} from './turn.js';

describe('turn config helper', () => {
  it('returns default STUN server when env vars are unset', () => {
    const servers = buildIceServers('member-1', {});
    expect(servers).toEqual([{ urls: DEFAULT_STUN_URLS }]);
  });

  it('mints short-lived HMAC-SHA1 TURN credentials without exposing TURN_SECRET', () => {
    const secret = 'super-permanent-secret-value';
    const nowMs = 1_700_000_000_000;
    const servers = buildIceServers(
      'member-abc',
      {
        STUN_URLS: 'stun:stun.example.com:3478',
        TURN_URLS: 'turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349',
        TURN_SECRET: secret,
        TURN_TTL_SECONDS: '1800',
      },
      nowMs,
    );

    expect(servers).toHaveLength(2);
    expect(servers[0]).toEqual({ urls: ['stun:stun.example.com:3478'] });

    const turn = servers[1];
    const expectedExpiry = Math.floor(nowMs / 1000) + 1800;
    const expectedUsername = `${expectedExpiry}:member-abc`;
    const expectedCredential = createHmac('sha1', secret).update(expectedUsername).digest('base64');

    expect(turn).toEqual({
      urls: ['turn:turn.example.com:3478?transport=udp', 'turns:turn.example.com:5349'],
      username: expectedUsername,
      credential: expectedCredential,
    });
    expect(JSON.stringify(servers)).not.toContain(secret);
  });

  it('omits TURN server when TURN_SECRET is missing', () => {
    const servers = buildIceServers('member-1', {
      STUN_URLS: '',
      TURN_URLS: 'turn:turn.example.com:3478',
    });
    expect(servers).toEqual([]);
  });

  it('parses configurable max video bitrate with sensible defaults and clamps', () => {
    expect(getMaxVideoBitrateBps({})).toBe(DEFAULT_MAX_VIDEO_BITRATE_BPS);
    expect(getMaxVideoBitrateBps({ STREAM_MAX_VIDEO_BITRATE_BPS: '4000000' })).toBe(4_000_000);
    expect(getMaxVideoBitrateBps({ STREAM_MAX_VIDEO_BITRATE_BPS: '100' })).toBe(250_000);
    expect(getMaxVideoBitrateBps({ STREAM_MAX_VIDEO_BITRATE_BPS: '999999999' })).toBe(25_000_000);
  });
});
