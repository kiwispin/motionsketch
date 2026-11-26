import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate(() => { window.app.confirmNewAnimation(); window.app.setTool('brush'); });
});

const drag = async (page) => {
  const box = await page.locator('#rendering-canvas').boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.55, { steps: 8 });
  await page.mouse.up();
};

// A tap of Space starts playback; on a one-frame animation nothing moves, so
// students didn't notice, and every stroke was ignored until they reloaded.
test('drawing while the animation plays stops it and draws', async ({ page }) => {
  await page.locator('#rendering-canvas').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#play-btn')).toHaveAttribute('aria-pressed', 'true');

  await drag(page);
  await expect(page.locator('#play-btn')).toHaveAttribute('aria-pressed', 'false');
  const stroke = await page.evaluate(() => window.app.frames[0].strokes[0]);
  expect(stroke?.type).toBe('brush');
  expect(stroke.points.length).toBeGreaterThan(1);
});

test('with several frames, the stroke lands on the frame showing when it stopped', async ({ page }) => {
  await page.evaluate(() => {
    const app = window.app;
    app.addFrame(); app.addFrame();
    app.selectFrame(0);
    app.togglePlay();
  });
  await page.waitForTimeout(150);
  await drag(page);
  const result = await page.evaluate(() => ({ playing: window.app.isPlaying, frame: window.app.frameIndex, counts: window.app.frames.map((f) => f.strokes.length) }));
  expect(result.playing).toBe(false);
  expect(result.counts[result.frame]).toBe(1);
  expect(result.counts.reduce((a, b) => a + b, 0)).toBe(1);
});
