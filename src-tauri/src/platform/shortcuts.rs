use crate::platform::windowing::{
    dispatch_shell_presence_action, open_quick_input_surface, read_pet_presence_snapshot,
    PetPresenceSnapshot, PetPresenceTarget, PetVisibilityReason, ShellPresenceAction,
};
use tauri::App;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub(crate) const SYSTEM_PRESENCE_SHORTCUT: &str = "CommandOrControl+Alt+P";
/// ZP-2026-0076 Wave 2: quick companion input. Must not reuse the presence
/// toggle and must not collide with macOS Spotlight (Cmd+Space); the exact
/// combo still needs real keyboard / IME validation on each platform.
/// Windows must not start from `Ctrl+Shift`: the system switches IME as soon
/// as that modifier pair goes down, before Space is pressed, so the hotkey
/// cannot keep it from flipping the user's input method.
#[cfg(target_os = "windows")]
pub(crate) const QUICK_INPUT_SHORTCUT: &str = "Ctrl+Alt+Space";
#[cfg(not(target_os = "windows"))]
pub(crate) const QUICK_INPUT_SHORTCUT: &str = "CommandOrControl+Shift+Space";

pub(crate) fn resolve_pet_visibility_shortcut_action(
    snapshot: PetPresenceSnapshot,
) -> ShellPresenceAction {
    if snapshot.active_presence == PetPresenceTarget::ChatDocked {
        return if snapshot.chat_presence_folded {
            ShellPresenceAction::ShowPet
        } else {
            ShellPresenceAction::HidePet
        };
    }

    if snapshot.main_window_visible == Some(true)
        && snapshot.visibility_reason == PetVisibilityReason::Visible
    {
        ShellPresenceAction::HidePet
    } else {
        ShellPresenceAction::ShowPet
    }
}

pub(crate) fn register_system_presence_shortcuts(app: &App) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(SYSTEM_PRESENCE_SHORTCUT, |app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }

            let snapshot = read_pet_presence_snapshot(app);
            let action = resolve_pet_visibility_shortcut_action(snapshot);
            if let Err(error) = dispatch_shell_presence_action(app, action) {
                crate::commands::diagnostics::append_native_diagnostic_event(
                    "system-presence-shortcut-action",
                    "warn",
                    &error,
                );
                eprintln!("Failed to handle system presence shortcut: {error}");
            }
        })
        .map_err(|error| error.to_string())
}

pub(crate) fn register_quick_input_shortcut(app: &App) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(QUICK_INPUT_SHORTCUT, |app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }

            if let Err(error) = open_quick_input_surface(app) {
                crate::commands::diagnostics::append_native_diagnostic_event(
                    "quick-input-shortcut-action",
                    "warn",
                    &error,
                );
                eprintln!("Failed to handle quick input shortcut: {error}");
            }
        })
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn quick_input_shortcut_parses_and_differs_from_presence() {
        let shortcut: tauri_plugin_global_shortcut::Shortcut =
            QUICK_INPUT_SHORTCUT.parse().expect("quick input shortcut parses");
        let presence: tauri_plugin_global_shortcut::Shortcut =
            SYSTEM_PRESENCE_SHORTCUT.parse().expect("system presence shortcut parses");
        assert_ne!(shortcut.id(), presence.id());
        assert_eq!(shortcut.key, tauri_plugin_global_shortcut::Code::Space);
        #[cfg(target_os = "windows")]
        assert_eq!(
            shortcut.mods,
            tauri_plugin_global_shortcut::Modifiers::CONTROL
                | tauri_plugin_global_shortcut::Modifiers::ALT
        );
    }

    #[test]
    fn hides_visible_desktop_presence() {
        assert_eq!(
            resolve_pet_visibility_shortcut_action(snapshot(
                PetPresenceTarget::Desktop,
                PetVisibilityReason::Visible,
                Some(true),
                false,
                false,
            )),
            ShellPresenceAction::HidePet,
        );
    }

    #[test]
    fn shows_hidden_desktop_presence() {
        for reason in [
            PetVisibilityReason::HiddenByUser,
            PetVisibilityReason::HiddenByChatHandoff,
        ] {
            assert_eq!(
                resolve_pet_visibility_shortcut_action(snapshot(
                    PetPresenceTarget::Desktop,
                    reason,
                    Some(false),
                    false,
                    false,
                )),
                ShellPresenceAction::ShowPet,
            );
        }
    }

    #[test]
    fn shows_desktop_when_visible_intent_has_hidden_window() {
        assert_eq!(
            resolve_pet_visibility_shortcut_action(snapshot(
                PetPresenceTarget::Desktop,
                PetVisibilityReason::Visible,
                Some(false),
                false,
                false,
            )),
            ShellPresenceAction::ShowPet,
        );
    }

    #[test]
    fn treats_missing_desktop_window_as_recoverable_show() {
        assert_eq!(
            resolve_pet_visibility_shortcut_action(snapshot(
                PetPresenceTarget::Desktop,
                PetVisibilityReason::Visible,
                None,
                false,
                false,
            )),
            ShellPresenceAction::ShowPet,
        );
    }

    #[test]
    fn toggles_chat_docked_presence_by_folded_state() {
        assert_eq!(
            resolve_pet_visibility_shortcut_action(snapshot(
                PetPresenceTarget::ChatDocked,
                PetVisibilityReason::HiddenByChatHandoff,
                Some(false),
                true,
                false,
            )),
            ShellPresenceAction::HidePet,
        );
        assert_eq!(
            resolve_pet_visibility_shortcut_action(snapshot(
                PetPresenceTarget::ChatDocked,
                PetVisibilityReason::HiddenByUser,
                Some(false),
                true,
                true,
            )),
            ShellPresenceAction::ShowPet,
        );
    }
}
