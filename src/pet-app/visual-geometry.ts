import {
	createPetAssetGeometryResolver,
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD,
} from "../asset-store/pet-asset-geometry";
import type {
	ComputedPetAssetGeometryEvent,
	PetAssetGeometryMetadata,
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
import type { PetMode } from "../runtime/pet-state";
import type { MountedPetAppElements } from "./mounted-elements";

export const PET_VISUAL_FRAME_ALPHA_THRESHOLD =
	PET_ASSET_TRANSPARENT_BOUNDS_ALPHA_THRESHOLD;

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
	persistComputedAssetGeometry?: (event: {
		assetId: string;
		alphaThreshold: number;
		geometry: ComputedPetAssetGeometryEvent["geometry"];
	}) => Promise<void> | void;
}

export interface PetAppVisualGeometryController {
	applyMeasuredVisualFrame(): void;
	applyDefaultVisualGeometry(): void;
	refreshVisualBounds(mode: PetMode): void;
	getMeasuredVisualGeometry(): {
		left: number;
		top: number;
		right: number;
		bottom: number;
	} | null;
}

export function resolveInstalledAssetGeometryMetadata(
	imageUrl: string,
	installedAssetRegistry: InstalledAssetRegistry | undefined,
): PetAssetGeometryMetadata | undefined {
	if (!installedAssetRegistry) {
		return undefined;
	}

	return Object.values(installedAssetRegistry).find((entry) =>
		entry.src === imageUrl || entry.hitTestSrc === imageUrl
	)?.geometryMetadata;
}

function resolveInstalledAssetIdForImageUrl(
	imageUrl: string,
	installedAssetRegistry: InstalledAssetRegistry | undefined,
): string | null {
	if (!installedAssetRegistry) {
		return null;
	}

	const entry = Object.values(installedAssetRegistry).find((candidate) =>
		candidate.src === imageUrl || candidate.hitTestSrc === imageUrl
	);

	return entry?.type === "user" ? entry.assetId : null;
}

export function createPetAppVisualGeometryController({
	root,
	elements,
	imageManager,
	installedAssetRegistry,
	persistComputedAssetGeometry,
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
	const assetGeometryResolver = createPetAssetGeometryResolver({
		loadVisualGeometry: loadPetVisualGeometry,
		onComputedGeometry(event) {
			const assetId = resolveInstalledAssetIdForImageUrl(
				event.imageUrl,
				installedAssetRegistry,
			);

			if (!assetId) {
				return;
			}

			void persistComputedAssetGeometry?.({
				assetId,
				alphaThreshold: event.alphaThreshold,
				geometry: event.geometry,
			});
		},
	});

	function getMeasuredVisualGeometry(): {
		left: number;
		top: number;
		right: number;
		bottom: number;
	} | null {
		const values = [
			"--pet-visual-left-px",
			"--pet-visual-top-px",
			"--pet-visual-right-px",
			"--pet-visual-bottom-px",
		].map((property) => Number.parseFloat(root.style.getPropertyValue(property)));
		if (values.some((value) => !Number.isFinite(value))) {
			return null;
		}
		const [left, top, right, bottom] = values;
		return { left, top, right, bottom };
	}

	return {
		applyMeasuredVisualFrame() {
			visualFrameController.applyMeasuredVisualFrame();
		},
		applyDefaultVisualGeometry() {
			visualFrameController.applyVisualGeometry(DEFAULT_PET_VISUAL_GEOMETRY, {
				width: PET_STAGE_BASE_WIDTH_PX,
				height: PET_STAGE_BASE_HEIGHT_PX,
			});
		},
		getMeasuredVisualGeometry,
		refreshVisualBounds(mode) {
			visualFrameController.refreshVisualBounds({
				mode,
				resolveSnapshot: (nextMode) => {
					const snapshot = imageManager.resolveSnapshot(nextMode);
					return {
						...snapshot,
						geometryMetadata: resolveInstalledAssetGeometryMetadata(
							snapshot.hitTestSrc,
							installedAssetRegistry,
						),
					};
				},
				alphaThreshold: PET_VISUAL_FRAME_ALPHA_THRESHOLD,
				resolveGeometry: assetGeometryResolver.resolve,
				stageBaseSize: {
					width: PET_STAGE_BASE_WIDTH_PX,
					height: PET_STAGE_BASE_HEIGHT_PX,
				},
			});
		},
	};
}
