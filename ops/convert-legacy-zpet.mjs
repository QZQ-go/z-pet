#!/usr/bin/env node
/**
 * Convert legacy `z-pet-suite` v1 / `zpet` v1 archives and `zpet` v2 packages
 * into the canonical `zpet` v3 format (neutral free-activity visual slots).
 *
 * The script is a developer ops tool: it is not referenced by `src/` runtime
 * code, the Tauri bundle, or the user-facing import path. Relationships the
 * legacy contract could not represent are derived on a best-effort basis and
 * every unprovable fact is reported as a warning instead of being silently
 * guessed.
 *
 * Usage:
 *   node ops/convert-legacy-zpet.mjs /path/Old.zpet
 *   node ops/convert-legacy-zpet.mjs /path/A.zpet /path/B.zpet --output-dir /tmp/zpet-v3
 *   node ops/convert-legacy-zpet.mjs /path/Old.zpet --output /path/New.v3.zpet --report /tmp/report.json
 *   node ops/convert-legacy-zpet.mjs /path/Old.zpet --output-format directory --output /tmp/OldPet
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { createPetSuitePackageBundleFromEntries, diagnosePetSuitePackageManifest } from './load-zpet-import-api.mjs';
import {
  isLegacyFreeActivitySlot,
  resolveLegacyFreeActivityAppliedActionId,
  upgradeLegacyFreeActivityGroup,
  upgradeLegacyFreeActivityTemplate,
} from './free-activity-upgrade-core.mjs';

const LEGACY_PACKAGE_FORMAT = 'z-pet-suite';
const ZPET_PACKAGE_FORMAT = 'zpet';
const ZPET_PACKAGE_VERSION = 3;
const LEGACY_ZPET_VERSION = 1;
const MANIFEST_ARCHIVE_PATH = 'manifest.json';
const ASSET_ARCHIVE_PATH_PREFIX = 'assets/';
const PREVIEW_ARCHIVE_PATH = 'thumbnails/preview.webp';
const FIXED_ARCHIVE_MTIME = new Date('1980-01-01T00:00:00Z');
const OUTPUT_FORMATS = new Set(['zpet', 'zip', 'directory']);

export const LEGACY_ZPET_CONVERSION_LIMITS = {
  manifestMaxBytes: 2 * 1024 * 1024,
  assetMaxBytes: 8 * 1024 * 1024,
  totalAssetMaxBytes: 512 * 1024 * 1024,
  archiveMaxBytes: 520 * 1024 * 1024,
  assetMaxCount: 2048,
  imageMaxDimension: 4096,
  pathMaxLength: 160,
  assetIdMaxLength: 80,
  metadataTextMaxLength: 80,
  actionGroupIdMaxLength: 128,
};
const LIMITS = LEGACY_ZPET_CONVERSION_LIMITS;

const SUPPORTED_VISUAL_SLOTS = [
  'idle',
  'working',
  'free-activity',
  'rest-phone',
  'rest-tiptoe',
  'rest-popsicle',
  'rest-looking',
  'feedback-head-pat',
  'feedback-shy',
  'feedback-phone-call',
  'feedback-thinking',
  'expression',
  'expression-singing',
  'expression-crying',
  'expression-angry',
  'expression-happy',
  'expression-sleepy',
  'expression-smug',
  'expression-confused',
];

const PET_TRIGGER_TOKENS = [
  'pet-click.head',
  'pet-click.body',
  'context-menu.feedback',
  'scheduler.free-activity',
  'ai.action.expression',
  'ai.action.expression-singing',
  'ai.action.expression-crying',
  'ai.action.expression-angry',
  'ai.action.expression-happy',
  'ai.action.expression-sleepy',
  'ai.action.expression-smug',
  'ai.action.expression-confused',
  'ai.expression.happy',
  'ai.expression.shy',
  'ai.presence.thinking',
  'ai.presence.working',
];

const SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID = 'scheduler.free-activity.pool';

const DEFAULT_PET_TRIGGER_BINDINGS = {
  'pet-click.head': 'feedback-head-pat',
  'pet-click.body': 'feedback-shy',
  'context-menu.feedback': 'feedback-phone-call',
  'scheduler.free-activity': SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
  'ai.action.expression': 'expression',
  'ai.action.expression-singing': 'expression-singing',
  'ai.action.expression-crying': 'expression-crying',
  'ai.action.expression-angry': 'expression-angry',
  'ai.action.expression-happy': 'expression-happy',
  'ai.action.expression-sleepy': 'expression-sleepy',
  'ai.action.expression-smug': 'expression-smug',
  'ai.action.expression-confused': 'expression-confused',
  'ai.expression.happy': 'expression-happy',
  'ai.expression.shy': 'feedback-shy',
  'ai.presence.thinking': 'feedback-thinking',
  'ai.presence.working': 'working',
};

// Canonical built-in action groups (id, state group, visual slot, display
// name) in editor order. Mirrors the src-side definitions closely enough for
// conversion; display strings are not a runtime contract.
const BUILT_IN_ACTION_GROUPS = [
  { id: 'idle', stateGroupId: 'idle', visualSlot: 'idle', name: '默认动作组' },
  { id: 'rest-phone', stateGroupId: 'free-activity', visualSlot: 'rest-phone', name: '手机动作组' },
  { id: 'rest-tiptoe', stateGroupId: 'free-activity', visualSlot: 'rest-tiptoe', name: '踮脚动作组' },
  { id: 'rest-popsicle', stateGroupId: 'free-activity', visualSlot: 'rest-popsicle', name: '冰棍动作组' },
  { id: 'feedback-head-pat', stateGroupId: 'user-feedback', visualSlot: 'feedback-head-pat', name: '摸头反馈组' },
  { id: 'feedback-shy', stateGroupId: 'user-feedback', visualSlot: 'feedback-shy', name: '害羞反馈组' },
  { id: 'feedback-phone-call', stateGroupId: 'user-feedback', visualSlot: 'feedback-phone-call', name: '电话反馈组' },
  { id: 'feedback-thinking', stateGroupId: 'user-feedback', visualSlot: 'feedback-thinking', name: '思考反馈组' },
  { id: 'expression', stateGroupId: 'expression', visualSlot: 'expression', name: '表情动作组' },
  { id: 'expression-singing', stateGroupId: 'expression', visualSlot: 'expression-singing', name: '唱歌表情组' },
  { id: 'expression-crying', stateGroupId: 'expression', visualSlot: 'expression-crying', name: '哭泣表情组' },
  { id: 'expression-angry', stateGroupId: 'expression', visualSlot: 'expression-angry', name: '生气表情组' },
  { id: 'expression-happy', stateGroupId: 'expression', visualSlot: 'expression-happy', name: '开心表情组' },
  { id: 'expression-sleepy', stateGroupId: 'expression', visualSlot: 'expression-sleepy', name: '困倦表情组' },
  { id: 'expression-smug', stateGroupId: 'expression', visualSlot: 'expression-smug', name: '得意表情组' },
  { id: 'expression-confused', stateGroupId: 'expression', visualSlot: 'expression-confused', name: '疑惑表情组' },
  { id: 'working', stateGroupId: 'working', visualSlot: 'working', name: '工作动作组' },
];

const BUILT_IN_ACTION_GROUP_IDS = new Set(BUILT_IN_ACTION_GROUPS.map((group) => group.id));

const V2_STATE_GROUP_IDS = new Set(['idle', 'free-activity', 'user-feedback', 'expression', 'working']);

// Legacy state group ids that predate the `user-feedback` rename.
const LEGACY_STATE_GROUP_ID_ALIASES = new Map([
  ['feedback', 'user-feedback'],
]);

const PACKAGE_ASSET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const PACKAGE_ASSET_PATH_PATTERN = /^assets\/[A-Za-z0-9][A-Za-z0-9._~/-]*\.(?:png|webp)$/i;
const ACTION_GROUP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const URL_PROTOCOL_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/;

export function convertLegacyZpetArchive(archiveBytes, options = {}) {
  const converted = convertLegacyZpetArchiveToDirectoryEntries(archiveBytes, options);

  return {
    bytes: serializeConvertedArchiveEntries(converted.entries),
    manifest: converted.manifest,
    summary: converted.summary,
    report: converted.report,
  };
}

export function convertLegacyZpetArchiveToDirectoryEntries(archiveBytes, options = {}) {
  if (archiveBytes.byteLength === 0 || archiveBytes.byteLength > LIMITS.archiveMaxBytes) {
    throw new Error('Archive is empty or too large.');
  }

  let files;
  try {
    files = unzipSync(archiveBytes);
  } catch (error) {
    throw new Error(`Archive could not be read as zip: ${error.message}`);
  }

  validateArchiveEntries(files);
  const manifestBytes = files[MANIFEST_ARCHIVE_PATH];
  if (!manifestBytes || manifestBytes.byteLength > LIMITS.manifestMaxBytes) {
    throw new Error('Archive is missing a valid manifest.json.');
  }
  let header;
  try {
    header = JSON.parse(strFromU8(manifestBytes));
  } catch {
    throw new Error('manifest.json is not valid JSON.');
  }
  if (header?.format === ZPET_PACKAGE_FORMAT && header?.version === 2) {
    const converted = convertV2PackageManifest(header, files, options);
    const entries = createConvertedDirectoryEntries(converted, files);
    return {
      entries,
      manifest: converted.manifest,
      summary: createConvertedSummary(converted),
      report: createConversionReport(converted, options),
    };
  }
  const legacyManifest = readLegacyManifest(files);
  const converted = convertLegacyManifest(legacyManifest, files, options);
  const entries = createConvertedDirectoryEntries(converted, files);

  return {
    entries,
    manifest: converted.manifest,
    summary: createConvertedSummary(converted),
    report: createConversionReport(converted, options),
  };
}

function convertV2PackageManifest(source, files, options) {
  const manifest = structuredClone(source);
  const warnings = [];
  const groups = manifest?.suite?.actionGroups?.groups;
  if (!Array.isArray(groups) || manifest.suite.actionGroups.version !== 2) {
    throw new Error('zpet v2 manifest is missing canonical action groups.');
  }
  const groupIds = new Set();
  manifest.suite.actionGroups.groups = groups.map((group) => {
    if (!group || typeof group.id !== 'string' || !isSafeActionGroupId(group.id) || groupIds.has(group.id)) {
      throw new Error('zpet v2 manifest contains an invalid or duplicate action group id.');
    }
    groupIds.add(group.id);
    if (typeof group.visual?.slotRef !== 'string' || !SUPPORTED_VISUAL_SLOTS.includes(group.visual.slotRef)) {
      throw new Error(`zpet v2 action group "${group.id}" has an unsupported visual slot.`);
    }
    if (isLegacyFreeActivitySlot(group.visual.slotRef) && BUILT_IN_ACTION_GROUPS.some((definition) => definition.name === group.display?.name)) {
      warnings.push(`action group "${group.id}" keeps display name "${group.display.name}" because its author/system-default origin is unproven; rename it manually if desired.`);
    }
    return upgradeLegacyFreeActivityGroup(group);
  });

  manifest.suite.appearanceRefs = remapLegacyAppearanceRefs(manifest.suite.appearanceRefs, warnings);

  if (Array.isArray(manifest.suite.actionTemplates)) {
    manifest.suite.actionTemplates = manifest.suite.actionTemplates.map(upgradeLegacyFreeActivityTemplate);
  }

  for (const route of manifest.suite.actionRoutes?.routes ?? []) {
    const selection = route?.selection;
    const refs = selection?.type === 'single'
      ? [selection.actionGroupId]
      : selection?.type === 'pool'
        ? selection.actionGroupIds
        : [];
    if (!Array.isArray(refs)) throw new Error(`zpet v2 route "${String(route?.id)}" has an invalid selection.`);
    if (refs.some((id) => typeof id !== 'string' || !groupIds.has(id))) {
      throw new Error(`zpet v2 route "${String(route?.id)}" references a missing action group.`);
    }
  }

  for (const asset of Object.values(manifest.assets ?? {})) {
    if (!asset || typeof asset.path !== 'string' || !files[asset.path] || files[asset.path].byteLength !== asset.size) {
      throw new Error('zpet v2 manifest references a missing or size-mismatched asset.');
    }
  }

  manifest.version = ZPET_PACKAGE_VERSION;
  const converted = {
    manifest,
    previewPath: files[PREVIEW_ARCHIVE_PATH] && isValidPackageImagePayload(files[PREVIEW_ARCHIVE_PATH], 'image/webp')
      ? PREVIEW_ARCHIVE_PATH
      : undefined,
    warnings,
    inputFormat: 'zpet v2',
    changes: collectChangedFields(source, manifest),
  };
  return converted;
}

function remapLegacyAppearanceRefs(refs, warnings) {
  const remapped = {};
  for (const [slot, ref] of Object.entries(refs ?? {})) {
    const target = isLegacyFreeActivitySlot(slot) ? 'free-activity' : slot;
    if (remapped[target] && JSON.stringify(remapped[target]) !== JSON.stringify(ref)) {
      warnings.push(`legacy appearance ref for "${slot}" was omitted because multiple old rest slots cannot share one neutral visual slot; group materials remain preserved.`);
    } else {
      remapped[target] = ref;
    }
  }
  return remapped;
}

function collectChangedFields(before, after, path = '') {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .flatMap((key) => collectChangedFields(before[key], after[key], path ? `${path}.${key}` : key));
  }
  return [{ path, before: before ?? null, after: after ?? null }];
}

function readLegacyManifest(files) {
  const manifestBytes = files[MANIFEST_ARCHIVE_PATH];
  if (!manifestBytes || manifestBytes.byteLength > LIMITS.manifestMaxBytes) {
    throw new Error('Archive is missing a valid manifest.json.');
  }

  let manifest;
  try {
    manifest = JSON.parse(strFromU8(manifestBytes));
  } catch (error) {
    throw new Error(`manifest.json is not valid JSON: ${error.message}`);
  }

  if (manifest?.format === ZPET_PACKAGE_FORMAT && manifest?.version === ZPET_PACKAGE_VERSION) {
    throw new Error('Archive is already zpet v3; no legacy conversion is needed.');
  }

  const isLegacyZpetV1 = manifest?.format === ZPET_PACKAGE_FORMAT && manifest?.version === LEGACY_ZPET_VERSION;
  const isLegacySuite = manifest?.format === LEGACY_PACKAGE_FORMAT && manifest?.version === LEGACY_ZPET_VERSION;
  if (!isLegacyZpetV1 && !isLegacySuite) {
    throw new Error(`Unsupported legacy package format: ${String(manifest?.format)} v${String(manifest?.version)}.`);
  }

  if (typeof manifest.suite !== 'object' || manifest.suite === null) {
    throw new Error('Legacy manifest is missing suite data.');
  }

  if (typeof manifest.assets !== 'object' || manifest.assets === null || Array.isArray(manifest.assets)) {
    throw new Error('Legacy manifest is missing asset data.');
  }

  return manifest;
}

function convertLegacyManifest(legacyManifest, files, options) {
  const warnings = [];
  const suiteName = sanitizePortableText(legacyManifest.suite.name, LIMITS.metadataTextMaxLength)
    ?? basename(options.inputPath ?? 'Imported Pet', extname(options.inputPath ?? ''))
    ?? 'Imported Pet';
  const assetRecords = readAssetRecords(legacyManifest.assets, files);
  const appearanceRefs = convertAppearanceRefs(legacyManifest.suite.appearanceRefs, assetRecords);
  if (!appearanceRefs.idle && assetRecords.idle) {
    appearanceRefs.idle = { type: 'package', assetId: 'idle' };
  }

  const galleryItems = convertGalleryItems(legacyManifest.suite.galleryItems, assetRecords);
  ensureAllAssetsHaveGalleryItems(galleryItems, assetRecords);

  const { actionGroups, triggerBindings, changes: groupChanges } = convertActionGroupsV2(legacyManifest.suite, {
    appearanceRefs,
    assetRecords,
    warnings,
  });
  const actionRoutes = deriveActionRoutes(triggerBindings, actionGroups, warnings);
  const neutralAppearanceRefs = remapLegacyAppearanceRefs(appearanceRefs, warnings);
  const usedAssetIds = collectReferencedPackageAssetIds({
    appearanceRefs,
    actionGroups,
    galleryItems,
  });

  for (const assetId of Object.keys(assetRecords)) {
    if (!usedAssetIds.has(assetId)) {
      warnings.push(`asset "${assetId}" is not referenced by any appearance slot, gallery item or action group; it stays in the package as a gallery candidate.`);
    }
  }

  const assets = Object.fromEntries(
    Object.entries(assetRecords)
      .map(([assetId, record]) => [
        assetId,
        {
          path: record.path,
          mime: record.mime,
          size: record.size,
        },
      ]),
  );

  validateConvertedAssets(assets, usedAssetIds);

  return {
    manifest: {
      format: ZPET_PACKAGE_FORMAT,
      version: ZPET_PACKAGE_VERSION,
      metadata: {
        id: createMetadataId(suiteName),
        name: suiteName,
        author: '',
        version: '2.0.0',
        description: '',
      },
      suite: {
        name: suiteName,
        schedulerConfig: convertSchedulerConfig(legacyManifest.suite),
        appearanceRefs: neutralAppearanceRefs,
        actionGroups,
        actionRoutes,
        galleryItems,
        ...(legacyManifest.suite.actionTemplatePlaybackVersion === 2
          ? { actionTemplatePlaybackVersion: 2 }
          : {}),
        ...(Array.isArray(legacyManifest.suite.actionTemplates)
          ? { actionTemplates: legacyManifest.suite.actionTemplates.map(upgradeLegacyFreeActivityTemplate) }
          : {}),
        ...(typeof legacyManifest.suite.aiPersona === 'object' && legacyManifest.suite.aiPersona !== null
          ? { aiPersona: legacyManifest.suite.aiPersona }
          : {}),
      },
      assets,
    },
    changes: [...groupChanges].concat(
      Object.keys(appearanceRefs).flatMap((slot) => isLegacyFreeActivitySlot(slot)
        ? [{ path: `suite.appearanceRefs.${slot}`, before: slot, after: 'free-activity' }]
        : []),
      Array.isArray(legacyManifest.suite.actionTemplates)
        ? legacyManifest.suite.actionTemplates.flatMap((template) => isLegacyFreeActivitySlot(template?.baseSlot)
          ? [{ path: `suite.actionTemplates.${template.id}.baseSlot`, before: template.baseSlot, after: 'free-activity' }]
          : [])
        : [],
    ),
    previewPath: files[PREVIEW_ARCHIVE_PATH] && isValidPackageImagePayload(files[PREVIEW_ARCHIVE_PATH], 'image/webp')
      ? PREVIEW_ARCHIVE_PATH
      : undefined,
    warnings,
    inputFormat: `${String(legacyManifest.format)} v${String(legacyManifest.version)}`,
  };
}

function convertActionGroupsV2(legacySuite, { appearanceRefs, assetRecords, warnings }) {
  const settings = sanitizePlainObject(legacySuite.actionEditorActionGroupSettings);
  const legacyDurationFallbackMs = Number.isFinite(Number(legacySuite.restConfig?.restDurationMs))
    ? Math.round(Number(legacySuite.restConfig.restDurationMs))
    : undefined;
  const activeGroupsById = new Map();
  const appendLegacyGroup = (group, source) => {
    if (typeof group !== 'object' || group === null) {
      return;
    }
    if (typeof group.id !== 'string' || !isSafeActionGroupId(group.id)) {
      warnings.push(`legacy action group with invalid id "${String(group.id)}" was dropped.`);
      return;
    }
    if (activeGroupsById.has(group.id)) {
      warnings.push(`duplicate legacy action group id "${group.id}" was ignored; the first definition was retained.`);
      return;
    }
    activeGroupsById.set(group.id, { group, source });
  };

  if (Array.isArray(legacySuite.actionGroups)) {
    for (const group of legacySuite.actionGroups) {
      appendLegacyGroup(group, 'explicit');
    }
  }
  if (Array.isArray(legacySuite.createdActionGroups)) {
    for (const group of legacySuite.createdActionGroups) {
      appendLegacyGroup(group, 'created');
    }
  }

  const removedIds = Array.isArray(legacySuite.removedActionEditorActionGroupIds)
    ? legacySuite.removedActionEditorActionGroupIds.filter((id) => typeof id === 'string')
    : [];
  const materialPoolsByActionGroupId = new Map(
    (Array.isArray(legacySuite.actionGroupMaterialPools) ? legacySuite.actionGroupMaterialPools : [])
      .filter((pool) => typeof pool === 'object' && pool !== null && typeof pool.actionGroupId === 'string')
      .map((pool) => [pool.actionGroupId, pool]),
  );

  const groups = [];
  const changes = [];
  const seenGroupIds = new Set();

  const projectGroup = ({ legacyGroup, definition, source, lifecycleState }) => {
    const id = legacyGroup?.id ?? definition.id;
    if (seenGroupIds.has(id)) {
      return;
    }
    seenGroupIds.add(id);

    const visualSlot = resolveVisualSlot(legacyGroup, definition, warnings);
    const legacyVisualSlot = typeof legacyGroup?.visualSlot === 'string'
      ? legacyGroup.visualSlot
      : definition?.visualSlot;
    const setting = settings[legacyVisualSlot] ?? settings[visualSlot];
    const durationMs = sanitizePositiveInteger(
      legacyGroup?.durationMs ?? setting?.durationMs
        ?? (isLegacyFreeActivitySlot(legacyVisualSlot) ? legacyDurationFallbackMs : undefined),
      5000,
    );
    const selectedAppliedActionId = resolveLegacyFreeActivityAppliedActionId(
      legacyVisualSlot,
      legacyGroup?.selectedAppliedActionId ?? setting?.selectedAppliedActionId ?? null,
    );
    if (isLegacyFreeActivitySlot(legacyVisualSlot)) {
      if (legacyVisualSlot !== visualSlot) {
        changes.push({ path: `suite.actionGroups.${id}.visualSlot`, before: legacyVisualSlot, after: visualSlot });
      }
      const configuredActionId = legacyGroup?.selectedAppliedActionId ?? setting?.selectedAppliedActionId ?? null;
      if (configuredActionId === null && selectedAppliedActionId !== null) {
        changes.push({ path: `suite.actionGroups.${id}.selectedAppliedActionId`, before: null, after: selectedAppliedActionId });
      }
      if (
        legacyGroup?.durationMs === undefined
        && setting?.durationMs === undefined
        && legacyDurationFallbackMs !== undefined
      ) {
        changes.push({ path: `suite.actionGroups.${id}.durationMs`, before: null, after: durationMs });
      }
    }
    const stateGroupId = resolveStateGroupId(legacyGroup, definition, visualSlot, warnings);
    const name = sanitizePortableText(legacyGroup?.name, LIMITS.metadataTextMaxLength) ?? definition?.name ?? id;
    const materialPool = projectMaterialPool({
      actionGroupId: id,
      legacyGroup,
      definition,
      visualSlot: legacyVisualSlot ?? visualSlot,
      materialPool: materialPoolsByActionGroupId.get(id),
      appearanceRefs,
      assetRecords,
      fallbackLabel: name,
      warnings,
    });

    groups.push({
      id,
      source,
      lifecycle: { state: lifecycleState },
      display: {
        name,
        ...(sanitizePortableText(legacyGroup?.description, LIMITS.metadataTextMaxLength)
          ? { description: sanitizePortableText(legacyGroup.description, LIMITS.metadataTextMaxLength) }
          : {}),
      },
      behavior: {
        stateGroupId,
        trigger: { triggerRef: null },
        motion: { selectedAppliedActionId: selectedAppliedActionId ?? null },
        duration: { type: 'fixed', durationMs },
        returnTarget: { type: stateGroupId === 'user-feedback' ? 'previous' : 'idle' },
      },
      visual: {
        slotRef: visualSlot,
        materialPool,
      },
    });
  };

  // Explicit and created groups win over synthesized defaults.
  for (const [id, entry] of activeGroupsById) {
    const definition = BUILT_IN_ACTION_GROUPS.find((candidate) => candidate.id === id);
    projectGroup({
      legacyGroup: entry.group,
      definition,
      source: definition ? 'system' : 'imported',
      lifecycleState: 'active',
    });
  }

  // Synthesized built-ins keep v1 packages without explicit action groups
  // importable; every built-in that is neither active nor removed is added
  // so the v3 manifest describes the same default behaviour the app would
  // have projected.
  for (const definition of BUILT_IN_ACTION_GROUPS) {
    if (seenGroupIds.has(definition.id) || removedIds.includes(definition.id)) {
      continue;
    }
    projectGroup({ legacyGroup: undefined, definition, source: 'system', lifecycleState: 'active' });
  }

  for (const removedId of removedIds) {
    if (seenGroupIds.has(removedId)) {
      continue;
    }
    const definition = BUILT_IN_ACTION_GROUPS.find((candidate) => candidate.id === removedId);
    if (!definition) {
      warnings.push(`removed action group id "${removedId}" is not a built-in group and cannot be reconstructed; it was dropped.`);
      continue;
    }
    projectGroup({ legacyGroup: undefined, definition, source: 'system', lifecycleState: 'removed' });
  }

  const triggerBindings = resolveTriggerBindings(legacySuite.triggerBindings, groups, warnings);

  return { actionGroups: { version: 2, groups }, triggerBindings, changes };
}

function resolveVisualSlot(legacyGroup, definition, warnings) {
  const candidate = typeof legacyGroup?.visualSlot === 'string' ? legacyGroup.visualSlot : definition?.visualSlot;
  if (candidate && SUPPORTED_VISUAL_SLOTS.includes(candidate)) {
    return isLegacyFreeActivitySlot(candidate) ? 'free-activity' : candidate;
  }

  const fallback = isLegacyFreeActivitySlot(definition?.visualSlot) ? 'free-activity' : definition?.visualSlot ?? 'idle';
  warnings.push(`action group "${String(legacyGroup?.id ?? definition?.id)}" has unsupported visual slot "${String(candidate)}"; it was converted to "${fallback}".`);
  return fallback;
}

function resolveStateGroupId(legacyGroup, definition, visualSlot, warnings) {
  const raw = typeof legacyGroup?.stateGroupId === 'string' ? legacyGroup.stateGroupId : definition?.stateGroupId;
  const mapped = LEGACY_STATE_GROUP_ID_ALIASES.get(raw) ?? raw;
  if (mapped && V2_STATE_GROUP_IDS.has(mapped)) {
    return mapped;
  }

  const fallback = visualSlot === 'free-activity' || isLegacyFreeActivitySlot(visualSlot)
    ? 'free-activity'
    : visualSlot.startsWith('feedback-')
      ? 'user-feedback'
      : visualSlot.startsWith('expression')
        ? 'expression'
        : visualSlot === 'working'
          ? 'working'
          : 'idle';
  warnings.push(`action group "${String(legacyGroup?.id ?? definition?.id)}" has unknown state group "${String(raw)}"; it was converted to "${fallback}".`);
  return fallback;
}

function projectMaterialPool({
  actionGroupId,
  legacyGroup,
  definition,
  visualSlot,
  materialPool,
  appearanceRefs,
  assetRecords,
  fallbackLabel,
  warnings,
}) {
  if (materialPool && Array.isArray(materialPool.materialRefs)) {
    const materials = materialPool.materialRefs.flatMap((materialRef) => {
      const assetRef = sanitizePackageRef(materialRef?.assetRef, assetRecords);
      if (!assetRef) {
        warnings.push(`material for action group "${actionGroupId}" references an asset outside this package; the material was dropped.`);
        return [];
      }

      return [{
        id: createMaterialId(actionGroupId, assetRef.type, assetRef.assetId),
        assetRef,
        enabled: materialRef.enabled === true,
        ...(sanitizePortableText(materialRef.label, LIMITS.metadataTextMaxLength)
          ? { label: sanitizePortableText(materialRef.label, LIMITS.metadataTextMaxLength) }
          : {}),
      }];
    });
    if (materials.length === 0) {
      warnings.push(`action group "${actionGroupId}" has an empty material pool; its route will be unavailable until materials are added.`);
    }
    const coverAssetRef = materialPool.coverAssetRef
      ? sanitizePackageRef(materialPool.coverAssetRef, assetRecords)
      : undefined;
    const coverMaterial = coverAssetRef
      ? materials.find((material) => material.assetRef.assetId === coverAssetRef.assetId)
      : undefined;

    return {
      ...(materials[0] ? { coverMaterialId: (coverMaterial ?? materials[0]).id } : {}),
      materials,
    };
  }

  const legacyAssetRef = typeof legacyGroup?.assetRef === 'object' && legacyGroup.assetRef !== null
    ? legacyGroup.assetRef
    : undefined;
  const assetRef = sanitizePackageRef(legacyAssetRef, assetRecords)
    ?? (appearanceRefs[visualSlot]?.type === 'package' ? appearanceRefs[visualSlot] : undefined);
  if (!assetRef) {
    // Built-in groups keep the v1 implicit fallback: the app borrowed the
    // system default asset for the slot. The v2 manifest says so explicitly
    // instead of silently borrowing on the receiving side.
    if (definition) {
      const systemMaterial = {
        id: createMaterialId(actionGroupId, 'system', `default-pet/${definition.id}`),
        assetRef: { type: 'system', assetId: `default-pet/${definition.id}` },
        enabled: true,
        ...(fallbackLabel ? { label: fallbackLabel } : {}),
      };
      return {
        coverMaterialId: systemMaterial.id,
        materials: [systemMaterial],
      };
    }

    warnings.push(`action group "${actionGroupId ?? legacyGroup?.id}" has no package material (no asset ref, material pool or appearance slot); it was converted with an empty material pool.`);
    return { materials: [] };
  }

  const material = {
    id: createMaterialId(actionGroupId, assetRef.type, assetRef.assetId),
    assetRef,
    enabled: true,
    ...(fallbackLabel ? { label: fallbackLabel } : {}),
  };

  return {
    coverMaterialId: material.id,
    materials: [material],
  };
}

function resolveTriggerBindings(rawBindings, groups, warnings) {
  const bindings = { ...DEFAULT_PET_TRIGGER_BINDINGS };
  if (typeof rawBindings === 'object' && rawBindings !== null) {
    for (const [token, actionGroupId] of Object.entries(rawBindings)) {
      if (!PET_TRIGGER_TOKENS.includes(token)) {
        warnings.push(`trigger binding has unknown token "${token}"; it was dropped.`);
        continue;
      }
      bindings[token] = typeof actionGroupId === 'string' ? actionGroupId : null;
    }
  }

  // Warn about bindings the v1 contract could not fully represent: a group
  // bound by several tokens kept only its first reverse-projected entry.
  const activeGroupIds = new Set(
    groups.filter((group) => group.lifecycle.state === 'active').map((group) => group.id),
  );
  const tokensByGroupId = new Map();
  for (const token of PET_TRIGGER_TOKENS) {
    const actionGroupId = bindings[token];
    if (!actionGroupId || actionGroupId === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID) {
      continue;
    }
    if (!activeGroupIds.has(actionGroupId)) {
      warnings.push(`trigger "${token}" is bound to action group "${actionGroupId}" which is missing or removed; the route was dropped.`);
      continue;
    }
    const tokens = tokensByGroupId.get(actionGroupId) ?? [];
    tokens.push(token);
    tokensByGroupId.set(actionGroupId, tokens);
  }
  for (const [actionGroupId, tokens] of tokensByGroupId) {
    if (tokens.length > 1) {
    warnings.push(`action group "${actionGroupId}" is bound by ${tokens.length} triggers (${tokens.join(', ')}); v3 routes preserve every entry, which v1 packages could only represent for the first token.`);
    }
  }

  return bindings;
}

function deriveActionRoutes(triggerBindings, actionGroupsContainer, warnings) {
  const activeGroupsById = new Map(
    actionGroupsContainer.groups
      .filter((group) => group.lifecycle.state === 'active')
      .map((group) => [group.id, group]),
  );
  const routes = [];

  for (const token of PET_TRIGGER_TOKENS) {
    const boundActionGroupId = triggerBindings[token];
    if (!boundActionGroupId) {
      continue;
    }

    if (
      token === 'scheduler.free-activity' &&
      boundActionGroupId === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
    ) {
      const poolGroupIds = actionGroupsContainer.groups
        .filter((group) => group.lifecycle.state === 'active' && group.behavior.stateGroupId === 'free-activity')
        .map((group) => group.id);
      if (poolGroupIds.length === 0) {
        warnings.push('scheduler.free-activity is bound to the legacy pool sentinel but the package has no active free-activity groups; the route was dropped.');
        continue;
      }

      routes.push({
        id: `route:${token}`,
        trigger: { token },
        selection: {
          type: 'pool',
          actionGroupIds: poolGroupIds,
          policy: 'shuffle-bag',
          avoidImmediateRepeat: true,
        },
        completion: { type: 'return', target: 'idle' },
      });
      continue;
    }

    const group = activeGroupsById.get(boundActionGroupId);
    if (!group) {
      // resolveTriggerBindings already warned for these.
      continue;
    }

    routes.push({
      id: `route:${token}`,
      trigger: { token },
      selection: { type: 'single', actionGroupId: group.id },
      completion: { type: 'return', target: group.behavior.returnTarget.type },
    });
  }

  return { version: 1, routes };
}

function readAssetRecords(rawAssets, files) {
  const assetRecords = {};
  let totalAssetBytes = 0;

  for (const [rawAssetId, rawAsset] of Object.entries(rawAssets)) {
    const assetId = rawAssetId.trim();
    if (!isSafePackageAssetId(assetId)) {
      throw new Error(`Invalid asset id: ${rawAssetId}`);
    }
    if (typeof rawAsset !== 'object' || rawAsset === null) {
      throw new Error(`Invalid asset metadata: ${assetId}`);
    }

    const path = typeof rawAsset.path === 'string' ? rawAsset.path.trim() : '';
    const mime = rawAsset.mime;
    const size = Math.round(rawAsset.size);
    if (!isSafePackageAssetPath(path)) {
      throw new Error(`Invalid asset path for ${assetId}: ${path}`);
    }
    if (mime !== 'image/png' && mime !== 'image/webp') {
      throw new Error(`Unsupported asset mime for ${assetId}: ${String(mime)}`);
    }
    if (!isMatchingPackageAssetMime(path, mime)) {
      throw new Error(`Asset path and mime do not match for ${assetId}: ${path}`);
    }
    if (!Number.isFinite(size) || size <= 0) {
      throw new Error(`Invalid asset size for ${assetId}.`);
    }

    const bytes = files[path];
    if (!bytes) {
      throw new Error(`Missing asset payload for ${assetId}: ${path}`);
    }
    if (bytes.byteLength !== size) {
      throw new Error(`Asset size mismatch for ${assetId}: manifest=${size}, actual=${bytes.byteLength}`);
    }
    if (bytes.byteLength > LIMITS.assetMaxBytes) {
      throw new Error(`Asset is too large: ${assetId}`);
    }
    if (!isValidPackageImagePayload(bytes, mime)) {
      throw new Error(`Asset image header or dimensions are invalid: ${assetId}`);
    }

    totalAssetBytes += bytes.byteLength;
    assetRecords[assetId] = { path, mime, size, bytes };
  }

  if (Object.keys(assetRecords).length === 0) {
    throw new Error('Legacy manifest does not declare any assets.');
  }
  if (Object.keys(assetRecords).length > LIMITS.assetMaxCount) {
    throw new Error(`Legacy manifest declares too many assets. Limit: ${LIMITS.assetMaxCount}`);
  }
  if (totalAssetBytes > LIMITS.totalAssetMaxBytes) {
    throw new Error(`Legacy assets are too large in total. Limit: ${LIMITS.totalAssetMaxBytes}`);
  }

  return assetRecords;
}

function convertAppearanceRefs(rawRefs, assetRecords) {
  if (typeof rawRefs !== 'object' || rawRefs === null) {
    return {};
  }

  const refs = {};
  for (const slot of SUPPORTED_VISUAL_SLOTS) {
    const ref = sanitizePackageRef(rawRefs[slot], assetRecords);
    if (ref) {
      refs[slot] = ref;
    }
  }
  return refs;
}

function convertGalleryItems(rawItems, assetRecords) {
  if (!Array.isArray(rawItems)) {
    return [];
  }

  const usedIds = new Set();
  return rawItems.flatMap((item, index) => {
    if (typeof item !== 'object' || item === null) {
      return [];
    }

    const assetRef = sanitizePackageRef(item.assetRef, assetRecords)
      ?? inferPackageRefFromLegacyAssetId(item.assetId, assetRecords);
    if (!assetRef) {
      return [];
    }

    const fallbackName = assetRef.assetId;
    const id = createUniqueGalleryId(
      sanitizePortableText(item.id, LIMITS.metadataTextMaxLength) ?? `gallery-${assetRef.assetId}-${index}`,
      usedIds,
    );
    const name = sanitizePortableText(item.name, LIMITS.metadataTextMaxLength) ?? fallbackName;
    const originalImageName = sanitizePortableText(item.originalImageName, LIMITS.metadataTextMaxLength)
      ?? basename(assetRecords[assetRef.assetId].path);
    const userImageName = sanitizePortableText(item.userImageName, LIMITS.metadataTextMaxLength) ?? '';

    return [{
      id,
      name,
      originalImageName,
      userImageName,
      assetRef,
    }];
  });
}

function ensureAllAssetsHaveGalleryItems(galleryItems, assetRecords) {
  const referencedIds = new Set(
    galleryItems
      .map((item) => item.assetRef?.assetId)
      .filter(Boolean),
  );
  const usedGalleryIds = new Set(galleryItems.map((item) => item.id));

  for (const [assetId, record] of Object.entries(assetRecords)) {
    if (referencedIds.has(assetId)) {
      continue;
    }

    galleryItems.push({
      id: createUniqueGalleryId(`gallery-${assetId}`, usedGalleryIds),
      name: assetId,
      originalImageName: basename(record.path),
      userImageName: '',
      assetRef: { type: 'package', assetId },
    });
  }
}

function collectReferencedPackageAssetIds({ appearanceRefs, actionGroups, galleryItems }) {
  const ids = new Set();
  for (const ref of Object.values(appearanceRefs)) {
    if (ref?.type === 'package') {
      ids.add(ref.assetId);
    }
  }
  for (const item of galleryItems) {
    if (item.assetRef?.type === 'package') {
      ids.add(item.assetRef.assetId);
    }
  }
  for (const group of actionGroups.groups) {
    for (const material of group.visual.materialPool.materials) {
      if (material.assetRef?.type === 'package') {
        ids.add(material.assetRef.assetId);
      }
    }
  }
  return ids;
}

function validateConvertedAssets(assets, usedAssetIds) {
  const assetIds = Object.keys(assets);
  if (assetIds.length === 0) {
    throw new Error('Converted package would not contain any referenced assets.');
  }

  for (const assetId of usedAssetIds) {
    if (!assets[assetId]) {
      throw new Error(`Converted package references a missing asset: ${assetId}`);
    }
  }
}

function createConvertedSummary(converted) {
  return {
    packageName: converted.manifest.metadata.name,
    suiteName: converted.manifest.suite.name,
    assetCount: Object.keys(converted.manifest.assets).length,
    galleryItemCount: converted.manifest.suite.galleryItems.length,
    appearanceSlotCount: Object.keys(converted.manifest.suite.appearanceRefs).length,
    actionGroupCount: converted.manifest.suite.actionGroups.groups.length,
    routeCount: converted.manifest.suite.actionRoutes.routes.length,
    warningCount: converted.warnings.length,
    hasPreview: Boolean(converted.previewPath),
  };
}

function createConversionReport(converted, options) {
  return {
    inputFormat: converted.inputFormat,
    inputPath: options.inputPath ?? null,
    outputFormat: 'zpet',
    outputVersion: ZPET_PACKAGE_VERSION,
    summary: createConvertedSummary(converted),
    warnings: converted.warnings,
    ...(converted.changes ? { changes: converted.changes } : {}),
    derived: {
      actionGroupsVersion: 2,
      actionRoutesVersion: 1,
      notes: converted.inputFormat === 'zpet v2' ? [
        'group, material, asset and route identities and author fields were preserved',
        'legacy free-activity slots and custom template bases were neutralized; implicit old motion defaults were materialized',
      ] : [
        'action routes were derived from legacy trigger bindings; multi-trigger groups now keep every entry',
        'material identities were regenerated as stable ids; legacy pools carried no material ids',
      ],
    },
  };
}

function createConvertedDirectoryEntries(converted, files) {
  const entries = {
    [MANIFEST_ARCHIVE_PATH]: strToU8(JSON.stringify(converted.manifest, null, 2)),
  };

  for (const [assetId, asset] of Object.entries(converted.manifest.assets)) {
    entries[asset.path] = files[asset.path];
    if (!entries[asset.path]) {
      throw new Error(`Missing asset bytes while serializing: ${assetId}`);
    }
  }

  if (converted.previewPath) {
    entries[converted.previewPath] = files[converted.previewPath];
  }

  if (!createPetSuitePackageBundleFromEntries(entries)) {
    const issue = diagnosePetSuitePackageManifest(JSON.stringify(converted.manifest));
    throw new Error(`Converted package failed canonical validation: ${issue?.reason ?? JSON.stringify(issue) ?? 'invalid package'}.`);
  }

  return entries;
}

function serializeConvertedArchiveEntries(entries) {
  const archiveEntries = {};
  for (const [path, bytes] of Object.entries(entries)) {
    archiveEntries[path] = [
      bytes,
      {
        level: path === MANIFEST_ARCHIVE_PATH ? 6 : 0,
        mtime: FIXED_ARCHIVE_MTIME,
      },
    ];
  }

  return zipSync(archiveEntries, { level: 6, mtime: FIXED_ARCHIVE_MTIME });
}

function convertSchedulerConfig(legacySuite) {
  if (typeof legacySuite.schedulerConfig === 'object' && legacySuite.schedulerConfig !== null) {
    return {
      freeActivityDelayMs: sanitizePositiveInteger(legacySuite.schedulerConfig.freeActivityDelayMs, 20000),
      freeActivityDelayJitterMs: sanitizeNonNegativeInteger(legacySuite.schedulerConfig.freeActivityDelayJitterMs, 2000),
    };
  }

  const restConfig = legacySuite.restConfig;
  if (typeof restConfig !== 'object' || restConfig === null) {
    return {
      freeActivityDelayMs: 20000,
      freeActivityDelayJitterMs: 2000,
    };
  }

  return {
    freeActivityDelayMs: sanitizePositiveInteger(restConfig.idleRestDelayMs, 20000),
    freeActivityDelayJitterMs: sanitizeNonNegativeInteger(restConfig.idleRestDelayJitterMs, 2000),
  };
}

function sanitizePlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

function sanitizePackageRef(value, assetRecords) {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  if (value.type !== 'package') {
    return undefined;
  }

  const assetId = typeof value.assetId === 'string' ? value.assetId.trim() : '';
  if (!isSafePackageAssetId(assetId) || !assetRecords[assetId]) {
    return undefined;
  }

  return { type: 'package', assetId };
}

function inferPackageRefFromLegacyAssetId(value, assetRecords) {
  if (typeof value !== 'string') {
    return undefined;
  }

  const assetId = Object.keys(assetRecords).find((candidate) => value.endsWith(`/${candidate}`));
  return assetId ? { type: 'package', assetId } : undefined;
}

function sanitizePortableText(value, maxLength) {
  if (typeof value !== 'string') {
    return null;
  }

  const text = value.trim();
  if (text.length === 0 || text.length > maxLength || /[\u0000-\u001f\u007f]/u.test(text)) {
    return null;
  }
  if (URL_PROTOCOL_PATTERN.test(text) || /^(?:\/|[A-Za-z]:[\\/])/u.test(text)) {
    return null;
  }

  return text;
}

function createMetadataId(name) {
  const normalized = name
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9._~-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, LIMITS.metadataTextMaxLength);

  return normalized || `legacy-${hashString(name)}`;
}

function createUniqueGalleryId(candidate, usedIds) {
  let id = candidate;
  let index = 2;
  while (usedIds.has(id)) {
    id = `${candidate}-${index}`;
    index += 1;
  }
  usedIds.add(id);
  return id;
}

// Mirrors createPersistedMaterialId in src/suite/pet-action-group-v2.ts so
// converted material ids stay stable across repeated conversions.
function createMaterialId(actionGroupId, assetRefType, assetId) {
  return `mat_${hashStableString(`${actionGroupId}:${assetRefType}:${assetId}:0`)}`;
}

function hashStableString(value) {
  let hash = 0x811c9dc5;

  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(36);
}

function validateArchiveEntries(files) {
  const paths = Object.keys(files);
  const totalBytes = Object.values(files).reduce((total, bytes) => total + bytes.byteLength, 0);
  if (totalBytes > LIMITS.archiveMaxBytes) {
    throw new Error(`Archive is too large. Limit: ${LIMITS.archiveMaxBytes}`);
  }

  for (const path of paths) {
    if (
      path !== MANIFEST_ARCHIVE_PATH
      && path !== PREVIEW_ARCHIVE_PATH
      && !isSafeArchiveAssetPath(path)
    ) {
      throw new Error(`Unexpected or unsafe archive entry: ${path}`);
    }
  }
}

function isSafePackageAssetId(assetId) {
  return assetId.length > 0
    && assetId.length <= LIMITS.assetIdMaxLength
    && PACKAGE_ASSET_ID_PATTERN.test(assetId);
}

function isSafeActionGroupId(actionGroupId) {
  return actionGroupId.length > 0
    && actionGroupId.length <= LIMITS.actionGroupIdMaxLength
    && ACTION_GROUP_ID_PATTERN.test(actionGroupId);
}

function isSafePackageAssetPath(path) {
  return path.length > 0
    && path.length <= LIMITS.pathMaxLength
    && !path.includes('\0')
    && !path.startsWith('/')
    && !URL_PROTOCOL_PATTERN.test(path)
    && !path.includes('\\')
    && path.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    && PACKAGE_ASSET_PATH_PATTERN.test(path);
}

function isSafeArchiveAssetPath(path) {
  return path.startsWith(ASSET_ARCHIVE_PATH_PREFIX)
    && isSafePackageAssetPath(path);
}

function isMatchingPackageAssetMime(path, mime) {
  const normalizedPath = path.toLowerCase();
  return normalizedPath.endsWith('.png') ? mime === 'image/png' : mime === 'image/webp';
}

function isValidPackageImagePayload(bytes, mime) {
  const dimensions = mime === 'image/png' ? readPngDimensions(bytes) : readWebpDimensions(bytes);
  return dimensions !== null
    && dimensions.width > 0
    && dimensions.height > 0
    && dimensions.width <= LIMITS.imageMaxDimension
    && dimensions.height <= LIMITS.imageMaxDimension;
}

function readPngDimensions(bytes) {
  if (
    bytes.byteLength < 24
    || bytes[0] !== 0x89
    || bytes[1] !== 0x50
    || bytes[2] !== 0x4e
    || bytes[3] !== 0x47
    || bytes[4] !== 0x0d
    || bytes[5] !== 0x0a
    || bytes[6] !== 0x1a
    || bytes[7] !== 0x0a
    || readUint32BE(bytes, 8) !== 13
    || bytes[12] !== 0x49
    || bytes[13] !== 0x48
    || bytes[14] !== 0x44
    || bytes[15] !== 0x52
  ) {
    return null;
  }

  return {
    width: readUint32BE(bytes, 16),
    height: readUint32BE(bytes, 20),
  };
}

function readWebpDimensions(bytes) {
  if (
    bytes.byteLength < 16
    || bytes[0] !== 0x52
    || bytes[1] !== 0x49
    || bytes[2] !== 0x46
    || bytes[3] !== 0x46
    || bytes[8] !== 0x57
    || bytes[9] !== 0x45
    || bytes[10] !== 0x42
    || bytes[11] !== 0x50
  ) {
    return null;
  }

  const chunkType = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (chunkType === 'VP8X') {
    if (bytes.byteLength < 30) {
      return null;
    }

    return {
      width: readUint24LE(bytes, 24) + 1,
      height: readUint24LE(bytes, 27) + 1,
    };
  }

  if (chunkType === 'VP8 ' && bytes.byteLength >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return {
      width: readUint16LE(bytes, 26) & 0x3fff,
      height: readUint16LE(bytes, 28) & 0x3fff,
    };
  }

  if (chunkType === 'VP8L' && bytes.byteLength >= 25 && bytes[20] === 0x2f) {
    return {
      width: (((bytes[22] & 0x3f) << 8) | bytes[21]) + 1,
      height: (((bytes[24] & 0x0f) << 10) | (bytes[23] << 2) | ((bytes[22] & 0xc0) >> 6)) + 1,
    };
  }

  return null;
}

function readUint32BE(bytes, offset) {
  return (
    bytes[offset] * 0x1000000
    + ((bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3])
  ) >>> 0;
}

function readUint24LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function readUint16LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function sanitizePositiveInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : fallback;
}

function sanitizeNonNegativeInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : fallback;
}

function hashString(value) {
  let hash = 0;
  for (const character of value) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return hash.toString(36);
}

function parseArgs(argv) {
  const args = {
    inputs: [],
    output: null,
    outputDir: null,
    outputFormat: 'zpet',
    report: null,
    force: false,
    dryRun: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg === '--output' && index + 1 < argv.length) {
      args.output = resolve(argv[++index]);
    } else if (arg.startsWith('--output=')) {
      args.output = resolve(arg.slice('--output='.length));
    } else if (arg === '--output-dir' && index + 1 < argv.length) {
      args.outputDir = resolve(argv[++index]);
    } else if (arg.startsWith('--output-dir=')) {
      args.outputDir = resolve(arg.slice('--output-dir='.length));
    } else if (arg === '--output-format' && index + 1 < argv.length) {
      args.outputFormat = argv[++index];
    } else if (arg.startsWith('--output-format=')) {
      args.outputFormat = arg.slice('--output-format='.length);
    } else if (arg === '--report' && index + 1 < argv.length) {
      args.report = resolve(argv[++index]);
    } else if (arg.startsWith('--report=')) {
      args.report = resolve(arg.slice('--report='.length));
    } else if (arg === '--force') {
      args.force = true;
    } else if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      args.inputs.push(resolve(arg));
    }
  }

  if (args.output && args.outputDir) {
    throw new Error('Use either --output or --output-dir, not both.');
  }
  if (args.output && args.inputs.length !== 1) {
    throw new Error('--output can only be used with exactly one input package.');
  }
  if (args.report && args.inputs.length !== 1) {
    throw new Error('--report can only be used with exactly one input package.');
  }
  if (!OUTPUT_FORMATS.has(args.outputFormat)) {
    throw new Error(`Unsupported --output-format: ${args.outputFormat}. Use zpet, zip, or directory.`);
  }

  return args;
}

function resolveOutputTarget(inputPath, args) {
  if (args.output) {
    return args.output;
  }

  const inputDirectory = dirname(inputPath);
  const outputDirectory = args.outputDir ?? inputDirectory;
  const inputBaseName = basename(inputPath, extname(inputPath));
  if (args.outputFormat === 'directory') {
    return join(outputDirectory, inputBaseName);
  }

  return join(outputDirectory, `${inputBaseName}.v3.${args.outputFormat}`);
}

function writeOutput(result, outputTarget, args) {
  if (args.outputFormat === 'directory') {
    writeDirectory(result.entries, outputTarget, args);
    return;
  }

  if (existsSync(outputTarget) && !args.force) {
    throw new Error(`Output already exists: ${outputTarget}. Use --force to overwrite.`);
  }

  atomicWriteFile(outputTarget, serializeConvertedArchiveEntries(result.entries));
}

function writeDirectory(entries, outputDirectory, args) {
  if (existsSync(outputDirectory)) {
    if (!args.force) {
      throw new Error(`Output directory already exists: ${outputDirectory}. Use --force to overwrite.`);
    }
    if (!statSync(outputDirectory).isDirectory()) {
      throw new Error(`Output path exists but is not a directory: ${outputDirectory}`);
    }
  }

  mkdirSync(dirname(outputDirectory), { recursive: true });
  const staging = mkdtempSync(join(dirname(outputDirectory), '.zpet-convert-'));
  const prepared = join(staging, 'prepared');
  const previous = join(staging, 'previous');
  let displaced = false;
  let preserveStaging = false;
  try {
    for (const [path, bytes] of Object.entries(entries)) {
      const outputPath = join(prepared, path);
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, bytes);
    }
    if (existsSync(outputDirectory)) {
      renameSync(outputDirectory, previous);
      displaced = true;
    }
    try {
      renameSync(prepared, outputDirectory);
    } catch (error) {
      if (displaced) {
        try {
          renameSync(previous, outputDirectory);
        } catch (restoreError) {
          preserveStaging = true;
          throw new Error(`Output replacement and restoration failed; preserved original directory at ${previous}: ${restoreError.message}`);
        }
      }
      throw error;
    }
  } finally {
    if (!preserveStaging) rmSync(staging, { recursive: true, force: true });
  }
}

function atomicWriteFile(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  const staging = mkdtempSync(join(dirname(path), '.zpet-convert-'));
  try {
    const prepared = join(staging, 'prepared');
    writeFileSync(prepared, bytes);
    renameSync(prepared, path);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function canonicalWritePath(path) {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(canonicalWritePath(parent), basename(path));
}

function assertSafeDestinations(args) {
  for (const input of args.inputs) {
    if (!existsSync(input)) throw new Error(`Input package does not exist: ${input}`);
  }
  const inputs = args.inputs.map((path) => realpathSync(path));
  const outputs = args.inputs.map((path) => canonicalWritePath(resolveOutputTarget(path, args)));
  const report = args.report ? canonicalWritePath(args.report) : null;
  for (const output of outputs) {
    for (const input of inputs) {
      const fromOutput = relative(output, input);
      if (output === input || (args.outputFormat === 'directory' && !fromOutput.startsWith(`..${sep}`) && fromOutput !== '..')) {
        throw new Error('Output must not overwrite an input package or contain an input package.');
      }
    }
  }
  if (new Set(outputs).size !== outputs.length) throw new Error('Multiple inputs resolve to the same output target.');
  const reportInOutputDirectory = report && args.outputFormat === 'directory' && outputs.some((output) => {
    const fromOutput = relative(output, report);
    return !fromOutput.startsWith(`..${sep}`) && fromOutput !== '..';
  });
  if (report && (inputs.includes(report) || outputs.includes(report) || reportInOutputDirectory)) {
    throw new Error('Report must not overwrite an input package or output package.');
  }
  if (report && existsSync(report) && !args.force && !args.dryRun) throw new Error('Report already exists. Use --force to overwrite.');
}

function writeReport(result, reportPath, inputPath) {
  mkdirSync(dirname(reportPath), { recursive: true });
  atomicWriteFile(reportPath, JSON.stringify(
    { ...result.report, inputPath, outputFormatPath: reportPath },
    null,
    2,
  ));
}

function printUsage() {
  console.log(`Usage:
  node ops/convert-legacy-zpet.mjs <legacy.zpet> [...more.zpet]
  node ops/convert-legacy-zpet.mjs <legacy.zpet> --output <converted.v3.zpet>
  node ops/convert-legacy-zpet.mjs <legacy.zpet> [...more.zpet] --output-dir <dir>
  node ops/convert-legacy-zpet.mjs <legacy.zpet> --output-format directory --output <authoring-dir>
  node ops/convert-legacy-zpet.mjs <legacy.zpet> --report <conversion-report.json>

Options:
  --dry-run       Validate and print the conversion summary without writing files.
  --force         Overwrite existing output files.
  --output        Output path for a single input package.
  --output-dir    Parent output directory for one or more input packages.
  --output-format Output carrier: zpet, zip, or directory. Defaults to zpet.
  --report        Write a machine-readable conversion report (warnings included).
`);
}

function run() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.inputs.length === 0) {
    printUsage();
    process.exitCode = args.help ? 0 : 1;
    return;
  }

  assertSafeDestinations(args);

  for (const inputPath of args.inputs) {
    if (!existsSync(inputPath)) {
      throw new Error(`Input package does not exist: ${inputPath}`);
    }

    const outputTarget = resolveOutputTarget(inputPath, args);

    const result = convertLegacyZpetArchiveToDirectoryEntries(readFileSync(inputPath), { inputPath });
    console.log(`${inputPath}`);
    console.log(`  input format: ${result.report.inputFormat}`);
    console.log(`  suite: ${result.summary.suiteName}`);
    console.log(`  assets: ${result.summary.assetCount}, gallery: ${result.summary.galleryItemCount}, appearance slots: ${result.summary.appearanceSlotCount}`);
    console.log(`  action groups: ${result.summary.actionGroupCount}, routes: ${result.summary.routeCount}, warnings: ${result.summary.warningCount}`);
    console.log(`  output format: ${args.outputFormat}`);
    for (const change of result.report.changes ?? []) {
      console.log(`  change: ${change.path}: ${JSON.stringify(change.before)} -> ${JSON.stringify(change.after)}`);
    }

    for (const warning of result.report.warnings) {
      console.log(`  warning: ${warning}`);
    }

    if (!args.dryRun) {
      writeOutput(result, outputTarget, args);
      console.log(`  wrote: ${outputTarget}`);
      if (args.report) {
        writeReport(result, args.report, inputPath);
        console.log(`  report: ${args.report}`);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
