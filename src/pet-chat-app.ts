import type { AiChatErrorKind, AiChatEvent, AiPetEmotionSuggestedEvent } from './ai/ai-chat-events';
import type { AiTextOnlyChatMessage } from './ai/ai-gateway';

type PetChatMessageRole = 'pet' | 'user';

interface PetChatMessage {
  id: number;
  role: PetChatMessageRole;
  text: string;
  includeInAiHistory: boolean;
}

export interface PetChatResponderInput {
  messages: readonly AiTextOnlyChatMessage[];
}

export type PetChatResponder = (input: PetChatResponderInput) => AsyncIterable<AiChatEvent>;

export interface MountPetChatAppOptions {
  respond?: PetChatResponder;
  onPetEmotionSuggested?: (event: AiPetEmotionSuggestedEvent) => void;
}

const SIMULATED_REPLY_DELAY_MS = 650;
const SIMULATED_REPLY = '我听到啦。等接上模型后，我就能更认真地陪你聊天了。';

const ERROR_MESSAGES: Record<AiChatErrorKind, string> = {
  'missing-credential': '需要先补充本机 AI 连接设置，然后我就能继续陪你聊天。',
  'invalid-credential': '当前 AI 连接设置没有通过验证，请检查后再试。',
  'provider-unavailable': '现在暂时连不上 AI 服务，稍后再试一次吧。',
  'model-unavailable': '当前模型暂时不可用，可以换一个模型后再试。',
  'rate-limited': 'AI 服务现在有点忙，请稍等一会儿再发消息。',
  'request-timeout': '这次 AI 回复等太久了，请稍后再试。',
  'unsupported-capability': '当前模型还不支持这类聊天请求。',
  unknown: 'AI 聊天遇到未知问题，请稍后再试。',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMessage(message: PetChatMessage): string {
  return `
    <article class="pet-chat-message pet-chat-message--${message.role}" data-chat-message="${message.role}" data-chat-message-id="${message.id}">
      <div class="pet-chat-message__avatar" aria-hidden="true">${message.role === 'pet' ? '宠' : '你'}</div>
      <div class="pet-chat-message__bubble">${escapeHtml(message.text).replace(/\n/g, '<br />')}</div>
    </article>
  `.trim();
}

export function mountPetChatApp(root: HTMLElement, options: MountPetChatAppOptions = {}): void {
  let nextMessageId = 1;
  let isThinking = false;
  let draftText = '';
  const respond = options.respond;
  const messages: PetChatMessage[] = [
    {
      id: nextMessageId,
      role: 'pet',
      text: '你好呀，我在这里。现在还是前端预览模式，但我已经准备好陪你聊天了。',
      includeInAiHistory: false,
    },
  ];
  nextMessageId += 1;

  function render(): void {
    root.innerHTML = `
      <main class="pet-chat-shell">
        <header class="pet-chat-header">
          <div class="pet-chat-header__identity">
            <div class="pet-chat-header__avatar" aria-hidden="true">宠</div>
            <div>
              <p class="pet-chat-eyebrow">AI PET CHAT</p>
              <h1 class="pet-chat-title">和当前桌宠聊天</h1>
            </div>
          </div>
          <span class="pet-chat-status" data-chat-status data-chat-status-state="${respond ? 'connected' : 'mock'}"><span class="pet-chat-status__dot" aria-hidden="true"></span>${respond ? 'AI 连接' : '本地模拟'}</span>
        </header>
        <section class="pet-chat-intro" data-chat-empty-note>
          <div class="pet-chat-intro__copy">
            <strong>和当前桌宠聊点什么。</strong>
            <span>${respond ? '已连接 AI Gateway；这里会展示模型的流式回复和可恢复错误。' : '当前还没有连接模型；这里先展示前端交互、思考状态和模板回复。'}</span>
          </div>
        </section>
        <section class="pet-chat-messages" data-chat-messages role="log" aria-label="聊天消息" aria-live="polite">
          ${messages.map(renderMessage).join('')}
          ${isThinking ? '<article class="pet-chat-message pet-chat-message--pet" data-chat-typing><div class="pet-chat-message__avatar" aria-hidden="true">宠</div><div class="pet-chat-message__bubble pet-chat-message__bubble--typing">正在想怎么回答…</div></article>' : ''}
        </section>
        <form class="pet-chat-composer" data-chat-composer data-chat-composer-busy="${isThinking ? 'true' : 'false'}">
          <label class="pet-chat-composer__label" for="pet-chat-input">输入消息</label>
          <div class="pet-chat-composer__dock">
            <textarea id="pet-chat-input" class="pet-chat-input" data-chat-input rows="2" placeholder="和桌宠说点什么…">${escapeHtml(draftText)}</textarea>
            <button class="pet-chat-send" data-chat-send type="submit" disabled>${isThinking ? '思考中' : '发送'}</button>
          </div>
          <p class="pet-chat-composer__hint">${respond ? '通过 AI Gateway 发送；按 Enter 发送，Shift+Enter 换行。' : '前端模拟，不会发送到模型。按 Enter 发送，Shift+Enter 换行。'}</p>
        </form>
      </main>
    `.trim();

    bindComposer();
    scrollMessagesToLatest();
  }

  function scrollMessagesToLatest(): void {
    const messagesElement = root.querySelector<HTMLElement>('[data-chat-messages]');
    if (!messagesElement) {
      return;
    }

    messagesElement.scrollTop = messagesElement.scrollHeight;
  }

  function queueSimulatedReply(): void {
    window.setTimeout(() => {
      isThinking = false;
      messages.push({ id: nextMessageId, role: 'pet', text: SIMULATED_REPLY, includeInAiHistory: true });
      nextMessageId += 1;
      render();
    }, SIMULATED_REPLY_DELAY_MS);
  }

  function toAiMessages(): AiTextOnlyChatMessage[] {
    return messages
      .filter((message) => message.includeInAiHistory)
      .map((message) => ({
        role: message.role === 'user' ? 'user' : 'assistant',
        content: message.text,
      }));
  }

  function pushAssistantMessage(text: string, includeInAiHistory = true): PetChatMessage {
    const message: PetChatMessage = {
      id: nextMessageId,
      role: 'pet',
      text,
      includeInAiHistory,
    };

    nextMessageId += 1;
    messages.push(message);
    return message;
  }

  async function queueAiReply(): Promise<void> {
    if (!respond) {
      return;
    }

    let assistantMessage: PetChatMessage | undefined;

    try {
      for await (const event of respond({ messages: toAiMessages() })) {
        if (event.type === 'chat-text-delta') {
          assistantMessage ??= pushAssistantMessage('');
          assistantMessage.text += event.delta;
          render();
          continue;
        }

        if (event.type === 'chat-failed') {
          isThinking = false;
          pushAssistantMessage(ERROR_MESSAGES[event.error], false);
          render();
          return;
        }

        if (event.type === 'pet-emotion-suggested') {
          options.onPetEmotionSuggested?.(event);
          continue;
        }

        if (event.type === 'chat-completed') {
          isThinking = false;
          render();
          return;
        }
      }
    } catch {
      pushAssistantMessage(ERROR_MESSAGES['provider-unavailable'], false);
    }

    isThinking = false;
    render();
  }

  function submitMessage(input: HTMLTextAreaElement): void {
    const text = input.value.trim();
    if (!text || isThinking) {
      return;
    }

    messages.push({ id: nextMessageId, role: 'user', text, includeInAiHistory: true });
    nextMessageId += 1;
    isThinking = true;
    draftText = '';
    input.value = '';
    root.querySelector<HTMLButtonElement>('[data-chat-send]')?.setAttribute('disabled', '');
    render();

    if (respond) {
      void queueAiReply();
      return;
    }

    queueSimulatedReply();
  }

  function bindComposer(): void {
    const form = root.querySelector<HTMLFormElement>('[data-chat-composer]');
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
    const send = root.querySelector<HTMLButtonElement>('[data-chat-send]');

    if (!form || !input || !send) {
      return;
    }

    const composerInput = input;
    const composerSend = send;

    function syncSendState(): void {
      draftText = composerInput.value;
      composerSend.disabled = composerInput.value.trim().length === 0 || isThinking;
    }

    input.addEventListener('input', syncSendState);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey) {
        return;
      }

      event.preventDefault();
      submitMessage(composerInput);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submitMessage(composerInput);
    });
    send.addEventListener('click', () => {
      submitMessage(composerInput);
    });
    syncSendState();
  }

  render();
}
