import { isBuiltinPetSuite, type PetPreferences, type PetSuite } from "../state/pet-preferences";

export function getBackupSuites(preferences: PetPreferences): PetSuite[] {
  return preferences.suiteLibrary.suites.filter((suite) => !isBuiltinPetSuite(suite));
}
