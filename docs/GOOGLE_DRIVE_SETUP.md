# Save to Google Drive — Setup Guide

SketchMotion can save and open editable version-7 `.json` projects straight from the browser into the student's own Google Drive (`My Drive → SketchMotion`). No SketchMotion server is involved: the browser talks directly to Google using Google Identity Services (GIS) and only the narrow `drive.file` scope, which allows access only to files SketchMotion itself creates.

The feature is **hidden until a Google OAuth Client ID is configured**, and is disabled automatically in offline portable builds (`npm run build:portable`). Without a Client ID, the app works exactly as before (local browser autosave + **Save project file** / **Open project file…**).

## One-time Google Cloud setup

If you already set up an OAuth Client ID for SketchForge-3D under `https://kiwispin.github.io`, you can either reuse that ID or create a separate one for SketchMotion (a separate Client ID keeps the Google sign-in consent screen named **SketchMotion** and isolates `drive.file` access between the two apps).

1. Go to <https://console.cloud.google.com/> and create or select a Google Cloud project (e.g. **SketchMotion**).
2. **Enable the Drive API:** APIs & Services → Library → search **Google Drive API** → **Enable**.
3. **Configure the OAuth consent screen:** APIs & Services → OAuth consent screen.
   - If the project belongs to the school's Google Workspace domain, choose **Internal** (accounts in the domain can sign in without Google verification).
   - Otherwise choose **External**, set app name **SketchMotion**, and publish the app (or add student/test accounts while in **Testing**).
   - No sensitive or restricted scopes are needed; `https://www.googleapis.com/auth/drive.file` is non-sensitive.
4. **Create the Web Client ID:** APIs & Services → Credentials → Create Credentials → **OAuth client ID** → **Web application**.
   - **Authorised JavaScript origins:**
     - `https://kiwispin.github.io`
     - `http://localhost:5173` (optional, for local `npm run dev` testing)
   - Leave redirect URIs empty (GIS uses a pop-up token flow).
5. Copy the **Client ID** (`...apps.googleusercontent.com`). Do **not** create or embed any client secret.

### Managed school Google Workspace accounts

If the school restricts third-party apps, allowlist the Client ID in Google Workspace Admin Console:
- **Security → API controls → App access control** → add the Client ID and trust it for Google Drive (`drive.file`).
- Ensure pop-ups are allowed for `https://kiwispin.github.io`, as Google sign-in opens a pop-up window.

## Wiring the Client ID into SketchMotion

SketchMotion reads the public Client ID at build time from `VITE_GOOGLE_CLIENT_ID`.

- **Local development:** create `.env.local` in the repo root (ignored by git):

  ```env
  VITE_GOOGLE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
  ```

  Then run `npm run dev` and open `http://localhost:5173/motionsketch/`.

- **GitHub Pages deployment:** in the GitHub repository go to **Settings → Secrets and variables → Actions → Variables** → **New repository variable**:
  - Name: `GOOGLE_OAUTH_CLIENT_ID`
  - Value: your Web OAuth Client ID

  [`.github/workflows/ci-and-pages.yml`](../.github/workflows/ci-and-pages.yml) passes `GOOGLE_OAUTH_CLIENT_ID` into `npm run build` automatically (and omits it during `npm run test:e2e` so CI tests stay deterministic).

## How it works for students

- **File › Save to Google Drive** signs in with Google on first use and saves `<project>.json` into `My Drive → SketchMotion`.
- The linked Drive file ID is remembered in browser storage (`currentProject.driveFile`), so subsequent saves update the **same file** (including renaming if the project name changes) rather than creating duplicates.
- Once linked, the **File** menu also shows **View in Drive** and **Save a copy**.
- Starting a new animation, opening the sample, or opening a local `.json` file clears the Drive link so students do not overwrite a different project.
- **File › Open from Google Drive…** lists SketchMotion `.json` projects saved in Drive, warns if the current local animation isn't saved yet, and re-links the opened file.
- Projects larger than 4 MB automatically use Drive's resumable upload protocol instead of multipart upload.
- Access tokens are kept only in memory for the current tab session and cleared automatically on `401`.
