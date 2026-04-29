# Desktop Pet Suite Import Design

## Context

The product model treats a desktop pet suite as a complete, shareable pet: name, action group edits, appearance asset bindings, timing preferences, and future non-sensitive persona settings. Importing a suite must create a new local pet and must not overwrite existing suites or disturb the currently active pet.

The repository already has most of the portable package pipeline:

- `src/pet-suite-package-archive.ts` parses `.zpet` archives.
- `src/pet-suite-package-import.ts` imports an archive bundle, installs package assets into app data, rewrites package asset refs to local user asset refs, and appends a new suite.
- `src/pet-app-data-asset-store.ts` and `src/pet-tauri-app-data-asset-store.ts` handle app data asset persistence and webview-loadable file URLs.
- `src/pet-preferences.ts` owns the suite library model and `importPetSuitePackage()`.
- `src/pet-console-app.ts` already hosts suite management UI and suite export.

The missing feature is the user-facing `.zpet` import path: a console action, file selection, bytes read, import invocation, preference persistence, and user feedback.

## Goals

- Add a visible “导入套组” action in the independent control console suite management area.
- Let the user choose a `.zpet` file through a native open-file dialog.
- Reuse the existing archive import pipeline instead of duplicating manifest, archive, asset install, or suite-library logic.
- On success, add the imported suite to the local suite list without switching the active suite.
- Give clear, low-noise feedback for success, cancellation, invalid files, install failures, and unexpected errors.
- Preserve existing suite/package invariants: no overwrite, no active-suite mutation, no private paths in suite facts, and no runtime-facing package knowledge.

## Non-goals

- No import marketplace, cloud sync, account system, or remote download flow.
- No multi-step import wizard or preview screen in the first version.
- No automatic switch to the imported suite.
- No rename/conflict resolution prompt before import. Name conflict handling should follow the existing suite import/library behavior and keep both suites.
- No new package schema or archive format.
- No new gallery ownership model; imported package assets may appear as local imported assets, but gallery remains asset browsing, not suite management.

## Recommended Approach

Add the import entry to `src/pet-console-app.ts`, next to existing suite export actions. The console is already the long-lived authoring and suite management surface, while the main right-click control surface should stay lightweight.

The UI should call a thin import bridge rather than doing package work inline. The bridge should mirror the existing export save bridge:

1. Open a native dialog that filters for `.zpet` files.
2. Treat dialog cancellation as a neutral no-op.
3. Read selected file bytes through a Tauri command or driver abstraction.
4. Pass bytes to `importPetSuitePackageArchive()` with the current preferences and app-data asset-store driver.
5. Persist the returned preferences snapshot through the existing preferences service path used by console edits.
6. Refresh console state and show a success toast.

This keeps UI code responsible for user intent and feedback, while package validation, asset install, and suite creation remain in the existing package/import boundaries.

## User Flow

1. User opens the independent control console.
2. In the suite management area, user clicks “导入套组”.
3. Native file picker opens with `.zpet` as the intended file type.
4. If the user cancels, nothing changes and no error toast appears.
5. If the user selects a file, the import action enters a pending state and disables repeated clicks.
6. The app reads the file and imports it through the package pipeline.
7. On success:
   - A new local suite is appended with imported provenance.
   - The current active suite remains unchanged.
   - The suite list refreshes.
   - A toast says the suite was imported and the current pet was not switched.
8. On failure, existing suites and active suite remain unchanged, and the user sees a short understandable message.

## UI Placement and Copy

The action should appear near the existing export suite control in the console suite panel. Suggested copy:

- Button: `导入套组`
- Success toast: `已导入套组，当前桌宠未切换。`
- Cancel: no toast.
- Invalid file: `这份套组文件无法识别。`
- Unsupported version: `这份套组来自暂不支持的版本。`
- Asset install/read failure: `导入套组失败，请确认文件完整后重试。`

The visual treatment should follow the current control-console style: quiet secondary action, no modal unless the native file picker is open, disabled pending state, and no extra accent colors beyond the existing blue interaction language.

## Data Flow

```text
Console import button
  -> suite package open/read bridge
  -> native open dialog
  -> selected .zpet path or cancel
  -> read file bytes
  -> importPetSuitePackageArchive(bytes, currentPreferences, importDriver)
  -> app data asset store installs package assets
  -> importPetSuitePackage appends imported suite
  -> preferences service persists new snapshot
  -> console rerenders suite list and toast
```

The import pipeline must not pass archive or package details into runtime, action editor model, or image manager. Runtime continues to receive resolved runtime-facing appearance/config values through the existing preferences/app-state projection.

## Tauri and Capability Changes

The current Tauri capability allows save dialogs for export. Import also needs open-dialog permission. The implementation should add the minimum capability required for opening `.zpet` files.

The file-read bridge should avoid storing absolute selected paths in preferences or suite facts. The path is only a transient input for reading bytes. Any imported asset paths written to app data must flow through `pet-app-data-asset-store` / Tauri app-data driver and be represented in suite data as stable user asset IDs.

## Error Handling and Safety

- Dialog cancellation is not an error.
- Invalid archives, invalid manifests, unsupported versions, bad asset refs, hash mismatches, and install failures must return failure without changing active suite.
- UI should not expose internal parser details or stack traces.
- Import should be single-flight from the UI button to avoid duplicate imports from repeated clicks.
- If persistence fails after import preparation, the feature must not leave the console pretending the suite exists. The displayed suite list should reflect the persisted snapshot only.
- The first implementation should rely on existing import pipeline rollback guarantees and should not duplicate validation in UI code.

## Tests

Add or extend tests at the existing boundary levels:

- `src/pet-suite-package-open.test.ts` or equivalent new bridge test:
  - returns cancel cleanly when the open dialog is cancelled;
  - passes selected file bytes to the importer;
  - maps read/import failures to stable result states.
- `src/pet-console-app.test.ts`:
  - renders “导入套组” near suite actions;
  - clicking it calls the import bridge;
  - cancellation produces no error toast;
  - success rerenders the imported suite while preserving active suite;
  - invalid import shows understandable failure feedback;
  - pending import disables duplicate clicks.
- `src-tauri/capabilities/default.json` related test coverage, if an existing capability test already validates dialog permissions:
  - includes the required open-dialog permission and keeps save-dialog permission.

Existing package/import/archive/asset-store tests should remain the source of truth for manifest safety, archive parsing, asset installation, and suite-library mutation.

## Implementation Notes

- Prefer a small import bridge module that mirrors `src/pet-suite-package-save.ts`, for example `src/pet-suite-package-open.ts`, so `pet-console-app.ts` stays focused on UI state and feedback.
- Keep all filesystem/Tauri concerns behind injectable drivers so unit tests can run without real dialogs or disk access.
- Use existing toast patterns from `pet-console-toast.ts` and `pet-console-app.ts`.
- Do not introduce `as any`, `@ts-ignore`, or type suppression.
- Do not commit this design or implementation unless the user explicitly asks for a git commit.

## Open Decision Resolved

The import success behavior is: **append the imported suite to the local suite list and do not automatically switch active suite**. This matches the architecture invariant that import must not disturb the current active suite.
