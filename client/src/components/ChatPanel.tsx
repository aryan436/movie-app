import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CHAT_MESSAGE_MAX_LENGTH, type ChatMessage } from '@watchroom/shared';
import styles from './ChatPanel.module.css';

type ChatPanelProps = {
  messages: ChatMessage[];
  currentMemberId: string | null;
  connected: boolean;
  onSendMessage: (text: string) => void;
  onClose?: () => void;
  inFullscreen?: boolean;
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

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12l16-8-5.5 16-3-6.5L4 12z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function ChatPanel({
  messages,
  currentMemberId,
  connected,
  onSendMessage,
  onClose,
  inFullscreen = false,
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
    <aside
      className={`${styles.panel} ${inFullscreen ? styles.panelFullscreen : ''}`}
      aria-label="Room chat"
    >
      <div className={styles.header}>
        <div className={styles.headingGroup}>
          <h2 className={styles.title}>Notes</h2>
          <span className={styles.note}>Clears when room closes</span>
        </div>
        {onClose ? (
          <button
            type="button"
            className={styles.closeBtn}
            aria-label="Close chat"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        ) : null}
      </div>

      <div ref={listRef} className={styles.messages} role="log" aria-live="polite">
        {messages.length === 0 ? (
          <p className={styles.empty}>No messages yet. Say hi while you get settled.</p>
        ) : (
          messages.map((message) => {
            const isOwn = message.memberId === currentMemberId;
            return (
              <div key={message.id} className={styles.message}>
                <div className={styles.meta}>
                  <span className={`${styles.author} ${isOwn ? styles.authorOwn : ''}`}>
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
            name="chatMessage"
            type="text"
            placeholder="Say something…"
            aria-label="Chat message"
            maxLength={CHAT_MESSAGE_MAX_LENGTH}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleInputKeyDown}
            autoComplete="off"
            disabled={!connected}
          />
          <button type="submit" className={styles.sendBtn} aria-label="Send" disabled={!canSend}>
            <SendIcon />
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
