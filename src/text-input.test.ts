// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import {
	bindComposingTextInput,
	restoreTextInputSelection,
	type PetTextInputSelection,
} from "./text-input";

describe("text input composition behavior", () => {
	it("defers composing input and does not submit the same value twice", () => {
		const input = document.createElement("input");
		document.body.append(input);
		const onCommit = vi.fn();
		bindComposingTextInput(input, { onCommit });

		input.focus();
		input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
		input.value = "da'ge'dun";
		input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
		expect(onCommit).not.toHaveBeenCalled();

		input.value = "打盹";
		input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: false }));
		expect(onCommit).not.toHaveBeenCalled();
		input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "打盹" }));
		expect(onCommit).toHaveBeenCalledTimes(1);
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(onCommit).toHaveBeenCalledTimes(1);
	});

	it("restores focus, selection and selection direction after a rerender", () => {
		const input = document.createElement("input");
		document.body.append(input);
		input.value = "abcdef";
		input.focus();
		input.setSelectionRange(1, 4, "backward");
		const selection: PetTextInputSelection = {
			hadFocus: true,
			start: input.selectionStart,
			end: input.selectionEnd,
			direction: input.selectionDirection,
		};
		const replacement = document.createElement("input");
		replacement.value = input.value;
		input.replaceWith(replacement);

		restoreTextInputSelection(replacement, selection);
		expect(document.activeElement).toBe(replacement);
		expect([replacement.selectionStart, replacement.selectionEnd, replacement.selectionDirection]).toEqual([1, 4, "backward"]);
	});
});
