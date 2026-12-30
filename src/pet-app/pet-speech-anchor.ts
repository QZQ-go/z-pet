import { loadPetImageForCanvas, resolveContainedImageRect } from "../asset-store/pet-geometry";
import { locatePetSpeechPortrait, type PetSpeechAnchor } from "../asset-store/pet-speech-portrait";
import { samplePetPortrait } from "../asset-store/suite-avatar-image";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import type { PetSuiteAvatarCrop, PetSuiteAvatar } from "../state/pet-preferences-types";
import { resolveSuiteAssetRef } from "../suite/pet-suite-asset-resolver";

const portraitSources = new WeakMap<HTMLElement, { src: string; crop: PetSuiteAvatarCrop }>();
interface MeasuredPortrait {
	src: string;
	crop?: PetSuiteAvatarCrop;
	anchor?: PetSpeechAnchor | null;
}
const portraitByFace = new WeakMap<HTMLImageElement, MeasuredPortrait>();

export function setPetSpeechAvatarSource(root: HTMLElement, avatar?: PetSuiteAvatar, registry?: InstalledAssetRegistry): void {
	const source = avatar?.source;
	const entry = resolveSuiteAssetRef(source?.assetRef, registry);
	if (entry && source) {
		portraitSources.set(root, { src: new URL(entry.src, root.ownerDocument.baseURI).href, crop: source.crop });
	} else {
		portraitSources.delete(root);
	}
}

/** Last resort when a platform can display a sprite but cannot expose its pixels to canvas. */
function readSilhouetteAnchor(root: HTMLElement): PetSpeechAnchor | null {
	const frame = root.querySelector("[data-pet-subject-frame]")?.getBoundingClientRect();
	if (!frame?.width || !frame.height) return null;
	const edges = ["left", "right", "top", "bottom"].map((side) =>
		Number.parseFloat(root.style.getPropertyValue(`--pet-visual-${side}-px`)));
	if (!edges.every(Number.isFinite)) return null;
	const [left, right, top, bottom] = edges;
	const width = right - left;
	const height = bottom - top;
	if (width <= 0 || height <= 0) return null;
	return { left: frame.left + left, right: frame.left + right, y: frame.top + top + Math.min(height * 0.5, width * 0.47) };
}

/** Called only while displaying a reply. Each visible sprite is sampled once per face/source/crop. */
export function readPetSpeechAnchor(root: HTMLElement): PetSpeechAnchor | null {
	const card = root.querySelector(".pet-card");
	if (!card || card.classList.contains("pet-card--flipping")) return null;
	const side = card.classList.contains("pet-card--back-visible") ? "back" : "front";
	const clip = card.querySelector<HTMLCanvasElement>(`.pet-card__face--${side} canvas.pet-clip`);
	if (clip) {
		// Sample the current pose on entry, never the hidden representative still.
		const rect = clip.getBoundingClientRect();
		if (!rect.width || !rect.height) return null;
		try {
			const anchor = locatePetSpeechPortrait(samplePetPortrait(clip));
			if (anchor) return {
				left: rect.left + anchor.left * rect.width,
				right: rect.left + anchor.right * rect.width,
				y: rect.top + anchor.y * rect.height,
			};
		} catch {
			// Unreadable canvases use the same conservative geometry fallback as images.
		}
		return readSilhouetteAnchor(root);
	}
	const image = card.querySelector<HTMLImageElement>(`.pet-card__face--${side} .pet-image`);
	if (!image || !image.complete) return null;
	if (!image.naturalWidth) return readSilhouetteAnchor(root);
	const src = image.currentSrc || image.src;
	const source = portraitSources.get(root);
	const crop = source?.src === src ? source.crop : undefined;
	let portrait = portraitByFace.get(image);
	if (!portrait || portrait.src !== src || !sameCrop(portrait.crop, crop)) {
		const pending: MeasuredPortrait = { src, crop };
		portraitByFace.set(image, pending);
		// asset:// and localhost are different origins in a desktop WebView. An anonymous
		// image can be sampled while the original visible sprite stays undisturbed.
		void loadPetImageForCanvas(src)
			.then((loaded) => locatePetSpeechPortrait(samplePetPortrait(loaded), crop))
			.catch(() => null)
			.then((anchor) => {
				pending.anchor = anchor;
				if (portraitByFace.get(image) === pending) {
					root.dispatchEvent(new Event("pet-speech-anchor-change", { bubbles: true }));
				}
			});
		portrait = pending;
	}

	if (portrait.anchor === undefined) return null;
	if (!portrait.anchor) return readSilhouetteAnchor(root);
	const rect = image.getBoundingClientRect();
	if (!rect.width || !rect.height) return null;
	const contained = resolveContainedImageRect(rect, { width: image.naturalWidth, height: image.naturalHeight });
	return {
		left: rect.left + contained.left + portrait.anchor.left * contained.width,
		right: rect.left + contained.left + portrait.anchor.right * contained.width,
		y: rect.top + contained.top + portrait.anchor.y * contained.height,
	};
}

function sameCrop(first?: PetSuiteAvatarCrop, second?: PetSuiteAvatarCrop): boolean {
	return first?.x === second?.x && first?.y === second?.y
		&& first?.width === second?.width && first?.height === second?.height;
}
