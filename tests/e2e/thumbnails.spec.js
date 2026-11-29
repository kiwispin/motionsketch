import { expect, test } from '@playwright/test';

const dot = (x, color = '#000000') => ({ type: 'brush', brushType: 'brush', color, size: 40, opacity: 1, points: [{ x, y: 300, p: 0.5 }] });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate((strokes) => {
    const app = window.app;
    app.confirmNewAnimation();
    app.frames = strokes.map((stroke) => ({ strokes: [stroke], paperStrokes: [], hold: 1 }));
    app.frameIndex = 2;
    app.renderUI();
    app.renderCanvas();
    // Count which frames get a thumbnail drawn from here on.
    window.thumbnailDraws = [];
    const original = app.updateThumbnails.bind(app);
    app.updateThumbnails = (indices = null) => {
      window.thumbnailDraws.push(...(indices ?? app.frames.map((_, index) => index)));
      return original(indices);
    };
  }, [dot(100), dot(200), dot(300), dot(400), dot(500)]);
});

const draws = (page) => page.evaluate(() => window.thumbnailDraws.splice(0));
const thumbs = (page) => page.evaluate(() => window.app.frames.map((frame) => frame.thumb));

test('drawing, undo and redo redraw only the frame that changed', async ({ page }) => {
  const before = await thumbs(page);
  await page.evaluate(() => {
    window.app.setTool('brush');
    window.app.onDown({ x: 100, y: 100 }, 0.5);
    window.app.onMove({ x: 300, y: 120 }, 0.5);
    window.app.onUp();
  });
  expect(await draws(page)).toEqual([2]);
  const afterStroke = await thumbs(page);
  expect(afterStroke[2]).not.toBe(before[2]);
  expect(afterStroke.filter((thumb, index) => index !== 2)).toEqual(before.filter((thumb, index) => index !== 2));

  await page.evaluate(() => window.app.undo());
  expect(await draws(page)).toEqual([2]);
  expect(await thumbs(page)).toEqual(before);

  await page.evaluate(() => window.app.redo());
  expect(await draws(page)).toEqual([2]);
  expect(await thumbs(page)).toEqual(afterStroke);
});

test('timeline changes draw only new frames, and canvas settings redraw all', async ({ page }) => {
  await page.evaluate(() => window.app.duplicateFrame(2));
  expect(await draws(page)).toEqual([3]);
  await page.evaluate(() => window.app.addFrame());
  expect(await draws(page)).toEqual([4]);
  await page.evaluate(() => window.app.deleteFrame(0));
  expect(await draws(page)).toEqual([]);

  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await page.locator('#canvas-width').fill('800');
  await page.locator('#settings-apply').click();
  expect((await draws(page)).sort()).toEqual([0, 1, 2, 3, 4, 5]);
});

test('style changes to selected artwork refresh its thumbnail once they settle', async ({ page }) => {
  const before = await thumbs(page);
  await page.evaluate(() => {
    const app = window.app;
    app.setTool('select');
    app.selectedObject = { stroke: app.frames[2].strokes[0], layer: 'ink', index: 0 };
    app.calcBounds(app.selectedObject.stroke);
    app.setColor('#ff0000');
    for (let size = 10; size <= 60; size += 10) app.setSize(String(size));
  });
  await expect.poll(() => page.evaluate(() => window.thumbnailDraws.length)).toBeGreaterThan(0);
  expect(await draws(page)).toEqual([2]);
  const after = await thumbs(page);
  expect(after[2]).not.toBe(before[2]);
  expect(after.filter((thumb, index) => index !== 2)).toEqual(before.filter((thumb, index) => index !== 2));
});

test('A and N add a blank frame after the current one; Ctrl+A still selects all', async ({ page }) => {
  await page.locator('#rendering-canvas').focus();
  await page.keyboard.press('a');
  await page.keyboard.press('n');
  const frames = await page.evaluate(() => ({
    count: window.app.frames.length,
    current: window.app.frameIndex,
    blank: window.app.frames.slice(3, 5).map((frame) => frame.strokes.length)
  }));
  // Five frames to start, current frame 3 (index 2): two blank frames follow it.
  expect(frames).toEqual({ count: 7, current: 4, blank: [0, 0] });

  await page.evaluate(() => window.app.selectFrame(0));
  await page.keyboard.press('ControlOrMeta+a');
  expect(await page.evaluate(() => ({ count: window.app.frames.length, selected: Boolean(window.app.selectedObject) }))).toEqual({ count: 7, selected: true });
  await expect(page.locator('#timeline-add')).toHaveAttribute('title', 'Add frame (A)');
});

// A wide project used to get square thumbnails with the picture across the top
// and blank space below, so it looked as though it was floating.
for (const [name, width, height] of [['wide', 1280, 720], ['tall', 720, 1280], ['square', 600, 600]]) {
  test(`a ${name} project's thumbnails take its shape and fill to the edges`, async ({ page }) => {
    await page.evaluate(([w, h]) => {
      const app = window.app;
      app.resizeCanvas(w, h);
      app.frames.forEach((frame) => { frame.frameBgColor = '#5ac8fa'; });
      app.updateThumbnails();
    }, [width, height]);
    const thumb = await page.locator('.frame-card img').first().evaluate(async (img) => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      // The far corner shows the sky colour, not a blank gap.
      return { w: img.naturalWidth, h: img.naturalHeight, corner: Array.from(ctx.getImageData(canvas.width - 2, canvas.height - 2, 1, 1).data) };
    });
    expect(thumb.w / thumb.h).toBeCloseTo(width / height, 1);
    expect(thumb.corner).toEqual([90, 200, 250, 255]);
  });
}
