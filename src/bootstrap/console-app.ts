import { getDefaultAiPersistenceBootstrap } from "../ai/ai-persistence-bootstrap";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { BundledSystemGalleryItem } from "../asset-store/pet-bundled-assets";
import type { InstalledAssetStoreIndex } from "../asset-store/pet-installed-asset-store";
import type { PetAppearanceConfig } from "../asset-store/pet-appearance";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { mountPetConsoleApp } from "../console/app";

export interface MountDefaultPetConsoleAppOptions {
	appearance: PetAppearanceConfig;
	bundledGalleryItems: readonly BundledSystemGalleryItem[];
	installedAssetStoreIndex: InstalledAssetStoreIndex;
	installedAssetRegistry: InstalledAssetRegistry;
	appDataAssetStoreDriver?: AppDataAssetStoreDriver;
}

/**
 * ZP-2026-0084：控制台 AI 持久化统一走 bootstrapAiPersistence。
 * 等待首个 outcome（超时窗口内 ready 或 degraded）；degraded 时控制台以
 * 只读失败表面挂载，晚到的成功结果与重试由控制台订阅恢复。
 */
export async function mountDefaultPetConsoleApp(
	root: HTMLElement,
	options: MountDefaultPetConsoleAppOptions,
): Promise<void> {
	const aiPersistenceBootstrap = getDefaultAiPersistenceBootstrap();
	await aiPersistenceBootstrap.whenSettled();

	await mountPetConsoleApp(root, {
		appearance: options.appearance,
		bundledGalleryItems: options.bundledGalleryItems,
		installedAssetStoreIndex: options.installedAssetStoreIndex,
		installedAssetRegistry: options.installedAssetRegistry,
		...(options.appDataAssetStoreDriver ? { appDataAssetStoreDriver: options.appDataAssetStoreDriver } : {}),
		aiPersistenceBootstrap,
	});
}
