//! Host-owned desktop interaction bridge (ZP-2026-0236).
//!
//! The main pet window reports only bounded event identities. This module
//! resolves the active suite, companion model and author-owned descriptions
//! from the profile, keeps short-lived observations in memory, and runs the
//! optional touch answer with an empty tool set.

use crate::commands::{
    ai, chat_database, chat_turns, policy, preferences, update_quiesce, user_profile,
};
use crate::profile::Profile;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager, Runtime, WebviewWindow};
use tokio::sync::watch;

pub(crate) const INTERRUPT_EVENT: &str = "z-pet://interaction/interrupt";
mod answer;
mod binding;
mod materials;
mod state;
#[cfg(test)]
mod tests;

use answer::*;
use binding::*;
use materials::*;
use state::*;

const TOUCH_COOLDOWN: Duration = Duration::from_secs(15);
const OBSERVATION_TTL: Duration = Duration::from_secs(120);
const SHORT_ANSWER_DEADLINE: Duration = Duration::from_millis(2_300);
const MAX_TEXT_CODEPOINTS: usize = 48;
const MAX_ID_BYTES: usize = 160;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PetInteractionStatusRequest {
    pub(crate) suite_id: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PetInteractionStatus {
    pub(crate) available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) reason: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) provider_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) model_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) model_source: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) occupied: Option<bool>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PetInteractionReportRequest {
    pub(crate) suite_id: String,
    pub(crate) version: String,
    pub(crate) playback_id: u64,
    pub(crate) interaction_id: String,
    pub(crate) action_group_id: String,
    pub(crate) material_id: String,
    pub(crate) kind: String,
    #[serde(default)]
    pub(crate) touches: Vec<String>,
    #[serde(default)]
    pub(crate) total: u32,
    pub(crate) clip_id: Option<String>,
    #[serde(default)]
    pub(crate) at_ms: u64,
    #[serde(default)]
    pub(crate) completed: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PetInteractionConfirmRequest {
    pub(crate) suite_id: String,
    pub(crate) interaction_id: String,
    pub(crate) playback_id: u64,
    pub(crate) line_index: Option<usize>,
    pub(crate) cue_index: Option<usize>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PetInteractionCancelRequest {
    pub(crate) suite_id: String,
    pub(crate) interaction_id: String,
    pub(crate) playback_id: u64,
    #[serde(default)]
    pub(crate) fallback: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PetInteractionReportResult {
    pub(crate) status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) text: Option<String>,
}

fn bounded_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_ID_BYTES
        && value.trim() == value
        && !value.chars().any(char::is_control)
}

fn valid_plain_text(value: &str, max: usize) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty()
        && trimmed.chars().count() <= max
        && !value
            .chars()
            .any(|c| c.is_control() || matches!(c as u32, 0x2028 | 0x2029))
}

fn clean_text(value: &str, max: usize) -> Option<String> {
    let text = value.trim();
    valid_plain_text(value, max).then(|| text.to_owned())
}

fn outcome(status: &'static str) -> PetInteractionReportResult {
    PetInteractionReportResult { status, text: None }
}

fn unavailable() -> Option<&'static str> {
    if !ai::pi_supported_platform() {
        Some("unsupported-platform")
    } else if update_quiesce::is_install_active() || ai::is_shutting_down() {
        Some("app-quiescing")
    } else {
        None
    }
}

fn input_visible<R: Runtime>(app: &tauri::AppHandle<R>) -> bool {
    ["pet-chat", "pet-quick-input"].iter().any(|label| {
        app.get_webview_window(label)
            .is_some_and(|window| window.is_visible().unwrap_or(true))
    })
}

#[tauri::command]
pub(crate) async fn pet_interaction_status(
    window: WebviewWindow,
    request: PetInteractionStatusRequest,
) -> Result<PetInteractionStatus, String> {
    policy::require_command_window(&window, "pet_interaction_status")?;
    let mut result = PetInteractionStatus {
        available: false,
        reason: unavailable(),
        provider_name: None,
        model_name: None,
        model_source: None,
        version: None,
        occupied: Some(false),
    };
    if result.reason.is_some() {
        return Ok(result);
    }
    let input_visible = input_visible(window.app_handle());
    let _guard = crate::commands::suite_lifecycle::read_guard();
    let binding = match resolve(&request.suite_id) {
        Ok(binding) => binding,
        Err(reason) => {
            result.reason = Some(reason);
            return Ok(result);
        }
    };
    let busy = input_visible || binding.target.active_target.is_some();
    result.occupied = Some(busy);
    result.provider_name = Some(binding.provider_name);
    result.model_name = Some(binding.model_name);
    result.model_source = Some(if binding.target.model_selection.is_some() {
        "companion"
    } else {
        "model-pool"
    });
    result.reason = match binding.route.interaction_ready() {
        Err(reason) => Some(reason),
        Ok(false) => Some("missing-credential"),
        Ok(true) if busy => Some("occupied"),
        Ok(true) => None,
    };
    if result.reason.is_none() {
        result.available = true;
        if window.label() == "main" && (binding.flags.touch || binding.flags.activity) {
            result.version = Some(lock_host()?.entry(request.suite_id).or_default().issue(
                &binding.version,
                binding.flags,
                Instant::now(),
            ));
        }
    }
    Ok(result)
}

#[tauri::command]
pub(crate) async fn pet_interaction_report(
    window: WebviewWindow,
    request: PetInteractionReportRequest,
) -> Result<PetInteractionReportResult, String> {
    policy::require_command_window(&window, "pet_interaction_report")?;
    let started = Instant::now();
    if validate_report_request(&request).is_err()
        || !window.is_visible().unwrap_or(false)
        || input_visible(window.app_handle())
    {
        return Ok(outcome("ignored"));
    }
    if unavailable().is_some() {
        return Ok(outcome("fallback"));
    }
    let (binding, messages, mut cancel) = {
        let _guard = crate::commands::suite_lifecycle::read_guard();
        let Ok(binding) = resolve(&request.suite_id) else {
            return Ok(outcome("fallback"));
        };
        if !request.version.starts_with(&binding.version) || binding.target.active_target.is_some()
        {
            return Ok(outcome("ignored"));
        }
        let Ok(group) = find_group(&binding.suite, &request.action_group_id) else {
            return Ok(outcome("ignored"));
        };
        let Ok(material) = find_material(group, &request.material_id) else {
            return Ok(outcome("ignored"));
        };
        if request.kind == "activity" {
            if !binding.flags.activity
                || !activity_material_is_valid(&binding.suite, group, material, &request)
            {
                return Ok(outcome("ignored"));
            }
            let description = activity_description(
                group,
                &request.material_id,
                request.clip_id.as_deref(),
                request.at_ms,
                request.completed,
            );
            let mut host = lock_host()?;
            let Some(state) = host.get_mut(&request.suite_id) else {
                return Ok(outcome("ignored"));
            };
            return Ok(state.activity(request, description, Instant::now()));
        }
        let Some(trigger) = request.touches.last().and_then(|part| touch_trigger(part)) else {
            return Ok(outcome("ignored"));
        };
        if !binding.flags.touch
            || !group_bound_to_trigger(&binding.suite, trigger, &request.action_group_id)
        {
            return Ok(outcome("ignored"));
        }
        let ready = binding.route.interaction_ready() == Ok(true);
        let cancel = {
            let mut host = lock_host()?;
            let Some(state) = host.get_mut(&request.suite_id) else {
                return Ok(outcome("ignored"));
            };
            match state.start_touch(&request, trigger, ready, Instant::now()) {
                Ok(cancel) => cancel,
                Err(status) => return Ok(outcome(status)),
            }
        };
        let messages = touch_prompt(
            &binding.suite,
            group,
            &request,
            &binding.target.conversation_id,
        );
        (binding, messages, cancel)
    };
    let answer = binding
        .route
        .touch_answer(messages, binding.context_window, &mut cancel);
    let result = tokio::time::timeout_at((started + SHORT_ANSWER_DEADLINE).into(), answer)
        .await
        .unwrap_or(Err("request-timeout"))
        .and_then(|text| normalize_short_answer(&text));
    let visible = window.is_visible().unwrap_or(false) && !input_visible(window.app_handle());
    let _guard = crate::commands::suite_lifecycle::read_guard();
    let current = !*cancel.borrow()
        && unavailable().is_none()
        && visible
        && resolve(&request.suite_id).is_ok_and(|next| {
            next.version == binding.version
                && next.flags.touch
                && next.target.active_target.is_none()
        });
    let reason = match &result {
        Ok(Some(_)) => "reply",
        Ok(None) => "silent",
        Err(reason) => *reason,
    };
    let response = {
        let mut host = lock_host()?;
        let Some(state) = host.get_mut(&request.suite_id) else {
            return Ok(outcome("ignored"));
        };
        state.finish_touch(&request, if current { result } else { Ok(None) })
    };
    drop(_guard);
    let response = if current {
        response
    } else {
        outcome("ignored")
    };
    crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
        "pet-interaction",
        "info",
        "touch-answer",
        Some(if response.status == "ignored" {
            "cancelled"
        } else {
            reason
        }),
        Some(json!({"durationMs":started.elapsed().as_millis(),"count":request.total})),
    );
    Ok(response)
}

#[tauri::command]
pub(crate) fn pet_interaction_confirm(
    window: WebviewWindow,
    request: PetInteractionConfirmRequest,
) -> Result<(), String> {
    policy::require_command_window(&window, "pet_interaction_confirm")?;
    if !bounded_id(&request.interaction_id) || !window.is_visible().unwrap_or(false) {
        return Ok(());
    }
    let _guard = crate::commands::suite_lifecycle::read_guard();
    let Ok(binding) = resolve(&request.suite_id) else {
        return Ok(());
    };
    if let Some(state) = lock_host()?.get_mut(&request.suite_id) {
        state.confirm(&request, &binding.suite, &binding.version, binding.flags);
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn pet_interaction_cancel(
    window: WebviewWindow,
    request: PetInteractionCancelRequest,
) -> Result<(), String> {
    policy::require_command_window(&window, "pet_interaction_cancel")?;
    if !bounded_id(&request.interaction_id) {
        return Ok(());
    }
    if let Some(state) = lock_host()?.get_mut(&request.suite_id) {
        state.cancel(request, Instant::now());
    }
    Ok(())
}

pub(crate) fn interrupt_all<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Ok(mut host) = lock_host() {
        for state in host.values_mut() {
            state.interrupt();
        }
    }
    let _ = app.emit_to("main", INTERRUPT_EVENT, ());
}

pub(crate) fn invalidate_all<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Ok(mut host) = lock_host() {
        for state in host.values_mut() {
            state.clear_disabled(Flags::default());
        }
    }
    let _ = app.emit_to("main", INTERRUPT_EVENT, ());
}

pub(crate) fn settings_committed<R: Runtime>(
    app: &tauri::AppHandle<R>,
    previous: &Value,
    next: &Value,
) {
    let Ok(host) = lock_host() else {
        return;
    };
    let suites = host
        .iter()
        .filter(|(_, state)| state.has_observations())
        .map(|(id, _)| id.clone())
        .collect::<Vec<_>>();
    drop(host);
    for suite in suites {
        let Some(target) = chat_turns::interaction_companion_target(&suite).ok() else {
            continue;
        };
        let saved = target.model_selection.as_ref();
        let before = resolve_model(previous, saved, target.exists)
            .ok()
            .map(|m| (m.route, m.model));
        let after = resolve_model(next, saved, target.exists)
            .ok()
            .map(|m| (m.route, m.model));
        if before != after {
            if let Ok(mut host) = lock_host() {
                if let Some(state) = host.get_mut(&suite) {
                    state.clear_disabled(Flags::default());
                    drop(host);
                    let _ = app.emit_to("main", INTERRUPT_EVENT, ());
                }
            }
        }
    }
}

pub(crate) fn preferences_committed<R: Runtime>(
    app: &tauri::AppHandle<R>,
    previous: &Value,
    next: &Value,
) {
    if suite_changed(previous, next) {
        return invalidate_all(app);
    }
    if previous["petInteractions"] != next["petInteractions"] {
        if let Ok(mut host) = lock_host() {
            for (id, state) in host.iter_mut() {
                state.clear_disabled(interaction_flags(next, id));
            }
        }
    }
}

pub(crate) fn admitted<R: Runtime>(
    app: &tauri::AppHandle<R>,
    suite_id: &str,
    conversation_id: &str,
    route: &ai::HostedPiRoute,
    fresh: bool,
) -> Option<String> {
    // Detach under the memory lock before any further I/O. A failed recheck
    // discards this turn's detached snapshot, never the next playback.
    let snapshot = lock_host().ok()?.get_mut(suite_id).and_then(|state| {
        state.interrupt();
        (fresh && state.has_observations()).then(|| state.detach())
    });
    let _ = app.emit_to("main", INTERRUPT_EVENT, ());
    let mut snapshot = snapshot?;
    let binding = resolve(suite_id).ok()?;
    if binding.target.conversation_id != conversation_id
        || !route.matches_interaction_route(&binding.route)
    {
        return None;
    }
    snapshot.take(&binding.version, binding.flags)
}
