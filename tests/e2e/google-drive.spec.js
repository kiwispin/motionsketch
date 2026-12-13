import { expect, test } from '@playwright/test';
import JSZip from 'jszip';

const TEST_CLIENT_ID = 'test-client.apps.googleusercontent.com';

function parseMultipart(buf, contentType) {
  const match = /boundary=([^\s;]+)/i.exec(contentType || '');
  if (!match || !buf) return null;
  const delim = Buffer.from(`--${match[1]}`);
  const headerEnd = Buffer.from('\r\n\r\n');
  const first = buf.indexOf(delim);
  if (first < 0) return null;
  const second = buf.indexOf(delim, first + delim.length);
  if (second < 0) return null;
  const third = buf.indexOf(delim, second + delim.length);
  if (third < 0) return null;
  const sliceBody = (part) => {
    const idx = part.indexOf(headerEnd);
    const body = idx >= 0 ? part.subarray(idx + 4) : part;
    return body.length >= 2 && body[body.length - 2] === 13 && body[body.length - 1] === 10
      ? body.subarray(0, body.length - 2)
      : body;
  };
  return {
    metadata: JSON.parse(sliceBody(buf.subarray(first + delim.length, second)).toString('utf8')),
    content: sliceBody(buf.subarray(second + delim.length, third))
  };
}

async function setupDriveMock(page, options = {}) {
  const state = {
    folders: [],
    files: new Map(),
    nextId: 1,
    requests: [],
    tokenRequests: 0,
    ...options
  };

  await page.addInitScript((tokenConfig) => {
    window.__driveMockTokenMode = tokenConfig.mode || 'ok';
    window.__driveTokenCalls = 0;
    window.google = {
      accounts: {
        oauth2: {
          initTokenClient({ callback, error_callback }) {
            return {
              requestAccessToken() {
                window.__driveTokenCalls += 1;
                const mode = window.__driveMockTokenMode;
                if (mode === 'denied') {
                  callback({ error: 'access_denied' });
                } else if (mode === 'popup-blocked') {
                  error_callback?.({ type: 'popup_failed_to_open' });
                } else if (mode === 'closed') {
                  error_callback?.({ type: 'popup_closed' });
                } else {
                  callback({
                    access_token: `mock-token-${window.__driveTokenCalls}`,
                    expires_in: 3600
                  });
                }
              }
            };
          }
        }
      }
    };
  }, { mode: options.tokenMode || 'ok' });

  await page.route('https://www.googleapis.com/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    state.requests.push({ method, pathname: url.pathname, search: url.search });

    if (typeof state.onRequest === 'function') {
      const custom = await state.onRequest({ route, req, url, method, state });
      if (custom) return;
    }

    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Location'
    };

    // Resumable session PUT upload
    if (method === 'PUT' && url.pathname.startsWith('/upload/drive/v3/files/session/')) {
      const sessionId = url.pathname.split('/').pop();
      const session = state.resumableSessions?.[sessionId];
      if (!session) {
        return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Session not found' } }) });
      }
      const content = req.postDataBuffer() || Buffer.alloc(0);
      const id = session.fileId || `drive-file-${state.nextId++}`;
      const existing = state.files.get(id);
      state.files.set(id, {
        id,
        name: session.metadata.name || existing?.name || 'Untitled.skm',
        parents: session.metadata.parents || existing?.parents || [],
        appProperties: session.metadata.appProperties || existing?.appProperties || {},
        content,
        modifiedTime: new Date().toISOString()
      });
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify({ id })
      });
    }

    // Folder search or file list
    if (method === 'GET' && url.pathname === '/drive/v3/files') {
      const q = url.searchParams.get('q') || '';
      if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
        return route.fulfill({
          status: 200,
          headers: cors,
          contentType: 'application/json',
          body: JSON.stringify({ files: state.folders })
        });
      }
      const files = [...state.files.values()].map((file) => ({
        id: file.id,
        name: file.name,
        modifiedTime: file.modifiedTime,
        appProperties: file.appProperties
      }));
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify({ files })
      });
    }

    // Folder create
    if (method === 'POST' && url.pathname === '/drive/v3/files') {
      const body = JSON.parse(req.postData() || '{}');
      const id = `folder-${state.folders.length + 1}`;
      state.folders.push({ id, name: body.name });
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify({ id })
      });
    }

    // Download file content
    if (method === 'GET' && url.pathname.startsWith('/drive/v3/files/')) {
      const fileId = decodeURIComponent(url.pathname.split('/').pop());
      const file = state.files.get(fileId);
      if (!file) {
        return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Not found' } }) });
      }
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: 'application/json',
        body: file.content
      });
    }

    // Upload (POST create or PATCH update, multipart or resumable)
    if ((method === 'POST' || method === 'PATCH') && url.pathname.startsWith('/upload/drive/v3/files')) {
      const uploadType = url.searchParams.get('uploadType');
      const targetId = method === 'PATCH' ? decodeURIComponent(url.pathname.split('/').pop()) : null;
      if (method === 'PATCH' && !state.files.has(targetId)) {
        return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: { message: 'File not found' } }) });
      }
      if (uploadType === 'resumable') {
        const metadata = JSON.parse(req.postData() || '{}');
        state.resumableSessions = state.resumableSessions || {};
        const sessionId = `s-${Object.keys(state.resumableSessions).length + 1}`;
        state.resumableSessions[sessionId] = { fileId: targetId, metadata };
        return route.fulfill({
          status: 200,
          headers: {
            ...cors,
            Location: `https://www.googleapis.com/upload/drive/v3/files/session/${sessionId}`
          },
          body: ''
        });
      }
      const parsed = parseMultipart(req.postDataBuffer(), req.headers()['content-type']);
      const id = targetId || `drive-file-${state.nextId++}`;
      const existing = state.files.get(id);
      state.files.set(id, {
        id,
        name: parsed.metadata.name || existing?.name || 'Untitled.skm',
        parents: parsed.metadata.parents || existing?.parents || [],
        appProperties: parsed.metadata.appProperties || existing?.appProperties || {},
        content: parsed.content,
        modifiedTime: new Date().toISOString()
      });
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify({ id })
      });
    }

    return route.fulfill({ status: 400, headers: cors, body: 'Unexpected mock request' });
  });

  return state;
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
});

test('Drive controls stay hidden and make zero Google requests when unconfigured', async ({ page }) => {
  const externalGoogleRequests = [];
  page.on('request', (req) => {
    if (/accounts\.google\.com|googleapis\.com/i.test(req.url())) externalGoogleRequests.push(req.url());
  });

  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate(() => {
    window.app.setDriveClientId('');
    window.app.confirmNewAnimation();
  });

  await page.getByRole('button', { name: 'File', exact: true }).click();
  await expect(page.locator('#file-drive-save')).toBeHidden();
  await expect(page.locator('#file-drive-open')).toBeHidden();
  await expect(page.locator('#file-drive-linked')).toBeHidden();
  expect(externalGoogleRequests).toEqual([]);
});

test('saves to My Drive › SketchMotion, links the file across reload, updates via PATCH, Save a copy, and handles missing 404', async ({ page }) => {
  const state = await setupDriveMock(page);
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate((clientId) => {
    const app = window.app;
    app.setDriveClientId(clientId);
    app.confirmNewAnimation();
    app.saveState();
    app.frames[0].strokes.push({ type: 'brush', brushType: 'brush', color: '#e74c3c', size: 32, opacity: 1, points: [{ x: 100, y: 100, p: 0.5 }, { x: 200, y: 200, p: 0.5 }] });
    app.setProjectName('Rocket');
    app.renderCanvas();
  }, TEST_CLIENT_ID);

  await page.getByRole('button', { name: 'File', exact: true }).click();
  await expect(page.locator('#file-drive-save')).toBeVisible();
  await expect(page.locator('#file-drive-linked')).toBeHidden();
  await page.getByRole('menuitem', { name: /Save to Google Drive/ }).click();

  await expect(page.locator('#save-indicator')).toContainText('Saved Rocket.skm to Google Drive');
  expect(state.folders).toEqual([{ id: 'folder-1', name: 'SketchMotion' }]);
  expect(state.files.size).toBe(1);

  const saved = state.files.get('drive-file-1');
  expect(saved.name).toBe('Rocket.skm');
  expect(saved.parents).toEqual(['folder-1']);
  expect(saved.appProperties).toEqual({ sketchmotionProject: 'true' });
  const savedZip = await JSZip.loadAsync(saved.content);
  expect(JSON.parse(await savedZip.file('project.json').async('text')).version).toBe(8);
  expect(await page.evaluate(() => window.app.hasUnsavedWork())).toBe(false);

  // View in Drive + Save a copy appear in the File menu once linked
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await expect(page.locator('#file-drive-linked')).toBeVisible();
  await expect(page.locator('#file-drive-view')).toHaveAttribute('href', 'https://drive.google.com/file/d/drive-file-1/view');
  await page.keyboard.press('Escape');

  // Linked Drive file persists in browser storage across reload
  await expect(page.locator('#save-status-text')).toHaveText('Saved in this browser');
  await page.reload();
  await page.waitForFunction(() => window.app && window.app.frames?.[0]?.strokes.length === 1);
  await page.evaluate((clientId) => window.app.setDriveClientId(clientId), TEST_CLIENT_ID);
  expect(await page.evaluate(() => window.app.driveFile?.fileId)).toBe('drive-file-1');

  // Renaming and saving again updates the same file via PATCH
  await page.evaluate(() => window.app.setProjectName('Rocket v2'));
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /Save to Google Drive/ }).click();
  await expect(page.locator('#save-indicator')).toContainText('Saved Rocket v2.skm to Google Drive');
  expect(state.files.size).toBe(1);
  expect(state.files.get('drive-file-1').name).toBe('Rocket v2.skm');
  expect(state.requests.some((r) => r.method === 'PATCH' && r.pathname === '/upload/drive/v3/files/drive-file-1')).toBe(true);

  // Save a copy creates a separate Drive file
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.locator('#file-drive-copy').click();
  await expect(page.locator('#save-indicator')).toContainText('Saved a copy of Rocket v2.skm to Google Drive');
  expect(state.files.size).toBe(2);
  expect(await page.evaluate(() => window.app.driveFile?.fileId)).toBe('drive-file-2');

  // If the linked Drive file is deleted externally (404), saving creates a new file instead of failing
  state.files.delete('drive-file-2');
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /Save to Google Drive/ }).click();
  await expect(page.locator('#save-indicator')).toContainText('Drive file was missing — saved Rocket v2.skm as a new file');
  expect(state.files.has('drive-file-3')).toBe(true);
});

test('uses resumable upload for large projects exceeding the multipart limit', async ({ page }) => {
  const state = await setupDriveMock(page);
  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate((clientId) => {
    const app = window.app;
    app.setDriveClientId(clientId);
    app.confirmNewAnimation();
    app.driveMultipartLimitBytes = 200;
    app.setProjectName('LargeAnim');
    app.frames[0].strokes.push({ type: 'brush', brushType: 'brush', color: '#007aff', size: 20, opacity: 1, points: [{ x: 10, y: 10, p: 0.5 }, { x: 200, y: 200, p: 0.5 }] });
  }, TEST_CLIENT_ID);

  await page.evaluate(() => window.app.saveProjectToDrive());
  await expect(page.locator('#save-indicator')).toContainText('Saved LargeAnim.skm to Google Drive');
  expect(state.requests.some((r) => r.method === 'POST' && r.search.includes('uploadType=resumable'))).toBe(true);
  expect(state.requests.some((r) => r.method === 'PUT' && r.pathname.startsWith('/upload/drive/v3/files/session/'))).toBe(true);
  const largeZip = await JSZip.loadAsync(state.files.get('drive-file-1').content);
  expect(JSON.parse(await largeZip.file('project.json').async('text')).name).toBe('LargeAnim');
});

test('Open from Google Drive lists SketchMotion files, warns on unsaved edits, opens and links .skm, keeps legacy .json unlinked, and New clears link', async ({ page }) => {
  const makeProject = (name) => ({
    version: 7,
    name,
    fps: 10,
    width: 800,
    height: 600,
    frames: [
      {
        strokes: [{ type: 'brush', brushType: 'brush', color: '#34c759', size: 25, opacity: 1, points: [{ x: 50, y: 50, p: 0.5 }, { x: 150, y: 150, p: 0.5 }] }],
        paperStrokes: [],
        hold: 1
      }
    ],
    motionTracks: []
  });

  const skmZip = new JSZip();
  skmZip.file('project.json', JSON.stringify(makeProject('Cloud Star')));
  const skmBuffer = await skmZip.generateAsync({ type: 'nodebuffer' });

  const state = await setupDriveMock(page);
  state.files.set('cloud-1', {
    id: 'cloud-1',
    name: 'Cloud Star.skm',
    modifiedTime: new Date(Date.now() - 120_000).toISOString(),
    appProperties: { sketchmotionProject: 'true' },
    content: skmBuffer
  });
  state.files.set('legacy-1', {
    id: 'legacy-1',
    name: 'Old Star.json',
    modifiedTime: new Date(Date.now() - 240_000).toISOString(),
    appProperties: { sketchmotionProject: 'true' },
    content: Buffer.from(JSON.stringify(makeProject('Old Star')))
  });
  state.files.set('other-skf', {
    id: 'other-skf',
    name: 'Model.skf',
    modifiedTime: new Date().toISOString(),
    appProperties: {},
    content: Buffer.alloc(0)
  });
  state.files.set('other-app-json', {
    id: 'other-app-json',
    name: 'Legacy.json',
    modifiedTime: new Date().toISOString(),
    appProperties: { sketchforgeProject: 'true' },
    content: Buffer.from('{}')
  });

  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate((clientId) => {
    const app = window.app;
    app.setDriveClientId(clientId);
    app.confirmNewAnimation();
    app.saveState();
    app.frames[0].strokes.push({ type: 'brush', brushType: 'brush', color: '#000000', size: 10, opacity: 1, points: [{ x: 20, y: 20, p: 0.5 }] });
    app.setProjectName('Local Draft');
  }, TEST_CLIENT_ID);

  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /Open from Google Drive/ }).click();

  const dialog = page.getByRole('dialog', { name: 'Open from Google Drive' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('#drive-open-unsaved')).toBeVisible();
  await expect(page.locator('#drive-open-unsaved-title')).toHaveText('“Local Draft” isn’t saved yet.');

  // Only SketchMotion .skm and legacy .json projects appear
  await expect(dialog.locator('.drive-file-row .drive-file-name')).toHaveText(['Cloud Star.skm', 'Old Star.json']);

  // Opening legacy .json works without linking or overwriting it on the next Drive save
  await dialog.locator('.drive-file-row').nth(1).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#save-indicator')).toContainText('Opened Old Star.json from Google Drive');
  expect(await page.evaluate(() => ({ name: window.app.projectName, driveFile: window.app.driveFile }))).toEqual({
    name: 'Old Star',
    driveFile: null
  });
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /Save to Google Drive/ }).click();
  await expect(page.locator('#save-indicator')).toContainText('Saved Old Star.skm to Google Drive');
  expect(state.files.has('legacy-1')).toBe(true);

  // Opening .skm links cloud-1 so the next save updates it via PATCH
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /Open from Google Drive/ }).click();
  await dialog.locator('.drive-file-row', { hasText: 'Cloud Star.skm' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#save-indicator')).toContainText('Opened Cloud Star.skm from Google Drive');

  expect(await page.evaluate(() => ({
    name: window.app.projectName,
    width: window.app.canvasWidth,
    fps: window.app.fps,
    driveId: window.app.driveFile?.fileId,
    unsaved: window.app.hasUnsavedWork()
  }))).toEqual({
    name: 'Cloud Star',
    width: 800,
    fps: 10,
    driveId: 'cloud-1',
    unsaved: false
  });

  // Next save updates cloud-1 via PATCH
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /Save to Google Drive/ }).click();
  await expect(page.locator('#save-indicator')).toContainText('Saved Cloud Star.skm to Google Drive');
  expect(state.requests.some((r) => r.method === 'PATCH' && r.pathname === '/upload/drive/v3/files/cloud-1')).toBe(true);

  // Starting a New animation clears the Drive file link
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /New animation/ }).click();
  await page.getByRole('button', { name: /Blank canvas/ }).click();
  expect(await page.evaluate(() => window.app.driveFile)).toBeNull();
});

test('reports Drive sign-in cancellation, quota/permission errors, offline, and 401 re-auth without losing local work', async ({ page }) => {
  let forceResponse = null;
  let forceAbort = false;
  const state = await setupDriveMock(page, {
    async onRequest({ route, method }) {
      if (forceAbort) {
        forceAbort = false;
        await route.abort('failed');
        return true;
      }
      if (forceResponse && (method !== 'GET' || forceResponse.status === 401)) {
        const res = forceResponse;
        forceResponse = null;
        await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, ...res });
        return true;
      }
      return false;
    }
  });

  await page.goto('/');
  await page.waitForFunction(() => window.app && window.app.frames);
  await page.evaluate((clientId) => {
    const app = window.app;
    app.setDriveClientId(clientId);
    app.confirmNewAnimation();
    app.frames[0].strokes.push({ type: 'brush', brushType: 'brush', color: '#ff3b30', size: 20, opacity: 1, points: [{ x: 100, y: 100, p: 0.5 }] });
    app.saveStorage();
  }, TEST_CLIENT_ID);

  // 1. User cancels sign-in
  await page.evaluate(() => { window.__driveMockTokenMode = 'denied'; window.app.saveProjectToDrive(); });
  await expect(page.locator('#save-indicator')).toContainText('cancelled — nothing saved');
  expect(await page.evaluate(() => window.app.hasUnsavedWork())).toBe(true);

  // 2. Pop-up blocked
  await page.evaluate(() => { window.__driveMockTokenMode = 'popup-blocked'; window.app.saveProjectToDrive(); });
  await expect(page.locator('#save-indicator')).toContainText('pop-up blocked', { ignoreCase: true });

  // 3. Storage quota exceeded (403)
  await page.evaluate(() => { window.__driveMockTokenMode = 'ok'; });
  forceResponse = {
    status: 403,
    contentType: 'application/json',
    body: JSON.stringify({ error: { errors: [{ reason: 'storageQuotaExceeded' }], message: 'Quota exceeded' } })
  };
  await page.evaluate(() => window.app.saveProjectToDrive());
  await expect(page.locator('#save-indicator')).toContainText('Google Drive is full');
  expect(await page.evaluate(() => window.app.frames[0].strokes.length)).toBe(1);

  // 4. Permission blocked (403)
  forceResponse = {
    status: 403,
    contentType: 'application/json',
    body: JSON.stringify({ error: { errors: [{ reason: 'forbidden' }], message: 'Forbidden' } })
  };
  await page.evaluate(() => window.app.saveProjectToDrive());
  await expect(page.locator('#save-indicator')).toContainText('blocked the save');

  // 5. Offline / network failure
  forceAbort = true;
  await page.evaluate(() => window.app.saveProjectToDrive());
  await expect(page.locator('#save-indicator')).toContainText('Could not reach Google Drive');

  // 6. 401 clears cached token so next attempt re-prompts and succeeds
  const callsBefore401 = await page.evaluate(() => window.__driveTokenCalls);
  forceResponse = { status: 401, contentType: 'application/json', body: '{}' };
  await page.evaluate(() => window.app.saveProjectToDrive());
  await expect(page.locator('#save-indicator')).toContainText('access expired');
  expect(await page.evaluate(() => window.app.driveToken)).toBeNull();

  await page.evaluate(() => window.app.saveProjectToDrive());
  await expect(page.locator('#save-indicator')).toContainText('Saved Untitled.skm to Google Drive');
  expect(await page.evaluate(() => window.__driveTokenCalls)).toBe(callsBefore401 + 1);
  expect(state.files.size).toBe(1);
});
