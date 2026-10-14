export type PetTextInput = HTMLInputElement | HTMLTextAreaElement;

export interface PetTextInputSelection {
	hadFocus: boolean;
	start: number | null;
	end: number | null;
	direction: "forward" | "backward" | "none" | null;
}

export interface BindComposingTextInputOptions {
	signal?: AbortSignal;
	onCommit: (input: PetTextInput, selection: PetTextInputSelection) => void;
	onCompositionStart?: () => void;
	onCompositionEnd?: () => void;
}

export function isComposingTextInputEvent(event: Event): boolean {
	return "isComposing" in event && Boolean((event as InputEvent).isComposing);
}

export function captureTextInputSelection(input: PetTextInput): PetTextInputSelection {
	return {
		hadFocus: input.ownerDocument.activeElement === input,
		start: input.selectionStart,
		end: input.selectionEnd,
		direction: input.selectionDirection,
	};
}

export function restoreTextInputSelection(input: PetTextInput, selection: PetTextInputSelection): void {
	if (!selection.hadFocus) return;
	input.focus({ preventScroll: true });
	if (selection.start !== null && selection.end !== null) {
		input.setSelectionRange(selection.start, selection.end, selection.direction ?? "none");
	}
}

export function bindComposingTextInput(
	input: PetTextInput,
	{ signal, onCommit, onCompositionStart, onCompositionEnd }: BindComposingTextInputOptions,
): void {
	let composing = false;
	let lastCommittedValue = input.value;
	const commit = (): void => {
		if (input.value === lastCommittedValue) return;
		lastCommittedValue = input.value;
		onCommit(input, captureTextInputSelection(input));
	};

	input.addEventListener("compositionstart", () => {
		composing = true;
		onCompositionStart?.();
	}, { signal });
	input.addEventListener("compositionend", () => {
		composing = false;
		commit();
		onCompositionEnd?.();
	}, { signal });
	input.addEventListener("input", (event) => {
		// Some IMEs send their final input before compositionend.
		if (composing || isComposingTextInputEvent(event)) return;
		commit();
	}, { signal });
}
