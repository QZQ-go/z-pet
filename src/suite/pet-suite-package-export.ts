import { readBundledPetClipPage } from '../asset-store/pet-clip-assets';
import { sha256Hex } from '../asset-store/pet-sha256';
import { BUILT_IN_CLIP_PAGE_BYTES } from '../asset-store/pet-bundled-clip-pages';
import { InvalidPackage, measureClips, type PetPackageClip } from './pet-suite-clip-manifest';
import { loadAppDataAssetStoreIndex } from '../asset-store/pet-app-data-asset-store';
import type { PetVisualSlot } from '../asset-store/pet-appearance';
import { BUILT_IN_ASSET_REGISTRY, DEFAULT_SYSTEM_ASSET_IDS } from '../asset-store/pet-asset-registry';
import { buildInstalledUserAssetRegistry, isUserAssetId, type InstalledAssetStoreIndex, type InstalledUserAssetEntry } from '../asset-store/pet-installed-asset-store';
import { resolveSuiteAvatarIdleSource } from './resolve-suite-avatar-src';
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
import { createUniquePackageAssetId, ZPET_PACKAGE_LIMITS } from './pet-suite-package-format';
import { createPortablePetAiPersona } from '../ai/pet-ai-persona';
import {
  createPetSuitePackageBundle, listPackagePortraitRefs,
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
  const plan = planPetSuitePackageExport(suitePackage, installedIndex, exportSourceSuite);
  if (!plan.ok) return null;
  const { manifest, sources } = plan;
  const payloads: PetSuitePackageAssetPayloads = {};
  for (const [id, source] of sources) {
    const asset = manifest.assets[id];
    const bytes = source.kind === 'bundled' ? await readBundledPetClipPage(source.assetId)
      : source.kind === 'inline' ? (await readPetImageDataUrl(source.src))?.bytes
      : await driver.readAssetBytes(source.entry);
    if (!bytes || bytes.length !== asset.size) return null;
    if (source.kind === 'sheet' && source.entry.sha256 && await sha256Hex(bytes) !== source.entry.sha256) return null;
    payloads[id] = { ...asset, bytes };
  }
  const bundle = createPetSuitePackageBundle(manifest, payloads);
  if (!bundle) {
    return null;
  }

  const archiveBytes = await serializePetSuitePackageArchive(bundle);
  return archiveBytes.byteLength > 0 ? archiveBytes : null;
}

type ExportSource =
  | { kind: 'portrait' | 'sheet'; entry: InstalledUserAssetEntry }
  | { kind: 'bundled'; assetId: string }
  | { kind: 'inline'; src: string };

export type SuiteExportIssue =
  | 'asset-count' | 'asset-bytes' | 'clip-budget' | 'manifest-size' | 'invalid-manifest'
  | 'missing-idle' | 'missing-asset';

/** The editor and archive writer share the exact same IDs, deduplication,
 * page ownership and manifest validation. Planning performs no binary I/O. */
export function planPetSuitePackageExport(
  suitePackage: PetSuitePackage,
  installedIndex: InstalledAssetStoreIndex,
  exportSourceSuite?: PetSuite,
): { ok: true; manifest: PetSuitePackageManifest; sources: Map<string, ExportSource> }
 | { ok: false; issue: SuiteExportIssue } {
  const installedAssetsById = new Map(installedIndex.assets.map((asset) => [asset.assetId, asset]));
  const appearanceRefs: PetSuitePackageAppearanceRefs = {};
  const manifestAssets: PetSuitePackageManifestAssets = {};
  const sources = new Map<string, ExportSource>();

  if (exportSourceSuite && hasUncataloguedUserReference(exportSourceSuite)) {
    return { ok: false, issue: 'missing-asset' };
  }
  const exportAppearanceRefs = resolveExportAppearanceRefs(exportSourceSuite, suitePackage, installedIndex);
  if (suitePackage.version === 4 && !exportAppearanceRefs.idle) return { ok: false, issue: 'missing-idle' };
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

    const packageAssetId = packageUserAsset({
      userAssetId: ref.assetId,
      packageAssetId: createPackageAssetId(slot),
      installedAssetsById,
      manifestAssets,
      sources,
      packagedAssetsByUserAssetId,
    });

    if (!packageAssetId) {
      return { ok: false, issue: 'missing-asset' };
    }

    appearanceRefs[slot] = { type: 'package', assetId: packageAssetId };
  }

  const galleryItems = packageGalleryItems({
    galleryItems: exportSourceSuite?.galleryItems ?? [],
    installedAssetsById,
    manifestAssets,
    sources,
    packagedAssetsByUserAssetId,
  });

  if (!galleryItems) {
    return { ok: false, issue: 'missing-asset' };
  }

  const avatar = packageAvatar({
    avatar: suitePackage.suite.avatar,
    installedAssetsById,
    manifestAssets,
    sources,
    packagedAssetsByUserAssetId,
  });
  if (suitePackage.suite.avatar && !avatar) return { ok: false, issue: 'missing-asset' };

  // Both package versions carry canonical groups and routes. Group ids,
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
  const portableActionGroups = packageActionGroupsV2({
    actionGroupsV2,
    packageVersion: suitePackage.version,
    installedAssetsById,
    manifestAssets,
    sources,
    packagedAssetsByUserAssetId,
  });

  if (!portableActionGroups) {
    return { ok: false, issue: 'missing-asset' };
  }

  const clips: Record<string, PetPackageClip> = {};
  if (suitePackage.suite.clips) {
    if (suitePackage.version !== 4) return { ok: false, issue: 'invalid-manifest' };
    // Both a freshly seeded suite and its normalized, reloaded copy must
    // assign the same archive page IDs, independent of object key order.
    for (const id of Object.keys(suitePackage.suite.clips).sort()) {
      const clip = suitePackage.suite.clips[id];
      const pages: string[] = [];
      // System pages travel as actual payloads too. Every package page has
      // exactly one owner, even when two declarations share identical bytes.
      for (const ref of clip.pages) {
        if (sources.size >= ZPET_PACKAGE_LIMITS.assetMaxCount) return { ok: false, issue: 'asset-count' };
        const pageId = createUniquePackageAssetId(`clip-page-${sources.size}`, manifestAssets);
        let size: number;
        if (ref.type === 'system') {
          size = BUILT_IN_CLIP_PAGE_BYTES[ref.assetId];
          if (!size) return { ok: false, issue: 'missing-asset' };
          sources.set(pageId, { kind: 'bundled', assetId: ref.assetId });
        } else {
          const entry = installedAssetsById.get(ref.assetId);
          if (!entry || entry.mime !== 'image/webp' || packagedAssetsByUserAssetId.has(ref.assetId)
            || (entry.imageSize && (entry.imageSize.width !== clip.width * clip.columns
              || entry.imageSize.height !== clip.height * clip.rows))) {
            return { ok: false, issue: 'missing-asset' };
          }
          size = entry.size;
          sources.set(pageId, { kind: 'sheet', entry });
        }
        manifestAssets[pageId] = { path: `assets/${pageId}.webp`, mime: 'image/webp', size };
        pages.push(pageId);
      }
      clips[id] = { ...clip, pages };
    }
  }

  const assets = Object.values(manifestAssets);
  if (assets.length > ZPET_PACKAGE_LIMITS.assetMaxCount) return { ok: false, issue: 'asset-count' };
  if (assets.some(asset => asset.size > ZPET_PACKAGE_LIMITS.assetMaxBytes)
      || assets.reduce((sum, asset) => sum + asset.size, 0) > ZPET_PACKAGE_LIMITS.totalAssetMaxBytes) {
    return { ok: false, issue: 'asset-bytes' };
  }

  const speechPose = pruneSpeechPoseToPortableGroups(suitePackage.suite.speechPose, portableActionGroups);

  const candidate: PetSuitePackageManifest = {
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
      ...(suitePackage.version === 4 ? { clips } : {}),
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
  };
  const manifest = sanitizePetSuitePackageManifest(candidate);
  if (!manifest) {
    // The normal parser deliberately reports one generic failure. Preserve
    // its shared budget diagnostics for authors choosing a replacement.
    if (suitePackage.version === 4) {
      try {
        measureClips(candidate, clips, new Set(listPackagePortraitRefs(candidate)), null);
      } catch (error) {
        if (error instanceof InvalidPackage && error.code === 'clip-budget') return { ok: false, issue: 'clip-budget' };
      }
    }
    return { ok: false, issue: 'invalid-manifest' };
  }
  if (new TextEncoder().encode(JSON.stringify(manifest)).length > ZPET_PACKAGE_LIMITS.manifestMaxBytes) {
    return { ok: false, issue: 'manifest-size' };
  }
  return { ok: true, manifest, sources };
}

function hasUncataloguedUserReference(suite: PetSuite): boolean {
  const catalogued = new Set(
    suite.galleryItems.flatMap((item) => item.assetRef?.type === 'user'
      ? [item.assetRef.assetId]
      : item.assetId?.startsWith('user:') ? [item.assetId] : []),
  );
  return collectSuiteAssetRefs(suite).some((usage) =>
    usage.role !== 'clip-page' && usage.ref?.type === 'user' && !catalogued.has(usage.ref.assetId));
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

function packageAvatar({
  avatar,
  installedAssetsById,
  manifestAssets,
  sources,
  packagedAssetsByUserAssetId,
}: {
  avatar: PetSuiteAvatar | undefined;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  sources: Map<string, ExportSource>;
  packagedAssetsByUserAssetId: Map<string, string>;
}): PetSuiteAvatar<{ type: 'system' | 'package'; assetId: string }> | undefined {
  if (!avatar) return undefined;
  const packageRef = (ref: SuiteAssetRef): SuiteAssetRef | { type: 'package'; assetId: string } | null =>
    packageMaterialPoolAssetRef({ ref, installedAssetsById, manifestAssets, sources, packagedAssetsByUserAssetId });
  const assetRef = packageRef(avatar.assetRef);
  if (!assetRef) return undefined;
  let source: NonNullable<PetSuiteAvatar<{ type: 'system' | 'package'; assetId: string }>['source']> | undefined;
  if (avatar.source) {
    const sourceRef = packageRef(avatar.source.assetRef);
    if (!sourceRef) return undefined;
    source = { assetRef: sourceRef as { type: 'system' | 'package'; assetId: string }, crop: { ...avatar.source.crop } };
  }
  return { schemaVersion: 1, assetRef: assetRef as { type: 'system' | 'package'; assetId: string }, ...(source ? { source } : {}) };
}

function packageActionGroupsV2({
  actionGroupsV2,
  packageVersion,
  installedAssetsById,
  manifestAssets,
  sources,
  packagedAssetsByUserAssetId,
}: {
  actionGroupsV2: NonNullable<ReturnType<typeof clonePetSuiteActionGroupsV2>>;
  packageVersion: 3 | 4;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  sources: Map<string, ExportSource>;
  packagedAssetsByUserAssetId: Map<string, string>;
}): PetSuiteActionGroupsV2Portable | null {
  const groups: PetSuitePackageActionGroup[] = [];

  for (const group of actionGroupsV2.groups) {
    const materials = [];
    for (const material of group.visual.materialPool.materials) {
      const assetRef = packageMaterialPoolAssetRef({
        ref: material.assetRef,
        installedAssetsById,
        manifestAssets,
        sources,
        packagedAssetsByUserAssetId,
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
        ...(material.clipRef ? { clipRef: { ...material.clipRef } } : {}),
        ...(material.label ? { label: material.label } : {}),
        ...(typeof material.weight === 'number' ? { weight: material.weight } : {}),
        ...(material.tags ? { tags: [...material.tags] } : {}),
      });
    }

    const lines = packageVersion === 3
      ? group.lines?.filter((line) => !('cues' in line))
      : group.lines;
    const descriptions = packageVersion === 3
      ? group.descriptions?.filter((description) => !('cues' in description))
      : group.descriptions;
    groups.push({
      id: group.id,
      source: group.source,
      lifecycle: { ...group.lifecycle },
      display: { ...group.display },
      ...(lines?.length ? { lines } : {}),
      ...(descriptions?.length ? { descriptions } : {}),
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

function packageMaterialPoolAssetRef({
  ref,
  installedAssetsById,
  manifestAssets,
  sources,
  packagedAssetsByUserAssetId,
}: {
  ref: SuiteAssetRef | null;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  sources: Map<string, ExportSource>;
  packagedAssetsByUserAssetId: Map<string, string>;
}): SuiteAssetRef | { type: 'package'; assetId: string } | null {
  if (!ref) {
    return null;
  }

  if (ref.type === 'system') {
    return { ...ref };
  }

  const packageAssetId = packageUserAsset({
    userAssetId: ref.assetId,
    packageAssetId: createPackageAssetIdFromUserAssetId(ref.assetId),
    installedAssetsById,
    manifestAssets,
    sources,
    packagedAssetsByUserAssetId,
  });

  return packageAssetId ? { type: 'package', assetId: packageAssetId } : null;
}

function resolveExportAppearanceRefs(
  exportSourceSuite: PetSuite | undefined,
  suitePackage: PetSuitePackage,
  installedIndex: InstalledAssetStoreIndex,
): PetSuitePackageAppearanceRefs {
  const { appearanceRefs } = suitePackage.suite;
  // A v3 author may have supplied the idle pose solely as a V2 material.
  // A newly bound clip makes this a v4 export, which requires its stable ref.
  if (suitePackage.version === 4 && !appearanceRefs.idle) {
    const idle = resolveSuiteAvatarIdleSource(suitePackage.suite, buildInstalledUserAssetRegistry(installedIndex));
    if (idle?.assetRef) return { ...appearanceRefs, idle: idle.assetRef };
  }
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

// A generated avatar uses its installed asset key as its gallery ID. Missing
// gallery entries can also be filled in with the original local suite ID,
// which survives a copy. Keep authored IDs and only remap these local keys.
function portableGalleryId(item: PetGalleryItem, packageId: string, reserved: Set<string>): string {
  const ref = item.assetRef?.type === 'user' ? item.assetRef.assetId : item.assetId;
  const generated = (ref?.startsWith('user:imported/') && item.id.endsWith('-gallery-' + ref.split('/').pop())
      && (item.id.startsWith(item.suiteId + '-gallery-') || /^(?:ext-[\da-f]{16}|suite-[\da-f-]{36})-gallery-/i.test(item.id)))
    || (ref?.startsWith('user:') && item.id.endsWith('-asset-' + ref.replace(/[^A-Za-z0-9._~-]+/g, '-')))
    || isUserAssetId(item.id);
  if (!generated) return item.id;
  const base = 'gallery-' + packageId;
  let id = base;
  for (let suffix = 2; reserved.has(id); suffix++) id = base + '-' + suffix;
  reserved.add(id);
  return id;
}

function packageGalleryItems({
  galleryItems,
  installedAssetsById,
  manifestAssets,
  sources,
  packagedAssetsByUserAssetId,
}: {
  galleryItems: PetGalleryItem[];
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  sources: Map<string, ExportSource>;
  packagedAssetsByUserAssetId: Map<string, string>;
}): PetSuitePackageManifestGalleryItem[] | null {
  const manifestGalleryItems: PetSuitePackageManifestGalleryItem[] = [];
  const reserved = new Set(galleryItems.map(item => item.id));

  for (const item of galleryItems) {
    const assetRef = packageGalleryItemAssetRef({
      item,
      installedAssetsById,
      manifestAssets,
      sources,
      packagedAssetsByUserAssetId,
    });

    if (!assetRef) {
      return null;
    }

    manifestGalleryItems.push({
      id: portableGalleryId(item, assetRef.assetId, reserved),
      name: item.name,
      originalImageName: item.originalImageName,
      userImageName: item.userImageName,
      ...(assetRef ? { assetRef } : {}),
    });
  }

  return manifestGalleryItems;
}

function packageGalleryItemAssetRef({
  item,
  installedAssetsById,
  manifestAssets,
  sources,
  packagedAssetsByUserAssetId,
}: {
  item: PetGalleryItem;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  sources: Map<string, ExportSource>;
  packagedAssetsByUserAssetId: Map<string, string>;
}): SuiteAssetRef | { type: 'package'; assetId: string } | undefined {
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
    // Legacy gallery data URLs are base64-only. Count bytes without
    // decoding, then use the ordinary data URL reader at archive time.
    const match = /^data:image\/(webp|png);base64,([a-z0-9+/]+)={0,2}$/iu.exec(item.src);
    if (!match) return undefined;
    const mime = match[1].toLowerCase() === 'webp' ? 'image/webp' as const : 'image/png' as const;
    const size = Math.floor(match[2].length * 3 / 4);
    const packageAssetId = createUniquePackageAssetId(
      createPackageAssetIdFromUserAssetId(item.id),
      manifestAssets,
    );
    const manifestAsset = {
      path: `assets/${packageAssetId}.${extensionForMime(mime)}`,
      mime, size,
    };
    manifestAssets[packageAssetId] = manifestAsset;
    sources.set(packageAssetId, { kind: 'inline', src: item.src });
    return { type: 'package', assetId: packageAssetId };
  }

  const packageAssetId = packageUserAsset({
    userAssetId,
    packageAssetId: createPackageAssetIdFromUserAssetId(userAssetId),
    installedAssetsById,
    manifestAssets,
    sources,
    packagedAssetsByUserAssetId,
  });

  return packageAssetId ? { type: 'package', assetId: packageAssetId } : undefined;
}

function packageUserAsset({
  userAssetId,
  packageAssetId,
  installedAssetsById,
  manifestAssets,
  sources,
  packagedAssetsByUserAssetId,
}: {
  userAssetId: string;
  packageAssetId: string;
  installedAssetsById: Map<string, InstalledUserAssetEntry>;
  manifestAssets: PetSuitePackageManifestAssets;
  sources: Map<string, ExportSource>;
  packagedAssetsByUserAssetId: Map<string, string>;
}): string | null {
  const existingPackageAssetId = packagedAssetsByUserAssetId.get(userAssetId);
  if (existingPackageAssetId) {
    return existingPackageAssetId;
  }

  const installedAsset = installedAssetsById.get(userAssetId);
  if (!installedAsset) {
    return null;
  }

  const uniquePackageAssetId = createUniquePackageAssetId(packageAssetId, manifestAssets);
  const path = `assets/${uniquePackageAssetId}.${extensionForMime(installedAsset.mime)}`;
  const manifestAsset = {
    path,
    mime: installedAsset.mime,
    size: installedAsset.size,
  };

  manifestAssets[uniquePackageAssetId] = manifestAsset;
  sources.set(uniquePackageAssetId, { kind: 'portrait', entry: installedAsset });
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
