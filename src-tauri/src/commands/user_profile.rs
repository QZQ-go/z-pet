//! ZP-2026-0181：读取和原子更新当前用户 profile 的 AI 设置文件。
use serde_json::Value;
use std::fs;
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Emitter, EventTarget, Manager, WebviewWindow};

use super::policy;

const MAX_SETTINGS_BYTES: usize = 4 * 1024 * 1024;
static SETTINGS_WRITE_LOCK: Mutex<()> = Mutex::new(());
const AI_SETTINGS_FILE_CHANGED_EVENT: &str = "ai-settings-file-changed";

#[tauri::command]
pub(crate) fn user_profile_read_settings(window: WebviewWindow) -> Result<Value, String> {
    policy::require_command_window(&window, "user_profile_read_settings")?;
    let profile = crate::profile::Profile::detect().map_err(str::to_owned)?;
    read_settings_snapshot(&profile.settings_store_file()).map_err(str::to_owned)
}

fn read_settings_snapshot(path: &Path) -> Result<Value, &'static str> {
    match path.symlink_metadata() {
        Ok(metadata) if !metadata.is_file() => return Err("settings-read-not-file"),
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Value::Null),
        Err(error) => return Err(settings_read_io_error(&error)),
    }
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
        options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = match options.open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Value::Null),
        Err(error) => return Err(settings_read_io_error(&error)),
    };
    let metadata = file
        .metadata()
        .map_err(|error| settings_read_io_error(&error))?;
    if !metadata.is_file() {
        return Err("settings-read-not-file");
    }
    if metadata.len() > MAX_SETTINGS_BYTES as u64 {
        return Err("settings-too-large");
    }

    let mut bytes = Vec::new();
    file.take(MAX_SETTINGS_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| settings_read_io_error(&error))?;
    if bytes.len() > MAX_SETTINGS_BYTES {
        return Err("settings-too-large");
    }
    let content: Value =
        serde_json::from_slice(&bytes).map_err(|_| "settings-read-invalid-format")?;
    if !content.is_object() {
        return Err("settings-read-invalid-format");
    }
    Ok(content)
}

fn settings_read_io_error(error: &io::Error) -> &'static str {
    match error.kind() {
        io::ErrorKind::PermissionDenied => "settings-read-permission-denied",
        _ => "settings-read-io-error",
    }
}

/// Host-only read of the AI settings snapshot. IPC callers continue to use
/// user_profile_read_settings, while host-owned features resolve the same
/// file without widening a WebView capability.
pub(crate) fn read_settings_for_host() -> Result<Value, String> {
    let profile = crate::profile::Profile::detect().map_err(str::to_owned)?;
    read_settings_snapshot(&profile.settings_store_file()).map_err(str::to_owned)
}

fn settings_values_equal(left: &Value, right: &Value) -> bool {
    if left == right {
        return true;
    }
    match (left, right) {
        (Value::Number(left), Value::Number(right)) if left.is_f64() != right.is_f64() => {
            let (float, integer) = if left.is_f64() {
                (left, right)
            } else {
                (right, left)
            };
            let Some(float) = float.as_f64() else {
                return false;
            };
            float.abs() <= 9_007_199_254_740_991.0 && integer.as_f64() == Some(float)
        }
        (Value::Array(left), Value::Array(right)) => {
            left.len() == right.len()
                && left
                    .iter()
                    .zip(right)
                    .all(|(left, right)| settings_values_equal(left, right))
        }
        (Value::Object(left), Value::Object(right)) => {
            left.len() == right.len()
                && left.iter().all(|(key, value)| {
                    right
                        .get(key)
                        .is_some_and(|expected| settings_values_equal(value, expected))
                })
        }
        _ => false,
    }
}

/// 按已读取的磁盘快照比较后提交 AI 设置。
///
/// 在同目录独占创建临时文件，写入并 fsync 后改名。落盘后通知设置窗口重读。
#[tauri::command]
pub(crate) fn user_profile_write_settings(
    window: WebviewWindow,
    expected_content: Value,
    content: Value,
) -> Result<(), String> {
    policy::require_command_window(&window, "user_profile_write_settings")?;

    let profile = crate::profile::Profile::detect().map_err(str::to_owned)?;
    {
        let _guard = super::suite_lifecycle::write_guard();
        write_settings_file(&profile.settings_store_file(), &expected_content, &content)?;
        super::pet_interaction::settings_committed(
            window.app_handle(),
            &expected_content,
            &content,
        );
    }
    let _ = window.emit_filter(AI_SETTINGS_FILE_CHANGED_EVENT, (), |target| match target {
        EventTarget::AnyLabel { label }
        | EventTarget::Window { label }
        | EventTarget::Webview { label }
        | EventTarget::WebviewWindow { label } => {
            policy::authorize_command("user_profile_read_settings", label).is_ok()
        }
        _ => false,
    });
    Ok(())
}

fn write_settings_file(
    path: &Path,
    expected_content: &Value,
    content: &Value,
) -> Result<(), String> {
    if !content.is_object() || !(expected_content.is_null() || expected_content.is_object()) {
        return Err("invalid-arguments".into());
    }
    let bytes = serde_json::to_vec_pretty(content).map_err(|_| "invalid-arguments".to_owned())?;
    if bytes.is_empty() || bytes.len() > MAX_SETTINGS_BYTES {
        return Err("settings-too-large".into());
    }
    let _write_guard = SETTINGS_WRITE_LOCK
        .lock()
        .map_err(|_| "settings-write-lock-failed".to_owned())?;
    let current_content = read_settings_snapshot(path)?;
    if !settings_values_equal(&current_content, expected_content) {
        return Err("settings-write-conflict".into());
    }
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "settings-write-failed".to_owned())?;
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .ok_or_else(|| "settings-write-failed".to_owned())?;
    fs::create_dir_all(parent).map_err(|error| settings_write_error("directory", &error))?;
    let temporary = parent.join(format!(
        ".{name}.tmp-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or_default()
    ));
    let commit = || -> Result<(), String> {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)
            .map_err(|error| settings_write_error("temporary-create", &error))?;
        file.write_all(&bytes)
            .map_err(|error| settings_write_error("temporary-write", &error))?;
        file.sync_all()
            .map_err(|error| settings_write_error("file-sync", &error))?;
        fs::rename(&temporary, path).map_err(|error| settings_write_error("commit", &error))
    };
    if let Err(error) = commit() {
        // 目标文件保持提交前的内容；临时文件不留在设置目录里。
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }
    // 目录项也落盘，重启后改名仍然有效；失败不影响这次提交本身。
    #[cfg(unix)]
    if let Ok(directory) = fs::File::open(parent) {
        let _ = directory.sync_all();
    }
    Ok(())
}

fn settings_write_error(stage: &str, error: &std::io::Error) -> String {
    let reason = match error.kind() {
        std::io::ErrorKind::PermissionDenied => "permission-denied",
        std::io::ErrorKind::StorageFull => "storage-full",
        std::io::ErrorKind::ReadOnlyFilesystem => "read-only",
        std::io::ErrorKind::NotFound => "not-found",
        std::io::ErrorKind::AlreadyExists => "already-exists",
        _ => "io-error",
    };
    format!("settings-write-{stage}-{reason}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn settings_path() -> (tempfile::TempDir, PathBuf) {
        // macOS 的 temp_dir 位于 /var：用真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let root = temporary.path().canonicalize().unwrap();
        (temporary, root.join("data/settings/ai-settings.json"))
    }

    fn directory_entries(path: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(path.parent().unwrap())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn only_an_absent_settings_file_returns_null() {
        let (_temporary, path) = settings_path();
        assert_eq!(read_settings_snapshot(&path), Ok(Value::Null));
        assert!(!path.parent().unwrap().exists());
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let content = b"{\"state\":{},\"firstRunSetup\":{},\"futureField\":true}";
        fs::write(&path, content).unwrap();
        assert_eq!(
            read_settings_snapshot(&path).unwrap(),
            serde_json::from_slice::<Value>(content).unwrap()
        );
    }

    #[test]
    fn malformed_or_non_object_settings_are_never_replaced_as_missing() {
        let (_temporary, path) = settings_path();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        for invalid in [b"{\"private-setting\"".as_slice(), b"null", b"[]", b""] {
            fs::write(&path, invalid).unwrap();
            assert_eq!(
                read_settings_snapshot(&path),
                Err("settings-read-invalid-format")
            );
            assert_eq!(
                write_settings_file(&path, &Value::Null, &serde_json::json!({})).unwrap_err(),
                "settings-read-invalid-format"
            );
            assert_eq!(fs::read(&path).unwrap(), invalid);
            assert_eq!(directory_entries(&path), ["ai-settings.json"]);
        }
    }

    #[test]
    fn read_rejects_settings_that_are_oversized_or_not_a_regular_file() {
        let (_temporary, path) = settings_path();
        fs::create_dir_all(&path).unwrap();
        assert_eq!(read_settings_snapshot(&path), Err("settings-read-not-file"));

        fs::remove_dir(&path).unwrap();
        fs::File::create(&path)
            .unwrap()
            .set_len(MAX_SETTINGS_BYTES as u64 + 1)
            .unwrap();
        assert_eq!(read_settings_snapshot(&path), Err("settings-too-large"));
    }

    #[cfg(unix)]
    #[test]
    fn read_refuses_to_follow_a_settings_symlink() {
        let (_temporary, path) = settings_path();
        let parent = path.parent().unwrap();
        fs::create_dir_all(parent).unwrap();
        let other_file = parent.join("other.json");
        fs::write(&other_file, b"{}").unwrap();
        std::os::unix::fs::symlink(&other_file, &path).unwrap();
        assert_eq!(read_settings_snapshot(&path), Err("settings-read-not-file"));
    }

    #[test]
    fn settings_are_committed_as_one_complete_file_without_leaving_a_temporary() {
        let (_temporary, path) = settings_path();
        assert!(!path.parent().unwrap().exists());
        let first =
            serde_json::json!({"state": {"configurations": []}, "firstRunSetup": {"done": true}});
        write_settings_file(&path, &Value::Null, &first).unwrap();
        assert_eq!(
            fs::read(&path).unwrap(),
            serde_json::to_vec_pretty(&first).unwrap()
        );
        assert_eq!(directory_entries(&path), ["ai-settings.json"]);
        // 下一次提交整体替换上一次；目录里始终只有目标文件。
        let second = serde_json::json!({"state": {"configurations": [{"id": "a"}]}, "firstRunSetup": {"done": true}});
        write_settings_file(&path, &first, &second).unwrap();
        assert_eq!(
            fs::read(&path).unwrap(),
            serde_json::to_vec_pretty(&second).unwrap()
        );
        assert_eq!(directory_entries(&path), ["ai-settings.json"]);
        // 原生读取方按普通 JSON 解析，两个存储的键都在。
        let parsed: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(parsed["state"]["configurations"][0]["id"], "a");
        assert_eq!(parsed["firstRunSetup"]["done"], true);
    }

    #[test]
    fn content_that_is_not_one_json_object_is_refused_before_touching_the_file() {
        let (temporary, path) = settings_path();
        let existing = serde_json::json!({"state": {"configurations": []}});
        write_settings_file(&path, &Value::Null, &existing).unwrap();
        for rejected in [
            serde_json::json!([]),
            serde_json::json!("state"),
            serde_json::json!(null),
            serde_json::json!({"state": "x".repeat(MAX_SETTINGS_BYTES)}),
        ] {
            let error = write_settings_file(&path, &existing, &rejected).unwrap_err();
            assert!(
                error == "invalid-arguments" || error == "settings-too-large",
                "{error}"
            );
            assert_eq!(
                fs::read(&path).unwrap(),
                serde_json::to_vec_pretty(&existing).unwrap()
            );
            assert_eq!(directory_entries(&path), ["ai-settings.json"]);
        }
        drop(temporary);
    }

    #[test]
    fn stale_settings_snapshot_cannot_replace_a_newer_commit() {
        let (_temporary, path) = settings_path();
        let initial = serde_json::json!({"state": {"connections": ["deepseek-off"]}});
        write_settings_file(&path, &Value::Null, &initial).unwrap();
        let newer = serde_json::json!({"state": {"connections": ["deepseek-max"]}});
        write_settings_file(&path, &initial, &newer).unwrap();

        let stale = serde_json::json!({"state": {"connections": ["glm-edited", "deepseek-off"]}});
        assert_eq!(
            write_settings_file(&path, &initial, &stale).unwrap_err(),
            "settings-write-conflict"
        );
        assert_eq!(
            serde_json::from_slice::<Value>(&fs::read(&path).unwrap()).unwrap(),
            newer
        );
    }

    #[test]
    fn settings_snapshot_comparison_accepts_json_wire_equivalent_safe_numbers() {
        let disk: Value =
            serde_json::from_str(r#"{"state":{"zoom":1.0,"count":9007199254740991}}"#).unwrap();
        let snapshot: Value =
            serde_json::from_str(r#"{"state":{"zoom":1,"count":9007199254740991}}"#).unwrap();
        assert!(settings_values_equal(&disk, &snapshot));

        let imprecise: Value =
            serde_json::from_str(r#"{"state":{"count":9007199254740993}}"#).unwrap();
        let rounded: Value =
            serde_json::from_str(r#"{"state":{"count":9007199254740992.0}}"#).unwrap();
        assert!(!settings_values_equal(&imprecise, &rounded));
    }

    #[test]
    fn settings_write_errors_expose_only_a_bounded_stage_and_reason() {
        let error = std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "/private/profile/settings",
        );
        assert_eq!(
            settings_write_error("commit", &error),
            "settings-write-commit-permission-denied"
        );
        assert!(!settings_write_error("commit", &error).contains("/private"));
        assert_eq!(
            settings_read_io_error(&error),
            "settings-read-permission-denied"
        );

        let full = std::io::Error::from(std::io::ErrorKind::StorageFull);
        assert_eq!(
            settings_write_error("file-sync", &full),
            "settings-write-file-sync-storage-full"
        );
    }

    #[test]
    fn only_ai_settings_consumers_can_read_and_write_settings() {
        for command in ["user_profile_read_settings", "user_profile_write_settings"] {
            for label in [
                "main",
                "pet-console",
                "pet-chat",
                "pet-quick-input",
                "pet-story",
            ] {
                policy::authorize_command(command, label).unwrap();
            }
            for label in [
                "pet-lab",
                "pet-gallery-preview",
                "pet-assistant-space",
                "tray",
            ] {
                assert!(policy::authorize_command(command, label).is_err());
            }
        }
    }
}
