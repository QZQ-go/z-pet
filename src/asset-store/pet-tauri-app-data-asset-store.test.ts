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
    invokeMock.mockResolvedValue('/Users/example/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp');
    const bytes = new Uint8Array([17, 1, 2, 3, 99]).subarray(1, 4);

    const driver = createTauriAppDataAssetStoreDriver();
    await expect(driver.writeAssetFile('uploads/idle.webp', bytes)).resolves.toBe(
      '/Users/example/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp',
    );

    const [command, body, options] = invokeMock.mock.calls[0];
    expect(command).toBe('write_app_data_asset_file');
    expect(body).toBe(bytes);
    expect(JSON.parse(atob(options.headers['x-zpet-file']))).toEqual({ path: 'uploads/idle.webp' });
  });

  it('creates app data asset staging directories through the tauri command', async () => {
    invokeMock.mockResolvedValue('stage-1');

    const driver = createTauriAppDataAssetStoreDriver();

    await expect(driver.createAssetStagingDirectory()).resolves.toBe('stage-1');
    expect(invokeMock).toHaveBeenCalledWith('create_app_data_asset_staging_directory');
  });

  it('writes staged asset bytes through the tauri command', async () => {
    invokeMock.mockResolvedValue(undefined);
    const bytes = new Uint8Array(8 * 1024 * 1024);

    const driver = createTauriAppDataAssetStoreDriver();
    await driver.writeStagedAssetFile('stage-1', 'imports/pkg-1/idle.webp', bytes);

    const [command, body, options] = invokeMock.mock.calls[0];
    expect(command).toBe('write_app_data_staged_asset_file');
    expect(body).toBe(bytes);
    expect(JSON.parse(atob(options.headers['x-zpet-file']))).toEqual({
      stagingId: 'stage-1',
      path: 'imports/pkg-1/idle.webp',
    });
  });

  it('commits staged asset bytes through the tauri command', async () => {
    invokeMock.mockResolvedValue('/Users/example/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp');

    const driver = createTauriAppDataAssetStoreDriver();

    await expect(driver.commitStagedAssetFile('stage-1', 'uploads/idle.webp')).resolves.toBe(
      '/Users/example/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp',
    );
    expect(invokeMock).toHaveBeenCalledWith('commit_app_data_staged_asset_file', {
      stagingId: 'stage-1',
      path: 'uploads/idle.webp',
    });
  });

  it('deletes app data asset staging directories through the tauri command', async () => {
    invokeMock.mockResolvedValue(undefined);

    const driver = createTauriAppDataAssetStoreDriver();
    await driver.deleteAssetStagingDirectory('stage-1');

    expect(invokeMock).toHaveBeenCalledWith('delete_app_data_asset_staging_directory', {
      stagingId: 'stage-1',
    });
  });

  it('deletes asset bytes through the tauri app data command', async () => {
    invokeMock.mockResolvedValue(undefined);

    const driver = createTauriAppDataAssetStoreDriver();
    await driver.deleteAssetFile('uploads/idle.webp');

    expect(invokeMock).toHaveBeenCalledWith('delete_app_data_asset_file', {
      path: 'uploads/idle.webp',
    });
  });

  it('reads uploaded asset bytes through the tauri app data command for zpet export', async () => {
    invokeMock.mockResolvedValue([1, 2, 3]);

    const driver = createTauriAppDataAssetStoreDriver();

    await expect(driver.readAssetBytes({
      assetId: 'user:upload/idle',
      src: 'asset://local/uploads/idle.webp',
      mime: 'image/webp',
      size: 3,
      source: 'upload',
    })).resolves.toEqual(new Uint8Array([1, 2, 3]));
    expect(invokeMock).toHaveBeenCalledWith('read_app_data_asset_file', {
      path: 'uploads/idle.webp',
    });
  });

  it('resolves app data asset file paths through the tauri command', async () => {
    invokeMock.mockResolvedValue('/Users/example/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp');

    const driver = createTauriAppDataAssetStoreDriver();

    await expect(driver.resolveAssetFilePath('uploads/idle.webp')).resolves.toBe(
      '/Users/example/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp',
    );
    expect(invokeMock).toHaveBeenCalledWith('resolve_app_data_asset_file_path', {
      path: 'uploads/idle.webp',
    });
  });

  it('reads imported package asset bytes through the tauri app data command for zpet export', async () => {
    invokeMock.mockResolvedValue([4, 5, 6]);

    const driver = createTauriAppDataAssetStoreDriver();

    await expect(driver.readAssetBytes({
      assetId: 'user:imported/package-1/rest-phone',
      src: 'asset://local/imported/package-1/rest-phone.png',
      mime: 'image/png',
      size: 3,
      source: 'imported',
      packageId: 'package-1',
    })).resolves.toEqual(new Uint8Array([4, 5, 6]));
    expect(invokeMock).toHaveBeenCalledWith('read_app_data_asset_file', {
      path: 'imported/package-1/rest-phone.png',
    });
  });

  it('normalizes tauri binary command array buffers into asset bytes', async () => {
    invokeMock.mockResolvedValue(new Uint8Array([7, 8, 9]).buffer);

    const driver = createTauriAppDataAssetStoreDriver();

    await expect(driver.readAssetBytes({
      assetId: 'user:upload/idle',
      src: 'asset://local/uploads/idle.webp',
      mime: 'image/webp',
      size: 3,
      source: 'upload',
    })).resolves.toEqual(new Uint8Array([7, 8, 9]));
  });

  it('converts app data asset paths through the tauri asset protocol', () => {
    const driver = createTauriAppDataAssetStoreDriver();

    expect(driver.assetPathToSrc('/Users/example/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp')).toBe(
      'asset:///Users/example/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp',
    );
    expect(convertFileSrcMock).toHaveBeenCalledWith(
      '/Users/example/Library/Application Support/com.qzq.zpet/pet-images/uploads/idle.webp',
    );
  });

  it('normalizes Windows backslash paths before converting to asset srcs', () => {
    const driver = createTauriAppDataAssetStoreDriver();

    const windowsPath = ['C:', 'Users', '17266', 'AppData', 'Local', 'com.qzq.zpet', 'pet-images', 'imported', 'package-1', 'idle.webp'].join('\\');
    driver.assetPathToSrc(windowsPath);

    expect(convertFileSrcMock).toHaveBeenCalledWith(
      'C:/Users/17266/AppData/Local/com.qzq.zpet/pet-images/imported/package-1/idle.webp',
    );
  });
});
