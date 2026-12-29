import type { Playback } from '@watchroom/shared';

export function computeExpectedPosition(
  playback: Pick<Playback, 'playing' | 'position' | 'anchor'>,
  serverNowMs: number,
  duration: number | null,
): number {
  const raw = playback.playing
    ? playback.position + Math.max(0, serverNowMs - playback.anchor) / 1000
    : playback.position;

  const nonNegative = Math.max(0, raw);
  if (duration !== null && Number.isFinite(duration) && duration >= 0) {
    return Math.min(nonNegative, duration);
  }
  return nonNegative;
}
