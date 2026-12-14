# Architecture

How SketchMotion works as of December 2026. This guide refers to methods by name, not line number, so search for the name in `src/main.js`.

## Files

| File | What's in it |
|---|---|
| `index.html` | All the page markup and the base styles, including the What's new text and the shortcuts sheet |
| `src/main.js` | All the behaviour |
| `src/look.css` | The current design, on top of the base styles |
| `public/` | The service worker, web app manifest and icon |
| `tests/e2e/` | The Playwright tests |
| `.github/workflows/ci-and-pages.yml` | Tests, builds and publishes |

It's plain JavaScript built with Vite, with no framework. `gifshot` makes GIFs and `jszip` makes the ZIP of frames. Fonts and icons are bundled, so the app doesn't load anything from other sites.

`src/main.js` has three parts:

1. **Functions for Smudge and hold to tidy**, at the top of the file.
2. **`IDBHelper`**, a small wrapper around IndexedDB.
3. **`MotionSketchVector`**, the app. There is one, at `window.app`, and the tests use it too.

**Before renaming a method, search `index.html` as well.** Its buttons call methods directly, such as `onclick="app.toggleBehind()"`, so a missed rename won't show up as a build error.

## Names that don't match the screen

| On screen | In the code |
|---|---|
| **Motion** | The tool is `'truck'`, its old name |
| **In front** (Behind off) | `activeLayer === 'ink'`, stored in `frame.strokes` |
| **Behind** (Behind on) | `activeLayer === 'paper'`, stored in `frame.paperStrokes` |
| **Fill** | The tool is `'bucket'`. It adds strokes with the type `'fill'` |
| **Smudge** and the other brushes | The tool is `'brush'`, and `brushType` says which one |
| **Hold to tidy** | `quickLine…` and `quickShape`, from when it only made straight lines |

## The project

The app keeps these on `window.app`:

| Property | What it holds |
|---|---|
| `frames` | The frames, in order |
| `motionTracks` | Motion paths |
| `canvasWidth`, `canvasHeight`, `fps`, `palette`, `projectName` | Project settings |
| `backgroundImage` | One optional picture, shown behind every frame |

Each **frame** has:

| Field | Meaning |
|---|---|
| `strokes` | Drawings in front, bottom first |
| `paperStrokes` | Drawings behind, bottom first |
| `hold` | How many beats it stays on screen, from 1 to 12 |
| `frameBgColor` | Optional background colour. There's no control for it any more, but older projects keep theirs and new frames copy it |
| `thumb` | The thumbnail. It's left out of saved projects and undo steps |

**Strokes** are stored as points, not pixels. The types are `brush`, `rect`, `circle`, `line`, `text`, `fill` and `group`. These fields need care:

- **`points`:** `x` and `y` in canvas pixels, plus pressure `p`. Smudge points also store a colour, `c`. In fills, `m` marks the start of each outline. **Code that rebuilds points must keep these extra fields.**
- **`sx`, `sy`:** the scale from resizing. The points are already in their resized positions. The scale keeps line thickness in proportion, and `drawStroke` allows for this.
- **`angle`:** a rotation applied when the stroke is drawn. The points themselves don't turn.
- **`holes`:** eraser marks (see [Eraser](#eraser)).
- **`sharp`:** set on tidied straight-sided shapes, so they aren't smoothed.
- **`symmetric`:** draws a mirror image as well. Smudges are never mirrored.
- **`motionTrackId`:** marks a copy made by a Motion path.

**Groups can contain groups.** Grouping a selection that already includes a group creates one inside another. Code that handles groups must go through every level, as `moveDragItem` and `translateStrokeObject` do.

## Saving and file versions

- **Autosave:** `saveStorage` waits one second, then saves compact version-8 project JSON to IndexedDB (database `SketchMotionDB`, store `projects`, key `currentProject`). **There's one project per browser,** so New, Open and the sample replace it. `watchOtherTabs` uses `BroadcastChannel('sketchmotion-tabs')` so an older tab pauses autosave when a newer tab opens, preventing tabs from clobbering each other. If a stored draft fails to parse or validate during `loadStorage`, `preserveUnreadableDraft` backs it up under key `unreadableBackup` and offers a recovery download (pausing autosave if backing up fails).
- **Project files:** `saveProject` and `saveProjectToDrive` package the compact version-8 `project.json` (plus any `backgroundImage` as raw binary under `media/`) inside a DEFLATE-compressed `.skm` ZIP archive, without the autosave's `savedToFile` or `driveFile` metadata.
- **Storage meter:** its 100 MB is only what the meter measures against. It isn't a limit.
- **Preferences** are in `localStorage`: `motionSketchTheme`, `motionSketchGuide` and `motionSketchWhatsNew`. It can be blocked, so every read and write needs a `try`/`catch`.
- **Reference images** from Drawing Aids aren't saved.

Project files are currently **version 8** (`.skm` ZIP packages with delta-packed coordinates, `paperPool` background deduplication, and non-duplicated `compactMotion` tracks). `parseProjectBytes` + `importProjectData` open both `.skm` packages and legacy `.json` files (versions 2 to 8) and refuse anything else. `expandCompactProjectData` and `normalizeFrames` unpack version 8 data and upgrade older projects transparently.

## Drawing on screen

There are two canvases: `background-canvas` and `rendering-canvas`. Both use the project's pixel size, and zooming uses CSS.

`renderCanvas` draws in this order:

1. **On the background canvas:** the background colour, background image, reference image and drawings behind.
2. **On the main canvas:** the drawings in front, the Motion preview, the onion skin, the Motion path and the selection handles.

Two other methods matter here:

- **`renderFrameToContext`** draws a finished frame, without onion skin or handles. Thumbnails and most exports use it. **SVG export doesn't:** `exportSVG` writes each type of stroke itself, so a new stroke type needs adding there too.
- **`drawObject`** handles groups, rotation, eraser marks and mirroring, then calls `drawStroke`.

Thumbnails take the project's shape. Edits usually redraw only the frames that changed.

### Pointer input

`setupEvents` sends pointer events to `onDown`, `onMove` and `onUp`.

- **Brush strokes use `getCoalescedEvents()`,** which gives every position the browser bundled into one move. Without it, fast curves have straight sections.
- **Drawing while the animation plays stops playback first.** Strokes used to be ignored during playback, so students who'd tapped Space thought the brush had broken.

## Undo

- **Call `saveState()` before making a change.** The app keeps about 100 steps (`HISTORY_LIMIT`).
- **Each step stores every frame as JSON text,** and unchanged frames share the same text. `restoreHistoryState` rebuilds only the frames that changed.
- **Restored frames are new objects,** so don't keep references to strokes across an undo.
- **Every step still converts every frame to JSON,** which is one reason very large projects are slow.

## How the main features work

### Behind

`toggleBehind` calls `setLayer`, which switches `activeLayer`. Drawing, erasing and selecting use `getActiveStrokeList()` or `hitTest`, so they only affect the active layer.

`createFrameAfter` gives new frames their own copy of the background. Add uses it, and so do frames that Motion adds at the end. **Frames never share a background,** so changing one doesn't change the others.

### Motion

Motion works only on drawings in front. A **track** stores:

- the original artwork (`baseObject`)
- its start and end frames
- its `keyframes`, which record how far the artwork has moved (`dx`, `dy`), incoming path shape (`interpolation`), and outgoing segment easing (`ease`: `'even'`, `'in'`, `'out'`, or `'inout'`, omitted when `'even'`)
- any `excludedFrames`

`applyMotionTrack` deletes the track's copies from every frame, then adds new ones. This means:

- **Editing a copy directly won't last,** because the next rebuild replaces it. After changing a copy's appearance, call `commitMotionArtworkEdits()`, which updates `baseObject`.
- **Erasing and grouping end the animation first.** They "bake" it (`bakeMotionTracksByIds`), turning its copies into ordinary drawings and removing the track. Otherwise, the next rebuild would undo the edit.

### Eraser

The eraser doesn't delete pixels. `eraseVectorBetween` adds marks to the `holes` of the strokes it touches. A mark is usually a **sweep**, `{ r, path }`: a circle of radius `r` dragged along a path. Older marks can be polygons.

Each stroke with holes is drawn on its own scratch canvas and cut there before being added to the picture, so erasing one drawing doesn't affect those beneath it. When a stroke moves, turns or is resized, its holes must too.

[ERASER_CHANGE_LOG.md](../ERASER_CHANGE_LOG.md) explains why sweeps replaced the older format (see "Attempt 4") and lists approaches that didn't work.

### Fill

`findFillRegion` draws the lines, floods outwards from the click and bridges small gaps. `fillAt` then adds a `fill` stroke in that shape.

- **Only lines are edges.** Earlier fills and the insides of filled shapes aren't (`fillEdges`). Otherwise, filling the background first would make every later click count as a click on a line.
- **New fills go above earlier fills** that are at the bottom of the layer, and beneath the lines.
- **An existing fill is recoloured only if it was made for that area** (`fillCoversRegion`). Otherwise, the area gets its own fill.
- **With Behind on, Fill ignores the drawings in front.** Otherwise, they'd leave holes in the background.

### Smudge

- **Picking up colour:** `startSmudge` takes a picture of the frame, and `moveSmudge` picks up colours from it. That's why a smudge never picks up its own colour, and doesn't change if the drawing underneath moves later.
- **Drawing it:** `getSmudgeImage` draws the smudge on a separate canvas, blurs it and keeps the result until the smudge changes.
- **In Safari's engine:** Playwright's WebKit accepted a canvas blur setting but ignored it when this was built. `canvasCanBlur` tests whether blur actually works, and `boxBlurCanvas` does the job if it doesn't.

### Hold to tidy

If the pointer stays still for `quickLineDelay` (550 ms), `activateQuickLine` passes the line to `tidyStroke`, which recognises the shape. Moving while still holding resizes it.

`keepDrawnLineForUndo` adds an extra undo step, so the first undo brings back the line as it was drawn. Smudges are never tidied.

### Onion skin

`drawOnionFrame` shows only drawings in front. When tinting is on, it:

1. draws the frame as it looks
2. makes it grey
3. uses the `screen` blend mode to add the tint, which colours dark lines and keeps light areas pale
4. trims it to the drawing's shape

Filling the whole shape with one colour would hide everything inside it. Multiplying the tint would leave black lines black, so blue (before) and green (after) would look the same.

## Layout

- **Styles:** `index.html` has the base styles, and `src/look.css` goes on top. **`look.css` is required.** It was once a removable layer, but Behind, More colours, the panel dividers and Hide panels now depend on it.
- **Tools column:** `fitToolsPanel` shrinks the buttons until the last one fits. **It measures `tool-behind`, so update it if you add a button below that one.** `toolbar-fit.spec.js` checks it at 16 window sizes.
- **Settings panel:** some sections are hidden rather than removed, which affects which one gets a dividing line. `panel-fit.spec.js` checks that the panel fits on common laptop screens.

## Offline use

`public/sw.js` tries the network first and uses its saved copy only if that fails. An open page keeps running the version it loaded, and reloading while online gets the latest one.

## Line endings

Git stores most files with LF line endings, but **`index.html` is stored with CRLF**. There's no `.gitattributes` file. With `core.autocrlf=true` on Windows, the other files can also have CRLF in your working copy.

Before committing, check `git diff --stat`. If a small edit appears to change a whole file, its line endings have probably changed. Some versions of `sed -i` on Windows do this.
