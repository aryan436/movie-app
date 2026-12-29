import type {
  ChatHistory,
  ChatMessage,
  ChatSendPayload,
  ClockPingPayload,
  ClockPingResponse,
  FileSetPayload,
  MemberBufferingPayload,
  MemberReadyPayload,
  PlaybackRequestPayload,
  ReactionEvent,
  ReactionSendPayload,
  RoomAuthResponse,
  RoomCreatePayload,
  RoomError,
  RoomJoinPayload,
  RoomState,
  RtcConfigResponse,
  RtcIcePayload,
  RtcSdpPayload,
  StreamTimePayload,
} from './types.js';

export const CLIENT_EVENTS = {
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  FILE_SET: 'file:set',
  MEMBER_READY: 'member:ready',
  MEMBER_BUFFERING: 'member:buffering',
  PLAYBACK_REQUEST: 'playback:request',
  CLOCK_PING: 'clock:ping',
  CHAT_SEND: 'chat:send',
  REACTION_SEND: 'reaction:send',
  RTC_CONFIG: 'rtc:config',
  RTC_OFFER: 'rtc:offer',
  RTC_ANSWER: 'rtc:answer',
  RTC_ICE: 'rtc:ice',
  RTC_RENEGOTIATE: 'rtc:renegotiate',
  STREAM_TIME: 'stream:time',
} as const;

export const SERVER_EVENTS = {
  ROOM_STATE: 'room:state',
  ROOM_ERROR: 'room:error',
  CHAT_MESSAGE: 'chat:message',
  CHAT_HISTORY: 'chat:history',
  REACTION_EVENT: 'reaction:event',
  RTC_OFFER: 'rtc:offer',
  RTC_ANSWER: 'rtc:answer',
  RTC_ICE: 'rtc:ice',
  RTC_RENEGOTIATE: 'rtc:renegotiate',
  STREAM_TIME: 'stream:time',
} as const;

export type ClientToServerEvents = {
  [CLIENT_EVENTS.ROOM_CREATE]: (
    payload: RoomCreatePayload,
    ack: (response: RoomAuthResponse) => void,
  ) => void;
  [CLIENT_EVENTS.ROOM_JOIN]: (
    payload: RoomJoinPayload,
    ack: (response: RoomAuthResponse) => void,
  ) => void;
  [CLIENT_EVENTS.FILE_SET]: (payload: FileSetPayload) => void;
  [CLIENT_EVENTS.MEMBER_READY]: (payload: MemberReadyPayload) => void;
  [CLIENT_EVENTS.MEMBER_BUFFERING]: (payload: MemberBufferingPayload) => void;
  [CLIENT_EVENTS.PLAYBACK_REQUEST]: (payload: PlaybackRequestPayload) => void;
  [CLIENT_EVENTS.CLOCK_PING]: (
    payload: ClockPingPayload,
    ack: (response: ClockPingResponse) => void,
  ) => void;
  [CLIENT_EVENTS.CHAT_SEND]: (payload: ChatSendPayload) => void;
  [CLIENT_EVENTS.REACTION_SEND]: (payload: ReactionSendPayload) => void;
  [CLIENT_EVENTS.RTC_CONFIG]: (ack: (response: RtcConfigResponse) => void) => void;
  [CLIENT_EVENTS.RTC_OFFER]: (payload: RtcSdpPayload) => void;
  [CLIENT_EVENTS.RTC_ANSWER]: (payload: RtcSdpPayload) => void;
  [CLIENT_EVENTS.RTC_ICE]: (payload: RtcIcePayload) => void;
  [CLIENT_EVENTS.RTC_RENEGOTIATE]: () => void;
  [CLIENT_EVENTS.STREAM_TIME]: (payload: StreamTimePayload) => void;
};

export type ServerToClientEvents = {
  [SERVER_EVENTS.ROOM_STATE]: (state: RoomState) => void;
  [SERVER_EVENTS.ROOM_ERROR]: (error: RoomError) => void;
  [SERVER_EVENTS.CHAT_MESSAGE]: (message: ChatMessage) => void;
  [SERVER_EVENTS.CHAT_HISTORY]: (history: ChatHistory) => void;
  [SERVER_EVENTS.REACTION_EVENT]: (reaction: ReactionEvent) => void;
  [SERVER_EVENTS.RTC_OFFER]: (payload: RtcSdpPayload) => void;
  [SERVER_EVENTS.RTC_ANSWER]: (payload: RtcSdpPayload) => void;
  [SERVER_EVENTS.RTC_ICE]: (payload: RtcIcePayload) => void;
  [SERVER_EVENTS.RTC_RENEGOTIATE]: () => void;
  [SERVER_EVENTS.STREAM_TIME]: (payload: StreamTimePayload) => void;
};
