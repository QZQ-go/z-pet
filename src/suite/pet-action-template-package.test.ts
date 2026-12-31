import { describe, expect, it, vi } from 'vitest';
import './pet-single-page-clips.test-setup';
import type { AppDataAssetStoreDriver } from '../asset-store/pet-app-data-asset-store';
import { createPetRuntimeProjectionFromPreferences } from '../pet-app/runtime-projection';
import { copyPetActionTemplateDefinition, getBuiltInPetActionTemplateDefinitions, type PetActionTemplateDefinitionV1 } from '../runtime/pet-action-template-registry';
import { adaptAppliedPetActionForMode } from '../runtime/pet-applied-actions';
import { resolveAppliedActionMotionDurationMs } from '../runtime/pet-motion-lifecycle';
import { createDefaultPetPreferences } from '../state/pet-preferences-defaults';
import { createEditablePetPreferences } from '../state/editable-pet-test-fixture';
import { importPetSuitePackage, exportActivePetSuitePackage } from '../state/pet-preferences';
import { setActiveSuiteInPreferences, updateActiveSuite } from '../state/pet-preferences-service-state';
import { parsePetSuitePackageArchive, serializePetSuitePackageArchive } from './pet-suite-package-archive';
import type { PetSuitePackageBundle } from './pet-suite-package-bundle';
import {
	exportActivePetSuitePackageArchive,
	importPetSuitePackageArchiveWithResult,
	importPetSuitePackageBundleWithResult,
} from '../state/pet-preferences-package-io';
import { diagnosePetSuitePackageManifest, sanitizePetSuitePackageManifest } from './pet-suite-package-manifest';
import { createPetSuitePackageManifestFixture } from './pet-suite-package-manifest-fixture';

const template: PetActionTemplateDefinitionV1 = {
	schemaVersion: 1,
	id: 'custom.wave-v1',
	display: { label: '挥手', description: '轻轻歪头并缩放' },
	baseSlot: 'free-activity',
	motion: { effectPresets: ['micro-tilt', 'scale-pulse'], playbackType: 'once', motionCycleMs: 1200 },
};

function createDriver() {
	return {
		readIndexJson: vi.fn(async () => null),
		writeIndexJson: vi.fn(async (_json: string) => {}),
		writeAssetFile: vi.fn(async (path: string, _bytes: Uint8Array) => path),
		deleteAssetFile: vi.fn(async (_path: string) => {}),
		assetPathToSrc: (path: string) => `asset://local/${path}`,
	} satisfies AppDataAssetStoreDriver;
}

function createBundle(actionTemplates: unknown): PetSuitePackageBundle {
	const bytes = new Uint8Array([
		0x52, 0x49, 0x46, 0x46, 0x16, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
		0x56, 0x50, 0x38, 0x58, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
	]);
	const manifest = createPetSuitePackageManifestFixture();
	return {
		manifest: { ...manifest, suite: { ...manifest.suite, actionTemplates } } as PetSuitePackageBundle['manifest'],
		assets: { idle: { path: 'assets/idle.webp', mime: 'image/webp', size: bytes.length, bytes } },
	};
}

describe('action template package boundaries', () => {
	it('preserves builtin copy preset timing and completion through an actual zpet archive', async () => {
		const defaults = createEditablePetPreferences();
		const source = getBuiltInPetActionTemplateDefinitions().find((definition) => definition.id === 'expression-angry-pop')!;
		const copied = copyPetActionTemplateDefinition(source, { id: 'user/stumble-copy' })!;
		const preferences = updateActiveSuite(defaults, { actionTemplates: [copied] });
		const archive = await exportActivePetSuitePackageArchive(preferences, {
			readIndexJson: async () => null, readAssetBytes: async () => null,
		});
		expect(archive).not.toBeNull();
		const parsed = await parsePetSuitePackageArchive(archive!);
		expect(parsed?.manifest.suite.actionTemplates).toEqual([copied]);
		const result = await importPetSuitePackageArchiveWithResult(defaults, archive!, createDriver(), {});
		if (result.status !== 'imported') throw new Error('Expected preset template archive import');
		const imported = setActiveSuiteInPreferences(result.preferences, result.importedSuiteId);
		expect(imported.actionTemplates).toEqual([copied]);
		for (const mode of ['working', 'free-activity'] as const) {
			const action = adaptAppliedPetActionForMode(copied.id, mode, imported.actionTemplates)!;
			const original = adaptAppliedPetActionForMode(source.id, mode)!;
			expect(action.motionCycleMs).toBeUndefined();
			expect(resolveAppliedActionMotionDurationMs(action)).toBe(resolveAppliedActionMotionDurationMs(original));
		}
	});

	it('preserves a custom definition and its stable group reference through an actual zpet archive', async () => {
		const defaults = createEditablePetPreferences();
		const preferences = updateActiveSuite(defaults, {
			actionTemplates: [template],
			actionGroupsV2: {
				version: 2,
				groups: defaults.actionGroupsV2!.groups.map((group) => group.id === 'rest-phone'
					? { ...group, behavior: { ...group.behavior, motion: { selectedAppliedActionId: template.id } } }
					: group),
			},
		});
		const archive = await exportActivePetSuitePackageArchive(preferences, {
			readIndexJson: async () => null,
			readAssetBytes: async () => null,
		});
		expect(archive).not.toBeNull();
		const parsed = await parsePetSuitePackageArchive(archive!);
		expect(parsed?.manifest.suite.actionTemplates).toEqual([template]);
		expect(parsed?.manifest.suite.actionGroups.groups.find((group) => group.id === 'rest-phone')?.behavior.motion.selectedAppliedActionId).toBe(template.id);

		const result = await importPetSuitePackageArchiveWithResult(defaults, archive!, createDriver(), {});
		expect(result.status).toBe('imported');
		if (result.status !== 'imported') throw new Error('Expected archive import');
		expect(result.preferences.suiteLibrary.activeSuiteId).toBe(defaults.suiteLibrary.activeSuiteId);
		const imported = setActiveSuiteInPreferences(result.preferences, result.importedSuiteId);
		expect(imported.actionTemplates).toEqual([template]);
		expect(imported.actionGroupsV2?.groups.find((group) => group.id === 'rest-phone')?.behavior.motion.selectedAppliedActionId).toBe(template.id);
		const projection = createPetRuntimeProjectionFromPreferences(imported);
		expect(projection.actionTemplates).toEqual([template]);
		expect(projection.actionGroups.find((group) => group.id === 'rest-phone')?.summary.runtimeSelectedAppliedActionId).toBe(template.id);
	});

	it.each([
		['invalid-list', 'invalid-action-templates', { arbitrary: 'value' }],
		['future-version', 'invalid-schema-version', [{ ...template, schemaVersion: 2 }]],
		['unknown-preset', 'unknown-effect-preset', [{ ...template, motion: { ...template.motion, effectPresets: ['run-code'] } }]],
		['unknown-timing-policy', 'invalid-timing-policy', [{ ...template, motion: { ...template.motion, timingPolicy: 'auto' } }]],
		['duplicate-id', 'duplicate-id', [template, { ...template, id: ` ${template.id} ` }]],
		['builtin-id-conflict', 'builtin-id-reserved', [{ ...template, id: 'soft-breath' }]],
	])('rejects %s declarations at every import boundary before writing assets', async (_name, issueCode, actionTemplates) => {
		const defaults = createDefaultPetPreferences();
		const before = structuredClone(defaults);
		const bundle = createBundle(actionTemplates);
		expect(sanitizePetSuitePackageManifest(bundle.manifest)).toBeNull();
		const issue = diagnosePetSuitePackageManifest(JSON.stringify(bundle.manifest));
		expect(issue).toMatchObject({ code: 'invalid-action-templates' });
		if (issueCode !== 'invalid-action-templates') {
			expect(issue).toMatchObject({ issues: expect.arrayContaining([expect.objectContaining({ code: issueCode })]) });
		}

		const driver = createDriver();
		expect(await importPetSuitePackageBundleWithResult(defaults, bundle, driver, {})).toEqual({ status: 'failed', reason: 'invalid-action-templates' });
		const archive = await serializePetSuitePackageArchive(bundle);
		expect(await importPetSuitePackageArchiveWithResult(defaults, archive, driver, {})).toEqual({ status: 'failed', reason: 'invalid-action-templates' });
		expect(driver.writeAssetFile).not.toHaveBeenCalled();
		expect(driver.writeIndexJson).not.toHaveBeenCalled();

		const portable = exportActivePetSuitePackage(defaults);
		expect(importPetSuitePackage(defaults, { ...portable, suite: { ...portable.suite, actionTemplates } })).toBeNull();
		expect(defaults).toEqual(before);
	});

	it('keeps missing explicit template references for an unavailable runtime projection', async () => {
		const defaults = createEditablePetPreferences();
		const preferences = updateActiveSuite(defaults, {
			actionGroupsV2: {
				version: 2,
				groups: defaults.actionGroupsV2!.groups.map((group) => group.id === 'rest-phone'
					? { ...group, behavior: { ...group.behavior, motion: { selectedAppliedActionId: 'unknown.template' } } }
					: group),
			},
		});
		const archive = await exportActivePetSuitePackageArchive(preferences, { readIndexJson: async () => null, readAssetBytes: async () => null });
		expect(archive).not.toBeNull();
		const result = await importPetSuitePackageArchiveWithResult(defaults, archive!, createDriver(), {});
		if (result.status !== 'imported') throw new Error('Expected unresolved reference to remain repairable');
		const imported = setActiveSuiteInPreferences(result.preferences, result.importedSuiteId);
		expect(imported.actionGroupsV2?.groups.find((group) => group.id === 'rest-phone')?.behavior.motion.selectedAppliedActionId).toBe('unknown.template');
		const projection = createPetRuntimeProjectionFromPreferences(imported);
		expect(projection.actionGroups.some((group) => group.id === 'rest-phone')).toBe(false);
	});

	it('checks direct bundle asset payloads before starting installation', async () => {
		const bundle = createBundle([template]);
		bundle.assets.idle.bytes = new Uint8Array([1, 2, 3]);
		const driver = createDriver();
		expect(await importPetSuitePackageBundleWithResult(createDefaultPetPreferences(), bundle, driver, {})).toEqual({
			status: 'failed',
			reason: 'invalid-manifest',
		});
		expect(driver.writeAssetFile).not.toHaveBeenCalled();
		expect(driver.writeIndexJson).not.toHaveBeenCalled();
	});

	it('migrates a legacy definition once and exports repeatable canonical V1 data', async () => {
		const legacy = {
			id: template.id,
			label: template.display.label,
			description: template.display.description,
			baseSlot: template.baseSlot,
			effectPresets: template.motion.effectPresets,
			playbackType: template.motion.playbackType,
			durationMs: template.motion.motionCycleMs,
		};
		const bundle = createBundle([legacy]);
		const once = sanitizePetSuitePackageManifest(bundle.manifest);
		expect(once?.suite.actionTemplates).toEqual([template]);
		expect(sanitizePetSuitePackageManifest(once)).toEqual(once);
		const result = await importPetSuitePackageBundleWithResult(createDefaultPetPreferences(), bundle, createDriver(), {});
		if (result.status !== 'imported') throw new Error('Expected legacy template migration');
		expect(result.preferences.suiteLibrary.suites.find((suite) => suite.id === result.importedSuiteId)?.actionTemplates).toEqual([template]);
	});
});
