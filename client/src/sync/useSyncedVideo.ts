import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { CLIENT_EVENTS, type Playback } from '@watchroom/shared';
import { getSocket } from '../lib/socket';
import { getServerNow, measureClockOffset } from './clockOffset';
import { computeDriftCorrection } from './driftCorrection';
import { computeExpectedPosition } from './expectedPosition';

const CLOCK_RESYNC_INTERVAL_MS = 30_000;
const DRIFT_CHECK_INTERVAL_MS = 1_000;
const ECHO_SUPPRESS_MS = 350;

type UseSyncedVideoOptions = {
  videoRef: RefObject<HTMLVideoElement | null>;
  playback: Playback | null;
  connected: boolean;
  joined: boolean;
  canPlay: boolean;
  duration: number | null;
  src: string | null;
};

export type SyncedVideoControls = {
  autoplayBlocked: boolean;
  requestPlay: () => void;
  requestPause: () => void;
  requestSeek: (position: number) => void;
  unlockPlayback: () => void;
  tapToJoin: () => void;
};

export function useSyncedVideo({
  videoRef,
  playback,
  connected,
  joined,
  canPlay,
  duration,
  src,
}: UseSyncedVideoOptions): SyncedVideoControls {
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const offsetRef = useRef(0);
  const playbackRef = useRef<Playback | null>(playback);
  const durationRef = useRef<number | null>(duration);
  const appliedSeqRef = useRef(-1);
  const startTimerRef = useRef<number | null>(null);
  const suppressUntilRef = useRef(0);
  const isUnlockingRef = useRef(false);
  const isBufferingSentRef = useRef(false);
  const activeSrcRef = useRef<string | null>(src);

  playbackRef.current = playback;
  durationRef.current = duration;

  // Reset applied seq whenever the video source changes so the new element syncs to current room state
  useEffect(() => {
    if (activeSrcRef.current !== src) {
      activeSrcRef.current = src;
      appliedSeqRef.current = -1;
      setAutoplayBlocked(false);
    }
  }, [src]);

  const clearStartTimer = useCallback(() => {
    if (startTimerRef.current !== null) {
      window.clearTimeout(startTimerRef.current);
      startTimerRef.current = null;
    }
  }, []);

  const suppressEcho = useCallback((durationMs: number = ECHO_SUPPRESS_MS) => {
    suppressUntilRef.current = Math.max(suppressUntilRef.current, performance.now() + durationMs);
  }, []);

  const setVideoTime = useCallback(
    (video: HTMLVideoElement, target: number) => {
      const clamped =
        durationRef.current !== null && Number.isFinite(durationRef.current)
          ? Math.min(Math.max(0, target), durationRef.current)
          : Math.max(0, target);
      if (Math.abs(video.currentTime - clamped) > 0.04) {
        suppressEcho();
        video.currentTime = clamped;
      }
    },
    [suppressEcho],
  );

  const startPlaybackNow = useCallback(
    (targetPlayback: Playback) => {
      const video = videoRef.current;
      if (!video) {
        return;
      }
      const serverNow = getServerNow(Date.now(), offsetRef.current);
      const expected = computeExpectedPosition(targetPlayback, serverNow, durationRef.current);

      setVideoTime(video, expected);
      video.playbackRate = 1;
      suppressEcho();

      void video
        .play()
        .then(() => {
          setAutoplayBlocked(false);
        })
        .catch(() => {
          setAutoplayBlocked(true);
          getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
            action: 'pause',
            position: expected,
          });
        });
    },
    [setVideoTime, suppressEcho, videoRef],
  );

  const applyPlaybackState = useCallback(
    (next: Playback) => {
      const video = videoRef.current;
      if (!video) {
        return;
      }

      clearStartTimer();

      if (!next.playing) {
        video.playbackRate = 1;
        suppressEcho();
        if (!video.paused) {
          video.pause();
        }
        setVideoTime(video, next.position);
        return;
      }

      const serverNow = getServerNow(Date.now(), offsetRef.current);
      const expected = computeExpectedPosition(next, serverNow, durationRef.current);
      const delay = next.anchor - serverNow;

      setVideoTime(video, expected);

      if (delay > 20) {
        suppressEcho(delay + ECHO_SUPPRESS_MS);
        if (!video.paused) {
          video.pause();
        }
        startTimerRef.current = window.setTimeout(() => {
          startTimerRef.current = null;
          const current = playbackRef.current;
          if (current && current.playing && current.seq === next.seq) {
            startPlaybackNow(current);
          }
        }, delay);
      } else {
        startPlaybackNow(next);
      }
    },
    [clearStartTimer, setVideoTime, startPlaybackNow, suppressEcho, videoRef],
  );

  // Measure clock offset on join and every 30 s
  useEffect(() => {
    if (!joined || !connected) {
      return;
    }

    let cancelled = false;
    const socket = getSocket();

    const pingOnce = (clientSentAt: number) =>
      new Promise<number>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('Clock ping timed out')), 3_000);
        socket.emit(CLIENT_EVENTS.CLOCK_PING, { clientSentAt }, (response) => {
          window.clearTimeout(timeout);
          resolve(response.serverTime);
        });
      });

    const syncClock = () => {
      void measureClockOffset(pingOnce, 5)
        .then((bestOffset) => {
          if (!cancelled) {
            offsetRef.current = bestOffset;
          }
        })
        .catch(() => {
          // Keep last known offset if a ping round fails
        });
    };

    syncClock();
    const timer = window.setInterval(syncClock, CLOCK_RESYNC_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [joined, connected]);

  // Apply authoritative server playback state whenever seq advances (ignoring older seq)
  useEffect(() => {
    if (!playback || !src) {
      return;
    }
    if (playback.seq <= appliedSeqRef.current) {
      return;
    }
    appliedSeqRef.current = playback.seq;
    applyPlaybackState(playback);
  }, [playback, src, applyPlaybackState]);

  // Drift correction every 1 s while playing
  useEffect(() => {
    if (!playback?.playing || !src) {
      return;
    }

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const current = playbackRef.current;
      if (!video || !current || !current.playing) {
        return;
      }
      if (startTimerRef.current !== null || video.paused || video.seeking || video.readyState < 2) {
        return;
      }

      const serverNow = getServerNow(Date.now(), offsetRef.current);
      const expected = computeExpectedPosition(current, serverNow, durationRef.current);
      const correction = computeDriftCorrection(video.currentTime, expected);

      if (Math.abs(video.playbackRate - correction.playbackRate) > 0.001) {
        video.playbackRate = correction.playbackRate;
      }
      if (correction.seekTo !== null) {
        setVideoTime(video, correction.seekTo);
      }
    }, DRIFT_CHECK_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [playback?.playing, src, setVideoTime, videoRef]);

  // Recompute and resync when the tab becomes visible again
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        return;
      }
      const current = playbackRef.current;
      if (current && videoRef.current) {
        applyPlaybackState(current);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [applyPlaybackState, videoRef]);

  // Bind external pause, buffering, and end-of-movie listeners directly on <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) {
      return;
    }

    const clearBuffering = () => {
      if (isBufferingSentRef.current) {
        isBufferingSentRef.current = false;
        getSocket().emit(CLIENT_EVENTS.MEMBER_BUFFERING, { buffering: false });
      }
    };

    const onPause = () => {
      if (isUnlockingRef.current || performance.now() < suppressUntilRef.current || video.ended) {
        return;
      }
      // Pause initiated outside the app (headphones, media keys, picture-in-picture)
      if (playbackRef.current?.playing) {
        getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
          action: 'pause',
          position: video.currentTime,
        });
      }
    };

    const onWaiting = () => {
      if (
        isUnlockingRef.current ||
        startTimerRef.current !== null ||
        !playbackRef.current?.playing ||
        isBufferingSentRef.current
      ) {
        return;
      }
      isBufferingSentRef.current = true;
      getSocket().emit(CLIENT_EVENTS.MEMBER_BUFFERING, { buffering: true });
    };

    const onEnded = () => {
      clearBuffering();
      if (playbackRef.current?.playing) {
        getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
          action: 'pause',
          position: durationRef.current ?? video.currentTime,
        });
      }
    };

    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('canplay', clearBuffering);
    video.addEventListener('playing', clearBuffering);
    video.addEventListener('ended', onEnded);

    return () => {
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('canplay', clearBuffering);
      video.removeEventListener('playing', clearBuffering);
      video.removeEventListener('ended', onEnded);
      clearStartTimer();
      if (isBufferingSentRef.current) {
        isBufferingSentRef.current = false;
        getSocket().emit(CLIENT_EVENTS.MEMBER_BUFFERING, { buffering: false });
      }
    };
  }, [src, clearStartTimer, videoRef]);

  const requestPlay = useCallback(() => {
    if (!canPlay) {
      return;
    }
    const position = playbackRef.current?.position ?? videoRef.current?.currentTime ?? 0;
    getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
      action: 'play',
      position,
    });
  }, [canPlay, videoRef]);

  const requestPause = useCallback(() => {
    const position = videoRef.current?.currentTime ?? playbackRef.current?.position ?? 0;
    getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
      action: 'pause',
      position,
    });
  }, [videoRef]);

  const requestSeek = useCallback((position: number) => {
    getSocket().emit(CLIENT_EVENTS.PLAYBACK_REQUEST, {
      action: 'seek',
      position: Math.max(0, position),
    });
  }, []);

  const unlockPlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.paused) {
      return;
    }
    isUnlockingRef.current = true;
    suppressEcho(600);
    const wasMuted = video.muted;
    const savedTime = video.currentTime;
    video.muted = true;

    void video
      .play()
      .then(() => {
        suppressEcho();
        video.pause();
        video.currentTime = savedTime;
      })
      .catch(() => {
        // Browser still requires direct gesture on Play later
      })
      .finally(() => {
        video.muted = wasMuted;
        window.setTimeout(() => {
          isUnlockingRef.current = false;
        }, 50);
      });
  }, [suppressEcho, videoRef]);

  const tapToJoin = useCallback(() => {
    setAutoplayBlocked(false);
    unlockPlayback();
    requestPlay();
  }, [requestPlay, unlockPlayback]);

  return {
    autoplayBlocked,
    requestPlay,
    requestPause,
    requestSeek,
    unlockPlayback,
    tapToJoin,
  };
}
