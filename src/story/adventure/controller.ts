import { escapeHtml as esc } from '../../chat/chat-html';
import type { PetStoryControllerOptions } from '../pet-story-controller';
import { ADVENTURE_TITLE, getAdventureView } from './world';
import { runAdventureTurn } from './turn';
import { ADVENTURE_MESSAGE_LIMIT, ADVENTURE_RUN_LIMIT, createAdventureRun, createAdventureStore, type AdventureRun } from './store';
import type { AdventureMessage, AdventurePurpose } from './types';

const button = (label: string, action: string, disabled = false, primary = false) => `<button type="button" class="pet-ui-button pet-ui-button--${primary ? 'primary' : 'ghost'}" data-adventure-action="${action}"${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
const phaseText: Record<AdventurePurpose, string> = { planner: '小Z正在想你的提议…', world: '听听对方怎么说…', companion: '小Z正在回应…' };

export function createAdventureController(options: PetStoryControllerOptions & { onLibrary: () => void }) {
  const store = createAdventureStore(options.storage, options.suiteId);
  let runs: AdventureRun[] = [];
  let currentId: string | undefined;
  let host: HTMLElement | undefined;
  let open = false;
  let disposed = false;
  let draft = '';
  let address = '搭档';
  let notesDraft: string | undefined;
  let diary = false;
  let notice = '';
  let loadError = false;
  let saveError = false;
  let saveConflict = false;
  let reloadConfirm = false;
  let busy = false;
  let phase: AdventurePurpose = 'planner';
  let partial = '';
  let pending: AdventureMessage | undefined;
  let deleteId: string | undefined;
  let epoch = 0;
  let abort: AbortController | undefined;
  const current = () => runs.find((run) => run.id === currentId);

  function read() {
    try { runs = store.read(); loadError = false; saveError = false; saveConflict = false; reloadConfirm = false; notice = ''; if (currentId && !current()) currentId = undefined; }
    catch { loadError = true; notice = '暂时无法读取旅途存档，原记录已保留。'; }
  }
  function save(next: AdventureRun[]): boolean {
    runs = next;
    try { store.write(next); saveError = false; saveConflict = false; notice = ''; return true; }
    catch (error) {
      saveError = true;
      saveConflict = error instanceof Error && error.message === 'adventure-store-conflict';
      notice = saveConflict
        ? '另一窗口更新了存档。这一轮暂留在本窗口；读取最新存档会放弃这里尚未保存的变化。'
        : '这段经历还没有保存。请重试保存，成功前暂停新的行动。';
      return false;
    }
  }
  function update(run: AdventureRun) { return save(runs.map((entry) => entry.id === run.id ? run : entry)); }
  function stop() {
    epoch++; abort?.abort(); abort = undefined; busy = false; partial = '';
    options.onInterrupt();
  }
  function leave() {
    stop(); open = false; deleteId = undefined;
    if (pending) { draft = pending.text; pending = undefined; }
    options.onModeChange();
  }
  function renderMessage(message: AdventureMessage, temporary = false) {
    const speaker = message.role === 'user' ? '你' : message.speaker ?? (message.kind === 'observation' ? '见闻' : '小Z');
    return `<article class="pet-story__message pet-story__message--${message.role} pet-adventure__message--${message.kind}"${temporary ? ' data-adventure-pending' : ''}><span>${esc(speaker)}</span><p>${esc(message.text)}</p></article>`;
  }
  function render() {
    if (!host || disposed) return;
    const focused = (host.ownerDocument.activeElement as HTMLElement | null)?.dataset.adventureField;
    const selection = (host.ownerDocument.activeElement as HTMLTextAreaElement | null)?.selectionStart;
    const previous = host.querySelector<HTMLElement>('[data-adventure-scroll]');
    const scrollTop = previous?.scrollTop ?? 0;
    const atEnd = !previous || previous.scrollHeight - previous.clientHeight - scrollTop < 80;
    const run = current();
    const view = run && getAdventureView(run.world);
    const locked = busy || loadError || saveError;
    const readiness = options.getReadiness();
    host.innerHTML = `<section class="pet-story pet-adventure" aria-label="小Z的异世界旅途">
      <header class="pet-story__header"><div><span class="pet-story__eyebrow">小Z的异闻簿 · 共同探索</span><h1>${esc(ADVENTURE_TITLE)}</h1></div><div class="pet-story__actions">${button('故事书', 'library', busy || saveError)}${button('返回聊天', 'exit')}</div></header>
      ${run ? `<div class="pet-adventure__status"><div><strong>${esc(view!.locationLabel)}</strong><span>${esc(view!.objective)}</span></div>${button('旅途手记', 'diary', busy)}</div>` : ''}
      <div class="pet-story__notice" role="status">${notice ? `<span>${esc(notice)}</span>${loadError ? button('重试读取', 'reload') : saveError ? (saveConflict ? (reloadConfirm ? button('放弃本窗口变化并读取', 'reload-latest') + button('取消', 'reload-cancel') : button('读取最新存档', 'reload-ask')) : button('重试保存', 'save')) : pending && !busy ? button('重试这一轮', 'retry') + button('修改提议', 'edit-pending') : ''}` : ''}</div>
      <div class="pet-story__body" data-adventure-scroll>
      ${!run ? `<div class="pet-story__opening"><p class="pet-adventure__lead">她去了陌生的世界。你是她唯一能联系上的搭档。</p><p>风铃镇的天快黑了，小Z只有三枚铜币。先找个落脚的地方，再一起看看，那些还亮着的窗里住着怎样的人。</p><p class="pet-story__muted">你留在屏幕这边，小Z负责行动。直接说出你的办法，也可以问她的意见。旅途随时可以暂停。</p><label class="pet-story__address">小Z怎么称呼你<input class="pet-ui-text-input" data-adventure-field="address" maxlength="24" value="${esc(address)}" /></label>${button('接通小Z', 'start', locked || runs.length >= ADVENTURE_RUN_LIMIT, true)}${readiness.status !== 'ready' ? '<p class="pet-story__muted">开场可以先读，接下来的探索需要已配置的 AI 连接。</p>' : ''}</div>
      <section class="pet-story__saves" aria-label="旅途存档"><h2>${runs.length ? '继续一段旅途' : '每次出发，都会留下自己的经历'}</h2>${[...runs].reverse().map((item) => `<div class="pet-story__save"><button type="button" class="pet-ui-button pet-ui-button--ghost" data-adventure-resume="${esc(item.id)}"${locked ? ' disabled' : ''}><span>${esc(item.world.ending?.title ?? getAdventureView(item.world).locationLabel)}</span><small>${esc(new Date(item.updatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} · ${item.world.ending ? '已完成' : '进行中'}</small></button><button type="button" class="pet-ui-button pet-ui-button--ghost" data-adventure-delete="${esc(item.id)}"${locked ? ' disabled' : ''}>删除</button></div>`).join('')}${runs.length >= ADVENTURE_RUN_LIMIT ? '<p class="pet-story__muted">存档已满。删除不需要的旅途后可以重新出发。</p>' : ''}</section>` : `
      ${diary ? `<section class="pet-adventure__diary" aria-label="旅途手记"><h2>我们走到这里</h2><p>${view!.map.map((place) => `${place.current ? '● ' : place.visited ? '✓ ' : ''}${esc(place.label)}`).join('　·　')}</p><h2>小Z的口袋</h2><p>${view!.coins} 枚铜币${view!.inventory.length ? ` · ${view!.inventory.map(esc).join('、')}` : ''}</p><h2>已经知道的事</h2><ul>${view!.knownFacts.map((fact) => `<li>${esc(fact)}</li>`).join('')}</ul><label for="adventure-notes">我们的补充笔记</label><textarea id="adventure-notes" data-adventure-field="notes" class="pet-ui-textarea" maxlength="2000" rows="3" placeholder="想记下的猜测、约定或下一步…">${esc(notesDraft ?? run.notes)}</textarea><div class="pet-story__actions">${button('保存笔记', 'notes-save', locked)}${button('清空笔记', 'notes-clear', locked)}${button('收起手记', 'diary', busy)}</div><p class="pet-story__muted">笔记帮助小Z理解你的想法；物品与经历以实际行动为准。</p></section>` : ''}
      <div class="pet-story__messages" role="log" aria-label="与小Z共同探索的经历" aria-live="polite">${run.messages.map((message) => renderMessage(message)).join('')}${pending ? renderMessage(pending, true) : ''}${busy ? `<article class="pet-story__message pet-adventure__stream"><span>小Z</span><p>${esc(partial || phaseText[phase])}</p></article>` : ''}</div>
      ${view!.ending ? `<section class="pet-story__record"><span class="pet-story__eyebrow">这一夜，留在了风铃镇</span><h2>${esc(view!.ending.title)}</h2><div class="pet-story__actions">${button('重新出发', 'restart', locked || runs.length >= ADVENTURE_RUN_LIMIT)}${button('回看其他旅途', 'saves', locked)}</div></section>` : ''}`}
      </div>
      ${run ? `<footer class="pet-story__footer">${!run.world.ending ? `<div class="pet-story__choices" aria-label="可以这样开口">${view!.suggestions.slice(0, 2).map((text) => `<button type="button" class="pet-ui-pill-action" data-adventure-suggestion="${esc(text)}"${locked || !!pending || readiness.status !== 'ready' ? ' disabled' : ''}>${esc(text)}</button>`).join('')}${button('听听小Z的主意', 'advice', locked || !!pending || readiness.status !== 'ready')}</div>` : ''}
      ${readiness.status !== 'ready' ? `<div class="pet-story__readiness"><span>${esc(readiness.message || '配置 AI 后，就可以和小Z一起探索。')}</span>${button('配置 AI', 'configure')}</div>` : ''}
      <form data-adventure-form class="pet-story__composer pet-ui-composer-surface"><label class="pet-story__input-label" for="pet-adventure-input">对小Z说话或提出行动</label><textarea id="pet-adventure-input" data-adventure-field="draft" class="pet-ui-borderless-textarea" maxlength="2000" rows="2" placeholder="问问她、说说你的办法，或者一起作个决定…"${pending ? ' disabled' : ''}>${esc(draft)}</textarea><div class="pet-story__actions">${busy ? button('停止', 'stop') : `<button type="submit" data-adventure-send class="pet-ui-button pet-ui-button--primary"${locked || !!pending || readiness.status !== 'ready' || !draft.trim() ? ' disabled' : ''}>发送</button>`}</div></form><div class="pet-adventure__footer-links">${button('旅途存档', 'saves', locked)}<span>${saveError ? '尚未保存' : '进度保存在本机'}</span></div></footer>` : ''}
      ${deleteId ? `<div class="pet-ui-modal pet-story__modal"><div class="pet-ui-modal__scrim"></div><section class="pet-ui-dialog" role="dialog" aria-modal="true" aria-labelledby="adventure-delete-title"><h2 id="adventure-delete-title">删除这段旅途？</h2><p>这段旅途的对话、笔记和进度会一并删除。</p><div class="pet-story__actions">${button('取消', 'delete-cancel')}${button('删除旅途', 'delete-confirm', locked)}</div></section></div>` : ''}
    </section>`;
    const scroll = host.querySelector<HTMLElement>('[data-adventure-scroll]');
    if (scroll) scroll.scrollTop = atEnd ? scroll.scrollHeight : scrollTop;
    if (focused) {
      const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-adventure-field="${focused}"]`);
      if (field && !field.disabled) { field.focus(); if (selection != null) field.setSelectionRange(selection, selection); }
    }
    if (deleteId) host.querySelector<HTMLButtonElement>('[data-adventure-action="delete-cancel"]')?.focus();
  }

  async function submit(text?: string) {
    const run = current();
    const content = (text ?? draft).trim();
    if (!run || busy || saveError || loadError || disposed || !content || options.getReadiness().status !== 'ready') return;
    if (run.messages.length > ADVENTURE_MESSAGE_LIMIT - 5) { notice = '这份旅途的对话容量已满，可以回看或重新出发。'; render(); return; }
    pending ??= { id: crypto.randomUUID(), role: 'user', kind: 'dialogue', text: content };
    const user = pending;
    busy = true; partial = ''; phase = 'planner'; notice = ''; draft = '';
    const revision = ++epoch;
    const controller = new AbortController(); abort = controller;
    render();
    try {
      if (!await options.prepareSubmission()) throw new Error('not-ready');
      if (revision !== epoch || disposed) return;
      const result = await runAdventureTurn({
        world: run.world, messages: run.messages, input: user.text, address: run.address, notes: run.notes,
        runId: run.id, suiteId: options.suiteId, createResponder: options.createResponder, signal: controller.signal,
        onPhase(next) { if (revision === epoch && !disposed) { phase = next; render(); } },
        onText(text) { if (revision === epoch && !disposed) { partial = text; render(); } },
        onFeedback(event) { if (revision === epoch && !disposed) options.onFeedback(event); },
      });
      if (revision !== epoch || disposed || controller.signal.aborted) return;
      update({ ...run, world: result.world, messages: [...run.messages, user, ...result.messages], updatedAt: new Date().toISOString() });
      pending = undefined;
      if (result.emotion) options.onAuthoredEmotion(run.id, result.emotion);
    } catch {
      if (revision === epoch && !disposed) {
        controller.abort(); options.onInterrupt();
        notice = '这一轮没有完成，地点、物品和进度都停在上一轮。可以重试，或修改你的提议。';
      }
    } finally {
      if (revision === epoch && !disposed) { busy = false; abort = undefined; partial = ''; render(); }
    }
  }
  function onInput(event: Event) {
    const input = event.target;
    if (!(input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement)) return;
    if (input.dataset.adventureField === 'address') address = input.value;
    if (input.dataset.adventureField === 'notes') notesDraft = input.value;
    if (input.dataset.adventureField === 'draft') {
      draft = input.value;
      const send = host?.querySelector<HTMLButtonElement>('[data-adventure-send]');
      if (send) send.disabled = busy || loadError || saveError || !!pending || !draft.trim() || options.getReadiness().status !== 'ready';
    }
  }
  function onSubmit(event: Event) { event.preventDefault(); void submit(); }
  function onKey(event: KeyboardEvent) {
    if (deleteId && event.key === 'Escape') { deleteId = undefined; render(); return; }
    if (deleteId && event.key === 'Tab') {
      const list = [...host!.querySelectorAll<HTMLButtonElement>('[role="dialog"] button:not(:disabled)')];
      if (list.length) { event.preventDefault(); const index = list.indexOf(host!.ownerDocument.activeElement as HTMLButtonElement); list[(index + (event.shiftKey ? -1 : 1) + list.length) % list.length].focus(); }
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229
      && event.target instanceof HTMLTextAreaElement && event.target.dataset.adventureField === 'draft') { event.preventDefault(); void submit(); }
  }
  function onClick(event: Event) {
    const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null;
    if (!target || target.disabled || target.type === 'submit') return;
    const action = target.dataset.adventureAction;
    if (action === 'exit') { leave(); return; }
    if (action === 'stop') { stop(); notice = '已停止。这一轮尚未改变旅途，可以重试或修改提议。'; render(); return; }
    if (action === 'configure') { options.onConfigure(); return; }
    if (action === 'reload') { read(); render(); return; }
    if (action === 'save') { save(runs); render(); return; }
    if (action === 'reload-ask') { reloadConfirm = true; render(); return; }
    if (action === 'reload-cancel') { reloadConfirm = false; render(); return; }
    if (action === 'reload-latest' && reloadConfirm) { read(); if (!loadError) { pending = undefined; draft = ''; notesDraft = undefined; } render(); return; }
    if (action === 'delete-cancel') { deleteId = undefined; render(); return; }
    if (busy || saveError || loadError) return;
    if (action === 'retry' && pending) { void submit(pending.text); return; }
    if (action === 'edit-pending' && pending) { draft = pending.text; pending = undefined; notice = ''; render(); host?.querySelector<HTMLElement>('[data-adventure-field="draft"]')?.focus(); return; }
    if (action === 'library') { stop(); open = false; options.onLibrary(); return; }
    if (action === 'advice') { void submit('你觉得下一步怎么做？先和我商量，还不用行动。'); return; }
    if (target.dataset.adventureSuggestion) { void submit(target.dataset.adventureSuggestion); return; }
    if (target.dataset.adventureResume) { currentId = target.dataset.adventureResume; draft = ''; notesDraft = undefined; diary = false; pending = undefined; notice = ''; }
    if (target.dataset.adventureDelete) deleteId = target.dataset.adventureDelete;
    if (action === 'delete-confirm') { save(runs.filter((run) => run.id !== deleteId)); if (currentId === deleteId) currentId = undefined; deleteId = undefined; }
    if (action === 'start' || action === 'restart') {
      if (runs.length >= ADVENTURE_RUN_LIMIT) return;
      const run = createAdventureRun(options.suiteId, action === 'restart' ? current()?.address ?? address : address);
      save([...runs, run]); currentId = run.id; pending = undefined; draft = ''; diary = false; notesDraft = undefined;
      options.onAuthoredEmotion(run.id, 'confused');
    }
    if (action === 'saves') { currentId = undefined; pending = undefined; draft = ''; notesDraft = undefined; diary = false; notice = ''; }
    if (action === 'diary') diary = !diary;
    const run = current();
    if (run && (action === 'notes-save' || action === 'notes-clear')) {
      update({ ...run, notes: action === 'notes-clear' ? '' : notesDraft ?? run.notes, updatedAt: new Date().toISOString() });
      notesDraft = undefined;
    }
    render();
    if (action === 'diary' && diary) host?.querySelector<HTMLElement>('.pet-adventure__diary')?.scrollIntoView?.({ block: 'start' });
  }
  function unbind() { host?.removeEventListener('input', onInput); host?.removeEventListener('submit', onSubmit); host?.removeEventListener('keydown', onKey); host?.removeEventListener('click', onClick); }
  read();
  return {
    isOpen: () => open, isBusy: () => busy,
    open() { if (!disposed) { open = true; options.onModeChange(); } },
    close: leave,
    bind(element: HTMLElement | null) {
      if (!element) { unbind(); host = undefined; return; }
      if (element !== host) { unbind(); host = element; host.addEventListener('input', onInput); host.addEventListener('submit', onSubmit); host.addEventListener('keydown', onKey); host.addEventListener('click', onClick); }
      render();
    },
    dispose() { stop(); disposed = true; unbind(); host = undefined; },
  };
}
