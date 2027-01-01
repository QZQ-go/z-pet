import { strFromU8, strToU8, unzip, zipSync } from "fflate";
import { createMemoryAiSettingsStore, type AiSettingsConfiguration, type AiSettingsStore, type AiModelSelection } from "../ai/ai-settings-store";
import { AI_TEXT_STREAM_PROVIDER_IDS } from "../ai/ai-provider-registry";
import { isSafeAiModelDiscoveryPath } from "../ai/ai-model-discovery";
import { sha256Hex } from "../asset-store/pet-sha256";
import { parsePetSuitePackageArchive } from "../suite/pet-suite-package-archive";
import type { PetSuitePackageBundle } from "../suite/pet-suite-package-bundle";

export const BACKUP_MAX_BYTES = 544 * 1024 * 1024;
export const BACKUP_TOO_LARGE = `备份超过 ${BACKUP_MAX_BYTES / 1024 / 1024} MiB，请减少套组素材后重试。`;
export const BACKUP_MAX_OBJECTS = 100;
const JSON_MAX_BYTES = 2 * 1024 * 1024;
const CREDENTIALS_PATH = "credentials.enc.json";
export type BackupConnection = Omit<AiSettingsConfiguration, "credentialRef" | "testRevision" | "connectionTest" | "modelTests">;
interface BackupMemoryBody { content: string; sha256: string }
/** User memories follow archive order. The built-in has no package or caller-supplied ID. */
export interface BackupMemoryPayload {
  version: 1 | 2;
  entries: (BackupMemoryBody & { suiteIndex: number })[];
  builtin?: BackupMemoryBody;
}
export interface BackupManifest {
  format: "zpet-backup";
  version: 1 | 2 | 3 | 4;
  createdAt: string;
  suites: { path: string; sha256: string }[];
  activeSuite: number | null;
  preferences: { petScale: number; performancePowerMode: "default" | "low-power" };
  ai: {
    connections: BackupConnection[];
    /** Optional when reading older backups, required in newly exported backups. */
    modelPoolOrder?: AiModelSelection[];
    defaultChatModel: AiModelSelection | null;
    lastUsedModel: AiModelSelection | null;
    titleTaskModel: AiModelSelection | null;
    modelSelectionInitialized: boolean;
  };
  credentials: "none" | "encrypted";
  privateMemory?: BackupMemoryPayload;
}
export interface ParsedBackup {
  manifest: BackupManifest;
  bundles: PetSuitePackageBundle[];
  context: string;
  envelope?: string;
}

export class BackupError extends Error {}
export function invalidBackup(): never { throw new BackupError("这份备份文件损坏、不完整，或包含不支持的内容。"); }

export async function hashBackupBytes(bytes: Uint8Array): Promise<string> {
  const hash = await sha256Hex(bytes);
  if (!hash) throw new BackupError("当前环境无法校验备份，请在桌面应用中重试。");
  return hash;
}

/** Explicit allowlist: never serialize a settings store or credential ref verbatim. */
export function portableConnection(connection: AiSettingsConfiguration, id: string): BackupConnection {
  const clean = createMemoryAiSettingsStore({ configurations: [connection] }).getConfigurations()[0];
  if (!clean) invalidBackup();
  let baseURL = clean.baseURL;
  if (baseURL) {
    try {
      const url = new URL(baseURL);
      if (!["http:", "https:"].includes(url.protocol)) invalidBackup();
      url.username = ""; url.password = ""; url.search = ""; url.hash = "";
      baseURL = url.href.replace(/\/$/, "");
    } catch { invalidBackup(); }
  }
  return {
    id, providerId: clean.providerId, serviceName: clean.serviceName,
    servicePresetId: clean.servicePresetId, modelId: clean.modelId,
    modelIds: clean.modelIds, apiFormat: clean.apiFormat, baseURL, authPolicy: clean.authPolicy,
    modelDiscovery: clean.modelDiscovery?.type === "openai-models"
      ? { type: "openai-models", ...(clean.modelDiscovery.path && isSafeAiModelDiscoveryPath(clean.modelDiscovery.path) ? { path: clean.modelDiscovery.path } : {}) }
      : clean.modelDiscovery ? { type: clean.modelDiscovery.type } : undefined,
    models: clean.models.map(({ lastSeenAt: _lastSeenAt, ...model }) => model),
  };
}

export function exportBackupAiSettings(store: AiSettingsStore): BackupManifest["ai"] {
  const configurations = store.getConfigurations();
  if (configurations.length > BACKUP_MAX_OBJECTS) throw new BackupError("AI 连接超过备份支持的 100 条上限。");
  if (configurations.some((connection) => connection.models.length > 1000)) {
    throw new BackupError("单条连接的模型数量超过 1000 个，请精简模型列表后备份。");
  }
  const idMap = new Map(configurations.map((connection, index) => [connection.id, `connection-${index}`]));
  const remap = (selection: AiModelSelection | null): AiModelSelection | null => selection && idMap.has(selection.configurationId)
    ? { configurationId: idMap.get(selection.configurationId)!, modelId: selection.modelId } : null;
  return {
    connections: configurations.map((connection) => portableConnection(connection, idMap.get(connection.id)!)),
    modelPoolOrder: store.getModelPoolOrder().flatMap((selection) => {
      const configurationId = idMap.get(selection.configurationId);
      return configurationId ? [{ configurationId, modelId: selection.modelId }] : [];
    }),
    defaultChatModel: remap(store.getDefaultChatModel()), lastUsedModel: remap(store.getLastUsedModel()),
    titleTaskModel: remap(store.getTitleTaskModel()), modelSelectionInitialized: store.hasExplicitModelSelection(),
  };
}

function readMemoryBody(entry: BackupMemoryBody): BackupMemoryBody {
  if (!entry || Object.keys(entry).some((key) => !["content", "sha256"].includes(key))
    || typeof entry.content !== "string" || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\r]/.test(entry.content)
    || [...entry.content].length > 4000 || !isValidUnicode(entry.content)
    || typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entry.sha256)) invalidBackup();
  return { content: entry.content, sha256: entry.sha256 };
}

function readManifest(bytes: Uint8Array): BackupManifest {
  if (bytes.byteLength > JSON_MAX_BYTES) invalidBackup();
  let raw: BackupManifest;
  try { raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { invalidBackup(); }
  if (raw?.format !== "zpet-backup") invalidBackup();
  if (![1, 2, 3, 4].includes(raw.version)) throw new BackupError("这份备份来自暂不支持的版本，请更新 Z-Pet 后重试。");
  if (!Array.isArray(raw.suites) || raw.suites.length > BACKUP_MAX_OBJECTS
    || (raw.activeSuite === null ? raw.version === 1
      : !Number.isInteger(raw.activeSuite) || raw.activeSuite < 0 || raw.activeSuite >= raw.suites.length)
    || !Number.isFinite(Date.parse(raw.createdAt)) || !["none", "encrypted"].includes(raw.credentials)
    || !raw.preferences || !Number.isFinite(raw.preferences.petScale)
    || raw.preferences.petScale < 0.5 || raw.preferences.petScale > 2
    || !["default", "low-power"].includes(raw.preferences.performancePowerMode)
    || !Array.isArray(raw.ai?.connections) || raw.ai.connections.length > BACKUP_MAX_OBJECTS
    || typeof raw.ai.modelSelectionInitialized !== "boolean") invalidBackup();
  raw.suites.forEach((suite, index) => {
    if (!suite || Object.keys(suite).some((key) => !["path", "sha256"].includes(key))) invalidBackup();
    if (suite?.path !== `suites/${index}.zpet` || !/^[a-f0-9]{64}$/.test(suite.sha256)) invalidBackup();
  });
  let privateMemory: BackupMemoryPayload | undefined;
  if (raw.version === 3 || raw.version === 4) {
    const payload = raw.privateMemory;
    const fields = raw.version === 4 ? ["version", "entries", "builtin"] : ["version", "entries"];
    if (!payload || payload.version !== (raw.version === 4 ? 2 : 1) || !Array.isArray(payload.entries)
      || Object.keys(payload).some((key) => !fields.includes(key))
      || payload.entries.length > raw.suites.length) invalidBackup();
    const owners = new Set<number>();
    privateMemory = {
      version: payload.version,
      entries: payload.entries.map((entry) => {
        if (!entry || !Number.isInteger(entry.suiteIndex) || entry.suiteIndex < 0
          || entry.suiteIndex >= raw.suites.length || owners.has(entry.suiteIndex)) invalidBackup();
        const { suiteIndex, ...body } = entry;
        owners.add(suiteIndex);
        return { suiteIndex, ...readMemoryBody(body) };
      }),
      ...(payload.builtin !== undefined ? { builtin: readMemoryBody(payload.builtin) } : {}),
    };
  } else if (raw.privateMemory !== undefined) invalidBackup();
  const connections = raw.ai.connections.map((connection, index) => {
    if (!connection || connection.id !== `connection-${index}` || !AI_TEXT_STREAM_PROVIDER_IDS.includes(connection.providerId)
      || typeof connection.modelId !== "string" || !connection.modelId.trim()
      || !Array.isArray(connection.models) || connection.models.length > 1000) invalidBackup();
    if (connection.baseURL) {
      try {
        const url = new URL(connection.baseURL);
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) invalidBackup();
      } catch { invalidBackup(); }
    }
    return portableConnection({ ...connection, credentialRef: `ai-connection:${connection.id}`, testRevision: 0 }, connection.id);
  });
  const selection = (value: AiModelSelection | null) => {
    if (value === null) return null;
    if (!value || typeof value.configurationId !== "string" || typeof value.modelId !== "string") invalidBackup();
    if (!connections.some((connection) => connection.id === value.configurationId
      && connection.models.some((model) => model.id === value.modelId && model.enabled))) invalidBackup();
    return { configurationId: value.configurationId, modelId: value.modelId };
  };
  const modelPoolOrder = raw.ai.modelPoolOrder === undefined
    ? undefined
    : (() => {
      if (!Array.isArray(raw.ai.modelPoolOrder)) invalidBackup();
      const seen = new Set<string>();
      return raw.ai.modelPoolOrder.map((value) => {
        if (!value || typeof value.configurationId !== "string" || typeof value.modelId !== "string") invalidBackup();
        const key = `${value.configurationId}\u0000${value.modelId}`;
        const model = connections.find((connection) => connection.id === value.configurationId)
          ?.models.find((candidate) => candidate.id === value.modelId && (candidate.added ?? candidate.enabled));
        if (!model || seen.has(key)) invalidBackup();
        seen.add(key);
        return { configurationId: value.configurationId, modelId: value.modelId };
      });
    })();
  return {
    format: "zpet-backup", version: raw.version, createdAt: raw.createdAt,
    suites: raw.suites.map(({ path, sha256 }) => ({ path, sha256 })), activeSuite: raw.activeSuite,
    preferences: { petScale: raw.preferences.petScale, performancePowerMode: raw.preferences.performancePowerMode },
    ai: { connections, defaultChatModel: selection(raw.ai.defaultChatModel), lastUsedModel: selection(raw.ai.lastUsedModel),
      ...(modelPoolOrder ? { modelPoolOrder } : {}),
      titleTaskModel: selection(raw.ai.titleTaskModel), modelSelectionInitialized: raw.ai.modelSelectionInitialized },
    credentials: raw.credentials,
    ...(privateMemory ? { privateMemory } : {}),
  };
}

export async function backupContext(files: Record<string, Uint8Array>): Promise<string> {
  const hashes: [string, string][] = [];
  for (const name of Object.keys(files).filter((name) => name !== CREDENTIALS_PATH).sort()) {
    hashes.push([name, await hashBackupBytes(files[name])]);
  }
  return hashBackupBytes(strToU8(JSON.stringify(hashes)));
}

export function writeBackupArchive(files: Record<string, Uint8Array>, envelope?: string): Uint8Array {
  if (!files["manifest.json"] || files["manifest.json"].length > JSON_MAX_BYTES) {
    throw new BackupError("配置内容过大，请精简 AI 连接与模型列表后备份。");
  }
  const entries = { ...files, ...(envelope ? { [CREDENTIALS_PATH]: strToU8(envelope) } : {}) };
  if (Object.values(entries).reduce((sum, bytes) => sum + bytes.length, 0) > BACKUP_MAX_BYTES) {
    throw new BackupError(BACKUP_TOO_LARGE);
  }
  const bytes = zipSync(entries, { level: 0 });
  if (bytes.length > BACKUP_MAX_BYTES) throw new BackupError(BACKUP_TOO_LARGE);
  return bytes;
}

export async function readBackupArchive(bytes: Uint8Array): Promise<ParsedBackup> {
  if (!bytes.length || bytes.length > BACKUP_MAX_BYTES) invalidBackup();
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    let total = 0;
    let invalid = false;
    const names = new Set<string>();
    const stop = unzip(bytes, {
      filter(file) {
        const allowed = file.name === "manifest.json" || file.name === CREDENTIALS_PATH || /^suites\/\d{1,3}\.zpet$/.test(file.name);
        total += file.originalSize;
        if (!allowed || names.has(file.name) || names.size >= BACKUP_MAX_OBJECTS + 2
          || !Number.isSafeInteger(file.originalSize) || file.originalSize <= 0
          || !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > BACKUP_MAX_BYTES
          || (file.compression === 0 && file.size !== file.originalSize)
          || total > BACKUP_MAX_BYTES || ![0, 8].includes(file.compression)
          || (file.name.endsWith(".json") && file.originalSize > JSON_MAX_BYTES)) invalid = true;
        names.add(file.name);
        return !invalid;
      },
    }, (error, entries) => {
      if (error || invalid || !entries || Object.values(entries).reduce((sum, entry) => sum + entry.length, 0) > BACKUP_MAX_BYTES) reject(new BackupError("这份备份文件无法识别。"));
      else resolve(entries);
    });
    if (invalid) { stop(); reject(new BackupError("这份备份文件包含不支持的条目或超过大小限制。")); }
  }).catch((error) => { if (error instanceof BackupError) throw error; invalidBackup(); });
  if (!files["manifest.json"]) invalidBackup();
  const manifest = readManifest(files["manifest.json"]);
  const memory = manifest.privateMemory;
  const bodies: BackupMemoryBody[] = [...(memory?.entries ?? [])];
  if (memory?.builtin) bodies.push(memory.builtin);
  for (const entry of bodies) {
    if (await hashBackupBytes(strToU8(entry.content)) !== entry.sha256) invalidBackup();
  }
  const expected = new Set(["manifest.json", ...manifest.suites.map((suite) => suite.path),
    ...(manifest.credentials === "encrypted" ? [CREDENTIALS_PATH] : [])]);
  if (expected.size !== Object.keys(files).length || Object.keys(files).some((path) => !expected.has(path))) invalidBackup();
  const bundles: PetSuitePackageBundle[] = [];
  let expandedBytes = 0;
  for (const suite of manifest.suites) {
    if (!files[suite.path] || await hashBackupBytes(files[suite.path]) !== suite.sha256) invalidBackup();
    const bundle = await parsePetSuitePackageArchive(files[suite.path], BACKUP_MAX_BYTES - expandedBytes);
    if (!bundle) invalidBackup();
    expandedBytes += Object.values(bundle.assets).reduce((sum, asset) => sum + asset.bytes.length, bundle.preview?.bytes.length ?? 0);
    if (expandedBytes > BACKUP_MAX_BYTES) invalidBackup();
    bundles.push(bundle);
  }
  return { manifest, bundles, context: await backupContext(files),
    ...(manifest.credentials === "encrypted" ? { envelope: strFromU8(files[CREDENTIALS_PATH]) } : {}) };
}

function isValidUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  return true;
}
