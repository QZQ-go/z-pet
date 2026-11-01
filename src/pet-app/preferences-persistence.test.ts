import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PetPreferencesSubmitOutcome } from '../state/pet-preferences-repository-service';
import { recordRendererDiagnostic } from '../diagnostics/local-diagnostic-producer';
import { persistPetHostPreferenceCommit } from './preferences-persistence';

vi.mock('../diagnostics/local-diagnostic-producer', () => ({ recordRendererDiagnostic: vi.fn() }));

const recordRendererDiagnosticMock = vi.mocked(recordRendererDiagnostic);

beforeEach(() => {
  recordRendererDiagnosticMock.mockReset();
});

function outcomeOf(status: PetPreferencesSubmitOutcome['status'], reason?: string): PetPreferencesSubmitOutcome {
  if (status === 'not-ready') {
    return { status, snapshot: null };
  }
  if (status === 'conflict') {
    return { status, snapshot: {} as never, reason: reason ?? 'revision-conflict' };
  }
  if (status === 'committed') {
    return { status, snapshot: {} as never, committedRevision: 0 };
  }
  return { status, snapshot: {} as never };
}

describe('persistPetHostPreferenceCommit', () => {
  it('reports a failed commit without throwing a persistence failure', async () => {
    const error = new Error('Storage full');

    await expect(
      persistPetHostPreferenceCommit(() => Promise.reject(error), 'resize-scale'),
    ).resolves.toBeUndefined();
    expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(expect.objectContaining({
      category: 'pet-host-preferences-save-failed',
      severity: 'warn',
      error,
      payload: { operation: 'resize-scale', outcome: 'exception' },
    }));
  });

  it('records a low-sensitivity diagnostic for non-committed outcomes', async () => {
    await persistPetHostPreferenceCommit(
      async () => outcomeOf('conflict'),
      'resize-scale',
    );

    expect(recordRendererDiagnosticMock).toHaveBeenCalledWith(expect.objectContaining({
      category: 'pet-host-preferences-save-failed',
      severity: 'warn',
      payload: { operation: 'resize-scale', outcome: 'conflict', reason: 'revision-conflict' },
    }));
  });

  it('stays silent when the repository confirms the commit', async () => {
    await persistPetHostPreferenceCommit(async () => outcomeOf('committed'), 'resize-scale');
    await persistPetHostPreferenceCommit(async () => outcomeOf('unchanged'), 'resize-scale');

    expect(recordRendererDiagnosticMock).not.toHaveBeenCalled();
  });
});
