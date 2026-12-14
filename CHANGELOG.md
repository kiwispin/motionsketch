# Changelog

Changes from 30 October 2026, newest first. Dates are commit dates, and each entry links the change to its commit, where the message gives more detail. The app version in `package.json` has stayed at 0.5.0, and there are no release tags.

For earlier work, see the [older documents](README.md#older-documents) and the git history. Most changes students will notice are also in **What's new** in the app.

## 14 December 2026

- **Per-segment Motion easing:** Motion tracks now support **Steady**, **Speed up**, **Slow down**, and **Both** easing (`even`, `in`, `out`, `inout`) per segment between Motion keys, with quadratic ease progress applied cleanly to both straight and curved paths (and omitted when `'even'` in version-8 saves). The Bouncing Ball sample now uses gravity easing (`Speed up` while falling, `Slow down` while rising).
- **Multi-tab autosave guard & unreadable-draft recovery:** `watchOtherTabs` uses `BroadcastChannel('sketchmotion-tabs')` so older open tabs pause autosave when a newer tab opens, with a prompt to switch or reload. Stored IndexedDB drafts that fail to open or validate are preserved in `unreadableBackup` with a **Download backup** recovery dialog instead of being overwritten (pausing autosave if backup storage fails).
- **Compact `.skm` project files (version 8):** Saved animations (computer and Google Drive) now package compact version-8 data inside a DEFLATE-compressed `.skm` ZIP archive (with background images stored as raw binary instead of base64), reducing file sizes by ~90–98%. Legacy `.json` files (versions 2–7) still open transparently.
- **Compact storage & cleanup:** Coordinates are delta-encoded to 0.1 px with default stroke fields omitted, `paperStrokes` are deduplicated via `paperPool`, Motion track frame copies are regenerated on load instead of duplicated in files/storage, fully-erased ghost strokes are culled after erasing, freehand brush points use pressure-aware Douglas–Peucker simplification, and oversized background images (>2048 px or >250 KB) are automatically optimized on import.

## 13 December 2026

- **Save to Google Drive** and **Open from Google Drive…** in the **File** menu let students save and reopen animations directly in their own `My Drive › SketchMotion` folder when a Google OAuth Client ID is configured, updating the linked file in place with **View in Drive** and **Save a copy** options.
- **Transparent PNG frames ZIP** downloads every frame with a clear background for compositing in video editors such as DaVinci Resolve. Both PNG frames ZIP exports now expand frame holds so timing matches playback.

## 30 November 2026

- **Fill works on top of a filled background.** Only lines are edges now. New fills go above earlier ones, and an existing fill is recoloured only if it was made for that area. (`7730dcf`)
- **Thumbnails take the project's shape.** Wide and tall projects no longer have blank space beside or below the picture. (`9be6446`)

## 26 November 2026

- **Drawing during playback now stops it.** Strokes used to be ignored until playback stopped. (`e6496df`)
- **Onion skin shows the lines and shapes inside other frames,** not just their outline. Erased parts stay erased. (`5f9568d`)

## 25 November 2026

- **One Behind button replaces the Layer section:** Foreground/Background, Lock, Hide and Background colour. New frames start with a copy of the background. With Behind on, Fill ignores the drawings in front. Onion skin settings now scroll into view reliably in Firefox. (`5f4c0ca`)
- **The tools column makes room for Behind** in shorter narrow windows. (`c602057`)

## 6 November 2026

- **Groups that contain other groups** can be moved, resized and rotated. Ctrl+A also works when a frame contains only a group. (`26aaf52`)
- **No size label** appears when changing brush size. (`c84ca8e`)
- **Smudge** blends colours, with Carry and Softness settings. (`16ec7d8`)

## 1 November 2026

- **Shift + scroll, [ and ]** change the brush size. (`446ed16`)
- **The settings panel** has more space and a More colours button. The ring around the swatches now follows the chosen colour. (`ffe8006`)

## 31 October 2026

- **Hold to tidy** works with curves, zigzags, circles, ovals and straight-sided shapes, as well as straight lines. (`35371ce`)
- **Fast brush curves stay smooth.** (`5e2d15e`)
- **Redesign stage 7,** scaled back: narrow windows and larger buttons on touchscreens. (`3f0ac6d`)
- **Redesign stage 6:** getting started, a sample animation and the shortcuts sheet. (`ed91311`)
- **Redesign stage 5:** a clearer timeline. Delete and Backspace remove a whole frame only when used in the timeline. (`d1d8ba2`)
- **What's new** is in the File menu, and the Project dialog uses its full width. (`007cd80`)
- **Redesign stage 4:** the File menu, a warning before New replaces work that isn't saved as a file, and one Project dialog. (`f442e8e`)
- **Redesign stage 3:** Truck becomes Motion, with paths on the canvas and keys on the thumbnails. (`c70a720`)
- **Redesign stage 2:** more room for the canvas, and Hide panels. (`69e8fdb`)

## 30 October 2026

- **Redesign stage 1:** new colours, the Inter font, a new logo and tool names. (`50052cc`)
- **Background Lock and Hide, and a scrub bar** on the timeline. Lock and Hide were removed on 25 November. (`2868caa`)
- **Onion skin shows frames before and after,** and undo keeps 100 steps. (`7a433d0`)
- **Clearer timeline, panel, header and Motion controls.** (`1bc6685`)
- **A** adds a frame. N still works. (`627851e`)
- **Shape outlines scale in proportion** when resized, as brush lines do. (`db45ec0`)
- **Fill works in areas enclosed by separate lines.** (`b3ea199`)
- **The tools column fits its height, and Export stays visible.** (`aa2341d`)
- **Header and timeline controls stay within reach** in narrow windows. (`9e49c94`)
- **Undo uses less memory** by reusing frames that haven't changed. (`04897a8`)
- **Edits redraw only the thumbnails that changed** in most cases. (`4222720`)
