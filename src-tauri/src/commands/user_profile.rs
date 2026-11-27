//! ZP-2026-0181：把用户 profile 中 renderer 需要的非敏感位置交给前端。
//!
//! 只返回路径字符串，不读取任何文件；凭据、助理私有数据与工作区不在这里暴露。
//! 前端 plugin-store 以返回的绝对路径打开 AI 设置文件，与原生读取方共用同一路径。
use serde::Serialize;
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
