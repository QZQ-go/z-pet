use super::credentials::ai_get_local_credential_for_ref;
use super::messages::validate_ai_chat_image_limits;
use super::providers::{
    complete_anthropic_messages_text_chat_with_credentials,
    complete_gemini_generate_content_text_chat_with_credentials,
    complete_openai_chat_completions_text_chat_with_credentials,
    complete_openai_compatible_text_chat_with_credentials,
    supports_openai_chat_completions_pet_action_tools,
};
use super::routing::{
    create_ai_chat_command_error, missing_openai_base_url_error,
    normalize_legacy_ai_provider_input, openai_compatible_route_missing_base_url,
    resolve_native_ai_api_format, validate_ai_provider_id,
};
use super::types::{
    is_ai_credential_required, AiChatCommandError, AiNativeChatError, AiTextOnlyChatMessage,
    OpenAiCompatibleChatResult,
};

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
    ai_complete_text_chat_with_preset(
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
        enable_pet_action_tools,
        messages,
        None,
    )
    .await
}

pub(crate) async fn ai_complete_text_chat_with_preset(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    enable_pet_action_tools: Option<bool>,
    messages: Vec<AiTextOnlyChatMessage>,
    service_preset_id: Option<String>,
) -> Result<OpenAiCompatibleChatResult, AiChatCommandError> {
    complete_text_chat_with_credential_lookup_and_preset(
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
        enable_pet_action_tools,
        messages,
        service_preset_id,
        ai_get_local_credential_for_ref,
    )
    .await
}

// Keep the original helper signature for native transport tests and rollback callers.
// The preset-aware command uses the sibling helper below.
pub(super) async fn complete_text_chat_with_credential_lookup(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    enable_pet_action_tools: Option<bool>,
    messages: Vec<AiTextOnlyChatMessage>,
    credential_lookup: impl FnOnce(
        Option<String>,
        String,
        Option<String>,
    ) -> Result<Option<String>, String>,
) -> Result<OpenAiCompatibleChatResult, AiChatCommandError> {
    complete_text_chat_with_credential_lookup_and_preset(
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
        enable_pet_action_tools,
        messages,
        None,
        credential_lookup,
    )
    .await
}

pub(super) async fn complete_text_chat_with_credential_lookup_and_preset(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    base_url: Option<String>,
    enable_pet_action_tools: Option<bool>,
    messages: Vec<AiTextOnlyChatMessage>,
    service_preset_id: Option<String>,
    credential_lookup: impl FnOnce(
        Option<String>,
        String,
        Option<String>,
    ) -> Result<Option<String>, String>,
) -> Result<OpenAiCompatibleChatResult, AiChatCommandError> {
    // Validation and transport selection stay shared with isolated HTTP tests;
    // only credential lookup and the non-sensitive preset identity cross this boundary.
    let (provider_id, api_format, base_url, legacy_provider_id) =
        normalize_legacy_ai_provider_input(provider_id, api_format, base_url);
    let provider_id = validate_ai_provider_id(&provider_id)
        .map_err(|error| {
            create_ai_chat_command_error(
                &provider_id,
                &model_id,
                "ai-sdk-adapter-fallback",
                base_url.as_deref(),
                AiNativeChatError::with_stage(error, "request-build"),
            )
        })?
        .to_string();
    let resolved_api_format = resolve_native_ai_api_format(&provider_id, api_format);
    let credential_required = is_ai_credential_required(credential_policy.as_deref());

    if openai_compatible_route_missing_base_url(
        &provider_id,
        &resolved_api_format,
        base_url.as_deref(),
    ) {
        return Err(create_ai_chat_command_error(
            &provider_id,
            &model_id,
            &resolved_api_format,
            base_url.as_deref(),
            missing_openai_base_url_error(),
        ));
    }

    if model_id.trim().is_empty() || messages.is_empty() {
        return Err(create_ai_chat_command_error(
            &provider_id,
            &model_id,
            &resolved_api_format,
            base_url.as_deref(),
            AiNativeChatError::with_stage("unsupported-capability", "request-build"),
        ));
    }
    validate_ai_chat_image_limits(&messages).map_err(|error| {
        create_ai_chat_command_error(
            &provider_id,
            &model_id,
            &resolved_api_format,
            base_url.as_deref(),
            AiNativeChatError::with_stage(error, "request-build"),
        )
    })?;

    let enable_pet_action_tools = enable_pet_action_tools.unwrap_or(false);

    let credentials = if credential_policy.as_deref() == Some("none") {
        Vec::new()
    } else {
        credential_lookup(credential_ref, provider_id.clone(), legacy_provider_id)
            .map_err(|error| {
                create_ai_chat_command_error(
                    &provider_id,
                    &model_id,
                    &resolved_api_format,
                    base_url.as_deref(),
                    AiNativeChatError::with_stage(error, "credential"),
                )
            })?
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .into_iter()
            .collect::<Vec<_>>()
    };
    let credentials = if credentials.is_empty()
        && !credential_required
        && provider_id == "openai-compatible"
        && matches!(
            resolved_api_format.as_str(),
            "openai-chat-completions" | "openai-responses"
        ) {
        vec![String::new()]
    } else {
        credentials
    };

    let pi_selected = super::pi_transport::selected(
        &provider_id,
        &model_id,
        &resolved_api_format,
        base_url.as_deref(),
    );
    if pi_selected && enable_pet_action_tools {
        return Err(create_ai_chat_command_error(
            &provider_id,
            &model_id,
            &resolved_api_format,
            base_url.as_deref(),
            AiNativeChatError::with_stage("unsupported-capability", "request-build"),
        ));
    }
    if pi_selected
        && super::pi_transport::supports_chat_request(
            &provider_id,
            &resolved_api_format,
            enable_pet_action_tools,
            &messages,
        )
    {
        return super::pi_transport::complete_text_chat_with_route(
            credentials,
            &model_id,
            messages,
            enable_pet_action_tools,
            base_url.as_deref(),
            service_preset_id.as_deref(),
            credential_policy.as_deref(),
            &provider_id,
            &resolved_api_format,
        )
        .await
        .map_err(|error| {
            create_ai_chat_command_error(
                &provider_id,
                &model_id,
                &resolved_api_format,
                base_url.as_deref(),
                error,
            )
        });
    }

    if super::genai_transport::supports_route(
        &provider_id,
        &model_id,
        &resolved_api_format,
        base_url.as_deref(),
        enable_pet_action_tools,
    ) {
        return super::genai_transport::complete_text_chat(
            credentials,
            &provider_id,
            &resolved_api_format,
            &model_id,
            base_url.as_deref(),
            messages,
        )
        .await
        .map_err(|error| {
            create_ai_chat_command_error(
                &provider_id,
                &model_id,
                &resolved_api_format,
                base_url.as_deref(),
                error,
            )
        });
    }

    if matches!(
        provider_id.as_str(),
        "openai-compatible" | "openai" | "openrouter"
    ) && resolved_api_format == "openai-responses"
    {
        return complete_openai_compatible_text_chat_with_credentials(
            credentials,
            model_id.clone(),
            base_url.clone(),
            messages,
            enable_pet_action_tools,
        )
        .await
        .map_err(|error| {
            create_ai_chat_command_error(
                &provider_id,
                &model_id,
                &resolved_api_format,
                base_url.as_deref(),
                error,
            )
        });
    }

    if resolved_api_format == "openai-chat-completions"
        && matches!(
            provider_id.as_str(),
            "openai-compatible" | "openai" | "openrouter"
        )
    {
        return complete_openai_chat_completions_text_chat_with_credentials(
            credentials,
            model_id.clone(),
            base_url.clone(),
            messages,
            enable_pet_action_tools
                && supports_openai_chat_completions_pet_action_tools(&provider_id, &model_id),
        )
        .await
        .map_err(|error| {
            create_ai_chat_command_error(
                &provider_id,
                &model_id,
                &resolved_api_format,
                base_url.as_deref(),
                error,
            )
        });
    }

    if (provider_id == "anthropic" || provider_id == "openai-compatible")
        && resolved_api_format == "anthropic-messages"
    {
        return complete_anthropic_messages_text_chat_with_credentials(
            credentials,
            model_id.clone(),
            base_url.clone(),
            messages,
            enable_pet_action_tools,
        )
        .await
        .map_err(|error| {
            create_ai_chat_command_error(
                &provider_id,
                &model_id,
                &resolved_api_format,
                base_url.as_deref(),
                error,
            )
        });
    }

    if (provider_id == "gemini" || provider_id == "openai-compatible")
        && resolved_api_format == "gemini-generate-content"
    {
        return complete_gemini_generate_content_text_chat_with_credentials(
            credentials,
            model_id.clone(),
            base_url.clone(),
            messages,
            enable_pet_action_tools,
        )
        .await
        .map_err(|error| {
            create_ai_chat_command_error(
                &provider_id,
                &model_id,
                &resolved_api_format,
                base_url.as_deref(),
                error,
            )
        });
    }

    Err(create_ai_chat_command_error(
        &provider_id,
        &model_id,
        &resolved_api_format,
        base_url.as_deref(),
        AiNativeChatError::with_stage("unsupported-capability", "request-build"),
    ))
}
