mod chat;
mod connection_tests;
pub(crate) mod credentials;
mod discovery;
mod messages;
mod pet_actions;
mod providers;
mod routing;
mod types;

use self::types::{
    AiChatCommandError, AiConnectionDiagnostic, AiModelDiscoveryConfig, AiModelDiscoveryResult,
    AiTextOnlyChatMessage, OpenAiCompatibleChatResult,
};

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
    chat::ai_complete_text_chat(
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
        enable_pet_action_tools,
        messages,
    )
    .await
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
    connection_tests::ai_test_connection(
        provider_id,
        model_id,
        api_format,
        credential_ref,
        credential_policy,
        base_url,
    )
    .await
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
    discovery::ai_discover_models(
        provider_id,
        api_format,
        credential_ref,
        api_key,
        credential_policy,
        base_url,
        model_discovery,
    )
    .await
}

#[tauri::command]
pub(crate) fn ai_get_credential(provider_id: String) -> Result<Option<String>, String> {
    credentials::ai_get_credential(provider_id)
}

#[tauri::command]
pub(crate) fn ai_set_credential(provider_id: String, credential: String) -> Result<(), String> {
    credentials::ai_set_credential(provider_id, credential)
}

#[tauri::command]
pub(crate) fn ai_delete_credential(provider_id: String) -> Result<(), String> {
    credentials::ai_delete_credential(provider_id)
}

#[tauri::command]
pub(crate) fn ai_read_local_credentials(
) -> Result<std::collections::HashMap<String, String>, String> {
    credentials::ai_read_local_credentials()
}

#[tauri::command]
pub(crate) fn ai_write_local_credentials(
    credentials: std::collections::HashMap<String, String>,
) -> Result<(), String> {
    self::credentials::ai_write_local_credentials(credentials)
}

#[cfg(test)]
pub(crate) use self::{
    connection_tests::*, credentials::*, discovery::*, pet_actions::*, providers::*, routing::*,
    types::*,
};

#[cfg(test)]
mod tests;
