use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Mutex;
use tauri::{Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

const MAIN_WINDOW_LABEL: &str = "main";
const PET_CHAT_WINDOW_LABEL: &str = "pet-chat";
const PET_CONSOLE_WINDOW_LABEL: &str = "pet-console";
const PET_CONSOLE_NAVIGATE_EVENT: &str = "pet-console:navigate-section";

const PET_CHAT_WINDOW_DEFAULT_WIDTH: u32 = 960;
const PET_CHAT_WINDOW_DEFAULT_HEIGHT: u32 = 670;
const PET_CHAT_WINDOW_MIN_WIDTH: u32 = 800;
const PET_CHAT_WINDOW_MIN_HEIGHT: u32 = 560;
const PET_CHAT_WINDOW_MAX_WIDTH: u32 = 1100;
const PET_CHAT_WINDOW_MAX_HEIGHT: u32 = 920;

const PET_CONSOLE_WINDOW_DEFAULT_WIDTH: u32 = 1120;
const PET_CONSOLE_WINDOW_DEFAULT_HEIGHT: u32 = 760;
const PET_CONSOLE_WINDOW_MIN_WIDTH: u32 = 920;
const PET_CONSOLE_WINDOW_MIN_HEIGHT: u32 = 640;
const PET_CONSOLE_WINDOW_MAX_WIDTH: u32 = 1480;
const PET_CONSOLE_WINDOW_MAX_HEIGHT: u32 = 1040;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PetVisibilityReason {
    Visible,
    HiddenByUser,
    HiddenByChatHandoff,
}

impl Default for PetVisibilityReason {
    fn default() -> Self {
        Self::Visible
    }
}

#[derive(Default)]
pub(crate) struct PetVisibilityState {
    reason: Mutex<PetVisibilityReason>,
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
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ShellPresenceAction {
    ShowPet,
    HidePet,
    OpenChat,
    OpenConsole,
    OpenAiSettings,
    Quit,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ToolWindowKind {
    Chat,
    Console { section: Option<ConsoleSection> },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ConsoleSection {
    Ai,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct ToolWindowConfig {
    pub(crate) label: &'static str,
    pub(crate) view: &'static str,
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
            Self::Console { section } => ToolWindowConfig {
                label: PET_CONSOLE_WINDOW_LABEL,
                view: "console",
                section: section.map(ConsoleSection::as_query_value),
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

impl ConsoleSection {
    pub(crate) fn as_query_value(self) -> &'static str {
        match self {
            Self::Ai => "ai",
        }
    }
}

pub(crate) fn init_visibility_state<R: Runtime>(manager: &impl Manager<R>) {
    manager.manage(PetVisibilityState::default());
}

pub(crate) fn set_pet_visibility_reason<R: Runtime>(
    manager: &impl Manager<R>,
    reason: PetVisibilityReason,
) {
    manager.state::<PetVisibilityState>().set_reason(reason);
}

pub(crate) fn get_pet_visibility_reason<R: Runtime>(
    manager: &impl Manager<R>,
) -> PetVisibilityReason {
    manager.state::<PetVisibilityState>().get_reason()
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
            open_or_focus_tool_window(manager, ToolWindowKind::Console { section: None })
        }
        ShellPresenceAction::OpenAiSettings => open_or_focus_tool_window(
            manager,
            ToolWindowKind::Console {
                section: Some(ConsoleSection::Ai),
            },
        ),
        ShellPresenceAction::Quit => {
            manager.app_handle().exit(0);
            Ok(())
        }
    }
}

pub(crate) fn show_main_pet_window<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    set_pet_visibility_reason(manager, PetVisibilityReason::Visible);
    record_user_visibility_action("show-pet", PetVisibilityReason::Visible);
    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        return Ok(());
    };

    window.show().map_err(|error| error.to_string())?;
    let _ = window.set_always_on_top(true);
    window.set_focus().map_err(|error| error.to_string())
}

pub(crate) fn hide_main_pet_window<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    set_pet_visibility_reason(manager, PetVisibilityReason::HiddenByUser);
    record_user_visibility_action("hide-pet", PetVisibilityReason::HiddenByUser);
    let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) else {
        return Ok(());
    };

    window.hide().map_err(|error| error.to_string())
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
        if let Some(section) = config.section {
            window
                .emit(
                    PET_CONSOLE_NAVIGATE_EVENT,
                    ConsoleNavigatePayload { section },
                )
                .map_err(|error| error.to_string())?;
        }
        window.show().map_err(|error| error.to_string())?;
        return window.set_focus().map_err(|error| error.to_string());
    }

    build_tool_window(manager, &config)
        .build()
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[derive(Clone, Serialize)]
struct ConsoleNavigatePayload<'a> {
    section: &'a str,
}

fn tool_window_url(config: &ToolWindowConfig) -> WebviewUrl {
    let mut query = format!("?view={}", config.view);
    if let Some(section) = config.section {
        query.push_str("&section=");
        query.push_str(section);
    }
    WebviewUrl::App(format!("index.html{query}").into())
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
    let mut builder = WebviewWindowBuilder::new(manager, config.label, tool_window_url(config))
        .title(config.title)
        .inner_size(config.default_width as f64, config.default_height as f64)
        .min_inner_size(config.min_width as f64, config.min_height as f64)
        .max_inner_size(config.max_width as f64, config.max_height as f64)
        .center()
        .resizable(config.resizable)
        .decorations(config.decorations)
        .hidden_title(config.hidden_title)
        .traffic_light_position(tauri::LogicalPosition::new(
            config.traffic_light_x,
            config.traffic_light_y,
        ))
        .transparent(config.transparent)
        .focused(config.focus);

    if config.title_bar_overlay {
        builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay);
    }

    builder
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::diagnostics::{diagnostics_list_events, lock_diagnostic_tests};

    #[test]
    fn chat_window_config_matches_frontend_helper_contract() {
        let config = ToolWindowKind::Chat.config();

        assert_eq!(config.label, "pet-chat");
        assert_eq!(config.view, "chat");
        assert_eq!(config.section, None);
        assert_eq!(config.title, "z-pet Chat");
        assert_eq!(config.default_width, 960);
        assert_eq!(config.default_height, 670);
        assert_eq!(config.min_width, 800);
        assert_eq!(config.min_height, 560);
        assert_eq!(config.max_width, 1100);
        assert_eq!(config.max_height, 920);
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
        let config = ToolWindowKind::Console {
            section: Some(ConsoleSection::Ai),
        }
        .config();

        assert_eq!(config.label, "pet-console");
        assert_eq!(config.view, "console");
        assert_eq!(config.section, Some("ai"));
        assert_eq!(config.title, "z-pet Control Console");
        assert_eq!(config.default_width, 1120);
        assert_eq!(config.default_height, 760);
        assert_eq!(config.min_width, 920);
        assert_eq!(config.min_height, 640);
        assert_eq!(config.max_width, 1480);
        assert_eq!(config.max_height, 1040);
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

        let event = diagnostics_list_events(Some(1))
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
}
