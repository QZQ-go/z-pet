import {
	type PetConsoleSection,
	type PetGalleryUsageFilter,
	isPetConsoleSection,
} from "./panels";

export interface ConsoleSurfaceStateSnapshot {
	activeSection: PetConsoleSection;
	openGalleryMenuId: string | null;
	galleryUsageFilter: PetGalleryUsageFilter;
	galleryPage: number;
	openSuiteMenuId: string | null;
	selectedSuiteId: string | null;
	pendingDeleteSuiteId: string | null;
	recentlyImportedSuiteId: string | null;
	isExportingSuitePackage: boolean;
	isImportingSuitePackage: boolean;
}

export interface ConsoleSurfaceStateController {
	getSnapshot(): ConsoleSurfaceStateSnapshot;
	setActiveSection(activeSection: PetConsoleSection): void;
	setOpenGalleryMenuId(menuId: string | null): void;
	setGalleryUsageFilter(filter: PetGalleryUsageFilter): void;
	setGalleryPage(page: number): void;
	setOpenSuiteMenuId(menuId: string | null): void;
	setSelectedSuiteId(suiteId: string | null): void;
	setPendingDeleteSuiteId(suiteId: string | null): void;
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
		: "traits";
	let openGalleryMenuId: string | null = null;
	let galleryUsageFilter: PetGalleryUsageFilter = "all";
	let galleryPage = 1;
	let openSuiteMenuId: string | null = null;
	let selectedSuiteId: string | null = null;
	let pendingDeleteSuiteId: string | null = null;
	let recentlyImportedSuiteId: string | null = null;
	let isExportingSuitePackage = false;
	let isImportingSuitePackage = false;

	return {
		getSnapshot() {
			return {
				activeSection,
				openGalleryMenuId,
				galleryUsageFilter,
				galleryPage,
				openSuiteMenuId,
				selectedSuiteId,
				pendingDeleteSuiteId,
				recentlyImportedSuiteId,
				isExportingSuitePackage,
				isImportingSuitePackage,
			};
		},
		setActiveSection(nextActiveSection) {
			activeSection = nextActiveSection;
		},
		setOpenGalleryMenuId(menuId) {
			openGalleryMenuId = menuId;
		},
		setGalleryUsageFilter(filter) {
			galleryUsageFilter = filter;
		},
		setGalleryPage(page) {
			galleryPage = Math.max(1, Math.trunc(page) || 1);
		},
		setOpenSuiteMenuId(menuId) {
			openSuiteMenuId = menuId;
		},
		setSelectedSuiteId(suiteId) {
			selectedSuiteId = suiteId;
		},
		setPendingDeleteSuiteId(suiteId) {
			pendingDeleteSuiteId = suiteId;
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
