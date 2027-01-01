import type { PetPlaygroundDemoDefinition } from './pet-playground-registry';
import { createBounceMotion, type BounceMode } from './touch-bounce';
import { mountBounceScene, scenes } from './touch-bounce-scene';

const defaultMode: BounceMode = 'C';

const modes = {
	A: ['轻跳', '整体向上弹起再落下'],
	B: ['轻压', '脚底不动，身体下压后回弹'],
	C: ['偏转', '轻压时向触点另一侧微倾'],
};

function render() {
	return `
	<section class="pet-touch-lab" aria-label="小 Z 轻弹试验">
		<div class="pet-touch-lab__preview">
			<header>
				<strong>小 Z</strong>
				<select aria-label="试验画面">${Object.entries(scenes).map(([id, label]) =>
					`<option value="${id}">${label}</option>`).join('')}</select>
				<span data-count>触碰 0 次</span>
			</header>
			<div class="pet-touch-lab__stage">
				<canvas width="458" height="612" role="button" tabindex="0" aria-label="轻触小 Z"></canvas>
				<svg data-flash aria-hidden="true" viewBox="-24 -24 48 48" width="48" height="48">
					${Array.from({length: 6}, (_, i) => `<path d="M0 -13v-6" transform="rotate(${i * 60 + 15})" />`).join('')}
				</svg>
				<span role="status" data-message></span>
			</div>
			<footer>
				<button type="button" class="pet-ui-button pet-ui-button--ghost" data-pause>暂停</button>
				<button type="button" class="pet-ui-button" data-replay>重播</button>
				<input type="range" min="0" value="0" data-seek aria-label="定位短片并暂停" />
				<span data-time></span>
			</footer>
		</div>
		<div class="pet-touch-lab__controls">
			<h1>轻弹手感</h1>
			<p>直接点小 Z，按 A / B / C 换手感。</p>
			<div role="group" aria-label="轻弹方式">
				${Object.entries(modes).map(([id, [name, hint]]) => `
					<button class="pet-ui-button" type="button" data-mode="${id}" aria-pressed="${id === defaultMode}">
						<kbd>${id}</kbd><span>${name}<small>${hint}</small></span>
					</button>`).join('')}
			</div>
			<label>力度 <output data-strength-label></output>
				<input type="range" aria-label="力度" data-strength min="25" max="200" step="5" value="100" />
			</label>
			<label>时长 <output data-duration-label></output>
				<input type="range" aria-label="时长" data-duration min="140" max="460" step="10" value="260" />
			</label>
			<label>触点亮线<input type="checkbox" role="switch" data-lines checked /></label>
			<p data-reduced hidden>已开启减少动态效果，仅显示静态触点。</p>
			<footer>
				<button class="pet-ui-button" type="button" data-reset>恢复默认</button>
				<button class="pet-ui-button pet-ui-button--primary" type="button" data-copy>复制参数</button>
			</footer>
			<span role="status" data-copy-result></span>
		</div>
	</section>`;
}

function setup(root: HTMLElement) {
	const canvas = root.querySelector('canvas')!;
	const flash = root.querySelector<SVGElement>('[data-flash]')!;
	const modesUI = root.querySelectorAll<HTMLButtonElement>('[data-mode]');
	const strength = root.querySelector<HTMLInputElement>('[data-strength]')!;
	const duration = root.querySelector<HTMLInputElement>('[data-duration]')!;
	const lines = root.querySelector<HTMLInputElement>('[data-lines]')!;
	const result = root.querySelector<HTMLElement>('[data-copy-result]')!;
	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
	const motion = createBounceMotion(canvas);
	let sparkle: Animation | undefined;
	let mode: BounceMode = defaultMode;
	let count = 0;
	function resetMotion() {
		motion.reset();
		sparkle?.cancel();
	}
	const scene = mountBounceScene(root, canvas, resetMotion);
	function sync() {
		for (const button of modesUI) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
		root.querySelector('[data-strength-label]')!.textContent = `${strength.value}%`;
		root.querySelector('[data-duration-label]')!.textContent = `${duration.value} ms`;
		root.querySelector<HTMLElement>('[data-reduced]')!.hidden = !reduced.matches;
		result.textContent = '';
	}
	for (const button of modesUI) button.onclick = () => { mode = button.dataset.mode as BounceMode; sync(); };
	strength.oninput = duration.oninput = lines.onchange = sync;
	root.querySelector<HTMLButtonElement>('[data-reset]')!.onclick = () => {
		mode = defaultMode;
		strength.value = strength.defaultValue;
		duration.value = duration.defaultValue;
		lines.checked = lines.defaultChecked;
		sync();
	};
	root.querySelector<HTMLButtonElement>('[data-copy]')!.onclick = async () => {
		const description = `${mode} ${modes[mode][0]} · 力度 ${strength.value}% · ${duration.value} ms · 触点亮线${lines.checked ? '开' : '关'}`;
		try {
			await navigator.clipboard.writeText(description);
			result.textContent = '已复制';
		} catch {
			result.textContent = description;
		}
	};
	function key(event: KeyboardEvent) {
		if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLSelectElement) return;
		const code = event.key.toUpperCase();
		if (code === 'A' || code === 'B' || code === 'C') { mode = code; sync(); }
		if (event.target === canvas && (code === ' ' || code === 'ENTER')) {
			event.preventDefault();
			if (!event.repeat) canvas.click();
		}
	}
	let down: { x: number; y: number } | undefined;
	canvas.onpointerdown = e => { down = { x: e.clientX, y: e.clientY }; };
	canvas.onclick = event => {
		const pointer = event.detail !== 0;
		if (pointer && down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
		// offsetX/Y are in canvas-local CSS pixels, including during a previous tap.
		const x = pointer ? event.offsetX / canvas.clientWidth : 0.5;
		if (pointer && !scene.hit(x, event.offsetY / canvas.clientHeight)) return;
		root.querySelector('[data-count]')!.textContent = `触碰 ${++count} 次`;
		if (!reduced.matches) motion.tap(mode, strength.valueAsNumber / 100, duration.valueAsNumber, x);
		if (!lines.checked && !reduced.matches) return;
		const box = canvas.parentElement!.getBoundingClientRect();
		flash.style.left = `${pointer ? event.clientX - box.left : box.width / 2}px`;
		flash.style.top = `${pointer ? event.clientY - box.top : box.height / 2}px`;
		sparkle?.cancel();
		sparkle = flash.animate(reduced.matches ? [{opacity: 1}, {opacity: 1}] : [
			{ opacity: 1, transform: 'scale(0.55)' }, { opacity: 0, transform: 'scale(1.15)' },
		], { duration: 210, easing: 'ease-out' });
	};
	sync();
	window.addEventListener('keydown', key);
	reduced.addEventListener('change', sync);
	return () => {
		window.removeEventListener('keydown', key);
		reduced.removeEventListener('change', sync);
		scene.destroy();
		resetMotion();
	};
}

/** Temporary hand-feel trial for ZP-2027-0004. No desktop profile or action dispatch. */
export const petPlaygroundTouchBounceDemo: PetPlaygroundDemoDefinition = {
	id: 'touch-bounce', label: '轻弹手感', description: '在小 Z 的静图和短片上比较三种触摸反馈', render, setup,
};
