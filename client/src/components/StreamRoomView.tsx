import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatMessage, ReactionEmoji, ReactionEvent, RoomState } from '@watchroom/shared';
import { usePlayerChrome } from '../hooks/usePlayerChrome';
import {
  STREAM_QUALITY_OPTIONS,
  formatConnectionLabel,
  formatStreamStats,
  isQualityOptionAllowed,
} from '../stream/rtcHelpers';
import { useHostStream } from '../stream/useHostStream';
import { useViewerStream } from '../stream/useViewerStream';
import { ChatPanel } from './ChatPanel';
import { ChatToast } from './ChatToast';
import { Controls } from './Controls';
import { FilePicker } from './FilePicker';
import { ReactionBar, ReactionOverlay } from './Reactions';
import styles from './StreamRoomView.module.css';

const SEEK_STEP_SECONDS = 10;

function isInteractiveElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

type StreamRoomViewProps = {
  roomState: RoomState;
  memberId: string | null;
  connected: boolean;
  isReconnect: boolean;
  messages: ChatMessage[];
  reactions: ReactionEvent[];
  noticeText: string | null;
  chatOpen: boolean;
  unreadChat: boolean;
  toastMessage: ChatMessage | null;
  onToggleChat: () => void;
  onOpenChat: () => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: ReactionEmoji) => void;
  onLeave?: () => void;
};

export function StreamRoomView(props: StreamRoomViewProps) {
  const isHost = props.memberId !== null && props.memberId === props.roomState.hostId;
  if (isHost) {
    return <HostStreamView {...props} />;
  }
  return <ViewerStreamView {...props} />;
}

function HostStreamView({
  roomState,
  memberId,
  connected,
  messages,
  reactions,
  noticeText,
  chatOpen,
  unreadChat,
  toastMessage,
  onToggleChat,
  onOpenChat,
  onSendChat,
  onSendReaction,
  onLeave,
}: StreamRoomViewProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hostVolume, setHostVolume] = useState(1);
  const [hostMuted, setHostMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const viewer = roomState.members.find((m) => m.id !== roomState.hostId) ?? null;
  const viewerConnected = Boolean(viewer?.connected);
  const bothReady =
    roomState.members.length === 2 &&
    roomState.members.every((m) => m.connected && m.ready && !m.buffering);

  const chrome = usePlayerChrome({
    playing: roomState.playback.playing,
    hasError: Boolean(mediaError),
    autoplayBlocked: false,
    forceVisible: isFullscreen && chatOpen,
  });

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

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === frameRef.current);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const hostStream = useHostStream({
    videoRef,
    src: objectUrl,
    viewerConnected,
    playback: roomState.playback,
    hostVolume,
    hostMuted,
  });

  const handleStartStream = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !objectUrl) {
      return;
    }
    try {
      await video.play();
    } catch {
      setMediaError('Could not start local playback. Click Play again or try MP4/WebM.');
      return;
    }
    await hostStream.startStreaming();
  }, [hostStream, objectUrl]);

  const handleTogglePlay = useCallback(() => {
    if (roomState.playback.playing) {
      hostStream.requestPause();
    } else if (bothReady) {
      hostStream.requestPlay();
    } else {
      const video = videoRef.current;
      if (video) {
        if (video.paused) {
          void video.play().catch(() => {
            setMediaError('Browser blocked playback. Click Play again.');
          });
        } else {
          video.pause();
        }
      }
    }
  }, [bothReady, hostStream, roomState.playback.playing]);

  const handleVideoClick = useCallback(() => {
    if (chrome.consumeVideoTap(lastPointerTypeRef.current)) {
      return;
    }
    handleTogglePlay();
  }, [chrome, handleTogglePlay]);

  const handleSeek = useCallback(
    (position: number) => {
      const clamped =
        duration > 0 ? Math.min(Math.max(0, position), duration) : Math.max(0, position);
      chrome.reveal();
      hostStream.requestSeek(clamped);
      setCurrentTime(clamped);
    },
    [chrome, duration, hostStream],
  );

  const handleToggleFullscreen = useCallback(() => {
    const frame = frameRef.current;
    if (!frame) {
      return;
    }
    if (document.fullscreenElement === frame) {
      void document.exitFullscreen();
    } else if (frame.requestFullscreen) {
      void frame.requestFullscreen();
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isInteractiveElement(event.target)) {
        return;
      }
      if (!objectUrl) {
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        chrome.reveal();
        handleTogglePlay();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handleSeek((videoRef.current?.currentTime ?? currentTime) - SEEK_STEP_SECONDS);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleSeek((videoRef.current?.currentTime ?? currentTime) + SEEK_STEP_SECONDS);
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chrome, currentTime, handleSeek, handleToggleFullscreen, handleTogglePlay, objectUrl]);

  const hostConnectionLabel =
    selectedFile && hostStream.connectionState === 'waiting-for-file'
      ? viewerConnected
        ? 'Ready to stream'
        : 'Waiting for viewer'
      : !selectedFile && hostStream.connectionState === 'waiting-for-file'
        ? 'Pick a file'
        : formatConnectionLabel(hostStream.connectionState);

  const dotClass =
    hostStream.connectionState === 'connected'
      ? styles.dotLive
      : hostStream.connectionState === 'failed'
        ? styles.dotFail
        : selectedFile && hostStream.connectionState === 'waiting-for-file' && viewerConnected
          ? styles.dotReady
          : '';

  const hostStatusLine = (() => {
    if (!hostStream.supported) {
      return 'Hosting requires desktop Chrome or Edge.';
    }
    if (viewer && !viewer.connected) {
      return `${viewer.name} disconnected. Waiting for them to rejoin…`;
    }
    if (!viewerConnected) {
      return 'Waiting for your friend to join. Use Copy invite link above to share this room.';
    }
    if (!selectedFile) {
      return 'Pick a movie file to stream directly to your friend.';
    }
    if (hostStream.connectionState === 'waiting-for-file') {
      return 'Ready — click Start stream to begin sharing.';
    }
    if (hostStream.connectionState === 'connecting') {
      return 'Connecting directly to your friend…';
    }
    if (hostStream.connectionState === 'reconnecting') {
      return 'Connection interrupted — reconnecting…';
    }
    if (noticeText) {
      return noticeText;
    }
    return 'Streaming directly. Your volume only changes your own speakers.';
  })();

  const syncState =
    bothReady && hostStream.connectionState === 'connected' ? 'synced' : 'apart';

  return (
    <div className={styles.workspace}>
      <div className={styles.playerColumn}>
        <div className={styles.streamBar}>
          <div className={styles.metaGroup}>
            <span className={styles.modeTag}>Stream my file · Host</span>
            <span className={styles.connStatus}>
              <span className={`${styles.dot} ${dotClass}`} aria-hidden="true" />
              {hostConnectionLabel}
            </span>
            {hostStream.stats && hostStream.stats.width > 0 ? (
              <span
                className={styles.stats}
                data-testid="stream-stats"
                data-applied-bitrate={hostStream.appliedBitrateBps ?? ''}
              >
                {formatStreamStats(hostStream.stats)}
              </span>
            ) : null}
            {selectedFile ? (
              <span className={styles.fileName} title={selectedFile.name}>
                {selectedFile.name}
              </span>
            ) : null}
          </div>

          <div className={styles.actions}>
            <label className={styles.qualityLabel}>
              Quality
              <select
                className={styles.qualitySelect}
                aria-label="Stream quality"
                data-testid="quality-select"
                value={hostStream.selectedQualityBps}
                onChange={(event) => hostStream.setQualityBps(Number(event.target.value))}
              >
                {STREAM_QUALITY_OPTIONS.map((option) => {
                  const allowed = isQualityOptionAllowed(option.bps, hostStream.serverMaxBitrateBps);
                  return (
                    <option key={option.bps} value={option.bps} disabled={!allowed}>
                      {allowed ? option.label : `${option.label} (server limit)`}
                    </option>
                  );
                })}
              </select>
            </label>
            {selectedFile ? (
              <>
                <button
                  type="button"
                  className={styles.quietBtn}
                  onClick={() => {
                    setSelectedFile(null);
                    setMediaError(null);
                    setCurrentTime(0);
                    setDuration(0);
                  }}
                >
                  Change file
                </button>
                <button type="button" className={styles.quietBtn} onClick={onToggleChat}>
                  {chatOpen ? 'Hide chat' : 'Show chat'}
                  {unreadChat && !chatOpen ? (
                    <span className={styles.unreadDot} aria-label="Unread messages" />
                  ) : null}
                </button>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={!hostStream.supported || !viewerConnected || !objectUrl}
                  onClick={() => void handleStartStream()}
                >
                  {hostStream.connectionState === 'connected' ? 'Restart stream' : 'Start stream'}
                </button>
              </>
            ) : (
              <button type="button" className={styles.quietBtn} onClick={onToggleChat}>
                {chatOpen ? 'Hide chat' : 'Show chat'}
                {unreadChat && !chatOpen ? (
                  <span className={styles.unreadDot} aria-label="Unread messages" />
                ) : null}
              </button>
            )}
          </div>
        </div>

        {!hostStream.supported ? (
          <div className={styles.bannerWarn} role="alert">
            <span className={styles.warnCopy}>
              Hosting a WebRTC stream requires <strong>desktop Chrome or Edge</strong>. Firefox,
              Safari, and mobile browsers are not supported as hosts. Use desktop Chrome/Edge or
              create a <strong>Both have the file</strong> room instead.
            </span>
            {onLeave ? (
              <button type="button" className={styles.warnActionBtn} onClick={onLeave}>
                Back to home
              </button>
            ) : null}
          </div>
        ) : null}

        {hostStream.error ? (
          <div className={styles.bannerError} role="alert">
            <span>{hostStream.error}</span>
            {hostStream.connectionState === 'failed' ? (
              <button
                type="button"
                className={styles.retryBtn}
                onClick={() => void hostStream.startStreaming(true)}
              >
                Retry connection
              </button>
            ) : null}
          </div>
        ) : null}
        {mediaError ? (
          <div className={styles.bannerError} role="alert">
            {mediaError}
          </div>
        ) : null}

        {selectedFile && objectUrl ? (
          <div
            ref={frameRef}
            className={`${styles.frame} ${isFullscreen ? styles.frameFullscreen : ''} ${
              isFullscreen && chatOpen ? styles.frameFsChatOpen : ''
            } ${chrome.visible ? '' : styles.controlsHidden}`}
            data-controls-visible={chrome.visible ? 'true' : 'false'}
            onPointerMove={chrome.handlePointerMove}
            onPointerLeave={chrome.handlePointerLeave}
            onFocusCapture={chrome.handleFocusCapture}
            onBlurCapture={chrome.handleBlurCapture}
          >
            <video
              ref={videoRef}
              className={styles.video}
              src={objectUrl}
              playsInline
              preload="metadata"
              aria-label={selectedFile.name}
              onPointerDown={(event) => {
                lastPointerTypeRef.current = event.pointerType || 'mouse';
              }}
              onClick={handleVideoClick}
              onLoadedMetadata={(event) => {
                const v = event.currentTarget;
                if (Number.isFinite(v.duration) && v.duration > 0) {
                  setDuration(v.duration);
                  hostStream.notifyMetadata(v.duration);
                }
              }}
              onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
              onSeeked={(event) => setCurrentTime(event.currentTarget.currentTime)}
              onError={() =>
                setMediaError(
                  'Cannot play this file. Use MP4 (H.264 + AAC) or WebM. MKV and AC3 audio often fail.',
                )
              }
            />

            <ReactionOverlay reactions={reactions} />

            {!chatOpen && toastMessage ? (
              <ChatToast message={toastMessage} onOpenChat={onOpenChat} />
            ) : null}

            {isFullscreen ? (
              <div className={`${styles.fsTopBar} ${chrome.visible ? styles.chromeShown : styles.chromeFaded}`}>
                <span className={styles.fsStatus} role="status" aria-live="polite">
                  {hostStatusLine}
                </span>
              </div>
            ) : null}

            <div className={`${styles.controlsOverlay} ${chrome.visible ? styles.chromeShown : styles.chromeFaded}`}>
              {isFullscreen ? (
                <div className={styles.fsReactions}>
                  <ReactionBar disabled={!connected} onReact={onSendReaction} />
                </div>
              ) : null}
              <Controls
                playing={roomState.playback.playing}
                currentTime={currentTime}
                duration={duration}
                volume={hostVolume}
                muted={hostMuted}
                isFullscreen={isFullscreen}
                hasSubtitles={false}
                subtitlesEnabled={false}
                disabled={Boolean(mediaError)}
                syncState={syncState}
                syncLabel={hostStatusLine}
                showChatToggle={isFullscreen || !chatOpen}
                chatOpen={chatOpen}
                unreadChat={unreadChat}
                onToggleChat={onToggleChat}
                onTogglePlay={handleTogglePlay}
                onSeek={handleSeek}
                onVolumeChange={(next) => {
                  setHostVolume(next);
                  if (next > 0 && hostMuted) {
                    setHostMuted(false);
                  }
                }}
                onToggleMute={() => setHostMuted((prev) => !prev)}
                onToggleSubtitles={() => {}}
                onToggleFullscreen={handleToggleFullscreen}
              />
            </div>

            {isFullscreen && chatOpen ? (
              <ChatPanel
                messages={messages}
                currentMemberId={memberId}
                connected={connected}
                onSendMessage={onSendChat}
                onClose={onToggleChat}
                inFullscreen
              />
            ) : null}
          </div>
        ) : (
          <FilePicker
            title="Choose a file to stream"
            subtitle="Played locally and streamed directly to your friend. Never uploaded to the server."
            onFileSelect={(file) => {
              setMediaError(null);
              setSelectedFile(file);
            }}
          />
        )}

        <div className={styles.captionSlot} role="status" aria-live="polite">
          <span>{hostStatusLine}</span>
        </div>

        <ReactionBar disabled={!connected} onReact={onSendReaction} />
      </div>

      {chatOpen && !isFullscreen ? (
        <ChatPanel
          messages={messages}
          currentMemberId={memberId}
          connected={connected}
          onSendMessage={onSendChat}
          onClose={onToggleChat}
        />
      ) : null}
    </div>
  );
}

function ViewerStreamView({
  roomState,
  memberId,
  connected,
  isReconnect,
  messages,
  reactions,
  noticeText,
  chatOpen,
  unreadChat,
  toastMessage,
  onToggleChat,
  onOpenChat,
  onSendChat,
  onSendReaction,
}: StreamRoomViewProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const host = roomState.members.find((m) => m.id === roomState.hostId) ?? null;
  const hostConnected = Boolean(host?.connected);
  const bothReady =
    roomState.members.length === 2 &&
    roomState.members.every((m) => m.connected && m.ready && !m.buffering);

  const viewerStream = useViewerStream({
    videoRef,
    hostConnected,
    connected,
    isReconnect,
    playbackPlaying: roomState.playback.playing,
    playbackSeq: roomState.playback.seq,
    playbackHasLastAction: Boolean(roomState.playback.lastAction),
  });

  const chrome = usePlayerChrome({
    playing: roomState.playback.playing && viewerStream.hasStream,
    hasError: Boolean(viewerStream.error),
    autoplayBlocked: viewerStream.autoplayBlocked,
    forceVisible: isFullscreen && chatOpen,
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    video.volume = volume;
    video.muted = muted;
  }, [volume, muted]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === frameRef.current);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (roomState.playback.playing) {
      viewerStream.requestPause();
    } else if (bothReady) {
      viewerStream.requestPlay();
    }
  }, [bothReady, roomState.playback.playing, viewerStream]);

  const handleVideoClick = useCallback(() => {
    if (chrome.consumeVideoTap(lastPointerTypeRef.current)) {
      return;
    }
    handleTogglePlay();
  }, [chrome, handleTogglePlay]);

  const handleSeek = useCallback(
    (position: number) => {
      const clamped =
        viewerStream.hostDuration > 0
          ? Math.min(Math.max(0, position), viewerStream.hostDuration)
          : Math.max(0, position);
      chrome.reveal();
      viewerStream.requestSeek(clamped);
    },
    [chrome, viewerStream],
  );

  const handleToggleFullscreen = useCallback(() => {
    const frame = frameRef.current;
    if (!frame) {
      return;
    }
    if (document.fullscreenElement === frame) {
      void document.exitFullscreen();
    } else if (frame.requestFullscreen) {
      void frame.requestFullscreen();
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isInteractiveElement(event.target)) {
        return;
      }
      if (!viewerStream.hasStream) {
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        chrome.reveal();
        handleTogglePlay();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handleSeek(viewerStream.hostTime - SEEK_STEP_SECONDS);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleSeek(viewerStream.hostTime + SEEK_STEP_SECONDS);
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chrome, handleSeek, handleToggleFullscreen, handleTogglePlay, viewerStream.hasStream, viewerStream.hostTime]);

  const viewerConnectionLabel =
    hostConnected && !viewerStream.hasStream && viewerStream.connectionState === 'waiting-for-host'
      ? 'Waiting for stream'
      : formatConnectionLabel(viewerStream.connectionState);

  const dotClass =
    viewerStream.connectionState === 'connected'
      ? styles.dotLive
      : viewerStream.connectionState === 'failed'
        ? styles.dotFail
        : '';

  const viewerStatusLine = (() => {
    if (!hostConnected) {
      return `${host?.name ?? 'Host'} disconnected. Waiting for them to return…`;
    }
    if (!viewerStream.hasStream) {
      return `No file needed — waiting for ${host?.name ?? 'your friend'} to start the stream.`;
    }
    if (viewerStream.autoplayBlocked) {
      return 'Browser paused playback — tap “Tap to join” to watch.';
    }
    if (noticeText) {
      return noticeText;
    }
    return 'Receiving live stream directly from the host.';
  })();

  const syncState =
    bothReady && viewerStream.connectionState === 'connected' ? 'synced' : 'apart';

  return (
    <div className={styles.workspace}>
      <div className={styles.playerColumn}>
        <div className={styles.streamBar}>
          <div className={styles.metaGroup}>
            <span className={styles.modeTag}>Stream my file · Viewer</span>
            <span className={styles.connStatus}>
              <span className={`${styles.dot} ${dotClass}`} aria-hidden="true" />
              {viewerConnectionLabel}
            </span>
            {viewerStream.stats && viewerStream.stats.width > 0 ? (
              <span className={styles.stats} data-testid="stream-stats">
                {formatStreamStats(viewerStream.stats)}
              </span>
            ) : null}
          </div>

          <div className={styles.actions}>
            <button type="button" className={styles.quietBtn} onClick={onToggleChat}>
              {chatOpen ? 'Hide chat' : 'Show chat'}
              {unreadChat && !chatOpen ? (
                <span className={styles.unreadDot} aria-label="Unread messages" />
              ) : null}
            </button>
          </div>
        </div>

        {viewerStream.error ? (
          <div className={styles.bannerError} role="alert">
            <span>{viewerStream.error}</span>
            {viewerStream.connectionState === 'failed' ? (
              <button
                type="button"
                className={styles.retryBtn}
                onClick={viewerStream.retryConnection}
              >
                Retry connection
              </button>
            ) : null}
          </div>
        ) : null}

        <div
          ref={frameRef}
          className={`${styles.frame} ${isFullscreen ? styles.frameFullscreen : ''} ${
            isFullscreen && chatOpen ? styles.frameFsChatOpen : ''
          } ${chrome.visible ? '' : styles.controlsHidden}`}
          data-controls-visible={chrome.visible ? 'true' : 'false'}
          onPointerMove={chrome.handlePointerMove}
          onPointerLeave={chrome.handlePointerLeave}
          onFocusCapture={chrome.handleFocusCapture}
          onBlurCapture={chrome.handleBlurCapture}
        >
          <video
            ref={videoRef}
            className={styles.video}
            playsInline
            autoPlay
            aria-label="Live stream"
            onPointerDown={(event) => {
              lastPointerTypeRef.current = event.pointerType || 'mouse';
            }}
            onClick={handleVideoClick}
          />

          {viewerStream.hasStream && !roomState.playback.playing ? (
            <div className={styles.pausedBadge}>Paused</div>
          ) : null}

          {!viewerStream.hasStream ? (
            <div className={styles.waitingOverlay}>
              <span className={`${styles.crop} ${styles.cropTl}`} aria-hidden="true" />
              <span className={`${styles.crop} ${styles.cropTr}`} aria-hidden="true" />
              <span className={`${styles.crop} ${styles.cropBl}`} aria-hidden="true" />
              <span className={`${styles.crop} ${styles.cropBr}`} aria-hidden="true" />
              <div className={styles.waitingCopy}>
                <p className={styles.waitingTitle}>
                  {hostConnected
                    ? `Waiting for ${host?.name ?? 'the host'} to start streaming`
                    : `Waiting for ${host?.name ?? 'the host'} to reconnect`}
                </p>
                <p className={styles.waitingSub}>
                  You don’t need to pick a file. Playback begins here once the stream starts.
                </p>
              </div>
            </div>
          ) : null}

          {viewerStream.autoplayBlocked ? (
            <div className={styles.tapOverlay}>
              <div className={styles.tapInner}>
                <p className={styles.tapText}>Browser paused playback — tap to start watching.</p>
                <button type="button" className={styles.tapBtn} onClick={viewerStream.tapToJoin}>
                  Tap to join
                </button>
              </div>
            </div>
          ) : null}

          <ReactionOverlay reactions={reactions} />

          {!chatOpen && toastMessage ? (
            <ChatToast message={toastMessage} onOpenChat={onOpenChat} />
          ) : null}

          {isFullscreen ? (
            <div className={`${styles.fsTopBar} ${chrome.visible ? styles.chromeShown : styles.chromeFaded}`}>
              <span className={styles.fsStatus} role="status" aria-live="polite">
                {viewerStatusLine}
              </span>
            </div>
          ) : null}

          <div className={`${styles.controlsOverlay} ${chrome.visible ? styles.chromeShown : styles.chromeFaded}`}>
            {isFullscreen ? (
              <div className={styles.fsReactions}>
                <ReactionBar disabled={!connected} onReact={onSendReaction} />
              </div>
            ) : null}
            <Controls
              playing={roomState.playback.playing}
              currentTime={viewerStream.hostTime}
              duration={viewerStream.hostDuration}
              volume={volume}
              muted={muted}
              isFullscreen={isFullscreen}
              hasSubtitles={false}
              subtitlesEnabled={false}
              disabled={!viewerStream.hasStream || (!roomState.playback.playing && !bothReady)}
              syncState={syncState}
              syncLabel={viewerStatusLine}
              showChatToggle={isFullscreen || !chatOpen}
              chatOpen={chatOpen}
              unreadChat={unreadChat}
              onToggleChat={onToggleChat}
              onTogglePlay={handleTogglePlay}
              onSeek={handleSeek}
              onVolumeChange={(next) => {
                setVolume(next);
                if (next > 0 && muted) {
                  setMuted(false);
                }
              }}
              onToggleMute={() => setMuted((prev) => !prev)}
              onToggleSubtitles={() => {}}
              onToggleFullscreen={handleToggleFullscreen}
            />
          </div>

          {isFullscreen && chatOpen ? (
            <ChatPanel
              messages={messages}
              currentMemberId={memberId}
              connected={connected}
              onSendMessage={onSendChat}
              onClose={onToggleChat}
              inFullscreen
            />
          ) : null}
        </div>

        <div className={styles.captionSlot} role="status" aria-live="polite">
          <span>{viewerStatusLine}</span>
        </div>

        <ReactionBar disabled={!connected} onReact={onSendReaction} />
      </div>

      {chatOpen && !isFullscreen ? (
        <ChatPanel
          messages={messages}
          currentMemberId={memberId}
          connected={connected}
          onSendMessage={onSendChat}
          onClose={onToggleChat}
        />
      ) : null}
    </div>
  );
}
