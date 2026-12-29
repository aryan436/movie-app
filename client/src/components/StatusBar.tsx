import { useState } from 'react';
import type { PlaybackNotice, PublicMember } from '@watchroom/shared';
import { formatDuration } from '../lib/fingerprint';
import { buildInviteLink } from '../lib/socket';
import styles from './StatusBar.module.css';

type StatusBarProps = {
  roomId: string;
  members: PublicMember[];
  currentMemberId: string | null;
  connected: boolean;
  lastAction?: PlaybackNotice;
  playbackPosition?: number;
  onLeave: () => void;
};

function getMemberStatus(member: PublicMember): { label: string; tone: 'ok' | 'warn' | 'danger' } {
  if (!member.connected) {
    return { label: 'Disconnected', tone: 'danger' };
  }
  if (member.buffering) {
    return { label: 'Buffering', tone: 'warn' };
  }
  if (member.ready) {
    return { label: 'Ready', tone: 'ok' };
  }
  return { label: 'Choosing file', tone: 'warn' };
}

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

export function StatusBar({
  roomId,
  members,
  currentMemberId,
  connected,
  lastAction,
  playbackPosition,
  onLeave,
}: StatusBarProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyInvite = async () => {
    const link = buildInviteLink(roomId);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy invite link:', link);
    }
  };

  const noticeText = formatNotice(lastAction, playbackPosition);

  return (
    <header className={styles.bar}>
      <div className={styles.left}>
        <button type="button" className={styles.brand} onClick={onLeave}>
          WatchRoom
        </button>
        <span className={styles.conn}>
          <span className={`${styles.dot} ${connected ? styles.dotOk : styles.dotDanger}`} />
          {connected ? 'Connected' : 'Reconnecting…'}
        </span>
      </div>

      <div className={styles.members} aria-label="Room members">
        {members.map((member) => {
          const status = getMemberStatus(member);
          const dotTone =
            status.tone === 'ok'
              ? styles.dotOk
              : status.tone === 'danger'
                ? styles.dotDanger
                : '';
          return (
            <div key={member.id} className={styles.member}>
              <span className={`${styles.dot} ${dotTone}`} />
              <span className={styles.memberName}>
                {member.name}
                {member.id === currentMemberId ? <span className={styles.you}> (you)</span> : null}
              </span>
              <span className={styles.stateLabel}>{status.label}</span>
            </div>
          );
        })}
      </div>

      <div className={styles.right}>
        {noticeText ? (
          <span className={styles.notice} role="status" aria-live="polite">
            {noticeText}
          </span>
        ) : null}
        <button type="button" className={styles.inviteBtn} onClick={() => void handleCopyInvite()}>
          {copied ? 'Link copied!' : 'Copy invite link'}
        </button>
      </div>
    </header>
  );
}
