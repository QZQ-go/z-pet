import { escapeHtml as esc } from '../../chat/chat-html';
import type { PetStoryControllerOptions } from '../pet-story-controller';
import { ADVENTURE_TITLE, getAdventureView } from './world';
import { runAdventureTurn } from './turn';
import { ADVENTURE_MESSAGE_LIMIT, ADVENTURE_RUN_LIMIT, createAdventureRun, createAdventureStore, reopenAdventureRun, type AdventureRun } from './store';
import type { AdventureAction, AdventureMessage, AdventurePurpose } from './types';
import { ADVENTURE_ARRIVAL, getAdventureVisuals, type AdventureVisual } from './visuals';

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
  let narrowPanel: 'scene' | 'chat' = 'scene';
  let renderedRunId: string | undefined;
  const openEvents = new Map<string, boolean>();
  const scrollPositions = new Map<string, { top: number; atEnd: boolean }>();
  let followChat = false;
  let showLatestScene = false;
  let unreadScene = false;
  let pendingAction: AdventureAction | undefined;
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
  let enlargedArt: AdventureVisual | undefined;
  let artReturnKey: string | undefined;
  const failedArt = new Set<string>();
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
    if (saveError) { render(); return; }
    stop(); open = false; deleteId = undefined; closeArt(false);
    if (pending) { draft = pending.text; pending = undefined; pendingAction = undefined; }
    options.onModeChange();
  }
  function renderMessage(message: AdventureMessage, temporary = false) {
    const speaker = message.role === 'user' ? '你' : message.speaker ?? (message.kind === 'observation' ? '见闻' : '小Z');
    return `<article class="pet-story__message pet-story__message--${message.role} pet-adventure__message--${message.kind}"${temporary ? ' data-adventure-pending' : ''}><span>${esc(speaker)}</span><p>${esc(message.text)}</p></article>`;
  }
  function artImage(item: AdventureVisual, large = false) {
    return item.src && !failedArt.has(item.key)
      ? `<img src="${esc(item.src)}" alt="${esc(item.description)}" data-adventure-art-image="${item.key}" decoding="async"${large ? '' : ' loading="lazy"'} />`
      : '<span class="pet-adventure__art-unavailable">插画暂时未能载入，故事仍可继续阅读。</span>';
  }
  function renderArt(item: AdventureVisual, variant: 'scene' | 'portrait' | 'tile' | 'moment' = 'tile') {
    if (!item.src || failedArt.has(item.key)) return '';
    return `<figure class="pet-adventure__art pet-adventure__art--${variant}"><button type="button" class="pet-adventure__art-button" data-adventure-art="${item.key}" aria-label="${esc(item.title)}，放大查看">${artImage(item)}<span class="pet-adventure__art-expand" aria-hidden="true">放大</span></button><figcaption>${esc(item.title)}</figcaption></figure>`;
  }
  function closeArt(restoreFocus = true) {
    const dialog = host?.querySelector<HTMLDialogElement>('[data-adventure-art-dialog]');
    enlargedArt = undefined;
    if (dialog?.open && typeof dialog.close === 'function') dialog.close();
    dialog?.remove();
    const background = host?.querySelector<HTMLElement>('.pet-adventure');
    if (background) background.inert = false;
    if (restoreFocus && artReturnKey) [...host?.querySelectorAll<HTMLButtonElement>('[data-adventure-art]') ?? []]
      .find((element) => element.dataset.adventureArt === artReturnKey)?.focus({ preventScroll: true });
    artReturnKey = undefined;
  }
  function openArtDialog() {
    const dialog = host?.querySelector<HTMLDialogElement>('[data-adventure-art-dialog]');
    if (!dialog || !enlargedArt) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    const background = host?.querySelector<HTMLElement>('.pet-adventure');
    if (background) background.inert = true;
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); closeArt(); });
    dialog.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }
  function renderLanding(locked: boolean, ready: boolean) {
    const sorted = [...runs].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    const departure = `<section class="pet-adventure__departure" aria-label="开始新的旅途">
        ${ADVENTURE_ARRIVAL.src ? `<img class="pet-adventure__opening-art" src="${esc(ADVENTURE_ARRIVAL.src)}" alt="${esc(ADVENTURE_ARRIVAL.description)}" />` : ''}
        <div class="pet-adventure__departure-body"><span class="pet-story__eyebrow">一段新的共同经历</span><h2>接通小Z，出发吧</h2>
        <p>风铃镇的天快黑了，小Z只有三枚铜币。先找个落脚的地方，再一起看看，那些还亮着的窗里住着怎样的人。</p>
        <label class="pet-story__address">小Z怎么称呼你<input class="pet-ui-text-input" data-adventure-field="address" maxlength="24" value="${esc(address)}" /></label>
        ${button('接通小Z', 'start', locked || runs.length >= ADVENTURE_RUN_LIMIT, !runs.length)}
        ${!ready ? '<p class="pet-story__muted pet-adventure__setup-note">可以先读开场，探索时需要配置 AI。</p>' : ''}</div>
      </section>`;
    const saves = `<section class="pet-story__saves pet-adventure__saves" aria-label="旅途存档"><header><h2>继续旅途</h2><span class="pet-story__muted">${runs.length ? `${runs.length} / ${ADVENTURE_RUN_LIMIT}` : '存档在本机保留'}</span></header>
        ${sorted.length ? sorted.map((item, index) => `<div class="pet-story__save${index === 0 ? ' pet-adventure__save--latest' : ''}"><button type="button" class="pet-ui-button pet-ui-button--ghost" data-adventure-resume="${esc(item.id)}"${locked ? ' disabled' : ''}>
          <span class="pet-adventure__save-heading"><strong>${esc(item.world.ending?.title ?? getAdventureView(item.world).locationLabel)}</strong><span class="pet-adventure__save-state">${item.world.ending ? '已完成' : '进行中'}</span></span>
          <small>${esc(new Date(item.updatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} · ${esc(item.address)}</small>
          <span class="pet-adventure__save-link">${item.world.ending ? '回看这段旅途' : index === 0 ? '继续最近的旅途' : '继续旅途'} <span aria-hidden="true">→</span></span>
        </button><button type="button" class="pet-ui-button pet-ui-button--ghost" data-adventure-delete="${esc(item.id)}" aria-label="删除${esc(item.world.ending?.title ?? getAdventureView(item.world).locationLabel)}的旅途"${locked ? ' disabled' : ''}>删除</button></div>`).join('')
        : '<div class="pet-adventure__saves-empty"><h3>第一段旅途，等你出发</h3><p>接通小Z后会自动保存，下次从这里继续。</p></div>'}
        ${runs.length >= ADVENTURE_RUN_LIMIT ? '<p class="pet-story__muted">存档已满。删除不需要的旅途后可以重新出发。</p>' : ''}
      </section>`;
    // Match keyboard order to the first task: resume an existing journey, or start one.
    return `<div class="pet-story__body pet-adventure__landing" data-adventure-scroll="saves">${runs.length ? saves + departure : departure + saves}</div>`;
  }
  function render() {
    if (!host || disposed) return;
    const active = host.ownerDocument.activeElement as HTMLElement | null;
    const focused = active?.dataset.adventureField;
    const focusAttribute = active && ['data-adventure-action', 'data-adventure-control', 'data-adventure-suggestion', 'data-adventure-resume', 'data-adventure-delete', 'data-adventure-art'].find((name) => active.hasAttribute(name));
    const focusValue = focusAttribute ? active!.getAttribute(focusAttribute) : undefined;
    const run = current();
    const sameRun = renderedRunId === run?.id;
    if (!sameRun) { scrollPositions.clear(); openEvents.clear(); unreadScene = false; closeArt(false); }
    renderedRunId = run?.id;
    if (sameRun) for (const detail of host.querySelectorAll<HTMLDetailsElement>('[data-adventure-event]')) {
      openEvents.set(detail.dataset.adventureEvent!, detail.open);
    }
    const selection = (host.ownerDocument.activeElement as HTMLTextAreaElement | null)?.selectionStart;
    for (const element of host.querySelectorAll<HTMLElement>('[data-adventure-scroll]')) {
      if (sameRun && element.clientHeight) scrollPositions.set(element.dataset.adventureScroll!, { top: element.scrollTop, atEnd: element.scrollHeight - element.clientHeight - element.scrollTop < 80 });
    }
    if (followChat) { scrollPositions.set('chat', { top: 0, atEnd: true }); followChat = false; }
    if (showLatestScene) { scrollPositions.set('scene', { top: 0, atEnd: false }); showLatestScene = false; }
    const view = run && getAdventureView(run.world);
    const visuals = run && getAdventureVisuals(run.world);
    if (enlargedArt && visuals) enlargedArt = [visuals.scene, ...visuals.characters, ...visuals.items, ...visuals.discoveries, ...visuals.memories]
      .find((item) => item.key === enlargedArt!.key);
    const locked = busy || loadError || saveError;
    const readiness = options.getReadiness();
    const events = run?.messages.filter((message) => message.kind === 'observation' || message.kind === 'npc') ?? [];
    const lastObservation = events.map((message) => message.kind).lastIndexOf('observation');
    const recent = events.slice(lastObservation < 0 ? 0 : lastObservation);
    const controlsLocked = locked || !!pending || readiness.status !== 'ready';
    const preparation = view?.controls.find((control) => control.id === 'prepare-night');
    const progressControls = view?.controls.filter((control) => control.id !== 'prepare-night') ?? [];
    host.innerHTML = `<section class="pet-story pet-adventure" data-panel="${narrowPanel}" aria-label="小Z的异世界旅途">
      <header class="pet-story__header"><div><span class="pet-story__eyebrow">第二篇 · 共同探索</span><h1>${esc(ADVENTURE_TITLE)}</h1></div><nav class="pet-story__actions" aria-label="旅途导航">${run ? button('旅途存档', 'saves', locked) : ''}${button('故事书', 'library', busy || saveError)}</nav></header>
      ${run ? `<div class="pet-adventure__status"><div><div class="pet-adventure__where"><strong>${esc(view!.locationLabel)}</strong><span>${esc(view!.phaseLabel)}</span></div><span class="pet-adventure__objective">${esc(view!.objective)}</span></div><div class="pet-adventure__pocket"><span>${view!.coins} 枚铜币</span>${busy ? button('停止', 'stop-scene') : ''}</div></div>` : ''}
      <div class="pet-story__notice" role="status">${notice ? `<span>${esc(notice)}</span>${loadError ? button('重试读取', 'reload') : saveError ? (saveConflict ? (reloadConfirm ? button('放弃本窗口变化并读取', 'reload-latest') + button('取消', 'reload-cancel') : button('读取最新存档', 'reload-ask')) : button('重试保存', 'save')) : pending && !busy ? button('重试这一轮', 'retry') + button('修改提议', 'edit-pending') : ''}` : ''}</div>
      ${!run ? renderLanding(locked, readiness.status === 'ready') : `
      <div class="pet-adventure__tabs" role="group" aria-label="阅读区域"><button type="button" class="pet-ui-button pet-ui-button--ghost" data-adventure-action="panel-scene" aria-pressed="${narrowPanel === 'scene'}">${unreadScene ? '场景与手记 · 新见闻' : '场景与手记'}</button><button type="button" class="pet-ui-button pet-ui-button--ghost" data-adventure-action="panel-chat" aria-pressed="${narrowPanel === 'chat'}">与小Z聊天</button></div>
      <div class="pet-adventure__columns">
      <section class="pet-adventure__scene-panel" aria-label="场景与见闻">
        <header class="pet-adventure__panel-header"><div class="pet-adventure__reading-tabs" role="group" aria-label="阅读内容"><button type="button" data-adventure-action="scene" aria-pressed="${!diary}">${unreadScene ? '当前场景 · 新见闻' : '当前场景'}</button><button type="button" data-adventure-action="diary" aria-pressed="${diary}">旅途手记</button></div></header>
        <div class="pet-adventure__scene-scroll" data-adventure-scroll="${diary ? 'diary' : 'scene'}">
        ${diary ? `<section class="pet-adventure__diary" aria-label="旅途手记"><h2>我们走到这里</h2><p>${view!.map.map((place) => `${place.current ? '● ' : place.visited ? '✓ ' : ''}${esc(place.label)}`).join('　·　')}</p>
          ${visuals!.characters.length ? `<h2>遇见的人</h2><div class="pet-adventure__art-grid" aria-label="遇见的人">${visuals!.characters.map((item) => renderArt(item, 'portrait')).join('')}</div>` : ''}
          <h2>小Z的口袋</h2><p>${view!.coins} 枚铜币${view!.inventory.length ? ` · ${view!.inventory.map(esc).join('、')}` : ''}</p><div class="pet-adventure__art-grid" aria-label="现在持有的物品">${visuals!.items.map((item) => renderArt(item)).join('')}</div>
          ${visuals!.discoveries.length ? `<h2>观察过的细节</h2><div class="pet-adventure__art-grid" aria-label="观察过的细节">${visuals!.discoveries.map((item) => renderArt(item)).join('')}</div>` : ''}
          ${visuals!.memories.length ? `<h2>这一夜的画面</h2><p>记下已经发生的片刻，随时可以回看。</p><div class="pet-adventure__art-grid pet-adventure__art-grid--memories" aria-label="这一夜的画面">${visuals!.memories.map((item) => renderArt(item)).join('')}</div>` : ''}
          <h2>已确认与有来源的线索</h2><ul>${view!.knownFacts.map((fact) => `<li>${esc(fact)}</li>`).join('')}</ul><label for="adventure-notes">我们的补充笔记</label><textarea id="adventure-notes" data-adventure-field="notes" class="pet-ui-textarea" maxlength="2000" rows="3" placeholder="想记下的猜测、约定或下一步…">${esc(notesDraft ?? run.notes)}</textarea><div class="pet-story__actions">${button('保存笔记', 'notes-save', locked)}${button('清空笔记', 'notes-clear', locked)}</div><p class="pet-story__muted">笔记帮助小Z理解你的想法；物品与经历以实际行动为准。</p></section>
          <h2>旅途事件与人物原话</h2><p class="pet-story__muted">人物原话保留当时的说法；当前地点、物品与约定以场景状态为准。</p>
          ${[...events].reverse().map((message) => `<details class="pet-adventure__event" data-adventure-event="${esc(message.id)}"${openEvents.get(message.id) ? ' open' : ''}><summary>${esc(message.speaker ?? '见闻')} · ${esc(message.text.slice(0, 42))}${message.text.length > 42 ? '…' : ''}</summary><p>${esc(message.text)}</p></details>`).join('')}
          <details class="pet-adventure__event" data-adventure-event="opening"${openEvents.get('opening') ? ' open' : ''}><summary>最初的接通</summary><p>${esc(run.messages[0].text)}</p></details>` : `
          ${events.length ? `<div class="pet-story__messages" aria-label="最近发生的事">${recent.map((message) => renderMessage(message)).join('')}</div>` : `<details class="pet-adventure__event" data-adventure-event="opening"${openEvents.get('opening') !== false ? ' open' : ''}><summary>最初的接通</summary><p>${esc(run.messages[0].text)}</p></details>`}
          ${renderArt(visuals!.moment ?? visuals!.scene, visuals!.moment ? 'moment' : 'scene')}
          <h2>眼前的景象</h2><p>${esc(view!.scene)}</p>
          ${visuals!.presentNpc && !run.world.ending && !run.world.flags.includes('night-prepared') ? `<div class="pet-adventure__present" aria-label="此刻在场的人">${renderArt(visuals!.presentNpc, 'portrait')}<div><strong>${esc(visuals!.presentNpc.title)}</strong><span>${esc(visuals!.presentNpc.description)}</span></div></div>` : ''}
          ${view!.pendingEvent ? `<section class="pet-adventure__pending"><h2>${esc(view!.pendingEvent.label)}</h2><p>${esc(view!.pendingEvent.description)}</p></section>` : ''}
          ${view!.ending ? `<section class="pet-story__record"><span class="pet-story__eyebrow">这一夜的纪念</span><h2>${esc(view!.ending.title)}</h2><p class="pet-story__muted">本篇到这里收尾。回到收尾前会另存一份旅途，保留这份结局和完整对话。</p><div class="pet-story__actions">${button('回到收尾前', 'reopen', locked || runs.length >= ADVENTURE_RUN_LIMIT)}${button('重新出发', 'restart', locked || runs.length >= ADVENTURE_RUN_LIMIT)}${button('回看其他旅途', 'saves', locked)}</div>${runs.length >= ADVENTURE_RUN_LIMIT ? '<p class="pet-story__muted">存档已满。可在旅途存档中删除不需要的记录，再继续探索。</p>' : ''}</section>` : ''}`}
        </div>
      </section>
      <section class="pet-adventure__chat-panel" aria-label="与小Z聊天">
        <header class="pet-adventure__panel-header"><h2>与小Z交谈</h2>${!run.world.ending ? button('听听小Z的主意', 'advice', controlsLocked) : '<span class="pet-story__muted">这一夜的回忆</span>'}</header>
        <div class="pet-story__body" data-adventure-scroll="chat"><div class="pet-story__messages" role="log" aria-label="与小Z的交谈" aria-live="polite">${run.messages.filter((message) => message.kind === 'dialogue').map((message) => renderMessage(message)).join('')}${!pending && !run.messages.some((message) => message.kind === 'dialogue') ? `<div class="pet-adventure__chat-empty"><h3>${readiness.status === 'ready' ? '小Z在等你的消息' : '先读一读眼前的故事'}</h3><p>${readiness.status === 'ready' ? '问问眼前的事，或一起决定下一步。' : '配置 AI 后，就能和她一起探索。'}</p></div>` : ''}${pending ? renderMessage(pending, true) : ''}${busy ? `<article class="pet-story__message pet-adventure__stream"><span>小Z</span><p>${esc(partial || phaseText[phase])}</p></article>` : ''}</div></div>
        <footer class="pet-story__footer">${!run.world.ending ? `<div class="pet-story__choices" aria-label="可以这样开口">${view!.suggestions.slice(0, 2).map((text) => `<button type="button" class="pet-ui-pill-action" data-adventure-suggestion="${esc(text)}"${locked || !!pending || readiness.status !== 'ready' ? ' disabled' : ''}>${esc(text)}</button>`).join('')}</div>` : ''}
      ${readiness.status !== 'ready' ? `<div class="pet-story__readiness"><span>${esc(readiness.message || '配置 AI 后，就可以和小Z一起探索。')}</span>${button('配置 AI', 'configure')}</div>` : ''}
      <form data-adventure-form class="pet-story__composer pet-ui-composer-surface"><label class="pet-story__input-label" for="pet-adventure-input">对小Z说话或提出行动</label><textarea id="pet-adventure-input" data-adventure-field="draft" class="pet-ui-borderless-textarea" maxlength="2000" rows="2" placeholder="和小Z说说你的想法…"${pending ? ' disabled' : ''}>${esc(draft)}</textarea><div class="pet-story__actions">${busy ? button('停止', 'stop') : `<button type="submit" data-adventure-send class="pet-ui-button pet-ui-button--primary"${locked || !!pending || readiness.status !== 'ready' || !draft.trim() ? ' disabled' : ''}>发送</button>`}</div></form><div class="pet-adventure__footer-links">${preparation ? `<button type="button" class="pet-ui-button pet-ui-button--ghost" data-adventure-control="prepare-night" title="${esc(preparation.description ?? '')}"${controlsLocked ? ' disabled' : ''}>${esc(preparation.label)}</button>` : ''}<span>${saveError ? '尚未保存' : '自动保存在本机'}</span></div></footer>
      </section></div>
      ${progressControls.length ? `<div class="pet-adventure__progress" aria-label="剧情推进操作">${progressControls.map((control) => `<div><button type="button" class="pet-ui-button pet-ui-button--${control.action.kind === 'wait' ? 'primary' : 'ghost'}" data-adventure-control="${esc(control.id)}"${controlsLocked ? ' disabled' : ''}>${esc(control.label)}</button>${control.description ? `<span>${esc(control.description)}</span>` : ''}</div>`).join('')}</div>` : ''}
      `}
      ${deleteId ? `<div class="pet-ui-modal pet-story__modal"><div class="pet-ui-modal__scrim"></div><section class="pet-ui-dialog" role="dialog" aria-modal="true" aria-labelledby="adventure-delete-title"><h2 id="adventure-delete-title">删除这段旅途？</h2><p>这段旅途的对话、笔记和进度会一并删除。</p><div class="pet-story__actions">${button('取消', 'delete-cancel')}${button('删除旅途', 'delete-confirm', locked)}</div></section></div>` : ''}
    </section>${enlargedArt ? `<dialog class="pet-adventure__art-dialog" data-adventure-art-dialog role="dialog" aria-modal="true" aria-labelledby="adventure-art-title" aria-describedby="adventure-art-description"><header><h2 id="adventure-art-title">${esc(enlargedArt.title)}</h2><button type="button" class="pet-ui-button pet-ui-button--ghost" data-adventure-action="art-close" aria-label="关闭插画">关闭</button></header><div class="pet-adventure__art-full">${artImage(enlargedArt, true)}</div><p id="adventure-art-description">${esc(enlargedArt.description)}</p></dialog>` : ''}`;
    for (const element of host.querySelectorAll<HTMLElement>('[data-adventure-scroll]')) {
      const position = scrollPositions.get(element.dataset.adventureScroll!);
      element.scrollTop = element.dataset.adventureScroll === 'chat' && (!position || position.atEnd) ? element.scrollHeight : position?.top ?? 0;
    }
    if (focused) {
      const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-adventure-field="${focused}"]`);
      if (field && !field.disabled) { field.focus(); if (selection != null) field.setSelectionRange(selection, selection); }
    }
    if (!focused && focusAttribute) {
      [...host.querySelectorAll<HTMLButtonElement>(`button[${focusAttribute}]`)]
        .find((element) => element.getAttribute(focusAttribute) === focusValue && !element.disabled)?.focus({ preventScroll: true });
    }
    if (deleteId) host.querySelector<HTMLButtonElement>('[data-adventure-action="delete-cancel"]')?.focus();
    if (enlargedArt) openArtDialog();
  }

  async function submit(text?: string, action?: AdventureAction) {
    const run = current();
    const content = (text ?? draft).trim();
    if (!run || busy || saveError || loadError || disposed || !content || options.getReadiness().status !== 'ready') return;
    if (run.messages.length > ADVENTURE_MESSAGE_LIMIT - 5) { notice = '这份旅途的对话容量已满，可以回看或重新出发。'; render(); return; }
    if (!pending) pendingAction = action;
    pending ??= { id: crypto.randomUUID(), role: 'user', kind: 'dialogue', text: content };
    const user = pending;
    busy = true; partial = ''; phase = pendingAction ? 'companion' : 'planner'; notice = ''; if (!pendingAction) draft = '';
    followChat = true;
    const revision = ++epoch;
    const controller = new AbortController(); abort = controller;
    render();
    try {
      if (!await options.prepareSubmission()) throw new Error('not-ready');
      if (revision !== epoch || disposed) return;
      const result = await runAdventureTurn({
        world: run.world, messages: run.messages, input: user.text, action: pendingAction, address: run.address, notes: run.notes,
        runId: run.id, suiteId: options.suiteId, createResponder: options.createResponder, signal: controller.signal,
        onPhase(next) { if (revision === epoch && !disposed) { phase = next; render(); } },
        onText(text) { if (revision === epoch && !disposed) { partial = text; render(); } },
        onFeedback(event) { if (revision === epoch && !disposed) options.onFeedback(event); },
      });
      if (revision !== epoch || disposed || controller.signal.aborted) return;
      update({ ...run, world: result.world, messages: [...run.messages, user, ...result.messages], updatedAt: new Date().toISOString() });
      pending = undefined; pendingAction = undefined;
      showLatestScene = result.messages.some((message) => message.kind === 'observation');
      if (showLatestScene) unreadScene = diary || narrowPanel === 'chat';
      if (result.world.ending) { narrowPanel = 'scene'; diary = false; unreadScene = false; }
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
  function onArtError(event: Event) {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.dataset.adventureArtImage) return;
    failedArt.add(image.dataset.adventureArtImage);
    const figure = image.closest<HTMLElement>('.pet-adventure__art');
    if (figure) figure.hidden = true;
    else image.outerHTML = '<span class="pet-adventure__art-unavailable">插画暂时未能载入，故事仍可继续阅读。</span>';
  }
  function cancelDelete() {
    const returnId = deleteId;
    deleteId = undefined;
    render();
    [...host?.querySelectorAll<HTMLButtonElement>('[data-adventure-delete]') ?? []]
      .find((element) => element.dataset.adventureDelete === returnId)?.focus({ preventScroll: true });
  }
  function onKey(event: KeyboardEvent) {
    if (enlargedArt) {
      if (event.key === 'Escape') { event.preventDefault(); closeArt(); }
      if (event.key === 'Tab') { event.preventDefault(); host?.querySelector<HTMLButtonElement>('[data-adventure-action="art-close"]')?.focus(); }
      return;
    }
    if (deleteId && event.key === 'Escape') { event.preventDefault(); cancelDelete(); return; }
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
    if (action === 'art-close') { closeArt(); return; }
    if (enlargedArt) return;
    if (target.dataset.adventureArt) {
      const run = current();
      if (!run) return;
      const visuals = getAdventureVisuals(run.world);
      enlargedArt = [visuals.scene, ...visuals.characters, ...visuals.items, ...visuals.discoveries, ...visuals.memories]
        .find((item) => item.key === target.dataset.adventureArt);
      if (enlargedArt) { artReturnKey = target.dataset.adventureArt; render(); }
      return;
    }
    if (action === 'stop' || action === 'stop-scene') { stop(); notice = '已停止。这一轮尚未改变旅途，可以重试或修改提议。'; render(); return; }
    if (action === 'configure') { options.onConfigure(); return; }
    if (action === 'reload') { read(); render(); return; }
    if (action === 'save') { save(runs); render(); return; }
    if (action === 'reload-ask') { reloadConfirm = true; render(); return; }
    if (action === 'reload-cancel') { reloadConfirm = false; render(); return; }
    if (action === 'reload-latest' && reloadConfirm) { read(); if (!loadError) { pending = undefined; draft = ''; notesDraft = undefined; } render(); return; }
    if (action === 'delete-cancel') { cancelDelete(); return; }
    if (action === 'panel-scene' || action === 'panel-chat') { narrowPanel = action === 'panel-scene' ? 'scene' : 'chat'; if (narrowPanel === 'scene' && !diary) unreadScene = false; render(); return; }
    if (action === 'diary' || action === 'scene') { diary = action === 'diary'; narrowPanel = 'scene'; if (!diary) unreadScene = false; render(); return; }
    if (busy || saveError || loadError) return;
    if (target.dataset.adventureControl) {
      const run = current();
      const control = run && getAdventureView(run.world).controls.find((item) => item.id === target.dataset.adventureControl);
      if (control && !pending) void submit(control.label, control.action);
      return;
    }
    if (action === 'retry' && pending) { void submit(pending.text); return; }
    if (action === 'edit-pending' && pending) { draft = pending.text; pending = undefined; pendingAction = undefined; notice = ''; render(); host?.querySelector<HTMLElement>('[data-adventure-field="draft"]')?.focus(); return; }
    if (action === 'library') { stop(); open = false; options.onLibrary(); return; }
    if (action === 'advice') { void submit('你觉得下一步怎么做？先和我商量，还不用行动。'); return; }
    if (target.dataset.adventureSuggestion) { void submit(target.dataset.adventureSuggestion); return; }
    if (target.dataset.adventureResume) { narrowPanel = 'scene'; currentId = target.dataset.adventureResume; draft = ''; notesDraft = undefined; diary = false; pending = undefined; notice = ''; }
    if (target.dataset.adventureDelete) deleteId = target.dataset.adventureDelete;
    if (action === 'delete-confirm') { save(runs.filter((run) => run.id !== deleteId)); if (currentId === deleteId) currentId = undefined; deleteId = undefined; }
    if (action === 'start' || action === 'restart') {
      if (runs.length >= ADVENTURE_RUN_LIMIT) return;
      const run = createAdventureRun(options.suiteId, action === 'restart' ? current()?.address ?? address : address);
      save([...runs, run]); currentId = run.id; pending = undefined; draft = ''; diary = false; notesDraft = undefined; narrowPanel = 'scene';
      options.onAuthoredEmotion(run.id, 'confused');
    }
    if (action === 'reopen') {
      const source = current();
      if (!source?.world.ending || pending || runs.length >= ADVENTURE_RUN_LIMIT) return;
      const run = reopenAdventureRun(source);
      save([...runs, run]); currentId = run.id; pendingAction = undefined; draft = ''; diary = false; notesDraft = undefined; narrowPanel = 'scene';
    }
    if (action === 'saves') { currentId = undefined; pending = undefined; draft = ''; notesDraft = undefined; diary = false; notice = ''; }
    const run = current();
    if (run && (action === 'notes-save' || action === 'notes-clear')) {
      update({ ...run, notes: action === 'notes-clear' ? '' : notesDraft ?? run.notes, updatedAt: new Date().toISOString() });
      notesDraft = undefined;
    }
    render();
  }
  function unbind() { closeArt(false); host?.removeEventListener('input', onInput); host?.removeEventListener('submit', onSubmit); host?.removeEventListener('keydown', onKey); host?.removeEventListener('click', onClick); host?.removeEventListener('error', onArtError, true); }
  read();
  return {
    isOpen: () => open, isBusy: () => busy, hasUnsavedChanges: () => saveError,
    open() { if (!disposed) { open = true; options.onModeChange(); } },
    close: leave,
    bind(element: HTMLElement | null) {
      if (!element) { unbind(); host = undefined; return; }
      if (element !== host) { unbind(); host = element; host.addEventListener('input', onInput); host.addEventListener('submit', onSubmit); host.addEventListener('keydown', onKey); host.addEventListener('click', onClick); host.addEventListener('error', onArtError, true); }
      render();
    },
    dispose() { stop(); disposed = true; unbind(); host = undefined; },
  };
}
