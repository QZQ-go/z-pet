import { describe, expect, it } from "vitest";
import {
	clampPaginatedListPage,
	formatPaginatedListRangeLabel,
	getPaginatedListPageCount,
	getPaginatedListPageTokens,
	paginateListItems,
} from "./paginated-list";

describe("paginated-list", () => {
	it("keeps at least one page and clamps out-of-range values", () => {
		expect(getPaginatedListPageCount(0, 24)).toBe(1);
		expect(getPaginatedListPageCount(49, 24)).toBe(3);
		expect(clampPaginatedListPage({ page: 0, itemCount: 49, itemsPerPage: 24 })).toBe(1);
		expect(clampPaginatedListPage({ page: 8, itemCount: 49, itemsPerPage: 24 })).toBe(3);
	});

	it("returns page slices and stable range labels", () => {
		const state = paginateListItems({
			items: ["a", "b", "c", "d", "e"],
			page: 2,
			itemsPerPage: 2,
		});

		expect(state).toEqual({
			pageItems: ["c", "d"],
			page: 2,
			pageCount: 3,
			totalCount: 5,
			startIndex: 2,
			endIndex: 4,
		});
		expect(formatPaginatedListRangeLabel(state)).toBe("3-4 / 5 项");
		expect(
			formatPaginatedListRangeLabel({
				totalCount: 0,
				startIndex: 0,
				endIndex: 0,
			}),
		).toBe("0 项");
	});

	it("lists every page when the window fits without ellipsis", () => {
		expect(getPaginatedListPageTokens({ page: 1, pageCount: 1 })).toEqual([1]);
		expect(getPaginatedListPageTokens({ page: 3, pageCount: 7 })).toEqual([1, 2, 3, 4, 5, 6, 7]);
	});

	it("windows page tokens around the current page with stable boundaries", () => {
		expect(getPaginatedListPageTokens({ page: 1, pageCount: 12 })).toEqual([1, 2, 3, 4, 5, "ellipsis", 12]);
		expect(getPaginatedListPageTokens({ page: 4, pageCount: 12 })).toEqual([1, 2, 3, 4, 5, "ellipsis", 12]);
		expect(getPaginatedListPageTokens({ page: 6, pageCount: 12 })).toEqual([1, "ellipsis", 5, 6, 7, "ellipsis", 12]);
		expect(getPaginatedListPageTokens({ page: 9, pageCount: 12 })).toEqual([1, "ellipsis", 8, 9, 10, 11, 12]);
		expect(getPaginatedListPageTokens({ page: 12, pageCount: 12 })).toEqual([1, "ellipsis", 8, 9, 10, 11, 12]);
	});

	it("clamps out-of-range page tokens input", () => {
		expect(getPaginatedListPageTokens({ page: 0, pageCount: 3 })).toEqual([1, 2, 3]);
		expect(getPaginatedListPageTokens({ page: 99, pageCount: 3 })).toEqual([1, 2, 3]);
	});
});
