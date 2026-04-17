import { invoke } from '@tauri-apps/api/core';
import type { PetGalleryItem } from './pet-preferences';

export async function reimportGalleryItemsFromDirectory(): Promise<PetGalleryItem[]> {
  return invoke<PetGalleryItem[]>('reimport_gallery_items');
}
