import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type ChatHistory,
  type ChatMessage,
  type FileInfo,
  type PlaybackNotice,
  type ReactionEmoji,
  type ReactionEvent,
  type RoomError,
  type RoomErrorCode,
  type RoomState,
} from '@watchroom/shared';
import { ChatPanel } from '../components/ChatPanel';
import { FilePicker } from '../components/FilePicker';
import { Player } from '../components/Player';
import { ReactionBar, ReactionOverlay } from '../components/Reactions';
import { StatusBar } from '../components/StatusBar';
import { StreamRoomView } from '../components/StreamRoomView';
import { compareFiles, formatBytes, formatDuration, hashFileSlices } from '../lib/fingerprint';
import { createSubtitleObjectUrl } from '../lib/subtitles';
import {
  clearSession,
  getSocket,
  loadSession,
  saveSession,
} from '../lib/socket';
import { useSyncedVideo } from '../sync/useSyncedVideo';
import styles from './Room.module.css';

type RoomProps = {
  roomId: string;
  connected: boolean;
  onLeave: () => void;
};

type JoinError = {
  code: RoomErrorCode;
  message: string;
};

function formatNotice(notice?: PlaybackNotice, position?: number): string | null {
  if (!notice) {
    return null;
  }
  const timeSuffix =
    typeof position === 'number' && Number.isFinite(position) ? ` (${formatDuration(position)})` : '';
  switch (notice.action) {
    case 'play':
      return `${notice.by} started playback`;
    case 'pause':
      return `${notice.by} paused${timeSuffix}`;
    case 'seek':
      return `${notice.by} seeked to ${typeof position === 'number' ? formatDuration(position) : 'a new spot'}`;
    case 'buffer':
      return `Paused while ${notice.by} buffers`;
    case 'disconnect':
      return `${notice.by} disconnected`;
    case 'end':
      return 'Reached end of movie';
  }
}

export function Room({ roomId, connected, onLeave }: RoomProps) {
  const [name, setName] = useState(() => loadSession(roomId)?.name ?? '');
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [memberId, setMemberId] = useState<string | null>(() => loadSession(roomId)?.memberId ?? null);
  const [joined, setJoined] = useState(false);
  const [isReconnect, setIsReconnect] = useState(() => Boolean(loadSession(roomId)?.token));
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<JoinError | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [localFileInfo, setLocalFileInfo] = useState<FileInfo | null>(null);
  const [hashing, setHashing] = useState(false);
  const [hashError, setHashError] = useState<string | null>(null);
  const [dismissedMismatchKey, setDismissedMismatchKey] = useState<string | null>(null);
  const [fileDetailsOpen, setFileDetailsOpen] = useState(false);
  const [subtitleUrl, setSubtitleUrl] = useState<string | null>(null);
  const [subtitleLabel, setSubtitleLabel] = useState<string | null>(null);
  const [subtitleError, setSubtitleError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const [chatOpen, setChatOpen] = useState(true);
  const [unreadChat, setUnreadChat] = useState(false);
  const [toastMessage, setToastMessage] = useState<ChatMessage | null>(null);
  const [playerFullscreen, setPlayerFullscreen] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const joinNameRef = useRef<HTMLInputElement | null>(null);
  const hashJobRef = useRef(0);
  const lastFileSentRef = useRef<FileInfo | null>(null);
  const reactionTimersRef = useRef<number[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const chatOpenRef = useRef(chatOpen);
  const memberIdRef = useRef(memberId);

  chatOpenRef.current = chatOpen;
  memberIdRef.current = memberId;

  useEffect(() => {
    const timers = reactionTimersRef.current;
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
      timers.length = 0;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!subtitleUrl) {
      return;
    }
    return () => {
      URL.revokeObjectURL(subtitleUrl);
    };
  }, [subtitleUrl]);

  useEffect(() => {
    if (!selectedFile) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedFile]);

  const attemptJoin = useCallback(
    (displayName: string, token?: string) => {
      const socket = getSocket();
      setJoining(true);
      setJoinError(null);

      socket.emit(
        CLIENT_EVENTS.ROOM_JOIN,
        { roomId, name: displayName, ...(token ? { token } : {}) },
        (response) => {
          setJoining(false);
          if (!response.ok) {
            if (token && response.code === 'ROOM_NOT_FOUND') {
              clearSession(roomId);
            }
            setJoined(false);
            setJoinError({ code: response.code, message: response.message });
            return;
          }

          saveSession({
            roomId: response.roomId,
            memberId: response.memberId,
            token: response.token,
            name: displayName,
          });
          setMemberId(response.memberId);
          setIsReconnect(Boolean(token));
          setJoined(true);

          if (lastFileSentRef.current) {
            socket.emit(CLIENT_EVENTS.FILE_SET, lastFileSentRef.current);
          }
        },
      );
    },
    [roomId],
  );

  useEffect(() => {
    const socket = getSocket();

    const onRoomState = (state: RoomState) => {
      if (state.roomId !== roomId) {
        return;
      }
      setRoomError(null);
      setRoomState((prev) => {
        if (prev && state.playback.seq < prev.playback.seq) {
          return prev;
        }
        return state;
      });
    };

    const onRoomError = (err: RoomError) => {
      if (err.code === 'ROOM_FULL' || err.code === 'ROOM_NOT_FOUND') {
        return;
      }
      setRoomError(err.message);
    };

    const onChatHistory = (history: ChatHistory) => {
      if (history.roomId !== roomId) {
        return;
      }
      setMessages(history.messages);
    };

    const onChatMessage = (message: ChatMessage) => {
      setMessages((prev) => {
        if (prev.some((existing) => existing.id === message.id)) {
          return prev;
        }
        return [...prev, message].slice(-200);
      });
      // When chat drawer is closed and message is from peer, show transient top-right toast + unread dot
      if (!chatOpenRef.current && message.memberId !== memberIdRef.current) {
        setUnreadChat(true);
        setToastMessage(message);
        if (toastTimerRef.current !== null) {
          window.clearTimeout(toastTimerRef.current);
        }
        toastTimerRef.current = window.setTimeout(() => {
          toastTimerRef.current = null;
          setToastMessage(null);
        }, 4_500);
      }
    };

    const onReactionEvent = (reaction: ReactionEvent) => {
      setReactions((prev) => [...prev, reaction].slice(-12));
      const timer = window.setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== reaction.id));
        reactionTimersRef.current = reactionTimersRef.current.filter((t) => t !== timer);
      }, 2_700);
      reactionTimersRef.current.push(timer);
    };

    socket.on(SERVER_EVENTS.ROOM_STATE, onRoomState);
    socket.on(SERVER_EVENTS.ROOM_ERROR, onRoomError);
    socket.on(SERVER_EVENTS.CHAT_HISTORY, onChatHistory);
    socket.on(SERVER_EVENTS.CHAT_MESSAGE, onChatMessage);
    socket.on(SERVER_EVENTS.REACTION_EVENT, onReactionEvent);

    return () => {
      socket.off(SERVER_EVENTS.ROOM_STATE, onRoomState);
      socket.off(SERVER_EVENTS.ROOM_ERROR, onRoomError);
      socket.off(SERVER_EVENTS.CHAT_HISTORY, onChatHistory);
      socket.off(SERVER_EVENTS.CHAT_MESSAGE, onChatMessage);
      socket.off(SERVER_EVENTS.REACTION_EVENT, onReactionEvent);
    };
  }, [roomId]);

  useEffect(() => {
    if (!connected) {
      return;
    }
    const saved = loadSession(roomId);
    if (saved) {
      attemptJoin(saved.name, saved.token);
    }
  }, [connected, roomId, attemptJoin]);

  const me = useMemo(
    () => roomState?.members.find((m) => m.id === memberId) ?? null,
    [roomState, memberId],
  );
  const partner = useMemo(
    () => roomState?.members.find((m) => m.id !== memberId) ?? null,
    [roomState, memberId],
  );

  const myFile = selectedFile ? localFileInfo : null;
  const partnerFile = partner?.file ?? null;

  const comparison = useMemo(() => {
    if (!myFile || !partnerFile) {
      return null;
    }
    return compareFiles(myFile, partnerFile);
  }, [myFile, partnerFile]);

  const mismatchKey = useMemo(() => {
    if (!myFile || !partnerFile || !comparison || comparison.matches) {
      return null;
    }
    return `${myFile.hash}:${myFile.size}:${myFile.duration}|${partnerFile.hash}:${partnerFile.size}:${partnerFile.duration}`;
  }, [myFile, partnerFile, comparison]);

  const showMismatchBanner = mismatchKey !== null && dismissedMismatchKey !== mismatchKey;

  const bothReady =
    (roomState?.members.length ?? 0) === 2 &&
    (roomState?.members.every((m) => m.connected && m.ready && !m.buffering) ?? false);

  const effectiveDuration = useMemo(() => {
    const durations = (roomState?.members ?? [])
      .map((m) => m.file?.duration)
      .filter((d): d is number => typeof d === 'number' && Number.isFinite(d) && d > 0);
    if (localFileInfo?.duration) {
      durations.push(localFileInfo.duration);
    }
    return durations.length > 0 ? Math.min(...durations) : null;
  }, [roomState?.members, localFileInfo?.duration]);

  const synced = useSyncedVideo({
    videoRef,
    playback: roomState?.mode === 'sync' ? roomState.playback : null,
    connected,
    joined,
    canPlay: bothReady,
    duration: effectiveDuration,
    src: objectUrl,
  });

  const handleJoinSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setJoinError({ code: 'INVALID_PAYLOAD', message: 'Enter your display name.' });
      joinNameRef.current?.focus();
      return;
    }
    const saved = loadSession(roomId);
    attemptJoin(trimmed, saved?.token);
  };

  const handleFileSelect = useCallback((file: File) => {
    hashJobRef.current += 1;
    setSelectedFile(file);
    setLocalFileInfo(null);
    setHashing(false);
    setHashError(null);
    setFileDetailsOpen(false);
    lastFileSentRef.current = null;
    getSocket().emit(CLIENT_EVENTS.MEMBER_READY, { ready: false });
  }, []);

  const handleChangeFile = useCallback(() => {
    hashJobRef.current += 1;
    setSelectedFile(null);
    setLocalFileInfo(null);
    setHashing(false);
    setHashError(null);
    setFileDetailsOpen(false);
    setSubtitleUrl(null);
    setSubtitleLabel(null);
    setSubtitleError(null);
    lastFileSentRef.current = null;
    getSocket().emit(CLIENT_EVENTS.MEMBER_READY, { ready: false });
  }, []);

  const handleSubtitleSelect = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setSubtitleError(null);
    void createSubtitleObjectUrl(file)
      .then(({ url, label }) => {
        setSubtitleUrl(url);
        setSubtitleLabel(label);
      })
      .catch((err: unknown) => {
        setSubtitleError(err instanceof Error ? err.message : 'Failed to load subtitles.');
      });
  }, []);

  const handleRemoveSubtitles = useCallback(() => {
    setSubtitleUrl(null);
    setSubtitleLabel(null);
    setSubtitleError(null);
  }, []);

  const handleMetadataLoaded = useCallback(
    (duration: number) => {
      if (!selectedFile) {
        return;
      }
      const jobId = hashJobRef.current + 1;
      hashJobRef.current = jobId;
      setHashing(true);
      setHashError(null);

      void hashFileSlices(selectedFile)
        .then((hash) => {
          if (hashJobRef.current !== jobId) {
            return;
          }
          const info: FileInfo = {
            size: selectedFile.size,
            duration,
            hash,
          };
          setLocalFileInfo(info);
          setHashing(false);
          lastFileSentRef.current = info;
          getSocket().emit(CLIENT_EVENTS.FILE_SET, info);
        })
        .catch((err: unknown) => {
          if (hashJobRef.current !== jobId) {
            return;
          }
          setHashing(false);
          setHashError(err instanceof Error ? err.message : 'Failed to fingerprint file.');
        });
    },
    [selectedFile],
  );

  const handleToggleReady = () => {
    const nextReady = !(me?.ready ?? false);
    if (nextReady) {
      synced.unlockPlayback();
    }
    getSocket().emit(CLIENT_EVENTS.MEMBER_READY, { ready: nextReady });
  };

  const handleSendChat = useCallback((text: string) => {
    getSocket().emit(CLIENT_EVENTS.CHAT_SEND, { text });
  }, []);

  const handleSendReaction = useCallback((emoji: ReactionEmoji) => {
    getSocket().emit(CLIENT_EVENTS.REACTION_SEND, { emoji });
  }, []);

  const handleToggleChat = useCallback(() => {
    setChatOpen((prev) => {
      const next = !prev;
      if (next) {
        setUnreadChat(false);
        setToastMessage(null);
        if (toastTimerRef.current !== null) {
          window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
        }
      }
      return next;
    });
  }, []);

  const handleOpenChat = useCallback(() => {
    setChatOpen(true);
    setUnreadChat(false);
    setToastMessage(null);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  if (joinError?.code === 'ROOM_FULL') {
    return (
      <div className={styles.page}>
        <header className={styles.minimalHeader}>
          <button type="button" className={styles.brandBtn} onClick={onLeave} translate="no">
            WatchRoom
          </button>
        </header>
        <main className={styles.center}>
          <section className={styles.errorState}>
            <span className={styles.stateRule} aria-hidden="true" />
            <h1 className={styles.title}>Room is full</h1>
            <p className={styles.text}>
              This room already has two people watching. Ask your friend for a fresh link, or start
              a room of your own.
            </p>
            <button type="button" className={styles.primaryBtn} onClick={onLeave}>
              Back to home
            </button>
          </section>
        </main>
      </div>
    );
  }

  if (joinError?.code === 'ROOM_NOT_FOUND') {
    return (
      <div className={styles.page}>
        <header className={styles.minimalHeader}>
          <button type="button" className={styles.brandBtn} onClick={onLeave} translate="no">
            WatchRoom
          </button>
        </header>
        <main className={styles.center}>
          <section className={styles.errorState}>
            <span className={styles.stateRule} aria-hidden="true" />
            <h1 className={styles.title}>Room not found</h1>
            <p className={styles.text}>
              This room doesn’t exist or closed after being empty for 10 minutes.
            </p>
            <button type="button" className={styles.primaryBtn} onClick={onLeave}>
              Create a new room
            </button>
          </section>
        </main>
      </div>
    );
  }

  if (!joined || !roomState) {
    const saved = loadSession(roomId);
    return (
      <div className={styles.page}>
        <header className={styles.minimalHeader}>
          <button type="button" className={styles.brandBtn} onClick={onLeave} translate="no">
            WatchRoom
          </button>
        </header>
        <main className={styles.center}>
          <section className={styles.joinSection}>
            <h1 className={styles.title}>{saved ? 'Joining room…' : 'Join WatchRoom'}</h1>
            <p className={styles.text}>
              {saved
                ? 'Reconnecting to your seat…'
                : 'Enter a display name so your friend knows it’s you.'}
            </p>

            {!saved ? (
              <form className={styles.form} onSubmit={handleJoinSubmit} noValidate>
                <div className={styles.field}>
                  <label htmlFor="join-display-name" className={styles.label}>
                    Display name
                  </label>
                  <input
                    ref={joinNameRef}
                    id="join-display-name"
                    name="displayName"
                    className={styles.lineInput}
                    type="text"
                    placeholder="e.g. Dev…"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      if (joinError) {
                        setJoinError(null);
                      }
                    }}
                    maxLength={40}
                    autoComplete="name"
                    spellCheck={false}
                  />
                </div>
                <button
                  type="submit"
                  className={styles.primaryBtn}
                  disabled={!connected || joining}
                >
                  {joining ? 'Joining…' : 'Join room'}
                </button>
              </form>
            ) : null}

            <p className={styles.joinStatusSlot} role="alert" aria-live="polite">
              {joinError?.message ?? ''}
            </p>

            <button type="button" className={styles.ghostLinkBtn} onClick={onLeave}>
              Back to home
            </button>
          </section>
        </main>
      </div>
    );
  }

  const waitingForFriend = roomState.members.filter((m) => m.connected).length < 2;
  const readyButtonDisabled = !localFileInfo || hashing || showMismatchBanner;
  const noticeText = formatNotice(roomState.playback.lastAction, roomState.playback.position);

  const reservedStatus = (() => {
    if (partner && !partner.connected) {
      return `${partner.name} disconnected. Waiting for them to rejoin…`;
    }
    if (waitingForFriend) {
      return 'Waiting for your friend to join. Use Copy invite link above to share this room.';
    }
    if (partner?.buffering) {
      return `Waiting for ${partner.name} to finish buffering…`;
    }
    if (showMismatchBanner) {
      return 'Files differ — review the warning above or choose “Watch anyway”.';
    }
    if (!localFileInfo && selectedFile && hashing) {
      return 'Checking your file fingerprint…';
    }
    if (!localFileInfo) {
      return noticeText ?? 'Pick your movie file to get started.';
    }
    if (!me?.ready) {
      return comparison?.matches
        ? 'Files match — click Ready when you’re set.'
        : 'Click Ready once your movie is loaded.';
    }
    if (!partner?.ready) {
      return comparison?.matches
        ? `Files match — waiting for ${partner?.name ?? 'your friend'} to click Ready.`
        : `Waiting for ${partner?.name ?? 'your friend'} to click Ready.`;
    }
    if (roomState.playback.playing) {
      return noticeText ?? 'Playing in sync.';
    }
    return noticeText ?? 'Both ready — either of you can press Play.';
  })();

  if (roomState.mode === 'stream') {
    return (
      <div className={styles.page}>
        <StatusBar
          roomId={roomId}
          mode={roomState.mode}
          hostId={roomState.hostId}
          members={roomState.members}
          currentMemberId={memberId}
          connected={connected}
          playing={roomState.playback.playing}
          onLeave={onLeave}
        />

        <main className={styles.stage}>
          {roomError ? <div className={styles.bannerError} role="alert">{roomError}</div> : null}
          <StreamRoomView
            roomState={roomState}
            memberId={memberId}
            connected={connected}
            isReconnect={isReconnect}
            messages={messages}
            reactions={reactions}
            noticeText={noticeText}
            chatOpen={chatOpen}
            unreadChat={unreadChat}
            toastMessage={toastMessage}
            onToggleChat={handleToggleChat}
            onOpenChat={handleOpenChat}
            onSendChat={handleSendChat}
            onSendReaction={handleSendReaction}
            onLeave={onLeave}
          />
        </main>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <StatusBar
        roomId={roomId}
        mode={roomState.mode}
        hostId={roomState.hostId}
        members={roomState.members}
        currentMemberId={memberId}
        connected={connected}
        playing={roomState.playback.playing}
        onLeave={onLeave}
      />

      <main className={styles.stage}>
        {roomError ? <div className={styles.bannerError} role="alert">{roomError}</div> : null}
        {hashError ? <div className={styles.bannerError} role="alert">{hashError}</div> : null}
        {subtitleError ? <div className={styles.bannerError} role="alert">{subtitleError}</div> : null}

        {showMismatchBanner && comparison ? (
          <div className={styles.bannerWarn} role="alert">
            <div className={styles.bannerWarnCopy}>
              <p className={styles.bannerTitle}>Files do not match</p>
              <ul className={styles.diffList}>
                {comparison.differences.map((diff) => (
                  <li key={diff}>{diff}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              className={styles.warnBtn}
              onClick={() => setDismissedMismatchKey(mismatchKey)}
            >
              Watch anyway
            </button>
          </div>
        ) : null}

        <div className={styles.workspace}>
          <div className={styles.playerColumn}>
            {selectedFile && objectUrl ? (
              <>
                <div className={styles.lobbyBar}>
                  <div className={styles.fileMeta}>
                    <span className={styles.fileName} title={selectedFile.name}>
                      {selectedFile.name}
                    </span>
                    <span className={styles.metaText}>{formatBytes(selectedFile.size)}</span>
                    {localFileInfo ? (
                      <span className={styles.metaText}>{formatDuration(localFileInfo.duration)}</span>
                    ) : hashing ? (
                      <span className={styles.metaText}>Checking…</span>
                    ) : null}
                  </div>

                  <div className={styles.actions}>
                    <input
                      ref={subtitleInputRef}
                      type="file"
                      accept=".vtt,.srt,text/vtt"
                      className={styles.hiddenInput}
                      onChange={handleSubtitleSelect}
                    />
                    {localFileInfo ? (
                      <button
                        type="button"
                        className={styles.quietBtn}
                        aria-expanded={fileDetailsOpen}
                        onClick={() => setFileDetailsOpen((prev) => !prev)}
                      >
                        File details
                      </button>
                    ) : null}
                    {subtitleUrl ? (
                      <button
                        type="button"
                        className={styles.quietBtn}
                        title={subtitleLabel ?? undefined}
                        onClick={handleRemoveSubtitles}
                      >
                        Remove CC
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.quietBtn}
                        onClick={() => subtitleInputRef.current?.click()}
                      >
                        Subtitles
                      </button>
                    )}
                    <button type="button" className={styles.quietBtn} onClick={handleChangeFile}>
                      Change file
                    </button>
                    <button
                      type="button"
                      className={styles.quietBtn}
                      onClick={handleToggleChat}
                    >
                      {chatOpen ? 'Hide chat' : 'Show chat'}
                      {unreadChat && !chatOpen ? (
                        <span className={styles.unreadDot} aria-label="Unread messages" />
                      ) : null}
                    </button>
                    <button
                      type="button"
                      className={`${styles.readyBtn} ${
                        me?.ready
                          ? roomState.playback.playing
                            ? styles.readyBtnQuiet
                            : styles.readyBtnActive
                          : ''
                      }`}
                      disabled={readyButtonDisabled}
                      onClick={handleToggleReady}
                    >
                      {me?.ready ? 'Ready ✓' : 'Ready'}
                    </button>
                  </div>
                </div>

                {fileDetailsOpen && localFileInfo ? (
                  <div className={styles.fileDetails}>
                    <span>
                      Fingerprint: <span className={styles.tnum}>sha256:{localFileInfo.hash.slice(0, 12)}…</span>
                    </span>
                    {comparison?.matches ? (
                      <span className={styles.matchOk}>Files match</span>
                    ) : partnerFile ? (
                      <span className={styles.matchWarn}>Differs from {partner?.name ?? 'friend'}’s copy</span>
                    ) : (
                      <span>Waiting for {partner?.name ?? 'friend'}’s file to compare</span>
                    )}
                    {subtitleLabel ? <span>Subtitles: {subtitleLabel}</span> : null}
                  </div>
                ) : null}

                <Player
                  src={objectUrl}
                  fileName={selectedFile.name}
                  videoRef={videoRef}
                  playing={roomState.playback.playing}
                  canPlay={bothReady}
                  autoplayBlocked={synced.autoplayBlocked}
                  subtitleUrl={subtitleUrl}
                  subtitleLabel={subtitleLabel}
                  syncState={bothReady ? 'synced' : 'apart'}
                  statusText={reservedStatus}
                  chatOpen={chatOpen}
                  unreadChat={unreadChat}
                  toastMessage={toastMessage}
                  messages={messages}
                  currentMemberId={memberId}
                  connected={connected}
                  overlay={<ReactionOverlay reactions={reactions} />}
                  onMetadataLoaded={handleMetadataLoaded}
                  onRequestPlay={synced.requestPlay}
                  onRequestPause={synced.requestPause}
                  onRequestSeek={synced.requestSeek}
                  onTapToJoin={synced.tapToJoin}
                  onToggleChat={handleToggleChat}
                  onOpenChat={handleOpenChat}
                  onSendChat={handleSendChat}
                  onSendReaction={handleSendReaction}
                  onFullscreenChange={setPlayerFullscreen}
                />

                <div className={styles.captionSlot} role="status" aria-live="polite">
                  <span>{reservedStatus}</span>
                </div>

                <ReactionBar disabled={!connected} onReact={handleSendReaction} />
              </>
            ) : (
              <>
                <FilePicker onFileSelect={handleFileSelect} />
                <div className={styles.captionSlot} role="status" aria-live="polite">
                  <span>{reservedStatus}</span>
                </div>
                <ReactionBar disabled={!connected} onReact={handleSendReaction} />
              </>
            )}
          </div>

          {chatOpen && !playerFullscreen ? (
            <ChatPanel
              messages={messages}
              currentMemberId={memberId}
              connected={connected}
              onSendMessage={handleSendChat}
              onClose={handleToggleChat}
            />
          ) : null}
        </div>
      </main>
    </div>
  );
}
