const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function speechGraphemes(text: string): string[] {
  return Array.from(graphemes.segment(text), part => part.segment);
}

/** A pause belongs to the preceding glyph. Each half of …… gets its own beat. */
export function speechBeatMs(grapheme: string): number {
  return /[，、,；;：:。！？!?…]/u.test(grapheme) ? 250 : 50;
}
