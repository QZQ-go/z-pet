use serde_json::Value;

use super::types::{
    AiChatMessagePart, AiTextOnlyChatMessage, OpenAiMessage, AI_CHAT_IMAGE_ATTACHMENT_MAX_BYTES,
    AI_CHAT_IMAGE_ATTACHMENT_MAX_COUNT,
};

pub(crate) fn create_openai_responses_instructions_and_input(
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

pub(crate) fn ai_chat_message_text_content(message: &AiTextOnlyChatMessage) -> String {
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

pub(crate) fn ai_chat_message_parts(message: &AiTextOnlyChatMessage) -> Vec<AiChatMessagePart> {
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

pub(crate) fn decode_ai_image_data_url(
    media_type: &str,
    data_url: Option<&String>,
) -> Result<String, String> {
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

pub(crate) fn validate_ai_image_part_metadata(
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

pub(crate) fn validate_ai_chat_image_limits(
    messages: &[AiTextOnlyChatMessage],
) -> Result<(), String> {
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

pub(crate) fn is_empty_openai_message(message: &OpenAiMessage) -> bool {
    match &message.content {
        Value::String(text) => text.trim().is_empty(),
        Value::Array(parts) => parts.is_empty(),
        _ => false,
    }
}

pub(crate) fn create_openai_responses_message(
    message: AiTextOnlyChatMessage,
) -> Result<OpenAiMessage, String> {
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

pub(crate) fn create_openai_chat_completions_messages(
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

pub(crate) fn create_openai_chat_completions_message(
    message: AiTextOnlyChatMessage,
) -> Result<OpenAiMessage, String> {
    let parts = ai_chat_message_parts(&message);
    let has_image = parts
        .iter()
        .any(|part| matches!(part, AiChatMessagePart::Image { .. }));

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
