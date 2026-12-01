# Testing and releasing

**Pushing to `main` releases the app.** Only do it when the owner has said to go live. Students may be using it in a lesson.

## Testing

Run everything:

```bash
npm run test:e2e
```

- **`npm run test` doesn't check anything,** because there are no unit tests. `npm run check` runs it and then the browser tests.
- **The browser tests use port 4177.** Locally, Playwright uses any server already running there. Stop old servers first, or you could test a different copy of the code.
- **Most tests start as a returning student,** using `tests/e2e/fixtures/returning-student.json`. `first-run.spec.js` covers a first visit.
- **GitHub retries a failed test once, but local runs don't.** A timing problem can fail locally and pass on GitHub. Rerun the test on its own before deciding it's a timing problem.
- **When fixing a bug, check that the new test fails without the fix.**

### When WebKit tests time out

On the Windows PC used for development, WebKit (Safari engine) tests can time out when several run at once, even on unchanged code. Run Chromium and Firefox first:

```bash
npx playwright test --project=chromium --project=firefox
```

Then run the WebKit tests one at a time:

```bash
npx playwright test --project=webkit --workers=1
```

On that PC, the two runs take about 7 and 13 minutes when it isn't busy. On 30 November 2026, 789 tests passed and 6 were skipped.

### Tests that have failed occasionally

| Test | What was seen |
|---|---|
| WebKit, `frame-clipboard.spec.js`, "does not route C/V away from a text input" | It failed on 31 October with and without the change being tested. It uses the PC's real clipboard, so what's been copied can affect it. Later runs passed. |
| Firefox, `panel-fit.spec.js`, "with onion settings open on a short window…" | It failed once in a full run on 26 November. The file then passed all 60 repeated tests on its own. |

## Before going live

1. **Run the full set of tests.**
2. **Update What's new.** The owner wants this done with every release. If a change doesn't seem worth an item, ask first:
   - Add an item at the top of the **New** list in `index.html`, and update the date above it.
   - Change `WHATS_NEW_VERSION` in `src/main.js`, so the dot appears on the File menu. For a second release on the same day, add a letter, such as `2026-11-01b`.
   - Update the list in `tests/e2e/file-project.spec.js`.
3. **Update the keyboard shortcuts sheet** in `index.html` if a shortcut changed.
4. **Update [CHANGELOG.md](../CHANGELOG.md)** and any affected guides.
5. **If the saved data changed, open some older projects.** See [Saving and file versions](ARCHITECTURE.md#saving-and-file-versions).
6. **Get the owner's go-ahead.**

## Going live

Replace `your-branch` with the branch to release:

```bash
git checkout main
```

```bash
git pull --ff-only
```

```bash
git merge --ff-only your-branch
```

If Git can't fast-forward, update your branch and test it again before continuing. Then check that it builds:

```bash
npm run build
```

**This command starts the release:**

```bash
git push origin main
```

`.github/workflows/ci-and-pages.yml` then:

1. tests the app in Chromium, Firefox and WebKit
2. builds it
3. publishes it to GitHub Pages, **only if everything passed**

Recent successful runs took about 16–22 minutes. The live site stays on the old version until the publishing step. If a step before that fails, the live site doesn't change.

### What happens to students using it

- **Open pages keep running the version they loaded.** They get the new one when they reload while online.
- **Their current project is stored in their browser.** Publishing doesn't change it, but the new version must still be able to open it.

### Check the release

1. **Check that the run succeeded:**

   ```bash
   gh run list --branch main --limit 1
   ```

2. **Compare the script name.** `npm run build` shows a name like `index-XXXXXXXX.js`. The live page's source should use the same name if it was built from the same code and packages.
3. **Try the change on the live site.**

## When a run gets stuck

Watch each run until it finishes. `gh run watch` keeps waiting even when a step is stuck. On 5–6 November 2026, installing the test browsers stuck for over 40 minutes. The run was cancelled and started again, and it passed.

| Step | Usual time | Treat as stuck after |
|---|---|---|
| Install the test browsers | About 1 minute | 8 minutes |
| Browser tests | About 15 minutes | 30 minutes |
| Any other step | Seconds | 10 minutes |

Find the run's ID with the `gh run list` command above, and use it in place of `RUN_ID`. See which step it's on:

```bash
gh run view RUN_ID
```

If it's stuck, cancel it:

```bash
gh run cancel RUN_ID
```

Cancelling can take a minute or so. Once the run has stopped, start it again:

```bash
gh run rerun RUN_ID
```

If it keeps getting stuck, find out why before trying again. If a **test fails**, look into it rather than just rerunning it.

## Rolling back

Undo the commit that caused the problem, using its ID in place of `COMMIT`. This adds a new commit and keeps the history:

```bash
git revert COMMIT
```

Test the result, then release it with the owner's go-ahead. To undo several commits, start with the newest. **Don't force-push `main`.**

Before rolling back, check whether students have used the feature. Their projects may contain data that the older code draws differently. For example, code from before Smudge draws smudges as plain brush lines.

### The version from before the redesign

Commit `2868caa` (30 October 2026) is the last version with the old design. Use it for reference, **not as a quick rollback**. It opens version 7 projects, but:

- it's missing every later feature and fix
- it draws smudges as plain brush lines

The `classic-look` tag marks this commit on the original development PC. When this guide was written, the tag wasn't on GitHub, but the commit was.

**Removing `src/look.css` doesn't bring back the old design.** Current features depend on it.

## Known problems

- **Very large projects are slow.** In tests on a fast PC, a 70 MB student project with 60,124 eraser marks took about 6 seconds to open. Test strokes, including the time to move the mouse, took up to about 2.3 seconds. School PCs may be slower. Each undo step converts every frame to JSON, and autosave converts the whole project. No fix has been chosen.
- **Each browser keeps only one project,** so students should save project files. New, Open and the sample replace the current project. New and the sample warn first if it hasn't been saved as a file, but **Open doesn't**.
- **Smudges and fills don't follow other drawings.** If a student moves the drawing underneath, the smudge or fill stays where it was.
- **Fill can leave a small gap in sharp corners** where two lines meet.
- **Some development tools have security warnings.** On 2 December 2026, `npm audit` reported 3 high and 3 moderate warnings, including some for Vite and Vitest. `npm audit --omit=dev` found none in the packages the app uses. Updates were available but hadn't been installed or tested. **`npm run dev` also lets other devices on the same network reach the development server,** so only run it on a network you trust. To keep it on your own computer, use `npx vite` instead.

## Files that aren't in the repo

- **Design mock-ups and the script that takes their screenshots** are only on the original development PC (`docs/ui-review/` and `scripts/capture-ui-screenshots.mjs`). They were deliberately kept out of git, and the app doesn't need them.
- **Students' projects must stay out of the repo.** It's public, and projects can include names and personal artwork. To reproduce a problem, build a small example in the test instead, as `nested-groups.spec.js` and `paint-bucket.spec.js` do.
