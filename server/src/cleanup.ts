import type { InternalRoom, RoomStore } from './rooms.js';

export const DEFAULT_CLEANUP_INTERVAL_MS = 15_000;
export const DEFAULT_END_CHECK_INTERVAL_MS = 1_000;

export function startRoomCleanup(
  store: RoomStore,
  onRoomUpdated: (room: InternalRoom) => void,
  intervalMs: number = DEFAULT_CLEANUP_INTERVAL_MS,
): () => void {
  const cleanupTimer = setInterval(() => {
    const { updatedRooms } = store.cleanup();
    for (const room of updatedRooms) {
      onRoomUpdated(room);
    }
  }, intervalMs);
  cleanupTimer.unref();

  const endCheckTimer = setInterval(() => {
    const endedRooms = store.endExpiredPlaybacks();
    for (const room of endedRooms) {
      onRoomUpdated(room);
    }
  }, DEFAULT_END_CHECK_INTERVAL_MS);
  endCheckTimer.unref();

  return () => {
    clearInterval(cleanupTimer);
    clearInterval(endCheckTimer);
  };
}
