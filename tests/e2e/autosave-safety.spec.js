import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';

async function openEditor(page) {
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  const welcome = page.locator('#welcome-modal');
  if (await welcome.isVisible()) {
    await page.evaluate(() => window.app.confirmNewAnimation());
  }
}

async function seedStorageHelper(page) {
  await page.evaluate(() => {
    window.__testStore = (op, key, value) => new Promise((resolve, reject) => {
      const open = indexedDB.open('SketchMotionDB', 1);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains('projects')) {
          open.result.createObjectStore('projects');
        }
      };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('projects', op === 'get' ? 'readonly' : 'readwrite');
        const store = tx.objectStore('projects');
        const req = op === 'get' ? store.get(key) : store.put(value, key);
        let result;
        req.onsuccess = () => { result = req.result; };
        tx.oncomplete = () => { db.close(); resolve(result); };
        tx.onerror = () => reject(tx.error);
      };
    });
  });
}

test('only the newest tab autosaves, so dismissing the warning in an older tab still prevents overwriting newer work', async ({ context }) => {
  const older = await context.newPage();
  await openEditor(older);
  await older.evaluate(() => {
    window.app.setProjectName('Shared animation');
    window.app.frames[0].strokes.push({
      type: 'brush', brushType: 'brush', color: '#000000', size: 10, opacity: 1, points: [{ x: 111, y: 111, p: 0.5 }]
    });
    window.app.saveStorage();
  });
  await expect(older.locator('#save-status-text')).toHaveText('Saved in this browser');

  const newer = await context.newPage();
  await openEditor(newer);
  await expect(newer.locator('#project-name')).toHaveValue('Shared animation');
  await expect(older.locator('#notice-modal')).toBeVisible();
  await expect(older.locator('#notice-modal-title')).toHaveText('SketchMotion is open in another tab');
  await expect(older.locator('#save-status-text')).toHaveText('Autosave paused');

  // Newer tab makes and saves an edit.
  await newer.evaluate(() => {
    window.app.frames[0].strokes[0].points[0].x = 333;
    window.app.saveStorage();
  });
  await expect(newer.locator('#save-status-text')).toHaveText('Saved in this browser');

  // Dismiss the warning on older tab and make an edit: it must stay paused and NOT overwrite x = 333.
  await older.locator('#notice-modal-cancel').click();
  await expect(older.locator('#notice-modal')).toBeHidden();
  await older.evaluate(() => {
    window.app.frames[0].strokes[0].points[0].x = 999;
    window.app.saveStorage();
  });
  await older.waitForTimeout(1300);
  await expect(older.locator('#save-status-text')).toHaveText('Autosave paused');
  const storedX = await newer.evaluate(async () => {
    const raw = await window.app.db.get('currentProject');
    const expanded = window.app.expandCompactProjectData(JSON.parse(raw));
    return expanded.frames[0].strokes[0].points[0].x;
  });
  expect(storedX).toBe(333);
});

test('clicking Use this tab reloads newer saved work and pauses the other tab', async ({ context }) => {
  const older = await context.newPage();
  await openEditor(older);
  await older.evaluate(() => {
    window.app.setProjectName('Handoff animation');
    window.app.frames[0].strokes.push({
      type: 'brush', brushType: 'brush', color: '#000000', size: 10, opacity: 1, points: [{ x: 111, y: 111, p: 0.5 }]
    });
    window.app.saveStorage();
  });
  await expect(older.locator('#save-status-text')).toHaveText('Saved in this browser');

  const newer = await context.newPage();
  await openEditor(newer);
  await expect(older.locator('#notice-modal')).toBeVisible();
  await expect(older.locator('#save-status-text')).toHaveText('Autosave paused');

  await newer.evaluate(() => {
    window.app.frames[0].strokes[0].points[0].x = 555;
    window.app.saveStorage();
  });
  await expect(newer.locator('#save-status-text')).toHaveText('Saved in this browser');

  await Promise.all([
    older.waitForEvent('load'),
    older.locator('#notice-modal-confirm').click()
  ]);
  await older.waitForFunction(() => window.app && window.app.frames?.length > 0);
  expect(await older.evaluate(() => window.app.frames[0].strokes[0].points[0].x)).toBe(555);
  await expect(newer.locator('#notice-modal')).toBeVisible();
  await expect(newer.locator('#notice-modal-title')).toHaveText('SketchMotion is open in another tab');
  await expect(newer.locator('#save-status-text')).toHaveText('Autosave paused');
});

for (const { label, payload } of [
  { label: 'corrupt JSON', payload: '{not valid json' },
  { label: 'unsupported future version', payload: JSON.stringify({ version: 99, name: 'Future', frames: [{ strokes: [] }] }) }
]) {
  test(`preserves an unreadable draft (${label}) in unreadableBackup and offers a backup download`, async ({ page }) => {
    await openEditor(page);
    await seedStorageHelper(page);
    await page.evaluate((raw) => window.__testStore('put', 'currentProject', raw), payload);

    await page.reload();
    await page.waitForFunction(() => window.app && window.app.frames?.length > 0);

    await expect(page.locator('#notice-modal')).toBeVisible();
    await expect(page.locator('#notice-modal-title')).toHaveText('Your last animation couldn’t be reopened');
    await expect.poll(() => page.evaluate(() => window.app.db.getUnreadableBackup())).toBe(payload);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#notice-modal-confirm').click()
    ]);
    expect(download.suggestedFilename()).toBe('sketchmotion-unreadable-backup.json');
    const downloadedContent = await fs.readFile(await download.path(), 'utf8');
    expect(downloadedContent).toBe(payload);

    // Subsequent edits save a fresh currentProject without overwriting unreadableBackup.
    await page.evaluate(() => {
      window.app.frames[0].strokes.push({
        type: 'brush', brushType: 'brush', color: '#000000', size: 8, opacity: 1, points: [{ x: 50, y: 50, p: 0.5 }]
      });
      window.app.saveStorage();
    });
    await expect(page.locator('#save-status-text')).toHaveText('Saved in this browser');
    expect(await page.evaluate(() => window.app.db.getUnreadableBackup())).toBe(payload);
  });
}

test('pauses autosave instead of overwriting currentProject when backing up an unreadable draft fails', async ({ page }) => {
  await openEditor(page);
  await seedStorageHelper(page);
  const badDraft = '{broken draft must survive';
  await page.evaluate((raw) => window.__testStore('put', 'currentProject', raw), badDraft);

  await page.addInitScript(() => {
    const origPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === 'unreadableBackup') {
        throw new DOMException('Simulated backup write failure', 'QuotaExceededError');
      }
      return origPut.apply(this, arguments);
    };
  });

  await page.reload();
  await page.waitForFunction(() => window.app && window.app.frames?.length > 0);

  await expect(page.locator('#notice-modal')).toBeVisible();
  await expect(page.locator('#notice-modal-desc')).toContainText('autosave is paused to protect it');
  await expect(page.locator('#save-status-text')).toHaveText('Autosave paused');

  await page.locator('#notice-modal-cancel').click();
  await page.evaluate(() => {
    window.app.frames[0].strokes.push({
      type: 'brush', brushType: 'brush', color: '#000000', size: 8, opacity: 1, points: [{ x: 40, y: 40, p: 0.5 }]
    });
    window.app.saveStorage();
  });
  await page.waitForTimeout(1300);
  await expect(page.locator('#save-status-text')).toHaveText('Autosave paused');
  expect(await page.evaluate(() => window.app.db.get('currentProject'))).toBe(badDraft);
});
