const CHAT_SIDEBAR_RESIZE_MIN_WIDTH = 216;
const CHAT_SIDEBAR_RESIZE_MAX_WIDTH = 420;
const CHAT_SIDEBAR_RESIZE_WORKSPACE_MIN_WIDTH = 520;
const CHAT_SIDEBAR_RESIZE_KEYBOARD_STEP = 16;

export interface PetChatSidebarResizeController {
	bind(): void;
	sync(): void;
}

export interface CreatePetChatSidebarResizeControllerOptions {
	root: HTMLElement;
	getIsCollapsed: () => boolean;
	getWidth: () => number | undefined;
	setWidth: (width: number | undefined) => void;
	closeTransientMenus?: () => void;
}

export function clampChatSidebarWidth(width: number, containerWidth: number): number {
	const workspaceLimitedMax = Math.max(
		CHAT_SIDEBAR_RESIZE_MIN_WIDTH,
		containerWidth - CHAT_SIDEBAR_RESIZE_WORKSPACE_MIN_WIDTH,
	);
	const maxWidth = Math.min(CHAT_SIDEBAR_RESIZE_MAX_WIDTH, workspaceLimitedMax);

	return Math.min(Math.max(Math.round(width), CHAT_SIDEBAR_RESIZE_MIN_WIDTH), maxWidth);
}

export function createPetChatSidebarResizeController({
	root,
	getIsCollapsed,
	getWidth,
	setWidth,
	closeTransientMenus,
}: CreatePetChatSidebarResizeControllerOptions): PetChatSidebarResizeController {
	function getShell(): HTMLElement | null {
		return root.querySelector<HTMLElement>('[data-chat-sidebar-collapsed]');
	}

	function getHandle(): HTMLElement | null {
		return root.querySelector<HTMLElement>('[data-chat-sidebar-resizer]');
	}

	function getContainerWidth(shell: HTMLElement): number {
		return shell.getBoundingClientRect().width || root.getBoundingClientRect().width || window.innerWidth;
	}

	function setClampedWidth(nextWidth: number, containerWidth: number): number {
		const clampedWidth = clampChatSidebarWidth(nextWidth, containerWidth);
		setWidth(clampedWidth);
		sync();
		return clampedWidth;
	}

	function sync(): void {
		const shell = getShell();
		const handle = getHandle();
		if (!shell) {
			return;
		}

		const width = getWidth();
		if (width !== undefined) {
			shell.style.setProperty('--pet-chat-sidebar-user-width', `${width}px`);
			handle?.setAttribute('aria-valuenow', width.toString());
		} else {
			shell.style.removeProperty('--pet-chat-sidebar-user-width');
			handle?.removeAttribute('aria-valuenow');
		}

		const isDisabled = getIsCollapsed();
		handle?.setAttribute('aria-disabled', isDisabled ? 'true' : 'false');
		if (isDisabled) {
			handle?.setAttribute('tabindex', '-1');
		} else {
			handle?.setAttribute('tabindex', '0');
			handle?.setAttribute('aria-valuemin', CHAT_SIDEBAR_RESIZE_MIN_WIDTH.toString());
			handle?.setAttribute('aria-valuemax', CHAT_SIDEBAR_RESIZE_MAX_WIDTH.toString());
		}
	}

	function bind(): void {
		const handle = getHandle();
		const shell = getShell();
		const historyPanel = root.querySelector<HTMLElement>('[data-chat-history-panel]');
		if (!handle || !shell || !historyPanel) {
			return;
		}

		const beginResize = (event: PointerEvent): void => {
			if (getIsCollapsed() || event.button !== 0) {
				return;
			}

			event.preventDefault();
			closeTransientMenus?.();
			const containerWidth = getContainerWidth(shell);
			const startClientX = event.clientX;
			const startWidth = getWidth() ?? historyPanel.getBoundingClientRect().width;
			shell.setAttribute('data-chat-sidebar-resizing', 'true');

			try {
				handle.setPointerCapture(event.pointerId);
			} catch {
				// Pointer capture is unavailable in jsdom and some older embedded webviews.
			}

			const updateWidth = (clientX: number): void => {
				setClampedWidth(startWidth + clientX - startClientX, containerWidth);
			};
			const finishResize = (): void => {
				shell.removeAttribute('data-chat-sidebar-resizing');
				try {
					handle.releasePointerCapture(event.pointerId);
				} catch {
					// Matching the setPointerCapture fallback above.
				}
				root.ownerDocument.removeEventListener('pointermove', onPointerMove);
				root.ownerDocument.removeEventListener('pointerup', onPointerUp);
				root.ownerDocument.removeEventListener('pointercancel', onPointerUp);
			};
			const onPointerMove = (moveEvent: PointerEvent): void => {
				moveEvent.preventDefault();
				updateWidth(moveEvent.clientX);
			};
			const onPointerUp = (upEvent: PointerEvent): void => {
				upEvent.preventDefault();
				updateWidth(upEvent.clientX);
				finishResize();
			};

			root.ownerDocument.addEventListener('pointermove', onPointerMove);
			root.ownerDocument.addEventListener('pointerup', onPointerUp);
			root.ownerDocument.addEventListener('pointercancel', onPointerUp);
		};

		handle.addEventListener('pointerdown', beginResize);
		handle.addEventListener('keydown', (event) => {
			if (getIsCollapsed() || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
				return;
			}

			event.preventDefault();
			const containerWidth = getContainerWidth(shell);
			const currentWidth = getWidth() ?? historyPanel.getBoundingClientRect().width;
			if (event.key === 'Home') {
				setClampedWidth(CHAT_SIDEBAR_RESIZE_MIN_WIDTH, containerWidth);
				return;
			}
			if (event.key === 'End') {
				setClampedWidth(CHAT_SIDEBAR_RESIZE_MAX_WIDTH, containerWidth);
				return;
			}

			const direction = event.key === 'ArrowRight' ? 1 : -1;
			setClampedWidth(currentWidth + direction * CHAT_SIDEBAR_RESIZE_KEYBOARD_STEP, containerWidth);
		});
	}

	return { bind, sync };
}
