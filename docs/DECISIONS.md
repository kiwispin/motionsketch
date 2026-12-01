# Decisions

Choices that aren't obvious from the code, from late October to 30 November 2026. They're in three groups, so you can tell what the owner chose from what still needs an answer. A reason is given only where one was recorded.

## Decided by the owner

### Who it's for

- **Students aged 11–14, using it in class.** Keep it functional and obvious.
- **The class uses Windows PCs.** A full phone and tablet design was mocked up, then dropped on 31 October. Narrow windows and larger touch buttons were kept (`3f0ac6d`).
- **Use the fewest controls.** For each control, ask what a student couldn't do without it. If the answer is "nothing", leave it out.
- **It's used in live lessons,** so think about the timing and effect of each release.

### How work is done

- **Visible changes are shown as a mock-up or prototype first,** then built once the owner approves.
- **Work is done on local branches.** Nothing goes live until the owner says so.
- **What's new is updated with every release,** so returning users can see what changed.
- **StickMotion is a separate sister app.** SketchMotion work must not change it.

### Code

- **`src/main.js` stays as one file.** Splitting it into modules was declined on 27 October. Don't suggest it again unless asked. The July plan says otherwise, but it's out of date.

### Design

SketchMotion was inspired by Animation-ish. The idea for a single Behind button came from Flip-Bookish.

| Date | Decision | Commit |
|---|---|---|
| 30–31 Oct | Redesign the app in stages | `50052cc` to `3f0ac6d` |
| 31 Oct | Holding still also tidies curves, circles, squares and other shapes, not just straight lines | `35371ce` |
| 1 Nov | Space out the settings panel and add **More colours** | `ffe8006` |
| 1 Nov | Change brush size with Shift + scroll, and with **[** and **]** | `446ed16` |
| 6 Nov | Don't show a size label while changing size. It got in the way, and the brush circle already shows the size | `c84ca8e` |
| 6 Nov | **Smudge blends colours.** Pushing lines around was suggested, but it wasn't what students wanted | `16ec7d8` |
| 25 Nov | Replace the Foreground/Background switch with **one Behind button** | `5f4c0ca` |
| 25 Nov | Put Behind at the bottom of the tools column "for now". The top of the settings panel was the other option | `5f4c0ca` |

### Backgrounds

Backgrounds have worked in three ways:

1. **One background shared by every frame.** Students couldn't change it partway through.
2. **A separate background for each frame, with Add starting blank.** To keep a background, students had to duplicate a frame and delete everything in front.
3. **Now (25 November): each frame has its own copy, and Add carries it on.** Changing a background changes **only that frame**.

The owner chose that last rule over a shared background. With a shared one, erasing it to start a new scene would also erase it from earlier frames, so students would need another button to start a new background.

These controls were removed or left out as unnecessary:

- **Lock:** with Behind off, students can't change the background.
- **Background colour:** students can use Fill with Behind on.
- **Clear:** students can erase, or press Ctrl+A then Delete, with Behind on.

**Copy to next frames** and **Change from here** were mocked up or suggested, but dropped as the design became simpler.

## Built without an explicit answer

Check these with the owner before relying on them:

- **Hide was removed with the Layer section.** The owner was asked whether to keep it, but didn't answer.
- **Five changes were released without a What's new item, despite the rule above.** The owner was told about three at the time: groups inside groups (`26aaf52`), the size label's removal (`c84ca8e`) and drawing during playback (`e6496df`). They weren't told about the other two: thumbnail shape (`9be6446`) and filling over a filled background (`7730dcf`). Ask whether to add them.
- **Motion doesn't turn Behind off.** It shows a message asking the student to do it.

## Suggested, never decided

- **Show Hand only while zoomed in.** At normal size, it doesn't visibly do anything.
- **Explain why a new line can't be seen,** for example when Smudge is used on blank paper, Behind is on or the colour is white. This was suggested while looking into a different problem and wasn't taken up.
- **Make very large projects faster.** See [known problems](RELEASING.md#known-problems).

## Out of date in the app

- **The "Earlier this month" heading in What's new** covers changes from October.
