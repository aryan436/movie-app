import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { getUnsupportedFormatWarning } from '../lib/fingerprint';
import styles from './FilePicker.module.css';

type FilePickerProps = {
  onFileSelect: (file: File) => void;
  title?: string;
  subtitle?: string;
};

export function FilePicker({
  onFileSelect,
  title = 'Choose your movie file',
  subtitle = 'Opened locally in your browser — never uploaded or sent anywhere.',
}: FilePickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [formatWarning, setFormatWarning] = useState<string | null>(null);

  const handleFile = (file: File) => {
    setFormatWarning(getUnsupportedFormatWarning(file));
    onFileSelect(file);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      handleFile(file);
    }
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      handleFile(file);
    }
  };

  return (
    <div
      className={`${styles.dropzone} ${dragging ? styles.dropzoneActive : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <span className={`${styles.crop} ${styles.cropTl}`} aria-hidden="true" />
      <span className={`${styles.crop} ${styles.cropTr}`} aria-hidden="true" />
      <span className={`${styles.crop} ${styles.cropBl}`} aria-hidden="true" />
      <span className={`${styles.crop} ${styles.cropBr}`} aria-hidden="true" />

      <div className={styles.inner}>
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.text}>{subtitle}</p>

        <input
          ref={inputRef}
          type="file"
          accept="video/mp4,video/webm,video/*,.mp4,.webm,.mkv,.mov"
          className={styles.hiddenInput}
          onChange={handleInputChange}
        />

        <button
          type="button"
          className={styles.pickBtn}
          onClick={() => inputRef.current?.click()}
        >
          Pick movie file
        </button>

        <p className={styles.hint}>
          Drag &amp; drop a video here. Best supported: MP4 (H.264 + AAC) and WebM.
          MKV and AC3 audio often fail in browsers.
        </p>

        {formatWarning ? (
          <p className={styles.warning} role="alert">
            {formatWarning}
          </p>
        ) : null}
      </div>
    </div>
  );
}
