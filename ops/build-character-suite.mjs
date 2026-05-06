#!/usr/bin/env node
/**
 * build-character-suite.mjs
 *
 * 从源素材目录生成符合当前 `.zpet` portable suite package 规范的套组包。
 * 输出产物可通过应用内 `.zpet` 导入流程直接导入。
 *
 * 用法：
 *   node ops/build-character-suite.mjs --character ganyu
 *   node ops/build-character-suite.mjs --character firefly
 *   node ops/build-character-suite.mjs --character ganyu --source-dir /path/to/assets
 *   node ops/build-character-suite.mjs --character firefly --output-dir ./dist
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

// ---------------------------------------------------------------------------
// Built-in action group definitions (mirrors pet-action-editor-model.ts)
// ---------------------------------------------------------------------------

const DEFAULT_ACTION_DURATION_MS = 5000;

const BUILTIN_ACTION_GROUPS = [
  { id: 'idle', stateGroupId: 'idle', visualSlot: 'idle', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'rest-phone', stateGroupId: 'free-activity', visualSlot: 'rest-phone', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'rest-tiptoe', stateGroupId: 'free-activity', visualSlot: 'rest-tiptoe', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'rest-popsicle', stateGroupId: 'free-activity', visualSlot: 'rest-popsicle', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'rest-looking', stateGroupId: 'free-activity', visualSlot: 'rest-looking', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'feedback-head-pat', stateGroupId: 'user-feedback', visualSlot: 'feedback-head-pat', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'feedback-shy', stateGroupId: 'user-feedback', visualSlot: 'feedback-shy', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'feedback-phone-call', stateGroupId: 'user-feedback', visualSlot: 'feedback-phone-call', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'expression', stateGroupId: 'expression', visualSlot: 'expression', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'expression-singing', stateGroupId: 'expression', visualSlot: 'expression-singing', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'expression-crying', stateGroupId: 'expression', visualSlot: 'expression-crying', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'expression-angry', stateGroupId: 'expression', visualSlot: 'expression-angry', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
  { id: 'working', stateGroupId: 'working', visualSlot: 'working', durationMs: DEFAULT_ACTION_DURATION_MS, selectedAppliedActionId: null },
];

// ---------------------------------------------------------------------------
// Character configurations
// ---------------------------------------------------------------------------

const CHARACTER_CONFIGS = {
  ganyu: {
    suiteName: 'Q版甘雨',
    defaultSourceDir: '/Users/qzq/Pictures/Z-Pet图像资源/Q版甘雨-素材导出',
    slotFileNames: {
      idle: 'Q版甘雨.webp',
      working: 'Q版甘雨（工作态）.webp',
      'rest-phone': 'Q版甘雨（休息态-玩手机）.webp',
      'rest-popsicle': 'Q版甘雨（休息态-吃冰棍）.webp',
      'rest-looking': 'Q版甘雨（休息态-张望-2）.webp',
      'rest-tiptoe': 'Q版甘雨（休息态-踮脚观察【Hephaestu】）.webp',
      'feedback-shy': 'Q版甘雨（触发态-害羞）.webp',
      'feedback-phone-call': 'Q版甘雨（触发态-打电话）.webp',
      'feedback-head-pat': 'Q版甘雨（触发态-摸头-3）.webp',
      expression: 'Q版甘雨（表情-星星眼-2）.webp',
      'expression-singing': 'Q版甘雨（表情-唱歌-3）.webp',
      'expression-crying': 'Q版甘雨（表情-大哭-2）.webp',
      'expression-angry': 'Q版甘雨（表情-生气）.webp',
    },
  },
  firefly: {
    suiteName: 'Q版流萤',
    defaultSourceDir: '/Users/qzq/Pictures/Z-Pet图像资源/Q版流萤-素材导出',
    slotFileNames: {
      idle: 'Q版流萤（表情-星星眼）.webp',
      working: 'Q版流萤（工作态）.webp',
      'rest-phone': 'Q版流萤（休息态-玩手机）.webp',
      'rest-popsicle': 'Q版流萤（休息态-吃冰棍）.webp',
      'rest-looking': 'Q版流萤（休息态-张望-2）.webp',
      'rest-tiptoe': 'Q版流萤（休息态-踮脚观察【Hephaestu】-2）.webp',
      'feedback-shy': 'Q版流萤（触发态-害羞-2）.webp',
      'feedback-phone-call': 'Q版流萤（触发态-打电话-3）.webp',
      'feedback-head-pat': 'Q版流萤（触发态-摸头）.webp',
      expression: 'Q版流萤（表情-星星眼-2）.webp',
      'expression-singing': 'Q版流萤（表情-唱歌）.webp',
      'expression-crying': 'Q版流萤（表情-大哭）.webp',
      'expression-angry': 'Q版流萤（表情-生气）.webp',
    },
  },
};

const SUPPORTED_EXTENSIONS = new Set(['.webp', '.png']);

// ---------------------------------------------------------------------------
// Core functions
// ---------------------------------------------------------------------------

/**
 * Create an import plan from source directory file listing.
 * Returns all assets (bound to slots + unbound gallery extras).
 */
export function createBuildPlan(fileNames, config) {
  const slotByFileName = new Map(
    Object.entries(config.slotFileNames).map(([slot, fileName]) => [fileName, slot]),
  );

  const assets = fileNames
    .filter((fileName) => {
      const ext = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
      return SUPPORTED_EXTENSIONS.has(ext);
    })
    .sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
    .map((fileName) => {
      const slot = slotByFileName.get(fileName) ?? null;
      const packageAssetId = slot ?? `gallery-${stableFragment(fileName)}`;
      return {
        fileName,
        slot,
        packageAssetId,
        galleryId: `gallery-${stableFragment(fileName)}`,
      };
    });

  const fileNameSet = new Set(assets.map((asset) => asset.fileName));
  const boundSlots = Object.fromEntries(
    Object.entries(config.slotFileNames).filter(([, fileName]) => fileNameSet.has(fileName)),
  );

  return { assets, boundSlots };
}

/**
 * Build manifest.json content following the `.zpet` manifest schema.
 */
export function buildManifest(config, plan, assetEntries) {
  const appearanceRefs = {};
  const galleryItems = [];

  for (const asset of plan.assets) {
    const entry = assetEntries[asset.packageAssetId];
    if (!entry) {
      continue;
    }

    const galleryItem = {
      id: asset.galleryId,
      name: asset.fileName.replace(/\.webp$/u, '').replace(/\.png$/u, ''),
      originalImageName: asset.fileName,
      userImageName: '',
      src: '',
      assetRef: { type: 'package', assetId: asset.packageAssetId },
    };
    galleryItems.push(galleryItem);

    if (asset.slot) {
      appearanceRefs[asset.slot] = { type: 'package', assetId: asset.packageAssetId };
    }
  }

  return {
    format: 'z-pet-suite',
    version: 1,
    suite: {
      name: config.suiteName,
      restConfig: {
        idleRestDelayMs: 12000,
        idleRestDelayJitterMs: 5000,
        restDurationMs: 4500,
        restDurationJitterMs: 3000,
      },
      appearanceSources: {},
      appearanceRefs,
      actionEditorActionGroupSettings: {},
      actionGroups: BUILTIN_ACTION_GROUPS,
      createdActionGroups: [],
      removedActionEditorActionGroupIds: [],
      galleryItems,
    },
    assets: Object.fromEntries(
      Object.entries(assetEntries).map(([assetId, entry]) => [
        assetId,
        {
          path: entry.path,
          mime: entry.mime,
          sha256: entry.sha256,
          size: entry.size,
        },
      ]),
    ),
  };
}

/**
 * Read source files and compute sha256 + size for each asset.
 */
export function readAssetEntries(sourceDirectory, plan) {
  const entries = {};

  for (const asset of plan.assets) {
    const sourcePath = join(sourceDirectory, asset.fileName);
    if (!existsSync(sourcePath)) {
      continue;
    }

    const bytes = readFileSync(sourcePath);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const ext = asset.fileName.slice(asset.fileName.lastIndexOf('.')).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : 'image/webp';

    entries[asset.packageAssetId] = {
      path: `assets/${asset.packageAssetId}.${ext.slice(1)}`,
      mime,
      sha256,
      size: bytes.byteLength,
      bytes,
    };
  }

  return entries;
}

/**
 * Serialize manifest + assets into a `.zpet` zip archive.
 */
export function buildZpetArchive(manifest, assetEntries) {
  const FIXED_MTIME = new Date('1980-01-01T00:00:00Z');
  const entries = {
    'manifest.json': [strToU8(JSON.stringify(manifest, null, 2)), { level: 6, mtime: FIXED_MTIME }],
  };

  for (const entry of Object.values(assetEntries)) {
    if (!isSafeArchiveAssetPath(entry.path)) {
      throw new Error(`不安全的资源路径: ${entry.path}`);
    }
    entries[entry.path] = [entry.bytes, { level: 0, mtime: FIXED_MTIME }];
  }

  return zipSync(entries, { level: 6, mtime: FIXED_MTIME });
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function stableFragment(value) {
  const normalized = value
    .replace(/\.webp$/iu, '')
    .replace(/\.png$/iu, '')
    .normalize('NFKD')
    .replace(/【[^】]*】/gu, '')
    .replace(/[^A-Za-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .toLowerCase();

  const readablePrefix = normalized || 'asset';
  return `${readablePrefix}-${hashString(value)}`;
}

function hashString(value) {
  let hash = 0;
  for (const character of value) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return hash.toString(36);
}

function isSafeArchiveAssetPath(path) {
  return path.startsWith('assets/')
    && !path.startsWith('/')
    && !path.includes('://')
    && !path.includes('..')
    && !path.includes('\\')
    && !path.includes('\0');
}

function parseArgs(argv) {
  const args = { character: null, sourceDir: null, outputDir: null, dryRun: false };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];

    if (arg === '--character' && index + 1 < argv.length) {
      args.character = argv[++index];
    } else if (arg.startsWith('--character=')) {
      args.character = arg.slice('--character='.length);
    } else if (arg === '--source-dir' && index + 1 < argv.length) {
      args.sourceDir = resolve(argv[++index]);
    } else if (arg.startsWith('--source-dir=')) {
      args.sourceDir = resolve(arg.slice('--source-dir='.length));
    } else if (arg === '--output-dir' && index + 1 < argv.length) {
      args.outputDir = resolve(argv[++index]);
    } else if (arg.startsWith('--output-dir=')) {
      args.outputDir = resolve(arg.slice('--output-dir='.length));
    } else if (arg === '--dry-run') {
      args.dryRun = true;
    }
  }

  return args;
}

// ---------------------------------------------------------------------------
// CLI entry
// ---------------------------------------------------------------------------

function run() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.character || !CHARACTER_CONFIGS[args.character]) {
    const names = Object.keys(CHARACTER_CONFIGS).join(', ');
    console.error(`用法: node ops/build-character-suite.mjs --character <${names}> [--source-dir <path>] [--output-dir <path>] [--dry-run]`);
    process.exit(1);
  }

  const config = CHARACTER_CONFIGS[args.character];
  const sourceDirectory = resolve(args.sourceDir ?? config.defaultSourceDir);
  const outputDirectory = resolve(args.outputDir ?? join(process.cwd(), 'dist'));

  if (!existsSync(sourceDirectory)) {
    throw new Error(`素材目录不存在: ${sourceDirectory}`);
  }

  const fileNames = readdirSync(sourceDirectory).filter((fileName) => {
    const ext = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
    return SUPPORTED_EXTENSIONS.has(ext);
  });

  if (fileNames.length === 0) {
    throw new Error(`素材目录中没有找到可用的图片文件: ${sourceDirectory}`);
  }

  const plan = createBuildPlan(fileNames, config);
  const missingBindings = Object.values(config.slotFileNames).filter(
    (fileName) => !fileNames.includes(fileName),
  );

  const slotSummary = Object.entries(plan.boundSlots)
    .map(([slot, fileName]) => `${slot}: ${fileName}`)
    .join('\n');

  if (args.dryRun) {
    console.log(`${config.suiteName}构建计划：${plan.assets.length} 张图片，绑定 ${Object.keys(plan.boundSlots).length} 个槽位`);
    console.log(slotSummary);
    if (missingBindings.length > 0) {
      console.log(`\n警告：缺少槽位绑定：${missingBindings.join(', ')}`);
    }
    return;
  }

  if (missingBindings.length > 0) {
    throw new Error(`缺少必需绑定素材: ${missingBindings.join(', ')}`);
  }

  const assetEntries = readAssetEntries(sourceDirectory, plan);
  const manifest = buildManifest(config, plan, assetEntries);
  const archiveBytes = buildZpetArchive(manifest, assetEntries);

  mkdirSync(outputDirectory, { recursive: true });
  const outputFileName = `${config.suiteName}.zpet`;
  const outputPath = join(outputDirectory, outputFileName);
  writeFileSync(outputPath, archiveBytes);

  console.log(`${config.suiteName}套组包已生成：${outputPath}`);
  console.log(`  ${plan.assets.length} 张图片，绑定 ${Object.keys(plan.boundSlots).length} 个槽位，${(archiveBytes.byteLength / 1024).toFixed(1)} KB`);
  console.log(slotSummary);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  run();
}
