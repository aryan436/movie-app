import { useState } from 'react';
import type { PublicMember, RoomMode } from '@watchroom/shared';
import { buildInviteLink } from '../lib/socket';
import styles from './StatusBar.module.css';

type StatusBarProps = {
  roomId: string;
  mode: RoomMode;
  hostId: string;
  members: PublicMember[];
  currentMemberId: string | null;
  connected: boolean;
  playing: boolean;
  onLeave: () => void;
};

type MemberVisualStatus = {
  label: string;
  tone: 'ok' | 'accent' | 'warn' | 'danger' | 'idle';
};

function getMemberStatus(
  member: PublicMember,
  mode: RoomMode,
  hostId: string,
  playing: boolean,
): MemberVisualStatus {
  if (!member.connected) {
    return { label: 'Disconnected', tone: 'danger' };
  }
  if (member.buffering) {
    return { label: 'Buffering', tone: 'warn' };
  }

  if (mode === 'stream') {
    const isHost = member.id === hostId;
    if (isHost) {
      if (member.ready && playing) {
        return { label: 'Streaming', tone: 'ok' };
      }
      if (member.ready) {
        return { label: 'Ready', tone: 'ok' };
      }
      if (member.file) {
        return { label: 'File ready', tone: 'accent' };
      }
      return { label: 'Picking file', tone: 'idle' };
    }
    if (member.ready) {
      return { label: playing ? 'Watching' : 'Ready', tone: 'ok' };
    }
    return { label: 'Waiting', tone: 'idle' };
  }

  if (member.ready) {
    return { label: 'Ready', tone: 'ok' };
  }
  if (member.file) {
    return { label: 'File ready', tone: 'accent' };
  }
  return { label: 'Picking file', tone: 'idle' };
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 012-2h9" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

export function StatusBar({
  roomId,
  mode,
  hostId,
  members,
  currentMemberId,
  connected,
  playing,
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

  const waitingForSecondSeat = members.length < 2;

  return (
    <header className={styles.bar}>
      <div className={styles.left}>
        <button type="button" className={styles.brand} onClick={onLeave} translate="no">
          WatchRoom
        </button>
        {!connected ? (
          <span className={styles.reconnecting} role="status" aria-live="polite">
            <span className={`${styles.dot} ${styles.dotDanger}`} aria-hidden="true" />
            Reconnecting…
          </span>
        ) : null}
      </div>

      <div className={styles.members} aria-label="Room members">
        {members.map((member) => {
          const status = getMemberStatus(member, mode, hostId, playing);
          const toneClass =
            status.tone === 'ok'
              ? styles.dotOk
              : status.tone === 'accent'
                ? styles.dotAccent
                : status.tone === 'warn'
                  ? styles.dotWarn
                  : status.tone === 'danger'
                    ? styles.dotDanger
                    : styles.dotIdle;

          return (
            <div key={member.id} className={styles.member}>
              <span className={`${styles.dot} ${toneClass}`} aria-hidden="true" />
              <span className={styles.memberName}>
                {member.name}
                {member.id === currentMemberId ? <span className={styles.you}> (you)</span> : null}
              </span>
              <span className={styles.stateLabel}>{status.label}</span>
            </div>
          );
        })}

        {waitingForSecondSeat ? (
          <div className={`${styles.member} ${styles.memberEmpty}`}>
            <span className={`${styles.dot} ${styles.dotEmpty}`} aria-hidden="true" />
            <span className={styles.stateLabel}>Waiting for friend</span>
          </div>
        ) : null}
      </div>

      <div className={styles.right}>
        <button
          type="button"
          className={`${styles.inviteBtn} ${copied ? styles.inviteBtnCopied : ''}`}
          aria-label={copied ? 'Link copied' : 'Copy invite link'}
          onClick={() => void handleCopyInvite()}
          aria-live="polite"
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          <span className={styles.inviteTextFull}>{copied ? 'Link copied' : 'Copy invite link'}</span>
          <span className={styles.inviteTextShort} aria-hidden="true">{copied ? 'Copied' : 'Invite'}</span>
        </button>
      </div>
    </header>
  );
}
