import { createPetStoryController, type PetStoryControllerOptions } from './pet-story-controller';
import { createAdventureController } from './adventure/controller';
import { ADVENTURE_COVER } from './adventure/visuals';
import { escapeHtml as esc } from '../chat/chat-html';

/** The original chapter keeps its own controller/storage, including old saves. */
export function createPetStoryHubController(options: PetStoryControllerOptions) {
  let open = false;
  let selected: 'adventure' | 'legacy' | undefined;
  let host: HTMLElement | undefined;
  let disposed = false;
  function modeChanged() {
    if (selected && !active()?.isOpen()) open = false;
    options.onModeChange();
  }
  const legacy = createPetStoryController({ ...options, onModeChange: modeChanged,
    onLibrary() { legacy.bind(null); selected = undefined; render(); },
  });
  const adventure = createAdventureController({
    ...options, onModeChange: modeChanged,
    onLibrary() { adventure.bind(null); selected = undefined; render(); },
  });
  function active() { return selected === 'legacy' ? legacy : selected === 'adventure' ? adventure : undefined; }
  function onClick(event: Event) {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-story-book]') : null;
    if (!button) return;
    const book = button.dataset.storyBook;
    if (book !== 'legacy' && book !== 'adventure') return;
    selected = book === 'legacy' ? 'legacy' : 'adventure';
    host?.removeEventListener('click', onClick);
    active()!.open();
  }
  function render() {
    if (!host || disposed) return;
    host.removeEventListener('click', onClick);
    if (selected) { active()!.bind(host); return; }
    host.innerHTML = `<section class="pet-story pet-story-library" aria-label="小Z的异闻簿">
      <header class="pet-story__header"><div><h1>小Z的异闻簿</h1><p class="pet-story__muted">和同一只小Z，经历不同的故事</p></div></header>
      <div class="pet-story__body"><section class="pet-story-library__book">${ADVENTURE_COVER.src ? `<img class="pet-adventure__opening-art" src="${esc(ADVENTURE_COVER.src)}" alt="${esc(ADVENTURE_COVER.description)}" />` : ''}<div class="pet-story-library__intro"><span class="pet-story__eyebrow">第二篇 · 异世界 · 共同探索</span><h2>风铃镇的第一盏灯</h2><p>三枚铜币，一个未安排的夜晚。<br />和小Z一起，走进街角还亮着灯的小镇。</p><p class="pet-story__muted">她在陌生世界行动，你在屏幕这边陪她作决定。</p><button type="button" class="pet-ui-button pet-ui-button--primary" data-story-book="adventure">翻开故事 <span aria-hidden="true">→</span></button></div></section>
      <details class="pet-story-library__previous"><summary>第一篇与旧存档</summary><div class="pet-story-library__previous-content"><div><h2>零点后的第七条提醒</h2><p class="pet-story__muted">预写短篇 · 两个结局 · 保留原有存档</p></div><button type="button" class="pet-ui-button pet-ui-button--ghost" data-story-book="legacy">打开第一篇</button></div></details></div>
    </section>`;
    host.addEventListener('click', onClick);
  }
  return {
    isOpen: () => open,
    isBusy: () => active()?.isBusy() ?? false,
    hasUnsavedChanges: () => active()?.hasUnsavedChanges() ?? false,
    open() { if (disposed) return; open = true; if (selected) active()!.open(); else options.onModeChange(); },
    close() { if (selected) active()!.close(); else { open = false; options.onModeChange(); } },
    bind(element: HTMLElement | null) {
      host?.removeEventListener('click', onClick);
      if (host !== element) active()?.bind(null);
      host = element ?? undefined;
      if (element) render();
    },
    dispose() { disposed = true; legacy.dispose(); adventure.dispose(); host?.removeEventListener('click', onClick); host = undefined; },
  };
}
