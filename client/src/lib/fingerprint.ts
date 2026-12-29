import type { FileInfo } from '@watchroom/shared';

export const FINGERPRINT_CHUNK_BYTES = 2 * 1024 * 1024;
const DURATION_TOLERANCE_SECONDS = 0.5;

export type FileComparison = {
  matches: boolean;
  differences: string[];
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const decimals = unitIndex === 0 ? 0 : value >= 100 ? 0 : 2;
  return `${value.toFixed(decimals)} ${units[unitIndex]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const paddedSecs = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSecs}`;
  }
  return `${minutes}:${paddedSecs}`;
}

export function compareFiles(a: FileInfo, b: FileInfo): FileComparison {
  const differences: string[] = [];

  if (a.size !== b.size) {
    differences.push(
      `File size differs (${formatBytes(a.size)} vs ${formatBytes(b.size)})`,
    );
  }

  if (Math.abs(a.duration - b.duration) > DURATION_TOLERANCE_SECONDS) {
    differences.push(
      `Duration differs (${formatDuration(a.duration)} vs ${formatDuration(b.duration)})`,
    );
  }

  if (a.hash.toLowerCase() !== b.hash.toLowerCase()) {
    differences.push('File contents differ (SHA-256 hash of start/end 2 MB does not match)');
  }

  return {
    matches: differences.length === 0,
    differences,
  };
}

export async function hashFileSlices(file: Blob): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      'File fingerprinting requires a secure context (HTTPS or localhost) because crypto.subtle is unavailable.',
    );
  }

  const headEnd = Math.min(file.size, FINGERPRINT_CHUNK_BYTES);
  const headBuffer = new Uint8Array(await file.slice(0, headEnd).arrayBuffer());

  let combined: Uint8Array;
  if (file.size <= FINGERPRINT_CHUNK_BYTES) {
    combined = headBuffer;
  } else {
    const tailStart = Math.max(FINGERPRINT_CHUNK_BYTES, file.size - FINGERPRINT_CHUNK_BYTES);
    const tailBuffer = new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer());
    combined = new Uint8Array(headBuffer.byteLength + tailBuffer.byteLength);
    combined.set(headBuffer, 0);
    combined.set(tailBuffer, headBuffer.byteLength);
  }

  const digest = await subtle.digest('SHA-256', combined.buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export function getUnsupportedFormatWarning(file: File): string | null {
  const lowerName = file.name.toLowerCase();
  const type = file.type.toLowerCase();

  if (lowerName.endsWith('.mkv') || type === 'video/x-matroska') {
    return 'MKV files (and AC3 audio) often fail to play in browsers. If playback fails, convert to MP4 (H.264 + AAC) or WebM.';
  }
  if (lowerName.endsWith('.avi') || lowerName.endsWith('.wmv') || lowerName.endsWith('.flv')) {
    return 'This container format is usually not supported by browsers. Use MP4 (H.264 + AAC) or WebM.';
  }
  if (type && !type.startsWith('video/')) {
    return 'This does not look like a video file. Choose an MP4 (H.264 + AAC) or WebM file.';
  }
  return null;
}
