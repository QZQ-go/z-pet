import type { AiChatEvent, AiPetEmotion } from '../ai/ai-chat-events';
import type { AiChatReadiness } from '../ai/ai-chat-readiness';
import { escapeHtml } from '../chat/chat-html';
import { advanceStory, createStoryContext, createStoryRun, getPublicStoryRecord, getStoryBeat, type StoryState } from './pet-story-model';
import { createPetStoryStore, STORY_MESSAGE_LIMIT, STORY_RUN_LIMIT } from './pet-story-store';
import type { AdventureResponderFactory } from './adventure/types';

export interface PetStoryControllerOptions {
  suiteId: string;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  createResponder: AdventureResponderFactory;
  getReadiness: () => AiChatReadiness;
  prepareSubmission: () => Promise<boolean>;
  onConfigure: () => void;
  onModeChange: () => void;
  onFeedback: (event: AiChatEvent) => void;
  onAuthoredEmotion: (runId: string, emotion: AiPetEmotion) => void;
  onInterrupt: () => void;
  onLibrary?: () => void;
}

const button = (label: string, action: string, primary = false, disabled = false) => `<button class="pet-ui-button pet-ui-button--${primary ? 'primary' : 'ghost'}" type="button" data-story-action="${escapeHtml(action)}"${disabled ? ' disabled' : ''}>${escapeHtml(label)}</button>`;

export function createPetStoryController(options: PetStoryControllerOptions) {
  const store = createPetStoryStore(options.storage, options.suiteId);
  let runs: StoryState[] = [];
  let currentId: string | undefined;
  let host: HTMLElement | undefined;
  let open = false;
  let address = '搭档';
  let draft = '';
  let summaryDraft: string | undefined;
  let memoryOpen = false;
  let notice = '';
  let loadError = false;
  let saveError = false;
  let deleteId: string | undefined;
  let busy = false;
  let partial = '';
  let retryMessageId: string | undefined;
  let epoch = 0;
  let abort: AbortController | undefined;
  let disposed = false;

  function current(): StoryState | undefined { return runs.find((run) => run.runId === currentId); }
  function read(): void {
    try { runs = store.read(); loadError = false; notice = ''; }
    catch { loadError = true; notice = '暂时无法读取剧情存档。原存档已保留，请重试。'; }
  }
  function save(next: StoryState[]): boolean {
    runs = next;
    try { store.write(next); saveError = false; notice = ''; return true; }
    catch { saveError = true; notice = '存档未保存。请重试保存；关闭窗口可能丢失本次更改。'; return false; }
  }
  function update(run: StoryState): boolean {
    return save(runs.map((item) => item.runId === run.runId ? run : item));
  }
  function stop(): void {
    const shouldInterrupt = open || busy;
    epoch += 1;
    abort?.abort(); abort = undefined;
    busy = false; partial = '';
    if (shouldInterrupt) options.onInterrupt();
  }
  function leave(): void {
    if (saveError) { render(); return; }
    stop(); open = false; deleteId = undefined;
    options.onModeChange();
  }

  function render(): void {
    if (!host || disposed) return;
    const run = current();
    const scroll = host.querySelector<HTMLElement>('[data-story-scroll]');
    const previousScroll = scroll?.scrollTop;
    const atBottom = !scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60;
    const active = host.ownerDocument.activeElement;
    const focused = active instanceof HTMLTextAreaElement && host.contains(active) ? active.dataset.storyField : undefined;
    const selection = focused ? (active as HTMLTextAreaElement).selectionStart : undefined;
    const readiness = options.getReadiness();
    const locked = busy || saveError || loadError;
    const beat = run ? getStoryBeat(run) : undefined;
    host.innerHTML = `<header class="pet-story__header">
      <div><span class="pet-story__eyebrow">小Z的桌面异闻簿</span><h1>零点后的第七条提醒</h1></div>
      <div class="pet-story__actions">${options.onLibrary ? button('故事书', 'books', false, locked) : ''}</div>
    </header>
    <div class="pet-story__notice" role="status">${notice ? `<span>${escapeHtml(notice)}</span>${loadError ? button('重试读取', 'reload') : saveError ? button('重试保存', 'save') : retryMessageId && !busy ? button('重试回复', 'retry') : ''}` : ''}</div>
    <section class="pet-story__body" data-story-scroll aria-label="剧情正文">
      ${!run ? `<div class="pet-story__opening">
        <p>零点，小Z收到一条署名为“明天的小Z”的提醒。它似乎提前说中了一件小事，第七条却只写着：“不要让她打开最后一条。”</p>
        <p class="pet-story__muted">虚构短篇 · 约 5–10 分钟 · 两个结局<br>提醒和记录均为故事内容；不读取电脑里的文件或通知。</p>
        <label class="pet-story__address">小Z怎么称呼你<input class="pet-ui-text-input" data-story-field="address" maxlength="24" value="${escapeHtml(address)}" placeholder="搭档、主人或昵称" /></label>
        ${button('开始这一章', 'start', true, locked || runs.length >= STORY_RUN_LIMIT)}
        ${runs.length >= STORY_RUN_LIMIT ? '<p class="pet-story__muted">存档已满；删除不需要的存档后可以重开。</p>' : ''}
      </div>
      ${runs.length ? `<section class="pet-story__saves" aria-label="本机剧情存档"><h2>继续或回看</h2>${[...runs].reverse().map((item) => `<div class="pet-story__save"><button class="pet-ui-button pet-ui-button--ghost" type="button" data-story-resume="${escapeHtml(item.runId)}"${locked ? ' disabled' : ''}><span>${escapeHtml(getStoryBeat(item).title)}</span><small>${escapeHtml(new Date(item.updatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} · ${item.ending ? '已完成' : '可继续'}</small></button><button class="pet-ui-button pet-ui-button--ghost" type="button" data-story-delete="${escapeHtml(item.runId)}"${locked ? ' disabled' : ''}>删除</button></div>`).join('')}</section>` : ''}` : `
      <div class="pet-story__chapter"><span>${run.beat + 1} / 8 · ${escapeHtml(beat!.title)}</span>${button('本章记忆', 'memory', false, busy)}${button('存档列表', 'library', false, busy || saveError)}</div>
      <p class="pet-story__goal">${escapeHtml(beat!.goal)}</p>
      ${memoryOpen ? `<section class="pet-story__memory" aria-label="本章记忆"><label for="pet-story-summary">本章摘要</label><textarea class="pet-ui-textarea" id="pet-story-summary" data-story-field="summary" maxlength="2000" rows="4">${escapeHtml(summaryDraft ?? run.summary)}</textarea><div class="pet-story__actions">${button('保存摘要', 'summary-save', true, locked)}${button('删除摘要', 'summary-delete', false, locked)}</div></section>` : ''}
      <div class="pet-story__messages" role="log" aria-label="与小Z的剧情对话" aria-live="polite">${run.messages.map((message) => `<article class="pet-story__message pet-story__message--${message.role}" data-story-message="${escapeHtml(message.id)}"><span>${message.role === 'user' ? '你' : '小Z'}${message.kind === 'authored' ? ' · 剧情' : ''}</span><p>${escapeHtml(message.text)}</p></article>`).join('')}${busy ? `<article class="pet-story__message" data-story-stream><span>小Z</span><p>${escapeHtml(partial || '正在想怎么回答…')}</p></article>` : ''}</div>
      ${run.ending ? `<section class="pet-story__record" aria-label="异闻档案"><h2>本章异闻档案</h2><p>${escapeHtml(getPublicStoryRecord(run))}</p><div class="pet-story__actions">${button('复制档案', 'copy-record')}${button('重新体验', 'restart', false, locked || runs.length >= STORY_RUN_LIMIT)}</div></section>` : ''}`}
    </section>
    ${run ? `<footer class="pet-story__footer">
      ${!run.ending ? `<div class="pet-story__choices" aria-label="建议行动">${beat!.choices.map((choice) => `<button class="pet-ui-pill-action" type="button" data-story-choice="${escapeHtml(choice.id)}"${locked ? ' disabled' : ''}>${escapeHtml(choice.label)}</button>`).join('')}</div>` : ''}
      ${readiness.status !== 'ready' ? `<div class="pet-story__readiness"><span>可以继续阅读；${escapeHtml(readiness.message || '配置 AI 后可自由交谈')}</span>${button('配置 AI', 'configure')}</div>` : ''}
      <form data-story-form class="pet-ui-composer-surface pet-story__composer"><label class="pet-story__input-label" for="pet-story-input">对小Z说点什么</label><textarea id="pet-story-input" class="pet-ui-borderless-textarea" data-story-field="draft" maxlength="2000" rows="2" placeholder="也可以自由说说你的想法">${escapeHtml(draft)}</textarea><div class="pet-story__actions">${busy ? button('停止回复', 'stop') : `<button class="pet-ui-button pet-ui-button--primary" data-story-send type="submit"${locked || readiness.status !== 'ready' || !draft.trim() ? ' disabled' : ''}>发送</button>`}</div></form>
    </footer>` : ''}
    ${deleteId ? `<div class="pet-ui-modal pet-story__modal"><div class="pet-ui-modal__scrim"></div><section class="pet-ui-dialog" role="dialog" aria-modal="true" aria-labelledby="story-delete-title"><h2 id="story-delete-title">删除这份剧情存档？</h2><p>本次剧情对话和摘要会一并删除。</p><div class="pet-story__actions">${button('取消', 'delete-cancel')}${button('删除存档', 'delete-confirm', false, locked)}</div></section></div>` : ''}`;
    const nextScroll = host.querySelector<HTMLElement>('[data-story-scroll]');
    if (nextScroll) nextScroll.scrollTop = atBottom ? nextScroll.scrollHeight : previousScroll ?? 0;
    if (focused) {
      const field = host.querySelector<HTMLTextAreaElement>(`[data-story-field="${focused}"]`);
      field?.focus(); if (selection !== undefined && selection !== null) field?.setSelectionRange(selection, selection);
    }
    if (deleteId) host.querySelector<HTMLButtonElement>('[data-story-action="delete-cancel"]')?.focus();
  }

  async function reply(messageId: string): Promise<void> {
    const run = current();
    if (!run || busy || saveError || loadError || disposed) return;
    if (run.messages.length >= STORY_MESSAGE_LIMIT - 15) { notice = '本次对话已达到原型容量；可以继续完成剧情或另开存档。'; render(); return; }
    busy = true; retryMessageId = messageId; partial = ''; notice = '';
    const revision = ++epoch;
    const controller = new AbortController(); abort = controller;
    render();
    try {
      if (!await options.prepareSubmission()) { if (revision === epoch) notice = '当前 AI 尚未就绪，可以继续阅读或配置 AI。'; return; }
      if (revision !== epoch || disposed) return;
      const respond = await options.createResponder();
      if (revision !== epoch || disposed) return;
      let completed = false;
      let remaining = 12000;
      const recent = [];
      for (const message of run.messages.slice(-24).reverse()) {
        if (message.text.length > remaining) break;
        recent.unshift({ role: message.role, content: message.text });
        remaining -= message.text.length;
      }
      const messages = [{ role: 'system' as const, content: createStoryContext(run) }, ...recent];
      for await (const event of respond({ conversationId: run.runId, messageId, messages, signal: controller.signal })) {
        if (revision !== epoch || disposed) break;
        if (event.conversationId !== run.runId || ('messageId' in event && event.messageId && event.messageId !== messageId)) continue;
        if (event.type === 'chat-started' && event.suiteId !== options.suiteId) continue;
        if (event.type === 'pet-action-suggested' && event.intent.suiteId !== options.suiteId) continue;
        options.onFeedback(event);
        if (event.type === 'chat-text-delta') {
          partial += event.delta;
          if (partial.length > 6000) { controller.abort(); throw new Error('story-reply-too-long'); }
          render();
        }
        if (event.type === 'chat-failed' || event.type === 'chat-cancelled') throw new Error('story-reply-failed');
        if (event.type === 'chat-completed') { completed = true; break; }
      }
      if (revision !== epoch || disposed) return;
      if (!completed || !partial.trim()) throw new Error('story-reply-incomplete');
      update({ ...run, messages: [...run.messages, { id: crypto.randomUUID(), role: 'assistant', text: partial, kind: 'dialogue' }], updatedAt: new Date().toISOString() });
      retryMessageId = undefined;
    } catch {
      if (revision === epoch && !disposed) { controller.abort(); notice = '这次回复没有完成，剧情进度已保留。可以重试。'; options.onInterrupt(); }
    } finally {
      if (revision === epoch && !disposed) { busy = false; abort = undefined; partial = ''; render(); }
    }
  }

  function send(): void {
    const run = current(); const content = draft.trim();
    if (!run || !content || busy || saveError || loadError || options.getReadiness().status !== 'ready') return;
    if (run.messages.length >= STORY_MESSAGE_LIMIT - 16) { notice = '本次对话已达到原型容量；可以继续完成剧情或另开存档。'; render(); return; }
    const id = crypto.randomUUID();
    const next: StoryState = { ...run, messages: [...run.messages, { id, role: 'user', text: content, kind: 'dialogue' }], updatedAt: new Date().toISOString() };
    if (!update(next)) { draft = ''; retryMessageId = id; render(); return; }
    draft = ''; void reply(id);
  }

  const onInput = (event: Event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
    if (field.dataset.storyField === 'address') address = field.value;
    if (field.dataset.storyField === 'summary') summaryDraft = field.value;
    if (field.dataset.storyField === 'draft') {
      draft = field.value;
      const sendButton = host?.querySelector<HTMLButtonElement>('[data-story-send]');
      if (sendButton) sendButton.disabled = busy || saveError || loadError || options.getReadiness().status !== 'ready' || !draft.trim();
    }
  };
  const onSubmit = (event: Event) => { event.preventDefault(); send(); };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && deleteId) { deleteId = undefined; render(); return; }
    if (event.key === 'Tab' && deleteId) {
      const buttons = [...host!.querySelectorAll<HTMLButtonElement>('[role="dialog"] button:not(:disabled)')];
      if (buttons.length) { event.preventDefault(); const index = buttons.indexOf(host!.ownerDocument.activeElement as HTMLButtonElement); buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus(); }
      return;
    }
    if (event.target instanceof HTMLTextAreaElement && event.target.dataset.storyField === 'draft' && event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); send(); }
  };
  const onClick = (event: Event) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null;
    if (!target || target.disabled) return;
    // Let the form's submit event run before replacing its DOM.
    if (target.type === 'submit') return;
    const action = target.dataset.storyAction;
    if (action === 'stop') { stop(); notice = '回复已停止，剧情进度已保留。'; render(); return; }
    if (action === 'configure') { options.onConfigure(); return; }
    if (action === 'books' && !busy && !saveError && !loadError) { stop(); open = false; options.onLibrary?.(); return; }
    if (action === 'reload') read();
    if (action === 'save' && save(runs) && retryMessageId) notice = '输入已保存，可以重试回复。';
    if (action === 'retry' && retryMessageId) { void reply(retryMessageId); return; }
    if (busy || loadError || saveError) { render(); return; }
    if (target.dataset.storyResume) { currentId = target.dataset.storyResume; summaryDraft = undefined; draft = ''; retryMessageId = undefined; notice = ''; }
    if (target.dataset.storyDelete) deleteId = target.dataset.storyDelete;
    if (action === 'delete-cancel') deleteId = undefined;
    if (action === 'delete-confirm') { save(runs.filter((run) => run.runId !== deleteId)); if (currentId === deleteId) currentId = undefined; deleteId = undefined; }
    if (action === 'start' || action === 'restart') {
      if (runs.length >= STORY_RUN_LIMIT || !address.trim()) { notice = '请填写一个称呼。'; render(); return; }
      const run = createStoryRun(options.suiteId, action === 'restart' ? current()?.address ?? address.trim() : address.trim(), crypto.randomUUID());
      save([...runs, run]); currentId = run.runId; draft = ''; summaryDraft = undefined; memoryOpen = false; retryMessageId = undefined;
      options.onAuthoredEmotion(run.runId, getStoryBeat(run).emotion);
    }
    if (action === 'library') { currentId = undefined; retryMessageId = undefined; summaryDraft = undefined; memoryOpen = false; }
    if (action === 'memory') { memoryOpen = !memoryOpen; }
    const run = current();
    if (run && target.dataset.storyChoice) {
      const next = advanceStory(run, target.dataset.storyChoice);
      if (next !== run) { update(next); retryMessageId = undefined; options.onAuthoredEmotion(next.runId, getStoryBeat(next).emotion); }
    }
    if (run && (action === 'summary-save' || action === 'summary-delete')) {
      update({ ...run, summary: action === 'summary-delete' ? '' : (summaryDraft ?? run.summary), summaryEdited: true, updatedAt: new Date().toISOString() }); summaryDraft = undefined;
    }
    if (run && action === 'copy-record') {
      void navigator.clipboard.writeText(getPublicStoryRecord(run)).then(() => { notice = '档案已复制。'; render(); }).catch(() => { notice = '无法复制，请选中档案文字复制。'; render(); });
    }
    render();
    if (action === 'memory' && memoryOpen) host?.querySelector<HTMLElement>('.pet-story__memory')?.scrollIntoView?.({ block: 'nearest' });
  };
  function unbind(): void {
    host?.removeEventListener('click', onClick); host?.removeEventListener('input', onInput);
    host?.removeEventListener('submit', onSubmit); host?.removeEventListener('keydown', onKey);
  }
  read();
  return {
    isOpen: () => open,
    isBusy: () => busy,
    hasUnsavedChanges: () => saveError,
    open() { if (disposed) return; open = true; options.onModeChange(); },
    close: leave,
    bind(next: HTMLElement | null) {
      if (!next) { unbind(); host = undefined; return; }
      if (next !== host) { unbind(); host = next; host.addEventListener('click', onClick); host.addEventListener('input', onInput); host.addEventListener('submit', onSubmit); host.addEventListener('keydown', onKey); }
      render();
    },
    dispose() { stop(); disposed = true; unbind(); host = undefined; },
  };
}
