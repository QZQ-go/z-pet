use super::credentials::ai_get_local_credential_for_ref;
use super::routing::{
    endpoint_kind_for_api_format, normalize_legacy_ai_provider_input,
    normalize_openai_compatible_base_url, openai_compatible_route_missing_base_url,
    redact_native_ai_base_url, resolve_native_ai_api_format, validate_ai_provider_id,
};
use super::types::{is_ai_credential_required, AiConnectionDiagnostic};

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
        None if !credential_required && provider_id == "openai-compatible" => {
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

    // ZP-2026-0129 retirement: the native per-protocol probes are gone. Every
    // route the Pi runtime can serve was handled by the shared bounded probe
    // above; what remains is an OpenAI-family root the Pi route cannot accept
    // or an unsupported build target. Both report a bounded diagnostic instead
    // of replaying onto a second executor.
    if provider_id == "openai-compatible"
        && normalize_openai_compatible_base_url(base_url.clone()).is_none()
    {
        return Ok(missing_base_url_diagnostic(
            provider_id,
            model_id,
            api_format,
            endpoint_kind,
            redacted_base_url,
        ));
    }
    Ok(AiConnectionDiagnostic {
        ok: false,
        provider_id,
        model_id,
        base_url: redacted_base_url,
        api_format,
        endpoint_kind,
        credential_source: if api_key.trim().is_empty() {
            "not-required".to_string()
        } else {
            "z-pet-local-file".to_string()
        },
        status_code: None,
        error_kind: Some("unsupported-capability".to_string()),
    })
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
