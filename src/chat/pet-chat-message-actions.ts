import { escapeHtml } from './chat-html';

type MessageActionIcon = 'copy' | 'edit' | 'retry' | 'fork' | 'check' | 'error';

export function renderMessageActionIcon(icon: MessageActionIcon): string {
  const paths: Record<MessageActionIcon, string> = {
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    edit: '<path d="m15 4 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14Z"/>',
    retry: '<path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1"/>',
    fork: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M6 7v10m0-4h5a7 7 0 0 0 7-6"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.1"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[icon]}</svg>`;
}

export function renderMessageAction(label: string, icon: MessageActionIcon, attributes: string, disabled = false): string {
  return `<button class="pet-ui-pill-action pet-chat-message__action" type="button" aria-label="${escapeHtml(label)}" ${attributes}${disabled ? ' disabled' : ''}>${renderMessageActionIcon(icon)}<span class="pet-chat-message__action-tooltip" aria-hidden="true">${escapeHtml(label)}</span><span class="pet-chat-message__action-status" role="status"></span></button>`;
}

export async function writeClipboardText(text: string, ownerDocument: Document): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Some WebViews reject the async API but still allow a user-initiated copy.
  }
  const previousFocus = ownerDocument.activeElement;
  const selection = ownerDocument.getSelection();
  const ranges = selection ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index).cloneRange()) : [];
  const input = ownerDocument.createElement('textarea');
  input.value = text;
  input.setAttribute('aria-hidden', 'true');
  input.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  ownerDocument.body.append(input);
  try {
    input.select();
    if (!ownerDocument.execCommand?.('copy')) throw new Error('Clipboard unavailable');
  } finally {
    input.remove();
    if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
    selection?.removeAllRanges();
    ranges.forEach((range) => selection?.addRange(range));
  }
}

export function createMessageCopyFeedback() {
  const timers = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>();
  let disposed = false;
  return {
    async copy(button: HTMLButtonElement, text: string): Promise<void> {
      if (button.dataset.copyState || disposed) return;
      const label = button.getAttribute('aria-label') ?? '复制';
      const originalHtml = button.innerHTML;
      button.dataset.copyState = 'pending';
      button.setAttribute('aria-busy', 'true');
      let copied = false;
      try { await writeClipboardText(text, button.ownerDocument); copied = true; } catch { /* Visible recovery below. */ }
      if (disposed) return;
      button.removeAttribute('aria-busy');
      button.dataset.copyState = copied ? 'success' : 'error';
      const feedback = copied ? '已复制' : '复制失败，请选中文字复制';
      button.setAttribute('aria-label', feedback);
      const svg = button.querySelector('svg');
      if (svg) svg.outerHTML = renderMessageActionIcon(copied ? 'check' : 'error');
      const tooltip = button.querySelector('.pet-chat-message__action-tooltip');
      const status = button.querySelector('[role="status"]');
      if (tooltip) tooltip.textContent = feedback;
      if (status) status.textContent = feedback;
      timers.set(button, setTimeout(() => {
        button.innerHTML = originalHtml;
        button.setAttribute('aria-label', label);
        delete button.dataset.copyState;
        timers.delete(button);
      }, copied ? 2000 : 4000));
    },
    dispose(): void {
      disposed = true;
      timers.forEach(clearTimeout);
      timers.clear();
    },
  };
}
