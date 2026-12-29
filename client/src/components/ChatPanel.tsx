import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CHAT_MESSAGE_MAX_LENGTH, type ChatMessage } from '@watchroom/shared';
import styles from './ChatPanel.module.css';

type ChatPanelProps = {
  messages: ChatMessage[];
  currentMemberId: string | null;
  connected: boolean;
  onSendMessage: (text: string) => void;
};

function formatClockTime(timestampMs: number): string {
  try {
    return new Date(timestampMs).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function ChatPanel({
  messages,
  currentMemberId,
  connected,
  onSendMessage,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const trimmed = draft.trim();
  const canSend = connected && trimmed.length > 0 && trimmed.length <= CHAT_MESSAGE_MAX_LENGTH;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSend) {
      return;
    }
    onSendMessage(trimmed);
    setDraft('');
  };

  // Defense-in-depth: stop playback shortcut keys while typing in chat
  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
  };

  return (
    <aside className={styles.panel} aria-label="Room chat">
      <div className={styles.header}>
        <h2 className={styles.title}>Chat</h2>
        <span className={styles.note}>In memory only</span>
      </div>

      <div ref={listRef} className={styles.messages} role="log" aria-live="polite">
        {messages.length === 0 ? (
          <p className={styles.empty}>No messages yet. Say hi while your movie loads.</p>
        ) : (
          messages.map((message) => {
            const isOwn = message.memberId === currentMemberId;
            return (
              <div
                key={message.id}
                className={`${styles.message} ${isOwn ? styles.messageOwn : ''}`}
              >
                <div className={styles.meta}>
                  <span className={styles.author}>
                    {message.memberName}
                    {isOwn ? ' (you)' : ''}
                  </span>
                  <span className={styles.time}>{formatClockTime(message.sentAt)}</span>
                </div>
                <p className={styles.body}>{message.text}</p>
              </div>
            );
          })
        )}
      </div>

      <form className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.inputRow}>
          <input
            className={styles.input}
            type="text"
            placeholder="Message room…"
            aria-label="Chat message"
            maxLength={CHAT_MESSAGE_MAX_LENGTH}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleInputKeyDown}
            disabled={!connected}
          />
          <button type="submit" className={styles.sendBtn} disabled={!canSend}>
            Send
          </button>
        </div>
        {draft.length >= CHAT_MESSAGE_MAX_LENGTH - 100 ? (
          <p
            className={`${styles.counter} ${
              draft.length >= CHAT_MESSAGE_MAX_LENGTH ? styles.counterWarn : ''
            }`}
          >
            {draft.length}/{CHAT_MESSAGE_MAX_LENGTH}
          </p>
        ) : null}
      </form>
    </aside>
  );
}
