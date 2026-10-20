mod genai;
mod pi;
mod registry;
#[cfg(test)]
mod tests;
use super::chat_diagnostics;
use super::credentials::ai_get_local_credential_for_ref;
use super::messages::{
    create_openai_chat_completions_messages, create_openai_responses_instructions_and_input,
};
use super::providers::{
    anthropic_messages_url, create_anthropic_messages, create_gemini_generate_content_messages,
    gemini_stream_generate_content_url, openai_chat_completions_url,
};
use super::routing::{
    create_ai_chat_command_error, map_ai_http_status, map_ai_transport_error,
    missing_openai_base_url_error, normalize_legacy_ai_provider_input,
    normalize_openai_compatible_base_url, openai_compatible_route_missing_base_url,
    opencode_go_session_header, resolve_native_ai_api_format, validate_ai_provider_id,
};
use super::types::{
    is_ai_credential_required, AiChatCommandError, AiNativeChatError, AiTextOnlyChatMessage,
    OpenAiPetActionSuggestion,
};
use crate::commands::assistant::{self, TaskGuard};
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{Manager, Window};
use tokio::time::timeout;

const STREAM_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_STREAM_BYTES: usize = super::response_budget::MAX_RESPONSE_BODY_BYTES;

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
}

pub(crate) fn cancel_streams_for_window(window: &str) {
    registry::registry().cancel_window(window);
}
pub(crate) fn cancel_all_streams() {
    registry::registry().cancel_all();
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

#[tauri::command]
pub(crate) fn cancel_chat(window: Window, request_id: String) -> bool {
    registry::registry().cancel(window.label(), &request_id)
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
    conversation_id: Option<String>,
    message_id: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    request_id: String,
    on_event: Channel<AiStreamEvent>,
    service_preset_id: Option<String>,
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
    // Image turns stay on the plain chat route; the assistant prompt
    // projection is text-only, so supports_request keeps rejecting them here.
    let assistant_candidate = matches!(owner.as_str(), "pet-chat" | "pet-quick-input")
        && suite_id.is_some()
        && super::pi_transport::assistant_route_allowed(
            &normalized_provider,
            &model_id,
            &normalized_format,
            normalized_base.as_deref(),
        )
        && super::pi_transport::supports_request(
            enable_pet_action_tools.unwrap_or(false),
            &messages,
        );
    let pet_feedback = pi::pet_feedback_enabled(&owner);
    // Application tools need the full chat window's host UI (pickers, confirm
    // cards, preferences service); quick input keeps the plain work tools only.
    let app_tools = owner == "pet-chat";
    let registration = registry::registry()
        .register(&owner, &request_id)
        .map_err(|e| {
            command_error(
                &provider_id,
                &model_id,
                api_format.as_deref(),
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
        },
    )
    .map_err(|_| {
        command_error(
            &provider_id,
            &model_id,
            api_format.as_deref(),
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
            )
            .map_err(|code| {
                command_error(
                    &provider_id,
                    &model_id,
                    api_format.as_deref(),
                    base_url.as_deref(),
                    AiNativeChatError::with_stage(code, "request-build"),
                )
            })?,
        )
    } else {
        None
    };
    let has_task = task.is_some();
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
    );
    // Pi applies an active-time deadline around worker IO. Approval waits must not expire a user task.
    let result = if has_task {
        Ok(future.await)
    } else {
        timeout(STREAM_TIMEOUT, future).await
    };
    if let Some(task) = task.as_mut() {
        task.finish(match &result {
            Ok(Ok(())) => "completed",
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
                },
            );
            Ok(())
        }
        Ok(Err(StreamError::Channel)) => Err(command_error(
            &provider_id,
            &model_id,
            api_format.as_deref(),
            base_url.as_deref(),
            AiNativeChatError::with_stage("channel-send-failed", "channel"),
        )),
        Ok(Err(StreamError::Native(e))) => Err(command_error(
            &provider_id,
            &model_id,
            api_format.as_deref(),
            base_url.as_deref(),
            e,
        )),
        Err(_) => Err(command_error(
            &provider_id,
            &model_id,
            api_format.as_deref(),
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
        format.unwrap_or("ai-sdk-adapter-fallback"),
        base,
        e,
    )
}
fn send(channel: &Channel<AiStreamEvent>, event: AiStreamEvent) -> Result<(), ()> {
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
    channel.send(event).map_err(|_| ())
}

async fn stream_impl(
    cancel: &mut tokio::sync::watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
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
            channel,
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
            channel,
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

async fn stream_request(
    cancel: &mut tokio::sync::watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
    request_id: &str,
    provider: &str,
    model: &str,
    format: &str,
    base: Option<&str>,
    key: String,
    tools: bool,
    messages: Vec<AiTextOnlyChatMessage>,
    task: Option<&mut TaskGuard>,
    pet_feedback: bool,
    app_tools: bool,
    service_preset_id: Option<&str>,
) -> Result<(), StreamError> {
    stream_request_with_policy(
        cancel,
        channel,
        request_id,
        provider,
        model,
        format,
        base,
        key,
        tools,
        messages,
        task,
        pet_feedback,
        app_tools,
        service_preset_id,
        None,
    )
    .await
}

async fn stream_request_with_policy(
    cancel: &mut tokio::sync::watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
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
    if pi_selected
        && super::pi_transport::supports_chat_request(provider, format, tools, &messages)
    {
        chat_diagnostics::record("backend-selected", serde_json::json!({"backend":"pi"}));
        return pi::stream_request_with_preset(
            cancel,
            channel,
            request_id,
            model,
            key,
            messages,
            tools,
            task.as_deref_mut(),
            pet_feedback,
            app_tools,
            base,
            service_preset_id,
            credential_policy,
            provider,
            format,
        )
        .await;
    }
    let fallback_reason =
        super::genai_transport::fallback_reason(provider, model, format, base, tools);
    if fallback_reason.is_none() {
        chat_diagnostics::record("backend-selected", serde_json::json!({"backend":"genai"}));
        return genai::stream_request(
            cancel, channel, request_id, provider, format, model, base, key, messages,
        )
        .await;
    }
    chat_diagnostics::record(
        "backend-selected",
        serde_json::json!({"backend":"native-http", "fallbackReason":fallback_reason}),
    );
    // Cancel the entire legacy network future, including silent first-byte and
    // body reads. The parser's per-chunk checks alone cannot interrupt those.
    let mut network_cancel = cancel.clone();
    tokio::select! {
        biased;
        _ = network_cancel.changed() => Err(StreamError::Cancelled),
        result = stream_native_http(cancel, channel, request_id, provider, model, format, base, key, tools, messages) => result,
    }
}

async fn stream_native_http(
    cancel: &mut tokio::sync::watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
    request_id: &str,
    provider: &str,
    model: &str,
    format: &str,
    base: Option<&str>,
    key: String,
    tools: bool,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<(), StreamError> {
    let (url, body, headers) = build_request(provider, model, format, base, key, tools, messages)
        .map_err(StreamError::Native)?;
    if chat_diagnostics::is_detailed() {
        chat_diagnostics::record(
            "request-body",
            serde_json::json!({"url":url,"body":chat_diagnostics::without_images(&body)}),
        );
    }
    let client = reqwest::Client::builder()
        .user_agent(super::types::AI_HTTP_USER_AGENT)
        .build()
        .map_err(|_| StreamError::Native(AiNativeChatError::new("provider-unavailable")))?;
    let mut req = client.post(url).json(&body);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let response = req.send().await.map_err(|e| {
        chat_diagnostics::record(
            "transport-error",
            serde_json::json!({"outcome":"failed","detail":e.to_string()}),
        );
        StreamError::Native(AiNativeChatError::new(map_ai_transport_error(e)))
    })?;
    let status = response.status();
    chat_diagnostics::record(
        "http-response",
        serde_json::json!({"statusCode":status.as_u16()}),
    );
    if !status.is_success() {
        let b = bounded_text(response).await.map_err(StreamError::Native)?;
        chat_diagnostics::record(
            "http-error",
            serde_json::json!({"outcome":"failed","statusCode":status.as_u16(),"body":b}),
        );
        return Err(StreamError::Native(AiNativeChatError::with_status(
            map_ai_http_status(status, &b),
            status.as_u16(),
        )));
    }
    let event_stream = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.to_ascii_lowercase().contains("text/event-stream"));
    if event_stream {
        parse_sse(cancel, channel, request_id, format, response).await?;
    } else {
        let body = bounded_text(response).await.map_err(StreamError::Native)?;
        if chat_diagnostics::is_detailed() {
            chat_diagnostics::record("response-body", serde_json::json!({"body":body}));
        }
        let text = parse_json_text(format, &body);
        if text.is_empty() {
            return Err(StreamError::Native(AiNativeChatError::new(
                "provider-unavailable",
            )));
        }
        if *cancel.borrow() {
            return Err(StreamError::Cancelled);
        }
        send(
            channel,
            AiStreamEvent {
                request_id: request_id.into(),
                event_type: "text-delta".into(),
                delta: Some(text),
                intent: None,
                execution_id: None,
                category: None,
                outcome: None,
                source: None,
            },
        )
        .map_err(|_| StreamError::Channel)?;
    }
    if *cancel.borrow() {
        return Err(StreamError::Cancelled);
    }
    send(
        channel,
        AiStreamEvent {
            request_id: request_id.into(),
            event_type: "completed".into(),
            delta: None,
            intent: None,
            execution_id: None,
            category: None,
            outcome: None,
            source: None,
        },
    )
    .map_err(|_| StreamError::Channel)?;
    Ok(())
}

async fn bounded_text(response: reqwest::Response) -> Result<String, AiNativeChatError> {
    let mut response = response;
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(map_ai_transport_error)
        .map_err(AiNativeChatError::from)?
    {
        if bytes.len() + chunk.len() > MAX_STREAM_BYTES {
            chat_diagnostics::record(
                "response-limit",
                serde_json::json!({"outcome":"failed","causeCode":"response-byte-limit"}),
            );
            return Err(AiNativeChatError::with_stage(
                "response-byte-limit",
                "stream-parse",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn build_request(
    _provider: &str,
    model: &str,
    format: &str,
    base: Option<&str>,
    key: String,
    _tools: bool,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<(String, Value, Vec<(&'static str, String)>), AiNativeChatError> {
    let mut headers = Vec::new();
    let (url, body) = match format {
        "openai-responses" => {
            let Some(normalized_base_url) =
                normalize_openai_compatible_base_url(base.map(str::to_string))
            else {
                return Err(missing_openai_base_url_error());
            };
            let (ins, input) = create_openai_responses_instructions_and_input(messages)
                .map_err(AiNativeChatError::from)?;
            let body = serde_json::json!({"model":model,"instructions":ins,"input":input,"reasoning":{"effort":"high"},"store":false,"stream":true});
            (format!("{}/responses", normalized_base_url), body)
        }
        "openai-chat-completions" => {
            let Some(normalized_base_url) =
                normalize_openai_compatible_base_url(base.map(str::to_string))
            else {
                return Err(missing_openai_base_url_error());
            };
            let msgs = create_openai_chat_completions_messages(messages)
                .map_err(AiNativeChatError::from)?;
            if let Some(session_id) = opencode_go_session_header(&normalized_base_url) {
                headers.push(("x-opencode-session", session_id.into()));
            }
            (
                openai_chat_completions_url(&normalized_base_url),
                serde_json::json!({"model":model,"messages":msgs,"stream":true}),
            )
        }
        "anthropic-messages" => {
            let (system, msgs) =
                create_anthropic_messages(messages).map_err(AiNativeChatError::from)?;
            headers.push(("x-api-key", key.clone()));
            headers.push(("anthropic-version", super::types::ANTHROPIC_VERSION.into()));
            (
                anthropic_messages_url(&super::routing::normalize_anthropic_messages_base_url(
                    base.map(str::to_string),
                )),
                serde_json::json!({"model":model,"messages":msgs,"max_tokens":1024,"stream":true,"system":system}),
            )
        }
        "gemini-generate-content" => {
            let (sys, contents) = create_gemini_generate_content_messages(messages)
                .map_err(AiNativeChatError::from)?;
            headers.push(("x-goog-api-key", key.clone()));
            (
                gemini_stream_generate_content_url(
                    &super::routing::normalize_gemini_generate_content_base_url(
                        base.map(str::to_string),
                    ),
                    model,
                ),
                serde_json::json!({"contents":contents,"systemInstruction":sys,"generationConfig":{"maxOutputTokens":1024}}),
            )
        }
        _ => return Err(AiNativeChatError::new("unsupported-capability")),
    };
    if format.starts_with("openai") && !key.is_empty() {
        headers.push(("authorization", format!("Bearer {key}")));
    }
    Ok((url, body, headers))
}

async fn parse_sse(
    cancel: &mut tokio::sync::watch::Receiver<bool>,
    channel: &Channel<AiStreamEvent>,
    rid: &str,
    format: &str,
    mut response: reqwest::Response,
) -> Result<(), StreamError> {
    let mut buf = Vec::new();
    let mut finished = false;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| StreamError::Native(AiNativeChatError::new(map_ai_transport_error(e))))?
    {
        if *cancel.borrow() {
            return Err(StreamError::Cancelled);
        }
        buf.extend_from_slice(&chunk);
        if buf.len() > MAX_STREAM_BYTES {
            return Err(StreamError::Native(AiNativeChatError::new(
                "provider-unavailable",
            )));
        }
        while let Some(pos) = buf.iter().position(|b| *b == b'\n') {
            let line = String::from_utf8_lossy(&buf[..pos])
                .trim_end_matches('\r')
                .to_string();
            buf.drain(..=pos);
            if let Some(v) = line.strip_prefix("data:") {
                let d = v.trim();
                if d == "[DONE]" {
                    finished = true;
                    continue;
                }
                if let Some(t) = extract_delta(format, d) {
                    if !t.is_empty() {
                        send(
                            channel,
                            AiStreamEvent {
                                request_id: rid.into(),
                                event_type: "text-delta".into(),
                                delta: Some(t),
                                intent: None,
                                execution_id: None,
                                category: None,
                                outcome: None,
                                source: None,
                            },
                        )
                        .map_err(|_| StreamError::Channel)?;
                    }
                }
                if is_finished(format, d) {
                    finished = true;
                }
            }
        }
    }
    if !finished {
        return Err(StreamError::Native(AiNativeChatError::with_stage(
            "stream-ended-without-terminal",
            "stream-parse",
        )));
    }
    Ok(())
}
fn is_finished(format: &str, d: &str) -> bool {
    match format {
        "openai-responses" => d.contains("response.completed"),
        "openai-chat-completions" => {
            d.contains("finish_reason") && !d.contains("\"finish_reason\":null")
        }
        "anthropic-messages" => d.contains("message_stop"),
        _ => d.contains("finishReason") || d.contains("STOP"),
    }
}
fn extract_delta(format: &str, d: &str) -> Option<String> {
    let v: Value = serde_json::from_str(d).ok()?;
    match format {
        "openai-responses" => v
            .pointer("/delta")
            .and_then(Value::as_str)
            .or_else(|| v.pointer("/output_text/delta").and_then(Value::as_str))
            .map(str::to_string),
        "openai-chat-completions" => v
            .pointer("/choices/0/delta/content")
            .and_then(Value::as_str)
            .map(str::to_string),
        "anthropic-messages" => v
            .pointer("/delta/text")
            .and_then(Value::as_str)
            .or_else(|| v.pointer("/content_block/text").and_then(Value::as_str))
            .map(str::to_string),
        _ => v
            .pointer("/candidates/0/content/parts/0/text")
            .and_then(Value::as_str)
            .map(str::to_string),
    }
}
fn parse_json_text(format: &str, b: &str) -> String {
    let v: Value = serde_json::from_str(b).unwrap_or_default();
    match format {
        "openai-responses" => v
            .pointer("/output_text")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        "openai-chat-completions" => v
            .pointer("/choices/0/message/content")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        "anthropic-messages" => v
            .pointer("/content/0/text")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        _ => v
            .pointer("/candidates/0/content/parts/0/text")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
    }
}
