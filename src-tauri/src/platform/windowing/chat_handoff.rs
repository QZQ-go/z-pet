use super::{
    clear_chat_handoff_visibility_reason, get_pet_visibility_reason, is_pet_chat_window_open,
    mark_main_pet_hidden_by_chat_handoff, nsh_pet_host_requested, pet_overlay,
    refresh_shell_presence_menu, release_pet_overlay_input, show_and_focus_webview_window,
    sync_native_dcomp_surface_with_pet_visibility, PetVisibilityReason, PetVisibilityState,
    MAIN_WINDOW_LABEL, PET_CHAT_FOCUS_COMPOSER_EVENT, PET_CHAT_WINDOW_LABEL,
    PET_CONSOLE_WINDOW_LABEL, PET_QUICK_INPUT_WINDOW_LABEL,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Mutex;
use tauri::{Emitter, EventId, Listener, Manager, Runtime, WindowEvent};

const PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT: &str = "z-pet://chat/companion-stage-requested";
const PET_CHAT_COMPANION_STAGE_READY_EVENT: &str = "z-pet://chat/companion-stage-ready";
const PET_CHAT_COMPANION_STAGE_FAILED_EVENT: &str = "z-pet://chat/companion-stage-failed";
const PET_CHAT_COMPANION_STAGE_CLOSING_EVENT: &str = "z-pet://chat/companion-stage-closing";
const PET_CHAT_WINDOW_HIDDEN_EVENT: &str = "z-pet://chat/window-hidden";
const PET_CHAT_WINDOW_SHOWN_EVENT: &str = "z-pet://chat/window-shown";
const PET_PRESENCE_COMMAND_EVENT: &str = "z-pet://presence/command";
const CHAT_HANDOFF_READY_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(8);

#[derive(Default)]
pub(super) struct ChatHandoffState {
    visibility: Mutex<ChatWindowVisibility>,
    pending: Mutex<Option<NativeChatHandoff>>,
}

#[derive(Default)]
struct ChatWindowVisibility {
    hidden: bool,
    revision: u64,
}

impl ChatWindowVisibility {
    fn transition(&mut self, hidden: bool) -> Option<u64> {
        if self.hidden == hidden {
            return None;
        }
        self.hidden = hidden;
        self.revision += 1;
        Some(self.revision)
    }
}

pub(super) struct NativeChatHandoff {
    id: String,
    listeners: Vec<EventId>,
    reveal_retained_window: bool,
}

pub(super) fn handle_window_event<R: Runtime>(window: &tauri::Window<R>, event: &WindowEvent) {
    let app = window.app_handle();
    if window.label() == PET_CHAT_WINDOW_LABEL {
        match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                match window.hide() {
                    Ok(()) => update_chat_window_visibility(app, true),
                    Err(error) => crate::commands::diagnostics::append_native_diagnostic_event(
                        "chat-window-hide",
                        "warn",
                        &error.to_string(),
                    ),
                }
            }
            WindowEvent::Focused(true) if window.is_visible().unwrap_or(false) => {
                update_chat_window_visibility(app, false);
            }
            WindowEvent::Destroyed => {
                update_chat_window_visibility(app, true);
            }
            _ => {}
        }
    }
}

pub(super) fn update_chat_window_visibility<R: Runtime>(manager: &impl Manager<R>, hidden: bool) {
    if !hidden {
        super::quick_input::cancel_if_interrupted(manager);
    }
    crate::commands::pet_interaction::interrupt_all(manager.app_handle());
    let state = manager.state::<PetVisibilityState>();
    let revision = state
        .chat
        .visibility
        .lock()
        .expect("chat visibility lock should not be poisoned")
        .transition(hidden);
    // A window can dock the pet without ever receiving a focus event.
    if hidden {
        clear_native_chat_handoff(manager, None);
        restore_desktop_from_chat(manager);
    }
    let Some(revision) = revision else { return };

    let event = if hidden {
        PET_CHAT_WINDOW_HIDDEN_EVENT
    } else {
        PET_CHAT_WINDOW_SHOWN_EVENT
    };
    for label in [
        MAIN_WINDOW_LABEL,
        PET_CHAT_WINDOW_LABEL,
        PET_CONSOLE_WINDOW_LABEL,
        PET_QUICK_INPUT_WINDOW_LABEL,
    ] {
        if manager.get_webview_window(label).is_some() {
            if let Err(error) = crate::commands::chat_event_relay::emit_native_event(
                manager,
                label,
                event,
                json!({ "revision": revision }),
            ) {
                crate::commands::diagnostics::append_native_diagnostic_event(
                    "chat-window-visibility-event",
                    "warn",
                    &error,
                );
            }
        }
    }
    refresh_shell_presence_menu(manager);
}

fn restore_desktop_from_chat<R: Runtime>(manager: &impl Manager<R>) {
    if get_pet_visibility_reason(manager) != PetVisibilityReason::HiddenByChatHandoff {
        return;
    }
    if pet_overlay::is_requested_but_unavailable(manager) {
        return;
    }
    if nsh_pet_host_requested(manager) {
        #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
        if let Err(error) = crate::platform::nsh_pet_surface::show(manager.app_handle()) {
            crate::commands::diagnostics::append_native_diagnostic_event(
                "system-presence-chat-handoff-restore",
                "warn",
                &error,
            );
            return;
        }
        clear_chat_handoff_visibility_reason(manager);
        refresh_shell_presence_menu(manager);
        return;
    }
    if let Some(window) = manager.get_webview_window(MAIN_WINDOW_LABEL) {
        if let Err(error) = release_pet_overlay_input(manager) {
            crate::commands::diagnostics::append_native_diagnostic_event(
                "system-presence-chat-handoff-input-release",
                "error",
                &error,
            );
            return;
        }
        if let Err(error) = window.show() {
            crate::commands::diagnostics::append_native_diagnostic_event(
                "system-presence-chat-handoff-restore",
                "warn",
                &error.to_string(),
            );
            return;
        }
        let _ = window.set_always_on_top(true);
    }
    sync_native_dcomp_surface_with_pet_visibility(true);
    clear_chat_handoff_visibility_reason(manager);
}

pub(super) fn emit_chat_presence_command<R: Runtime>(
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

pub(super) fn create_chat_handoff_id() -> String {
    use ring::rand::{SecureRandom, SystemRandom};
    let mut bytes = [0u8; 24];
    SystemRandom::new()
        .fill(&mut bytes)
        .expect("secure random source for handoff id");
    format!(
        "tray-chat-handoff-{}",
        bytes
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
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

pub(super) fn clear_native_chat_handoff<R: Runtime>(
    manager: &impl Manager<R>,
    expected_id: Option<&str>,
) -> Option<NativeChatHandoff> {
    let state = manager.state::<PetVisibilityState>();
    let mut current = state
        .chat
        .pending
        .lock()
        .expect("native chat handoff lock should not be poisoned");
    if expected_id.is_some_and(|expected| {
        current.as_ref().map(|handoff| handoff.id.as_str()) != Some(expected)
    }) {
        return None;
    }
    let mut handoff = current.take()?;
    drop(current);
    for listener in handoff.listeners.drain(..) {
        manager.app_handle().unlisten(listener);
    }
    crate::commands::chat_event_relay::cancel_native_handoff(&handoff.id);
    Some(handoff)
}

pub(super) fn register_native_chat_handoff<R: Runtime>(
    manager: &impl Manager<R>,
    handoff_id: &str,
    reveal_retained_window: bool,
) -> bool {
    clear_native_chat_handoff(manager, None);
    if let Err(error) = crate::commands::chat_event_relay::register_native_handoff(handoff_id) {
        crate::commands::diagnostics::append_native_diagnostic_event(
            "system-presence-chat-handoff-register",
            "warn",
            &error,
        );
        return false;
    }
    let handle = manager.app_handle();
    let ready_handle = handle.clone();
    let ready_handoff_id = handoff_id.to_owned();
    let ready_id = handle.listen_any(PET_CHAT_COMPANION_STAGE_READY_EVENT, move |event| {
        if !crate::commands::chat_event_relay::is_authenticated_payload(
            event.payload(),
            PET_CHAT_COMPANION_STAGE_READY_EVENT,
            MAIN_WINDOW_LABEL,
        ) || parse_chat_handoff_payload(event.payload(), &ready_handoff_id).is_none()
        {
            return;
        }

        schedule_native_chat_handoff_completion(&ready_handle, ready_handoff_id.clone(), true);
    });

    let listeners = [
        PET_CHAT_COMPANION_STAGE_FAILED_EVENT,
        PET_CHAT_COMPANION_STAGE_CLOSING_EVENT,
    ]
    .into_iter()
    .map(|event_name| {
        let handle = handle.clone();
        let handoff_id = handoff_id.to_owned();
        manager.app_handle().listen_any(event_name, move |event| {
            if crate::commands::chat_event_relay::is_authenticated_payload(
                event.payload(),
                event_name,
                MAIN_WINDOW_LABEL,
            ) && parse_chat_handoff_payload(event.payload(), &handoff_id).is_some()
            {
                schedule_native_chat_handoff_completion(&handle, handoff_id.clone(), false);
            }
        })
    });

    *manager
        .state::<PetVisibilityState>()
        .chat
        .pending
        .lock()
        .expect("native chat handoff lock should not be poisoned") = Some(NativeChatHandoff {
        id: handoff_id.to_owned(),
        listeners: std::iter::once(ready_id).chain(listeners).collect(),
        reveal_retained_window,
    });
    let handle = handle.clone();
    let handoff_id = handoff_id.to_owned();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(CHAT_HANDOFF_READY_TIMEOUT).await;
        schedule_native_chat_handoff_completion(&handle, handoff_id, false);
    });
    true
}

fn schedule_native_chat_handoff_completion<R: Runtime>(
    handle: &tauri::AppHandle<R>,
    handoff_id: String,
    stage_ready: bool,
) {
    let app = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        let Some(handoff) = clear_native_chat_handoff(&app, Some(&handoff_id)) else {
            return;
        };
        if stage_ready
            && get_pet_visibility_reason(&app) == PetVisibilityReason::Visible
            && (handoff.reveal_retained_window || is_pet_chat_window_open(&app))
        {
            if nsh_pet_host_requested(&app) {
                #[cfg(all(target_os = "macos", feature = "nsh-pet-host"))]
                let hide_result = crate::platform::nsh_pet_surface::hide(&app);
                #[cfg(not(all(target_os = "macos", feature = "nsh-pet-host")))]
                let hide_result: Result<(), String> = Ok(());
                match hide_result {
                    Ok(()) => mark_main_pet_hidden_by_chat_handoff(&app),
                    Err(error) => crate::commands::diagnostics::append_native_diagnostic_event(
                        "system-presence-chat-handoff-hide",
                        "warn",
                        &format!("{handoff_id}:{error}"),
                    ),
                }
            } else if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                let hide_result = match release_pet_overlay_input(&app) {
                    Ok(()) => window.hide(),
                    Err(error) => {
                        crate::commands::diagnostics::append_native_diagnostic_event(
                            "system-presence-chat-handoff-input-release",
                            "error",
                            &error,
                        );
                        Ok(())
                    }
                };
                match hide_result {
                    Ok(()) => {
                        mark_main_pet_hidden_by_chat_handoff(&app);
                        sync_native_dcomp_surface_with_pet_visibility(false);
                    }
                    Err(error) => crate::commands::diagnostics::append_native_diagnostic_event(
                        "system-presence-chat-handoff-hide",
                        "warn",
                        &format!("{handoff_id}:{error}"),
                    ),
                }
            }
        }
        if handoff.reveal_retained_window {
            if let Some(window) = app.get_webview_window(PET_CHAT_WINDOW_LABEL) {
                if let Err(error) = show_and_focus_webview_window(&app, &window) {
                    restore_desktop_from_chat(&app);
                    crate::commands::diagnostics::append_native_diagnostic_event(
                        "system-presence-chat-handoff-reveal",
                        "warn",
                        &error,
                    );
                }
            }
        }
    });
}

pub(super) fn request_retained_window<R: Runtime>(
    manager: &impl Manager<R>,
    window: &tauri::WebviewWindow<R>,
    handoff_id: &str,
) -> Result<bool, String> {
    // An explicit tray/menu open returns to companion chat. An OS
    // activation only focuses the existing window and does not enter here.
    window
        .emit(
            PET_CHAT_FOCUS_COMPOSER_EVENT,
            serde_json::json!({ "requestId": handoff_id, "focus": false }),
        )
        .map_err(|error| error.to_string())?;
    let hidden = !window.is_visible().unwrap_or(false);
    let reason = get_pet_visibility_reason(manager);
    if reason == PetVisibilityReason::Visible
        && register_native_chat_handoff(manager, handoff_id, hidden)
    {
        if crate::commands::chat_event_relay::emit_native_event(
            manager,
            PET_CHAT_WINDOW_LABEL,
            PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT,
            ChatHandoffRequestPayload::new(handoff_id),
        )
        .is_ok()
            && hidden
        {
            return Ok(true);
        }
        if hidden {
            clear_native_chat_handoff(manager, Some(handoff_id));
        }
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chat_visibility_revision_changes_only_on_hide_or_reopen() {
        let mut visibility = ChatWindowVisibility::default();
        assert_eq!(visibility.transition(false), None);
        assert_eq!(visibility.transition(true), Some(1));
        assert_eq!(visibility.transition(true), None);
        assert_eq!(visibility.transition(false), Some(2));
        assert_eq!(visibility.transition(false), None);
        assert_eq!(visibility.transition(true), Some(3));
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
}
