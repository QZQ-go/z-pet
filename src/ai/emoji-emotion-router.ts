import type { AiPetEmotion, AiPetEmotionIntensity, PetActionIntent } from './ai-chat-events';
import type { PetActionCapabilityToken } from '../suite/pet-action-capability-registry';

export type EmojiEmotion = Exclude<AiPetEmotion, 'neutral'> | 'angry' | 'surprised' | 'smug';

export interface EmojiEmotionRegistryEntry {
  emoji: string;
  emotion: EmojiEmotion;
  intensity: AiPetEmotionIntensity;
  actionToken: PetActionCapabilityToken;
  fallbackEmotion: AiPetEmotion;
  priority: number;
}

export interface EmojiEmotionSignal {
  emoji: string;
  emotion: EmojiEmotion;
  intensity: AiPetEmotionIntensity;
  actionToken: PetActionCapabilityToken;
  fallbackEmotion: AiPetEmotion;
  index: number;
  confidence: number;
}

export interface ExtractEmojiEmotionSignalOptions {
  registry?: readonly EmojiEmotionRegistryEntry[];
}

export interface CreateEmojiEmotionPetActionIntentOptions {
  conversationId: string;
  suiteId: string;
}

export const EMOJI_EMOTION_REGISTRY = [
  { emoji: '😊', emotion: 'happy', intensity: 'medium', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 30 },
  { emoji: '😄', emotion: 'happy', intensity: 'high', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 40 },
  { emoji: '😆', emotion: 'happy', intensity: 'high', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 40 },
  { emoji: '🥰', emotion: 'happy', intensity: 'high', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 40 },
  { emoji: '😂', emotion: 'happy', intensity: 'high', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 40 },
  { emoji: '😌', emotion: 'happy', intensity: 'low', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 30 },
  { emoji: '😋', emotion: 'happy', intensity: 'medium', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 30 },
  { emoji: '✨', emotion: 'happy', intensity: 'medium', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 30 },
  { emoji: '💕', emotion: 'happy', intensity: 'medium', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 25 },
  { emoji: '🤗', emotion: 'happy', intensity: 'medium', actionToken: 'expression-happy', fallbackEmotion: 'happy', priority: 35 },
  { emoji: '😢', emotion: 'sad', intensity: 'medium', actionToken: 'expression-crying', fallbackEmotion: 'sad', priority: 40 },
  { emoji: '😭', emotion: 'sad', intensity: 'high', actionToken: 'expression-crying', fallbackEmotion: 'sad', priority: 50 },
  { emoji: '🥺', emotion: 'sad', intensity: 'medium', actionToken: 'expression-crying', fallbackEmotion: 'sad', priority: 35 },
  { emoji: '😡', emotion: 'angry', intensity: 'high', actionToken: 'expression-angry', fallbackEmotion: 'confused', priority: 50 },
  { emoji: '😠', emotion: 'angry', intensity: 'medium', actionToken: 'expression-angry', fallbackEmotion: 'confused', priority: 40 },
  { emoji: '💢', emotion: 'angry', intensity: 'medium', actionToken: 'expression-angry', fallbackEmotion: 'confused', priority: 40 },
  { emoji: '😤', emotion: 'angry', intensity: 'medium', actionToken: 'expression-angry', fallbackEmotion: 'confused', priority: 40 },
  { emoji: '🤔', emotion: 'confused', intensity: 'medium', actionToken: 'expression-confused', fallbackEmotion: 'confused', priority: 35 },
  { emoji: '🧐', emotion: 'confused', intensity: 'medium', actionToken: 'expression-confused', fallbackEmotion: 'confused', priority: 35 },
  { emoji: '😕', emotion: 'confused', intensity: 'medium', actionToken: 'expression-confused', fallbackEmotion: 'confused', priority: 35 },
  { emoji: '❓', emotion: 'confused', intensity: 'low', actionToken: 'expression-confused', fallbackEmotion: 'confused', priority: 20 },
  { emoji: '🙃', emotion: 'confused', intensity: 'low', actionToken: 'expression-confused', fallbackEmotion: 'confused', priority: 25 },
  { emoji: '😮', emotion: 'surprised', intensity: 'medium', actionToken: 'expression', fallbackEmotion: 'confused', priority: 30 },
  { emoji: '😲', emotion: 'surprised', intensity: 'high', actionToken: 'expression', fallbackEmotion: 'confused', priority: 35 },
  { emoji: '🤯', emotion: 'surprised', intensity: 'high', actionToken: 'expression-confused', fallbackEmotion: 'confused', priority: 45 },
  { emoji: '😯', emotion: 'surprised', intensity: 'medium', actionToken: 'expression', fallbackEmotion: 'confused', priority: 30 },
  { emoji: '😴', emotion: 'sleepy', intensity: 'high', actionToken: 'expression-sleepy', fallbackEmotion: 'sleepy', priority: 40 },
  { emoji: '🥱', emotion: 'sleepy', intensity: 'medium', actionToken: 'expression-sleepy', fallbackEmotion: 'sleepy', priority: 35 },
  { emoji: '💤', emotion: 'sleepy', intensity: 'medium', actionToken: 'expression-sleepy', fallbackEmotion: 'sleepy', priority: 35 },
  { emoji: '😳', emotion: 'shy', intensity: 'medium', actionToken: 'feedback-shy', fallbackEmotion: 'shy', priority: 45 },
  { emoji: '🙈', emotion: 'shy', intensity: 'medium', actionToken: 'feedback-shy', fallbackEmotion: 'shy', priority: 40 },
  { emoji: '🤭', emotion: 'shy', intensity: 'medium', actionToken: 'feedback-shy', fallbackEmotion: 'shy', priority: 40 },
  { emoji: '😚', emotion: 'shy', intensity: 'medium', actionToken: 'feedback-shy', fallbackEmotion: 'shy', priority: 40 },
  { emoji: '😎', emotion: 'smug', intensity: 'medium', actionToken: 'expression-smug', fallbackEmotion: 'happy', priority: 35 },
  { emoji: '😏', emotion: 'smug', intensity: 'medium', actionToken: 'expression-smug', fallbackEmotion: 'happy', priority: 35 },
  { emoji: '😜', emotion: 'smug', intensity: 'medium', actionToken: 'expression-smug', fallbackEmotion: 'happy', priority: 35 },
  { emoji: '😝', emotion: 'smug', intensity: 'medium', actionToken: 'expression-smug', fallbackEmotion: 'happy', priority: 35 },
] as const satisfies readonly EmojiEmotionRegistryEntry[];

const DEFAULT_SIGNAL_CONFIDENCE = 0.82;
const EMOJI_LIST_LINE_PATTERN = /^\s*(?:[-*+]|\d+[.)])\s*(?:`[^`]+`|\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Emoji}\uFE0F?)(?:\s*[、,，/|]\s*(?:`[^`]+`|\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Emoji}\uFE0F?))*\s*(?::|：|-|—|->|=>)/u;
const MARKDOWN_QUOTE_LINE_PATTERN = /^\s*>/;
const MARKDOWN_FENCE_OPEN_PATTERN = /^ {0,3}(`{3,}|~{3,})/;

interface MarkdownFenceOpening {
  marker: '`' | '~';
  length: number;
}

function matchMarkdownFenceOpening(line: string): MarkdownFenceOpening | null {
  const match = MARKDOWN_FENCE_OPEN_PATTERN.exec(line);

  if (!match) {
    return null;
  }

  return {
    marker: match[1][0] as MarkdownFenceOpening['marker'],
    length: match[1].length,
  };
}

function isMarkdownFenceClosingLine(line: string, opening: MarkdownFenceOpening): boolean {
  const closingPattern = new RegExp(`^ {0,3}\\${opening.marker}{${opening.length},}\\s*$`);
  return closingPattern.test(line);
}

function findClosingInlineCodeIndex(text: string, startIndex: number, delimiterLength: number): number {
  return text.indexOf('`'.repeat(delimiterLength), startIndex + delimiterLength);
}

function findClosingFenceIndex(text: string, lineStartIndex: number, opening: MarkdownFenceOpening): number {
  let searchStartIndex = text.indexOf('\n', lineStartIndex);

  if (searchStartIndex === -1) {
    return text.length;
  }

  searchStartIndex += 1;

  while (searchStartIndex < text.length) {
    const lineEndIndex = text.indexOf('\n', searchStartIndex);
    const endIndex = lineEndIndex === -1 ? text.length : lineEndIndex;
    const line = text.slice(searchStartIndex, endIndex);

    if (isMarkdownFenceClosingLine(line, opening)) {
      return endIndex;
    }

    if (lineEndIndex === -1) {
      return text.length;
    }

    searchStartIndex = lineEndIndex + 1;
  }

  return text.length;
}

function isLineStart(text: string, index: number): boolean {
  return index === 0 || text[index - 1] === '\n';
}

function isSkippableLine(line: string): boolean {
  return MARKDOWN_QUOTE_LINE_PATTERN.test(line) || EMOJI_LIST_LINE_PATTERN.test(line);
}

function sanitizeInlineCodeInLine(line: string): string {
  let sanitizedLine = '';
  let index = 0;

  while (index < line.length) {
    if (line[index] !== '`') {
      sanitizedLine += line[index];
      index += 1;
      continue;
    }

    const delimiterMatch = /^`+/.exec(line.slice(index));
    const delimiterLength = delimiterMatch?.[0].length ?? 1;
    const closingInlineCodeIndex = findClosingInlineCodeIndex(line, index, delimiterLength);
    const endIndex = closingInlineCodeIndex === -1 ? line.length : closingInlineCodeIndex + delimiterLength;

    sanitizedLine += ' '.repeat(endIndex - index);
    index = endIndex;
  }

  return sanitizedLine;
}

function sanitizeAssistantTextForEmojiScan(text: string): string {
  let sanitizedText = '';
  let index = 0;

  while (index < text.length) {
    const lineEndIndex = text.indexOf('\n', index);
    const endIndex = lineEndIndex === -1 ? text.length : lineEndIndex;
    const line = text.slice(index, endIndex);

    if (isLineStart(text, index)) {
      const fenceOpening = matchMarkdownFenceOpening(line);

      if (fenceOpening) {
        const closingFenceIndex = findClosingFenceIndex(text, index, fenceOpening);

        sanitizedText += ' '.repeat(closingFenceIndex - index);
        index = closingFenceIndex;
        continue;
      }
    }

    sanitizedText += isSkippableLine(line) ? ' '.repeat(line.length) : sanitizeInlineCodeInLine(line);

    if (lineEndIndex === -1) {
      index = text.length;
    } else {
      sanitizedText += '\n';
      index = lineEndIndex + 1;
    }
  }

  return sanitizedText;
}

function collectEmojiEmotionSignals(
  text: string,
  registry: readonly EmojiEmotionRegistryEntry[],
): EmojiEmotionSignal[] {
  const signals: EmojiEmotionSignal[] = [];

  for (const entry of registry) {
    let searchIndex = 0;

    while (searchIndex < text.length) {
      const index = text.indexOf(entry.emoji, searchIndex);

      if (index === -1) {
        break;
      }

      signals.push({
        emoji: entry.emoji,
        emotion: entry.emotion,
        intensity: entry.intensity,
        actionToken: entry.actionToken,
        fallbackEmotion: entry.fallbackEmotion,
        index,
        confidence: DEFAULT_SIGNAL_CONFIDENCE,
      });
      searchIndex = index + entry.emoji.length;
    }
  }

  return signals;
}

function compareEmojiEmotionSignal(
  left: EmojiEmotionSignal,
  right: EmojiEmotionSignal,
  registry: readonly EmojiEmotionRegistryEntry[],
): number {
  const leftPriority = registry.find((entry) => entry.emoji === left.emoji)?.priority ?? 0;
  const rightPriority = registry.find((entry) => entry.emoji === right.emoji)?.priority ?? 0;

  return leftPriority - rightPriority || left.index - right.index;
}

export function extractEmojiEmotionSignal(
  text: string,
  options: ExtractEmojiEmotionSignalOptions = {},
): EmojiEmotionSignal | null {
  const registry = options.registry ?? EMOJI_EMOTION_REGISTRY;
  const sanitizedText = sanitizeAssistantTextForEmojiScan(text);
  const signals = collectEmojiEmotionSignals(sanitizedText, registry);

  if (signals.length === 0) {
    return null;
  }

  return signals.reduce((selectedSignal, signal) =>
    compareEmojiEmotionSignal(selectedSignal, signal, registry) <= 0 ? signal : selectedSignal,
  );
}

export function createEmojiEmotionPetActionIntent(
  signal: EmojiEmotionSignal,
  options: CreateEmojiEmotionPetActionIntentOptions,
): PetActionIntent {
  return {
    schemaVersion: 1,
    conversationId: options.conversationId,
    suiteId: options.suiteId,
    source: 'assistant-emoji',
    reason: 'assistant-reply',
    actionToken: signal.actionToken,
    emotion: signal.fallbackEmotion,
    intensity: signal.intensity,
    fallbackEmotion: signal.fallbackEmotion,
    confidence: signal.confidence,
  };
}
