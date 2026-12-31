import { useEffect, useRef, useState } from 'react';
import { formatDuration } from '../lib/fingerprint';
import styles from './Controls.module.css';

export type SyncIndicatorState = 'synced' | 'apart';

type ControlsProps = {
  playing: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  isFullscreen: boolean;
  hasSubtitles: boolean;
  subtitlesEnabled: boolean;
  disabled?: boolean;
  syncState?: SyncIndicatorState;
  syncLabel?: string;
  showChatToggle?: boolean;
  chatOpen?: boolean;
  unreadChat?: boolean;
  onToggleChat?: () => void;
  onTogglePlay: () => void;
  onSeek: (position: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleSubtitles: () => void;
  onToggleFullscreen: () => void;
};

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M7.5 5v14l11.5-7L7.5 5z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <rect x="6.5" y="5" width="4" height="14" rx="1" />
      <rect x="13.5" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}

function VolumeIcon({ muted }: { muted: boolean }) {
  return muted ? (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5L6 9H3v6h3l5 4V5z" />
      <path d="M22 9l-6 6M16 9l6 6" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5L6 9H3v6h3l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 010 7" />
      <path d="M18.5 6a8.5 8.5 0 010 12" />
    </svg>
  );
}

function SubtitlesIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M10 10.5a2 2 0 100 3M16.5 10.5a2 2 0 100 3" />
    </svg>
  );
}

function FullscreenIcon({ exit }: { exit: boolean }) {
  return exit ? (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5.5h16a1 1 0 011 1v10a1 1 0 01-1 1H9l-5 4v-15a1 1 0 010-1z" />
    </svg>
  );
}

export function Controls({
  playing,
  currentTime,
  duration,
  volume,
  muted,
  isFullscreen,
  hasSubtitles,
  subtitlesEnabled,
  disabled = false,
  syncState = 'synced',
  syncLabel,
  showChatToggle = false,
  chatOpen = false,
  unreadChat = false,
  onToggleChat,
  onTogglePlay,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleSubtitles,
  onToggleFullscreen,
}: ControlsProps) {
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);
  const [mobileVolOpen, setMobileVolOpen] = useState(false);
  const volWrapRef = useRef<HTMLDivElement | null>(null);
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;

  useEffect(() => {
    if (pendingSeek === null) {
      return;
    }
    if (Math.abs(currentTime - pendingSeek) < 0.5) {
      setPendingSeek(null);
      return;
    }
    const timer = window.setTimeout(() => setPendingSeek(null), 1_000);
    return () => window.clearTimeout(timer);
  }, [currentTime, pendingSeek]);

  useEffect(() => {
    if (!mobileVolOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (volWrapRef.current && !volWrapRef.current.contains(event.target as Node)) {
        setMobileVolOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileVolOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileVolOpen]);

  const displayedTime = pendingSeek ?? currentTime;
  const safeTime = Math.min(Math.max(0, displayedTime), safeDuration || 0);
  const progressPercent = safeDuration > 0 ? (safeTime / safeDuration) * 100 : 0;
  const isSilent = muted || volume === 0;
  const volumePercent = isSilent ? 0 : Math.round(volume * 100);

  return (
    <div className={styles.controls}>
      <div className={styles.scrubRow}>
        <div className={styles.trackWrap} data-sync-state={syncState}>
          <div className={styles.track} aria-hidden="true">
            <div className={styles.progress} style={{ width: `${progressPercent}%` }} />
          </div>
          {/* Signature dual-dot sync playhead (visual complement to the screen-reader status line) */}
          <span
            className={`${styles.dualHead} ${syncState === 'apart' ? styles.dualHeadApart : ''}`}
            style={{ left: `${progressPercent}%` }}
            aria-hidden="true"
          >
            <span className={styles.headDot} />
            <span className={styles.headDot} />
          </span>
          <input
            className={styles.seekInput}
            type="range"
            min={0}
            max={safeDuration || 1}
            step={0.1}
            value={safeTime}
            disabled={disabled || safeDuration === 0}
            aria-label="Seek"
            aria-valuetext={`${formatDuration(safeTime)} of ${formatDuration(safeDuration)}${syncLabel ? `, ${syncLabel}` : ''}`}
            onChange={(event) => {
              const target = Number(event.target.value);
              setPendingSeek(target);
              onSeek(target);
            }}
          />
        </div>
      </div>

      <div className={styles.row}>
        <div className={styles.group}>
          <button
            type="button"
            className={styles.iconBtn}
            disabled={disabled}
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={onTogglePlay}
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <span className={styles.time}>
            {formatDuration(safeTime)} / {formatDuration(safeDuration)}
          </span>
        </div>

        <div className={styles.group}>
          {hasSubtitles ? (
            <button
              type="button"
              className={`${styles.iconBtn} ${subtitlesEnabled ? styles.iconBtnActive : ''}`}
              aria-pressed={subtitlesEnabled}
              aria-label="Toggle subtitles"
              onClick={onToggleSubtitles}
            >
              <SubtitlesIcon />
            </button>
          ) : null}

          <div ref={volWrapRef} className={styles.volumeGroup}>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={onToggleMute}
              aria-label={isSilent ? 'Unmute' : 'Mute'}
            >
              <VolumeIcon muted={isSilent} />
            </button>

            <button
              type="button"
              className={styles.mobileVolToggle}
              aria-label="Sound level"
              aria-expanded={mobileVolOpen}
              onClick={() => setMobileVolOpen((prev) => !prev)}
            >
              {volumePercent}%
            </button>

            <div className={`${styles.volumeWrap} ${mobileVolOpen ? styles.volumeWrapOpen : ''}`}>
              <div className={styles.volTrackWrap}>
                <div className={styles.volTrack} aria-hidden="true">
                  <div className={styles.volFill} style={{ width: `${volumePercent}%` }} />
                </div>
                <span
                  className={styles.volThumb}
                  style={{ left: `${volumePercent}%` }}
                  aria-hidden="true"
                />
              </div>
              <input
                className={styles.volumeInput}
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isSilent ? 0 : volume}
                aria-label="Volume"
                onChange={(event) => onVolumeChange(Number(event.target.value))}
              />
            </div>
          </div>

          {showChatToggle && onToggleChat ? (
            <button
              type="button"
              className={`${styles.iconBtn} ${chatOpen ? styles.iconBtnActive : ''}`}
              aria-label={chatOpen ? 'Hide chat' : 'Show chat'}
              aria-pressed={chatOpen}
              onClick={onToggleChat}
            >
              <ChatIcon />
              {unreadChat && !chatOpen ? <span className={styles.unreadDot} aria-hidden="true" /> : null}
            </button>
          ) : null}

          <button
            type="button"
            className={styles.iconBtn}
            aria-label={isFullscreen ? 'Exit' : 'Fullscreen'}
            onClick={onToggleFullscreen}
          >
            <FullscreenIcon exit={isFullscreen} />
          </button>
        </div>
      </div>
    </div>
  );
}
