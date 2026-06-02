use keyring::Entry;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

const AI_LOCAL_CREDENTIALS_DIRECTORY: &str = ".zpet";
const AI_LOCAL_CREDENTIALS_FILE: &str = "credentials.json";
const AI_LOCAL_CREDENTIALS_TEMP_FILE: &str = "credentials.json.tmp";
const MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES: u64 = 64 * 1024;
const AI_KEYCHAIN_SERVICE: &str = "z-pet.ai";
const AI_HTTP_USER_AGENT: &str = "z-pet/0.1.0";
const AI_PROVIDER_IDS: [&str; 6] = [
    "openai",
    "anthropic",
    "gemini",
    "openrouter",
    "openai-compatible",
    "opencode-go",
];
const AI_CONNECTION_TEST_TIMEOUT: Duration = Duration::from_secs(10);
const OPENCODE_GO_BASE_URL: &str = "https://opencode.ai/zen/go/v1";
const ANTHROPIC_MESSAGES_BASE_URL: &str = "https://api.anthropic.com/v1";
const ANTHROPIC_VERSION: &str = "2023-06-01";
const GEMINI_GENERATE_CONTENT_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta";
const AI_CHAT_IMAGE_ATTACHMENT_MAX_COUNT: usize = 4;
const AI_CHAT_IMAGE_ATTACHMENT_MAX_BYTES: u64 = 5 * 1024 * 1024;
const PET_ACTION_TOOL_ACTION_TOKENS: &[&str] = &[
    "feedback-head-pat",
    "feedback-shy",
    "rest-phone",
    "rest-tiptoe",
    "rest-popsicle",
    "rest-looking",
    "expression",
    "expression-singing",
    "expression-crying",
    "expression-angry",
    "expression-happy",
    "expression-sleepy",
    "expression-smug",
    "expression-confused",
];

#[derive(Clone, Default, Deserialize, Serialize)]
pub(crate) struct AiTextOnlyChatMessage {
    role: String,
    #[serde(default)]
    content: String,
    #[serde(default)]
    parts: Vec<AiChatMessagePart>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub(crate) enum AiChatMessagePart {
    Text {
        text: String,
    },
    Image {
        #[serde(rename = "attachmentId")]
        attachment_id: String,
        #[serde(rename = "mediaType")]
        media_type: String,
        name: String,
        #[serde(rename = "sizeBytes")]
        size_bytes: u64,
        width: Option<u32>,
        height: Option<u32>,
        #[serde(rename = "dataUrl")]
        data_url: Option<String>,
    },
}

#[derive(Serialize)]
struct OpenAiResponsesRequest {
    model: String,
    instructions: String,
    input: Vec<OpenAiMessage>,
    reasoning: OpenAiResponsesReasoning,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<OpenAiResponsesTool>>,
    store: bool,
    stream: bool,
}

#[derive(Serialize)]
struct OpenAiResponsesTool {
    #[serde(rename = "type")]
    tool_type: String,
    name: String,
    description: String,
    parameters: Value,
}

#[derive(Serialize)]
struct OpenAiConnectionTestResponsesRequest {
    model: String,
    instructions: String,
    input: Vec<AiTextOnlyChatMessage>,
    store: bool,
    stream: bool,
}

#[derive(Serialize)]
struct OpenAiChatCompletionsRequest {
    model: String,
    messages: Vec<OpenAiMessage>,
    stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<OpenAiChatCompletionsTool>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_tokens: Option<u16>,
}

#[derive(Serialize)]
struct OpenAiChatCompletionsTool {
    #[serde(rename = "type")]
    tool_type: String,
    function: OpenAiChatCompletionsFunctionTool,
}

#[derive(Serialize)]
struct AnthropicMessagesRequest {
    model: String,
    messages: Vec<AnthropicMessage>,
    max_tokens: u16,
    stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    system: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<AnthropicTool>>,
}

#[derive(Clone, Serialize)]
struct AnthropicMessage {
    role: String,
    content: Vec<AnthropicContentPart>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum AnthropicContentPart {
    Text {
        text: String,
    },
    Image {
        source: AnthropicImageSource,
    },
}

#[derive(Clone, Serialize)]
struct AnthropicImageSource {
    #[serde(rename = "type")]
    source_type: String,
    media_type: String,
    data: String,
}

#[derive(Clone, Serialize)]
struct OpenAiMessage {
    role: String,
    content: Value,
}

#[derive(Serialize)]
struct AnthropicTool {
    name: String,
    description: String,
    input_schema: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GeminiGenerateContentRequest {
    contents: Vec<GeminiContent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    system_instruction: Option<GeminiContent>,
    generation_config: GeminiGenerationConfig,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<GeminiTool>>,
}

#[derive(Clone, Serialize, Deserialize)]
struct GeminiContent {
    role: String,
    parts: Vec<GeminiPart>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeminiPart {
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    function_call: Option<GeminiFunctionCall>,
    #[serde(skip_serializing_if = "Option::is_none")]
    inline_data: Option<GeminiInlineData>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeminiInlineData {
    mime_type: String,
    data: String,
}

#[derive(Clone, Deserialize, Serialize)]
struct GeminiFunctionCall {
    name: Option<String>,
    args: Option<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GeminiGenerationConfig {
    max_output_tokens: u16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GeminiTool {
    function_declarations: Vec<GeminiFunctionDeclaration>,
}

#[derive(Serialize)]
struct GeminiFunctionDeclaration {
    name: String,
    description: String,
    parameters: Value,
}

#[derive(Serialize)]
struct OpenAiChatCompletionsFunctionTool {
    name: String,
    description: String,
    parameters: Value,
}

#[derive(Serialize)]
struct OpenAiResponsesReasoning {
    effort: String,
}

#[derive(Deserialize)]
struct OpenAiResponsesResponse {
    output_text: Option<String>,
    output: Option<Vec<OpenAiResponsesOutputItem>>,
}

#[derive(Deserialize)]
struct OpenAiResponsesOutputItem {
    content: Option<Vec<OpenAiResponsesContentPart>>,
}

#[derive(Deserialize)]
struct OpenAiResponsesContentPart {
    text: Option<String>,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionsResponse {
    choices: Vec<OpenAiChatCompletionChoice>,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionChoice {
    message: OpenAiChatCompletionMessage,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionMessage {
    content: Option<String>,
    reasoning_content: Option<String>,
    tool_calls: Option<Vec<OpenAiChatCompletionToolCall>>,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionToolCall {
    function: Option<OpenAiChatCompletionFunctionCall>,
}

#[derive(Deserialize)]
struct OpenAiChatCompletionFunctionCall {
    name: Option<String>,
    arguments: Option<String>,
}

#[derive(Deserialize)]
struct AnthropicMessagesResponse {
    content: Vec<AnthropicContentBlock>,
}

#[derive(Deserialize)]
struct AnthropicContentBlock {
    #[serde(rename = "type")]
    block_type: String,
    text: Option<String>,
    name: Option<String>,
    input: Option<Value>,
}

#[derive(Deserialize)]
struct GeminiGenerateContentResponse {
    candidates: Option<Vec<GeminiCandidate>>,
}

#[derive(Deserialize)]
struct GeminiCandidate {
    content: Option<GeminiContent>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenAiCompatibleChatResult {
    text: String,
    pet_action_suggestions: Vec<OpenAiPetActionSuggestion>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenAiPetActionSuggestion {
    action_token: Option<String>,
    emotion: Option<String>,
    intensity: Option<String>,
    duration_hint_ms: Option<u64>,
    interrupt_policy: Option<String>,
    fallback_emotion: Option<String>,
    confidence: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiConnectionDiagnostic {
    ok: bool,
    provider_id: String,
    model_id: String,
    base_url: Option<String>,
    api_format: String,
    endpoint_kind: String,
    credential_source: String,
    status_code: Option<u16>,
    error_kind: Option<String>,
}

#[derive(Clone, Debug)]
struct AiNativeChatError {
    kind: String,
    status_code: Option<u16>,
    failure_stage: String,
}

impl AiNativeChatError {
    fn new(kind: impl Into<String>) -> Self {
        Self {
            kind: kind.into(),
            status_code: None,
            failure_stage: "chat-request".to_string(),
        }
    }

    fn with_status(kind: impl Into<String>, status_code: u16) -> Self {
        Self {
            kind: kind.into(),
            status_code: Some(status_code),
            failure_stage: "chat-request".to_string(),
        }
    }

    fn with_stage(kind: impl Into<String>, failure_stage: impl Into<String>) -> Self {
        Self {
            kind: kind.into(),
            status_code: None,
            failure_stage: failure_stage.into(),
        }
    }
}

impl From<String> for AiNativeChatError {
    fn from(kind: String) -> Self {
        Self::new(kind)
    }
}

impl From<&str> for AiNativeChatError {
    fn from(kind: &str) -> Self {
        Self::new(kind)
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiChatFailureDiagnosticSummary {
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    endpoint_kind: Option<String>,
    base_url_origin: Option<String>,
    credential_source: Option<String>,
    status_code: Option<u16>,
    error_kind: String,
    failure_stage: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiChatCommandError {
    kind: String,
    source: String,
    diagnostic_summary: AiChatFailureDiagnosticSummary,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiDiscoveredModel {
    id: String,
    display_name: Option<String>,
    source: String,
    context_window_tokens: Option<u64>,
    max_output_tokens: Option<u64>,
    supports_tool_calls: Option<bool>,
    supports_vision: Option<bool>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub(crate) enum AiModelDiscoveryConfig {
    OpenAiModels { path: Option<String> },
    OpenrouterModels,
    None { reason: Option<String> },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiModelDiscoveryResult {
    ok: bool,
    provider_id: String,
    base_url: Option<String>,
    api_format: String,
    endpoint_path: Option<String>,
    models: Vec<AiDiscoveredModel>,
    last_seen_at: Option<String>,
    status_code: Option<u16>,
    error_kind: Option<String>,
}

#[derive(Deserialize, Serialize)]
struct AiLocalCredentialsFile {
    version: u8,
    providers: HashMap<String, AiLocalCredentialEntry>,
}

#[derive(Deserialize, Serialize)]
struct AiLocalCredentialEntry {
    #[serde(rename = "type")]
    credential_type: String,
    value: String,
}

fn validate_ai_provider_id(provider_id: &str) -> Result<&str, String> {
    if AI_PROVIDER_IDS.contains(&provider_id) {
        Ok(provider_id)
    } else {
        Err("Unsupported AI provider".to_string())
    }
}

fn normalize_legacy_ai_provider_input(
    provider_id: String,
    api_format: Option<String>,
    base_url: Option<String>,
) -> (String, Option<String>, Option<String>, Option<String>) {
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

fn validate_ai_credential_ref(credential_ref: &str) -> Result<&str, String> {
    if validate_ai_provider_id(credential_ref).is_ok() {
        return Ok(credential_ref);
    }

    let Some(connection_id) = credential_ref.strip_prefix("ai-connection:") else {
        return Err("Unsupported AI credential ref".to_string());
    };

    if connection_id.is_empty() || connection_id.len() > 512 {
        return Err("Unsupported AI credential ref".to_string());
    }

    if connection_id
        .chars()
        .any(|character| character.is_control())
    {
        return Err("Unsupported AI credential ref".to_string());
    }

    Ok(credential_ref)
}

fn ai_keychain_entry(provider_id: &str) -> Result<Entry, String> {
    Entry::new(AI_KEYCHAIN_SERVICE, validate_ai_provider_id(provider_id)?)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) fn ai_get_credential(provider_id: String) -> Result<Option<String>, String> {
    match ai_keychain_entry(&provider_id)?.get_password() {
        Ok(credential) => Ok(Some(credential)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub(crate) fn ai_set_credential(provider_id: String, credential: String) -> Result<(), String> {
    let normalized = credential.trim();

    if normalized.is_empty() {
        return ai_delete_credential(provider_id);
    }

    ai_keychain_entry(&provider_id)?
        .set_password(normalized)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) fn ai_delete_credential(provider_id: String) -> Result<(), String> {
    match ai_keychain_entry(&provider_id)?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn local_credentials_root_path() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .ok_or_else(|| "User home directory was not found".to_string())?;

    Ok(PathBuf::from(home).join(AI_LOCAL_CREDENTIALS_DIRECTORY))
}

fn local_credentials_file_path() -> Result<PathBuf, String> {
    Ok(local_credentials_root_path()?.join(AI_LOCAL_CREDENTIALS_FILE))
}

#[cfg(unix)]
fn set_private_directory_permissions(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).map_err(|error| error.to_string())
}

#[cfg(not(unix))]
fn set_private_directory_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(unix)]
fn set_private_file_permissions(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(|error| error.to_string())
}

#[cfg(not(unix))]
fn set_private_file_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

fn reject_symlink_path(path: &Path, message: &str) -> Result<(), String> {
    if path
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err(message.to_string());
    }

    Ok(())
}

fn prepare_local_credentials_parent(path: &Path) -> Result<&Path, String> {
    let root = path
        .parent()
        .ok_or_else(|| "Invalid local credentials parent".to_string())?;

    if root
        .symlink_metadata()
        .map(|metadata| metadata.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err("Local credentials directory must not be a symlink".to_string());
    }

    fs::create_dir_all(root).map_err(|error| error.to_string())?;
    set_private_directory_permissions(root)?;
    Ok(root)
}

fn sanitize_ai_local_credentials(
    credentials: HashMap<String, String>,
) -> Result<HashMap<String, String>, String> {
    let mut sanitized = HashMap::new();

    for (provider_id, credential) in credentials {
        let provider_id = validate_ai_credential_ref(&provider_id)?.to_string();
        let credential = credential.trim().to_string();

        if !credential.is_empty() {
            sanitized.insert(provider_id, credential);
        }
    }

    Ok(sanitized)
}

fn read_local_credentials_file(path: &Path) -> Result<HashMap<String, String>, String> {
    prepare_local_credentials_parent(path)?;

    if !path.exists() {
        return Ok(HashMap::new());
    }

    reject_symlink_path(path, "Local credentials file must not be a symlink")?;
    set_private_file_permissions(path)?;

    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    if !metadata.is_file() || metadata.len() > MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES {
        return Err("Invalid local credentials file".to_string());
    }

    let text = fs::read_to_string(path).map_err(|error| error.to_string())?;
    let parsed: AiLocalCredentialsFile =
        serde_json::from_str(&text).map_err(|error| error.to_string())?;
    let mut credentials = HashMap::new();

    for (provider_id, entry) in parsed.providers {
        if entry.credential_type != "apiKey" {
            continue;
        }

        if validate_ai_credential_ref(&provider_id).is_err() {
            continue;
        }

        let value = entry.value.trim().to_string();
        if !value.is_empty() {
            credentials.insert(provider_id, value);
        }
    }

    Ok(credentials)
}

fn write_local_credentials_file(
    path: &Path,
    credentials: HashMap<String, String>,
) -> Result<(), String> {
    let root = prepare_local_credentials_parent(path)?;
    let temp_path = root.join(AI_LOCAL_CREDENTIALS_TEMP_FILE);
    reject_symlink_path(path, "Local credentials file must not be a symlink")?;
    reject_symlink_path(
        &temp_path,
        "Local credentials temp file must not be a symlink",
    )?;

    let providers = sanitize_ai_local_credentials(credentials)?
        .into_iter()
        .map(|(provider_id, value)| {
            (
                provider_id,
                AiLocalCredentialEntry {
                    credential_type: "apiKey".to_string(),
                    value,
                },
            )
        })
        .collect::<HashMap<_, _>>();
    let payload = AiLocalCredentialsFile {
        version: 1,
        providers,
    };
    let text = serde_json::to_string_pretty(&payload).map_err(|error| error.to_string())?;

    fs::write(&temp_path, format!("{}\n", text)).map_err(|error| error.to_string())?;
    set_private_file_permissions(&temp_path)?;
    fs::rename(&temp_path, path).map_err(|error| error.to_string())?;
    set_private_file_permissions(path)?;
    Ok(())
}

#[tauri::command]
pub(crate) fn ai_read_local_credentials() -> Result<HashMap<String, String>, String> {
    let path = local_credentials_file_path()?;
    read_local_credentials_file(&path)
}

#[tauri::command]
pub(crate) fn ai_write_local_credentials(
    credentials: HashMap<String, String>,
) -> Result<(), String> {
    let path = local_credentials_file_path()?;
    write_local_credentials_file(&path, credentials)
}

fn ai_get_local_credential_for_ref(
    credential_ref: Option<String>,
    provider_id: String,
    legacy_provider_id: Option<String>,
) -> Result<Option<String>, String> {
    let path = local_credentials_file_path()?;
    ai_get_local_credential_for_ref_from_file(
        &path,
        credential_ref,
        provider_id,
        legacy_provider_id,
    )
}

fn ai_get_local_credential_for_ref_from_file(
    path: &Path,
    credential_ref: Option<String>,
    provider_id: String,
    legacy_provider_id: Option<String>,
) -> Result<Option<String>, String> {
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
    let mut credentials = read_local_credentials_file(path)?;
    let normalized_ref = credential_ref
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    if let Some(credential_ref) = normalized_ref {
        let credential_ref = validate_ai_credential_ref(&credential_ref)?.to_string();

        if let Some(credential) = credentials.remove(&credential_ref) {
            return Ok(Some(credential));
        }
    }

    Ok(credentials.remove(&provider_id).or_else(|| {
        legacy_provider_id.and_then(|legacy_provider_id| credentials.remove(&legacy_provider_id))
    }))
}

fn map_ai_http_status(status: reqwest::StatusCode, body: &str) -> String {
    let normalized_body = body.to_lowercase();
    let mentions_invalid_credential = normalized_body.contains("api key")
        || normalized_body.contains("credential")
        || normalized_body.contains("authorization")
        || body.contains("无效")
        || body.contains("停用");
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
            } else if mentions_invalid_credential {
                "invalid-credential".to_string()
            } else if mentions_model {
                "model-unavailable".to_string()
            } else {
                "unsupported-capability".to_string()
            }
        }
        401 => "invalid-credential".to_string(),
        403 => {
            if mentions_model {
                "model-unavailable".to_string()
            } else if mentions_invalid_credential {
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

fn map_ai_transport_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        "request-timeout".to_string()
    } else {
        "provider-unavailable".to_string()
    }
}

fn normalize_openai_compatible_base_url(base_url: Option<String>) -> String {
    strip_known_ai_endpoint_suffixes(
        base_url
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .unwrap_or("https://api.wecodemaster.com/v1"),
    )
}

fn strip_known_ai_endpoint_suffixes(base_url: &str) -> String {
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

fn normalize_anthropic_messages_base_url(base_url: Option<String>) -> String {
    strip_known_ai_endpoint_suffixes(
        base_url
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .unwrap_or(ANTHROPIC_MESSAGES_BASE_URL),
    )
}

fn normalize_gemini_generate_content_base_url(base_url: Option<String>) -> String {
    base_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(GEMINI_GENERATE_CONTENT_BASE_URL)
        .trim_end_matches('/')
        .to_string()
}

fn redact_url_origin(url: &str) -> Option<String> {
    reqwest::Url::parse(url)
        .map(|url| url.origin().ascii_serialization())
        .ok()
}

fn redact_ai_connection_base_url(base_url: Option<String>) -> Option<String> {
    redact_url_origin(&normalize_openai_compatible_base_url(base_url))
}

fn redact_anthropic_messages_base_url(base_url: Option<String>) -> Option<String> {
    redact_url_origin(&normalize_anthropic_messages_base_url(base_url))
}

fn redact_gemini_generate_content_base_url(base_url: Option<String>) -> Option<String> {
    redact_url_origin(&normalize_gemini_generate_content_base_url(base_url))
}

fn redact_ai_chat_base_url(api_format: &str, base_url: Option<&str>) -> Option<String> {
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

fn resolve_native_ai_api_format(provider_id: &str, api_format: Option<String>) -> String {
    match provider_id {
        "openai-compatible" => {
            if api_format.as_deref() == Some("openai-chat-completions") {
                "openai-chat-completions".to_string()
            } else if api_format.as_deref() == Some("anthropic-messages") {
                "anthropic-messages".to_string()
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

fn endpoint_kind_for_api_format(api_format: &str) -> String {
    match api_format {
        "openai-chat-completions" => "chat-completions".to_string(),
        "anthropic-messages" => "messages".to_string(),
        "gemini-generate-content" => "generate-content".to_string(),
        "openai-responses" => "responses".to_string(),
        _ => "sdk-adapter".to_string(),
    }
}

fn create_ai_chat_command_error(
    provider_id: &str,
    model_id: &str,
    api_format: &str,
    base_url: Option<&str>,
    error: AiNativeChatError,
) -> AiChatCommandError {
    AiChatCommandError {
        kind: error.kind.clone(),
        source: "provider-response".to_string(),
        diagnostic_summary: AiChatFailureDiagnosticSummary {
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

fn resolve_ai_models_base_url(provider_id: &str, base_url: Option<String>) -> String {
    match provider_id {
        "openai" => "https://api.openai.com/v1".to_string(),
        "openrouter" => "https://openrouter.ai/api/v1".to_string(),
        _ => normalize_openai_compatible_base_url(base_url),
    }
}

fn default_ai_model_discovery_config(provider_id: &str) -> AiModelDiscoveryConfig {
    match provider_id {
        "openai" | "openai-compatible" => AiModelDiscoveryConfig::OpenAiModels { path: None },
        "openrouter" => AiModelDiscoveryConfig::OpenrouterModels,
        _ => AiModelDiscoveryConfig::None {
            reason: Some("Model discovery is not supported for this provider".to_string()),
        },
    }
}

fn normalize_ai_model_discovery_path(path: Option<String>) -> Result<String, String> {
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

fn redact_native_ai_base_url(provider_id: &str, base_url: Option<String>) -> Option<String> {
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

fn is_openai_responses_stream_complete(body: &str) -> bool {
    body.contains("response.completed") || body.lines().any(|line| line.trim() == "data: [DONE]")
}

async fn read_openai_responses_body(response: reqwest::Response) -> Result<String, String> {
    let is_event_stream = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.to_ascii_lowercase().contains("text/event-stream"))
        .unwrap_or(false);

    if !is_event_stream {
        return response.text().await.map_err(map_ai_transport_error);
    }

    let mut response = response;
    let mut body = String::new();

    while let Some(chunk) = response.chunk().await.map_err(map_ai_transport_error)? {
        body.push_str(&String::from_utf8_lossy(&chunk));

        if is_openai_responses_stream_complete(&body) {
            break;
        }
    }

    Ok(body)
}

fn wecode_model_candidates(model_id: &str) -> Vec<String> {
    let normalized = model_id.trim();

    if normalized == "openai/gpt-5.5" {
        return vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()];
    }

    if normalized == "gpt-5.5" {
        return vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()];
    }

    vec![normalized.to_string()]
}

fn create_openai_responses_instructions_and_input(
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<(String, Vec<OpenAiMessage>), String> {
    let mut system_messages = Vec::new();
    let mut input_messages = Vec::new();

    for message in messages {
        if message.role == "system" {
            let content = ai_chat_message_text_content(&message);
            if !content.is_empty() {
                system_messages.push(content);
            }
        } else {
            let openai_message = create_openai_responses_message(message)?;
            if !is_empty_openai_message(&openai_message) {
                input_messages.push(openai_message);
            }
        }
    }

    let instructions = if system_messages.is_empty() {
        "You are a z-pet assistant.".to_string()
    } else {
        system_messages.join("\n\n")
    };

    Ok((instructions, input_messages))
}

fn ai_chat_message_text_content(message: &AiTextOnlyChatMessage) -> String {
    if !message.content.trim().is_empty() {
        return message.content.trim().to_string();
    }

    message
        .parts
        .iter()
        .filter_map(|part| match part {
            AiChatMessagePart::Text { text } => {
                let text = text.trim();
                if text.is_empty() {
                    None
                } else {
                    Some(text.to_string())
                }
            }
            AiChatMessagePart::Image { .. } => None,
        })
        .collect::<Vec<_>>()
        .join("")
}

fn ai_chat_message_parts(message: &AiTextOnlyChatMessage) -> Vec<AiChatMessagePart> {
    if !message.parts.is_empty() {
        return message.parts.clone();
    }

    let content = message.content.trim();
    if content.is_empty() {
        Vec::new()
    } else {
        vec![AiChatMessagePart::Text {
            text: content.to_string(),
        }]
    }
}

fn decode_ai_image_data_url(media_type: &str, data_url: Option<&String>) -> Result<String, String> {
    if !matches!(media_type, "image/png" | "image/jpeg" | "image/webp") {
        return Err("unsupported-capability".to_string());
    }

    let Some(data_url) = data_url else {
        return Err("unsupported-capability".to_string());
    };
    let prefix = format!("data:{};base64,", media_type);
    let Some(base64_data) = data_url.strip_prefix(&prefix) else {
        return Err("unsupported-capability".to_string());
    };

    if base64_data.is_empty()
        || base64_data.len() > 8 * 1024 * 1024
        || base64_data.chars().any(|character| {
            !(character.is_ascii_alphanumeric()
                || character == '+'
                || character == '/'
                || character == '='
                || character == '\n'
                || character == '\r')
        })
    {
        return Err("unsupported-capability".to_string());
    }

    Ok(base64_data
        .chars()
        .filter(|character| *character != '\n' && *character != '\r')
        .collect())
}

fn validate_ai_image_part_metadata(
    attachment_id: &str,
    name: &str,
    size_bytes: u64,
) -> Result<(), String> {
    if attachment_id.trim().is_empty()
        || name.trim().is_empty()
        || size_bytes == 0
        || size_bytes > AI_CHAT_IMAGE_ATTACHMENT_MAX_BYTES
    {
        return Err("unsupported-capability".to_string());
    }

    Ok(())
}

fn validate_ai_chat_image_limits(messages: &[AiTextOnlyChatMessage]) -> Result<(), String> {
    let mut image_count = 0usize;
    let mut total_size_bytes = 0u64;

    for message in messages {
        for part in &message.parts {
            if let AiChatMessagePart::Image {
                attachment_id,
                media_type,
                name,
                size_bytes,
                data_url,
                ..
            } = part
            {
                image_count += 1;
                if image_count > AI_CHAT_IMAGE_ATTACHMENT_MAX_COUNT {
                    return Err("unsupported-capability".to_string());
                }

                total_size_bytes = total_size_bytes
                    .checked_add(*size_bytes)
                    .ok_or_else(|| "unsupported-capability".to_string())?;
                if total_size_bytes
                    > AI_CHAT_IMAGE_ATTACHMENT_MAX_BYTES * AI_CHAT_IMAGE_ATTACHMENT_MAX_COUNT as u64
                {
                    return Err("unsupported-capability".to_string());
                }

                validate_ai_image_part_metadata(attachment_id, name, *size_bytes)?;
                let _ = decode_ai_image_data_url(media_type, data_url.as_ref())?;
            }
        }
    }

    Ok(())
}

fn is_empty_openai_message(message: &OpenAiMessage) -> bool {
    match &message.content {
        Value::String(text) => text.trim().is_empty(),
        Value::Array(parts) => parts.is_empty(),
        _ => false,
    }
}

fn create_openai_responses_message(message: AiTextOnlyChatMessage) -> Result<OpenAiMessage, String> {
    let mut parts = Vec::new();
    for part in ai_chat_message_parts(&message) {
        match part {
            AiChatMessagePart::Text { text } => {
                let text = text.trim();
                if !text.is_empty() {
                    parts.push(serde_json::json!({
                        "type": "input_text",
                        "text": text,
                    }));
                }
            }
            AiChatMessagePart::Image {
                attachment_id,
                media_type,
                name,
                size_bytes,
                data_url,
                ..
            } => {
                validate_ai_image_part_metadata(&attachment_id, &name, size_bytes)?;
                let data_url = data_url.ok_or_else(|| "unsupported-capability".to_string())?;
                let _ = decode_ai_image_data_url(&media_type, Some(&data_url))?;
                parts.push(serde_json::json!({
                    "type": "input_image",
                    "image_url": data_url,
                }));
            }
        }
    }

    Ok(OpenAiMessage {
        role: message.role,
        content: Value::Array(parts),
    })
}

fn create_openai_chat_completions_messages(
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<Vec<OpenAiMessage>, String> {
    messages
        .into_iter()
        .filter(|message| matches!(message.role.as_str(), "system" | "user" | "assistant"))
        .map(create_openai_chat_completions_message)
        .filter_map(|result| match result {
            Ok(message) if !is_empty_openai_message(&message) => Some(Ok(message)),
            Ok(_) => None,
            Err(error) => Some(Err(error)),
        })
        .collect()
}

fn create_openai_chat_completions_message(
    message: AiTextOnlyChatMessage,
) -> Result<OpenAiMessage, String> {
    let parts = ai_chat_message_parts(&message);
    let has_image = parts.iter().any(|part| matches!(part, AiChatMessagePart::Image { .. }));

    if !has_image {
        let content = ai_chat_message_text_content(&message);
        return Ok(OpenAiMessage {
            role: message.role,
            content: Value::String(content),
        });
    }

    if message.role == "system" {
        return Err("unsupported-capability".to_string());
    }

    let mut content_parts = Vec::new();
    for part in parts {
        match part {
            AiChatMessagePart::Text { text } => {
                let text = text.trim();
                if !text.is_empty() {
                    content_parts.push(serde_json::json!({
                        "type": "text",
                        "text": text,
                    }));
                }
            }
            AiChatMessagePart::Image {
                attachment_id,
                media_type,
                name,
                size_bytes,
                data_url,
                ..
            } => {
                validate_ai_image_part_metadata(&attachment_id, &name, size_bytes)?;
                let data_url = data_url.ok_or_else(|| "unsupported-capability".to_string())?;
                let _ = decode_ai_image_data_url(&media_type, Some(&data_url))?;
                content_parts.push(serde_json::json!({
                    "type": "image_url",
                    "image_url": {
                        "url": data_url,
                    },
                }));
            }
        }
    }

    Ok(OpenAiMessage {
        role: message.role,
        content: Value::Array(content_parts),
    })
}

#[tauri::command]
pub(crate) async fn ai_complete_text_chat(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    base_url: Option<String>,
    enable_pet_action_tools: Option<bool>,
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<OpenAiCompatibleChatResult, AiChatCommandError> {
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

    let credentials = ai_get_local_credential_for_ref(
        credential_ref,
        provider_id.clone(),
        legacy_provider_id,
    )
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
        .collect::<Vec<_>>();

    if provider_id == "openai-compatible" && resolved_api_format == "openai-responses" {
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

    if resolved_api_format == "openai-chat-completions" && provider_id == "openai-compatible" {
        return complete_openai_chat_completions_text_chat_with_credentials(
            credentials,
            model_id.clone(),
            normalize_openai_compatible_base_url(base_url.clone()),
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

    if provider_id == "gemini" && resolved_api_format == "gemini-generate-content" {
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

#[tauri::command]
pub(crate) async fn ai_test_connection(
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    base_url: Option<String>,
) -> Result<AiConnectionDiagnostic, String> {
    let (provider_id, api_format, base_url, legacy_provider_id) =
        normalize_legacy_ai_provider_input(provider_id, api_format, base_url);
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
    let api_format = resolve_native_ai_api_format(&provider_id, api_format);
    let endpoint_kind = endpoint_kind_for_api_format(&api_format);
    let redacted_base_url = redact_native_ai_base_url(&provider_id, base_url.clone());

    if provider_id != "openai-compatible"
        && provider_id != "anthropic"
        && provider_id != "gemini"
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

    let credential = ai_get_local_credential_for_ref(
        credential_ref,
        provider_id.clone(),
        legacy_provider_id,
    )?
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    let Some(api_key) = credential else {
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
    };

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

    if api_format == "gemini-generate-content" && provider_id == "gemini" {
        return Ok(test_gemini_generate_content_connection(
            api_key,
            provider_id,
            model_id,
            base_url,
        )
        .await);
    }

    if api_format == "openai-chat-completions" {
        return Ok(test_openai_chat_completions_connection_at_base_url(
            api_key,
            provider_id.clone(),
            model_id,
            &normalize_openai_compatible_base_url(base_url),
        )
        .await);
    }

    Ok(test_openai_compatible_connection(api_key, provider_id, model_id, base_url).await)
}

#[tauri::command]
pub(crate) async fn ai_discover_models(
    provider_id: String,
    api_format: Option<String>,
    credential_ref: Option<String>,
    api_key: Option<String>,
    base_url: Option<String>,
    model_discovery: Option<AiModelDiscoveryConfig>,
) -> Result<AiModelDiscoveryResult, String> {
    let (provider_id, api_format, base_url, legacy_provider_id) =
        normalize_legacy_ai_provider_input(provider_id, api_format, base_url);
    let provider_id = validate_ai_provider_id(&provider_id)?.to_string();
    let api_format = resolve_native_ai_api_format(&provider_id, api_format);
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

    if provider_id != "openai" && provider_id != "openai-compatible" && provider_id != "openrouter" {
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

    let credential = match api_key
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
    };

    let Some(api_key) = credential else {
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
    };

    Ok(discover_openai_models(api_key, provider_id, api_format, base_url, discovery_path).await)
}

async fn discover_openai_models(
    api_key: String,
    provider_id: String,
    api_format: String,
    base_url: Option<String>,
    discovery_path: String,
) -> AiModelDiscoveryResult {
    let normalized_base_url = resolve_ai_models_base_url(&provider_id, base_url);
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
    let response = match client
        .get(format!("{}{}", normalized_base_url, discovery_path))
        .bearer_auth(api_key)
        .send()
        .await
    {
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
    let body = response.text().await.unwrap_or_default();

    if !status.is_success() {
        return AiModelDiscoveryResult {
            ok: false,
            provider_id,
            base_url: redacted_base_url,
            api_format,
            endpoint_path,
            models: Vec::new(),
            last_seen_at: None,
            status_code,
            error_kind: Some(map_ai_http_status(status, &body)),
        };
    }

    let models = parse_openai_models_response(&body);

    AiModelDiscoveryResult {
        ok: true,
        provider_id,
        base_url: redacted_base_url,
        api_format,
        endpoint_path,
        models,
        last_seen_at: Some(current_timestamp_string()),
        status_code,
        error_kind: None,
    }
}

fn parse_openai_models_response(body: &str) -> Vec<AiDiscoveredModel> {
    let Ok(value) = serde_json::from_str::<Value>(body) else {
        return Vec::new();
    };
    let Some(data) = value.get("data").and_then(Value::as_array) else {
        return Vec::new();
    };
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

    models
}

fn parse_openai_model_supported_parameter(item: &Value, parameter: &str) -> Option<bool> {
    item.get("supported_parameters")
        .and_then(Value::as_array)
        .map(|parameters| {
            parameters
                .iter()
                .filter_map(Value::as_str)
                .any(|candidate| candidate == parameter)
        })
}

fn parse_openai_model_supported_modality(item: &Value, modality: &str) -> Option<bool> {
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

fn current_timestamp_string() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};

    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(duration) => format!("unix:{}", duration.as_secs()),
        Err(_) => "unix:0".to_string(),
    }
}

async fn test_anthropic_messages_connection(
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

    let response_body = response.text().await.unwrap_or_default();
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

async fn test_gemini_generate_content_connection(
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

    let response_body = response.text().await.unwrap_or_default();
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

async fn test_openai_chat_completions_connection_at_base_url(
    api_key: String,
    provider_id: String,
    model_id: String,
    base_url: &str,
) -> AiConnectionDiagnostic {
    let normalized_base_url = strip_known_ai_endpoint_suffixes(base_url);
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
                base_url: redacted_base_url.clone(),
                api_format: "openai-chat-completions".to_string(),
                endpoint_kind: "chat-completions".to_string(),
                credential_source: "z-pet-local-file".to_string(),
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

    let response = match client
        .post(openai_chat_completions_url(&normalized_base_url))
        .bearer_auth(&api_key)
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
                base_url: redacted_base_url.clone(),
                api_format: "openai-chat-completions".to_string(),
                endpoint_kind: "chat-completions".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: None,
                error_kind: Some(map_ai_transport_error(error)),
            };
        }
    };

    let status = response.status();
    let response_body = response.text().await.unwrap_or_default();
    if status.is_success() {
        let has_assistant_text = serde_json::from_str::<OpenAiChatCompletionsResponse>(&response_body)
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
            credential_source: "z-pet-local-file".to_string(),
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
        credential_source: "z-pet-local-file".to_string(),
        status_code: Some(status.as_u16()),
        error_kind: Some(map_ai_http_status(status, &response_body)),
    }
}

async fn test_openai_compatible_connection(
    api_key: String,
    provider_id: String,
    model_id: String,
    base_url: Option<String>,
) -> AiConnectionDiagnostic {
    let request_url = format!(
        "{}/responses",
        normalize_openai_compatible_base_url(base_url.clone())
    );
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
                base_url: redact_ai_connection_base_url(base_url),
                api_format: "openai-responses".to_string(),
                endpoint_kind: "responses".to_string(),
                credential_source: "z-pet-local-file".to_string(),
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
            input: vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "z-pet connection test".to_string(),
                ..Default::default()
            }],
            store: false,
            stream: false,
        };

        let response = match client
            .post(&request_url)
            .bearer_auth(&api_key)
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
                    base_url: redact_ai_connection_base_url(base_url),
                    api_format: "openai-responses".to_string(),
                    endpoint_kind: "responses".to_string(),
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
                base_url: redact_ai_connection_base_url(base_url),
                api_format: "openai-responses".to_string(),
                endpoint_kind: "responses".to_string(),
                credential_source: "z-pet-local-file".to_string(),
                status_code: Some(status.as_u16()),
                error_kind: None,
            };
        }

        let response_body = response.text().await.unwrap_or_default();
        let error_kind = map_ai_http_status(status, &response_body);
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
        base_url: redact_ai_connection_base_url(base_url),
        api_format: "openai-responses".to_string(),
        endpoint_kind: "responses".to_string(),
        credential_source: "z-pet-local-file".to_string(),
        status_code: last_status_code,
        error_kind: last_error_kind,
    }
}

async fn complete_anthropic_messages_text_chat_with_credentials(
    credentials: Vec<String>,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    enable_pet_action_tools: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    if credentials.is_empty() {
        return Err(AiNativeChatError::with_stage(
            "missing-credential",
            "credential",
        ));
    }

    let mut last_error = AiNativeChatError::new("invalid-credential");

    for credential in credentials.iter() {
        match complete_anthropic_messages_text_chat(
            credential.to_string(),
            model_id.clone(),
            base_url.clone(),
            messages.clone(),
            enable_pet_action_tools,
        )
        .await
        {
            Ok(result) => return Ok(result),
            Err(error) if error.kind == "invalid-credential" => {
                last_error = error;
            }
            Err(error) => return Err(error),
        }
    }

    Err(last_error)
}

async fn complete_anthropic_messages_text_chat(
    api_key: String,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    enable_pet_action_tools: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let normalized_base_url = normalize_anthropic_messages_base_url(base_url);
    let (system, anthropic_messages) =
        create_anthropic_messages(messages).map_err(AiNativeChatError::from)?;
    let client = reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .build()
        .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
    let mut include_tools = enable_pet_action_tools;

    loop {
        let request_body = AnthropicMessagesRequest {
            model: model_id.clone(),
            messages: anthropic_messages.clone(),
            max_tokens: 1024,
            stream: true,
            system: system.clone(),
            tools: if include_tools {
                Some(vec![create_suggest_pet_action_anthropic_tool()])
            } else {
                None
            },
        };
        let response = client
            .post(anthropic_messages_url(&normalized_base_url))
            .header("x-api-key", &api_key)
            .header("anthropic-version", ANTHROPIC_VERSION)
            .json(&request_body)
            .send()
            .await
            .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
        let status = response.status();
        let body = response
            .text()
            .await
            .map_err(map_ai_transport_error)
            .map_err(AiNativeChatError::from)?;

        if !status.is_success() {
            let status_error = map_ai_http_status(status, &body);
            if include_tools && status_error == "unsupported-capability" {
                include_tools = false;
                continue;
            }

            return Err(AiNativeChatError::with_status(
                status_error,
                status.as_u16(),
            ));
        }

        let text = extract_anthropic_messages_stream_text(&body).or_else(|| {
            serde_json::from_str::<AnthropicMessagesResponse>(&body)
                .ok()
                .map(extract_anthropic_messages_text)
                .filter(|text| !text.trim().is_empty())
        });
        let pet_action_suggestions = if include_tools {
            extract_anthropic_pet_action_suggestions(&body)
        } else {
            Vec::new()
        };

        if let Some(text) = text {
            return Ok(OpenAiCompatibleChatResult {
                text,
                pet_action_suggestions,
            });
        }

        if !pet_action_suggestions.is_empty() {
            return Ok(OpenAiCompatibleChatResult {
                text: String::new(),
                pet_action_suggestions,
            });
        }

        return Err(AiNativeChatError::new("provider-unavailable"));
    }
}

fn create_anthropic_messages(
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<(Option<String>, Vec<AnthropicMessage>), String> {
    let mut system_messages = Vec::new();
    let mut anthropic_messages = Vec::new();

    for message in messages {
        match message.role.as_str() {
            "system" => {
                let content = ai_chat_message_text_content(&message);
                if !content.is_empty() {
                    system_messages.push(content);
                }
            }
            "user" | "assistant" => {
                let content = create_anthropic_content_parts(&message)?;
                if !content.is_empty() {
                    anthropic_messages.push(AnthropicMessage {
                        role: message.role,
                        content,
                    });
                }
            }
            _ => {}
        }
    }

    if anthropic_messages.is_empty() {
        return Err("unsupported-capability".to_string());
    }

    let system = if system_messages.is_empty() {
        None
    } else {
        Some(system_messages.join("\n\n"))
    };

    Ok((system, anthropic_messages))
}

fn create_anthropic_content_parts(
    message: &AiTextOnlyChatMessage,
) -> Result<Vec<AnthropicContentPart>, String> {
    let mut content = Vec::new();

    for part in ai_chat_message_parts(message) {
        match part {
            AiChatMessagePart::Text { text } => {
                let text = text.trim();
                if !text.is_empty() {
                    content.push(AnthropicContentPart::Text {
                        text: text.to_string(),
                    });
                }
            }
            AiChatMessagePart::Image {
                attachment_id,
                media_type,
                name,
                size_bytes,
                data_url,
                ..
            } => {
                validate_ai_image_part_metadata(&attachment_id, &name, size_bytes)?;
                content.push(AnthropicContentPart::Image {
                    source: AnthropicImageSource {
                        source_type: "base64".to_string(),
                        media_type: media_type.clone(),
                        data: decode_ai_image_data_url(&media_type, data_url.as_ref())?,
                    },
                });
            }
        }
    }

    Ok(content)
}

fn anthropic_messages_url(base_url: &str) -> String {
    format!("{}/messages", base_url.trim_end_matches('/'))
}

async fn complete_gemini_generate_content_text_chat_with_credentials(
    credentials: Vec<String>,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    enable_pet_action_tools: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    if credentials.is_empty() {
        return Err(AiNativeChatError::with_stage(
            "missing-credential",
            "credential",
        ));
    }

    let mut last_error = AiNativeChatError::new("invalid-credential");

    for credential in credentials.iter() {
        match complete_gemini_generate_content_text_chat(
            credential.to_string(),
            model_id.clone(),
            base_url.clone(),
            messages.clone(),
            enable_pet_action_tools,
        )
        .await
        {
            Ok(result) => return Ok(result),
            Err(error) if error.kind == "invalid-credential" => {
                last_error = error;
            }
            Err(error) => return Err(error),
        }
    }

    Err(last_error)
}

async fn complete_gemini_generate_content_text_chat(
    api_key: String,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    enable_pet_action_tools: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let normalized_base_url = normalize_gemini_generate_content_base_url(base_url);
    let (system_instruction, contents) =
        create_gemini_generate_content_messages(messages).map_err(AiNativeChatError::from)?;
    let client = reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .build()
        .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
    let mut include_tools = enable_pet_action_tools;

    loop {
        let request_body = GeminiGenerateContentRequest {
            contents: contents.clone(),
            system_instruction: system_instruction.clone(),
            generation_config: GeminiGenerationConfig {
                max_output_tokens: 1024,
            },
            tools: if include_tools {
                Some(vec![create_suggest_pet_action_gemini_tool()])
            } else {
                None
            },
        };
        let response = client
            .post(gemini_stream_generate_content_url(
                &normalized_base_url,
                &model_id,
            ))
            .header("x-goog-api-key", &api_key)
            .json(&request_body)
            .send()
            .await
            .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
        let status = response.status();
        let body = response
            .text()
            .await
            .map_err(map_ai_transport_error)
            .map_err(AiNativeChatError::from)?;

        if !status.is_success() {
            let status_error = map_ai_http_status(status, &body);
            if include_tools && status_error == "unsupported-capability" {
                include_tools = false;
                continue;
            }

            return Err(AiNativeChatError::with_status(
                status_error,
                status.as_u16(),
            ));
        }

        let text = extract_gemini_generate_content_stream_text(&body).or_else(|| {
            serde_json::from_str::<GeminiGenerateContentResponse>(&body)
                .ok()
                .map(extract_gemini_generate_content_text)
                .filter(|text| !text.trim().is_empty())
        });
        let pet_action_suggestions = if include_tools {
            extract_gemini_pet_action_suggestions(&body)
        } else {
            Vec::new()
        };

        if let Some(text) = text {
            return Ok(OpenAiCompatibleChatResult {
                text,
                pet_action_suggestions,
            });
        }

        if !pet_action_suggestions.is_empty() {
            return Ok(OpenAiCompatibleChatResult {
                text: String::new(),
                pet_action_suggestions,
            });
        }

        return Err(AiNativeChatError::new("provider-unavailable"));
    }
}

fn create_gemini_generate_content_messages(
    messages: Vec<AiTextOnlyChatMessage>,
) -> Result<(Option<GeminiContent>, Vec<GeminiContent>), String> {
    let mut system_parts = Vec::new();
    let mut contents = Vec::new();

    for message in messages {
        match message.role.as_str() {
            "system" => {
                let content = ai_chat_message_text_content(&message);
                if !content.is_empty() {
                    system_parts.push(GeminiPart {
                        text: Some(content),
                        function_call: None,
                        inline_data: None,
                    });
                }
            }
            "user" => {
                let parts = create_gemini_parts(&message)?;
                if !parts.is_empty() {
                    contents.push(GeminiContent {
                        role: "user".to_string(),
                        parts,
                    });
                }
            }
            "assistant" => {
                let parts = create_gemini_parts(&message)?;
                if !parts.is_empty() {
                    contents.push(GeminiContent {
                        role: "model".to_string(),
                        parts,
                    });
                }
            }
            _ => {}
        }
    }

    if contents.is_empty() {
        return Err("unsupported-capability".to_string());
    }

    let system_instruction = if system_parts.is_empty() {
        None
    } else {
        Some(GeminiContent {
            role: "user".to_string(),
            parts: system_parts,
        })
    };

    Ok((system_instruction, contents))
}

fn create_gemini_parts(message: &AiTextOnlyChatMessage) -> Result<Vec<GeminiPart>, String> {
    let mut parts = Vec::new();

    for part in ai_chat_message_parts(message) {
        match part {
            AiChatMessagePart::Text { text } => {
                let text = text.trim();
                if !text.is_empty() {
                    parts.push(GeminiPart {
                        text: Some(text.to_string()),
                        function_call: None,
                        inline_data: None,
                    });
                }
            }
            AiChatMessagePart::Image {
                attachment_id,
                media_type,
                name,
                size_bytes,
                data_url,
                ..
            } => {
                validate_ai_image_part_metadata(&attachment_id, &name, size_bytes)?;
                parts.push(GeminiPart {
                    text: None,
                    function_call: None,
                    inline_data: Some(GeminiInlineData {
                        mime_type: media_type.clone(),
                        data: decode_ai_image_data_url(&media_type, data_url.as_ref())?,
                    }),
                });
            }
        }
    }

    Ok(parts)
}

fn gemini_stream_generate_content_url(base_url: &str, model_id: &str) -> String {
    let encoded_model_id = model_id.trim().replace('/', "%2F");
    format!(
        "{}/models/{}:streamGenerateContent?alt=sse",
        base_url.trim_end_matches('/'),
        encoded_model_id
    )
}

async fn complete_openai_chat_completions_text_chat_with_credentials(
    credentials: Vec<String>,
    model_id: String,
    base_url: String,
    messages: Vec<AiTextOnlyChatMessage>,
    include_tools_by_default: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    if credentials.is_empty() {
        return Err(AiNativeChatError::with_stage(
            "missing-credential",
            "credential",
        ));
    }

    let mut last_error = AiNativeChatError::new("invalid-credential");

    for credential in credentials.iter() {
        match complete_openai_chat_completions_text_chat_at_base_url(
            credential.to_string(),
            model_id.clone(),
            base_url.clone(),
            messages.clone(),
            include_tools_by_default,
        )
        .await
        {
            Ok(result) => return Ok(result),
            Err(error) if error.kind == "invalid-credential" => {
                last_error = error;
            }
            Err(error) => return Err(error),
        }
    }

    Err(last_error)
}

async fn complete_openai_chat_completions_text_chat_at_base_url(
    api_key: String,
    model_id: String,
    base_url: String,
    messages: Vec<AiTextOnlyChatMessage>,
    include_tools_by_default: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let normalized_base_url = strip_known_ai_endpoint_suffixes(&base_url);
    let openai_messages =
        create_openai_chat_completions_messages(messages).map_err(AiNativeChatError::from)?;
    let client = reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .build()
        .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
    let mut include_tools = include_tools_by_default;

    loop {
        let request_body = OpenAiChatCompletionsRequest {
            model: model_id.clone(),
            messages: openai_messages.clone(),
            stream: false,
            tools: if include_tools {
                Some(vec![create_suggest_pet_action_chat_completions_tool()])
            } else {
                None
            },
            max_tokens: None,
        };
        let response = client
            .post(openai_chat_completions_url(&normalized_base_url))
            .bearer_auth(&api_key)
            .json(&request_body)
            .send()
            .await
            .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
        let status = response.status();
        let body = response
            .text()
            .await
            .map_err(map_ai_transport_error)
            .map_err(AiNativeChatError::from)?;

        if !status.is_success() {
            let status_error = map_ai_http_status(status, &body);
            if include_tools && status_error == "unsupported-capability" {
                include_tools = false;
                continue;
            }

            return Err(AiNativeChatError::with_status(
                status_error,
                status.as_u16(),
            ));
        }

        let response = serde_json::from_str::<OpenAiChatCompletionsResponse>(&body)
            .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
        let pet_action_suggestions = if include_tools {
            extract_openai_chat_completions_pet_action_suggestions(&response)
        } else {
            Vec::new()
        };
        let text = extract_openai_chat_completions_text(response);

        if text.trim().is_empty() && pet_action_suggestions.is_empty() {
            return Err(AiNativeChatError::new("provider-unavailable"));
        }

        return Ok(OpenAiCompatibleChatResult {
            text,
            pet_action_suggestions,
        });
    }
}

fn openai_chat_completions_url(base_url: &str) -> String {
    format!("{}/chat/completions", base_url.trim_end_matches('/'))
}

fn supports_openai_chat_completions_pet_action_tools(provider_id: &str, model_id: &str) -> bool {
    if provider_id == "openai-compatible" {
        return true;
    }

    matches!(
        model_id.trim().to_lowercase().as_str(),
        "glm-5"
            | "glm-5.1"
            | "kimi-k2.5"
            | "kimi-k2.6"
            | "mimo-v2-pro"
            | "mimo-v2-omni"
            | "mimo-v2.5-pro"
            | "mimo-v2.5"
            | "deepseek-v4-pro"
            | "deepseek-v4-flash"
    )
}

fn extract_openai_chat_completions_text(response: OpenAiChatCompletionsResponse) -> String {
    response
        .choices
        .into_iter()
        .filter_map(|choice| {
            choice
                .message
                .content
                .filter(|text| !text.trim().is_empty())
                .or_else(|| {
                    choice
                        .message
                        .reasoning_content
                        .filter(|text| !text.trim().is_empty())
                })
        })
        .collect::<Vec<_>>()
        .join("")
}

fn extract_openai_chat_completions_pet_action_suggestions(
    response: &OpenAiChatCompletionsResponse,
) -> Vec<OpenAiPetActionSuggestion> {
    response
        .choices
        .iter()
        .flat_map(|choice| {
            choice
                .message
                .tool_calls
                .iter()
                .flat_map(|tool_calls| tool_calls.iter())
        })
        .filter_map(|tool_call| {
            let function = tool_call.function.as_ref()?;
            if function.name.as_deref() != Some("suggest_pet_action") {
                return None;
            }

            parse_openai_pet_action_suggestion_arguments(function.arguments.as_deref()?)
        })
        .collect()
}

async fn complete_openai_compatible_text_chat_with_credentials(
    credentials: Vec<String>,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    enable_pet_action_tools: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    if credentials.is_empty() {
        return Err(AiNativeChatError::with_stage(
            "missing-credential",
            "credential",
        ));
    }

    let mut last_error = AiNativeChatError::new("invalid-credential");

    for credential in credentials.iter() {
        match complete_openai_compatible_text_chat(
            credential.to_string(),
            model_id.clone(),
            base_url.clone(),
            messages.clone(),
            enable_pet_action_tools,
        )
        .await
        {
            Ok(text) => return Ok(text),
            Err(error) if error.kind == "invalid-credential" => {
                last_error = error;
            }
            Err(error) => return Err(error),
        }
    }

    Err(last_error)
}

async fn complete_openai_compatible_text_chat(
    api_key: String,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    enable_pet_action_tools: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let request_url = format!(
        "{}/responses",
        normalize_openai_compatible_base_url(base_url)
    );
    let client = reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .build()
        .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
    let candidates = wecode_model_candidates(&model_id);
    let mut last_status_error = AiNativeChatError::new("model-unavailable");
    let (instructions, input_messages) =
        create_openai_responses_instructions_and_input(messages).map_err(AiNativeChatError::from)?;

    for candidate_model_id in candidates.iter() {
        let mut include_tools = enable_pet_action_tools;

        loop {
            let request_body = OpenAiResponsesRequest {
                model: candidate_model_id.to_string(),
                instructions: instructions.clone(),
                input: input_messages.clone(),
                reasoning: OpenAiResponsesReasoning {
                    effort: "high".to_string(),
                },
                tools: if include_tools {
                    Some(vec![create_suggest_pet_action_tool()])
                } else {
                    None
                },
                store: false,
                stream: true,
            };
            let response = client
                .post(&request_url)
                .bearer_auth(&api_key)
                .json(&request_body)
                .send()
                .await
                .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;

            if response.status().is_success() {
                let body = read_openai_responses_body(response)
                    .await
                    .map_err(AiNativeChatError::from)?;
                let text = extract_openai_responses_stream_text(&body).or_else(|| {
                    serde_json::from_str::<OpenAiResponsesResponse>(&body)
                        .ok()
                        .map(extract_openai_responses_text)
                        .filter(|text| !text.trim().is_empty())
                });
                let pet_action_suggestions = if include_tools {
                    extract_openai_pet_action_suggestions(&body)
                } else {
                    Vec::new()
                };

                if let Some(text) = text {
                    return Ok(OpenAiCompatibleChatResult {
                        text,
                        pet_action_suggestions,
                    });
                }

                if !pet_action_suggestions.is_empty() {
                    return Ok(OpenAiCompatibleChatResult {
                        text: String::new(),
                        pet_action_suggestions,
                    });
                }

                return Err(AiNativeChatError::new("provider-unavailable"));
            }

            let status = response.status();
            let response_body = response.text().await.unwrap_or_default();
            let status_error = map_ai_http_status(status, &response_body);
            last_status_error =
                AiNativeChatError::with_status(status_error.clone(), status.as_u16());

            if include_tools && status_error == "unsupported-capability" {
                include_tools = false;
                continue;
            }

            if status_error != "model-unavailable" {
                return Err(AiNativeChatError::with_status(
                    status_error,
                    status.as_u16(),
                ));
            }

            break;
        }
    }

    Err(last_status_error)
}

fn extract_openai_responses_text(response: OpenAiResponsesResponse) -> String {
    if let Some(output_text) = response.output_text.filter(|text| !text.is_empty()) {
        return output_text;
    }

    response
        .output
        .unwrap_or_default()
        .into_iter()
        .flat_map(|item| item.content.unwrap_or_default())
        .filter_map(|part| part.text)
        .collect::<Vec<_>>()
        .join("")
}

fn create_suggest_pet_action_tool() -> OpenAiResponsesTool {
    OpenAiResponsesTool {
        tool_type: "function".to_string(),
        name: "suggest_pet_action".to_string(),
        description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
            .to_string(),
        parameters: create_suggest_pet_action_parameters(),
    }
}

fn create_suggest_pet_action_chat_completions_tool() -> OpenAiChatCompletionsTool {
    OpenAiChatCompletionsTool {
        tool_type: "function".to_string(),
        function: OpenAiChatCompletionsFunctionTool {
            name: "suggest_pet_action".to_string(),
            description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
                .to_string(),
            parameters: create_suggest_pet_action_parameters(),
        },
    }
}

fn create_suggest_pet_action_anthropic_tool() -> AnthropicTool {
    AnthropicTool {
        name: "suggest_pet_action".to_string(),
        description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
            .to_string(),
        input_schema: create_suggest_pet_action_parameters(),
    }
}

fn create_suggest_pet_action_gemini_tool() -> GeminiTool {
    GeminiTool {
        function_declarations: vec![GeminiFunctionDeclaration {
            name: "suggest_pet_action".to_string(),
            description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
                .to_string(),
            parameters: create_suggest_pet_action_parameters(),
        }],
    }
}

fn create_suggest_pet_action_parameters() -> Value {
    serde_json::json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["actionToken"],
        "properties": {
            "actionToken": {
                "type": "string",
                "enum": PET_ACTION_TOOL_ACTION_TOKENS,
                "description": "Controlled semantic pet action token for a safe, visible desktop pet expression or action group."
            },
            "emotion": {
                "type": "string",
                "enum": ["happy", "sad", "shy", "confused", "sleepy", "neutral"]
            },
            "intensity": {
                "type": "string",
                "enum": ["low", "medium", "high"]
            },
            "durationHintMs": {
                "type": "integer",
                "minimum": 1,
                "maximum": 30000
            },
            "interruptPolicy": {
                "type": "string",
                "enum": ["never", "if-idle", "if-lower-priority"]
            },
            "fallbackEmotion": {
                "type": "string",
                "enum": ["happy", "sad", "shy", "confused", "sleepy", "neutral"]
            },
            "confidence": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
            }
        }
    })
}

fn extract_anthropic_messages_text(response: AnthropicMessagesResponse) -> String {
    response
        .content
        .into_iter()
        .filter(|block| block.block_type == "text")
        .filter_map(|block| block.text)
        .collect::<Vec<_>>()
        .join("")
}

fn extract_anthropic_messages_stream_text(body: &str) -> Option<String> {
    let deltas = anthropic_stream_data_events(body)
        .into_iter()
        .filter_map(|event| {
            let delta = event.get("delta")?;
            if delta.get("type").and_then(Value::as_str) != Some("text_delta") {
                return None;
            }

            delta
                .get("text")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .collect::<Vec<_>>();
    let text = deltas.join("");

    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

fn extract_anthropic_pet_action_suggestions(body: &str) -> Vec<OpenAiPetActionSuggestion> {
    if let Ok(response) = serde_json::from_str::<AnthropicMessagesResponse>(body) {
        return response
            .content
            .into_iter()
            .filter(|block| {
                block.block_type == "tool_use"
                    && block.name.as_deref() == Some("suggest_pet_action")
            })
            .filter_map(|block| {
                block
                    .input
                    .as_ref()
                    .and_then(parse_openai_pet_action_suggestion_value)
            })
            .collect();
    }

    extract_anthropic_pet_action_suggestions_from_stream(body)
}

fn extract_anthropic_pet_action_suggestions_from_stream(
    body: &str,
) -> Vec<OpenAiPetActionSuggestion> {
    let mut tool_blocks: HashMap<u64, (Option<String>, String)> = HashMap::new();

    for event in anthropic_stream_data_events(body) {
        let Some(index) = event.get("index").and_then(Value::as_u64) else {
            continue;
        };

        if event.get("type").and_then(Value::as_str) == Some("content_block_start") {
            if let Some(content_block) = event.get("content_block") {
                let block_type = content_block.get("type").and_then(Value::as_str);
                if block_type == Some("tool_use") {
                    let name = content_block
                        .get("name")
                        .and_then(Value::as_str)
                        .map(str::to_string);
                    tool_blocks.insert(index, (name, String::new()));
                }
            }
            continue;
        }

        let Some((_, partial_json)) = tool_blocks.get_mut(&index) else {
            continue;
        };
        let Some(delta) = event.get("delta") else {
            continue;
        };

        if delta.get("type").and_then(Value::as_str) == Some("input_json_delta") {
            if let Some(partial) = delta.get("partial_json").and_then(Value::as_str) {
                partial_json.push_str(partial);
            }
        }
    }

    tool_blocks
        .into_values()
        .filter(|(name, _)| name.as_deref() == Some("suggest_pet_action"))
        .filter_map(|(_, partial_json)| parse_openai_pet_action_suggestion_arguments(&partial_json))
        .collect()
}

fn extract_gemini_generate_content_text(response: GeminiGenerateContentResponse) -> String {
    response
        .candidates
        .unwrap_or_default()
        .into_iter()
        .filter_map(|candidate| candidate.content)
        .flat_map(|content| content.parts)
        .filter_map(|part| part.text)
        .collect::<Vec<_>>()
        .join("")
}

fn extract_gemini_generate_content_stream_text(body: &str) -> Option<String> {
    let text = gemini_stream_data_events(body)
        .into_iter()
        .filter_map(|event| serde_json::from_value::<GeminiGenerateContentResponse>(event).ok())
        .map(extract_gemini_generate_content_text)
        .collect::<Vec<_>>()
        .join("");

    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

fn extract_gemini_pet_action_suggestions(body: &str) -> Vec<OpenAiPetActionSuggestion> {
    if let Ok(response) = serde_json::from_str::<GeminiGenerateContentResponse>(body) {
        return extract_gemini_pet_action_suggestions_from_response(response);
    }

    gemini_stream_data_events(body)
        .into_iter()
        .filter_map(|event| serde_json::from_value::<GeminiGenerateContentResponse>(event).ok())
        .flat_map(extract_gemini_pet_action_suggestions_from_response)
        .collect()
}

fn extract_gemini_pet_action_suggestions_from_response(
    response: GeminiGenerateContentResponse,
) -> Vec<OpenAiPetActionSuggestion> {
    response
        .candidates
        .unwrap_or_default()
        .into_iter()
        .filter_map(|candidate| candidate.content)
        .flat_map(|content| content.parts)
        .filter_map(|part| part.function_call)
        .filter(|function_call| function_call.name.as_deref() == Some("suggest_pet_action"))
        .filter_map(|function_call| {
            function_call
                .args
                .as_ref()
                .and_then(parse_openai_pet_action_suggestion_value)
        })
        .collect()
}

fn anthropic_stream_data_events(body: &str) -> Vec<Value> {
    body.lines()
        .filter_map(|line| line.strip_prefix("data: "))
        .filter(|data| data.trim() != "[DONE]")
        .filter_map(|data| serde_json::from_str::<Value>(data).ok())
        .collect()
}

fn gemini_stream_data_events(body: &str) -> Vec<Value> {
    body.lines()
        .filter_map(|line| line.strip_prefix("data: "))
        .filter(|data| data.trim() != "[DONE]")
        .filter_map(|data| serde_json::from_str::<Value>(data).ok())
        .collect()
}

fn extract_openai_pet_action_suggestions(body: &str) -> Vec<OpenAiPetActionSuggestion> {
    let Ok(value) = serde_json::from_str::<Value>(body) else {
        return extract_openai_pet_action_suggestions_from_stream(body);
    };

    let mut suggestions = Vec::new();
    collect_openai_pet_action_suggestions_from_value(&value, &mut suggestions);
    suggestions
}

fn extract_openai_pet_action_suggestions_from_stream(body: &str) -> Vec<OpenAiPetActionSuggestion> {
    let mut suggestions = Vec::new();

    for line in body.lines() {
        let Some(data) = line.strip_prefix("data: ") else {
            continue;
        };
        let Ok(event) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        collect_openai_pet_action_suggestions_from_value(&event, &mut suggestions);
    }

    suggestions
}

fn collect_openai_pet_action_suggestions_from_value(
    value: &Value,
    suggestions: &mut Vec<OpenAiPetActionSuggestion>,
) {
    match value {
        Value::Array(items) => {
            for item in items {
                collect_openai_pet_action_suggestions_from_value(item, suggestions);
            }
        }
        Value::Object(object) => {
            if object
                .get("name")
                .and_then(Value::as_str)
                .is_some_and(|name| name == "suggest_pet_action")
            {
                if let Some(arguments) = object.get("arguments").and_then(Value::as_str) {
                    if let Some(suggestion) =
                        parse_openai_pet_action_suggestion_arguments(arguments)
                    {
                        suggestions.push(suggestion);
                    }
                }
            }

            for nested in object.values() {
                collect_openai_pet_action_suggestions_from_value(nested, suggestions);
            }
        }
        _ => {}
    }
}

fn parse_openai_pet_action_suggestion_arguments(
    arguments: &str,
) -> Option<OpenAiPetActionSuggestion> {
    let Ok(value) = serde_json::from_str::<Value>(arguments) else {
        return None;
    };
    parse_openai_pet_action_suggestion_value(&value)
}

fn parse_openai_pet_action_suggestion_value(value: &Value) -> Option<OpenAiPetActionSuggestion> {
    let object = value.as_object()?;

    let action_token = object
        .get("actionToken")
        .and_then(Value::as_str)
        .map(str::to_string);
    let emotion = object
        .get("emotion")
        .and_then(Value::as_str)
        .filter(|value| is_pet_emotion(value))
        .map(str::to_string);
    let intensity = object
        .get("intensity")
        .and_then(Value::as_str)
        .filter(|value| is_pet_intensity(value))
        .map(str::to_string);
    let duration_hint_ms = object.get("durationHintMs").and_then(Value::as_u64);
    let interrupt_policy = object
        .get("interruptPolicy")
        .and_then(Value::as_str)
        .filter(|value| is_pet_interrupt_policy(value))
        .map(str::to_string);
    let fallback_emotion = object
        .get("fallbackEmotion")
        .and_then(Value::as_str)
        .filter(|value| is_pet_emotion(value))
        .map(str::to_string);
    let confidence = object
        .get("confidence")
        .and_then(Value::as_f64)
        .filter(|value| (0.0..=1.0).contains(value));

    if action_token.is_none()
        && emotion.is_none()
        && intensity.is_none()
        && duration_hint_ms.is_none()
        && interrupt_policy.is_none()
        && fallback_emotion.is_none()
        && confidence.is_none()
    {
        return None;
    }

    Some(OpenAiPetActionSuggestion {
        action_token,
        emotion,
        intensity,
        duration_hint_ms,
        interrupt_policy,
        fallback_emotion,
        confidence,
    })
}

fn is_pet_emotion(value: &str) -> bool {
    matches!(
        value,
        "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
    )
}

fn is_pet_intensity(value: &str) -> bool {
    matches!(value, "low" | "medium" | "high")
}

fn is_pet_interrupt_policy(value: &str) -> bool {
    matches!(value, "never" | "if-idle" | "if-lower-priority")
}

fn extract_openai_responses_stream_text(body: &str) -> Option<String> {
    let mut deltas = Vec::new();
    let mut done_text: Option<String> = None;

    for line in body.lines() {
        let Some(data) = line.strip_prefix("data: ") else {
            continue;
        };
        let Ok(event) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        let event_type = event.get("type").and_then(Value::as_str);

        if event_type == Some("response.output_text.delta") {
            if let Some(delta) = event.get("delta").and_then(Value::as_str) {
                deltas.push(delta.to_string());
            }
            continue;
        }

        if event_type == Some("response.output_text.done") {
            done_text = event
                .get("text")
                .and_then(Value::as_str)
                .map(str::to_string);
        }
    }

    let text = if deltas.is_empty() {
        done_text.unwrap_or_default()
    } else {
        deltas.join("")
    };

    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::mpsc;
    use std::thread;
    use std::time::{SystemTime, UNIX_EPOCH};

    static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);
    const EXPANDED_EXPRESSION_ACTION_TOKEN_FIXTURES: &[(&str, &str)] = &[
        ("expression-happy", "happy"),
        ("expression-sleepy", "sleepy"),
        ("expression-smug", "neutral"),
        ("expression-confused", "confused"),
    ];
    const TEST_IMAGE_DATA_URL: &str = "data:image/png;base64,c2tldGNo";

    fn create_test_root() -> PathBuf {
        let counter = TEST_ROOT_COUNTER.fetch_add(1, Ordering::Relaxed);
        let unique_name = format!(
            "z-pet-test-{}-{}-{}",
            std::process::id(),
            counter,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("system time should be after unix epoch")
                .as_nanos()
        );
        let root = std::env::temp_dir().join(unique_name);
        fs::create_dir_all(&root).expect("test root should be created");
        root
    }

    fn test_image_chat_message() -> AiTextOnlyChatMessage {
        AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "看看这张图".to_string(),
            parts: vec![
                AiChatMessagePart::Text {
                    text: "看看这张图".to_string(),
                },
                AiChatMessagePart::Image {
                    attachment_id: "attachment-1".to_string(),
                    media_type: "image/png".to_string(),
                    name: "sketch.png".to_string(),
                    size_bytes: 6,
                    width: Some(640),
                    height: Some(480),
                    data_url: Some(TEST_IMAGE_DATA_URL.to_string()),
                },
            ],
        }
    }

    fn test_image_part(index: usize) -> AiChatMessagePart {
        AiChatMessagePart::Image {
            attachment_id: format!("attachment-{}", index),
            media_type: "image/png".to_string(),
            name: format!("sketch-{}.png", index),
            size_bytes: 6,
            width: Some(640),
            height: Some(480),
            data_url: Some(TEST_IMAGE_DATA_URL.to_string()),
        }
    }

    #[test]
    fn native_api_format_resolver_tracks_provider_preset_defaults() {
        let cases = [
            ("openai", None, "ai-sdk-adapter-fallback"),
            ("openrouter", None, "ai-sdk-adapter-fallback"),
            ("openai-compatible", None, "openai-responses"),
            (
                "openai-compatible",
                Some("openai-chat-completions"),
                "openai-chat-completions",
            ),
            (
                "openai-compatible",
                Some("anthropic-messages"),
                "anthropic-messages",
            ),
            ("anthropic", None, "anthropic-messages"),
            (
                "anthropic",
                Some("ai-sdk-adapter-fallback"),
                "ai-sdk-adapter-fallback",
            ),
            ("gemini", None, "gemini-generate-content"),
            (
                "gemini",
                Some("ai-sdk-adapter-fallback"),
                "ai-sdk-adapter-fallback",
            ),
        ];

        for (provider_id, requested_api_format, expected_api_format) in cases {
            assert_eq!(
                resolve_native_ai_api_format(provider_id, requested_api_format.map(str::to_string),),
                expected_api_format
            );
        }
    }

    #[test]
    fn openai_compatible_base_url_accepts_full_endpoint_urls() {
        assert_eq!(
            normalize_openai_compatible_base_url(Some(
                "https://api.example.com/v1/chat/completions".to_string()
            )),
            "https://api.example.com/v1"
        );
        assert_eq!(
            normalize_openai_compatible_base_url(Some(
                "https://api.example.com/v1/responses/".to_string()
            )),
            "https://api.example.com/v1"
        );
        assert_eq!(
            normalize_openai_compatible_base_url(Some(
                "https://api.example.com/v1/models".to_string()
            )),
            "https://api.example.com/v1"
        );
    }

    #[test]
    fn openai_models_response_parser_dedupes_and_keeps_safe_metadata() {
        let body = serde_json::json!({
            "data": [
                {
                    "id": "openai/gpt-4o-mini",
                    "name": "GPT 4o Mini",
                    "context_length": 128000,
                    "max_completion_tokens": 16384,
                    "supported_parameters": ["tools", "temperature"],
                    "architecture": {
                        "input_modalities": ["text", "image"]
                    }
                },
                {
                    "id": "openai/gpt-4o-mini",
                    "name": "Duplicate"
                },
                {
                    "id": "  "
                },
                {
                    "id": "local-model",
                    "display_name": "Local Model",
                    "supported_parameters": ["temperature"],
                    "architecture": {
                        "input_modalities": ["text"]
                    }
                }
            ],
            "secret": "provider body must not be surfaced"
        })
        .to_string();

        let models = parse_openai_models_response(&body);

        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "openai/gpt-4o-mini");
        assert_eq!(models[0].display_name.as_deref(), Some("GPT 4o Mini"));
        assert_eq!(models[0].context_window_tokens, Some(128000));
        assert_eq!(models[0].max_output_tokens, Some(16384));
        assert_eq!(models[0].supports_tool_calls, Some(true));
        assert_eq!(models[0].supports_vision, Some(true));
        assert_eq!(models[1].id, "local-model");
        assert_eq!(models[1].display_name.as_deref(), Some("Local Model"));
        assert_eq!(models[1].supports_tool_calls, Some(false));
        assert_eq!(models[1].supports_vision, Some(false));
        assert!(!serde_json::to_string(&models)
            .expect("models should serialize")
            .contains("provider body must not be surfaced"));
    }

    #[test]
    fn ai_model_discovery_path_normalizes_relative_paths_and_rejects_urls() {
        assert_eq!(
            normalize_ai_model_discovery_path(Some("models".to_string())).unwrap(),
            "/models"
        );
        assert_eq!(
            normalize_ai_model_discovery_path(Some("/models/".to_string())).unwrap(),
            "/models"
        );
        assert_eq!(
            normalize_ai_model_discovery_path(Some("/v1/models".to_string())).unwrap(),
            "/v1/models"
        );
        assert_eq!(
            normalize_ai_model_discovery_path(Some("https://api.example.com/models".to_string())),
            Err("unsupported-capability".to_string())
        );
        assert_eq!(
            normalize_ai_model_discovery_path(Some("/models?api_key=secret".to_string())),
            Err("unsupported-capability".to_string())
        );
    }

    #[test]
    fn openai_model_discovery_strips_copied_chat_completions_endpoint() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1/chat/completions",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_get_request(
                &listener,
                200,
                r#"{"data":[{"id":"deepseek-v4-flash","name":"DeepSeek V4 Flash"}]}"#,
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(discover_openai_models(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "openai-chat-completions".to_string(),
            Some(base_url),
            "/models".to_string(),
        ));

        assert!(result.ok);
        assert_eq!(result.models[0].id, "deepseek-v4-flash");
        assert_eq!(result.endpoint_path.as_deref(), Some("GET /models"));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/models");
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_model_discovery_uses_explicit_strategy_path() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1/chat/completions",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_get_request(
                &listener,
                200,
                r#"{"data":[{"id":"custom-model"}]}"#,
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(discover_openai_models(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "openai-chat-completions".to_string(),
            Some(base_url),
            "/catalog/models".to_string(),
        ));

        assert!(result.ok);
        assert_eq!(result.endpoint_path.as_deref(), Some("GET /catalog/models"));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/catalog/models");
        server.join().expect("test server should finish");
    }

    #[test]
    fn unsupported_model_discovery_strategy_returns_before_credentials() {
        let result = tauri::async_runtime::block_on(ai_discover_models(
            "anthropic".to_string(),
            Some("anthropic-messages".to_string()),
            Some("ai-connection:missing".to_string()),
            None,
            Some("https://api.anthropic.com/v1".to_string()),
            Some(AiModelDiscoveryConfig::None {
                reason: Some("manual".to_string()),
            }),
        ))
        .expect("discovery command should return a result");

        assert!(!result.ok);
        assert_eq!(result.error_kind, Some("unsupported-capability".to_string()));
        assert_eq!(result.status_code, None);
        assert_eq!(result.endpoint_path, None);
    }

    #[test]
    fn suggest_pet_action_parameters_include_all_ai_callable_action_tokens() {
        let parameters = create_suggest_pet_action_parameters();

        assert_eq!(
            parameters["properties"]["actionToken"]["enum"],
            serde_json::json!(PET_ACTION_TOOL_ACTION_TOKENS)
        );
        assert!(parameters["properties"]["actionToken"]["enum"]
            .as_array()
            .expect("action token enum should be an array")
            .iter()
            .any(|token| token.as_str() == Some("expression-smug")));
    }

    #[test]
    fn native_tool_schema_adapters_share_the_ai_callable_action_token_enum() {
        let expected = serde_json::json!(PET_ACTION_TOOL_ACTION_TOKENS);

        assert_eq!(
            create_suggest_pet_action_tool().parameters["properties"]["actionToken"]["enum"],
            expected
        );
        assert_eq!(
            create_suggest_pet_action_chat_completions_tool()
                .function
                .parameters["properties"]["actionToken"]["enum"],
            expected
        );
        assert_eq!(
            create_suggest_pet_action_anthropic_tool().input_schema["properties"]["actionToken"]
                ["enum"],
            expected
        );
        assert_eq!(
            create_suggest_pet_action_gemini_tool().function_declarations[0].parameters
                ["properties"]["actionToken"]["enum"],
            expected
        );
    }

    #[test]
    fn native_pet_action_parsers_accept_expanded_expression_tokens_in_all_formats() {
        for (action_token, emotion) in EXPANDED_EXPRESSION_ACTION_TOKEN_FIXTURES {
            let arguments = serde_json::json!({
                "actionToken": action_token,
                "emotion": emotion,
            })
            .to_string();

            let openai_responses_body = serde_json::json!({
                "output": [{
                    "type": "function_call",
                    "name": "suggest_pet_action",
                    "arguments": arguments,
                }]
            })
            .to_string();
            assert_eq!(
                extract_openai_pet_action_suggestions(&openai_responses_body)[0].action_token,
                Some((*action_token).to_string()),
                "OpenAI Responses parser should accept {action_token}"
            );

            let chat_completions_body = serde_json::json!({
                "choices": [{
                    "message": {
                        "role": "assistant",
                        "tool_calls": [{
                            "type": "function",
                            "function": {
                                "name": "suggest_pet_action",
                                "arguments": arguments,
                            }
                        }]
                    }
                }]
            })
            .to_string();
            let chat_completions_response: OpenAiChatCompletionsResponse =
                serde_json::from_str(&chat_completions_body).expect("fixture should parse");
            assert_eq!(
                extract_openai_chat_completions_pet_action_suggestions(&chat_completions_response)
                    [0]
                .action_token,
                Some((*action_token).to_string()),
                "OpenAI chat-completions parser should accept {action_token}"
            );

            let anthropic_body = format!(
                "event: content_block_start\ndata: {}\n\nevent: content_block_delta\ndata: {}\n\nevent: content_block_stop\ndata: {{\"type\":\"content_block_stop\",\"index\":1}}\n\n",
                serde_json::json!({
                    "type": "content_block_start",
                    "index": 1,
                    "content_block": {
                        "type": "tool_use",
                        "id": "toolu_1",
                        "name": "suggest_pet_action",
                        "input": {},
                    },
                }),
                serde_json::json!({
                    "type": "content_block_delta",
                    "index": 1,
                    "delta": {
                        "type": "input_json_delta",
                        "partial_json": arguments,
                    },
                })
            );
            assert_eq!(
                extract_anthropic_pet_action_suggestions(&anthropic_body)[0].action_token,
                Some((*action_token).to_string()),
                "Anthropic Messages parser should accept {action_token}"
            );

            let gemini_body = format!(
                "data: {}\n\n",
                serde_json::json!({
                    "candidates": [{
                        "content": {
                            "role": "model",
                            "parts": [{
                                "functionCall": {
                                    "name": "suggest_pet_action",
                                    "args": {
                                        "actionToken": action_token,
                                        "emotion": emotion,
                                    },
                                },
                            }],
                        },
                    }],
                })
            );
            assert_eq!(
                extract_gemini_pet_action_suggestions(&gemini_body)[0].action_token,
                Some((*action_token).to_string()),
                "Gemini GenerateContent parser should accept {action_token}"
            );
        }
    }

    #[test]
    fn native_pet_action_parsers_ignore_malformed_tool_arguments() {
        let openai_responses_body = "{\"output\":[{\"type\":\"function_call\",\"name\":\"suggest_pet_action\",\"arguments\":\"not-json\"}]}";
        assert!(extract_openai_pet_action_suggestions(openai_responses_body).is_empty());

        let chat_completions_response: OpenAiChatCompletionsResponse = serde_json::from_str(
            r#"{"choices":[{"message":{"role":"assistant","tool_calls":[{"type":"function","function":{"name":"suggest_pet_action","arguments":"not-json"}}]}}]}"#,
        )
        .expect("fixture should parse");
        assert!(
            extract_openai_chat_completions_pet_action_suggestions(&chat_completions_response)
                .is_empty()
        );

        let anthropic_body = "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":1,\"content_block\":{\"type\":\"tool_use\",\"id\":\"toolu_1\",\"name\":\"suggest_pet_action\",\"input\":{}}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"not-json\"}}\n\nevent: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":1}\n\n";
        assert!(extract_anthropic_pet_action_suggestions(anthropic_body).is_empty());

        let gemini_body = r#"data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"suggest_pet_action","args":"not-an-object"}}]}}]}"#;
        assert!(extract_gemini_pet_action_suggestions(gemini_body).is_empty());
    }

    #[test]
    fn local_credentials_file_round_trips_sanitized_provider_keys() {
        let root = create_test_root();
        let credential_root = root.join(AI_LOCAL_CREDENTIALS_DIRECTORY);
        fs::create_dir_all(&credential_root).expect("credential root should be created");
        let path = credential_root.join(AI_LOCAL_CREDENTIALS_FILE);
        let mut credentials = HashMap::new();
        credentials.insert("openai".to_string(), " stored-openai-key ".to_string());
        credentials.insert("anthropic".to_string(), "   ".to_string());

        write_local_credentials_file(&path, credentials).expect("credentials should be written");

        let stored = fs::read_to_string(&path).expect("credentials file should exist");
        assert!(stored.contains("\"version\": 1"));
        assert!(stored.contains("\"providers\""));
        assert!(stored.contains("stored-openai-key"));
        assert!(!stored.contains(" stored-openai-key "));
        assert_eq!(
            read_local_credentials_file(&path).expect("credentials should be read"),
            HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn local_credentials_file_round_trips_opencode_go_provider_keys() {
        let root = create_test_root();
        let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
        let mut credentials = HashMap::new();
        credentials.insert(
            "opencode-go".to_string(),
            " stored-opencode-go-key ".to_string(),
        );

        write_local_credentials_file(&path, credentials).expect("credentials should be written");

        assert_eq!(
            read_local_credentials_file(&path).expect("credentials should be read"),
            HashMap::from([(
                "opencode-go".to_string(),
                "stored-opencode-go-key".to_string()
            )])
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn local_credentials_file_round_trips_connection_refs_and_legacy_provider_fallback() {
        let root = create_test_root();
        let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
        let mut credentials = HashMap::new();
        credentials.insert(
            "ai-connection:icu".to_string(),
            " stored-icu-key ".to_string(),
        );
        credentials.insert(
            "openai-compatible".to_string(),
            " stored-compatible-key ".to_string(),
        );

        write_local_credentials_file(&path, credentials).expect("credentials should be written");

        assert_eq!(
            read_local_credentials_file(&path).expect("credentials should be read"),
            HashMap::from([
                (
                    "ai-connection:icu".to_string(),
                    "stored-icu-key".to_string()
                ),
                (
                    "openai-compatible".to_string(),
                    "stored-compatible-key".to_string()
                ),
            ])
        );

        let mut read_credentials =
            read_local_credentials_file(&path).expect("credentials should be read");
        assert_eq!(
            read_credentials.remove("ai-connection:icu"),
            Some("stored-icu-key".to_string())
        );
        assert_eq!(
            read_credentials.remove("openai-compatible"),
            Some("stored-compatible-key".to_string())
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn local_credentials_file_ignores_unknown_blank_and_non_api_key_entries() {
        let root = create_test_root();
        let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
        fs::write(
            &path,
            r#"{
  "version": 1,
  "providers": {
    "openai": { "type": "apiKey", "value": " stored-openai-key " },
    "anthropic": { "type": "apiKey", "value": "   " },
    "gemini": { "type": "oauth", "value": "ignored-token" },
    "unknown": { "type": "apiKey", "value": "ignored-key" }
  }
}
"#,
        )
        .expect("credentials fixture should be written");

        assert_eq!(
            read_local_credentials_file(&path).expect("credentials should be read"),
            HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn local_credentials_read_rejects_symlinked_parent_directory() {
        let root = create_test_root();
        let real_credentials_root = root.join("real-zpet");
        fs::create_dir_all(&real_credentials_root).expect("real credentials dir should exist");
        let symlink_credentials_root = root.join(AI_LOCAL_CREDENTIALS_DIRECTORY);

        #[cfg(unix)]
        std::os::unix::fs::symlink(&real_credentials_root, &symlink_credentials_root)
            .expect("credentials dir symlink should be created");
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(&real_credentials_root, &symlink_credentials_root)
            .expect("credentials dir symlink should be created");

        let path = symlink_credentials_root.join(AI_LOCAL_CREDENTIALS_FILE);
        fs::write(
            real_credentials_root.join(AI_LOCAL_CREDENTIALS_FILE),
            r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"stored-openai-key"}}}"#,
        )
        .expect("credentials fixture should be written through real directory");

        assert!(read_local_credentials_file(&path).is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn local_credentials_read_tightens_existing_file_and_directory_permissions() {
        use std::os::unix::fs::PermissionsExt;

        let root = create_test_root();
        let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
        fs::write(
            &path,
            r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"stored-openai-key"}}}"#,
        )
        .expect("credentials fixture should be written");
        fs::set_permissions(&root, fs::Permissions::from_mode(0o755))
            .expect("wide directory permissions should be set");
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644))
            .expect("wide file permissions should be set");

        let credentials = read_local_credentials_file(&path).expect("credentials should be read");

        assert_eq!(
            credentials,
            HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
        );
        assert_eq!(
            fs::metadata(&root)
                .expect("directory metadata should be readable")
                .permissions()
                .mode()
                & 0o777,
            0o700,
        );
        assert_eq!(
            fs::metadata(&path)
                .expect("file metadata should be readable")
                .permissions()
                .mode()
                & 0o777,
            0o600,
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn wecode_model_candidates_try_prefixed_and_direct_model_ids() {
        assert_eq!(
            wecode_model_candidates("openai/gpt-5.5"),
            vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()]
        );
        assert_eq!(
            wecode_model_candidates("gpt-5.5"),
            vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()]
        );
        assert_eq!(
            wecode_model_candidates("custom-model"),
            vec!["custom-model".to_string()]
        );
    }

    #[test]
    fn http_400_errors_are_classified_by_body_instead_of_provider_availability() {
        assert_eq!(
            map_ai_http_status(
                reqwest::StatusCode::BAD_REQUEST,
                "{\"error\":\"model gpt-5.5 does not exist\"}"
            ),
            "model-unavailable"
        );
        assert_eq!(
            map_ai_http_status(
                reqwest::StatusCode::BAD_REQUEST,
                "{\"error\":\"unsupported parameter reasoning\"}"
            ),
            "unsupported-capability"
        );
    }

    #[test]
    fn http_500_errors_remain_provider_unavailable_even_when_body_mentions_model() {
        assert_eq!(
            map_ai_http_status(
                reqwest::StatusCode::INTERNAL_SERVER_ERROR,
                "{\"error\":\"upstream model worker crashed\"}"
            ),
            "provider-unavailable"
        );
    }

    #[test]
    fn openai_compatible_chat_uses_responses_api_and_retries_prefixed_model_after_404() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                404,
                "{\"error\":\"missing model\"}",
                &request_sender,
            );
            respond_to_chat_request(
                &listener,
                200,
                "{\"output\":[{\"content\":[{\"type\":\"output_text\",\"text\":\"fallback works\"}]}]}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "openai/gpt-5.5".to_string(),
            Some(base_url),
            vec![
                AiTextOnlyChatMessage {
                    role: "system".to_string(),
                    content: "你是桌宠小助手".to_string(),
                    ..Default::default()
                },
                AiTextOnlyChatMessage {
                    role: "user".to_string(),
                    content: "hello".to_string(),
                    ..Default::default()
                },
            ],
            false,
        ));

        assert_eq!(
            result.expect("fallback request should succeed").text,
            "fallback works"
        );
        let first_request = request_receiver
            .recv()
            .expect("first request should be captured");
        let second_request = request_receiver
            .recv()
            .expect("second request should be captured");
        assert_eq!(first_request.path, "/v1/responses");
        assert_eq!(second_request.path, "/v1/responses");
        assert!(first_request.headers.contains("user-agent: z-pet/0.1.0"));
        assert_eq!(first_request.body["model"], "gpt-5.5");
        assert_eq!(second_request.body["model"], "openai/gpt-5.5");
        assert_eq!(second_request.body["instructions"], "你是桌宠小助手");
        assert_eq!(second_request.body["input"][0]["role"], "user");
        assert_eq!(
            second_request.body["input"][0]["content"][0],
            serde_json::json!({
                "type": "input_text",
                "text": "hello",
            })
        );
        assert_eq!(
            second_request.body["input"]
                .as_array()
                .expect("input should be an array")
                .len(),
            1
        );
        assert_eq!(second_request.body["reasoning"]["effort"], "high");
        assert_eq!(second_request.body["store"], false);
        assert_eq!(second_request.body["stream"], true);
        assert!(second_request.body.get("tools").is_none());
        assert!(second_request.body.get("messages").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn native_chat_failure_error_builds_redacted_diagnostic_summary() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                401,
                "{\"error\":\"api key is invalid\"}",
                &request_sender,
            );
        });

        let base_url_for_error = base_url.clone();
        let native_error =
            tauri::async_runtime::block_on(complete_openai_compatible_text_chat_with_credentials(
                vec!["test-key".to_string()],
                "openai/gpt-5.5".to_string(),
                Some(base_url),
                vec![AiTextOnlyChatMessage {
                    role: "user".to_string(),
                    content: "hello".to_string(),
                    ..Default::default()
                }],
                false,
            ))
            .expect_err("provider status failure should return native diagnostic error");
        let error = create_ai_chat_command_error(
            "openai-compatible",
            "openai/gpt-5.5",
            "openai-responses",
            Some(&base_url_for_error),
            native_error,
        );

        assert_eq!(error.kind, "invalid-credential");
        assert_eq!(error.source, "provider-response");
        assert_eq!(error.diagnostic_summary.provider_id, "openai-compatible");
        assert_eq!(error.diagnostic_summary.model_id, "openai/gpt-5.5");
        assert_eq!(
            error.diagnostic_summary.api_format.as_deref(),
            Some("openai-responses")
        );
        assert_eq!(
            error.diagnostic_summary.endpoint_kind.as_deref(),
            Some("responses")
        );
        assert_eq!(
            error.diagnostic_summary.credential_source.as_deref(),
            Some("z-pet-local-file")
        );
        assert_eq!(error.diagnostic_summary.status_code, Some(401));
        assert_eq!(error.diagnostic_summary.error_kind, "invalid-credential");
        assert_eq!(error.diagnostic_summary.failure_stage, "chat-request");
        assert!(
            !serde_json::to_string(&error)
                .expect("error should serialize")
                .contains("api key is invalid")
        );

        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/responses");
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_extracts_pet_action_tool_calls_from_response_output() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                "{\"output\":[{\"type\":\"function_call\",\"name\":\"suggest_pet_action\",\"arguments\":\"{\\\"actionToken\\\":\\\"expression\\\",\\\"emotion\\\":\\\"happy\\\",\\\"intensity\\\":\\\"medium\\\",\\\"fallbackEmotion\\\":\\\"happy\\\",\\\"confidence\\\":0.9,\\\"tool_call_id\\\":\\\"provider-call-1\\\"}\"},{\"content\":[{\"type\":\"output_text\",\"text\":\"可以呀\"}]}]}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "gpt-5.5".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "播放动作".to_string(),
                ..Default::default()
            }],
            true,
        ))
        .expect("tool call response should succeed");

        assert_eq!(result.text, "可以呀");
        assert_eq!(result.pet_action_suggestions.len(), 1);
        assert_eq!(
            result.pet_action_suggestions[0].action_token,
            Some("expression".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].emotion,
            Some("happy".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].intensity,
            Some("medium".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].fallback_emotion,
            Some("happy".to_string())
        );
        assert_eq!(result.pet_action_suggestions[0].confidence, Some(0.9));
        assert!(!serde_json::to_string(&result)
            .expect("result should serialize")
            .contains("tool_call_id"));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.body["tools"][0]["name"], "suggest_pet_action");
        assert!(request.body["tools"][0]["description"]
            .as_str()
            .expect("tool description should be a string")
            .contains("only when the user explicitly asks"));
        assert!(request.body["tools"][0]["description"]
            .as_str()
            .expect("tool description should be a string")
            .contains("Do not call this tool for follow-up questions"));
        assert_eq!(
            request.body["tools"][0]["parameters"]["required"],
            serde_json::json!(["actionToken"])
        );
        assert_eq!(
            request.body["tools"][0]["parameters"]["properties"]["actionToken"]["enum"],
            serde_json::json!(PET_ACTION_TOOL_ACTION_TOKENS)
        );
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_accepts_tool_only_pet_action_response() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                "{\"output\":[{\"type\":\"function_call\",\"name\":\"suggest_pet_action\",\"arguments\":\"{\\\"actionToken\\\":\\\"expression\\\",\\\"emotion\\\":\\\"happy\\\",\\\"intensity\\\":\\\"medium\\\",\\\"fallbackEmotion\\\":\\\"happy\\\",\\\"confidence\\\":0.9}\"}]}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "gpt-5.5".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "播放一个表情动作".to_string(),
                ..Default::default()
            }],
            true,
        ))
        .expect("tool-only action response should not be treated as provider unavailable");

        assert_eq!(result.text, "");
        assert_eq!(result.pet_action_suggestions.len(), 1);
        assert_eq!(
            result.pet_action_suggestions[0].action_token,
            Some("expression".to_string())
        );
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.body["tools"][0]["name"], "suggest_pet_action");
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_retries_without_tools_when_endpoint_rejects_tool_parameters() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                400,
                "{\"error\":\"unsupported parameter: tools\"}",
                &request_sender,
            );
            respond_to_chat_request(
                &listener,
                200,
                "{\"output_text\":\"fallback without tools works\"}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "custom-model".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            }],
            true,
        ))
        .expect("request should retry without tools");

        assert_eq!(result.text, "fallback without tools works");
        assert!(result.pet_action_suggestions.is_empty());
        let first_request = request_receiver
            .recv()
            .expect("first request should be captured");
        let second_request = request_receiver
            .recv()
            .expect("second request should be captured");
        assert_eq!(first_request.body["tools"][0]["name"], "suggest_pet_action");
        assert!(second_request.body.get("tools").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_retries_without_tools_when_model_rejects_tool_calling() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                400,
                "{\"error\":\"this model does not support tools\"}",
                &request_sender,
            );
            respond_to_chat_request(
                &listener,
                200,
                "{\"output_text\":\"model fallback without tools works\"}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "custom-model".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            }],
            true,
        ))
        .expect("model tool rejection should retry without tools");

        assert_eq!(result.text, "model fallback without tools works");
        let first_request = request_receiver
            .recv()
            .expect("first request should be captured");
        let second_request = request_receiver
            .recv()
            .expect("second request should be captured");
        assert_eq!(first_request.body["tools"][0]["name"], "suggest_pet_action");
        assert!(second_request.body.get("tools").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_chat_collects_responses_stream_text_events() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"你\"}\n\nevent: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"好\"}\n\nevent: response.completed\ndata: {\"type\":\"response.completed\"}\n\n",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "gpt-5.5".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            }],
            false,
        ));

        assert_eq!(
            result.expect("stream text should be collected").text,
            "你好"
        );
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/responses");
        assert_eq!(request.body["instructions"], "You are a z-pet assistant.");
        assert_eq!(request.body["stream"], true);
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_responses_chat_sends_image_parts_without_messages_payload() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(&listener, 200, "{\"output_text\":\"看到了\"}", &request_sender);
        });

        let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
            "test-key".to_string(),
            "vision-model".to_string(),
            Some(base_url),
            vec![test_image_chat_message()],
            false,
        ))
        .expect("OpenAI Responses image request should succeed");

        assert_eq!(result.text, "看到了");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(
            request.body["input"][0]["content"][0],
            serde_json::json!({
                "type": "input_text",
                "text": "看看这张图",
            })
        );
        assert_eq!(
            request.body["input"][0]["content"][1],
            serde_json::json!({
                "type": "input_image",
                "image_url": TEST_IMAGE_DATA_URL,
            })
        );
        assert!(request.body.get("messages").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn native_chat_rejects_too_many_image_parts_before_provider_request() {
        let message = AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "看看这些图".to_string(),
            parts: vec![
                AiChatMessagePart::Text {
                    text: "看看这些图".to_string(),
                },
                test_image_part(1),
                test_image_part(2),
                test_image_part(3),
                test_image_part(4),
                test_image_part(5),
            ],
        };

        let result = tauri::async_runtime::block_on(ai_complete_text_chat(
            "openai-compatible".to_string(),
            "vision-model".to_string(),
            None,
            None,
            None,
            Some(false),
            vec![message],
        ));

        assert_eq!(
            result.expect_err("too many image parts should fail").kind,
            "unsupported-capability"
        );
    }

    #[test]
    fn anthropic_messages_chat_uses_messages_payload_and_collects_stream_events() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"你\"}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"好\"}}\n\nevent: message_stop\ndata: {\"type\":\"message_stop\"}\n\n",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_anthropic_messages_text_chat(
            "test-key".to_string(),
            "claude-sonnet-4-5".to_string(),
            Some(base_url),
            vec![
                AiTextOnlyChatMessage {
                    role: "system".to_string(),
                    content: "你是桌宠小助手".to_string(),
                    ..Default::default()
                },
                AiTextOnlyChatMessage {
                    role: "user".to_string(),
                    content: "hello".to_string(),
                    ..Default::default()
                },
            ],
            false,
        ))
        .expect("Anthropic stream text should succeed");

        assert_eq!(result.text, "你好");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/messages");
        assert!(request.headers.contains("x-api-key: test-key"));
        assert!(request.headers.contains("anthropic-version: 2023-06-01"));
        assert_eq!(request.body["model"], "claude-sonnet-4-5");
        assert_eq!(request.body["system"], "你是桌宠小助手");
        assert_eq!(request.body["messages"][0]["role"], "user");
        assert_eq!(
            request.body["messages"][0]["content"][0],
            serde_json::json!({
                "type": "text",
                "text": "hello",
            })
        );
        assert_eq!(request.body["stream"], true);
        assert!(request.body.get("tools").is_none());
        assert!(request.body.get("input").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn anthropic_messages_chat_sends_image_content_blocks() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"content":[{"type":"text","text":"看到了"}]}"#,
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_anthropic_messages_text_chat(
            "test-key".to_string(),
            "claude-sonnet-4-5".to_string(),
            Some(base_url),
            vec![test_image_chat_message()],
            false,
        ))
        .expect("Anthropic image request should succeed");

        assert_eq!(result.text, "看到了");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(
            request.body["messages"][0]["content"][0],
            serde_json::json!({
                "type": "text",
                "text": "看看这张图",
            })
        );
        assert_eq!(
            request.body["messages"][0]["content"][1],
            serde_json::json!({
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": "image/png",
                    "data": "c2tldGNo",
                },
            })
        );
        server.join().expect("test server should finish");
    }

    #[test]
    fn anthropic_messages_chat_extracts_tool_use_without_raw_provider_payload() {
        let body = "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":1,\"content_block\":{\"type\":\"tool_use\",\"id\":\"toolu_1\",\"name\":\"suggest_pet_action\",\"input\":{}}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"{\\\"actionToken\\\":\\\"expression\\\",\"}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"\\\"emotion\\\":\\\"happy\\\",\\\"confidence\\\":0.9}\"}}\n\nevent: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":1}\n\n";

        let suggestions = extract_anthropic_pet_action_suggestions(body);

        assert_eq!(suggestions.len(), 1);
        assert_eq!(suggestions[0].action_token, Some("expression".to_string()));
        assert_eq!(suggestions[0].emotion, Some("happy".to_string()));
        assert_eq!(suggestions[0].confidence, Some(0.9));
        assert!(!serde_json::to_string(&suggestions)
            .expect("suggestions should serialize")
            .contains("toolu_1"));
    }

    #[test]
    fn opencode_go_chat_uses_native_chat_completions_payload_without_pet_action_tool_by_default() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/zen/go/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"native opencode works"}}]}"#,
                &request_sender,
            );
        });

        let result =
            tauri::async_runtime::block_on(complete_openai_chat_completions_text_chat_at_base_url(
                "test-key".to_string(),
                "deepseek-v4-flash".to_string(),
                base_url.clone(),
                vec![AiTextOnlyChatMessage {
                    role: "user".to_string(),
                    content: "hello".to_string(),
                    ..Default::default()
                }],
                false,
            ));

        assert_eq!(
            result.expect("OpenCode Go chat should succeed").text,
            "native opencode works"
        );
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/zen/go/v1/chat/completions");
        assert!(request.headers.contains("user-agent: z-pet/0.1.0"));
        assert_eq!(request.body["model"], "deepseek-v4-flash");
        assert_eq!(request.body["messages"][0]["role"], "user");
        assert_eq!(request.body["messages"][0]["content"], "hello");
        assert_eq!(request.body["stream"], false);
        assert!(request.body.get("input").is_none());
        assert!(request.body.get("tools").is_none());
        assert!(request.body.get("max_tokens").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_chat_completions_chat_sends_image_url_parts() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"看到了"}}]}"#,
                &request_sender,
            );
        });

        let result =
            tauri::async_runtime::block_on(complete_openai_chat_completions_text_chat_at_base_url(
                "test-key".to_string(),
                "vision-model".to_string(),
                base_url,
                vec![test_image_chat_message()],
                false,
            ))
            .expect("OpenAI chat completions image request should succeed");

        assert_eq!(result.text, "看到了");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(
            request.body["messages"][0]["content"][0],
            serde_json::json!({
                "type": "text",
                "text": "看看这张图",
            })
        );
        assert_eq!(
            request.body["messages"][0]["content"][1],
            serde_json::json!({
                "type": "image_url",
                "image_url": {
                    "url": TEST_IMAGE_DATA_URL,
                },
            })
        );
        assert!(request.body.get("input").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn opencode_go_chat_extracts_pet_action_tool_calls_from_chat_completions() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/zen/go/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"可以呀","tool_calls":[{"id":"call-1","type":"function","function":{"name":"suggest_pet_action","arguments":"{\"actionToken\":\"expression\",\"emotion\":\"happy\",\"intensity\":\"medium\",\"fallbackEmotion\":\"happy\",\"confidence\":0.9,\"tool_call_id\":\"provider-call-1\"}"}}]}}]}"#,
                &request_sender,
            );
        });

        let result =
            tauri::async_runtime::block_on(complete_openai_chat_completions_text_chat_at_base_url(
                "test-key".to_string(),
                "deepseek-v4-flash".to_string(),
                base_url.clone(),
                vec![AiTextOnlyChatMessage {
                    role: "user".to_string(),
                    content: "播放动作".to_string(),
                    ..Default::default()
                }],
                true,
            ))
            .expect("OpenCode Go tool call response should succeed");

        assert_eq!(result.text, "可以呀");
        assert_eq!(result.pet_action_suggestions.len(), 1);
        assert_eq!(
            result.pet_action_suggestions[0].action_token,
            Some("expression".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].emotion,
            Some("happy".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].intensity,
            Some("medium".to_string())
        );
        assert_eq!(
            result.pet_action_suggestions[0].fallback_emotion,
            Some("happy".to_string())
        );
        assert_eq!(result.pet_action_suggestions[0].confidence, Some(0.9));
        assert!(!serde_json::to_string(&result)
            .expect("result should serialize")
            .contains("tool_call_id"));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(
            request.body["tools"][0]["function"]["name"],
            "suggest_pet_action"
        );
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_chat_completions_retries_without_tools_when_endpoint_rejects_tool_parameters() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                400,
                "{\"error\":\"unsupported parameter: tools\"}",
                &request_sender,
            );
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"fallback without tools works"}}]}"#,
                &request_sender,
            );
        });

        let result =
            tauri::async_runtime::block_on(complete_openai_chat_completions_text_chat_at_base_url(
                "test-key".to_string(),
                "local-model".to_string(),
                base_url,
                vec![AiTextOnlyChatMessage {
                    role: "user".to_string(),
                    content: "hello".to_string(),
                    ..Default::default()
                }],
                true,
            ))
            .expect("chat-completions request should retry without tools");

        assert_eq!(result.text, "fallback without tools works");
        assert!(result.pet_action_suggestions.is_empty());
        let first_request = request_receiver
            .recv()
            .expect("first request should be captured");
        let second_request = request_receiver
            .recv()
            .expect("second request should be captured");
        assert_eq!(first_request.path, "/v1/chat/completions");
        assert_eq!(
            first_request.body["tools"][0]["function"]["name"],
            "suggest_pet_action"
        );
        assert_eq!(second_request.path, "/v1/chat/completions");
        assert!(second_request.body.get("tools").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn opencode_go_chat_falls_back_to_reasoning_content_when_text_is_empty() {
        let response: OpenAiChatCompletionsResponse = serde_json::from_str(
            r#"{"choices":[{"message":{"role":"assistant","content":"","reasoning_content":"reasoning only"}}]}"#,
        )
        .expect("fixture should parse");

        assert_eq!(
            extract_openai_chat_completions_text(response),
            "reasoning only"
        );
    }

    #[test]
    fn legacy_opencode_go_connection_test_routes_through_openai_compatible_preset() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!("http://{}/zen/go/v1", listener.local_addr().unwrap());
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
                &request_sender,
            );
        });

        let diagnostic = tauri::async_runtime::block_on(ai_test_connection(
            "opencode-go".to_string(),
            "deepseek-v4-flash".to_string(),
            None,
            None,
            Some(base_url.clone()),
        ))
        .expect("legacy opencode-go input should be accepted");

        assert!(!diagnostic.ok);
        assert_eq!(diagnostic.provider_id, "openai-compatible");

        let diagnostic =
            tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
                "test-key".to_string(),
                "openai-compatible".to_string(),
                "deepseek-v4-flash".to_string(),
                &base_url,
            ));

        assert!(diagnostic.ok);
        assert_eq!(diagnostic.provider_id, "openai-compatible");
        assert_eq!(diagnostic.api_format, "openai-chat-completions");
        assert_eq!(diagnostic.endpoint_kind, "chat-completions");
        assert_eq!(diagnostic.credential_source, "z-pet-local-file");
        assert!(diagnostic
            .base_url
            .as_deref()
            .unwrap_or_default()
            .starts_with("http://127.0.0.1:"));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/zen/go/v1/chat/completions");
        assert_eq!(request.body["model"], "deepseek-v4-flash");
        assert_eq!(request.body["messages"][0]["role"], "user");
        assert_eq!(
            request.body["messages"][0]["content"],
            "z-pet connection test"
        );
        assert_eq!(request.body["stream"], false);
        assert_eq!(request.body["max_tokens"], 16);
        assert!(request.body.get("input").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn local_credential_lookup_falls_back_to_legacy_opencode_go_provider_key() {
        let root = create_test_root();
        let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
        let mut credentials = HashMap::new();
        credentials.insert("opencode-go".to_string(), "test-key".to_string());
        write_local_credentials_file(&path, credentials)
            .expect("legacy credential should be written");

        let credential = ai_get_local_credential_for_ref_from_file(
            &path,
            None,
            "openai-compatible".to_string(),
            Some("opencode-go".to_string()),
        )
        .expect("legacy credential should be read");

        assert_eq!(credential, Some("test-key".to_string()));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn openai_compatible_connection_test_can_use_anthropic_messages_payload() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!("http://{}/zen/go/v1", listener.local_addr().unwrap());
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"content":[{"type":"text","text":"ok"}]}"#,
                &request_sender,
            );
        });

        let diagnostic = tauri::async_runtime::block_on(test_anthropic_messages_connection(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "minimax-m2.7".to_string(),
            Some(base_url),
        ));

        assert!(diagnostic.ok);
        assert_eq!(diagnostic.provider_id, "openai-compatible");
        assert_eq!(diagnostic.api_format, "anthropic-messages");
        assert_eq!(diagnostic.endpoint_kind, "messages");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/zen/go/v1/messages");
        assert_eq!(request.body["model"], "minimax-m2.7");
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_connection_test_can_use_chat_completions_payload() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
                &request_sender,
            );
        });

        let diagnostic =
            tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
                "test-key".to_string(),
                "openai-compatible".to_string(),
                "local-model".to_string(),
                &base_url,
            ));

        assert!(diagnostic.ok);
        assert_eq!(diagnostic.provider_id, "openai-compatible");
        assert_eq!(diagnostic.api_format, "openai-chat-completions");
        assert_eq!(diagnostic.endpoint_kind, "chat-completions");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/chat/completions");
        assert_eq!(request.body["model"], "local-model");
        assert_eq!(
            request.body["messages"][0]["content"],
            "z-pet connection test"
        );
        assert!(request.body.get("input").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_chat_completions_connection_test_rejects_html_success_page() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                "<!doctype html><html><body>not an API response</body></html>",
                &request_sender,
            );
        });

        let diagnostic =
            tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
                "test-key".to_string(),
                "openai-compatible".to_string(),
                "local-model".to_string(),
                &base_url,
            ));

        assert!(!diagnostic.ok);
        assert_eq!(diagnostic.status_code, Some(200));
        assert_eq!(
            diagnostic.error_kind,
            Some("provider-unavailable".to_string())
        );
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/chat/completions");
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_connection_test_strips_copied_chat_completions_endpoint() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1/chat/completions",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
                &request_sender,
            );
        });

        let diagnostic =
            tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
                "test-key".to_string(),
                "openai-compatible".to_string(),
                "local-model".to_string(),
                &base_url,
            ));

        assert!(diagnostic.ok);
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/chat/completions");
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_compatible_connection_test_uses_minimal_responses_payload() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(&listener, 200, "{\"output_text\":\"ok\"}", &request_sender);
        });

        let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "custom-model".to_string(),
            Some(base_url),
        ));

        assert!(diagnostic.ok);
        assert_eq!(diagnostic.api_format, "openai-responses");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/responses");
        assert!(request.headers.contains("user-agent: z-pet/0.1.0"));
        assert_eq!(request.body["model"], "custom-model");
        assert_eq!(
            request.body["instructions"],
            "You are a z-pet connection test responder."
        );
        assert_eq!(request.body["input"][0]["role"], "user");
        assert_eq!(request.body["input"][0]["content"], "z-pet connection test");
        assert_eq!(request.body["store"], false);
        assert_eq!(request.body["stream"], false);
        assert!(request.body.get("reasoning").is_none());
        assert!(request.body.get("messages").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn anthropic_messages_connection_test_uses_minimal_messages_payload() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"content":[{"type":"text","text":"ok"}]}"#,
                &request_sender,
            );
        });

        let diagnostic = tauri::async_runtime::block_on(test_anthropic_messages_connection(
            "test-key".to_string(),
            "anthropic".to_string(),
            "claude-sonnet-4-5".to_string(),
            Some(base_url),
        ));

        assert!(diagnostic.ok);
        assert_eq!(diagnostic.provider_id, "anthropic");
        assert_eq!(diagnostic.api_format, "anthropic-messages");
        assert_eq!(diagnostic.endpoint_kind, "messages");
        assert_eq!(diagnostic.credential_source, "z-pet-local-file");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/messages");
        assert!(request.headers.contains("x-api-key: test-key"));
        assert!(request.headers.contains("anthropic-version: 2023-06-01"));
        assert_eq!(request.body["model"], "claude-sonnet-4-5");
        assert_eq!(request.body["messages"][0]["role"], "user");
        assert_eq!(
            request.body["messages"][0]["content"][0],
            serde_json::json!({
                "type": "text",
                "text": "z-pet connection test",
            })
        );
        assert_eq!(request.body["stream"], false);
        assert_eq!(request.body["max_tokens"], 16);
        assert!(request.body.get("tools").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn gemini_generate_content_chat_uses_contents_system_instruction_tools_and_collects_stream_events(
    ) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1beta",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                "data: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"你\"}]}}]}\n\ndata: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"好\"}]}}]}\n\n",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_gemini_generate_content_text_chat(
            "test-key".to_string(),
            "gemini-2.5-flash".to_string(),
            Some(base_url),
            vec![
                AiTextOnlyChatMessage {
                    role: "system".to_string(),
                    content: "你是桌宠小助手".to_string(),
                    ..Default::default()
                },
                AiTextOnlyChatMessage {
                    role: "user".to_string(),
                    content: "hello".to_string(),
                    ..Default::default()
                },
            ],
            false,
        ))
        .expect("Gemini stream text should succeed");

        assert_eq!(result.text, "你好");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(
            request.path,
            "/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse"
        );
        assert!(request.headers.contains("x-goog-api-key: test-key"));
        assert_eq!(
            request.body["systemInstruction"]["parts"][0]["text"],
            "你是桌宠小助手"
        );
        assert_eq!(request.body["contents"][0]["role"], "user");
        assert_eq!(request.body["contents"][0]["parts"][0]["text"], "hello");
        assert_eq!(request.body["generationConfig"]["maxOutputTokens"], 1024);
        assert!(request.body.get("tools").is_none());
        assert!(request.body.get("messages").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn gemini_generate_content_chat_sends_inline_image_data() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1beta",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"candidates":[{"content":{"role":"model","parts":[{"text":"看到了"}]}}]}"#,
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_gemini_generate_content_text_chat(
            "test-key".to_string(),
            "gemini-2.5-flash".to_string(),
            Some(base_url),
            vec![test_image_chat_message()],
            false,
        ))
        .expect("Gemini image request should succeed");

        assert_eq!(result.text, "看到了");
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(
            request.body["contents"][0]["parts"][0],
            serde_json::json!({
                "text": "看看这张图",
            })
        );
        assert_eq!(
            request.body["contents"][0]["parts"][1],
            serde_json::json!({
                "inlineData": {
                    "mimeType": "image/png",
                    "data": "c2tldGNo",
                },
            })
        );
        server.join().expect("test server should finish");
    }

    #[test]
    fn gemini_generate_content_extracts_function_call_without_raw_provider_payload() {
        let body = r#"data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"suggest_pet_action","args":{"actionToken":"expression","emotion":"happy","confidence":0.9,"providerCallId":"raw-call-1"}}}]}}]}"#;

        let suggestions = extract_gemini_pet_action_suggestions(body);

        assert_eq!(suggestions.len(), 1);
        assert_eq!(suggestions[0].action_token, Some("expression".to_string()));
        assert_eq!(suggestions[0].emotion, Some("happy".to_string()));
        assert_eq!(suggestions[0].confidence, Some(0.9));
        assert!(!serde_json::to_string(&suggestions)
            .expect("suggestions should serialize")
            .contains("raw-call-1"));
    }

    #[test]
    fn gemini_generate_content_retries_without_tools_when_endpoint_rejects_function_declarations() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1beta",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                400,
                "{\"error\":\"function calling is not supported\"}",
                &request_sender,
            );
            respond_to_chat_request(
                &listener,
                200,
                "{\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"fallback without tools works\"}]}}]}",
                &request_sender,
            );
        });

        let result = tauri::async_runtime::block_on(complete_gemini_generate_content_text_chat(
            "test-key".to_string(),
            "gemini-2.5-flash".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            }],
            true,
        ))
        .expect("Gemini request should retry without tools");

        assert_eq!(result.text, "fallback without tools works");
        assert!(result.pet_action_suggestions.is_empty());
        let first_request = request_receiver
            .recv()
            .expect("first request should be captured");
        let second_request = request_receiver
            .recv()
            .expect("second request should be captured");
        assert_eq!(
            first_request.body["tools"][0]["functionDeclarations"][0]["name"],
            "suggest_pet_action"
        );
        assert!(second_request.body.get("tools").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn gemini_generate_content_connection_test_uses_minimal_payload() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1beta",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"candidates":[{"content":{"role":"model","parts":[{"text":"ok"}]}}]}"#,
                &request_sender,
            );
        });

        let diagnostic = tauri::async_runtime::block_on(test_gemini_generate_content_connection(
            "test-key".to_string(),
            "gemini".to_string(),
            "gemini-2.5-flash".to_string(),
            Some(base_url),
        ));

        assert!(diagnostic.ok);
        assert_eq!(diagnostic.provider_id, "gemini");
        assert_eq!(diagnostic.api_format, "gemini-generate-content");
        assert_eq!(diagnostic.endpoint_kind, "generate-content");
        assert_eq!(diagnostic.credential_source, "z-pet-local-file");
        assert!(diagnostic
            .base_url
            .as_deref()
            .unwrap_or_default()
            .starts_with("http://127.0.0.1:"));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(
            request.path,
            "/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse"
        );
        assert!(request.headers.contains("x-goog-api-key: test-key"));
        assert_eq!(request.body["contents"][0]["role"], "user");
        assert_eq!(
            request.body["contents"][0]["parts"][0]["text"],
            "z-pet connection test"
        );
        assert_eq!(request.body["generationConfig"]["maxOutputTokens"], 16);
        assert!(request.body.get("tools").is_none());
        server.join().expect("test server should finish");
    }

    #[test]
    fn openai_responses_stream_completion_detects_completed_and_done_markers() {
        assert!(is_openai_responses_stream_complete(
            "event: response.completed\ndata: {\"type\":\"response.completed\"}\n\n"
        ));
        assert!(is_openai_responses_stream_complete("data: [DONE]\n\n"));
        assert!(!is_openai_responses_stream_complete(
            "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"你\"}\n\n"
        ));
    }

    #[test]
    fn openai_compatible_connection_test_reports_unavailable_model_without_blaming_credentials() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!(
            "http://{}/v1",
            listener
                .local_addr()
                .expect("test server address should resolve")
        );
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                403,
                "{\"error\":\"该模型暂未开放\"}",
                &request_sender,
            );
        });

        let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "custom-model".to_string(),
            Some(base_url),
        ));

        assert!(!diagnostic.ok);
        assert_eq!(diagnostic.status_code, Some(403));
        assert_eq!(diagnostic.error_kind, Some("model-unavailable".to_string()));
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(request.path, "/v1/responses");
        server.join().expect("test server should finish");
    }

    struct CapturedRequest {
        path: String,
        headers: String,
        body: Value,
    }

    fn respond_to_chat_request(
        listener: &TcpListener,
        status: u16,
        body: &str,
        request_sender: &mpsc::Sender<CapturedRequest>,
    ) {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let request = read_http_request(&mut stream);
        let request_json: Value =
            serde_json::from_str(&request.body).expect("request should be JSON");
        request_sender
            .send(CapturedRequest {
                path: request.path,
                headers: request.headers,
                body: request_json,
            })
            .expect("request should send to test");
        let status_text = if status == 200 { "OK" } else { "Not Found" };
        let response = format!(
            "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            status,
            status_text,
            body.len(),
            body
        );
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    }

    fn respond_to_get_request(
        listener: &TcpListener,
        status: u16,
        body: &str,
        request_sender: &mpsc::Sender<CapturedRequest>,
    ) {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let request = read_http_request_without_body(&mut stream);
        request_sender
            .send(CapturedRequest {
                path: request.path,
                headers: request.headers,
                body: Value::Null,
            })
            .expect("request should send to test");
        let status_text = if status == 200 { "OK" } else { "Not Found" };
        let response = format!(
            "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            status,
            status_text,
            body.len(),
            body
        );
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    }

    struct RawHttpRequest {
        path: String,
        headers: String,
        body: String,
    }

    fn read_http_request(stream: &mut TcpStream) -> RawHttpRequest {
        let mut buffer = Vec::new();
        let mut chunk = [0_u8; 1024];

        loop {
            let bytes_read = stream.read(&mut chunk).expect("request should be readable");
            if bytes_read == 0 {
                break;
            }
            buffer.extend_from_slice(&chunk[..bytes_read]);

            if let Some(header_end) = find_header_end(&buffer) {
                let headers = String::from_utf8_lossy(&buffer[..header_end]).to_string();
                let path = headers
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .expect("request path should exist")
                    .to_string();
                let content_length = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .or_else(|| {
                        headers
                            .lines()
                            .find_map(|line| line.strip_prefix("Content-Length: "))
                    })
                    .and_then(|value| value.trim().parse::<usize>().ok())
                    .expect("request should include content-length");
                let body_start = header_end + 4;
                while buffer.len() < body_start + content_length {
                    let bytes_read = stream.read(&mut chunk).expect("body should be readable");
                    if bytes_read == 0 {
                        break;
                    }
                    buffer.extend_from_slice(&chunk[..bytes_read]);
                }
                return RawHttpRequest {
                    path,
                    headers: headers.to_ascii_lowercase(),
                    body: String::from_utf8(
                        buffer[body_start..body_start + content_length].to_vec(),
                    )
                    .expect("body should be utf8"),
                };
            }
        }

        panic!("request was not found")
    }

    fn read_http_request_without_body(stream: &mut TcpStream) -> RawHttpRequest {
        let mut buffer = Vec::new();
        let mut chunk = [0_u8; 1024];

        loop {
            let bytes_read = stream.read(&mut chunk).expect("request should be readable");
            if bytes_read == 0 {
                break;
            }
            buffer.extend_from_slice(&chunk[..bytes_read]);

            if let Some(header_end) = find_header_end(&buffer) {
                let headers = String::from_utf8_lossy(&buffer[..header_end]).to_string();
                let path = headers
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .expect("request path should exist")
                    .to_string();

                return RawHttpRequest {
                    path,
                    headers: headers.to_ascii_lowercase(),
                    body: String::new(),
                };
            }
        }

        panic!("request was not found")
    }

    fn find_header_end(buffer: &[u8]) -> Option<usize> {
        buffer.windows(4).position(|window| window == b"\r\n\r\n")
    }
}
