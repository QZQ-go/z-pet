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
    if provider_id != "opencode-go" {
        // OpenRouter's official preset (including existing saved connections)
        // has no editable root. Use the same endpoint as model discovery.
        let uses_official_root = provider_id == "openrouter"
            || (provider_id == "openai"
                && matches!(
                    api_format.as_deref(),
                    Some("openai-chat-completions" | "openai-responses")
                ));
        let base_url = if uses_official_root && base_url.as_deref().unwrap_or("").trim().is_empty()
        {
            resolve_ai_models_base_url(&provider_id, None)
        } else {
            base_url
        };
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

/// ZP-2026-0129 default switch: the unset/legacy SDK adapter format is gone.
/// OpenAI resolves to its official Responses default, OpenRouter keeps the
/// Chat Completions default it always had, and the A/G presets resolve to
/// their own protocols. Explicit user choices still win.
pub(crate) fn resolve_native_ai_api_format(
    provider_id: &str,
    api_format: Option<String>,
) -> String {
    match provider_id {
        "openai" => {
            if matches!(
                api_format.as_deref(),
                Some("openai-chat-completions" | "openai-responses")
            ) {
                api_format.unwrap()
            } else {
                "openai-responses".to_string()
            }
        }
        "openrouter" => {
            if matches!(
                api_format.as_deref(),
                Some("openai-chat-completions" | "openai-responses")
            ) {
                api_format.unwrap()
            } else {
                "openai-chat-completions".to_string()
            }
        }
        "openai-compatible" => {
            if matches!(
                api_format.as_deref(),
                Some(
                    "openai-chat-completions"
                        | "anthropic-messages"
                        | "gemini-generate-content"
                        | "openai-responses"
                )
            ) {
                api_format.unwrap()
            } else {
                "openai-responses".to_string()
            }
        }
        "anthropic" => "anthropic-messages".to_string(),
        "gemini" => "gemini-generate-content".to_string(),
        _ => "openai-chat-completions".to_string(),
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
