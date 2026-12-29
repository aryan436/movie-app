import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@watchroom/shared';

export type WatchRoomSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export type StoredSession = {
  roomId: string;
  memberId: string;
  token: string;
  name: string;
};

let sharedSocket: WatchRoomSocket | null = null;

export function getSocket(): WatchRoomSocket {
  if (!sharedSocket) {
    sharedSocket = io({
      autoConnect: true,
    });
  }
  return sharedSocket;
}

const SESSION_KEY_PREFIX = 'watchroom:session:';

export function saveSession(session: StoredSession): void {
  try {
    sessionStorage.setItem(`${SESSION_KEY_PREFIX}${session.roomId}`, JSON.stringify(session));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

export function loadSession(roomId: string): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(`${SESSION_KEY_PREFIX}${roomId}`);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      parsed.roomId === roomId &&
      typeof parsed.memberId === 'string' &&
      typeof parsed.token === 'string' &&
      typeof parsed.name === 'string'
    ) {
      return parsed as StoredSession;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearSession(roomId: string): void {
  try {
    sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${roomId}`);
  } catch {
    // Ignore storage errors
  }
}

export function buildInviteLink(roomId: string): string {
  return `${window.location.origin}/room/${encodeURIComponent(roomId)}`;
}

export function extractRoomId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/room\/([a-zA-Z0-9_-]+)/);
  if (match?.[1]) {
    return match[1];
  }
  return trimmed;
}
