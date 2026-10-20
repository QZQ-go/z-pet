use serde_json::Value;

use super::credentials::ai_get_local_credential_for_ref;
use super::providers::{
    anthropic_messages_url, extract_openai_chat_completions_text,
    gemini_stream_generate_content_url, openai_chat_completions_url,
};
use super::routing::{
    endpoint_kind_for_api_format, map_ai_http_status, map_ai_transport_error,
    normalize_anthropic_messages_base_url, normalize_gemini_generate_content_base_url,
    normalize_legacy_ai_provider_input, normalize_openai_compatible_base_url,
    openai_compatible_route_missing_base_url, opencode_go_session_header,
    redact_native_ai_base_url, redact_url_origin, resolve_native_ai_api_format,
    strip_known_ai_endpoint_suffixes, validate_ai_provider_id, wecode_model_candidates,
};
use super::types::{
    is_ai_credential_required, AiConnectionDiagnostic, AnthropicContentPart, AnthropicMessage,
    AnthropicMessagesRequest, GeminiContent, GeminiGenerateContentRequest, GeminiGenerationConfig,
    GeminiPart, OpenAiChatCompletionsRequest, OpenAiChatCompletionsResponse,
    OpenAiConnectionTestResponsesRequest, OpenAiConnectionTestResponsesResponse, OpenAiMessage,
    AI_CONNECTION_TEST_TIMEOUT, AI_HTTP_USER_AGENT, ANTHROPIC_VERSION,
};

pub(crate) async fn ai_test_connection(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    service_preset_id: Option<String>,
) -> Result<AiConnectionDiagnostic, String> {
    test_connection_with_credential_lookup(
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
        service_preset_id,
        ai_get_local_credential_for_ref,
    )
    .await
}

// Exercise the same route and request preparation without touching the user's
// credential file in loopback tests.
pub(super) async fn test_connection_with_credential_lookup(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    service_preset_id: Option<String>,
    credential_lookup: impl FnOnce(
        Option<String>,
        String,
        Option<String>,
    ) -> Result<Option<String>, String>,
) -> Result<AiConnectionDiagnostic, String> {
    let (provider_id, api_format, base_url, legacy_provider_id) =
        normalize_legacy_ai_provider_input(provider_id, api_format, base_url);
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
    let api_format = resolve_native_ai_api_format(&provider_id, api_format);
    let credential_required = is_ai_credential_required(credential_policy.as_deref());
    let endpoint_kind = endpoint_kind_for_api_format(&api_format);
    let redacted_base_url = redact_native_ai_base_url(&provider_id, base_url.clone());

    if openai_compatible_route_missing_base_url(&provider_id, &api_format, base_url.as_deref()) {
        return Ok(missing_base_url_diagnostic(
            provider_id,
            model_id,
            api_format,
            endpoint_kind,
            redacted_base_url,
        ));
    }

    if !matches!(
        provider_id.as_str(),
        "openai-compatible" | "anthropic" | "gemini"
    ) && !(matches!(provider_id.as_str(), "openai" | "openrouter")
        && matches!(
            api_format.as_str(),
            "openai-chat-completions" | "openai-responses"
        ))
    {
        return Ok(AiConnectionDiagnostic {
            ok: false,
            provider_id,
            model_id,
            base_url: redacted_base_url,
            api_format: "ai-sdk-adapter-fallback".to_string(),
            endpoint_kind: "sdk-adapter".to_string(),
            credential_source: "missing".to_string(),
            status_code: None,
            error_kind: Some("unsupported-capability".to_string()),
        });
    }

    if model_id.trim().is_empty() {
        return Ok(AiConnectionDiagnostic {
            ok: false,
            provider_id,
            model_id,
            base_url: redacted_base_url,
            api_format: api_format.clone(),
            endpoint_kind: endpoint_kind.clone(),
            credential_source: "z-pet-local-file".to_string(),
            status_code: None,
            error_kind: Some("unsupported-capability".to_string()),
        });
    }

    let credential = if credential_policy.as_deref() == Some("none") {
        None
    } else {
        credential_lookup(credential_ref, provider_id.clone(), legacy_provider_id)?
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
    };

    let api_key = match credential {
        Some(api_key) => api_key,
        None if !credential_required
            && provider_id == "openai-compatible"
            && matches!(
                api_format.as_str(),
                "openai-chat-completions" | "openai-responses"
            ) =>
        {
            String::new()
        }
        None => {
            return Ok(AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url,
                api_format: api_format.clone(),
                endpoint_kind: endpoint_kind.clone(),
                credential_source: "missing".to_string(),
                status_code: None,
                error_kind: Some("missing-credential".to_string()),
            });
        }
    };

    // Explicit Pi Chat / Responses routes share the same resolver and bounded
    // probe as text chat. Other routes retain their established native probes.
    if super::pi_transport::selected(&provider_id, &model_id, &api_format, base_url.as_deref()) {
        let credential_source = if api_key.trim().is_empty() {
            "not-required".to_string()
        } else {
            "z-pet-local-file".to_string()
        };
        let request_id = super::chat_diagnostics::current_request_id().unwrap_or_else(|| {
            format!(
                "connection-test-{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|duration| duration.as_nanos())
                    .unwrap_or_default()
            )
        });
        let probe_result = super::pi_transport::probe(
            &request_id,
            &provider_id,
            service_preset_id.as_deref(),
            Some(&api_format),
            credential_policy.as_deref(),
            base_url.as_deref().unwrap_or_default(),
            &model_id,
            &api_key,
        )
        .await;
        return Ok(match probe_result {
            Ok(_) => AiConnectionDiagnostic {
                ok: true,
                provider_id,
                model_id,
                base_url: redacted_base_url,
                api_format,
                endpoint_kind,
                credential_source,
                status_code: None,
                error_kind: None,
            },
            Err(error) => AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url,
                api_format,
                endpoint_kind,
                credential_source,
                status_code: error.status_code,
                error_kind: Some(error.kind),
            },
        });
    }

    if api_format == "ai-sdk-adapter-fallback" {
        return Ok(AiConnectionDiagnostic {
            ok: false,
            provider_id,
            model_id,
            base_url: redacted_base_url,
            api_format,
            endpoint_kind,
            credential_source: "z-pet-local-file".to_string(),
            status_code: None,
            error_kind: Some("unsupported-capability".to_string()),
        });
    }

    if api_format == "anthropic-messages"
        && (provider_id == "anthropic" || provider_id == "openai-compatible")
    {
        return Ok(
            test_anthropic_messages_connection(api_key, provider_id, model_id, base_url).await,
        );
    }

    if api_format == "gemini-generate-content"
        && (provider_id == "gemini" || provider_id == "openai-compatible")
    {
        return Ok(test_gemini_generate_content_connection(
            api_key,
            provider_id,
            model_id,
            base_url,
        )
        .await);
    }

    if api_format == "openai-chat-completions" {
        let Some(base) = normalize_openai_compatible_base_url(base_url) else {
            return Ok(missing_base_url_diagnostic(
                provider_id,
                model_id,
                api_format,
                endpoint_kind,
                redacted_base_url,
            ));
        };
        return Ok(test_openai_chat_completions_connection_at_base_url(
            api_key,
            provider_id.clone(),
            model_id,
            &base,
        )
        .await);
    }

    Ok(test_openai_compatible_connection(api_key, provider_id, model_id, base_url).await)
}

pub(crate) async fn test_anthropic_messages_connection(
    api_key: String,
    provider_id: String,
    model_id: String,
    base_url: Option<String>,
) -> AiConnectionDiagnostic {
    let normalized_base_url = normalize_anthropic_messages_base_url(base_url.clone());
    let redacted_base_url = redact_url_origin(&normalized_base_url);
    let client = match reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .timeout(AI_CONNECTION_TEST_TIMEOUT)
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url,
                api_format: "anthropic-messages".to_string(),
                endpoint_kind: "messages".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: None,
                error_kind: Some("provider-unavailable".to_string()),
            };
        }
    };
    let request_body = AnthropicMessagesRequest {
        model: model_id.clone(),
        messages: vec![AnthropicMessage {
            role: "user".to_string(),
            content: vec![AnthropicContentPart::Text {
                text: "z-pet connection test".to_string(),
            }],
        }],
        max_tokens: 16,
        stream: false,
        system: None,
        tools: None,
    };
    let response = match client
        .post(anthropic_messages_url(&normalized_base_url))
        .header("x-api-key", &api_key)
        .header("anthropic-version", ANTHROPIC_VERSION)
        .json(&request_body)
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url,
                api_format: "anthropic-messages".to_string(),
                endpoint_kind: "messages".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: None,
                error_kind: Some(map_ai_transport_error(error)),
            };
        }
    };

    let status = response.status();
    if status.is_success() {
        return AiConnectionDiagnostic {
            ok: true,
            provider_id,
            model_id,
            base_url: redacted_base_url,
            api_format: "anthropic-messages".to_string(),
            endpoint_kind: "messages".to_string(),
            credential_source: "z-pet-local-file".to_string(),
            status_code: Some(status.as_u16()),
            error_kind: None,
        };
    }

    let response_body = super::response_budget::read_bounded_response_body(response)
        .await
        .unwrap_or_default();
    AiConnectionDiagnostic {
        ok: false,
        provider_id,
        model_id,
        base_url: redacted_base_url,
        api_format: "anthropic-messages".to_string(),
        endpoint_kind: "messages".to_string(),
        credential_source: "z-pet-local-file".to_string(),
        status_code: Some(status.as_u16()),
        error_kind: Some(map_ai_http_status(status, &response_body)),
    }
}

pub(crate) async fn test_gemini_generate_content_connection(
    api_key: String,
    provider_id: String,
    model_id: String,
    base_url: Option<String>,
) -> AiConnectionDiagnostic {
    let normalized_base_url = normalize_gemini_generate_content_base_url(base_url);
    let redacted_base_url = redact_url_origin(&normalized_base_url);
    let client = match reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .timeout(AI_CONNECTION_TEST_TIMEOUT)
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url,
                api_format: "gemini-generate-content".to_string(),
                endpoint_kind: "generate-content".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: None,
                error_kind: Some("provider-unavailable".to_string()),
            };
        }
    };
    let request_body = GeminiGenerateContentRequest {
        contents: vec![GeminiContent {
            role: "user".to_string(),
            parts: vec![GeminiPart {
                text: Some("z-pet connection test".to_string()),
                function_call: None,
                inline_data: None,
            }],
        }],
        system_instruction: None,
        generation_config: GeminiGenerationConfig {
            max_output_tokens: 16,
        },
        tools: None,
    };
    let response = match client
        .post(gemini_stream_generate_content_url(
            &normalized_base_url,
            &model_id,
        ))
        .header("x-goog-api-key", &api_key)
        .json(&request_body)
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url,
                api_format: "gemini-generate-content".to_string(),
                endpoint_kind: "generate-content".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: None,
                error_kind: Some(map_ai_transport_error(error)),
            };
        }
    };

    let status = response.status();
    if status.is_success() {
        return AiConnectionDiagnostic {
            ok: true,
            provider_id,
            model_id,
            base_url: redacted_base_url,
            api_format: "gemini-generate-content".to_string(),
            endpoint_kind: "generate-content".to_string(),
            credential_source: "z-pet-local-file".to_string(),
            status_code: Some(status.as_u16()),
            error_kind: None,
        };
    }

    let response_body = super::response_budget::read_bounded_response_body(response)
        .await
        .unwrap_or_default();
    AiConnectionDiagnostic {
        ok: false,
        provider_id,
        model_id,
        base_url: redacted_base_url,
        api_format: "gemini-generate-content".to_string(),
        endpoint_kind: "generate-content".to_string(),
        credential_source: "z-pet-local-file".to_string(),
        status_code: Some(status.as_u16()),
        error_kind: Some(map_ai_http_status(status, &response_body)),
    }
}

pub(crate) async fn test_openai_chat_completions_connection_at_base_url(
    api_key: String,
    provider_id: String,
    model_id: String,
    base_url: &str,
) -> AiConnectionDiagnostic {
    let normalized_base_url = strip_known_ai_endpoint_suffixes(base_url);
    let redacted_base_url = redact_url_origin(&normalized_base_url);
    let credential_source = if api_key.trim().is_empty() {
        "not-required".to_string()
    } else {
        "z-pet-local-file".to_string()
    };
    let client = match reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .timeout(AI_CONNECTION_TEST_TIMEOUT)
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url.clone(),
                api_format: "openai-chat-completions".to_string(),
                endpoint_kind: "chat-completions".to_string(),
                credential_source: credential_source.clone(),
                status_code: None,
                error_kind: Some("provider-unavailable".to_string()),
            };
        }
    };

    let request_body = OpenAiChatCompletionsRequest {
        model: model_id.clone(),
        messages: vec![OpenAiMessage {
            role: "user".to_string(),
            content: Value::String("z-pet connection test".to_string()),
        }],
        stream: false,
        tools: None,
        max_tokens: Some(16),
    };

    let mut request = client
        .post(openai_chat_completions_url(&normalized_base_url))
        .json(&request_body);
    if !api_key.trim().is_empty() {
        request = request.bearer_auth(&api_key);
    }
    if let Some(session_id) = opencode_go_session_header(&normalized_base_url) {
        request = request.header("x-opencode-session", session_id);
    }
    let response = match request.send().await {
        Ok(response) => response,
        Err(error) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redacted_base_url.clone(),
                api_format: "openai-chat-completions".to_string(),
                endpoint_kind: "chat-completions".to_string(),
                credential_source: credential_source.clone(),
                status_code: None,
                error_kind: Some(map_ai_transport_error(error)),
            };
        }
    };

    let status = response.status();
    let response_body = super::response_budget::read_bounded_response_body(response)
        .await
        .unwrap_or_default();
    if status.is_success() {
        let has_assistant_text =
            serde_json::from_str::<OpenAiChatCompletionsResponse>(&response_body)
                .map(extract_openai_chat_completions_text)
                .map(|text| !text.trim().is_empty())
                .unwrap_or(false);

        return AiConnectionDiagnostic {
            ok: has_assistant_text,
            provider_id,
            model_id,
            base_url: redacted_base_url.clone(),
            api_format: "openai-chat-completions".to_string(),
            endpoint_kind: "chat-completions".to_string(),
            credential_source: credential_source.clone(),
            status_code: Some(status.as_u16()),
            error_kind: if has_assistant_text {
                None
            } else {
                Some("provider-unavailable".to_string())
            },
        };
    }

    AiConnectionDiagnostic {
        ok: false,
        provider_id,
        model_id,
        base_url: redacted_base_url.clone(),
        api_format: "openai-chat-completions".to_string(),
        endpoint_kind: "chat-completions".to_string(),
        credential_source,
        status_code: Some(status.as_u16()),
        error_kind: Some(map_ai_http_status(status, &response_body)),
    }
}

fn missing_base_url_diagnostic(
    provider_id: String,
    model_id: String,
    api_format: String,
    endpoint_kind: String,
    base_url: Option<String>,
) -> AiConnectionDiagnostic {
    AiConnectionDiagnostic {
        ok: false,
        provider_id,
        model_id,
        base_url,
        api_format,
        endpoint_kind,
        credential_source: "z-pet-local-file".to_string(),
        status_code: None,
        error_kind: Some("missing-base-url".to_string()),
    }
}

pub(crate) async fn test_openai_compatible_connection(
    api_key: String,
    provider_id: String,
    model_id: String,
    base_url: Option<String>,
) -> AiConnectionDiagnostic {
    let Some(base_url) = normalize_openai_compatible_base_url(base_url) else {
        return missing_base_url_diagnostic(
            provider_id,
            model_id,
            "openai-responses".to_string(),
            "responses".to_string(),
            None,
        );
    };
    let request_url = format!("{}/responses", base_url);
    let credential_source = if api_key.trim().is_empty() {
        "not-required".to_string()
    } else {
        "z-pet-local-file".to_string()
    };
    let client = match reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .timeout(AI_CONNECTION_TEST_TIMEOUT)
        .build()
    {
        Ok(client) => client,
        Err(_) => {
            return AiConnectionDiagnostic {
                ok: false,
                provider_id,
                model_id,
                base_url: redact_url_origin(&base_url),
                api_format: "openai-responses".to_string(),
                endpoint_kind: "responses".to_string(),
                credential_source,
                status_code: None,
                error_kind: Some("provider-unavailable".to_string()),
            };
        }
    };
    let mut last_status_code = None;
    let mut last_error_kind = Some("model-unavailable".to_string());

    for candidate_model_id in wecode_model_candidates(&model_id).iter() {
        let request_body = OpenAiConnectionTestResponsesRequest {
            model: candidate_model_id.to_string(),
            instructions: "You are a z-pet connection test responder.".to_string(),
            input: vec![OpenAiMessage {
                role: "user".to_string(),
                content: serde_json::json!([{
                    "type": "input_text",
                    "text": "z-pet connection test",
                }]),
            }],
            max_output_tokens: 16,
            store: false,
            stream: false,
        };

        let response = {
            let mut request = client.post(&request_url).json(&request_body);
            if !api_key.trim().is_empty() {
                request = request.bearer_auth(&api_key);
            }
            request.send().await
        };
        let response = match response {
            Ok(response) => response,
            Err(error) => {
                return AiConnectionDiagnostic {
                    ok: false,
                    provider_id,
                    model_id,
                    base_url: redact_url_origin(&base_url),
                    api_format: "openai-responses".to_string(),
                    endpoint_kind: "responses".to_string(),
                    credential_source,
                    status_code: None,
                    error_kind: Some(map_ai_transport_error(error)),
                };
            }
        };

        let status = response.status();
        let response_body = match super::response_budget::read_bounded_response_body(response).await
        {
            Ok(body) => body,
            Err(error)
                if error.kind == super::response_budget::RESPONSE_BYTE_LIMIT
                    && !status.is_success() =>
            {
                String::new()
            }
            Err(error) => {
                return AiConnectionDiagnostic {
                    ok: false,
                    provider_id,
                    model_id,
                    base_url: redact_url_origin(&base_url),
                    api_format: "openai-responses".to_string(),
                    endpoint_kind: "responses".to_string(),
                    credential_source,
                    status_code: Some(status.as_u16()),
                    error_kind: Some(
                        if error.kind == super::response_budget::RESPONSE_BYTE_LIMIT {
                            "provider-unavailable".to_string()
                        } else {
                            error.kind
                        },
                    ),
                };
            }
        };
        if status.is_success() {
            let has_generation_evidence =
                serde_json::from_str::<OpenAiConnectionTestResponsesResponse>(&response_body)
                    .map(responses_probe_has_generation_evidence)
                    .unwrap_or(false);
            return AiConnectionDiagnostic {
                ok: has_generation_evidence,
                provider_id,
                model_id,
                base_url: redact_url_origin(&base_url),
                api_format: "openai-responses".to_string(),
                endpoint_kind: "responses".to_string(),
                credential_source,
                status_code: Some(status.as_u16()),
                error_kind: if has_generation_evidence {
                    None
                } else {
                    Some("provider-unavailable".to_string())
                },
            };
        }

        let rejects_output_budget = (status == reqwest::StatusCode::BAD_REQUEST
            || status == reqwest::StatusCode::UNPROCESSABLE_ENTITY)
            && serde_json::from_str::<Value>(&response_body)
                .ok()
                .is_some_and(|body| {
                    body.pointer("/error/param").and_then(Value::as_str)
                        == Some("max_output_tokens")
                        || body
                            .pointer("/error/message")
                            .and_then(Value::as_str)
                            .or_else(|| body.get("error").and_then(Value::as_str))
                            .is_some_and(|message| message.contains("max_output_tokens"))
                });
        let error_kind = if rejects_output_budget {
            "unsupported-capability".to_string()
        } else {
            map_ai_http_status(status, &response_body)
        };
        last_status_code = Some(status.as_u16());
        last_error_kind = Some(error_kind.clone());

        if error_kind != "model-unavailable" {
            break;
        }
    }

    AiConnectionDiagnostic {
        ok: false,
        provider_id,
        model_id,
        base_url: redact_url_origin(&base_url),
        api_format: "openai-responses".to_string(),
        endpoint_kind: "responses".to_string(),
        credential_source,
        status_code: last_status_code,
        error_kind: last_error_kind,
    }
}

fn responses_probe_has_generation_evidence(
    response: OpenAiConnectionTestResponsesResponse,
) -> bool {
    if response.error.is_some() {
        return false;
    }
    let incomplete_reason = response
        .incomplete_details
        .as_ref()
        .and_then(|details| details.reason.as_deref());
    let valid_terminal_status = match response.status.as_deref() {
        Some("completed") => incomplete_reason.is_none(),
        Some("incomplete") => incomplete_reason == Some("max_output_tokens"),
        _ => false,
    };
    if !valid_terminal_status {
        return false;
    }

    if response
        .output_text
        .as_ref()
        .is_some_and(|text| !text.trim().is_empty())
    {
        return true;
    }

    response.output.unwrap_or_default().into_iter().any(|item| {
        item.item_type.as_deref() == Some("message")
            && item.role.as_deref() == Some("assistant")
            && item.content.unwrap_or_default().into_iter().any(|part| {
                part.part_type.as_deref() == Some("output_text")
                    && part.text.is_some_and(|text| !text.trim().is_empty())
            })
    })
}
