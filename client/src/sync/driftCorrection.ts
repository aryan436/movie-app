export type DriftCorrection = {
  playbackRate: number;
  seekTo: number | null;
};

export const DRIFT_DEADZONE_SECONDS = 0.1;
export const DRIFT_SEEK_THRESHOLD_SECONDS = 1;
export const DRIFT_SLOW_RATE = 0.95;
export const DRIFT_FAST_RATE = 1.05;

const FLOAT_EPSILON = 1e-9;

export function computeDriftCorrection(
  actualPosition: number,
  expectedPosition: number,
): DriftCorrection {
  const diff = expectedPosition - actualPosition;
  const absDiff = Math.abs(diff);

  if (absDiff + FLOAT_EPSILON < DRIFT_DEADZONE_SECONDS) {
    return { playbackRate: 1, seekTo: null };
  }

  if (absDiff <= DRIFT_SEEK_THRESHOLD_SECONDS + FLOAT_EPSILON) {
    return {
      playbackRate: diff > 0 ? DRIFT_FAST_RATE : DRIFT_SLOW_RATE,
      seekTo: null,
    };
  }

  return {
    playbackRate: 1,
    seekTo: expectedPosition,
  };
}
