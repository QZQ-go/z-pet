use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Mutex;
use tauri::{Emitter, Listener, Manager, Runtime, WebviewUrl, WebviewWindowBuilder, WindowEvent};

mod chat_handoff;
mod pet_overlay;
pub(crate) mod quick_input;

pub(crate) use pet_overlay::{
    init_pet_overlay_state, initialize_pet_overlay, is_pet_overlay_requested, pet_overlay_work_area,
    renew_pet_overlay_input_lease, require_current_overlay_session, sync_pet_overlay_work_area,
    with_current_overlay_session, PetOverlayWorkArea,
};
use pet_overlay::{prepare_deferred_main_window, release_pet_overlay_input};

const MAIN_WINDOW_LABEL: &str = "main";
pub(crate) const PET_CHAT_WINDOW_LABEL: &str = "pet-chat";
pub(crate) const PET_CONSOLE_WINDOW_LABEL: &str = "pet-console";
const PET_RESIZE_EDITOR_WINDOW_LABEL: &str = "pet-resize-editor";
pub(crate) const PET_QUICK_INPUT_WINDOW_LABEL: &str = "pet-quick-input";
const PET_CONSOLE_NAVIGATE_EVENT: &str = "pet-console:navigate-section";
pub(crate) const PET_CHAT_FOCUS_COMPOSER_EVENT: &str = "z-pet://chat/focus-composer";
const PET_CHAT_HANDOFF_ID_QUERY_KEY: &str = "handoffId";
const PET_VISIBILITY_CHANGED_EVENT: &str = "z-pet://presence/visibility-changed";
const PET_CHAT_WINDOW_DEFAULT_WIDTH: u32 = 1040;
const PET_CHAT_WINDOW_DEFAULT_HEIGHT: u32 = 640;
const PET_CHAT_WINDOW_MIN_WIDTH: u32 = 760;
const PET_CHAT_WINDOW_MIN_HEIGHT: u32 = 560;
const PET_CHAT_WINDOW_MAX_WIDTH: u32 = 1080;
const PET_CHAT_WINDOW_MAX_HEIGHT: u32 = 780;
const PET_CONSOLE_WINDOW_DEFAULT_WIDTH: u32 = 1180;
const PET_CONSOLE_WINDOW_DEFAULT_HEIGHT: u32 = 720;
const PET_CONSOLE_WINDOW_MIN_WIDTH: u32 = 960;
const PET_CONSOLE_WINDOW_MIN_HEIGHT: u32 = 600;
const PET_CONSOLE_WINDOW_MAX_WIDTH: u32 = 1280;
const PET_CONSOLE_WINDOW_MAX_HEIGHT: u32 = 860;

const PET_QUICK_INPUT_WINDOW_DEFAULT_WIDTH: u32 = 480;
// 200px 高度承接单行头部 + 两行输入区：180px 时代头部两行堆叠挤压输入框，
// rows=3 的空内容高度超过剩余空间，Windows 上 textarea 常驻滚动条。
const PET_QUICK_INPUT_WINDOW_DEFAULT_HEIGHT: u32 = 200;

pub(crate) fn handle_page_load<R: Runtime>(
    webview: &tauri::Webview<R>,
    payload: &tauri::webview::PageLoadPayload<'_>,
) {
    if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
        // 页面重载关闭旧页面的流和它已领取的请求。宿主轮次与未领取的请求可由新页面接续。
        crate::commands::ai::cancel_streams_for_window(webview.label());
        crate::commands::assistant::hosted::detach_renderer(webview.label());
        if webview.label() == MAIN_WINDOW_LABEL {
            pet_overlay::reset_pet_overlay_page_session(webview);
        }
        if webview.label() == PET_CONSOLE_WINDOW_LABEL {
            webview
                .state::<PetVisibilityState>()
                .console_navigation()
                .ready = false;
        }
        #[cfg(target_os = "windows")]
        super::windows_webview::sync_pet_canvas_scale(webview);
    }
}

fn nsh_pet_host_requested<R: Runtime>(manager: &impl Manager<R>) -> bool {
    #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
    {
        return crate::platform::nsh_pet_surface::requested(manager);
    }
    #[cfg(not(all(target_os = "macos", feature = "nsh-pet-host")))]
    {
        let _ = manager;
        false
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PetVisibilityReason {
    Visible,
    HiddenByUser,
    HiddenByChatHandoff,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum PetPresenceTarget {
    Desktop,
    ChatDocked,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PetPresenceSnapshot {
    pub(crate) active_presence: PetPresenceTarget,
    pub(crate) visibility_reason: PetVisibilityReason,
    pub(crate) main_window_visible: Option<bool>,
    pub(crate) chat_window_open: bool,
    pub(crate) chat_presence_folded: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct PetVisibilityChangedPayload {
    reason: PetVisibilityReason,
    visible: bool,
}

impl Default for PetVisibilityReason {
    fn default() -> Self {
        Self::Visible
    }
}

#[derive(Default)]
pub(crate) struct PetVisibilityState {
    reason: Mutex<PetVisibilityReason>,
    chat: chat_handoff::ChatHandoffState,
    quick_input: tokio::sync::Mutex<quick_input::Intent>,
    console: Mutex<ConsoleNavigation>,
}

// The window label is registered before the console finishes mounting. Keep the
// latest destination until its listener is ready, including across a page reload.
#[derive(Default)]
struct ConsoleNavigation {
    ready: bool,
    pending: Option<&'static str>,
}

impl ConsoleNavigation {
    fn request(&mut self, section: &'static str) -> Option<&'static str> {
        if self.ready {
            return Some(section);
        }
        self.pending = Some(section);
        None
    }

    fn connected(&mut self) -> Option<&'static str> {
        self.ready = true;
        self.pending.take()
    }
}

impl PetVisibilityState {
    fn console_navigation(&self) -> std::sync::MutexGuard<'_, ConsoleNavigation> {
        self.console
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }

    pub(crate) fn get_reason(&self) -> PetVisibilityReason {
        *self
            .reason
            .lock()
            .expect("pet visibility reason lock should not be poisoned")
    }

    pub(crate) fn set_reason(&self, reason: PetVisibilityReason) {
        *self
            .reason
            .lock()
            .expect("pet visibility reason lock should not be poisoned") = reason;
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ShellPresenceAction {
    ShowPet,
    HidePet,
    OpenChat,
    OpenConsole,
    OpenAppUpdate,
    Quit,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ToolWindowKind {
    Chat,
    Console,
    AppUpdate,
    QuickInput,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct ToolWindowConfig {
    pub(crate) label: &'static str,
    pub(crate) view: &'static str,
    pub(crate) handoff_id: Option<String>,
    pub(crate) section: Option<&'static str>,
    pub(crate) title: &'static str,
    pub(crate) default_width: u32,
    pub(crate) default_height: u32,
    pub(crate) min_width: u32,
    pub(crate) min_height: u32,
    pub(crate) max_width: u32,
    pub(crate) max_height: u32,
    pub(crate) center: bool,
    pub(crate) resizable: bool,
    pub(crate) decorations: bool,
    pub(crate) title_bar_overlay: bool,
    pub(crate) hidden_title: bool,
    pub(crate) traffic_light_x: f64,
    pub(crate) traffic_light_y: f64,
    pub(crate) transparent: bool,
    pub(crate) shadow: bool,
    pub(crate) focus: bool,
    pub(crate) always_on_top: bool,
    pub(crate) skip_taskbar: bool,
}

impl ToolWindowKind {
    pub(crate) fn config(self) -> ToolWindowConfig {
        match self {
            Self::Chat => ToolWindowConfig {
                label: PET_CHAT_WINDOW_LABEL,
                view: "chat",
                handoff_id: Some(chat_handoff::create_chat_handoff_id()),
                section: None,
                title: "z-pet Chat",
                default_width: PET_CHAT_WINDOW_DEFAULT_WIDTH,
                default_height: PET_CHAT_WINDOW_DEFAULT_HEIGHT,
                min_width: PET_CHAT_WINDOW_MIN_WIDTH,
                min_height: PET_CHAT_WINDOW_MIN_HEIGHT,
                max_width: PET_CHAT_WINDOW_MAX_WIDTH,
                max_height: PET_CHAT_WINDOW_MAX_HEIGHT,
                center: true,
                resizable: true,
                decorations: !cfg!(target_os = "windows"),
                title_bar_overlay: true,
                hidden_title: true,
                traffic_light_x: 16.0,
                traffic_light_y: 18.0,
                transparent: false,
                shadow: true,
                focus: true,
                always_on_top: false,
                skip_taskbar: false,
            },
            Self::Console | Self::AppUpdate => ToolWindowConfig {
                label: PET_CONSOLE_WINDOW_LABEL,
                view: "console",
                handoff_id: None,
                section: (self == Self::AppUpdate).then_some("app-update"),
                title: "z-pet Control Console",
                default_width: PET_CONSOLE_WINDOW_DEFAULT_WIDTH,
                default_height: PET_CONSOLE_WINDOW_DEFAULT_HEIGHT,
                min_width: PET_CONSOLE_WINDOW_MIN_WIDTH,
                min_height: PET_CONSOLE_WINDOW_MIN_HEIGHT,
                max_width: PET_CONSOLE_WINDOW_MAX_WIDTH,
                max_height: PET_CONSOLE_WINDOW_MAX_HEIGHT,
                center: true,
                resizable: true,
                decorations: !cfg!(target_os = "windows"),
                title_bar_overlay: true,
                hidden_title: true,
                traffic_light_x: 16.0,
                traffic_light_y: 18.0,
                transparent: false,
                shadow: true,
                focus: true,
                always_on_top: false,
                skip_taskbar: false,
            },
            // Quick input is a lightweight keyboard-first overlay: it must
            // never run the chat companion handoff, so the desktop pet stays
            // visible while the user types (ZP-2026-0076 Wave 2). The window is
            // transparent so the frontend renders a floating rounded card; the
            // native shadow is disabled because it would outline the whole
            // transparent rectangle instead of the card (ZP-2026-0076 视觉收尾).
            Self::QuickInput => ToolWindowConfig {
                label: PET_QUICK_INPUT_WINDOW_LABEL,
                view: "quick-input",
                handoff_id: None,
                section: None,
                title: "z-pet Quick Input",
                default_width: PET_QUICK_INPUT_WINDOW_DEFAULT_WIDTH,
                default_height: PET_QUICK_INPUT_WINDOW_DEFAULT_HEIGHT,
                min_width: PET_QUICK_INPUT_WINDOW_DEFAULT_WIDTH,
                min_height: PET_QUICK_INPUT_WINDOW_DEFAULT_HEIGHT,
                max_width: PET_QUICK_INPUT_WINDOW_DEFAULT_WIDTH,
                max_height: PET_QUICK_INPUT_WINDOW_DEFAULT_HEIGHT,
                center: true,
                resizable: false,
                decorations: false,
                title_bar_overlay: false,
                hidden_title: false,
                traffic_light_x: 0.0,
                traffic_light_y: 0.0,
                transparent: true,
                shadow: false,
                focus: true,
                always_on_top: true,
                skip_taskbar: true,
            },
        }
    }
}

pub(crate) fn init_visibility_state<R: Runtime>(manager: &impl Manager<R>) {
    manager.manage(PetVisibilityState::default());
    let app = manager.app_handle().clone();
    manager
        .app_handle()
        .listen("pet-console:navigation-ready", move |_| {
            let Some(window) = app.get_webview_window(PET_CONSOLE_WINDOW_LABEL) else {
                return;
            };
            let pending = app
                .state::<PetVisibilityState>()
                .console_navigation()
                .connected();
            if let Some(section) = pending {
                let _ = window.emit(
                    PET_CONSOLE_NAVIGATE_EVENT,
                    ConsoleNavigatePayload { section },
                );
            }
        });
    // Both the pet and the tray restore a minimized console through the native
    // window helper. No updater actions are exposed by this navigation event.
    let app = manager.app_handle().clone();
    manager
        .app_handle()
        .listen("pet-console:open-app-update", move |_| {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) = open_or_focus_tool_window(&app, ToolWindowKind::AppUpdate) {
                    eprintln!("Failed to open the application update panel: {error}");
                }
            });
        });
}

fn set_main_pet_always_on_top<R: Runtime>(manager: &impl Manager<R>, always_on_top: bool) {
    if let Some(main_window) = manager.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = main_window.set_always_on_top(always_on_top);
    }
}

// The pet is always-on-top by default; lower it while the console owns focus
// so WebView popovers can receive clicks in the overlapping area.
fn main_pet_always_on_top_for_console_event(label: &str, event: &WindowEvent) -> Option<bool> {
    if label != PET_CONSOLE_WINDOW_LABEL {
        return None;
    }

    match event {
        WindowEvent::Focused(true) => Some(false),
        WindowEvent::Focused(false) => Some(true),
        WindowEvent::Destroyed => Some(true),
        _ => None,
    }
}

pub(crate) fn handle_window_event<R: Runtime>(window: &tauri::Window<R>, event: &WindowEvent) {
    quick_input::handle_window_event(window, event);
    if matches!(
        window.label(),
        MAIN_WINDOW_LABEL | PET_QUICK_INPUT_WINDOW_LABEL
    ) && matches!(event, WindowEvent::Destroyed)
    {
        crate::commands::pet_interaction::interrupt_all(window.app_handle());
    }
    #[cfg(all(
    target_os = "macos",
    any(feature = "nsh-pet-host", feature = "idle-breathing-experiment")
))]
    if matches!(event, WindowEvent::Destroyed) {
        // 窗口销毁是 Tauri 层可见的 WebView 生命期终点（ZP-2026-0215）。
        crate::platform::trial_host::record_destroyed(window.label());
    }
    #[cfg(target_os = "windows")]
    if let WindowEvent::ScaleFactorChanged { scale_factor, .. } = event {
        if let Some(webview) = window.get_webview_window(window.label()) {
            super::windows_webview::apply_pet_canvas_scale(webview.as_ref(), *scale_factor);
        }
    }

    pet_overlay::handle_window_event(window, event);

    if let Some(always_on_top) = main_pet_always_on_top_for_console_event(window.label(), event) {
        set_main_pet_always_on_top(window.app_handle(), always_on_top);
    }

    chat_handoff::handle_window_event(window, event);
    if window.label() == PET_CONSOLE_WINDOW_LABEL && matches!(event, WindowEvent::Destroyed) {
        *window.state::<PetVisibilityState>().console_navigation() = ConsoleNavigation::default();
        refresh_shell_presence_menu(window.app_handle());
    }
}

pub(crate) fn set_pet_visibility_reason<R: Runtime>(
    manager: &impl Manager<R>,
    reason: PetVisibilityReason,
) {
    manager.state::<PetVisibilityState>().set_reason(reason);
    if reason != PetVisibilityReason::Visible {
        quick_input::cancel_if_interrupted(manager);
    }
    emit_pet_visibility_changed(manager, reason);
    refresh_shell_presence_menu(manager);
}

pub(crate) fn get_pet_visibility_reason<R: Runtime>(
    manager: &impl Manager<R>,
) -> PetVisibilityReason {
    manager.state::<PetVisibilityState>().get_reason()
}

pub(crate) fn is_pet_chat_window_open<R: Runtime>(manager: &impl Manager<R>) -> bool {
    manager
        .get_webview_window(PET_CHAT_WINDOW_LABEL)
        .is_some_and(|window| window.is_visible().unwrap_or(false))
}

pub(crate) fn resolve_pet_presence_snapshot(
    visibility_reason: PetVisibilityReason,
    main_window_visible: Option<bool>,
    chat_window_open: bool,
) -> PetPresenceSnapshot {
    let active_presence = if chat_window_open
        && (matches!(
            visibility_reason,
            PetVisibilityReason::HiddenByChatHandoff | PetVisibilityReason::HiddenByUser
        ) || main_window_visible == Some(false))
    {
        PetPresenceTarget::ChatDocked
    } else {
        PetPresenceTarget::Desktop
    };

    PetPresenceSnapshot {
        active_presence,
        visibility_reason,
        main_window_visible,
        chat_window_open,
        chat_presence_folded: active_presence == PetPresenceTarget::ChatDocked
            && visibility_reason == PetVisibilityReason::HiddenByUser,
    }
}

pub(crate) fn read_pet_presence_snapshot<R: Runtime>(
    manager: &impl Manager<R>,
) -> PetPresenceSnapshot {
    let main_window_visible = if nsh_pet_host_requested(manager) {
        #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
        {
            Some(crate::platform::nsh_pet_surface::is_visible())
        }
        #[cfg(not(all(target_os = "macos", feature = "nsh-pet-host")))]
        {
            None
        }
    } else {
        manager
            .get_webview_window(MAIN_WINDOW_LABEL)
            .map(|window| window.is_visible().unwrap_or(false))
    };

    resolve_pet_presence_snapshot(
        get_pet_visibility_reason(manager),
        main_window_visible,
        is_pet_chat_window_open(manager),
    )
}

pub(crate) fn dispatch_shell_presence_action<R: Runtime>(
    manager: &impl Manager<R>,
    action: ShellPresenceAction,
) -> Result<(), String> {
    match action {
        ShellPresenceAction::ShowPet => show_main_pet_window(manager),
        ShellPresenceAction::HidePet => hide_main_pet_window(manager),
        ShellPresenceAction::OpenChat => open_or_focus_tool_window(manager, ToolWindowKind::Chat),
        ShellPresenceAction::OpenConsole => {
            open_or_focus_tool_window(manager, ToolWindowKind::Console)
        }
        ShellPresenceAction::OpenAppUpdate => {
            open_or_focus_tool_window(manager, ToolWindowKind::AppUpdate)
        }
        ShellPresenceAction::Quit => {
            close_resize_editor_window(manager);
            manager.app_handle().exit(0);
            Ok(())
        }
    }
}

fn close_resize_editor_window<R: Runtime>(manager: &impl Manager<R>) {
    let Some(window) = manager.get_webview_window(PET_RESIZE_EDITOR_WINDOW_LABEL) else {
        return;
    };

    let _ = window.set_ignore_cursor_events(true);
    let _ = window.close();
}

/// 主桌宠窗口显隐切换时同步独立 DComp 原生窗口的可见性，
/// 避免托盘/快捷键只隐藏 WebView 而桌宠原生前端仍然可见。
/// DComp spike 未开启时（含非 Windows 平台）是空操作。
fn sync_native_dcomp_surface_with_pet_visibility(visible: bool) {
    if !crate::platform::native_pet_dcomp_surface::is_native_pet_dcomp_surface_open() {
        return;
    }

    let result = if visible {
        crate::platform::native_pet_dcomp_surface::show_native_pet_dcomp_surface_spike()
    } else {
        crate::platform::native_pet_dcomp_surface::hide_native_pet_dcomp_surface_spike()
    };
    if let Err(error) = result {
        crate::commands::diagnostics::append_native_diagnostic_event(
            "system-presence-dcomp-visibility",
            "warn",
            &error,
        );
    }
}

pub(crate) fn show_main_pet_window<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    if pet_overlay::is_requested_but_unavailable(manager) {
        return Err(
            "The pet overlay is unavailable. Restart with ZPET_PET_WINDOW_MODE=small-window to recover."
                .to_string(),
        );
    }
    let snapshot = read_pet_presence_snapshot(manager);
    if snapshot.active_presence == PetPresenceTarget::ChatDocked {
        if let Some(chat_window) = manager.get_webview_window(PET_CHAT_WINDOW_LABEL) {
            chat_handoff::emit_chat_presence_command(manager, &chat_window, "show")?;
            set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByChatHandoff);
            record_user_visibility_action(
                "show-chat-presence",
                PetVisibilityReason::HiddenByChatHandoff,
            );
            return Ok(());
        }
    }

    if nsh_pet_host_requested(manager) {
        #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
        crate::platform::nsh_pet_surface::show(manager.app_handle())?;
        set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
        record_user_visibility_action("show-pet", PetVisibilityReason::Visible);
        refresh_shell_presence_menu(manager);
        return Ok(());
    }

    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
        sync_native_dcomp_surface_with_pet_visibility(true);
        record_user_visibility_action("show-pet", PetVisibilityReason::Visible);
        return Ok(());
    };

    release_pet_overlay_input(manager)?;
    show_and_focus_webview_window(manager, &window)?;
    let _ = window.set_always_on_top(true);
    set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
    sync_native_dcomp_surface_with_pet_visibility(true);
    record_user_visibility_action("show-pet", PetVisibilityReason::Visible);
    Ok(())
}

pub(crate) fn hide_main_pet_window<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    crate::commands::pet_interaction::interrupt_all(manager.app_handle());
    let snapshot = read_pet_presence_snapshot(manager);

    if snapshot.active_presence == PetPresenceTarget::ChatDocked {
        if let Some(chat_window) = manager.get_webview_window(PET_CHAT_WINDOW_LABEL) {
            chat_handoff::emit_chat_presence_command(manager, &chat_window, "hide")?;
            set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
            record_user_visibility_action("hide-chat-presence", PetVisibilityReason::HiddenByUser);
            return Ok(());
        }
    }

    if nsh_pet_host_requested(manager) {
        #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
        crate::platform::nsh_pet_surface::hide(manager.app_handle())?;
        set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
        record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);
        refresh_shell_presence_menu(manager);
        return Ok(());
    }

    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
        sync_native_dcomp_surface_with_pet_visibility(false);
        record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);
        return Ok(());
    };

    release_pet_overlay_input(manager)?;
    window.hide().map_err(|error| error.to_string())?;
    set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
    sync_native_dcomp_surface_with_pet_visibility(false);
    record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);
    Ok(())
}

fn emit_pet_visibility_changed<R: Runtime>(manager: &impl Manager<R>, reason: PetVisibilityReason) {
    let payload = PetVisibilityChangedPayload {
        reason,
        visible: reason == PetVisibilityReason::Visible,
    };

    if let Err(error) = manager
        .app_handle()
        .emit(PET_VISIBILITY_CHANGED_EVENT, payload)
    {
        crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
            "system-presence-visibility-event",
            "warn",
            "failed to emit pet visibility changed event",
            Some(&error.to_string()),
            None,
        );
    }
}

pub(crate) fn mark_main_pet_hidden_by_chat_handoff<R: Runtime>(manager: &impl Manager<R>) {
    set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByChatHandoff);
}

pub(crate) fn clear_chat_handoff_visibility_reason<R: Runtime>(manager: &impl Manager<R>) {
    if get_pet_visibility_reason(manager) == PetVisibilityReason::HiddenByChatHandoff {
        set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
    }
}

/// ZP-2026-0076 Wave 2: the global quick input entry focuses the full chat
/// composer when the chat window is already open (single input focus),
/// otherwise it opens or focuses the lightweight quick input overlay. It
/// never runs the chat companion handoff, so the desktop pet stays visible.
pub(crate) fn open_quick_input_surface<R: Runtime>(
    manager: &impl Manager<R>,
) -> Result<(), String> {
    quick_input::open_normal(manager)
}

pub(crate) fn open_or_focus_tool_window<R: Runtime>(
    manager: &impl Manager<R>,
    kind: ToolWindowKind,
) -> Result<(), String> {
    if matches!(kind, ToolWindowKind::Chat) {
        crate::commands::pet_interaction::interrupt_all(manager.app_handle());
    }
    let config = kind.config();
    // 所有工具窗（聊天、控制台、快捷输入）的请求都经过这里：在此记录请求时刻的 WebView 数。
    #[cfg(all(
    target_os = "macos",
    any(feature = "nsh-pet-host", feature = "idle-breathing-experiment")
))]
    crate::platform::trial_host::note_tool_window_request(manager);

    let is_console = config.label == PET_CONSOLE_WINDOW_LABEL;
    if let Some(window) = manager.get_webview_window(config.label) {
        if let Some(handoff_id) = config.handoff_id.as_deref() {
            if chat_handoff::request_retained_window(manager, &window, handoff_id)? {
                return Ok(());
            }
        }
        if is_console {
            set_main_pet_always_on_top(manager, false);
        }
        if let Err(error) = show_and_focus_webview_window(manager, &window) {
            if is_console {
                set_main_pet_always_on_top(manager, true);
            }
            return Err(error);
        }
        let section = config.section.and_then(|section| {
            manager
                .state::<PetVisibilityState>()
                .console_navigation()
                .request(section)
        });
        if let Some(section) = section {
            window
                .emit(
                    PET_CONSOLE_NAVIGATE_EVENT,
                    ConsoleNavigatePayload { section },
                )
                .map_err(|error| error.to_string())?;
        }
        refresh_shell_presence_menu(manager);
        return Ok(());
    }

    if let Some(handoff_id) = config.handoff_id.as_deref() {
        chat_handoff::register_native_chat_handoff(manager, handoff_id, false);
    }

    let window = match build_tool_window(manager, &config).build() {
        Ok(window) => window,
        Err(error) => {
            if let Some(handoff_id) = config.handoff_id.as_deref() {
                chat_handoff::clear_native_chat_handoff(manager, Some(handoff_id));
            }
            return Err(error.to_string());
        }
    };
    if is_console {
        set_main_pet_always_on_top(manager, false);
    }
    if let Err(error) = show_and_focus_webview_window(manager, &window) {
        if is_console {
            set_main_pet_always_on_top(manager, true);
        }
        return Err(error);
    }
    refresh_shell_presence_menu(manager);
    Ok(())
}

fn show_and_focus_webview_window<R: Runtime>(
    manager: &impl Manager<R>,
    window: &tauri::WebviewWindow<R>,
) -> Result<(), String> {
    crate::platform::macos::activate_native_app(manager.app_handle().clone())?;
    if window.is_minimized().unwrap_or(false) {
        window.unminimize().map_err(|error| error.to_string())?;
    }
    window.show().map_err(|error| error.to_string())?;
    if window.label() == PET_CHAT_WINDOW_LABEL {
        chat_handoff::update_chat_window_visibility(manager, false);
    } else if window.label() == PET_QUICK_INPUT_WINDOW_LABEL {
        crate::commands::pet_interaction::interrupt_all(manager.app_handle());
    }
    window.set_focus().map_err(|error| error.to_string())
}

#[derive(Clone, Serialize)]
struct ConsoleNavigatePayload<'a> {
    section: &'a str,
}

fn tool_window_url(config: &ToolWindowConfig) -> WebviewUrl {
    let mut query = format!("?view={}", config.view);
    if let Some(handoff_id) = config.handoff_id.as_deref() {
        query.push('&');
        query.push_str(PET_CHAT_HANDOFF_ID_QUERY_KEY);
        query.push('=');
        query.push_str(handoff_id);
    }
    if let Some(section) = config.section {
        query.push_str("&section=");
        query.push_str(section);
    }
    WebviewUrl::App(format!("index.html{query}").into())
}

fn refresh_shell_presence_menu<R: Runtime>(manager: &impl Manager<R>) {
    if let Err(error) = crate::platform::tray::refresh_system_presence_tray_menu(manager) {
        crate::commands::diagnostics::append_native_diagnostic_event(
            "system-presence-menu-refresh",
            "warn",
            &error.to_string(),
        );
    }
}

fn visibility_reason_label(reason: PetVisibilityReason) -> &'static str {
    match reason {
        PetVisibilityReason::Visible => "visible",
        PetVisibilityReason::HiddenByUser => "hidden-by-user",
        PetVisibilityReason::HiddenByChatHandoff => "hidden-by-chat-handoff",
    }
}

fn record_user_visibility_action(action: &str, reason: PetVisibilityReason) {
    let reason_label = visibility_reason_label(reason);

    crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
        "system-presence-visibility",
        "info",
        "user visibility action",
        Some(reason_label),
        Some(json!({
            "action": action,
            "reason": reason_label,
        })),
    );
}

fn build_tool_window<'a, R: Runtime, M: Manager<R>>(
    manager: &'a M,
    config: &ToolWindowConfig,
) -> WebviewWindowBuilder<'a, R, M> {
    // Tauri 默认启用的原生 drag-drop handler 会接管 WebView 的整段拖放会话（其回调无条件返回
    // true，wry 因此不再回退到 WKWebView / WebView2 的原生处理），页内 HTML5 拖放只剩下
    // dragstart 而收不到 drop，模型池排序等交互在桌面壳里失效。前端不消费 tauri://drag-*
    // 事件，外部文件拖入改由 `src/shell/external-file-drop-guard.ts` 兜底；主窗口的同一事实
    // 写在 `tauri.conf.json` 的 `dragDropEnabled: false`，两处必须同时保持。
    let builder = WebviewWindowBuilder::new(manager, config.label, tool_window_url(config))
        .title(config.title)
        .inner_size(config.default_width as f64, config.default_height as f64)
        .min_inner_size(config.min_width as f64, config.min_height as f64)
        .center()
        .resizable(config.resizable)
        .decorations(config.decorations)
        .transparent(config.transparent)
        .shadow(config.shadow)
        .always_on_top(config.always_on_top)
        .skip_taskbar(config.skip_taskbar)
        .focused(config.focus)
        .disable_drag_drop_handler();

    let builder = if config.label == PET_CHAT_WINDOW_LABEL {
        builder.background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
    } else {
        builder
    };

    // Windows custom chrome keeps the native resize, maximize and Snap paths.
    // The compact launch size must not cap a maximized/snapped tool window;
    // the frontend window helpers likewise set no maximum size constraint.
    let builder = if uses_tool_window_max_size(config) {
        builder.max_inner_size(config.max_width as f64, config.max_height as f64)
    } else {
        builder
    };

    let builder = apply_platform_tool_window_style(builder, config);
    // 隔离实例的 WebView 数据按 identifier 分库（见 `profile::webview_data_store_identifier`）。
    match crate::profile::isolated_webview_data_store(&manager.config().identifier) {
        Some(store) => builder.data_store_identifier(store),
        None => builder,
    }
}

/// `create: false` 的配置窗口由壳层在这里建立：窗口属性仍以 `tauri.conf.json` 为事实来源，
/// 但未打包时 WebView 数据按可执行文件名存放，非默认 identifier 的实例需要按 identifier
/// 分库，这个运行时值写不进配置。必须在其余 setup 逻辑之前调用，后续逻辑按标签取窗口。
pub(crate) fn create_deferred_windows<R: Runtime, M: Manager<R>>(manager: &M) -> tauri::Result<()> {
    let config = manager.config();
    let store = crate::profile::isolated_webview_data_store(&config.identifier);
    let deferred: Vec<tauri::utils::config::WindowConfig> = config
        .app
        .windows
        .iter()
        .filter(|window| !window.create)
        .cloned()
        .collect();
    for window in &deferred {
        if window.label == MAIN_WINDOW_LABEL && nsh_pet_host_requested(manager) {
            continue;
        }
        let builder = match store {
            Some(store) => {
                WebviewWindowBuilder::from_config(manager, window)?.data_store_identifier(store)
            }
            None => WebviewWindowBuilder::from_config(manager, window)?,
        };
        let builder = prepare_deferred_main_window(manager, window, builder);
        #[cfg(all(target_os = "macos", feature = "idle-breathing-experiment"))]
        let builder = if window.label == MAIN_WINDOW_LABEL {
            configure_idle_breathing_experiment(manager, builder)
        } else {
            builder
        };
        builder.build()?;
    }
    Ok(())
}

#[cfg(all(target_os = "macos", feature = "idle-breathing-experiment"))]
fn configure_idle_breathing_experiment<'a, R: Runtime, M: Manager<R>>(
    manager: &'a M,
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    if !is_idle_breathing_experiment_identifier(&manager.config().identifier) {
        return builder;
    }
    let Ok(mode) = std::env::var("ZPET_IDLE_BREATHING_MODE") else {
        return builder;
    };
    if !matches!(mode.as_str(), "raf" | "raf30" | "waapi" | "frozen") {
        return builder;
    }
    let sample_ms = std::env::var("ZPET_IDLE_BREATHING_SAMPLE_MS")
        .ok()
        .and_then(|value| value.parse::<u32>().ok())
        .filter(|ms| (1_000..=300_000).contains(ms));
    manager
        .app_handle()
        .listen("idle-breathing-experiment-sample", |event| {
            println!("ZPET_IDLE_BREATHING {}", event.payload());
            let _ = std::io::Write::flush(&mut std::io::stdout());
        });
    let target_fps = std::env::var("ZPET_IDLE_BREATHING_FPS")
        .ok()
        .and_then(|value| value.parse::<u32>().ok())
        .filter(|fps| matches!(fps, 30 | 60))
        .or_else(|| (mode == "raf30").then_some(30));
    let settings = json!({ "mode": mode, "sampleMs": sample_ms, "targetFps": target_fps });
    builder.initialization_script(format!(
        "window.__zpetIdleBreathingExperiment = {settings};"
    ))
}

const ZP0213_WEBVIEW_EXPERIMENT_IDENTIFIER: &str = "com.qzq.zpet.zp0213.webview";
const IDLE_BREATHING_EXPERIMENT_IDENTIFIER: &str = "com.qzq.zpet.idle-breathing-experiment";

fn is_idle_breathing_experiment_identifier(identifier: &str) -> bool {
    identifier == IDLE_BREATHING_EXPERIMENT_IDENTIFIER
        || identifier == ZP0213_WEBVIEW_EXPERIMENT_IDENTIFIER
}

#[cfg(all(target_os = "macos", feature = "idle-breathing-experiment"))]
pub(crate) fn spawn_idle_breathing_host_control<R: Runtime>(app: &tauri::AppHandle<R>) {
    use std::io::BufRead;

    if !is_idle_breathing_experiment_identifier(&app.config().identifier)
        || std::env::var("ZPET_IDLE_BREATHING_HOST_CONTROL").as_deref() != Ok("1")
        || std::env::var_os("ZPET_IDLE_BREATHING_SAMPLE_MS").is_some()
    {
        return;
    }

    let app = app.clone();
    let worker = std::thread::Builder::new()
        .name("idle-breathing-host-control".into())
        .spawn(move || {
            for line in std::io::stdin().lock().lines() {
                let line = match line {
                    Ok(line) => line,
                    Err(error) => {
                        eprintln!("Idle breathing host control stdin failed: {error}");
                        break;
                    }
                };
                let action = match line.as_str() {
                    "hide" => ShellPresenceAction::HidePet,
                    "show" => ShellPresenceAction::ShowPet,
                    _ => {
                        eprintln!("Idle breathing host control expected hide or show");
                        continue;
                    }
                };
                let handle = app.clone();
                if let Err(error) = app.run_on_main_thread(move || {
                    if let Err(error) = dispatch_shell_presence_action(&handle, action) {
                        eprintln!("Idle breathing host control action failed: {error}");
                    }
                }) {
                    eprintln!("Idle breathing host control dispatch failed: {error}");
                    break;
                }
            }
        });
    if let Err(error) = worker {
        eprintln!("Idle breathing host control thread failed: {error}");
    }
}

fn uses_tool_window_max_size(config: &ToolWindowConfig) -> bool {
    !cfg!(target_os = "windows") || !config.resizable
}

#[cfg(target_os = "macos")]
fn apply_platform_tool_window_style<'a, R: Runtime, M: Manager<R>>(
    mut builder: WebviewWindowBuilder<'a, R, M>,
    config: &ToolWindowConfig,
) -> WebviewWindowBuilder<'a, R, M> {
    builder = builder
        .hidden_title(config.hidden_title)
        .traffic_light_position(tauri::LogicalPosition::new(
            config.traffic_light_x,
            config.traffic_light_y,
        ));

    if config.title_bar_overlay {
        builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay);
    }

    builder
}

#[cfg(not(target_os = "macos"))]
fn apply_platform_tool_window_style<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
    _config: &ToolWindowConfig,
) -> WebviewWindowBuilder<'a, R, M> {
    builder
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::diagnostics::{
        diagnostics_list_recent_buffer_events, lock_diagnostic_tests,
    };

    #[test]
    fn chat_window_config_matches_frontend_helper_contract() {
        let config = ToolWindowKind::Chat.config();

        assert_eq!(config.label, "pet-chat");
        assert_eq!(config.view, "chat");
        assert!(config
            .handoff_id
            .as_deref()
            .is_some_and(|handoff_id| handoff_id.starts_with("tray-chat-handoff-")));
        assert_eq!(config.section, None);
        assert_eq!(config.title, "z-pet Chat");
        assert_eq!(config.default_width, 1040);
        assert_eq!(config.default_height, 640);
        assert_eq!(config.min_width, 760);
        assert_eq!(config.min_height, 560);
        assert_eq!(config.max_width, 1080);
        assert_eq!(config.max_height, 780);
        assert!(config.center);
        assert!(config.resizable);
        assert_eq!(config.decorations, !cfg!(target_os = "windows"));
        assert!(config.title_bar_overlay);
        assert!(config.hidden_title);
        assert_eq!(config.traffic_light_x, 16.0);
        assert_eq!(config.traffic_light_y, 18.0);
        assert!(!config.transparent);
        assert!(config.shadow);
        assert!(config.focus);
        assert_eq!(
            uses_tool_window_max_size(&config),
            !cfg!(target_os = "windows")
        );
    }

    #[test]
    fn console_window_config_matches_frontend_helper_contract() {
        let config = ToolWindowKind::Console.config();

        assert_eq!(config.label, "pet-console");
        assert_eq!(config.view, "console");
        assert_eq!(config.handoff_id, None);
        assert_eq!(config.section, None);
        assert_eq!(config.title, "z-pet Control Console");
        assert_eq!(config.default_width, 1180);
        assert_eq!(config.default_height, 720);
        assert_eq!(config.min_width, 960);
        assert_eq!(config.min_height, 600);
        assert_eq!(config.max_width, 1280);
        assert_eq!(config.max_height, 860);
        assert!(config.center);
        assert!(config.resizable);
        assert_eq!(config.decorations, !cfg!(target_os = "windows"));
        assert!(config.title_bar_overlay);
        assert!(config.hidden_title);
        assert_eq!(config.traffic_light_x, 16.0);
        assert_eq!(config.traffic_light_y, 18.0);
        assert!(!config.transparent);
        assert!(config.shadow);
        assert!(config.focus);
        assert!(!config.always_on_top);
        assert!(!config.skip_taskbar);
        assert_eq!(
            uses_tool_window_max_size(&config),
            !cfg!(target_os = "windows")
        );
    }

    #[test]
    fn console_layer_events_lower_and_restore_the_main_pet() {
        assert_eq!(
            main_pet_always_on_top_for_console_event(
                PET_CONSOLE_WINDOW_LABEL,
                &WindowEvent::Focused(true),
            ),
            Some(false)
        );
        assert_eq!(
            main_pet_always_on_top_for_console_event(
                PET_CONSOLE_WINDOW_LABEL,
                &WindowEvent::Destroyed,
            ),
            Some(true)
        );
        assert_eq!(
            main_pet_always_on_top_for_console_event(
                PET_CONSOLE_WINDOW_LABEL,
                &WindowEvent::Focused(false),
            ),
            Some(true)
        );
        assert_eq!(
            main_pet_always_on_top_for_console_event(
                PET_CHAT_WINDOW_LABEL,
                &WindowEvent::Focused(true),
            ),
            None
        );
    }

    #[test]
    fn quick_input_window_config_matches_frontend_helper_contract() {
        let config = ToolWindowKind::QuickInput.config();

        assert_eq!(config.label, "pet-quick-input");
        assert_eq!(config.view, "quick-input");
        assert_eq!(config.handoff_id, None);
        assert_eq!(config.section, None);
        assert_eq!(config.title, "z-pet Quick Input");
        assert_eq!(config.default_width, 480);
        assert_eq!(config.default_height, 200);
        assert_eq!(config.min_width, 480);
        assert_eq!(config.min_height, 200);
        assert_eq!(config.max_width, 480);
        assert_eq!(config.max_height, 200);
        assert!(config.center);
        assert!(!config.resizable);
        assert!(!config.decorations);
        assert!(!config.title_bar_overlay);
        assert!(config.transparent);
        assert!(!config.shadow);
        assert!(config.focus);
        assert!(uses_tool_window_max_size(&config));
        assert!(config.always_on_top);
        assert!(config.skip_taskbar);
    }

    #[test]
    fn quick_input_tool_window_url_uses_quick_input_view_query() {
        let config = ToolWindowKind::QuickInput.config();

        assert_eq!(
            tool_window_url(&config),
            WebviewUrl::App("index.html?view=quick-input".into()),
        );
    }

    #[test]
    fn user_visibility_actions_record_low_sensitivity_diagnostics() {
        let _guard = lock_diagnostic_tests();

        record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);

        let event = diagnostics_list_recent_buffer_events(Some(1))
            .pop()
            .expect("visibility action should record a diagnostic event");
        let serialized = serde_json::to_string(&event).expect("event should serialize");

        assert_eq!(event.source, "tauri");
        assert_eq!(event.category, "system-presence-visibility");
        assert_eq!(event.severity, "info");
        assert_eq!(event.message, "user visibility action");
        assert_eq!(event.reason.as_deref(), Some("hidden-by-user"));
        assert!(serialized.contains("\"action\":\"hide-pet\""));
        assert!(serialized.contains("\"reason\":\"hidden-by-user\""));
    }

    #[test]
    fn chat_tool_window_url_includes_handoff_id() {
        let mut config = ToolWindowKind::Chat.config();
        config.handoff_id = Some("handoff-test".to_string());

        assert_eq!(
            tool_window_url(&config),
            WebviewUrl::App("index.html?view=chat&handoffId=handoff-test".into()),
        );
    }

    #[test]
    fn console_defers_the_update_panel_until_navigation_is_listening() {
        let mut navigation = ConsoleNavigation::default();
        assert_eq!(navigation.request("app-update"), None);
        assert_eq!(navigation.request("app-update"), None);
        assert_eq!(navigation.connected(), Some("app-update"));
        assert_eq!(navigation.connected(), None);
        assert_eq!(navigation.request("app-update"), Some("app-update"));
    }

    #[test]
    fn console_tool_window_url_uses_console_view_query() {
        let config = ToolWindowKind::Console.config();

        assert_eq!(
            tool_window_url(&config),
            WebviewUrl::App("index.html?view=console".into()),
        );
    }

    #[test]
    fn app_update_targets_the_same_console_for_creation_and_navigation() {
        let config = ToolWindowKind::AppUpdate.config();
        assert_eq!(config.label, PET_CONSOLE_WINDOW_LABEL);
        assert_eq!(config.section, Some("app-update"));
        assert_eq!(
            tool_window_url(&config),
            WebviewUrl::App("index.html?view=console&section=app-update".into()),
        );
    }

    #[test]
    fn presence_snapshot_promotes_chat_handoff_to_active_presence() {
        assert_eq!(
            resolve_pet_presence_snapshot(
                PetVisibilityReason::HiddenByChatHandoff,
                Some(false),
                true,
            ),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::ChatDocked,
                visibility_reason: PetVisibilityReason::HiddenByChatHandoff,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: false,
            },
        );
    }

    #[test]
    fn presence_snapshot_treats_open_chat_with_hidden_main_as_chat_docked() {
        assert_eq!(
            resolve_pet_presence_snapshot(PetVisibilityReason::Visible, Some(false), true,),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::ChatDocked,
                visibility_reason: PetVisibilityReason::Visible,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: false,
            },
        );
    }

    #[test]
    fn presence_snapshot_marks_user_hidden_chat_as_folded() {
        assert_eq!(
            resolve_pet_presence_snapshot(PetVisibilityReason::HiddenByUser, Some(false), true,),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::ChatDocked,
                visibility_reason: PetVisibilityReason::HiddenByUser,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: true,
            },
        );
    }

    #[test]
    fn presence_snapshot_keeps_desktop_active_without_chat() {
        assert_eq!(
            resolve_pet_presence_snapshot(PetVisibilityReason::HiddenByUser, Some(false), false,),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::Desktop,
                visibility_reason: PetVisibilityReason::HiddenByUser,
                main_window_visible: Some(false),
                chat_window_open: false,
                chat_presence_folded: false,
            },
        );
    }
}
