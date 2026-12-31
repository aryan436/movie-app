import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STREAM_AV = path.join(__dirname, 'fixtures/stream-av.webm');

async function measureViewerAudioRms(page: Page, durationMs: number = 600): Promise<number> {
  return page.locator('video').evaluate(async (el, ms) => {
    const video = el as HTMLVideoElement;
    const stream = video.srcObject as MediaStream | null;
    if (!stream || stream.getAudioTracks().length === 0) {
      return -1;
    }
    const audioStream = new MediaStream(stream.getAudioTracks());
    const ctx = new AudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const source = ctx.createMediaStreamSource(audioStream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);

    const data = new Float32Array(analyser.fftSize);
    let maxRms = 0;
    const start = performance.now();
    while (performance.now() - start < ms) {
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) {
        const sample = data[i] ?? 0;
        sum += sample * sample;
      }
      const rms = Math.sqrt(sum / data.length);
      if (rms > maxRms) {
        maxRms = rms;
      }
      await new Promise((r) => setTimeout(r, 40));
    }

    source.disconnect();
    await ctx.close();
    return maxRms;
  }, durationMs);
}

async function waitForViewerFramesAdvancing(page: Page, minDelta: number = 3): Promise<number> {
  return page.locator('video').evaluate(async (el, targetDelta) => {
    const video = el as HTMLVideoElement & {
      getVideoPlaybackQuality?: () => { totalVideoFrames: number };
    };
    const startFrames = video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
    const start = performance.now();
    while (performance.now() - start < 4000) {
      const currentFrames = video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
      if (currentFrames - startFrames >= targetDelta) {
        return currentFrames - startFrames;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return (video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0) - startFrames;
  }, minDelta);
}

test.describe('Stream my file mode (Stages 1 & 2)', () => {
  test('streams video/audio, keeps viewer audio unchanged on host mute, syncs controls, prevents freeze and false buffering pauses', async ({
    browser,
  }) => {
    const ctxHost = await browser.newContext();
    const ctxViewer = await browser.newContext();
    const hostPage = await ctxHost.newPage();
    const viewerPage = await ctxViewer.newPage();

    const largeUploads: number[] = [];
    for (const page of [hostPage, viewerPage]) {
      page.on('request', (req) => {
        const body = req.postDataBuffer();
        if (body && body.length > 10_000) {
          largeUploads.push(body.length);
        }
      });
    }

    try {
      // Host chooses "Stream my file" mode
      await hostPage.goto('/');
      await hostPage.getByLabel('Display name').fill('HostA');
      await hostPage.getByRole('radio', { name: /Stream my file/ }).click();
      await hostPage.getByRole('button', { name: 'Create room' }).click();
      await hostPage.waitForURL(/\/room\/[a-zA-Z0-9_-]+$/);
      const roomUrl = hostPage.url();

      await expect(hostPage.getByText('Stream my file · Host')).toBeVisible();

      // Viewer joins — must NOT see a file picker, file matching banner, or quality selector
      await viewerPage.goto(roomUrl);
      await viewerPage.getByLabel('Display name').fill('ViewerB');
      await viewerPage.getByRole('button', { name: 'Join room' }).click();
      await expect(viewerPage.getByText('Stream my file · Viewer')).toBeVisible();
      await expect(viewerPage.getByText('Choose your movie file')).toHaveCount(0);
      await expect(viewerPage.getByText('Files match')).toHaveCount(0);
      await expect(viewerPage.getByTestId('quality-select')).toHaveCount(0);

      // Host quality selector defaults to 6 Mbps, enables 10 Mbps, disables 15 Mbps (server limit = 10 Mbps)
      const qualitySelect = hostPage.getByTestId('quality-select');
      await expect(qualitySelect).toHaveValue('6000000');
      await expect(qualitySelect.locator('option[value="10000000"]')).toBeEnabled();
      await expect(qualitySelect.locator('option[value="15000000"]')).toBeDisabled();

      // Host picks A/V movie file and starts streaming
      await hostPage.locator('input[type="file"][accept*="video"]').setInputFiles(STREAM_AV);
      await expect(hostPage.locator('video')).toBeVisible();
      await hostPage.getByRole('button', { name: 'Start stream' }).click();

      await expect(viewerPage.getByText('Live (P2P)')).toBeVisible({ timeout: 12_000 });
      await expect(hostPage.getByText('Live (P2P)')).toBeVisible({ timeout: 12_000 });

      const tapBtn = viewerPage.getByRole('button', { name: 'Tap to join' });
      if (await tapBtn.isVisible().catch(() => false)) {
        await tapBtn.click();
      }

      // Viewer video decodes real frames (allow time for WebRTC bandwidth ramp-up from 320x180 -> 480x270 -> 640x360)
      await expect
        .poll(
          async () =>
            viewerPage.locator('video').evaluate((el) => {
              const v = el as HTMLVideoElement;
              return { w: v.videoWidth, h: v.videoHeight };
            }),
          { timeout: 20_000 },
        )
        .toEqual({ w: 640, h: 360 });

      // Stage 1: print actual resolution, frame rate & bitrate
      await hostPage.waitForTimeout(2_000);
      const hostStatsText = (await hostPage.getByTestId('stream-stats').textContent()) ?? 'n/a';
      const viewerStatsText = (await viewerPage.getByTestId('stream-stats').textContent()) ?? 'n/a';
      console.log('[STREAM STATS] host:', hostStatsText, '| viewer:', viewerStatsText);
      expect(hostStatsText).toMatch(/\d+×\d+ · \d+ fps · /);
      expect(viewerStatsText).toMatch(/\d+×\d+ · \d+ fps · /);

      // Live quality change via setParameters without reconnecting (no offer/answer)
      const renegotiated: string[] = [];
      hostPage.on('websocket', (ws) => {
        ws.on('framesent', (frame) => {
          if (typeof frame.payload === 'string' && frame.payload.includes('rtc:offer')) {
            renegotiated.push(frame.payload);
          }
        });
      });
      await qualitySelect.selectOption('10000000');
      await expect(hostPage.getByTestId('stream-stats')).toHaveAttribute(
        'data-applied-bitrate',
        '10000000',
      );
      await expect(hostPage.getByText('Live (P2P)')).toBeVisible();
      await expect(viewerPage.getByText('Live (P2P)')).toBeVisible();
      expect(renegotiated).toEqual([]);

      // Stage 1: audio independence (host mute & volume=0 never alter viewer audio)
      // Rewind to 1 s because waiting for 640×360 ramp-up + stats can reach the end of the 12 s fixture.
      await hostPage.getByLabel('Seek').fill('1');
      const hostPlayBtn = hostPage.getByRole('button', { name: 'Play' });
      if (await hostPlayBtn.isVisible().catch(() => false)) {
        await hostPlayBtn.click();
      }
      await expect
        .poll(async () =>
          hostPage.locator('video').evaluate((el) => {
            const v = el as HTMLVideoElement;
            return !v.paused && v.currentTime >= 0.8 && v.currentTime < 9;
          }),
        )
        .toBe(true);
      const rmsUnmuted = await measureViewerAudioRms(viewerPage, 600);
      console.log('[AUDIO RMS] unmuted:', rmsUnmuted.toFixed(4));
      expect(rmsUnmuted).toBeGreaterThan(0.01);

      await hostPage.getByRole('button', { name: 'Mute' }).click();
      await hostPage.waitForTimeout(250);
      const rmsHostMuted = await measureViewerAudioRms(viewerPage, 600);
      console.log('[AUDIO RMS] host muted:', rmsHostMuted.toFixed(4));
      expect(rmsHostMuted).toBeGreaterThan(rmsUnmuted * 0.5);

      await hostPage.getByRole('button', { name: 'Unmute' }).click();
      await hostPage.getByLabel('Volume').fill('0');
      await hostPage.waitForTimeout(250);
      const rmsHostVolZero = await measureViewerAudioRms(viewerPage, 600);
      console.log('[AUDIO RMS] host vol=0:', rmsHostVolZero.toFixed(4));
      expect(rmsHostVolZero).toBeGreaterThan(rmsUnmuted * 0.5);

      // Stage 2: viewer shows host duration (0:12)
      await expect(viewerPage.getByText(/\/ 0:12/)).toBeVisible();

      // Stage 2: viewer pauses -> host pauses and viewer shows Paused badge
      await viewerPage.getByRole('button', { name: 'Pause' }).click();
      await expect(viewerPage.getByText('Paused', { exact: true })).toBeVisible();
      await expect
        .poll(async () => hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused))
        .toBe(true);
      await expect(hostPage.getByText(/ViewerB paused/)).toBeVisible();

      // Stage 2: viewer seeks to 6 s while paused -> host moves and viewer displays host time
      await viewerPage.getByLabel('Seek').fill('6');
      await expect
        .poll(async () =>
          hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).currentTime),
        )
        .toBeGreaterThan(5.5);
      await expect(viewerPage.getByText(/0:06 \/ 0:12/)).toBeVisible();

      // Stage 2: short host buffer event during seek window must NOT leave room paused
      await hostPage.locator('video').evaluate((el) => {
        el.dispatchEvent(new Event('waiting'));
      });

      // Stage 2: host resumes -> viewer frames keep advancing (no freeze after pause + seek!)
      await hostPage.getByRole('button', { name: 'Play' }).click();
      await expect
        .poll(async () => hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused))
        .toBe(false);
      await expect(viewerPage.getByText('Paused', { exact: true })).toHaveCount(0);

      const framesAfterResume = await waitForViewerFramesAdvancing(viewerPage, 4);
      console.log('[STREAM RESUME] viewer frames advanced after pause+seek+resume:', framesAfterResume);
      expect(framesAfterResume).toBeGreaterThanOrEqual(4);

      // Stage 2: viewer remote video "waiting" event must NOT pause the room
      await viewerPage.locator('video').evaluate((el) => {
        el.dispatchEvent(new Event('waiting'));
      });
      await hostPage.waitForTimeout(500);
      expect(
        await hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused),
      ).toBe(false);
      await expect(viewerPage.getByText('Paused', { exact: true })).toHaveCount(0);

      // Confirm zero video data sent to app server
      expect(largeUploads).toEqual([]);
    } finally {
      await ctxHost.close();
      await ctxViewer.close();
    }
  });

  test('pauses host on viewer disconnect, renegotiates on reconnect, and resumes cleanly', async ({
    browser,
  }) => {
    const ctxHost = await browser.newContext();
    const ctxViewer = await browser.newContext();
    const hostPage = await ctxHost.newPage();
    const viewerPage = await ctxViewer.newPage();

    try {
      await hostPage.goto('/');
      await hostPage.getByLabel('Display name').fill('HostA');
      await hostPage.getByRole('radio', { name: /Stream my file/ }).click();
      await hostPage.getByRole('button', { name: 'Create room' }).click();
      await hostPage.waitForURL(/\/room\/[a-zA-Z0-9_-]+$/);
      const roomUrl = hostPage.url();
      const roomId = roomUrl.split('/room/')[1] ?? '';

      await viewerPage.goto(roomUrl);
      await viewerPage.getByLabel('Display name').fill('ViewerB');
      await viewerPage.getByRole('button', { name: 'Join room' }).click();
      await expect(viewerPage.getByText('Stream my file · Viewer')).toBeVisible();

      await hostPage.locator('input[type="file"][accept*="video"]').setInputFiles(STREAM_AV);
      await hostPage.getByTestId('quality-select').selectOption('10000000');
      await hostPage.getByRole('button', { name: 'Start stream' }).click();

      await expect(viewerPage.getByText('Live (P2P)')).toBeVisible({ timeout: 12_000 });
      const tapBtn = viewerPage.getByRole('button', { name: 'Tap to join' });
      if (await tapBtn.isVisible().catch(() => false)) {
        await tapBtn.click();
      }

      // Ensure initial playback has started so disconnect tests pausing an active stream
      await expect(viewerPage.getByText('Paused', { exact: true })).toHaveCount(0);
      await expect
        .poll(async () => hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused))
        .toBe(false);

      // Seek to 4 s so we can confirm position is retained after reconnect
      await hostPage.getByLabel('Seek').fill('4');
      await expect
        .poll(async () =>
          hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).currentTime),
        )
        .toBeGreaterThan(3.5);

      // Save viewer's seat token and close viewer -> host pauses
      const savedSession = await viewerPage.evaluate((id) => {
        return sessionStorage.getItem(`watchroom:session:${id}`);
      }, roomId);
      expect(savedSession).toBeTruthy();

      await ctxViewer.close();
      await expect
        .poll(async () => hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused))
        .toBe(true);
      await expect(hostPage.getByText(/ViewerB disconnected/)).toBeVisible();

      // Reconnect viewer in a fresh context -> host auto-renegotiates with no manual click
      const ctxViewer2 = await browser.newContext();
      const viewerPage2 = await ctxViewer2.newPage();
      await viewerPage2.addInitScript(
        ({ id, raw }) => {
          sessionStorage.setItem(`watchroom:session:${id}`, raw);
        },
        { id: roomId, raw: savedSession as string },
      );

      await viewerPage2.goto(roomUrl);
      await expect(viewerPage2.getByText('Live (P2P)')).toBeVisible({ timeout: 12_000 });
      await expect(hostPage.getByTestId('quality-select')).toHaveValue('10000000');
      await expect(hostPage.getByTestId('stream-stats')).toHaveAttribute(
        'data-applied-bitrate',
        '10000000',
      );

      const tapBtn2 = viewerPage2.getByRole('button', { name: 'Tap to join' });
      if (await tapBtn2.isVisible().catch(() => false)) {
        await tapBtn2.click();
      }

      // Must stay paused after reconnect and show saved position
      await expect(viewerPage2.getByText('Paused', { exact: true })).toBeVisible();
      expect(
        await hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused),
      ).toBe(true);
      await expect(viewerPage2.getByText(/0:0[4-9] \/ 0:12/)).toBeVisible();

      // Resuming plays live frames cleanly on the renegotiated connection
      await viewerPage2.getByRole('button', { name: 'Play' }).click();
      await expect
        .poll(async () => hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused))
        .toBe(false);
      await expect
        .poll(async () =>
          viewerPage2.locator('video').evaluate((el) => {
            const v = el as HTMLVideoElement;
            return v.videoWidth > 0 && v.videoHeight > 0;
          }),
        )
        .toBe(true);
      const reconnectDims = await viewerPage2.locator('video').evaluate((el) => {
        const v = el as HTMLVideoElement;
        return `${v.videoWidth}x${v.videoHeight}`;
      });
      const framesAfterReconnect = await waitForViewerFramesAdvancing(viewerPage2, 4);
      console.log(
        '[STREAM RECONNECT] resolution:',
        reconnectDims,
        '| viewer frames advanced after renegotiate:',
        framesAfterReconnect,
      );
      expect(framesAfterReconnect).toBeGreaterThanOrEqual(4);

      await ctxViewer2.close();
    } finally {
      await ctxHost.close();
    }
  });

  test('keeps pre-play seek position, pauses host on early disconnect, and never auto-plays from 0:00 on reconnect', async ({
    browser,
  }) => {
    const ctxHost = await browser.newContext();
    const ctxViewer = await browser.newContext();
    const hostPage = await ctxHost.newPage();
    const viewerPage = await ctxViewer.newPage();

    try {
      await hostPage.goto('/');
      await hostPage.getByLabel('Display name').fill('HostA');
      await hostPage.getByRole('radio', { name: /Stream my file/ }).click();
      await hostPage.getByRole('button', { name: 'Create room' }).click();
      await hostPage.waitForURL(/\/room\/[a-zA-Z0-9_-]+$/);
      const roomUrl = hostPage.url();
      const roomId = roomUrl.split('/room/')[1] ?? '';

      await viewerPage.goto(roomUrl);
      await viewerPage.getByLabel('Display name').fill('ViewerB');
      await viewerPage.getByRole('button', { name: 'Join room' }).click();
      await expect(viewerPage.getByText('Stream my file · Viewer')).toBeVisible();

      const savedSession = await viewerPage.evaluate((id) => {
        return sessionStorage.getItem(`watchroom:session:${id}`);
      }, roomId);
      expect(savedSession).toBeTruthy();

      // Host picks file, starts stream, and immediately seeks to 4 s BEFORE waiting for viewer ready/playing
      await hostPage.locator('input[type="file"][accept*="video"]').setInputFiles(STREAM_AV);
      await hostPage.getByRole('button', { name: 'Start stream' }).click();
      await hostPage.getByLabel('Seek').fill('4');
      await expect
        .poll(async () =>
          hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).currentTime),
        )
        .toBeGreaterThan(3.5);

      // Disconnect viewer immediately -> host MUST pause and NOT keep playing on its own
      await ctxViewer.close();
      await expect
        .poll(async () => hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused))
        .toBe(true);
      await hostPage.waitForTimeout(800);
      expect(
        await hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused),
      ).toBe(true);

      // Reconnect viewer with saved seat token -> MUST stay paused and show 0:04 / 0:12 (never reset to 0:00)
      const ctxViewer2 = await browser.newContext();
      const viewerPage2 = await ctxViewer2.newPage();
      await viewerPage2.addInitScript(
        ({ id, raw }) => {
          sessionStorage.setItem(`watchroom:session:${id}`, raw);
        },
        { id: roomId, raw: savedSession as string },
      );

      await viewerPage2.goto(roomUrl);
      await expect(viewerPage2.getByText('Live (P2P)')).toBeVisible({ timeout: 12_000 });
      await expect(viewerPage2.getByText('Paused', { exact: true })).toBeVisible();
      await expect(viewerPage2.getByText(/0:0[4-9] \/ 0:12/)).toBeVisible();
      expect(
        await hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused),
      ).toBe(true);

      // Manual play resumes from ~4 s cleanly
      await viewerPage2.getByRole('button', { name: 'Play' }).click();
      await expect
        .poll(async () => hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).paused))
        .toBe(false);
      expect(
        await hostPage.locator('video').evaluate((el) => (el as HTMLVideoElement).currentTime),
      ).toBeGreaterThan(3.5);

      await ctxViewer2.close();
    } finally {
      await ctxHost.close();
    }
  });
});
