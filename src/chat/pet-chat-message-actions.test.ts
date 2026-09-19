// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMessageCopyFeedback, renderMessageAction } from './pet-chat-message-actions';

function mountCopyButton(): HTMLButtonElement {
  const container = document.createElement('div');
  container.innerHTML = renderMessageAction('复制', 'copy', 'data-copy-message="message-1"');
  document.body.append(container);
  return container.querySelector('button')!;
}

function deferredCopy() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('message copy feedback', () => {
  const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const execCommandDescriptor = Object.getOwnPropertyDescriptor(document, 'execCommand');

  function setClipboard(writeText?: (text: string) => Promise<void>): void {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: writeText ? { writeText } : undefined,
    });
  }

  function setExecCommand(execCommand?: (command: string) => boolean): void {
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    setClipboard();
    setExecCommand();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    document.body.replaceChildren();
    document.getSelection()?.removeAllRanges();
    if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    else Reflect.deleteProperty(navigator, 'clipboard');
    if (execCommandDescriptor) Object.defineProperty(document, 'execCommand', execCommandDescriptor);
    else Reflect.deleteProperty(document, 'execCommand');
  });

  it('reports success only after the clipboard write succeeds and restores the action after two seconds', async () => {
    const clipboard = deferredCopy();
    const writeText = vi.fn(() => clipboard.promise);
    setClipboard(writeText);
    const button = mountCopyButton();
    const originalHtml = button.innerHTML;
    const feedback = createMessageCopyFeedback();

    const copying = feedback.copy(button, '消息正文');

    expect(writeText).toHaveBeenCalledWith('消息正文');
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('复制');
    expect(button.querySelector('[role="status"]')?.textContent).toBe('');

    clipboard.resolve();
    await copying;

    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.dataset.copyState).toBe('success');
    expect(button.getAttribute('aria-label')).toBe('已复制');
    expect(button.querySelector('[role="status"]')?.textContent).toBe('已复制');
    expect(button.querySelector('.pet-chat-message__action-tooltip')?.textContent).toBe('已复制');

    vi.advanceTimersByTime(1999);
    expect(button.getAttribute('aria-label')).toBe('已复制');
    vi.advanceTimersByTime(1);
    expect(button.innerHTML).toBe(originalHtml);
    expect(button.getAttribute('aria-label')).toBe('复制');
    expect(button.dataset.copyState).toBeUndefined();
  });

  it.each(['rejected', 'unavailable'] as const)('shows a recoverable failure when the clipboard is %s and no fallback is available', async (availability) => {
    if (availability === 'rejected') setClipboard(vi.fn().mockRejectedValue(new Error('Permission denied')));
    const button = mountCopyButton();
    const feedback = createMessageCopyFeedback();

    await feedback.copy(button, '无法复制的消息');

    expect(button.dataset.copyState).toBe('error');
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.getAttribute('aria-label')).toBe('复制失败，请选中文字复制');
    expect(button.querySelector('[role="status"]')?.textContent).toBe('复制失败，请选中文字复制');
    expect(document.querySelector('textarea')).toBeNull();
    vi.advanceTimersByTime(4000);
    expect(button.dataset.copyState).toBeUndefined();
    expect(button.getAttribute('aria-label')).toBe('复制');
  });

  it.each(['rejected', 'unavailable'] as const)('uses the legacy fallback when the async API is %s and restores focus and text selection', async (availability) => {
    if (availability === 'rejected') setClipboard(vi.fn().mockRejectedValue(new Error('Permission denied')));
    const button = mountCopyButton();
    const selectedText = document.createElement('p');
    selectedText.textContent = '保留这段已选文字';
    document.body.append(selectedText);
    button.focus();
    const range = document.createRange();
    range.selectNodeContents(selectedText);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    expect(document.getSelection()!.toString()).toBe('保留这段已选文字');
    const execCommand = vi.fn((command: string) => {
      expect(command).toBe('copy');
      const temporaryInput = document.querySelector('textarea')!;
      expect(temporaryInput.value).toBe('需要复制的完整消息');
      expect(temporaryInput.selectionStart).toBe(0);
      expect(temporaryInput.selectionEnd).toBe(temporaryInput.value.length);
      temporaryInput.focus();
      document.getSelection()!.removeAllRanges();
      return true;
    });
    setExecCommand(execCommand);

    await createMessageCopyFeedback().copy(button, '需要复制的完整消息');

    expect(execCommand).toHaveBeenCalledOnce();
    expect(button.dataset.copyState).toBe('success');
    expect(document.activeElement).toBe(button);
    expect(document.getSelection()!.toString()).toBe('保留这段已选文字');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('cleans up the fallback input and restores focus when the fallback rejects copying', async () => {
    const button = mountCopyButton();
    button.focus();
    setExecCommand(() => {
      document.querySelector('textarea')!.focus();
      return false;
    });

    await createMessageCopyFeedback().copy(button, '消息');

    expect(button.dataset.copyState).toBe('error');
    expect(document.activeElement).toBe(button);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('ignores repeated clicks while pending or showing feedback and permits another copy after reset', async () => {
    const clipboard = deferredCopy();
    const writeText = vi.fn().mockImplementationOnce(() => clipboard.promise).mockResolvedValue(undefined);
    setClipboard(writeText);
    const button = mountCopyButton();
    const feedback = createMessageCopyFeedback();

    const copying = feedback.copy(button, '第一条');
    await feedback.copy(button, '重复点击');
    expect(writeText).toHaveBeenCalledTimes(1);
    clipboard.resolve();
    await copying;
    vi.advanceTimersByTime(1000);
    await feedback.copy(button, '反馈期间重复点击');
    expect(writeText).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(button.dataset.copyState).toBeUndefined();

    await feedback.copy(button, '第二条');
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenLastCalledWith('第二条');
    vi.advanceTimersByTime(2000);
    expect(button.dataset.copyState).toBeUndefined();
    expect(button.getAttribute('aria-label')).toBe('复制');
  });

  it('clears feedback timers and ignores further copies after disposal', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    const firstButton = mountCopyButton();
    const secondButton = mountCopyButton();
    const feedback = createMessageCopyFeedback();
    await feedback.copy(firstButton, '第一条');
    await feedback.copy(secondButton, '第二条');
    expect(vi.getTimerCount()).toBe(2);

    feedback.dispose();

    expect(vi.getTimerCount()).toBe(0);
    const htmlAfterDisposal = firstButton.outerHTML;
    vi.advanceTimersByTime(5000);
    await feedback.copy(mountCopyButton(), '已销毁');
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(firstButton.outerHTML).toBe(htmlAfterDisposal);
  });

  it('does not update a disposed view when an in-flight clipboard write settles', async () => {
    const clipboard = deferredCopy();
    setClipboard(() => clipboard.promise);
    const button = mountCopyButton();
    const feedback = createMessageCopyFeedback();
    const copying = feedback.copy(button, '消息');
    feedback.dispose();
    const htmlAfterDisposal = button.outerHTML;

    clipboard.resolve();
    await copying;

    expect(button.outerHTML).toBe(htmlAfterDisposal);
    expect(vi.getTimerCount()).toBe(0);
  });
});
