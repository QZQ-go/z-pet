import { describe, expect, it } from "vitest";
import {
	clampPaginatedListPage,
	formatPaginatedListRangeLabel,
	getPaginatedListPageCount,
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
});
