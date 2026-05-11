import { invoke } from '@tauri-apps/api/core';
import type { PetGalleryItem } from '../state/pet-preferences';

export async function reimportGalleryItemsFromDirectory(): Promise<PetGalleryItem[]> {
  return invoke<PetGalleryItem[]>('reimport_gallery_items');
}

export async function reimportGanyuGalleryItemsFromDirectory(): Promise<PetGalleryItem[]> {
  return invoke<PetGalleryItem[]>('reimport_ganyu_gallery_items');
}

export async function reimportFireflyGalleryItemsFromDirectory(): Promise<PetGalleryItem[]> {
  return invoke<PetGalleryItem[]>('reimport_firefly_gallery_items');
}
