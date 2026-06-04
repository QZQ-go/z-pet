use crate::platform::windowing::{
    dispatch_shell_presence_action, get_pet_visibility_reason, is_pet_chat_window_open,
    is_pet_console_window_open, PetVisibilityReason, ShellPresenceAction,
};
use tauri::{
    image::Image,
    menu::{Menu, MenuBuilder, MenuId, MenuItemBuilder},
    tray::TrayIconBuilder,
    App, Manager, Runtime,
};

pub(crate) const TRAY_ID: &str = "z-pet-presence";
pub(crate) const SHOW_PET_ID: &str = "show-pet";
pub(crate) const HIDE_PET_ID: &str = "hide-pet";
pub(crate) const OPEN_CHAT_ID: &str = "open-chat";
pub(crate) const CLOSE_CHAT_ID: &str = "close-chat";
pub(crate) const OPEN_CONSOLE_ID: &str = "open-console";
pub(crate) const CLOSE_CONSOLE_ID: &str = "close-console";
pub(crate) const QUIT_ID: &str = "quit";

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct PetVisibilityMenuAction {
    pub(crate) id: &'static str,
    pub(crate) text: &'static str,
    pub(crate) enabled: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct ChatMenuAction {
    pub(crate) id: &'static str,
    pub(crate) text: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct ConsoleMenuAction {
    pub(crate) id: &'static str,
    pub(crate) text: &'static str,
}

pub(crate) fn pet_visibility_menu_action(
    reason: PetVisibilityReason,
    main_window_visible: Option<bool>,
    is_chat_open: bool,
) -> PetVisibilityMenuAction {
    if is_chat_open && reason == PetVisibilityReason::HiddenByChatHandoff {
        return PetVisibilityMenuAction {
            id: HIDE_PET_ID,
            text: "隐藏桌宠",
            enabled: true,
        };
    }

    if is_chat_open && reason == PetVisibilityReason::HiddenByUser {
        return PetVisibilityMenuAction {
            id: SHOW_PET_ID,
            text: "显示桌宠",
            enabled: true,
        };
    }

    let Some(main_window_visible) = main_window_visible else {
        return match reason {
            PetVisibilityReason::Visible => PetVisibilityMenuAction {
                id: HIDE_PET_ID,
                text: "隐藏桌宠",
                enabled: false,
            },
            PetVisibilityReason::HiddenByUser | PetVisibilityReason::HiddenByChatHandoff => {
                PetVisibilityMenuAction {
                    id: SHOW_PET_ID,
                    text: "显示桌宠",
                    enabled: false,
                }
            }
        };
    };

    if main_window_visible && reason == PetVisibilityReason::Visible {
        PetVisibilityMenuAction {
            id: HIDE_PET_ID,
            text: "隐藏桌宠",
            enabled: true,
        }
    } else {
        PetVisibilityMenuAction {
            id: SHOW_PET_ID,
            text: "显示桌宠",
            enabled: true,
        }
    }
}

pub(crate) fn chat_menu_action(is_chat_open: bool) -> ChatMenuAction {
    if is_chat_open {
        ChatMenuAction {
            id: CLOSE_CHAT_ID,
            text: "关闭聊天",
        }
    } else {
        ChatMenuAction {
            id: OPEN_CHAT_ID,
            text: "打开聊天",
        }
    }
}

pub(crate) fn console_menu_action(is_console_open: bool) -> ConsoleMenuAction {
    if is_console_open {
        ConsoleMenuAction {
            id: CLOSE_CONSOLE_ID,
            text: "关闭控制台",
        }
    } else {
        ConsoleMenuAction {
            id: OPEN_CONSOLE_ID,
            text: "打开控制台",
        }
    }
}

pub(crate) fn shell_presence_action_from_menu_id(menu_id: &MenuId) -> Option<ShellPresenceAction> {
    match menu_id.0.as_str() {
        SHOW_PET_ID => Some(ShellPresenceAction::ShowPet),
        HIDE_PET_ID => Some(ShellPresenceAction::HidePet),
        OPEN_CHAT_ID => Some(ShellPresenceAction::OpenChat),
        CLOSE_CHAT_ID => Some(ShellPresenceAction::CloseChat),
        OPEN_CONSOLE_ID => Some(ShellPresenceAction::OpenConsole),
        CLOSE_CONSOLE_ID => Some(ShellPresenceAction::CloseConsole),
        QUIT_ID => Some(ShellPresenceAction::Quit),
        _ => None,
    }
}

fn build_system_presence_menu<R: Runtime>(
    manager: &impl Manager<R>,
    reason: PetVisibilityReason,
) -> tauri::Result<Menu<R>> {
    let main_window_visible = manager
        .get_webview_window("main")
        .map(|window| window.is_visible().unwrap_or(false));
    let is_chat_open = is_pet_chat_window_open(manager);
    let visibility_action = pet_visibility_menu_action(reason, main_window_visible, is_chat_open);
    let chat_action = chat_menu_action(is_chat_open);
    let console_action = console_menu_action(is_pet_console_window_open(manager));

    MenuBuilder::new(manager)
        .item(
            &MenuItemBuilder::with_id(visibility_action.id, visibility_action.text)
                .enabled(visibility_action.enabled)
                .build(manager)?,
        )
        .text(chat_action.id, chat_action.text)
        .text(console_action.id, console_action.text)
        .separator()
        .text(QUIT_ID, "退出 z-pet")
        .build()
}

pub(crate) fn refresh_system_presence_tray_menu<R: Runtime>(
    manager: &impl Manager<R>,
) -> tauri::Result<()> {
    let Some(tray) = manager.app_handle().tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    let menu = build_system_presence_menu(manager, get_pet_visibility_reason(manager))?;
    tray.set_menu(Some(menu))?;
    Ok(())
}

pub(crate) fn setup_system_presence_tray<R: Runtime>(
    manager: &impl Manager<R>,
    default_icon: Option<Image<'_>>,
) -> tauri::Result<()> {
    let menu = build_system_presence_menu(manager, get_pet_visibility_reason(manager))?;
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
            shell_presence_action_from_menu_id(&menu_id(CLOSE_CHAT_ID)),
            Some(ShellPresenceAction::CloseChat),
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id(OPEN_CONSOLE_ID)),
            Some(ShellPresenceAction::OpenConsole),
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id(CLOSE_CONSOLE_ID)),
            Some(ShellPresenceAction::CloseConsole),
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

    #[test]
    fn uses_hide_item_when_pet_is_visible() {
        assert_eq!(
            pet_visibility_menu_action(PetVisibilityReason::Visible, Some(true), false),
            PetVisibilityMenuAction {
                id: HIDE_PET_ID,
                text: "隐藏桌宠",
                enabled: true,
            },
        );
    }

    #[test]
    fn uses_show_item_when_pet_is_hidden() {
        assert_eq!(
            pet_visibility_menu_action(PetVisibilityReason::HiddenByUser, Some(false), false),
            PetVisibilityMenuAction {
                id: SHOW_PET_ID,
                text: "显示桌宠",
                enabled: true,
            },
        );
        assert_eq!(
            pet_visibility_menu_action(PetVisibilityReason::HiddenByChatHandoff, Some(false), false),
            PetVisibilityMenuAction {
                id: SHOW_PET_ID,
                text: "显示桌宠",
                enabled: true,
            },
        );
    }

    #[test]
    fn uses_show_item_when_pet_intent_is_visible_but_window_is_still_hidden() {
        assert_eq!(
            pet_visibility_menu_action(PetVisibilityReason::Visible, Some(false), false),
            PetVisibilityMenuAction {
                id: SHOW_PET_ID,
                text: "显示桌宠",
                enabled: true,
            },
        );
    }

    #[test]
    fn disables_pet_visibility_item_when_main_window_is_unavailable() {
        assert_eq!(
            pet_visibility_menu_action(PetVisibilityReason::Visible, None, false),
            PetVisibilityMenuAction {
                id: HIDE_PET_ID,
                text: "隐藏桌宠",
                enabled: false,
            },
        );
        assert_eq!(
            pet_visibility_menu_action(PetVisibilityReason::HiddenByUser, None, false),
            PetVisibilityMenuAction {
                id: SHOW_PET_ID,
                text: "显示桌宠",
                enabled: false,
            },
        );
    }

    #[test]
    fn treats_chat_handoff_as_the_active_visible_presence() {
        assert_eq!(
            pet_visibility_menu_action(PetVisibilityReason::HiddenByChatHandoff, Some(false), true),
            PetVisibilityMenuAction {
                id: HIDE_PET_ID,
                text: "隐藏桌宠",
                enabled: true,
            },
        );
    }

    #[test]
    fn treats_user_hidden_chat_handoff_as_folded_presence() {
        assert_eq!(
            pet_visibility_menu_action(PetVisibilityReason::HiddenByUser, Some(false), true),
            PetVisibilityMenuAction {
                id: SHOW_PET_ID,
                text: "显示桌宠",
                enabled: true,
            },
        );
    }

    #[test]
    fn uses_open_chat_item_when_chat_window_is_missing() {
        assert_eq!(
            chat_menu_action(false),
            ChatMenuAction {
                id: OPEN_CHAT_ID,
                text: "打开聊天",
            },
        );
    }

    #[test]
    fn uses_close_chat_item_when_chat_window_is_open() {
        assert_eq!(
            chat_menu_action(true),
            ChatMenuAction {
                id: CLOSE_CHAT_ID,
                text: "关闭聊天",
            },
        );
    }

    #[test]
    fn uses_open_console_item_when_console_window_is_missing() {
        assert_eq!(
            console_menu_action(false),
            ConsoleMenuAction {
                id: OPEN_CONSOLE_ID,
                text: "打开控制台",
            },
        );
    }

    #[test]
    fn uses_close_console_item_when_console_window_is_open() {
        assert_eq!(
            console_menu_action(true),
            ConsoleMenuAction {
                id: CLOSE_CONSOLE_ID,
                text: "关闭控制台",
            },
        );
    }
}
