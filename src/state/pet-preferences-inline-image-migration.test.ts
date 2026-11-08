// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import type { AppDataAssetStoreDriver } from '../asset-store/pet-app-data-asset-store';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import { sanitizePetPreferences } from './pet-preferences-migration';
import {
	countInlineImages,
	migrateInlineImagesToAssetStore,
	DEFAULT_INLINE_IMAGE_MIGRATION_LIMITS,
} from './pet-preferences-inline-image-migration';
import type { PetPreferences } from './pet-preferences-types';
import petXiaozAvatarUrl from '../assets/pet-xiaoz-avatar.webp';
import { createDefaultTemplateSeededSuite } from './pet-system-suite-template';

// 1x1 透明 PNG
const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
// 内容不同：改动原始 PNG 的末尾字节（fetch 只按 mime 头识别，不做 PNG 校验）
const PNG_DATA_URL_2 = `data:image/png;base64,${btoa(atob(PNG_DATA_URL.split(',')[1]).slice(0, -2) + 'xy')}`;
const SVG_DATA_URL = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=';

function createMemoryDriver(overrides: Partial<AppDataAssetStoreDriver> = {}): AppDataAssetStoreDriver & {
	files: Map<string, Uint8Array>;
	indexWrites: number;
} {
	const files = new Map<string, Uint8Array>();
	let indexWrites = 0;
	const driver: AppDataAssetStoreDriver & { files: Map<string, Uint8Array>; indexWrites: number } = {
		files,
		get indexWrites() {
			return indexWrites;
		},
		async readIndexJson() {
			if (files.size === 0) return null;
			return JSON.stringify({
				version: 1,
				assets: [...files.entries()].map(([path]) => ({
					assetId: path.split('/').slice(1, -1).join('/'),
					path,
				})),
			});
		},
		async writeIndexJson(json) {
			indexWrites += 1;
			files.set('index.json', new TextEncoder().encode(json));
		},
		async writeAssetFile(path, bytes) {
			files.set(path, bytes);
			return path;
		},
		async deleteAssetFile(path) {
			files.delete(path);
		},
		assetPathToSrc(path) {
			// 与 Tauri convertFileSrc 同形态（sanitizer 白名单接受 asset.localhost）。
			return `http://asset.localhost/${path}`;
		},
		...overrides,
	};
	return driver;
}

function preferencesWithSuites(suites: PetPreferences['suiteLibrary']['suites']): PetPreferences {
	return sanitizePetPreferences({
		...createDefaultPetPreferences(),
		suiteLibrary: {
			activeSuiteId: suites[0]?.id ?? 'suite-1',
			suites,
		},
	});
}

function suiteWithInlineImages(options: {
	gallerySrc?: string;
	appearanceSrc?: string;
	actionImageSrc?: string;
	id?: string;
}): PetPreferences['suiteLibrary']['suites'][number] {
	return {
		id: options.id ?? 'suite-1',
		name: '套组',
		appearanceSources: options.appearanceSrc ? { idle: options.appearanceSrc } : {},
		appearanceRefs: {},
		actionEditorActionGroupSettings: {},
		createdActionGroups: options.actionImageSrc
			? [{ id: 'group-1', stateGroupId: 'idle', visualSlot: 'idle', durationMs: 4000, name: '动作', imageSrc: options.actionImageSrc, selectedAppliedActionId: null }]
			: [],
		galleryItems: options.gallerySrc
			? [{ id: 'gallery-1', name: '图片', originalImageName: 'a.png', userImageName: 'a', src: options.gallerySrc }]
			: [],
	};
}

describe('countInlineImages', () => {
	it('counts data URLs and legacy avatar candidates across suite fields', () => {
		const preferences = preferencesWithSuites([
			suiteWithInlineImages({ gallerySrc: PNG_DATA_URL, appearanceSrc: PNG_DATA_URL }),
		]);

		expect(countInlineImages(preferences)).toBe(2);
	});

	it('ignores non-data URLs and action groups already holding user refs', () => {
		const preferences = preferencesWithSuites([
			{
				...suiteWithInlineImages({ gallerySrc: 'asset://pet-images/x.png' }),
				createdActionGroups: [{ id: 'group-1', stateGroupId: 'idle', visualSlot: 'idle', durationMs: 4000, imageSrc: PNG_DATA_URL, assetRef: { type: 'user', assetId: 'user:upload/x' }, selectedAppliedActionId: null }],
			},
		]);

		expect(countInlineImages(preferences)).toBe(0);
	});
});

describe('migrateInlineImagesToAssetStore', () => {
	it('installs inline gallery, appearance, and action images then re-projects', async () => {
		const driver = createMemoryDriver();
		const preferences = preferencesWithSuites([
			suiteWithInlineImages({
				gallerySrc: PNG_DATA_URL,
				appearanceSrc: PNG_DATA_URL,
				actionImageSrc: PNG_DATA_URL_2,
			}),
		]);

		const { preferences: migrated, report } = await migrateInlineImagesToAssetStore(preferences, driver);

		expect(report.installedCount).toBe(2); // 同图去重：gallery+appearance 共享一次安装
		expect(report.violations).toEqual([]);
		const suite = migrated.suiteLibrary.suites[0];
		expect(suite.galleryItems[0].src).toMatch(/^http:\/\/asset\.localhost\//);
		expect(suite.galleryItems[0].assetId).toMatch(/^user:imported\/legacy-preferences\//);
		expect(suite.appearanceSources.idle).toMatch(/^http:\/\/asset\.localhost\//);
		expect(suite.appearanceRefs.idle).toEqual({ type: 'user', assetId: suite.galleryItems[0].assetId });
		expect(suite.createdActionGroups[0].assetRef?.type).toBe('user');
		expect(suite.createdActionGroups[0].imageSrc).toMatch(/^http:\/\/asset\.localhost\//);
		// 顶层投影同步（galleryItems 从 suiteLibrary 投影）。
		expect(migrated.galleryItems[0]?.src).toBe(suite.galleryItems[0].src);
		// canonical 不再含图片 bytes。
		expect(JSON.stringify(migrated)).not.toContain('data:image/');
	});

	it('keeps unsupported mime sources with a violation', async () => {
		const driver = createMemoryDriver();
		const preferences = preferencesWithSuites([
			suiteWithInlineImages({ gallerySrc: SVG_DATA_URL }),
		]);

		const { preferences: migrated, report } = await migrateInlineImagesToAssetStore(preferences, driver);

		expect(report.installedCount).toBe(0);
		expect(report.violations).toEqual([
			{ location: 'suite:suite-1:gallery:gallery-1', reason: 'unsupported-mime' },
		]);
		expect(migrated.suiteLibrary.suites[0].galleryItems[0].src).toBe(SVG_DATA_URL);
		expect(driver.files.size).toBe(0);
	});

	it('enforces single-image size limits and keeps the original', async () => {
		const driver = createMemoryDriver();
		const preferences = preferencesWithSuites([
			suiteWithInlineImages({ gallerySrc: PNG_DATA_URL }),
		]);

		const { preferences: migrated, report } = await migrateInlineImagesToAssetStore(preferences, driver, {
			...DEFAULT_INLINE_IMAGE_MIGRATION_LIMITS,
			singleMaxBytes: 4,
		});

		expect(report.installedCount).toBe(0);
		expect(report.violations[0]?.reason).toBe('single-oversized');
		expect(migrated.suiteLibrary.suites[0].galleryItems[0].src).toBe(PNG_DATA_URL);
	});

	it('enforces item-count limits across suites', async () => {
		const driver = createMemoryDriver();
		const preferences = preferencesWithSuites([
			suiteWithInlineImages({ id: 'suite-1', gallerySrc: PNG_DATA_URL }),
			suiteWithInlineImages({ id: 'suite-2', gallerySrc: PNG_DATA_URL_2 }),
		]);

		const { report } = await migrateInlineImagesToAssetStore(preferences, driver, {
			...DEFAULT_INLINE_IMAGE_MIGRATION_LIMITS,
			maxItems: 1,
		});

		expect(report.installedCount).toBe(1);
		expect(report.violations.some((violation) => violation.reason === 'item-limit')).toBe(true);
	});

	it('rolls back installed assets when a later install fails', async () => {
		const driver = createMemoryDriver();
		let writeCount = 0;
		const failingDriver = createMemoryDriver({
			async writeAssetFile(path, bytes) {
				writeCount += 1;
				if (writeCount > 1) {
					throw new Error('disk full');
				}
				return driver.writeAssetFile(path, bytes);
			},
		});

		const preferences = preferencesWithSuites([
			suiteWithInlineImages({ gallerySrc: PNG_DATA_URL }),
			suiteWithInlineImages({ id: 'suite-2', gallerySrc: PNG_DATA_URL_2 }),
		]);

		const { preferences: migrated, report } = await migrateInlineImagesToAssetStore(preferences, failingDriver);

		// 串行安装中第二个失败：抛错走整体回滚，保留原文。
		void driver;
		expect(report.installedCount).toBe(0);
		expect(migrated.suiteLibrary.suites[0].galleryItems[0].src).toBe(PNG_DATA_URL);
	});

	it('returns preferences untouched without a driver', async () => {
		const preferences = preferencesWithSuites([
			suiteWithInlineImages({ gallerySrc: PNG_DATA_URL }),
		]);

		const { preferences: migrated, report } = await migrateInlineImagesToAssetStore(preferences, null);

		expect(report.installedCount).toBe(0);
		expect(migrated).toBe(preferences);
	});

	it('migrates a legacy persona data URL into an independent suite avatar', async () => {
		const driver = createMemoryDriver();
		const preferences = preferencesWithSuites([
			suiteWithInlineImages({
				gallerySrc: PNG_DATA_URL,
			}),
		]);
		preferences.suiteLibrary.suites[0].aiPersona = {
			schemaVersion: 1,
			identity: { name: '小Z', avatarSrc: PNG_DATA_URL },
			speechStyle: { tone: '' },
			soul: { personality: "" },
			memories: [],
			preferences: [],
		} as PetPreferences['suiteLibrary']['suites'][number]['aiPersona'];

		const { preferences: migrated, report } = await migrateInlineImagesToAssetStore(preferences, driver);

		expect(report.violations).toEqual([]);
		expect(report.installedCount).toBe(1);
		expect(migrated.suiteLibrary.suites[0].avatar?.assetRef.type).toBe('user');
		expect(migrated.suiteLibrary.suites[0].avatar?.assetRef.assetId).toMatch(
			/^user:imported\/legacy-preferences\//,
		);
		expect(migrated.suiteLibrary.suites[0].galleryItems).toContainEqual(expect.objectContaining({
			assetRef: migrated.suiteLibrary.suites[0].avatar?.assetRef,
		}));
		expect(migrated.suiteLibrary.suites[0].aiPersona?.identity.avatarSrc).toBeUndefined();
	});

	it('keeps unknown legacy avatar URLs for retry and never guesses a default', async () => {
		const driver = createMemoryDriver();
		const preferences = preferencesWithSuites([suiteWithInlineImages({ gallerySrc: PNG_DATA_URL })]);
		preferences.suiteLibrary.suites[0].aiPersona = {
			schemaVersion: 1,
			identity: { name: '自定义', avatarSrc: '/assets/unknown-avatar.webp' },
			speechStyle: { tone: '' },
			soul: { personality: "" },
			memories: [],
			preferences: [],
		} as PetPreferences['suiteLibrary']['suites'][number]['aiPersona'];

		const { preferences: migrated, report } = await migrateInlineImagesToAssetStore(preferences, driver);

		expect(report.violations).toContainEqual({
			location: 'suite:suite-1:persona-avatar',
			reason: 'persona-avatar-unknown',
		});
		expect(migrated.suiteLibrary.suites[0].avatar).toBeUndefined();
		expect(migrated.suiteLibrary.suites[0].aiPersona?.identity.avatarSrc).toBe('/assets/unknown-avatar.webp');
	});

	it('maps the confirmed default template avatar to its stable system ref', async () => {
		const driver = createMemoryDriver();
		const suite = createDefaultTemplateSeededSuite();
		suite.avatar = undefined;
		suite.aiPersona = {
			...suite.aiPersona!,
			identity: { ...suite.aiPersona!.identity, avatarSrc: petXiaozAvatarUrl },
		};
		const preferences = preferencesWithSuites([suite]);

		const { preferences: migrated, report } = await migrateInlineImagesToAssetStore(preferences, driver);

		expect(report.violations).toEqual([]);
		expect(report.installedCount).toBe(0);
		expect(migrated.suiteLibrary.suites[0].avatar).toEqual({
			schemaVersion: 1,
			assetRef: { type: 'system', assetId: 'default-pet/avatar' },
		});
		expect(migrated.suiteLibrary.suites[0].aiPersona?.identity.avatarSrc).toBeUndefined();
	});

	it('drops the known default fallback from a non-template suite', async () => {
		const driver = createMemoryDriver();
		const preferences = preferencesWithSuites([suiteWithInlineImages({ gallerySrc: PNG_DATA_URL })]);
		preferences.suiteLibrary.suites[0].aiPersona = {
			schemaVersion: 1,
			identity: { name: '自定义', avatarSrc: petXiaozAvatarUrl },
			speechStyle: { tone: '' },
			soul: { personality: "" },
			memories: [],
			preferences: [],
		} as PetPreferences['suiteLibrary']['suites'][number]['aiPersona'];

		const { preferences: migrated, report } = await migrateInlineImagesToAssetStore(preferences, driver);

		expect(report.violations).toEqual([]);
		expect(migrated.suiteLibrary.suites[0].avatar).toBeUndefined();
		expect(migrated.suiteLibrary.suites[0].aiPersona?.identity.avatarSrc).toBeUndefined();
	});

	it('is idempotent across repeated runs for the same content', async () => {
		const driver = createMemoryDriver();
		const preferences = preferencesWithSuites([
			suiteWithInlineImages({ gallerySrc: PNG_DATA_URL }),
		]);

		const first = await migrateInlineImagesToAssetStore(preferences, driver);
		expect(first.report.installedCount).toBe(1);
		const firstAssetId = first.preferences.suiteLibrary.suites[0].galleryItems[0].assetId;

		const second = await migrateInlineImagesToAssetStore(first.preferences, driver);
		expect(second.report.installedCount).toBe(0);
		expect(second.preferences.suiteLibrary.suites[0].galleryItems[0].assetId).toBe(firstAssetId);
	});
});
