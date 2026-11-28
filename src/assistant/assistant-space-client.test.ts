import { describe, expect, it, vi } from 'vitest';
import {
  SHARED_SPACE_ID,
  createTauriSpaceAdminClient,
  isAssistantSpaceId,
  isAssistantSpaceOwnership,
  sharedSpacePetsLabel,
} from './assistant-space-client';

// ZP-2026-0181：空间标识是共享标识或 12 位专属短 ID，不再是指纹目录名。
describe('assistant space identifiers', () => {
  it('accepts the shared identifier and host-generated dedicated short ids only', () => {
    expect(SHARED_SPACE_ID).toBe('shared');
    expect(isAssistantSpaceId('shared')).toBe(true);
    expect(isAssistantSpaceId('01c550b5d112')).toBe(true);
    for (const rejected of
      [null, undefined, '', 'a'.repeat(64), 'shared ', '../shared', '01c550b5d11', '01C550B5D112', 'workspace-01c550b5d112']) {
      expect(isAssistantSpaceId(rejected)).toBe(false);
    }
  });

  it('recognizes only the four ownership states', () => {
    for (const value of ['shared', 'attached', 'preserved', 'unconfirmed']) expect(isAssistantSpaceOwnership(value)).toBe(true);
    for (const value of [undefined, null, 'orphan', 'SHARED']) expect(isAssistantSpaceOwnership(value)).toBe(false);
  });

  it('passes the space id straight to the read-only native projection', async () => {
    const call = vi.fn(async () => ({ status: 'ok' }));
    const client = createTauriSpaceAdminClient(call);
    await client.spaceSnapshot('shared');
    await client.openSpaceFolder('01c550b5d112');
    expect(call).toHaveBeenNthCalledWith(1, 'assistant_space_snapshot', { spaceId: 'shared' });
    expect(call).toHaveBeenNthCalledWith(2, 'assistant_space_open_folder', { spaceId: '01c550b5d112' });
  });
});

describe('shared workspace label', () => {
  it('names the pets bound to the shared workspace', () => {
    expect(sharedSpacePetsLabel([])).toBe('所有桌宠共用');
    expect(sharedSpacePetsLabel([{ suiteId: 'a', name: '猫娘小Z' }, { suiteId: 'b', name: '砂金' }])).toBe('所有桌宠共用 · 2 只桌宠：猫娘小Z、砂金');
    expect(sharedSpacePetsLabel([{ suiteId: 'a', name: '' }])).toBe('所有桌宠共用');
  });
});
