import type { PetSuiteAvatarCrop } from "../suite/pet-suite-model";
import { readPetImageDataUrl } from "./pet-image-data-url";

const SCAN_SIZE = 160;
const VISIBLE_ALPHA = 48;
export const SUITE_AVATAR_SIZE = 256;

export interface SuiteAvatarImage {
	dataUrl: string;
	crop: PetSuiteAvatarCrop;
}

/** Return the coordinate of the pixel at this rank, ignoring sparse outliers at either end. */
function percentile(histogram: Uint32Array, count: number, fraction: number): number {
	let rank = Math.floor((count - 1) * fraction);
	return histogram.findIndex((weight) => {
		rank -= weight;
		return rank < 0;
	});
}

export function recommendSuiteAvatarCrop(
	sample: Pick<ImageData, "width" | "height" | "data">,
	source: { width: number; height: number },
): PetSuiteAvatarCrop | null {
	const { width, height, data } = sample;
	const columns = new Uint32Array(width);
	const rows = new Uint32Array(height);
	let count = 0;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (data[(y * width + x) * 4 + 3] < VISIBLE_ALPHA) continue;
			rows[y]++;
			columns[x]++;
			count++;
		}
	}
	if (!count) return null;

	const scaleX = source.width / width;
	const scaleY = source.height / height;
	const top = percentile(rows, count, 0.001);
	const bottom = percentile(rows, count, 0.999) + 1;
	const left = percentile(columns, count, 0.001);
	const right = percentile(columns, count, 0.999) + 1;
	const subjectHeight = (bottom - top) * scaleY;
	const subjectWidth = (right - left) * scaleX;
	let centerX = (left + right) / 2 * scaleX;
	let portraitTop: number | undefined;
	let side = Math.max(subjectWidth, subjectHeight) * 1.08;

	// Compact pets fit as a whole. For upright sprites center the frame on the upper silhouette.
	if (subjectWidth < 0.86 * subjectHeight) {
		const upperColumns = new Uint32Array(width);
		let upperCount = 0;
		for (let y = top; y < top + (bottom - top) * 0.4; y++) {
			for (let x = 0; x < width; x++) {
				if (data[(y * width + x) * 4 + 3] < VISIBLE_ALPHA) continue;
				upperColumns[x]++;
				upperCount++;
			}
		}
		const headLeft = percentile(upperColumns, upperCount, 0.015);
		const headRight = percentile(upperColumns, upperCount, 0.985) + 1;
		centerX = (headLeft + headRight) / 2 * scaleX;
		const headWidth = (headRight - headLeft) * scaleX;
		side = Math.max(subjectHeight * 0.52, Math.min(headWidth * 1.12, subjectHeight * 0.66));
		portraitTop = top * scaleY - 0.026 * subjectHeight;
	}

	side = Math.min(source.width, source.height, Math.max(1, Math.round(side)));
	const cropTop = portraitTop ?? ((top + bottom) * scaleY - side) / 2;
	return {
		x: Math.max(0, Math.min(source.width - side, Math.round(centerX - side / 2))) / source.width,
		y: Math.max(0, Math.min(source.height - side, Math.round(cropTop))) / source.height,
		width: side / source.width,
		height: side / source.height,
	};
}

export async function loadSuiteAvatarSource(src: string): Promise<HTMLImageElement> {
	if (!src) throw new Error("默认桌宠图片不可用，请稍后重试。");
	const image = new Image();
	// The desktop asset protocol requires anonymous CORS for canvas pixel access and PNG export.
	image.crossOrigin = "anonymous";
	image.src = src;
	try {
		await image.decode();
	} catch {
		throw new Error("默认桌宠图片无法读取，请稍后重试。");
	}
	if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth > 4096 || image.naturalHeight > 4096) {
		throw new Error("请使用宽高均不超过 4096 像素的图片。");
	}
	return image;
}

export function samplePetPortrait(image: HTMLImageElement | HTMLCanvasElement): ImageData {
	const size = "naturalWidth" in image ? { width: image.naturalWidth, height: image.naturalHeight } : image;
	const scale = Math.min(1, SCAN_SIZE / Math.max(size.width, size.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(size.width * scale));
	canvas.height = Math.max(1, Math.round(size.height * scale));
	const context = canvas.getContext("2d");
	if (!context) throw new Error("当前环境无法读取头像，请重新打开窗口。");
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	return context.getImageData(0, 0, canvas.width, canvas.height);
}

export function scanSuiteAvatarCrop(image: HTMLImageElement): PetSuiteAvatarCrop | null {
	return recommendSuiteAvatarCrop(samplePetPortrait(image), { width: image.naturalWidth, height: image.naturalHeight });
}

export function drawSuiteAvatarCrop(canvas: HTMLCanvasElement, image: HTMLImageElement, crop: PetSuiteAvatarCrop): void {
	const context = canvas.getContext("2d");
	if (!context) throw new Error("当前环境无法生成头像，请重新打开窗口。");
	const { naturalWidth: width, naturalHeight: height } = image;
	context.clearRect(0, 0, canvas.width, canvas.height);
	context.drawImage(image, crop.x * width, crop.y * height, crop.width * width, crop.height * height, 0, 0, canvas.width, canvas.height);
}

export async function exportSuiteAvatarImage(canvas: HTMLCanvasElement): Promise<string> {
	const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
	if (!pixels?.some((channel, index) => index % 4 === 3 && channel > 0)) {
		throw new Error("裁切区域为空，请调整裁切范围。");
	}
	const dataUrl = canvas.toDataURL("image/png");
	if (!await readPetImageDataUrl(dataUrl)) throw new Error("无法生成头像，请重试。");
	return dataUrl;
}

/** Automatic initialization is optional when the genuine idle image cannot be read or has no content. */
export async function generateSuiteAvatarImage(src: string): Promise<SuiteAvatarImage | null> {
	try {
		const image = await loadSuiteAvatarSource(src);
		const crop = scanSuiteAvatarCrop(image);
		if (!crop) return null;
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = SUITE_AVATAR_SIZE;
		drawSuiteAvatarCrop(canvas, image, crop);
		return { dataUrl: await exportSuiteAvatarImage(canvas), crop };
	} catch {
		return null;
	}
}
