# Desktop Pet Suite Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a user-facing `.zpet` desktop pet suite import flow in the control console that appends imported suites without switching the active pet.

**Architecture:** Keep the console as the user-entry surface and reuse the existing package import pipeline. Add a small Tauri-backed open/read bridge for `.zpet` bytes, wire it into `pet-console-app.ts` through an injectable importer interface, and preserve existing archive, manifest, asset-store, and suite-library boundaries.

**Tech Stack:** Vanilla TypeScript, Vitest, Tauri v2, Rust, `@tauri-apps/plugin-dialog`, existing `fflate` archive pipeline.

---

## Files and Responsibilities

- Create `src/pet-suite-package-open.ts`: native open-dialog + read-file bridge for `.zpet` packages; returns selected path, archive bytes, and a safe package id.
- Create `src/pet-suite-package-open.test.ts`: unit tests for dialog cancel, read invocation, byte normalization, and safe package id generation.
- Modify `src-tauri/src/lib.rs`: add `read_suite_package_file` command and safe `.zpet` read-path validation.
- Modify `src-tauri/capabilities/default.json`: add open-dialog permission.
- Modify `src/tauri-capabilities.test.ts`: assert open and save dialog permissions are both present.
- Modify `src/pet-console-app.ts`: add an injectable suite importer, render a `导入套组` button, call importer from the suite panel, persist imported preferences, preserve active suite, and show feedback.
- Modify `src/pet-console-app.test.ts`: add UI regression tests for import success, cancel, failure, and duplicate-click protection.

## Task 1: Add the `.zpet` Open/Read Bridge

**Files:**
- Create: `src/pet-suite-package-open.ts`
- Create: `src/pet-suite-package-open.test.ts`

- [ ] **Step 1: Write the failing bridge tests**

Create `src/pet-suite-package-open.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, openMock } = vi.hoisted(() => ({
	invokeMock: vi.fn(),
	openMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
	invoke: invokeMock,
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
	open: openMock,
}));

import {
	createImportedSuitePackageId,
	openPetSuitePackageArchive,
} from "./pet-suite-package-open";

describe("pet-suite-package-open", () => {
	beforeEach(() => {
		invokeMock.mockReset();
		openMock.mockReset();
	});

	it("asks the user for one zpet package and reads archive bytes", async () => {
		openMock.mockResolvedValue("/Users/qzq/Downloads/棉花兔.zpet");
		invokeMock.mockResolvedValue([1, 2, 3]);

		await expect(openPetSuitePackageArchive({ now: () => 1714200000000 })).resolves.toEqual({
			path: "/Users/qzq/Downloads/棉花兔.zpet",
			bytes: new Uint8Array([1, 2, 3]),
			packageId: "imported-1714200000000-zpet",
		});

		expect(openMock).toHaveBeenCalledWith({
			multiple: false,
			filters: [{ name: "z-pet suite", extensions: ["zpet"] }],
		});
		expect(invokeMock).toHaveBeenCalledWith("read_suite_package_file", {
			path: "/Users/qzq/Downloads/棉花兔.zpet",
		});
	});

	it("returns null without reading when the open dialog is cancelled", async () => {
		openMock.mockResolvedValue(null);

		await expect(openPetSuitePackageArchive()).resolves.toBeNull();

		expect(invokeMock).not.toHaveBeenCalled();
	});

	it("returns null without reading when the dialog returns multiple paths", async () => {
		openMock.mockResolvedValue(["/Users/qzq/Downloads/a.zpet", "/Users/qzq/Downloads/b.zpet"]);

		await expect(openPetSuitePackageArchive()).resolves.toBeNull();

		expect(invokeMock).not.toHaveBeenCalled();
	});

	it("normalizes ArrayBuffer bytes returned by Tauri", async () => {
		openMock.mockResolvedValue("/Users/qzq/Downloads/pet.zpet");
		invokeMock.mockResolvedValue(new Uint8Array([4, 5, 6]).buffer);

		const result = await openPetSuitePackageArchive({ now: () => 1714200000001 });

		expect(result?.bytes).toEqual(new Uint8Array([4, 5, 6]));
	});

	it("creates safe imported package ids from timestamps and file names", () => {
		expect(createImportedSuitePackageId("/Users/qzq/Downloads/棉花兔.zpet", 1714200000000)).toBe(
			"imported-1714200000000-zpet",
		);
		expect(createImportedSuitePackageId("/tmp/Default Pet.zpet", 1714200000000)).toBe(
			"imported-1714200000000-default-pet",
		);
	});
});
```

- [ ] **Step 2: Run the new test to verify it fails**

Run: `npx vitest run src/pet-suite-package-open.test.ts`

Expected: FAIL because `src/pet-suite-package-open.ts` does not exist.

- [ ] **Step 3: Implement the bridge**

Create `src/pet-suite-package-open.ts`:

```ts
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

export interface OpenPetSuitePackageArchiveResult {
	path: string;
	bytes: Uint8Array;
	packageId: string;
}

export interface OpenPetSuitePackageArchiveOptions {
	now?: () => number;
}

export async function openPetSuitePackageArchive(
	options: OpenPetSuitePackageArchiveOptions = {},
): Promise<OpenPetSuitePackageArchiveResult | null> {
	const path = await open({
		multiple: false,
		filters: [{ name: "z-pet suite", extensions: ["zpet"] }],
	});

	if (typeof path !== "string") {
		return null;
	}

	const bytes = normalizeTauriPackageBytes(
		await invoke<ArrayBuffer | number[]>("read_suite_package_file", { path }),
	);

	if (bytes.byteLength === 0) {
		return null;
	}

	return {
		path,
		bytes,
		packageId: createImportedSuitePackageId(path, (options.now ?? Date.now)()),
	};
}

export function createImportedSuitePackageId(path: string, timestamp: number): string {
	const fileName = path.split(/[\\/]/u).pop() ?? "suite";
	const stem = fileName.replace(/\.zpet$/iu, "");
	const safeStem = stem
		.toLowerCase()
		.replace(/[^a-z0-9._~-]+/gu, "-")
		.replace(/^-+|-+$/gu, "")
		.slice(0, 48);

	return `imported-${Math.max(0, Math.floor(timestamp))}-${safeStem || "suite"}`;
}

function normalizeTauriPackageBytes(bytes: ArrayBuffer | number[]): Uint8Array {
	return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
}
```

- [ ] **Step 4: Run the bridge test to verify it passes**

Run: `npx vitest run src/pet-suite-package-open.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit bridge changes if committing is requested**

If the user explicitly requested commits, run:

```bash
git add src/pet-suite-package-open.ts src/pet-suite-package-open.test.ts
git commit -m "feat: add pet suite package open bridge"
```

## Task 2: Add Native `.zpet` Read Support and Capability

**Files:**
- Modify: `src-tauri/src/lib.rs`
- Modify: `src-tauri/capabilities/default.json`
- Modify: `src/tauri-capabilities.test.ts`

- [ ] **Step 1: Write the failing capability test**

Update `src/tauri-capabilities.test.ts` so the test also checks dialog permissions:

```ts
import { describe, expect, it } from 'vitest';
import capabilityConfig from '../src-tauri/capabilities/default.json';

interface TauriCapabilityConfig {
  windows: string[];
  permissions: string[];
}

describe('tauri capability config', () => {
  it('allows the desktop pet to toggle click-through, drag, resize, close, open the console window, and use suite package dialogs', () => {
    const config = capabilityConfig as TauriCapabilityConfig;

		expect(config.windows).toContain('main');
		expect(config.windows).toContain('pet-console');
		expect(config.windows).toContain('pet-gallery-preview');
    expect(config.permissions).toContain('core:webview:allow-create-webview-window');
    expect(config.permissions).toContain('core:window:allow-create');
    expect(config.permissions).toContain('core:window:allow-show');
    expect(config.permissions).toContain('core:window:allow-set-focus');
    expect(config.permissions).toContain('core:window:allow-set-ignore-cursor-events');
    expect(config.permissions).toContain('core:window:allow-set-position');
    expect(config.permissions).toContain('core:window:allow-set-size');
    expect(config.permissions).toContain('core:window:allow-start-dragging');
    expect(config.permissions).toContain('core:window:allow-start-resize-dragging');
    expect(config.permissions).toContain('core:window:allow-close');
    expect(config.permissions).toContain('dialog:allow-save');
    expect(config.permissions).toContain('dialog:allow-open');
  });
});
```

- [ ] **Step 2: Run the capability test to verify it fails**

Run: `npx vitest run src/tauri-capabilities.test.ts`

Expected: FAIL because `dialog:allow-open` is not in `src-tauri/capabilities/default.json`.

- [ ] **Step 3: Add the Tauri capability**

Modify `src-tauri/capabilities/default.json` permissions so the dialog section contains both entries:

```json
    "store:allow-save",
    "dialog:allow-save",
    "dialog:allow-open",
    "opener:default"
```

- [ ] **Step 4: Add Rust read command and validation tests**

In `src-tauri/src/lib.rs`, add the command after `write_suite_package_file`:

```rust
#[tauri::command]
fn read_suite_package_file(path: String) -> Result<Response, String> {
    let package_path = resolve_suite_package_read_path(&path)?;
    let bytes = fs::read(package_path).map_err(|error| error.to_string())?;
    Ok(Response::new(bytes))
}

fn resolve_suite_package_read_path(path: &str) -> Result<PathBuf, String> {
    if path.is_empty() || path.contains('\0') {
        return Err("Invalid suite package import path".to_string());
    }

    let package_path = Path::new(path);
    if !matches!(
        package_path.extension().and_then(|extension| extension.to_str()),
        Some("zpet")
    ) {
        return Err("Suite package import path must end with .zpet".to_string());
    }

    let metadata = package_path.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() == 0 || metadata.len() as usize > MAX_SUITE_PACKAGE_FILE_BYTES {
        return Err("Invalid suite package import file".to_string());
    }

    if package_path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Suite package import path must not be a symlink".to_string());
    }

    package_path.canonicalize().map_err(|error| error.to_string())
}
```

In the existing `#[cfg(test)] mod tests`, add:

```rust
    #[test]
    fn suite_package_read_path_accepts_existing_zpet_file() {
        let root = create_test_root();
        let package_path = root.join("pet.zpet");
        fs::write(&package_path, b"package").expect("package file should be written");

        let resolved = resolve_suite_package_read_path(
            package_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .expect("valid zpet package should resolve");

        assert_eq!(resolved, package_path.canonicalize().expect("package should canonicalize"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn suite_package_read_path_rejects_invalid_import_targets() {
        let root = create_test_root();
        let missing_extension_path = root.join("pet");
        fs::write(&missing_extension_path, b"package").expect("package file should be written");

        assert!(resolve_suite_package_read_path(
            missing_extension_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .is_err());

        let empty_path = root.join("empty.zpet");
        fs::write(&empty_path, b"").expect("empty package file should be written");
        assert!(resolve_suite_package_read_path(
            empty_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .is_err());

        let outside_file = root.with_file_name("z-pet-outside-import.zpet");
        fs::write(&outside_file, b"outside").expect("outside file should be written");
        let symlink_path = root.join("linked-import.zpet");

        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside_file, &symlink_path)
            .expect("symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(&outside_file, &symlink_path)
            .expect("symlink should be created");

        assert!(resolve_suite_package_read_path(
            symlink_path
                .to_str()
                .expect("test path should be valid unicode"),
        )
        .is_err());

        let _ = fs::remove_file(outside_file);
        let _ = fs::remove_dir_all(root);
    }
```

Also register the command in the `tauri::generate_handler!` list:

```rust
            resolve_app_data_asset_file_path,
            write_suite_package_file,
            read_suite_package_file
```

- [ ] **Step 5: Run capability and Rust validation tests**

Run: `npx vitest run src/tauri-capabilities.test.ts`

Expected: PASS.

Run: `cargo test --manifest-path src-tauri/Cargo.toml`

Expected: PASS.

- [ ] **Step 6: Commit native support changes if committing is requested**

If the user explicitly requested commits, run:

```bash
git add src-tauri/src/lib.rs src-tauri/capabilities/default.json src/tauri-capabilities.test.ts
git commit -m "feat: allow reading pet suite packages"
```

## Task 3: Wire Import Into the Control Console

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write failing console import tests**

Add these tests near the existing suite export tests in `src/pet-console-app.test.ts`:

```ts
	it("imports a pet suite from the suite panel without switching the active suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const importSuitePackage = vi.fn(async (preferences) => ({
			status: "imported" as const,
			preferences: {
				...preferences,
				suiteLibrary: {
					...preferences.suiteLibrary,
					suites: [
						...preferences.suiteLibrary.suites,
						{
							id: "suite-imported",
							name: "导入的桌宠",
							restConfig: DEFAULT_PET_REST_CONFIG,
							appearanceSources: {},
							appearanceRefs: {},
							actionEditorActionGroupSettings: {},
							createdActionGroups: [],
						},
					],
				},
			},
		}));

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		const importButton = root.querySelector<HTMLButtonElement>("[data-suite-import]");
		if (!importButton) {
			throw new Error("Expected suite import button to mount");
		}

		importButton.click();
		await Promise.resolve();
		await Promise.resolve();

		const persistedPreferences = loadPetPreferences(storage);
		expect(importSuitePackage).toHaveBeenCalledWith(
			expect.objectContaining({
				suiteLibrary: expect.objectContaining({ activeSuiteId: "default-suite" }),
			}),
		);
		expect(persistedPreferences.suiteLibrary.activeSuiteId).toBe("default-suite");
		expect(root.querySelector('[data-suite-card="suite-imported"]')).not.toBeNull();
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "套组已导入",
			message: "已导入套组，当前桌宠未切换。",
			tone: "success",
		});
	});

	it("does not show an error when suite package import is cancelled", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const importSuitePackage = vi.fn(async () => ({ status: "cancelled" as const }));

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await Promise.resolve();
		await Promise.resolve();

		expect(toastControllerShowMock).not.toHaveBeenCalledWith(
			expect.objectContaining({ title: "导入失败" }),
		);
	});

	it("reports suite package import failure without switching the active suite", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		const importSuitePackage = vi.fn(async () => ({ status: "failed" as const }));

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		root.querySelector<HTMLButtonElement>("[data-suite-import]")?.click();
		await Promise.resolve();
		await Promise.resolve();

		expect(loadPetPreferences(storage).suiteLibrary.activeSuiteId).toBe("default-suite");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "导入失败",
			message: "导入套组失败，请确认文件完整后重试。",
		});
	});

	it("prevents duplicate suite imports while one import is pending", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		let resolveImport: ((value: { status: "cancelled" }) => void) | null = null;
		const importSuitePackage = vi.fn(
			() =>
				new Promise<{ status: "cancelled" }>((resolve) => {
					resolveImport = resolve;
				}),
		);

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			suitePackageImporter: { importSuitePackage },
		});
		openSuitePanel(root);

		const importButton = root.querySelector<HTMLButtonElement>("[data-suite-import]");
		if (!importButton) {
			throw new Error("Expected suite import button to mount");
		}

		importButton.click();
		importButton.click();

		expect(importSuitePackage).toHaveBeenCalledTimes(1);
		expect(importButton.disabled).toBe(true);

		resolveImport?.({ status: "cancelled" });
		await Promise.resolve();
		await Promise.resolve();

		expect(importButton.disabled).toBe(false);
	});
```

- [ ] **Step 2: Run the focused console tests to verify they fail**

Run: `npx vitest run src/pet-console-app.test.ts -t "suite package import|imports a pet suite|duplicate suite imports|import is cancelled|import failure"`

Expected: FAIL because `suitePackageImporter`, `data-suite-import`, and import handling do not exist yet.

- [ ] **Step 3: Add imports and console importer types**

At the top of `src/pet-console-app.ts`, add:

```ts
import { importPetSuitePackageArchive } from "./pet-suite-package-import";
import { openPetSuitePackageArchive } from "./pet-suite-package-open";
```

Extend `MountPetConsoleAppOptions`:

```ts
interface MountPetConsoleAppOptions {
	appearance: PetAppearanceConfig;
	storage?: Storage;
	bundledGalleryItems?: readonly BundledSystemGalleryItem[];
	suitePackageExporter?: PetSuitePackageExporter;
	suitePackageImporter?: PetSuitePackageImporter;
	installedAssetRegistry?: InstalledAssetRegistry;
}
```

Add import result types near the export result types:

```ts
type PetSuitePackageImportResult =
	| { status: "imported"; preferences: PetPreferences }
	| { status: "cancelled" }
	| { status: "failed" };

interface PetSuitePackageImporter {
	importSuitePackage(preferences: PetPreferences): Promise<PetSuitePackageImportResult>;
}
```

- [ ] **Step 4: Render the import button**

In `renderPetSuitePanel()`, replace the actions block with:

```ts
				<div class="pet-console-suite-hero__actions">
					<span class="pet-console-suite-hero__status">当前使用</span>
					<button class="pet-console-button pet-console-button--ghost" type="button" data-suite-import>导入套组</button>
					<button class="pet-console-button pet-console-button--primary" type="button" data-suite-export>导出套组</button>
				</div>
```

- [ ] **Step 5: Add the default importer**

Below `createDefaultSuitePackageExporter()`, add:

```ts
function createDefaultSuitePackageImporter(): PetSuitePackageImporter {
	const driver = createTauriAppDataAssetStoreDriver();

	return {
		async importSuitePackage(preferences) {
			const openedPackage = await openPetSuitePackageArchive();
			if (!openedPackage) {
				return { status: "cancelled" };
			}

			const importedPreferences = await importPetSuitePackageArchive(
				preferences,
				openedPackage.bytes,
				driver,
				{ packageId: openedPackage.packageId },
			);

			return importedPreferences
				? { status: "imported", preferences: importedPreferences }
				: { status: "failed" };
		},
	};
}
```

- [ ] **Step 6: Wire the option and import state in `mountPetConsoleApp()`**

Change the function parameter destructuring:

```ts
export function mountPetConsoleApp(
	root: HTMLElement,
	{ appearance, storage, bundledGalleryItems = [], suitePackageExporter = createDefaultSuitePackageExporter(), suitePackageImporter = createDefaultSuitePackageImporter(), installedAssetRegistry }: MountPetConsoleAppOptions,
): () => void {
```

Add state next to `isExportingSuitePackage`:

```ts
	let isImportingSuitePackage = false;
```

- [ ] **Step 7: Add click handling for import**

In the `activeSection === "suite"` block, query the import button and require it:

```ts
			const importAction = root.querySelector<HTMLButtonElement>(
				"[data-suite-import]",
			);

			if (!suitePanel || !exportAction || !importAction) {
				throw new Error("Console pet suite controls failed to mount");
			}
```

Add this listener before the export listener:

```ts
			importAction.addEventListener("click", async () => {
				if (isImportingSuitePackage) {
					return;
				}

				isImportingSuitePackage = true;
				importAction.disabled = true;

				try {
					const importResult = await suitePackageImporter.importSuitePackage(preferences);
					if (importResult.status === "cancelled") {
						return;
					}

					if (importResult.status === "failed") {
						toastController.show({
							title: "导入失败",
							message: "导入套组失败，请确认文件完整后重试。",
						});
						return;
					}

					applyLocalPreferenceUpdate(() => preferencesService.replacePreferences(importResult.preferences));
					resetActionEditorPickerState();
					openGalleryMenuId = null;
					syncMarkup();
					toastController.show({
						title: "套组已导入",
						message: "已导入套组，当前桌宠未切换。",
						tone: "success",
					});
				} catch {
					toastController.show({
						title: "导入失败",
						message: "导入套组失败，请确认文件完整后重试。",
					});
				} finally {
					isImportingSuitePackage = false;
					if (root.contains(importAction)) {
						importAction.disabled = false;
					}
				}
			});
```

If `preferencesService.replacePreferences()` does not exist, add it to `src/pet-preferences-service.ts` with tests before wiring this listener. The method should sanitize, save, and notify exactly like other preference writes:

```ts
replacePreferences(nextPreferences: PetPreferences): PetPreferences {
	preferences = sanitizePetPreferences(nextPreferences);
	savePetPreferences(storage, preferences);
	notifySubscribers();
	return preferences;
}
```

- [ ] **Step 8: Run the focused console import tests**

Run: `npx vitest run src/pet-console-app.test.ts -t "imports a pet suite|duplicate suite imports|import is cancelled|import failure"`

Expected: PASS.

- [ ] **Step 9: Run all console app tests**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS.

- [ ] **Step 10: Commit console wiring if committing is requested**

If the user explicitly requested commits, run:

```bash
git add src/pet-console-app.ts src/pet-console-app.test.ts src/pet-preferences-service.ts src/pet-preferences-service.test.ts
git commit -m "feat: import pet suites from console"
```

## Task 4: Final Verification

**Files:**
- Verify all modified files.

- [ ] **Step 1: Run targeted import/export tests**

Run:

```bash
npx vitest run src/pet-suite-package-open.test.ts src/pet-suite-package-import.test.ts src/pet-suite-package-save.test.ts src/pet-console-app.test.ts src/tauri-capabilities.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run TypeScript build**

Run: `npm run build`

Expected: PASS; this runs `tsc && vite build`.

- [ ] **Step 3: Run Rust tests**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`

Expected: PASS.

- [ ] **Step 4: Run full frontend test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 5: Commit verification-ready changes if committing is requested**

If the user explicitly requested commits and previous task commits were not made, run:

```bash
git add src/pet-suite-package-open.ts src/pet-suite-package-open.test.ts src-tauri/src/lib.rs src-tauri/capabilities/default.json src/tauri-capabilities.test.ts src/pet-console-app.ts src/pet-console-app.test.ts src/pet-preferences-service.ts src/pet-preferences-service.test.ts docs/superpowers/specs/2026-04-27-pet-suite-import-design.md docs/superpowers/plans/2026-04-27-pet-suite-import.md
git commit -m "feat: import desktop pet suites"
```

## Self-Review

- Spec coverage: The plan covers console entry, native file selection/read, package pipeline reuse, active-suite preservation, success/cancel/failure feedback, Tauri capability changes, and tests.
- Placeholder scan: No `TBD`, `TODO`, “implement later”, or unspecified “add tests” steps remain. Each code-changing step includes concrete code or exact expected edits.
- Type consistency: The plan consistently uses `PetSuitePackageImporter`, `PetSuitePackageImportResult`, `openPetSuitePackageArchive()`, `importPetSuitePackageArchive()`, and `data-suite-import` across tests and implementation.
