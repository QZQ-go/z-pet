import { normalizePetIdleMotionStyle, type PetIdleMotionStyle } from '../runtime/pet-idle-motion-style';
import type { PetPreferences, PetSuite } from './pet-preferences-types';
import { isBuiltinPetSuite } from './pet-suite-policy';

/**
 * Only an explicit known style may be kept as the profile-local choice for the
 * bundled pet. Anything else reads as "never chosen" and follows the official record.
 */
export function sanitizeBuiltinIdleMotionOverride(value: unknown): PetIdleMotionStyle | undefined {
  return value === 'vertical' || value === 'sway' ? value : undefined;
}

/**
 * The bundled pet's record is app-owned and read-only, so its idle motion choice
 * lives in the profile (`PetPreferences.builtinIdleMotionOverride`) instead of the
 * suite field. User suites keep owning `PetSuite.idleMotionStyle`, which travels
 * with the package.
 */
export function resolveSuiteIdleMotionStyle(
  suite: Pick<PetSuite, 'id' | 'idleMotionStyle'> | undefined,
  preferences: Pick<PetPreferences, 'builtinIdleMotionOverride'>,
): PetIdleMotionStyle {
  if (!suite) return 'sway';
  if (isBuiltinPetSuite(suite) && preferences.builtinIdleMotionOverride) {
    return preferences.builtinIdleMotionOverride;
  }
  return normalizePetIdleMotionStyle(suite.idleMotionStyle);
}
