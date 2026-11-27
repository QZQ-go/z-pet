mod commands;
mod platform;
pub(crate) mod profile;
pub mod runtime_lifecycle;

use commands::{
    ai, app_data_assets, app_update, assistant, backup, chat_database, diagnostics,
    diagnostics_database, e2e, hatch_tasks, install_jobs, native_pet_surface, pet_management,
    preferences, presence, skills, suite_package, window,
};
use std::sync::Arc;
use tauri::{Manager, Url};

pub fn check_pi_runtime() -> bool {
    ai::check_pi_runtime()
}

fn prepare_app_data_directory(path: &std::path::Path) -> Result<(), &'static str> {
    std::fs::create_dir_all(path).map_err(|error| match error.kind() {
        std::io::ErrorKind::PermissionDenied => "app-data-directory-permission-denied",
        _ => "app-data-directory-create-failed",
    })
}

fn should_run_chat_transport_smoke() -> bool {
    std::env::var("Z_PET_CHAT_TRANSPORT_SMOKE").as_deref() == Ok("1")
}

/// E2E / smoke 显式导航使用的页面基址。Windows 的 WebView2 不识别 `tauri://`
/// 自定义 scheme（Tauri 在 Windows 上把打包前端挂在 `http://tauri.localhost`），
/// 硬编码 macOS 形态会让导航静默失败、e2e view 永不执行。
fn app_page_base() -> &'static str {
    if cfg!(dev) {
        "http://127.0.0.1:1420/"
    } else if cfg!(target_os = "windows") {
        "http://tauri.localhost/index.html"
    } else {
        "tauri://localhost/index.html"
    }
}

fn chat_transport_smoke_url() -> Url {
    Url::parse(&format!("{}?view=chat-transport-smoke", app_page_base()))
        .expect("chat transport smoke URL must be valid")
}

/// ZP-2026-0069：隔离 E2E——`ZPET_PREFERENCES_E2E=1` 时主窗口导航到
/// e2e-preferences view（bootstrap → 采集 → `e2e_report_result`）。
/// `ZPET_PREFERENCES_E2E_ACTION` / `ZPET_PREFERENCES_E2E_VALUE` 透传动作参数。
fn should_run_preferences_e2e() -> bool {
    std::env::var("ZPET_PREFERENCES_E2E").as_deref() == Ok("1")
}

fn should_run_ipc_policy_e2e() -> bool {
    cfg!(debug_assertions) && std::env::var("ZPET_IPC_POLICY_E2E").as_deref() == Ok("1")
}

fn ipc_policy_e2e_url() -> Url {
    let mut query = "view=e2e-preferences&action=ipc-policy".to_string();
    if let Ok(path) = std::env::var("ZPET_IPC_POLICY_E2E_PATH") {
        query.push_str(&format!("&value={}", urlencode(&path)));
    }
    Url::parse(&format!("{}?{query}", app_page_base())).expect("IPC policy E2E URL must be valid")
}

fn preferences_e2e_url() -> Url {
    let action = std::env::var("ZPET_PREFERENCES_E2E_ACTION").unwrap_or_else(|_| "read".into());
    let mut query = format!("view=e2e-preferences&action={}", urlencode(&action));
    if let Ok(value) = std::env::var("ZPET_PREFERENCES_E2E_VALUE") {
        query.push_str(&format!("&value={}", urlencode(&value)));
    }

    Url::parse(&format!("{}?{}", app_page_base(), query))
        .expect("preferences e2e URL must be valid")
}

/// ZP-2026-0129：live provider 验收的隔离验收身份与显式开关。CI 验收包
/// （`ops/pi/tauri.windows-ci.conf.json`）使用该身份，正式发行身份不使用。
const PI_LIVE_ACCEPTANCE_IDENTIFIER: &str = "com.qzq.zpet.ci";
const PI_LIVE_ACCEPTANCE_ENV: &str = "ZPET_PI_LIVE_ACCEPTANCE";

/// ZP-2026-0084：AI 持久化隔离 E2E——`ZPET_AI_PERSISTENCE_E2E=1` 时主窗口
/// 导航到 e2e-ai-persistence view（save/read → `e2e_report_result`）。
/// 凭据文件跟随进程 HOME，由编排脚本指向隔离目录。
fn should_run_ai_persistence_e2e(identifier: &str) -> bool {
    if std::env::var("ZPET_AI_PERSISTENCE_E2E").as_deref() != Ok("1") {
        return false;
    }
    let action = std::env::var("ZPET_AI_PERSISTENCE_E2E_ACTION").unwrap_or_default();
    // The native desktop-input preparation route is a debug-only test surface;
    // production bundles must never open an externally driven chat fixture.
    // ZP-2026-0084 / ZP-2026-0093 的故障注入动作同样只属于 debug 验收面。
    if (action == "desktop-input"
        || action.starts_with("chat-recovery-")
        || action.starts_with("memory-storage-")
        || action.starts_with("pi-responses-")
        || action.starts_with("fault-"))
        && !cfg!(debug_assertions)
    {
        return false;
    }
    // ZP-2026-0129：live provider 验收必须能在已安装的 CI 验收包内运行，而该
    // 包是 release 构建。因此它保持双重显式开关：进程环境变量 + 隔离验收身份
    // （`com.qzq.zpet.ci`）。正式发行身份（`com.qzq.zpet`）仍然拒绝外部驱动的
    // 真实 provider 聊天；凭据由编排脚本预置到隔离 HOME 的本机凭据文件，真实
    // endpoint 白名单由前端验收视图收窄。
    if action.starts_with("pi-live-")
        && !cfg!(debug_assertions)
        && (identifier != PI_LIVE_ACCEPTANCE_IDENTIFIER
            || std::env::var(PI_LIVE_ACCEPTANCE_ENV).as_deref() != Ok("1"))
    {
        return false;
    }
    true
}

fn ai_persistence_e2e_url() -> Url {
    let action = std::env::var("ZPET_AI_PERSISTENCE_E2E_ACTION").unwrap_or_else(|_| "read".into());
    let mut query = format!("view=e2e-ai-persistence&action={}", urlencode(&action));
    // ZP-2026-0093：发行 E2E 的 loopback provider fixture 根地址（仅 127.0.0.1）。
    // 只透传 URL 本身；fixture 行为由路径中的 scenario 段决定，凭据仍走隔离
    // HOME 下的本机凭据文件。
    if let Ok(fixture_base) = std::env::var("ZPET_AI_E2E_FIXTURE_BASE") {
        query.push_str(&format!("&fixture={}", urlencode(&fixture_base)));
    }
    // ZP-2026-0129：live provider 验收目标（真实 endpoint / 模型 / 预置凭据 ref）。
    // 只透传地址、模型与 ref 本身；凭据值始终留在隔离 HOME 的本机凭据文件里，
    // 由宿主解析，WebView 不读回明文。
    for (name, parameter) in [
        ("ZPET_PI_LIVE_BASE_URL", "liveBase"),
        ("ZPET_PI_LIVE_MODEL", "liveModel"),
        ("ZPET_PI_LIVE_MEMORY", "liveMemory"),
        ("ZPET_PI_LIVE_AUTHORING", "liveAuthoring"),
        ("ZPET_PI_LIVE_CREDENTIAL_REF", "liveCredentialRef"),
    ] {
        if let Ok(value) = std::env::var(name) {
            query.push_str(&format!("&{parameter}={}", urlencode(&value)));
        }
    }
    if cfg!(debug_assertions) {
        if let Ok(connection) = std::env::var("ZPET_HISTORY_E2E_CONNECTION") {
            query.push_str(&format!("&historyConnection={}", urlencode(&connection)));
        }
        // ZP-2026-0084 / ZP-2026-0093：故障注入只接受 debug 构建的显式参数。
        // 数值本身是验收视图里的注入描述（如 `load-hang` / `load-timeout:2500`），
        // 不是可执行配置；release 构建永不透传。
        if let Ok(fault) = std::env::var("ZPET_AI_PERSISTENCE_E2E_FAULT") {
            query.push_str(&format!("&fault={}", urlencode(&fault)));
        }
    }

    Url::parse(&format!("{}?{}", app_page_base(), query))
        .expect("ai persistence e2e URL must be valid")
}

fn urlencode(value: &str) -> String {
    value
        .bytes()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, b'-' | b'_' | b'.') {
                (character as char).to_string()
            } else {
                format!("%{:02X}", character)
            }
        })
        .collect()
}

#[cfg(test)]
mod e2e_url_tests {
    #[test]
    fn encodes_utf8_query_metadata_without_losing_unicode() {
        let value = "青禾 OpenCode + /?";
        let url = tauri::Url::parse(&format!(
            "tauri://localhost/index.html?value={}",
            super::urlencode(value)
        ))
        .unwrap();
        assert_eq!(url.query_pairs().next().unwrap().1, value);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Process run identity must exist before any diagnostics or chat JSONL
    // write, including failures inside builder setup below.
    commands::diagnostics_context::ensure_run_identity();
    // Panic evidence hook goes in as early as possible; it chains to the
    // default hook and only writes when the runtime root is bound later.
    runtime_lifecycle::install_panic_hook();
    let context = tauri::generate_context!();
    let startup_guard =
        platform::single_instance::StartupGuard::acquire(&context.config().identifier)
            .expect("failed to acquire single-instance startup guard");
    let activation = Arc::new(platform::single_instance::ActivationState::default());
    let callback_activation = activation.clone();
    let app = tauri::Builder::default()
        // 必须保持为第一个插件：单实例握手发生在其余插件初始化之前，
        // 否则第二实例会把后续插件重复初始化一遍。
        .plugin(tauri_plugin_single_instance::init(
            move |app, argv, _cwd| {
                // ZP-2026-0139：带 --reload-ai-settings 的第二实例只广播
                // ai-settings-reload-requested 事件，不唤起桌宠；事件在窗口
                // 尚未创建时可能丢失——启动阶段本就刚从磁盘读过设置，已知
                // 且接受，不做缓冲。
                if platform::single_instance::requests_ai_settings_reload(&argv) {
                    platform::single_instance::request_ai_settings_reload(app);
                    return;
                }
                // ZP-2026-0153：外部客户端投递完成后用第二实例唤醒安装队列。
                // 唤醒只是加速提示：drop 目录与 job 存储才是权威输入。
                if platform::single_instance::requests_install_wake(&argv) {
                    commands::install_jobs::wake(app);
                    return;
                }
                if callback_activation.request() {
                    let handle = app.clone();
                    if let Err(error) = app.run_on_main_thread(move || {
                        platform::single_instance::show_existing_pet(&handle);
                    }) {
                        diagnostics::append_native_diagnostic_event(
                            "second-instance-activation-schedule",
                            "warn",
                            &error.to_string(),
                        );
                        eprintln!("Failed to schedule second instance activation: {error}");
                    }
                }
            },
        ))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .on_page_load(platform::windowing::handle_page_load)
        .manage(tauri::async_runtime::Mutex::new(
            app_update::AppUpdateManager::default(),
        ))
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                ai::cancel_streams_for_window(window.label());
            }
            platform::windowing::handle_window_event(window, event);
        })
        .setup(|app| {
            // plugin-store reads AppData before its first save. On Windows this
            // is Roaming, separate from the diagnostics/WebView LocalData root.
            // Create only our directory; leave missing/invalid settings to the
            // renderer's strict bootstrap and keep a failed startup recoverable.
            let app_data_directory_result = app
                .path()
                .app_data_dir()
                .map_err(|_| "app-data-directory-path-unavailable")
                .and_then(|path| prepare_app_data_directory(&path));
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            // ZP-2026-0162：诊断 SQLite 先初始化，runtime-previous-run 等
            // 启动期事件才能直接落盘，而不是滞留进程内 fallback。
            if let Err(error) = diagnostics::initialize_native_diagnostics(app.handle()) {
                diagnostics::append_native_diagnostic_event(
                    "startup-diagnostics-database",
                    "warn",
                    &error,
                );
                eprintln!("Failed to initialize diagnostics database: {error}");
            }
            // ZP-2026-0162：run-state 与上次运行分类先于业务初始化落位；
            // 任何 IO 失败只降级为 coverage，不阻塞启动。
            if let Some(local_data) = app.path().app_local_data_dir().ok() {
                let runtime_root = local_data.join("diagnostics").join("runtime");
                match runtime_lifecycle::initialize_runtime_root(runtime_root.clone()) {
                    Ok(()) => {
                        let app_version = app.package_info().version.to_string();
                        match runtime_lifecycle::record_instance_acquired(
                            &runtime_root,
                            &app_version,
                        ) {
                            Ok(summary) => {
                                if summary.classification
                                    != runtime_lifecycle::PreviousRunClassification::FirstRun
                                    && summary.classification
                                        != runtime_lifecycle::PreviousRunClassification::Normal
                                {
                                    diagnostics::append_native_diagnostic_event_with_payload(
                                        "runtime-previous-run",
                                        "warn",
                                        "previous run did not end normally",
                                        None,
                                        Some(serde_json::json!({
                                            "classification": format!("{:?}", summary.classification),
                                            "previousRunId": summary.run_id,
                                            "previousStage": summary.startup_stage,
                                        })),
                                    );
                                }
                            }
                            Err(reason) => {
                                diagnostics::append_native_diagnostic_event(
                                    "runtime-state-write",
                                    "warn",
                                    &reason,
                                );
                                eprintln!("Failed to write runtime run-state: {reason}");
                            }
                        }
                        let _ = runtime_lifecycle::cleanup_runtime_archive(&runtime_root);
                    }
                    Err(reason) => {
                        diagnostics::append_native_diagnostic_event(
                            "runtime-root-initialize",
                            "warn",
                            &reason,
                        );
                        eprintln!("Failed to initialize runtime evidence root: {reason}");
                    }
                }
            }
            tauri::async_runtime::block_on(app_update::initialize(app.handle()));
            ai::initialize_pi_runtime(app);
            if let Err(code) = app_data_directory_result {
                diagnostics::append_native_diagnostic_event(
                    "startup-app-data-directory",
                    "warn",
                    code,
                );
                eprintln!("Failed to initialize application data directory: {code}");
            }
            platform::windowing::init_visibility_state(app);
            // ZP-2026-0155：先递增管理运行代次并把管理能力并入实例描述，
            // 再由安装启动扫描统一发布描述；失败时降级为无管理能力的安装 v1。
            if let Err(error) = commands::pet_management::startup_prepare(app.handle()) {
                diagnostics::append_native_diagnostic_event(
                    "startup-pet-management-prepare",
                    "warn",
                    &error,
                );
                eprintln!("Failed to prepare management channel: {error}");
            }
            // ZP-2026-0153：启动即对账安装 job（中断的执行回到队列、提交证据
            // 补成终态），并发布本实例的外部投递描述。
            if let Err(error) = commands::install_jobs::startup_scan(app.handle()) {
                diagnostics::append_native_diagnostic_event(
                    "startup-install-jobs",
                    "warn",
                    &error,
                );
                eprintln!("Failed to reconcile install jobs: {error}");
            }
            // ZP-2026-0155：管理通道启动对账：复位遗留 running 受理记录，
            // 有待处理请求时唤醒 main 管理执行器。
            if let Err(error) = commands::pet_management::startup_scan(app.handle()) {
                diagnostics::append_native_diagnostic_event(
                    "startup-pet-management",
                    "warn",
                    &error,
                );
                eprintln!("Failed to reconcile management channel: {error}");
            }
            // 诊断库初始化之后启动 dev server 看门狗：孤儿 dev 实例会在
            // devUrl 持续不可达达阈值后记录事件并自动退出（生产构建内
            // 部直接返回，不产生任何行为）。
            platform::dev_server_watchdog::spawn_for_app(app.handle());
            if let Err(error) = platform::tray::setup_system_presence_tray_for_app(app) {
                diagnostics::append_native_diagnostic_event(
                    "system-presence-tray-setup",
                    "warn",
                    &error.to_string(),
                );
                eprintln!("Failed to setup system presence tray: {error}");
            }
            if let Err(error) = platform::shortcuts::register_system_presence_shortcuts(app) {
                diagnostics::append_native_diagnostic_event(
                    "system-presence-shortcut-register",
                    "warn",
                    &error,
                );
                eprintln!("Failed to register system presence shortcut: {error}");
            }
            if let Err(error) = platform::shortcuts::register_quick_input_shortcut(app) {
                diagnostics::append_native_diagnostic_event(
                    "quick-input-shortcut-register",
                    "warn",
                    &error,
                );
                eprintln!("Failed to register quick input shortcut: {error}");
            }
            if should_run_chat_transport_smoke() {
                if let Some(main_window) = app.get_webview_window("main") {
                    main_window.navigate(chat_transport_smoke_url())?;
                    let _ = main_window.set_always_on_top(false);
                    let _ = main_window.set_decorations(true);
                    let _ = main_window.set_size(tauri::Size::Logical(tauri::LogicalSize {
                        width: 780.0,
                        height: 560.0,
                    }));
                    let _ = main_window.center();
                    let _ = main_window.show();
                    let _ = main_window.set_focus();
                }
            }
            if should_run_preferences_e2e() {
                if let Some(main_window) = app.get_webview_window("main") {
                    main_window.navigate(preferences_e2e_url())?;
                    let _ = main_window.set_always_on_top(false);
                    let _ = main_window.set_decorations(true);
                    let _ = main_window.show();
                }
            }
            if should_run_ipc_policy_e2e() {
                if let Some(main_window) = app.get_webview_window("main") {
                    main_window.navigate(ipc_policy_e2e_url())?;
                    let _ = main_window.set_always_on_top(false);
                    let _ = main_window.set_decorations(true);
                    let _ = main_window.show();
                }
            }
            if should_run_ai_persistence_e2e(app.config().identifier.as_str()) {
                if let Some(main_window) = app.get_webview_window("main") {
                    main_window.navigate(ai_persistence_e2e_url())?;
                    let _ = main_window.set_always_on_top(false);
                    let _ = main_window.set_decorations(true);
                    let _ = main_window.show();
                }
            }
            if let Err(error) = window::restore_main_window_position(app) {
                diagnostics::append_native_diagnostic_event(
                    "startup-window-restore",
                    "warn",
                    &error.to_string(),
                );
                eprintln!("Failed to restore main window position: {error}");
            }
            if cfg!(debug_assertions) && std::env::var("ZPET_DEV_OPEN_CHAT").as_deref() == Ok("1") {
                platform::windowing::dispatch_shell_presence_action(
                    app,
                    platform::windowing::ShellPresenceAction::OpenChat,
                )?;
            }
            // ZP-2026-0162：setup 完成，业务初始化全部结束。
            runtime_lifecycle::advance_startup_stage(runtime_lifecycle::STAGE_APP_SETUP);
            Ok(())
        })
        .invoke_handler(|invoke: tauri::ipc::Invoke<tauri::Wry>| {
            if let Err(error) = commands::policy::authorize_invoke(&invoke) {
                invoke.resolver.reject(error);
                return true;
            }
            let handler: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
                backup::backup_write_file,
                backup::backup_read_file,
                backup::backup_seal_credentials,
                backup::backup_restore_credentials,
                backup::backup_finish_credentials,
                assistant::assistant_snapshot,
                assistant::memory::assistant_memory_read,
                assistant::memory::assistant_memory_write,
                assistant::memory::assistant_memory_undo,
                assistant::assistant_set_permission,
                assistant::assistant_resolve_approval,
                assistant::assistant_stop_task,
                assistant::assistant_open_workspace,
                assistant::assistant_open_result,
                assistant::assistant_reveal_result,
                assistant::spaces::assistant_spaces_list,
                assistant::spaces::assistant_suite_space_probe,
                assistant::memory_backup::assistant_memory_restore_stage,
                assistant::spaces::assistant_space_snapshot,
                assistant::spaces::assistant_space_open_folder,
                assistant::spaces::assistant_space_open_result,
                assistant::spaces::assistant_space_reveal_result,
                assistant::assistant_choose_resource,
                assistant::assistant_resolve_app_tool,
                assistant::assistant_skill_run_execute,
                assistant::assistant_hatch_start_execute,
                assistant::assistant_deliver_inbox_payload,
                assistant::assistant_write_inbox_status,
                window::greet,
                commands::chat_event_relay::read_chat_event_relay_token,
                commands::chat_event_relay::relay_chat_runtime_event,
                commands::chat_event_relay::cancel_chat_runtime_handoff,
                commands::chat_event_relay::verify_chat_runtime_event,
                window::cursor_position,
                window::activate_native_app,
                window::exit_app,
                window::restart_app,
                app_update::app_update_snapshot,
                app_update::app_update_check,
                app_update::app_update_download,
                app_update::app_update_install,
                app_update::app_update_set_auto_check,
                e2e::e2e_report_result,
                window::read_pet_window_state,
                window::write_pet_window_state,
                window::sync_pet_window_frame,
                window::read_performance_power_mode_override,
                native_pet_surface::open_native_pet_dcomp_surface_spike,
                native_pet_surface::close_native_pet_dcomp_surface_spike,
                native_pet_surface::set_native_pet_dcomp_surface_zorder,
                native_pet_surface::show_native_pet_dcomp_surface_spike,
                native_pet_surface::hide_native_pet_dcomp_surface_spike,
                native_pet_surface::inject_native_pet_dcomp_surface_device_loss,
                native_pet_surface::read_native_pet_dcomp_surface_spike_snapshot,
                presence::read_pet_visibility_reason,
                presence::read_pet_presence_snapshot,
                presence::write_pet_visibility_reason,
                presence::mark_pet_hidden_by_chat_handoff,
                presence::clear_pet_chat_handoff_visibility_reason,
                presence::show_main_pet_from_presence,
                presence::refresh_system_presence_menu,
                app_data_assets::read_app_data_asset_index,
                app_data_assets::write_app_data_asset_index,
                app_data_assets::write_app_data_asset_file,
                app_data_assets::create_app_data_asset_staging_directory,
                app_data_assets::write_app_data_staged_asset_file,
                app_data_assets::commit_app_data_staged_asset_file,
                app_data_assets::delete_app_data_asset_staging_directory,
                app_data_assets::delete_app_data_asset_file,
                app_data_assets::read_app_data_asset_file,
                app_data_assets::resolve_app_data_asset_file_path,
                preferences::preferences_load,
                preferences::preferences_commit,
                preferences::preferences_initialize_default,
                preferences::preferences_list_legacy_candidates,
                preferences::preferences_read_legacy_candidate,
                preferences::preferences_import_legacy_candidate,
                preferences::preferences_imports_begin,
                preferences::preferences_imports_mark_assets_installed,
                preferences::preferences_imports_mark_preferences_committed,
                preferences::preferences_imports_finish,
                preferences::preferences_imports_reconcile,
                preferences::preferences_restore_backup,
                preferences::preferences_operation_evidence,
                install_jobs::install_job_submit,
                install_jobs::install_job_status,
                install_jobs::install_job_list,
                install_jobs::install_job_register_executor,
                install_jobs::install_job_claim,
                install_jobs::install_job_mark_installing,
                install_jobs::install_job_complete,
                pet_management::management_scan,
                pet_management::management_info,
                pet_management::management_space_probe,
                pet_management::management_register_executor,
                pet_management::management_claim,
                pet_management::management_write_response,
                pet_management::management_complete,
                suite_package::suite_package_source_kind,
                suite_package::write_suite_package_file,
                suite_package::read_suite_package_file,
                suite_package::read_suite_package_directory,
                hatch_tasks::hatch_task_create,
                hatch_tasks::hatch_task_execute,
                hatch_tasks::hatch_task_start_pipeline,
                hatch_tasks::hatch_task_get_status,
                hatch_tasks::hatch_task_cleanup,
                hatch_tasks::hatch_task_retry,
                hatch_tasks::hatch_task_open_package,
                hatch_tasks::hatch_task_cancel,
                skills::skills_registry_snapshot,
                skills::skills_refresh,
                skills::skills_set_external_discovery,
                skills::skills_chat_snapshot,
                skills::skills_import,
                skills::skills_remove_import,
                chat_database::initialize_chat_database,
                chat_database::chat_list_sessions,
                chat_database::chat_get_session,
                chat_database::chat_create_session,
                chat_database::chat_rename_session,
                chat_database::chat_set_session_model,
                chat_database::chat_update_session_title,
                chat_database::chat_delete_session,
                chat_database::chat_append_message,
                chat_database::chat_replace_tail,
                chat_database::chat_fork_session,
                chat_database::chat_update_message_content,
                chat_database::chat_set_current_message,
                chat_database::chat_get_active_session_id,
                chat_database::chat_set_active_session,
                chat_database::chat_search_messages,
                chat_database::chat_get_ai_failure_diagnostics,
                chat_database::diagnostics_get_ai_failure_summaries,
                chat_database::chat_append_action_event,
                chat_database::chat_list_action_events,
                diagnostics_database::diagnostics_database_initialize,
                diagnostics_database::diagnostics_prune_events,
                diagnostics::diagnostics_append_event,
                diagnostics::diagnostics_list_events,
                diagnostics::diagnostics_clear_events,
                diagnostics::diagnostics_retention_status,
                diagnostics::diagnostics_sink_health,
                diagnostics::diagnostics_save_report,
                commands::diagnostics_context::diagnostics_get_runtime_context,
                runtime_lifecycle::diagnostics_get_runtime_summary,
                chat_database::chat_write_image_attachment_file,
                chat_database::chat_resolve_attachment_file_path,
                chat_database::chat_delete_session_attachment_files,
                ai::ai_assistant_capability,
                ai::ai_save_local_credential,
                ai::ai_delete_local_credential,
                ai::ai_list_local_credential_refs,
                ai::ai_has_chat_credential,
                ai::ai_get_credential_storage_health,
                ai::ai_discover_models,
                ai::ai_get_model_catalog,
                ai::ai_get_auth_status,
                ai::ai_test_connection,
                ai::ai_complete_text_chat,
                ai::ai_stream_text_chat,
                ai::ai_cancel_text_chat
            ];
            handler(invoke)
        })
        .build(context);
    drop(startup_guard);
    app.expect("error while building tauri application")
        .run(move |app, event| {
            if matches!(event, tauri::RunEvent::Ready) {
                // ZP-2026-0162：Ready 之后窗口已建立，推进启动阶段。
                runtime_lifecycle::advance_startup_stage(runtime_lifecycle::STAGE_WINDOW_READY);
                if activation.mark_ready() {
                    platform::single_instance::show_existing_pet(app);
                }
            }
            if matches!(
                event,
                tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
            ) {
                ai::cancel_all_streams();
            }
            if matches!(event, tauri::RunEvent::Exit) {
                // ZP-2026-0162：clean 标记只写在真实终止点。ExitRequested
                // 可以被取消，不在此处置 true；重复 Exit 幂等。
                runtime_lifecycle::mark_exit_complete();
            }
        });
}

#[cfg(test)]
mod app_data_directory_tests {
    use super::prepare_app_data_directory;

    #[test]
    fn creates_the_separate_app_data_root_without_creating_settings() {
        let temporary = tempfile::tempdir().unwrap();
        let local_data = temporary.path().join("Local").join("com.example.test");
        std::fs::create_dir_all(&local_data).unwrap();
        let app_data = temporary.path().join("Roaming").join("com.example.test");

        prepare_app_data_directory(&app_data).unwrap();

        assert!(app_data.is_dir());
        assert!(local_data.is_dir());
        assert!(!app_data.join("ai-settings.json").exists());
        let settings = app_data.join("ai-settings.json");
        std::fs::write(&settings, b"preserve existing settings bytes").unwrap();
        prepare_app_data_directory(&app_data).unwrap();
        assert_eq!(
            std::fs::read(settings).unwrap(),
            b"preserve existing settings bytes"
        );
    }

    #[test]
    fn reports_an_obstruction_without_disclosing_paths_and_can_retry_after_repair() {
        let temporary = tempfile::tempdir().unwrap();
        let app_data = temporary
            .path()
            .join("private-profile")
            .join("com.example.test");
        std::fs::create_dir_all(app_data.parent().unwrap()).unwrap();
        std::fs::write(&app_data, b"keep obstruction").unwrap();

        assert_eq!(
            prepare_app_data_directory(&app_data),
            Err("app-data-directory-create-failed"),
        );
        assert_eq!(std::fs::read(&app_data).unwrap(), b"keep obstruction");
        std::fs::remove_file(&app_data).unwrap();
        prepare_app_data_directory(&app_data).unwrap();
        assert!(app_data.is_dir());
        assert!(!app_data.join("ai-settings.json").exists());
    }
}
