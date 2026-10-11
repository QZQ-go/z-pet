import { createDefaultTemplateSeededSuite } from '../state/pet-system-suite-template';
import { clonePetSuiteActionGroupsV2 } from './pet-action-group-v2';
import { derivePetActionRoutesFromLegacy } from './pet-action-routes';
import { DEFAULT_PET_TRIGGER_BINDINGS } from '../state/pet-trigger-bindings';
import type { PetSuitePackageManifest, PetSuitePackageMetadata } from './pet-suite-package-manifest';

/** Canonical built-in facts for Node authoring adapters and runtime exports. */
export function createSystemBackedPetSuiteManifest(metadata: PetSuitePackageMetadata): PetSuitePackageManifest {
  const suite = createDefaultTemplateSeededSuite();
  const actionGroups = clonePetSuiteActionGroupsV2(suite.actionGroupsV2)!;
  const actionRoutes = suite.actionRoutes ?? derivePetActionRoutesFromLegacy({
    actionGroupsV2: actionGroups,
    triggerBindings: suite.triggerBindings ?? DEFAULT_PET_TRIGGER_BINDINGS,
  });
  return {
    format: 'zpet',
    version: 2,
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
