#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const SOURCE_DIRECTORY = '/Users/qzq/Pictures/Z-Pet图像资源/Q版甘雨-素材导出';
const APP_DATA_ASSET_ROOT = join(homedir(), 'Library/Application Support/com.qzq.zpet/pet-images');
const WEBKIT_DATA_ROOT = join(homedir(), 'Library/WebKit/z-pet/WebsiteData/Default');
const PREFERENCES_KEY = 'z-pet:preferences';
const GANYU_SUITE_ID = 'user-ganyu-suite';
const GANYU_SUITE_NAME = 'Q版甘雨';

const SLOT_FILE_NAMES = {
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
};

const SLOT_ASSET_IDS = {
  idle: 'user:upload/ganyu-idle',
  working: 'user:upload/ganyu-working',
  'rest-phone': 'user:upload/ganyu-rest-phone',
  'rest-popsicle': 'user:upload/ganyu-rest-popsicle',
  'rest-looking': 'user:upload/ganyu-rest-looking',
  'rest-tiptoe': 'user:upload/ganyu-rest-tiptoe',
  'feedback-shy': 'user:upload/ganyu-feedback-shy',
  'feedback-phone-call': 'user:upload/ganyu-feedback-phone-call',
  'feedback-head-pat': 'user:upload/ganyu-feedback-head-pat',
  expression: 'user:upload/ganyu-expression',
  'expression-singing': 'user:upload/ganyu-expression-singing',
  'expression-crying': 'user:upload/ganyu-expression-crying',
  'expression-angry': 'user:upload/ganyu-expression-angry',
};

const DEFAULT_REST_CONFIG = {
  idleRestDelayMs: 12000,
  idleRestDelayJitterMs: 5000,
  restDurationMs: 4500,
  restDurationJitterMs: 3000,
};

export function createGanyuImportPlan(fileNames) {
  const slotByFileName = new Map(Object.entries(SLOT_FILE_NAMES).map(([slot, fileName]) => [fileName, slot]));
  const assets = fileNames
    .filter((fileName) => fileName.endsWith('.webp'))
    .sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
    .map((fileName) => {
      const slot = slotByFileName.get(fileName) ?? null;
      return {
        fileName,
        slot,
        assetId: slot ? SLOT_ASSET_IDS[slot] : `user:upload/ganyu-gallery-${hashString(fileName)}`,
        assetName: slot ? SLOT_ASSET_IDS[slot].slice('user:upload/'.length) : `ganyu-gallery-${hashString(fileName)}`,
        galleryId: `ganyu-gallery-${hashString(fileName)}`,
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
  const nextAssets = currentAssets.filter((asset) => !String(asset.assetId).startsWith('user:upload/ganyu-'));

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

export function applyGanyuSuiteToPreferences(preferences, plan, assetRoot, { activate = false } = {}) {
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

  const ganyuGalleryItems = plan.assets.map((asset) => ({
    id: asset.galleryId,
    assetId: asset.assetId,
    name: asset.fileName.replace(/\.webp$/u, ''),
    originalImageName: asset.fileName,
    userImageName: '',
    src: assetPathToSrc(join(assetRoot, 'uploads', `${asset.assetName}.webp`)),
    suiteId: GANYU_SUITE_ID,
  }));

  const ganyuSuite = {
    id: GANYU_SUITE_ID,
    name: GANYU_SUITE_NAME,
    restConfig: sourceSuite.restConfig ?? DEFAULT_REST_CONFIG,
    appearanceSources,
    appearanceRefs,
    actionEditorActionGroupSettings: {},
    createdActionGroups: [],
    galleryItems: ganyuGalleryItems,
  };
  const existingSuites = Array.isArray(preferences?.suiteLibrary?.suites)
    ? preferences.suiteLibrary.suites.filter((suite) => suite.id !== GANYU_SUITE_ID)
    : [createDefaultSuite()];
  const currentGalleryItems = Array.isArray(preferences?.galleryItems) ? preferences.galleryItems : [];
  const nextActiveSuiteId = activate ? GANYU_SUITE_ID : (preferences?.suiteLibrary?.activeSuiteId ?? 'default-suite');
  const galleryItems = nextActiveSuiteId === GANYU_SUITE_ID
    ? ganyuGalleryItems
    : getProjectedGalleryItems(preferences, nextActiveSuiteId, currentGalleryItems);

  return {
    petScale: preferences?.petScale ?? 1,
    restConfig: activate ? ganyuSuite.restConfig : (preferences?.restConfig ?? sourceSuite.restConfig ?? DEFAULT_REST_CONFIG),
    appearanceSources: activate ? ganyuSuite.appearanceSources : (preferences?.appearanceSources ?? sourceSuite.appearanceSources ?? {}),
    appearanceRefs: activate ? ganyuSuite.appearanceRefs : (preferences?.appearanceRefs ?? sourceSuite.appearanceRefs ?? {}),
    actionEditorActionGroupSettings: activate ? ganyuSuite.actionEditorActionGroupSettings : (preferences?.actionEditorActionGroupSettings ?? {}),
    createdActionGroups: activate ? ganyuSuite.createdActionGroups : (preferences?.createdActionGroups ?? []),
    galleryItems,
    gallerySystemItemNames: preferences?.gallerySystemItemNames ?? {},
    dividerPercent: preferences?.dividerPercent ?? 50,
    suiteLibrary: {
      activeSuiteId: activate ? GANYU_SUITE_ID : (preferences?.suiteLibrary?.activeSuiteId ?? 'default-suite'),
      suites: [...existingSuites, ganyuSuite],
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
  const sourceDirectory = resolve(process.env.GANYU_SOURCE_DIR ?? SOURCE_DIRECTORY);
  const assetRoot = resolve(process.env.ZPET_APP_DATA_ASSET_ROOT ?? APP_DATA_ASSET_ROOT);
  const localStorageDatabase = process.env.ZPET_LOCALSTORAGE_DB ?? findLocalStorageDatabase();

  if (!existsSync(sourceDirectory)) {
    throw new Error(`素材目录不存在: ${sourceDirectory}`);
  }
  if (!localStorageDatabase) {
    throw new Error(`没有找到 z-pet localStorage 数据库: ${WEBKIT_DATA_ROOT}`);
  }

  const fileNames = readdirSync(sourceDirectory).filter((fileName) => fileName.endsWith('.webp'));
  const plan = createGanyuImportPlan(fileNames);
  const missingBindings = Object.values(SLOT_FILE_NAMES).filter((fileName) => !fileNames.includes(fileName));
  const summary = `Q版甘雨导入计划：${plan.assets.length} 张 webp，绑定 ${Object.keys(plan.boundSlots).length} 个槽位，localStorage=${basename(localStorageDatabase)}`;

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
  writePreferencesToLocalStorage(localStorageDatabase, applyGanyuSuiteToPreferences(preferences, plan, assetRoot, { activate }));
  console.log(summary);
  console.log(activate ? '已导入并切换到 Q版甘雨。' : '已导入 Q版甘雨；请在桌宠套组界面手动切换。');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run();
}
