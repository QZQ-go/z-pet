//! Versioned inbox protocol for agent-delivered pet packages.
//!
//! The inbox is an input queue under the pet's own assistant workspace, never a
//! second application state. Requests become ready only after `request.json`
//! exists; receipts are low-sensitive delivery/install outcomes owned by the app.
use super::files;
use crate::commands::suite_package::{MAX_DIRECTORY_FILES, MAX_SUITE_PACKAGE_FILE_BYTES};
mod package_input;
pub(super) use package_input::deliver_external;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

pub(crate) const REQUEST_SCHEMA_VERSION: u8 = 1;
const MAX_INBOX_REQUESTS: usize = 16;
const MAX_PAYLOAD_BYTES: u64 = MAX_SUITE_PACKAGE_FILE_BYTES as u64;
const MAX_DIRECTORY_DEPTH: usize = 8;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InboxRequest {
    pub schema_version: u8,
    pub request_id: String,
    pub operation_id: String,
    pub payload: String,
    pub source_kind: String,
    pub payload_sha256: String,
    pub payload_bytes: u64,
    pub created_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InboxReceipt {
    pub schema_version: u8,
    pub request_id: String,
    pub operation_id: String,
    pub status: String,
    pub summary: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preview_fingerprint: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery: Option<String>,
    pub updated_at: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InboxRequestSummary {
    pub request_id: String,
    pub source_kind: String,
    pub payload_bytes: u64,
    pub ready: bool,
    pub status: String,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn random_id(prefix: &str) -> String {
    let seed = format!(
        "{}-{}-{}-{}",
        std::process::id(),
        now_ms(),
        seed_counter(),
        std::hint::black_box(0x9e37_79b9_7f4a_7c15u64)
    );
    format!("{prefix}{}", &files::hash(seed.as_bytes())[..16])
}

fn seed_counter() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    COUNTER.fetch_add(1, Ordering::Relaxed) + now_ms()
}

pub(crate) fn inbox_root(workspace: &Path) -> PathBuf {
    workspace.join("inbox")
}

fn request_directory(workspace: &Path, request_id: &str) -> PathBuf {
    inbox_root(workspace).join(request_id)
}

pub(crate) fn is_symlink(path: &Path) -> bool {
    fs::symlink_metadata(path)
        .map(|meta| meta.file_type().is_symlink())
        .unwrap_or(false)
}

pub(crate) fn hash_file_bytes(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

pub(crate) fn hash_file(path: &Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut file = fs::File::open(path).map_err(|_| "io-error".to_owned())?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|_| "io-error".to_owned())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

pub(crate) fn hash_directory(path: &Path) -> Result<(String, u64), String> {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    let mut total: u64 = 0;
    let mut files_counted = 0usize;
    let mut stack = vec![(path.to_owned(), 0usize)];
    while let Some((directory, depth)) = stack.pop() {
        if depth > MAX_DIRECTORY_DEPTH {
            return Err("unsafe-path".to_owned());
        }
        let mut names = fs::read_dir(&directory)
            .map_err(|_| "io-error".to_owned())?
            .map(|entry| {
                entry
                    .map_err(|_| "io-error".to_owned())
                    .map(|e| e.file_name().to_string_lossy().into_owned())
            })
            .collect::<Result<Vec<_>, _>>()?;
        names.sort();
        for name in names {
            let child = directory.join(&name);
            if is_symlink(&child) {
                return Err("unsafe-path".to_owned());
            }
            let meta = fs::metadata(&child).map_err(|_| "io-error".to_owned())?;
            if meta.is_dir() {
                stack.push((child, depth + 1));
                hasher.update(format!("d:{name}\0").as_bytes());
            } else if meta.is_file() {
                files_counted += 1;
                if files_counted > MAX_DIRECTORY_FILES {
                    return Err("payload-too-large".to_owned());
                }
                total = total.saturating_add(meta.len());
                if total > MAX_PAYLOAD_BYTES {
                    return Err("payload-too-large".to_owned());
                }
                hasher.update(format!("f:{name}\0").as_bytes());
                hasher.update(hash_file(&child)?.as_bytes());
            } else {
                return Err("unsupported-file-type".to_owned());
            }
        }
    }
    Ok((format!("{:x}", hasher.finalize()), total))
}

pub(crate) fn copy_directory(source: &Path, target: &Path) -> Result<(), String> {
    fs::create_dir_all(target).map_err(|_| "io-error".to_owned())?;
    let mut stack = vec![(source.to_owned(), target.to_owned(), 0usize)];
    while let Some((from, to, depth)) = stack.pop() {
        if depth > MAX_DIRECTORY_DEPTH {
            return Err("unsafe-path".to_owned());
        }
        for entry in fs::read_dir(&from).map_err(|_| "io-error".to_owned())? {
            let entry = entry.map_err(|_| "io-error".to_owned())?;
            let name = entry.file_name();
            let child = from.join(&name);
            if is_symlink(&child) {
                return Err("unsafe-path".to_owned());
            }
            let meta = fs::metadata(&child).map_err(|_| "io-error".to_owned())?;
            if meta.is_dir() {
                let next = to.join(&name);
                fs::create_dir_all(&next).map_err(|_| "io-error".to_owned())?;
                stack.push((child, next, depth + 1));
            } else if meta.is_file() {
                fs::copy(&child, to.join(&name)).map_err(|_| "io-error".to_owned())?;
            } else {
                return Err("unsupported-file-type".to_owned());
            }
        }
    }
    Ok(())
}

fn write_json_atomic(path: &Path, value: &impl Serialize) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(value).map_err(|_| "io-error".to_owned())?;
    let temporary = path.with_extension(format!("tmp-{}", std::process::id()));
    fs::write(&temporary, &bytes).map_err(|_| "io-error".to_owned())?;
    fs::rename(&temporary, path).map_err(|_| {
        let _ = fs::remove_file(&temporary);
        "io-error".to_owned()
    })
}

/// Copies an external package file or directory into the pet inbox as one ready
/// request. The payload hash is computed after copying, so `request.json` can
/// only declare what actually landed on disk.
pub(crate) fn deliver(workspace: &Path, source: &Path) -> Result<InboxRequest, String> {
    if is_symlink(source) {
        return Err("unsafe-path".to_owned());
    }
    let meta = fs::metadata(source).map_err(|_| "not-found".to_owned())?;
    let root = inbox_root(workspace);
    files::private_directory(&root).map_err(str::to_owned)?;
    let inbox = files::Directory::open(&root).map_err(str::to_owned)?;
    if inbox.entries().map_err(str::to_owned)?.len() >= MAX_INBOX_REQUESTS {
        return Err("inbox-full".to_owned());
    }
    let request_id = random_id("req-");
    inbox.create_directory(&request_id).map_err(str::to_owned)?;
    let directory = request_directory(workspace, &request_id);
    let result = deliver_to_request(workspace, source, &meta, &directory, &request_id);
    if result.is_err() && inbox.validate().is_ok() {
        let _ = fs::remove_dir_all(&directory);
    }
    result
}

fn deliver_to_request(
    workspace: &Path,
    source: &Path,
    meta: &fs::Metadata,
    directory: &Path,
    request_id: &str,
) -> Result<InboxRequest, String> {
    let (payload_name, source_kind, payload_sha256, payload_bytes) = if meta.is_dir() {
        let payload = directory.join("package");
        copy_directory(source, &payload)?;
        let (hash, bytes) = hash_directory(&payload)?;
        ("package".to_owned(), "directory".to_owned(), hash, bytes)
    } else if meta.is_file() {
        if meta.len() > MAX_PAYLOAD_BYTES {
            return Err("payload-too-large".to_owned());
        }
        let extension = source
            .extension()
            .and_then(|v| v.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();
        if !matches!(extension.as_str(), "zpet" | "zip") {
            return Err("invalid-extension".to_owned());
        }
        let payload = directory.join(format!("payload.{extension}"));
        fs::copy(source, &payload).map_err(|_| "io-error".to_owned())?;
        let bytes = fs::metadata(&payload)
            .map_err(|_| "io-error".to_owned())?
            .len();
        let hash = hash_file(&payload)?;
        (format!("payload.{extension}"), extension, hash, bytes)
    } else {
        return Err("unsupported-file-type".to_owned());
    };
    let request = InboxRequest {
        schema_version: REQUEST_SCHEMA_VERSION,
        request_id: request_id.to_owned(),
        operation_id: random_id("op-"),
        payload: payload_name,
        source_kind,
        payload_sha256,
        payload_bytes,
        created_at: now_ms(),
    };
    write_json_atomic(&directory.join("request.json"), &request)?;
    write_receipt(
        workspace,
        request_id,
        "delivered",
        "Package delivered to inbox",
        None,
        None,
        None,
    )?;
    Ok(request)
}

pub(crate) fn read_request(workspace: &Path, request_id: &str) -> Result<InboxRequest, String> {
    if !super::valid_id(request_id) {
        return Err("invalid-request-id".to_owned());
    }
    let path = request_directory(workspace, request_id).join("request.json");
    let bytes = fs::read(&path).map_err(|_| "request-not-found".to_owned())?;
    let request: InboxRequest =
        serde_json::from_slice(&bytes).map_err(|_| "invalid-request".to_owned())?;
    if request.schema_version != REQUEST_SCHEMA_VERSION
        || request.request_id != request_id
        || request.request_id.is_empty()
        || request.operation_id.is_empty()
        || request.payload.is_empty()
        || !matches!(request.source_kind.as_str(), "zpet" | "zip" | "directory")
        || request.payload_sha256.len() != 64
        || !request
            .payload_sha256
            .chars()
            .all(|c| c.is_ascii_hexdigit())
        || request.payload.contains("..")
        || request.payload.contains('/')
        || request.payload.contains('\\')
    {
        return Err("invalid-request".to_owned());
    }
    Ok(request)
}

/// Re-verifies the delivered payload against the recorded hash. The workspace is
/// agent-writable, so every install must prove the bytes were not swapped.
pub(crate) fn verify_payload(workspace: &Path, request: &InboxRequest) -> Result<PathBuf, String> {
    let directory = request_directory(workspace, &request.request_id);
    let payload = directory.join(&request.payload);
    if is_symlink(&payload) {
        return Err("unsafe-path".to_owned());
    }
    let meta = fs::metadata(&payload).map_err(|_| "payload-missing".to_owned())?;
    if meta.is_dir() {
        let (hash, bytes) = hash_directory(&payload)?;
        if hash != request.payload_sha256 || bytes != request.payload_bytes {
            return Err("payload-hash-mismatch".to_owned());
        }
    } else if meta.is_file() {
        if meta.len() != request.payload_bytes || meta.len() > MAX_PAYLOAD_BYTES {
            return Err("payload-hash-mismatch".to_owned());
        }
        if hash_file(&payload)? != request.payload_sha256 {
            return Err("payload-hash-mismatch".to_owned());
        }
    } else {
        return Err("unsupported-file-type".to_owned());
    }
    Ok(payload)
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn write_receipt(
    workspace: &Path,
    request_id: &str,
    status: &str,
    summary: &str,
    error_code: Option<String>,
    preview_fingerprint: Option<String>,
    recovery: Option<String>,
) -> Result<InboxReceipt, String> {
    let request = read_request(workspace, request_id)?;
    let receipt = InboxReceipt {
        schema_version: REQUEST_SCHEMA_VERSION,
        request_id: request_id.to_owned(),
        operation_id: request.operation_id,
        status: status.to_owned(),
        summary: summary.chars().take(400).collect(),
        error_code,
        preview_fingerprint,
        recovery: recovery.map(|value| value.chars().take(400).collect()),
        updated_at: now_ms(),
    };
    write_json_atomic(
        &request_directory(workspace, request_id).join("receipt.json"),
        &receipt,
    )?;
    Ok(receipt)
}

pub(crate) fn read_receipt(workspace: &Path, request_id: &str) -> Option<InboxReceipt> {
    if !super::valid_id(request_id) {
        return None;
    }
    let bytes = fs::read(request_directory(workspace, request_id).join("receipt.json")).ok()?;
    serde_json::from_slice(&bytes).ok()
}

pub(crate) fn status(workspace: &Path) -> Vec<InboxRequestSummary> {
    let root = inbox_root(workspace);
    let Ok(entries) = fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut summaries: Vec<InboxRequestSummary> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !super::valid_id(&name) {
                return None;
            }
            let request = read_request(workspace, &name).ok()?;
            let receipt = read_receipt(workspace, &name);
            Some(InboxRequestSummary {
                request_id: name,
                source_kind: request.source_kind,
                payload_bytes: request.payload_bytes,
                ready: true,
                status: receipt
                    .map(|receipt| receipt.status)
                    .unwrap_or_else(|| "delivered".to_owned()),
            })
        })
        .collect();
    summaries.sort_by(|a, b| b.request_id.cmp(&a.request_id));
    summaries.truncate(MAX_INBOX_REQUESTS);
    summaries
}

/// Removes a finished inbox request directory. Only completed installs or
/// explicitly rejected requests may be cleaned up.
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn remove_request(workspace: &Path, request_id: &str) -> Result<(), String> {
    if !super::valid_id(request_id) {
        return Err("invalid-request-id".to_owned());
    }
    let receipt =
        read_receipt(workspace, request_id).ok_or_else(|| "request-not-found".to_owned())?;
    if !matches!(receipt.status.as_str(), "installed" | "rejected" | "failed") {
        return Err("request-not-finished".to_owned());
    }
    fs::remove_dir_all(request_directory(workspace, request_id)).map_err(|_| "io-error".to_owned())
}
