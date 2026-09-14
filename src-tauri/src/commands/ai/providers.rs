pub(super) mod anthropic_messages;
pub(super) mod gemini_generate_content;
mod openai_chat_completions;
mod openai_responses;

pub(crate) use self::anthropic_messages::{
    anthropic_messages_url, complete_anthropic_messages_text_chat_with_credentials,
    create_anthropic_messages,
};
pub(crate) use self::gemini_generate_content::{
    complete_gemini_generate_content_text_chat_with_credentials,
    create_gemini_generate_content_messages, gemini_stream_generate_content_url,
};
pub(crate) use self::openai_chat_completions::{
    complete_openai_chat_completions_text_chat_with_credentials,
    extract_openai_chat_completions_text, openai_chat_completions_url,
    supports_openai_chat_completions_pet_action_tools,
};
pub(crate) use self::openai_responses::complete_openai_compatible_text_chat_with_credentials;

#[cfg(test)]
pub(crate) use self::anthropic_messages::complete_anthropic_messages_text_chat;
#[cfg(test)]
pub(crate) use self::gemini_generate_content::complete_gemini_generate_content_text_chat;
#[cfg(test)]
pub(crate) use self::openai_chat_completions::{
    complete_openai_chat_completions_text_chat_at_base_url,
    extract_openai_chat_completions_pet_action_suggestions,
};
#[cfg(test)]
pub(crate) use self::openai_responses::complete_openai_compatible_text_chat;
