use serde_json::Value;
use std::collections::HashMap;

use super::types::{
    AnthropicMessagesResponse, AnthropicTool, GeminiFunctionDeclaration,
    GeminiGenerateContentResponse, GeminiTool, OpenAiChatCompletionsFunctionTool,
    OpenAiChatCompletionsTool, OpenAiPetActionSuggestion, OpenAiResponsesResponse,
    OpenAiResponsesTool, PET_ACTION_TOOL_ACTION_TOKENS,
};

pub(crate) fn extract_openai_responses_text(response: OpenAiResponsesResponse) -> String {
    if let Some(output_text) = response.output_text.filter(|text| !text.is_empty()) {
        return output_text;
    }

    response
        .output
        .unwrap_or_default()
        .into_iter()
        .flat_map(|item| item.content.unwrap_or_default())
        .filter_map(|part| part.text)
        .collect::<Vec<_>>()
        .join("")
}

pub(crate) fn create_suggest_pet_action_tool() -> OpenAiResponsesTool {
    OpenAiResponsesTool {
        tool_type: "function".to_string(),
        name: "suggest_pet_action".to_string(),
        description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
            .to_string(),
        parameters: create_suggest_pet_action_parameters(),
    }
}

pub(crate) fn create_suggest_pet_action_chat_completions_tool() -> OpenAiChatCompletionsTool {
    OpenAiChatCompletionsTool {
        tool_type: "function".to_string(),
        function: OpenAiChatCompletionsFunctionTool {
            name: "suggest_pet_action".to_string(),
            description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
                .to_string(),
            parameters: create_suggest_pet_action_parameters(),
        },
    }
}

pub(crate) fn create_suggest_pet_action_anthropic_tool() -> AnthropicTool {
    AnthropicTool {
        name: "suggest_pet_action".to_string(),
        description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
            .to_string(),
        input_schema: create_suggest_pet_action_parameters(),
    }
}

pub(crate) fn create_suggest_pet_action_gemini_tool() -> GeminiTool {
    GeminiTool {
        function_declarations: vec![GeminiFunctionDeclaration {
            name: "suggest_pet_action".to_string(),
            description: "Suggest one safe, low-risk visible desktop pet expression or action only when the user explicitly asks the pet to play, show, perform, or react with a visual action. Do not call this tool for follow-up questions about what just happened or for ordinary mood questions."
                .to_string(),
            parameters: create_suggest_pet_action_parameters(),
        }],
    }
}

pub(crate) fn create_suggest_pet_action_parameters() -> Value {
    serde_json::json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["actionToken"],
        "properties": {
            "actionToken": {
                "type": "string",
                "enum": PET_ACTION_TOOL_ACTION_TOKENS,
                "description": "Controlled semantic pet action token for a safe, visible desktop pet expression or action group."
            },
            "emotion": {
                "type": "string",
                "enum": ["happy", "sad", "shy", "confused", "sleepy", "neutral"]
            },
            "intensity": {
                "type": "string",
                "enum": ["low", "medium", "high"]
            },
            "durationHintMs": {
                "type": "integer",
                "minimum": 1,
                "maximum": 30000
            },
            "interruptPolicy": {
                "type": "string",
                "enum": ["never", "if-idle", "if-lower-priority"]
            },
            "fallbackEmotion": {
                "type": "string",
                "enum": ["happy", "sad", "shy", "confused", "sleepy", "neutral"]
            },
            "confidence": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
            }
        }
    })
}

pub(crate) fn extract_anthropic_messages_text(response: AnthropicMessagesResponse) -> String {
    response
        .content
        .into_iter()
        .filter(|block| block.block_type == "text")
        .filter_map(|block| block.text)
        .collect::<Vec<_>>()
        .join("")
}

pub(crate) fn extract_anthropic_messages_stream_text(body: &str) -> Option<String> {
    let deltas = anthropic_stream_data_events(body)
        .into_iter()
        .filter_map(|event| {
            let delta = event.get("delta")?;
            if delta.get("type").and_then(Value::as_str) != Some("text_delta") {
                return None;
            }

            delta
                .get("text")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .collect::<Vec<_>>();
    let text = deltas.join("");

    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

pub(crate) fn extract_anthropic_pet_action_suggestions(
    body: &str,
) -> Vec<OpenAiPetActionSuggestion> {
    if let Ok(response) = serde_json::from_str::<AnthropicMessagesResponse>(body) {
        return response
            .content
            .into_iter()
            .filter(|block| {
                block.block_type == "tool_use"
                    && block.name.as_deref() == Some("suggest_pet_action")
            })
            .filter_map(|block| {
                block
                    .input
                    .as_ref()
                    .and_then(parse_openai_pet_action_suggestion_value)
            })
            .collect();
    }

    extract_anthropic_pet_action_suggestions_from_stream(body)
}

pub(crate) fn extract_anthropic_pet_action_suggestions_from_stream(
    body: &str,
) -> Vec<OpenAiPetActionSuggestion> {
    let mut tool_blocks: HashMap<u64, (Option<String>, String)> = HashMap::new();

    for event in anthropic_stream_data_events(body) {
        let Some(index) = event.get("index").and_then(Value::as_u64) else {
            continue;
        };

        if event.get("type").and_then(Value::as_str) == Some("content_block_start") {
            if let Some(content_block) = event.get("content_block") {
                let block_type = content_block.get("type").and_then(Value::as_str);
                if block_type == Some("tool_use") {
                    let name = content_block
                        .get("name")
                        .and_then(Value::as_str)
                        .map(str::to_string);
                    tool_blocks.insert(index, (name, String::new()));
                }
            }
            continue;
        }

        let Some((_, partial_json)) = tool_blocks.get_mut(&index) else {
            continue;
        };
        let Some(delta) = event.get("delta") else {
            continue;
        };

        if delta.get("type").and_then(Value::as_str) == Some("input_json_delta") {
            if let Some(partial) = delta.get("partial_json").and_then(Value::as_str) {
                partial_json.push_str(partial);
            }
        }
    }

    tool_blocks
        .into_values()
        .filter(|(name, _)| name.as_deref() == Some("suggest_pet_action"))
        .filter_map(|(_, partial_json)| parse_openai_pet_action_suggestion_arguments(&partial_json))
        .collect()
}

pub(crate) fn extract_gemini_generate_content_text(
    response: GeminiGenerateContentResponse,
) -> String {
    response
        .candidates
        .unwrap_or_default()
        .into_iter()
        .filter_map(|candidate| candidate.content)
        .flat_map(|content| content.parts)
        .filter_map(|part| part.text)
        .collect::<Vec<_>>()
        .join("")
}

pub(crate) fn extract_gemini_generate_content_stream_text(body: &str) -> Option<String> {
    let text = gemini_stream_data_events(body)
        .into_iter()
        .filter_map(|event| serde_json::from_value::<GeminiGenerateContentResponse>(event).ok())
        .map(extract_gemini_generate_content_text)
        .collect::<Vec<_>>()
        .join("");

    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

pub(crate) fn extract_gemini_pet_action_suggestions(body: &str) -> Vec<OpenAiPetActionSuggestion> {
    if let Ok(response) = serde_json::from_str::<GeminiGenerateContentResponse>(body) {
        return extract_gemini_pet_action_suggestions_from_response(response);
    }

    gemini_stream_data_events(body)
        .into_iter()
        .filter_map(|event| serde_json::from_value::<GeminiGenerateContentResponse>(event).ok())
        .flat_map(extract_gemini_pet_action_suggestions_from_response)
        .collect()
}

pub(crate) fn extract_gemini_pet_action_suggestions_from_response(
    response: GeminiGenerateContentResponse,
) -> Vec<OpenAiPetActionSuggestion> {
    response
        .candidates
        .unwrap_or_default()
        .into_iter()
        .filter_map(|candidate| candidate.content)
        .flat_map(|content| content.parts)
        .filter_map(|part| part.function_call)
        .filter(|function_call| function_call.name.as_deref() == Some("suggest_pet_action"))
        .filter_map(|function_call| {
            function_call
                .args
                .as_ref()
                .and_then(parse_openai_pet_action_suggestion_value)
        })
        .collect()
}

pub(crate) fn anthropic_stream_data_events(body: &str) -> Vec<Value> {
    body.lines()
        .filter_map(|line| line.strip_prefix("data: "))
        .filter(|data| data.trim() != "[DONE]")
        .filter_map(|data| serde_json::from_str::<Value>(data).ok())
        .collect()
}

pub(crate) fn gemini_stream_data_events(body: &str) -> Vec<Value> {
    body.lines()
        .filter_map(|line| line.strip_prefix("data: "))
        .filter(|data| data.trim() != "[DONE]")
        .filter_map(|data| serde_json::from_str::<Value>(data).ok())
        .collect()
}

pub(crate) fn extract_openai_pet_action_suggestions(body: &str) -> Vec<OpenAiPetActionSuggestion> {
    let Ok(value) = serde_json::from_str::<Value>(body) else {
        return extract_openai_pet_action_suggestions_from_stream(body);
    };

    let mut suggestions = Vec::new();
    collect_openai_pet_action_suggestions_from_value(&value, &mut suggestions);
    suggestions
}

pub(crate) fn extract_openai_pet_action_suggestions_from_stream(
    body: &str,
) -> Vec<OpenAiPetActionSuggestion> {
    let mut suggestions = Vec::new();

    for line in body.lines() {
        let Some(data) = line.strip_prefix("data: ") else {
            continue;
        };
        let Ok(event) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        collect_openai_pet_action_suggestions_from_value(&event, &mut suggestions);
    }

    suggestions
}

pub(crate) fn collect_openai_pet_action_suggestions_from_value(
    value: &Value,
    suggestions: &mut Vec<OpenAiPetActionSuggestion>,
) {
    match value {
        Value::Array(items) => {
            for item in items {
                collect_openai_pet_action_suggestions_from_value(item, suggestions);
            }
        }
        Value::Object(object) => {
            if object
                .get("name")
                .and_then(Value::as_str)
                .is_some_and(|name| name == "suggest_pet_action")
            {
                if let Some(arguments) = object.get("arguments").and_then(Value::as_str) {
                    if let Some(suggestion) =
                        parse_openai_pet_action_suggestion_arguments(arguments)
                    {
                        suggestions.push(suggestion);
                    }
                }
            }

            for nested in object.values() {
                collect_openai_pet_action_suggestions_from_value(nested, suggestions);
            }
        }
        _ => {}
    }
}

pub(crate) fn parse_openai_pet_action_suggestion_arguments(
    arguments: &str,
) -> Option<OpenAiPetActionSuggestion> {
    let Ok(value) = serde_json::from_str::<Value>(arguments) else {
        return None;
    };
    parse_openai_pet_action_suggestion_value(&value)
}

pub(crate) fn parse_openai_pet_action_suggestion_value(
    value: &Value,
) -> Option<OpenAiPetActionSuggestion> {
    let object = value.as_object()?;

    let action_token = object
        .get("actionToken")
        .and_then(Value::as_str)
        .map(str::to_string);
    let emotion = object
        .get("emotion")
        .and_then(Value::as_str)
        .filter(|value| is_pet_emotion(value))
        .map(str::to_string);
    let intensity = object
        .get("intensity")
        .and_then(Value::as_str)
        .filter(|value| is_pet_intensity(value))
        .map(str::to_string);
    let duration_hint_ms = object.get("durationHintMs").and_then(Value::as_u64);
    let interrupt_policy = object
        .get("interruptPolicy")
        .and_then(Value::as_str)
        .filter(|value| is_pet_interrupt_policy(value))
        .map(str::to_string);
    let fallback_emotion = object
        .get("fallbackEmotion")
        .and_then(Value::as_str)
        .filter(|value| is_pet_emotion(value))
        .map(str::to_string);
    let confidence = object
        .get("confidence")
        .and_then(Value::as_f64)
        .filter(|value| (0.0..=1.0).contains(value));

    if action_token.is_none()
        && emotion.is_none()
        && intensity.is_none()
        && duration_hint_ms.is_none()
        && interrupt_policy.is_none()
        && fallback_emotion.is_none()
        && confidence.is_none()
    {
        return None;
    }

    Some(OpenAiPetActionSuggestion {
        action_token,
        emotion,
        intensity,
        duration_hint_ms,
        interrupt_policy,
        fallback_emotion,
        confidence,
    })
}

pub(crate) fn is_pet_emotion(value: &str) -> bool {
    matches!(
        value,
        "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
    )
}

pub(crate) fn is_pet_intensity(value: &str) -> bool {
    matches!(value, "low" | "medium" | "high")
}

pub(crate) fn is_pet_interrupt_policy(value: &str) -> bool {
    matches!(value, "never" | "if-idle" | "if-lower-priority")
}

pub(crate) fn extract_openai_responses_stream_text(body: &str) -> Option<String> {
    let mut deltas = Vec::new();
    let mut done_text: Option<String> = None;

    for line in body.lines() {
        let Some(data) = line.strip_prefix("data: ") else {
            continue;
        };
        let Ok(event) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        let event_type = event.get("type").and_then(Value::as_str);

        if event_type == Some("response.output_text.delta") {
            if let Some(delta) = event.get("delta").and_then(Value::as_str) {
                deltas.push(delta.to_string());
            }
            continue;
        }

        if event_type == Some("response.output_text.done") {
            done_text = event
                .get("text")
                .and_then(Value::as_str)
                .map(str::to_string);
        }
    }

    let text = if deltas.is_empty() {
        done_text.unwrap_or_default()
    } else {
        deltas.join("")
    };

    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}
