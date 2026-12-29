import { createHmac } from 'node:crypto';
import type { IceServerConfig } from '@watchroom/shared';

export const DEFAULT_STUN_URLS = ['stun:stun.l.google.com:19302'];
export const DEFAULT_TURN_TTL_SECONDS = 3600;
export const DEFAULT_MAX_VIDEO_BITRATE_BPS = 6_000_000;
const MIN_VIDEO_BITRATE_BPS = 250_000;
const MAX_VIDEO_BITRATE_BPS = 25_000_000;

function parseUrlList(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function getMaxVideoBitrateBps(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number(env.STREAM_MAX_VIDEO_BITRATE_BPS);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_MAX_VIDEO_BITRATE_BPS;
  }
  return Math.min(Math.max(Math.round(parsed), MIN_VIDEO_BITRATE_BPS), MAX_VIDEO_BITRATE_BPS);
}

export function buildIceServers(
  memberId: string,
  env: NodeJS.ProcessEnv = process.env,
  nowMs: number = Date.now(),
): IceServerConfig[] {
  const stunUrls = parseUrlList(env.STUN_URLS);
  const iceServers: IceServerConfig[] = [];

  if (env.STUN_URLS === undefined) {
    iceServers.push({ urls: DEFAULT_STUN_URLS });
  } else if (stunUrls.length > 0) {
    iceServers.push({ urls: stunUrls });
  }

  const turnUrls = parseUrlList(env.TURN_URLS);
  const turnSecret = env.TURN_SECRET?.trim();

  if (turnUrls.length > 0 && turnSecret) {
    const rawTtl = Number(env.TURN_TTL_SECONDS);
    const ttlSeconds =
      Number.isFinite(rawTtl) && rawTtl > 0
        ? Math.min(Math.round(rawTtl), 86_400)
        : DEFAULT_TURN_TTL_SECONDS;
    const expiry = Math.floor(nowMs / 1000) + ttlSeconds;
    const username = `${expiry}:${memberId}`;
    const credential = createHmac('sha1', turnSecret).update(username).digest('base64');

    iceServers.push({
      urls: turnUrls,
      username,
      credential,
    });
  }

  return iceServers;
}
