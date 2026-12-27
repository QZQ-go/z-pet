/// <reference lib="es2022.intl" />
import MarkdownIt from "markdown-it";

/**
 * ZP-2026-0229: planning happens in two stages. The first turns the stored
 * reply into the paragraphs that will actually be spoken, independent of any
 * width, so the pose for a paragraph can be chosen before the first bubble is
 * measured. The second splits a paragraph into bubbles for the available width
 * and keeps the paragraph identity on every bubble.
 */
export interface SpokenParagraph {
	/** Cleaned prose that will be typed out; inline code is still verbatim here. */
	text: string;
	/** Verbatim code spans in `text`, so stage two can shorten the ones that do not fit. */
	codeSpans: Array<{ start: number; end: number }>;
	/** Structural Markdown context survives both character and bubble budgets. */
	quoted?: boolean;
	listItem?: boolean;
}

export interface SpeechParagraphPlan {
	paragraphs: SpokenParagraph[];
	/** Some details are only available in the original message. */
	truncated: boolean;
}

export interface SpeechSegment {
	text: string;
	/** Natural paragraph the bubble belongs to; a paragraph may span several bubbles. */
	paragraph: number;
}

export interface SpeechPlan {
	segments: SpeechSegment[];
	truncated: boolean;
}

// Bound both a wall of prose and pathological replies with hundreds of tiny paragraphs.
const MAX_SPOKEN_GRAPHEMES = 1_536;
export const MAX_SEGMENTS = 96;
const graphemes = new Intl.Segmenter();
const sentences = new Intl.Segmenter("zh", { granularity: "sentence" });
const words = new Intl.Segmenter("zh", { granularity: "word" });
const markdown = new MarkdownIt();
// Match the local attachment syntax of chat. This parser never renders a URL.
const validateLink = markdown.validateLink;
markdown.validateLink = (url) => /^file:\/\//i.test(url) || validateLink(url);

// Parse only. Even when code or a table is omitted, keep explanations after it.
function speechParagraphs(text: string, plan: SpeechParagraphPlan): SpokenParagraph[] {
	const paragraphs: SpokenParagraph[] = [];
	let table = false;
	let quoteDepth = 0;
	let listDepth = 0;
	for (const token of markdown.parse(text, {})) {
		if (token.type === "blockquote_open") quoteDepth++;
		if (token.type === "blockquote_close") quoteDepth--;
		if (token.type === "list_item_open") listDepth++;
		if (token.type === "list_item_close") listDepth--;
		if (token.type === "table_open") table = true;
		if (token.type === "table_close") table = false;
		if (table || token.type === "fence" || token.type === "code_block") {
			plan.truncated = true;
			continue;
		}
		if (token.type !== "inline") continue;
		let line = "";
		const codeSpans: SpokenParagraph["codeSpans"] = [];
		// Collapse whitespace per part so recorded code spans keep their offsets.
		const append = (content: string, code = false): void => {
			const piece = content.replace(/\s+/g, " ");
			if (line.endsWith(" ") && piece.startsWith(" ")) line = line.slice(0, -1);
			if (code) codeSpans.push({ start: line.length, end: line.length + piece.length });
			line += piece;
		};
		for (const part of token.children ?? []) {
			if (part.type === "link_open" || part.type === "image") plan.truncated = true;
			if (part.type === "softbreak" || part.type === "hardbreak") append(" ");
			else if (part.type === "code_inline") append(part.content, true);
			else if (part.type === "text" || part.type === "image") append(part.content);
		}
		const leading = line.length - line.trimStart().length;
		line = line.trim();
		if (!line) continue;
		paragraphs.push({
			text: line,
			codeSpans: codeSpans
				.filter((span) => span.end > leading)
				.map((span) => ({ start: Math.max(0, span.start - leading), end: Math.min(line.length, span.end - leading) })),
			...(quoteDepth ? { quoted: true } : {}),
			...(listDepth ? { listItem: true } : {}),
		});
	}
	return paragraphs;
}

/** Remove inline code from a spoken paragraph so it cannot be mistaken for prose. */
export function maskSpokenCode(paragraph: SpokenParagraph): string {
	if (!paragraph.codeSpans.length) return paragraph.text;
	let masked = paragraph.text;
	for (const span of [...paragraph.codeSpans].reverse()) {
		masked = masked.slice(0, span.start) + " ".repeat(span.end - span.start) + masked.slice(span.end);
	}
	return masked;
}

/** Stage one: what will be spoken, with the grapheme budget applied. Width never matters here. */
export function extractSpeechParagraphs(text: string, truncated = false): SpeechParagraphPlan {
	const plan: SpeechParagraphPlan = { paragraphs: [], truncated };
	let remaining = MAX_SPOKEN_GRAPHEMES;
	for (const paragraph of speechParagraphs(truncated ? completePrefix(text) : text, plan)) {
		if (!remaining) {
			plan.truncated = true;
			break;
		}
		const letters = Array.from(graphemes.segment(paragraph.text));
		if (letters.length > remaining) {
			plan.truncated = true;
			const kept = completePrefix(paragraph.text.slice(0, letters[remaining].index));
			if (!kept) break;
			plan.paragraphs.push(shortenSpeechParagraph(paragraph, kept.length));
			break;
		}
		remaining -= letters.length;
		plan.paragraphs.push(paragraph);
	}
	if (!plan.paragraphs.length) plan.truncated = true;
	return plan;
}

const REFERENCE = /(?:https?:\/\/|file:\/\/|www\.|[a-z]:[\\/]|(?:~|\.{1,2})\/|(?<![a-z0-9])\/)[^\s<>"，。！？、；：“”‘’（）【】《》]+/giu;

/** Scan only visible prose. Markdown parsing already removed link destinations
 * and found multiline code and quote continuations. Restore a list marker so
 * the shared emoji router can recognize example lists. */
export function speechEmotionText(paragraph: SpokenParagraph): string {
	if (paragraph.quoted) return "";
	const prose = maskSpokenCode(paragraph).replace(REFERENCE, " ");
	return paragraph.listItem ? "- " + prose : prose;
}

function shortenSpeechParagraph(paragraph: SpokenParagraph, end: number): SpokenParagraph {
	return {
		...paragraph,
		text: paragraph.text.slice(0, end),
		codeSpans: paragraph.codeSpans.filter(span => span.start < end)
			.map(span => ({ start: span.start, end: Math.min(span.end, end) })),
	};
}

/** Retain only paragraphs present in the measured plan. If the final one was
 * cut by the bubble budget, its unspoken tail carries no expression. */
export function fitSpeechPlanToSegments(spoken: SpeechParagraphPlan, segments: readonly SpeechSegment[]): SpeechParagraphPlan {
	const last = segments[segments.length - 1];
	if (!last) return { paragraphs: [], truncated: true };
	const paragraphs = spoken.paragraphs.slice(0, last.paragraph + 1);
	let truncated = spoken.truncated || paragraphs.length < spoken.paragraphs.length;
	if (segments.length >= MAX_SEGMENTS) {
		const original = paragraphs[last.paragraph];
		let end = 0;
		for (const segment of segments) {
			if (segment.paragraph !== last.paragraph) continue;
			const start = original.text.indexOf(segment.text, end);
			if (start < 0) break;
			end = start + segment.text.length;
		}
		if (end < original.text.length) {
			paragraphs[last.paragraph] = shortenSpeechParagraph(original, end);
			truncated = true;
		}
	}
	return { paragraphs, truncated };
}

// Prefer a sentence, then a clause, then a word. Keep numbers with the unit
// immediately following them (including a space, e.g. "2.5 MB" or "12 分钟").
function breakRanks(text: string): Uint8Array {
	const ranks = new Uint8Array(text.length + 1);
	const tokens = Array.from(words.segment(text));
	for (let i = 0; i < tokens.length; i++) {
		const { index, segment } = tokens[i];
		let end = index + segment.length;
		if (/^\d[\d.,]*$/.test(segment)) {
			const unit = i + (tokens[i + 1]?.segment === " " ? 2 : 1);
			if (tokens[unit]?.isWordLike || /^[%％℃℉]$/.test(tokens[unit]?.segment ?? "")) {
				i = unit;
				end = tokens[i].index + tokens[i].segment.length;
			}
		}
		ranks[end] = /[，、,；;：:…～]/u.test(segment) ? 2 : 1;
	}
	for (const { index, segment } of sentences.segment(text)) ranks[index + segment.length] = 3;
	for (const match of text.matchAll(/[，、,；;：:…～。！？!?.）」』”’》】]/gu)) ranks[match.index!] = 0;
	for (const pattern of [REFERENCE, /（(?:链接|路径|代码)）/gu]) {
		for (const match of text.matchAll(pattern)) ranks.fill(0, match.index! + 1, match.index! + match[0].length);
	}
	return ranks;
}

/** Refit an already cleaned line without interpreting Markdown a second time. */
export function splitSpeechParagraph(text: string, fits: (text: string) => boolean): { segments: string[]; truncated: boolean } {
	const plan = { segments: [] as string[], truncated: false };
	if (!text.trim()) return plan;
	if (fits(text)) {
		plan.segments.push(text);
		return plan;
	}
	// A raw URL or path that cannot fit even on its own is a detail to open
	// in chat. Never split it into what looks like several different addresses.
	text = text.replace(REFERENCE, (value) => {
		if (fits(value)) return value;
		plan.truncated = true;
		return /^(https?:|www\.)/i.test(value) ? "（链接）" : "（路径）";
	});
	const ranks = breakRanks(text);
	const offsets = Array.from(graphemes.segment(text), ({ index }) => index);
	offsets.push(text.length);
	let start = 0;
	let previousFit = 0;
	const last = offsets.length - 1;
	while (start < last) {
		if (plan.segments.length >= MAX_SEGMENTS) {
			plan.truncated = true;
			break;
		}
		const slice = (end: number) => text.slice(offsets[start], offsets[end]);
		// Adjacent chunks often use the same font and script. Try the previous
		// fit first so dense passages normally cost two layout reads per chunk.
		let low = start;
		let high = last + 1;
		if (previousFit) {
			const guess = Math.min(start + previousFit, last);
			if (fits(slice(guess))) {
				low = guess;
				if (low < last && !fits(slice(low + 1))) high = low + 1;
			} else high = guess;
		}
		while (low + 1 < high) {
			const mid = Math.floor((low + high) / 2);
			if (fits(slice(mid))) low = mid;
			else high = mid;
		}
		if (low === start) {
			plan.truncated = true;
			break;
		}
		previousFit = low - start;
		let end = low;
		if (low < last) {
			for (let i = low; i > start; i--) {
				if (ranks[offsets[i]] > ranks[offsets[end]]) end = i;
			}
		}
		const segment = slice(end).trim();
		if (segment) plan.segments.push(segment);
		start = end;
	}
	return plan;
}

// A host prefix can end in the middle of a grapheme, a number or a URL.
// Keep complete sentences and paragraphs only. With none the full-message
// affordance is safer than a misleading fragment.
function completePrefix(text: string): string {
	// A query string's '?' is a sentence boundary to Intl.Segmenter.
	const masked = text.replace(REFERENCE, (value) => "x".repeat(value.length));
	let end = 0;
	for (const { index, segment } of sentences.segment(masked)) {
		if (/[。.!?！？][」』”’）】"']*\s*$/u.test(segment) || /[\r\n]$/u.test(segment)) {
			end = index + segment.length;
		}
	}
	return text.slice(0, end);
}

/** Shorten verbatim code that cannot fit a bubble; the full message keeps it. */
function fitSpokenCode(paragraph: SpokenParagraph, fits: (text: string) => boolean): string {
	if (!paragraph.codeSpans.length) return paragraph.text;
	let text = paragraph.text;
	let truncated = false;
	for (const span of [...paragraph.codeSpans].reverse()) {
		const code = text.slice(span.start, span.end);
		if (fits(code)) continue;
		truncated = true;
		const replacement = /^(?:\.?\.?\/|~\/|[a-z]:[\\/])/i.test(code) ? "（路径）" : "（代码）";
		text = text.slice(0, span.start) + replacement + text.slice(span.end);
	}
	return truncated ? text : paragraph.text;
}

/** Stage two: split the spoken paragraphs into bubbles for the measured width. */
export function planSpeechSegments(spoken: SpeechParagraphPlan, fits: (text: string) => boolean): SpeechPlan {
	const plan: SpeechPlan = { segments: [], truncated: spoken.truncated };
	for (const [paragraph, spokenParagraph] of spoken.paragraphs.entries()) {
		const slots = MAX_SEGMENTS - plan.segments.length;
		if (!slots) {
			plan.truncated = true;
			break;
		}
		const text = fitSpokenCode(spokenParagraph, fits);
		if (text !== spokenParagraph.text) plan.truncated = true;
		const part = splitSpeechParagraph(text, fits);
		if (part.truncated || part.segments.length > slots) plan.truncated = true;
		plan.segments.push(...part.segments.slice(0, slots).map((segment) => ({ text: segment, paragraph })));
	}
	if (!plan.segments.length) plan.truncated = true;
	return plan;
}

/** Project only the settled quick reply. Nothing here changes the stored message. */
export function planQuickReplySpeech(text: string, { truncated = false, fits }: { truncated?: boolean; fits: (text: string) => boolean }): SpeechPlan {
	return planSpeechSegments(extractSpeechParagraphs(text, truncated), fits);
}
