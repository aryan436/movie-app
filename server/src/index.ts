import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import {
  SERVER_EVENTS,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@watchroom/shared';
import { startRoomCleanup } from './cleanup.js';
import { registerHandlers } from './handlers.js';
import { RoomStore } from './rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST_DIR = path.resolve(__dirname, '../../client/dist');

const PORT = Number(process.env.PORT ?? 3010);
const ALLOWED_ORIGINS = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  : null;

function isAllowedDevOrigin(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  } catch {
    return false;
  }
}

const app = express();
app.disable('x-powered-by');
const httpServer = createServer(app);

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (ALLOWED_ORIGINS) {
        callback(null, ALLOWED_ORIGINS.includes(origin));
        return;
      }
      if (process.env.NODE_ENV === 'production') {
        callback(null, false);
        return;
      }
      callback(null, isAllowedDevOrigin(origin));
    },
    methods: ['GET', 'POST'],
  },
});

const store = new RoomStore();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

if (existsSync(CLIENT_DIST_DIR)) {
  app.use(express.static(CLIENT_DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
      next();
      return;
    }
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

registerHandlers(io, store);

const stopCleanup = startRoomCleanup(store, (room) => {
  io.to(room.id).emit(SERVER_EVENTS.ROOM_STATE, store.toRoomState(room));
});

const shutdown = () => {
  stopCleanup();
  io.close(() => {
    httpServer.close(() => {
      process.exit(0);
    });
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

httpServer.on('close', () => {
  stopCleanup();
});

httpServer.listen(PORT, () => {
  console.log(`WatchRoom server listening on http://localhost:${PORT}`);
});
