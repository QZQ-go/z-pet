use super::*;
use serde_json::Value;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};
use std::{collections::HashMap, fs, path::PathBuf};

static TEST_ROOT_COUNTER: AtomicU64 = AtomicU64::new(0);
const EXPANDED_EXPRESSION_ACTION_TOKEN_FIXTURES: &[(&str, &str)] = &[
    ("expression-happy", "happy"),
    ("expression-sleepy", "sleepy"),
    ("expression-smug", "neutral"),
    ("expression-confused", "confused"),
];
const TEST_IMAGE_DATA_URL: &str = "data:image/png;base64,c2tldGNo";

fn create_test_root() -> PathBuf {
    let counter = TEST_ROOT_COUNTER.fetch_add(1, Ordering::Relaxed);
    let unique_name = format!(
        "z-pet-test-{}-{}-{}",
        std::process::id(),
        counter,
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system time should be after unix epoch")
            .as_nanos()
    );
    let root = std::env::temp_dir().join(unique_name);
    fs::create_dir_all(&root).expect("test root should be created");
    root
}

fn test_image_chat_message() -> AiTextOnlyChatMessage {
    AiTextOnlyChatMessage {
        role: "user".to_string(),
        content: "看看这张图".to_string(),
        parts: vec![
            AiChatMessagePart::Text {
                text: "看看这张图".to_string(),
            },
            AiChatMessagePart::Image {
                attachment_id: "attachment-1".to_string(),
                media_type: "image/png".to_string(),
                name: "sketch.png".to_string(),
                size_bytes: 6,
                width: Some(640),
                height: Some(480),
                data_url: Some(TEST_IMAGE_DATA_URL.to_string()),
            },
        ],
    }
}

fn test_image_part(index: usize) -> AiChatMessagePart {
    AiChatMessagePart::Image {
        attachment_id: format!("attachment-{}", index),
        media_type: "image/png".to_string(),
        name: format!("sketch-{}.png", index),
        size_bytes: 6,
        width: Some(640),
        height: Some(480),
        data_url: Some(TEST_IMAGE_DATA_URL.to_string()),
    }
}

// ZP-2026-0093：`ai_discover_models` 的 IPC wire tag 必须与前端
// `AiModelDiscoveryConfig` TS 类型一致（`openai-models`）；kebab-case 推导的
// `open-ai-models` 会让真实控制台刷新全部被反序列化拒绝（发行 E2E 捕获）。
#[test]
fn model_discovery_config_accepts_frontend_wire_tags() {
    let frontend = serde_json::from_str::<AiModelDiscoveryConfig>(r#"{"type":"openai-models"}"#)
        .expect("frontend wire tag must deserialize");
    assert!(matches!(
        frontend,
        AiModelDiscoveryConfig::OpenAiModels { path: None }
    ));

    let with_path = serde_json::from_str::<AiModelDiscoveryConfig>(
        r#"{"type":"openai-models","path":"/models"}"#,
    )
    .expect("frontend wire tag with path must deserialize");
    assert!(matches!(
        with_path,
        AiModelDiscoveryConfig::OpenAiModels { path: Some(_) }
    ));

    let legacy = serde_json::from_str::<AiModelDiscoveryConfig>(r#"{"type":"open-ai-models"}"#)
        .expect("legacy kebab-case tag stays accepted as alias");
    assert!(matches!(
        legacy,
        AiModelDiscoveryConfig::OpenAiModels { path: None }
    ));

    let none = serde_json::from_str::<AiModelDiscoveryConfig>(r#"{"type":"none"}"#)
        .expect("none tag must deserialize");
    assert!(matches!(
        none,
        AiModelDiscoveryConfig::None { reason: None }
    ));
}

#[test]
fn native_api_format_resolver_tracks_provider_preset_defaults() {
    let cases = [
        ("openai", None, "ai-sdk-adapter-fallback"),
        ("openrouter", None, "ai-sdk-adapter-fallback"),
        ("openai-compatible", None, "openai-responses"),
        (
            "openai-compatible",
            Some("openai-chat-completions"),
            "openai-chat-completions",
        ),
        (
            "openai-compatible",
            Some("anthropic-messages"),
            "anthropic-messages",
        ),
        (
            "openai-compatible",
            Some("gemini-generate-content"),
            "gemini-generate-content",
        ),
        ("anthropic", None, "anthropic-messages"),
        (
            "anthropic",
            Some("ai-sdk-adapter-fallback"),
            "ai-sdk-adapter-fallback",
        ),
        ("gemini", None, "gemini-generate-content"),
        (
            "gemini",
            Some("ai-sdk-adapter-fallback"),
            "ai-sdk-adapter-fallback",
        ),
    ];

    for (provider_id, requested_api_format, expected_api_format) in cases {
        assert_eq!(
            resolve_native_ai_api_format(provider_id, requested_api_format.map(str::to_string),),
            expected_api_format
        );
    }
}

#[test]
fn openai_compatible_base_url_accepts_full_endpoint_urls() {
    assert_eq!(
        normalize_openai_compatible_base_url(Some(
            "https://api.example.com/v1/chat/completions".to_string()
        )),
        Some("https://api.example.com/v1".to_string())
    );
    assert_eq!(
        normalize_openai_compatible_base_url(Some(
            "https://api.example.com/v1/responses/".to_string()
        )),
        Some("https://api.example.com/v1".to_string())
    );
    assert_eq!(
        normalize_openai_compatible_base_url(Some("https://api.example.com/v1/models".to_string())),
        Some("https://api.example.com/v1".to_string())
    );
}

#[test]
fn openai_compatible_base_url_requires_an_explicit_root() {
    assert_eq!(normalize_openai_compatible_base_url(None), None);
    assert_eq!(
        normalize_openai_compatible_base_url(Some("".to_string())),
        None
    );
    assert_eq!(
        normalize_openai_compatible_base_url(Some("   ".to_string())),
        None
    );
    assert_eq!(redact_ai_connection_base_url(None), None);
    assert_eq!(
        resolve_ai_models_base_url("openai", None).as_deref(),
        Some("https://api.openai.com/v1")
    );
    assert_eq!(
        resolve_ai_models_base_url("openrouter", None).as_deref(),
        Some("https://openrouter.ai/api/v1")
    );
    assert_eq!(resolve_ai_models_base_url("openai-compatible", None), None);
}

#[test]
fn openai_compatible_base_url_rejects_embedded_credentials_and_url_suffixes() {
    for value in [
        "https://user:pass@api.example.com/v1",
        "https://api.example.com/v1?api_key=secret",
        "https://api.example.com/v1#responses",
    ] {
        assert_eq!(
            normalize_openai_compatible_base_url(Some(value.to_string())),
            None,
            "unsafe API root must be rejected: {value}"
        );
    }
}

#[test]
fn openai_compatible_route_missing_base_url_guard_covers_both_openai_formats() {
    for api_format in ["openai-chat-completions", "openai-responses"] {
        assert!(openai_compatible_route_missing_base_url(
            "openai-compatible",
            api_format,
            None
        ));
        assert!(openai_compatible_route_missing_base_url(
            "openai-compatible",
            api_format,
            Some("   ")
        ));
        assert!(!openai_compatible_route_missing_base_url(
            "openai-compatible",
            api_format,
            Some("https://api.example.com/v1")
        ));
    }
    // Other routes keep their own official defaults and are not affected.
    assert!(!openai_compatible_route_missing_base_url(
        "openai-compatible",
        "anthropic-messages",
        None
    ));
    assert!(!openai_compatible_route_missing_base_url(
        "anthropic",
        "anthropic-messages",
        None
    ));
    assert!(!openai_compatible_route_missing_base_url(
        "gemini",
        "gemini-generate-content",
        None
    ));
}

#[test]
fn native_chat_without_openai_base_url_fails_with_missing_base_url() {
    for api_format in ["openai-chat-completions", "openai-responses"] {
        let result = tauri::async_runtime::block_on(ai_complete_text_chat(
            "openai-compatible".to_string(),
            "llama3.2".to_string(),
            Some(api_format.to_string()),
            None,
            Some("none".to_string()),
            None,
            Some(false),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            }],
            None,
        ));

        let error = result.expect_err("missing root should fail before any request");
        assert_eq!(error.kind, "missing-base-url");
        assert_eq!(error.source, "native-runner");
        assert_eq!(
            error.diagnostic_summary.cause_code,
            Some("missing-base-url".to_string())
        );
        assert_eq!(error.diagnostic_summary.base_url_origin, None);
    }
}

#[test]
fn connection_test_without_openai_base_url_reports_missing_base_url() {
    for api_format in ["openai-chat-completions", "openai-responses"] {
        let diagnostic = tauri::async_runtime::block_on(connection_tests::ai_test_connection(
            "openai-compatible".to_string(),
            "llama3.2".to_string(),
            Some(api_format.to_string()),
            None,
            Some("none".to_string()),
            None,
            None,
        ))
        .expect("connection test should return a diagnostic");

        assert!(!diagnostic.ok);
        assert_eq!(diagnostic.error_kind, Some("missing-base-url".to_string()));
        assert_eq!(diagnostic.status_code, None);
        assert_eq!(diagnostic.base_url, None);
    }
}

#[test]
fn connection_test_diagnostic_summary_keeps_route_facts_without_secret_payload() {
    let diagnostic = AiConnectionDiagnostic {
        ok: false,
        provider_id: "openai-compatible".to_string(),
        model_id: "fixture-model".to_string(),
        base_url: Some("https://api.example.test/v1".to_string()),
        api_format: "openai-chat-completions".to_string(),
        endpoint_kind: "chat-completions".to_string(),
        credential_source: "z-pet-local-file".to_string(),
        status_code: Some(401),
        error_kind: Some("invalid-credential".to_string()),
    };
    let payload = super::connection_test_diagnostic_payload(
        &diagnostic,
        serde_json::json!({
            "credentialPolicy": "required",
            "hasCredentialRef": true,
            "hasBaseUrl": true,
            "servicePresetId": "openai",
            "apiKey": "must-not-be-captured",
        }),
        12,
    );

    assert_eq!(payload["result"], "error");
    assert_eq!(payload["statusCode"], 401);
    assert_eq!(payload["errorKind"], "invalid-credential");
    assert_eq!(payload["servicePresetId"], "openai");
    assert!(payload.get("apiKey").is_none());
    assert!(!serde_json::to_string(&payload)
        .unwrap()
        .contains("must-not-be-captured"));
}

#[test]
fn model_discovery_without_openai_compatible_base_url_reports_missing_base_url() {
    let result = tauri::async_runtime::block_on(discover_openai_models(
        String::new(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        None,
        "/models".to_string(),
    ));

    assert!(!result.ok);
    assert_eq!(result.error_kind, Some("missing-base-url".to_string()));
    assert_eq!(result.status_code, None);
    assert_eq!(result.models.len(), 0);
}

#[test]
fn model_discovery_timestamps_use_iso8601_utc() {
    // ZP-2026-0088：lastSeenAt 使用 ISO 8601 UTC；前端不再需要理解 "unix:" 前缀。
    let stamp = current_timestamp_string();
    assert!(stamp.ends_with(".000Z"));
    assert_eq!(stamp.len(), "yyyy-mm-ddThh:mm:ss.mmmZ".len());
    assert!(stamp.starts_with("20"));
}

#[test]
fn openai_models_response_parser_dedupes_and_keeps_safe_metadata() {
    let body = serde_json::json!({
        "data": [
            {
                "id": "openai/gpt-4o-mini",
                "name": "GPT 4o Mini",
                "context_length": 128000,
                "max_completion_tokens": 16384,
                "supported_parameters": ["tools", "temperature"],
                "architecture": {
                    "input_modalities": ["text", "image"]
                }
            },
            {
                "id": "openai/gpt-4o-mini",
                "name": "Duplicate"
            },
            {
                "id": "  "
            },
            {
                "id": "local-model",
                "display_name": "Local Model",
                "supported_parameters": ["temperature"],
                "architecture": {
                    "input_modalities": ["text"]
                }
            }
        ],
        "secret": "provider body must not be surfaced"
    })
    .to_string();

    let models = parse_openai_models_response(&body);

    assert_eq!(models.len(), 2);
    assert_eq!(models[0].id, "openai/gpt-4o-mini");
    assert_eq!(models[0].display_name.as_deref(), Some("GPT 4o Mini"));
    assert_eq!(models[0].context_window_tokens, Some(128000));
    assert_eq!(models[0].max_output_tokens, Some(16384));
    assert_eq!(models[0].supports_tool_calls, Some(true));
    assert_eq!(models[0].supports_vision, Some(true));
    assert_eq!(models[1].id, "local-model");
    assert_eq!(models[1].display_name.as_deref(), Some("Local Model"));
    assert_eq!(models[1].supports_tool_calls, Some(false));
    assert_eq!(models[1].supports_vision, Some(false));
    assert!(!serde_json::to_string(&models)
        .expect("models should serialize")
        .contains("provider body must not be surfaced"));
}

#[test]
fn ai_model_discovery_path_normalizes_relative_paths_and_rejects_urls() {
    assert_eq!(
        normalize_ai_model_discovery_path(Some("models".to_string())).unwrap(),
        "/models"
    );
    assert_eq!(
        normalize_ai_model_discovery_path(Some("/models/".to_string())).unwrap(),
        "/models"
    );
    assert_eq!(
        normalize_ai_model_discovery_path(Some("/v1/models".to_string())).unwrap(),
        "/v1/models"
    );
    assert_eq!(
        normalize_ai_model_discovery_path(Some("https://api.example.com/models".to_string())),
        Err("unsupported-capability".to_string())
    );
    assert_eq!(
        normalize_ai_model_discovery_path(Some("/models?api_key=secret".to_string())),
        Err("unsupported-capability".to_string())
    );
}

#[test]
fn openai_model_discovery_strips_copied_chat_completions_endpoint() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1/chat/completions",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"deepseek-v4-flash","name":"DeepSeek V4 Flash"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(discover_openai_models(
        "test-key".to_string(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        Some(base_url),
        "/models".to_string(),
    ));

    assert!(result.ok);
    assert_eq!(result.models[0].id, "deepseek-v4-flash");
    assert_eq!(result.endpoint_path.as_deref(), Some("GET /models"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/models");
    server.join().expect("test server should finish");
}

#[test]
fn openai_model_discovery_uses_explicit_strategy_path() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1/chat/completions",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"custom-model"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(discover_openai_models(
        "test-key".to_string(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        Some(base_url),
        "/catalog/models".to_string(),
    ));

    assert!(result.ok);
    assert_eq!(result.endpoint_path.as_deref(), Some("GET /catalog/models"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/catalog/models");
    server.join().expect("test server should finish");
}

#[test]
fn openai_model_discovery_without_key_omits_authorization_header() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"llama3.2"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(discover_openai_models(
        String::new(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        Some(base_url),
        "/models".to_string(),
    ));

    assert!(result.ok);
    assert_eq!(result.models[0].id, "llama3.2");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/models");
    assert!(!request.headers.contains("authorization: bearer"));
    server.join().expect("test server should finish");
}

#[test]
fn unsupported_model_discovery_strategy_returns_before_credentials() {
    let result = tauri::async_runtime::block_on(ai_discover_models(
        "anthropic".to_string(),
        Some("anthropic-messages".to_string()),
        Some("ai-connection:missing".to_string()),
        None,
        None,
        Some("https://api.anthropic.com/v1".to_string()),
        Some(AiModelDiscoveryConfig::None {
            reason: Some("manual".to_string()),
        }),
        None,
    ))
    .expect("discovery command should return a result");

    assert!(!result.ok);
    assert_eq!(
        result.error_kind,
        Some("unsupported-capability".to_string())
    );
    assert_eq!(result.status_code, None);
    assert_eq!(result.endpoint_path, None);
}

#[test]
fn local_model_discovery_allows_missing_credentials_when_policy_is_none() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"llama3.2"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(ai_discover_models(
        "openai-compatible".to_string(),
        Some("openai-chat-completions".to_string()),
        Some("ai-connection:local".to_string()),
        None,
        Some("none".to_string()),
        Some(base_url),
        Some(AiModelDiscoveryConfig::OpenAiModels { path: None }),
        None,
    ))
    .expect("local discovery should return a result");

    assert!(result.ok);
    assert_eq!(result.models[0].id, "llama3.2");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/models");
    assert!(!request.headers.contains("authorization: bearer"));
    server.join().expect("test server should finish");
}

#[test]
fn suggest_pet_action_parameters_include_all_ai_callable_action_tokens() {
    let parameters = create_suggest_pet_action_parameters();

    assert_eq!(
        parameters["properties"]["actionToken"]["enum"],
        serde_json::json!(PET_ACTION_TOOL_ACTION_TOKENS)
    );
    assert!(parameters["properties"]["actionToken"]["enum"]
        .as_array()
        .expect("action token enum should be an array")
        .iter()
        .any(|token| token.as_str() == Some("expression-smug")));
}

#[test]
fn native_tool_schema_adapters_share_the_ai_callable_action_token_enum() {
    let expected = serde_json::json!(PET_ACTION_TOOL_ACTION_TOKENS);

    assert_eq!(
        create_suggest_pet_action_tool().parameters["properties"]["actionToken"]["enum"],
        expected
    );
    assert_eq!(
        create_suggest_pet_action_chat_completions_tool()
            .function
            .parameters["properties"]["actionToken"]["enum"],
        expected
    );
    assert_eq!(
        create_suggest_pet_action_anthropic_tool().input_schema["properties"]["actionToken"]
            ["enum"],
        expected
    );
    assert_eq!(
        create_suggest_pet_action_gemini_tool().function_declarations[0].parameters["properties"]
            ["actionToken"]["enum"],
        expected
    );
}

#[test]
fn native_pet_action_parsers_accept_expanded_expression_tokens_in_all_formats() {
    for (action_token, emotion) in EXPANDED_EXPRESSION_ACTION_TOKEN_FIXTURES {
        let arguments = serde_json::json!({
            "actionToken": action_token,
            "emotion": emotion,
        })
        .to_string();

        let openai_responses_body = serde_json::json!({
            "output": [{
                "type": "function_call",
                "name": "suggest_pet_action",
                "arguments": arguments,
            }]
        })
        .to_string();
        assert_eq!(
            extract_openai_pet_action_suggestions(&openai_responses_body)[0].action_token,
            Some((*action_token).to_string()),
            "OpenAI Responses parser should accept {action_token}"
        );

        let chat_completions_body = serde_json::json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "tool_calls": [{
                        "type": "function",
                        "function": {
                            "name": "suggest_pet_action",
                            "arguments": arguments,
                        }
                    }]
                }
            }]
        })
        .to_string();
        let chat_completions_response: OpenAiChatCompletionsResponse =
            serde_json::from_str(&chat_completions_body).expect("fixture should parse");
        assert_eq!(
            extract_openai_chat_completions_pet_action_suggestions(&chat_completions_response)[0]
                .action_token,
            Some((*action_token).to_string()),
            "OpenAI chat-completions parser should accept {action_token}"
        );

        let anthropic_body = format!(
                "event: content_block_start\ndata: {}\n\nevent: content_block_delta\ndata: {}\n\nevent: content_block_stop\ndata: {{\"type\":\"content_block_stop\",\"index\":1}}\n\n",
                serde_json::json!({
                    "type": "content_block_start",
                    "index": 1,
                    "content_block": {
                        "type": "tool_use",
                        "id": "toolu_1",
                        "name": "suggest_pet_action",
                        "input": {},
                    },
                }),
                serde_json::json!({
                    "type": "content_block_delta",
                    "index": 1,
                    "delta": {
                        "type": "input_json_delta",
                        "partial_json": arguments,
                    },
                })
            );
        assert_eq!(
            extract_anthropic_pet_action_suggestions(&anthropic_body)[0].action_token,
            Some((*action_token).to_string()),
            "Anthropic Messages parser should accept {action_token}"
        );

        let gemini_body = format!(
            "data: {}\n\n",
            serde_json::json!({
                "candidates": [{
                    "content": {
                        "role": "model",
                        "parts": [{
                            "functionCall": {
                                "name": "suggest_pet_action",
                                "args": {
                                    "actionToken": action_token,
                                    "emotion": emotion,
                                },
                            },
                        }],
                    },
                }],
            })
        );
        assert_eq!(
            extract_gemini_pet_action_suggestions(&gemini_body)[0].action_token,
            Some((*action_token).to_string()),
            "Gemini GenerateContent parser should accept {action_token}"
        );
    }
}

#[test]
fn native_pet_action_parsers_ignore_malformed_tool_arguments() {
    let openai_responses_body = "{\"output\":[{\"type\":\"function_call\",\"name\":\"suggest_pet_action\",\"arguments\":\"not-json\"}]}";
    assert!(extract_openai_pet_action_suggestions(openai_responses_body).is_empty());

    let chat_completions_response: OpenAiChatCompletionsResponse = serde_json::from_str(
            r#"{"choices":[{"message":{"role":"assistant","tool_calls":[{"type":"function","function":{"name":"suggest_pet_action","arguments":"not-json"}}]}}]}"#,
        )
        .expect("fixture should parse");
    assert!(
        extract_openai_chat_completions_pet_action_suggestions(&chat_completions_response)
            .is_empty()
    );

    let anthropic_body = "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":1,\"content_block\":{\"type\":\"tool_use\",\"id\":\"toolu_1\",\"name\":\"suggest_pet_action\",\"input\":{}}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"not-json\"}}\n\nevent: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":1}\n\n";
    assert!(extract_anthropic_pet_action_suggestions(anthropic_body).is_empty());

    let gemini_body = r#"data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"suggest_pet_action","args":"not-an-object"}}]}}]}"#;
    assert!(extract_gemini_pet_action_suggestions(gemini_body).is_empty());
}

#[test]
fn local_credentials_file_round_trips_sanitized_provider_keys() {
    let root = create_test_root();
    let credential_root = root.join(AI_LOCAL_CREDENTIALS_DIRECTORY);
    fs::create_dir_all(&credential_root).expect("credential root should be created");
    let path = credential_root.join(AI_LOCAL_CREDENTIALS_FILE);
    let mut credentials = HashMap::new();
    credentials.insert("openai".to_string(), " stored-openai-key ".to_string());
    credentials.insert("anthropic".to_string(), "   ".to_string());

    write_local_credentials_file(&path, credentials).expect("credentials should be written");

    let stored = fs::read_to_string(&path).expect("credentials file should exist");
    assert!(stored.contains("\"version\": 1"));
    assert!(stored.contains("\"providers\""));
    assert!(stored.contains("stored-openai-key"));
    assert!(!stored.contains(" stored-openai-key "));
    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn local_credentials_file_round_trips_opencode_go_provider_keys() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    let mut credentials = HashMap::new();
    credentials.insert(
        "opencode-go".to_string(),
        " stored-opencode-go-key ".to_string(),
    );

    write_local_credentials_file(&path, credentials).expect("credentials should be written");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([(
            "opencode-go".to_string(),
            "stored-opencode-go-key".to_string()
        )])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn local_credentials_file_round_trips_connection_refs_and_legacy_provider_fallback() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    let mut credentials = HashMap::new();
    credentials.insert(
        "ai-connection:icu".to_string(),
        " stored-icu-key ".to_string(),
    );
    credentials.insert(
        "openai-compatible".to_string(),
        " stored-compatible-key ".to_string(),
    );

    write_local_credentials_file(&path, credentials).expect("credentials should be written");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([
            (
                "ai-connection:icu".to_string(),
                "stored-icu-key".to_string()
            ),
            (
                "openai-compatible".to_string(),
                "stored-compatible-key".to_string()
            ),
        ])
    );

    let mut read_credentials =
        read_local_credentials_file(&path).expect("credentials should be read");
    assert_eq!(
        read_credentials.remove("ai-connection:icu"),
        Some("stored-icu-key".to_string())
    );
    assert_eq!(
        read_credentials.remove("openai-compatible"),
        Some("stored-compatible-key".to_string())
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn local_credentials_file_ignores_unknown_blank_and_non_api_key_entries() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    fs::write(
        &path,
        r#"{
  "version": 1,
  "providers": {
    "openai": { "type": "apiKey", "value": " stored-openai-key " },
    "anthropic": { "type": "apiKey", "value": "   " },
    "gemini": { "type": "oauth", "value": "ignored-token" },
    "unknown": { "type": "apiKey", "value": "ignored-key" }
  }
}
"#,
    )
    .expect("credentials fixture should be written");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn local_credentials_read_rejects_symlinked_parent_directory() {
    let root = create_test_root();
    let real_credentials_root = root.join("real-zpet");
    fs::create_dir_all(&real_credentials_root).expect("real credentials dir should exist");
    let symlink_credentials_root = root.join(AI_LOCAL_CREDENTIALS_DIRECTORY);

    #[cfg(unix)]
    std::os::unix::fs::symlink(&real_credentials_root, &symlink_credentials_root)
        .expect("credentials dir symlink should be created");
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(&real_credentials_root, &symlink_credentials_root)
        .expect("credentials dir symlink should be created");

    let path = symlink_credentials_root.join(AI_LOCAL_CREDENTIALS_FILE);
    fs::write(
        real_credentials_root.join(AI_LOCAL_CREDENTIALS_FILE),
        r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"stored-openai-key"}}}"#,
    )
    .expect("credentials fixture should be written through real directory");

    assert!(read_local_credentials_file(&path).is_err());

    let _ = fs::remove_dir_all(root);
}

#[test]
#[cfg(unix)]
fn local_credentials_read_tightens_existing_file_and_directory_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    fs::write(
        &path,
        r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"stored-openai-key"}}}"#,
    )
    .expect("credentials fixture should be written");
    fs::set_permissions(&root, fs::Permissions::from_mode(0o755))
        .expect("wide directory permissions should be set");
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644))
        .expect("wide file permissions should be set");

    let credentials = read_local_credentials_file(&path).expect("credentials should be read");

    assert_eq!(
        credentials,
        HashMap::from([("openai".to_string(), "stored-openai-key".to_string())])
    );
    assert_eq!(
        fs::metadata(&root)
            .expect("directory metadata should be readable")
            .permissions()
            .mode()
            & 0o777,
        0o700,
    );
    assert_eq!(
        fs::metadata(&path)
            .expect("file metadata should be readable")
            .permissions()
            .mode()
            & 0o777,
        0o600,
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_intent_save_writes_single_entry_and_blank_value_deletes() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([("openai".to_string(), "existing-key".to_string())]),
    )
    .expect("credentials should be written");

    ai_save_local_credential_to_file(&path, "ai-connection:icu", " icu-key ")
        .expect("single credential should be saved");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([
            ("openai".to_string(), "existing-key".to_string()),
            ("ai-connection:icu".to_string(), "icu-key".to_string()),
        ])
    );

    ai_save_local_credential_to_file(&path, "ai-connection:icu", "   ")
        .expect("blank credential should delete the ref");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([("openai".to_string(), "existing-key".to_string())])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_intent_delete_removes_connection_ref_and_legacy_provider_key() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([
            ("ai-connection:icu".to_string(), "icu-key".to_string()),
            ("openai-compatible".to_string(), "legacy-key".to_string()),
            ("openai".to_string(), "unrelated-key".to_string()),
        ]),
    )
    .expect("credentials should be written");

    ai_delete_local_credential_from_file(&path, "ai-connection:icu", Some("openai-compatible"))
        .expect("credential deletion should succeed");

    assert_eq!(
        read_local_credentials_file(&path).expect("credentials should be read"),
        HashMap::from([("openai".to_string(), "unrelated-key".to_string())])
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_intent_list_refs_returns_sorted_refs_without_values() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([
            ("openai".to_string(), "openai-key".to_string()),
            ("ai-connection:work".to_string(), "work-key".to_string()),
            ("anthropic".to_string(), "anthropic-key".to_string()),
        ]),
    )
    .expect("credentials should be written");

    let refs = ai_list_local_credential_refs_from_file(&path).expect("refs should be listed");

    assert_eq!(
        refs,
        vec![
            "ai-connection:work".to_string(),
            "anthropic".to_string(),
            "openai".to_string(),
        ]
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_intent_save_rejects_unsupported_refs() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);

    assert!(ai_save_local_credential_to_file(&path, "ai-connection:", "key").is_err());
    assert!(ai_save_local_credential_to_file(&path, "not a ref!", "key").is_err());
    assert!(read_local_credentials_file(&path)
        .expect("credentials file")
        .is_empty());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_commands_authorize_only_intended_windows() {
    // 保存 / 删除 / 列出只属于设置表面（控制台）、主窗口 E2E 视图与
    // pet-lab（hatch provider 账号凭据维护，只写不读）。
    assert!(authorize_ai_credential_mutation("pet-console").is_ok());
    assert!(authorize_ai_credential_mutation("main").is_ok());
    assert!(authorize_ai_credential_mutation("pet-lab").is_ok());
    for label in [
        "pet-chat",
        "pet-story",
        "pet-quick-input",
        "pet-gallery-preview",
        "pet-resize-editor",
        "pet-assistant-space",
        "remote",
    ] {
        assert!(authorize_ai_credential_mutation(label).is_err(), "{label}");
    }

    // 单项明文解析只属于发起 provider 请求的窗口。
    for label in ["main", "pet-chat", "pet-quick-input", "pet-story"] {
        assert!(authorize_ai_credential_resolution(label).is_ok(), "{label}");
    }
    for label in [
        "pet-console",
        "pet-gallery-preview",
        "pet-lab",
        "pet-resize-editor",
        "pet-assistant-space",
        "remote",
    ] {
        assert!(
            authorize_ai_credential_resolution(label).is_err(),
            "{label}"
        );
    }
}

#[test]
fn credential_storage_health_reports_platform_policy_and_unix_permissions() {
    let root = create_test_root();
    let credential_root = root.join(AI_LOCAL_CREDENTIALS_DIRECTORY);
    fs::create_dir_all(&credential_root).expect("credential root should be created");
    fs::write(
        credential_root.join(AI_LOCAL_CREDENTIALS_FILE),
        r#"{"version":1,"providers":{"openai":{"type":"apiKey","value":"k"}}}"#,
    )
    .expect("credentials fixture should be written");

    let health =
        credential_storage_health_at(&credential_root).expect("storage health should be readable");

    assert_eq!(health.platform, std::env::consts::OS);
    assert_eq!(health.policy, credential_storage_policy());
    assert_eq!(health.risk_notice, credential_storage_risk_notice());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        // 健康检查必须如实报告实测权限（fixture 未经过应用收紧路径），
        // 而不是静默乐观。
        let actual_directory_mode = fs::metadata(&credential_root)
            .expect("credential root metadata")
            .permissions()
            .mode()
            & 0o777;
        let actual_file_mode = fs::metadata(credential_root.join(AI_LOCAL_CREDENTIALS_FILE))
            .expect("credentials file metadata")
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(
            health.directory_private,
            Some(actual_directory_mode == 0o700)
        );
        assert_eq!(health.file_private, Some(actual_file_mode == 0o600));

        // 经过应用写路径后权限被强制收紧为 0700/0600。
        write_local_credentials_file(
            &credential_root.join(AI_LOCAL_CREDENTIALS_FILE),
            HashMap::from([("openai".to_string(), "k".to_string())]),
        )
        .expect("credentials should be written through the app path");
        let tightened = credential_storage_health_at(&credential_root).unwrap();
        assert_eq!(tightened.directory_private, Some(true));
        assert_eq!(tightened.file_private, Some(true));
    }
    #[cfg(windows)]
    {
        assert_eq!(health.directory_private, None);
        assert_eq!(health.file_private, None);
        assert_eq!(health.policy, "windows-user-profile-acl");
        assert_eq!(
            health.risk_notice,
            "windows-user-profile-acl-plaintext-risk"
        );
    }

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_migration_prefers_connection_ref_and_falls_back_to_legacy_provider_key() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([
            (
                "ai-connection:icu".to_string(),
                "connection-key".to_string(),
            ),
            (
                "openai-compatible".to_string(),
                "legacy-provider-key".to_string(),
            ),
        ]),
    )
    .expect("credentials should be written");

    // 连接级 ref 优先于旧 provider id key。
    let resolved = ai_get_local_credential_for_ref_from_file(
        &path,
        Some("ai-connection:icu".to_string()),
        "openai-compatible".to_string(),
        None,
    )
    .expect("credential should resolve");
    assert_eq!(resolved.as_deref(), Some("connection-key"));

    // 未保存连接级 key 时回退到旧 provider id key（迁移期语义）。
    let fallback = ai_get_local_credential_for_ref_from_file(
        &path,
        Some("ai-connection:work".to_string()),
        "openai-compatible".to_string(),
        None,
    )
    .expect("credential should resolve via fallback");
    assert_eq!(fallback.as_deref(), Some("legacy-provider-key"));

    // 显式删除连接级 ref + legacy key 后，两者都不再可用。
    ai_delete_local_credential_from_file(&path, "ai-connection:icu", Some("openai-compatible"))
        .expect("credential deletion should succeed");
    let after_delete = read_local_credentials_file(&path).expect("credentials should be read");
    assert!(after_delete.is_empty());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn credential_lookup_rejects_non_provider_legacy_fallback_refs() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([(
            "ai-connection:other".to_string(),
            "other-connection-key".to_string(),
        )]),
    )
    .expect("credentials should be written");

    let result = ai_get_local_credential_for_ref_from_file(
        &path,
        None,
        "openai-compatible".to_string(),
        Some("ai-connection:other".to_string()),
    );

    assert_eq!(result, Err("Unsupported AI provider".to_string()));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn wecode_model_candidates_try_prefixed_and_direct_model_ids() {
    assert_eq!(
        wecode_model_candidates("openai/gpt-5.5"),
        vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()]
    );
    assert_eq!(
        wecode_model_candidates("gpt-5.5"),
        vec!["gpt-5.5".to_string(), "openai/gpt-5.5".to_string()]
    );
    assert_eq!(
        wecode_model_candidates("custom-model"),
        vec!["custom-model".to_string()]
    );
}

#[test]
fn http_400_errors_are_classified_by_body_instead_of_provider_availability() {
    assert_eq!(
        map_ai_http_status(
            reqwest::StatusCode::BAD_REQUEST,
            "{\"error\":\"model gpt-5.5 does not exist\"}"
        ),
        "model-unavailable"
    );
    assert_eq!(
        map_ai_http_status(
            reqwest::StatusCode::BAD_REQUEST,
            "{\"error\":\"unsupported parameter reasoning\"}"
        ),
        "unsupported-capability"
    );
}

#[test]
fn http_500_errors_remain_provider_unavailable_even_when_body_mentions_model() {
    assert_eq!(
        map_ai_http_status(
            reqwest::StatusCode::INTERNAL_SERVER_ERROR,
            "{\"error\":\"upstream model worker crashed\"}"
        ),
        "provider-unavailable"
    );
}

#[test]
fn openai_compatible_chat_uses_responses_api_and_retries_prefixed_model_after_404() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            404,
            "{\"error\":\"missing model\"}",
            &request_sender,
        );
        respond_to_chat_request(
            &listener,
            200,
            "{\"output\":[{\"content\":[{\"type\":\"output_text\",\"text\":\"fallback works\"}]}]}",
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
        "test-key".to_string(),
        "openai/gpt-5.5".to_string(),
        Some(base_url),
        vec![
            AiTextOnlyChatMessage {
                role: "system".to_string(),
                content: "你是桌宠小助手".to_string(),
                ..Default::default()
            },
            AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            },
        ],
        false,
    ));

    assert_eq!(
        result.expect("fallback request should succeed").text,
        "fallback works"
    );
    let first_request = request_receiver
        .recv()
        .expect("first request should be captured");
    let second_request = request_receiver
        .recv()
        .expect("second request should be captured");
    assert_eq!(first_request.path, "/v1/responses");
    assert_eq!(second_request.path, "/v1/responses");
    assert!(first_request.headers.contains("user-agent: z-pet/0.1.0"));
    assert_eq!(first_request.body["model"], "gpt-5.5");
    assert_eq!(second_request.body["model"], "openai/gpt-5.5");
    assert_eq!(second_request.body["instructions"], "你是桌宠小助手");
    assert_eq!(second_request.body["input"][0]["role"], "user");
    assert_eq!(
        second_request.body["input"][0]["content"][0],
        serde_json::json!({
            "type": "input_text",
            "text": "hello",
        })
    );
    assert_eq!(
        second_request.body["input"]
            .as_array()
            .expect("input should be an array")
            .len(),
        1
    );
    assert_eq!(second_request.body["reasoning"]["effort"], "high");
    assert_eq!(second_request.body["store"], false);
    assert_eq!(second_request.body["stream"], true);
    assert!(second_request.body.get("tools").is_none());
    assert!(second_request.body.get("messages").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn native_chat_failure_error_builds_redacted_diagnostic_summary() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            401,
            "{\"error\":\"api key is invalid\"}",
            &request_sender,
        );
    });

    let base_url_for_error = base_url.clone();
    let native_error =
        tauri::async_runtime::block_on(complete_openai_compatible_text_chat_with_credentials(
            vec!["test-key".to_string()],
            "openai/gpt-5.5".to_string(),
            Some(base_url),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            }],
            false,
        ))
        .expect_err("provider status failure should return native diagnostic error");
    let error = create_ai_chat_command_error(
        "openai-compatible",
        "openai/gpt-5.5",
        "openai-responses",
        Some(&base_url_for_error),
        native_error,
    );

    assert_eq!(error.kind, "invalid-credential");
    assert_eq!(error.source, "provider-response");
    assert_eq!(error.diagnostic_summary.provider_id, "openai-compatible");
    assert_eq!(error.diagnostic_summary.model_id, "openai/gpt-5.5");
    assert_eq!(
        error.diagnostic_summary.api_format.as_deref(),
        Some("openai-responses")
    );
    assert_eq!(
        error.diagnostic_summary.endpoint_kind.as_deref(),
        Some("responses")
    );
    assert_eq!(
        error.diagnostic_summary.credential_source.as_deref(),
        Some("z-pet-local-file")
    );
    assert_eq!(error.diagnostic_summary.status_code, Some(401));
    assert_eq!(error.diagnostic_summary.error_kind, "invalid-credential");
    assert_eq!(error.diagnostic_summary.failure_stage, "chat-request");
    assert!(!serde_json::to_string(&error)
        .expect("error should serialize")
        .contains("api key is invalid"));

    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/responses");
    server.join().expect("test server should finish");
}

#[test]
fn openai_compatible_chat_extracts_pet_action_tool_calls_from_response_output() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
                &listener,
                200,
                "{\"output\":[{\"type\":\"function_call\",\"name\":\"suggest_pet_action\",\"arguments\":\"{\\\"actionToken\\\":\\\"expression\\\",\\\"emotion\\\":\\\"happy\\\",\\\"intensity\\\":\\\"medium\\\",\\\"fallbackEmotion\\\":\\\"happy\\\",\\\"confidence\\\":0.9,\\\"tool_call_id\\\":\\\"provider-call-1\\\"}\"},{\"content\":[{\"type\":\"output_text\",\"text\":\"可以呀\"}]}]}",
                &request_sender,
            );
    });

    let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
        "test-key".to_string(),
        "gpt-5.5".to_string(),
        Some(base_url),
        vec![AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "播放动作".to_string(),
            ..Default::default()
        }],
        true,
    ))
    .expect("tool call response should succeed");

    assert_eq!(result.text, "可以呀");
    assert_eq!(result.pet_action_suggestions.len(), 1);
    assert_eq!(
        result.pet_action_suggestions[0].action_token,
        Some("expression".to_string())
    );
    assert_eq!(
        result.pet_action_suggestions[0].emotion,
        Some("happy".to_string())
    );
    assert_eq!(
        result.pet_action_suggestions[0].intensity,
        Some("medium".to_string())
    );
    assert_eq!(
        result.pet_action_suggestions[0].fallback_emotion,
        Some("happy".to_string())
    );
    assert_eq!(result.pet_action_suggestions[0].confidence, Some(0.9));
    assert!(!serde_json::to_string(&result)
        .expect("result should serialize")
        .contains("tool_call_id"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.body["tools"][0]["name"], "suggest_pet_action");
    assert!(request.body["tools"][0]["description"]
        .as_str()
        .expect("tool description should be a string")
        .contains("only when the user explicitly asks"));
    assert!(request.body["tools"][0]["description"]
        .as_str()
        .expect("tool description should be a string")
        .contains("Do not call this tool for follow-up questions"));
    assert_eq!(
        request.body["tools"][0]["parameters"]["required"],
        serde_json::json!(["actionToken"])
    );
    assert_eq!(
        request.body["tools"][0]["parameters"]["properties"]["actionToken"]["enum"],
        serde_json::json!(PET_ACTION_TOOL_ACTION_TOKENS)
    );
    server.join().expect("test server should finish");
}

#[test]
fn openai_compatible_chat_accepts_tool_only_pet_action_response() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
                &listener,
                200,
                "{\"output\":[{\"type\":\"function_call\",\"name\":\"suggest_pet_action\",\"arguments\":\"{\\\"actionToken\\\":\\\"expression\\\",\\\"emotion\\\":\\\"happy\\\",\\\"intensity\\\":\\\"medium\\\",\\\"fallbackEmotion\\\":\\\"happy\\\",\\\"confidence\\\":0.9}\"}]}",
                &request_sender,
            );
    });

    let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
        "test-key".to_string(),
        "gpt-5.5".to_string(),
        Some(base_url),
        vec![AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "播放一个表情动作".to_string(),
            ..Default::default()
        }],
        true,
    ))
    .expect("tool-only action response should not be treated as provider unavailable");

    assert_eq!(result.text, "");
    assert_eq!(result.pet_action_suggestions.len(), 1);
    assert_eq!(
        result.pet_action_suggestions[0].action_token,
        Some("expression".to_string())
    );
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.body["tools"][0]["name"], "suggest_pet_action");
    server.join().expect("test server should finish");
}

#[test]
fn openai_compatible_chat_retries_without_tools_when_endpoint_rejects_tool_parameters() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            400,
            "{\"error\":\"unsupported parameter: tools\"}",
            &request_sender,
        );
        respond_to_chat_request(
            &listener,
            200,
            "{\"output_text\":\"fallback without tools works\"}",
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
        "test-key".to_string(),
        "custom-model".to_string(),
        Some(base_url),
        vec![AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "hello".to_string(),
            ..Default::default()
        }],
        true,
    ))
    .expect("request should retry without tools");

    assert_eq!(result.text, "fallback without tools works");
    assert!(result.pet_action_suggestions.is_empty());
    let first_request = request_receiver
        .recv()
        .expect("first request should be captured");
    let second_request = request_receiver
        .recv()
        .expect("second request should be captured");
    assert_eq!(first_request.body["tools"][0]["name"], "suggest_pet_action");
    assert!(second_request.body.get("tools").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn openai_compatible_chat_retries_without_tools_when_model_rejects_tool_calling() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            400,
            "{\"error\":\"this model does not support tools\"}",
            &request_sender,
        );
        respond_to_chat_request(
            &listener,
            200,
            "{\"output_text\":\"model fallback without tools works\"}",
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
        "test-key".to_string(),
        "custom-model".to_string(),
        Some(base_url),
        vec![AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "hello".to_string(),
            ..Default::default()
        }],
        true,
    ))
    .expect("model tool rejection should retry without tools");

    assert_eq!(result.text, "model fallback without tools works");
    let first_request = request_receiver
        .recv()
        .expect("first request should be captured");
    let second_request = request_receiver
        .recv()
        .expect("second request should be captured");
    assert_eq!(first_request.body["tools"][0]["name"], "suggest_pet_action");
    assert!(second_request.body.get("tools").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn openai_compatible_chat_collects_responses_stream_text_events() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
                &listener,
                200,
                "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"你\"}\n\nevent: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"好\"}\n\nevent: response.completed\ndata: {\"type\":\"response.completed\"}\n\n",
                &request_sender,
            );
    });

    let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
        "test-key".to_string(),
        "gpt-5.5".to_string(),
        Some(base_url),
        vec![AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "hello".to_string(),
            ..Default::default()
        }],
        false,
    ));

    assert_eq!(
        result.expect("stream text should be collected").text,
        "你好"
    );
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/responses");
    assert_eq!(request.body["instructions"], "You are a z-pet assistant.");
    assert_eq!(request.body["stream"], true);
    server.join().expect("test server should finish");
}

#[test]
fn openai_responses_chat_sends_image_parts_without_messages_payload() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            "{\"output_text\":\"看到了\"}",
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(complete_openai_compatible_text_chat(
        "test-key".to_string(),
        "vision-model".to_string(),
        Some(base_url),
        vec![test_image_chat_message()],
        false,
    ))
    .expect("OpenAI Responses image request should succeed");

    assert_eq!(result.text, "看到了");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(
        request.body["input"][0]["content"][0],
        serde_json::json!({
            "type": "input_text",
            "text": "看看这张图",
        })
    );
    assert_eq!(
        request.body["input"][0]["content"][1],
        serde_json::json!({
            "type": "input_image",
            "image_url": TEST_IMAGE_DATA_URL,
        })
    );
    assert!(request.body.get("messages").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn native_chat_rejects_too_many_image_parts_before_provider_request() {
    let message = AiTextOnlyChatMessage {
        role: "user".to_string(),
        content: "看看这些图".to_string(),
        parts: vec![
            AiChatMessagePart::Text {
                text: "看看这些图".to_string(),
            },
            test_image_part(1),
            test_image_part(2),
            test_image_part(3),
            test_image_part(4),
            test_image_part(5),
        ],
    };

    let result = tauri::async_runtime::block_on(ai_complete_text_chat(
        "openai-compatible".to_string(),
        "vision-model".to_string(),
        None,
        None,
        None,
        Some("https://api.example.com/v1".to_string()),
        Some(false),
        vec![message],
        None,
    ));

    assert_eq!(
        result.expect_err("too many image parts should fail").kind,
        "unsupported-capability"
    );
}

#[test]
fn anthropic_messages_chat_uses_messages_payload_and_collects_stream_events() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
                &listener,
                200,
                "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"你\"}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"好\"}}\n\nevent: message_stop\ndata: {\"type\":\"message_stop\"}\n\n",
                &request_sender,
            );
    });

    let result = tauri::async_runtime::block_on(complete_anthropic_messages_text_chat(
        "test-key".to_string(),
        "claude-sonnet-4-5".to_string(),
        Some(base_url),
        vec![
            AiTextOnlyChatMessage {
                role: "system".to_string(),
                content: "你是桌宠小助手".to_string(),
                ..Default::default()
            },
            AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            },
        ],
        false,
    ))
    .expect("Anthropic stream text should succeed");

    assert_eq!(result.text, "你好");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/messages");
    assert!(request.headers.contains("x-api-key: test-key"));
    assert!(request.headers.contains("anthropic-version: 2023-06-01"));
    assert_eq!(request.body["model"], "claude-sonnet-4-5");
    assert_eq!(request.body["system"], "你是桌宠小助手");
    assert_eq!(request.body["messages"][0]["role"], "user");
    assert_eq!(
        request.body["messages"][0]["content"][0],
        serde_json::json!({
            "type": "text",
            "text": "hello",
        })
    );
    assert_eq!(request.body["stream"], true);
    assert!(request.body.get("tools").is_none());
    assert!(request.body.get("input").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn anthropic_messages_chat_sends_image_content_blocks() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"content":[{"type":"text","text":"看到了"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(complete_anthropic_messages_text_chat(
        "test-key".to_string(),
        "claude-sonnet-4-5".to_string(),
        Some(base_url),
        vec![test_image_chat_message()],
        false,
    ))
    .expect("Anthropic image request should succeed");

    assert_eq!(result.text, "看到了");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(
        request.body["messages"][0]["content"][0],
        serde_json::json!({
            "type": "text",
            "text": "看看这张图",
        })
    );
    assert_eq!(
        request.body["messages"][0]["content"][1],
        serde_json::json!({
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": "image/png",
                "data": "c2tldGNo",
            },
        })
    );
    server.join().expect("test server should finish");
}

#[test]
fn anthropic_messages_chat_extracts_tool_use_without_raw_provider_payload() {
    let body = "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":1,\"content_block\":{\"type\":\"tool_use\",\"id\":\"toolu_1\",\"name\":\"suggest_pet_action\",\"input\":{}}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"{\\\"actionToken\\\":\\\"expression\\\",\"}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"\\\"emotion\\\":\\\"happy\\\",\\\"confidence\\\":0.9}\"}}\n\nevent: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":1}\n\n";

    let suggestions = extract_anthropic_pet_action_suggestions(body);

    assert_eq!(suggestions.len(), 1);
    assert_eq!(suggestions[0].action_token, Some("expression".to_string()));
    assert_eq!(suggestions[0].emotion, Some("happy".to_string()));
    assert_eq!(suggestions[0].confidence, Some(0.9));
    assert!(!serde_json::to_string(&suggestions)
        .expect("suggestions should serialize")
        .contains("toolu_1"));
}

#[test]
fn opencode_go_chat_uses_native_chat_completions_payload_without_pet_action_tool_by_default() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/zen/go/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"native opencode works"}}]}"#,
            &request_sender,
        );
    });

    let result =
        tauri::async_runtime::block_on(complete_openai_chat_completions_text_chat_at_base_url(
            "test-key".to_string(),
            "deepseek-v4-flash".to_string(),
            base_url.clone(),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            }],
            false,
        ));

    assert_eq!(
        result.expect("OpenCode Go chat should succeed").text,
        "native opencode works"
    );
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/zen/go/v1/chat/completions");
    assert!(request.headers.contains("user-agent: z-pet/0.1.0"));
    assert_eq!(request.body["model"], "deepseek-v4-flash");
    assert_eq!(request.body["messages"][0]["role"], "user");
    assert_eq!(request.body["messages"][0]["content"], "hello");
    assert_eq!(request.body["stream"], false);
    assert!(request.body.get("input").is_none());
    assert!(request.body.get("tools").is_none());
    assert!(request.body.get("max_tokens").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn opencode_go_session_header_is_scoped_to_the_go_api_root() {
    assert_eq!(
        opencode_go_session_header("https://opencode.ai/zen/go/v1"),
        Some("z-pet")
    );
    assert_eq!(
        opencode_go_session_header("https://opencode.ai/zen/go/v1/chat/completions"),
        Some("z-pet")
    );
    assert_eq!(
        opencode_go_session_header("https://opencode.ai/zen/v1"),
        None
    );
}

#[test]
fn local_chat_command_allows_missing_credentials_when_policy_is_none() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"local works"}}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(ai_complete_text_chat(
        "openai-compatible".to_string(),
        "llama3.2".to_string(),
        Some("openai-chat-completions".to_string()),
        Some("ai-connection:local".to_string()),
        Some("none".to_string()),
        Some(base_url),
        Some(false),
        vec![AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "hello".to_string(),
            ..Default::default()
        }],
        None,
    ));

    assert_eq!(
        result.expect("local chat should succeed").text,
        "local works"
    );
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/chat/completions");
    assert!(!request.headers.contains("authorization: bearer"));
    server.join().expect("test server should finish");
}

#[test]
fn openai_chat_completions_chat_sends_image_url_parts() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"看到了"}}]}"#,
            &request_sender,
        );
    });

    let result =
        tauri::async_runtime::block_on(complete_openai_chat_completions_text_chat_at_base_url(
            "test-key".to_string(),
            "vision-model".to_string(),
            base_url,
            vec![test_image_chat_message()],
            false,
        ))
        .expect("OpenAI chat completions image request should succeed");

    assert_eq!(result.text, "看到了");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(
        request.body["messages"][0]["content"][0],
        serde_json::json!({
            "type": "text",
            "text": "看看这张图",
        })
    );
    assert_eq!(
        request.body["messages"][0]["content"][1],
        serde_json::json!({
            "type": "image_url",
            "image_url": {
                "url": TEST_IMAGE_DATA_URL,
            },
        })
    );
    assert!(request.body.get("input").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn opencode_go_chat_extracts_pet_action_tool_calls_from_chat_completions() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/zen/go/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"可以呀","tool_calls":[{"id":"call-1","type":"function","function":{"name":"suggest_pet_action","arguments":"{\"actionToken\":\"expression\",\"emotion\":\"happy\",\"intensity\":\"medium\",\"fallbackEmotion\":\"happy\",\"confidence\":0.9,\"tool_call_id\":\"provider-call-1\"}"}}]}}]}"#,
            &request_sender,
        );
    });

    let result =
        tauri::async_runtime::block_on(complete_openai_chat_completions_text_chat_at_base_url(
            "test-key".to_string(),
            "deepseek-v4-flash".to_string(),
            base_url.clone(),
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "播放动作".to_string(),
                ..Default::default()
            }],
            true,
        ))
        .expect("OpenCode Go tool call response should succeed");

    assert_eq!(result.text, "可以呀");
    assert_eq!(result.pet_action_suggestions.len(), 1);
    assert_eq!(
        result.pet_action_suggestions[0].action_token,
        Some("expression".to_string())
    );
    assert_eq!(
        result.pet_action_suggestions[0].emotion,
        Some("happy".to_string())
    );
    assert_eq!(
        result.pet_action_suggestions[0].intensity,
        Some("medium".to_string())
    );
    assert_eq!(
        result.pet_action_suggestions[0].fallback_emotion,
        Some("happy".to_string())
    );
    assert_eq!(result.pet_action_suggestions[0].confidence, Some(0.9));
    assert!(!serde_json::to_string(&result)
        .expect("result should serialize")
        .contains("tool_call_id"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(
        request.body["tools"][0]["function"]["name"],
        "suggest_pet_action"
    );
    server.join().expect("test server should finish");
}

#[test]
fn openai_chat_completions_retries_without_tools_when_endpoint_rejects_tool_parameters() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            400,
            "{\"error\":\"unsupported parameter: tools\"}",
            &request_sender,
        );
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"fallback without tools works"}}]}"#,
            &request_sender,
        );
    });

    let result =
        tauri::async_runtime::block_on(complete_openai_chat_completions_text_chat_at_base_url(
            "test-key".to_string(),
            "local-model".to_string(),
            base_url,
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            }],
            true,
        ))
        .expect("chat-completions request should retry without tools");

    assert_eq!(result.text, "fallback without tools works");
    assert!(result.pet_action_suggestions.is_empty());
    let first_request = request_receiver
        .recv()
        .expect("first request should be captured");
    let second_request = request_receiver
        .recv()
        .expect("second request should be captured");
    assert_eq!(first_request.path, "/v1/chat/completions");
    assert_eq!(
        first_request.body["tools"][0]["function"]["name"],
        "suggest_pet_action"
    );
    assert_eq!(second_request.path, "/v1/chat/completions");
    assert!(second_request.body.get("tools").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn opencode_go_chat_falls_back_to_reasoning_content_when_text_is_empty() {
    let response: OpenAiChatCompletionsResponse = serde_json::from_str(
            r#"{"choices":[{"message":{"role":"assistant","content":"","reasoning_content":"reasoning only"}}]}"#,
        )
        .expect("fixture should parse");

    assert_eq!(
        extract_openai_chat_completions_text(response),
        "reasoning only"
    );
}

#[test]
fn legacy_opencode_go_connection_test_routes_through_openai_compatible_preset() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/zen/go/v1", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
            &request_sender,
        );
    });

    // Legacy normalization fixes the public endpoint; test that mapping without
    // reading local credentials or issuing a request to the real provider.
    let (provider, format, preset_base, legacy) =
        super::routing::normalize_legacy_ai_provider_input(
            "opencode-go".into(),
            None,
            Some(base_url.clone()),
        );
    assert_eq!(provider, "openai-compatible");
    assert_eq!(format.as_deref(), Some("openai-chat-completions"));
    assert_eq!(preset_base.as_deref(), Some(OPENCODE_GO_BASE_URL));
    assert_eq!(legacy.as_deref(), Some("opencode-go"));
    let diagnostic =
        tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
            "test-key".into(),
            provider,
            "deepseek-v4-flash".into(),
            &base_url,
        ));

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.provider_id, "openai-compatible");
    assert_eq!(diagnostic.api_format, "openai-chat-completions");
    assert_eq!(diagnostic.endpoint_kind, "chat-completions");
    assert_eq!(diagnostic.credential_source, "z-pet-local-file");
    assert!(diagnostic
        .base_url
        .as_deref()
        .unwrap_or_default()
        .starts_with("http://127.0.0.1:"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/zen/go/v1/chat/completions");
    assert_eq!(request.body["model"], "deepseek-v4-flash");
    assert_eq!(request.body["messages"][0]["role"], "user");
    assert_eq!(
        request.body["messages"][0]["content"],
        "z-pet connection test"
    );
    assert_eq!(request.body["stream"], false);
    assert_eq!(request.body["max_tokens"], 16);
    assert!(request.body.get("input").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn chat_completions_connection_test_without_key_omits_authorization_header() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
            &request_sender,
        );
    });

    let diagnostic =
        tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
            String::new(),
            "openai-compatible".to_string(),
            "llama3.2".to_string(),
            &base_url,
        ));

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.credential_source, "not-required");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/chat/completions");
    assert!(!request.headers.contains("authorization: bearer"));
    assert_eq!(request.body["model"], "llama3.2");
    server.join().expect("test server should finish");
}

#[test]
fn local_connection_test_allows_missing_credentials_when_policy_is_none() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
            &request_sender,
        );
    });

    let diagnostic = tauri::async_runtime::block_on(connection_tests::ai_test_connection(
        "openai-compatible".to_string(),
        "llama3.2".to_string(),
        Some("openai-chat-completions".to_string()),
        Some("ai-connection:local".to_string()),
        Some("none".to_string()),
        Some(base_url),
        None,
    ))
    .expect("local connection test should return a diagnostic");

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.credential_source, "not-required");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/chat/completions");
    assert!(!request.headers.contains("authorization: bearer"));
    server.join().expect("test server should finish");
}

#[test]
fn local_credential_lookup_falls_back_to_legacy_opencode_go_provider_key() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    let mut credentials = HashMap::new();
    credentials.insert("opencode-go".to_string(), "test-key".to_string());
    write_local_credentials_file(&path, credentials).expect("legacy credential should be written");

    let credential = ai_get_local_credential_for_ref_from_file(
        &path,
        None,
        "openai-compatible".to_string(),
        Some("opencode-go".to_string()),
    )
    .expect("legacy credential should be read");

    assert_eq!(credential, Some("test-key".to_string()));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn imported_connection_never_borrows_legacy_credentials() {
    let root = create_test_root();
    let path = root.join(AI_LOCAL_CREDENTIALS_FILE);
    write_local_credentials_file(
        &path,
        HashMap::from([
            ("openai-compatible".into(), "provider-fixture".into()),
            ("opencode-go".into(), "legacy-fixture".into()),
            (
                "ai-connection:backup-saved".into(),
                "explicit-fixture".into(),
            ),
        ]),
    )
    .unwrap();
    for (reference, expected) in [
        ("ai-connection:backup-missing", None),
        (
            "ai-connection:backup-saved",
            Some("explicit-fixture".to_string()),
        ),
    ] {
        assert_eq!(
            ai_get_local_credential_for_ref_from_file(
                &path,
                Some(reference.into()),
                "openai-compatible".into(),
                Some("opencode-go".into()),
            )
            .unwrap(),
            expected
        );
    }
    let _ = fs::remove_dir_all(root);
}

#[test]
fn openai_compatible_connection_test_can_use_anthropic_messages_payload() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/zen/go/v1", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"content":[{"type":"text","text":"ok"}]}"#,
            &request_sender,
        );
    });

    let diagnostic = tauri::async_runtime::block_on(test_anthropic_messages_connection(
        "test-key".to_string(),
        "openai-compatible".to_string(),
        "minimax-m2.7".to_string(),
        Some(base_url),
    ));

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.provider_id, "openai-compatible");
    assert_eq!(diagnostic.api_format, "anthropic-messages");
    assert_eq!(diagnostic.endpoint_kind, "messages");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/zen/go/v1/messages");
    assert_eq!(request.body["model"], "minimax-m2.7");
    server.join().expect("test server should finish");
}

#[test]
fn openai_compatible_connection_test_can_use_chat_completions_payload() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
            &request_sender,
        );
    });

    let diagnostic =
        tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "local-model".to_string(),
            &base_url,
        ));

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.provider_id, "openai-compatible");
    assert_eq!(diagnostic.api_format, "openai-chat-completions");
    assert_eq!(diagnostic.endpoint_kind, "chat-completions");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/chat/completions");
    assert_eq!(request.body["model"], "local-model");
    assert_eq!(
        request.body["messages"][0]["content"],
        "z-pet connection test"
    );
    assert!(request.body.get("input").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn openai_chat_completions_connection_test_rejects_html_success_page() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            "<!doctype html><html><body>not an API response</body></html>",
            &request_sender,
        );
    });

    let diagnostic =
        tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "local-model".to_string(),
            &base_url,
        ));

    assert!(!diagnostic.ok);
    assert_eq!(diagnostic.status_code, Some(200));
    assert_eq!(
        diagnostic.error_kind,
        Some("provider-unavailable".to_string())
    );
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/chat/completions");
    server.join().expect("test server should finish");
}

#[test]
fn openai_compatible_connection_test_strips_copied_chat_completions_endpoint() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1/chat/completions",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
            &request_sender,
        );
    });

    let diagnostic =
        tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "local-model".to_string(),
            &base_url,
        ));

    assert!(diagnostic.ok);
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/chat/completions");
    server.join().expect("test server should finish");
}

// ZP-2026-0090：智谱通用 / Coding Plan 两条端点路线的 loopback 覆盖。
// Coding 根地址与通用根地址是不同的 API 入口（官方文档 2026-09-28 核对），
// 这里验证 native 连接测试与模型发现都会把请求打到所选根地址下的
// /chat/completions 与 /models，而不是隐式换用其他端点。
#[test]
fn zhipu_coding_endpoint_connection_test_posts_chat_completions_under_coding_root() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/api/coding/paas/v4",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"choices":[{"message":{"role":"assistant","content":"ok"}}]}"#,
            &request_sender,
        );
    });

    let diagnostic = tauri::async_runtime::block_on(
        super::connection_tests::test_connection_with_credential_lookup(
            "openai-compatible".into(),
            "glm-5.3".into(),
            Some("openai-chat-completions".into()),
            Some("ai-connection:zhipu-coding-fixture".into()),
            Some("required".into()),
            Some(base_url),
            None,
            |credential_ref, provider_id, legacy_provider_id| {
                assert_eq!(
                    credential_ref.as_deref(),
                    Some("ai-connection:zhipu-coding-fixture")
                );
                assert_eq!(provider_id, "openai-compatible");
                assert_eq!(legacy_provider_id, None);
                Ok(Some("zhipu-coding-fixture-key".into()))
            },
        ),
    )
    .expect("zhipu coding connection test should return a diagnostic");

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.provider_id, "openai-compatible");
    assert_eq!(diagnostic.model_id, "glm-5.3");
    assert_eq!(diagnostic.api_format, "openai-chat-completions");
    assert_eq!(diagnostic.endpoint_kind, "chat-completions");
    assert_eq!(diagnostic.credential_source, "z-pet-local-file".to_string());
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/api/coding/paas/v4/chat/completions");
    assert!(request
        .headers
        .contains("authorization: bearer zhipu-coding-fixture-key"));
    assert!(!request.headers.contains("x-opencode-session"));
    assert_eq!(request.body["model"], "glm-5.3");
    server.join().expect("test server should finish");
}

#[test]
fn zhipu_coding_endpoint_discovery_lists_models_under_coding_root() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/api/coding/paas/v4",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_get_request(
            &listener,
            200,
            r#"{"data":[{"id":"glm-5.3"},{"id":"glm-5.3-flash"},{"id":"glm-5.2"}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(discover_openai_models(
        "zhipu-coding-fixture-key".to_string(),
        "openai-compatible".to_string(),
        "openai-chat-completions".to_string(),
        Some(base_url),
        "/models".to_string(),
    ));

    assert!(result.ok);
    let model_ids: Vec<&str> = result
        .models
        .iter()
        .map(|model| model.id.as_str())
        .collect();
    assert_eq!(model_ids, vec!["glm-5.3", "glm-5.3-flash", "glm-5.2"]);
    assert_eq!(result.endpoint_path.as_deref(), Some("GET /models"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/api/coding/paas/v4/models");
    assert!(request
        .headers
        .contains("authorization: bearer zhipu-coding-fixture-key"));
    server.join().expect("test server should finish");
}

// 错误账号类型：Coding 专用端点拒绝通用 / 无权限 Key 时应归为 invalid-credential，
// 供前端智谱路线建议提示「在编程套餐页面创建专用 Key」。
#[test]
fn zhipu_coding_endpoint_rejecting_key_maps_to_invalid_credential() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/api/coding/paas/v4",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request(&mut stream);
        let body = r#"{"error":{"code":"1002","message":"令牌无效"}}"#;
        let response = format!(
            "HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    });

    let diagnostic =
        tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
            "general-account-key".to_string(),
            "openai-compatible".to_string(),
            "glm-5.3".to_string(),
            &base_url,
        ));

    assert!(!diagnostic.ok);
    assert_eq!(diagnostic.status_code, Some(401));
    assert_eq!(
        diagnostic.error_kind,
        Some("invalid-credential".to_string())
    );
    server.join().expect("test server should finish");
}

// 错误 endpoint（Coding 套餐 Key 打到通用端点）：官方 FAQ 记录该配置会按量扣余额，
// 余额不足时返回 1113「余额不足」；应归为 invalid-credential 类（账号被拒），
// 而不是误导性的 unsupported-capability。
#[test]
fn zhipu_general_endpoint_balance_error_maps_to_invalid_credential() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/api/paas/v4",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request(&mut stream);
        let body = r#"{"error":{"code":"1113","message":"余额不足，请充值后重试"}}"#;
        let response = format!(
            "HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    });

    let diagnostic =
        tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
            "coding-plan-key".to_string(),
            "openai-compatible".to_string(),
            "glm-5.3".to_string(),
            &base_url,
        ));

    assert!(!diagnostic.ok);
    assert_eq!(diagnostic.status_code, Some(400));
    assert_eq!(
        diagnostic.error_kind,
        Some("invalid-credential".to_string())
    );
    server.join().expect("test server should finish");
}

// 模型无权限 / 套餐外模型：服务端明确提到模型不可用时归为 model-unavailable。
#[test]
fn zhipu_endpoint_model_without_permission_maps_to_model_unavailable() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/api/coding/paas/v4",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request(&mut stream);
        let body = r#"{"error":{"code":"1214","message":"模型不存在或暂未开放"}}"#;
        let response = format!(
            "HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    });

    let diagnostic =
        tauri::async_runtime::block_on(test_openai_chat_completions_connection_at_base_url(
            "zhipu-coding-fixture-key".to_string(),
            "openai-compatible".to_string(),
            "glm-4.6".to_string(),
            &base_url,
        ));

    assert!(!diagnostic.ok);
    assert_eq!(diagnostic.status_code, Some(400));
    assert_eq!(diagnostic.error_kind, Some("model-unavailable".to_string()));
    server.join().expect("test server should finish");
}

#[test]
fn openai_compatible_connection_test_uses_minimal_responses_payload() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"status":"completed","output_text":"ok"}"#,
            &request_sender,
        );
    });

    let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
        "test-key".to_string(),
        "openai-compatible".to_string(),
        "custom-model".to_string(),
        Some(base_url),
    ));

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.api_format, "openai-responses");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/responses");
    assert!(request.headers.contains("user-agent: z-pet/0.1.0"));
    assert_eq!(request.body["model"], "custom-model");
    assert_eq!(
        request.body["instructions"],
        "You are a z-pet connection test responder."
    );
    assert_eq!(request.body["input"][0]["role"], "user");
    assert_eq!(
        request.body["input"][0]["content"][0],
        serde_json::json!({
            "type": "input_text",
            "text": "z-pet connection test",
        })
    );
    assert_eq!(request.body["store"], false);
    assert_eq!(request.body["stream"], false);
    assert_eq!(request.body["max_output_tokens"], 16);
    assert!(request.body.get("reasoning").is_none());
    assert!(request.body.get("messages").is_none());
    assert!(request.body.get("tools").is_none());
    assert!(request.headers.contains("authorization: bearer test-key"));
    server.join().expect("test server should finish");
}

fn run_responses_probe_with_body(
    status: u16,
    body: String,
) -> (AiConnectionDiagnostic, CapturedRequest) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1/responses", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(&listener, status, &body, &request_sender);
    });
    let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
        "synthetic-probe-key".to_string(),
        "openai-compatible".to_string(),
        "openai/gpt-5.5".to_string(),
        Some(base_url),
    ));
    server.join().expect("test server should finish");
    let request = request_receiver.recv().expect("request should be captured");
    assert!(
        request_receiver.try_recv().is_err(),
        "probe should send one request"
    );
    assert_eq!(request.body["max_output_tokens"], 16);
    (diagnostic, request)
}

#[test]
fn responses_connection_probe_accepts_only_terminal_assistant_text_generation() {
    let assistant_output = serde_json::json!([{
        "type": "message",
        "role": "assistant",
        "content": [{"type": "output_text", "text": "OK"}],
    }]);
    let cases = [
        (
            "standard output",
            serde_json::json!({"status":"completed", "error":null, "output":assistant_output}),
            true,
        ),
        (
            "compatibility text",
            serde_json::json!({"status":"completed", "output_text":"OK"}),
            true,
        ),
        (
            "output with whitespace compatibility text",
            serde_json::json!({"status":"completed", "output_text":" ", "output":assistant_output}),
            true,
        ),
        (
            "budget limited output",
            serde_json::json!({"status":"incomplete", "incomplete_details":{"reason":"max_output_tokens"}, "output":assistant_output}),
            true,
        ),
        (
            "budget limited compatibility text",
            serde_json::json!({"status":"incomplete", "incomplete_details":{"reason":"max_output_tokens"}, "output_text":"OK"}),
            true,
        ),
        (
            "empty text",
            serde_json::json!({"status":"completed", "output_text":" \n\t"}),
            false,
        ),
        (
            "missing status",
            serde_json::json!({"output_text":"OK"}),
            false,
        ),
        (
            "unknown status",
            serde_json::json!({"status":"unknown", "output_text":"OK"}),
            false,
        ),
        (
            "failed",
            serde_json::json!({"status":"failed", "output_text":"partial"}),
            false,
        ),
        (
            "cancelled",
            serde_json::json!({"status":"cancelled", "output_text":"partial"}),
            false,
        ),
        (
            "queued",
            serde_json::json!({"status":"queued", "output_text":"partial"}),
            false,
        ),
        (
            "in progress",
            serde_json::json!({"status":"in_progress", "output_text":"partial"}),
            false,
        ),
        (
            "generation error",
            serde_json::json!({"status":"completed", "error":{"code":"server_error","message":"private provider text"}, "output_text":"partial"}),
            false,
        ),
        (
            "content filter",
            serde_json::json!({"status":"incomplete", "incomplete_details":{"reason":"content_filter"}, "output_text":"partial"}),
            false,
        ),
        (
            "missing incomplete details",
            serde_json::json!({"status":"incomplete", "output_text":"partial"}),
            false,
        ),
        (
            "budget without text",
            serde_json::json!({"status":"incomplete", "incomplete_details":{"reason":"max_output_tokens"}, "output":[]}),
            false,
        ),
        (
            "reasoning only",
            serde_json::json!({"status":"incomplete", "incomplete_details":{"reason":"max_output_tokens"}, "output":[{"type":"reasoning", "content":[{"type":"output_text","text":"hidden reasoning"}]}]}),
            false,
        ),
        (
            "refusal only",
            serde_json::json!({"status":"completed", "output":[{"type":"message","role":"assistant","content":[{"type":"refusal","text":"refused","refusal":"refused"}]}]}),
            false,
        ),
        (
            "user text",
            serde_json::json!({"status":"completed", "output":[{"type":"message","role":"user","content":[{"type":"output_text","text":"echo"}]}]}),
            false,
        ),
        (
            "missing assistant role",
            serde_json::json!({"status":"completed", "output":[{"type":"message","content":[{"type":"output_text","text":"ambiguous"}]}]}),
            false,
        ),
    ];
    for (label, body, expected) in cases {
        let (diagnostic, request) = run_responses_probe_with_body(200, body.to_string());
        assert_eq!(diagnostic.ok, expected, "{label}");
        assert_eq!(diagnostic.status_code, Some(200), "{label}");
        assert_eq!(
            diagnostic.error_kind.as_deref(),
            if expected {
                None
            } else {
                Some("provider-unavailable")
            },
            "{label}"
        );
        assert_eq!(request.path, "/v1/responses");
        let serialized = serde_json::to_string(&diagnostic).unwrap();
        assert!(!serialized.contains("synthetic-probe-key"));
        assert!(!serialized.contains("private provider text"));
    }
    for body in ["", "<html>upstream login page</html>", "{\"status\":", "[]"] {
        let (diagnostic, _) = run_responses_probe_with_body(200, body.to_string());
        assert!(!diagnostic.ok, "invalid body: {body}");
        assert_eq!(diagnostic.status_code, Some(200));
        assert_eq!(
            diagnostic.error_kind.as_deref(),
            Some("provider-unavailable")
        );
    }
}

#[test]
fn responses_connection_probe_keeps_http_error_classification_and_budget_rejection() {
    for (status, body, expected) in [
        (
            401,
            r#"{"error":{"message":"private authorization error"}}"#,
            "invalid-credential",
        ),
        (
            403,
            r#"{"error":{"message":"api key rejected"}}"#,
            "invalid-credential",
        ),
        (
            429,
            r#"{"error":{"message":"private rate limit"}}"#,
            "rate-limited",
        ),
        (
            503,
            r#"{"error":{"message":"private model worker failure"}}"#,
            "provider-unavailable",
        ),
        (
            400,
            r#"{"error":{"param":"max_output_tokens","message":"model does not support the parameter"}}"#,
            "unsupported-capability",
        ),
        (
            400,
            r#"{"error":{"message":"model does not support max_output_tokens"}}"#,
            "unsupported-capability",
        ),
        (
            400,
            r#"{"error":"model does not support max_output_tokens"}"#,
            "unsupported-capability",
        ),
    ] {
        let (diagnostic, _) = run_responses_probe_with_body(status, body.to_string());
        assert!(!diagnostic.ok);
        assert_eq!(diagnostic.status_code, Some(status));
        assert_eq!(diagnostic.error_kind.as_deref(), Some(expected));
        assert!(!serde_json::to_string(&diagnostic)
            .unwrap()
            .contains("private"));
    }
}

#[test]
fn responses_connection_probe_keeps_output_budget_for_each_model_candidate() {
    for oversized_error_body in [false, true] {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            if oversized_error_body {
                let (mut stream, _) = listener.accept().expect("request should arrive");
                let request = read_http_request(&mut stream);
                request_sender
                    .send(CapturedRequest {
                        path: request.path,
                        headers: request.headers,
                        body: serde_json::from_str(&request.body).unwrap(),
                    })
                    .unwrap();
                stream.write_all(format!("HTTP/1.1 404 Not Found\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", MAX_RESPONSE_BODY_BYTES + 1).as_bytes()).unwrap();
            } else {
                respond_to_chat_request(
                    &listener,
                    404,
                    r#"{"error":"missing model"}"#,
                    &request_sender,
                );
            }
            respond_to_chat_request(
                &listener,
                200,
                r#"{"status":"completed","output_text":"OK"}"#,
                &request_sender,
            );
        });
        let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "openai/gpt-5.5".to_string(),
            Some(base_url),
        ));
        assert!(diagnostic.ok);
        server.join().expect("test server should finish");
        let requests = request_receiver.try_iter().collect::<Vec<_>>();
        assert_eq!(requests.len(), 2);
        assert_eq!(requests[0].body["model"], "gpt-5.5");
        assert_eq!(requests[1].body["model"], "openai/gpt-5.5");
        for request in requests {
            assert_eq!(request.path, "/v1/responses");
            assert_eq!(request.body["max_output_tokens"], 16);
            assert_eq!(request.body["store"], false);
            assert_eq!(request.body["stream"], false);
            assert!(request.body.get("tools").is_none());
        }
    }
}

#[test]
fn responses_connection_probe_uses_connection_credential_ref_and_optional_authentication() {
    for (policy, has_key) in [
        ("none", false),
        ("optional", false),
        ("optional", true),
        ("required", true),
    ] {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"status":"completed","output_text":"OK"}"#,
                &request_sender,
            );
        });
        let diagnostic = tauri::async_runtime::block_on(
            super::connection_tests::test_connection_with_credential_lookup(
                "openai-compatible".to_string(),
                "custom-model".to_string(),
                Some("openai-responses".to_string()),
                Some("ai-connection:probe-fixture".to_string()),
                Some(policy.to_string()),
                Some(base_url),
                None,
                |credential_ref, provider_id, legacy_provider_id| {
                    assert_ne!(policy, "none", "none policy must skip credential lookup");
                    assert_eq!(
                        credential_ref.as_deref(),
                        Some("ai-connection:probe-fixture")
                    );
                    assert_eq!(provider_id, "openai-compatible");
                    assert!(legacy_provider_id.is_none());
                    Ok(if has_key {
                        Some("connection-fixture-key".to_string())
                    } else {
                        None
                    })
                },
            ),
        )
        .expect("probe route should resolve");
        assert!(diagnostic.ok, "{policy}");
        assert_eq!(
            diagnostic.credential_source,
            if has_key {
                "z-pet-local-file"
            } else {
                "not-required"
            }
        );
        let request = request_receiver.recv().expect("request should be captured");
        assert_eq!(
            request
                .headers
                .contains("authorization: bearer connection-fixture-key"),
            has_key
        );
        assert_eq!(request.headers.contains("authorization:"), has_key);
        server.join().expect("test server should finish");
    }
}

#[test]
fn responses_connection_probe_rejects_body_limit_and_incomplete_http_transfer() {
    for (status, wire_body, expected) in [
        (
            200,
            format!("Content-Length: {}\r\n\r\n", MAX_RESPONSE_BODY_BYTES + 1),
            "provider-unavailable",
        ),
        (
            401,
            format!("Content-Length: {}\r\n\r\n", MAX_RESPONSE_BODY_BYTES + 1),
            "invalid-credential",
        ),
        (
            200,
            "Content-Length: 100\r\n\r\n{\"status\":\"completed\",\"output_text\":\"OK\"}"
                .to_string(),
            "provider-unavailable",
        ),
    ] {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("request should arrive");
            let _ = read_http_request(&mut stream);
            stream.write_all(format!("HTTP/1.1 {status} fixture\r\nContent-Type: application/json\r\nConnection: close\r\n{wire_body}").as_bytes()).expect("headers should be sent");
        });
        let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "custom-model".to_string(),
            Some(base_url),
        ));
        assert!(!diagnostic.ok);
        assert_eq!(diagnostic.status_code, Some(status));
        assert_eq!(diagnostic.error_kind.as_deref(), Some(expected));
        server.join().expect("test server should finish");
    }
}

#[test]
fn responses_connection_probe_times_out_after_headers_and_releases_the_response() {
    for status in [200, 401] {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("request should arrive");
            let _ = read_http_request(&mut stream);
            stream.write_all(format!("HTTP/1.1 {status} fixture\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n").as_bytes()).expect("headers should be sent");
            stream
                .set_read_timeout(Some(
                    AI_CONNECTION_TEST_TIMEOUT + std::time::Duration::from_secs(5),
                ))
                .unwrap();
            let mut remaining = [0u8; 1];
            assert_eq!(
                stream
                    .read(&mut remaining)
                    .expect("timed out probe should close its socket"),
                0
            );
        });
        let started = std::time::Instant::now();
        let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
            "test-key".to_string(),
            "openai-compatible".to_string(),
            "custom-model".to_string(),
            Some(base_url),
        ));
        assert!(!diagnostic.ok);
        assert_eq!(diagnostic.status_code, Some(status));
        assert_eq!(diagnostic.error_kind.as_deref(), Some("request-timeout"));
        assert!(
            started.elapsed() >= AI_CONNECTION_TEST_TIMEOUT - std::time::Duration::from_secs(1)
        );
        assert!(started.elapsed() < AI_CONNECTION_TEST_TIMEOUT + std::time::Duration::from_secs(5));
        server.join().expect("test server should finish");
    }
}

#[test]
fn responses_connection_probe_rejects_chunked_body_over_budget() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (mut stream, _) = listener.accept().expect("request should arrive");
        let _ = read_http_request(&mut stream);
        stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n").unwrap();
        let chunk = format!("10000\r\n{}\r\n", "x".repeat(64 * 1024));
        for _ in 0..=(MAX_RESPONSE_BODY_BYTES / (64 * 1024)) {
            if stream.write_all(chunk.as_bytes()).is_err() {
                return;
            }
        }
        let _ = stream.write_all(b"0\r\n\r\n");
    });
    let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
        "test-key".to_string(),
        "openai-compatible".to_string(),
        "custom-model".to_string(),
        Some(base_url),
    ));
    assert!(!diagnostic.ok);
    assert_eq!(diagnostic.status_code, Some(200));
    assert_eq!(
        diagnostic.error_kind.as_deref(),
        Some("provider-unavailable")
    );
    server.join().expect("test server should finish");
}

#[test]
fn anthropic_messages_connection_test_uses_minimal_messages_payload() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"content":[{"type":"text","text":"ok"}]}"#,
            &request_sender,
        );
    });

    let diagnostic = tauri::async_runtime::block_on(test_anthropic_messages_connection(
        "test-key".to_string(),
        "anthropic".to_string(),
        "claude-sonnet-4-5".to_string(),
        Some(base_url),
    ));

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.provider_id, "anthropic");
    assert_eq!(diagnostic.api_format, "anthropic-messages");
    assert_eq!(diagnostic.endpoint_kind, "messages");
    assert_eq!(diagnostic.credential_source, "z-pet-local-file");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/messages");
    assert!(request.headers.contains("x-api-key: test-key"));
    assert!(request.headers.contains("anthropic-version: 2023-06-01"));
    assert_eq!(request.body["model"], "claude-sonnet-4-5");
    assert_eq!(request.body["messages"][0]["role"], "user");
    assert_eq!(
        request.body["messages"][0]["content"][0],
        serde_json::json!({
            "type": "text",
            "text": "z-pet connection test",
        })
    );
    assert_eq!(request.body["stream"], false);
    assert_eq!(request.body["max_tokens"], 16);
    assert!(request.body.get("tools").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn gemini_generate_content_chat_uses_contents_system_instruction_tools_and_collects_stream_events()
{
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1beta",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
                &listener,
                200,
                "data: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"你\"}]}}]}\n\ndata: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"好\"}]}}]}\n\n",
                &request_sender,
            );
    });

    let result = tauri::async_runtime::block_on(complete_gemini_generate_content_text_chat(
        "test-key".to_string(),
        "gemini-2.5-flash".to_string(),
        Some(base_url),
        vec![
            AiTextOnlyChatMessage {
                role: "system".to_string(),
                content: "你是桌宠小助手".to_string(),
                ..Default::default()
            },
            AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "hello".to_string(),
                ..Default::default()
            },
        ],
        false,
    ))
    .expect("Gemini stream text should succeed");

    assert_eq!(result.text, "你好");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(
        request.path,
        "/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse"
    );
    assert!(request.headers.contains("x-goog-api-key: test-key"));
    assert_eq!(
        request.body["systemInstruction"]["parts"][0]["text"],
        "你是桌宠小助手"
    );
    assert_eq!(request.body["contents"][0]["role"], "user");
    assert_eq!(request.body["contents"][0]["parts"][0]["text"], "hello");
    assert_eq!(request.body["generationConfig"]["maxOutputTokens"], 1024);
    assert!(request.body.get("tools").is_none());
    assert!(request.body.get("messages").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn gemini_generate_content_chat_sends_inline_image_data() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1beta",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"candidates":[{"content":{"role":"model","parts":[{"text":"看到了"}]}}]}"#,
            &request_sender,
        );
    });

    let result = tauri::async_runtime::block_on(complete_gemini_generate_content_text_chat(
        "test-key".to_string(),
        "gemini-2.5-flash".to_string(),
        Some(base_url),
        vec![test_image_chat_message()],
        false,
    ))
    .expect("Gemini image request should succeed");

    assert_eq!(result.text, "看到了");
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(
        request.body["contents"][0]["parts"][0],
        serde_json::json!({
            "text": "看看这张图",
        })
    );
    assert_eq!(
        request.body["contents"][0]["parts"][1],
        serde_json::json!({
            "inlineData": {
                "mimeType": "image/png",
                "data": "c2tldGNo",
            },
        })
    );
    server.join().expect("test server should finish");
}

#[test]
fn gemini_generate_content_extracts_function_call_without_raw_provider_payload() {
    let body = r#"data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"suggest_pet_action","args":{"actionToken":"expression","emotion":"happy","confidence":0.9,"providerCallId":"raw-call-1"}}}]}}]}"#;

    let suggestions = extract_gemini_pet_action_suggestions(body);

    assert_eq!(suggestions.len(), 1);
    assert_eq!(suggestions[0].action_token, Some("expression".to_string()));
    assert_eq!(suggestions[0].emotion, Some("happy".to_string()));
    assert_eq!(suggestions[0].confidence, Some(0.9));
    assert!(!serde_json::to_string(&suggestions)
        .expect("suggestions should serialize")
        .contains("raw-call-1"));
}

#[test]
fn gemini_generate_content_retries_without_tools_when_endpoint_rejects_function_declarations() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1beta",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            400,
            "{\"error\":\"function calling is not supported\"}",
            &request_sender,
        );
        respond_to_chat_request(
                &listener,
                200,
                "{\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"fallback without tools works\"}]}}]}",
                &request_sender,
            );
    });

    let result = tauri::async_runtime::block_on(complete_gemini_generate_content_text_chat(
        "test-key".to_string(),
        "gemini-2.5-flash".to_string(),
        Some(base_url),
        vec![AiTextOnlyChatMessage {
            role: "user".to_string(),
            content: "hello".to_string(),
            ..Default::default()
        }],
        true,
    ))
    .expect("Gemini request should retry without tools");

    assert_eq!(result.text, "fallback without tools works");
    assert!(result.pet_action_suggestions.is_empty());
    let first_request = request_receiver
        .recv()
        .expect("first request should be captured");
    let second_request = request_receiver
        .recv()
        .expect("second request should be captured");
    assert_eq!(
        first_request.body["tools"][0]["functionDeclarations"][0]["name"],
        "suggest_pet_action"
    );
    assert!(second_request.body.get("tools").is_none());
    server.join().expect("test server should finish");
}

#[test]
fn gemini_generate_content_connection_test_uses_minimal_payload() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1beta",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"candidates":[{"content":{"role":"model","parts":[{"text":"ok"}]}}]}"#,
            &request_sender,
        );
    });

    let diagnostic = tauri::async_runtime::block_on(test_gemini_generate_content_connection(
        "test-key".to_string(),
        "gemini".to_string(),
        "gemini-2.5-flash".to_string(),
        Some(base_url),
    ));

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.provider_id, "gemini");
    assert_eq!(diagnostic.api_format, "gemini-generate-content");
    assert_eq!(diagnostic.endpoint_kind, "generate-content");
    assert_eq!(diagnostic.credential_source, "z-pet-local-file");
    assert!(diagnostic
        .base_url
        .as_deref()
        .unwrap_or_default()
        .starts_with("http://127.0.0.1:"));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(
        request.path,
        "/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse"
    );
    assert!(request.headers.contains("x-goog-api-key: test-key"));
    assert_eq!(request.body["contents"][0]["role"], "user");
    assert_eq!(
        request.body["contents"][0]["parts"][0]["text"],
        "z-pet connection test"
    );
    assert_eq!(request.body["generationConfig"]["maxOutputTokens"], 16);
    assert!(request.body.get("tools").is_none());
    server.join().expect("test server should finish");
}

fn compatible_gemini_chat_request(model_id: &str) -> CapturedRequest {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1beta", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"candidates":[{"content":{"role":"model","parts":[{"text":"OK"}]},"finishReason":"STOP"}]}"#,
            &request_sender,
        );
    });

    let response =
        tauri::async_runtime::block_on(super::chat::complete_text_chat_with_credential_lookup(
            "openai-compatible".into(),
            model_id.into(),
            Some("gemini-generate-content".into()),
            Some("connection:gemini-fixture".into()),
            None,
            Some(base_url),
            Some(false),
            vec![
                AiTextOnlyChatMessage {
                    role: "system".into(),
                    content: "pet persona".into(),
                    ..Default::default()
                },
                AiTextOnlyChatMessage {
                    role: "user".into(),
                    content: "hello".into(),
                    ..Default::default()
                },
            ],
            |credential_ref, provider_id, legacy_provider_id| {
                assert_eq!(credential_ref.as_deref(), Some("connection:gemini-fixture"));
                assert_eq!(provider_id, "openai-compatible");
                assert_eq!(legacy_provider_id, None);
                Ok(Some("gemini-fixture-key".into()))
            },
        ))
        .expect("compatible Gemini chat should retain its requested format");

    assert_eq!(response.text, "OK");
    let request = request_receiver.recv().expect("request should be captured");
    server.join().expect("test server should finish");
    assert!(request
        .headers
        .contains("x-goog-api-key: gemini-fixture-key"));
    assert!(!request
        .headers
        .to_ascii_lowercase()
        .contains("authorization:"));
    assert_eq!(
        request.body["systemInstruction"]["parts"][0]["text"],
        "pet persona"
    );
    assert_eq!(request.body["contents"][0]["role"], "user");
    assert_eq!(request.body["contents"][0]["parts"][0]["text"], "hello");
    assert_eq!(request.body["generationConfig"]["maxOutputTokens"], 1024);
    assert!(request.body.get("tools").is_none());
    assert!(request.body.get("input").is_none());
    assert!(request.body.get("messages").is_none());
    request
}

#[test]
fn compatible_gemini_chat_command_route_uses_genai_generate_content() {
    let request = compatible_gemini_chat_request("gemini-2.5-flash");
    assert_eq!(
        request.path,
        "/v1beta/models/gemini-2.5-flash:generateContent"
    );
}

#[test]
fn compatible_gemini_chat_command_route_preserves_legacy_model_ids() {
    // These model IDs must bypass SDK rewriting while retaining Gemini format.
    for model_id in [
        "team::gemini-2.5-flash",
        "gemini-2.5-flash-high",
        "gemini-2.5-flash-zero",
    ] {
        let request = compatible_gemini_chat_request(model_id);
        assert_eq!(
            request.path,
            format!("/v1beta/models/{model_id}:streamGenerateContent?alt=sse")
        );
        assert!(request.body["generationConfig"]
            .get("thinkingConfig")
            .is_none());
    }
}

#[test]
fn compatible_gemini_connection_command_route_uses_generate_content() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1beta", listener.local_addr().unwrap());
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            200,
            r#"{"candidates":[{"content":{"role":"model","parts":[{"text":"OK"}]}}]}"#,
            &request_sender,
        );
    });

    let diagnostic = tauri::async_runtime::block_on(
        super::connection_tests::test_connection_with_credential_lookup(
            "openai-compatible".into(),
            "gemini-2.5-flash".into(),
            Some("gemini-generate-content".into()),
            Some("connection:gemini-fixture".into()),
            None,
            Some(base_url),
            None,
            |credential_ref, provider_id, legacy_provider_id| {
                assert_eq!(credential_ref.as_deref(), Some("connection:gemini-fixture"));
                assert_eq!(provider_id, "openai-compatible");
                assert_eq!(legacy_provider_id, None);
                Ok(Some("gemini-fixture-key".into()))
            },
        ),
    )
    .expect("compatible Gemini connection should return a diagnostic");

    assert!(diagnostic.ok);
    assert_eq!(diagnostic.provider_id, "openai-compatible");
    assert_eq!(diagnostic.api_format, "gemini-generate-content");
    assert_eq!(diagnostic.endpoint_kind, "generate-content");
    let request = request_receiver.recv().expect("request should be captured");
    server.join().expect("test server should finish");
    assert_eq!(
        request.path,
        "/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse"
    );
    assert!(request
        .headers
        .contains("x-goog-api-key: gemini-fixture-key"));
    assert!(!request
        .headers
        .to_ascii_lowercase()
        .contains("authorization:"));
    assert_eq!(
        request.body["contents"][0]["parts"][0]["text"],
        "z-pet connection test"
    );
    assert_eq!(request.body["generationConfig"]["maxOutputTokens"], 16);
    assert!(request.body.get("input").is_none());
    assert!(request.body.get("tools").is_none());
}

#[test]
fn compatible_anthropic_chat_command_route_preserves_legacy_model_ids() {
    for model_id in [
        "claude-haiku-max",
        "claude-sonnet-None",
        "team::claude-sonnet",
    ] {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
        let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
        let (request_sender, request_receiver) = mpsc::channel();
        let server = thread::spawn(move || {
            respond_to_chat_request(
                &listener,
                200,
                r#"{"content":[{"type":"text","text":"OK"}]}"#,
                &request_sender,
            );
        });

        let response =
            tauri::async_runtime::block_on(super::chat::complete_text_chat_with_credential_lookup(
                "openai-compatible".into(),
                model_id.into(),
                Some("anthropic-messages".into()),
                None,
                None,
                Some(base_url),
                Some(false),
                vec![AiTextOnlyChatMessage {
                    role: "user".into(),
                    content: "hello".into(),
                    ..Default::default()
                }],
                |_, _, _| Ok(Some("anthropic-fixture-key".into())),
            ))
            .expect("compatible Anthropic chat should preserve the explicit model ID");

        assert_eq!(response.text, "OK");
        let request = request_receiver.recv().expect("request should be captured");
        server.join().expect("test server should finish");
        assert_eq!(request.path, "/v1/messages");
        assert!(request.headers.contains("x-api-key: anthropic-fixture-key"));
        assert!(request.headers.contains("anthropic-version: 2023-06-01"));
        assert_eq!(request.body["model"], model_id);
        assert_eq!(request.body["messages"][0]["content"][0]["text"], "hello");
        assert_eq!(request.body["max_tokens"], 1024);
        assert!(request.body.get("thinking").is_none());
        assert!(request.body.get("tools").is_none());
    }
}

#[test]
fn openai_responses_stream_completion_detects_completed_and_done_markers() {
    assert!(is_openai_responses_stream_complete(
        "event: response.completed\ndata: {\"type\":\"response.completed\"}\n\n"
    ));
    assert!(is_openai_responses_stream_complete("data: [DONE]\n\n"));
    assert!(!is_openai_responses_stream_complete(
            "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"你\"}\n\n"
        ));
}

#[test]
fn openai_compatible_connection_test_reports_unavailable_model_without_blaming_credentials() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!(
        "http://{}/v1",
        listener
            .local_addr()
            .expect("test server address should resolve")
    );
    let (request_sender, request_receiver) = mpsc::channel();
    let server = thread::spawn(move || {
        respond_to_chat_request(
            &listener,
            403,
            "{\"error\":\"该模型暂未开放\"}",
            &request_sender,
        );
    });

    let diagnostic = tauri::async_runtime::block_on(test_openai_compatible_connection(
        "test-key".to_string(),
        "openai-compatible".to_string(),
        "custom-model".to_string(),
        Some(base_url),
    ));

    assert!(!diagnostic.ok);
    assert_eq!(diagnostic.status_code, Some(403));
    assert_eq!(diagnostic.error_kind, Some("model-unavailable".to_string()));
    let request = request_receiver.recv().expect("request should be captured");
    assert_eq!(request.path, "/v1/responses");
    server.join().expect("test server should finish");
}

struct CapturedRequest {
    path: String,
    headers: String,
    body: Value,
}

#[test]
fn response_budget_fails_before_reading_oversized_content_length() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request_without_body(&mut stream);
        let response = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 1048576\r\nConnection: close\r\n\r\n{}";
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    });

    let response = tauri::async_runtime::block_on(async {
        reqwest::Client::new()
            .get(format!("{}/v1/models", base_url))
            .send()
            .await
            .expect("request should succeed")
    });

    let error = tauri::async_runtime::block_on(read_bounded_response_body_with_limit(response, 16))
        .expect_err("oversized content-length should fail the bounded read");
    assert_eq!(error.kind, "response-byte-limit");
    assert_eq!(error.failure_stage, "response-read");
    server.join().expect("test server should finish");
}

#[test]
fn response_budget_fails_when_streamed_body_exceeds_limit() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request_without_body(&mut stream);
        let header =
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n";
        stream
            .write_all(header.as_bytes())
            .expect("response header should be written");
        stream
            .write_all(&[b'x'; 64])
            .expect("response body should be written");
    });

    let response = tauri::async_runtime::block_on(async {
        reqwest::Client::new()
            .get(format!("{}/v1/models", base_url))
            .send()
            .await
            .expect("request should succeed")
    });

    let error = tauri::async_runtime::block_on(read_bounded_response_body_with_limit(response, 16))
        .expect_err("streamed body over the limit should fail the bounded read");
    assert_eq!(error.kind, "response-byte-limit");
    assert_eq!(error.failure_stage, "response-read");
    server.join().expect("test server should finish");
}

#[test]
fn response_budget_returns_normal_utf8_bodies_unmodified() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let body = r#"{"content":"你好，桌宠"}"#;
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request_without_body(&mut stream);
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    });

    let response = tauri::async_runtime::block_on(async {
        reqwest::Client::new()
            .get(format!("{}/v1/models", base_url))
            .send()
            .await
            .expect("request should succeed")
    });

    let read =
        tauri::async_runtime::block_on(read_bounded_response_body_with_limit(response, 1024))
            .expect("normal response body should be readable");
    assert_eq!(read, body);
    server.join().expect("test server should finish");
}

#[test]
fn response_budget_keeps_status_classification_for_oversized_error_bodies() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request_without_body(&mut stream);
        let response = "HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: 8388608\r\nConnection: close\r\n\r\n{\"error\":\"api key invalid\"}";
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    });

    let response = tauri::async_runtime::block_on(async {
        reqwest::Client::new()
            .get(format!("{}/v1/models", base_url))
            .send()
            .await
            .expect("request should succeed")
    });

    let error = tauri::async_runtime::block_on(read_provider_response_body(response))
        .expect_err("oversized error body should fail the bounded read");
    assert_eq!(error.kind, "invalid-credential");
    assert_eq!(error.status_code, Some(401));
    server.join().expect("test server should finish");
}

#[test]
fn openai_responses_body_rejects_sse_accumulation_over_budget() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request_without_body(&mut stream);
        let header =
            "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n";
        stream
            .write_all(header.as_bytes())
            .expect("response header should be written");
        let event = b"data: {\"type\":\"response.output_text.delta\",\"delta\":\"x\"}\n\n";
        let mut written = 0usize;
        while written <= MAX_RESPONSE_BODY_BYTES + event.len() {
            if stream.write_all(event).is_err() {
                break;
            }
            written += event.len();
        }
    });

    let response = tauri::async_runtime::block_on(async {
        reqwest::Client::new()
            .get(format!("{}/v1/responses", base_url))
            .send()
            .await
            .expect("request should succeed")
    });

    let error = tauri::async_runtime::block_on(read_openai_responses_body(response))
        .expect_err("SSE accumulation over the budget should fail");
    assert_eq!(error.kind, "response-byte-limit");
    assert_eq!(error.failure_stage, "response-read");
    server.join().expect("test server should finish");
}

#[test]
fn openai_chat_completions_error_body_over_budget_keeps_status_classification() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("test server should bind");
    let base_url = format!("http://{}/v1", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let (mut stream, _) = listener
            .accept()
            .expect("test server should accept request");
        let _ = read_http_request(&mut stream);
        let response = "HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: 8388608\r\nConnection: close\r\n\r\n{\"error\":\"api key invalid\"}";
        stream
            .write_all(response.as_bytes())
            .expect("response should be written");
    });

    let result =
        tauri::async_runtime::block_on(complete_openai_chat_completions_text_chat_at_base_url(
            "test-key".to_string(),
            "test-model".to_string(),
            base_url,
            vec![AiTextOnlyChatMessage {
                role: "user".to_string(),
                content: "你好".to_string(),
                parts: Vec::new(),
            }],
            false,
        ));

    let error = result.expect_err("oversized error body should fail the request");
    assert_eq!(error.kind, "invalid-credential");
    assert_eq!(error.status_code, Some(401));
    server.join().expect("test server should finish");
}

fn respond_to_chat_request(
    listener: &TcpListener,
    status: u16,
    body: &str,
    request_sender: &mpsc::Sender<CapturedRequest>,
) {
    let (mut stream, _) = listener
        .accept()
        .expect("test server should accept request");
    let request = read_http_request(&mut stream);
    let request_json: Value = serde_json::from_str(&request.body).expect("request should be JSON");
    request_sender
        .send(CapturedRequest {
            path: request.path,
            headers: request.headers,
            body: request_json,
        })
        .expect("request should send to test");
    let status_text = if status == 200 { "OK" } else { "Not Found" };
    let response = format!(
            "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            status,
            status_text,
            body.len(),
            body
        );
    stream
        .write_all(response.as_bytes())
        .expect("response should be written");
}

fn respond_to_get_request(
    listener: &TcpListener,
    status: u16,
    body: &str,
    request_sender: &mpsc::Sender<CapturedRequest>,
) {
    let (mut stream, _) = listener
        .accept()
        .expect("test server should accept request");
    let request = read_http_request_without_body(&mut stream);
    request_sender
        .send(CapturedRequest {
            path: request.path,
            headers: request.headers,
            body: Value::Null,
        })
        .expect("request should send to test");
    let status_text = if status == 200 { "OK" } else { "Not Found" };
    let response = format!(
            "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            status,
            status_text,
            body.len(),
            body
        );
    stream
        .write_all(response.as_bytes())
        .expect("response should be written");
}

struct RawHttpRequest {
    path: String,
    headers: String,
    body: String,
}

fn read_http_request(stream: &mut TcpStream) -> RawHttpRequest {
    let mut buffer = Vec::new();
    let mut chunk = [0_u8; 1024];

    loop {
        let bytes_read = stream.read(&mut chunk).expect("request should be readable");
        if bytes_read == 0 {
            break;
        }
        buffer.extend_from_slice(&chunk[..bytes_read]);

        if let Some(header_end) = find_header_end(&buffer) {
            let headers = String::from_utf8_lossy(&buffer[..header_end]).to_string();
            let path = headers
                .lines()
                .next()
                .and_then(|line| line.split_whitespace().nth(1))
                .expect("request path should exist")
                .to_string();
            let content_length = headers
                .lines()
                .find_map(|line| line.strip_prefix("content-length: "))
                .or_else(|| {
                    headers
                        .lines()
                        .find_map(|line| line.strip_prefix("Content-Length: "))
                })
                .and_then(|value| value.trim().parse::<usize>().ok())
                .expect("request should include content-length");
            let body_start = header_end + 4;
            while buffer.len() < body_start + content_length {
                let bytes_read = stream.read(&mut chunk).expect("body should be readable");
                if bytes_read == 0 {
                    break;
                }
                buffer.extend_from_slice(&chunk[..bytes_read]);
            }
            return RawHttpRequest {
                path,
                headers: headers.to_ascii_lowercase(),
                body: String::from_utf8(buffer[body_start..body_start + content_length].to_vec())
                    .expect("body should be utf8"),
            };
        }
    }

    panic!("request was not found")
}

fn read_http_request_without_body(stream: &mut TcpStream) -> RawHttpRequest {
    let mut buffer = Vec::new();
    let mut chunk = [0_u8; 1024];

    loop {
        let bytes_read = stream.read(&mut chunk).expect("request should be readable");
        if bytes_read == 0 {
            break;
        }
        buffer.extend_from_slice(&chunk[..bytes_read]);

        if let Some(header_end) = find_header_end(&buffer) {
            let headers = String::from_utf8_lossy(&buffer[..header_end]).to_string();
            let path = headers
                .lines()
                .next()
                .and_then(|line| line.split_whitespace().nth(1))
                .expect("request path should exist")
                .to_string();

            return RawHttpRequest {
                path,
                headers: headers.to_ascii_lowercase(),
                body: String::new(),
            };
        }
    }

    panic!("request was not found")
}

fn find_header_end(buffer: &[u8]) -> Option<usize> {
    buffer.windows(4).position(|window| window == b"\r\n\r\n")
}

#[test]
fn official_openai_explicit_protocol_keeps_sdk_root_without_changing_default() {
    for format in ["openai-responses", "openai-chat-completions"] {
        let (provider, requested, base, legacy) = normalize_legacy_ai_provider_input(
            "openai".to_string(),
            Some(format.to_string()),
            None,
        );
        assert_eq!(provider, "openai");
        assert_eq!(resolve_native_ai_api_format(&provider, requested), format);
        assert_eq!(base.as_deref(), Some("https://api.openai.com/v1"));
        assert!(legacy.is_none());
        let (_, _, custom_base, _) = normalize_legacy_ai_provider_input(
            "openai".to_string(),
            Some(format.to_string()),
            Some("https://custom.test/v1".to_string()),
        );
        assert_eq!(custom_base.as_deref(), Some("https://custom.test/v1"));
    }
    let (provider, requested, base, _) =
        normalize_legacy_ai_provider_input("openai".to_string(), None, None);
    assert_eq!(
        resolve_native_ai_api_format(&provider, requested),
        "ai-sdk-adapter-fallback"
    );
    assert!(base.is_none());
    let (_, _, custom_base, _) = normalize_legacy_ai_provider_input(
        "openai-compatible".to_string(),
        Some("openai-responses".to_string()),
        None,
    );
    assert!(custom_base.is_none());
}
