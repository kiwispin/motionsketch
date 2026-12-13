import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate(() => window.app.confirmNewAnimation());
});

test('saves a compact .skm package (>85% smaller than v7 JSON) and restores all artwork, smudge, fill, motion, background and image losslessly', async ({ page }) => {
  const { rawV7Size, beforePixels } = await page.evaluate(async () => {
    const app = window.app;
    app.setProjectName('CompactMaster');

    // Add a background image (stored as raw binary inside .skm)
    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = 200;
    bgCanvas.height = 120;
    const bgCtx = bgCanvas.getContext('2d');
    bgCtx.fillStyle = '#e8f4ff';
    bgCtx.fillRect(0, 0, 200, 120);
    bgCtx.fillStyle = '#4a90e2';
    bgCtx.fillRect(40, 20, 120, 80);
    const bgUrl = bgCanvas.toDataURL('image/png');
    app.backgroundImage = await app.decodeBackgroundImage({ name: 'Sky.png', dataUrl: bgUrl });

    // Rich Behind layer repeated across 8 frames
    const bgStroke = {
      type: 'brush',
      brushType: 'brush',
      color: '#2c3e50',
      size: 16,
      opacity: 1,
      fillColor: null,
      sx: 1,
      sy: 1,
      angle: 0,
      symmetric: false,
      points: Array.from({ length: 40 }, (_, i) => ({
        x: 40.123456789 + i * 12.3456789,
        y: 480.987654321 + Math.sin(i / 4) * 18.1234567,
        p: 0.5
      }))
    };

    // Nested group for Motion track
    const ballCircle = {
      type: 'circle',
      brushType: 'brush',
      color: '#e74c3c',
      fillColor: '#ff9500',
      size: 6,
      opacity: 1,
      sx: 1,
      sy: 1,
      angle: 0,
      symmetric: false,
      points: Array.from({ length: 33 }, (_, i) => {
        const a = (i / 32) * Math.PI * 2;
        return { x: 100 + Math.cos(a) * 35.12345, y: 120 + Math.sin(a) * 35.12345, p: 0.5 };
      })
    };
    const innerGroup = { type: 'group', items: [ballCircle], angle: 0.15 };
    const outerGroup = { type: 'group', items: [innerGroup], angle: 0 };

    // Smudge stroke + Fill with hole + Text + Rotated rect
    const smudgeStroke = {
      type: 'brush',
      brushType: 'smudge',
      color: '#ff3b30',
      size: 30,
      opacity: 1,
      sx: 1,
      sy: 1,
      angle: 0,
      symmetric: false,
      softness: 50,
      carry: 60,
      points: [
        { x: 200.123, y: 200.456, p: 0.5, c: '#ff3b30' },
        { x: 240.789, y: 210.321, p: 0.62, c: '#ff9922' },
        { x: 280.654, y: 220.111, p: 0.5, c: '#ffcc00' }
      ]
    };
    const fillWithHole = {
      type: 'fill',
      brushType: 'brush',
      color: '#2ecc71',
      fillColor: '#2ecc71',
      size: 0,
      opacity: 1,
      sx: 1,
      sy: 1,
      angle: 0,
      symmetric: false,
      points: [
        { x: 350, y: 300, p: 0.5, m: 1 },
        { x: 500, y: 300, p: 0.5 },
        { x: 500, y: 420, p: 0.5 },
        { x: 350, y: 420, p: 0.5 },
        { x: 400, y: 330, p: 0.5, m: 1 },
        { x: 450, y: 330, p: 0.5 },
        { x: 450, y: 380, p: 0.5 },
        { x: 400, y: 380, p: 0.5 }
      ]
    };
    const textObj = {
      type: 'text',
      text: 'Zoom!',
      x: 360.4321,
      y: 120.8765,
      size: 32,
      bold: true,
      color: '#5856d6',
      opacity: 1,
      sx: 1,
      sy: 1,
      angle: 0.25,
      width: 92,
      height: 32
    };

    app.frames = Array.from({ length: 8 }, (_, idx) => ({
      strokes: idx === 0 ? [outerGroup, smudgeStroke, fillWithHole, textObj] : [],
      paperStrokes: [app.cloneData(bgStroke)],
      hold: idx === 7 ? 2 : 1
    }));
    app.frameIndex = 0;
    app.selectedObject = {
      isGroup: true,
      isPersistentGroup: true,
      persistentGroupStroke: outerGroup,
      items: [{ stroke: innerGroup, layer: 'ink', index: 0 }],
      bounds: app.getStrokeBounds(outerGroup),
      angle: 0
    };
    app.setTool('truck');
    app.startMotion();
    const track = app.motionTracks[0];
    app.setMotionTrackKeyframe(track, 7, { dx: 300, dy: 80 }, false);
    app.applyMotionTrack(track);
    app.renderUI();
    app.renderCanvas();

    const rawV7 = JSON.stringify({
      version: 7,
      backgroundImage: app.backgroundImage,
      name: app.projectName,
      frames: app.frames.map((f) => ({
        strokes: f.strokes,
        paperStrokes: f.paperStrokes,
        hold: f.hold
      })),
      motionTracks: app.motionTracks,
      fps: app.fps,
      width: app.canvasWidth,
      height: app.canvasHeight,
      palette: app.palette
    });

    const sampleFrame = (index) => {
      const c = document.createElement('canvas');
      c.width = app.canvasWidth;
      c.height = app.canvasHeight;
      app.renderFrameToContext(c.getContext('2d'), app.frames[index]);
      const ctx = c.getContext('2d');
      return {
        bg: [...ctx.getImageData(100, 300, 1, 1).data],
        skyImg: [...ctx.getImageData(300, 200, 1, 1).data],
        behind: [...ctx.getImageData(120, 480, 1, 1).data],
        fillInside: [...ctx.getImageData(375, 350, 1, 1).data],
        fillHole: [...ctx.getImageData(425, 355, 1, 1).data],
        smudgeStart: [...ctx.getImageData(200, 200, 1, 1).data],
        smudgeEnd: [...ctx.getImageData(280, 220, 1, 1).data],
        motionBall: [...ctx.getImageData(index === 0 ? 100 : 400, index === 0 ? 120 : 200, 1, 1).data]
      };
    };

    return {
      rawV7Size: rawV7.length,
      beforePixels: { f0: sampleFrame(0), f7: sampleFrame(7) }
    };
  });

  await page.getByRole('button', { name: 'File', exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /Save project file/ }).click()
  ]);
  expect(download.suggestedFilename()).toBe('CompactMaster.skm');
  const skmBytes = await readFile(await download.path());

  // At least 85% smaller than raw v7 JSON
  expect(skmBytes.length).toBeLessThan(rawV7Size * 0.15);

  const zip = await JSZip.loadAsync(skmBytes);
  const projectJson = JSON.parse(await zip.file('project.json').async('text'));
  expect(projectJson.version).toBe(8);
  expect(projectJson.paperPool).toHaveLength(1);
  expect(projectJson.compactMotion).toBe(true);
  expect(zip.file('media/background.png')).not.toBeNull();

  // Reset and reopen .skm
  await page.evaluate(() => window.app.confirmNewAnimation());
  await page.locator('#file-input').setInputFiles({
    name: 'CompactMaster.skm',
    mimeType: 'application/octet-stream',
    buffer: skmBytes
  });
  await expect(page.locator('#save-indicator')).toContainText('Project opened');

  const after = await page.evaluate(() => {
    const app = window.app;
    const sampleFrame = (index) => {
      const c = document.createElement('canvas');
      c.width = app.canvasWidth;
      c.height = app.canvasHeight;
      app.renderFrameToContext(c.getContext('2d'), app.frames[index]);
      const ctx = c.getContext('2d');
      return {
        bg: [...ctx.getImageData(100, 300, 1, 1).data],
        skyImg: [...ctx.getImageData(300, 200, 1, 1).data],
        behind: [...ctx.getImageData(120, 480, 1, 1).data],
        fillInside: [...ctx.getImageData(375, 350, 1, 1).data],
        fillHole: [...ctx.getImageData(425, 355, 1, 1).data],
        smudgeStart: [...ctx.getImageData(200, 200, 1, 1).data],
        smudgeEnd: [...ctx.getImageData(280, 220, 1, 1).data],
        motionBall: [...ctx.getImageData(index === 0 ? 100 : 400, index === 0 ? 120 : 200, 1, 1).data]
      };
    };
    return {
      frames: app.frames.length,
      holdLast: app.frames[7].hold,
      tracks: app.motionTracks.length,
      paperIndependent: app.frames[0].paperStrokes !== app.frames[1].paperStrokes,
      f0: sampleFrame(0),
      f7: sampleFrame(7)
    };
  });

  expect(after.frames).toBe(8);
  expect(after.holdLast).toBe(2);
  expect(after.tracks).toBe(1);
  expect(after.paperIndependent).toBe(true);
  const expectFrameMatch = (actual, expected) => {
    for (const key of Object.keys(expected)) {
      if (key === 'smudgeStart' || key === 'smudgeEnd') {
        expect(actual[key]).toHaveLength(4);
        for (let ch = 0; ch < 4; ch++) {
          expect(Math.abs(actual[key][ch] - expected[key][ch])).toBeLessThanOrEqual(2);
        }
      } else {
        expect(actual[key]).toEqual(expected[key]);
      }
    }
  };
  expectFrameMatch(after.f0, beforePixels.f0);
  expectFrameMatch(after.f7, beforePixels.f7);
});

test('culls 100%-erased ghost strokes and empty groups while preserving partial erasures, off-canvas strokes, and undo', async ({ page }) => {
  const result = await page.evaluate(() => {
    const app = window.app;
    const fullyErasedStroke = {
      type: 'brush', brushType: 'brush', color: '#e74c3c', size: 12, opacity: 1,
      points: [{ x: 200, y: 200, p: 0.5 }, { x: 220, y: 200, p: 0.5 }]
    };
    const groupedErased = {
      type: 'group',
      angle: 0,
      items: [{ type: 'brush', brushType: 'brush', color: '#007aff', size: 12, opacity: 1, points: [{ x: 200, y: 220, p: 0.5 }, { x: 220, y: 220, p: 0.5 }] }]
    };
    const partiallyErased = {
      type: 'brush', brushType: 'brush', color: '#00aa00', size: 14, opacity: 1,
      points: [{ x: 100, y: 350, p: 0.5 }, { x: 400, y: 350, p: 0.5 }]
    };
    const offCanvasStroke = {
      type: 'brush', brushType: 'brush', color: '#8e44ad', size: 12, opacity: 1,
      points: [{ x: -40, y: 210, p: 0.5 }, { x: 220, y: 210, p: 0.5 }]
    };
    app.frames[0].strokes = [fullyErasedStroke, groupedErased, partiallyErased, offCanvasStroke];
    app.renderCanvas();

    app.setTool('eraser');
    app.setSize(120);
    app.onDown({ x: 180, y: 210 }, 0.5, false);
    app.onMove({ x: 240, y: 210 }, 0.5);
    app.onUp();
    const afterFullErase = app.frames[0].strokes.map((s) => s.color || s.type);

    // Partial erase on remaining green stroke keeps it
    app.setSize(30);
    app.onDown({ x: 250, y: 340 }, 0.5, false);
    app.onMove({ x: 250, y: 360 }, 0.5);
    app.onUp();
    const afterPartialErase = app.frames[0].strokes.map((s) => s.color || s.type);

    // Undo restores the partial erase, next undo restores the culled ghost strokes
    app.undo();
    app.undo();
    const afterUndo = app.frames[0].strokes.length;

    return { afterFullErase, afterPartialErase, afterUndo };
  });

  expect(result.afterFullErase).toEqual(['#00aa00', '#8e44ad']);
  expect(result.afterPartialErase).toEqual(['#00aa00', '#8e44ad']);
  expect(result.afterUndo).toBe(4);
});

test('simplifies redundant points on straight freehand brush strokes while keeping curves smooth', async ({ page }) => {
  const result = await page.evaluate(() => {
    const app = window.app;
    app.setTool('brush');
    app.setBrushType('brush');

    // Straight stroke with 50 evenly spaced points
    app.onDown({ x: 50, y: 300 }, 0.5, false);
    for (let i = 1; i <= 50; i++) app.onMove({ x: 50 + i * 10, y: 300 }, 0.5);
    app.onUp();
    const straightCount = app.frames[0].strokes[0].points.length;

    // Curved stroke keeps intermediate curve detail
    app.onDown({ x: 100, y: 150 }, 0.5, false);
    for (let i = 1; i <= 40; i++) {
      const t = (i / 40) * Math.PI;
      app.onMove({ x: 100 + i * 10, y: 150 + Math.sin(t) * 120 }, 0.5);
    }
    app.onUp();
    const curveCount = app.frames[0].strokes[1].points.length;

    return { straightCount, curveCount };
  });

  expect(result.straightCount).toBe(2);
  expect(result.curveCount).toBeGreaterThan(8);
});

test('optimizes oversized background images (>2048px) while preserving transparency', async ({ page }) => {
  const makeLargePng = async (transparent) => {
    const dataUrl = await page.evaluate((withAlpha) => {
      const canvas = document.createElement('canvas');
      canvas.width = 2400;
      canvas.height = 1200;
      const ctx = canvas.getContext('2d');
      if (!withAlpha) {
        ctx.fillStyle = '#336699';
        ctx.fillRect(0, 0, 2400, 1200);
      }
      ctx.fillStyle = withAlpha ? 'rgba(255, 80, 0, 0.5)' : '#ffcc00';
      ctx.fillRect(200, 200, 2000, 800);
      return canvas.toDataURL('image/png');
    }, transparent);
    return {
      name: transparent ? 'AlphaLarge.png' : 'OpaqueLarge.png',
      mimeType: 'image/png',
      buffer: Buffer.from(dataUrl.split(',')[1], 'base64')
    };
  };

  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await page.locator('#background-image-input').setInputFiles(await makeLargePng(false));
  await expect(page.locator('#background-image-name')).toHaveText('OpaqueLarge.png');
  const opaqueDraft = await page.evaluate(() => ({
    w: window.app.backgroundImageDraft.width,
    h: window.app.backgroundImageDraft.height
  }));
  expect(opaqueDraft).toEqual({ w: 2048, h: 1024 });

  await page.locator('#background-image-input').setInputFiles(await makeLargePng(true));
  await expect(page.locator('#background-image-name')).toHaveText('AlphaLarge.png');
  const alphaCheck = await page.evaluate(async () => {
    const draft = window.app.backgroundImageDraft;
    const img = new Image();
    img.src = draft.dataUrl;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return {
      w: draft.width,
      h: draft.height,
      cornerAlpha: ctx.getImageData(10, 10, 1, 1).data[3],
      centerAlpha: ctx.getImageData(1024, 512, 1, 1).data[3]
    };
  });
  expect(alphaCheck.w).toBe(2048);
  expect(alphaCheck.h).toBe(1024);
  expect(alphaCheck.cornerAlpha).toBe(0);
  expect(alphaCheck.centerAlpha).toBeGreaterThan(80);
  expect(alphaCheck.centerAlpha).toBeLessThan(180);
});

test('stores compact version-8 project in IndexedDB and restores cleanly after reload', async ({ page }) => {
  await page.evaluate(() => {
    const app = window.app;
    app.setProjectName('DBCheck');
    app.frames = [
      { strokes: [{ type: 'brush', brushType: 'brush', color: '#000000', size: 10, opacity: 1, points: [{ x: 50, y: 50, p: 0.5 }, { x: 150, y: 150, p: 0.5 }] }], paperStrokes: [{ type: 'brush', brushType: 'brush', color: '#007aff', size: 8, opacity: 1, points: [{ x: 20, y: 20, p: 0.5 }, { x: 80, y: 20, p: 0.5 }] }], hold: 1 },
      { strokes: [], paperStrokes: [{ type: 'brush', brushType: 'brush', color: '#007aff', size: 8, opacity: 1, points: [{ x: 20, y: 20, p: 0.5 }, { x: 80, y: 20, p: 0.5 }] }], hold: 1 }
    ];
    app.saveStorage();
  });

  await expect(page.locator('#save-status-text')).toHaveText('Saved in this browser');
  const stored = await page.evaluate(async () => JSON.parse(await window.app.db.get('currentProject')));
  expect(stored.version).toBe(8);
  expect(stored.paperPool).toHaveLength(1);
  expect(stored.frames[0].paperRef).toBe(0);
  expect(stored.frames[1].paperRef).toBe(0);

  await page.reload();
  await page.waitForFunction(() => window.app && window.app.frames?.length === 2);
  const restored = await page.evaluate(() => ({
    name: window.app.projectName,
    inkCount: window.app.frames[0].strokes.length,
    paperCount: window.app.frames[1].paperStrokes.length,
    paperIndependent: window.app.frames[0].paperStrokes !== window.app.frames[1].paperStrokes
  }));
  expect(restored).toEqual({ name: 'DBCheck', inkCount: 1, paperCount: 1, paperIndependent: true });
});
