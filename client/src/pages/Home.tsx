import { useState, type FormEvent } from 'react';
import { CLIENT_EVENTS, type RoomMode } from '@watchroom/shared';
import { extractRoomId, getSocket, saveSession } from '../lib/socket';
import styles from './Home.module.css';

type HomeProps = {
  connected: boolean;
  connectionError: string | null;
  onEnterRoom: (roomId: string) => void;
};

export function Home({ connected, connectionError, onEnterRoom }: HomeProps) {
  const [name, setName] = useState('');
  const [mode, setMode] = useState<RoomMode>('sync');
  const [inviteInput, setInviteInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter your display name first.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const socket = getSocket();
    socket.emit(CLIENT_EVENTS.ROOM_CREATE, { name: trimmed, mode }, (response) => {
      setSubmitting(false);
      if (!response.ok) {
        setError(response.message);
        return;
      }
      saveSession({
        roomId: response.roomId,
        memberId: response.memberId,
        token: response.token,
        name: trimmed,
      });
      onEnterRoom(response.roomId);
    });
  };

  const handleJoinByLink = (event: FormEvent) => {
    event.preventDefault();
    const roomId = extractRoomId(inviteInput);
    if (!roomId) {
      setError('Paste an invite link or room ID.');
      return;
    }
    setError(null);
    onEnterRoom(roomId);
  };

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <div className={styles.header}>
          <h1 className={styles.title}>WatchRoom</h1>
          <span className={styles.conn}>
            <span className={`${styles.dot} ${connected ? styles.dotOk : ''}`} />
            {connected ? 'Ready' : 'Connecting…'}
          </span>
        </div>

        <p className={styles.subtitle}>
          Watch a movie together from two places. Files stay on your device and are never uploaded.
        </p>

        <form className={styles.form} onSubmit={handleCreate}>
          <label className={styles.label}>
            Display name
            <input
              className={styles.input}
              type="text"
              placeholder="e.g. Asha"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={40}
              autoComplete="name"
            />
          </label>
          <div className={styles.label}>
            Room mode
            <div className={styles.modeGrid} role="radiogroup" aria-label="Room mode">
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'sync'}
                className={`${styles.modeCard} ${mode === 'sync' ? styles.modeCardActive : ''}`}
                onClick={() => setMode('sync')}
              >
                <span className={styles.modeTitle}>Both have the file</span>
                <span className={styles.modeDesc}>Zero data sent. Best quality.</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'stream'}
                className={`${styles.modeCard} ${mode === 'stream' ? styles.modeCardActive : ''}`}
                onClick={() => setMode('stream')}
              >
                <span className={styles.modeTitle}>Stream my file</span>
                <span className={styles.modeDesc}>Only host picks a file (WebRTC P2P).</span>
              </button>
            </div>
          </div>

          <button type="submit" className={styles.primaryBtn} disabled={!connected || submitting}>
            {submitting ? 'Creating room…' : 'Create room'}
          </button>
        </form>

        <div className={styles.divider}>or join with link</div>

        <form className={styles.form} onSubmit={handleJoinByLink}>
          <label className={styles.label}>
            Invite link or room ID
            <input
              className={styles.input}
              type="text"
              placeholder="Paste invite link"
              value={inviteInput}
              onChange={(event) => setInviteInput(event.target.value)}
            />
          </label>
          <button type="submit" className={styles.secondaryBtn}>
            Join room
          </button>
        </form>

        {error ? <p className={styles.error}>{error}</p> : null}
        {!error && !connected && connectionError ? (
          <p className={styles.error}>Connection failed: {connectionError}</p>
        ) : null}
      </section>
    </main>
  );
}
