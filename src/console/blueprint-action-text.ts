import {
	ACTION_WORKFLOW_EDIT_CLIP_EVENT,
	ACTION_WORKFLOW_LINES_EVENT,
	type ActionWorkflowEditClipDetail,
	type ActionWorkflowLinesUpdateDetail,
} from '../action-authoring/action-workflow-workspace';
import type { ActionTextSaveResult } from '../action-authoring/pet-action-line-editor';
import { PetPreferencesMutationConflictError } from '../state/pet-preferences-repository-service';
import { updateSuiteById } from '../state/pet-preferences-service-state';
import { updatePetActionGroupText } from '../suite/pet-action-group-updates';
import type { PetSuite } from '../suite/pet-suite-model';
import { openMaterialClipEditor } from './action-editor-clip-manager';
import type { MountActiveConsoleSectionInteractionsOptions } from './app-section-interactions';

interface BlueprintTextOptions extends Pick<MountActiveConsoleSectionInteractionsOptions,
	'root' | 'installedAssetRegistry' | 'installedAssetStoreIndex' | 'appDataAssetStoreDriver' | 'getPerformanceProfile' |
	'createGalleryCatalog' | 'preferencesService' | 'preferencesRepositoryService' | 'applyLocalPreferenceUpdate' |
	'getPreferences' | 'syncMarkup' | 'toastController'> {
	blueprintRoot: HTMLElement;
	activeSuite: PetSuite;
	canEdit: boolean;
}

export function mountBlueprintActionText(options: BlueprintTextOptions) {
	const { root, blueprintRoot, getPreferences, preferencesRepositoryService, syncMarkup, toastController } = options;
	const controller = new AbortController();
	const { signal } = controller;
	let base = options.activeSuite;
	let expectedRevision = preferencesRepositoryService?.getRevision() ?? undefined;
	let writes: Promise<ActionTextSaveResult> = Promise.resolve('saved');
	const suiteId = base.id;

	function isSelected(id: string) {
		return blueprintRoot.querySelector<HTMLElement>('[data-action-line-editor]')?.dataset.actionLineEditor === id;
	}

	async function saveText({ actionGroupId, lines, descriptions }: ActionWorkflowLinesUpdateDetail): Promise<ActionTextSaveResult> {
		const original = base.actionGroupsV2?.groups.find(group => group.id === actionGroupId);
		const outcome = await options.applyLocalPreferenceUpdate(() => options.preferencesService.submitPlan({
			kind: 'suite-field', targetSuiteId: suiteId, expectedRevision,
			fingerprintSource: { operation: 'set-action-group-text', actionGroupId, lines, descriptions },
			recompute(current) {
				const suite = current.suiteLibrary.suites.find(candidate => candidate.id === suiteId);
				const group = suite?.actionGroupsV2?.groups.find(candidate => candidate.id === actionGroupId);
				if (!suite || current.suiteLibrary.activeSuiteId !== suiteId || !original || JSON.stringify(group) !== JSON.stringify(original)) {
					throw new PetPreferencesMutationConflictError('revision-conflict');
				}
				const { actionGroupsV2 } = updatePetActionGroupText(suite, actionGroupId, { lines, descriptions });
				return updateSuiteById(current, suiteId, { actionGroupsV2 });
			},
		}));
		if (outcome.status === 'conflict') return 'conflict';
		if (outcome.status !== 'committed' && outcome.status !== 'unchanged') return 'error';
		const saved = outcome.snapshot.suiteLibrary.suites.find(candidate => candidate.id === suiteId);
		if (!saved) return 'conflict';
		base = saved;
		if (outcome.status === 'committed') expectedRevision = outcome.committedRevision;
		return 'saved';
	}

	if (options.canEdit) blueprintRoot.addEventListener(ACTION_WORKFLOW_LINES_EVENT, event => {
		const detail = (event as CustomEvent<ActionWorkflowLinesUpdateDetail>).detail;
		if (!detail || !isSelected(detail.actionGroupId)) return;
		// Accept only the mounted inspector. Once accepted, each edit belongs
		// to its original group even if the user has moved to another node.
		writes = writes.then(() => saveText(detail)).catch(() => 'error' as const);
		detail.saving = writes;
	}, { signal });

	blueprintRoot.addEventListener(ACTION_WORKFLOW_EDIT_CLIP_EVENT, event => {
		const detail = (event as CustomEvent<ActionWorkflowEditClipDetail>).detail;
		const opener = event.target;
		if (!detail || !(opener instanceof HTMLButtonElement) || !isSelected(detail.actionGroupId)) return;
		const preferences = getPreferences();
		const current = preferences.suiteLibrary.activeSuiteId === suiteId
			&& (expectedRevision === undefined || preferencesRepositoryService?.getRevision() === expectedRevision);
		const opened = current && openMaterialClipEditor({
			...options, ...detail, signal, preferences, opener,
			performanceProfile: options.getPerformanceProfile(), catalog: options.createGalleryCatalog(preferences),
			syncMarkup() {
				syncMarkup();
				const editor = root.querySelector<HTMLDetailsElement>('[data-action-line-editor]');
				if (editor?.dataset.actionLineEditor !== detail.actionGroupId) return;
				editor.open = true;
				const button = [...editor.querySelectorAll<HTMLButtonElement>('[data-clip-edit-material]')]
					.find(item => item.dataset.clipEditMaterial === detail.materialId);
				// Unbinding removes this material's clip entry from the inspector.
				(button ?? editor.querySelector<HTMLElement>('summary'))?.focus();
			},
		});
		if (!opened) toastController.show({ title: '无法打开短片', message: '素材已变化，请重新打开动作组。' });
	}, { signal });
	return () => controller.abort();
}
