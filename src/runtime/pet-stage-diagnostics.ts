import type {
	PetStageViewportInput,
	PetStageViewportLayout,
	PetStageViewportRect,
} from "./pet-stage-viewport";

export type PetStageDiagnosticsSurface =
	| "chat-rail-stage"
	| "action-preview"
	| "gallery-preview"
	| "main-pet";

export type PetStageFitTraceReason =
	| "mount"
	| "resize-observer"
	| "sidebar-drag"
	| "window-resize"
	| "visibility-change"
	| "geometry-update"
	| "profile-update"
	| "manual-debug";

export type PetStageCssVariableName =
	| "--pet-scale"
	| "--pet-subject-frame-width"
	| "--pet-subject-frame-height"
	| "--pet-chat-companion-fit-width"
	| "--pet-chat-companion-fit-height"
	| "--pet-chat-companion-fit-scale"
	| "--pet-chat-companion-floor-x"
	| "--pet-chat-companion-floor-y"
	| "--pet-chat-companion-floor-height"
	| "--pet-chat-companion-visual-bottom";

export type PetStageCssVariableSnapshot = Partial<Record<PetStageCssVariableName, string>>;

export interface PetStageFitTraceEntry {
	timestamp: number;
	surface: PetStageDiagnosticsSurface;
	reason: PetStageFitTraceReason;
	viewportRect: PetStageViewportRect;
	runtimeRect?: PetStageViewportRect;
	subjectFrameRect?: PetStageViewportRect;
	imageRect?: PetStageViewportRect;
	visualRect?: PetStageViewportRect;
	clipContainerRect: PetStageViewportRect;
	postTransformVisualRect?: PetStageViewportRect;
	visualGeometryStatus?: PetStageViewportInput["visualGeometryStatus"];
	previousScale?: number;
	nextScale: number;
	isBelowMinScale?: boolean;
	stageMode?: string;
	fits: boolean;
	constrainedBy: PetStageViewportLayout["isConstrainedBy"];
	unfitReason?: PetStageViewportLayout["unfitReason"];
	overflow: {
		subjectFrame: boolean;
		image: boolean;
		visual: boolean;
	};
	finalClipOverflow: {
		subjectFrame: boolean;
		image: boolean;
		visual: boolean;
	};
	chatCore?: {
		composerInViewport?: boolean;
		messagesScrollable?: boolean;
	};
}

export interface PetStageLayoutHealthSnapshot {
	shellRect?: PetStageViewportRect;
	containerRect: PetStageViewportRect;
	runtimeRect: PetStageViewportRect;
	subjectFrameRect: PetStageViewportRect;
	imageRect?: PetStageViewportRect;
	visualRect?: PetStageViewportRect;
	scale: number;
	cssVariables: PetStageCssVariableSnapshot;
	overflow: {
		documentX: boolean;
		runtimeX: boolean;
		runtimeY: boolean;
		visualX: boolean;
		visualY: boolean;
	};
}

export interface CreatePetStageFitTraceEntryInput {
	timestamp?: number;
	surface: PetStageDiagnosticsSurface;
	reason: PetStageFitTraceReason;
	viewportRect: PetStageViewportRect;
	layout: PetStageViewportLayout;
	previousScale?: number;
	runtimeRect?: PetStageViewportRect;
	subjectFrameRect?: PetStageViewportRect;
	imageRect?: PetStageViewportRect;
	postTransformVisualRect?: PetStageViewportRect;
	stageMode?: string;
	composerRect?: PetStageViewportRect;
	messagesRect?: PetStageViewportRect;
	messagesScrollHeight?: number;
	messagesClientHeight?: number;
	viewportHeight?: number;
}

export interface PetStageDiagnosticsStore {
	append(entry: PetStageFitTraceEntry): PetStageFitTraceEntry;
	listRecent(limit?: number): PetStageFitTraceEntry[];
	clear(): void;
}

export interface CreatePetStageDiagnosticsStoreOptions {
	capacity?: number;
}

export const PET_STAGE_DIAGNOSTIC_CSS_VARIABLES: readonly PetStageCssVariableName[] = [
	"--pet-scale",
	"--pet-subject-frame-width",
	"--pet-subject-frame-height",
	"--pet-chat-companion-fit-width",
	"--pet-chat-companion-fit-height",
	"--pet-chat-companion-fit-scale",
	"--pet-chat-companion-floor-x",
	"--pet-chat-companion-floor-y",
	"--pet-chat-companion-floor-height",
	"--pet-chat-companion-visual-bottom",
];

const DEFAULT_STAGE_DIAGNOSTICS_CAPACITY = 100;
const CSS_VARIABLE_NAME_SET = new Set<string>(PET_STAGE_DIAGNOSTIC_CSS_VARIABLES);

function normalizeCapacity(value: number | undefined): number {
	if (!Number.isFinite(value) || value === undefined) {
		return DEFAULT_STAGE_DIAGNOSTICS_CAPACITY;
	}

	return Math.max(1, Math.floor(value));
}

function isFiniteRect(rect: PetStageViewportRect | undefined): rect is PetStageViewportRect {
	return (
		!!rect
		&& Number.isFinite(rect.x)
		&& Number.isFinite(rect.y)
		&& Number.isFinite(rect.width)
		&& Number.isFinite(rect.height)
	);
}

function sanitizeRect(rect: PetStageViewportRect): PetStageViewportRect {
	return {
		x: rect.x,
		y: rect.y,
		width: Math.max(0, rect.width),
		height: Math.max(0, rect.height),
	};
}

function rectOverflows(container: PetStageViewportRect, rect: PetStageViewportRect | undefined): boolean {
	if (!isFiniteRect(rect)) {
		return false;
	}

	return (
		rect.x < container.x
		|| rect.y < container.y
		|| rect.x + rect.width > container.x + container.width
		|| rect.y + rect.height > container.y + container.height
	);
}

function rectOverflowsX(container: PetStageViewportRect, rect: PetStageViewportRect): boolean {
	return rect.x < container.x || rect.x + rect.width > container.x + container.width;
}

function rectOverflowsY(container: PetStageViewportRect, rect: PetStageViewportRect): boolean {
	return rect.y < container.y || rect.y + rect.height > container.y + container.height;
}

function translateRect(rect: PetStageViewportRect, offset: Pick<PetStageViewportRect, "x" | "y">): PetStageViewportRect {
	return {
		x: rect.x + offset.x,
		y: rect.y + offset.y,
		width: rect.width,
		height: rect.height,
	};
}

export function collectPetStageCssVariables(
	values: Record<string, string | null | undefined>,
): PetStageCssVariableSnapshot {
	const snapshot: PetStageCssVariableSnapshot = {};

	for (const [name, value] of Object.entries(values)) {
		if (!CSS_VARIABLE_NAME_SET.has(name) || value === null || value === undefined) {
			continue;
		}

		const trimmedValue = value.trim();
		if (trimmedValue.length === 0) {
			continue;
		}

		snapshot[name as PetStageCssVariableName] = trimmedValue.slice(0, 80);
	}

	return snapshot;
}

export function createPetStageLayoutHealthSnapshot({
	shellRect,
	containerRect,
	runtimeRect,
	subjectFrameRect,
	imageRect,
	visualRect,
	scale,
	cssVariables,
	documentWidth,
	documentClientWidth,
}: {
	shellRect?: PetStageViewportRect;
	containerRect: PetStageViewportRect;
	runtimeRect: PetStageViewportRect;
	subjectFrameRect: PetStageViewportRect;
	imageRect?: PetStageViewportRect;
	visualRect?: PetStageViewportRect;
	scale: number;
	cssVariables: Record<string, string | null | undefined>;
	documentWidth?: number;
	documentClientWidth?: number;
}): PetStageLayoutHealthSnapshot {
	const sanitizedContainerRect = sanitizeRect(containerRect);
	const sanitizedRuntimeRect = sanitizeRect(runtimeRect);
	const sanitizedVisualRect = isFiniteRect(visualRect) ? sanitizeRect(visualRect) : undefined;

	return {
		shellRect: isFiniteRect(shellRect) ? sanitizeRect(shellRect) : undefined,
		containerRect: sanitizedContainerRect,
		runtimeRect: sanitizedRuntimeRect,
		subjectFrameRect: sanitizeRect(subjectFrameRect),
		imageRect: isFiniteRect(imageRect) ? sanitizeRect(imageRect) : undefined,
		visualRect: sanitizedVisualRect,
		scale,
		cssVariables: collectPetStageCssVariables(cssVariables),
		overflow: {
			documentX: Number.isFinite(documentWidth)
				&& Number.isFinite(documentClientWidth)
				&& documentWidth !== undefined
				&& documentClientWidth !== undefined
				&& documentWidth > documentClientWidth,
			runtimeX: rectOverflowsX(sanitizedContainerRect, sanitizedRuntimeRect),
			runtimeY: rectOverflowsY(sanitizedContainerRect, sanitizedRuntimeRect),
			visualX: sanitizedVisualRect
				? rectOverflowsX(sanitizedRuntimeRect, sanitizedVisualRect)
				: false,
			visualY: sanitizedVisualRect
				? rectOverflowsY(sanitizedRuntimeRect, sanitizedVisualRect)
				: false,
		},
	};
}

export function createPetStageFitTraceEntry({
	timestamp = Date.now(),
	surface,
	reason,
	viewportRect,
	layout,
	previousScale,
	runtimeRect,
	subjectFrameRect,
	imageRect,
	postTransformVisualRect,
	stageMode,
	composerRect,
	messagesRect,
	messagesScrollHeight,
	messagesClientHeight,
	viewportHeight,
}: CreatePetStageFitTraceEntryInput): PetStageFitTraceEntry {
	const sanitizedViewportRect = sanitizeRect(viewportRect);
	const sanitizedRuntimeRect = isFiniteRect(runtimeRect) ? sanitizeRect(runtimeRect) : undefined;
	const sanitizedSubjectFrameRect = isFiniteRect(subjectFrameRect) ? sanitizeRect(subjectFrameRect) : undefined;
	const sanitizedImageRect = isFiniteRect(imageRect) ? sanitizeRect(imageRect) : undefined;
	const sanitizedPostTransformVisualRect = isFiniteRect(postTransformVisualRect)
		? sanitizeRect(postTransformVisualRect)
		: sanitizedImageRect;
	const sanitizedComposerRect = isFiniteRect(composerRect) ? sanitizeRect(composerRect) : undefined;
	const visualRect = translateRect(sanitizeRect(layout.visualRect), sanitizedViewportRect);
	const overflowContainer = sanitizedRuntimeRect ?? sanitizedViewportRect;
	const effectiveViewportHeight = Number.isFinite(viewportHeight) && viewportHeight !== undefined
		? viewportHeight
		: undefined;
	const composerInViewport = sanitizedComposerRect && effectiveViewportHeight !== undefined
		? sanitizedComposerRect.y >= 0
			&& sanitizedComposerRect.y + sanitizedComposerRect.height <= effectiveViewportHeight
		: undefined;
	const messagesScrollable = Number.isFinite(messagesScrollHeight)
		&& Number.isFinite(messagesClientHeight)
		&& messagesScrollHeight !== undefined
		&& messagesClientHeight !== undefined
		? messagesScrollHeight >= messagesClientHeight
		: isFiniteRect(messagesRect);
	const finalClipOverflow = {
		subjectFrame: rectOverflows(overflowContainer, sanitizedSubjectFrameRect),
		image: rectOverflows(overflowContainer, sanitizedImageRect),
		visual: rectOverflows(overflowContainer, sanitizedPostTransformVisualRect ?? visualRect),
	};

	return {
		timestamp,
		surface,
		reason,
		viewportRect: sanitizedViewportRect,
		runtimeRect: sanitizedRuntimeRect,
		subjectFrameRect: sanitizedSubjectFrameRect,
		imageRect: sanitizedImageRect,
		visualRect,
		clipContainerRect: overflowContainer,
		postTransformVisualRect: sanitizedPostTransformVisualRect,
		visualGeometryStatus: layout.visualGeometryStatus,
		previousScale,
		nextScale: layout.scale,
		isBelowMinScale: layout.isBelowMinScale === true,
		stageMode,
		fits: layout.fits,
		constrainedBy: layout.isConstrainedBy,
		unfitReason: layout.unfitReason,
		overflow: {
			subjectFrame: rectOverflows(overflowContainer, sanitizedSubjectFrameRect),
			image: rectOverflows(overflowContainer, sanitizedImageRect),
			visual: rectOverflows(overflowContainer, visualRect),
		},
		finalClipOverflow,
		chatCore: composerInViewport !== undefined || messagesScrollable !== undefined
			? {
				composerInViewport,
				messagesScrollable,
			}
			: undefined,
	};
}

export function createPetStageDiagnosticsStore(
	options: CreatePetStageDiagnosticsStoreOptions = {},
): PetStageDiagnosticsStore {
	const capacity = normalizeCapacity(options.capacity);
	const entries: PetStageFitTraceEntry[] = [];

	return {
		append(entry) {
			entries.push(entry);
			if (entries.length > capacity) {
				entries.splice(0, entries.length - capacity);
			}
			return entry;
		},
		listRecent(limit) {
			const normalizedLimit = limit === undefined ? capacity : normalizeCapacity(limit);
			return entries.slice(-normalizedLimit);
		},
		clear() {
			entries.splice(0, entries.length);
		},
	};
}

export function createPetStageDiagnosticsCopy({
	store,
	surface,
	limit = 100,
}: {
	store: PetStageDiagnosticsStore;
	surface?: PetStageDiagnosticsSurface;
	limit?: number;
}): string {
	const entries = store.listRecent(limit)
		.filter((entry) => !surface || entry.surface === surface);

	return JSON.stringify({
		kind: "pet-stage-diagnostics",
		version: 1,
		createdAt: new Date().toISOString(),
		surface: surface ?? "all",
		entries,
	}, null, 2);
}

export function isPetStageDebugEnabled({
	search = globalThis.location?.search ?? "",
	storage,
}: {
	search?: string;
	storage?: Pick<Storage, "getItem"> | null;
} = {}): boolean {
	const searchParams = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
	if (searchParams.get("debugStage") === "1") {
		return true;
	}

	try {
		return storage?.getItem("z-pet.debugStage") === "1";
	} catch {
		return false;
	}
}
