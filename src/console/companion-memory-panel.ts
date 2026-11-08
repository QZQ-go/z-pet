import { COMPANION_MEMORY_LIMIT, createTauriCompanionMemoryClient, isCompanionMemoryAvailable, type CompanionMemoryClient, type CompanionMemorySnapshot } from '../assistant/companion-memory';

/** Independent optimistic editor: persona autosaves never carry this draft. */
export function mountCompanionMemoryPanel(root: HTMLElement, suiteId: string, getSuiteId: () => string, suppliedClient?: CompanionMemoryClient | null, beforeEdit: () => boolean = () => true): () => void {
  const row = root.querySelector<HTMLElement>('[data-traits-field-row="memorySummary"]')!;
  const input = row.querySelector<HTMLTextAreaElement>('textarea')!;
  const read = row.querySelector<HTMLElement>('[data-traits-field-read]')!;
  const editor = row.querySelector<HTMLElement>('[data-traits-field-editor]')!;
  const trigger = row.querySelector<HTMLButtonElement>('[data-traits-edit-field]')!;
  const value = row.querySelector<HTMLElement>('[data-traits-read-value]')!;
  const status = row.querySelector<HTMLElement>('[data-memory-status]')!;
  const error = row.querySelector<HTMLElement>('[data-traits-field-error]')!;
  const clear = row.querySelector<HTMLButtonElement>('[data-memory-clear]')!;
  const undo = row.querySelector<HTMLButtonElement>('[data-memory-undo]')!;
  const latest = row.querySelector<HTMLButtonElement>('[data-memory-latest]')!;
  const conflict = row.querySelector<HTMLElement>('[data-memory-conflict]')!;
  const latestContent = row.querySelector<HTMLElement>('[data-memory-latest-content]')!;
  const useLatest = row.querySelector<HTMLButtonElement>('[data-memory-use-latest]')!;
  row.firstElementChild?.append(status, error);
  // Keep descriptive privacy help readable at the ordinary field width.
  const hint = row.querySelector<HTMLElement>('.pet-console-field__hint');
  if (hint) row.append(hint);
  const lifetime = new AbortController();
  const client = suppliedClient === undefined ? (isCompanionMemoryAvailable() ? createTauriCompanionMemoryClient() : null) : suppliedClient;
  let snapshot: CompanionMemorySnapshot | undefined;
  let newest: CompanionMemorySnapshot | undefined;
  let saving = false;
  let undoing = false;
  let dirty = false;
  let composing = false;
  let blocked = false;
  let editing = false;
  let loading = false;
  const current = () => !lifetime.signal.aborted && getSuiteId() === suiteId;
  const showError = (message = '') => { error.textContent = message; error.hidden = !message; };
  const sync = () => {
    read.hidden = editing;
    editor.hidden = !editing;
    row.dataset.traitsEditing = String(editing);
    trigger.setAttribute('aria-expanded', String(editing));
    trigger.disabled = !client || loading;
    input.disabled = !editing || !snapshot || loading || undoing;
    clear.disabled = !snapshot || saving || dirty || blocked || !snapshot.content;
    undo.disabled = !snapshot?.canUndo || saving || dirty || blocked;
    status.textContent = !client ? '桌面应用提供私人记忆管理' : loading ? '读取中…' : `${Array.from(input.value.replace(/\r\n?/gu, '\n')).length} / ${COMPANION_MEMORY_LIMIT} 字${saving ? ' · 保存中…' : dirty ? ' · 草稿未保存' : snapshot ? ' · 已保存' : ''}`;
    if (snapshot) {
      value.textContent = snapshot.content || '添加记忆 / 偏好';
      value.classList.toggle('pet-console-traits-read__value--empty', !snapshot.content);
    }
  };
  const accept = (next: CompanionMemorySnapshot) => {
    if (next.suiteId !== suiteId) throw new Error('私人记忆归属不匹配');
    snapshot = next;
    input.value = next.content;
    dirty = false;
    blocked = false;
    latest.hidden = true;
    conflict.hidden = true;
    showError();
    sync();
  };
  const load = async () => {
    if (!client || loading) return;
    loading = true; sync();
    try { const next = await client.read({ suiteId }); if (current()) accept(next); }
    catch { if (current()) { showError('私人记忆读取失败，请重新打开此页面重试。'); } }
    finally { if (current()) { loading = false; sync(); } }
  };
  const fail = () => {
    blocked = true;
    dirty = true;
    latest.hidden = false;
    showError('内容已更新或保存失败，草稿已保留。请查看最新内容后处理；按 Escape 放弃草稿。');
  };
  const save = async () => {
    if (!client || !snapshot || saving || blocked || composing || !dirty) return;
    const body = input.value.replace(/\r\n?/gu, '\n');
    if (Array.from(body).length > COMPANION_MEMORY_LIMIT) { showError(`记忆最多 ${COMPANION_MEMORY_LIMIT} 字，草稿已保留。`); sync(); return; }
    saving = true; showError(); sync();
    try {
      const next = await client.write({ suiteId, content: body, expectedRevision: snapshot.revision });
      if (!current()) return;
      snapshot = next;
      // Preserve keystrokes made while this write was in flight; serialize the next write.
      dirty = input.value.replace(/\r\n?/gu, '\n') !== body;
      if (!dirty) accept(next);
    } catch { if (current()) fail(); }
    finally { if (current()) { saving = false; sync(); if (dirty && !blocked) void save(); } }
  };
  const on = <K extends keyof HTMLElementEventMap>(node: HTMLElement, name: K, fn: (event: HTMLElementEventMap[K]) => void) => node.addEventListener(name, fn as EventListener, { signal: lifetime.signal });
  on(trigger, 'click', () => {
    if (!snapshot || !beforeEdit()) return;
    void (dirty || saving ? Promise.resolve() : load()).then(() => {
      if (!current()) return;
      editing = true; sync(); input.focus();
    });
  });
  on(input, 'input', () => { dirty = true; sync(); if (!composing) void save(); });
  on(input, 'compositionstart', () => { composing = true; });
  on(input, 'compositionend', () => { composing = false; dirty = true; void save(); });
  on(input, 'keydown', (event) => {
    if (event.isComposing || composing) return;
    if (event.key === 'Escape' && !saving) {
      event.preventDefault();
      if (blocked) { blocked = false; dirty = false; void load(); }
      else if (snapshot) accept(snapshot);
      editing = false; sync(); trigger.focus();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !saving && !dirty) {
      event.preventDefault(); editing = false; sync(); trigger.focus();
    }
  });
  on(row, 'focusout', (event) => { if (event.target === input && !row.contains(event.relatedTarget as Node) && !dirty && !saving) { editing = false; sync(); } });
  on(clear, 'click', () => { input.value = ''; dirty = true; void save(); });
  on(undo, 'click', () => {
    if (!client || !snapshot?.lastChangeId || saving) return;
    saving = true; undoing = true; sync();
    void client.undo({ suiteId, expectedRevision: snapshot.revision, lastChangeId: snapshot.lastChangeId })
      .then(next => { if (current()) accept(next); }).catch(() => { if (current()) fail(); })
      .finally(() => { if (current()) { saving = false; undoing = false; sync(); } });
  });
  on(latest, 'click', () => {
    if (!client) return;
    void client.read({ suiteId }).then(next => { if (!current()) return; newest = next; latestContent.textContent = next.content || '（空记忆）'; conflict.hidden = false; })
      .catch(() => { if (current()) showError('最新内容读取失败，草稿已保留。'); });
  });
  on(useLatest, 'click', () => { if (newest) accept(newest); });
  root.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-traits-edit-field]') && !row.contains(event.target) && !dirty && !saving) { editing = false; sync(); }
    if ((!dirty && !saving && !composing) || !(event.target instanceof Element)) return;
    if (!event.target.closest('[data-console-nav], [data-console-current-suite], [data-traits-edit-field]') || row.contains(event.target)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    showError('请先处理未保存的记忆草稿，或按 Escape 放弃。');
    editing = true; sync(); input.focus();
  }, { capture: true, signal: lifetime.signal });
  sync(); void load();
  return () => lifetime.abort();
}
