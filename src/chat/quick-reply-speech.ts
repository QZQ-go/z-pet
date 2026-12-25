/// <reference lib="es2022.intl" />
import MarkdownIt from "markdown-it";

interface SpeechOptions {
	truncated?: boolean;
	fits: (text: string) => boolean;
}

interface SpeechPlan {
	segments: string[];
	/** Some details are only available in the original message. */
	truncated: boolean;
}

// Bound both a wall of prose and pathological replies with hundreds of tiny paragraphs.
const MAX_SPOKEN_GRAPHEMES = 1_536;
const MAX_SEGMENTS = 96;
const graphemes = new Intl.Segmenter();
const sentences = new Intl.Segmenter("zh", { granularity: "sentence" });
const words = new Intl.Segmenter("zh", { granularity: "word" });
const markdown = new MarkdownIt();
// Match the local attachment syntax of chat. This parser never renders a URL.
const validateLink = markdown.validateLink;
markdown.validateLink = (url) => /^file:\/\//i.test(url) || validateLink(url);

// Parse only. Even when code or a table is omitted, keep explanations after it.
function speechParagraphs(text: string, fits: SpeechOptions["fits"], plan: SpeechPlan): string[] {
	const paragraphs: string[] = [];
	let table = false;
	for (const token of markdown.parse(text, {})) {
		if (token.type === "table_open") table = true;
		if (token.type === "table_close") table = false;
		if (table || token.type === "fence" || token.type === "code_block") {
			plan.truncated = true;
			continue;
		}
		if (token.type !== "inline") continue;
		let line = "";
		for (const part of token.children ?? []) {
			if (part.type === "link_open" || part.type === "image") plan.truncated = true;
			if (part.type === "softbreak" || part.type === "hardbreak") line += " ";
			else if (part.type === "code_inline" && !fits(part.content)) {
				plan.truncated = true;
				line += /^(?:\.?\.?\/|~\/|[a-z]:[\\/])/i.test(part.content) ? "（路径）" : "（代码）";
			} else if (part.type === "text" || part.type === "code_inline" || part.type === "image") line += part.content;
		}
		line = line.replace(/\s+/g, " ").trim();
		if (line) paragraphs.push(line);
	}
	return paragraphs;
}

const REFERENCE = /(?:https?:\/\/|file:\/\/|www\.|[a-z]:[\\/]|(?:~|\.{1,2})\/|(?<![a-z0-9])\/)[^\s<>"，。！？、；：“”‘’（）【】《》]+/giu;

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
export function splitSpeechParagraph(text: string, fits: SpeechOptions["fits"]): SpeechPlan {
	const plan: SpeechPlan = { segments: [], truncated: false };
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

/** Project only the settled quick reply. Nothing here changes the stored message. */
export function planQuickReplySpeech(text: string, { truncated = false, fits }: SpeechOptions): SpeechPlan {
	const plan: SpeechPlan = { segments: [], truncated };
	const paragraphs = speechParagraphs(truncated ? completePrefix(text) : text, fits, plan);
	let remaining = MAX_SPOKEN_GRAPHEMES;
	for (let paragraph of paragraphs) {
		const slots = MAX_SEGMENTS - plan.segments.length;
		if (!slots || !remaining) {
			plan.truncated = true;
			break;
		}
		const letters = Array.from(graphemes.segment(paragraph));
		if (letters.length > remaining) {
			plan.truncated = true;
			paragraph = completePrefix(paragraph.slice(0, letters[remaining].index));
			if (!paragraph) break;
		}
		const part = splitSpeechParagraph(paragraph, fits);
		if (part.truncated || part.segments.length > slots) plan.truncated = true;
		plan.segments.push(...part.segments.slice(0, slots));
		remaining = Math.max(0, remaining - letters.length);
	}
	if (!plan.segments.length) plan.truncated = true;
	return plan;
}
