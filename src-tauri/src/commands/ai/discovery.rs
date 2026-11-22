use serde_json::Value;

use super::credentials::ai_get_local_credential_for_ref;
use super::routing::{
    default_ai_model_discovery_config, map_ai_http_status, map_ai_transport_error,
    normalize_ai_model_discovery_path, normalize_legacy_ai_provider_input,
    opencode_go_session_header, redact_native_ai_base_url, redact_url_origin,
    resolve_ai_models_base_url, resolve_native_ai_api_format, validate_ai_provider_id,
};
use super::types::{
    is_ai_credential_required, AiDiscoveredModel, AiModelDiscoveryConfig, AiModelDiscoveryResult,
    AI_CONNECTION_TEST_TIMEOUT, AI_HTTP_USER_AGENT,
};

pub(crate) async fn ai_discover_models(
    provider_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    api_key: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    model_discovery: Option<AiModelDiscoveryConfig>,
    _service_preset_id: Option<String>,
) -> Result<AiModelDiscoveryResult, String> {
    let (provider_id, api_format, base_url, legacy_provider_id) =
        normalize_legacy_ai_provider_input(provider_id, api_format, base_url);
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
    let api_format = resolve_native_ai_api_format(&provider_id, api_format);
    let credential_required = is_ai_credential_required(credential_policy.as_deref());
    let redacted_base_url = redact_native_ai_base_url(&provider_id, base_url.clone());

    let model_discovery =
        model_discovery.unwrap_or_else(|| default_ai_model_discovery_config(&provider_id));
    let discovery_path = match model_discovery {
        AiModelDiscoveryConfig::OpenAiModels { path } => normalize_ai_model_discovery_path(path)?,
        AiModelDiscoveryConfig::OpenrouterModels => "/models".to_string(),
        AiModelDiscoveryConfig::None { reason } => {
            let _ = reason;
            return Ok(AiModelDiscoveryResult {
                ok: false,
                provider_id,
                base_url: redacted_base_url,
                api_format,
                endpoint_path: None,
                models: Vec::new(),
                last_seen_at: None,
                status_code: None,
                error_kind: Some("unsupported-capability".to_string()),
            });
        }
    };

    if provider_id != "openai" && provider_id != "openai-compatible" && provider_id != "openrouter"
    {
        return Ok(AiModelDiscoveryResult {
            ok: false,
            provider_id,
            base_url: redacted_base_url,
            api_format,
            endpoint_path: Some(format!("GET {}", discovery_path)),
            models: Vec::new(),
            last_seen_at: None,
            status_code: None,
            error_kind: Some("unsupported-capability".to_string()),
        });
    }

    let credential = if credential_policy.as_deref() == Some("none") {
        None
    } else {
        match api_key
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
        {
            Some(api_key) => Some(api_key),
            None => ai_get_local_credential_for_ref(
                credential_ref,
                provider_id.clone(),
                legacy_provider_id,
            )?
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty()),
        }
    };

    let api_key = match credential {
        Some(api_key) => api_key,
        None if !credential_required && provider_id == "openai-compatible" => String::new(),
        None => {
            return Ok(AiModelDiscoveryResult {
                ok: false,
                provider_id,
                base_url: redacted_base_url,
                api_format,
                endpoint_path: Some(format!("GET {}", discovery_path)),
                models: Vec::new(),
                last_seen_at: None,
                status_code: None,
                error_kind: Some("missing-credential".to_string()),
            });
        }
    };

    Ok(discover_openai_models(api_key, provider_id, api_format, base_url, discovery_path).await)
}

pub(crate) async fn discover_openai_models(
    api_key: String,
    provider_id: String,
    api_format: String,
    base_url: Option<String>,
    discovery_path: String,
) -> AiModelDiscoveryResult {
    let Some(normalized_base_url) = resolve_ai_models_base_url(&provider_id, base_url) else {
        return AiModelDiscoveryResult {
            ok: false,
            provider_id,
            base_url: None,
            api_format,
            endpoint_path: Some(format!("GET {}", discovery_path)),
            models: Vec::new(),
            last_seen_at: None,
            status_code: None,
            error_kind: Some("missing-base-url".to_string()),
        };
    };
    let redacted_base_url = redact_url_origin(&normalized_base_url);
    let endpoint_path = Some(format!("GET {}", discovery_path));
    let client = match reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .timeout(AI_CONNECTION_TEST_TIMEOUT)
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return AiModelDiscoveryResult {
                ok: false,
                provider_id,
                base_url: redacted_base_url,
                api_format,
                endpoint_path,
                models: Vec::new(),
                last_seen_at: None,
                status_code: None,
                error_kind: Some("provider-unavailable".to_string()),
            };
        }
    };
    let mut request = client.get(format!("{}{}", normalized_base_url, discovery_path));
    if !api_key.trim().is_empty() {
        request = request.bearer_auth(api_key);
    }
    if let Some(session_id) = opencode_go_session_header(&normalized_base_url) {
        request = request.header("x-opencode-session", session_id);
    }
    let response = match request.send().await {
        Ok(response) => response,
        Err(error) => {
            return AiModelDiscoveryResult {
                ok: false,
                provider_id,
                base_url: redacted_base_url,
                api_format,
                endpoint_path,
                models: Vec::new(),
                last_seen_at: None,
                status_code: None,
                error_kind: Some(map_ai_transport_error(error)),
            };
        }
    };

    let status = response.status();
    let status_code = Some(status.as_u16());
    let body = super::response_budget::read_bounded_response_body(response).await;
    let result = match body {
        body if !status.is_success() => Err(map_ai_http_status(status, &body.unwrap_or_default())),
        Ok(body) => {
            parse_openai_models_response(&body).ok_or_else(|| "unsupported-capability".to_string())
        }
        Err(error) if error.kind == "request-timeout" => Err(error.kind),
        Err(_) => Err("provider-unavailable".to_string()),
    };
    let ok = result.is_ok();
    let (models, error_kind) = match result {
        Ok(models) => (models, None),
        Err(kind) => (Vec::new(), Some(kind)),
    };

    AiModelDiscoveryResult {
        ok,
        provider_id,
        base_url: redacted_base_url,
        api_format,
        endpoint_path,
        models,
        last_seen_at: ok.then(current_timestamp_string),
        status_code,
        error_kind,
    }
}

pub(crate) fn parse_openai_models_response(body: &str) -> Option<Vec<AiDiscoveredModel>> {
    let value = serde_json::from_str::<Value>(body).ok()?;
    let data = value.get("data")?.as_array()?;
    let mut models: Vec<AiDiscoveredModel> = Vec::new();

    for item in data {
        let Some(id) = item.get("id").and_then(Value::as_str).map(str::trim) else {
            continue;
        };

        if id.is_empty() || models.iter().any(|model| model.id == id) {
            continue;
        }

        let display_name = item
            .get("name")
            .or_else(|| item.get("display_name"))
            .or_else(|| item.get("displayName"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        let context_window_tokens = item
            .get("context_length")
            .or_else(|| item.get("contextWindowTokens"))
            .and_then(Value::as_u64);
        let max_output_tokens = item
            .get("max_completion_tokens")
            .or_else(|| item.get("max_output_tokens"))
            .or_else(|| item.get("maxOutputTokens"))
            .and_then(Value::as_u64);
        let supports_tool_calls = parse_openai_model_supported_parameter(item, "tools")
            .or_else(|| parse_openai_model_supported_parameter(item, "tool_calls"));
        let supports_vision = parse_openai_model_supported_modality(item, "image")
            .or_else(|| parse_openai_model_supported_modality(item, "vision"));

        models.push(AiDiscoveredModel {
            id: id.to_string(),
            display_name,
            source: "remote".to_string(),
            context_window_tokens,
            max_output_tokens,
            supports_tool_calls,
            supports_vision,
        });
    }

    (data.is_empty() || !models.is_empty()).then_some(models)
}

pub(crate) fn parse_openai_model_supported_parameter(
    item: &Value,
    parameter: &str,
) -> Option<bool> {
    item.get("supported_parameters")
        .and_then(Value::as_array)
        .map(|parameters| {
            parameters
                .iter()
                .filter_map(Value::as_str)
                .any(|candidate| candidate == parameter)
        })
}

pub(crate) fn parse_openai_model_supported_modality(item: &Value, modality: &str) -> Option<bool> {
    item.get("architecture")
        .and_then(|architecture| architecture.get("input_modalities"))
        .and_then(Value::as_array)
        .map(|modalities| {
            modalities
                .iter()
                .filter_map(Value::as_str)
                .any(|candidate| candidate == modality)
        })
}

/// ZP-2026-0088：lastSeenAt 使用 ISO 8601 UTC；旧持久化里的 "unix:<secs>" 由前端兼容解析。
pub(crate) fn current_timestamp_string() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};

    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(duration) => {
            let seconds = duration.as_secs();
            // 天数的 civil-date 转换（Howard Hinnant 算法），避免引入 chrono 依赖。
            let days = (seconds / 86_400) as i64;
            let secs_of_day = seconds % 86_400;
            let civil = civil_from_days(days);
            format!(
                "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.000Z",
                civil.0,
                civil.1,
                civil.2,
                secs_of_day / 3_600,
                (secs_of_day % 3_600) / 60,
                secs_of_day % 60
            )
        }
        Err(_) => "1970-01-01T00:00:00.000Z".to_string(),
    }
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}
