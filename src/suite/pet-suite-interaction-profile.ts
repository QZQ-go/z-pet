import { validateHatchInteractionProfile } from '../hatch/hatch-interaction-contract';

export interface PetSuitePackageInteractionProfile {
  origin: 'hatch-profile' | 'hatch-default';
  relationship?: string;
  upperBodyClick?: string;
  lowerBodyClick?: string;
  freeActivity?: string[];
  forbiddenStates?: string[];
}

export function sanitizePetSuiteInteractionProfile(value: unknown): PetSuitePackageInteractionProfile | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const { origin, ...input } = value as Record<string, unknown>;
  if (origin !== 'hatch-profile' && origin !== 'hatch-default') return undefined;
  if (Object.keys(input).length === 0) return { origin };
  const profile = validateHatchInteractionProfile(input);
  if (!profile) return undefined;
  if (profile.relationship && (
    /^[A-Za-z][A-Za-z0-9+.-]*:/.test(profile.relationship)
    || /^(?:\/|[A-Za-z]:[\\/])/.test(profile.relationship)
    || /(?:api[_-]?key|access[_-]?token|bearer\s+|password\s*=|secret[_-]?key)/iu.test(profile.relationship)
  )) return undefined;
  return {
    origin,
    ...profile,
    ...(profile.freeActivity ? { freeActivity: [...profile.freeActivity] } : {}),
    ...(profile.forbiddenStates ? { forbiddenStates: [...profile.forbiddenStates] } : {}),
  };
}
