/** Shared keyboard and dismissal behavior for blueprint commands and state selection. */
export function mountActionWorkflowDropdown(container: HTMLElement, onOpen: () => void): { close: () => void; destroy: () => void } {
	const trigger = container.querySelector<HTMLButtonElement>('[aria-haspopup]')!;
	const menu = container.querySelector<HTMLElement>('[role="menu"], [role="listbox"]')!;
	const document = container.ownerDocument;
	const items = (): HTMLButtonElement[] => [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"], [role="option"]')]
		.filter((item) => !item.hidden && !item.disabled);
	const close = (restoreFocus = false): void => {
		menu.hidden = true;
		trigger.setAttribute('aria-expanded', 'false');
		if (restoreFocus) trigger.focus({ preventScroll: true });
	};
	const open = (last = false): void => {
		onOpen();
		menu.hidden = false;
		trigger.setAttribute('aria-expanded', 'true');
		const options = items();
		const selected = options.find((item) => item.getAttribute('aria-selected') === 'true');
		(selected ?? options[last ? options.length - 1 : 0])?.focus({ preventScroll: true });
	};
	const handleTrigger = (): void => { if (menu.hidden) open(); else close(true); };
	const handleCommand = (event: MouseEvent): void => {
		if (event.target instanceof Element && event.target.closest('[role="menuitem"], [role="option"]')) close(true);
	};
	const handleKeydown = (event: KeyboardEvent): void => {
		if (event.target === trigger && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
			event.preventDefault();
			open(event.key === 'ArrowUp');
			return;
		}
		if (menu.hidden) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			close(true);
			return;
		}
		if (event.key === 'Tab') {
			// Return to the trigger before native Tab advances out of the popup.
			close(true);
			return;
		}
		const options = items();
		const index = options.indexOf(document.activeElement as HTMLButtonElement);
		const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
			: event.key === 'ArrowDown' ? (index + 1) % options.length
				: event.key === 'ArrowUp' ? (index - 1 + options.length) % options.length : null;
		if (next !== null) {
			event.preventDefault();
			options[next]?.focus({ preventScroll: true });
		}
	};
	const handleOutside = (event: Event): void => {
		if (!menu.hidden && event.target instanceof Node && !container.contains(event.target)) close();
	};
	const handleBlur = (): void => close();
	trigger.addEventListener('click', handleTrigger);
	menu.addEventListener('click', handleCommand);
	container.addEventListener('keydown', handleKeydown);
	document.addEventListener('pointerdown', handleOutside, true);
	document.addEventListener('focusin', handleOutside);
	document.defaultView?.addEventListener('blur', handleBlur);
	return {
		close,
		destroy: () => {
			close();
			trigger.removeEventListener('click', handleTrigger);
			menu.removeEventListener('click', handleCommand);
			container.removeEventListener('keydown', handleKeydown);
			document.removeEventListener('pointerdown', handleOutside, true);
			document.removeEventListener('focusin', handleOutside);
			document.defaultView?.removeEventListener('blur', handleBlur);
		},
	};
}
