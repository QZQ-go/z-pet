import { invoke as tauriInvoke, type InvokeArgs, type InvokeOptions } from '@tauri-apps/api/core';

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

// Tauri sends a top-level Uint8Array as binary. Keep only the small UTF-8
// metadata in an ASCII header so arbitrary file names survive WebView fetch.
export function tauriFileWriteOptions(path: string, stagingId?: string): InvokeOptions {
  const metadata = new TextEncoder().encode(JSON.stringify({ path, stagingId }));
  let binary = '';
  for (const byte of metadata) binary += String.fromCharCode(byte);
  return { headers: { 'x-zpet-file': btoa(binary) } };
}

export async function invokeTauriCommand<T>(
  command: string,
  args?: InvokeArgs,
  options?: InvokeOptions,
): Promise<T> {
  try {
    return options ? await tauriInvoke<T>(command, args, options) : await tauriInvoke<T>(command, args);
  } catch (cause) {
    const contract = parseTauriCommandError(cause);
    if (contract) throw Object.assign(new Error(contract.message), contract);
    throw cause;
  }
}
