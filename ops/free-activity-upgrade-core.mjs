// Frozen pre-v3 defaults from a0e7ee51^:src/runtime/pet-applied-actions.ts.
// Resolve these before discarding the old slot, so null selections keep their
// actual playback rather than inheriting the new neutral slot's default.
const LEGACY_FREE_ACTIVITY_DEFAULT_ACTION_IDS = Object.freeze({
  'rest-phone': 'expression-angry-pop',
  'rest-tiptoe': 'expression-pop',
  'rest-popsicle': 'sleepy-float',
  'rest-looking': 'expression-singing-pop',
});

export { LEGACY_FREE_ACTIVITY_DEFAULT_ACTION_IDS };

export function isLegacyFreeActivitySlot(slot) {
  return Object.hasOwn(LEGACY_FREE_ACTIVITY_DEFAULT_ACTION_IDS, slot);
}

export function resolveLegacyFreeActivityAppliedActionId(slot, selectedAppliedActionId) {
  if (selectedAppliedActionId !== null && selectedAppliedActionId !== undefined) {
    return selectedAppliedActionId;
  }
  return isLegacyFreeActivitySlot(slot) ? LEGACY_FREE_ACTIVITY_DEFAULT_ACTION_IDS[slot] : null;
}

export function upgradeLegacyFreeActivityGroup(group) {
  const slot = group?.visual?.slotRef;
  if (!isLegacyFreeActivitySlot(slot)) return group;

  return {
    ...group,
    visual: { ...group.visual, slotRef: 'free-activity' },
    behavior: {
      ...group.behavior,
      motion: {
        ...group.behavior?.motion,
        selectedAppliedActionId: resolveLegacyFreeActivityAppliedActionId(
          slot,
          group.behavior?.motion?.selectedAppliedActionId,
        ),
      },
    },
  };
}

export function upgradeLegacyFreeActivityTemplate(template) {
  return isLegacyFreeActivitySlot(template?.baseSlot)
    ? { ...template, baseSlot: 'free-activity' }
    : template;
}
