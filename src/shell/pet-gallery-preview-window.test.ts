// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';

interface MockImageDimensions {
	width: number;
	height: number;
}

interface GalleryDetailWindowOptions {
	suiteId?: string;
	itemId: string | null;
	src: string;
	title: string;
	fallbackTitle: string;
	originalImageName: string;
	editable: boolean;
	sequence?: readonly {
		itemId: string | null;
		src: string;
		title: string;
		fallbackTitle: string;
		originalImageName: string;
		editable: boolean;
	}[];
}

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

const {
	getByLabelMock,
	imageDimensionsBySrc,
	setFocusMock,
	setMinSizeMock,
	setSizeMock,
	showMock,
	webviewWindowConstructorMock,
} = vi.hoisted(() => ({
	getByLabelMock: vi.fn(),
	imageDimensionsBySrc: new Map<string, MockImageDimensions>(),
	setFocusMock: vi.fn(async () => undefined),
	setMinSizeMock: vi.fn(async (_size: unknown) => undefined),
	setSizeMock: vi.fn(async (_size: unknown) => undefined),
	showMock: vi.fn(async () => undefined),
	webviewWindowConstructorMock: vi.fn(),
}));

class MockImage {
	onload: ((event: Event) => void) | null = null;
	onerror: ((event: Event) => void) | null = null;
	naturalWidth = 0;
	naturalHeight = 0;
	width = 0;
	height = 0;
	#src = '';

	get src(): string {
		return this.#src;
	}

	set src(value: string) {
		this.#src = value;
		const dimensions = imageDimensionsBySrc.get(value);

		void Promise.resolve().then(() => {
			if (dimensions) {
				this.naturalWidth = dimensions.width;
				this.naturalHeight = dimensions.height;
				this.width = dimensions.width;
				this.height = dimensions.height;
				this.onload?.(new Event('load'));
				return;
			}

			this.onerror?.(new Event('error'));
		});
	}
}

vi.mock('@tauri-apps/api/webviewWindow', () => ({
	WebviewWindow: class MockWebviewWindow {
		static getByLabel = getByLabelMock;
		once = vi.fn();

		constructor(label: string, options: unknown) {
			webviewWindowConstructorMock(label, options);
		}
	},
}));

import {
	openPetGalleryPreviewWindow,
	PET_GALLERY_PREVIEW_STORAGE_KEY,
	PET_GALLERY_PREVIEW_WINDOW_LABEL,
} from './pet-gallery-preview-window';

function openGalleryDetailWindow(options: GalleryDetailWindowOptions): Promise<void> {
	return (openPetGalleryPreviewWindow as (options: GalleryDetailWindowOptions) => Promise<void>)(options);
}

	describe('pet-gallery-preview-window', () => {
	beforeEach(() => {
		vi.stubGlobal('localStorage', createStorageStub());
		vi.stubGlobal('Image', MockImage as unknown as typeof Image);
		imageDimensionsBySrc.clear();
		vi.resetAllMocks();
		document.body.innerHTML = '<div id="app" data-os="other"></div>';
		window.history.replaceState({}, '', 'http://localhost:3000/?view=console&section=gallery');
	});

	it.each(['windows', 'mac'] as const)('uses the %s gallery frame without introducing a macOS overlay', async (os) => {
		document.querySelector<HTMLElement>('#app')!.dataset.os = os;
		getByLabelMock.mockResolvedValue(null);
		await openGalleryDetailWindow({
			itemId: 'idle', src: '/idle.webp', title: '待机默认', fallbackTitle: '待机默认',
			originalImageName: 'idle.webp', editable: true,
		});
		const options = webviewWindowConstructorMock.mock.calls[0][1];
		expect(options.decorations).toBe(os !== 'windows');
		if (os === 'windows') expect(options.shadow).toBe(true);
		expect(options).not.toHaveProperty('titleBarStyle');
		expect(options).not.toHaveProperty('hiddenTitle');
		expect(options).not.toHaveProperty('trafficLightPosition');
	});

	it('focuses an existing preview window, updates its payload, and resizes it to portrait bounds', async () => {
		imageDimensionsBySrc.set('/portrait.webp', {
			width: 900,
			height: 1200,
		});

		getByLabelMock.mockResolvedValue({
			show: showMock,
			setFocus: setFocusMock,
			setMinSize: setMinSizeMock,
			setSize: setSizeMock,
		});

		await openGalleryDetailWindow({
			itemId: 'gallery-portrait',
			src: '/portrait.webp',
			title: '竖图默认',
			fallbackTitle: '竖图默认',
			originalImageName: 'portrait.webp',
			editable: true,
		});

		expect(getByLabelMock).toHaveBeenCalledWith(PET_GALLERY_PREVIEW_WINDOW_LABEL);
		expect(setMinSizeMock).toHaveBeenCalledOnce();
		expect(setMinSizeMock.mock.calls[0]?.[0]).toMatchObject({
			type: 'Logical',
			width: 752,
			height: 480,
		});
		expect(setSizeMock).toHaveBeenCalledOnce();
		expect(setSizeMock.mock.calls[0]?.[0]).toMatchObject({
			type: 'Logical',
			width: 1112,
			height: 960,
		});
		expect(showMock).toHaveBeenCalledOnce();
		expect(setFocusMock).toHaveBeenCalledOnce();
		expect(webviewWindowConstructorMock).not.toHaveBeenCalled();
		expect(JSON.parse(localStorage.getItem(PET_GALLERY_PREVIEW_STORAGE_KEY) ?? '{}')).toEqual({
			itemId: 'gallery-portrait',
			src: '/portrait.webp',
			title: '竖图默认',
			fallbackTitle: '竖图默认',
			originalImageName: 'portrait.webp',
			editable: true,
		});
	});

	it('creates a portrait preview window when the image is portrait-oriented', async () => {
		imageDimensionsBySrc.set('/portrait.webp', {
			width: 900,
			height: 1200,
		});
		getByLabelMock.mockResolvedValue(null);

		await openGalleryDetailWindow({
			itemId: 'gallery-portrait',
			src: '/portrait.webp',
			title: '竖图默认',
			fallbackTitle: '竖图默认',
			originalImageName: 'portrait.webp',
			editable: true,
		});

		expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
		expect(webviewWindowConstructorMock.mock.calls[0]?.[0]).toBe(PET_GALLERY_PREVIEW_WINDOW_LABEL);
		expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
			url: 'http://localhost:3000/?view=gallery-preview',
			title: '竖图默认',
			width: 1112,
			height: 960,
			minWidth: 752,
			minHeight: 480,
			center: true,
		});
	});

	it('fits a wide landscape image into the landscape preview bounds while preserving its ratio', async () => {
		imageDimensionsBySrc.set('/wide.webp', {
			width: 1600,
			height: 900,
		});
		getByLabelMock.mockResolvedValue(null);

		await openGalleryDetailWindow({
			itemId: 'gallery-wide',
			src: '/wide.webp',
			title: '宽图默认',
			fallbackTitle: '宽图默认',
			originalImageName: 'wide.webp',
			editable: true,
		});

		expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
		expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
			width: 1352,
			height: 540,
			minWidth: 872,
			minHeight: 270,
		});
	});

	it('creates the preview window with gallery-preview routing when it does not exist yet', async () => {
		getByLabelMock.mockResolvedValue(null);

		await openGalleryDetailWindow({
			itemId: 'idle',
			src: '/idle.webp',
			title: '待机默认',
			fallbackTitle: '待机默认',
			originalImageName: 'idle.webp',
			editable: true,
		});

		expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
		expect(webviewWindowConstructorMock.mock.calls[0]?.[0]).toBe(PET_GALLERY_PREVIEW_WINDOW_LABEL);
		expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
			url: 'http://localhost:3000/?view=gallery-preview',
			title: '待机默认',
			width: 1352,
			height: 720,
			center: true,
		});
	});

	it('persists the gallery browse sequence alongside the opened image', async () => {
		getByLabelMock.mockResolvedValue(null);

		await openGalleryDetailWindow({
			suiteId: 'user-suite',
			itemId: 'gallery-2',
			src: '/working.webp',
			title: '工作状态',
			fallbackTitle: 'Working',
			originalImageName: 'working.png',
			editable: true,
			sequence: [
				{
					itemId: 'gallery-1', src: '/idle.webp', title: '安静待机',
					fallbackTitle: 'Quiet idle', originalImageName: 'quiet-idle.png', editable: true,
				},
				{
					itemId: 'gallery-2', src: '/working.webp', title: '工作状态',
					fallbackTitle: 'Working', originalImageName: 'working.png', editable: true,
				},
			],
		});

		const stored = JSON.parse(localStorage.getItem(PET_GALLERY_PREVIEW_STORAGE_KEY) ?? '{}');
		expect(stored.suiteId).toBe('user-suite');
		expect(stored.itemId).toBe('gallery-2');
		expect(stored.sequence.map((entry: { itemId: string }) => entry.itemId)).toEqual([
			'gallery-1',
			'gallery-2',
		]);
	});

	it('still opens the window when the sequence alone would exceed the storage quota', async () => {
		getByLabelMock.mockResolvedValue(null);
		const map = new Map<string, string>();
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => map.get(key) ?? null,
			// 模拟序列超出 localStorage 配额：只保留当前图片的载荷。
			setItem: (key: string, value: string) => {
				if (value.length > 220) {
					throw new Error('QuotaExceededError');
				}
				map.set(key, value);
			},
		});

		await openGalleryDetailWindow({
			itemId: 'gallery-2',
			src: '/working.webp',
			title: '工作状态',
			fallbackTitle: 'Working',
			originalImageName: 'working.png',
			editable: true,
			sequence: [
				{
					itemId: 'gallery-1', src: '/idle.webp', title: '安静待机',
					fallbackTitle: 'Quiet idle', originalImageName: 'quiet-idle.png', editable: true,
				},
				{
					itemId: 'gallery-2', src: '/working.webp', title: '工作状态',
					fallbackTitle: 'Working', originalImageName: 'working.png', editable: true,
				},
			],
		});

		const stored = JSON.parse(map.get(PET_GALLERY_PREVIEW_STORAGE_KEY) ?? '{}');
		expect(stored).toMatchObject({ itemId: 'gallery-2', src: '/working.webp' });
		expect(stored).not.toHaveProperty('sequence');
		expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
	});
});
