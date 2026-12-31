import { sanitizePetPreferences } from './pet-preferences-migration';
import type { PetPreferences, PetSuite } from './pet-preferences-types';
import { createBuiltinPetSuite } from './pet-system-suite-template';

/** A user-owned test pet with the same public artwork as the bundled pet. */
export function createEditablePetPreferences(overrides: Partial<PetSuite> = {}): PetPreferences {
  const suite: PetSuite = {
    ...createBuiltinPetSuite(),
    id: 'user-suite',
    provenance: { type: 'user' },
    ownsIdentity: true,
    ...overrides,
  };
  return sanitizePetPreferences({ suiteLibrary: { activeSuiteId: suite.id, suites: [suite] } });
}
