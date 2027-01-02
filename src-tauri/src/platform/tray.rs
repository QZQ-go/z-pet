use crate::commands::app_update::AppUpdateStatus;
use crate::platform::windowing::{
    dispatch_shell_presence_action, read_pet_presence_snapshot, PetPresenceSnapshot,
    PetPresenceTarget, PetVisibilityReason, ShellPresenceAction,
};
use std::sync::Mutex;
use tauri::{
    image::Image,
    menu::{Menu, MenuBuilder, MenuId, MenuItemBuilder},
    tray::TrayIconBuilder,
    App, AppHandle, Manager, Runtime,
};

pub(crate) const TRAY_ID: &str = "z-pet-presence";
pub(crate) const SHOW_PET_ID: &str = "show-pet";
pub(crate) const HIDE_PET_ID: &str = "hide-pet";
pub(crate) const OPEN_CHAT_ID: &str = "open-chat";
pub(crate) const OPEN_CONSOLE_ID: &str = "open-console";
const OPEN_APP_UPDATE_ID: &str = "open-app-update";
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

pub(crate) fn pet_visibility_menu_action(snapshot: PetPresenceSnapshot) -> PetVisibilityMenuAction {
    if snapshot.active_presence == PetPresenceTarget::ChatDocked {
        return if snapshot.chat_presence_folded {
            PetVisibilityMenuAction {
                id: SHOW_PET_ID,
                text: "显示桌宠",
                enabled: true,
            }
        } else {
            PetVisibilityMenuAction {
                id: HIDE_PET_ID,
                text: "隐藏桌宠",
                enabled: true,
            }
        };
    }

    let Some(main_window_visible) = snapshot.main_window_visible else {
        return match snapshot.visibility_reason {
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

    if main_window_visible && snapshot.visibility_reason == PetVisibilityReason::Visible {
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

pub(crate) fn chat_menu_action() -> ChatMenuAction {
    ChatMenuAction {
        id: OPEN_CHAT_ID,
        text: "打开聊天窗口",
    }
}

pub(crate) fn console_menu_action() -> ConsoleMenuAction {
    ConsoleMenuAction {
        id: OPEN_CONSOLE_ID,
        text: "打开控制台",
    }
}

pub(crate) fn shell_presence_action_from_menu_id(menu_id: &MenuId) -> Option<ShellPresenceAction> {
    match menu_id.0.as_str() {
        SHOW_PET_ID => Some(ShellPresenceAction::ShowPet),
        HIDE_PET_ID => Some(ShellPresenceAction::HidePet),
        OPEN_CHAT_ID => Some(ShellPresenceAction::OpenChat),
        OPEN_CONSOLE_ID => Some(ShellPresenceAction::OpenConsole),
        OPEN_APP_UPDATE_ID => Some(ShellPresenceAction::OpenAppUpdate),
        QUIT_ID => Some(ShellPresenceAction::Quit),
        _ => None,
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct UpdateMenuAction {
    text: String,
    marked: bool,
}

fn update_menu_action(
    status: &AppUpdateStatus,
    version: Option<&str>,
    unread: bool,
) -> Option<UpdateMenuAction> {
    let label = match status {
        AppUpdateStatus::Unsupported => return None,
        AppUpdateStatus::Idle | AppUpdateStatus::UpToDate => "检查更新…",
        AppUpdateStatus::Checking => "正在检查更新…",
        AppUpdateStatus::Available => "查看更新…",
        AppUpdateStatus::Downloading => "查看下载进度…",
        AppUpdateStatus::Ready => "更新已就绪…",
        AppUpdateStatus::Installing => "正在安装更新…",
        AppUpdateStatus::Error => "查看更新…",
    };
    let text = match (status, version) {
        (AppUpdateStatus::Available | AppUpdateStatus::Ready, Some(version)) => {
            format!("{label}　{version}")
        }
        _ => label.to_owned(),
    };
    Some(UpdateMenuAction {
        text,
        marked: unread && *status == AppUpdateStatus::Available,
    })
}

// Presence changes also rebuild the menu. Keep its display state accessible to
// the UI thread without waiting on the async updater lock.
pub(crate) fn sync_app_update(
    app: &AppHandle,
    status: &AppUpdateStatus,
    version: Option<&str>,
    unread: bool,
) {
    let Some(next) = update_menu_action(status, version, unread) else {
        return;
    };
    if app.try_state::<Mutex<UpdateMenuAction>>().is_none() {
        // The initial snapshot precedes tray construction in setup.
        app.manage(Mutex::new(next));
        return;
    }
    let handle = app.clone();
    let result = app.run_on_main_thread(move || {
        // Serialize cache commits on the UI thread. Failed native calls must
        // be retried on the next sync, even when the version hasn't changed.
        let state = handle.state::<Mutex<UpdateMenuAction>>();
        let previous = state.lock().expect("tray update state lock").clone();
        if previous.text != next.text {
            state.lock().expect("tray update state lock").text = next.text;
            if let Err(error) = refresh_system_presence_tray_menu(&handle) {
                state.lock().expect("tray update state lock").text = previous.text;
                eprintln!("Failed to refresh the update menu: {error}");
            }
        }
        if previous.marked != next.marked {
            let icon = tray_template_icon().or_else(|| handle.default_window_icon().cloned());
            let (Some(tray), Some(icon)) = (handle.tray_by_id(TRAY_ID), icon) else {
                return;
            };
            let icon = if next.marked {
                marked_icon(&icon)
            } else {
                icon
            };
            if let Err(error) = tray.set_icon_with_as_template(Some(icon), true) {
                eprintln!("Failed to refresh the update icon: {error}");
            } else {
                state.lock().expect("tray update state lock").marked = next.marked;
            }
        }
    });
    if let Err(error) = result {
        eprintln!("Failed to schedule update tray refresh: {error}");
    }
}

/// Separate the dot from the cat's ear with a transparent ring on the macOS
/// template and a white ring on the full-color Windows icon.
fn marked_icon(icon: &Image<'_>) -> Image<'static> {
    let (width, height) = (icon.width(), icon.height());
    let side = width.min(height) as f32;
    let radius = side * 0.13;
    let center = radius + side * 0.03;
    let (dot, ring) = if cfg!(target_os = "macos") {
        ([0, 0, 0, 255], [0, 0, 0, 0])
    } else {
        ([0x17, 0x7d, 0x73, 255], [255, 255, 255, 255])
    };
    let mut pixels = icon.rgba().to_vec();
    for y in 0..height {
        for x in 0..width {
            let dx = (width - x) as f32 - 0.5 - center;
            let dy = y as f32 + 0.5 - center;
            let distance = dx.hypot(dy);
            if distance <= radius + side * 0.06 {
                let offset = ((y * width + x) * 4) as usize;
                let color = if distance <= radius { dot } else { ring };
                pixels[offset..offset + 4].copy_from_slice(&color);
            }
        }
    }
    Image::new_owned(pixels, width, height)
}

fn build_system_presence_menu<R: Runtime>(
    manager: &impl Manager<R>,
    snapshot: PetPresenceSnapshot,
) -> tauri::Result<Menu<R>> {
    let visibility_action = pet_visibility_menu_action(snapshot);
    let chat_action = chat_menu_action();
    let console_action = console_menu_action();

    let mut menu = MenuBuilder::new(manager)
        .item(
            &MenuItemBuilder::with_id(visibility_action.id, visibility_action.text)
                .enabled(visibility_action.enabled)
                .build(manager)?,
        )
        .text(chat_action.id, chat_action.text)
        .text(console_action.id, console_action.text);
    if let Some(action) = manager.try_state::<Mutex<UpdateMenuAction>>() {
        let text = action.lock().expect("tray update state lock").text.clone();
        menu = menu.text(OPEN_APP_UPDATE_ID, text);
    }
    menu.separator().text(QUIT_ID, "退出 z-pet").build()
}

pub(crate) fn refresh_system_presence_tray_menu<R: Runtime>(
    manager: &impl Manager<R>,
) -> tauri::Result<()> {
    let Some(tray) = manager.app_handle().tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    let menu = build_system_presence_menu(manager, read_pet_presence_snapshot(manager))?;
    tray.set_menu(Some(menu))?;
    Ok(())
}

/// macOS draws the tray icon as a template image, where only the alpha channel
/// matters. The bundled app icon is a full-bleed squircle, so reusing it here
/// would paint a solid rounded square into the menu bar; the dedicated glyph
/// keeps the cat-TV silhouette readable at the 18pt height macOS scales it to.
#[cfg(target_os = "macos")]
fn tray_template_icon() -> Option<Image<'static>> {
    match Image::from_bytes(include_bytes!("../../icons/tray-icon.png")) {
        Ok(icon) => Some(icon),
        Err(error) => {
            eprintln!("Failed to load the tray template icon: {error}");
            None
        }
    }
}

/// Windows and Linux draw the tray icon as-is, where the app icon is the
/// conventional and better-contrasting choice on both light and dark taskbars.
#[cfg(not(target_os = "macos"))]
fn tray_template_icon() -> Option<Image<'static>> {
    None
}

pub(crate) fn setup_system_presence_tray<R: Runtime>(
    manager: &impl Manager<R>,
    default_icon: Option<Image<'_>>,
) -> tauri::Result<()> {
    let menu = build_system_presence_menu(manager, read_pet_presence_snapshot(manager))?;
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

    if let Some(icon) = tray_template_icon().or(default_icon) {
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

    fn snapshot(
        active_presence: PetPresenceTarget,
        visibility_reason: PetVisibilityReason,
        main_window_visible: Option<bool>,
        chat_window_open: bool,
        chat_presence_folded: bool,
    ) -> PetPresenceSnapshot {
        PetPresenceSnapshot {
            active_presence,
            visibility_reason,
            main_window_visible,
            chat_window_open,
            chat_presence_folded,
        }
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
            shell_presence_action_from_menu_id(&menu_id(OPEN_APP_UPDATE_ID)),
            Some(ShellPresenceAction::OpenAppUpdate),
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id(QUIT_ID)),
            Some(ShellPresenceAction::Quit),
        );
    }

    #[test]
    fn update_menu_tracks_actionable_states_and_only_marks_unread_versions() {
        assert_eq!(
            update_menu_action(&AppUpdateStatus::Unsupported, None, false),
            None
        );
        let idle = update_menu_action(&AppUpdateStatus::Idle, None, false).unwrap();
        assert_eq!(
            Some(&idle),
            update_menu_action(&AppUpdateStatus::UpToDate, None, false).as_ref()
        );
        let version = Some("0.3.1");
        let unread = update_menu_action(&AppUpdateStatus::Available, version, true).unwrap();
        let read = update_menu_action(&AppUpdateStatus::Available, version, false).unwrap();
        assert_eq!(unread.text, "查看更新…　0.3.1");
        let ready = update_menu_action(&AppUpdateStatus::Ready, version, true).unwrap();
        assert_eq!(ready.text, "更新已就绪…　0.3.1");
        assert!(!ready.marked);
        assert_eq!(unread.text, read.text);
        assert!(unread.marked);
        assert!(!read.marked);
        for status in [
            AppUpdateStatus::Downloading,
            AppUpdateStatus::Installing,
            AppUpdateStatus::Error,
        ] {
            let action = update_menu_action(&status, version, true).unwrap();
            assert!(!action.marked);
            assert_ne!(idle.text, action.text);
        }
    }

    #[test]
    fn tray_mark_preserves_the_base_icon_and_separates_the_dot() {
        let base = Image::new_owned(vec![100; 44 * 44 * 4], 44, 44);
        let marked = marked_icon(&base);
        assert_eq!(base.rgba(), &[100; 44 * 44 * 4]);
        let pixel = |x: usize, y: usize| {
            let offset = (y * 44 + x) * 4;
            &marked.rgba()[offset..offset + 4]
        };
        assert_eq!(pixel(22, 22), &[100; 4]);
        assert_eq!(pixel(37, 7)[3], 255);
        assert_ne!(pixel(37, 7), pixel(30, 7));
        if cfg!(target_os = "macos") {
            assert_eq!(pixel(30, 7)[3], 0);
        } else {
            assert_eq!(pixel(30, 7), &[255; 4]);
            assert_eq!(pixel(37, 7), &[0x17, 0x7d, 0x73, 255]);
        }
    }

    #[test]
    fn ignores_unknown_menu_item_ids() {
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id("open-provider-form")),
            None,
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id("close-chat")),
            None,
        );
        assert_eq!(
            shell_presence_action_from_menu_id(&menu_id("close-console")),
            None,
        );
    }

    #[test]
    fn uses_show_item_when_pet_is_hidden() {
        assert_eq!(
            pet_visibility_menu_action(snapshot(
                PetPresenceTarget::Desktop,
                PetVisibilityReason::HiddenByUser,
                Some(false),
                false,
                false,
            )),
            PetVisibilityMenuAction {
                id: SHOW_PET_ID,
                text: "显示桌宠",
                enabled: true,
            },
        );
        assert_eq!(
            pet_visibility_menu_action(snapshot(
                PetPresenceTarget::Desktop,
                PetVisibilityReason::HiddenByChatHandoff,
                Some(false),
                false,
                false,
            )),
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
            pet_visibility_menu_action(snapshot(
                PetPresenceTarget::Desktop,
                PetVisibilityReason::Visible,
                Some(false),
                false,
                false,
            )),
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
            pet_visibility_menu_action(snapshot(
                PetPresenceTarget::Desktop,
                PetVisibilityReason::Visible,
                None,
                false,
                false,
            )),
            PetVisibilityMenuAction {
                id: HIDE_PET_ID,
                text: "隐藏桌宠",
                enabled: false,
            },
        );
        assert_eq!(
            pet_visibility_menu_action(snapshot(
                PetPresenceTarget::Desktop,
                PetVisibilityReason::HiddenByUser,
                None,
                false,
                false,
            )),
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
            pet_visibility_menu_action(snapshot(
                PetPresenceTarget::ChatDocked,
                PetVisibilityReason::HiddenByChatHandoff,
                Some(false),
                true,
                false,
            )),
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
            pet_visibility_menu_action(snapshot(
                PetPresenceTarget::ChatDocked,
                PetVisibilityReason::HiddenByUser,
                Some(false),
                true,
                true,
            )),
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
            chat_menu_action(),
            ChatMenuAction {
                id: OPEN_CHAT_ID,
                text: "打开聊天窗口",
            },
        );
    }

    #[test]
    fn uses_open_chat_item_when_chat_window_is_open() {
        assert_eq!(
            chat_menu_action(),
            ChatMenuAction {
                id: OPEN_CHAT_ID,
                text: "打开聊天窗口",
            },
        );
    }

    #[test]
    fn uses_open_console_item_when_console_window_is_missing() {
        assert_eq!(
            console_menu_action(),
            ConsoleMenuAction {
                id: OPEN_CONSOLE_ID,
                text: "打开控制台",
            },
        );
    }
}
