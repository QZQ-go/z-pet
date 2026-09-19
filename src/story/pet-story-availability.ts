import { sanitizePetSuiteProvenance } from '../state/pet-suite-policy';
import {
  DEFAULT_SYSTEM_SUITE_TEMPLATE_ID,
  type PetPreferences,
  type PetSuite,
} from '../state/pet-preferences-types';

export function resolveActivePetStorySuite(
  preferences: PetPreferences,
): PetSuite | undefined {
  const activeSuite = preferences.suiteLibrary.suites.find(
    (suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
  ) ?? preferences.suiteLibrary.suites[0];

  if (!activeSuite) {
    return undefined;
  }

  const provenance = sanitizePetSuiteProvenance(activeSuite.provenance, activeSuite.id);
  return provenance.type === 'template-seeded'
    && provenance.templateId === DEFAULT_SYSTEM_SUITE_TEMPLATE_ID
    ? activeSuite
    : undefined;
}
