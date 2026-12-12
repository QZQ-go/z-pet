use crate::platform::windowing::{
    dispatch_shell_presence_action, open_quick_input_surface, read_pet_presence_snapshot,
    PetPresenceSnapshot, PetPresenceTarget, PetVisibilityReason, ShellPresenceAction,
};
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{App, AppHandle, Emitter, Manager, WebviewWindow, Window, WindowEvent};
use tauri_plugin_global_shortcut::Shortcut;
#[cfg(not(target_os = "macos"))]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[cfg(target_os = "macos")]
mod macos;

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

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ShortcutRegistrationStatus {
    /// The shortcut currently registered with the OS, if registration succeeded.
    pub shortcut: Option<String>,
    pub registered: bool,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GlobalShortcutsSnapshot {
    pub quick_input: ShortcutRegistrationStatus,
    pub toggle_pet: ShortcutRegistrationStatus,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GlobalShortcutRebindOutcome {
    pub success: bool,
    pub current: GlobalShortcutsSnapshot,
    pub error: Option<String>,
}

#[derive(Default)]
pub(crate) struct GlobalShortcutsState {
    edit_lock: tokio::sync::Mutex<()>,
    bindings: Mutex<ShortcutBindings>,
    capture: AtomicBool,
}

#[derive(Default)]
struct ShortcutBindings {
    quick_input: Binding,
    toggle_pet: Binding,
}

#[derive(Default)]
struct Binding {
    active: Option<RegisteredShortcut>,
    error: Option<String>,
}

#[derive(Clone)]
struct RegisteredShortcut {
    label: String,
    shortcut: Shortcut,
    dispatch_enabled: Arc<AtomicBool>,
}

impl Binding {
    fn status(&self) -> ShortcutRegistrationStatus {
        ShortcutRegistrationStatus {
            shortcut: self.active.as_ref().map(|active| active.label.clone()),
            registered: self.active.is_some(),
            error: self.error.clone(),
        }
    }
}

impl ShortcutBindings {
    fn binding(&self, action: ShortcutAction) -> &Binding {
        match action {
            ShortcutAction::QuickInput => &self.quick_input,
            ShortcutAction::TogglePet => &self.toggle_pet,
        }
    }

    fn binding_mut(&mut self, action: ShortcutAction) -> &mut Binding {
        match action {
            ShortcutAction::QuickInput => &mut self.quick_input,
            ShortcutAction::TogglePet => &mut self.toggle_pet,
        }
    }
}

impl GlobalShortcutsState {
    pub(crate) fn snapshot(&self) -> GlobalShortcutsSnapshot {
        let bindings = self
            .bindings
            .lock()
            .expect("global shortcuts state poisoned");
        GlobalShortcutsSnapshot {
            quick_input: bindings.quick_input.status(),
            toggle_pet: bindings.toggle_pet.status(),
        }
    }
}

const CONSOLE_LABEL: &str = "pet-console";
const CAPTURED_EVENT: &str = "global-shortcut-captured";

pub(crate) fn set_shortcut_capture(window: &WebviewWindow, enabled: bool) -> Result<(), String> {
    if enabled && !window.is_focused().unwrap_or(false) {
        return Err("shortcut-capture-console-not-focused".to_owned());
    }
    window
        .state::<GlobalShortcutsState>()
        .capture
        .store(enabled, Ordering::Release);
    Ok(())
}

pub(crate) fn handle_console_window_event(window: &Window, event: &WindowEvent) {
    if window.label() == CONSOLE_LABEL
        && matches!(event, WindowEvent::Focused(false) | WindowEvent::Destroyed)
    {
        window
            .state::<GlobalShortcutsState>()
            .capture
            .store(false, Ordering::Release);
    }
}

fn deliver_captured_shortcut(app: &AppHandle, label: &str) -> bool {
    let state = app.state::<GlobalShortcutsState>();
    if !state.capture.load(Ordering::Acquire) {
        return false;
    }
    let focused = app
        .get_webview_window(CONSOLE_LABEL)
        .is_some_and(|window| window.is_focused().unwrap_or(false));
    if !focused {
        state.capture.store(false, Ordering::Release);
        return false;
    }
    if let Err(error) = app.emit_to(
        tauri::EventTarget::webview_window(CONSOLE_LABEL),
        CAPTURED_EVENT,
        serde_json::json!({ "shortcut": label }),
    ) {
        record_shortcut_error("global-shortcut-capture", &error.to_string());
    }
    true
}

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

pub(crate) fn register_configured_shortcuts(app: &App) {
    let preferences = crate::commands::preferences::load_global_shortcut_preferences();
    let state = app.state::<GlobalShortcutsState>();
    for action in [ShortcutAction::QuickInput, ShortcutAction::TogglePet] {
        let configured = configured_shortcut(&preferences, action);
        let shortcut = configured.parse().expect("validated startup shortcut");
        let result = if action == ShortcutAction::TogglePet
            && validate_shortcut_pair(
                configured_shortcut(&preferences, ShortcutAction::QuickInput),
                configured,
            )
            .is_err()
        {
            Err("shortcuts-conflict-with-each-other".to_owned())
        } else {
            register_shortcut(app.handle(), configured, shortcut, action, true)
        };
        let mut bindings = state
            .bindings
            .lock()
            .expect("global shortcuts state poisoned");
        let binding = bindings.binding_mut(action);
        match result {
            Ok(registration) => binding.active = Some(registration),
            Err(error) => {
                record_shortcut_error(action.registration_diagnostic(), &error);
                binding.error = Some(error);
            }
        }
    }
}

pub(crate) async fn rebind_shortcut(
    app: &AppHandle,
    action: ShortcutAction,
    label: &str,
) -> GlobalShortcutRebindOutcome {
    let state = app.state::<GlobalShortcutsState>();
    let _edit = state.edit_lock.lock().await;
    let result = rebind_shortcut_inner(app, &state, action, label);
    GlobalShortcutRebindOutcome {
        success: result.is_ok(),
        current: state.snapshot(),
        error: result.err(),
    }
}

fn rebind_shortcut_inner(
    app: &AppHandle,
    state: &GlobalShortcutsState,
    action: ShortcutAction,
    label: &str,
) -> Result<(), String> {
    let shortcut = parse_shortcut(label)?;
    let active = {
        let bindings = state
            .bindings
            .lock()
            .expect("global shortcuts state poisoned");
        if bindings
            .binding(action.sibling())
            .active
            .as_ref()
            .is_some_and(|sibling| sibling.shortcut == shortcut)
        {
            return Err("shortcuts-conflict-with-each-other".to_owned());
        }
        bindings.binding(action).active.clone()
    };
    let unchanged = active
        .as_ref()
        .is_some_and(|registration| registration.shortcut == shortcut);
    let staged = if unchanged {
        None
    } else {
        Some(register_shortcut(app, label, shortcut, action, false)?)
    };

    // The old shortcut stays registered and active throughout the commit. A
    // staged registration reserves the new chord but does not dispatch actions.
    let revision = match crate::commands::preferences::persist_global_shortcut(action, label) {
        Ok(revision) => revision,
        Err(error) => {
            if let Some(staged) = staged {
                retire_registration(app, staged);
            }
            return Err(error);
        }
    };

    {
        let mut bindings = state
            .bindings
            .lock()
            .expect("global shortcuts state poisoned");
        let binding = bindings.binding_mut(action);
        binding.error = None;
        if let Some(staged) = staged {
            if let Some(previous) = active.as_ref() {
                previous.dispatch_enabled.store(false, Ordering::Release);
            }
            staged.dispatch_enabled.store(true, Ordering::Release);
            binding.active = Some(staged);
        } else if let Some(registration) = binding.active.as_mut() {
            registration.label = label.to_owned();
        }
    }
    if !unchanged {
        if let Some(previous) = active {
            retire_registration(app, previous);
        }
    }
    if let Some(revision) = revision {
        crate::commands::preferences::emit_revision_changed(
            app,
            "rebind_global_shortcuts",
            revision,
        );
    }
    Ok(())
}

fn retire_registration(app: &AppHandle, registration: RegisteredShortcut) {
    #[cfg(target_os = "macos")]
    let result = macos::unregister(app, registration.shortcut);
    #[cfg(not(target_os = "macos"))]
    let result = app
        .global_shortcut()
        .unregister(registration.shortcut)
        .map_err(|error| error.to_string());
    if let Err(error) = result {
        record_shortcut_error("global-shortcut-release", &error);
    }
}

fn parse_shortcut(value: &str) -> Result<Shortcut, String> {
    if value.len() > 100
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'+')
    {
        return Err("invalid-shortcut".to_owned());
    }
    let shortcut = value
        .parse::<Shortcut>()
        .map_err(|error| format!("invalid-shortcut: {error}"))?;
    if shortcut.mods.is_empty() {
        return Err("shortcut-requires-modifier".to_owned());
    }
    Ok(shortcut)
}

fn validate_shortcut_pair(
    quick_input: &str,
    toggle_pet: &str,
) -> Result<(Shortcut, Shortcut), String> {
    let quick_input = parse_shortcut(quick_input)?;
    let toggle_pet = parse_shortcut(toggle_pet)?;
    if quick_input == toggle_pet {
        return Err("shortcuts-conflict-with-each-other".to_owned());
    }
    Ok((quick_input, toggle_pet))
}

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ShortcutAction {
    QuickInput,
    TogglePet,
}

impl ShortcutAction {
    pub(crate) fn preference_key(self) -> &'static str {
        match self {
            Self::QuickInput => "quickInput",
            Self::TogglePet => "togglePet",
        }
    }

    pub(crate) fn sibling(self) -> Self {
        match self {
            Self::QuickInput => Self::TogglePet,
            Self::TogglePet => Self::QuickInput,
        }
    }

    fn default_shortcut(self) -> &'static str {
        match self {
            Self::QuickInput => QUICK_INPUT_SHORTCUT,
            Self::TogglePet => SYSTEM_PRESENCE_SHORTCUT,
        }
    }

    fn registration_diagnostic(self) -> &'static str {
        match self {
            Self::QuickInput => "quick-input-shortcut-register",
            Self::TogglePet => "system-presence-shortcut-register",
        }
    }
}

pub(crate) fn configured_shortcut(preferences: &serde_json::Value, action: ShortcutAction) -> &str {
    preferences["globalShortcuts"][action.preference_key()]
        .as_str()
        .filter(|value| parse_shortcut(value).is_ok())
        .unwrap_or_else(|| action.default_shortcut())
}

pub(crate) fn shortcut_matches(left: &str, right: &str) -> bool {
    matches!((parse_shortcut(left), parse_shortcut(right)), (Ok(left), Ok(right)) if left == right)
}

fn register_shortcut(
    app: &AppHandle,
    label: &str,
    shortcut: Shortcut,
    action: ShortcutAction,
    enabled: bool,
) -> Result<RegisteredShortcut, String> {
    let dispatch_enabled = Arc::new(AtomicBool::new(enabled));
    let dispatch_flag = Arc::clone(&dispatch_enabled);
    let captured_label = label.to_owned();
    let callback = move |app: &AppHandle| {
        if dispatch_flag.load(Ordering::Acquire) {
            dispatch_shortcut(app, &captured_label, action);
        }
    };
    #[cfg(target_os = "macos")]
    {
        let handle = app.clone();
        macos::register(app, shortcut, move || callback(&handle))?;
    }
    #[cfg(not(target_os = "macos"))]
    app.global_shortcut()
        .on_shortcut(shortcut, move |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                callback(app);
            }
        })
        .map_err(|error| classify_registration_error(error.to_string()))?;
    Ok(RegisteredShortcut {
        label: label.to_owned(),
        shortcut,
        dispatch_enabled,
    })
}

fn dispatch_shortcut(app: &AppHandle, label: &str, action: ShortcutAction) {
    if deliver_captured_shortcut(app, label) {
        return;
    }
    let (category, result) = match action {
        ShortcutAction::QuickInput => {
            ("quick-input-shortcut-action", open_quick_input_surface(app))
        }
        ShortcutAction::TogglePet => {
            let snapshot = read_pet_presence_snapshot(app);
            (
                "system-presence-shortcut-action",
                dispatch_shell_presence_action(
                    app,
                    resolve_pet_visibility_shortcut_action(snapshot),
                ),
            )
        }
    };
    if let Err(error) = result {
        record_shortcut_error(category, &error);
    }
}

#[cfg(not(target_os = "macos"))]
fn classify_registration_error(error: String) -> String {
    if error.to_ascii_lowercase().contains("already registered") {
        format!("shortcut-system-conflict: {error}")
    } else {
        format!("shortcut-registration-failed: {error}")
    }
}

fn record_shortcut_error(category: &str, error: &str) {
    crate::commands::diagnostics::append_native_diagnostic_event(category, "warn", error);
    eprintln!("Global shortcut error ({category}): {error}");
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
        let shortcut: tauri_plugin_global_shortcut::Shortcut = QUICK_INPUT_SHORTCUT
            .parse()
            .expect("quick input shortcut parses");
        let presence: tauri_plugin_global_shortcut::Shortcut = SYSTEM_PRESENCE_SHORTCUT
            .parse()
            .expect("system presence shortcut parses");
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
    fn validates_modifier_required_and_non_duplicate_pairs() {
        assert_eq!(
            parse_shortcut("Space").unwrap_err(),
            "shortcut-requires-modifier"
        );
        assert_eq!(
            validate_shortcut_pair("Ctrl+Alt+P", "Ctrl+Alt+P").unwrap_err(),
            "shortcuts-conflict-with-each-other"
        );
        assert!(validate_shortcut_pair(QUICK_INPUT_SHORTCUT, SYSTEM_PRESENCE_SHORTCUT).is_ok());
    }

    #[test]
    fn configured_default_chords_match_platform_defaults() {
        assert_eq!(SYSTEM_PRESENCE_SHORTCUT, "CommandOrControl+Alt+P");
        #[cfg(target_os = "windows")]
        assert_eq!(QUICK_INPUT_SHORTCUT, "Ctrl+Alt+Space");
        #[cfg(not(target_os = "windows"))]
        assert_eq!(QUICK_INPUT_SHORTCUT, "CommandOrControl+Shift+Space");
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
