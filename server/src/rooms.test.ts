import { describe, expect, it } from 'vitest';
import { EMPTY_ROOM_TTL_MS, MAX_CHAT_MESSAGES, RECONNECT_WINDOW_MS, RoomStore } from './rooms.js';

describe('RoomStore', () => {
  it('creates rooms with unique IDs and never exposes tokens in room state', () => {
    const store = new RoomStore(() => 1_000);
    const first = store.createRoom('Asha', 'sock-1');
    const second = store.createRoom('Dev', 'sock-2');

    expect(first.room.id).not.toBe(second.room.id);
    expect(first.room.id.length).toBeGreaterThanOrEqual(12);
    expect(first.member.token.length).toBeGreaterThanOrEqual(24);

    const state = store.toRoomState(first.room);
    expect(state.roomId).toBe(first.room.id);
    expect(state.members).toHaveLength(1);
    expect('token' in (state.members[0] ?? {})).toBe(false);
    expect(state.members[0]).toEqual({
      id: first.member.id,
      name: 'Asha',
      ready: false,
      buffering: false,
      connected: true,
    });
  });

  it('allows up to 2 members and refuses a third with ROOM_FULL', () => {
    const store = new RoomStore(() => 1_000);
    const { room } = store.createRoom('Asha', 'sock-1');

    const second = store.joinRoom(room.id, 'Dev', 'sock-2');
    expect(second.ok).toBe(true);

    const third = store.joinRoom(room.id, 'Sam', 'sock-3');
    expect(third).toEqual({
      ok: false,
      code: 'ROOM_FULL',
      message: 'Room is full',
    });
  });

  it('returns ROOM_NOT_FOUND for unknown room IDs', () => {
    const store = new RoomStore(() => 1_000);
    const result = store.joinRoom('missing-room-id', 'Asha', 'sock-1');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('ROOM_NOT_FOUND');
    }
  });

  it('restores the same seat when reconnecting with a valid token within 2 minutes', () => {
    let now = 1_000;
    const store = new RoomStore(() => now);
    const { room, member: asha } = store.createRoom('Asha', 'sock-1');
    const dev = store.joinRoom(room.id, 'Dev', 'sock-2');
    expect(dev.ok).toBe(true);

    store.disconnectSocket('sock-1');
    now += RECONNECT_WINDOW_MS - 1_000;

    // A wrong token must still be refused because Asha's seat is reserved
    const wrongToken = store.joinRoom(room.id, 'Intruder', 'sock-3', 'x'.repeat(32));
    expect(wrongToken.ok).toBe(false);
    if (!wrongToken.ok) {
      expect(wrongToken.code).toBe('ROOM_FULL');
    }

    const rejoined = store.joinRoom(room.id, 'Asha', 'sock-4', asha.token);
    expect(rejoined.ok).toBe(true);
    if (rejoined.ok) {
      expect(rejoined.reconnected).toBe(true);
      expect(rejoined.member.id).toBe(asha.id);
      expect(rejoined.member.connected).toBe(true);
    }
  });

  it('frees a disconnected seat after the 2-minute reconnect window expires', () => {
    let now = 1_000;
    const store = new RoomStore(() => now);
    const { room, member: asha } = store.createRoom('Asha', 'sock-1');
    store.joinRoom(room.id, 'Dev', 'sock-2');

    store.disconnectSocket('sock-1');
    now += RECONNECT_WINDOW_MS;

    const cleanup = store.cleanup(now);
    expect(cleanup.updatedRooms).toHaveLength(1);
    expect(cleanup.deletedRoomIds).toHaveLength(0);

    // Asha's old token no longer restores the expired seat
    const newGuest = store.joinRoom(room.id, 'Sam', 'sock-3', asha.token);
    expect(newGuest.ok).toBe(true);
    if (newGuest.ok) {
      expect(newGuest.reconnected).toBe(false);
      expect(newGuest.member.id).not.toBe(asha.id);
      expect(newGuest.member.name).toBe('Sam');
    }
  });

  it('pauses active playback when a member disconnects', () => {
    let now = 10_000;
    const store = new RoomStore(() => now);
    const { room } = store.createRoom('Asha', 'sock-1');
    store.joinRoom(room.id, 'Dev', 'sock-2');

    room.playback = {
      playing: true,
      position: 30,
      anchor: 10_000,
      seq: 2,
    };

    now = 14_500;
    const result = store.disconnectSocket('sock-1');
    expect(result).not.toBeNull();
    expect(room.playback.playing).toBe(false);
    expect(room.playback.position).toBeCloseTo(34.5, 5);
    expect(room.playback.seq).toBe(3);
    expect(room.playback.lastAction).toEqual({ by: 'Asha', action: 'disconnect' });
  });

  it('deletes an empty room only after 10 minutes', () => {
    let now = 0;
    const store = new RoomStore(() => now);
    const { room } = store.createRoom('Asha', 'sock-1');

    store.disconnectSocket('sock-1');
    now = EMPTY_ROOM_TTL_MS - 1;
    expect(store.cleanup(now).deletedRoomIds).toEqual([]);
    expect(store.size).toBe(1);

    now = EMPTY_ROOM_TTL_MS;
    expect(store.cleanup(now).deletedRoomIds).toEqual([room.id]);
    expect(store.size).toBe(0);
  });

  it('cancels empty-room deletion when a member rejoins before 10 minutes', () => {
    let now = 0;
    const store = new RoomStore(() => now);
    const { room, member } = store.createRoom('Asha', 'sock-1');

    store.disconnectSocket('sock-1');
    now = 60_000;
    const rejoined = store.joinRoom(room.id, 'Asha', 'sock-2', member.token);
    expect(rejoined.ok).toBe(true);

    now = EMPTY_ROOM_TTL_MS + 120_000;
    expect(store.cleanup(now).deletedRoomIds).toEqual([]);
    expect(store.size).toBe(1);
  });

  it('stores member file metadata and resets ready when changing file', () => {
    const store = new RoomStore(() => 1_000);
    const { room, member } = store.createRoom('Asha', 'sock-1');
    member.ready = true;

    const file = { size: 123_456, duration: 95.2, hash: 'a'.repeat(64) };
    const updated = store.setMemberFile('sock-1', file);
    expect(updated).not.toBeNull();
    expect(member.file).toEqual(file);
    expect(member.ready).toBe(false);

    const state = store.toRoomState(room);
    expect(state.members[0]?.file).toEqual(file);
  });

  it('rejects play until both members are connected, ready, and not buffering', () => {
    let now = 1_000;
    const store = new RoomStore(() => now);
    const { room } = store.createRoom('Asha', 'sock-1');

    // Only one person in room
    expect(store.requestPlayback('sock-1', 'play', 0)).toMatchObject({
      ok: false,
      code: 'NOT_READY',
    });

    store.joinRoom(room.id, 'Dev', 'sock-2');
    store.setMemberReady('sock-1', true);

    // Only one ready
    expect(store.requestPlayback('sock-1', 'play', 0)).toMatchObject({
      ok: false,
      code: 'NOT_READY',
    });

    store.setMemberReady('sock-2', true);
    store.setMemberBuffering('sock-2', true);

    // One buffering
    expect(store.requestPlayback('sock-1', 'play', 0)).toMatchObject({
      ok: false,
      code: 'NOT_READY',
    });

    store.setMemberBuffering('sock-2', false);
    const started = store.requestPlayback('sock-1', 'play', 0);
    expect(started.ok).toBe(true);
    expect(room.playback).toEqual({
      playing: true,
      position: 0,
      anchor: 1_500,
      seq: 1,
      lastAction: { by: 'Asha', action: 'play' },
    });

    // Pause computes expected position at now
    now = 6_500;
    const paused = store.requestPlayback('sock-2', 'pause', 999);
    expect(paused.ok).toBe(true);
    expect(room.playback.playing).toBe(false);
    expect(room.playback.position).toBeCloseTo(5, 5);
    expect(room.playback.seq).toBe(2);
    expect(room.playback.lastAction).toEqual({ by: 'Dev', action: 'pause' });
  });

  it('handles seek while paused and playing, and pauses on buffering without auto-resuming', () => {
    let now = 10_000;
    const store = new RoomStore(() => now);
    const { room } = store.createRoom('Asha', 'sock-1');
    store.joinRoom(room.id, 'Dev', 'sock-2');
    const file = { size: 5000, duration: 120, hash: 'b'.repeat(64) };
    store.setMemberFile('sock-1', file);
    store.setMemberFile('sock-2', file);
    store.setMemberReady('sock-1', true);
    store.setMemberReady('sock-2', true);

    // Seek while paused
    store.requestPlayback('sock-1', 'seek', 40);
    expect(room.playback.playing).toBe(false);
    expect(room.playback.position).toBe(40);
    expect(room.playback.seq).toBe(1);

    // Play uses authoritative server position (40)
    store.requestPlayback('sock-1', 'play', 0);
    expect(room.playback.playing).toBe(true);
    expect(room.playback.position).toBe(40);
    expect(room.playback.anchor).toBe(10_500);

    // Seek while playing sets anchor = now + 500 and clamps to duration
    now = 12_000;
    store.requestPlayback('sock-2', 'seek', 250);
    expect(room.playback.playing).toBe(true);
    expect(room.playback.position).toBe(120);
    expect(room.playback.anchor).toBe(12_500);

    // Buffering pauses and clearing buffering does not resume
    store.requestPlayback('sock-2', 'seek', 50);
    now = 15_500;
    store.setMemberBuffering('sock-2', true);
    expect(room.playback.playing).toBe(false);
    expect(room.playback.position).toBeCloseTo(53, 5);
    expect(room.playback.lastAction).toEqual({ by: 'Dev', action: 'buffer' });

    store.setMemberBuffering('sock-2', false);
    expect(room.playback.playing).toBe(false);
  });

  it('stops playback at movie duration', () => {
    let now = 0;
    const store = new RoomStore(() => now);
    const { room } = store.createRoom('Asha', 'sock-1');
    store.joinRoom(room.id, 'Dev', 'sock-2');
    const file = { size: 5000, duration: 10, hash: 'c'.repeat(64) };
    store.setMemberFile('sock-1', file);
    store.setMemberFile('sock-2', file);
    store.setMemberReady('sock-1', true);
    store.setMemberReady('sock-2', true);

    store.requestPlayback('sock-1', 'play', 0);
    now = 12_000;
    const ended = store.endExpiredPlaybacks(now);
    expect(ended).toHaveLength(1);
    expect(room.playback.playing).toBe(false);
    expect(room.playback.position).toBe(10);
    expect(room.playback.lastAction?.action).toBe('end');
  });

  it('stores chat messages in memory with a cap and never changes playback state or seq', () => {
    let now = 5_000;
    const store = new RoomStore(() => now);
    const { room, member: asha } = store.createRoom('Asha', 'sock-1');
    const playbackBefore = { ...room.playback };

    for (let i = 0; i < MAX_CHAT_MESSAGES + 15; i += 1) {
      now += 10;
      const result = store.addChatMessage('sock-1', `msg-${i}`);
      expect(result).not.toBeNull();
      expect(result?.message.memberId).toBe(asha.id);
      expect(result?.message.memberName).toBe('Asha');
    }

    const history = store.getChatHistory(room.id);
    expect(history).toHaveLength(MAX_CHAT_MESSAGES);
    expect(history[0]?.text).toBe('msg-15');
    expect(history[MAX_CHAT_MESSAGES - 1]?.text).toBe(`msg-${MAX_CHAT_MESSAGES + 14}`);
    expect(room.playback).toEqual(playbackBefore);
  });

  it('creates reactions without touching chat history or playback state', () => {
    const store = new RoomStore(() => 9_000);
    const { room, member: asha } = store.createRoom('Asha', 'sock-1');
    const playbackBefore = { ...room.playback };

    const created = store.createReaction('sock-1', '🍿');
    expect(created).not.toBeNull();
    expect(created?.reaction.memberId).toBe(asha.id);
    expect(created?.reaction.memberName).toBe('Asha');
    expect(created?.reaction.emoji).toBe('🍿');
    expect(store.getChatHistory(room.id)).toHaveLength(0);
    expect(room.playback).toEqual(playbackBefore);
  });

  it('drops chat history when an empty room is deleted', () => {
    let now = 0;
    const store = new RoomStore(() => now);
    const { room } = store.createRoom('Asha', 'sock-1');
    store.addChatMessage('sock-1', 'hello');
    expect(store.getChatHistory(room.id)).toHaveLength(1);

    store.disconnectSocket('sock-1');
    now = EMPTY_ROOM_TTL_MS;
    expect(store.cleanup(now).deletedRoomIds).toEqual([room.id]);
    expect(store.getChatHistory(room.id)).toEqual([]);
  });

  it('defaults room mode to sync and preserves hostId in stream mode', () => {
    const store = new RoomStore(() => 1_000);
    const syncRoom = store.createRoom('Asha', 'sock-1');
    expect(syncRoom.room.mode).toBe('sync');
    expect(syncRoom.room.hostId).toBe(syncRoom.member.id);

    const streamRoom = store.createRoom('Host', 'sock-2', 'stream');
    expect(streamRoom.room.mode).toBe('stream');
    expect(streamRoom.room.hostId).toBe(streamRoom.member.id);

    const state = store.toRoomState(streamRoom.room);
    expect(state.mode).toBe('stream');
    expect(state.hostId).toBe(streamRoom.member.id);
  });

  it('ignores viewer buffering events in stream mode so they never pause the room', () => {
    let now = 1_000;
    const store = new RoomStore(() => now);
    const { room } = store.createRoom('Host', 'sock-host', 'stream');
    store.joinRoom(room.id, 'Viewer', 'sock-viewer');
    store.setMemberReady('sock-host', true);
    store.setMemberReady('sock-viewer', true);

    expect(store.requestPlayback('sock-host', 'play', 0).ok).toBe(true);
    expect(room.playback.playing).toBe(true);

    now = 3_000;
    store.setMemberBuffering('sock-viewer', true);
    expect(room.playback.playing).toBe(true);
    expect(room.members.find((m) => m.name === 'Viewer')?.buffering).toBe(false);
  });

  it('uses zero anchor lead in stream mode and keeps 500 ms lead in sync mode', () => {
    const now = 10_000;
    const store = new RoomStore(() => now);
    const stream = store.createRoom('Host', 'sock-h', 'stream');
    store.joinRoom(stream.room.id, 'Viewer', 'sock-v');
    store.setMemberReady('sock-h', true);
    store.setMemberReady('sock-v', true);

    store.requestPlayback('sock-h', 'play', 0);
    expect(stream.room.playback.anchor).toBe(now);

    store.requestPlayback('sock-v', 'seek', 25);
    expect(stream.room.playback.position).toBe(25);
    expect(stream.room.playback.anchor).toBe(now);
    expect(stream.room.playback.playing).toBe(true);
  });

  it('persists host seek before first play in stream mode so play never resets to 0', () => {
    const now = 5_000;
    const store = new RoomStore(() => now);
    const stream = store.createRoom('Host', 'sock-h', 'stream');
    store.joinRoom(stream.room.id, 'Viewer', 'sock-v');
    store.setMemberReady('sock-h', true);
    // Viewer is NOT ready yet

    const seekRes = store.requestPlayback('sock-h', 'seek', 4);
    expect(seekRes.ok).toBe(true);
    expect(stream.room.playback.playing).toBe(false);
    expect(stream.room.playback.position).toBe(4);
    expect(stream.room.playback.seq).toBe(1);
    expect(stream.room.playback.lastAction).toEqual({ by: 'Host', action: 'seek' });

    // Once viewer becomes ready and presses play, server starts at 4, not 0
    store.setMemberReady('sock-v', true);
    const playRes = store.requestPlayback('sock-v', 'play', 0);
    expect(playRes.ok).toBe(true);
    expect(stream.room.playback.playing).toBe(true);
    expect(stream.room.playback.position).toBe(4);
  });
});
