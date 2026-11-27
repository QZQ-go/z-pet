use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};

use super::routing::validate_ai_provider_id;
use super::types::{AI_LOCAL_CREDENTIALS_TEMP_SUFFIX, MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES};

pub(crate) const HATCH_PROVIDER_EMAIL_CREDENTIAL_REF: &str = "hatch-provider:email";
pub(crate) const HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF: &str = "hatch-provider:password";
static LOCAL_CREDENTIALS_WRITE_LOCK: Mutex<()> = Mutex::new(());

/// ZP-2026-0085：允许保存 / 删除 / 列出凭据 ref 的窗口。控制台是唯一 AI
/// 设置表面；主窗口额外承载 e2e-ai-persistence 验收视图（与控制台保存同
/// 序）；pet-lab 维护 hatch provider 账号凭据（只写状态，不读明文）。
/// 其余 WebView（聊天、图库、resize、assistant space 等）不得批量读取或写入。
const AI_CREDENTIAL_MUTATE_WINDOW_LABELS: &[&str] = &["pet-console", "main", "pet-lab"];

pub(crate) fn authorize_ai_credential_mutation(label: &str) -> Result<(), String> {
    if AI_CREDENTIAL_MUTATE_WINDOW_LABELS.contains(&label) {
        Ok(())
    } else {
        Err("ai-credential-window-not-allowed".to_string())
    }
}

#[derive(Deserialize, Serialize)]
struct AiLocalCredentialsFile {
    version: u8,
    providers: HashMap<String, AiLocalCredentialEntry>,
}

#[derive(Deserialize, Serialize)]
struct AiLocalCredentialEntry {
    #[serde(rename = "type")]
    credential_type: String,
    value: String,
}

pub(crate) fn validate_ai_credential_ref(credential_ref: &str) -> Result<&str, String> {
    if matches!(
        credential_ref,
        HATCH_PROVIDER_EMAIL_CREDENTIAL_REF | HATCH_PROVIDER_PASSWORD_CREDENTIAL_REF
    ) {
        return Ok(credential_ref);
    }

    if validate_ai_provider_id(credential_ref).is_ok() {
        return Ok(credential_ref);
    }

    let Some(connection_id) = credential_ref.strip_prefix("ai-connection:") else {
        return Err("Unsupported AI credential ref".to_string());
    };

    if connection_id.is_empty() || connection_id.len() > 512 {
        return Err("Unsupported AI credential ref".to_string());
    }

    if connection_id
        .chars()
        .any(|character| character.is_control())
    {
        return Err("Unsupported AI credential ref".to_string());
    }

    Ok(credential_ref)
}

pub(crate) fn ai_get_local_credential_by_ref(
    credential_ref: &str,
) -> Result<Option<String>, String> {
    let path = local_credentials_file_path()?;
    ai_get_local_credential_by_ref_from_file(&path, credential_ref)
}

pub(crate) fn ai_get_local_credential_by_ref_from_file(
    path: &Path,
    credential_ref: &str,
) -> Result<Option<String>, String> {
    let credential_ref = validate_ai_credential_ref(credential_ref)?.to_string();
    let mut credentials = read_local_credentials_file(path)?;
    Ok(credentials
        .remove(&credential_ref)
        .filter(|key| !key.is_empty()))
}

/// Read-only credential presence check for the authoring readiness probe
/// (ZP-2026-0158 A). Unlike `ai_get_local_credential_by_ref` it never creates
/// the credentials directory, never tightens permissions and never returns
/// the stored value — only whether the referenced entry is present.
pub(crate) fn ai_credential_ref_present(credential_ref: &str) -> Result<bool, String> {
    let path = local_credentials_file_path()?;
    ai_credential_ref_present_from_file(&path, credential_ref)
}

pub(crate) fn ai_credential_ref_present_from_file(
    path: &Path,
    credential_ref: &str,
) -> Result<bool, String> {
    let credential_ref = validate_ai_credential_ref(credential_ref)?.to_string();
    if !path.exists() {
        return Ok(false);
    }
    if path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Local credentials file must not be a symlink".to_string());
    }
    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() > MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES {
        return Err("Invalid local credentials file".to_string());
    }
    let text = fs::read_to_string(path).map_err(|error| error.to_string())?;
    let parsed: AiLocalCredentialsFile =
        serde_json::from_str(&text).map_err(|error| error.to_string())?;
    Ok(parsed
        .providers
        .get(&credential_ref)
        .map(|entry| entry.credential_type == "apiKey" && !entry.value.trim().is_empty())
        .unwrap_or(false))
}

/// 本机凭据文件：默认 `<profile>/credentials.json`，可经 `ZPET_CREDENTIALS_FILE`
/// 单独覆盖（ZP-2026-0181）。文件本身及其临时文件对文件工具私有，但不再把整个
/// profile 根当作凭据根——profile 内还承载工作区与 canonical user data。
pub(crate) fn local_credentials_file_path() -> Result<PathBuf, String> {
    Ok(crate::profile::Profile::detect()?
        .credentials_file()
        .to_path_buf())
}

/// 凭据文件所在的目录；只用于目录级权限收紧与健康检查。
pub(crate) fn local_credentials_root_path() -> Result<PathBuf, String> {
    Ok(local_credentials_file_path()?
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_default())
}

/// 与凭据文件同目录的原子写入临时文件。
fn local_credentials_temp_path(file: &Path) -> PathBuf {
    let mut name = file
        .file_name()
        .map(|name| name.to_os_string())
        .unwrap_or_default();
    name.push(AI_LOCAL_CREDENTIALS_TEMP_SUFFIX);
    file.parent().unwrap_or(Path::new("")).join(name)
}

/// ZP-2026-0085：凭据存储策略（按平台编译期固定）。
/// - macOS / Linux：用户目录下凭据文件，目录 0700 / 文件 0600；
/// - Windows：无 Unix 权限模型，依赖用户 profile 的 NTFS ACL，
///   同一用户下的进程可读取明文（风险提示必须明示）。
/// 系统钥匙串（Keychain / Credential Manager / Secret Service）经评估
/// 不作为默认后端：Linux 无 Secret Service 的环境会直接不可用，且无确认
/// 的批量迁移违反本任务的可回滚约束；评估记录见
/// docs/architecture/ai/ai-credential-boundary.done.md。
pub(crate) fn credential_storage_policy() -> &'static str {
    if cfg!(unix) {
        "unix-user-file-0600"
    } else {
        "windows-user-profile-acl"
    }
}

pub(crate) fn credential_storage_risk_notice() -> &'static str {
    if cfg!(unix) {
        "unix-user-file-shared-user-risk"
    } else {
        "windows-user-profile-acl-plaintext-risk"
    }
}

#[cfg(unix)]
fn credential_path_is_private(path: &Path, expected_mode: u32) -> Option<bool> {
    use std::os::unix::fs::PermissionsExt;

    fs::metadata(path)
        .ok()
        .map(|metadata| metadata.permissions().mode() & 0o777 == expected_mode)
}

#[cfg(not(unix))]
fn credential_path_is_private(_path: &Path, _expected_mode: u32) -> Option<bool> {
    // Windows 分支没有 Unix 权限位可比对；策略与风险由
    // credential_storage_policy / credential_storage_risk_notice 明示。
    None
}

#[derive(Serialize)]
pub(crate) struct AiCredentialStorageHealth {
    pub(crate) platform: String,
    pub(crate) policy: String,
    pub(crate) risk_notice: String,
    /// Unix：目录权限是否为 0700；文件不存在或非 Unix 平台为 None。
    pub(crate) directory_private: Option<bool>,
    /// Unix：凭据文件权限是否为 0600；文件不存在或非 Unix 平台为 None。
    pub(crate) file_private: Option<bool>,
}

/// 只读健康检查：不返回任何 secret，不修改权限（收紧发生在正常读写路径）。
pub(crate) fn credential_storage_health() -> Result<AiCredentialStorageHealth, String> {
    credential_storage_health_at(&local_credentials_file_path()?)
}

pub(crate) fn credential_storage_health_at(
    file: &Path,
) -> Result<AiCredentialStorageHealth, String> {
    let root = file.parent().unwrap_or(Path::new(""));

    Ok(AiCredentialStorageHealth {
        platform: std::env::consts::OS.to_string(),
        policy: credential_storage_policy().to_string(),
        risk_notice: credential_storage_risk_notice().to_string(),
        directory_private: credential_path_is_private(root, 0o700),
        file_private: credential_path_is_private(file, 0o600),
    })
}

#[cfg(unix)]
pub(crate) fn set_private_directory_permissions(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).map_err(|error| error.to_string())
}

#[cfg(not(unix))]
pub(crate) fn set_private_directory_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(unix)]
pub(crate) fn set_private_file_permissions(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(|error| error.to_string())
}

#[cfg(not(unix))]
pub(crate) fn set_private_file_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

pub(crate) fn reject_symlink_path(path: &Path, message: &str) -> Result<(), String> {
    if path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err(message.to_string());
    }

    Ok(())
}

pub(crate) fn prepare_local_credentials_parent(path: &Path) -> Result<&Path, String> {
    let root = path
        .parent()
        .ok_or_else(|| "Invalid local credentials parent".to_string())?;

    if root
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Local credentials directory must not be a symlink".to_string());
    }

    fs::create_dir_all(root).map_err(|error| error.to_string())?;
    set_private_directory_permissions(root)?;
    Ok(root)
}

pub(crate) fn sanitize_ai_local_credentials(
    credentials: HashMap<String, String>,
) -> Result<HashMap<String, String>, String> {
    let mut sanitized = HashMap::new();

    for (provider_id, credential) in credentials {
        let provider_id = validate_ai_credential_ref(&provider_id)?.to_string();
        let credential = credential.trim().to_string();

        if !credential.is_empty() || provider_id.starts_with("ai-connection:") {
            sanitized.insert(provider_id, credential);
        }
    }

    Ok(sanitized)
}

pub(crate) fn read_local_credentials_file(path: &Path) -> Result<HashMap<String, String>, String> {
    prepare_local_credentials_parent(path)?;

    if !path.exists() {
        return Ok(HashMap::new());
    }

    reject_symlink_path(path, "Local credentials file must not be a symlink")?;
    set_private_file_permissions(path)?;

    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() > MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES {
        return Err("Invalid local credentials file".to_string());
    }

    let text = fs::read_to_string(path).map_err(|error| error.to_string())?;
    let parsed: AiLocalCredentialsFile =
        serde_json::from_str(&text).map_err(|error| error.to_string())?;
    let mut credentials = HashMap::new();

    for (provider_id, entry) in parsed.providers {
        if validate_ai_credential_ref(&provider_id).is_err() {
            continue;
        }

        let value = entry.value.trim().to_string();
        // In the native map an empty connection entry represents an explicit
        // clear. A missing entry still permits migration from provider keys.
        if entry.credential_type == "cleared" && provider_id.starts_with("ai-connection:") {
            credentials.insert(provider_id, String::new());
        } else if entry.credential_type == "apiKey" && !value.is_empty() {
            credentials.insert(provider_id, value);
        }
    }

    Ok(credentials)
}

/// ZP-2026-0085：整表写入只保留给测试 fixture；生产写入必须走单项
/// `mutate_local_credentials_file`，避免任何调用方重写整份凭据表。
#[cfg(test)]
pub(crate) fn write_local_credentials_file(
    path: &Path,
    credentials: HashMap<String, String>,
) -> Result<(), String> {
    let _guard = LOCAL_CREDENTIALS_WRITE_LOCK
        .lock()
        .map_err(|_| "credential-unavailable".to_string())?;
    write_local_credentials_file_unlocked(path, credentials)
}

/// Keep backup merge/rollback atomic relative to other application credential writes.
pub(crate) fn mutate_local_credentials_file(
    path: &Path,
    mutate: impl FnOnce(&mut HashMap<String, String>) -> Result<(), String>,
) -> Result<(), String> {
    let _guard = LOCAL_CREDENTIALS_WRITE_LOCK
        .lock()
        .map_err(|_| "credential-unavailable".to_string())?;
    let mut credentials = read_local_credentials_file(path)?;
    mutate(&mut credentials)?;
    write_local_credentials_file_unlocked(path, credentials)
}

fn write_local_credentials_file_unlocked(
    path: &Path,
    credentials: HashMap<String, String>,
) -> Result<(), String> {
    let root = prepare_local_credentials_parent(path)?;
    let temp_path = local_credentials_temp_path(path);
    reject_symlink_path(path, "Local credentials file must not be a symlink")?;
    reject_symlink_path(
        &temp_path,
        "Local credentials temp file must not be a symlink",
    )?;

    let providers = sanitize_ai_local_credentials(credentials)?
        .into_iter()
        .map(|(provider_id, value)| {
            (
                provider_id,
                AiLocalCredentialEntry {
                    credential_type: if value.is_empty() {
                        "cleared"
                    } else {
                        "apiKey"
                    }
                    .to_string(),
                    value,
                },
            )
        })
        .collect::<HashMap<_, _>>();
    let payload = AiLocalCredentialsFile {
        version: 1,
        providers,
    };
    let text = serde_json::to_string_pretty(&payload).map_err(|error| error.to_string())?;
    if text.len() as u64 + 1 > MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES {
        return Err("Invalid local credentials file size".into());
    }
    // The replacement is private before writing and is the only fallible commit step.
    // This also keeps a failed backup merge from producing an unreadable oversized store.
    let mut temporary = tempfile::NamedTempFile::new_in(root).map_err(|error| error.to_string())?;
    set_private_file_permissions(temporary.path())?;
    temporary
        .write_all(text.as_bytes())
        .and_then(|_| temporary.write_all(b"\n"))
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|error| error.to_string())?;
    temporary
        .persist(path)
        .map_err(|error| error.error.to_string())?;
    Ok(())
}

/// ZP-2026-0085：intent API 的单项保存。空白 credential 等价删除该 ref，
/// 与旧 keychain set 语义一致；不会触碰其他条目。
pub(crate) fn ai_save_local_credential_to_file(
    path: &Path,
    credential_ref: &str,
    credential: &str,
) -> Result<(), String> {
    let credential_ref = validate_ai_credential_ref(credential_ref)?.to_string();
    let normalized = credential.trim().to_string();
    mutate_local_credentials_file(path, |credentials| {
        if normalized.is_empty() {
            credentials.remove(&credential_ref);
        } else {
            credentials.insert(credential_ref.clone(), normalized.clone());
        }
        Ok(())
    })
}

/// ZP-2026-0085：删除连接时同步清理连接级 ref 与旧 provider id fallback key。
pub(crate) fn ai_delete_local_credential_from_file(
    path: &Path,
    credential_ref: &str,
    legacy_provider_id: Option<&str>,
) -> Result<(), String> {
    let credential_ref = validate_ai_credential_ref(credential_ref)?.to_string();
    let legacy_provider_id = legacy_provider_id
        .map(validate_ai_provider_id)
        .transpose()?
        .map(str::to_string);
    mutate_local_credentials_file(path, |credentials| {
        credentials.remove(&credential_ref);
        if let Some(legacy_provider_id) = &legacy_provider_id {
            credentials.remove(legacy_provider_id);
        }
        Ok(())
    })
}

pub(crate) fn ai_clear_connection_credential_from_file(
    path: &Path,
    reference: &str,
) -> Result<(), String> {
    validate_ai_credential_ref(reference)?;
    if !reference.starts_with("ai-connection:") {
        return Err("Expected a connection credential ref".into());
    }
    mutate_local_credentials_file(path, |credentials| {
        credentials.insert(reference.to_owned(), String::new());
        Ok(())
    })
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(untagged)]
pub(crate) enum AiCredentialRefStatus {
    Configured(String),
    Cleared { cleared: String },
}

/// Existing IPC callers receive only configured refs. Settings may request
/// the explicitly cleared refs in the same atomic snapshot, without values.
pub(crate) fn ai_list_local_credential_refs_from_file(
    path: &Path,
    include_cleared: bool,
) -> Result<Vec<AiCredentialRefStatus>, String> {
    let mut entries: Vec<_> = read_local_credentials_file(path)?.into_iter().collect();
    entries.sort_unstable_by(|a, b| a.0.cmp(&b.0));
    let refs = entries
        .into_iter()
        .filter_map(|(reference, key)| {
            if !key.is_empty() {
                Some(AiCredentialRefStatus::Configured(reference))
            } else if include_cleared {
                Some(AiCredentialRefStatus::Cleared { cleared: reference })
            } else {
                None
            }
        })
        .collect();
    Ok(refs)
}

pub(crate) fn ai_get_local_credential_for_ref(
    credential_ref: Option<String>,
    provider_id: String,
    legacy_provider_id: Option<String>,
) -> Result<Option<String>, String> {
    let path = local_credentials_file_path()?;
    ai_get_local_credential_for_ref_from_file(
        &path,
        credential_ref,
        provider_id,
        legacy_provider_id,
    )
}

pub(crate) fn ai_get_local_credential_for_ref_from_file(
    path: &Path,
    credential_ref: Option<String>,
    provider_id: String,
    legacy_provider_id: Option<String>,
) -> Result<Option<String>, String> {
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
    let legacy_provider_id = legacy_provider_id
        .map(|value| validate_ai_provider_id(&value).map(str::to_string))
        .transpose()?;
    let mut credentials = read_local_credentials_file(path)?;
    let normalized_ref = credential_ref
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    if let Some(credential_ref) = normalized_ref {
        let credential_ref = validate_ai_credential_ref(&credential_ref)?.to_string();

        if let Some(credential) = credentials.remove(&credential_ref) {
            return Ok((!credential.is_empty()).then_some(credential));
        }
        // A backup can contain an arbitrary endpoint. Its new connection must
        // only use an explicitly restored or entered key, never a local fallback.
        if credential_ref.starts_with("ai-connection:backup-") {
            return Ok(None);
        }
    }

    Ok(credentials.remove(&provider_id).or_else(|| {
        legacy_provider_id
            .as_deref()
            .and_then(|legacy_provider_id| credentials.remove(legacy_provider_id))
    }))
}
