use super::*;
use crate::commands::{ai::credentials, chat_database::ChatModelSelection};
use serde_json::Value;

fn field(value: &Value, name: &str) -> Option<String> {
    value[name]
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

impl HostedPiRoute {
    /// Mirror resolveAiModelRoute and getAiCredentialPolicyForSettings for a saved selection.
    pub(crate) fn interaction_route(
        selection: &ChatModelSelection,
        config: &Value,
        model: &Value,
    ) -> Result<Self, &'static str> {
        let provider_id = field(config, "providerId").ok_or("model-unavailable")?;
        let format = field(model, "apiFormat").or_else(|| field(config, "apiFormat"));
        let api_format = Some(routing::resolve_native_ai_api_format(&provider_id, format));
        let service_preset_id = field(config, "servicePresetId");
        let policy = match (provider_id.as_str(), service_preset_id.as_deref()) {
            ("openai-compatible", Some("ollama" | "lm-studio" | "llama-cpp")) => "none",
            ("openai-compatible", Some("vllm")) => "optional",
            ("openai-compatible", Some("custom-openai-compatible") | None) => {
                config["authPolicy"].as_str().unwrap_or("required")
            }
            _ => "required",
        };
        let route = Self {
            provider_id,
            selected_model_id: Some(selection.model_id.clone()),
            model_id: field(model, "upstreamModelId").unwrap_or_else(|| selection.model_id.clone()),
            api_format,
            base_url: field(config, "baseURL"),
            credential_ref: field(config, "credentialRef")
                .or_else(|| Some(format!("ai-connection:{}", selection.configuration_id))),
            credential_policy: Some(policy.to_owned()),
            service_preset_id,
        };
        if !route.validates_first_selection(selection) || route.validate().is_err() {
            return Err("route-unsupported");
        }
        Ok(route)
    }

    pub(crate) fn matches_interaction_route(&self, saved: &Self) -> bool {
        // Native requests can omit the provider's default format. Compare
        // actual downstream routes rather than optional input fields.
        let endpoint = |route: &Self| {
            let (provider, format, base, _) = routing::normalize_legacy_ai_provider_input(
                route.provider_id.clone(),
                route.api_format.clone(),
                route.base_url.clone(),
            );
            let format = routing::resolve_native_ai_api_format(&provider, format);
            let base =
                pi_transport::normalized_pi_route_base_url(&provider, &format, base.as_deref());
            (provider, format, base)
        };
        self.selected_model_id == saved.selected_model_id
            && self.model_id == saved.model_id
            && self.credential_ref == saved.credential_ref
            && self.credential_policy.as_deref().unwrap_or("required")
                == saved.credential_policy.as_deref().unwrap_or("required")
            && self.service_preset_id == saved.service_preset_id
            && endpoint(self) == endpoint(saved)
    }

    pub(crate) fn interaction_ready(&self) -> Result<bool, &'static str> {
        if self.credential_policy.as_deref() != Some("required") {
            return Ok(true);
        }
        let Some(reference) = self.credential_ref.as_deref() else {
            return Ok(false);
        };
        credentials::ai_credential_ref_present(reference).map_err(|_| "credential-unavailable")
    }

    /// The touch has no hosted session, task, tool dispatcher, or retry path.
    pub(crate) async fn touch_answer(
        &self,
        messages: Vec<AiTextOnlyChatMessage>,
        context_window: Option<u32>,
        cancel: &mut watch::Receiver<bool>,
    ) -> Result<String, &'static str> {
        let (provider, format, base, legacy) = routing::normalize_legacy_ai_provider_input(
            self.provider_id.clone(),
            self.api_format.clone(),
            self.base_url.clone(),
        );
        let format = routing::resolve_native_ai_api_format(&provider, format);
        let key = if self.credential_policy.as_deref() == Some("none") {
            String::new()
        } else {
            credentials::ai_get_local_credential_for_ref(
                self.credential_ref.clone(),
                provider.clone(),
                legacy,
            )
            .map_err(|_| "missing-credential")?
            .unwrap_or_default()
        };
        if key.trim().is_empty() && self.credential_policy.as_deref() == Some("required") {
            return Err("missing-credential");
        }
        let mut stream = pi_transport::start_stream_with_route(
            &self.model_id,
            key,
            messages,
            false,
            TurnToolCapabilities::default(),
            base.as_deref(),
            "",
            self.service_preset_id.as_deref(),
            self.credential_policy.as_deref(),
            &provider,
            &format,
            AiModelRequestOptions {
                touch_reply: true,
                context_window,
                max_output_tokens: Some(256),
                ..Default::default()
            },
            Some(cancel),
        )
        .await
        .map_err(|_| "request-failed")?;
        let mut text = String::new();
        loop {
            tokio::select! {
                biased;
                _ = cancel.changed() => {
                    stream.cancel().await;
                    return Err("cancelled");
                }
                delta = stream.next_text() => match delta.map_err(|_| "request-failed")? {
                    Some(delta) if text.len() + delta.len() <= 256 => text.push_str(&delta),
                    Some(_) => {
                        stream.cancel().await;
                        return Err("invalid-response");
                    }
                    None => return Ok(text),
                },
            }
        }
    }
}

#[tokio::test]
async fn pet_interaction_worker_receives_no_tools_or_session_and_rejects_length() {
    use crate::commands::ai::{
        loopback_tests::{delta, end, message, serve, sse_headers},
        pi_runtime,
    };
    use std::io::Write;
    if !pi_runtime::supported_platform() {
        return;
    }
    pi_runtime::use_test_resources(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("resources"),
    );
    for (reason, terminal) in [
        ("stop", Ok("收到喵".to_owned())),
        ("length", Err("request-failed")),
    ] {
        let server = serve(move |socket| {
            sse_headers(socket);
            let stop = end().replace("stop", reason);
            socket
                .write_all(format!("{}{stop}", delta("收到喵")).as_bytes())
                .unwrap();
        });
        let config = serde_json::json!({"providerId":"openai-compatible", "servicePresetId":"custom-openai-compatible",
        "baseURL":server.url, "authPolicy":"none", "apiFormat":"openai-chat-completions"});
        let selection = ChatModelSelection {
            configuration_id: "fixture".into(),
            model_id: "mock-model".into(),
        };
        let route = HostedPiRoute::interaction_route(&selection, &config, &Value::Null).unwrap();
        let (_sender, mut cancel) = watch::channel(false);

        let messages = vec![
            AiTextOnlyChatMessage {
                role: "system".into(),
                ..message("一句话")
            },
            message("触摸头部"),
        ];
        assert_eq!(
            route.touch_answer(messages, None, &mut cancel).await,
            terminal
        );
        let (headers, body) = server.request.recv().unwrap();
        assert!(!headers.contains("authorization:"));
        assert!(body["tools"].is_null() || body["tools"].as_array().unwrap().is_empty());
        assert_eq!(body["model"], "mock-model");
        assert!(body["prompt_cache_key"].is_null());
        assert_eq!(body["messages"][1]["content"], "触摸头部");
        server.finish().await;
    }
}
