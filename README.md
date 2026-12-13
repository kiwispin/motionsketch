# SketchMotion

A browser-based animation app for the classroom. Students aged 11–14 draw frame by frame, add frames and press Play. It runs entirely in the browser: there are no accounts and no server, and nothing is uploaded.

**Live site:** https://kiwispin.github.io/motionsketch/

## What it does

- **Drawing:** brush, pencil, marker, highlighter, Smudge, eraser, Fill, text and shapes. Holding still at the end of a brush line tidies it into a shape.
- **Animating:** frames with holds, onion skin, and Motion paths that move artwork between keys.
- **Backgrounds:** with **Behind** on, students work on the background. New frames start with a copy of it.
- **Saving:** the current project saves itself in the browser. **File › Save project file** downloads a compact `.skm` file (and still opens older `.json` files), and when configured, **File › Save to Google Drive** saves and opens projects in `My Drive › SketchMotion`.
- **Exporting:** GIF, WebM video, PNG, transparent PNG, SVG, and a ZIP of PNG frames (opaque or transparent).

## Start here

| Read | For |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the code works, what the old names mean, and what's easy to break |
| [docs/DECISIONS.md](docs/DECISIONS.md) | What was chosen, what was dropped, and what's still undecided |
| [docs/RELEASING.md](docs/RELEASING.md) | Testing, going live, stuck runs, rolling back, and known problems |
| [docs/GOOGLE_DRIVE_SETUP.md](docs/GOOGLE_DRIVE_SETUP.md) | Optional Save to Google Drive setup (OAuth Client ID and Workspace allowlisting) |
| [CHANGELOG.md](CHANGELOG.md) | What changed, with commits |

## Run it

GitHub's checks use Node 24.

```bash
npm ci
npm run dev
```

Then open http://localhost:5173/motionsketch/. Other devices on your network can reach this server, so [read this first](docs/RELEASING.md#known-problems) if you don't trust the network.

## Test it

**The tests are the Playwright browser tests in `tests/e2e`.** There are no unit tests: `npm run test` finds no files and passes without checking anything.

Install the browsers once:

```bash
npx playwright install chromium firefox webkit
```

Run everything:

```bash
npm run test:e2e
```

Run one file in one browser:

```bash
npx playwright test tests/e2e/smudge.spec.js --project=chromium
```

On some PCs, the WebKit (Safari engine) tests time out when several run at once. [docs/RELEASING.md](docs/RELEASING.md#testing) explains what to do.

## Build it

| Command | Output |
|---|---|
| `npm run build` | `dist/`, for GitHub Pages at `/motionsketch/` |
| `npm run build:portable` | `dist-portable/index.html`, with the app's code, styles, fonts and icons built in |

Both folders are ignored by git. Pushing to `main` tests, builds and publishes the site automatically, **even if only documents changed**.

## Older documents

These are kept for their history. They describe the app as it was when they were written, so don't use them as a guide to how it works now:

- [SKETCHMOTION_IMPLEMENTATION_PLAN.md](SKETCHMOTION_IMPLEMENTATION_PLAN.md) and [SKETCHMOTION_PRODUCT_AUDIT.md](SKETCHMOTION_PRODUCT_AUDIT.md) (July 2026)
- [BACKGROUND_IMAGE_CHANGE_LOG.md](BACKGROUND_IMAGE_CHANGE_LOG.md), [BRUSH_RESIZE_CHANGE_LOG.md](BRUSH_RESIZE_CHANGE_LOG.md), [CLIPBOARD_ROUTING_FIX.md](CLIPBOARD_ROUTING_FIX.md), [FRAME_COPY_CHANGE_LOG.md](FRAME_COPY_CHANGE_LOG.md), [TRUCK_MOTION_CHANGE_LOG.md](TRUCK_MOTION_CHANGE_LOG.md) and [UI_LAYOUT_CHANGE_LOG.md](UI_LAYOUT_CHANGE_LOG.md)
- [ERASER_CHANGE_LOG.md](ERASER_CHANGE_LOG.md), though its "Attempt 4" section still describes how eraser marks are stored
