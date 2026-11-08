import {
	deleteAppDataAsset,
	installImportedAppDataAsset,
	type AppDataAssetStoreDriver,
} from '../asset-store/pet-app-data-asset-store';
import { readPetImageDataUrl } from '../asset-store/pet-image-data-url';
import { sanitizePetPreferences } from './pet-preferences-migration';
import type { PetPreferences, PetSuite } from './pet-preferences-types';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import type { PetAiPersona } from '../ai/pet-ai-persona';
import petXiaozAvatarUrl from '../assets/pet-xiaoz-avatar.webp';
import { DEFAULT_SYSTEM_AVATAR_ASSET_ID } from '../asset-store/pet-asset-registry';

/**
 * ZP-2026-0067 Wave 3：legacy 内联图片迁移。
 *
 * 遍历 sanitize 后 preferences 的事实字段（suiteLibrary.suites[]）中的
 * data URL 图片，先安装到 asset store 生成稳定 user asset ref，再重写
 * gallery item / appearance ref / action group 的引用，最后经同一 sanitize
 * 管线重投影。任一安装失败回滚本次新增 asset，未迁移字段保留原文，
 * 不把图片 bytes 留在 canonical preferences。
 *
 * 上限（任务文档固定）：单张 4 MB、总量 32 MB、单次 256 项；
 * png/webp 直接安装，jpeg 经 canvas 转 png；svg/gif/avif 记 violation
 * 并保留原文。旧 persona avatarSrc 会迁移成 suite-owned avatar；无法确认
 * 或解码的值保留原文并记录 violation，不把默认 fallback 固化到自定义套组。
 */

export const LEGACY_INLINE_IMAGE_PACKAGE_ID = 'legacy-preferences';

export interface InlineImageMigrationLimits {
	singleMaxBytes: number;
	totalMaxBytes: number;
	maxItems: number;
}

export const DEFAULT_INLINE_IMAGE_MIGRATION_LIMITS: InlineImageMigrationLimits = {
	singleMaxBytes: 4 * 1024 * 1024,
	totalMaxBytes: 32 * 1024 * 1024,
	maxItems: 256,
};

export type InlineImageViolationReason =
	| 'unsupported-mime'
	| 'single-oversized'
	| 'total-oversized'
	| 'item-limit'
	| 'decode-failed'
	| 'install-failed'
	| 'persona-avatar-not-migratable'
	| 'persona-avatar-unknown';

export interface InlineImageMigrationReport {
	installedCount: number;
	violations: Array<{ location: string; reason: InlineImageViolationReason }>;
}

export interface InlineImageMigrationResult {
	preferences: PetPreferences;
	report: InlineImageMigrationReport;
}

const INLINE_IMAGE_SRC_PATTERN = /^data:image\//i;
const CONVERTIBLE_JPEG_PATTERN = /^data:image\/jpeg;/i;

export function isInlineImageSrc(src: string | undefined): src is string {
	return typeof src === 'string' && INLINE_IMAGE_SRC_PATTERN.test(src);
}

/** 快速检测（无 IO）：preferences 的事实字段中是否存在待迁移内联图片。 */
export function countInlineImages(preferences: PetPreferences): number {
	let count = 0;

	for (const suite of preferences.suiteLibrary.suites) {
		for (const item of suite.galleryItems) {
			const hasStableUserRef = item.assetRef?.type === 'user'
				|| item.assetId?.startsWith('user:') === true;
			if (isInlineImageSrc(item.src) && !hasStableUserRef) {
				count += 1;
			}
		}

		for (const src of Object.values(suite.appearanceSources)) {
			if (isInlineImageSrc(src)) {
				count += 1;
			}
		}

		for (const group of [...suite.actionGroups ?? [], ...suite.createdActionGroups]) {
			if (isInlineImageSrc(group.imageSrc) && group.assetRef?.type !== 'user') {
				count += 1;
			}
		}

		// Legacy avatarSrc is a migration candidate even when it is not a data URL:
		// known template aliases can be promoted to a system ref and unknown values
		// must get a retryable diagnostic rather than being silently dropped.
		if (typeof suite.aiPersona?.identity.avatarSrc === 'string'
			&& suite.aiPersona.identity.avatarSrc.trim().length > 0) {
			count += 1;
		}
	}

	if (typeof preferences.aiPersona?.identity.avatarSrc === 'string'
		&& preferences.aiPersona.identity.avatarSrc.trim().length > 0) {
		count += 1;
	}

	return count;
}

function clonePersonaWithoutLegacyAvatar(persona: PetAiPersona): PetAiPersona {
	const { avatarSrc: _avatarSrc, ...identity } = persona.identity;
	return { ...persona, identity };
}

function isDefaultTemplateSuite(suite: PetSuite): boolean {
	return suite.provenance?.type === 'template-seeded'
		&& suite.provenance.templateId === 'default-pet';
}

function createDefaultSystemAvatar() {
	return {
		schemaVersion: 1 as const,
		assetRef: { type: 'system' as const, assetId: DEFAULT_SYSTEM_AVATAR_ASSET_ID },
	};
}

function isKnownDefaultAvatarSrc(src: string): boolean {
	if (src === petXiaozAvatarUrl) {
		return true;
	}
	// Vite production builds may append a content hash. Keep recognition
	// constrained to the historical built-in basename and image extension.
	return /(?:^|[\\/])pet-xiaoz-avatar(?:-[a-z0-9]+)?\.webp(?:[?#].*)?$/iu.test(src);
}

async function decodeJpegAsPng(dataUrl: string): Promise<{ mime: 'image/png'; bytes: Uint8Array } | null> {
	const image = new Image();
	try {
		await new Promise<void>((resolve, reject) => {
			image.onload = () => resolve();
			image.onerror = () => reject(new Error('decode failed'));
			image.src = dataUrl;
		});
	} catch {
		return null;
	}

	if (image.naturalWidth === 0 || image.naturalHeight === 0
		|| image.naturalWidth > 4096 || image.naturalHeight > 4096) {
		return null;
	}

	const canvas = document.createElement('canvas');
	canvas.width = image.naturalWidth;
	canvas.height = image.naturalHeight;
	const context = canvas.getContext('2d');
	if (!context) {
		return null;
	}

	context.drawImage(image, 0, 0);
	const payload = await readPetImageDataUrl(canvas.toDataURL('image/png'));
	return payload ? { mime: 'image/png' as const, bytes: payload.bytes } : null;
}

interface InlineImageInstaller {
	install(dataUrl: string, location: string): Promise<
		| { status: 'installed'; assetId: string; src: string }
		| { status: 'skipped'; reason: InlineImageViolationReason }
	>;
	rollback(): Promise<void>;
	installedCount(): number;
}

function createInlineImageInstaller(
	driver: AppDataAssetStoreDriver,
	limits: InlineImageMigrationLimits,
	violations: InlineImageMigrationReport['violations'],
): InlineImageInstaller {
	let installedCount = 0;
	let totalBytes = 0;
	const installedAssetIds: string[] = [];
	const assetIdByDataUrl = new Map<string, { assetId: string; src: string }>();

	return {
		async install(dataUrl, location) {
			if (installedCount >= limits.maxItems) {
				violations.push({ location, reason: 'item-limit' });
				return { status: 'skipped', reason: 'item-limit' };
			}

			const cached = assetIdByDataUrl.get(dataUrl);
			if (cached) {
				return { status: 'installed', ...cached };
			}

			let payload = await readPetImageDataUrl(dataUrl);
			if (!payload && CONVERTIBLE_JPEG_PATTERN.test(dataUrl)) {
				payload = await decodeJpegAsPng(dataUrl);
				if (!payload) {
					violations.push({ location, reason: 'decode-failed' });
					return { status: 'skipped', reason: 'decode-failed' };
				}
			}

			if (!payload) {
				violations.push({ location, reason: 'unsupported-mime' });
				return { status: 'skipped', reason: 'unsupported-mime' };
			}

			if (payload.bytes.byteLength > limits.singleMaxBytes) {
				violations.push({ location, reason: 'single-oversized' });
				return { status: 'skipped', reason: 'single-oversized' };
			}

			if (totalBytes + payload.bytes.byteLength > limits.totalMaxBytes) {
				violations.push({ location, reason: 'total-oversized' });
				return { status: 'skipped', reason: 'total-oversized' };
			}

			const digest = await digestDataUrlBytes(dataUrl);
			const asset = await installImportedAppDataAsset(driver, {
				packageId: LEGACY_INLINE_IMAGE_PACKAGE_ID,
				packageAssetId: digest,
				bytes: payload.bytes,
				mime: payload.mime,
				originalName: location,
			});

			if (!asset) {
				violations.push({ location, reason: 'install-failed' });
				return { status: 'skipped', reason: 'install-failed' };
			}

			installedCount += 1;
			totalBytes += payload.bytes.byteLength;
			installedAssetIds.push(asset.assetId);
			const resolved = { assetId: asset.assetId, src: asset.src };
			assetIdByDataUrl.set(dataUrl, resolved);
			return { status: 'installed', ...resolved };
		},

		async rollback() {
			// 与图库上传同款回滚：逆序删除本次新增 asset；失败留给 asset-store GC。
			for (const assetId of installedAssetIds.reverse()) {
				try {
					await deleteAppDataAsset(driver, assetId);
				} catch {
					// keep for garbage collection
				}
			}
		},

		installedCount: () => installedCount,
	};
}

let inlineImageDigestCounter = 0;
const inlineImageDigestCache = new Map<string, string>();

/**
 * 内容定址 asset key：同一 data URL 在重复启动时命中同一 assetId，
 * 使安装天然幂等（重写同一路径与 index 条目，不产生重复资产）。
 */
async function digestDataUrlBytes(dataUrl: string): Promise<string> {
	const cached = inlineImageDigestCache.get(dataUrl);
	if (cached) {
		return cached;
	}

	const payload = await readPetImageDataUrl(dataUrl);
	if (!payload) {
		// readPetImageDataUrl 已在 install 中验证过；此处兜底用稳定退化解。
		inlineImageDigestCounter += 1;
		return `unparsed-${inlineImageDigestCounter}`;
	}

	const digest = await sha256Hex(payload.bytes);
	const assetKey = digest.slice(0, 40);
	inlineImageDigestCache.set(dataUrl, assetKey);
	return assetKey;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
	return Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('');
}

async function migrateSuite(
	suite: PetSuite,
	installer: InlineImageInstaller,
	violations: InlineImageMigrationReport['violations'],
): Promise<PetSuite> {
	const suiteLabel = `suite:${suite.id}`;
	// 每次安装读写 asset index：批量安装必须串行（与图库上传一致）。
	const galleryItems: PetSuite['galleryItems'] = [];
	for (const item of suite.galleryItems) {
		if (!isInlineImageSrc(item.src)) {
			galleryItems.push(item);
			continue;
		}

		const result = await installer.install(item.src, `${suiteLabel}:gallery:${item.id}`);
		galleryItems.push(
			result.status === 'installed'
				? { ...item, assetId: result.assetId, src: result.src }
				: item,
		);
	}

	const appearanceSources: PetSuite['appearanceSources'] = { ...suite.appearanceSources };
	const appearanceRefs: PetSuite['appearanceRefs'] = { ...suite.appearanceRefs };
	const galleryMemberships = new Set(galleryItems.flatMap((item) => item.assetId ? [item.assetId] : []));
	const appendGalleryMembership = (assetId: string, src: string, name: string, originalImageName: string): void => {
		if (galleryMemberships.has(assetId)) return;
		galleryMemberships.add(assetId);
		galleryItems.push({
			id: assetId,
			assetRef: { type: 'user', assetId },
			assetId,
			name,
			originalImageName,
			userImageName: '',
			src,
		});
	};
	for (const slot of Object.keys(appearanceSources) as PetVisualSlot[]) {
		const src = appearanceSources[slot];
		if (!isInlineImageSrc(src)) {
			continue;
		}

		const result = await installer.install(src, `${suiteLabel}:appearance:${slot}`);
		if (result.status === 'installed') {
			appearanceSources[slot] = result.src;
			appearanceRefs[slot] = { type: 'user', assetId: result.assetId };
			appendGalleryMembership(result.assetId, result.src, slot, `${slot}.png`);
		}
	}

	const actionGroups = await migrateActionGroups(suite.actionGroups ?? [], installer, suiteLabel);
	const createdActionGroups = await migrateActionGroups(suite.createdActionGroups, installer, suiteLabel);
	for (const group of [...actionGroups, ...createdActionGroups]) {
		if (group.assetRef?.type === 'user' && group.imageSrc) {
			appendGalleryMembership(group.assetRef.assetId, group.imageSrc, group.name ?? group.id, `${group.id}.png`);
		}
	}

	let aiPersona = suite.aiPersona;
	let avatar = suite.avatar;
	const legacyAvatarSrc = aiPersona?.identity.avatarSrc?.trim();
	if (legacyAvatarSrc) {
		const avatarLocation = `${suiteLabel}:persona-avatar`;
		if (!aiPersona) {
			return {
				...suite,
				galleryItems,
				appearanceSources,
				appearanceRefs,
				actionGroups,
				createdActionGroups,
			};
		}
		const persona = aiPersona;
		if (avatar) {
			// A committed independent avatar is authoritative. Drop the
			// compatibility field so a subsequent load cannot resurrect it.
			aiPersona = clonePersonaWithoutLegacyAvatar(persona);
		} else if (isDefaultTemplateSuite(suite) && isKnownDefaultAvatarSrc(legacyAvatarSrc)) {
			avatar = createDefaultSystemAvatar();
			aiPersona = clonePersonaWithoutLegacyAvatar(persona);
		} else if (isKnownDefaultAvatarSrc(legacyAvatarSrc)) {
			// The historical renderer supplied this URL as a fallback for suites
			// without an avatar. It is safe to discard only after exact URL
			// recognition; never generalize this to arbitrary /assets URLs.
			aiPersona = clonePersonaWithoutLegacyAvatar(persona);
		} else if (isInlineImageSrc(legacyAvatarSrc)) {
			const result = await installer.install(legacyAvatarSrc, avatarLocation);
			if (result.status === 'installed') {
				avatar = {
					schemaVersion: 1,
					assetRef: { type: 'user', assetId: result.assetId },
				};
				appendGalleryMembership(result.assetId, result.src, 'Avatar', 'avatar.png');
				aiPersona = clonePersonaWithoutLegacyAvatar(persona);
			}
		} else {
			violations.push({ location: avatarLocation, reason: 'persona-avatar-unknown' });
		}
	}

	return {
		...suite,
		galleryItems,
		appearanceSources,
		appearanceRefs,
		actionGroups,
		createdActionGroups,
		...(avatar ? { avatar } : {}),
		...(aiPersona ? { aiPersona } : {}),
	};
}

async function migrateActionGroups<T extends PetSuite['actionGroups'] extends (infer R)[] | undefined ? R : never>(
	groups: T[],
	installer: InlineImageInstaller,
	suiteLabel: string,
): Promise<T[]> {
	const migrated: T[] = [];
	for (const [index, group] of groups.entries()) {
		if (!isInlineImageSrc(group.imageSrc) || group.assetRef?.type === 'user') {
			migrated.push(group);
			continue;
		}

		const result = await installer.install(group.imageSrc, `${suiteLabel}:action-group:${index}`);
		migrated.push(
			result.status === 'installed'
				? {
						...group,
						assetRef: { type: 'user', assetId: result.assetId },
						imageSrc: result.src,
					}
				: group,
		);
	}
	return migrated;
}

/**
 * 迁移内联图片到 asset store 并重写引用。失败时整体回滚本次新增 asset，
 * 返回原 preferences 与含 violations 的 report（保留原文，不假报成功）。
 */
export async function migrateInlineImagesToAssetStore(
	preferences: PetPreferences,
	driver: AppDataAssetStoreDriver | null,
	limits: InlineImageMigrationLimits = DEFAULT_INLINE_IMAGE_MIGRATION_LIMITS,
): Promise<InlineImageMigrationResult> {
	const violations: InlineImageMigrationReport['violations'] = [];

	if (!driver || countInlineImages(preferences) === 0) {
		return { preferences, report: { installedCount: 0, violations } };
	}

	const installer = createInlineImageInstaller(driver, limits, violations);

	try {
		const suites: PetSuite[] = [];
		for (const suite of preferences.suiteLibrary.suites) {
			suites.push(await migrateSuite(suite, installer, violations));
		}

		// Top-level aiPersona is a legacy projection of the active suite. When a
		// file contains only that projection, migrate it into the active suite so
		// the canonical data has one independent avatar owner.
		const topLevelAvatarSrc = preferences.aiPersona?.identity.avatarSrc?.trim();
		if (topLevelAvatarSrc) {
			const activeIndex = Math.max(
				0,
				suites.findIndex((suite) => suite.id === preferences.suiteLibrary.activeSuiteId),
			);
			const activeSuite = suites[activeIndex];
			if (activeSuite && !activeSuite.avatar) {
				if (isDefaultTemplateSuite(activeSuite) && isKnownDefaultAvatarSrc(topLevelAvatarSrc)) {
					suites[activeIndex] = {
						...activeSuite,
						avatar: createDefaultSystemAvatar(),
						aiPersona: preferences.aiPersona
							? clonePersonaWithoutLegacyAvatar(preferences.aiPersona)
							: activeSuite.aiPersona,
					};
				} else if (isInlineImageSrc(topLevelAvatarSrc)) {
					const result = await installer.install(topLevelAvatarSrc, 'preferences:persona-avatar');
					if (result.status === 'installed') {
						const galleryItems = [...activeSuite.galleryItems];
						if (!galleryItems.some((item) => item.assetRef?.type === 'user' && item.assetRef.assetId === result.assetId
							|| item.assetId === result.assetId)) {
							galleryItems.push({
								id: result.assetId,
								assetRef: { type: 'user', assetId: result.assetId },
								assetId: result.assetId,
								name: 'Avatar',
								originalImageName: 'avatar.png',
								userImageName: '',
								src: result.src,
							});
						}
						suites[activeIndex] = {
							...activeSuite,
							galleryItems,
							avatar: { schemaVersion: 1, assetRef: { type: 'user', assetId: result.assetId } },
							aiPersona: preferences.aiPersona
								? clonePersonaWithoutLegacyAvatar(preferences.aiPersona)
								: activeSuite.aiPersona,
						};
					}
				} else {
					violations.push({ location: 'preferences:persona-avatar', reason: 'persona-avatar-unknown' });
				}
			}
		}

		const migrated: PetPreferences = {
			...preferences,
			suiteLibrary: {
				...preferences.suiteLibrary,
				suites,
			},
		};

		const changed = JSON.stringify(migrated) !== JSON.stringify(preferences);
		if (installer.installedCount() === 0 && !changed) {
			return { preferences, report: { installedCount: 0, violations } };
		}

		// 顶层 galleryItems / appearanceSources 是 suiteLibrary 的投影：
		// 经同一 sanitize 管线重投影，保证 envelope 内外一致。
		const projected = sanitizePetPreferences(migrated);
		return {
			preferences: projected,
			report: { installedCount: installer.installedCount(), violations },
		};
	} catch {
		await installer.rollback();
		return { preferences, report: { installedCount: 0, violations: [...violations, { location: 'migration', reason: 'install-failed' }] } };
	}
}
