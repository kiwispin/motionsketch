import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import JSZip from 'jszip';

async function setupMotionScene(page, { frameCount = 9, keys = [[4, 200, 0], [8, 400, 200]] } = {}) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate(({ frameCount: count, keys: keySpecs }) => {
    const app = window.app;
    app.confirmNewAnimation();
    const ball = { type: 'brush', brushType: 'brush', color: '#e74c3c', size: 40, opacity: 1, points: [{ x: 100, y: 200, p: 0.5 }] };
    app.frames = Array.from({ length: count }, (_, index) => ({ strokes: index === 0 ? [ball] : [], paperStrokes: [], hold: 1 }));
    app.frameIndex = 0;
    app.renderUI();
    app.setTool('truck');
    app.selectedObject = { stroke: ball, layer: 'ink', index: 0 };
    app.calcBounds(ball);
    app.startMotion();
    const track = app.motionTracks[0];
    keySpecs.forEach(([frame, dx, dy]) => app.setMotionTrackKeyframe(track, frame, { dx, dy }, false));
    app.applyMotionTrack(track);
    app.history = [];
    app.redoStack = [];
    app.selectFrame(0);
    app.renderCanvas();
  }, { frameCount, keys });
}

test('all four easing curves shape straight and curved Motion segments and update panel controls', async ({ page }) => {
  // With only 1 key, Speed buttons are disabled and the hint is hidden.
  await setupMotionScene(page, { frameCount: 5, keys: [] });
  await expect(page.locator('#motion-ease-label')).toHaveText('Speed');
  await expect(page.locator('#motion-ease-hint')).toBeHidden();
  for (const id of ['even', 'in', 'out', 'inout']) {
    await expect(page.locator(`#motion-ease-${id}`)).toBeDisabled();
  }

  // With 3 keys (frames 1, 5, 9), check segment 1 -> 5 on frame 2.
  await setupMotionScene(page);
  await page.evaluate(() => window.app.selectFrame(1));
  await expect(page.locator('#motion-ease-label')).toHaveText('Speed · Frame 1 → 5');
  await expect(page.locator('#motion-ease-even')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#motion-ease-hint')).toHaveText('The same speed all the way.');

  const offsets1to4 = () => page.evaluate(() => [1, 2, 3, 4].map((f) => window.app.getMotionOffset(window.app.motionTracks[0], f)));

  let offsets = await offsets1to4();
  expect(offsets[1].dx).toBeCloseTo(100, 4);

  // Speed up: t^2 -> distances grow each frame (12.5, 50, 112.5, 200).
  await page.locator('#motion-ease-in').click();
  await expect(page.locator('#motion-ease-in')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#motion-ease-hint')).toHaveText('Starts slowly, then speeds up.');
  offsets = await offsets1to4();
  expect(offsets[0].dx).toBeCloseTo(12.5, 4);
  expect(offsets[1].dx).toBeCloseTo(50, 4);
  expect(offsets[2].dx).toBeCloseTo(112.5, 4);
  expect(offsets[1].dx - offsets[0].dx).toBeGreaterThan(offsets[0].dx);
  expect(offsets[2].dx - offsets[1].dx).toBeGreaterThan(offsets[1].dx - offsets[0].dx);

  // Slow down: 1 - (1 - t)^2 -> midpoint reaches 75% (dx = 150).
  await page.locator('#motion-ease-out').click();
  await expect(page.locator('#motion-ease-out')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#motion-ease-hint')).toHaveText('Starts fast, then slows to a stop.');
  offsets = await offsets1to4();
  expect(offsets[0].dx).toBeCloseTo(87.5, 4);
  expect(offsets[1].dx).toBeCloseTo(150, 4);
  expect(offsets[2].dx).toBeCloseTo(187.5, 4);

  // Both: slow start (25), symmetric middle (100), slow end (175).
  await page.locator('#motion-ease-inout').click();
  await expect(page.locator('#motion-ease-inout')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#motion-ease-hint')).toHaveText('Starts slowly, speeds up, then slows to a stop.');
  offsets = await offsets1to4();
  expect(offsets[0].dx).toBeCloseTo(25, 4);
  expect(offsets[1].dx).toBeCloseTo(100, 4);
  expect(offsets[2].dx).toBeCloseTo(175, 4);

  // Curved path still honours the segment easing.
  await page.locator('#motion-path-curved').click();
  await page.locator('#motion-ease-in').click();
  const curvedIn = await page.evaluate(() => window.app.getMotionOffset(window.app.motionTracks[0], 2));
  await page.locator('#motion-ease-even').click();
  const curvedEven = await page.evaluate(() => window.app.getMotionOffset(window.app.motionTracks[0], 2));
  expect(curvedIn.dx).toBeLessThan(curvedEven.dx);
});

test('easing is per-segment, supports undo/retime, and round-trips through .skm v8 and IndexedDB', async ({ page }) => {
  await setupMotionScene(page);
  await page.evaluate(() => window.app.selectFrame(1));
  await page.locator('#motion-ease-out').click();

  // Selecting the last key edits the final segment (Frame 5 -> 9), independently of 1 -> 5.
  await page.locator('.motion-key-chip', { hasText: 'Frame 9' }).click();
  await expect(page.locator('#motion-ease-label')).toHaveText('Speed · Frame 5 → 9');
  await expect(page.locator('#motion-ease-even')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#motion-ease-in').click();

  // Clicking the already-active ease adds no extra Undo step.
  const historyBeforeNoop = await page.evaluate(() => window.app.history.length);
  await page.locator('#motion-ease-in').click();
  expect(await page.evaluate(() => window.app.history.length)).toBe(historyBeforeNoop);

  // One Undo restores Frame 5 -> 9 without changing Frame 1 -> 5; Redo restores it.
  await page.evaluate(() => window.app.undo());
  await expect(page.locator('#motion-ease-even')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => window.app.motionTracks[0].keyframes[0].ease)).toBe('out');
  await page.evaluate(() => window.app.redo());
  await expect(page.locator('#motion-ease-in')).toHaveAttribute('aria-checked', 'true');

  // Retiming keyframe 5 -> 6 keeps both segment eases intact.
  await page.evaluate(() => window.app.retimeMotionKeyframe(window.app.motionTracks[0], 4, 5));
  await expect(page.locator('#motion-ease-label')).toHaveText('Speed · Frame 6 → 9');
  expect(await page.evaluate(() => window.app.motionTracks[0].keyframes.map((k) => k.ease))).toEqual(['out', 'in', 'even']);

  // Serialized compact JSON omits 'even' but keeps non-even eases.
  const serializedKeys = await page.evaluate(() => window.app.serializeProjectData().motionTracks[0].keyframes);
  expect(serializedKeys.map((k) => k.ease)).toEqual(['out', 'in', undefined]);

  // Save .skm and wait for IndexedDB autosave.
  await expect(page.locator('#save-status-text')).toHaveText('Saved in this browser');
  await page.getByRole('button', { name: 'File', exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /Save project file/ }).click()
  ]);
  const skmBytes = await fs.readFile(await download.path());
  const zip = await JSZip.loadAsync(skmBytes);
  const zippedProject = JSON.parse(await zip.file('project.json').async('string'));
  expect(zippedProject.motionTracks[0].keyframes.map((k) => k.ease)).toEqual(['out', 'in', undefined]);

  // Browser reload restores from IndexedDB with easing intact.
  await page.reload();
  await page.waitForFunction(() => window.app && window.app.frames);
  expect(await page.evaluate(() => window.app.motionTracks[0].keyframes.map((k) => k.ease))).toEqual(['out', 'in', 'even']);

  // Confirm new animation, then reopen the .skm file and confirm easing restores identically.
  await page.evaluate(() => window.app.confirmNewAnimation());
  await page.locator('#file-input').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/octet-stream',
    buffer: skmBytes
  });
  await expect.poll(() => page.evaluate(() => window.app.motionTracks[0]?.keyframes.map((k) => k.ease))).toEqual(['out', 'in', 'even']);
});

test('Bouncing ball sample loads with gravity easing', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /Getting started/ }).click();
  await page.locator('#welcome-sample').click();

  expect(await page.evaluate(() => window.app.motionTracks[0].keyframes.map((k) => [k.frame, k.ease]))).toEqual([
    [0, 'in'],
    [3, 'out'],
    [6, 'in'],
    [9, 'out'],
    [11, 'even']
  ]);
  await expect(page.locator('#motion-ease-label')).toHaveText('Speed · Frame 4 → 7');
  await expect(page.locator('#motion-ease-out')).toHaveAttribute('aria-checked', 'true');
});
