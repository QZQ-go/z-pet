import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { PetPreferencesPersistenceError } from '../state/pet-preferences';

export function persistPetHostPreference(
  update: () => unknown,
  operation: 'resize-scale' | 'legacy-window-position',
): void {
  try {
    update();
  } catch (error) {
    if (!(error instanceof PetPreferencesPersistenceError)) {
      throw error;
    }

    recordRendererDiagnostic({
      surface: 'main',
      category: 'pet-host-preferences-save-failed',
      severity: 'warn',
      message: operation === 'resize-scale'
        ? 'resized scale is active for this session but could not be saved'
        : 'legacy window position could not be saved; native window state remains authoritative',
      error,
      payload: { operation },
    });
  }
}
