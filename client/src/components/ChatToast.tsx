import type { ChatMessage } from '@watchroom/shared';
import styles from './ChatToast.module.css';

type ChatToastProps = {
  message: ChatMessage | null;
  onOpenChat: () => void;
};

/**
 * Brief top-right message preview when the chat drawer is closed.
 * Positioned at the top corner so it never covers bottom subtitles.
 */
export function ChatToast({ message, onOpenChat }: ChatToastProps) {
  if (!message) {
    return null;
  }

  return (
    <button
      type="button"
      className={styles.toast}
      onClick={onOpenChat}
      aria-live="polite"
      aria-label={`New message from ${message.memberName}: ${message.text}. Click to open chat.`}
    >
      <span className={styles.author}>{message.memberName}</span>
      <span className={styles.text}>{message.text}</span>
    </button>
  );
}
