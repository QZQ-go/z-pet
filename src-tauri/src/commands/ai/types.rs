use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

/// 凭据目录与文件名的事实源是 `profile`；这里只为 fixture 测试保留旧别名。
#[cfg(test)]
pub(crate) use crate::profile::CREDENTIALS_FILE_NAME as AI_LOCAL_CREDENTIALS_FILE;
#[cfg(test)]
pub(crate) use crate::profile::PROFILE_DIR_NAME as AI_LOCAL_CREDENTIALS_DIRECTORY;
/// 凭据文件的原子写入临时文件：同目录、原文件名加 `.tmp`。
pub(crate) const AI_LOCAL_CREDENTIALS_TEMP_SUFFIX: &str = ".tmp";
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
pub(crate) const OPENCODE_GO_BASE_URL: &str = "https://opencode.ai/inference/go/openai/v1";
pub(crate) const OPENCODE_GO_SESSION: &str = "z-pet";
pub(crate) const ANTHROPIC_MESSAGES_BASE_URL: &str = "https://api.anthropic.com/v1";
pub(crate) const GEMINI_GENERATE_CONTENT_BASE_URL: &str =
    "https://generativelanguage.googleapis.com/v1beta";
pub(crate) const AI_CHAT_IMAGE_ATTACHMENT_MAX_COUNT: usize = 4;
pub(crate) const AI_CHAT_IMAGE_ATTACHMENT_MAX_BYTES: u64 = 5 * 1024 * 1024;
pub(crate) const PET_ACTION_TOOL_ACTION_TOKENS: &[&str] = &[
    "feedback-head-pat",
    "feedback-shy",
    "free-activity",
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

#[derive(Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct AiModelRequestOptions {
    #[serde(skip)]
    pub(super) pi_session_id: Option<String>,
    #[serde(rename = "modelContextWindow")]
    pub(super) context_window: Option<u32>,
    #[serde(rename = "modelMaxOutputTokens")]
    pub(super) max_output_tokens: Option<u32>,
    pub(super) reasoning: Option<String>,
    pub(super) reasoning_budget: Option<u32>,
    pub(super) reasoning_toggle: Option<bool>,
    pub(super) reasoning_catalog_selection: bool,
    pub(super) reasoning_profile: Option<Value>,
    // Host-assigned only (ZP-2026-0195.4); never accepted from a WebView.
    #[serde(skip)]
    pub(super) session: Option<super::pi_transport::PiSessionBinding>,
    #[serde(skip)]
    pub(super) desktop_observation: Option<String>,
    #[serde(skip)]
    pub(super) touch_reply: bool,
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
    OpenAiModels {
        path: Option<String>,
    },
    OpenrouterModels,
    None {
        reason: Option<String>,
    },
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
