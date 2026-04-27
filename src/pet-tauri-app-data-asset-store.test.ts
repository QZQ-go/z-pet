import { beforeEach, describe, expect, it, vi } from 'vitest';

const { convertFileSrcMock, invokeMock } = vi.hoisted(() => ({
  convertFileSrcMock: vi.fn((path: string) => `asset://${path}`),
  invokeMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: convertFileSrcMock,
  invoke: invokeMock,
}));

import { createTauriAppDataAssetStoreDriver } from './pet-tauri-app-data-asset-store';

describe('pet-tauri-app-data-asset-store', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    convertFileSrcMock.mockImplementation((path: string) => `asset://${path}`);
  });

  it('reads the installed asset index through the tauri app data command', async () => {
    invokeMock.mockResolvedValue('{"version":1,"assets":[]}');

    const driver = createTauriAppDataAssetStoreDriver();

    await expect(driver.readIndexJson()).resolves.toBe('{"version":1,"assets":[]}');
    expect(invokeMock).toHaveBeenCalledWith('read_app_data_asset_index');
  });

  it('writes the installed asset index through the tauri app data command', async () => {
    invokeMock.mockResolvedValue(undefined);

    const driver = createTauriAppDataAssetStoreDriver();

    await driver.writeIndexJson('{"version":1,"assets":[]}');

    expect(invokeMock).toHaveBeenCalledWith('write_app_data_asset_index', {
      json: '{"version":1,"assets":[]}',
    });
  });

  it('writes asset bytes through the tauri app data command', async () => {
    invokeMock.mockResolvedValue('/Users/qzq/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp');
    const bytes = new Uint8Array([1, 2, 3]);

    const driver = createTauriAppDataAssetStoreDriver();
    await expect(driver.writeAssetFile('uploads/idle.webp', bytes)).resolves.toBe(
      '/Users/qzq/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp',
    );

    expect(invokeMock).toHaveBeenCalledWith('write_app_data_asset_file', {
      path: 'uploads/idle.webp',
      bytes: [1, 2, 3],
    });
  });

  it('converts app data asset paths through the tauri asset protocol', () => {
    const driver = createTauriAppDataAssetStoreDriver();

    expect(driver.assetPathToSrc('/Users/qzq/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp')).toBe(
      'asset:///Users/qzq/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp',
    );
    expect(convertFileSrcMock).toHaveBeenCalledWith(
      '/Users/qzq/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp',
    );
  });
});
