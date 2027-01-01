//! A retained quick input WebView has one current opening. Serialize window writes
//! with the intent check, including native shortcut requests and delayed closes.
use super::{
    get_pet_visibility_reason, is_pet_chat_window_open, open_or_focus_tool_window,
    show_and_focus_webview_window, PetVisibilityReason, PetVisibilityState, ToolWindowKind,
    MAIN_WINDOW_LABEL, PET_CHAT_FOCUS_COMPOSER_EVENT, PET_CHAT_WINDOW_LABEL,
    PET_QUICK_INPUT_WINDOW_LABEL,
};
use crate::commands::{chat_event_relay::emit_native_event, pet_interaction};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, Runtime, WindowEvent};

const INTENT_CHANGED: &str = "z-pet://quick-input/intent-changed";
const MEETING_RESULT: &str = "z-pet://quick-input/first-meeting-result";

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct FirstMeetingRequest {
    request_id: String,
    suite_id: String,
    ribbon: bool,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Choice {
    Hello,
    Together,
    Ribbon,
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Intent {
    revision: u64,
    request: Option<FirstMeetingRequest>,
    closed: bool,
}

impl Intent {
    fn replace(
        &mut self,
        request: Option<FirstMeetingRequest>,
        closed: bool,
    ) -> Option<FirstMeetingRequest> {
        self.revision += 1;
        self.closed = closed;
        std::mem::replace(&mut self.request, request)
    }

    fn accepts(&self, revision: u64, choice: Option<Choice>) -> bool {
        if self.closed || self.revision != revision {
            return false;
        }
        match (&self.request, choice) {
            (_, None) => true,
            (Some(request), Some(Choice::Ribbon)) => request.ribbon,
            (Some(_), Some(_)) => true,
            (None, Some(_)) => false,
        }
    }

    fn finish_close(&mut self, hidden: bool, interrupted: bool) -> Option<FirstMeetingRequest> {
        // A failed user close keeps this exact selection available for retry.
        // Takeovers revoke it even if the platform couldn't hide the window.
        if !hidden && !interrupted {
            return None;
        }
        self.replace(None, true)
    }
}

fn report<R: Runtime>(
    manager: &impl Manager<R>,
    request: FirstMeetingRequest,
    choice: Option<Choice>,
) -> Result<(), String> {
    emit_native_event(
        manager,
        MAIN_WINDOW_LABEL,
        MEETING_RESULT,
        serde_json::json!({
            "requestId": request.request_id, "suiteId": request.suite_id, "choice": choice
        }),
    )
}

fn notify<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    manager
        .app_handle()
        .emit_to(PET_QUICK_INPUT_WINDOW_LABEL, INTENT_CHANGED, ())
        .map_err(|error| error.to_string())
}

pub(crate) async fn read<R: Runtime>(manager: &impl Manager<R>) -> Intent {
    let state = manager.state::<PetVisibilityState>();
    let mut intent = state.quick_input.lock().await;
    // A direct native show() or newly constructed WebView has no opening
    // request. Only a confirmed visible window can resume ordinary input.
    if intent.closed
        && manager
            .get_webview_window(PET_QUICK_INPUT_WINDOW_LABEL)
            .is_some_and(|window| window.is_visible().unwrap_or(false))
    {
        intent.replace(None, false);
    }
    intent.clone()
}

pub(crate) async fn open<R: Runtime>(
    manager: &impl Manager<R>,
    request: Option<FirstMeetingRequest>,
) -> Result<(), String> {
    let state = manager.state::<PetVisibilityState>();
    let mut intent = state.quick_input.lock().await;
    show(manager, &mut intent, request)
}

// A native shortcut can arrive on the event loop while another show or hide
// is waiting for that same thread. Never block the event loop on the mutex.
pub(super) fn open_normal<R: Runtime>(manager: &impl Manager<R>) -> Result<(), String> {
    let state = manager.state::<PetVisibilityState>();
    if let Ok(mut intent) = state.quick_input.try_lock() {
        return show(manager, &mut intent, None);
    }
    let app = manager.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = open(&app, None).await {
            crate::commands::diagnostics::append_native_diagnostic_event(
                "quick-input-shortcut-action",
                "warn",
                &error,
            );
        }
    });
    Ok(())
}

fn show<R: Runtime>(
    manager: &impl Manager<R>,
    intent: &mut Intent,
    request: Option<FirstMeetingRequest>,
) -> Result<(), String> {
    if let Some(chat) = manager
        .get_webview_window(PET_CHAT_WINDOW_LABEL)
        .filter(|chat| chat.is_visible().unwrap_or(false))
    {
        if intent.request.is_some() {
            dismiss(manager, intent, None, true)?;
        }
        show_and_focus_webview_window(manager, &chat)?;
        chat.emit(PET_CHAT_FOCUS_COMPOSER_EVENT, ())
            .map_err(|error| error.to_string())?;
        if let Some(request) = request {
            report(manager, request, None)?;
        }
        return Ok(());
    }
    if request.is_some()
        && (get_pet_visibility_reason(manager) != PetVisibilityReason::Visible
            || manager
                .get_webview_window(PET_QUICK_INPUT_WINDOW_LABEL)
                .is_some_and(|window| window.is_visible().unwrap_or(true)))
    {
        return Err("quick-input-occupied".into());
    }
    if let Some(previous) = intent.replace(request, false) {
        report(manager, previous, None)?;
    }
    // The new WebView reads the snapshot after subscribing. A retained one also
    // gets an invalidation before show, even if it was already focused.
    let result = notify(manager)
        .and_then(|()| open_or_focus_tool_window(manager, ToolWindowKind::QuickInput));
    if result.is_err() {
        intent.replace(None, true);
        let _ = notify(manager);
        if let Some(window) = manager.get_webview_window(PET_QUICK_INPUT_WINDOW_LABEL) {
            let _ = window.hide();
            pet_interaction::interrupt_all(manager.app_handle());
        }
    }
    result
}

fn dismiss<R: Runtime>(
    manager: &impl Manager<R>,
    intent: &mut Intent,
    choice: Option<Choice>,
    interrupted: bool,
) -> Result<(), String> {
    let result = match manager.get_webview_window(PET_QUICK_INPUT_WINDOW_LABEL) {
        Some(window) => window
            .hide()
            .and_then(|()| window.is_visible())
            .map_err(|error| error.to_string())
            .and_then(|visible| {
                if visible {
                    Err("quick-input-still-visible".into())
                } else {
                    Ok(())
                }
            }),
        None if interrupted => Ok(()),
        None => Err("quick-input-missing".into()),
    };
    let previous = intent.finish_close(result.is_ok(), interrupted);
    if intent.closed {
        pet_interaction::interrupt_all(manager.app_handle());
        let _ = notify(manager);
    }
    if let Some(request) = previous {
        report(manager, request, choice)?;
    }
    result
}

pub(crate) async fn close<R: Runtime>(
    manager: &impl Manager<R>,
    revision: u64,
    choice: Option<Choice>,
) -> Result<bool, String> {
    let state = manager.state::<PetVisibilityState>();
    let mut intent = state.quick_input.lock().await;
    if !intent.accepts(revision, choice) {
        return Ok(false);
    }
    let interrupted = intent.request.is_some()
        && (is_pet_chat_window_open(manager)
            || get_pet_visibility_reason(manager) != PetVisibilityReason::Visible
            || !manager
                .get_webview_window(PET_QUICK_INPUT_WINDOW_LABEL)
                .is_some_and(|window| window.is_visible().unwrap_or(false)));
    dismiss(
        manager,
        &mut intent,
        if interrupted { None } else { choice },
        interrupted,
    )?;
    Ok(true)
}

pub(crate) async fn cancel<R: Runtime>(
    manager: &impl Manager<R>,
    request: FirstMeetingRequest,
) -> Result<(), String> {
    let state = manager.state::<PetVisibilityState>();
    let mut intent = state.quick_input.lock().await;
    if intent.request.as_ref() == Some(&request) {
        dismiss(manager, &mut intent, None, true)?;
    }
    Ok(())
}

pub(super) fn cancel_if_interrupted<R: Runtime>(manager: &impl Manager<R>) {
    let app = manager.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<PetVisibilityState>();
        let mut intent = state.quick_input.lock().await;
        if intent.request.is_some()
            && (is_pet_chat_window_open(&app)
                || get_pet_visibility_reason(&app) != PetVisibilityReason::Visible)
        {
            let _ = dismiss(&app, &mut intent, None, true);
        }
    });
}

pub(super) fn handle_window_event<R: Runtime>(window: &tauri::Window<R>, event: &WindowEvent) {
    if !matches!(
        window.label(),
        MAIN_WINDOW_LABEL | PET_QUICK_INPUT_WINDOW_LABEL
    ) || !matches!(
        event,
        WindowEvent::Destroyed | WindowEvent::CloseRequested { .. }
    ) {
        return;
    }
    let Some(state) = window.try_state::<PetVisibilityState>() else {
        return;
    };
    let Ok(intent) = state.quick_input.try_lock() else {
        // The event loop cannot wait for a concurrent native show/hide. If
        // destruction won that race, release the outstanding request once
        // the write settles, unless a new window already owns this label.
        if matches!(event, WindowEvent::Destroyed) {
            let app = window.app_handle().clone();
            let label = window.label().to_owned();
            tauri::async_runtime::spawn(async move {
                let state = app.state::<PetVisibilityState>();
                let mut intent = state.quick_input.lock().await;
                if intent.request.is_some() && app.get_webview_window(&label).is_none() {
                    let _ = dismiss(&app, &mut intent, None, true);
                }
            });
        }
        return;
    };
    let Some(request) = intent.request.clone() else {
        return;
    };
    let app = window.app_handle().clone();
    if let WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == MAIN_WINDOW_LABEL {
            return;
        }
        api.prevent_close(); // Keep the real draft on Cmd+W / Alt+F4 too.
        let revision = intent.revision;
        tauri::async_runtime::spawn(async move {
            let _ = close(&app, revision, None).await;
        });
        return;
    }
    tauri::async_runtime::spawn(async move {
        let _ = cancel(&app, request).await;
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(ribbon: bool) -> FirstMeetingRequest {
        FirstMeetingRequest {
            request_id: "request-a".into(),
            suite_id: "default-suite".into(),
            ribbon,
        }
    }

    #[test]
    fn quick_input_only_accepts_choices_available_to_this_opening() {
        let mut intent = Intent::default();
        assert!(!intent.accepts(0, Some(Choice::Hello)));
        intent.replace(Some(request(false)), false);
        assert!(intent.accepts(1, Some(Choice::Hello)));
        assert!(intent.accepts(1, Some(Choice::Together)));
        assert!(!intent.accepts(1, Some(Choice::Ribbon)));
        assert!(serde_json::from_str::<Choice>(r#""free text""#).is_err());
        intent.replace(Some(request(true)), false);
        assert!(intent.accepts(2, Some(Choice::Ribbon)));
        assert_eq!(intent.replace(None, true), Some(request(true)));
        assert!(!intent.accepts(2, Some(Choice::Ribbon)));
        assert!(!intent.accepts(3, None));
    }

    #[test]
    fn quick_input_takeover_invalidates_both_old_submit_and_old_dismiss() {
        let mut intent = Intent::default();
        intent.replace(Some(request(true)), false);
        let revision = intent.revision;
        assert_eq!(intent.replace(None, false), Some(request(true)));
        assert!(!intent.accepts(revision, Some(Choice::Hello)));
        assert!(!intent.accepts(revision, None));
        assert!(intent.accepts(intent.revision, None));
        assert_eq!(intent.replace(None, true), None);
    }

    #[test]
    fn quick_input_hide_failure_is_retryable_until_interrupted() {
        let mut intent = Intent::default();
        intent.replace(Some(request(true)), false);
        let revision = intent.revision;
        assert_eq!(intent.finish_close(false, false), None);
        assert!(intent.accepts(revision, Some(Choice::Ribbon)));
        assert_eq!(intent.finish_close(true, false), Some(request(true)));
        assert!(!intent.accepts(revision, Some(Choice::Ribbon)));

        intent.replace(Some(request(false)), false);
        let revision = intent.revision;
        assert_eq!(intent.finish_close(false, true), Some(request(false)));
        assert!(!intent.accepts(revision, None));
        assert!(intent.closed && intent.request.is_none());
    }
}
