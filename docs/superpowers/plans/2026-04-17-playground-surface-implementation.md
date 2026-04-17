# Playground Surface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a lightweight standalone playground page that developers can use to host temporary UI demos through a small registry and one starter demo.

**Architecture:** Extend the existing `view=` switch in `src/main.ts` with a dedicated `playground` route and mount a self-contained playground app module. Keep the surface isolated from Tauri windows, runtime logic, and shared preferences by using local-only DOM state plus a static registry of demo definitions.

**Tech Stack:** Vanilla TypeScript, existing `src/main.ts` mount pattern, shared `src/styles.css`, Vitest with jsdom.

---

### Task 1: Add the demo registry contract

**Files:**
- Create: `src/pet-playground-registry.ts`
- Test: `src/pet-playground-registry.test.ts`

- [ ] **Step 1: Write the failing registry test**

```ts
import { describe, expect, it } from 'vitest';
import {
	PET_PLAYGROUND_DEFAULT_DEMO_ID,
	PET_PLAYGROUND_DEMOS,
	getPetPlaygroundDemoById,
} from './pet-playground-registry';

describe('pet-playground-registry', () => {
	it('exports one starter demo with a stable default id', () => {
		expect(PET_PLAYGROUND_DEMOS).toHaveLength(1);
		expect(PET_PLAYGROUND_DEFAULT_DEMO_ID).toBe('starter-counter');

		const ids = PET_PLAYGROUND_DEMOS.map((demo) => demo.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(getPetPlaygroundDemoById(PET_PLAYGROUND_DEFAULT_DEMO_ID)?.label).toBe('Starter Counter');
	});
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-playground-registry.test.ts`
Expected: FAIL with an import or symbol error because the registry module does not exist yet.

- [ ] **Step 3: Add the minimal registry module**

```ts
export interface PetPlaygroundDemoDefinition {
	id: string;
	label: string;
	description: string;
	render(): string;
	setup(container: HTMLElement): () => void;
}

export const PET_PLAYGROUND_DEFAULT_DEMO_ID = 'starter-counter';

export const PET_PLAYGROUND_DEMOS: PetPlaygroundDemoDefinition[] = [
	{
		id: PET_PLAYGROUND_DEFAULT_DEMO_ID,
		label: 'Starter Counter',
		description: 'A tiny local-state demo that proves the playground registry and stage work.',
		render: () => `
			<section class="pet-playground-demo" data-playground-demo-root>
				<p class="pet-playground-demo__eyebrow">Starter demo</p>
				<h2 class="pet-playground-demo__title">Local counter</h2>
				<p class="pet-playground-demo__copy">This starter keeps all state inside the playground page.</p>
				<div class="pet-playground-demo__card">
					<p class="pet-playground-demo__value" data-playground-counter-value>0</p>
					<button class="pet-playground-demo__button" type="button" data-playground-counter-increment>Increment</button>
				</div>
			</section>
		`.trim(),
		setup: (container) => {
			const value = container.querySelector<HTMLElement>('[data-playground-counter-value]');
			const button = container.querySelector<HTMLButtonElement>('[data-playground-counter-increment]');

			if (!value || !button) {
				throw new Error('Starter playground demo failed to mount');
			}

			let count = 0;
			const handleClick = (): void => {
				count += 1;
				value.textContent = String(count);
			};

			button.addEventListener('click', handleClick);

			return () => {
				button.removeEventListener('click', handleClick);
			};
		},
	},
];

export function getPetPlaygroundDemoById(id: string | null): PetPlaygroundDemoDefinition | undefined {
	if (!id) {
		return undefined;
	}

	return PET_PLAYGROUND_DEMOS.find((demo) => demo.id === id);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/pet-playground-registry.test.ts`
Expected: PASS with one passing test for the exported demo registry.


### Task 2: Mount the standalone playground surface

**Files:**
- Create: `src/pet-playground-app.ts`
- Test: `src/pet-playground-app.test.ts`

- [ ] **Step 1: Write the failing playground app test**

```ts
// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { mountPetPlaygroundApp } from './pet-playground-app';

describe('pet-playground-app', () => {
	afterEach(() => {
		window.history.replaceState({}, '', 'http://localhost:3000/');
	});

	it('renders the standalone playground shell and starter demo by default', () => {
		const root = document.createElement('div');

		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-playground-shell]')).not.toBeNull();
		expect(root.querySelectorAll('[data-playground-demo-nav]').length).toBe(1);
		expect(root.querySelector('[data-playground-demo-stage]')?.textContent).toContain('Local counter');
		expect(root.querySelector('[data-playground-counter-value]')?.textContent).toBe('0');
	});

	it('uses the demo query when it matches a registered demo and falls back when it does not', () => {
		const root = document.createElement('div');

		window.history.replaceState({}, '', 'http://localhost:3000/?view=playground&demo=missing-demo');
		mountPetPlaygroundApp(root);

		expect(root.querySelector('[data-playground-demo-stage]')?.textContent).toContain('Local counter');
	});

	it('keeps starter demo state local to the mounted page', () => {
		const root = document.createElement('div');

		mountPetPlaygroundApp(root);

		root.querySelector<HTMLButtonElement>('[data-playground-counter-increment]')?.click();
		root.querySelector<HTMLButtonElement>('[data-playground-counter-increment]')?.click();

		expect(root.querySelector('[data-playground-counter-value]')?.textContent).toBe('2');
	});
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-playground-app.test.ts`
Expected: FAIL with an import or symbol error because `mountPetPlaygroundApp` does not exist yet.

- [ ] **Step 3: Add the minimal standalone playground app**

```ts
import {
	PET_PLAYGROUND_DEFAULT_DEMO_ID,
	PET_PLAYGROUND_DEMOS,
	getPetPlaygroundDemoById,
} from './pet-playground-registry';

function resolveInitialDemoId(): string {
	const url = new URL(window.location.href);
	return getPetPlaygroundDemoById(url.searchParams.get('demo'))?.id ?? PET_PLAYGROUND_DEFAULT_DEMO_ID;
}

function renderPlaygroundNav(activeDemoId: string): string {
	return PET_PLAYGROUND_DEMOS.map((demo) => `
		<button
			class="pet-playground-nav__action"
			type="button"
			data-playground-demo-nav="${demo.id}"
			aria-pressed="${demo.id === activeDemoId ? 'true' : 'false'}"
		>
			<span class="pet-playground-nav__label">${demo.label}</span>
			<span class="pet-playground-nav__copy">${demo.description}</span>
		</button>
	`).join('');
}

export function mountPetPlaygroundApp(root: HTMLElement): () => void {
	let cleanupActiveDemo = (): void => {};
	let activeDemoId = resolveInitialDemoId();

	root.innerHTML = `
		<div class="pet-playground-shell" data-playground-shell>
			<aside class="pet-playground-nav" data-playground-nav>
				<div class="pet-playground-nav__header">
					<p class="pet-playground-nav__eyebrow">UI Playground</p>
					<h1 class="pet-playground-nav__title">Temporary demo surfaces</h1>
					<p class="pet-playground-nav__intro">Use this page to host small browser-only UI experiments.</p>
				</div>
				<div class="pet-playground-nav__list" data-playground-nav-list></div>
			</aside>
			<main class="pet-playground-stage" data-playground-demo-stage></main>
		</div>
	`.trim();

	const navList = root.querySelector<HTMLElement>('[data-playground-nav-list]');
	const stage = root.querySelector<HTMLElement>('[data-playground-demo-stage]');

	if (!navList || !stage) {
		throw new Error('Playground app failed to mount');
	}

	const syncUrl = (): void => {
		const url = new URL(window.location.href);
		url.searchParams.set('view', 'playground');
		url.searchParams.set('demo', activeDemoId);
		window.history.replaceState({}, '', url.toString());
	};

	const render = (): void => {
		const activeDemo = getPetPlaygroundDemoById(activeDemoId) ?? getPetPlaygroundDemoById(PET_PLAYGROUND_DEFAULT_DEMO_ID);

		if (!activeDemo) {
			throw new Error('Default playground demo is missing');
		}

		cleanupActiveDemo();
		navList.innerHTML = renderPlaygroundNav(activeDemo.id);
		stage.innerHTML = activeDemo.render();
		cleanupActiveDemo = activeDemo.setup(stage);
		syncUrl();

		for (const button of navList.querySelectorAll<HTMLButtonElement>('[data-playground-demo-nav]')) {
			button.addEventListener('click', handleNavClick);
		}
	};

	const handleNavClick = (event: Event): void => {
		const button = event.currentTarget as HTMLButtonElement;
		const nextDemoId = button.dataset.playgroundDemoNav;

		if (!nextDemoId || nextDemoId === activeDemoId) {
			return;
		}

		activeDemoId = nextDemoId;
		render();
	};

	render();

	return () => {
		for (const button of navList.querySelectorAll<HTMLButtonElement>('[data-playground-demo-nav]')) {
			button.removeEventListener('click', handleNavClick);
		}
		cleanupActiveDemo();
	};
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/pet-playground-app.test.ts`
Expected: PASS with the standalone shell, fallback, and local-state tests green.


### Task 3: Wire the new `view=playground` entry

**Files:**
- Modify: `src/main.ts:1-40`
- Test: `src/pet-playground-app.test.ts`

- [ ] **Step 1: Add a failing route-level test**

```ts
	it('preserves the playground route when the app mounts with no explicit demo query', () => {
		const root = document.createElement('div');

		window.history.replaceState({}, '', 'http://localhost:3000/?view=playground');
		mountPetPlaygroundApp(root);

		const url = new URL(window.location.href);
		expect(url.searchParams.get('view')).toBe('playground');
		expect(url.searchParams.get('demo')).toBe('starter-counter');
	});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/pet-playground-app.test.ts`
Expected: FAIL because the mount does not yet normalize the route query.

- [ ] **Step 3: Add the `main.ts` route branch and route normalization**

```ts
import { mountPetPlaygroundApp } from './pet-playground-app';

if (view === 'playground') {
	mountPetPlaygroundApp(app);
	return;
}
```

```ts
const syncUrl = (): void => {
	const url = new URL(window.location.href);
	url.searchParams.set('view', 'playground');
	url.searchParams.set('demo', activeDemoId);
	window.history.replaceState({}, '', url.toString());
};
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/pet-playground-app.test.ts`
Expected: PASS with the route-normalization assertion green.


### Task 4: Add lightweight playground styles and CSS contract coverage

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Add failing style-contract assertions**

```ts
	it('styles the playground as a restrained light-surface demo shell', () => {
		expectRuleContains('.pet-playground-shell', [
			/display:\s*grid;/,
			/grid-template-columns:\s*280px\s+minmax\(0,\s*1fr\);/,
			/background:\s*#f5f5f7;/,
			/color:\s*#1d1d1f;/,
		]);

		expectRuleContains('.pet-playground-nav__action', [
			/min-height:\s*64px;/,
			/border-radius:\s*12px;/,
			/background:\s*#ffffff;/,
		]);

		expectRuleContains('.pet-playground-stage', [
			/display:\s*grid;/,
			/place-items:\s*center;/,
			/padding:\s*40px;/,
		]);

		expect(styles).not.toMatch(/\.pet-playground-toolbar\s*\{/);
	});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/styles.test.ts`
Expected: FAIL because the playground selectors are not present in `src/styles.css` yet.

- [ ] **Step 3: Add the minimal playground styles**

```css
.pet-playground-shell {
	display: grid;
	grid-template-columns: 280px minmax(0, 1fr);
	min-height: 100vh;
	background: #f5f5f7;
	color: #1d1d1f;
}

.pet-playground-nav {
	display: flex;
	flex-direction: column;
	gap: 20px;
	padding: 32px 20px;
	border-right: 1px solid rgba(29, 29, 31, 0.08);
	background: #fbfbfd;
}

.pet-playground-nav__list {
	display: flex;
	flex-direction: column;
	gap: 12px;
	}

.pet-playground-nav__action {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 6px;
	min-height: 64px;
	padding: 14px 16px;
	border: 1px solid rgba(29, 29, 31, 0.08);
	border-radius: 12px;
	background: #ffffff;
	color: inherit;
	text-align: left;
	}

.pet-playground-stage {
	display: grid;
	place-items: center;
	padding: 40px;
	}

.pet-playground-demo__card {
	display: grid;
	gap: 16px;
	padding: 24px;
	border: 1px solid rgba(29, 29, 31, 0.08);
	border-radius: 20px;
	background: #ffffff;
	box-shadow: rgba(0, 0, 0, 0.08) 0 12px 32px;
	}

.pet-playground-demo__button {
	padding: 10px 14px;
	border: 1px solid transparent;
	border-radius: 999px;
	background: #0071e3;
	color: #ffffff;
	}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/styles.test.ts`
Expected: PASS with the new playground CSS contract assertions green.


### Task 5: Run focused and full verification

**Files:**
- Test: `src/pet-playground-registry.test.ts`
- Test: `src/pet-playground-app.test.ts`
- Test: `src/styles.test.ts`
- Modify if needed: `src/main.ts`, `src/pet-playground-registry.ts`, `src/pet-playground-app.ts`, `src/styles.css`

- [ ] **Step 1: Run the focused playground tests**

Run: `npx vitest run src/pet-playground-registry.test.ts src/pet-playground-app.test.ts src/styles.test.ts`
Expected: PASS with all targeted playground checks green.

- [ ] **Step 2: Run the full test suite**

Run: `npm test`
Expected: PASS with no regressions in existing surfaces.

- [ ] **Step 3: Run the production build**

Run: `npm run build`
Expected: PASS with `tsc && vite build` completing successfully.

- [ ] **Step 4: Manually sanity-check the browser route**

Run: `npm run dev`
Then open: `http://localhost:1420/?view=playground`
Expected: the standalone playground shell appears, the starter counter demo renders, and incrementing the button changes only the local on-page value.
