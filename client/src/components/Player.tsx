import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Controls } from './Controls';
import styles from './Player.module.css';

const SEEK_STEP_SECONDS = 10;

type WebkitVideoElement = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
};

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type WebkitDivElement = HTMLDivElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type PlayerProps = {
  src: string;
  fileName: string;
  videoRef: RefObject<HTMLVideoElement | null>;
  playing: boolean;
  canPlay: boolean;
  autoplayBlocked: boolean;
  subtitleUrl: string | null;
  subtitleLabel: string | null;
  overlay?: ReactNode;
  onMetadataLoaded: (duration: number) => void;
  onRequestPlay: () => void;
  onRequestPause: () => void;
  onRequestSeek: (position: number) => void;
  onTapToJoin: () => void;
};

function describeMediaError(error: MediaError | null): string {
  if (!error) {
    return 'This browser cannot play this video file. Try MP4 (H.264 + AAC) or WebM. MKV and AC3 audio often fail.';
  }
  switch (error.code) {
    case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
      return 'Format not supported by this browser. Use MP4 (H.264 + AAC) or WebM. MKV and AC3 audio often fail.';
    case MediaError.MEDIA_ERR_DECODE:
      return 'Could not decode this video. The codec may be unsupported (MKV, HEVC, or AC3 audio often fail). Try MP4 (H.264 + AAC) or WebM.';
    default:
      return 'Playback failed while reading the local file. Try another MP4 (H.264 + AAC) or WebM file.';
  }
}

function isInteractiveElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

export function Player({
  src,
  fileName,
  videoRef,
  playing,
  canPlay,
  autoplayBlocked,
  subtitleUrl,
  subtitleLabel,
  overlay,
  onMetadataLoaded,
  onRequestPlay,
  onRequestPause,
  onRequestSeek,
  onTapToJoin,
}: PlayerProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [codecWarning, setCodecWarning] = useState<string | null>(null);

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setMediaError(null);
    setCodecWarning(null);
  }, [src]);

  useEffect(() => {
    setSubtitlesEnabled(Boolean(subtitleUrl));
  }, [subtitleUrl]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    video.volume = volume;
    video.muted = muted;
  }, [volume, muted, videoRef]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    for (let i = 0; i < video.textTracks.length; i += 1) {
      const track = video.textTracks[i];
      if (track) {
        track.mode = subtitlesEnabled && subtitleUrl ? 'showing' : 'hidden';
      }
    }
  }, [subtitlesEnabled, subtitleUrl, videoRef]);

  useEffect(() => {
    const doc = document as WebkitDocument;
    const onFullscreenChange = () => {
      const active = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
      setIsFullscreen(active === frameRef.current);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (mediaError) {
      return;
    }
    if (playing) {
      onRequestPause();
    } else if (canPlay) {
      onRequestPlay();
    }
  }, [canPlay, mediaError, onRequestPause, onRequestPlay, playing]);

  const handleSeek = useCallback(
    (position: number) => {
      if (mediaError) {
        return;
      }
      const clamped = duration > 0 ? Math.min(Math.max(0, position), duration) : Math.max(0, position);
      onRequestSeek(clamped);
    },
    [duration, mediaError, onRequestSeek],
  );

  const handleVolumeChange = (nextVolume: number) => {
    setVolume(nextVolume);
    if (nextVolume > 0 && muted) {
      setMuted(false);
    }
  };

  const handleToggleMute = () => {
    setMuted((prev) => !prev);
  };

  const handleToggleSubtitles = () => {
    setSubtitlesEnabled((prev) => !prev);
  };

  const handleToggleFullscreen = useCallback(() => {
    const frame = frameRef.current as WebkitDivElement | null;
    const doc = document as WebkitDocument;
    const video = videoRef.current as WebkitVideoElement | null;
    if (!frame) {
      return;
    }

    const active = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
    if (active) {
      if (doc.exitFullscreen) {
        void doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        void doc.webkitExitFullscreen();
      }
      return;
    }

    if (frame.requestFullscreen) {
      void frame.requestFullscreen().catch(() => {
        video?.webkitEnterFullscreen?.();
      });
    } else if (frame.webkitRequestFullscreen) {
      void frame.webkitRequestFullscreen();
    } else {
      // iPhone Safari fullscreen fallback
      video?.webkitEnterFullscreen?.();
    }
  }, [videoRef]);

  // Keyboard shortcuts: Space (play/pause), Left/Right arrows (seek 10 s), F (fullscreen)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isInteractiveElement(event.target)) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        if (playing || canPlay) {
          handleTogglePlay();
        }
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (playing || canPlay) {
          const base = videoRef.current?.currentTime ?? currentTime;
          handleSeek(base - SEEK_STEP_SECONDS);
        }
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (playing || canPlay) {
          const base = videoRef.current?.currentTime ?? currentTime;
          handleSeek(base + SEEK_STEP_SECONDS);
        }
        return;
      }

      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        handleToggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canPlay, currentTime, handleSeek, handleToggleFullscreen, handleTogglePlay, playing, videoRef]);

  return (
    <div className={styles.wrapper}>
      <div ref={frameRef} className={styles.frame}>
        <video
          ref={videoRef}
          className={styles.video}
          src={src}
          playsInline
          preload="metadata"
          aria-label={fileName}
          onClick={handleTogglePlay}
          onLoadedMetadata={(event) => {
            const video = event.currentTarget;
            if (Number.isFinite(video.duration) && video.duration > 0) {
              setDuration(video.duration);
              onMetadataLoaded(video.duration);
            }
            if (video.videoWidth === 0) {
              setCodecWarning(
                'No video track could be decoded. If you only hear audio (or see black), try MP4 (H.264 + AAC) or WebM.',
              );
            }
          }}
          onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
          onSeeked={(event) => setCurrentTime(event.currentTarget.currentTime)}
          onError={(event) => {
            setMediaError(describeMediaError(event.currentTarget.error));
          }}
        >
          {subtitleUrl ? (
            <track
              key={subtitleUrl}
              kind="subtitles"
              src={subtitleUrl}
              label={subtitleLabel ?? 'Subtitles'}
              default={subtitlesEnabled}
            />
          ) : null}
        </video>

        {overlay}

        {autoplayBlocked && !mediaError ? (
          <div className={styles.tapOverlay}>
            <button type="button" className={styles.tapBtn} onClick={onTapToJoin}>
              Tap to join
            </button>
          </div>
        ) : null}

        {mediaError ? (
          <div className={styles.errorBox}>
            <div>
              <h3 className={styles.errorTitle}>Cannot play this file</h3>
              <p className={styles.errorText}>{mediaError}</p>
            </div>
          </div>
        ) : null}

        <div className={styles.controlsOverlay}>
          <Controls
            playing={playing}
            currentTime={currentTime}
            duration={duration}
            volume={volume}
            muted={muted}
            isFullscreen={isFullscreen}
            hasSubtitles={Boolean(subtitleUrl)}
            subtitlesEnabled={subtitlesEnabled}
            disabled={Boolean(mediaError) || (!playing && !canPlay)}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onVolumeChange={handleVolumeChange}
            onToggleMute={handleToggleMute}
            onToggleSubtitles={handleToggleSubtitles}
            onToggleFullscreen={handleToggleFullscreen}
          />
        </div>
      </div>

      {codecWarning && !mediaError ? <p className={styles.codecWarning}>{codecWarning}</p> : null}
      <p className={styles.shortcuts}>Space play/pause · ←/→ seek 10 s · F fullscreen</p>
    </div>
  );
}
