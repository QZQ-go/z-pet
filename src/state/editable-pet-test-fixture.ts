import { sanitizePetPreferences } from './pet-preferences-migration';
import type { PetPreferences, PetSuite } from './pet-preferences-types';
import { createBuiltinPetSuite } from './pet-system-suite-template';

/** A user-owned test pet with the same public artwork as the bundled pet. */
export function createEditablePetPreferences(overrides: Partial<PetSuite> = {}): PetPreferences {
  // The official idle motion default belongs to the bundled record; a plain user
  // suite starts without a choice unless a test passes one in.
  const { idleMotionStyle: _officialIdleMotionStyle, ...publicContent } = createBuiltinPetSuite();
  const suite: PetSuite = {
    ...publicContent,
    id: 'user-suite',
    provenance: { type: 'user' },
    ownsIdentity: true,
    ...overrides,
  };
  return sanitizePetPreferences({ suiteLibrary: { activeSuiteId: suite.id, suites: [suite] } });
}
