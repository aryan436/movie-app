export type RoomMode = 'sync' | 'stream';

export type FileInfo = {
  size: number;
  duration: number;
  hash: string;
};

export type PlaybackAction = 'play' | 'pause' | 'seek';

export type PlaybackNoticeAction = 'play' | 'pause' | 'seek' | 'buffer' | 'disconnect' | 'end';

export type PlaybackNotice = {
  by: string;
  action: PlaybackNoticeAction;
};

export type Playback = {
  playing: boolean;
  position: number; // seconds, at the moment of anchor
  anchor: number; // server time in ms
  seq: number; // increases on every change
  lastAction?: PlaybackNotice;
};

export type Member = {
  id: string;
  token: string; // private, for reconnecting — never sent to other members
  name: string;
  file?: FileInfo;
  ready: boolean;
  buffering: boolean;
  connected: boolean;
};

export type PublicMember = Omit<Member, 'token'>;

export type Room = {
  id: string;
  mode: RoomMode;
  hostId: string;
  members: Member[];
  playback: Playback;
};

export type RoomState = {
  roomId: string;
  mode: RoomMode;
  hostId: string;
  members: PublicMember[];
  playback: Playback;
};

export type RoomErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'INVALID_PAYLOAD'
  | 'NOT_IN_ROOM'
  | 'NOT_READY'
  | 'UNAUTHORIZED'
  | 'INTERNAL_ERROR';

export type RoomError = {
  code: RoomErrorCode;
  message: string;
};

export type RoomCreatePayload = {
  name: string;
  mode?: RoomMode;
};

export type RoomJoinPayload = {
  roomId: string;
  name: string;
  token?: string;
};

export type FileSetPayload = FileInfo;

export type MemberReadyPayload = {
  ready: boolean;
};

export type MemberBufferingPayload = {
  buffering: boolean;
};

export type PlaybackRequestPayload = {
  action: PlaybackAction;
  position: number;
};

export type ClockPingPayload = {
  clientSentAt: number;
};

export type RoomAuthResponse =
  | {
      ok: true;
      roomId: string;
      memberId: string;
      token: string;
    }
  | {
      ok: false;
      code: RoomErrorCode;
      message: string;
    };

export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '👏', '🔥', '🍿'] as const;

export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export const CHAT_MESSAGE_MAX_LENGTH = 500;

export type ChatMessage = {
  id: string;
  memberId: string;
  memberName: string;
  text: string;
  sentAt: number; // server time in ms
};

export type ChatHistory = {
  roomId: string;
  messages: ChatMessage[];
};

export type ReactionEvent = {
  id: string;
  memberId: string;
  memberName: string;
  emoji: ReactionEmoji;
  sentAt: number; // server time in ms
};

export type ChatSendPayload = {
  text: string;
};

export type ReactionSendPayload = {
  emoji: ReactionEmoji;
};

export type ClockPingResponse = {
  serverTime: number;
};

export type IceServerConfig = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

export type RtcConfigResponse =
  | {
      ok: true;
      iceServers: IceServerConfig[];
      maxVideoBitrateBps: number;
    }
  | {
      ok: false;
      code: RoomErrorCode;
      message: string;
    };

export type RtcSdpPayload = {
  sdp: {
    type: 'offer' | 'answer';
    sdp: string;
  };
};

export type RtcIcePayload = {
  candidate: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  };
};

export type StreamTimePayload = {
  currentTime: number;
  duration: number;
};
