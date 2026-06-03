use super::super::messages::{
    ai_chat_message_parts, ai_chat_message_text_content, decode_ai_image_data_url,
    validate_ai_image_part_metadata,
};
use super::super::pet_actions::{
    create_suggest_pet_action_gemini_tool, extract_gemini_generate_content_stream_text,
    extract_gemini_generate_content_text, extract_gemini_pet_action_suggestions,
};
use super::super::routing::{
    map_ai_http_status, map_ai_transport_error, normalize_gemini_generate_content_base_url,
};
use super::super::types::{
    AiChatMessagePart, AiNativeChatError, AiTextOnlyChatMessage, GeminiContent,
    GeminiGenerateContentRequest, GeminiGenerateContentResponse, GeminiGenerationConfig,
    GeminiInlineData, GeminiPart, OpenAiCompatibleChatResult, AI_HTTP_USER_AGENT,
};

pub(crate) async fn complete_gemini_generate_content_text_chat_with_credentials(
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

pub(crate) async fn complete_gemini_generate_content_text_chat(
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

pub(crate) fn create_gemini_generate_content_messages(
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

pub(crate) fn create_gemini_parts(
    message: &AiTextOnlyChatMessage,
) -> Result<Vec<GeminiPart>, String> {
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

pub(crate) fn gemini_stream_generate_content_url(base_url: &str, model_id: &str) -> String {
    let encoded_model_id = model_id.trim().replace('/', "%2F");
    format!(
        "{}/models/{}:streamGenerateContent?alt=sse",
        base_url.trim_end_matches('/'),
        encoded_model_id
    )
}
