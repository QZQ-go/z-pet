import { describe, expect, it, vi } from "vitest";
import { planQuickReplySpeech, splitSpeechParagraph } from "./quick-reply-speech";

const graphemes = new Intl.Segmenter();
const fits = (size: number) => (text: string) => Array.from(graphemes.segment(text)).length <= size;

describe("quick reply speech", () => {
	it("preserves the three approved beats, one short answer and four paragraphs", () => {
		const lines = ["嘘，你看窗台。", "昨天来这儿偷吃面包屑的那只小麻雀，又来啦。", "这回，它还带了个朋友！"];
		for (const segments of [lines, ["好呀。"], [...lines, "要一起看看吗？"]]) {
			const measure = vi.fn(fits(36));
			expect(planQuickReplySpeech("  " + segments.join("\r\n \r\n\r\n") + "\n\n", { fits: measure }))
				.toEqual({ segments, truncated: false });
			expect(measure).toHaveBeenCalledTimes(segments.length);
		}
	});

	it("keeps a small task's limitation in the first paragraph", () => {
		const segments = ["十张照片里整理好八张，另两张打不开。", "那两张我留在原处了。"];
		expect(planQuickReplySpeech(segments.join("\n\n"), { fits: fits(32) })).toEqual({ segments, truncated: false });
	});

	it("prefers complete sentences (including quotes), then clauses over filling the last column", () => {
		const parts = ["我说：「这就好！」", "全部检查过了，", "剩下两份得重新上传。"];
		expect(planQuickReplySpeech(parts.join(""), { fits: fits(12) })).toEqual({ segments: parts, truncated: false });
		expect(splitSpeechParagraph("今天你辛苦啦！", fits(6)).segments.pop()).not.toBe("！");
	});

	it("never cuts a grapheme or drops any of the ordinary prose beyond the old preview limits", () => {
		const cluster = "👨‍👩‍👧‍👦👩🏽‍💻🇨🇳e\u0301";
		const reply = "甲".repeat(1025) + cluster.repeat(6);
		const measure = vi.fn(fits(24));
		const { segments, truncated } = planQuickReplySpeech(reply, { fits: measure });
		expect(truncated).toBe(false);
		expect(segments.length).toBeGreaterThan(4);
		expect(segments.every(fits(24))).toBe(true);
		expect(segments.flatMap((value) => Array.from(graphemes.segment(value), (item) => item.segment)))
			.toEqual(Array.from(graphemes.segment(reply), (item) => item.segment));
		expect(measure.mock.calls.length).toBeLessThan(3 * segments.length);
	});

	it("keeps quantities and addresses together even with internal punctuation and spaces", () => {
		for (const unit of ["1,024.5 MB", "12分钟", "3.8kg", "43.5%", "https://a.b/p?x=1", "/tmp/文档/图.jpg"]) {
			const reply = "转存进度这就是" + unit + "，接下来再看。";
			const { segments, truncated } = planQuickReplySpeech(reply, { fits: fits(unit.length + 2) });
			expect(truncated).toBe(false);
			expect(segments.join("")).toBe(reply);
			expect(segments.some((line) => line.includes(unit)), unit).toBe(true);
		}
	});

	it("preserves explanatory prose around structured deliverables, retaining a route to the originals", () => {
		const reply = [
			"**整理好了**。我把 `8` 张放在[相册](file:///tmp/out)里。",
			"~~~sh\ncp /tmp/a ./b\n~~~",
			"| 文件 | 结果 |\n| --- | --- |\n| a | 失败 |",
			"> 两张没能打开，仍在原处。",
			"- [清单](https://example.com/report)也备好了。",
		].join("\n\n");
		expect(planQuickReplySpeech(reply, { fits: fits(32) })).toEqual({
			segments: ["整理好了。我把 8 张放在相册里。", "两张没能打开，仍在原处。", "清单也备好了。"],
			truncated: true,
		});
	});

	it("keeps long links and paths in chat without cutting the surrounding report", () => {
		const reply = "清单在 /tmp/" + "文档/".repeat(15) + "清单.md，见 https://example.com/" + "abcd".repeat(30) + "。另有两项失败。";
		const result = planQuickReplySpeech(reply, { fits: fits(16) });
		expect(result.truncated).toBe(true);
		expect(result.segments.join("")).toBe("清单在 （路径），见 （链接）。另有两项失败。");
	});

	it("recognizes inline paths with spaces and avoids speaking chunks of code as prose", () => {
		const reply = "日志在 `/Users/demo/Library/Application Support/chat/report.txt`，" +
			"命令为 `npm run ops:chat-diagnostics -- --latest`。两张打不开。";
		const result = planQuickReplySpeech(reply, { fits: fits(25) });
		expect(result.truncated).toBe(true);
		expect(result.segments.join("")).toBe("日志在 （路径），命令为 （代码）。两张打不开。");
	});

	it("never presents the host cut as a sentence ending or displays a partial emoji", () => {
		for (const rest of ["还有两项未", "👩🏽‍", "🇨", "见 https://example.com/share?id=222"]) {
			expect(planQuickReplySpeech("第一批好了。" + rest, { fits: fits(24), truncated: true }))
				.toEqual({ segments: ["第一批好了。"], truncated: true });
		}
	});

	it("bounds long reports and very many short sections, with an explicit full-reply affordance", () => {
		const text = "第一批有两张打不开。" + "第二批检查完成。".repeat(250);
		const result = planQuickReplySpeech(text, { fits: fits(36) });
		expect(result.truncated).toBe(true);
		expect(result.segments.join("")).toMatch(/^第一批有两张打不开。(第二批检查完成。)+$/);
		expect(result.segments.join("").length).toBeLessThanOrEqual(1536);
		const repeated = planQuickReplySpeech("好。\n\n".repeat(100), { fits: fits(36) });
		expect(repeated.truncated).toBe(true);
		expect(repeated.segments).toHaveLength(96);
	});

	it("returns no blank beats when the original is missing, only code, or impossible to fit", () => {
		for (const reply of ["", "  \n\n", "```js\nconsole.log('ok')\n```"]) {
			expect(planQuickReplySpeech(reply, { fits: fits(20) })).toEqual({ segments: [], truncated: true });
		}
		expect(planQuickReplySpeech("好呀", { fits: () => false })).toEqual({ segments: [], truncated: true });
	});

	it("refits a cleaned line without treating literal Markdown as a second layer of markup", () => {
		const plain = "**这几个字**不用再加粗。";
		expect(splitSpeechParagraph(plain, fits(8)).segments.join("")).toBe(plain);
	});
});
