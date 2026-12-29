import { z } from 'zod';
import { CHAT_MESSAGE_MAX_LENGTH, REACTION_EMOJIS } from './types.js';

const SHA256_HEX_REGEX = /^[a-fA-F0-9]{64}$/;

export const displayNameSchema = z.string().trim().min(1, 'Name is required').max(40, 'Name is too long');

export const roomIdSchema = z
  .string()
  .trim()
  .min(8, 'Invalid room ID')
  .max(64, 'Invalid room ID')
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid room ID');

export const tokenSchema = z.string().trim().min(16, 'Invalid token').max(128, 'Invalid token');

export const roomModeSchema = z.enum(['sync', 'stream']);

export const roomCreateSchema = z.object({
  name: displayNameSchema,
  mode: roomModeSchema.optional(),
});

export const roomJoinSchema = z.object({
  roomId: roomIdSchema,
  name: displayNameSchema,
  token: tokenSchema.optional(),
});

export const fileSetSchema = z.object({
  size: z.number().int().nonnegative().finite(),
  duration: z.number().finite().positive(),
  hash: z
    .string()
    .regex(SHA256_HEX_REGEX, 'Hash must be a 64-character SHA-256 hex string')
    .transform((value) => value.toLowerCase()),
});

export const memberReadySchema = z.object({
  ready: z.boolean(),
});

export const memberBufferingSchema = z.object({
  buffering: z.boolean(),
});

export const playbackActionSchema = z.enum(['play', 'pause', 'seek']);

export const playbackRequestSchema = z.object({
  action: playbackActionSchema,
  position: z.number().finite().nonnegative(),
});

export const clockPingSchema = z.object({
  clientSentAt: z.number().finite().nonnegative(),
});

export const chatSendSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(CHAT_MESSAGE_MAX_LENGTH, `Message must be ${CHAT_MESSAGE_MAX_LENGTH} characters or fewer`),
});

export const reactionEmojiSchema = z.enum(REACTION_EMOJIS);

export const reactionSendSchema = z.object({
  emoji: reactionEmojiSchema,
});

export const rtcSdpSchema = z.object({
  sdp: z.object({
    type: z.enum(['offer', 'answer']),
    sdp: z.string().min(1).max(200_000),
  }),
});

export const rtcIceSchema = z.object({
  candidate: z.object({
    candidate: z.string().max(4_096),
    sdpMid: z.string().max(64).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(32).nullable().optional(),
    usernameFragment: z.string().max(256).nullable().optional(),
  }),
});

export const streamTimeSchema = z.object({
  currentTime: z.number().finite().nonnegative(),
  duration: z.number().finite().nonnegative(),
});
