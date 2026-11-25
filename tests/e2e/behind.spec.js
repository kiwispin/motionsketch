import { expect, test } from '@playwright/test';

// A frame with a background (a hill line across the canvas and a sun) and a
// red ball in front.
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate(() => {
    const app = window.app;
    app.confirmNewAnimation();
    const stroke = (points, color, size) => ({ type: 'brush', brushType: 'brush', color, size, opacity: 1, sx: 1, sy: 1, angle: 0, points: points.map(([x, y]) => ({ x, y, p: 0.5 })) });
    app.frames[0].paperStrokes.push(stroke([[0, 450], [600, 450]], '#4cd964', 12), stroke([[500, 100]], '#ffcc00', 80));
    app.frames[0].strokes.push(stroke([[300, 250]], '#ff3b30', 60));
    app.setTool('brush');
    app.renderCanvas();
  });
});

const background = (page, frame = 0) => page.evaluate((i) => JSON.stringify(window.app.frames[i].paperStrokes), frame);
const at = async (page, x, y) => {
  const box = await page.locator('#rendering-canvas').boundingBox();
  return [box.x + x * box.width / 600, box.y + y * box.height / 600];
};
const drag = async (page, from, to) => {
  await page.mouse.move(...await at(page, ...from));
  await page.mouse.down();
  await page.mouse.move(...await at(page, ...to), { steps: 8 });
  await page.mouse.up();
};

test('Behind lights up while it is on, and stays on when another tool is picked', async ({ page }) => {
  const behind = page.locator('#tool-behind');
  await expect(behind).toHaveAttribute('aria-label', 'Behind: draw the background');
  await expect(behind).toHaveAttribute('aria-pressed', 'false');
  await behind.click();
  await expect(behind).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.app.activeLayer)).toBe('paper');
  await expect(page.locator('#inspector-title')).toHaveAttribute('title', /Behind is on/);

  await page.locator('#tool-eraser').click();
  await expect(behind).toHaveAttribute('aria-pressed', 'true');
  const lit = await behind.evaluate((el) => getComputedStyle(el).backgroundColor);
  await behind.click();
  await expect(behind).toHaveAttribute('aria-pressed', 'false');
  expect(await behind.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(lit);
});

test('with Behind off, erasing, selecting, deleting and filling leave the background alone', async ({ page }) => {
  const before = await background(page);

  await page.locator('#tool-eraser').click();
  await drag(page, [50, 450], [550, 450]);
  expect(await background(page)).toBe(before);

  await page.locator('#tool-select').click();
  await drag(page, [500, 100], [400, 200]);
  expect(await background(page)).toBe(before);

  await page.locator('#rendering-canvas').focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  expect(await background(page)).toBe(before);
  expect(await page.evaluate(() => window.app.frames[0].strokes.length)).toBe(0);

  await page.evaluate(() => { window.app.setTool('bucket'); window.app.fillAt({ x: 100, y: 550 }); });
  expect(await background(page)).toBe(before);
  expect(await page.evaluate(() => window.app.frames[0].strokes.map((s) => s.type))).toEqual(['fill']);
});

test('Add starts a new frame with its own copy of the background and colour', async ({ page }) => {
  await page.evaluate(() => { window.app.frames[0].frameBgColor = '#dff1ff'; });
  await page.locator('#timeline-add').click();
  const frames = await page.evaluate(() => window.app.frames.map((f) => ({ front: f.strokes.length, colour: f.frameBgColor || null })));
  expect(frames).toEqual([{ front: 1, colour: '#dff1ff' }, { front: 0, colour: '#dff1ff' }]);
  expect(await background(page, 1)).toBe(await background(page, 0));

  // Changing the new frame's background leaves the first frame's alone.
  const first = await background(page, 0);
  await page.evaluate(() => window.app.frames[1].paperStrokes[0].points[0].x = 99);
  expect(await background(page, 0)).toBe(first);

  // One undo removes the added frame.
  await page.evaluate(() => window.app.undo());
  expect(await page.evaluate(() => window.app.frames.length)).toBe(1);
});

test('Fill with Behind on fills behind a drawing in front, leaving no hole', async ({ page }) => {
  await page.locator('#tool-behind').click();
  await page.evaluate(() => { window.app.setColor('#5ac8fa'); window.app.setTool('bucket'); window.app.fillAt({ x: 100, y: 100 }); });
  // Draw only the background and look under the ball.
  const underBall = await page.evaluate(() => {
    const app = window.app;
    const canvas = document.createElement('canvas');
    canvas.width = app.canvasWidth; canvas.height = app.canvasHeight;
    const ctx = canvas.getContext('2d');
    app.frames[0].paperStrokes.forEach((s) => app.drawObject(ctx, s, false, 'paper'));
    return Array.from(ctx.getImageData(300, 250, 1, 1).data.slice(0, 3));
  });
  expect(underBall).toEqual([90, 200, 250]);
});

test('an older project keeps its background colour', async ({ page }) => {
  await page.evaluate(() => window.app.importProjectData({
    version: 7, width: 600, height: 600,
    frames: [{ strokes: [], paperStrokes: [], frameBgColor: '#ffcc00', hold: 1 }]
  }));
  const pixel = await page.evaluate(() => {
    const app = window.app;
    const canvas = document.createElement('canvas');
    canvas.width = app.canvasWidth; canvas.height = app.canvasHeight;
    app.renderFrameToContext(canvas.getContext('2d'), app.frames[0]);
    return Array.from(canvas.getContext('2d').getImageData(10, 10, 1, 1).data.slice(0, 3));
  });
  expect(pixel).toEqual([255, 204, 0]);
});

test('Motion asks for Behind to be turned off', async ({ page }) => {
  await page.locator('#tool-behind').click();
  await page.evaluate(() => { window.app.setTool('truck'); window.app.startMotion(); });
  await expect(page.locator('#save-indicator')).toContainText('Turn off Behind first');
});
