import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOVIE_A = path.join(__dirname, 'fixtures/movie-a.webm');
const MOVIE_B = path.join(__dirname, 'fixtures/movie-b.webm');

async function createRoom(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: 'Create room' }).click();
  await page.waitForURL(/\/room\/[a-zA-Z0-9_-]+$/);
  await expect(page.getByText('Choose your movie file')).toBeVisible();
  return page.url();
}

async function joinRoom(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: 'Join room' }).click();
}

async function pickVideo(page: Page, filePath: string): Promise<void> {
  await page.locator('input[type="file"][accept*="video"]').setInputFiles(filePath);
  await expect(page.locator('video')).toBeVisible();
  const detailsBtn = page.getByRole('button', { name: 'File details' });
  await expect(detailsBtn).toBeVisible();
  await detailsBtn.click();
  await expect(page.getByText(/sha256:/)).toBeVisible();
  await detailsBtn.click();
}

async function getVideoState(page: Page): Promise<{ paused: boolean; currentTime: number }> {
  return page.locator('video').evaluate((el) => {
    const video = el as HTMLVideoElement;
    return { paused: video.paused, currentTime: video.currentTime };
  });
}

async function setupTwoReadyBrowsers(
  browser: Browser,
  fileA: string = MOVIE_A,
  fileB: string = MOVIE_A,
) {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  const roomUrl = await createRoom(pageA, 'Asha');
  await joinRoom(pageB, roomUrl, 'Dev');

  await expect(pageB.getByText('Choose your movie file')).toBeVisible();
  await pickVideo(pageA, fileA);
  await pickVideo(pageB, fileB);

  return { ctxA, ctxB, pageA, pageB, roomUrl };
}

test.describe('WatchRoom two-browser sync', () => {
  test('syncs play, pause (both directions), and seeking without uploading video data', async ({
    browser,
  }) => {
    const { ctxA, ctxB, pageA, pageB } = await setupTwoReadyBrowsers(browser);
    const largePayloads: number[] = [];

    for (const page of [pageA, pageB]) {
      page.on('request', (req) => {
        const body = req.postDataBuffer();
        if (body && body.length > 10_000) {
          largePayloads.push(body.length);
        }
      });
    }

    try {
      await expect(pageA.getByText('Files match')).toBeVisible();
      await expect(pageB.getByText('Files match')).toBeVisible();

      await pageA.getByRole('button', { name: 'Ready' }).click();
      await pageB.getByRole('button', { name: 'Ready' }).click();
      await expect(pageA.getByRole('button', { name: 'Ready ✓' })).toBeVisible();
      await expect(pageB.getByRole('button', { name: 'Ready ✓' })).toBeVisible();

      // A plays, B plays
      await pageA.getByRole('button', { name: 'Play' }).click();
      await expect.poll(async () => (await getVideoState(pageA)).paused).toBe(false);
      await expect.poll(async () => (await getVideoState(pageB)).paused).toBe(false);

      // A pauses, B pauses
      await pageA.getByRole('button', { name: 'Pause' }).click();
      await expect.poll(async () => (await getVideoState(pageA)).paused).toBe(true);
      await expect.poll(async () => (await getVideoState(pageB)).paused).toBe(true);
      await expect(pageB.getByText(/Asha paused/)).toBeVisible();

      // B plays, then B pauses -> A pauses
      await pageB.getByRole('button', { name: 'Play' }).click();
      await expect.poll(async () => (await getVideoState(pageA)).paused).toBe(false);
      await expect.poll(async () => (await getVideoState(pageB)).paused).toBe(false);

      await pageB.getByRole('button', { name: 'Pause' }).click();
      await expect.poll(async () => (await getVideoState(pageA)).paused).toBe(true);
      await expect.poll(async () => (await getVideoState(pageB)).paused).toBe(true);
      await expect(pageA.getByText(/Dev paused/)).toBeVisible();

      // Seeking moves both
      const seekBar = pageA.getByLabel('Seek');
      await seekBar.fill('6');
      await expect.poll(async () => (await getVideoState(pageA)).currentTime).toBeGreaterThan(5.5);
      await expect.poll(async () => (await getVideoState(pageB)).currentTime).toBeGreaterThan(5.5);

      // Rapid play/pause leaves both in the same state
      for (let i = 0; i < 6; i += 1) {
        const btn = pageA.getByRole('button', { name: /^(Play|Pause)$/ });
        await btn.click();
        await pageA.waitForTimeout(40);
      }
      await pageA.waitForTimeout(900);
      const stateA = await getVideoState(pageA);
      const stateB = await getVideoState(pageB);
      expect(stateA.paused).toBe(stateB.paused);
      expect(Math.abs(stateA.currentTime - stateB.currentTime)).toBeLessThan(0.8);

      // No large video payloads uploaded
      expect(largePayloads).toEqual([]);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('refuses a third person with Room is full', async ({ browser }) => {
    const { ctxA, ctxB, roomUrl } = await setupTwoReadyBrowsers(browser);
    const ctxC = await browser.newContext();
    const pageC = await ctxC.newPage();

    try {
      await joinRoom(pageC, roomUrl, 'Sam');
      await expect(pageC.getByRole('heading', { name: 'Room is full' })).toBeVisible();
    } finally {
      await ctxA.close();
      await ctxB.close();
      await ctxC.close();
    }
  });

  test('warns both users when files differ and allows Watch anyway', async ({ browser }) => {
    const { ctxA, ctxB, pageA, pageB } = await setupTwoReadyBrowsers(browser, MOVIE_A, MOVIE_B);

    try {
      await expect(pageA.getByText('Files do not match')).toBeVisible();
      await expect(pageB.getByText('Files do not match')).toBeVisible();
      await expect(pageA.getByText(/File size differs/)).toBeVisible();
      await expect(pageA.getByText(/Duration differs/)).toBeVisible();
      await expect(pageA.getByText(/SHA-256 hash/)).toBeVisible();

      await pageA.getByRole('button', { name: 'Watch anyway' }).click();
      await pageB.getByRole('button', { name: 'Watch anyway' }).click();
      await expect(pageA.getByRole('button', { name: 'Ready' })).toBeEnabled();
      await expect(pageB.getByRole('button', { name: 'Ready' })).toBeEnabled();
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('pauses the other person on disconnect and restores position on reconnect', async ({
    browser,
  }) => {
    const { ctxA, ctxB, pageA, pageB, roomUrl } = await setupTwoReadyBrowsers(browser);
    const roomId = roomUrl.split('/room/')[1] ?? '';

    try {
      await pageA.getByRole('button', { name: 'Ready' }).click();
      await pageB.getByRole('button', { name: 'Ready' }).click();

      // Seek to 5 s then play
      const seekBar = pageA.getByLabel('Seek');
      await seekBar.fill('5');
      await expect.poll(async () => (await getVideoState(pageB)).currentTime).toBeGreaterThan(4.5);

      await pageA.getByRole('button', { name: 'Play' }).click();
      await expect.poll(async () => (await getVideoState(pageA)).paused).toBe(false);
      await expect.poll(async () => (await getVideoState(pageB)).paused).toBe(false);

      // Save B's sessionStorage token before closing B
      const savedSession = await pageB.evaluate((id) => {
        return sessionStorage.getItem(`watchroom:session:${id}`);
      }, roomId);
      expect(savedSession).toBeTruthy();

      // Disconnect B -> A pauses
      await ctxB.close();
      await expect.poll(async () => (await getVideoState(pageA)).paused).toBe(true);
      await expect(pageA.getByText(/Dev disconnected/)).toBeVisible();
      const pausedPositionA = (await getVideoState(pageA)).currentTime;

      // Reconnect B with the saved seat token in a new context
      const ctxB2 = await browser.newContext();
      const pageB2 = await ctxB2.newPage();
      await pageB2.addInitScript(
        ({ id, raw }) => {
          sessionStorage.setItem(`watchroom:session:${id}`, raw);
        },
        { id: roomId, raw: savedSession as string },
      );

      await pageB2.goto(roomUrl);
      await expect(pageB2.getByText('Choose your movie file')).toBeVisible();
      await pickVideo(pageB2, MOVIE_A);

      // Reconnected client applies the room's paused position
      await expect.poll(async () => (await getVideoState(pageB2)).paused).toBe(true);
      await expect
        .poll(async () => Math.abs((await getVideoState(pageB2)).currentTime - pausedPositionA))
        .toBeLessThan(0.8);

      await ctxB2.close();
    } finally {
      await ctxA.close();
    }
  });

  test('supports plain-text chat, emoji reactions, reconnect history, and ignores playback shortcuts while typing', async ({
    browser,
  }) => {
    const { ctxA, ctxB, pageA, pageB, roomUrl } = await setupTwoReadyBrowsers(browser);
    const roomId = roomUrl.split('/room/')[1] ?? '';

    try {
      await pageA.getByRole('button', { name: 'Ready' }).click();
      await pageB.getByRole('button', { name: 'Ready' }).click();

      // Send a message containing HTML tags and shortcut keys (Space, f, arrow keys)
      const xssPayload = '<img src=x onerror="window.__xss=true"> fun film';
      const chatInputA = pageA.getByLabel('Chat message');
      await chatInputA.click();
      await chatInputA.type(xssPayload);
      await pageA.keyboard.press('ArrowLeft');
      await pageA.keyboard.press('ArrowRight');
      await pageA.keyboard.press('f');
      await pageA.keyboard.press('Enter');

      // Message arrives as plain text on B and does not execute HTML
      await expect(pageB.getByText(xssPayload)).toBeVisible();
      const xssExecuted = await pageB.evaluate(
        () => (window as unknown as { __xss?: boolean }).__xss === true,
      );
      expect(xssExecuted).toBe(false);

      // Typing Space/arrows/F inside chat must not trigger play, seek, or fullscreen
      expect((await getVideoState(pageA)).paused).toBe(true);
      expect((await getVideoState(pageB)).paused).toBe(true);
      expect((await getVideoState(pageA)).currentTime).toBeLessThan(0.5);
      const isFullscreen = await pageA.evaluate(() => Boolean(document.fullscreenElement));
      expect(isFullscreen).toBe(false);

      // Send an emoji reaction from A -> visible on both
      await pageA.getByRole('button', { name: 'React with 🍿' }).click();
      await expect(pageA.locator('[aria-live="polite"]').getByText('🍿')).toBeVisible();
      await expect(pageB.locator('[aria-live="polite"]').getByText('🍿')).toBeVisible();

      // Reconnecting restores recent in-memory chat messages
      const savedSession = await pageB.evaluate((id) => {
        return sessionStorage.getItem(`watchroom:session:${id}`);
      }, roomId);
      await ctxB.close();

      const ctxB2 = await browser.newContext();
      const pageB2 = await ctxB2.newPage();
      await pageB2.addInitScript(
        ({ id, raw }) => {
          sessionStorage.setItem(`watchroom:session:${id}`, raw);
        },
        { id: roomId, raw: savedSession as string },
      );
      await pageB2.goto(roomUrl);
      await expect(pageB2.getByText(xssPayload)).toBeVisible();
      await ctxB2.close();
    } finally {
      await ctxA.close();
    }
  });
});
