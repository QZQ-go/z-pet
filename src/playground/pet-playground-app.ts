import {
	getPetPlaygroundDemoById,
	PET_PLAYGROUND_DEFAULT_DEMO_ID,
	PET_PLAYGROUND_DEMOS,
} from './pet-playground-registry';

function resolveInitialDemoId(): string {
	const url = new URL(window.location.href);
	return getPetPlaygroundDemoById(url.searchParams.get('demo'))?.id ?? PET_PLAYGROUND_DEFAULT_DEMO_ID;
}

function resolveInitialFrame(): 'default' | 'standalone' {
	const url = new URL(window.location.href);
	return url.searchParams.get('frame') === 'standalone' ? 'standalone' : 'default';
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
	const activeFrame = resolveInitialFrame();
	document.body.dataset.playgroundSelection = 'text';

	const standaloneTitlebar =
		activeFrame === 'standalone'
			? `
			<div class="pet-playground-titlebar" data-playground-standalone-titlebar>
				<div class="pet-shell-titlebar-drag-region" data-tauri-drag-region aria-hidden="true"></div>
				<a
					class="pet-ui-button pet-ui-button--ghost pet-playground-titlebar__back"
					data-tauri-drag-region="false"
					href="?view=console&section=blueprint"
				>返回控制台</a>
				<div class="pet-playground-titlebar__slot" data-playground-titlebar-slot data-tauri-drag-region="false"></div>
			</div>
		`
			: '';

	root.innerHTML = `
		<div class="pet-playground-shell" data-playground-shell data-playground-frame="${activeFrame}">
			${standaloneTitlebar}
			<aside class="pet-playground-nav" data-playground-nav>
				<div class="pet-playground-nav__header">
					<p class="pet-playground-nav__eyebrow">内部审阅</p>
					<h1 class="pet-playground-nav__title">工作区蓝图</h1>
					<p class="pet-playground-nav__intro">用于验证当前工作区、共享组件和迁移中的 authoring surface。</p>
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
		if (activeFrame === 'standalone') {
			url.searchParams.set('frame', 'standalone');
		} else {
			url.searchParams.delete('frame');
		}
		window.history.replaceState({}, '', url.toString());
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

	const render = (): void => {
		const activeDemo =
			getPetPlaygroundDemoById(activeDemoId) ??
			getPetPlaygroundDemoById(PET_PLAYGROUND_DEFAULT_DEMO_ID);

		if (!activeDemo) {
			throw new Error('Default playground demo is missing');
		}

		cleanupActiveDemo();
		// A demo may move part of its chrome (e.g. compact tab bar) into the
		// standalone titlebar slot; reset it before mounting the next demo.
		root.querySelector('[data-playground-titlebar-slot]')?.replaceChildren();
		navList.innerHTML = renderPlaygroundNav(activeDemo.id);
		stage.innerHTML = activeDemo.render();
		cleanupActiveDemo = activeDemo.setup(stage);
		syncUrl();

		for (const button of navList.querySelectorAll<HTMLButtonElement>('[data-playground-demo-nav]')) {
			button.addEventListener('click', handleNavClick);
		}
	};

	render();

	return () => {
		for (const button of navList.querySelectorAll<HTMLButtonElement>('[data-playground-demo-nav]')) {
			button.removeEventListener('click', handleNavClick);
		}
		cleanupActiveDemo();
		delete document.body.dataset.playgroundSelection;
	};
}
