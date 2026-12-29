import {
	createPetAssetGeometryResolver,
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
} from "../asset-store/pet-asset-geometry";
import type {
	PetAssetGeometryMetadata,
	PetAssetGeometryResolver,
	PetAssetGeometrySnapshot,
} from "../asset-store/pet-asset-geometry";
import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import {
	DEFAULT_PET_VISUAL_GEOMETRY,
	loadPetVisualGeometry,
} from "../asset-store/pet-geometry";
import type { createPetImageManager } from "../asset-store/pet-image-manager";
import { createPetVisualFrameController } from "../asset-store/pet-visual-frame";
import {
	PET_STAGE_BASE_HEIGHT_PX,
	PET_STAGE_BASE_WIDTH_PX,
} from "./layout";
import {
	resolvePetVisualCalibration,
	resolvePetVisualScale,
	type PetVisualCalibration,
} from "../asset-store/pet-visual-scaling";
import type { PetMode } from "../runtime/pet-state";
import type { MountedPetAppElements } from "./mounted-elements";

export const PET_VISUAL_FRAME_ALPHA_THRESHOLD =
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD;

const stageBaseSize = {
	width: PET_STAGE_BASE_WIDTH_PX,
	height: PET_STAGE_BASE_HEIGHT_PX,
};

type PetImageManagerSnapshotResolver = Pick<
	ReturnType<typeof createPetImageManager>,
	"resolveSnapshot"
>;

interface CreatePetAppVisualGeometryControllerOptions {
	root: HTMLElement;
	elements: Pick<
		MountedPetAppElements,
		| "stage"
		| "card"
		| "subjectFrame"
		| "frontImage"
		| "backImage"
		| "resizeOverlay"
	>;
	imageManager: PetImageManagerSnapshotResolver;
	installedAssetRegistry?: InstalledAssetRegistry;
	assetGeometryResolver?: PetAssetGeometryResolver;
}

export interface PetAppVisualGeometryController {
	applyMeasuredVisualFrame(): void;
	setVisualCalibrationPending(pending: boolean): void;
	setVisualScale(scale: number): void;
	applyDefaultVisualGeometry(): void;
	refreshVisualBounds(mode: PetMode): void;
	resolvePreviewGeometry(imageUrl: string): Promise<PetAssetGeometrySnapshot>;
	resolvePreviewScale(imageUrl: string): Promise<{
		scale: number;
		calibration?: PetVisualCalibration;
		snapshot: PetAssetGeometrySnapshot;
	}>;
}

export function resolveInstalledAssetGeometryMetadata(
	imageUrl: string,
	installedAssetRegistry: InstalledAssetRegistry | undefined,
): PetAssetGeometryMetadata | undefined {
	if (!installedAssetRegistry) {
		return undefined;
	}

	return Object.values(installedAssetRegistry).find((entry) =>
		entry.src === imageUrl
	)?.geometryMetadata;
}

export function createPetAppVisualGeometryController({
	root,
	elements,
	imageManager,
	installedAssetRegistry,
	assetGeometryResolver: providedAssetGeometryResolver,
}: CreatePetAppVisualGeometryControllerOptions): PetAppVisualGeometryController {
	function getVisiblePetImage(): HTMLImageElement | null {
		if (elements.card.classList.contains("pet-card--back-visible")) {
			return elements.backImage ?? elements.frontImage;
		}

		return elements.frontImage ?? elements.backImage;
	}

	const visualFrameController = createPetVisualFrameController({
		root,
		stage: elements.stage,
		resizeOverlay: elements.resizeOverlay,
		subjectFrame: elements.subjectFrame,
		getVisibleImage: getVisiblePetImage,
	});
	const assetGeometryResolver = providedAssetGeometryResolver ?? createPetAssetGeometryResolver({
		loadVisualGeometry: loadPetVisualGeometry,
	});

	return {
		applyMeasuredVisualFrame() {
			visualFrameController.applyMeasuredVisualFrame();
		},
		setVisualCalibrationPending(pending) {
			visualFrameController.setVisualCalibrationPending(pending);
		},
		setVisualScale(scale) {
			visualFrameController.setVisualScale(scale);
		},
		applyDefaultVisualGeometry() {
			visualFrameController.applyVisualGeometry(DEFAULT_PET_VISUAL_GEOMETRY, stageBaseSize);
		},
		resolvePreviewGeometry(imageUrl) {
			return assetGeometryResolver.resolve({
				imageUrl,
				metadata: resolveInstalledAssetGeometryMetadata(imageUrl, installedAssetRegistry),
				alphaThreshold: PET_VISUAL_FRAME_ALPHA_THRESHOLD,
				stageBaseSize,
			});
		},
		async resolvePreviewScale(imageUrl) {
			const snapshot = await assetGeometryResolver.resolve({
				imageUrl,
				metadata: resolveInstalledAssetGeometryMetadata(
					imageUrl,
					installedAssetRegistry,
				),
				alphaThreshold: PET_VISUAL_FRAME_ALPHA_THRESHOLD,
				stageBaseSize,
			});
			return snapshot.status === "ready"
				? {
					scale: resolvePetVisualScale(snapshot.geometry, stageBaseSize),
					calibration: resolvePetVisualCalibration(snapshot.geometry, stageBaseSize),
					snapshot,
				}
				: { scale: 1, snapshot };
		},
		refreshVisualBounds(mode) {
			visualFrameController.refreshVisualBounds({
				mode,
				resolveSnapshot: (nextMode) => {
					const snapshot = imageManager.resolveSnapshot(nextMode);
					// Several groups share a slot. During a clip both faces retain
					// the actual idle artwork, and fallback uses the drawn still.
					const src = getVisiblePetImage()?.getAttribute("src") || snapshot.src;
					const hitTestSrc = src === snapshot.src ? snapshot.hitTestSrc : src;
					return {
						...snapshot, src, hitTestSrc,
						geometryMetadata: resolveInstalledAssetGeometryMetadata(
							hitTestSrc,
							installedAssetRegistry,
						),
					};
				},
				alphaThreshold: PET_VISUAL_FRAME_ALPHA_THRESHOLD,
				resolveGeometry: assetGeometryResolver.resolve,
				stageBaseSize,
			});
		},
	};
}
