use super::types::{
    AiChatCommandError, AiChatFailureDiagnosticSummary, AiModelDiscoveryConfig, AiNativeChatError,
    AI_PROVIDER_IDS, ANTHROPIC_MESSAGES_BASE_URL, GEMINI_GENERATE_CONTENT_BASE_URL,
    OPENCODE_GO_BASE_URL, OPENCODE_GO_SESSION,
};

pub(crate) fn validate_ai_provider_id(provider_id: &str) -> Result<&str, String> {
    if AI_PROVIDER_IDS.contains(&provider_id) {
        Ok(provider_id)
    } else {
        Err("Unsupported AI provider".to_string())
    }
}

pub(crate) fn normalize_legacy_ai_provider_input(
    provider_id: String,
    api_format: Option<String>,
    base_url: Option<String>,
) -> (String, Option<String>, Option<String>, Option<String>) {
    // Explicit official OpenAI protocol overrides keep the same root that its
    // prior SDK route used. Custom compatible profiles still require a root.
    if provider_id == "openai"
        && matches!(
            api_format.as_deref(),
            Some("openai-chat-completions" | "openai-responses")
        )
        && base_url
            .as_deref()
            .map_or(true, |value| value.trim().is_empty())
    {
        return (
            provider_id,
            api_format,
            Some("https://api.openai.com/v1".to_string()),
            None,
        );
    }
    if provider_id != "opencode-go" {
        return (provider_id, api_format, base_url, None);
    }

    (
        "openai-compatible".to_string(),
        Some("openai-chat-completions".to_string()),
        Some(OPENCODE_GO_BASE_URL.to_string()),
        Some("opencode-go".to_string()),
    )
}
pub(crate) fn map_ai_http_status(status: reqwest::StatusCode, body: &str) -> String {
    let normalized_body = body.to_lowercase();
    let mentions_invalid_credential = normalized_body.contains("api key")
        || normalized_body.contains("credential")
        || normalized_body.contains("authorization")
        || body.contains("无效")
        || body.contains("停用");
    // ZP-2026-0090：账户被服务商拒绝的计费类错误（如智谱 1113「余额不足」，
    // 或英文服务的 insufficient balance / credit balance）按现有 invalid-credential
    // 类别归类（key 存在但 provider 拒绝该账号使用服务），避免落入误导性的
    // unsupported-capability；具体修复文案由前端智谱路线建议补充。
    let mentions_billing_rejection = body.contains("余额不足")
        || body.contains("欠费")
        || normalized_body.contains("insufficient balance")
        || normalized_body.contains("credit balance")
        || normalized_body.contains("arrears");
    let mentions_model =
        body.contains("模型") || body.contains("暂未开放") || normalized_body.contains("model");
    let mentions_unsupported_tools = normalized_body.contains("unsupported parameter: tools")
        || normalized_body.contains("unsupported parameter tools")
        || normalized_body.contains("does not support tools")
        || normalized_body.contains("do not support tools")
        || normalized_body.contains("not support tools")
        || normalized_body.contains("tools are not supported")
        || normalized_body.contains("tool calling")
        || normalized_body.contains("function calling");

    match status.as_u16() {
        400 => {
            if mentions_unsupported_tools {
                "unsupported-capability".to_string()
            } else if mentions_invalid_credential || mentions_billing_rejection {
                "invalid-credential".to_string()
            } else if mentions_model {
                "model-unavailable".to_string()
            } else {
                "unsupported-capability".to_string()
            }
        }
        401 => "invalid-credential".to_string(),
        402 => "invalid-credential".to_string(),
        403 => {
            if mentions_model {
                "model-unavailable".to_string()
            } else if mentions_invalid_credential || mentions_billing_rejection {
                "invalid-credential".to_string()
            } else {
                "provider-unavailable".to_string()
            }
        }
        404 => "model-unavailable".to_string(),
        408 => "request-timeout".to_string(),
        429 => "rate-limited".to_string(),
        _ => "provider-unavailable".to_string(),
    }
}

pub(crate) fn map_ai_transport_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        "request-timeout".to_string()
    } else {
        "provider-unavailable".to_string()
    }
}

/// OpenAI-compatible roots must be configured explicitly; there is no implicit
/// default endpoint. `None` means the request must fail with `missing-base-url`.
pub(crate) fn normalize_openai_compatible_base_url(base_url: Option<String>) -> Option<String> {
    base_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .filter(|value| {
            reqwest::Url::parse(value).is_ok_and(|url| {
                url.username().is_empty()
                    && url.password().is_none()
                    && url.query().is_none()
                    && url.fragment().is_none()
            })
        })
        .map(strip_known_ai_endpoint_suffixes)
}

pub(crate) fn missing_openai_base_url_error() -> AiNativeChatError {
    AiNativeChatError::with_stage("missing-base-url", "request-build")
}

/// OpenAI-family chat routes (chat completions / responses) have no implicit
/// default endpoint; a request without an explicit root must fail with
/// `missing-base-url` instead of silently hitting a bundled fallback.
pub(crate) fn openai_compatible_route_missing_base_url(
    provider_id: &str,
    api_format: &str,
    base_url: Option<&str>,
) -> bool {
    matches!(provider_id, "openai-compatible" | "openai" | "openrouter")
        && matches!(api_format, "openai-chat-completions" | "openai-responses")
        && normalize_openai_compatible_base_url(base_url.map(str::to_string)).is_none()
}

pub(crate) fn opencode_go_session_header(base_url: &str) -> Option<&'static str> {
    normalize_openai_compatible_base_url(Some(base_url.to_string()))
        .is_some_and(|normalized| normalized == OPENCODE_GO_BASE_URL)
        .then_some(OPENCODE_GO_SESSION)
}

pub(crate) fn strip_known_ai_endpoint_suffixes(base_url: &str) -> String {
    const ENDPOINT_SUFFIXES: [&str; 4] =
        ["/chat/completions", "/responses", "/messages", "/models"];
    let mut normalized = base_url.trim_end_matches('/').to_string();

    loop {
        let Some(suffix) = ENDPOINT_SUFFIXES
            .iter()
            .find(|suffix| normalized.ends_with(**suffix))
        else {
            break;
        };

        let next_len = normalized.len().saturating_sub(suffix.len());
        normalized.truncate(next_len);
        normalized = normalized.trim_end_matches('/').to_string();
    }

    normalized
}

pub(crate) fn normalize_anthropic_messages_base_url(base_url: Option<String>) -> String {
    strip_known_ai_endpoint_suffixes(
        base_url
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .unwrap_or(ANTHROPIC_MESSAGES_BASE_URL),
    )
}

pub(crate) fn normalize_gemini_generate_content_base_url(base_url: Option<String>) -> String {
    base_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(GEMINI_GENERATE_CONTENT_BASE_URL)
        .trim_end_matches('/')
        .to_string()
}

pub(crate) fn redact_url_origin(url: &str) -> Option<String> {
    reqwest::Url::parse(url)
        .map(|url| url.origin().ascii_serialization())
        .ok()
}

pub(crate) fn redact_ai_connection_base_url(base_url: Option<String>) -> Option<String> {
    normalize_openai_compatible_base_url(base_url).and_then(|url| redact_url_origin(&url))
}

pub(crate) fn redact_anthropic_messages_base_url(base_url: Option<String>) -> Option<String> {
    redact_url_origin(&normalize_anthropic_messages_base_url(base_url))
}

pub(crate) fn redact_gemini_generate_content_base_url(base_url: Option<String>) -> Option<String> {
    redact_url_origin(&normalize_gemini_generate_content_base_url(base_url))
}

pub(crate) fn redact_ai_chat_base_url(api_format: &str, base_url: Option<&str>) -> Option<String> {
    match api_format {
        "anthropic-messages" => {
            redact_anthropic_messages_base_url(base_url.map(|value| value.to_string()))
        }
        "gemini-generate-content" => {
            redact_gemini_generate_content_base_url(base_url.map(|value| value.to_string()))
        }
        _ => redact_ai_connection_base_url(base_url.map(|value| value.to_string())),
    }
}

pub(crate) fn resolve_native_ai_api_format(
    provider_id: &str,
    api_format: Option<String>,
) -> String {
    match provider_id {
        "openai" | "openrouter"
            if matches!(
                api_format.as_deref(),
                Some("openai-chat-completions" | "openai-responses")
            ) =>
        {
            api_format.unwrap()
        }
        "openai-compatible" => {
            if api_format.as_deref() == Some("openai-chat-completions") {
                "openai-chat-completions".to_string()
            } else if api_format.as_deref() == Some("anthropic-messages") {
                "anthropic-messages".to_string()
            } else if api_format.as_deref() == Some("gemini-generate-content") {
                "gemini-generate-content".to_string()
            } else {
                "openai-responses".to_string()
            }
        }
        "anthropic" => {
            if api_format.as_deref() == Some("ai-sdk-adapter-fallback") {
                "ai-sdk-adapter-fallback".to_string()
            } else {
                "anthropic-messages".to_string()
            }
        }
        "gemini" => {
            if api_format.as_deref() == Some("ai-sdk-adapter-fallback") {
                "ai-sdk-adapter-fallback".to_string()
            } else {
                "gemini-generate-content".to_string()
            }
        }
        _ => "ai-sdk-adapter-fallback".to_string(),
    }
}

pub(crate) fn endpoint_kind_for_api_format(api_format: &str) -> String {
    match api_format {
        "openai-chat-completions" => "chat-completions".to_string(),
        "anthropic-messages" => "messages".to_string(),
        "gemini-generate-content" => "generate-content".to_string(),
        "openai-responses" => "responses".to_string(),
        _ => "sdk-adapter".to_string(),
    }
}

pub(crate) fn create_ai_chat_command_error(
    provider_id: &str,
    model_id: &str,
    api_format: &str,
    base_url: Option<&str>,
    error: AiNativeChatError,
) -> AiChatCommandError {
    AiChatCommandError {
        kind: error.kind.clone(),
        source: if matches!(
            error.failure_stage.as_str(),
            "credential"
                | "request-build"
                | "worker-start"
                | "worker-protocol"
                | "worker-execution"
                | "channel"
                | "persistence"
        ) || matches!(
            error.kind.as_str(),
            "pi-node-missing"
                | "pi-node-invalid"
                | "pi-node-version"
                | "pi-runtime-invalid"
                | "pi-config-invalid"
        ) {
            "native-runner"
        } else {
            "provider-response"
        }
        .to_string(),
        diagnostic_summary: AiChatFailureDiagnosticSummary {
            request_id: None,
            cause_code: Some(error.kind.clone()),
            provider_id: provider_id.to_string(),
            model_id: model_id.to_string(),
            api_format: Some(api_format.to_string()),
            endpoint_kind: Some(endpoint_kind_for_api_format(api_format)),
            base_url_origin: redact_ai_chat_base_url(api_format, base_url),
            credential_source: Some("z-pet-local-file".to_string()),
            status_code: error.status_code,
            error_kind: error.kind,
            failure_stage: error.failure_stage,
        },
    }
}

pub(crate) fn resolve_ai_models_base_url(
    provider_id: &str,
    base_url: Option<String>,
) -> Option<String> {
    match provider_id {
        "openai" => Some("https://api.openai.com/v1".to_string()),
        "openrouter" => Some("https://openrouter.ai/api/v1".to_string()),
        _ => normalize_openai_compatible_base_url(base_url),
    }
}

pub(crate) fn default_ai_model_discovery_config(provider_id: &str) -> AiModelDiscoveryConfig {
    match provider_id {
        "openai" | "openai-compatible" => AiModelDiscoveryConfig::OpenAiModels { path: None },
        "openrouter" => AiModelDiscoveryConfig::OpenrouterModels,
        _ => AiModelDiscoveryConfig::None {
            reason: Some("Model discovery is not supported for this provider".to_string()),
        },
    }
}

pub(crate) fn normalize_ai_model_discovery_path(path: Option<String>) -> Result<String, String> {
    let normalized = path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("/models");

    if normalized.chars().any(char::is_control)
        || normalized.contains("://")
        || normalized.starts_with("//")
        || normalized.contains('?')
        || normalized.contains('#')
    {
        return Err("unsupported-capability".to_string());
    }

    let path = format!("/{}", normalized.trim_matches('/'));
    if path == "/" {
        return Ok("/models".to_string());
    }

    Ok(path)
}

pub(crate) fn redact_native_ai_base_url(
    provider_id: &str,
    base_url: Option<String>,
) -> Option<String> {
    if provider_id == "openai" {
        redact_url_origin("https://api.openai.com/v1")
    } else if provider_id == "openrouter" {
        redact_url_origin("https://openrouter.ai/api/v1")
    } else if provider_id == "anthropic" {
        redact_anthropic_messages_base_url(base_url)
    } else if provider_id == "gemini" {
        redact_gemini_generate_content_base_url(base_url)
    } else {
        redact_ai_connection_base_url(base_url)
    }
}

pub(crate) fn is_openai_responses_stream_complete(body: &str) -> bool {
    body.contains("response.completed") || body.lines().any(|line| line.trim() == "data: [DONE]")
}

pub(crate) async fn read_openai_responses_body(
    response: reqwest::Response,
) -> Result<String, AiNativeChatError> {
    let is_event_stream = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.to_ascii_lowercase().contains("text/event-stream"))
        .unwrap_or(false);

    if !is_event_stream {
        return super::response_budget::read_provider_response_body(response).await;
    }

    let mut response = response;
    let mut body = String::new();
    let mut received_bytes = 0usize;

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| AiNativeChatError::new(map_ai_transport_error(error)))?
    {
        received_bytes = received_bytes.saturating_add(chunk.len());
        if received_bytes > super::response_budget::MAX_RESPONSE_BODY_BYTES {
            return Err(super::response_budget::byte_limit_error());
        }
        body.push_str(&String::from_utf8_lossy(&chunk));

        if is_openai_responses_stream_complete(&body) {
            break;
        }
    }

    Ok(body)
}

pub(crate) fn wecode_model_candidates(model_id: &str) -> Vec<String> {
    let normalized = model_id.trim();

    if normalized == "openai/gpt-5.5" {
        return vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()];
    }

    if normalized == "gpt-5.5" {
        return vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()];
    }

    vec![normalized.to_string()]
}
