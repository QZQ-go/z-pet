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

const groupedChoices = [
	{ value: "", label: "Follow connection" },
	{ value: "a1", label: "Alpha one", group: "Alpha" },
	{ value: "a2", label: "Alpha two", group: "Alpha" },
	{ value: "b1", label: "Beta one", group: "Beta" },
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

function groupedFixture(currentValue = "a1", disabled = false) {
	const root = document.createElement("div");
	root.innerHTML = `
		<select hidden aria-hidden="true" tabindex="-1"${disabled ? " disabled" : ""}>
			<option value="">Follow connection</option>
			<optgroup label="Alpha">
				<option value="a1">Alpha one</option>
				<option value="a2">Alpha two</option>
			</optgroup>
			<optgroup label="Beta">
				<option value="b1">Beta one</option>
			</optgroup>
		</select>
		${renderSelectMenu({
			options: groupedChoices,
			currentValue,
			ariaLabel: "Grouped models",
			menuAttribute: "data-test-menu",
			disabled,
			id: "grouped-trigger",
		})}
	`;
	document.body.append(root);
	const select = root.querySelector<HTMLSelectElement>("select")!;
	select.value = currentValue;
	const menu = root.querySelector<HTMLElement>("[data-test-menu]")!;
	const trigger = menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")!;
	const list = menu.querySelector<HTMLElement>("[role=listbox]")!;
	const options = Array.from(menu.querySelectorAll<HTMLButtonElement>("[data-select-menu-option]"));
	const groupLabels = Array.from(menu.querySelectorAll<HTMLElement>(".pet-ui-select-menu__group-label"));
	return { root, select, menu, trigger, list, options, groupLabels };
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

	it("renders one non-selectable label per contiguous group and none for ungrouped options", () => {
		const { menu, list, options, groupLabels, trigger } = groupedFixture("a2");
		expect(groupLabels.map((label) => label.textContent)).toEqual(["Alpha", "Beta"]);
		expect(groupLabels.every((label) => label.getAttribute("aria-hidden") === "true")).toBe(true);
		expect(menu.querySelectorAll(".pet-ui-select-menu__group-label[data-select-menu-option]")).toHaveLength(0);
		expect(menu.querySelectorAll('.pet-ui-select-menu__group-label[role="option"]')).toHaveLength(0);
		expect(options.map((option) => option.dataset.selectMenuValue)).toEqual(["", "a1", "a2", "b1"]);
		expect(options.every((option) => option.getAttribute("role") === "option")).toBe(true);
		// 首项空值选项不带分组标题；分组标题插在其后。
		const children = Array.from(list.children);
		expect(children[0]).toBe(options[0]);
		expect(children[1]).toBe(groupLabels[0]);
		expect(children[2]).toBe(options[1]);
		expect(children[4]).toBe(groupLabels[1]);
		expect(trigger.textContent).toContain("Alpha two");
		expect(trigger.getAttribute("aria-label")).toBe("Grouped models: Alpha two");
	});

	it("does not render an empty label row for an empty group or a repeated group run", () => {
		const root = document.createElement("div");
		root.innerHTML = renderSelectMenu({
			options: [
				{ value: "a1", label: "Alpha one", group: "Alpha" },
				{ value: "a2", label: "Alpha two", group: "Alpha" },
				{ value: "x", label: "Ungrouped" },
				{ value: "b1", label: "Beta one", group: "" },
			],
			currentValue: "a1",
			ariaLabel: "Mixed",
			menuAttribute: "data-test-menu",
		});
		document.body.append(root);
		expect(Array.from(root.querySelectorAll<HTMLElement>(".pet-ui-select-menu__group-label"), (label) => label.textContent)).toEqual(["Alpha"]);
		expect(root.querySelectorAll("[data-select-menu-option]")).toHaveLength(4);
	});

	it("navigates across groups with arrows and Home/End without landing on labels", () => {
		const { menu, select, trigger, options, groupLabels } = groupedFixture("a1");
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		key(trigger, "ArrowDown");
		expect(document.activeElement).toBe(options[1]);
		key(options[1], "ArrowDown");
		expect(document.activeElement).toBe(options[2]);
		// 跨分组边界：Alpha 末项 -> Beta 首项。
		key(options[2], "ArrowDown");
		expect(document.activeElement).toBe(options[3]);
		key(options[3], "ArrowUp");
		expect(document.activeElement).toBe(options[2]);
		key(options[2], "Home");
		expect(document.activeElement).toBe(options[0]);
		key(options[0], "End");
		expect(document.activeElement).toBe(options[3]);
		expect(groupLabels.every((label) => label.tabIndex === -1 && !label.hasAttribute("tabindex"))).toBe(true);
		expect(groupLabels).not.toContain(document.activeElement);
		controller.dispose();
	});

	it("selects the ungrouped empty-value option in a grouped list", () => {
		const { menu, select, trigger, list, options } = groupedFixture("a1");
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		const onChange = vi.fn();
		select.addEventListener("change", onChange);
		trigger.click();
		options[0].click();
		expect(select.value).toBe("");
		expect(onChange).toHaveBeenCalledOnce();
		expect(list.hidden).toBe(true);
		expect(document.activeElement).toBe(trigger);
		expect(options[0].getAttribute("aria-selected")).toBe("true");
		expect(trigger.textContent).toContain("Follow connection");
		controller.dispose();
	});

	it("syncs selection across grouped options and keeps a disabled grouped menu closed", () => {
		const { menu, select, trigger, list, options, groupLabels } = groupedFixture("a1", true);
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		expect(trigger.disabled).toBe(true);
		expect(groupLabels).toHaveLength(2);
		trigger.click();
		key(trigger, "ArrowDown");
		expect(list.hidden).toBe(true);
		select.disabled = false;
		syncSelectMenuFromSelect({ menu, select });
		select.value = "b1";
		syncSelectMenuFromSelect({ menu, select });
		expect(trigger.disabled).toBe(false);
		expect(trigger.textContent).toContain("Beta one");
		expect(options[3].getAttribute("aria-selected")).toBe("true");
		expect(options[1].getAttribute("aria-selected")).toBe("false");
		trigger.click();
		expect(list.hidden).toBe(false);
		expect(document.activeElement).toBe(options[3]);
		controller.dispose();
	});

	it("keeps a disabled option visible but out of selection and keyboard traversal", () => {
		const root = document.createElement("div");
		root.innerHTML = `
			<select hidden aria-hidden="true" tabindex="-1">
				<option value="">默认待机</option>
				<option value="retired" selected disabled>不可用：retired</option>
				<option value="expression-pop">Pop</option>
			</select>
			${renderSelectMenu({
				options: [
					{ value: "", label: "默认待机" },
					{ value: "retired", label: "不可用：retired", disabled: true },
					{ value: "expression-pop", label: "Pop" },
				],
				currentValue: "retired",
				ariaLabel: "动作模板",
				menuAttribute: "data-test-menu",
			})}
		`;
		document.body.append(root);
		const select = root.querySelector<HTMLSelectElement>("select")!;
		select.value = "retired";
		const menu = root.querySelector<HTMLElement>("[data-test-menu]")!;
		const trigger = menu.querySelector<HTMLButtonElement>("[data-select-menu-trigger]")!;
		const options = Array.from(menu.querySelectorAll<HTMLButtonElement>("[data-select-menu-option]"));
		const controller = createSelectMenuController({ menus: [menu] });
		controller.mountSelectMenu({ menu, select });
		const onChange = vi.fn();
		select.addEventListener("change", onChange);
		// 失效项仍如实表达当前值，但不参与点击与键盘序列。
		expect(trigger.textContent).toContain("不可用：retired");
		expect(options[1].disabled).toBe(true);
		expect(options[1].getAttribute("aria-selected")).toBe("true");
		trigger.click();
		expect(document.activeElement).toBe(options[0]);
		key(options[0], "ArrowDown");
		expect(document.activeElement).toBe(options[2]);
		options[1].click();
		expect(select.value).toBe("retired");
		expect(onChange).not.toHaveBeenCalled();
		controller.dispose();
	});
});
