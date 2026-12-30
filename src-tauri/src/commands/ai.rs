mod chat;
// Hosted turn admission and settlement (crate::commands::chat_turns) write the
// same chat request evidence as the window path, so the module is crate-visible.
pub(crate) mod chat_diagnostics;
mod connection_tests;
pub(crate) mod credentials;
mod discovery;
#[cfg(test)]
pub(crate) mod loopback_tests;
mod messages;
mod pi_runtime;
mod pi_transport;
#[cfg(test)]
pub(crate) use pi_transport::tests::responses_stream;
#[cfg(test)]
pub(super) use pi_transport::WORKER_PROTOCOL_VERSION;
mod response_budget;
mod routing;
mod streaming;
mod types;

pub(crate) use pi_runtime::check_installed_runtime as check_pi_runtime;
pub(crate) use pi_runtime::initialize as initialize_pi_runtime;
pub(crate) use pi_runtime::supported_platform as pi_supported_platform;
pub(crate) use pi_transport::{prepare_session_fork, FrozenImageAnalysisRoute, ImageAnalysisRoute, PiSessionBinding};
pub(crate) use streaming::{
    active_stream_requests_for_suite, cancel_stream_for_request, cancel_stream_for_suite_request,
    cancel_streams_for_window, has_active_streams, is_shutting_down,
    is_suite_stream_request_active, shutdown_streams, wait_for_stream_shutdown,
    wait_for_suite_stream_request_drain,
};
#[cfg(test)]
pub(crate) use streaming::{cancellation_reason, register_test_stream_for_suite};
pub(crate) use streaming::{
    run_hosted_pi, HostedActivity, HostedPiRoute, HostedPiTurnContext, HostedSession,
    HostedToolNote,
};
pub(crate) use types::{AiTextOnlyChatMessage, OpenAiPetActionSuggestion};

/// ZP-2026-0159 C：assistant broker 内的委托分析子请求入口。父任务的取消
/// 信号贯穿子 worker。模型配置与凭据由原生受理时固定，工具结果仅返回分析与图像元数据。
/// 返回分析文本，或一个可修复的单次终态错误码（映射在本模块内完成）。
/// 子请求计入聊天诊断的低敏摘要；图片字节永不入账。
pub(crate) async fn run_image_analysis(
    snapshot: &FrozenImageAnalysisRoute,
    request_id: &str,
    prompt: &str,
    image: &crate::commands::assistant::ImagePayload,
    delivered_bytes: u64,
    cancel: &mut tokio::sync::watch::Receiver<bool>,
) -> Result<String, &'static str> {
    let started = std::time::Instant::now();
    let route = &snapshot.route;
    chat_diagnostics::record(
        "image-analysis-start",
        serde_json::json!({
            "taskId": request_id,
            "providerId": route.provider_id,
            "modelId": route.model_id,
            "apiFormat": route.api_format,
            "promptChars": prompt.chars().count(),
            "deliveredBytes": delivered_bytes,
        }),
    );
    let outcome = pi_transport::analyze_image_with_route(
        snapshot,
        request_id,
        prompt,
        image,
        delivered_bytes,
        cancel,
    )
    .await;
    let elapsed_ms = started.elapsed().as_millis() as u64;
    match &outcome {
        Ok(text) => chat_diagnostics::record(
            "image-analysis-ended",
            serde_json::json!({"taskId":request_id,"outcome":"ok","elapsedMs":elapsed_ms,"analysisChars":text.chars().count()}),
        ),
        Err(error) => chat_diagnostics::record(
            "image-analysis-ended",
            serde_json::json!({"taskId":request_id,"outcome":"failed","kind":error.kind,"elapsedMs":elapsed_ms}),
        ),
    }
    outcome.map_err(|error| match error.kind.as_str() {
        "missing-credential" => "image-analysis-missing-credential",
        "invalid-credential" => "image-analysis-invalid-credential",
        "model-unavailable" => "image-analysis-model-unavailable",
        "image-analysis-cancelled" => "cancelled",
        _ => "image-analysis-unavailable",
    })
}

/// Read-only readiness facts of the private Node runtime for the assistant
/// authoring check (ZP-2026-0158 A): (status, version, source). No process
/// spawn and no provider request.
pub(crate) fn authoring_node_fact() -> (&'static str, Option<String>, Option<&'static str>) {
    pi_runtime::authoring_node_fact()
}

/// Whether the Pi assistant transport is enabled on this build. The authoring
/// readiness check reports the v2 image-input phase from this fact alone
/// (ZP-2026-0158 D); no route, credential or provider is touched.
pub(crate) fn authoring_pi_enabled() -> bool {
    pi_runtime::enabled()
}

/// Verified executable of the private Node runtime for managed skill script
/// execution (ZP-2026-0158 B). Uses the same validated resolution as Pi; the
/// caller executes an app-owned binary, never a PATH lookup.
pub(crate) async fn authoring_node_executable() -> Result<std::path::PathBuf, String> {
    pi_runtime::resolve()
        .await
        .map(|(node, _)| node)
        .map_err(|error| error.kind.to_owned())
}

/// Resource directory the shell registered for the private runtimes. The
/// managed Python resolver (ZP-2026-0158 B) reads its own component from here
/// instead of keeping a second registration path.
pub(crate) fn pi_resource_directory() -> Option<std::path::PathBuf> {
    pi_runtime::resource_directory()
}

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
    if !pi_transport::selected(&provider, &model_id, &format, base.as_deref()) {
        return serde_json::json!({"available":false,"reason":"unsupported-route"});
    }
    match pi_runtime::resolve().await {
        Ok(_) => serde_json::json!({
            "available":true,"reason":null,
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
    skills_snapshot_id: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    request_id: String,
    diagnostic_context: Option<chat_diagnostics::DiagnosticContext>,
    on_event: tauri::ipc::Channel<streaming::AiStreamEvent>,
    service_preset_id: Option<String>,
    model_supports_images: Option<bool>,
    image_analysis: Option<streaming::ImageAnalysisRouteArgs>,
    model_context_window: Option<u32>,
    model_max_output_tokens: Option<u32>,
    reasoning: Option<String>,
    reasoning_budget: Option<u32>,
    reasoning_toggle: Option<bool>,
    reasoning_catalog_selection: Option<bool>,
    reasoning_profile: Option<serde_json::Value>,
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
    // Keep the IPC command future small so Tauri can move it through its spawn
    // wrappers on the Windows UI thread's limited stack.
    let stream = Box::pin(streaming::stream_chat(
        window,
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
        enable_pet_action_tools,
        suite_id,
        skills_snapshot_id,
        conversation_id,
        message_id,
        messages,
        request_id,
        on_event,
        service_preset_id,
        model_supports_images,
        image_analysis,
        types::AiModelRequestOptions {
            pi_session_id: None,
            context_window: model_context_window,
            max_output_tokens: model_max_output_tokens,
            reasoning,
            reasoning_budget,
            reasoning_toggle,
            reasoning_catalog_selection: reasoning_catalog_selection.unwrap_or_default(),
            reasoning_profile,
            ..Default::default()
        },
    ));
    let mut result = trace.scope(stream).await;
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
    OpenAiCompatibleChatResult,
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
    service_preset_id: Option<String>,
    model_context_window: Option<u32>,
    model_max_output_tokens: Option<u32>,
    reasoning: Option<String>,
    reasoning_budget: Option<u32>,
    reasoning_toggle: Option<bool>,
    reasoning_catalog_selection: Option<bool>,
    reasoning_profile: Option<serde_json::Value>,
) -> Result<OpenAiCompatibleChatResult, AiChatCommandError> {
    let started_at = Instant::now();
    let payload = serde_json::json!({
        "providerId": provider_id,
        "modelId": model_id,
        "apiFormat": api_format,
        "credentialPolicy": credential_policy,
        "hasCredentialRef": credential_ref.is_some(),
        "hasBaseUrl": base_url.is_some(),
        "servicePresetId": service_preset_id,
        "enablePetActionTools": enable_pet_action_tools,
        "messageCount": messages.len(),
    });
    let result = chat::ai_complete_text_chat_with_preset(
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
        enable_pet_action_tools,
        messages,
        service_preset_id,
        types::AiModelRequestOptions {
            pi_session_id: None,
            context_window: model_context_window,
            max_output_tokens: model_max_output_tokens,
            reasoning,
            reasoning_budget,
            reasoning_toggle,
            reasoning_catalog_selection: reasoning_catalog_selection.unwrap_or_default(),
            reasoning_profile,
            ..Default::default()
        },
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
    window: tauri::Window,
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    service_preset_id: Option<String>,
) -> Result<AiConnectionDiagnostic, String> {
    let started_at = Instant::now();
    let payload = serde_json::json!({
        "providerId": provider_id,
        "modelId": model_id,
        "apiFormat": api_format,
        "credentialPolicy": credential_policy,
        "hasCredentialRef": credential_ref.is_some(),
        "hasBaseUrl": base_url.is_some(),
        "servicePresetId": service_preset_id,
    });
    let (request_id, registration) =
        streaming::register_generated_request(window.label(), "connection-test")
            .map_err(|error| error.kind)?;
    let trace = chat_diagnostics::ChatTrace::new(
        window.app_handle(),
        &request_id,
        Default::default(),
        None,
        &provider_id,
        &model_id,
    );
    let mut cancel = registration.receiver.clone();
    let result = trace
        .scope(async {
            tokio::select! {
                biased;
                _ = cancel.changed() => Err("cancelled".to_string()),
                result = connection_tests::ai_test_connection(
                    provider_id, model_id, api_format, credential_ref, credential_policy,
                    base_url, service_preset_id,
                ) => result,
            }
        })
        .await;
    let trace_result = match &result {
        Ok(diagnostic) if diagnostic.ok => Ok(()),
        Ok(diagnostic) => Err(types::AiNativeChatError {
            kind: diagnostic
                .error_kind
                .clone()
                .unwrap_or_else(|| "unknown".to_string()),
            status_code: diagnostic.status_code,
            failure_stage: "connection-test".to_string(),
        }),
        Err(error) => Err(types::AiNativeChatError::with_stage(
            error,
            "connection-test",
        )),
    };
    trace.finish_operation(&trace_result);
    drop(registration);

    match &result {
        Ok(diagnostic) => record_ai_connection_test_diagnostic(started_at, diagnostic, payload),
        Err(error) => diagnostics::append_native_command_failure_diagnostic(
            "ai-connection-test",
            "AI connection test failed",
            "ai_test_connection",
            started_at,
            error,
            classify_ai_command_error(error),
            Some(payload),
        ),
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
    service_preset_id: Option<String>,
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
        "servicePresetId": service_preset_id,
    });
    let result = discovery::ai_discover_models(
        provider_id,
        api_format,
        credential_ref,
        api_key,
        credential_policy,
        base_url,
        model_discovery,
        service_preset_id,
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

/// Returns the lock-pinned, credential-free Pi catalog page for one product binding.
#[tauri::command]
pub(crate) async fn ai_get_model_catalog(
    window: tauri::Window,
    provider_id: String,
    service_preset_id: Option<String>,
    api_format: Option<String>,
    base_url: Option<String>,
    model_id: Option<String>,
    cursor: Option<String>,
) -> Result<serde_json::Value, String> {
    if provider_id.trim().is_empty() {
        return Err("invalid-provider".to_string());
    }
    let owner = window.label().to_string();
    let (request_id, registration) =
        streaming::register_generated_request(&owner, "catalog").map_err(|error| error.kind)?;
    let mut cancel = registration.receiver.clone();
    let result = tokio::select! {
        biased;
        _ = cancel.changed() => Err(crate::commands::ai::types::AiNativeChatError::new("cancelled")),
        result = pi_transport::model_catalog(
            &request_id,
            &provider_id,
            service_preset_id.as_deref(),
            api_format.as_deref(),
            base_url.as_deref(),
            model_id.as_deref(),
            cursor.as_deref(),
        ) => result,
    };
    drop(registration);
    result.map_err(|error| error.kind)
}

/// Returns Pi's connection-scoped auth configuration state without exposing a
/// credential to the renderer. For Pi-owned compatible Chat routes, the host
/// sends the resolved key only over the one-shot worker stdin so Pi's
/// `checkAuth()` can read a temporary connection-scoped credential store.
#[tauri::command]
pub(crate) async fn ai_get_auth_status(
    window: tauri::Window,
    provider_id: String,
    model_id: Option<String>,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    service_preset_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let (provider_id, api_format, base_url, legacy_provider_id) =
        routing::normalize_legacy_ai_provider_input(provider_id, api_format, base_url);
    let api_format = routing::resolve_native_ai_api_format(&provider_id, api_format);
    let owner = window.label().to_string();
    let (request_id, registration) =
        streaming::register_generated_request(&owner, "auth-status").map_err(|error| error.kind)?;
    let policy = credential_policy.as_deref().unwrap_or("required");
    let credential_result = if policy == "none" {
        Ok(None)
    } else {
        credentials::ai_get_local_credential_for_ref(
            credential_ref,
            provider_id.clone(),
            legacy_provider_id,
        )
    };
    let (credential_status, credential) = match credential_result {
        Ok(value) => (
            if value
                .as_deref()
                .is_some_and(|value| !value.trim().is_empty())
            {
                "configured"
            } else {
                "missing"
            },
            value,
        ),
        // A storage read failure is intentionally indistinguishable from any
        // other unavailable credential backend at the worker boundary.
        Err(_) => ("unavailable", None),
    };
    let pi_credential = if pi_transport::selected(
        &provider_id,
        model_id.as_deref().unwrap_or("__auth-status__"),
        &api_format,
        base_url.as_deref(),
    ) && policy != "none"
    {
        credential.as_deref()
    } else {
        None
    };
    let trace = chat_diagnostics::ChatTrace::new(
        window.app_handle(),
        &request_id,
        Default::default(),
        None,
        &provider_id,
        model_id.as_deref().unwrap_or("__auth-status__"),
    );
    let mut cancel = registration.receiver.clone();
    let result = trace.scope(async { tokio::select! {
        biased;
        _ = cancel.changed() => Err(crate::commands::ai::types::AiNativeChatError::new("cancelled")),
        result = pi_transport::auth_status(
            &request_id,
            &provider_id,
            service_preset_id.as_deref(),
            Some(&api_format),
            base_url.as_deref(),
            model_id.as_deref(),
            policy,
            credential_status,
            pi_credential,
        ) => result,
    } }).await;
    trace.finish_operation(&result);
    drop(registration);
    result.map_err(|error| error.kind)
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

/// ZP-2026-0085：只读存储健康检查——平台策略、权限实测与风险提示 key。
/// 不返回任何 secret，也不修改权限。
#[tauri::command]
pub(crate) fn ai_get_credential_storage_health(
) -> Result<credentials::AiCredentialStorageHealth, String> {
    let started_at = Instant::now();
    let result = credentials::credential_storage_health();

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_get_credential_storage_health",
            started_at,
            error,
            classify_ai_command_error(error),
            None,
        );
    }

    result
}

/// ZP-2026-0085：单项保存凭据（intent API）。空白值等价删除该 ref。
/// 只允许设置表面窗口调用；诊断 payload 不包含凭据值。
#[tauri::command]
pub(crate) fn ai_save_local_credential(
    window: tauri::Window,
    credential_ref: String,
    credential: String,
) -> Result<(), String> {
    let started_at = Instant::now();
    let payload = serde_json::json!({
        "credentialRef": credential_ref,
        "credentialPresent": !credential.trim().is_empty(),
    });
    let result = (|| {
        credentials::authorize_ai_credential_mutation(window.label())?;
        let path = credentials::local_credentials_file_path()?;
        credentials::ai_save_local_credential_to_file(&path, &credential_ref, &credential)
    })();

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_save_local_credential",
            started_at,
            error,
            classify_ai_command_error(error),
            Some(payload),
        );
    }

    result
}

/// ZP-2026-0085：删除连接级凭据，可同时清理旧 provider id fallback key。
#[tauri::command]
pub(crate) fn ai_delete_local_credential(
    window: tauri::Window,
    credential_ref: String,
    legacy_provider_id: Option<String>,
    block_legacy_fallback: Option<bool>,
) -> Result<(), String> {
    let started_at = Instant::now();
    let payload = serde_json::json!({
        "credentialRef": credential_ref,
        "hasLegacyProviderId": legacy_provider_id.is_some(),
    });
    let result = (|| {
        credentials::authorize_ai_credential_mutation(window.label())?;
        let path = credentials::local_credentials_file_path()?;
        if block_legacy_fallback == Some(true) {
            if legacy_provider_id.is_some() {
                return Err("Conflicting credential deletion options".to_string());
            }
            return credentials::ai_clear_connection_credential_from_file(&path, &credential_ref);
        }
        credentials::ai_delete_local_credential_from_file(
            &path,
            &credential_ref,
            legacy_provider_id.as_deref(),
        )
    })();

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_delete_local_credential",
            started_at,
            error,
            classify_ai_command_error(error),
            Some(payload),
        );
    }

    result
}

/// ZP-2026-0085：列出已配置的 credential ref；永不返回明文值。
#[tauri::command]
pub(crate) fn ai_list_local_credential_refs(
    window: tauri::Window,
    include_cleared: Option<bool>,
) -> Result<Vec<credentials::AiCredentialRefStatus>, String> {
    let started_at = Instant::now();
    let result = (|| {
        credentials::authorize_ai_credential_mutation(window.label())?;
        let path = credentials::local_credentials_file_path()?;
        credentials::ai_list_local_credential_refs_from_file(
            &path,
            include_cleared.unwrap_or(false),
        )
    })();

    if let Err(error) = &result {
        record_ai_string_command_diagnostic(
            "ai_list_local_credential_refs",
            started_at,
            error,
            classify_ai_command_error(error),
            None,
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

fn record_ai_connection_test_diagnostic(
    started_at: Instant,
    diagnostic: &types::AiConnectionDiagnostic,
    request_payload: serde_json::Value,
) {
    let payload = connection_test_diagnostic_payload(
        diagnostic,
        request_payload,
        started_at.elapsed().as_millis().min(u128::from(u32::MAX)) as u64,
    );
    diagnostics::append_native_diagnostic_event_with_payload(
        "ai-connection-test",
        if diagnostic.ok { "info" } else { "warn" },
        "AI connection test completed",
        diagnostic.error_kind.as_deref(),
        Some(payload),
    );
}

fn connection_test_diagnostic_payload(
    diagnostic: &types::AiConnectionDiagnostic,
    request_payload: serde_json::Value,
    duration_ms: u64,
) -> serde_json::Value {
    let mut payload = serde_json::Map::new();
    payload.insert(
        "command".to_string(),
        serde_json::json!("ai_test_connection"),
    );
    payload.insert(
        "result".to_string(),
        serde_json::json!(if diagnostic.ok { "success" } else { "error" }),
    );
    payload.insert("durationMs".to_string(), serde_json::json!(duration_ms));
    payload.insert(
        "providerId".to_string(),
        serde_json::json!(diagnostic.provider_id),
    );
    payload.insert(
        "modelId".to_string(),
        serde_json::json!(diagnostic.model_id),
    );
    payload.insert(
        "apiFormat".to_string(),
        serde_json::json!(diagnostic.api_format),
    );
    payload.insert(
        "endpointKind".to_string(),
        serde_json::json!(diagnostic.endpoint_kind),
    );
    payload.insert(
        "credentialSource".to_string(),
        serde_json::json!(diagnostic.credential_source),
    );
    payload.insert(
        "statusCode".to_string(),
        serde_json::json!(diagnostic.status_code),
    );
    payload.insert(
        "errorKind".to_string(),
        serde_json::json!(diagnostic.error_kind),
    );
    if let serde_json::Value::Object(request_payload) = request_payload {
        for (key, value) in request_payload {
            if matches!(
                key.as_str(),
                "credentialPolicy" | "hasCredentialRef" | "hasBaseUrl" | "servicePresetId"
            ) {
                payload.entry(key).or_insert(value);
            }
        }
    }
    serde_json::Value::Object(payload)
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
pub(crate) use self::{credentials::*, discovery::*, response_budget::*, routing::*, types::*};

#[cfg(test)]
mod tests;
