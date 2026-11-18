import type { PetSuiteAvatarCrop } from "../state/pet-preferences-types";
import { isPetSuiteAvatarCropSquare } from "../state/pet-suite-avatar";

export interface AvatarImageSize { width: number; height: number }
export interface AvatarCropRect { x: number; y: number; size: number }
export type AvatarCropCorner = "nw" | "ne" | "sw" | "se";

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

export function createAvatarCrop(size: AvatarImageSize, saved?: PetSuiteAvatarCrop, recommended?: PetSuiteAvatarCrop): AvatarCropRect {
	const preferred = saved && isPetSuiteAvatarCropSquare(saved, size) ? saved : recommended;
	if (preferred) {
		const side = Math.min(preferred.width * size.width, preferred.height * size.height);
		return moveAvatarCrop({ x: preferred.x * size.width, y: preferred.y * size.height, size: side }, size, 0, 0);
	}
	const side = Math.min(size.width, size.height);
	return { x: (size.width - side) / 2, y: (size.height - side) / 2, size: side };
}

export function moveAvatarCrop(crop: AvatarCropRect, image: AvatarImageSize, dx: number, dy: number): AvatarCropRect {
	return { ...crop, x: clamp(crop.x + dx, 0, image.width - crop.size), y: clamp(crop.y + dy, 0, image.height - crop.size) };
}

export function scaleAvatarCrop(crop: AvatarCropRect, image: AvatarImageSize, side: number): AvatarCropRect {
	const size = clamp(side, 1, Math.min(image.width, image.height));
	return moveAvatarCrop({ x: crop.x + (crop.size - size) / 2, y: crop.y + (crop.size - size) / 2, size }, image, 0, 0);
}

/** Resize about the opposite corner, in source pixels, keeping a square inside the image. */
export function resizeAvatarCrop(crop: AvatarCropRect, image: AvatarImageSize, corner: AvatarCropCorner, dx: number, dy: number): AvatarCropRect {
	const east = corner.includes("e");
	const south = corner.includes("s");
	const anchorX = crop.x + (east ? 0 : crop.size);
	const anchorY = crop.y + (south ? 0 : crop.size);
	const limit = Math.min(east ? image.width - anchorX : anchorX, south ? image.height - anchorY : anchorY);
	const size = clamp(crop.size + ((east ? dx : -dx) + (south ? dy : -dy)) / 2, Math.min(1, limit), limit);
	return { x: east ? anchorX : anchorX - size, y: south ? anchorY : anchorY - size, size };
}

export function normalizeAvatarCrop(crop: AvatarCropRect, image: AvatarImageSize): PetSuiteAvatarCrop {
	const width = crop.size / image.width;
	const height = crop.size / image.height;
	return { x: clamp(crop.x / image.width, 0, 1 - width), y: clamp(crop.y / image.height, 0, 1 - height), width, height };
}
