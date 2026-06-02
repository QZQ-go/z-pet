import { getSystemSuiteTemplate } from './pet-system-suite-template';
import type {
  PetSuite,
  PetSuiteLibrary,
  PetSuitePolicy,
  PetSuiteProvenance,
} from './pet-preferences-types';
import {
  DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
} from './pet-preferences-types';

export function sanitizePetSuiteProvenance(
  provenance: unknown,
  suiteId: string,
): PetSuiteProvenance {
  if (typeof provenance === 'object' && provenance !== null) {
    const candidate = provenance as Partial<PetSuiteProvenance>;

    if (
      candidate.type === 'template-seeded' &&
      typeof candidate.templateId === 'string' &&
      typeof candidate.templateVersion === 'number' &&
      Number.isInteger(candidate.templateVersion) &&
      getSystemSuiteTemplate(candidate.templateId)
    ) {
      return {
        type: 'template-seeded',
        templateId: candidate.templateId,
        templateVersion: candidate.templateVersion,
      };
    }

    if (candidate.type === 'imported') {
      return typeof candidate.packageId === 'string' && candidate.packageId.trim().length > 0
        ? { type: 'imported', packageId: candidate.packageId.trim() }
        : { type: 'imported' };
    }

    if (candidate.type === 'user') {
      return { type: 'user' };
    }
  }

  return suiteId === 'default-suite'
    ? {
        type: 'template-seeded',
        templateId: DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
        templateVersion: DEFAULT_SYSTEM_SUITE_TEMPLATE_VERSION,
      }
    : { type: 'user' };
}

export function projectPetSuitePolicy(
  suite: PetSuite | undefined,
  suiteLibrary: PetSuiteLibrary,
): PetSuitePolicy {
  const provenance = suite ? sanitizePetSuiteProvenance(suite.provenance, suite.id) : undefined;
  const resetTemplateId = provenance?.type === 'template-seeded' &&
    getSystemSuiteTemplate(provenance.templateId)
    ? provenance.templateId
    : undefined;

  return {
    canEdit: Boolean(suite),
    canRename: Boolean(suite),
    canDelete: Boolean(suite) && suiteLibrary.suites.length > 1,
    canDuplicate: Boolean(suite),
    canExport: Boolean(suite),
    canResetFromTemplate: resetTemplateId !== undefined,
    ...(resetTemplateId ? { resetTemplateId } : {}),
  };
}

export function isTemplateSeededSuite(suite: PetSuite | undefined): boolean {
  if (!suite) {
    return false;
  }

  const provenance = sanitizePetSuiteProvenance(suite.provenance, suite.id);
  return provenance.type === 'template-seeded' &&
    getSystemSuiteTemplate(provenance.templateId) !== null;
}
