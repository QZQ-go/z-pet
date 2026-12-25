import { escapeHtml } from './chat-html';

export type ChatMode = 'companion' | 'work';
export type ChatModeIndicators = Partial<Record<ChatMode, string>>;

export function renderChatModeMenu(mode: ChatMode, companion: string, status: ChatModeIndicators): string {
	const labels = { companion: `和${companion}聊天`, work: `让${companion}干活` };
	const details = { companion: '接着聊，也能随手交代小事', work: '按事情分开聊，随时回来继续' };
	const other = mode === 'work' ? 'companion' : 'work';
	const label = escapeHtml(labels[mode]);
	const hint = status[other] ? `，${escapeHtml(labels[other])}有${status[other]}` : '';
	return `<div class="pet-chat-mode" data-tauri-drag-region="false">
		<button type="button" class="pet-chat-mode__trigger" data-chat-mode-trigger data-tauri-drag-region="false"
			aria-label="${label}${hint}" title="${label}${hint}" aria-controls="chat-mode-menu" aria-haspopup="menu" aria-expanded="false">
			<span data-chat-companion-name>${label}</span>
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16"><path d="M4 6l4 4 4-4" stroke="currentColor" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
			${hint ? '<i aria-hidden="true"></i>' : ''}
		</button>
		<div class="pet-ui-menu pet-chat-mode__menu" id="chat-mode-menu" role="menu" aria-label="切换聊天方式" hidden>
			${(['companion', 'work'] as const).map((key) => `
				<button type="button" role="menuitemradio" class="pet-ui-menu__item" data-chat-mode="${key}" aria-checked="${key === mode}" tabindex="-1">
					<span><strong title="${escapeHtml(labels[key])}">${escapeHtml(labels[key])}</strong><small>${details[key]}</small></span>
					${status[key] ? `<em>${status[key]}</em>` : ''}
					${key === mode ? '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="M3 8l3 3 7-7" stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}
				</button>`).join('')}
		</div>
	</div>`;
}

export function bindChatModeMenu(root: HTMLElement, signal: AbortSignal, choose: (mode: ChatMode) => Promise<void>): void {
	const trigger = root.querySelector<HTMLButtonElement>('[data-chat-mode-trigger]');
	const menu = root.querySelector<HTMLElement>('#chat-mode-menu');
	if (!trigger || !menu) return;
	const items = [...menu.querySelectorAll<HTMLButtonElement>('[data-chat-mode]')];
	const close = (restore = false) => {
		menu.hidden = true;
		trigger.setAttribute('aria-expanded', 'false');
		if (restore) trigger.focus({ preventScroll: true });
	};
	const open = (index = items.findIndex((item) => item.getAttribute('aria-checked') === 'true')) => {
		menu.hidden = false;
		trigger.setAttribute('aria-expanded', 'true');
		items[index]?.focus({ preventScroll: true });
	};
	trigger.addEventListener('click', () => menu.hidden ? open() : close(true));
	trigger.addEventListener('keydown', (event) => {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		event.preventDefault();
		open(event.key === 'ArrowDown' ? 0 : items.length - 1);
	});
	items.forEach((item, i) => {
		item.addEventListener('keydown', (event) => {
			const index = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: items.length - 1 }[event.key];
			if (index === undefined && event.key !== 'Escape' && event.key !== 'Tab') return;
			if (event.key !== 'Tab') event.preventDefault();
			event.stopPropagation();
			if (index === undefined) close(true);
			else open((index + items.length) % items.length);
		});
		item.addEventListener('click', () => {
			close(true);
			void choose(item.dataset.chatMode as ChatMode);
		});
	});
	root.ownerDocument.addEventListener('pointerdown', (event) => {
		if (event.target instanceof Node && !trigger.parentElement?.contains(event.target)) close();
	}, { signal, capture: true });
}
