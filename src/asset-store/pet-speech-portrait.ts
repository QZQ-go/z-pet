import { recommendSuiteAvatarCrop } from "./suite-avatar-image";
import type { PetSuiteAvatarCrop } from "../state/pet-preferences-types";

/** Normalized source coordinates at the sides of the face, or viewport CSS pixels after projection. */
export interface PetSpeechAnchor {
	left: number;
	right: number;
	y: number;
}

type PortraitSample = Pick<ImageData, "width" | "height" | "data">;

/** Detached thought marks, steam and accessories should not shift the portrait crop. */
function isolateSubject(sample: PortraitSample): PortraitSample {
	const { width, height } = sample;
	const labels = new Uint32Array(width * height);
	const queue = new Uint32Array(labels.length);
	let largest = 0;
	let largestCount = 0;
	for (let start = 0; start < labels.length; start++) {
		if (labels[start] || sample.data[start * 4 + 3] < 96) continue;
		const label = start + 1;
		let count = 1;
		queue[0] = start;
		labels[start] = label;
		function visit(pixel: number) {
			if (labels[pixel] || sample.data[pixel * 4 + 3] < 96) return;
			labels[pixel] = label;
			queue[count++] = pixel;
		}
		for (let index = 0; index < count; index++) {
			const pixel = queue[index];
			if (pixel % width > 0) visit(pixel - 1);
			if (pixel % width < width - 1) visit(pixel + 1);
			if (pixel >= width) visit(pixel - width);
			if (pixel < labels.length - width) visit(pixel + width);
		}
		if (count > largestCount) {
			largestCount = count;
			largest = label;
		}
	}
	const data = new Uint8ClampedArray(sample.data);
	for (let pixel = 0; pixel < labels.length; pixel++) {
		if (!largest || labels[pixel] !== largest) data[pixel * 4 + 3] = 0;
	}
	return { width, height, data };
}

/**
 * Locate a likely eye line inside the portrait. The portrait estimator isolates the
 * upper silhouette of tall sprites and retains the whole face of compact mascots.
 * Paired horizontal details inside that region follow open/closed eyes across expressions.
 */
export function locatePetSpeechPortrait(
	sample: PortraitSample,
	sourceCrop?: PetSuiteAvatarCrop,
): PetSpeechAnchor | null {
	const subject = sourceCrop ? sample : isolateSubject(sample);
	const { width, height, data } = subject;
	const crop = sourceCrop ?? recommendSuiteAvatarCrop(subject, subject);
	if (!crop) return null;
	const centerX = (crop.x + crop.width / 2) * width;
	const portraitWidth = crop.width * width;
	const portraitHeight = crop.height * height;
	const top = crop.y * height;
	const centerY = top + portraitHeight / 2;
	const step = Math.max(1, Math.round(portraitHeight * 0.055));
	const minY = Math.max(step, Math.floor(top + portraitHeight * 0.26));
	const maxY = Math.min(height - step - 1, Math.ceil(top + portraitHeight * 0.75));
	const minX = Math.max(0, Math.floor(centerX - portraitWidth * 0.33));
	const maxX = Math.min(width - 1, Math.ceil(centerX + portraitWidth * 0.33));

	function lightness(offset: number): number {
		return 0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2];
	}

	let eyeY = Math.round(centerY);
	let bestScore = 0;
	for (let y = minY; y <= maxY; y++) {
		let leftContrast = 0;
		let rightContrast = 0;
		for (let x = minX; x <= maxX; x++) {
			const offset = (y * width + x) * 4;
			const above = offset - step * width * 4;
			const below = offset + step * width * 4;
			if (Math.min(data[offset + 3], data[above + 3], data[below + 3]) < 96) continue;
			const contrast = Math.max(0, (lightness(above) + lightness(below)) / 2 - lightness(offset));
			if (x < centerX) leftContrast += contrast;
			else rightContrast += contrast;
		}
		const offsetFromCenter = (y - centerY) / (portraitHeight * 0.12);
		const centerWeight = Math.exp(-0.5 * offsetFromCenter ** 2);
		const score = Math.min(leftContrast, rightContrast) * centerWeight;
		if (score > bestScore) {
			bestScore = score;
			eyeY = y;
		}
	}

	// The tail sits at cheek level. Find actual lateral silhouette edges there,
	// staying inside the portrait so an outstretched arm or accessory cannot claim it.
	const y = Math.max(0, Math.min(height - 1, Math.round(eyeY + portraitHeight * 0.045)));
	let left = Math.max(0, Math.floor(crop.x * width));
	let right = Math.min(width - 1, Math.ceil((crop.x + crop.width) * width) - 1);
	while (left <= right && data[(y * width + left) * 4 + 3] < 96) left++;
	while (right >= left && data[(y * width + right) * 4 + 3] < 96) right--;
	return left <= right ? { left: left / width, right: (right + 1) / width, y: (y + 0.5) / height } : null;
}
