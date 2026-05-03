#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const SOURCE_DIRECTORY = '/Users/qzq/Pictures/Z-Pet图像资源/Q版流萤-素材导出';
const APP_DATA_ASSET_ROOT = join(homedir(), 'Library/Application Support/com.qzq.zpet/pet-images');
const WEBKIT_DATA_ROOT = join(homedir(), 'Library/WebKit/z-pet/WebsiteData/Default');
const PREFERENCES_KEY = 'z-pet:preferences';
const FIREFLY_SUITE_ID = 'user-firefly-suite';
const FIREFLY_SUITE_NAME = 'Q版流萤';

const SLOT_FILE_NAMES = {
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
};

const SLOT_ASSET_IDS = {
  idle: 'user:upload/firefly-idle',
  working: 'user:upload/firefly-working',
  'rest-phone': 'user:upload/firefly-rest-phone',
  'rest-popsicle': 'user:upload/firefly-rest-popsicle',
  'rest-looking': 'user:upload/firefly-rest-looking',
  'rest-tiptoe': 'user:upload/firefly-rest-tiptoe',
  'feedback-shy': 'user:upload/firefly-feedback-shy',
  'feedback-phone-call': 'user:upload/firefly-feedback-phone-call',
  'feedback-head-pat': 'user:upload/firefly-feedback-head-pat',
  expression: 'user:upload/firefly-expression',
  'expression-singing': 'user:upload/firefly-expression-singing',
  'expression-crying': 'user:upload/firefly-expression-crying',
  'expression-angry': 'user:upload/firefly-expression-angry',
};

const DEFAULT_REST_CONFIG = {
  idleRestDelayMs: 12000,
  idleRestDelayJitterMs: 5000,
  restDurationMs: 4500,
  restDurationJitterMs: 3000,
};

export function createFireflyImportPlan(fileNames) {
  const slotByFileName = new Map(Object.entries(SLOT_FILE_NAMES).map(([slot, fileName]) => [fileName, slot]));
  const assets = fileNames
    .filter((fileName) => fileName.endsWith('.webp'))
    .sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
    .map((fileName) => {
      const slot = slotByFileName.get(fileName) ?? null;
      const fragment = stableFragment(fileName);
      return {
        fileName,
        slot,
        assetId: slot ? SLOT_ASSET_IDS[slot] : `user:upload/firefly-gallery-${fragment}`,
        assetName: slot ? SLOT_ASSET_IDS[slot].slice('user:upload/'.length) : `firefly-gallery-${fragment}`,
        galleryId: `firefly-gallery-${fragment}`,
      };
    });
  const fileNameSet = new Set(assets.map((asset) => asset.fileName));
  const boundSlots = Object.fromEntries(
    Object.entries(SLOT_FILE_NAMES).filter(([, fileName]) => fileNameSet.has(fileName)),
  );

  return { assets, boundSlots };
}

export function createInstalledAssetIndex(currentIndex, plan, assetRoot) {
  const currentAssets = Array.isArray(currentIndex?.assets) ? currentIndex.assets : [];
  const nextAssets = currentAssets.filter((asset) => !String(asset.assetId).startsWith('user:upload/firefly-'));

  for (const asset of plan.assets) {
    const path = join(assetRoot, 'uploads', `${asset.assetName}.webp`);
    const size = existsSync(path) ? statSync(path).size : 1;
    nextAssets.push({
      assetId: asset.assetId,
      src: assetPathToSrc(path),
      originalName: asset.fileName,
      mime: 'image/webp',
      size,
      source: 'upload',
    });
  }

  return { version: 1, assets: nextAssets };
}

export function applyFireflySuiteToPreferences(preferences, plan, assetRoot, { activate = false } = {}) {
  const sourceSuite = preferences?.suiteLibrary?.suites?.[0] ?? createDefaultSuite();
  const installedByFileName = new Map(plan.assets.map((asset) => [asset.fileName, asset]));
  const appearanceRefs = {};
  const appearanceSources = {};

  for (const [slot, fileName] of Object.entries(SLOT_FILE_NAMES)) {
    const asset = installedByFileName.get(fileName);
    if (!asset) {
      continue;
    }
    const assetPath = join(assetRoot, 'uploads', `${asset.assetName}.webp`);
    appearanceRefs[slot] = { type: 'user', assetId: asset.assetId };
    appearanceSources[slot] = assetPathToSrc(assetPath);
  }

  const fireflyGalleryItems = plan.assets.map((asset) => ({
    id: asset.galleryId,
    assetId: asset.assetId,
    name: asset.fileName.replace(/\.webp$/u, ''),
    originalImageName: asset.fileName,
    userImageName: '',
    src: assetPathToSrc(join(assetRoot, 'uploads', `${asset.assetName}.webp`)),
    suiteId: FIREFLY_SUITE_ID,
  }));
  const currentGalleryItems = Array.isArray(preferences?.galleryItems) ? preferences.galleryItems : [];
  const nextActiveSuiteId = activate ? FIREFLY_SUITE_ID : (preferences?.suiteLibrary?.activeSuiteId ?? 'default-suite');
  const galleryItems = nextActiveSuiteId === FIREFLY_SUITE_ID
    ? fireflyGalleryItems
    : getProjectedGalleryItems(preferences, nextActiveSuiteId, currentGalleryItems);

  const fireflySuite = {
    id: FIREFLY_SUITE_ID,
    name: FIREFLY_SUITE_NAME,
    restConfig: sourceSuite.restConfig ?? DEFAULT_REST_CONFIG,
    appearanceSources,
    appearanceRefs,
    actionEditorActionGroupSettings: {},
    createdActionGroups: [],
    galleryItems: fireflyGalleryItems,
  };
  const existingSuites = Array.isArray(preferences?.suiteLibrary?.suites)
    ? preferences.suiteLibrary.suites.filter((suite) => suite.id !== FIREFLY_SUITE_ID)
    : [createDefaultSuite()];

  return {
    petScale: preferences?.petScale ?? 1,
    restConfig: activate ? fireflySuite.restConfig : (preferences?.restConfig ?? sourceSuite.restConfig ?? DEFAULT_REST_CONFIG),
    appearanceSources: activate ? fireflySuite.appearanceSources : (preferences?.appearanceSources ?? sourceSuite.appearanceSources ?? {}),
    appearanceRefs: activate ? fireflySuite.appearanceRefs : (preferences?.appearanceRefs ?? sourceSuite.appearanceRefs ?? {}),
    actionEditorActionGroupSettings: activate ? fireflySuite.actionEditorActionGroupSettings : (preferences?.actionEditorActionGroupSettings ?? {}),
    createdActionGroups: activate ? fireflySuite.createdActionGroups : (preferences?.createdActionGroups ?? []),
    galleryItems: activate ? fireflyGalleryItems : galleryItems,
    gallerySystemItemNames: preferences?.gallerySystemItemNames ?? {},
    dividerPercent: preferences?.dividerPercent ?? 50,
    suiteLibrary: {
      activeSuiteId: activate ? FIREFLY_SUITE_ID : (preferences?.suiteLibrary?.activeSuiteId ?? 'default-suite'),
      suites: [...existingSuites, fireflySuite],
    },
    localAppState: {
      petScale: preferences?.localAppState?.petScale ?? preferences?.petScale ?? 1,
      galleryItems,
      gallerySystemItemNames: preferences?.localAppState?.gallerySystemItemNames ?? preferences?.gallerySystemItemNames ?? {},
      dividerPercent: preferences?.localAppState?.dividerPercent ?? preferences?.dividerPercent ?? 50,
    },
  };
}

function getProjectedGalleryItems(preferences, activeSuiteId, fallbackGalleryItems) {
  const activeSuite = Array.isArray(preferences?.suiteLibrary?.suites)
    ? preferences.suiteLibrary.suites.find((suite) => suite.id === activeSuiteId)
    : null;
  return Array.isArray(activeSuite?.galleryItems) && activeSuite.galleryItems.length > 0
    ? activeSuite.galleryItems
    : fallbackGalleryItems;
}

function createDefaultSuite() {
  return {
    id: 'default-suite',
    name: 'Default Pet',
    restConfig: DEFAULT_REST_CONFIG,
    appearanceSources: {},
    appearanceRefs: {},
    actionEditorActionGroupSettings: {},
    createdActionGroups: [],
    galleryItems: [],
  };
}

function stableFragment(value) {
  const normalized = value
    .replace(/\.webp$/iu, '')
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

function assetPathToSrc(path) {
  return `asset://localhost/${encodeURIComponent(path)}`;
}

function readJsonFile(path, fallback) {
  if (!existsSync(path)) {
    return fallback;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

function findLocalStorageDatabase(root = WEBKIT_DATA_ROOT) {
  const matches = [];
  function visit(directory) {
    if (!existsSync(directory)) {
      return;
    }
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.name === 'localstorage.sqlite3') {
        matches.push(path);
      }
    }
  }
  visit(root);
  matches.sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs);
  return matches[0] ?? null;
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function readPreferencesFromLocalStorage(databasePath) {
  const output = execFileSync('sqlite3', [databasePath, `select hex(value) from ItemTable where key=${sqlString(PREFERENCES_KEY)};`], { encoding: 'utf8' }).trim();
  return output ? JSON.parse(Buffer.from(output, 'hex').toString('utf16le')) : { suiteLibrary: { activeSuiteId: 'default-suite', suites: [createDefaultSuite()] } };
}

function writePreferencesToLocalStorage(databasePath, preferences) {
  const hex = Buffer.from(JSON.stringify(preferences), 'utf16le').toString('hex').toUpperCase();
  execFileSync('sqlite3', [databasePath, `insert or replace into ItemTable(key,value) values(${sqlString(PREFERENCES_KEY)},X'${hex}');`]);
}

function copyAssets(sourceDirectory, plan, assetRoot) {
  const uploadsDirectory = join(assetRoot, 'uploads');
  mkdirSync(uploadsDirectory, { recursive: true });
  for (const asset of plan.assets) {
    const sourcePath = join(sourceDirectory, asset.fileName);
    const targetPath = join(uploadsDirectory, `${asset.assetName}.webp`);
    writeFileSync(targetPath, readFileSync(sourcePath));
  }
}

function run() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const activate = args.has('--activate');
  const sourceDirectory = resolve(process.env.FIREFLY_SOURCE_DIR ?? SOURCE_DIRECTORY);
  const assetRoot = resolve(process.env.ZPET_APP_DATA_ASSET_ROOT ?? APP_DATA_ASSET_ROOT);
  const localStorageDatabase = process.env.ZPET_LOCALSTORAGE_DB ?? findLocalStorageDatabase();

  if (!existsSync(sourceDirectory)) {
    throw new Error(`素材目录不存在: ${sourceDirectory}`);
  }
  if (!localStorageDatabase) {
    throw new Error(`没有找到 z-pet localStorage 数据库: ${WEBKIT_DATA_ROOT}`);
  }

  const fileNames = readdirSync(sourceDirectory).filter((fileName) => fileName.endsWith('.webp'));
  const plan = createFireflyImportPlan(fileNames);
  const missingBindings = Object.values(SLOT_FILE_NAMES).filter((fileName) => !fileNames.includes(fileName));
  const summary = `Q版流萤导入计划：${plan.assets.length} 张 webp，绑定 ${Object.keys(plan.boundSlots).length} 个槽位，localStorage=${basename(localStorageDatabase)}`;

  if (missingBindings.length > 0) {
    throw new Error(`缺少必需绑定素材: ${missingBindings.join(', ')}`);
  }

  if (dryRun) {
    console.log(summary);
    console.log(Object.entries(plan.boundSlots).map(([slot, fileName]) => `${slot}: ${fileName}`).join('\n'));
    return;
  }

  copyAssets(sourceDirectory, plan, assetRoot);
  const indexPath = join(assetRoot, 'installed-assets.json');
  const nextIndex = createInstalledAssetIndex(readJsonFile(indexPath, { version: 1, assets: [] }), plan, assetRoot);
  writeFileSync(indexPath, `${JSON.stringify(nextIndex, null, 2)}\n`);
  const preferences = readPreferencesFromLocalStorage(localStorageDatabase);
  writePreferencesToLocalStorage(localStorageDatabase, applyFireflySuiteToPreferences(preferences, plan, assetRoot, { activate }));
  console.log(summary);
  console.log(activate ? '已导入并切换到 Q版流萤。' : '已导入 Q版流萤；请在桌宠套组界面手动切换。');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run();
}
