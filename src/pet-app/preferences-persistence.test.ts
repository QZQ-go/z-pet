import { describe, expect, it, vi } from 'vitest';
import { PetPreferencesPersistenceError } from '../state/pet-preferences';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { persistPetHostPreference } from './preferences-persistence';

vi.mock('../diagnostics/local-diagnostic-producer', () => ({ recordRendererDiagnostic: vi.fn() }));

describe('persistPetHostPreference', () => {
  it('reports an unsaved session change without throwing a persistence failure', () => {
    const error = new PetPreferencesPersistenceError(new Error('Storage full'));

    expect(() => persistPetHostPreference(() => { throw error; }, 'resize-scale')).not.toThrow();
    expect(recordRendererDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
      category: 'pet-host-preferences-save-failed',
      severity: 'warn',
      error,
      payload: { operation: 'resize-scale' },
    }));
  });

  it('does not hide unrelated failures', () => {
    const error = new Error('Unexpected update failure');

    expect(() => persistPetHostPreference(() => { throw error; }, 'legacy-window-position')).toThrow(error);
  });
});
