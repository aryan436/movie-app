import { useEffect, useState } from 'react';
import { formatDuration } from '../lib/fingerprint';
import styles from './Controls.module.css';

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
  onTogglePlay: () => void;
  onSeek: (position: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleSubtitles: () => void;
  onToggleFullscreen: () => void;
};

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
  onTogglePlay,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleSubtitles,
  onToggleFullscreen,
}: ControlsProps) {
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;

  // Clear local slider preview once the synced video catches up (or after a short fallback)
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

  const displayedTime = pendingSeek ?? currentTime;
  const safeTime = Math.min(Math.max(0, displayedTime), safeDuration || 0);

  return (
    <div className={styles.controls}>
      <div className={styles.seekRow}>
        <input
          className={styles.seekBar}
          type="range"
          min={0}
          max={safeDuration || 1}
          step={0.1}
          value={safeTime}
          disabled={disabled || safeDuration === 0}
          aria-label="Seek"
          onChange={(event) => {
            const target = Number(event.target.value);
            setPendingSeek(target);
            onSeek(target);
          }}
        />
      </div>

      <div className={styles.row}>
        <div className={styles.group}>
          <button
            type="button"
            className={styles.btn}
            disabled={disabled}
            onClick={onTogglePlay}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <span className={styles.time}>
            {formatDuration(safeTime)} / {formatDuration(safeDuration)}
          </span>
        </div>

        <div className={styles.group}>
          {hasSubtitles ? (
            <button
              type="button"
              className={`${styles.btn} ${subtitlesEnabled ? styles.btnActive : ''}`}
              aria-pressed={subtitlesEnabled}
              aria-label="Toggle subtitles"
              onClick={onToggleSubtitles}
            >
              CC
            </button>
          ) : null}
          <button
            type="button"
            className={styles.btn}
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
          >
            {muted || volume === 0 ? 'Unmute' : 'Mute'}
          </button>
          <input
            className={styles.volume}
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            aria-label="Volume"
            onChange={(event) => onVolumeChange(Number(event.target.value))}
          />
          <button type="button" className={styles.btn} onClick={onToggleFullscreen}>
            {isFullscreen ? 'Exit' : 'Fullscreen'}
          </button>
        </div>
      </div>
    </div>
  );
}
