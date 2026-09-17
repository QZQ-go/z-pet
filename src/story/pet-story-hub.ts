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
      <header class="pet-story__header"><div><span class="pet-story__eyebrow">和同一只小Z，经历不同的故事</span><h1>小Z的异闻簿</h1></div></header>
      <div class="pet-story__body"><section class="pet-story-library__book">${ADVENTURE_COVER.src ? `<img class="pet-adventure__opening-art" src="${esc(ADVENTURE_COVER.src)}" alt="${esc(ADVENTURE_COVER.description)}" />` : ''}<span class="pet-story__eyebrow">异世界 · 共同探索</span><h2>风铃镇的第一盏灯</h2><p>小Z穿越到陌生小镇，你成了她唯一能联系上的搭档。三枚铜币、一个未安排的夜晚，还有街角亮着的灯。</p><p class="pet-story__muted">直接提出自己的办法，和她一起观察、交谈、作决定。</p><button type="button" class="pet-ui-button pet-ui-button--primary" data-story-book="adventure">进入旅途</button></section>
      <details class="pet-story-library__previous"><summary>第一篇与旧存档</summary><h2>零点后的第七条提醒</h2><p class="pet-story__muted">预写短篇 · 两个结局。可以继续或回看原来的存档。</p><button type="button" class="pet-ui-button pet-ui-button--ghost" data-story-book="legacy">打开第一篇</button></details></div>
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
