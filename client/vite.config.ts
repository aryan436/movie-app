import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SERVER_PORT = Number(process.env.PORT ?? 3010);

const proxy = {
  '/api': `http://127.0.0.1:${SERVER_PORT}`,
  '/socket.io': {
    target: `http://127.0.0.1:${SERVER_PORT}`,
    ws: true,
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy,
  },
  preview: {
    proxy,
  },
});
