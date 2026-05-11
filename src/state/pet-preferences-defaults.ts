import {
  sanitizePetPreferences,
} from './pet-preferences-migration';
import type {
  PetPreferences,
} from './pet-preferences-types';

export function createDefaultPetPreferences(): PetPreferences {
  return sanitizePetPreferences({});
}
