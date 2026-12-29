import { REACTION_EMOJIS, type ReactionEmoji, type ReactionEvent } from '@watchroom/shared';
import styles from './Reactions.module.css';

type ReactionBarProps = {
  disabled?: boolean;
  onReact: (emoji: ReactionEmoji) => void;
};

export function ReactionBar({ disabled = false, onReact }: ReactionBarProps) {
  return (
    <div className={styles.bar} aria-label="Emoji reactions">
      {REACTION_EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          className={styles.emojiBtn}
          disabled={disabled}
          aria-label={`React with ${emoji}`}
          onClick={() => onReact(emoji)}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

type ReactionOverlayProps = {
  reactions: ReactionEvent[];
};

export function ReactionOverlay({ reactions }: ReactionOverlayProps) {
  if (reactions.length === 0) {
    return null;
  }

  return (
    <div className={styles.overlay} aria-live="polite">
      {reactions.map((reaction, index) => (
        <div
          key={reaction.id}
          className={styles.bubble}
          style={{ right: `${18 + (index % 4) * 34}px` }}
        >
          <span className={styles.bubbleEmoji}>{reaction.emoji}</span>
          <span>{reaction.memberName}</span>
        </div>
      ))}
    </div>
  );
}
