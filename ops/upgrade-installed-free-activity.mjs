#!/usr/bin/env node
/**
 * Offline, explicitly scoped preferences preparation for ZP-2026-0167 E.
 * Never writes an AppLocalData store in place or increments its revision.
 * Back up/verify the stopped instance and commit the reviewed candidate through
 * the preferences repository separately. Old clients must not save this data.
 *
 * node ops/upgrade-installed-free-activity.mjs --input <preferences.json>
 *   --from legacy-rest-slots-v2 --suite <stable-id> [--suite <stable-id> ...]
 *   [--output <new-isolated-file.json>]
 */
import { buildSync } from 'esbuild';
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync, writeFileSync, lstatSync, realpathSync, linkSync, unlinkSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  isLegacyFreeActivitySlot,
  resolveLegacyFreeActivityAppliedActionId,
  upgradeLegacyFreeActivityGroup,
  upgradeLegacyFreeActivityTemplate,
} from './free-activity-upgrade-core.mjs';

export const INSTALLED_FREE_ACTIVITY_INPUT_CONTRACT = 'legacy-rest-slots-v2';

// Reuse the app's current validators. Their results are compared with the
// candidate, never used as a replacement that could silently drop content.
const build = buildSync({
  stdin: {
    contents: `
      export { decodePreferencesEnvelope } from '../src/state/pet-preferences-envelope';
      export { sanitizePetSuiteActionGroupsV2 } from '../src/suite/pet-action-group-v2';
      export { sanitizePetActionRoutesV1 } from '../src/suite/pet-action-routes';
      export { validatePetActionTemplateDefinitions, createPetActionTemplateRegistry } from '../src/runtime/pet-action-template-registry';
      export { sanitizePetSuiteInteractionProfile } from '../src/suite/pet-suite-interaction-profile';
      export { BUILT_IN_ASSET_REGISTRY } from '../src/asset-store/pet-asset-registry';
      export { SUPPORTED_PET_VISUAL_SLOTS } from '../src/state/pet-preferences-types';
      export { sanitizePetAiPersona } from '../src/ai/pet-ai-persona';
      export { sanitizePetKnowledgeSkill } from '../src/ai/pet-knowledge-skill';
    `,
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent',
  loader: { '.webp': 'empty', '.png': 'empty', '.jpg': 'empty', '.jpeg': 'empty' },
});
const api = await import(`data:text/javascript;base64,${Buffer.from(build.outputFiles[0].text).toString('base64')}`);

const own = (value, key) => Object.hasOwn(value, key);
const hash = (value) => createHash('sha256').update(value).digest('hex');
function fail(message) { throw new Error(message); }
function assert(condition, message) { if (!condition) fail(message); }
function assertSame(actual, expected, location) {
  assert(isDeepStrictEqual(actual, expected), `${location}: current validator would change or discard content; manual review required.`);
}
function assetKey(ref) {
  return ref && typeof ref.assetId === 'string' && ['user', 'system'].includes(ref.type)
    ? `${ref.type}:${ref.assetId}` : null;
}
function assertObject(value, location) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${location}: expected an object.`);
}
function collectChanges(before, after, path = '', result = []) {
  if (isDeepStrictEqual(before, after)) return result;
  if (before && after && typeof before === 'object' && typeof after === 'object'
      && Array.isArray(before) === Array.isArray(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      collectChanges(before[key], after[key], path ? `${path}.${key}` : key, result);
    }
  } else {
    result.push({ path, ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) });
  }
  return result;
}

function validateSuite(suite) {
  const location = `suite:${suite.id}`;
  validateAuthoredContext(suite, location);
  assertSame(api.sanitizePetSuiteActionGroupsV2(suite.actionGroupsV2), suite.actionGroupsV2, `${location}.actionGroupsV2`);
  assertSame(api.sanitizePetActionRoutesV1(suite.actionRoutes), suite.actionRoutes, `${location}.actionRoutes`);
  const groupsById = new Map(suite.actionGroupsV2.groups.map((group) => [group.id, group]));
  assert(suite.actionGroupsV2.groups.some((group) => group.lifecycle.state === 'active'
    && group.behavior.stateGroupId === 'idle' && group.visual.slotRef === 'idle'
    && group.visual.materialPool.materials.some((material) => material.enabled)), `${location}: playable idle anchor is required.`);
  for (const route of suite.actionRoutes.routes) {
    const ids = route.selection.type === 'single' ? [route.selection.actionGroupId] : route.selection.actionGroupIds;
    assert(new Set(ids).size === ids.length, `${location}: duplicate route member in ${route.id}.`);
    for (const id of ids) {
      const group = groupsById.get(id);
      assert(group, `${location}: route ${route.id} references missing group ${id}.`);
      if (route.trigger.token === 'scheduler.free-activity') {
        assert(group.behavior.stateGroupId === 'free-activity' && group.visual.slotRef === 'free-activity',
          `${location}: scheduler route ${route.id} has a non-free-activity member ${id}.`);
      }
    }
  }
  const templates = suite.actionTemplates ?? [];
  const validated = api.validatePetActionTemplateDefinitions(templates);
  assert(validated.issues.length === 0, `${location}: invalid or duplicate owned action template.`);
  assertSame(validated.definitions, templates, `${location}.actionTemplates`);
  const registry = api.createPetActionTemplateRegistry({ userTemplates: templates });
  for (const group of suite.actionGroupsV2.groups) {
    const id = group.behavior.motion.selectedAppliedActionId;
    assert(id === null || registry.get(id), `${location}: group ${group.id} references missing template ${id}.`);
    if (group.visual.slotRef === 'free-activity') {
      assert(group.behavior.stateGroupId === 'free-activity', `${location}: group ${group.id} has conflicting behavior and visual categories.`);
    }
  }
  if (suite.interactionProfile !== undefined) {
    assertSame(api.sanitizePetSuiteInteractionProfile(suite.interactionProfile), suite.interactionProfile, `${location}.interactionProfile`);
    for (const id of suite.interactionProfile.freeActivity ?? []) {
      assert(groupsById.get(id)?.behavior.stateGroupId === 'free-activity', `${location}: profile references unknown free-activity group ${id}.`);
    }
  }
}

function validateAuthoredContext(value, location) {
  if (value.aiPersona !== undefined) {
    assertSame(api.sanitizePetAiPersona(value.aiPersona), value.aiPersona, `${location}.aiPersona`);
  }
  if (value.knowledgeSkill !== undefined) {
    assertSame(api.sanitizePetKnowledgeSkill(value.knowledgeSkill), value.knowledgeSkill, `${location}.knowledgeSkill`);
  }
}

function upgradeProjectionGroups(value, groupsById, location) {
  assert(Array.isArray(value), `${location}: expected an array.`);
  return value.map((entry) => {
    if (!isLegacyFreeActivitySlot(entry?.visualSlot)) return entry;
    const group = groupsById.get(entry.id);
    assert(group, `${location}: legacy projection has no canonical group ${entry.id}.`);
    assert(entry.stateGroupId === 'free-activity', `${location}: legacy slot has a non-free-activity behavior.`);
    assert(entry.durationMs === group.behavior.duration.durationMs,
      `${location}: duration for ${entry.id} conflicts with its canonical value.`);
    const selection = resolveLegacyFreeActivityAppliedActionId(entry.visualSlot, entry.selectedAppliedActionId);
    assert(selection === group.behavior.motion.selectedAppliedActionId,
      `${location}: template for ${entry.id} conflicts with its canonical value.`);
    return { ...entry, visualSlot: 'free-activity', selectedAppliedActionId: selection };
  });
}

function upgradeSuite(source) {
  const suite = structuredClone(source);
  const location = `suite:${suite.id}`;
  assert(suite.actionGroupsV2?.version === 2 && Array.isArray(suite.actionGroupsV2.groups),
    `${location}: requires canonical actionGroupsV2 version 2; legacy-only projections cannot be guessed.`);
  assert(suite.actionRoutes?.version === 1 && Array.isArray(suite.actionRoutes.routes), `${location}: requires actionRoutes version 1.`);
  assert(suite.actionTemplatePlaybackVersion === 2, `${location}: requires explicit action-template playback version 2.`);
  const oldGroups = suite.actionGroupsV2.groups.filter((group) => isLegacyFreeActivitySlot(group?.visual?.slotRef));
  const neutralGroups = suite.actionGroupsV2.groups.filter((group) => group?.visual?.slotRef === 'free-activity');
  assert(!(oldGroups.length && neutralGroups.length), `${location}: mixed old and neutral slots require manual review.`);
  if (neutralGroups.length) {
    const legacyMirror = ['actionGroups', 'createdActionGroups'].some((key) =>
      Array.isArray(suite[key]) && suite[key].some((group) => isLegacyFreeActivitySlot(group?.visualSlot)))
      || ['appearanceRefs', 'appearanceSources', 'actionEditorActionGroupSettings'].some((key) =>
        Object.keys(suite[key] ?? {}).some(isLegacyFreeActivitySlot))
      || suite.actionTemplates?.some((template) => isLegacyFreeActivitySlot(template?.baseSlot));
    assert(!legacyMirror, `${location}: mixed old projections and neutral canonical data require manual review.`);
  }
  for (const group of oldGroups) {
    assert(group.behavior?.stateGroupId === 'free-activity', `${location}: legacy slot on non-free-activity group ${group.id}.`);
    assert(group.behavior?.duration?.type === 'fixed' && Number.isInteger(group.behavior.duration.durationMs)
      && group.behavior.duration.durationMs >= 0, `${location}: missing explicit duration for ${group.id}; refusing to guess a restConfig fallback.`);
  }
  suite.actionGroupsV2.groups = suite.actionGroupsV2.groups.map(upgradeLegacyFreeActivityGroup);
  const groupsById = new Map(suite.actionGroupsV2.groups.map((group) => [group.id, group]));
  for (const key of ['actionGroups', 'createdActionGroups']) {
    if (suite[key] !== undefined) suite[key] = upgradeProjectionGroups(suite[key], groupsById, `${location}.${key}`);
  }
  if (suite.actionTemplates !== undefined) {
    assert(Array.isArray(suite.actionTemplates), `${location}.actionTemplates: expected an array.`);
    suite.actionTemplates = suite.actionTemplates.map(upgradeLegacyFreeActivityTemplate);
  }
  const retainedRefs = new Set(suite.actionGroupsV2.groups.flatMap((group) =>
    group.visual.materialPool.materials.map((material) => assetKey(material.assetRef))));
  for (const item of suite.galleryItems ?? []) retainedRefs.add(assetKey(item.assetRef ?? (item.assetId ? { type: 'user', assetId: item.assetId } : undefined)));
  retainedRefs.add(assetKey(suite.avatar?.assetRef));
  retainedRefs.add(assetKey(suite.avatar?.source?.assetRef));
  const warnings = [];
  const removedProjectionSlots = [];
  for (const key of ['appearanceRefs', 'appearanceSources', 'actionEditorActionGroupSettings']) {
    if (suite[key] === undefined) continue;
    assertObject(suite[key], `${location}.${key}`);
    for (const [slot, value] of Object.entries(suite[key])) {
      assert(api.SUPPORTED_PET_VISUAL_SLOTS.includes(slot) || isLegacyFreeActivitySlot(slot), `${location}.${key}: unsupported slot ${slot}.`);
      if (!isLegacyFreeActivitySlot(slot)) continue;
      if (key === 'appearanceRefs') {
        assert(assetKey(value), `${location}.${key}.${slot}: invalid asset reference.`);
        if (!retainedRefs.has(assetKey(value))) {
          // Bundled assets remain available by the same ID. A stale system
          // appearance projection must not create a new action group.
          assert(value.type === 'system', `${location}.${key}.${slot}: unique user asset is not retained by a material, gallery or avatar.`);
          assert(api.BUILT_IN_ASSET_REGISTRY[value.assetId], `${location}.${key}.${slot}: unknown bundled asset ${value.assetId}.`);
          warnings.push(`Unassigned bundled asset ${value.assetId} stays bundled; its obsolete appearance projection is removed.`);
        }
      } else if (key === 'appearanceSources') {
        const ref = source.appearanceRefs?.[slot];
        const sourceRetained = [...(source.actionGroups ?? []), ...(source.createdActionGroups ?? [])]
          .some((group) => group.imageSrc === value)
          || (source.galleryItems ?? []).some((item) => item.src === value);
        assert(ref || sourceRetained, `${location}.${key}.${slot}: source-only image has no verified retained identity.`);
      } else {
        const matching = oldGroups.filter((group) => group.visual.slotRef === slot && group.lifecycle.state === 'active');
        assert(matching.length > 0, `${location}.${key}.${slot}: settings have no canonical active group.`);
        for (const group of matching) {
          assert(value.durationMs === group.behavior.duration.durationMs
            && resolveLegacyFreeActivityAppliedActionId(slot, value.selectedAppliedActionId)
              === groupsById.get(group.id).behavior.motion.selectedAppliedActionId,
          `${location}.${key}.${slot}: settings conflict with canonical duration or template.`);
        }
      }
      delete suite[key][slot];
      removedProjectionSlots.push(`${key}.${slot}`);
    }
  }
  // No name-based rewrite: even familiar system-looking author names remain.
  validateSuite(suite);
  return {
    suite,
    report: {
      suiteId: suite.id,
      status: isDeepStrictEqual(source, suite) ? 'no-op' : 'upgraded',
      groupCount: suite.actionGroupsV2.groups.length,
      upgradedGroupIds: oldGroups.map((group) => group.id),
      resolvedImplicitTemplateGroupIds: oldGroups.filter((group) => group.behavior.motion.selectedAppliedActionId == null).map((group) => group.id),
      removedProjectionSlots,
      changes: collectChanges(source, suite),
      warnings,
    },
  };
}

const ACTIVE_ACTION_PROJECTION_KEYS = [
  'actionGroups', 'createdActionGroups', 'actionGroupsV2', 'actionTemplates',
  'appearanceRefs', 'appearanceSources', 'actionEditorActionGroupSettings',
];

/** Pure conversion. Existing envelope metadata and excluded suites are exact. */
export function upgradeInstalledFreeActivityEnvelope(input, { from, suiteIds } = {}) {
  assert(from === INSTALLED_FREE_ACTIVITY_INPUT_CONTRACT, `--from must be ${INSTALLED_FREE_ACTIVITY_INPUT_CONTRACT}.`);
  assert(Array.isArray(suiteIds) && suiteIds.length > 0 && suiteIds.every((id) => typeof id === 'string' && id.length > 0), 'An explicit nonempty suite ID scope is required.');
  assert(new Set(suiteIds).size === suiteIds.length, 'Duplicate suite IDs are not allowed.');
  const raw = typeof input === 'string' ? input : JSON.stringify(input);
  assert(Buffer.byteLength(raw) <= 16 * 1024 * 1024, 'Preferences envelope is too large.');
  const envelope = typeof input === 'string' ? JSON.parse(input) : structuredClone(input);
  assert(envelope?.schemaVersion === 1, 'Only preferences envelope schemaVersion 1 is supported.');
  assert(api.decodePreferencesEnvelope(raw).status === 'ok', 'Invalid preferences envelope.');
  validateAuthoredContext(envelope.preferences, 'preferences');
  const library = envelope.preferences?.suiteLibrary;
  assertObject(library, 'preferences.suiteLibrary');
  assert(Array.isArray(library.suites) && library.suites.every((suite) => typeof suite?.id === 'string'), 'Invalid suite library.');
  assert(new Set(library.suites.map((suite) => suite.id)).size === library.suites.length, 'Duplicate suite IDs in library.');
  assert(library.suites.some((suite) => suite.id === library.activeSuiteId), 'Active suite is missing.');
  for (const id of suiteIds) assert(library.suites.some((suite) => suite.id === id), `Unknown scoped suite ID ${id}.`);
  const reports = [];
  const activeBefore = library.suites.find((suite) => suite.id === library.activeSuiteId);
  library.suites = library.suites.map((suite) => {
    if (!suiteIds.includes(suite.id)) return suite;
    const result = upgradeSuite(suite);
    reports.push(result.report);
    return result.suite;
  });
  if (suiteIds.includes(library.activeSuiteId)) {
    const activeAfter = library.suites.find((suite) => suite.id === library.activeSuiteId);
    // Top-level values are the active suite's read model. Refuse stale mirrors
    // instead of overwriting another suite's content with a guessed projection.
    for (const key of ACTIVE_ACTION_PROJECTION_KEYS) {
      if (!own(envelope.preferences, key)) continue;
      assertSame(envelope.preferences[key], activeBefore[key], `preferences.${key} (active projection)`);
      envelope.preferences[key] = structuredClone(activeAfter[key]);
    }
  }
  const changed = reports.some((report) => report.status === 'upgraded');
  return {
    envelope,
    report: {
      inputContract: from,
      status: changed ? 'upgraded' : 'no-op',
      revision: envelope.revision,
      activeSuiteId: library.activeSuiteId,
      suites: reports,
      excludedSuiteIds: library.suites.filter((suite) => !suiteIds.includes(suite.id)).map((suite) => suite.id),
      notes: ['Prepared candidate only; revision, receipts and migration markers are unchanged.',
        'Before commit, verify the candidate with the complete installed asset registry and read back every referenced image byte.',
        'Old clients may discard the new fields when saving. Restore the verified complete backup with its matching client to roll back.'],
    },
  };
}

export function parseInstalledUpgradeArgs(argv) {
  const options = { suiteIds: [] };
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token === '--help') { options.help = true; continue; }
    assert(['--input', '--output', '--from', '--suite'].includes(token), `Unknown option ${token}.`);
    const value = argv[++index];
    assert(value && !value.startsWith('--'), `${token} requires a value.`);
    if (token === '--suite') options.suiteIds.push(value);
    else options[token.slice(2)] = value;
  }
  return options;
}

function assertNoSymlink(path) {
  let current = resolve(path);
  while (true) {
    let stat;
    try { stat = lstatSync(current); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    assert(!stat?.isSymbolicLink(), `Symbolic-link path is not allowed: ${current}.`);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

export function runInstalledFreeActivityUpgrade(options) {
  assert(options.input, '--input is required.');
  const inputPath = resolve(options.input);
  assertNoSymlink(inputPath);
  if (options.output) {
    const outputPath = resolve(options.output);
    assert(outputPath !== inputPath, 'Input must never be overwritten.');
    assertNoSymlink(outputPath);
    // The caller must create an explicit destination directory. No automatic
    // directory tree creation or --force mode can reach a managed store.
    assert(realpathSync(dirname(outputPath)) !== realpathSync(dirname(inputPath)),
      'Output must be in a different directory from the input store.');
    assert(!['preferences.json', 'preferences.last-good.json'].includes(basename(outputPath)),
      'Output must be a candidate file, never a canonical or last-good store file.');
  }
  const original = readFileSync(inputPath);
  const result = upgradeInstalledFreeActivityEnvelope(original.toString('utf8'), options);
  const output = `${JSON.stringify(result.envelope, null, 2)}\n`;
  result.report.inputSha256 = hash(original);
  result.report.outputSha256 = hash(output);
  result.report.written = false;
  assert(hash(readFileSync(inputPath)) === result.report.inputSha256, 'Input changed during preparation; discard the candidate and retry.');
  if (options.output && result.report.status !== 'no-op') {
    const outputPath = resolve(options.output);
    const temporary = resolve(dirname(outputPath), `.free-activity-candidate-${randomUUID()}.tmp`);
    let publishedIdentity;
    try {
      try {
        writeFileSync(temporary, output, { flag: 'wx', mode: 0o600 });
        assertSame(JSON.parse(readFileSync(temporary, 'utf8')), result.envelope, 'Output read-back');
        assert(hash(readFileSync(inputPath)) === result.report.inputSha256, 'Input changed during preparation; discard the candidate and retry.');
        const identity = lstatSync(temporary);
        // Atomic no-replace publication: unlike rename, link refuses an existing
        // target, including a symlink. The candidate is complete before visible.
        linkSync(temporary, outputPath);
        publishedIdentity = identity;
        assert(hash(readFileSync(inputPath)) === result.report.inputSha256, 'Input changed during preparation; discard the candidate and retry.');
      } finally {
        try { unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    } catch (error) {
      // If the final source check or temporary cleanup fails, retract only the
      // hard link we created. Never remove a concurrently replaced destination.
      if (publishedIdentity) {
        let current;
        try { current = lstatSync(outputPath); } catch (readError) { if (readError.code !== 'ENOENT') throw readError; }
        if (current?.dev === publishedIdentity.dev && current?.ino === publishedIdentity.ino) unlinkSync(outputPath);
      }
      throw error;
    }
    result.report.written = true;
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const options = parseInstalledUpgradeArgs(process.argv.slice(2));
    if (options.help) {
      console.log(`Usage: node ops/upgrade-installed-free-activity.mjs --input <preferences.json> --from ${INSTALLED_FREE_ACTIVITY_INPUT_CONTRACT} --suite <stable-id> [--suite <stable-id> ...] [--output <new-isolated-file.json>]\nWithout --output this command only reports. It never updates a store in place.`);
    } else console.log(JSON.stringify(runInstalledFreeActivityUpgrade(options).report, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
