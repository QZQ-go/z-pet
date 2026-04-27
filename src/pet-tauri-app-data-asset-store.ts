import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { AppDataAssetStoreDriver } from './pet-app-data-asset-store';
import type { InstalledUserAssetEntry } from './pet-installed-asset-store';
import type { PetSuitePackageExportDriver } from './pet-suite-package-export';

const USER_UPLOAD_PREFIX = 'user:upload/';
const USER_IMPORTED_PREFIX = 'user:imported/';
const SAFE_PATH_FRAGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;

export function createTauriAppDataAssetStoreDriver(): AppDataAssetStoreDriver & PetSuitePackageExportDriver {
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
    assetPathToSrc(path) {
      return convertFileSrc(path);
    },
  };
}

function resolveInstalledAssetPath(asset: InstalledUserAssetEntry): string | null {
  const extension = extensionForInstalledAssetMime(asset.mime);

  if (asset.assetId.startsWith(USER_UPLOAD_PREFIX)) {
    const assetName = asset.assetId.slice(USER_UPLOAD_PREFIX.length);
    return isSafePathFragment(assetName) ? `uploads/${assetName}.${extension}` : null;
  }

  if (asset.assetId.startsWith(USER_IMPORTED_PREFIX)) {
    const importedPath = asset.assetId.slice(USER_IMPORTED_PREFIX.length);
    const [packageId, packageAssetId, extraPart] = importedPath.split('/');
    if (
      extraPart !== undefined ||
      !packageId ||
      !packageAssetId ||
      !isSafePathFragment(packageId) ||
      !isSafePathFragment(packageAssetId)
    ) {
      return null;
    }

    return `imported/${packageId}/${packageAssetId}.${extension}`;
  }

  return null;
}

function extensionForInstalledAssetMime(mime: InstalledUserAssetEntry['mime']): 'png' | 'webp' {
  return mime === 'image/png' ? 'png' : 'webp';
}

function normalizeTauriAssetBytes(bytes: ArrayBuffer | number[]): Uint8Array {
  return bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes);
}

function isSafePathFragment(value: string): boolean {
  return value.length > 0 && value.length <= 128 && SAFE_PATH_FRAGMENT_PATTERN.test(value);
}
