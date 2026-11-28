//! ZP-2026-0181：把用户 profile 中 renderer 需要的非敏感位置交给前端。
//!
//! 读取路径时只返回路径字符串；凭据、助理私有数据与工作区不在这里暴露。前端
//! plugin-store 以返回的绝对路径打开 AI 设置文件，与原生读取方共用同一路径。
//! 写入则交给 `user_profile_write_settings` 原子提交：plugin-store 自己的 `save()` 是
//! 整文件覆盖、不原子。
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::time::{SystemTime, UNIX_EPOCH};
use std::path::Path;
use tauri::WebviewWindow;

use super::policy;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UserProfilePaths {
    /// AI 设置 store 文件（`<profile>/data/settings/ai-settings.json`）。
    pub(crate) settings_store_path: String,
}

#[tauri::command]
pub(crate) fn user_profile_paths(window: WebviewWindow) -> Result<UserProfilePaths, String> {
    policy::require_command_window(&window, "user_profile_paths")?;
    Ok(user_profile_paths_for(
        &crate::profile::Profile::detect().map_err(str::to_owned)?,
    ))
}

/// AI 设置文件的大小上限；超过即整体拒绝，不写半份。
const MAX_SETTINGS_BYTES: usize = 4 * 1024 * 1024;

/// 把前端设置缓存的全部内容提交到 AI 设置文件（ZP-2026-0181）。
///
/// plugin-store 的 `save()` 直接整文件覆盖，写入中断会留下空文件或半份文件。这里以
/// “同目录独占创建临时文件 → 写入并 fsync → 改名”提交，任何时刻磁盘上都是一份完整的
/// 文件；内容必须是一个 JSON 对象，路径只由原生解析，调用方给不了路径。
#[tauri::command]
pub(crate) fn user_profile_write_settings(
    window: WebviewWindow,
    content: Value,
) -> Result<(), String> {
    policy::require_command_window(&window, "user_profile_write_settings")?;
    let profile = crate::profile::Profile::detect().map_err(str::to_owned)?;
    write_settings_file(&profile.settings_store_file(), &content)
}

pub(crate) fn write_settings_file(path: &Path, content: &Value) -> Result<(), String> {
    if !content.is_object() {
        return Err("invalid-arguments".into());
    }
    let bytes = serde_json::to_vec_pretty(content).map_err(|_| "invalid-arguments".to_owned())?;
    if bytes.is_empty() || bytes.len() > MAX_SETTINGS_BYTES {
        return Err("settings-too-large".into());
    }
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "settings-write-failed".to_owned())?;
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .ok_or_else(|| "settings-write-failed".to_owned())?;
    fs::create_dir_all(parent).map_err(|_| "settings-write-failed".to_owned())?;
    let temporary = parent.join(format!(
        ".{name}.tmp-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or_default()
    ));
    let commit = || -> std::io::Result<()> {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        fs::rename(&temporary, path)
    };
    if commit().is_err() {
        // 目标文件保持提交前的内容；临时文件不留在设置目录里。
        let _ = fs::remove_file(&temporary);
        return Err("settings-write-failed".into());
    }
    // 目录项也落盘，重启后改名仍然有效；失败不影响这次提交本身。
    #[cfg(unix)]
    if let Ok(directory) = fs::File::open(parent) {
        let _ = directory.sync_all();
    }
    Ok(())
}

fn user_profile_paths_for(profile: &crate::profile::Profile) -> UserProfilePaths {
    UserProfilePaths {
        settings_store_path: profile
            .settings_store_file()
            .to_string_lossy()
            .into_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn exposes_only_the_settings_file_under_the_profile_data_partition() {
        let profile = crate::profile::Profile::at("/users/example/.zpet");
        let paths = user_profile_paths_for(&profile);
        assert_eq!(
            paths.settings_store_path,
            "/users/example/.zpet/data/settings/ai-settings.json"
        );
        let serialized = serde_json::to_value(&paths).unwrap();
        assert_eq!(
            serialized.as_object().map(|map| map.keys().cloned().collect::<Vec<_>>()),
            Some(vec!["settingsStorePath".to_owned()])
        );
    }

    #[test]
    fn an_isolated_profile_never_reports_the_daily_settings_file() {
        let daily = user_profile_paths_for(&crate::profile::Profile::at("/users/example/.zpet"));
        let agent = user_profile_paths_for(&crate::profile::Profile::at("/tmp/agent/profile"));
        assert_ne!(daily, agent);
        assert!(agent.settings_store_path.starts_with("/tmp/agent/profile/data/"));
    }

    fn settings_path() -> (tempfile::TempDir, PathBuf) {
        // macOS 的 temp_dir 位于 /var：用真实路径。
        let temporary = tempfile::tempdir().unwrap();
        let root = temporary.path().canonicalize().unwrap();
        (
            temporary,
            root.join("data/settings/ai-settings.json"),
        )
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
    fn settings_are_committed_as_one_complete_file_without_leaving_a_temporary() {
        let (_temporary, path) = settings_path();
        assert!(!path.parent().unwrap().exists());
        let first = serde_json::json!({"state": {"configurations": []}, "firstRunSetup": {"done": true}});
        write_settings_file(&path, &first).unwrap();
        assert_eq!(fs::read(&path).unwrap(), serde_json::to_vec_pretty(&first).unwrap());
        assert_eq!(directory_entries(&path), ["ai-settings.json"]);
        // 下一次提交整体替换上一次；目录里始终只有目标文件。
        let second = serde_json::json!({"state": {"configurations": [{"id": "a"}]}, "firstRunSetup": {"done": true}});
        write_settings_file(&path, &second).unwrap();
        assert_eq!(fs::read(&path).unwrap(), serde_json::to_vec_pretty(&second).unwrap());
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
        write_settings_file(&path, &existing).unwrap();
        for rejected in [
            serde_json::json!([]),
            serde_json::json!("state"),
            serde_json::json!(null),
            serde_json::json!({"state": "x".repeat(MAX_SETTINGS_BYTES)}),
        ] {
            let error = write_settings_file(&path, &rejected).unwrap_err();
            assert!(
                error == "invalid-arguments" || error == "settings-too-large",
                "{error}"
            );
            assert_eq!(fs::read(&path).unwrap(), serde_json::to_vec_pretty(&existing).unwrap());
            assert_eq!(directory_entries(&path), ["ai-settings.json"]);
        }
        drop(temporary);
    }

    #[test]
    fn user_profile_write_settings_shares_the_settings_consumers_of_the_path_command() {
        for label in ["main", "pet-console", "pet-chat", "pet-quick-input", "pet-story"] {
            policy::authorize_command("user_profile_paths", label).unwrap();
            policy::authorize_command("user_profile_write_settings", label).unwrap();
        }
        for label in ["pet-lab", "pet-gallery-preview", "pet-assistant-space", "tray"] {
            assert!(policy::authorize_command("user_profile_write_settings", label).is_err());
        }
    }

    #[test]
    fn user_profile_paths_is_covered_by_the_ipc_policy_for_settings_consumers() {
        let allowed = ["main", "pet-console", "pet-chat", "pet-quick-input", "pet-story"];
        for label in allowed {
            policy::authorize_command("user_profile_paths", label).unwrap();
        }
        for label in ["pet-lab", "pet-gallery-preview", "pet-assistant-space"] {
            assert!(policy::authorize_command("user_profile_paths", label).is_err());
        }
    }
}
