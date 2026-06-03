use super::super::messages::{
    ai_chat_message_parts, ai_chat_message_text_content, decode_ai_image_data_url,
    validate_ai_image_part_metadata,
};
use super::super::pet_actions::{
    create_suggest_pet_action_anthropic_tool, extract_anthropic_messages_stream_text,
    extract_anthropic_messages_text, extract_anthropic_pet_action_suggestions,
};
use super::super::routing::{
    map_ai_http_status, map_ai_transport_error, normalize_anthropic_messages_base_url,
};
use super::super::types::{
    AiChatMessagePart, AiNativeChatError, AiTextOnlyChatMessage, AnthropicContentPart,
    AnthropicImageSource, AnthropicMessage, AnthropicMessagesRequest, AnthropicMessagesResponse,
    OpenAiCompatibleChatResult, AI_HTTP_USER_AGENT, ANTHROPIC_VERSION,
};

pub(crate) async fn complete_anthropic_messages_text_chat_with_credentials(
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

pub(crate) async fn complete_anthropic_messages_text_chat(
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

pub(crate) fn create_anthropic_messages(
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

pub(crate) fn create_anthropic_content_parts(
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

pub(crate) fn anthropic_messages_url(base_url: &str) -> String {
    format!("{}/messages", base_url.trim_end_matches('/'))
}
