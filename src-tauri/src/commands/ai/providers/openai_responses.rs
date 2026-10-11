use super::super::messages::create_openai_responses_instructions_and_input;
use super::super::pet_actions::{
    create_suggest_pet_action_tool, extract_openai_pet_action_suggestions,
    extract_openai_responses_stream_text, extract_openai_responses_text,
};
use super::super::routing::{
    map_ai_http_status, missing_openai_base_url_error, normalize_openai_compatible_base_url,
    read_openai_responses_body, wecode_model_candidates,
};
use super::super::types::{
    AiNativeChatError, AiTextOnlyChatMessage, OpenAiCompatibleChatResult, OpenAiResponsesReasoning,
    OpenAiResponsesRequest, OpenAiResponsesResponse, AI_HTTP_USER_AGENT,
};

pub(crate) async fn complete_openai_compatible_text_chat_with_credentials(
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
        match complete_openai_compatible_text_chat(
            credential.to_string(),
            model_id.clone(),
            base_url.clone(),
            messages.clone(),
            enable_pet_action_tools,
        )
        .await
        {
            Ok(text) => return Ok(text),
            Err(error) if error.kind == "invalid-credential" => {
                last_error = error;
            }
            Err(error) => return Err(error),
        }
    }

    Err(last_error)
}

pub(crate) async fn complete_openai_compatible_text_chat(
    api_key: String,
    model_id: String,
    base_url: Option<String>,
    messages: Vec<AiTextOnlyChatMessage>,
    enable_pet_action_tools: bool,
) -> Result<OpenAiCompatibleChatResult, AiNativeChatError> {
    let Some(base_url) = normalize_openai_compatible_base_url(base_url) else {
        return Err(missing_openai_base_url_error());
    };
    let request_url = format!("{}/responses", base_url);
    let client = reqwest::Client::builder()
        .user_agent(AI_HTTP_USER_AGENT)
        .build()
        .map_err(|_| AiNativeChatError::new("provider-unavailable"))?;
    let candidates = wecode_model_candidates(&model_id);
    let mut last_status_error = AiNativeChatError::new("model-unavailable");
    let (instructions, input_messages) = create_openai_responses_instructions_and_input(messages)
        .map_err(AiNativeChatError::from)?;

    for candidate_model_id in candidates.iter() {
        let mut include_tools = enable_pet_action_tools;

        loop {
            let request_body = OpenAiResponsesRequest {
                model: candidate_model_id.to_string(),
                instructions: instructions.clone(),
                input: input_messages.clone(),
                reasoning: OpenAiResponsesReasoning {
                    effort: "high".to_string(),
                },
                tools: if include_tools {
                    Some(vec![create_suggest_pet_action_tool()])
                } else {
                    None
                },
                store: false,
                stream: true,
            };
            let response = {
                let mut request = client.post(&request_url).json(&request_body);
                if !api_key.trim().is_empty() {
                    request = request.bearer_auth(&api_key);
                }
                request
                    .send()
                    .await
                    .map_err(|_| AiNativeChatError::new("provider-unavailable"))?
            };

            if response.status().is_success() {
                let body = read_openai_responses_body(response).await?;
                let text = extract_openai_responses_stream_text(&body).or_else(|| {
                    serde_json::from_str::<OpenAiResponsesResponse>(&body)
                        .ok()
                        .map(extract_openai_responses_text)
                        .filter(|text| !text.trim().is_empty())
                });
                let pet_action_suggestions = if include_tools {
                    extract_openai_pet_action_suggestions(&body)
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

            let status = response.status();
            let response_body = super::super::response_budget::read_bounded_response_body(response)
                .await
                .unwrap_or_default();
            let status_error = map_ai_http_status(status, &response_body);
            last_status_error =
                AiNativeChatError::with_status(status_error.clone(), status.as_u16());

            if include_tools && status_error == "unsupported-capability" {
                include_tools = false;
                continue;
            }

            if status_error != "model-unavailable" {
                return Err(AiNativeChatError::with_status(
                    status_error,
                    status.as_u16(),
                ));
            }

            break;
        }
    }

    Err(last_status_error)
}
