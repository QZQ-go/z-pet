import { describe, expect, it } from 'vitest';

import {
  EMOJI_EMOTION_REGISTRY,
  createEmojiEmotionPetActionIntent,
  extractEmojiEmotionSignal,
} from './emoji-emotion-router';

describe('emoji emotion router', () => {
  it('keeps a small stable registry for supported assistant emoji emotions', () => {
    const registrySnapshot = EMOJI_EMOTION_REGISTRY.map((entry) => ({
      emoji: entry.emoji,
      emotion: entry.emotion,
      actionToken: entry.actionToken,
      fallbackEmotion: entry.fallbackEmotion,
    }));

    expect(registrySnapshot).toEqual([
      { emoji: '😊', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '😄', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '😆', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '🥰', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '😂', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '😌', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '😋', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '✨', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '💕', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '🤗', emotion: 'happy', actionToken: 'expression-happy', fallbackEmotion: 'happy' },
      { emoji: '😢', emotion: 'sad', actionToken: 'expression-crying', fallbackEmotion: 'sad' },
      { emoji: '😭', emotion: 'sad', actionToken: 'expression-crying', fallbackEmotion: 'sad' },
      { emoji: '🥺', emotion: 'sad', actionToken: 'expression-crying', fallbackEmotion: 'sad' },
      { emoji: '😡', emotion: 'angry', actionToken: 'expression-angry', fallbackEmotion: 'confused' },
      { emoji: '😠', emotion: 'angry', actionToken: 'expression-angry', fallbackEmotion: 'confused' },
      { emoji: '💢', emotion: 'angry', actionToken: 'expression-angry', fallbackEmotion: 'confused' },
      { emoji: '😤', emotion: 'angry', actionToken: 'expression-angry', fallbackEmotion: 'confused' },
      { emoji: '🤔', emotion: 'confused', actionToken: 'expression-confused', fallbackEmotion: 'confused' },
      { emoji: '🧐', emotion: 'confused', actionToken: 'expression-confused', fallbackEmotion: 'confused' },
      { emoji: '😕', emotion: 'confused', actionToken: 'expression-confused', fallbackEmotion: 'confused' },
      { emoji: '❓', emotion: 'confused', actionToken: 'expression-confused', fallbackEmotion: 'confused' },
      { emoji: '🙃', emotion: 'confused', actionToken: 'expression-confused', fallbackEmotion: 'confused' },
      { emoji: '😮', emotion: 'surprised', actionToken: 'expression', fallbackEmotion: 'confused' },
      { emoji: '😲', emotion: 'surprised', actionToken: 'expression', fallbackEmotion: 'confused' },
      { emoji: '🤯', emotion: 'surprised', actionToken: 'expression-confused', fallbackEmotion: 'confused' },
      { emoji: '😯', emotion: 'surprised', actionToken: 'expression', fallbackEmotion: 'confused' },
      { emoji: '😴', emotion: 'sleepy', actionToken: 'expression-sleepy', fallbackEmotion: 'sleepy' },
      { emoji: '🥱', emotion: 'sleepy', actionToken: 'expression-sleepy', fallbackEmotion: 'sleepy' },
      { emoji: '💤', emotion: 'sleepy', actionToken: 'expression-sleepy', fallbackEmotion: 'sleepy' },
      { emoji: '😳', emotion: 'shy', actionToken: 'feedback-shy', fallbackEmotion: 'shy' },
      { emoji: '🙈', emotion: 'shy', actionToken: 'feedback-shy', fallbackEmotion: 'shy' },
      { emoji: '🤭', emotion: 'shy', actionToken: 'feedback-shy', fallbackEmotion: 'shy' },
      { emoji: '😚', emotion: 'shy', actionToken: 'feedback-shy', fallbackEmotion: 'shy' },
      { emoji: '😎', emotion: 'smug', actionToken: 'expression-smug', fallbackEmotion: 'happy' },
      { emoji: '😏', emotion: 'smug', actionToken: 'expression-smug', fallbackEmotion: 'happy' },
      { emoji: '😜', emotion: 'smug', actionToken: 'expression-smug', fallbackEmotion: 'happy' },
      { emoji: '😝', emotion: 'smug', actionToken: 'expression-smug', fallbackEmotion: 'happy' },
    ]);
  });

  it.each([
    ['happy', '今天也一起努力呀 😊', '😊', 'expression-happy', 'happy'],
    ['happy', '今天终于把事做完了 😌', '😌', 'expression-happy', 'happy'],
    ['sad', '呜，听起来有点委屈 😢', '😢', 'expression-crying', 'sad'],
    ['angry', '这就有点过分了 😡', '😡', 'expression-angry', 'confused'],
    ['angry', '哼，才不是特意等你呢 😤', '😤', 'expression-angry', 'confused'],
    ['confused', '咦，我再想想 🤔', '🤔', 'expression-confused', 'confused'],
    ['surprised', '诶，真的吗 😯', '😯', 'expression', 'confused'],
    ['sleepy', '我有一点困啦 😴', '😴', 'expression-sleepy', 'sleepy'],
    ['shy', '被夸得有点不好意思 😳', '😳', 'feedback-shy', 'shy'],
    ['shy', '被发现了，偷偷笑一下 🤭', '🤭', 'feedback-shy', 'shy'],
    ['smug', '哼哼，我就知道 😎', '😎', 'expression-smug', 'happy'],
    ['smug', '嘿嘿，我早就知道了 😜', '😜', 'expression-smug', 'happy'],
  ])('extracts %s emoji signals from assistant replies', (_, text, emoji, actionToken, fallbackEmotion) => {
    expect(extractEmojiEmotionSignal(text)).toMatchObject({
      emoji,
      actionToken,
      fallbackEmotion,
    });
  });

  it('returns null for unknown emoji', () => {
    expect(extractEmojiEmotionSignal('收到，我先记下来 🐾')).toBeNull();
  });

  it('uses the last matching emoji when priorities tie', () => {
    expect(extractEmojiEmotionSignal('先开心一下 😊 然后认真想想 🤔')).toMatchObject({
      emoji: '🤔',
      emotion: 'confused',
    });
  });

  it('prefers a stronger explicit emotion over a later lower-priority emoji', () => {
    expect(extractEmojiEmotionSignal('我真的有点生气了 😡 但会冷静说明 😊')).toMatchObject({
      emoji: '😡',
      emotion: 'angry',
      actionToken: 'expression-angry',
    });
  });

  it('keeps low-priority affection symbols behind explicit emotions', () => {
    expect(extractEmojiEmotionSignal('有点心动 💕 但这件事真的让我生气 😡')).toMatchObject({
      emoji: '😡',
      emotion: 'angry',
      actionToken: 'expression-angry',
    });
  });

  it('treats the ambiguous flushed emoji as shy for the first cute fallback', () => {
    expect(extractEmojiEmotionSignal('诶，这么直接夸我吗 😳')).toMatchObject({
      emoji: '😳',
      emotion: 'shy',
      actionToken: 'feedback-shy',
    });
  });

  it('does not scan fenced code blocks or inline code', () => {
    const text = [
      '可以这样写：',
      '```ts',
      "const mood = '😊'",
      '```',
      '不要把 `😢` 当成我的语气。',
    ].join('\n');

    expect(extractEmojiEmotionSignal(text)).toBeNull();
  });

  it('does not scan indented fenced code blocks', () => {
    const text = [
      '可以这样写：',
      '   ```ts',
      "   const mood = '😊'",
      '   ```',
      '这只是代码示例。',
    ].join('\n');

    expect(extractEmojiEmotionSignal(text)).toBeNull();
  });

  it('does not scan tilde fenced code blocks', () => {
    const text = [
      '配置示例：',
      '~~~json',
      '{ "mood": "😢" }',
      '~~~',
      '上面只是字段说明。',
    ].join('\n');

    expect(extractEmojiEmotionSignal(text)).toBeNull();
  });

  it('does not scan multi-backtick inline code spans', () => {
    expect(extractEmojiEmotionSignal('不要把 ``const mood = "🤔"`` 当成我的语气。')).toBeNull();
  });

  it('does not scan markdown quote lines', () => {
    expect(extractEmojiEmotionSignal('> 用户说：我很开心 😊\n我会认真回应。')).toBeNull();
  });

  it('does not scan obvious emoji list explanation lines', () => {
    const text = [
      '- 😊: happy',
      '- 😢: sad',
      '- 🤔: confused',
      '这些只是说明，不是当前语气。',
    ].join('\n');

    expect(extractEmojiEmotionSignal(text)).toBeNull();
  });

  it('creates assistant-emoji pet action intents without provider raw payloads', () => {
    const signal = extractEmojiEmotionSignal('有点不好意思 😳');

    expect(signal).not.toBeNull();
    expect(
      createEmojiEmotionPetActionIntent(signal!, {
        conversationId: 'conversation-1',
        suiteId: 'suite-1',
      }),
    ).toEqual({
      schemaVersion: 1,
      conversationId: 'conversation-1',
      suiteId: 'suite-1',
      source: 'assistant-emoji',
      reason: 'assistant-reply',
      actionToken: 'feedback-shy',
      emotion: 'shy',
      intensity: 'medium',
      fallbackEmotion: 'shy',
      confidence: 0.82,
    });
  });
});
