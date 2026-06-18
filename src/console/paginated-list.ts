export interface PaginatedListState<T> {
	pageItems: T[];
	page: number;
	pageCount: number;
	totalCount: number;
	startIndex: number;
	endIndex: number;
}

export function getPaginatedListPageCount(
	itemCount: number,
	itemsPerPage: number,
): number {
	return Math.max(1, Math.ceil(itemCount / Math.max(1, itemsPerPage)));
}

export function clampPaginatedListPage({
	page,
	itemCount,
	itemsPerPage,
}: {
	page: number;
	itemCount: number;
	itemsPerPage: number;
}): number {
	const pageCount = getPaginatedListPageCount(itemCount, itemsPerPage);

	return Math.min(Math.max(Math.trunc(page) || 1, 1), pageCount);
}

export function paginateListItems<T>({
	items,
	page,
	itemsPerPage,
}: {
	items: readonly T[];
	page: number;
	itemsPerPage: number;
}): PaginatedListState<T> {
	const normalizedItemsPerPage = Math.max(1, Math.trunc(itemsPerPage) || 1);
	const clampedPage = clampPaginatedListPage({
		page,
		itemCount: items.length,
		itemsPerPage: normalizedItemsPerPage,
	});
	const startIndex = (clampedPage - 1) * normalizedItemsPerPage;
	const endIndex = Math.min(startIndex + normalizedItemsPerPage, items.length);

	return {
		pageItems: items.slice(startIndex, endIndex),
		page: clampedPage,
		pageCount: getPaginatedListPageCount(items.length, normalizedItemsPerPage),
		totalCount: items.length,
		startIndex,
		endIndex,
	};
}

export function formatPaginatedListRangeLabel({
	totalCount,
	startIndex,
	endIndex,
}: Pick<PaginatedListState<unknown>, "totalCount" | "startIndex" | "endIndex">): string {
	if (totalCount === 0) {
		return "0 项";
	}

	return `${startIndex + 1}-${endIndex} / ${totalCount} 项`;
}
