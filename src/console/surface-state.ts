import {
	type PetConsoleSection,
	isPetConsoleSection,
} from "./panels";

export interface ConsoleSurfaceStateSnapshot {
	activeSection: PetConsoleSection;
	openGalleryMenuId: string | null;
	openSuiteMenuId: string | null;
	pendingDeleteSuiteId: string | null;
	recentlyImportedSuiteId: string | null;
	isExportingSuitePackage: boolean;
	isImportingSuitePackage: boolean;
}

export interface ConsoleSurfaceStateController {
	getSnapshot(): ConsoleSurfaceStateSnapshot;
	setActiveSection(activeSection: PetConsoleSection): void;
	setOpenGalleryMenuId(menuId: string | null): void;
	setOpenSuiteMenuId(menuId: string | null): void;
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
		: "overview";
	let openGalleryMenuId: string | null = null;
	let openSuiteMenuId: string | null = null;
	let pendingDeleteSuiteId: string | null = null;
	let recentlyImportedSuiteId: string | null = null;
	let isExportingSuitePackage = false;
	let isImportingSuitePackage = false;

	return {
		getSnapshot() {
			return {
				activeSection,
				openGalleryMenuId,
				openSuiteMenuId,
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
		setOpenSuiteMenuId(menuId) {
			openSuiteMenuId = menuId;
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
