import {
  deleteAppDataAsset,
  installUploadedAppDataAsset,
  type AppDataAssetStoreDriver,
} from '../asset-store/pet-app-data-asset-store';
import { readPetImageDataUrl } from '../asset-store/pet-image-data-url';
import { createTauriAppDataAssetStoreDriver } from '../asset-store/pet-tauri-app-data-asset-store';
import type { PetGalleryItem } from '../suite/pet-suite-model';
import { assertPetSuiteWritable } from '../suite/pet-suite-policy';

let pendingUploads: Promise<void> = Promise.resolve();

export async function installPetGalleryUploads(
  items: PetGalleryItem[],
  driver: AppDataAssetStoreDriver | null = createDefaultUploadDriver(),
): Promise<PetGalleryItem[]> {
  // Validate the complete batch before a single file can reach the asset store.
  const batch = items.map((item) => {
    if (!item.suiteId?.trim()) throw new Error('suite-target-required');
    assertPetSuiteWritable(item.suiteId);
    return { ...item };
  });
  if (!driver) return batch;

  const result = pendingUploads.then(() => installGalleryUploads(batch, driver));
  pendingUploads = result.then(() => undefined, () => undefined);
  return result;
}

async function installGalleryUploads(
  items: PetGalleryItem[],
  driver: AppDataAssetStoreDriver,
): Promise<PetGalleryItem[]> {
  const installedItems: PetGalleryItem[] = [];
  // Each install reads and rewrites the asset index, so batch installs must be sequential.
  try {
    for (const item of items) {
      const payload = await readPetImageDataUrl(item.src)
        ?? await convertImageToPng(item.src);
      if (!payload) {
        throw new Error('Unsupported gallery image');
      }

      const asset = await installUploadedAppDataAsset(driver, {
        assetId: `user:upload/${item.id}`,
        ...payload,
        originalName: item.originalImageName,
      });
      if (!asset) {
        throw new Error('Gallery image could not be installed');
      }

      installedItems.push({
        ...item,
        assetRef: { type: 'user', assetId: asset.assetId },
        assetId: asset.assetId,
        src: asset.src,
      });
    }
  } catch (error) {
    for (const item of installedItems.reverse()) {
      try {
        await deleteAppDataAsset(driver, item.assetId!);
      } catch {
        // Leave any failed rollback for asset-store garbage collection.
      }
    }
    throw error;
  }

  return installedItems;
}

async function convertImageToPng(src: string) {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Gallery image could not be decoded'));
    image.src = src;
  });
  if (image.naturalWidth > 4096 || image.naturalHeight > 4096) {
    throw new Error('Gallery image is too large');
  }

  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Gallery image could not be converted');
  }
  context.drawImage(image, 0, 0);
  return readPetImageDataUrl(canvas.toDataURL('image/png'));
}

function createDefaultUploadDriver(): AppDataAssetStoreDriver | null {
  return typeof window !== 'undefined'
    && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
    ? createTauriAppDataAssetStoreDriver()
    : null;
}
