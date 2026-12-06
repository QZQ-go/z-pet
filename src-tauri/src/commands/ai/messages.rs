use super::types::{
    AiChatMessagePart, AiTextOnlyChatMessage, AI_CHAT_IMAGE_ATTACHMENT_MAX_BYTES,
    AI_CHAT_IMAGE_ATTACHMENT_MAX_COUNT,
};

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
    validate_ai_chat_image_parts(messages.iter().flat_map(|message| &message.parts))
}

pub(super) fn validate_ai_chat_image_parts<'a>(
    parts: impl IntoIterator<Item = &'a AiChatMessagePart>,
) -> Result<(), String> {
    let mut image_count = 0usize;
    let mut total_size_bytes = 0u64;

    for part in parts {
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

    Ok(())
}
