use super::{stream_impl, AiStreamEvent, StreamError, StreamEventSink};
use crate::commands::{
    ai::{credentials::validate_ai_credential_ref, pi_transport, routing, types},
    assistant::TaskGuard,
    chat_turns::TurnSnapshot,
};
use serde::Deserialize;
use tokio::sync::watch;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct HostedPiRoute {
    provider_id: String,
    model_id: String,
    api_format: Option<String>,
    base_url: Option<String>,
    credential_ref: Option<String>,
    credential_policy: Option<String>,
    service_preset_id: Option<String>,
}

impl HostedPiRoute {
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
}

struct HostedTextSink<'a>(&'a (dyn Fn(String) + Send + Sync));

impl StreamEventSink for HostedTextSink<'_> {
    fn send_event(&self, event: AiStreamEvent) -> Result<(), ()> {
        if let Some(delta) = event.delta {
            (self.0)(delta);
        }
        Ok(())
    }
}

pub(crate) async fn run_hosted_pi(
    route: &HostedPiRoute,
    turn: &TurnSnapshot,
    cancel: &mut watch::Receiver<bool>,
    task: Option<&mut TaskGuard>,
    observe: &(dyn Fn(String) + Send + Sync),
) -> Result<(), String> {
    stream_impl(
        cancel,
        &HostedTextSink(observe),
        &turn.target.attempt_id,
        route.provider_id.clone(),
        route.model_id.clone(),
        route.api_format.clone(),
        route.credential_ref.clone(),
        route.credential_policy.clone(),
        route.base_url.clone(),
        false,
        vec![types::AiTextOnlyChatMessage {
            role: "user".into(),
            content: turn.message.clone(),
            parts: Vec::new(),
        }],
        task,
        false,
        false,
        route.service_preset_id.clone(),
        None,
        false,
        types::AiModelRequestOptions {
            pi_session_id: Some(turn.pi_session_id.clone()),
            ..Default::default()
        },
    )
    .await
    .map_err(|error| match error {
        StreamError::Cancelled => "cancelled".into(),
        StreamError::Channel => "turn-observer-unavailable".into(),
        StreamError::Native(error) => error.kind,
    })
}
