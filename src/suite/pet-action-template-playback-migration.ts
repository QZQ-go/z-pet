import {
  clonePetActionTemplateDefinition,
  createPetActionTemplateRegistry,
  resolvePetActionTemplateIdConflict,
  type PetActionTemplateDefinitionV1,
} from '../runtime/pet-action-template-registry';
import type { PetSuite } from '../state/pet-preferences-types';
import { projectPetActionGroupState } from './pet-action-group-updates';

export const PET_ACTION_TEMPLATE_PLAYBACK_VERSION = 2;

/** Materialize the old head-pat loop policy into selected template definitions once. */
export function migratePetSuiteActionTemplatePlayback<T extends PetSuite>(suite: T): T {
  if (suite.actionTemplatePlaybackVersion === PET_ACTION_TEMPLATE_PLAYBACK_VERSION) return suite;

  const templates = [...(suite.actionTemplates ?? [])];
  const registry = createPetActionTemplateRegistry({ userTemplates: templates });
  const selectedIds = new Map<string, string>();
  const existingIds = new Set(registry.entries.map((entry) => entry.definition.id));
  function migrateSelection(id: string | null): string | null {
    if (id === null || id === 'peek-out') return 'happy-sway';
    if (id === 'notice-pop') return 'notice-loop';
    const previous = selectedIds.get(id);
    if (previous) return previous;
    const source = registry.get(id);
    if (!source?.runtimeRegistered || source.definition.motion.playbackType !== 'once') return id;
    const requestedId = `user/legacy-head-pat-loop/${id}`;
    const conflict = resolvePetActionTemplateIdConflict(existingIds, requestedId, 'rename');
    if (!conflict.ok) return id;
    const copy: PetActionTemplateDefinitionV1 = {
      ...clonePetActionTemplateDefinition(source.definition),
      id: conflict.id,
      display: { ...source.definition.display, label: `${source.definition.display.label}（循环）` },
      motion: { ...source.definition.motion, effectPresets: [...source.definition.motion.effectPresets], playbackType: 'loop' },
    };
    templates.push(copy);
    existingIds.add(copy.id);
    selectedIds.set(id, copy.id);
    return copy.id;
  }

  // Canonical groups own selection when present; legacy mirrors are projected
  // only after the migration, so conflicting stale fields cannot override them.
  const projected = projectPetActionGroupState(suite);
  const actionGroupsV2 = suite.actionGroupsV2
    ? {
        ...suite.actionGroupsV2,
        groups: suite.actionGroupsV2.groups.map((group) => group.visual.slotRef === 'feedback-head-pat'
          ? {
              ...group,
              behavior: { ...group.behavior, motion: { ...group.behavior.motion, selectedAppliedActionId: migrateSelection(group.behavior.motion.selectedAppliedActionId) } },
            }
          : group),
      }
    : undefined;
  if (actionGroupsV2) {
    return projectPetActionGroupState({
      ...projected,
      actionTemplatePlaybackVersion: PET_ACTION_TEMPLATE_PLAYBACK_VERSION,
      actionGroupsV2,
      ...(templates.length > 0 ? { actionTemplates: templates } : {}),
    });
  }

  const settings = projected.actionEditorActionGroupSettings['feedback-head-pat'];
  return projectPetActionGroupState({
    ...projected,
    actionTemplatePlaybackVersion: PET_ACTION_TEMPLATE_PLAYBACK_VERSION,
    actionEditorActionGroupSettings: settings
      ? { ...projected.actionEditorActionGroupSettings, 'feedback-head-pat': { ...settings, selectedAppliedActionId: migrateSelection(settings.selectedAppliedActionId) } }
      : projected.actionEditorActionGroupSettings,
    actionGroups: projected.actionGroups?.map((group) => group.visualSlot === 'feedback-head-pat'
      ? { ...group, selectedAppliedActionId: migrateSelection(group.selectedAppliedActionId) }
      : group),
    createdActionGroups: projected.createdActionGroups.map((group) => group.visualSlot === 'feedback-head-pat'
      ? { ...group, selectedAppliedActionId: migrateSelection(group.selectedAppliedActionId) }
      : group),
    ...(templates.length > 0 ? { actionTemplates: templates } : {}),
  });
}
