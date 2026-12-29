import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { tauriFileWriteOptions } from '../shell/tauri-command-policy';
import type { AppDataAssetStoreDriver } from './pet-app-data-asset-store';
import { resolveInstalledUserAssetPath, type InstalledUserAssetEntry } from './pet-installed-asset-store';
import type { PetSuitePackageExportDriver } from '../suite/pet-suite-package-export';

export interface TauriAppDataAssetStoreDriver
  extends Omit<AppDataAssetStoreDriver, 'readAssetBytes'>, PetSuitePackageExportDriver {
  createAssetStagingDirectory(): Promise<string>;
  writeStagedAssetFile(stagingId: string, path: string, bytes: Uint8Array): Promise<void>;
  commitStagedAssetFile(stagingId: string, path: string): Promise<string>;
  deleteAssetStagingDirectory(stagingId: string): Promise<void>;
  resolveAssetFilePath(path: string): Promise<string>;
}

export function createTauriAppDataAssetStoreDriver(): TauriAppDataAssetStoreDriver {
  return {
    readIndexJson() {
      return invoke<string | null>('read_app_data_asset_index');
    },
    writeIndexJson(json, expectedRevision) {
      return invoke<void>('write_app_data_asset_index', {
        json,
        ...(expectedRevision === undefined ? {} : { expectedRevision }),
      });
    },
    writeAssetFile(path, bytes) {
      return invoke<string>('write_app_data_asset_file', bytes, tauriFileWriteOptions(path));
    },
    createAssetStagingDirectory() {
      return invoke<string>('create_app_data_asset_staging_directory');
    },
    writeStagedAssetFile(stagingId, path, bytes) {
      return invoke<void>('write_app_data_staged_asset_file', bytes, tauriFileWriteOptions(path, stagingId));
    },
    commitStagedAssetFile(stagingId, path) {
      return invoke<string>('commit_app_data_staged_asset_file', {
        stagingId,
        path,
      });
    },
    deleteAssetStagingDirectory(stagingId) {
      return invoke<void>('delete_app_data_asset_staging_directory', {
        stagingId,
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
      // Rust fs commands return Windows backslash paths; convertFileSrc would
      // encode them as %5C, which the preferences sanitizer rejects (asset
      // store paths must use forward slashes). Normalize before converting.
      return convertFileSrc(path.split('\\').join('/'));
    },
  };
}

function resolveInstalledAssetPath(asset: InstalledUserAssetEntry): string | null {
  return resolveInstalledUserAssetPath(asset);
}

function normalizeTauriAssetBytes(bytes: ArrayBuffer | number[]): Uint8Array {
  return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
}
