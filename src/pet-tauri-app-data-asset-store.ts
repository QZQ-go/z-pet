import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { AppDataAssetStoreDriver } from './pet-app-data-asset-store';

export function createTauriAppDataAssetStoreDriver(): AppDataAssetStoreDriver {
  return {
    readIndexJson() {
      return invoke<string | null>('read_app_data_asset_index');
    },
    writeIndexJson(json) {
      return invoke<void>('write_app_data_asset_index', { json });
    },
    writeAssetFile(path, bytes) {
      return invoke<string>('write_app_data_asset_file', {
        path,
        bytes: Array.from(bytes),
      });
    },
    assetPathToSrc(path) {
      return convertFileSrc(path);
    },
  };
}
