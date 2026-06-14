import { createDefaultPetAiPersona } from '../ai/pet-ai-persona';
import { createDefaultPetActionEditorSuiteActionGroups } from '../suite/pet-action-editor-model';
import { DEFAULT_PET_REST_CONFIG, DEFAULT_PET_SCHEDULER_CONFIG } from '../runtime/pet-runtime-contract';
import {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
} from './pet-preferences-types';
import { DEFAULT_PET_TRIGGER_BINDINGS } from './pet-trigger-bindings';
import type { PetSuite } from './pet-preferences-types';

export interface SystemSuiteTemplate {
  id: string;
  version: number;
  createWorkingSuite(overrides?: Partial<Pick<PetSuite, 'id' | 'name'>>): PetSuite;
}

export const DEFAULT_SYSTEM_SUITE_TEMPLATE: SystemSuiteTemplate = {
  id: DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  version: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
  createWorkingSuite(overrides = {}) {
    return {
      id: overrides.id ?? DEFAULT_PET_SUITE_ID,
      name: overrides.name ?? DEFAULT_PET_SUITE_NAME,
      provenance: {
        type: 'template-seeded',
        templateId: DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
        templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
      },
      schedulerConfig: { ...DEFAULT_PET_SCHEDULER_CONFIG },
      restConfig: { ...DEFAULT_PET_REST_CONFIG },
      appearanceSources: {},
      appearanceRefs: {},
      actionEditorActionGroupSettings: {},
      actionGroups: createDefaultPetActionEditorSuiteActionGroups({ actionGroupSettings: {} }),
      createdActionGroups: [],
      actionGroupMaterialPools: [],
      removedActionEditorActionGroupIds: [],
      triggerBindings: { ...DEFAULT_PET_TRIGGER_BINDINGS },
      galleryItems: [],
      aiPersona: createDefaultPetAiPersona(),
    };
  },
};

export const SYSTEM_SUITE_TEMPLATE_REGISTRY = {
  [DEFAULT_SYSTEM_SUITE_TEMPLATE.id]: DEFAULT_SYSTEM_SUITE_TEMPLATE,
} as const satisfies Record<string, SystemSuiteTemplate>;

export function getSystemSuiteTemplate(templateId: string): SystemSuiteTemplate | null {
  return SYSTEM_SUITE_TEMPLATE_REGISTRY[templateId] ?? null;
}

export function createDefaultTemplateSeededSuite(): PetSuite {
  return DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite();
}
