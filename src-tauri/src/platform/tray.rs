use crate::platform::windowing::{dispatch_shell_presence_action, ShellPresenceAction};
use tauri::{
    image::Image,
    menu::{MenuBuilder, MenuId},
    tray::TrayIconBuilder,
    App, Manager, Runtime,
};

pub(crate) const TRAY_ID: &str = "z-pet-presence";
pub(crate) const SHOW_PET_ID: &str = "show-pet";
pub(crate) const HIDE_PET_ID: &str = "hide-pet";
pub(crate) const OPEN_CHAT_ID: &str = "open-chat";
pub(crate) const OPEN_CONSOLE_ID: &str = "open-console";
pub(crate) const OPEN_AI_SETTINGS_ID: &str = "open-ai-settings";
pub(crate) const QUIT_ID: &str = "quit";

pub(crate) fn shell_presence_action_from_menu_id(
    menu_id: &MenuId,
) -> Option<ShellPresenceAction> {
    match menu_id.0.as_str() {
        SHOW_PET_ID => Some(ShellPresenceAction::ShowPet),
        HIDE_PET_ID => Some(ShellPresenceAction::HidePet),
        OPEN_CHAT_ID => Some(ShellPresenceAction::OpenChat),
        OPEN_CONSOLE_ID => Some(ShellPresenceAction::OpenConsole),
        OPEN_AI_SETTINGS_ID => Some(ShellPresenceAction::OpenAiSettings),
        QUIT_ID => Some(ShellPresenceAction::Quit),
        _ => None,
    }
}

pub(crate) fn setup_system_presence_tray<R: Runtime>(
    manager: &impl Manager<R>,
    default_icon: Option<Image<'_>>,
) -> tauri::Result<()> {
    let menu = MenuBuilder::new(manager)
        .text(SHOW_PET_ID, "显示桌宠")
        .text(HIDE_PET_ID, "隐藏桌宠")
        .text(OPEN_CHAT_ID, "打开聊天")
        .text(OPEN_CONSOLE_ID, "打开控制台")
        .text(OPEN_AI_SETTINGS_ID, "打开 AI 设置")
        .separator()
        .text(QUIT_ID, "退出 z-pet")
        .build()?;
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("z-pet")
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| {
            let Some(action) = shell_presence_action_from_menu_id(event.id()) else {
                return;
            };
            if let Err(error) = dispatch_shell_presence_action(app, action) {
                crate::commands::diagnostics::append_native_diagnostic_event(
                    "system-presence-action",
                    "warn",
                    &error,
                );
                eprintln!("Failed to handle system presence action: {error}");
            }
        });

    if let Some(icon) = default_icon {
        tray = tray.icon(icon);
    }

    #[cfg(target_os = "macos")]
    {
        tray = tray.icon_as_template(true);
    }

    tray.build(manager)?;
    Ok(())
}

pub(crate) fn setup_system_presence_tray_for_app(app: &App) -> tauri::Result<()> {
    setup_system_presence_tray(app, app.default_window_icon().cloned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn menu_id(id: &str) -> MenuId {
        MenuId::new(id)
    }

    #[test]
    fn parses_stable_menu_item_ids() {
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id(SHOW_PET_ID)),
            Some(ShellPresenceAction::ShowPet),
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id(HIDE_PET_ID)),
            Some(ShellPresenceAction::HidePet),
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id(OPEN_CHAT_ID)),
            Some(ShellPresenceAction::OpenChat),
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id(OPEN_CONSOLE_ID)),
            Some(ShellPresenceAction::OpenConsole),
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id(OPEN_AI_SETTINGS_ID)),
            Some(ShellPresenceAction::OpenAiSettings),
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id(QUIT_ID)),
            Some(ShellPresenceAction::Quit),
        );
    }

    #[test]
    fn ignores_unknown_menu_item_ids() {
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id("open-provider-form")),
            None,
        );
    }
}
