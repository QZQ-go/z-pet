//! 用户 profile 的导出与恢复（ZP-2026-0181 切片 7）。
//!
//! ```text
//! <profile>/data/backups/z-pet-profile-<UTC 时间>-<随机>/     一份导出
//!   manifest.json     版本化清单：分区、逐文件字节数与 SHA-256、跳过的链接
//!   receipt.json      事务回执：清单哈希与计数，最后写入，随目录原子落位
//!   data/…            与 profile 根同构的内容（data/…、workspace、workspace-<id>、credentials.json）
//! <profile>/data/backups/pre-restore-<UTC 时间>-<随机>/      恢复时被替换下来的原件
//! <profile>/data/backups/restore-receipt-<UTC 时间>-<随机>.json
//! ```
//!
//! 导出先在临时目录里完整生成，再原子改名为最终目录，任何一步失败都不留下半份导出。
//! SQLite 一致快照用 `VACUUM INTO` 取得，不复制在线的 WAL / journal 文件。恢复前先校验
//! 整份清单，全部通过后把要恢复的文件复制到暂存目录并逐个核对，再按单元（分区目录、
//! 单个工作区或凭据文件）用一次改名整体替换；替换后逐文件复核，失败则回滚。凭据默认
//! 不导出，导出与恢复各自需要显式选择才带上它；`data/backups/` 自身不进入导出。
//! 恢复是停机操作：执行前退出应用。
use crate::profile::{self, Profile};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const EXPORT_FORMAT: &str = "z-pet-profile-export";
const EXPORT_VERSION: u8 = 1;
const RECEIPT_FORMAT: &str = "z-pet-profile-export-receipt";
const RESTORE_RECEIPT_FORMAT: &str = "z-pet-profile-restore-receipt";
const MANIFEST_FILE: &str = "manifest.json";
const RECEIPT_FILE: &str = "receipt.json";
const DATA_DIRECTORY: &str = "data";
const BACKUPS_DIRECTORY: &str = "backups";
const WORKSPACE_DIRECTORY: &str = "workspace";
const MAX_MANIFEST_BYTES: u64 = 64 * 1024 * 1024;
const MAX_FILES: usize = 500_000;
const CHUNK_BYTES: usize = 256 * 1024;
const CHAT_DATABASE_FILE: &str = "chat.sqlite";
const CREDENTIALS_ENTRY: &str = profile::CREDENTIALS_FILE_NAME;

/// profile 的一个分区，也是单独迁移 / 恢复的单位。
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Part {
    Settings,
    SuiteLibrary,
    Conversations,
    Assets,
    Skills,
    AssistantPrivate,
    /// 共享工作区与全部专属工作区。
    Workspace,
    /// `data/` 下尚未归入已知分区的其他条目。
    DataOther,
    Credentials,
}

impl Part {
    fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "settings" => Self::Settings,
            "suite-library" => Self::SuiteLibrary,
            "conversations" => Self::Conversations,
            "assets" => Self::Assets,
            "skills" => Self::Skills,
            "assistant-private" => Self::AssistantPrivate,
            "workspace" => Self::Workspace,
            "data-other" => Self::DataOther,
            "credentials" => Self::Credentials,
            _ => return None,
        })
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Settings => "settings",
            Self::SuiteLibrary => "suite-library",
            Self::Conversations => "conversations",
            Self::Assets => "assets",
            Self::Skills => "skills",
            Self::AssistantPrivate => "assistant-private",
            Self::Workspace => "workspace",
            Self::DataOther => "data-other",
            Self::Credentials => "credentials",
        }
    }
}

/// 默认导出的分区：除凭据以外的全部。
const DEFAULT_PARTS: [Part; 8] = [
    Part::Settings,
    Part::SuiteLibrary,
    Part::Conversations,
    Part::Assets,
    Part::Skills,
    Part::AssistantPrivate,
    Part::Workspace,
    Part::DataOther,
];

#[derive(Clone, Debug, Default)]
pub(crate) struct ExportOptions {
    /// 导出目录的父目录；默认是 `<profile>/data/backups/`，必须已存在且是绝对路径。
    pub destination: Option<PathBuf>,
    /// 凭据默认不导出，显式选择才带上。
    pub include_credentials: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub(crate) struct FileEntry {
    /// 相对 profile 根的路径（`/` 分隔）；凭据固定为 `credentials.json`。
    pub path: String,
    pub part: Part,
    pub bytes: u64,
    pub sha256: String,
    /// 由 `VACUUM INTO` 取得的 SQLite 一致快照。
    #[serde(default)]
    pub sqlite: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub(crate) struct Manifest {
    pub format: String,
    pub version: u8,
    pub created_at: String,
    #[serde(default)]
    pub app_version: String,
    pub parts: Vec<Part>,
    #[serde(default)]
    pub includes_credentials: bool,
    pub files: Vec<FileEntry>,
    pub total_bytes: u64,
    /// 不跟随的符号链接；它们不进入导出。
    #[serde(default)]
    pub skipped: Vec<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub(crate) struct Receipt {
    pub format: String,
    pub version: u8,
    pub exported_at: String,
    pub directory: String,
    pub parts: Vec<String>,
    pub file_count: usize,
    pub total_bytes: u64,
    pub manifest_sha256: String,
    pub skipped: Vec<String>,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct RestoreOptions {
    /// 默认恢复导出里的全部分区（凭据除外）。
    pub parts: Option<Vec<Part>>,
    /// 导出里有凭据、并且这里显式选择时才恢复凭据。
    pub include_credentials: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub(crate) struct RestoreReceipt {
    pub format: String,
    pub version: u8,
    pub restored_at: String,
    pub source: String,
    pub parts: Vec<String>,
    pub units: Vec<String>,
    pub file_count: usize,
    pub total_bytes: u64,
    pub manifest_sha256: String,
    /// 被替换下来的原件所在目录；没有原件被替换时为 `None`。
    pub pre_restore: Option<String>,
    pub verified: bool,
}

struct Verified {
    manifest: Manifest,
    manifest_sha256: String,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or_default()
}

/// `20261128T031500Z`：UTC，文件名安全。民用历换算来自 Howard Hinnant 的算法。
fn utc_stamp() -> String {
    let seconds = now();
    let days = (seconds / 86_400) as i64;
    let remainder = seconds % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let mut year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let mp = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    if month <= 2 {
        year += 1;
    }
    format!(
        "{year:04}{month:02}{day:02}T{:02}{:02}{:02}Z",
        remainder / 3_600,
        (remainder % 3_600) / 60,
        remainder % 60
    )
}

fn iso_now() -> String {
    let stamp = utc_stamp();
    format!(
        "{}-{}-{}T{}:{}:{}Z",
        &stamp[0..4],
        &stamp[4..6],
        &stamp[6..8],
        &stamp[9..11],
        &stamp[11..13],
        &stamp[13..15]
    )
}

fn nonce() -> Result<String, String> {
    use ring::rand::{SecureRandom, SystemRandom};
    let mut bytes = [0u8; 3];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "backup-unavailable".to_owned())?;
    Ok(format!(
        "{:06x}",
        u32::from_be_bytes([0, bytes[0], bytes[1], bytes[2]])
    ))
}

fn display(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// 相对路径的规范写法：`/` 分隔，不含 `..`、空段或控制字符。
fn valid_relative(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 4096
        && !value.contains('\\')
        && !value.chars().any(char::is_control)
        && Path::new(value)
            .components()
            .all(|component| matches!(component, Component::Normal(_)))
}

fn relative(root: &Path, path: &Path) -> Result<String, String> {
    let text = path
        .strip_prefix(root)
        .map_err(|_| "export-invalid-path".to_owned())?
        .to_string_lossy()
        .replace('\\', "/");
    if !valid_relative(&text) {
        return Err("export-invalid-path".to_owned());
    }
    Ok(text)
}

fn sorted_entries(directory: &Path) -> Result<Vec<PathBuf>, String> {
    let mut entries = Vec::new();
    match fs::read_dir(directory) {
        Ok(read) => {
            for entry in read {
                entries.push(entry.map_err(|_| "backup-unavailable".to_owned())?.path());
            }
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(_) => return Err("backup-unavailable".to_owned()),
    }
    entries.sort();
    Ok(entries)
}

fn is_link(metadata: &fs::Metadata) -> bool {
    metadata.file_type().is_symlink()
}

fn private_directory(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o700))
            .map_err(|_| "backup-unavailable".to_owned())?;
    }
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

fn private_file(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))
            .map_err(|_| "backup-unavailable".to_owned())?;
    }
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

/// 把 `input` 里剩下的内容写成文件并计算 SHA-256；调用方负责确认它不是链接。
fn pump(mut input: impl Read, mut output: Option<&mut fs::File>) -> Result<(u64, String), String> {
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; CHUNK_BYTES];
    let mut bytes = 0u64;
    loop {
        let count = input
            .read(&mut buffer)
            .map_err(|_| "backup-unavailable".to_owned())?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
        if let Some(output) = output.as_deref_mut() {
            output
                .write_all(&buffer[..count])
                .map_err(|_| "backup-unavailable".to_owned())?;
        }
        bytes += count as u64;
    }
    Ok((bytes, format!("{:x}", hasher.finalize())))
}

/// 复制一个普通文件并计算 SHA-256。
fn copy_hashed(source: &Path, destination: &Path) -> Result<(u64, String), String> {
    let metadata = fs::symlink_metadata(source).map_err(|_| "backup-unavailable".to_owned())?;
    if is_link(&metadata) || !metadata.is_file() {
        return Err("export-invalid-path".to_owned());
    }
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|_| "backup-unavailable".to_owned())?;
    }
    let input = fs::File::open(source).map_err(|_| "backup-unavailable".to_owned())?;
    let mut output = fs::File::create(destination).map_err(|_| "backup-unavailable".to_owned())?;
    let hashed = pump(input, Some(&mut output))?;
    output
        .sync_all()
        .map_err(|_| "backup-unavailable".to_owned())?;
    Ok(hashed)
}

fn hash_file(path: &Path) -> Result<(u64, String), String> {
    let metadata = fs::symlink_metadata(path).map_err(|_| "integrity-mismatch".to_owned())?;
    if is_link(&metadata) || !metadata.is_file() {
        return Err("integrity-mismatch".to_owned());
    }
    let input = fs::File::open(path).map_err(|_| "integrity-mismatch".to_owned())?;
    pump(input, None).map_err(|_| "integrity-mismatch".to_owned())
}

/// 用 `VACUUM INTO` 取 SQLite 一致快照：结果包含已提交的 WAL 内容，本身是干净的单文件库。
fn sqlite_snapshot(source: &Path, destination: &Path) -> Result<(), String> {
    let flags = if source.file_name().and_then(|name| name.to_str())
        == Some(super::chat_turns::DATABASE_FILE)
    {
        // A stopped experimental host can leave a hot rollback journal.
        OpenFlags::SQLITE_OPEN_READ_WRITE
    } else {
        OpenFlags::SQLITE_OPEN_READ_ONLY
    };
    let connection = Connection::open_with_flags(source, flags)
        .map_err(|_| "sqlite-snapshot-failed".to_owned())?;
    connection
        .busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| "sqlite-snapshot-failed".to_owned())?;
    connection
        .execute("VACUUM INTO ?1", [destination.to_string_lossy().as_ref()])
        .map_err(|_| "sqlite-snapshot-failed".to_owned())?;
    Ok(())
}

fn sqlite_ok(path: &Path) -> bool {
    let Ok(connection) = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY) else {
        return false;
    };
    let Ok(mut statement) = connection.prepare("PRAGMA quick_check") else {
        return false;
    };
    matches!(
        statement.query_row([], |row| row.get::<_, String>(0)),
        Ok(value) if value == "ok"
    )
}

/// 在线的 WAL / journal 文件不复制：主库已经取了一致快照。
fn online_sqlite_sidecar(name: &str) -> bool {
    name.ends_with("-wal") || name.ends_with("-shm") || name.ends_with("-journal")
}

/// 递归收集目录里的普通文件（相对目录的 `/` 路径）；符号链接只记录，不跟随。
fn collect(
    directory: &Path,
    prefix: &str,
    skipped: &mut Vec<String>,
    files: &mut Vec<String>,
) -> Result<(), String> {
    for entry in sorted_entries(directory)? {
        let Some(name) = entry.file_name().and_then(|value| value.to_str()) else {
            return Err("export-invalid-path".to_owned());
        };
        if !valid_relative(name) {
            return Err("export-invalid-path".to_owned());
        }
        let path = if prefix.is_empty() {
            name.to_owned()
        } else {
            format!("{prefix}/{name}")
        };
        let metadata = fs::symlink_metadata(&entry).map_err(|_| "backup-unavailable".to_owned())?;
        if is_link(&metadata) {
            skipped.push(path);
        } else if metadata.is_dir() {
            collect(&entry, &path, skipped, files)?;
        } else if metadata.is_file() {
            files.push(path);
        } else {
            return Err("export-invalid-path".to_owned());
        }
    }
    Ok(())
}

/// 每个分区对应的 profile 单元：目录（相对 profile 根）或凭据文件。
fn unit_names(profile: &Profile, part: Part) -> Result<Vec<String>, String> {
    let home = profile.home();
    let data = profile.data_root();
    Ok(match part {
        Part::Credentials => vec![CREDENTIALS_ENTRY.to_owned()],
        Part::Settings => vec!["data/settings".to_owned()],
        Part::SuiteLibrary => {
            vec![relative(home, &profile::suite_library_directory(&data))?]
        }
        Part::Conversations => vec![relative(home, &profile.conversations_root())?],
        Part::Assets => vec![relative(home, &profile.assets_root())?],
        Part::Skills => vec![relative(home, &profile.skills_root())?],
        Part::AssistantPrivate => {
            vec![relative(
                home,
                &profile::assistant_private_directory(&data),
            )?]
        }
        Part::Workspace => {
            let mut names = Vec::new();
            for entry in sorted_entries(home)? {
                let Some(name) = entry.file_name().and_then(|value| value.to_str()) else {
                    continue;
                };
                if name == WORKSPACE_DIRECTORY || profile::is_dedicated_workspace_name(name) {
                    names.push(name.to_owned());
                }
            }
            names
        }
        Part::DataOther => {
            let known = [
                profile.settings_root(),
                profile::suite_library_directory(&data),
                profile.conversations_root(),
                profile.assets_root(),
                profile.skills_root(),
                profile::assistant_private_directory(&data),
                data.join(BACKUPS_DIRECTORY),
            ];
            let mut names = Vec::new();
            for entry in sorted_entries(&data)? {
                if !known.iter().any(|path| path == &entry) {
                    names.push(relative(home, &entry)?);
                }
            }
            names
        }
    })
}

/// 一个清单条目所属的单元：凭据文件、`data/<分区>`、单个工作区目录。
fn unit_of(path: &str) -> Option<String> {
    let parts: Vec<&str> = path.split('/').collect();
    match parts.as_slice() {
        [single] if *single == CREDENTIALS_ENTRY => Some(CREDENTIALS_ENTRY.to_owned()),
        ["data", name, ..] if !name.is_empty() => Some(format!("data/{name}")),
        [workspace, ..] if *workspace == WORKSPACE_DIRECTORY => {
            Some(WORKSPACE_DIRECTORY.to_owned())
        }
        [dedicated, ..] if profile::is_dedicated_workspace_name(dedicated) => {
            Some((*dedicated).to_owned())
        }
        _ => None,
    }
}

/// 单元是否属于它声称的分区。
fn unit_matches_part(profile: &Profile, unit: &str, part: Part) -> bool {
    unit_names(profile, part).is_ok_and(|names| names.contains(&unit.to_owned()))
        || match (part, unit) {
            // 目标 profile 里可以还没有这个工作区：共享工作区按名字，专属工作区按目录名形式。
            (Part::Workspace, WORKSPACE_DIRECTORY) => true,
            (Part::Workspace, name) => profile::is_dedicated_workspace_name(name),
            (Part::DataOther, name) => name.strip_prefix("data/").is_some_and(|rest| {
                !rest.is_empty() && !rest.contains('/') && rest != BACKUPS_DIRECTORY
            }),
            _ => false,
        }
}

/// 导出 profile。返回的回执与导出目录里的 `receipt.json` 内容一致。
pub(crate) fn export(profile: &Profile, options: &ExportOptions) -> Result<Receipt, String> {
    let mut parts: Vec<Part> = DEFAULT_PARTS.to_vec();
    if options.include_credentials {
        parts.push(Part::Credentials);
    }
    let managed = options.destination.is_none();
    let parent = options
        .destination
        .clone()
        .unwrap_or_else(|| profile.data_root().join(BACKUPS_DIRECTORY));
    if !parent.is_absolute() {
        return Err("export-invalid-path".to_owned());
    }
    fs::create_dir_all(&parent).map_err(|_| "backup-unavailable".to_owned())?;
    // 自己的备份目录收紧为私有；用户指定的目录保持原有权限。
    if managed {
        private_directory(&parent)?;
    }
    let staging = parent.join(format!(".exporting-{}-{}", std::process::id(), nonce()?));
    let final_directory = parent.join(format!("z-pet-profile-{}-{}", utc_stamp(), nonce()?));
    if staging.exists() || final_directory.exists() {
        return Err("export-exists".to_owned());
    }
    let result = export_into(profile, &parts, &staging, &final_directory);
    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    result
}

fn export_into(
    profile: &Profile,
    parts: &[Part],
    staging: &Path,
    final_directory: &Path,
) -> Result<Receipt, String> {
    let home = profile.home();
    fs::create_dir(staging).map_err(|_| "backup-unavailable".to_owned())?;
    private_directory(staging)?;
    let data = staging.join(DATA_DIRECTORY);
    let mut files: Vec<FileEntry> = Vec::new();
    let mut skipped: Vec<String> = Vec::new();
    for part in parts {
        for unit in unit_names(profile, *part)? {
            let unit_root = if *part == Part::Credentials {
                profile.credentials_file().to_path_buf()
            } else {
                home.join(&unit)
            };
            let Ok(metadata) = fs::symlink_metadata(&unit_root) else {
                continue;
            };
            let mut found: Vec<String> = Vec::new();
            if is_link(&metadata) {
                skipped.push(unit.clone());
                continue;
            }
            if metadata.is_file() {
                found.push(unit.clone());
            } else if metadata.is_dir() {
                collect(&unit_root, &unit, &mut skipped, &mut found)?;
            } else {
                return Err("export-invalid-path".to_owned());
            }
            let conversations = profile.conversations_root();
            let databases = [
                conversations.join(CHAT_DATABASE_FILE),
                conversations.join(super::chat_turns::DATABASE_FILE),
            ];
            for found_path in found {
                let credentials = *part == Part::Credentials;
                // 凭据文件可能被 ZPET_CREDENTIALS_FILE 放在 profile 之外，按解析结果读取。
                let source = if credentials {
                    profile.credentials_file().to_path_buf()
                } else {
                    home.join(&found_path)
                };
                // 在线的 WAL / journal 不复制：主库已经取了一致快照。
                if *part == Part::Conversations && online_sqlite_sidecar(&found_path) {
                    continue;
                }
                let (entry_path, destination, sqlite) = if credentials {
                    (
                        CREDENTIALS_ENTRY.to_owned(),
                        data.join(CREDENTIALS_ENTRY),
                        false,
                    )
                } else {
                    (
                        found_path.clone(),
                        data.join(&found_path),
                        databases.contains(&source),
                    )
                };
                let (bytes, sha256) = if sqlite {
                    if let Some(parent) = destination.parent() {
                        fs::create_dir_all(parent).map_err(|_| "backup-unavailable".to_owned())?;
                    }
                    sqlite_snapshot(&source, &destination)?;
                    hash_file(&destination).map_err(|_| "sqlite-snapshot-failed".to_owned())?
                } else {
                    copy_hashed(&source, &destination)?
                };
                if *part == Part::Credentials {
                    private_file(&destination)?;
                }
                files.push(FileEntry {
                    path: entry_path,
                    part: *part,
                    bytes,
                    sha256,
                    sqlite,
                });
                if files.len() > MAX_FILES {
                    return Err("export-too-large".to_owned());
                }
            }
        }
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    if files.windows(2).any(|pair| pair[0].path == pair[1].path) {
        return Err("export-invalid-path".to_owned());
    }
    let total_bytes = files.iter().map(|file| file.bytes).sum();
    let manifest = Manifest {
        format: EXPORT_FORMAT.to_owned(),
        version: EXPORT_VERSION,
        created_at: iso_now(),
        app_version: env!("CARGO_PKG_VERSION").to_owned(),
        parts: parts.to_vec(),
        includes_credentials: parts.contains(&Part::Credentials),
        files,
        total_bytes,
        skipped: skipped.clone(),
    };
    let manifest_bytes =
        serde_json::to_vec_pretty(&manifest).map_err(|_| "backup-unavailable".to_owned())?;
    let manifest_sha256 = format!("{:x}", Sha256::digest(&manifest_bytes));
    write_sync(&staging.join(MANIFEST_FILE), &manifest_bytes)?;
    let receipt = Receipt {
        format: RECEIPT_FORMAT.to_owned(),
        version: EXPORT_VERSION,
        exported_at: iso_now(),
        directory: display(final_directory),
        parts: parts.iter().map(|part| part.as_str().to_owned()).collect(),
        file_count: manifest.files.len(),
        total_bytes,
        manifest_sha256: manifest_sha256.clone(),
        skipped,
    };
    // 回执最后写入：目录里出现回执即表示这份导出完整；随后整体原子落位。
    write_sync(
        &staging.join(RECEIPT_FILE),
        &serde_json::to_vec_pretty(&receipt).map_err(|_| "backup-unavailable".to_owned())?,
    )?;
    fs::rename(staging, final_directory).map_err(|_| "backup-unavailable".to_owned())?;
    Ok(receipt)
}

fn write_sync(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut file = fs::File::create(path).map_err(|_| "backup-unavailable".to_owned())?;
    file.write_all(bytes)
        .map_err(|_| "backup-unavailable".to_owned())?;
    file.sync_all()
        .map_err(|_| "backup-unavailable".to_owned())?;
    Ok(())
}

/// 校验一份导出：格式与版本、回执里的清单哈希、每个文件的大小与哈希、没有清单外的
/// 文件或链接，以及 SQLite 快照可用。
fn verify(directory: &Path) -> Result<Verified, String> {
    let manifest_path = directory.join(MANIFEST_FILE);
    let metadata =
        fs::symlink_metadata(&manifest_path).map_err(|_| "export-not-found".to_owned())?;
    if is_link(&metadata) || !metadata.is_file() || metadata.len() > MAX_MANIFEST_BYTES {
        return Err("export-invalid".to_owned());
    }
    let manifest_bytes = fs::read(&manifest_path).map_err(|_| "export-invalid".to_owned())?;
    let manifest: Manifest =
        serde_json::from_slice(&manifest_bytes).map_err(|_| "export-invalid".to_owned())?;
    if manifest.format != EXPORT_FORMAT
        || manifest.version != EXPORT_VERSION
        || manifest.files.len() > MAX_FILES
        || manifest.parts.contains(&Part::Credentials) != manifest.includes_credentials
    {
        return Err("export-invalid".to_owned());
    }
    let mut seen = BTreeSet::new();
    for entry in &manifest.files {
        if !valid_relative(&entry.path)
            || !manifest.parts.contains(&entry.part)
            || !seen.insert(entry.path.clone())
        {
            return Err("export-invalid".to_owned());
        }
    }
    let manifest_sha256 = format!("{:x}", Sha256::digest(&manifest_bytes));
    let receipt: Receipt = serde_json::from_slice(
        &fs::read(directory.join(RECEIPT_FILE)).map_err(|_| "export-incomplete".to_owned())?,
    )
    .map_err(|_| "export-invalid".to_owned())?;
    if receipt.format != RECEIPT_FORMAT
        || receipt.version != EXPORT_VERSION
        || receipt.manifest_sha256 != manifest_sha256
        || receipt.file_count != manifest.files.len()
        || receipt.total_bytes != manifest.total_bytes
        || receipt.parts
            != manifest
                .parts
                .iter()
                .map(|part| part.as_str())
                .collect::<Vec<_>>()
    {
        return Err("integrity-mismatch".to_owned());
    }
    let data = directory.join(DATA_DIRECTORY);
    // 清单里的路径已按字典序排列；导出里的普通文件必须恰好是这些，链接一律不接受。
    let mut present: Vec<String> = Vec::new();
    let mut links: Vec<String> = Vec::new();
    collect(&data, "", &mut links, &mut present).map_err(|_| "integrity-mismatch".to_owned())?;
    present.sort();
    if !links.is_empty()
        || present
            != manifest
                .files
                .iter()
                .map(|file| file.path.clone())
                .collect::<Vec<_>>()
    {
        return Err("integrity-mismatch".to_owned());
    }
    let mut total = 0u64;
    for entry in &manifest.files {
        let path = data.join(&entry.path);
        let (bytes, sha256) = hash_file(&path)?;
        if bytes != entry.bytes || sha256 != entry.sha256 {
            return Err("integrity-mismatch".to_owned());
        }
        if entry.sqlite && !sqlite_ok(&path) {
            return Err("integrity-mismatch".to_owned());
        }
        total += bytes;
    }
    if total != manifest.total_bytes {
        return Err("integrity-mismatch".to_owned());
    }
    Ok(Verified {
        manifest,
        manifest_sha256,
    })
}

/// A partial restore can precede the first creation of the suite library.
/// Use only the presence of a receipt, leaving the verified files intact.
pub(crate) fn no_prior_restore(profile: &Profile) -> bool {
    match fs::read_dir(profile.data_root().join(BACKUPS_DIRECTORY)) {
        Ok(mut entries) => entries.all(|entry| {
            entry.is_ok_and(|entry| {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                !(name.starts_with("restore-receipt-") && name.ends_with(".json"))
            })
        }),
        Err(error) => error.kind() == io::ErrorKind::NotFound,
    }
}

/// 恢复过程中每个单元的状态，用于回滚。
#[derive(Clone, Copy)]
struct Swapped {
    had_current: bool,
    moved_in: bool,
}

/// 恢复导出里的分区。只替换导出里有的单元；当前 profile 里导出中没有的目录保持不动。
/// 被替换下来的原件移到 `pre-restore-<时间>/`，替换后逐文件复核，失败则回滚。
pub(crate) fn restore(
    directory: &Path,
    profile: &Profile,
    options: &RestoreOptions,
) -> Result<RestoreReceipt, String> {
    let Verified {
        manifest,
        manifest_sha256,
    } = verify(directory)?;
    let parts: Vec<Part> = options.parts.clone().unwrap_or_else(|| {
        manifest
            .parts
            .iter()
            .copied()
            .filter(|part| *part != Part::Credentials)
            .collect()
    });
    for part in &parts {
        if !manifest.parts.contains(part) {
            return Err("part-not-in-export".to_owned());
        }
    }
    if parts.contains(&Part::Credentials) && !options.include_credentials {
        return Err("credentials-opt-in-required".to_owned());
    }
    let entries: Vec<&FileEntry> = manifest
        .files
        .iter()
        .filter(|entry| parts.contains(&entry.part))
        .collect();
    let mut units: Vec<String> = Vec::new();
    for entry in &entries {
        let unit = unit_of(&entry.path).ok_or_else(|| "export-invalid".to_owned())?;
        if !unit_matches_part(profile, &unit, entry.part) {
            return Err("export-invalid".to_owned());
        }
        if !units.contains(&unit) {
            units.push(unit);
        }
    }
    let home = profile.home();
    let backups = profile.data_root().join(BACKUPS_DIRECTORY);
    fs::create_dir_all(&backups).map_err(|_| "backup-unavailable".to_owned())?;
    private_directory(&backups)?;
    let stamp = format!("{}-{}", utc_stamp(), nonce()?);
    let staging = backups.join(format!(".restoring-{stamp}"));
    let pre_restore = backups.join(format!("pre-restore-{stamp}"));
    let result = restore_entries(
        profile,
        home,
        &entries,
        &units,
        &directory.join(DATA_DIRECTORY),
        &staging,
        &pre_restore,
    );
    let _ = fs::remove_dir_all(&staging);
    let (file_count, total_bytes) = result?;
    if pre_restore.exists() {
        private_directory(&pre_restore)?;
    }
    let receipt = RestoreReceipt {
        format: RESTORE_RECEIPT_FORMAT.to_owned(),
        version: EXPORT_VERSION,
        restored_at: iso_now(),
        source: display(directory),
        parts: parts.iter().map(|part| part.as_str().to_owned()).collect(),
        units: units.clone(),
        file_count,
        total_bytes,
        manifest_sha256,
        pre_restore: pre_restore.exists().then(|| display(&pre_restore)),
        verified: true,
    };
    write_sync(
        &backups.join(format!("restore-receipt-{stamp}.json")),
        &serde_json::to_vec_pretty(&receipt).map_err(|_| "backup-unavailable".to_owned())?,
    )?;
    Ok(receipt)
}

fn target_of(profile: &Profile, home: &Path, unit: &str) -> PathBuf {
    if unit == CREDENTIALS_ENTRY {
        profile.credentials_file().to_path_buf()
    } else {
        home.join(unit)
    }
}

/// 1. 把要恢复的文件复制到暂存目录（镜像 profile 布局）并逐个核对，此阶段不改动 profile。
/// 2. 逐个单元替换：当前原件改名进入 pre-restore，暂存件改名进入原位。改名都是同一
///    文件系统内的原子操作；中途失败按相反顺序回滚。
/// 3. 替换后复核：落位的每个文件都要与清单一致，失败同样回滚。
#[allow(clippy::too_many_arguments)]
fn restore_entries(
    profile: &Profile,
    home: &Path,
    entries: &[&FileEntry],
    units: &[String],
    source_data: &Path,
    staging: &Path,
    pre_restore: &Path,
) -> Result<(usize, u64), String> {
    fs::create_dir(staging).map_err(|_| "backup-unavailable".to_owned())?;
    private_directory(staging)?;
    for entry in entries {
        let staged = if entry.part == Part::Credentials {
            staging.join(CREDENTIALS_ENTRY)
        } else {
            staging.join(&entry.path)
        };
        let (bytes, sha256) = copy_hashed(&source_data.join(&entry.path), &staged)?;
        if bytes != entry.bytes || sha256 != entry.sha256 {
            return Err("integrity-mismatch".to_owned());
        }
    }
    let mut swapped: Vec<(String, Swapped)> = Vec::new();
    for unit in units {
        let target = target_of(profile, home, unit);
        let had_current = fs::symlink_metadata(&target).is_ok();
        if had_current {
            let kept = pre_restore.join(unit);
            if let Some(parent) = kept.parent() {
                fs::create_dir_all(parent).map_err(|_| "backup-unavailable".to_owned())?;
            }
            fs::rename(&target, &kept).map_err(|_| "restore-failed".to_owned())?;
        }
        // 先登记再放新件：放不进去时回滚也要把这个单元的原件放回去。
        swapped.push((
            unit.clone(),
            Swapped {
                had_current,
                moved_in: false,
            },
        ));
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|_| "backup-unavailable".to_owned())?;
        }
        if fs::rename(staging.join(unit), &target).is_err() {
            rollback(profile, home, pre_restore, &swapped);
            return Err("restore-failed".to_owned());
        }
        swapped.last_mut().expect("just pushed").1.moved_in = true;
        if unit == CREDENTIALS_ENTRY {
            private_file(&target)?;
        }
    }
    for entry in entries {
        let path = if entry.part == Part::Credentials {
            profile.credentials_file().to_path_buf()
        } else {
            home.join(&entry.path)
        };
        let (bytes, sha256) = hash_file(&path)?;
        if bytes != entry.bytes || sha256 != entry.sha256 || (entry.sqlite && !sqlite_ok(&path)) {
            rollback(profile, home, pre_restore, &swapped);
            return Err("integrity-mismatch".to_owned());
        }
    }
    Ok((entries.len(), entries.iter().map(|entry| entry.bytes).sum()))
}

/// 按相反顺序撤销已做的替换：移走刚放进去的单元，把 pre-restore 里的原件改回去。
fn rollback(profile: &Profile, home: &Path, pre_restore: &Path, swapped: &[(String, Swapped)]) {
    for (unit, state) in swapped.iter().rev() {
        let target = target_of(profile, home, unit);
        if state.moved_in {
            let _ = fs::remove_dir_all(&target);
            let _ = fs::remove_file(&target);
        }
        if state.had_current {
            let _ = fs::rename(pre_restore.join(unit), &target);
        }
    }
    // 原件都已放回原位，这个目录只剩空壳。
    let _ = fs::remove_dir_all(pre_restore);
}

fn fail_json(code: &str) -> String {
    json!({"ok": false, "code": code}).to_string()
}

/// 命令行入口：`--export-profile [--with-credentials] [--to <父目录>]` 与
/// `--restore-profile <导出目录> [--with-credentials] [--parts a,b]`。成功时把回执（附
/// `ok` / `code`）以 JSON 打印到标准输出并返回 0；失败时把错误码打印到标准错误并返回
/// 1（参数错误为 2）。两个命令都在 Tauri 启动之前处理，不走单实例握手，因此恢复前必须
/// 先退出正在运行的应用。
pub fn run_cli(args: &[String]) -> i32 {
    let Some(command) = args.first().map(String::as_str) else {
        eprintln!("{}", fail_json("invalid-arguments"));
        return 2;
    };
    let mut include_credentials = false;
    let mut destination: Option<PathBuf> = None;
    let mut parts: Option<Vec<Part>> = None;
    let mut source: Option<PathBuf> = None;
    let mut index = 1;
    let parsed = (|| -> Result<(), ()> {
        while index < args.len() {
            match args[index].as_str() {
                "--with-credentials" => include_credentials = true,
                "--to" => {
                    destination = Some(PathBuf::from(args.get(index + 1).ok_or(())?));
                    index += 1;
                }
                "--parts" => {
                    parts = Some(
                        args.get(index + 1)
                            .ok_or(())?
                            .split(',')
                            .map(Part::parse)
                            .collect::<Option<Vec<_>>>()
                            .ok_or(())?,
                    );
                    index += 1;
                }
                value if source.is_none() && command == "--restore-profile" => {
                    source = Some(PathBuf::from(value));
                }
                _ => return Err(()),
            }
            index += 1;
        }
        if command == "--export-profile" {
            if source.is_some() || parts.is_some() {
                return Err(());
            }
        } else if command == "--restore-profile" {
            if source.is_none() || destination.is_some() {
                return Err(());
            }
        } else {
            return Err(());
        }
        Ok(())
    })();
    if parsed.is_err() {
        eprintln!("{}", fail_json("invalid-arguments"));
        return 2;
    }
    let Ok(profile) = Profile::detect() else {
        eprintln!("{}", fail_json("profile-unavailable"));
        return 1;
    };
    let receipt: Result<Value, String> = match command {
        "--export-profile" => export(
            &profile,
            &ExportOptions {
                destination,
                include_credentials,
            },
        )
        .and_then(|receipt| {
            serde_json::to_value(receipt).map_err(|_| "backup-unavailable".to_owned())
        }),
        _ => restore(
            source.as_deref().expect("checked above"),
            &profile,
            &RestoreOptions {
                parts,
                include_credentials,
            },
        )
        .and_then(|receipt| {
            serde_json::to_value(receipt).map_err(|_| "backup-unavailable".to_owned())
        }),
    };
    match receipt {
        Ok(mut value) => {
            // 与失败输出（`{"ok":false,"code":…}`）对齐：成功时同样带上 ok / code。
            value["ok"] = json!(true);
            value["code"] = json!("ok");
            println!("{value}");
            0
        }
        Err(code) => {
            eprintln!("{}", fail_json(&code));
            1
        }
    }
}

#[cfg(test)]
mod tests;
