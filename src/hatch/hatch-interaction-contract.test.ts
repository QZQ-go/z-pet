import { describe, expect, it } from "vitest";
import fixture from "../../contracts/hatch-interaction-parity.v1.json";
import { validateHatchInteractionProfile } from "./hatch-interaction-contract";

describe("hatch interaction cross-language fixture v1", () => {
	for (const entry of fixture.cases) {
		it(entry.id, () => {
			const repeated = entry.repeatRelationship;
			const input = repeated ? { relationship: repeated.text.repeat(repeated.count) } : entry.input;
			const expected = entry.expectedRepeat ? input : entry.expected;
			expect(validateHatchInteractionProfile(input) ?? null).toEqual(expected);
		});
	}
});
