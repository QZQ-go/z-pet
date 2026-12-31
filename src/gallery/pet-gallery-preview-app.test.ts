// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCurrentWindow } from '@tauri-apps/api/window';
import * as runtimeEnvironment from '../shell/runtime-environment';
import {
	mountPetGalleryPreviewApp,
	PET_GALLERY_PREVIEW_STORAGE_KEY,
} from './pet-gallery-preview-app';
import { seedSandboxPreferences, flushMicrotasks } from '../pet-app/test-helpers';
import { decodePreferencesEnvelope, encodePreferencesEnvelope } from '../state/pet-preferences-envelope';
import { PREFERENCES_SANDBOX_STORAGE_KEY } from '../state/pet-preferences-sandbox-keys';
import type { PetPreferences } from '../state/pet-preferences-types';
import { createEditablePetPreferences } from '../state/editable-pet-test-fixture';
import { setActiveSuiteInPreferences } from '../state/pet-preferences-service-state';

vi.mock('@tauri-apps/api/window', async (importOriginal) => ({
	...await importOriginal<typeof import('@tauri-apps/api/window')>(),
	getCurrentWindow: vi.fn(),
}));

function createStorageStub(): Storage {
	const map = new Map<string, string>();

	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

type GalleryDetailPayloadOverrides = Partial<{
	suiteId: string;
	itemId: string | null;
	src: string;
	title: string;
	fallbackTitle: string;
	originalImageName: string;
	editable: boolean;
	sequence: {
		itemId: string | null;
		src: string;
		title: string;
		fallbackTitle: string;
		originalImageName: string;
		editable: boolean;
	}[];
}>;

function seedDetailPayload(storage: Storage, overrides: GalleryDetailPayloadOverrides = {}): void {
	storage.setItem(
		PET_GALLERY_PREVIEW_STORAGE_KEY,
		JSON.stringify({
			suiteId: 'user-suite',
			itemId: 'gallery-1',
			src: '/idle.webp',
			title: 'Quiet idle',
			fallbackTitle: 'Quiet idle',
			originalImageName: 'quiet-idle.png',
			editable: true,
			...overrides,
		}),
	);
}

async function seedPreferences(storage: Storage, theme: 'light' | 'dark' = 'light'): Promise<void> {
	const preferences = createEditablePetPreferences({
		galleryItems: [
			{
				id: 'gallery-1',
				name: 'Quiet idle',
				originalImageName: 'quiet-idle.png',
				userImageName: '安静待机',
				src: '/idle.webp',
			},
			{
				id: 'gallery-2',
				name: 'Working',
				originalImageName: 'working.png',
				userImageName: '工作状态',
				src: '/working.webp',
			},
			{
				id: 'gallery-3',
				name: 'Resting',
				originalImageName: 'resting.png',
				userImageName: '休息状态',
				src: '/rest.webp',
			},
		],
	});
	await seedSandboxPreferences(storage, { ...preferences, themePreference: theme });
}

function readSandboxPreferences(storage: Storage): PetPreferences {
	const raw = storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical);

	if (!raw) {
		throw new Error('Expected sandbox canonical envelope to exist');
	}

	const decoded = decodePreferencesEnvelope(raw);

	if (decoded.status !== 'ok') {
		throw new Error(`Expected valid sandbox envelope, got ${decoded.status}`);
	}

	return decoded.envelope.preferences;
}

/** 模拟另一窗口提交：推进 sandbox canonical 并派发 storage 事件。 */
function commitFromAnotherWindow(storage: Storage, mutate: (preferences: PetPreferences) => PetPreferences): void {
	const raw = storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical);

	if (!raw) {
		throw new Error('Expected sandbox canonical envelope to exist');
	}

	const decoded = decodePreferencesEnvelope(raw);

	if (decoded.status !== 'ok') {
		throw new Error(`Expected valid sandbox envelope, got ${decoded.status}`);
	}

	const envelope = decoded.envelope;
	const nextRaw = encodePreferencesEnvelope({
		...envelope,
		revision: envelope.revision + 1,
		revisionWatermark: Math.max(envelope.revisionWatermark ?? envelope.revision, envelope.revision + 1),
		updatedAt: '2026-09-22T00:00:00Z',
		preferences: mutate(envelope.preferences),
	});

	storage.setItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical, nextRaw);
	window.dispatchEvent(
		new StorageEvent('storage', {
			key: PREFERENCES_SANDBOX_STORAGE_KEY.canonical,
			newValue: nextRaw,
		}),
	);
}

function getPreviewImage(root: HTMLElement): HTMLImageElement {
	const image = root.querySelector<HTMLImageElement>('[data-gallery-preview-window-image]');

	if (!image) {
		throw new Error('Expected gallery preview image to mount');
	}

	return image;
}

function getPreviewStage(root: HTMLElement): HTMLElement {
	const stage = root.querySelector<HTMLElement>('[data-gallery-preview-window-stage]');

	if (!stage) {
		throw new Error('Expected gallery preview stage to mount');
	}

	return stage;
}

function getDisplayName(root: HTMLElement): HTMLElement {
	const element = root.querySelector<HTMLElement>('[data-gallery-detail-display-name]');

	if (!element) {
		throw new Error('Expected gallery detail display name to mount');
	}

	return element;
}

function getNameInput(root: HTMLElement): HTMLInputElement {
	const input = root.querySelector<HTMLInputElement>('[data-gallery-detail-name-input]');

	if (!input) {
		throw new Error('Expected gallery detail name input to mount');
	}

	return input;
}

const GALLERY_BROWSE_SEQUENCE = [
	{
		itemId: 'gallery-1',
		src: '/idle.webp',
		title: '安静待机',
		fallbackTitle: 'Quiet idle',
		originalImageName: 'quiet-idle.png',
		editable: true,
	},
	{
		itemId: 'gallery-2',
		src: '/working.webp',
		title: '工作状态',
		fallbackTitle: 'Working',
		originalImageName: 'working.png',
		editable: true,
	},
	{
		itemId: 'gallery-3',
		src: '/rest.webp',
		title: '休息状态',
		fallbackTitle: 'Resting',
		originalImageName: 'resting.png',
		editable: true,
	},
];

function getNavButton(root: HTMLElement, direction: 'previous' | 'next'): HTMLButtonElement {
	const button = root.querySelector<HTMLButtonElement>(
		`[data-gallery-preview-nav="${direction}"]`,
	);

	if (!button) {
		throw new Error(`Expected gallery preview ${direction} control to mount`);
	}

	return button;
}

function getPositionLabel(root: HTMLElement): HTMLElement {
	const label = root.querySelector<HTMLElement>('[data-gallery-preview-position]');

	if (!label) {
		throw new Error('Expected gallery preview position label to mount');
	}

	return label;
}

function pressArrow(key: 'ArrowLeft' | 'ArrowRight', target: EventTarget = window): KeyboardEvent {
	const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

	target.dispatchEvent(event);
	return event;
}

async function mountDetailWindow(
	payloadOverrides: GalleryDetailPayloadOverrides = {},
): Promise<{ root: HTMLElement; cleanup: () => void; storage: Storage }> {
	const storage = createStorageStub();
	vi.stubGlobal('localStorage', storage);
	seedDetailPayload(storage, payloadOverrides);
	await seedPreferences(storage);
	window.history.replaceState({}, '', 'http://localhost:3000/?view=gallery-preview');

	const root = document.createElement('div');
	// 挂进 document：focus / activeElement 行为只有在真实文档树里才成立。
	document.body.appendChild(root);
	const unmount = await mountPetGalleryPreviewApp(root);

	return {
		root,
		cleanup: () => {
			unmount();
			root.remove();
		},
		storage,
	};
}

describe('pet-gallery-preview-app', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		window.history.replaceState({}, '', 'http://localhost:3000/');
	});

	it('renders a dedicated detail window with preview-left and inspector-right sections in default read mode', async () => {
		const { root, cleanup } = await mountDetailWindow();

		expect(root.querySelector('[data-gallery-detail-window]')).not.toBeNull();
		expect(root.querySelector('[data-gallery-detail-preview-pane]')).not.toBeNull();
		expect(root.querySelector('[data-gallery-detail-inspector-pane]')).not.toBeNull();
		expect(getPreviewImage(root).getAttribute('src')).toBe('/idle.webp');
		expect(getPreviewImage(root).getAttribute('alt')).toBe('安静待机');
		expect(getDisplayName(root).textContent).toContain('安静待机');
		expect(root.textContent).toContain('基本信息');
		expect(root.textContent).toContain('原始名称');
		expect(root.textContent).toContain('分辨率');
		expect(root.textContent).toContain('文件类型');
		expect(root.textContent).toContain('文件大小');
		const editAction = root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]');
		expect(editAction?.textContent).toContain('编辑');
		// 真实接线：页头操作直接复用共享 ghost button，不在页面复制按钮外观。
		expect(editAction?.classList.contains('pet-ui-button')).toBe(true);
		expect(editAction?.classList.contains('pet-ui-button--ghost')).toBe(true);
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-action="cancel"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-name-input]')).toBeNull();

		cleanup();
	});

	it('applies the committed theme preference and stops following it after cleanup', async () => {
		const storage = createStorageStub();
		vi.stubGlobal('localStorage', storage);
		seedDetailPayload(storage);
		await seedPreferences(storage, 'dark');
		window.history.replaceState({}, '', 'http://localhost:3000/?view=gallery-preview');

		const root = document.createElement('div');
		const cleanup = await mountPetGalleryPreviewApp(root);

		expect(document.documentElement.dataset.petTheme).toBe('dark');

		commitFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			themePreference: 'light',
		}));
		await vi.waitFor(() => {
			expect(document.documentElement.dataset.petTheme).toBe('light');
		});

		cleanup();
		commitFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			themePreference: 'dark',
		}));
		await flushMicrotasks(4);
		expect(document.documentElement.dataset.petTheme).toBe('light');
		delete document.documentElement.dataset.petTheme;
	});

	it('enters edit mode, saves the edited display name, and persists it to the canonical envelope', async () => {
		const { root, cleanup, storage } = await mountDetailWindow();

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();

		const input = getNameInput(root);
		// 真实接线：输入复用共享 pet-ui-text-input 外观，页面类只保留几何密度。
		expect(input.classList.contains('pet-ui-text-input')).toBe(true);
		expect(input.classList.contains('pet-gallery-preview-window__name-input')).toBe(true);
		expect(document.activeElement).toBe(input);
		// 可访问关联：label for 指向输入 id，屏幕阅读器可读出「显示名称」。
		const fieldLabel = root.querySelector<HTMLLabelElement>(
			'.pet-gallery-preview-window__field-label[for="pet-gallery-detail-name-input"]',
		);
		expect(fieldLabel?.textContent).toBe('显示名称');
		expect(document.getElementById('pet-gallery-detail-name-input')).toBe(input);
		const saveButton = root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]');
		expect(saveButton?.classList.contains('pet-ui-button--primary')).toBe(true);
		const cancelButton = root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="cancel"]');
		expect(cancelButton?.classList.contains('pet-ui-button--ghost')).toBe(true);

		input.value = '休息室待机';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		saveButton?.click();

		await vi.waitFor(() => {
			expect(getDisplayName(root).textContent).toContain('休息室待机');
		});
		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		// 保存成功退出编辑后，焦点回到新的编辑入口，而不是 body。
		expect(document.activeElement).toBe(
			root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]'),
		);

		const persisted = readSandboxPreferences(storage);
		expect(persisted.galleryItems.find((item) => item.id === 'gallery-1')?.userImageName).toBe(
			'休息室待机',
		);
		// legacy key 不再被写入：种子与桌面消费者都只落 sandbox canonical。
		expect(storage.getItem('z-pet:preferences')).toBeNull();
		expect(readSandboxPreferences(storage).galleryItems.every((item) => item.suiteId === 'user-suite')).toBe(true);

		cleanup();
	});

	it('allows system gallery images to be renamed for search and persists the override separately', async () => {
		const storage = createStorageStub();
		vi.stubGlobal('localStorage', storage);
		seedDetailPayload(storage, {
			itemId: 'idle',
			title: '待机默认',
			fallbackTitle: '待机默认',
			originalImageName: 'pet-idle.webp',
			editable: true,
		});
		await seedPreferences(storage);
		window.history.replaceState({}, '', 'http://localhost:3000/?view=gallery-preview');

		const root = document.createElement('div');
		const cleanup = await mountPetGalleryPreviewApp(root);

		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();
		const input = getNameInput(root);
		input.value = '默认待机姿势';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]')?.click();

		await vi.waitFor(() => {
			expect(getDisplayName(root).textContent).toContain('默认待机姿势');
		});

		const persisted = readSandboxPreferences(storage);
		expect(persisted.gallerySystemItemNames).toEqual({
			idle: '默认待机姿势',
		});
		expect(persisted.galleryItems.find((item) => item.id === 'gallery-1')?.userImageName).toBe('安静待机');

		cleanup();
	});

	it('keeps locked payloads read-only without rendering rename affordances', async () => {
		const { root, cleanup } = await mountDetailWindow({ editable: false });

		expect(root.querySelector('[data-gallery-detail-action="edit"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-action="cancel"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-name-input]')).toBeNull();
		expect(getDisplayName(root).textContent).toContain('安静待机');
		expect(root.querySelector('.pet-gallery-preview-window__actions')?.textContent?.trim()).toBe('');

		cleanup();
	});

	it('rejects a stale or forged editable payload for the built-in gallery, including sequence navigation', async () => {
		const { root, cleanup, storage } = await mountDetailWindow({
			suiteId: 'default-suite', editable: true, sequence: GALLERY_BROWSE_SEQUENCE,
		});
		expect(root.querySelector('[data-gallery-detail-action="edit"]')).toBeNull();
		pressArrow('ArrowRight');
		expect(getPositionLabel(root).textContent).toBe('2 / 3');
		expect(root.querySelector('[data-gallery-detail-action="edit"]')).toBeNull();
		expect(JSON.parse(storage.getItem(PET_GALLERY_PREVIEW_STORAGE_KEY)!)).toMatchObject({ suiteId: 'default-suite' });
		cleanup();
	});

	it('cancels a draft when another window switches to the built-in pet and ignores the old save action', async () => {
		const { root, cleanup, storage } = await mountDetailWindow();
		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')!.click();
		const input = getNameInput(root);
		input.value = '过期草稿';
		input.dispatchEvent(new Event('input'));
		const staleSave = root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]')!;
		commitFromAnotherWindow(storage, (preferences) => setActiveSuiteInPreferences(preferences, 'default-suite'));
		await vi.waitFor(() => expect(root.querySelector('[data-gallery-detail-name-input]')).toBeNull());
		const canonical = storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical);
		staleSave.click();
		window.dispatchEvent(new StorageEvent('storage', {
			key: PET_GALLERY_PREVIEW_STORAGE_KEY,
			newValue: JSON.stringify({ ...GALLERY_BROWSE_SEQUENCE[0], suiteId: 'default-suite', editable: true }),
		}));
		await flushMicrotasks(6);
		expect(root.querySelector('[data-gallery-detail-action="edit"]')).toBeNull();
		expect(storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical)).toBe(canonical);
		cleanup();
	});

	it('keeps long English original filenames fully rendered in the metadata rows', async () => {
		const longName = 'a-really-long-english-image-filename-from-batch-export-001.png';
		// itemId 为空：不与快照中的图库项交叉覆盖，载荷文件名即为展示值。
		const { root, cleanup } = await mountDetailWindow({ itemId: null, originalImageName: longName });

		const rows = Array.from(root.querySelectorAll('.pet-gallery-preview-window__metadata-row'));
		const originalNameRow = rows.find((row) => row.querySelector('dt')?.textContent === '原始名称');
		expect(originalNameRow?.querySelector('dd')?.textContent).toBe(longName);
		// 文件类型从长文件名推导，不因长度截断而丢失。
		expect(root.textContent).toContain('PNG');

		cleanup();
	});

	it('cancels local edits without mutating persisted gallery preferences', async () => {
		const { root, cleanup, storage } = await mountDetailWindow();

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();

		const input = getNameInput(root);
		input.value = '不会保存';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="cancel"]')?.click();

		expect(getDisplayName(root).textContent).toContain('安静待机');
		expect(
			readSandboxPreferences(storage).galleryItems.find((item) => item.id === 'gallery-1')?.userImageName,
		).toBe('安静待机');
		// 取消编辑后焦点恢复到新的编辑入口。
		expect(document.activeElement).toBe(
			root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]'),
		);

		cleanup();
	});

	it.each(['browser', 'desktop'] as const)('cancels edit mode on Escape before closing the %s window', async (runtime) => {
		const { root, cleanup } = await mountDetailWindow();
		const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => undefined);
		const nativeClose = vi.fn(async () => {});
		vi.mocked(getCurrentWindow).mockReturnValue({ close: nativeClose } as unknown as ReturnType<typeof getCurrentWindow>);
		vi.spyOn(runtimeEnvironment, 'isTauriRuntime').mockReturnValue(runtime === 'desktop');

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();
		const input = getNameInput(root);
		input.value = '不会保存';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

		expect(closeSpy).not.toHaveBeenCalled();
		expect(nativeClose).not.toHaveBeenCalled();
		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-action="cancel"]')).toBeNull();
		expect(getDisplayName(root).textContent).toContain('安静待机');
		// Escape 取消编辑同样恢复编辑入口焦点。
		expect(document.activeElement).toBe(
			root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]'),
		);

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

		if (runtime === 'desktop') {
			expect(nativeClose).toHaveBeenCalledOnce();
			expect(closeSpy).not.toHaveBeenCalled();
		} else {
			expect(closeSpy).toHaveBeenCalledOnce();
			expect(nativeClose).not.toHaveBeenCalled();
		}

		cleanup();
		closeSpy.mockClear();
		nativeClose.mockClear();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		expect(closeSpy).not.toHaveBeenCalled();
		expect(nativeClose).not.toHaveBeenCalled();
	});

	it('refreshes the displayed name when another window commits a rename for the same gallery item', async () => {
		const { root, cleanup, storage } = await mountDetailWindow();

		commitFromAnotherWindow(storage, (preferences) => ({
			...preferences,
			galleryItems: preferences.galleryItems.map((item) =>
				item.id === 'gallery-1' ? { ...item, userImageName: '跨窗口更新' } : item,
			),
			suiteLibrary: {
				...preferences.suiteLibrary,
				suites: preferences.suiteLibrary.suites.map((suite) => ({
					...suite,
					galleryItems: suite.galleryItems.map((item) =>
						item.id === 'gallery-1' ? { ...item, userImageName: '跨窗口更新' } : item,
					),
				})),
			},
		}));

		await vi.waitFor(() => {
			expect(getDisplayName(root).textContent).toContain('跨窗口更新');
		});
		expect(getPreviewImage(root).getAttribute('alt')).toBe('跨窗口更新');

		cleanup();
	});

	it('keeps the draft when a save fails instead of showing fake success', async () => {
		const { root, cleanup, storage } = await mountDetailWindow();

		// 另一窗口先推进 revision，使本窗口的保存基于过期快照。
		// 整库恢复类之外的常规命名保存会重算后成功；这里通过损坏 canonical 制造失败。
		const corrupted = '{"schemaVersion":1,';
		storage.setItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical, corrupted);

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();
		const input = getNameInput(root);
		input.value = '保存失败的草稿';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]')?.click();

		await vi.waitFor(() => {
			// 保存失败：仍在编辑态（保存/取消按钮仍在），草稿保留。
			expect(root.querySelector('[data-gallery-detail-action="save"]')).not.toBeNull();
		});
		expect(getNameInput(root).value).toBe('保存失败的草稿');
		expect(getDisplayName(root).textContent).toContain('安静待机');

		cleanup();
	});

	it('does not reclaim focus when the editing flow is cancelled while a save is in flight', async () => {
		const { root, cleanup } = await mountDetailWindow();

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();
		const input = getNameInput(root);
		input.value = '异步竞争命名';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		// 保存进入飞行中（提交 promise 未决）后立刻取消编辑。
		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]')?.click();
		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="cancel"]')?.click();

		await vi.waitFor(() => {
			// 提交最终落库，显示名由订阅追平（重渲染会替换编辑按钮节点）。
			expect(getDisplayName(root).textContent).toContain('异步竞争命名');
		});
		await flushMicrotasks(4);
		// 迟到的保存回包不重绘编辑态、不抢走取消后恢复的编辑入口焦点。
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-name-input]')).toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]'),
		);

		cleanup();
	});

	it('skips the stale save continuation after the window is disposed', async () => {
		const { root, cleanup, storage } = await mountDetailWindow();

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();
		const input = getNameInput(root);
		input.value = '卸载后不应回写';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]')?.click();

		// 窗口卸载后，飞行中的保存不得再重绘或回写预览载荷。
		cleanup();
		root.remove();
		await flushMicrotasks(6);

		const storedPayload = storage.getItem(PET_GALLERY_PREVIEW_STORAGE_KEY);
		expect(storedPayload).not.toBeNull();
		expect(JSON.parse(storedPayload as string).title).toBe('Quiet idle');

		cleanup();
	});

	it('updates the detail window payload from storage writes while keeping zoom and pan behavior', async () => {
		const { root, cleanup } = await mountDetailWindow();

		const image = getPreviewImage(root);
		const stage = getPreviewStage(root);

		stage.dispatchEvent(
			new WheelEvent('wheel', {
				deltaY: -120,
				bubbles: true,
				cancelable: true,
			}),
		);

		expect(stage.style.cursor).toBe('grab');
		expect(image.style.transform).toContain('scale(1.1)');

		stage.dispatchEvent(
			new MouseEvent('mousedown', {
				button: 0,
				buttons: 1,
				clientX: 120,
				clientY: 90,
				bubbles: true,
			}),
		);
		window.dispatchEvent(
			new MouseEvent('mousemove', {
				buttons: 1,
				clientX: 152,
				clientY: 114,
				bubbles: true,
			}),
		);
		window.dispatchEvent(
			new MouseEvent('mouseup', {
				button: 0,
				clientX: 152,
				clientY: 114,
				bubbles: true,
			}),
		);

		expect(stage.style.cursor).toBe('grab');
		expect(image.style.transform).toContain('translate(32px, 24px)');

		window.dispatchEvent(
			new StorageEvent('storage', {
				key: PET_GALLERY_PREVIEW_STORAGE_KEY,
				newValue: JSON.stringify({
					itemId: 'gallery-1',
					src: '/working.webp',
					title: '工作状态',
					originalImageName: 'working.webp',
					editable: true,
				}),
			}),
		);

		expect(getPreviewImage(root).getAttribute('src')).toBe('/working.webp');
		expect(getPreviewImage(root).getAttribute('alt')).toBe('工作状态');
		expect(getPreviewImage(root).style.transform).toBe('translate(0px, 0px) scale(1)');
		// 载荷切换后焦点回到缩放舞台，键盘用户不会停留在已重建的旧节点。
		expect(document.activeElement).toBe(stage);

		cleanup();
	});

	it('reads the sandbox canonical seed as the initial snapshot source', async () => {
		const { cleanup, storage } = await mountDetailWindow();

		// mount 直接读取 sandbox canonical 种子，legacy key 不再被自动采集。
		expect(storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical)).not.toBeNull();
		expect(readSandboxPreferences(storage).galleryItems.find((item) => item.id === 'gallery-1')?.userImageName).toBe('安静待机');

		cleanup();
	});

	it('hides the browse controls when the payload carries no gallery sequence', async () => {
		const { root, cleanup } = await mountDetailWindow();

		expect(getNavButton(root, 'previous').hidden).toBe(true);
		expect(getNavButton(root, 'next').hidden).toBe(true);
		expect(getPositionLabel(root).hidden).toBe(true);

		cleanup();
	});

	it('hides the browse controls when the sequence only holds the current image', async () => {
		const { root, cleanup } = await mountDetailWindow({
			sequence: [GALLERY_BROWSE_SEQUENCE[0]!],
		});

		expect(getNavButton(root, 'previous').hidden).toBe(true);
		expect(getNavButton(root, 'next').hidden).toBe(true);
		expect(getPositionLabel(root).hidden).toBe(true);

		cleanup();
	});

	it('moves through the gallery sequence with the arrow keys and resets zoom per image', async () => {
		const { root, cleanup, storage } = await mountDetailWindow({
			...GALLERY_BROWSE_SEQUENCE[1]!,
			sequence: GALLERY_BROWSE_SEQUENCE,
		});
		const image = getPreviewImage(root);
		const stage = getPreviewStage(root);

		expect(getNavButton(root, 'previous').hidden).toBe(false);
		expect(getNavButton(root, 'next').hidden).toBe(false);
		expect(getPositionLabel(root).textContent).toBe('2 / 3');

		stage.dispatchEvent(
			new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }),
		);
		expect(image.style.transform).toContain('scale(1.1)');

		const previousEvent = pressArrow('ArrowLeft');

		expect(previousEvent.defaultPrevented).toBe(true);
		expect(getPreviewImage(root).getAttribute('src')).toBe('/idle.webp');
		expect(getDisplayName(root).textContent).toContain('安静待机');
		expect(getPositionLabel(root).textContent).toBe('1 / 3');
		// 切图后回到 1:1：上一张的缩放/拖动视图不带到新图。
		expect(getPreviewImage(root).style.transform).toBe('translate(0px, 0px) scale(1)');
		expect(getNavButton(root, 'previous').disabled).toBe(true);
		expect(getNavButton(root, 'next').disabled).toBe(false);

		pressArrow('ArrowRight');
		pressArrow('ArrowRight');

		expect(getPreviewImage(root).getAttribute('src')).toBe('/rest.webp');
		expect(getDisplayName(root).textContent).toContain('休息状态');
		expect(getPositionLabel(root).textContent).toBe('3 / 3');
		expect(getNavButton(root, 'next').disabled).toBe(true);
		// 当前图片同步回载荷：重新打开窗口时仍停在用户看到的这一张。
		expect(JSON.parse(storage.getItem(PET_GALLERY_PREVIEW_STORAGE_KEY) ?? '{}')).toMatchObject({
			itemId: 'gallery-3',
			src: '/rest.webp',
			title: '休息状态',
		});

		cleanup();
	});

	it('moves through the gallery sequence with the overlay buttons', async () => {
		const { root, cleanup } = await mountDetailWindow({
			...GALLERY_BROWSE_SEQUENCE[0]!,
			sequence: GALLERY_BROWSE_SEQUENCE,
		});

		expect(getNavButton(root, 'previous').disabled).toBe(true);

		const nextButton = getNavButton(root, 'next');
		nextButton.focus();
		nextButton.click();

		expect(getPreviewImage(root).getAttribute('src')).toBe('/working.webp');
		expect(getPositionLabel(root).textContent).toBe('2 / 3');
		// 鼠标点按钮后焦点留在按钮上，连续点击不打断。
		expect(document.activeElement).toBe(nextButton);

		getNavButton(root, 'previous').click();

		expect(getPreviewImage(root).getAttribute('src')).toBe('/idle.webp');
		expect(getPositionLabel(root).textContent).toBe('1 / 3');

		cleanup();
	});

	it('keeps arrow keys for caret movement while the display name is being edited', async () => {
		const { root, cleanup } = await mountDetailWindow({
			...GALLERY_BROWSE_SEQUENCE[1]!,
			sequence: GALLERY_BROWSE_SEQUENCE,
		});

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();
		const input = getNameInput(root);
		input.value = '工作状态改名';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		const arrowEvent = pressArrow('ArrowRight', input);

		expect(arrowEvent.defaultPrevented).toBe(false);
		expect(getPreviewImage(root).getAttribute('src')).toBe('/working.webp');
		expect(getPositionLabel(root).textContent).toBe('2 / 3');
		expect(getNameInput(root).value).toBe('工作状态改名');

		cleanup();
	});

	it('disables browsing while a name draft is open and restores it after cancelling', async () => {
		const { root, cleanup } = await mountDetailWindow({
			...GALLERY_BROWSE_SEQUENCE[1]!,
			sequence: GALLERY_BROWSE_SEQUENCE,
		});

		expect(getNavButton(root, 'previous').disabled).toBe(false);
		expect(getNavButton(root, 'next').disabled).toBe(false);

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();

		// 编辑中仍显示位置关系，但两侧都不可点：未保存的草稿不会被静默丢掉。
		expect(getNavButton(root, 'previous').hidden).toBe(false);
		expect(getNavButton(root, 'previous').disabled).toBe(true);
		expect(getNavButton(root, 'next').disabled).toBe(true);
		expect(getPositionLabel(root).textContent).toBe('2 / 3');

		getNavButton(root, 'next').click();
		expect(getPreviewImage(root).getAttribute('src')).toBe('/working.webp');

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="cancel"]')?.click();

		expect(getNavButton(root, 'next').disabled).toBe(false);
		getNavButton(root, 'next').click();
		expect(getPreviewImage(root).getAttribute('src')).toBe('/rest.webp');

		cleanup();
	});
});
