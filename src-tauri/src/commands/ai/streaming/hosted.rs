use super::{stream_impl, AiStreamEvent, StreamError, StreamEventSink};
use crate::commands::{
    ai::{
        credentials::validate_ai_credential_ref,
        messages::validate_ai_chat_image_parts,
        pi_transport::{
            self, ImageAnalysisRoute, PiSessionBinding, SessionCommit, TurnToolCapabilities,
        },
        routing,
        types::{
            AiChatMessagePart, AiModelRequestOptions, AiTextOnlyChatMessage,
            OpenAiPetActionSuggestion,
        },
    },
    assistant::TaskGuard,
    chat_turns::{TurnCommit, TurnSnapshot},
};
use serde::Deserialize;
use tokio::sync::watch;

mod interaction;

#[derive(Deserialize, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct HostedPiRoute {
    provider_id: String,
    model_id: String,
    selected_model_id: Option<String>,
    api_format: Option<String>,
    base_url: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    service_preset_id: Option<String>,
}

impl HostedPiRoute {
    pub(crate) fn validates_first_selection(
        &self,
        selection: &crate::commands::chat_database::ChatModelSelection,
    ) -> bool {
        let expected_credential_ref = format!("ai-connection:{}", selection.configuration_id);
        self.credential_ref.as_deref() == Some(expected_credential_ref.as_str())
            && self.selected_model_id.as_deref() == Some(selection.model_id.as_str())
            && !selection.model_id.trim().is_empty()
            && selection.model_id.encode_utf16().count() <= 256
            && !selection.model_id.chars().any(char::is_control)
    }

    /// The provider/model identity the chat diagnostics trace records.
    pub(crate) fn identity(&self) -> (&str, &str) {
        (&self.provider_id, &self.model_id)
    }

    pub(crate) fn validate(&self) -> Result<(), String> {
        if self.model_id.trim().is_empty()
            || self.model_id.encode_utf16().count() > 256
            || self.model_id.chars().any(char::is_control)
            || self.base_url.as_ref().is_some_and(|url| url.len() > 2048)
            || self
                .credential_policy
                .as_deref()
                .is_some_and(|policy| !matches!(policy, "required" | "optional" | "none"))
            || self.service_preset_id.as_deref().is_some_and(|id| {
                id.is_empty()
                    || id.len() > 96
                    || !id.bytes().all(|byte| {
                        byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-'
                    })
            })
            || self.credential_ref.as_deref().is_some_and(|reference| {
                validate_ai_credential_ref(reference).is_err()
                    || !(reference.starts_with("ai-connection:") || reference == self.provider_id)
            })
        {
            return Err("invalid-pi-route".into());
        }
        let (provider, format, base, _) = routing::normalize_legacy_ai_provider_input(
            self.provider_id.clone(),
            self.api_format.clone(),
            self.base_url.clone(),
        );
        let resolved_format = routing::resolve_native_ai_api_format(&provider, format.clone());
        if format
            .as_ref()
            .is_some_and(|format| *format != resolved_format)
            || !pi_transport::supports_route(
                &provider,
                &self.model_id,
                &resolved_format,
                base.as_deref(),
            )
        {
            return Err("invalid-pi-route".into());
        }
        Ok(())
    }

    fn into_image_analysis(self) -> ImageAnalysisRoute {
        let (provider_id, format, base_url, _) = routing::normalize_legacy_ai_provider_input(
            self.provider_id,
            self.api_format,
            self.base_url,
        );
        let api_format = routing::resolve_native_ai_api_format(&provider_id, format);
        ImageAnalysisRoute {
            provider_id,
            model_id: self.model_id,
            api_format,
            base_url,
            credential_ref: self.credential_ref,
            credential_policy: self.credential_policy,
            service_preset_id: self.service_preset_id,
        }
    }
}

/// The current turn assembled by the caller. The host supplies user text and
/// session identity from admission; the Pi session owns the effective history.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct HostedPiTurnContext {
    system_blocks: Vec<String>,
    attachments: Vec<AiChatMessagePart>,
    attachment_text: Option<String>,
    model_request_options: AiModelRequestOptions,
    model_supports_images: bool,
    image_analysis: Option<HostedPiRoute>,
    pub(crate) skills_snapshot_id: Option<String>,
    enable_pet_action_tools: bool,
}

impl HostedPiTurnContext {
    pub(crate) fn set_desktop_observation(&mut self, observation: Option<String>) {
        self.model_request_options.desktop_observation = observation;
    }

    pub(crate) fn validate(&self) -> Result<(), String> {
        if self.system_blocks.len() >= pi_transport::MAX_REQUEST_MESSAGES
            || self.system_blocks.iter().map(String::len).sum::<usize>()
                + self.attachment_text.as_ref().map_or(0, String::len)
                > pi_transport::MAX_REQUEST_BYTES
            || self
                .attachments
                .iter()
                .any(|part| !matches!(part, AiChatMessagePart::Image { .. }))
            || (!self.attachments.is_empty() && !self.model_supports_images)
            || (self.has_attachment_text() && self.image_analysis.is_none())
        {
            return Err("invalid-turn-context".into());
        }
        if let Some(route) = &self.image_analysis {
            route.validate()?;
        }
        validate_ai_chat_image_parts(&self.attachments)
    }

    pub(crate) fn has_attachments(&self) -> bool {
        !self.attachments.is_empty() || self.has_attachment_text()
    }

    fn has_attachment_text(&self) -> bool {
        self.attachment_text
            .as_deref()
            .is_some_and(|text| !text.trim().is_empty())
    }
}

/// The Pi session this attempt is dispatched against and the host's cursor sink.
pub(crate) struct HostedSession<'a> {
    pub(crate) binding: PiSessionBinding,
    /// Records one durable entry. An error stops the stream: the worker is
    /// not followed past a frame that breaks the attempt's chain.
    pub(crate) commit: &'a (dyn Fn(TurnCommit) -> Result<(), String> + Send + Sync),
    pub(crate) activity: Option<&'a (dyn Fn(HostedActivity) + Send + Sync)>,
    /// Learns of each tool call the worker asks for, and of the operation that answers it.
    pub(crate) tool_call: Option<&'a (dyn Fn(HostedToolNote) + Send + Sync)>,
}

pub(crate) enum HostedActivity {
    WorkStarted,
    Reaction(OpenAiPetActionSuggestion),
    /// A tool execution began; `execution_id` pairs it with its end.
    ExecutionStarted { execution_id: String },
    ExecutionEnded { execution_id: String, outcome: String },
}

/// What the streaming boundary learns about one tool call of an attempt.
pub(crate) enum HostedToolNote {
    /// The worker asked for a call. A `None` name is an internal call the
    /// product does not show as work.
    Call { id: String, name: Option<String> },
    /// The call is answered. `operation` is what the broker recorded for it,
    /// when it records one.
    Operation { id: String, operation: Option<String> },
}

struct HostedTextSink<'a> {
    delta: &'a (dyn Fn(String) + Send + Sync),
    commit: Option<&'a (dyn Fn(TurnCommit) -> Result<(), String> + Send + Sync)>,
    activity: Option<&'a (dyn Fn(HostedActivity) + Send + Sync)>,
    tool_call: Option<&'a (dyn Fn(HostedToolNote) + Send + Sync)>,
}

impl StreamEventSink for HostedTextSink<'_> {
    fn window_tool_executions_start_on_claim(&self) -> bool {
        true
    }

    fn send_event(&self, event: AiStreamEvent) -> Result<(), ()> {
        if let Some(delta) = event.delta {
            (self.delta)(delta);
        }
        if let Some(observe) = self.activity {
            match event.event_type.as_str() {
                "chat-execution-started" => {
                    observe(HostedActivity::WorkStarted);
                    if let Some(execution_id) = event.execution_id {
                        observe(HostedActivity::ExecutionStarted { execution_id });
                    }
                }
                "chat-execution-ended" => {
                    if let (Some(execution_id), Some(outcome)) = (event.execution_id, event.outcome) {
                        observe(HostedActivity::ExecutionEnded { execution_id, outcome });
                    }
                }
                "pet-action-suggestion" => {
                    if let Some(intent) = event.intent {
                        observe(HostedActivity::Reaction(intent));
                    }
                }
                _ => {}
            }
        }
        Ok(())
    }

    fn tool_note(&self, note: HostedToolNote) {
        if let Some(observe) = self.tool_call {
            observe(note);
        }
    }

    // The worker flushes text before a commit, so every delta is already saved.
    fn session_commit(&self, commit: &SessionCommit) -> Result<(), ()> {
        let sink = self.commit.ok_or(())?;
        sink(TurnCommit {
            file: commit.file().to_owned(),
            kind: commit.kind().to_owned(),
            id: commit.id().to_owned(),
            parent_id: commit.parent_id().map(str::to_owned),
            role: commit.role().map(str::to_owned),
            tool_call_ids: commit.tool_call_ids().to_vec(),
            tool_call_id: commit.tool_call_id().map(str::to_owned),
            is_error: commit.is_error(),
            custom_type: commit.custom_type().map(str::to_owned),
        })
        .map_err(|_| ())
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn run_hosted_pi(
    route: &HostedPiRoute,
    turn: &TurnSnapshot,
    context: HostedPiTurnContext,
    owner: &str,
    cancel: &mut watch::Receiver<bool>,
    mut task: Option<&mut TaskGuard>,
    observe: &(dyn Fn(String) + Send + Sync),
    session: Option<HostedSession<'_>>,
) -> Result<(), String> {
    let HostedPiTurnContext {
        system_blocks,
        mut attachments,
        attachment_text,
        mut model_request_options,
        model_supports_images,
        image_analysis,
        enable_pet_action_tools,
        ..
    } = context;
    let mut messages = system_blocks
        .into_iter()
        .map(|content| AiTextOnlyChatMessage {
            role: "system".into(),
            content,
            parts: Vec::new(),
        })
        .collect::<Vec<_>>();
    let mut content = turn.message.clone();
    if let Some(text) = attachment_text.filter(|text| !text.trim().is_empty()) {
        if !content.trim().is_empty() {
            content.push('\n');
        }
        content.push_str(&text);
    }
    if !attachments.is_empty() && !content.trim().is_empty() {
        attachments.insert(
            0,
            AiChatMessagePart::Text {
                text: content.clone(),
            },
        );
    }
    messages.push(AiTextOnlyChatMessage {
        role: "user".into(),
        content,
        parts: attachments,
    });
    let has_analysis_route = image_analysis.is_some();
    if let Some(task) = task.as_deref_mut() {
        task.set_image_analysis(image_analysis.map(HostedPiRoute::into_image_analysis));
    }
    let capabilities = TurnToolCapabilities::for_chat_turn(
        owner,
        task.is_some(),
        enable_pet_action_tools && super::pi::pet_feedback_enabled(owner),
        model_supports_images,
        has_analysis_route,
    );
    model_request_options.pi_session_id = Some(turn.pi_session_id.clone());
    model_request_options.session = session.as_ref().map(|session| session.binding.clone());
    Box::pin(stream_impl(
        cancel,
        &HostedTextSink {
            delta: observe,
            commit: session.as_ref().map(|session| session.commit),
            activity: session.as_ref().and_then(|session| session.activity),
            tool_call: session.as_ref().and_then(|session| session.tool_call),
        },
        &turn.target.attempt_id,
        route.provider_id.clone(),
        route.model_id.clone(),
        route.api_format.clone(),
        route.credential_ref.clone(),
        route.credential_policy.clone(),
        route.base_url.clone(),
        false,
        messages,
        task,
        capabilities,
        route.service_preset_id.clone(),
        model_request_options,
    ))
    .await
    .map_err(|error| match error {
        StreamError::Cancelled => "cancelled".into(),
        StreamError::Channel => "turn-observer-unavailable".into(),
        StreamError::Native(error) => error.kind,
    })
}
