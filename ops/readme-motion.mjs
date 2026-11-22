#!/usr/bin/env node
/**
 * 录制 playground「动效片段」页面，产出 README / 宣传用的桌宠动图。
 *
 * 页面入口：`?view=playground&demo=motion-reel`。那一页挂的是应用运行时本身
 * （mountActionWorkflowPreview → createPetRuntime），所以录到的翻牌就是
 * `.pet-card__flip-layer` 的 680ms cubic-bezier(0.22, 1, 0.36, 1) transition，
 * 摸头也是真实的翻牌入场 / 回静息。这里只负责：注入套组素材、按固定节奏抓帧、
 * 按阶段重采样、交给 Pillow 编码。
 *
 * 用法：
 *   node ops/readme-motion.mjs --zpet local/pets/佩丽卡/exports/佩丽卡-v0.6.1.zpet \
 *     --out docs/assets/readme-pet-motion.webp
 *
 * 依赖：dev server（npm run dev）、ego-browser、带 WebP 的 Pillow（--python 指定，
 * 例如 z-pet-tool 的 venv）。
 */

import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** 场景里等真实播放推进的阶段；这些阶段按翻牌帧率采样，其余按静息帧率。 */
const FLIP_PHASES = new Set(['trigger', 'fallback']);

/** 套组素材在 cache 目录里的文件名。 */
const SCENE_IMAGES = {
	idle: 'idle',
	'head-pat': 'head-pat',
	working: 'working',
};

/**
 * 按阶段重采样：翻牌段用高帧率，静息 / 保持用低帧率。
 *
 * @param {{ at: number }[]} frames 抓帧时间线（毫秒，升序）
 * @param {{ idleFps?: number, flipFps?: number, phaseLog?: { at: number, phase: string }[] }} options
 * @returns {{ index: number, at: number, durationMs: number }[]}
 */
export function resampleCapturedFrames(frames, { idleFps = 10, flipFps = 20, phaseLog = [] } = {}) {
	if (frames.length === 0) return [];
	const idleInterval = 1000 / idleFps;
	const flipInterval = 1000 / flipFps;
	const sortedLog = [...phaseLog].sort((a, b) => a.at - b.at);
	const phaseAt = (t) => {
		let current = sortedLog[0]?.phase ?? 'idle';
		for (const entry of sortedLog) {
			if (entry.at > t) break;
			current = entry.phase;
		}
		return current;
	};
	const intervalAt = (t) => (FLIP_PHASES.has(phaseAt(t)) ? flipInterval : idleInterval);

	const kept = [0];
	let lastKeptAt = frames[0].at;
	for (let i = 1; i < frames.length; i += 1) {
		const frame = frames[i];
		// 取更紧的间隔，避免在阶段切换那一帧漏掉翻牌的起点。
		const interval = Math.min(intervalAt(frame.at), intervalAt(lastKeptAt));
		if (frame.at - lastKeptAt + 0.5 >= interval) {
			kept.push(i);
			lastKeptAt = frame.at;
		}
	}

	const lastCapture = frames[frames.length - 1].at;
	const plan = kept.map((index, position) => {
		const next = kept[position + 1];
		const end = next === undefined ? Math.max(frames[kept[kept.length - 1]].at + idleInterval, lastCapture) : frames[next].at;
		return { index, at: frames[index].at, durationMs: Math.max(10, Math.round(end - frames[index].at)) };
	});
	return plan;
}

/** 桌面套组落地 URL：素材走 dev server，路径放在 cache 里避免污染 assets。 */
export function buildSceneUrl({ baseUrl, imagePaths }) {
	const url = new URL(baseUrl);
	url.searchParams.set('idle', imagePaths.idle);
	url.searchParams.set('headPat', imagePaths['head-pat']);
	url.searchParams.set('working', imagePaths.working);
	return url.toString();
}

function parseArgs(argv) {
	const options = {
		zpet: null,
		out: 'docs/assets/readme-pet-motion.webp',
		baseUrl: 'http://127.0.0.1:1420/?view=playground&demo=motion-reel&frame=standalone',
		cacheDir: 'local/cache/readme-pet',
		framesDir: null,
		width: 200,
		quality: 66,
		alphaQuality: 60,
		idleFps: 10,
		flipFps: 20,
		maxMs: 25000,
		python: process.env.ZPET_MOTION_PYTHON ?? 'python3',
		keepFrames: false,
	};
	for (let i = 0; i < argv.length; i += 1) {
		const flag = argv[i];
		const value = argv[i + 1];
		switch (flag) {
			case '--zpet': options.zpet = value; i += 1; break;
			case '--out': options.out = value; i += 1; break;
			case '--base-url': options.baseUrl = value; i += 1; break;
			case '--cache-dir': options.cacheDir = value; i += 1; break;
			case '--frames-dir': options.framesDir = value; i += 1; break;
			case '--width': options.width = Number(value); i += 1; break;
			case '--quality': options.quality = Number(value); i += 1; break;
			case '--alpha-quality': options.alphaQuality = Number(value); i += 1; break;
			case '--idle-fps': options.idleFps = Number(value); i += 1; break;
			case '--flip-fps': options.flipFps = Number(value); i += 1; break;
			case '--max-ms': options.maxMs = Number(value); i += 1; break;
			case '--python': options.python = value; i += 1; break;
			case '--keep-frames': options.keepFrames = true; break;
			default:
				throw new Error(`未知参数：${flag}`);
		}
	}
	if (!options.zpet) throw new Error('缺少 --zpet');
	return options;
}

/** 从 .zpet 解出场景需要的三个素材，落到可被 dev server 访问的 cache 目录。 */
async function stageSuiteImages(zpetPath, cacheRoot) {
	const slug = path.basename(zpetPath).replace(/\.zpet$/i, '');
	const targetDir = path.resolve(cacheRoot, slug);
	await mkdir(targetDir, { recursive: true });

	const workDir = await mkdtemp(path.join(tmpdir(), 'zpet-motion-unzip-'));
	try {
		await execFileAsync('unzip', ['-o', '-q', zpetPath, '-d', workDir]);
		const manifest = JSON.parse(await readFile(path.join(workDir, 'manifest.json'), 'utf8'));
		const imagePaths = {};
		const slots = { idle: 'idle', 'head-pat': 'feedback-head-pat', working: 'working' };
		for (const [key, assetId] of Object.entries(slots)) {
			const entry = manifest.assets?.[assetId];
			if (!entry?.path) throw new Error(`套组缺少素材 ${assetId}`);
			const target = path.join(targetDir, `${SCENE_IMAGES[key]}.webp`);
			await copyFile(path.join(workDir, entry.path), target);
			imagePaths[key] = `/local/cache/readme-pet/${encodeURIComponent(slug)}/${SCENE_IMAGES[key]}.webp`;
		}
		return imagePaths;
	} finally {
		await rm(workDir, { recursive: true, force: true });
	}
}

function buildCaptureScript({ url, framesDir, maxMs }) {
	const config = JSON.stringify({ url, framesDir, maxMs });
	return `
const fs = await import("node:fs/promises");
const path = await import("node:path");
const config = ${config};

const task = await taskSpace("z-pet 动效录制");
const page = (await task.pages())[0] ?? (await task.newPage());
await page.goto(config.url, { timeout: 60000 });
await page.waitForFunction(() => Boolean(window.__zpetMotionReel), 30000);

// 只留角色：隐藏舞台路径外的兄弟节点，并把整条祖先链背景置透明。
const rect = await page.evaluate(async () => {
	const host = document.querySelector("[data-motion-reel-stage-host]");
	let el = host;
	while (el && el !== document.body) {
		if (el.parentElement) {
			for (const sibling of el.parentElement.children) {
				if (sibling !== el && sibling.tagName !== "SCRIPT") sibling.style.display = "none";
			}
		}
		el.style.background = "transparent";
		el = el.parentElement;
	}
	document.documentElement.style.background = "transparent";
	document.body.style.background = "transparent";
	// 隐藏兄弟节点会改变宿主尺寸，等运行时重新 fit 之后再量舞台。
	window.dispatchEvent(new Event("resize"));
	await new Promise((resolve) => setTimeout(resolve, 400));
	const stage = document.querySelector(".pet-stage");
	const r = stage.getBoundingClientRect();
	return { x: r.x, y: r.y, width: r.width, height: r.height };
});

await page.cdp("Emulation.setDefaultBackgroundColorOverride", {
	color: { r: 0, g: 0, b: 0, a: 0 },
});

// 动作姿态可能比待机高（工作中会抬手），余量要留够，否则头顶会被裁掉。
const margin = 48;
// clip 必须带 scale，否则 CDP 直接拒绝参数；实际像素会再乘页面 DPR。
const clip = {
	x: rect.x - margin,
	y: rect.y - margin,
	width: rect.width + margin * 2,
	height: rect.height + margin * 2,
	scale: 1,
};

await fs.mkdir(config.framesDir, { recursive: true });
await page.evaluate(() => window.__zpetMotionReel.restart());
const startedAt = Date.now();
const frames = [];
while (Date.now() - startedAt < config.maxMs) {
	const at = Date.now() - startedAt;
	const shot = await page.cdp("Page.captureScreenshot", {
		format: "png",
		clip,
		captureBeyondViewport: false,
		optimizeForSpeed: true,
	});
	const file = path.join(config.framesDir, String(frames.length).padStart(4, "0") + ".png");
	await fs.writeFile(file, Buffer.from(shot.data, "base64"));
	frames.push({ file, at });
	if ((await page.evaluate(() => window.__zpetMotionReel.cycleCount())) >= 1) break;
}

const summary = await page.evaluate(() => ({
	phaseLog: window.__zpetMotionReel.phaseLog(),
	sceneDurationMs: window.__zpetMotionReel.sceneDurationMs(),
	error: window.__zpetMotionReel.lastError,
}));
await fs.writeFile(
	path.join(config.framesDir, "capture.json"),
	JSON.stringify({ frames, ...summary }, null, 2),
);
console.log(JSON.stringify({ captured: frames.length, rect, ...summary }));
await task.finish({ keep: [] });
`;
}

async function captureWithBrowser(options, imagePaths, framesDir) {
	const url = buildSceneUrl({ baseUrl: options.baseUrl, imagePaths });
	await new Promise((resolve, reject) => {
		const child = execFile('ego-browser', ['nodejs'], { maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
			if (stdout) process.stdout.write(stdout);
			if (stderr) process.stderr.write(stderr);
			if (error) reject(error);
			else resolve();
		});
		child.stdin.end(buildCaptureScript({ url, framesDir, maxMs: options.maxMs }));
	});
	const capture = JSON.parse(await readFile(path.join(framesDir, 'capture.json'), 'utf8'));
	if (capture.error) throw new Error(`场景中断：${capture.error}`);
	return capture;
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const workDir = await mkdtemp(path.join(tmpdir(), 'zpet-motion-'));
	const framesDir = options.framesDir ?? path.join(workDir, 'frames');

	try {
		const imagePaths = await stageSuiteImages(path.resolve(options.zpet), options.cacheDir);
		const capture = await captureWithBrowser(options, imagePaths, framesDir);
		const plan = resampleCapturedFrames(capture.frames, {
			idleFps: options.idleFps,
			flipFps: options.flipFps,
			phaseLog: capture.phaseLog,
		});
		if (plan.length === 0) throw new Error('没有抓到任何帧');

		const keptManifest = {
			frames: plan.map((frame, order) => ({
				at: frame.at,
				durationMs: frame.durationMs,
				index: order,
				capturedIndex: frame.index,
			})),
		};
		const keptDir = path.join(framesDir, 'kept');
		await mkdir(keptDir, { recursive: true });
		for (const [order, frame] of plan.entries()) {
			await copyFile(capture.frames[frame.index].file, path.join(keptDir, `${String(order).padStart(4, '0')}.png`));
		}
		await writeFile(path.join(keptDir, 'frames.json'), JSON.stringify(keptManifest, null, 2));

		const outPath = path.resolve(options.out);
		const { stdout } = await execFileAsync(options.python, [
			path.join(path.dirname(new URL(import.meta.url).pathname), 'readme-motion-encode.py'),
			'--frames', keptDir,
			'--out', outPath,
			'--width', String(options.width),
			'--quality', String(options.quality),
			'--alpha-quality', String(options.alphaQuality),
		]);
		process.stdout.write(stdout);
		console.log(
			`抓帧 ${capture.frames.length} 张 / 保留 ${plan.length} 帧 + ${Math.round(capture.sceneDurationMs)}ms 场景 → ${outPath}`,
		);
		if (!options.keepFrames) await rm(framesDir, { recursive: true, force: true });
	} finally {
		await rm(workDir, { recursive: true, force: true });
	}
}

if (import.meta.url === `file://${process.argv[1]}`) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	});
}
