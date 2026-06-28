use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Mutex;
use tauri::{
    Emitter, EventId, Listener, Manager, Runtime, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

const MAIN_WINDOW_LABEL: &str = "main";
const PET_CHAT_WINDOW_LABEL: &str = "pet-chat";
const PET_CONSOLE_WINDOW_LABEL: &str = "pet-console";
const PET_RESIZE_EDITOR_WINDOW_LABEL: &str = "pet-resize-editor";
const PET_CONSOLE_NAVIGATE_EVENT: &str = "pet-console:navigate-section";
const PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT: &str = "z-pet://chat/companion-stage-requested";
const PET_CHAT_COMPANION_STAGE_READY_EVENT: &str = "z-pet://chat/companion-stage-ready";
const PET_CHAT_COMPANION_STAGE_FAILED_EVENT: &str = "z-pet://chat/companion-stage-failed";
const PET_CHAT_COMPANION_STAGE_CLOSING_EVENT: &str = "z-pet://chat/companion-stage-closing";
const PET_CHAT_HANDOFF_ID_QUERY_KEY: &str = "handoffId";
const PET_PRESENCE_COMMAND_EVENT: &str = "z-pet://presence/command";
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
    pub(crate) native_desktop_renderer_visible: bool,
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
    native_desktop_renderer_visible: Mutex<bool>,
}

impl PetVisibilityState {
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

    pub(crate) fn is_native_desktop_renderer_visible(&self) -> bool {
        *self
            .native_desktop_renderer_visible
            .lock()
            .expect("native desktop renderer visibility lock should not be poisoned")
    }

    pub(crate) fn set_native_desktop_renderer_visible(&self, visible: bool) {
        *self
            .native_desktop_renderer_visible
            .lock()
            .expect("native desktop renderer visibility lock should not be poisoned") = visible;
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ShellPresenceAction {
    ShowPet,
    HidePet,
    OpenChat,
    OpenConsole,
    Quit,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ToolWindowKind {
    Chat,
    Console,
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
    pub(crate) focus: bool,
}

impl ToolWindowKind {
    pub(crate) fn config(self) -> ToolWindowConfig {
        match self {
            Self::Chat => ToolWindowConfig {
                label: PET_CHAT_WINDOW_LABEL,
                view: "chat",
                handoff_id: Some(create_chat_handoff_id()),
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
                decorations: true,
                title_bar_overlay: true,
                hidden_title: true,
                traffic_light_x: 16.0,
                traffic_light_y: 18.0,
                transparent: false,
                focus: true,
            },
            Self::Console => ToolWindowConfig {
                label: PET_CONSOLE_WINDOW_LABEL,
                view: "console",
                handoff_id: None,
                section: None,
                title: "z-pet Control Console",
                default_width: PET_CONSOLE_WINDOW_DEFAULT_WIDTH,
                default_height: PET_CONSOLE_WINDOW_DEFAULT_HEIGHT,
                min_width: PET_CONSOLE_WINDOW_MIN_WIDTH,
                min_height: PET_CONSOLE_WINDOW_MIN_HEIGHT,
                max_width: PET_CONSOLE_WINDOW_MAX_WIDTH,
                max_height: PET_CONSOLE_WINDOW_MAX_HEIGHT,
                center: true,
                resizable: true,
                decorations: true,
                title_bar_overlay: true,
                hidden_title: true,
                traffic_light_x: 16.0,
                traffic_light_y: 18.0,
                transparent: false,
                focus: true,
            },
        }
    }
}

pub(crate) fn init_visibility_state<R: Runtime>(manager: &impl Manager<R>) {
    manager.manage(PetVisibilityState::default());
}

pub(crate) fn handle_window_event<R: Runtime>(window: &tauri::Window<R>, event: &WindowEvent) {
    if matches!(
        window.label(),
        PET_CHAT_WINDOW_LABEL | PET_CONSOLE_WINDOW_LABEL
    ) && matches!(event, WindowEvent::Destroyed)
    {
        refresh_shell_presence_menu(window.app_handle());
    }
}

pub(crate) fn set_pet_visibility_reason<R: Runtime>(
    manager: &impl Manager<R>,
    reason: PetVisibilityReason,
) {
    if reason != PetVisibilityReason::Visible {
        set_native_desktop_renderer_visible(manager, false);
    }
    manager.state::<PetVisibilityState>().set_reason(reason);
    emit_pet_visibility_changed(manager, reason);
    refresh_shell_presence_menu(manager);
}

pub(crate) fn get_pet_visibility_reason<R: Runtime>(
    manager: &impl Manager<R>,
) -> PetVisibilityReason {
    manager.state::<PetVisibilityState>().get_reason()
}

pub(crate) fn set_native_desktop_renderer_visible<R: Runtime>(
    manager: &impl Manager<R>,
    visible: bool,
) {
    manager
        .state::<PetVisibilityState>()
        .set_native_desktop_renderer_visible(visible);
    refresh_shell_presence_menu(manager);
}

pub(crate) fn is_native_desktop_renderer_visible<R: Runtime>(
    manager: &impl Manager<R>,
) -> bool {
    manager
        .state::<PetVisibilityState>()
        .is_native_desktop_renderer_visible()
}

pub(crate) fn is_pet_chat_window_open<R: Runtime>(manager: &impl Manager<R>) -> bool {
    manager.get_webview_window(PET_CHAT_WINDOW_LABEL).is_some()
}

pub(crate) fn resolve_pet_presence_snapshot(
    visibility_reason: PetVisibilityReason,
    main_window_visible: Option<bool>,
    chat_window_open: bool,
    native_desktop_renderer_visible: bool,
) -> PetPresenceSnapshot {
    let active_presence = if native_desktop_renderer_visible {
        PetPresenceTarget::Desktop
    } else if chat_window_open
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
        native_desktop_renderer_visible,
    }
}

pub(crate) fn read_pet_presence_snapshot<R: Runtime>(
    manager: &impl Manager<R>,
) -> PetPresenceSnapshot {
    let main_window_visible = manager
        .get_webview_window(MAIN_WINDOW_LABEL)
        .map(|window| window.is_visible().unwrap_or(false));

    resolve_pet_presence_snapshot(
        get_pet_visibility_reason(manager),
        main_window_visible,
        is_pet_chat_window_open(manager),
        is_native_desktop_renderer_visible(manager),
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

pub(crate) fn show_main_pet_window<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    let snapshot = read_pet_presence_snapshot(manager);
    if snapshot.active_presence == PetPresenceTarget::ChatDocked {
        if let Some(chat_window) = manager.get_webview_window(PET_CHAT_WINDOW_LABEL) {
            emit_chat_presence_command(manager, &chat_window, "show")?;
            set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByChatHandoff);
            record_user_visibility_action(
                "show-chat-presence",
                PetVisibilityReason::HiddenByChatHandoff,
            );
            return Ok(());
        }
    }

    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
        record_user_visibility_action("show-pet", PetVisibilityReason::Visible);
        return Ok(());
    };

    show_and_focus_webview_window(manager, &window)?;
    let _ = window.set_always_on_top(true);
    set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
    record_user_visibility_action("show-pet", PetVisibilityReason::Visible);
    Ok(())
}

pub(crate) fn hide_main_pet_window<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    let snapshot = read_pet_presence_snapshot(manager);
    if snapshot.native_desktop_renderer_visible {
        if let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) {
            emit_desktop_presence_command(manager, &window, "hide")?;
        }
        set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
        record_user_visibility_action("hide-native-pet", PetVisibilityReason::HiddenByUser);
        return Ok(());
    }

    if snapshot.active_presence == PetPresenceTarget::ChatDocked {
        if let Some(chat_window) = manager.get_webview_window(PET_CHAT_WINDOW_LABEL) {
            emit_chat_presence_command(manager, &chat_window, "hide")?;
            set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
            record_user_visibility_action(
                "hide-chat-presence",
                PetVisibilityReason::HiddenByUser,
            );
            return Ok(());
        }
    }

    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
        record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);
        return Ok(());
    };

    window.hide().map_err(|error| error.to_string())?;
    set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
    record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);
    Ok(())
}

fn emit_desktop_presence_command<R: Runtime>(
    manager: &impl Manager<R>,
    window: &tauri::WebviewWindow<R>,
    command: &str,
) -> Result<(), String> {
    window
        .emit(
            PET_PRESENCE_COMMAND_EVENT,
            json!({
                "command": command,
                "targetPresence": "desktop",
                "source": "system-presence",
                "reason": "native-desktop-renderer",
            }),
        )
        .map_err(|error| error.to_string())?;
    refresh_shell_presence_menu(manager);
    Ok(())
}

fn emit_chat_presence_command<R: Runtime>(
    manager: &impl Manager<R>,
    chat_window: &tauri::WebviewWindow<R>,
    command: &'static str,
) -> Result<(), String> {
    show_and_focus_webview_window(manager, chat_window)?;
    chat_window
        .emit(
            PET_PRESENCE_COMMAND_EVENT,
            ChatPresenceCommandPayload {
                command,
                target_presence: "chatDocked",
                source: "system-presence",
                reason: "system-presence-menu",
            },
        )
        .map_err(|error| error.to_string())
}

fn emit_pet_visibility_changed<R: Runtime>(manager: &impl Manager<R>, reason: PetVisibilityReason) {
    let payload = PetVisibilityChangedPayload {
        reason,
        visible: reason == PetVisibilityReason::Visible,
    };

    if let Err(error) = manager.app_handle().emit(PET_VISIBILITY_CHANGED_EVENT, payload) {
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

pub(crate) fn open_or_focus_tool_window<R: Runtime>(
    manager: &impl Manager<R>,
    kind: ToolWindowKind,
) -> Result<(), String> {
    let config = kind.config();

    if let Some(window) = manager.get_webview_window(config.label) {
        if let Some(handoff_id) = config.handoff_id.as_deref() {
            let handle = manager.app_handle().clone();
            let listener_ids = register_native_chat_handoff(manager, handoff_id);
            register_native_chat_window_destroyed_recovery(
                manager,
                handoff_id,
                &window,
                listener_ids.clone(),
            );
            if let Err(error) = window.emit(
                PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT,
                ChatHandoffRequestPayload::new(handoff_id),
            ) {
                cleanup_native_chat_handoff_listeners_from_arc(&handle, &listener_ids);
                return Err(error.to_string());
            }
        }
        if let Some(section) = config.section {
            window
                .emit(
                    PET_CONSOLE_NAVIGATE_EVENT,
                    ConsoleNavigatePayload { section },
                )
                .map_err(|error| error.to_string())?;
        }
        show_and_focus_webview_window(manager, &window)?;
        refresh_shell_presence_menu(manager);
        return Ok(());
    }

    let handoff_listener_ids = config
        .handoff_id
        .as_deref()
        .map(|handoff_id| register_native_chat_handoff(manager, handoff_id));

    let window = match build_tool_window(manager, &config).build() {
        Ok(window) => window,
        Err(error) => {
            if let Some(listener_ids) = &handoff_listener_ids {
                cleanup_native_chat_handoff_listeners_from_arc(manager.app_handle(), listener_ids);
            }
            return Err(error.to_string());
        }
    };
    if let (Some(handoff_id), Some(listener_ids)) =
        (config.handoff_id.as_deref(), handoff_listener_ids)
    {
        register_native_chat_window_destroyed_recovery(manager, handoff_id, &window, listener_ids);
    }
    show_and_focus_webview_window(manager, &window)?;
    refresh_shell_presence_menu(manager);
    Ok(())
}

fn show_and_focus_webview_window<R: Runtime>(
    manager: &impl Manager<R>,
    window: &tauri::WebviewWindow<R>,
) -> Result<(), String> {
    crate::platform::macos::activate_native_app(manager.app_handle().clone())?;
    window.show().map_err(|error| error.to_string())?;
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

fn create_chat_handoff_id() -> String {
    format!(
        "tray-chat-handoff-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or_default()
    )
}

#[derive(Clone, Deserialize)]
struct ChatHandoffEventPayload {
    #[serde(rename = "handoffId")]
    handoff_id: String,
    reason: Option<String>,
}

#[derive(Clone, Serialize)]
struct ChatHandoffRequestPayload<'a> {
    #[serde(rename = "handoffId")]
    handoff_id: &'a str,
    #[serde(rename = "sourceWindow")]
    source_window: &'static str,
    #[serde(rename = "targetWindow")]
    target_window: &'static str,
    #[serde(rename = "createdAt")]
    created_at: String,
}

#[derive(Clone, Serialize)]
struct ChatPresenceCommandPayload {
    command: &'static str,
    #[serde(rename = "targetPresence")]
    target_presence: &'static str,
    source: &'static str,
    reason: &'static str,
}

impl<'a> ChatHandoffRequestPayload<'a> {
    fn new(handoff_id: &'a str) -> Self {
        Self {
            handoff_id,
            source_window: MAIN_WINDOW_LABEL,
            target_window: PET_CHAT_WINDOW_LABEL,
            created_at: current_unix_millis_label(),
        }
    }
}

fn current_unix_millis_label() -> String {
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default();

    format!("unix-ms:{millis}")
}

fn parse_chat_handoff_payload(payload: &str, expected_handoff_id: &str) -> Option<String> {
    let payload: ChatHandoffEventPayload = serde_json::from_str(payload).ok()?;
    (payload.handoff_id == expected_handoff_id).then_some(payload.reason.unwrap_or_default())
}

fn cleanup_native_chat_handoff_listeners<R: Runtime>(
    handle: &tauri::AppHandle<R>,
    listener_ids: &[EventId],
) {
    for listener_id in listener_ids {
        handle.unlisten(*listener_id);
    }
}

fn cleanup_native_chat_handoff_listeners_from_arc<R: Runtime>(
    handle: &tauri::AppHandle<R>,
    listener_ids: &std::sync::Arc<Mutex<Vec<EventId>>>,
) {
    let ids = listener_ids
        .lock()
        .expect("native chat handoff listeners lock should not be poisoned")
        .clone();
    cleanup_native_chat_handoff_listeners(handle, &ids);
}

fn cleanup_native_chat_handoff_activation_listeners<R: Runtime>(
    handle: &tauri::AppHandle<R>,
    ready_id: EventId,
    failed_id: EventId,
) {
    handle.unlisten(ready_id);
    handle.unlisten(failed_id);
}

fn recover_native_chat_handoff<R: Runtime>(
    handle: &tauri::AppHandle<R>,
    listener_ids: &[EventId],
    handoff_id: &str,
    reason: &str,
) {
    cleanup_native_chat_handoff_listeners(handle, listener_ids);
    if get_pet_visibility_reason(handle) == PetVisibilityReason::HiddenByUser {
        return;
    }

    if let Err(error) = show_main_pet_window(handle) {
        crate::commands::diagnostics::append_native_diagnostic_event(
            "system-presence-chat-handoff-restore",
            "warn",
            &format!("{handoff_id}:{reason}:{error}"),
        );
    }
}

fn register_native_chat_handoff<R: Runtime>(
    manager: &impl Manager<R>,
    handoff_id: &str,
) -> std::sync::Arc<Mutex<Vec<EventId>>> {
    let handle = manager.app_handle().clone();
    let handoff_id = handoff_id.to_string();
    let listener_ids = std::sync::Arc::new(Mutex::new(Vec::<EventId>::new()));
    let activation_listener_ids = std::sync::Arc::new(Mutex::new(None::<(EventId, EventId)>));

    let ready_handle = handle.clone();
    let ready_handoff_id = handoff_id.clone();
    let ready_activation_listener_ids = activation_listener_ids.clone();
    let ready_id = handle.listen_any(PET_CHAT_COMPANION_STAGE_READY_EVENT, move |event| {
        if parse_chat_handoff_payload(event.payload(), &ready_handoff_id).is_none() {
            return;
        }

        let activation_ids = *ready_activation_listener_ids
            .lock()
            .expect("native chat handoff listeners lock should not be poisoned");
        if let Some((ready_id, failed_id)) = activation_ids {
            cleanup_native_chat_handoff_activation_listeners(&ready_handle, ready_id, failed_id);
        }

        if get_pet_visibility_reason(&ready_handle) != PetVisibilityReason::Visible {
            return;
        }

        if let Some(window) = ready_handle.get_webview_window(MAIN_WINDOW_LABEL) {
            match window.hide() {
                Ok(()) => mark_main_pet_hidden_by_chat_handoff(&ready_handle),
                Err(error) => {
                    crate::commands::diagnostics::append_native_diagnostic_event(
                        "system-presence-chat-handoff-hide",
                        "warn",
                        &format!("{ready_handoff_id}:{}", error),
                    );
                }
            };
        }
    });

    let failed_handle = handle.clone();
    let failed_handoff_id = handoff_id.clone();
    let failed_listener_ids = listener_ids.clone();
    let failed_id = handle.listen_any(PET_CHAT_COMPANION_STAGE_FAILED_EVENT, move |event| {
        let Some(reason) = parse_chat_handoff_payload(event.payload(), &failed_handoff_id) else {
            return;
        };
        let ids = failed_listener_ids
            .lock()
            .expect("native chat handoff listeners lock should not be poisoned")
            .clone();
        recover_native_chat_handoff(&failed_handle, &ids, &failed_handoff_id, &reason);
    });

    let closing_handle = handle.clone();
    let closing_handoff_id = handoff_id.clone();
    let closing_listener_ids = listener_ids.clone();
    let closing_id = handle.listen_any(PET_CHAT_COMPANION_STAGE_CLOSING_EVENT, move |event| {
        let Some(reason) = parse_chat_handoff_payload(event.payload(), &closing_handoff_id) else {
            return;
        };
        let ids = closing_listener_ids
            .lock()
            .expect("native chat handoff listeners lock should not be poisoned")
            .clone();
        recover_native_chat_handoff(&closing_handle, &ids, &closing_handoff_id, &reason);
    });

    *listener_ids
        .lock()
        .expect("native chat handoff listeners lock should not be poisoned") =
        vec![ready_id, failed_id, closing_id];
    *activation_listener_ids
        .lock()
        .expect("native chat handoff listeners lock should not be poisoned") =
        Some((ready_id, failed_id));

    listener_ids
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

fn register_native_chat_window_destroyed_recovery<R: Runtime>(
    manager: &impl Manager<R>,
    handoff_id: &str,
    window: &tauri::WebviewWindow<R>,
    listener_ids: std::sync::Arc<Mutex<Vec<EventId>>>,
) {
    let handle = manager.app_handle().clone();
    let handoff_id = handoff_id.to_string();
    window.on_window_event(move |event| {
        if !matches!(event, WindowEvent::Destroyed) {
            return;
        }
        refresh_shell_presence_menu(&handle);

        let ids = listener_ids
            .lock()
            .expect("native chat handoff listeners lock should not be poisoned")
            .clone();
        cleanup_native_chat_handoff_listeners(&handle, &ids);

        if get_pet_visibility_reason(&handle) != PetVisibilityReason::HiddenByChatHandoff {
            return;
        }

        if let Err(error) = show_main_pet_window(&handle) {
            crate::commands::diagnostics::append_native_diagnostic_event(
                "system-presence-chat-handoff-destroyed",
                "warn",
                &format!("{handoff_id}:{error}"),
            );
        }
    });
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
    let builder = WebviewWindowBuilder::new(manager, config.label, tool_window_url(config))
        .title(config.title)
        .inner_size(config.default_width as f64, config.default_height as f64)
        .min_inner_size(config.min_width as f64, config.min_height as f64)
        .max_inner_size(config.max_width as f64, config.max_height as f64)
        .center()
        .resizable(config.resizable)
        .decorations(config.decorations)
        .transparent(config.transparent)
        .focused(config.focus);

    apply_platform_tool_window_style(builder, config)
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
        assert!(config.decorations);
        assert!(config.title_bar_overlay);
        assert!(config.hidden_title);
        assert_eq!(config.traffic_light_x, 16.0);
        assert_eq!(config.traffic_light_y, 18.0);
        assert!(!config.transparent);
        assert!(config.focus);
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
        assert!(config.decorations);
        assert!(config.title_bar_overlay);
        assert!(config.hidden_title);
        assert_eq!(config.traffic_light_x, 16.0);
        assert_eq!(config.traffic_light_y, 18.0);
        assert!(!config.transparent);
        assert!(config.focus);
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
    fn console_tool_window_url_uses_console_view_query() {
        let config = ToolWindowKind::Console.config();

        assert_eq!(
            tool_window_url(&config),
            WebviewUrl::App("index.html?view=console".into()),
        );
    }

    #[test]
    fn parses_matching_chat_handoff_payload_reason() {
        assert_eq!(
            parse_chat_handoff_payload(
                r#"{"handoffId":"handoff-1","reason":"stage-closing"}"#,
                "handoff-1",
            ),
            Some("stage-closing".to_string()),
        );
        assert_eq!(
            parse_chat_handoff_payload(
                r#"{"handoffId":"handoff-2","reason":"stage-closing"}"#,
                "handoff-1",
            ),
            None,
        );
    }

    #[test]
    fn presence_snapshot_promotes_chat_handoff_to_active_presence() {
        assert_eq!(
            resolve_pet_presence_snapshot(
                PetVisibilityReason::HiddenByChatHandoff,
                Some(false),
                true,
                false,
            ),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::ChatDocked,
                visibility_reason: PetVisibilityReason::HiddenByChatHandoff,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: false,
                native_desktop_renderer_visible: false,
            },
        );
    }

    #[test]
    fn presence_snapshot_treats_open_chat_with_hidden_main_as_chat_docked() {
        assert_eq!(
            resolve_pet_presence_snapshot(
                PetVisibilityReason::Visible,
                Some(false),
                true,
                false,
            ),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::ChatDocked,
                visibility_reason: PetVisibilityReason::Visible,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: false,
                native_desktop_renderer_visible: false,
            },
        );
    }

    #[test]
    fn presence_snapshot_marks_user_hidden_chat_as_folded() {
        assert_eq!(
            resolve_pet_presence_snapshot(
                PetVisibilityReason::HiddenByUser,
                Some(false),
                true,
                false,
            ),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::ChatDocked,
                visibility_reason: PetVisibilityReason::HiddenByUser,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: true,
                native_desktop_renderer_visible: false,
            },
        );
    }

    #[test]
    fn presence_snapshot_keeps_desktop_active_without_chat() {
        assert_eq!(
            resolve_pet_presence_snapshot(
                PetVisibilityReason::HiddenByUser,
                Some(false),
                false,
                false,
            ),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::Desktop,
                visibility_reason: PetVisibilityReason::HiddenByUser,
                main_window_visible: Some(false),
                chat_window_open: false,
                chat_presence_folded: false,
                native_desktop_renderer_visible: false,
            },
        );
    }

    #[test]
    fn presence_snapshot_keeps_native_desktop_renderer_as_desktop_presence() {
        assert_eq!(
            resolve_pet_presence_snapshot(
                PetVisibilityReason::Visible,
                Some(false),
                true,
                true,
            ),
            PetPresenceSnapshot {
                active_presence: PetPresenceTarget::Desktop,
                visibility_reason: PetVisibilityReason::Visible,
                main_window_visible: Some(false),
                chat_window_open: true,
                chat_presence_folded: false,
                native_desktop_renderer_visible: true,
            },
        );
    }
}
