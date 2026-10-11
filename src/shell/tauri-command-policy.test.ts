import { describe, expect, it } from 'vitest';
import { parseTauriCommandError } from './tauri-command-policy';
import policyContract from '../../contracts/tauri-command-policy.v1.json';

describe('Tauri command error contract', () => {
  it('accepts Rust JSON errors and direct serialized objects identically', () => {
    const error = { code: 'caller-window-not-allowed', stage: 'authorize', retryable: false, message: 'denied' };
    expect(parseTauriCommandError(JSON.stringify(error))).toEqual(error);
    expect(parseTauriCommandError(error)).toEqual(error);
    expect(Object.keys(parseTauriCommandError(error)!).sort()).toEqual([...policyContract.errorFields].sort());
  });

  it('rejects partial or malformed errors without inventing a retry policy', () => {
    expect(parseTauriCommandError('denied')).toBeUndefined();
    expect(parseTauriCommandError({ code: 'denied', message: 'denied' })).toBeUndefined();
    expect(parseTauriCommandError({ code: 'denied', stage: 'authorize', retryable: 'false', message: 'denied' })).toBeUndefined();
  });
});
