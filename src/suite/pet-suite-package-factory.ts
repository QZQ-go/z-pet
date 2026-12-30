import { createDefaultTemplateSeededSuite } from './pet-system-suite-template';
import { clonePetSuiteActionGroupsV2 } from './pet-action-group-v2';
import { derivePetActionRoutesFromLegacy } from './pet-action-routes';
import { DEFAULT_PET_TRIGGER_BINDINGS } from './pet-trigger-bindings';
import type { PetSuitePackageManifest, PetSuitePackageMetadata } from './pet-suite-package-manifest';

/** Still-only v3 seed for Node authoring. Export of an actual suite uses the archive writer. */
export function createSystemBackedPetSuiteManifest(metadata: PetSuitePackageMetadata): PetSuitePackageManifest {
  const suite = createDefaultTemplateSeededSuite();
  const actionGroups = clonePetSuiteActionGroupsV2(suite.actionGroupsV2)!;
  for (const group of actionGroups.groups) {
    delete group.lines;
    delete group.descriptions;
    for (const material of group.visual.materialPool.materials) delete material.clipRef;
  }
  const actionRoutes = suite.actionRoutes ?? derivePetActionRoutesFromLegacy({
    actionGroupsV2: actionGroups,
    triggerBindings: suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS,
  });
  return {
    format: 'zpet',
    version: 3,
    metadata: { ...metadata },
    suite: {
      name: metadata.name,
      schedulerConfig: { ...suite.schedulerConfig! },
      actionTemplatePlaybackVersion: 2,
      appearanceRefs: { ...suite.appearanceRefs },
      actionGroups,
      actionRoutes,
      galleryItems: [],
    },
    assets: {},
  };
}
