import { createEditablePetPreferences } from './editable-pet-test-fixture';
import { describe, expect, it } from 'vitest';
import { createDefaultPetPreferences } from './pet-preferences-defaults';
import {
	exportActivePetSuitePackage,
	importPetSuitePackage,
	loadPetPreferences,
	savePetPreferences,
} from './pet-preferences';
import { createPetPreferencesService } from './pet-preferences-service';
import { getActiveSuite, updateActiveSuite } from './pet-preferences-service-state';
import { sanitizeActionEditorActionGroupSettings, sanitizeCreatedActionGroups, sanitizeActionEditorSuiteActionGroups } from './pet-preferences-sanitizers';

const userTemplate = {
	schemaVersion: 1 as const,
	id: 'user/quiet-cheer',
	display: { label: '安静欢呼', englishName: 'Quiet cheer' },
	baseSlot: 'idle' as const,
	motion: {
		effectPresets: ['scale-pulse'] as const,
		playbackType: 'once' as const,
		motionCycleMs: 900,
	},
};

class MemoryStorage implements Storage {
	private value: string | null = null;
	get length(): number { return this.value === null ? 0 : 1; }
	clear(): void { this.value = null; }
	getItem(): string | null { return this.value; }
	key(): string | null { return this.value === null ? null : 'z-pet:preferences'; }
	removeItem(): void { this.value = null; }
	setItem(_key: string, value: string): void { this.value = value; }
}

describe('action template persistence', () => {
	it.each(['custom.wave-v1', 'user/quiet-cheer', 'imported:wave', 'missing-template'])('preserves explicit %s references through every legacy settings sanitizer', (id) => {
		const setting = { durationMs: 5000, selectedAppliedActionId: id };
		expect(sanitizeActionEditorActionGroupSettings({ 'free-activity': setting })['free-activity']).toEqual(setting);
		const group = { id: 'my-phone-action', source: 'user' as const, stateGroupId: 'free-activity' as const, visualSlot: 'free-activity' as const, ...setting };
		expect(sanitizeCreatedActionGroups([group])[0]?.selectedAppliedActionId).toBe(id);
		expect(sanitizeActionEditorSuiteActionGroups([group], [])[0]?.selectedAppliedActionId).toBe(id);
	});

	it('round-trips suite-owned definitions through preferences storage and portable package values', () => {
		const storage = new MemoryStorage();
		const preferences = createEditablePetPreferences({ actionTemplates: [userTemplate] });
		savePetPreferences(storage, {
			...preferences,
			actionTemplates: [userTemplate],
		});

		const loaded = loadPetPreferences(storage);
		expect(loaded.actionTemplates).toEqual([userTemplate]);
		expect(loaded.suiteLibrary.suites[1]?.actionTemplates).toEqual([userTemplate]);

		const portable = exportActivePetSuitePackage(loaded);
		expect(portable.suite.actionTemplates).toEqual([userTemplate]);
		const imported = importPetSuitePackage(createDefaultPetPreferences(), portable);
		expect(imported?.suiteLibrary.suites[imported.suiteLibrary.suites.length - 1]?.actionTemplates).toEqual([userTemplate]);
	});

	it('copies template definitions independently and clears their projection when switching to a blank suite', () => {
		const storage = new MemoryStorage();
		const service = createPetPreferencesService({ storage });
		service.createSuite('My pet');
		service.replacePreferences(updateActiveSuite(service.getSnapshot(), { actionTemplates: [userTemplate] }));
		const originalId = service.getSnapshot().suiteLibrary.activeSuiteId;
		service.duplicateActiveSuite('Template copy');
		const copied = service.getSnapshot().suiteLibrary.suites.find((suite) => suite.name === 'Template copy')!;
		expect(copied.actionTemplates).toEqual([userTemplate]);
		expect(copied.actionTemplates?.[0]).not.toBe(service.getSnapshot().suiteLibrary.suites.find((suite) => suite.id === originalId)?.actionTemplates?.[0]);

		service.setActiveSuiteId(copied.id);
		service.replacePreferences(updateActiveSuite(service.getSnapshot(), {
			actionTemplates: [{ ...userTemplate, display: { label: 'Copy edit' } }],
		}));
		expect(getActiveSuite(service.getSnapshot()).actionTemplates?.[0]?.display.label).toBe('Copy edit');
		service.setActiveSuiteId(originalId);
		expect(service.getSnapshot().actionTemplates).toEqual([userTemplate]);

		service.createSuite('Empty pet');
		const blankId = service.getSnapshot().suiteLibrary.activeSuiteId;
		expect(service.getSnapshot()).not.toHaveProperty('actionTemplates');
		service.setDividerPercent(41);
		const reloaded = createPetPreferencesService({ storage });
		expect(reloaded.getSnapshot().suiteLibrary.activeSuiteId).toBe(blankId);
		expect(reloaded.getSnapshot()).not.toHaveProperty('actionTemplates');
		expect(getActiveSuite(reloaded.getSnapshot())).not.toHaveProperty('actionTemplates');
		reloaded.setActiveSuiteId(copied.id);
		expect(reloaded.getSnapshot().actionTemplates?.[0]?.display.label).toBe('Copy edit');
		reloaded.setActiveSuiteId(originalId);
		expect(reloaded.getSnapshot().actionTemplates).toEqual([userTemplate]);
	});
});
