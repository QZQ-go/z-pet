mod hosted;
mod pi;
mod registry;
pub(crate) use hosted::{run_hosted_pi, HostedPiRoute};
use super::chat_diagnostics;
use super::credentials::ai_get_local_credential_for_ref;
use super::routing::{
    create_ai_chat_command_error, missing_openai_base_url_error,
    normalize_legacy_ai_provider_input, openai_compatible_route_missing_base_url,
    resolve_native_ai_api_format, validate_ai_provider_id,
};
use super::types::{
    is_ai_credential_required, AiChatCommandError, AiModelRequestOptions, AiNativeChatError,
    AiTextOnlyChatMessage, OpenAiPetActionSuggestion,
};
use crate::commands::assistant::{self, TaskGuard};
use serde::Serialize;
use serde_json;
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{Manager, Window};
use tokio::time::timeout;

const STREAM_TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiStreamEvent {
    pub request_id: String,
    #[serde(rename = "type")]
    pub event_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intent: Option<OpenAiPetActionSuggestion>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub execution_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outcome: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cancellation_reason: Option<String>,
}

pub(crate) fn cancel_streams_for_window(window: &str) {
    registry::registry().cancel_window(window);
}
pub(crate) fn cancel_stream_for_request(owner: &str, request_id: &str) -> bool {
    registry::registry().cancel(owner, request_id)
}
pub(crate) fn active_stream_requests_for_suite(suite_key: &str) -> Vec<String> {
    registry::registry().request_ids_for_suite(suite_key)
}
pub(crate) fn is_suite_stream_request_active(suite_key: &str, request_id: &str) -> bool {
    registry::registry().is_active_for_suite(suite_key, request_id)
}
pub(crate) async fn wait_for_suite_stream_request_drain(
    suite_key: &str,
    request_id: &str,
    timeout: Duration,
) -> bool {
    tokio::time::timeout(timeout, async {
        while is_suite_stream_request_active(suite_key, request_id) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .is_ok()
}
pub(crate) fn cancel_stream_for_suite_request(
    suite_key: &str,
    request_id: &str,
) -> Result<String, &'static str> {
    registry::registry().cancel_for_suite(suite_key, request_id)
}
#[cfg(test)]
pub(crate) fn cancellation_reason(owner: &str, request_id: &str) -> Option<&'static str> {
    registry::registry().cancellation_reason(owner, request_id)
}
#[cfg(test)]
pub(crate) fn register_test_stream_for_suite(
    owner: &str,
    request_id: &str,
    suite_key: &str,
) -> Result<registry::Registration<'static>, super::types::AiNativeChatError> {
    registry::registry().register_for_suite(owner, request_id, Some(suite_key))
}
pub(crate) fn shutdown_streams() {
    registry::registry().shutdown();
}

pub(crate) fn wait_for_stream_shutdown() {
    // Foreground shell children need their cancellation cleanup before the host exits.
    let _ = registry::registry().wait_for_drain(Duration::from_secs(3));
}

pub(crate) fn is_shutting_down() -> bool {
    registry::registry().is_shutting_down()
}

pub(crate) fn has_active_streams() -> bool {
    registry::registry().has_active_requests()
}

pub(crate) fn register_generated_request(
    owner: &str,
    prefix: &str,
) -> Result<(String, registry::Registration<'static>), super::types::AiNativeChatError> {
    let request_id = registry::generated_request_id(prefix);
    let registration = registry::registry().register(owner, &request_id)?;
    Ok((request_id, registration))
}

fn register_suite_request(
    owner: &str,
    request_id: &str,
    suite_id: &str,
) -> Result<registry::Registration<'static>, super::types::AiNativeChatError> {
    assistant::with_suite_stream_admission(suite_id, |suite_key| {
        registry::registry().register_for_suite(owner, request_id, Some(suite_key))
    })
    .map_err(|_| super::types::AiNativeChatError::with_stage("provider-unavailable", "request-build"))?
}

#[tauri::command]
pub(crate) fn cancel_chat(window: Window, request_id: String) -> bool {
    cancel_stream_for_request(window.label(), &request_id)
}

/// ZP-2026-0159 C: frontend-supplied snapshot of the configured
/// image-understanding purpose. Normalized once on entry; the task freezes
/// the resulting route for the whole request even if settings change mid-turn.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ImageAnalysisRouteArgs {
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    base_url: Option<String>,
    service_preset_id: Option<String>,
    credential_policy: Option<String>,
    credential_ref: Option<String>,
}

impl ImageAnalysisRouteArgs {
    fn into_route(self) -> super::ImageAnalysisRoute {
        let (provider_id, api_format, base_url, _) =
            normalize_legacy_ai_provider_input(self.provider_id, self.api_format, self.base_url);
        let api_format = resolve_native_ai_api_format(&provider_id, api_format);
        super::ImageAnalysisRoute {
            provider_id,
            model_id: self.model_id,
            api_format,
            base_url,
            service_preset_id: self.service_preset_id,
            credential_policy: self.credential_policy,
            credential_ref: self.credential_ref,
        }
    }
}

#[tauri::command]
pub(crate) async fn stream_chat(
    window: Window,
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    enable_pet_action_tools: Option<bool>,
    suite_id: Option<String>,
    skills_snapshot_id: Option<String>,
    conversation_id: Option<String>,
    message_id: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    request_id: String,
    on_event: Channel<AiStreamEvent>,
    service_preset_id: Option<String>,
    model_supports_images: Option<bool>,
    image_analysis: Option<ImageAnalysisRouteArgs>,
    model_request_options: AiModelRequestOptions,
) -> Result<(), AiChatCommandError> {
    let owner = window.label().to_string();
    // Native owns workspace, grants and execution identity. Chat origin IDs only locate the UI turn.
    let (normalized_provider, normalized_format, normalized_base, _) =
        normalize_legacy_ai_provider_input(
            provider_id.clone(),
            api_format.clone(),
            base_url.clone(),
        );
    let normalized_format = resolve_native_ai_api_format(&normalized_provider, normalized_format);
    // The quick input is a first-class assistant entry point. It uses the
    // same suite-scoped task store and permission policy as the full chat.
    // Image turns also open assistant tasks on image-capable routes
    // (ZP-2026-0158 D); the request projection carries bounded image parts
    // with attachment identity and elided diagnostics.
    let assistant_candidate = matches!(owner.as_str(), "pet-chat" | "pet-quick-input")
        && suite_id.is_some()
        && super::pi_transport::selected(
            &normalized_provider,
            &model_id,
            &normalized_format,
            normalized_base.as_deref(),
        )
        && super::pi_transport::supports_request(
            &normalized_provider,
            &normalized_format,
            enable_pet_action_tools.unwrap_or(false),
            &messages,
        );
    let pet_feedback = pi::pet_feedback_enabled(&owner);
    // Application tools need the full chat window's host UI (pickers, confirm
    // cards, preferences service); quick input keeps the plain work tools only.
    let app_tools = owner == "pet-chat";
    let registration = (if matches!(owner.as_str(), "pet-chat" | "pet-quick-input") {
        match suite_id.as_deref() {
            Some(suite_id) => register_suite_request(&owner, &request_id, suite_id),
            None => registry::registry().register(&owner, &request_id),
        }
    } else {
        registry::registry().register(&owner, &request_id)
    })
    .map_err(|e| {
            command_error(
                &provider_id,
                &model_id,
                Some(normalized_format.as_str()),
                base_url.as_deref(),
                e,
            )
        })?;
    let mut cancel = registration.receiver.clone();
    let assistant_eligible = assistant_candidate
        && tokio::select! {
            biased;
            _ = cancel.changed() => false,
            result = super::pi_runtime::resolve() => result.is_ok(),
        };
    send(
        &on_event,
        AiStreamEvent {
            request_id: request_id.clone(),
            event_type: "started".into(),
            delta: None,
            intent: None,
            execution_id: None,
            category: None,
            outcome: None,
            source: None,
            cancellation_reason: None,
        },
    )
    .map_err(|_| {
        command_error(
            &provider_id,
            &model_id,
            Some(normalized_format.as_str()),
            base_url.as_deref(),
            AiNativeChatError::with_stage("channel-send-failed", "channel"),
        )
    })?;
    let mut task = if assistant_eligible {
        chat_diagnostics::record("assistant-task-start", serde_json::json!({}));
        let user_request = messages
            .iter()
            .rev()
            .find(|message| message.role == "user")
            .map(super::messages::ai_chat_message_text_content)
            .unwrap_or_default();
        Some(
            assistant::begin_task(
                window.app_handle(),
                suite_id.as_deref().unwrap(),
                &request_id,
                &owner,
                &user_request,
                conversation_id.as_deref(),
                message_id.as_deref(),
                skills_snapshot_id.as_deref(),
            )
            .map_err(|code| {
                command_error(
                    &provider_id,
                    &model_id,
                    Some(normalized_format.as_str()),
                    base_url.as_deref(),
                    AiNativeChatError::with_stage(code, "request-build"),
                )
            })?,
        )
    } else {
        None
    };
    // ZP-2026-0159 C: freeze the delegated-analysis route on the task before
    // the first provider byte. In-flight turns keep this snapshot even if the
    // user reconfigures the purpose mid-request.
    let image_analysis_route = if task.is_some() {
        image_analysis.map(ImageAnalysisRouteArgs::into_route)
    } else {
        None
    };
    if let (Some(task), Some(route)) = (task.as_mut(), image_analysis_route.clone()) {
        task.set_image_analysis(Some(route));
    }
    let has_task = task.is_some();
    let image_analysis_ready = image_analysis_route.is_some();
    let future = stream_impl(
        &mut cancel,
        &on_event,
        &request_id,
        provider_id.clone(),
        model_id.clone(),
        api_format.clone(),
        credential_ref,
        credential_policy,
        base_url.clone(),
        enable_pet_action_tools.unwrap_or(false),
        messages,
        task.as_mut(),
        pet_feedback,
        app_tools && has_task,
        service_preset_id,
        model_supports_images,
        image_analysis_ready,
        model_request_options,
    );
    // Pi applies an active-time deadline around worker IO. Approval waits must not expire a user task.
    let result = if has_task {
        Ok(future.await)
    } else {
        timeout(STREAM_TIMEOUT, future).await
    };
    let cancellation_reason = registry::registry().cancellation_reason(&owner, &request_id);
    if let Some(task) = task.as_mut() {
        task.finish(match &result {
            Ok(Ok(())) => "completed",
            Ok(Err(StreamError::Cancelled)) if cancellation_reason == Some("suite-switch") => {
                "interrupted"
            }
            Ok(Err(StreamError::Cancelled)) => "cancelled",
            _ => "failed",
        });
    }

    drop(registration);
    match result {
        Ok(Ok(())) => Ok(()),
        Ok(Err(StreamError::Cancelled)) => {
            let _ = send(
                &on_event,
                AiStreamEvent {
                    request_id,
                    event_type: "cancelled".into(),
                    delta: None,
                    intent: None,
                    execution_id: None,
                    category: None,
                    outcome: None,
                    source: None,
                    cancellation_reason: cancellation_reason.map(str::to_owned),
                },
            );
            Ok(())
        }
        Ok(Err(StreamError::Channel)) => Err(command_error(
            &provider_id,
            &model_id,
            Some(normalized_format.as_str()),
            base_url.as_deref(),
            AiNativeChatError::with_stage("channel-send-failed", "channel"),
        )),
        Ok(Err(StreamError::Native(e))) => Err(command_error(
            &provider_id,
            &model_id,
            Some(normalized_format.as_str()),
            base_url.as_deref(),
            e,
        )),
        Err(_) => Err(command_error(
            &provider_id,
            &model_id,
            Some(normalized_format.as_str()),
            base_url.as_deref(),
            AiNativeChatError::new("request-timeout"),
        )),
    }
}

#[derive(Debug)]
enum StreamError {
    Cancelled,
    Channel,
    Native(AiNativeChatError),
}
fn command_error(
    provider: &str,
    model: &str,
    format: Option<&str>,
    base: Option<&str>,
    e: AiNativeChatError,
) -> AiChatCommandError {
    create_ai_chat_command_error(
        provider,
        model,
        format.unwrap_or("openai-responses"),
        base,
        e,
    )
}
trait StreamEventSink: Sync {
    fn send_event(&self, event: AiStreamEvent) -> Result<(), ()>;
}

impl StreamEventSink for Channel<AiStreamEvent> {
    fn send_event(&self, event: AiStreamEvent) -> Result<(), ()> {
        self.send(event).map_err(|_| ())
    }
}

fn send(sink: &dyn StreamEventSink, event: AiStreamEvent) -> Result<(), ()> {
    if let Some(delta) = &event.delta {
        chat_diagnostics::reply_delta(delta);
    }
    if matches!(
        event.event_type.as_str(),
        "started" | "completed" | "cancelled" | "chat-execution-started" | "chat-execution-ended"
    ) {
        chat_diagnostics::record(
            &event.event_type,
            serde_json::json!({"executionId":event.execution_id,"outcome":event.outcome}),
        );
    }
    sink.send_event(event)
}

async fn stream_impl(
    cancel: &mut tokio::sync::watch::Receiver<bool>,
    sink: &dyn StreamEventSink,
    request_id: &str,
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    tools: bool,
    messages: Vec<AiTextOnlyChatMessage>,
    mut task: Option<&mut TaskGuard>,
    pet_feedback: bool,
    app_tools: bool,
    service_preset_id: Option<String>,
    model_supports_images: Option<bool>,
    image_analysis_ready: bool,
    model_request_options: AiModelRequestOptions,
) -> Result<(), StreamError> {
    let (provider_id, fmt, base_url, legacy) =
        normalize_legacy_ai_provider_input(provider_id, api_format, base_url);
    let provider_id = validate_native(&provider_id).map_err(StreamError::Native)?;
    let resolved = resolve_native_ai_api_format(&provider_id, fmt.clone());
    if model_id.trim().is_empty() || messages.is_empty() {
        return Err(StreamError::Native(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        )));
    }
    if openai_compatible_route_missing_base_url(&provider_id, &resolved, base_url.as_deref()) {
        return Err(StreamError::Native(missing_openai_base_url_error()));
    }
    let required = is_ai_credential_required(credential_policy.as_deref());
    // ZP-2026-0159 B: image tools exist only for owned assistant tasks whose
    // route carries explicit vision metadata; the frontend resolves that
    // capability from model settings, never from the model name.
    let image_tools = task.is_some() && model_supports_images == Some(true);
    let creds = if credential_policy.as_deref() == Some("none") {
        vec![String::new()]
    } else {
        ai_get_local_credential_for_ref(credential_ref, provider_id.clone(), legacy)
            .map_err(|e| StreamError::Native(AiNativeChatError::with_stage(e, "credential")))?
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .into_iter()
            .collect::<Vec<_>>()
    };
    if creds.is_empty()
        && !required
        && provider_id == "openai-compatible"
        && matches!(
            resolved.as_str(),
            "openai-chat-completions" | "openai-responses"
        )
    {
        return stream_request_with_policy(
            cancel,
            sink,
            request_id,
            &provider_id,
            &model_id,
            &resolved,
            base_url.as_deref(),
            String::new(),
            tools,
            messages,
            task.as_deref_mut(),
            pet_feedback,
            app_tools,
            service_preset_id.as_deref(),
            credential_policy.as_deref(),
            image_tools,
            image_analysis_ready,
            model_request_options.clone(),
        )
        .await;
    }
    if creds.is_empty() {
        return Err(StreamError::Native(AiNativeChatError::with_stage(
            "missing-credential",
            "credential",
        )));
    }
    let mut last = None;
    for cred in creds {
        match stream_request_with_policy(
            cancel,
            sink,
            request_id,
            &provider_id,
            &model_id,
            &resolved,
            base_url.as_deref(),
            cred,
            tools,
            messages.clone(),
            task.as_deref_mut(),
            pet_feedback,
            app_tools,
            service_preset_id.as_deref(),
            credential_policy.as_deref(),
            image_tools,
            image_analysis_ready,
            model_request_options.clone(),
        )
        .await
        {
            Ok(v) => return Ok(v),
            Err(StreamError::Native(e)) if e.kind == "invalid-credential" => last = Some(e),
            Err(e) => return Err(e),
        }
    }
    Err(StreamError::Native(last.unwrap_or_else(|| {
        AiNativeChatError::new("invalid-credential")
    })))
}
fn validate_native(id: &str) -> Result<String, AiNativeChatError> {
    validate_ai_provider_id(id)
        .map(str::to_string)
        .map_err(|e| AiNativeChatError::with_stage(e, "request-build"))
}

async fn stream_request_with_policy(
    cancel: &mut tokio::sync::watch::Receiver<bool>,
    sink: &dyn StreamEventSink,
    request_id: &str,
    provider: &str,
    model: &str,
    format: &str,
    base: Option<&str>,
    key: String,
    tools: bool,
    messages: Vec<AiTextOnlyChatMessage>,
    mut task: Option<&mut TaskGuard>,
    pet_feedback: bool,
    app_tools: bool,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
    image_tools: bool,
    image_analysis_ready: bool,
    model_request_options: AiModelRequestOptions,
) -> Result<(), StreamError> {
    if *cancel.borrow() {
        return Err(StreamError::Cancelled);
    }
    chat_diagnostics::register_secret(&key);
    if chat_diagnostics::is_detailed() {
        chat_diagnostics::record(
            "request-assembled",
            serde_json::json!({"apiFormat":format,"baseUrl":base,"model":model,"messages":chat_diagnostics::messages(&messages)}),
        );
    }
    let pi_selected =
        task.is_some() || super::pi_transport::selected(provider, model, format, base);
    if pi_selected && tools {
        return Err(StreamError::Native(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        )));
    }
    if pi_selected && super::pi_transport::supports_chat_request(provider, format, tools, &messages)
    {
        chat_diagnostics::record("backend-selected", serde_json::json!({"backend":"pi"}));
        return pi::stream_request_with_preset(
            cancel,
            sink,
            request_id,
            model,
            key,
            messages,
            tools,
            task.as_deref_mut(),
            pet_feedback,
            app_tools,
            image_tools,
            image_analysis_ready,
            base,
            service_preset_id,
            credential_policy,
            provider,
            format,
            model_request_options,
        )
        .await;
    }
    // ZP-2026-0129 retirement: the genai and hand-written native HTTP/SSE
    // executors are gone. Requests that Pi cannot serve (unsupported build
    // target, tool-enabled turns, or an invalid route) fail fast instead of
    // silently replaying onto a second backend.
    chat_diagnostics::record(
        "backend-selected",
        serde_json::json!({"backend":"pi", "fallbackReason":"pi-route-unsupported"}),
    );
    Err(StreamError::Native(AiNativeChatError::with_stage(
        if tools {
            "unsupported-capability"
        } else {
            "provider-unavailable"
        },
        "request-build",
    )))
}
