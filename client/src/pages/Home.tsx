import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CLIENT_EVENTS, type RoomMode } from '@watchroom/shared';
import { extractRoomId, getSocket, saveSession } from '../lib/socket';
import styles from './Home.module.css';

type HomeTab = 'create' | 'join';

type HomeProps = {
  connected: boolean;
  connectionError: string | null;
  onEnterRoom: (roomId: string) => void;
};

const MODE_OPTIONS: Array<{
  value: RoomMode;
  title: string;
  description: string;
  apertureNote: string;
}> = [
  {
    value: 'sync',
    title: 'Both have the file',
    description: 'Each person picks their own local copy. Full quality.',
    apertureNote: 'Local playback on both screens · Full quality',
  },
  {
    value: 'stream',
    title: 'Stream my file',
    description: 'Only you open the file. Hosting needs desktop Chrome or Edge.',
    apertureNote: 'Host streams live · Desktop Chrome or Edge',
  },
];

export function Home({ connected, connectionError, onEnterRoom }: HomeProps) {
  const [activeTab, setActiveTab] = useState<HomeTab>('create');
  const [name, setName] = useState('');
  const [mode, setMode] = useState<RoomMode>('sync');
  const [inviteInput, setInviteInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const inviteInputRef = useRef<HTMLInputElement | null>(null);
  const createTabRef = useRef<HTMLButtonElement | null>(null);
  const joinTabRef = useRef<HTMLButtonElement | null>(null);

  const apertureNote =
    activeTab === 'join'
      ? 'Join with your friend’s invite link'
      : MODE_OPTIONS.find((item) => item.value === mode)?.apertureNote ??
        'Local playback on both screens · Full quality';

  const switchTab = (next: HomeTab) => {
    setActiveTab(next);
    setError(null);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next: HomeTab = activeTab === 'create' ? 'join' : 'create';
      switchTab(next);
      if (next === 'create') {
        createTabRef.current?.focus();
      } else {
        joinTabRef.current?.focus();
      }
    }
  };

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter your display name first.');
      nameInputRef.current?.focus();
      return;
    }
    if (!connected) {
      setError('Still connecting to the server. Try again in a moment.');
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
      inviteInputRef.current?.focus();
      return;
    }
    setError(null);
    onEnterRoom(roomId);
  };

  const statusText = connected
    ? 'Connected'
    : connectionError
      ? 'Connection lost'
      : 'Connecting…';

  const statusMessage = error ?? (!connected && connectionError ? `Connection failed: ${connectionError}` : '');

  return (
    <div className={styles.page}>
      <a className={styles.skipLink} href="#home-main">
        Skip to content
      </a>

      <header className={styles.topbar}>
        <span className={styles.brand} translate="no">
          WatchRoom
        </span>
        <span className={styles.connection} role="status" aria-live="polite">
          <span
            className={`${styles.connDot} ${
              connected
                ? styles.connDotOk
                : connectionError
                  ? styles.connDotError
                  : styles.connDotWarn
            }`}
            aria-hidden="true"
          />
          {statusText}
        </span>
      </header>

      <main id="home-main" className={styles.canvas}>
        <section className={styles.formCol} aria-label="Create or join a WatchRoom">
          <div className={styles.intro}>
            <h1 className={styles.headline}>Press play together.</h1>
            <p className={styles.subtitle}>
              No uploads, no sign-ups. Two screens locked to the same frame.
            </p>
          </div>

          <div
            className={styles.tabs}
            role="tablist"
            aria-label="Room action"
            onKeyDown={handleTabKeyDown}
          >
            <button
              ref={createTabRef}
              id="tab-create"
              type="button"
              role="tab"
              aria-selected={activeTab === 'create'}
              aria-controls="panel-create"
              tabIndex={activeTab === 'create' ? 0 : -1}
              className={`${styles.tab} ${activeTab === 'create' ? styles.tabActive : ''}`}
              onClick={() => switchTab('create')}
            >
              Start a room
            </button>
            <button
              ref={joinTabRef}
              id="tab-join"
              type="button"
              role="tab"
              aria-selected={activeTab === 'join'}
              aria-controls="panel-join"
              tabIndex={activeTab === 'join' ? 0 : -1}
              className={`${styles.tab} ${activeTab === 'join' ? styles.tabActive : ''}`}
              onClick={() => switchTab('join')}
            >
              Join with link
            </button>
          </div>

          {activeTab === 'create' ? (
            <form
              id="panel-create"
              role="tabpanel"
              aria-labelledby="tab-create"
              className={styles.form}
              onSubmit={handleCreate}
              noValidate
            >
              <div className={styles.field}>
                <label htmlFor="home-display-name" className={styles.label}>
                  Display name
                </label>
                <input
                  ref={nameInputRef}
                  id="home-display-name"
                  name="displayName"
                  className={styles.lineInput}
                  type="text"
                  placeholder="e.g. Asha…"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (error) {
                      setError(null);
                    }
                  }}
                  maxLength={40}
                  autoComplete="name"
                  spellCheck={false}
                />
              </div>

              <fieldset className={styles.modeFieldset}>
                <legend className={styles.label}>Playback mode</legend>
                <div className={styles.modeList}>
                  {MODE_OPTIONS.map((option) => {
                    const selected = mode === option.value;
                    return (
                      <label
                        key={option.value}
                        className={`${styles.modeItem} ${selected ? styles.modeItemActive : ''}`}
                      >
                        <input
                          type="radio"
                          name="roomMode"
                          value={option.value}
                          checked={selected}
                          onChange={() => setMode(option.value)}
                          className={styles.srOnly}
                        />
                        <span className={styles.modeCopy}>
                          <span className={styles.modeTitle}>{option.title}</span>
                          <span className={styles.modeDesc}>{option.description}</span>
                        </span>
                        <span
                          className={`${styles.modeDot} ${selected ? styles.modeDotActive : ''}`}
                          aria-hidden="true"
                        />
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <button
                type="submit"
                className={styles.primaryBtn}
                disabled={submitting}
              >
                {submitting ? 'Creating room…' : 'Create room'}
              </button>
            </form>
          ) : (
            <form
              id="panel-join"
              role="tabpanel"
              aria-labelledby="tab-join"
              className={styles.form}
              onSubmit={handleJoinByLink}
              noValidate
            >
              <div className={styles.field}>
                <label htmlFor="home-invite-link" className={styles.label}>
                  Invite link or room ID
                </label>
                <input
                  ref={inviteInputRef}
                  id="home-invite-link"
                  name="inviteLink"
                  className={styles.lineInput}
                  type="text"
                  placeholder="Paste invite link…"
                  value={inviteInput}
                  onChange={(event) => {
                    setInviteInput(event.target.value);
                    if (error) {
                      setError(null);
                    }
                  }}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>

              <p className={styles.joinHint}>
                Open the link your friend shared, or paste the room code above to join their seat.
              </p>

              <button type="submit" className={styles.primaryBtn}>
                Join room
              </button>
            </form>
          )}

          <p className={styles.statusSlot} role="alert" aria-live="polite">
            {statusMessage}
          </p>
        </section>

        <aside className={styles.apertureCol} aria-hidden="true">
          <div className={styles.aperture}>
            <span className={`${styles.crop} ${styles.cropTl}`} />
            <span className={`${styles.crop} ${styles.cropTr}`} />
            <span className={`${styles.crop} ${styles.cropBl}`} />
            <span className={`${styles.crop} ${styles.cropBr}`} />
            <span className={styles.apertureLabel}>16:9 · Waiting for your film</span>
          </div>
          <div className={styles.apertureMeta}>
            <span>MP4 (H.264 + AAC) or WebM</span>
            <span>{apertureNote}</span>
          </div>
        </aside>
      </main>
    </div>
  );
}
