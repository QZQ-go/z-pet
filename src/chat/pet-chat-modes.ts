import { escapeHtml } from './chat-html';

export type ChatMode = 'companion' | 'work';
export type ChatModeIndicators = Partial<Record<ChatMode, string>>;

const modes = ['companion', 'work'] as const;

export function renderChatModeSwitch(mode: ChatMode, companion: string, status: ChatModeIndicators): string {
	const labels = { companion: '日常', work: '工作' };
	const details = {
		companion: `和${companion}聊天，也可以随手交代小事`,
		work: `让${companion}干活，每件事单独聊`,
	};
	return `<div class="pet-ui-segmented-control pet-chat-mode" role="radiogroup" aria-label="聊天方式" data-tauri-drag-region="false">
		${modes.map((key) => {
			const selected = key === mode;
			const indicator = selected ? undefined : status[key];
			const hint = indicator ? `，${escapeHtml(indicator)}` : '';
			return `<button class="pet-ui-segmented-control__item" type="button" role="radio" data-chat-mode="${key}"
				aria-checked="${selected}" tabindex="${selected ? 0 : -1}" aria-label="${labels[key]}${hint}"
				title="${escapeHtml(details[key])}${hint}"${indicator ? ' data-chat-mode-status' : ''}>${labels[key]}</button>`;
		}).join('')}
	</div>`;
}

export function bindChatModeSwitch(root: HTMLElement, signal: AbortSignal, choose: (mode: ChatMode) => void): void {
	for (const key of modes) {
		const button = root.querySelector<HTMLButtonElement>(`[data-chat-mode="${key}"]`);
		if (!button) continue;
		button.addEventListener('click', () => choose(key), { signal });
		button.addEventListener('keydown', (event) => {
			if (event.altKey || event.ctrlKey || event.metaKey) return;
			let next: ChatMode;
			switch (event.key) {
				case 'Home': next = 'companion'; break;
				case 'End': next = 'work'; break;
				case 'ArrowLeft':
				case 'ArrowUp':
				case 'ArrowRight':
				case 'ArrowDown': next = key === 'companion' ? 'work' : 'companion'; break;
				default: return;
			}
			event.preventDefault();
			choose(next);
		}, { signal });
	}
}
