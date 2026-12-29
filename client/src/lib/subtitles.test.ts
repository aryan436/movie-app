import { describe, expect, it } from 'vitest';
import { normalizeVtt, srtToVtt } from './subtitles.js';

describe('subtitles', () => {
  it('converts SRT timestamps to VTT without touching commas in dialogue', () => {
    const srt = [
      '\uFEFF1',
      '00:00:01,250 --> 00:00:04,500',
      'Hello, world, how are you?',
      '',
      '2',
      '00:01:02,000 --> 00:01:05,750',
      'Ready, set, go!',
    ].join('\r\n');

    const vtt = srtToVtt(srt);
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true);
    expect(vtt).toContain('00:00:01.250 --> 00:00:04.500');
    expect(vtt).toContain('00:01:02.000 --> 00:01:05.750');
    expect(vtt).toContain('Hello, world, how are you?');
    expect(vtt).toContain('Ready, set, go!');
  });

  it('handles empty SRT safely', () => {
    expect(srtToVtt('')).toBe('WEBVTT\n\n');
  });

  it('normalizes VTT header and line endings', () => {
    expect(normalizeVtt('\uFEFFWEBVTT\r\n\r\n00:00.000 --> 00:01.000\r\nHi')).toBe(
      'WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n',
    );
    expect(normalizeVtt('00:00.000 --> 00:01.000\nHi')).toBe(
      'WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n',
    );
  });
});
