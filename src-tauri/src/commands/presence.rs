use tauri::{Manager, WebviewWindow};

use super::policy;
use crate::platform::windowing::{
    clear_chat_handoff_visibility_reason, get_pet_visibility_reason,
    mark_main_pet_hidden_by_chat_handoff, set_pet_visibility_reason, show_main_pet_window,
    PetPresenceSnapshot, PetVisibilityReason,
};

#[tauri::command]
pub(crate) fn read_pet_visibility_reason(
    window: WebviewWindow,
) -> Result<PetVisibilityReason, String> {
    policy::require_window_label(
        &window,
        &["main", "tray", "pet-console", "pet-chat", "pet-quick-input"],
        "read_pet_visibility_reason",
    )?;
    Ok(get_pet_visibility_reason(&window.app_handle().clone()))
}

#[tauri::command]
pub(crate) fn read_pet_presence_snapshot(
    window: WebviewWindow,
) -> Result<PetPresenceSnapshot, String> {
    policy::require_window_label(
        &window,
        &["main", "tray", "pet-console", "pet-chat", "pet-quick-input"],
        "read_pet_presence_snapshot",
    )?;
    Ok(crate::platform::windowing::read_pet_presence_snapshot(
        &window.app_handle().clone(),
    ))
}

#[tauri::command]
pub(crate) fn read_global_shortcuts(
    window: WebviewWindow,
) -> Result<crate::platform::shortcuts::GlobalShortcutsSnapshot, String> {
    policy::require_window_label(&window, &["pet-console"], "read_global_shortcuts")?;
    Ok(window
        .app_handle()
        .state::<crate::platform::shortcuts::GlobalShortcutsState>()
        .snapshot())
}

#[tauri::command]
pub(crate) async fn rebind_global_shortcuts(
    window: WebviewWindow,
    action: crate::platform::shortcuts::ShortcutAction,
    shortcut: String,
) -> Result<crate::platform::shortcuts::GlobalShortcutRebindOutcome, String> {
    policy::require_window_label(&window, &["pet-console"], "rebind_global_shortcuts")?;
    Ok(crate::platform::shortcuts::rebind_shortcut(window.app_handle(), action, &shortcut).await)
}

#[tauri::command]
pub(crate) fn set_global_shortcut_capture(
    window: WebviewWindow,
    enabled: bool,
) -> Result<(), String> {
    policy::require_window_label(&window, &["pet-console"], "set_global_shortcut_capture")?;
    crate::platform::shortcuts::set_shortcut_capture(&window, enabled)
}

#[tauri::command]
pub(crate) fn write_pet_visibility_reason(
    window: WebviewWindow,
    reason: PetVisibilityReason,
) -> Result<(), String> {
    policy::require_main_or_tray(&window, "write_pet_visibility_reason")?;
    set_pet_visibility_reason(&window.app_handle().clone(), reason);
    Ok(())
}

#[tauri::command]
pub(crate) fn mark_pet_hidden_by_chat_handoff(window: WebviewWindow) -> Result<(), String> {
    policy::require_window_label(
        &window,
        &["main", "tray", "pet-console", "pet-quick-input"],
        "mark_pet_hidden_by_chat_handoff",
    )?;
    mark_main_pet_hidden_by_chat_handoff(&window.app_handle().clone());
    Ok(())
}

#[tauri::command]
pub(crate) fn clear_pet_chat_handoff_visibility_reason(
    window: WebviewWindow,
) -> Result<(), String> {
    policy::require_window_label(
        &window,
        &["main", "tray", "pet-console", "pet-quick-input"],
        "clear_pet_chat_handoff_visibility_reason",
    )?;
    clear_chat_handoff_visibility_reason(&window.app_handle().clone());
    Ok(())
}

#[tauri::command]
pub(crate) fn show_main_pet_from_presence(window: WebviewWindow) -> Result<(), String> {
    policy::require_window_label(
        &window,
        &["main", "tray", "pet-console", "pet-chat", "pet-quick-input"],
        "show_main_pet_from_presence",
    )?;
    show_main_pet_window(&window.app_handle().clone())
}

#[tauri::command]
pub(crate) fn refresh_system_presence_menu(window: WebviewWindow) -> Result<(), String> {
    policy::require_window_label(
        &window,
        &["main", "tray", "pet-console", "pet-chat", "pet-quick-input"],
        "refresh_system_presence_menu",
    )?;
    crate::platform::tray::refresh_system_presence_tray_menu(&window.app_handle().clone())
        .map_err(|error| error.to_string())
}
