import type { Server, Socket } from 'socket.io';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  chatSendSchema,
  clockPingSchema,
  fileSetSchema,
  memberBufferingSchema,
  memberReadySchema,
  playbackRequestSchema,
  reactionSendSchema,
  roomCreateSchema,
  roomJoinSchema,
  rtcIceSchema,
  rtcSdpSchema,
  streamTimeSchema,
  type ClientToServerEvents,
  type RoomAuthResponse,
  type RoomError,
  type ServerToClientEvents,
} from '@watchroom/shared';
import type { RoomStore } from './rooms.js';
import { buildIceServers, getMaxVideoBitrateBps } from './turn.js';

type TypedServer = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

function emitError(socket: TypedSocket, error: RoomError): void {
  socket.emit(SERVER_EVENTS.ROOM_ERROR, error);
}

function detachCurrentRoom(io: TypedServer, socket: TypedSocket, store: RoomStore): void {
  const previous = store.disconnectSocket(socket.id);
  if (!previous) {
    return;
  }
  socket.leave(previous.room.id);
  io.to(previous.room.id).emit(SERVER_EVENTS.ROOM_STATE, store.toRoomState(previous.room));
}

export function registerHandlers(io: TypedServer, store: RoomStore): void {
  io.on('connection', (socket) => {
    socket.on(CLIENT_EVENTS.ROOM_CREATE, (rawPayload, ack) => {
      const parsed = roomCreateSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const error: RoomError = {
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid room create payload',
        };
        emitError(socket, error);
        if (typeof ack === 'function') {
          const response: RoomAuthResponse = { ok: false, ...error };
          ack(response);
        }
        return;
      }

      detachCurrentRoom(io, socket, store);

      const { room, member } = store.createRoom(parsed.data.name, socket.id, parsed.data.mode);
      socket.join(room.id);

      const response: RoomAuthResponse = {
        ok: true,
        roomId: room.id,
        memberId: member.id,
        token: member.token,
      };
      if (typeof ack === 'function') {
        ack(response);
      }

      io.to(room.id).emit(SERVER_EVENTS.ROOM_STATE, store.toRoomState(room));
    });

    socket.on(CLIENT_EVENTS.ROOM_JOIN, (rawPayload, ack) => {
      const parsed = roomJoinSchema.safeParse(rawPayload);
      if (!parsed.success) {
        const error: RoomError = {
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid room join payload',
        };
        emitError(socket, error);
        if (typeof ack === 'function') {
          const response: RoomAuthResponse = { ok: false, ...error };
          ack(response);
        }
        return;
      }

      const existing = store.getRoomBySocket(socket.id);
      if (existing && existing.room.id !== parsed.data.roomId) {
        detachCurrentRoom(io, socket, store);
      }

      const result = store.joinRoom(
        parsed.data.roomId,
        parsed.data.name,
        socket.id,
        parsed.data.token,
      );

      if (!result.ok) {
        const error: RoomError = { code: result.code, message: result.message };
        emitError(socket, error);
        if (typeof ack === 'function') {
          const response: RoomAuthResponse = { ok: false, ...error };
          ack(response);
        }
        return;
      }

      if (result.previousSocketId) {
        const previousSocket = io.sockets.sockets.get(result.previousSocketId);
        if (previousSocket) {
          previousSocket.leave(result.room.id);
        }
      }

      socket.join(result.room.id);

      const response: RoomAuthResponse = {
        ok: true,
        roomId: result.room.id,
        memberId: result.member.id,
        token: result.member.token,
      };
      if (typeof ack === 'function') {
        ack(response);
      }

      io.to(result.room.id).emit(SERVER_EVENTS.ROOM_STATE, store.toRoomState(result.room));
      socket.emit(SERVER_EVENTS.CHAT_HISTORY, {
        roomId: result.room.id,
        messages: store.getChatHistory(result.room.id),
      });
    });

    socket.on(CLIENT_EVENTS.FILE_SET, (rawPayload) => {
      const parsed = fileSetSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitError(socket, {
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid file metadata',
        });
        return;
      }

      const updated = store.setMemberFile(socket.id, parsed.data);
      if (!updated) {
        emitError(socket, { code: 'NOT_IN_ROOM', message: 'Join a room first' });
        return;
      }

      io.to(updated.room.id).emit(SERVER_EVENTS.ROOM_STATE, store.toRoomState(updated.room));
    });

    socket.on(CLIENT_EVENTS.MEMBER_READY, (rawPayload) => {
      const parsed = memberReadySchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitError(socket, {
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid ready payload',
        });
        return;
      }

      const updated = store.setMemberReady(socket.id, parsed.data.ready);
      if (!updated) {
        emitError(socket, { code: 'NOT_IN_ROOM', message: 'Join a room first' });
        return;
      }

      io.to(updated.room.id).emit(SERVER_EVENTS.ROOM_STATE, store.toRoomState(updated.room));
    });

    socket.on(CLIENT_EVENTS.MEMBER_BUFFERING, (rawPayload) => {
      const parsed = memberBufferingSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitError(socket, {
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid buffering payload',
        });
        return;
      }

      const updated = store.setMemberBuffering(socket.id, parsed.data.buffering);
      if (!updated) {
        emitError(socket, { code: 'NOT_IN_ROOM', message: 'Join a room first' });
        return;
      }

      io.to(updated.room.id).emit(SERVER_EVENTS.ROOM_STATE, store.toRoomState(updated.room));
    });

    socket.on(CLIENT_EVENTS.PLAYBACK_REQUEST, (rawPayload) => {
      const parsed = playbackRequestSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitError(socket, {
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid playback request',
        });
        return;
      }

      const result = store.requestPlayback(socket.id, parsed.data.action, parsed.data.position);
      if (!result.ok) {
        emitError(socket, { code: result.code, message: result.message });
        return;
      }

      io.to(result.room.id).emit(SERVER_EVENTS.ROOM_STATE, store.toRoomState(result.room));
    });

    socket.on(CLIENT_EVENTS.CLOCK_PING, (rawPayload, ack) => {
      const parsed = clockPingSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitError(socket, {
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid clock ping payload',
        });
        return;
      }

      if (typeof ack === 'function') {
        ack({ serverTime: Date.now() });
      }
    });

    socket.on(CLIENT_EVENTS.CHAT_SEND, (rawPayload) => {
      const parsed = chatSendSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitError(socket, {
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid chat message',
        });
        return;
      }

      const added = store.addChatMessage(socket.id, parsed.data.text);
      if (!added) {
        emitError(socket, { code: 'NOT_IN_ROOM', message: 'Join a room first' });
        return;
      }

      io.to(added.room.id).emit(SERVER_EVENTS.CHAT_MESSAGE, added.message);
    });

    socket.on(CLIENT_EVENTS.REACTION_SEND, (rawPayload) => {
      const parsed = reactionSendSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitError(socket, {
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message ?? 'Invalid reaction',
        });
        return;
      }

      const created = store.createReaction(socket.id, parsed.data.emoji);
      if (!created) {
        emitError(socket, { code: 'NOT_IN_ROOM', message: 'Join a room first' });
        return;
      }

      io.to(created.room.id).emit(SERVER_EVENTS.REACTION_EVENT, created.reaction);
    });

    socket.on(CLIENT_EVENTS.RTC_CONFIG, (ack) => {
      const entry = store.getRoomBySocket(socket.id);
      if (!entry) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'NOT_IN_ROOM', message: 'Join a room first' });
        }
        return;
      }
      if (entry.room.mode !== 'stream') {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'UNAUTHORIZED', message: 'WebRTC is only enabled in stream mode' });
        }
        return;
      }
      if (typeof ack === 'function') {
        ack({
          ok: true,
          iceServers: buildIceServers(entry.member.id),
          maxVideoBitrateBps: getMaxVideoBitrateBps(),
        });
      }
    });

    socket.on(CLIENT_EVENTS.RTC_OFFER, (rawPayload) => {
      const parsed = rtcSdpSchema.safeParse(rawPayload);
      if (!parsed.success || parsed.data.sdp.type !== 'offer') {
        emitError(socket, { code: 'INVALID_PAYLOAD', message: 'Invalid WebRTC offer' });
        return;
      }
      const entry = store.getRoomBySocket(socket.id);
      if (!entry || entry.room.mode !== 'stream' || entry.member.id !== entry.room.hostId) {
        emitError(socket, { code: 'UNAUTHORIZED', message: 'Only the host can send offers' });
        return;
      }
      const peerSocketId = store.getPeerSocketId(socket.id);
      if (peerSocketId) {
        io.to(peerSocketId).emit(SERVER_EVENTS.RTC_OFFER, parsed.data);
      }
    });

    socket.on(CLIENT_EVENTS.RTC_ANSWER, (rawPayload) => {
      const parsed = rtcSdpSchema.safeParse(rawPayload);
      if (!parsed.success || parsed.data.sdp.type !== 'answer') {
        emitError(socket, { code: 'INVALID_PAYLOAD', message: 'Invalid WebRTC answer' });
        return;
      }
      const entry = store.getRoomBySocket(socket.id);
      if (!entry || entry.room.mode !== 'stream' || entry.member.id === entry.room.hostId) {
        emitError(socket, { code: 'UNAUTHORIZED', message: 'Only the viewer can send answers' });
        return;
      }
      const peerSocketId = store.getPeerSocketId(socket.id);
      if (peerSocketId) {
        io.to(peerSocketId).emit(SERVER_EVENTS.RTC_ANSWER, parsed.data);
      }
    });

    socket.on(CLIENT_EVENTS.RTC_ICE, (rawPayload) => {
      const parsed = rtcIceSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitError(socket, { code: 'INVALID_PAYLOAD', message: 'Invalid ICE candidate' });
        return;
      }
      const entry = store.getRoomBySocket(socket.id);
      if (!entry || entry.room.mode !== 'stream') {
        emitError(socket, { code: 'UNAUTHORIZED', message: 'WebRTC is only enabled in stream mode' });
        return;
      }
      const peerSocketId = store.getPeerSocketId(socket.id);
      if (peerSocketId) {
        io.to(peerSocketId).emit(SERVER_EVENTS.RTC_ICE, parsed.data);
      }
    });

    socket.on(CLIENT_EVENTS.RTC_RENEGOTIATE, () => {
      const entry = store.getRoomBySocket(socket.id);
      if (!entry || entry.room.mode !== 'stream' || entry.member.id === entry.room.hostId) {
        return;
      }
      const peerSocketId = store.getPeerSocketId(socket.id);
      if (peerSocketId) {
        io.to(peerSocketId).emit(SERVER_EVENTS.RTC_RENEGOTIATE);
      }
    });

    socket.on(CLIENT_EVENTS.STREAM_TIME, (rawPayload) => {
      const parsed = streamTimeSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }
      const entry = store.getRoomBySocket(socket.id);
      if (!entry || entry.room.mode !== 'stream' || entry.member.id !== entry.room.hostId) {
        return;
      }
      const peerSocketId = store.getPeerSocketId(socket.id);
      if (peerSocketId) {
        io.to(peerSocketId).emit(SERVER_EVENTS.STREAM_TIME, parsed.data);
      }
    });

    socket.on('disconnect', () => {
      const disconnected = store.disconnectSocket(socket.id);
      if (!disconnected) {
        return;
      }
      io.to(disconnected.room.id).emit(
        SERVER_EVENTS.ROOM_STATE,
        store.toRoomState(disconnected.room),
      );
    });
  });
}
