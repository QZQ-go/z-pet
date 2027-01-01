//! Shared IPC caller and error policy (ZP-2026-0109.6).
//!
//! Commands which touch app data or the host shell must carry the invoking
//! webview.  The capability ACL is an outer boundary; this module keeps the
//! command boundary explicit when a command is called by a window that has a
//! broader capability set.

use serde::{Deserialize, Serialize};
use std::{path::Path, sync::OnceLock};
use tauri::{Manager, WebviewWindow};

#[derive(Deserialize)]
struct PolicyManifest {
    version: u8,
    groups: Vec<CommandGroup>,
}

#[derive(Deserialize)]
struct CommandGroup {
    windows: Vec<String>,
    commands: Vec<String>,
}

fn manifest() -> &'static PolicyManifest {
    static MANIFEST: OnceLock<PolicyManifest> = OnceLock::new();
    MANIFEST.get_or_init(|| {
        let manifest: PolicyManifest = serde_json::from_str(include_str!(
            "../../../contracts/tauri-command-policy.v1.json"
        ))
        .expect("valid frozen IPC policy");
        assert_eq!(manifest.version, 1);
        manifest
    })
}

/// This also guards legacy AppHandle-only implementations. No application
/// command reaches generate_handler without an explicit caller policy.
pub(crate) fn authorize_command(command: &str, label: &str) -> Result<(), CommandError> {
    let group = manifest()
        .groups
        .iter()
        .find(|group| group.commands.iter().any(|name| name == command));
    match group {
        Some(group) if group.windows.iter().any(|allowed| allowed == label) => Ok(()),
        Some(_) => Err(CommandError::new(
            "caller-window-not-allowed",
            "authorize",
            false,
            format!("{command} is not available to window {label}"),
        )),
        None => Err(CommandError::new(
            "command-not-allowed",
            "authorize",
            false,
            format!("No IPC policy exists for {command}"),
        )),
    }
}

pub(crate) fn authorize_invoke(
    invoke: &tauri::ipc::Invoke<tauri::Wry>,
) -> Result<(), CommandError> {
    let webview = invoke.message.webview_ref();
    let url = webview.url().map_err(|_| {
        CommandError::new(
            "caller-origin-not-allowed",
            "authorize",
            false,
            "Caller origin is unavailable",
        )
    })?;
    let dev_url = webview.app_handle().config().build.dev_url.as_ref();
    if !is_application_origin(&url, dev_url, cfg!(debug_assertions)) {
        return Err(CommandError::new(
            "caller-origin-not-allowed",
            "authorize",
            false,
            "IPC requires the bundled application origin",
        ));
    }
    authorize_command(invoke.message.command(), webview.label())
}

fn is_application_origin(url: &tauri::Url, dev_url: Option<&tauri::Url>, allow_dev: bool) -> bool {
    matches!(
        (url.scheme(), url.host_str()),
        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
    ) || (allow_dev && dev_url.is_some_and(|dev| dev.origin() == url.origin()))
}

pub(crate) fn require_selected_path(window: &WebviewWindow, path: &Path) -> Result<(), String> {
    if path.is_absolute() && window.asset_protocol_scope().is_allowed(path) {
        Ok(())
    } else {
        Err(CommandError::new(
            "path-not-authorized",
            "authorize-path",
            false,
            "Choose this path using the native file dialog before accessing it",
        )
        .as_json())
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CommandError {
    pub(crate) code: String,
    pub(crate) stage: String,
    pub(crate) retryable: bool,
    pub(crate) message: String,
}

impl CommandError {
    pub(crate) fn new(
        code: impl Into<String>,
        stage: impl Into<String>,
        retryable: bool,
        message: impl Into<String>,
    ) -> Self {
        Self {
            code: code.into(),
            stage: stage.into(),
            retryable,
            message: message.into(),
        }
    }

    pub(crate) fn as_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| {
            "{\"code\":\"ipc-policy-error\",\"stage\":\"policy\",\"retryable\":false,\"message\":\"IPC policy error\"}".to_string()
        })
    }
}

pub(crate) fn require_window_label(
    window: &WebviewWindow,
    allowed: &[&str],
    command: &str,
) -> Result<(), String> {
    if allowed.iter().any(|label| *label == window.label()) {
        return Ok(());
    }

    Err(CommandError::new(
        "caller-window-not-allowed",
        "authorize",
        false,
        format!("{command} is not available to window {}", window.label()),
    )
    .as_json())
}

pub(crate) fn require_main_or_tray(window: &WebviewWindow, command: &str) -> Result<(), String> {
    require_window_label(window, &["main", "tray"], command)
}

pub(crate) fn require_command_window(window: &WebviewWindow, command: &str) -> Result<(), String> {
    authorize_command(command, window.label()).map_err(|error| error.as_json())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_protocol_serializes_the_shared_fields() {
        let error = CommandError::new("x", "authorize", false, "denied");
        let value: serde_json::Value = serde_json::from_str(&error.as_json()).unwrap();
        assert_eq!(value["code"], "x");
        assert_eq!(value["stage"], "authorize");
        assert_eq!(value["retryable"], false);
        assert_eq!(value["message"], "denied");
        let contract: serde_json::Value = serde_json::from_str(include_str!(
            "../../../contracts/tauri-command-policy.v1.json"
        ))
        .unwrap();
        let fields: std::collections::BTreeSet<_> = value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        let expected: std::collections::BTreeSet<_> = contract["errorFields"]
            .as_array()
            .unwrap()
            .iter()
            .map(|field| field.as_str().unwrap())
            .collect();
        assert_eq!(fields, expected);
    }

    #[test]
    fn every_registered_application_command_has_one_policy() {
        let source = include_str!("../lib.rs");
        let handlers = source
            .split("tauri::generate_handler![")
            .nth(1)
            .unwrap()
            .split("];")
            .next()
            .unwrap();
        let registered: std::collections::BTreeSet<_> = handlers
            .lines()
            .filter_map(|line| {
                line.trim()
                    .rsplit_once("::")
                    .map(|(_, name)| name.trim_end_matches(','))
            })
            .collect();
        let commands: Vec<_> = manifest()
            .groups
            .iter()
            .flat_map(|group| group.commands.iter().map(String::as_str))
            .collect();
        let expected: std::collections::BTreeSet<_> = commands.iter().copied().collect();
        assert_eq!(commands.len(), expected.len(), "duplicate command policy");
        assert_eq!(registered, expected);
    }

    #[test]
    fn retired_plaintext_credential_resolve_stays_unregistered() {
        // ZP-2026-0165：renderer 不再有任何"从保存的凭据文件取回明文"的
        // 单项 IPC。命令与策略分组都已删除；把任一侧加回来都会让上面的
        // 一致性检查或本测试失败。
        let source = include_str!("../lib.rs");
        assert!(!source.contains("ai_resolve_local_credential"));
        assert!(manifest().groups.iter().all(|group| !group
            .commands
            .iter()
            .any(|name| name == "ai_resolve_local_credential")));

        // 原允许窗口与原拒绝窗口都必须落到默认拒绝，不能靠某一侧白名单兜底。
        for label in [
            "main",
            "pet-chat",
            "pet-quick-input",
            "pet-story",
            "pet-console",
            "pet-gallery-preview",
            "pet-lab",
            "pet-resize-editor",
            "pet-assistant-space",
            "remote",
            "untrusted",
        ] {
            assert_eq!(
                authorize_command("ai_resolve_local_credential", label)
                    .unwrap_err()
                    .code,
                "command-not-allowed",
                "{label}"
            );
        }
    }

    #[test]
    fn window_history_writes_stay_unregistered() {
        // ZP-2026-0195.7：WebView 写聊天历史的四条 IPC 已退役，宿主（turn
        // host）是聊天消息历史的唯一写者。命令、generate_handler 注册与策略
        // 分组都已删除；把任一侧加回来都会让一致性检查或本测试失败。
        let retired = [
            "chat_append_message",
            "chat_replace_tail",
            "chat_fork_session",
            "chat_update_message_content",
        ];
        let source = include_str!("../lib.rs");
        for command in retired {
            assert!(!source.contains(command));
            assert!(manifest()
                .groups
                .iter()
                .all(|group| !group.commands.iter().any(|name| name == command)));

            // 原允许窗口与原拒绝窗口都必须落到默认拒绝，不能靠某一侧白名单兜底。
            for label in [
                "main",
                "pet-chat",
                "pet-quick-input",
                "pet-story",
                "pet-console",
                "pet-gallery-preview",
                "pet-lab",
                "pet-resize-editor",
                "pet-assistant-space",
                "remote",
                "untrusted",
            ] {
                assert_eq!(
                    authorize_command(command, label).unwrap_err().code,
                    "command-not-allowed",
                    "{command} / {label}"
                );
            }
        }
    }

    #[test]
    fn host_commands_deny_tools_and_unknown_callers() {
        for command in [
            "exit_app",
            "write_pet_window_state",
            "sync_pet_window_frame",
            "open_native_pet_dcomp_surface_spike",
            "write_pet_visibility_reason",
        ] {
            assert!(authorize_command(command, "main").is_ok());
            assert!(authorize_command(command, "tray").is_ok());
            for label in [
                "pet-chat",
                "pet-console",
                "pet-assistant-space",
                "untrusted",
            ] {
                assert_eq!(
                    authorize_command(command, label).unwrap_err().code,
                    "caller-window-not-allowed"
                );
            }
        }
        assert!(authorize_command("unknown_command", "main").is_err());
        assert!(authorize_command("skills_import", "pet-chat").is_err());
        assert!(
            authorize_command("chat_resolve_attachment_file_path", "pet-assistant-space").is_ok()
        );
    }

    #[test]
    fn pet_overlay_commands_are_main_window_only() {
        for command in [
            "get_pet_overlay_work_area",
            "sync_pet_overlay_work_area",
            "renew_pet_overlay_input_lease",
            "read_pet_overlay_placement",
            "write_pet_overlay_placement",
        ] {
            assert!(authorize_command(command, "main").is_ok(), "{command}");
            for label in ["tray", "pet-chat", "pet-console", "untrusted"] {
                assert_eq!(
                    authorize_command(command, label).unwrap_err().code,
                    "caller-window-not-allowed",
                    "{command} / {label}"
                );
            }
        }
    }

    #[test]
    fn pet_quick_input_commands_are_caller_scoped() {
        for (command, caller) in [
            ("open_pet_quick_input_surface", "main"),
            ("cancel_first_meeting_input", "main"),
            ("read_quick_input_intent", "pet-quick-input"),
            ("close_quick_input_intent", "pet-quick-input"),
        ] {
            for label in [
                "main",
                "tray",
                "pet-chat",
                "pet-console",
                "pet-quick-input",
                "untrusted",
            ] {
                assert_eq!(
                    authorize_command(command, label).is_ok(),
                    label == caller,
                    "{command} / {label}"
                );
            }
        }
    }

    #[test]
    fn pet_interaction_commands_keep_their_window_boundary() {
        assert!(authorize_command("pet_interaction_status", "main").is_ok());
        assert!(authorize_command("pet_interaction_status", "pet-console").is_ok());
        for label in ["pet-chat", "pet-quick-input", "tray", "untrusted"] {
            assert_eq!(
                authorize_command("pet_interaction_status", label)
                    .unwrap_err()
                    .code,
                "caller-window-not-allowed",
                "status / {label}"
            );
        }
        for command in [
            "pet_interaction_report",
            "pet_interaction_confirm",
            "pet_interaction_cancel",
        ] {
            assert!(authorize_command(command, "main").is_ok(), "{command}");
            for label in [
                "pet-console",
                "pet-chat",
                "pet-quick-input",
                "tray",
                "untrusted",
            ] {
                assert_eq!(
                    authorize_command(command, label).unwrap_err().code,
                    "caller-window-not-allowed",
                    "{command} / {label}"
                );
            }
        }
    }

    #[test]
    fn assistant_space_management_commands_have_narrow_window_access() {
        for command in ["assistant_spaces_list", "assistant_suite_space_probe"] {
            assert!(authorize_command(command, "pet-console").is_ok());
            for label in ["main", "pet-chat", "pet-assistant-space", "untrusted"] {
                assert_eq!(
                    authorize_command(command, label).unwrap_err().code,
                    "caller-window-not-allowed"
                );
            }
        }

        assert!(authorize_command("assistant_space_snapshot", "pet-assistant-space").is_ok());
        for label in ["main", "pet-console", "pet-chat", "untrusted"] {
            assert_eq!(
                authorize_command("assistant_space_snapshot", label)
                    .unwrap_err()
                    .code,
                "caller-window-not-allowed"
            );
        }

        assert!(authorize_command("assistant_space_open_folder", "pet-console").is_ok());
        assert!(authorize_command("assistant_space_open_folder", "pet-assistant-space").is_ok());
        for label in ["main", "pet-chat", "untrusted"] {
            assert_eq!(
                authorize_command("assistant_space_open_folder", label)
                    .unwrap_err()
                    .code,
                "caller-window-not-allowed"
            );
        }

        for command in [
            "assistant_space_open_result",
            "assistant_space_reveal_result",
        ] {
            assert!(authorize_command(command, "pet-assistant-space").is_ok());
            for label in ["main", "pet-console", "pet-chat", "untrusted"] {
                assert_eq!(
                    authorize_command(command, label).unwrap_err().code,
                    "caller-window-not-allowed"
                );
            }
        }
    }

    #[test]
    fn ai_failure_report_summary_has_narrow_read_only_window_access() {
        assert!(authorize_command("diagnostics_get_ai_failure_summaries", "pet-console").is_ok());
        for label in [
            "main",
            "pet-chat",
            "pet-quick-input",
            "pet-story",
            "untrusted",
        ] {
            assert_eq!(
                authorize_command("diagnostics_get_ai_failure_summaries", label)
                    .unwrap_err()
                    .code,
                "caller-window-not-allowed"
            );
        }

        for command in [
            "initialize_chat_database",
            "chat_get_ai_failure_diagnostics",
            "chat_get_session",
            "chat_search_messages",
        ] {
            assert_eq!(
                authorize_command(command, "pet-console").unwrap_err().code,
                "caller-window-not-allowed",
                "{command} must remain unavailable to pet-console"
            );
        }
        for command in [
            "initialize_chat_database",
            "chat_get_session",
            "chat_search_messages",
        ] {
            assert!(authorize_command(command, "pet-chat").is_ok());
        }
    }

    #[test]
    fn origin_policy_accepts_only_bundled_or_exact_debug_origin() {
        let dev = tauri::Url::parse("http://127.0.0.1:1421/").unwrap();
        for url in [
            "tauri://localhost/index.html",
            "http://tauri.localhost/index.html",
            "https://tauri.localhost/index.html",
        ] {
            assert!(is_application_origin(
                &tauri::Url::parse(url).unwrap(),
                None,
                false
            ));
        }
        for url in [
            "https://example.org/",
            "http://localhost:1421/",
            "http://127.0.0.1:1420/",
            "tauri://untrusted/index.html",
        ] {
            assert!(!is_application_origin(
                &tauri::Url::parse(url).unwrap(),
                Some(&dev),
                true
            ));
        }
        assert!(is_application_origin(&dev, Some(&dev), true));
        assert!(!is_application_origin(&dev, Some(&dev), false));
    }

    #[test]
    fn legacy_app_handle_commands_are_explicit_dispatch_guarded_exceptions() {
        let contract: serde_json::Value = serde_json::from_str(include_str!(
            "../../../contracts/tauri-command-policy.v1.json"
        ))
        .unwrap();
        let expected: std::collections::BTreeSet<_> = contract["dispatchGuardedAppHandleCommands"]
            .as_array()
            .unwrap()
            .iter()
            .map(|name| name.as_str().unwrap())
            .collect();
        let mut actual = std::collections::BTreeSet::new();
        for source in [
            include_str!("chat_database.rs"),
            include_str!("diagnostics.rs"),
            include_str!("diagnostics_context.rs"),
            include_str!("ai.rs"),
            include_str!("window.rs"),
            include_str!("skills.rs"),
            include_str!("app_data_assets.rs"),
            include_str!("hatch_tasks.rs"),
            include_str!("suite_package.rs"),
            include_str!("backup.rs"),
            include_str!("preferences.rs"),
            include_str!("presence.rs"),
            include_str!("native_pet_surface.rs"),
            include_str!("assistant/mod.rs"),
            include_str!("diagnostics_database/mod.rs"),
            include_str!("e2e.rs"),
        ] {
            for block in source.split("#[tauri::command]").skip(1) {
                let declaration = block.split("fn ").nth(1).unwrap();
                let (name, rest) = declaration.split_once('(').unwrap();
                let args = rest.split(')').next().unwrap();
                if args.contains("AppHandle") && !args.contains("Window") {
                    actual.insert(name.trim());
                    assert!(manifest()
                        .groups
                        .iter()
                        .any(|group| group.commands.iter().any(|command| command == name.trim())));
                }
            }
        }
        assert_eq!(actual, expected);
    }
}
