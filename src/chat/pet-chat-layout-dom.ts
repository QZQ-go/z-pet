/** Update the chat around a live stage without disconnecting it or its ancestors.
 * Re-inserting the same DOM nodes would restart their CSS animations.
 */
export function renderPetChatLayoutInto(
  root: HTMLElement,
  html: string,
  preservedStage: HTMLElement | null,
): void {
  const template = root.ownerDocument.createElement('template');
  template.innerHTML = html;
  const nextStage = template.content.querySelector<HTMLElement>('[data-chat-companion-stage]');
  const currentPath = preservedStage ? ancestorPath(root, preservedStage) : [];
  const nextPath = nextStage ? ancestorPath(template.content, nextStage) : [];

  // A new stage or a different layout gets a normal mount. For the same layout,
  // only the siblings of the stage's ancestor branch are replaced.
  if (!currentPath.length || currentPath.length !== nextPath.length
    || currentPath.some((node, index) => node.tagName !== nextPath[index].tagName
      || node.getAttribute('data-chat-layout-variant') !== nextPath[index].getAttribute('data-chat-layout-variant'))) {
    root.replaceChildren(template.content);
    return;
  }

  for (let index = 0; index < currentPath.length; index += 1) {
    const current = currentPath[index];
    const next = nextPath[index];
    const parent = index === 0 ? root : currentPath[index - 1];
    const nextParent = index === 0 ? template.content : nextPath[index - 1];
    replaceSiblings(parent, nextParent, current, next);
    if (current !== preservedStage) syncAttributes(current, next);
  }
  // The stage itself owns its runtime DOM, fit styles and diagnostics attributes.
  // Its folded/accessible shell state is synchronized by the chat app.
}

function ancestorPath(root: Node, stage: HTMLElement): HTMLElement[] {
  const path: HTMLElement[] = [];
  let node: HTMLElement | null = stage;
  while (node && node !== root) {
    path.unshift(node);
    if (node.parentNode === root) return path;
    node = node.parentElement;
  }
  return [];
}

function syncAttributes(current: HTMLElement, next: HTMLElement): void {
  for (const { name } of Array.from(current.attributes)) {
    if (!next.hasAttribute(name)) current.removeAttribute(name);
  }
  for (const { name, value } of Array.from(next.attributes)) {
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }
}

function replaceSiblings(
  parent: Node,
  nextParent: Node,
  current: HTMLElement,
  next: HTMLElement,
): void {
  for (const child of Array.from(parent.childNodes)) {
    if (child !== current) parent.removeChild(child);
  }
  let before: Node | null = current;
  for (const child of Array.from(nextParent.childNodes)) {
    if (child === next) before = null;
    else parent.insertBefore(child, before);
  }
}
