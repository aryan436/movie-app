import { describe, expect, it } from 'vitest';
import {
  FINGERPRINT_CHUNK_BYTES,
  compareFiles,
  formatBytes,
  formatDuration,
  hashFileSlices,
} from './fingerprint.js';

describe('fingerprint helpers', () => {
  it('formats bytes and duration readably', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024 * 1024 * 1.5)).toBe('1.50 MB');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3723)).toBe('1:02:03');
  });

  it('compares matching and differing files', () => {
    const base = { size: 10_000, duration: 120, hash: 'a'.repeat(64) };
    expect(compareFiles(base, { ...base, duration: 120.2 })).toEqual({
      matches: true,
      differences: [],
    });

    const diff = compareFiles(base, {
      size: 20_000,
      duration: 135,
      hash: 'b'.repeat(64),
    });
    expect(diff.matches).toBe(false);
    expect(diff.differences).toHaveLength(3);
  });

  it('hashes small files deterministically', async () => {
    const a = new Blob([new Uint8Array([1, 2, 3, 4])]);
    const b = new Blob([new Uint8Array([1, 2, 3, 4])]);
    const c = new Blob([new Uint8Array([1, 2, 3, 5])]);

    const hashA = await hashFileSlices(a);
    const hashB = await hashFileSlices(b);
    const hashC = await hashFileSlices(c);

    expect(hashA).toMatch(/^[a-f0-9]{64}$/);
    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(hashC);
  });

  it('hashes only the first and last 2 MB for large files', async () => {
    const total = FINGERPRINT_CHUNK_BYTES * 2 + 1024;
    const bytesA = new Uint8Array(total);
    const bytesB = new Uint8Array(total);

    bytesA[0] = 7;
    bytesB[0] = 7;
    bytesA[total - 1] = 9;
    bytesB[total - 1] = 9;

    // Difference solely in the middle region (>2MB from start and end)
    bytesB[FINGERPRINT_CHUNK_BYTES + 100] = 42;

    const hashA = await hashFileSlices(new Blob([bytesA]));
    const hashB = await hashFileSlices(new Blob([bytesB]));
    expect(hashA).toBe(hashB);

    // Difference in the last 2 MB changes the hash
    bytesB[total - 10] = 55;
    const hashC = await hashFileSlices(new Blob([bytesB]));
    expect(hashA).not.toBe(hashC);
  });
});
