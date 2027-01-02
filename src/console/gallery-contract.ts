export type PetGalleryUsageFilter =
	| "all"
	| "action-group-used"
	| "action-group-unused";

export type PetGallerySourceFilter = "user" | "system" | "all";
export type PetGalleryMediaFilter = "all" | "image" | "clip";

export interface GalleryDeleteRequest {
	suiteId: string;
	itemIds: readonly string[];
}

export const GALLERY_ITEMS_PER_PAGE = 24;

export const PET_GALLERY_USAGE_FILTER_OPTIONS: readonly {
	value: PetGalleryUsageFilter;
	label: string;
}[] = [
	{ value: "all", label: "全部引用状态" },
	{ value: "action-group-used", label: "正在使用" },
	{ value: "action-group-unused", label: "未被引用" },
];

export const PET_GALLERY_SOURCE_FILTER_OPTIONS: readonly {
	value: PetGallerySourceFilter;
	label: string;
}[] = [
	{ value: "user", label: "用户资产" },
	{ value: "system", label: "系统素材" },
	{ value: "all", label: "全部来源" },
];
