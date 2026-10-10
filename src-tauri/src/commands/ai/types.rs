use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

pub(crate) const AI_LOCAL_CREDENTIALS_DIRECTORY: &str = ".zpet";
pub(crate) const AI_LOCAL_CREDENTIALS_FILE: &str = "credentials.json";
pub(crate) const AI_LOCAL_CREDENTIALS_TEMP_FILE: &str = "credentials.json.tmp";
pub(crate) const MAX_AI_LOCAL_CREDENTIALS_FILE_BYTES: u64 = 64 * 1024;
pub(crate) const AI_HTTP_USER_AGENT: &str = "z-pet/0.1.0";
pub(crate) const AI_PROVIDER_IDS: [&str; 6] = [
    "openai",
    "anthropic",
    "gemini",
    "openrouter",
    "openai-compatible",
    "opencode-go",
];
pub(crate) const AI_CONNECTION_TEST_TIMEOUT: Duration = Duration::from_secs(10);
pub(crate) const OPENCODE_GO_BASE_URL: &str = "https://opencode.ai/zen/go/v1";
pub(crate) const OPENCODE_GO_SESSION: &str = "z-pet";
pub(crate) const ANTHROPIC_MESSAGES_BASE_URL: &str = "https://api.anthropic.com/v1";
pub(crate) const ANTHROPIC_VERSION: &str = "2023-06-01";
pub(crate) const GEMINI_GENERATE_CONTENT_BASE_URL: &str =
    "https://generativelanguage.googleapis.com/v1beta";
pub(crate) const AI_CHAT_IMAGE_ATTACHMENT_MAX_COUNT: usize = 4;
pub(crate) const AI_CHAT_IMAGE_ATTACHMENT_MAX_BYTES: u64 = 5 * 1024 * 1024;
pub(crate) const PET_ACTION_TOOL_ACTION_TOKENS: &[&str] = &[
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

pub(crate) fn is_ai_credential_required(credential_policy: Option<&str>) -> bool {
    !matches!(credential_policy, Some("none" | "optional"))
}

#[derive(Clone, Default, Deserialize, Serialize)]
pub(crate) struct AiTextOnlyChatMessage {
    pub(crate) role: String,
    #[serde(default)]
    pub(crate) content: String,
    #[serde(default)]
    pub(crate) parts: Vec<AiChatMessagePart>,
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
pub(crate) struct OpenAiResponsesRequest {
    pub(crate) model: String,
    pub(crate) instructions: String,
    pub(crate) input: Vec<OpenAiMessage>,
    pub(crate) reasoning: OpenAiResponsesReasoning,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) tools: Option<Vec<OpenAiResponsesTool>>,
    pub(crate) store: bool,
    pub(crate) stream: bool,
}

#[derive(Serialize)]
pub(crate) struct OpenAiResponsesTool {
    #[serde(rename = "type")]
    pub(crate) tool_type: String,
    pub(crate) name: String,
    pub(crate) description: String,
    pub(crate) parameters: Value,
}

#[derive(Serialize)]
pub(crate) struct OpenAiConnectionTestResponsesRequest {
    pub(crate) model: String,
    pub(crate) instructions: String,
    pub(crate) input: Vec<OpenAiMessage>,
    pub(crate) max_output_tokens: u16,
    pub(crate) store: bool,
    pub(crate) stream: bool,
}

#[derive(Serialize)]
pub(crate) struct OpenAiChatCompletionsRequest {
    pub(crate) model: String,
    pub(crate) messages: Vec<OpenAiMessage>,
    pub(crate) stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) tools: Option<Vec<OpenAiChatCompletionsTool>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) max_tokens: Option<u16>,
}

#[derive(Serialize)]
pub(crate) struct OpenAiChatCompletionsTool {
    #[serde(rename = "type")]
    pub(crate) tool_type: String,
    pub(crate) function: OpenAiChatCompletionsFunctionTool,
}

#[derive(Serialize)]
pub(crate) struct AnthropicMessagesRequest {
    pub(crate) model: String,
    pub(crate) messages: Vec<AnthropicMessage>,
    pub(crate) max_tokens: u16,
    pub(crate) stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) system: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) tools: Option<Vec<AnthropicTool>>,
}

#[derive(Clone, Serialize)]
pub(crate) struct AnthropicMessage {
    pub(crate) role: String,
    pub(crate) content: Vec<AnthropicContentPart>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub(crate) enum AnthropicContentPart {
    Text { text: String },
    Image { source: AnthropicImageSource },
}

#[derive(Clone, Serialize)]
pub(crate) struct AnthropicImageSource {
    #[serde(rename = "type")]
    pub(crate) source_type: String,
    pub(crate) media_type: String,
    pub(crate) data: String,
}

#[derive(Clone, Serialize)]
pub(crate) struct OpenAiMessage {
    pub(crate) role: String,
    pub(crate) content: Value,
}

#[derive(Serialize)]
pub(crate) struct AnthropicTool {
    pub(crate) name: String,
    pub(crate) description: String,
    pub(crate) input_schema: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GeminiGenerateContentRequest {
    pub(crate) contents: Vec<GeminiContent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) system_instruction: Option<GeminiContent>,
    pub(crate) generation_config: GeminiGenerationConfig,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) tools: Option<Vec<GeminiTool>>,
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct GeminiContent {
    pub(crate) role: String,
    pub(crate) parts: Vec<GeminiPart>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GeminiPart {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) function_call: Option<GeminiFunctionCall>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) inline_data: Option<GeminiInlineData>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GeminiInlineData {
    pub(crate) mime_type: String,
    pub(crate) data: String,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct GeminiFunctionCall {
    pub(crate) name: Option<String>,
    pub(crate) args: Option<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GeminiGenerationConfig {
    pub(crate) max_output_tokens: u16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GeminiTool {
    pub(crate) function_declarations: Vec<GeminiFunctionDeclaration>,
}

#[derive(Serialize)]
pub(crate) struct GeminiFunctionDeclaration {
    pub(crate) name: String,
    pub(crate) description: String,
    pub(crate) parameters: Value,
}

#[derive(Serialize)]
pub(crate) struct OpenAiChatCompletionsFunctionTool {
    pub(crate) name: String,
    pub(crate) description: String,
    pub(crate) parameters: Value,
}

#[derive(Serialize)]
pub(crate) struct OpenAiResponsesReasoning {
    pub(crate) effort: String,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiResponsesResponse {
    pub(crate) output_text: Option<String>,
    pub(crate) output: Option<Vec<OpenAiResponsesOutputItem>>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiConnectionTestResponsesResponse {
    pub(crate) status: Option<String>,
    pub(crate) incomplete_details: Option<OpenAiResponsesIncompleteDetails>,
    pub(crate) error: Option<Value>,
    pub(crate) output_text: Option<String>,
    pub(crate) output: Option<Vec<OpenAiConnectionTestResponsesOutputItem>>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiResponsesIncompleteDetails {
    pub(crate) reason: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiConnectionTestResponsesOutputItem {
    #[serde(rename = "type")]
    pub(crate) item_type: Option<String>,
    pub(crate) role: Option<String>,
    pub(crate) content: Option<Vec<OpenAiConnectionTestResponsesContentPart>>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiConnectionTestResponsesContentPart {
    #[serde(rename = "type")]
    pub(crate) part_type: Option<String>,
    pub(crate) text: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiResponsesOutputItem {
    pub(crate) content: Option<Vec<OpenAiResponsesContentPart>>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiResponsesContentPart {
    pub(crate) text: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiChatCompletionsResponse {
    pub(crate) choices: Vec<OpenAiChatCompletionChoice>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiChatCompletionChoice {
    pub(crate) message: OpenAiChatCompletionMessage,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiChatCompletionMessage {
    pub(crate) content: Option<String>,
    pub(crate) reasoning_content: Option<String>,
    pub(crate) tool_calls: Option<Vec<OpenAiChatCompletionToolCall>>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiChatCompletionToolCall {
    pub(crate) function: Option<OpenAiChatCompletionFunctionCall>,
}

#[derive(Deserialize)]
pub(crate) struct OpenAiChatCompletionFunctionCall {
    pub(crate) name: Option<String>,
    pub(crate) arguments: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct AnthropicMessagesResponse {
    pub(crate) content: Vec<AnthropicContentBlock>,
}

#[derive(Deserialize)]
pub(crate) struct AnthropicContentBlock {
    #[serde(rename = "type")]
    pub(crate) block_type: String,
    pub(crate) text: Option<String>,
    pub(crate) name: Option<String>,
    pub(crate) input: Option<Value>,
}

#[derive(Deserialize)]
pub(crate) struct GeminiGenerateContentResponse {
    pub(crate) candidates: Option<Vec<GeminiCandidate>>,
}

#[derive(Deserialize)]
pub(crate) struct GeminiCandidate {
    pub(crate) content: Option<GeminiContent>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenAiCompatibleChatResult {
    pub(crate) text: String,
    pub(crate) pet_action_suggestions: Vec<OpenAiPetActionSuggestion>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenAiPetActionSuggestion {
    pub(crate) action_token: Option<String>,
    pub(crate) emotion: Option<String>,
    pub(crate) intensity: Option<String>,
    pub(crate) duration_hint_ms: Option<u64>,
    pub(crate) interrupt_policy: Option<String>,
    pub(crate) fallback_emotion: Option<String>,
    pub(crate) confidence: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiConnectionDiagnostic {
    pub(crate) ok: bool,
    pub(crate) provider_id: String,
    pub(crate) model_id: String,
    pub(crate) base_url: Option<String>,
    pub(crate) api_format: String,
    pub(crate) endpoint_kind: String,
    pub(crate) credential_source: String,
    pub(crate) status_code: Option<u16>,
    pub(crate) error_kind: Option<String>,
}

#[derive(Clone, Debug)]
pub(crate) struct AiNativeChatError {
    pub(crate) kind: String,
    pub(crate) status_code: Option<u16>,
    pub(crate) failure_stage: String,
}

impl AiNativeChatError {
    pub(crate) fn new(kind: impl Into<String>) -> Self {
        Self {
            kind: kind.into(),
            status_code: None,
            failure_stage: "chat-request".to_string(),
        }
    }

    pub(crate) fn with_status(kind: impl Into<String>, status_code: u16) -> Self {
        Self {
            kind: kind.into(),
            status_code: Some(status_code),
            failure_stage: "chat-request".to_string(),
        }
    }

    pub(crate) fn with_stage(kind: impl Into<String>, failure_stage: impl Into<String>) -> Self {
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) request_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) cause_code: Option<String>,
    pub(crate) provider_id: String,
    pub(crate) model_id: String,
    pub(crate) api_format: Option<String>,
    pub(crate) endpoint_kind: Option<String>,
    pub(crate) base_url_origin: Option<String>,
    pub(crate) credential_source: Option<String>,
    pub(crate) status_code: Option<u16>,
    pub(crate) error_kind: String,
    pub(crate) failure_stage: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiChatCommandError {
    pub(crate) kind: String,
    pub(crate) source: String,
    pub(crate) diagnostic_summary: AiChatFailureDiagnosticSummary,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiDiscoveredModel {
    pub(crate) id: String,
    pub(crate) display_name: Option<String>,
    pub(crate) source: String,
    pub(crate) context_window_tokens: Option<u64>,
    pub(crate) max_output_tokens: Option<u64>,
    pub(crate) supports_tool_calls: Option<bool>,
    pub(crate) supports_vision: Option<bool>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub(crate) enum AiModelDiscoveryConfig {
    /// ZP-2026-0093：前端与持久化设置的 wire tag 是 `openai-models`
    /// （`AiModelDiscoveryConfig` TS 类型）；kebab-case 推导会把
    /// `OpenAiModels` 拆成 `open-ai-models`，导致真实 IPC 调用被
    /// 反序列化拒绝。显式 rename 对齐前端，alias 兼容旧拼写。
    #[serde(rename = "openai-models", alias = "open-ai-models")]
    OpenAiModels { path: Option<String> },
    OpenrouterModels,
    None { reason: Option<String> },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiModelDiscoveryResult {
    pub(crate) ok: bool,
    pub(crate) provider_id: String,
    pub(crate) base_url: Option<String>,
    pub(crate) api_format: String,
    pub(crate) endpoint_path: Option<String>,
    pub(crate) models: Vec<AiDiscoveredModel>,
    pub(crate) last_seen_at: Option<String>,
    pub(crate) status_code: Option<u16>,
    pub(crate) error_kind: Option<String>,
}
