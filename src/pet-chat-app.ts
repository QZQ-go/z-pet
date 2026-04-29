type PetChatMessageRole = 'pet' | 'user';

interface PetChatMessage {
  id: number;
  role: PetChatMessageRole;
  text: string;
}

const SIMULATED_REPLY_DELAY_MS = 650;
const SIMULATED_REPLY = '我听到啦。等接上模型后，我就能更认真地陪你聊天了。';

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

export function mountPetChatApp(root: HTMLElement): void {
  let nextMessageId = 1;
  let isThinking = false;
  const messages: PetChatMessage[] = [
    {
      id: nextMessageId,
      role: 'pet',
      text: '你好呀，我在这里。现在还是前端预览模式，但我已经准备好陪你聊天了。',
    },
  ];
  nextMessageId += 1;

  function render(): void {
    root.innerHTML = `
      <main class="pet-chat-shell">
        <header class="pet-chat-header">
          <div>
            <p class="pet-chat-eyebrow">AI PET CHAT</p>
            <h1 class="pet-chat-title">和当前桌宠聊天</h1>
          </div>
          <span class="pet-chat-status" data-chat-status>本地模拟</span>
        </header>
        <section class="pet-chat-intro" data-chat-empty-note>
          <strong>和当前桌宠聊点什么。</strong>
          <span>当前还没有连接模型；这里先展示前端交互、思考状态和模板回复。</span>
        </section>
        <section class="pet-chat-messages" data-chat-messages aria-live="polite">
          ${messages.map(renderMessage).join('')}
          ${isThinking ? '<article class="pet-chat-message pet-chat-message--pet" data-chat-typing><div class="pet-chat-message__avatar" aria-hidden="true">宠</div><div class="pet-chat-message__bubble pet-chat-message__bubble--typing">正在想怎么回答…</div></article>' : ''}
        </section>
        <form class="pet-chat-composer" data-chat-composer>
          <label class="pet-chat-composer__label" for="pet-chat-input">输入消息</label>
          <textarea id="pet-chat-input" class="pet-chat-input" data-chat-input rows="2" placeholder="和桌宠说点什么…"></textarea>
          <button class="pet-chat-send" data-chat-send type="submit" disabled>发送</button>
          <p class="pet-chat-composer__hint">前端模拟，不会发送到模型。按 Enter 发送，Shift+Enter 换行。</p>
        </form>
      </main>
    `.trim();

    bindComposer();
  }

  function queueSimulatedReply(): void {
    window.setTimeout(() => {
      isThinking = false;
      messages.push({ id: nextMessageId, role: 'pet', text: SIMULATED_REPLY });
      nextMessageId += 1;
      render();
    }, SIMULATED_REPLY_DELAY_MS);
  }

  function submitMessage(input: HTMLTextAreaElement): void {
    const text = input.value.trim();
    if (!text || isThinking) {
      return;
    }

    messages.push({ id: nextMessageId, role: 'user', text });
    nextMessageId += 1;
    isThinking = true;
    input.value = '';
    root.querySelector<HTMLButtonElement>('[data-chat-send]')?.setAttribute('disabled', '');
    render();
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
