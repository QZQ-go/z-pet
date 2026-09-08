ID: ZP-2026-0015
Kind: bug
Priority: P1
Title: Data integrity and resource loading review fixes
Owner: qzq
Created: 2026-09-08
Updated: 2026-09-08
Scope: preferences, gallery, suite-package, chat-attachments
Source: project-health-review

# Data Integrity Review Fixes

## Scope And Acceptance

- [x] Failed preference writes must not acknowledge success or discard previous edits on the next operation.
- [x] Uploaded gallery images must survive package export and reimport; unsupported legacy images must not disappear silently.
- [x] Malformed ZIP64 packages must be rejected without blocking the renderer.
- [x] Completing an asynchronous suite import must preserve settings and suites saved while installation was pending.
- [ ] Persisted chat images must be readable after history reload, with asset access limited to the attachment directory.
- [x] Focused regressions, npm test, npm run build, npm run docs:check, npm run check:submodules, and macOS Rust tests pass.

## Evidence

The review reproduced preference rollback after an injected storage quota error, successful exports missing Data URL gallery entries, stale import snapshots overwriting saved settings, and a malformed ZIP64 header blocking the installed fflate parser. It also found that chat attachment storage and the Tauri asset allowlist disagreed.

Relevant boundaries: `docs/architecture/state/preferences-state.done.md`, `docs/architecture/state/pet-suite-gallery-space.done.md`, `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`, and `docs/architecture/host-shell-windowing.done.md`.

## Risk And Rollback

Preference writes become explicit failures; callers must surface a failure and avoid success-only updates. Existing saved data and package compatibility must remain readable. Chat asset permission changes must allow only chat attachments, never the whole chat directory or its database. The Tauri permission change requires maintainer review before merge under AGENTS.md. Revert the scoped changes to roll back; this task does not run a data migration, publish, or change the submodule.

## Verification

On 2026-09-08:

- `npm test`: 201 files and 1947 tests passed, with no unhandled error. Coverage includes quota failure, gallery upload/export/reimport byte integrity, concurrent file/directory/Hatch import, import id collisions, and malformed ZIP64 parsing in an independently timed process.
- `npm run build`, `npm run docs:check`, `npm run check:submodules`, and `git diff --check` passed.
- macOS Rust tests: 157 passed.
- Tauri scope contract tests allow `pet-images/**` and `chat/attachments/**`, while excluding chat databases, WAL/SHM, preferences, credentials and adjacent directories.
- Browser QA at `http://localhost:1422/?view=console&section=gallery`: uploaded `pet-xiaoz-avatar.webp`, verified stored suite membership and decoded image, and reloaded successfully. Desktop viewport 1470 x 802 and narrow viewport 390 x 844; narrow viewport DPR 2, no document horizontal overflow. Injected quota failure showed the save-failure notification, preserved storage exactly, and produced no success notification. The notification occupied x=54..374 inside the 390 px viewport.
- Browser screenshot capture was attempted twice but `Page.captureScreenshot` timed out; browser evidence is DOM/state based, not screenshot review.

The first full run exposed an unhandled persistence failure in the pet resize flow. Host callers now retain the already displayed session scale, complete editor exit/window restoration, and record the unsaved state in diagnostics. Failed legacy preference writes no longer interrupt native window-position persistence. Console commands display a visible failure notification; the pet host uses diagnostics rather than a new toast surface.

## Remaining Acceptance

Launch the desktop app with this configuration, attach an image in chat, reload history or restart the application, and verify the stored image decodes through the asset protocol. This native end-to-end check remains pending; configuration and storage tests do not replace it. The permission change also requires maintainer review before merge.

Implementation and automated verification are complete. Independent blueprint changes were verified in the same shared working tree and are delivered as a separate commit.
