// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	createSelectMenuController,
	renderSelectMenu,
	syncSelectMenuFromSelect,
} from "./select-menu";

const choices = [
	{ value: "", label: "Follow connection" },
	{ value: "first", label: "First format" },
	{ value: "second", label: "Second format" },
];

function fixture(currentValue = "first", disabled = false) {
	const root = document.createElement("div");
	root.innerHTML = `
		<select hidden aria-hidden="true" tabindex="-1"${disabled ? " disabled" : ""}>
			<option value="">Follow connection</option>
			<option value="first">First format</option>
			<option value="second">Second format</option>
		</select>
		${renderSelectMenu({
			options: choices,
			currentValue,
			ariaLabel: "API format",
			menuAttribute: "data-test-menu",
			disabled,
			id: "api-format-trigger",
			ariaDescribedby: "api-format-help",
		})}
	`;
	document.body.append(root);
	const select = root.querySelector<HTMLSelectElement>("select")!;
	select.value = currentValue;
	const menu = root.querySelector<HTMLElement>("[data-test-menu]")!;
	const trigger = menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")!;
	const list = menu.querySelector<HTMLElement>("[role=listbox]")!;
	const options = Array.from(menu.querySelectorAll<HTMLButtonElement>("[data-select-menu-option]"));
	return { root, select, menu, trigger, list, options };
}

function key(element: Element, value: string, shiftKey = false) {
	const event = new KeyboardEvent("keydown", { key: value, shiftKey, bubbles: true, cancelable: true });
	element.dispatchEvent(event);
	return event;
}

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

describe("shared select menu", () => {
	it("puts the field name, description, id and disabled state on the visible trigger", () => {
		const { trigger, list } = fixture("first", true);
		expect(trigger.id).toBe("api-format-trigger");
		expect(trigger.getAttribute("aria-label")).toBe("API format: First format");
		expect(trigger.getAttribute("aria-describedby")).toBe("api-format-help");
		expect(trigger.disabled).toBe(true);
		expect(list.getAttribute("aria-label")).toBe("API format");
		expect(list.hidden).toBe(true);
	});

	it("selects a legitimate empty value and closes with trigger focus before a consumer redraw", () => {
		const { root, select, menu, trigger, list, options } = fixture();
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		const onChange = vi.fn(() => {
			expect(select.value).toBe("");
			expect(list.hidden).toBe(true);
			expect(document.activeElement).toBe(trigger);
			expect(trigger.getAttribute("aria-label")).toBe("API format: Follow connection");
			root.replaceChildren();
		});
		select.addEventListener("change", onChange);
		trigger.click();
		options[0].click();
		expect(onChange).toHaveBeenCalledOnce();
		controller.dispose();
	});

	it("closes a repeated current selection without dispatching a business change", () => {
		const { menu, select, trigger, list, options } = fixture();
		const onChange = vi.fn();
		const onSelect = vi.fn();
		select.addEventListener("change", onChange);
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select, onSelect });
		trigger.click();
		options[1].click();
		expect(select.value).toBe("first");
		expect(list.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
		expect(onChange).not.toHaveBeenCalled();
		expect(onSelect).not.toHaveBeenCalled();
		controller.dispose();
	});

	it.each(["ArrowDown", "ArrowUp", "Enter", " "])("opens on %s and focuses the selected option", (value) => {
		const { menu, select, trigger, list, options } = fixture();
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		const ancestorKey = vi.fn();
		menu.addEventListener("keydown", ancestorKey);
		expect(key(trigger, value).defaultPrevented).toBe(true);
		expect(list.hidden).toBe(false);
		expect(document.activeElement).toBe(options[1]);
		expect(ancestorKey).not.toHaveBeenCalled();
		controller.dispose();
	});

	it("navigates once through options, wraps, and supports Home and End", () => {
		const { menu, select, trigger, options } = fixture();
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		const ancestorKey = vi.fn();
		menu.addEventListener("keydown", ancestorKey);
		key(trigger, "Home");
		expect(document.activeElement).toBe(options[0]);
		key(options[0], "ArrowUp");
		expect(document.activeElement).toBe(options[2]);
		key(options[2], "ArrowDown");
		expect(document.activeElement).toBe(options[0]);
		key(options[0], "End");
		expect(document.activeElement).toBe(options[2]);
		key(options[2], "Home");
		expect(document.activeElement).toBe(options[0]);
		expect(ancestorKey).not.toHaveBeenCalled();
		controller.dispose();
	});

	it("scrolls only the option list to reveal the selected and keyboard-targeted options", () => {
		const { root, menu, select, trigger, list, options } = fixture();
		root.scrollTop = 30;
		vi.spyOn(list, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 180, 120));
		[100, 260, 288].forEach((top, index) => {
			vi.spyOn(options[index], "getBoundingClientRect").mockImplementation(
				() => new DOMRect(0, top - list.scrollTop, 180, 28),
			);
		});
		const focus = vi.spyOn(options[1], "focus");
		const controller = createSelectMenuController({ menus: [menu], dismissOnScroll: true });
		controller.mountSelectMenu({ menu, select });
		trigger.click();
		expect(focus).toHaveBeenCalledWith({ preventScroll: true });
		expect(list.scrollTop).toBe(68);
		key(options[1], "ArrowDown");
		expect(document.activeElement).toBe(options[2]);
		expect(list.scrollTop).toBe(96);
		key(options[2], "Home");
		expect(document.activeElement).toBe(options[0]);
		expect(list.scrollTop).toBe(0);
		key(options[0], "End");
		expect(list.scrollTop).toBe(96);
		list.dispatchEvent(new Event("scroll"));
		expect(list.hidden).toBe(false);
		expect(root.scrollTop).toBe(30);
		controller.dispose();
	});

	it("restores option focus when parent scrolling dismisses the menu without reclaiming outside focus", () => {
		const { menu, select, trigger, list, options } = fixture();
		const outside = document.createElement("button");
		document.body.append(outside);
		const controller = createSelectMenuController({ menus: [menu], dismissOnScroll: true });
		controller.mountSelectMenu({ menu, select });
		trigger.click();
		expect(document.activeElement).toBe(options[1]);
		document.body.dispatchEvent(new Event("scroll"));
		expect(list.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
		trigger.click();
		outside.focus();
		document.body.dispatchEvent(new Event("wheel", { bubbles: true }));
		expect(list.hidden).toBe(true);
		expect(document.activeElement).toBe(outside);
		controller.dispose();
	});

	it.each(["disabled", "detached"])("does not restore focus to a %s trigger when closing", (state) => {
		const { root, menu, select, trigger, list } = fixture();
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		trigger.click();
		const focus = vi.spyOn(trigger, "focus");
		if (state === "disabled") trigger.disabled = true;
		else root.remove();
		controller.closeSelectMenus();
		expect(list.hidden).toBe(true);
		expect(focus).not.toHaveBeenCalled();
		controller.dispose();
	});

	it.each(["Enter", " "])("commits an option on %s only once", (value) => {
		const { menu, select, trigger, list, options } = fixture();
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		const onChange = vi.fn();
		select.addEventListener("change", onChange);
		trigger.click();
		key(options[2], value);
		expect(select.value).toBe("second");
		expect(onChange).toHaveBeenCalledOnce();
		expect(list.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
		expect(options[2].getAttribute("aria-selected")).toBe("true");
		controller.dispose();
	});

	it("consumes Escape while open and lets Tab continue from the trigger", () => {
		const { menu, select, trigger, list, options } = fixture();
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		const ancestorKey = vi.fn();
		menu.addEventListener("keydown", ancestorKey);
		trigger.click();
		expect(key(options[1], "Escape").defaultPrevented).toBe(true);
		expect(list.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
		expect(ancestorKey).not.toHaveBeenCalled();
		trigger.click();
		expect(key(options[1], "Tab", true).defaultPrevented).toBe(false);
		expect(list.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
		expect(ancestorKey).toHaveBeenCalledOnce();
		expect(key(trigger, "Escape").defaultPrevented).toBe(false);
		controller.dispose();
	});

	it("syncs changed values and disabled state and cannot select while disabled", () => {
		const { menu, select, trigger, list, options } = fixture();
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		trigger.click();
		select.value = "second";
		select.disabled = true;
		syncSelectMenuFromSelect({ menu, select });
		expect(trigger.textContent).toContain("Second format");
		expect(trigger.getAttribute("aria-label")).toBe("API format: Second format");
		expect(trigger.disabled).toBe(true);
		expect(list.hidden).toBe(true);
		options[0].click();
		expect(select.value).toBe("second");
		select.disabled = false;
		syncSelectMenuFromSelect({ menu, select });
		trigger.click();
		expect(list.hidden).toBe(false);
		controller.dispose();
	});

	it("closes other controller menus when opening a menu", () => {
		const first = fixture();
		const second = fixture();
		const controller = createSelectMenuController({ menus: [first.menu, second.menu] });
		controller.mountSelectMenu(first);
		controller.mountSelectMenu(second);
		first.trigger.click();
		second.trigger.click();
		expect(first.list.hidden).toBe(true);
		expect(first.trigger.getAttribute("aria-expanded")).toBe("false");
		expect(second.list.hidden).toBe(false);
		controller.dispose();
	});

	it("only installs outside and scroll dismissal when opted in", () => {
		const { menu, select, trigger, list } = fixture();
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		trigger.click();
		document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		document.body.dispatchEvent(new Event("scroll"));
		document.body.dispatchEvent(new Event("wheel", { bubbles: true }));
		expect(list.hidden).toBe(false);
		controller.dispose();
	});

	it("dismisses on outside input and parent scrolling, preserves option scrolling, and cleans up on abort", () => {
		const { menu, select, trigger, list, options } = fixture();
		const lifetime = new AbortController();
		const controller = createSelectMenuController({
			menus: [menu],
			signal: lifetime.signal,
			dismissOnOutsidePointerDown: true,
			dismissOnScroll: true,
		});
		controller.mountSelectMenu({ menu, select });
		trigger.click();
		options[0].dispatchEvent(new Event("pointerdown", { bubbles: true }));
		list.dispatchEvent(new Event("wheel", { bubbles: true }));
		list.dispatchEvent(new Event("scroll"));
		expect(list.hidden).toBe(false);
		document.body.dispatchEvent(new Event("scroll"));
		expect(list.hidden).toBe(true);
		trigger.click();
		document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		expect(list.hidden).toBe(true);
		trigger.click();
		lifetime.abort();
		expect(list.hidden).toBe(true);
		trigger.click();
		expect(list.hidden).toBe(true);
		list.hidden = false;
		document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		expect(list.hidden).toBe(false);
	});
});
