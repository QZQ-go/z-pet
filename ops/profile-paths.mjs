#!/usr/bin/env node
// ZP-2026-0181：用户 profile 路径合同在 Node / ops 侧的唯一入口，与
// src-tauri/src/profile.rs 保持同一布局。canonical user data 位于 `<home>/data`，
// Tauri 的 AppData / AppLocalData 只剩 application support，不在这里出现。
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROFILE_DIR_NAME = '.zpet';
export const PROFILE_HOME_ENV = 'ZPET_PROFILE_HOME';
export const CREDENTIALS_FILE_ENV = 'ZPET_CREDENTIALS_FILE';
/** 日常 identifier：只有它与安装版共用用户目录下的 `.zpet`。 */
export const DEFAULT_IDENTIFIER = 'com.qzq.zpet';
const ISOLATED_PROFILE_DIR_NAME = 'profile';

const DATA_DIR_NAME = 'data';
/** 用户 data 根下的套组库 / 素材目录名；显式传入 data 根的离线工具复用同一布局。 */
export const SUITE_LIBRARY_DIRECTORY_NAME = 'suite-library';
export const ASSETS_DIRECTORY_NAME = 'assets';
const CONVERSATIONS_DIR_NAME = 'conversations';
const ASSISTANT_PRIVATE_DIR_NAME = 'assistant-private';
const SKILLS_DIR_NAME = 'skills';
const BACKUPS_DIR_NAME = 'backups';

function override(value, name) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (!isAbsolute(trimmed)) {
    throw new Error(`${name} must be an absolute path`);
  }
  return trimmed;
}

/** 用户目录：与原生一致，先 `HOME` 再 `USERPROFILE`；测试可注入。 */
function userHome(env) {
  const home = env.HOME || env.USERPROFILE;
  if (!home) throw new Error('User home directory was not found');
  return home;
}

/**
 * 解析用户 profile 根：`ZPET_PROFILE_HOME` 优先，否则是用户目录下的 `.zpet`。
 * 路径保持传入拼写，符号链接别名由需要对象身份的调用方自行规范化。
 */
export function resolveProfileHome(env = process.env) {
  return override(env[PROFILE_HOME_ENV], PROFILE_HOME_ENV)
    ?? join(userHome(env), PROFILE_DIR_NAME);
}

/** 已解析的 profile 各分区；全部由 `resolveProfileHome` 派生。 */
export function resolveProfilePaths(env = process.env) {
  const home = resolveProfileHome(env);
  const dataRoot = join(home, DATA_DIR_NAME);
  return {
    home,
    dataRoot,
    settingsRoot: join(dataRoot, 'settings'),
    settingsStorePath: join(dataRoot, 'settings', 'ai-settings.json'),
    suiteLibraryRoot: join(dataRoot, SUITE_LIBRARY_DIRECTORY_NAME),
    preferencesPath: join(dataRoot, SUITE_LIBRARY_DIRECTORY_NAME, 'preferences.json'),
    conversationsRoot: join(dataRoot, CONVERSATIONS_DIR_NAME),
    chatDatabasePath: join(dataRoot, CONVERSATIONS_DIR_NAME, 'chat.sqlite'),
    chatAttachmentsRoot: join(dataRoot, CONVERSATIONS_DIR_NAME, 'attachments'),
    assistantPrivateRoot: join(dataRoot, ASSISTANT_PRIVATE_DIR_NAME),
    assetsRoot: join(dataRoot, ASSETS_DIRECTORY_NAME),
    skillsRoot: join(dataRoot, SKILLS_DIR_NAME),
    backupsRoot: join(dataRoot, BACKUPS_DIR_NAME),
    sharedWorkspace: join(home, 'workspace'),
    credentialsFile: override(env[CREDENTIALS_FILE_ENV], CREDENTIALS_FILE_ENV)
      ?? join(home, 'credentials.json'),
  };
}

/**
 * 某 identifier 的 application support 数据目录（Tauri AppData 的位置）。
 * Windows 的 Tauri 使用系统 known folder；这里按 `APPDATA` 环境变量推导，编排脚本
 * 在改写 `APPDATA` 的隔离运行里用它即可。
 */
export function applicationSupportDataDir(identifier, env = process.env, platformName = process.platform) {
  if (platformName === 'darwin') return join(env.HOME || homedir(), 'Library', 'Application Support', identifier);
  if (platformName === 'win32') {
    return join(env.APPDATA || join(env.USERPROFILE || homedir(), 'AppData', 'Roaming'), identifier);
  }
  return join(env.XDG_DATA_HOME || join(env.HOME || homedir(), '.local', 'share'), identifier);
}

/**
 * 与原生 `src-tauri/src/profile.rs` 同一规则：非默认 identifier 且没有显式
 * `ZPET_PROFILE_HOME` 时，profile 根位于该 identifier 自己的 application support
 * 下；这类实例的用户数据永远不会写进日常 profile。
 */
export function resolveInstanceProfileHome({ identifier, env = process.env, platformName = process.platform }) {
  if (identifier !== DEFAULT_IDENTIFIER && !env[PROFILE_HOME_ENV]?.trim()) {
    return join(applicationSupportDataDir(identifier, env, platformName), ISOLATED_PROFILE_DIR_NAME);
  }
  return resolveProfileHome(env);
}

/** 专属工作区目录名：suite ID 的 SHA-256 前 12 位，与原生 `workspace-<id>` 一致。 */
export function dedicatedWorkspacePath(suiteId, env = process.env) {
  const shortId = createHash('sha256').update(String(suiteId)).digest('hex').slice(0, 12);
  return join(resolveProfileHome(env), `workspace-${shortId}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(resolveProfilePaths(), null, 2));
}
