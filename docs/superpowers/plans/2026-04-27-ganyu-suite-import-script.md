# Q版甘雨套组导入脚本 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a local import helper that reads the prepared Ganyu `.webp` images, installs them as user assets, appends gallery items, and creates an immediately usable `Q版甘雨` pet suite.

**Architecture:** Use a Tauri-backed dev import path so the browser-side code can update `localStorage` preferences while Rust safely reads the local source directory. The importer reuses the existing app data asset store writer and preferences sanitizer instead of creating a parallel persistence format.

**Tech Stack:** TypeScript, Vite, Vitest, Tauri v2 Rust commands, browser `localStorage` preferences, app data asset store.

---

## File Structure

- Create: `src/pet-ganyu-suite-import.ts` — browser-side importer, binding table, dry-run summary, preferences update.
- Create: `src/pet-ganyu-suite-import.test.ts` — importer behavior tests with mocked source assets and storage.
- Modify: `src/pet-gallery-import.ts` — expose a command wrapper for the fixed Ganyu source directory.
- Modify: `src-tauri/src/lib.rs` — add a read-only `reimport_ganyu_gallery_items` command that scans `/Users/qzq/Pictures/Z-Pet图像资源/Q版甘雨-素材导出`.
- Modify: `src/main.ts` — run the importer only when the console URL includes `importGanyuSuite=1` or `dryRunGanyuSuite=1`.

## Task 1: Add source directory command

**Files:**
- Modify: `src-tauri/src/lib.rs`
- Modify: `src/pet-gallery-import.ts`

- [ ] **Step 1: Add the Rust command**

Add a second fixed directory constant and command:

```rust
const GANYU_SUITE_IMPORT_DIRECTORY: &str = "/Users/qzq/Pictures/Z-Pet图像资源/Q版甘雨-素材导出";

#[tauri::command]
fn reimport_ganyu_gallery_items() -> Result<Vec<GalleryImportItem>, String> {
    import_gallery_items_from_directory(Path::new(GANYU_SUITE_IMPORT_DIRECTORY))
}

fn import_gallery_items_from_directory(directory: &Path) -> Result<Vec<GalleryImportItem>, String> {
    let entries = fs::read_dir(directory).map_err(|error| error.to_string())?;
    let mut items = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();

        if !path.is_file() || path.extension().and_then(|extension| extension.to_str()) != Some("webp") {
            continue;
        }

        let original_image_name = entry.file_name().to_string_lossy().into_owned();
        let bytes = fs::read(&path).map_err(|error| error.to_string())?;
        let mime_type = infer_image_mime_type(&path)
            .ok_or_else(|| format!("Unsupported image type: {}", path.display()))?;

        if mime_type != "image/webp" {
            continue;
        }

        items.push(GalleryImportItem {
            id: format!("gallery-import-{}", stable_gallery_id_fragment(&original_image_name)),
            name: format_gallery_item_name(&original_image_name),
            original_image_name,
            user_image_name: String::new(),
            src: format!(
                "data:{};base64,{}",
                mime_type,
                base64::engine::general_purpose::STANDARD.encode(bytes)
            ),
        });
    }

    items.sort_by(|left, right| left.original_image_name.cmp(&right.original_image_name));
    Ok(items)
}
```

Refactor the existing `reimport_gallery_items()` to call `import_gallery_items_from_directory(Path::new(GALLERY_REIMPORT_DIRECTORY))`.

- [ ] **Step 2: Register the command**

Add `reimport_ganyu_gallery_items` to `tauri::generate_handler![...]`.

- [ ] **Step 3: Add the TypeScript wrapper**

In `src/pet-gallery-import.ts`, add:

```ts
export async function reimportGanyuGalleryItemsFromDirectory(): Promise<PetGalleryItem[]> {
  return invoke<PetGalleryItem[]>('reimport_ganyu_gallery_items');
}
```

## Task 2: Implement importer core with tests

**Files:**
- Create: `src/pet-ganyu-suite-import.ts`
- Create: `src/pet-ganyu-suite-import.test.ts`

- [ ] **Step 1: Write tests for dry-run classification**

Test that 34 source gallery items produce 34 imported gallery candidates and bind the expected primary files:

```ts
expect(summary.boundSlots).toMatchObject({
  idle: 'Q版甘雨.webp',
  working: 'Q版甘雨（工作态）.webp',
  'rest-phone': 'Q版甘雨（休息态-玩手机）.webp',
  'rest-popsicle': 'Q版甘雨（休息态-吃冰棍）.webp',
  'rest-looking': 'Q版甘雨（休息态-张望-2）.webp',
  'rest-tiptoe': 'Q版甘雨（休息态-踮脚观察【Hephaestu】）.webp',
  'feedback-shy': 'Q版甘雨（触发态-害羞）.webp',
  'feedback-phone-call': 'Q版甘雨（触发态-打电话）.webp',
  'feedback-head-pat': 'Q版甘雨（触发态-摸头-3）.webp',
});
```

- [ ] **Step 2: Implement binding table and dry run**

Export `createGanyuSuiteImportPlan(items)` from `src/pet-ganyu-suite-import.ts`. It returns `{ galleryItems, boundSlots, unboundItems }` and uses exact filename matching for the binding table.

- [ ] **Step 3: Write tests for preferences update**

Seed storage with default preferences, run the importer with mocked installed assets, and assert:

```ts
expect(nextPreferences.suiteLibrary.suites.some((suite) => suite.name === 'Q版甘雨')).toBe(true);
expect(nextPreferences.suiteLibrary.activeSuiteId).toBe(previousActiveSuiteId);
expect(ganyuSuite?.appearanceRefs.idle).toEqual({ type: 'user', assetId: 'user:upload/ganyu-idle' });
expect(nextPreferences.galleryItems).toHaveLength(34);
```

- [ ] **Step 4: Implement preferences update**

Export `applyGanyuSuiteImport(preferences, installedAssets, options)` that:

- creates or updates suite id `user-ganyu-suite`;
- sets suite name `Q版甘雨`;
- writes `appearanceRefs` with `user:upload/ganyu-*` refs;
- appends gallery items for all imported images;
- preserves `activeSuiteId` unless `options.activate === true`.

## Task 3: Install assets through existing app data store

**Files:**
- Modify: `src/pet-ganyu-suite-import.ts`
- Test: `src/pet-ganyu-suite-import.test.ts`

- [ ] **Step 1: Add data URL decoding tests**

Use `data:image/webp;base64,AQID` and assert decoded bytes equal `[1, 2, 3]` and mime is `image/webp`.

- [ ] **Step 2: Implement decoding and asset id mapping**

Add deterministic ids:

```ts
const BOUND_ASSET_IDS = {
  idle: 'user:upload/ganyu-idle',
  working: 'user:upload/ganyu-working',
  'rest-phone': 'user:upload/ganyu-rest-phone',
  'rest-popsicle': 'user:upload/ganyu-rest-popsicle',
  'rest-looking': 'user:upload/ganyu-rest-looking',
  'rest-tiptoe': 'user:upload/ganyu-rest-tiptoe',
  'feedback-shy': 'user:upload/ganyu-feedback-shy',
  'feedback-phone-call': 'user:upload/ganyu-feedback-phone-call',
  'feedback-head-pat': 'user:upload/ganyu-feedback-head-pat',
} as const;
```

For unbound gallery variants, use `user:upload/ganyu-gallery-<stable-fragment>`.

- [ ] **Step 3: Install every source image**

Use `installUploadedAppDataAsset(createTauriAppDataAssetStoreDriver(), { assetId, bytes, mime: 'image/webp', originalName })` for each item. Fail the whole import if any install returns `null`.

## Task 4: Wire URL-triggered helper

**Files:**
- Modify: `src/main.ts`
- Modify: `src/pet-ganyu-suite-import.ts`

- [ ] **Step 1: Add runner function**

Export `runGanyuSuiteImport({ storage, dryRun, activate })`. It reads source items via `reimportGanyuGalleryItemsFromDirectory()`, installs assets unless `dryRun`, updates storage via `savePetPreferences`, and returns a summary string.

- [ ] **Step 2: Wire only console URL params**

In `src/main.ts`, after mounting console, run:

```ts
if (view === 'console') {
  await mountPetConsoleApp(app, {
    appearance,
    bundledGalleryItems: BUNDLED_SYSTEM_GALLERY_ITEMS,
  });
  const params = new URL(window.location.href).searchParams;
  if (params.get('dryRunGanyuSuite') === '1' || params.get('importGanyuSuite') === '1') {
    const { runGanyuSuiteImport } = await import('./pet-ganyu-suite-import');
    const summary = await runGanyuSuiteImport({
      storage: window.localStorage,
      dryRun: params.get('dryRunGanyuSuite') === '1',
      activate: params.get('activateGanyuSuite') === '1',
    });
    console.info(summary);
  }
  return;
}
```

## Task 5: Verify

**Files:**
- Test: all touched tests

- [ ] **Step 1: Run focused tests**

Run:

```bash
npx vitest run src/pet-ganyu-suite-import.test.ts src/pet-gallery-import.test.ts src/pet-preferences.test.ts src/pet-app-data-asset-store.test.ts src/pet-installed-asset-store.test.ts
```

Expected: all tests pass.

- [ ] **Step 2: Run typecheck/build**

Run:

```bash
npm run build
```

Expected: `tsc` and `vite build` complete successfully.

- [ ] **Step 3: Manual dry run**

Run the app with console URL `?view=console&dryRunGanyuSuite=1`. Expected console output includes 34 source images and the 9 bound slots listed in the design spec.

- [ ] **Step 4: Manual import**

Run the app with console URL `?view=console&importGanyuSuite=1`. Expected: preferences contain `Q版甘雨`, gallery contains imported Ganyu images, and the current active suite remains unchanged unless `activateGanyuSuite=1` is also present.

## Self-Review

- Spec coverage: The plan covers source scanning, all-image gallery import, primary image binding, app data asset storage, idempotent suite update, and verification.
- Placeholder scan: No placeholder steps remain; each task has exact files, commands, and expected behavior.
- Type consistency: The plan uses existing `PetGalleryItem`, `PetPreferences`, `SuiteAssetRef`, `installUploadedAppDataAsset`, and `savePetPreferences` boundaries.
