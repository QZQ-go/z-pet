use super::chat_diagnostics;
use super::messages::{ai_chat_message_parts, ai_chat_message_text_content};
use super::routing::normalize_openai_compatible_base_url;
use super::types::{
    AiChatMessagePart, AiModelRequestOptions, AiNativeChatError, AiTextOnlyChatMessage,
    OpenAiCompatibleChatResult,
};
use serde_json::{json, Value};
use std::time::Duration;

mod operations;
mod protocol;
mod stream;
mod tool_protocol;

pub(crate) use operations::prepare_session_fork;
pub(super) use operations::{auth_status, model_catalog, probe};
pub(super) use protocol::{SessionCommit, StreamItem};
pub(super) use stream::TextStream;
use stream::start_observed_stream;

// v9 adds optional model context and output limits to the worker request.
// v10 adds reasoning intensity. v11 expands the bounded reasoning levels and
// adds manual mappings, toggle and budget. v12 carries the host-assigned Pi
// session identity. v13 lets the session binding mark the suite's main chat
// (`companion`), which the worker compacts by capacity instead of by model
// window (ZP-2026-0226). Native, worker and runtime manifest must move
// together (`ops/pi/protocol-versions.mjs`).
// v14 adds ephemeral main-chat observations and strict tool-free touch replies.
pub(in crate::commands) const WORKER_PROTOCOL_VERSION: u8 = 14;
pub(super) const MAX_REQUEST_BYTES: usize = 512 * 1024;
pub(super) const MAX_REQUEST_MESSAGES: usize = 128;
const MAX_WORK_CALLS: usize = 64;

pub(super) fn selected(provider: &str, model: &str, format: &str, base: Option<&str>) -> bool {
    super::pi_runtime::enabled() && supports_route(provider, model, format, base)
}

pub(super) fn supports_request(
    provider: &str,
    format: &str,
    tools: bool,
    messages: &[AiTextOnlyChatMessage],
) -> bool {
    // ZP-2026-0158 D: image turns join assistant tasks on image-capable
    // routes. The projection keeps attachment identity, budgets and
    // diagnostics elision (see request_with_route), so this gate only
    // mirrors the route capability instead of rejecting images outright.
    if tools {
        return false;
    }
    let has_images = messages.iter().any(|message| {
        message
            .parts
            .iter()
            .any(|part| matches!(part, AiChatMessagePart::Image { .. }))
    });
    !has_images || supports_image_route(provider, format)
}

/// ZP-2026-0129 default switch: every supported wire format may carry image
/// parts. The worker maps provider-neutral image parts onto each protocol
/// (anthropic base64 blocks, openai image_url / input_image, gemini
/// inlineData), so no preset family keeps a private image transport.
pub(super) fn supports_image_route(_provider: &str, _format: &str) -> bool {
    true
}

pub(super) fn supports_chat_request(
    provider: &str,
    format: &str,
    tools: bool,
    messages: &[AiTextOnlyChatMessage],
) -> bool {
    if tools {
        return false;
    }
    let has_images = messages.iter().any(|message| {
        message
            .parts
            .iter()
            .any(|part| matches!(part, AiChatMessagePart::Image { .. }))
    });
    !has_images || supports_image_route(provider, format)
}

pub(super) fn supports_route(
    provider: &str,
    model: &str,
    format: &str,
    base: Option<&str>,
) -> bool {
    // The openai-compatible connection accepts every wire format, including
    // the single-model A/G protocol overrides. The branded presets stay on
    // their own protocol family so a preset never silently changes protocol.
    let provider_format_supported = match (provider, format) {
        (
            "openai-compatible",
            "openai-chat-completions"
            | "openai-responses"
            | "anthropic-messages"
            | "gemini-generate-content",
        ) => true,
        ("openai" | "openrouter", "openai-chat-completions" | "openai-responses") => true,
        ("anthropic", "anthropic-messages") => true,
        ("gemini", "gemini-generate-content") => true,
        _ => false,
    };
    // The Anthropic / Gemini official profiles have implicit default roots, so
    // an absent base URL still resolves. OpenAI-family roots stay explicit:
    // that includes the single-model A/G overrides on an openai-compatible
    // connection, which always carry a user-provided compatible root.
    let base_supported = if matches!(provider, "anthropic" | "gemini") {
        normalized_pi_route_base_url(provider, format, base)
            .and_then(|base| reqwest::Url::parse(&base).ok())
            .is_some_and(|url| valid_pi_route_url(&url))
    } else {
        normalize_openai_compatible_base_url(base.map(str::to_string))
            .as_deref()
            .and_then(|base| reqwest::Url::parse(base).ok())
            .is_some_and(|url| valid_pi_route_url(&url))
    };
    provider_format_supported && !model.trim().is_empty() && base_supported
}

fn valid_pi_route_url(url: &reqwest::Url) -> bool {
    matches!(url.scheme(), "https" | "http")
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
}

/// Normalize a route base URL for the Pi worker. OpenAI-family roots keep the
/// explicit-only rule; the Anthropic / Gemini official profiles substitute
/// their documented default roots (still in z-pet's saved `/v1`-style form —
/// the worker applies the endpoint-profile conversion before the SDK sees it).
pub(super) fn normalized_pi_route_base_url(
    provider: &str,
    format: &str,
    base: Option<&str>,
) -> Option<String> {
    match (provider, format) {
        ("anthropic", "anthropic-messages") => Some(
            super::routing::normalize_anthropic_messages_base_url(base.map(str::to_string)),
        ),
        ("gemini", "gemini-generate-content") => Some(
            super::routing::normalize_gemini_generate_content_base_url(base.map(str::to_string)),
        ),
        _ => normalize_openai_compatible_base_url(base.map(str::to_string)),
    }
}

pub(super) const FILE_TOOL_NAMES: &[&str] = &[
    "read",
    "write",
    "edit",
    "bash",
    "grep",
    "find",
    "ls",
    "list_directory",
    "search_text",
    "read_text_file",
    "create_text_file",
    "update_text_file",
    // Image tools share the work-tool budget and the file broker's read
    // authorization (ZP-2026-0159). Declared to the worker only when the
    // route's imageTools flag is set.
    "view_image",
    "analyze_image",
];

pub(super) const APP_TOOL_NAMES: &[&str] = crate::commands::assistant::app_tools::APP_TOOL_NAMES;
const PROCESS_TOOL_NAMES: &[&str] = &["exec_start", "write_stdin"];
const IMAGE_MATERIAL_TOOL_NAMES: &[&str] = &["image_import", "image_crop"];
const WEB_FETCH_TOOL_NAME: &str = "web_fetch";
const MAX_APP_CALLS: usize = 16;

/// Tool families admitted for one native request. The worker receives the same
/// capabilities that its replies are checked against.
#[derive(Clone, Copy, Default)]
pub(super) struct TurnToolCapabilities {
    file_tools: bool,
    pet_feedback: bool,
    app_tools: bool,
    image_tools: bool,
    image_analysis: bool,
}

impl TurnToolCapabilities {
    pub(super) fn for_chat_turn(
        owner: &str,
        has_task: bool,
        pet_feedback: bool,
        supports_vision: bool,
        has_analysis_route: bool,
    ) -> Self {
        let companion = matches!(owner, "pet-chat" | "pet-quick-input");
        let file_tools = companion && has_task;
        Self {
            file_tools,
            pet_feedback: companion && pet_feedback,
            app_tools: file_tools,
            image_tools: file_tools && supports_vision,
            image_analysis: file_tools && has_analysis_route,
        }
    }

    pub(super) fn has_app_tools(self) -> bool {
        self.app_tools
    }

    fn allows_daily_tools(self) -> bool {
        self.file_tools && self.app_tools
    }

    fn allows_tool(self, name: &str) -> bool {
        match name {
            "suggest_pet_action" => self.pet_feedback,
            "web_search" => self.file_tools,
            "view_image" => self.image_tools,
            "analyze_image" => self.image_analysis,
            _ if PROCESS_TOOL_NAMES.contains(&name)
                || IMAGE_MATERIAL_TOOL_NAMES.contains(&name)
                || name == WEB_FETCH_TOOL_NAME =>
            {
                self.allows_daily_tools()
            }
            _ if FILE_TOOL_NAMES.contains(&name) => self.file_tools,
            _ => self.app_tools && APP_TOOL_NAMES.contains(&name),
        }
    }

    pub(super) fn names(self) -> Vec<&'static str> {
        FILE_TOOL_NAMES
            .iter()
            .chain(PROCESS_TOOL_NAMES)
            .chain(IMAGE_MATERIAL_TOOL_NAMES)
            .chain(&[WEB_FETCH_TOOL_NAME, "web_search", "suggest_pet_action"])
            .chain(APP_TOOL_NAMES)
            .copied()
            .filter(|name| self.allows_tool(name))
            .collect()
    }
}

fn unavailable() -> AiNativeChatError {
    AiNativeChatError::with_stage("provider-unavailable", "chat-request")
}

/// The Pi session one hosted attempt is dispatched against (ZP-2026-0195.4).
/// The host chooses the branch boundary; the worker alone writes the file.
#[derive(Clone, Debug)]
pub(crate) struct PiSessionBinding {
    pub(crate) directory: std::path::PathBuf,
    /// Known once the first durable entry exists; absent for a new session.
    pub(crate) file: Option<String>,
    pub(crate) cwd: std::path::PathBuf,
    /// Entry the attempt continues from, or `None` for a new root.
    pub(crate) branch_from: Option<String>,
    pub(crate) attempt_id: String,
    pub(crate) submission_id: String,
    pub(crate) message_id: String,
    pub(crate) retry_of: Option<String>,
    /// The suite's main chat (ZP-2026-0226): the worker compacts its history by
    /// capacity instead of by model window. Decided here from the host's binding,
    /// never from dates, titles or window origin.
    pub(crate) companion: bool,
}

impl PiSessionBinding {
    pub(crate) fn validate(&self, pi_session_id: &str) -> Result<(), AiNativeChatError> {
        let invalid = || AiNativeChatError::with_stage("invalid-pi-session", "request-build");
        let record = |id: &str| {
            !id.is_empty()
                && id.len() <= 128
                && id
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"._:-".contains(&byte))
        };
        let entry = |id: &str| {
            (id.len() == 8 || id.len() == 36)
                && id
                    .bytes()
                    .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
        };
        if !self.directory.is_absolute()
            || !self.cwd.is_absolute()
            || self.file.as_ref().is_some_and(|file| {
                file.len() > 240
                    || file
                        .bytes()
                        .any(|byte| byte.is_ascii_control() || matches!(byte, b'/' | b'\\'))
                    || !file.ends_with(&format!("_{pi_session_id}.jsonl"))
            })
            || self.branch_from.as_deref().is_some_and(|id| !entry(id))
            || !record(&self.attempt_id)
            || !record(&self.submission_id)
            || !record(&self.message_id)
            || self.retry_of.as_deref().is_some_and(|id| !record(id))
        {
            return Err(invalid());
        }
        Ok(())
    }

    fn wire(&self, pi_session_id: &str) -> Value {
        let mut wire = json!({
            "dir": self.directory,
            "cwd": self.cwd,
            "id": pi_session_id,
            "branchFrom": self.branch_from,
            "attempt": {
                "attemptId": self.attempt_id,
                "submissionId": self.submission_id,
                "messageId": self.message_id,
                "retryOf": self.retry_of,
            },
        });
        // `file` is absent, not null, until the first durable entry exists.
        if let Some(file) = &self.file {
            wire["file"] = json!(file);
        }
        // `companion` is sent only for the suite's main chat; the worker rejects
        // any value but `true`, and an independent conversation stays unmarked.
        if self.companion {
            wire["companion"] = json!(true);
        }
        wire
    }
}

#[cfg(test)]
fn request(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    file_tools: bool,
    pet_feedback: bool,
    app_tools: bool,
    base: Option<&str>,
    assistant_context: &str,
    service_preset_id: Option<&str>,
) -> Result<Vec<u8>, AiNativeChatError> {
    request_with_policy(
        model,
        key,
        messages,
        tools,
        file_tools,
        pet_feedback,
        app_tools,
        base,
        assistant_context,
        service_preset_id,
        None,
    )
}

#[cfg(test)]
fn request_with_policy(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    file_tools: bool,
    pet_feedback: bool,
    app_tools: bool,
    base: Option<&str>,
    assistant_context: &str,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
) -> Result<Vec<u8>, AiNativeChatError> {
    request_with_route(
        model,
        key,
        messages,
        tools,
        TurnToolCapabilities {
            file_tools,
            pet_feedback,
            app_tools,
            ..Default::default()
        },
        base,
        assistant_context,
        service_preset_id,
        credential_policy,
        "openai-compatible",
        "openai-chat-completions",
        AiModelRequestOptions::default(),
    )
}

#[allow(clippy::too_many_arguments)]
fn request_with_route(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    capabilities: TurnToolCapabilities,
    base: Option<&str>,
    assistant_context: &str,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
    provider_id: &str,
    api_format: &str,
    model_request_options: AiModelRequestOptions,
) -> Result<Vec<u8>, AiNativeChatError> {
    if !supports_route(provider_id, model, api_format, base) {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    let has_images = messages.iter().any(|message| {
        message
            .parts
            .iter()
            .any(|part| matches!(part, AiChatMessagePart::Image { .. }))
    });
    if tools
        || messages.len() > MAX_REQUEST_MESSAGES
        || (has_images && !supports_image_route(provider_id, api_format))
    {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    if has_images {
        // Shared image attachment limits: count, size, metadata and data URL
        // decoding, identical to the native transport's request validation.
        super::messages::validate_ai_chat_image_limits(&messages).map_err(|_| {
            AiNativeChatError::with_stage("unsupported-capability", "request-build")
        })?;
    }
    // Bounded image base64 data is budgeted separately from the 512 KiB text
    // frame; the worker applies the same split when re-validating the request.
    let mut image_data_bytes = 0usize;
    let mut projected_messages = Vec::new();
    for message in messages {
        let message_has_image = message
            .parts
            .iter()
            .any(|part| matches!(part, AiChatMessagePart::Image { .. }));
        let text = ai_chat_message_text_content(&message);
        if !message_has_image {
            if text.is_empty() || !matches!(message.role.as_str(), "system" | "user" | "assistant")
            {
                continue;
            }
            projected_messages.push(json!({"role": message.role, "content": text}));
            continue;
        }
        if message.role != "user" {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        let mut parts = Vec::new();
        for part in ai_chat_message_parts(&message) {
            match part {
                AiChatMessagePart::Text { text } => {
                    let text = text.trim().to_string();
                    if !text.is_empty() {
                        parts.push(json!({"type": "text", "text": text}));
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
                    super::messages::validate_ai_image_part_metadata(
                        &attachment_id,
                        &name,
                        size_bytes,
                    )
                    .map_err(|_| {
                        AiNativeChatError::with_stage("unsupported-capability", "request-build")
                    })?;
                    let data =
                        super::messages::decode_ai_image_data_url(&media_type, data_url.as_ref())
                            .map_err(|_| {
                            AiNativeChatError::with_stage("unsupported-capability", "request-build")
                        })?;
                    image_data_bytes += data.len();
                    parts.push(json!({"type": "image", "mimeType": media_type, "data": data}));
                }
            }
        }
        if !parts.is_empty() {
            projected_messages.push(json!({"role": message.role, "content": text, "parts": parts}));
        }
    }
    let messages = projected_messages;
    if messages.last().and_then(|message| message["role"].as_str()) != Some("user") {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    let Some(base_url) = normalized_pi_route_base_url(provider_id, api_format, base) else {
        return Err(unavailable());
    };
    let mut payload = json!({
        "version": WORKER_PROTOCOL_VERSION,
        "providerId": provider_id,
        "apiFormat": api_format,
        "model": model,
        "baseUrl": base_url,
        "assistantContext": assistant_context,
        "apiKey": key,
        "messages": messages,
        "fileTools": capabilities.file_tools,
        "webSearch": capabilities.file_tools,
        "petFeedback": capabilities.pet_feedback,
        "appTools": capabilities.app_tools,
        "imageTools": capabilities.image_tools,
        "imageAnalysis": capabilities.image_analysis,
        "dailyTools": capabilities.allows_daily_tools(),
    });
    if let Some(service_preset_id) = service_preset_id.filter(|value| !value.trim().is_empty()) {
        payload["servicePresetId"] = json!(service_preset_id);
    }
    if let Some(pi_session_id) = &model_request_options.pi_session_id {
        if pi_session_id.is_empty()
            || pi_session_id.len() > 128
            || !pi_session_id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        {
            return Err(AiNativeChatError::with_stage(
                "invalid-pi-session-id",
                "request-build",
            ));
        }
        payload["piSessionId"] = json!(pi_session_id);
        if let Some(session) = &model_request_options.session {
            session.validate(pi_session_id)?;
            payload["session"] = session.wire(pi_session_id);
        }
    } else if model_request_options.session.is_some() {
        return Err(AiNativeChatError::with_stage(
            "invalid-pi-session-id",
            "request-build",
        ));
    }
    if let Some(context_window) = model_request_options
        .context_window
        .filter(|value| *value > 0)
    {
        payload["modelContextWindow"] = json!(context_window);
    }
    if let Some(max_output_tokens) = model_request_options
        .max_output_tokens
        .filter(|value| *value > 0)
    {
        payload["modelMaxOutputTokens"] = json!(max_output_tokens);
    }
    let reasoning_selections = usize::from(model_request_options.reasoning.is_some())
        + usize::from(model_request_options.reasoning_budget.is_some())
        + usize::from(model_request_options.reasoning_toggle.is_some());
    let catalog_selection = model_request_options.reasoning_catalog_selection;
    if reasoning_selections > 1
        || (catalog_selection
            && (reasoning_selections != 1
                || model_request_options.reasoning_budget.is_some()
                || model_request_options.reasoning_profile.is_some()))
    {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    if let Some(reasoning) = model_request_options.reasoning.as_deref() {
        if !["off", "minimal", "low", "medium", "high", "xhigh", "max"].contains(&reasoning) {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        payload["reasoning"] = json!(reasoning);
    }
    if let Some(reasoning_budget) = model_request_options.reasoning_budget {
        if reasoning_budget == 0 || reasoning_budget > 1_000_000 {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        payload["reasoningBudget"] = json!(reasoning_budget);
    }
    if let Some(reasoning_toggle) = model_request_options.reasoning_toggle {
        payload["reasoningToggle"] = json!(reasoning_toggle);
    }
    if catalog_selection {
        payload["reasoningCatalogSelection"] = json!(true);
    }
    if let Some(reasoning_profile) = model_request_options.reasoning_profile.as_ref() {
        let encoded = serde_json::to_vec(reasoning_profile).map_err(|_| unavailable())?;
        if encoded.len() > 8192 || !reasoning_profile.is_object() {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        payload["reasoningProfile"] = reasoning_profile.clone();
    }
    if let Some(credential_policy) = credential_policy.filter(|value| !value.trim().is_empty()) {
        if !["required", "optional", "none"].contains(&credential_policy) {
            return Err(AiNativeChatError::with_stage(
                "unsupported-capability",
                "request-build",
            ));
        }
        payload["credentialPolicy"] = json!(credential_policy);
    }
    if model_request_options.touch_reply {
        payload["touchReply"] = json!(true);
    }
    if let Some(observation) = model_request_options.desktop_observation.filter(|text| {
        !text.is_empty()
            && text.len() <= 8192
            && model_request_options
                .session
                .as_ref()
                .is_some_and(|session| session.companion && session.retry_of.is_none())
    }) {
        payload["desktopObservation"] = Value::String(observation);
    }
    let mut bytes = serde_json::to_vec(&payload).map_err(|_| unavailable())?;
    let frame_limit = MAX_REQUEST_BYTES + image_data_bytes;
    // Preserve the exact serialized budget even with escaped text and image data.
    if bytes.len() > frame_limit && payload.get("desktopObservation").is_some() {
        payload
            .as_object_mut()
            .ok_or_else(unavailable)?
            .remove("desktopObservation");
        bytes = serde_json::to_vec(&payload).map_err(|_| unavailable())?;
    }
    if bytes.len() > frame_limit {
        return Err(AiNativeChatError::with_stage(
            "unsupported-capability",
            "request-build",
        ));
    }
    Ok(bytes)
}

/// ZP-2026-0159 C: the frozen route snapshot for the delegated image
/// analysis model. The frontend resolves it once per request from the
/// image-understanding purpose; in-flight calls keep this identity even if
/// the user edits settings mid-turn.
#[derive(Clone, Debug)]
pub(crate) struct ImageAnalysisRoute {
    pub provider_id: String,
    pub model_id: String,
    pub api_format: String,
    pub base_url: Option<String>,
    pub service_preset_id: Option<String>,
    pub credential_policy: Option<String>,
    pub credential_ref: Option<String>,
}

/// Delegated analysis snapshots the credential with its route at task intake.
#[derive(Clone)]
pub(crate) struct FrozenImageAnalysisRoute {
    pub(super) route: ImageAnalysisRoute,
    key: Result<String, AiNativeChatError>,
}

impl ImageAnalysisRoute {
    pub(crate) fn freeze(self) -> FrozenImageAnalysisRoute {
        let missing = || AiNativeChatError::with_stage("missing-credential", "credential");
        let key = match self.credential_policy.as_deref() {
            Some("none") => Ok(String::new()),
            _ => super::credentials::ai_get_local_credential_for_ref(
                self.credential_ref.clone(),
                self.provider_id.clone(),
                None,
            )
            .map_err(|_| missing())
            .and_then(|value| {
                value
                    .map(|value| value.trim().to_string())
                    .filter(|value| !value.is_empty())
                    .ok_or_else(missing)
            }),
        };
        FrozenImageAnalysisRoute { route: self, key }
    }
}

/// One bounded, tool-free analysis sub-request on the configured vision
/// model. Parent cancellation kills the child worker instead of leaking a
/// late success; the wait budget stays inside the parent task deadline.
pub(super) async fn analyze_image_with_route(
    snapshot: &FrozenImageAnalysisRoute,
    request_id: &str,
    prompt: &str,
    image: &crate::commands::assistant::ImagePayload,
    delivered_bytes: u64,
    cancel: &mut tokio::sync::watch::Receiver<bool>,
) -> Result<String, AiNativeChatError> {
    const ANALYSIS_DEADLINE: Duration = Duration::from_secs(60);
    let route = &snapshot.route;
    if route.model_id.trim().is_empty() {
        return Err(AiNativeChatError::with_stage(
            "image-analysis-unconfigured",
            "analysis-request",
        ));
    }
    let key = snapshot.key.clone()?;
    chat_diagnostics::register_secret(&key);
    let message = AiTextOnlyChatMessage {
        role: "user".into(),
        content: prompt.to_string(),
        parts: vec![
            AiChatMessagePart::Text {
                text: prompt.to_string(),
            },
            AiChatMessagePart::Image {
                attachment_id: format!("{request_id}-analysis"),
                media_type: image.mime_type.clone(),
                name: "analysis-image".into(),
                size_bytes: delivered_bytes,
                width: None,
                height: None,
                data_url: Some(format!("data:{};base64,{}", image.mime_type, image.base64)),
            },
        ],
    };
    if !supports_chat_request(
        &route.provider_id,
        &route.api_format,
        false,
        &[message.clone()],
    ) {
        return Err(AiNativeChatError::with_stage(
            "image-analysis-unavailable",
            "analysis-request",
        ));
    }
    tokio::time::timeout(ANALYSIS_DEADLINE, async {
        let mut stream = start_stream_with_route(
            &route.model_id,
            key,
            vec![message],
            false,
            TurnToolCapabilities::default(),
            route.base_url.as_deref(),
            "",
            route.service_preset_id.as_deref(),
            route.credential_policy.as_deref(),
            &route.provider_id,
            &route.api_format,
            AiModelRequestOptions::default(),
            None,
        )
        .await?;
        let mut text = String::new();
        loop {
            tokio::select! {
                biased;
                _ = cancel.changed() => {
                    stream.cancel().await;
                    return Err(AiNativeChatError::with_stage(
                        "image-analysis-cancelled",
                        "analysis-request",
                    ));
                }
                delta = stream.next_text() => {
                    match delta? {
                        Some(delta) => text.push_str(&delta),
                        None => return Ok(text),
                    }
                }
            }
        }
    })
    .await
    .map_err(|_| AiNativeChatError::with_stage("image-analysis-timeout", "analysis-request"))?
}

pub(super) async fn verify_runtime() -> Result<(), AiNativeChatError> {
    tokio::time::timeout(Duration::from_secs(5), async {
        let (node, script) = super::pi_runtime::resolve().await?;
        let operation_directory = script
            .parent()
            .ok_or_else(|| AiNativeChatError::with_stage("pi-runtime-invalid", "request-build"))?;
        for worker_name in ["probe-worker.mjs", "auth-status-worker.mjs"] {
            super::pi_runtime::operation_worker_at(operation_directory, worker_name)?;
        }
        // The session worker hosts application-owned chat turns; check that it
        // starts as well, without opening any session or reaching a model.
        let session = super::pi_runtime::session_worker_at(operation_directory)?;
        let mut stream =
            TextStream::launch(&node, &script, TurnToolCapabilities::default()).await?;
        stream.cancel().await;
        let mut stream =
            TextStream::launch(&node, &session, TurnToolCapabilities::default()).await?;
        stream.cancel().await;
        Ok(())
    })
    .await
    .map_err(|_| AiNativeChatError::with_stage("pi-runtime-invalid", "request-build"))?
}

pub(super) async fn start_stream_with_route(
    model: &str,
    key: String,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    capabilities: TurnToolCapabilities,
    base: Option<&str>,
    assistant_context: &str,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
    provider_id: &str,
    api_format: &str,
    model_request_options: AiModelRequestOptions,
    cancel: Option<&mut tokio::sync::watch::Receiver<bool>>,
) -> Result<TextStream, AiNativeChatError> {
    let session_turn = model_request_options.session.is_some();
    let bytes = request_with_route(
        model,
        key,
        messages,
        tools,
        capabilities,
        base,
        assistant_context,
        service_preset_id,
        credential_policy,
        provider_id,
        api_format,
        model_request_options,
    )?;
    let (node, script) = if session_turn {
        super::pi_runtime::resolve_session_worker().await?
    } else {
        super::pi_runtime::resolve().await?
    };
    chat_diagnostics::record(
        "turn-tool-capabilities",
        json!({ "tools": capabilities.names() }),
    );
    let Some(cancel) = cancel else {
        return TextStream::spawn(&node, &script, &bytes, capabilities).await;
    };
    start_observed_stream(&node, &script, &bytes, capabilities, cancel).await
}

pub(super) async fn complete_text_chat_with_route(
    credentials: Vec<String>,
    model: &str,
    messages: Vec<AiTextOnlyChatMessage>,
    tools: bool,
    base: Option<&str>,
    service_preset_id: Option<&str>,
    credential_policy: Option<&str>,
    provider_id: &str,
    api_format: &str,
    model_request_options: AiModelRequestOptions,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let key = credentials
        .into_iter()
        .next()
        .ok_or_else(|| AiNativeChatError::with_stage("missing-credential", "credential"))?;
    tokio::time::timeout(Duration::from_secs(120), async {
        let mut stream = start_stream_with_route(
            model,
            key,
            messages,
            tools,
            TurnToolCapabilities::default(),
            base,
            "",
            service_preset_id,
            credential_policy,
            provider_id,
            api_format,
            model_request_options,
            None,
        )
        .await?;
        let mut text = String::new();
        while let Some(delta) = stream.next_text().await? {
            text.push_str(&delta);
        }
        Ok(OpenAiCompatibleChatResult {
            text,
            pet_action_suggestions: Vec::new(),
        })
    })
    .await
    .map_err(|_| AiNativeChatError::new("request-timeout"))?
}

#[cfg(test)]
pub(super) mod tests;
