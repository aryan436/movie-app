import { CLIENT_EVENTS, type IceServerConfig } from '@watchroom/shared';
import type { WatchRoomSocket } from '../lib/socket';

export type CaptureVideoElement = HTMLVideoElement & {
  captureStream?: () => MediaStream;
};

export const STREAM_QUALITY_OPTIONS = [
  { label: '6 Mbps', bps: 6_000_000 },
  { label: '10 Mbps', bps: 10_000_000 },
  { label: '15 Mbps', bps: 15_000_000 },
] as const;

export const DEFAULT_STREAM_QUALITY_BPS = 6_000_000;

export type ViewerAutoPlayInput = {
  isReconnect: boolean;
  hasStartedOnce: boolean;
  playbackPlaying: boolean;
  playbackSeq: number;
  hasLastAction: boolean;
};

export function shouldViewerAutoPlay(input: ViewerAutoPlayInput): boolean {
  if (input.isReconnect || input.hasStartedOnce || input.playbackPlaying) {
    return false;
  }
  if (input.hasLastAction || input.playbackSeq > 0) {
    return false;
  }
  return true;
}

export function getEffectiveBitrateBps(selectedBps: number, serverMaxBps: number): number {
  const safeMax = Number.isFinite(serverMaxBps) && serverMaxBps > 0 ? serverMaxBps : DEFAULT_STREAM_QUALITY_BPS;
  return Math.min(Math.max(250_000, selectedBps), safeMax);
}

export function isQualityOptionAllowed(optionBps: number, serverMaxBps: number): boolean {
  return optionBps <= serverMaxBps;
}

export type StreamConnectionState =
  | 'waiting-for-viewer'
  | 'waiting-for-host'
  | 'waiting-for-file'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed';

export type StreamStats = {
  width: number;
  height: number;
  fps: number;
  bitrateBps: number;
};

export type StatsCursor = {
  bytes: number;
  frames: number;
  timestamp: number;
};

export function isSupportedStreamHostBrowser(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  hasCaptureStream: boolean = typeof HTMLVideoElement !== 'undefined' &&
    typeof (HTMLVideoElement.prototype as CaptureVideoElement).captureStream === 'function',
): boolean {
  if (!hasCaptureStream) {
    return false;
  }
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
  if (isMobile) {
    return false;
  }
  const isFirefox = /Firefox\//i.test(userAgent);
  const isOpera = /OPR\//i.test(userAgent);
  const isDesktopEdge = /Edg\//i.test(userAgent);
  const isDesktopChrome = /Chrome\//i.test(userAgent) && !isFirefox && !isOpera;
  return isDesktopEdge || isDesktopChrome;
}

export function formatBitrate(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) {
    return '0 kbps';
  }
  if (bps >= 1_000_000) {
    return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  }
  return `${Math.round(bps / 1_000)} kbps`;
}

export function formatStreamStats(stats: StreamStats): string {
  const fpsPart = stats.fps > 0 ? `${Math.round(stats.fps)} fps` : '0 fps';
  return `${stats.width}×${stats.height} · ${fpsPart} · ${formatBitrate(stats.bitrateBps)}`;
}

export function formatConnectionLabel(state: StreamConnectionState): string {
  switch (state) {
    case 'waiting-for-viewer':
      return 'Waiting for viewer';
    case 'waiting-for-host':
      return 'Waiting for host';
    case 'waiting-for-file':
      return 'Waiting for host file';
    case 'connecting':
      return 'Connecting…';
    case 'connected':
      return 'Live (P2P)';
    case 'reconnecting':
      return 'Reconnecting…';
    case 'failed':
      return 'Connection failed';
  }
}

export async function fetchRtcConfig(
  socket: WatchRoomSocket,
): Promise<{ iceServers: IceServerConfig[]; maxVideoBitrateBps: number }> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error('Timed out fetching WebRTC configuration'));
    }, 5_000);

    socket.emit(CLIENT_EVENTS.RTC_CONFIG, (response) => {
      window.clearTimeout(timer);
      if (!response.ok) {
        reject(new Error(response.message));
        return;
      }
      resolve({
        iceServers: response.iceServers,
        maxVideoBitrateBps: response.maxVideoBitrateBps,
      });
    });
  });
}

export async function applyMaxVideoBitrate(
  pc: RTCPeerConnection,
  maxVideoBitrateBps: number,
): Promise<boolean> {
  const videoSender = pc.getSenders().find((sender) => sender.track?.kind === 'video');
  if (!videoSender) {
    return false;
  }
  const params = videoSender.getParameters();
  if (!params.encodings || params.encodings.length === 0) {
    params.encodings = [{}];
  }
  const first = params.encodings[0];
  if (first) {
    first.maxBitrate = maxVideoBitrateBps;
  }
  await videoSender.setParameters(params);
  return true;
}

export async function readVideoStats(
  pc: RTCPeerConnection,
  direction: 'outbound' | 'inbound',
  previous: StatsCursor | null,
): Promise<{ stats: StreamStats | null; cursor: StatsCursor | null }> {
  const report = await pc.getStats();
  const targetType = direction === 'outbound' ? 'outbound-rtp' : 'inbound-rtp';
  const byteField = direction === 'outbound' ? 'bytesSent' : 'bytesReceived';
  const frameField = direction === 'outbound' ? 'framesSent' : 'framesDecoded';

  let found: Record<string, unknown> | null = null;
  report.forEach((entry) => {
    const rec = entry as unknown as Record<string, unknown>;
    if (rec.type === targetType && (rec.kind === 'video' || rec.mediaType === 'video')) {
      found = rec;
    }
  });

  if (!found) {
    return { stats: null, cursor: previous };
  }

  const rec = found as Record<string, unknown>;
  const width = typeof rec.frameWidth === 'number' ? rec.frameWidth : 0;
  const height = typeof rec.frameHeight === 'number' ? rec.frameHeight : 0;
  const bytes = typeof rec[byteField] === 'number' ? (rec[byteField] as number) : 0;
  const frames = typeof rec[frameField] === 'number' ? (rec[frameField] as number) : 0;
  const timestamp = typeof rec.timestamp === 'number' ? rec.timestamp : performance.now();

  let bitrateBps = 0;
  let fps = typeof rec.framesPerSecond === 'number' ? rec.framesPerSecond : 0;

  if (previous && timestamp > previous.timestamp) {
    const deltaSeconds = (timestamp - previous.timestamp) / 1000;
    if (bytes >= previous.bytes) {
      bitrateBps = ((bytes - previous.bytes) * 8) / deltaSeconds;
    }
    if (fps <= 0 && frames >= previous.frames) {
      fps = (frames - previous.frames) / deltaSeconds;
    }
  }

  return {
    stats: { width, height, fps, bitrateBps },
    cursor: { bytes, frames, timestamp },
  };
}
