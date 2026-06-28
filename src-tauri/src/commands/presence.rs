use crate::platform::windowing::{
    clear_chat_handoff_visibility_reason, get_pet_visibility_reason,
    mark_main_pet_hidden_by_chat_handoff, set_native_desktop_renderer_visible,
    set_pet_visibility_reason, show_main_pet_window, PetPresenceSnapshot, PetVisibilityReason,
};

#[tauri::command]
pub(crate) fn read_pet_visibility_reason(app_handle: tauri::AppHandle) -> PetVisibilityReason {
    get_pet_visibility_reason(&app_handle)
}

#[tauri::command]
pub(crate) fn read_pet_presence_snapshot(app_handle: tauri::AppHandle) -> PetPresenceSnapshot {
    crate::platform::windowing::read_pet_presence_snapshot(&app_handle)
}

#[tauri::command]
pub(crate) fn write_pet_visibility_reason(
    app_handle: tauri::AppHandle,
    reason: PetVisibilityReason,
) {
    set_pet_visibility_reason(&app_handle, reason);
}

#[tauri::command]
pub(crate) fn write_native_desktop_renderer_presence(
    app_handle: tauri::AppHandle,
    visible: bool,
) {
    set_native_desktop_renderer_visible(&app_handle, visible);
}

#[tauri::command]
pub(crate) fn mark_pet_hidden_by_chat_handoff(app_handle: tauri::AppHandle) {
    mark_main_pet_hidden_by_chat_handoff(&app_handle);
}

#[tauri::command]
pub(crate) fn clear_pet_chat_handoff_visibility_reason(app_handle: tauri::AppHandle) {
    clear_chat_handoff_visibility_reason(&app_handle);
}

#[tauri::command]
pub(crate) fn show_main_pet_from_presence(app_handle: tauri::AppHandle) -> Result<(), String> {
    show_main_pet_window(&app_handle)
}

#[tauri::command]
pub(crate) fn refresh_system_presence_menu(app_handle: tauri::AppHandle) -> Result<(), String> {
    crate::platform::tray::refresh_system_presence_tray_menu(&app_handle)
        .map_err(|error| error.to_string())
}
