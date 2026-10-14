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

export type PaginatedListPageToken = number | "ellipsis";

/* 页码窗口：页数少时全列；页数多时锁定首尾两页，当前页左右各留一页，
   缺口用省略号承接，保证控件宽度不随页数膨胀。 */
export function getPaginatedListPageTokens({
	page,
	pageCount,
}: {
	page: number;
	pageCount: number;
}): PaginatedListPageToken[] {
	const total = Math.max(1, Math.trunc(pageCount) || 1);
	const current = Math.min(Math.max(Math.trunc(page) || 1, 1), total);
	if (total <= 7) {
		return Array.from({ length: total }, (_, index) => index + 1);
	}
	if (current <= 4) {
		return [1, 2, 3, 4, 5, "ellipsis", total];
	}
	if (current >= total - 3) {
		return [1, "ellipsis", total - 4, total - 3, total - 2, total - 1, total];
	}
	return [1, "ellipsis", current - 1, current, current + 1, "ellipsis", total];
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
