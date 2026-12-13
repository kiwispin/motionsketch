import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate(() => window.app.confirmNewAnimation());
});

async function pixel(page, pngBytes, x, y) {
  const dataUrl = `data:image/png;base64,${Buffer.from(pngBytes).toString('base64')}`;
  return page.evaluate(async ({ dataUrl, x, y }) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return [...ctx.getImageData(x, y, 1, 1).data];
  }, { dataUrl, x, y });
}

function expectPixelClose(actual, expected, tolerance = 2) {
  expect(actual).toHaveLength(4);
  expect(actual[3]).toBe(expected[3]);
  for (let channel = 0; channel < 3; channel++) {
    expect(Math.abs(actual[channel] - expected[channel])).toBeLessThanOrEqual(tolerance);
  }
}

test('Transparent PNG frames ZIP preserves Behind + In front artwork and erased holes with a clear background', async ({ page }) => {
  await page.evaluate(() => {
    const app = window.app;
    app.setProjectName('ResolveTest');
    app.frames = [
      {
        paperStrokes: [
          { type: 'brush', brushType: 'brush', color: '#0000ff', size: 40, opacity: 1, points: [{ x: 120, y: 120, p: 0.5 }, { x: 220, y: 120, p: 0.5 }] }
        ],
        strokes: [
          {
            type: 'brush',
            brushType: 'brush',
            color: '#ff0000',
            size: 40,
            opacity: 1,
            points: [{ x: 150, y: 260, p: 0.5 }, { x: 450, y: 260, p: 0.5 }],
            holes: [{ r: 22, path: [{ x: 300, y: 230 }, { x: 300, y: 290 }] }]
          }
        ],
        frameBgColor: '#fff2cc',
        hold: 1
      },
      {
        paperStrokes: [],
        strokes: [
          { type: 'brush', brushType: 'brush', color: '#00aa00', size: 40, opacity: 1, points: [{ x: 150, y: 400, p: 0.5 }, { x: 450, y: 400, p: 0.5 }] }
        ],
        frameBgColor: '#fff2cc',
        hold: 1
      }
    ];
    app.frameIndex = 0;
    app.renderUI();
    app.renderCanvas();
  });

  await page.getByRole('button', { name: /Export/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Transparent PNG frames ZIP', exact: true }).click()
  ]);

  expect(download.suggestedFilename()).toBe('ResolveTest-transparent-png-sequence.zip');
  const zip = await JSZip.loadAsync(await readFile(await download.path()));
  expect(Object.keys(zip.files).sort()).toEqual([
    'ResolveTest-frame-001.png',
    'ResolveTest-frame-002.png'
  ]);

  const frame1 = await zip.file('ResolveTest-frame-001.png').async('nodebuffer');
  expect(await pixel(page, frame1, 30, 30)).toEqual([0, 0, 0, 0]);
  expect(await pixel(page, frame1, 170, 120)).toEqual([0, 0, 255, 255]);
  expect(await pixel(page, frame1, 200, 260)).toEqual([255, 0, 0, 255]);
  expect((await pixel(page, frame1, 300, 260))[3]).toBe(0);

  const frame2 = await zip.file('ResolveTest-frame-002.png').async('nodebuffer');
  expect(await pixel(page, frame2, 30, 30)).toEqual([0, 0, 0, 0]);
  expect(await pixel(page, frame2, 300, 400)).toEqual([0, 170, 0, 255]);
  expect(await pixel(page, frame2, 170, 120)).toEqual([0, 0, 0, 0]);
});

test('frame holds expand into sequentially numbered PNGs in both transparent and opaque PNG sequences', async ({ page }) => {
  await page.evaluate(() => {
    const app = window.app;
    app.setProjectName('HeldClip');
    app.frames = [
      {
        paperStrokes: [],
        strokes: [{ type: 'brush', brushType: 'brush', color: '#ff0000', size: 50, opacity: 1, points: [{ x: 250, y: 300, p: 0.5 }, { x: 350, y: 300, p: 0.5 }] }],
        frameBgColor: '#ffffff',
        hold: 3
      },
      {
        paperStrokes: [],
        strokes: [{ type: 'brush', brushType: 'brush', color: '#00ff00', size: 50, opacity: 1, points: [{ x: 250, y: 300, p: 0.5 }, { x: 350, y: 300, p: 0.5 }] }],
        frameBgColor: '#ffffff',
        hold: 1
      },
      {
        paperStrokes: [],
        strokes: [{ type: 'brush', brushType: 'brush', color: '#0000ff', size: 50, opacity: 1, points: [{ x: 250, y: 300, p: 0.5 }, { x: 350, y: 300, p: 0.5 }] }],
        frameBgColor: '#ffffff',
        hold: 2
      }
    ];
    app.frameIndex = 0;
    app.renderUI();
    app.renderCanvas();
  });

  const [transparentDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.app.exportPNGSequence(true))
  ]);
  expect(transparentDownload.suggestedFilename()).toBe('HeldClip-transparent-png-sequence.zip');
  await expect(page.locator('#save-indicator')).toContainText('6 transparent PNG frames exported');

  const transparentZip = await JSZip.loadAsync(await readFile(await transparentDownload.path()));
  const expectedNames = [
    'HeldClip-frame-001.png',
    'HeldClip-frame-002.png',
    'HeldClip-frame-003.png',
    'HeldClip-frame-004.png',
    'HeldClip-frame-005.png',
    'HeldClip-frame-006.png'
  ];
  expect(Object.keys(transparentZip.files).sort()).toEqual(expectedNames);

  const tBytes = await Promise.all(expectedNames.map((name) => transparentZip.file(name).async('nodebuffer')));
  expect(tBytes[1].equals(tBytes[0])).toBe(true);
  expect(tBytes[2].equals(tBytes[0])).toBe(true);
  expect(tBytes[5].equals(tBytes[4])).toBe(true);

  const expectedColors = [
    [255, 0, 0, 255],
    [255, 0, 0, 255],
    [255, 0, 0, 255],
    [0, 255, 0, 255],
    [0, 0, 255, 255],
    [0, 0, 255, 255]
  ];
  for (let i = 0; i < tBytes.length; i++) {
    expect(await pixel(page, tBytes[i], 30, 30)).toEqual([0, 0, 0, 0]);
    expectPixelClose(await pixel(page, tBytes[i], 300, 300), expectedColors[i]);
  }

  const [opaqueDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.app.exportPNGSequence())
  ]);
  expect(opaqueDownload.suggestedFilename()).toBe('HeldClip-png-sequence.zip');
  await expect(page.locator('#save-indicator')).toContainText('6 PNG frames exported');

  const opaqueZip = await JSZip.loadAsync(await readFile(await opaqueDownload.path()));
  expect(Object.keys(opaqueZip.files).sort()).toEqual(expectedNames);
  const oBytes = await Promise.all(expectedNames.map((name) => opaqueZip.file(name).async('nodebuffer')));
  expect(oBytes[1].equals(oBytes[0])).toBe(true);
  expect(oBytes[2].equals(oBytes[0])).toBe(true);
  expect(oBytes[5].equals(oBytes[4])).toBe(true);
  for (let i = 0; i < oBytes.length; i++) {
    expect(await pixel(page, oBytes[i], 30, 30)).toEqual([255, 255, 255, 255]);
    expectPixelClose(await pixel(page, oBytes[i], 300, 300), expectedColors[i]);
  }
});
