import { defineConfig } from '@playwright/test';

const PORT = 3099;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CHROMIUM_PATH = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: {
    timeout: 8_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    launchOptions: CHROMIUM_PATH ? { executablePath: CHROMIUM_PATH } : undefined,
  },
  webServer: {
    command: `node server/dist/index.js`,
    url: `${BASE_URL}/api/health`,
    env: {
      PORT: String(PORT),
      NODE_ENV: 'production',
      STUN_URLS: '',
      STREAM_MAX_VIDEO_BITRATE_BPS: '10000000',
    },
    reuseExistingServer: false,
    timeout: 15_000,
  },
});
