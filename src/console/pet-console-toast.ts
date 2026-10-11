import { PET_CONSOLE_UI_CLASSES } from './ui-classes';

export type PetConsoleToastTone = 'neutral' | 'success';

export interface PetConsoleToastOptions {
	title: string;
	message?: string;
	tone?: PetConsoleToastTone;
	durationMs?: number;
	action?: {
		label: string;
		onClick(): void;
	};
}

export interface PetConsoleToastController {
	show(options: PetConsoleToastOptions): string;
	dismiss(id: string): void;
	clear(): void;
	destroy(): void;
}

interface StoredPetConsoleToast {
	id: string;
	title: string;
	message: string;
	tone: PetConsoleToastTone;
	durationMs: number;
	action?: {
		label: string;
		onClick(): void;
	};
}

const PET_CONSOLE_TOAST_DEFAULT_DURATION_MS = 2800;

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function getToastToneLabel(tone: PetConsoleToastTone): string {
	return tone === 'success' ? '已保存' : '提示';
}

function formatAnnouncement(toast: StoredPetConsoleToast): string {
	return toast.message.length > 0 ? `${toast.title}，${toast.message}` : toast.title;
}

function renderToastMarkup(toast: StoredPetConsoleToast): string {
	const escapedTitle = escapeHtml(toast.title);
	const escapedMessage = escapeHtml(toast.message);
	const escapedActionLabel = toast.action ? escapeHtml(toast.action.label) : '';

	return `
		<li class="${PET_CONSOLE_UI_CLASSES.toast}" data-console-toast-item="${toast.id}" data-tone="${toast.tone}">
			<div class="pet-ui-toast__copy pet-console-toast__copy">
				<p class="pet-ui-toast__eyebrow pet-console-toast__eyebrow">${getToastToneLabel(toast.tone)}</p>
				<p class="pet-ui-toast__title pet-console-toast__title">${escapedTitle}</p>
				${toast.message.length > 0 ? `<p class="pet-ui-toast__message pet-console-toast__message">${escapedMessage}</p>` : ''}
			</div>
			<div class="pet-ui-toast__actions pet-console-toast__actions">
				${
					toast.action
						? `
							<button
								class="pet-ui-button pet-ui-button--ghost pet-ui-toast__action pet-console-toast__action"
								type="button"
								data-console-toast-action="${toast.id}"
							>
								${escapedActionLabel}
							</button>
						`
						: ''
				}
				<button
					class="pet-ui-button pet-ui-toast__dismiss pet-console-toast__dismiss"
					type="button"
					data-console-toast-dismiss="${toast.id}"
					aria-label="关闭通知：${escapedTitle}"
				>
					关闭
				</button>
			</div>
		</li>
	`.trim();
}

export function createPetConsoleToastController(
	container: HTMLElement,
	{ defaultDurationMs = PET_CONSOLE_TOAST_DEFAULT_DURATION_MS }: { defaultDurationMs?: number } = {},
): PetConsoleToastController {
	container.innerHTML = `
		<div class="${PET_CONSOLE_UI_CLASSES.toastRegion}" data-console-toast-region aria-label="设置反馈通知">
			<div
				class="pet-ui-toast-region__announcer pet-console-toast-region__announcer"
				data-console-toast-announcer
				role="status"
				aria-live="polite"
				aria-atomic="true"
			></div>
			<ol class="${PET_CONSOLE_UI_CLASSES.toastList}" data-console-toast-list></ol>
		</div>
	`.trim();

	const region = container.querySelector<HTMLElement>('[data-console-toast-region]');
	const announcer = container.querySelector<HTMLElement>('[data-console-toast-announcer]');
	const list = container.querySelector<HTMLOListElement>('[data-console-toast-list]');

	if (!region || !announcer || !list) {
		throw new Error('Pet console toast region failed to mount');
	}

	let nextToastId = 0;
	let toasts: StoredPetConsoleToast[] = [];
	const timers = new Map<string, number>();

	const render = (): void => {
		list.innerHTML = toasts.map((toast) => renderToastMarkup(toast)).join('');
	};

	const clearTimer = (toastId: string): void => {
		const timerId = timers.get(toastId);

		if (timerId === undefined) {
			return;
		}

		window.clearTimeout(timerId);
		timers.delete(toastId);
	};

	const dismiss = (toastId: string): void => {
		if (!toasts.some((toast) => toast.id === toastId)) {
			return;
		}

		clearTimer(toastId);
		toasts = toasts.filter((toast) => toast.id !== toastId);
		render();
	};

	const announce = (message: string): void => {
		announcer.textContent = '';
		announcer.textContent = message;
	};

	const handleRegionClick = (event: Event): void => {
		const target = event.target;

		if (!(target instanceof HTMLElement)) {
			return;
		}

		const actionButton = target.closest<HTMLButtonElement>('[data-console-toast-action]');
		if (actionButton) {
			const toastId = actionButton.dataset.consoleToastAction;
			const toast = toasts.find((candidate) => candidate.id === toastId);

			toast?.action?.onClick();
			return;
		}

		const button = target.closest<HTMLButtonElement>('[data-console-toast-dismiss]');

		if (!button) {
			return;
		}

		const toastId = button.dataset.consoleToastDismiss;

		if (!toastId) {
			return;
		}

		dismiss(toastId);
	};

	region.addEventListener('click', handleRegionClick);
	render();

	return {
		show({ title, message = '', tone = 'neutral', durationMs = defaultDurationMs, action }: PetConsoleToastOptions): string {
			const normalizedTitle = title.trim().length > 0 ? title.trim() : '设置已更新';
			const normalizedMessage = message.trim();
			const toast: StoredPetConsoleToast = {
				id: `pet-console-toast-${nextToastId}`,
				title: normalizedTitle,
				message: normalizedMessage,
				tone,
				durationMs,
				...(action ? { action } : {}),
			};

			nextToastId += 1;
			toasts = [toast, ...toasts];
			render();
			announce(formatAnnouncement(toast));

			if (toast.durationMs > 0) {
				const timerId = window.setTimeout(() => {
					dismiss(toast.id);
				}, toast.durationMs);

				timers.set(toast.id, timerId);
			}

			return toast.id;
		},
		dismiss,
		clear(): void {
			for (const toast of [...toasts]) {
				dismiss(toast.id);
			}
		},
		destroy(): void {
			region.removeEventListener('click', handleRegionClick);

			for (const toastId of [...timers.keys()]) {
				clearTimer(toastId);
			}

			toasts = [];
			container.innerHTML = '';
		},
	};
}
