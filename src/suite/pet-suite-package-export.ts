import { loadAppDataAssetStoreIndex } from '../asset-store/pet-app-data-asset-store';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import { BUILT_IN_ASSET_REGISTRY, DEFAULT_SYSTEM_ASSET_IDS } from '../asset-store/pet-asset-registry';
import type { InstalledUserAssetEntry } from '../asset-store/pet-installed-asset-store';
import { readPetImageDataUrl } from '../asset-store/pet-image-data-url';
import { isTemplateSeededSuite } from './pet-suite-policy';
import type { PetGalleryItem, PetSuite, PetSuiteAvatar, SuiteAssetRef } from './pet-suite-model';
import type { PetSuitePackage } from './pet-suite-package-dto';
import {
  clonePetSuiteActionGroupsV2,
  materializePetSuiteActionGroupsV2,
  projectPetSuiteActionGroupsV2,
} from './pet-action-group-v2';
import {
  derivePetActionRoutesFromLegacy,
  type PetActionRoutesV1,
} from './pet-action-routes';
import { serializePetSuitePackageArchive } from './pet-suite-package-archive';
import { createUniquePackageAssetId } from './pet-suite-package-format';
import { createPortablePetAiPersona } from '../ai/pet-ai-persona';
import {
  createPetSuitePackageBundle,
  type PetSuitePackageAssetPayloads,
} from './pet-suite-package-bundle';
import {
  sanitizePetSuitePackageManifest,
  type PetSuitePackageActionGroup,
  type PetSuitePackageAppearanceRefs,
  type PetSuitePackageManifest,
  type PetSuitePackageManifestAssets,
  type PetSuitePackageManifestGalleryItem,
  type PetSuiteActionGroupsV2Portable,
} from './pet-suite-package-manifest';
import { collectSuiteAssetRefs } from './pet-suite-asset-catalog';
import { sanitizePetSpeechPoseConfig, type PetSpeechPoseConfig } from './pet-speech-pose';

export interface PetSuitePackageExportDriver {
  readIndexJson(): Promise<string | null>;
  readAssetBytes(asset: InstalledUserAssetEntry): Promise<Uint8Array | null>;
}

export async function exportPetSuitePackageArchive(
  suitePackage: PetSuitePackage,
  driver: PetSuitePackageExportDriver,
  exportSourceSuite?: PetSuite,
): Promise<Uint8Array | null> {
  const installedIndex = await loadAppDataAssetStoreIndex(driver);
  const installedAssetsById = new Map(installedIndex.assets.map((asset) => [asset.assetId, asset]));
  const appearanceRefs: PetSuitePackageAppearanceRefs = {};
  const manifestAssets: PetSuitePackageManifestAssets = {};
  const payloads: PetSuitePackageAssetPayloads = {};

  if (exportSourceSuite && hasUncataloguedUserReference(exportSourceSuite)) {
    return null;
  }
  const exportAppearanceRefs = resolveExportAppearanceRefs(exportSourceSuite, suitePackage.suite.appearanceRefs);
  const packagedAssetsByUserAssetId = new Map<string, string>();

  for (const [rawSlot, ref] of Object.entries(exportAppearanceRefs)) {
    const slot = rawSlot as PetVisualSlot;
    if (!ref) {
      continue;
    }

    if (ref.type === 'system') {
      appearanceRefs[slot] = { ...ref };
      continue;
    }

    const packageAssetId = await packageUserAsset({
      userAssetId: ref.assetId,
      packageAssetId: createPackageAssetId(slot),
      installedAssetsById,
      manifestAssets,
      payloads,
      packagedAssetsByUserAssetId,
      driver,
    });

    if (!packageAssetId) {
      return null;
    }

    appearanceRefs[slot] = { type: 'package', assetId: packageAssetId };
  }

  const galleryItems = await packageGalleryItems({
    galleryItems: exportSourceSuite?.galleryItems ?? [],
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  if (!galleryItems) {
    return null;
  }

  const avatar = await packageAvatar({
    avatar: suitePackage.suite.avatar,
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });
  if (suitePackage.suite.avatar && !avatar) return null;

  // Canonical groups and routes are the v3 manifest truth. Group ids,
  // material ids and route relations survive the roundtrip unchanged;
  // only local user asset ids are rewritten to package asset ids.
  const actionGroupsV2 = suitePackage.suite.actionGroupsV2
    ? clonePetSuiteActionGroupsV2(suitePackage.suite.actionGroupsV2)!
    : materializePetSuiteActionGroupsV2(
        projectPetSuiteActionGroupsV2({
          provenance: suitePackage.suite.provenance,
          appearanceRefs: suitePackage.suite.appearanceRefs,
          actionEditorActionGroupSettings: {},
          actionGroups: suitePackage.suite.actionGroups,
          createdActionGroups: suitePackage.suite.createdActionGroups,
          actionGroupMaterialPools: suitePackage.suite.actionGroupMaterialPools,
          removedActionEditorActionGroupIds: suitePackage.suite.removedActionEditorActionGroupIds,
          triggerBindings: suitePackage.suite.triggerBindings,
        }),
      );
  const actionRoutes: PetActionRoutesV1 = suitePackage.suite.actionRoutes ??
    derivePetActionRoutesFromLegacy({
      actionGroupsV2,
      triggerBindings: suitePackage.suite.triggerBindings,
    });
  const portableActionGroups = await packageActionGroupsV2({
    actionGroupsV2,
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  if (!portableActionGroups) {
    return null;
  }

  const speechPose = pruneSpeechPoseToPortableGroups(suitePackage.suite.speechPose, portableActionGroups);

  const manifest = sanitizePetSuitePackageManifest({
    format: suitePackage.format,
    version: suitePackage.version,
    metadata: suitePackage.metadata,
    suite: {
      name: suitePackage.suite.name,
      ...(suitePackage.suite.interactionProfile ? { interactionProfile: suitePackage.suite.interactionProfile } : {}),
      ...(speechPose ? { speechPose } : {}),
      ...(suitePackage.suite.provenance ? { provenance: suitePackage.suite.provenance } : {}),
      schedulerConfig: suitePackage.suite.schedulerConfig,
      ...(suitePackage.suite.idleMotionStyle ? { idleMotionStyle: suitePackage.suite.idleMotionStyle } : {}),
      actionTemplatePlaybackVersion: suitePackage.suite.actionTemplatePlaybackVersion,
      appearanceRefs,
      actionGroups: portableActionGroups,
      ...(suitePackage.suite.actionTemplates && suitePackage.suite.actionTemplates.length > 0
        ? { actionTemplates: suitePackage.suite.actionTemplates }
        : {}),
      actionRoutes,
      galleryItems,
      ...(avatar ? { avatar } : {}),
      // The private memory summary never leaves the device with a shared
      // package; only the portable persona projection is exported.
      ...(suitePackage.suite.aiPersona
        ? { aiPersona: createPortablePetAiPersona(suitePackage.suite.aiPersona) }
        : {}),
      ...(suitePackage.suite.chatStage
        ? { chatStage: suitePackage.suite.chatStage }
        : {}),
      ...(suitePackage.suite.knowledgeSkill
        ? { knowledgeSkill: suitePackage.suite.knowledgeSkill }
        : {}),
    },
    assets: manifestAssets,
  } satisfies PetSuitePackageManifest);

  if (!manifest) {
    return null;
  }

  const bundle = createPetSuitePackageBundle(manifest, payloads);
  if (!bundle) {
    return null;
  }

  const archiveBytes = await serializePetSuitePackageArchive(bundle);
  return archiveBytes.byteLength > 0 ? archiveBytes : null;
}

function hasUncataloguedUserReference(suite: PetSuite): boolean {
  const catalogued = new Set(
    suite.galleryItems.flatMap((item) => item.assetRef?.type === 'user'
      ? [item.assetRef.assetId]
      : item.assetId?.startsWith('user:') ? [item.assetId] : []),
  );
  return collectSuiteAssetRefs(suite).some((usage) =>
    usage.ref?.type === 'user' && !catalogued.has(usage.ref.assetId));
}

/**
 * Speaking poses carry stable group references only. Local data may keep the
 * id of a group that was deleted (it is skipped at projection time), so the
 * export prunes such ids: the manifest refuses dangling speaking candidates
 * like it refuses dangling routes, and a stale reference must not block
 * sharing the whole pet. An invalid local config is repaired to "never
 * configured" rather than exported.
 */
function pruneSpeechPoseToPortableGroups(
  speechPose: PetSpeechPoseConfig | undefined,
  actionGroups: PetSuiteActionGroupsV2Portable,
): PetSpeechPoseConfig | undefined {
  const sanitized = sanitizePetSpeechPoseConfig(speechPose);
  if (!sanitized) {
    return undefined;
  }
  // Removed built-in groups still have a lifecycle record in v3.
  const activeGroupIds = new Set(actionGroups.groups.filter((group) => group.lifecycle.state === 'active').map((group) => group.id));
  const actionGroupIds = sanitized.actionGroupIds.filter((actionGroupId) => activeGroupIds.has(actionGroupId));
  return actionGroupIds.length === sanitized.actionGroupIds.length
    ? sanitized
    : { ...sanitized, actionGroupIds };
}

async function packageAvatar({
  avatar,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  avatar: PetSuiteAvatar | undefined;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
  }): Promise<PetSuiteAvatar<{ type: 'system' | 'package'; assetId: string }> | undefined> {
  if (!avatar) return undefined;
  const packageRef = async (ref: SuiteAssetRef): Promise<SuiteAssetRef | { type: 'package'; assetId: string } | null> =>
    packageMaterialPoolAssetRef({ ref, installedAssetsById, manifestAssets, payloads, packagedAssetsByUserAssetId, driver });
  const assetRef = await packageRef(avatar.assetRef);
  if (!assetRef) return undefined;
  let source: NonNullable<PetSuiteAvatar<{ type: 'system' | 'package'; assetId: string }>['source']> | undefined;
  if (avatar.source) {
    const sourceRef = await packageRef(avatar.source.assetRef);
    if (!sourceRef) return undefined;
    source = { assetRef: sourceRef as { type: 'system' | 'package'; assetId: string }, crop: { ...avatar.source.crop } };
  }
  return { schemaVersion: 1, assetRef: assetRef as { type: 'system' | 'package'; assetId: string }, ...(source ? { source } : {}) };
}

async function packageActionGroupsV2({
  actionGroupsV2,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  actionGroupsV2: NonNullable<ReturnType<typeof clonePetSuiteActionGroupsV2>>;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<PetSuiteActionGroupsV2Portable | null> {
  const groups: PetSuitePackageActionGroup[] = [];

  for (const group of actionGroupsV2.groups) {
    const materials = [];
    for (const material of group.visual.materialPool.materials) {
      // The v3 writer has no clip table. A disabled binding must also survive export.
      if (material.clipRef) return null;
      const assetRef = await packageMaterialPoolAssetRef({
        ref: material.assetRef,
        installedAssetsById,
        manifestAssets,
        payloads,
        packagedAssetsByUserAssetId,
        driver,
      });
      if (material.assetRef.type === 'user' && !assetRef) {
        return null;
      }
      if (!assetRef) {
        continue;
      }

      materials.push({
        id: material.id,
        assetRef,
        enabled: material.enabled,
        ...(material.label ? { label: material.label } : {}),
        ...(typeof material.weight === 'number' ? { weight: material.weight } : {}),
        ...(material.tags ? { tags: [...material.tags] } : {}),
      });
    }

    groups.push({
      id: group.id,
      source: group.source,
      lifecycle: { ...group.lifecycle },
      display: { ...group.display },
      behavior: {
        stateGroupId: group.behavior.stateGroupId,
        trigger: { ...group.behavior.trigger },
        motion: { ...group.behavior.motion },
        duration: { ...group.behavior.duration },
        returnTarget: { ...group.behavior.returnTarget },
      },
      visual: {
        slotRef: group.visual.slotRef,
        materialPool: {
          ...(group.visual.materialPool.coverMaterialId
            ? { coverMaterialId: group.visual.materialPool.coverMaterialId }
            : {}),
          materials,
        },
      },
    });
  }

  return { version: 2, groups };
}

async function packageMaterialPoolAssetRef({
  ref,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  ref: SuiteAssetRef | null;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<SuiteAssetRef | { type: 'package'; assetId: string } | null> {
  if (!ref) {
    return null;
  }

  if (ref.type === 'system') {
    return { ...ref };
  }

  const packageAssetId = await packageUserAsset({
    userAssetId: ref.assetId,
    packageAssetId: createPackageAssetIdFromUserAssetId(ref.assetId),
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  return packageAssetId ? { type: 'package', assetId: packageAssetId } : null;
}

function resolveExportAppearanceRefs(
  exportSourceSuite: PetSuite | undefined,
  appearanceRefs: PetSuitePackageAppearanceRefs,
): PetSuitePackageAppearanceRefs {
  const hasRefs = Object.keys(appearanceRefs).length > 0;

  if (!isTemplateSeededSuite(exportSourceSuite) || hasRefs) {
    return appearanceRefs;
  }

  return Object.fromEntries(
    Object.entries(DEFAULT_SYSTEM_ASSET_IDS).map(([slot, assetId]) => [
      slot,
      { type: 'system', assetId },
    ]),
  ) as PetSuitePackageAppearanceRefs;
}

function createPackageAssetId(slot: PetVisualSlot): string {
  return slot;
}

async function packageGalleryItems({
  galleryItems,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  galleryItems: PetGalleryItem[];
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<PetSuitePackageManifestGalleryItem[] | null> {
  const manifestGalleryItems: PetSuitePackageManifestGalleryItem[] = [];

  for (const item of galleryItems) {
    const assetRef = await packageGalleryItemAssetRef({
      item,
      installedAssetsById,
      manifestAssets,
      payloads,
      packagedAssetsByUserAssetId,
      driver,
    });

    if (!assetRef) {
      return null;
    }

    manifestGalleryItems.push({
      id: item.id,
      name: item.name,
      originalImageName: item.originalImageName,
      userImageName: item.userImageName,
      ...(assetRef ? { assetRef } : {}),
    });
  }

  return manifestGalleryItems;
}

async function packageGalleryItemAssetRef({
  item,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  item: PetGalleryItem;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<SuiteAssetRef | { type: 'package'; assetId: string } | undefined> {
  const canonicalRef = item.assetRef;
  const legacyAssetId = item.assetId;
  if (canonicalRef?.type === 'system') {
    return { type: 'system', assetId: canonicalRef.assetId };
  }
  if (legacyAssetId?.startsWith('system:')) {
    return { type: 'system', assetId: legacyAssetId.slice('system:'.length) };
  }
  if (legacyAssetId && BUILT_IN_ASSET_REGISTRY[legacyAssetId]?.type === 'system') {
    return { type: 'system', assetId: legacyAssetId };
  }

  const userAssetId = canonicalRef?.type === 'user' ? canonicalRef.assetId : legacyAssetId;
  if (!userAssetId?.startsWith('user:')) {
    const payload = await readPetImageDataUrl(item.src);
    if (!payload) {
      return undefined;
    }

    const packageAssetId = createUniquePackageAssetId(
      createPackageAssetIdFromUserAssetId(item.id),
      manifestAssets,
    );
    const manifestAsset = {
      path: `assets/${packageAssetId}.${extensionForMime(payload.mime)}`,
      mime: payload.mime,
      size: payload.bytes.byteLength,
    };
    manifestAssets[packageAssetId] = manifestAsset;
    payloads[packageAssetId] = { ...manifestAsset, bytes: payload.bytes };
    return { type: 'package', assetId: packageAssetId };
  }

  const packageAssetId = await packageUserAsset({
    userAssetId,
    packageAssetId: createPackageAssetIdFromUserAssetId(userAssetId),
    installedAssetsById,
    manifestAssets,
    payloads,
    packagedAssetsByUserAssetId,
    driver,
  });

  return packageAssetId ? { type: 'package', assetId: packageAssetId } : undefined;
}

async function packageUserAsset({
  userAssetId,
  packageAssetId,
  installedAssetsById,
  manifestAssets,
  payloads,
  packagedAssetsByUserAssetId,
  driver,
}: {
  userAssetId: string;
  packageAssetId: string;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  payloads: PetSuitePackageAssetPayloads;
  packagedAssetsByUserAssetId: Map<string, string>;
  driver: PetSuitePackageExportDriver;
}): Promise<string | null> {
  const existingPackageAssetId = packagedAssetsByUserAssetId.get(userAssetId);
  if (existingPackageAssetId) {
    return existingPackageAssetId;
  }

  const installedAsset = installedAssetsById.get(userAssetId);
  if (!installedAsset) {
    return null;
  }

  const bytes = await driver.readAssetBytes(installedAsset);
  if (!bytes || bytes.byteLength === 0) {
    return null;
  }

  const uniquePackageAssetId = createUniquePackageAssetId(packageAssetId, manifestAssets);
  const path = `assets/${uniquePackageAssetId}.${extensionForMime(installedAsset.mime)}`;
  const manifestAsset = {
    path,
    mime: installedAsset.mime,
    size: bytes.byteLength,
  };

  manifestAssets[uniquePackageAssetId] = manifestAsset;
  payloads[uniquePackageAssetId] = {
    ...manifestAsset,
    bytes,
  };
  packagedAssetsByUserAssetId.set(userAssetId, uniquePackageAssetId);

  return uniquePackageAssetId;
}

function createPackageAssetIdFromUserAssetId(assetId: string): string {
  const assetIdParts = assetId.split('/');
  const rawAssetId = assetIdParts[assetIdParts.length - 1] ?? 'asset';
  return rawAssetId.replace(/[^A-Za-z0-9._~-]/g, '-').replace(/^-+/, '') || 'asset';
}

function extensionForMime(mime: InstalledUserAssetEntry['mime']): 'png' | 'webp' {
  return mime === 'image/png' ? 'png' : 'webp';
}
