// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	mountPetGalleryPreviewApp,
	PET_GALLERY_PREVIEW_STORAGE_KEY,
} from './pet-gallery-preview-app';
import { seedSandboxPreferences, flushMicrotasks } from '../pet-app/test-helpers';
import { decodePreferencesEnvelope, encodePreferencesEnvelope } from '../state/pet-preferences-envelope';
import { PREFERENCES_SANDBOX_STORAGE_KEY } from '../state/pet-preferences-sandbox-keys';
import type { PetPreferences } from '../state/pet-preferences-types';
import { DEFAULT_PET_REST_CONFIG } from '../runtime/pet-runtime-contract';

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

function seedDetailPayload(storage: Storage, overrides: Partial<{
	itemId: string | null;
	src: string;
	title: string;
	fallbackTitle: string;
	originalImageName: string;
	editable: boolean;
}> = {}): void {
	storage.setItem(
		PET_GALLERY_PREVIEW_STORAGE_KEY,
		JSON.stringify({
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
	await seedSandboxPreferences(storage, {
		petScale: 1,
		restConfig: DEFAULT_PET_REST_CONFIG,
		appearanceSources: {},
		actionEditorActionGroupSettings: {},
		galleryItems: [
			{
				id: 'gallery-1',
				name: 'Quiet idle',
				originalImageName: 'quiet-idle.png',
				userImageName: '安静待机',
				src: '/idle.webp',
			},
		],
		gallerySystemItemNames: {},
		dividerPercent: 50,
		themePreference: theme,
	});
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

async function mountDetailWindow(): Promise<{ root: HTMLElement; cleanup: () => void; storage: Storage }> {
	const storage = createStorageStub();
	vi.stubGlobal('localStorage', storage);
	seedDetailPayload(storage);
	await seedPreferences(storage);
	window.history.replaceState({}, '', 'http://localhost:3000/?view=gallery-preview');

	const root = document.createElement('div');
	const cleanup = await mountPetGalleryPreviewApp(root);

	return { root, cleanup, storage };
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
		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-action="cancel"]')).toBeNull();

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
		input.value = '休息室待机';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="save"]')?.click();

		await vi.waitFor(() => {
			expect(getDisplayName(root).textContent).toContain('休息室待机');
		});
		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();

		const persisted = readSandboxPreferences(storage);
		expect(persisted.galleryItems.find((item) => item.id === 'gallery-1')?.userImageName).toBe(
			'休息室待机',
		);
		// legacy key 不再被写入：种子与桌面消费者都只落 sandbox canonical。
		expect(storage.getItem('z-pet:preferences')).toBeNull();
		expect(readSandboxPreferences(storage).galleryItems.every((item) => item.suiteId === 'default-suite')).toBe(true);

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
		seedPreferences(storage);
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

		cleanup();
	});

	it('cancels edit mode on Escape before closing the window', async () => {
		const { root, cleanup } = await mountDetailWindow();
		const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => undefined);

		root.querySelector<HTMLButtonElement>('[data-gallery-detail-action="edit"]')?.click();
		const input = getNameInput(root);
		input.value = '不会保存';
		input.dispatchEvent(new Event('input', { bubbles: true }));

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

		expect(closeSpy).not.toHaveBeenCalled();
		expect(root.querySelector('[data-gallery-detail-action="edit"]')?.textContent).toContain('编辑');
		expect(root.querySelector('[data-gallery-detail-action="save"]')).toBeNull();
		expect(root.querySelector('[data-gallery-detail-action="cancel"]')).toBeNull();
		expect(getDisplayName(root).textContent).toContain('安静待机');

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

		expect(closeSpy).toHaveBeenCalledOnce();

		cleanup();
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

		cleanup();
	});

	it('reads the sandbox canonical seed as the initial snapshot source', async () => {
		const { cleanup, storage } = await mountDetailWindow();

		// mount 直接读取 sandbox canonical 种子，legacy key 不再被自动采集。
		expect(storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical)).not.toBeNull();
		expect(readSandboxPreferences(storage).galleryItems.find((item) => item.id === 'gallery-1')?.userImageName).toBe('安静待机');

		cleanup();
	});
});
