import { describe, expect, it } from 'vitest';
import {
  formatBitrate,
  formatStreamStats,
  getEffectiveBitrateBps,
  isQualityOptionAllowed,
  isSupportedStreamHostBrowser,
  shouldViewerAutoPlay,
} from './rtcHelpers.js';

describe('rtcHelpers', () => {
  it('allows desktop Chrome and Edge with captureStream', () => {
    expect(
      isSupportedStreamHostBrowser(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        true,
      ),
    ).toBe(true);
    expect(
      isSupportedStreamHostBrowser(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        true,
      ),
    ).toBe(true);
  });

  it('rejects Firefox, Safari, Opera, mobile browsers, and missing captureStream', () => {
    expect(
      isSupportedStreamHostBrowser(
        'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
        true,
      ),
    ).toBe(false);
    expect(
      isSupportedStreamHostBrowser(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        true,
      ),
    ).toBe(false);
    expect(
      isSupportedStreamHostBrowser(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        true,
      ),
    ).toBe(false);
    expect(
      isSupportedStreamHostBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        true,
      ),
    ).toBe(false);
    expect(
      isSupportedStreamHostBrowser(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/114.0.0.0',
        true,
      ),
    ).toBe(false);
    expect(
      isSupportedStreamHostBrowser(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        false,
      ),
    ).toBe(false);
  });

  it('formats video bitrates and stream stats cleanly', () => {
    expect(formatBitrate(0)).toBe('0 kbps');
    expect(formatBitrate(850_000)).toBe('850 kbps');
    expect(formatBitrate(6_000_000)).toBe('6.00 Mbps');
    expect(formatStreamStats({ width: 640, height: 360, fps: 23.8, bitrateBps: 720_000 })).toBe(
      '640×360 · 24 fps · 720 kbps',
    );
  });

  it('clamps selected quality to server maxVideoBitrateBps', () => {
    expect(getEffectiveBitrateBps(10_000_000, 6_000_000)).toBe(6_000_000);
    expect(getEffectiveBitrateBps(10_000_000, 15_000_000)).toBe(10_000_000);
    expect(getEffectiveBitrateBps(15_000_000, 12_000_000)).toBe(12_000_000);
    expect(isQualityOptionAllowed(6_000_000, 6_000_000)).toBe(true);
    expect(isQualityOptionAllowed(10_000_000, 6_000_000)).toBe(false);
    expect(isQualityOptionAllowed(15_000_000, 10_000_000)).toBe(false);
  });

  it('auto-plays only on a fresh first stream start and never on reconnect', () => {
    // First normal viewer join before any server playback action
    expect(
      shouldViewerAutoPlay({
        isReconnect: false,
        hasStartedOnce: false,
        playbackPlaying: false,
        playbackSeq: 0,
        hasLastAction: false,
      }),
    ).toBe(true);

    // Reconnect with saved token must NEVER auto-play even if seq === 0 and no lastAction
    expect(
      shouldViewerAutoPlay({
        isReconnect: true,
        hasStartedOnce: false,
        playbackPlaying: false,
        playbackSeq: 0,
        hasLastAction: false,
      }),
    ).toBe(false);

    // Any prior server action (e.g. host seeked before first play) prevents auto-play even if seq === 0
    expect(
      shouldViewerAutoPlay({
        isReconnect: false,
        hasStartedOnce: false,
        playbackPlaying: false,
        playbackSeq: 0,
        hasLastAction: true,
      }),
    ).toBe(false);

    // Non-zero seq prevents auto-play
    expect(
      shouldViewerAutoPlay({
        isReconnect: false,
        hasStartedOnce: false,
        playbackPlaying: false,
        playbackSeq: 1,
        hasLastAction: false,
      }),
    ).toBe(false);

    // Already playing or already started once prevents auto-play
    expect(
      shouldViewerAutoPlay({
        isReconnect: false,
        hasStartedOnce: false,
        playbackPlaying: true,
        playbackSeq: 0,
        hasLastAction: false,
      }),
    ).toBe(false);
    expect(
      shouldViewerAutoPlay({
        isReconnect: false,
        hasStartedOnce: true,
        playbackPlaying: false,
        playbackSeq: 0,
        hasLastAction: false,
      }),
    ).toBe(false);
  });
});
