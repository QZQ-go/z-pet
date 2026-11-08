import { describe, expect, it } from "vitest";

import {
	createPetAiPersonaSystemPrompt,
	sanitizePetAiPersona,
	type PetAiPersona,
} from "../ai/pet-ai-persona";
import {
	createPetAiPersonaFromTraitsDraft,
	createPetTraitsDraftFromPersona,
	parseExampleLines,
	validatePetTraitsDraft,
} from "./persona";

function createPersona(overrides: Partial<PetAiPersona> = {}): PetAiPersona {
	return {
		schemaVersion: 1,
		identity: {
			name: "夜巡狐",
			shortDescription: "总是在夜里守着桌面的机灵小狐狸。",
		},
		soul: {
			personality: "机灵\n轻微毒舌",
			relationshipToUser: "把用户当作一起巡逻的搭档。",
		},
		speechStyle: {
			tone: "轻快、警觉、偶尔吐槽",
			exampleLines: ["我刚刚绕桌面巡了一圈，一切安全。"],
		},
		memorySummary: "用户喜欢被叫队长。",
		...overrides,
	};
}

describe("parseExampleLines", () => {
	it("splits only on line breaks so in-sentence separators survive", () => {
		expect(parseExampleLines("先看一眼窗外；再看一眼你。\n要不要一起发会儿呆？")).toEqual([
			"先看一眼窗外；再看一眼你。",
			"要不要一起发会儿呆？",
		]);
	});

	it("trims entries and drops blank lines", () => {
		expect(parseExampleLines("  第一句。 \n\n\n 第二句。  \n")).toEqual([
			"第一句。",
			"第二句。",
		]);
	});

	it("tolerates CRLF input", () => {
		expect(parseExampleLines("第一句。\r\n第二句。")).toEqual(["第一句。", "第二句。"]);
	});

	it("returns an empty list for whitespace-only input", () => {
		expect(parseExampleLines("   \n \n")).toEqual([]);
	});
});

describe("traits draft projection", () => {
	it("projects example lines into a one-per-line draft and back", () => {
		const persona = createPersona();
		const draft = createPetTraitsDraftFromPersona(persona);

		expect(draft.exampleLines).toBe("我刚刚绕桌面巡了一圈，一切安全。");

		const saved = createPetAiPersonaFromTraitsDraft(draft, persona);
		expect(saved.speechStyle.exampleLines).toEqual(["我刚刚绕桌面巡了一圈，一切安全。"]);
	});

	it("uses an empty draft string when the persona has no example lines", () => {
		const persona = createPersona({
			speechStyle: { tone: "轻快、警觉、偶尔吐槽" },
		});

		expect(createPetTraitsDraftFromPersona(persona).exampleLines).toBe("");
	});

	it("overwrites example lines with the edited draft", () => {
		const persona = createPersona();
		const saved = createPetAiPersonaFromTraitsDraft(
			{
				...createPetTraitsDraftFromPersona(persona),
				exampleLines: "先看一眼窗外；再看一眼你。\n\n要不要一起发会儿呆？",
			},
			persona,
		);

		expect(saved.speechStyle.exampleLines).toEqual([
			"先看一眼窗外；再看一眼你。",
			"要不要一起发会儿呆？",
		]);
	});

	it("drops the field when the draft is cleared", () => {
		const persona = createPersona();
		const saved = createPetAiPersonaFromTraitsDraft(
			{ ...createPetTraitsDraftFromPersona(persona), exampleLines: "" },
			persona,
		);

		expect(saved.speechStyle).not.toHaveProperty("exampleLines");
	});

	it("keeps fields the draft does not own", () => {
		const persona = sanitizePetAiPersona({
			...createPersona(),
			identity: { name: "夜巡狐", avatarSrc: "data:image/webp;base64,AQID" },
		});
		const saved = createPetAiPersonaFromTraitsDraft(
			createPetTraitsDraftFromPersona(persona),
			persona,
		);

		expect(saved.identity.avatarSrc).toBe("data:image/webp;base64,AQID");
		expect(saved).not.toHaveProperty("memorySummary");
	});
});

describe("example lines persona to prompt chain", () => {
	it("carries edited example lines into the system prompt as one sample line", () => {
		const persona = createPersona();
		const saved = createPetAiPersonaFromTraitsDraft(
			{
				...createPetTraitsDraftFromPersona(persona),
				exampleLines: "先看一眼窗外；再看一眼你。\n要不要一起发会儿呆？",
			},
			persona,
		);

		const prompt = createPetAiPersonaSystemPrompt(saved);

		// 一行一句编辑的内容，最终以 `a / b` 的单行样本进入 system prompt。
		expect(prompt).toContain(
			"Example lines: 先看一眼窗外；再看一眼你。 / 要不要一起发会儿呆？",
		);
	});

	it("omits the sample line entirely once the draft is cleared", () => {
		const persona = createPersona();
		const saved = createPetAiPersonaFromTraitsDraft(
			{ ...createPetTraitsDraftFromPersona(persona), exampleLines: "" },
			persona,
		);

		const prompt = createPetAiPersonaSystemPrompt(saved);

		expect(prompt).not.toContain("Example lines");
		expect(prompt).toContain("Tone: 轻快、警觉、偶尔吐槽");
	});
});

describe("validatePetTraitsDraft", () => {
	it("accepts a draft within the example line limits", () => {
		const draft = createPetTraitsDraftFromPersona(createPersona());

		expect(validatePetTraitsDraft(draft)).toEqual([]);
	});

	it("rejects more example lines than the list limit", () => {
		const draft = createPetTraitsDraftFromPersona(createPersona());
		const errors = validatePetTraitsDraft({
			...draft,
			exampleLines: "一\n二\n三\n四\n五\n六\n七",
		});

		expect(errors).toEqual([
			{ field: "exampleLines", message: "示例台词最多 6 条，当前 7 条。" },
		]);
	});

	it("rejects a single example line beyond the per-line limit", () => {
		const draft = createPetTraitsDraftFromPersona(createPersona());
		const errors = validatePetTraitsDraft({
			...draft,
			exampleLines: "长".repeat(601),
		});

		expect(errors).toEqual([
			{
				field: "exampleLines",
				message: "第 1 条示例台词最多 600 字，当前 601 字。",
			},
		]);
	});

	it("names the overlong example line so the row list can point at it", () => {
		const draft = createPetTraitsDraftFromPersona(createPersona());
		const errors = validatePetTraitsDraft({
			...draft,
			exampleLines: `第一句没问题。\n${"长".repeat(601)}`,
		});

		expect(errors).toEqual([
			{
				field: "exampleLines",
				message: "第 2 条示例台词最多 600 字，当前 601 字。",
			},
		]);
	});
});
