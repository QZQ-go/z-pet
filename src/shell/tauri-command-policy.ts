import { invoke as tauriInvoke } from '@tauri-apps/api/core';

export interface TauriCommandError {
  code: string;
  stage: string;
  retryable: boolean;
  message: string;
}

export function parseTauriCommandError(value: unknown): TauriCommandError | undefined {
  let candidate = value;
  if (typeof candidate === 'string') {
    try { candidate = JSON.parse(candidate); } catch { return undefined; }
  }
  if (typeof candidate !== 'object' || candidate === null) return undefined;
  const error = candidate as Partial<TauriCommandError>;
  if (typeof error.code !== 'string' || !error.code || typeof error.stage !== 'string'
    || !error.stage || typeof error.retryable !== 'boolean' || typeof error.message !== 'string') return undefined;
  return { code: error.code, stage: error.stage, retryable: error.retryable, message: error.message };
}

export async function invokeTauriCommand<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await tauriInvoke<T>(command, args);
  } catch (cause) {
    const contract = parseTauriCommandError(cause);
    if (contract) throw Object.assign(new Error(contract.message), contract);
    throw cause;
  }
}
