mod chat;
mod chat_diagnostics;
mod connection_tests;
pub(crate) mod credentials;
mod discovery;
mod genai_transport;
mod messages;
mod pet_actions;
mod pi_runtime;
mod pi_transport;
mod providers;
mod response_budget;
mod routing;
mod streaming;
mod types;

pub(crate) use pi_runtime::check_installed_runtime as check_pi_runtime;
pub(crate) use pi_runtime::initialize as initialize_pi_runtime;
pub(crate) use streaming::{cancel_all_streams, cancel_streams_for_window};

/// Reports actual executor prerequisites without sending credentials or making provider requests.
#[tauri::command]
pub(crate) async fn ai_assistant_capability(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    base_url: Option<String>,
) -> serde_json::Value {
    if !pi_runtime::supported_platform() {
        return serde_json::json!({"available":false,"reason":"unsupported-platform"});
    }
    let (provider, format, base, _) =
        routing::normalize_legacy_ai_provider_input(provider_id, api_format, base_url);
    let format = routing::resolve_native_ai_api_format(&provider, format);
    if !pi_runtime::assistant_allowed() {
        return serde_json::json!({"available":false,"reason":"pi-disabled"});
    }
    if !pi_transport::supports_route(&provider, &model_id, &format, base.as_deref()) {
        return serde_json::json!({"available":false,"reason":"unsupported-route"});
    }
    match pi_runtime::resolve().await {
        Ok(_) => serde_json::json!({
            "available":true,"reason":null,
            "shell":if cfg!(windows) { "powershell" } else { "bash" },
            "shellIsolation":if cfg!(windows) { "current-user" } else { "sandbox" },
        }),
        Err(error) => serde_json::json!({"available":false,"reason":error.kind}),
    }
}

#[tauri::command]
pub(crate) async fn ai_stream_text_chat(
    window: tauri::Window,
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    enable_pet_action_tools: Option<bool>,
    suite_id: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    request_id: String,
    diagnostic_context: Option<chat_diagnostics::DiagnosticContext>,
    on_event: tauri::ipc::Channel<streaming::AiStreamEvent>,
) -> Result<(), AiChatCommandError> {
    let diagnostic_context = diagnostic_context.unwrap_or_default();
    let conversation_id = diagnostic_context.conversation_id.clone();
    let message_id = diagnostic_context.message_id.clone();
    let trace = chat_diagnostics::ChatTrace::new(
        window.app_handle(),
        &request_id,
        diagnostic_context,
        suite_id.as_deref(),
        &provider_id,
        &model_id,
    );
    let diagnostic_request_id = request_id.clone();
    let mut result = trace
        .scope(streaming::stream_chat(
            window,
            provider_id,
            model_id,
            api_format,
            credential_ref,
            credential_policy,
            base_url,
            enable_pet_action_tools,
            suite_id,
            conversation_id,
            message_id,
            messages,
            request_id,
            on_event,
        ))
        .await;
    if let Err(error) = &mut result {
        error.diagnostic_summary.request_id = Some(diagnostic_request_id);
    }
    trace.finish(&result);
    result
}

#[tauri::command]
pub(crate) async fn ai_cancel_text_chat(window: tauri::Window, request_id: String) -> bool {
    streaming::cancel_chat(window, request_id)
}

use self::types::{
    AiChatCommandError, AiConnectionDiagnostic, AiModelDiscoveryConfig, AiModelDiscoveryResult,
    AiTextOnlyChatMessage, OpenAiCompatibleChatResult,
};
use std::time::Instant;
use tauri::Manager;

use super::diagnostics;

#[tauri::command]
pub(crate) async fn ai_complete_text_chat(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    enable_pet_action_tools: Option<bool>,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<OpenAiCompatibleChatResult, AiChatCommandError> {
    let started_at = Instant::now();
    let payload = serde_json::json!({
        "providerId": provider_id,
        "modelId": model_id,
        "apiFormat": api_format,
        "credentialPolicy": credential_policy,
        "hasCredentialRef": credential_ref.is_some(),
        "hasBaseUrl": base_url.is_some(),
        "enablePetActionTools": enable_pet_action_tools,
        "messageCount": messages.len(),
    });
    let result = chat::ai_complete_text_chat(
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
        enable_pet_action_tools,
        messages,
    )
    .await;

    if let Err(error) = &result {
        diagnostics::append_native_command_failure_diagnostic(
            "ai-native-request-command",
            "AI native request command failed",
            "ai_complete_text_chat",
            started_at,
            &error.kind,
            &error.diagnostic_summary.error_kind,
            Some(payload),
        );
    }

    result
}

#[tauri::command]
pub(crate) async fn ai_test_connection(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
) -> Result<AiConnectionDiagnostic, String> {
    let started_at = Instant::now();
    let payload = serde_json::json!({
        "providerId": provider_id,
        "modelId": model_id,
        "apiFormat": api_format,
        "credentialPolicy": credential_policy,
        "hasCredentialRef": credential_ref.is_some(),
        "hasBaseUrl": base_url.is_some(),
    });
    let result = connection_tests::ai_test_connection(
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
    )
    .await;

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_test_connection",
            started_at,
            error,
            classify_ai_command_error(error),
            Some(payload),
        );
    }

    result
}

#[tauri::command]
pub(crate) async fn ai_discover_models(
    provider_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    api_key: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    model_discovery: Option<AiModelDiscoveryConfig>,
) -> Result<AiModelDiscoveryResult, String> {
    let started_at = Instant::now();
    let payload = serde_json::json!({
        "providerId": provider_id,
        "apiFormat": api_format,
        "credentialPolicy": credential_policy,
        "hasCredentialRef": credential_ref.is_some(),
        "hasApiKey": api_key.is_some(),
        "hasBaseUrl": base_url.is_some(),
        "hasModelDiscovery": model_discovery.is_some(),
    });
    let result = discovery::ai_discover_models(
        provider_id,
        api_format,
        credential_ref,
        api_key,
        credential_policy,
        base_url,
        model_discovery,
    )
    .await;

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_discover_models",
            started_at,
            error,
            classify_ai_command_error(error),
            Some(payload),
        );
    }

    result
}

/// A local preflight check; never returns secret material or contacts a provider.
#[tauri::command]
pub(crate) fn ai_has_chat_credential(
    provider_id: String,
    credential_ref: Option<String>,
) -> Result<bool, String> {
    credentials::ai_get_local_credential_for_ref(credential_ref, provider_id, None)
        .map(|credential| credential.is_some_and(|value| !value.trim().is_empty()))
        .map_err(|_| "credential-unavailable".to_string())
}

#[tauri::command]
pub(crate) fn ai_get_credential(provider_id: String) -> Result<Option<String>, String> {
    let started_at = Instant::now();
    let payload = serde_json::json!({ "providerId": provider_id });
    let result = credentials::ai_get_credential(provider_id);

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_get_credential",
            started_at,
            error,
            classify_ai_command_error(error),
            Some(payload),
        );
    }

    result
}

#[tauri::command]
pub(crate) fn ai_set_credential(provider_id: String, credential: String) -> Result<(), String> {
    let started_at = Instant::now();
    let payload = serde_json::json!({
        "providerId": provider_id,
        "credentialPresent": !credential.trim().is_empty()
    });
    let result = credentials::ai_set_credential(provider_id, credential);

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_set_credential",
            started_at,
            error,
            classify_ai_command_error(error),
            Some(payload),
        );
    }

    result
}

#[tauri::command]
pub(crate) fn ai_delete_credential(provider_id: String) -> Result<(), String> {
    let started_at = Instant::now();
    let payload = serde_json::json!({ "providerId": provider_id });
    let result = credentials::ai_delete_credential(provider_id);

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_delete_credential",
            started_at,
            error,
            classify_ai_command_error(error),
            Some(payload),
        );
    }

    result
}

#[tauri::command]
pub(crate) fn ai_read_local_credentials(
) -> Result<std::collections::HashMap<String, String>, String> {
    let started_at = Instant::now();
    let result = credentials::ai_read_local_credentials();

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_read_local_credentials",
            started_at,
            error,
            classify_ai_command_error(error),
            None,
        );
    }

    result
}

#[tauri::command]
pub(crate) fn ai_write_local_credentials(
    credentials: std::collections::HashMap<String, String>,
) -> Result<(), String> {
    let started_at = Instant::now();
    let payload = serde_json::json!({ "providerCount": credentials.len() });
    let result = self::credentials::ai_write_local_credentials(credentials);

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_write_local_credentials",
            started_at,
            error,
            classify_ai_command_error(error),
            Some(payload),
        );
    }

    result
}

fn record_ai_string_command_diagnostic(
    command: &str,
    started_at: Instant,
    error: &str,
    error_kind: &str,
    payload: Option<serde_json::Value>,
) {
    diagnostics::append_native_command_failure_diagnostic(
        "ai-native-command",
        "AI native command failed",
        command,
        started_at,
        error,
        error_kind,
        payload,
    );
}

fn classify_ai_command_error(error: &str) -> &'static str {
    if error.contains("credential") || error.contains("keychain") {
        "credential"
    } else if error.contains("Unsupported AI") || error.contains("provider") {
        "invalid-provider"
    } else if error.contains("model") {
        "invalid-model"
    } else if error.contains("network") || error.contains("request") {
        "network"
    } else if error.contains("symlink") {
        "unsafe-path"
    } else {
        "native-ai"
    }
}

#[cfg(test)]
pub(crate) use self::{
    connection_tests::*, credentials::*, discovery::*, pet_actions::*, providers::*,
    response_budget::*, routing::*, types::*,
};

#[cfg(test)]
mod tests;
