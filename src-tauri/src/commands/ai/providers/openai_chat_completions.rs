use super::super::messages::create_openai_chat_completions_messages;
use super::super::pet_actions::{
    create_suggest_pet_action_chat_completions_tool, parse_openai_pet_action_suggestion_arguments,
};
use super::super::routing::{
    map_ai_http_status, missing_openai_base_url_error, normalize_openai_compatible_base_url,
    opencode_go_session_header, strip_known_ai_endpoint_suffixes,
};
use super::super::types::{
    AiNativeChatError, AiTextOnlyChatMessage, OpenAiChatCompletionsRequest,
    OpenAiChatCompletionsResponse, OpenAiCompatibleChatResult, OpenAiPetActionSuggestion,
    AI_HTTP_USER_AGENT,
};

pub(crate) async fn complete_openai_chat_completions_text_chat_with_credentials(
    credentials: Vec<String>,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    include_tools_by_default: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    if credentials.is_empty() {
        return Err(AiNativeChatError::with_stage(
            "missing-credential",
            "credential",
        ));
    }

    let Some(base_url) = normalize_openai_compatible_base_url(base_url) else {
        return Err(missing_openai_base_url_error());
    };

    let mut last_error = AiNativeChatError::new("invalid-credential");

    for credential in credentials.iter() {
        match complete_openai_chat_completions_text_chat_at_base_url(
            credential.to_string(),
            model_id.clone(),
            base_url.clone(),
            messages.clone(),
            include_tools_by_default,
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

pub(crate) async fn complete_openai_chat_completions_text_chat_at_base_url(
    api_key: String,
    model_id: String,
    base_url: String,
    messages: Vec<AiTextOnlyChatMessage>,
    include_tools_by_default: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let normalized_base_url = strip_known_ai_endpoint_suffixes(&base_url);
    let openai_messages =
        create_openai_chat_completions_messages(messages).map_err(AiNativeChatError::from)?;
    let client = reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .build()
        .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
    let mut include_tools = include_tools_by_default;

    loop {
        let request_body = OpenAiChatCompletionsRequest {
            model: model_id.clone(),
            messages: openai_messages.clone(),
            stream: false,
            tools: if include_tools {
                Some(vec![create_suggest_pet_action_chat_completions_tool()])
            } else {
                None
            },
            max_tokens: None,
        };
        let mut request = client
            .post(openai_chat_completions_url(&normalized_base_url))
            .json(&request_body);
        if !api_key.trim().is_empty() {
            request = request.bearer_auth(&api_key);
        }
        if let Some(session_id) = opencode_go_session_header(&normalized_base_url) {
            request = request.header("x-opencode-session", session_id);
        }
        let response = request
            .send()
            .await
            .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
        let status = response.status();
        let body = super::super::response_budget::read_provider_response_body(response).await?;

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

        let response = serde_json::from_str::<OpenAiChatCompletionsResponse>(&body)
            .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
        let pet_action_suggestions = if include_tools {
            extract_openai_chat_completions_pet_action_suggestions(&response)
        } else {
            Vec::new()
        };
        let text = extract_openai_chat_completions_text(response);

        if text.trim().is_empty() && pet_action_suggestions.is_empty() {
            return Err(AiNativeChatError::new("provider-unavailable"));
        }

        return Ok(OpenAiCompatibleChatResult {
            text,
            pet_action_suggestions,
        });
    }
}

pub(crate) fn openai_chat_completions_url(base_url: &str) -> String {
    format!("{}/chat/completions", base_url.trim_end_matches('/'))
}

pub(crate) fn supports_openai_chat_completions_pet_action_tools(
    provider_id: &str,
    model_id: &str,
) -> bool {
    if provider_id == "openai-compatible" {
        return true;
    }

    matches!(
        model_id.trim().to_lowercase().as_str(),
        "glm-5"
            | "glm-5.1"
            | "kimi-k2.5"
            | "kimi-k2.6"
            | "mimo-v2-pro"
            | "mimo-v2-omni"
            | "mimo-v2.5-pro"
            | "mimo-v2.5"
            | "deepseek-v4-pro"
            | "deepseek-v4-flash"
    )
}

pub(crate) fn extract_openai_chat_completions_text(
    response: OpenAiChatCompletionsResponse,
) -> String {
    response
        .choices
        .into_iter()
        .filter_map(|choice| {
            choice
                .message
                .content
                .filter(|text| !text.trim().is_empty())
                .or_else(|| {
                    choice
                        .message
                        .reasoning_content
                        .filter(|text| !text.trim().is_empty())
                })
        })
        .collect::<Vec<_>>()
        .join("")
}

pub(crate) fn extract_openai_chat_completions_pet_action_suggestions(
    response: &OpenAiChatCompletionsResponse,
) -> Vec<OpenAiPetActionSuggestion> {
    response
        .choices
        .iter()
        .flat_map(|choice| {
            choice
                .message
                .tool_calls
                .iter()
                .flat_map(|tool_calls| tool_calls.iter())
        })
        .filter_map(|tool_call| {
            let function = tool_call.function.as_ref()?;
            if function.name.as_deref() != Some("suggest_pet_action") {
                return None;
            }

            parse_openai_pet_action_suggestion_arguments(function.arguments.as_deref()?)
        })
        .collect()
}
