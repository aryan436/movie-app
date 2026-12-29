import { randomBytes, randomUUID } from 'node:crypto';
import type {
  ChatMessage,
  FileInfo,
  Member,
  Playback,
  PlaybackAction,
  PublicMember,
  ReactionEmoji,
  ReactionEvent,
  RoomErrorCode,
  RoomMode,
  RoomState,
} from '@watchroom/shared';

export const MAX_ROOM_MEMBERS = 2;
export const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;
export const RECONNECT_WINDOW_MS = 2 * 60 * 1000;
export const PLAY_ANCHOR_LEAD_MS = 500;
export const MAX_CHAT_MESSAGES = 200;

export type InternalMember = Member & {
  socketId: string | null;
  disconnectedAt: number | null;
};

export type InternalRoom = {
  id: string;
  mode: RoomMode;
  hostId: string;
  members: InternalMember[];
  playback: Playback;
  messages: ChatMessage[];
  emptySince: number | null;
};

export type JoinRoomResult =
  | {
      ok: true;
      room: InternalRoom;
      member: InternalMember;
      previousSocketId: string | null;
      reconnected: boolean;
    }
  | {
      ok: false;
      code: 'ROOM_NOT_FOUND' | 'ROOM_FULL';
      message: string;
    };

export type PlaybackRequestResult =
  | {
      ok: true;
      room: InternalRoom;
    }
  | {
      ok: false;
      code: Extract<RoomErrorCode, 'NOT_IN_ROOM' | 'NOT_READY'>;
      message: string;
    };

export function getRoomDuration(room: InternalRoom): number | null {
  const durations = room.members
    .map((m) => m.file?.duration)
    .filter((d): d is number => typeof d === 'number' && Number.isFinite(d) && d > 0);
  if (durations.length === 0) {
    return null;
  }
  return Math.min(...durations);
}

export function computeServerExpectedPosition(
  playback: Playback,
  nowMs: number,
  duration: number | null,
): number {
  const raw = playback.playing
    ? playback.position + Math.max(0, nowMs - playback.anchor) / 1000
    : playback.position;
  const nonNegative = Math.max(0, raw);
  if (duration !== null) {
    return Math.min(nonNegative, duration);
  }
  return nonNegative;
}

export class RoomStore {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly socketToRoomId = new Map<string, string>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  get size(): number {
    return this.rooms.size;
  }

  createRoom(
    name: string,
    socketId: string,
    mode: RoomMode = 'sync',
  ): { room: InternalRoom; member: InternalMember } {
    const roomId = this.generateUniqueRoomId();
    const member: InternalMember = {
      id: randomUUID(),
      token: randomBytes(24).toString('base64url'),
      name,
      ready: false,
      buffering: false,
      connected: true,
      socketId,
      disconnectedAt: null,
    };
    const room: InternalRoom = {
      id: roomId,
      mode,
      hostId: member.id,
      members: [member],
      playback: {
        playing: false,
        position: 0,
        anchor: this.now(),
        seq: 0,
      },
      messages: [],
      emptySince: null,
    };

    this.rooms.set(roomId, room);
    this.socketToRoomId.set(socketId, roomId);
    return { room, member };
  }

  joinRoom(roomId: string, name: string, socketId: string, token?: string): JoinRoomResult {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Room not found or has expired.' };
    }

    const currentTime = this.now();
    if (room.emptySince !== null && currentTime - room.emptySince >= EMPTY_ROOM_TTL_MS) {
      this.rooms.delete(roomId);
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Room not found or has expired.' };
    }

    this.pruneExpiredMembers(room, currentTime);

    if (token) {
      const existing = room.members.find((m) => m.token === token);
      if (existing) {
        const previousSocketId = existing.socketId;
        if (previousSocketId && previousSocketId !== socketId) {
          this.socketToRoomId.delete(previousSocketId);
        }
        existing.name = name;
        existing.connected = true;
        existing.buffering = false;
        existing.disconnectedAt = null;
        existing.socketId = socketId;
        room.emptySince = null;
        this.socketToRoomId.set(socketId, room.id);
        return {
          ok: true,
          room,
          member: existing,
          previousSocketId: previousSocketId && previousSocketId !== socketId ? previousSocketId : null,
          reconnected: true,
        };
      }
    }

    if (room.members.length >= MAX_ROOM_MEMBERS) {
      return { ok: false, code: 'ROOM_FULL', message: 'Room is full' };
    }

    const member: InternalMember = {
      id: randomUUID(),
      token: randomBytes(24).toString('base64url'),
      name,
      ready: false,
      buffering: false,
      connected: true,
      socketId,
      disconnectedAt: null,
    };

    room.members.push(member);
    room.emptySince = null;
    this.socketToRoomId.set(socketId, room.id);
    return {
      ok: true,
      room,
      member,
      previousSocketId: null,
      reconnected: false,
    };
  }

  disconnectSocket(socketId: string): { room: InternalRoom; member: InternalMember } | null {
    const roomId = this.socketToRoomId.get(socketId);
    if (!roomId) {
      return null;
    }
    this.socketToRoomId.delete(socketId);

    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }

    const member = room.members.find((m) => m.socketId === socketId);
    if (!member) {
      return null;
    }

    const currentTime = this.now();
    member.connected = false;
    member.buffering = false;
    member.socketId = null;
    member.disconnectedAt = currentTime;

    if (room.playback.playing) {
      const duration = getRoomDuration(room);
      const position = computeServerExpectedPosition(room.playback, currentTime, duration);
      room.playback = {
        playing: false,
        position,
        anchor: currentTime,
        seq: room.playback.seq + 1,
        lastAction: { by: member.name, action: 'disconnect' },
      };
    }

    const hasConnected = room.members.some((m) => m.connected);
    if (!hasConnected) {
      room.emptySince = currentTime;
    }

    return { room, member };
  }

  getRoom(roomId: string): InternalRoom | undefined {
    return this.rooms.get(roomId);
  }

  getRoomBySocket(socketId: string): { room: InternalRoom; member: InternalMember } | null {
    const roomId = this.socketToRoomId.get(socketId);
    if (!roomId) {
      return null;
    }
    const room = this.rooms.get(roomId);
    if (!room) {
      this.socketToRoomId.delete(socketId);
      return null;
    }
    const member = room.members.find((m) => m.socketId === socketId);
    if (!member) {
      this.socketToRoomId.delete(socketId);
      return null;
    }
    return { room, member };
  }

  setMemberFile(
    socketId: string,
    file: FileInfo,
  ): { room: InternalRoom; member: InternalMember } | null {
    const entry = this.getRoomBySocket(socketId);
    if (!entry) {
      return null;
    }
    entry.member.file = file;
    entry.member.ready = false;

    if (entry.room.playback.playing) {
      const currentTime = this.now();
      const duration = getRoomDuration(entry.room);
      const position = computeServerExpectedPosition(entry.room.playback, currentTime, duration);
      entry.room.playback = {
        playing: false,
        position,
        anchor: currentTime,
        seq: entry.room.playback.seq + 1,
        lastAction: { by: entry.member.name, action: 'pause' },
      };
    }
    return entry;
  }

  setMemberReady(
    socketId: string,
    ready: boolean,
  ): { room: InternalRoom; member: InternalMember } | null {
    const entry = this.getRoomBySocket(socketId);
    if (!entry) {
      return null;
    }
    entry.member.ready = ready;

    if (!ready && entry.room.playback.playing) {
      const currentTime = this.now();
      const duration = getRoomDuration(entry.room);
      const position = computeServerExpectedPosition(entry.room.playback, currentTime, duration);
      entry.room.playback = {
        playing: false,
        position,
        anchor: currentTime,
        seq: entry.room.playback.seq + 1,
        lastAction: { by: entry.member.name, action: 'pause' },
      };
    }
    return entry;
  }

  setMemberBuffering(
    socketId: string,
    buffering: boolean,
  ): { room: InternalRoom; member: InternalMember } | null {
    const entry = this.getRoomBySocket(socketId);
    if (!entry) {
      return null;
    }

    // In stream mode, viewer remote video "waiting" events must never pause the room.
    if (entry.room.mode === 'stream' && entry.member.id !== entry.room.hostId) {
      return entry;
    }

    entry.member.buffering = buffering;

    // Buffering pauses the room. It does not resume by itself.
    if (buffering && entry.room.playback.playing) {
      const currentTime = this.now();
      const duration = getRoomDuration(entry.room);
      const position = computeServerExpectedPosition(entry.room.playback, currentTime, duration);
      entry.room.playback = {
        playing: false,
        position,
        anchor: currentTime,
        seq: entry.room.playback.seq + 1,
        lastAction: { by: entry.member.name, action: 'buffer' },
      };
    }
    return entry;
  }

  getPeerSocketId(socketId: string): string | null {
    const entry = this.getRoomBySocket(socketId);
    if (!entry) {
      return null;
    }
    const peer = entry.room.members.find((m) => m.id !== entry.member.id && m.connected && m.socketId);
    return peer?.socketId ?? null;
  }

  requestPlayback(
    socketId: string,
    action: PlaybackAction,
    requestedPosition: number,
  ): PlaybackRequestResult {
    const entry = this.getRoomBySocket(socketId);
    if (!entry) {
      return { ok: false, code: 'NOT_IN_ROOM', message: 'Join a room first' };
    }

    const { room, member } = entry;
    const currentTime = this.now();
    const duration = getRoomDuration(room);
    const clamp = (value: number) => {
      const nonNegative = Math.max(0, value);
      return duration !== null ? Math.min(nonNegative, duration) : nonNegative;
    };

    const anchorLead = room.mode === 'stream' ? 0 : PLAY_ANCHOR_LEAD_MS;

    if (action === 'play') {
      const bothReady =
        room.members.length === MAX_ROOM_MEMBERS &&
        room.members.every((m) => m.connected && m.ready && !m.buffering);

      if (!bothReady) {
        return {
          ok: false,
          code: 'NOT_READY',
          message: 'Both viewers must be connected, ready, and not buffering to play.',
        };
      }

      const position = room.playback.playing
        ? computeServerExpectedPosition(room.playback, currentTime, duration)
        : clamp(room.playback.position);

      room.playback = {
        playing: true,
        position,
        anchor: currentTime + anchorLead,
        seq: room.playback.seq + 1,
        lastAction: { by: member.name, action: 'play' },
      };
      return { ok: true, room };
    }

    if (action === 'pause') {
      const expected = computeServerExpectedPosition(room.playback, currentTime, duration);
      const atEnd = duration !== null && expected >= duration - 0.05;
      room.playback = {
        playing: false,
        position: atEnd && duration !== null ? duration : expected,
        anchor: currentTime,
        seq: room.playback.seq + 1,
        lastAction: { by: member.name, action: atEnd ? 'end' : 'pause' },
      };
      return { ok: true, room };
    }

    // seek
    const target = clamp(requestedPosition);
    room.playback = {
      playing: room.playback.playing,
      position: target,
      anchor: room.playback.playing ? currentTime + anchorLead : currentTime,
      seq: room.playback.seq + 1,
      lastAction: { by: member.name, action: 'seek' },
    };
    return { ok: true, room };
  }

  endExpiredPlaybacks(currentTime: number = this.now()): InternalRoom[] {
    const endedRooms: InternalRoom[] = [];
    for (const room of this.rooms.values()) {
      if (!room.playback.playing) {
        continue;
      }
      const duration = getRoomDuration(room);
      if (duration === null) {
        continue;
      }
      const expected = computeServerExpectedPosition(room.playback, currentTime, duration);
      if (expected >= duration) {
        room.playback = {
          playing: false,
          position: duration,
          anchor: currentTime,
          seq: room.playback.seq + 1,
          lastAction: { by: 'WatchRoom', action: 'end' },
        };
        endedRooms.push(room);
      }
    }
    return endedRooms;
  }

  addChatMessage(
    socketId: string,
    text: string,
  ): { room: InternalRoom; message: ChatMessage } | null {
    const entry = this.getRoomBySocket(socketId);
    if (!entry) {
      return null;
    }

    const message: ChatMessage = {
      id: randomUUID(),
      memberId: entry.member.id,
      memberName: entry.member.name,
      text,
      sentAt: this.now(),
    };

    entry.room.messages.push(message);
    if (entry.room.messages.length > MAX_CHAT_MESSAGES) {
      entry.room.messages.splice(0, entry.room.messages.length - MAX_CHAT_MESSAGES);
    }

    return { room: entry.room, message };
  }

  getChatHistory(roomId: string): ChatMessage[] {
    const room = this.rooms.get(roomId);
    return room ? [...room.messages] : [];
  }

  createReaction(
    socketId: string,
    emoji: ReactionEmoji,
  ): { room: InternalRoom; reaction: ReactionEvent } | null {
    const entry = this.getRoomBySocket(socketId);
    if (!entry) {
      return null;
    }

    const reaction: ReactionEvent = {
      id: randomUUID(),
      memberId: entry.member.id,
      memberName: entry.member.name,
      emoji,
      sentAt: this.now(),
    };

    return { room: entry.room, reaction };
  }

  cleanup(currentTime: number = this.now()): {
    updatedRooms: InternalRoom[];
    deletedRoomIds: string[];
  } {
    const updatedRooms: InternalRoom[] = [];
    const deletedRoomIds: string[] = [];

    for (const [roomId, room] of this.rooms) {
      if (room.emptySince !== null && currentTime - room.emptySince >= EMPTY_ROOM_TTL_MS) {
        for (const member of room.members) {
          if (member.socketId) {
            this.socketToRoomId.delete(member.socketId);
          }
        }
        this.rooms.delete(roomId);
        deletedRoomIds.push(roomId);
        continue;
      }

      const removed = this.pruneExpiredMembers(room, currentTime);
      if (removed) {
        updatedRooms.push(room);
      }
    }

    return { updatedRooms, deletedRoomIds };
  }

  toRoomState(room: InternalRoom): RoomState {
    const members: PublicMember[] = room.members.map((member) => {
      const pub: PublicMember = {
        id: member.id,
        name: member.name,
        ready: member.ready,
        buffering: member.buffering,
        connected: member.connected,
      };
      if (member.file) {
        pub.file = member.file;
      }
      return pub;
    });

    return {
      roomId: room.id,
      mode: room.mode,
      hostId: room.hostId,
      members,
      playback: { ...room.playback },
    };
  }

  private pruneExpiredMembers(room: InternalRoom, currentTime: number): boolean {
    const before = room.members.length;
    room.members = room.members.filter(
      (member) =>
        member.connected ||
        member.disconnectedAt === null ||
        currentTime - member.disconnectedAt < RECONNECT_WINDOW_MS,
    );
    return room.members.length !== before;
  }

  private generateUniqueRoomId(): string {
    let candidate = randomBytes(12).toString('base64url');
    while (this.rooms.has(candidate)) {
      candidate = randomBytes(12).toString('base64url');
    }
    return candidate;
  }
}
