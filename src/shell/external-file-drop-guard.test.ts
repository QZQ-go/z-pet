// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { installExternalFileDropGuard, isExternalFileDrag } from './external-file-drop-guard';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function guard(): () => void {
  const cleanup = installExternalFileDropGuard(window);
  cleanups.push(cleanup);
  return cleanup;
}

function drag(type: 'dragover' | 'drop', types: string[], target: Element = document.body): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types } });
  target.dispatchEvent(event);
  return event;
}

describe('isExternalFileDrag', () => {
  it('recognises only data transfers that carry files', () => {
    expect(isExternalFileDrag({ types: ['Files'] })).toBe(true);
    expect(isExternalFileDrag({ types: ['text/plain'] })).toBe(false);
    expect(isExternalFileDrag({ types: [] })).toBe(false);
    expect(isExternalFileDrag(null)).toBe(false);
    expect(isExternalFileDrag(undefined)).toBe(false);
  });
});

describe('installExternalFileDropGuard', () => {
  it('cancels file drags at every stage so the webview never navigates to the dropped file', () => {
    guard();
    const row = document.createElement('div');
    document.body.append(row);

    expect(drag('dragover', ['Files']).defaultPrevented).toBe(true);
    expect(drag('drop', ['Files']).defaultPrevented).toBe(true);
    // 事件从深层目标冒泡到 window 时仍要拦截。
    expect(drag('drop', ['Files'], row).defaultPrevented).toBe(true);
  });

  it('leaves in-page HTML5 drags such as model pool reordering untouched', () => {
    guard();

    expect(drag('dragover', ['text/plain']).defaultPrevented).toBe(false);
    expect(drag('drop', ['text/plain']).defaultPrevented).toBe(false);
  });

  it('lets native file inputs keep their built-in drop-to-assign behaviour', () => {
    guard();
    const input = document.createElement('input');
    input.type = 'file';
    document.body.append(input);
    const inner = document.createElement('span');
    input.append(inner);

    expect(drag('dragover', ['Files'], input).defaultPrevented).toBe(false);
    expect(drag('drop', ['Files'], inner).defaultPrevented).toBe(false);
  });

  it('stops guarding after the returned cleanup runs', () => {
    guard()();

    expect(drag('drop', ['Files']).defaultPrevented).toBe(false);
  });
});
