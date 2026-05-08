import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { AppDataAssetStoreDriver } from './pet-app-data-asset-store';
import { resolveInstalledUserAssetPath, type InstalledUserAssetEntry } from './pet-installed-asset-store';
import type { PetSuitePackageExportDriver } from './pet-suite-package-export';

export interface TauriAppDataAssetStoreDriver extends AppDataAssetStoreDriver, PetSuitePackageExportDriver {
  resolveAssetFilePath(path: string): Promise<string>;
}

export function createTauriAppDataAssetStoreDriver(): TauriAppDataAssetStoreDriver {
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
    deleteAssetFile(path) {
      return invoke<void>('delete_app_data_asset_file', { path });
    },
    async readAssetBytes(asset) {
      const path = resolveInstalledAssetPath(asset);
      if (!path) {
        return null;
      }

      const bytes = normalizeTauriAssetBytes(
        await invoke<ArrayBuffer | number[]>('read_app_data_asset_file', { path }),
      );
      return bytes.byteLength > 0 ? bytes : null;
    },
    resolveAssetFilePath(path) {
      return invoke<string>('resolve_app_data_asset_file_path', { path });
    },
    assetPathToSrc(path) {
      return convertFileSrc(path);
    },
  };
}

function resolveInstalledAssetPath(asset: InstalledUserAssetEntry): string | null {
  return resolveInstalledUserAssetPath(asset);
}

function normalizeTauriAssetBytes(bytes: ArrayBuffer | number[]): Uint8Array {
  return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
}
