import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...(args as [])),
}));

import {
  exportLegacyPreferencesCandidateFile,
  importLegacyPreferencesCandidateFile,
  listLegacyPreferencesCandidates,
  parseLegacyPreferencesCandidateFile,
  readLegacyPreferencesCandidateRaw,
  restoreArchivedLegacyPreferencesCandidate,
} from './pet-preferences-legacy-recovery';
import { PREFERENCES_KEY } from './pet-preferences-types';

function createStorageStub(values: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(values));

  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('legacy recovery commands', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('lists archived candidates through the console-only command', async () => {
    const summary = {
      candidateId: 'v1-manual-import-abc',
      sourceCategory: 'manual-import',
      contentHash: 'abc',
      byteLength: 42,
      collectedAt: '2026-09-22T00:00:00Z',
      parseStatus: 'parsed',
      suiteCount: 2,
      originNote: 'http://localhost:1420',
    };
    invokeMock.mockResolvedValueOnce([summary]);

    await expect(listLegacyPreferencesCandidates()).resolves.toEqual([summary]);
    expect(invokeMock).toHaveBeenCalledWith('preferences_list_legacy_candidates');
  });

  it('reads candidate raw by id without accepting arbitrary paths', async () => {
    invokeMock.mockResolvedValueOnce('{"petScale":1}');

    await expect(readLegacyPreferencesCandidateRaw('v1-x')).resolves.toBe('{"petScale":1}');
    expect(invokeMock).toHaveBeenCalledWith('preferences_read_legacy_candidate', {
      candidateId: 'v1-x',
    });
  });

  it('maps manual-import outcomes', async () => {
    const summary = {
      candidateId: 'v1-manual-import-abc',
      sourceCategory: 'manual-import',
      contentHash: 'abc',
      byteLength: 42,
      collectedAt: '2026-09-22T00:00:00Z',
      parseStatus: 'parsed',
      suiteCount: null,
    };

    invokeMock.mockResolvedValueOnce({ status: 'archived', summary });
    await expect(
      importLegacyPreferencesCandidateFile({ raw: '{}', originNote: 'old' }),
    ).resolves.toEqual({ status: 'archived', summary });
    expect(invokeMock).toHaveBeenCalledWith('preferences_import_legacy_candidate', {
      input: { raw: '{}', originNote: 'old' },
    });

    invokeMock.mockResolvedValueOnce({ status: 'already-archived', summary });
    await expect(importLegacyPreferencesCandidateFile({ raw: '{}' })).resolves.toEqual({
      status: 'already-archived',
      summary,
    });

    invokeMock.mockResolvedValueOnce({
      status: 'invalid-request',
      reason: 'oversized',
    });
    await expect(importLegacyPreferencesCandidateFile({ raw: 'x'.repeat(10) })).resolves.toEqual({
      status: 'invalid-request',
      reason: 'oversized',
    });

    invokeMock.mockResolvedValueOnce({ status: 'storage-failure' });
    await expect(importLegacyPreferencesCandidateFile({ raw: '{}' })).resolves.toEqual({
      status: 'storage-failure',
    });
  });

  it('omits the origin note instead of sending an empty string', async () => {
    invokeMock.mockResolvedValueOnce({ status: 'storage-failure' });

    await importLegacyPreferencesCandidateFile({ raw: '{}', originNote: '' });

    expect(invokeMock).toHaveBeenCalledWith('preferences_import_legacy_candidate', {
      input: { raw: '{}', originNote: null },
    });
  });
});

describe('restoreArchivedLegacyPreferencesCandidate', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  function validLegacyRaw(): string {
    return JSON.stringify({
      petScale: 1,
      dividerPercent: 50,
      suiteLibrary: {
        activeSuiteId: 's1',
        suites: [{ id: 's1', name: '套组1', galleryItems: [] }],
      },
    });
  }

  it('restores an archived candidate through sanitize and commit', async () => {
    invokeMock.mockResolvedValueOnce(validLegacyRaw());
    const commit = vi.fn().mockResolvedValue({ status: 'committed' });

    await expect(restoreArchivedLegacyPreferencesCandidate('v1-x', { commit })).resolves.toEqual({
      status: 'restored',
    });
    expect(commit).toHaveBeenCalledTimes(1);
    const committed = commit.mock.calls[0][0];
    expect(committed.suiteLibrary.suites[0].id).toBe('s1');
  });

  it('treats unchanged commit as restored', async () => {
    invokeMock.mockResolvedValueOnce(validLegacyRaw());
    const commit = vi.fn().mockResolvedValue({ status: 'unchanged' });

    await expect(restoreArchivedLegacyPreferencesCandidate('v1-x', { commit })).resolves.toEqual({
      status: 'restored',
    });
  });

  it('reports unavailable and invalid candidates without committing', async () => {
    invokeMock.mockResolvedValueOnce(null);
    const commit = vi.fn();
    await expect(restoreArchivedLegacyPreferencesCandidate('gone', { commit })).resolves.toEqual({
      status: 'candidate-unavailable',
    });

    invokeMock.mockResolvedValueOnce('not-json{');
    await expect(restoreArchivedLegacyPreferencesCandidate('v1-x', { commit })).resolves.toEqual({
      status: 'invalid-candidate',
    });

    // sanitizeLegacyPreferencesCandidate 对 JSON 但非对象结构同样拒绝。
    invokeMock.mockResolvedValueOnce('"just a string"');
    await expect(restoreArchivedLegacyPreferencesCandidate('v1-x', { commit })).resolves.toEqual({
      status: 'invalid-candidate',
    });

    expect(commit).not.toHaveBeenCalled();
  });

  it('surfaces commit failures for re-preview', async () => {
    invokeMock.mockResolvedValueOnce(validLegacyRaw());

    await expect(
      restoreArchivedLegacyPreferencesCandidate('v1-x', {
        commit: vi.fn().mockResolvedValue({ status: 'conflict' }),
      }),
    ).resolves.toEqual({ status: 'conflict' });

    invokeMock.mockResolvedValueOnce(validLegacyRaw());
    await expect(
      restoreArchivedLegacyPreferencesCandidate('v1-x', {
        commit: vi.fn().mockResolvedValue({ status: 'storage-failure' }),
      }),
    ).resolves.toEqual({ status: 'storage-failure' });

    invokeMock.mockResolvedValueOnce(validLegacyRaw());
    await expect(
      restoreArchivedLegacyPreferencesCandidate('v1-x', {
        commit: vi.fn().mockResolvedValue({ status: 'commit-outcome-unknown' }),
      }),
    ).resolves.toEqual({ status: 'commit-outcome-unknown' });
  });
});

describe('candidate file export and parse', () => {
  it('exports only the legacy preferences key from the given storage', () => {
    const storage = createStorageStub({
      [PREFERENCES_KEY]: '{"petScale":1}',
      'z-pet.story.chapter-1': 'unrelated',
    });

    const exported = exportLegacyPreferencesCandidateFile(storage);

    expect(exported).not.toBeNull();
    const payload = JSON.parse(exported!.content);
    expect(payload.kind).toBe('z-pet-legacy-preferences-candidate');
    expect(payload.key).toBe(PREFERENCES_KEY);
    expect(payload.raw).toBe('{"petScale":1}');
    expect(exported!.fileName).toMatch(/^z-pet-legacy-preferences-\d{4}-\d{2}-\d{2}\.json$/);

    // 导出只读不写。
    expect(storage.getItem('z-pet.story.chapter-1')).toBe('unrelated');
  });

  it('returns null when the origin has no legacy candidate', () => {
    expect(exportLegacyPreferencesCandidateFile(createStorageStub())).toBeNull();
  });

  it('parses exported candidate files and rejects unrelated json', () => {
    const storage = createStorageStub({ [PREFERENCES_KEY]: '{"petScale":1}' });
    const exported = exportLegacyPreferencesCandidateFile(storage)!;

    const parsed = parseLegacyPreferencesCandidateFile(exported.content);
    expect(parsed).toEqual({ raw: '{"petScale":1}', originNote: undefined });

    expect(parseLegacyPreferencesCandidateFile('{nope')).toEqual({ error: 'invalid-json' });
    expect(parseLegacyPreferencesCandidateFile(JSON.stringify({ raw: '{}' }))).toEqual({
      error: 'not-candidate-file',
    });
  });

  it('round-trips an origin note through parse', () => {
    const file = JSON.stringify({
      kind: 'z-pet-legacy-preferences-candidate',
      key: PREFERENCES_KEY,
      raw: '{"petScale":2}',
      origin: 'tauri://localhost',
      exportedAt: '2026-09-22T00:00:00Z',
    });

    expect(parseLegacyPreferencesCandidateFile(file)).toEqual({
      raw: '{"petScale":2}',
      originNote: 'tauri://localhost',
    });
  });
});
