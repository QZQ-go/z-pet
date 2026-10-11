use super::messages::{
    ai_chat_message_parts, ai_chat_message_text_content, decode_ai_image_data_url,
    validate_ai_chat_image_limits,
};
use super::routing::{
    map_ai_http_status, normalize_anthropic_messages_base_url,
    normalize_gemini_generate_content_base_url, normalize_openai_compatible_base_url,
    opencode_go_session_header, wecode_model_candidates,
};
use super::types::{
    AiChatMessagePart, AiNativeChatError, AiTextOnlyChatMessage, OpenAiCompatibleChatResult,
    AI_HTTP_USER_AGENT, OPENCODE_GO_SESSION,
};
use futures_util::StreamExt;
use genai::adapter::AdapterKind;
use genai::chat::{
    ChatMessage, ChatOptions, ChatRequest, ChatRole, ChatStream, ChatStreamEvent, ContentPart,
};
use genai::resolver::{AuthData, Endpoint};
use genai::{Client, ServiceTarget};
use std::time::Duration;

const CHAT_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_CONTENT_BYTES: usize = 4 * 1024 * 1024;
/// Legacy native adapters capped Anthropic Messages and Gemini GenerateContent
/// output at 1024 tokens; the SDK would otherwise guess model-specific maxima.
const LEGACY_MAX_OUTPUT_TOKENS: u32 = 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum RouteKind {
    OpenAiChat,
    OpenAiResponses,
    AnthropicMessages,
    GeminiGenerateContent,
}

/// Legacy Responses requests fall back to this instruction when the projected
/// history has no system message, mirroring `create_openai_responses_instructions_and_input`.
const LEGACY_RESPONSES_DEFAULT_INSTRUCTIONS: &str = "You are a z-pet assistant.";

fn route_kind(provider: &str, format: &str) -> Option<RouteKind> {
    match (provider, format) {
        ("openai-compatible", "openai-chat-completions") => Some(RouteKind::OpenAiChat),
        ("openai-compatible", "openai-responses") => Some(RouteKind::OpenAiResponses),
        ("anthropic", "anthropic-messages") | ("openai-compatible", "anthropic-messages") => {
            Some(RouteKind::AnthropicMessages)
        }
        ("gemini", "gemini-generate-content")
        | ("openai-compatible", "gemini-generate-content") => {
            Some(RouteKind::GeminiGenerateContent)
        }
        _ => None,
    }
}

pub(super) fn supports_route(
    provider: &str,
    model: &str,
    format: &str,
    base_url: Option<&str>,
    tools: bool,
) -> bool {
    fallback_reason(provider, model, format, base_url, tools).is_none()
}

/// Keep eligibility and diagnostic reasons in one place. These values are fixed
/// categories, never model IDs, endpoints or provider error messages.
pub(super) fn fallback_reason(
    provider: &str,
    model: &str,
    format: &str,
    base_url: Option<&str>,
    tools: bool,
) -> Option<&'static str> {
    let Some(kind) = route_kind(provider, format) else {
        return Some("format-unsupported");
    };
    if matches!(kind, RouteKind::OpenAiChat | RouteKind::OpenAiResponses)
        && normalize_openai_compatible_base_url(base_url.map(str::to_string)).is_none()
    {
        return Some("missing-base-url");
    }
    if tools {
        return Some("pet-action-tools");
    }
    // genai splits `namespace::model` and would send only the tail; keep our explicit IDs.
    if model.contains("::") {
        return Some("model-namespace");
    }
    // Only the Go adapter switches MiniMax to Anthropic. A custom Chat
    // Completions endpoint uses the OpenAI adapter and preserves this prefix.
    if kind == RouteKind::OpenAiChat
        && model.to_ascii_lowercase().starts_with("minimax-")
        && base_url.and_then(opencode_go_session_header).is_some()
    {
        return Some("opencode-go-minimax");
    }
    if model_has_sdk_rewrite_suffix(model, kind) {
        return Some("model-reasoning-suffix");
    }
    None
}

fn model_has_sdk_rewrite_suffix(model: &str, kind: RouteKind) -> bool {
    // Responses explicitly sets High in options(), bypassing genai 0.6.5's
    // suffix inference. Other adapters infer reasoning from literal model IDs.
    if kind == RouteKind::OpenAiResponses {
        return false;
    }
    const EFFORT_KEYWORDS: [&str; 7] = ["none", "low", "medium", "high", "xhigh", "max", "minimal"];
    model.rsplit_once('-').is_some_and(|(_, suffix)| {
        // Anthropic's spelling is deliberately case-sensitive: `None` is
        // rewritten to low thinking, while `none` and `zero` remain literal.
        if kind == RouteKind::AnthropicMessages {
            return matches!(
                suffix,
                "None" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
            );
        }
        EFFORT_KEYWORDS.contains(&suffix)
            || (kind == RouteKind::GeminiGenerateContent && suffix == "zero")
    })
}

fn normalized_base_url(kind: RouteKind, base_url: Option<&str>) -> String {
    match kind {
        RouteKind::OpenAiChat | RouteKind::OpenAiResponses => {
            // `supports_route` guarantees an explicit, non-empty root here.
            normalize_openai_compatible_base_url(base_url.map(str::to_string)).unwrap_or_default()
        }
        RouteKind::AnthropicMessages => {
            normalize_anthropic_messages_base_url(base_url.map(str::to_string))
        }
        RouteKind::GeminiGenerateContent => {
            normalize_gemini_generate_content_base_url(base_url.map(str::to_string))
        }
    }
}

fn request(
    kind: RouteKind,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<ChatRequest, AiNativeChatError> {
    validate_ai_chat_image_limits(&messages)
        .map_err(|kind| AiNativeChatError::with_stage(kind, "request-build"))?;
    let mut output = Vec::new();
    let mut system_texts = Vec::new();
    for message in messages {
        let role = match message.role.as_str() {
            "system" => ChatRole::System,
            "user" => ChatRole::User,
            "assistant" => ChatRole::Assistant,
            _ => continue,
        };
        let parts = ai_chat_message_parts(&message);
        let has_image = parts
            .iter()
            .any(|part| matches!(part, AiChatMessagePart::Image { .. }));
        if !has_image {
            let text = ai_chat_message_text_content(&message);
            if !text.is_empty() {
                if role == ChatRole::System && kind == RouteKind::OpenAiResponses {
                    // The legacy Responses adapter hoists system messages into
                    // the top-level `instructions` field, not the input array.
                    system_texts.push(text);
                } else {
                    output.push(ChatMessage::new(role, text));
                }
            }
            continue;
        }
        if role == ChatRole::System {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        let mut content = Vec::new();
        for part in parts {
            match part {
                AiChatMessagePart::Text { text } if !text.trim().is_empty() => {
                    content.push(ContentPart::from_text(text.trim()));
                }
                AiChatMessagePart::Image {
                    media_type,
                    data_url,
                    name,
                    ..
                } => {
                    let data = decode_ai_image_data_url(&media_type, data_url.as_ref())
                        .map_err(|kind| AiNativeChatError::with_stage(kind, "request-build"))?;
                    content.push(ContentPart::from_binary_base64(
                        media_type,
                        data,
                        Some(name),
                    ));
                }
                _ => {}
            }
        }
        output.push(ChatMessage::new(role, content));
    }
    if output.is_empty() {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    let mut request = ChatRequest::new(output);
    if kind == RouteKind::OpenAiResponses {
        let system = if system_texts.is_empty() {
            LEGACY_RESPONSES_DEFAULT_INSTRUCTIONS.to_string()
        } else {
            system_texts.join("\n\n")
        };
        request = request.with_system(system);
    }
    Ok(request)
}

fn target(kind: RouteKind, model: &str, base_url: Option<&str>, key: String) -> ServiceTarget {
    let normalized = normalized_base_url(kind, base_url);
    let go_endpoint =
        kind == RouteKind::OpenAiChat && opencode_go_session_header(&normalized).is_some();
    let auth = if key.trim().is_empty()
        && matches!(kind, RouteKind::OpenAiChat | RouteKind::OpenAiResponses)
    {
        // No-key local services must not receive an empty "Authorization: Bearer "
        // header. A request override replaces the adapter url and headers entirely.
        let path = if kind == RouteKind::OpenAiResponses {
            "responses"
        } else {
            "chat/completions"
        };
        AuthData::RequestOverride {
            url: format!("{normalized}/{path}"),
            headers: extra_header_pairs(go_endpoint && kind == RouteKind::OpenAiChat).into(),
        }
    } else {
        AuthData::from_single(key)
    };
    let adapter_kind = match kind {
        RouteKind::OpenAiChat if go_endpoint => AdapterKind::OpenCodeGo,
        RouteKind::OpenAiChat => AdapterKind::OpenAI,
        RouteKind::OpenAiResponses => AdapterKind::OpenAIResp,
        RouteKind::AnthropicMessages => AdapterKind::Anthropic,
        RouteKind::GeminiGenerateContent => AdapterKind::Gemini,
    };
    ServiceTarget {
        endpoint: Endpoint::from_owned(format!("{normalized}/")),
        auth,
        model: genai::ModelIden::new(adapter_kind, model),
    }
}

fn extra_header_pairs(go_endpoint: bool) -> Vec<(&'static str, &'static str)> {
    let mut headers = vec![("user-agent", AI_HTTP_USER_AGENT)];
    if go_endpoint {
        headers.push(("x-opencode-session", OPENCODE_GO_SESSION));
    }
    headers
}

fn options(kind: RouteKind, base_url: Option<&str>) -> ChatOptions {
    let normalized = normalized_base_url(kind, base_url);
    let mut options = ChatOptions::default()
        .with_extra_headers(extra_header_pairs(
            kind == RouteKind::OpenAiChat && opencode_go_session_header(&normalized).is_some(),
        ))
        .with_capture_content(false)
        .with_capture_reasoning_content(false)
        .with_capture_tool_calls(false)
        .with_capture_raw_body(false);
    if matches!(
        kind,
        RouteKind::AnthropicMessages | RouteKind::GeminiGenerateContent
    ) {
        options = options.with_max_tokens(LEGACY_MAX_OUTPUT_TOKENS);
    }
    if kind == RouteKind::OpenAiResponses {
        // Legacy Responses requests always ask for high reasoning effort.
        options = options.with_reasoning_effort(genai::chat::ReasoningEffort::High);
    }
    options
}

pub(super) async fn complete_text_chat(
    credentials: Vec<String>,
    provider: &str,
    format: &str,
    model: &str,
    base_url: Option<&str>,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let kind = route_kind(provider, format)
        .ok_or_else(|| AiNativeChatError::with_stage("unsupported-capability", "request-build"))?;
    if credentials.is_empty()
        || (!matches!(kind, RouteKind::OpenAiChat | RouteKind::OpenAiResponses)
            && credentials.iter().all(|key| key.trim().is_empty()))
    {
        return Err(AiNativeChatError::with_stage(
            "missing-credential",
            "credential",
        ));
    }
    let request = request(kind, messages)?;
    let client = Client::default();
    let options = options(kind, base_url);
    // The legacy Responses adapter retries the alternate WeCode-style model id
    // (`gpt-5.5` <-> `openai/gpt-5.5`) after a model-unavailable response.
    let candidates = if kind == RouteKind::OpenAiResponses {
        wecode_model_candidates(model)
    } else {
        vec![model.to_string()]
    };
    let mut last_error = AiNativeChatError::new("invalid-credential");
    'credentials: for key in credentials {
        for (index, candidate) in candidates.iter().enumerate() {
            let response = tokio::time::timeout(
                CHAT_TIMEOUT,
                client.exec_chat(
                    target(kind, candidate, base_url, key.clone()),
                    request.clone(),
                    Some(&options),
                ),
            )
            .await
            .map_err(|_| AiNativeChatError::new("request-timeout"))?;
            let response = match response {
                Ok(response) => response,
                Err(error) => {
                    let error = map_error(&error);
                    if error.kind == "invalid-credential" {
                        last_error = error;
                        continue 'credentials;
                    }
                    if error.kind == "model-unavailable" && index + 1 < candidates.len() {
                        continue;
                    }
                    return Err(error);
                }
            };
            let mut text = response.texts().join("");
            if text.trim().is_empty() {
                text = response.reasoning_content.unwrap_or_default();
            }
            if text.trim().is_empty() || text.len() > MAX_CONTENT_BYTES {
                return Err(AiNativeChatError::new("provider-unavailable"));
            }
            return Ok(OpenAiCompatibleChatResult {
                text,
                pet_action_suggestions: Vec::new(),
            });
        }
    }
    Err(last_error)
}

pub(super) struct TextStream {
    inner: ChatStream,
    content_bytes: usize,
    has_text: bool,
    finished: bool,
}

pub(super) async fn start_text_stream(
    provider: &str,
    format: &str,
    model: &str,
    base_url: Option<&str>,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<TextStream, AiNativeChatError> {
    let kind = route_kind(provider, format)
        .ok_or_else(|| AiNativeChatError::with_stage("unsupported-capability", "request-build"))?;
    if key.trim().is_empty() && kind != RouteKind::OpenAiChat {
        return Err(AiNativeChatError::with_stage(
            "missing-credential",
            "credential",
        ));
    }
    let request = request(kind, messages)?;
    let response = Client::default()
        .exec_chat_stream(
            target(kind, model, base_url, key),
            request,
            Some(&options(kind, base_url)),
        )
        .await
        .map_err(|error| map_error(&error))?;
    Ok(TextStream {
        inner: response.stream,
        content_bytes: 0,
        has_text: false,
        finished: false,
    })
}

impl TextStream {
    pub(super) async fn next_text(&mut self) -> Result<Option<String>, AiNativeChatError> {
        if self.finished {
            return Ok(None);
        }
        while let Some(event) = self.inner.next().await {
            match event.map_err(|error| map_error(&error))? {
                ChatStreamEvent::Chunk(chunk) => {
                    self.count_content(chunk.content.len())?;
                    if !chunk.content.is_empty() {
                        self.has_text |= !chunk.content.trim().is_empty();
                        return Ok(Some(chunk.content));
                    }
                }
                ChatStreamEvent::ReasoningChunk(chunk)
                | ChatStreamEvent::ThoughtSignatureChunk(chunk) => {
                    self.count_content(chunk.content.len())?;
                }
                ChatStreamEvent::ToolCallChunk(_) => {
                    return Err(AiNativeChatError::new("unsupported-capability"));
                }
                ChatStreamEvent::End(_) if self.has_text => {
                    self.finished = true;
                    return Ok(None);
                }
                ChatStreamEvent::End(_) => break,
                ChatStreamEvent::Start => {}
            }
        }
        Err(AiNativeChatError::new("provider-unavailable"))
    }

    fn count_content(&mut self, bytes: usize) -> Result<(), AiNativeChatError> {
        self.content_bytes = self.content_bytes.saturating_add(bytes);
        if self.content_bytes > MAX_CONTENT_BYTES {
            return Err(AiNativeChatError::new("provider-unavailable"));
        }
        Ok(())
    }
}

fn map_error(error: &genai::Error) -> AiNativeChatError {
    use genai::Error;
    if super::chat_diagnostics::is_detailed() {
        // Some Display implementations embed a complete request payload. Keep
        // those structured so image containers are removed before formatting.
        let detail = match error {
            Error::HttpError { .. } => None,
            Error::WebModelCall {
                webc_error: genai::webc::Error::ResponseFailedStatus { .. },
                ..
            }
            | Error::WebAdapterCall {
                webc_error: genai::webc::Error::ResponseFailedStatus { .. },
                ..
            } => None,
            Error::ChatResponseGeneration {
                request_payload,
                response_body,
                cause,
                ..
            } => Some(serde_json::json!({
                "kind":"response-generation", "cause":cause,
                "request":super::chat_diagnostics::without_images(request_payload),
                "response":super::chat_diagnostics::without_images(response_body),
            })),
            Error::ChatResponse { body, .. } => Some(
                serde_json::json!({"kind":"response-error","body":super::chat_diagnostics::without_images(body)}),
            ),
            _ => Some(serde_json::json!({"message":error.to_string()})),
        };
        if let Some(detail) = detail {
            super::chat_diagnostics::record(
                "genai-error",
                serde_json::json!({"outcome":"failed","detail":detail}),
            );
        }
    }
    match error {
        Error::HttpError { status, body, .. } => {
            super::chat_diagnostics::record(
                "http-error",
                serde_json::json!({"outcome":"failed","statusCode":status.as_u16(),"body":body}),
            );
            AiNativeChatError::with_status(map_ai_http_status(*status, body), status.as_u16())
        }
        Error::WebModelCall { webc_error, .. } | Error::WebAdapterCall { webc_error, .. } => {
            match webc_error {
                genai::webc::Error::ResponseFailedStatus { status, body, .. } => {
                    super::chat_diagnostics::record(
                        "http-error",
                        serde_json::json!({"outcome":"failed","statusCode":status.as_u16(),"body":body}),
                    );
                    AiNativeChatError::with_status(
                        map_ai_http_status(*status, body),
                        status.as_u16(),
                    )
                }
                genai::webc::Error::Reqwest(error) if error.is_timeout() => {
                    AiNativeChatError::new("request-timeout")
                }
                _ => AiNativeChatError::new("provider-unavailable"),
            }
        }
        Error::WebStream { error, .. } => error
            .downcast_ref::<genai::Error>()
            .map(map_error)
            .unwrap_or_else(|| AiNativeChatError::new("provider-unavailable")),
        Error::RequiresApiKey { .. } | Error::NoAuthData { .. } | Error::NoAuthResolver { .. } => {
            AiNativeChatError::with_stage("missing-credential", "credential")
        }
        Error::ChatReqHasNoMessages { .. }
        | Error::MessageRoleNotSupported { .. }
        | Error::MessageContentTypeNotSupported { .. }
        | Error::AdapterNotSupported { .. } => {
            AiNativeChatError::with_stage("unsupported-capability", "request-build")
        }
        // Upstream detail stays in the development journal, outside user error summaries.
        _ => AiNativeChatError::new("provider-unavailable"),
    }
}

#[cfg(test)]
pub(super) mod tests;
