import { isPetConsoleSection, type PetConsoleSection } from "./section-contract";
import type {
	GalleryDeleteRequest,
	PetGalleryMediaFilter,
	PetGallerySourceFilter,
	PetGalleryUsageFilter,
} from "./gallery-contract";
import type { SuiteSpaceProbeState } from "../assistant/assistant-space-client";

export interface ConsoleSurfaceStateSnapshot {
	activeSection: PetConsoleSection;
	openGalleryMenuId: string | null;
	galleryMediaFilter: PetGalleryMediaFilter;
	gallerySourceFilter: PetGallerySourceFilter;
	gallerySearchQuery: string;
	galleryUsageFilter: PetGalleryUsageFilter;
	galleryPage: number;
	gallerySelectionMode: boolean;
	gallerySelectionSuiteId: string | null;
	gallerySelectedItemIds: readonly string[];
	pendingGalleryDeleteRequest: GalleryDeleteRequest | null;
	isDeletingGalleryItems: boolean;
	openSuiteMenuId: string | null;
	pendingDeleteSuiteId: string | null;
	pendingDeleteSpaceProbe: SuiteSpaceProbeState | null;
	recentlyImportedSuiteId: string | null;
	isExportingSuitePackage: boolean;
	isImportingSuitePackage: boolean;
}

export interface ConsoleSurfaceStateController {
	getSnapshot(): ConsoleSurfaceStateSnapshot;
	setActiveSection(activeSection: PetConsoleSection): void;
	setOpenGalleryMenuId(menuId: string | null): void;
	setGalleryMediaFilter(filter: PetGalleryMediaFilter): void;
	setGallerySourceFilter(filter: PetGallerySourceFilter): void;
	setGallerySearchQuery(query: string): void;
	setGalleryUsageFilter(filter: PetGalleryUsageFilter): void;
	setGalleryPage(page: number): void;
	setGallerySelectionMode(enabled: boolean): void;
	setGallerySelectionSuiteId(suiteId: string | null): void;
	setGallerySelectedItemIds(itemIds: readonly string[]): void;
	toggleGallerySelectedItemId(itemId: string): void;
	clearGallerySelection(): void;
	reconcileGallerySelection(suiteId: string, memberIds: readonly string[]): void;
	setPendingGalleryDeleteRequest(request: GalleryDeleteRequest | null): void;
	setIsDeletingGalleryItems(isDeleting: boolean): void;
	setOpenSuiteMenuId(menuId: string | null): void;
	setPendingDeleteSuiteId(suiteId: string | null): void;
	setPendingDeleteSpaceProbe(probe: SuiteSpaceProbeState | null): void;
	setRecentlyImportedSuiteId(suiteId: string | null): void;
	setIsExportingSuitePackage(isExportingSuitePackage: boolean): void;
	setIsImportingSuitePackage(isImportingSuitePackage: boolean): void;
}

export function createConsoleSurfaceState({
	initialSection,
}: {
	initialSection?: string;
} = {}): ConsoleSurfaceStateController {
	let activeSection: PetConsoleSection = isPetConsoleSection(initialSection)
		? initialSection
		: "general";
	let openGalleryMenuId: string | null = null;
	let galleryMediaFilter: PetGalleryMediaFilter = "all";
	let gallerySourceFilter: PetGallerySourceFilter = "all";
	let gallerySearchQuery = "";
	let galleryUsageFilter: PetGalleryUsageFilter = "all";
	let galleryPage = 1;
	let gallerySelectionMode = false;
	let gallerySelectionSuiteId: string | null = null;
	let gallerySelectedItemIds: string[] = [];
	let pendingGalleryDeleteRequest: GalleryDeleteRequest | null = null;
	let isDeletingGalleryItems = false;
	let openSuiteMenuId: string | null = null;
	let pendingDeleteSuiteId: string | null = null;
	let pendingDeleteSpaceProbe: SuiteSpaceProbeState | null = null;
	let recentlyImportedSuiteId: string | null = null;
	let isExportingSuitePackage = false;
	let isImportingSuitePackage = false;

	return {
		getSnapshot() {
			return {
				activeSection,
				openGalleryMenuId,
				galleryMediaFilter,
				gallerySourceFilter,
				gallerySearchQuery,
				galleryUsageFilter,
				galleryPage,
				gallerySelectionMode,
				gallerySelectionSuiteId,
				gallerySelectedItemIds: [...gallerySelectedItemIds],
				pendingGalleryDeleteRequest: pendingGalleryDeleteRequest
					? { suiteId: pendingGalleryDeleteRequest.suiteId, itemIds: [...pendingGalleryDeleteRequest.itemIds] }
					: null,
				isDeletingGalleryItems,
				openSuiteMenuId,
				pendingDeleteSuiteId,
				pendingDeleteSpaceProbe: pendingDeleteSpaceProbe
					? { ...pendingDeleteSpaceProbe }
					: null,
				recentlyImportedSuiteId,
				isExportingSuitePackage,
				isImportingSuitePackage,
			};
		},
		setActiveSection(nextActiveSection) {
			activeSection = nextActiveSection;
			if (nextActiveSection !== "gallery") {
				gallerySelectionMode = false;
				gallerySelectionSuiteId = null;
				gallerySelectedItemIds = [];
				pendingGalleryDeleteRequest = null;
			}
		},
		setOpenGalleryMenuId(menuId) {
			openGalleryMenuId = menuId;
		},
		setGalleryMediaFilter(filter) {
			galleryMediaFilter = filter;
			galleryPage = 1;
			openGalleryMenuId = null;
		},
		setGallerySourceFilter(filter) {
			gallerySourceFilter = filter;
		},
		setGallerySearchQuery(query) {
			gallerySearchQuery = query;
		},
		setGalleryUsageFilter(filter) {
			galleryUsageFilter = filter;
		},
		setGalleryPage(page) {
			galleryPage = Math.max(1, Math.trunc(page) || 1);
		},
		setGallerySelectionMode(enabled) {
			gallerySelectionMode = enabled;
			if (!enabled) {
				gallerySelectedItemIds = [];
				pendingGalleryDeleteRequest = null;
				gallerySelectionSuiteId = null;
			}
		},
		setGallerySelectionSuiteId(suiteId) {
			if (gallerySelectionSuiteId !== null && gallerySelectionSuiteId !== suiteId) {
				gallerySelectionMode = false;
				gallerySelectedItemIds = [];
				pendingGalleryDeleteRequest = null;
			}
			gallerySelectionSuiteId = suiteId;
		},
		setGallerySelectedItemIds(itemIds) {
			gallerySelectedItemIds = [...new Set(itemIds.filter((itemId) => itemId.trim().length > 0))];
		},
		toggleGallerySelectedItemId(itemId) {
			if (!itemId.trim()) {
				return;
			}
			gallerySelectedItemIds = gallerySelectedItemIds.includes(itemId)
				? gallerySelectedItemIds.filter((selectedId) => selectedId !== itemId)
				: [...gallerySelectedItemIds, itemId];
		},
		clearGallerySelection() {
			gallerySelectedItemIds = [];
		},
		reconcileGallerySelection(suiteId, memberIds) {
			if (gallerySelectionMode && gallerySelectionSuiteId === null) {
				gallerySelectionSuiteId = suiteId;
			}
			if (gallerySelectionSuiteId !== null && gallerySelectionSuiteId !== suiteId) {
				gallerySelectionMode = false;
				gallerySelectionSuiteId = suiteId;
				gallerySelectedItemIds = [];
				pendingGalleryDeleteRequest = null;
				return;
			}
			const members = new Set(memberIds);
			gallerySelectedItemIds = gallerySelectedItemIds.filter((itemId) => members.has(itemId));
		},
		setPendingGalleryDeleteRequest(request) {
			pendingGalleryDeleteRequest = request
				? { suiteId: request.suiteId, itemIds: [...new Set(request.itemIds)] }
				: null;
		},
		setIsDeletingGalleryItems(isDeleting) {
			isDeletingGalleryItems = isDeleting;
		},
		setOpenSuiteMenuId(menuId) {
			openSuiteMenuId = menuId;
		},
		setPendingDeleteSuiteId(suiteId) {
			pendingDeleteSuiteId = suiteId;
			// 目标变了（或关闭确认框）就丢弃旧探测结果，避免为另一只宠展示空间承诺。
			pendingDeleteSpaceProbe = null;
		},
		setPendingDeleteSpaceProbe(probe) {
			if (probe && pendingDeleteSuiteId !== probe.suiteId) return;
			pendingDeleteSpaceProbe = probe ? { ...probe } : null;
		},
		setRecentlyImportedSuiteId(suiteId) {
			recentlyImportedSuiteId = suiteId;
		},
		setIsExportingSuitePackage(nextValue) {
			isExportingSuitePackage = nextValue;
		},
		setIsImportingSuitePackage(nextValue) {
			isImportingSuitePackage = nextValue;
		},
	};
}
