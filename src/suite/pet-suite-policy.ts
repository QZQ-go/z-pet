import {
  DEFAULT_PET_SUITE_ID,
  type PetSuite,
  type PetSuitePolicy,
  type PetSuiteProvenance,
} from './pet-suite-model';

// Only the reserved local identity confers ownership. Package metadata and
// persisted provenance are untrusted, including a claim to be built in.
export function isBuiltinPetSuiteId(suiteId: string | undefined): boolean {
  return typeof suiteId === 'string' && suiteId.trim() === DEFAULT_PET_SUITE_ID;
}

export function isBuiltinPetSuite(suite: Pick<PetSuite, 'id'> | undefined): boolean {
  return isBuiltinPetSuiteId(suite?.id);
}

export function assertPetSuiteWritable(suiteId: string): void {
  if (isBuiltinPetSuiteId(suiteId)) throw new Error('suite-protected');
}

export function sanitizePetSuiteProvenance(
  provenance: unknown,
  suiteId: string,
): PetSuiteProvenance {
  if (isBuiltinPetSuiteId(suiteId)) return { type: 'builtin' };
  if (typeof provenance === 'object' && provenance !== null) {
    const candidate = provenance as Partial<PetSuiteProvenance>;
    if (candidate.type === 'imported') {
      return typeof candidate.packageId === 'string' && candidate.packageId.trim().length > 0
        ? { type: 'imported', packageId: candidate.packageId.trim() }
        : { type: 'imported' };
    }
  }
  return { type: 'user' };
}

export function projectPetSuitePolicy(
  suite: PetSuite | undefined,
  suiteLibrary: { suites: readonly PetSuite[] },
): PetSuitePolicy {
  const editable = Boolean(suite) && !isBuiltinPetSuite(suite);
  return {
    canEdit: editable,
    canRename: editable,
    canDelete: editable && suiteLibrary.suites.length > 1,
    canDuplicate: editable,
    canExport: Boolean(suite),
    // Idle motion carries no character meaning, so even the read-only bundled pet
    // lets users pick it; the choice is kept in the profile (ADR 0020 boundary).
    canChooseIdleMotion: Boolean(suite),
  };
}
