import { describe, expect, it } from 'vitest';
import { computeClockOffsetSample, getServerNow, pickBestOffset } from './clockOffset.js';
import {
  DRIFT_FAST_RATE,
  DRIFT_SLOW_RATE,
  computeDriftCorrection,
} from './driftCorrection.js';
import { computeExpectedPosition } from './expectedPosition.js';

describe('clockOffset', () => {
  it('computes offset from midpoint of round trip', () => {
    const sample = computeClockOffsetSample({
      clientSentAt: 1_000,
      clientReceivedAt: 1_100,
      serverTime: 1_550,
    });
    expect(sample.roundTrip).toBe(100);
    expect(sample.offset).toBe(500);
    expect(getServerNow(2_000, sample.offset)).toBe(2_500);
  });

  it('picks the sample with the lowest round trip', () => {
    const offset = pickBestOffset([
      { roundTrip: 120, offset: 400 },
      { roundTrip: 20, offset: 250 },
      { roundTrip: 80, offset: 310 },
    ]);
    expect(offset).toBe(250);
  });

  it('returns 0 when there are no samples', () => {
    expect(pickBestOffset([])).toBe(0);
  });
});

describe('expectedPosition', () => {
  it('returns anchor position while paused', () => {
    expect(
      computeExpectedPosition({ playing: false, position: 42.5, anchor: 1_000 }, 9_000, 120),
    ).toBe(42.5);
  });

  it('returns anchor position before anchor time while playing', () => {
    expect(
      computeExpectedPosition({ playing: true, position: 15, anchor: 5_000 }, 4_500, 120),
    ).toBe(15);
  });

  it('advances linearly after anchor time while playing', () => {
    expect(
      computeExpectedPosition({ playing: true, position: 10, anchor: 2_000 }, 5_250, 120),
    ).toBeCloseTo(13.25, 5);
  });

  it('clamps to movie duration past the end', () => {
    expect(
      computeExpectedPosition({ playing: true, position: 95, anchor: 1_000 }, 20_000, 100),
    ).toBe(100);
  });
});

describe('driftCorrection', () => {
  it('keeps playbackRate 1 when drift is under 0.1 s', () => {
    expect(computeDriftCorrection(10, 10)).toEqual({ playbackRate: 1, seekTo: null });
    expect(computeDriftCorrection(10, 10.09)).toEqual({ playbackRate: 1, seekTo: null });
    expect(computeDriftCorrection(10.09, 10)).toEqual({ playbackRate: 1, seekTo: null });
  });

  it('speeds up to 1.05 when behind by 0.1 to 1 s', () => {
    expect(computeDriftCorrection(10, 10.1)).toEqual({
      playbackRate: DRIFT_FAST_RATE,
      seekTo: null,
    });
    expect(computeDriftCorrection(10, 11)).toEqual({
      playbackRate: DRIFT_FAST_RATE,
      seekTo: null,
    });
  });

  it('slows down to 0.95 when ahead by 0.1 to 1 s', () => {
    expect(computeDriftCorrection(10.5, 10)).toEqual({
      playbackRate: DRIFT_SLOW_RATE,
      seekTo: null,
    });
    expect(computeDriftCorrection(11, 10)).toEqual({
      playbackRate: DRIFT_SLOW_RATE,
      seekTo: null,
    });
  });

  it('seeks to expected position when drift exceeds 1 s', () => {
    expect(computeDriftCorrection(10, 11.2)).toEqual({ playbackRate: 1, seekTo: 11.2 });
    expect(computeDriftCorrection(12, 10)).toEqual({ playbackRate: 1, seekTo: 10 });
  });
});
